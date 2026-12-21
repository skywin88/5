package com.rapphim.warehouse.adult.repo;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultAuditRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCommentRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCommunityPostRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultDailyStatRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultFavoriteRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultPayoutRequestRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultPinConfigRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultReportRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultRoomMessageRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultRoomRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoReactionRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultWatchHistoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BannedTermRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BlockedHashRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ChannelSubscriptionRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ContributorLedgerRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.DirectMessageRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.FriendshipRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ModerationReviewRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialNotificationRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.TakedownRequestRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UserBlockRecord;
import com.rapphim.warehouse.config.AdminProperties;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.SqlParameterSource;
import org.springframework.stereotype.Repository;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Function;
import java.util.function.UnaryOperator;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeSha256OrEmpty;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;

/**
 * Kho luu tru nguyen tu cho toan bo du lieu nghiep vu /phim18 tai {@code data/adult-warehouse.json},
 * ho tro dong bo tuy chon sang PostgreSQL khi {@code adultNamedJdbc} duoc bat.
 */
@Repository
public class AdultWarehouseStore {

    private static final Logger log = LoggerFactory.getLogger(AdultWarehouseStore.class);
    private static final String STORE_FILE_NAME = "adult-warehouse.json";
    private static final int MAX_AUDIT_RECORDS = 500;
    private static final long DEFERRED_FLUSH_INTERVAL_SEC = 10L;

    private final Path storageFile;
    private final ObjectMapper mapper;
    private final ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider;
    private final Object lock = new Object();
    private final AtomicBoolean dirty = new AtomicBoolean(false);
    private final ScheduledExecutorService flushScheduler;

    private volatile PersistedAdultState state;
    private volatile boolean storeLoadFailed;

    @Autowired
    public AdultWarehouseStore(
            AdminProperties adminProperties,
            ObjectMapper mapper,
            @Qualifier("adultNamedJdbc") ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider
    ) {
        this(resolveStorePath(adminProperties), mapper, adultJdbcProvider);
    }

    public AdultWarehouseStore(Path storageFile, ObjectMapper mapper) {
        this(storageFile, mapper, null);
    }

