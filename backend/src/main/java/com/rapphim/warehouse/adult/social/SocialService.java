package com.rapphim.warehouse.adult.social;

import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.gate.SelfDeclaredAgeVerificationProvider;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.ContributorRankBadge;
import com.rapphim.warehouse.adult.model.AdultDomainModels;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BannedTermRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.CropBox;
import com.rapphim.warehouse.adult.model.AdultDomainModels.DirectMessageRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.FriendshipRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialNotificationRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UserBlockRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.AdminUsersService.ViewerProfileExtras;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.VALID_FRIEND_REQUEST_POLICIES;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.VALID_PROFILE_VISIBILITIES;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.VALID_ROOM_INVITE_POLICIES;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.foldAsciiLower;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.matchBannedTerms;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeHandle;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;

/**
 * Dich vu mang xa hoi toan site (/api/v1/social/**) cho ca /phimhay va /phim18:
 * ho so @handle, quyen rieng tu, ket ban, chan hai chieu, nhan tin rieng DM va thong bao SSE.
 */
@Service
public class SocialService {

    private static final long SSE_TIMEOUT_MS = TimeUnit.MINUTES.toMillis(10);
    private static final int MAX_EMITTERS_PER_USER = 4;
    private static final long ONLINE_WINDOW_MS = TimeUnit.MINUTES.toMillis(2);
    private static final int MAX_TRACKED_USERS = 10_000;
    private static final int MAX_RATE_LIMIT_ENTRIES = 5_000;
    private static final long TYPING_COOLDOWN_MS = 1_000L;
    private static final long REACT_COOLDOWN_MS = 250L;
    private static final int DEFAULT_DM_LIMIT = 50;
    private static final int MAX_DM_LIMIT = 100;
    private static final Set<String> ALLOWED_DM_REACTIONS = Set.of("👍", "❤️", "😂", "😮", "😢", "🔥");

    private final AdultWarehouseStore store;
    private final AdultSettingsService settingsService;
    private final ViewerAuthService viewerAuthService;
    private final ObjectProvider<AdultLeaderboardService> leaderboardProvider;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdultDiscoveryService> discoveryProvider;
    private final ConcurrentHashMap<String, CopyOnWriteArrayList<SseEmitter>> userEmitters = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> lastSeenByUser = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> typingRateLimit = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> reactRateLimit = new ConcurrentHashMap<>();
    private final ScheduledExecutorService sseScheduler;

