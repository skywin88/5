package com.rapphim.warehouse.service;

import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.CacheConfig;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.dto.TmdbDetail;
import com.rapphim.warehouse.dto.TmdbDiscoverItem;
import com.rapphim.warehouse.dto.TmdbDiscoverQuery;
import com.rapphim.warehouse.dto.TmdbPerson;
import com.rapphim.warehouse.provider.tmdb.PublicArtworkClient;
import com.rapphim.warehouse.provider.tmdb.TmdbClient;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkAsset;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkCandidate;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * Tang nghiep vu cho TheMovieDB: doi chieu phim cua nguon sang ban ghi TMDB
 * va cache lai ket qua.
 */
@Service
public class TmdbService {

    private static final Logger log = LoggerFactory.getLogger(TmdbService.class);

    private final TmdbClient client;
    private final PublicArtworkClient publicArtwork;
    private final ObjectProvider<MovieService> movieServiceProvider;
    private final ObjectProvider<StreamingInfraService> streamingInfraProvider;

    public TmdbService(TmdbClient client) {
        this(client, null, null, null);
    }

    public TmdbService(TmdbClient client, PublicArtworkClient publicArtwork) {
        this(client, publicArtwork, null, null);
    }

    public TmdbService(TmdbClient client,
                       PublicArtworkClient publicArtwork,
                       ObjectProvider<MovieService> movieServiceProvider) {
        this(client, publicArtwork, movieServiceProvider, null);
    }

    @Autowired
    public TmdbService(TmdbClient client,
                       PublicArtworkClient publicArtwork,
                       ObjectProvider<MovieService> movieServiceProvider,
                       ObjectProvider<StreamingInfraService> streamingInfraProvider) {
        this.client = client;
        this.publicArtwork = publicArtwork;
        this.movieServiceProvider = movieServiceProvider;
        this.streamingInfraProvider = streamingInfraProvider;
    }

    public boolean isConfigured() {
        return client.isConfigured();
    }

