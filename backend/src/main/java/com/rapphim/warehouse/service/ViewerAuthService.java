package com.rapphim.warehouse.service;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.adult.gate.SelfDeclaredAgeVerificationProvider;
import com.rapphim.warehouse.adult.model.AdultDomainModels.CropBox;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AuthVerificationService.GoogleUserInfo;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpChangeNotice;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.AdminUsersService.ViewerProfileExtras;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Pattern;

/**
 * Quan ly tai khoan nguoi xem va dong bo thu vien ca nhan (yeu thich, lich su,
 * tim kiem, vi tri dang xem) luu nguyen tu vao {@code viewer-state.json}.
 */
@Service
public class ViewerAuthService {

    private static final Logger log = LoggerFactory.getLogger(ViewerAuthService.class);

    public static final int MAX_FAVORITES = 200;
    public static final int MAX_HISTORY = 30;
    public static final int MAX_SEARCHES = 30;
    public static final int MAX_POSITIONS = 500;

    private static final int PBKDF2_ITERATIONS = 65_536;
    private static final int PBKDF2_KEY_BITS = 256;
    private static final int SALT_BYTES = 16;
    private static final String PBKDF2_ALGORITHM = "PBKDF2WithHmacSHA256";

    private static final long TOKEN_TTL_MS = TimeUnit.DAYS.toMillis(7);
    private static final int MAX_LOGIN_FAILS = 5;
    private static final long LOGIN_WINDOW_MS = TimeUnit.MINUTES.toMillis(15);
    private static final long OTP_TTL_MS = TimeUnit.MINUTES.toMillis(10);
    private static final long OTP_RESEND_COOLDOWN_MS = TimeUnit.SECONDS.toMillis(60);
    private static final int MAX_OTP_ATTEMPTS = 5;
    private static final int MAX_FORGOT_IP_PER_WINDOW = 10;
    private static final long FORGOT_IP_WINDOW_MS = TimeUnit.MINUTES.toMillis(15);

    private static final Pattern EMAIL_PATTERN =
            Pattern.compile("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");
    private static final Set<String> VALID_COLORS =
            Set.of("brand", "blue", "green", "purple", "amber", "slate");

    public static final long MAX_AVATAR_BYTES = 5L * 1024 * 1024;
    public static final long MAX_BG_BYTES = 5L * 1024 * 1024;
    private static final Pattern SAFE_AVATAR_FILE_NAME = Pattern.compile("^[a-zA-Z0-9._-]+$");
    private static final String AVATAR_URL_PREFIX = "/api/auth/avatar/";
    private static final String BG_URL_PREFIX = "/api/auth/background/";
    private static final Set<String> FORBIDDEN_AVATAR_EXTS =
            Set.of("svg", "html", "htm", "js", "mjs", "xml", "xhtml");
    private static final Map<String, String> AVATAR_EXT_MIME = Map.of(
            "jpg", "image/jpeg",
            "jpeg", "image/jpeg",
            "png", "image/png",
            "webp", "image/webp",
            "gif", "image/gif"
    );

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdminOpsService> adminOpsProvider;
    private final ObjectProvider<AdultWarehouseStore> adultStoreProvider;
    private final SecureRandom random = new SecureRandom();
    private final byte[] hmacKey;
    private final ConcurrentHashMap<String, LoginAttempt> loginAttempts = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, OtpChallenge> otpChallenges = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, LoginAttempt> forgotIpAttempts = new ConcurrentHashMap<>();

    private volatile PersistedViewerState state;
    private volatile Map<String, ViewerAccount> accountsById = Map.of();

    public ViewerAuthService(AdminProperties adminProperties, ObjectMapper mapper) {
        this(adminProperties, mapper, null, null, null);
    }

