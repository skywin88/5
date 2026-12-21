package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.CustomSource;
import com.rapphim.warehouse.dto.Episode;
import com.rapphim.warehouse.dto.EpisodeServer;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.provider.MovieProvider;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.provider.homelab.ZCloudClient;
import com.rapphim.warehouse.service.CustomSourceService;
import com.rapphim.warehouse.service.MovieService;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.HlsStripRules;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PersistedStreamingInfra;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;

import static com.rapphim.warehouse.service.admin.StreamingInfraModels.PROBE_TIMEOUT_SECONDS;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.cleanCode;
import static com.rapphim.warehouse.service.admin.StreamingInfraModels.cleanText;

/**
 * Bo tro quet link hong, tham do do tre may chu (4s timeout) va doc/ghi nguyen tu
 * cho {@link StreamingInfraService}.
 */
final class StreamingInfraScanner {

    private static final Logger log = LoggerFactory.getLogger(StreamingInfraScanner.class);
    private static final String USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) RapPhimWareHouse/1.0";

    private final boolean allowLoopbackForTest;

    StreamingInfraScanner() {
        this(false);
    }

    StreamingInfraScanner(boolean allowLoopbackForTest) {
        this.allowLoopbackForTest = allowLoopbackForTest;
    }

    private final HttpClient httpClient = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(PROBE_TIMEOUT_SECONDS))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    ServerNodeConfig probeSingleNode(ServerNodeConfig node,
                                     CmsMoviesService cms,
                                     ZCloudClient zc,
                                     ProviderRegistry reg,
                                     ExecutorService probeExecutor) {
        long startNs = System.nanoTime();
        String now = Instant.now().toString();
        try {
            if ("cms".equals(node.code())) {
                if (cms == null) return node.withHealth("down", 0L, now);
                cms.latest(MovieQuery.of(1, 1));
                long ms = Math.max(1L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNs));
                return node.withHealth("healthy", ms, now);
            }
            if ("homelab".equals(node.code()) && zc != null && !zc.isConfigured()) {
                return node.withHealth("degraded", 0L, now);
            }
            if (reg == null) return node.withHealth("unknown", 0L, now);
            MovieProvider provider = reg.get(node.code());
            CompletableFuture.supplyAsync(() -> provider.latest(MovieQuery.of(1, 1)), probeExecutor)
                    .get(PROBE_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            long ms = Math.max(1L, TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNs));
            return node.withHealth(ms > 2500L ? "degraded" : "healthy", ms, now);
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNs);
            return node.withHealth("down", ms, now);
        } catch (Exception ex) {
            long ms = TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - startNs);
            return node.withHealth("down", ms, now);
        }
    }

    List<LinkCandidate> collectCandidates(MovieService movieService, String provider, int limitPages, int cap) {
        if (movieService == null) return List.of();
        List<LinkCandidate> out = new ArrayList<>();
        for (int page = 1; page <= limitPages && out.size() < cap; page++) {
            PageResponse<MovieSummary> listPage;
            try {
                listPage = movieService.latest(provider, MovieQuery.of(page, 12));
            } catch (RuntimeException ex) {
                log.warn("[scan-links] Loi doc trang {} tu {}: {}", page, provider, ex.getMessage());
                break;
            }
            if (listPage == null || listPage.items() == null || listPage.items().isEmpty()) break;
            for (MovieSummary summary : listPage.items()) {
                if (out.size() >= cap) break;
                if (summary == null || summary.slug() == null || summary.slug().isBlank()) continue;
                try {
                    MovieDetail detail = movieService.findBySlug(provider, summary.slug());
                    collectMovieLinks(provider, detail, cap, out);
                } catch (RuntimeException ex) {
                    log.debug("[scan-links] Bo qua phim {}:{} ({})", provider, summary.slug(), ex.getMessage());
                }
            }
        }
        return out;
    }

    private static void collectMovieLinks(String provider, MovieDetail detail, int cap, List<LinkCandidate> out) {
        if (detail == null || detail.servers() == null) return;
        for (EpisodeServer server : detail.servers()) {
            if (server == null || server.episodes() == null) continue;
            for (Episode ep : server.episodes()) {
                if (out.size() >= cap) return;
                if (ep == null) continue;
                String url = pickStreamUrl(ep);
                if (url != null) {
                    out.add(new LinkCandidate(
                            provider, detail.slug(), detail.name(),
                            server.serverName(), ep.name(), url
                    ));
                }
            }
        }
    }

    private static String pickStreamUrl(Episode ep) {
        for (String candidate : new String[]{ep.linkM3u8(), ep.linkDirect(), ep.linkEmbed()}) {
            if (candidate != null) {
                String trimmed = candidate.trim();
                if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
                    return trimmed;
                }
            }
        }
        return null;
    }

    ProbeOutcome probeHttpUrl(String url) {
        try {
            URI uri = allowLoopbackForTest ? URI.create(url.trim()) : OutboundUrlGuard.validateProbeUrl(url);
            HttpRequest headReq = HttpRequest.newBuilder(uri)
                    .timeout(Duration.ofSeconds(PROBE_TIMEOUT_SECONDS))
                    .header("User-Agent", USER_AGENT)
                    .method("HEAD", HttpRequest.BodyPublishers.noBody())
                    .build();
            HttpResponse<Void> resp = httpClient.send(headReq, HttpResponse.BodyHandlers.discarding());
            int status = resp.statusCode();
            if (status == 405 || status == 501) {
                HttpRequest getReq = HttpRequest.newBuilder(uri)
                        .timeout(Duration.ofSeconds(PROBE_TIMEOUT_SECONDS))
                        .header("User-Agent", USER_AGENT)
                        .header("Range", "bytes=0-0")
                        .GET()
                        .build();
                resp = httpClient.send(getReq, HttpResponse.BodyHandlers.discarding());
                status = resp.statusCode();
            }
            if (status >= 400) {
                return new ProbeOutcome(false, status, "HTTP " + status);
            }
            return new ProbeOutcome(true, status, "");
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return new ProbeOutcome(false, 0, "Interrupted");
        } catch (Exception ex) {
            String msg = ex.getMessage() != null ? ex.getMessage() : ex.getClass().getSimpleName();
            return new ProbeOutcome(false, 0, cleanText(msg, 180, ex.getClass().getSimpleName()));
        }
    }

    static List<ServerNodeConfig> mergedNodesSorted(List<ServerNodeConfig> stored, CustomSourceService customSvc) {
        Map<String, ServerNodeConfig> byCode = new LinkedHashMap<>();
        for (ServerNodeConfig n : stored) {
            byCode.put(n.code(), n);
        }
        if (customSvc != null) {
            for (CustomSource cs : customSvc.all()) {
                if (cs == null || cs.id() == null) continue;
                String code = cleanCode(cs.id());
                if (!code.isEmpty() && !byCode.containsKey(code)) {
                    byCode.put(code, new ServerNodeConfig(
                            code, cleanText(cs.name(), 80, code), cs.enabled(),
                            50, 30, "all", "kkphim", "unknown", 0L, null
                    ));
                }
            }
        }
        return byCode.values().stream()
                .sorted(Comparator.comparingInt(ServerNodeConfig::priority).reversed()
                        .thenComparing(ServerNodeConfig::code))
                .toList();
    }

    static Path dataDir(AdminProperties adminProperties) {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    record LoadResult<T>(T value, boolean failed) {}

    static PersistedStreamingInfra loadInfra(AdminProperties props, ObjectMapper mapper) {
        return loadInfraResult(props, mapper).value();
    }

    static LoadResult<PersistedStreamingInfra> loadInfraResult(AdminProperties props, ObjectMapper mapper) {
        Path path = dataDir(props).resolve("streaming-infra.json");
        if (!Files.exists(path)) return new LoadResult<>(PersistedStreamingInfra.defaults(), false);
        try {
            PersistedStreamingInfra parsed = mapper.readValue(path.toFile(), PersistedStreamingInfra.class);
            return new LoadResult<>(parsed == null ? PersistedStreamingInfra.defaults() : parsed.normalized(), false);
        } catch (RuntimeException ex) {
            log.warn("[streaming-infra] Tep {} hong ({}) — tam khoa ghi de tu dong.", path, ex.getMessage());
            return new LoadResult<>(PersistedStreamingInfra.defaults(), true);
        }
    }

    static HlsStripRules loadHlsRules(AdminProperties props, ObjectMapper mapper) {
        return loadHlsRulesResult(props, mapper).value();
    }

    static LoadResult<HlsStripRules> loadHlsRulesResult(AdminProperties props, ObjectMapper mapper) {
        Path path = dataDir(props).resolve("hls-rules.json");
        if (!Files.exists(path)) return new LoadResult<>(HlsStripRules.defaults(), false);
        try {
            HlsStripRules parsed = mapper.readValue(path.toFile(), HlsStripRules.class);
            return new LoadResult<>(parsed == null ? HlsStripRules.defaults() : HlsStripRules.sanitize(parsed), false);
        } catch (RuntimeException ex) {
            log.warn("[hls-rules] Tep {} hong ({}) — tam khoa ghi de tu dong.", path, ex.getMessage());
            return new LoadResult<>(HlsStripRules.defaults(), true);
        }
    }

    static void writeAtomically(Path file, String prefix, Object payload, ObjectMapper mapper) throws IOException {
        Path dir = file.getParent();
        if (dir != null) Files.createDirectories(dir);
        Path temp = Files.createTempFile(dir, prefix, ".tmp");
        try {
            mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), payload);
            try {
                Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    record LinkCandidate(String provider, String slug, String movieName,
                         String serverName, String episodeName, String url) {}

    record ProbeOutcome(boolean ok, int httpStatus, String error) {}
}
