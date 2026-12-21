package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.provider.homelab.ZCloudClient;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.CrawlConfig;
import com.rapphim.warehouse.service.CustomSourceService;
import com.rapphim.warehouse.service.MovieService;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.BrokenLinkReport;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.HlsStripRules;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PersistedStreamingInfra;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PlayerInfraConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PlayerInfraPatchInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ScanLinksResult;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeUpdateInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.StreamingOverview;
import com.rapphim.warehouse.service.admin.StreamingInfraScanner.LinkCandidate;
import com.rapphim.warehouse.service.admin.StreamingInfraScanner.ProbeOutcome;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

import static com.rapphim.warehouse.service.admin.StreamingInfraModels.MAX_BROKEN_LINKS;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.MAX_SCAN_LINKS;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.VALID_BROKEN_STATUSES;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.VALID_REGIONS;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.clampInt;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.cleanCode;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.cleanText;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.normalizeChoice;

/**
 * Quan ly can bang tai da may chu, cau hinh player mac dinh, quy tac loc quang cao HLS,
 * quet link hong va bo lap lich dong bo tu dong moi 60s.
 */
@Service
public class StreamingInfraService {

    private static final Logger log = LoggerFactory.getLogger(StreamingInfraService.class);

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final Supplier<AdminStateService> adminStateSup;
    private final Supplier<MovieService> movieServiceSup;
    private final Supplier<ProviderRegistry> registrySup;
    private final Supplier<CustomSourceService> customSourceSup;
    private final Supplier<CmsMoviesService> cmsMoviesSup;
    private final Supplier<ZCloudClient> zcloudSup;
    private volatile StreamingInfraScanner scanner = new StreamingInfraScanner();

    void enableLoopbackProbeForTest() {
        this.scanner = new StreamingInfraScanner(true);
    }

