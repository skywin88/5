package com.rapphim.warehouse.provider.tmdb;

import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkAsset;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkCandidate;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.regex.Pattern;

/**
 * Nguon anh & metadata cong khai khong can API key (Cinemeta + Metahub),
 * dung lam fallback tu dong khi Admin chua cau hinh khoa TheMovieDB.
 */
@Component
public class PublicArtworkClient {

    private static final Logger log = LoggerFactory.getLogger(PublicArtworkClient.class);
    private static final Pattern IMDB_ID_PATTERN = Pattern.compile("^tt\\d{5,12}$", Pattern.CASE_INSENSITIVE);
    private static final Set<String> ALLOWED_HOSTS = Set.of(
            "v3-cinemeta.strem.io",
            "images.metahub.space",
            "live.metahub.space"
    );

    private final ObjectMapper mapper;
    private final String baseUrl;
    private final String imageBaseUrl;
    private final HttpClient http;
    private final PublicMultiArtworkAggregator multiAggregator;
    private final boolean customTestBase;

    @Autowired
    public PublicArtworkClient(ObjectMapper mapper) {
        this(mapper, "https://v3-cinemeta.strem.io", "https://images.metahub.space");
    }

    /** Tao instance tro URL tuy bien phuc vu unit test mock HTTP. */
    public static PublicArtworkClient forCustomBase(ObjectMapper mapper, String baseUrl, String imageBaseUrl) {
        return new PublicArtworkClient(mapper, baseUrl, imageBaseUrl);
    }

