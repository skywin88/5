package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.common.AtomicFiles;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.TvChannel;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.TvChannelService;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.PersistedTvOverrides;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvChannelAdminBundle;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvChannelAdminItem;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvChannelOverride;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvVisibilityItem;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvVisibilityRequest;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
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
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static com.rapphim.warehouse.service.admin.TvChannelAdminModels.PROBE_ALIVE;
import static com.rapphim.warehouse.service.admin.TvChannelAdminModels.PROBE_DEAD;
import static com.rapphim.warehouse.service.admin.TvChannelAdminModels.PROBE_UNKNOWN;

/**
 * Quan ly trang thai an/hien, tham do luong phat thuc te va cache logo cuc bo cho danh sach
 * kenh truyen hinh (luon giu nguyen toan bo kenh goc tu iptv-org, khong xoa kenh).
 */
@Service
public class TvChannelOverrideService {

    private static final Logger log = LoggerFactory.getLogger(TvChannelOverrideService.class);

    static final Duration PROBE_TIMEOUT = Duration.ofMillis(5500);
    static final Duration LOGO_TIMEOUT = Duration.ofSeconds(5);
    static final int MAX_LOGO_BYTES = 2 * 1024 * 1024;
    private static final int MAX_PLAYLIST_BYTES = 128 * 1024;
    private static final int MAX_PROBE_REDIRECTS = 3;
    private static final int PROBE_POOL_THREADS = 12;
    private static final String PROBE_USER_AGENT = "Mozilla/5.0 RapPhimProbe/1.0";
    private static final Pattern EXT_X_MAP_URI = Pattern.compile("URI=\"([^\"]+)\"");
    private static final Map<String, String> LOGO_MIME_EXT = Map.of(
            "image/png", "png",
            "image/jpeg", "jpg",
            "image/jpg", "jpg",
            "image/webp", "webp",
            "image/gif", "gif",
            "image/avif", "avif",
            "image/svg+xml", "svg"
    );

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final TvChannelService tvChannelService;
    private final boolean warmupOnStartup;
    private final boolean enforcePublicLogoUrl;

    private final Object stateLock = new Object();
    private final Object probeLock = new Object();

    private final HttpClient probeHttp = HttpClient.newBuilder()
            .connectTimeout(PROBE_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private final HttpClient logoHttp = HttpClient.newBuilder()
            .connectTimeout(LOGO_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    private final ExecutorService probeExecutor;
    private final ExecutorService warmupExecutor;

    private volatile PersistedTvOverrides state;

    public TvChannelOverrideService(AdminProperties adminProperties,
                                    ObjectMapper mapper,
                                    TvChannelService tvChannelService) {
        this(adminProperties, mapper, tvChannelService, false, true);
    }

    @Autowired
    TvChannelOverrideService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             TvChannelService tvChannelService,
                             @Value("${rapphim.iptv.warmup-on-startup:true}") boolean warmupOnStartup,
                             @Value("${rapphim.iptv.enforce-public-url:true}") boolean enforcePublicLogoUrl) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.tvChannelService = tvChannelService;
        this.warmupOnStartup = warmupOnStartup;
        this.enforcePublicLogoUrl = enforcePublicLogoUrl;
        this.probeExecutor = newDaemonPool("rapphim-tv-probe-", PROBE_POOL_THREADS);
        this.warmupExecutor = newDaemonPool("rapphim-tv-warmup-", 1);
        this.state = loadOrEmpty();
    }

    @PreDestroy
    void shutdownExecutors() {
        probeExecutor.shutdownNow();
        warmupExecutor.shutdownNow();
    }

    @EventListener(ApplicationReadyEvent.class)
    public void triggerStartupWarmup() {
        if (!warmupOnStartup) {
            return;
        }
        warmupExecutor.execute(() -> {
            try {
                warmUpLogosAndProbe();
            } catch (RuntimeException ex) {
                log.warn("[tv] Khoi dong warm-up kenh TV that bai: {}", ex.getMessage());
            }
        });
    }

    void warmUpLogosAndProbe() {
        List<TvChannel> channels = tvChannelService.vietnamChannels();
        if (channels == null || channels.isEmpty()) {
            return;
        }
        probeChannelsInternal(channels, false, true);
    }

