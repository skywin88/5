package com.rapphim.warehouse.provider.tmdb;

import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkAsset;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkCandidate;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Tong hop kho anh chat luong cao tu 10+ nguon cong khai uy tin khong can API key:
 * Cinemeta, Metahub, Live Metahub, TVMaze, Kitsu, AniList, Shikimori, IMDb Suggestion,
 * Apple iTunes HD, Wikipedia PageImages va Wikimedia Commons.
 */
final class PublicMultiArtworkAggregator {

    private static final Logger log = LoggerFactory.getLogger(PublicMultiArtworkAggregator.class);
    private static final Pattern YEAR_PATTERN = Pattern.compile("((?:19|20)\\d{2})");

    private static final Set<String> ALLOWED_API_HOSTS = Set.of(
            "api.tvmaze.com",
            "kitsu.io",
            "graphql.anilist.co",
            "shikimori.one",
            "v3.sg.media-imdb.com",
            "itunes.apple.com",
            "en.wikipedia.org",
            "commons.wikimedia.org",
            "live.metahub.space"
    );

    private static final Set<String> TRUSTED_CDN_HOSTS = Set.of(
            "images.metahub.space",
            "live.metahub.space",
            "static.tvmaze.com",
            "media.kitsu.app",
            "media.kitsu.io",
            "s4.anilist.co",
            "shikimori.one",
            "desu.shikimori.one",
            "nyaa.shikimori.one",
            "m.media-amazon.com",
            "is1-ssl.mzstatic.com",
            "is2-ssl.mzstatic.com",
            "is3-ssl.mzstatic.com",
            "is4-ssl.mzstatic.com",
            "is5-ssl.mzstatic.com",
            "upload.wikimedia.org"
    );

    private final ObjectMapper mapper;
    private final HttpClient http;

    PublicMultiArtworkAggregator(ObjectMapper mapper, HttpClient http) {
        this.mapper = mapper;
        this.http = http;
    }

    /**
     * Tim ung vien tu cac nguon bo sung song song (TVMaze, Kitsu, AniList, Shikimori, IMDb, iTunes, Wikipedia).
     */
    List<ArtworkCandidate> searchExtraCandidates(String query, String type, Integer year) {
        if (query == null || query.isBlank()) return List.of();
        String q = query.trim();
        String yearStr = year != null && year > 1800 ? String.valueOf(year) : null;

        List<CompletableFuture<List<ArtworkCandidate>>> futures = List.of(
                asyncList(() -> searchTvMazeCandidates(q, yearStr)),
                asyncList(() -> searchKitsuCandidates(q)),
                asyncList(() -> searchAniListCandidates(q)),
                asyncList(() -> searchShikimoriCandidates(q)),
                asyncList(() -> searchImdbSuggestionCandidates(q)),
                asyncList(() -> searchItunesCandidates(q, type)),
                asyncList(() -> searchWikipediaCandidates(q))
        );

        Map<String, ArtworkCandidate> dedup = new LinkedHashMap<>();
        for (CompletableFuture<List<ArtworkCandidate>> future : futures) {
            for (ArtworkCandidate cand : joinQuietly(future)) {
                dedup.putIfAbsent(cand.source() + ":" + cand.id(), cand);
            }
        }
        return new ArrayList<>(dedup.values());
    }

    /**
     * Thu thap Gallery (Backdrops 16:9, Posters, Logos PNG/SVG) tu toan bo 10+ nguon cho 1 tua phim.
     */
    MultiGalleryBundle collectMultiSourceArtworks(String title, String imdbId, String specificSource, String specificId) {
        String cleanTitle = cleanQueryTitle(title);
        String cleanImdb = PublicArtworkClient.isImdbId(imdbId) ? imdbId.trim().toLowerCase(Locale.ROOT) : "";

        CompletableFuture<MultiGalleryBundle> liveMetahubFut = asyncBundle(
                () -> cleanImdb.isEmpty() ? MultiGalleryBundle.empty() : collectLiveMetahub(cleanImdb));
        CompletableFuture<MultiGalleryBundle> tvMazeFut = asyncBundle(
                () -> collectTvMazeGallery(cleanTitle, "tvmaze".equalsIgnoreCase(specificSource) ? specificId : null));
        CompletableFuture<MultiGalleryBundle> kitsuFut = asyncBundle(
                () -> collectKitsuGallery(cleanTitle, "kitsu".equalsIgnoreCase(specificSource) ? specificId : null));
        CompletableFuture<MultiGalleryBundle> anilistFut = asyncBundle(
                () -> collectAniListGallery(cleanTitle, "anilist".equalsIgnoreCase(specificSource) ? specificId : null));
        CompletableFuture<MultiGalleryBundle> shikimoriFut = asyncBundle(
                () -> collectShikimoriGallery(cleanTitle, "shikimori".equalsIgnoreCase(specificSource) ? specificId : null));
        CompletableFuture<MultiGalleryBundle> imdbFut = asyncBundle(
                () -> collectImdbGallery(cleanTitle));
        CompletableFuture<MultiGalleryBundle> itunesFut = asyncBundle(
                () -> collectItunesGallery(cleanTitle));
        CompletableFuture<MultiGalleryBundle> wikiFut = asyncBundle(
                () -> collectWikipediaGallery(cleanTitle));
        CompletableFuture<MultiGalleryBundle> commonsFut = asyncBundle(
                () -> collectCommonsGallery(cleanTitle));

        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        List<ArtworkAsset> logos = new ArrayList<>();

        for (CompletableFuture<MultiGalleryBundle> f : List.of(
                liveMetahubFut, tvMazeFut, anilistFut, shikimoriFut, kitsuFut,
                imdbFut, itunesFut, wikiFut, commonsFut)) {
            MultiGalleryBundle b = joinBundleQuietly(f);
            backdrops.addAll(b.backdrops());
            posters.addAll(b.posters());
            logos.addAll(b.logos());
        }

        return new MultiGalleryBundle(dedupAssets(backdrops), dedupAssets(posters), dedupAssets(logos));
    }

