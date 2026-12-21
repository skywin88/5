package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.service.admin.AdminAuthModels.PersistedRbacState;
import com.rapphim.warehouse.service.admin.AdminAuthModels.SecurityConfig;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffAccount;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Chuan hoa nhom vai tro RBAC, ma tran quyen mac dinh 7x9x4, bao ve khoa Lucian #184
 * cho {@code super_admin} va chuan hoa trang thai {@code admin-rbac.json}.
 */
public final class AdminRbacMatrix {

    public static final Pattern SLUG_PATTERN = Pattern.compile("^[a-zA-Z0-9_-]{2,48}$");
    public static final Set<String> RESERVED_SLUGS = Set.of(
            "admin", "cms", "login", "api", "_next", "mralex", "blocked", "favicon", "robots");

    private AdminRbacMatrix() {}

    public static String normalizeRoleStrict(String raw) {
        String normalized = mapRoleAlias(raw);
        if (normalized == null) {
            throw new IllegalArgumentException("Vai trò không hợp lệ: " + raw);
        }
        return normalized;
    }

    public static String normalizeRoleOrFallback(String raw, String fallback) {
        String normalized = mapRoleAlias(raw);
        return normalized != null ? normalized : fallback;
    }

    public static String toLegacyRole(String canonicalRole) {
        if (canonicalRole == null) {
            return "editor";
        }
        return switch (canonicalRole) {
            case "super_admin" -> "superadmin";
            case "content_admin" -> "admin";
            case "uploader" -> "editor";
            default -> canonicalRole;
        };
    }

