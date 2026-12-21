package com.rapphim.warehouse.service.admin;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.AdItem;
import com.rapphim.warehouse.service.MovieViewService;
import com.rapphim.warehouse.service.MovieViewService.TrackedMovie;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.AdPerformanceSummary;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.AnalyticsOverview;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.CatalogAnalyticsSummary;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.CcuSnapshot;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.DailyMetricPoint;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.PersistedAnalyticsState;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.ReferrerStat;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.SystemSnapshot;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.TopAdMetric;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.TopMovieMetric;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.UsersAnalyticsSummary;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomLiveStats;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UsersSummaryStats;
import com.rapphim.warehouse.service.admin.GoogleAnalyticsRealtimeService.Ga4RealtimeSnapshot;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.lang.management.ManagementFactory;
import java.lang.management.MemoryUsage;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.MAX_DAILY_DAYS;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.MAX_REFERRERS;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.MAX_TOP_ITEMS;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.VALID_DEVICES;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.escapeCsvCell;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.normalizeDevice;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.normalizePeriod;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.normalizeReferrer;
import static com.rapphim.warehouse.service.admin.AdminAnalyticsModels.periodDays;

/**
 * Thu thap telemetry luot truy cap (thiet bi, nguon gioi thieu) khong chan hot path,
 * tong hop thong ke CCU, JVM, Phim, Nguoi dung, Quang cao va xuat bao cao CSV an toan.
 */
@Service
public class AdminAnalyticsService {

    private static final Logger log = LoggerFactory.getLogger(AdminAnalyticsService.class);
    private static final long PERSIST_DEBOUNCE_MS = TimeUnit.SECONDS.toMillis(5);

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final Supplier<AdminRoomsService> roomsSup;
    private final Supplier<AdminUsersService> usersSup;
    private final Supplier<AdminStateService> adminStateSup;
    private final Supplier<MovieViewService> movieViewSup;
    private final Supplier<CmsMoviesService> cmsMoviesSup;
    private final Supplier<StreamingInfraService> streamingInfraSup;
    private final Supplier<GoogleAnalyticsRealtimeService> gaRealtimeSup;

    private final ConcurrentHashMap<String, AtomicLong> dailyVisits = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicLong> referrers = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, AtomicLong> deviceCounts = new ConcurrentHashMap<>();
    private final Cache<String, Boolean> visitDedupCache = Caffeine.newBuilder()
            .maximumSize(20_000)
            .expireAfterWrite(30, TimeUnit.MINUTES)
            .build();
    private final Cache<String, String> activeWebSessions = Caffeine.newBuilder()
            .maximumSize(20_000)
            .expireAfterWrite(90, TimeUnit.SECONDS)
            .build();
    private final AtomicBoolean dirty = new AtomicBoolean(false);
    private final AtomicBoolean asyncPersistQueued = new AtomicBoolean(false);
    private final AtomicLong lastPersistMs = new AtomicLong(0L);
    private final ScheduledExecutorService persistExecutor;

    public AdminAnalyticsService(AdminProperties adminProperties, ObjectMapper mapper) {
        this(adminProperties, mapper,
                () -> null, () -> null, () -> null, () -> null, () -> null, () -> null, () -> null, false);
    }