    ArtworkGalleryResponse buildDirectSourceGallery(String source, String type, String id, String fallbackTitle) {
        String cleanSource = source == null ? "multi" : source.trim().toLowerCase(Locale.ROOT);
        String resolvedTitle = (fallbackTitle != null && !fallbackTitle.isBlank()) ? fallbackTitle.trim() : "";
        if (resolvedTitle.isEmpty() && id != null) {
            resolvedTitle = resolveTitleBySourceId(cleanSource, id.trim());
        }
        String imdbId = PublicArtworkClient.isImdbId(id) ? id.trim().toLowerCase(Locale.ROOT) : "";
        MultiGalleryBundle bundle = collectMultiSourceArtworks(resolvedTitle, imdbId, cleanSource, id);
        return new ArtworkGalleryResponse(
                cleanSource,
                false,
                type == null || type.isBlank() ? "movie" : type,
                id == null ? "" : id,
                imdbId,
                resolvedTitle.isEmpty() ? (id == null ? "" : id) : resolvedTitle,
                bundle.backdrops(),
                bundle.posters(),
                bundle.logos()
        );
    }

    private String resolveTitleBySourceId(String source, String id) {
        try {
            if ("tvmaze".equals(source) && id.matches("\\d+")) {
                JsonNode n = fetchJson("https://api.tvmaze.com/shows/" + id);
                if (n != null && n.hasNonNull("name")) return n.get("name").asText("");
            }
            if ("kitsu".equals(source) && id.matches("\\d+")) {
                JsonNode n = fetchJson("https://kitsu.io/api/edge/anime/" + id);
                JsonNode attrs = n != null ? n.path("data").path("attributes") : null;
                if (attrs != null) {
                    String t = attrs.path("canonicalTitle").asText("");
                    if (!t.isBlank()) return t;
                }
            }
            if ("anilist".equals(source) && id.matches("\\d+")) {
                JsonNode n = postAniList("query($id:Int){Media(id:$id){title{english romaji native}}}", Map.of("id", Integer.parseInt(id)));
                JsonNode t = n != null ? n.path("data").path("Media").path("title") : null;
                if (t != null) {
                    String en = t.path("english").asText("");
                    return !en.isBlank() ? en : t.path("romaji").asText("");
                }
            }
            if ("shikimori".equals(source) && id.matches("\\d+")) {
                JsonNode n = fetchJson("https://shikimori.one/api/animes/" + id);
                if (n != null && n.hasNonNull("name")) return n.get("name").asText("");
            }
        } catch (RuntimeException ignored) {
        }
        return "";
    }

    // ------------------------------------------------------------------ TVMaze
    private List<ArtworkCandidate> searchTvMazeCandidates(String q, String yearStr) {
        JsonNode arr = fetchJson("https://api.tvmaze.com/search/shows?q=" + encode(q));
        if (arr == null || !arr.isArray()) return List.of();
        List<ArtworkCandidate> out = new ArrayList<>();
        for (JsonNode row : arr) {
            if (out.size() >= 6) break;
            JsonNode show = row.path("show");
            String id = show.path("id").asText("");
            String name = show.path("name").asText("");
            if (id.isBlank() || name.isBlank()) continue;
            String imdb = show.path("externals").path("imdb").asText("");
            String year = extractYear(show.path("premiered").asText(""));
            if (yearStr != null && year != null && !year.equals(yearStr) && out.size() >= 2) continue;
            String poster = sanitizeImageUrl(show.path("image").path("original").asText(""));
            if (poster == null) poster = sanitizeImageUrl(show.path("image").path("medium").asText(""));
            String summary = stripHtml(show.path("summary").asText(""));
            out.add(new ArtworkCandidate("tvmaze", "tv", id, imdb.isBlank() ? null : imdb,
                    name, name, year, poster, null, summary));
        }
        return out;
    }

