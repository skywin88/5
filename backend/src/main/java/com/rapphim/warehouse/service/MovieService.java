package com.rapphim.warehouse.service;

import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.CacheConfig;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.provider.MovieProvider;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.provider.ProviderSupport;
import com.rapphim.warehouse.service.AdminStateService.MovieOverride;
import com.rapphim.warehouse.service.MovieViewService.TrackedMovie;
import com.rapphim.warehouse.service.admin.CmsMoviesService;
import com.rapphim.warehouse.service.admin.StreamingInfraService;
import jakarta.annotation.PreDestroy;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Supplier;
import java.util.stream.Collectors;

/**
 * Tang nghiep vu cho phim: chon nguon, goi provider tuong ung, ap dung ghi de CMS va cache lai ket qua.
 */
@Service
public class MovieService {

    private static final int MAX_RELATED_RESULTS = 12;
    private static final Set<String> RELATED_STOPWORDS = Set.of(
            "tap", "phan", "movie", "phim", "the", "of", "and", "full",
            "season", "part", "ep", "episode", "vietsub", "thuyet", "minh",
            "long", "tieng", "hd", "fhd", "a", "an", "in", "on", "to", "is", "it", "by", "at"
    );
    private static final Set<String> STRICT_TAXONOMY_PROVIDERS = Set.of("kkphim", "cms");

    private final ProviderRegistry registry;
    private final ObjectProvider<CmsMoviesService> cmsMoviesProvider;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final ObjectProvider<MovieViewService> viewServiceProvider;
    private final ObjectProvider<StreamingInfraService> streamingInfraProvider;
    private final ObjectProvider<ShortDramaService> shortDramaProvider;
    private final ExecutorService relatedExecutor = Executors.newFixedThreadPool(4, r -> {
        Thread t = new Thread(r, "related-lookup");
        t.setDaemon(true);
        return t;
    });

    @PreDestroy
    void shutdownRelatedExecutor() {
        relatedExecutor.shutdownNow();
    }

    public MovieService(ProviderRegistry registry) {
        this(registry, null, null, null, null);
    }

    public MovieService(ProviderRegistry registry,
                        ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                        ObjectProvider<AdminStateService> adminStateProvider) {
        this(registry, cmsMoviesProvider, adminStateProvider, null, null);
    }

    public MovieService(ProviderRegistry registry,
                        ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                        ObjectProvider<AdminStateService> adminStateProvider,
                        ObjectProvider<MovieViewService> viewServiceProvider) {
        this(registry, cmsMoviesProvider, adminStateProvider, viewServiceProvider, null);
    }

    @Autowired
    public MovieService(ProviderRegistry registry,
                        ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                        ObjectProvider<AdminStateService> adminStateProvider,
                        ObjectProvider<MovieViewService> viewServiceProvider,
                        ObjectProvider<StreamingInfraService> streamingInfraProvider,
                        ObjectProvider<ShortDramaService> shortDramaProvider) {
        this.registry = registry;
        this.cmsMoviesProvider = cmsMoviesProvider;
        this.adminStateProvider = adminStateProvider;
        this.viewServiceProvider = viewServiceProvider;
        this.streamingInfraProvider = streamingInfraProvider;
        this.shortDramaProvider = shortDramaProvider;
    }

