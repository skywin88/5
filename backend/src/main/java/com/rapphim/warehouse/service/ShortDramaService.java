package com.rapphim.warehouse.service;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.CacheConfig;
import com.rapphim.warehouse.dto.CustomSource;
import com.rapphim.warehouse.dto.Episode;
import com.rapphim.warehouse.dto.EpisodeServer;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.ProviderType;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.provider.MovieProvider;
import com.rapphim.warehouse.provider.ProviderSupport;
import com.rapphim.warehouse.service.MovieViewService.TrackedMovie;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroSlideItem;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ShortDramaStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioService;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.cache.CacheManager;
import org.springframework.context.annotation.Lazy;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeSet;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import java.util.stream.Collectors;

/**
 * Kho Phim Ngan doc lap: dong bo phim ngan {@code phimngan} tu MeoPhim XAPI,
 * luu tru snapshot + chi tiet tap cuc bo va quan ly cac nguon tu them ({@code short-*}).
 */
@Service
public class ShortDramaService {

    private static final Logger log = LoggerFactory.getLogger(ShortDramaService.class);
    private static final int PAGE_SIZE = 64;
    private static final int XAPI_PAGE_LIMIT = 50;
    private static final int MAX_XAPI_PAGES = 200;
    private static final int MAX_JSON_BYTES = 4 * 1024 * 1024;
    // shortcut: chi cao toi da 40 trang x 64 phim moi nguon custom short-*, nang len khi nguon co kho lon hon.
    private static final int MAX_SOURCE_PAGES = 40;
    private static final String SNAPSHOT_FILE_NAME = "short-dramas.json";
    private static final String DETAILS_FILE_NAME = "short-drama-details.json";
    private static final String LEGACY_CURSOR = "phimaihot-local";
    private static final String XAPI_CURSOR_PREFIX = "xapi:";
    private static final String R2_CURSOR_PREFIX = "r2-v1:";
    private static final String DEFAULT_R2_BUCKET = "helloworld";
    private static final String R2_REGION = "auto";
    private static final String R2_SERVICE = "s3";
    private static final String EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    private static final int R2_FETCH_WORKERS = 8;
    private static final Pattern TAP_SLUG_RE = Pattern.compile("^tap-\\d+.*$", Pattern.CASE_INSENSITIVE);
    private static final Pattern WHITESPACE_RE = Pattern.compile("\\s+");
    private static final Pattern COMBINING_MARKS_RE = Pattern.compile("\\p{InCombiningDiacriticalMarks}+");
    private static final DateTimeFormatter XAPI_TS_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter SLOT_KEY_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd-HH");
    private static final DateTimeFormatter AMZ_DATE_FMT = DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter AMZ_STAMP_FMT = DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneOffset.UTC);
    private static final Set<String> DIRECT_VIDEO_EXTS = Set.of(".mp4", ".webm", ".mov", ".m4v");

    /** Tien to id cua cac nguon do muc Phim Ngan quan ly (khop mau id cua CustomSource). */
    public static final String SHORT_SOURCE_PREFIX = "short-";
    public static final String BUILT_IN_SOURCE = "phimngan";
    public static final String BUILT_IN_SOURCE_NAME = "MeoPhim XAPI (Kho Phim Ngắn)";
    public static final String BUILT_IN_R2_SOURCE_NAME = "Cloudflare R2 + MeoPhim";
    public static final String BUILT_IN_BASE_URL = "https://xapi.meophim.net";
    public static final String BUILT_IN_MEDIA_BASE_URL = "https://api.meophim.net";
    public static final String BUILT_IN_DOMAIN = "meophim.net";
    public static final String ACCESS_UNLOCK_ALL = "UNLOCK_ALL";
    public static final String ACCESS_FREE_FIRST_N = "FREE_FIRST_N";
    public static final String ACCESS_LOCK_ALL = "LOCK_ALL";

    private final MovieService movieService;
    private final CustomSourceService customSources;
    private final ObjectProvider<AdminStudioService> studioProvider;
    private final ObjectProvider<MovieViewService> movieViewProvider;
    private final ObjectProvider<SettingsService> settingsProvider;
    private final ObjectProvider<CacheManager> cacheManagerProvider;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final Path snapshotFile;
    private final ObjectMapper mapper;
    private final String testApiBaseUrl;
    private final String testMediaBaseUrl;
    private final String testApiDomain;
    private final String testApiKey;
    private final String testR2Endpoint;
    private final String testR2Bucket;
    private final String testR2AccessKey;
    private final String testR2SecretKey;
    private final boolean enforcePublicUrl;
    private final HttpClient httpClient;
    private final ExecutorService executor = Executors.newFixedThreadPool(4, r -> {
        Thread t = new Thread(r, "short-drama-crawler");
        t.setDaemon(true);
        return t;
    });
    private final Map<String, SourceStatus> statuses = new ConcurrentHashMap<>();
    private final Cache<HubCacheKey, ShortDramaHubPayload> hubCache = Caffeine.newBuilder()
            .maximumSize(8)
            .expireAfterWrite(Duration.ofSeconds(60))
            .build();
    private final AtomicLong catalogVersion = new AtomicLong(1L);

    private final Object stateLock = new Object();
    private final Object scheduleLock = new Object();
    private volatile ShortDramaSnapshot state;
    private volatile boolean snapshotLoadFailed;
    private volatile boolean detailsLoadFailed;
    private volatile Map<String, MovieDetail> localDetails = Map.of();
    private volatile CachedCatalogView catalogView;
    private volatile Set<String> cachedDisabledSources = Set.of();
    private volatile long lastAutoIntervalRunMs = 0L;

    @Autowired
    public ShortDramaService(
            AdminProperties adminProperties,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<MovieViewService> movieViewProvider,
            ObjectProvider<SettingsService> settingsProvider,
            ObjectProvider<CacheManager> cacheManagerProvider,
            @Lazy ObjectProvider<AdminStateService> adminStateProvider
    ) {
        this(resolveSnapshotPath(adminProperties), mapper, movieService, customSources,
                studioProvider, movieViewProvider, settingsProvider, cacheManagerProvider, adminStateProvider,
                null, null, null, null, null, null, null, null, true, defaultHttpClient());
    }

    public ShortDramaService(
            AdminProperties adminProperties,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<MovieViewService> movieViewProvider,
            ObjectProvider<SettingsService> settingsProvider,
            ObjectProvider<CacheManager> cacheManagerProvider
    ) {
        this(resolveSnapshotPath(adminProperties), mapper, movieService, customSources,
                studioProvider, movieViewProvider, settingsProvider, cacheManagerProvider, null,
                null, null, null, null, null, null, null, null, true, defaultHttpClient());
    }

    public ShortDramaService(
            AdminProperties adminProperties,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<MovieViewService> movieViewProvider,
            ObjectProvider<SettingsService> settingsProvider
    ) {
        this(resolveSnapshotPath(adminProperties), mapper, movieService, customSources,
                studioProvider, movieViewProvider, settingsProvider, null, null,
                null, null, null, null, null, null, null, null, true, defaultHttpClient());
    }

    public ShortDramaService(
            AdminProperties adminProperties,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<MovieViewService> movieViewProvider
    ) {
        this(resolveSnapshotPath(adminProperties), mapper, movieService, customSources,
                studioProvider, movieViewProvider, null, null, null,
                null, null, null, null, null, null, null, null, true, defaultHttpClient());
    }

    /** Ham dung rut gon cho test: khong co nguon tu them. */
    public ShortDramaService(Path snapshotFile, ObjectMapper mapper) {
        this(snapshotFile, mapper, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, true, defaultHttpClient());
    }

    public ShortDramaService(
            Path snapshotFile,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources
    ) {
        this(snapshotFile, mapper, movieService, customSources, null, null, null, null, null,
                null, null, null, null, null, null, null, null, true, defaultHttpClient());
    }

    ShortDramaService(
            Path snapshotFile,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<MovieViewService> movieViewProvider,
            ObjectProvider<SettingsService> settingsProvider,
            String testApiBaseUrl,
            String testMediaBaseUrl,
            String testApiDomain,
            String testApiKey,
            HttpClient httpClient
    ) {
        this(snapshotFile, mapper, movieService, customSources, studioProvider, movieViewProvider, settingsProvider, null, null,
                testApiBaseUrl, testMediaBaseUrl, testApiDomain, testApiKey,
                null, null, null, null,
                testApiBaseUrl == null && testMediaBaseUrl == null, httpClient);
    }

    ShortDramaService(
            Path snapshotFile,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<MovieViewService> movieViewProvider,
            ObjectProvider<SettingsService> settingsProvider,
            String testApiBaseUrl,
            String testMediaBaseUrl,
            String testApiDomain,
            String testApiKey,
            String testR2Endpoint,
            String testR2Bucket,
            String testR2AccessKey,
            String testR2SecretKey,
            HttpClient httpClient
    ) {
        this(snapshotFile, mapper, movieService, customSources, studioProvider, movieViewProvider, settingsProvider, null, null,
                testApiBaseUrl, testMediaBaseUrl, testApiDomain, testApiKey,
                testR2Endpoint, testR2Bucket, testR2AccessKey, testR2SecretKey,
                testApiBaseUrl == null && testR2Endpoint == null && testMediaBaseUrl == null, httpClient);
    }

    private ShortDramaService(
            Path snapshotFile,
            ObjectMapper mapper,
            MovieService movieService,
            CustomSourceService customSources,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<MovieViewService> movieViewProvider,
            ObjectProvider<SettingsService> settingsProvider,
            ObjectProvider<CacheManager> cacheManagerProvider,
            ObjectProvider<AdminStateService> adminStateProvider,
            String testApiBaseUrl,
            String testMediaBaseUrl,
            String testApiDomain,
            String testApiKey,
            String testR2Endpoint,
            String testR2Bucket,
            String testR2AccessKey,
            String testR2SecretKey,
            boolean enforcePublicUrl,
            HttpClient httpClient
    ) {
        this.snapshotFile = snapshotFile;
        this.mapper = mapper;
        this.movieService = movieService;
        this.customSources = customSources;
        this.studioProvider = studioProvider;
        this.movieViewProvider = movieViewProvider;
        this.settingsProvider = settingsProvider;
        this.cacheManagerProvider = cacheManagerProvider;
        this.adminStateProvider = adminStateProvider;
        this.testApiBaseUrl = testApiBaseUrl != null ? normalizeBaseUrl(testApiBaseUrl, BUILT_IN_BASE_URL) : null;
        this.testMediaBaseUrl = testMediaBaseUrl != null ? normalizeBaseUrl(testMediaBaseUrl, BUILT_IN_MEDIA_BASE_URL) : null;
        this.testApiDomain = testApiDomain;
        this.testApiKey = testApiKey;
        this.testR2Endpoint = hasText(testR2Endpoint) ? normalizeBaseUrl(testR2Endpoint, "") : null;
        this.testR2Bucket = testR2Bucket;
        this.testR2AccessKey = testR2AccessKey;
        this.testR2SecretKey = testR2SecretKey;
        this.enforcePublicUrl = enforcePublicUrl;
        this.httpClient = httpClient != null ? httpClient : defaultHttpClient();
        synchronized (stateLock) {
            this.state = loadSnapshot();
            this.localDetails = loadLocalDetails();
            refreshCatalogViewLocked(this.state);
        }
    }

    @PreDestroy
    void shutdown() {
        executor.shutdownNow();
    }

    @EventListener(ApplicationReadyEvent.class)
    public void warmUpOnStartup() {
        if (snapshotLoadFailed) {
            return;
        }
        ShortDramaSnapshot current = state;
        boolean autoEnabled = current.schedule().autoSyncEnabled();
        boolean catalogEmpty = current.items().isEmpty();
        if (!autoEnabled && !catalogEmpty) {
            return;
        }
        boolean hasR2 = isR2Configured();
        boolean hasXapi = hasText(resolveApiKey());
        if (!hasR2 && !hasXapi) {
            return;
        }
        String cursor = current.removedCursor();
        boolean needsFullSync = catalogEmpty
                || LEGACY_CURSOR.equals(cursor)
                || (hasR2 && (cursor == null || !cursor.startsWith(R2_CURSOR_PREFIX)));
        if (!needsFullSync) {
            return;
        }
        CompletableFuture.runAsync(() -> {
            try {
                syncBuiltIn(true);
            } catch (Exception ex) {
                log.warn("[short-dramas] Dong bo kho phim ngan khi khoi dong tam loi: {}", ex.getMessage());
            }
        }, executor);
    }

    /** Kiem tra lich quet tu dong moi phut tren RAM; chi quet R2/XAPI/nguon tuy chinh khi dung lich va dang bat. */
    @Scheduled(cron = "0 * * * * *", zone = "Asia/Ho_Chi_Minh")
    public void scheduledAutoUpdate() {
        evaluateScheduleAndRun(ZonedDateTime.now(VN_ZONE));
    }

    /** Cao lai cac nguon custom do quan tri them (duoc goi boi evaluateScheduleAndRun). */
    public void scheduledSourceRecrawl() {
        if (snapshotLoadFailed || customSources == null) return;
        for (CustomSource src : customSources.all()) {
            if (isShortSource(src.id()) && src.enabled() && tryAcquireCrawlSlot(src.id())) {
                crawlSourceNow(src.id());
            }
        }
    }

    public ShortCrawlSchedule getSchedule() {
        return state.schedule();
    }

    public synchronized ShortCrawlSchedule updateSchedule(ShortScheduleUpdateInput input) {
        if (snapshotLoadFailed) {
            throw new IllegalStateException("Dữ liệu snapshot Phim Ngắn đang lỗi đọc, tạm khóa cập nhật lịch.");
        }
        ShortDramaSnapshot current = state;
        ShortCrawlSchedule base = current.schedule();
        if (input == null) {
            return base;
        }
        boolean autoEnabled = input.autoSyncEnabled() != null ? input.autoSyncEnabled() : base.autoSyncEnabled();
        String mode = input.scheduleMode() != null
                ? validateScheduleMode(input.scheduleMode())
                : base.scheduleMode();
        String hours = input.scheduleHours() != null
                ? validateAndNormalizeScheduleHours(input.scheduleHours())
                : base.scheduleHours();
        int interval = input.intervalMinutes() != null
                ? clampScheduleInterval(input.intervalMinutes())
                : base.intervalMinutes();
        ShortCrawlSchedule next = new ShortCrawlSchedule(autoEnabled, mode, hours, interval, base.lastSlotKey());
        commitSnapshot(current.withSchedule(next));
        return next;
    }

    public boolean evaluateScheduleAndRun(ZonedDateTime nowVn) {
        if (snapshotLoadFailed || nowVn == null) {
            return false;
        }
        ShortCrawlSchedule cfg = state.schedule();
        if (!cfg.autoSyncEnabled()) {
            return false;
        }
        boolean shouldRun = false;
        long nowMs = nowVn.toInstant().toEpochMilli();
        synchronized (scheduleLock) {
            cfg = state.schedule();
            if (!cfg.autoSyncEnabled()) {
                return false;
            }
            if ("interval".equalsIgnoreCase(cfg.scheduleMode())) {
                long intervalMs = Math.max(60, cfg.intervalMinutes()) * 60_000L;
                long lastRun = Math.max(lastAutoIntervalRunMs, state.syncedAtMs());
                if (lastRun <= 0L || (nowMs - lastRun) >= intervalMs) {
                    lastAutoIntervalRunMs = nowMs;
                    shouldRun = true;
                }
            } else if (nowVn.getMinute() == 0 && parseScheduleHours(cfg.scheduleHours()).contains(nowVn.getHour())) {
                String slotKey = nowVn.format(SLOT_KEY_FMT);
                if (!slotKey.equals(cfg.lastSlotKey())) {
                    lastAutoIntervalRunMs = nowMs;
                    ShortCrawlSchedule marked = new ShortCrawlSchedule(
                            cfg.autoSyncEnabled(), cfg.scheduleMode(), cfg.scheduleHours(),
                            cfg.intervalMinutes(), slotKey);
                    commitSnapshot(state.withSchedule(marked));
                    shouldRun = true;
                }
            }
        }
        if (!shouldRun) {
            return false;
        }
        if ((isR2Configured() || hasText(resolveApiKey())) && tryAcquireCrawlSlot(BUILT_IN_SOURCE)) {
            syncBuiltInNow();
        }
        scheduledSourceRecrawl();
        return true;
    }

    // ------------------------------------------------------------------ chi tiet cuc bo & MovieProvider offline

    /** Tra ve chi tiet phim ngan da luu cuc bo (khong goi mang). */
    public Optional<MovieDetail> findLocalDetail(String slug) {
        if (slug == null || slug.isBlank() || localDetails.isEmpty()) {
            return Optional.empty();
        }
        String target = normSlug(slug);
        MovieDetail detail = localDetails.get(target);
        if (detail == null) {
            return Optional.empty();
        }
        String provider = hasText(detail.provider()) ? lower(detail.provider()) : BUILT_IN_SOURCE;
        if (state.hidden().contains(provider + ":" + target) || disabledSourceIds().contains(provider)) {
            return Optional.empty();
        }
        return Optional.of(detail);
    }

    /** Hop dong {@link MovieProvider} chay 100% offline tren kho Phim Ngan cuc bo. */
    public MovieProvider asMovieProvider() {
        return new OfflineShortDramaProvider();
    }

    /** Provider du phong rong (offline) dung khi khong co bean ShortDramaService trong test co lap. */
    public static MovieProvider emptyOfflineMovieProvider() {
        return EmptyOfflineProvider.INSTANCE;
    }

    // ------------------------------------------------------------------ doc cong khai & tim kiem nhanh

    public PageResponse<MovieSummary> latestShortDramas(int page, int limit) {
        return listShortDramas(page, limit, null);
    }

    public record ShortSeoEntry(String slug, String provider, String modifiedAt) {}

    /** Tra ve danh sach slug phim ngan phuc vu sitemap SEO. */
    public List<ShortSeoEntry> listSeoEntries(int limit) {
        int safeLimit = Math.max(1, Math.min(1000, limit));
        CachedCatalogView view = ensureCatalogView();
        List<MovieSummary> items = view.visibleItems();
        int cap = Math.min(safeLimit, items.size());
        List<ShortSeoEntry> out = new ArrayList<>(cap);
        for (int i = 0; i < cap; i++) {
            MovieSummary m = items.get(i);
            if (m != null && hasText(m.slug())) {
                out.add(new ShortSeoEntry(m.slug(), m.provider(), m.modifiedAt()));
            }
        }
        return List.copyOf(out);
    }

    public PageResponse<MovieSummary> listShortDramas(int page, int limit) {
        return listShortDramas(page, limit, null);
    }

    public PageResponse<MovieSummary> listShortDramas(int page, int limit, String categorySlug) {
        return listShortDramas(page, limit, categorySlug, null);
    }

    public PageResponse<MovieSummary> listShortDramas(int page, int limit, String categorySlug, String sort) {
        int safePage = Math.max(1, page);
        int safeLimit = Math.max(1, Math.min(PAGE_SIZE, limit));

        CachedCatalogView view = ensureCatalogView();
        List<MovieSummary> filtered = filterByCategory(view.visibleItems(), categorySlug);
        if ("most_viewed".equalsIgnoreCase(sort == null ? "" : sort.trim())) {
            filtered = sortMostViewed(filtered);
        }

        int from = (safePage - 1) * safeLimit;
        List<MovieSummary> slice = from >= filtered.size()
                ? List.of()
                : filtered.subList(from, Math.min(from + safeLimit, filtered.size()));
        // Tra provider=null de moi the giu nguyen movie.provider cua tung nguon.
        return PageResponse.of(slice, PageMeta.of(safePage, safeLimit, filtered.size()), null);
    }

    private List<MovieSummary> sortMostViewed(List<MovieSummary> filtered) {
        if (filtered.size() <= 1) {
            return filtered;
        }
        MovieViewService viewSvc = movieViewProvider != null ? movieViewProvider.getIfAvailable() : null;
        Map<String, Long> viewsBySlug = collectPhimNganViews(viewSvc, toVisibleSlugSet(filtered));
        Map<String, Long> lastViewedBySlug = new HashMap<>();
        if (viewSvc != null && !viewsBySlug.isEmpty()) {
            for (TrackedMovie tm : viewSvc.snapshotTrackedMovies()) {
                if (tm != null && isBuiltInShortProvider(tm.provider())) {
                    String sKey = normSlug(tm.slug());
                    if (viewsBySlug.containsKey(sKey)) {
                        lastViewedBySlug.merge(sKey, tm.lastViewedAtMs(), Math::max);
                    }
                }
            }
        }
        List<MovieSummary> sorted = new ArrayList<>(filtered);
        sorted.sort(Comparator
                .comparingLong((MovieSummary m) -> viewsBySlug.getOrDefault(normSlug(m.slug()), 0L))
                .reversed()
                .thenComparing(Comparator.comparingLong(
                        (MovieSummary m) -> lastViewedBySlug.getOrDefault(normSlug(m.slug()), 0L)).reversed()));
        return List.copyOf(sorted);
    }

    /** Tim kiem nhanh trong kho Phim Ngan tren RAM (khong cap phat Normalizer moi request). */
    public PageResponse<MovieSummary> searchShortDramas(String q, String categorySlug, int page, int limit) {
        int safePage = Math.max(1, page);
        int safeLimit = Math.max(1, Math.min(PAGE_SIZE, limit));

        CachedCatalogView view = ensureCatalogView();
        String wantedCat = normalizeCategoryFilter(categorySlug);
        String foldedQ = foldAscii(q);
        String[] tokens = foldedQ.isEmpty() ? new String[0] : foldedQ.split(" ");

        List<MovieSummary> matched;
        if (foldedQ.isEmpty() && wantedCat == null) {
            matched = view.visibleItems();
        } else if (foldedQ.isEmpty()) {
            matched = filterByCategory(view.visibleItems(), wantedCat);
        } else {
            List<ScoredSearchHit> hits = new ArrayList<>();
            int order = 0;
            for (SearchIndexEntry entry : view.searchIndex()) {
                if (wantedCat != null && !entry.categorySlugs().contains(wantedCat)) {
                    continue;
                }
                int score = scoreSearchEntry(entry, foldedQ, tokens);
                if (score > 0) {
                    hits.add(new ScoredSearchHit(entry.movie(), score, order++));
                }
            }
            hits.sort(Comparator.comparingInt(ScoredSearchHit::score).reversed()
                    .thenComparingInt(ScoredSearchHit::order));
            matched = hits.stream().map(ScoredSearchHit::movie).toList();
        }

        int from = (safePage - 1) * safeLimit;
        List<MovieSummary> slice = from >= matched.size()
                ? List.of()
                : matched.subList(from, Math.min(from + safeLimit, matched.size()));
        return PageResponse.of(slice, PageMeta.of(safePage, safeLimit, matched.size()), null);
    }

    /** Danh sach the loai thuc te va so luong phim dang hien trong kho Phim Ngan. */
    public List<ShortDramaGenre> listShortDramaGenres() {
        return ensureCatalogView().genres();
    }

    // ------------------------------------------------------------------ trang Hub Phim Ngan

    public ShortDramaHubPayload getHub() {
        AdminStudioService studioSvc = studioProvider != null ? studioProvider.getIfAvailable() : null;
        MovieViewService viewSvc = movieViewProvider != null ? movieViewProvider.getIfAvailable() : null;
        return getHub(studioSvc, viewSvc);
    }

    public ShortDramaHubPayload getHub(AdminStudioService studioService, MovieViewService viewService) {
        CachedCatalogView view = ensureCatalogView();
        ShortDramaStudioConfig studioCfg = resolveShortDramaStudio(studioService);
        long viewFingerprint = computePhimNganViewFingerprint(viewService, toVisibleSlugSet(view.visibleItems()));
        HubCacheKey key = new HubCacheKey(catalogVersion.get(), studioCfg, viewFingerprint);
        return hubCache.get(key, k -> buildHubUncached(view, studioCfg, viewService));
    }

    private ShortDramaHubPayload buildHubUncached(
            CachedCatalogView view,
            ShortDramaStudioConfig studioCfg,
            MovieViewService viewService
    ) {
        List<MovieSummary> visible = view.visibleItems();
        Map<String, Long> viewCounts = collectPhimNganViews(viewService, toVisibleSlugSet(visible));

        List<MovieSummary> latestUpdated = visible.stream().limit(18).toList();
        List<MovieSummary> mostViewed = buildMostViewed(visible, viewService);

        List<HeroSlideItem> heroSlides = resolveHeroSlides(studioCfg, visible);
        HeroStudioConfig heroStudio = resolveShortDramaHero(studioCfg, heroSlides);
        List<MovieDetail> heroDetails = hydrateHeroDetails(heroSlides);

        List<GenreCarouselRow> featuredGenres = buildFeaturedGenres(view.genres(), visible);
        List<RankEntry> rankMostViewed = toRankEntries(mostViewed, viewCounts, 10);
        List<RankEntry> rankNewest = toRankEntries(latestUpdated, viewCounts, 10);
        List<RankEntry> rankAiHot = buildRankAiHot(visible, viewCounts);

        return new ShortDramaHubPayload(
                studioCfg.enabled(),
                visible.size(),
                heroSlides,
                heroStudio,
                heroDetails,
                latestUpdated,
                mostViewed,
                featuredGenres,
                rankMostViewed,
                rankNewest,
                rankAiHot,
                view.genres()
        );
    }

    private static ShortDramaStudioConfig resolveShortDramaStudio(AdminStudioService studioService) {
        if (studioService == null || studioService.publicStudio() == null
                || studioService.publicStudio().shortDramaStudio() == null) {
            return ShortDramaStudioConfig.defaults();
        }
        return studioService.publicStudio().shortDramaStudio();
    }

    private List<MovieSummary> buildMostViewed(List<MovieSummary> visible, MovieViewService viewService) {
        Map<String, MovieSummary> visibleBySlug = toVisibleSlugMap(visible);
        Map<String, MovieSummary> picked = new LinkedHashMap<>();
        if (viewService != null && !visibleBySlug.isEmpty()) {
            List<TrackedMovie> tracked = viewService.snapshotTrackedMovies().stream()
                    .filter(tm -> tm != null && isBuiltInShortProvider(tm.provider()))
                    .filter(tm -> visibleBySlug.containsKey(normSlug(tm.slug())))
                    .sorted(Comparator.comparingLong(TrackedMovie::totalViews).reversed()
                            .thenComparing(Comparator.comparingLong(TrackedMovie::lastViewedAtMs).reversed()))
                    .toList();
            for (TrackedMovie tm : tracked) {
                if (picked.size() >= 18) break;
                String sKey = normSlug(tm.slug());
                MovieSummary liveMovie = visibleBySlug.get(sKey);
                if (liveMovie != null) {
                    picked.putIfAbsent(sKey, liveMovie);
                }
            }
        }
        if (picked.size() < 18) {
            for (MovieSummary m : visible) {
                if (picked.size() >= 18) break;
                if (m.quality() != null && m.quality().contains("3D")) {
                    picked.putIfAbsent(normSlug(m.slug()), m);
                }
            }
        }
        if (picked.size() < 18) {
            for (MovieSummary m : visible) {
                if (picked.size() >= 18) break;
                picked.putIfAbsent(normSlug(m.slug()), m);
            }
        }
        return List.copyOf(picked.values());
    }

    private List<HeroSlideItem> resolveHeroSlides(ShortDramaStudioConfig studioCfg, List<MovieSummary> visible) {
        List<HeroSlideItem> rawSlides = (studioCfg.hero() != null && studioCfg.hero().slides() != null && !studioCfg.hero().slides().isEmpty())
                ? studioCfg.hero().slides()
                : (studioCfg.heroSlides() != null ? studioCfg.heroSlides() : List.of());
        if (!rawSlides.isEmpty()) {
            List<HeroSlideItem> configured = rawSlides.stream()
                    .filter(HeroSlideItem::enabled)
                    .toList();
            if (!configured.isEmpty()) {
                return configured;
            }
        }
        // Tu tao 8 slide da dang the loai tu phim moi/noi bat
        Map<String, List<MovieSummary>> byPrimaryGenre = new LinkedHashMap<>();
        for (MovieSummary m : visible) {
            String genreKey = primaryCategorySlug(m);
            byPrimaryGenre.computeIfAbsent(genreKey, k -> new ArrayList<>()).add(m);
        }
        List<MovieSummary> chosen = new ArrayList<>(8);
        Set<String> usedSlugs = new HashSet<>();
        int round = 0;
        while (chosen.size() < 8 && !byPrimaryGenre.isEmpty()) {
            boolean progressed = false;
            for (List<MovieSummary> bucket : byPrimaryGenre.values()) {
                if (chosen.size() >= 8) break;
                if (round < bucket.size()) {
                    MovieSummary cand = bucket.get(round);
                    if (usedSlugs.add(normSlug(cand.slug()))) {
                        chosen.add(cand);
                    }
                    progressed = true;
                }
            }
            if (!progressed) break;
            round++;
        }

        List<HeroSlideItem> slides = new ArrayList<>(chosen.size());
        for (MovieSummary m : chosen) {
            String desktopMedia = firstNonBlank(m.thumbUrl(), m.posterUrl(), "");
            String mobileMedia = firstNonBlank(m.posterUrl(), m.thumbUrl(), "");
            String subtitle = buildSlideSubtitle(m);
            String desc = m.name() + (subtitle.isEmpty() ? "" : " · " + subtitle);
            slides.add(new HeroSlideItem(
                    "short-hero-" + m.slug(),
                    m.name(),
                    subtitle,
                    hasText(m.provider()) ? m.provider() : BUILT_IN_SOURCE,
                    m.slug(),
                    desktopMedia,
                    mobileMedia,
                    "", "", "auto", "",
                    50, 42, 100, 50, 42, 100,
                    desc, true, null, null
            ));
        }
        return List.copyOf(slides);
    }

    private List<MovieDetail> hydrateHeroDetails(List<HeroSlideItem> slides) {
        if (slides == null || slides.isEmpty()) return List.of();
        List<MovieDetail> details = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (HeroSlideItem slide : slides) {
            if (details.size() >= 8) break;
            if (!hasText(slide.slug())) continue;
            String prov = hasText(slide.provider()) ? lower(slide.provider()) : BUILT_IN_SOURCE;
            Optional<MovieDetail> detailOpt = BUILT_IN_SOURCE.equals(prov)
                    ? findLocalDetail(slide.slug())
                    : Optional.empty();
            if (detailOpt.isEmpty() && !BUILT_IN_SOURCE.equals(prov) && movieService != null) {
                try {
                    detailOpt = Optional.ofNullable(movieService.findBySlug(prov, slide.slug()));
                } catch (RuntimeException ignored) {
                    detailOpt = Optional.empty();
                }
            }
            if (detailOpt.isPresent()) {
                MovieDetail d = detailOpt.get();
                if (seen.add(prov + ":" + normSlug(d.slug()))) {
                    // Giam kich thuoc payload hub bang cach bo danh sach tap dai trong banner
                    details.add(new MovieDetail(
                            d.id(), d.slug(), d.name(), d.originName(),
                            d.content(), d.posterUrl(), d.thumbUrl(), d.trailerUrl(),
                            d.year(), d.type(), d.status(), d.quality(), d.lang(),
                            d.time(), d.episodeCurrent(), d.episodeTotal(),
                            d.actors(), d.directors(), d.categories(), d.countries(),
                            List.of(), d.tmdb(), d.imdb(), d.provider(), d.modifiedAt()
                    ));
                }
            }
        }
        return List.copyOf(details);
    }

    private List<GenreCarouselRow> buildFeaturedGenres(List<ShortDramaGenre> genres, List<MovieSummary> visible) {
        List<GenreCarouselRow> rows = new ArrayList<>(4);
        for (ShortDramaGenre g : genres) {
            if (rows.size() >= 4) break;
            List<MovieSummary> items = filterByCategory(visible, g.slug()).stream().limit(16).toList();
            if (!items.isEmpty()) {
                rows.add(new GenreCarouselRow(g.slug(), g.name(), g.total(), items));
            }
        }
        return List.copyOf(rows);
    }

    private List<RankEntry> buildRankAiHot(List<MovieSummary> visible, Map<String, Long> viewCounts) {
        Map<String, MovieSummary> ordered = new LinkedHashMap<>();
        for (MovieSummary m : visible) {
            if (ordered.size() >= 10) break;
            if (hasCategorySlug(m, "hoat-hinh-ai") && m.quality() != null && m.quality().contains("3D")) {
                ordered.putIfAbsent(normSlug(m.slug()), m);
            }
        }
        if (ordered.size() < 10) {
            for (MovieSummary m : visible) {
                if (ordered.size() >= 10) break;
                if (hasCategorySlug(m, "hoat-hinh-ai")) {
                    ordered.putIfAbsent(normSlug(m.slug()), m);
                }
            }
        }
        if (ordered.size() < 10) {
            for (MovieSummary m : visible) {
                if (ordered.size() >= 10) break;
                if (m.quality() != null && m.quality().contains("3D")) {
                    ordered.putIfAbsent(normSlug(m.slug()), m);
                }
            }
        }
        if (ordered.size() < 10) {
            for (MovieSummary m : visible) {
                if (ordered.size() >= 10) break;
                ordered.putIfAbsent(normSlug(m.slug()), m);
            }
        }
        return toRankEntries(new ArrayList<>(ordered.values()), viewCounts, 10);
    }

    private List<RankEntry> toRankEntries(List<MovieSummary> items, Map<String, Long> viewCounts, int max) {
        List<RankEntry> out = new ArrayList<>(Math.min(max, items.size()));
        for (int i = 0; i < items.size() && out.size() < max; i++) {
            MovieSummary m = items.get(i);
            String sKey = normSlug(m.slug());
            String posterUrl = firstNonBlank(m.posterUrl(), m.thumbUrl(), "");
            String thumbUrl = firstNonBlank(m.thumbUrl(), m.posterUrl(), "");
            String catLabel = primaryCategoryName(m);
            long views = viewCounts.getOrDefault(sKey, 0L);
            out.add(new RankEntry(
                    out.size() + 1,
                    m.id(),
                    m.slug(),
                    firstNonBlank(m.provider(), BUILT_IN_SOURCE),
                    m.name(),
                    posterUrl,
                    thumbUrl,
                    firstNonBlank(m.quality(), "HD"),
                    firstNonBlank(m.lang(), "Vietsub"),
                    firstNonBlank(m.time(), "Phim ngắn"),
                    views,
                    catLabel
            ));
        }
        return List.copyOf(out);
    }

    private static Map<String, Long> collectPhimNganViews(MovieViewService viewService, Set<String> visibleSlugs) {
        if (viewService == null || visibleSlugs.isEmpty()) return Map.of();
        Map<String, Long> counts = new HashMap<>();
        for (TrackedMovie tm : viewService.snapshotTrackedMovies()) {
            if (tm == null || !isBuiltInShortProvider(tm.provider())) continue;
            String slugKey = normSlug(tm.slug());
            if (!visibleSlugs.contains(slugKey)) continue;
            counts.merge(slugKey, tm.totalViews(), Long::sum);
        }
        return counts;
    }

    private static long computePhimNganViewFingerprint(MovieViewService viewService, Set<String> visibleSlugs) {
        if (viewService == null || visibleSlugs.isEmpty()) return 0L;
        long sum = 0L;
        long maxTs = 0L;
        for (TrackedMovie tm : viewService.snapshotTrackedMovies()) {
            if (tm == null || !isBuiltInShortProvider(tm.provider())) continue;
            if (!visibleSlugs.contains(normSlug(tm.slug()))) continue;
            sum += tm.totalViews();
            if (tm.lastViewedAtMs() > maxTs) maxTs = tm.lastViewedAtMs();
        }
        return sum * 31L + maxTs;
    }

    /** Chinh sach mo khoa tap phim ngan theo nhom Thuong/VIP va ghi de tung phim. */
    public static MovieDetail applyEpisodeGate(
            MovieDetail detail,
            boolean vipActive,
            ShortDramaAccessPolicy policy
    ) {
        return applyEpisodeGate(detail, null, vipActive, policy);
    }

    /** Chinh sach mo khoa tap phim ngan voi provider du phong khi detail.provider() trong. */
    public static MovieDetail applyEpisodeGate(
            MovieDetail detail,
            String providerFallback,
            boolean vipActive,
            ShortDramaAccessPolicy policy
    ) {
        if (detail == null || detail.servers() == null || detail.servers().isEmpty()) {
            return detail;
        }
        ShortDramaAccessPolicy effective = policy == null ? ShortDramaAccessPolicy.defaults() : policy;
        String resolvedProvider = hasText(detail.provider()) ? detail.provider() : providerFallback;
        AccessRule rule = effective.resolveRule(resolvedProvider, detail.slug(), vipActive);
        List<EpisodeServer> gatedServers = new ArrayList<>(detail.servers().size());
        boolean changed = false;
        for (EpisodeServer server : detail.servers()) {
            if (server == null || server.episodes() == null || server.episodes().isEmpty()) {
                gatedServers.add(server);
                continue;
            }
            int total = server.episodes().size();
            int unlockedCount = rule.unlockedCount(total);
            List<Episode> gatedEpisodes = new ArrayList<>(total);
            for (int i = 0; i < total; i++) {
                Episode ep = server.episodes().get(i);
                if (ep == null) {
                    gatedEpisodes.add(null);
                    continue;
                }
                if (i >= unlockedCount) {
                    if (!ep.vipLocked()
                            || hasText(ep.linkEmbed())
                            || hasText(ep.linkM3u8())
                            || hasText(ep.linkDirect())) {
                        changed = true;
                    }
                    gatedEpisodes.add(new Episode(
                            ep.name(),
                            ep.slug(),
                            ep.filename(),
                            "",
                            "",
                            "",
                            ep.subtitles(),
                            true
                    ));
                } else if (ep.vipLocked()) {
                    changed = true;
                    gatedEpisodes.add(new Episode(
                            ep.name(), ep.slug(), ep.filename(),
                            ep.linkEmbed(), ep.linkM3u8(), ep.linkDirect(),
                            ep.subtitles(), false
                    ));
                } else {
                    gatedEpisodes.add(ep);
                }
            }
            gatedServers.add(new EpisodeServer(server.serverName(), List.copyOf(gatedEpisodes)));
        }
        if (!changed) {
            return detail;
        }
        return new MovieDetail(
                detail.id(), detail.slug(), detail.name(), detail.originName(),
                detail.content(), detail.posterUrl(), detail.thumbUrl(), detail.trailerUrl(),
                detail.year(), detail.type(), detail.status(), detail.quality(), detail.lang(),
                detail.time(), detail.episodeCurrent(), detail.episodeTotal(),
                detail.actors(), detail.directors(), detail.categories(), detail.countries(),
                List.copyOf(gatedServers), detail.tmdb(), detail.imdb(),
                detail.provider(), detail.modifiedAt()
        );
    }

    /** Chinh sach mac dinh giu tuong thich cu: thuong mo 1 tap dau, VIP mo toan bo. */
    public static MovieDetail applyVipEpisodeGate(MovieDetail detail, boolean vipActive) {
        return applyEpisodeGate(detail, vipActive, ShortDramaAccessPolicy.defaults());
    }

    public ShortDramaAccessPolicy getAccessPolicy() {
        return state.accessPolicy();
    }

    public synchronized ShortDramaAccessPolicy updateAccessPolicy(AccessPolicyUpdateInput input) {
        if (snapshotLoadFailed) {
            throw new IllegalStateException("Dữ liệu snapshot Phim Ngắn đang lỗi đọc, tạm khóa cập nhật chính sách mở khoá.");
        }
        ShortDramaSnapshot current = state;
        ShortDramaAccessPolicy base = current.accessPolicy();
        if (input == null) {
            return base;
        }
        String normalMode = input.normalMode() != null
                ? validateAccessMode(input.normalMode())
                : base.normalMode();
        int normalFree = input.normalFreeEpisodes() != null
                ? Math.max(0, input.normalFreeEpisodes())
                : base.normalFreeEpisodes();
        String vipMode = input.vipMode() != null
                ? validateAccessMode(input.vipMode())
                : base.vipMode();
        int vipFree = input.vipFreeEpisodes() != null
                ? Math.max(0, input.vipFreeEpisodes())
                : base.vipFreeEpisodes();
        Map<String, AccessRulePair> overrides = input.seriesOverrides() != null
                ? normalizeAccessOverrides(input.seriesOverrides())
                : base.seriesOverrides();
        ShortDramaAccessPolicy next = new ShortDramaAccessPolicy(
                normalMode, normalFree, vipMode, vipFree, overrides);
        commitSnapshot(current.withAccessPolicy(next));
        return next;
    }

    public synchronized ShortDramaAccessPolicy updateSeriesAccessPolicy(
            String provider,
            String slug,
            SeriesAccessPolicyUpdateInput input
    ) {
        if (snapshotLoadFailed) {
            throw new IllegalStateException("Dữ liệu snapshot Phim Ngắn đang lỗi đọc, tạm khóa cập nhật chính sách mở khoá.");
        }
        if (!hasText(slug)) {
            throw new IllegalArgumentException("Thiếu slug phim ngắn.");
        }
        String normalizedProvider = hasText(provider) ? lower(provider) : BUILT_IN_SOURCE;
        String normalizedSlug = normSlug(slug);
        ShortDramaSnapshot current = state;
        ShortDramaAccessPolicy base = current.accessPolicy();
        ShortDramaAccessPolicy next;
        if (input == null || Boolean.TRUE.equals(input.inherit())
                || (input.normal() == null && input.vip() == null)) {
            next = base.withSeriesOverride(normalizedProvider, normalizedSlug, null);
        } else {
            AccessRule normalRule = input.normal() != null
                    ? input.normal()
                    : new AccessRule(base.normalMode(), base.normalFreeEpisodes());
            AccessRule vipRule = input.vip() != null
                    ? input.vip()
                    : new AccessRule(base.vipMode(), base.vipFreeEpisodes());
            next = base.withSeriesOverride(
                    normalizedProvider,
                    normalizedSlug,
                    new AccessRulePair(normalRule, vipRule));
        }
        commitSnapshot(current.withAccessPolicy(next));
        return next;
    }

    public static boolean isShortDramaProvider(String provider) {
        if (provider == null || provider.isBlank()) {
            return false;
        }
        String low = lower(provider);
        return isBuiltInShortProvider(low) || isShortSource(low);
    }

    private static boolean isBuiltInShortProvider(String provider) {
        String low = lower(provider);
        return BUILT_IN_SOURCE.equals(low) || "meophim.com-s6".equals(low) || "phim-ngan".equals(low);
    }

    private static Set<String> toVisibleSlugSet(List<MovieSummary> visible) {
        if (visible == null || visible.isEmpty()) return Set.of();
        Set<String> slugs = new HashSet<>(visible.size());
        for (MovieSummary m : visible) {
            if (m != null && hasText(m.slug())) {
                slugs.add(normSlug(m.slug()));
            }
        }
        return slugs;
    }

    private static Map<String, MovieSummary> toVisibleSlugMap(List<MovieSummary> visible) {
        if (visible == null || visible.isEmpty()) return Map.of();
        Map<String, MovieSummary> map = new LinkedHashMap<>(visible.size());
        for (MovieSummary m : visible) {
            if (m != null && hasText(m.slug())) {
                map.putIfAbsent(normSlug(m.slug()), m);
            }
        }
        return map;
    }

    // ------------------------------------------------------------------ quan tri: phim

    /** Danh sach cho trang quan tri, bao gom ca phim dang an. */
    public PageResponse<ShortAdminItem> adminList(String q, String source, String visibility, int page, int size) {
        int safePage = Math.max(1, page);
        int safeSize = Math.max(1, Math.min(100, size));
        Set<String> hidden = new HashSet<>(state.hidden());
        String needle = q == null || q.isBlank() ? "" : toSlug(q);
        String wantedSource = source == null || source.isBlank() || "all".equalsIgnoreCase(source) ? null : lower(source);
        String vis = visibility == null ? "all" : visibility.trim().toLowerCase(Locale.ROOT);

        List<ShortAdminItem> filtered = new ArrayList<>();
        for (MovieSummary item : state.items()) {
            boolean isHidden = hidden.contains(keyOf(item));
            if ("hidden".equals(vis) && !isHidden) continue;
            if ("visible".equals(vis) && isHidden) continue;
            if (wantedSource != null && !wantedSource.equals(lower(item.provider()))) continue;
            if (!needle.isEmpty()) {
                String hay = toSlug(nullToEmpty(item.name()) + " " + nullToEmpty(item.originName()) + " " + nullToEmpty(item.slug()));
                if (!hay.contains(needle)) continue;
            }
            filtered.add(new ShortAdminItem(item, isHidden));
        }
        int from = (safePage - 1) * safeSize;
        List<ShortAdminItem> slice = from >= filtered.size()
                ? List.of()
                : filtered.subList(from, Math.min(from + safeSize, filtered.size()));
        return PageResponse.of(slice, PageMeta.of(safePage, safeSize, filtered.size()), null);
    }

    /** An hoac hien mot phim. */
    public synchronized void setHidden(String provider, String slug, boolean hide) {
        String key = lower(provider) + ":" + lower(slug);
        boolean exists = state.items().stream().anyMatch(m -> keyOf(m).equals(key));
        if (!exists) {
            throw new IllegalArgumentException("Không có phim '" + slug + "' trong kho Phim Ngắn.");
        }
        Set<String> hidden = new LinkedHashSet<>(state.hidden());
        boolean changed = hide ? hidden.add(key) : hidden.remove(key);
        if (changed) {
            commitSnapshot(state.withHidden(new ArrayList<>(hidden)));
        }
    }

    /** An hoac hien hang loat theo nguon (provider rong = toan bo kho). Tra so phim thay doi. */
    public synchronized int setHiddenBulk(String provider, boolean hide) {
        String wanted = provider == null || provider.isBlank() ? null : lower(provider);
        Set<String> hidden = new LinkedHashSet<>(state.hidden());
        int changed = 0;
        for (MovieSummary item : state.items()) {
            if (wanted != null && !wanted.equals(lower(item.provider()))) continue;
            boolean did = hide ? hidden.add(keyOf(item)) : hidden.remove(keyOf(item));
            if (did) changed++;
        }
        if (changed > 0) {
            commitSnapshot(state.withHidden(new ArrayList<>(hidden)));
        }
        return changed;
    }

    // ------------------------------------------------------------------ quan tri: nguon

    public List<ShortSourceView> listSources() {
        ShortDramaSnapshot snap = state;
        Set<String> hidden = new HashSet<>(snap.hidden());
        List<ShortSourceView> out = new ArrayList<>();

        SourceStatus builtIn = statuses.getOrDefault(BUILT_IN_SOURCE, SourceStatus.IDLE);
        boolean r2Active = isR2Configured();
        String builtInName = r2Active ? BUILT_IN_R2_SOURCE_NAME : BUILT_IN_SOURCE_NAME;
        String builtInUrl = r2Active
                ? resolveR2Endpoint() + "/" + resolveR2Bucket()
                : resolveApiBaseUrl();
        out.add(new ShortSourceView(
                BUILT_IN_SOURCE, builtInName, builtInUrl, resolveMediaBaseUrl(), true, true,
                countProvider(snap.items(), BUILT_IN_SOURCE), countHidden(snap.items(), hidden, BUILT_IN_SOURCE),
                builtIn.crawling(), Math.max(builtIn.lastCrawledAtMs(), snap.syncedAtMs()), builtIn.lastError()));

        if (customSources != null) {
            for (CustomSource src : customSources.all()) {
                if (!isShortSource(src.id())) continue;
                SourceStatus st = statuses.getOrDefault(src.id(), SourceStatus.IDLE);
                out.add(new ShortSourceView(
                        src.id(), src.name(), src.baseUrl(), src.cdnImage() == null ? "" : src.cdnImage(),
                        src.enabled(), false,
                        countProvider(snap.items(), src.id()), countHidden(snap.items(), hidden, src.id()),
                        st.crawling(), st.lastCrawledAtMs(), st.lastError()));
            }
        }
        return out;
    }

    /** Them mot nguon KKPhim-compatible rieng cho muc Phim Ngan va cao ngay (nen). */
    public ShortSourceView addSource(String name, String baseUrl, String cdnImage) {
        requireCustomSources();
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("Thiếu tên nguồn.");
        }
        String id = buildSourceId(name);
        if (customSources.find(id).isPresent()) {
            throw new IllegalArgumentException("Nguồn '" + id + "' đã tồn tại. Hãy chọn tên khác.");
        }
        customSources.save(new CustomSource(id, name.trim(), baseUrl, cdnImage == null ? "" : cdnImage, true));
        startCrawl(id);
        return listSources().stream().filter(v -> v.id().equals(id)).findFirst().orElseThrow();
    }

    public void setSourceEnabled(String id, boolean enabled) {
        requireCustomSources();
        CustomSource src = requireShortSource(id);
        customSources.save(new CustomSource(src.id(), src.name(), src.baseUrl(), src.cdnImage(), enabled));
        synchronized (stateLock) {
            refreshCatalogViewLocked(this.state);
        }
        hubCache.invalidateAll();
    }

    /** Xoa nguon va toan bo phim cua nguon do khoi kho. */
    public synchronized void removeSource(String id) {
        requireCustomSources();
        requireShortSource(id);
        customSources.remove(id);
        String wanted = lower(id);
        List<MovieSummary> kept = state.items().stream()
                .filter(m -> !wanted.equals(lower(m.provider()))).toList();
        List<String> hidden = state.hidden().stream().filter(k -> !k.startsWith(wanted + ":")).toList();
        ShortDramaAccessPolicy curPolicy = state.accessPolicy();
        Map<String, AccessRulePair> keptOverrides = new LinkedHashMap<>();
        curPolicy.seriesOverrides().forEach((k, v) -> {
            if (!k.startsWith(wanted + ":")) {
                keptOverrides.put(k, v);
            }
        });
        ShortDramaAccessPolicy nextPolicy = new ShortDramaAccessPolicy(
                curPolicy.normalMode(), curPolicy.normalFreeEpisodes(),
                curPolicy.vipMode(), curPolicy.vipFreeEpisodes(), keptOverrides);
        statuses.remove(id);
        commitSnapshot(new ShortDramaSnapshot(
                state.lastUpdatedAt(), state.removedCursor(), state.syncedAtMs(),
                kept, hidden, state.schedule(), nextPolicy));
    }

    /** Bat dau cao nen mot nguon. Tra false neu dang cao do. */
    public boolean startCrawl(String id) {
        boolean builtIn = BUILT_IN_SOURCE.equals(lower(id));
        if (!builtIn) {
            requireCustomSources();
            requireShortSource(id);
        }
        if (!tryAcquireCrawlSlot(id)) return false;
        executor.submit(() -> {
            if (builtIn) {
                syncBuiltInNow();
            } else {
                crawlSourceNow(id);
            }
        });
        return true;
    }

    private boolean tryAcquireCrawlSlot(String id) {
        final boolean[] acquired = { false };
        statuses.compute(id, (k, existing) -> {
            SourceStatus base = existing != null ? existing : SourceStatus.IDLE;
            if (base.crawling()) return base;
            acquired[0] = true;
            return base.markCrawling();
        });
        return acquired[0];
    }

    private void syncBuiltInNow() {
        SourceStatus cur = statuses.getOrDefault(BUILT_IN_SOURCE, SourceStatus.IDLE);
        try {
            syncBuiltIn(false);
            statuses.put(BUILT_IN_SOURCE, cur.markDone(System.currentTimeMillis(), null));
        } catch (Exception ex) {
            statuses.put(BUILT_IN_SOURCE, cur.markDone(System.currentTimeMillis(), rootMessage(ex)));
        }
    }

    /** Cao tuan tu cac trang "phim moi cap nhat" cua nguon va cap nhat kho neu co ket qua hop le. */
    int crawlSourceNow(String id) {
        SourceStatus cur = statuses.getOrDefault(id, SourceStatus.IDLE);
        if (movieService == null) {
            statuses.put(id, cur.markDone(System.currentTimeMillis(), "Chưa cấu hình dịch vụ phim."));
            return 0;
        }
        try {
            Map<String, MovieSummary> bySlug = new LinkedHashMap<>();
            int totalPages = 1;
            for (int p = 1; p <= Math.min(totalPages, MAX_SOURCE_PAGES); p++) {
                PageResponse<MovieSummary> res = movieService.latest(id, MovieQuery.of(p, PAGE_SIZE));
                if (res == null || res.items() == null || res.items().isEmpty()) break;
                if (res.meta() != null) totalPages = Math.max(totalPages, res.meta().totalPages());
                for (MovieSummary item : res.items()) {
                    if (item != null && item.slug() != null && !item.slug().isBlank()) {
                        bySlug.put(lower(item.slug()), item);
                    }
                }
            }
            if (!bySlug.isEmpty()) {
                synchronized (this) {
                    commitSnapshot(state.withItems(mergeProvider(state.items(), id, bySlug.values())));
                }
            } else {
                log.warn("[short-dramas] Nguon {} tra danh sach rong, giu nguyen du lieu cu.", id);
            }
            statuses.put(id, cur.markDone(System.currentTimeMillis(), null));
            log.info("[short-dramas] Nguon {} cao xong {} phim.", id, bySlug.size());
            return bySlug.size();
        } catch (Exception ex) {
            statuses.put(id, cur.markDone(System.currentTimeMillis(), rootMessage(ex)));
            log.warn("[short-dramas] Cao nguon {} loi: {}", id, ex.getMessage());
            return 0;
        }
    }

    // ------------------------------------------------------------------ dong bo Cloudflare R2 & MeoPhim XAPI (phimngan)

    /**
     * Dong bo kho phim ngan mac dinh: uu tien Cloudflare R2 ListObjectsV2 + movie.json,
     * du phong qua MeoPhim XAPI neu R2 chua cau hinh hoac loi tam thoi.
     */
    public synchronized ShortDramaSnapshot syncBuiltIn(boolean fullSync) {
        boolean hasR2 = isR2Configured();
        boolean hasXapi = hasText(resolveApiKey());
        if (hasR2) {
            try {
                return syncBuiltInR2();
            } catch (RuntimeException ex) {
                if (hasXapi) {
                    log.warn("[short-dramas] Dong bo R2 loi ({}), lui ve MeoPhim XAPI.", ex.getMessage());
                    return syncBuiltInXapi(fullSync);
                }
                throw ex;
            }
        }
        if (hasXapi) {
            return syncBuiltInXapi(fullSync);
        }
        throw new IllegalStateException("Chưa cấu hình Cloudflare R2 hoặc khoá API Phim Ngắn (shortDramaApiKey).");
    }

    /**
     * Dong bo kho phim ngan truc tiep tu Cloudflare R2 (ListObjectsV2 ky AWS SigV4)
     * ket hop doc {mediaBaseUrl}/phimngan/{slug}/movie.json dong thoi, du phong XAPI khi 404.
     */
    public synchronized ShortDramaSnapshot syncBuiltInR2() {
        String r2Endpoint = validateHttpBaseUrl(resolveR2Endpoint());
        String r2Bucket = resolveR2Bucket();
        String r2AccessKey = resolveR2AccessKeyId();
        String r2SecretKey = resolveR2SecretAccessKey();
        if (!hasText(r2AccessKey) || !hasText(r2SecretKey)) {
            throw new IllegalStateException("Chưa cấu hình khoá truy cập Cloudflare R2.");
        }
        String mediaBaseUrl = validateHttpBaseUrl(resolveMediaBaseUrl());
        String apiKey = resolveApiKey();
        String apiBaseUrl = hasText(apiKey) ? validateHttpBaseUrl(resolveApiBaseUrl()) : null;
        String apiDomain = hasText(apiKey) ? resolveApiDomain() : null;

        List<String> slugs = listR2Slugs(r2Endpoint, r2Bucket, r2AccessKey, r2SecretKey);
        if (slugs.isEmpty()) {
            throw new IllegalStateException("Không tìm thấy thư mục phim nào trong R2 prefix phimngan/.");
        }

        Map<String, MovieDetail> nextDetails = new LinkedHashMap<>();
        Map<String, MovieSummary> builtInBySlug = new LinkedHashMap<>();

        int workerCount = Math.min(R2_FETCH_WORKERS, Math.max(1, slugs.size()));
        ExecutorService fetchPool = Executors.newFixedThreadPool(workerCount, r -> {
            Thread t = new Thread(r, "short-drama-r2-fetch");
            t.setDaemon(true);
            return t;
        });
        try {
            List<Future<MovieDetail>> futures = new ArrayList<>(slugs.size());
            for (String slug : slugs) {
                futures.add(fetchPool.submit(() ->
                        fetchSingleR2OrXapiDetail(slug, mediaBaseUrl, apiBaseUrl, apiDomain, apiKey)));
            }
            for (Future<MovieDetail> future : futures) {
                try {
                    MovieDetail mapped = future.get();
                    if (mapped != null && hasText(mapped.slug())) {
                        String slugKey = normSlug(mapped.slug());
                        nextDetails.put(slugKey, mapped);
                        builtInBySlug.put(slugKey, MovieSummary.from(mapped));
                    }
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException("Đã hủy đồng bộ Cloudflare R2.", ex);
                } catch (Exception ex) {
                    log.debug("[short-dramas] Bo qua phim loi khi nap R2: {}", rootMessage(ex));
                }
            }
        } finally {
            fetchPool.shutdownNow();
        }

        if (builtInBySlug.isEmpty()) {
            throw new IllegalStateException("Không nạp được phim ngắn hợp lệ nào từ Cloudflare R2.");
        }

        ShortDramaSnapshot current = state;
        List<MovieSummary> merged = mergeProvider(current.items(), BUILT_IN_SOURCE, builtInBySlug.values());
        List<String> nextHidden = filterValidHidden(
                current.hidden(), merged, LEGACY_CURSOR.equals(current.removedCursor()));
        String nextCursor = R2_CURSOR_PREFIX + Instant.now().toString();
        long nowSec = Instant.now().getEpochSecond();
        long syncedAtMs = System.currentTimeMillis();

        ShortDramaSnapshot next = new ShortDramaSnapshot(
                nowSec,
                nextCursor,
                syncedAtMs,
                merged,
                nextHidden,
                current.schedule(),
                current.accessPolicy()
        );

        synchronized (stateLock) {
            persistLocalDetails(nextDetails);
            persistSnapshot(next);
            this.localDetails = Map.copyOf(nextDetails);
            this.state = next;
            refreshCatalogViewLocked(next);
        }
        hubCache.invalidateAll();
        evictPublicMovieCaches();

        MovieViewService viewSvc = movieViewProvider != null ? movieViewProvider.getIfAvailable() : null;
        if (viewSvc != null) {
            viewSvc.purgeStaleByProvider(BUILT_IN_SOURCE, builtInBySlug.keySet());
        }
        log.info("[short-dramas] R2 sync xong: {} phim ngan hop le (tu {} thu muc R2).",
                builtInBySlug.size(), slugs.size());
        return next;
    }

    private MovieDetail fetchSingleR2OrXapiDetail(
            String slug,
            String mediaBaseUrl,
            String apiBaseUrl,
            String apiDomain,
            String apiKey
    ) {
        String movieJsonUrl = mediaBaseUrl + "/phimngan/" + encodePathSegment(slug) + "/movie.json";
        JsonNode movieJson = fetchJson(movieJsonUrl, mediaBaseUrl, null, null, true);
        if (movieJson != null) {
            return mapR2MovieJson(slug, movieJson, mediaBaseUrl);
        }
        if (!hasText(apiKey) || !hasText(apiBaseUrl)) {
            return null;
        }
        String xapiUrl = apiBaseUrl + "/api/v1/movies/" + encodePathSegment(slug);
        JsonNode xapiNode = fetchJson(xapiUrl, apiBaseUrl, apiDomain, apiKey, true);
        if (xapiNode == null) {
            return null;
        }
        MovieDetail mapped = mapXapiDetail(xapiNode, mediaBaseUrl);
        if (mapped == null) {
            return null;
        }
        if (isSegmentThumbnail(mapped.posterUrl())) {
            String candidatePoster = resolveMediaUrl("phimngan/" + mapped.slug() + "/poster.jpg", mediaBaseUrl);
            if (headExists(candidatePoster, mediaBaseUrl)) {
                mapped = new MovieDetail(
                        mapped.id(), mapped.slug(), mapped.name(), mapped.originName(),
                        mapped.content(), candidatePoster, candidatePoster,
                        mapped.trailerUrl(), mapped.year(), mapped.type(), mapped.status(),
                        mapped.quality(), mapped.lang(), mapped.time(),
                        mapped.episodeCurrent(), mapped.episodeTotal(),
                        mapped.actors(), mapped.directors(), mapped.categories(), mapped.countries(),
                        mapped.servers(), mapped.tmdb(), mapped.imdb(),
                        mapped.provider(), mapped.modifiedAt()
                );
            }
        }
        return mapped;
    }

    /**
     * Dong bo kho phim ngan tu MeoPhim XAPI (toan bo hoac tang dan theo watermark {@code xapi:<updated_after>}).
     * Chi nhan phim co it nhat 1 tap va thuoc danh muc {@code phim-ngan} hoac duong dan video {@code phimngan/}.
     */
    public synchronized ShortDramaSnapshot syncBuiltInXapi(boolean fullSync) {
        String apiBaseUrl = validateHttpBaseUrl(resolveApiBaseUrl());
        String mediaBaseUrl = validateHttpBaseUrl(resolveMediaBaseUrl());
        String apiDomain = resolveApiDomain();
        String apiKey = resolveApiKey();
        if (!hasText(apiKey)) {
            throw new IllegalStateException("Chưa cấu hình khoá API Phim Ngắn (shortDramaApiKey).");
        }

        ShortDramaSnapshot current = state;
        String savedCursor = current.removedCursor();
        boolean legacySnapshot = LEGACY_CURSOR.equals(savedCursor);
        boolean canIncremental = !fullSync && !legacySnapshot
                && savedCursor != null && savedCursor.startsWith(XAPI_CURSOR_PREFIX);
        String watermark = canIncremental ? savedCursor.substring(XAPI_CURSOR_PREFIX.length()).trim() : "";

        Map<String, String> candidateSlugs = new LinkedHashMap<>();
        Set<String> seenCursors = new HashSet<>();
        String nextUpdatedAfter = watermark;
        String nextCursorSlug = "";
        String maxUpdatedAt = watermark;

        for (int page = 0; page < MAX_XAPI_PAGES; page++) {
            String listUrl = buildXapiListUrl(apiBaseUrl, nextUpdatedAfter, nextCursorSlug);
            JsonNode root = fetchJson(listUrl, apiBaseUrl, apiDomain, apiKey, false);
            if (root == null) {
                break;
            }
            JsonNode itemsNode = root.path("items");
            if (!itemsNode.isArray() || itemsNode.isEmpty()) {
                break;
            }
            for (JsonNode item : itemsNode) {
                String updatedAt = textOrEmpty(item.path("updated_at"));
                if (hasText(updatedAt) && updatedAt.compareTo(maxUpdatedAt) > 0) {
                    maxUpdatedAt = updatedAt;
                }
                String slug = textOrEmpty(item.path("slug"));
                if (!hasText(slug) || TAP_SLUG_RE.matcher(slug).matches()) {
                    continue;
                }
                candidateSlugs.put(normSlug(slug), slug);
            }

            JsonNode cursorNode = root.path("next_cursor");
            String cursorUpdatedAfter = textOrEmpty(cursorNode.path("updated_after"));
            String cursorSlug = textOrEmpty(cursorNode.path("cursor_slug"));
            if (!hasText(cursorUpdatedAfter)) {
                break;
            }
            String cursorKey = cursorUpdatedAfter + "|" + cursorSlug;
            if (!seenCursors.add(cursorKey)) {
                break;
            }
            nextUpdatedAfter = cursorUpdatedAfter;
            nextCursorSlug = cursorSlug;
        }

        Map<String, MovieDetail> syncedDetails = new LinkedHashMap<>();
        Map<String, MovieSummary> syncedSummaries = new LinkedHashMap<>();
        Set<String> removedSlugs = new HashSet<>();
        for (String originalSlug : candidateSlugs.values()) {
            String detailUrl = apiBaseUrl + "/api/v1/movies/" + encodePathSegment(originalSlug);
            JsonNode detailNode = fetchJson(detailUrl, apiBaseUrl, apiDomain, apiKey, true);
            if (detailNode == null) {
                continue;
            }
            MovieDetail mapped = mapXapiDetail(detailNode, mediaBaseUrl);
            if (mapped == null) {
                removedSlugs.add(normSlug(originalSlug));
                continue;
            }
            String slugKey = normSlug(mapped.slug());
            syncedDetails.put(slugKey, mapped);
            syncedSummaries.put(slugKey, MovieSummary.from(mapped));
        }

        Map<String, MovieDetail> nextDetails = new LinkedHashMap<>();
        Map<String, MovieSummary> builtInBySlug = new LinkedHashMap<>();
        if (canIncremental) {
            nextDetails.putAll(localDetails);
            for (MovieSummary item : current.items()) {
                if (item != null && BUILT_IN_SOURCE.equals(lower(item.provider())) && hasText(item.slug())) {
                    builtInBySlug.put(normSlug(item.slug()), item);
                }
            }
            for (String rm : removedSlugs) {
                nextDetails.remove(rm);
                builtInBySlug.remove(rm);
            }
        }
        nextDetails.putAll(syncedDetails);
        builtInBySlug.putAll(syncedSummaries);

        if (!canIncremental && builtInBySlug.isEmpty()) {
            throw new IllegalStateException("Không nạp được phim ngắn hợp lệ nào từ XAPI.");
        }

        List<MovieSummary> merged = mergeProvider(current.items(), BUILT_IN_SOURCE, builtInBySlug.values());
        List<String> nextHidden = filterValidHidden(current.hidden(), merged, legacySnapshot);
        String nextCursor = hasText(maxUpdatedAt) ? XAPI_CURSOR_PREFIX + maxUpdatedAt : XAPI_CURSOR_PREFIX;
        long nowSec = Instant.now().getEpochSecond();
        long syncedAtMs = System.currentTimeMillis();

        ShortDramaSnapshot next = new ShortDramaSnapshot(
                nowSec,
                nextCursor,
                syncedAtMs,
                merged,
                nextHidden,
                current.schedule(),
                current.accessPolicy()
        );

        synchronized (stateLock) {
            persistLocalDetails(nextDetails);
            persistSnapshot(next);
            this.localDetails = Map.copyOf(nextDetails);
            this.state = next;
            refreshCatalogViewLocked(next);
        }
        hubCache.invalidateAll();
        evictPublicMovieCaches();
        log.info("[short-dramas] XAPI {} xong: {} phim nhan, tong {} phim trong kho.",
                canIncremental ? "incremental" : "full", syncedSummaries.size(), merged.size());
        return next;
    }

    private MovieDetail mapR2MovieJson(String fallbackSlug, JsonNode root, String mediaBaseUrl) {
        JsonNode movieNode = root.path("movie");
        if (!movieNode.isObject()) {
            return null;
        }
        String slug = firstNonBlank(textOrEmpty(movieNode.path("slug")), fallbackSlug);
        if (!hasText(slug) || TAP_SLUG_RE.matcher(slug).matches()) {
            return null;
        }

        List<EpisodeServer> servers = new ArrayList<>();
        JsonNode serversNode = root.path("episodes");
        String firstVideoPath = "";
        if (serversNode.isArray()) {
            for (JsonNode srvNode : serversNode) {
                String serverName = firstNonBlank(
                        textOrEmpty(srvNode.path("server_name")),
                        textOrEmpty(movieNode.path("lang")),
                        "Vietsub");
                JsonNode dataNode = srvNode.path("server_data");
                if (!dataNode.isArray() || dataNode.isEmpty()) {
                    continue;
                }
                List<Episode> eps = new ArrayList<>(dataNode.size());
                int idx = 0;
                for (JsonNode epNode : dataNode) {
                    idx++;
                    String rawM3u8 = textOrEmpty(epNode.path("link_m3u8"));
                    String rawDirect = textOrEmpty(epNode.path("link_direct"));
                    String rawEmbed = textOrEmpty(epNode.path("link_embed"));
                    String resolvedM3u8 = hasText(rawM3u8) ? resolveMediaUrl(rawM3u8, mediaBaseUrl) : "";
                    String resolvedDirect = hasText(rawDirect) ? resolveMediaUrl(rawDirect, mediaBaseUrl) : "";
                    String resolvedEmbed = hasText(rawEmbed) ? resolveMediaUrl(rawEmbed, mediaBaseUrl) : "";

                    String linkM3u8 = null;
                    String linkDirect = null;
                    if (hasText(resolvedM3u8)) {
                        if (isDirectVideoUrl(resolvedM3u8)) {
                            linkDirect = resolvedM3u8;
                        } else {
                            linkM3u8 = resolvedM3u8;
                            linkDirect = hasText(resolvedDirect) ? resolvedDirect : null;
                        }
                    } else if (hasText(resolvedDirect)) {
                        linkDirect = resolvedDirect;
                    }
                    String linkEmbed = hasText(resolvedEmbed) ? resolvedEmbed : null;
                    if (linkM3u8 == null && linkDirect == null && linkEmbed == null) {
                        continue;
                    }
                    if (firstVideoPath.isEmpty()) {
                        firstVideoPath = firstNonBlank(rawM3u8, rawDirect);
                    }
                    String epName = firstNonBlank(textOrEmpty(epNode.path("name")), "Tập " + idx);
                    String epSlug = firstNonBlank(
                            textOrEmpty(epNode.path("slug")),
                            textOrEmpty(epNode.path("filename")),
                            "tap-" + idx);
                    String filename = textOrEmpty(epNode.path("filename"));
                    eps.add(new Episode(
                            epName,
                            epSlug,
                            filename.isEmpty() ? null : filename,
                            linkEmbed,
                            linkM3u8,
                            linkDirect,
                            List.of()
                    ));
                }
                if (!eps.isEmpty()) {
                    servers.add(new EpisodeServer(serverName, List.copyOf(eps)));
                }
            }
        }
        if (servers.isEmpty()) {
            return null;
        }

        List<Taxonomy> categories = parseTaxonomyList(movieNode.path("category"));
        if (categories.isEmpty()) {
            categories = List.of(new Taxonomy("phim-ngan", "Phim Ngắn", "phim-ngan"));
        }
        List<Taxonomy> countries = parseTaxonomyList(movieNode.path("country"));
        if (countries.isEmpty()) {
            countries = List.of(new Taxonomy("trung-quoc", "Trung Quốc", "trung-quoc"));
        }

        String title = firstNonBlank(textOrEmpty(movieNode.path("name")), textOrEmpty(movieNode.path("title")), slug);
        String originName = textOrEmpty(movieNode.path("origin_name"));
        String fallbackPoster = resolveMediaUrl("phimngan/" + slug + "/poster.jpg", mediaBaseUrl);
        String rawPoster = textOrEmpty(movieNode.path("poster_url"));
        String rawThumb = textOrEmpty(movieNode.path("thumb_url"));
        String posterUrl = (!hasText(rawPoster) || isSegmentThumbnail(rawPoster))
                ? fallbackPoster
                : resolveMediaUrl(rawPoster, mediaBaseUrl);
        String thumbUrl = (!hasText(rawThumb) || isSegmentThumbnail(rawThumb))
                ? fallbackPoster
                : resolveMediaUrl(rawThumb, mediaBaseUrl);

        Integer year = movieNode.hasNonNull("year") && movieNode.path("year").isInt()
                ? movieNode.path("year").asInt() : null;
        String type = firstNonBlank(textOrEmpty(movieNode.path("type")), "phim-ngan");
        String status = firstNonBlank(textOrEmpty(movieNode.path("status")), "ongoing");
        String quality = firstNonBlank(textOrEmpty(movieNode.path("quality")), "HD");
        String lang = firstNonBlank(
                textOrEmpty(movieNode.path("lang")),
                servers.get(0).serverName(),
                detectLang(title, firstVideoPath));

        int epCount = servers.stream().mapToInt(s -> s.episodes().size()).max().orElse(0);
        String duration = firstNonBlank(textOrEmpty(movieNode.path("time")), epCount + " tập");
        String epCurrent = firstNonBlank(
                textOrEmpty(movieNode.path("episode_current")),
                epCount == 1 ? "Full" : ("Tập " + epCount));
        String epTotal = firstNonBlank(textOrEmpty(movieNode.path("episode_total")), String.valueOf(epCount));
        String modifiedAt = toIsoTimestamp(textOrEmpty(movieNode.path("updated_at")));

        String catText = categories.stream()
                .map(Taxonomy::name)
                .filter(ShortDramaService::hasText)
                .collect(Collectors.joining(", "));
        String rawDesc = textOrEmpty(movieNode.path("content"));
        String desc = hasText(rawDesc)
                ? rawDesc
                : title + " — Thể loại: " + (catText.isEmpty() ? "Phim Ngắn" : catText)
                + ". Số tập: " + duration + " · Ngôn ngữ: " + lang + ".";

        return new MovieDetail(
                slug,
                slug,
                title,
                originName,
                desc,
                posterUrl,
                thumbUrl,
                null,
                year,
                type,
                status,
                quality,
                lang,
                duration,
                epCurrent,
                epTotal,
                parseStringList(movieNode.path("actor")),
                parseStringList(movieNode.path("director")),
                List.copyOf(categories),
                List.copyOf(countries),
                List.copyOf(servers),
                null,
                null,
                BUILT_IN_SOURCE,
                modifiedAt
        );
    }

    private static List<Taxonomy> parseTaxonomyList(JsonNode arrayNode) {
        if (!arrayNode.isArray() || arrayNode.isEmpty()) {
            return List.of();
        }
        List<Taxonomy> out = new ArrayList<>();
        for (JsonNode item : arrayNode) {
            String rawSlug = textOrEmpty(item.path("slug"));
            String rawName = textOrEmpty(item.path("name"));
            String slug = hasText(rawSlug) ? lower(rawSlug) : (hasText(rawName) ? toSlug(rawName) : "");
            if (!hasText(slug)) {
                continue;
            }
            String id = firstNonBlank(textOrEmpty(item.path("id")), slug);
            String name = firstNonBlank(rawName, slug);
            out.add(new Taxonomy(id, name, slug));
        }
        return out;
    }

    private static List<String> parseStringList(JsonNode arrayNode) {
        if (!arrayNode.isArray() || arrayNode.isEmpty()) {
            return List.of();
        }
        List<String> out = new ArrayList<>();
        for (JsonNode item : arrayNode) {
            String text = textOrEmpty(item);
            if (hasText(text)) {
                out.add(text);
            }
        }
        return List.copyOf(out);
    }

    private MovieDetail mapXapiDetail(JsonNode detailNode, String mediaBaseUrl) {
        String slug = textOrEmpty(detailNode.path("slug"));
        if (!hasText(slug) || TAP_SLUG_RE.matcher(slug).matches()) {
            return null;
        }

        List<Taxonomy> categories = new ArrayList<>();
        boolean hasPhimNganCategory = false;
        JsonNode catsNode = detailNode.path("categories");
        if (catsNode.isArray()) {
            for (JsonNode c : catsNode) {
                String catSlug = textOrEmpty(c.path("slug"));
                String catName = textOrEmpty(c.path("name"));
                if (!hasText(catSlug)) continue;
                String cleanSlug = lower(catSlug);
                if ("phim-ngan".equals(cleanSlug)) {
                    hasPhimNganCategory = true;
                }
                categories.add(new Taxonomy(cleanSlug, hasText(catName) ? catName : cleanSlug, cleanSlug));
            }
        }

        JsonNode episodesNode = detailNode.path("episodes");
        if (!episodesNode.isArray() || episodesNode.isEmpty()) {
            return null;
        }

        List<RawXapiEpisode> rawEpisodes = new ArrayList<>();
        boolean hasPhimNganPath = false;
        int fallbackOrder = 0;
        for (JsonNode ep : episodesNode) {
            fallbackOrder++;
            String rawVideoPath = textOrEmpty(ep.path("video_path"));
            if (!hasText(rawVideoPath)) {
                continue;
            }
            String noLeadingSlash = stripLeadingSlashes(rawVideoPath);
            if (noLeadingSlash.toLowerCase(Locale.ROOT).startsWith("phimngan/")) {
                hasPhimNganPath = true;
            }
            Integer epNum = ep.hasNonNull("ep_number") ? ep.path("ep_number").asInt() : null;
            String epName = textOrEmpty(ep.path("ep_name"));
            rawEpisodes.add(new RawXapiEpisode(epNum, epName, rawVideoPath, fallbackOrder));
        }

        if (rawEpisodes.isEmpty() || (!hasPhimNganCategory && !hasPhimNganPath)) {
            return null;
        }

        rawEpisodes.sort(Comparator
                .comparingInt((RawXapiEpisode e) -> e.epNumber() != null ? e.epNumber() : Integer.MAX_VALUE)
                .thenComparingInt(RawXapiEpisode::order));

        List<Episode> episodes = new ArrayList<>(rawEpisodes.size());
        for (int i = 0; i < rawEpisodes.size(); i++) {
            RawXapiEpisode raw = rawEpisodes.get(i);
            int num = raw.epNumber() != null ? raw.epNumber() : (i + 1);
            String epName = hasText(raw.epName()) ? raw.epName() : ("Tập " + num);
            String epSlug = "tap-" + num;
            String videoUrl = resolveMediaUrl(raw.videoPath(), mediaBaseUrl);
            boolean direct = isDirectVideoUrl(videoUrl);
            episodes.add(new Episode(
                    epName,
                    epSlug,
                    null,
                    null,
                    direct ? null : videoUrl,
                    direct ? videoUrl : null,
                    List.of()
            ));
        }

        if (categories.isEmpty()) {
            categories.add(new Taxonomy("phim-ngan", "Phim Ngắn", "phim-ngan"));
        }
        List<Taxonomy> countries = List.of(new Taxonomy("trung-quoc", "Trung Quốc", "trung-quoc"));

        String title = firstNonBlank(textOrEmpty(detailNode.path("title")), slug);
        String posterUrl = resolveMediaUrl(textOrEmpty(detailNode.path("poster")), mediaBaseUrl);
        String status = firstNonBlank(textOrEmpty(detailNode.path("status")), "ongoing");
        String lang = detectLang(title, rawEpisodes.get(0).videoPath());
        String duration = episodes.size() + " tập";
        String epCurrent = episodes.size() == 1 ? "Full" : ("Tập " + episodes.size());
        String modifiedAt = toIsoTimestamp(textOrEmpty(detailNode.path("updated_at")));

        String catText = categories.stream()
                .map(Taxonomy::name)
                .filter(ShortDramaService::hasText)
                .collect(Collectors.joining(", "));
        String rawDesc = textOrEmpty(detailNode.path("description"));
        String desc = hasText(rawDesc)
                ? rawDesc
                : title + " — Thể loại: " + (catText.isEmpty() ? "Phim Ngắn" : catText)
                + ". Số tập: " + duration + " · Ngôn ngữ: " + lang + ".";

        List<EpisodeServer> servers = List.of(new EpisodeServer(lang, List.copyOf(episodes)));

        return new MovieDetail(
                slug,
                slug,
                title,
                "",
                desc,
                posterUrl,
                posterUrl,
                null,
                null,
                "phim-ngan",
                status,
                "HD",
                lang,
                duration,
                epCurrent,
                String.valueOf(episodes.size()),
                List.of(),
                List.of(),
                List.copyOf(categories),
                countries,
                servers,
                null,
                null,
                BUILT_IN_SOURCE,
                modifiedAt
        );
    }

    private JsonNode fetchJson(
            String url,
            String expectedBaseUrl,
            String apiDomain,
            String apiKey,
            boolean allowNotFound
    ) {
        URI targetUri = URI.create(url);
        URI expectedBase = URI.create(expectedBaseUrl);
        if (!expectedBase.getScheme().equalsIgnoreCase(targetUri.getScheme())
                || expectedBase.getHost() == null
                || !expectedBase.getHost().equalsIgnoreCase(targetUri.getHost())
                || expectedBase.getPort() != targetUri.getPort()) {
            throw new IllegalStateException("URL ngoài phạm vi cho phép: " + url);
        }

        IOException lastIo = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                HttpRequest.Builder reqBuilder = HttpRequest.newBuilder(targetUri)
                        .timeout(Duration.ofSeconds(15))
                        .header("Accept", "application/json")
                        .GET();
                if (hasText(apiKey)) {
                    reqBuilder.header("X-API-Key", apiKey);
                }
                if (hasText(apiDomain)) {
                    reqBuilder.header("X-Domain", apiDomain);
                }
                HttpResponse<InputStream> resp = httpClient.send(reqBuilder.build(), HttpResponse.BodyHandlers.ofInputStream());
                int code = resp.statusCode();
                if (code == 404 && allowNotFound) {
                    closeQuietly(resp.body());
                    return null;
                }
                if (code == 401 || code == 403) {
                    closeQuietly(resp.body());
                    throw new IllegalStateException("MeoPhim XAPI từ chối xác thực (HTTP " + code + ").");
                }
                if (code == 429 || code >= 500) {
                    closeQuietly(resp.body());
                    lastIo = new IOException("HTTP " + code + " từ " + url);
                    continue;
                }
                if (code < 200 || code >= 300) {
                    closeQuietly(resp.body());
                    throw new IllegalStateException("MeoPhim XAPI lỗi HTTP " + code + " khi gọi " + url);
                }
                try (InputStream in = resp.body()) {
                    if (in == null) return null;
                    byte[] bytes = in.readNBytes(MAX_JSON_BYTES + 1);
                    if (bytes.length > MAX_JSON_BYTES) {
                        throw new IOException("Phản hồi JSON vượt giới hạn 4MB từ " + url);
                    }
                    if (bytes.length == 0) return null;
                    return mapper.readTree(bytes);
                }
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Đã hủy đồng bộ MeoPhim XAPI.", ex);
            } catch (IOException ex) {
                lastIo = ex;
            }
        }
        throw new IllegalStateException("Không kết nối được MeoPhim XAPI: " + rootMessage(lastIo), lastIo);
    }

    private boolean headExists(String url, String expectedBaseUrl) {
        if (!hasText(url) || !hasText(expectedBaseUrl)) {
            return false;
        }
        URI targetUri = URI.create(url);
        URI expectedBase = URI.create(expectedBaseUrl);
        if (!expectedBase.getScheme().equalsIgnoreCase(targetUri.getScheme())
                || expectedBase.getHost() == null
                || !expectedBase.getHost().equalsIgnoreCase(targetUri.getHost())
                || expectedBase.getPort() != targetUri.getPort()) {
            return false;
        }
        try {
            HttpRequest req = HttpRequest.newBuilder(targetUri)
                    .timeout(Duration.ofSeconds(8))
                    .method("HEAD", HttpRequest.BodyPublishers.noBody())
                    .build();
            HttpResponse<Void> resp = httpClient.send(req, HttpResponse.BodyHandlers.discarding());
            return resp.statusCode() == 200;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return false;
        } catch (IOException ex) {
            return false;
        }
    }

    private List<String> listR2Slugs(
            String r2Endpoint,
            String r2Bucket,
            String accessKeyId,
            String secretAccessKey
    ) {
        URI baseUri = URI.create(r2Endpoint);
        String basePath = stripTrailingSlashes(baseUri.getRawPath());
        String encodedBucket = awsUriEncode(r2Bucket, true);
        String canonicalUri = (basePath.isEmpty() ? "" : basePath) + "/" + encodedBucket;

        Set<String> slugs = new LinkedHashSet<>();
        Set<String> seenTokens = new HashSet<>();
        String continuationToken = null;

        for (int page = 0; page < MAX_XAPI_PAGES; page++) {
            String canonicalQuery = buildListObjectsV2Query(continuationToken);
            URI targetUri = URI.create(r2Endpoint + "/" + encodedBucket + "?" + canonicalQuery);
            byte[] xmlBytes = fetchSignedR2Xml(targetUri, canonicalUri, canonicalQuery, accessKeyId, secretAccessKey);
            R2ListResult parsed = parseR2ListXml(xmlBytes);
            slugs.addAll(parsed.slugs());
            if (!parsed.truncated() || !hasText(parsed.nextContinuationToken())) {
                break;
            }
            if (!seenTokens.add(parsed.nextContinuationToken())) {
                break;
            }
            continuationToken = parsed.nextContinuationToken();
        }
        return List.copyOf(slugs);
    }

    private byte[] fetchSignedR2Xml(
            URI targetUri,
            String canonicalUri,
            String canonicalQuery,
            String accessKeyId,
            String secretAccessKey
    ) {
        IOException lastIo = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                Instant now = Instant.now();
                String amzDate = AMZ_DATE_FMT.format(now);
                String dateStamp = AMZ_STAMP_FMT.format(now);
                String canonicalHost = canonicalHostHeader(targetUri);
                String authorization = signAwsV4Get(
                        canonicalUri, canonicalQuery, canonicalHost, amzDate, dateStamp, accessKeyId, secretAccessKey);

                HttpRequest req = HttpRequest.newBuilder(targetUri)
                        .timeout(Duration.ofSeconds(15))
                        .header("Accept", "application/xml")
                        .header("x-amz-content-sha256", EMPTY_SHA256)
                        .header("x-amz-date", amzDate)
                        .header("Authorization", authorization)
                        .GET()
                        .build();
                HttpResponse<InputStream> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofInputStream());
                int code = resp.statusCode();
                if (code == 401 || code == 403) {
                    closeQuietly(resp.body());
                    throw new IllegalStateException("Cloudflare R2 từ chối xác thực (HTTP " + code + ").");
                }
                if (code == 429 || code >= 500) {
                    closeQuietly(resp.body());
                    lastIo = new IOException("HTTP " + code + " từ R2 ListObjectsV2");
                    continue;
                }
                if (code < 200 || code >= 300) {
                    closeQuietly(resp.body());
                    throw new IllegalStateException("Cloudflare R2 lỗi HTTP " + code + " khi liệt kê phim.");
                }
                try (InputStream in = resp.body()) {
                    if (in == null) {
                        return new byte[0];
                    }
                    byte[] bytes = in.readNBytes(MAX_JSON_BYTES + 1);
                    if (bytes.length > MAX_JSON_BYTES) {
                        throw new IOException("Phản hồi XML R2 vượt giới hạn 4MB.");
                    }
                    return bytes;
                }
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Đã hủy liệt kê Cloudflare R2.", ex);
            } catch (IOException ex) {
                lastIo = ex;
            }
        }
        throw new IllegalStateException("Không kết nối được Cloudflare R2: " + rootMessage(lastIo), lastIo);
    }

    private static R2ListResult parseR2ListXml(byte[] xmlBytes) {
        if (xmlBytes == null || xmlBytes.length == 0) {
            return new R2ListResult(List.of(), false, null);
        }
        try {
            DocumentBuilderFactory dbf = DocumentBuilderFactory.newInstance();
            dbf.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
            dbf.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
            dbf.setFeature("http://xml.org/sax/features/external-general-entities", false);
            dbf.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
            dbf.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
            dbf.setXIncludeAware(false);
            dbf.setExpandEntityReferences(false);
            try {
                dbf.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
                dbf.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
            } catch (IllegalArgumentException ignored) {
                // Mot so parser khong ho tro thuoc tinh ACCESS_EXTERNAL_*.
            }

            Document doc = dbf.newDocumentBuilder().parse(new ByteArrayInputStream(xmlBytes));
            Element root = doc.getDocumentElement();

            List<String> slugs = new ArrayList<>();
            NodeList commonPrefixes = root.getElementsByTagName("CommonPrefixes");
            for (int i = 0; i < commonPrefixes.getLength(); i++) {
                Element cp = (Element) commonPrefixes.item(i);
                NodeList prefixNodes = cp.getElementsByTagName("Prefix");
                if (prefixNodes.getLength() == 0) continue;
                String rawPrefix = prefixNodes.item(0).getTextContent();
                if (!hasText(rawPrefix)) continue;
                String trimmed = rawPrefix.trim();
                if (trimmed.startsWith("phimngan/")) {
                    trimmed = trimmed.substring("phimngan/".length());
                }
                while (trimmed.endsWith("/")) {
                    trimmed = trimmed.substring(0, trimmed.length() - 1);
                }
                if (!hasText(trimmed) || trimmed.contains("/") || TAP_SLUG_RE.matcher(trimmed).matches()) {
                    continue;
                }
                slugs.add(trimmed);
            }

            boolean truncated = false;
            NodeList truncatedNodes = root.getElementsByTagName("IsTruncated");
            if (truncatedNodes.getLength() > 0) {
                truncated = "true".equalsIgnoreCase(truncatedNodes.item(0).getTextContent().trim());
            }
            String nextToken = null;
            NodeList tokenNodes = root.getElementsByTagName("NextContinuationToken");
            if (tokenNodes.getLength() > 0) {
                nextToken = tokenNodes.item(0).getTextContent().trim();
            }
            return new R2ListResult(slugs, truncated, nextToken);
        } catch (Exception ex) {
            throw new IllegalStateException("Phản hồi XML từ Cloudflare R2 không hợp lệ: " + rootMessage(ex), ex);
        }
    }

    static String signAwsV4Get(
            String canonicalUri,
            String canonicalQuery,
            String canonicalHost,
            String amzDate,
            String dateStamp,
            String accessKeyId,
            String secretAccessKey
    ) {
        String canonicalHeaders = "host:" + canonicalHost + "\n"
                + "x-amz-content-sha256:" + EMPTY_SHA256 + "\n"
                + "x-amz-date:" + amzDate + "\n";
        String signedHeaders = "host;x-amz-content-sha256;x-amz-date";
        String canonicalRequest = "GET\n"
                + canonicalUri + "\n"
                + canonicalQuery + "\n"
                + canonicalHeaders + "\n"
                + signedHeaders + "\n"
                + EMPTY_SHA256;
        String credentialScope = dateStamp + "/" + R2_REGION + "/" + R2_SERVICE + "/aws4_request";
        String stringToSign = "AWS4-HMAC-SHA256\n"
                + amzDate + "\n"
                + credentialScope + "\n"
                + sha256Hex(canonicalRequest);

        byte[] kSecret = ("AWS4" + secretAccessKey).getBytes(StandardCharsets.UTF_8);
        byte[] kDate = hmacSha256(kSecret, dateStamp);
        byte[] kRegion = hmacSha256(kDate, R2_REGION);
        byte[] kService = hmacSha256(kRegion, R2_SERVICE);
        byte[] kSigning = hmacSha256(kService, "aws4_request");
        String signature = bytesToHex(hmacSha256(kSigning, stringToSign));

        return "AWS4-HMAC-SHA256 Credential=" + accessKeyId + "/" + credentialScope
                + ", SignedHeaders=" + signedHeaders
                + ", Signature=" + signature;
    }

    private static String buildListObjectsV2Query(String continuationToken) {
        if (hasText(continuationToken)) {
            return "continuation-token=" + awsUriEncode(continuationToken.trim(), true)
                    + "&delimiter=%2F&list-type=2&prefix=phimngan%2F";
        }
        return "delimiter=%2F&list-type=2&prefix=phimngan%2F";
    }

    private static String canonicalHostHeader(URI uri) {
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        int port = uri.getPort();
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (port <= 0 || ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443)) {
            return host;
        }
        return host + ":" + port;
    }

    private static String awsUriEncode(String value, boolean encodeSlash) {
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            int c = b & 0xFF;
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == '_' || c == '-' || c == '~' || c == '.') {
                out.append((char) c);
            } else if (c == '/' && !encodeSlash) {
                out.append('/');
            } else {
                out.append('%')
                        .append(Character.toUpperCase(Character.forDigit((c >> 4) & 0xF, 16)))
                        .append(Character.toUpperCase(Character.forDigit(c & 0xF, 16)));
            }
        }
        return out.toString();
    }

    private static String stripTrailingSlashes(String raw) {
        if (raw == null || raw.isEmpty()) {
            return "";
        }
        String s = raw;
        while (s.endsWith("/")) {
            s = s.substring(0, s.length() - 1);
        }
        return s;
    }

    private static byte[] hmacSha256(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new IllegalStateException("Lỗi HMAC-SHA256: " + ex.getMessage(), ex);
        }
    }

    private static String sha256Hex(String data) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return bytesToHex(md.digest(data.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new IllegalStateException("Lỗi SHA-256: " + ex.getMessage(), ex);
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    static boolean isSegmentThumbnail(String raw) {
        if (!hasText(raw)) {
            return false;
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        int q = clean.indexOf('?');
        if (q >= 0) clean = clean.substring(0, q);
        int h = clean.indexOf('#');
        if (h >= 0) clean = clean.substring(0, h);
        int slash = clean.lastIndexOf('/');
        String fileName = slash >= 0 ? clean.substring(slash + 1) : clean;
        return fileName.startsWith("seg_") || clean.endsWith(".ts");
    }

    private String validateHttpBaseUrl(String rawUrl) {
        String clean = normalizeBaseUrl(rawUrl, BUILT_IN_BASE_URL);
        if (enforcePublicUrl) {
            OutboundUrlGuard.requirePublicHttpUrl(clean);
        } else {
            URI uri = URI.create(clean);
            String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
            if ((!"http".equals(scheme) && !"https".equals(scheme)) || !hasText(uri.getHost())) {
                throw new IllegalArgumentException("URL không hợp lệ: " + rawUrl);
            }
        }
        return clean;
    }

    private String resolveApiBaseUrl() {
        if (testApiBaseUrl != null) return testApiBaseUrl;
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaApiBaseUrl() : null;
        return hasText(fromSettings) ? normalizeBaseUrl(fromSettings, BUILT_IN_BASE_URL) : BUILT_IN_BASE_URL;
    }

    private String resolveMediaBaseUrl() {
        if (testMediaBaseUrl != null) return testMediaBaseUrl;
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaMediaBaseUrl() : null;
        return hasText(fromSettings) ? normalizeBaseUrl(fromSettings, BUILT_IN_MEDIA_BASE_URL) : BUILT_IN_MEDIA_BASE_URL;
    }

    private String resolveApiDomain() {
        if (testApiDomain != null) return testApiDomain;
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaApiDomain() : null;
        return hasText(fromSettings) ? fromSettings.trim() : BUILT_IN_DOMAIN;
    }

    private String resolveApiKey() {
        if (testApiKey != null) return testApiKey;
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaApiKey() : null;
        return fromSettings == null ? "" : fromSettings.trim();
    }

    private boolean isR2Configured() {
        return hasText(resolveR2Endpoint())
                && hasText(resolveR2AccessKeyId())
                && hasText(resolveR2SecretAccessKey());
    }

    private String resolveR2Endpoint() {
        if (testR2Endpoint != null) return testR2Endpoint;
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaR2Endpoint() : null;
        return hasText(fromSettings) ? normalizeBaseUrl(fromSettings, "") : "";
    }

    private String resolveR2Bucket() {
        if (hasText(testR2Bucket)) return testR2Bucket.trim();
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaR2Bucket() : null;
        return hasText(fromSettings) ? fromSettings.trim() : DEFAULT_R2_BUCKET;
    }

    private String resolveR2AccessKeyId() {
        if (testR2AccessKey != null) return testR2AccessKey.trim();
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaR2AccessKeyId() : null;
        return fromSettings == null ? "" : fromSettings.trim();
    }

    private String resolveR2SecretAccessKey() {
        if (testR2SecretKey != null) return testR2SecretKey.trim();
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String fromSettings = settings != null ? settings.shortDramaR2SecretAccessKey() : null;
        return fromSettings == null ? "" : fromSettings.trim();
    }

    private static String buildXapiListUrl(String baseUrl, String updatedAfter, String cursorSlug) {
        StringBuilder sb = new StringBuilder(baseUrl)
                .append("/api/v1/movies?limit=")
                .append(XAPI_PAGE_LIMIT);
        if (hasText(updatedAfter)) {
            sb.append("&updated_after=").append(URLEncoder.encode(updatedAfter.trim(), StandardCharsets.UTF_8));
        }
        if (hasText(cursorSlug)) {
            sb.append("&cursor_slug=").append(URLEncoder.encode(cursorSlug.trim(), StandardCharsets.UTF_8));
        }
        return sb.toString();
    }

    private static String encodePathSegment(String segment) {
        return URLEncoder.encode(segment, StandardCharsets.UTF_8).replace("+", "%20");
    }

    static String resolveMediaUrl(String rawPath, String mediaBaseUrl) {
        if (!hasText(rawPath)) {
            return "";
        }
        String trimmed = rawPath.trim();
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (lower.startsWith("http://") || lower.startsWith("https://")) {
            return trimmed;
        }
        String cleanBase = normalizeBaseUrl(mediaBaseUrl, BUILT_IN_MEDIA_BASE_URL);
        String cleanPath = stripLeadingSlashes(trimmed);
        return cleanPath.isEmpty() ? "" : cleanBase + "/" + cleanPath;
    }

    static boolean isDirectVideoUrl(String url) {
        if (!hasText(url)) return false;
        String lower = url.trim().toLowerCase(Locale.ROOT);
        int q = lower.indexOf('?');
        if (q >= 0) lower = lower.substring(0, q);
        int hash = lower.indexOf('#');
        if (hash >= 0) lower = lower.substring(0, hash);
        for (String ext : DIRECT_VIDEO_EXTS) {
            if (lower.endsWith(ext)) {
                return true;
            }
        }
        return false;
    }

    private static String stripLeadingSlashes(String raw) {
        int i = 0;
        while (i < raw.length() && raw.charAt(i) == '/') {
            i++;
        }
        return raw.substring(i);
    }

    private static String detectLang(String title, String videoPath) {
        String combined = ((title == null ? "" : title) + " " + (videoPath == null ? "" : videoPath))
                .toLowerCase(Locale.ROOT);
        if (combined.contains("thuyết minh") || combined.contains("thuyet minh") || combined.contains("thuyet-minh")) {
            return "Thuyết Minh";
        }
        if (combined.contains("lồng tiếng") || combined.contains("long tieng") || combined.contains("long-tieng")) {
            return "Lồng Tiếng";
        }
        if (combined.contains("english sub") || combined.contains("engsub")) {
            return "Engsub";
        }
        return "Vietsub";
    }

    private static String toIsoTimestamp(String raw) {
        if (!hasText(raw)) {
            return Instant.now().toString();
        }
        String trimmed = raw.trim();
        if (trimmed.contains("T")) {
            return trimmed;
        }
        try {
            return LocalDateTime.parse(trimmed, XAPI_TS_FMT).toInstant(ZoneOffset.UTC).toString();
        } catch (Exception ignored) {
            return trimmed;
        }
    }

    private static String textOrEmpty(JsonNode node) {
        if (node == null || node.isNull() || node.isMissingNode()) {
            return "";
        }
        return node.asText("").trim();
    }

    private static List<String> filterValidHidden(List<String> currentHidden, List<MovieSummary> merged, boolean clearBuiltIn) {
        if (currentHidden == null || currentHidden.isEmpty()) {
            return List.of();
        }
        Set<String> validKeys = merged.stream().map(ShortDramaService::keyOf).collect(Collectors.toSet());
        return currentHidden.stream()
                .filter(k -> !clearBuiltIn || !k.startsWith(BUILT_IN_SOURCE + ":"))
                .filter(validKeys::contains)
                .toList();
    }

    private static void closeQuietly(InputStream in) {
        if (in != null) {
            try {
                in.close();
            } catch (IOException ignored) {
                // Bo qua loi dong stream.
            }
        }
    }

    // ------------------------------------------------------------------ noi bo & chi muc RAM

    private CachedCatalogView ensureCatalogView() {
        if (customSources != null) {
            Set<String> disabled = disabledSourceIds();
            if (!disabled.equals(cachedDisabledSources)) {
                synchronized (stateLock) {
                    if (!disabled.equals(cachedDisabledSources)) {
                        refreshCatalogViewLocked(state, disabled);
                    }
                }
            }
        }
        return catalogView;
    }

    private void refreshCatalogViewLocked(ShortDramaSnapshot snap) {
        refreshCatalogViewLocked(snap, disabledSourceIds());
    }

    private void refreshCatalogViewLocked(ShortDramaSnapshot snap, Set<String> disabled) {
        List<MovieSummary> visible = visibleItems(snap, disabled);
        List<ShortDramaGenre> genres = computeGenres(visible);
        List<SearchIndexEntry> index = buildSearchIndex(visible);
        this.cachedDisabledSources = Set.copyOf(disabled);
        this.catalogView = new CachedCatalogView(visible, genres, index);
        this.catalogVersion.incrementAndGet();
    }

    private static List<MovieSummary> visibleItems(ShortDramaSnapshot snap, Set<String> disabled) {
        Set<String> hidden = new HashSet<>(snap.hidden());
        List<MovieSummary> out = new ArrayList<>(snap.items().size());
        for (MovieSummary item : snap.items()) {
            if (item == null) continue;
            if (hidden.contains(keyOf(item))) continue;
            if (disabled.contains(lower(item.provider()))) continue;
            out.add(item);
        }
        return List.copyOf(out);
    }

    private static List<SearchIndexEntry> buildSearchIndex(List<MovieSummary> visible) {
        List<SearchIndexEntry> index = new ArrayList<>(visible.size());
        for (MovieSummary m : visible) {
            String foldedName = foldAscii(m.name());
            String foldedOrigin = foldAscii(m.originName());
            String slugLow = lower(m.slug());
            String haystack = (foldedName + " " + foldedOrigin + " " + slugLow.replace('-', ' ')).trim();
            Set<String> cats = new HashSet<>();
            if (m.categories() != null) {
                for (Taxonomy c : m.categories()) {
                    if (c != null && hasText(c.slug())) {
                        cats.add(lower(c.slug()));
                    }
                }
            }
            index.add(new SearchIndexEntry(m, foldedName, slugLow, haystack, Set.copyOf(cats)));
        }
        return List.copyOf(index);
    }

    private static int scoreSearchEntry(SearchIndexEntry entry, String foldedQ, String[] tokens) {
        if (entry.foldedName().startsWith(foldedQ)) return 3;
        if (entry.foldedName().contains(foldedQ) || entry.slugLower().contains(foldedQ)) return 2;
        if (tokens.length == 0) return 0;
        String hay = entry.foldedHaystack();
        for (String tok : tokens) {
            if (!tok.isEmpty() && !hay.contains(tok)) {
                return 0;
            }
        }
        return 1;
    }

    private static List<ShortDramaGenre> computeGenres(List<MovieSummary> catalog) {
        Map<String, GenreCounter> counts = new LinkedHashMap<>();
        for (MovieSummary item : catalog) {
            if (item.categories() == null) continue;
            for (Taxonomy cat : item.categories()) {
                if (cat == null || cat.slug() == null || cat.slug().isBlank()) continue;
                counts.compute(cat.slug(), (slug, cur) -> cur == null
                        ? new GenreCounter(slug, cat.name(), 1)
                        : new GenreCounter(slug, cur.name, cur.total + 1));
            }
        }
        return counts.values().stream()
                .map(c -> new ShortDramaGenre(c.slug, c.name, c.total))
                .sorted(Comparator.comparingInt(ShortDramaGenre::total).reversed()
                        .thenComparing(ShortDramaGenre::name))
                .toList();
    }

    private Set<String> disabledSourceIds() {
        if (customSources == null) return Set.of();
        Set<String> out = new HashSet<>();
        for (CustomSource src : customSources.all()) {
            if (isShortSource(src.id()) && !src.enabled()) {
                out.add(src.id());
            }
        }
        return out;
    }

    /** Thay toan bo phim cua mot nguon bang danh sach moi, giu nguyen phim cac nguon khac. */
    static List<MovieSummary> mergeProvider(List<MovieSummary> existing, String provider, Collection<MovieSummary> fresh) {
        String wanted = lower(provider);
        List<MovieSummary> merged = new ArrayList<>(existing.size() + fresh.size());
        for (MovieSummary item : existing) {
            if (!wanted.equals(lower(item.provider()))) merged.add(item);
        }
        merged.addAll(fresh);
        return merged.stream()
                .sorted(Comparator.comparing(
                        (MovieSummary m) -> m.modifiedAt() == null ? "" : m.modifiedAt(),
                        Comparator.reverseOrder()))
                .toList();
    }

    static List<MovieSummary> filterByCategory(List<MovieSummary> items, String categorySlug) {
        String wanted = normalizeCategoryFilter(categorySlug);
        if (wanted == null) {
            return items;
        }
        List<MovieSummary> out = new ArrayList<>();
        for (MovieSummary item : items) {
            if (hasCategorySlug(item, wanted)) {
                out.add(item);
            }
        }
        return out;
    }

    private static String normalizeCategoryFilter(String categorySlug) {
        if (categorySlug == null || categorySlug.isBlank()) return null;
        String wanted = toSlug(categorySlug);
        if ("all".equals(wanted) || "tat-ca".equals(wanted)) return null;
        return wanted;
    }

    private static boolean hasCategorySlug(MovieSummary item, String wantedSlug) {
        if (item == null || item.categories() == null) return false;
        for (Taxonomy cat : item.categories()) {
            if (cat != null && wantedSlug.equals(lower(cat.slug()))) {
                return true;
            }
        }
        return false;
    }

    static String buildSourceId(String name) {
        String slug = toSlug(name);
        String id = SHORT_SOURCE_PREFIX + slug;
        if (id.length() > 31) {
            id = id.substring(0, 31);
        }
        while (id.endsWith("-")) {
            id = id.substring(0, id.length() - 1);
        }
        return id;
    }

    public static String toSlug(String raw) {
        String slug = ProviderSupport.slugify(raw);
        return slug == null ? "khac" : slug;
    }

    private static HeroStudioConfig resolveShortDramaHero(ShortDramaStudioConfig studioCfg, List<HeroSlideItem> slides) {
        if (studioCfg != null && studioCfg.hero() != null) {
            return studioCfg.hero().withSlides(slides);
        }
        HeroStudioConfig defs = HeroStudioConfig.defaults();
        if (studioCfg == null) {
            return defs.withSlides(slides);
        }
        String mode = hasText(studioCfg.heroDisplayMode()) ? studioCfg.heroDisplayMode() : defs.displayMode();
        return defs.withPlaybackAndSlides(
                mode, studioCfg.heroAutoplay(), studioCfg.heroMutedByDefault(), studioCfg.heroLoop(), slides);
    }

    private static String primaryCategorySlug(MovieSummary m) {
        if (m == null || m.categories() == null || m.categories().isEmpty()) return "phim-ngan";
        Taxonomy first = m.categories().get(0);
        return (first != null && hasText(first.slug())) ? first.slug() : "phim-ngan";
    }

    private static String primaryCategoryName(MovieSummary m) {
        if (m == null || m.categories() == null || m.categories().isEmpty()) return "Phim Ngắn";
        Taxonomy first = m.categories().get(0);
        return (first != null && hasText(first.name())) ? first.name().trim() : "Phim Ngắn";
    }

    private static String buildSlideSubtitle(MovieSummary m) {
        List<String> parts = new ArrayList<>(3);
        String cat = primaryCategoryName(m);
        if (hasText(cat)) parts.add(cat);
        if (hasText(m.time())) parts.add(m.time());
        if (hasText(m.quality())) parts.add(m.quality());
        return String.join(" · ", parts);
    }

    public static boolean isShortSource(String id) {
        return id != null && id.trim().toLowerCase(Locale.ROOT).startsWith(SHORT_SOURCE_PREFIX);
    }

    private void requireCustomSources() {
        if (customSources == null) {
            throw new IllegalStateException("Chưa cấu hình dịch vụ nguồn phát.");
        }
    }

    private CustomSource requireShortSource(String id) {
        if (!isShortSource(id)) {
            throw new IllegalArgumentException("Nguồn '" + id + "' không thuộc mục Phim Ngắn.");
        }
        return customSources.find(id)
                .orElseThrow(() -> new IllegalArgumentException("Không có nguồn '" + id + "'."));
    }

    private static int countProvider(List<MovieSummary> items, String provider) {
        String wanted = lower(provider);
        int n = 0;
        for (MovieSummary item : items) {
            if (item != null && wanted.equals(lower(item.provider()))) n++;
        }
        return n;
    }

    private static int countHidden(List<MovieSummary> items, Set<String> hidden, String provider) {
        String wanted = lower(provider);
        int n = 0;
        for (MovieSummary item : items) {
            if (item != null && wanted.equals(lower(item.provider())) && hidden.contains(keyOf(item))) n++;
        }
        return n;
    }

    static String keyOf(MovieSummary m) {
        return lower(m.provider()) + ":" + lower(m.slug());
    }

    private static String lower(String s) {
        return s == null ? "" : s.trim().toLowerCase(Locale.ROOT);
    }

    private static String nullToEmpty(String s) {
        return s == null ? "" : s;
    }

    private static String normSlug(String slug) {
        return lower(slug);
    }

    private static boolean hasText(String s) {
        return s != null && !s.isBlank();
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (hasText(v)) return v.trim();
        }
        return "";
    }

    private static String foldAscii(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String withoutD = raw.trim().replace('đ', 'd').replace('Đ', 'D').toLowerCase(Locale.ROOT);
        String decomposed = Normalizer.normalize(withoutD, Normalizer.Form.NFD);
        String ascii = COMBINING_MARKS_RE.matcher(decomposed).replaceAll("");
        return WHITESPACE_RE.matcher(ascii.replaceAll("[^a-z0-9\\s]", " ")).replaceAll(" ").trim();
    }

    private static String normalizeBaseUrl(String raw, String fallback) {
        String base = hasText(raw) ? raw.trim() : fallback;
        while (base.endsWith("/")) {
            base = base.substring(0, base.length() - 1);
        }
        return base;
    }

    private static HttpClient defaultHttpClient() {
        return HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
    }

    private static String rootMessage(Throwable ex) {
        if (ex == null) return "";
        Throwable t = ex;
        while (t.getCause() != null && t.getCause() != t) t = t.getCause();
        String msg = t.getMessage();
        return msg == null || msg.isBlank() ? t.getClass().getSimpleName() : msg;
    }

    private void commitSnapshot(ShortDramaSnapshot next) {
        synchronized (stateLock) {
            persistSnapshot(next);
            state = next;
            refreshCatalogViewLocked(next);
        }
        hubCache.invalidateAll();
        evictPublicMovieCaches();
    }

    private void evictPublicMovieCaches() {
        CacheManager cm = cacheManagerProvider != null ? cacheManagerProvider.getIfAvailable() : null;
        if (cm != null) {
            for (String cacheName : List.of(
                    CacheConfig.MOVIE_DETAIL_CACHE,
                    CacheConfig.MOVIE_LIST_CACHE,
                    CacheConfig.MOVIE_PREVIEW_CACHE,
                    CacheConfig.TAXONOMY_CACHE)) {
                org.springframework.cache.Cache cache = cm.getCache(cacheName);
                if (cache != null) {
                    cache.clear();
                }
            }
        }
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (adminState != null) {
            adminState.bumpConfigVersion();
        }
    }

    private ShortDramaSnapshot loadSnapshot() {
        if (snapshotFile == null || !Files.exists(snapshotFile)) {
            this.snapshotLoadFailed = false;
            return ShortDramaSnapshot.empty();
        }
        try {
            ShortDramaSnapshot loaded = mapper.readValue(snapshotFile.toFile(), ShortDramaSnapshot.class);
            this.snapshotLoadFailed = false;
            return loaded == null ? ShortDramaSnapshot.empty() : loaded;
        } catch (Exception ex) {
            this.snapshotLoadFailed = true;
            log.warn("[short-dramas] Khong doc duoc snapshot {}: {} — tam khoa ghi de tu dong.",
                    snapshotFile, ex.getMessage());
            return ShortDramaSnapshot.empty();
        }
    }

    private Map<String, MovieDetail> loadLocalDetails() {
        if (snapshotFile == null) {
            this.detailsLoadFailed = false;
            return Map.of();
        }
        Path detailsFile = snapshotFile.resolveSibling(DETAILS_FILE_NAME);
        if (!Files.exists(detailsFile)) {
            this.detailsLoadFailed = false;
            return Map.of();
        }
        try {
            var type = mapper.getTypeFactory().constructMapType(LinkedHashMap.class, String.class, MovieDetail.class);
            Map<String, MovieDetail> raw = mapper.readValue(detailsFile.toFile(), type);
            this.detailsLoadFailed = false;
            if (raw == null || raw.isEmpty()) return Map.of();
            Map<String, MovieDetail> normalized = new LinkedHashMap<>(raw.size());
            raw.forEach((k, v) -> {
                if (k != null && v != null && hasText(v.slug())) {
                    normalized.put(normSlug(k), v);
                }
            });
            log.info("[short-dramas] Da nap {} chi tiet phim ngan cuc bo tu {}.", normalized.size(), detailsFile.getFileName());
            return Map.copyOf(normalized);
        } catch (Exception ex) {
            this.detailsLoadFailed = true;
            log.warn("[short-dramas] Khong doc duoc {}: {} — tam khoa ghi de tu dong.", detailsFile, ex.getMessage());
            return Map.of();
        }
    }

    private void persistSnapshot(ShortDramaSnapshot snapshot) {
        if (snapshotFile == null) return;
        writeAtomicJson(snapshotFile, snapshot, "snapshot");
    }

    private void persistLocalDetails(Map<String, MovieDetail> details) {
        if (snapshotFile == null) return;
        if (detailsLoadFailed) {
            throw new IllegalStateException(
                    "Tệp chi tiết phim ngắn cục bộ bị hỏng lúc khởi động — tạm khóa ghi đè để tránh mất dữ liệu.");
        }
        Path detailsFile = snapshotFile.resolveSibling(DETAILS_FILE_NAME);
        writeAtomicJson(detailsFile, details, "details");
    }

    private void writeAtomicJson(Path targetFile, Object value, String label) {
        try {
            Path parent = targetFile.getParent();
            if (parent != null) {
                Files.createDirectories(parent);
            }
            Path tmp = targetFile.resolveSibling(targetFile.getFileName() + ".tmp");
            String json = mapper.writeValueAsString(value);
            Files.writeString(tmp, json, StandardCharsets.UTF_8);
            try {
                Files.move(tmp, targetFile, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (IOException atomicUnsupported) {
                Files.move(tmp, targetFile, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (Exception ex) {
            log.warn("[short-dramas] Loi ghi {} {}: {}", label, targetFile, ex.getMessage());
            throw new IllegalStateException("Không thể ghi dữ liệu " + label + " xuống đĩa: " + rootMessage(ex), ex);
        }
    }

    private static Path resolveSnapshotPath(AdminProperties adminProperties) {
        if (adminProperties != null && adminProperties.sourcesFile() != null && !adminProperties.sourcesFile().isBlank()) {
            Path parent = Path.of(adminProperties.sourcesFile()).getParent();
            if (parent != null) {
                return parent.resolve(SNAPSHOT_FILE_NAME);
            }
        }
        return Path.of("data", SNAPSHOT_FILE_NAME);
    }

    // ------------------------------------------------------------------ MovieProvider adapters

    private final class OfflineShortDramaProvider implements MovieProvider {
        @Override
        public ProviderType type() {
            return ProviderType.PHIMNGAN;
        }

        @Override
        public PageResponse<MovieSummary> latest(MovieQuery query) {
            MovieQuery q = query == null ? MovieQuery.of(1, 24) : query;
            PageResponse<MovieSummary> res = listShortDramas(q.page(), q.limit(), q.category());
            return PageResponse.of(res.items(), res.meta(), BUILT_IN_SOURCE);
        }

        @Override
        public PageResponse<MovieSummary> listByType(ListType listType, MovieQuery query) {
            return latest(query);
        }

        @Override
        public PageResponse<MovieSummary> search(String keyword, MovieQuery query) {
            MovieQuery q = query == null ? MovieQuery.of(1, 24) : query;
            PageResponse<MovieSummary> res = searchShortDramas(keyword, q.category(), q.page(), q.limit());
            return PageResponse.of(res.items(), res.meta(), BUILT_IN_SOURCE);
        }

        @Override
        public PageResponse<MovieSummary> listByCategory(String categorySlug, MovieQuery query) {
            MovieQuery q = query == null ? MovieQuery.of(1, 24) : query;
            PageResponse<MovieSummary> res = listShortDramas(q.page(), q.limit(), categorySlug);
            return PageResponse.of(res.items(), res.meta(), BUILT_IN_SOURCE);
        }

        @Override
        public PageResponse<MovieSummary> listByCountry(String countrySlug, MovieQuery query) {
            MovieQuery q = query == null ? MovieQuery.of(1, 24) : query;
            String wantedCountry = normalizeCategoryFilter(countrySlug);
            List<MovieSummary> visible = ensureCatalogView().visibleItems();
            List<MovieSummary> matched = wantedCountry == null ? visible : visible.stream()
                    .filter(m -> m.countries() != null && m.countries().stream()
                            .anyMatch(c -> c != null && wantedCountry.equals(lower(c.slug()))))
                    .toList();
            return paginateWithProvider(matched, q.page(), q.limit());
        }

        @Override
        public PageResponse<MovieSummary> listByYear(int year, MovieQuery query) {
            MovieQuery q = query == null ? MovieQuery.of(1, 24) : query;
            List<MovieSummary> visible = ensureCatalogView().visibleItems();
            List<MovieSummary> matched = visible.stream()
                    .filter(m -> m.year() != null && m.year() == year)
                    .toList();
            return paginateWithProvider(matched, q.page(), q.limit());
        }

        @Override
        public Optional<MovieDetail> findBySlug(String slug) {
            return findLocalDetail(slug);
        }

        @Override
        public List<Taxonomy> categories() {
            return listShortDramaGenres().stream()
                    .map(g -> new Taxonomy(g.slug(), g.name(), g.slug()))
                    .toList();
        }

        @Override
        public List<Taxonomy> countries() {
            return List.of(
                    new Taxonomy("trung-quoc", "Trung Quốc", "trung-quoc"),
                    new Taxonomy("viet-nam", "Việt Nam", "viet-nam")
            );
        }

        private PageResponse<MovieSummary> paginateWithProvider(List<MovieSummary> items, int page, int limit) {
            int safePage = Math.max(1, page);
            int safeLimit = Math.max(1, Math.min(PAGE_SIZE, limit));
            int from = (safePage - 1) * safeLimit;
            List<MovieSummary> slice = from >= items.size()
                    ? List.of()
                    : items.subList(from, Math.min(from + safeLimit, items.size()));
            return PageResponse.of(slice, PageMeta.of(safePage, safeLimit, items.size()), BUILT_IN_SOURCE);
        }
    }

    private enum EmptyOfflineProvider implements MovieProvider {
        INSTANCE;

        @Override
        public ProviderType type() {
            return ProviderType.PHIMNGAN;
        }

        @Override
        public PageResponse<MovieSummary> latest(MovieQuery query) {
            MovieQuery q = query == null ? MovieQuery.of(1, 24) : query;
            return PageResponse.empty(q.page(), q.limit(), BUILT_IN_SOURCE);
        }

        @Override
        public PageResponse<MovieSummary> listByType(ListType listType, MovieQuery query) {
            return latest(query);
        }

        @Override
        public PageResponse<MovieSummary> search(String keyword, MovieQuery query) {
            return latest(query);
        }

        @Override
        public PageResponse<MovieSummary> listByCategory(String categorySlug, MovieQuery query) {
            return latest(query);
        }

        @Override
        public PageResponse<MovieSummary> listByCountry(String countrySlug, MovieQuery query) {
            return latest(query);
        }

        @Override
        public PageResponse<MovieSummary> listByYear(int year, MovieQuery query) {
            return latest(query);
        }

        @Override
        public Optional<MovieDetail> findBySlug(String slug) {
            return Optional.empty();
        }

        @Override
        public List<Taxonomy> categories() {
            return List.of();
        }

        @Override
        public List<Taxonomy> countries() {
            return List.of();
        }
    }

    // ------------------------------------------------------------------ kieu du lieu

    private record R2ListResult(List<String> slugs, boolean truncated, String nextContinuationToken) {}

    private record RawXapiEpisode(Integer epNumber, String epName, String videoPath, int order) {}

    private record HubCacheKey(long catalogVersion, ShortDramaStudioConfig studioConfig, long viewFingerprint) {}

    private record SearchIndexEntry(
            MovieSummary movie,
            String foldedName,
            String slugLower,
            String foldedHaystack,
            Set<String> categorySlugs
    ) {}

    private record ScoredSearchHit(MovieSummary movie, int score, int order) {}

    private record CachedCatalogView(
            List<MovieSummary> visibleItems,
            List<ShortDramaGenre> genres,
            List<SearchIndexEntry> searchIndex
    ) {
        private CachedCatalogView {
            visibleItems = visibleItems == null ? List.of() : List.copyOf(visibleItems);
            genres = genres == null ? List.of() : List.copyOf(genres);
            searchIndex = searchIndex == null ? List.of() : List.copyOf(searchIndex);
        }
    }

    private record GenreCounter(String slug, String name, int total) {}

    public record ShortDramaGenre(String slug, String name, int total) {}

    public record GenreCarouselRow(String slug, String name, int total, List<MovieSummary> items) {}

    public record RankEntry(
            int rank,
            String id,
            String slug,
            String provider,
            String title,
            String posterUrl,
            String thumbUrl,
            String quality,
            String lang,
            String duration,
            long views,
            String categoryLabel
    ) {}

    public record ShortDramaHubPayload(
            boolean enabled,
            int totalCount,
            List<HeroSlideItem> heroSlides,
            HeroStudioConfig heroStudio,
            List<MovieDetail> heroDetails,
            List<MovieSummary> latestUpdated,
            List<MovieSummary> mostViewed,
            List<GenreCarouselRow> featuredGenres,
            List<RankEntry> rankMostViewed,
            List<RankEntry> rankNewest,
            List<RankEntry> rankAiHot,
            List<ShortDramaGenre> genres
    ) {}

    /** Mot dong trong danh sach quan tri: phim kem trang thai an. */
    public record ShortAdminItem(MovieSummary movie, boolean hidden) {}

    /** Mot nguon trong bang quan tri (nguon dung san MeoPhim XAPI + nguon tu them). */
    public record ShortSourceView(
            String id, String name, String baseUrl, String cdnImage,
            boolean enabled, boolean builtIn,
            int itemCount, int hiddenCount,
            boolean crawling, long lastCrawledAtMs, String lastError
    ) {}

    /** Trang thai cao gan nhat cua mot nguon (chi giu trong bo nho). */
    record SourceStatus(boolean crawling, long lastCrawledAtMs, String lastError) {
        static final SourceStatus IDLE = new SourceStatus(false, 0L, null);

        SourceStatus markCrawling() {
            return new SourceStatus(true, lastCrawledAtMs, lastError);
        }

        SourceStatus markDone(long atMs, String error) {
            return new SourceStatus(false, atMs, error);
        }
    }

    public record ShortScheduleUpdateInput(
            Boolean autoSyncEnabled,
            String scheduleMode,
            String scheduleHours,
            Integer intervalMinutes
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ShortCrawlSchedule(
            boolean autoSyncEnabled,
            String scheduleMode,
            String scheduleHours,
            int intervalMinutes,
            String lastSlotKey
    ) {
        public ShortCrawlSchedule {
            scheduleMode = normalizeScheduleModeOrDefault(scheduleMode);
            scheduleHours = normalizeScheduleHoursOrDefault(scheduleHours);
            intervalMinutes = clampScheduleInterval(intervalMinutes <= 0 ? 720 : intervalMinutes);
            lastSlotKey = lastSlotKey == null ? "" : lastSlotKey.trim();
        }

        public static ShortCrawlSchedule defaults() {
            return new ShortCrawlSchedule(true, "fixed_hours", "0,6", 720, "");
        }

        @JsonCreator
        public static ShortCrawlSchedule fromJson(
                @JsonProperty("autoSyncEnabled") Boolean autoSyncEnabled,
                @JsonProperty("scheduleMode") String scheduleMode,
                @JsonProperty("scheduleHours") String scheduleHours,
                @JsonProperty("intervalMinutes") Integer intervalMinutes,
                @JsonProperty("lastSlotKey") String lastSlotKey
        ) {
            return new ShortCrawlSchedule(
                    autoSyncEnabled == null || autoSyncEnabled,
                    scheduleMode,
                    scheduleHours,
                    intervalMinutes != null ? intervalMinutes : 720,
                    lastSlotKey
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AccessRule(String mode, int freeEpisodes) {
        public AccessRule {
            mode = normalizeAccessMode(mode, ACCESS_FREE_FIRST_N);
            freeEpisodes = Math.max(0, freeEpisodes);
        }

        public static AccessRule freeFirst(int count) {
            return new AccessRule(ACCESS_FREE_FIRST_N, Math.max(0, count));
        }

        public static AccessRule unlockAll() {
            return new AccessRule(ACCESS_UNLOCK_ALL, 0);
        }

        public static AccessRule lockAll() {
            return new AccessRule(ACCESS_LOCK_ALL, 0);
        }

        @JsonCreator
        public static AccessRule fromJson(
                @JsonProperty("mode") String mode,
                @JsonProperty("freeEpisodes") Integer freeEpisodes
        ) {
            return new AccessRule(mode, freeEpisodes != null ? freeEpisodes : 0);
        }

        int unlockedCount(int totalEpisodes) {
            return switch (mode) {
                case ACCESS_UNLOCK_ALL -> Math.max(0, totalEpisodes);
                case ACCESS_LOCK_ALL -> 0;
                default -> Math.max(0, freeEpisodes);
            };
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AccessRulePair(AccessRule normal, AccessRule vip) {
        public AccessRulePair {
            normal = normal == null ? AccessRule.freeFirst(1) : normal;
            vip = vip == null ? AccessRule.unlockAll() : vip;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ShortDramaAccessPolicy(
            String normalMode,
            int normalFreeEpisodes,
            String vipMode,
            int vipFreeEpisodes,
            Map<String, AccessRulePair> seriesOverrides
    ) {
        public ShortDramaAccessPolicy {
            normalMode = normalizeAccessMode(normalMode, ACCESS_FREE_FIRST_N);
            normalFreeEpisodes = Math.max(0, normalFreeEpisodes);
            vipMode = normalizeAccessMode(vipMode, ACCESS_UNLOCK_ALL);
            vipFreeEpisodes = Math.max(0, vipFreeEpisodes);
            seriesOverrides = normalizeAccessOverrides(seriesOverrides);
        }

        public static ShortDramaAccessPolicy defaults() {
            return new ShortDramaAccessPolicy(ACCESS_FREE_FIRST_N, 1, ACCESS_UNLOCK_ALL, 0, Map.of());
        }

        @JsonCreator
        public static ShortDramaAccessPolicy fromJson(
                @JsonProperty("normalMode") String normalMode,
                @JsonProperty("normalFreeEpisodes") Integer normalFreeEpisodes,
                @JsonProperty("vipMode") String vipMode,
                @JsonProperty("vipFreeEpisodes") Integer vipFreeEpisodes,
                @JsonProperty("seriesOverrides") Map<String, AccessRulePair> seriesOverrides
        ) {
            return new ShortDramaAccessPolicy(
                    normalMode == null ? ACCESS_FREE_FIRST_N : normalMode,
                    normalFreeEpisodes == null ? 1 : normalFreeEpisodes,
                    vipMode == null ? ACCESS_UNLOCK_ALL : vipMode,
                    vipFreeEpisodes == null ? 0 : vipFreeEpisodes,
                    seriesOverrides
            );
        }

        public AccessRule resolveRule(String provider, String slug, boolean vipActive) {
            AccessRulePair override = findOverride(provider, slug);
            if (override != null) {
                return vipActive ? override.vip() : override.normal();
            }
            return vipActive
                    ? new AccessRule(vipMode, vipFreeEpisodes)
                    : new AccessRule(normalMode, normalFreeEpisodes);
        }

        public AccessRulePair findOverride(String provider, String slug) {
            if (seriesOverrides.isEmpty() || !hasText(slug)) {
                return null;
            }
            return seriesOverrides.get(policySeriesKey(provider, slug));
        }

        public ShortDramaAccessPolicy withSeriesOverride(String provider, String slug, AccessRulePair pair) {
            String key = policySeriesKey(provider, slug);
            Map<String, AccessRulePair> next = new LinkedHashMap<>(seriesOverrides);
            if (pair == null) {
                next.remove(key);
            } else {
                next.put(key, pair);
            }
            return new ShortDramaAccessPolicy(
                    normalMode, normalFreeEpisodes, vipMode, vipFreeEpisodes, next);
        }
    }

    public record AccessPolicyUpdateInput(
            String normalMode,
            Integer normalFreeEpisodes,
            String vipMode,
            Integer vipFreeEpisodes,
            Map<String, AccessRulePair> seriesOverrides
    ) {}

    public record SeriesAccessPolicyUpdateInput(
            Boolean inherit,
            AccessRule normal,
            AccessRule vip
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ShortDramaSnapshot(
            long lastUpdatedAt,
            String removedCursor,
            long syncedAtMs,
            List<MovieSummary> items,
            List<String> hidden,
            ShortCrawlSchedule schedule,
            ShortDramaAccessPolicy accessPolicy
    ) {
        public ShortDramaSnapshot {
            items = items == null ? List.of() : items;
            hidden = hidden == null ? List.of() : hidden;
            schedule = schedule == null ? ShortCrawlSchedule.defaults() : schedule;
            accessPolicy = accessPolicy == null ? ShortDramaAccessPolicy.defaults() : accessPolicy;
        }

        public ShortDramaSnapshot(
                long lastUpdatedAt,
                String removedCursor,
                long syncedAtMs,
                List<MovieSummary> items,
                List<String> hidden
        ) {
            this(lastUpdatedAt, removedCursor, syncedAtMs, items, hidden,
                    ShortCrawlSchedule.defaults(), ShortDramaAccessPolicy.defaults());
        }

        public ShortDramaSnapshot(
                long lastUpdatedAt,
                String removedCursor,
                long syncedAtMs,
                List<MovieSummary> items,
                List<String> hidden,
                ShortCrawlSchedule schedule
        ) {
            this(lastUpdatedAt, removedCursor, syncedAtMs, items, hidden,
                    schedule, ShortDramaAccessPolicy.defaults());
        }

        static ShortDramaSnapshot empty() {
            return new ShortDramaSnapshot(0L, null, 0L, List.of(), List.of(),
                    ShortCrawlSchedule.defaults(), ShortDramaAccessPolicy.defaults());
        }

        ShortDramaSnapshot withHidden(List<String> nextHidden) {
            return new ShortDramaSnapshot(lastUpdatedAt, removedCursor, syncedAtMs, items, nextHidden, schedule, accessPolicy);
        }

        ShortDramaSnapshot withItems(List<MovieSummary> nextItems) {
            return new ShortDramaSnapshot(lastUpdatedAt, removedCursor, syncedAtMs, nextItems, hidden, schedule, accessPolicy);
        }

        ShortDramaSnapshot withSchedule(ShortCrawlSchedule nextSchedule) {
            return new ShortDramaSnapshot(lastUpdatedAt, removedCursor, syncedAtMs, items, hidden, nextSchedule, accessPolicy);
        }

        ShortDramaSnapshot withAccessPolicy(ShortDramaAccessPolicy nextPolicy) {
            return new ShortDramaSnapshot(lastUpdatedAt, removedCursor, syncedAtMs, items, hidden, schedule, nextPolicy);
        }
    }

    static String policySeriesKey(String provider, String slug) {
        String prov = hasText(provider) ? lower(provider) : BUILT_IN_SOURCE;
        return prov + ":" + normSlug(slug);
    }

    private static String normalizeAccessMode(String raw, String fallback) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        if (ACCESS_UNLOCK_ALL.equals(upper) || ACCESS_FREE_FIRST_N.equals(upper) || ACCESS_LOCK_ALL.equals(upper)) {
            return upper;
        }
        return fallback;
    }

    private static String validateAccessMode(String raw) {
        String upper = raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
        if (!ACCESS_UNLOCK_ALL.equals(upper) && !ACCESS_FREE_FIRST_N.equals(upper) && !ACCESS_LOCK_ALL.equals(upper)) {
            throw new IllegalArgumentException(
                    "Chế độ mở khoá chỉ hỗ trợ 'UNLOCK_ALL', 'FREE_FIRST_N' hoặc 'LOCK_ALL'.");
        }
        return upper;
    }

    private static Map<String, AccessRulePair> normalizeAccessOverrides(Map<String, AccessRulePair> raw) {
        if (raw == null || raw.isEmpty()) {
            return Map.of();
        }
        Map<String, AccessRulePair> clean = new LinkedHashMap<>();
        raw.forEach((k, v) -> {
            if (k != null && !k.isBlank() && v != null) {
                clean.put(lower(k), v);
            }
        });
        return clean.isEmpty() ? Map.of() : Collections.unmodifiableMap(clean);
    }

    private static int clampScheduleInterval(int minutes) {
        return Math.max(60, Math.min(1440, minutes));
    }

    private static String validateScheduleMode(String raw) {
        String mode = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if (!"fixed_hours".equals(mode) && !"interval".equals(mode)) {
            throw new IllegalArgumentException("Chế độ lịch quét chỉ hỗ trợ 'fixed_hours' hoặc 'interval'.");
        }
        return mode;
    }

    private static String normalizeScheduleModeOrDefault(String raw) {
        if (raw == null) return "fixed_hours";
        String mode = raw.trim().toLowerCase(Locale.ROOT);
        return ("fixed_hours".equals(mode) || "interval".equals(mode)) ? mode : "fixed_hours";
    }

    private static String validateAndNormalizeScheduleHours(String raw) {
        if (raw == null || raw.isBlank()) {
            return "0,6";
        }
        TreeSet<Integer> hours = new TreeSet<>();
        for (String token : raw.split(",")) {
            String trimmed = token.trim();
            if (trimmed.isEmpty()) continue;
            try {
                int h = Integer.parseInt(trimmed);
                if (h < 0 || h > 23) {
                    throw new IllegalArgumentException("Giờ quét tự động phải từ 0 đến 23 (ví dụ: 0,6,12).");
                }
                hours.add(h);
            } catch (NumberFormatException ex) {
                throw new IllegalArgumentException("Giờ quét tự động phải là danh sách số nguyên 0..23 cách nhau bởi dấu phẩy.");
            }
        }
        if (hours.isEmpty()) {
            return "0,6";
        }
        return hours.stream().map(String::valueOf).collect(Collectors.joining(","));
    }

    private static String normalizeScheduleHoursOrDefault(String raw) {
        Set<Integer> hours = parseScheduleHours(raw);
        return hours.stream().sorted().map(String::valueOf).collect(Collectors.joining(","));
    }

    private static Set<Integer> parseScheduleHours(String raw) {
        Set<Integer> hours = new TreeSet<>();
        if (raw != null && !raw.isBlank()) {
            for (String token : raw.split(",")) {
                String trimmed = token.trim();
                if (trimmed.isEmpty()) continue;
                try {
                    int h = Integer.parseInt(trimmed);
                    if (h >= 0 && h <= 23) {
                        hours.add(h);
                    }
                } catch (NumberFormatException ignored) {}
            }
        }
        if (hours.isEmpty()) {
            hours.add(0);
            hours.add(6);
        }
        return hours;
    }
}