    private MultiGalleryBundle collectTvMazeGallery(String title, String showId) {
        String resolvedShowId = showId;
        if (resolvedShowId == null || !resolvedShowId.matches("\\d+")) {
            if (title.isEmpty()) return MultiGalleryBundle.empty();
            JsonNode arr = fetchJson("https://api.tvmaze.com/search/shows?q=" + encode(title));
            if (arr != null && arr.isArray() && !arr.isEmpty()) {
                resolvedShowId = arr.get(0).path("show").path("id").asText("");
            }
        }
        if (resolvedShowId == null || !resolvedShowId.matches("\\d+")) return MultiGalleryBundle.empty();
        JsonNode imgs = fetchJson("https://api.tvmaze.com/shows/" + resolvedShowId + "/images");
        if (imgs == null || !imgs.isArray()) return MultiGalleryBundle.empty();

        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        List<ArtworkAsset> logos = new ArrayList<>();
        for (JsonNode img : imgs) {
            String kind = img.path("type").asText("").toLowerCase(Locale.ROOT);
            JsonNode orig = img.path("resolutions").path("original");
            JsonNode med = img.path("resolutions").path("medium");
            String fullUrl = sanitizeImageUrl(orig.path("url").asText(""));
            if (fullUrl == null) continue;
            String prevUrl = sanitizeImageUrl(med.path("url").asText(""));
            int w = orig.path("width").asInt(kind.equals("poster") ? 680 : 1280);
            int h = orig.path("height").asInt(kind.equals("poster") ? 1000 : 720);
            double ratio = h > 0 ? Math.round((double) w / h * 100.0) / 100.0 : 1.78;
            if ("background".equals(kind) || "banner".equals(kind)) {
                backdrops.add(new ArtworkAsset("backdrop", prevUrl != null ? prevUrl : fullUrl, fullUrl,
                        null, w, h, ratio, "null", "tvmaze"));
            } else if ("typography".equals(kind)) {
                logos.add(new ArtworkAsset("logo", prevUrl != null ? prevUrl : fullUrl, fullUrl,
                        null, w, h, ratio, "en", "tvmaze"));
            } else if ("poster".equals(kind)) {
                posters.add(new ArtworkAsset("poster", prevUrl != null ? prevUrl : fullUrl, fullUrl,
                        null, w, h, ratio, "en", "tvmaze"));
            }
        }
        return new MultiGalleryBundle(backdrops, posters, logos);
    }

    // ------------------------------------------------------------------ Live Metahub
    private MultiGalleryBundle collectLiveMetahub(String imdbId) {
        String bg = probeLiveImage("https://live.metahub.space/background/large/" + imdbId + "/img");
        String ps = probeLiveImage("https://live.metahub.space/poster/large/" + imdbId + "/img");
        String lg = probeLiveImage("https://live.metahub.space/logo/medium/" + imdbId + "/img");
        List<ArtworkAsset> backdrops = bg == null ? List.of()
                : List.of(new ArtworkAsset("backdrop", bg, bg, null, 1280, 720, 1.78, "null", "live_metahub"));
        List<ArtworkAsset> posters = ps == null ? List.of()
                : List.of(new ArtworkAsset("poster", ps, ps, null, 600, 900, 0.67, "en", "live_metahub"));
        List<ArtworkAsset> logos = lg == null ? List.of()
                : List.of(new ArtworkAsset("logo", lg, lg, null, 800, 310, 2.58, "en", "live_metahub"));
        return new MultiGalleryBundle(backdrops, posters, logos);
    }

    // ------------------------------------------------------------------ Kitsu
    private List<ArtworkCandidate> searchKitsuCandidates(String q) {
        JsonNode root = fetchJson("https://kitsu.io/api/edge/anime?page[limit]=5&filter[text]=" + encode(q));
        JsonNode data = root != null ? root.path("data") : null;
        if (data == null || !data.isArray()) return List.of();
        List<ArtworkCandidate> out = new ArrayList<>();
        for (JsonNode row : data) {
            String id = row.path("id").asText("");
            JsonNode attrs = row.path("attributes");
            String title = attrs.path("canonicalTitle").asText("");
            if (id.isBlank() || title.isBlank()) continue;
            String orig = attrs.path("titles").path("en_jp").asText(title);
            String year = extractYear(attrs.path("startDate").asText(""));
            String poster = sanitizeImageUrl(attrs.path("posterImage").path("large").asText(""));
            String cover = sanitizeImageUrl(attrs.path("coverImage").path("original").asText(""));
            String syn = attrs.path("synopsis").asText("");
            out.add(new ArtworkCandidate("kitsu", "tv", id, null, title, orig, year, poster, cover, syn));
        }
        return out;
    }

