package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.CacheConfig;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.ProviderType;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.provider.MovieProvider;
import com.rapphim.warehouse.provider.ProviderSupport;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.admin.CmsMoviesModels.CmsMovie;
import com.rapphim.warehouse.service.admin.CmsMoviesModels.PersistedCmsMovies;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;

/**
 * Dich vu quan ly phim tu quan (CMS) luu ben vung tai {@code cms-movies.json}
 * va cung cap hop dong {@link MovieProvider} cho ma nguon {@code "cms"}.
 */
@Service
public class CmsMoviesService {

    private static final Logger log = LoggerFactory.getLogger(CmsMoviesService.class);
    public static final String PROVIDER_CODE = "cms";

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final ObjectProvider<CacheManager> cacheManagerProvider;
    private final MovieProvider movieProvider = new CmsMovieProviderAdapter();

    private volatile PersistedCmsMovies state;
    private volatile boolean loadFailed;

    public CmsMoviesService(AdminProperties adminProperties, ObjectMapper mapper) {
        this(adminProperties, mapper, null, null);
    }

    @Autowired
    public CmsMoviesService(AdminProperties adminProperties,
                            ObjectMapper mapper,
                            ObjectProvider<AdminStateService> adminStateProvider,
                            ObjectProvider<CacheManager> cacheManagerProvider) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.adminStateProvider = adminStateProvider;
        this.cacheManagerProvider = cacheManagerProvider;
        this.state = loadOrDefault();
    }

    // ------------------------------------------------------------------ Quan tri CRUD

    public PageResponse<CmsMovie> list(String q, String type, String status, int page, int size) {
        int safePage = Math.max(1, page);
        int safeSize = Math.max(1, Math.min(100, size));
        String needle = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        String slugNeedle = ProviderSupport.slugify(needle);
        String normType = (type == null || type.isBlank() || "all".equalsIgnoreCase(type))
                ? null : CmsMoviesModels.normalizeType(type);
        String normStatus = (status == null || status.isBlank() || "all".equalsIgnoreCase(status))
                ? null : status.trim().toLowerCase(Locale.ROOT);

        List<CmsMovie> filtered = state.movies().stream()
                .filter(m -> needle.isEmpty() || matchesSearch(m, needle, slugNeedle))
                .filter(m -> normType == null || normType.equals(m.type()))
                .filter(m -> matchesAdminStatus(m, normStatus))
                .sorted(Comparator.comparing(CmsMovie::updatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();

        int from = (safePage - 1) * safeSize;
        List<CmsMovie> slice = from >= filtered.size()
                ? List.of()
                : filtered.subList(from, Math.min(from + safeSize, filtered.size()));
        return PageResponse.of(slice, PageMeta.of(safePage, safeSize, filtered.size()), PROVIDER_CODE);
    }

    public List<CmsMovie> allRawMovies() {
        return state.movies();
    }

    public Optional<CmsMovie> findAdminBySlug(String slug) {
        if (slug == null || slug.isBlank()) return Optional.empty();
        String needle = slug.trim().toLowerCase(Locale.ROOT);
        return state.movies().stream()
                .filter(m -> m.slug().equalsIgnoreCase(needle) || m.id().equals(slug.trim()))
                .findFirst();
    }

    public CmsMovie getAdminBySlug(String slug) {
        return findAdminBySlug(slug).orElseThrow(() -> new ResourceNotFoundException(
                "CMS_MOVIE_NOT_FOUND", "Không tìm thấy phim CMS '" + slug + "'."));
    }

    public boolean existsByIdOrSlug(String id, String slug) {
        if (id != null && !id.isBlank()) {
            String cleanId = id.trim();
            if (state.movies().stream().anyMatch(m -> m.id().equals(cleanId))) return true;
        }
        if (slug != null && !slug.isBlank()) {
            String cleanSlug = ProviderSupport.slugify(slug);
            return cleanSlug != null && state.movies().stream().anyMatch(m -> m.slug().equalsIgnoreCase(cleanSlug));
        }
        return false;
    }

    public synchronized CmsMovie save(CmsMovie input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu dữ liệu phim CMS.");
        }
        List<CmsMovie> current = state.movies();
        String reqId = CmsMoviesModels.cleanText(input.id(), 64, "");
        CmsMovie existingById = reqId.isEmpty() ? null : current.stream()
                .filter(m -> m.id().equals(reqId)).findFirst().orElse(null);

        CmsMovie probe = CmsMoviesModels.sanitizeMovie(input, existingById, true);
        CmsMovie existingBySlug = current.stream()
                .filter(m -> m.slug().equalsIgnoreCase(probe.slug())).findFirst().orElse(null);

        if (existingById != null && existingBySlug != null && !existingById.id().equals(existingBySlug.id())) {
            throw new IllegalArgumentException("Slug '" + probe.slug() + "' đã được dùng cho phim khác.");
        }

        CmsMovie targetExisting = existingById != null ? existingById : existingBySlug;
        if (targetExisting == null && current.size() >= CmsMoviesModels.MAX_CMS_MOVIES) {
            throw new IllegalArgumentException(
                    "Kho phim CMS đã đạt giới hạn tối đa " + CmsMoviesModels.MAX_CMS_MOVIES + " phim.");
        }

        CmsMovie saved = CmsMoviesModels.sanitizeMovie(input, targetExisting, true);
        List<CmsMovie> next = new ArrayList<>(current.size() + 1);
        next.add(saved);
        for (CmsMovie item : current) {
            if (targetExisting != null && item.id().equals(targetExisting.id())) {
                continue;
            }
            next.add(item);
        }

        persistAndSwap(new PersistedCmsMovies(List.copyOf(next)));
        invalidateMovieCaches();
        return saved;
    }

    public synchronized boolean delete(String slug) {
        if (slug == null || slug.isBlank()) return false;
        String needle = slug.trim();
        List<CmsMovie> next = state.movies().stream()
                .filter(m -> !(m.slug().equalsIgnoreCase(needle) || m.id().equals(needle)))
                .toList();
        if (next.size() == state.movies().size()) {
            return false;
        }
        persistAndSwap(new PersistedCmsMovies(next));
        invalidateMovieCaches();
        return true;
    }

    // ------------------------------------------------------------------ Giao tiep MovieProvider ("cms")

    public MovieProvider asMovieProvider() {
        return movieProvider;
    }

    public Optional<MovieDetail> getBySlug(String slug) {
        if (slug == null || slug.isBlank()) return Optional.empty();
        String needle = slug.trim().toLowerCase(Locale.ROOT);
        return state.movies().stream()
                .filter(m -> !m.hidden() && m.slug().equalsIgnoreCase(needle))
                .findFirst()
                .map(CmsMoviesModels::toMovieDetail);
    }

    public PageResponse<MovieSummary> latest(MovieQuery query) {
        return filterAndPaginate(state.movies().stream().filter(m -> !m.hidden()).toList(), query);
    }

    public PageResponse<MovieSummary> listByType(ListType listType, MovieQuery query) {
        List<CmsMovie> matched = state.movies().stream()
                .filter(m -> !m.hidden())
                .filter(m -> matchesListType(m, listType))
                .toList();
        return filterAndPaginate(matched, query);
    }

    public PageResponse<MovieSummary> search(String keyword, MovieQuery query) {
        String needle = keyword == null ? "" : keyword.trim().toLowerCase(Locale.ROOT);
        String slugNeedle = ProviderSupport.slugify(needle);
        List<CmsMovie> matched = state.movies().stream()
                .filter(m -> !m.hidden())
                .filter(m -> needle.isEmpty() || matchesSearch(m, needle, slugNeedle))
                .toList();
        return filterAndPaginate(matched, query);
    }

    public PageResponse<MovieSummary> listByCategory(String categorySlug, MovieQuery query) {
        String clean = ProviderSupport.slugify(categorySlug);
        List<CmsMovie> matched = state.movies().stream()
                .filter(m -> !m.hidden())
                .filter(m -> clean != null && hasTaxonomy(m.categories(), clean))
                .toList();
        return filterAndPaginate(matched, query);
    }

    public PageResponse<MovieSummary> listByCountry(String countrySlug, MovieQuery query) {
        String clean = ProviderSupport.slugify(countrySlug);
        List<CmsMovie> matched = state.movies().stream()
                .filter(m -> !m.hidden())
                .filter(m -> clean != null && hasTaxonomy(m.countries(), clean))
                .toList();
        return filterAndPaginate(matched, query);
    }

    public PageResponse<MovieSummary> listByYear(int year, MovieQuery query) {
        List<CmsMovie> matched = state.movies().stream()
                .filter(m -> !m.hidden())
                .filter(m -> m.year() != null && m.year() == year)
                .toList();
        return filterAndPaginate(matched, query);
    }

    public List<Taxonomy> categories() {
        Map<String, Taxonomy> collected = new LinkedHashMap<>();
        for (CmsMovie m : state.movies()) {
            if (m.hidden() || m.categories() == null) continue;
            for (Taxonomy t : m.categories()) {
                collected.putIfAbsent(t.slug(), t);
            }
        }
        return collected.values().stream()
                .sorted(Comparator.comparing(Taxonomy::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    public List<Taxonomy> countries() {
        Map<String, Taxonomy> collected = new LinkedHashMap<>();
        for (CmsMovie m : state.movies()) {
            if (m.hidden() || m.countries() == null) continue;
            for (Taxonomy t : m.countries()) {
                collected.putIfAbsent(t.slug(), t);
            }
        }
        return collected.values().stream()
                .sorted(Comparator.comparing(Taxonomy::name, String.CASE_INSENSITIVE_ORDER))
                .toList();
    }

    // ------------------------------------------------------------------ Helpers loc & sap xep

    private PageResponse<MovieSummary> filterAndPaginate(List<CmsMovie> source, MovieQuery rawQuery) {
        MovieQuery query = rawQuery == null ? MovieQuery.of(1, MovieQuery.DEFAULT_LIMIT) : rawQuery;
        String cat = ProviderSupport.slugify(query.category());
        String country = ProviderSupport.slugify(query.country());
        Integer year = query.year();

        Comparator<CmsMovie> comparator = buildComparator(query);
        List<CmsMovie> filtered = source.stream()
                .filter(m -> cat == null || hasTaxonomy(m.categories(), cat))
                .filter(m -> country == null || hasTaxonomy(m.countries(), country))
                .filter(m -> year == null || Objects.equals(m.year(), year))
                .sorted(comparator)
                .toList();

        int from = (query.page() - 1) * query.limit();
        List<MovieSummary> pageItems = from >= filtered.size()
                ? List.of()
                : filtered.subList(from, Math.min(from + query.limit(), filtered.size()))
                        .stream().map(CmsMoviesModels::toMovieSummary).toList();
        return PageResponse.of(pageItems, PageMeta.of(query.page(), query.limit(), filtered.size()), PROVIDER_CODE);
    }

    private static Comparator<CmsMovie> buildComparator(MovieQuery query) {
        boolean asc = "asc".equalsIgnoreCase(query.sortType());
        Comparator<CmsMovie> cmp;
        if ("year".equalsIgnoreCase(query.sortField())) {
            cmp = Comparator.comparing(CmsMovie::year, Comparator.nullsLast(Comparator.naturalOrder()));
        } else {
            cmp = Comparator.comparing(CmsMovie::updatedAt, Comparator.nullsLast(Comparator.naturalOrder()));
        }
        return asc ? cmp : cmp.reversed();
    }

    private static boolean matchesListType(CmsMovie m, ListType listType) {
        if (listType == null) return true;
        return switch (listType) {
            case PHIM_BO -> "series".equals(m.type());
            case PHIM_LE -> "single".equals(m.type());
            case TV_SHOWS -> "tvshows".equals(m.type());
            case HOAT_HINH -> "hoathinh".equals(m.type());
            case PHIM_VIETSUB -> containsSlugToken(m.lang(), "vietsub");
            case PHIM_THUYET_MINH -> containsSlugToken(m.lang(), "thuyet-minh");
            case PHIM_LONG_TIENG -> containsSlugToken(m.lang(), "long-tieng");
            case DANG_CHIEU -> "ongoing".equals(m.status());
        };
    }

    private static boolean matchesAdminStatus(CmsMovie m, String normStatus) {
        if (normStatus == null) return true;
        return switch (normStatus) {
            case "hidden" -> m.hidden();
            case "visible" -> !m.hidden();
            case "featured" -> m.featured();
            default -> normStatus.equalsIgnoreCase(m.status());
        };
    }

    private static boolean matchesSearch(CmsMovie m, String needle, String slugNeedle) {
        if (containsIgnoreCase(m.name(), needle)
                || containsIgnoreCase(m.originName(), needle)
                || containsIgnoreCase(m.slug(), needle)) {
            return true;
        }
        if (slugNeedle != null && !slugNeedle.isEmpty()) {
            String slugName = ProviderSupport.slugify(m.name());
            String slugOrigin = ProviderSupport.slugify(m.originName());
            if ((slugName != null && slugName.contains(slugNeedle))
                    || (slugOrigin != null && slugOrigin.contains(slugNeedle))) {
                return true;
            }
        }
        return anyMatch(m.actors(), needle) || anyMatch(m.directors(), needle);
    }

    private static boolean anyMatch(List<String> list, String needle) {
        if (list == null) return false;
        for (String s : list) {
            if (containsIgnoreCase(s, needle)) return true;
        }
        return false;
    }

    private static boolean hasTaxonomy(List<Taxonomy> list, String slug) {
        if (list == null || slug == null) return false;
        for (Taxonomy t : list) {
            if (slug.equalsIgnoreCase(t.slug())) return true;
            String nameSlug = ProviderSupport.slugify(t.name());
            if (slug.equalsIgnoreCase(nameSlug)) return true;
        }
        return false;
    }

    private static boolean containsIgnoreCase(String text, String needle) {
        return text != null && text.toLowerCase(Locale.ROOT).contains(needle);
    }

    private static boolean containsSlugToken(String text, String token) {
        String s = ProviderSupport.slugify(text);
        return s != null && s.contains(token);
    }

    // ------------------------------------------------------------------ Luu tru nguyen tu & dong bo cache

    private void invalidateMovieCaches() {
        CacheManager cm = cacheManagerProvider != null ? cacheManagerProvider.getIfAvailable() : null;
        if (cm != null) {
            clearCache(cm, CacheConfig.MOVIE_LIST_CACHE);
            clearCache(cm, CacheConfig.MOVIE_DETAIL_CACHE);
            clearCache(cm, CacheConfig.MOVIE_PREVIEW_CACHE);
            clearCache(cm, CacheConfig.TAXONOMY_CACHE);
        }
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (adminState != null) {
            adminState.bumpConfigVersion();
        }
    }

    private static void clearCache(CacheManager cm, String name) {
        Cache cache = cm.getCache(name);
        if (cache != null) cache.clear();
    }

    private Path stateFile() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return (parent != null ? parent : Path.of("data").toAbsolutePath()).resolve("cms-movies.json");
    }

    public synchronized void reloadFromDisk() {
        this.state = loadOrDefault();
        invalidateMovieCaches();
    }

    private PersistedCmsMovies loadOrDefault() {
        Path path = stateFile();
        if (!Files.exists(path)) {
            this.loadFailed = false;
            return PersistedCmsMovies.defaults();
        }
        try {
            PersistedCmsMovies loaded = mapper.readValue(path.toFile(), PersistedCmsMovies.class);
            this.loadFailed = false;
            return loaded == null ? PersistedCmsMovies.defaults() : loaded.normalized();
        } catch (RuntimeException ex) {
            this.loadFailed = true;
            log.warn("[cms-movies] Tep {} hong ({}) — tam khoa ghi de tu dong.", path, ex.getMessage());
            return PersistedCmsMovies.defaults();
        }
    }

    private void persistAndSwap(PersistedCmsMovies next) {
        if (loadFailed) {
            throw new IllegalStateException(
                    "Tệp cms-movies.json bị hỏng lúc khởi động — tạm khóa ghi đè để tránh mất dữ liệu.");
        }
        try {
            writeToDisk(next);
            this.state = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu phim CMS xuống ổ đĩa.", ex);
        }
    }

    private void writeToDisk(PersistedCmsMovies target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = Files.createTempFile(dir, "cms-movies", ".tmp");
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

    private final class CmsMovieProviderAdapter implements MovieProvider {
        @Override public ProviderType type() { return ProviderType.KKPHIM; }
        @Override public String code() { return PROVIDER_CODE; }
        @Override public PageResponse<MovieSummary> latest(MovieQuery query) { return CmsMoviesService.this.latest(query); }
        @Override public PageResponse<MovieSummary> listByType(ListType listType, MovieQuery query) { return CmsMoviesService.this.listByType(listType, query); }
        @Override public PageResponse<MovieSummary> search(String keyword, MovieQuery query) { return CmsMoviesService.this.search(keyword, query); }
        @Override public PageResponse<MovieSummary> listByCategory(String categorySlug, MovieQuery query) { return CmsMoviesService.this.listByCategory(categorySlug, query); }
        @Override public PageResponse<MovieSummary> listByCountry(String countrySlug, MovieQuery query) { return CmsMoviesService.this.listByCountry(countrySlug, query); }
        @Override public PageResponse<MovieSummary> listByYear(int year, MovieQuery query) { return CmsMoviesService.this.listByYear(year, query); }
        @Override public Optional<MovieDetail> findBySlug(String slug) { return CmsMoviesService.this.getBySlug(slug); }
        @Override public List<Taxonomy> categories() { return CmsMoviesService.this.categories(); }
        @Override public List<Taxonomy> countries() { return CmsMoviesService.this.countries(); }
    }
}