    public ViewerAuthService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             ObjectProvider<AdminUsersService> adminUsersProvider) {
        this(adminProperties, mapper, adminUsersProvider, null, null);
    }

    public ViewerAuthService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             ObjectProvider<AdminUsersService> adminUsersProvider,
                             ObjectProvider<AdminOpsService> adminOpsProvider) {
        this(adminProperties, mapper, adminUsersProvider, adminOpsProvider, null);
    }

    @Autowired
    public ViewerAuthService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             ObjectProvider<AdminUsersService> adminUsersProvider,
                             ObjectProvider<AdminOpsService> adminOpsProvider,
                             @Lazy ObjectProvider<AdultWarehouseStore> adultStoreProvider) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.adminUsersProvider = adminUsersProvider;
        this.adminOpsProvider = adminOpsProvider;
        this.adultStoreProvider = adultStoreProvider;

        PersistedViewerState loaded = loadOrDefault();
        if (adminProperties.isConfigured()) {
            this.hmacKey = sha256Bytes("rapphim-viewer:" + adminProperties.token());
            setMemoryState(loaded);
        } else {
            byte[] existingKey = decodeSecretKey(loaded.hmacSecretBase64());
            if (existingKey != null) {
                this.hmacKey = existingKey;
                setMemoryState(loaded);
            } else {
                byte[] freshKey = new byte[32];
                this.random.nextBytes(freshKey);
                String secretBase64 = Base64.getEncoder().encodeToString(freshKey);
                PersistedViewerState initialized = new PersistedViewerState(
                        secretBase64, loaded.accounts(), loaded.libraries());
                persistAndSwap(initialized);
                this.hmacKey = freshKey;
            }
        }
    }

    // ------------------------------------------------------------------ dang ky & dang nhap

    /** Dang ky tai khoan nguoi xem moi va cap token dang nhap. */
    public AuthResult register(RegisterInput input) {
        return register(input, null, null, null);
    }

    /** Dang ky tai khoan nguoi xem moi kem thong tin IP/thiet bi va dong bo AdminUsersService. */
    public AuthResult register(RegisterInput input, String clientIp, String userAgent, String cfCountry) {
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.assertIpNotBlocked(clientIp);
        }
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin đăng ký.");
        }
        String email = normalizeEmail(input.email());
        if (email.isEmpty() || email.length() > 160 || !EMAIL_PATTERN.matcher(email).matches()) {
            throw new IllegalArgumentException("Email không hợp lệ.");
        }
        String password = input.password();
        if (password == null || password.isBlank() || password.length() < 6 || password.length() > 128) {
            throw new IllegalArgumentException("Mật khẩu phải từ 6 đến 128 ký tự.");
        }
        if (input.confirmPassword() != null && !input.confirmPassword().equals(password)) {
            throw new IllegalArgumentException("Mật khẩu nhập lại không khớp.");
        }

        String localPart = email.substring(0, email.indexOf('@'));
        String defaultName = localPart.length() > 40 ? localPart.substring(0, 40) : localPart;
        String displayName = cleanText(input.name(), 40, defaultName);
        String color = normalizeColor(input.color(), "brand");
        String passwordHash = hashPassword(password);
        String dob = null;
        String adultConfirmedAt = null;
        if (input.dob() != null && !input.dob().isBlank()) {
            dob = SelfDeclaredAgeVerificationProvider.requireValidAdultDob(input.dob());
            adultConfirmedAt = Instant.now().toString();
        }

        ViewerAccount created;
        synchronized (this) {
            for (ViewerAccount existing : state.accounts()) {
                if (existing.email().equals(email)) {
                    throw new EmailExistsException("Email này đã được đăng ký.");
                }
            }
            created = new ViewerAccount(
                    UUID.randomUUID().toString(),
                    email,
                    displayName,
                    color,
                    passwordHash,
                    Instant.now().toString(),
                    "local",
                    null,
                    "",
                    0L,
                    dob,
                    adultConfirmedAt
            );
            List<ViewerAccount> nextAccounts = new ArrayList<>(state.accounts().size() + 1);
            nextAccounts.addAll(state.accounts());
            nextAccounts.add(created);
            persistAndSwap(state.withAccounts(List.copyOf(nextAccounts)));
        }

        IssuedToken issued = issueToken(created, 0L);
        if (users != null) {
            users.onViewerRegistered(created, issued.iatMs(), clientIp, userAgent, cfCountry);
            users.onViewerLoggedIn(created, issued.iatMs(), clientIp, userAgent, cfCountry);
        }
        return new AuthResult(toProfileView(created), issued.token());
    }

    /** Dang nhap bang email va mat khau, co gioi han so lan thu sai theo IP + email. */
    public AuthResult login(LoginInput input, String clientIp) {
        return login(input, clientIp, null, null);
    }

    /** Dang nhap nguoi xem kem kiem tra IP ban, ban tai khoan va cap nhat tracking. */
    public AuthResult login(LoginInput input, String clientIp, String userAgent, String cfCountry) {
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.assertIpNotBlocked(clientIp);
        }
        String email = input == null ? "" : normalizeEmail(input.email());
        String password = input == null ? null : input.password();
        String throttleKey = normalizeClientIp(clientIp) + ":" + email;
        long now = System.currentTimeMillis();

        LoginAttempt attempt = loginAttempts.get(throttleKey);
        if (attempt != null && now - attempt.windowStart() < LOGIN_WINDOW_MS && attempt.failures() >= MAX_LOGIN_FAILS) {
            throw new RateLimitException("Thử đăng nhập sai quá nhiều lần. Vui lòng đợi 15 phút.");
        }

        if (email.isEmpty() || password == null || password.isEmpty()) {
            recordLoginFailure(throttleKey, now);
            throw new UnauthorizedException("Email hoặc mật khẩu không đúng.");
        }

        ViewerAccount matched = findAccountByEmail(email);
        if (matched == null) {
            recordLoginFailure(throttleKey, now);
            throw new UnauthorizedException("Email hoặc mật khẩu không đúng.");
        }
        if (!matched.hasPassword()) {
            recordLoginFailure(throttleKey, now);
            throw new UnauthorizedException("Tài khoản này đăng nhập bằng Google hoặc chưa đặt mật khẩu.");
        }
        if (!verifyPassword(password, matched.passwordHash())) {
            recordLoginFailure(throttleKey, now);
            throw new UnauthorizedException("Email hoặc mật khẩu không đúng.");
        }

        loginAttempts.remove(throttleKey);
        return completeSignIn(matched, users, clientIp, userAgent, cfCountry);
    }

    /** Gui ma OTP 6 chu so qua SMTP quan tri de dat lai mat khau (hieu luc 10 phut, chong spam 60s). */
    public void requestPasswordReset(String rawEmail, String clientIp) {
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.assertIpNotBlocked(clientIp);
        }
        AdminOpsService ops = adminOps();
        if (ops != null && !ops.isForgotPasswordEnabled()) {
            throw new ForgotPasswordDisabledException(
                    "Chức năng Quên mật khẩu hiện đang được Admin tắt. Vui lòng liên hệ Hỗ trợ.");
        }
        if (ops == null || !ops.isSmtpConfiguredAndEnabled()) {
            throw new SmtpUnavailableException(
                    "Hệ thống gửi email khôi phục chưa được cấu hình. Vui lòng liên hệ Admin qua mục Hỗ trợ.");
        }

        String email = normalizeEmail(rawEmail);
        if (email.isEmpty() || email.length() > 160 || !EMAIL_PATTERN.matcher(email).matches()) {
            throw new IllegalArgumentException("Email không hợp lệ.");
        }

        long now = System.currentTimeMillis();
        String ipKey = normalizeClientIp(clientIp);
        LoginAttempt ipAttempt = forgotIpAttempts.get(ipKey);
        if (ipAttempt != null && now - ipAttempt.windowStart() < FORGOT_IP_WINDOW_MS
                && ipAttempt.failures() >= MAX_FORGOT_IP_PER_WINDOW) {
            throw new RateLimitException("Bạn đã yêu cầu quá nhiều mã khôi phục. Vui lòng thử lại sau 15 phút.");
        }

        ViewerAccount account = findAccountByEmail(email);
        if (account == null) {
            throw new ResourceNotFoundException("EMAIL_NOT_FOUND", "Email này chưa được đăng ký trên VuaPhim.");
        }
        if (users != null) {
            users.assertAccountNotBanned(account.id());
        }

        OtpChallenge existing = otpChallenges.get(email);
        if (existing != null && now - existing.createdAtMs() < OTP_RESEND_COOLDOWN_MS) {
            throw new RateLimitException("Vui lòng đợi 60 giây trước khi yêu cầu gửi lại mã OTP.");
        }

        recordForgotIpAttempt(ipKey, now);
        if (otpChallenges.size() > 10_000) {
            otpChallenges.entrySet().removeIf(entry -> now > entry.getValue().expiresAtMs());
        }

        String otp = String.format(Locale.ROOT, "%06d", random.nextInt(1_000_000));
        OtpChallenge challenge = new OtpChallenge(
                sha256Bytes(email + ":" + otp),
                now,
                now + OTP_TTL_MS,
                0
        );
        otpChallenges.put(email, challenge);

        String subject = "[VuaPhim] Mã xác nhận đặt lại mật khẩu";
        String body = """
                Xin chào %s,

                Bạn vừa yêu cầu đặt lại mật khẩu cho tài khoản VuaPhim (%s).
                Mã OTP xác nhận của bạn là: %s

                Mã có hiệu lực trong 10 phút và chỉ sử dụng một lần. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.
                Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này.

                Trân trọng,
                Đội ngũ VuaPhim
                """.formatted(account.displayName(), email, otp);

        try {
            ops.sendSmtpMail(email, subject, body);
        } catch (RuntimeException ex) {
            // Huy challenge neu gui mail that bai de nguoi dung co the thu lai ngay khi SMTP san sang
            otpChallenges.remove(email, challenge);
            throw new SmtpUnavailableException(
                    "Không thể gửi email khôi phục qua SMTP. Vui lòng thử lại sau hoặc liên hệ Admin qua mục Hỗ trợ.");
        }
    }

    /** Xac minh OTP, cap nhat mat khau moi, thu hoi phien cu va luu ngay xuong dia. */
    public void resetPasswordWithOtp(String rawEmail,
                                     String rawOtp,
                                     String newPassword,
                                     String confirmPassword,
                                     String clientIp) {
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.assertIpNotBlocked(clientIp);
        }
        AdminOpsService ops = adminOps();
        if (ops != null && !ops.isForgotPasswordEnabled()) {
            throw new ForgotPasswordDisabledException(
                    "Chức năng Quên mật khẩu hiện đang được Admin tắt. Vui lòng liên hệ Hỗ trợ.");
        }

        String email = normalizeEmail(rawEmail);
        if (email.isEmpty() || email.length() > 160 || !EMAIL_PATTERN.matcher(email).matches()) {
            throw new IllegalArgumentException("Email không hợp lệ.");
        }
        if (newPassword == null || newPassword.isBlank() || newPassword.length() < 6 || newPassword.length() > 128) {
            throw new IllegalArgumentException("Mật khẩu mới phải từ 6 đến 128 ký tự.");
        }
        if (confirmPassword == null || !confirmPassword.equals(newPassword)) {
            throw new IllegalArgumentException("Mật khẩu nhập lại không khớp.");
        }

        String otp = rawOtp == null ? "" : rawOtp.trim();
        long now = System.currentTimeMillis();
        byte[] providedHash = sha256Bytes(email + ":" + otp);
        AtomicReference<String> errorMsg = new AtomicReference<>();

        otpChallenges.compute(email, (k, existing) -> {
            if (existing == null || now > existing.expiresAtMs()) {
                errorMsg.set("Mã OTP không tồn tại hoặc đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.");
                return null;
            }
            if (!otp.matches("^\\d{6}$") || !MessageDigest.isEqual(providedHash, existing.otpSha256())) {
                int nextAttempts = existing.failedAttempts() + 1;
                if (nextAttempts >= MAX_OTP_ATTEMPTS) {
                    errorMsg.set("Bạn đã nhập sai mã OTP quá 5 lần. Mã đã bị hủy, vui lòng yêu cầu mã mới.");
                    return null;
                }
                errorMsg.set("Mã OTP không chính xác. Còn " + (MAX_OTP_ATTEMPTS - nextAttempts) + " lần thử.");
                return existing.withFailedAttempts(nextAttempts);
            }
            // Tieu thu OTP nguyen tu ngay khi hop le
            return null;
        });

        if (errorMsg.get() != null) {
            throw new IllegalArgumentException(errorMsg.get());
        }

        String newHash = hashPassword(newPassword);
        String targetUserId;
        synchronized (this) {
            ViewerAccount current = findAccountByEmail(email);
            if (current == null) {
                throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người xem.");
            }
            if (users != null) {
                users.assertAccountNotBanned(current.id());
            }
            long nextEpoch = Math.max(current.sessionMinEpoch() + 1, System.currentTimeMillis() + 1);
            ViewerAccount updated = current.withPasswordAndEpoch(newHash, nextEpoch);
            persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
            targetUserId = updated.id();
        }

        loginAttempts.keySet().removeIf(k -> k.endsWith(":" + email));
        if (users != null) {
            String shortId = users.shortIdForUser(targetUserId);
            if (shortId != null) {
                users.forceLogout(shortId, "forgot_password");
            }
        }
    }

    /** Dang nhap bang Google ID Token da xac minh: gop tai khoan cung email hoac tao moi. */
    public AuthResult loginWithGoogle(GoogleUserInfo info, String clientIp, String userAgent, String cfCountry) {
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.assertIpNotBlocked(clientIp);
        }
        if (info == null || info.email() == null || info.email().isBlank() || info.sub() == null || info.sub().isBlank()) {
            throw new UnauthorizedException("Không lấy được thông tin tài khoản Google hợp lệ.");
        }
        String email = normalizeEmail(info.email());
        String sub = info.sub().trim();
        String displayName = cleanText(info.name(), 40, email.split("@", 2)[0]);

        ViewerAccount target;
        synchronized (this) {
            ViewerAccount existing = findAccountByGoogleSub(sub);
            if (existing == null) {
                existing = findAccountByEmail(email);
            }
            if (existing == null) {
                target = new ViewerAccount(
                        UUID.randomUUID().toString(),
                        email,
                        displayName,
                        "brand",
                        null,
                        Instant.now().toString(),
                        "google",
                        sub
                );
                List<ViewerAccount> nextAccounts = new ArrayList<>(state.accounts().size() + 1);
                nextAccounts.addAll(state.accounts());
                nextAccounts.add(target);
                persistAndSwap(state.withAccounts(List.copyOf(nextAccounts)));
            } else if (!sub.equals(existing.googleSub())) {
                String nextName = cleanText(existing.displayName(), 40, displayName);
                String nextProvider = existing.hasPassword() ? existing.resolvedAuthProvider() : "google";
                target = new ViewerAccount(
                        existing.id(),
                        existing.email(),
                        nextName,
                        existing.color(),
                        existing.passwordHash(),
                        existing.createdAt(),
                        nextProvider,
                        sub,
                        existing.resolvedAvatarUrl(),
                        existing.sessionMinEpoch(),
                        existing.dob(),
                        existing.adultConfirmedAt(),
                        existing.resolvedAvatarCrop(),
                        existing.resolvedBgCrop(),
                        existing.resolvedCountry(),
                        existing.resolvedCity(),
                        existing.resolvedGender(),
                        existing.resolvedRelationshipStatus(),
                        existing.resolvedSexualOrientation(),
                        existing.resolvedBio()
                );
                replaceAccount(target);
            } else {
                target = existing;
            }
        }

        return completeSignIn(target, users, clientIp, userAgent, cfCountry);
    }

    /** Cap phien dang nhap moi theo userId sau khi xac nhan ma QR tren TV. */
    public synchronized AuthResult issueSessionForUserId(String viewerId, String clientIp, String userAgent) {
        if (viewerId == null || viewerId.isBlank()) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản để xác nhận đăng nhập TV.");
        }
        ViewerAccount matched = accountsById.get(viewerId.trim());
        if (matched == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người xem.");
        }
        return completeSignIn(matched, adminUsers(), clientIp, userAgent, null);
    }

    private synchronized AuthResult completeSignIn(ViewerAccount matched,
                                                   AdminUsersService users,
                                                   String clientIp,
                                                   String userAgent,
                                                   String cfCountry) {
        ViewerAccount current = accountsById.getOrDefault(matched.id(), matched);
        long minEpoch = current.sessionMinEpoch();
        if (users != null) {
            users.assertAccountNotBanned(current.id());
            minEpoch = Math.max(minEpoch, users.sessionMinEpochForUser(current.id()));
        }
        IssuedToken issued = issueToken(current, minEpoch);
        ViewerAccount withEpoch = current.withSessionMinEpoch(issued.iatMs());
        replaceAccount(withEpoch);
        if (users != null) {
            users.onViewerLoggedIn(withEpoch, issued.iatMs(), clientIp, userAgent, cfCountry);
        }
        return new AuthResult(toProfileView(withEpoch), issued.token());
    }

    private ViewerAccount findAccountByGoogleSub(String sub) {
        for (ViewerAccount acc : state.accounts()) {
            if (sub.equals(acc.googleSub())) {
                return acc;
            }
        }
        return null;
    }

    private void replaceAccount(ViewerAccount updated) {
        List<ViewerAccount> nextAccounts = new ArrayList<>(state.accounts().size());
        for (ViewerAccount acc : state.accounts()) {
            nextAccounts.add(acc.id().equals(updated.id()) ? updated : acc);
        }
        persistAndSwap(state.withAccounts(List.copyOf(nextAccounts)));
    }

    // ------------------------------------------------------------------ ho so & thu vien

    /** Tra ve thong tin ho so cua nguoi xem dang dang nhap. */
    public ViewerProfileView me(String token) {
        return toProfileView(requireAuthenticatedAccount(token));
    }

    /** Cap nhat ten hien thi, mau dai dien, thong tin ca nhan Image-3, crop va tuy chon xoa avatar cho nguoi xem. */
    public ViewerProfileView updateProfile(String token, ProfileUpdateInput input) {
        ViewerAccount updated;
        String avatarToDelete = "";
        synchronized (this) {
            ViewerAccount current = requireAuthenticatedAccount(token);
            if (input == null) {
                return toProfileView(current);
            }

            String nextName = cleanText(input.name(), 40, current.displayName());
            String nextColor = (input.color() == null || input.color().isBlank())
                    ? current.color()
                    : normalizeColor(input.color(), current.color());
            String nextAvatarUrl = current.resolvedAvatarUrl();
            CropBox nextAvatarCrop = input.avatarCrop() != null ? input.avatarCrop() : current.resolvedAvatarCrop();
            CropBox nextBgCrop = input.bgCrop() != null ? input.bgCrop() : current.resolvedBgCrop();
            if (input.avatarUrl() != null) {
                String trimmedAvatar = input.avatarUrl().trim();
                if (trimmedAvatar.isEmpty()) {
                    avatarToDelete = nextAvatarUrl;
                    nextAvatarUrl = "";
                    nextAvatarCrop = CropBox.defaults();
                } else if (!trimmedAvatar.equals(nextAvatarUrl)) {
                    throw new IllegalArgumentException("Không thể gán trực tiếp đường dẫn ảnh đại diện.");
                }
            }

            String nextCountry = input.country() != null
                    ? cleanText(input.country(), 80, "")
                    : current.resolvedCountry();
            String nextCity = input.city() != null
                    ? cleanText(input.city(), 80, "")
                    : current.resolvedCity();
            String nextGender = input.gender() != null
                    ? cleanText(input.gender(), 40, "")
                    : current.resolvedGender();
            String nextRel = input.relationshipStatus() != null
                    ? cleanText(input.relationshipStatus(), 60, "")
                    : current.resolvedRelationshipStatus();
            String nextOrientation = input.sexualOrientation() != null
                    ? cleanText(input.sexualOrientation(), 60, "")
                    : current.resolvedSexualOrientation();
            String nextBio = input.bio() != null
                    ? cleanText(input.bio(), 1000, "")
                    : current.resolvedBio();

            String nextDob = current.dob();
            String nextAdultConfirmedAt = current.adultConfirmedAt();
            if (input.dob() != null) {
                DobResolution dobRes = resolveDobUpdate(input.dob(), current.adultConfirmedAt());
                nextDob = dobRes.dob();
                nextAdultConfirmedAt = dobRes.adultConfirmedAt();
            }

            updated = new ViewerAccount(
                    current.id(),
                    current.email(),
                    nextName,
                    nextColor,
                    current.passwordHash(),
                    current.createdAt(),
                    current.resolvedAuthProvider(),
                    current.googleSub(),
                    nextAvatarUrl,
                    current.sessionMinEpoch(),
                    nextDob,
                    nextAdultConfirmedAt,
                    nextAvatarCrop,
                    nextBgCrop,
                    nextCountry,
                    nextCity,
                    nextGender,
                    nextRel,
                    nextOrientation,
                    nextBio
            );

            persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
        }
        if (!avatarToDelete.isEmpty()) {
            deleteAvatarFileQuietly(avatarToDelete);
        }
        syncSocialProfileFieldsQuietly(updated);
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.onViewerProfileUpdated(updated);
        }
        return toProfileView(updated);
    }

    /** Luu anh dai dien moi (JPEG/PNG/WebP <= 5 MB; GIF chi danh cho Mod hoac Admin chi dinh) va xoa tep cu neu co. */
    public ViewerProfileView saveAvatar(String token, MultipartFile file) {
        return saveAvatar(token, file, null, null, null);
    }

    /** Luu anh dai dien moi kem toa do cat { x, y, scale }. */
    public ViewerProfileView saveAvatar(String token, MultipartFile file, Double cropX, Double cropY, Double cropScale) {
        ViewerAccount initial = requireAuthenticatedAccount(token);
        ValidatedImage validated = validateAndReadImage(file, MAX_AVATAR_BYTES, "ảnh đại diện", "Ảnh đại diện");
        String ext = validated.ext();
        byte[] bytes = validated.bytes();
        if ("gif".equals(ext) || ("webp".equals(ext) && isAnimatedWebp(bytes))) {
            AdminUsersService users = adminUsers();
            boolean isMod = users != null && users.isUserIdMod(initial.id());
            boolean gifAllowed = users != null && users.isUserIdGifAllowed(initial.id());
            if (!isMod && !gifAllowed) {
                throw new IllegalArgumentException(
                        "Chỉ Mod hoặc tài khoản được Admin chỉ định mới được tải lên ảnh đại diện động (GIF/WebP).");
            }
        }

        CropBox nextCrop = resolveCropBoxFromParams(cropX, cropY, cropScale);
        ViewerAccount updated;
        String oldAvatarUrl;
        Path writtenPath = null;
        synchronized (this) {
            ViewerAccount current = requireAuthenticatedAccount(token);
            oldAvatarUrl = current.resolvedAvatarUrl();
            String safeUserId = sanitizeFileId(current.id());
            String uuid8 = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
            String fileName = safeUserId + "-" + uuid8 + "." + ext;
            Path dir = avatarDir();
            Path target = dir.resolve(fileName).normalize();
            if (!target.startsWith(dir.normalize())) {
                throw new IllegalArgumentException("Tên tệp ảnh đại diện không hợp lệ.");
            }

            try {
                writeBytesAtomically(dir, target, bytes, "avatar-");
                writtenPath = target;
                updated = current.withAvatarAndCrop(AVATAR_URL_PREFIX + fileName, nextCrop);
                persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
            } catch (IOException ex) {
                throw new IllegalStateException("Không lưu được ảnh đại diện xuống ổ đĩa.", ex);
            } catch (RuntimeException ex) {
                if (writtenPath != null) {
                    quietDelete(writtenPath);
                }
                throw ex;
            }
        }

        deleteAvatarFileQuietly(oldAvatarUrl);
        syncSocialProfileFieldsQuietly(updated);
        return toProfileView(updated);
    }

    /** Luu hinh nen tuy chinh cho tai khoan VIP/Mod (GIF chi danh cho Mod hoac Admin chi dinh) va xoa tep cu neu co. */
    public ViewerProfileView saveBackground(String token, MultipartFile file) {
        return saveBackground(token, file, null, null, null);
    }

    /** Luu hinh nen tuy chinh kem toa do cat { x, y, scale }. */
    public ViewerProfileView saveBackground(String token, MultipartFile file, Double cropX, Double cropY, Double cropScale) {
        ViewerAccount current = requireAuthenticatedAccount(token);
        ValidatedImage validated = validateAndReadImage(file, MAX_BG_BYTES, "hình nền", "Hình nền");
        AdminUsersService users = adminUsers();
        boolean isVip = users != null && users.isUserIdVipActive(current.id());
        boolean isMod = users != null && users.isUserIdMod(current.id());
        boolean gifAllowed = users != null && users.isUserIdGifAllowed(current.id());

        if ("gif".equals(validated.ext()) || ("webp".equals(validated.ext()) && isAnimatedWebp(validated.bytes()))) {
            if (!isMod && !gifAllowed) {
                throw new IllegalArgumentException(
                        "Chỉ Mod hoặc tài khoản được Admin chỉ định mới được tải lên hình nền động (GIF/WebP).");
            }
        } else if (!isVip && !isMod) {
            throw new IllegalArgumentException("Chỉ tài khoản SuperVIP hoặc Mod mới được tải lên hình nền tùy chỉnh.");
        }

        String fileName = sanitizeFileId(current.id()) + "-"
                + UUID.randomUUID().toString().replace("-", "").substring(0, 8) + "." + validated.ext();
        Path dir = backgroundDir();
        Path target = dir.resolve(fileName).normalize();
        if (!target.startsWith(dir.normalize())) {
            throw new IllegalArgumentException("Tên tệp hình nền không hợp lệ.");
        }

        CropBox nextBgCrop = resolveCropBoxFromParams(cropX, cropY, cropScale);
        Path writtenPath = null;
        String oldBgUrl;
        ViewerAccount updatedAccount;
        try {
            writeBytesAtomically(dir, target, validated.bytes(), "bg-");
            writtenPath = target;
            oldBgUrl = users != null ? users.updateVipBgUrl(current.id(), BG_URL_PREFIX + fileName) : null;
            synchronized (this) {
                ViewerAccount latest = accountsById.getOrDefault(current.id(), current);
                updatedAccount = latest.withBgCrop(nextBgCrop);
                persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updatedAccount)));
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Không lưu được hình nền xuống ổ đĩa.", ex);
        } catch (RuntimeException ex) {
            if (writtenPath != null) {
                quietDelete(writtenPath);
            }
            throw ex;
        }

        deleteBackgroundFileQuietly(oldBgUrl);
        syncSocialProfileFieldsQuietly(updatedAccount);
        return toProfileView(updatedAccount);
    }

    /** Xoa hinh nen tuy chinh cua nguoi xem tren dia va dat vipBgUrl = null. */
    public ViewerProfileView clearBackground(String token) {
        ViewerAccount current = requireAuthenticatedAccount(token);
        AdminUsersService users = adminUsers();
        if (users != null) {
            String oldBgUrl = users.updateVipBgUrl(current.id(), null);
            deleteBackgroundFileQuietly(oldBgUrl);
        }
        ViewerAccount updated;
        synchronized (this) {
            ViewerAccount latest = accountsById.getOrDefault(current.id(), current);
            updated = latest.withBgCrop(CropBox.defaults());
            persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
        }
        syncSocialProfileFieldsQuietly(updated);
        return toProfileView(updated);
    }

    /** Luu tuy chon bat/tat giao dien SuperVIP cho nguoi xem. */
    public ViewerProfileView updateVipTheme(String token, boolean enabled) {
        ViewerAccount current = requireAuthenticatedAccount(token);
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.updateVipTheme(current.id(), enabled);
        }
        return toProfileView(current);
    }

    /** Kiem tra ten tep an toan va tra ve duong dan tep hinh nen neu ton tai. */
    public Path resolveBackgroundFile(String fileName) {
        return resolveImageFileInDir(backgroundDir(), fileName, "Tên tệp hình nền không hợp lệ.");
    }

    /** Xoa anh dai dien cua nguoi xem de quay ve chu cai/mau mac dinh. */
    public ViewerProfileView clearAvatar(String token) {
        ViewerAccount updated;
        String oldAvatarUrl;
        synchronized (this) {
            ViewerAccount current = requireAuthenticatedAccount(token);
            oldAvatarUrl = current.resolvedAvatarUrl();
            if (oldAvatarUrl.isEmpty()) {
                return toProfileView(current);
            }
            updated = current.withAvatarAndCrop("", CropBox.defaults());
            persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
        }
        deleteAvatarFileQuietly(oldAvatarUrl);
        syncSocialProfileFieldsQuietly(updated);
        return toProfileView(updated);
    }

    /** Kiem tra ten tep an toan va tra ve duong dan tep avatar neu ton tai. */
    public Path resolveAvatarFile(String fileName) {
        return resolveImageFileInDir(avatarDir(), fileName, "Tên tệp ảnh đại diện không hợp lệ.");
    }

    private static Path resolveImageFileInDir(Path dir, String fileName, String invalidMessage) {
        if (fileName == null || fileName.isBlank() || ".".equals(fileName) || "..".equals(fileName)
                || !SAFE_AVATAR_FILE_NAME.matcher(fileName).matches()) {
            throw new IllegalArgumentException(invalidMessage);
        }
        String clean = fileName.trim();
        Path root = dir.normalize();
        Path target = root.resolve(clean).normalize();
        if (!target.startsWith(root)) {
            throw new IllegalArgumentException(invalidMessage);
        }
        if (!Files.isRegularFile(target) || !Files.isReadable(target)) {
            return null;
        }
        return target;
    }

    /** Tra ve MIME type hop le cho tep avatar raster (null neu khong hop le). */
    public static String resolveAvatarMimeType(String fileName) {
        if (fileName == null) {
            return null;
        }
        int dot = fileName.lastIndexOf('.');
        if (dot < 0 || dot == fileName.length() - 1) {
            return null;
        }
        String ext = fileName.substring(dot + 1).toLowerCase(Locale.ROOT);
        return AVATAR_EXT_MIME.get(ext);
    }

    /** Doc thu vien ca nhan cua nguoi xem, tra ve rong neu chua tung luu. */
    public ViewerLibrary getLibrary(String token) {
        ViewerAccount account = requireAuthenticatedAccount(token);
        ViewerLibrary saved = state.libraries().get(account.id());
        return saved != null ? saved : ViewerLibrary.empty();
    }

    /** Luu thu vien ca nhan sau khi lam sach va gioi han kich thuoc cac danh sach. */
    public ViewerLibrary saveLibrary(String token, ViewerLibrary input) {
        return saveLibrary(token, input, null);
    }

    /** Luu thu vien ca nhan kem ghi nhan hoat dong ve AdminUsersService. */
    public ViewerLibrary saveLibrary(String token, ViewerLibrary input, String clientIp) {
        ViewerAccount account;
        ViewerLibrary sanitized;
        synchronized (this) {
            account = requireAuthenticatedAccount(token);
            sanitized = sanitizeLibrary(input);

            Map<String, ViewerLibrary> nextLibraries = new LinkedHashMap<>(state.libraries());
            nextLibraries.put(account.id(), sanitized);
            persistAndSwap(state.withLibraries(Collections.unmodifiableMap(nextLibraries)));
        }
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.recordLibrarySync(account.id(), clientIp);
        }
        return sanitized;
    }

    // ------------------------------------------------------------------ tich hop AdminUsersService

    /** Tra ve ban sao danh sach tai khoan nguoi xem cho AdminUsersService dong bo. */
    public List<ViewerAccount> snapshotAccounts() {
        return List.copyOf(state.accounts());
    }

    /** Tim tai khoan nguoi xem theo userId (chi doc). */
    public ViewerAccount findAccountById(String userId) {
        if (userId == null || userId.isBlank()) {
            return null;
        }
        return accountsById.get(userId.trim());
    }

    /** Cap nhat ten hien thi theo userId cho luong dong bo /phim18/tai-khoan. */
    public ViewerProfileView updateDisplayNameByUserId(String userId, String displayName) {
        if (userId == null || userId.isBlank()) {
            throw new UnauthorizedException("Vui lòng đăng nhập.");
        }
        ViewerAccount updated;
        synchronized (this) {
            ViewerAccount current = accountsById.get(userId.trim());
            if (current == null) {
                throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người dùng.");
            }
            String nextName = cleanText(displayName, 40, current.displayName());
            if (nextName.equals(current.displayName())) {
                return toProfileView(current);
            }
            updated = current.withDisplayName(nextName);
            persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
        }
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.onViewerProfileUpdated(updated);
        }
        return toProfileView(updated);
    }

    /** Dong bo cap nhat thong tin ca nhan Image-3 va crop tu SocialService / AdminAdultController. */
    public ViewerProfileView syncPersonalInfoFromSocial(
            String userId,
            String displayName,
            String bio,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            String dob,
            CropBox avatarCrop,
            CropBox bgCrop
    ) {
        if (userId == null || userId.isBlank()) {
            throw new UnauthorizedException("Vui lòng đăng nhập.");
        }
        ViewerAccount updated;
        boolean nameChanged;
        synchronized (this) {
            ViewerAccount current = accountsById.get(userId.trim());
            if (current == null) {
                throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người dùng.");
            }
            String nextName = displayName != null ? cleanText(displayName, 40, current.displayName()) : current.displayName();
            nameChanged = !nextName.equals(current.displayName());
            String nextDob = current.dob();
            String nextAdultConfirmedAt = current.adultConfirmedAt();
            if (dob != null) {
                DobResolution dobRes = resolveDobUpdate(dob, current.adultConfirmedAt());
                nextDob = dobRes.dob();
                nextAdultConfirmedAt = dobRes.adultConfirmedAt();
            }
            updated = new ViewerAccount(
                    current.id(),
                    current.email(),
                    nextName,
                    current.color(),
                    current.passwordHash(),
                    current.createdAt(),
                    current.resolvedAuthProvider(),
                    current.googleSub(),
                    current.resolvedAvatarUrl(),
                    current.sessionMinEpoch(),
                    nextDob,
                    nextAdultConfirmedAt,
                    avatarCrop != null ? avatarCrop : current.resolvedAvatarCrop(),
                    bgCrop != null ? bgCrop : current.resolvedBgCrop(),
                    country != null ? cleanText(country, 80, "") : current.resolvedCountry(),
                    city != null ? cleanText(city, 80, "") : current.resolvedCity(),
                    gender != null ? cleanText(gender, 40, "") : current.resolvedGender(),
                    relationshipStatus != null ? cleanText(relationshipStatus, 60, "") : current.resolvedRelationshipStatus(),
                    sexualOrientation != null ? cleanText(sexualOrientation, 60, "") : current.resolvedSexualOrientation(),
                    bio != null ? cleanText(bio, 1000, "") : current.resolvedBio()
            );
            persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
        }
        if (nameChanged) {
            AdminUsersService users = adminUsers();
            if (users != null) {
                users.onViewerProfileUpdated(updated);
            }
        }
        return toProfileView(updated);
    }

    /** Xoa avatar theo userId tu trang quan tri. */
    public ViewerProfileView adminClearAvatarByUserId(String userId) {
        if (userId == null || userId.isBlank()) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người dùng.");
        }
        ViewerAccount updated;
        String oldAvatarUrl;
        synchronized (this) {
            ViewerAccount current = accountsById.get(userId.trim());
            if (current == null) {
                throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người dùng.");
            }
            oldAvatarUrl = current.resolvedAvatarUrl();
            updated = current.withAvatarAndCrop("", CropBox.defaults());
            persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
        }
        deleteAvatarFileQuietly(oldAvatarUrl);
        syncSocialProfileFieldsQuietly(updated);
        return toProfileView(updated);
    }

    /** Doc thu vien da luu cua mot nguoi xem cho ngan chi tiet Admin. */
    public ViewerLibrary librarySnapshot(String userId) {
        if (userId == null || userId.isBlank()) {
            return ViewerLibrary.empty();
        }
        return state.libraries().getOrDefault(userId, ViewerLibrary.empty());
    }

    /** Dat lai mat khau nguoi xem tu trang quan tri va luu ngay xuong dia. */
    public synchronized void adminSetPassword(String userId, String newPlainPassword) {
        if (newPlainPassword == null || newPlainPassword.isBlank()
                || newPlainPassword.length() < 6 || newPlainPassword.length() > 128) {
            throw new IllegalArgumentException("Mật khẩu phải từ 6 đến 128 ký tự.");
        }
        String newHash = hashPassword(newPlainPassword);
        List<ViewerAccount> nextAccounts = new ArrayList<>(state.accounts().size());
        boolean found = false;
        for (ViewerAccount acc : state.accounts()) {
            if (acc.id().equals(userId)) {
                found = true;
                nextAccounts.add(acc.withPasswordHash(newHash));
            } else {
                nextAccounts.add(acc);
            }
        }
        if (!found) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người xem.");
        }
        persistAndSwap(state.withAccounts(List.copyOf(nextAccounts)));
    }

    /** Xoa vinh vien tai khoan nguoi xem va thu vien cua ho tu trang quan tri. */
    public synchronized void adminDeleteAccount(String userId) {
        if (userId == null || userId.isBlank()) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người xem.");
        }
        ViewerAccount removed = null;
        List<ViewerAccount> nextAccounts = new ArrayList<>(state.accounts().size());
        for (ViewerAccount acc : state.accounts()) {
            if (acc.id().equals(userId)) {
                removed = acc;
            } else {
                nextAccounts.add(acc);
            }
        }
        if (removed == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người xem.");
        }
        Map<String, ViewerLibrary> nextLibs = new LinkedHashMap<>(state.libraries());
        nextLibs.remove(userId);
        persistAndSwap(new PersistedViewerState(
                state.hmacSecretBase64(),
                List.copyOf(nextAccounts),
                Collections.unmodifiableMap(nextLibs)
        ));
        deleteAvatarFileQuietly(removed.resolvedAvatarUrl());
    }

    /** Tra cuu nhanh URL avatar theo userId trong O(1). */
    public String avatarUrlByUserId(String userId) {
        if (userId == null || userId.isBlank()) {
            return null;
        }
        ViewerAccount account = accountsById.get(userId);
        if (account == null) {
            return null;
        }
        String url = account.resolvedAvatarUrl();
        return url.isEmpty() ? null : url;
    }

    /** Giai ma an toan X-Viewer-Token (tra ve null neu sai/het han/bi thu hoi/bi khoa). */
    public String resolveUserIdIfValid(String token) {
        try {
            return requireAuthenticatedAccount(token).id();
        } catch (RuntimeException ex) {
            return null;
        }
    }

    /** Giai ma token cua tai khoan da dang ky (chi tai khoan dang ky moi co backend token). */
    public String resolveRegisteredUserId(String token) {
        return resolveUserIdIfValid(token);
    }

    /** Cap nhat ngay sinh va moc xac nhan du 18 tuoi cho tai khoan da dang ky. */
    public synchronized ViewerProfileView updateAdultAge(String viewerId, String dob, boolean selfDeclaredAdult) {
        if (!selfDeclaredAdult) {
            throw new IllegalArgumentException("Bạn phải xác nhận đã đủ 18 tuổi.");
        }
        String normalizedDob = SelfDeclaredAgeVerificationProvider.requireValidAdultDob(dob);
        ViewerAccount current = (viewerId == null || viewerId.isBlank()) ? null : accountsById.get(viewerId);
        if (current == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người xem.");
        }
        ViewerAccount updated = current.withAdultAge(normalizedDob, Instant.now().toString());
        persistAndSwap(state.withAccounts(replaceAccountInList(state.accounts(), updated)));
        return toProfileView(updated);
    }

    /** Kiem tra tai khoan da xac nhan du 18 tuoi va co ngay sinh hop le hay chua. */
    public boolean isAdultEligible(String viewerId) {
        if (viewerId == null || viewerId.isBlank()) {
            return false;
        }
        return isAdultEligible(accountsById.get(viewerId));
    }

    /** Lay ngay sinh da luu cua tai khoan (tra ve null neu chua khai bao). */
    public String findDobByUserId(String viewerId) {
        if (viewerId == null || viewerId.isBlank()) {
            return null;
        }
        ViewerAccount account = accountsById.get(viewerId);
        return (account == null || account.dob() == null || account.dob().isBlank()) ? null : account.dob();
    }

    private static boolean isAdultEligible(ViewerAccount account) {
        return account != null
                && account.adultConfirmedAt() != null
                && !account.adultConfirmedAt().isBlank()
                && SelfDeclaredAgeVerificationProvider.parseAdultDob(account.dob()) != null;
    }

    /** Giai ma token hop le ve mat chu ky HMAC va han su dung, khong kiem tra ban (dung cho Support). */
    public String resolveUserIdFromValidHmacToken(String token) {
        VerifiedToken vt = verifyHmacTokenWithoutBanCheck(token);
        return vt != null ? vt.account().id() : null;
    }

    /** Xac thuc X-Viewer-Token cho Pulse/Support/Ack va tra ve userId. */
    public String authenticateTokenUserId(String token) {
        return requireAuthenticatedAccount(token).id();
    }

    private AdminUsersService adminUsers() {
        return adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
    }

    private AdminOpsService adminOps() {
        return adminOpsProvider != null ? adminOpsProvider.getIfAvailable() : null;
    }

    // ------------------------------------------------------------------ xac thuc token & mat khau

    private record VerifiedToken(ViewerAccount account, long iatMs) {}

    private VerifiedToken verifyHmacTokenWithoutBanCheck(String token) {
        if (token == null || token.isBlank()) {
            return null;
        }
        String trimmed = token.trim();
        int dot = trimmed.indexOf('.');
        if (dot <= 0 || dot == trimmed.length() - 1) {
            return null;
        }

        String payloadB64 = trimmed.substring(0, dot);
        String sigB64 = trimmed.substring(dot + 1);

        byte[] providedSig;
        try {
            providedSig = Base64.getUrlDecoder().decode(sigB64);
        } catch (IllegalArgumentException ex) {
            return null;
        }

        byte[] expectedSig = hmacSha256(payloadB64.getBytes(StandardCharsets.UTF_8));
        if (!MessageDigest.isEqual(providedSig, expectedSig)) {
            return null;
        }

        String[] parts;
        long expMs;
        long iatMs;
        try {
            String decoded = new String(Base64.getUrlDecoder().decode(payloadB64), StandardCharsets.UTF_8);
            parts = decoded.split("\\|", 4);
            if (parts.length != 3 && parts.length != 4) {
                return null;
            }
            expMs = Long.parseLong(parts[2]);
            iatMs = parts.length == 4 ? Long.parseLong(parts[3]) : (expMs - TOKEN_TTL_MS);
        } catch (RuntimeException ex) {
            return null;
        }

        if (System.currentTimeMillis() > expMs) {
            return null;
        }

        String userId = parts[0];
        String email = parts[1];
        ViewerAccount account = accountsById.get(userId);
        if (account != null && account.email().equals(email)) {
            return new VerifiedToken(account, iatMs);
        }
        return null;
    }

    private ViewerAccount requireAuthenticatedAccount(String token) {
        VerifiedToken vt = verifyHmacTokenWithoutBanCheck(token);
        if (vt == null) {
            throw new UnauthorizedException("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        }
        if (vt.account().sessionMinEpoch() > 0 && vt.iatMs() < vt.account().sessionMinEpoch()) {
            throw UnauthorizedException.sessionReplaced(
                    "SESSION_REPLACED: Phiên đăng nhập đã hết hiệu lực, vui lòng đăng nhập lại.");
        }
        AdminUsersService users = adminUsers();
        if (users != null) {
            users.assertViewerSessionValid(vt.account().id(), vt.iatMs());
        }
        return vt.account();
    }

    private IssuedToken issueToken(ViewerAccount account, long minEpoch) {
        long now = System.currentTimeMillis();
        long iatMs = Math.max(now, minEpoch + 1);
        long expMs = now + TOKEN_TTL_MS;
        String payload = Base64.getUrlEncoder().withoutPadding().encodeToString(
                (account.id() + "|" + account.email() + "|" + expMs + "|" + iatMs).getBytes(StandardCharsets.UTF_8));
        String sig = Base64.getUrlEncoder().withoutPadding().encodeToString(
                hmacSha256(payload.getBytes(StandardCharsets.UTF_8)));
        return new IssuedToken(payload + "." + sig, iatMs);
    }

    private record IssuedToken(String token, long iatMs) {}

    private byte[] hmacSha256(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(hmacKey, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể ký token xác thực.", ex);
        }
    }

    private String hashPassword(String plain) {
        byte[] salt = new byte[SALT_BYTES];
        random.nextBytes(salt);
        byte[] derived = pbkdf2(plain.toCharArray(), salt, PBKDF2_ITERATIONS, PBKDF2_KEY_BITS);
        return Base64.getEncoder().encodeToString(salt) + ":" + Base64.getEncoder().encodeToString(derived);
    }

    private static boolean verifyPassword(String plain, String stored) {
        if (plain == null || stored == null) {
            return false;
        }
        int sep = stored.indexOf(':');
        if (sep <= 0 || sep == stored.length() - 1) {
            return false;
        }
        try {
            byte[] salt = Base64.getDecoder().decode(stored.substring(0, sep));
            byte[] expected = Base64.getDecoder().decode(stored.substring(sep + 1));
            if (salt.length == 0 || expected.length == 0) {
                return false;
            }
            byte[] actual = pbkdf2(plain.toCharArray(), salt, PBKDF2_ITERATIONS, expected.length * 8);
            return MessageDigest.isEqual(actual, expected);
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static byte[] pbkdf2(char[] password, byte[] salt, int iterations, int keyBits) {
        PBEKeySpec spec = new PBEKeySpec(password, salt, iterations, keyBits);
        try {
            SecretKeyFactory factory = SecretKeyFactory.getInstance(PBKDF2_ALGORITHM);
            return factory.generateSecret(spec).getEncoded();
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể băm mật khẩu.", ex);
        } finally {
            spec.clearPassword();
        }
    }

    // ------------------------------------------------------------------ luu tru nguyen tu

    private Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    private Path stateFile() {
        return dataDir().resolve("viewer-state.json");
    }

    private Path avatarDir() {
        return dataDir().resolve("viewer-avatars");
    }

    private Path backgroundDir() {
        return dataDir().resolve("viewer-backgrounds");
    }

    private PersistedViewerState loadOrDefault() {
        Path path = stateFile();
        if (!Files.exists(path)) {
            return PersistedViewerState.defaults();
        }
        try {
            PersistedViewerState loaded = mapper.readValue(path.toFile(), PersistedViewerState.class);
            return loaded == null ? PersistedViewerState.defaults() : loaded.normalized();
        } catch (RuntimeException ex) {
            log.warn("[viewer-state] Tep {} hong ({}), dung trang thai mac dinh.", path, ex.getMessage());
            return PersistedViewerState.defaults();
        }
    }

    private void setMemoryState(PersistedViewerState next) {
        Map<String, ViewerAccount> index = new LinkedHashMap<>(Math.max(16, next.accounts().size()));
        for (ViewerAccount account : next.accounts()) {
            if (account != null && account.id() != null) {
                index.put(account.id(), account);
            }
        }
        this.accountsById = Collections.unmodifiableMap(index);
        this.state = next;
    }

    private void persistAndSwap(PersistedViewerState next) {
        try {
            writeToDisk(next);
            setMemoryState(next);
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu người xem xuống ổ đĩa.", ex);
        }
    }

    private void writeToDisk(PersistedViewerState target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = Files.createTempFile(dir, "viewer-state", ".tmp");
        try {
            mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), target);
            try {
                Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    // ------------------------------------------------------------------ helpers

    private ViewerAccount findAccountByEmail(String email) {
        for (ViewerAccount account : state.accounts()) {
            if (account.email().equals(email)) {
                return account;
            }
        }
        return null;
    }

    private void recordLoginFailure(String key, long now) {
        if (loginAttempts.size() > 10_000) {
            loginAttempts.entrySet().removeIf(entry -> now - entry.getValue().windowStart() >= LOGIN_WINDOW_MS);
        }
        loginAttempts.compute(key, (k, existing) -> {
            if (existing == null || now - existing.windowStart() >= LOGIN_WINDOW_MS) {
                return new LoginAttempt(now, 1);
            }
            return new LoginAttempt(existing.windowStart(), existing.failures() + 1);
        });
    }

    private void recordForgotIpAttempt(String key, long now) {
        if (forgotIpAttempts.size() > 10_000) {
            forgotIpAttempts.entrySet().removeIf(entry -> now - entry.getValue().windowStart() >= FORGOT_IP_WINDOW_MS);
        }
        forgotIpAttempts.compute(key, (k, existing) -> {
            if (existing == null || now - existing.windowStart() >= FORGOT_IP_WINDOW_MS) {
                return new LoginAttempt(now, 1);
            }
            return new LoginAttempt(existing.windowStart(), existing.failures() + 1);
        });
    }

    private static List<ViewerAccount> replaceAccountInList(List<ViewerAccount> accounts, ViewerAccount updated) {
        List<ViewerAccount> nextAccounts = new ArrayList<>(accounts.size());
        for (ViewerAccount account : accounts) {
            nextAccounts.add(account.id().equals(updated.id()) ? updated : account);
        }
        return List.copyOf(nextAccounts);
    }

    private record ValidatedImage(String ext, byte[] bytes) {}

    private static String sanitizeFileId(String rawId) {
        String safeUserId = rawId == null ? "" : rawId.replaceAll("[^a-zA-Z0-9_-]", "");
        return safeUserId.isEmpty() ? "user" : safeUserId;
    }

    private static ValidatedImage validateAndReadImage(MultipartFile file, long maxBytes, String lowerLabel, String capLabel) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Chưa chọn " + lowerLabel + " để tải lên.");
        }
        if (file.getSize() > maxBytes) {
            throw new IllegalArgumentException(capLabel + " không được vượt quá 5 MB.");
        }

        String origName = file.getOriginalFilename();
        if (origName != null) {
            int dot = origName.lastIndexOf('.');
            if (dot >= 0 && dot < origName.length() - 1) {
                String origExt = origName.substring(dot + 1).trim().toLowerCase(Locale.ROOT);
                if (FORBIDDEN_AVATAR_EXTS.contains(origExt)) {
                    throw new IllegalArgumentException("Không hỗ trợ tệp SVG, HTML hoặc script làm " + lowerLabel + ".");
                }
            }
        }

        String rawCt = file.getContentType();
        String ct = "";
        if (rawCt != null) {
            int semi = rawCt.indexOf(';');
            ct = (semi >= 0 ? rawCt.substring(0, semi) : rawCt).trim().toLowerCase(Locale.ROOT);
        }

        byte[] bytes = readBoundedImageBytes(file, maxBytes, capLabel);
        if (bytes.length == 0) {
            throw new IllegalArgumentException(capLabel + " không được để trống.");
        }

        String magicExt = detectRasterImageExt(bytes);
        if (magicExt == null || !isMatchingAvatarContentType(ct, magicExt)) {
            throw new IllegalArgumentException("Chỉ chấp nhận ảnh JPEG, PNG, WebP hoặc GIF hợp lệ.");
        }
        return new ValidatedImage(magicExt, bytes);
    }

    private static byte[] readBoundedImageBytes(MultipartFile file, long maxBytes, String capLabel) {
        try (InputStream in = file.getInputStream();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(buf)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IllegalArgumentException(capLabel + " không được vượt quá 5 MB.");
                }
                out.write(buf, 0, read);
            }
            return out.toByteArray();
        } catch (IOException ex) {
            throw new IllegalStateException("Không đọc được dữ liệu ảnh tải lên.", ex);
        }
    }

    private static String detectRasterImageExt(byte[] bytes) {
        // JPEG: FF D8 FF
        if (bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xFF
                && (bytes[1] & 0xFF) == 0xD8
                && (bytes[2] & 0xFF) == 0xFF) {
            return "jpg";
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (bytes.length >= 8
                && (bytes[0] & 0xFF) == 0x89
                && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
                && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A) {
            return "png";
        }
        // GIF87a / GIF89a
        if (bytes.length >= 6
                && bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F'
                && bytes[3] == '8' && (bytes[4] == '7' || bytes[4] == '9') && bytes[5] == 'a') {
            return "gif";
        }
        // RIFF....WEBP
        if (bytes.length >= 12
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "webp";
        }
        return null;
    }

    private static boolean isAnimatedWebp(byte[] bytes) {
        if (bytes == null || bytes.length < 24) return false;
        // Quet chuoi 4-byte ANIM hoac ANMF trong header VP8X của container WebP
        int scanLimit = Math.min(bytes.length - 4, 4096);
        for (int i = 12; i <= scanLimit; i++) {
            if (bytes[i] == 'A' && bytes[i + 1] == 'N'
                    && ((bytes[i + 2] == 'I' && bytes[i + 3] == 'M')
                        || (bytes[i + 2] == 'M' && bytes[i + 3] == 'F'))) {
                return true;
            }
        }
        return false;
    }

    private static boolean isMatchingAvatarContentType(String ct, String ext) {
        return switch (ext) {
            case "jpg" -> "image/jpeg".equals(ct) || "image/jpg".equals(ct);
            case "png" -> "image/png".equals(ct);
            case "gif" -> "image/gif".equals(ct);
            case "webp" -> "image/webp".equals(ct);
            default -> false;
        };
    }

    private static void writeBytesAtomically(Path dir, Path target, byte[] bytes, String prefix) throws IOException {
        Files.createDirectories(dir);
        Path temp = Files.createTempFile(dir, prefix, ".tmp");
        try {
            Files.write(temp, bytes);
            try {
                Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            quietDelete(temp);
        }
    }

    private void deleteAvatarFileQuietly(String avatarUrl) {
        deleteImageByPrefix(avatarDir(), AVATAR_URL_PREFIX, avatarUrl);
    }

    public void deleteBackgroundFileQuietly(String bgUrl) {
        deleteImageByPrefix(backgroundDir(), BG_URL_PREFIX, bgUrl);
    }

    private void deleteImageByPrefix(Path dir, String prefix, String url) {
        if (url == null || !url.startsWith(prefix)) {
            return;
        }
        String fileName = url.substring(prefix.length()).trim();
        if (fileName.isEmpty() || ".".equals(fileName) || "..".equals(fileName)
                || !SAFE_AVATAR_FILE_NAME.matcher(fileName).matches()) {
            return;
        }
        Path root = dir.normalize();
        Path target = root.resolve(fileName).normalize();
        if (target.startsWith(root)) {
            quietDelete(target);
        }
    }

    private static void quietDelete(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (IOException ex) {
            log.debug("[viewer-media] Khong xoa duoc tep {}: {}", path, ex.getMessage());
        }
    }

    private ViewerProfileView toProfileView(ViewerAccount account) {
        AdminUsersService users = adminUsers();
        ViewerProfileExtras extras = users != null
                ? users.resolveProfileExtras(account.id())
                : ViewerProfileExtras.defaults();
        return new ViewerProfileView(
                account.id(),
                account.email(),
                account.displayName(),
                account.color(),
                account.createdAt(),
                account.resolvedAuthProvider(),
                account.hasPassword(),
                account.resolvedAvatarUrl(),
                extras.vipActive(),
                extras.tier(),
                extras.vipExpiresAt(),
                extras.vipThemeEnabled(),
                extras.vipBgUrl(),
                extras.communityRole(),
                null,
                extras.voiceBanExpiresAt(),
                extras.voiceBanReason(),
                account.dob(),
                isAdultEligible(account),
                extras.gifAllowed(),
                account.resolvedAvatarCrop(),
                account.resolvedBgCrop(),
                account.resolvedCountry(),
                account.resolvedCity(),
                account.resolvedGender(),
                account.resolvedRelationshipStatus(),
                account.resolvedSexualOrientation(),
                account.resolvedBio()
        );
    }

    private record DobResolution(String dob, String adultConfirmedAt) {}

    private static DobResolution resolveDobUpdate(String rawDob, String existingConfirmedAt) {
        if (rawDob == null || rawDob.isBlank()) {
            return new DobResolution(null, null);
        }
        String trimmed = rawDob.trim();
        java.time.LocalDate parsed;
        try {
            parsed = java.time.LocalDate.parse(trimmed, java.time.format.DateTimeFormatter.ISO_LOCAL_DATE);
        } catch (java.time.format.DateTimeParseException ex) {
            throw new IllegalArgumentException("Ngày sinh không đúng định dạng YYYY-MM-DD.");
        }
        java.time.LocalDate today = java.time.LocalDate.now(SelfDeclaredAgeVerificationProvider.VN_ZONE);
        if (parsed.isBefore(SelfDeclaredAgeVerificationProvider.MIN_DOB) || parsed.isAfter(today)) {
            throw new IllegalArgumentException("Ngày sinh không hợp lệ.");
        }
        boolean adult = !parsed.plusYears(18).isAfter(today);
        String confirmedAt = adult
                ? ((existingConfirmedAt != null && !existingConfirmedAt.isBlank())
                        ? existingConfirmedAt
                        : Instant.now().toString())
                : null;
        return new DobResolution(parsed.toString(), confirmedAt);
    }

    private static CropBox resolveCropBoxFromParams(Double x, Double y, Double scale) {
        if (x == null && y == null && scale == null) {
            return CropBox.defaults();
        }
        return new CropBox(
                x != null ? x : 50.0,
                y != null ? y : 50.0,
                scale != null ? scale : 1.0
        );
    }

    private void syncSocialProfileFieldsQuietly(ViewerAccount account) {
        AdultWarehouseStore adultStore = adultStoreProvider != null ? adultStoreProvider.getIfAvailable() : null;
        if (adultStore == null || account == null) {
            return;
        }
        String now = Instant.now().toString();
        SocialProfileRecord synced = adultStore.write(m -> {
            for (int i = 0; i < m.socialProfiles.size(); i++) {
                SocialProfileRecord sp = m.socialProfiles.get(i);
                if (account.id().equals(sp.userId())) {
                    SocialProfileRecord next = sp.withFullProfile(
                            sp.handle(),
                            account.resolvedBio(),
                            account.resolvedCountry(),
                            account.resolvedCity(),
                            account.resolvedGender(),
                            account.resolvedRelationshipStatus(),
                            account.resolvedSexualOrientation(),
                            account.resolvedAvatarCrop(),
                            account.resolvedBgCrop(),
                            sp.hideBackgroundPublic(),
                            now
                    );
                    m.socialProfiles.set(i, next);
                    return next;
                }
            }
            return null;
        });
        if (synced != null) {
            adultStore.syncSocialProfileToDb(synced);
        }
    }

    private static ViewerLibrary sanitizeLibrary(ViewerLibrary input) {
        if (input == null) {
            return new ViewerLibrary(List.of(), List.of(), List.of(), Map.of(), Instant.now().toString());
        }
        List<Object> cappedHistory = capList(input.history(), MAX_HISTORY);
        return new ViewerLibrary(
                capList(input.favorites(), MAX_FAVORITES),
                cappedHistory,
                capList(input.searches(), MAX_SEARCHES),
                sanitizePositions(input.positions(), cappedHistory),
                Instant.now().toString()
        );
    }

    private static List<Object> capList(List<Object> raw, int limit) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        List<Object> result = new ArrayList<>(Math.min(raw.size(), limit));
        for (Object item : raw) {
            if (item == null) {
                continue;
            }
            result.add(item);
            if (result.size() >= limit) {
                break;
            }
        }
        return List.copyOf(result);
    }

    private static Map<String, Integer> sanitizePositions(Map<String, Integer> raw) {
        return sanitizePositions(raw, List.of());
    }

    private static Map<String, Integer> sanitizePositions(Map<String, Integer> raw, List<Object> history) {
        if (raw == null || raw.isEmpty()) {
            return Map.of();
        }
        Map<String, Integer> cleaned = new LinkedHashMap<>();
        for (Map.Entry<String, Integer> entry : raw.entrySet()) {
            String key = entry.getKey();
            Integer val = entry.getValue();
            if (key == null || key.isBlank() || val == null || val <= 0) {
                continue;
            }
            String cleanKey = key.trim();
            if (cleanKey.length() > 200) {
                cleanKey = cleanKey.substring(0, 200);
            }
            // Dat lai vao cuoi neu trung khoa sau khi trim de giu thu tu moi nhat o duoi
            cleaned.remove(cleanKey);
            cleaned.put(cleanKey, val);
        }
        if (cleaned.size() <= MAX_POSITIONS) {
            return Collections.unmodifiableMap(cleaned);
        }

        List<String> orderedKeys = new ArrayList<>(cleaned.keySet());
        Set<String> keepKeys = new java.util.LinkedHashSet<>(MAX_POSITIONS);

        // Uu tien giu vi tri cua cac phim co trong lich su gan day truoc
        for (HistoryMovieRef ref : extractHistoryRefs(history)) {
            if (keepKeys.size() >= MAX_POSITIONS) {
                break;
            }
            for (int i = orderedKeys.size() - 1; i >= 0 && keepKeys.size() < MAX_POSITIONS; i--) {
                String k = orderedKeys.get(i);
                if (ref.matchesPositionKey(k)) {
                    keepKeys.add(k);
                }
            }
        }

        // Phan con lai giu cac muc moi nhat o duoi danh sach thay vi cat bo tu dau
        for (int i = orderedKeys.size() - 1; i >= 0 && keepKeys.size() < MAX_POSITIONS; i--) {
            keepKeys.add(orderedKeys.get(i));
        }

        Map<String, Integer> result = new LinkedHashMap<>(keepKeys.size());
        for (Map.Entry<String, Integer> entry : cleaned.entrySet()) {
            if (keepKeys.contains(entry.getKey())) {
                result.put(entry.getKey(), entry.getValue());
            }
        }
        return Collections.unmodifiableMap(result);
    }

    private static List<HistoryMovieRef> extractHistoryRefs(List<Object> history) {
        if (history == null || history.isEmpty()) {
            return List.of();
        }
        List<HistoryMovieRef> refs = new ArrayList<>(history.size());
        for (Object item : history) {
            if (!(item instanceof Map<?, ?> map)) {
                continue;
            }
            Object rawSlug = map.get("slug");
            if (rawSlug == null) {
                continue;
            }
            String slug = String.valueOf(rawSlug).trim().toLowerCase(Locale.ROOT);
            if (slug.isEmpty()) {
                continue;
            }
            Object rawProvider = map.get("provider");
            String provider = rawProvider == null ? "" : String.valueOf(rawProvider).trim().toLowerCase(Locale.ROOT);
            refs.add(new HistoryMovieRef(provider, slug));
        }
        return refs;
    }

    private record HistoryMovieRef(String provider, String slug) {
        boolean matchesPositionKey(String positionKey) {
            if (positionKey == null || positionKey.isEmpty()) {
                return false;
            }
            String low = positionKey.toLowerCase(Locale.ROOT);
            if (!provider.isEmpty() && (low.startsWith(provider + ":" + slug + ":") || low.equals(provider + ":" + slug))) {
                return true;
            }
            return low.contains(":" + slug + ":") || low.startsWith(slug + ":") || low.equals(slug);
        }
    }

    private static byte[] decodeSecretKey(String base64) {
        if (base64 == null || base64.isBlank()) {
            return null;
        }
        try {
            byte[] decoded = Base64.getDecoder().decode(base64.trim());
            return decoded.length >= 16 ? decoded : null;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static byte[] sha256Bytes(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static String normalizeEmail(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
    }

    private static String normalizeClientIp(String raw) {
        return (raw == null || raw.isBlank()) ? "local" : raw.trim();
    }

    private static String normalizeColor(String raw, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        return VALID_COLORS.contains(clean) ? clean : fallback;
    }

    private static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return fallback;
        }
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    // ------------------------------------------------------------------ Exceptions & Records

    public static class EmailExistsException extends RuntimeException {
        public EmailExistsException(String message) {
            super(message);
        }
    }

    public static class RateLimitException extends RuntimeException {
        public RateLimitException(String message) {
            super(message);
        }
    }

    public static class ForgotPasswordDisabledException extends RuntimeException {
        public ForgotPasswordDisabledException(String message) {
            super(message);
        }
    }

    public static class SmtpUnavailableException extends RuntimeException {
        public SmtpUnavailableException(String message) {
            super(message);
        }
    }

    record LoginAttempt(long windowStart, int failures) {}

    record OtpChallenge(byte[] otpSha256, long createdAtMs, long expiresAtMs, int failedAttempts) {
        OtpChallenge withFailedAttempts(int nextAttempts) {
            return new OtpChallenge(otpSha256, createdAtMs, expiresAtMs, nextAttempts);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ViewerAccount(
            String id,
            String email,
            String displayName,
            String color,
            String passwordHash,
            String createdAt,
            String authProvider,
            String googleSub,
            String avatarUrl,
            long sessionMinEpoch,
            String dob,
            String adultConfirmedAt,
            CropBox avatarCrop,
            CropBox bgCrop,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            String bio
    ) {
        public ViewerAccount(String id, String email, String displayName, String color, String passwordHash, String createdAt) {
            this(id, email, displayName, color, passwordHash, createdAt, "local", null, "", 0L, null, null);
        }

        public ViewerAccount(String id, String email, String displayName, String color, String passwordHash, String createdAt,
                             String authProvider, String googleSub) {
            this(id, email, displayName, color, passwordHash, createdAt, authProvider, googleSub, "", 0L, null, null);
        }

        public ViewerAccount(String id, String email, String displayName, String color, String passwordHash, String createdAt,
                             String authProvider, String googleSub, String avatarUrl) {
            this(id, email, displayName, color, passwordHash, createdAt, authProvider, googleSub, avatarUrl, 0L, null, null);
        }

        public ViewerAccount(String id, String email, String displayName, String color, String passwordHash, String createdAt,
                             String authProvider, String googleSub, String avatarUrl, long sessionMinEpoch) {
            this(id, email, displayName, color, passwordHash, createdAt, authProvider, googleSub, avatarUrl, sessionMinEpoch, null, null);
        }

        public ViewerAccount(String id, String email, String displayName, String color, String passwordHash, String createdAt,
                             String authProvider, String googleSub, String avatarUrl, long sessionMinEpoch,
                             String dob, String adultConfirmedAt) {
            this(id, email, displayName, color, passwordHash, createdAt, authProvider, googleSub, avatarUrl,
                    sessionMinEpoch, dob, adultConfirmedAt,
                    CropBox.defaults(), CropBox.defaults(), "", "", "", "", "", "");
        }

        @JsonCreator
        public static ViewerAccount fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("email") String email,
                @JsonProperty("displayName") String displayName,
                @JsonProperty("color") String color,
                @JsonProperty("passwordHash") String passwordHash,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("authProvider") String authProvider,
                @JsonProperty("googleSub") String googleSub,
                @JsonProperty("avatarUrl") String avatarUrl,
                @JsonProperty("sessionMinEpoch") Long sessionMinEpoch,
                @JsonProperty("dob") String dob,
                @JsonProperty("adultConfirmedAt") String adultConfirmedAt,
                @JsonProperty("avatarCrop") CropBox avatarCrop,
                @JsonProperty("bgCrop") CropBox bgCrop,
                @JsonProperty("country") String country,
                @JsonProperty("city") String city,
                @JsonProperty("gender") String gender,
                @JsonProperty("relationshipStatus") String relationshipStatus,
                @JsonProperty("sexualOrientation") String sexualOrientation,
                @JsonProperty("bio") String bio
        ) {
            return new ViewerAccount(
                    id, email, displayName, color, passwordHash, createdAt,
                    authProvider, googleSub, avatarUrl,
                    sessionMinEpoch == null ? 0L : Math.max(0L, sessionMinEpoch),
                    normalizeOptionalField(dob),
                    normalizeOptionalField(adultConfirmedAt),
                    avatarCrop != null ? avatarCrop : CropBox.defaults(),
                    bgCrop != null ? bgCrop : CropBox.defaults(),
                    cleanOptionalText(country, 80),
                    cleanOptionalText(city, 80),
                    cleanOptionalText(gender, 40),
                    cleanOptionalText(relationshipStatus, 60),
                    cleanOptionalText(sexualOrientation, 60),
                    cleanOptionalText(bio, 1000)
            );
        }

        public ViewerAccount withAvatarUrl(String nextAvatarUrl) {
            return new ViewerAccount(
                    id, email, displayName, color, passwordHash, createdAt,
                    resolvedAuthProvider(), googleSub, nextAvatarUrl == null ? "" : nextAvatarUrl.trim(),
                    sessionMinEpoch, dob, adultConfirmedAt,
                    resolvedAvatarCrop(), resolvedBgCrop(), resolvedCountry(), resolvedCity(),
                    resolvedGender(), resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        public ViewerAccount withAvatarAndCrop(String nextAvatarUrl, CropBox nextCrop) {
            return new ViewerAccount(
                    id, email, displayName, color, passwordHash, createdAt,
                    resolvedAuthProvider(), googleSub, nextAvatarUrl == null ? "" : nextAvatarUrl.trim(),
                    sessionMinEpoch, dob, adultConfirmedAt,
                    nextCrop != null ? nextCrop : CropBox.defaults(), resolvedBgCrop(),
                    resolvedCountry(), resolvedCity(), resolvedGender(),
                    resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        public ViewerAccount withBgCrop(CropBox nextCrop) {
            return new ViewerAccount(
                    id, email, displayName, color, passwordHash, createdAt,
                    resolvedAuthProvider(), googleSub, resolvedAvatarUrl(),
                    sessionMinEpoch, dob, adultConfirmedAt,
                    resolvedAvatarCrop(), nextCrop != null ? nextCrop : CropBox.defaults(),
                    resolvedCountry(), resolvedCity(), resolvedGender(),
                    resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        public ViewerAccount withAdultAge(String nextDob, String nextAdultConfirmedAt) {
            return new ViewerAccount(
                    id, email, displayName, color, passwordHash, createdAt,
                    resolvedAuthProvider(), googleSub, resolvedAvatarUrl(),
                    sessionMinEpoch, normalizeOptionalField(nextDob), normalizeOptionalField(nextAdultConfirmedAt),
                    resolvedAvatarCrop(), resolvedBgCrop(), resolvedCountry(), resolvedCity(),
                    resolvedGender(), resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        public ViewerAccount withDisplayName(String nextDisplayName) {
            return new ViewerAccount(
                    id, email, nextDisplayName, color, passwordHash, createdAt,
                    resolvedAuthProvider(), googleSub, resolvedAvatarUrl(),
                    sessionMinEpoch, dob, adultConfirmedAt,
                    resolvedAvatarCrop(), resolvedBgCrop(), resolvedCountry(), resolvedCity(),
                    resolvedGender(), resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        public ViewerAccount withPasswordHash(String nextHash) {
            return new ViewerAccount(
                    id, email, displayName, color, nextHash, createdAt,
                    resolvedAuthProvider(), googleSub, resolvedAvatarUrl(),
                    sessionMinEpoch, dob, adultConfirmedAt,
                    resolvedAvatarCrop(), resolvedBgCrop(), resolvedCountry(), resolvedCity(),
                    resolvedGender(), resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        public ViewerAccount withPasswordAndEpoch(String nextHash, long nextEpoch) {
            return new ViewerAccount(
                    id, email, displayName, color, nextHash, createdAt,
                    resolvedAuthProvider(), googleSub, resolvedAvatarUrl(),
                    nextEpoch, dob, adultConfirmedAt,
                    resolvedAvatarCrop(), resolvedBgCrop(), resolvedCountry(), resolvedCity(),
                    resolvedGender(), resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        public ViewerAccount withSessionMinEpoch(long nextEpoch) {
            return new ViewerAccount(
                    id, email, displayName, color, passwordHash, createdAt,
                    resolvedAuthProvider(), googleSub, resolvedAvatarUrl(),
                    nextEpoch, dob, adultConfirmedAt,
                    resolvedAvatarCrop(), resolvedBgCrop(), resolvedCountry(), resolvedCity(),
                    resolvedGender(), resolvedRelationshipStatus(), resolvedSexualOrientation(), resolvedBio());
        }

        private static String normalizeOptionalField(String raw) {
            return (raw == null || raw.isBlank()) ? null : raw.trim();
        }

        private static String cleanOptionalText(String raw, int maxLen) {
            if (raw == null || raw.isBlank()) {
                return "";
            }
            String trimmed = raw.trim();
            return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
        }

        public CropBox resolvedAvatarCrop() {
            return avatarCrop != null ? avatarCrop : CropBox.defaults();
        }

        public CropBox resolvedBgCrop() {
            return bgCrop != null ? bgCrop : CropBox.defaults();
        }

        public String resolvedCountry() {
            return country == null ? "" : country;
        }

        public String resolvedCity() {
            return city == null ? "" : city;
        }

        public String resolvedGender() {
            return gender == null ? "" : gender;
        }

        public String resolvedRelationshipStatus() {
            return relationshipStatus == null ? "" : relationshipStatus;
        }

        public String resolvedSexualOrientation() {
            return sexualOrientation == null ? "" : sexualOrientation;
        }

        public String resolvedBio() {
            return bio == null ? "" : bio;
        }

        public String resolvedAuthProvider() {
            return (authProvider != null && !authProvider.isBlank()) ? authProvider.trim() : "local";
        }

        public String resolvedAvatarUrl() {
            return avatarUrl == null ? "" : avatarUrl.trim();
        }

        public boolean hasPassword() {
            return passwordHash != null && !passwordHash.isBlank();
        }
    }

    public record ViewerProfileView(
            String id,
            String email,
            String name,
            String color,
            String createdAt,
            String authProvider,
            boolean hasPassword,
            String avatarUrl,
            boolean vipActive,
            String tier,
            String vipExpiresAt,
            boolean vipThemeEnabled,
            String vipBgUrl,
            String communityRole,
            IpChangeNotice ipChangeNotice,
            String voiceBanExpiresAt,
            String voiceBanReason,
            String dob,
            boolean adultVerified,
            boolean gifAllowed,
            CropBox avatarCrop,
            CropBox bgCrop,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            String bio
    ) {
        public ViewerProfileView(String id, String email, String name, String color, String createdAt) {
            this(id, email, name, color, createdAt, "local", true, "");
        }

        public ViewerProfileView(String id, String email, String name, String color, String createdAt,
                                 String authProvider, boolean hasPassword) {
            this(id, email, name, color, createdAt, authProvider, hasPassword, "");
        }

        public ViewerProfileView(String id, String email, String name, String color, String createdAt,
                                 String authProvider, boolean hasPassword, String avatarUrl) {
            this(id, email, name, color, createdAt, authProvider, hasPassword, avatarUrl,
                    false, "free", null, true, null, "none", null, null, "", null, false);
        }

        public ViewerProfileView(String id, String email, String name, String color, String createdAt,
                                 String authProvider, boolean hasPassword, String avatarUrl,
                                 boolean vipActive, String tier, String vipExpiresAt,
                                 boolean vipThemeEnabled, String vipBgUrl, String communityRole,
                                 IpChangeNotice ipChangeNotice) {
            this(id, email, name, color, createdAt, authProvider, hasPassword, avatarUrl,
                    vipActive, tier, vipExpiresAt, vipThemeEnabled, vipBgUrl, communityRole,
                    ipChangeNotice, null, "", null, false);
        }

        public ViewerProfileView(String id, String email, String name, String color, String createdAt,
                                 String authProvider, boolean hasPassword, String avatarUrl,
                                 boolean vipActive, String tier, String vipExpiresAt,
                                 boolean vipThemeEnabled, String vipBgUrl, String communityRole,
                                 IpChangeNotice ipChangeNotice, String voiceBanExpiresAt, String voiceBanReason) {
            this(id, email, name, color, createdAt, authProvider, hasPassword, avatarUrl,
                    vipActive, tier, vipExpiresAt, vipThemeEnabled, vipBgUrl, communityRole,
                    ipChangeNotice, voiceBanExpiresAt, voiceBanReason, null, false);
        }

        public ViewerProfileView(String id, String email, String name, String color, String createdAt,
                                 String authProvider, boolean hasPassword, String avatarUrl,
                                 boolean vipActive, String tier, String vipExpiresAt,
                                 boolean vipThemeEnabled, String vipBgUrl, String communityRole,
                                 IpChangeNotice ipChangeNotice, String voiceBanExpiresAt, String voiceBanReason,
                                 String dob, boolean adultVerified) {
            this(id, email, name, color, createdAt, authProvider, hasPassword, avatarUrl,
                    vipActive, tier, vipExpiresAt, vipThemeEnabled, vipBgUrl, communityRole,
                    ipChangeNotice, voiceBanExpiresAt, voiceBanReason, dob, adultVerified,
                    false, CropBox.defaults(), CropBox.defaults(), "", "", "", "", "", "");
        }
    }

    public record AuthResult(
            ViewerProfileView user,
            String token
    ) {}

    public record ViewerLibrary(
            List<Object> favorites,
            List<Object> history,
            List<Object> searches,
            Map<String, Integer> positions,
            String updatedAt
    ) {
        public static ViewerLibrary empty() {
            return new ViewerLibrary(List.of(), List.of(), List.of(), Map.of(), null);
        }
    }

    public record RegisterInput(
            String email,
            String password,
            String confirmPassword,
            String name,
            String color,
            String dob
    ) {
        public RegisterInput(String email, String password, String name, String color) {
            this(email, password, null, name, color, null);
        }

        public RegisterInput(String email, String password, String confirmPassword, String name, String color) {
            this(email, password, confirmPassword, name, color, null);
        }
    }

    public record LoginInput(
            String email,
            String password
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ProfileUpdateInput(
            String name,
            String color,
            String avatarUrl,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            String dob,
            String bio,
            CropBox avatarCrop,
            CropBox bgCrop
    ) {
        public ProfileUpdateInput(String name, String color) {
            this(name, color, null, null, null, null, null, null, null, null, null, null);
        }

        public ProfileUpdateInput(String name, String color, String avatarUrl) {
            this(name, color, avatarUrl, null, null, null, null, null, null, null, null, null);
        }
    }

    public record PersistedViewerState(
            String hmacSecretBase64,
            List<ViewerAccount> accounts,
            Map<String, ViewerLibrary> libraries
    ) {
        static PersistedViewerState defaults() {
            return new PersistedViewerState("", List.of(), Map.of());
        }

        PersistedViewerState normalized() {
            List<ViewerAccount> cleanAccounts = accounts == null
                    ? List.of()
                    : accounts.stream().filter(a -> a != null).toList();
            Map<String, ViewerLibrary> cleanLibraries = new LinkedHashMap<>();
            if (libraries != null) {
                for (Map.Entry<String, ViewerLibrary> entry : libraries.entrySet()) {
                    if (entry.getKey() != null && entry.getValue() != null) {
                        cleanLibraries.put(entry.getKey(), entry.getValue());
                    }
                }
            }
            return new PersistedViewerState(
                    hmacSecretBase64 == null ? "" : hmacSecretBase64.trim(),
                    List.copyOf(cleanAccounts),
                    Collections.unmodifiableMap(cleanLibraries)
            );
        }

        PersistedViewerState withAccounts(List<ViewerAccount> next) {
            return new PersistedViewerState(hmacSecretBase64, next, libraries);
        }

        PersistedViewerState withLibraries(Map<String, ViewerLibrary> next) {
            return new PersistedViewerState(hmacSecretBase64, accounts, next);
        }
    }
}