    public MovieService(ProviderRegistry registry,
                        ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                        ObjectProvider<AdminStateService> adminStateProvider,
                        ObjectProvider<MovieViewService> viewServiceProvider,
                        ObjectProvider<StreamingInfraService> streamingInfraProvider) {
        this(registry, cmsMoviesProvider, adminStateProvider, viewServiceProvider, streamingInfraProvider, null);
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'latest:' + #provider + ':' + #query.page() + ':' + #query.limit()"
                    + " + ':' + #query.category() + ':' + #query.country() + ':' + #query.year()"
                    + " + ':' + #query.sortField() + ':' + #query.sortType()")
    public PageResponse<MovieSummary> latest(String provider, MovieQuery query) {
        String activeProvider = resolveActiveProviderCode(provider);
        PageResponse<MovieSummary> page = applyOverridesToPage(activeProvider, resolve(activeProvider).latest(query));
        if (hasAnyFilter(query)) {
            return filterPage(page, query.category(), query.country(), query.year(), null);
        }
        return page;
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'type:' + #provider + ':' + #listType + ':' + #query.page() + ':' + #query.limit()"
                    + " + ':' + #query.category() + ':' + #query.country() + ':' + #query.year()"
                    + " + ':' + #query.sortField() + ':' + #query.sortType()")
    public PageResponse<MovieSummary> listByType(String provider, ListType listType, MovieQuery query) {
        String activeProvider = resolveActiveProviderCode(provider);
        PageResponse<MovieSummary> page = applyOverridesToPage(activeProvider, resolve(activeProvider).listByType(listType, query));
        if (hasAnyFilter(query)) {
            return filterPage(page, query.category(), query.country(), query.year(), listType.slug());
        }
        return page;
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'search:' + #provider + ':' + #keyword.toLowerCase()"
                    + " + ':' + #query.page() + ':' + #query.limit()")
    public PageResponse<MovieSummary> search(String provider, String keyword, MovieQuery query) {
        if (keyword == null || keyword.isBlank()) {
            throw new IllegalArgumentException("Tham so 'keyword' khong duoc de trong");
        }
        String activeProvider = resolveActiveProviderCode(provider);
        return applyOverridesToPage(activeProvider, resolve(activeProvider).search(keyword.trim(), query));
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'category:' + #provider + ':' + #categorySlug + ':' + #query.page() + ':' + #query.limit()"
                    + " + ':' + #query.country() + ':' + #query.year()"
                    + " + ':' + #query.sortField() + ':' + #query.sortType()")
    public PageResponse<MovieSummary> listByCategory(String provider, String categorySlug, MovieQuery query) {
        String activeProvider = resolveActiveProviderCode(provider);
        PageResponse<MovieSummary> page = applyOverridesToPage(activeProvider, resolve(activeProvider).listByCategory(categorySlug, query));
        return filterPage(page, categorySlug, query.country(), query.year(), null);
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'country:' + #provider + ':' + #countrySlug + ':' + #query.page() + ':' + #query.limit()"
                    + " + ':' + #query.category() + ':' + #query.year()"
                    + " + ':' + #query.sortField() + ':' + #query.sortType()")
    public PageResponse<MovieSummary> listByCountry(String provider, String countrySlug, MovieQuery query) {
        String activeProvider = resolveActiveProviderCode(provider);
        PageResponse<MovieSummary> page = applyOverridesToPage(activeProvider, resolve(activeProvider).listByCountry(countrySlug, query));
        return filterPage(page, query.category(), countrySlug, query.year(), null);
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'year:' + #provider + ':' + #year + ':' + #query.page() + ':' + #query.limit()"
                    + " + ':' + #query.category() + ':' + #query.country()"
                    + " + ':' + #query.sortField() + ':' + #query.sortType()")
    public PageResponse<MovieSummary> listByYear(String provider, int year, MovieQuery query) {
        if (year < 1900 || year > 2100) {
            throw new IllegalArgumentException("Nam '" + year + "' nam ngoai khoang hop le 1900-2100");
        }
        String activeProvider = resolveActiveProviderCode(provider);
        PageResponse<MovieSummary> page = applyOverridesToPage(activeProvider, resolve(activeProvider).listByYear(year, query));
        return filterPage(page, query.category(), query.country(), year, null);
    }

    /**
     * Loc hau kiem danh sach phim theo bo loc ket hop (the loai, quoc gia, nam, loai phim).
     * Giu an toan cho cac nguon thieu metadata phan loai trong danh sach, nhung kiem tra chat
     * voi nguon kkphim/cms (luon co du categories, countries, year, type).
     */
    public List<MovieSummary> verifyMatchesFilter(List<MovieSummary> items,
                                                  String category,
                                                  String country,
                                                  Integer year,
                                                  String typeSlug) {
        if (items == null || items.isEmpty()) {
            return List.of();
        }
        String normCat = normalizeSlugOrNull(category);
        String normCountry = normalizeSlugOrNull(country);
        String normType = normalizeStructuralType(typeSlug);
        if (normCat == null && normCountry == null && year == null && normType == null) {
            return List.copyOf(items);
        }

        List<MovieSummary> matched = new ArrayList<>(items.size());
        for (MovieSummary item : items) {
            if (item != null && matchesCombinedFilter(item, normCat, normCountry, year, normType)) {
                matched.add(item);
            }
        }
        return List.copyOf(matched);
    }

