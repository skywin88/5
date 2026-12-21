package com.rapphim.warehouse.service;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.dto.AnimeSummary;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.dto.TrendingMovieItem;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.provider.anilist.AniListClient.AiringSlot;
import com.rapphim.warehouse.service.admin.AdminStudioModels.AnimeSchedulePin;
import com.rapphim.warehouse.service.admin.AdminStudioModels.AnimeStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroSlideItem;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.Top10PinItem;
import com.rapphim.warehouse.service.admin.AdminStudioService;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;

import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;

/**
 * Tong hop du lieu cho trang Anime chuyen biet (/anime):
 * ket hop kho phim hoat hinh phat duoc (kkphim/cms), AniList/Jikan metadata,
 * logo TMDB va cau hinh Anime Studio tu Admin.
 */
@Service
public class AnimeHubService {

    private static final Logger log = LoggerFactory.getLogger(AnimeHubService.class);
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter HHMM_FMT = DateTimeFormatter.ofPattern("HH:mm");
    private static final Set<String> VALID_SEASONS = Set.of("WINTER", "SPRING", "SUMMER", "FALL");
    private static final List<String> DEFAULT_ANIME_GENRES = List.of(
            "Hành Động", "Phiêu Lưu", "Hài Hước", "Chính Kịch", "Viễn Tưởng",
            "Bí Ẩn", "Kinh Dị", "Học Đường", "Tình Cảm", "Khoa Học", "Thể Thao"
    );
    private static final String[] DAY_LABELS = {
            "", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7", "Chủ nhật"
    };
    private static final String[] DAY_SHORT_LABELS = {
            "", "T2", "T3", "T4", "T5", "T6", "T7", "CN"
    };
    private static final String[] JIKAN_DAYS = {
            "", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"
    };
    private static final long SEASONAL_LOOKUP_BUDGET_MS = 2500L;
    private static final int SEASONAL_LOOKUP_MAX_PROVIDERS = 5;

    private final AnimeService animeService;
    private final MovieService movieService;
    private final ObjectProvider<AdminStudioService> studioProvider;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final ObjectProvider<MovieViewService> movieViewProvider;
    private final ObjectProvider<ProviderRegistry> providerRegistryProvider;
    private final ObjectProvider<StreamingInfraService> streamingInfraProvider;
    private final Cache<String, Optional<MovieSummary>> seasonalSearchCache = Caffeine.newBuilder()
            .maximumSize(512)
            .expireAfterWrite(Duration.ofMinutes(15))
            .recordStats()
            .build();
    private final Cache<HubCacheKey, AnimeHubPayload> hubCache = Caffeine.newBuilder()
            .maximumSize(16)
            .expireAfterWrite(Duration.ofMinutes(3))
            .recordStats()
            .build();

    public AnimeHubService(AnimeService animeService,
                           MovieService movieService,
                           ObjectProvider<AdminStudioService> studioProvider,
                           ObjectProvider<AdminStateService> adminStateProvider,
                           ObjectProvider<MovieViewService> movieViewProvider) {
        this(animeService, movieService, studioProvider, adminStateProvider, movieViewProvider, null, null);
    }

    public AnimeHubService(AnimeService animeService,
                           MovieService movieService,
                           ObjectProvider<AdminStudioService> studioProvider,
                           ObjectProvider<AdminStateService> adminStateProvider,
                           ObjectProvider<MovieViewService> movieViewProvider,
                           ObjectProvider<ProviderRegistry> providerRegistryProvider) {
        this(animeService, movieService, studioProvider, adminStateProvider, movieViewProvider, providerRegistryProvider, null);
    }

    @Autowired
    public AnimeHubService(AnimeService animeService,
                           MovieService movieService,
                           ObjectProvider<AdminStudioService> studioProvider,
                           ObjectProvider<AdminStateService> adminStateProvider,
                           ObjectProvider<MovieViewService> movieViewProvider,
                           ObjectProvider<ProviderRegistry> providerRegistryProvider,
                           ObjectProvider<StreamingInfraService> streamingInfraProvider) {
        this.animeService = animeService;
        this.movieService = movieService;
        this.studioProvider = studioProvider;
        this.adminStateProvider = adminStateProvider;
        this.movieViewProvider = movieViewProvider;
        this.providerRegistryProvider = providerRegistryProvider;
        this.streamingInfraProvider = streamingInfraProvider;
    }

    public AnimeHubPayload buildHub(String requestedSeason, Integer requestedYear) {
        AnimeStudioConfig studio = resolveAnimeStudio();
        String season = normalizeSeason(requestedSeason, studio.featuredSeason());
        int year = (requestedYear != null && requestedYear >= 2000 && requestedYear <= 2100)
                ? requestedYear
                : studio.featuredYear();
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        long adminConfigVersion = adminState != null ? adminState.configVersion() : 0L;

        return hubCache.get(
                new HubCacheKey(season, year, studio, adminConfigVersion),
                k -> buildHubUncached(studio, season, year));
    }

    private record HubCacheKey(String season, int year, AnimeStudioConfig studio, long adminConfigVersion) {}

    private AnimeHubPayload buildHubUncached(AnimeStudioConfig studio, String season, int year) {

        List<MovieSummary> latestPool = collectPlayableAnimePool();
        Map<String, MovieSummary> titleIndex = buildTitleIndex(latestPool);
        Map<String, String> movieLogos = resolveLogoMap();

        List<MovieSummary> latestUpdated = latestPool.stream().limit(18).toList();
        List<MovieSummary> trendingMovies = buildTrendingMovies(latestPool);
        List<MovieSummary> topRatedMovies = buildTopRatedMovies(latestPool);
        List<MovieSummary> animeMovies = buildAnimeMovies(latestPool);

        List<AnimeSummary> metaTrending = safeTrendingMeta();
        List<AnimeSummary> metaTopRated = safeTopRatedMeta();
        List<AnimeSummary> metaSeasonal = safeSeasonalMeta(season, year);

        List<HeroSlideItem> heroSlides = resolveHeroSlides(studio, topRatedMovies, latestUpdated, movieLogos);
        List<MovieDetail> heroDetails = hydrateHeroDetails(heroSlides);
        HeroStudioConfig resolvedHero = resolveAnimeHeroConfig(studio, heroSlides);
        List<SeasonalAnimeCard> seasonalItems = buildSeasonalCards(
                metaSeasonal, latestPool, year, titleIndex, movieLogos);

        List<AnimeRankItem> rankTrending = buildRankedList(
                studio.pinnedTrending(), metaTrending, trendingMovies, titleIndex, movieLogos);
        List<AnimeRankItem> rankRating = buildRankedList(
                List.of(), metaTopRated, topRatedMovies, titleIndex, movieLogos);
        List<AnimeRankItem> rankSeasonal = buildRankedList(
                List.of(), metaSeasonal, seasonalFallbackMovies(latestPool, year), titleIndex, movieLogos);

        List<AnimeDaySchedule> weeklySchedule = buildWeeklySchedule(studio, latestPool, titleIndex);
        List<String> genres = extractAnimeGenres(latestPool);

        return new AnimeHubPayload(
                studio.enabled(),
                season,
                year,
                heroSlides,
                latestUpdated,
                trendingMovies,
                topRatedMovies,
                animeMovies,
                seasonalItems,
                rankTrending,
                rankRating,
                rankSeasonal,
                weeklySchedule,
                genres,
                resolvedHero.displayMode(),
                resolvedHero.autoplay(),
                resolvedHero.mutedByDefault(),
                resolvedHero.loop(),
                heroDetails,
                resolvedHero
        );
    }