    private MultiGalleryBundle collectKitsuGallery(String title, String kitsuId) {
        List<JsonNode> items = new ArrayList<>();
        if (kitsuId != null && kitsuId.matches("\\d+")) {
            JsonNode single = fetchJson("https://kitsu.io/api/edge/anime/" + kitsuId);
            if (single != null && single.has("data")) items.add(single.get("data"));
        } else if (!title.isEmpty()) {
            JsonNode root = fetchJson("https://kitsu.io/api/edge/anime?page[limit]=4&filter[text]=" + encode(title));
            if (root != null && root.path("data").isArray()) {
                root.path("data").forEach(items::add);
            }
        }
        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        for (JsonNode row : items) {
            JsonNode attrs = row.path("attributes");
            JsonNode cover = attrs.path("coverImage");
            String coverOrig = sanitizeImageUrl(cover.path("original").asText(""));
            if (coverOrig == null) coverOrig = sanitizeImageUrl(cover.path("large").asText(""));
            String coverPrev = sanitizeImageUrl(cover.path("small").asText(""));
            if (coverOrig != null) {
                JsonNode dims = cover.path("meta").path("dimensions").path("large");
                int w = dims.path("width").asInt(1600);
                int h = dims.path("height").asInt(500);
                backdrops.add(new ArtworkAsset("backdrop", coverPrev != null ? coverPrev : coverOrig, coverOrig,
                        null, w, h, h > 0 ? Math.round((double) w / h * 100.0) / 100.0 : 2.4, "null", "kitsu"));
            }
            JsonNode poster = attrs.path("posterImage");
            String pOrig = sanitizeImageUrl(poster.path("original").asText(""));
            if (pOrig == null) pOrig = sanitizeImageUrl(poster.path("large").asText(""));
            String pPrev = sanitizeImageUrl(poster.path("medium").asText(""));
            if (pOrig != null) {
                JsonNode dims = poster.path("meta").path("dimensions").path("large");
                int w = dims.path("width").asInt(550);
                int h = dims.path("height").asInt(780);
                posters.add(new ArtworkAsset("poster", pPrev != null ? pPrev : pOrig, pOrig,
                        null, w, h, h > 0 ? Math.round((double) w / h * 100.0) / 100.0 : 0.71, "null", "kitsu"));
            }
        }
        return new MultiGalleryBundle(backdrops, posters, List.of());
    }

    // ------------------------------------------------------------------ AniList
    private List<ArtworkCandidate> searchAniListCandidates(String q) {
        String gql = """
                query($q:String){Page(page:1,perPage:5){media(search:$q,sort:POPULARITY_DESC){
                  id seasonYear bannerImage coverImage{extraLarge large}
                  title{english romaji native} description(asHtml:false)
                }}}""";
        JsonNode root = postAniList(gql, Map.of("q", q));
        JsonNode list = root != null ? root.path("data").path("Page").path("media") : null;
        if (list == null || !list.isArray()) return List.of();
        List<ArtworkCandidate> out = new ArrayList<>();
        for (JsonNode m : list) {
            String id = m.path("id").asText("");
            String en = m.path("title").path("english").asText("");
            String romaji = m.path("title").path("romaji").asText("");
            String title = !en.isBlank() ? en : romaji;
            if (id.isBlank() || title.isBlank()) continue;
            String year = m.hasNonNull("seasonYear") ? m.get("seasonYear").asText() : null;
            String poster = sanitizeImageUrl(m.path("coverImage").path("extraLarge").asText(""));
            if (poster == null) poster = sanitizeImageUrl(m.path("coverImage").path("large").asText(""));
            String banner = sanitizeImageUrl(m.path("bannerImage").asText(""));
            String desc = stripHtml(m.path("description").asText(""));
            out.add(new ArtworkCandidate("anilist", "tv", id, null, title, romaji, year, poster, banner, desc));
        }
        return out;
    }

    private MultiGalleryBundle collectAniListGallery(String title, String mediaId) {
        if (mediaId != null && mediaId.matches("\\d+")) {
            JsonNode root = postAniList(
                    "query($id:Int){Media(id:$id){bannerImage coverImage{extraLarge large}}}",
                    Map.of("id", Integer.parseInt(mediaId)));
            JsonNode m = root != null ? root.path("data").path("Media") : null;
            if (m != null && !m.isMissingNode() && !m.isNull()) {
                return extractAniListBundle(List.of(m));
            }
        }
        if (title.isEmpty()) return MultiGalleryBundle.empty();
        JsonNode root = postAniList(
                "query($q:String){Page(page:1,perPage:4){media(search:$q,sort:POPULARITY_DESC){bannerImage coverImage{extraLarge large}}}}",
                Map.of("q", title));
        JsonNode list = root != null ? root.path("data").path("Page").path("media") : null;
        if (list == null || !list.isArray()) return MultiGalleryBundle.empty();
        List<JsonNode> nodes = new ArrayList<>();
        list.forEach(nodes::add);
        return extractAniListBundle(nodes);
    }

    private MultiGalleryBundle extractAniListBundle(List<JsonNode> nodes) {
        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        for (JsonNode m : nodes) {
            String banner = sanitizeImageUrl(m.path("bannerImage").asText(""));
            if (banner != null) {
                backdrops.add(new ArtworkAsset("backdrop", banner, banner, null, 1900, 400, 4.75, "null", "anilist"));
            }
            String cover = sanitizeImageUrl(m.path("coverImage").path("extraLarge").asText(""));
            if (cover == null) cover = sanitizeImageUrl(m.path("coverImage").path("large").asText(""));
            String prev = sanitizeImageUrl(m.path("coverImage").path("large").asText(""));
            if (cover != null) {
                posters.add(new ArtworkAsset("poster", prev != null ? prev : cover, cover,
                        null, 900, 1280, 0.7, "null", "anilist"));
            }
        }
        return new MultiGalleryBundle(backdrops, posters, List.of());
    }

