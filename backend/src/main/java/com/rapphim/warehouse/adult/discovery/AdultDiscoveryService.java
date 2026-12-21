package com.rapphim.warehouse.adult.discovery;

import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.ContributorRankBadge;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCommentRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCommunityCommentRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCommunityPostRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultDailyStatRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultEpisodeRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultFavoriteRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultPinConfigRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoReactionRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultWatchHistoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BannedTermRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ChannelSubscriptionRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.AdminUsersService.ViewerProfileExtras;
import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.redis.core.RedisOperations;
import org.springframework.data.redis.core.SessionCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.ZSetOperations.TypedTuple;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.ObjectMapper;

import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.detectImageMime;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.foldAsciiLower;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.matchBannedTerms;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeVideoType;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.resolveSafeFallbackPath;

/**
 * Nghiep vu kham pha noi dung /phim18: catalog tim kiem khong dau, reels cursor feed,
 * presence ZSET + SSE, tuong tac like/dislike/favorite, binh luan loc tu cam,
 * lich su xem co lap va khoa PIN 4-6 so.
 */
@Service
public class AdultDiscoveryService {

    private static final Logger log = LoggerFactory.getLogger(AdultDiscoveryService.class);
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final long PRESENCE_TTL_MS = 90_000L;
    private static final long VIEW_DEDUP_WINDOW_MS = TimeUnit.MINUTES.toMillis(15);
    private static final long SSE_THROTTLE_MS = 2_000L;
    private static final long SSE_TIMEOUT_MS = TimeUnit.MINUTES.toMillis(10);
    private static final int MAX_SSE_SUBSCRIBERS = 500;
    private static final int MAX_HISTORY_PER_USER = 100;
    private static final int PIN_PBKDF2_ITERATIONS = 32_768;
    private static final int PIN_PBKDF2_BITS = 256;
    private static final Pattern PIN_PATTERN = Pattern.compile("^\\d{4,6}$");
    private static final String COMMUNITY_MEDIA_PREFIX = "community-posts/";
    private static final String COMMUNITY_MEDIA_URL_PREFIX = "/api/v1/adult/community/posts/media/";
    private static final String COMMUNITY_MEDIA_PROXY_PREFIX = "/api/adult/community/posts/media/";
    private static final String COMMUNITY_COMMENTS_FILE = "adult-community-comments.json";
    private static final long MAX_COMMUNITY_IMAGE_BYTES = 5L * 1024 * 1024;
    private static final int MAX_COMMUNITY_IMAGES_PER_POST = 10;
    private static final Pattern SAFE_MEDIA_FILENAME = Pattern.compile("^[a-zA-Z0-9._-]+\\.(jpg|jpeg|png|webp|gif)$");

    private final AdultWarehouseStore store;
    private final AdultSettingsService settingsService;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<AdultLeaderboardService> leaderboardProvider;
    private final ObjectProvider<StringRedisTemplate> redisProvider;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<R2S3Client> r2ClientProvider;
    private final ObjectMapper communityMapper = new ObjectMapper();
    private final Object communityCommentsLock = new Object();
    private volatile CommunityCommentsState communityCommentsState;

    private final ConcurrentHashMap<Long, ConcurrentHashMap<String, Long>> inMemoryPresence = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> viewDedupCache = new ConcurrentHashMap<>();
    private final CopyOnWriteArrayList<SseEmitter> subscribers = new CopyOnWriteArrayList<>();
    private final AtomicLong lastSsePublishMs = new AtomicLong(0L);
    private final SecureRandom secureRandom = new SecureRandom();
    private final ScheduledExecutorService sseScheduler;

