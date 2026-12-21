package com.rapphim.warehouse.adult.leaderboard;

import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService;
import com.rapphim.warehouse.adult.model.AdultDomainModels;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultPayoutRequestRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ContributorLedgerRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.CropBox;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.BankChannel;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.CryptoChannel;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.AdminUsersService.ViewerProfileExtras;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;

/**
 * Bang xep hang nguoi dong gop /phim18 (Top 1 Do #ef4444, Top 2 Xanh duong #3b82f6, Top 3 Xanh la #22c55e),
 * kenh nguoi dong gop va so cai diem thuong/phat (ContributorLedger) kem bo nho dem 30 giay.
 */
@Service
public class AdultLeaderboardService {

    private static final Logger log = LoggerFactory.getLogger(AdultLeaderboardService.class);
    private static final String REDIS_LEADERBOARD_KEY = "adult:leaderboard:v1";
    private static final long CACHE_TTL_MS = 30_000L;

    public static final String COLOR_TOP1 = "#ef4444";
    public static final String COLOR_TOP2 = "#3b82f6";
    public static final String COLOR_TOP3 = "#22c55e";
    public static final Set<String> ALLOWED_WALLETS = Set.of(
            "MoMo", "ZaloPay", "VNPay", "Viettel Money", "ShopeePay");
    public static final List<String> SUPPORTED_WALLET_LIST = List.of(
            "MoMo", "ZaloPay", "VNPay", "Viettel Money", "ShopeePay");
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter PERIOD_FMT = DateTimeFormatter.ofPattern("yyyy-MM");

    private final AdultWarehouseStore store;
    private final AdultSettingsService settingsService;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<StringRedisTemplate> redisProvider;
    private final ObjectMapper mapper;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdultDiscoveryService> discoveryProvider;
    private final Object cacheLock = new Object();

    private volatile CachedLeaderboard memoryCache;

