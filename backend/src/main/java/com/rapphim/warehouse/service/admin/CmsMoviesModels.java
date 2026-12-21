package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.dto.Episode;
import com.rapphim.warehouse.dto.EpisodeServer;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Subtitle;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.provider.ProviderSupport;

import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Mo hinh du lieu, hang so gioi han bo nho va ham chuan hoa cho phim tu quan (CMS)
 * luu trong {@code cms-movies.json}.
 */
public final class CmsMoviesModels {

    private CmsMoviesModels() {}

    public static final int MAX_CMS_MOVIES = 200;
    public static final int MAX_EPISODES_PER_SERVER = 500;
    public static final int MAX_SERVERS_PER_MOVIE = 20;
    public static final int MAX_SUBTITLES_PER_MOVIE = 30;
    public static final int MAX_TAXONOMY_ITEMS = 30;
    public static final int MAX_PEOPLE_ITEMS = 50;

    public static final Set<String> VALID_TYPES = Set.of("single", "series", "tvshows", "hoathinh");
    public static final Set<String> VALID_STATUSES = Set.of("ongoing", "completed");

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CmsSubtitle(String lang, String label, String url) {
        @JsonCreator
        public static CmsSubtitle fromJson(
                @JsonProperty("lang") String lang,
                @JsonProperty("label") String label,
                @JsonProperty("url") String url
        ) {
            return new CmsSubtitle(lang, label, url);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CmsMovie(
            String id,
            String slug,
            String provider,
            String name,
            String originName,
            String content,
            String posterUrl,
            String thumbUrl,
            String trailerUrl,
            Integer year,
            String type,
            String status,
            String quality,
            String lang,
            String time,
            String episodeCurrent,
            String episodeTotal,
            List<String> actors,
            List<String> directors,
            List<Taxonomy> categories,
            List<Taxonomy> countries,
            List<EpisodeServer> servers,
            List<CmsSubtitle> subtitles,
            boolean hidden,
            boolean featured,
            String badge,
            String notice,
            int defaultServerIndex,
            String createdAt,
            String updatedAt
    ) {
        @JsonCreator
        public static CmsMovie fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("slug") String slug,
                @JsonProperty("provider") String provider,
                @JsonProperty("name") String name,
                @JsonProperty("originName") String originName,
                @JsonProperty("content") String content,
                @JsonProperty("posterUrl") String posterUrl,
                @JsonProperty("thumbUrl") String thumbUrl,
                @JsonProperty("trailerUrl") String trailerUrl,
                @JsonProperty("year") Integer year,
                @JsonProperty("type") String type,
                @JsonProperty("status") String status,
                @JsonProperty("quality") String quality,
                @JsonProperty("lang") String lang,
                @JsonProperty("time") String time,
                @JsonProperty("episodeCurrent") String episodeCurrent,
                @JsonProperty("episodeTotal") String episodeTotal,
                @JsonProperty("actors") List<String> actors,
                @JsonProperty("directors") List<String> directors,
                @JsonProperty("categories") List<Taxonomy> categories,
                @JsonProperty("countries") List<Taxonomy> countries,
                @JsonProperty("servers") List<EpisodeServer> servers,
                @JsonProperty("subtitles") List<CmsSubtitle> subtitles,
                @JsonProperty("hidden") Boolean hidden,
                @JsonProperty("featured") Boolean featured,
                @JsonProperty("badge") String badge,
                @JsonProperty("notice") String notice,
                @JsonProperty("defaultServerIndex") Integer defaultServerIndex,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt
        ) {
            return new CmsMovie(
                    id, slug,
                    (provider == null || provider.isBlank()) ? "cms" : provider,
                    name, originName, content, posterUrl, thumbUrl, trailerUrl, year,
                    type, status, quality, lang, time, episodeCurrent, episodeTotal,
                    actors == null ? List.of() : actors,
                    directors == null ? List.of() : directors,
                    categories == null ? List.of() : categories,
                    countries == null ? List.of() : countries,
                    servers == null ? List.of() : servers,
                    subtitles == null ? List.of() : subtitles,
                    Boolean.TRUE.equals(hidden),
                    Boolean.TRUE.equals(featured),
                    badge, notice,
                    defaultServerIndex == null ? 0 : defaultServerIndex,
                    createdAt, updatedAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedCmsMovies(List<CmsMovie> movies) {
        public static PersistedCmsMovies defaults() {
            return new PersistedCmsMovies(List.of());
        }

        public PersistedCmsMovies normalized() {
            if (movies == null || movies.isEmpty()) {
                return defaults();
            }
            Map<String, CmsMovie> bySlug = new LinkedHashMap<>();
            for (CmsMovie raw : movies) {
                if (bySlug.size() >= MAX_CMS_MOVIES) {
                    break;
                }
                CmsMovie clean = sanitizeMovie(raw, null, false);
                if (clean != null) {
                    bySlug.putIfAbsent(clean.slug(), clean);
                }
            }
            return new PersistedCmsMovies(List.copyOf(bySlug.values()));
        }
    }

    public static CmsMovie sanitizeMovie(CmsMovie input, CmsMovie existing, boolean strict) {
        if (input == null) {
            if (strict) {
                throw new IllegalArgumentException("Thiếu dữ liệu phim CMS.");
            }
            return null;
        }
        String name = cleanText(input.name(), 200, "");
        if (name.isEmpty()) {
            if (strict) {
                throw new IllegalArgumentException("Tên phim không được để trống.");
            }
            return null;
        }

        String rawSlug = cleanText(input.slug(), 180, "");
        String slug = ProviderSupport.slugify(rawSlug.isEmpty() ? name : rawSlug);
        if (slug == null || slug.isBlank()) {
            if (strict) {
                throw new IllegalArgumentException("Slug phim không hợp lệ.");
            }
            return null;
        }

        String id = cleanId(input.id(), existing != null ? existing.id() : null);
        List<EpisodeServer> cleanServers = sanitizeServers(input.servers());
        List<CmsSubtitle> cleanSubtitles = sanitizeSubtitles(input.subtitles());
        int serverIdx = cleanServers.isEmpty()
                ? 0
                : Math.max(0, Math.min(input.defaultServerIndex(), cleanServers.size() - 1));
        String now = Instant.now().toString();
        String createdAt = existing != null && existing.createdAt() != null && !existing.createdAt().isBlank()
                ? existing.createdAt()
                : (input.createdAt() != null && !input.createdAt().isBlank() ? input.createdAt() : now);
        String updatedAt = strict
                ? now
                : (input.updatedAt() != null && !input.updatedAt().isBlank() ? input.updatedAt() : now);

        return new CmsMovie(
                id,
                slug,
                "cms",
                name,
                cleanText(input.originName(), 200, ""),
                cleanText(input.content(), 8000, ""),
                sanitizeUrlOrPath(input.posterUrl(), ""),
                sanitizeUrlOrPath(input.thumbUrl(), ""),
                sanitizeUrlOrPath(input.trailerUrl(), ""),
                cleanYear(input.year()),
                normalizeType(input.type()),
                normalizeStatus(input.status()),
                cleanText(input.quality(), 32, "FHD"),
                cleanText(input.lang(), 48, "Vietsub"),
                cleanText(input.time(), 48, ""),
                cleanText(input.episodeCurrent(), 64, ""),
                cleanText(input.episodeTotal(), 32, ""),
                cleanStringList(input.actors(), MAX_PEOPLE_ITEMS, 80),
                cleanStringList(input.directors(), MAX_PEOPLE_ITEMS, 80),
                sanitizeTaxonomies(input.categories()),
                sanitizeTaxonomies(input.countries()),
                cleanServers,
                cleanSubtitles,
                input.hidden(),
                input.featured(),
                cleanText(input.badge(), 40, ""),
                cleanText(input.notice(), 300, ""),
                serverIdx,
                createdAt,
                updatedAt
        );
    }

    public static MovieSummary toMovieSummary(CmsMovie m) {
        return new MovieSummary(
                m.id(),
                m.slug(),
                m.name(),
                m.originName(),
                blankToNull(m.posterUrl()),
                blankToNull(m.thumbUrl()),
                m.year(),
                m.type(),
                m.quality(),
                m.lang(),
                m.time(),
                m.episodeCurrent(),
                m.categories(),
                m.countries(),
                null,
                null,
                "cms",
                m.updatedAt()
        );
    }

    public static MovieDetail toMovieDetail(CmsMovie m) {
        List<Subtitle> movieSubs = new ArrayList<>();
        if (m.subtitles() != null) {
            for (int i = 0; i < m.subtitles().size(); i++) {
                CmsSubtitle sub = m.subtitles().get(i);
                movieSubs.add(new Subtitle(sub.label(), sub.lang(), sub.url(), i == 0));
            }
        }
        List<EpisodeServer> enrichedServers = new ArrayList<>(m.servers().size());
        for (EpisodeServer server : m.servers()) {
            List<Episode> enrichedEps = new ArrayList<>(server.episodes().size());
            for (Episode ep : server.episodes()) {
                List<Subtitle> merged = mergeSubtitles(ep.subtitles(), movieSubs);
                enrichedEps.add(new Episode(
                        ep.name(), ep.slug(), ep.filename(),
                        ep.linkEmbed(), ep.linkM3u8(), ep.linkDirect(), merged
                ));
            }
            enrichedServers.add(new EpisodeServer(server.serverName(), List.copyOf(enrichedEps)));
        }
        return new MovieDetail(
                m.id(),
                m.slug(),
                m.name(),
                m.originName(),
                m.content(),
                blankToNull(m.posterUrl()),
                blankToNull(m.thumbUrl()),
                blankToNull(m.trailerUrl()),
                m.year(),
                m.type(),
                m.status(),
                m.quality(),
                m.lang(),
                m.time(),
                m.episodeCurrent(),
                m.episodeTotal(),
                m.actors(),
                m.directors(),
                m.categories(),
                m.countries(),
                List.copyOf(enrichedServers),
                null,
                null,
                "cms",
                m.updatedAt()
        );
    }

    private static List<Subtitle> mergeSubtitles(List<Subtitle> epSubs, List<Subtitle> movieSubs) {
        if ((epSubs == null || epSubs.isEmpty()) && movieSubs.isEmpty()) {
            return List.of();
        }
        if (epSubs == null || epSubs.isEmpty()) {
            return List.copyOf(movieSubs);
        }
        if (movieSubs.isEmpty()) {
            return epSubs;
        }
        Set<String> seenUrls = new LinkedHashSet<>();
        List<Subtitle> merged = new ArrayList<>();
        for (Subtitle s : epSubs) {
            if (s != null && s.url() != null && seenUrls.add(s.url())) {
                merged.add(s);
            }
        }
        for (Subtitle s : movieSubs) {
            if (seenUrls.add(s.url())) {
                merged.add(new Subtitle(s.label(), s.lang(), s.url(), false));
            }
        }
        return List.copyOf(merged);
    }

    private static List<EpisodeServer> sanitizeServers(List<EpisodeServer> rawServers) {
        if (rawServers == null || rawServers.isEmpty()) {
            return List.of();
        }
        List<EpisodeServer> out = new ArrayList<>();
        for (int sIdx = 0; sIdx < rawServers.size() && out.size() < MAX_SERVERS_PER_MOVIE; sIdx++) {
            EpisodeServer raw = rawServers.get(sIdx);
            if (raw == null) continue;
            String serverName = cleanText(raw.serverName(), 80, "Server #" + (sIdx + 1));
            List<Episode> cleanEps = new ArrayList<>();
            if (raw.episodes() != null) {
                for (int eIdx = 0; eIdx < raw.episodes().size() && cleanEps.size() < MAX_EPISODES_PER_SERVER; eIdx++) {
                    Episode ep = raw.episodes().get(eIdx);
                    if (ep == null) continue;
                    String epName = cleanText(ep.name(), 120, "Tập " + (eIdx + 1));
                    String epSlugRaw = cleanText(ep.slug(), 120, "");
                    String epSlug = ProviderSupport.slugify(epSlugRaw.isEmpty() ? epName : epSlugRaw);
                    if (epSlug == null || epSlug.isBlank()) {
                        epSlug = "tap-" + (eIdx + 1);
                    }
                    cleanEps.add(new Episode(
                            epName,
                            epSlug,
                            cleanText(ep.filename(), 200, ""),
                            sanitizeUrlOrPath(ep.linkEmbed(), ""),
                            sanitizeUrlOrPath(ep.linkM3u8(), ""),
                            blankToNull(sanitizeUrlOrPath(ep.linkDirect(), "")),
                            sanitizeEpisodeSubtitles(ep.subtitles())
                    ));
                }
            }
            out.add(new EpisodeServer(serverName, List.copyOf(cleanEps)));
        }
        return List.copyOf(out);
    }

    private static List<Subtitle> sanitizeEpisodeSubtitles(List<Subtitle> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<Subtitle> out = new ArrayList<>();
        for (Subtitle sub : raw) {
            if (sub == null || out.size() >= MAX_SUBTITLES_PER_MOVIE) continue;
            String url = sanitizeUrlOrPath(sub.url(), "");
            if (url.isEmpty()) continue;
            out.add(new Subtitle(
                    cleanText(sub.label(), 60, "Phụ đề"),
                    cleanText(sub.lang(), 16, "vi").toLowerCase(Locale.ROOT),
                    url,
                    sub.defaultTrack()
            ));
        }
        return List.copyOf(out);
    }

    private static List<CmsSubtitle> sanitizeSubtitles(List<CmsSubtitle> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<CmsSubtitle> out = new ArrayList<>();
        for (CmsSubtitle sub : raw) {
            if (sub == null || out.size() >= MAX_SUBTITLES_PER_MOVIE) continue;
            String url = sanitizeUrlOrPath(sub.url(), "");
            if (url.isEmpty()) continue;
            out.add(new CmsSubtitle(
                    cleanText(sub.lang(), 16, "vi").toLowerCase(Locale.ROOT),
                    cleanText(sub.label(), 60, "Phụ đề"),
                    url
            ));
        }
        return List.copyOf(out);
    }

    private static List<Taxonomy> sanitizeTaxonomies(List<Taxonomy> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        Map<String, Taxonomy> dedup = new LinkedHashMap<>();
        for (Taxonomy item : raw) {
            if (item == null || dedup.size() >= MAX_TAXONOMY_ITEMS) continue;
            String name = cleanText(item.name(), 80, "");
            String slugRaw = cleanText(item.slug(), 80, "");
            String slug = ProviderSupport.slugify(slugRaw.isEmpty() ? name : slugRaw);
            if (slug == null || slug.isBlank()) continue;
            String resolvedName = name.isEmpty() ? slug : name;
            String id = cleanText(item.id(), 64, slug);
            dedup.putIfAbsent(slug, new Taxonomy(id, resolvedName, slug));
        }
        return List.copyOf(dedup.values());
    }

    private static List<String> cleanStringList(List<String> raw, int maxItems, int maxLen) {
        if (raw == null || raw.isEmpty()) return List.of();
        Set<String> seen = new LinkedHashSet<>();
        for (String item : raw) {
            if (seen.size() >= maxItems) break;
            String clean = cleanText(item, maxLen, "");
            if (!clean.isEmpty()) seen.add(clean);
        }
        return List.copyOf(seen);
    }

    public static String normalizeType(String raw) {
        if (raw == null || raw.isBlank()) return "single";
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "series", "phim-bo" -> "series";
            case "tvshows", "tv-shows", "tv_shows" -> "tvshows";
            case "hoathinh", "hoat-hinh", "anime" -> "hoathinh";
            case "single", "phim-le" -> "single";
            default -> "single";
        };
    }

    public static String normalizeStatus(String raw) {
        if (raw == null || raw.isBlank()) return "ongoing";
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "completed", "hoan-tat", "full" -> "completed";
            default -> "ongoing";
        };
    }

    private static Integer cleanYear(Integer year) {
        if (year == null || year <= 0) return null;
        return Math.max(1900, Math.min(2100, year));
    }

    private static String cleanId(String raw, String existingId) {
        String candidate = cleanText(raw, 64, "").replaceAll("[^a-zA-Z0-9._-]", "");
        if (!candidate.isEmpty()) return candidate;
        if (existingId != null && !existingId.isBlank()) return existingId;
        return "cms-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    }

    static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    static String sanitizeUrlOrPath(String raw, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        if (trimmed.startsWith("/") || trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
            return trimmed.length() > 1200 ? trimmed.substring(0, 1200) : trimmed;
        }
        return fallback;
    }

    private static String blankToNull(String val) {
        return (val == null || val.isBlank()) ? null : val;
    }
}
