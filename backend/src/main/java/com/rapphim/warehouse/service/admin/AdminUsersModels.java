package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaRules;

import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Mo hinh du lieu, hang so gioi han bo nho, ngoai le va tien ich chuan hoa cho nguoi dung hop nhat.
 */
public final class AdminUsersModels {

    private AdminUsersModels() {}

    public static final int MAX_IP_HISTORY = 20;
    public static final int MAX_BLOCKED_IPS = 500;
    public static final int MAX_WARNINGS = 100;
    public static final int MAX_TICKETS = 200;
    public static final int MAX_MESSAGES = 40;
    public static final int MAX_INTERACTIONS = 30;

    public static final Set<String> VALID_BAN_STATUSES = Set.of("none", "temporary", "permanent", "shadowban");
    public static final Set<String> VALID_SEVERITIES = Set.of("info", "warning", "critical");
    public static final Set<String> VALID_COMMUNITY_ROLES = Set.of("none", "mod");

    public static class IpBlockedException extends RuntimeException {
        public IpBlockedException(String message) {
            super(message);
        }
    }

    public static class ViewerBannedException extends RuntimeException {
        private final String banStatus;
        private final String banExpiresAt;

        public ViewerBannedException(String message, String banStatus, String banExpiresAt) {
            super(message);
            this.banStatus = banStatus;
            this.banExpiresAt = banExpiresAt;
        }

        public String getBanStatus() {
            return banStatus;
        }

        public String getBanExpiresAt() {
            return banExpiresAt;
        }
    }

    public record IpHistoryEntry(
            String ip, String geo, String device, String os, String browser, String userAgent, String seenAt
    ) {}