    public AdultDiscoveryService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            ObjectProvider<AdultLeaderboardService> leaderboardProvider,
            @Qualifier("adultStringRedisTemplate") ObjectProvider<StringRedisTemplate> redisProvider
    ) {
        this(store, settingsService, viewerAuthProvider, leaderboardProvider, redisProvider, null, null);
    }

    @Autowired
    public AdultDiscoveryService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            ObjectProvider<AdultLeaderboardService> leaderboardProvider,
            @Qualifier("adultStringRedisTemplate") ObjectProvider<StringRedisTemplate> redisProvider,
            ObjectProvider<AdminUsersService> adminUsersProvider,
            ObjectProvider<R2S3Client> r2ClientProvider
    ) {
        this.store = store;
        this.settingsService = settingsService;
        this.viewerAuthProvider = viewerAuthProvider;
        this.leaderboardProvider = leaderboardProvider;
        this.redisProvider = redisProvider;
        this.adminUsersProvider = adminUsersProvider;
        this.r2ClientProvider = r2ClientProvider;
        this.sseScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "adult-discovery-sse");
            t.setDaemon(true);
            return t;
        });
        this.sseScheduler.scheduleAtFixedRate(this::sendPingSafe, 25, 25, TimeUnit.SECONDS);
    }

    @PreDestroy
    public void shutdown() {
        sseScheduler.shutdownNow();
        for (SseEmitter emitter : subscribers) {
            completeQuietly(emitter);
        }
        subscribers.clear();
    }

    public record EpisodeSummaryView(String slug, String name) {}

    public record PublicVideoView(
            long id,
            String slug,
            String type,
            String title,
            String description,
            String categorySlug,
            List<String> tags,
            String uploaderUserId,
            String uploaderHandle,
            String uploaderName,
            String uploaderRankTier,
            String uploaderRankColor,
            int durationSec,
            int width,
            int height,
            String orientation,
            String posterUrl,
            String previewUrl,
            long viewCount,
            long likeCount,
            long dislikeCount,
            long commentCount,
            long viewsToday,
            long activeWatchers,
            String publishedAt,
            List<EpisodeSummaryView> episodes,
            String visibility,
            String previewStatus,
            int previewDurationMs,
            String previewUpdatedAt,
            String previewWebmUrl,
            String uploaderAvatarUrl,
            boolean trustedUploader,
            boolean vipActive,
            String communityRole
    ) {
        public PublicVideoView {
            episodes = episodes == null ? List.of() : List.copyOf(episodes);
            visibility = hasText(visibility) ? visibility : "PUBLIC";
            previewStatus = hasText(previewStatus) ? previewStatus : "NONE";
            previewDurationMs = Math.max(0, previewDurationMs);
            previewUpdatedAt = hasText(previewUpdatedAt) ? previewUpdatedAt.trim() : null;
            previewWebmUrl = previewWebmUrl == null ? "" : previewWebmUrl.trim();
            uploaderAvatarUrl = uploaderAvatarUrl == null ? "" : uploaderAvatarUrl.trim();
            communityRole = hasText(communityRole) ? communityRole.trim().toLowerCase(Locale.ROOT) : "";
        }

        public PublicVideoView(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String uploaderHandle,
                String uploaderName,
                String uploaderRankTier,
                String uploaderRankColor,
                int durationSec,
                int width,
                int height,
                String orientation,
                String posterUrl,
                String previewUrl,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                long viewsToday,
                long activeWatchers,
                String publishedAt,
                List<EpisodeSummaryView> episodes,
                String visibility,
                String previewStatus,
                int previewDurationMs,
                String previewUpdatedAt,
                String previewWebmUrl,
                String uploaderAvatarUrl,
                boolean trustedUploader
        ) {
            this(id, slug, type, title, description, categorySlug, tags, uploaderUserId, uploaderHandle,
                    uploaderName, uploaderRankTier, uploaderRankColor, durationSec, width, height, orientation,
                    posterUrl, previewUrl, viewCount, likeCount, dislikeCount, commentCount, viewsToday,
                    activeWatchers, publishedAt, episodes, visibility, previewStatus, previewDurationMs,
                    previewUpdatedAt, previewWebmUrl, uploaderAvatarUrl, trustedUploader, false, "");
        }

        public PublicVideoView(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String uploaderHandle,
                String uploaderName,
                String uploaderRankTier,
                String uploaderRankColor,
                int durationSec,
                int width,
                int height,
                String orientation,
                String posterUrl,
                String previewUrl,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                long viewsToday,
                long activeWatchers,
                String publishedAt,
                List<EpisodeSummaryView> episodes,
                String visibility,
                String previewStatus,
                int previewDurationMs,
                String previewUpdatedAt,
                String previewWebmUrl
        ) {
            this(id, slug, type, title, description, categorySlug, tags, uploaderUserId, uploaderHandle,
                    uploaderName, uploaderRankTier, uploaderRankColor, durationSec, width, height, orientation,
                    posterUrl, previewUrl, viewCount, likeCount, dislikeCount, commentCount, viewsToday,
                    activeWatchers, publishedAt, episodes, visibility, previewStatus, previewDurationMs,
                    previewUpdatedAt, previewWebmUrl, "", false);
        }

        public PublicVideoView(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String uploaderHandle,
                String uploaderName,
                String uploaderRankTier,
                String uploaderRankColor,
                int durationSec,
                int width,
                int height,
                String orientation,
                String posterUrl,
                String previewUrl,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                long viewsToday,
                long activeWatchers,
                String publishedAt,
                List<EpisodeSummaryView> episodes,
                String visibility
        ) {
            this(id, slug, type, title, description, categorySlug, tags, uploaderUserId, uploaderHandle,
                    uploaderName, uploaderRankTier, uploaderRankColor, durationSec, width, height, orientation,
                    posterUrl, previewUrl, viewCount, likeCount, dislikeCount, commentCount, viewsToday,
                    activeWatchers, publishedAt, episodes, visibility,
                    hasText(previewUrl) ? "READY" : "NONE", 0, null, "");
        }

        public PublicVideoView(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String uploaderHandle,
                String uploaderName,
                String uploaderRankTier,
                String uploaderRankColor,
                int durationSec,
                int width,
                int height,
                String orientation,
                String posterUrl,
                String previewUrl,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                long viewsToday,
                long activeWatchers,
                String publishedAt,
                List<EpisodeSummaryView> episodes
        ) {
            this(id, slug, type, title, description, categorySlug, tags, uploaderUserId, uploaderHandle,
                    uploaderName, uploaderRankTier, uploaderRankColor, durationSec, width, height, orientation,
                    posterUrl, previewUrl, viewCount, likeCount, dislikeCount, commentCount, viewsToday,
                    activeWatchers, publishedAt, episodes, "PUBLIC");
        }

        public PublicVideoView(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String uploaderHandle,
                String uploaderName,
                String uploaderRankTier,
                String uploaderRankColor,
                int durationSec,
                int width,
                int height,
                String orientation,
                String posterUrl,
                String previewUrl,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                long viewsToday,
                long activeWatchers,
                String publishedAt
        ) {
            this(id, slug, type, title, description, categorySlug, tags, uploaderUserId, uploaderHandle,
                    uploaderName, uploaderRankTier, uploaderRankColor, durationSec, width, height, orientation,
                    posterUrl, previewUrl, viewCount, likeCount, dislikeCount, commentCount, viewsToday,
                    activeWatchers, publishedAt, List.of(), "PUBLIC");
        }
    }

    public record VideoDetailView(
            PublicVideoView video,
            String viewerReaction,
            boolean favorited,
            int resumePositionSec
    ) {}

    public record CursorPageView<T>(
            List<T> items,
            String nextCursor,
            boolean hasMore,
            long total
    ) {}

    public record CommentView(
            long id,
            long videoId,
            String userId,
            String handle,
            String displayName,
            String rankTier,
            String rankColor,
            Long parentId,
            String body,
            String status,
            String createdAt,
            boolean vipActive,
            String communityRole
    ) {
        public CommentView {
            communityRole = hasText(communityRole) ? communityRole.trim().toLowerCase(Locale.ROOT) : "";
        }

        public CommentView(
                long id,
                long videoId,
                String userId,
                String handle,
                String displayName,
                String rankTier,
                String rankColor,
                Long parentId,
                String body,
                String status,
                String createdAt
        ) {
            this(id, videoId, userId, handle, displayName, rankTier, rankColor, parentId, body, status, createdAt, false, "");
        }
    }

    public record HistoryEntryView(
            long videoId,
            String slug,
            String type,
            String title,
            String posterUrl,
            int positionSec,
            int durationSec,
            String lastWatchedAt
    ) {}

    public record PinStatusView(boolean hasPin, String updatedAt) {}

    public record HeartbeatResult(long videoId, long activeWatchers, long viewCount, long viewsToday) {}

    public record ChannelSubscriptionResult(String creatorUserId, boolean subscribed, long subscriberCount) {}

    public record AnalyticsSeriesPoint(
            String label,
            long views,
            long watchMinutes,
            long tokens,
            long likes,
            long comments,
            long subscribers
    ) {}

    public record AnalyticsTopVideo(
            long videoId,
            String slug,
            String title,
            String type,
            String visibility,
            long views,
            long watchMinutes,
            long likes,
            long comments,
            String posterUrl
    ) {}

    public record AnalyticsSubscriberView(
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            String createdAt,
            boolean vipActive,
            String communityRole
    ) {
        public AnalyticsSubscriberView {
            communityRole = hasText(communityRole) ? communityRole.trim().toLowerCase(Locale.ROOT) : "";
        }

        public AnalyticsSubscriberView(
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                String createdAt
        ) {
            this(userId, handle, displayName, avatarUrl, createdAt, false, "");
        }
    }

    public record CreatorAnalyticsView(
            String range,
            long views,
            long watchMinutes,
            long tokens,
            long likes,
            long comments,
            long subscribers,
            long watchSeconds,
            List<AnalyticsSeriesPoint> currentSeries,
            List<AnalyticsSeriesPoint> previousSeries,
            List<AnalyticsTopVideo> topVideos,
            List<AnalyticsSubscriberView> recentSubscribers
    ) {}

    /** Du lieu metadata cong khai khong kem stream/anh goc phuc vu SEO & sitemap. */
    public record AdultSeoEntry(String slug, String title, String type, String updatedAt) {}

    /** Chi tiet metadata an toan cho crawler doc the title/description/JSON-LD phim 18+. */
    public record AdultSeoDetail(
            String slug,
            String title,
            String description,
            String type,
            List<String> tags,
            int durationSec,
            String publishedAt,
            String updatedAt
    ) {}

    /** Lay danh sach slug phim 18+ da duyet cho sitemap khi Admin bat cho phep index. */
    public List<AdultSeoEntry> listPublicSeoEntries(int limit) {
        AdultSettings settings = settingsService.getSettings();
        if (!settings.enabled()) return List.of();
        int safeLimit = Math.max(1, Math.min(1000, limit));
        return visiblePublishedVideos(settings).stream()
                .filter(v -> !"PRIVATE_AGE_18".equalsIgnoreCase(v.visibility()))
                .sorted(Comparator
                        .comparing(AdultDiscoveryService::publishedSortKey, Comparator.reverseOrder())
                        .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed()))
                .limit(safeLimit)
                .map(v -> new AdultSeoEntry(
                        v.slug(),
                        v.title(),
                        v.type(),
                        hasText(v.updatedAt()) ? v.updatedAt() : v.publishedAt()))
                .toList();
    }

    /** Doc metadata van ban an toan (khong chua stream hay anh nhay cam) phuc vu SEO trang chi tiet 18+. */
    public AdultSeoDetail findPublicSeoDetail(String slug) {
        AdultSettings settings = settingsService.getSettings();
        if (!settings.enabled() || !hasText(slug)) return null;
        return store.findVideoBySlug(slug.trim())
                .filter(v -> "PUBLISHED".equalsIgnoreCase(v.status()))
                .filter(v -> !"PRIVATE_AGE_18".equalsIgnoreCase(v.visibility()))
                .filter(v -> AdultPlaybackService.isVideoTypeEnabled(v.type(), settings))
                .map(v -> new AdultSeoDetail(
                        v.slug(),
                        v.title(),
                        v.description(),
                        v.type(),
                        v.tags() == null ? List.of() : v.tags(),
                        v.durationSec(),
                        v.publishedAt(),
                        hasText(v.updatedAt()) ? v.updatedAt() : v.publishedAt()))
                .orElse(null);
    }

    // ------------------------------------------------------------------ Discovery & Catalog

    public List<PublicVideoView> hero() {
        AdultSettings settings = settingsService.getSettings();
        Map<Long, Long> watchers = snapshotActiveWatchers();
        Map<Long, Long> todayViews = snapshotDailyViews(todayVnString());
        UploaderLookupContext ctx = buildUploaderLookupContext();
        return visiblePublishedVideos(settings).stream()
                .filter(v -> !"PRIVATE_AGE_18".equalsIgnoreCase(v.visibility()))
                .sorted(Comparator
                        .comparingLong((AdultVideoRecord v) -> v.viewCount() + v.likeCount() * 3L).reversed()
                        .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed()))
                .limit(6)
                .map(v -> toPublicView(v, watchers.getOrDefault(v.id(), 0L), todayViews.getOrDefault(v.id(), 0L), ctx))
                .toList();
    }

    public List<PublicVideoView> nowWatching() {
        AdultSettings settings = settingsService.getSettings();
        if (!settings.nowWatchingEnabled()) {
            throw new AdultStatusException(HttpStatus.NOT_FOUND, "NOW_WATCHING_DISABLED",
                    "Tính năng Đang được xem nhiều hiện đang tắt.");
        }
        return computeNowWatchingList(settings);
    }

    public List<PublicVideoView> topToday() {
        AdultSettings settings = settingsService.getSettings();
        if (!settings.topTodayEnabled()) {
            throw new AdultStatusException(HttpStatus.NOT_FOUND, "TOP_TODAY_DISABLED",
                    "Tính năng Top hôm nay hiện đang tắt.");
        }
        return computeTopTodayList(settings);
    }

    public List<PublicVideoView> newest(int limit) {
        int safeLimit = Math.max(1, Math.min(50, limit));
        AdultSettings settings = settingsService.getSettings();
        Map<Long, Long> watchers = snapshotActiveWatchers();
        Map<Long, Long> todayViews = snapshotDailyViews(todayVnString());
        UploaderLookupContext ctx = buildUploaderLookupContext();
        return visiblePublishedVideos(settings).stream()
                .filter(v -> !"PRIVATE_AGE_18".equalsIgnoreCase(v.visibility()))
                .sorted(Comparator
                        .comparing(AdultDiscoveryService::publishedSortKey, Comparator.reverseOrder())
                        .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed()))
                .limit(safeLimit)
                .map(v -> toPublicView(v, watchers.getOrDefault(v.id(), 0L), todayViews.getOrDefault(v.id(), 0L), ctx))
                .toList();
    }

    public CursorPageView<PublicVideoView> reelsFeed(String cursor, int limit) {
        AdultSettings settings = settingsService.getSettings();
        if (!settings.reelsEnabled()) {
            return new CursorPageView<>(List.of(), null, false, 0L);
        }
        return catalog("REELS", null, "new", null, cursor, limit);
    }

    public CursorPageView<PublicVideoView> catalog(
            String type, String category, String sort, String q, String cursor, int limit) {
        AdultSettings settings = settingsService.getSettings();
        int safeLimit = Math.max(1, Math.min(60, limit));
        int offset = parseOffsetCursor(cursor);

        String normType = hasText(type) ? normalizeVideoType(type) : "";
        if (hasText(type) && normType.isEmpty()) {
            return new CursorPageView<>(List.of(), null, false, 0L);
        }
        String normCat = hasText(category) ? category.trim().toLowerCase(Locale.ROOT) : "";
        if (!normCat.isEmpty()) {
            AdultCategoryRecord cat = store.findCategory(normCat).orElse(null);
            boolean isHentaiCat = cat != null
                    && ("hentai".equalsIgnoreCase(cat.slug()) || "HENTAI".equalsIgnoreCase(cat.scopeType()));
            if (cat == null || !cat.enabled() || (isHentaiCat && !settings.hentaiEnabled())) {
                return new CursorPageView<>(List.of(), null, false, 0L);
            }
        }
        String normQ = foldAsciiLower(q);
        String normSort = hasText(sort) ? sort.trim().toLowerCase(Locale.ROOT) : "new";

        Map<Long, Long> watchers = snapshotActiveWatchers();
        Map<Long, Long> todayViews = snapshotDailyViews(todayVnString());
        Map<Long, Long> weekViews = snapshotWeekViews();

        List<AdultVideoRecord> filtered = visiblePublishedVideos(settings).stream()
                .filter(v -> normType.isEmpty() || normType.equalsIgnoreCase(v.type()))
                .filter(v -> matchesCategory(v, normCat))
                .filter(v -> matchesSearch(v, normQ))
                .sorted(buildCatalogComparator(normSort, todayViews, weekViews))
                .toList();

        long total = filtered.size();
        if (offset >= filtered.size()) {
            return new CursorPageView<>(List.of(), null, false, total);
        }
        int to = Math.min(offset + safeLimit, filtered.size());
        UploaderLookupContext ctx = buildUploaderLookupContext();
        List<PublicVideoView> page = filtered.subList(offset, to).stream()
                .map(v -> toPublicView(v, watchers.getOrDefault(v.id(), 0L), todayViews.getOrDefault(v.id(), 0L), ctx))
                .toList();
        boolean hasMore = to < filtered.size();
        String nextCursor = hasMore ? String.valueOf(to) : null;
        return new CursorPageView<>(page, nextCursor, hasMore, total);
    }

    public VideoDetailView videoDetail(String slug, String userId) {
        AdultSettings settings = settingsService.getSettings();
        AdultVideoRecord video = store.findVideoBySlug(slug)
                .filter(v -> "PUBLISHED".equalsIgnoreCase(v.status()))
                .filter(v -> AdultPlaybackService.isVideoTypeEnabled(v.type(), settings))
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));

        long activeWatchers = snapshotActiveWatchers().getOrDefault(video.id(), 0L);
        long viewsToday = snapshotDailyViews(todayVnString()).getOrDefault(video.id(), 0L);
        PublicVideoView view = toPublicView(video, activeWatchers, viewsToday, buildUploaderLookupContext());

        var snap = store.snapshot();
        String reaction = null;
        boolean favorited = false;
        int resumePos = 0;

        if (hasText(userId)) {
            reaction = snap.reactions().stream()
                    .filter(r -> r.videoId() == video.id() && userId.equals(r.userId()))
                    .map(AdultVideoReactionRecord::reaction)
                    .findFirst()
                    .orElse(null);
            favorited = snap.favorites().stream()
                    .anyMatch(f -> f.videoId() == video.id() && userId.equals(f.userId()));
            resumePos = snap.watchHistory().stream()
                    .filter(h -> h.videoId() == video.id() && userId.equals(h.userId()))
                    .mapToInt(AdultWatchHistoryRecord::positionSec)
                    .findFirst()
                    .orElse(0);
        }

        return new VideoDetailView(view, reaction, favorited, resumePos);
    }

    // ------------------------------------------------------------------ Interactions & Presence

    public PublicVideoView setReaction(long videoId, String userId, String desiredReaction) {
        requirePublishedEnabledVideo(videoId);
        String now = nowIso();
        String today = todayVnString();
        String cleanDesired = desiredReaction == null ? null : desiredReaction.trim().toLowerCase(Locale.ROOT);

        record ReactionOutcome(AdultVideoRecord video, AdultDailyStatRecord dailyStat) {}

        ReactionOutcome outcome = store.write(m -> {
            AdultVideoRecord target = findPublishedVideoInMutable(m, videoId);
            String previous = null;
            int prevIdx = -1;
            for (int i = 0; i < m.reactions.size(); i++) {
                AdultVideoReactionRecord r = m.reactions.get(i);
                if (r.videoId() == videoId && userId.equals(r.userId())) {
                    previous = r.reaction();
                    prevIdx = i;
                    break;
                }
            }

            long likeDelta = 0;
            long dislikeDelta = 0;
            if (Objects.equals(previous, cleanDesired)) {
                return new ReactionOutcome(target, null);
            }
            if ("like".equals(previous)) likeDelta--;
            if ("dislike".equals(previous)) dislikeDelta--;
            if ("like".equals(cleanDesired)) likeDelta++;
            if ("dislike".equals(cleanDesired)) dislikeDelta++;

            if (cleanDesired == null) {
                if (prevIdx >= 0) m.reactions.remove(prevIdx);
            } else {
                AdultVideoReactionRecord nextRec = new AdultVideoReactionRecord(videoId, userId, cleanDesired, now);
                if (prevIdx >= 0) m.reactions.set(prevIdx, nextRec);
                else m.reactions.add(nextRec);
            }

            AdultVideoRecord updated = target.withCounters(
                    target.viewCount(),
                    target.likeCount() + likeDelta,
                    target.dislikeCount() + dislikeDelta,
                    target.commentCount(),
                    now
            );
            replaceVideoInMutable(m, updated);
            AdultDailyStatRecord dailyStat = likeDelta != 0
                    ? bumpDailyStatInMutable(m, today, videoId, 0L, likeDelta)
                    : null;
            return new ReactionOutcome(updated, dailyStat);
        });

        store.syncReactionToDb(videoId, userId, cleanDesired);
        store.syncVideoToDb(outcome.video());
        if (outcome.dailyStat() != null) {
            store.syncDailyStatToDb(outcome.dailyStat());
            broadcastAnalyticsTick(outcome.video().uploaderUserId(), "like", videoId);
        }
        invalidateLeaderboardCache();

        long watchers = snapshotActiveWatchers().getOrDefault(videoId, 0L);
        long viewsToday = snapshotDailyViews(today).getOrDefault(videoId, 0L);
        return toPublicView(outcome.video(), watchers, viewsToday, buildUploaderLookupContext());
    }

    public Map<String, Object> setFavorite(long videoId, String userId, boolean add) {
        requirePublishedEnabledVideo(videoId);
        String now = nowIso();
        boolean favorited = store.write(m -> {
            if (add) {
                boolean exists = m.favorites.stream()
                        .anyMatch(f -> f.videoId() == videoId && userId.equals(f.userId()));
                if (!exists) {
                    m.favorites.add(0, new AdultFavoriteRecord(userId, videoId, now));
                }
                return true;
            } else {
                m.favorites.removeIf(f -> f.videoId() == videoId && userId.equals(f.userId()));
                return false;
            }
        });
        return Map.of("videoId", videoId, "favorited", favorited);
    }

    public AdultWatchHistoryRecord recordProgress(long videoId, String userId, int positionSec, int durationSec) {
        AdultVideoRecord video = requirePublishedEnabledVideo(videoId);
        int safePos = Math.max(0, positionSec);
        int safeDur = durationSec > 0 ? durationSec : Math.max(0, video.durationSec());
        String now = nowIso();

        AdultWatchHistoryRecord saved = store.write(m -> {
            m.watchHistory.removeIf(h -> h.videoId() == videoId && userId.equals(h.userId()));
            AdultWatchHistoryRecord rec = new AdultWatchHistoryRecord(userId, videoId, safePos, safeDur, now);
            m.watchHistory.add(0, rec);

            // Giu toi da 100 muc lich su cho moi nguoi dung trong phan he 18+
            int countForUser = 0;
            for (int i = 0; i < m.watchHistory.size(); i++) {
                if (userId.equals(m.watchHistory.get(i).userId())) {
                    countForUser++;
                    if (countForUser > MAX_HISTORY_PER_USER) {
                        m.watchHistory.remove(i);
                        i--;
                    }
                }
            }
            return rec;
        });
        store.syncWatchHistoryToDb(saved);
        return saved;
    }

    public HeartbeatResult heartbeat(long videoId, String userId) {
        return heartbeat(videoId, userId, null);
    }

    public HeartbeatResult heartbeat(long videoId, String userId, Integer watchDeltaSec) {
        AdultVideoRecord video = requirePublishedEnabledVideo(videoId);
        long nowMs = System.currentTimeMillis();
        long activeWatchers = updatePresence(videoId, userId, nowMs);
        String today = todayVnString();
        long safeWatchSec = watchDeltaSec != null ? Math.max(1L, Math.min(120L, watchDeltaSec)) : 15L;

        // Dem luot xem moi neu chua ghi nhan trong cua so 15 phut
        String dedupKey = userId + ":" + videoId;
        Long prevSeenMs = viewDedupCache.get(dedupKey);
        boolean shouldCountView = prevSeenMs == null || (nowMs - prevSeenMs) >= VIEW_DEDUP_WINDOW_MS;
        long totalViews = video.viewCount();
        long viewsToday = snapshotDailyViews(today).getOrDefault(videoId, 0L);

        if (shouldCountView) {
            if (viewDedupCache.size() > 50_000) {
                viewDedupCache.entrySet().removeIf(e -> (nowMs - e.getValue()) >= VIEW_DEDUP_WINDOW_MS);
            }
            viewDedupCache.put(dedupKey, nowMs);
        }

        long rpmVnd = settingsService.getSettings().rpmVnd();
        long tokensDelta = shouldCountView && rpmVnd > 0 ? Math.max(1L, rpmVnd / 1000L) : 0L;
        String nowIso = nowIso();
        record ViewOutcome(AdultVideoRecord video, AdultDailyStatRecord stat) {}
        ViewOutcome out = store.writeDeferred(m -> {
            AdultVideoRecord cur = findPublishedVideoInMutable(m, videoId);
            AdultVideoRecord updated = cur;
            if (shouldCountView) {
                updated = cur.withCounters(
                        cur.viewCount() + 1L, cur.likeCount(), cur.dislikeCount(), cur.commentCount(), nowIso);
                replaceVideoInMutable(m, updated);
            }
            AdultDailyStatRecord stat = bumpDailyStatInMutable(
                    m, today, videoId, shouldCountView ? 1L : 0L, 0L, safeWatchSec, 0L, tokensDelta);
            return new ViewOutcome(updated, stat);
        });
        totalViews = out.video().viewCount();
        viewsToday = out.stat().views();
        if (shouldCountView) {
            store.syncVideoToDb(out.video());
            incrementRedisDailyViews(today, videoId);
            invalidateLeaderboardCache();
        }
        store.syncDailyStatToDb(out.stat());
        broadcastAnalyticsTick(out.video().uploaderUserId(), shouldCountView ? "view" : "watch", videoId);

        publishDiscoveryEventsThrottled();
        return new HeartbeatResult(videoId, activeWatchers, totalViews, viewsToday);
    }

    public SseEmitter subscribeEvents() {
        if (subscribers.size() >= MAX_SSE_SUBSCRIBERS) {
            throw new IllegalStateException("Kênh sự kiện Phim 18+ đang quá tải kết nối.");
        }
        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        subscribers.add(emitter);
        AtomicBoolean cleaned = new AtomicBoolean(false);
        Runnable cleanup = () -> {
            if (cleaned.compareAndSet(false, true)) {
                subscribers.remove(emitter);
            }
        };
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            completeQuietly(emitter);
            cleanup.run();
        });
        emitter.onError(ex -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("snapshot")
                    .data(buildDiscoveryEventPayload(), MediaType.APPLICATION_JSON));
        } catch (IOException | IllegalStateException ex) {
            cleanup.run();
            emitter.completeWithError(ex);
        }
        return emitter;
    }

    // ------------------------------------------------------------------ Comments

    public List<CommentView> listComments(long videoId) {
        requirePublishedEnabledVideo(videoId);
        return store.snapshot().comments().stream()
                .filter(c -> c.videoId() == videoId && "visible".equalsIgnoreCase(c.status()))
                .sorted(Comparator.comparingLong(AdultCommentRecord::id).reversed())
                .map(this::toCommentView)
                .toList();
    }

    public CommentView addComment(long videoId, String userId, Long parentId, String rawBody) {
        requirePublishedEnabledVideo(videoId);
        String body = cleanText(rawBody, 1000, "");
        if (body.isEmpty()) {
            throw new IllegalArgumentException("Nội dung bình luận không được để trống.");
        }

        List<BannedTermRecord> hits = matchBannedTerms(body, store.snapshot().bannedTerms());
        boolean hasBlock = hits.stream().anyMatch(t -> "block".equalsIgnoreCase(t.severity()));
        if (hasBlock) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "BANNED_TERM",
                    "Bình luận chứa từ khóa bị cấm.");
        }
        String status = hits.isEmpty() ? "visible" : "flagged";
        String now = nowIso();
        String today = todayVnString();

        record CommentOutcome(AdultCommentRecord comment, AdultVideoRecord video, AdultDailyStatRecord stat) {}

        CommentOutcome outcome = store.write(m -> {
            AdultVideoRecord target = findPublishedVideoInMutable(m, videoId);
            if (parentId != null) {
                boolean parentExists = m.comments.stream()
                        .anyMatch(c -> c.id() == parentId && c.videoId() == videoId
                                && !"deleted".equalsIgnoreCase(c.status()));
                if (!parentExists) {
                    throw new ResourceNotFoundException("PARENT_COMMENT_NOT_FOUND",
                            "Không tìm thấy bình luận cha.");
                }
            }
            long id = m.nextCommentId++;
            AdultCommentRecord created = new AdultCommentRecord(
                    id, videoId, userId, parentId, body, status, now, now);
            m.comments.add(created);

            AdultVideoRecord updatedVideo = target;
            AdultDailyStatRecord stat = null;
            if ("visible".equals(status)) {
                updatedVideo = target.withCounters(
                        target.viewCount(), target.likeCount(), target.dislikeCount(),
                        target.commentCount() + 1L, now);
                replaceVideoInMutable(m, updatedVideo);
                stat = bumpDailyStatInMutable(m, today, videoId, 0L, 0L, 0L, 1L, 0L);
            }
            return new CommentOutcome(created, updatedVideo, stat);
        });

        store.syncCommentToDb(outcome.comment());
        store.syncVideoToDb(outcome.video());
        if (outcome.stat() != null) {
            store.syncDailyStatToDb(outcome.stat());
            broadcastAnalyticsTick(outcome.video().uploaderUserId(), "comment", videoId);
        }
        return toCommentView(outcome.comment());
    }

    public void deleteComment(long commentId, String userId) {
        String now = nowIso();
        record DeleteOutcome(AdultCommentRecord comment, AdultVideoRecord video) {}

        DeleteOutcome outcome = store.write(m -> {
            for (int i = 0; i < m.comments.size(); i++) {
                AdultCommentRecord c = m.comments.get(i);
                if (c.id() != commentId || "deleted".equalsIgnoreCase(c.status())) {
                    continue;
                }
                if (!userId.equals(c.userId())) {
                    throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                            "Bạn không có quyền xóa bình luận của người khác.");
                }
                boolean wasVisible = "visible".equalsIgnoreCase(c.status());
                AdultCommentRecord deleted = c.withStatus("deleted", now);
                m.comments.set(i, deleted);

                AdultVideoRecord updatedVideo = null;
                if (wasVisible) {
                    for (int vi = 0; vi < m.videos.size(); vi++) {
                        AdultVideoRecord v = m.videos.get(vi);
                        if (v.id() == c.videoId()) {
                            updatedVideo = v.withCounters(
                                    v.viewCount(), v.likeCount(), v.dislikeCount(),
                                    Math.max(0L, v.commentCount() - 1L), now);
                            m.videos.set(vi, updatedVideo);
                            break;
                        }
                    }
                }
                return new DeleteOutcome(deleted, updatedVideo);
            }
            throw new ResourceNotFoundException("COMMENT_NOT_FOUND", "Không tìm thấy bình luận.");
        });

        store.syncCommentToDb(outcome.comment());
        if (outcome.video() != null) {
            store.syncVideoToDb(outcome.video());
        }
    }

    // ------------------------------------------------------------------ Me: History, Favorites & PIN

    public List<HistoryEntryView> listHistory(String userId) {
        var snap = store.snapshot();
        Map<Long, AdultVideoRecord> videosById = new HashMap<>();
        for (AdultVideoRecord v : snap.videos()) {
            if (!"DELETED".equalsIgnoreCase(v.status())) {
                videosById.put(v.id(), v);
            }
        }
        return snap.watchHistory().stream()
                .filter(h -> userId.equals(h.userId()))
                .filter(h -> videosById.containsKey(h.videoId()))
                .sorted(Comparator.comparing(AdultWatchHistoryRecord::lastWatchedAt,
                        Comparator.nullsLast(Comparator.reverseOrder())))
                .map(h -> {
                    AdultVideoRecord v = videosById.get(h.videoId());
                    String safePoster = isPublicAssetOrUrl(v.posterUrl()) ? v.posterUrl() : "";
                    return new HistoryEntryView(
                            v.id(), v.slug(), v.type(), v.title(), safePoster,
                            h.positionSec(), h.durationSec(), h.lastWatchedAt());
                })
                .toList();
    }

    public void deleteHistoryItem(String userId, long videoId) {
        boolean removed = store.write(m ->
                m.watchHistory.removeIf(h -> userId.equals(h.userId()) && h.videoId() == videoId));
        if (!removed) {
            throw new ResourceNotFoundException("HISTORY_NOT_FOUND", "Không tìm thấy mục lịch sử xem này.");
        }
    }

    public int clearHistory(String userId) {
        return store.write(m -> {
            int before = m.watchHistory.size();
            m.watchHistory.removeIf(h -> userId.equals(h.userId()));
            return before - m.watchHistory.size();
        });
    }

    public List<PublicVideoView> listFavorites(String userId) {
        AdultSettings settings = settingsService.getSettings();
        var snap = store.snapshot();
        Map<Long, AdultVideoRecord> publishedById = new HashMap<>();
        for (AdultVideoRecord v : visiblePublishedVideos(settings)) {
            publishedById.put(v.id(), v);
        }
        Map<Long, Long> watchers = snapshotActiveWatchers();
        Map<Long, Long> todayViews = snapshotDailyViews(todayVnString());
        UploaderLookupContext ctx = buildUploaderLookupContext();
        return snap.favorites().stream()
                .filter(f -> userId.equals(f.userId()))
                .map(f -> publishedById.get(f.videoId()))
                .filter(Objects::nonNull)
                .map(v -> toPublicView(v, watchers.getOrDefault(v.id(), 0L), todayViews.getOrDefault(v.id(), 0L), ctx))
                .toList();
    }

    public PinStatusView getPinStatus(String userId) {
        return store.snapshot().pinConfigs().stream()
                .filter(p -> userId.equals(p.userId()) && hasText(p.pinHash()))
                .findFirst()
                .map(p -> new PinStatusView(true, p.updatedAt()))
                .orElse(new PinStatusView(false, null));
    }

    public PinStatusView setPin(String userId, String rawPin) {
        String pin = validatePinFormat(rawPin);
        String hash = hashPin(pin);
        String now = nowIso();
        AdultPinConfigRecord saved = store.write(m -> {
            m.pinConfigs.removeIf(p -> userId.equals(p.userId()));
            AdultPinConfigRecord next = new AdultPinConfigRecord(userId, hash, now);
            m.pinConfigs.add(next);
            for (int i = 0; i < m.socialProfiles.size(); i++) {
                SocialProfileRecord sp = m.socialProfiles.get(i);
                if (userId.equals(sp.userId())) {
                    m.socialProfiles.set(i, sp.withAdultPinHash(hash, now));
                    break;
                }
            }
            return next;
        });
        return new PinStatusView(true, saved.updatedAt());
    }

    public boolean verifyPin(String userId, String rawPin) {
        String pin = validatePinFormat(rawPin);
        AdultPinConfigRecord cfg = store.snapshot().pinConfigs().stream()
                .filter(p -> userId.equals(p.userId()) && hasText(p.pinHash()))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("PIN_NOT_SET",
                        "Tài khoản chưa thiết lập mã PIN Phim 18+."));

        if (!verifyPinHash(pin, cfg.pinHash())) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "INVALID_PIN",
                    "Mã PIN không chính xác.");
        }
        return true;
    }

    public void clearPin(String userId, String rawPin) {
        verifyPin(userId, rawPin);
        String now = nowIso();
        store.write(m -> {
            m.pinConfigs.removeIf(p -> userId.equals(p.userId()));
            for (int i = 0; i < m.socialProfiles.size(); i++) {
                SocialProfileRecord sp = m.socialProfiles.get(i);
                if (userId.equals(sp.userId())) {
                    m.socialProfiles.set(i, sp.withAdultPinHash(null, now));
                    break;
                }
            }
            return null;
        });
    }

    // ------------------------------------------------------------------ Helpers

    private List<AdultVideoRecord> visiblePublishedVideos(AdultSettings settings) {
        return store.snapshot().videos().stream()
                .filter(v -> "PUBLISHED".equalsIgnoreCase(v.status()))
                .filter(v -> AdultPlaybackService.isVideoTypeEnabled(v.type(), settings))
                .toList();
    }

    private AdultVideoRecord requirePublishedEnabledVideo(long videoId) {
        AdultSettings settings = settingsService.getSettings();
        return store.findVideoById(videoId)
                .filter(v -> "PUBLISHED".equalsIgnoreCase(v.status()))
                .filter(v -> AdultPlaybackService.isVideoTypeEnabled(v.type(), settings))
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));
    }

    private List<PublicVideoView> computeNowWatchingList(AdultSettings settings) {
        Map<Long, Long> watchers = snapshotActiveWatchers();
        if (watchers.isEmpty()) {
            return List.of();
        }
        Map<Long, Long> todayViews = snapshotDailyViews(todayVnString());
        UploaderLookupContext ctx = buildUploaderLookupContext();
        return visiblePublishedVideos(settings).stream()
                .filter(v -> !"PRIVATE_AGE_18".equalsIgnoreCase(v.visibility()))
                .filter(v -> watchers.getOrDefault(v.id(), 0L) > 0L)
                .sorted(Comparator
                        .comparingLong((AdultVideoRecord v) -> watchers.getOrDefault(v.id(), 0L)).reversed()
                        .thenComparing(Comparator.comparingLong(AdultVideoRecord::viewCount).reversed()))
                .limit(20)
                .map(v -> toPublicView(v, watchers.getOrDefault(v.id(), 0L), todayViews.getOrDefault(v.id(), 0L), ctx))
                .toList();
    }

    private List<PublicVideoView> computeTopTodayList(AdultSettings settings) {
        Map<Long, Long> watchers = snapshotActiveWatchers();
        Map<Long, Long> todayViews = snapshotDailyViews(todayVnString());
        UploaderLookupContext ctx = buildUploaderLookupContext();
        return visiblePublishedVideos(settings).stream()
                .filter(v -> !"PRIVATE_AGE_18".equalsIgnoreCase(v.visibility()))
                .sorted(Comparator
                        .comparingLong((AdultVideoRecord v) -> todayViews.getOrDefault(v.id(), 0L)).reversed()
                        .thenComparing(Comparator.comparingLong(AdultVideoRecord::viewCount).reversed())
                        .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed()))
                .limit(20)
                .map(v -> toPublicView(v, watchers.getOrDefault(v.id(), 0L), todayViews.getOrDefault(v.id(), 0L), ctx))
                .toList();
    }

    private long updatePresence(long videoId, String userId, long nowMs) {
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            try {
                String videoKey = "adult:presence:" + videoId;
                redis.opsForZSet().add(videoKey, userId, nowMs);
                redis.opsForZSet().removeRangeByScore(videoKey, 0, nowMs - PRESENCE_TTL_MS);
                redis.expire(videoKey, Duration.ofSeconds(120));
                Long count = redis.opsForZSet().zCard(videoKey);
                long active = count != null ? Math.max(1L, count) : 1L;
                redis.opsForZSet().add("adult:presence", String.valueOf(videoId), active);
                redis.expire("adult:presence", Duration.ofSeconds(120));
                return active;
            } catch (Exception ex) {
                log.warn("[adult-presence] Redis ZSET loi, dung bo nho cuc bo: {}", ex.getMessage());
            }
        }
        return inMemoryPresence.compute(videoId, (k, existing) -> {
            ConcurrentHashMap<String, Long> map = existing != null ? existing : new ConcurrentHashMap<>();
            map.put(userId, nowMs);
            map.entrySet().removeIf(e -> (nowMs - e.getValue()) > PRESENCE_TTL_MS);
            return map;
        }).size();
    }

    private Map<Long, Long> snapshotActiveWatchers() {
        long nowMs = System.currentTimeMillis();
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            try {
                Set<TypedTuple<String>> tuples = redis.opsForZSet().reverseRangeWithScores("adult:presence", 0, 49);
                Map<Long, Long> out = new LinkedHashMap<>();
                if (tuples != null && !tuples.isEmpty()) {
                    List<Long> videoIds = new ArrayList<>(tuples.size());
                    for (TypedTuple<String> t : tuples) {
                        if (t.getValue() == null) continue;
                        try {
                            videoIds.add(Long.parseLong(t.getValue()));
                        } catch (NumberFormatException ignored) {}
                    }
                    if (!videoIds.isEmpty()) {
                        long cutoff = nowMs - PRESENCE_TTL_MS;
                        List<Object> pipeResults = redis.executePipelined(new SessionCallback<Object>() {
                            @Override
                            @SuppressWarnings("unchecked")
                            public Object execute(RedisOperations operations) {
                                for (Long vid : videoIds) {
                                    String videoKey = "adult:presence:" + vid;
                                    operations.opsForZSet().removeRangeByScore(videoKey, 0, cutoff);
                                    operations.opsForZSet().zCard(videoKey);
                                }
                                return null;
                            }
                        });
                        if (pipeResults != null) {
                            List<String> staleMembers = new ArrayList<>();
                            for (int i = 0; i < videoIds.size(); i++) {
                                int cardIdx = i * 2 + 1;
                                Object rawCard = cardIdx < pipeResults.size() ? pipeResults.get(cardIdx) : null;
                                long card = rawCard instanceof Number n ? n.longValue() : 0L;
                                long vid = videoIds.get(i);
                                if (card > 0L) {
                                    out.put(vid, card);
                                } else {
                                    staleMembers.add(String.valueOf(vid));
                                }
                            }
                            if (!staleMembers.isEmpty()) {
                                redis.opsForZSet().remove("adult:presence", staleMembers.toArray());
                            }
                        }
                    }
                }
                return out;
            } catch (Exception ex) {
                log.warn("[adult-presence] Doc Redis ZSET loi, dung bo nho cuc bo: {}", ex.getMessage());
            }
        }

        Map<Long, Long> out = new LinkedHashMap<>();
        inMemoryPresence.forEach((vid, users) -> {
            users.entrySet().removeIf(e -> (nowMs - e.getValue()) > PRESENCE_TTL_MS);
            if (users.isEmpty()) {
                inMemoryPresence.computeIfPresent(vid, (k, cur) -> cur.isEmpty() ? null : cur);
            } else {
                out.put(vid, (long) users.size());
            }
        });
        return out;
    }

    private void incrementRedisDailyViews(String dateStr, long videoId) {
        StringRedisTemplate redis = redisTemplate();
        if (redis == null) return;
        try {
            String key = "adult:views:today:" + dateStr;
            redis.opsForHash().increment(key, String.valueOf(videoId), 1L);
            redis.expire(key, Duration.ofHours(48));
        } catch (Exception ex) {
            log.debug("[adult-views] Redis increment tam loi: {}", ex.getMessage());
        }
    }

    private Map<Long, Long> snapshotDailyViews(String dateStr) {
        Map<Long, Long> out = new HashMap<>();
        for (AdultDailyStatRecord s : store.snapshot().dailyStats()) {
            if (dateStr.equals(s.statDate())) {
                out.put(s.videoId(), s.views());
            }
        }
        StringRedisTemplate redis = redisTemplate();
        if (redis != null) {
            try {
                Map<Object, Object> entries = redis.opsForHash().entries("adult:views:today:" + dateStr);
                for (Map.Entry<Object, Object> e : entries.entrySet()) {
                    try {
                        long vid = Long.parseLong(String.valueOf(e.getKey()));
                        long cnt = Long.parseLong(String.valueOf(e.getValue()));
                        out.merge(vid, cnt, Math::max);
                    } catch (NumberFormatException ignored) {}
                }
            } catch (Exception ex) {
                log.debug("[adult-views] Redis read tam loi: {}", ex.getMessage());
            }
        }
        return out;
    }

    private Map<Long, Long> snapshotWeekViews() {
        LocalDate today = LocalDate.now(VN_ZONE);
        Set<String> dates = new HashSet<>();
        for (int i = 0; i < 7; i++) {
            dates.add(today.minusDays(i).toString());
        }
        Map<Long, Long> out = new HashMap<>();
        for (AdultDailyStatRecord s : store.snapshot().dailyStats()) {
            if (dates.contains(s.statDate())) {
                out.merge(s.videoId(), s.views(), Long::sum);
            }
        }
        return out;
    }

    private void publishDiscoveryEventsThrottled() {
        if (subscribers.isEmpty()) return;
        long now = System.currentTimeMillis();
        long prev = lastSsePublishMs.get();
        if (now - prev < SSE_THROTTLE_MS || !lastSsePublishMs.compareAndSet(prev, now)) {
            return;
        }
        AdultSettings settings = settingsService.getSettings();
        if (settings.nowWatchingEnabled()) {
            broadcastEvent("now-watching", computeNowWatchingList(settings));
        }
        if (settings.topTodayEnabled()) {
            broadcastEvent("top-today", computeTopTodayList(settings));
        }
    }

    private Map<String, Object> buildDiscoveryEventPayload() {
        AdultSettings settings = settingsService.getSettings();
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("nowWatching", settings.nowWatchingEnabled() ? computeNowWatchingList(settings) : List.of());
        payload.put("topToday", settings.topTodayEnabled() ? computeTopTodayList(settings) : List.of());
        payload.put("nowWatchingEnabled", settings.nowWatchingEnabled());
        payload.put("topTodayEnabled", settings.topTodayEnabled());
        payload.put("serverNowMs", System.currentTimeMillis());
        return payload;
    }

    private void broadcastEvent(String name, Object data) {
        for (SseEmitter emitter : subscribers) {
            try {
                emitter.send(SseEmitter.event().name(name).data(data, MediaType.APPLICATION_JSON));
            } catch (IOException | IllegalStateException ex) {
                subscribers.remove(emitter);
                completeQuietly(emitter);
            }
        }
    }

    private void sendPingSafe() {
        if (subscribers.isEmpty()) return;
        broadcastEvent("ping", Map.of("ts", System.currentTimeMillis()));
    }

    private record UploaderLookupContext(
            Map<String, SocialProfileRecord> profilesByUser,
            Map<String, ViewerAuthService.ViewerAccount> accountsByUser,
            Map<String, Boolean> trustedByUser,
            AdultLeaderboardService leaderboard,
            Map<String, ContributorRankBadge> badgeCache,
            AdminUsersService adminUsers,
            Map<String, ViewerProfileExtras> extrasCache
    ) {}

    private ViewerProfileExtras resolveExtras(String userId, UploaderLookupContext ctx) {
        if (!hasText(userId) || ctx.adminUsers() == null) {
            return null;
        }
        return ctx.extrasCache().computeIfAbsent(userId, uid -> {
            try {
                return ctx.adminUsers().resolveProfileExtras(uid);
            } catch (Exception ex) {
                return null;
            }
        });
    }

    private ViewerProfileExtras resolveExtrasDirect(String userId) {
        if (!hasText(userId) || adminUsersProvider == null) {
            return null;
        }
        AdminUsersService svc = adminUsersProvider.getIfAvailable();
        if (svc == null) {
            return null;
        }
        try {
            return svc.resolveProfileExtras(userId);
        } catch (Exception ex) {
            return null;
        }
    }

    private boolean isModOrAdmin(String userId) {
        if (!hasText(userId)) {
            return false;
        }
        ViewerProfileExtras extras = resolveExtrasDirect(userId);
        return isModOrAdminRole(extras != null ? extras.communityRole() : null);
    }

    private static boolean isModOrAdminRole(String role) {
        if (!hasText(role)) return false;
        String clean = role.trim().toLowerCase(Locale.ROOT);
        return "mod".equals(clean) || "moderator".equals(clean) || "admin".equals(clean);
    }

    private UploaderLookupContext buildUploaderLookupContext() {
        var snap = store.snapshot();
        Map<String, SocialProfileRecord> profilesByUser = new HashMap<>();
        for (SocialProfileRecord sp : snap.socialProfiles()) {
            if (sp != null && hasText(sp.userId())) {
                profilesByUser.put(sp.userId(), sp);
            }
        }
        Map<String, ViewerAuthService.ViewerAccount> accountsByUser = new HashMap<>();
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth != null) {
            for (ViewerAuthService.ViewerAccount acc : auth.snapshotAccounts()) {
                if (acc != null && hasText(acc.id())) {
                    accountsByUser.put(acc.id(), acc);
                }
            }
        }
        Map<String, com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord> latestAppByUser = new HashMap<>();
        for (var app : snap.applications()) {
            if (app == null || !hasText(app.userId())) continue;
            var prev = latestAppByUser.get(app.userId());
            if (prev == null || app.id() > prev.id()) {
                latestAppByUser.put(app.userId(), app);
            }
        }
        Map<String, Boolean> trustedByUser = new HashMap<>();
        latestAppByUser.forEach((uid, app) ->
                trustedByUser.put(uid, "approved".equalsIgnoreCase(app.status()) && app.trusted()));
        AdultLeaderboardService lb = leaderboardProvider != null ? leaderboardProvider.getIfAvailable() : null;
        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        return new UploaderLookupContext(profilesByUser, accountsByUser, trustedByUser, lb, new HashMap<>(), adminUsers, new HashMap<>());
    }

    private PublicVideoView toPublicView(
            AdultVideoRecord v, long activeWatchers, long viewsToday, UploaderLookupContext ctx) {
        String handle = null;
        String uploaderName = null;
        String uploaderAvatarUrl = "";
        boolean trustedUploader = false;
        boolean vipActive = false;
        String communityRole = "";
        String rankTier = null;
        String rankColor = null;

        if (hasText(v.uploaderUserId()) && !"r2-sync".equals(v.uploaderUserId())) {
            String uid = v.uploaderUserId();
            SocialProfileRecord sp = ctx.profilesByUser().get(uid);
            if (sp != null && hasText(sp.handle())) {
                handle = sp.handle();
            }
            ViewerAuthService.ViewerAccount acc = ctx.accountsByUser().get(uid);
            if (acc != null) {
                uploaderName = acc.displayName();
                String av = acc.resolvedAvatarUrl();
                uploaderAvatarUrl = isPublicAssetOrUrl(av) ? av : "";
            }
            trustedUploader = Boolean.TRUE.equals(ctx.trustedByUser().get(uid));
            ViewerProfileExtras extras = resolveExtras(uid, ctx);
            if (extras != null) {
                vipActive = extras.vipActive();
                communityRole = hasText(extras.communityRole()) ? extras.communityRole().trim().toLowerCase(Locale.ROOT) : "";
            }
            if (ctx.leaderboard() != null) {
                ContributorRankBadge badge = ctx.badgeCache().containsKey(uid)
                        ? ctx.badgeCache().get(uid)
                        : ctx.badgeCache().computeIfAbsent(uid, ctx.leaderboard()::rankBadgeForUser);
                if (badge != null) {
                    rankTier = badge.tier();
                    rankColor = badge.color();
                }
            }
        }

        List<EpisodeSummaryView> episodeViews = v.episodes().stream()
                .map(ep -> new EpisodeSummaryView(ep.slug(), ep.name()))
                .toList();

        boolean isPrivateAge18 = "PRIVATE_AGE_18".equalsIgnoreCase(v.visibility());
        String pStatus = hasText(v.previewStatus())
                ? v.previewStatus().trim().toUpperCase(Locale.ROOT)
                : (hasText(v.previewUrl()) ? "READY" : "NONE");
        boolean suppressPreview = isPrivateAge18
                || "QUEUED".equals(pStatus)
                || "PROCESSING".equals(pStatus)
                || "FAILED".equals(pStatus);

        String resolvedPreviewUrl = "";
        String resolvedPreviewWebmUrl = "";
        if (!suppressPreview) {
            if (isPublicAssetOrUrl(v.previewUrl())) {
                resolvedPreviewUrl = v.previewUrl().trim();
                if (isPublicAssetOrUrl(v.previewWebmUrl())) {
                    resolvedPreviewWebmUrl = v.previewWebmUrl().trim();
                }
            } else if ("NONE".equals(pStatus)
                    && "r2_sync".equalsIgnoreCase(v.sourceKind())
                    && isPublicAssetOrUrl(v.hlsMasterUrl())) {
                // Fallback sang hlsMasterUrl cong khai cho the phim r2_sync 18+ khi NONE va chua co previewUrl; khong lo PRIVATE_AGE_18.
                resolvedPreviewUrl = v.hlsMasterUrl().trim();
            }
        }
        int resolvedPreviewDurMs = hasText(resolvedPreviewUrl) ? Math.max(0, v.previewDurationMs()) : 0;
        String resolvedPreviewUpdatedAt = isPrivateAge18 ? null : v.previewUpdatedAt();

        return new PublicVideoView(
                v.id(), v.slug(), v.type(), v.title(), v.description(), v.categorySlug(), v.tags(),
                v.uploaderUserId(), handle, uploaderName, rankTier, rankColor,
                v.durationSec(), v.width(), v.height(), v.orientation(),
                isPublicAssetOrUrl(v.posterUrl()) ? v.posterUrl() : "",
                resolvedPreviewUrl,
                v.viewCount(), v.likeCount(), v.dislikeCount(), v.commentCount(),
                viewsToday, activeWatchers,
                hasText(v.publishedAt()) ? v.publishedAt() : v.createdAt(),
                episodeViews,
                v.visibility(),
                isPrivateAge18 ? "NONE" : pStatus,
                resolvedPreviewDurMs,
                resolvedPreviewUpdatedAt,
                resolvedPreviewWebmUrl,
                uploaderAvatarUrl,
                trustedUploader,
                vipActive,
                communityRole
        );
    }

    private CommentView toCommentView(AdultCommentRecord c) {
        String handle = null;
        String displayName = "Thành viên";
        SocialProfileRecord sp = store.snapshot().socialProfiles().stream()
                .filter(p -> c.userId().equals(p.userId()))
                .findFirst().orElse(null);
        if (sp != null && hasText(sp.handle())) {
            handle = sp.handle();
        }
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth != null) {
            displayName = auth.snapshotAccounts().stream()
                    .filter(a -> c.userId().equals(a.id()))
                    .map(ViewerAuthService.ViewerAccount::displayName)
                    .findFirst().orElse(displayName);
        }
        String rankTier = null;
        String rankColor = null;
        AdultLeaderboardService lb = leaderboardProvider != null ? leaderboardProvider.getIfAvailable() : null;
        if (lb != null) {
            ContributorRankBadge badge = lb.rankBadgeForUser(c.userId());
            if (badge != null) {
                rankTier = badge.tier();
                rankColor = badge.color();
            }
        }
        ViewerProfileExtras extras = resolveExtrasDirect(c.userId());
        boolean vipActive = extras != null && extras.vipActive();
        String communityRole = extras != null && hasText(extras.communityRole())
                ? extras.communityRole().trim().toLowerCase(Locale.ROOT)
                : "";
        return new CommentView(
                c.id(), c.videoId(), c.userId(), handle, displayName, rankTier, rankColor,
                c.parentId(), c.body(), c.status(), c.createdAt(), vipActive, communityRole
        );
    }

    private static Comparator<AdultVideoRecord> buildCatalogComparator(
            String sort, Map<Long, Long> todayViews, Map<Long, Long> weekViews) {
        return switch (sort) {
            case "views_today" -> Comparator
                    .comparingLong((AdultVideoRecord v) -> todayViews.getOrDefault(v.id(), 0L)).reversed()
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::viewCount).reversed())
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed());
            case "views_week" -> Comparator
                    .comparingLong((AdultVideoRecord v) -> weekViews.getOrDefault(v.id(), 0L)).reversed()
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::viewCount).reversed())
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed());
            case "views_all", "views" -> Comparator
                    .comparingLong(AdultVideoRecord::viewCount).reversed()
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed());
            case "likes" -> Comparator
                    .comparingLong(AdultVideoRecord::likeCount).reversed()
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed());
            case "duration" -> Comparator
                    .comparingInt(AdultVideoRecord::durationSec).reversed()
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed());
            default -> Comparator
                    .comparing(AdultDiscoveryService::publishedSortKey, Comparator.reverseOrder())
                    .thenComparing(Comparator.comparingLong(AdultVideoRecord::id).reversed());
        };
    }

    private static boolean matchesCategory(AdultVideoRecord v, String normCat) {
        if (normCat.isEmpty()) return true;
        if (normCat.equalsIgnoreCase(v.categorySlug())) return true;
        for (String tag : v.tags()) {
            if (normCat.equalsIgnoreCase(tag)) return true;
        }
        return false;
    }

    private static boolean matchesSearch(AdultVideoRecord v, String normQ) {
        if (normQ.isEmpty()) return true;
        if (foldAsciiLower(v.title()).contains(normQ)) return true;
        if (foldAsciiLower(v.description()).contains(normQ)) return true;
        if (foldAsciiLower(v.slug()).contains(normQ)) return true;
        for (String tag : v.tags()) {
            if (foldAsciiLower(tag).contains(normQ)) return true;
        }
        return false;
    }

    private static String publishedSortKey(AdultVideoRecord v) {
        return hasText(v.publishedAt()) ? v.publishedAt() : (v.createdAt() == null ? "" : v.createdAt());
    }

    private static int parseOffsetCursor(String cursor) {
        if (!hasText(cursor)) return 0;
        try {
            return Math.max(0, Integer.parseInt(cursor.trim()));
        } catch (NumberFormatException ex) {
            return 0;
        }
    }

    private static boolean isPublicAssetOrUrl(String url) {
        if (!hasText(url)) return false;
        String trimmed = url.trim();
        return !trimmed.startsWith("adult-private/") && !trimmed.contains("/adult-private/");
    }

    private AdultVideoRecord findPublishedVideoInMutable(AdultWarehouseStore.MutableState m, long videoId) {
        AdultSettings settings = settingsService.getSettings();
        for (AdultVideoRecord v : m.videos) {
            if (v.id() == videoId && "PUBLISHED".equalsIgnoreCase(v.status())
                    && AdultPlaybackService.isVideoTypeEnabled(v.type(), settings)) {
                return v;
            }
        }
        throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
    }

    private static void replaceVideoInMutable(AdultWarehouseStore.MutableState m, AdultVideoRecord updated) {
        for (int i = 0; i < m.videos.size(); i++) {
            if (m.videos.get(i).id() == updated.id()) {
                m.videos.set(i, updated);
                return;
            }
        }
    }

    private static AdultDailyStatRecord bumpDailyStatInMutable(
            AdultWarehouseStore.MutableState m, String statDate, long videoId, long viewDelta, long likeDelta) {
        return bumpDailyStatInMutable(m, statDate, videoId, viewDelta, likeDelta, 0L, 0L, 0L);
    }

    private static AdultDailyStatRecord bumpDailyStatInMutable(
            AdultWarehouseStore.MutableState m,
            String statDate,
            long videoId,
            long viewDelta,
            long likeDelta,
            long watchSecDelta,
            long commentDelta,
            long tokenDelta
    ) {
        for (int i = 0; i < m.dailyStats.size(); i++) {
            AdultDailyStatRecord cur = m.dailyStats.get(i);
            if (statDate.equals(cur.statDate()) && cur.videoId() == videoId) {
                AdultDailyStatRecord next = new AdultDailyStatRecord(
                        statDate, videoId,
                        Math.max(0L, cur.views() + viewDelta),
                        Math.max(0L, cur.likes() + likeDelta),
                        Math.max(0L, cur.watchSeconds() + watchSecDelta),
                        Math.max(0L, cur.comments() + commentDelta),
                        Math.max(0L, cur.tokensEarned() + tokenDelta));
                m.dailyStats.set(i, next);
                return next;
            }
        }
        AdultDailyStatRecord created = new AdultDailyStatRecord(
                statDate, videoId,
                Math.max(0L, viewDelta),
                Math.max(0L, likeDelta),
                Math.max(0L, watchSecDelta),
                Math.max(0L, commentDelta),
                Math.max(0L, tokenDelta));
        m.dailyStats.add(created);
        return created;
    }

    // Day su kien realtime analytics_tick qua SSE khi chi so kenh creator thay doi (khong kem videoId rieng tu)
    private void broadcastAnalyticsTick(String creatorUserId, String kind, long videoId) {
        if (!hasText(creatorUserId) || subscribers.isEmpty()) {
            return;
        }
        broadcastEvent("analytics_tick", Map.of(
                "creatorUserId", creatorUserId,
                "kind", kind != null ? kind : "update",
                "ts", System.currentTimeMillis()
        ));
    }

    // ------------------------------------------------------------------ Channel Subscriptions & Creator Analytics

    public ChannelSubscriptionResult toggleChannelSubscription(
            String subscriberUserId,
            String handleOrUserId,
            Boolean desiredSubscribed
    ) {
        if (!hasText(subscriberUserId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        String creatorUserId = resolveCreatorUserId(handleOrUserId);
        if (!hasText(creatorUserId)) {
            throw new ResourceNotFoundException("CHANNEL_NOT_FOUND", "Không tìm thấy kênh người đóng góp.");
        }
        if (subscriberUserId.equals(creatorUserId)) {
            throw new IllegalArgumentException("Không thể tự theo dõi kênh của chính mình.");
        }
        String now = nowIso();
        ChannelSubscriptionResult result = store.write(m -> {
            int existingIdx = -1;
            for (int i = 0; i < m.channelSubscriptions.size(); i++) {
                ChannelSubscriptionRecord sub = m.channelSubscriptions.get(i);
                if (subscriberUserId.equals(sub.subscriberUserId()) && creatorUserId.equals(sub.creatorUserId())) {
                    existingIdx = i;
                    break;
                }
            }
            boolean currentlySubscribed = existingIdx >= 0;
            boolean nextSubscribed = desiredSubscribed != null ? desiredSubscribed : !currentlySubscribed;
            if (nextSubscribed && !currentlySubscribed) {
                m.channelSubscriptions.add(new ChannelSubscriptionRecord(subscriberUserId, creatorUserId, now));
            } else if (!nextSubscribed && currentlySubscribed) {
                m.channelSubscriptions.remove(existingIdx);
            }
            long count = m.channelSubscriptions.stream()
                    .filter(s -> creatorUserId.equals(s.creatorUserId()))
                    .count();
            return new ChannelSubscriptionResult(creatorUserId, nextSubscribed, count);
        });
        broadcastAnalyticsTick(creatorUserId, "subscribe", 0L);
        return result;
    }

    public boolean isSubscribed(String subscriberUserId, String creatorUserId) {
        if (!hasText(subscriberUserId) || !hasText(creatorUserId)) {
            return false;
        }
        return store.snapshot().channelSubscriptions().stream()
                .anyMatch(s -> subscriberUserId.equals(s.subscriberUserId()) && creatorUserId.equals(s.creatorUserId()));
    }

    public long countSubscribers(String creatorUserId) {
        if (!hasText(creatorUserId)) {
            return 0L;
        }
        return store.snapshot().channelSubscriptions().stream()
                .filter(s -> creatorUserId.equals(s.creatorUserId()))
                .count();
    }

    public CreatorAnalyticsView getCreatorAnalytics(String userId, String rawRange, String q) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        String range = normalizeAnalyticsRange(rawRange);
        LocalDate today = LocalDate.now(VN_ZONE);

        List<String> currentLabels = new ArrayList<>();
        List<String> previousLabels = new ArrayList<>();
        boolean monthly = "365d".equals(range);
        if (monthly) {
            YearMonth curYm = YearMonth.from(today);
            for (int i = 11; i >= 0; i--) {
                currentLabels.add(curYm.minusMonths(i).toString());
            }
            YearMonth prevYm = curYm.minusMonths(12);
            for (int i = 11; i >= 0; i--) {
                previousLabels.add(prevYm.minusMonths(i).toString());
            }
        } else {
            int days = "today".equals(range) ? 1 : ("30d".equals(range) ? 30 : 7);
            for (int i = days - 1; i >= 0; i--) {
                currentLabels.add(today.minusDays(i).toString());
            }
            LocalDate prevEnd = today.minusDays(days);
            for (int i = days - 1; i >= 0; i--) {
                previousLabels.add(prevEnd.minusDays(i).toString());
            }
        }

        AdultWarehouseStore.PersistedAdultState snap = store.snapshot();
        Map<Long, AdultVideoRecord> myVideos = new LinkedHashMap<>();
        for (AdultVideoRecord v : snap.videos()) {
            if (userId.equals(v.uploaderUserId()) && !"DELETED".equalsIgnoreCase(v.status())) {
                myVideos.put(v.id(), v);
            }
        }

        Map<String, long[]> curBuckets = initAnalyticsBuckets(currentLabels);
        Map<String, long[]> prevBuckets = initAnalyticsBuckets(previousLabels);
        Map<Long, long[]> videoStats = new HashMap<>();

        // Index: [0]=views, [1]=watchSeconds, [2]=tokens, [3]=likes, [4]=comments, [5]=subscribers
        for (AdultDailyStatRecord st : snap.dailyStats()) {
            if (!myVideos.containsKey(st.videoId()) || !hasText(st.statDate())) {
                continue;
            }
            String bucket = monthly && st.statDate().length() >= 7 ? st.statDate().substring(0, 7) : st.statDate();
            long[] cb = curBuckets.get(bucket);
            if (cb != null) {
                cb[0] += st.views();
                cb[1] += st.watchSeconds();
                cb[2] += st.tokensEarned();
                cb[3] += st.likes();
                cb[4] += st.comments();
                long[] vs = videoStats.computeIfAbsent(st.videoId(), k -> new long[5]);
                vs[0] += st.views();
                vs[1] += st.watchSeconds();
                vs[2] += st.tokensEarned();
                vs[3] += st.likes();
                vs[4] += st.comments();
            } else {
                long[] pb = prevBuckets.get(bucket);
                if (pb != null) {
                    pb[0] += st.views();
                    pb[1] += st.watchSeconds();
                    pb[2] += st.tokensEarned();
                    pb[3] += st.likes();
                    pb[4] += st.comments();
                }
            }
        }

        List<ChannelSubscriptionRecord> mySubs = snap.channelSubscriptions().stream()
                .filter(s -> userId.equals(s.creatorUserId()))
                .sorted(Comparator.comparing((ChannelSubscriptionRecord s) -> s.createdAt() != null ? s.createdAt() : "").reversed())
                .toList();
        for (ChannelSubscriptionRecord sub : mySubs) {
            String bucket = parseVnBucket(sub.createdAt(), monthly);
            if (bucket == null) continue;
            long[] cb = curBuckets.get(bucket);
            if (cb != null) {
                cb[5] += 1L;
            } else {
                long[] pb = prevBuckets.get(bucket);
                if (pb != null) {
                    pb[5] += 1L;
                }
            }
        }

        long totalViews = 0L;
        long totalWatchSeconds = 0L;
        long totalTokens = 0L;
        long totalLikes = 0L;
        long totalComments = 0L;
        long totalSubscribers = 0L;
        List<AnalyticsSeriesPoint> currentSeries = new ArrayList<>(currentLabels.size());
        for (String label : currentLabels) {
            long[] b = curBuckets.get(label);
            totalViews += b[0];
            totalWatchSeconds += b[1];
            totalTokens += b[2];
            totalLikes += b[3];
            totalComments += b[4];
            totalSubscribers += b[5];
            currentSeries.add(new AnalyticsSeriesPoint(
                    label, b[0], b[1] / 60L, b[2], b[3], b[4], b[5]));
        }

        List<AnalyticsSeriesPoint> previousSeries = new ArrayList<>(previousLabels.size());
        for (String label : previousLabels) {
            long[] b = prevBuckets.get(label);
            previousSeries.add(new AnalyticsSeriesPoint(
                    label, b[0], b[1] / 60L, b[2], b[3], b[4], b[5]));
        }

        List<AnalyticsTopVideo> topVideos = myVideos.values().stream()
                .sorted(Comparator
                        .comparingLong((AdultVideoRecord v) -> videoStats.getOrDefault(v.id(), new long[5])[0])
                        .thenComparingLong(AdultVideoRecord::viewCount)
                        .reversed())
                .limit(10)
                .map(v -> {
                    long[] vs = videoStats.getOrDefault(v.id(), new long[5]);
                    long views = vs[0];
                    long watchMin = vs[1] / 60L;
                    long likes = vs[3];
                    long comments = vs[4];
                    return new AnalyticsTopVideo(
                            v.id(), v.slug(), v.title(), v.type(), v.visibility(),
                            views, watchMin, likes, comments,
                            isPublicAssetOrUrl(v.posterUrl()) ? v.posterUrl() : "");
                })
                .toList();

        String normQ = foldAsciiLower(q);
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        Map<String, SocialProfileRecord> profileByUid = new HashMap<>();
        for (SocialProfileRecord sp : snap.socialProfiles()) {
            profileByUid.put(sp.userId(), sp);
        }
        List<AnalyticsSubscriberView> recentSubscribers = new ArrayList<>();
        for (ChannelSubscriptionRecord sub : mySubs) {
            SocialProfileRecord sp = profileByUid.get(sub.subscriberUserId());
            String handle = sp != null ? sp.handle() : "";
            ViewerAuthService.ViewerAccount acc = auth != null ? auth.findAccountById(sub.subscriberUserId()) : null;
            String displayName = acc != null && hasText(acc.displayName()) ? acc.displayName() : "Thành viên";
            String avatarUrl = acc != null && hasText(acc.resolvedAvatarUrl()) ? acc.resolvedAvatarUrl() : "";
            if (!normQ.isEmpty()
                    && !foldAsciiLower(displayName).contains(normQ)
                    && !foldAsciiLower(handle).contains(normQ)
                    && !foldAsciiLower(sub.subscriberUserId()).contains(normQ)) {
                continue;
            }
            ViewerProfileExtras subExtras = resolveExtrasDirect(sub.subscriberUserId());
            boolean subVip = subExtras != null && subExtras.vipActive();
            String subRole = subExtras != null && hasText(subExtras.communityRole())
                    ? subExtras.communityRole().trim().toLowerCase(Locale.ROOT)
                    : "";
            recentSubscribers.add(new AnalyticsSubscriberView(
                    sub.subscriberUserId(), handle, displayName, avatarUrl, sub.createdAt(), subVip, subRole));
            if (recentSubscribers.size() >= 50) {
                break;
            }
        }

        return new CreatorAnalyticsView(
                range,
                totalViews,
                totalWatchSeconds / 60L,
                totalTokens,
                totalLikes,
                totalComments,
                totalSubscribers,
                totalWatchSeconds,
                List.copyOf(currentSeries),
                List.copyOf(previousSeries),
                topVideos,
                List.copyOf(recentSubscribers)
        );
    }

    private String resolveCreatorUserId(String handleOrUserId) {
        if (!hasText(handleOrUserId)) {
            return null;
        }
        String trimmed = handleOrUserId.trim();
        String lower = trimmed.toLowerCase(Locale.ROOT);
        for (SocialProfileRecord sp : store.snapshot().socialProfiles()) {
            if (lower.equalsIgnoreCase(sp.handle()) || trimmed.equals(sp.userId())) {
                return sp.userId();
            }
        }
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth != null) {
            ViewerAuthService.ViewerAccount acc = auth.findAccountById(trimmed);
            if (acc != null) {
                return acc.id();
            }
        }
        return null;
    }

    private static String normalizeAnalyticsRange(String raw) {
        if (!hasText(raw)) return "7d";
        String low = raw.trim().toLowerCase(Locale.ROOT);
        return switch (low) {
            case "today", "1d" -> "today";
            case "30d" -> "30d";
            case "365d", "1y" -> "365d";
            default -> "7d";
        };
    }

    private static Map<String, long[]> initAnalyticsBuckets(List<String> labels) {
        Map<String, long[]> map = new LinkedHashMap<>();
        for (String label : labels) {
            map.put(label, new long[6]);
        }
        return map;
    }

    private static String parseVnBucket(String iso, boolean monthly) {
        if (!hasText(iso)) return null;
        try {
            LocalDate date = Instant.parse(iso.trim()).atZone(VN_ZONE).toLocalDate();
            return monthly ? YearMonth.from(date).toString() : date.toString();
        } catch (Exception ex) {
            return null;
        }
    }

    private static String validatePinFormat(String rawPin) {
        if (rawPin == null || !PIN_PATTERN.matcher(rawPin.trim()).matches()) {
            throw new IllegalArgumentException("Mã PIN phải gồm từ 4 đến 6 chữ số.");
        }
        return rawPin.trim();
    }

    private String hashPin(String pin) {
        byte[] salt = new byte[16];
        secureRandom.nextBytes(salt);
        byte[] derived = pbkdf2(pin, salt);
        return "pbkdf2$"
                + Base64.getEncoder().encodeToString(salt) + "$"
                + Base64.getEncoder().encodeToString(derived);
    }

    private static boolean verifyPinHash(String pin, String stored) {
        if (!hasText(stored)) return false;
        String[] parts = stored.split("\\$", -1);
        if (parts.length != 3 || !"pbkdf2".equals(parts[0])) {
            return false;
        }
        try {
            byte[] salt = Base64.getDecoder().decode(parts[1]);
            byte[] expected = Base64.getDecoder().decode(parts[2]);
            byte[] actual = pbkdf2(pin, salt);
            return MessageDigest.isEqual(expected, actual);
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private static byte[] pbkdf2(String pin, byte[] salt) {
        try {
            PBEKeySpec spec = new PBEKeySpec(pin.toCharArray(), salt, PIN_PBKDF2_ITERATIONS, PIN_PBKDF2_BITS);
            return SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).getEncoded();
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Lỗi băm mã PIN.", ex);
        }
    }

    private static String todayVnString() {
        return LocalDate.now(VN_ZONE).toString();
    }

    private StringRedisTemplate redisTemplate() {
        return redisProvider != null ? redisProvider.getIfAvailable() : null;
    }

    private void invalidateLeaderboardCache() {
        AdultLeaderboardService lb = leaderboardProvider != null ? leaderboardProvider.getIfAvailable() : null;
        if (lb != null) {
            lb.invalidateCache();
        }
    }

    private static void completeQuietly(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (Exception ignored) {}
    }

    // ------------------------------------------------------------------ Community Posts, Media & Comments

    @JsonIgnoreProperties(ignoreUnknown = true)
    private record CommunityCommentsState(
            long nextId,
            List<AdultCommunityCommentRecord> comments
    ) {
        private CommunityCommentsState {
            nextId = Math.max(1L, nextId);
            comments = comments == null ? List.of() : List.copyOf(comments);
        }

        @JsonCreator
        private static CommunityCommentsState fromJson(
                @JsonProperty("nextId") Long nextId,
                @JsonProperty("comments") List<AdultCommunityCommentRecord> comments
        ) {
            return new CommunityCommentsState(nextId != null ? nextId : 1L, comments);
        }
    }

    public record CommunityPostCreateInput(String title, String content, String roomCode, List<String> images) {}

    public record CommunityCommentCreateInput(Long parentId, String body) {}

    public record CommunityMediaUploadResult(String url, String key, String mime, long size) {}

    public record CommunityMediaAsset(byte[] bytes, String contentType) {}

    public record CommunityPostView(
            long id,
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            String rankTier,
            String rankColor,
            String title,
            String content,
            String roomCode,
            long likeCount,
            boolean liked,
            String createdAt,
            List<String> images,
            int commentCount,
            String status,
            boolean vipActive,
            String communityRole,
            boolean canDelete
    ) {
        public CommunityPostView {
            images = images == null ? List.of() : List.copyOf(images);
            commentCount = Math.max(0, commentCount);
            status = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "visible";
            communityRole = hasText(communityRole) ? communityRole.trim().toLowerCase(Locale.ROOT) : "";
        }
    }

    public record CommunityCommentView(
            long id,
            long postId,
            Long parentId,
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            boolean vipActive,
            String communityRole,
            String body,
            String createdAt,
            String status,
            boolean canDelete
    ) {}

    public record CommunityPostLikeResult(long id, long likeCount, boolean liked) {}

    public CommunityMediaUploadResult uploadCommunityImage(String userId, MultipartFile file) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Thiếu tệp ảnh tải lên.");
        }
        if (file.getSize() > MAX_COMMUNITY_IMAGE_BYTES) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "FILE_TOO_LARGE",
                    "Mỗi ảnh đính kèm không được vượt quá 5MB.");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new IllegalArgumentException("Không đọc được dữ liệu ảnh tải lên.");
        }
        if (bytes.length > MAX_COMMUNITY_IMAGE_BYTES) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "FILE_TOO_LARGE",
                    "Mỗi ảnh đính kèm không được vượt quá 5MB.");
        }
        String mime = detectCommunityImageMime(bytes);
        if (mime == null) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "INVALID_FILE_TYPE",
                    "Chỉ chấp nhận ảnh JPEG, PNG, WEBP hoặc GIF.");
        }
        String ext = switch (mime) {
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            case "image/gif" -> "gif";
            default -> "jpg";
        };
        String fileName = UUID.randomUUID() + "." + ext;
        String key = COMMUNITY_MEDIA_PREFIX + fileName;

        R2S3Client r2 = r2ClientProvider != null ? r2ClientProvider.getIfAvailable() : null;
        R2Config r2Cfg = r2 != null ? r2.resolveConfig() : null;
        if (r2 != null && r2Cfg != null && r2Cfg.isConfigured()) {
            r2.putObject(r2Cfg, key, mime, bytes);
        } else {
            try {
                Path target = resolveSafeFallbackPath(store.dataDir().resolve("adult-private-fallback"), key);
                Path parent = target.getParent();
                if (parent != null) Files.createDirectories(parent);
                writeAtomic(target, bytes);
            } catch (IOException ex) {
                throw new IllegalStateException("Không lưu được ảnh cộng đồng cục bộ: " + ex.getMessage(), ex);
            }
        }
        return new CommunityMediaUploadResult(COMMUNITY_MEDIA_URL_PREFIX + fileName, key, mime, bytes.length);
    }

    public CommunityMediaAsset serveCommunityImage(String rawFileName) {
        String cleanName = rawFileName == null ? "" : rawFileName.trim();
        if (!SAFE_MEDIA_FILENAME.matcher(cleanName).matches()) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "INVALID_FILE_NAME",
                    "Tên tệp ảnh không hợp lệ.");
        }
        String key = COMMUNITY_MEDIA_PREFIX + cleanName;
        byte[] bytes = null;

        R2S3Client r2 = r2ClientProvider != null ? r2ClientProvider.getIfAvailable() : null;
        R2Config r2Cfg = r2 != null ? r2.resolveConfig() : null;
        if (r2 != null && r2Cfg != null && r2Cfg.isConfigured()) {
            try {
                bytes = r2.getObjectBytes(r2Cfg, key, (int) MAX_COMMUNITY_IMAGE_BYTES);
            } catch (Exception ex) {
                log.debug("[community-media] Doc R2 that bai cho {}, thu fallback cuc bo: {}", key, ex.getMessage());
            }
        }
        if (bytes == null || bytes.length == 0) {
            try {
                Path target = resolveSafeFallbackPath(store.dataDir().resolve("adult-private-fallback"), key);
                if (Files.isRegularFile(target)) {
                    bytes = Files.readAllBytes(target);
                }
            } catch (IllegalArgumentException | IOException ex) {
                log.debug("[community-media] Khong doc duoc tep cuc bo {}: {}", key, ex.getMessage());
            }
        }
        if (bytes == null || bytes.length == 0) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy ảnh cộng đồng.");
        }
        String mime = detectCommunityImageMime(bytes);
        if (mime == null) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Định dạng ảnh không hợp lệ.");
        }
        return new CommunityMediaAsset(bytes, mime);
    }

    public List<CommunityPostView> listCommunityPosts(String currentUserId, int limit) {
        return listCommunityPosts(currentUserId, limit, null);
    }

    public List<CommunityPostView> listCommunityPosts(String currentUserId, int limit, Long beforeId) {
        int safeLimit = Math.max(1, Math.min(100, limit));
        String viewerId = hasText(currentUserId) ? currentUserId.trim() : "";
        boolean viewerMod = !viewerId.isEmpty() && isModOrAdmin(viewerId);
        Map<Long, Integer> commentCounts = countVisibleCommunityCommentsByPost();
        Map<String, ViewerProfileExtras> extrasCache = new HashMap<>();

        return store.snapshot().communityPosts().stream()
                .filter(p -> !"deleted".equalsIgnoreCase(p.status()))
                .filter(p -> beforeId == null || beforeId <= 0L || p.id() < beforeId)
                .sorted(Comparator.comparingLong(AdultCommunityPostRecord::id).reversed())
                .limit(safeLimit)
                .map(p -> toCommunityPostView(p, viewerId, viewerMod, commentCounts.getOrDefault(p.id(), p.commentCount()), extrasCache))
                .toList();
    }

    public CommunityPostView createCommunityPost(String userId, CommunityPostCreateInput input) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        List<String> cleanImages = sanitizeCommunityImages(input != null ? input.images() : null);
        String content = input != null ? cleanText(input.content(), 2000, "") : "";
        if (content.isEmpty() && cleanImages.isEmpty()) {
            throw new IllegalArgumentException("Nội dung bài viết hoặc ảnh đính kèm không được để trống.");
        }
        String title = input != null ? cleanText(input.title(), 160, "") : "";
        String roomCode = input != null ? cleanText(input.roomCode(), 32, "").toUpperCase(Locale.ROOT) : "";

        List<BannedTermRecord> terms = store.snapshot().bannedTerms();
        if (!matchBannedTerms(title + "\n" + content, terms).isEmpty()) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "BANNED_TERM",
                    "Nội dung bài viết chứa từ khóa bị cấm.");
        }

        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        ViewerAuthService.ViewerAccount acc = viewerAuth != null ? viewerAuth.findAccountById(userId) : null;
        String displayName = acc != null && hasText(acc.displayName()) ? acc.displayName() : "Thành viên";
        String avatarUrl = acc != null && hasText(acc.resolvedAvatarUrl()) ? acc.resolvedAvatarUrl() : "";

        String resolvedHandle = "";
        for (SocialProfileRecord sp : store.snapshot().socialProfiles()) {
            if (userId.equals(sp.userId()) && hasText(sp.handle())) {
                resolvedHandle = sp.handle();
                break;
            }
        }
        final String finalHandle = resolvedHandle;
        AdultLeaderboardService lb = leaderboardProvider != null ? leaderboardProvider.getIfAvailable() : null;
        ContributorRankBadge badge = lb != null ? lb.rankBadgeForUser(userId) : null;
        String rankTier = badge != null ? badge.tier() : "normal";
        String rankColor = badge != null ? badge.color() : null;

        ViewerProfileExtras extras = resolveExtrasDirect(userId);
        boolean vipActive = extras != null && extras.vipActive();
        String communityRole = extras != null && hasText(extras.communityRole())
                ? extras.communityRole().trim().toLowerCase(Locale.ROOT)
                : "";
        String now = nowIso();

        AdultCommunityPostRecord created = store.write(m -> {
            long id = m.nextCommunityPostId++;
            AdultCommunityPostRecord rec = new AdultCommunityPostRecord(
                    id, userId, finalHandle, displayName, avatarUrl, rankTier, rankColor,
                    title, content, roomCode, 0L, List.of(), now,
                    cleanImages, 0, "visible", vipActive, communityRole);
            m.communityPosts.add(rec);
            return rec;
        });

        return new CommunityPostView(
                created.id(), created.userId(), created.handle(), created.displayName(),
                created.avatarUrl(), created.rankTier(), created.rankColor(), created.title(),
                created.content(), created.roomCode(), 0L, false, created.createdAt(),
                created.images(), 0, "visible", vipActive, communityRole, true);
    }

    public void deleteCommunityPost(String userId, long postId) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        boolean mod = isModOrAdmin(userId);
        List<String> orphanedImages = store.write(m -> {
            for (int i = 0; i < m.communityPosts.size(); i++) {
                AdultCommunityPostRecord cur = m.communityPosts.get(i);
                if (cur.id() != postId || "deleted".equalsIgnoreCase(cur.status())) {
                    continue;
                }
                if (!userId.equals(cur.userId()) && !mod) {
                    throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                            "Bạn không có quyền xoá bài viết của người khác.");
                }
                m.communityPosts.set(i, cur.withStatus("deleted").withCommentCount(0));
                return cur.images();
            }
            throw new ResourceNotFoundException("POST_NOT_FOUND", "Không tìm thấy bài viết cộng đồng.");
        });

        softDeleteCommunityCommentsForPost(postId);
        if (orphanedImages != null && !orphanedImages.isEmpty()) {
            for (String img : orphanedImages) {
                cleanupCommunityImageQuietly(img);
            }
        }
    }

    public List<CommunityCommentView> listCommunityComments(long postId, String currentUserId) {
        requireVisibleCommunityPost(postId);
        String viewerId = hasText(currentUserId) ? currentUserId.trim() : "";
        boolean viewerMod = !viewerId.isEmpty() && isModOrAdmin(viewerId);
        Map<String, ViewerProfileExtras> extrasCache = new HashMap<>();

        return loadCommunityComments().comments().stream()
                .filter(c -> c.postId() == postId && "visible".equalsIgnoreCase(c.status()))
                .sorted(Comparator.comparingLong(AdultCommunityCommentRecord::id))
                .map(c -> toCommunityCommentView(c, viewerId, viewerMod, extrasCache))
                .toList();
    }

    public CommunityCommentView addCommunityComment(String userId, long postId, CommunityCommentCreateInput input) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        requireVisibleCommunityPost(postId);
        String body = input != null ? cleanText(input.body(), 1000, "") : "";
        if (body.isEmpty()) {
            throw new IllegalArgumentException("Nội dung bình luận không được để trống.");
        }
        List<BannedTermRecord> terms = store.snapshot().bannedTerms();
        if (!matchBannedTerms(body, terms).isEmpty()) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "BANNED_TERM",
                    "Bình luận chứa từ khóa bị cấm.");
        }

        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        ViewerAuthService.ViewerAccount acc = viewerAuth != null ? viewerAuth.findAccountById(userId) : null;
        String displayName = acc != null && hasText(acc.displayName()) ? acc.displayName() : "Thành viên";
        String avatarUrl = acc != null && hasText(acc.resolvedAvatarUrl()) ? acc.resolvedAvatarUrl() : "";

        String handle = "";
        for (SocialProfileRecord sp : store.snapshot().socialProfiles()) {
            if (userId.equals(sp.userId()) && hasText(sp.handle())) {
                handle = sp.handle();
                break;
            }
        }
        ViewerProfileExtras extras = resolveExtrasDirect(userId);
        boolean vipActive = extras != null && extras.vipActive();
        String communityRole = extras != null && hasText(extras.communityRole())
                ? extras.communityRole().trim().toLowerCase(Locale.ROOT)
                : "";
        String now = nowIso();
        Long requestedParentId = input != null ? input.parentId() : null;

        record CommentAddOutcome(AdultCommunityCommentRecord comment, int visibleCount) {}
        CommentAddOutcome outcome;
        synchronized (communityCommentsLock) {
            CommunityCommentsState cur = loadCommunityComments();
            Long resolvedParentId = null;
            if (requestedParentId != null && requestedParentId > 0L) {
                AdultCommunityCommentRecord parent = cur.comments().stream()
                        .filter(c -> c.id() == requestedParentId && c.postId() == postId && "visible".equalsIgnoreCase(c.status()))
                        .findFirst()
                        .orElseThrow(() -> new ResourceNotFoundException("PARENT_COMMENT_NOT_FOUND",
                                "Không tìm thấy bình luận cha."));
                // Giu toi da 2 cap (binh luan goc + tra loi)
                resolvedParentId = parent.parentId() != null ? parent.parentId() : parent.id();
            }
            long id = cur.nextId();
            AdultCommunityCommentRecord created = new AdultCommunityCommentRecord(
                    id, postId, resolvedParentId, userId, handle, displayName, avatarUrl,
                    vipActive, communityRole, body, now, "visible");
            List<AdultCommunityCommentRecord> nextList = new ArrayList<>(cur.comments());
            nextList.add(created);
            CommunityCommentsState nextState = new CommunityCommentsState(id + 1L, nextList);
            saveCommunityComments(nextState);
            int visibleCount = (int) nextList.stream()
                    .filter(c -> c.postId() == postId && "visible".equalsIgnoreCase(c.status()))
                    .count();
            outcome = new CommentAddOutcome(created, visibleCount);
        }

        updateCommunityPostCommentCount(postId, outcome.visibleCount());
        return toCommunityCommentView(outcome.comment(), userId, isModOrAdminRole(communityRole), new HashMap<>());
    }

    public int deleteCommunityComment(String userId, long postId, long commentId) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        boolean mod = isModOrAdmin(userId);
        int visibleCount;
        synchronized (communityCommentsLock) {
            CommunityCommentsState cur = loadCommunityComments();
            AdultCommunityCommentRecord target = cur.comments().stream()
                    .filter(c -> c.id() == commentId && c.postId() == postId && "visible".equalsIgnoreCase(c.status()))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("COMMENT_NOT_FOUND", "Không tìm thấy bình luận."));
            if (!userId.equals(target.userId()) && !mod) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                        "Bạn không có quyền xoá bình luận của người khác.");
            }
            List<AdultCommunityCommentRecord> nextList = new ArrayList<>(cur.comments().size());
            for (AdultCommunityCommentRecord c : cur.comments()) {
                boolean isTarget = c.id() == commentId;
                boolean isChildReply = c.postId() == postId && Objects.equals(c.parentId(), commentId);
                if ((isTarget || isChildReply) && "visible".equalsIgnoreCase(c.status())) {
                    nextList.add(c.withStatus("deleted"));
                } else {
                    nextList.add(c);
                }
            }
            CommunityCommentsState nextState = new CommunityCommentsState(cur.nextId(), nextList);
            saveCommunityComments(nextState);
            visibleCount = (int) nextList.stream()
                    .filter(c -> c.postId() == postId && "visible".equalsIgnoreCase(c.status()))
                    .count();
        }
        updateCommunityPostCommentCount(postId, visibleCount);
        return visibleCount;
    }

    public CommunityPostLikeResult toggleCommunityPostLike(String userId, long postId) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập.");
        }
        return store.write(m -> {
            for (int i = 0; i < m.communityPosts.size(); i++) {
                AdultCommunityPostRecord cur = m.communityPosts.get(i);
                if (cur.id() == postId && !"deleted".equalsIgnoreCase(cur.status())) {
                    List<String> likedBy = new ArrayList<>(cur.likedByUserIds());
                    boolean nowLiked;
                    if (likedBy.contains(userId)) {
                        likedBy.remove(userId);
                        nowLiked = false;
                    } else {
                        likedBy.add(userId);
                        nowLiked = true;
                    }
                    AdultCommunityPostRecord next = cur.withLikes(likedBy.size(), likedBy);
                    m.communityPosts.set(i, next);
                    return new CommunityPostLikeResult(postId, next.likeCount(), nowLiked);
                }
            }
            throw new ResourceNotFoundException("POST_NOT_FOUND", "Không tìm thấy bài viết cộng đồng.");
        });
    }

    private CommunityPostView toCommunityPostView(
            AdultCommunityPostRecord p,
            String viewerId,
            boolean viewerMod,
            int commentCount,
            Map<String, ViewerProfileExtras> extrasCache
    ) {
        boolean vipActive = p.vipActive();
        String communityRole = p.communityRole();
        if (adminUsersProvider != null && hasText(p.userId())) {
            AdminUsersService svc = adminUsersProvider.getIfAvailable();
            if (svc != null) {
                ViewerProfileExtras extras = extrasCache.computeIfAbsent(p.userId(), uid -> {
                    try {
                        return svc.resolveProfileExtras(uid);
                    } catch (Exception ex) {
                        return null;
                    }
                });
                if (extras != null) {
                    vipActive = extras.vipActive();
                    communityRole = hasText(extras.communityRole())
                            ? extras.communityRole().trim().toLowerCase(Locale.ROOT)
                            : "";
                }
            }
        }
        boolean canDelete = !viewerId.isEmpty() && (viewerMod || viewerId.equals(p.userId()));
        return new CommunityPostView(
                p.id(), p.userId(), p.handle(), p.displayName(), p.avatarUrl(),
                p.rankTier(), p.rankColor(), p.title(), p.content(), p.roomCode(),
                p.likeCount(),
                !viewerId.isEmpty() && p.likedByUserIds().contains(viewerId),
                p.createdAt(),
                p.images(),
                Math.max(0, commentCount),
                p.status(),
                vipActive,
                communityRole,
                canDelete
        );
    }

    private CommunityCommentView toCommunityCommentView(
            AdultCommunityCommentRecord c,
            String viewerId,
            boolean viewerMod,
            Map<String, ViewerProfileExtras> extrasCache
    ) {
        boolean vipActive = c.vipActive();
        String communityRole = c.communityRole();
        if (adminUsersProvider != null && hasText(c.userId())) {
            AdminUsersService svc = adminUsersProvider.getIfAvailable();
            if (svc != null) {
                ViewerProfileExtras extras = extrasCache.computeIfAbsent(c.userId(), uid -> {
                    try {
                        return svc.resolveProfileExtras(uid);
                    } catch (Exception ex) {
                        return null;
                    }
                });
                if (extras != null) {
                    vipActive = extras.vipActive();
                    communityRole = hasText(extras.communityRole())
                            ? extras.communityRole().trim().toLowerCase(Locale.ROOT)
                            : "";
                }
            }
        }
        boolean canDelete = !viewerId.isEmpty() && (viewerMod || viewerId.equals(c.userId()));
        return new CommunityCommentView(
                c.id(), c.postId(), c.parentId(), c.userId(), c.handle(), c.displayName(),
                c.avatarUrl(), vipActive, communityRole, c.body(), c.createdAt(), c.status(), canDelete
        );
    }

    private void requireVisibleCommunityPost(long postId) {
        boolean exists = store.snapshot().communityPosts().stream()
                .anyMatch(p -> p.id() == postId && !"deleted".equalsIgnoreCase(p.status()));
        if (!exists) {
            throw new ResourceNotFoundException("POST_NOT_FOUND", "Không tìm thấy bài viết cộng đồng.");
        }
    }

    private void updateCommunityPostCommentCount(long postId, int visibleCount) {
        store.write(m -> {
            for (int i = 0; i < m.communityPosts.size(); i++) {
                AdultCommunityPostRecord cur = m.communityPosts.get(i);
                if (cur.id() == postId) {
                    m.communityPosts.set(i, cur.withCommentCount(visibleCount));
                    break;
                }
            }
            return null;
        });
    }

    private Map<Long, Integer> countVisibleCommunityCommentsByPost() {
        Map<Long, Integer> counts = new HashMap<>();
        for (AdultCommunityCommentRecord c : loadCommunityComments().comments()) {
            if ("visible".equalsIgnoreCase(c.status())) {
                counts.merge(c.postId(), 1, Integer::sum);
            }
        }
        return counts;
    }

    private CommunityCommentsState loadCommunityComments() {
        CommunityCommentsState cached = communityCommentsState;
        if (cached != null) {
            return cached;
        }
        synchronized (communityCommentsLock) {
            if (communityCommentsState != null) {
                return communityCommentsState;
            }
            Path file = communityCommentsFile();
            if (file != null && Files.isRegularFile(file)) {
                try {
                    CommunityCommentsState loaded = communityMapper.readValue(file.toFile(), CommunityCommentsState.class);
                    if (loaded != null) {
                        communityCommentsState = loaded;
                        return loaded;
                    }
                } catch (Exception ex) {
                    log.warn("[community-comments] Khong doc duoc {}: {}", file, ex.getMessage());
                }
            }
            CommunityCommentsState empty = new CommunityCommentsState(1L, List.of());
            communityCommentsState = empty;
            return empty;
        }
    }

    private void saveCommunityComments(CommunityCommentsState next) {
        communityCommentsState = next;
        Path file = communityCommentsFile();
        if (file == null) {
            return;
        }
        try {
            byte[] json = communityMapper.writeValueAsBytes(next);
            writeAtomic(file, json);
        } catch (Exception ex) {
            log.error("[community-comments] Khong luu duoc {}: {}", file, ex.getMessage());
        }
    }

    private void softDeleteCommunityCommentsForPost(long postId) {
        synchronized (communityCommentsLock) {
            CommunityCommentsState cur = loadCommunityComments();
            boolean changed = false;
            List<AdultCommunityCommentRecord> nextList = new ArrayList<>(cur.comments().size());
            for (AdultCommunityCommentRecord c : cur.comments()) {
                if (c.postId() == postId && "visible".equalsIgnoreCase(c.status())) {
                    nextList.add(c.withStatus("deleted"));
                    changed = true;
                } else {
                    nextList.add(c);
                }
            }
            if (changed) {
                saveCommunityComments(new CommunityCommentsState(cur.nextId(), nextList));
            }
        }
    }

    private Path communityCommentsFile() {
        Path dir = store.dataDir();
        return dir != null ? dir.resolve(COMMUNITY_COMMENTS_FILE) : null;
    }

    private static void writeAtomic(Path target, byte[] bytes) throws IOException {
        Path parent = target.toAbsolutePath().getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        Path tmp = Files.createTempFile(parent != null ? parent : Path.of("."), "adult-tmp-", ".tmp");
        try {
            Files.write(tmp, bytes);
            try {
                Files.move(tmp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ignored) {
                Files.move(tmp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException ex) {
            Files.deleteIfExists(tmp);
            throw ex;
        }
    }

    private static String detectCommunityImageMime(byte[] bytes) {
        String base = detectImageMime(bytes);
        if (base != null) {
            return base;
        }
        // GIF87a / GIF89a
        if (bytes != null && bytes.length >= 6
                && bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F'
                && bytes[3] == '8' && (bytes[4] == '7' || bytes[4] == '9') && bytes[5] == 'a') {
            return "image/gif";
        }
        return null;
    }

    private static List<String> sanitizeCommunityImages(List<String> raw) {
        if (raw == null || raw.isEmpty()) {
            return List.of();
        }
        if (raw.size() > MAX_COMMUNITY_IMAGES_PER_POST) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "TOO_MANY_IMAGES",
                    "Mỗi bài viết tối đa " + MAX_COMMUNITY_IMAGES_PER_POST + " ảnh.");
        }
        List<String> out = new ArrayList<>();
        for (String item : raw) {
            String fileName = extractSafeCommunityMediaFileName(item);
            if (fileName == null) {
                throw new AdultStatusException(HttpStatus.BAD_REQUEST, "INVALID_IMAGE_REF",
                        "Đường dẫn ảnh đính kèm không hợp lệ.");
            }
            String normalized = COMMUNITY_MEDIA_URL_PREFIX + fileName;
            if (!out.contains(normalized)) {
                out.add(normalized);
            }
        }
        return List.copyOf(out);
    }

    private static String extractSafeCommunityMediaFileName(String ref) {
        if (!hasText(ref)) {
            return null;
        }
        String trimmed = ref.trim();
        String fileName = null;
        if (trimmed.startsWith(COMMUNITY_MEDIA_URL_PREFIX)) {
            fileName = trimmed.substring(COMMUNITY_MEDIA_URL_PREFIX.length());
        } else if (trimmed.startsWith(COMMUNITY_MEDIA_PROXY_PREFIX)) {
            fileName = trimmed.substring(COMMUNITY_MEDIA_PROXY_PREFIX.length());
        } else if (trimmed.startsWith(COMMUNITY_MEDIA_PREFIX)) {
            fileName = trimmed.substring(COMMUNITY_MEDIA_PREFIX.length());
        }
        if (fileName == null || !SAFE_MEDIA_FILENAME.matcher(fileName).matches()) {
            return null;
        }
        return fileName;
    }

    private void cleanupCommunityImageQuietly(String ref) {
        String fileName = extractSafeCommunityMediaFileName(ref);
        if (fileName == null) {
            return;
        }
        String key = COMMUNITY_MEDIA_PREFIX + fileName;
        R2S3Client r2 = r2ClientProvider != null ? r2ClientProvider.getIfAvailable() : null;
        R2Config r2Cfg = r2 != null ? r2.resolveConfig() : null;
        if (r2 != null && r2Cfg != null && r2Cfg.isConfigured()) {
            try {
                r2.deleteObject(r2Cfg, key);
            } catch (Exception ex) {
                log.debug("[community-media] Khong xoa duoc R2 {}: {}", key, ex.getMessage());
            }
        }
        try {
            Path target = resolveSafeFallbackPath(store.dataDir().resolve("adult-private-fallback"), key);
            Files.deleteIfExists(target);
        } catch (Exception ex) {
            log.debug("[community-media] Khong xoa duoc tep cuc bo {}: {}", key, ex.getMessage());
        }
    }
}
