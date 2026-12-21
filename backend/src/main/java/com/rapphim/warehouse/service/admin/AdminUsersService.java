package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.WatchRoomService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;
import com.rapphim.warehouse.service.admin.AdminUsersModels.AdminSupportReplyInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.DirectWarning;
import com.rapphim.warehouse.service.admin.AdminUsersModels.InteractionLog;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanEntry;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBlockedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpChangeNotice;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpHistoryEntry;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PersistedUsersState;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PulseInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PulseResponse;
import com.rapphim.warehouse.service.admin.AdminUsersModels.SupportTicket;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UnifiedUser;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserDetailView;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserListPage;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserPatchInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserSummaryView;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UsersSummaryStats;
import com.rapphim.warehouse.service.admin.AdminUsersModels.VoiceBanInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.WatchingSnapshot;
import com.rapphim.warehouse.service.admin.ClientMetaParser.ParsedClient;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaAnalysis;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaRules;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.RecommendationInput;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.RecommendationView;
import com.rapphim.warehouse.service.security.AntiDevToolsService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.concurrent.TimeUnit;

import static com.rapphim.warehouse.service.admin.AdminUsersModels.cleanCommunityRoleQuiet;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.cleanIsoOrNull;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.cleanText;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.normalizeBanStatus;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.normalizeCommunityRole;
import static com.rapphim.warehouse.service.admin.AdminUsersModels.prependLog;
import static com.rapphim.warehouse.service.admin.AdminUsersModeration.checkHardBan;
import static com.rapphim.warehouse.service.admin.AdminUsersModeration.isCurrentlyHardBanned;
import static com.rapphim.warehouse.service.admin.AdminUsersModeration.isVipCurrentlyActive;
import static com.rapphim.warehouse.service.admin.AdminUsersModeration.isWithinWindow;
import static com.rapphim.warehouse.service.admin.AdminUsersStore.findByUserId;
import static com.rapphim.warehouse.service.admin.AdminUsersStore.findByUserIdOrEmail;
import static com.rapphim.warehouse.service.admin.AdminUsersStore.nextStrictEpoch;
import static com.rapphim.warehouse.service.admin.AdminUsersStore.upsertUser;

/**
 * Quan ly danh ba nguoi dung hop nhat, theo doi IP/thiet bi, chan IP/Subnet,
 * canh bao truc tiep, hop thoai ho tro va dong bo VIP luu trong {@code admin-users.json}.
 */
@Service
public class AdminUsersService {

    private static final Logger log = LoggerFactory.getLogger(AdminUsersService.class);
    private static final long ONLINE_WINDOW_MS = TimeUnit.MINUTES.toMillis(5);
    private static final long HEARTBEAT_PERSIST_WINDOW_MS = TimeUnit.MINUTES.toMillis(5);

    private final ViewerAuthService viewerAuthService;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final ObjectProvider<AntiDevToolsService> antiDevToolsProvider;
    private final ObjectProvider<WatchRoomService> watchRoomProvider;
    private final AdminUsersStore store;

    private volatile PersistedUsersState state;
    private volatile Map<String, UnifiedUser> usersByIdCache = Map.of();