    public static String channelKey(TvChannel ch) {
        if (ch == null) {
            return channelKey("", "");
        }
        return channelKey(ch.id(), ch.url());
    }

    public static String channelKey(String id, String url) {
        String seed = (id == null ? "" : id.trim()) + "|" + (url == null ? "" : url.trim());
        return "tv-" + sha256Hex(seed, 16);
    }

    public List<TvChannel> filterPublicChannels(List<TvChannel> rawChannels) {
        if (rawChannels == null || rawChannels.isEmpty()) {
            return List.of();
        }
        PersistedTvOverrides snap = this.state;
        List<TvChannel> out = new ArrayList<>(rawChannels.size());
        for (TvChannel ch : rawChannels) {
            if (ch == null) {
                continue;
            }
            String key = channelKey(ch);
            TvChannelOverride ov = snap.overrides().get(key);
            if (ov != null && ov.hidden()) {
                continue;
            }
            String cachedLogo = resolveValidCachedLogoUrl(ov);
            String effectiveLogo = !cachedLogo.isEmpty() ? cachedLogo : ch.logo();
            if (effectiveLogo != null && !effectiveLogo.equals(ch.logo())) {
                out.add(new TvChannel(ch.id(), ch.name(), effectiveLogo, ch.group(), ch.url()));
            } else {
                out.add(ch);
            }
        }
        out.sort((a, b) -> compareChannelPriority(a.name(), a.id(), b.name(), b.id()));
        return List.copyOf(out);
    }

    public TvChannelAdminBundle listAdminChannels() {
        List<TvChannel> channels = safeVietnamChannels();
        return buildBundle(channels, this.state);
    }

    public TvChannelAdminBundle probeAllChannels(boolean autoHideDead) {
        List<TvChannel> channels = safeVietnamChannels();
        return probeChannelsInternal(channels, autoHideDead, false);
    }

    public TvChannelAdminBundle updateVisibility(TvVisibilityRequest req) {
        if (req == null) {
            throw new IllegalArgumentException("Thiếu dữ liệu cập nhật hiển thị kênh TV.");
        }
        List<TvChannel> channels = safeVietnamChannels();
        Map<String, TvChannel> byKey = new LinkedHashMap<>();
        for (TvChannel ch : channels) {
            if (ch != null) {
                byKey.put(channelKey(ch), ch);
            }
        }

        synchronized (stateLock) {
            PersistedTvOverrides current = this.state;
            Map<String, TvChannelOverride> nextMap = new LinkedHashMap<>(current.overrides());

            String action = req.action() == null ? "" : req.action().trim().toLowerCase(Locale.ROOT);
            if ("hide_dead".equals(action)) {
                for (TvChannel ch : channels) {
                    if (ch == null) continue;
                    String key = channelKey(ch);
                    TvChannelOverride ov = nextMap.get(key);
                    if (ov != null && PROBE_DEAD.equals(ov.probeStatus())) {
                        nextMap.put(key, new TvChannelOverride(
                                key, true, true,
                                ov.probeStatus(), ov.probeReason(), ov.checkedAt(), ov.cachedLogoUrl()
                        ));
                    }
                }
            } else if ("show_all".equals(action)) {
                for (TvChannel ch : channels) {
                    if (ch == null) continue;
                    String key = channelKey(ch);
                    TvChannelOverride ov = nextMap.get(key);
                    if (ov != null) {
                        nextMap.put(key, new TvChannelOverride(
                                key, false, true,
                                ov.probeStatus(), ov.probeReason(), ov.checkedAt(), ov.cachedLogoUrl()
                        ));
                    } else {
                        nextMap.put(key, new TvChannelOverride(
                                key, false, true, PROBE_UNKNOWN, "", "", ""
                        ));
                    }
                }
            } else if (req.updates() != null && !req.updates().isEmpty()) {
                for (TvVisibilityItem item : req.updates()) {
                    if (item == null || item.key() == null || item.key().isBlank() || item.hidden() == null) {
                        throw new IllegalArgumentException("Danh sách cập nhật kênh TV không hợp lệ.");
                    }
                    applySingleVisibility(byKey, nextMap, item.key().trim(), item.hidden());
                }
            } else if (req.key() != null && !req.key().isBlank() && req.hidden() != null) {
                applySingleVisibility(byKey, nextMap, req.key().trim(), req.hidden());
            } else {
                throw new IllegalArgumentException("Thiếu key hoặc action cập nhật hiển thị kênh TV.");
            }

            PersistedTvOverrides next = new PersistedTvOverrides(
                    Collections.unmodifiableMap(nextMap),
                    current.lastProbedAt()
            );
            persistAndSwap(next);
            return buildBundle(channels, next);
        }
    }

