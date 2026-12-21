package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.admin.AdminAuthCrypto.PasswordCheck;
import com.rapphim.warehouse.service.admin.AdminAuthCrypto.TokenClaims;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthModels.PersistedRbacState;
import com.rapphim.warehouse.service.admin.AdminAuthModels.RbacSnapshot;
import com.rapphim.warehouse.service.admin.AdminAuthModels.SecurityConfig;
import com.rapphim.warehouse.service.admin.AdminAuthModels.SecurityConfigInput;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffAccount;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffSaveInput;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffView;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.RESERVED_SLUGS;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.SLUG_PATTERN;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.cleanText;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.cleanUsername;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.effectivePermissions;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.normalizeRoleOrFallback;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.normalizeRoleStrict;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.sanitizeCustomOverrides;
import static com.rapphim.warehouse.service.admin.AdminRbacMatrix.sanitizeRoleMatrix;

/**
 * Quan ly xac thuc quan tri, 5 nhom vai tro RBAC, ma tran quyen 8x4 chi tiet,
 * bao mat slug/IP whitelist/TTL va bam mat khau PBKDF2 luu trong {@code admin-rbac.json}.
 */
@Service
public class AdminAuthService {

    private static final Logger log = LoggerFactory.getLogger(AdminAuthService.class);
    private static final int MAX_LOGIN_FAILS = 5;
    private static final long LOGIN_WINDOW_MS = TimeUnit.MINUTES.toMillis(15);

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final AdminAuthCrypto crypto = new AdminAuthCrypto();
    private final byte[] sessionHmacKey;
    private final ConcurrentHashMap<String, LoginAttempt> loginAttempts = new ConcurrentHashMap<>();

    private volatile PersistedRbacState state;

    public AdminAuthService(AdminProperties adminProperties, ObjectMapper mapper) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;

        PersistedRbacState loaded = AdminRbacMatrix.normalizeState(loadRaw());
        if (!loaded.legacyStaffMigrated()) {
            loaded = migrateLegacyStaffFromDiskIfPresent(loaded);
        }
        loaded = seedBootstrapSuperadminIfConfigured(loaded);