    /**
     * Tim kiem phim Anime co the phat trong kho Anime: chi giu phim thuoc nhom hoat-hinh/anime,
     * ket hop nguon phat (mac dinh + du phong) va pool Anime Hub.
     */
    public PageResponse<MovieSummary> searchPlayableAnime(String keyword, int page, int limit) {
        int safePage = Math.max(1, page);
        int safeLimit = Math.min(Math.max(1, limit), 48);
        String cleanKeyword = keyword == null ? "" : keyword.trim();
        String normQuery = normalizeTitle(cleanKeyword);

        List<MovieSummary> pool = collectPlayableAnimePool();
        List<MovieSummary> trending = buildTrendingMovies(pool);

        if (cleanKeyword.length() < 2 || normQuery.length() < 2) {
            Map<String, MovieSummary> suggested = new LinkedHashMap<>();
            addAnimeCandidates(suggested, trending, "kkphim");
            addAnimeCandidates(suggested, pool, "kkphim");
            List<MovieSummary> all = new ArrayList<>(suggested.values());
            return paginateMovies(all, safePage, safeLimit);
        }

        List<String> providers = resolveActiveProviders();
        List<CompletableFuture<List<MovieSummary>>> futures = providers.stream()
                .map(provider -> CompletableFuture.supplyAsync(() -> {
                    try {
                        PageResponse<MovieSummary> resp = movieService.search(
                                provider, cleanKeyword, MovieQuery.of(1, 24));
                        if (resp == null || resp.items() == null) {
                            return List.<MovieSummary>of();
                        }
                        List<MovieSummary> filtered = new ArrayList<>();
                        for (MovieSummary raw : resp.items()) {
                            MovieSummary m = withProviderIfMissing(raw, provider);
                            if (isAnimeMovie(m)) {
                                filtered.add(m);
                            }
                        }
                        return filtered;
                    } catch (RuntimeException ex) {
                        log.debug("[anime-hub] Bo qua tim playable anime '{}' tren {}: {}",
                                cleanKeyword, provider, ex.getMessage());
                        return List.<MovieSummary>of();
                    }
                }))
                .toList();

        Map<String, MovieSummary> dedup = new LinkedHashMap<>();
        long deadlineNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(SEASONAL_LOOKUP_BUDGET_MS);
        for (CompletableFuture<List<MovieSummary>> future : futures) {
            long remainingMs = Math.max(1L, TimeUnit.NANOSECONDS.toMillis(deadlineNanos - System.nanoTime()));
            try {
                List<MovieSummary> items = future.get(remainingMs, TimeUnit.MILLISECONDS);
                addAnimeCandidates(dedup, items, "kkphim");
            } catch (Exception ignored) {
                // Het ngan sach cho nguon cham, giu ket qua tu cac nguon da phan hoi
            }
        }

        // Bo sung match tu pool & trending cua Anime Hub de khong sot cac bo dang hien thi
        for (MovieSummary m : trending) {
            if (matchesAnimeKeyword(m, normQuery)) {
                addAnimeCandidate(dedup, m, "kkphim");
            }
        }
        for (MovieSummary m : pool) {
            if (matchesAnimeKeyword(m, normQuery)) {
                addAnimeCandidate(dedup, m, "kkphim");
            }
        }

        List<MovieSummary> ranked = new ArrayList<>(dedup.values());
        ranked.sort(Comparator
                .comparingInt((MovieSummary m) -> animeSearchRank(m, normQuery)).reversed()
                .thenComparingInt(m -> "kkphim".equalsIgnoreCase(normalizeProvider(m.provider())) ? 0 : 1)
                .thenComparing(m -> m.year() == null ? 0 : m.year(), Comparator.reverseOrder()));

        return paginateMovies(ranked, safePage, safeLimit);
    }

    private static PageResponse<MovieSummary> paginateMovies(List<MovieSummary> items, int page, int limit) {
        int total = items.size();
        int from = Math.min((page - 1) * limit, total);
        int to = Math.min(from + limit, total);
        List<MovieSummary> slice = from < to ? List.copyOf(items.subList(from, to)) : List.of();
        return PageResponse.of(slice, PageMeta.of(page, limit, total), "anime-hub");
    }

    private static void addAnimeCandidates(Map<String, MovieSummary> dest,
                                           List<MovieSummary> items,
                                           String fallbackProvider) {
        if (items == null) return;
        for (MovieSummary m : items) {
            addAnimeCandidate(dest, m, fallbackProvider);
        }
    }

    private static void addAnimeCandidate(Map<String, MovieSummary> dest,
                                          MovieSummary raw,
                                          String fallbackProvider) {
        if (raw == null || !hasText(raw.slug())) return;
        MovieSummary m = withProviderIfMissing(raw, fallbackProvider);
        if (!isAnimeMovie(m)) return;
        String key = normalizeProvider(m.provider()) + ":" + m.slug().trim();
        dest.putIfAbsent(key, m);
    }

    static boolean isAnimeMovie(MovieSummary m) {
        if (m == null || !hasText(m.slug())) {
            return false;
        }
        if (hasText(m.type())) {
            String type = m.type().trim().toLowerCase(Locale.ROOT);
            if ("hoathinh".equals(type) || "hoat-hinh".equals(type) || "anime".equals(type)) {
                return true;
            }
        }
        if (m.categories() != null) {
            for (Taxonomy cat : m.categories()) {
                if (cat == null) continue;
                String slug = cat.slug() != null ? cat.slug().trim().toLowerCase(Locale.ROOT) : "";
                String name = normalizeTitle(cat.name());
                if ("hoat-hinh".equals(slug) || "hoathinh".equals(slug) || "anime".equals(slug)
                        || "hoat hinh".equals(name) || "anime".equals(name)) {
                    return true;
                }
            }
        }
        return false;
    }

    private static boolean matchesAnimeKeyword(MovieSummary m, String normQuery) {
        if (m == null || normQuery.isEmpty()) return false;
        return normalizeTitle(m.name()).contains(normQuery)
                || normalizeTitle(m.originName()).contains(normQuery)
                || normalizeTitle(m.slug()).contains(normQuery);
    }