    private void applySingleVisibility(Map<String, TvChannel> byKey,
                                       Map<String, TvChannelOverride> nextMap,
                                       String key,
                                       boolean hidden) {
        if (!byKey.containsKey(key)) {
            throw new ResourceNotFoundException("TV_CHANNEL_NOT_FOUND", "Không tìm thấy kênh TV '" + key + "'.");
        }
        TvChannelOverride ov = nextMap.get(key);
        if (ov != null) {
            nextMap.put(key, new TvChannelOverride(
                    key, hidden, true,
                    ov.probeStatus(), ov.probeReason(), ov.checkedAt(), ov.cachedLogoUrl()
            ));
        } else {
            nextMap.put(key, new TvChannelOverride(
                    key, hidden, true, PROBE_UNKNOWN, "", "", ""
            ));
        }
    }

    private TvChannelAdminBundle probeChannelsInternal(List<TvChannel> channels,
                                                       boolean autoHideDead,
                                                       boolean respectManualOverrides) {
        synchronized (probeLock) {
            PersistedTvOverrides baseState = this.state;
            List<CompletableFuture<ChannelProbeResult>> futures = new ArrayList<>(channels.size());
            for (TvChannel ch : channels) {
                if (ch == null) continue;
                String key = channelKey(ch);
                TvChannelOverride existing = baseState.overrides().get(key);
                futures.add(CompletableFuture.supplyAsync(() -> {
                    ProbeOutcome streamOutcome = probeChannelStream(ch.url());
                    String cachedLogo = cacheChannelLogoIfNeeded(key, ch, existing);
                    return new ChannelProbeResult(key, streamOutcome, cachedLogo, Instant.now().toString());
                }, probeExecutor));
            }

            List<ChannelProbeResult> results = new ArrayList<>(futures.size());
            for (CompletableFuture<ChannelProbeResult> f : futures) {
                try {
                    results.add(f.join());
                } catch (RuntimeException ex) {
                    log.debug("[tv-probe] Tac vu tham do loi: {}", ex.getMessage());
                }
            }

            String batchNow = Instant.now().toString();
            synchronized (stateLock) {
                PersistedTvOverrides current = this.state;
                Map<String, TvChannelOverride> nextMap = new LinkedHashMap<>(current.overrides());
                for (ChannelProbeResult res : results) {
                    TvChannelOverride latest = nextMap.get(res.key());
                    boolean alive = res.outcome().alive();
                    String status = alive ? PROBE_ALIVE : PROBE_DEAD;

                    boolean nextHidden;
                    boolean nextManual;
                    if (!autoHideDead) {
                        nextHidden = latest != null && latest.hidden();
                        nextManual = latest != null && latest.manualOverride();
                    } else if (respectManualOverrides && latest != null && latest.manualOverride()) {
                        nextHidden = latest.hidden();
                        nextManual = true;
                    } else {
                        nextHidden = !alive;
                        nextManual = false;
                    }

                    String nextLogo = (res.cachedLogoUrl() != null && !res.cachedLogoUrl().isEmpty())
                            ? res.cachedLogoUrl()
                            : (latest != null ? latest.cachedLogoUrl() : "");

                    nextMap.put(res.key(), new TvChannelOverride(
                            res.key(),
                            nextHidden,
                            nextManual,
                            status,
                            res.outcome().reason(),
                            res.checkedAt(),
                            nextLogo
                    ));
                }
                PersistedTvOverrides next = new PersistedTvOverrides(
                        Collections.unmodifiableMap(nextMap),
                        batchNow
                );
                persistAndSwap(next);
                return buildBundle(channels, next);
            }
        }
    }