    public record InteractionLog(String id, String action, String detail, String ip, String at) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record IpChangeNotice(
            String previousIp,
            String currentIp,
            String currentGeo,
            String currentDevice,
            String detectedAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record WatchingSnapshot(
            String title,
            String episode,
            String kind,
            String slug,
            String provider,
            String updatedAt
    ) {
        public boolean sameMediaAs(WatchingSnapshot other) {
            if (other == null) return false;
            return java.util.Objects.equals(title, other.title)
                    && java.util.Objects.equals(episode, other.episode)
                    && java.util.Objects.equals(kind, other.kind)
                    && java.util.Objects.equals(slug, other.slug)
                    && java.util.Objects.equals(provider, other.provider);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record UnifiedUser(
            String shortId,
            String userId,
            String email,
            String name,
            String color,
            boolean verified,
            String tier,
            String vipExpiresAt,
            String banStatus,
            String banReason,
            String banExpiresAt,
            long sessionMinEpoch,
            long lastTokenEpoch,
            String note,
            String currentIp,
            String currentGeo,
            String currentDevice,
            String lastSeenAt,
            String createdAt,
            String updatedAt,
            List<IpHistoryEntry> ipHistory,
            List<InteractionLog> interactionLogs,
            List<String> preferredGenres,
            String personalityLabel,
            boolean vipThemeEnabled,
            String communityRole,
            String vipBgUrl,
            IpChangeNotice pendingIpAlert,
            String onlineSinceAt,
            WatchingSnapshot watchingNow,
            String voiceBanExpiresAt,
            String voiceBanReason,
            boolean gifAllowed
    ) {
        public UnifiedUser(
                String shortId, String userId, String email, String name, String color,
                boolean verified, String tier, String vipExpiresAt, String banStatus,
                String banReason, String banExpiresAt, long sessionMinEpoch, long lastTokenEpoch,
                String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt,
                List<IpHistoryEntry> ipHistory, List<InteractionLog> interactionLogs,
                List<String> preferredGenres, String personalityLabel,
                boolean vipThemeEnabled, String communityRole, String vipBgUrl,
                IpChangeNotice pendingIpAlert, String onlineSinceAt, WatchingSnapshot watchingNow,
                String voiceBanExpiresAt, String voiceBanReason
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipExpiresAt, banStatus,
                    banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note, currentIp,
                    currentGeo, currentDevice, lastSeenAt, createdAt, updatedAt, ipHistory,
                    interactionLogs, preferredGenres, personalityLabel, vipThemeEnabled, communityRole,
                    vipBgUrl, pendingIpAlert, onlineSinceAt, watchingNow, voiceBanExpiresAt, voiceBanReason, false);
        }

        public UnifiedUser(
                String shortId, String userId, String email, String name, String color,
                boolean verified, String tier, String vipExpiresAt, String banStatus,
                String banReason, String banExpiresAt, long sessionMinEpoch, long lastTokenEpoch,
                String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt,
                List<IpHistoryEntry> ipHistory, List<InteractionLog> interactionLogs,
                List<String> preferredGenres, String personalityLabel,
                boolean vipThemeEnabled, String communityRole, String vipBgUrl,
                IpChangeNotice pendingIpAlert, String onlineSinceAt, WatchingSnapshot watchingNow
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipExpiresAt, banStatus,
                    banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note, currentIp,
                    currentGeo, currentDevice, lastSeenAt, createdAt, updatedAt, ipHistory,
                    interactionLogs, preferredGenres, personalityLabel, vipThemeEnabled, communityRole,
                    vipBgUrl, pendingIpAlert, onlineSinceAt, watchingNow, null, "", false);
        }
        public UnifiedUser(
                String shortId, String userId, String email, String name, String color,
                boolean verified, String tier, String vipExpiresAt, String banStatus,
                String banReason, String banExpiresAt, long sessionMinEpoch, long lastTokenEpoch,
                String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt,
                List<IpHistoryEntry> ipHistory, List<InteractionLog> interactionLogs
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipExpiresAt, banStatus,
                    banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note, currentIp,
                    currentGeo, currentDevice, lastSeenAt, createdAt, updatedAt, ipHistory,
                    interactionLogs, List.of(), "", true, "none", null, null, null, null, null, "");
        }

        public UnifiedUser(
                String shortId, String userId, String email, String name, String color,
                boolean verified, String tier, String vipExpiresAt, String banStatus,
                String banReason, String banExpiresAt, long sessionMinEpoch, long lastTokenEpoch,
                String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt,
                List<IpHistoryEntry> ipHistory, List<InteractionLog> interactionLogs,
                List<String> preferredGenres, String personalityLabel
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipExpiresAt, banStatus,
                    banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note, currentIp,
                    currentGeo, currentDevice, lastSeenAt, createdAt, updatedAt, ipHistory,
                    interactionLogs, preferredGenres, personalityLabel, true, "none", null, null, null, null, null, "");
        }