    private static int animeSearchRank(MovieSummary m, String normQuery) {
        String n1 = normalizeTitle(m.name());
        String n2 = normalizeTitle(m.originName());
        if (n1.equals(normQuery) || n2.equals(normQuery)) {
            return 3;
        }
        if (n1.startsWith(normQuery) || n2.startsWith(normQuery)) {
            return 2;
        }
        if (n1.contains(normQuery) || n2.contains(normQuery) || normalizeTitle(m.slug()).contains(normQuery)) {
            return 1;
        }
        return 0;
    }

    private AnimeStudioConfig resolveAnimeStudio() {
        AdminStudioService studio = studioProvider != null ? studioProvider.getIfAvailable() : null;
        if (studio == null || studio.publicStudio() == null || studio.publicStudio().animeStudio() == null) {
            return AnimeStudioConfig.defaults();
        }
        return studio.publicStudio().animeStudio();
    }

    private Map<String, String> resolveLogoMap() {
        AdminStateService state = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (state == null || state.publicSitePayload() == null || state.publicSitePayload().movieLogos() == null) {
            return Map.of();
        }
        return state.publicSitePayload().movieLogos();
    }

    private List<MovieSummary> collectPlayableAnimePool() {
        Map<String, MovieSummary> dedup = new LinkedHashMap<>();
        for (int p = 1; p <= 3; p++) {
            try {
                PageResponse<MovieSummary> page = movieService.listByType(
                        "kkphim", ListType.HOAT_HINH, MovieQuery.of(p, 24));
                if (page == null || page.items() == null || page.items().isEmpty()) break;
                for (MovieSummary m : page.items()) {
                    if (m != null && hasText(m.slug())) {
                        String key = normalizeProvider(m.provider()) + ":" + m.slug().trim();
                        dedup.putIfAbsent(key, m);
                    }
                }
            } catch (RuntimeException ex) {
                log.debug("[anime-hub] Khong tai duoc trang {} hoat-hinh: {}", p, ex.getMessage());
                break;
            }
        }
        return new ArrayList<>(dedup.values());
    }

    private List<MovieSummary> buildTrendingMovies(List<MovieSummary> pool) {
        Map<String, MovieSummary> combined = new LinkedHashMap<>();
        MovieViewService views = movieViewProvider != null ? movieViewProvider.getIfAvailable() : null;
        if (views != null) {
            try {
                for (TrendingMovieItem item : views.trending("hoathinh", "all", 18)) {
                    MovieSummary m = item.movie();
                    if (m != null && hasText(m.slug())) {
                        combined.putIfAbsent(normalizeProvider(m.provider()) + ":" + m.slug(), m);
                    }
                }
            } catch (RuntimeException ignored) {
            }
        }
        for (MovieSummary m : pool) {
            if (combined.size() >= 18) break;
            combined.putIfAbsent(normalizeProvider(m.provider()) + ":" + m.slug(), m);
        }
        return new ArrayList<>(combined.values());
    }

    private List<MovieSummary> buildTopRatedMovies(List<MovieSummary> pool) {
        return pool.stream()
                .sorted(Comparator.comparingDouble(AnimeHubService::movieScoreValue).reversed()
                        .thenComparing(m -> m.year() == null ? 0 : m.year(), Comparator.reverseOrder()))
                .limit(18)
                .toList();
    }

    private List<MovieSummary> buildAnimeMovies(List<MovieSummary> pool) {
        List<MovieSummary> singles = pool.stream()
                .filter(m -> "single".equalsIgnoreCase(m.type())
                        || containsIgnoreCase(m.episodeCurrent(), "Full"))
                .limit(18)
                .toList();
        if (singles.size() >= 6) {
            return singles;
        }
        try {
            PageResponse<MovieSummary> jp = movieService.listByCountry(
                    "kkphim", "nhat-ban", MovieQuery.of(1, 24));
            if (jp != null && jp.items() != null) {
                Map<String, MovieSummary> merged = new LinkedHashMap<>();
                for (MovieSummary m : singles) merged.putIfAbsent(m.slug(), m);
                for (MovieSummary m : jp.items()) {
                    if (merged.size() >= 18) break;
                    if ("hoathinh".equalsIgnoreCase(m.type()) || "single".equalsIgnoreCase(m.type())) {
                        merged.putIfAbsent(m.slug(), m);
                    }
                }
                if (!merged.isEmpty()) return new ArrayList<>(merged.values());
            }
        } catch (RuntimeException ignored) {
        }
        return pool.stream().skip(Math.max(0, pool.size() - 12)).limit(12).toList();
    }

    private List<HeroSlideItem> resolveHeroSlides(AnimeStudioConfig studio,
                                                  List<MovieSummary> topRated,
                                                  List<MovieSummary> latest,
                                                  Map<String, String> movieLogos) {
        if (studio.heroSlides() != null && !studio.heroSlides().isEmpty()) {
            List<HeroSlideItem> configured = studio.heroSlides().stream()
                    .filter(HeroSlideItem::enabled)
                    .map(slide -> {
                        if (hasText(slide.titleLogoUrl()) || !hasText(slide.slug())) return slide;
                        String logoKey = normalizeProvider(slide.provider()) + ":" + slide.slug();
                        String autoLogo = movieLogos.getOrDefault(logoKey, "");
                        return new HeroSlideItem(
                                slide.id(), slide.title(), slide.subtitle(), slide.provider(), slide.slug(),
                                slide.desktopMediaUrl(), slide.mobileMediaUrl(), slide.videoUrl(), slide.mobileVideoUrl(),
                                slide.mobileVideoAspect(), autoLogo, slide.focalX(), slide.focalY(),
                                slide.mediaScale() == 0 ? 100 : slide.mediaScale(),
                                slide.mobileFocalX(), slide.mobileFocalY(),
                                slide.mobileMediaScale() == 0 ? 100 : slide.mobileMediaScale(),
                                slide.videoFocalX(), slide.videoFocalY(),
                                slide.videoScale() == 0 ? 100 : slide.videoScale(),
                                slide.mobileVideoFocalX(), slide.mobileVideoFocalY(),
                                slide.mobileVideoScale() == 0 ? 100 : slide.mobileVideoScale(),
                                slide.imageCrop(), slide.mobileImageCrop(),
                                slide.videoCrop(), slide.mobileVideoCrop(),
                                slide.description() == null ? "" : slide.description(),
                                slide.enabled(), slide.startAt(), slide.endAt()
                        );
                    })
                    .toList();
            if (!configured.isEmpty()) return configured;
        }

        List<MovieSummary> source = topRated.isEmpty() ? latest : topRated;
        List<HeroSlideItem> autoSlides = new ArrayList<>();
        for (MovieSummary m : source) {
            if (autoSlides.size() >= 8) break;
            String prov = normalizeProvider(m.provider());
            String media = hasText(m.thumbUrl()) ? m.thumbUrl() : (m.posterUrl() == null ? "" : m.posterUrl());
            String logo = movieLogos.getOrDefault(prov + ":" + m.slug(), "");
            autoSlides.add(new HeroSlideItem(
                    "anime-hero-" + m.slug(),
                    m.name(),
                    m.originName() != null ? m.originName() : "",
                    prov,
                    m.slug(),
                    media,
                    hasText(m.posterUrl()) ? m.posterUrl() : media,
                    "", "", "auto", logo, 50, 42, true, null, null
            ));
        }
        return autoSlides;
    }