    // ------------------------------------------------------------------ Shikimori
    private List<ArtworkCandidate> searchShikimoriCandidates(String q) {
        JsonNode arr = fetchJson("https://shikimori.one/api/animes?limit=5&search=" + encode(q));
        if (arr == null || !arr.isArray()) return List.of();
        List<ArtworkCandidate> out = new ArrayList<>();
        for (JsonNode a : arr) {
            String id = a.path("id").asText("");
            String name = a.path("name").asText("");
            if (id.isBlank() || name.isBlank()) continue;
            String orig = sanitizeShikimoriUrl(a.path("image").path("original").asText(""));
            String year = extractYear(a.path("aired_on").asText(""));
            out.add(new ArtworkCandidate("shikimori", "tv", id, null, name, name, year, orig, null, null));
        }
        return out;
    }

    private MultiGalleryBundle collectShikimoriGallery(String title, String animeId) {
        String id = animeId;
        List<ArtworkAsset> posters = new ArrayList<>();
        List<ArtworkAsset> backdrops = new ArrayList<>();
        if ((id == null || !id.matches("\\d+")) && !title.isEmpty()) {
            JsonNode arr = fetchJson("https://shikimori.one/api/animes?limit=2&search=" + encode(title));
            if (arr != null && arr.isArray() && !arr.isEmpty()) {
                JsonNode first = arr.get(0);
                id = first.path("id").asText("");
                String p = sanitizeShikimoriUrl(first.path("image").path("original").asText(""));
                if (p != null) {
                    posters.add(new ArtworkAsset("poster", p, p, null, 700, 1000, 0.7, "null", "shikimori"));
                }
            }
        }
        if (id == null || !id.matches("\\d+")) return new MultiGalleryBundle(backdrops, posters, List.of());
        JsonNode shots = fetchJson("https://shikimori.one/api/animes/" + id + "/screenshots");
        if (shots != null && shots.isArray()) {
            int count = 0;
            for (JsonNode s : shots) {
                if (count >= 8) break;
                String orig = sanitizeShikimoriUrl(s.path("original").asText(""));
                String prev = sanitizeShikimoriUrl(s.path("preview").asText(""));
                if (orig == null) continue;
                backdrops.add(new ArtworkAsset("backdrop", prev != null ? prev : orig, orig,
                        null, 1280, 720, 1.78, "null", "shikimori"));
                count++;
            }
        }
        return new MultiGalleryBundle(backdrops, posters, List.of());
    }

    // ------------------------------------------------------------------ IMDb Suggestion
    private List<ArtworkCandidate> searchImdbSuggestionCandidates(String q) {
        JsonNode d = fetchImdbSuggestionNodes(q);
        if (d == null) return List.of();
        List<ArtworkCandidate> out = new ArrayList<>();
        for (JsonNode row : d) {
            if (out.size() >= 5) break;
            String id = row.path("id").asText("");
            String name = row.path("l").asText("");
            if (!PublicArtworkClient.isImdbId(id) || name.isBlank()) continue;
            String year = row.hasNonNull("y") ? row.get("y").asText() : null;
            String img = sanitizeImageUrl(row.path("i").path("imageUrl").asText(""));
            String qid = row.path("qid").asText("movie");
            String mediaType = qid.toLowerCase(Locale.ROOT).contains("tv") ? "tv" : "movie";
            out.add(new ArtworkCandidate("imdb", mediaType, id, id, name, name, year, img, null, null));
        }
        return out;
    }

    private MultiGalleryBundle collectImdbGallery(String title) {
        if (title.isEmpty()) return MultiGalleryBundle.empty();
        JsonNode d = fetchImdbSuggestionNodes(title);
        if (d == null) return MultiGalleryBundle.empty();
        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        int count = 0;
        for (JsonNode row : d) {
            if (count >= 5) break;
            JsonNode i = row.path("i");
            String rawUrl = sanitizeImageUrl(i.path("imageUrl").asText(""));
            if (rawUrl == null) continue;
            int w = i.path("width").asInt(800);
            int h = i.path("height").asInt(1200);
            String previewUrl = buildAmazonScaledUrl(rawUrl, 640);
            String fullUrl = buildAmazonScaledUrl(rawUrl, 1600);
            double ratio = h > 0 ? Math.round((double) w / h * 100.0) / 100.0 : 0.67;
            if (w >= h * 1.25) {
                backdrops.add(new ArtworkAsset("backdrop", previewUrl, fullUrl, null, w, h, ratio, "en", "imdb"));
            } else {
                posters.add(new ArtworkAsset("poster", previewUrl, fullUrl, null, w, h, ratio, "en", "imdb"));
            }
            count++;
        }
        return new MultiGalleryBundle(backdrops, posters, List.of());
    }