    // ------------------------------------------------------------------ Stream Probe (HLS master -> variant -> segment / binary)

    ProbeOutcome probeChannelStream(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            return new ProbeOutcome(false, "Empty URL");
        }
        try {
            URI uri = validateProbeTarget(rawUrl);
            HttpResponse<InputStream> resp = sendProbeGet(uri);
            int status = resp.statusCode();
            String ct = extractBaseContentType(resp);
            byte[] head;
            try (InputStream in = resp.body()) {
                if (status < 200 || status >= 300) {
                    return new ProbeOutcome(false, "HTTP " + status);
                }
                head = readUpTo(in, MAX_PLAYLIST_BYTES);
            }

            String textHead = new String(head, StandardCharsets.UTF_8);
            String trimmed = stripUtf8Bom(textHead).stripLeading();
            if (trimmed.startsWith("#EXTM3U")) {
                return probeM3u8Playlist(resp.uri() != null ? resp.uri() : uri, trimmed);
            }
            if (isPlayableNonPlaylistContentType(ct, rawUrl) && (head.length > 0 || status == 200)) {
                return new ProbeOutcome(true, "HTTP " + status + " (" + (ct.isEmpty() ? "stream" : ct) + ")");
            }
            return new ProbeOutcome(false, ct.isEmpty() ? "Unsupported stream response" : "Unexpected content-type: " + ct);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return new ProbeOutcome(false, "Interrupted");
        } catch (Exception ex) {
            return new ProbeOutcome(false, cleanReason(ex.getMessage(), ex.getClass().getSimpleName()));
        }
    }

    private ProbeOutcome probeM3u8Playlist(URI playlistUri, String playlistText)
            throws IOException, InterruptedException {
        URI mediaPlaylistUri = playlistUri;
        String mediaPlaylistText = playlistText;

        if (playlistText.contains("#EXT-X-STREAM-INF")) {
            String variantLine = findFirstVariantLine(playlistText);
            if (variantLine == null) {
                return new ProbeOutcome(false, "Empty master playlist");
            }
            mediaPlaylistUri = validateProbeTarget(playlistUri.resolve(variantLine).toString());
            HttpResponse<InputStream> variantResp = sendProbeGet(mediaPlaylistUri);
            mediaPlaylistUri = variantResp.uri() != null ? variantResp.uri() : mediaPlaylistUri;
            int vStatus = variantResp.statusCode();
            byte[] vBytes;
            try (InputStream in = variantResp.body()) {
                if (vStatus < 200 || vStatus >= 300) {
                    return new ProbeOutcome(false, "Variant HTTP " + vStatus);
                }
                vBytes = readUpTo(in, MAX_PLAYLIST_BYTES);
            }
            mediaPlaylistText = stripUtf8Bom(new String(vBytes, StandardCharsets.UTF_8)).stripLeading();
            if (!mediaPlaylistText.startsWith("#EXTM3U")) {
                return new ProbeOutcome(false, "Invalid variant playlist");
            }
        }

        String segmentRef = findFirstSegmentLine(mediaPlaylistText);
        if (segmentRef == null) {
            return new ProbeOutcome(false, "No media segment in playlist");
        }
        URI segUri = validateProbeTarget(mediaPlaylistUri.resolve(segmentRef).toString());
        HttpResponse<InputStream> segResp = sendProbeGet(segUri);
        int segStatus = segResp.statusCode();
        try (InputStream in = segResp.body()) {
            if (segStatus < 200 || segStatus >= 300) {
                return new ProbeOutcome(false, "Segment HTTP " + segStatus);
            }
            byte[] sample = readUpTo(in, 512);
            if (sample.length == 0) {
                return new ProbeOutcome(false, "Empty media segment");
            }
        }
        return new ProbeOutcome(true, "HTTP " + segStatus + " (HLS ok)");
    }

    private HttpResponse<InputStream> sendProbeGet(URI uri) throws IOException, InterruptedException {
        return sendProbeGet(uri, MAX_PROBE_REDIRECTS);
    }

    private HttpResponse<InputStream> sendProbeGet(URI uri, int hopsLeft) throws IOException, InterruptedException {
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(PROBE_TIMEOUT)
                .header("User-Agent", PROBE_USER_AGENT)
                .header("Accept", "*/*")
                .GET()
                .build();
        HttpResponse<InputStream> resp = probeHttp.send(req, HttpResponse.BodyHandlers.ofInputStream());
        int status = resp.statusCode();
        if (hopsLeft > 0 && status >= 300 && status < 400) {
            String loc = resp.headers().firstValue("Location").orElse(null);
            if (loc != null && !loc.isBlank()) {
                try (InputStream ignored = resp.body()) {
                    // Dong luong redirect truoc khi chuyen sang hop tiep theo
                }
                URI next = validateProbeTarget(uri.resolve(loc.trim()).toString());
                return sendProbeGet(next, hopsLeft - 1);
            }
        }
        return resp;
    }

    private URI validateProbeTarget(String rawUrl) {
        if (enforcePublicLogoUrl) {
            return OutboundUrlGuard.validateProbeUrl(rawUrl);
        }
        URI uri = URI.create(rawUrl.trim());
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw new IllegalArgumentException("Chi ho tro URL http/https");
        }
        return uri;
    }

    private static String findFirstVariantLine(String playlistText) {
        boolean expectUri = false;
        for (String raw : playlistText.split("\\r?\\n")) {
            String line = raw.strip();
            if (line.isEmpty()) continue;
            if (line.startsWith("#EXT-X-STREAM-INF")) {
                expectUri = true;
            } else if (expectUri && !line.startsWith("#")) {
                return line;
            }
        }
        return null;
    }

    private static String findFirstSegmentLine(String playlistText) {
        String mapInitUri = null;
        for (String raw : playlistText.split("\\r?\\n")) {
            String line = raw.strip();
            if (line.isEmpty()) continue;
            if (line.startsWith("#EXT-X-MAP:") && mapInitUri == null) {
                Matcher m = EXT_X_MAP_URI.matcher(line);
                if (m.find()) {
                    mapInitUri = m.group(1);
                }
            } else if (!line.startsWith("#")) {
                return line;
            }
        }
        return mapInitUri;
    }

    private static boolean isPlayableNonPlaylistContentType(String ct, String rawUrl) {
        if (ct.startsWith("video/") || ct.contains("mpegurl") || "application/octet-stream".equals(ct)) {
            return true;
        }
        String lowerUrl = rawUrl.toLowerCase(Locale.ROOT);
        return ct.isEmpty() && (lowerUrl.contains(".ts") || lowerUrl.contains(".mp4") || lowerUrl.contains(".flv"));
    }

    // ------------------------------------------------------------------ TV Logo Disk Cache

    String cacheChannelLogoIfNeeded(String channelKey, TvChannel ch, TvChannelOverride existing) {
        if (ch == null || ch.logo() == null || ch.logo().isBlank()) {
            return existing != null ? existing.cachedLogoUrl() : "";
        }
        String rawLogo = ch.logo().trim();
        if (rawLogo.startsWith("/api/")) {
            return rawLogo;
        }
        String expectedHash8 = sha256Hex(channelKey + "|" + rawLogo, 8);
        if (existing != null && existing.cachedLogoUrl() != null
                && existing.cachedLogoUrl().contains("-" + expectedHash8 + ".")) {
            String validExisting = resolveValidCachedLogoUrl(existing);
            if (!validExisting.isEmpty()) {
                return validExisting;
            }
        }

        try {
            URI uri = validateLogoUri(rawLogo);
            HttpResponse<byte[]> resp = fetchLogoWithSafeRedirects(uri, 2);
            if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                return resolveValidCachedLogoUrl(existing);
            }
            byte[] bytes = resp.body();
            if (bytes == null || bytes.length == 0 || bytes.length > MAX_LOGO_BYTES) {
                return resolveValidCachedLogoUrl(existing);
            }
            String ct = extractBaseContentType(resp);
            String ext = LOGO_MIME_EXT.get(ct);
            if (ext == null) {
                if (!ct.startsWith("image/")) {
                    return resolveValidCachedLogoUrl(existing);
                }
                ext = inferImageExtensionFromUrl(uri);
                if (ext == null) {
                    return resolveValidCachedLogoUrl(existing);
                }
            }

            String slug = buildSafeSlug(ch.name(), ch.id());
            String fileName = slug + "-" + expectedHash8 + "." + ext;
            Path dir = tvLogosDir();
            Files.createDirectories(dir);
            Path target = dir.resolve(fileName).normalize();
            if (!target.startsWith(dir.normalize())) {
                return resolveValidCachedLogoUrl(existing);
            }
            writeBytesAtomically(target, bytes);
            return "/api/media/images/tv-logos/" + fileName;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return resolveValidCachedLogoUrl(existing);
        } catch (Exception ex) {
            log.debug("[tv-logo] Bo qua loi tai logo cho {}: {}", channelKey, ex.getMessage());
            return resolveValidCachedLogoUrl(existing);
        }
    }

    private URI validateLogoUri(String rawUrl) {
        return validateProbeTarget(rawUrl);
    }

    private HttpResponse<byte[]> fetchLogoWithSafeRedirects(URI uri, int hopsLeft)
            throws IOException, InterruptedException {
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(LOGO_TIMEOUT)
                .header("Accept", "image/*,*/*")
                .header("User-Agent", PROBE_USER_AGENT)
                .GET()
                .build();
        HttpResponse<byte[]> resp = logoHttp.send(req, HttpResponse.BodyHandlers.ofByteArray());
        if (hopsLeft > 0 && resp.statusCode() >= 300 && resp.statusCode() < 400) {
            String loc = resp.headers().firstValue("Location").orElse(null);
            if (loc != null && !loc.isBlank()) {
                URI next = validateLogoUri(uri.resolve(loc.trim()).toString());
                return fetchLogoWithSafeRedirects(next, hopsLeft - 1);
            }
        }
        return resp;
    }

    private String resolveValidCachedLogoUrl(TvChannelOverride ov) {
        if (ov == null || ov.cachedLogoUrl() == null || ov.cachedLogoUrl().isBlank()) {
            return "";
        }
        String url = ov.cachedLogoUrl().trim();
        String prefix = "/api/media/images/tv-logos/";
        if (!url.startsWith(prefix)) {
            return "";
        }
        String fileName = url.substring(prefix.length());
        if (fileName.isEmpty() || fileName.contains("/") || fileName.contains("\\")
                || !AdminMediaService.SAFE_FILE_NAME.matcher(fileName).matches()) {
            return "";
        }
        Path dir = tvLogosDir().normalize();
        Path file = dir.resolve(fileName).normalize();
        if (file.startsWith(dir) && Files.isRegularFile(file) && Files.isReadable(file)) {
            try {
                if (Files.size(file) > 0) {
                    return url;
                }
            } catch (IOException ignored) {}
        }
        return "";
    }

    // ------------------------------------------------------------------ Helpers & Persistence

    private List<TvChannel> safeVietnamChannels() {
        List<TvChannel> list = tvChannelService.vietnamChannels();
        return list == null ? List.of() : list;
    }

    private TvChannelAdminBundle buildBundle(List<TvChannel> channels, PersistedTvOverrides snap) {
        List<TvChannelAdminItem> items = new ArrayList<>(channels.size());
        int visibleCount = 0;
        int hiddenCount = 0;
        int aliveCount = 0;
        int deadCount = 0;
        int unknownCount = 0;

        for (TvChannel ch : channels) {
            if (ch == null) continue;
            String key = channelKey(ch);
            TvChannelOverride ov = snap.overrides().get(key);
            boolean hidden = ov != null && ov.hidden();
            String status = ov != null ? TvChannelAdminModels.normalizeProbeStatus(ov.probeStatus()) : PROBE_UNKNOWN;
            String reason = ov != null && ov.probeReason() != null ? ov.probeReason() : "";
            String checkedAt = ov != null && ov.checkedAt() != null ? ov.checkedAt() : "";
            String cachedLogoUrl = resolveValidCachedLogoUrl(ov);
            String effectiveLogo = !cachedLogoUrl.isEmpty() ? cachedLogoUrl : ch.logo();

            if (hidden) hiddenCount++; else visibleCount++;
            switch (status) {
                case PROBE_ALIVE -> aliveCount++;
                case PROBE_DEAD -> deadCount++;
                default -> unknownCount++;
            }

            items.add(new TvChannelAdminItem(
                    key,
                    ch.id(),
                    ch.name(),
                    effectiveLogo,
                    cachedLogoUrl,
                    ch.group(),
                    ch.url(),
                    hidden,
                    status,
                    reason,
                    checkedAt
            ));
        }
        items.sort((a, b) -> compareChannelPriority(a.name(), a.id(), b.name(), b.id()));
        return new TvChannelAdminBundle(
                List.copyOf(items),
                items.size(),
                visibleCount,
                hiddenCount,
                aliveCount,
                deadCount,
                unknownCount,
                snap.lastProbedAt() == null ? "" : snap.lastProbedAt()
        );
    }

    private PersistedTvOverrides loadOrEmpty() {
        Path path = overridesFile();
        if (!Files.exists(path)) {
            return PersistedTvOverrides.empty();
        }
        try {
            PersistedTvOverrides parsed = mapper.readValue(path.toFile(), PersistedTvOverrides.class);
            return parsed == null ? PersistedTvOverrides.empty() : parsed;
        } catch (RuntimeException ex) {
            log.warn("[tv] Tep {} hong ({}), khoi tao rong.", path, ex.getMessage());
            return PersistedTvOverrides.empty();
        }
    }

    private void persistAndSwap(PersistedTvOverrides next) {
        try {
            String json = mapper.writerWithDefaultPrettyPrinter().writeValueAsString(next);
            AtomicFiles.writeString(overridesFile(), json);
            this.state = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không lưu được cấu hình kênh TV xuống ổ đĩa.", ex);
        }
    }

    private Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    Path overridesFile() {
        return dataDir().resolve("tv-channel-overrides.json");
    }

    Path tvLogosDir() {
        return dataDir().resolve("media").resolve("images").resolve("tv-logos");
    }

    private static final Pattern VTV_NUM_PATTERN = Pattern.compile("\\bvtv\\s*([1-9])\\b");
    private static final Pattern VTV_BOUNDARY_PATTERN = Pattern.compile("\\bvtv\\b");
    private static final Pattern VTC_NUM_PATTERN = Pattern.compile("\\bvtc\\s*(\\d{1,2})\\b");
    private static final Pattern VTC_BOUNDARY_PATTERN = Pattern.compile("\\bvtc\\b");
    private static final Pattern HTV_NUM_PATTERN = Pattern.compile("\\bhtv\\s*([1-9])\\b");
    private static final Pattern HTV_BOUNDARY_PATTERN = Pattern.compile("\\bhtv\\b");
    private static final Pattern THVL_NUM_PATTERN = Pattern.compile("\\bthvl\\s*([1-4])\\b");
    private static final Pattern ANTV_BOUNDARY_PATTERN = Pattern.compile("\\bantv\\b");
    private static final Pattern QPVN_BOUNDARY_PATTERN = Pattern.compile("\\bqpvn\\b");

    private static int compareChannelPriority(String nameA, String idA, String nameB, String idB) {
        int cmp = Integer.compare(channelPriorityScore(nameA, idA), channelPriorityScore(nameB, idB));
        if (cmp != 0) return cmp;
        return Boolean.compare(!isHdStreamLabel(nameA), !isHdStreamLabel(nameB));
    }

    private static boolean isHdStreamLabel(String name) {
        if (name == null) return false;
        String lower = name.toLowerCase(Locale.ROOT);
        return lower.contains("hd") || lower.contains("1080") || lower.contains("720");
    }

    private static int channelPriorityScore(String name, String id) {
        String text = ((name == null ? "" : name) + " " + (id == null ? "" : id))
                .toLowerCase(Locale.ROOT);
        Matcher vtv = VTV_NUM_PATTERN.matcher(text);
        if (vtv.find()) {
            return Integer.parseInt(vtv.group(1));
        }
        if (VTV_BOUNDARY_PATTERN.matcher(text).find() || text.contains("vtv can tho")) {
            return text.contains("can tho") ? 6 : 15;
        }
        Matcher vtc = VTC_NUM_PATTERN.matcher(text);
        if (vtc.find()) {
            return 20 + Integer.parseInt(vtc.group(1));
        }
        if (VTC_BOUNDARY_PATTERN.matcher(text).find()) return 39;
        if (ANTV_BOUNDARY_PATTERN.matcher(text).find()) return 40;
        if (QPVN_BOUNDARY_PATTERN.matcher(text).find()) return 41;
        if (text.contains("vnews")) return 42;
        if (text.contains("quoc hoi")) return 43;
        if (text.contains("nhan dan")) return 44;
        Matcher htv = HTV_NUM_PATTERN.matcher(text);
        if (htv.find()) {
            int n = Integer.parseInt(htv.group(1));
            if (n == 7) return 50;
            if (n == 9) return 51;
            return 52 + n;
        }
        if (text.contains("htvc")) return 65;
        if (HTV_BOUNDARY_PATTERN.matcher(text).find()) return 62;
        Matcher thvl = THVL_NUM_PATTERN.matcher(text);
        if (thvl.find()) {
            return 70 + Integer.parseInt(thvl.group(1));
        }
        if (text.contains("hanoi") || text.contains("ha noi")) return 78;
        if (text.contains("sctv")) return 82;
        if (text.contains("vtvcab") || text.contains("on sports")) return 86;
        return 100;
    }

    private static String extractBaseContentType(HttpResponse<?> resp) {
        return resp.headers().firstValue("Content-Type")
                .orElse("")
                .split(";")[0]
                .trim()
                .toLowerCase(Locale.ROOT);
    }

    private static byte[] readUpTo(InputStream in, int maxBytes) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        byte[] chunk = new byte[4096];
        int remaining = maxBytes;
        while (remaining > 0) {
            int n = in.read(chunk, 0, Math.min(chunk.length, remaining));
            if (n < 0) break;
            buf.write(chunk, 0, n);
            remaining -= n;
        }
        return buf.toByteArray();
    }

    private static String stripUtf8Bom(String s) {
        return (!s.isEmpty() && s.charAt(0) == '\uFEFF') ? s.substring(1) : s;
    }

    private static String inferImageExtensionFromUrl(URI uri) {
        String path = uri.getPath();
        if (path == null) return null;
        String lower = path.toLowerCase(Locale.ROOT);
        for (String ext : List.of("png", "webp", "jpg", "jpeg", "gif", "avif", "svg")) {
            if (lower.endsWith("." + ext)) {
                return "jpeg".equals(ext) ? "jpg" : ext;
            }
        }
        return null;
    }

    private static String buildSafeSlug(String name, String id) {
        String seed = (name != null && !name.isBlank()) ? name : (id == null ? "channel" : id);
        String decomposed = Normalizer.normalize(seed, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        String slug = decomposed.replaceAll("[^a-z0-9]+", "-").replaceAll("^-+|-+$", "");
        if (slug.length() > 40) {
            slug = slug.substring(0, 40).replaceAll("-+$", "");
        }
        return slug.isEmpty() ? "channel" : slug;
    }

    private static String sha256Hex(String input, int hexLength) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            String full = HexFormat.of().formatHex(digest);
            return full.substring(0, Math.min(hexLength, full.length()));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static String cleanReason(String msg, String fallback) {
        String raw = (msg == null || msg.isBlank()) ? fallback : msg.trim();
        return raw.length() > 180 ? raw.substring(0, 180) : raw;
    }

    private static void writeBytesAtomically(Path target, byte[] bytes) throws IOException {
        Path parent = target.getParent();
        if (parent != null) Files.createDirectories(parent);
        Path temp = Files.createTempFile(parent, "tv-logo-", ".tmp");
        try {
            Files.write(temp, bytes);
            try {
                Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ignored) {
                Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    private static ExecutorService newDaemonPool(String prefix, int threads) {
        AtomicInteger seq = new AtomicInteger();
        return Executors.newFixedThreadPool(threads, r -> {
            Thread t = new Thread(r, prefix + seq.incrementAndGet());
            t.setDaemon(true);
            return t;
        });
    }

    record ProbeOutcome(boolean alive, String reason) {}

    private record ChannelProbeResult(String key, ProbeOutcome outcome, String cachedLogoUrl, String checkedAt) {}
}