    private HeroStudioConfig resolveAnimeHeroConfig(AnimeStudioConfig studio, List<HeroSlideItem> heroSlides) {
        HeroStudioConfig base = studio.hero() != null ? studio.hero() : HeroStudioConfig.defaults();
        return base.withPlaybackAndSlides(
                hasText(studio.heroDisplayMode()) ? studio.heroDisplayMode() : base.displayMode(),
                studio.hero() != null ? base.autoplay() : studio.heroAutoplay(),
                studio.hero() != null ? base.mutedByDefault() : studio.heroMutedByDefault(),
                studio.hero() != null ? base.loop() : studio.heroLoop(),
                heroSlides
        );
    }

    private List<MovieDetail> hydrateHeroDetails(List<HeroSlideItem> heroSlides) {
        if (heroSlides == null || heroSlides.isEmpty()) return List.of();
        List<java.util.concurrent.CompletableFuture<MovieDetail>> tasks = heroSlides.stream()
                .filter(s -> hasText(s.slug()))
                .limit(8)
                .map(slide -> java.util.concurrent.CompletableFuture.supplyAsync(() -> {
                    try {
                        MovieDetail detail = movieService.findBySlug(normalizeProvider(slide.provider()), slide.slug());
                        if (detail == null) return null;
                        // Giam kich thuoc payload hub bang cach bo danh sach tap dai trong banner
                        return new MovieDetail(
                                detail.id(), detail.slug(), detail.name(), detail.originName(),
                                detail.content(), detail.posterUrl(), detail.thumbUrl(), detail.trailerUrl(),
                                detail.year(), detail.type(), detail.status(), detail.quality(), detail.lang(),
                                detail.time(), detail.episodeCurrent(), detail.episodeTotal(),
                                detail.actors(), detail.directors(), detail.categories(), detail.countries(),
                                List.of(), detail.tmdb(), detail.imdb(), detail.provider(), detail.modifiedAt()
                        );
                    } catch (RuntimeException ex) {
                        log.debug("Khong nap duoc chi tiet hero anime {}:{}", slide.provider(), slide.slug());
                        return null;
                    }
                }))
                .toList();
        List<MovieDetail> out = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (var task : tasks) {
            try {
                MovieDetail d = task.get(3, java.util.concurrent.TimeUnit.SECONDS);
                if (d != null && seen.add(normalizeProvider(d.provider()) + ":" + d.slug())) {
                    out.add(d);
                }
            } catch (Exception ignored) {
            }
        }
        return out;
    }

    private List<SeasonalAnimeCard> buildSeasonalCards(List<AnimeSummary> metaSeasonal,
                                                       List<MovieSummary> pool,
                                                       int year,
                                                       Map<String, MovieSummary> titleIndex,
                                                       Map<String, String> movieLogos) {
        List<AnimeSummary> candidates = new ArrayList<>();
        Set<String> seenIds = new LinkedHashSet<>();
        for (AnimeSummary a : metaSeasonal) {
            if (candidates.size() >= 18) break;
            if (a == null || !seenIds.add("al-" + a.id())) continue;
            candidates.add(a);
        }

        Map<String, MovieSummary> resolvedMatches = resolveSeasonalMatches(candidates, titleIndex);
        List<SeasonalAnimeCard> cards = new ArrayList<>();
        Set<String> seenWatchKeys = new LinkedHashSet<>();

        for (AnimeSummary a : candidates) {
            String id = "al-" + a.id();
            MovieSummary matched = resolvedMatches.get(id);
            String watchProv = matched != null ? normalizeProvider(matched.provider()) : null;
            String watchSlug = matched != null ? matched.slug() : null;
            if (hasText(watchSlug)) {
                seenWatchKeys.add(watchProv + ":" + watchSlug);
            }
            String logo = watchSlug != null ? movieLogos.get(watchProv + ":" + watchSlug) : null;
            String cover = hasText(a.coverImageUrl()) ? a.coverImageUrl() : (matched != null ? matched.posterUrl() : null);
            cards.add(new SeasonalAnimeCard(
                    id,
                    matched != null ? matched.name() : a.title(),
                    firstNonBlank(a.titleRomaji(), matched != null ? matched.originName() : null),
                    a.format(),
                    a.episodes(),
                    a.scorePercent(),
                    cover,
                    firstNonBlank(a.bannerImageUrl(), matched != null ? matched.thumbUrl() : null),
                    a.siteUrl(),
                    watchProv,
                    watchSlug,
                    logo,
                    matched != null && matched.year() != null ? matched.year() : a.seasonYear(),
                    matched != null ? matched.quality() : null,
                    matched != null ? matched.lang() : null,
                    matched != null ? matched.modifiedAt() : null
            ));
        }

        if (cards.size() < 12) {
            for (MovieSummary m : seasonalFallbackMovies(pool, year)) {
                if (cards.size() >= 18) break;
                String key = normalizeProvider(m.provider()) + ":" + m.slug();
                if (!seenIds.add(key) || !seenWatchKeys.add(key)) continue;
                Double score = m.tmdb() != null && m.tmdb().voteAverage() != null
                        ? m.tmdb().voteAverage()
                        : (m.imdb() != null ? m.imdb().voteAverage() : null);
                Integer scorePct = score != null && score > 0 ? (int) Math.round(score * 10) : null;
                cards.add(new SeasonalAnimeCard(
                        key,
                        m.name(),
                        m.originName(),
                        "single".equalsIgnoreCase(m.type()) ? "MOVIE" : "TV",
                        null,
                        scorePct,
                        m.posterUrl(),
                        m.thumbUrl(),
                        null,
                        normalizeProvider(m.provider()),
                        m.slug(),
                        movieLogos.get(key),
                        m.year(),
                        m.quality(),
                        m.lang(),
                        m.modifiedAt()
                ));
            }
        }

        // Uu tien phim da khop co the xem ngay len truoc cac muc sap chieu / chua co nguon
        List<SeasonalAnimeCard> playableFirst = new ArrayList<>(cards.size());
        for (SeasonalAnimeCard card : cards) {
            if (hasText(card.watchSlug())) {
                playableFirst.add(card);
            }
        }
        for (SeasonalAnimeCard card : cards) {
            if (!hasText(card.watchSlug())) {
                playableFirst.add(card);
            }
        }
        return playableFirst;
    }