        if (adminProperties.isConfigured()) {
            this.sessionHmacKey = AdminAuthCrypto.sha256Bytes("rapphim-admin:" + adminProperties.token());
            this.state = loaded;
        } else {
            byte[] existingKey = AdminAuthCrypto.decodeSecretKey(loaded.hmacSecretBase64());
            if (existingKey != null) {
                this.sessionHmacKey = existingKey;
                this.state = loaded;
            } else {
                byte[] freshKey = crypto.randomSecretBytes(32);
                String secretBase64 = Base64.getEncoder().encodeToString(freshKey);
                persistAndSwap(loaded.withHmacSecret(secretBase64));
                this.sessionHmacKey = freshKey;
            }
        }
    }

    // ------------------------------------------------------------------ trang thai & xac thuc

    public synchronized boolean needsInitialSetup() {
        return !adminProperties.isConfigured() && state.staffAccounts().isEmpty();
    }

    public synchronized boolean isWritableConfigured() {
        return adminProperties.isConfigured() || !state.staffAccounts().isEmpty();
    }

    public String adminSlug() {
        return state.security().adminSlug();
    }

    public SecurityConfig securityConfig() {
        return state.security();
    }

    /**
     * Neu bien moi truong ADMIN_USERNAME / ADMIN_PASSWORD duoc dat trong .env, tu dong tao
     * hoac dong bo tai khoan super_admin vao admin-rbac.json khi khoi dong container moi.
     */
    private PersistedRbacState seedBootstrapSuperadminIfConfigured(PersistedRbacState current) {
        if (!adminProperties.hasBootstrapCredentials()) {
            return current;
        }
        String cleanUser = cleanUsername(adminProperties.bootstrapUsername());
        String pass = adminProperties.bootstrapPassword();
        if (cleanUser.length() < 3 || pass == null || pass.length() < 8) {
            return current;
        }
        List<StaffAccount> existing = current.staffAccounts();
        for (int i = 0; i < existing.size(); i++) {
            StaffAccount acc = existing.get(i);
            if (acc.username().equals(cleanUser)) {
                PasswordCheck check = crypto.verifyPassword(pass, acc.passwordHash());
                if (check.matched() && acc.enabled() && "super_admin".equals(acc.role())) {
                    return current;
                }
                StaffAccount synced = new StaffAccount(
                        acc.id(), cleanUser, acc.displayName(), "super_admin",
                        crypto.hashPassword(pass), true, acc.customPermissions(), acc.createdAt()
                );
                List<StaffAccount> nextList = new ArrayList<>(existing);
                nextList.set(i, synced);
                PersistedRbacState updated = current.withStaffAccounts(List.copyOf(nextList), true);
                persistBootstrapSafely(updated);
                log.info("[admin-auth] Da dong bo mat khau super_admin '{}' tu bien moi truong.", cleanUser);
                return updated;
            }
        }
        StaffAccount created = new StaffAccount(
                UUID.randomUUID().toString(),
                cleanUser,
                cleanUser,
                "super_admin",
                crypto.hashPassword(pass),
                true,
                null,
                Instant.now().toString()
        );
        List<StaffAccount> nextList = new ArrayList<>(existing);
        nextList.add(created);
        PersistedRbacState updated = current.withStaffAccounts(List.copyOf(nextList), true);
        persistBootstrapSafely(updated);
        log.info("[admin-auth] Da khoi tao super_admin '{}' tu bien moi truong.", cleanUser);
        return updated;
    }

    private void persistBootstrapSafely(PersistedRbacState target) {
        try {
            persistAndSwap(target);
        } catch (RuntimeException ex) {
            log.warn("[admin-auth] Khong luu duoc tai khoan bootstrap xuong dia: {}", ex.getMessage());
            this.state = target;
        }
    }

    public Map<String, Object> authStatus() {
        SecurityConfig sec = state.security();
        Map<String, Object> status = new LinkedHashMap<>();
        status.put("needsSetup", needsInitialSetup());
        status.put("tokenConfigured", adminProperties.isConfigured());
        status.put("hasStaffAccounts", !state.staffAccounts().isEmpty());
        status.put("writable", isWritableConfigured());
        status.put("adminSlug", sec.adminSlug());
        status.put("sessionTtlHours", sec.sessionTtlHours());
        status.put("ipWhitelistCount", sec.ipWhitelist().size());
        return Collections.unmodifiableMap(status);
    }

    /** Tao tai khoan super_admin dau tien khi chua co token va nhan su. */
    public synchronized AdminPrincipal setupInitialSuperadmin(String username, String password, String displayName) {
        if (!needsInitialSetup()) {
            throw new IllegalStateException("Hệ thống quản trị đã được khởi tạo trước đó.");
        }
        String cleanUser = cleanUsername(username);
        if (cleanUser.length() < 3) {
            throw new IllegalArgumentException("Tên đăng nhập tối thiểu 3 ký tự (a-z, 0-9, _).");
        }
        if (password == null || password.trim().length() < 8) {
            throw new IllegalArgumentException("Mật khẩu tối thiểu 8 ký tự.");
        }
        StaffAccount account = new StaffAccount(
                UUID.randomUUID().toString(), cleanUser, cleanText(displayName, 40, cleanUser),
                "super_admin", crypto.hashPassword(password.trim()), true, null, Instant.now().toString()
        );
        persistAndSwap(state.withStaffAccounts(List.of(account), true));
        return issuePrincipal(cleanUser, account.displayName(), account.role(),
                effectivePermissions(state, account), crypto.passwordFingerprint(account.passwordHash()));
    }

    /** Dang nhap bang RAPPHIM_ADMIN_TOKEN hoac tai khoan nhan su, gioi han 5 lan sai/15 phut. */
    public AdminPrincipal authenticate(String token, String username, String password, String clientIp) {
        enforceIpWhitelist(clientIp);
        String key = normalizeAttemptKey(clientIp);
        long now = System.currentTimeMillis();
        LoginAttempt attempt = loginAttempts.get(key);
        if (attempt != null && now - attempt.windowStart() < LOGIN_WINDOW_MS && attempt.failures() >= MAX_LOGIN_FAILS) {
            throw new AdminRateLimitException("Thử đăng nhập sai quá nhiều lần. Vui lòng đợi 15 phút.");
        }

        if (token != null && !token.isBlank()) {
            if (adminProperties.matches(token.trim())) {
                loginAttempts.remove(key);
                return issuePrincipal("master-token", "Quản trị viên", "super_admin",
                        state.rolePermissions().get("super_admin"), "");
            }
            recordLoginFailure(key, now);
            throw new UnauthorizedException("Khoá quản trị không đúng.");
        }

        String cleanUser = cleanUsername(username);
        if (cleanUser.isEmpty() || password == null || password.isBlank()) {
            throw new UnauthorizedException("Thiếu thông tin đăng nhập.");
        }
        String trimmedPass = password.trim();

        synchronized (this) {
            List<StaffAccount> accounts = state.staffAccounts();
            for (int i = 0; i < accounts.size(); i++) {
                StaffAccount account = accounts.get(i);
                if (account.username().equals(cleanUser) && account.enabled()) {
                    PasswordCheck check = crypto.verifyPassword(trimmedPass, account.passwordHash());
                    if (check.matched()) {
                        loginAttempts.remove(key);
                        StaffAccount active = account;
                        if (check.needsUpgrade()) {
                            // Nang cap mat khau SHA-256 cu sang PBKDF2 ngay lan dang nhap dau tien
                            active = new StaffAccount(
                                    account.id(), account.username(), account.displayName(),
                                    account.role(), crypto.hashPassword(trimmedPass), account.enabled(),
                                    account.customPermissions(), account.createdAt()
                            );
                            List<StaffAccount> upgraded = new ArrayList<>(accounts);
                            upgraded.set(i, active);
                            persistAndSwap(state.withStaffAccounts(List.copyOf(upgraded), true));
                        }
                        return issuePrincipal(active.username(), active.displayName(), active.role(),
                                effectivePermissions(state, active), crypto.passwordFingerprint(active.passwordHash()));
                    }
                }
            }
        }
        recordLoginFailure(key, now);
        throw new UnauthorizedException("Sai tài khoản hoặc mật khẩu quản trị.");
    }

    /** Xac thuc token hoac phien va kiem quyen chi tiet theo (module, action) + IP whitelist. */
    public AdminPrincipal verifyTokenOrSession(String adminToken, String sessionToken,
                                               String module, String action, String clientIp) {
        enforceIpWhitelist(clientIp);
        AdminPrincipal principal = null;
        if (adminToken != null && !adminToken.isBlank() && adminProperties.matches(adminToken.trim())) {
            principal = new AdminPrincipal("master-token", "Quản trị viên", "super_admin",
                    state.rolePermissions().get("super_admin"), "");
        } else if (sessionToken != null && !sessionToken.isBlank()) {
            principal = resolveSessionPrincipal(sessionToken.trim());
        }

        if (principal == null) {
            throw new UnauthorizedException("Phiên quản trị không hợp lệ hoặc đã hết hạn.");
        }
        if (module != null && action != null && !principal.can(module, action)) {
            throw new ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action + "' ở phân hệ '" + module + "'.");
        }
        return principal;
    }

    // ------------------------------------------------------------------ quan ly RBAC & Nhan su

    public synchronized RbacSnapshot rbacSnapshot(AdminPrincipal current) {
        return new RbacSnapshot(
                current != null ? current.actor() : "",
                current != null ? current.role() : "",
                state.rolePermissions(),
                staffList(),
                state.security(),
                AdminAuthModels.MODULES,
                AdminAuthModels.ACTIONS,
                AdminAuthModels.ROLES
        );
    }

    public synchronized List<StaffView> staffList() {
        return state.staffAccounts().stream().map(this::toStaffView).toList();
    }

    /** Cap nhat ma tran quyen mac dinh cua mot nhom vai tro (giu khoa Lucian #184 cho super_admin). */
    public synchronized Map<String, Map<String, Boolean>> updateRolePermissions(
            String rawRole, Map<String, Map<String, Boolean>> rawMatrix) {
        String role = normalizeRoleStrict(rawRole);
        Map<String, Map<String, Boolean>> merged = sanitizeRoleMatrix(
                role, rawMatrix, state.rolePermissions().get(role));
        Map<String, Map<String, Map<String, Boolean>>> nextRoles = new LinkedHashMap<>(state.rolePermissions());
        nextRoles.put(role, PersistedRbacState.immutableMatrix(merged));
        persistAndSwap(state.withRolePermissions(Collections.unmodifiableMap(nextRoles)));
        return nextRoles.get(role);
    }

    /** Chi dung noi bo/test; API HTTP phai truyen actorUsername va actorRole. */
    public synchronized StaffView saveStaff(StaffSaveInput input) {
        return saveStaff(input, null, "super_admin");
    }

    public synchronized StaffView saveStaff(StaffSaveInput input, String actorUsername) {
        return saveStaff(input, actorUsername, resolveActorRole(actorUsername));
    }

    public synchronized StaffView saveStaff(StaffSaveInput input, String actorUsername, String actorRole) {
        if (input == null) throw new IllegalArgumentException("Thiếu thông tin nhân sự.");
        String username = cleanUsername(input.username());
        if (username.length() < 3) throw new IllegalArgumentException("Tên đăng nhập tối thiểu 3 ký tự.");
        String role = (input.role() == null || input.role().isBlank())
                ? "uploader" : normalizeRoleOrFallback(input.role(), "uploader");

        StaffAccount existing = findStaffByIdOrUsername(input.id(), username);
        StaffAccount existingByUsername = findStaffByIdOrUsername(null, username);
        boolean touchesSuperAdmin = isSuperAdminRole(role)
                || (existing != null && isSuperAdminRole(existing.role()))
                || (existingByUsername != null && isSuperAdminRole(existingByUsername.role()));
        requireSuperAdminIfNeeded(touchesSuperAdmin, actorRole, "tạo hoặc chỉnh sửa");

        String pwHash;
        if (input.password() != null && !input.password().isBlank()) {
            if (input.password().trim().length() < 8 || input.password().trim().length() > 128) {
                throw new IllegalArgumentException("Mật khẩu nhân sự phải từ 8 đến 128 ký tự.");
            }
            pwHash = crypto.hashPassword(input.password().trim());
        } else if (existing != null) {
            pwHash = existing.passwordHash();
        } else {
            throw new IllegalArgumentException("Tạo nhân sự mới cần đặt mật khẩu tối thiểu 8 ký tự.");
        }

        boolean nextEnabled = input.enabled() != null ? input.enabled() : (existing == null || existing.enabled());
        if (existing != null && actorUsername != null && !actorUsername.isBlank()
                && existing.username().equalsIgnoreCase(actorUsername.trim())) {
            if (!nextEnabled || !role.equals(existing.role())) {
                throw new IllegalArgumentException(
                        "Không thể tự vô hiệu hoá hoặc tự thay đổi vai trò tài khoản đang đăng nhập.");
            }
        }
        if (existing != null && !nextEnabled && "super_admin".equals(existing.role())) {
            ensureAnotherSuperAdminRemains(existing.id());
        }
        Map<String, Map<String, Boolean>> customPerms = input.customPermissions() != null
                ? sanitizeCustomOverrides(role, input.customPermissions())
                : (existing != null ? existing.customPermissions() : null);

        StaffAccount saved = new StaffAccount(
                existing != null ? existing.id() : UUID.randomUUID().toString(),
                username, cleanText(input.displayName(), 40, username), role, pwHash,
                nextEnabled, customPerms, existing != null ? existing.createdAt() : Instant.now().toString()
        );
        List<StaffAccount> next = new ArrayList<>();
        boolean replaced = false;
        for (StaffAccount s : state.staffAccounts()) {
            if (s.id().equals(saved.id()) || s.username().equals(username)) {
                if (!replaced) {
                    next.add(saved);
                    replaced = true;
                }
            } else {
                next.add(s);
            }
        }
        if (!replaced) next.add(saved);
        persistAndSwap(state.withStaffAccounts(List.copyOf(next), true));
        return toStaffView(saved);
    }

    /** Chi dung noi bo/test; API HTTP phai truyen actorUsername va actorRole. */
    public synchronized boolean deleteStaff(String id) {
        return deleteStaff(id, null, "super_admin");
    }

    public synchronized boolean deleteStaff(String id, String actorUsername) {
        return deleteStaff(id, actorUsername, resolveActorRole(actorUsername));
    }

    public synchronized boolean deleteStaff(String id, String actorUsername, String actorRole) {
        if (id == null || id.isBlank()) return false;
        StaffAccount target = state.staffAccounts().stream()
                .filter(s -> s.id().equals(id.trim())).findFirst().orElse(null);
        if (target == null) return false;
        requireSuperAdminIfNeeded(isSuperAdminRole(target.role()), actorRole, "xoá");
        if (actorUsername != null && !actorUsername.isBlank()
                && target.username().equalsIgnoreCase(actorUsername.trim())) {
            throw new IllegalArgumentException("Không thể tự xoá tài khoản quản trị đang đăng nhập.");
        }
        if (isSuperAdminRole(target.role()) && target.enabled()) {
            ensureAnotherSuperAdminRemains(target.id());
        }
        List<StaffAccount> next = state.staffAccounts().stream()
                .filter(s -> !s.id().equals(target.id())).toList();
        persistAndSwap(state.withStaffAccounts(next, true));
        return true;
    }

    /** Cap nhat duong dan quan tri (slug), danh sach IP whitelist (<= 50) va TTL phien (1..168h). */
    public synchronized SecurityConfig updateSecurityConfig(SecurityConfigInput input) {
        if (input == null) return state.security();
        SecurityConfig current = state.security();
        String slug = current.adminSlug();
        if (input.adminSlug() != null && !input.adminSlug().isBlank()) {
            String candidate = input.adminSlug().trim().toLowerCase(Locale.ROOT);
            if (!SLUG_PATTERN.matcher(candidate).matches() || RESERVED_SLUGS.contains(candidate)) {
                throw new IllegalArgumentException(
                        "Đường dẫn quản trị phải dài 2-48 ký tự (a-z, A-Z, 0-9, _, -) và không trùng đường dẫn hệ thống.");
            }
            slug = candidate;
        }
        List<String> whitelist = current.ipWhitelist();
        if (input.ipWhitelist() != null) {
            Set<String> unique = new LinkedHashSet<>();
            for (String raw : input.ipWhitelist()) {
                if (raw == null || raw.isBlank()) continue;
                unique.add(IpMatcher.normalizeTarget(raw));
                if (unique.size() > AdminAuthModels.MAX_IP_WHITELIST) {
                    throw new IllegalArgumentException("IP Whitelist tối đa " + AdminAuthModels.MAX_IP_WHITELIST + " địa chỉ.");
                }
            }
            whitelist = List.copyOf(unique);
        }
        int ttlHours = current.sessionTtlHours();
        if (input.sessionTtlHours() != null) {
            int req = input.sessionTtlHours();
            if (req < AdminAuthModels.MIN_SESSION_TTL_HOURS || req > AdminAuthModels.MAX_SESSION_TTL_HOURS) {
                throw new IllegalArgumentException("Thời hạn phiên quản trị phải từ 1 đến 168 giờ.");
            }
            ttlHours = req;
        }
        SecurityConfig updated = new SecurityConfig(slug, whitelist, ttlHours);
        persistAndSwap(state.withSecurity(updated));
        return updated;
    }

    /** Chuyen doi nhan su cu tu AdminStateService neu admin-rbac.json chua co du lieu. */
    public synchronized void migrateLegacyStaffIfNeeded(List<StaffAccount> legacyAccounts) {
        if (legacyAccounts == null || legacyAccounts.isEmpty() || !state.staffAccounts().isEmpty() || state.legacyStaffMigrated()) {
            return;
        }
        List<StaffAccount> normalized = new ArrayList<>();
        for (StaffAccount legacy : legacyAccounts) {
            if (legacy == null || legacy.username() == null || legacy.username().isBlank()) continue;
            normalized.add(new StaffAccount(
                    legacy.id() != null && !legacy.id().isBlank() ? legacy.id() : UUID.randomUUID().toString(),
                    cleanUsername(legacy.username()), cleanText(legacy.displayName(), 40, legacy.username()),
                    normalizeRoleOrFallback(legacy.role(), "uploader"), legacy.passwordHash(),
                    legacy.enabled(), legacy.customPermissions(),
                    legacy.createdAt() != null ? legacy.createdAt() : Instant.now().toString()
            ));
        }
        if (!normalized.isEmpty()) persistAndSwap(state.withStaffAccounts(List.copyOf(normalized), true));
    }

    public static String toLegacyRole(String canonicalRole) {
        return AdminRbacMatrix.toLegacyRole(canonicalRole);
    }

    // ------------------------------------------------------------------ luu tru & noi bo

    private AdminPrincipal resolveSessionPrincipal(String token) {
        TokenClaims claims = crypto.verifySessionToken(sessionHmacKey, token);
        if (claims == null) return null;
        if ("master-token".equals(claims.actor())) {
            return new AdminPrincipal(claims.actor(), "Quản trị viên", "super_admin",
                    state.rolePermissions().get("super_admin"), token);
        }
        synchronized (this) {
            StaffAccount match = state.staffAccounts().stream()
                    .filter(s -> s.username().equals(claims.actor()) && s.enabled())
                    .findFirst().orElse(null);
            if (match == null) return null;
            if (claims.pwTag() != null && !claims.pwTag().isEmpty()) {
                String expectedTag = crypto.passwordFingerprint(match.passwordHash());
                if (!java.security.MessageDigest.isEqual(
                        claims.pwTag().getBytes(java.nio.charset.StandardCharsets.UTF_8),
                        expectedTag.getBytes(java.nio.charset.StandardCharsets.UTF_8))) {
                    return null;
                }
            }
            return new AdminPrincipal(match.username(), match.displayName(), match.role(),
                    effectivePermissions(state, match), token);
        }
    }

    private AdminPrincipal issuePrincipal(String actor, String displayName, String role,
                                          Map<String, Map<String, Boolean>> permissions, String pwTag) {
        String token = crypto.signSessionToken(sessionHmacKey, actor, role, state.security().sessionTtlHours(), pwTag);
        return new AdminPrincipal(actor, displayName, role, permissions, token);
    }

    private void enforceIpWhitelist(String clientIp) {
        List<String> whitelist = state.security().ipWhitelist();
        if (whitelist.isEmpty()) return;
        if (clientIp == null || clientIp.isBlank()) {
            throw new ForbiddenRoleException("Địa chỉ IP không nằm trong danh sách cho phép truy cập quản trị.");
        }
        for (String allowed : whitelist) {
            if (IpMatcher.matches(clientIp, allowed)) return;
        }
        throw new ForbiddenRoleException("Địa chỉ IP '" + clientIp + "' không được phép truy cập trang quản trị.");
    }

    private StaffView toStaffView(StaffAccount account) {
        return new StaffView(account.id(), account.username(), account.displayName(), account.role(),
                AdminRbacMatrix.toLegacyRole(account.role()), account.enabled(), account.customPermissions(),
                effectivePermissions(state, account), account.createdAt());
    }

    private StaffAccount findStaffByIdOrUsername(String id, String username) {
        if (id != null && !id.isBlank()) {
            for (StaffAccount s : state.staffAccounts()) if (s.id().equals(id.trim())) return s;
        }
        for (StaffAccount s : state.staffAccounts()) if (s.username().equals(username)) return s;
        return null;
    }

    private static boolean isSuperAdminRole(String role) {
        return "super_admin".equals(normalizeRoleOrFallback(role, ""));
    }

    private String resolveActorRole(String actorUsername) {
        if (actorUsername == null || actorUsername.isBlank()) {
            return "";
        }
        String trimmed = actorUsername.trim();
        if ("master-token".equalsIgnoreCase(trimmed)) {
            return "super_admin";
        }
        return state.staffAccounts().stream()
                .filter(s -> s.username().equalsIgnoreCase(trimmed))
                .map(StaffAccount::role)
                .findFirst()
                .orElse("");
    }

    private static void requireSuperAdminIfNeeded(boolean touchesSuperAdmin, String actorRole, String actionLabel) {
        if (touchesSuperAdmin && !isSuperAdminRole(actorRole)) {
            throw new ForbiddenRoleException(
                    "Chỉ Super Admin mới được " + actionLabel + " tài khoản Super Admin.");
        }
    }

    private void ensureAnotherSuperAdminRemains(String excludingId) {
        if (adminProperties.isConfigured()) return;
        long remaining = state.staffAccounts().stream()
                .filter(s -> !s.id().equals(excludingId) && s.enabled() && "super_admin".equals(s.role())).count();
        if (remaining == 0) {
            throw new IllegalArgumentException("Phải giữ lại ít nhất 1 tài khoản Super Admin đang hoạt động.");
        }
    }

    private void recordLoginFailure(String key, long now) {
        if (loginAttempts.size() > 10_000) {
            loginAttempts.entrySet().removeIf(e -> now - e.getValue().windowStart() >= LOGIN_WINDOW_MS);
        }
        loginAttempts.compute(key, (k, existing) -> (existing == null || now - existing.windowStart() >= LOGIN_WINDOW_MS)
                ? new LoginAttempt(now, 1) : new LoginAttempt(existing.windowStart(), existing.failures() + 1));
    }

    private Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    private PersistedRbacState loadRaw() {
        Path path = dataDir().resolve("admin-rbac.json");
        if (!Files.exists(path)) return PersistedRbacState.defaults();
        try {
            PersistedRbacState parsed = mapper.readValue(path.toFile(), PersistedRbacState.class);
            return parsed != null ? parsed : PersistedRbacState.defaults();
        } catch (RuntimeException ex) {
            log.warn("[admin-rbac] Tep {} hong ({}), dung cau hinh mac dinh.", path, ex.getMessage());
            return PersistedRbacState.defaults();
        }
    }

    private PersistedRbacState migrateLegacyStaffFromDiskIfPresent(PersistedRbacState current) {
        Path legacyFile = dataDir().resolve("admin-state.json");
        if (!Files.exists(legacyFile) || !current.staffAccounts().isEmpty()) return current;
        try {
            JsonNode staffNode = mapper.readTree(legacyFile.toFile()).path("staffAccounts");
            if (!staffNode.isArray() || staffNode.isEmpty()) return current;
            List<StaffAccount> migrated = new ArrayList<>();
            for (JsonNode item : staffNode) {
                String user = cleanUsername(item.path("username").asText(""));
                String hash = item.path("passwordHash").asText("");
                if (user.isEmpty() || hash.isEmpty()) continue;
                migrated.add(new StaffAccount(item.path("id").asText(UUID.randomUUID().toString()), user,
                        cleanText(item.path("displayName").asText(user), 40, user),
                        normalizeRoleOrFallback(item.path("role").asText("editor"), "uploader"),
                        hash, item.path("enabled").asBoolean(true), null,
                        item.path("createdAt").asText(Instant.now().toString())));
            }
            if (migrated.isEmpty()) return current;
            PersistedRbacState next = current.withStaffAccounts(List.copyOf(migrated), true);
            persistAndSwap(next);
            return next;
        } catch (RuntimeException ex) {
            log.warn("[admin-rbac] Khong doc duoc staff cu tu {}: {}", legacyFile, ex.getMessage());
            return current;
        }
    }

    private void persistAndSwap(PersistedRbacState next) {
        try {
            Path file = dataDir().resolve("admin-rbac.json");
            Path dir = file.getParent();
            if (dir != null) Files.createDirectories(dir);
            Path temp = Files.createTempFile(dir, "admin-rbac", ".tmp");
            try {
                mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), next);
                try {
                    Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException ex) {
                    Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temp);
            }
            this.state = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được cấu hình RBAC xuống ổ đĩa.", ex);
        }
    }

    private static String normalizeAttemptKey(String clientIp) {
        return (clientIp == null || clientIp.isBlank()) ? "local" : clientIp.trim();
    }

    private record LoginAttempt(long windowStart, int failures) {}
}