    private JsonNode fetchImdbSuggestionNodes(String q) {
        String clean = q.trim().toLowerCase(Locale.ROOT);
        if (clean.isEmpty()) return null;
        char first = clean.charAt(0);
        if (!Character.isLetterOrDigit(first)) first = 'a';
        JsonNode root = fetchJson("https://v3.sg.media-imdb.com/suggestion/" + first + "/" + encode(clean) + ".json");
        JsonNode d = root != null ? root.path("d") : null;
        return (d != null && d.isArray()) ? d : null;
    }

    // ------------------------------------------------------------------ Apple iTunes HD
    private List<ArtworkCandidate> searchItunesCandidates(String q, String type) {
        String entity = ("tv".equalsIgnoreCase(type) || "series".equalsIgnoreCase(type)) ? "tvSeason" : "movie";
        JsonNode root = fetchJson("https://itunes.apple.com/search?country=US&limit=4&entity=" + entity + "&term=" + encode(q));
        JsonNode results = root != null ? root.path("results") : null;
        if (results == null || !results.isArray()) return List.of();
        List<ArtworkCandidate> out = new ArrayList<>();
        for (JsonNode r : results) {
            String id = r.path("collectionId").asText(r.path("trackId").asText(""));
            String name = r.path("collectionName").asText(r.path("trackName").asText(""));
            if (id.isBlank() || name.isBlank()) continue;
            String art = sanitizeImageUrl(upgradeItunesArt(r.path("artworkUrl100").asText(""), 1200, 1200));
            String year = extractYear(r.path("releaseDate").asText(""));
            out.add(new ArtworkCandidate("itunes", "tv".equalsIgnoreCase(type) ? "tv" : "movie", id, null,
                    name, name, year, art, null, stripHtml(r.path("longDescription").asText(""))));
        }
        return out;
    }

    private MultiGalleryBundle collectItunesGallery(String title) {
        if (title.isEmpty()) return MultiGalleryBundle.empty();
        JsonNode root = fetchJson("https://itunes.apple.com/search?country=US&limit=4&term=" + encode(title));
        JsonNode results = root != null ? root.path("results") : null;
        if (results == null || !results.isArray()) return MultiGalleryBundle.empty();
        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        for (JsonNode r : results) {
            String raw = r.path("artworkUrl100").asText("");
            if (raw.isBlank()) continue;
            String prev = sanitizeImageUrl(upgradeItunesArt(raw, 600, 600));
            String fullSquare = sanitizeImageUrl(upgradeItunesArt(raw, 1400, 1400));
            String fullWide = sanitizeImageUrl(upgradeItunesArt(raw, 1600, 900));
            if (fullSquare != null) {
                posters.add(new ArtworkAsset("poster", prev != null ? prev : fullSquare, fullSquare,
                        null, 1400, 1400, 1.0, "en", "itunes"));
            }
            if (fullWide != null && !fullWide.equals(fullSquare)) {
                backdrops.add(new ArtworkAsset("backdrop", prev != null ? prev : fullWide, fullWide,
                        null, 1600, 900, 1.78, "en", "itunes"));
            }
        }
        return new MultiGalleryBundle(backdrops, posters, List.of());
    }

    // ------------------------------------------------------------------ Wikipedia & Wikimedia Commons
    private List<ArtworkCandidate> searchWikipediaCandidates(String q) {
        JsonNode root = fetchJson(
                "https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=4&prop=pageimages"
                        + "&piprop=original|thumbnail&pithumbsize=960&format=json&gsrsearch=" + encode(q));
        JsonNode pages = root != null ? root.path("query").path("pages") : null;
        if (pages == null || !pages.isObject()) return List.of();
        List<ArtworkCandidate> out = new ArrayList<>();
        pages.properties().forEach(entry -> {
            JsonNode page = entry.getValue();
            String id = page.path("pageid").asText("");
            String name = page.path("title").asText("");
            String orig = sanitizeWikiImage(page.path("original").path("source").asText(""));
            if (orig == null) orig = sanitizeWikiImage(page.path("thumbnail").path("source").asText(""));
            if (!id.isBlank() && !name.isBlank() && orig != null) {
                out.add(new ArtworkCandidate("wikipedia", "movie", id, null, name, name, null, orig, orig, null));
            }
        });
        return out;
    }

