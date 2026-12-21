package com.rapphim.warehouse.service.audio;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.rapphim.warehouse.common.AtomicFiles;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UpstreamException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.audio.AudioModels.AudioAdminBundle;
import com.rapphim.warehouse.service.audio.AudioModels.AudioAdminChannelEpisodes;
import com.rapphim.warehouse.service.audio.AudioModels.AudioCategory;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannel;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannelDetailResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannelPatchInput;
import com.rapphim.warehouse.service.audio.AudioModels.AudioConfig;
import com.rapphim.warehouse.service.audio.AudioModels.AudioDiscoverItem;
import com.rapphim.warehouse.service.audio.AudioModels.AudioEpisode;
import com.rapphim.warehouse.service.audio.AudioModels.AudioEpisodesPageResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioHubResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioPersistedState;
import com.rapphim.warehouse.service.audio.AudioModels.AudioPlayResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioSyncSummary;
import com.rapphim.warehouse.service.audio.AudioModels.PersistedAudioCatalog;
import com.rapphim.warehouse.service.audio.AudioModels.PersistedAudioViews;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;
import org.xml.sax.InputSource;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.parsers.ParserConfigurationException;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.StringReader;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.concurrent.locks.ReentrantLock;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

import static com.rapphim.warehouse.service.audio.AudioModels.CAT_AUDIO_18;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_DEM_KHUYA;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_KIEM_HIEP;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_KINH_DI_TRINH_THAM;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_LAM_GIAU;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_NGON_TINH;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_PHAT_TRIEN;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_VAN_HOC_TG;
import static com.rapphim.warehouse.service.audio.AudioModels.CAT_VAN_HOC_VN;
import static com.rapphim.warehouse.service.audio.AudioModels.SOURCE_ARCHIVE;
import static com.rapphim.warehouse.service.audio.AudioModels.SOURCE_RSS;
import static com.rapphim.warehouse.service.audio.AudioModels.cleanText;
import static com.rapphim.warehouse.service.audio.AudioModels.normalizeSourceType;
import static com.rapphim.warehouse.service.audio.AudioModels.toSlug;

/**
 * Dich vu quan ly danh muc, kenh sach noi/truyen audio, phan tich RSS & Internet Archive
 * an toan (chong XXE, chong SSRF), cache Caffeine co gioi han va luu tru JSON nguyen tu.
 */
@Service
public class AudioService {

    private static final Logger log = LoggerFactory.getLogger(AudioService.class);

    private static final String STATE_FILE_NAME = "audio-state.json";
    private static final String CATALOG_FILE_NAME = "audio-catalog.json.gz";
    private static final String VIEWS_FILE_NAME = "audio-views.json";
    private static final String USER_AGENT = "Mozilla/5.0 (compatible; RapPhimAudio/1.0)";
    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(10);
    private static final Duration READ_TIMEOUT = Duration.ofSeconds(15);
    private static final int MAX_REDIRECTS = 5;
    private static final int MAX_REMOTE_BYTES = 20 * 1024 * 1024;
    private static final int MAX_EPISODES_PER_CHANNEL = 5000;
    private static final int MAX_HUB_PREVIEW = 12;
    private static final int MAX_HUB_POPULAR = 18;
    private static final int TARGET_MIN_EPISODES = 25000;
    private static final int MAX_AUTO_DISCOVER_CHANNELS = 240;
    private static final int SYNC_WORKERS = 16;
    private static final Pattern ARCHIVE_ID_PATTERN = Pattern.compile("^[a-zA-Z0-9._-]{2,128}$");
    private static final Pattern EPISODE_ID_PATTERN = Pattern.compile("^[a-zA-Z0-9_-]{4,64}$");
    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("<[^>]+>");
    private static final Pattern MULTI_SPACE_PATTERN = Pattern.compile("\\s+");
    private static final Pattern NUMERIC_PATTERN = Pattern.compile("^\\d+(\\.\\d+)?$");
    private static final Set<String> TRACKING_QUERY_PARAMS = Set.of(
            "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content",
            "fbclid", "gclid", "mc_cid", "mc_eid"
    );
    private static final List<DiscoverSeedQuery> DISCOVER_SEED_QUERIES = List.of(
            new DiscoverSeedQuery("itunes", "sach noi", CAT_PHAT_TRIEN, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "van hoc viet nam", CAT_VAN_HOC_VN, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "ho bieu chanh", CAT_VAN_HOC_VN, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "truyen ngan viet nam", CAT_VAN_HOC_VN, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "lam giau", CAT_LAM_GIAU, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "kinh doanh", CAT_LAM_GIAU, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "tai chinh dau tu", CAT_LAM_GIAU, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "phat trien ban than", CAT_PHAT_TRIEN, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "ngon tinh", CAT_NGON_TINH, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "truyen ma", CAT_KINH_DI_TRINH_THAM, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "trinh tham", CAT_KINH_DI_TRINH_THAM, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "kiem hiep", CAT_KIEM_HIEP, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "tien hiep", CAT_KIEM_HIEP, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "truyen audio", CAT_KIEM_HIEP, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "truyen dem khuya", CAT_DEM_KHUYA, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "18+ audio", CAT_AUDIO_18, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "truyen nguoi lon", CAT_AUDIO_18, "VN", 200, 1),
            new DiscoverSeedQuery("itunes", "librivox", CAT_VAN_HOC_TG, "US", 100, 1),
            new DiscoverSeedQuery("itunes", "classic audiobook", CAT_VAN_HOC_TG, "US", 100, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "sach noi", CAT_PHAT_TRIEN, "", 200, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "van hoc viet nam", CAT_VAN_HOC_VN, "", 200, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "truyen dem khuya", CAT_DEM_KHUYA, "", 200, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "truyen audio", CAT_KIEM_HIEP, "", 200, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "kiem hiep", CAT_KIEM_HIEP, "", 200, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "trinh tham", CAT_KINH_DI_TRINH_THAM, "", 200, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "collection:(librivoxaudio)", CAT_VAN_HOC_TG, "", 200, 1),
            new DiscoverSeedQuery(SOURCE_ARCHIVE, "collection:(librivoxaudio)", CAT_VAN_HOC_TG, "", 200, 2)
    );

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final HttpClient httpClient;

    private final Cache<String, List<AudioEpisode>> episodesCache = Caffeine.newBuilder()
            .maximumSize(2000)
            .expireAfterWrite(Duration.ofHours(6))
            .build();

    private final Cache<String, List<AudioDiscoverItem>> discoverCache = Caffeine.newBuilder()
            .maximumSize(50)
            .expireAfterWrite(Duration.ofMinutes(5))
            .build();

    private final ConcurrentHashMap<String, String> resolvedCoverByChannel = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> episodePlayCounts = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Long> channelPlayCounts = new ConcurrentHashMap<>();
    private final ReentrantLock syncLock = new ReentrantLock();
    private final AtomicReference<CompletableFuture<AudioSyncSummary>> inFlightSync = new AtomicReference<>();
    private final Object viewsLock = new Object();

    private volatile AudioPersistedState state;
    private volatile List<IndexedEpisode> deduplicatedIndex = List.of();

    @Configuration
    @EnableScheduling
    static class AudioSchedulingConfig {
    }

    public AudioService(AdminProperties adminProperties, ObjectMapper mapper) {
        this(adminProperties, mapper, null);
    }