    public AdultLeaderboardService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            @Qualifier("adultStringRedisTemplate") ObjectProvider<StringRedisTemplate> redisProvider,
            ObjectMapper mapper
    ) {
        this(store, settingsService, viewerAuthProvider, redisProvider, mapper, null, null);
    }

    @Autowired
    public AdultLeaderboardService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            @Qualifier("adultStringRedisTemplate") ObjectProvider<StringRedisTemplate> redisProvider,
            ObjectMapper mapper,
            @Lazy ObjectProvider<AdminUsersService> adminUsersProvider,
            @Lazy ObjectProvider<AdultDiscoveryService> discoveryProvider
    ) {
        this.store = store;
        this.settingsService = settingsService;
        this.viewerAuthProvider = viewerAuthProvider;
        this.redisProvider = redisProvider;
        this.mapper = mapper != null ? mapper : new ObjectMapper();
        this.adminUsersProvider = adminUsersProvider;
        this.discoveryProvider = discoveryProvider;
    }

    public record ContributorRankBadge(int rank, String tier, String color, long score) {}

    public record LeaderboardEntryView(
            int rank,
            String tier,
            String color,
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            int uploadsApproved,
            long totalViews,
            long totalLikes,
            int penalties,
            long ledgerDelta,
            long score,
            boolean vipActive,
            String communityRole
    ) {
        public LeaderboardEntryView(
                int rank,
                String tier,
                String color,
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                int uploadsApproved,
                long totalViews,
                long totalLikes,
                int penalties,
                long ledgerDelta,
                long score
        ) {
            this(rank, tier, color, userId, handle, displayName, avatarUrl,
                    uploadsApproved, totalViews, totalLikes, penalties, ledgerDelta, score, false, "");
        }
    }

    public record ChannelVideoView(
            long id,
            String slug,
            String type,
            String title,
            String categorySlug,
            int durationSec,
            String orientation,
            String posterUrl,
            long viewCount,
            long likeCount,
            String publishedAt
    ) {}

    public record ContributorChannelView(
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            String bio,
            int rank,
            String tier,
            String color,
            long score,
            int uploadsApproved,
            long totalViews,
            long totalLikes,
            List<ChannelVideoView> videos,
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
            long subscriberCount,
            boolean isSubscribed
    ) {
        public ContributorChannelView(
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                String bio,
                int rank,
                String tier,
                String color,
                long score,
                int uploadsApproved,
                long totalViews,
                long totalLikes,
                List<ChannelVideoView> videos
        ) {
            this(userId, handle, displayName, avatarUrl, bio, rank, tier, color, score,
                    uploadsApproved, totalViews, totalLikes, videos,
                    "", hasText(tier) ? tier : "normal", false, "", false,
                    CropBox.defaults(), CropBox.defaults(), "", "", "", 0L, false);
        }
    }

    public record EarningsView(
            String userId,
            int rank,
            String tier,
            String color,
            long score,
            int uploadsApproved,
            long totalViews,
            long totalLikes,
            int penalties,
            long ledgerBalance,
            List<ContributorLedgerRecord> entries,
            long availableVnd,
            long pendingVnd,
            long paidVnd,
            long totalEarnedVnd,
            long minPayoutVnd,
            long rpmVnd,
            boolean payoutEligible,
            List<String> supportedWallets,
            List<AdultPayoutRequestRecord> payoutEntries,
            List<String> enabledEwallets,
            List<BankChannel> banks,
            List<CryptoChannel> cryptoChannels,
            long cryptoVndRate,
            boolean payoutEnabled,
            String payoutNotice
    ) {
        public EarningsView {
            payoutNotice = payoutNotice == null ? "" : payoutNotice;
        }

        public EarningsView(
                String userId, int rank, String tier, String color, long score,
                int uploadsApproved, long totalViews, long totalLikes, int penalties,
                long ledgerBalance, List<ContributorLedgerRecord> entries
        ) {
            this(userId, rank, tier, color, score, uploadsApproved, totalViews, totalLikes, penalties,
                    ledgerBalance, entries, 0L, 0L, 0L, 0L, 50000L, 5000L, false,
                    SUPPORTED_WALLET_LIST, List.of(), SUPPORTED_WALLET_LIST,
                    AdultSettingsService.DEFAULT_BANKS, AdultSettingsService.DEFAULT_CRYPTO_CHANNELS,
                    AdultSettingsService.DEFAULT_CRYPTO_VND_RATE, true, "");
        }

        public EarningsView(
                String userId,
                int rank,
                String tier,
                String color,
                long score,
                int uploadsApproved,
                long totalViews,
                long totalLikes,
                int penalties,
                long ledgerBalance,
                List<ContributorLedgerRecord> entries,
                long availableVnd,
                long pendingVnd,
                long paidVnd,
                long totalEarnedVnd,
                long minPayoutVnd,
                long rpmVnd,
                boolean payoutEligible,
                List<String> supportedWallets,
                List<AdultPayoutRequestRecord> payoutEntries
        ) {
            this(userId, rank, tier, color, score, uploadsApproved, totalViews, totalLikes, penalties,
                    ledgerBalance, entries, availableVnd, pendingVnd, paidVnd, totalEarnedVnd,
                    minPayoutVnd, rpmVnd, payoutEligible, supportedWallets, payoutEntries,
                    supportedWallets != null ? supportedWallets : SUPPORTED_WALLET_LIST,
                    AdultSettingsService.DEFAULT_BANKS, AdultSettingsService.DEFAULT_CRYPTO_CHANNELS,
                    AdultSettingsService.DEFAULT_CRYPTO_VND_RATE, true, "");
        }

        public EarningsView(
                String userId,
                int rank,
                String tier,
                String color,
                long score,
                int uploadsApproved,
                long totalViews,
                long totalLikes,
                int penalties,
                long ledgerBalance,
                List<ContributorLedgerRecord> entries,
                long availableVnd,
                long pendingVnd,
                long paidVnd,
                long totalEarnedVnd,
                long minPayoutVnd,
                long rpmVnd,
                boolean payoutEligible,
                List<String> supportedWallets,
                List<AdultPayoutRequestRecord> payoutEntries,
                List<String> enabledEwallets,
                List<BankChannel> banks,
                List<CryptoChannel> cryptoChannels,
                long cryptoVndRate
        ) {
            this(userId, rank, tier, color, score, uploadsApproved, totalViews, totalLikes, penalties,
                    ledgerBalance, entries, availableVnd, pendingVnd, paidVnd, totalEarnedVnd,
                    minPayoutVnd, rpmVnd, payoutEligible, supportedWallets, payoutEntries,
                    enabledEwallets, banks, cryptoChannels, cryptoVndRate, true, "");
        }
    }

    public record PayoutCreateInput(
            long amountVnd,
            String walletProvider,
            String accountNumber,
            String accountHolder,
            String note,
            String payoutMethod,
            String providerCode,
            String network,
            String coinSymbol,
            String memoTag
    ) {
        public PayoutCreateInput(
                long amountVnd,
                String walletProvider,
                String accountNumber,
                String accountHolder,
                String note
        ) {
            this(amountVnd, walletProvider, accountNumber, accountHolder, note,
                    "EWALLET", null, null, null, null);
        }
    }

    public record PayoutLedgerSummaryView(
            long totalPendingVnd,
            long totalApprovedVnd,
            long totalPaidVnd,
            long pendingCount
    ) {}

    public record AdminPayoutLedgerItemView(
            long id,
            String userId,
            String uploaderName,
            String uploaderHandle,
            String period,
            long views,
            long amountVnd,
            String walletProvider,
            String accountNumber,
            String accountHolder,
            String status,
            String note,
            String adminNote,
            String processedBy,
            String createdAt,
            String updatedAt,
            String payoutMethod,
            String network,
            String coinSymbol,
            String memoTag,
            double cryptoVndRate,
            double estimatedCrypto,
            String txHash
    ) {
        public AdminPayoutLedgerItemView(
                long id,
                String userId,
                String uploaderName,
                String uploaderHandle,
                String period,
                long views,
                long amountVnd,
                String walletProvider,
                String accountNumber,
                String accountHolder,
                String status,
                String note,
                String adminNote,
                String processedBy,
                String createdAt,
                String updatedAt
        ) {
            this(id, userId, uploaderName, uploaderHandle, period, views, amountVnd,
                    walletProvider, accountNumber, accountHolder, status, note, adminNote,
                    processedBy, createdAt, updatedAt, "EWALLET", "", "", "", 0.0, 0.0, "");
        }
    }

    public record AdminPayoutEditInput(
            Long amountVnd,
            String walletProvider,
            String accountNumber,
            String accountHolder,
            String network,
            String coinSymbol,
            String memoTag,
            String txHash,
            String status,
            String note
    ) {}

    public record LedgerCreateInput(
            String userId,
            String reasonCode,
            int deltaPoints,
            Long refVideoId,
            String note
    ) {}

    private record CachedLeaderboard(List<LeaderboardEntryView> entries, long expiresAtMs) {}

    private record CachedLeaderboardPayload(List<LeaderboardEntryView> entries) {}

    public List<LeaderboardEntryView> getLeaderboard() {
        if (!settingsService.getSettings().leaderboardEnabled()) {
            throw new AdultStatusException(HttpStatus.NOT_FOUND, "LEADERBOARD_DISABLED",
                    "Bảng xếp hạng người đóng góp hiện đang tạm tắt.");
        }
        return computeOrLoadLeaderboard();
    }

    public ContributorRankBadge rankBadgeForUser(String userId) {
        if (!hasText(userId)) {
            return null;
        }
        for (LeaderboardEntryView entry : computeOrLoadLeaderboard()) {
            if (userId.equals(entry.userId())) {
                return new ContributorRankBadge(entry.rank(), entry.tier(), entry.color(), entry.score());
            }
        }
        return null;
    }

    public ContributorChannelView getChannel(String handleOrUserId, String viewerUserId) {
        if (!hasText(handleOrUserId)) {
            throw new ResourceNotFoundException("CHANNEL_NOT_FOUND", "Không tìm thấy kênh người đóng góp.");
        }
        String needle = handleOrUserId.trim();
        if (needle.startsWith("@")) {
            needle = needle.substring(1);
        }
        String rawNeedle = needle;
        String lowNeedle = needle.toLowerCase(Locale.ROOT);

        var snap = store.snapshot();
        SocialProfileRecord matchedProfile = snap.socialProfiles().stream()
                .filter(p -> lowNeedle.equalsIgnoreCase(p.handle()) || rawNeedle.equals(p.userId()))
                .findFirst()
                .orElse(null);

        String targetUserId = matchedProfile != null ? matchedProfile.userId() : rawNeedle;

        boolean hasVideosOrUploader = snap.videos().stream().anyMatch(v -> targetUserId.equals(v.uploaderUserId()))
                || snap.applications().stream().anyMatch(a -> targetUserId.equals(a.userId()))
                || matchedProfile != null;
        if (!hasVideosOrUploader || "r2-sync".equals(targetUserId)) {
            throw new ResourceNotFoundException("CHANNEL_NOT_FOUND", "Không tìm thấy kênh người đóng góp.");
        }

        if (hasText(viewerUserId) && isBlockedEitherWay(snap.blocks(), viewerUserId, targetUserId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "USER_BLOCKED",
                    "Không thể truy cập kênh của người dùng này.");
        }

        AdultSettings settings = settingsService.getSettings();
        boolean isSelf = hasText(viewerUserId) && viewerUserId.equals(targetUserId);
        if (!isSelf) {
            if (!settings.allowPublicProfiles()) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "PROFILE_PRIVATE",
                        "Trang hồ sơ công khai hiện đang tạm đóng.");
            }
            String vis = matchedProfile != null && hasText(matchedProfile.profileVisibility())
                    ? matchedProfile.profileVisibility().trim().toLowerCase(Locale.ROOT)
                    : "public";
            if ("private".equals(vis)) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "PROFILE_PRIVATE",
                        "Người dùng đã đặt hồ sơ ở chế độ riêng tư.");
            }
            if ("friends".equals(vis)) {
                boolean isFriend = hasText(viewerUserId) && snap.friendships().stream().anyMatch(f ->
                        "ACCEPTED".equalsIgnoreCase(f.status()) && (
                                (viewerUserId.equals(f.requesterId()) && targetUserId.equals(f.addresseeId()))
                                        || (targetUserId.equals(f.requesterId()) && viewerUserId.equals(f.addresseeId()))
                        ));
                if (!isFriend) {
                    throw new AdultStatusException(HttpStatus.FORBIDDEN, "PROFILE_FRIENDS_ONLY",
                            "Chỉ bạn bè mới có thể xem kênh và hồ sơ này.");
                }
            }
        }
        List<ChannelVideoView> videos = snap.videos().stream()
                .filter(v -> targetUserId.equals(v.uploaderUserId()))
                .filter(v -> "PUBLISHED".equalsIgnoreCase(v.status()))
                .filter(v -> AdultPlaybackService.isVideoTypeEnabled(v.type(), settings))
                .sorted(Comparator.comparingLong(AdultVideoRecord::id).reversed())
                .map(v -> new ChannelVideoView(
                        v.id(), v.slug(), v.type(), v.title(), v.categorySlug(),
                        v.durationSec(), v.orientation(),
                        isPublicAsset(v.posterUrl()) ? v.posterUrl() : "",
                        v.viewCount(), v.likeCount(),
                        hasText(v.publishedAt()) ? v.publishedAt() : v.createdAt()
                ))
                .toList();

        LeaderboardEntryView lbEntry = computeOrLoadLeaderboard().stream()
                .filter(e -> targetUserId.equals(e.userId()))
                .findFirst()
                .orElse(null);

        String handle = matchedProfile != null && hasText(matchedProfile.handle())
                ? matchedProfile.handle()
                : (lbEntry != null ? lbEntry.handle() : null);
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        ViewerAccount acc = auth != null ? auth.findAccountById(targetUserId) : null;
        String displayName = lbEntry != null
                ? lbEntry.displayName()
                : (acc != null ? acc.displayName() : resolveDisplayName(targetUserId));
        String avatarUrl = acc != null
                ? acc.resolvedAvatarUrl()
                : (lbEntry != null && hasText(lbEntry.avatarUrl())
                        ? lbEntry.avatarUrl()
                        : resolveAvatarUrl(targetUserId));
        String bio = matchedProfile != null && hasText(matchedProfile.bio())
                ? matchedProfile.bio()
                : (acc != null ? acc.resolvedBio() : "");

        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        ViewerProfileExtras extras = adminUsers != null ? adminUsers.resolveProfileExtras(targetUserId) : null;
        boolean vipActive = extras != null && extras.vipActive();
        String communityRole = extras != null && hasText(extras.communityRole()) ? extras.communityRole() : "";
        boolean gifAllowed = extras != null && extras.gifAllowed();
        String rawBgUrl = extras != null && hasText(extras.vipBgUrl()) ? extras.vipBgUrl() : "";

        boolean hideBg = matchedProfile != null && matchedProfile.hideBackgroundPublic();
        boolean eligibleForBg = vipActive || "mod".equals(communityRole) || gifAllowed;
        boolean allowBg = settings.allowPublicBackgrounds() && (isSelf || !hideBg);
        String bannerUrl = (eligibleForBg && allowBg && hasText(rawBgUrl)) ? rawBgUrl : "";

        String tier = lbEntry != null && hasText(lbEntry.tier()) ? lbEntry.tier() : "normal";
        CropBox avatarCrop = matchedProfile != null && matchedProfile.avatarCrop() != null
                ? matchedProfile.avatarCrop()
                : (acc != null ? acc.resolvedAvatarCrop() : CropBox.defaults());
        CropBox bgCrop = matchedProfile != null && matchedProfile.bgCrop() != null
                ? matchedProfile.bgCrop()
                : (acc != null ? acc.resolvedBgCrop() : CropBox.defaults());
        String country = matchedProfile != null && hasText(matchedProfile.country())
                ? matchedProfile.country()
                : (acc != null ? acc.resolvedCountry() : "");
        String city = matchedProfile != null && hasText(matchedProfile.city())
                ? matchedProfile.city()
                : (acc != null ? acc.resolvedCity() : "");
        String gender = matchedProfile != null && hasText(matchedProfile.gender())
                ? matchedProfile.gender()
                : (acc != null ? acc.resolvedGender() : "");

        AdultDiscoveryService discovery = discoveryProvider != null ? discoveryProvider.getIfAvailable() : null;
        long subscriberCount = discovery != null
                ? discovery.countSubscribers(targetUserId)
                : snap.channelSubscriptions().stream().filter(s -> targetUserId.equals(s.creatorUserId())).count();
        boolean subscribed = !isSelf && hasText(viewerUserId)
                && (discovery != null
                        ? discovery.isSubscribed(viewerUserId, targetUserId)
                        : snap.channelSubscriptions().stream().anyMatch(
                                s -> viewerUserId.equals(s.subscriberUserId()) && targetUserId.equals(s.creatorUserId())));

        return new ContributorChannelView(
                targetUserId,
                handle,
                displayName,
                avatarUrl,
                bio,
                lbEntry != null ? lbEntry.rank() : 0,
                tier,
                lbEntry != null ? lbEntry.color() : null,
                lbEntry != null ? lbEntry.score() : 0L,
                lbEntry != null ? lbEntry.uploadsApproved() : videos.size(),
                lbEntry != null ? lbEntry.totalViews() : videos.stream().mapToLong(ChannelVideoView::viewCount).sum(),
                lbEntry != null ? lbEntry.totalLikes() : videos.stream().mapToLong(ChannelVideoView::likeCount).sum(),
                videos,
                bannerUrl,
                tier,
                vipActive,
                communityRole,
                gifAllowed,
                avatarCrop,
                bgCrop,
                country,
                city,
                gender,
                subscriberCount,
                subscribed
        );
    }

    public EarningsView getMyEarnings(String userId) {
        AdultWarehouseStore.PersistedAdultState snapshot = store.snapshot();
        List<ContributorLedgerRecord> entries = snapshot.ledgerEntries().stream()
                .filter(e -> userId.equals(e.userId()))
                .sorted(Comparator.comparingLong(ContributorLedgerRecord::id).reversed())
                .toList();
        long ledgerBalance = entries.stream().mapToLong(ContributorLedgerRecord::deltaPoints).sum();

        LeaderboardEntryView lb = settingsService.getSettings().leaderboardEnabled()
                ? computeOrLoadLeaderboard().stream().filter(e -> userId.equals(e.userId())).findFirst().orElse(null)
                : null;

        long publishedViews = snapshot.videos().stream()
                .filter(v -> userId.equals(v.uploaderUserId()) && "PUBLISHED".equalsIgnoreCase(v.status()))
                .mapToLong(AdultVideoRecord::viewCount)
                .sum();
        long totalViews = publishedViews;
        AdultSettings settings = settingsService.getSettings();
        long rpmVnd = Math.max(0L, settings.rpmVnd());
        long minPayoutVnd = Math.max(1000L, settings.minPayoutVnd());
        long totalEarnedVnd = (totalViews * rpmVnd) / 1000L;

        List<AdultPayoutRequestRecord> payoutEntries = snapshot.payoutRequests().stream()
                .filter(p -> userId.equals(p.userId()))
                .sorted(Comparator.comparingLong(AdultPayoutRequestRecord::id).reversed())
                .toList();

        long pendingVnd = payoutEntries.stream()
                .filter(p -> "PENDING".equalsIgnoreCase(p.status()) || "APPROVED".equalsIgnoreCase(p.status()))
                .mapToLong(AdultPayoutRequestRecord::amountVnd)
                .sum();
        long paidVnd = payoutEntries.stream()
                .filter(p -> "PAID".equalsIgnoreCase(p.status()))
                .mapToLong(AdultPayoutRequestRecord::amountVnd)
                .sum();
        long availableVnd = Math.max(0L, totalEarnedVnd - pendingVnd - paidVnd);
        boolean payoutEnabled = settings.payoutEnabled();
        String payoutNotice = settings.payoutNotice();
        boolean eligible = payoutEnabled && availableVnd >= minPayoutVnd
                && (store.isUploaderApproved(userId) || totalEarnedVnd > 0L);

        List<String> enabledEwallets = settings.enabledEwallets();
        List<BankChannel> enabledBanks = settings.banks().stream()
                .filter(BankChannel::enabled)
                .toList();
        List<CryptoChannel> enabledCrypto = settings.cryptoChannels().stream()
                .filter(CryptoChannel::enabled)
                .toList();

        return new EarningsView(
                userId,
                lb != null ? lb.rank() : 0,
                lb != null ? lb.tier() : "normal",
                lb != null ? lb.color() : null,
                lb != null ? lb.score() : ledgerBalance,
                lb != null ? lb.uploadsApproved() : 0,
                totalViews,
                lb != null ? lb.totalLikes() : 0L,
                lb != null ? lb.penalties() : 0,
                ledgerBalance,
                entries,
                availableVnd,
                pendingVnd,
                paidVnd,
                totalEarnedVnd,
                minPayoutVnd,
                rpmVnd,
                eligible,
                enabledEwallets,
                payoutEntries,
                enabledEwallets,
                enabledBanks,
                enabledCrypto,
                settings.cryptoVndRate(),
                payoutEnabled,
                payoutNotice
        );
    }

    /** Tao yeu cau rut tien qua vi dien tu Viet Nam cho nguoi dong gop. */
    public EarningsView requestPayout(String userId, PayoutCreateInput input) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin yêu cầu rút tiền.");
        }

        AdultSettings settings = settingsService.getSettings();
        if (!settings.payoutEnabled()) {
            String reason = hasText(settings.payoutNotice())
                    ? settings.payoutNotice()
                    : "Admin hiện tạm đóng tính năng rút tiền. Vui lòng thử lại sau.";
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "PAYOUT_DISABLED", reason);
        }
        long rpmVnd = Math.max(0L, settings.rpmVnd());
        long minPayoutVnd = Math.max(1000L, settings.minPayoutVnd());
        String payoutMethod = AdultDomainModels.normalizePayoutMethod(input.payoutMethod());
        String rawChannelKey = hasText(input.providerCode()) ? input.providerCode().trim()
                : (hasText(input.walletProvider()) ? input.walletProvider().trim() : "");

        String canonicalProvider;
        String resolvedNetwork = cleanText(input.network(), 40, "");
        String resolvedCoin = cleanText(input.coinSymbol(), 24, "");
        String resolvedMemo = cleanText(input.memoTag(), 120, "");
        double cryptoVndRate = 0.0;
        double estimatedCrypto = 0.0;
        long effectiveMinVnd = minPayoutVnd;

        String accountNumber = cleanText(input.accountNumber(), 140, "");
        String accountHolder = cleanText(input.accountHolder(), 100, "");

        if ("BANK".equals(payoutMethod)) {
            BankChannel matchedBank = settings.banks().stream()
                    .filter(BankChannel::enabled)
                    .filter(b -> b.id().equalsIgnoreCase(rawChannelKey)
                            || b.code().equalsIgnoreCase(rawChannelKey)
                            || b.name().equalsIgnoreCase(rawChannelKey))
                    .findFirst()
                    .orElse(null);
            if (matchedBank == null) {
                throw new IllegalArgumentException(
                        "Ngân hàng không được hỗ trợ hoặc đã bị quản trị viên tạm tắt.");
            }
            canonicalProvider = matchedBank.name();
            if (accountNumber.length() < 5) {
                throw new IllegalArgumentException("Số tài khoản ngân hàng không hợp lệ.");
            }
            if (accountHolder.length() < 2) {
                throw new IllegalArgumentException("Tên chủ tài khoản ngân hàng không được để trống.");
            }
        } else if ("CRYPTO".equals(payoutMethod)) {
            CryptoChannel matchedCrypto = settings.cryptoChannels().stream()
                    .filter(CryptoChannel::enabled)
                    .filter(c -> c.id().equalsIgnoreCase(rawChannelKey)
                            || c.label().equalsIgnoreCase(rawChannelKey)
                            || (hasText(input.coinSymbol()) && hasText(input.network())
                                    && c.coin().equalsIgnoreCase(input.coinSymbol().trim())
                                    && c.network().equalsIgnoreCase(input.network().trim())))
                    .findFirst()
                    .orElse(null);
            if (matchedCrypto == null) {
                throw new IllegalArgumentException(
                        "Kênh rút Crypto / Binance không được hỗ trợ hoặc đã bị quản trị viên tạm tắt.");
            }
            canonicalProvider = matchedCrypto.label();
            resolvedNetwork = matchedCrypto.network();
            resolvedCoin = matchedCrypto.coin();
            effectiveMinVnd = Math.max(minPayoutVnd, matchedCrypto.minVnd());
            if (accountNumber.length() < 4) {
                throw new IllegalArgumentException("Binance UID hoặc địa chỉ ví Crypto không hợp lệ.");
            }
            if (matchedCrypto.requiresMemo() && "TON".equalsIgnoreCase(matchedCrypto.coin()) && resolvedMemo.isEmpty()) {
                resolvedMemo = "";
            }
            if (accountHolder.isEmpty()) {
                accountHolder = accountNumber;
            }
            cryptoVndRate = settings.cryptoVndRate() > 0 ? settings.cryptoVndRate() : AdultSettingsService.DEFAULT_CRYPTO_VND_RATE;
            estimatedCrypto = Math.round(((double) input.amountVnd() / cryptoVndRate) * 10000.0) / 10000.0;
        } else {
            String canonicalWallet = canonicalizeEnabledWallet(rawChannelKey, settings.enabledEwallets());
            if (canonicalWallet == null) {
                throw new IllegalArgumentException(
                        "Ví điện tử không hợp lệ hoặc đã bị tạm tắt. Kênh đang bật: "
                                + String.join(", ", settings.enabledEwallets()) + ".");
            }
            canonicalProvider = canonicalWallet;
            if (accountNumber.length() < 5) {
                throw new IllegalArgumentException("Số tài khoản / số điện thoại ví điện tử không hợp lệ.");
            }
            if (accountHolder.length() < 2) {
                throw new IllegalArgumentException("Tên chủ tài khoản không được để trống.");
            }
        }

        if (input.amountVnd() < effectiveMinVnd) {
            throw new IllegalArgumentException("Số tiền rút tối thiểu là " + effectiveMinVnd + " VND.");
        }
        String note = cleanText(input.note(), 500, "");
        String period = LocalDate.now(VN_ZONE).format(PERIOD_FMT);
        String now = nowIso();
        final String finalAccountNumber = accountNumber;
        final String finalAccountHolder = accountHolder;
        final String finalNetwork = resolvedNetwork;
        final String finalCoin = resolvedCoin;
        final String finalMemo = resolvedMemo;
        final double finalRate = cryptoVndRate;
        final double finalEstCrypto = estimatedCrypto;

        AdultPayoutRequestRecord created = store.write(m -> {
            long views = m.videos.stream()
                    .filter(v -> userId.equals(v.uploaderUserId()) && "PUBLISHED".equalsIgnoreCase(v.status()))
                    .mapToLong(AdultVideoRecord::viewCount)
                    .sum();
            long earnedVnd = (views * rpmVnd) / 1000L;
            boolean approvedUploader = m.applications.stream()
                    .anyMatch(a -> userId.equals(a.userId()) && "approved".equalsIgnoreCase(a.status()));
            if (!approvedUploader && earnedVnd <= 0L) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "UPLOADER_NOT_APPROVED",
                        "Tài khoản chưa được duyệt quyền Người đóng góp hoặc chưa phát sinh thu nhập.");
            }
            long committedVnd = m.payoutRequests.stream()
                    .filter(p -> userId.equals(p.userId()) && !"REJECTED".equalsIgnoreCase(p.status()))
                    .mapToLong(AdultPayoutRequestRecord::amountVnd)
                    .sum();
            long availableVnd = Math.max(0L, earnedVnd - committedVnd);
            if (input.amountVnd() > availableVnd) {
                throw new AdultStatusException(HttpStatus.BAD_REQUEST, "INSUFFICIENT_BALANCE",
                        "Số dư khả dụng (" + availableVnd + " VND) không đủ cho yêu cầu rút.");
            }
            long id = m.nextPayoutId++;
            AdultPayoutRequestRecord rec = new AdultPayoutRequestRecord(
                    id, userId, period, input.amountVnd(), canonicalProvider, finalAccountNumber, finalAccountHolder,
                    note, "PENDING", "", "", now, now,
                    payoutMethod, finalNetwork, finalCoin, finalMemo, finalRate, finalEstCrypto, "");
            m.payoutRequests.add(rec);
            return rec;
        });

        store.appendAudit(userId, "adult.payout.request", "payout:" + created.id(), true,
                payoutMethod + ":" + created.walletProvider() + " " + created.amountVnd() + " VND");
        return getMyEarnings(userId);
    }

    public PayoutLedgerSummaryView getPayoutLedgerSummary() {
        List<AdultPayoutRequestRecord> all = store.snapshot().payoutRequests();
        long pendingVnd = 0L;
        long approvedVnd = 0L;
        long paidVnd = 0L;
        long pendingCount = 0L;
        for (AdultPayoutRequestRecord p : all) {
            if ("PENDING".equalsIgnoreCase(p.status())) {
                pendingVnd += p.amountVnd();
                pendingCount++;
            } else if ("APPROVED".equalsIgnoreCase(p.status())) {
                approvedVnd += p.amountVnd();
            } else if ("PAID".equalsIgnoreCase(p.status())) {
                paidVnd += p.amountVnd();
            }
        }
        return new PayoutLedgerSummaryView(pendingVnd, approvedVnd, paidVnd, pendingCount);
    }

    public List<AdminPayoutLedgerItemView> listPayoutLedger(String statusFilter, String q) {
        AdultWarehouseStore.PersistedAdultState snap = store.snapshot();
        String statusNeedle = hasText(statusFilter) ? statusFilter.trim().toUpperCase(Locale.ROOT) : "";
        String queryNeedle = hasText(q) ? q.trim().toLowerCase(Locale.ROOT) : "";

        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        Map<String, ViewerAccount> viewerById = new HashMap<>();
        if (viewerAuth != null) {
            for (ViewerAccount acc : viewerAuth.snapshotAccounts()) {
                if (acc != null && hasText(acc.id())) {
                    viewerById.put(acc.id(), acc);
                }
            }
        }
        Map<String, SocialProfileRecord> profileById = new HashMap<>();
        for (SocialProfileRecord sp : snap.socialProfiles()) {
            profileById.put(sp.userId(), sp);
        }
        Map<String, Long> viewsByUser = new HashMap<>();
        for (AdultVideoRecord v : snap.videos()) {
            if ("PUBLISHED".equalsIgnoreCase(v.status()) && hasText(v.uploaderUserId())) {
                viewsByUser.merge(v.uploaderUserId(), v.viewCount(), Long::sum);
            }
        }

        List<AdminPayoutLedgerItemView> result = new ArrayList<>();
        for (AdultPayoutRequestRecord p : snap.payoutRequests()) {
            if (!statusNeedle.isEmpty() && !"ALL".equals(statusNeedle)
                    && !statusNeedle.equalsIgnoreCase(p.status())) {
                continue;
            }
            ViewerAccount acc = viewerById.get(p.userId());
            SocialProfileRecord sp = profileById.get(p.userId());
            String uploaderName = acc != null && hasText(acc.displayName())
                    ? acc.displayName()
                    : (hasText(p.accountHolder()) ? p.accountHolder() : p.userId());
            String uploaderHandle = sp != null && hasText(sp.handle()) ? sp.handle() : "";
            long views = viewsByUser.getOrDefault(p.userId(), 0L);

            if (!queryNeedle.isEmpty()) {
                boolean matches = p.userId().toLowerCase(Locale.ROOT).contains(queryNeedle)
                        || uploaderName.toLowerCase(Locale.ROOT).contains(queryNeedle)
                        || uploaderHandle.toLowerCase(Locale.ROOT).contains(queryNeedle)
                        || p.walletProvider().toLowerCase(Locale.ROOT).contains(queryNeedle)
                        || p.accountNumber().toLowerCase(Locale.ROOT).contains(queryNeedle)
                        || p.payoutMethod().toLowerCase(Locale.ROOT).contains(queryNeedle)
                        || p.txHash().toLowerCase(Locale.ROOT).contains(queryNeedle)
                        || p.period().toLowerCase(Locale.ROOT).contains(queryNeedle);
                if (!matches) {
                    continue;
                }
            }
            result.add(new AdminPayoutLedgerItemView(
                    p.id(), p.userId(), uploaderName, uploaderHandle, p.period(), views,
                    p.amountVnd(), p.walletProvider(), p.accountNumber(), p.accountHolder(),
                    p.status(), p.note(), p.adminNote(), p.processedBy(), p.createdAt(), p.updatedAt(),
                    p.payoutMethod(), p.network(), p.coinSymbol(), p.memoTag(),
                    p.cryptoVndRate(), p.estimatedCrypto(), p.txHash()
            ));
        }
        result.sort(Comparator.comparingLong(AdminPayoutLedgerItemView::id).reversed());
        return result;
    }

    public AdminPayoutLedgerItemView updatePayoutStatus(long payoutId, String rawStatus, String note, String actor) {
        String nextStatus = rawStatus == null ? "" : rawStatus.trim().toUpperCase(Locale.ROOT);
        if (!Set.of("APPROVED", "PAID", "REJECTED").contains(nextStatus)) {
            throw new IllegalArgumentException("Trạng thái đối soát phải là APPROVED, PAID hoặc REJECTED.");
        }
        String cleanNote = cleanText(note, 500, "");
        String cleanActor = cleanText(actor, 80, "admin");
        String now = nowIso();

        AdultPayoutRequestRecord updated = store.write(m -> {
            for (int i = 0; i < m.payoutRequests.size(); i++) {
                AdultPayoutRequestRecord cur = m.payoutRequests.get(i);
                if (cur.id() == payoutId) {
                    String currentStatus = cur.status() == null ? "PENDING" : cur.status().trim().toUpperCase(Locale.ROOT);
                    if ("REJECTED".equals(currentStatus) || "PAID".equals(currentStatus)) {
                        throw new IllegalStateException("Yêu cầu rút tiền đã kết thúc (" + currentStatus + "), không thể đổi trạng thái.");
                    }
                    if ("APPROVED".equals(currentStatus) && "APPROVED".equals(nextStatus)) {
                        return cur;
                    }
                    AdultPayoutRequestRecord next = cur.withStatus(nextStatus, cleanNote, cleanActor, now);
                    m.payoutRequests.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("PAYOUT_NOT_FOUND", "Không tìm thấy yêu cầu rút tiền.");
        });

        store.appendAudit(cleanActor, "adult.payout.status", "payout:" + payoutId, true,
                nextStatus + " (" + updated.amountVnd() + " VND)");
        return listPayoutLedger(null, null).stream()
                .filter(item -> item.id() == payoutId)
                .findFirst()
                .orElseThrow();
    }

    public AdminPayoutLedgerItemView adminEditPayout(long payoutId, AdminPayoutEditInput input, String actor) {
        if (input == null) {
            return listPayoutLedger(null, null).stream()
                    .filter(item -> item.id() == payoutId)
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("PAYOUT_NOT_FOUND", "Không tìm thấy yêu cầu rút tiền."));
        }
        String cleanActor = cleanText(actor, 80, "admin");
        String now = nowIso();
        String[] auditSummary = new String[1];
        AdultPayoutRequestRecord updated = store.write(m -> {
            for (int i = 0; i < m.payoutRequests.size(); i++) {
                AdultPayoutRequestRecord cur = m.payoutRequests.get(i);
                if (cur.id() != payoutId) {
                    continue;
                }
                String currentStatus = cur.status() == null ? "PENDING" : cur.status().trim().toUpperCase(Locale.ROOT);
                boolean isTerminal = "REJECTED".equals(currentStatus) || "PAID".equals(currentStatus);

                String nextStatus = currentStatus;
                if (hasText(input.status())) {
                    String candidateStatus = input.status().trim().toUpperCase(Locale.ROOT);
                    if (!Set.of("PENDING", "APPROVED", "PAID", "REJECTED").contains(candidateStatus)) {
                        throw new IllegalArgumentException("Trạng thái đối soát không hợp lệ.");
                    }
                    if (!candidateStatus.equals(currentStatus) && isTerminal) {
                        throw new IllegalStateException("Yêu cầu rút tiền đã kết thúc (" + currentStatus + "), không thể đổi trạng thái.");
                    }
                    nextStatus = candidateStatus;
                }

                if (isTerminal) {
                    boolean financialTouched = input.amountVnd() != null
                            || input.walletProvider() != null
                            || input.accountNumber() != null
                            || input.accountHolder() != null
                            || input.network() != null
                            || input.coinSymbol() != null
                            || input.memoTag() != null
                            || ("PAID".equals(currentStatus) && input.txHash() != null && hasText(cur.txHash()))
                            || ("REJECTED".equals(currentStatus) && input.txHash() != null);
                    if (financialTouched) {
                        throw new IllegalStateException(
                                "Đơn rút tiền đã kết thúc (" + currentStatus + "), không thể chỉnh sửa số tiền hay tài khoản nhận.");
                    }
                }

                long nextAmountVnd = input.amountVnd() != null ? input.amountVnd() : cur.amountVnd();
                if (nextAmountVnd < 1000L) {
                    throw new IllegalArgumentException("Số tiền rút phải từ 1.000 VND trở lên.");
                }
                String nextWallet = input.walletProvider() != null
                        ? cleanText(input.walletProvider(), 64, cur.walletProvider()) : cur.walletProvider();
                String nextAccNum = input.accountNumber() != null
                        ? cleanText(input.accountNumber(), 140, cur.accountNumber()) : cur.accountNumber();
                String nextAccHolder = input.accountHolder() != null
                        ? cleanText(input.accountHolder(), 100, cur.accountHolder()) : cur.accountHolder();
                String nextNetwork = input.network() != null
                        ? cleanText(input.network(), 40, cur.network()) : cur.network();
                String nextCoin = input.coinSymbol() != null
                        ? cleanText(input.coinSymbol(), 24, cur.coinSymbol()) : cur.coinSymbol();
                String nextMemo = input.memoTag() != null
                        ? cleanText(input.memoTag(), 120, cur.memoTag()) : cur.memoTag();
                String nextTxHash = input.txHash() != null
                        ? cleanText(input.txHash(), 160, cur.txHash()) : cur.txHash();
                if (input.txHash() != null && hasText(nextTxHash)) {
                    if (!nextTxHash.matches("^[A-Za-z0-9:_-]{8,160}$")) {
                        throw new IllegalArgumentException("Mã giao dịch (txHash) không đúng định dạng (8–160 ký tự chữ/số/:/_/-).");
                    }
                    String txLower = nextTxHash.toLowerCase(Locale.ROOT);
                    boolean duplicateTx = m.payoutRequests.stream()
                            .anyMatch(other -> other.id() != payoutId
                                    && hasText(other.txHash())
                                    && txLower.equals(other.txHash().trim().toLowerCase(Locale.ROOT)));
                    if (duplicateTx) {
                        throw new IllegalArgumentException("Mã giao dịch (txHash) này đã được gán cho một đơn rút khác.");
                    }
                }
                String nextAdminNote = input.note() != null
                        ? cleanText(input.note(), 500, "") : cur.adminNote();
                double nextEstCrypto = cur.estimatedCrypto();
                if ("CRYPTO".equalsIgnoreCase(cur.payoutMethod())) {
                    double rate = cur.cryptoVndRate() > 0
                            ? cur.cryptoVndRate()
                            : (settingsService.getSettings().cryptoVndRate() > 0
                                    ? settingsService.getSettings().cryptoVndRate()
                                    : AdultSettingsService.DEFAULT_CRYPTO_VND_RATE);
                    nextEstCrypto = Math.round(((double) nextAmountVnd / rate) * 10000.0) / 10000.0;
                }
                AdultPayoutRequestRecord next = cur.withAdminEdit(
                        nextAmountVnd, nextWallet, nextAccNum, nextAccHolder,
                        nextNetwork, nextCoin, nextMemo, nextEstCrypto, nextTxHash,
                        nextStatus, nextAdminNote, cleanActor, now);
                m.payoutRequests.set(i, next);
                auditSummary[0] = currentStatus + "->" + nextStatus
                        + " amount=" + cur.amountVnd() + "->" + nextAmountVnd
                        + " method=" + next.payoutMethod()
                        + " wallet=" + nextWallet
                        + (hasText(nextTxHash) ? " txHash=" + nextTxHash : "");
                return next;
            }
            throw new ResourceNotFoundException("PAYOUT_NOT_FOUND", "Không tìm thấy yêu cầu rút tiền.");
        });

        store.appendAudit(cleanActor, "adult.payout.edit", "payout:" + payoutId, true,
                auditSummary[0] != null ? auditSummary[0] : (updated.status() + " (" + updated.amountVnd() + " VND)"));
        return listPayoutLedger(null, null).stream()
                .filter(item -> item.id() == payoutId)
                .findFirst()
                .orElseThrow();
    }

    private static String canonicalizeEnabledWallet(String raw, List<String> enabledEwallets) {
        if (!hasText(raw) || enabledEwallets == null) return null;
        String trimmed = raw.trim();
        for (String allowed : enabledEwallets) {
            if (allowed != null && allowed.equalsIgnoreCase(trimmed)) {
                return allowed;
            }
        }
        return null;
    }

    public List<ContributorLedgerRecord> listLedger(String userIdFilter) {
        String needle = hasText(userIdFilter) ? userIdFilter.trim() : "";
        return store.snapshot().ledgerEntries().stream()
                .filter(e -> needle.isEmpty() || needle.equals(e.userId()))
                .sorted(Comparator.comparingLong(ContributorLedgerRecord::id).reversed())
                .toList();
    }

    public ContributorLedgerRecord addLedgerEntry(LedgerCreateInput input, String actor) {
        if (input == null || !hasText(input.userId())) {
            throw new IllegalArgumentException("Thiếu mã người dùng cho bút toán điểm thưởng.");
        }
        String userId = cleanText(input.userId(), 64, "");
        String reasonCode = cleanText(input.reasonCode(), 32, "");
        if (reasonCode.isEmpty()) {
            throw new IllegalArgumentException("Thiếu mã lý do (reasonCode).");
        }
        if (input.deltaPoints() == 0) {
            throw new IllegalArgumentException("Số điểm điều chỉnh phải khác 0.");
        }
        String note = cleanText(input.note(), 500, "");
        String cleanActor = cleanText(actor, 80, "admin");
        String now = nowIso();

        ContributorLedgerRecord created = store.write(m -> {
            long id = m.nextLedgerId++;
            ContributorLedgerRecord rec = new ContributorLedgerRecord(
                    id, userId, reasonCode, input.deltaPoints(), input.refVideoId(), note, cleanActor, now);
            m.ledgerEntries.add(rec);
            return rec;
        });

        store.syncLedgerToDb(created);
        store.appendAudit(cleanActor, "adult.ledger.create", "user:" + userId, true,
                reasonCode + " (" + input.deltaPoints() + ")");
        invalidateCache();
        return created;
    }

    public void invalidateCache() {
        memoryCache = null;
        StringRedisTemplate redis = redisProvider != null ? redisProvider.getIfAvailable() : null;
        if (redis != null) {
            try {
                redis.delete(REDIS_LEADERBOARD_KEY);
            } catch (Exception ex) {
                log.debug("[adult-leaderboard] Xoa cache Redis tam loi: {}", ex.getMessage());
            }
        }
    }

    // ------------------------------------------------------------------ Calculation & Caching

    private List<LeaderboardEntryView> computeOrLoadLeaderboard() {
        long nowMs = System.currentTimeMillis();
        CachedLeaderboard local = memoryCache;
        if (local != null && nowMs < local.expiresAtMs()) {
            return local.entries();
        }

        StringRedisTemplate redis = redisProvider != null ? redisProvider.getIfAvailable() : null;
        if (redis != null) {
            try {
                String cachedJson = redis.opsForValue().get(REDIS_LEADERBOARD_KEY);
                if (hasText(cachedJson)) {
                    CachedLeaderboardPayload payload = mapper.readValue(cachedJson, CachedLeaderboardPayload.class);
                    if (payload != null && payload.entries() != null) {
                        memoryCache = new CachedLeaderboard(payload.entries(), nowMs + CACHE_TTL_MS);
                        return payload.entries();
                    }
                }
            } catch (Exception ex) {
                log.debug("[adult-leaderboard] Doc cache Redis loi: {}", ex.getMessage());
            }
        }

        synchronized (cacheLock) {
            CachedLeaderboard recheck = memoryCache;
            if (recheck != null && System.currentTimeMillis() < recheck.expiresAtMs()) {
                return recheck.entries();
            }
            List<LeaderboardEntryView> computed = computeFreshLeaderboard();
            memoryCache = new CachedLeaderboard(computed, System.currentTimeMillis() + CACHE_TTL_MS);
            if (redis != null) {
                try {
                    String json = mapper.writeValueAsString(new CachedLeaderboardPayload(computed));
                    redis.opsForValue().set(REDIS_LEADERBOARD_KEY, json, Duration.ofSeconds(30));
                } catch (Exception ex) {
                    log.debug("[adult-leaderboard] Ghi cache Redis loi: {}", ex.getMessage());
                }
            }
            return computed;
        }
    }

    private List<LeaderboardEntryView> computeFreshLeaderboard() {
        var snap = store.snapshot();
        AdultSettings settings = settingsService.getSettings();

        Map<String, MutableStats> statsByUser = new LinkedHashMap<>();

        for (UploaderApplicationRecord app : snap.applications()) {
            if (hasText(app.userId()) && ("approved".equalsIgnoreCase(app.status()) || app.strikeCount() > 0)) {
                MutableStats ms = statsByUser.computeIfAbsent(app.userId(), k -> new MutableStats());
                ms.penalties = Math.max(ms.penalties, app.strikeCount());
            }
        }

        for (AdultVideoRecord v : snap.videos()) {
            String uid = v.uploaderUserId();
            if (!hasText(uid) || "r2-sync".equals(uid)) {
                continue;
            }
            MutableStats ms = statsByUser.computeIfAbsent(uid, k -> new MutableStats());
            if ("PUBLISHED".equalsIgnoreCase(v.status())) {
                ms.uploadsApproved++;
                ms.totalViews += Math.max(0L, v.viewCount());
                ms.totalLikes += Math.max(0L, v.likeCount());
            } else if ("REJECTED".equalsIgnoreCase(v.status())
                    && "emergency_takedown".equalsIgnoreCase(v.moderationNotes())) {
                ms.penalties++;
            }
        }

        for (ContributorLedgerRecord entry : snap.ledgerEntries()) {
            if (!hasText(entry.userId())) continue;
            MutableStats ms = statsByUser.computeIfAbsent(entry.userId(), k -> new MutableStats());
            ms.ledgerDelta += entry.deltaPoints();
        }

        Map<String, SocialProfileRecord> profileByUser = new HashMap<>();
        for (SocialProfileRecord sp : snap.socialProfiles()) {
            profileByUser.put(sp.userId(), sp);
        }
        Map<String, ViewerAccount> accountById = new HashMap<>();
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth != null) {
            for (ViewerAccount acc : auth.snapshotAccounts()) {
                accountById.put(acc.id(), acc);
            }
        }

        record ScoredUser(String userId, MutableStats stats, long score) {}
        List<ScoredUser> scored = new ArrayList<>(statsByUser.size());
        for (Map.Entry<String, MutableStats> e : statsByUser.entrySet()) {
            MutableStats s = e.getValue();
            long score = (long) s.uploadsApproved * settings.rankUploadWeight()
                    + s.totalViews * settings.rankViewWeight()
                    + s.totalLikes * settings.rankLikeWeight()
                    - (long) s.penalties * settings.rankPenaltyWeight()
                    + s.ledgerDelta;
            scored.add(new ScoredUser(e.getKey(), s, score));
        }

        scored.sort(Comparator
                .comparingLong(ScoredUser::score).reversed()
                .thenComparing(Comparator.comparingLong((ScoredUser su) -> su.stats().totalLikes).reversed())
                .thenComparing(Comparator.comparingInt((ScoredUser su) -> su.stats().uploadsApproved).reversed())
                .thenComparing(ScoredUser::userId));

        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        List<LeaderboardEntryView> result = new ArrayList<>(scored.size());
        for (int i = 0; i < scored.size(); i++) {
            ScoredUser su = scored.get(i);
            int rank = i + 1;
            String tier;
            String color;
            if (rank == 1) {
                tier = "top1";
                color = COLOR_TOP1;
            } else if (rank == 2) {
                tier = "top2";
                color = COLOR_TOP2;
            } else if (rank == 3) {
                tier = "top3";
                color = COLOR_TOP3;
            } else {
                tier = "normal";
                color = null;
            }

            SocialProfileRecord sp = profileByUser.get(su.userId());
            ViewerAccount acc = accountById.get(su.userId());
            String handle = sp != null && hasText(sp.handle()) ? sp.handle() : null;
            String displayName = acc != null ? acc.displayName() : (handle != null ? "@" + handle : "Thành viên");
            String avatarUrl = acc != null ? acc.resolvedAvatarUrl() : "";
            ViewerProfileExtras extras = adminUsers != null ? adminUsers.resolveProfileExtras(su.userId()) : null;
            boolean vipActive = extras != null && extras.vipActive();
            String communityRole = extras != null && hasText(extras.communityRole()) ? extras.communityRole() : "";

            result.add(new LeaderboardEntryView(
                    rank, tier, color, su.userId(), handle, displayName, avatarUrl,
                    su.stats().uploadsApproved, su.stats().totalViews, su.stats().totalLikes,
                    su.stats().penalties, su.stats().ledgerDelta, su.score(),
                    vipActive, communityRole
            ));
        }
        return List.copyOf(result);
    }

    private static final class MutableStats {
        int uploadsApproved;
        long totalViews;
        long totalLikes;
        int penalties;
        long ledgerDelta;
    }

    private String resolveDisplayName(String userId) {
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth == null) return "Thành viên";
        return auth.snapshotAccounts().stream()
                .filter(a -> userId.equals(a.id()))
                .map(ViewerAccount::displayName)
                .findFirst()
                .orElse("Thành viên");
    }

    private String resolveAvatarUrl(String userId) {
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth == null) return "";
        String url = auth.avatarUrlByUserId(userId);
        return url != null ? url : "";
    }

    private static boolean isBlockedEitherWay(
            List<com.rapphim.warehouse.adult.model.AdultDomainModels.UserBlockRecord> blocks,
            String a, String b) {
        if (blocks == null || !hasText(a) || !hasText(b)) return false;
        return blocks.stream().anyMatch(bl ->
                (a.equals(bl.blockerId()) && b.equals(bl.blockedId()))
                        || (b.equals(bl.blockerId()) && a.equals(bl.blockedId())));
    }

    private static boolean isPublicAsset(String url) {
        return hasText(url) && !url.startsWith("adult-private/") && !url.contains("/adult-private/");
    }
}