        public UnifiedUser(
                String shortId, String userId, String email, String name, String color,
                boolean verified, String tier, String vipExpiresAt, String banStatus,
                String banReason, String banExpiresAt, long sessionMinEpoch, long lastTokenEpoch,
                String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt,
                List<IpHistoryEntry> ipHistory, List<InteractionLog> interactionLogs,
                List<String> preferredGenres, String personalityLabel,
                boolean vipThemeEnabled, String communityRole, String vipBgUrl, IpChangeNotice pendingIpAlert
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipExpiresAt, banStatus,
                    banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note, currentIp,
                    currentGeo, currentDevice, lastSeenAt, createdAt, updatedAt, ipHistory,
                    interactionLogs, preferredGenres, personalityLabel, vipThemeEnabled, communityRole,
                    vipBgUrl, pendingIpAlert, null, null);
        }

        @JsonCreator
        public static UnifiedUser fromJson(
                @JsonProperty("shortId") String shortId,
                @JsonProperty("userId") String userId,
                @JsonProperty("email") String email,
                @JsonProperty("name") String name,
                @JsonProperty("color") String color,
                @JsonProperty("verified") Boolean verified,
                @JsonProperty("tier") String tier,
                @JsonProperty("vipExpiresAt") String vipExpiresAt,
                @JsonProperty("banStatus") String banStatus,
                @JsonProperty("banReason") String banReason,
                @JsonProperty("banExpiresAt") String banExpiresAt,
                @JsonProperty("sessionMinEpoch") Long sessionMinEpoch,
                @JsonProperty("lastTokenEpoch") Long lastTokenEpoch,
                @JsonProperty("note") String note,
                @JsonProperty("currentIp") String currentIp,
                @JsonProperty("currentGeo") String currentGeo,
                @JsonProperty("currentDevice") String currentDevice,
                @JsonProperty("lastSeenAt") String lastSeenAt,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("ipHistory") List<IpHistoryEntry> ipHistory,
                @JsonProperty("interactionLogs") List<InteractionLog> interactionLogs,
                @JsonProperty("preferredGenres") List<String> preferredGenres,
                @JsonProperty("personalityLabel") String personalityLabel,
                @JsonProperty("vipThemeEnabled") Boolean vipThemeEnabled,
                @JsonProperty("communityRole") String communityRole,
                @JsonProperty("vipBgUrl") String vipBgUrl,
                @JsonProperty("pendingIpAlert") IpChangeNotice pendingIpAlert,
                @JsonProperty("onlineSinceAt") String onlineSinceAt,
                @JsonProperty("watchingNow") WatchingSnapshot watchingNow,
                @JsonProperty("voiceBanExpiresAt") String voiceBanExpiresAt,
                @JsonProperty("voiceBanReason") String voiceBanReason,
                @JsonProperty("gifAllowed") Boolean gifAllowed
        ) {
            return new UnifiedUser(
                    shortId,
                    userId,
                    email == null ? "" : email,
                    name == null ? "" : name,
                    color == null ? "brand" : color,
                    Boolean.TRUE.equals(verified),
                    tier == null ? "free" : tier,
                    vipExpiresAt,
                    banStatus == null ? "none" : banStatus,
                    banReason == null ? "" : banReason,
                    banExpiresAt,
                    sessionMinEpoch == null ? 0L : sessionMinEpoch,
                    lastTokenEpoch == null ? 0L : lastTokenEpoch,
                    note == null ? "" : note,
                    currentIp == null ? "local" : currentIp,
                    currentGeo == null ? "Không rõ" : currentGeo,
                    currentDevice == null ? "Không rõ" : currentDevice,
                    lastSeenAt,
                    createdAt,
                    updatedAt,
                    ipHistory == null ? List.of() : ipHistory,
                    interactionLogs == null ? List.of() : interactionLogs,
                    preferredGenres == null ? List.of() : preferredGenres,
                    personalityLabel == null ? "" : personalityLabel,
                    vipThemeEnabled == null || vipThemeEnabled,
                    cleanCommunityRoleQuiet(communityRole),
                    (vipBgUrl == null || vipBgUrl.isBlank()) ? null : vipBgUrl.trim(),
                    pendingIpAlert,
                    onlineSinceAt,
                    watchingNow,
                    (voiceBanExpiresAt == null || voiceBanExpiresAt.isBlank()) ? null : voiceBanExpiresAt.trim(),
                    voiceBanReason == null ? "" : voiceBanReason,
                    Boolean.TRUE.equals(gifAllowed)
            );
        }

        public UnifiedUser withSessionEpoch(long minEpoch, List<InteractionLog> logs, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, minEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, lastSeenAt, createdAt, nowIso,
                    ipHistory, logs, preferredGenres, personalityLabel,
                    vipThemeEnabled, communityRole, vipBgUrl, pendingIpAlert, onlineSinceAt, watchingNow,
                    voiceBanExpiresAt, voiceBanReason, gifAllowed
            );
        }

        public UnifiedUser withPersona(List<String> nextGenres, String nextLabel,
                                     List<InteractionLog> logs, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, lastSeenAt, createdAt, nowIso,
                    ipHistory, logs, nextGenres, nextLabel,
                    vipThemeEnabled, communityRole, vipBgUrl, pendingIpAlert, onlineSinceAt, watchingNow,
                    voiceBanExpiresAt, voiceBanReason, gifAllowed
            );
        }

        public UnifiedUser withVipThemeEnabled(boolean enabled, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, lastSeenAt, createdAt, nowIso,
                    ipHistory, interactionLogs, preferredGenres, personalityLabel,
                    enabled, communityRole, vipBgUrl, pendingIpAlert, onlineSinceAt, watchingNow,
                    voiceBanExpiresAt, voiceBanReason, gifAllowed
            );
        }

        public UnifiedUser withVipBgUrl(String nextBgUrl, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, lastSeenAt, createdAt, nowIso,
                    ipHistory, interactionLogs, preferredGenres, personalityLabel,
                    vipThemeEnabled, communityRole,
                    (nextBgUrl == null || nextBgUrl.isBlank()) ? null : nextBgUrl.trim(),
                    pendingIpAlert, onlineSinceAt, watchingNow,
                    voiceBanExpiresAt, voiceBanReason, gifAllowed
            );
        }

        public UnifiedUser withPendingIpAlert(IpChangeNotice nextAlert, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, lastSeenAt, createdAt, nowIso,
                    ipHistory, interactionLogs, preferredGenres, personalityLabel,
                    vipThemeEnabled, communityRole, vipBgUrl, nextAlert, onlineSinceAt, watchingNow,
                    voiceBanExpiresAt, voiceBanReason, gifAllowed
            );
        }

        public UnifiedUser withWatchingNow(WatchingSnapshot nextWatching, String nextOnlineSince, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, nowIso, createdAt, nowIso,
                    ipHistory, interactionLogs, preferredGenres, personalityLabel,
                    vipThemeEnabled, communityRole, vipBgUrl, pendingIpAlert, nextOnlineSince, nextWatching,
                    voiceBanExpiresAt, voiceBanReason, gifAllowed
            );
        }

        public UnifiedUser withVoiceBan(String nextVoiceBanExpiresAt, String nextVoiceBanReason,
                                        List<InteractionLog> logs, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, lastSeenAt, createdAt, nowIso,
                    ipHistory, logs, preferredGenres, personalityLabel,
                    vipThemeEnabled, communityRole, vipBgUrl, pendingIpAlert, onlineSinceAt, watchingNow,
                    nextVoiceBanExpiresAt, nextVoiceBanReason == null ? "" : nextVoiceBanReason, gifAllowed
            );
        }

        public UnifiedUser withGifAllowed(boolean nextGifAllowed, List<InteractionLog> logs, String nowIso) {
            return new UnifiedUser(
                    shortId, userId, email, name, color, verified, tier, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, sessionMinEpoch, lastTokenEpoch, note,
                    currentIp, currentGeo, currentDevice, lastSeenAt, createdAt, nowIso,
                    ipHistory, logs, preferredGenres, personalityLabel,
                    vipThemeEnabled, communityRole, vipBgUrl, pendingIpAlert, onlineSinceAt, watchingNow,
                    voiceBanExpiresAt, voiceBanReason, nextGifAllowed
            );
        }
    }

    public record UserSummaryView(
            String shortId,
            String userId,
            String email,
            String name,
            String color,
            boolean verified,
            String tier,
            boolean vipActive,
            String vipExpiresAt,
            String banStatus,
            String banReason,
            String banExpiresAt,
            String note,
            String currentIp,
            String currentGeo,
            String currentDevice,
            String lastSeenAt,
            String createdAt,
            String updatedAt,
            String authProvider,
            boolean hasPassword,
            List<String> preferredGenres,
            List<String> inferredGenres,
            List<String> effectiveGenres,
            String personalityLabel,
            boolean vipThemeEnabled,
            String communityRole,
            String vipBgUrl,
            String onlineSinceAt,
            WatchingSnapshot watchingNow,
            IpChangeNotice pendingIpAlert,
            String voiceBanExpiresAt,
            String voiceBanReason,
            boolean gifAllowed
    ) {
        public UserSummaryView(
                String shortId, String userId, String email, String name, String color, boolean verified,
                String tier, boolean vipActive, String vipExpiresAt, String banStatus, String banReason,
                String banExpiresAt, String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt, String authProvider, boolean hasPassword,
                List<String> preferredGenres, List<String> inferredGenres, List<String> effectiveGenres,
                String personalityLabel, boolean vipThemeEnabled, String communityRole, String vipBgUrl,
                String onlineSinceAt, WatchingSnapshot watchingNow, IpChangeNotice pendingIpAlert,
                String voiceBanExpiresAt, String voiceBanReason
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipActive, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, note, currentIp, currentGeo, currentDevice,
                    lastSeenAt, createdAt, updatedAt, authProvider, hasPassword, preferredGenres,
                    inferredGenres, effectiveGenres, personalityLabel, vipThemeEnabled, communityRole, vipBgUrl,
                    onlineSinceAt, watchingNow, pendingIpAlert, voiceBanExpiresAt, voiceBanReason, false);
        }

        public UserSummaryView(
                String shortId, String userId, String email, String name, String color, boolean verified,
                String tier, boolean vipActive, String vipExpiresAt, String banStatus, String banReason,
                String banExpiresAt, String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt, String authProvider, boolean hasPassword,
                List<String> preferredGenres, List<String> inferredGenres, List<String> effectiveGenres,
                String personalityLabel, boolean vipThemeEnabled, String communityRole, String vipBgUrl,
                String onlineSinceAt, WatchingSnapshot watchingNow, IpChangeNotice pendingIpAlert
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipActive, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, note, currentIp, currentGeo, currentDevice,
                    lastSeenAt, createdAt, updatedAt, authProvider, hasPassword, preferredGenres,
                    inferredGenres, effectiveGenres, personalityLabel, vipThemeEnabled, communityRole, vipBgUrl,
                    onlineSinceAt, watchingNow, pendingIpAlert, null, "", false);
        }
        public UserSummaryView(
                String shortId, String userId, String email, String name, String color, boolean verified,
                String tier, boolean vipActive, String vipExpiresAt, String banStatus, String banReason,
                String banExpiresAt, String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt, String authProvider, boolean hasPassword,
                List<String> preferredGenres, List<String> inferredGenres, List<String> effectiveGenres,
                String personalityLabel
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipActive, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, note, currentIp, currentGeo, currentDevice,
                    lastSeenAt, createdAt, updatedAt, authProvider, hasPassword, preferredGenres,
                    inferredGenres, effectiveGenres, personalityLabel, true, "none", null, null, null, null);
        }

        public UserSummaryView(
                String shortId, String userId, String email, String name, String color, boolean verified,
                String tier, boolean vipActive, String vipExpiresAt, String banStatus, String banReason,
                String banExpiresAt, String note, String currentIp, String currentGeo, String currentDevice,
                String lastSeenAt, String createdAt, String updatedAt, String authProvider, boolean hasPassword,
                List<String> preferredGenres, List<String> inferredGenres, List<String> effectiveGenres,
                String personalityLabel, boolean vipThemeEnabled, String communityRole, String vipBgUrl
        ) {
            this(shortId, userId, email, name, color, verified, tier, vipActive, vipExpiresAt,
                    banStatus, banReason, banExpiresAt, note, currentIp, currentGeo, currentDevice,
                    lastSeenAt, createdAt, updatedAt, authProvider, hasPassword, preferredGenres,
                    inferredGenres, effectiveGenres, personalityLabel, vipThemeEnabled, communityRole, vipBgUrl,
                    null, null, null);
        }
    }

    public record UsersSummaryStats(
            int totalUsers,
            int verifiedCount,
            int vipCount,
            int activeVipCount,
            int bannedCount,
            int shadowbannedCount,
            int onlineRecentCount,
            int openTicketsCount,
            int unreadSupportCount,
            int blockedIpCount,
            int warningCount
    ) {}

    public record UserListPage(List<UserSummaryView> items, PageMeta meta) {}

    public record UserDetailView(
            UserSummaryView user,
            long sessionMinEpoch,
            List<IpHistoryEntry> ipHistory,
            List<InteractionLog> interactionLogs,
            ViewerLibrary library,
            List<DirectWarning> warnings,
            List<SupportTicket> supportTickets
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record UserPatchInput(
            Boolean verified,
            String tier,
            String vipExpiresAt,
            Boolean clearVipExpiry,
            String banStatus,
            String banReason,
            String banExpiresAt,
            String note,
            String name,
            List<String> preferredGenres,
            String personalityLabel,
            String communityRole,
            Boolean gifAllowed
    ) {
        public UserPatchInput(
                Boolean verified, String tier, String vipExpiresAt, Boolean clearVipExpiry,
                String banStatus, String banReason, String banExpiresAt, String note, String name
        ) {
            this(verified, tier, vipExpiresAt, clearVipExpiry, banStatus, banReason, banExpiresAt,
                    note, name, null, null, null, null);
        }

        public UserPatchInput(
                Boolean verified, String tier, String vipExpiresAt, Boolean clearVipExpiry,
                String banStatus, String banReason, String banExpiresAt, String note, String name,
                List<String> preferredGenres, String personalityLabel
        ) {
            this(verified, tier, vipExpiresAt, clearVipExpiry, banStatus, banReason, banExpiresAt,
                    note, name, preferredGenres, personalityLabel, null, null);
        }

        public UserPatchInput(
                Boolean verified, String tier, String vipExpiresAt, Boolean clearVipExpiry,
                String banStatus, String banReason, String banExpiresAt, String note, String name,
                List<String> preferredGenres, String personalityLabel, String communityRole
        ) {
            this(verified, tier, vipExpiresAt, clearVipExpiry, banStatus, banReason, banExpiresAt,
                    note, name, preferredGenres, personalityLabel, communityRole, null);
        }
    }

    public record ResetPasswordInput(String newPassword, String password) {
        public String resolvedPassword() {
            return (newPassword != null && !newPassword.isBlank()) ? newPassword : password;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record VoiceBanInput(
            Integer durationMinutes,
            String expiresAt,
            Boolean clear,
            String reason
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record IpBanEntry(
            String id,
            String target,
            String reason,
            String createdBy,
            String createdAt,
            String expiresAt,
            String userAgent,
            String lastPath,
            String source
    ) {
        public IpBanEntry(String id, String target, String reason, String createdBy, String createdAt, String expiresAt) {
            this(id, target, reason, createdBy, createdAt, expiresAt, null, null, "manual");
        }

        @JsonCreator
        public static IpBanEntry fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("target") String target,
                @JsonProperty("reason") String reason,
                @JsonProperty("createdBy") String createdBy,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("expiresAt") String expiresAt,
                @JsonProperty("userAgent") String userAgent,
                @JsonProperty("lastPath") String lastPath,
                @JsonProperty("source") String source
        ) {
            return new IpBanEntry(
                    id, target, reason, createdBy, createdAt, expiresAt,
                    userAgent, lastPath,
                    (source == null || source.isBlank()) ? "manual" : source
            );
        }
    }

    public record IpBanInput(String target, String reason, String expiresAt) {}

    public record DirectWarning(
            String id,
            String targetShortId,
            String title,
            String message,
            String severity,
            String createdBy,
            String createdAt,
            List<String> ackedByShortIds
    ) {}

    public record WarningView(String id, String targetShortId, String title, String message, String severity, String createdAt) {}

    public record WarnInput(String title, String message, String severity) {}

    public record SupportMessage(String id, String senderType, String senderName, String content, String createdAt) {}

    public record SupportTicket(
            String id,
            String shortId,
            String userId,
            String userName,
            String userEmail,
            String subject,
            String status,
            String createdAt,
            String updatedAt,
            boolean unreadByAdmin,
            boolean unreadByUser,
            List<SupportMessage> messages
    ) {}

    public record ViewerSupportInput(String subject, String message) {}

    public record AdminSupportReplyInput(String ticketId, String message, String content, String status) {
        public String resolvedMessage() {
            return (message != null && !message.isBlank()) ? message : content;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PulseInput(
            String path,
            String action,
            String detail,
            String referrer,
            String watchingTitle,
            String watchingEpisode,
            String watchingKind,
            String watchingSlug,
            String watchingProvider
    ) {
        @JsonCreator
        public PulseInput {}

        public PulseInput(String path, String action, String detail) {
            this(path, action, detail, null, null, null, null, null, null);
        }

        public PulseInput(String path, String action, String detail, String referrer) {
            this(path, action, detail, referrer, null, null, null, null, null);
        }
    }

    public record PulseResponse(
            boolean authenticated,
            String shortId,
            String tier,
            boolean vipActive,
            String vipExpiresAt,
            String banStatus,
            boolean verified,
            List<WarningView> warnings,
            int unreadSupportCount,
            long configVersion,
            String serverTime,
            String avatarUrl,
            boolean vipThemeEnabled,
            String vipBgUrl,
            String communityRole,
            IpChangeNotice ipChangeNotice,
            String voiceBanExpiresAt,
            String voiceBanReason
    ) {
        public PulseResponse(
                boolean authenticated, String shortId, String tier, boolean vipActive,
                String vipExpiresAt, String banStatus, boolean verified,
                List<WarningView> warnings, int unreadSupportCount,
                long configVersion, String serverTime, String avatarUrl,
                boolean vipThemeEnabled, String vipBgUrl, String communityRole, IpChangeNotice ipChangeNotice
        ) {
            this(authenticated, shortId, tier, vipActive, vipExpiresAt, banStatus, verified,
                    warnings, unreadSupportCount, configVersion, serverTime,
                    avatarUrl, vipThemeEnabled, vipBgUrl, communityRole, ipChangeNotice, null, "");
        }

        public PulseResponse(
                boolean authenticated, String shortId, String tier, boolean vipActive,
                String vipExpiresAt, String banStatus, boolean verified,
                List<WarningView> warnings, int unreadSupportCount,
                long configVersion, String serverTime
        ) {
            this(authenticated, shortId, tier, vipActive, vipExpiresAt, banStatus, verified,
                    warnings, unreadSupportCount, configVersion, serverTime,
                    "", true, null, "none", null, null, "");
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedUsersState(
            boolean legacyMembersMigrated,
            List<UnifiedUser> users,
            List<IpBanEntry> ipBans,
            List<DirectWarning> warnings,
            List<SupportTicket> supportTickets,
            PersonaRules personaRules
    ) {
        public PersistedUsersState(
                boolean legacyMembersMigrated,
                List<UnifiedUser> users,
                List<IpBanEntry> ipBans,
                List<DirectWarning> warnings,
                List<SupportTicket> supportTickets
        ) {
            this(legacyMembersMigrated, users, ipBans, warnings, supportTickets, PersonaRules.defaults());
        }

        public static PersistedUsersState defaults() {
            return new PersistedUsersState(false, List.of(), List.of(), List.of(), List.of(), PersonaRules.defaults());
        }

        public PersistedUsersState normalized() {
            return new PersistedUsersState(
                    legacyMembersMigrated,
                    users == null ? List.of() : users.stream().filter(u -> u != null).toList(),
                    ipBans == null ? List.of() : ipBans.stream().filter(b -> b != null).limit(MAX_BLOCKED_IPS).toList(),
                    warnings == null ? List.of() : warnings.stream().filter(w -> w != null).limit(MAX_WARNINGS).toList(),
                    supportTickets == null ? List.of() : supportTickets.stream().filter(t -> t != null).limit(MAX_TICKETS).toList(),
                    personaRules == null ? PersonaRules.defaults() : personaRules.sanitize()
            );
        }

        public PersistedUsersState withUsers(List<UnifiedUser> next) {
            return new PersistedUsersState(legacyMembersMigrated, next, ipBans, warnings, supportTickets, personaRules);
        }

        public PersistedUsersState withIpBans(List<IpBanEntry> next) {
            return new PersistedUsersState(legacyMembersMigrated, users, next, warnings, supportTickets, personaRules);
        }

        public PersistedUsersState withWarnings(List<DirectWarning> next) {
            return new PersistedUsersState(legacyMembersMigrated, users, ipBans, next, supportTickets, personaRules);
        }

        public PersistedUsersState withSupportTickets(List<SupportTicket> next) {
            return new PersistedUsersState(legacyMembersMigrated, users, ipBans, warnings, next, personaRules);
        }

        public PersistedUsersState withPersonaRules(PersonaRules next) {
            return new PersistedUsersState(legacyMembersMigrated, users, ipBans, warnings, supportTickets, next);
        }
    }

    // ------------------------------------------------------------------ tien ich chuan hoa & cat gioi han

    public static List<InteractionLog> prependLog(List<InteractionLog> current, String action, String detail, String ip, String at) {
        List<InteractionLog> next = new ArrayList<>();
        next.add(new InteractionLog(UUID.randomUUID().toString(), action, detail, ip, at));
        if (current != null) {
            current.stream().limit(MAX_INTERACTIONS - 1).forEach(next::add);
        }
        return List.copyOf(next);
    }

    public static List<SupportMessage> appendMessage(List<SupportMessage> current, SupportMessage msg) {
        List<SupportMessage> next = new ArrayList<>(current == null ? List.of() : current);
        next.add(msg);
        while (next.size() > MAX_MESSAGES) {
            next.remove(0);
        }
        return List.copyOf(next);
    }

    public static void trimTickets(List<SupportTicket> list) {
        while (list.size() > MAX_TICKETS) {
            int closedIdx = -1;
            for (int i = list.size() - 1; i >= 0; i--) {
                if ("closed".equals(list.get(i).status())) {
                    closedIdx = i;
                    break;
                }
            }
            list.remove(closedIdx >= 0 ? closedIdx : list.size() - 1);
        }
    }

    public static int findAdminTicketIndex(List<SupportTicket> list, String shortId, String ticketId) {
        if (ticketId != null && !ticketId.isBlank()) {
            for (int i = 0; i < list.size(); i++) {
                if (list.get(i).id().equals(ticketId.trim()) && list.get(i).shortId().equals(shortId)) {
                    return i;
                }
            }
        }
        for (int i = 0; i < list.size(); i++) {
            if (list.get(i).shortId().equals(shortId) && !"closed".equals(list.get(i).status())) {
                return i;
            }
        }
        return -1;
    }

    public static String normalizeBanStatus(String raw) {
        if (raw == null || raw.isBlank()) {
            return "none";
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        if (!VALID_BAN_STATUSES.contains(clean)) {
            throw new IllegalArgumentException("Trạng thái khoá không hợp lệ: " + raw);
        }
        return clean;
    }

    public static String normalizeCommunityRole(String raw) {
        if (raw == null || raw.isBlank()) {
            return "none";
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        if (!VALID_COMMUNITY_ROLES.contains(clean)) {
            throw new IllegalArgumentException("Vai trò cộng đồng không hợp lệ: " + raw);
        }
        return clean;
    }

    public static String cleanCommunityRoleQuiet(String raw) {
        if (raw == null || raw.isBlank()) {
            return "none";
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        return VALID_COMMUNITY_ROLES.contains(clean) ? clean : "none";
    }

    public static String cleanIsoOrNull(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(raw.trim()).toString();
        } catch (RuntimeException ex) {
            throw new IllegalArgumentException("Định dạng thời gian ISO không hợp lệ: " + raw);
        }
    }

    public static String cleanIsoOrNullQuiet(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        try {
            return Instant.parse(raw.trim()).toString();
        } catch (RuntimeException ex) {
            return null;
        }
    }

    public static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return fallback;
        }
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }
}