    /**
     * Goi y toi da 12 phim lien quan dua tren tu khoa ten phim, the loai, quoc gia,
     * loai phim, nam phat hanh va diem TMDB.
     */
    @Cacheable(
            sync = true,
            cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'related:' + #provider + ':' + #slug + ':' + T(String).valueOf(#extraKeywords)"
    )
    public RelatedMoviesResponse relatedMovies(String slug, String provider, List<String> extraKeywords) {
        String effectiveProvider = resolveActiveProviderCode(provider);
        MovieDetail detail = findBySlug(effectiveProvider, slug);
        String currentSlug = detail.slug() != null ? detail.slug().trim() : (slug == null ? "" : slug.trim());

        List<String> keywords = buildRelatedKeywords(detail.name(), detail.originName(), extraKeywords);
        String primaryKeyword = buildPrimarySearchKeyword(detail.name(), detail.originName(), extraKeywords, keywords);

        List<Taxonomy> detailCats = ProviderSupport.orEmpty(detail.categories());
        String cat0 = !detailCats.isEmpty() ? taxonomySlug(detailCats.get(0)) : null;
        String rawCat1 = detailCats.size() >= 2 ? taxonomySlug(detailCats.get(1)) : null;
        // Bo qua cat1 neu trung cat0 de tranh goi lap cung mot the loai
        String cat1 = (rawCat1 != null && !rawCat1.equals(cat0)) ? rawCat1 : null;

        CompletableFuture<PageResponse<MovieSummary>> searchFuture = !primaryKeyword.isBlank()
                ? CompletableFuture.supplyAsync(
                        () -> fetchPageSafely(() -> search(effectiveProvider, primaryKeyword, MovieQuery.of(1, 24))),
                        relatedExecutor)
                : CompletableFuture.completedFuture(null);
        CompletableFuture<PageResponse<MovieSummary>> cat0Future = cat0 != null
                ? CompletableFuture.supplyAsync(
                        () -> fetchPageSafely(() -> listByCategory(effectiveProvider, cat0, MovieQuery.of(1, 24))),
                        relatedExecutor)
                : CompletableFuture.completedFuture(null);
        CompletableFuture<PageResponse<MovieSummary>> cat1Future = cat1 != null
                ? CompletableFuture.supplyAsync(
                        () -> fetchPageSafely(() -> listByCategory(effectiveProvider, cat1, MovieQuery.of(1, 24))),
                        relatedExecutor)
                : CompletableFuture.completedFuture(null);

        Map<String, MovieSummary> candidates = new LinkedHashMap<>();
        collectFetchedPage(candidates, searchFuture.join());
        collectFetchedPage(candidates, cat0Future.join());
        collectFetchedPage(candidates, cat1Future.join());

        MovieViewService viewService = viewServiceProvider != null ? viewServiceProvider.getIfAvailable() : null;
        if (viewService != null) {
            for (TrackedMovie tm : viewService.snapshotTrackedMovies()) {
                if (tm != null && tm.movie() != null) {
                    putCandidateIfValid(candidates, tm.movie());
                }
            }
        }

        Map<String, MovieOverride> overrides = loadOverrides();
        Set<String> detailCatSlugs = extractTaxonomySlugs(detailCats);
        Set<String> detailCountrySlugs = extractTaxonomySlugs(detail.countries());
        String detailType = normalizeStructuralType(detail.type());

        List<ScoredCandidate> scored = new ArrayList<>();
        for (MovieSummary candidate : candidates.values()) {
            String candSlug = candidate.slug() == null ? "" : candidate.slug().trim();
            if (candSlug.isEmpty() || candSlug.equalsIgnoreCase(currentSlug)) {
                continue;
            }
            String candProvider = (candidate.provider() == null || candidate.provider().isBlank())
                    ? effectiveProvider
                    : candidate.provider().trim().toLowerCase(Locale.ROOT);
            MovieOverride ov = overrides.get(candProvider + ":" + candSlug);
            if (ov != null && ov.hidden()) {
                continue;
            }
            scored.add(scoreRelatedCandidate(
                    candidate, keywords, detailCatSlugs, detailCountrySlugs, detailType, detail.year()));
        }

        scored.sort(Comparator
                .comparingDouble(ScoredCandidate::score).reversed()
                .thenComparing(Comparator.comparingDouble((ScoredCandidate sc) -> tmdbScore(sc.movie())).reversed())
                .thenComparing(Comparator.comparingInt(
                        (ScoredCandidate sc) -> sc.movie().year() != null ? sc.movie().year() : 0).reversed()));

        List<ScoredCandidate> top = scored.stream().limit(MAX_RELATED_RESULTS).toList();
        List<MovieSummary> items = top.stream().map(ScoredCandidate::movie).toList();
        String reason = buildRelatedReason(top, detailCats);
        return new RelatedMoviesResponse(items, reason);
    }