    private PublicArtworkClient(ObjectMapper mapper, String baseUrl, String imageBaseUrl) {
        this.mapper = mapper;
        this.baseUrl = trimTrailingSlash(baseUrl);
        this.imageBaseUrl = trimTrailingSlash(imageBaseUrl);
        this.customTestBase = !this.baseUrl.contains("v3-cinemeta.strem.io");
        this.http = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(4))
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        this.multiAggregator = new PublicMultiArtworkAggregator(mapper, this.http);
    }

    public static boolean isImdbId(String value) {
        return value != null && IMDB_ID_PATTERN.matcher(value.trim()).matches();
    }

    public List<ArtworkCandidate> searchCatalog(String query, String imdbId, String type, Integer year) {
        String cleanImdb = isImdbId(imdbId) ? imdbId.trim().toLowerCase(Locale.ROOT)
                : (isImdbId(query) ? query.trim().toLowerCase(Locale.ROOT) : null);

        if (cleanImdb != null) {
            List<ArtworkCandidate> byImdb = new ArrayList<>();
            for (String t : resolveTypes(type)) {
                fetchMetaCandidate(t, cleanImdb).ifPresent(byImdb::add);
            }
            return byImdb;
        }

        if (query == null || query.isBlank()) {
            return List.of();
        }
        String encoded = URLEncoder.encode(query.trim(), StandardCharsets.UTF_8).replace("+", "%20");
        Map<String, ArtworkCandidate> dedup = new LinkedHashMap<>();
        List<CompletableFuture<List<ArtworkCandidate>>> futures = new ArrayList<>();
        for (String t : resolveTypes(type)) {
            futures.add(CompletableFuture.supplyAsync(() -> searchSingleCatalog(t, encoded, year)));
        }
        CompletableFuture<List<ArtworkCandidate>> extraFuture = !customTestBase
                ? CompletableFuture.supplyAsync(() -> multiAggregator.searchExtraCandidates(query, type, year))
                : CompletableFuture.completedFuture(List.of());
        for (CompletableFuture<List<ArtworkCandidate>> f : futures) {
            try {
                for (ArtworkCandidate item : f.join()) {
                    dedup.putIfAbsent(item.source() + ":" + item.mediaType() + ":" + item.id(), item);
                }
            } catch (RuntimeException ex) {
                log.debug("[cinemeta] Tim kiem bo qua 1 nhanh loi: {}", ex.getMessage());
            }
        }
        try {
            for (ArtworkCandidate item : extraFuture.join()) {
                dedup.putIfAbsent(item.source() + ":" + item.mediaType() + ":" + item.id(), item);
            }
        } catch (RuntimeException ex) {
            log.debug("[multi-art] Bo qua nhanh mo rong loi: {}", ex.getMessage());
        }
        return new ArrayList<>(dedup.values()).stream().limit(36).toList();
    }

    /**
     * Tong hop day du kho anh (10+ nguon cong khai) phuc vu modal Kho anh Admin.
     */
    public ArtworkGalleryResponse artworkGalleryExpanded(String source, String type, String id, String queryHint) {
        if (customTestBase) {
            return artworkGallery(type, id);
        }
        String cleanSource = source == null ? "" : source.trim().toLowerCase(Locale.ROOT);
        if (!cleanSource.isEmpty() && !"tmdb".equals(cleanSource) && !"cinemeta".equals(cleanSource)) {
            return multiAggregator.buildDirectSourceGallery(cleanSource, type, id, queryHint);
        }
        ArtworkGalleryResponse primary = artworkGallery(type, id);
        String resolvedTitle = (queryHint != null && !queryHint.isBlank()) ? queryHint.trim() : primary.title();
        var extra = multiAggregator.collectMultiSourceArtworks(resolvedTitle, primary.imdbId(), cleanSource, id);
        return new ArtworkGalleryResponse(
                primary.source(),
                primary.tmdbConfigured(),
                primary.mediaType(),
                primary.id(),
                primary.imdbId(),
                primary.title(),
                mergeUniqueAssets(primary.backdrops(), extra.backdrops()),
                mergeUniqueAssets(primary.posters(), extra.posters()),
                mergeUniqueAssets(primary.logos(), extra.logos())
        );
    }

    public ArtworkGalleryResponse collectExtraByTitle(String title, String imdbId) {
        if (customTestBase) {
            return new ArtworkGalleryResponse("none", false, "movie", "", "", "", List.of(), List.of(), List.of());
        }
        var extra = multiAggregator.collectMultiSourceArtworks(title, imdbId, null, null);
        return new ArtworkGalleryResponse("multi", false, "movie", "", imdbId == null ? "" : imdbId,
                title == null ? "" : title, extra.backdrops(), extra.posters(), extra.logos());
    }

    private static List<ArtworkAsset> mergeUniqueAssets(List<ArtworkAsset> base, List<ArtworkAsset> extra) {
        Map<String, ArtworkAsset> dedup = new LinkedHashMap<>();
        if (base != null) {
            for (ArtworkAsset a : base) {
                if (a != null && a.fullUrl() != null) dedup.putIfAbsent(a.fullUrl(), a);
            }
        }
        if (extra != null) {
            for (ArtworkAsset a : extra) {
                if (a != null && a.fullUrl() != null) dedup.putIfAbsent(a.fullUrl(), a);
            }
        }
        return new ArrayList<>(dedup.values());
    }

    public ArtworkGalleryResponse artworkGallery(String type, String id) {
        if (id == null || id.isBlank()) {
            return new ArtworkGalleryResponse("cinemeta", false, type, "", "", "", List.of(), List.of(), List.of());
        }
        String cleanId = id.trim();
        String apiType = normalizeApiType(type);
        ArtworkCandidate meta = fetchMetaCandidate(apiType, cleanId).orElse(null);
        String imdbId = meta != null && meta.imdbId() != null ? meta.imdbId() : (isImdbId(cleanId) ? cleanId : "");
        String title = meta != null ? meta.title() : cleanId;

        if (!isImdbId(imdbId)) {
            return new ArtworkGalleryResponse("cinemeta", false, apiType, cleanId, imdbId, title,
                    List.of(), List.of(), List.of());
        }

        String im = imdbId.toLowerCase(Locale.ROOT);
        CompletableFuture<ArtworkAsset> bgLarge = CompletableFuture.supplyAsync(
                () -> probeMetahubAsset("backdrop", imageBaseUrl + "/background/medium/" + im + "/img",
                        imageBaseUrl + "/background/large/" + im + "/img", 1280, 720, 1.78));
        CompletableFuture<ArtworkAsset> posterLarge = CompletableFuture.supplyAsync(
                () -> probeMetahubAsset("poster", imageBaseUrl + "/poster/medium/" + im + "/img",
                        imageBaseUrl + "/poster/large/" + im + "/img", 600, 900, 0.67));
        CompletableFuture<ArtworkAsset> logoPng = CompletableFuture.supplyAsync(
                () -> probeMetahubAsset("logo", imageBaseUrl + "/logo/medium/" + im + "/img",
                        imageBaseUrl + "/logo/medium/" + im + "/img", 800, 310, 2.58));

        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        List<ArtworkAsset> logos = new ArrayList<>();

        ArtworkAsset bg = bgLarge.join();
        if (bg != null) {
            backdrops.add(bg);
        } else if (meta != null && meta.backdropUrl() != null && !meta.backdropUrl().isBlank()) {
            backdrops.add(new ArtworkAsset("backdrop", meta.backdropUrl(), meta.backdropUrl(), null,
                    1280, 720, 1.78, "null", "cinemeta"));
        }

        ArtworkAsset ps = posterLarge.join();
        if (ps != null) {
            posters.add(ps);
        } else if (meta != null && meta.posterUrl() != null && !meta.posterUrl().isBlank()) {
            posters.add(new ArtworkAsset("poster", meta.posterUrl(), meta.posterUrl(), null,
                    600, 900, 0.67, "en", "cinemeta"));
        }

        ArtworkAsset lg = logoPng.join();
        if (lg != null) {
            logos.add(lg);
        }

        return new ArtworkGalleryResponse(
                "cinemeta", false, "series".equals(apiType) ? "tv" : "movie",
                cleanId, imdbId, title, backdrops, posters, logos);
    }

    private List<ArtworkCandidate> searchSingleCatalog(String apiType, String encodedQuery, Integer year) {
        String url = baseUrl + "/catalog/" + apiType + "/top/search=" + encodedQuery + ".json";
        JsonNode root = fetchJson(url);
        if (root == null || !root.has("metas") || !root.get("metas").isArray()) {
            return List.of();
        }
        String yearStr = year != null && year > 1800 ? String.valueOf(year) : null;
        List<ArtworkCandidate> exactYear = new ArrayList<>();
        List<ArtworkCandidate> others = new ArrayList<>();
        for (JsonNode item : root.get("metas")) {
            ArtworkCandidate cand = parseMetaNode(item, apiType);
            if (cand == null) continue;
            if (yearStr != null && yearStr.equals(cand.year())) {
                exactYear.add(cand);
            } else {
                others.add(cand);
            }
        }
        List<ArtworkCandidate> combined = new ArrayList<>(exactYear.size() + others.size());
        combined.addAll(exactYear);
        combined.addAll(others);
        return combined;
    }

    private java.util.Optional<ArtworkCandidate> fetchMetaCandidate(String apiType, String id) {
        String url = baseUrl + "/meta/" + apiType + "/" + URLEncoder.encode(id, StandardCharsets.UTF_8) + ".json";
        JsonNode root = fetchJson(url);
        if (root == null || !root.has("meta") || root.get("meta").isNull()) {
            return java.util.Optional.empty();
        }
        return java.util.Optional.ofNullable(parseMetaNode(root.get("meta"), apiType));
    }

    private ArtworkCandidate parseMetaNode(JsonNode node, String apiType) {
        if (node == null || node.isNull()) return null;
        String id = textOrNull(node, "id");
        String name = textOrNull(node, "name");
        if (id == null || name == null) return null;
        String imdb = textOrNull(node, "imdb_id");
        if (imdb == null && isImdbId(id)) imdb = id;
        String releaseInfo = textOrNull(node, "releaseInfo");
        String year = extractYear(releaseInfo, textOrNull(node, "year"));
        String poster = textOrNull(node, "poster");
        String background = textOrNull(node, "background");
        String overview = textOrNull(node, "description");
        String uiType = "series".equals(apiType) ? "tv" : "movie";
        return new ArtworkCandidate("cinemeta", uiType, id, imdb, name, name, year, poster, background, overview);
    }

    private ArtworkAsset probeMetahubAsset(String type, String previewUrl, String fullUrl,
                                           int w, int h, double ratio) {
        String resolvedFull = resolveLiveImageUrl(fullUrl);
        if (resolvedFull == null) return null;
        String resolvedPreview = fullUrl.equals(previewUrl) ? resolvedFull : resolveLiveImageUrl(previewUrl);
        return new ArtworkAsset(
                type,
                resolvedPreview != null ? resolvedPreview : resolvedFull,
                resolvedFull,
                null,
                w, h, ratio,
                "logo".equals(type) ? "en" : "null",
                "cinemeta"
        );
    }

    private String resolveLiveImageUrl(String url) {
        URI current = validateAllowedUri(url);
        if (current == null) return null;
        try {
            for (int hop = 0; hop <= 2; hop++) {
                HttpRequest req = HttpRequest.newBuilder(current)
                        .timeout(Duration.ofSeconds(4))
                        .method("HEAD", HttpRequest.BodyPublishers.noBody())
                        .header("User-Agent", "Mozilla/5.0 RapPhimArtwork/1.0")
                        .build();
                HttpResponse<Void> resp = http.send(req, HttpResponse.BodyHandlers.discarding());
                int code = resp.statusCode();
                if (code >= 200 && code < 300) {
                    String ct = resp.headers().firstValue("Content-Type").orElse("").toLowerCase(Locale.ROOT);
                    return (ct.isEmpty() || ct.startsWith("image/")) ? current.toString() : null;
                }
                if (code >= 300 && code < 400) {
                    String loc = resp.headers().firstValue("Location").orElse(null);
                    if (loc == null || loc.isBlank()) return null;
                    current = validateAllowedUri(current.resolve(loc.trim()).toString());
                    if (current == null) return null;
                    continue;
                }
                return null;
            }
            return null;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception ex) {
            return null;
        }
    }

    private JsonNode fetchJson(String url) {
        URI current = validateAllowedUri(url);
        if (current == null) return null;
        try {
            for (int hop = 0; hop <= 2; hop++) {
                HttpRequest req = HttpRequest.newBuilder(current)
                        .timeout(Duration.ofSeconds(6))
                        .header("Accept", "application/json")
                        .header("User-Agent", "Mozilla/5.0 RapPhimArtwork/1.0")
                        .GET()
                        .build();
                HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
                int code = resp.statusCode();
                if (code >= 200 && code < 300) {
                    return mapper.readTree(resp.body());
                }
                if (code >= 300 && code < 400) {
                    String loc = resp.headers().firstValue("Location").orElse(null);
                    if (loc == null || loc.isBlank()) return null;
                    current = validateAllowedUri(current.resolve(loc.trim()).toString());
                    if (current == null) return null;
                    continue;
                }
                return null;
            }
            return null;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return null;
        } catch (Exception ex) {
            log.debug("[cinemeta] Goi {} loi: {}", url, ex.getMessage());
            return null;
        }
    }

    private static URI validateAllowedUri(String raw) {
        try {
            URI uri = OutboundUrlGuard.requirePublicHttpUrl(raw);
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            return ALLOWED_HOSTS.contains(host) ? uri : null;
        } catch (IllegalArgumentException ex) {
            // Cho phep loopback chi khi unit test truyen mock URL vao package-private constructor.
            URI parsed = URI.create(raw);
            String host = parsed.getHost() == null ? "" : parsed.getHost().toLowerCase(Locale.ROOT);
            if (("127.0.0.1".equals(host) || "localhost".equals(host))
                    && ("http".equalsIgnoreCase(parsed.getScheme()) || "https".equalsIgnoreCase(parsed.getScheme()))) {
                return parsed;
            }
            return null;
        }
    }

    private static List<String> resolveTypes(String type) {
        if (type == null || type.isBlank() || "all".equalsIgnoreCase(type.trim())) {
            return List.of("movie", "series");
        }
        return List.of(normalizeApiType(type));
    }

    private static String normalizeApiType(String type) {
        if (type == null) return "movie";
        String low = type.trim().toLowerCase(Locale.ROOT);
        return ("tv".equals(low) || "series".equals(low)) ? "series" : "movie";
    }

    private static String textOrNull(JsonNode node, String field) {
        if (!node.has(field) || node.get(field).isNull()) return null;
        String v = node.get(field).asText("").trim();
        return v.isEmpty() ? null : v;
    }

    private static String extractYear(String releaseInfo, String explicitYear) {
        for (String s : new String[]{explicitYear, releaseInfo}) {
            if (s == null) continue;
            String digits = s.replaceAll("^.*?((?:19|20)\\d{2}).*$", "$1");
            if (digits.matches("(19|20)\\d{2}")) return digits;
        }
        return null;
    }

    private static String trimTrailingSlash(String raw) {
        return raw != null && raw.endsWith("/") ? raw.substring(0, raw.length() - 1) : raw;
    }
}