    private static String mapRoleAlias(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "super_admin", "superadmin" -> "super_admin";
            case "content_admin", "admin" -> "content_admin";
            case "ad_manager" -> "ad_manager";
            case "moderator" -> "moderator";
            case "uploader", "editor" -> "uploader";
            case "compliance" -> "compliance";
            case "finance" -> "finance";
            default -> null;
        };
    }

    public static Map<String, Map<String, Boolean>> effectivePermissions(
            PersistedRbacState state, StaffAccount account) {
        Map<String, Map<String, Boolean>> base = state.rolePermissions().get(account.role());
        if (base == null) {
            base = defaultRoleMatrix().getOrDefault(account.role(), Map.of());
        }
        Map<String, Map<String, Boolean>> merged = new LinkedHashMap<>();
        for (String module : AdminAuthModels.MODULES) {
            Map<String, Boolean> row = new LinkedHashMap<>();
            Map<String, Boolean> baseMod = base.getOrDefault(module, Map.of());
            Map<String, Boolean> customMod = account.customPermissions() != null
                    ? account.customPermissions().get(module)
                    : null;
            for (String action : AdminAuthModels.ACTIONS) {
                boolean val = Boolean.TRUE.equals(baseMod.get(action));
                if (customMod != null && customMod.containsKey(action) && customMod.get(action) != null) {
                    val = customMod.get(action);
                }
                if ("super_admin".equals(account.role()) && ("users".equals(module) || "system".equals(module))) {
                    val = true;
                }
                row.put(action, val);
            }
            merged.put(module, Collections.unmodifiableMap(row));
        }
        return Collections.unmodifiableMap(merged);
    }

    public static PersistedRbacState normalizeState(PersistedRbacState raw) {
        Map<String, Map<String, Map<String, Boolean>>> defaults = defaultRoleMatrix();
        Map<String, Map<String, Map<String, Boolean>>> roles = new LinkedHashMap<>();
        for (String role : AdminAuthModels.ROLES) {
            Map<String, Map<String, Boolean>> rawRole = raw.rolePermissions() != null
                    ? raw.rolePermissions().get(role) : null;
            Map<String, Map<String, Boolean>> matrix = sanitizeRoleMatrix(role, rawRole, defaults.get(role));
            if ("moderator".equals(role) && !raw.moderatorRbacUpgraded()) {
                // Nang cap mot lan cho tep admin-rbac.json cu: mo toan quyen rooms & users cho Dieu phoi vien
                matrix.put("rooms", new LinkedHashMap<>(allTrue()));
                matrix.put("users", new LinkedHashMap<>(allTrue()));
            }
            if (!raw.adultRbacUpgraded()) {
                // Nang cap mot lan cho tep admin-rbac.json cu: bo sung quyen phan he adult cho cac vai tro mac dinh
                if ("super_admin".equals(role) || "content_admin".equals(role)) {
                    matrix.put("adult", new LinkedHashMap<>(allTrue()));
                } else if ("moderator".equals(role)) {
                    matrix.put("adult", new LinkedHashMap<>(perms(true, false, true, false)));
                }
            }
            roles.put(role, PersistedRbacState.immutableMatrix(matrix));
        }

        List<StaffAccount> cleanStaff = new ArrayList<>();
        if (raw.staffAccounts() != null) {
            for (StaffAccount s : raw.staffAccounts()) {
                if (s == null || s.username() == null || s.username().isBlank()) continue;
                String normRole = normalizeRoleOrFallback(s.role(), "uploader");
                cleanStaff.add(new StaffAccount(
                        s.id() != null && !s.id().isBlank() ? s.id() : UUID.randomUUID().toString(),
                        cleanUsername(s.username()),
                        cleanText(s.displayName(), 40, s.username()),
                        normRole,
                        s.passwordHash(),
                        s.enabled(),
                        sanitizeCustomOverrides(normRole, s.customPermissions()),
                        s.createdAt() != null ? s.createdAt() : Instant.now().toString()
                ));
            }
        }

        SecurityConfig sec = raw.security() != null ? raw.security() : SecurityConfig.defaults();
        String rawSlug = sec.adminSlug() == null ? "" : sec.adminSlug().trim();
        String slug = (!rawSlug.isEmpty() && SLUG_PATTERN.matcher(rawSlug).matches()
                && !RESERVED_SLUGS.contains(rawSlug.toLowerCase(Locale.ROOT)))
                ? rawSlug : "admin";
        List<String> cleanWl = new ArrayList<>();
        if (sec.ipWhitelist() != null) {
            for (String ip : sec.ipWhitelist()) {
                if (ip != null && !ip.isBlank() && cleanWl.size() < AdminAuthModels.MAX_IP_WHITELIST) {
                    try {
                        cleanWl.add(IpMatcher.normalizeTarget(ip));
                    } catch (IllegalArgumentException ignored) {}
                }
            }
        }
        int ttl = Math.max(AdminAuthModels.MIN_SESSION_TTL_HOURS,
                Math.min(AdminAuthModels.MAX_SESSION_TTL_HOURS,
                        sec.sessionTtlHours() <= 0 ? AdminAuthModels.DEFAULT_SESSION_TTL_HOURS : sec.sessionTtlHours()));

        return new PersistedRbacState(
                raw.hmacSecretBase64() == null ? "" : raw.hmacSecretBase64().trim(),
                raw.legacyStaffMigrated(),
                Collections.unmodifiableMap(roles),
                List.copyOf(cleanStaff),
                new SecurityConfig(slug, List.copyOf(cleanWl), ttl),
                true,
                true
        );
    }

    public static Map<String, Map<String, Boolean>> sanitizeRoleMatrix(
            String role,
            Map<String, Map<String, Boolean>> input,
            Map<String, Map<String, Boolean>> fallback) {
        Map<String, Map<String, Boolean>> result = new LinkedHashMap<>();
        for (String module : AdminAuthModels.MODULES) {
            Map<String, Boolean> row = new LinkedHashMap<>();
            Map<String, Boolean> inMod = input != null ? input.get(module) : null;
            Map<String, Boolean> fbMod = fallback != null ? fallback.get(module) : null;
            for (String action : AdminAuthModels.ACTIONS) {
                boolean val = (inMod != null && inMod.get(action) != null)
                        ? inMod.get(action)
                        : (fbMod != null && Boolean.TRUE.equals(fbMod.get(action)));
                if ("super_admin".equals(role) && ("users".equals(module) || "system".equals(module))) {
                    // Khoa cung Lucian #184: super_admin luon giu toan quyen users & system
                    val = true;
                }
                row.put(action, val);
            }
            result.put(module, row);
        }
        return result;
    }

    public static Map<String, Map<String, Boolean>> sanitizeCustomOverrides(
            String role, Map<String, Map<String, Boolean>> raw) {
        if (raw == null || raw.isEmpty()) return null;
        Map<String, Map<String, Boolean>> clean = new LinkedHashMap<>();
        for (String module : AdminAuthModels.MODULES) {
            Map<String, Boolean> inMod = raw.get(module);
            if (inMod == null || inMod.isEmpty()) continue;
            Map<String, Boolean> row = new LinkedHashMap<>();
            for (String action : AdminAuthModels.ACTIONS) {
                if (inMod.containsKey(action) && inMod.get(action) != null) {
                    boolean val = inMod.get(action);
                    if ("super_admin".equals(role) && ("users".equals(module) || "system".equals(module))) {
                        val = true;
                    }
                    row.put(action, val);
                }
            }
            if (!row.isEmpty()) clean.put(module, Collections.unmodifiableMap(row));
        }
        return clean.isEmpty() ? null : Collections.unmodifiableMap(clean);
    }

    public static Map<String, Map<String, Map<String, Boolean>>> defaultRoleMatrix() {
        Map<String, Map<String, Map<String, Boolean>>> matrix = new LinkedHashMap<>();
        matrix.put("super_admin", buildRole(Map.of(
                "overview", allTrue(), "studio", allTrue(), "ads", allTrue(), "movies", allTrue(),
                "streaming", allTrue(), "rooms", allTrue(), "users", allTrue(), "system", allTrue(),
                "adult", allTrue()
        )));
        matrix.put("content_admin", buildRole(Map.of(
                "overview", perms(true, false, false, false),
                "studio", allTrue(), "ads", allTrue(), "movies", allTrue(),
                "streaming", allTrue(), "rooms", allTrue(), "users", allTrue(),
                "system", perms(true, false, false, false),
                "adult", allTrue()
        )));
        matrix.put("ad_manager", buildRole(Map.of(
                "overview", perms(true, false, false, false),
                "studio", perms(true, false, false, false),
                "ads", allTrue()
        )));
        matrix.put("moderator", buildRole(Map.of(
                "overview", perms(true, false, false, false),
                "movies", perms(true, false, false, false),
                "rooms", allTrue(),
                "users", allTrue(),
                "adult", perms(true, false, true, false)
        )));
        matrix.put("uploader", buildRole(Map.of(
                "overview", perms(true, false, false, false),
                "movies", allTrue(),
                "streaming", perms(true, true, true, false)
        )));
        matrix.put("compliance", buildRole(Map.of(
                "overview", perms(true, false, false, false),
                "adult", perms(true, true, true, false),
                "users", perms(true, false, false, false)
        )));
        matrix.put("finance", buildRole(Map.of(
                "overview", perms(true, false, false, false),
                "adult", perms(true, false, true, false)
        )));
        return Collections.unmodifiableMap(matrix);
    }

    static String cleanUsername(String raw) {
        return raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_.-]", "");
    }

    static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    private static Map<String, Map<String, Boolean>> buildRole(Map<String, Map<String, Boolean>> overrides) {
        Map<String, Map<String, Boolean>> out = new LinkedHashMap<>();
        for (String module : AdminAuthModels.MODULES) {
            out.put(module, overrides.getOrDefault(module, perms(false, false, false, false)));
        }
        return Collections.unmodifiableMap(out);
    }

    private static Map<String, Boolean> allTrue() {
        return perms(true, true, true, true);
    }

    private static Map<String, Boolean> perms(boolean view, boolean create, boolean edit, boolean delete) {
        Map<String, Boolean> m = new LinkedHashMap<>();
        m.put("view", view);
        m.put("create", create);
        m.put("edit", edit);
        m.put("delete", delete);
        return Collections.unmodifiableMap(m);
    }
}