    public AdminUsersService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             @Lazy ViewerAuthService viewerAuthService) {
        this(adminProperties, mapper, viewerAuthService, null, null, null);
    }

    public AdminUsersService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             @Lazy ViewerAuthService viewerAuthService,
                             ObjectProvider<AdminStateService> adminStateProvider) {
        this(adminProperties, mapper, viewerAuthService, adminStateProvider, null, null);
    }

    public AdminUsersService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             @Lazy ViewerAuthService viewerAuthService,
                             ObjectProvider<AdminStateService> adminStateProvider,
                             ObjectProvider<AntiDevToolsService> antiDevToolsProvider) {
        this(adminProperties, mapper, viewerAuthService, adminStateProvider, antiDevToolsProvider, null);
    }

    @Autowired
    public AdminUsersService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             @Lazy ViewerAuthService viewerAuthService,
                             ObjectProvider<AdminStateService> adminStateProvider,
                             ObjectProvider<AntiDevToolsService> antiDevToolsProvider,
                             ObjectProvider<WatchRoomService> watchRoomProvider) {
        this.viewerAuthService = viewerAuthService;
        this.adminStateProvider = adminStateProvider;
        this.antiDevToolsProvider = antiDevToolsProvider;
        this.watchRoomProvider = watchRoomProvider;
        this.store = new AdminUsersStore(adminProperties, mapper);
        setMemoryState(initializeState());
    }

    // ------------------------------------------------------------------ dong bo tu ViewerAuthService

    public synchronized void onViewerRegistered(ViewerAccount account, String ip, String ua, String cfCountry) {
        onViewerRegistered(account, 0L, ip, ua, cfCountry);
    }

    public synchronized void onViewerRegistered(ViewerAccount account, long tokenEpochMs, String ip, String ua, String cfCountry) {
        if (account == null) return;
        String now = Instant.now().toString();
        ParsedClient client = ClientMetaParser.parse(ip, ua, cfCountry);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        UnifiedUser existing = findByUserIdOrEmail(next, account.id(), account.email());
        UnifiedUser created = existing != null
                ? mergeTracking(existing, account.displayName(), account.color(), client, "register", "Đăng ký tài khoản", now, tokenEpochMs, true, false)
                : store.newUnifiedUser(next, account.id(), account.email(), account.displayName(), account.color(), client, now, tokenEpochMs);
        upsertUser(next, created);
        persistAndSwap(state.withUsers(List.copyOf(next)));
    }

    public synchronized void onViewerLoggedIn(ViewerAccount account, long tokenEpochMs, String ip, String ua, String cfCountry) {
        if (account == null) return;
        String now = Instant.now().toString();
        ParsedClient client = ClientMetaParser.parse(ip, ua, cfCountry);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        UnifiedUser target = store.ensureAccountEntry(next, account, now);
        UnifiedUser updated = mergeTracking(target, account.displayName(), account.color(),
                client, "login", "Đăng nhập thành công", now, tokenEpochMs, true, true);
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
    }

    public synchronized void onViewerProfileUpdated(ViewerAccount account) {
        if (account == null) return;
        List<UnifiedUser> next = new ArrayList<>(state.users());
        UnifiedUser existing = findByUserIdOrEmail(next, account.id(), account.email());
        if (existing == null) return;
        String now = Instant.now().toString();
        List<InteractionLog> logs = prependLog(existing.interactionLogs(), "profile_update",
                "Cập nhật tên: " + account.displayName(), existing.currentIp(), now);
        upsertUser(next, copyUserMetadata(existing, account.email(), account.displayName(), account.color(),
                existing.verified(), existing.tier(), existing.vipExpiresAt(), existing.banStatus(),
                existing.banReason(), existing.banExpiresAt(), existing.note(), existing.lastSeenAt(), now, logs));
        persistAndSwap(state.withUsers(List.copyOf(next)));
    }

    public synchronized void recordLibrarySync(String userId, String ip) {
        UnifiedUser existing = findByUserId(state.users(), userId);
        if (existing == null) return;
        String now = Instant.now().toString();
        String cleanIp = ip != null ? ClientMetaParser.normalizeIp(ip) : existing.currentIp();
        List<UnifiedUser> next = new ArrayList<>(state.users());
        List<InteractionLog> logs = prependLog(existing.interactionLogs(), "library_sync", "Đồng bộ thư viện", cleanIp, now);
        upsertUser(next, copyUserMetadata(existing, existing.email(), existing.name(), existing.color(),
                existing.verified(), existing.tier(), existing.vipExpiresAt(), existing.banStatus(),
                existing.banReason(), existing.banExpiresAt(), existing.note(), now, now, logs));
        persistAndSwap(state.withUsers(List.copyOf(next)));
    }

    // ------------------------------------------------------------------ kiem tra IP ban, ban tai khoan & VIP

    public IpBanEntry findActiveIpBan(String ip) {
        return AdminUsersModeration.findActiveIpBan(state.ipBans(), ip);
    }

    public boolean isIpBlocked(String ip) {
        return AdminUsersModeration.isIpBlocked(state.ipBans(), ip);
    }

    public void assertIpNotBlocked(String ip) {
        if (isIpBlocked(ip)) {
            throw new IpBlockedException("Địa chỉ IP của bạn đang bị chặn truy cập hệ thống.");
        }
    }

    public void assertAccountNotBanned(String userId) {
        if (userId == null || userId.isBlank()) return;
        UnifiedUser user = usersByIdCache.get(userId);
        if (user != null) checkHardBan(user);
    }

    public void assertViewerSessionValid(String userId, long tokenIssuedAtMs) {
        if (userId == null || userId.isBlank()) return;
        UnifiedUser user = usersByIdCache.get(userId);
        if (user == null) return;
        checkHardBan(user);
        if (user.sessionMinEpoch() > 0 && tokenIssuedAtMs < user.sessionMinEpoch()) {
            throw UnauthorizedException.sessionReplaced(
                    "SESSION_REPLACED: Tài khoản vừa được đăng nhập từ thiết bị hoặc trình duyệt khác.");
        }
    }

    public long sessionMinEpochForUser(String userId) {
        if (userId == null || userId.isBlank()) return 0L;
        UnifiedUser user = usersByIdCache.get(userId);
        return user != null ? user.sessionMinEpoch() : 0L;
    }

    public boolean isShadowbanned(String userId) {
        if (userId == null || userId.isBlank()) return false;
        UnifiedUser user = usersByIdCache.get(userId);
        return user != null && "shadowban".equals(user.banStatus());
    }

    public String shortIdForUser(String userId) {
        if (userId == null || userId.isBlank()) return null;
        UnifiedUser user = usersByIdCache.get(userId);
        return user != null ? user.shortId() : null;
    }

    public boolean isViewerVipActive(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) return false;
        String userId = viewerAuthService.resolveUserIdIfValid(viewerToken);
        if (userId == null) return false;
        return isUserIdVipActive(userId);
    }

    public boolean isUserIdVipActive(String userId) {
        if (userId == null || userId.isBlank()) return false;
        UnifiedUser user = usersByIdCache.get(userId);
        return user != null && isVipCurrentlyActive(user) && !isCurrentlyHardBanned(user);
    }

    public boolean isUserIdMod(String userId) {
        if (userId == null || userId.isBlank()) return false;
        UnifiedUser user = usersByIdCache.get(userId);
        return user != null && "mod".equals(cleanCommunityRoleQuiet(user.communityRole())) && !isCurrentlyHardBanned(user);
    }

    public boolean isUserIdGifAllowed(String userId) {
        if (userId == null || userId.isBlank()) return false;
        UnifiedUser user = usersByIdCache.get(userId);
        return user != null && user.gifAllowed() && !isCurrentlyHardBanned(user);
    }

    public boolean isUserIdVoiceBanned(String userId) {
        return activeVoiceBanExpiresAtForUser(userId) != null;
    }

    public String activeVoiceBanExpiresAtForUser(String userId) {
        if (userId == null || userId.isBlank()) return null;
        UnifiedUser user = usersByIdCache.get(userId);
        return activeVoiceBanExpiresAt(user);
    }

    public String activeVoiceBanReasonForUser(String userId) {
        if (userId == null || userId.isBlank()) return "";
        UnifiedUser user = usersByIdCache.get(userId);
        return activeVoiceBanExpiresAt(user) != null ? cleanText(user.voiceBanReason(), 240, "") : "";
    }

    private static String activeVoiceBanExpiresAt(UnifiedUser user) {
        if (user == null || user.voiceBanExpiresAt() == null || user.voiceBanExpiresAt().isBlank()) {
            return null;
        }
        try {
            Instant exp = Instant.parse(user.voiceBanExpiresAt().trim());
            return Instant.now().isBefore(exp) ? exp.toString() : null;
        } catch (RuntimeException ex) {
            return null;
        }
    }

    public String resolveCommunityBadgeByUserId(String userId) {
        if (userId == null || userId.isBlank()) return null;
        UnifiedUser user = usersByIdCache.get(userId);
        if (user == null || isCurrentlyHardBanned(user)) return null;
        if ("mod".equals(cleanCommunityRoleQuiet(user.communityRole()))) return "mod";
        if (isVipCurrentlyActive(user)) return "vip";
        return null;
    }

    public String resolveAvatarUrlByUserId(String userId) {
        if (userId == null || userId.isBlank() || viewerAuthService == null) return null;
        return viewerAuthService.avatarUrlByUserId(userId);
    }

    public record ViewerProfileExtras(
            boolean vipActive,
            String tier,
            String vipExpiresAt,
            boolean vipThemeEnabled,
            String vipBgUrl,
            String communityRole,
            IpChangeNotice ipChangeNotice,
            String voiceBanExpiresAt,
            String voiceBanReason,
            boolean gifAllowed
    ) {
        public ViewerProfileExtras(
                boolean vipActive, String tier, String vipExpiresAt,
                boolean vipThemeEnabled, String vipBgUrl, String communityRole,
                IpChangeNotice ipChangeNotice
        ) {
            this(vipActive, tier, vipExpiresAt, vipThemeEnabled, vipBgUrl, communityRole, ipChangeNotice, null, "", false);
        }

        public ViewerProfileExtras(
                boolean vipActive, String tier, String vipExpiresAt,
                boolean vipThemeEnabled, String vipBgUrl, String communityRole,
                IpChangeNotice ipChangeNotice, String voiceBanExpiresAt, String voiceBanReason
        ) {
            this(vipActive, tier, vipExpiresAt, vipThemeEnabled, vipBgUrl, communityRole,
                    ipChangeNotice, voiceBanExpiresAt, voiceBanReason, false);
        }

        public static ViewerProfileExtras defaults() {
            return new ViewerProfileExtras(false, "free", null, true, null, "none", null, null, "", false);
        }
    }

    public synchronized ViewerProfileExtras resolveProfileExtras(String userId) {
        if (userId == null || userId.isBlank()) {
            return ViewerProfileExtras.defaults();
        }
        UnifiedUser user = findByUserId(state.users(), userId);
        if (user == null) {
            return ViewerProfileExtras.defaults();
        }
        boolean vipActive = isVipCurrentlyActive(user) && !isCurrentlyHardBanned(user);
        String activeVoiceExp = activeVoiceBanExpiresAt(user);
        String activeVoiceReason = activeVoiceExp != null ? cleanText(user.voiceBanReason(), 240, "") : "";
        return new ViewerProfileExtras(
                vipActive,
                user.tier(),
                user.vipExpiresAt(),
                user.vipThemeEnabled(),
                user.vipBgUrl(),
                cleanCommunityRoleQuiet(user.communityRole()),
                user.pendingIpAlert(),
                activeVoiceExp,
                activeVoiceReason,
                user.gifAllowed()
        );
    }

    public synchronized boolean ackIpAlert(String userId) {
        UnifiedUser current = requireUserByUserId(userId);
        if (current.pendingIpAlert() == null) {
            return true;
        }
        String now = Instant.now().toString();
        UnifiedUser updated = current.withPendingIpAlert(null, now);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
        return true;
    }

    public synchronized void updateVipTheme(String userId, boolean enabled) {
        UnifiedUser current = requireUserByUserId(userId);
        String now = Instant.now().toString();
        UnifiedUser updated = current.withVipThemeEnabled(enabled, now);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
    }

    public synchronized String updateVipBgUrl(String userId, String nextBgUrl) {
        UnifiedUser current = requireUserByUserId(userId);
        String oldBgUrl = current.vipBgUrl();
        String now = Instant.now().toString();
        UnifiedUser updated = current.withVipBgUrl(nextBgUrl, now);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
        return oldBgUrl;
    }

    // ------------------------------------------------------------------ Pulse, Canh bao & Ho tro (Viewer)

    public synchronized PulseResponse pulse(String userId, PulseInput input, String ip, String ua, String cfCountry) {
        assertIpNotBlocked(ip);
        long cfgVersion = resolveConfigVersion();
        String now = Instant.now().toString();
        if (userId == null || userId.isBlank()) {
            return new PulseResponse(false, null, "free", false, null, "none", false,
                    AdminUsersModeration.unreadWarningsFor(state.warnings(), "all"), 0, cfgVersion, now);
        }
        boolean newlyCreated = false;
        List<UnifiedUser> next = new ArrayList<>(state.users());
        UnifiedUser user = findByUserId(next, userId);
        if (user == null) {
            ViewerAccount acc = viewerAuthService.snapshotAccounts().stream()
                    .filter(a -> a.id().equals(userId)).findFirst().orElse(null);
            if (acc == null) throw new UnauthorizedException("Phiên đăng nhập không hợp lệ.");
            user = store.ensureAccountEntry(next, acc, now);
            newlyCreated = true;
        }
        checkHardBan(user);

        ParsedClient client = ClientMetaParser.parse(ip, ua, cfCountry);
        String action = input != null && input.action() != null && !input.action().isBlank()
                ? cleanText(input.action(), 40, "") : null;
        String detail = input != null ? cleanText(input.detail(), 160,
                input.path() != null ? cleanText(input.path(), 160, "") : "") : "";

        boolean clientUnchanged = Objects.equals(user.currentIp(), client.ip())
                && Objects.equals(user.currentGeo(), client.geo())
                && Objects.equals(user.currentDevice(), client.device());
        boolean isRoutineHeartbeat = (action == null || action.isEmpty());
        boolean recentLastSeen = isWithinWindow(user.lastSeenAt(), HEARTBEAT_PERSIST_WINDOW_MS);
        WatchingSnapshot incomingWatching = parseWatchingInput(input, now);
        boolean explicitStopWatching = input != null
                && ("watch_stop".equalsIgnoreCase(input.action()) || "none".equalsIgnoreCase(input.watchingKind()));
        boolean watchingChanged = (incomingWatching != null && !incomingWatching.sameMediaAs(user.watchingNow()))
                || (explicitStopWatching && user.watchingNow() != null);

        UnifiedUser active = user;
        // Giam ghi dia dinh ky 45s neu IP/thiet bi khong doi, khong co action rieng, khong doi phim dang xem va lastSeenAt < 5 phut
        if (newlyCreated || !clientUnchanged || !isRoutineHeartbeat || !recentLastSeen || watchingChanged) {
            active = mergeTracking(user, user.name(), user.color(), client, action, detail, now, 0L, false, true);
            if (incomingWatching != null) {
                active = active.withWatchingNow(incomingWatching, active.onlineSinceAt(), now);
            } else if (explicitStopWatching) {
                active = active.withWatchingNow(null, active.onlineSinceAt(), now);
            }
            upsertUser(next, active);
            persistAndSwap(state.withUsers(List.copyOf(next)));
        }

        String activeShortId = active.shortId();
        int unreadSupport = (int) state.supportTickets().stream()
                .filter(t -> t.shortId().equals(activeShortId) && t.unreadByUser()).count();
        String avatarUrl = resolveAvatarUrlByUserId(active.userId());
        String activeVoiceExp = activeVoiceBanExpiresAt(active);
        String activeVoiceReason = activeVoiceExp != null ? cleanText(active.voiceBanReason(), 240, "") : "";
        return new PulseResponse(
                true, activeShortId, active.tier(), isVipCurrentlyActive(active),
                active.vipExpiresAt(), active.banStatus(), active.verified(),
                AdminUsersModeration.unreadWarningsFor(state.warnings(), activeShortId),
                unreadSupport, cfgVersion, now,
                avatarUrl != null ? avatarUrl : "",
                active.vipThemeEnabled(),
                active.vipBgUrl(),
                cleanCommunityRoleQuiet(active.communityRole()),
                null,
                activeVoiceExp,
                activeVoiceReason
        );
    }

    private long resolveConfigVersion() {
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        return adminState != null ? adminState.configVersion() : 0L;
    }

    public synchronized boolean ackWarning(String warningId, String userId) {
        UnifiedUser user = requireUserByUserId(userId);
        persistAndSwap(state.withWarnings(
                AdminUsersModeration.ackWarningList(state.warnings(), warningId, user.shortId())));
        return true;
    }

    public synchronized List<SupportTicket> viewerSupportThreads(String userId) {
        UnifiedUser user = requireUserByUserId(userId);
        var res = AdminUsersModeration.markUserThreadsRead(state.supportTickets(), user.shortId());
        if (res.dirty()) persistAndSwap(state.withSupportTickets(res.updatedAll()));
        return res.userTickets();
    }

    public synchronized SupportTicket sendViewerSupportMessage(String userId, String subject, String content) {
        UnifiedUser user = requireUserByUserId(userId);
        PersistedUsersState next = AdminUsersModeration.appendViewerSupport(state, user, subject, content);
        persistAndSwap(next);
        return next.supportTickets().get(0);
    }

    public synchronized int clearViewerSupportMessages(String userId) {
        UnifiedUser user = requireUserByUserId(userId);
        var res = AdminUsersModeration.clearViewerSupportThreads(state.supportTickets(), user.shortId());
        if (res.deletedCount() > 0) {
            persistAndSwap(state.withSupportTickets(res.updatedAll()));
        }
        return res.deletedCount();
    }

    public synchronized void deleteViewerSupportMessage(String userId, String messageId) {
        UnifiedUser user = requireUserByUserId(userId);
        List<SupportTicket> next = AdminUsersModeration.deleteViewerSupportMessage(
                state.supportTickets(), user.shortId(), messageId);
        persistAndSwap(state.withSupportTickets(next));
    }

    // ------------------------------------------------------------------ API Quan tri nguoi dung (v2)

    public synchronized UsersSummaryStats summaryStats() {
        syncAccountsFromViewerAuthIfNeeded();
        long nowMs = System.currentTimeMillis();
        int verified = 0, vip = 0, activeVip = 0, banned = 0, shadow = 0, online = 0;
        for (UnifiedUser u : state.users()) {
            if (u.verified()) verified++;
            if ("vip".equals(u.tier())) vip++;
            if (isVipCurrentlyActive(u) && !isCurrentlyHardBanned(u)) activeVip++;
            if (isCurrentlyHardBanned(u)) banned++;
            if ("shadowban".equals(u.banStatus())) shadow++;
            if (u.lastSeenAt() != null) {
                try {
                    if (nowMs - Instant.parse(u.lastSeenAt()).toEpochMilli() <= ONLINE_WINDOW_MS) online++;
                } catch (RuntimeException ignored) {}
            }
        }
        int openTickets = (int) state.supportTickets().stream().filter(t -> !"closed".equals(t.status())).count();
        int unreadSupport = (int) state.supportTickets().stream().filter(SupportTicket::unreadByAdmin).count();
        return new UsersSummaryStats(state.users().size(), verified, vip, activeVip, banned, shadow,
                online, openTickets, unreadSupport, state.ipBans().size(), state.warnings().size());
    }

    public synchronized UserListPage listUsers(String q, String tier, String banStatus, int page, int size) {
        syncAccountsFromViewerAuthIfNeeded();
        String normQ = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        String normTier = tier == null ? "" : tier.trim().toLowerCase(Locale.ROOT);
        String normBan = banStatus == null ? "" : banStatus.trim().toLowerCase(Locale.ROOT);

        List<UserSummaryView> filtered = state.users().stream()
                .filter(u -> normQ.isEmpty() || u.shortId().toLowerCase(Locale.ROOT).contains(normQ)
                        || u.email().toLowerCase(Locale.ROOT).contains(normQ)
                        || u.name().toLowerCase(Locale.ROOT).contains(normQ)
                        || (u.currentIp() != null && u.currentIp().toLowerCase(Locale.ROOT).contains(normQ)))
                .filter(u -> normTier.isEmpty() || "all".equals(normTier) || u.tier().equalsIgnoreCase(normTier))
                .filter(u -> normBan.isEmpty() || "all".equals(normBan) || u.banStatus().equalsIgnoreCase(normBan))
                .sorted(Comparator.comparing(UnifiedUser::updatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(this::toSummaryView)
                .toList();

        int safeSize = Math.max(1, Math.min(100, size));
        int safePage = Math.max(1, page);
        int from = Math.min((safePage - 1) * safeSize, filtered.size());
        int to = Math.min(from + safeSize, filtered.size());
        return new UserListPage(filtered.subList(from, to), PageMeta.of(safePage, safeSize, filtered.size()));
    }

    public synchronized UserDetailView getUserDetail(String shortId) {
        syncAccountsFromViewerAuthIfNeeded();
        UnifiedUser user = requireUserByShortId(shortId);
        ViewerLibrary library = viewerAuthService.librarySnapshot(user.userId());
        List<DirectWarning> userWarnings = state.warnings().stream()
                .filter(w -> "all".equals(w.targetShortId()) || w.targetShortId().equals(user.shortId())).toList();
        List<SupportTicket> userTickets = state.supportTickets().stream()
                .filter(t -> t.shortId().equals(user.shortId())).toList();
        return new UserDetailView(toSummaryView(user), user.sessionMinEpoch(),
                user.ipHistory(), user.interactionLogs(), library, userWarnings, userTickets);
    }

    public synchronized UserSummaryView updateUser(String shortId, UserPatchInput input, String actor) {
        if (input == null) return toSummaryView(requireUserByShortId(shortId));
        UnifiedUser current = requireUserByShortId(shortId);
        String now = Instant.now().toString();
        String tier = input.tier() != null ? ("vip".equalsIgnoreCase(input.tier()) ? "vip" : "free") : current.tier();
        String vipExp = Boolean.TRUE.equals(input.clearVipExpiry()) ? null
                : (input.vipExpiresAt() != null ? cleanIsoOrNull(input.vipExpiresAt()) : current.vipExpiresAt());
        String banStatus = input.banStatus() != null ? normalizeBanStatus(input.banStatus()) : current.banStatus();
        String banReason = "none".equals(banStatus) ? ""
                : (input.banReason() != null ? cleanText(input.banReason(), 240, "") : current.banReason());
        String banExp = "none".equals(banStatus) ? null
                : (input.banExpiresAt() != null ? cleanIsoOrNull(input.banExpiresAt()) : current.banExpiresAt());
        boolean verified = input.verified() != null ? input.verified() : current.verified();
        String note = input.note() != null ? cleanText(input.note(), 400, "") : current.note();
        String name = input.name() != null ? cleanText(input.name(), 40, current.name()) : current.name();
        String communityRole = input.communityRole() != null
                ? normalizeCommunityRole(input.communityRole())
                : cleanCommunityRoleQuiet(current.communityRole());
        boolean gifAllowed = input.gifAllowed() != null ? input.gifAllowed() : current.gifAllowed();

        String detail = "Cập nhật bởi " + actor + " (tier=" + tier + ", ban=" + banStatus
                + ", role=" + communityRole + ", gifAllowed=" + gifAllowed + ")";
        List<InteractionLog> logs = prependLog(current.interactionLogs(), "admin_update",
                detail, current.currentIp(), now);
        UnifiedUser updated = copyUserMetadata(current, current.email(), name, current.color(), verified,
                tier, vipExp, banStatus, banReason, banExp, note, communityRole, current.lastSeenAt(), now, logs);
        if (gifAllowed != updated.gifAllowed()) {
            updated = updated.withGifAllowed(gifAllowed, logs, now);
        }
        if (input.preferredGenres() != null || input.personalityLabel() != null) {
            List<String> nextGenres = input.preferredGenres() != null
                    ? PersonaAnalyzer.cleanGenres(input.preferredGenres(), List.of())
                    : (current.preferredGenres() != null ? current.preferredGenres() : List.of());
            String nextLabel = input.personalityLabel() != null
                    ? cleanText(input.personalityLabel(), 80, "")
                    : (current.personalityLabel() != null ? current.personalityLabel() : "");
            updated = updated.withPersona(nextGenres, nextLabel, logs, now);
        }
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
        return toSummaryView(updated);
    }

    /** Bat hoac tat quyen su dung avatar/hinh nen GIF dong cho nguoi dung. */
    public synchronized UserSummaryView updateGifAllowedByUserId(String shortIdOrUserId, boolean gifAllowed, String actor) {
        syncAccountsFromViewerAuthIfNeeded();
        UnifiedUser current = requireUserByShortId(shortIdOrUserId);
        String now = Instant.now().toString();
        String detail = (gifAllowed ? "Cấp quyền GIF động bởi " : "Thu hồi quyền GIF động bởi ")
                + cleanText(actor, 60, "admin");
        List<InteractionLog> logs = prependLog(current.interactionLogs(), "admin_gif_toggle",
                detail, current.currentIp(), now);
        UnifiedUser updated = current.withGifAllowed(gifAllowed, logs, now);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
        return toSummaryView(updated);
    }

    public synchronized PersonaRules getPersonaRules() {
        return state.personaRules() != null ? state.personaRules() : PersonaRules.defaults();
    }

    public synchronized PersonaRules updatePersonaRules(PersonaRules input) {
        PersonaRules sanitized = (input != null ? input : PersonaRules.defaults()).sanitize();
        persistAndSwap(state.withPersonaRules(sanitized));
        return sanitized;
    }

    public synchronized RecommendationView recommendForViewer(String userId, String userAgent) {
        return recommendForViewer(userId, userAgent, null);
    }

    public synchronized RecommendationView recommendForViewer(String userId,
                                                              String userAgent,
                                                              RecommendationInput input) {
        PersonaRules rules = getPersonaRules();
        UnifiedUser user = (userId != null && !userId.isBlank()) ? findByUserId(state.users(), userId) : null;
        ViewerLibrary baseLibrary = (userId != null && !userId.isBlank())
                ? viewerAuthService.librarySnapshot(userId)
                : ViewerLibrary.empty();
        ViewerLibrary library = PersonaAnalyzer.mergeSignals(baseLibrary, input);
        String deviceLabel = (user != null && user.currentDevice() != null && !user.currentDevice().isBlank())
                ? user.currentDevice()
                : ClientMetaParser.parse(null, userAgent, null).device();
        PersonaAnalysis analysis = PersonaAnalyzer.analyze(
                user != null ? user.preferredGenres() : List.of(),
                user != null ? user.personalityLabel() : "",
                library,
                deviceLabel,
                rules,
                PersonaAnalyzer.currentLocalHour()
        );
        return new RecommendationView(
                analysis.effectiveGenres(),
                analysis.inferredGenres(),
                analysis.personalityLabel(),
                analysis.source(),
                rules.customBannerNote(),
                analysis.deviceCategory()
        );
    }

    /** Cong don ngay VIP cho nguoi dung theo shortId hoac userId. */
    public synchronized UserSummaryView grantVipByDays(String shortId, int days) {
        return grantVipByDays(shortId, days, "Cấp VIP", "system");
    }

    /** Cong don hoac thu hoi ngay VIP kem ly do va tac nhan ghi nhat ky. */
    public synchronized UserSummaryView grantVipByDays(String shortIdOrUserId, int days, String reason, String actor) {
        if (days > 3650) {
            throw new IllegalArgumentException("Số ngày VIP tối đa là 3650.");
        }
        syncAccountsFromViewerAuthIfNeeded();
        UnifiedUser current = requireUserByShortId(shortIdOrUserId);
        Instant nowInstant = Instant.now();
        String now = nowInstant.toString();
        String nextTier;
        String nextVipExp;
        String actionCode;
        String logDetail;
        if (days <= 0) {
            nextTier = "free";
            nextVipExp = null;
            actionCode = "vip_revoke";
            logDetail = "Thu hồi VIP (" + cleanText(reason, 100, "Thu hồi") + ") bởi " + cleanText(actor, 60, "system");
        } else {
            nextTier = "vip";
            nextVipExp = AdminUsersModeration.computeGrantedVipExpiry(current, days, nowInstant);
            actionCode = "vip_grant";
            logDetail = "Cộng " + days + " ngày VIP (" + cleanText(reason, 100, "VIP") + ") bởi " + cleanText(actor, 60, "system");
        }
        List<InteractionLog> logs = prependLog(current.interactionLogs(), actionCode, logDetail, current.currentIp(), now);
        UnifiedUser updated = copyUserMetadata(current, current.email(), current.name(), current.color(),
                current.verified(), nextTier, nextVipExp, current.banStatus(), current.banReason(),
                current.banExpiresAt(), current.note(), current.lastSeenAt(), now, logs);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
        return toSummaryView(updated);
    }

    /** Ha hang cac tai khoan VIP da qua han su dung ve free. */
    public synchronized int expireStaleVips() {
        List<UnifiedUser> next = new ArrayList<>(state.users());
        int expired = AdminUsersModeration.expireStaleVipUsers(next, Instant.now());
        if (expired > 0) {
            persistAndSwap(state.withUsers(List.copyOf(next)));
        }
        return expired;
    }

    public synchronized UserSummaryView forceLogout(String shortId, String actor) {
        UnifiedUser current = requireUserByShortId(shortId);
        String now = Instant.now().toString();
        List<InteractionLog> logs = prependLog(current.interactionLogs(), "force_logout",
                "Thu hồi phiên bởi " + actor, current.currentIp(), now);
        UnifiedUser updated = current.withSessionEpoch(nextStrictEpoch(current), logs, now);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
        return toSummaryView(updated);
    }

    public UserSummaryView resetPassword(String shortId, String newPlainPassword, String actor) {
        if (newPlainPassword == null || newPlainPassword.trim().length() < 6 || newPlainPassword.trim().length() > 128) {
            throw new IllegalArgumentException("Mật khẩu mới phải từ 6 đến 128 ký tự.");
        }
        String userId;
        synchronized (this) {
            userId = requireUserByShortId(shortId).userId();
        }
        // Goi ra ngoai synchronized de tranh deadlock cheo voi ViewerAuthService
        viewerAuthService.adminSetPassword(userId, newPlainPassword.trim());

        synchronized (this) {
            UnifiedUser current = requireUserByShortId(shortId);
            String now = Instant.now().toString();
            List<InteractionLog> logs = prependLog(current.interactionLogs(), "reset_password",
                    "Đặt lại mật khẩu bởi " + actor, current.currentIp(), now);
            UnifiedUser updated = current.withSessionEpoch(nextStrictEpoch(current), logs, now);
            List<UnifiedUser> next = new ArrayList<>(state.users());
            upsertUser(next, updated);
            persistAndSwap(state.withUsers(List.copyOf(next)));
            return toSummaryView(updated);
        }
    }

    /** Xac nhan da xem canh bao doi IP trong Admin. */
    public synchronized UserSummaryView ackIpAlertByAdmin(String shortId, String actor) {
        UnifiedUser current = requireUserByShortId(shortId);
        if (current.pendingIpAlert() == null) {
            return toSummaryView(current);
        }
        String now = Instant.now().toString();
        List<InteractionLog> logs = prependLog(current.interactionLogs(), "ack_ip_alert",
                "Admin " + actor + " xác nhận cảnh báo đổi IP", current.currentIp(), now);
        UnifiedUser updated = current.withPendingIpAlert(null, now);
        updated = copyUserMetadata(updated, updated.email(), updated.name(), updated.color(),
                updated.verified(), updated.tier(), updated.vipExpiresAt(), updated.banStatus(),
                updated.banReason(), updated.banExpiresAt(), updated.note(), updated.communityRole(),
                updated.lastSeenAt(), now, logs);
        List<UnifiedUser> next = new ArrayList<>(state.users());
        upsertUser(next, updated);
        persistAndSwap(state.withUsers(List.copyOf(next)));
        return toSummaryView(updated);
    }

    /** Khoa hoac mo quyen su dung mic toan he thong cho nguoi dung theo thoi han. */
    public UserSummaryView updateUserVoiceBan(String shortIdOrUserId, VoiceBanInput input, String actor) {
        UnifiedUser updated;
        String nextExp;
        String nextReason;
        synchronized (this) {
            syncAccountsFromViewerAuthIfNeeded();
            UnifiedUser current = requireUserByShortId(shortIdOrUserId);
            Instant nowInstant = Instant.now();
            String now = nowInstant.toString();
            boolean clear = input == null || Boolean.TRUE.equals(input.clear())
                    || (input.durationMinutes() != null && input.durationMinutes() <= 0);
            if (clear) {
                nextExp = null;
                nextReason = "";
            } else if (input.durationMinutes() != null) {
                int mins = Math.min(525_600, Math.max(1, input.durationMinutes()));
                nextExp = nowInstant.plus(mins, ChronoUnit.MINUTES).toString();
                nextReason = cleanText(input.reason(), 240, "Bị quản trị viên tạm khóa mic");
            } else if (input.expiresAt() != null && !input.expiresAt().isBlank()) {
                String parsed = cleanIsoOrNull(input.expiresAt());
                if (parsed == null) {
                    throw new IllegalArgumentException("Thời hạn khóa mic không đúng định dạng ISO-8601.");
                }
                nextExp = parsed;
                nextReason = cleanText(input.reason(), 240, "Bị quản trị viên tạm khóa mic");
            } else {
                throw new IllegalArgumentException("Thiếu thời lượng khóa mic (durationMinutes hoặc expiresAt).");
            }
            String actionCode = nextExp == null ? "voice_unban" : "voice_ban";
            String detail = nextExp == null
                    ? "Mở khóa mic bởi " + cleanText(actor, 60, "admin")
                    : "Khóa mic đến " + nextExp + " (" + nextReason + ") bởi " + cleanText(actor, 60, "admin");
            List<InteractionLog> logs = prependLog(current.interactionLogs(), actionCode, detail, current.currentIp(), now);
            updated = current.withVoiceBan(nextExp, nextReason, logs, now);
            List<UnifiedUser> next = new ArrayList<>(state.users());
            upsertUser(next, updated);
            persistAndSwap(state.withUsers(List.copyOf(next)));
        }
        WatchRoomService rooms = watchRoomProvider != null ? watchRoomProvider.getIfAvailable() : null;
        if (rooms != null) {
            rooms.syncUserVoiceBan(updated.userId(), nextExp, nextReason);
        }
        return toSummaryView(updated);
    }

    /** Xoa vinh vien tai khoan nguoi dung tu trang quan tri. */
    public UserSummaryView deleteUser(String shortId, String actor) {
        UnifiedUser snapshot;
        synchronized (this) {
            snapshot = requireUserByShortId(shortId);
        }
        try {
            viewerAuthService.adminDeleteAccount(snapshot.userId());
        } catch (ResourceNotFoundException ignored) {
            // Tai khoan goc co the da duoc xoa truoc do; van tiep tuc don ho so hop nhat
        }
        viewerAuthService.deleteBackgroundFileQuietly(snapshot.vipBgUrl());
        synchronized (this) {
            UnifiedUser removed = requireUserByShortId(snapshot.shortId());
            List<UnifiedUser> nextUsers = state.users().stream()
                    .filter(u -> !u.shortId().equals(removed.shortId()))
                    .toList();
            List<DirectWarning> nextWarnings = state.warnings().stream()
                    .filter(w -> !removed.shortId().equals(w.targetShortId()))
                    .toList();
            List<SupportTicket> nextTickets = state.supportTickets().stream()
                    .filter(t -> !removed.shortId().equals(t.shortId()))
                    .toList();
            persistAndSwap(new PersistedUsersState(
                    state.legacyMembersMigrated(),
                    List.copyOf(nextUsers),
                    state.ipBans(),
                    List.copyOf(nextWarnings),
                    List.copyOf(nextTickets),
                    state.personaRules()
            ));
            return new UserSummaryView(
                    removed.shortId(), removed.userId(), removed.email(), removed.name(),
                    removed.color(), removed.verified(), removed.tier(), false, removed.vipExpiresAt(),
                    removed.banStatus(), removed.banReason(), removed.banExpiresAt(), removed.note(),
                    removed.currentIp(), removed.currentGeo(), removed.currentDevice(),
                    removed.lastSeenAt(), removed.createdAt(), removed.updatedAt(),
                    "local", false, List.of(), List.of(), List.of(), "",
                    removed.vipThemeEnabled(), cleanCommunityRoleQuiet(removed.communityRole()),
                    removed.vipBgUrl(), null, null, null, null, "", removed.gifAllowed()
            );
        }
    }

    // ------------------------------------------------------------------ IP Bans, Warnings & Support (Admin)

    public synchronized List<IpBanEntry> listIpBans() {
        return List.copyOf(state.ipBans());
    }

    public synchronized IpBanEntry addIpBan(IpBanInput input, String actor) {
        List<IpBanEntry> next = AdminUsersModeration.buildNextIpBans(state.ipBans(), input, actor);
        persistAndSwap(state.withIpBans(next));
        AntiDevToolsService antiDevTools = antiDevToolsProvider != null ? antiDevToolsProvider.getIfAvailable() : null;
        if (antiDevTools != null) {
            antiDevTools.exportNginxDenyConf();
        }
        return next.get(0);
    }

    public synchronized IpBanEntry upsertAutoIpBan(String targetIp,
                                                  String reason,
                                                  Instant expiresAt,
                                                  String userAgent,
                                                  String lastPath) {
        List<IpBanEntry> next = AdminUsersModeration.buildNextAutoIpBans(
                state.ipBans(), targetIp, reason, expiresAt, userAgent, lastPath);
        persistAndSwap(state.withIpBans(next));
        return next.get(0);
    }

    public synchronized boolean removeIpBan(String id) {
        if (id == null || id.isBlank()) return false;
        String removedTarget = null;
        List<IpBanEntry> next = new ArrayList<>(state.ipBans().size());
        for (IpBanEntry entry : state.ipBans()) {
            if (entry.id().equals(id)) {
                removedTarget = entry.target();
            } else {
                next.add(entry);
            }
        }
        if (removedTarget == null) return false;
        persistAndSwap(state.withIpBans(List.copyOf(next)));
        AntiDevToolsService antiDevTools = antiDevToolsProvider != null ? antiDevToolsProvider.getIfAvailable() : null;
        if (antiDevTools != null) {
            antiDevTools.clearStrikes(removedTarget);
            antiDevTools.exportNginxDenyConf();
        }
        return true;
    }

    public synchronized List<DirectWarning> listWarnings() {
        return List.copyOf(state.warnings());
    }

    public synchronized DirectWarning sendWarning(String shortId, String title, String message, String severity, String actor) {
        String target = (shortId == null || shortId.isBlank() || "all".equalsIgnoreCase(shortId.trim()))
                ? "all" : requireUserByShortId(shortId).shortId();
        List<DirectWarning> next = AdminUsersModeration.buildNextWarnings(
                state.warnings(), target, title, message, severity, actor);
        persistAndSwap(state.withWarnings(next));
        return next.get(0);
    }

    public synchronized void deleteWarning(String id) {
        if (id == null || id.isBlank()) {
            throw new ResourceNotFoundException("WARNING_NOT_FOUND", "Không tìm thấy cảnh báo cần xoá.");
        }
        List<DirectWarning> next = new ArrayList<>(state.warnings().size());
        boolean found = false;
        for (DirectWarning w : state.warnings()) {
            if (w.id().equals(id)) {
                found = true;
            } else {
                next.add(w);
            }
        }
        if (!found) {
            throw new ResourceNotFoundException("WARNING_NOT_FOUND", "Không tìm thấy cảnh báo cần xoá.");
        }
        persistAndSwap(state.withWarnings(List.copyOf(next)));
    }

    public synchronized List<SupportTicket> listSupportTickets(String status, String q) {
        return AdminUsersModeration.filterTickets(state.supportTickets(), status, q);
    }

    public synchronized SupportTicket replySupportTicket(String shortId, AdminSupportReplyInput input, String actor) {
        UnifiedUser user = requireUserByShortId(shortId);
        PersistedUsersState next = AdminUsersModeration.appendAdminSupportReply(state, user, input, actor);
        persistAndSwap(next);
        return next.supportTickets().get(0);
    }

    public synchronized SupportTicket markSupportTicketRead(String ticketId) {
        var res = AdminUsersModeration.markTicketReadByAdmin(state.supportTickets(), ticketId);
        if (res.dirty()) {
            persistAndSwap(state.withSupportTickets(res.updatedAll()));
        }
        return res.ticket();
    }

    public synchronized SupportTicket closeSupportTicket(String ticketId, String actor) {
        var res = AdminUsersModeration.closeTicketByAdmin(state.supportTickets(), ticketId);
        if (res.dirty()) {
            persistAndSwap(state.withSupportTickets(res.updatedAll()));
        }
        return res.ticket();
    }

    public synchronized SupportTicket deleteSupportMessage(String ticketId, String messageId) {
        var res = AdminUsersModeration.deleteAdminSupportMessage(state.supportTickets(), ticketId, messageId);
        persistAndSwap(state.withSupportTickets(res.updatedAll()));
        return res.ticket();
    }

    public synchronized void deleteSupportTicket(String ticketId) {
        List<SupportTicket> next = AdminUsersModeration.deleteSupportTicketById(state.supportTickets(), ticketId);
        persistAndSwap(state.withSupportTickets(next));
    }

    public synchronized int clearAllSupportTickets() {
        int count = state.supportTickets().size();
        if (count > 0) {
            persistAndSwap(state.withSupportTickets(List.of()));
        }
        return count;
    }

    // ------------------------------------------------------------------ khoi tao, luu dia & helpers

    public synchronized void reloadFromDisk() {
        setMemoryState(initializeState());
    }

    private PersistedUsersState initializeState() {
        PersistedUsersState loaded = store.loadOrDefault();
        List<UnifiedUser> merged = new ArrayList<>(loaded.users());
        boolean changed = false;
        if (!loaded.legacyMembersMigrated()) {
            store.migrateLegacyMembers(merged);
            loaded = new PersistedUsersState(true, merged, loaded.ipBans(), loaded.warnings(), loaded.supportTickets());
            changed = true;
        }
        changed |= store.reconcileViewerAccounts(merged, viewerAuthService);
        PersistedUsersState finalState = loaded.withUsers(List.copyOf(merged));
        if (changed) {
            try {
                store.writeToDisk(finalState);
            } catch (IOException ex) {
                log.warn("[admin-users] Khong luu duoc trang thai khoi tao: {}", ex.getMessage());
            }
        }
        return finalState;
    }

    private void syncAccountsFromViewerAuthIfNeeded() {
        List<UnifiedUser> next = new ArrayList<>(state.users());
        if (store.reconcileViewerAccounts(next, viewerAuthService)) {
            persistAndSwap(state.withUsers(List.copyOf(next)));
        }
    }

    private void setMemoryState(PersistedUsersState next) {
        Map<String, UnifiedUser> index = new LinkedHashMap<>(Math.max(16, next.users().size()));
        for (UnifiedUser user : next.users()) {
            if (user != null && user.userId() != null) {
                index.put(user.userId(), user);
            }
        }
        this.usersByIdCache = Collections.unmodifiableMap(index);
        this.state = next;
    }

    private void persistAndSwap(PersistedUsersState next) {
        try {
            store.writeToDisk(next);
            setMemoryState(next);
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu người dùng xuống ổ đĩa.", ex);
        }
    }

    private static UnifiedUser copyUserMetadata(UnifiedUser u, String email, String name, String color,
                                                boolean verified, String tier, String vipExp, String banStatus,
                                                String banReason, String banExp, String note, String lastSeenAt,
                                                String updatedAt, List<InteractionLog> logs) {
        return copyUserMetadata(u, email, name, color, verified, tier, vipExp, banStatus, banReason, banExp,
                note, cleanCommunityRoleQuiet(u.communityRole()), lastSeenAt, updatedAt, logs);
    }

    private static UnifiedUser copyUserMetadata(UnifiedUser u, String email, String name, String color,
                                                boolean verified, String tier, String vipExp, String banStatus,
                                                String banReason, String banExp, String note, String communityRole,
                                                String lastSeenAt, String updatedAt, List<InteractionLog> logs) {
        return new UnifiedUser(u.shortId(), u.userId(), email, name, color, verified, tier, vipExp,
                banStatus, banReason, banExp, u.sessionMinEpoch(), u.lastTokenEpoch(), note,
                u.currentIp(), u.currentGeo(), u.currentDevice(), lastSeenAt, u.createdAt(), updatedAt,
                u.ipHistory(), logs, u.preferredGenres(), u.personalityLabel(),
                u.vipThemeEnabled(), cleanCommunityRoleQuiet(communityRole), u.vipBgUrl(), u.pendingIpAlert(),
                u.onlineSinceAt(), u.watchingNow(), u.voiceBanExpiresAt(), u.voiceBanReason(), u.gifAllowed());
    }

    private UnifiedUser mergeTracking(UnifiedUser u, String name, String color, ParsedClient client,
                                      String action, String detail, String now, long tokenEpoch,
                                      boolean enforceSingleSession, boolean detectIpChange) {
        List<IpHistoryEntry> history = new ArrayList<>(u.ipHistory());
        IpHistoryEntry entry = new IpHistoryEntry(client.ip(), client.geo(), client.device(),
                client.os(), client.browser(), client.userAgent(), now);
        if (!history.isEmpty() && history.get(0).ip().equals(client.ip()) && history.get(0).device().equals(client.device())) {
            history.set(0, entry);
        } else {
            history.add(0, entry);
            while (history.size() > AdminUsersModels.MAX_IP_HISTORY) history.remove(history.size() - 1);
        }
        List<InteractionLog> logs = action != null
                ? prependLog(u.interactionLogs(), action, detail, client.ip(), now) : u.interactionLogs();
        long nextSessionMinEpoch = enforceSingleSession
                ? Math.max(u.sessionMinEpoch(), tokenEpoch)
                : u.sessionMinEpoch();
        IpChangeNotice nextAlert = u.pendingIpAlert();
        if (detectIpChange && isRealIp(client.ip()) && isRealIp(u.currentIp()) && !u.currentIp().equals(client.ip())) {
            nextAlert = new IpChangeNotice(u.currentIp(), client.ip(), client.geo(), client.device(), now);
        }
        boolean wasOnline = isWithinWindow(u.lastSeenAt(), ONLINE_WINDOW_MS);
        String nextOnlineSince = wasOnline
                ? ((u.onlineSinceAt() != null && !u.onlineSinceAt().isBlank()) ? u.onlineSinceAt()
                        : ((u.lastSeenAt() != null && !u.lastSeenAt().isBlank()) ? u.lastSeenAt() : now))
                : now;
        WatchingSnapshot carriedWatching = wasOnline ? u.watchingNow() : null;
        return new UnifiedUser(u.shortId(), u.userId(), u.email(), name, color, u.verified(), u.tier(), u.vipExpiresAt(),
                u.banStatus(), u.banReason(), u.banExpiresAt(), nextSessionMinEpoch,
                Math.max(u.lastTokenEpoch(), tokenEpoch), u.note(), client.ip(), client.geo(), client.device(),
                now, u.createdAt(), now, List.copyOf(history), logs, u.preferredGenres(), u.personalityLabel(),
                u.vipThemeEnabled(), cleanCommunityRoleQuiet(u.communityRole()), u.vipBgUrl(), nextAlert,
                nextOnlineSince, carriedWatching, u.voiceBanExpiresAt(), u.voiceBanReason(), u.gifAllowed());
    }

    private static WatchingSnapshot parseWatchingInput(PulseInput input, String now) {
        if (input == null || input.watchingTitle() == null || input.watchingTitle().isBlank()) {
            return null;
        }
        return new WatchingSnapshot(
                cleanText(input.watchingTitle(), 140, ""),
                cleanText(input.watchingEpisode(), 60, ""),
                cleanText(input.watchingKind(), 24, "movie"),
                cleanText(input.watchingSlug(), 140, ""),
                cleanText(input.watchingProvider(), 32, ""),
                now
        );
    }

    private static boolean isRealIp(String ip) {
        return ip != null && !ip.isBlank() && !"local".equalsIgnoreCase(ip.trim());
    }

    private UnifiedUser requireUserByShortId(String shortIdOrId) {
        if (shortIdOrId == null || shortIdOrId.isBlank()) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng.");
        }
        String key = shortIdOrId.trim();
        for (UnifiedUser u : state.users()) {
            if (u.shortId().equalsIgnoreCase(key) || u.userId().equals(key)) return u;
        }
        throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng '" + key + "'.");
    }

    private UnifiedUser requireUserByUserId(String userId) {
        UnifiedUser user = findByUserId(state.users(), userId);
        if (user == null) {
            syncAccountsFromViewerAuthIfNeeded();
            user = findByUserId(state.users(), userId);
        }
        if (user == null) throw new UnauthorizedException("Tài khoản người dùng không tồn tại.");
        return user;
    }

    private UserSummaryView toSummaryView(UnifiedUser u) {
        ViewerAccount acc = viewerAuthService.snapshotAccounts().stream()
                .filter(a -> a.id().equals(u.userId()))
                .findFirst()
                .orElse(null);
        String authProvider = acc != null ? acc.resolvedAuthProvider() : "local";
        boolean hasPassword = acc != null && acc.hasPassword();
        ViewerLibrary library = viewerAuthService.librarySnapshot(u.userId());
        PersonaAnalysis analysis = PersonaAnalyzer.analyze(
                u.preferredGenres(),
                u.personalityLabel(),
                library,
                u.currentDevice(),
                getPersonaRules(),
                PersonaAnalyzer.currentLocalHour()
        );
        List<String> pinned = u.preferredGenres() != null ? u.preferredGenres() : List.of();
        boolean isOnlineNow = isWithinWindow(u.lastSeenAt(), ONLINE_WINDOW_MS);
        String effectiveOnlineSince = isOnlineNow
                ? ((u.onlineSinceAt() != null && !u.onlineSinceAt().isBlank()) ? u.onlineSinceAt() : u.lastSeenAt())
                : null;
        WatchingSnapshot effectiveWatching = isOnlineNow ? u.watchingNow() : null;
        String activeVoiceExp = activeVoiceBanExpiresAt(u);
        String activeVoiceReason = activeVoiceExp != null ? cleanText(u.voiceBanReason(), 240, "") : "";
        return new UserSummaryView(u.shortId(), u.userId(), u.email(), u.name(), u.color(), u.verified(),
                u.tier(), isVipCurrentlyActive(u) && !isCurrentlyHardBanned(u), u.vipExpiresAt(),
                u.banStatus(), u.banReason(), u.banExpiresAt(), u.note(),
                u.currentIp(), u.currentGeo(), u.currentDevice(), u.lastSeenAt(), u.createdAt(), u.updatedAt(),
                authProvider, hasPassword, pinned, analysis.inferredGenres(),
                analysis.effectiveGenres(), analysis.personalityLabel(),
                u.vipThemeEnabled(), cleanCommunityRoleQuiet(u.communityRole()), u.vipBgUrl(),
                effectiveOnlineSince, effectiveWatching, u.pendingIpAlert(), activeVoiceExp, activeVoiceReason,
                u.gifAllowed());
    }
}