    private final ExecutorService probeExecutor = Executors.newFixedThreadPool(4, r -> {
        Thread t = new Thread(r, "rapphim-node-probe");
        t.setDaemon(true);
        return t;
    });
    private final ScheduledExecutorService autoCrawlScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "rapphim-auto-crawl");
        t.setDaemon(true);
        return t;
    });
    private final ReentrantLock autoCrawlLock = new ReentrantLock();

    private volatile PersistedStreamingInfra infraState;
    private volatile HlsStripRules hlsRulesState;
    private volatile boolean infraLoadFailed;
    private volatile boolean hlsRulesLoadFailed;

    public StreamingInfraService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 AdminStateService adminState,
                                 MovieService movieService,
                                 ProviderRegistry registry,
                                 CmsMoviesService cmsMoviesService) {
        this(adminProperties, mapper, () -> adminState, () -> movieService, () -> registry,
                () -> null, () -> cmsMoviesService, () -> null, false);
    }

    @Autowired
    public StreamingInfraService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 ObjectProvider<AdminStateService> adminStateProvider,
                                 ObjectProvider<MovieService> movieServiceProvider,
                                 ObjectProvider<ProviderRegistry> registryProvider,
                                 ObjectProvider<CustomSourceService> customSourceProvider,
                                 ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                                 ObjectProvider<ZCloudClient> zcloudProvider) {
        this(adminProperties, mapper,
                () -> safeGet(adminStateProvider),
                () -> safeGet(movieServiceProvider),
                () -> safeGet(registryProvider),
                () -> safeGet(customSourceProvider),
                () -> safeGet(cmsMoviesProvider),
                () -> safeGet(zcloudProvider),
                true);
    }

    private StreamingInfraService(AdminProperties adminProperties,
                                  ObjectMapper mapper,
                                  Supplier<AdminStateService> adminStateSup,
                                  Supplier<MovieService> movieServiceSup,
                                  Supplier<ProviderRegistry> registrySup,
                                  Supplier<CustomSourceService> customSourceSup,
                                  Supplier<CmsMoviesService> cmsMoviesSup,
                                  Supplier<ZCloudClient> zcloudSup,
                                  boolean startScheduler) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.adminStateSup = adminStateSup;
        this.movieServiceSup = movieServiceSup;
        this.registrySup = registrySup;
        this.customSourceSup = customSourceSup;
        this.cmsMoviesSup = cmsMoviesSup;
        this.zcloudSup = zcloudSup;
        var loadedInfra = StreamingInfraScanner.loadInfraResult(adminProperties, mapper);
        this.infraState = loadedInfra.value();
        this.infraLoadFailed = loadedInfra.failed();
        var loadedHls = StreamingInfraScanner.loadHlsRulesResult(adminProperties, mapper);
        this.hlsRulesState = loadedHls.value();
        this.hlsRulesLoadFailed = loadedHls.failed();
        if (startScheduler) {
            autoCrawlScheduler.scheduleWithFixedDelay(this::runAutoCrawlTickSafely, 60, 60, TimeUnit.SECONDS);
        }
    }

    // ------------------------------------------------------------------ Overview, Nodes & Player

    public StreamingOverview getOverview() {
        return new StreamingOverview(listServerNodes(), infraState.playerConfig(), infraState.brokenLinks());
    }

    public List<ServerNodeConfig> listServerNodes() {
        return StreamingInfraScanner.mergedNodesSorted(infraState.nodes(), customSourceSup.get());
    }

    /**
     * Neu may chu yeu cau dang bi tat, chuyen sang backupCode dang bat hoac node uu tien cao nhat dang bat.
     */
    public String resolveActiveProvider(String requestedProvider) {
        String clean = cleanCode(requestedProvider);
        if (clean.isEmpty()) {
            clean = "kkphim";
        }
        List<ServerNodeConfig> nodes = listServerNodes();
        Map<String, ServerNodeConfig> byCode = new LinkedHashMap<>();
        for (ServerNodeConfig node : nodes) {
            byCode.put(node.code(), node);
        }
        ServerNodeConfig requestedNode = byCode.get(clean);
        if (requestedNode == null || requestedNode.enabled()) {
            return clean;
        }
        String candidate = requestedNode.backupCode();
        Set<String> visited = new HashSet<>();
        visited.add(clean);
        while (candidate != null && !candidate.isBlank() && visited.add(candidate)) {
            ServerNodeConfig backupNode = byCode.get(candidate);
            if (backupNode != null && backupNode.enabled()) {
                return backupNode.code();
            }
            candidate = backupNode != null ? backupNode.backupCode() : null;
        }
        for (ServerNodeConfig node : nodes) {
            if (node.enabled()) {
                return node.code();
            }
        }
        return "kkphim";
    }

    public PlayerInfraConfig getPlayerConfig() {
        return infraState.playerConfig();
    }

    public HlsStripRules getHlsRules() {
        return hlsRulesState;
    }

    public synchronized List<ServerNodeConfig> updateServerNodes(ServerNodeUpdateInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin máy chủ cần cập nhật.");
        }
        Map<String, ServerNodeConfig> existingByCode = new LinkedHashMap<>();
        for (ServerNodeConfig node : listServerNodes()) {
            existingByCode.put(node.code(), node);
        }

        boolean replaceAll = input.nodes() != null;
        List<ServerNodeUpdateInput> updates = input.resolvedUpdates();
        if (!replaceAll && updates.isEmpty()) {
            throw new IllegalArgumentException("Thiếu thông tin máy chủ cần cập nhật.");
        }

        Map<String, ServerNodeConfig> nextByCode = replaceAll
                ? new LinkedHashMap<>()
                : new LinkedHashMap<>(existingByCode);

        for (ServerNodeUpdateInput upd : updates) {
            String code = cleanCode(upd.code());
            if (code.isEmpty()) {
                throw new IllegalArgumentException("Mã máy chủ không hợp lệ.");
            }
            ServerNodeConfig cur = existingByCode.get(code);
            String label = upd.label() != null ? cleanText(upd.label(), 80, code)
                    : (cur != null ? cur.label() : code);
            boolean enabled = upd.enabled() != null ? upd.enabled() : (cur == null || cur.enabled());
            int priority = upd.priority() != null ? clampInt(upd.priority(), 1, 100)
                    : (cur != null ? cur.priority() : 50);
            int weight = upd.weight() != null ? clampInt(upd.weight(), 1, 100)
                    : (cur != null ? cur.weight() : 50);
            String region = upd.region() != null ? normalizeChoice(upd.region(), VALID_REGIONS, "all")
                    : (cur != null ? cur.region() : "all");
            String backup = upd.backupCode() != null ? cleanCode(upd.backupCode())
                    : (cur != null ? cur.backupCode() : "");
            if (backup.equals(code)) backup = "";

            nextByCode.put(code, new ServerNodeConfig(
                    code, label, enabled, priority, weight, region, backup,
                    cur != null ? cur.healthStatus() : "unknown",
                    cur != null ? cur.lastLatencyMs() : 0L,
                    cur != null ? cur.lastCheckedAt() : null
            ));
        }

        PersistedStreamingInfra next = new PersistedStreamingInfra(
                List.copyOf(nextByCode.values()), infraState.playerConfig(), infraState.brokenLinks());
        persistInfraAndSwap(next);
        bumpConfigVersionSafely();
        return replaceAll
                ? sortNodes(next.nodes())
                : StreamingInfraScanner.mergedNodesSorted(next.nodes(), customSourceSup.get());
    }

    public List<ServerNodeConfig> probeServerNodes() {
        return probeServerNodes(null);
    }

    public List<ServerNodeConfig> probeServerNodes(List<ServerNodeConfig> requestedNodes) {
        boolean probingUnsaved = requestedNodes != null && !requestedNodes.isEmpty();
        List<ServerNodeConfig> targets = probingUnsaved
                ? sanitizeRequestedNodes(requestedNodes)
                : listServerNodes();
        CmsMoviesService cms = cmsMoviesSup.get();
        ZCloudClient zc = zcloudSup.get();
        ProviderRegistry reg = registrySup.get();
        List<CompletableFuture<ServerNodeConfig>> futures = new ArrayList<>(targets.size());
        for (ServerNodeConfig node : targets) {
            if (!node.enabled()) {
                futures.add(CompletableFuture.completedFuture(node));
                continue;
            }
            futures.add(CompletableFuture.supplyAsync(
                    () -> scanner.probeSingleNode(node, cms, zc, reg, probeExecutor), probeExecutor));
        }
        List<ServerNodeConfig> probed = futures.stream().map(CompletableFuture::join).toList();
        if (probingUnsaved) {
            return sortNodes(probed);
        }
        synchronized (this) {
            PersistedStreamingInfra next = new PersistedStreamingInfra(
                    probed, infraState.playerConfig(), infraState.brokenLinks());
            persistInfraAndSwap(next);
            return StreamingInfraScanner.mergedNodesSorted(next.nodes(), customSourceSup.get());
        }
    }

    public synchronized PlayerInfraConfig updatePlayerConfig(PlayerInfraConfig input) {
        PlayerInfraConfig clean = PlayerInfraConfig.sanitize(input);
        PersistedStreamingInfra next = new PersistedStreamingInfra(
                infraState.nodes(), clean, infraState.brokenLinks());
        persistInfraAndSwap(next);
        bumpConfigVersionSafely();
        return clean;
    }

    public synchronized PlayerInfraConfig patchPlayerConfig(PlayerInfraPatchInput patch) {
        PlayerInfraConfig cur = infraState.playerConfig();
        if (patch == null) {
            return cur;
        }
        PlayerInfraConfig merged = new PlayerInfraConfig(
                patch.defaultPlaybackRate() != null ? patch.defaultPlaybackRate() : cur.defaultPlaybackRate(),
                patch.defaultSeekStepSec() != null ? patch.defaultSeekStepSec() : cur.defaultSeekStepSec(),
                patch.autoNextEpisode() != null ? patch.autoNextEpisode() : cur.autoNextEpisode(),
                patch.autoSkipIntroSeconds() != null ? patch.autoSkipIntroSeconds() : cur.autoSkipIntroSeconds(),
                patch.showQualityBadge() != null ? patch.showQualityBadge() : cur.showQualityBadge(),
                patch.enableAudioBoost() != null ? patch.enableAudioBoost() : cur.enableAudioBoost(),
                patch.preferredQuality() != null ? patch.preferredQuality() : cur.preferredQuality(),
                patch.showTitleLogoOverlay() != null ? patch.showTitleLogoOverlay() : cur.showTitleLogoOverlay(),
                patch.titleOverlayIntroSeconds() != null ? patch.titleOverlayIntroSeconds() : cur.titleOverlayIntroSeconds(),
                patch.webIntroEnabled() != null ? patch.webIntroEnabled() : cur.webIntroEnabled(),
                patch.webIntroUrl() != null ? patch.webIntroUrl() : cur.webIntroUrl(),
                patch.webIntroMobileUrl() != null ? patch.webIntroMobileUrl() : cur.webIntroMobileUrl(),
                patch.webIntroSkipAfterSec() != null ? patch.webIntroSkipAfterSec() : cur.webIntroSkipAfterSec()
        );
        PlayerInfraConfig clean = PlayerInfraConfig.sanitize(merged);
        PersistedStreamingInfra next = new PersistedStreamingInfra(
                infraState.nodes(), clean, infraState.brokenLinks());
        persistInfraAndSwap(next);
        bumpConfigVersionSafely();
        return clean;
    }

    private List<ServerNodeConfig> sanitizeRequestedNodes(List<ServerNodeConfig> requested) {
        Map<String, ServerNodeConfig> fallbackByCode = new LinkedHashMap<>();
        for (ServerNodeConfig seed : StreamingInfraModels.defaultNodes()) {
            fallbackByCode.put(seed.code(), seed);
        }
        for (ServerNodeConfig live : listServerNodes()) {
            fallbackByCode.put(live.code(), live);
        }
        Map<String, ServerNodeConfig> deduped = new LinkedHashMap<>();
        for (ServerNodeConfig n : requested) {
            if (n == null || n.code() == null || n.code().isBlank()) continue;
            String code = cleanCode(n.code());
            if (code.isEmpty()) continue;
            deduped.put(code, StreamingInfraModels.sanitizeNode(n, fallbackByCode.get(code)));
        }
        return List.copyOf(deduped.values());
    }

    private static List<ServerNodeConfig> sortNodes(List<ServerNodeConfig> nodes) {
        return nodes.stream()
                .sorted(java.util.Comparator.comparingInt(ServerNodeConfig::priority).reversed()
                        .thenComparing(ServerNodeConfig::code))
                .toList();
    }

    public synchronized HlsStripRules updateHlsRules(HlsStripRules input) {
        HlsStripRules clean = HlsStripRules.sanitize(input);
        persistHlsAndSwap(clean);
        bumpConfigVersionSafely();
        return clean;
    }

    // ------------------------------------------------------------------ Broken Link Monitor

    public List<BrokenLinkReport> listBrokenLinks(String statusFilter) {
        List<BrokenLinkReport> all = infraState.brokenLinks();
        if (statusFilter == null || statusFilter.isBlank() || "all".equalsIgnoreCase(statusFilter)) {
            return all;
        }
        String wanted = statusFilter.trim().toLowerCase(Locale.ROOT);
        return all.stream().filter(r -> wanted.equals(r.status())).toList();
    }

    public ScanLinksResult scanBrokenLinks(String provider, int limitPages) {
        return scanBrokenLinks(provider, limitPages, MAX_SCAN_LINKS);
    }

    public ScanLinksResult scanBrokenLinks(String provider, int limitPages, Integer maxLinks) {
        String requested = cleanCode(provider);
        List<String> targetProviders;
        if (!requested.isEmpty()) {
            targetProviders = List.of(requested);
        } else {
            List<String> enabled = listServerNodes().stream()
                    .filter(ServerNodeConfig::enabled)
                    .map(ServerNodeConfig::code)
                    .toList();
            targetProviders = enabled.isEmpty() ? List.of("kkphim") : enabled;
        }
        int safePages = clampInt(limitPages <= 0 ? 2 : limitPages, 1, 5);
        int cap = maxLinks == null ? MAX_SCAN_LINKS : clampInt(maxLinks, 1, MAX_SCAN_LINKS);

        List<LinkCandidate> candidates = new ArrayList<>();
        for (String targetProvider : targetProviders) {
            int remaining = cap - candidates.size();
            if (remaining <= 0) break;
            candidates.addAll(scanner.collectCandidates(movieServiceSup.get(), targetProvider, safePages, remaining));
        }
        // Tham do song song tren pool 4 luong de 30 link hoan tat nhanh truoc timeout proxy.
        List<CompletableFuture<ProbeOutcome>> futures = candidates.stream()
                .map(c -> CompletableFuture.supplyAsync(() -> scanner.probeHttpUrl(c.url()), probeExecutor))
                .toList();
        List<ProbeOutcome> outcomes = new ArrayList<>(candidates.size());
        int brokenFound = 0;
        for (CompletableFuture<ProbeOutcome> f : futures) {
            ProbeOutcome outcome = f.join();
            outcomes.add(outcome);
            if (!outcome.ok()) brokenFound++;
        }

        synchronized (this) {
            Map<String, BrokenLinkReport> merged = new LinkedHashMap<>();
            List<BrokenLinkReport> existing = infraState.brokenLinks();
            Map<String, BrokenLinkReport> oldByKey = new LinkedHashMap<>();
            for (BrokenLinkReport r : existing) {
                oldByKey.put(reportKey(r.provider(), r.slug(), r.url()), r);
            }

            String now = Instant.now().toString();
            for (int i = 0; i < candidates.size(); i++) {
                LinkCandidate c = candidates.get(i);
                ProbeOutcome out = outcomes.get(i);
                String key = reportKey(c.provider(), c.slug(), c.url());
                BrokenLinkReport prev = oldByKey.get(key);
                if (!out.ok()) {
                    String status = (prev != null && "ignored".equals(prev.status())) ? "ignored" : "broken";
                    String id = prev != null ? prev.id() : "bl-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
                    merged.put(key, new BrokenLinkReport(
                            id, c.provider(), c.slug(), c.movieName(), c.serverName(), c.episodeName(),
                            c.url(), out.httpStatus(), out.error(), now, status
                    ));
                } else if (prev != null && "broken".equals(prev.status())) {
                    merged.put(key, new BrokenLinkReport(
                            prev.id(), prev.provider(), prev.slug(), prev.movieName(), prev.serverName(),
                            prev.episodeName(), prev.url(), out.httpStatus(), "", now, "resolved"
                    ));
                }
            }

            for (BrokenLinkReport r : existing) {
                if (merged.size() >= MAX_BROKEN_LINKS) break;
                merged.putIfAbsent(reportKey(r.provider(), r.slug(), r.url()), r);
            }

            List<BrokenLinkReport> bounded = merged.values().stream().limit(MAX_BROKEN_LINKS).toList();
            PersistedStreamingInfra next = new PersistedStreamingInfra(
                    infraState.nodes(), infraState.playerConfig(), bounded);
            persistInfraAndSwap(next);
            return new ScanLinksResult(candidates.size(), brokenFound, bounded);
        }
    }

    public synchronized BrokenLinkReport updateBrokenLinkStatus(String id, String status) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã báo cáo link hỏng.");
        }
        String normStatus = normalizeChoice(status, VALID_BROKEN_STATUSES, null);
        if (normStatus == null) {
            throw new IllegalArgumentException("Trạng thái không hợp lệ. Chỉ chấp nhận: broken, resolved, ignored.");
        }
        List<BrokenLinkReport> current = infraState.brokenLinks();
        BrokenLinkReport updated = null;
        List<BrokenLinkReport> nextList = new ArrayList<>(current.size());
        for (BrokenLinkReport r : current) {
            if (r.id().equals(id.trim())) {
                updated = r.withStatus(normStatus);
                nextList.add(updated);
            } else {
                nextList.add(r);
            }
        }
        if (updated == null) {
            throw new ResourceNotFoundException("BROKEN_LINK_NOT_FOUND", "Không tìm thấy báo cáo link hỏng.");
        }
        persistInfraAndSwap(new PersistedStreamingInfra(
                infraState.nodes(), infraState.playerConfig(), List.copyOf(nextList)));
        return updated;
    }

    public synchronized boolean deleteBrokenLink(String id) {
        if (id == null || id.isBlank()) return false;
        List<BrokenLinkReport> next = infraState.brokenLinks().stream()
                .filter(r -> !r.id().equals(id.trim()))
                .toList();
        if (next.size() == infraState.brokenLinks().size()) return false;
        persistInfraAndSwap(new PersistedStreamingInfra(
                infraState.nodes(), infraState.playerConfig(), next));
        return true;
    }

    // ------------------------------------------------------------------ Auto-Crawl Scheduler (60s)

    public boolean runAutoCrawlTickIfDue() {
        AdminStateService adminState = adminStateSup.get();
        if (adminState == null || !autoCrawlLock.tryLock()) {
            return false;
        }
        try {
            CrawlConfig cfg = adminState.crawlConfig();
            if (cfg == null || !cfg.autoSyncEnabled()) {
                return false;
            }
            if (!isIntervalElapsed(cfg.lastRunAt(), cfg.intervalMinutes())) {
                return false;
            }
            adminState.runCrawlSync("kkphim", cfg.pagesPerRun(), null, true);
            return true;
        } finally {
            autoCrawlLock.unlock();
        }
    }

    private void runAutoCrawlTickSafely() {
        try {
            runAutoCrawlTickIfDue();
        } catch (RuntimeException ex) {
            log.warn("[auto-crawl] Dong bo tu dong that bai: {}", ex.getMessage());
        }
    }

    private static boolean isIntervalElapsed(String lastRunAt, int intervalMinutes) {
        if (lastRunAt == null || lastRunAt.isBlank()) return true;
        try {
            Instant last = Instant.parse(lastRunAt.trim());
            Instant dueAt = last.plus(Duration.ofMinutes(Math.max(5, intervalMinutes)));
            return !Instant.now().isBefore(dueAt);
        } catch (RuntimeException ex) {
            return true;
        }
    }

    @PreDestroy
    void shutdown() {
        autoCrawlScheduler.shutdownNow();
        probeExecutor.shutdownNow();
    }

    // ------------------------------------------------------------------ Helpers & Luu tru nguyen tu

    public synchronized void reloadFromDisk() {
        var loadedInfra = StreamingInfraScanner.loadInfraResult(adminProperties, mapper);
        this.infraState = loadedInfra.value();
        this.infraLoadFailed = loadedInfra.failed();
        var loadedHls = StreamingInfraScanner.loadHlsRulesResult(adminProperties, mapper);
        this.hlsRulesState = loadedHls.value();
        this.hlsRulesLoadFailed = loadedHls.failed();
        bumpConfigVersionSafely();
    }

    private void bumpConfigVersionSafely() {
        AdminStateService adminState = adminStateSup.get();
        if (adminState != null) adminState.bumpConfigVersion();
    }

    private static String reportKey(String provider, String slug, String url) {
        return provider + "|" + slug + "|" + url;
    }

    private static <T> T safeGet(ObjectProvider<T> provider) {
        return provider != null ? provider.getIfAvailable() : null;
    }

    private void persistInfraAndSwap(PersistedStreamingInfra next) {
        if (infraLoadFailed) {
            throw new IllegalStateException(
                    "Tệp streaming-infra.json bị hỏng lúc khởi động — tạm khóa ghi đè để tránh mất dữ liệu.");
        }
        try {
            StreamingInfraScanner.writeAtomically(
                    StreamingInfraScanner.dataDir(adminProperties).resolve("streaming-infra.json"),
                    "streaming-infra", next, mapper);
            this.infraState = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được cấu hình hạ tầng streaming xuống ổ đĩa.", ex);
        }
    }

    private void persistHlsAndSwap(HlsStripRules next) {
        if (hlsRulesLoadFailed) {
            throw new IllegalStateException(
                    "Tệp hls-rules.json bị hỏng lúc khởi động — tạm khóa ghi đè để tránh mất dữ liệu.");
        }
        try {
            StreamingInfraScanner.writeAtomically(
                    StreamingInfraScanner.dataDir(adminProperties).resolve("hls-rules.json"),
                    "hls-rules", next, mapper);
            this.hlsRulesState = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được cấu hình lọc HLS xuống ổ đĩa.", ex);
        }
    }
}