    private Map<String, MovieSummary> resolveSeasonalMatches(List<AnimeSummary> candidates,
                                                             Map<String, MovieSummary> titleIndex) {
        Map<String, MovieSummary> matchedMap = new LinkedHashMap<>();
        List<AnimeSummary> misses = new ArrayList<>();
        for (AnimeSummary a : candidates) {
            String id = "al-" + a.id();
            MovieSummary localMatch = matchPlayable(a.title(), a.titleRomaji(), titleIndex);
            if (localMatch != null) {
                matchedMap.put(id, localMatch);
            } else {
                misses.add(a);
            }
        }
        if (misses.isEmpty()) {
            return matchedMap;
        }

        List<String> activeProviders = resolveActiveProviders();
        List<Map.Entry<String, CompletableFuture<MovieSummary>>> pending = new ArrayList<>();
        for (AnimeSummary a : misses) {
            String id = "al-" + a.id();
            String cacheKey = seasonalSearchCacheKey(a.title(), a.titleRomaji(), activeProviders);
            if (cacheKey.isEmpty()) continue;
            Optional<MovieSummary> cached = seasonalSearchCache.getIfPresent(cacheKey);
            if (cached != null) {
                cached.ifPresent(m -> matchedMap.put(id, m));
                continue;
            }
            CompletableFuture<MovieSummary> future = CompletableFuture.supplyAsync(
                    () -> searchAndCachePlayable(a.title(), a.titleRomaji(), activeProviders, cacheKey));
            pending.add(Map.entry(id, future));
        }

        long deadlineNanos = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(SEASONAL_LOOKUP_BUDGET_MS);
        for (var entry : pending) {
            long remainingMs = Math.max(1L, TimeUnit.NANOSECONDS.toMillis(deadlineNanos - System.nanoTime()));
            try {
                MovieSummary found = entry.getValue().get(remainingMs, TimeUnit.MILLISECONDS);
                if (found != null) {
                    matchedMap.put(entry.getKey(), found);
                }
            } catch (Exception ignored) {
                // Het ngan sach thoi gian cho lan tai nay, giu metadata AniList de hub phan hoi nhanh
            }
        }
        return matchedMap;
    }

    private MovieSummary searchAndCachePlayable(String title, String romaji,
                                                List<String> activeProviders, String cacheKey) {
        List<String> queries = buildSeasonalSearchQueries(title, romaji);
        if (queries.isEmpty()) {
            seasonalSearchCache.put(cacheKey, Optional.empty());
            return null;
        }
        for (String provider : activeProviders) {
            for (String query : queries) {
                try {
                    PageResponse<MovieSummary> page = movieService.search(provider, query, MovieQuery.of(1, 12));
                    if (page == null || page.items() == null || page.items().isEmpty()) continue;
                    Map<String, MovieSummary> searchIndex = buildSearchCandidateIndex(page.items(), provider);
                    MovieSummary found = matchPlayable(title, romaji, searchIndex);
                    if (found != null) {
                        seasonalSearchCache.put(cacheKey, Optional.of(found));
                        return found;
                    }
                } catch (RuntimeException ex) {
                    log.debug("[anime-hub] Bo qua tim seasonal '{}' tren {}: {}", query, provider, ex.getMessage());
                }
            }
        }
        seasonalSearchCache.put(cacheKey, Optional.empty());
        return null;
    }

    private List<String> resolveActiveProviders() {
        LinkedHashSet<String> ordered = new LinkedHashSet<>();
        ordered.add("kkphim");
        ProviderRegistry registry = providerRegistryProvider != null ? providerRegistryProvider.getIfAvailable() : null;
        if (registry != null) {
            for (String code : registry.availableCodes()) {
                if (hasText(code)) {
                    ordered.add(normalizeProvider(code));
                }
            }
        } else {
            ordered.add("nguonc");
            ordered.add("vsmov");
            ordered.add("cms");
        }
        StreamingInfraService infra = streamingInfraProvider != null ? streamingInfraProvider.getIfAvailable() : null;
        if (infra != null) {
            // Loai bo nguon da tat trong StreamingInfraService (vi du nguonc legacy)
            Set<String> disabled = new java.util.HashSet<>();
            for (ServerNodeConfig node : infra.listServerNodes()) {
                if (!node.enabled() && hasText(node.code())) {
                    disabled.add(normalizeProvider(node.code()));
                }
            }
            ordered.removeIf(disabled::contains);
            if (ordered.isEmpty()) {
                ordered.add("kkphim");
            }
        }
        return ordered.stream().limit(SEASONAL_LOOKUP_MAX_PROVIDERS).toList();
    }

    private static List<String> buildSeasonalSearchQueries(String title, String romaji) {
        List<String> queries = new ArrayList<>(2);
        String cleanRomaji = cleanSearchKeyword(romaji);
        String cleanTitle = cleanSearchKeyword(title);
        if (cleanRomaji != null) {
            queries.add(cleanRomaji);
        }
        if (cleanTitle != null && (cleanRomaji == null
                || !normalizeTitle(cleanTitle).equals(normalizeTitle(cleanRomaji)))) {
            queries.add(cleanTitle);
        }
        return queries;
    }

    private static String cleanSearchKeyword(String raw) {
        if (!hasText(raw)) return null;
        String trimmed = raw.trim();
        if (trimmed.length() < 2) return null;
        return trimmed.length() > 80 ? trimmed.substring(0, 80) : trimmed;
    }

    private static String seasonalSearchCacheKey(String title, String romaji, List<String> providers) {
        String a = normalizeTitle(title);
        String b = normalizeTitle(romaji);
        if (a.isEmpty() && b.isEmpty()) return "";
        return a + "|" + b + "|" + String.join(",", providers);
    }

    private static Map<String, MovieSummary> buildSearchCandidateIndex(List<MovieSummary> items, String provider) {
        Map<String, MovieSummary> index = new LinkedHashMap<>();
        // Uu tien hoat hinh truoc cac loai phim khac khi khop trung ten
        for (MovieSummary raw : items) {
            if (raw == null || !hasText(raw.slug())) continue;
            if (!"hoathinh".equalsIgnoreCase(raw.type())) continue;
            MovieSummary m = withProviderIfMissing(raw, provider);
            indexMovieTitles(index, m);
        }
        for (MovieSummary raw : items) {
            if (raw == null || !hasText(raw.slug())) continue;
            if ("hoathinh".equalsIgnoreCase(raw.type())) continue;
            MovieSummary m = withProviderIfMissing(raw, provider);
            indexMovieTitles(index, m);
        }
        return index;
    }