    @Autowired
    public AudioService(AdminProperties adminProperties,
                        ObjectMapper mapper,
                        ObjectProvider<AdminStateService> adminStateProvider) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.adminStateProvider = adminStateProvider;
        // Ep HTTP/1.1 de tranh treo ket noi/ALPN HTTP/2 voi anchor.fm (Fastly) va transistor.fm
        this.httpClient = HttpClient.newBuilder()
                .version(HttpClient.Version.HTTP_1_1)
                .connectTimeout(CONNECT_TIMEOUT)
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        this.state = loadOrSeed();
        loadViewsFromDisk();
        loadCatalogSnapshotFromDisk();
    }

    // ------------------------------------------------------------------ Public API

    public AudioHubResponse publicHub() {
        AudioPersistedState snap = this.state;
        Set<String> hiddenCatIds = hiddenCategoryIds(snap);
        List<AudioCategory> visibleCategories = snap.categories().stream()
                .filter(cat -> !cat.hidden())
                .sorted(Comparator.comparingInt(AudioCategory::order).thenComparing(AudioCategory::name))
                .toList();

        List<AudioChannel> visibleChannels = visibleChannels(snap, hiddenCatIds);
        Set<String> hiddenEpisodeIds = Set.copyOf(snap.hiddenEpisodeIds());
        List<AudioChannel> hubChannels = visibleChannels.stream()
                .map(ch -> enrichChannelFirstEpisode(ch, hiddenEpisodeIds))
                .toList();
        List<AudioEpisode> preview = buildLatestPreview(visibleChannels, hiddenEpisodeIds);
        List<AudioEpisode> popular = buildPopularEpisodes(visibleChannels, hiddenEpisodeIds, preview);
        long uniqueTotal = resolveTotalUniqueEpisodes(snap, visibleChannels, hiddenEpisodeIds);
        return new AudioHubResponse(
                snap.config(),
                visibleCategories,
                hubChannels,
                preview,
                popular,
                uniqueTotal,
                snap.lastSyncedAt()
        );
    }

    public AudioChannelDetailResponse publicChannelDetail(String channelId) {
        AudioPersistedState snap = this.state;
        AudioChannel channel = findChannel(snap, channelId);
        if (channel == null || channel.hidden()) {
            throw new ResourceNotFoundException("AUDIO_CHANNEL_NOT_FOUND", "Không tìm thấy kênh sách nói yêu cầu.");
        }
        AudioCategory category = findCategory(snap, channel.categoryId());
        if (category != null && category.hidden()) {
            throw new ResourceNotFoundException("AUDIO_CHANNEL_NOT_FOUND", "Kênh sách nói thuộc danh mục đang tạm ẩn.");
        }

        AudioChannel enrichedChannel = enrichChannelCover(channel);
        List<AudioEpisode> allEpisodes = getChannelEpisodes(enrichedChannel);
        Set<String> hiddenIds = Set.copyOf(snap.hiddenEpisodeIds());
        List<AudioEpisode> visibleEpisodes = allEpisodes.stream()
                .filter(ep -> !hiddenIds.contains(ep.id()))
                .map(ep -> enrichEpisodeMetadata(ep, enrichedChannel))
                .toList();

        AudioChannel channelWithFirst = visibleEpisodes.isEmpty()
                ? enrichedChannel
                : enrichedChannel.withFirstEpisode(visibleEpisodes.get(0));
        return new AudioChannelDetailResponse(channelWithFirst, category, visibleEpisodes, visibleEpisodes.size());
    }

    public AudioEpisodesPageResponse publicEpisodes(
            String q,
            String categoryId,
            String channelId,
            int page,
            int limit
    ) {
        return publicEpisodes(q, categoryId, channelId, "latest", page, limit);
    }

    public AudioEpisodesPageResponse publicEpisodes(
            String q,
            String categoryId,
            String channelId,
            String sort,
            int page,
            int limit
    ) {
        int safePage = Math.max(1, page);
        int safeLimit = Math.min(Math.max(1, limit), 100);
        boolean sortPopular = "popular".equalsIgnoreCase(sort != null ? sort.trim() : "");

        AudioPersistedState snap = this.state;
        Set<String> hiddenCatIds = hiddenCategoryIds(snap);
        List<AudioChannel> visible = visibleChannels(snap, hiddenCatIds);
        Set<String> hiddenEpisodeIds = Set.copyOf(snap.hiddenEpisodeIds());

        // Neu chi muc chua duoc nap (vua khoi dong) hoac bo loc kenh/danh muc chua co trong cache, nap nhanh
        if (!visible.isEmpty() && needsLazyLoadForQuery(snap, visible, categoryId, channelId)) {
            ensureIndexReadyForQuery(snap, visible, hiddenEpisodeIds, categoryId, channelId);
        }

        Map<String, AudioChannel> visibleById = new HashMap<>();
        for (AudioChannel ch : visible) {
            visibleById.put(ch.id(), ch);
        }

        String resolvedCatId = resolveCategoryFilterId(snap, categoryId);
        String cleanChannelId = channelId != null ? channelId.trim() : "";
        String normQuery = normalizeForSearch(q);

        List<IndexedEpisode> currentIndex = this.deduplicatedIndex;
        List<IndexedEpisode> matchedEntries = new ArrayList<>();
        long visibleUniqueCount = 0;

        for (IndexedEpisode entry : currentIndex) {
            AudioEpisode ep = entry.episode();
            AudioChannel ch = visibleById.get(ep.channelId());
            if (ch == null || hiddenEpisodeIds.contains(ep.id())) {
                continue;
            }
            visibleUniqueCount++;
            if (!resolvedCatId.isEmpty() && !resolvedCatId.equals(ch.categoryId())) {
                continue;
            }
            if (!cleanChannelId.isEmpty() && !cleanChannelId.equals(ep.channelId())) {
                continue;
            }
            if (!normQuery.isEmpty() && !entry.searchBlob().contains(normQuery)) {
                continue;
            }
            matchedEntries.add(entry);
        }

        if (sortPopular && matchedEntries.size() > 1) {
            matchedEntries.sort((a, b) -> {
                long playsA = getEpisodePlayCount(a.episode().id());
                long playsB = getEpisodePlayCount(b.episode().id());
                int cmp = Long.compare(playsB, playsA);
                if (cmp != 0) {
                    return cmp;
                }
                boolean featA = isChannelFeatured(visibleById.get(a.episode().channelId()));
                boolean featB = isChannelFeatured(visibleById.get(b.episode().channelId()));
                cmp = Boolean.compare(featB, featA);
                if (cmp != 0) {
                    return cmp;
                }
                cmp = Long.compare(b.publishedEpochSec(), a.publishedEpochSec());
                return cmp != 0 ? cmp : Integer.compare(a.sequence(), b.sequence());
            });
        }

        long total = matchedEntries.size();
        int totalPages = total == 0 ? 0 : (int) Math.ceil((double) total / safeLimit);
        int fromIndex = Math.min((safePage - 1) * safeLimit, matchedEntries.size());
        int toIndex = Math.min(fromIndex + safeLimit, matchedEntries.size());
        List<AudioEpisode> pageItems = new ArrayList<>(Math.max(0, toIndex - fromIndex));
        for (int i = fromIndex; i < toIndex; i++) {
            pageItems.add(withLivePlayCount(matchedEntries.get(i).episode()));
        }

        return new AudioEpisodesPageResponse(
                List.copyOf(pageItems),
                safePage,
                safeLimit,
                total,
                totalPages,
                visibleUniqueCount,
                snap.lastSyncedAt()
        );
    }

    public AudioPlayResponse recordEpisodePlay(String rawEpisodeId) {
        String cleanId = validateEpisodeId(rawEpisodeId);
        AudioEpisode target = findVisibleEpisode(cleanId);
        if (target == null) {
            throw new ResourceNotFoundException("AUDIO_EPISODE_NOT_FOUND", "Không tìm thấy tập Audio.");
        }

        long nextCount;
        synchronized (viewsLock) {
            nextCount = episodePlayCounts.merge(cleanId, 1L, Long::sum);
            if (!target.channelId().isBlank()) {
                channelPlayCounts.merge(target.channelId(), 1L, Long::sum);
            }
            persistViewsAtomically();
        }
        return new AudioPlayResponse(cleanId, nextCount);
    }

    static String validateEpisodeId(String rawEpisodeId) {
        if (rawEpisodeId == null || rawEpisodeId.isBlank()) {
            throw new IllegalArgumentException("Mã tập Audio không hợp lệ.");
        }
        String cleanId = rawEpisodeId.trim();
        if (!EPISODE_ID_PATTERN.matcher(cleanId).matches()) {
            throw new IllegalArgumentException("Mã tập Audio không hợp lệ.");
        }
        return cleanId;
    }

    // ------------------------------------------------------------------ Scheduled & Manual Sync

    @Scheduled(
            fixedDelayString = "${app.audio.sync-interval-ms:1800000}",
            initialDelayString = "${app.audio.sync-initial-delay-ms:15000}"
    )
    public void scheduledSync() {
        AudioPersistedState snap = this.state;
        if (!snap.config().enabled()) {
            return;
        }
        boolean needDiscover = snap.lastSyncedAt().isBlank() || this.deduplicatedIndex.size() < TARGET_MIN_EPISODES;
        try {
            syncAllChannels(needDiscover);
        } catch (Exception ex) {
            log.warn("Dong bo tu dong Audio that bai: {}", ex.getMessage());
        }
    }

    public AudioSyncSummary syncAllChannels(boolean allowDiscover) {
        if (!syncLock.tryLock()) {
            CompletableFuture<AudioSyncSummary> existing = inFlightSync.get();
            if (existing != null) {
                try {
                    return existing.get();
                } catch (InterruptedException ex) {
                    Thread.currentThread().interrupt();
                    throw new IllegalStateException("Đồng bộ Audio bị gián đoạn khi chờ tiến trình đang chạy.", ex);
                } catch (ExecutionException ex) {
                    Throwable cause = ex.getCause();
                    if (cause instanceof RuntimeException re) {
                        throw re;
                    }
                    throw new IllegalStateException("Đồng bộ Audio thất bại.", cause);
                }
            }
            syncLock.lock();
        }
        CompletableFuture<AudioSyncSummary> currentRun = new CompletableFuture<>();
        inFlightSync.set(currentRun);
        try {
            AudioPersistedState before = this.state;
            List<AudioChannel> workingChannels = new ArrayList<>(before.channels());
            int discoveredAdded = 0;

            if (allowDiscover && (workingChannels.size() < MAX_AUTO_DISCOVER_CHANNELS
                    || this.deduplicatedIndex.size() < TARGET_MIN_EPISODES)) {
                discoveredAdded = mergeAutoDiscoveredChannels(before, workingChannels);
            }

            List<AudioChannel> targets = workingChannels.stream()
                    .filter(ch -> !ch.hidden())
                    .sorted(Comparator.comparingInt(AudioChannel::order).thenComparing(AudioChannel::title))
                    .toList();

            Map<String, ChannelSyncOutcome> outcomes = fetchChannelsConcurrently(targets);

            int syncedCount = 0;
            int failedCount = 0;
            int updatedCovers = 0;
            String now = Instant.now().toString();

            Map<String, AudioChannel> syncedChannelById = new HashMap<>();
            Map<String, List<AudioEpisode>> preparedEpisodesByChannel = new LinkedHashMap<>();

            // Giu lai danh sach tap da co trong RAM cho cac kenh khong nam trong lan dong bo hoac bi loi tam thoi
            for (AudioChannel ch : workingChannels) {
                List<AudioEpisode> existingEps = episodesCache.getIfPresent(ch.id());
                if (existingEps != null && !existingEps.isEmpty()) {
                    preparedEpisodesByChannel.put(ch.id(), existingEps);
                }
            }

            for (AudioChannel ch : targets) {
                ChannelSyncOutcome outcome = outcomes.get(ch.id());
                if (outcome == null || !outcome.success()) {
                    failedCount++;
                    continue;
                }
                syncedCount++;

                String resolvedCover = outcome.coverUrl();
                if (!isHttpUrl(resolvedCover) && isHttpUrl(ch.coverUrl())) {
                    resolvedCover = ch.coverUrl();
                }
                if (isHttpUrl(resolvedCover) && !resolvedCover.equals(ch.coverUrl())) {
                    updatedCovers++;
                    resolvedCoverByChannel.put(ch.id(), resolvedCover);
                }

                String finalCover = isHttpUrl(resolvedCover) ? resolvedCover : ch.coverUrl();
                List<AudioEpisode> normalizedEps = prepareSyncedEpisodes(outcome.episodes(), ch, finalCover);
                preparedEpisodesByChannel.put(ch.id(), normalizedEps);

                syncedChannelById.put(ch.id(), new AudioChannel(
                        ch.id(),
                        ch.categoryId(),
                        ch.title(),
                        ch.author(),
                        ch.description(),
                        ch.sourceType(),
                        ch.feedUrl(),
                        finalCover,
                        ch.hidden(),
                        ch.order(),
                        normalizedEps.size(),
                        now,
                        ch.featured()
                ));
            }

            // Ghi snapshot GZIP nguyen tu xuong dia truoc khi cap nhat RAM
            persistCatalogSnapshotAtomically(now, preparedEpisodesByChannel);
            for (Map.Entry<String, List<AudioEpisode>> entry : preparedEpisodesByChannel.entrySet()) {
                episodesCache.put(entry.getKey(), entry.getValue());
            }

            AudioPersistedState persisted;
            synchronized (this) {
                AudioPersistedState latest = this.state;
                Map<String, AudioChannel> mergedMap = new HashMap<>();
                for (AudioChannel ch : latest.channels()) {
                    mergedMap.put(ch.id(), ch);
                }
                if (discoveredAdded > 0) {
                    for (AudioChannel ch : workingChannels) {
                        mergedMap.putIfAbsent(ch.id(), ch);
                    }
                }
                for (Map.Entry<String, AudioChannel> entry : syncedChannelById.entrySet()) {
                    AudioChannel existing = mergedMap.get(entry.getKey());
                    AudioChannel synced = entry.getValue();
                    if (existing != null) {
                        // Giu lai quyen an/hien/thu tu/danh muc/featured moi nhat neu admin vua sua
                        String cover = isHttpUrl(synced.coverUrl()) ? synced.coverUrl() : existing.coverUrl();
                        mergedMap.put(entry.getKey(), new AudioChannel(
                                existing.id(),
                                existing.categoryId(),
                                existing.title(),
                                existing.author(),
                                existing.description(),
                                existing.sourceType(),
                                existing.feedUrl(),
                                cover,
                                existing.hidden(),
                                existing.order(),
                                synced.episodeCountHint(),
                                now,
                                existing.featured()
                        ));
                    } else {
                        mergedMap.put(entry.getKey(), synced);
                    }
                }

                List<AudioChannel> nextChannels = mergedMap.values().stream()
                        .sorted(Comparator.comparingInt(AudioChannel::order).thenComparing(AudioChannel::title))
                        .toList();

                persisted = new AudioPersistedState(
                        latest.config(),
                        latest.categories(),
                        nextChannels,
                        latest.hiddenEpisodeIds(),
                        now
                );
                persistAndSwap(persisted);
            }

            List<IndexedEpisode> rebuilt = rebuildIndexFromCache(persisted);
            log.info("Dong bo Audio xong: {}/{} kenh thanh cong, {} loi, {} tap duy nhat, {} anh bia moi",
                    syncedCount, targets.size(), failedCount, rebuilt.size(), updatedCovers);
            AudioSyncSummary summary = new AudioSyncSummary(
                    targets.size(),
                    syncedCount,
                    failedCount,
                    rebuilt.size(),
                    now,
                    updatedCovers
            );
            currentRun.complete(summary);
            return summary;
        } catch (Throwable ex) {
            currentRun.completeExceptionally(ex);
            throw ex;
        } finally {
            inFlightSync.compareAndSet(currentRun, null);
            syncLock.unlock();
        }
    }

    // ------------------------------------------------------------------ Admin API

    public AudioAdminBundle adminBundle() {
        AudioPersistedState snap = this.state;
        List<AudioCategory> categories = snap.categories().stream()
                .sorted(Comparator.comparingInt(AudioCategory::order).thenComparing(AudioCategory::name))
                .toList();
        List<AudioChannel> channels = snap.channels().stream()
                .sorted(Comparator.comparingInt(AudioChannel::order).thenComparing(AudioChannel::title))
                .map(this::enrichChannelCover)
                .toList();
        Set<String> hiddenCatIds = hiddenCategoryIds(snap);
        long uniqueTotal = resolveTotalUniqueEpisodes(
                snap,
                visibleChannels(snap, hiddenCatIds),
                Set.copyOf(snap.hiddenEpisodeIds())
        );
        return new AudioAdminBundle(
                snap.config(),
                categories,
                channels,
                snap.hiddenEpisodeIds(),
                uniqueTotal,
                snap.lastSyncedAt()
        );
    }

    public AudioAdminChannelEpisodes adminChannelEpisodes(String channelId) {
        AudioPersistedState snap = this.state;
        AudioChannel channel = findChannel(snap, channelId);
        if (channel == null) {
            throw new ResourceNotFoundException("AUDIO_CHANNEL_NOT_FOUND", "Không tìm thấy kênh sách nói.");
        }
        List<AudioEpisode> episodes = getChannelEpisodes(channel);
        return new AudioAdminChannelEpisodes(enrichChannelCover(channel), episodes, snap.hiddenEpisodeIds());
    }

    public synchronized AudioConfig updateConfig(AudioConfig input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu cấu hình Audio cần cập nhật.");
        }
        AudioConfig def = AudioConfig.defaults();
        AudioConfig nextConfig = new AudioConfig(
                input.enabled(),
                cleanText(input.heroTitle(), 160, def.heroTitle()),
                cleanText(input.heroSubtitle(), 400, def.heroSubtitle())
        );
        AudioPersistedState snap = this.state;
        persistAndSwap(new AudioPersistedState(nextConfig, snap.categories(), snap.channels(), snap.hiddenEpisodeIds(), snap.lastSyncedAt()));
        return nextConfig;
    }

    public synchronized AudioCategory upsertCategory(AudioCategory input) {
        if (input == null || input.name() == null || input.name().isBlank()) {
            throw new IllegalArgumentException("Tên danh mục Audio không được để trống.");
        }
        String cleanName = cleanText(input.name(), 120, "");
        String rawSlug = (input.slug() != null && !input.slug().isBlank()) ? input.slug() : cleanName;
        String cleanSlug = toSlug(rawSlug);
        String cleanId = (input.id() != null && !input.id().isBlank()) ? toSlug(input.id()) : cleanSlug;
        if (cleanId.isBlank()) {
            throw new IllegalArgumentException("Mã danh mục Audio không hợp lệ.");
        }

        AudioPersistedState snap = this.state;
        List<AudioCategory> nextCats = new ArrayList<>(snap.categories().size() + 1);
        int nextOrder = input.order() > 0 ? input.order() : snap.categories().size() + 1;
        AudioCategory saved = new AudioCategory(
                cleanId,
                cleanName,
                cleanSlug.isBlank() ? cleanId : cleanSlug,
                cleanText(input.description(), 400, ""),
                nextOrder,
                input.hidden()
        );

        boolean replaced = false;
        for (AudioCategory cat : snap.categories()) {
            if (cat.id().equals(cleanId)) {
                nextCats.add(saved);
                replaced = true;
            } else {
                nextCats.add(cat);
            }
        }
        if (!replaced) {
            nextCats.add(saved);
        }
        nextCats.sort(Comparator.comparingInt(AudioCategory::order).thenComparing(AudioCategory::name));
        persistAndSwap(new AudioPersistedState(snap.config(), nextCats, snap.channels(), snap.hiddenEpisodeIds(), snap.lastSyncedAt()));
        return saved;
    }

    public synchronized boolean deleteCategory(String id) {
        if (id == null || id.isBlank()) {
            return false;
        }
        String target = id.trim();
        AudioPersistedState snap = this.state;
        boolean hasChannels = snap.channels().stream().anyMatch(ch -> ch.categoryId().equals(target));
        if (hasChannels) {
            throw new IllegalArgumentException("Không thể xoá danh mục đang có kênh sách nói. Hãy chuyển hoặc xoá kênh trước.");
        }
        List<AudioCategory> nextCats = snap.categories().stream()
                .filter(cat -> !cat.id().equals(target))
                .toList();
        if (nextCats.size() == snap.categories().size()) {
            return false;
        }
        persistAndSwap(new AudioPersistedState(snap.config(), nextCats, snap.channels(), snap.hiddenEpisodeIds(), snap.lastSyncedAt()));
        return true;
    }

    public synchronized AudioChannel upsertChannel(AudioChannel input) {
        if (input == null || input.title() == null || input.title().isBlank()) {
            throw new IllegalArgumentException("Tên kênh Audio không được để trống.");
        }
        AudioPersistedState snap = this.state;
        String categoryId = cleanText(input.categoryId(), 80, "");
        if (categoryId.isBlank() || findCategory(snap, categoryId) == null) {
            throw new IllegalArgumentException("Danh mục của kênh Audio không tồn tại.");
        }

        String sourceType = normalizeSourceType(input.sourceType());
        String feedUrl = normalizeAndValidateFeed(sourceType, input.feedUrl());
        String coverUrl = normalizeOptionalPublicUrl(input.coverUrl());
        String cleanTitle = cleanText(input.title(), 180, "");
        String cleanId = (input.id() != null && !input.id().isBlank()) ? toSlug(input.id()) : toSlug(cleanTitle);
        if (cleanId.isBlank()) {
            throw new IllegalArgumentException("Mã kênh Audio không hợp lệ.");
        }

        AudioChannel existing = findChannel(snap, cleanId);
        int order = input.order() > 0 ? input.order()
                : (existing != null ? existing.order() : snap.channels().size() + 1);
        long countHint = input.episodeCountHint() > 0 ? input.episodeCountHint()
                : (existing != null ? existing.episodeCountHint() : 0L);

        AudioChannel saved = new AudioChannel(
                cleanId,
                categoryId,
                cleanTitle,
                cleanText(input.author(), 120, ""),
                cleanText(input.description(), 800, ""),
                sourceType,
                feedUrl,
                coverUrl,
                input.hidden(),
                order,
                countHint,
                Instant.now().toString(),
                input.featured()
        );

        List<AudioChannel> nextChannels = new ArrayList<>(snap.channels().size() + 1);
        boolean replaced = false;
        for (AudioChannel ch : snap.channels()) {
            if (ch.id().equals(cleanId)) {
                nextChannels.add(saved);
                replaced = true;
            } else {
                nextChannels.add(ch);
            }
        }
        if (!replaced) {
            nextChannels.add(saved);
        }
        nextChannels.sort(Comparator.comparingInt(AudioChannel::order).thenComparing(AudioChannel::title));
        persistAndSwap(new AudioPersistedState(snap.config(), snap.categories(), nextChannels, snap.hiddenEpisodeIds(), snap.lastSyncedAt()));
        episodesCache.invalidate(cleanId);
        resolvedCoverByChannel.remove(cleanId);
        rebuildIndexFromCache(this.state);
        return saved;
    }

    public synchronized AudioChannel patchChannel(String id, AudioChannelPatchInput patch) {
        if (patch == null) {
            throw new IllegalArgumentException("Thiếu dữ liệu cập nhật kênh Audio.");
        }
        AudioPersistedState snap = this.state;
        AudioChannel existing = findChannel(snap, id);
        if (existing == null) {
            throw new ResourceNotFoundException("AUDIO_CHANNEL_NOT_FOUND", "Không tìm thấy kênh sách nói.");
        }

        String nextCategoryId = patch.categoryId() != null && !patch.categoryId().isBlank()
                ? patch.categoryId().trim()
                : existing.categoryId();
        if (findCategory(snap, nextCategoryId) == null) {
            throw new IllegalArgumentException("Danh mục mới không tồn tại.");
        }

        String nextSourceType = patch.sourceType() != null && !patch.sourceType().isBlank()
                ? normalizeSourceType(patch.sourceType())
                : existing.sourceType();
        String nextFeedUrl = patch.feedUrl() != null && !patch.feedUrl().isBlank()
                ? normalizeAndValidateFeed(nextSourceType, patch.feedUrl())
                : existing.feedUrl();
        String nextCover = patch.coverUrl() != null
                ? normalizeOptionalPublicUrl(patch.coverUrl())
                : existing.coverUrl();

        AudioChannel updated = new AudioChannel(
                existing.id(),
                nextCategoryId,
                patch.title() != null && !patch.title().isBlank()
                        ? cleanText(patch.title(), 180, existing.title())
                        : existing.title(),
                patch.author() != null ? cleanText(patch.author(), 120, "") : existing.author(),
                patch.description() != null ? cleanText(patch.description(), 800, "") : existing.description(),
                nextSourceType,
                nextFeedUrl,
                nextCover,
                patch.hidden() != null ? patch.hidden() : existing.hidden(),
                patch.order() != null ? Math.max(0, patch.order()) : existing.order(),
                existing.episodeCountHint(),
                Instant.now().toString(),
                patch.featured() != null ? patch.featured() : existing.featured()
        );

        List<AudioChannel> nextChannels = snap.channels().stream()
                .map(ch -> ch.id().equals(existing.id()) ? updated : ch)
                .sorted(Comparator.comparingInt(AudioChannel::order).thenComparing(AudioChannel::title))
                .toList();
        persistAndSwap(new AudioPersistedState(snap.config(), snap.categories(), nextChannels, snap.hiddenEpisodeIds(), snap.lastSyncedAt()));

        if (!nextFeedUrl.equals(existing.feedUrl()) || !nextSourceType.equals(existing.sourceType())) {
            episodesCache.invalidate(existing.id());
            resolvedCoverByChannel.remove(existing.id());
        }
        rebuildIndexFromCache(this.state);
        return enrichChannelCover(updated);
    }

    public synchronized boolean deleteChannel(String id) {
        if (id == null || id.isBlank()) {
            return false;
        }
        String target = id.trim();
        AudioPersistedState snap = this.state;
        List<AudioChannel> nextChannels = snap.channels().stream()
                .filter(ch -> !ch.id().equals(target))
                .toList();
        if (nextChannels.size() == snap.channels().size()) {
            return false;
        }
        persistAndSwap(new AudioPersistedState(snap.config(), snap.categories(), nextChannels, snap.hiddenEpisodeIds(), snap.lastSyncedAt()));
        episodesCache.invalidate(target);
        resolvedCoverByChannel.remove(target);
        rebuildIndexFromCache(this.state);
        return true;
    }

    public synchronized List<String> toggleEpisodeHidden(String episodeId, Boolean hidden) {
        if (episodeId == null || episodeId.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã tập Audio cần ẩn/hiện.");
        }
        String cleanId = episodeId.trim();
        AudioPersistedState snap = this.state;
        Set<String> hiddenSet = new LinkedHashSet<>(snap.hiddenEpisodeIds());
        boolean shouldHide = hidden != null ? hidden : !hiddenSet.contains(cleanId);
        if (shouldHide) {
            hiddenSet.add(cleanId);
        } else {
            hiddenSet.remove(cleanId);
        }
        List<String> nextHidden = List.copyOf(hiddenSet);
        persistAndSwap(new AudioPersistedState(snap.config(), snap.categories(), snap.channels(), nextHidden, snap.lastSyncedAt()));
        rebuildIndexFromCache(this.state);
        return nextHidden;
    }

    public AudioAdminBundle refreshAllCaches() {
        episodesCache.invalidateAll();
        discoverCache.invalidateAll();
        resolvedCoverByChannel.clear();
        this.deduplicatedIndex = List.of();
        bumpAdminConfigVersion();
        return adminBundle();
    }

    public boolean existsCategory(String id) {
        return findCategory(this.state, id) != null;
    }

    public boolean existsChannel(String id) {
        return findChannel(this.state, id) != null;
    }

    // ------------------------------------------------------------------ Discover

    public List<AudioDiscoverItem> discover(String q, String source) {
        String cleanSource = (source != null && SOURCE_ARCHIVE.equalsIgnoreCase(source.trim()))
                ? SOURCE_ARCHIVE
                : "itunes";
        String cleanQuery = (q == null || q.isBlank())
                ? (SOURCE_ARCHIVE.equals(cleanSource) ? "truyen dem khuya" : "sách nói")
                : q.trim();
        String cacheKey = cleanSource + ":" + cleanQuery.toLowerCase(Locale.ROOT);
        List<AudioDiscoverItem> cached = discoverCache.getIfPresent(cacheKey);
        if (cached != null) {
            return cached;
        }

        List<AudioDiscoverItem> results = SOURCE_ARCHIVE.equals(cleanSource)
                ? discoverInternetArchive(cleanQuery)
                : discoverItunes(cleanQuery);
        discoverCache.put(cacheKey, results);
        return results;
    }

    private List<AudioDiscoverItem> discoverItunes(String query) {
        return discoverItunes(query, "VN", 50);
    }

    private List<AudioDiscoverItem> discoverItunes(String query, String country, int limit) {
        String encoded = URLEncoder.encode(query, StandardCharsets.UTF_8);
        String safeCountry = (country == null || country.isBlank()) ? "VN" : country.trim().toUpperCase(Locale.ROOT);
        int safeLimit = Math.min(200, Math.max(1, limit));
        String url = "https://itunes.apple.com/search?country=" + safeCountry
                + "&media=podcast&entity=podcast&limit=" + safeLimit + "&term=" + encoded;
        String json = fetchTextSafe(url, "iTunes Podcast");
        return parseItunesDiscoverJson(json);
    }

    private List<AudioDiscoverItem> discoverInternetArchive(String query) {
        return discoverInternetArchive(query, 50, 1);
    }

    private List<AudioDiscoverItem> discoverInternetArchive(String query, int rows, int page) {
        String encodedQuery = URLEncoder.encode("mediatype:(audio) AND (" + query + ")", StandardCharsets.UTF_8);
        int safeRows = Math.min(200, Math.max(1, rows));
        int safePage = Math.max(1, page);
        String url = "https://archive.org/advancedsearch.php?q=" + encodedQuery
                + "&fl[]=identifier,title,creator,downloads&sort[]=downloads+desc&rows=" + safeRows
                + "&page=" + safePage + "&output=json";
        String json = fetchTextSafe(url, "Internet Archive");
        return parseArchiveDiscoverJson(json);
    }

    List<AudioDiscoverItem> parseItunesDiscoverJson(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = mapper.readTree(json);
            JsonNode results = root.path("results");
            if (!results.isArray()) {
                return List.of();
            }
            List<AudioDiscoverItem> items = new ArrayList<>();
            for (JsonNode node : results) {
                String feedUrl = node.path("feedUrl").asText("").trim();
                if (!isHttpUrl(feedUrl)) {
                    continue;
                }
                String title = cleanText(node.path("collectionName").asText(node.path("trackName").asText("")), 180, "");
                if (title.isBlank()) {
                    continue;
                }
                String author = cleanText(node.path("artistName").asText(""), 120, "");
                String cover = node.path("artworkUrl600").asText("").trim();
                if (!isHttpUrl(cover)) {
                    cover = node.path("artworkUrl100").asText("").trim();
                }
                int count = node.path("trackCount").asInt(0);
                String genre = cleanText(node.path("primaryGenreName").asText("Podcast"), 60, "Podcast");
                String explicitness = node.path("collectionExplicitness")
                        .asText(node.path("trackExplicitness").asText(""));
                boolean explicit = "explicit".equalsIgnoreCase(explicitness.trim());
                items.add(new AudioDiscoverItem(
                        title,
                        author,
                        SOURCE_RSS,
                        feedUrl,
                        isHttpUrl(cover) ? cover : "",
                        Math.max(0, count),
                        genre,
                        explicit
                ));
            }
            return List.copyOf(items);
        } catch (Exception ex) {
            throw new UpstreamException("audio", "Không đọc được dữ liệu tìm kiếm từ iTunes Podcast.", ex);
        }
    }

    List<AudioDiscoverItem> parseArchiveDiscoverJson(String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        try {
            JsonNode root = mapper.readTree(json);
            JsonNode docs = root.path("response").path("docs");
            if (!docs.isArray()) {
                return List.of();
            }
            List<AudioDiscoverItem> items = new ArrayList<>();
            for (JsonNode doc : docs) {
                String identifier = doc.path("identifier").asText("").trim();
                if (!ARCHIVE_ID_PATTERN.matcher(identifier).matches()) {
                    continue;
                }
                String title = cleanText(readStringOrFirstArray(doc.path("title")), 180, identifier);
                String author = cleanText(readStringOrFirstArray(doc.path("creator")), 120, "Internet Archive");
                String cover = "https://archive.org/services/img/" + encodePathSegment(identifier);
                items.add(new AudioDiscoverItem(
                        title,
                        author,
                        SOURCE_ARCHIVE,
                        identifier,
                        cover,
                        0,
                        "Internet Archive"
                ));
            }
            return List.copyOf(items);
        } catch (Exception ex) {
            throw new UpstreamException("audio", "Không đọc được dữ liệu tìm kiếm từ Internet Archive.", ex);
        }
    }

    // ------------------------------------------------------------------ Feed Fetching & Parsing

    public List<AudioEpisode> getChannelEpisodes(AudioChannel channel) {
        List<AudioEpisode> cached = episodesCache.getIfPresent(channel.id());
        if (cached != null) {
            return cached;
        }
        List<AudioEpisode> loaded;
        if (SOURCE_ARCHIVE.equals(channel.sourceType())) {
            String archiveId = normalizeArchiveIdentifier(channel.feedUrl());
            String url = "https://archive.org/metadata/" + encodePathSegment(archiveId);
            String json = fetchTextSafe(url, "Internet Archive");
            loaded = parseArchiveMetadata(channel.id(), archiveId, json);
            if (!loaded.isEmpty() && isHttpUrl(loaded.get(0).coverUrl())) {
                resolvedCoverByChannel.putIfAbsent(channel.id(), loaded.get(0).coverUrl());
            }
        } else {
            String xml = fetchTextSafe(channel.feedUrl(), channel.title());
            RssParseResult parsed = parseRssFeed(channel.id(), xml, channel.coverUrl());
            loaded = parsed.episodes();
            if (isHttpUrl(parsed.channelCover())) {
                resolvedCoverByChannel.put(channel.id(), parsed.channelCover());
            }
        }
        episodesCache.put(channel.id(), loaded);
        return loaded;
    }

    /**
     * Phan tich RSS XML an toan (chong XXE tuyet doi) thanh danh sach tap audio.
     */
    List<AudioEpisode> parseRssXml(String channelId, String xml) {
        return parseRssFeed(channelId, xml).episodes();
    }

    RssParseResult parseRssFeed(String channelId, String xml) {
        return parseRssFeed(channelId, xml, "");
    }

    RssParseResult parseRssFeed(String channelId, String xml, String fallbackChannelCover) {
        if (xml == null || xml.isBlank()) {
            return new RssParseResult(isHttpUrl(fallbackChannelCover) ? fallbackChannelCover.trim() : "", List.of());
        }
        try {
            DocumentBuilder builder = newSecureDocumentBuilder();
            Document doc = builder.parse(new InputSource(new StringReader(xml)));
            Element root = doc.getDocumentElement();
            if (root == null) {
                return new RssParseResult("", List.of());
            }

            Element channelEl = firstDirectChild(root, "channel");
            if (channelEl == null && "channel".equalsIgnoreCase(localName(root))) {
                channelEl = root;
            }
            if (channelEl == null) {
                return new RssParseResult("", List.of());
            }

            String rssCover = extractCoverFromContainer(channelEl);
            String effectiveChannelCover = isHttpUrl(rssCover)
                    ? rssCover
                    : (isHttpUrl(fallbackChannelCover) ? fallbackChannelCover.trim() : "");
            boolean channelExplicit = parseExplicitFlag(childText(channelEl, "explicit"));

            List<AudioEpisode> episodes = new ArrayList<>();
            Set<String> seenKeys = new HashSet<>();
            NodeList children = channelEl.getChildNodes();
            for (int i = 0; i < children.getLength() && episodes.size() < MAX_EPISODES_PER_CHANNEL; i++) {
                Node node = children.item(i);
                if (node.getNodeType() != Node.ELEMENT_NODE) {
                    continue;
                }
                Element el = (Element) node;
                if (!"item".equalsIgnoreCase(localName(el))) {
                    continue;
                }
                AudioEpisode ep = parseRssItem(channelId, el, effectiveChannelCover, channelExplicit);
                if (ep == null) {
                    continue;
                }
                String normUrl = normalizeAudioUrl(ep.audioUrl());
                String normTitle = normalizeEpisodeTitle(ep.title());
                String dedupKey = normTitle + "|" + normUrl;
                if (seenKeys.add(normUrl) && seenKeys.add(dedupKey)) {
                    episodes.add(ep);
                }
            }
            return new RssParseResult(effectiveChannelCover, List.copyOf(episodes));
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            String msg = ex.getMessage() != null ? ex.getMessage() : "";
            if (msg.contains("DOCTYPE") || msg.contains("disallow-doctype-decl")) {
                throw new IllegalArgumentException("RSS XML chứa DOCTYPE bị chặn để phòng chống XXE.", ex);
            }
            throw new IllegalArgumentException("RSS XML không đúng định dạng hoặc bị lỗi cú pháp.", ex);
        }
    }

    /**
     * Phan tich JSON tu {@code https://archive.org/metadata/{id}} thanh danh sach tap audio MP3/M4A/OGG.
     */
    List<AudioEpisode> parseArchiveMetadata(String channelId, String identifier, String json) {
        if (json == null || json.isBlank()) {
            return List.of();
        }
        String cleanArchiveId = normalizeArchiveIdentifier(identifier);
        try {
            JsonNode root = mapper.readTree(json);
            JsonNode filesNode = root.path("files");
            if (!filesNode.isArray()) {
                return List.of();
            }

            JsonNode metaNode = root.path("metadata");
            String defaultDate = cleanText(
                    metaNode.path("publicdate").asText(metaNode.path("date").asText("")),
                    64, ""
            );
            String coverUrl = "https://archive.org/services/img/" + encodePathSegment(cleanArchiveId);

            // Thu thap cac stem co ban goc ("original") de tranh trung lap ban phai sinh ("derivative")
            Set<String> originalStems = new HashSet<>();
            for (JsonNode fileNode : filesNode) {
                String name = fileNode.path("name").asText("").trim();
                String source = fileNode.path("source").asText("").trim();
                if (isSupportedAudioFile(name) && "original".equalsIgnoreCase(source)) {
                    originalStems.add(fileStem(name));
                }
            }

            List<ArchiveTrack> tracks = new ArrayList<>();
            Set<String> seenFileNames = new HashSet<>();
            for (JsonNode fileNode : filesNode) {
                String name = fileNode.path("name").asText("").trim();
                if (!isSupportedAudioFile(name) || isArchiveSkippedFile(name, fileNode)) {
                    continue;
                }
                String source = fileNode.path("source").asText("").trim();
                if ("derivative".equalsIgnoreCase(source) && originalStems.contains(fileStem(name))) {
                    continue;
                }
                if (!seenFileNames.add(name.toLowerCase(Locale.ROOT))) {
                    continue;
                }

                String encodedPath = encodeArchiveFilePath(name);
                if (encodedPath.isBlank()) {
                    continue;
                }
                String audioUrl = "https://archive.org/download/"
                        + encodePathSegment(cleanArchiveId) + "/" + encodedPath;
                String rawTitle = fileNode.path("title").asText("").trim();
                String title = !rawTitle.isBlank()
                        ? cleanText(rawTitle, 200, name)
                        : humanizeFileName(name);
                String duration = formatDuration(fileNode.path("length").asText(""));
                String pubDate = cleanText(fileNode.path("mtime").asText(""), 64, defaultDate);
                int trackOrder = parseTrackOrder(fileNode.path("track").asText(""));
                String epId = stableEpisodeId(channelId, name);
                AudioEpisode ep = new AudioEpisode(
                        epId,
                        channelId,
                        title,
                        "",
                        audioUrl,
                        duration,
                        pubDate,
                        coverUrl
                );
                tracks.add(new ArchiveTrack(trackOrder, name.toLowerCase(Locale.ROOT), ep));
            }

            tracks.sort(Comparator.comparingInt(ArchiveTrack::trackOrder).thenComparing(ArchiveTrack::sortName));
            return tracks.stream()
                    .limit(MAX_EPISODES_PER_CHANNEL)
                    .map(ArchiveTrack::episode)
                    .toList();
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalArgumentException("Dữ liệu metadata Internet Archive không hợp lệ.", ex);
        }
    }

    // ------------------------------------------------------------------ Helpers noi bo

    private static Set<String> hiddenCategoryIds(AudioPersistedState snap) {
        Set<String> hidden = new HashSet<>();
        for (AudioCategory cat : snap.categories()) {
            if (cat.hidden()) {
                hidden.add(cat.id());
            }
        }
        return hidden;
    }

    private List<AudioChannel> visibleChannels(AudioPersistedState snap, Set<String> hiddenCatIds) {
        return snap.channels().stream()
                .filter(ch -> !ch.hidden() && !hiddenCatIds.contains(ch.categoryId()))
                .sorted(Comparator.comparingInt(AudioChannel::order).thenComparing(AudioChannel::title))
                .map(this::enrichChannelCover)
                .toList();
    }

    private long resolveTotalUniqueEpisodes(AudioPersistedState snap,
                                            List<AudioChannel> visibleChannels,
                                            Set<String> hiddenEpisodeIds) {
        List<IndexedEpisode> idx = this.deduplicatedIndex;
        if (!idx.isEmpty()) {
            Set<String> visibleIds = new HashSet<>();
            for (AudioChannel ch : visibleChannels) {
                visibleIds.add(ch.id());
            }
            long count = 0;
            for (IndexedEpisode entry : idx) {
                AudioEpisode ep = entry.episode();
                if (visibleIds.contains(ep.channelId()) && !hiddenEpisodeIds.contains(ep.id())) {
                    count++;
                }
            }
            return count;
        }
        // Khi chua co chi muc trong bo nho, tinh tu cache neu co hoac cong uoc luong da luu
        List<IndexedEpisode> fromCache = rebuildIndexFromCache(snap);
        if (!fromCache.isEmpty()) {
            return fromCache.size();
        }
        long hintSum = 0;
        for (AudioChannel ch : visibleChannels) {
            hintSum += Math.max(0L, ch.episodeCountHint());
        }
        return hintSum;
    }

    private boolean needsLazyLoadForQuery(AudioPersistedState snap,
                                          List<AudioChannel> visibleChannels,
                                          String categoryId,
                                          String channelId) {
        if (this.deduplicatedIndex.isEmpty()) {
            return true;
        }
        String cleanChannelId = channelId != null ? channelId.trim() : "";
        if (!cleanChannelId.isEmpty()) {
            return episodesCache.getIfPresent(cleanChannelId) == null;
        }
        String resolvedCatId = resolveCategoryFilterId(snap, categoryId);
        if (!resolvedCatId.isEmpty()) {
            boolean hasCategoryChannel = false;
            for (AudioChannel ch : visibleChannels) {
                if (resolvedCatId.equals(ch.categoryId())) {
                    hasCategoryChannel = true;
                    if (episodesCache.getIfPresent(ch.id()) != null) {
                        return false;
                    }
                }
            }
            return hasCategoryChannel;
        }
        return false;
    }

    private void ensureIndexReadyForQuery(AudioPersistedState snap,
                                          List<AudioChannel> visibleChannels,
                                          Set<String> hiddenEpisodeIds,
                                          String categoryId,
                                          String channelId) {
        String resolvedCatId = resolveCategoryFilterId(snap, categoryId);
        String cleanChannelId = channelId != null ? channelId.trim() : "";
        List<AudioChannel> subset = new ArrayList<>();
        for (AudioChannel ch : visibleChannels) {
            if (!cleanChannelId.isEmpty() && !cleanChannelId.equals(ch.id())) {
                continue;
            }
            if (!resolvedCatId.isEmpty() && !resolvedCatId.equals(ch.categoryId())) {
                continue;
            }
            if (episodesCache.getIfPresent(ch.id()) == null) {
                subset.add(ch);
            }
            if (cleanChannelId.isEmpty() && subset.size() >= 6) {
                break;
            }
        }
        for (AudioChannel ch : subset) {
            try {
                getChannelEpisodes(ch);
            } catch (RuntimeException ex) {
                log.debug("Bo qua loi nap nhanh kenh {}: {}", ch.id(), ex.getMessage());
            }
        }
        rebuildIndexFromCache(snap);
    }

    private List<IndexedEpisode> rebuildIndexFromCache(AudioPersistedState snap) {
        Set<String> hiddenCatIds = hiddenCategoryIds(snap);
        List<AudioChannel> visible = visibleChannels(snap, hiddenCatIds);
        Set<String> hiddenEpisodeIds = Set.copyOf(snap.hiddenEpisodeIds());

        Map<String, List<AudioEpisode>> byChannel = new HashMap<>();
        for (AudioChannel ch : visible) {
            List<AudioEpisode> cached = episodesCache.getIfPresent(ch.id());
            if (cached != null && !cached.isEmpty()) {
                byChannel.put(ch.id(), cached);
            }
        }
        if (byChannel.isEmpty()) {
            this.deduplicatedIndex = List.of();
            return List.of();
        }
        List<IndexedEpisode> built = deduplicateAndIndex(visible, byChannel, hiddenEpisodeIds);
        this.deduplicatedIndex = built;
        return built;
    }

    List<IndexedEpisode> deduplicateAndIndex(List<AudioChannel> visibleChannels,
                                             Map<String, List<AudioEpisode>> episodesByChannel,
                                             Set<String> hiddenEpisodeIds) {
        List<IndexedEpisode> unique = new ArrayList<>();
        Set<String> seenUrls = new HashSet<>();
        Set<String> seenTitleUrls = new HashSet<>();
        Set<String> seenChannelTitles = new HashSet<>();

        int seq = 0;
        for (AudioChannel ch : visibleChannels) {
            List<AudioEpisode> eps = episodesByChannel.get(ch.id());
            if (eps == null || eps.isEmpty()) {
                continue;
            }
            for (AudioEpisode ep : eps) {
                if (ep == null || hiddenEpisodeIds.contains(ep.id()) || !isHttpUrl(ep.audioUrl())) {
                    continue;
                }
                String normUrl = normalizeAudioUrl(ep.audioUrl());
                String normTitle = normalizeEpisodeTitle(ep.title());
                String titleUrlKey = normTitle + "|" + normUrl;
                String chTitleDurKey = ch.id() + "|" + normTitle + "|" + cleanText(ep.duration(), 32, "");

                if (!seenUrls.add(normUrl)) {
                    continue;
                }
                if (!seenTitleUrls.add(titleUrlKey)) {
                    continue;
                }
                if (!normTitle.isBlank() && !seenChannelTitles.add(chTitleDurKey)) {
                    continue;
                }

                AudioEpisode enriched = enrichEpisodeMetadata(ep, ch);
                long epoch = parsePublishedEpoch(enriched.publishedAt());
                String searchBlob = normalizeForSearch(
                        enriched.title() + " " + enriched.channelTitle() + " " + enriched.description());
                unique.add(new IndexedEpisode(enriched, epoch, seq++, searchBlob));
            }
        }

        unique.sort(Comparator.comparingLong(IndexedEpisode::publishedEpochSec).reversed()
                .thenComparingInt(IndexedEpisode::sequence));
        return List.copyOf(unique);
    }

    private Map<String, ChannelSyncOutcome> fetchChannelsConcurrently(List<AudioChannel> targets) {
        if (targets.isEmpty()) {
            return Map.of();
        }
        Map<String, ChannelSyncOutcome> outcomes = new ConcurrentHashMap<>();
        int poolSize = Math.min(SYNC_WORKERS, targets.size());
        ExecutorService pool = Executors.newFixedThreadPool(poolSize, r -> {
            Thread t = new Thread(r, "audio-sync-worker");
            t.setDaemon(true);
            return t;
        });
        try {
            List<Callable<Void>> tasks = new ArrayList<>(targets.size());
            for (AudioChannel ch : targets) {
                tasks.add(() -> {
                    outcomes.put(ch.id(), syncSingleChannel(ch));
                    return null;
                });
            }
            List<Future<Void>> futures = pool.invokeAll(tasks, 8, TimeUnit.MINUTES);
            for (Future<Void> f : futures) {
                if (!f.isCancelled()) {
                    try {
                        f.get();
                    } catch (Exception ignored) {
                    }
                }
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        } finally {
            pool.shutdownNow();
        }
        return outcomes;
    }

    private ChannelSyncOutcome syncSingleChannel(AudioChannel channel) {
        try {
            if (SOURCE_ARCHIVE.equals(channel.sourceType())) {
                String archiveId = normalizeArchiveIdentifier(channel.feedUrl());
                String url = "https://archive.org/metadata/" + encodePathSegment(archiveId);
                String json = fetchTextSafe(url, "Internet Archive");
                List<AudioEpisode> eps = parseArchiveMetadata(channel.id(), archiveId, json);
                String archiveCover = "https://archive.org/services/img/" + encodePathSegment(archiveId);
                String cover = isHttpUrl(channel.coverUrl()) ? channel.coverUrl() : archiveCover;
                return new ChannelSyncOutcome(true, cover, eps);
            }

            String xml = fetchTextSafe(channel.feedUrl(), channel.title());
            RssParseResult parsed = parseRssFeed(channel.id(), xml, channel.coverUrl());
            String cover = parsed.channelCover();
            if (!isHttpUrl(cover)) {
                cover = lookupItunesCoverFallback(channel);
            }
            return new ChannelSyncOutcome(true, cover, parsed.episodes());
        } catch (Exception ex) {
            log.warn("Dong bo kenh '{}' ({}) that bai: {}", channel.id(), channel.feedUrl(), ex.getMessage());
            return new ChannelSyncOutcome(false, channel.coverUrl(), List.of());
        }
    }

    private String lookupItunesCoverFallback(AudioChannel channel) {
        if (channel.title() == null || channel.title().isBlank()) {
            return "";
        }
        try {
            List<AudioDiscoverItem> items = discoverItunes(channel.title());
            String normTargetFeed = normalizeAudioUrl(channel.feedUrl());
            for (AudioDiscoverItem item : items) {
                if (isHttpUrl(item.coverUrl()) && normalizeAudioUrl(item.feedUrl()).equals(normTargetFeed)) {
                    return item.coverUrl();
                }
            }
            for (AudioDiscoverItem item : items) {
                if (isHttpUrl(item.coverUrl())) {
                    return item.coverUrl();
                }
            }
        } catch (Exception ex) {
            log.debug("Khong tim thay anh bia iTunes cho kenh {}: {}", channel.id(), ex.getMessage());
        }
        return "";
    }

    private int mergeAutoDiscoveredChannels(AudioPersistedState snap, List<AudioChannel> workingChannels) {
        Set<String> existingIds = new HashSet<>();
        Set<String> existingFeeds = new HashSet<>();
        int maxOrder = 0;
        for (AudioChannel ch : workingChannels) {
            existingIds.add(ch.id());
            existingFeeds.add(normalizeAudioUrl(ch.feedUrl()));
            maxOrder = Math.max(maxOrder, ch.order());
        }

        int added = 0;
        String now = Instant.now().toString();
        for (DiscoverSeedQuery seed : DISCOVER_SEED_QUERIES) {
            if (workingChannels.size() >= MAX_AUTO_DISCOVER_CHANNELS) {
                break;
            }
            AudioCategory seedCat = findCategory(snap, seed.categoryId());
            if (seedCat == null || (CAT_AUDIO_18.equals(seedCat.id()) && seedCat.hidden())) {
                continue;
            }
            try {
                List<AudioDiscoverItem> found = SOURCE_ARCHIVE.equals(seed.source())
                        ? discoverInternetArchive(seed.query(), seed.limit(), seed.page())
                        : discoverItunes(seed.query(), seed.country(), seed.limit());
                for (AudioDiscoverItem item : found) {
                    if (workingChannels.size() >= MAX_AUTO_DISCOVER_CHANNELS) {
                        break;
                    }
                    if (isBlockedSpamTitle(item.title())) {
                        continue;
                    }
                    if (SOURCE_RSS.equals(item.sourceType()) && item.episodeCount() > 0 && item.episodeCount() < 5) {
                        continue;
                    }
                    String assignedCat = AudioCategoryClassifier.classifyCategory(
                            item.title(),
                            item.author(),
                            "",
                            item.genre(),
                            item.explicit(),
                            seed.categoryId()
                    );
                    if (findCategory(snap, assignedCat) == null) {
                        assignedCat = CAT_AUDIO_18.equals(seed.categoryId()) ? CAT_PHAT_TRIEN : seed.categoryId();
                    }
                    AudioCategory targetCat = findCategory(snap, assignedCat);
                    if (targetCat == null) {
                        continue;
                    }
                    // Khong tu dong nhoi kenh tieng Anh / khong phai tieng Viet vao muc audio-18
                    if (CAT_AUDIO_18.equals(assignedCat)
                            && (targetCat.hidden() || !isLikelyVietnameseAudio(item.title(), item.author()))) {
                        continue;
                    }
                    String normFeed = SOURCE_ARCHIVE.equals(item.sourceType())
                            ? item.feedUrl().trim().toLowerCase(Locale.ROOT)
                            : normalizeAudioUrl(item.feedUrl());
                    if (normFeed.isBlank() || !existingFeeds.add(normFeed)) {
                        continue;
                    }
                    String baseId = toSlug(item.title());
                    if (baseId.isBlank()) {
                        continue;
                    }
                    String candidateId = baseId;
                    int suffix = 2;
                    while (existingIds.contains(candidateId)) {
                        candidateId = baseId + "-" + suffix++;
                    }
                    existingIds.add(candidateId);
                    workingChannels.add(new AudioChannel(
                            candidateId,
                            assignedCat,
                            item.title(),
                            item.author(),
                            "",
                            item.sourceType(),
                            item.feedUrl(),
                            isHttpUrl(item.coverUrl()) ? item.coverUrl() : "",
                            false,
                            ++maxOrder,
                            Math.max(0L, item.episodeCount()),
                            now,
                            false
                    ));
                    added++;
                }
            } catch (Exception ex) {
                log.debug("Bo qua loi auto-discover '{}' ({}): {}", seed.query(), seed.source(), ex.getMessage());
            }
        }
        return added;
    }

    private List<AudioEpisode> prepareSyncedEpisodes(List<AudioEpisode> episodes,
                                                     AudioChannel channel,
                                                     String channelCover) {
        if (episodes == null || episodes.isEmpty()) {
            return List.of();
        }
        List<AudioEpisode> updated = new ArrayList<>(episodes.size());
        for (AudioEpisode ep : episodes) {
            String cover = isHttpUrl(ep.coverUrl()) ? ep.coverUrl() : cleanText(channelCover, 600, "");
            String chTitle = !ep.channelTitle().isBlank() ? ep.channelTitle() : channel.title();
            String catId = !ep.categoryId().isBlank() ? ep.categoryId() : channel.categoryId();
            boolean explicit = ep.explicit() || CAT_AUDIO_18.equals(catId);
            long playCount = getEpisodePlayCount(ep.id());
            updated.add(new AudioEpisode(
                    ep.id(), ep.channelId(), ep.title(), ep.description(), ep.audioUrl(),
                    ep.duration(), ep.publishedAt(), cover, chTitle, catId, playCount, explicit
            ));
        }
        return List.copyOf(updated);
    }

    private AudioEpisode enrichEpisodeMetadata(AudioEpisode ep, AudioChannel channel) {
        String cover = isHttpUrl(ep.coverUrl()) ? ep.coverUrl() : cleanText(channel.coverUrl(), 600, "");
        String chTitle = !ep.channelTitle().isBlank() ? ep.channelTitle() : channel.title();
        String catId = !ep.categoryId().isBlank() ? ep.categoryId() : channel.categoryId();
        boolean explicit = ep.explicit() || CAT_AUDIO_18.equals(catId);
        long playCount = getEpisodePlayCount(ep.id());
        return new AudioEpisode(
                ep.id(), ep.channelId(), ep.title(), ep.description(), ep.audioUrl(),
                ep.duration(), ep.publishedAt(), cover, chTitle, catId, playCount, explicit
        );
    }

    private AudioEpisode withLivePlayCount(AudioEpisode ep) {
        long playCount = getEpisodePlayCount(ep.id());
        if (playCount == ep.playCount()) {
            return ep;
        }
        return new AudioEpisode(
                ep.id(), ep.channelId(), ep.title(), ep.description(), ep.audioUrl(),
                ep.duration(), ep.publishedAt(), ep.coverUrl(), ep.channelTitle(),
                ep.categoryId(), playCount, ep.explicit()
        );
    }

    private long getEpisodePlayCount(String episodeId) {
        if (episodeId == null || episodeId.isBlank()) {
            return 0L;
        }
        return episodePlayCounts.getOrDefault(episodeId, 0L);
    }

    private static boolean isChannelFeatured(AudioChannel channel) {
        return channel != null && channel.featured();
    }

    private List<AudioEpisode> buildPopularEpisodes(List<AudioChannel> visibleChannels,
                                                    Set<String> hiddenEpisodeIds,
                                                    List<AudioEpisode> fallbackPreview) {
        if (visibleChannels.isEmpty()) {
            return List.of();
        }
        Map<String, AudioChannel> visibleById = new HashMap<>();
        for (AudioChannel ch : visibleChannels) {
            visibleById.put(ch.id(), ch);
        }

        List<IndexedEpisode> idx = this.deduplicatedIndex;
        if (idx.isEmpty()) {
            idx = rebuildIndexFromCache(this.state);
        }
        if (idx.isEmpty()) {
            return fallbackPreview.stream()
                    .limit(MAX_HUB_POPULAR)
                    .map(this::withLivePlayCount)
                    .toList();
        }

        List<IndexedEpisode> visibleEntries = new ArrayList<>();
        for (IndexedEpisode entry : idx) {
            AudioEpisode ep = entry.episode();
            if (visibleById.containsKey(ep.channelId()) && !hiddenEpisodeIds.contains(ep.id())) {
                visibleEntries.add(entry);
            }
        }
        if (visibleEntries.isEmpty()) {
            return List.of();
        }

        List<AudioEpisode> popular = new ArrayList<>(MAX_HUB_POPULAR);
        Set<String> addedIds = new HashSet<>();
        Set<String> addedUrls = new HashSet<>();

        // Uu tien 1: cac tap da co luot nghe (playCount > 0), sap xep theo playCount giam dan
        List<IndexedEpisode> played = new ArrayList<>();
        for (IndexedEpisode entry : visibleEntries) {
            if (getEpisodePlayCount(entry.episode().id()) > 0) {
                played.add(entry);
            }
        }
        played.sort((a, b) -> {
            int cmp = Long.compare(getEpisodePlayCount(b.episode().id()), getEpisodePlayCount(a.episode().id()));
            if (cmp != 0) {
                return cmp;
            }
            boolean featA = isChannelFeatured(visibleById.get(a.episode().channelId()));
            boolean featB = isChannelFeatured(visibleById.get(b.episode().channelId()));
            cmp = Boolean.compare(featB, featA);
            return cmp != 0 ? cmp : Long.compare(b.publishedEpochSec(), a.publishedEpochSec());
        });
        for (IndexedEpisode entry : played) {
            if (popular.size() >= MAX_HUB_POPULAR) {
                break;
            }
            AudioEpisode ep = withLivePlayCount(entry.episode());
            String normUrl = normalizeAudioUrl(ep.audioUrl());
            if (addedIds.add(ep.id()) && addedUrls.add(normUrl)) {
                popular.add(ep);
            }
        }

        // Uu tien 2: moi kenh featured dong gop 1-2 tap moi nhat de da dang chu de
        if (popular.size() < MAX_HUB_POPULAR) {
            Map<String, Integer> perChannelPicked = new HashMap<>();
            for (IndexedEpisode entry : visibleEntries) {
                if (popular.size() >= MAX_HUB_POPULAR) {
                    break;
                }
                AudioChannel ch = visibleById.get(entry.episode().channelId());
                if (!isChannelFeatured(ch)) {
                    continue;
                }
                int picked = perChannelPicked.getOrDefault(ch.id(), 0);
                if (picked >= 2) {
                    continue;
                }
                AudioEpisode ep = withLivePlayCount(entry.episode());
                String normUrl = normalizeAudioUrl(ep.audioUrl());
                if (addedIds.add(ep.id()) && addedUrls.add(normUrl)) {
                    popular.add(ep);
                    perChannelPicked.put(ch.id(), picked + 1);
                }
            }
        }

        // Uu tien 3: dai dien theo cac danh muc/kenh nhieu tap neu van chua du 18 tap
        if (popular.size() < MAX_HUB_POPULAR) {
            Set<String> coveredCats = new HashSet<>();
            for (AudioEpisode ep : popular) {
                coveredCats.add(ep.categoryId());
            }
            for (IndexedEpisode entry : visibleEntries) {
                if (popular.size() >= MAX_HUB_POPULAR) {
                    break;
                }
                AudioEpisode ep = withLivePlayCount(entry.episode());
                if (coveredCats.contains(ep.categoryId())) {
                    continue;
                }
                String normUrl = normalizeAudioUrl(ep.audioUrl());
                if (addedIds.add(ep.id()) && addedUrls.add(normUrl)) {
                    popular.add(ep);
                    coveredCats.add(ep.categoryId());
                }
            }
        }

        if (popular.size() < MAX_HUB_POPULAR) {
            for (IndexedEpisode entry : visibleEntries) {
                if (popular.size() >= MAX_HUB_POPULAR) {
                    break;
                }
                AudioEpisode ep = withLivePlayCount(entry.episode());
                String normUrl = normalizeAudioUrl(ep.audioUrl());
                if (addedIds.add(ep.id()) && addedUrls.add(normUrl)) {
                    popular.add(ep);
                }
            }
        }

        return List.copyOf(popular);
    }

    private AudioEpisode findVisibleEpisode(String episodeId) {
        AudioPersistedState snap = this.state;
        Set<String> hiddenEpisodeIds = Set.copyOf(snap.hiddenEpisodeIds());
        if (hiddenEpisodeIds.contains(episodeId)) {
            return null;
        }
        Set<String> hiddenCats = hiddenCategoryIds(snap);
        Set<String> visibleChannelIds = new HashSet<>();
        for (AudioChannel ch : visibleChannels(snap, hiddenCats)) {
            visibleChannelIds.add(ch.id());
        }

        for (IndexedEpisode entry : this.deduplicatedIndex) {
            AudioEpisode ep = entry.episode();
            if (episodeId.equals(ep.id()) && visibleChannelIds.contains(ep.channelId())) {
                return ep;
            }
        }
        for (String channelId : visibleChannelIds) {
            List<AudioEpisode> cached = episodesCache.getIfPresent(channelId);
            if (cached == null) {
                continue;
            }
            for (AudioEpisode ep : cached) {
                if (episodeId.equals(ep.id())) {
                    return ep;
                }
            }
        }
        return null;
    }

    private List<AudioEpisode> buildLatestPreview(List<AudioChannel> visibleChannels, Set<String> hiddenEpisodeIds) {
        if (visibleChannels.isEmpty()) {
            return List.of();
        }
        List<AudioEpisode> collected = new ArrayList<>();
        Set<String> seenIds = new HashSet<>();
        Set<String> seenUrls = new HashSet<>();

        // Uu tien lay tu cache san co truoc de /hub phan hoi nhanh
        for (AudioChannel ch : visibleChannels) {
            List<AudioEpisode> cached = episodesCache.getIfPresent(ch.id());
            if (cached != null) {
                for (AudioEpisode ep : cached) {
                    String normUrl = normalizeAudioUrl(ep.audioUrl());
                    if (!hiddenEpisodeIds.contains(ep.id()) && seenIds.add(ep.id()) && seenUrls.add(normUrl)) {
                        collected.add(enrichEpisodeMetadata(ep, ch));
                        break;
                    }
                }
            }
            if (collected.size() >= MAX_HUB_PREVIEW) {
                return List.copyOf(collected);
            }
        }

        // Neu cache chua co gi, thu tai nhanh toi da 2 kenh dau tien (bo qua neu mang loi)
        if (collected.isEmpty()) {
            int attempts = 0;
            for (AudioChannel ch : visibleChannels) {
                if (attempts >= 2 || collected.size() >= MAX_HUB_PREVIEW) {
                    break;
                }
                attempts++;
                try {
                    List<AudioEpisode> eps = getChannelEpisodes(ch);
                    for (AudioEpisode ep : eps) {
                        String normUrl = normalizeAudioUrl(ep.audioUrl());
                        if (!hiddenEpisodeIds.contains(ep.id()) && seenIds.add(ep.id()) && seenUrls.add(normUrl)) {
                            collected.add(enrichEpisodeMetadata(ep, ch));
                            if (collected.size() >= MAX_HUB_PREVIEW) {
                                break;
                            }
                        }
                    }
                } catch (RuntimeException ex) {
                    log.debug("Bo qua loi tai preview kenh {}: {}", ch.id(), ex.getMessage());
                }
            }
        }
        return List.copyOf(collected);
    }

    private AudioChannel enrichChannelFirstEpisode(AudioChannel channel, Set<String> hiddenEpisodeIds) {
        List<AudioEpisode> cached = episodesCache.getIfPresent(channel.id());
        if (cached == null || cached.isEmpty()) {
            return channel;
        }
        for (AudioEpisode ep : cached) {
            if (ep != null && !hiddenEpisodeIds.contains(ep.id()) && isHttpUrl(ep.audioUrl())) {
                return channel.withFirstEpisode(enrichEpisodeMetadata(ep, channel));
            }
        }
        return channel;
    }

    private AudioChannel enrichChannelCover(AudioChannel channel) {
        if (channel.coverUrl() != null && !channel.coverUrl().isBlank()) {
            return channel;
        }
        String cachedCover = resolvedCoverByChannel.get(channel.id());
        if (cachedCover != null && !cachedCover.isBlank()) {
            return new AudioChannel(
                    channel.id(), channel.categoryId(), channel.title(), channel.author(),
                    channel.description(), channel.sourceType(), channel.feedUrl(), cachedCover,
                    channel.hidden(), channel.order(), channel.episodeCountHint(), channel.updatedAt(),
                    channel.featured()
            );
        }
        return channel;
    }

    String fetchTextSafe(String rawUrl, String sourceLabel) {
        URI currentUri = OutboundUrlGuard.requirePublicHttpUrl(rawUrl);
        int maxAttempts = 2;
        for (int attempt = 1; attempt <= maxAttempts; attempt++) {
            try {
                HttpResponse<InputStream> resp = sendFollowingSafeRedirects(currentUri, MAX_REDIRECTS);
                try (InputStream bodyStream = resp.body()) {
                    int status = resp.statusCode();
                    if (status < 200 || status >= 300) {
                        throw new UpstreamException("audio",
                                "Nguồn '" + sourceLabel + "' phản hồi mã lỗi HTTP " + status + ".");
                    }
                    byte[] bytes = readLimited(bodyStream, MAX_REMOTE_BYTES);
                    return new String(bytes, StandardCharsets.UTF_8);
                }
            } catch (UpstreamException | IllegalArgumentException ex) {
                throw ex;
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new UpstreamException("audio", "Kết nối tới '" + sourceLabel + "' bị gián đoạn.", ex);
            } catch (Exception ex) {
                if (attempt < maxAttempts) {
                    try {
                        Thread.sleep(250L);
                    } catch (InterruptedException ie) {
                        Thread.currentThread().interrupt();
                        throw new UpstreamException("audio", "Kết nối tới '" + sourceLabel + "' bị gián đoạn.", ie);
                    }
                    continue;
                }
                throw UpstreamException.network("audio", sourceLabel, ex);
            }
        }
        throw new UpstreamException("audio", "Không thể kết nối tới '" + sourceLabel + "'.");
    }

    private HttpResponse<InputStream> sendFollowingSafeRedirects(URI uri, int hopsLeft)
            throws IOException, InterruptedException {
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(READ_TIMEOUT)
                .header("User-Agent", USER_AGENT)
                .header("Accept", "application/rss+xml, application/xml, text/xml, application/json, */*")
                .GET()
                .build();
        HttpResponse<InputStream> resp = httpClient.send(req, HttpResponse.BodyHandlers.ofInputStream());
        int code = resp.statusCode();
        if (hopsLeft > 0 && code >= 300 && code < 400) {
            resp.body().close();
            String location = resp.headers().firstValue("Location").orElse(null);
            if (location != null && !location.isBlank()) {
                URI nextUri = OutboundUrlGuard.requirePublicHttpUrl(uri.resolve(location.trim()).toString());
                return sendFollowingSafeRedirects(nextUri, hopsLeft - 1);
            }
        }
        return resp;
    }

    private static byte[] readLimited(InputStream in, int maxBytes) throws IOException {
        if (in == null) {
            return new byte[0];
        }
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int total = 0;
        int read;
        while ((read = in.read(buf)) != -1) {
            total += read;
            if (total > maxBytes) {
                throw new UpstreamException("audio", "Phản hồi từ nguồn ngoài vượt quá giới hạn kích thước cho phép.");
            }
            out.write(buf, 0, read);
        }
        return out.toByteArray();
    }

    private static DocumentBuilder newSecureDocumentBuilder() throws ParserConfigurationException {
        DocumentBuilderFactory dbf = DocumentBuilderFactory.newInstance();
        dbf.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        dbf.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        dbf.setFeature("http://xml.org/sax/features/external-general-entities", false);
        dbf.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
        dbf.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
        dbf.setXIncludeAware(false);
        dbf.setExpandEntityReferences(false);
        dbf.setNamespaceAware(true);
        return dbf.newDocumentBuilder();
    }

    private static AudioEpisode parseRssItem(String channelId,
                                             Element item,
                                             String channelCover,
                                             boolean channelExplicit) {
        String audioUrl = extractAudioUrlFromItem(item);
        if (!isHttpUrl(audioUrl)) {
            return null;
        }
        String rawTitle = childText(item, "title");
        String title = cleanText(stripHtml(rawTitle), 200, "Tập không tiêu đề");
        String rawDesc = firstNonBlank(
                childText(item, "summary"),
                childText(item, "description"),
                childText(item, "encoded")
        );
        String description = cleanText(stripHtml(rawDesc), 600, "");
        String duration = formatDuration(childText(item, "duration"));
        String pubDate = cleanText(childText(item, "pubDate"), 64, "");
        String itemCover = extractCoverFromContainer(item);
        String coverUrl = isHttpUrl(itemCover) ? itemCover : (isHttpUrl(channelCover) ? channelCover : "");
        String guid = childText(item, "guid");
        String epId = stableEpisodeId(channelId, !guid.isBlank() ? guid : audioUrl);
        String itemExplicitRaw = childText(item, "explicit");
        boolean explicit = itemExplicitRaw.isBlank() ? channelExplicit : parseExplicitFlag(itemExplicitRaw);
        return new AudioEpisode(epId, channelId, title, description, audioUrl, duration, pubDate, coverUrl, "", "", 0L, explicit);
    }

    private static boolean parseExplicitFlag(String raw) {
        if (raw == null || raw.isBlank()) {
            return false;
        }
        String val = raw.trim().toLowerCase(Locale.ROOT);
        return "yes".equals(val) || "true".equals(val) || "1".equals(val) || "explicit".equals(val);
    }

    private static String extractAudioUrlFromItem(Element item) {
        NodeList children = item.getChildNodes();
        String fallbackMediaUrl = "";
        for (int i = 0; i < children.getLength(); i++) {
            Node node = children.item(i);
            if (node.getNodeType() != Node.ELEMENT_NODE) {
                continue;
            }
            Element el = (Element) node;
            String name = localName(el);
            if ("enclosure".equalsIgnoreCase(name)) {
                String url = el.getAttribute("url").trim();
                String type = el.getAttribute("type").trim().toLowerCase(Locale.ROOT);
                if (isHttpUrl(url)) {
                    if (type.isEmpty() || type.startsWith("audio/") || type.contains("mpeg") || type.contains("mp4")) {
                        return url;
                    }
                    if (fallbackMediaUrl.isEmpty()) {
                        fallbackMediaUrl = url;
                    }
                }
            } else if ("content".equalsIgnoreCase(name)) {
                String url = el.getAttribute("url").trim();
                String type = el.getAttribute("type").trim().toLowerCase(Locale.ROOT);
                if (isHttpUrl(url) && (type.startsWith("audio/") || isSupportedAudioFile(url)) && fallbackMediaUrl.isEmpty()) {
                    fallbackMediaUrl = url;
                }
            }
        }
        return fallbackMediaUrl;
    }

    private static String extractCoverFromContainer(Element container) {
        NodeList children = container.getChildNodes();
        String fallbackNestedImage = "";
        String fallbackMediaImage = "";
        for (int i = 0; i < children.getLength(); i++) {
            Node node = children.item(i);
            if (node.getNodeType() != Node.ELEMENT_NODE) {
                continue;
            }
            Element el = (Element) node;
            String name = localName(el);
            if ("image".equalsIgnoreCase(name)) {
                String href = el.getAttribute("href").trim();
                if (isHttpUrl(href)) {
                    return href;
                }
                if (fallbackNestedImage.isEmpty()) {
                    String nestedUrl = childText(el, "url").trim();
                    if (isHttpUrl(nestedUrl)) {
                        fallbackNestedImage = nestedUrl;
                    }
                }
            } else if ("thumbnail".equalsIgnoreCase(name) && fallbackMediaImage.isEmpty()) {
                String url = el.getAttribute("url").trim();
                if (isHttpUrl(url)) {
                    fallbackMediaImage = url;
                }
            } else if ("content".equalsIgnoreCase(name) && fallbackMediaImage.isEmpty()) {
                String medium = el.getAttribute("medium").trim();
                String url = el.getAttribute("url").trim();
                if ("image".equalsIgnoreCase(medium) && isHttpUrl(url)) {
                    fallbackMediaImage = url;
                }
            }
        }
        return !fallbackNestedImage.isEmpty() ? fallbackNestedImage : fallbackMediaImage;
    }

    private static Element firstDirectChild(Element parent, String targetLocalName) {
        NodeList children = parent.getChildNodes();
        for (int i = 0; i < children.getLength(); i++) {
            Node node = children.item(i);
            if (node.getNodeType() == Node.ELEMENT_NODE && targetLocalName.equalsIgnoreCase(localName((Element) node))) {
                return (Element) node;
            }
        }
        return null;
    }

    private static String childText(Element parent, String targetLocalName) {
        NodeList children = parent.getChildNodes();
        for (int i = 0; i < children.getLength(); i++) {
            Node node = children.item(i);
            if (node.getNodeType() == Node.ELEMENT_NODE && targetLocalName.equalsIgnoreCase(localName((Element) node))) {
                String text = node.getTextContent();
                return text != null ? text.trim() : "";
            }
        }
        return "";
    }

    private static String localName(Element el) {
        String local = el.getLocalName();
        if (local != null && !local.isBlank()) {
            return local;
        }
        String tag = el.getTagName();
        int idx = tag.indexOf(':');
        return idx >= 0 ? tag.substring(idx + 1) : tag;
    }

    private static String stripHtml(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String noTags = HTML_TAG_PATTERN.matcher(raw).replaceAll(" ").replace("&nbsp;", " ");
        return MULTI_SPACE_PATTERN.matcher(noTags).replaceAll(" ").trim();
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (v != null && !v.isBlank()) {
                return v;
            }
        }
        return "";
    }

    private static String formatDuration(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String trimmed = raw.trim();
        if (!NUMERIC_PATTERN.matcher(trimmed).matches()) {
            return cleanText(trimmed, 32, "");
        }
        long totalSeconds = Math.max(0L, Math.round(Double.parseDouble(trimmed)));
        long hours = totalSeconds / 3600;
        long minutes = (totalSeconds % 3600) / 60;
        long seconds = totalSeconds % 60;
        if (hours > 0) {
            return String.format("%d:%02d:%02d", hours, minutes, seconds);
        }
        return String.format("%02d:%02d", minutes, seconds);
    }

    private static String normalizeAndValidateFeed(String sourceType, String rawFeedUrl) {
        if (rawFeedUrl == null || rawFeedUrl.isBlank()) {
            throw new IllegalArgumentException("URL nguồn RSS hoặc mã Internet Archive không được để trống.");
        }
        if (SOURCE_ARCHIVE.equals(sourceType)) {
            return normalizeArchiveIdentifier(rawFeedUrl);
        }
        String trimmed = rawFeedUrl.trim();
        OutboundUrlGuard.requirePublicHttpUrl(trimmed);
        return trimmed;
    }

    private static String normalizeArchiveIdentifier(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã định danh Internet Archive.");
        }
        String trimmed = raw.trim();
        String marker = "archive.org/details/";
        int idx = trimmed.indexOf(marker);
        if (idx >= 0) {
            trimmed = trimmed.substring(idx + marker.length());
            int slash = trimmed.indexOf('/');
            if (slash >= 0) {
                trimmed = trimmed.substring(0, slash);
            }
            int q = trimmed.indexOf('?');
            if (q >= 0) {
                trimmed = trimmed.substring(0, q);
            }
        }
        if (!ARCHIVE_ID_PATTERN.matcher(trimmed).matches()) {
            throw new IllegalArgumentException("Mã định danh Internet Archive không hợp lệ (chỉ gồm chữ, số, '.', '_', '-').");
        }
        return trimmed;
    }

    private static String normalizeOptionalPublicUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return "";
        }
        String trimmed = rawUrl.trim();
        OutboundUrlGuard.requirePublicHttpUrl(trimmed);
        return trimmed;
    }

    private static boolean isHttpUrl(String url) {
        if (url == null || url.isBlank()) {
            return false;
        }
        String lower = url.trim().toLowerCase(Locale.ROOT);
        return lower.startsWith("http://") || lower.startsWith("https://");
    }

    private static boolean isArchiveSkippedFile(String name, JsonNode fileNode) {
        if (name.startsWith("_")) {
            return true;
        }
        String lower = name.toLowerCase(Locale.ROOT);
        String format = fileNode.path("format").asText("").toLowerCase(Locale.ROOT);
        String source = fileNode.path("source").asText("").toLowerCase(Locale.ROOT);
        return lower.contains("_sample")
                || lower.startsWith("sample.")
                || lower.contains("/sample")
                || format.contains("sample")
                || format.contains("metadata")
                || "sample".equals(source);
    }

    private static boolean isSupportedAudioFile(String name) {
        if (name == null || name.isBlank()) {
            return false;
        }
        String lower = name.trim().toLowerCase(Locale.ROOT);
        int q = lower.indexOf('?');
        if (q >= 0) {
            lower = lower.substring(0, q);
        }
        return lower.endsWith(".mp3") || lower.endsWith(".m4a") || lower.endsWith(".ogg");
    }

    private static String fileStem(String fileName) {
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        return base.toLowerCase(Locale.ROOT);
    }

    private static String humanizeFileName(String fileName) {
        String base = fileName;
        int slash = base.lastIndexOf('/');
        if (slash >= 0) {
            base = base.substring(slash + 1);
        }
        int dot = base.lastIndexOf('.');
        if (dot > 0) {
            base = base.substring(0, dot);
        }
        return cleanText(base.replace('_', ' ').replace('-', ' '), 200, fileName);
    }

    private static int parseTrackOrder(String rawTrack) {
        if (rawTrack == null || rawTrack.isBlank()) {
            return Integer.MAX_VALUE;
        }
        String cleaned = rawTrack.trim();
        int slash = cleaned.indexOf('/');
        if (slash > 0) {
            cleaned = cleaned.substring(0, slash);
        }
        try {
            return Integer.parseInt(cleaned.trim());
        } catch (NumberFormatException ignored) {
            return Integer.MAX_VALUE;
        }
    }

    private static String encodeArchiveFilePath(String path) {
        String[] segments = path.split("/");
        List<String> encoded = new ArrayList<>(segments.length);
        for (String seg : segments) {
            if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) {
                return "";
            }
            encoded.add(encodePathSegment(seg));
        }
        return String.join("/", encoded);
    }

    private static String encodePathSegment(String segment) {
        return URLEncoder.encode(segment, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String readStringOrFirstArray(JsonNode node) {
        if (node == null || node.isMissingNode() || node.isNull()) {
            return "";
        }
        if (node.isArray() && !node.isEmpty()) {
            return node.get(0).asText("");
        }
        return node.asText("");
    }

    private static String stableEpisodeId(String channelId, String uniqueKey) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest((channelId + "|" + uniqueKey).getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 8);
        } catch (NoSuchAlgorithmException ex) {
            return Integer.toHexString((channelId + "|" + uniqueKey).hashCode());
        }
    }

    private static AudioCategory findCategory(AudioPersistedState snap, String id) {
        if (id == null || id.isBlank()) {
            return null;
        }
        String needle = id.trim();
        for (AudioCategory cat : snap.categories()) {
            if (cat.id().equals(needle) || cat.slug().equals(needle)) {
                return cat;
            }
        }
        return null;
    }

    private static AudioChannel findChannel(AudioPersistedState snap, String id) {
        if (id == null || id.isBlank()) {
            return null;
        }
        String needle = id.trim();
        for (AudioChannel ch : snap.channels()) {
            if (ch.id().equals(needle)) {
                return ch;
            }
        }
        return null;
    }

    // ------------------------------------------------------------------ Luu tru nguyen tu

    private Path stateFile() {
        Path sources = Path.of(adminProperties.sourcesFile());
        Path parent = sources.getParent();
        return parent == null ? Path.of(STATE_FILE_NAME) : parent.resolve(STATE_FILE_NAME);
    }

    private Path catalogFile() {
        Path parent = stateFile().getParent();
        return parent == null ? Path.of(CATALOG_FILE_NAME) : parent.resolve(CATALOG_FILE_NAME);
    }

    private Path viewsFile() {
        Path parent = stateFile().getParent();
        return parent == null ? Path.of(VIEWS_FILE_NAME) : parent.resolve(VIEWS_FILE_NAME);
    }

    private AudioPersistedState loadOrSeed() {
        Path file = stateFile();
        if (Files.exists(file)) {
            try {
                AudioPersistedState loaded = mapper.readValue(Files.readString(file), AudioPersistedState.class);
                if (loaded != null && !loaded.categories().isEmpty()) {
                    AudioPersistedState migrated = migrateLegacyStateIfNeeded(loaded);
                    if (migrated != loaded) {
                        try {
                            AtomicFiles.writeString(file, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(migrated));
                        } catch (Exception ex) {
                            log.warn("Khong the ghi ban migrate {}: {}", file, ex.getMessage());
                        }
                    }
                    return migrated;
                }
            } catch (Exception ex) {
                log.warn("Khong doc duoc {}, dung du lieu mac dinh: {}", file, ex.getMessage());
            }
        }
        AudioPersistedState seeded = AudioPersistedState.defaults();
        try {
            AtomicFiles.writeString(file, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(seeded));
        } catch (Exception ex) {
            log.warn("Khong the ghi truoc tep mac dinh {}: {}", file, ex.getMessage());
        }
        return seeded;
    }

    private AudioPersistedState migrateLegacyStateIfNeeded(AudioPersistedState loaded) {
        String removedEnglish18Id = "18-audio-erotica";
        boolean hasLegacyTruyenAudio = loaded.categories().stream()
                .anyMatch(c -> "truyen-audio".equals(c.id()));
        boolean missingDefaultCat = AudioPersistedState.defaultCategories().stream()
                .anyMatch(def -> findCategory(loaded, def.id()) == null);
        boolean hasRemovedEnglish18Channel = loaded.channels().stream()
                .anyMatch(ch -> removedEnglish18Id.equals(ch.id()));
        boolean hasVisibleAudio18Channel = loaded.channels().stream()
                .anyMatch(ch -> !removedEnglish18Id.equals(ch.id())
                        && !ch.hidden()
                        && CAT_AUDIO_18.equals(ch.categoryId()));
        AudioCategory existingAudio18 = findCategory(loaded, CAT_AUDIO_18);
        boolean shouldAutoHideAudio18 = existingAudio18 != null && !existingAudio18.hidden() && !hasVisibleAudio18Channel;

        if (!hasLegacyTruyenAudio && !missingDefaultCat && !hasRemovedEnglish18Channel && !shouldAutoHideAudio18) {
            return loaded;
        }

        Map<String, AudioCategory> catMap = new LinkedHashMap<>();
        for (AudioCategory cat : loaded.categories()) {
            if ("truyen-audio".equals(cat.id())) {
                continue;
            }
            if (CAT_AUDIO_18.equals(cat.id()) && !hasVisibleAudio18Channel && !cat.hidden()) {
                catMap.put(cat.id(), new AudioCategory(
                        cat.id(), cat.name(), cat.slug(), cat.description(), cat.order(), true));
                continue;
            }
            catMap.put(cat.id(), cat);
        }
        for (AudioCategory defCat : AudioPersistedState.defaultCategories()) {
            catMap.putIfAbsent(defCat.id(), defCat);
        }
        List<AudioCategory> nextCategories = catMap.values().stream()
                .sorted(Comparator.comparingInt(AudioCategory::order).thenComparing(AudioCategory::name))
                .toList();

        boolean anyFeatured = loaded.channels().stream().anyMatch(AudioChannel::featured);
        Set<String> defaultFeaturedIds = Set.of(
                "fonos-thu-vien-sach-noi",
                "sach-noi-kinh-doanh",
                "dai-ha-noi-nghe-truyen-dem-khuya",
                "vov-live-nghe-truyen-dem-khuya",
                "co-chan-nhan-audio",
                "doc-truyen-kinh-dien-dem-khuya"
        );

        List<AudioChannel> nextChannels = new ArrayList<>(loaded.channels().size() + 4);
        Set<String> existingIds = new HashSet<>();
        Set<String> existingFeeds = new HashSet<>();
        int maxOrder = 0;

        for (AudioChannel ch : loaded.channels()) {
            if (removedEnglish18Id.equals(ch.id())) {
                continue;
            }
            String nextCat = ch.categoryId();
            if ("truyen-audio".equals(nextCat) || nextCat.isBlank() || !catMap.containsKey(nextCat)) {
                nextCat = AudioCategoryClassifier.classifyCategory(
                        ch.title(), ch.author(), ch.description(), "", false, CAT_KIEM_HIEP);
                if (!catMap.containsKey(nextCat)) {
                    nextCat = CAT_PHAT_TRIEN;
                }
            }
            boolean nextFeatured = ch.featured() || (!anyFeatured && defaultFeaturedIds.contains(ch.id()));
            AudioChannel migratedCh = (nextCat.equals(ch.categoryId()) && nextFeatured == ch.featured())
                    ? ch
                    : new AudioChannel(
                            ch.id(), nextCat, ch.title(), ch.author(), ch.description(),
                            ch.sourceType(), ch.feedUrl(), ch.coverUrl(), ch.hidden(),
                            ch.order(), ch.episodeCountHint(), ch.updatedAt(), nextFeatured
                    );
            nextChannels.add(migratedCh);
            existingIds.add(migratedCh.id());
            existingFeeds.add(normalizeAudioUrl(migratedCh.feedUrl()));
            maxOrder = Math.max(maxOrder, migratedCh.order());
        }

        if (hasLegacyTruyenAudio) {
            for (AudioChannel defCh : AudioPersistedState.defaults().channels()) {
                String normFeed = SOURCE_ARCHIVE.equals(defCh.sourceType())
                        ? defCh.feedUrl().trim().toLowerCase(Locale.ROOT)
                        : normalizeAudioUrl(defCh.feedUrl());
                if (!existingIds.contains(defCh.id()) && existingFeeds.add(normFeed)) {
                    nextChannels.add(new AudioChannel(
                            defCh.id(), defCh.categoryId(), defCh.title(), defCh.author(), defCh.description(),
                            defCh.sourceType(), defCh.feedUrl(), defCh.coverUrl(), defCh.hidden(),
                            ++maxOrder, defCh.episodeCountHint(), defCh.updatedAt(), defCh.featured()
                    ));
                    existingIds.add(defCh.id());
                }
            }
        }

        nextChannels.sort(Comparator.comparingInt(AudioChannel::order).thenComparing(AudioChannel::title));
        return new AudioPersistedState(
                loaded.config(),
                nextCategories,
                nextChannels,
                loaded.hiddenEpisodeIds(),
                loaded.lastSyncedAt()
        );
    }

    private static boolean isLikelyVietnameseAudio(String title, String author) {
        String combined = (title == null ? "" : title) + " " + (author == null ? "" : author);
        for (int i = 0; i < combined.length(); i++) {
            char ch = combined.charAt(i);
            if (ch > 127) {
                return true;
            }
        }
        String folded = AudioCategoryClassifier.normalizeText(combined);
        return folded.contains("truyen")
                || folded.contains("nguoi lon")
                || folded.contains("sach noi")
                || folded.contains("giong doc")
                || folded.contains("dem khuya")
                || folded.contains("tieng viet");
    }

    private void loadCatalogSnapshotFromDisk() {
        Path file = catalogFile();
        if (!Files.exists(file)) {
            return;
        }
        try (GZIPInputStream gzIn = new GZIPInputStream(new BufferedInputStream(Files.newInputStream(file)))) {
            PersistedAudioCatalog snapshot = mapper.readValue(gzIn, PersistedAudioCatalog.class);
            if (snapshot == null || snapshot.episodesByChannel().isEmpty()) {
                return;
            }
            int loadedChannels = 0;
            for (Map.Entry<String, List<AudioEpisode>> entry : snapshot.episodesByChannel().entrySet()) {
                String channelId = entry.getKey();
                List<AudioEpisode> eps = entry.getValue();
                if (channelId == null || channelId.isBlank() || eps == null || eps.isEmpty()) {
                    continue;
                }
                List<AudioEpisode> copy = List.copyOf(eps);
                episodesCache.put(channelId, copy);
                for (AudioEpisode ep : copy) {
                    if (isHttpUrl(ep.coverUrl())) {
                        resolvedCoverByChannel.putIfAbsent(channelId, ep.coverUrl());
                        break;
                    }
                }
                loadedChannels++;
            }
            if (loadedChannels > 0) {
                List<IndexedEpisode> idx = rebuildIndexFromCache(this.state);
                log.info("Nap nhanh snapshot Audio tu dia: {} kenh, {} tap duy nhat",
                        loadedChannels, idx.size());
            }
        } catch (Exception ex) {
            log.warn("Khong doc duoc snapshot {}: {}", file, ex.getMessage());
        }
    }

    private void persistCatalogSnapshotAtomically(String savedAt,
                                                  Map<String, List<AudioEpisode>> episodesByChannel) {
        Path target = catalogFile().toAbsolutePath();
        Path parent = target.getParent();
        try {
            if (parent != null) {
                Files.createDirectories(parent);
            }
            Path temp = Files.createTempFile(parent != null ? parent : Path.of("."), CATALOG_FILE_NAME + ".", ".tmp");
            try {
                PersistedAudioCatalog snapshot = new PersistedAudioCatalog(savedAt, episodesByChannel);
                try (GZIPOutputStream gzOut = new GZIPOutputStream(new BufferedOutputStream(Files.newOutputStream(temp)))) {
                    mapper.writeValue(gzOut, snapshot);
                    gzOut.finish();
                }
                try {
                    Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException ignored) {
                    Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temp);
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được snapshot Audio nén GZIP xuống ổ đĩa.", ex);
        }
    }

    private void loadViewsFromDisk() {
        Path file = viewsFile();
        if (!Files.exists(file)) {
            return;
        }
        try {
            PersistedAudioViews views = mapper.readValue(Files.readString(file), PersistedAudioViews.class);
            if (views == null) {
                return;
            }
            views.episodePlays().forEach((k, v) -> {
                if (k != null && !k.isBlank() && v != null && v > 0) {
                    episodePlayCounts.put(k, v);
                }
            });
            views.channelPlays().forEach((k, v) -> {
                if (k != null && !k.isBlank() && v != null && v > 0) {
                    channelPlayCounts.put(k, v);
                }
            });
        } catch (Exception ex) {
            log.warn("Khong doc duoc {}: {}", file, ex.getMessage());
        }
    }

    private void persistViewsAtomically() {
        try {
            PersistedAudioViews snapshot = new PersistedAudioViews(
                    Map.copyOf(episodePlayCounts),
                    Map.copyOf(channelPlayCounts)
            );
            String json = mapper.writerWithDefaultPrettyPrinter().writeValueAsString(snapshot);
            AtomicFiles.writeString(viewsFile(), json);
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu lượt nghe Audio xuống ổ đĩa.", ex);
        }
    }

    private void persistAndSwap(AudioPersistedState next) {
        try {
            String json = mapper.writerWithDefaultPrettyPrinter().writeValueAsString(next);
            AtomicFiles.writeString(stateFile(), json);
            this.state = next;
            bumpAdminConfigVersion();
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu Audio xuống ổ đĩa.", ex);
        }
    }

    private void bumpAdminConfigVersion() {
        if (adminStateProvider != null) {
            adminStateProvider.ifAvailable(svc -> svc.purgeCache("audio"));
        }
    }

    static String normalizeEpisodeTitle(String raw) {
        return AudioCategoryClassifier.normalizeText(raw);
    }

    static String normalizeAudioUrl(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return "";
        }
        String trimmed = rawUrl.trim();
        try {
            URI uri = URI.create(trimmed);
            String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase(Locale.ROOT) : "https";
            String host = uri.getHost() != null ? uri.getHost().toLowerCase(Locale.ROOT) : "";
            int port = uri.getPort();
            if (("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443)) {
                port = -1;
            }
            String path = uri.getRawPath() != null ? uri.getRawPath() : "";
            if (path.length() > 1 && path.endsWith("/")) {
                path = path.substring(0, path.length() - 1);
            }
            String query = filterTrackingQuery(uri.getRawQuery());
            return new URI(scheme, uri.getRawUserInfo(), host, port, path, query, null).toString();
        } catch (Exception ignored) {
            return trimmed.toLowerCase(Locale.ROOT);
        }
    }

    private static String filterTrackingQuery(String rawQuery) {
        if (rawQuery == null || rawQuery.isBlank()) {
            return null;
        }
        StringBuilder sb = new StringBuilder();
        for (String part : rawQuery.split("&")) {
            if (part.isEmpty()) {
                continue;
            }
            int eq = part.indexOf('=');
            String key = (eq >= 0 ? part.substring(0, eq) : part).toLowerCase(Locale.ROOT);
            if (TRACKING_QUERY_PARAMS.contains(key)) {
                continue;
            }
            if (!sb.isEmpty()) {
                sb.append('&');
            }
            sb.append(part);
        }
        return sb.isEmpty() ? null : sb.toString();
    }

    private static String normalizeForSearch(String raw) {
        return normalizeEpisodeTitle(raw);
    }

    private static boolean isBlockedSpamTitle(String title) {
        return AudioCategoryClassifier.isBlockedSpamTitle(title);
    }

    private static long parsePublishedEpoch(String raw) {
        if (raw == null || raw.isBlank()) {
            return 0L;
        }
        String trimmed = raw.trim();
        try {
            return Instant.parse(trimmed).getEpochSecond();
        } catch (Exception ignored) {
        }
        try {
            return ZonedDateTime.parse(trimmed, DateTimeFormatter.RFC_1123_DATE_TIME).toEpochSecond();
        } catch (Exception ignored) {
        }
        if (NUMERIC_PATTERN.matcher(trimmed).matches()) {
            try {
                return (long) Double.parseDouble(trimmed);
            } catch (NumberFormatException ignored) {
            }
        }
        return 0L;
    }

    private static String resolveCategoryFilterId(AudioPersistedState snap, String rawCategoryId) {
        if (rawCategoryId == null || rawCategoryId.isBlank()) {
            return "";
        }
        AudioCategory cat = findCategory(snap, rawCategoryId);
        return cat != null ? cat.id() : rawCategoryId.trim();
    }

    record RssParseResult(String channelCover, List<AudioEpisode> episodes) {}

    record IndexedEpisode(AudioEpisode episode, long publishedEpochSec, int sequence, String searchBlob) {}

    private record ChannelSyncOutcome(boolean success, String coverUrl, List<AudioEpisode> episodes) {}

    private record DiscoverSeedQuery(String source, String query, String categoryId, String country, int limit, int page) {}

    private record ArchiveTrack(int trackOrder, String sortName, AudioEpisode episode) {}
}