    public AdminAnalyticsService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 AdminRoomsService roomsService,
                                 AdminUsersService usersService,
                                 AdminStateService adminStateService,
                                 MovieViewService movieViewService,
                                 CmsMoviesService cmsMoviesService,
                                 StreamingInfraService streamingInfraService) {
        this(adminProperties, mapper,
                () -> roomsService, () -> usersService, () -> adminStateService,
                () -> movieViewService, () -> cmsMoviesService, () -> streamingInfraService, () -> null, false);
    }

    public AdminAnalyticsService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 ObjectProvider<AdminRoomsService> roomsProvider,
                                 ObjectProvider<AdminUsersService> usersProvider,
                                 ObjectProvider<AdminStateService> adminStateProvider,
                                 ObjectProvider<MovieViewService> movieViewProvider,
                                 ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                                 ObjectProvider<StreamingInfraService> streamingInfraProvider) {
        this(adminProperties, mapper,
                () -> safeGet(roomsProvider), () -> safeGet(usersProvider), () -> safeGet(adminStateProvider),
                () -> safeGet(movieViewProvider), () -> safeGet(cmsMoviesProvider), () -> safeGet(streamingInfraProvider),
                () -> null, true);
    }

    @Autowired
    public AdminAnalyticsService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 ObjectProvider<AdminRoomsService> roomsProvider,
                                 ObjectProvider<AdminUsersService> usersProvider,
                                 ObjectProvider<AdminStateService> adminStateProvider,
                                 ObjectProvider<MovieViewService> movieViewProvider,
                                 ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                                 ObjectProvider<StreamingInfraService> streamingInfraProvider,
                                 ObjectProvider<GoogleAnalyticsRealtimeService> gaRealtimeProvider) {
        this(adminProperties, mapper,
                () -> safeGet(roomsProvider), () -> safeGet(usersProvider), () -> safeGet(adminStateProvider),
                () -> safeGet(movieViewProvider), () -> safeGet(cmsMoviesProvider), () -> safeGet(streamingInfraProvider),
                () -> safeGet(gaRealtimeProvider), true);
    }

    private AdminAnalyticsService(AdminProperties adminProperties,
                                  ObjectMapper mapper,
                                  Supplier<AdminRoomsService> roomsSup,
                                  Supplier<AdminUsersService> usersSup,
                                  Supplier<AdminStateService> adminStateSup,
                                  Supplier<MovieViewService> movieViewSup,
                                  Supplier<CmsMoviesService> cmsMoviesSup,
                                  Supplier<StreamingInfraService> streamingInfraSup,
                                  Supplier<GoogleAnalyticsRealtimeService> gaRealtimeSup,
                                  boolean startScheduler) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.roomsSup = roomsSup;
        this.usersSup = usersSup;
        this.adminStateSup = adminStateSup;
        this.movieViewSup = movieViewSup;
        this.cmsMoviesSup = cmsMoviesSup;
        this.streamingInfraSup = streamingInfraSup;
        this.gaRealtimeSup = gaRealtimeSup;
        this.persistExecutor = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "rapphim-analytics-persist");
            t.setDaemon(true);
            return t;
        });
        applyStateToMaps(loadOrDefault());
        if (startScheduler) {
            persistExecutor.scheduleWithFixedDelay(this::flushQuietlyIfDirty, 15, 15, TimeUnit.SECONDS);
        }
    }

    /**
     * Ghi nhan heartbeat /pulse tu trinh duyet: bo qua bot va trang quan tri,
     * lam moi phien Web CCU 90s va chong trung lap luot truy cap trong cua so 30 phut.
     */
    public void recordPulseVisit(String clientIp, String ua, String referrer, String path) {
        if (isIgnoredPath(path) || isBotUserAgent(ua)) {
            return;
        }
        String safeIp = (clientIp == null || clientIp.isBlank()) ? "local" : clientIp.trim();
        String safeUa = ua == null ? "" : ua.trim();
        String sessionKey = safeIp + "::" + shortHash(safeUa);
        String cleanPath = (path == null || path.isBlank()) ? "/" : path.trim();

        activeWebSessions.put(sessionKey, normalizeDevice(safeUa) + "|" + cleanPath);
        if (visitDedupCache.asMap().putIfAbsent(sessionKey, Boolean.TRUE) == null) {
            recordVisit(safeUa, referrer);
        }
    }

    /**
     * Xoa sach toan bo so lieu thong ke truy cap va luot xem phim ve 0.
     */
    public synchronized void resetAllAnalytics() {
        dailyVisits.clear();
        referrers.clear();
        deviceCounts.clear();
        VALID_DEVICES.forEach(dev -> deviceCounts.put(dev, new AtomicLong(0L)));
        visitDedupCache.invalidateAll();
        visitDedupCache.cleanUp();
        activeWebSessions.invalidateAll();
        activeWebSessions.cleanUp();
        dirty.set(false);
        flush();

        MovieViewService viewSvc = movieViewSup.get();
        if (viewSvc != null) {
            viewSvc.resetAllViews();
        }
    }

    /**
     * Ghi nhan mot luot truy cap vao bo dem RAM va len lich ghi dia theo chu ky debounce.
     */
    public void recordVisit(String deviceOrUa, String referrer) {
        String normDevice = normalizeDevice(deviceOrUa);
        String normRef = normalizeReferrer(referrer);
        String todayKey = LocalDate.now(ZoneOffset.UTC).toString();

        dailyVisits.computeIfAbsent(todayKey, k -> new AtomicLong(0L)).incrementAndGet();
        deviceCounts.computeIfAbsent(normDevice, k -> new AtomicLong(0L)).incrementAndGet();
        referrers.computeIfAbsent(normRef, k -> new AtomicLong(0L)).incrementAndGet();

        pruneMapsIfNeeded(normRef);
        dirty.set(true);

        long now = System.currentTimeMillis();
        if (now - lastPersistMs.get() >= PERSIST_DEBOUNCE_MS
                && asyncPersistQueued.compareAndSet(false, true)) {
            persistExecutor.execute(() -> {
                try {
                    flush();
                } catch (RuntimeException ex) {
                    log.warn("[analytics] Loi ghi dinh ky analytics-state.json: {}", ex.getMessage());
                } finally {
                    asyncPersistQueued.set(false);
                }
            });
        }
    }

    public AnalyticsOverview getOverview(String period) {
        flushQuietlyIfDirty();
        String normPeriod = normalizePeriod(period);
        int days = periodDays(normPeriod);
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        LocalDate startDate = today.minusDays(days - 1L);

        UsersSummaryStats userStats = loadUserStats();
        RoomLiveStats roomStats = loadRoomStats();
        activeWebSessions.cleanUp();
        int activeWebCount = (int) activeWebSessions.estimatedSize();
        int webCcu = Math.max(activeWebCount, userStats.onlineRecentCount());
        CcuSnapshot ccu = new CcuSnapshot(
                roomStats.liveRooms(),
                roomStats.roomViewers(),
                webCcu,
                webCcu + roomStats.roomViewers()
        );
        SystemSnapshot system = readSystemSnapshot();
        UsersAnalyticsSummary users = new UsersAnalyticsSummary(
                userStats.totalUsers(),
                userStats.verifiedCount(),
                userStats.activeVipCount(),
                userStats.onlineRecentCount(),
                userStats.unreadSupportCount(),
                userStats.bannedCount()
        );
        CatalogAnalyticsSummary catalog = readCatalogSummary();

        List<TrackedMovie> trackedMovies = loadTrackedMovies();
        Map<String, Long> viewsByDay = aggregateDailyMovieViews(trackedMovies, startDate, today);

        List<DailyMetricPoint> series = new ArrayList<>(days);
        long totalVisits = 0L;
        long totalMovieViews = 0L;
        for (int i = 0; i < days; i++) {
            String dayKey = startDate.plusDays(i).toString();
            AtomicLong visitCounter = dailyVisits.get(dayKey);
            long visits = visitCounter != null ? visitCounter.get() : 0L;
            long movieViews = viewsByDay.getOrDefault(dayKey, 0L);
            totalVisits += visits;
            totalMovieViews += movieViews;
            series.add(new DailyMetricPoint(dayKey, visits, movieViews));
        }

        long allTimeMovieViews = trackedMovies.stream().mapToLong(TrackedMovie::totalViews).sum();
        List<TopMovieMetric> topMovies = computeTopMovies(trackedMovies, startDate, today);
        AdPerformanceSummary ads = computeAdsSummary();
        GoogleAnalyticsRealtimeService ga4Svc = gaRealtimeSup != null ? gaRealtimeSup.get() : null;
        Ga4RealtimeSnapshot ga4Realtime = ga4Svc != null ? ga4Svc.fetchRealtimeSnapshot() : null;

        return new AnalyticsOverview(
                normPeriod,
                Instant.now().toString(),
                ccu,
                system,
                users,
                catalog,
                totalVisits,
                totalMovieViews,
                allTimeMovieViews,
                snapshotDeviceCounts(),
                snapshotReferrers(),
                List.copyOf(series),
                topMovies,
                ads,
                ga4Realtime
        );
    }

    public String exportCsv(String period) {
        AnalyticsOverview overview = getOverview(period);
        StringBuilder sb = new StringBuilder();
        sb.append('\uFEFF');

        sb.append("Section,Metric,Value\n");
        appendCsvRow(sb, "KPI", "Period", overview.period());
        appendCsvRow(sb, "KPI", "GeneratedAt", overview.generatedAt());
        appendCsvRow(sb, "KPI", "EstimatedCCU", String.valueOf(overview.ccu().estimatedCcu()));
        appendCsvRow(sb, "KPI", "LiveRooms", String.valueOf(overview.ccu().liveRooms()));
        appendCsvRow(sb, "KPI", "RoomViewers", String.valueOf(overview.ccu().roomViewers()));
        appendCsvRow(sb, "KPI", "TotalUsers", String.valueOf(overview.users().totalUsers()));
        appendCsvRow(sb, "KPI", "ActiveVIP", String.valueOf(overview.users().activeVipCount()));
        appendCsvRow(sb, "KPI", "TotalVisits", String.valueOf(overview.totalVisits()));
        appendCsvRow(sb, "KPI", "TotalMovieViews", String.valueOf(overview.totalMovieViews()));
        appendCsvRow(sb, "KPI", "AdImpressions", String.valueOf(overview.ads().totalImpressions()));
        appendCsvRow(sb, "KPI", "AdClicks", String.valueOf(overview.ads().totalClicks()));
        appendCsvRow(sb, "KPI", "AdCTRPercent", String.valueOf(overview.ads().ctrPercent()));

        sb.append("\nDailySeries,Date,Visits,MovieViews\n");
        for (DailyMetricPoint pt : overview.dailySeries()) {
            appendCsvRow(sb, "Daily", pt.date(), String.valueOf(pt.visits()), String.valueOf(pt.movieViews()));
        }

        sb.append("\nTopMovies,Provider,Slug,Name,PeriodViews,TotalViews\n");
        for (TopMovieMetric m : overview.topMovies()) {
            appendCsvRow(sb, "Movie", m.provider(), m.slug(), m.name(),
                    String.valueOf(m.periodViews()), String.valueOf(m.totalViews()));
        }

        sb.append("\nTopAds,Id,Title,Placement,Impressions,Clicks,CTRPercent\n");
        for (TopAdMetric ad : overview.ads().topAds()) {
            appendCsvRow(sb, "Ad", ad.id(), ad.title(), ad.placement(),
                    String.valueOf(ad.impressions()), String.valueOf(ad.clicks()),
                    String.valueOf(ad.ctrPercent()));
        }
        return sb.toString();
    }

    public synchronized void flush() {
        PersistedAnalyticsState snapshot = buildPersistedSnapshot();
        try {
            writeToDisk(snapshot);
            dirty.set(false);
            lastPersistMs.set(System.currentTimeMillis());
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu thống kê xuống ổ đĩa.", ex);
        }
    }

    public synchronized void reloadFromDisk() {
        dailyVisits.clear();
        referrers.clear();
        deviceCounts.clear();
        applyStateToMaps(loadOrDefault());
        dirty.set(false);
    }

    @PreDestroy
    void shutdown() {
        flushQuietlyIfDirty();
        persistExecutor.shutdownNow();
    }

    // ------------------------------------------------------------------ Tinh toan tong hop

    private UsersSummaryStats loadUserStats() {
        AdminUsersService svc = usersSup.get();
        if (svc != null) {
            return svc.summaryStats();
        }
        return new UsersSummaryStats(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    }

    private RoomLiveStats loadRoomStats() {
        AdminRoomsService svc = roomsSup.get();
        return svc != null ? svc.liveStats() : new RoomLiveStats(0, 0);
    }

    private CatalogAnalyticsSummary readCatalogSummary() {
        CmsMoviesService cms = cmsMoviesSup.get();
        AdminStateService stateSvc = adminStateSup.get();
        StreamingInfraService infra = streamingInfraSup.get();

        int cmsCount = cms != null ? cms.allRawMovies().size() : 0;
        int overridesCount = stateSvc != null ? stateSvc.movieOverrides().size() : 0;
        int brokenCount = infra != null ? infra.listBrokenLinks("broken").size() : 0;
        List<ServerNodeConfig> nodes = infra != null ? infra.listServerNodes() : List.of();
        int enabledNodes = (int) nodes.stream().filter(ServerNodeConfig::enabled).count();
        return new CatalogAnalyticsSummary(cmsCount, overridesCount, brokenCount, enabledNodes, nodes.size());
    }

    private static SystemSnapshot readSystemSnapshot() {
        MemoryUsage heap = ManagementFactory.getMemoryMXBean().getHeapMemoryUsage();
        long used = Math.max(0L, heap.getUsed());
        long max = heap.getMax() > 0 ? heap.getMax() : Math.max(used, heap.getCommitted());
        double pct = max > 0 ? Math.round((used * 10_000.0) / max) / 100.0 : 0.0;
        int threads = ManagementFactory.getThreadMXBean().getThreadCount();
        long uptimeSec = ManagementFactory.getRuntimeMXBean().getUptime() / 1000L;
        int cores = Runtime.getRuntime().availableProcessors();
        return new SystemSnapshot(
                used / (1024L * 1024L),
                max / (1024L * 1024L),
                used,
                max,
                pct,
                threads,
                uptimeSec,
                cores
        );
    }

    private List<TrackedMovie> loadTrackedMovies() {
        MovieViewService viewSvc = movieViewSup.get();
        return viewSvc != null ? viewSvc.snapshotTrackedMovies() : List.of();
    }

    private static Map<String, Long> aggregateDailyMovieViews(List<TrackedMovie> movies,
                                                              LocalDate start,
                                                              LocalDate end) {
        Map<String, Long> totals = new LinkedHashMap<>();
        for (TrackedMovie m : movies) {
            if (m.dailyCounts() == null) continue;
            for (Map.Entry<String, Long> entry : m.dailyCounts().entrySet()) {
                if (entry.getKey() == null || entry.getValue() == null || entry.getValue() <= 0) continue;
                try {
                    LocalDate d = LocalDate.parse(entry.getKey());
                    if (!d.isBefore(start) && !d.isAfter(end)) {
                        totals.merge(d.toString(), entry.getValue(), Long::sum);
                    }
                } catch (RuntimeException ignored) {}
            }
        }
        return totals;
    }

    private static List<TopMovieMetric> computeTopMovies(List<TrackedMovie> movies, LocalDate start, LocalDate end) {
        List<TopMovieMetric> list = new ArrayList<>(movies.size());
        for (TrackedMovie m : movies) {
            long periodViews = 0L;
            if (m.dailyCounts() != null) {
                for (Map.Entry<String, Long> entry : m.dailyCounts().entrySet()) {
                    if (entry.getKey() == null || entry.getValue() == null || entry.getValue() <= 0) continue;
                    try {
                        LocalDate d = LocalDate.parse(entry.getKey());
                        if (!d.isBefore(start) && !d.isAfter(end)) {
                            periodViews += entry.getValue();
                        }
                    } catch (RuntimeException ignored) {}
                }
            }
            String title = (m.movie() != null && m.movie().name() != null && !m.movie().name().isBlank())
                    ? m.movie().name() : m.slug();
            list.add(new TopMovieMetric(m.provider(), m.slug(), title, periodViews, m.totalViews()));
        }
        list.sort(Comparator.comparingLong(TopMovieMetric::periodViews).reversed()
                .thenComparing(Comparator.comparingLong(TopMovieMetric::totalViews).reversed())
                .thenComparing(TopMovieMetric::slug));
        return list.size() > MAX_TOP_ITEMS ? List.copyOf(list.subList(0, MAX_TOP_ITEMS)) : List.copyOf(list);
    }

    private AdPerformanceSummary computeAdsSummary() {
        AdminStateService stateSvc = adminStateSup.get();
        if (stateSvc == null) {
            return new AdPerformanceSummary(0, 0, 0L, 0L, 0.0, List.of());
        }
        List<AdItem> items = stateSvc.adminAdsBundle().items();
        long impressions = 0L;
        long clicks = 0L;
        int activeCount = 0;
        List<TopAdMetric> metrics = new ArrayList<>(items.size());
        for (AdItem ad : items) {
            if (ad.isActive()) activeCount++;
            long imp = Math.max(0L, ad.impressions());
            long clk = Math.max(0L, ad.clicks());
            impressions += imp;
            clicks += clk;
            double ctr = imp > 0 ? Math.round((clk * 10_000.0) / imp) / 100.0 : 0.0;
            metrics.add(new TopAdMetric(ad.id(), ad.title(), ad.placement(), imp, clk, ctr, ad.isActive()));
        }
        metrics.sort(Comparator.comparingLong(TopAdMetric::impressions).reversed()
                .thenComparing(Comparator.comparingLong(TopAdMetric::clicks).reversed()));
        List<TopAdMetric> topAds = metrics.size() > MAX_TOP_ITEMS
                ? List.copyOf(metrics.subList(0, MAX_TOP_ITEMS)) : List.copyOf(metrics);
        double totalCtr = impressions > 0 ? Math.round((clicks * 10_000.0) / impressions) / 100.0 : 0.0;
        return new AdPerformanceSummary(items.size(), activeCount, impressions, clicks, totalCtr, topAds);
    }

    private Map<String, Long> snapshotDeviceCounts() {
        Map<String, Long> out = new LinkedHashMap<>();
        for (String key : VALID_DEVICES) {
            AtomicLong c = deviceCounts.get(key);
            out.put(key, c != null ? c.get() : 0L);
        }
        return Collections.unmodifiableMap(out);
    }

    private List<ReferrerStat> snapshotReferrers() {
        return referrers.entrySet().stream()
                .map(e -> new ReferrerStat(e.getKey(), e.getValue().get()))
                .filter(r -> r.count() > 0)
                .sorted(Comparator.comparingLong(ReferrerStat::count).reversed()
                        .thenComparing(ReferrerStat::domain))
                .limit(MAX_REFERRERS)
                .toList();
    }

    // ------------------------------------------------------------------ Luu tru nguyen tu & cat gioi han

    private void pruneMapsIfNeeded(String protectedReferrer) {
        if (dailyVisits.size() > MAX_DAILY_DAYS) {
            LocalDate cutoff = LocalDate.now(ZoneOffset.UTC).minusDays(MAX_DAILY_DAYS - 1L);
            dailyVisits.keySet().removeIf(k -> {
                try {
                    return LocalDate.parse(k).isBefore(cutoff);
                } catch (RuntimeException ex) {
                    return true;
                }
            });
        }
        if (referrers.size() > MAX_REFERRERS) {
            referrers.entrySet().stream()
                    .filter(e -> !e.getKey().equals(protectedReferrer))
                    .sorted(Comparator.comparingLong(e -> e.getValue().get()))
                    .limit(referrers.size() - MAX_REFERRERS)
                    .map(Map.Entry::getKey)
                    .toList()
                    .forEach(referrers::remove);
        }
    }

    private void flushQuietlyIfDirty() {
        if (dirty.get()) {
            try {
                flush();
            } catch (RuntimeException ex) {
                log.warn("[analytics] Ghi analytics-state.json that bai: {}", ex.getMessage());
            }
        }
    }

    private void applyStateToMaps(PersistedAnalyticsState loaded) {
        loaded.dailyVisits().forEach((k, v) -> dailyVisits.put(k, new AtomicLong(v)));
        loaded.referrers().forEach((k, v) -> referrers.put(k, new AtomicLong(v)));
        VALID_DEVICES.forEach(dev -> deviceCounts.put(dev, new AtomicLong(loaded.deviceCounts().getOrDefault(dev, 0L))));
    }

    private PersistedAnalyticsState buildPersistedSnapshot() {
        Map<String, Long> daily = new LinkedHashMap<>();
        dailyVisits.forEach((k, v) -> daily.put(k, v.get()));
        Map<String, Long> refs = new LinkedHashMap<>();
        referrers.forEach((k, v) -> refs.put(k, v.get()));
        return new PersistedAnalyticsState(daily, refs, snapshotDeviceCounts(), Instant.now().toString()).normalized();
    }

    private Path stateFile() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return (parent != null ? parent : Path.of("data").toAbsolutePath()).resolve("analytics-state.json");
    }

    private PersistedAnalyticsState loadOrDefault() {
        Path path = stateFile();
        if (!Files.exists(path)) {
            return PersistedAnalyticsState.defaults();
        }
        try {
            PersistedAnalyticsState loaded = mapper.readValue(path.toFile(), PersistedAnalyticsState.class);
            return loaded == null ? PersistedAnalyticsState.defaults() : loaded.normalized();
        } catch (RuntimeException ex) {
            log.warn("[analytics] Tep {} hong ({}), dung trang thai rong.", path, ex.getMessage());
            return PersistedAnalyticsState.defaults();
        }
    }

    private void writeToDisk(PersistedAnalyticsState target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) Files.createDirectories(dir);
        Path temp = Files.createTempFile(dir, "analytics-state", ".tmp");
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

    private static void appendCsvRow(StringBuilder sb, String... cells) {
        for (int i = 0; i < cells.length; i++) {
            if (i > 0) sb.append(',');
            sb.append(escapeCsvCell(cells[i]));
        }
        sb.append('\n');
    }

    private static boolean isIgnoredPath(String path) {
        if (path == null || path.isBlank()) {
            return false;
        }
        String lower = path.trim().toLowerCase(Locale.ROOT);
        return lower.equals("/mralex") || lower.startsWith("/mralex/")
                || lower.equals("mralex") || lower.startsWith("mralex/")
                || lower.equals("/admin") || lower.startsWith("/admin/")
                || lower.equals("admin") || lower.startsWith("admin/")
                || lower.startsWith("/api/v1/admin");
    }

    private static boolean isBotUserAgent(String ua) {
        if (ua == null || ua.isBlank()) {
            return false;
        }
        String lower = ua.trim().toLowerCase(Locale.ROOT);
        return lower.contains("googlebot") || lower.contains("bingbot")
                || lower.contains("yandexbot") || lower.contains("duckduckbot")
                || lower.contains("baiduspider") || lower.contains("ahrefsbot")
                || lower.contains("semrushbot") || lower.contains("bytespider")
                || lower.contains("gptbot") || lower.contains("claudebot")
                || lower.contains("slurp") || lower.contains("crawler")
                || lower.contains("spider") || lower.contains("uptimerobot")
                || lower.contains("curl") || lower.contains("wget")
                || lower.contains("headless") || lower.contains("puppeteer")
                || lower.contains("playwright") || lower.contains("scrapy")
                || lower.contains("python-requests") || lower.contains("python-urllib")
                || lower.contains("go-http-client") || lower.contains("postmanruntime")
                || lower.contains("insomnia") || lower.contains("okhttp")
                || lower.contains("apache-httpclient") || lower.contains("libwww-perl");
    }

    private static String shortHash(String input) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 6);
        } catch (NoSuchAlgorithmException ex) {
            return Integer.toHexString(input.hashCode());
        }
    }

    private static <T> T safeGet(ObjectProvider<T> provider) {
        return provider != null ? provider.getIfAvailable() : null;
    }
}