    private static void indexMovieTitles(Map<String, MovieSummary> index, MovieSummary m) {
        String n1 = normalizeTitle(m.originName());
        String n2 = normalizeTitle(m.name());
        if (!n1.isEmpty()) index.putIfAbsent(n1, m);
        if (!n2.isEmpty()) index.putIfAbsent(n2, m);
    }

    private static MovieSummary withProviderIfMissing(MovieSummary m, String provider) {
        if (hasText(m.provider())) return m;
        return new MovieSummary(
                m.id(), m.slug(), m.name(), m.originName(), m.posterUrl(), m.thumbUrl(),
                m.year(), m.type(), m.quality(), m.lang(), m.time(), m.episodeCurrent(),
                m.categories(), m.countries(), m.tmdb(), m.imdb(), provider, m.modifiedAt()
        );
    }

    private List<AnimeRankItem> buildRankedList(List<Top10PinItem> pinned,
                                                List<AnimeSummary> metaItems,
                                                List<MovieSummary> fallbackMovies,
                                                Map<String, MovieSummary> titleIndex,
                                                Map<String, String> movieLogos) {
        List<AnimeRankItem> result = new ArrayList<>();
        Set<String> usedKeys = new LinkedHashSet<>();

        Map<String, MovieSummary> byKey = new HashMap<>();
        for (MovieSummary m : fallbackMovies) {
            byKey.putIfAbsent(normalizeProvider(m.provider()) + ":" + m.slug(), m);
        }

        if (pinned != null) {
            for (Top10PinItem pin : pinned) {
                if (!pin.enabled() || result.size() >= 10) continue;
                String key = normalizeProvider(pin.provider()) + ":" + pin.slug();
                MovieSummary m = byKey.get(key);
                if (m == null) {
                    try {
                        var detail = movieService.findBySlug(pin.provider(), pin.slug());
                        if (detail != null) m = MovieSummary.from(detail);
                    } catch (RuntimeException ignored) {
                    }
                }
                if (m == null || !usedKeys.add(key)) continue;
                result.add(rankFromMovie(result.size() + 1, m, pin.customNote()));
            }
        }

        for (AnimeSummary a : metaItems) {
            if (result.size() >= 10) break;
            MovieSummary matched = matchPlayable(a.title(), a.titleRomaji(), titleIndex);
            String watchProv = matched != null ? normalizeProvider(matched.provider()) : null;
            String watchSlug = matched != null ? matched.slug() : null;
            String dedupKey = watchSlug != null ? (watchProv + ":" + watchSlug) : ("meta:" + normalizeTitle(a.title()));
            if (!usedKeys.add(dedupKey)) continue;
            result.add(new AnimeRankItem(
                    result.size() + 1,
                    "al-" + a.id(),
                    matched != null ? matched.name() : a.title(),
                    firstNonBlank(a.titleRomaji(), matched != null ? matched.originName() : null, ""),
                    firstNonBlank(a.format(), "TV"),
                    a.episodes() != null ? a.episodes() + " tập" : (matched != null ? matched.episodeCurrent() : ""),
                    a.scorePercent() != null ? String.format(Locale.ROOT, "%.1f", a.scorePercent() / 10.0) : "",
                    firstNonBlank(a.coverImageUrl(), matched != null ? matched.posterUrl() : null, ""),
                    firstNonBlank(a.bannerImageUrl(), matched != null ? matched.thumbUrl() : null, a.coverImageUrl(), ""),
                    watchProv,
                    watchSlug,
                    watchSlug != null && hasText(movieLogos.get(watchProv + ":" + watchSlug)) ? "TMDB Logo" : ""
            ));
        }

        for (MovieSummary m : fallbackMovies) {
            if (result.size() >= 10) break;
            String key = normalizeProvider(m.provider()) + ":" + m.slug();
            if (!usedKeys.add(key)) continue;
            result.add(rankFromMovie(result.size() + 1, m, ""));
        }
        return result;
    }

    private AnimeRankItem rankFromMovie(int rank, MovieSummary m, String customNote) {
        String score = "";
        if (m.tmdb() != null && m.tmdb().voteAverage() != null && m.tmdb().voteAverage() > 0) {
            score = String.format(Locale.ROOT, "%.1f", m.tmdb().voteAverage());
        } else if (m.imdb() != null && m.imdb().voteAverage() != null && m.imdb().voteAverage() > 0) {
            score = String.format(Locale.ROOT, "%.1f", m.imdb().voteAverage());
        }
        return new AnimeRankItem(
                rank,
                normalizeProvider(m.provider()) + ":" + m.slug(),
                m.name(),
                firstNonBlank(m.originName(), ""),
                "single".equalsIgnoreCase(m.type()) ? "MOVIE" : "TV",
                firstNonBlank(m.episodeCurrent(), m.quality(), ""),
                score,
                firstNonBlank(m.posterUrl(), m.thumbUrl(), ""),
                firstNonBlank(m.thumbUrl(), m.posterUrl(), ""),
                normalizeProvider(m.provider()),
                m.slug(),
                customNote == null ? "" : customNote
        );
    }