    public SocialService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            ViewerAuthService viewerAuthService,
            ObjectProvider<AdultLeaderboardService> leaderboardProvider
    ) {
        this(store, settingsService, viewerAuthService, leaderboardProvider, null, null);
    }

    @Autowired
    public SocialService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            ViewerAuthService viewerAuthService,
            ObjectProvider<AdultLeaderboardService> leaderboardProvider,
            @Lazy ObjectProvider<AdminUsersService> adminUsersProvider,
            @Lazy ObjectProvider<AdultDiscoveryService> discoveryProvider
    ) {
        this.store = store;
        this.settingsService = settingsService;
        this.viewerAuthService = viewerAuthService;
        this.leaderboardProvider = leaderboardProvider;
        this.adminUsersProvider = adminUsersProvider;
        this.discoveryProvider = discoveryProvider;
        this.sseScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "social-events-sse");
            t.setDaemon(true);
            return t;
        });
        this.sseScheduler.scheduleAtFixedRate(this::sendPingSafe, 25, 25, TimeUnit.SECONDS);
    }

    @PreDestroy
    public void shutdown() {
        sseScheduler.shutdownNow();
        userEmitters.values().forEach(list -> list.forEach(SocialService::completeQuietly));
        userEmitters.clear();
    }

    public record ProfilePatchInput(
            String handle,
            String bio,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            String dob,
            CropBox avatarCrop,
            CropBox bgCrop,
            Boolean hideBackgroundPublic,
            String displayName
    ) {
        public ProfilePatchInput(String handle, String bio) {
            this(handle, bio, null, null, null, null, null, null, null, null, null, null);
        }
    }

    public record PrivacyPatchInput(
            String profileVisibility,
            String whoCanFriendRequest,
            String whoCanInviteRoom,
            Boolean showOnline
    ) {}

    public record SocialProfileView(
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            String bio,
            String profileVisibility,
            String whoCanFriendRequest,
            String whoCanInviteRoom,
            boolean showOnline,
            String rankTier,
            String rankColor,
            String friendshipStatus,
            String bannerUrl,
            String nameTier,
            boolean vipActive,
            String communityRole,
            boolean gifAllowed,
            CropBox avatarCrop,
            CropBox bgCrop,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            String dob,
            boolean adultVerified,
            long subscriberCount,
            boolean isSubscribed,
            boolean hideBackgroundPublic,
            boolean socialLocked,
            boolean online,
            String lastSeenAt
    ) {
        public SocialProfileView(
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                String bio,
                String profileVisibility,
                String whoCanFriendRequest,
                String whoCanInviteRoom,
                boolean showOnline,
                String rankTier,
                String rankColor,
                String friendshipStatus,
                String bannerUrl,
                String nameTier,
                boolean vipActive,
                String communityRole,
                boolean gifAllowed,
                CropBox avatarCrop,
                CropBox bgCrop,
                String country,
                String city,
                String gender,
                String relationshipStatus,
                String sexualOrientation,
                String dob,
                boolean adultVerified,
                long subscriberCount,
                boolean isSubscribed,
                boolean hideBackgroundPublic,
                boolean socialLocked
        ) {
            this(userId, handle, displayName, avatarUrl, bio, profileVisibility, whoCanFriendRequest,
                    whoCanInviteRoom, showOnline, rankTier, rankColor, friendshipStatus,
                    bannerUrl, nameTier, vipActive, communityRole, gifAllowed,
                    avatarCrop, bgCrop, country, city, gender, relationshipStatus, sexualOrientation,
                    dob, adultVerified, subscriberCount, isSubscribed, hideBackgroundPublic, socialLocked,
                    false, null);
        }

        public SocialProfileView(
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                String bio,
                String profileVisibility,
                String whoCanFriendRequest,
                String whoCanInviteRoom,
                boolean showOnline,
                String rankTier,
                String rankColor,
                String friendshipStatus
        ) {
            this(userId, handle, displayName, avatarUrl, bio, profileVisibility, whoCanFriendRequest,
                    whoCanInviteRoom, showOnline, rankTier, rankColor, friendshipStatus,
                    "", hasText(rankTier) ? rankTier : "normal", false, "", false,
                    CropBox.defaults(), CropBox.defaults(), "", "", "", "", "",
                    null, false, 0L, false, false, false, false, null);
        }
    }

    public record SocialUserSummary(
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            String rankTier,
            String rankColor,
            boolean online,
            String lastSeenAt,
            boolean vipActive,
            String communityRole
    ) {
        public SocialUserSummary(
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                String rankTier,
                String rankColor,
                boolean online,
                String lastSeenAt
        ) {
            this(userId, handle, displayName, avatarUrl, rankTier, rankColor, online, lastSeenAt, false, "");
        }

        public SocialUserSummary(
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                String rankTier,
                String rankColor
        ) {
            this(userId, handle, displayName, avatarUrl, rankTier, rankColor, false, null, false, "");
        }
    }

    public record DmConversationSummary(
            SocialUserSummary peer,
            DirectMessageRecord lastMessage,
            long unreadCount,
            String lastMessageAt
    ) {}

    public record FriendRequestView(
            long id,
            String status,
            SocialUserSummary user,
            String createdAt
    ) {}

    public record FriendRequestsResponse(
            List<FriendRequestView> incoming,
            List<FriendRequestView> outgoing
    ) {}

    public record BlockedUserView(
            String userId,
            String handle,
            String displayName,
            String createdAt
    ) {}

    public record NotificationsView(
            long unreadCount,
            List<SocialNotificationRecord> items
    ) {}

    // ------------------------------------------------------------------ Profiles & Privacy

    public SocialProfileRecord ensureProfile(String userId) {
        SocialProfileRecord existing = findProfileByUserId(userId);
        if (existing != null) {
            return existing;
        }
        ViewerAccount acc = findViewerAccount(userId);
        if (acc == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người dùng.");
        }

        String now = nowIso();
        SocialProfileRecord created = store.write(m -> {
            for (SocialProfileRecord sp : m.socialProfiles) {
                if (userId.equals(sp.userId())) {
                    return sp;
                }
            }
            String candidate = deriveDefaultHandle(acc, m.socialProfiles);
            SocialProfileRecord rec = new SocialProfileRecord(
                    userId, candidate, "", "public", "everyone", "everyone", true, null, now, now);
            m.socialProfiles.add(rec);
            return rec;
        });
        store.syncSocialProfileToDb(created);
        return created;
    }

    public SocialProfileView getMyProfile(String userId) {
        SocialProfileRecord sp = ensureProfile(userId);
        return toProfileView(sp, "self", userId);
    }

    public SocialProfileView updateProfile(String userId, ProfilePatchInput input) {
        SocialProfileRecord current = ensureProfile(userId);
        if (input == null) {
            return toProfileView(current, "self", userId);
        }
        if (current.socialLocked()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "SOCIAL_LOCKED",
                    "Tài khoản mạng xã hội đang bị quản trị viên tạm khóa chỉnh sửa.");
        }
        String nextHandle = current.handle();
        if (input.handle() != null) {
            nextHandle = normalizeHandle(input.handle());
        }
        String nextBio = current.bio();
        if (input.bio() != null) {
            nextBio = cleanText(input.bio(), 1000, "");
            List<BannedTermRecord> hits = matchBannedTerms(nextBio, store.snapshot().bannedTerms());
            if (hits.stream().anyMatch(t -> "block".equalsIgnoreCase(t.severity()))) {
                throw new AdultStatusException(HttpStatus.BAD_REQUEST, "BANNED_TERM",
                        "Tiểu sử chứa từ khóa bị cấm.");
            }
        }
        String nextCountry = input.country() != null ? cleanText(input.country(), 80, "") : current.country();
        String nextCity = input.city() != null ? cleanText(input.city(), 80, "") : current.city();
        String nextGender = input.gender() != null ? cleanText(input.gender(), 40, "") : current.gender();
        String nextRel = input.relationshipStatus() != null
                ? cleanText(input.relationshipStatus(), 60, "") : current.relationshipStatus();
        String nextOrientation = input.sexualOrientation() != null
                ? cleanText(input.sexualOrientation(), 60, "") : current.sexualOrientation();
        CropBox nextAvatarCrop = input.avatarCrop() != null ? input.avatarCrop() : current.avatarCrop();
        CropBox nextBgCrop = input.bgCrop() != null ? input.bgCrop() : current.bgCrop();
        boolean nextHideBg = input.hideBackgroundPublic() != null
                ? input.hideBackgroundPublic() : current.hideBackgroundPublic();

        String finalHandle = nextHandle;
        String finalBio = nextBio;
        String now = nowIso();

        // Kiem tra trung @handle truoc khi ghi xuong ViewerAuthService de tranh lech du lieu neu 409 HANDLE_TAKEN
        var preCheckSnap = store.snapshot();
        for (SocialProfileRecord sp : preCheckSnap.socialProfiles()) {
            if (!userId.equals(sp.userId()) && finalHandle.equalsIgnoreCase(sp.handle())) {
                throw new AdultStatusException(HttpStatus.CONFLICT, "HANDLE_TAKEN",
                        "Handle @" + finalHandle + " đã được người dùng khác sử dụng.");
            }
        }

        if (input.dob() != null || input.displayName() != null
                || input.country() != null || input.city() != null || input.gender() != null
                || input.relationshipStatus() != null || input.sexualOrientation() != null
                || input.bio() != null || input.avatarCrop() != null || input.bgCrop() != null) {
            viewerAuthService.syncPersonalInfoFromSocial(
                    userId,
                    input.displayName(),
                    nextBio,
                    nextCountry,
                    nextCity,
                    nextGender,
                    nextRel,
                    nextOrientation,
                    input.dob(),
                    nextAvatarCrop,
                    nextBgCrop
            );
        }

        SocialProfileRecord updated = store.write(m -> {
            for (SocialProfileRecord sp : m.socialProfiles) {
                if (!userId.equals(sp.userId()) && finalHandle.equalsIgnoreCase(sp.handle())) {
                    throw new AdultStatusException(HttpStatus.CONFLICT, "HANDLE_TAKEN",
                            "Handle @" + finalHandle + " đã được người dùng khác sử dụng.");
                }
            }
            for (int i = 0; i < m.socialProfiles.size(); i++) {
                SocialProfileRecord sp = m.socialProfiles.get(i);
                if (userId.equals(sp.userId())) {
                    SocialProfileRecord next = sp.withFullProfile(
                            finalHandle, finalBio, nextCountry, nextCity, nextGender,
                            nextRel, nextOrientation, nextAvatarCrop, nextBgCrop, nextHideBg, now);
                    m.socialProfiles.set(i, next);
                    return next;
                }
            }
            SocialProfileRecord created = new SocialProfileRecord(
                    userId, finalHandle, finalBio, "public", "everyone", "everyone", true, null, now, now,
                    nextCountry, nextCity, nextGender, nextRel, nextOrientation,
                    nextAvatarCrop, nextBgCrop, nextHideBg, false);
            m.socialProfiles.add(created);
            return created;
        });

        store.syncSocialProfileToDb(updated);
        return toProfileView(updated, "self", userId);
    }

    public SocialProfileView updatePrivacy(String userId, PrivacyPatchInput input) {
        SocialProfileRecord current = ensureProfile(userId);
        if (input == null) {
            return toProfileView(current, "self");
        }
        String nextVis = input.profileVisibility() != null
                ? requireChoice(input.profileVisibility().trim().toLowerCase(Locale.ROOT),
                VALID_PROFILE_VISIBILITIES, "profileVisibility phải là public, friends hoặc private.")
                : current.profileVisibility();
        String nextFriend = input.whoCanFriendRequest() != null
                ? requireChoice(input.whoCanFriendRequest().trim().toLowerCase(Locale.ROOT),
                VALID_FRIEND_REQUEST_POLICIES, "whoCanFriendRequest phải là everyone, friends_of_friends hoặc nobody.")
                : current.whoCanFriendRequest();
        String nextInvite = input.whoCanInviteRoom() != null
                ? requireChoice(input.whoCanInviteRoom().trim().toLowerCase(Locale.ROOT),
                VALID_ROOM_INVITE_POLICIES, "whoCanInviteRoom phải là everyone, friends hoặc nobody.")
                : current.whoCanInviteRoom();
        Boolean nextOnline = input.showOnline() != null ? input.showOnline() : current.showOnline();

        String now = nowIso();
        SocialProfileRecord updated = store.write(m -> {
            for (int i = 0; i < m.socialProfiles.size(); i++) {
                SocialProfileRecord sp = m.socialProfiles.get(i);
                if (userId.equals(sp.userId())) {
                    SocialProfileRecord next = sp.withPrivacy(nextVis, nextFriend, nextInvite, nextOnline, now);
                    m.socialProfiles.set(i, next);
                    return next;
                }
            }
            return current;
        });
        store.syncSocialProfileToDb(updated);
        return toProfileView(updated, "self");
    }

    public SocialProfileView getUserByHandle(String viewerUserId, String rawHandleOrId) {
        String targetUserId = resolveUserIdByHandleOrId(rawHandleOrId);
        if (targetUserId == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng.");
        }
        boolean isSelf = hasText(viewerUserId) && viewerUserId.equals(targetUserId);
        if (!isSelf && !settingsService.getSettings().allowPublicProfiles()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "PUBLIC_PROFILE_DISABLED",
                    "Trang hồ sơ công khai hiện đang tạm tắt.");
        }
        if (hasText(viewerUserId) && isBlockedEitherWay(viewerUserId, targetUserId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "USER_BLOCKED",
                    "Không thể xem hồ sơ người dùng này.");
        }
        SocialProfileRecord target = ensureProfile(targetUserId);
        if (!isSelf) {
            if ("private".equalsIgnoreCase(target.profileVisibility())) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "PROFILE_PRIVATE",
                        "Hồ sơ người dùng này đang ở chế độ riêng tư.");
            }
            if ("friends".equalsIgnoreCase(target.profileVisibility())
                    && (!hasText(viewerUserId) || !areFriends(viewerUserId, targetUserId))) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "PROFILE_FRIENDS_ONLY",
                        "Chỉ bạn bè mới có thể xem hồ sơ này.");
            }
        }
        String rel = isSelf
                ? "self"
                : (hasText(viewerUserId) ? resolveRelationshipStatus(viewerUserId, targetUserId) : "guest");
        return toProfileView(target, rel, viewerUserId);
    }

    public List<SocialUserSummary> searchUsers(String viewerUserId, String q) {
        String cleanedQ = q == null ? "" : q.trim().replaceFirst("^@+", "").trim();
        String normQ = foldAsciiLower(cleanedQ);
        Map<String, SocialProfileRecord> profileByUser = new HashMap<>();
        for (SocialProfileRecord sp : store.snapshot().socialProfiles()) {
            profileByUser.put(sp.userId(), sp);
        }

        record RankedUser(int rank, SocialUserSummary summary) {}
        List<RankedUser> matches = new ArrayList<>();
        for (ViewerAccount acc : viewerAuthService.snapshotAccounts()) {
            if (isBlockedEitherWay(viewerUserId, acc.id())) {
                continue;
            }
            SocialProfileRecord sp = profileByUser.get(acc.id());
            if (sp != null && !viewerUserId.equals(acc.id())) {
                if ("private".equalsIgnoreCase(sp.profileVisibility())) {
                    continue;
                }
                if ("friends".equalsIgnoreCase(sp.profileVisibility()) && !areFriends(viewerUserId, acc.id())) {
                    continue;
                }
            }
            String handle = sp != null && hasText(sp.handle()) ? sp.handle() : null;
            int rank = 0;
            if (!normQ.isEmpty()) {
                String email = acc.email() == null ? "" : acc.email();
                int at = email.indexOf('@');
                String emailLocal = at > 0 ? email.substring(0, at) : email;
                String derivedHandle = handle != null ? handle : deriveDefaultHandle(acc, List.of());
                rank = bestSearchRank(
                        normQ,
                        foldAsciiLower(acc.displayName()),
                        handle != null ? foldAsciiLower(handle) : "",
                        foldAsciiLower(emailLocal),
                        foldAsciiLower(derivedHandle)
                );
                if (rank < 0) {
                    continue;
                }
            }
            matches.add(new RankedUser(rank, toUserSummary(acc.id(), handle, acc.displayName(),
                    acc.resolvedAvatarUrl(), sp == null || sp.showOnline())));
        }
        if (!normQ.isEmpty()) {
            matches.sort(Comparator.comparingInt(RankedUser::rank)
                    .thenComparing(r -> foldAsciiLower(r.summary().displayName()))
                    .thenComparing(r -> r.summary().userId()));
        }
        return matches.stream().limit(30).map(RankedUser::summary).toList();
    }

    private static int bestSearchRank(String normQ, String... candidates) {
        int best = Integer.MAX_VALUE;
        for (String c : candidates) {
            if (c == null || c.isEmpty()) continue;
            if (c.equals(normQ)) return 0;
            if (c.startsWith(normQ)) best = Math.min(best, 1);
            else if (c.contains(normQ)) best = Math.min(best, 2);
        }
        return best == Integer.MAX_VALUE ? -1 : best;
    }

    // ------------------------------------------------------------------ Friendships

    public boolean isUserMod(String userId) {
        if (!hasText(userId)) return false;
        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        return adminUsers != null && adminUsers.isUserIdMod(userId);
    }

    public List<SocialUserSummary> listFriends(String userId) {
        Set<String> friendIds = friendsOf(userId);
        List<SocialUserSummary> out = new ArrayList<>();
        for (String fid : friendIds) {
            if (!isBlockedEitherWay(userId, fid)) {
                out.add(toUserSummaryById(fid));
            }
        }
        return List.copyOf(out);
    }

    public FriendRequestsResponse listFriendRequests(String userId) {
        List<FriendRequestView> incoming = new ArrayList<>();
        List<FriendRequestView> outgoing = new ArrayList<>();
        for (FriendshipRecord f : store.snapshot().friendships()) {
            if (!"pending".equalsIgnoreCase(f.status())) continue;
            if (userId.equals(f.addresseeId()) && !isBlockedEitherWay(userId, f.requesterId())) {
                incoming.add(new FriendRequestView(f.id(), f.status(), toUserSummaryById(f.requesterId()), f.createdAt()));
            } else if (userId.equals(f.requesterId()) && !isBlockedEitherWay(userId, f.addresseeId())) {
                outgoing.add(new FriendRequestView(f.id(), f.status(), toUserSummaryById(f.addresseeId()), f.createdAt()));
            }
        }
        return new FriendRequestsResponse(List.copyOf(incoming), List.copyOf(outgoing));
    }

    public List<SocialUserSummary> listFriendSuggestions(String userId) {
        Set<String> excluded = new HashSet<>(friendsOf(userId));
        excluded.add(userId);
        for (FriendshipRecord f : store.snapshot().friendships()) {
            if ("pending".equalsIgnoreCase(f.status())) {
                if (userId.equals(f.requesterId())) excluded.add(f.addresseeId());
                if (userId.equals(f.addresseeId())) excluded.add(f.requesterId());
            }
        }

        Map<String, SocialProfileRecord> profileByUser = new HashMap<>();
        for (SocialProfileRecord sp : store.snapshot().socialProfiles()) {
            profileByUser.put(sp.userId(), sp);
        }

        List<SocialUserSummary> suggestions = new ArrayList<>();
        for (ViewerAccount acc : viewerAuthService.snapshotAccounts()) {
            if (excluded.contains(acc.id()) || isBlockedEitherWay(userId, acc.id())) {
                continue;
            }
            SocialProfileRecord sp = profileByUser.get(acc.id());
            if (sp != null && ("private".equalsIgnoreCase(sp.profileVisibility())
                    || "nobody".equalsIgnoreCase(sp.whoCanFriendRequest()))) {
                continue;
            }
            suggestions.add(toUserSummary(acc.id(), sp != null ? sp.handle() : null,
                    acc.displayName(), acc.resolvedAvatarUrl(), sp == null || sp.showOnline()));
            if (suggestions.size() >= 15) {
                break;
            }
        }
        return List.copyOf(suggestions);
    }

    public FriendshipRecord sendFriendRequest(String requesterId, String rawTargetUserId, String rawTargetHandle) {
        if (!settingsService.getSettings().socialFriendsEnabled()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "FRIENDS_DISABLED",
                    "Tính năng kết bạn hiện đang tạm tắt.");
        }
        if (ensureProfile(requesterId).socialLocked()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "SOCIAL_LOCKED",
                    "Tài khoản mạng xã hội của bạn đang bị tạm khóa.");
        }
        String targetId = hasText(rawTargetUserId)
                ? rawTargetUserId.trim()
                : resolveUserIdByHandleOrId(rawTargetHandle);
        if (!hasText(targetId) || findViewerAccount(targetId) == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng nhận lời mời kết bạn.");
        }
        if (requesterId.equals(targetId)) {
            throw new IllegalArgumentException("Không thể tự gửi lời mời kết bạn cho chính mình.");
        }
        if (isBlockedEitherWay(requesterId, targetId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "USER_BLOCKED",
                    "Không thể gửi lời mời kết bạn do có chặn giữa hai tài khoản.");
        }

        SocialProfileRecord targetProfile = ensureProfile(targetId);
        if ("nobody".equalsIgnoreCase(targetProfile.whoCanFriendRequest())) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "FRIEND_REQUEST_DISABLED",
                    "Người dùng này đã tắt nhận lời mời kết bạn.");
        }
        if ("friends_of_friends".equalsIgnoreCase(targetProfile.whoCanFriendRequest())) {
            Set<String> reqFriends = friendsOf(requesterId);
            Set<String> targetFriends = friendsOf(targetId);
            boolean hasMutual = reqFriends.stream().anyMatch(targetFriends::contains);
            if (!hasMutual) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "FRIEND_REQUEST_RESTRICTED",
                        "Người dùng này chỉ nhận lời mời kết bạn từ bạn của bạn bè.");
            }
        }

        String now = nowIso();
        SocialUserSummary reqSummary = toUserSummaryById(requesterId);

        record RequestOutcome(FriendshipRecord record, boolean autoAccepted, boolean newlyCreated) {}

        RequestOutcome outcome = store.write(m -> {
            for (int i = 0; i < m.friendships.size(); i++) {
                FriendshipRecord f = m.friendships.get(i);
                boolean samePair = (requesterId.equals(f.requesterId()) && targetId.equals(f.addresseeId()))
                        || (targetId.equals(f.requesterId()) && requesterId.equals(f.addresseeId()));
                if (!samePair) continue;

                if ("accepted".equalsIgnoreCase(f.status())) {
                    throw new AdultStatusException(HttpStatus.CONFLICT, "ALREADY_FRIENDS",
                            "Hai người đã là bạn bè.");
                }
                if ("pending".equalsIgnoreCase(f.status())) {
                    if (targetId.equals(f.requesterId())) {
                        FriendshipRecord accepted = f.withStatus("accepted", now);
                        m.friendships.set(i, accepted);
                        return new RequestOutcome(accepted, true, false);
                    }
                    return new RequestOutcome(f, false, false);
                }
                // declined truoc do -> tao lai loi moi moi
                m.friendships.remove(i);
                break;
            }
            long id = m.nextFriendshipId++;
            FriendshipRecord created = new FriendshipRecord(id, requesterId, targetId, "pending", now, now);
            m.friendships.add(created);
            return new RequestOutcome(created, false, true);
        });

        store.syncFriendshipToDb(outcome.record());
        if (outcome.autoAccepted()) {
            pushNotification(targetId, "friend_accepted", "Đã trở thành bạn bè",
                    reqSummary.displayName() + " đã chấp nhận lời mời kết bạn.", "/ban-be");
        } else if (outcome.newlyCreated()) {
            pushNotification(targetId, "friend_request", "Lời mời kết bạn mới",
                    reqSummary.displayName() + " muốn kết bạn với bạn.", "/ban-be");
        }
        return outcome.record();
    }

    public FriendshipRecord respondFriendRequest(long requestId, String actorUserId, String action) {
        if (!settingsService.getSettings().socialFriendsEnabled()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "FRIENDS_DISABLED",
                    "Tính năng kết bạn hiện đang tạm tắt.");
        }
        if (ensureProfile(actorUserId).socialLocked()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "SOCIAL_LOCKED",
                    "Tài khoản mạng xã hội của bạn đang bị tạm khóa.");
        }
        String now = nowIso();
        String normAction = action == null ? "" : action.trim().toLowerCase(Locale.ROOT);

        FriendshipRecord updated = store.write(m -> {
            for (int i = 0; i < m.friendships.size(); i++) {
                FriendshipRecord f = m.friendships.get(i);
                if (f.id() != requestId) continue;

                if ("cancel".equals(normAction)) {
                    if (!actorUserId.equals(f.requesterId())) {
                        throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                                "Chỉ người gửi mới được hủy lời mời kết bạn.");
                    }
                    if (!"pending".equalsIgnoreCase(f.status())) {
                        throw new IllegalArgumentException("Lời mời không còn ở trạng thái chờ.");
                    }
                    m.friendships.remove(i);
                    return f.withStatus("cancelled", now);
                }

                if (!actorUserId.equals(f.addresseeId())) {
                    throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                            "Bạn không có quyền phản hồi lời mời kết bạn này.");
                }
                if (!"pending".equalsIgnoreCase(f.status())) {
                    throw new IllegalArgumentException("Lời mời kết bạn đã được xử lý.");
                }
                if ("accept".equals(normAction)) {
                    if (isBlockedEitherWayInList(m.blocks, f.requesterId(), f.addresseeId())) {
                        throw new AdultStatusException(HttpStatus.FORBIDDEN, "USER_BLOCKED",
                                "Không thể kết bạn do có chặn giữa hai tài khoản.");
                    }
                    FriendshipRecord next = f.withStatus("accepted", now);
                    m.friendships.set(i, next);
                    return next;
                }
                if ("decline".equals(normAction)) {
                    FriendshipRecord next = f.withStatus("declined", now);
                    m.friendships.set(i, next);
                    return next;
                }
                throw new IllegalArgumentException("Hành động không hợp lệ.");
            }
            throw new ResourceNotFoundException("REQUEST_NOT_FOUND", "Không tìm thấy lời mời kết bạn.");
        });

        if ("cancelled".equals(updated.status())) {
            store.deleteFriendshipFromDb(updated.requesterId(), updated.addresseeId());
        } else {
            store.syncFriendshipToDb(updated);
            if ("accepted".equals(updated.status())) {
                SocialUserSummary acceptor = toUserSummaryById(actorUserId);
                pushNotification(updated.requesterId(), "friend_accepted", "Lời mời kết bạn được chấp nhận",
                        acceptor.displayName() + " đã đồng ý kết bạn.", "/ban-be");
            }
        }
        return updated;
    }

    public void removeFriend(String userId, String peerUserId) {
        boolean removed = store.write(m -> m.friendships.removeIf(f ->
                (userId.equals(f.requesterId()) && peerUserId.equals(f.addresseeId()))
                        || (peerUserId.equals(f.requesterId()) && userId.equals(f.addresseeId()))));
        if (!removed) {
            throw new ResourceNotFoundException("FRIENDSHIP_NOT_FOUND", "Không tìm thấy quan hệ bạn bè.");
        }
        store.deleteFriendshipFromDb(userId, peerUserId);
    }

    // ------------------------------------------------------------------ Blocks

    public List<BlockedUserView> listBlocks(String userId) {
        return store.snapshot().blocks().stream()
                .filter(b -> userId.equals(b.blockerId()))
                .map(b -> {
                    SocialUserSummary sum = toUserSummaryById(b.blockedId());
                    return new BlockedUserView(b.blockedId(), sum.handle(), sum.displayName(), b.createdAt());
                })
                .toList();
    }

    public UserBlockRecord blockUser(String blockerId, String targetUserId) {
        if (!hasText(targetUserId) || findViewerAccount(targetUserId) == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng cần chặn.");
        }
        String target = targetUserId.trim();
        if (blockerId.equals(target)) {
            throw new IllegalArgumentException("Không thể tự chặn chính mình.");
        }
        String now = nowIso();

        UserBlockRecord record = store.write(m -> {
            m.friendships.removeIf(f ->
                    (blockerId.equals(f.requesterId()) && target.equals(f.addresseeId()))
                            || (target.equals(f.requesterId()) && blockerId.equals(f.addresseeId())));
            for (UserBlockRecord b : m.blocks) {
                if (blockerId.equals(b.blockerId()) && target.equals(b.blockedId())) {
                    return b;
                }
            }
            UserBlockRecord created = new UserBlockRecord(blockerId, target, now);
            m.blocks.add(created);
            return created;
        });

        store.syncBlockToDb(blockerId, target, true);
        store.deleteFriendshipFromDb(blockerId, target);
        return record;
    }

    public void unblockUser(String blockerId, String targetUserId) {
        boolean removed = store.write(m ->
                m.blocks.removeIf(b -> blockerId.equals(b.blockerId()) && targetUserId.equals(b.blockedId())));
        if (removed) {
            store.syncBlockToDb(blockerId, targetUserId, false);
        }
    }

    public boolean isBlockedEitherWay(String userA, String userB) {
        return isBlockedEitherWayInList(store.snapshot().blocks(), userA, userB);
    }

    public boolean areFriends(String userA, String userB) {
        if (!hasText(userA) || !hasText(userB) || userA.equals(userB)) return false;
        return store.snapshot().friendships().stream().anyMatch(f ->
                "accepted".equalsIgnoreCase(f.status())
                        && ((userA.equals(f.requesterId()) && userB.equals(f.addresseeId()))
                        || (userB.equals(f.requesterId()) && userA.equals(f.addresseeId()))));
    }

    public boolean canInviteToRoom(String inviterId, String targetUserId) {
        if (isBlockedEitherWay(inviterId, targetUserId)) {
            return false;
        }
        SocialProfileRecord sp = ensureProfile(targetUserId);
        if ("nobody".equalsIgnoreCase(sp.whoCanInviteRoom())) {
            return false;
        }
        if ("friends".equalsIgnoreCase(sp.whoCanInviteRoom())) {
            return areFriends(inviterId, targetUserId);
        }
        return true;
    }

    // ------------------------------------------------------------------ Direct Messages

    public void touchUserActivity(String userId) {
        if (!hasText(userId)) return;
        long nowMs = System.currentTimeMillis();
        if (lastSeenByUser.size() > MAX_TRACKED_USERS) {
            long staleCutoff = nowMs - (ONLINE_WINDOW_MS * 5);
            lastSeenByUser.entrySet().removeIf(e -> e.getValue() < staleCutoff);
            if (lastSeenByUser.size() > MAX_TRACKED_USERS) {
                // shortcut: cat bot key cu nhat khi vuot tran MAX_TRACKED_USERS, nang cap len Caffeine neu scale lon hon
                var oldestKey = lastSeenByUser.entrySet().stream()
                        .min(Map.Entry.comparingByValue())
                        .map(Map.Entry::getKey)
                        .orElse(null);
                if (oldestKey != null) {
                    lastSeenByUser.remove(oldestKey);
                }
            }
        }
        lastSeenByUser.put(userId, nowMs);
    }

    public List<DmConversationSummary> listDmConversations(String userId) {
        var snap = store.snapshot();
        List<UserBlockRecord> blocks = snap.blocks();
        Map<String, DirectMessageRecord> latestByPeer = new HashMap<>();
        Map<String, Long> unreadByPeer = new HashMap<>();

        for (DirectMessageRecord dm : snap.directMessages()) {
            String peerId;
            if (userId.equals(dm.senderId())) {
                peerId = dm.recipientId();
            } else if (userId.equals(dm.recipientId())) {
                peerId = dm.senderId();
            } else {
                continue;
            }
            if (!hasText(peerId) || userId.equals(peerId) || isBlockedEitherWayInList(blocks, userId, peerId)) {
                continue;
            }
            DirectMessageRecord prev = latestByPeer.get(peerId);
            if (prev == null || dm.id() > prev.id()) {
                latestByPeer.put(peerId, dm);
            }
            if (userId.equals(dm.recipientId()) && !hasText(dm.readAt()) && !dm.deleted()) {
                unreadByPeer.merge(peerId, 1L, Long::sum);
            }
        }

        List<DmConversationSummary> out = new ArrayList<>(latestByPeer.size());
        for (Map.Entry<String, DirectMessageRecord> entry : latestByPeer.entrySet()) {
            String peerId = entry.getKey();
            DirectMessageRecord lastMsg = entry.getValue();
            long unread = unreadByPeer.getOrDefault(peerId, 0L);
            out.add(new DmConversationSummary(
                    toUserSummaryById(peerId),
                    lastMsg,
                    unread,
                    lastMsg.createdAt()
            ));
        }
        out.sort(Comparator
                .comparingLong((DmConversationSummary c) -> parseIsoEpochMs(c.lastMessageAt()))
                .reversed()
                .thenComparing((DmConversationSummary c) -> c.lastMessage() != null ? c.lastMessage().id() : 0L,
                        Comparator.reverseOrder()));
        return List.copyOf(out);
    }

    public List<DirectMessageRecord> getDmConversation(String userId, String peerUserId) {
        return getDmConversation(userId, peerUserId, null, DEFAULT_DM_LIMIT);
    }

    public List<DirectMessageRecord> getDmConversation(String userId, String peerUserId, Long beforeId, Integer limit) {
        if (!hasText(peerUserId) || findViewerAccount(peerUserId) == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng.");
        }
        if (isBlockedEitherWay(userId, peerUserId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "USER_BLOCKED",
                    "Không thể xem tin nhắn với người dùng đã chặn.");
        }
        int effectiveLimit = (limit == null || limit <= 0) ? DEFAULT_DM_LIMIT : Math.min(limit, MAX_DM_LIMIT);
        boolean markRead = beforeId == null;
        String now = nowIso();
        List<DirectMessageRecord> markedRead = new ArrayList<>();

        List<DirectMessageRecord> thread = store.write(m -> {
            List<DirectMessageRecord> out = new ArrayList<>();
            for (int i = 0; i < m.directMessages.size(); i++) {
                DirectMessageRecord dm = m.directMessages.get(i);
                boolean match = isDmInThread(dm, userId, peerUserId);
                if (!match) continue;
                if (markRead && userId.equals(dm.recipientId()) && dm.readAt() == null) {
                    dm = dm.withReadAt(now);
                    m.directMessages.set(i, dm);
                    markedRead.add(dm);
                }
                if (beforeId == null || dm.id() < beforeId) {
                    out.add(dm);
                }
            }
            out.sort(Comparator.comparingLong(DirectMessageRecord::id));
            int from = Math.max(0, out.size() - effectiveLimit);
            return List.copyOf(out.subList(from, out.size()));
        });

        for (DirectMessageRecord dm : markedRead) {
            store.syncDmToDb(dm);
        }
        if (!markedRead.isEmpty()) {
            pushToUserSse(peerUserId, "dm_read", Map.of(
                    "peerUserId", userId,
                    "readerUserId", userId,
                    "messageIds", markedRead.stream().map(DirectMessageRecord::id).toList(),
                    "readAt", now
            ));
        }
        return thread;
    }

    public DirectMessageRecord sendDm(String senderId, String peerUserId, String rawBody) {
        return sendDm(senderId, peerUserId, rawBody, null);
    }

    public DirectMessageRecord sendDm(String senderId, String peerUserId, String rawBody, Long replyToId) {
        ensureDmMessagingAllowed(senderId, peerUserId);

        String body = cleanText(rawBody, 1000, "");
        if (body.isEmpty()) {
            throw new IllegalArgumentException("Nội dung tin nhắn không được để trống.");
        }
        String filteredBody = filterBannedTermsForMessage(body, store.snapshot().bannedTerms());
        String now = nowIso();

        DirectMessageRecord created = store.write(m -> {
            if (replyToId != null) {
                if (replyToId <= 0) {
                    throw new IllegalArgumentException("Mã tin nhắn trả lời không hợp lệ.");
                }
                boolean found = m.directMessages.stream()
                        .anyMatch(existing -> existing.id() == replyToId && isDmInThread(existing, senderId, peerUserId));
                if (!found) {
                    throw new IllegalArgumentException("Tin nhắn được trả lời không tồn tại trong cuộc trò chuyện này.");
                }
            }
            long id = m.nextDmId++;
            DirectMessageRecord dm = new DirectMessageRecord(
                    id, senderId, peerUserId, filteredBody, null, now, replyToId, Map.of(), null, false);
            m.directMessages.add(dm);
            return dm;
        });

        store.syncDmToDb(created);
        pushToUserSse(peerUserId, "dm", created);
        pushToUserSse(senderId, "dm", created);
        SocialUserSummary senderSum = toUserSummaryById(senderId);
        pushNotification(peerUserId, "dm", "Tin nhắn mới từ " + senderSum.displayName(),
                cleanText(filteredBody, 120, ""), "/ban-be?peer=" + senderId);
        return created;
    }

    public DirectMessageRecord toggleDmReaction(String actorUserId, String peerUserId, long msgId, String rawEmoji) {
        ensureDmMessagingAllowed(actorUserId, peerUserId);
        String emoji = rawEmoji == null ? "" : rawEmoji.trim();
        if (!ALLOWED_DM_REACTIONS.contains(emoji)) {
            throw new IllegalArgumentException("Biểu cảm không được hỗ trợ.");
        }
        if (!allowRateLimited(reactRateLimit, actorUserId + ":" + msgId, REACT_COOLDOWN_MS, System.currentTimeMillis())) {
            throw new AdultStatusException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED",
                    "Bạn thao tác quá nhanh, vui lòng chờ giây lát.");
        }

        DirectMessageRecord updated = store.write(m -> {
            for (int i = 0; i < m.directMessages.size(); i++) {
                DirectMessageRecord dm = m.directMessages.get(i);
                if (dm.id() != msgId || !isDmInThread(dm, actorUserId, peerUserId)) continue;
                if (dm.deleted()) {
                    throw new IllegalArgumentException("Không thể thả cảm xúc vào tin nhắn đã xoá.");
                }
                Map<String, List<String>> nextReactions = new LinkedHashMap<>();
                dm.reactions().forEach((k, v) -> nextReactions.put(k, new ArrayList<>(v)));
                List<String> actors = nextReactions.computeIfAbsent(emoji, k -> new ArrayList<>());
                if (actors.contains(actorUserId)) {
                    actors.remove(actorUserId);
                } else {
                    actors.add(actorUserId);
                }
                if (actors.isEmpty()) {
                    nextReactions.remove(emoji);
                }
                DirectMessageRecord next = dm.withReactions(nextReactions);
                m.directMessages.set(i, next);
                return next;
            }
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn.");
        });

        pushToUserSse(peerUserId, "dm_updated", updated);
        pushToUserSse(actorUserId, "dm_updated", updated);
        return updated;
    }

    public DirectMessageRecord editDmMessage(String actorUserId, String peerUserId, long msgId, String rawBody) {
        ensureDmMessagingAllowed(actorUserId, peerUserId);
        String body = cleanText(rawBody, 1000, "");
        if (body.isEmpty()) {
            throw new IllegalArgumentException("Nội dung tin nhắn không được để trống.");
        }
        String filteredBody = filterBannedTermsForMessage(body, store.snapshot().bannedTerms());
        String now = nowIso();

        DirectMessageRecord updated = store.write(m -> {
            for (int i = 0; i < m.directMessages.size(); i++) {
                DirectMessageRecord dm = m.directMessages.get(i);
                if (dm.id() != msgId || !isDmInThread(dm, actorUserId, peerUserId)) continue;
                if (!actorUserId.equals(dm.senderId())) {
                    throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                            "Chỉ người gửi mới có thể chỉnh sửa tin nhắn.");
                }
                if (dm.deleted()) {
                    throw new IllegalArgumentException("Không thể chỉnh sửa tin nhắn đã xoá.");
                }
                DirectMessageRecord next = dm.withBodyEdited(filteredBody, now);
                m.directMessages.set(i, next);
                return next;
            }
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn.");
        });

        store.syncDmToDb(updated);
        pushToUserSse(peerUserId, "dm_updated", updated);
        pushToUserSse(actorUserId, "dm_updated", updated);
        return updated;
    }

    public DirectMessageRecord deleteDmMessage(String actorUserId, String peerUserId, long msgId) {
        if (!hasText(peerUserId) || findViewerAccount(peerUserId) == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng.");
        }
        if (isBlockedEitherWay(actorUserId, peerUserId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "USER_BLOCKED",
                    "Không thể xoá tin nhắn do có chặn giữa hai tài khoản.");
        }
        String now = nowIso();

        DirectMessageRecord updated = store.write(m -> {
            for (int i = 0; i < m.directMessages.size(); i++) {
                DirectMessageRecord dm = m.directMessages.get(i);
                if (dm.id() != msgId || !isDmInThread(dm, actorUserId, peerUserId)) continue;
                if (!actorUserId.equals(dm.senderId())) {
                    throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                            "Chỉ người gửi mới có thể xoá tin nhắn.");
                }
                if (dm.deleted()) {
                    return dm;
                }
                DirectMessageRecord next = dm.withDeleted(now);
                m.directMessages.set(i, next);
                return next;
            }
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn.");
        });

        store.syncDmToDb(updated);
        pushToUserSse(peerUserId, "dm_updated", updated);
        pushToUserSse(actorUserId, "dm_updated", updated);
        return updated;
    }

    public boolean sendDmTyping(String senderId, String peerUserId) {
        ensureDmMessagingAllowed(senderId, peerUserId);
        long nowMs = System.currentTimeMillis();
        if (!allowRateLimited(typingRateLimit, senderId + "->" + peerUserId, TYPING_COOLDOWN_MS, nowMs)) {
            return false;
        }
        pushToUserSse(peerUserId, "dm_typing", Map.of(
                "senderId", senderId,
                "peerUserId", senderId,
                "ts", nowMs
        ));
        return true;
    }

    private void ensureDmMessagingAllowed(String senderId, String peerUserId) {
        AdultSettings settings = settingsService.getSettings();
        if (!settings.dmEnabled() || !settings.socialDmEnabled()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "DM_DISABLED",
                    "Tính năng nhắn tin riêng hiện đang tạm tắt.");
        }
        if (ensureProfile(senderId).socialLocked()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "SOCIAL_LOCKED",
                    "Tài khoản mạng xã hội của bạn đang bị tạm khóa nhắn tin.");
        }
        if (!hasText(peerUserId) || findViewerAccount(peerUserId) == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người nhận tin nhắn.");
        }
        if (senderId.equals(peerUserId)) {
            throw new IllegalArgumentException("Không thể gửi tin nhắn riêng cho chính mình.");
        }
        if (isBlockedEitherWay(senderId, peerUserId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "USER_BLOCKED",
                    "Không thể gửi tin nhắn do có chặn giữa hai tài khoản.");
        }
    }

    private static boolean isDmInThread(DirectMessageRecord dm, String userA, String userB) {
        return (userA.equals(dm.senderId()) && userB.equals(dm.recipientId()))
                || (userB.equals(dm.senderId()) && userA.equals(dm.recipientId()));
    }

    private static long parseIsoEpochMs(String iso) {
        if (!hasText(iso)) return 0L;
        try {
            return Instant.parse(iso.trim()).toEpochMilli();
        } catch (Exception ignored) {
            return 0L;
        }
    }

    private static boolean allowRateLimited(
            ConcurrentHashMap<String, Long> bucket, String key, long cooldownMs, long nowMs) {
        if (bucket.size() > MAX_RATE_LIMIT_ENTRIES) {
            long cutoff = nowMs - Math.max(cooldownMs * 4, TimeUnit.SECONDS.toMillis(60));
            bucket.entrySet().removeIf(e -> e.getValue() < cutoff);
            if (bucket.size() > MAX_RATE_LIMIT_ENTRIES) {
                bucket.clear();
            }
        }
        AtomicBoolean allowed = new AtomicBoolean(false);
        bucket.compute(key, (k, prev) -> {
            if (prev == null || (nowMs - prev) >= cooldownMs) {
                allowed.set(true);
                return nowMs;
            }
            return prev;
        });
        return allowed.get();
    }

    // ------------------------------------------------------------------ Notifications & SSE

    public NotificationsView listNotifications(String userId) {
        List<SocialNotificationRecord> items = store.snapshot().notifications().stream()
                .filter(n -> userId.equals(n.userId()))
                .sorted(Comparator.comparingLong(SocialNotificationRecord::id).reversed())
                .limit(100)
                .toList();
        long unread = items.stream().filter(n -> !hasText(n.readAt())).count();
        return new NotificationsView(unread, items);
    }

    public NotificationsView markNotificationsRead(String userId, List<Long> ids) {
        Set<Long> targetIds = (ids == null || ids.isEmpty()) ? null : new HashSet<>(ids);
        String now = nowIso();
        List<SocialNotificationRecord> updated = new ArrayList<>();

        store.write(m -> {
            for (int i = 0; i < m.notifications.size(); i++) {
                SocialNotificationRecord n = m.notifications.get(i);
                if (!userId.equals(n.userId()) || hasText(n.readAt())) continue;
                if (targetIds != null && !targetIds.contains(n.id())) continue;
                SocialNotificationRecord next = n.withReadAt(now);
                m.notifications.set(i, next);
                updated.add(next);
            }
            return null;
        });

        for (SocialNotificationRecord n : updated) {
            store.syncNotificationToDb(n);
        }
        return listNotifications(userId);
    }

    public SocialNotificationRecord pushNotification(
            String userId, String kind, String title, String body, String linkUrl) {
        if (!hasText(userId)) return null;
        String now = nowIso();
        SocialNotificationRecord created = store.write(m -> {
            long id = m.nextNotificationId++;
            SocialNotificationRecord n = new SocialNotificationRecord(
                    id, userId, cleanText(kind, 32, "system"),
                    cleanText(title, 160, "Thông báo"),
                    cleanText(body, 500, ""),
                    cleanText(linkUrl, 500, ""),
                    null, now);
            m.notifications.add(n);
            return n;
        });
        store.syncNotificationToDb(created);
        pushToUserSse(userId, "notification", created);
        return created;
    }

    public SseEmitter subscribeEvents(String userId) {
        touchUserActivity(userId);
        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        List<SseEmitter> evicted = new ArrayList<>();
        userEmitters.compute(userId, (k, existing) -> {
            CopyOnWriteArrayList<SseEmitter> list = existing != null ? existing : new CopyOnWriteArrayList<>();
            while (list.size() >= MAX_EMITTERS_PER_USER) {
                evicted.add(list.remove(0));
            }
            list.add(emitter);
            return list;
        });
        evicted.forEach(SocialService::completeQuietly);

        AtomicBoolean cleaned = new AtomicBoolean(false);
        Runnable cleanup = () -> {
            if (cleaned.compareAndSet(false, true)) {
                removeUserEmitter(userId, emitter);
            }
        };
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            completeQuietly(emitter);
            cleanup.run();
        });
        emitter.onError(ex -> cleanup.run());

        try {
            NotificationsView notifs = listNotifications(userId);
            emitter.send(SseEmitter.event()
                    .name("snapshot")
                    .data(Map.of(
                            "unreadCount", notifs.unreadCount(),
                            "serverNowMs", System.currentTimeMillis()
                    ), MediaType.APPLICATION_JSON));
        } catch (IOException | IllegalStateException ex) {
            cleanup.run();
            emitter.completeWithError(ex);
        }
        return emitter;
    }

    // ------------------------------------------------------------------ Helpers

    public String filterBannedTermsForMessage(String body, List<BannedTermRecord> terms) {
        List<BannedTermRecord> hits = matchBannedTerms(body, terms);
        if (hits.isEmpty()) {
            return body;
        }
        if (hits.stream().anyMatch(t -> "block".equalsIgnoreCase(t.severity()))) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "BANNED_TERM",
                    "Nội dung tin nhắn chứa từ khóa bị cấm.");
        }
        String masked = body;
        for (BannedTermRecord t : hits) {
            if (hasText(t.term())) {
                masked = masked.replaceAll("(?iu)" + Pattern.quote(t.term().trim()), "***");
            }
        }
        return masked;
    }

    public SocialUserSummary toUserSummaryById(String userId) {
        ViewerAccount acc = findViewerAccount(userId);
        SocialProfileRecord sp = findProfileByUserId(userId);
        String handle = sp != null && hasText(sp.handle()) ? sp.handle() : null;
        String displayName = acc != null ? acc.displayName() : (handle != null ? "@" + handle : "Thành viên");
        String avatarUrl = acc != null ? acc.resolvedAvatarUrl() : "";
        boolean showOnline = sp == null || sp.showOnline();
        return toUserSummary(userId, handle, displayName, avatarUrl, showOnline);
    }

    public String resolveUserIdByHandleOrId(String rawHandleOrId) {
        if (!hasText(rawHandleOrId)) return null;
        String needle = rawHandleOrId.trim();
        String withoutAt = needle.startsWith("@") ? needle.substring(1) : needle;
        String low = withoutAt.toLowerCase(Locale.ROOT);

        for (SocialProfileRecord sp : store.snapshot().socialProfiles()) {
            if (low.equalsIgnoreCase(sp.handle()) || needle.equals(sp.userId())) {
                return sp.userId();
            }
        }
        ViewerAccount acc = findViewerAccount(needle);
        return acc != null ? acc.id() : null;
    }

    private SocialUserSummary toUserSummary(
            String userId, String handle, String displayName, String avatarUrl, boolean showOnline) {
        String rankTier = null;
        String rankColor = null;
        AdultLeaderboardService lb = leaderboardProvider != null ? leaderboardProvider.getIfAvailable() : null;
        if (lb != null) {
            ContributorRankBadge badge = lb.rankBadgeForUser(userId);
            if (badge != null) {
                rankTier = badge.tier();
                rankColor = badge.color();
            }
        }
        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        ViewerProfileExtras extras = adminUsers != null ? adminUsers.resolveProfileExtras(userId) : null;
        boolean vipActive = extras != null && extras.vipActive();
        String communityRole = extras != null && hasText(extras.communityRole()) ? extras.communityRole() : "";
        return new SocialUserSummary(
                userId, handle, displayName, avatarUrl, rankTier, rankColor,
                isUserOnline(userId, showOnline), resolveLastSeenIso(userId, showOnline),
                vipActive, communityRole);
    }

    private boolean isUserOnline(String userId, boolean showOnline) {
        if (!showOnline || !hasText(userId)) return false;
        Long ts = lastSeenByUser.get(userId);
        return ts != null && (System.currentTimeMillis() - ts) <= ONLINE_WINDOW_MS;
    }

    private String resolveLastSeenIso(String userId, boolean showOnline) {
        if (!showOnline || !hasText(userId)) return null;
        Long ts = lastSeenByUser.get(userId);
        return ts != null ? Instant.ofEpochMilli(ts).toString() : null;
    }

    private SocialProfileView toProfileView(SocialProfileRecord sp, String friendshipStatus) {
        return toProfileView(sp, friendshipStatus, "self".equals(friendshipStatus) ? sp.userId() : null);
    }

    private SocialProfileView toProfileView(SocialProfileRecord sp, String friendshipStatus, String viewerUserId) {
        ViewerAccount acc = findViewerAccount(sp.userId());
        String displayName = acc != null ? acc.displayName() : "@" + sp.handle();
        String avatarUrl = acc != null ? acc.resolvedAvatarUrl() : "";
        String rankTier = null;
        String rankColor = null;
        AdultLeaderboardService lb = leaderboardProvider != null ? leaderboardProvider.getIfAvailable() : null;
        if (lb != null) {
            ContributorRankBadge badge = lb.rankBadgeForUser(sp.userId());
            if (badge != null) {
                rankTier = badge.tier();
                rankColor = badge.color();
            }
        }
        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        ViewerProfileExtras extras = adminUsers != null ? adminUsers.resolveProfileExtras(sp.userId()) : null;
        boolean vipActive = extras != null && extras.vipActive();
        String communityRole = extras != null && hasText(extras.communityRole()) ? extras.communityRole() : "";
        boolean gifAllowed = extras != null && extras.gifAllowed();
        String rawBgUrl = extras != null && hasText(extras.vipBgUrl()) ? extras.vipBgUrl() : "";

        boolean isSelf = "self".equals(friendshipStatus)
                || (hasText(viewerUserId) && viewerUserId.equals(sp.userId()));
        AdultSettings settings = settingsService.getSettings();
        boolean eligibleForBg = vipActive || "mod".equals(communityRole) || gifAllowed;
        boolean allowBg = settings.allowPublicBackgrounds() && (isSelf || !sp.hideBackgroundPublic());
        String bannerUrl = (eligibleForBg && allowBg && hasText(rawBgUrl)) ? rawBgUrl : "";

        String nameTier = hasText(rankTier) ? rankTier : "normal";
        CropBox avatarCrop = sp.avatarCrop() != null
                ? sp.avatarCrop()
                : (acc != null ? acc.resolvedAvatarCrop() : CropBox.defaults());
        CropBox bgCrop = sp.bgCrop() != null
                ? sp.bgCrop()
                : (acc != null ? acc.resolvedBgCrop() : CropBox.defaults());
        String bio = hasText(sp.bio()) ? sp.bio() : (acc != null ? acc.resolvedBio() : "");
        String country = hasText(sp.country()) ? sp.country() : (acc != null ? acc.resolvedCountry() : "");
        String city = hasText(sp.city()) ? sp.city() : (acc != null ? acc.resolvedCity() : "");
        String gender = hasText(sp.gender()) ? sp.gender() : (acc != null ? acc.resolvedGender() : "");
        String relStatus = hasText(sp.relationshipStatus())
                ? sp.relationshipStatus() : (acc != null ? acc.resolvedRelationshipStatus() : "");
        String orientation = hasText(sp.sexualOrientation())
                ? sp.sexualOrientation() : (acc != null ? acc.resolvedSexualOrientation() : "");
        String dob = isSelf && acc != null ? acc.dob() : null;
        boolean adultVerified = acc != null
                && SelfDeclaredAgeVerificationProvider.parseAdultDob(acc.dob()) != null;

        AdultDiscoveryService discovery = discoveryProvider != null ? discoveryProvider.getIfAvailable() : null;
        long subscriberCount = discovery != null ? discovery.countSubscribers(sp.userId()) : 0L;
        boolean subscribed = !isSelf && hasText(viewerUserId)
                && discovery != null && discovery.isSubscribed(viewerUserId, sp.userId());

        return new SocialProfileView(
                sp.userId(), sp.handle(), displayName, avatarUrl, bio,
                sp.profileVisibility(), sp.whoCanFriendRequest(), sp.whoCanInviteRoom(),
                sp.showOnline(), rankTier, rankColor, friendshipStatus,
                bannerUrl, nameTier, vipActive, communityRole, gifAllowed,
                avatarCrop, bgCrop, country, city, gender, relStatus, orientation,
                dob, adultVerified, subscriberCount, subscribed,
                sp.hideBackgroundPublic(), sp.socialLocked(),
                isUserOnline(sp.userId(), sp.showOnline()),
                resolveLastSeenIso(sp.userId(), sp.showOnline())
        );
    }

    private String resolveRelationshipStatus(String viewerId, String targetId) {
        for (FriendshipRecord f : store.snapshot().friendships()) {
            if (viewerId.equals(f.requesterId()) && targetId.equals(f.addresseeId())) {
                return "accepted".equalsIgnoreCase(f.status()) ? "friends"
                        : ("pending".equalsIgnoreCase(f.status()) ? "pending_sent" : "none");
            }
            if (targetId.equals(f.requesterId()) && viewerId.equals(f.addresseeId())) {
                return "accepted".equalsIgnoreCase(f.status()) ? "friends"
                        : ("pending".equalsIgnoreCase(f.status()) ? "pending_received" : "none");
            }
        }
        return "none";
    }

    private Set<String> friendsOf(String userId) {
        Set<String> ids = new HashSet<>();
        for (FriendshipRecord f : store.snapshot().friendships()) {
            if (!"accepted".equalsIgnoreCase(f.status())) continue;
            if (userId.equals(f.requesterId())) ids.add(f.addresseeId());
            else if (userId.equals(f.addresseeId())) ids.add(f.requesterId());
        }
        return ids;
    }

    private SocialProfileRecord findProfileByUserId(String userId) {
        if (!hasText(userId)) return null;
        return store.snapshot().socialProfiles().stream()
                .filter(p -> userId.equals(p.userId()))
                .findFirst()
                .orElse(null);
    }

    private ViewerAccount findViewerAccount(String userId) {
        if (!hasText(userId)) return null;
        return viewerAuthService.snapshotAccounts().stream()
                .filter(a -> userId.equals(a.id()))
                .findFirst()
                .orElse(null);
    }

    private static String deriveDefaultHandle(ViewerAccount acc, List<SocialProfileRecord> existing) {
        String email = acc.email() == null ? "" : acc.email();
        int at = email.indexOf('@');
        String baseRaw = at > 0 ? email.substring(0, at) : acc.displayName();
        String base = AdultDomainModels.slugify(baseRaw, "member").replace('-', '_');
        if (base.length() < 3) base = "user_" + base;
        if (base.length() > 24) base = base.substring(0, 24);
        if (Set.of("admin", "system", "me", "search", "root", "support", "mod").contains(base)) {
            base = "u_" + base;
        }
        String candidate = base;
        int suffix = 1;
        while (handleExists(existing, candidate)) {
            candidate = base + "_" + suffix++;
        }
        return candidate;
    }

    private static boolean handleExists(List<SocialProfileRecord> profiles, String handle) {
        for (SocialProfileRecord sp : profiles) {
            if (handle.equalsIgnoreCase(sp.handle())) return true;
        }
        return false;
    }

    private static boolean isBlockedEitherWayInList(List<UserBlockRecord> blocks, String a, String b) {
        if (blocks == null || !hasText(a) || !hasText(b)) return false;
        return blocks.stream().anyMatch(bl ->
                (a.equals(bl.blockerId()) && b.equals(bl.blockedId()))
                        || (b.equals(bl.blockerId()) && a.equals(bl.blockedId())));
    }

    private static String requireChoice(String val, Set<String> allowed, String errMsg) {
        if (!allowed.contains(val)) {
            throw new IllegalArgumentException(errMsg);
        }
        return val;
    }

    private void removeUserEmitter(String userId, SseEmitter emitter) {
        userEmitters.computeIfPresent(userId, (k, list) -> {
            list.remove(emitter);
            return list.isEmpty() ? null : list;
        });
    }

    private void pushToUserSse(String userId, String eventName, Object data) {
        CopyOnWriteArrayList<SseEmitter> list = userEmitters.get(userId);
        if (list == null || list.isEmpty()) return;
        for (SseEmitter emitter : list) {
            try {
                emitter.send(SseEmitter.event().name(eventName).data(data, MediaType.APPLICATION_JSON));
            } catch (IOException | IllegalStateException ex) {
                removeUserEmitter(userId, emitter);
                completeQuietly(emitter);
            }
        }
    }

    private void sendPingSafe() {
        userEmitters.forEach((uid, list) -> {
            boolean alive = false;
            for (SseEmitter emitter : list) {
                try {
                    emitter.send(SseEmitter.event().name("ping")
                            .data(Map.of("ts", System.currentTimeMillis()), MediaType.APPLICATION_JSON));
                    alive = true;
                } catch (IOException | IllegalStateException ex) {
                    removeUserEmitter(uid, emitter);
                    completeQuietly(emitter);
                }
            }
            if (alive) {
                touchUserActivity(uid);
            }
        });
    }

    private static void completeQuietly(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (Exception ignored) {}
    }
}