    /**
     * Metadata TMDB cua mot phim, doi chieu qua ma TMDB ma nguon phim tra kem.
     *
     * @return rong neu nguon khong kem ma TMDB hoac TMDB khong co ban ghi
     */
    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_DETAIL_CACHE,
            key = "'tmdb:' + #movie.provider() + ':' + #movie.slug()")
    public Optional<TmdbDetail> enrich(MovieDetail movie) {
        if (movie.tmdb() == null || !movie.tmdb().isUsable()) {
            return Optional.empty();
        }
        return client.details(movie.tmdb().type(), movie.tmdb().id());
    }

    /**
     * Nhu {@link #enrich(MovieDetail)} nhung nuot moi loi.
     * Dung cho luong sinh NFO: thieu TMDB thi van phai xuat duoc file.
     */
    public Optional<TmdbDetail> enrichQuietly(MovieDetail movie) {
        if (!isConfigured()) {
            return Optional.empty();
        }
        try {
            return enrich(movie);
        } catch (RuntimeException ex) {
            log.warn("Bo qua metadata TMDB cho '{}': {}", movie.slug(), ex.getMessage());
            return Optional.empty();
        }
    }

    /**
     * Metadata cua mot ban ghi TMDB tra theo ma, khong can phim do co trong
     * kho cua hai nguon. Trang kham pha dung ham nay.
     *
     * @param type {@code movie} hoac {@code tv}
     * @param id   ma tren TMDB
     */
    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_DETAIL_CACHE, key = "'tmdb:' + #type + ':' + #id")
    public Optional<TmdbDetail> details(String type, String id) {
        return client.details(type, id);
    }

    /** Phim cua mot dien vien, tra theo ma TMDB cua nguoi do. */
    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_DETAIL_CACHE, key = "'tmdb:person:' + #id")
    public Optional<TmdbPerson> person(String id) {
        return client.person(id);
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'tmdb:discover:' + #query.page() + ':' + #query.sortBy() + ':' + #query.withGenres()"
                    + " + ':' + #query.withOriginalLanguage() + ':' + #query.year()"
                    + " + ':' + #query.voteAverageGte() + ':' + #query.voteCountGte()"
                    + " + ':' + #query.region() + ':' + #query.includeAdult()")
    public PageResponse<TmdbDiscoverItem> discover(TmdbDiscoverQuery query) {
        return client.discoverMovies(query);
    }

    @Cacheable(sync = true, cacheNames = CacheConfig.TAXONOMY_CACHE, key = "'tmdb:genres:' + #type")
    public List<Taxonomy> genres(String type) {
        return client.genres(type);
    }

    /**
     * Tim kiem phim & bo anh cho Admin: gop TMDB (neu da cau hinh) va nguon cong khai da kenh.
     */
    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_LIST_CACHE,
            key = "'art:search:' + #q + ':' + #imdbId + ':' + #tmdbId + ':' + #type + ':' + #year + ':' + #root.target.isConfigured()")
    public List<ArtworkCandidate> searchArtworks(String q, String imdbId, String tmdbId, String type, Integer year) {
        Map<String, ArtworkCandidate> dedup = new LinkedHashMap<>();
        if (isConfigured()) {
            try {
                for (ArtworkCandidate c : client.searchCatalog(q, imdbId, tmdbId, type, year)) {
                    dedup.putIfAbsent(c.source() + ":" + c.mediaType() + ":" + c.id(), c);
                }
            } catch (RuntimeException ex) {
                log.warn("[artwork] TMDB search fallback ve nguon cong khai: {}", ex.getMessage());
            }
        }
        if (publicArtwork != null) {
            for (ArtworkCandidate c : publicArtwork.searchCatalog(q, imdbId, type, year)) {
                dedup.putIfAbsent(c.source() + ":" + c.mediaType() + ":" + c.id(), c);
            }
        }
        return new ArrayList<>(dedup.values()).stream().limit(40).toList();
    }

    /** Lay chi tiet Backdrops, Posters va Logos cho 1 ban ghi TMDB hoac Cinemeta/IMDb (dung cho tu dong backfill). */
    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_DETAIL_CACHE,
            key = "'art:gallery:' + #source + ':' + #type + ':' + #id + ':' + #root.target.isConfigured()")
    public ArtworkGalleryResponse artworkGallery(String source, String type, String id) {
        boolean tmdbReady = isConfigured();
        if (tmdbReady && ("tmdb".equalsIgnoreCase(source) || (source == null && !PublicArtworkClient.isImdbId(id)))) {
            try {
                return client.artworkGallery(type, id);
            } catch (RuntimeException ex) {
                log.warn("[artwork] TMDB gallery fallback ve Cinemeta ({}): {}", id, ex.getMessage());
            }
        }
        if (publicArtwork != null) {
            ArtworkGalleryResponse resp = publicArtwork.artworkGallery(type, id);
            return new ArtworkGalleryResponse(
                    resp.source(), tmdbReady, resp.mediaType(), resp.id(), resp.imdbId(),
                    resp.title(), resp.backdrops(), resp.posters(), resp.logos());
        }
        return new ArtworkGalleryResponse("none", tmdbReady, type, id, "", id, List.of(), List.of(), List.of());
    }

    /**
     * Phien ban mo rong cho Modal Kho anh Admin: gop 10+ nguon anh cong khai (Cinemeta, Metahub,
     * Live Metahub, TVMaze, Kitsu, AniList, Shikimori, IMDb, iTunes HD, Wikipedia, Wikimedia Commons)
     * cung TMDB (neu co) va kho phim noi bo (KKPhim/NguonC).
     */
    @Cacheable(sync = true, cacheNames = CacheConfig.MOVIE_DETAIL_CACHE,
            key = "'art:galleryx:' + #source + ':' + #type + ':' + #id + ':' + #queryHint + ':' + #root.target.isConfigured()")
    public ArtworkGalleryResponse artworkGalleryExpanded(String source, String type, String id, String queryHint) {
        boolean tmdbReady = isConfigured();
        ArtworkGalleryResponse base = null;
        if (tmdbReady && ("tmdb".equalsIgnoreCase(source) || (source == null && !PublicArtworkClient.isImdbId(id)))) {
            try {
                base = client.artworkGallery(type, id);
            } catch (RuntimeException ex) {
                log.warn("[artwork] TMDB expanded gallery fallback ({}): {}", id, ex.getMessage());
            }
        }
        if (base == null && publicArtwork != null) {
            base = publicArtwork.artworkGalleryExpanded(source, type, id, queryHint);
        } else if (base != null && publicArtwork != null) {
            String title = (queryHint != null && !queryHint.isBlank()) ? queryHint : base.title();
            ArtworkGalleryResponse extra = publicArtwork.collectExtraByTitle(title, base.imdbId());
            base = new ArtworkGalleryResponse(
                    base.source(), tmdbReady, base.mediaType(), base.id(), base.imdbId(), base.title(),
                    mergeAssets(base.backdrops(), extra.backdrops()),
                    mergeAssets(base.posters(), extra.posters()),
                    mergeAssets(base.logos(), extra.logos())
            );
        }
        if (base == null) {
            base = new ArtworkGalleryResponse("none", tmdbReady, type, id, "", id, List.of(), List.of(), List.of());
        }
        String warehouseQuery = (queryHint != null && !queryHint.isBlank()) ? queryHint : base.title();
        List<ArtworkAsset> warehouseBackdrops = new ArrayList<>();
        List<ArtworkAsset> warehousePosters = new ArrayList<>();
        collectWarehouseAssets(warehouseQuery, warehouseBackdrops, warehousePosters);

        return new ArtworkGalleryResponse(
                base.source(),
                tmdbReady,
                base.mediaType(),
                base.id(),
                base.imdbId(),
                base.title(),
                mergeAssets(base.backdrops(), warehouseBackdrops),
                mergeAssets(base.posters(), warehousePosters),
                base.logos()
        );
    }

    private void collectWarehouseAssets(String query,
                                        List<ArtworkAsset> backdropsOut,
                                        List<ArtworkAsset> postersOut) {
        MovieService movies = movieServiceProvider != null ? movieServiceProvider.getIfAvailable() : null;
        if (movies == null || query == null || query.isBlank() || PublicArtworkClient.isImdbId(query)) return;
        for (String provider : List.of("kkphim", "nguonc")) {
            if (!isProviderEnabled(provider)) {
                continue;
            }
            try {
                PageResponse<MovieSummary> res = movies.search(provider, query.trim(), new MovieQuery(1, 3, null, null, null, null, null));
                if (res == null || res.items() == null) continue;
                for (MovieSummary m : res.items()) {
                    if (m.thumbUrl() != null && m.thumbUrl().startsWith("https://")) {
                        backdropsOut.add(new ArtworkAsset("backdrop", m.thumbUrl(), m.thumbUrl(),
                                null, 1280, 720, 1.78, "vi", provider));
                    }
                    if (m.posterUrl() != null && m.posterUrl().startsWith("https://")) {
                        postersOut.add(new ArtworkAsset("poster", m.posterUrl(), m.posterUrl(),
                                null, 600, 900, 0.67, "vi", provider));
                    }
                }
            } catch (RuntimeException ignored) {
            }
        }
    }

    private boolean isProviderEnabled(String provider) {
        StreamingInfraService infra = streamingInfraProvider != null ? streamingInfraProvider.getIfAvailable() : null;
        if (infra == null) {
            return true;
        }
        for (ServerNodeConfig node : infra.listServerNodes()) {
            if (provider.equalsIgnoreCase(node.code())) {
                return node.enabled();
            }
        }
        return true;
    }

    private static List<ArtworkAsset> mergeAssets(List<ArtworkAsset> primary, List<ArtworkAsset> extra) {
        Map<String, ArtworkAsset> dedup = new LinkedHashMap<>();
        if (primary != null) {
            for (ArtworkAsset a : primary) {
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
}