    private List<AnimeDaySchedule> buildWeeklySchedule(AnimeStudioConfig studio,
                                                       List<MovieSummary> pool,
                                                       Map<String, MovieSummary> titleIndex) {
        Map<Integer, List<AnimeScheduleItem>> byDay = new LinkedHashMap<>();
        for (int d = 1; d <= 7; d++) {
            byDay.put(d, new ArrayList<>());
        }

        if (studio.customSchedules() != null) {
            for (AnimeSchedulePin pin : studio.customSchedules()) {
                int day = Math.max(1, Math.min(7, pin.dayOfWeek()));
                byDay.get(day).add(new AnimeScheduleItem(
                        pin.id(), day, pin.timeHHmm(), 0L,
                        pin.title(), pin.episodeLabel(), pin.score(),
                        pin.posterUrl(),
                        hasText(pin.slug()) ? pin.provider() : null,
                        hasText(pin.slug()) ? pin.slug() : null,
                        true
                ));
            }
        }

        try {
            List<AiringSlot> slots = animeService.weeklySchedule();
            for (AiringSlot slot : slots) {
                if (slot == null || slot.anime() == null) continue;
                ZonedDateTime dt = Instant.ofEpochSecond(slot.airingAtEpochSec()).atZone(VN_ZONE);
                int day = dt.getDayOfWeek().getValue();
                List<AnimeScheduleItem> list = byDay.get(day);
                if (list.size() >= 14) continue;
                MovieSummary matched = matchPlayable(slot.anime().title(), slot.anime().titleRomaji(), titleIndex);
                String score = slot.anime().scorePercent() != null
                        ? String.format(Locale.ROOT, "%.1f", slot.anime().scorePercent() / 10.0) : "";
                list.add(new AnimeScheduleItem(
                        "al-sch-" + slot.id(),
                        day,
                        dt.format(HHMM_FMT),
                        slot.airingAtEpochSec(),
                        matched != null ? matched.name() : slot.anime().title(),
                        slot.episode() != null ? "Tập " + slot.episode() : "Tập mới",
                        score,
                        firstNonBlank(slot.anime().coverImageUrl(), matched != null ? matched.posterUrl() : null, ""),
                        matched != null ? normalizeProvider(matched.provider()) : null,
                        matched != null ? matched.slug() : null,
                        false
                ));
            }
        } catch (RuntimeException ex) {
            log.debug("[anime-hub] AniList weeklySchedule loi ({}), dung fallback Jikan/KKPhim.", ex.getMessage());
        }

        int todayDay = ZonedDateTime.now(VN_ZONE).getDayOfWeek().getValue();
        if (byDay.values().stream().allMatch(List::isEmpty)) {
            for (int d = 1; d <= 7; d++) {
                try {
                    if (d == todayDay || d <= 3) {
                        PageResponse<AnimeSummary> jSch = animeService.jikanSchedule(JIKAN_DAYS[d]);
                        if (jSch != null && jSch.items() != null) {
                            int slotIdx = 0;
                            for (AnimeSummary a : jSch.items()) {
                                if (slotIdx >= 10) break;
                                MovieSummary matched = matchPlayable(a.title(), a.titleRomaji(), titleIndex);
                                String hhmm = String.format(Locale.ROOT, "%02d:00", 18 + (slotIdx % 5));
                                String score = a.scorePercent() != null
                                        ? String.format(Locale.ROOT, "%.1f", a.scorePercent() / 10.0) : "";
                                byDay.get(d).add(new AnimeScheduleItem(
                                        "jk-" + d + "-" + a.id(),
                                        d, hhmm, 0L,
                                        matched != null ? matched.name() : a.title(),
                                        a.episodes() != null ? a.episodes() + " tập" : "Đang chiếu",
                                        score,
                                        firstNonBlank(a.coverImageUrl(), matched != null ? matched.posterUrl() : null, ""),
                                        matched != null ? normalizeProvider(matched.provider()) : null,
                                        matched != null ? matched.slug() : null,
                                        false
                                ));
                                slotIdx++;
                            }
                        }
                    }
                } catch (RuntimeException ignored) {
                }
            }
        }

        List<MovieSummary> ongoing = pool.stream()
                .filter(m -> !containsIgnoreCase(m.episodeCurrent(), "Hoàn Tất"))
                .toList();
        if (!ongoing.isEmpty()) {
            int cursor = 0;
            for (int d = 1; d <= 7; d++) {
                List<AnimeScheduleItem> list = byDay.get(d);
                if (!list.isEmpty()) continue;
                for (int k = 0; k < 5 && cursor < ongoing.size() * 2; k++) {
                    MovieSummary m = ongoing.get(cursor % ongoing.size());
                    cursor++;
                    list.add(new AnimeScheduleItem(
                            "local-" + d + "-" + m.slug(),
                            d,
                            String.format(Locale.ROOT, "%02d:%02d", 19 + (k / 2), (k % 2) * 30),
                            0L,
                            m.name(),
                            firstNonBlank(m.episodeCurrent(), "Tập mới"),
                            m.tmdb() != null && m.tmdb().voteAverage() != null && m.tmdb().voteAverage() > 0
                                    ? String.format(Locale.ROOT, "%.1f", m.tmdb().voteAverage()) : "",
                            firstNonBlank(m.posterUrl(), m.thumbUrl(), ""),
                            normalizeProvider(m.provider()),
                            m.slug(),
                            false
                    ));
                }
            }
        }

        List<AnimeDaySchedule> days = new ArrayList<>(7);
        for (int d = 1; d <= 7; d++) {
            List<AnimeScheduleItem> sorted = byDay.get(d).stream()
                    .sorted(Comparator.comparing(AnimeScheduleItem::timeHHmm))
                    .toList();
            days.add(new AnimeDaySchedule(d, DAY_LABELS[d], DAY_SHORT_LABELS[d], sorted));
        }
        return days;
    }

    private List<String> extractAnimeGenres(List<MovieSummary> pool) {
        Set<String> names = new LinkedHashSet<>();
        for (MovieSummary m : pool) {
            if (m.categories() == null) continue;
            for (var c : m.categories()) {
                if (c != null && hasText(c.name()) && !"Hoạt Hình".equalsIgnoreCase(c.name())) {
                    names.add(c.name().trim());
                }
            }
        }
        DEFAULT_ANIME_GENRES.forEach(names::add);
        return names.stream().limit(18).toList();
    }

    private List<AnimeSummary> safeTrendingMeta() {
        try {
            PageResponse<AnimeSummary> res = animeService.trending(1, 18);
            return res != null && res.items() != null ? res.items() : List.of();
        } catch (RuntimeException ex) {
            return List.of();
        }
    }

    private List<AnimeSummary> safeTopRatedMeta() {
        try {
            PageResponse<AnimeSummary> res = animeService.topRated(1, 18);
            return res != null && res.items() != null ? res.items() : List.of();
        } catch (RuntimeException ex) {
            return List.of();
        }
    }

    private List<AnimeSummary> safeSeasonalMeta(String season, int year) {
        try {
            PageResponse<AnimeSummary> res = animeService.seasonal(season, year, 1, 18);
            return res != null && res.items() != null ? res.items() : List.of();
        } catch (RuntimeException ex) {
            return List.of();
        }
    }

    private static List<MovieSummary> seasonalFallbackMovies(List<MovieSummary> pool, int year) {
        List<MovieSummary> exact = pool.stream()
                .filter(m -> m.year() != null && Math.abs(m.year() - year) <= 1)
                .toList();
        return exact.isEmpty() ? pool : exact;
    }

    private static Map<String, MovieSummary> buildTitleIndex(List<MovieSummary> pool) {
        Map<String, MovieSummary> index = new LinkedHashMap<>();
        for (MovieSummary m : pool) {
            for (String candidate : titleVariants(m.originName())) {
                index.putIfAbsent(candidate, m);
            }
            for (String candidate : titleVariants(m.name())) {
                index.putIfAbsent(candidate, m);
            }
        }
        return index;
    }

    private static List<String> titleVariants(String raw) {
        String base = normalizeTitle(raw);
        if (base.isEmpty()) return List.of();
        List<String> variants = new ArrayList<>(3);
        variants.add(base);
        String strippedSeason = base
                .replaceAll("\\b(season|phan|part|cour|ss)\\s*\\d+\\b", " ")
                .replaceAll("\\b\\d+(st|nd|rd|th)\\s+season\\b", " ")
                .replaceAll("\\s+", " ")
                .trim();
        if (!strippedSeason.isEmpty() && !strippedSeason.equals(base) && strippedSeason.length() >= 3) {
            variants.add(strippedSeason);
        }
        return variants;
    }