    public record RelatedMoviesResponse(List<MovieSummary> items, String reason) {}

    /**
     * @throws ResourceNotFoundException neu nguon khong co phim voi slug tuong ung hoac phim bi an
     */
    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_DETAIL_CACHE, key = "#provider + ':' + #slug")
    public MovieDetail findBySlug(String provider, String slug) {
        String effectiveProvider = resolveActiveProviderCode(provider);
        Map<String, MovieOverride> overrides = loadOverrides();
        MovieOverride ov = slug == null ? null : overrides.get(effectiveProvider + ":" + slug.trim());
        if (ov != null && ov.hidden()) {
            throw new ResourceNotFoundException("MOVIE_NOT_FOUND",
                    "Không tìm thấy phim với mã '" + slug + "' trên máy chủ đã chọn.");
        }
        MovieDetail detail = resolveLocalShortDetail(effectiveProvider, slug)
                .orElseGet(() -> resolve(effectiveProvider).findBySlug(slug)
                        .orElseThrow(() -> new ResourceNotFoundException("MOVIE_NOT_FOUND",
                                "Không tìm thấy phim với mã '" + slug + "' trên máy chủ đã chọn.")));
        return applyOverrideToDetail(detail, ov);
    }

    private Optional<MovieDetail> resolveLocalShortDetail(String effectiveProvider, String slug) {
        if (!ShortDramaService.BUILT_IN_SOURCE.equals(effectiveProvider) || shortDramaProvider == null) {
            return Optional.empty();
        }
        ShortDramaService sds = shortDramaProvider.getIfAvailable();
        return sds != null ? sds.findLocalDetail(slug) : Optional.empty();
    }

    private PageResponse<MovieSummary> applyOverridesToPage(String provider, PageResponse<MovieSummary> page) {
        if (page == null || page.items() == null || page.items().isEmpty()) {
            return page;
        }
        Map<String, MovieOverride> overrides = loadOverrides();
        if (overrides.isEmpty()) {
            return page;
        }
        String fallbackProvider = normalizeProvider(provider);
        List<MovieSummary> adjusted = new ArrayList<>(page.items().size());
        boolean changed = false;
        for (MovieSummary item : page.items()) {
            if (item == null || item.slug() == null) continue;
            String itemProvider = (item.provider() == null || item.provider().isBlank())
                    ? fallbackProvider
                    : item.provider().trim().toLowerCase(Locale.ROOT);
            MovieOverride ov = overrides.get(itemProvider + ":" + item.slug().trim());
            if (ov != null && ov.hidden()) {
                changed = true;
                continue;
            }
            if (ov != null && (hasText(ov.customTitle()) || hasText(ov.customPoster()))) {
                changed = true;
                adjusted.add(new MovieSummary(
                        item.id(), item.slug(),
                        hasText(ov.customTitle()) ? ov.customTitle().trim() : item.name(),
                        item.originName(),
                        hasText(ov.customPoster()) ? ov.customPoster().trim() : item.posterUrl(),
                        item.thumbUrl(), item.year(), item.type(), item.quality(), item.lang(),
                        item.time(), item.episodeCurrent(), item.categories(), item.countries(),
                        item.tmdb(), item.imdb(), item.provider(), item.modifiedAt()
                ));
            } else {
                adjusted.add(item);
            }
        }
        return changed ? PageResponse.of(List.copyOf(adjusted), page.meta(), page.provider()) : page;
    }

    private static MovieDetail applyOverrideToDetail(MovieDetail detail, MovieOverride ov) {
        if (detail == null || ov == null) return detail;
        if (!hasText(ov.customTitle()) && !hasText(ov.customPoster())) return detail;
        return new MovieDetail(
                detail.id(), detail.slug(),
                hasText(ov.customTitle()) ? ov.customTitle().trim() : detail.name(),
                detail.originName(), detail.content(),
                hasText(ov.customPoster()) ? ov.customPoster().trim() : detail.posterUrl(),
                detail.thumbUrl(), detail.trailerUrl(), detail.year(), detail.type(), detail.status(),
                detail.quality(), detail.lang(), detail.time(), detail.episodeCurrent(),
                detail.episodeTotal(), detail.actors(), detail.directors(), detail.categories(),
                detail.countries(), detail.servers(), detail.tmdb(), detail.imdb(),
                detail.provider(), detail.modifiedAt()
        );
    }

    private Map<String, MovieOverride> loadOverrides() {
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        return adminState != null ? adminState.movieOverridesMap() : Map.of();
    }

    private String resolveActiveProviderCode(String provider) {
        String normalized = normalizeProvider(provider);
        StreamingInfraService infra = streamingInfraProvider != null ? streamingInfraProvider.getIfAvailable() : null;
        return infra != null ? infra.resolveActiveProvider(normalized) : normalized;
    }

    private static String normalizeProvider(String provider) {
        return (provider == null || provider.isBlank()) ? "kkphim" : provider.trim().toLowerCase(Locale.ROOT);
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    /**
     * Tim cai dat theo ma nguon.
     */
    private MovieProvider resolve(String provider) {
        String clean = provider == null ? "" : provider.trim().toLowerCase(Locale.ROOT);
        if (ShortDramaService.BUILT_IN_SOURCE.equals(clean)) {
            ShortDramaService sds = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
            return sds != null ? sds.asMovieProvider() : ShortDramaService.emptyOfflineMovieProvider();
        }
        if (CmsMoviesService.PROVIDER_CODE.equals(clean) && cmsMoviesProvider != null) {
            CmsMoviesService cms = cmsMoviesProvider.getIfAvailable();
            if (cms != null) {
                return cms.asMovieProvider();
            }
        }
        return registry.get(provider);
    }

    // ------------------------------------------------------------------ loc ket hop & goi y lien quan

    private static boolean hasAnyFilter(MovieQuery query) {
        return query != null && (query.category() != null || query.country() != null || query.year() != null);
    }

    private PageResponse<MovieSummary> filterPage(PageResponse<MovieSummary> page,
                                                  String category,
                                                  String country,
                                                  Integer year,
                                                  String typeSlug) {
        if (page == null || page.items() == null || page.items().isEmpty()) {
            return page;
        }
        List<MovieSummary> filtered = verifyMatchesFilter(page.items(), category, country, year, typeSlug);
        return filtered.size() == page.items().size()
                ? page
                : PageResponse.of(filtered, page.meta(), page.provider());
    }

    private static boolean matchesCombinedFilter(MovieSummary item,
                                                 String normCat,
                                                 String normCountry,
                                                 Integer year,
                                                 String normType) {
        String prov = normalizeProvider(item.provider());
        boolean strict = STRICT_TAXONOMY_PROVIDERS.contains(prov);

        if (normCat != null) {
            List<Taxonomy> cats = item.categories();
            if (cats == null || cats.isEmpty()) {
                if (strict) return false;
            } else if (!hasTaxonomySlug(cats, normCat)) {
                return false;
            }
        }
        if (normCountry != null) {
            List<Taxonomy> countries = item.countries();
            if (countries == null || countries.isEmpty()) {
                if (strict) return false;
            } else if (!hasTaxonomySlug(countries, normCountry)) {
                return false;
            }
        }
        if (year != null) {
            if (item.year() == null || item.year() <= 0) {
                if (strict) return false;
            } else if (!year.equals(item.year())) {
                return false;
            }
        }
        if (normType != null) {
            String itemType = normalizeStructuralType(item.type());
            if (itemType == null) {
                if (strict) return false;
            } else if (!normType.equals(itemType)) {
                return false;
            }
        }
        return true;
    }

    private static boolean hasTaxonomySlug(List<Taxonomy> list, String expectedSlug) {
        for (Taxonomy t : list) {
            if (t == null) continue;
            if (expectedSlug.equals(taxonomySlug(t))) {
                return true;
            }
        }
        return false;
    }

    private static String taxonomySlug(Taxonomy t) {
        if (t == null) return null;
        String fromSlug = normalizeSlugOrNull(t.slug());
        return fromSlug != null ? fromSlug : normalizeSlugOrNull(t.name());
    }

    private static Set<String> extractTaxonomySlugs(List<Taxonomy> list) {
        if (list == null || list.isEmpty()) return Set.of();
        Set<String> out = new LinkedHashSet<>();
        for (Taxonomy t : list) {
            String slug = taxonomySlug(t);
            if (slug != null) out.add(slug);
        }
        return out;
    }

    private static String normalizeSlugOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String slug = ProviderSupport.slugify(raw);
        if (slug == null || "all".equals(slug)) return null;
        return slug;
    }

    private static String normalizeStructuralType(String raw) {
        if (raw == null || raw.isBlank()) return null;
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "phim-bo", "series" -> "series";
            case "phim-le", "single" -> "single";
            case "hoat-hinh", "hoathinh" -> "hoathinh";
            case "tv-shows", "tvshows" -> "tvshows";
            default -> null;
        };
    }

    private static PageResponse<MovieSummary> fetchPageSafely(Supplier<PageResponse<MovieSummary>> call) {
        try {
            return call.get();
        } catch (RuntimeException ignored) {
            // Mot nguon/truy van phu loi khong duoc lam hong goi y phim lien quan
            return null;
        }
    }

    private static void collectFetchedPage(Map<String, MovieSummary> sink, PageResponse<MovieSummary> page) {
        if (page != null && page.items() != null) {
            for (MovieSummary item : page.items()) {
                putCandidateIfValid(sink, item);
            }
        }
    }

    private static void putCandidateIfValid(Map<String, MovieSummary> sink, MovieSummary item) {
        if (item == null || item.slug() == null || item.slug().isBlank()) return;
        String key = item.slug().trim().toLowerCase(Locale.ROOT);
        sink.putIfAbsent(key, item);
    }

    private static List<String> buildRelatedKeywords(String name, String originName, List<String> extraKeywords) {
        Set<String> tokens = new LinkedHashSet<>();
        collectTokens(name, tokens);
        collectTokens(originName, tokens);
        if (extraKeywords != null) {
            for (String kw : extraKeywords) {
                collectTokens(kw, tokens);
            }
        }
        return tokens.stream().limit(16).toList();
    }

    private static String buildPrimarySearchKeyword(String name,
                                                    String originName,
                                                    List<String> extraKeywords,
                                                    List<String> allKeywords) {
        Set<String> nameTokens = new LinkedHashSet<>();
        collectTokens(name, nameTokens);
        if (!nameTokens.isEmpty()) {
            return nameTokens.stream().limit(2).collect(Collectors.joining(" "));
        }
        Set<String> originTokens = new LinkedHashSet<>();
        collectTokens(originName, originTokens);
        if (!originTokens.isEmpty()) {
            return originTokens.stream().limit(2).collect(Collectors.joining(" "));
        }
        if (extraKeywords != null) {
            for (String kw : extraKeywords) {
                Set<String> extraTokens = new LinkedHashSet<>();
                collectTokens(kw, extraTokens);
                if (!extraTokens.isEmpty()) {
                    return extraTokens.stream().limit(2).collect(Collectors.joining(" "));
                }
            }
        }
        return allKeywords.stream().limit(2).collect(Collectors.joining(" "));
    }

    private static void collectTokens(String raw, Set<String> sink) {
        if (raw == null || raw.isBlank()) return;
        String ascii = foldAscii(raw);
        if (ascii.isEmpty()) return;
        for (String part : ascii.split("[^a-z0-9]+")) {
            if (part.length() < 2 || RELATED_STOPWORDS.contains(part) || isAllDigits(part)) {
                continue;
            }
            sink.add(part);
        }
    }

    private static boolean isAllDigits(String s) {
        for (int i = 0; i < s.length(); i++) {
            if (!Character.isDigit(s.charAt(i))) return false;
        }
        return true;
    }

    private static String foldAscii(String raw) {
        if (raw == null) return "";
        String decomposed = Normalizer.normalize(raw.trim().toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        return decomposed
                .replace('\u0111', 'd')
                .replaceAll("\\p{InCombiningDiacriticalMarks}+", "")
                .trim();
    }

    private static ScoredCandidate scoreRelatedCandidate(MovieSummary candidate,
                                                         List<String> keywords,
                                                         Set<String> detailCatSlugs,
                                                         Set<String> detailCountrySlugs,
                                                         String detailType,
                                                         Integer detailYear) {
        double score = 0.0;
        Set<String> candTokens = new LinkedHashSet<>();
        collectTokens(candidate.name(), candTokens);
        collectTokens(candidate.originName(), candTokens);

        List<String> matchedKeywords = new ArrayList<>();
        for (String kw : keywords) {
            if (candTokens.contains(kw)) {
                score += 10.0;
                matchedKeywords.add(kw);
            }
        }

        List<String> matchedCategories = new ArrayList<>();
        Set<String> candCats = extractTaxonomySlugs(candidate.categories());
        for (String cat : candCats) {
            if (detailCatSlugs.contains(cat)) {
                score += 5.0;
                matchedCategories.add(cat);
            }
        }

        boolean countryMatch = !detailCountrySlugs.isEmpty()
                && extractTaxonomySlugs(candidate.countries()).stream().anyMatch(detailCountrySlugs::contains);
        boolean typeMatch = detailType != null
                && detailType.equals(normalizeStructuralType(candidate.type()));
        if (countryMatch && typeMatch) {
            score += 4.0;
        }

        if (detailYear != null && candidate.year() != null && Math.abs(detailYear - candidate.year()) <= 3) {
            score += 2.0;
        }

        score += 0.1 * tmdbScore(candidate);
        return new ScoredCandidate(candidate, score, List.copyOf(matchedKeywords), List.copyOf(matchedCategories));
    }

    private static double tmdbScore(MovieSummary m) {
        if (m == null || m.tmdb() == null || m.tmdb().voteAverage() == null) {
            return 0.0;
        }
        return Math.max(0.0, m.tmdb().voteAverage());
    }

    private static String buildRelatedReason(List<ScoredCandidate> top, List<Taxonomy> detailCats) {
        if (top.isEmpty()) {
            return "Chưa có phim tương đồng phù hợp";
        }
        ScoredCandidate best = top.get(0);
        List<String> kwSample = best.matchedKeywords().stream().limit(2).toList();
        String catLabel = findCategoryLabel(best.matchedCategories(), detailCats);
        if (!kwSample.isEmpty() && catLabel != null) {
            return "Khớp từ khoá '" + String.join(" ", kwSample) + "' · " + catLabel;
        }
        if (!kwSample.isEmpty()) {
            return "Khớp từ khoá '" + String.join(" ", kwSample) + "'";
        }
        if (catLabel != null) {
            return "Cùng thể loại " + catLabel;
        }
        return "Gợi ý tương đồng theo xu hướng";
    }

    private static String findCategoryLabel(List<String> matchedCatSlugs, List<Taxonomy> detailCats) {
        if (matchedCatSlugs.isEmpty() || detailCats == null) return null;
        String target = matchedCatSlugs.get(0);
        for (Taxonomy t : detailCats) {
            if (t != null && target.equals(taxonomySlug(t)) && hasText(t.name())) {
                return t.name().trim();
            }
        }
        return target;
    }

    private record ScoredCandidate(
            MovieSummary movie,
            double score,
            List<String> matchedKeywords,
            List<String> matchedCategories
    ) {}
}