    private MultiGalleryBundle collectWikipediaGallery(String title) {
        if (title.isEmpty()) return MultiGalleryBundle.empty();
        JsonNode root = fetchJson(
                "https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=5&prop=pageimages"
                        + "&piprop=original|thumbnail&pithumbsize=1280&format=json&gsrsearch=" + encode(title));
        JsonNode pages = root != null ? root.path("query").path("pages") : null;
        if (pages == null || !pages.isObject()) return MultiGalleryBundle.empty();
        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> posters = new ArrayList<>();
        pages.properties().forEach(entry -> {
            JsonNode page = entry.getValue();
            JsonNode origNode = page.path("original");
            JsonNode thumbNode = page.path("thumbnail");
            String fullUrl = sanitizeWikiImage(origNode.path("source").asText(""));
            String prevUrl = sanitizeWikiImage(thumbNode.path("source").asText(""));
            if (fullUrl == null) fullUrl = prevUrl;
            if (fullUrl == null) return;
            int w = origNode.path("width").asInt(thumbNode.path("width").asInt(800));
            int h = origNode.path("height").asInt(thumbNode.path("height").asInt(1000));
            if (w < 300 || h < 200) return;
            double ratio = Math.round((double) w / h * 100.0) / 100.0;
            if (ratio >= 1.2) {
                backdrops.add(new ArtworkAsset("backdrop", prevUrl != null ? prevUrl : fullUrl, fullUrl,
                        null, w, h, ratio, "en", "wikipedia"));
            } else {
                posters.add(new ArtworkAsset("poster", prevUrl != null ? prevUrl : fullUrl, fullUrl,
                        null, w, h, ratio, "en", "wikipedia"));
            }
        });
        return new MultiGalleryBundle(backdrops, posters, List.of());
    }

    private MultiGalleryBundle collectCommonsGallery(String title) {
        if (title.isEmpty()) return MultiGalleryBundle.empty();
        JsonNode root = fetchJson(
                "https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=6"
                        + "&prop=imageinfo&iiprop=url|size|mime&format=json&gsrsearch=" + encode(title + " logo"));
        JsonNode pages = root != null ? root.path("query").path("pages") : null;
        if (pages == null || !pages.isObject()) return MultiGalleryBundle.empty();
        List<ArtworkAsset> backdrops = new ArrayList<>();
        List<ArtworkAsset> logos = new ArrayList<>();
        pages.properties().forEach(entry -> {
            JsonNode ii = entry.getValue().path("imageinfo");
            if (!ii.isArray() || ii.isEmpty()) return;
            JsonNode first = ii.get(0);
            String mime = first.path("mime").asText("").toLowerCase(Locale.ROOT);
            String fullUrl = sanitizeWikiImage(first.path("url").asText(""));
            if (fullUrl == null) return;
            int w = first.path("width").asInt(800);
            int h = first.path("height").asInt(400);
            if (w < 240 || h < 80) return;
            double ratio = Math.round((double) w / h * 100.0) / 100.0;
            if ("image/png".equals(mime) || "image/svg+xml".equals(mime)) {
                logos.add(new ArtworkAsset("logo", fullUrl, fullUrl, null, w, h, ratio, "en", "commons"));
            } else if (ratio >= 1.25 && w >= 600) {
                backdrops.add(new ArtworkAsset("backdrop", fullUrl, fullUrl, null, w, h, ratio, "null", "commons"));
            }
        });
        return new MultiGalleryBundle(backdrops, List.of(), logos);
    }

    // ------------------------------------------------------------------ HTTP & Helpers
    private String probeLiveImage(String url) {
        URI current = validateUri(url, true);
        if (current == null) return null;
        try {
            HttpRequest req = HttpRequest.newBuilder(current)
                    .timeout(Duration.ofSeconds(3))
                    .method("HEAD", HttpRequest.BodyPublishers.noBody())
                    .header("User-Agent", "Mozilla/5.0 RapPhimArtwork/1.0")
                    .build();
            HttpResponse<Void> resp = http.send(req, HttpResponse.BodyHandlers.discarding());
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                String ct = resp.headers().firstValue("Content-Type").orElse("").toLowerCase(Locale.ROOT);
                return (ct.isEmpty() || ct.startsWith("image/")) ? current.toString() : null;
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        } catch (Exception ignored) {
        }
        return null;
    }

    private JsonNode fetchJson(String url) {
        URI current = validateUri(url, false);
        if (current == null) return null;
        try {
            HttpRequest req = HttpRequest.newBuilder(current)
                    .timeout(Duration.ofSeconds(4))
                    .header("Accept", "application/json")
                    .header("User-Agent", "Mozilla/5.0 RapPhimArtwork/1.0")
                    .GET()
                    .build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                return mapper.readTree(resp.body());
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        } catch (Exception ex) {
            log.debug("[multi-art] Goi {} loi: {}", url, ex.getMessage());
        }
        return null;
    }