    AdultWarehouseStore(
            Path storageFile,
            ObjectMapper mapper,
            ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider
    ) {
        this.storageFile = storageFile;
        this.mapper = mapper != null ? mapper : new ObjectMapper();
        this.adultJdbcProvider = adultJdbcProvider;
        this.state = loadOrSeed();
        if (storageFile != null) {
            this.flushScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
                Thread t = new Thread(r, "adult-store-flush");
                t.setDaemon(true);
                return t;
            });
            this.flushScheduler.scheduleAtFixedRate(
                    this::flushDeferredSafe,
                    DEFERRED_FLUSH_INTERVAL_SEC,
                    DEFERRED_FLUSH_INTERVAL_SEC,
                    TimeUnit.SECONDS
            );
        } else {
            this.flushScheduler = null;
        }
    }

    @PreDestroy
    public void shutdown() {
        if (flushScheduler != null) {
            flushScheduler.shutdown();
        }
        flushDeferredSafe();
    }

    /**
     * Khi bat PostgreSQL lan dau voi JSON san co (adult-warehouse.json), tu dong day du lieu goc
     * sang PostgreSQL theo lo 200 ban ghi neu bang adult_video dang trong (khong chan boot neu PG tam loi).
     */
    @EventListener(ApplicationReadyEvent.class)
    public void bootstrapDbFromJsonIfEmpty() {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null) return;
        PersistedAdultState snap = state;
        if (snap == null) return;

        try {
            Long existingCats = jdbc.queryForObject("SELECT COUNT(*) FROM adult_category", Map.of(), Long.class);
            if ((existingCats == null || existingCats == 0L) && !snap.categories().isEmpty()) {
                syncCategoriesBatchToDb(snap.categories());
            }

            Long existingVideos = jdbc.queryForObject("SELECT COUNT(*) FROM adult_video", Map.of(), Long.class);
            if (existingVideos != null && existingVideos > 0L) {
                return;
            }
            if (!snap.categories().isEmpty()) {
                syncCategoriesBatchToDb(snap.categories());
            }
            List<AdultVideoRecord> videos = snap.videos();
            if (!videos.isEmpty()) {
                final int batchSize = 200;
                for (int i = 0; i < videos.size(); i += batchSize) {
                    int end = Math.min(videos.size(), i + batchSize);
                    syncVideosBatchToDb(videos.subList(i, end));
                }
            }
            for (BlockedHashRecord h : snap.blockedHashes()) {
                syncBlockedHashToDb(h);
            }
            for (BannedTermRecord t : snap.bannedTerms()) {
                syncBannedTermToDb(t);
            }
            if (!videos.isEmpty() || !snap.categories().isEmpty()) {
                log.info("[adult-store] Da bootstrap {} danh muc va {} video tu JSON sang PostgreSQL.",
                        snap.categories().size(), videos.size());
            }
        } catch (Exception ex) {
            log.warn("[adult-store] Bo qua bootstrap JSON -> PostgreSQL luc khoi dong: {}", ex.getMessage());
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedAdultState(
            long nextVideoId,
            long nextApplicationId,
            long nextJobId,
            long nextReviewId,
            long nextTermId,
            long nextReportId,
            long nextTakedownId,
            long nextCommentId,
            long nextLedgerId,
            long nextFriendshipId,
            long nextDmId,
            long nextNotificationId,
            long nextRoomMessageId,
            long nextPayoutId,
            long nextCommunityPostId,
            List<AdultCategoryRecord> categories,
            List<AdultVideoRecord> videos,
            List<UploaderApplicationRecord> applications,
            List<AdultTranscodeJobRecord> jobs,
            List<ModerationReviewRecord> reviews,
            List<BlockedHashRecord> blockedHashes,
            List<BannedTermRecord> bannedTerms,
            List<AdultReportRecord> reports,
            List<TakedownRequestRecord> takedowns,
            List<AdultAuditRecord> audits,
            List<AdultCommentRecord> comments,
            List<AdultWatchHistoryRecord> watchHistory,
            List<AdultPinConfigRecord> pinConfigs,
            List<ContributorLedgerRecord> ledgerEntries,
            List<SocialProfileRecord> socialProfiles,
            List<FriendshipRecord> friendships,
            List<UserBlockRecord> blocks,
            List<DirectMessageRecord> directMessages,
            List<SocialNotificationRecord> notifications,
            List<AdultRoomRecord> rooms,
            List<AdultRoomMessageRecord> roomMessages,
            List<AdultVideoReactionRecord> reactions,
            List<AdultFavoriteRecord> favorites,
            List<AdultDailyStatRecord> dailyStats,
            List<AdultPayoutRequestRecord> payoutRequests,
            List<AdultCommunityPostRecord> communityPosts,
            List<ChannelSubscriptionRecord> channelSubscriptions
    ) {
        public PersistedAdultState(
                long nextVideoId, long nextApplicationId, long nextJobId, long nextReviewId, long nextTermId,
                long nextReportId, long nextTakedownId, long nextCommentId, long nextLedgerId,
                long nextFriendshipId, long nextDmId, long nextNotificationId, long nextRoomMessageId,
                long nextPayoutId, long nextCommunityPostId,
                List<AdultCategoryRecord> categories, List<AdultVideoRecord> videos,
                List<UploaderApplicationRecord> applications, List<AdultTranscodeJobRecord> jobs,
                List<ModerationReviewRecord> reviews, List<BlockedHashRecord> blockedHashes,
                List<BannedTermRecord> bannedTerms, List<AdultReportRecord> reports,
                List<TakedownRequestRecord> takedowns, List<AdultAuditRecord> audits,
                List<AdultCommentRecord> comments, List<AdultWatchHistoryRecord> watchHistory,
                List<AdultPinConfigRecord> pinConfigs, List<ContributorLedgerRecord> ledgerEntries,
                List<SocialProfileRecord> socialProfiles, List<FriendshipRecord> friendships,
                List<UserBlockRecord> blocks, List<DirectMessageRecord> directMessages,
                List<SocialNotificationRecord> notifications, List<AdultRoomRecord> rooms,
                List<AdultRoomMessageRecord> roomMessages, List<AdultVideoReactionRecord> reactions,
                List<AdultFavoriteRecord> favorites, List<AdultDailyStatRecord> dailyStats,
                List<AdultPayoutRequestRecord> payoutRequests, List<AdultCommunityPostRecord> communityPosts
        ) {
            this(nextVideoId, nextApplicationId, nextJobId, nextReviewId, nextTermId,
                    nextReportId, nextTakedownId, nextCommentId, nextLedgerId,
                    nextFriendshipId, nextDmId, nextNotificationId, nextRoomMessageId,
                    nextPayoutId, nextCommunityPostId,
                    categories, videos, applications, jobs, reviews, blockedHashes, bannedTerms,
                    reports, takedowns, audits, comments, watchHistory, pinConfigs, ledgerEntries,
                    socialProfiles, friendships, blocks, directMessages, notifications, rooms, roomMessages,
                    reactions, favorites, dailyStats, payoutRequests, communityPosts, List.of());
        }

        public PersistedAdultState(
                long nextVideoId, long nextApplicationId, long nextJobId, long nextReviewId, long nextTermId,
                long nextReportId, long nextTakedownId, long nextCommentId, long nextLedgerId,
                long nextFriendshipId, long nextDmId, long nextNotificationId, long nextRoomMessageId,
                List<AdultCategoryRecord> categories, List<AdultVideoRecord> videos,
                List<UploaderApplicationRecord> applications, List<AdultTranscodeJobRecord> jobs,
                List<ModerationReviewRecord> reviews, List<BlockedHashRecord> blockedHashes,
                List<BannedTermRecord> bannedTerms, List<AdultReportRecord> reports,
                List<TakedownRequestRecord> takedowns, List<AdultAuditRecord> audits,
                List<AdultCommentRecord> comments, List<AdultWatchHistoryRecord> watchHistory,
                List<AdultPinConfigRecord> pinConfigs, List<ContributorLedgerRecord> ledgerEntries,
                List<SocialProfileRecord> socialProfiles, List<FriendshipRecord> friendships,
                List<UserBlockRecord> blocks, List<DirectMessageRecord> directMessages,
                List<SocialNotificationRecord> notifications, List<AdultRoomRecord> rooms,
                List<AdultRoomMessageRecord> roomMessages, List<AdultVideoReactionRecord> reactions,
                List<AdultFavoriteRecord> favorites, List<AdultDailyStatRecord> dailyStats
        ) {
            this(nextVideoId, nextApplicationId, nextJobId, nextReviewId, nextTermId,
                    nextReportId, nextTakedownId, nextCommentId, nextLedgerId,
                    nextFriendshipId, nextDmId, nextNotificationId, nextRoomMessageId,
                    1L, 1L,
                    categories, videos, applications, jobs, reviews, blockedHashes, bannedTerms,
                    reports, takedowns, audits, comments, watchHistory, pinConfigs, ledgerEntries,
                    socialProfiles, friendships, blocks, directMessages, notifications, rooms, roomMessages,
                    reactions, favorites, dailyStats, List.of(), List.of(), List.of());
        }

        public PersistedAdultState {
            nextVideoId = Math.max(1L, nextVideoId);
            nextApplicationId = Math.max(1L, nextApplicationId);
            nextJobId = Math.max(1L, nextJobId);
            nextReviewId = Math.max(1L, nextReviewId);
            nextTermId = Math.max(1L, nextTermId);
            nextReportId = Math.max(1L, nextReportId);
            nextTakedownId = Math.max(1L, nextTakedownId);
            nextCommentId = Math.max(1L, nextCommentId);
            nextLedgerId = Math.max(1L, nextLedgerId);
            nextFriendshipId = Math.max(1L, nextFriendshipId);
            nextDmId = Math.max(1L, nextDmId);
            nextNotificationId = Math.max(1L, nextNotificationId);
            nextRoomMessageId = Math.max(1L, nextRoomMessageId);
            nextPayoutId = Math.max(1L, nextPayoutId);
            nextCommunityPostId = Math.max(1L, nextCommunityPostId);
            categories = categories == null ? List.of() : List.copyOf(categories);
            videos = videos == null ? List.of() : List.copyOf(videos);
            applications = applications == null ? List.of() : List.copyOf(applications);
            jobs = jobs == null ? List.of() : List.copyOf(jobs);
            reviews = reviews == null ? List.of() : List.copyOf(reviews);
            blockedHashes = blockedHashes == null ? List.of() : List.copyOf(blockedHashes);
            bannedTerms = bannedTerms == null ? List.of() : List.copyOf(bannedTerms);
            reports = reports == null ? List.of() : List.copyOf(reports);
            takedowns = takedowns == null ? List.of() : List.copyOf(takedowns);
            audits = audits == null ? List.of() : List.copyOf(audits);
            comments = comments == null ? List.of() : List.copyOf(comments);
            watchHistory = watchHistory == null ? List.of() : List.copyOf(watchHistory);
            pinConfigs = pinConfigs == null ? List.of() : List.copyOf(pinConfigs);
            ledgerEntries = ledgerEntries == null ? List.of() : List.copyOf(ledgerEntries);
            socialProfiles = socialProfiles == null ? List.of() : List.copyOf(socialProfiles);
            friendships = friendships == null ? List.of() : List.copyOf(friendships);
            blocks = blocks == null ? List.of() : List.copyOf(blocks);
            directMessages = directMessages == null ? List.of() : List.copyOf(directMessages);
            notifications = notifications == null ? List.of() : List.copyOf(notifications);
            rooms = rooms == null ? List.of() : List.copyOf(rooms);
            roomMessages = roomMessages == null ? List.of() : List.copyOf(roomMessages);
            reactions = reactions == null ? List.of() : List.copyOf(reactions);
            favorites = favorites == null ? List.of() : List.copyOf(favorites);
            dailyStats = dailyStats == null ? List.of() : List.copyOf(dailyStats);
            payoutRequests = payoutRequests == null ? List.of() : List.copyOf(payoutRequests);
            communityPosts = communityPosts == null ? List.of() : List.copyOf(communityPosts);
            channelSubscriptions = channelSubscriptions == null ? List.of() : List.copyOf(channelSubscriptions);
        }

        public static PersistedAdultState defaults() {
            return new PersistedAdultState(
                    1L, 1L, 1L, 1L, 1L, 1L, 1L,
                    1L, 1L, 1L, 1L, 1L, 1L, 1L, 1L,
                    defaultCategories(),
                    List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(), List.of(), List.of(),
                    List.of(), List.of(), List.of()
            );
        }

        @JsonCreator
        public static PersistedAdultState fromJson(
                @JsonProperty("nextVideoId") Long nextVideoId,
                @JsonProperty("nextApplicationId") Long nextApplicationId,
                @JsonProperty("nextJobId") Long nextJobId,
                @JsonProperty("nextReviewId") Long nextReviewId,
                @JsonProperty("nextTermId") Long nextTermId,
                @JsonProperty("nextReportId") Long nextReportId,
                @JsonProperty("nextTakedownId") Long nextTakedownId,
                @JsonProperty("nextCommentId") Long nextCommentId,
                @JsonProperty("nextLedgerId") Long nextLedgerId,
                @JsonProperty("nextFriendshipId") Long nextFriendshipId,
                @JsonProperty("nextDmId") Long nextDmId,
                @JsonProperty("nextNotificationId") Long nextNotificationId,
                @JsonProperty("nextRoomMessageId") Long nextRoomMessageId,
                @JsonProperty("nextPayoutId") Long nextPayoutId,
                @JsonProperty("nextCommunityPostId") Long nextCommunityPostId,
                @JsonProperty("categories") List<AdultCategoryRecord> categories,
                @JsonProperty("videos") List<AdultVideoRecord> videos,
                @JsonProperty("applications") List<UploaderApplicationRecord> applications,
                @JsonProperty("jobs") List<AdultTranscodeJobRecord> jobs,
                @JsonProperty("reviews") List<ModerationReviewRecord> reviews,
                @JsonProperty("blockedHashes") List<BlockedHashRecord> blockedHashes,
                @JsonProperty("bannedTerms") List<BannedTermRecord> bannedTerms,
                @JsonProperty("reports") List<AdultReportRecord> reports,
                @JsonProperty("takedowns") List<TakedownRequestRecord> takedowns,
                @JsonProperty("audits") List<AdultAuditRecord> audits,
                @JsonProperty("comments") List<AdultCommentRecord> comments,
                @JsonProperty("watchHistory") List<AdultWatchHistoryRecord> watchHistory,
                @JsonProperty("pinConfigs") List<AdultPinConfigRecord> pinConfigs,
                @JsonProperty("ledgerEntries") List<ContributorLedgerRecord> ledgerEntries,
                @JsonProperty("socialProfiles") List<SocialProfileRecord> socialProfiles,
                @JsonProperty("friendships") List<FriendshipRecord> friendships,
                @JsonProperty("blocks") List<UserBlockRecord> blocks,
                @JsonProperty("directMessages") List<DirectMessageRecord> directMessages,
                @JsonProperty("notifications") List<SocialNotificationRecord> notifications,
                @JsonProperty("rooms") List<AdultRoomRecord> rooms,
                @JsonProperty("roomMessages") List<AdultRoomMessageRecord> roomMessages,
                @JsonProperty("reactions") List<AdultVideoReactionRecord> reactions,
                @JsonProperty("favorites") List<AdultFavoriteRecord> favorites,
                @JsonProperty("dailyStats") List<AdultDailyStatRecord> dailyStats,
                @JsonProperty("payoutRequests") List<AdultPayoutRequestRecord> payoutRequests,
                @JsonProperty("communityPosts") List<AdultCommunityPostRecord> communityPosts,
                @JsonProperty("channelSubscriptions") List<ChannelSubscriptionRecord> channelSubscriptions
        ) {
            return new PersistedAdultState(
                    nextIdOrDefault(nextVideoId),
                    nextIdOrDefault(nextApplicationId),
                    nextIdOrDefault(nextJobId),
                    nextIdOrDefault(nextReviewId),
                    nextIdOrDefault(nextTermId),
                    nextIdOrDefault(nextReportId),
                    nextIdOrDefault(nextTakedownId),
                    nextIdOrDefault(nextCommentId),
                    nextIdOrDefault(nextLedgerId),
                    nextIdOrDefault(nextFriendshipId),
                    nextIdOrDefault(nextDmId),
                    nextIdOrDefault(nextNotificationId),
                    nextIdOrDefault(nextRoomMessageId),
                    nextIdOrDefault(nextPayoutId),
                    nextIdOrDefault(nextCommunityPostId),
                    categories, videos, applications, jobs, reviews,
                    blockedHashes, bannedTerms, reports, takedowns, audits,
                    comments, watchHistory, pinConfigs, ledgerEntries, socialProfiles,
                    friendships, blocks, directMessages, notifications, rooms, roomMessages,
                    reactions, favorites, dailyStats, payoutRequests, communityPosts, channelSubscriptions
            );
        }

        private static long nextIdOrDefault(Long val) {
            return val == null ? 1L : Math.max(1L, val);
        }
    }

    public static List<AdultCategoryRecord> defaultCategories() {
        String now = nowIso();
        return List.of(
                new AdultCategoryRecord("reels", "Reels", "Video ngắn dọc và ngang 18+", 1, true, now, "REELS"),
                new AdultCategoryRecord("phim-18", "Phim 18+", "Phim người lớn chọn lọc", 2, true, now, "MOVIE_18"),
                new AdultCategoryRecord("hentai", "Hentai", "Hoạt hình người lớn 2D/3D", 3, true, now, "HENTAI"),
                new AdultCategoryRecord("ai-18", "AI 18+", "Nội dung AI tạo sinh 18+", 4, true, now, ""),
                new AdultCategoryRecord("chau-au", "Châu Âu", "Nội dung 18+ Âu Mỹ", 5, true, now, ""),
                new AdultCategoryRecord("nhat-han", "Nhật Hàn", "Nội dung 18+ Nhật Bản & Hàn Quốc", 6, true, now, "")
        );
    }

    public Path dataDir() {
        Path abs = storageFile.toAbsolutePath();
        return abs.getParent() != null ? abs.getParent() : Path.of("data").toAbsolutePath();
    }

    public PersistedAdultState snapshot() {
        return state;
    }

    public <R> R write(Function<MutableState, R> mutator) {
        synchronized (lock) {
            MutableState working = new MutableState(state);
            R result = mutator.apply(working);
            PersistedAdultState next = working.toImmutable();
            persistToDisk(next);
            this.state = next;
            dirty.set(false);
            return result;
        }
    }

    /** Cap nhat ngay trong bo nho va danh dau ghi dia tri hoan theo chu ky de giam I/O heartbeat. */
    public <R> R writeDeferred(Function<MutableState, R> mutator) {
        synchronized (lock) {
            MutableState working = new MutableState(state);
            R result = mutator.apply(working);
            this.state = working.toImmutable();
            dirty.set(true);
            return result;
        }
    }

    public void flushDeferred() {
        if (!dirty.get()) {
            return;
        }
        synchronized (lock) {
            if (!dirty.get()) {
                return;
            }
            persistToDisk(this.state);
            dirty.set(false);
        }
    }

    private void flushDeferredSafe() {
        try {
            flushDeferred();
        } catch (RuntimeException ex) {
            log.warn("[adult-store] Flush dinh ky adult-warehouse.json tam loi: {}", ex.getMessage());
        }
    }

    public void updateState(UnaryOperator<PersistedAdultState> mutator) {
        synchronized (lock) {
            PersistedAdultState next = mutator.apply(state);
            if (next != null) {
                persistToDisk(next);
                this.state = next;
                dirty.set(false);
            }
        }
    }

    // ------------------------------------------------------------------ Queries nhanh

    public List<AdultCategoryRecord> listCategories(boolean includeDisabled, boolean includeHentai) {
        return state.categories().stream()
                .filter(c -> includeDisabled || c.enabled())
                .filter(c -> includeHentai
                        || (!"hentai".equalsIgnoreCase(c.slug()) && !"HENTAI".equalsIgnoreCase(c.scopeType())))
                .sorted(Comparator.comparingInt(AdultCategoryRecord::sortOrder).thenComparing(AdultCategoryRecord::slug))
                .toList();
    }

    public Optional<AdultCategoryRecord> findCategory(String slug) {
        if (!hasText(slug)) return Optional.empty();
        String needle = slug.trim().toLowerCase(Locale.ROOT);
        return state.categories().stream().filter(c -> c.slug().equalsIgnoreCase(needle)).findFirst();
    }

    public Optional<UploaderApplicationRecord> findLatestApplicationByUserId(String userId) {
        if (!hasText(userId)) return Optional.empty();
        return state.applications().stream()
                .filter(a -> userId.equals(a.userId()))
                .max(Comparator.comparingLong(UploaderApplicationRecord::id));
    }

    public Optional<UploaderApplicationRecord> findApplicationById(long id) {
        return state.applications().stream().filter(a -> a.id() == id).findFirst();
    }

    public boolean isUploaderApproved(String userId) {
        return findLatestApplicationByUserId(userId)
                .map(a -> "approved".equalsIgnoreCase(a.status()))
                .orElse(false);
    }

    public boolean isUploaderTrusted(String userId) {
        return findLatestApplicationByUserId(userId)
                .map(a -> "approved".equalsIgnoreCase(a.status()) && a.trusted())
                .orElse(false);
    }

    public Optional<AdultVideoRecord> findVideoById(long id) {
        return state.videos().stream().filter(v -> v.id() == id).findFirst();
    }

    public Optional<AdultVideoRecord> findVideoBySlug(String slug) {
        if (!hasText(slug)) return Optional.empty();
        return state.videos().stream().filter(v -> slug.equalsIgnoreCase(v.slug())).findFirst();
    }

    public Optional<AdultTranscodeJobRecord> findJobById(long jobId) {
        return state.jobs().stream().filter(j -> j.id() == jobId).findFirst();
    }

    public List<AdultTranscodeJobRecord> listJobsForVideo(long videoId) {
        return state.jobs().stream().filter(j -> j.videoId() == videoId).toList();
    }

    public List<ModerationReviewRecord> listReviewsForVideo(long videoId) {
        return state.reviews().stream().filter(r -> r.videoId() == videoId).toList();
    }

    public boolean isHashBlocked(String sha256) {
        String norm = normalizeSha256OrEmpty(sha256);
        if (norm.isEmpty()) return false;
        return state.blockedHashes().stream().anyMatch(b -> norm.equalsIgnoreCase(b.sha256Hash()));
    }

    public void appendAudit(String actor, String action, String target, boolean ok, String detail) {
        write(m -> {
            m.audits.add(0, new AdultAuditRecord(nowIso(), actor, action, target, ok, detail));
            while (m.audits.size() > MAX_AUDIT_RECORDS) {
                m.audits.remove(m.audits.size() - 1);
            }
            return null;
        });
    }

    // ------------------------------------------------------------------ Dong bo PostgreSQL tuy chon

    private static final String UPSERT_CATEGORY_SQL = """
            INSERT INTO adult_category (slug, name, description, sort_order, enabled)
            VALUES (:slug, :name, :desc, :sortOrder, :enabled)
            ON CONFLICT (slug) DO UPDATE
            SET name = EXCLUDED.name,
                description = EXCLUDED.description,
                sort_order = EXCLUDED.sort_order,
                enabled = EXCLUDED.enabled
            """;

    public void syncCategoryToDb(AdultCategoryRecord cat) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || cat == null) return;
        try {
            jdbc.update(UPSERT_CATEGORY_SQL, toCategoryParams(cat));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_category tam loi: {}", ex.getMessage());
        }
    }

    public void syncCategoriesBatchToDb(List<AdultCategoryRecord> cats) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || cats == null || cats.isEmpty()) return;
        try {
            SqlParameterSource[] batch = cats.stream()
                    .filter(c -> c != null)
                    .map(AdultWarehouseStore::toCategoryParams)
                    .toArray(SqlParameterSource[]::new);
            if (batch.length > 0) {
                jdbc.batchUpdate(UPSERT_CATEGORY_SQL, batch);
            }
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo lo adult_category tam loi: {}", ex.getMessage());
        }
    }

    private static MapSqlParameterSource toCategoryParams(AdultCategoryRecord cat) {
        return new MapSqlParameterSource()
                .addValue("slug", cat.slug())
                .addValue("name", cat.name())
                .addValue("desc", cat.description() == null ? "" : cat.description())
                .addValue("sortOrder", cat.sortOrder())
                .addValue("enabled", cat.enabled());
    }

    public void deleteCategoryFromDb(String slug) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || !hasText(slug)) return;
        try {
            jdbc.update("DELETE FROM adult_category WHERE slug = :slug",
                    new MapSqlParameterSource().addValue("slug", slug.trim().toLowerCase(Locale.ROOT)));
        } catch (Exception ex) {
            log.warn("[adult-store] Xoa adult_category tam loi: {}", ex.getMessage());
        }
    }

    public void syncApplicationToDb(UploaderApplicationRecord app) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || app == null) return;
        try {
            jdbc.update("""
                    INSERT INTO uploader_application (
                        id, user_id, email, full_name, id_doc_r2_key, selfie_r2_key,
                        status, reviewer_actor, reject_reason, reviewed_at, kyc_purge_at, updated_at
                    ) VALUES (
                        :id, :userId, :email, :fullName, :idKey, :selfieKey,
                        :status, :reviewer, :reason, :reviewedAt, :purgeAt, NOW()
                    )
                    ON CONFLICT (id) DO UPDATE
                    SET status = EXCLUDED.status,
                        reviewer_actor = EXCLUDED.reviewer_actor,
                        reject_reason = EXCLUDED.reject_reason,
                        reviewed_at = EXCLUDED.reviewed_at,
                        updated_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", app.id())
                            .addValue("userId", app.userId())
                            .addValue("email", app.email())
                            .addValue("fullName", app.fullName())
                            .addValue("idKey", app.idDocR2Key())
                            .addValue("selfieKey", app.selfieR2Key())
                            .addValue("status", app.status())
                            .addValue("reviewer", app.reviewerActor())
                            .addValue("reason", app.rejectReason())
                            .addValue("reviewedAt", parseTimestamp(app.reviewedAt()))
                            .addValue("purgeAt", parseTimestamp(app.kycPurgeAt())));

            jdbc.update("""
                    INSERT INTO adult_user_profile (user_id, uploader_status, trusted_uploader, updated_at)
                    VALUES (:userId, :status, :trusted, NOW())
                    ON CONFLICT (user_id) DO UPDATE
                    SET uploader_status = EXCLUDED.uploader_status,
                        trusted_uploader = EXCLUDED.trusted_uploader,
                        updated_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("userId", app.userId())
                            .addValue("status", app.status())
                            .addValue("trusted", app.trusted()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo uploader_application tam loi: {}", ex.getMessage());
        }
    }

    private static final String UPSERT_VIDEO_SQL = """
            INSERT INTO adult_video (
                id, slug, type, title, description, category_slug, uploader_user_id, source_kind,
                status, duration_sec, width, height, file_size_bytes, sha256_hash,
                poster_url, thumb_url, preview_url, hls_master_url, private_token,
                preview_status, preview_duration_ms, preview_updated_at, preview_webm_url,
                view_count, like_count, dislike_count, comment_count, published_at, updated_at
            ) VALUES (
                :id, :slug, :type, :title, :desc, :catSlug, :uploaderUserId, :sourceKind,
                :status, :dur, :w, :h, :size, :sha256,
                :poster, :thumb, :preview, :hls, :token,
                :previewStatus, :previewDurMs, :previewUpdatedAt, :previewWebm,
                :views, :likes, :dislikes, :comments, :pubAt, NOW()
            )
            ON CONFLICT (id) DO UPDATE
            SET slug = EXCLUDED.slug,
                type = EXCLUDED.type,
                title = EXCLUDED.title,
                description = EXCLUDED.description,
                category_slug = EXCLUDED.category_slug,
                status = EXCLUDED.status,
                duration_sec = EXCLUDED.duration_sec,
                width = EXCLUDED.width,
                height = EXCLUDED.height,
                sha256_hash = EXCLUDED.sha256_hash,
                poster_url = EXCLUDED.poster_url,
                thumb_url = EXCLUDED.thumb_url,
                preview_url = EXCLUDED.preview_url,
                hls_master_url = EXCLUDED.hls_master_url,
                preview_status = EXCLUDED.preview_status,
                preview_duration_ms = EXCLUDED.preview_duration_ms,
                preview_updated_at = EXCLUDED.preview_updated_at,
                preview_webm_url = EXCLUDED.preview_webm_url,
                view_count = EXCLUDED.view_count,
                like_count = EXCLUDED.like_count,
                dislike_count = EXCLUDED.dislike_count,
                comment_count = EXCLUDED.comment_count,
                published_at = EXCLUDED.published_at,
                updated_at = NOW()
            """;

    public void syncVideoToDb(AdultVideoRecord v) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || v == null) return;
        MapSqlParameterSource params = toVideoParams(v);
        try {
            jdbc.update(UPSERT_VIDEO_SQL, params);
        } catch (DataIntegrityViolationException fkEx) {
            // Fallback dong bo danh muc 1 lan neu video tham chieu slug danh muc chua co trong PG (vd: reels, ai-18)
            try {
                findCategory(v.categorySlug()).ifPresent(this::syncCategoryToDb);
                jdbc.update(UPSERT_VIDEO_SQL, params);
            } catch (Exception retryEx) {
                log.warn("[adult-store] Dong bo adult_video tam loi: {}", retryEx.getMessage());
            }
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_video tam loi: {}", ex.getMessage());
        }
    }

    public void syncVideosBatchToDb(List<AdultVideoRecord> videos) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || videos == null || videos.isEmpty()) return;
        SqlParameterSource[] batch = videos.stream()
                .filter(v -> v != null)
                .map(AdultWarehouseStore::toVideoParams)
                .toArray(SqlParameterSource[]::new);
        if (batch.length == 0) return;
        try {
            jdbc.batchUpdate(UPSERT_VIDEO_SQL, batch);
        } catch (DataIntegrityViolationException fkEx) {
            try {
                syncCategoriesBatchToDb(state.categories());
                jdbc.batchUpdate(UPSERT_VIDEO_SQL, batch);
            } catch (Exception retryEx) {
                log.warn("[adult-store] Dong bo lo adult_video tam loi: {}", retryEx.getMessage());
            }
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo lo adult_video tam loi: {}", ex.getMessage());
        }
    }

    private static MapSqlParameterSource toVideoParams(AdultVideoRecord v) {
        return new MapSqlParameterSource()
                .addValue("id", v.id())
                .addValue("slug", v.slug())
                .addValue("type", v.type())
                .addValue("title", v.title())
                .addValue("desc", v.description() == null ? "" : v.description())
                .addValue("catSlug", v.categorySlug())
                .addValue("uploaderUserId", v.uploaderUserId())
                .addValue("sourceKind", v.sourceKind())
                .addValue("status", v.status())
                .addValue("dur", v.durationSec())
                .addValue("w", v.width())
                .addValue("h", v.height())
                .addValue("size", v.fileSizeBytes())
                .addValue("sha256", v.sha256Hash())
                .addValue("poster", v.posterUrl() == null ? "" : v.posterUrl())
                .addValue("thumb", v.thumbUrl() == null ? "" : v.thumbUrl())
                .addValue("preview", v.previewUrl() == null ? "" : v.previewUrl())
                .addValue("hls", v.hlsMasterUrl() == null ? "" : v.hlsMasterUrl())
                .addValue("token", v.privateToken())
                .addValue("previewStatus", v.previewStatus())
                .addValue("previewDurMs", v.previewDurationMs())
                .addValue("previewUpdatedAt", parseTimestamp(v.previewUpdatedAt()))
                .addValue("previewWebm", v.previewWebmUrl() == null ? "" : v.previewWebmUrl())
                .addValue("views", v.viewCount())
                .addValue("likes", v.likeCount())
                .addValue("dislikes", v.dislikeCount())
                .addValue("comments", v.commentCount())
                .addValue("pubAt", parseTimestamp(v.publishedAt()));
    }

    public void syncJobToDb(AdultTranscodeJobRecord job) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || job == null) return;
        try {
            jdbc.update("""
                    INSERT INTO adult_transcode_job (
                        id, video_id, raw_r2_key, output_r2_prefix, status, attempts,
                        worker_id, error_message, started_at, finished_at, job_kind, source_url, updated_at
                    ) VALUES (
                        :id, :videoId, :rawKey, :outPrefix, :status, :attempts,
                        :workerId, :err, :startedAt, :finishedAt, :jobKind, :sourceUrl, NOW()
                    )
                    ON CONFLICT (id) DO UPDATE
                    SET status = EXCLUDED.status,
                        attempts = EXCLUDED.attempts,
                        worker_id = EXCLUDED.worker_id,
                        error_message = EXCLUDED.error_message,
                        started_at = EXCLUDED.started_at,
                        finished_at = EXCLUDED.finished_at,
                        job_kind = EXCLUDED.job_kind,
                        source_url = EXCLUDED.source_url,
                        updated_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", job.id())
                            .addValue("videoId", job.videoId())
                            .addValue("rawKey", job.rawR2Key())
                            .addValue("outPrefix", job.outputR2Prefix())
                            .addValue("status", job.status())
                            .addValue("attempts", job.attempts())
                            .addValue("workerId", job.workerId())
                            .addValue("err", job.errorMessage())
                            .addValue("startedAt", parseTimestamp(job.startedAt()))
                            .addValue("finishedAt", parseTimestamp(job.finishedAt()))
                            .addValue("jobKind", job.jobKind())
                            .addValue("sourceUrl", job.sourceUrl() == null ? "" : job.sourceUrl()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_transcode_job tam loi: {}", ex.getMessage());
        }
    }

    public void syncReviewToDb(ModerationReviewRecord r) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || r == null) return;
        try {
            jdbc.update("""
                    INSERT INTO moderation_review (id, video_id, reviewer_actor, decision, reason, notes)
                    VALUES (:id, :videoId, :actor, :decision, :reason, :notes)
                    ON CONFLICT (id) DO NOTHING
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", r.id())
                            .addValue("videoId", r.videoId())
                            .addValue("actor", r.reviewerActor())
                            .addValue("decision", r.decision())
                            .addValue("reason", r.reason() == null ? "" : r.reason())
                            .addValue("notes", r.notes() == null ? "" : r.notes()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo moderation_review tam loi: {}", ex.getMessage());
        }
    }

    public void syncBlockedHashToDb(BlockedHashRecord hash) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || hash == null) return;
        try {
            jdbc.update("""
                    INSERT INTO blocked_hash (sha256_hash, reason, added_by)
                    VALUES (:sha, :reason, :addedBy)
                    ON CONFLICT (sha256_hash) DO UPDATE
                    SET reason = EXCLUDED.reason, added_by = EXCLUDED.added_by
                    """,
                    new MapSqlParameterSource()
                            .addValue("sha", hash.sha256Hash())
                            .addValue("reason", hash.reason() == null ? "" : hash.reason())
                            .addValue("addedBy", hash.addedBy() == null ? "system" : hash.addedBy()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo blocked_hash tam loi: {}", ex.getMessage());
        }
    }

    public void deleteBlockedHashFromDb(String sha256Hash) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || !hasText(sha256Hash)) return;
        try {
            jdbc.update("DELETE FROM blocked_hash WHERE sha256_hash = :sha",
                    new MapSqlParameterSource().addValue("sha", sha256Hash.trim().toLowerCase(Locale.ROOT)));
        } catch (Exception ex) {
            log.warn("[adult-store] Xoa blocked_hash tam loi: {}", ex.getMessage());
        }
    }

    public void syncBannedTermToDb(BannedTermRecord term) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || term == null) return;
        try {
            jdbc.update("""
                    INSERT INTO banned_term (id, term, match_mode, severity, added_by)
                    VALUES (:id, :term, :mode, :severity, :addedBy)
                    ON CONFLICT (term) DO UPDATE
                    SET match_mode = EXCLUDED.match_mode, severity = EXCLUDED.severity
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", term.id())
                            .addValue("term", term.term())
                            .addValue("mode", term.matchMode())
                            .addValue("severity", term.severity())
                            .addValue("addedBy", term.addedBy() == null ? "system" : term.addedBy()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo banned_term tam loi: {}", ex.getMessage());
        }
    }

    public void deleteBannedTermFromDb(String term) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || !hasText(term)) return;
        try {
            jdbc.update("DELETE FROM banned_term WHERE term = :term",
                    new MapSqlParameterSource().addValue("term", term.trim()));
        } catch (Exception ex) {
            log.warn("[adult-store] Xoa banned_term tam loi: {}", ex.getMessage());
        }
    }

    public void syncReportToDb(AdultReportRecord rep) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || rep == null) return;
        try {
            jdbc.update("""
                    INSERT INTO adult_report (
                        id, target_type, target_id, reporter_user_id, reason_code, detail,
                        status, resolved_by, resolved_at
                    ) VALUES (
                        :id, :targetType, :targetId, :reporter, :reason, :detail,
                        :status, :resolvedBy, :resolvedAt
                    )
                    ON CONFLICT (id) DO UPDATE
                    SET status = EXCLUDED.status,
                        resolved_by = EXCLUDED.resolved_by,
                        resolved_at = EXCLUDED.resolved_at
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", rep.id())
                            .addValue("targetType", rep.targetType())
                            .addValue("targetId", rep.targetId())
                            .addValue("reporter", rep.reporterUserId())
                            .addValue("reason", rep.reasonCode())
                            .addValue("detail", rep.detail() == null ? "" : rep.detail())
                            .addValue("status", rep.status())
                            .addValue("resolvedBy", rep.resolvedBy())
                            .addValue("resolvedAt", parseTimestamp(rep.resolvedAt())));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_report tam loi: {}", ex.getMessage());
        }
    }

    public void syncTakedownToDb(TakedownRequestRecord td) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || td == null) return;
        try {
            jdbc.update("""
                    INSERT INTO takedown_request (
                        id, video_id, requester_name, requester_email, claim_type,
                        evidence_url, description, status, handled_by, handled_at
                    ) VALUES (
                        :id, :videoId, :name, :email, :claimType,
                        :evidence, :desc, :status, :handledBy, :handledAt
                    )
                    ON CONFLICT (id) DO UPDATE
                    SET status = EXCLUDED.status,
                        handled_by = EXCLUDED.handled_by,
                        handled_at = EXCLUDED.handled_at
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", td.id())
                            .addValue("videoId", td.videoId())
                            .addValue("name", td.requesterName())
                            .addValue("email", td.requesterEmail())
                            .addValue("claimType", td.claimType())
                            .addValue("evidence", td.evidenceUrl() == null ? "" : td.evidenceUrl())
                            .addValue("desc", td.description() == null ? "" : td.description())
                            .addValue("status", td.status())
                            .addValue("handledBy", td.handledBy())
                            .addValue("handledAt", parseTimestamp(td.handledAt())));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo takedown_request tam loi: {}", ex.getMessage());
        }
    }

    public void syncCommentToDb(AdultCommentRecord c) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || c == null) return;
        try {
            jdbc.update("""
                    INSERT INTO adult_comment (id, video_id, user_id, parent_id, body, status, updated_at)
                    VALUES (:id, :videoId, :userId, :parentId, :body, :status, NOW())
                    ON CONFLICT (id) DO UPDATE
                    SET status = EXCLUDED.status,
                        body = EXCLUDED.body,
                        updated_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", c.id())
                            .addValue("videoId", c.videoId())
                            .addValue("userId", c.userId())
                            .addValue("parentId", c.parentId())
                            .addValue("body", c.body())
                            .addValue("status", c.status()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_comment tam loi: {}", ex.getMessage());
        }
    }

    public void syncWatchHistoryToDb(AdultWatchHistoryRecord h) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || h == null) return;
        try {
            jdbc.update("""
                    INSERT INTO adult_watch_history (user_id, video_id, position_sec, duration_sec, last_watched_at)
                    VALUES (:userId, :videoId, :pos, :dur, NOW())
                    ON CONFLICT (user_id, video_id) DO UPDATE
                    SET position_sec = EXCLUDED.position_sec,
                        duration_sec = EXCLUDED.duration_sec,
                        last_watched_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("userId", h.userId())
                            .addValue("videoId", h.videoId())
                            .addValue("pos", h.positionSec())
                            .addValue("dur", h.durationSec()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_watch_history tam loi: {}", ex.getMessage());
        }
    }

    public void syncReactionToDb(long videoId, String userId, String reactionOrNull) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || !hasText(userId)) return;
        try {
            if (!hasText(reactionOrNull)) {
                jdbc.update("DELETE FROM adult_video_reaction WHERE video_id = :videoId AND user_id = :userId",
                        new MapSqlParameterSource().addValue("videoId", videoId).addValue("userId", userId));
            } else {
                jdbc.update("""
                        INSERT INTO adult_video_reaction (video_id, user_id, reaction)
                        VALUES (:videoId, :userId, :reaction)
                        ON CONFLICT (video_id, user_id) DO UPDATE SET reaction = EXCLUDED.reaction
                        """,
                        new MapSqlParameterSource()
                                .addValue("videoId", videoId)
                                .addValue("userId", userId)
                                .addValue("reaction", reactionOrNull));
            }
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_video_reaction tam loi: {}", ex.getMessage());
        }
    }

    public void syncDailyStatToDb(AdultDailyStatRecord stat) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || stat == null) return;
        try {
            java.sql.Date sqlDate = java.sql.Date.valueOf(stat.statDate());
            jdbc.update("""
                    INSERT INTO adult_daily_video_stat (stat_date, video_id, views, unique_viewers, likes)
                    VALUES (:d, :vid, :views, 0, :likes)
                    ON CONFLICT (stat_date, video_id) DO UPDATE
                    SET views = EXCLUDED.views,
                        likes = EXCLUDED.likes
                    """,
                    new MapSqlParameterSource()
                            .addValue("d", sqlDate)
                            .addValue("vid", stat.videoId())
                            .addValue("views", stat.views())
                            .addValue("likes", stat.likes()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_daily_video_stat tam loi: {}", ex.getMessage());
        }
    }

    public void syncSocialProfileToDb(SocialProfileRecord p) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || p == null) return;
        try {
            String privacyJson = mapper.writeValueAsString(java.util.Map.of(
                    "profileVisibility", p.profileVisibility(),
                    "whoCanFriendRequest", p.whoCanFriendRequest(),
                    "whoCanInviteRoom", p.whoCanInviteRoom(),
                    "showOnline", p.showOnline()
            ));
            jdbc.update("""
                    INSERT INTO adult_user_profile (user_id, handle, bio, privacy_json, updated_at)
                    VALUES (:userId, :handle, :bio, CAST(:privacy AS jsonb), NOW())
                    ON CONFLICT (user_id) DO UPDATE
                    SET handle = EXCLUDED.handle,
                        bio = EXCLUDED.bio,
                        privacy_json = EXCLUDED.privacy_json,
                        updated_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("userId", p.userId())
                            .addValue("handle", p.handle().isEmpty() ? null : p.handle())
                            .addValue("bio", p.bio())
                            .addValue("privacy", privacyJson));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo social profile tam loi: {}", ex.getMessage());
        }
    }

    public void syncFriendshipToDb(FriendshipRecord f) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || f == null) return;
        try {
            jdbc.update("""
                    INSERT INTO social_friendship (requester_id, addressee_id, status, updated_at)
                    VALUES (:req, :add, :status, NOW())
                    ON CONFLICT (requester_id, addressee_id) DO UPDATE
                    SET status = EXCLUDED.status, updated_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("req", f.requesterId())
                            .addValue("add", f.addresseeId())
                            .addValue("status", f.status()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo social_friendship tam loi: {}", ex.getMessage());
        }
    }

    public void deleteFriendshipFromDb(String userA, String userB) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || !hasText(userA) || !hasText(userB)) return;
        try {
            jdbc.update("""
                    DELETE FROM social_friendship
                    WHERE (requester_id = :a AND addressee_id = :b)
                       OR (requester_id = :b AND addressee_id = :a)
                    """,
                    new MapSqlParameterSource().addValue("a", userA).addValue("b", userB));
        } catch (Exception ex) {
            log.warn("[adult-store] Xoa social_friendship tam loi: {}", ex.getMessage());
        }
    }

    public void syncBlockToDb(String blockerId, String blockedId, boolean active) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || !hasText(blockerId) || !hasText(blockedId)) return;
        try {
            if (active) {
                jdbc.update("""
                        INSERT INTO social_block (blocker_id, blocked_id)
                        VALUES (:blocker, :blocked)
                        ON CONFLICT (blocker_id, blocked_id) DO NOTHING
                        """,
                        new MapSqlParameterSource().addValue("blocker", blockerId).addValue("blocked", blockedId));
            } else {
                jdbc.update("DELETE FROM social_block WHERE blocker_id = :blocker AND blocked_id = :blocked",
                        new MapSqlParameterSource().addValue("blocker", blockerId).addValue("blocked", blockedId));
            }
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo social_block tam loi: {}", ex.getMessage());
        }
    }

    public void syncDmToDb(DirectMessageRecord dm) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || dm == null) return;
        try {
            jdbc.update("""
                    INSERT INTO social_dm_message (id, sender_id, recipient_id, body, read_at)
                    VALUES (:id, :sender, :recipient, :body, :readAt)
                    ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, read_at = EXCLUDED.read_at
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", dm.id())
                            .addValue("sender", dm.senderId())
                            .addValue("recipient", dm.recipientId())
                            .addValue("body", dm.body())
                            .addValue("readAt", parseTimestamp(dm.readAt())));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo social_dm_message tam loi: {}", ex.getMessage());
        }
    }

    public void syncNotificationToDb(SocialNotificationRecord n) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || n == null) return;
        try {
            jdbc.update("""
                    INSERT INTO social_notification (id, user_id, kind, title, body, link_url, read_at)
                    VALUES (:id, :userId, :kind, :title, :body, :linkUrl, :readAt)
                    ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body, read_at = EXCLUDED.read_at
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", n.id())
                            .addValue("userId", n.userId())
                            .addValue("kind", n.kind())
                            .addValue("title", n.title())
                            .addValue("body", n.body() == null ? "" : n.body())
                            .addValue("linkUrl", n.linkUrl() == null ? "" : n.linkUrl())
                            .addValue("readAt", parseTimestamp(n.readAt())));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo social_notification tam loi: {}", ex.getMessage());
        }
    }

    public void syncLedgerToDb(ContributorLedgerRecord entry) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || entry == null) return;
        try {
            jdbc.update("""
                    INSERT INTO contributor_ledger (id, user_id, reason_code, delta_points, ref_video_id, note)
                    VALUES (:id, :userId, :reason, :delta, :vid, :note)
                    ON CONFLICT (id) DO NOTHING
                    """,
                    new MapSqlParameterSource()
                            .addValue("id", entry.id())
                            .addValue("userId", entry.userId())
                            .addValue("reason", entry.reasonCode())
                            .addValue("delta", entry.deltaPoints())
                            .addValue("vid", entry.refVideoId())
                            .addValue("note", entry.note() == null ? "" : entry.note()));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo contributor_ledger tam loi: {}", ex.getMessage());
        }
    }

    public void syncRoomLogToDb(String roomCode, String hostUserId, Long videoId, int maxMembers, String eventType, String detailJson) {
        NamedParameterJdbcTemplate jdbc = jdbc();
        if (jdbc == null || !hasText(roomCode)) return;
        try {
            jdbc.update("""
                    INSERT INTO adult_watch_room_log (room_code, host_user_id, video_id, max_members, event_type, detail_json)
                    VALUES (:code, :host, :vid, :maxM, :ev, CAST(:detail AS jsonb))
                    """,
                    new MapSqlParameterSource()
                            .addValue("code", roomCode)
                            .addValue("host", hostUserId)
                            .addValue("vid", videoId)
                            .addValue("maxM", maxMembers)
                            .addValue("ev", eventType)
                            .addValue("detail", hasText(detailJson) ? detailJson : "{}"));
        } catch (Exception ex) {
            log.warn("[adult-store] Dong bo adult_watch_room_log tam loi: {}", ex.getMessage());
        }
    }

    // ------------------------------------------------------------------ Mutable transaction view

    public static final class MutableState {
        public long nextVideoId;
        public long nextApplicationId;
        public long nextJobId;
        public long nextReviewId;
        public long nextTermId;
        public long nextReportId;
        public long nextTakedownId;
        public long nextCommentId;
        public long nextLedgerId;
        public long nextFriendshipId;
        public long nextDmId;
        public long nextNotificationId;
        public long nextRoomMessageId;
        public long nextPayoutId;
        public long nextCommunityPostId;
        public final List<AdultCategoryRecord> categories;
        public final List<AdultVideoRecord> videos;
        public final List<UploaderApplicationRecord> applications;
        public final List<AdultTranscodeJobRecord> jobs;
        public final List<ModerationReviewRecord> reviews;
        public final List<BlockedHashRecord> blockedHashes;
        public final List<BannedTermRecord> bannedTerms;
        public final List<AdultReportRecord> reports;
        public final List<TakedownRequestRecord> takedowns;
        public final List<AdultAuditRecord> audits;
        public final List<AdultCommentRecord> comments;
        public final List<AdultWatchHistoryRecord> watchHistory;
        public final List<AdultPinConfigRecord> pinConfigs;
        public final List<ContributorLedgerRecord> ledgerEntries;
        public final List<SocialProfileRecord> socialProfiles;
        public final List<FriendshipRecord> friendships;
        public final List<UserBlockRecord> blocks;
        public final List<DirectMessageRecord> directMessages;
        public final List<SocialNotificationRecord> notifications;
        public final List<AdultRoomRecord> rooms;
        public final List<AdultRoomMessageRecord> roomMessages;
        public final List<AdultVideoReactionRecord> reactions;
        public final List<AdultFavoriteRecord> favorites;
        public final List<AdultDailyStatRecord> dailyStats;
        public final List<AdultPayoutRequestRecord> payoutRequests;
        public final List<AdultCommunityPostRecord> communityPosts;
        public final List<ChannelSubscriptionRecord> channelSubscriptions;

        MutableState(PersistedAdultState src) {
            this.nextVideoId = src.nextVideoId();
            this.nextApplicationId = src.nextApplicationId();
            this.nextJobId = src.nextJobId();
            this.nextReviewId = src.nextReviewId();
            this.nextTermId = src.nextTermId();
            this.nextReportId = src.nextReportId();
            this.nextTakedownId = src.nextTakedownId();
            this.nextCommentId = src.nextCommentId();
            this.nextLedgerId = src.nextLedgerId();
            this.nextFriendshipId = src.nextFriendshipId();
            this.nextDmId = src.nextDmId();
            this.nextNotificationId = src.nextNotificationId();
            this.nextRoomMessageId = src.nextRoomMessageId();
            this.nextPayoutId = src.nextPayoutId();
            this.nextCommunityPostId = src.nextCommunityPostId();
            this.categories = new ArrayList<>(src.categories());
            this.videos = new ArrayList<>(src.videos());
            this.applications = new ArrayList<>(src.applications());
            this.jobs = new ArrayList<>(src.jobs());
            this.reviews = new ArrayList<>(src.reviews());
            this.blockedHashes = new ArrayList<>(src.blockedHashes());
            this.bannedTerms = new ArrayList<>(src.bannedTerms());
            this.reports = new ArrayList<>(src.reports());
            this.takedowns = new ArrayList<>(src.takedowns());
            this.audits = new ArrayList<>(src.audits());
            this.comments = new ArrayList<>(src.comments());
            this.watchHistory = new ArrayList<>(src.watchHistory());
            this.pinConfigs = new ArrayList<>(src.pinConfigs());
            this.ledgerEntries = new ArrayList<>(src.ledgerEntries());
            this.socialProfiles = new ArrayList<>(src.socialProfiles());
            this.friendships = new ArrayList<>(src.friendships());
            this.blocks = new ArrayList<>(src.blocks());
            this.directMessages = new ArrayList<>(src.directMessages());
            this.notifications = new ArrayList<>(src.notifications());
            this.rooms = new ArrayList<>(src.rooms());
            this.roomMessages = new ArrayList<>(src.roomMessages());
            this.reactions = new ArrayList<>(src.reactions());
            this.favorites = new ArrayList<>(src.favorites());
            this.dailyStats = new ArrayList<>(src.dailyStats());
            this.payoutRequests = new ArrayList<>(src.payoutRequests());
            this.communityPosts = new ArrayList<>(src.communityPosts());
            this.channelSubscriptions = new ArrayList<>(src.channelSubscriptions());
        }

        PersistedAdultState toImmutable() {
            return new PersistedAdultState(
                    nextVideoId, nextApplicationId, nextJobId, nextReviewId, nextTermId,
                    nextReportId, nextTakedownId,
                    nextCommentId, nextLedgerId, nextFriendshipId, nextDmId, nextNotificationId, nextRoomMessageId,
                    nextPayoutId, nextCommunityPostId,
                    categories, videos, applications, jobs, reviews,
                    blockedHashes, bannedTerms, reports, takedowns, audits,
                    comments, watchHistory, pinConfigs, ledgerEntries, socialProfiles,
                    friendships, blocks, directMessages, notifications, rooms, roomMessages,
                    reactions, favorites, dailyStats, payoutRequests, communityPosts, channelSubscriptions
            );
        }
    }

    // ------------------------------------------------------------------ Persistence & helpers

    private PersistedAdultState loadOrSeed() {
        if (storageFile == null || !Files.exists(storageFile)) {
            this.storeLoadFailed = false;
            return PersistedAdultState.defaults();
        }
        try {
            PersistedAdultState loaded = mapper.readValue(Files.readString(storageFile), PersistedAdultState.class);
            this.storeLoadFailed = false;
            if (loaded == null) {
                return PersistedAdultState.defaults();
            }
            if (loaded.categories().isEmpty()) {
                return new PersistedAdultState(
                        loaded.nextVideoId(), loaded.nextApplicationId(), loaded.nextJobId(),
                        loaded.nextReviewId(), loaded.nextTermId(), loaded.nextReportId(),
                        loaded.nextTakedownId(),
                        loaded.nextCommentId(), loaded.nextLedgerId(), loaded.nextFriendshipId(),
                        loaded.nextDmId(), loaded.nextNotificationId(), loaded.nextRoomMessageId(),
                        loaded.nextPayoutId(), loaded.nextCommunityPostId(),
                        defaultCategories(),
                        loaded.videos(), loaded.applications(), loaded.jobs(), loaded.reviews(),
                        loaded.blockedHashes(), loaded.bannedTerms(), loaded.reports(),
                        loaded.takedowns(), loaded.audits(),
                        loaded.comments(), loaded.watchHistory(), loaded.pinConfigs(),
                        loaded.ledgerEntries(), loaded.socialProfiles(), loaded.friendships(),
                        loaded.blocks(), loaded.directMessages(), loaded.notifications(),
                        loaded.rooms(), loaded.roomMessages(),
                        loaded.reactions(), loaded.favorites(), loaded.dailyStats(),
                        loaded.payoutRequests(), loaded.communityPosts(), loaded.channelSubscriptions()
                );
            }
            return loaded;
        } catch (Exception ex) {
            this.storeLoadFailed = true;
            log.warn("[adult-store] Khong doc duoc {}: {} — tam khoa ghi de tu dong.", storageFile, ex.getMessage());
            return PersistedAdultState.defaults();
        }
    }

    private void persistToDisk(PersistedAdultState next) {
        if (storageFile == null) {
            return;
        }
        if (storeLoadFailed) {
            throw new IllegalStateException(
                    "Tệp dữ liệu kho Phim 18+ bị hỏng lúc khởi động — tạm khóa ghi đè để tránh mất dữ liệu.");
        }
        try {
            // Stream JSON gon khong pretty-print ra tep tam roi move nguyen tu de giam dung luong & heap
            Path absTarget = storageFile.toAbsolutePath();
            Path parent = absTarget.getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }
            String prefix = absTarget.getFileName() != null ? absTarget.getFileName().toString() : "data";
            Path temp = Files.createTempFile(parent != null ? parent : Path.of("."), prefix + ".", ".tmp");
            try {
                mapper.writeValue(temp.toFile(), next);
                try {
                    Files.move(temp, absTarget, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException ignored) {
                    Files.move(temp, absTarget, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temp);
            }
        } catch (IOException | RuntimeException ex) {
            log.error("[adult-store] Khong ghi duoc {}: {}", storageFile, ex.getMessage());
            throw new IllegalStateException("Không lưu được dữ liệu kho Phim 18+: " + ex.getMessage(), ex);
        }
    }

    private NamedParameterJdbcTemplate jdbc() {
        return adultJdbcProvider != null ? adultJdbcProvider.getIfAvailable() : null;
    }

    private static Timestamp parseTimestamp(String iso) {
        if (!hasText(iso)) return null;
        try {
            return Timestamp.from(Instant.parse(iso.trim()));
        } catch (Exception ex) {
            return null;
        }
    }

    private static Path resolveStorePath(AdminProperties adminProperties) {
        Path sources = Path.of(adminProperties.sourcesFile());
        Path parent = sources.getParent();
        return parent == null ? Path.of(STORE_FILE_NAME) : parent.resolve(STORE_FILE_NAME);
    }
}