    private static MovieSummary matchPlayable(String title, String romaji, Map<String, MovieSummary> index) {
        for (String a : titleVariants(title)) {
            if (index.containsKey(a)) return index.get(a);
        }
        for (String b : titleVariants(romaji)) {
            if (index.containsKey(b)) return index.get(b);
        }
        String a = normalizeTitle(title);
        String b = normalizeTitle(romaji);
        for (Map.Entry<String, MovieSummary> e : index.entrySet()) {
            String k = e.getKey();
            if (k.length() < 4) continue;
            if ((!a.isEmpty() && a.length() >= 4 && (k.contains(a) || a.contains(k)))
                    || (!b.isEmpty() && b.length() >= 4 && (k.contains(b) || b.contains(k)))) {
                return e.getValue();
            }
        }
        return null;
    }

    private static double movieScoreValue(MovieSummary m) {
        if (m.tmdb() != null && m.tmdb().voteAverage() != null && m.tmdb().voteAverage() > 0) {
            return m.tmdb().voteAverage();
        }
        if (m.imdb() != null && m.imdb().voteAverage() != null && m.imdb().voteAverage() > 0) {
            return m.imdb().voteAverage();
        }
        return 0.0;
    }

    private static String normalizeSeason(String requested, String fallback) {
        String raw = hasText(requested) ? requested.trim().toUpperCase(Locale.ROOT)
                : (hasText(fallback) ? fallback.trim().toUpperCase(Locale.ROOT) : "WINTER");
        return VALID_SEASONS.contains(raw) ? raw : "WINTER";
    }

    private static String normalizeProvider(String provider) {
        return (provider == null || provider.isBlank()) ? "kkphim" : provider.trim().toLowerCase(Locale.ROOT);
    }

    private static String normalizeTitle(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String decomposed = Normalizer.normalize(raw, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        return decomposed.replaceAll("[^a-z0-9\\s]", " ").replaceAll("\\s+", " ").trim();
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (hasText(v)) return v.trim();
        }
        return null;
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static boolean containsIgnoreCase(String text, String needle) {
        return text != null && text.toLowerCase(Locale.ROOT).contains(needle.toLowerCase(Locale.ROOT));
    }

    public record SeasonalAnimeCard(
            String id,
            String title,
            String originTitle,
            String format,
            Integer episodes,
            Integer scorePercent,
            String coverUrl,
            String bannerUrl,
            String siteUrl,
            String watchProvider,
            String watchSlug,
            String tmdbLogoUrl,
            Integer year,
            String quality,
            String lang,
            String modifiedAt
    ) {
        // Ham dung tuong thich nguoc 12 tham so
        public SeasonalAnimeCard(
                String id,
                String title,
                String originTitle,
                String format,
                Integer episodes,
                Integer scorePercent,
                String coverUrl,
                String bannerUrl,
                String siteUrl,
                String watchProvider,
                String watchSlug,
                String tmdbLogoUrl
        ) {
            this(id, title, originTitle, format, episodes, scorePercent,
                    coverUrl, bannerUrl, siteUrl, watchProvider, watchSlug, tmdbLogoUrl,
                    null, null, null, null);
        }
    }

    public record AnimeRankItem(
            int rank,
            String id,
            String title,
            String subtitle,
            String format,
            String episodeLabel,
            String scoreLabel,
            String coverUrl,
            String backdropUrl,
            String watchProvider,
            String watchSlug,
            String customNote
    ) {}

    public record AnimeScheduleItem(
            String id,
            int dayOfWeek,
            String timeHHmm,
            long airingAtEpochSec,
            String title,
            String episodeLabel,
            String scoreLabel,
            String posterUrl,
            String watchProvider,
            String watchSlug,
            boolean custom
    ) {}

    public record AnimeDaySchedule(
            int dayOfWeek,
            String label,
            String shortLabel,
            List<AnimeScheduleItem> items
    ) {}

    public record AnimeHubPayload(
            boolean enabled,
            String featuredSeason,
            int featuredYear,
            List<HeroSlideItem> heroSlides,
            List<MovieSummary> latestUpdated,
            List<MovieSummary> trendingMovies,
            List<MovieSummary> topRatedMovies,
            List<MovieSummary> animeMovies,
            List<SeasonalAnimeCard> seasonalItems,
            List<AnimeRankItem> rankTrending,
            List<AnimeRankItem> rankRating,
            List<AnimeRankItem> rankSeasonal,
            List<AnimeDaySchedule> weeklySchedule,
            List<String> genres,
            String heroDisplayMode,
            boolean heroAutoplay,
            boolean heroMutedByDefault,
            boolean heroLoop,
            List<MovieDetail> heroDetails,
            HeroStudioConfig hero
    ) {
        public AnimeHubPayload(
                boolean enabled,
                String featuredSeason,
                int featuredYear,
                List<HeroSlideItem> heroSlides,
                List<MovieSummary> latestUpdated,
                List<MovieSummary> trendingMovies,
                List<MovieSummary> topRatedMovies,
                List<MovieSummary> animeMovies,
                List<SeasonalAnimeCard> seasonalItems,
                List<AnimeRankItem> rankTrending,
                List<AnimeRankItem> rankRating,
                List<AnimeRankItem> rankSeasonal,
                List<AnimeDaySchedule> weeklySchedule,
                List<String> genres,
                String heroDisplayMode,
                boolean heroAutoplay,
                boolean heroMutedByDefault,
                boolean heroLoop
        ) {
            this(enabled, featuredSeason, featuredYear, heroSlides, latestUpdated, trendingMovies,
                    topRatedMovies, animeMovies, seasonalItems, rankTrending, rankRating,
                    rankSeasonal, weeklySchedule, genres, heroDisplayMode, heroAutoplay,
                    heroMutedByDefault, heroLoop, List.of(), null);
        }

        public AnimeHubPayload(
                boolean enabled,
                String featuredSeason,
                int featuredYear,
                List<HeroSlideItem> heroSlides,
                List<MovieSummary> latestUpdated,
                List<MovieSummary> trendingMovies,
                List<MovieSummary> topRatedMovies,
                List<MovieSummary> animeMovies,
                List<SeasonalAnimeCard> seasonalItems,
                List<AnimeRankItem> rankTrending,
                List<AnimeRankItem> rankRating,
                List<AnimeRankItem> rankSeasonal,
                List<AnimeDaySchedule> weeklySchedule,
                List<String> genres
        ) {
            this(enabled, featuredSeason, featuredYear, heroSlides, latestUpdated, trendingMovies,
                    topRatedMovies, animeMovies, seasonalItems, rankTrending, rankRating,
                    rankSeasonal, weeklySchedule, genres, "slider", true, true, true, List.of(), null);
        }
    }
}