    private JsonNode postAniList(String query, Map<String, Object> variables) {
        URI uri = validateUri("https://graphql.anilist.co", false);
        if (uri == null) return null;
        try {
            String payload = mapper.writeValueAsString(Map.of("query", query, "variables", variables));
            HttpRequest req = HttpRequest.newBuilder(uri)
                    .timeout(Duration.ofSeconds(4))
                    .header("Content-Type", "application/json")
                    .header("Accept", "application/json")
                    .header("User-Agent", "Mozilla/5.0 RapPhimArtwork/1.0")
                    .POST(HttpRequest.BodyPublishers.ofString(payload, StandardCharsets.UTF_8))
                    .build();
            HttpResponse<String> resp = http.send(req, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
            if (resp.statusCode() >= 200 && resp.statusCode() < 300) {
                return mapper.readTree(resp.body());
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
        } catch (Exception ex) {
            log.debug("[multi-art] AniList loi: {}", ex.getMessage());
        }
        return null;
    }

    private static URI validateUri(String raw, boolean imageMode) {
        if (raw == null || raw.isBlank()) return null;
        try {
            URI uri = OutboundUrlGuard.requirePublicHttpUrl(raw.trim());
            String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
            Set<String> allowed = imageMode ? TRUSTED_CDN_HOSTS : ALLOWED_API_HOSTS;
            return allowed.contains(host) ? uri : null;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    private static String sanitizeImageUrl(String raw) {
        URI uri = validateUri(raw, true);
        return uri != null ? uri.toString() : null;
    }

    private static String sanitizeShikimoriUrl(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String candidate = raw.trim().startsWith("/") ? "https://shikimori.one" + raw.trim() : raw.trim();
        if (candidate.contains("missing_")) return null;
        return sanitizeImageUrl(candidate);
    }

    private static String sanitizeWikiImage(String raw) {
        String clean = sanitizeImageUrl(raw);
        if (clean == null) return null;
        String lower = clean.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg") || lower.endsWith(".png")
                || lower.endsWith(".webp") || lower.endsWith(".svg")) {
            return clean;
        }
        return null;
    }

    private static String upgradeItunesArt(String raw, int width, int height) {
        if (raw == null || raw.isBlank()) return "";
        return raw.replaceAll("/\\d+x\\d+bb\\.", "/" + width + "x" + height + "bb.");
    }

    private static String buildAmazonScaledUrl(String rawUrl, int maxDim) {
        int idx = rawUrl.indexOf("._V1");
        if (idx <= 0) return rawUrl;
        int dot = rawUrl.lastIndexOf('.');
        if (dot <= idx) return rawUrl;
        return rawUrl.substring(0, idx) + "._V1_UX" + maxDim + "_" + rawUrl.substring(dot);
    }

    private static List<ArtworkAsset> dedupAssets(List<ArtworkAsset> list) {
        if (list == null || list.isEmpty()) return List.of();
        Map<String, ArtworkAsset> dedup = new LinkedHashMap<>();
        for (ArtworkAsset item : list) {
            if (item == null || item.fullUrl() == null || item.fullUrl().isBlank()) continue;
            dedup.putIfAbsent(item.fullUrl().trim(), item);
        }
        List<ArtworkAsset> sorted = new ArrayList<>(dedup.values());
        sorted.sort(Comparator.comparingInt((ArtworkAsset a) -> a.width() != null ? a.width() : 0).reversed());
        return sorted;
    }

    private static CompletableFuture<List<ArtworkCandidate>> asyncList(java.util.function.Supplier<List<ArtworkCandidate>> fn) {
        return CompletableFuture.supplyAsync(fn)
                .orTimeout(4, TimeUnit.SECONDS)
                .exceptionally(ex -> List.of());
    }

    private static CompletableFuture<MultiGalleryBundle> asyncBundle(java.util.function.Supplier<MultiGalleryBundle> fn) {
        return CompletableFuture.supplyAsync(fn)
                .orTimeout(4, TimeUnit.SECONDS)
                .exceptionally(ex -> MultiGalleryBundle.empty());
    }

    private static List<ArtworkCandidate> joinQuietly(CompletableFuture<List<ArtworkCandidate>> future) {
        try {
            List<ArtworkCandidate> list = future.join();
            return list != null ? list : List.of();
        } catch (Exception ex) {
            return List.of();
        }
    }

    private static MultiGalleryBundle joinBundleQuietly(CompletableFuture<MultiGalleryBundle> future) {
        try {
            MultiGalleryBundle b = future.join();
            return b != null ? b : MultiGalleryBundle.empty();
        } catch (Exception ex) {
            return MultiGalleryBundle.empty();
        }
    }

    private static String encode(String value) {
        return URLEncoder.encode(value, StandardCharsets.UTF_8).replace("+", "%20");
    }

    private static String cleanQueryTitle(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        if (PublicArtworkClient.isImdbId(trimmed) || trimmed.matches("\\d+")) return "";
        return trimmed;
    }

    private static String extractYear(String raw) {
        if (raw == null || raw.isBlank()) return null;
        Matcher m = YEAR_PATTERN.matcher(raw);
        return m.find() ? m.group(1) : null;
    }

    private static String stripHtml(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String clean = raw.replaceAll("<[^>]+>", " ").replaceAll("\\s+", " ").trim();
        return clean.isEmpty() ? null : clean;
    }

    record MultiGalleryBundle(
            List<ArtworkAsset> backdrops,
            List<ArtworkAsset> posters,
            List<ArtworkAsset> logos
    ) {
        static MultiGalleryBundle empty() {
            return new MultiGalleryBundle(List.of(), List.of(), List.of());
        }
    }
}
