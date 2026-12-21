package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.exception.UnauthorizedException;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Cac mo hinh du lieu va ngoai le cho he thong xac thuc & phan quyen RBAC quan tri.
 */
public final class AdminAuthModels {

    private AdminAuthModels() {}

    public static final List<String> MODULES = List.of(
            "overview", "studio", "ads", "movies", "streaming", "rooms", "users", "system", "adult"
    );

    public static final List<String> ACTIONS = List.of("view", "create", "edit", "delete");

    public static final List<String> ROLES = List.of(
            "super_admin", "content_admin", "ad_manager", "moderator", "uploader", "compliance", "finance"
    );

    public static final Map<String, String> ROLE_LABELS = Map.of(
            "super_admin", "Quản trị tối cao",
            "content_admin", "Quản trị nội dung",
            "ad_manager", "Quản lý quảng cáo",
            "moderator", "Điều phối viên",
            "uploader", "Đăng tải phim",
            "compliance", "Tuân thủ & Hồ sơ",
            "finance", "Tài chính & Quảng cáo"
    );

    public static final int MAX_IP_WHITELIST = 50;
    public static final int MIN_SESSION_TTL_HOURS = 1;
    public static final int MAX_SESSION_TTL_HOURS = 168;
    public static final int DEFAULT_SESSION_TTL_HOURS = 12;

    public static class AdminRateLimitException extends UnauthorizedException {
        public AdminRateLimitException(String message) {
            super(message);
        }
    }

    public record AdminPrincipal(
            String actor,
            String displayName,
            String role,
            Map<String, Map<String, Boolean>> permissions,
            String sessionToken
    ) {
        public boolean can(String module, String action) {
            if (permissions == null) {
                return false;
            }
            Map<String, Boolean> modPerms = permissions.get(module);
            return modPerms != null && Boolean.TRUE.equals(modPerms.get(action));
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record StaffAccount(
            String id,
            String username,
            String displayName,
            String role,
            String passwordHash,
            boolean enabled,
            Map<String, Map<String, Boolean>> customPermissions,
            String createdAt
    ) {}

    public record StaffView(
            String id,
            String username,
            String displayName,
            String role,
            String legacyRole,
            boolean enabled,
            Map<String, Map<String, Boolean>> customPermissions,
            Map<String, Map<String, Boolean>> effectivePermissions,
            String createdAt
    ) {}

    public record StaffSaveInput(
            String id,
            String username,
            String displayName,
            String role,
            String password,
            Boolean enabled,
            Map<String, Map<String, Boolean>> customPermissions
    ) {}

    public record RolePermissionsInput(
            String role,
            Map<String, Map<String, Boolean>> permissions
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SecurityConfig(
            String adminSlug,
            List<String> ipWhitelist,
            int sessionTtlHours
    ) {
        public static SecurityConfig defaults() {
            return new SecurityConfig("admin", List.of(), DEFAULT_SESSION_TTL_HOURS);
        }
    }

    public record SecurityConfigInput(
            String adminSlug,
            List<String> ipWhitelist,
            Integer sessionTtlHours
    ) {}

    public record RbacSnapshot(
            String actor,
            String currentRole,
            Map<String, Map<String, Map<String, Boolean>>> rolePermissions,
            List<StaffView> staff,
            SecurityConfig security,
            List<String> modules,
            List<String> actions,
            List<String> roles
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedRbacState(
            String hmacSecretBase64,
            boolean legacyStaffMigrated,
            Map<String, Map<String, Map<String, Boolean>>> rolePermissions,
            List<StaffAccount> staffAccounts,
            SecurityConfig security,
            boolean moderatorRbacUpgraded,
            boolean adultRbacUpgraded
    ) {
        public PersistedRbacState(
                String hmacSecretBase64,
                boolean legacyStaffMigrated,
                Map<String, Map<String, Map<String, Boolean>>> rolePermissions,
                List<StaffAccount> staffAccounts,
                SecurityConfig security
        ) {
            this(hmacSecretBase64, legacyStaffMigrated, rolePermissions, staffAccounts, security, false, false);
        }

        public PersistedRbacState(
                String hmacSecretBase64,
                boolean legacyStaffMigrated,
                Map<String, Map<String, Map<String, Boolean>>> rolePermissions,
                List<StaffAccount> staffAccounts,
                SecurityConfig security,
                boolean moderatorRbacUpgraded
        ) {
            this(hmacSecretBase64, legacyStaffMigrated, rolePermissions, staffAccounts, security,
                    moderatorRbacUpgraded, false);
        }

        @JsonCreator
        public static PersistedRbacState fromJson(
                @JsonProperty("hmacSecretBase64") String hmacSecretBase64,
                @JsonProperty("legacyStaffMigrated") Boolean legacyStaffMigrated,
                @JsonProperty("rolePermissions") Map<String, Map<String, Map<String, Boolean>>> rolePermissions,
                @JsonProperty("staffAccounts") List<StaffAccount> staffAccounts,
                @JsonProperty("security") SecurityConfig security,
                @JsonProperty("moderatorRbacUpgraded") Boolean moderatorRbacUpgraded,
                @JsonProperty("adultRbacUpgraded") Boolean adultRbacUpgraded
        ) {
            return new PersistedRbacState(
                    hmacSecretBase64,
                    Boolean.TRUE.equals(legacyStaffMigrated),
                    rolePermissions,
                    staffAccounts,
                    security,
                    Boolean.TRUE.equals(moderatorRbacUpgraded),
                    Boolean.TRUE.equals(adultRbacUpgraded)
            );
        }

        public static PersistedRbacState defaults() {
            return new PersistedRbacState(
                    "",
                    false,
                    Map.of(),
                    List.of(),
                    SecurityConfig.defaults(),
                    true,
                    true
            );
        }

        public PersistedRbacState withHmacSecret(String nextSecret) {
            return new PersistedRbacState(
                    nextSecret, legacyStaffMigrated, rolePermissions, staffAccounts, security,
                    moderatorRbacUpgraded, adultRbacUpgraded
            );
        }

        public PersistedRbacState withStaffAccounts(List<StaffAccount> nextStaff, boolean migrated) {
            return new PersistedRbacState(
                    hmacSecretBase64, migrated, rolePermissions, nextStaff, security,
                    moderatorRbacUpgraded, adultRbacUpgraded
            );
        }

        public PersistedRbacState withRolePermissions(Map<String, Map<String, Map<String, Boolean>>> nextRoles) {
            return new PersistedRbacState(
                    hmacSecretBase64, legacyStaffMigrated, nextRoles, staffAccounts, security, true, true
            );
        }

        public PersistedRbacState withSecurity(SecurityConfig nextSecurity) {
            return new PersistedRbacState(
                    hmacSecretBase64, legacyStaffMigrated, rolePermissions, staffAccounts, nextSecurity,
                    moderatorRbacUpgraded, adultRbacUpgraded
            );
        }

        public static Map<String, Map<String, Boolean>> immutableMatrix(Map<String, Map<String, Boolean>> source) {
            Map<String, Map<String, Boolean>> copy = new LinkedHashMap<>();
            for (Map.Entry<String, Map<String, Boolean>> entry : source.entrySet()) {
                copy.put(entry.getKey(), Collections.unmodifiableMap(new LinkedHashMap<>(entry.getValue())));
            }
            return Collections.unmodifiableMap(copy);
        }
    }
}
