package com.rapphim.warehouse.service;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.provider.tmdb.PublicArtworkClient;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkAsset;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkCandidate;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import com.rapphim.warehouse.service.AdminStateService.MovieOverride;
import com.rapphim.warehouse.service.admin.CmsMoviesModels.CmsMovie;
import com.rapphim.warehouse.service.admin.CmsMoviesService;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.web.client.HttpClientErrorException;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Dich vu quan ly danh muc URL logo tua de phim (chi luu URL anh tu TMDB/Metahub,
 * khong tai tep nhi phan ve o dia) luu nguyen tu trong {@code data/movie-logos.json}.
 */
@Service
public class MovieLogoCatalogService {

    private static final Logger log = LoggerFactory.getLogger(MovieLogoCatalogService.class);

    public static final Duration NEGATIVE_CACHE_TTL = Duration.ofDays(7);
    public static final Duration NO_KEY_RETRY_TTL = Duration.ofHours(6);
    public static final long REQUEST_SPACING_MS = 350L;
    public static final long RATE_LIMIT_BACKOFF_MS = 10_000L;
    private static final int MAX_SYNC_QUEUE_SIZE = 500;
    private static final int KEY_LOCK_STRIPES = 256;
    private static final double MIN_CANDIDATE_SIMILARITY = 0.45;

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final MovieService movieService;
    private final TmdbService tmdbService;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final ObjectProvider<CmsMoviesService> cmsMoviesProvider;

    private final Object stateLock = new Object();
    // Dung mang khoa phan manh co dinh thay cho ConcurrentHashMap vo han theo slug
    private final Object[] keyLocks = createKeyLocks();
    private final ConcurrentHashMap<String, Object> queuedSyncKeys = new ConcurrentHashMap<>();
    private final BlockingQueue<SyncTarget> syncQueue = new LinkedBlockingQueue<>(MAX_SYNC_QUEUE_SIZE);
    private final AtomicBoolean syncWorkerScheduled = new AtomicBoolean(false);

    private final ExecutorService backfillExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rapphim-logo-backfill");
        t.setDaemon(true);
        return t;
    });
    private final ExecutorService syncExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rapphim-logo-sync");
        t.setDaemon(true);
        return t;
    });

    private final AtomicBoolean backfillRunning = new AtomicBoolean(false);
    private final AtomicBoolean backfillStopRequested = new AtomicBoolean(false);
    private volatile BackfillStatus backfillStatus = BackfillStatus.idle();
    private volatile Map<String, MovieLogoEntry> snapshot;
    private volatile boolean loadFailed;

    public MovieLogoCatalogService(AdminProperties adminProperties,
                                   ObjectMapper mapper,
                                   MovieService movieService,
                                   TmdbService tmdbService) {
        this(adminProperties, mapper, movieService, tmdbService, null, null);
    }

    @Autowired
    public MovieLogoCatalogService(AdminProperties adminProperties,
                                   ObjectMapper mapper,
                                   MovieService movieService,
                                   TmdbService tmdbService,
                                   ObjectProvider<AdminStateService> adminStateProvider,
                                   ObjectProvider<CmsMoviesService> cmsMoviesProvider) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.movieService = movieService;
        this.tmdbService = tmdbService;
        this.adminStateProvider = adminStateProvider;
        this.cmsMoviesProvider = cmsMoviesProvider;
        this.snapshot = loadOrDefault();
    }

    private static Object[] createKeyLocks() {
        Object[] locks = new Object[KEY_LOCK_STRIPES];
        for (int i = 0; i < locks.length; i++) {
            locks[i] = new Object();
        }
        return locks;
    }

    // ------------------------------------------------------------------ Doc & Quan tri danh muc

    public Map<String, String> publicLogosMap() {
        Map<String, MovieLogoEntry> current = snapshot;
        if (current.isEmpty()) {
            return Map.of();
        }
        Map<String, String> urls = new LinkedHashMap<>();
        for (MovieLogoEntry entry : current.values()) {
            if ("resolved".equals(entry.status()) && hasText(entry.logoUrl())) {
                urls.put(entry.key(), entry.logoUrl().trim());
            }
        }
        return urls.isEmpty() ? Map.of() : Collections.unmodifiableMap(urls);
    }

    public List<MovieLogoEntry> listEntries(String query) {
        String needle = query == null ? "" : query.trim().toLowerCase(Locale.ROOT);
        return snapshot.values().stream()
                .filter(e -> needle.isEmpty()
                        || containsIgnoreCase(e.key(), needle)
                        || containsIgnoreCase(e.slug(), needle)
                        || containsIgnoreCase(e.tmdbId(), needle)
                        || containsIgnoreCase(e.logoUrl(), needle))
                .sorted(Comparator.comparing(MovieLogoEntry::updatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .toList();
    }

    public Optional<MovieLogoEntry> findEntry(String provider, String slug) {
        String cleanSlug = cleanText(slug, 180, "");
        if (cleanSlug.isEmpty()) {
            return Optional.empty();
        }
        return Optional.ofNullable(snapshot.get(buildKey(provider, cleanSlug)));
    }

    public Optional<MovieLogoEntry> findByKey(String key) {
        if (key == null || key.isBlank()) {
            return Optional.empty();
        }
        return Optional.ofNullable(snapshot.get(normalizeKey(key)));
    }

    public MovieLogoEntry setManualEntry(String provider, String slug, String tmdbId,
                                         String mediaType, String logoUrl, String sourceType) {
        String normProvider = normalizeProvider(provider);
        String cleanSlug = cleanText(slug, 180, "");
        if (cleanSlug.isEmpty()) {
            throw new IllegalArgumentException("Thiếu slug phim cần cập nhật logo.");
        }
        String cleanUrl = AdminStatePersistence.sanitizeUrlOrPath(logoUrl, "");
        if (cleanUrl.isEmpty()) {
            throw new IllegalArgumentException("Địa chỉ URL logo không hợp lệ.");
        }
        String key = normProvider + ":" + cleanSlug;
        String normSource = AdminStatePersistence.normalizeChoice(
                sourceType, Set.of("tmdb_auto", "tmdb_selected", "metahub", "manual", "none"), "manual");
        String normType = normalizeOptionalMediaType(mediaType);
        String now = Instant.now().toString();

        MovieLogoEntry existing = snapshot.get(key);
        int attempts = existing != null ? existing.attempts() : 0;
        MovieLogoEntry saved = new MovieLogoEntry(
                key,
                normProvider,
                cleanSlug,
                cleanText(tmdbId, 32, existing != null ? existing.tmdbId() : ""),
                normType.isEmpty() && existing != null ? existing.mediaType() : normType,
                cleanUrl,
                normSource,
                existing != null ? existing.language() : "",
                existing != null ? existing.aspectRatio() : null,
                "resolved",
                attempts,
                now,
                now
        );
        saveEntry(saved, true);
        return saved;
    }

    public boolean deleteEntry(String rawKey) {
        if (rawKey == null || rawKey.isBlank()) {
            return false;
        }
        String key = normalizeKey(rawKey);
        synchronized (stateLock) {
            if (!snapshot.containsKey(key)) {
                return false;
            }
            Map<String, MovieLogoEntry> next = new LinkedHashMap<>(snapshot);
            next.remove(key);
            persistAndSwap(next);
        }
        bumpConfigVersionSafely();
        return true;
    }

    public void reloadFromDisk() {
        synchronized (stateLock) {
            this.snapshot = loadOrDefault();
        }
        bumpConfigVersionSafely();
    }

    // ------------------------------------------------------------------ Phan giai & Chon loc logo

    /**
     * Phan giai theo yeu cau cho endpoint cong khai: tra ngay neu da co hoac dang trong negative cache;
     * chi goi TMDB toi da 1 lan khi da cau hinh khoa API va khong bao gio nem loi ra ngoai.
     */
    public MovieLogoEntry resolvePublicLazy(String provider, String slug) {
        String normProvider = normalizeProvider(provider);
        String cleanSlug = cleanText(slug, 180, "");
        if (cleanSlug.isEmpty()) {
            return new MovieLogoEntry("", normProvider, "", "", "", "", "none", "", null, "missing", 0, "", "");
        }
        String key = normProvider + ":" + cleanSlug;
        MovieLogoEntry cached = snapshot.get(key);
        if (cached != null) {
            if ("resolved".equals(cached.status()) && hasText(cached.logoUrl())) {
                return cached;
            }
            if (isMissingCacheValid(cached)) {
                return cached;
            }
        }
        if (tmdbService == null) {
            return cached != null
                    ? cached
                    : new MovieLogoEntry(key, normProvider, cleanSlug, "", "", "", "none", "", null, "missing", 0, "", "");
        }
        return resolveAndStore(normProvider, cleanSlug, null, null, false);
    }

    public MovieLogoEntry resolveAndStore(String provider, String slug,
                                          String explicitTmdbId, String explicitType,
                                          boolean forceRefresh) {
        return resolveInternal(provider, slug, explicitTmdbId, explicitType, forceRefresh).entry();
    }

    private ResolveOutcome resolveInternal(String provider, String slug,
                                           String explicitTmdbId, String explicitType,
                                           boolean forceRefresh) {
        String normProvider = normalizeProvider(provider);
        String cleanSlug = cleanText(slug, 180, "");
        if (cleanSlug.isEmpty()) {
            throw new IllegalArgumentException("Thiếu slug phim cần lấy logo.");
        }
        String key = normProvider + ":" + cleanSlug;
        Object lock = keyLocks[Math.floorMod(key.hashCode(), KEY_LOCK_STRIPES)];
        synchronized (lock) {
            MovieLogoEntry existing = snapshot.get(key);
            if (!forceRefresh && existing != null) {
                if ("resolved".equals(existing.status()) && hasText(existing.logoUrl())) {
                    return new ResolveOutcome(existing, false);
                }
                if (isMissingCacheValid(existing)) {
                    return new ResolveOutcome(existing, false);
                }
            }

            int nextAttempts = (existing != null ? existing.attempts() : 0) + 1;
            String now = Instant.now().toString();

            MovieDetail movie = findMovieQuietly(normProvider, cleanSlug);
            MovieOverride override = findOverrideQuietly(key);

            String candidateTmdbId = firstNonBlank(
                    explicitTmdbId,
                    override != null ? override.tmdbId() : null,
                    movie != null && movie.tmdb() != null && movie.tmdb().isUsable() ? movie.tmdb().id() : null
            );
            String candidateType = normalizeMediaTypeWithFallback(
                    firstNonBlank(
                            explicitType,
                            override != null ? override.tmdbType() : null,
                            movie != null && movie.tmdb() != null ? movie.tmdb().type() : null,
                            movie != null ? movie.type() : null
                    )
            );
            String imdbId = (movie != null && movie.imdb() != null && PublicArtworkClient.isImdbId(movie.imdb().id()))
                    ? movie.imdb().id().trim()
                    : null;

            boolean tmdbConfigured = tmdbService != null && tmdbService.isConfigured();
            String resolvedId = hasText(candidateTmdbId) ? candidateTmdbId.trim() : null;
            String resolvedType = candidateType;

            try {
                ArtworkGalleryResponse gallery = null;
                ArtworkAsset picked = null;

                if (tmdbConfigured) {
                    if (resolvedId == null || !isUsableId(resolvedId)) {
                        ArtworkCandidate matched = searchBestCandidate(movie, imdbId, explicitTmdbId, resolvedType);
                        if (matched != null && hasText(matched.id())) {
                            resolvedId = matched.id().trim();
                            resolvedType = normalizeMediaTypeWithFallback(matched.mediaType());
                        } else {
                            resolvedId = null;
                        }
                    }
                    if (resolvedId != null) {
                        gallery = tmdbService.artworkGallery("tmdb", resolvedType, resolvedId);
                        picked = pickBestLogo(gallery != null ? gallery.logos() : List.of());
                    }
                }

                // Neu chua cau hinh khoa TMDB hoac TMDB chua co logo, thu du phong qua IMDb ID / Cinemeta (Metahub).
                if (picked == null && hasText(imdbId) && tmdbService != null) {
                    ArtworkGalleryResponse imdbGallery = tmdbService.artworkGallery("cinemeta", resolvedType, imdbId);
                    ArtworkAsset imdbPicked = pickBestLogo(imdbGallery != null ? imdbGallery.logos() : List.of());
                    if (imdbPicked != null) {
                        gallery = imdbGallery;
                        picked = imdbPicked;
                        resolvedId = firstNonBlank(resolvedId, imdbId);
                    }
                }

                if (picked == null && tmdbService != null) {
                    String publicDirectId = (!tmdbConfigured && PublicArtworkClient.isImdbId(explicitTmdbId))
                            ? explicitTmdbId
                            : null;
                    ArtworkCandidate matched = searchBestCandidate(movie, imdbId, publicDirectId, resolvedType);
                    if (matched != null && hasText(matched.id())) {
                        String candId = firstNonBlank(matched.imdbId(), matched.id());
                        String candType = normalizeMediaTypeWithFallback(matched.mediaType());
                        if (hasText(candId) && !candId.equalsIgnoreCase(imdbId)) {
                            ArtworkGalleryResponse candGallery = tmdbService.artworkGallery("cinemeta", candType, candId);
                            ArtworkAsset candPicked = pickBestLogo(candGallery != null ? candGallery.logos() : List.of());
                            if (candPicked != null) {
                                gallery = candGallery;
                                picked = candPicked;
                                resolvedId = firstNonBlank(resolvedId, candId);
                                resolvedType = candType;
                            }
                        }
                    }
                }

                String missingSource = tmdbConfigured ? "tmdb_empty" : "no_tmdb_key";
                if (picked == null) {
                    MovieLogoEntry missing = new MovieLogoEntry(
                            key, normProvider, cleanSlug, nullToEmpty(resolvedId), resolvedType, "", missingSource, "", null,
                            "missing", nextAttempts, now, now
                    );
                    saveEntry(missing, existing != null && "resolved".equals(existing.status()));
                    return new ResolveOutcome(missing, false);
                }

                String effectiveUrl = firstNonBlank(picked.previewUrl(), picked.fullUrl());
                if (!hasText(effectiveUrl)) {
                    MovieLogoEntry missing = new MovieLogoEntry(
                            key, normProvider, cleanSlug, nullToEmpty(resolvedId), resolvedType, "", missingSource, "", null,
                            "missing", nextAttempts, now, now
                    );
                    saveEntry(missing, existing != null && "resolved".equals(existing.status()));
                    return new ResolveOutcome(missing, false);
                }

                String sourceType = ("cinemeta".equalsIgnoreCase(gallery.source())
                        || "cinemeta".equalsIgnoreCase(picked.source())) ? "metahub" : "tmdb_auto";
                String lang = picked.language() == null ? "" : picked.language().trim().toLowerCase(Locale.ROOT);
                MovieLogoEntry resolved = new MovieLogoEntry(
                        key,
                        normProvider,
                        cleanSlug,
                        resolvedId,
                        resolvedType,
                        effectiveUrl.trim(),
                        sourceType,
                        "null".equals(lang) ? "" : lang,
                        picked.aspectRatio(),
                        "resolved",
                        nextAttempts,
                        now,
                        now
                );
                boolean changed = existing == null || !Objects.equals(existing.logoUrl(), resolved.logoUrl())
                        || !"resolved".equals(existing.status());
                saveEntry(resolved, changed);
                return new ResolveOutcome(resolved, false);
            } catch (RuntimeException ex) {
                boolean rateLimited = isRateLimitError(ex);
                log.warn("[movie-logos] Loi phan giai {}: {}", key, ex.getMessage());
                String prevUrl = (existing != null && "resolved".equals(existing.status())) ? existing.logoUrl() : "";
                String prevSource = (existing != null && "resolved".equals(existing.status())) ? existing.sourceType() : "none";
                MovieLogoEntry errorEntry = new MovieLogoEntry(
                        key,
                        normProvider,
                        cleanSlug,
                        resolvedId != null ? resolvedId : "",
                        resolvedType,
                        prevUrl,
                        prevSource,
                        existing != null ? existing.language() : "",
                        existing != null ? existing.aspectRatio() : null,
                        "error",
                        nextAttempts,
                        now,
                        now
                );
                saveEntry(errorEntry, false);
                return new ResolveOutcome(errorEntry, rateLimited);
            }
        }
    }

    /**
     * Chon logo tot nhat: uu tien PNG/SVG (hoac URL anh rong >= 160 / chua ro chieu rong),
     * tranh icon gan hinh vuong (aspectRatio < 1.35) khi co logo ngang, xep hang theo ngon ngu
     * (vi +100 > en +70 > null +45 > khac +10), ty le 1.8..4.8 (+25) va do rong co tran.
     */
    public static ArtworkAsset pickBestLogo(List<ArtworkAsset> logos) {
        if (logos == null || logos.isEmpty()) {
            return null;
        }
        List<ArtworkAsset> candidates = logos.stream()
                .filter(Objects::nonNull)
                .filter(MovieLogoCatalogService::hasUsableAssetUrl)
                .filter(a -> a.width() == null || a.width() >= 160)
                .filter(MovieLogoCatalogService::isSupportedLogoFormat)
                .toList();
        if (candidates.isEmpty()) {
            return null;
        }

        boolean hasWideLogo = candidates.stream()
                .anyMatch(a -> a.aspectRatio() != null && a.aspectRatio() >= 1.35);

        List<ArtworkAsset> pool = hasWideLogo
                ? candidates.stream()
                        .filter(a -> a.aspectRatio() == null || a.aspectRatio() >= 1.35)
                        .toList()
                : candidates;
        if (pool.isEmpty()) {
            pool = candidates;
        }

        return pool.stream()
                .max(Comparator.comparingDouble(MovieLogoCatalogService::scoreLogoAsset))
                .orElse(null);
    }

    private static double scoreLogoAsset(ArtworkAsset asset) {
        double score = 0.0;
        String lang = asset.language() == null ? "" : asset.language().trim().toLowerCase(Locale.ROOT);
        if ("vi".equals(lang)) {
            score += 100.0;
        } else if ("en".equals(lang)) {
            score += 70.0;
        } else if (lang.isEmpty() || "null".equals(lang)) {
            score += 45.0;
        } else {
            score += 10.0;
        }

        Double ratio = asset.aspectRatio();
        if (ratio != null) {
            if (ratio >= 1.8 && ratio <= 4.8) {
                score += 25.0;
            } else if (ratio < 1.35) {
                score -= 15.0;
            }
        }

        if (asset.width() != null && asset.width() > 0) {
            score += Math.min(asset.width(), 1000) / 100.0;
        }
        return score;
    }

    private static boolean hasUsableAssetUrl(ArtworkAsset asset) {
        return hasText(asset.previewUrl()) || hasText(asset.fullUrl());
    }

    private static boolean isSupportedLogoFormat(ArtworkAsset asset) {
        String candidate = firstNonBlank(asset.filePath(), asset.fullUrl(), asset.previewUrl());
        if (!hasText(candidate)) {
            return false;
        }
        String path = stripQueryAndFragment(candidate).toLowerCase(Locale.ROOT);
        if (path.endsWith(".png") || path.endsWith(".svg")) {
            return true;
        }
        int lastSlash = path.lastIndexOf('/');
        String lastSegment = lastSlash >= 0 ? path.substring(lastSlash + 1) : path;
        if (!lastSegment.contains(".") && ("cinemeta".equalsIgnoreCase(asset.source()) || path.contains("/logo/"))) {
            return true;
        }
        return !(path.endsWith(".jpg") || path.endsWith(".jpeg") || path.endsWith(".gif"));
    }

    // ------------------------------------------------------------------ Backfill & Dong bo nen

    public BackfillStatus startBackfill(String provider, int maxPages) {
        String targetProvider = normalizeProvider(provider);
        int safePages = Math.max(1, Math.min(20, maxPages));
        if (!backfillRunning.compareAndSet(false, true)) {
            return backfillStatus;
        }
        backfillStopRequested.set(false);
        String startedAt = Instant.now().toString();
        backfillStatus = new BackfillStatus(
                true, targetProvider, safePages, 0, 0, 0, 0, 0, 0, "", "Đang thu thập danh sách phim...", startedAt, null);

        backfillExecutor.submit(() -> runBackfillTask(targetProvider, safePages, startedAt));
        return backfillStatus;
    }

    public BackfillStatus stopBackfill() {
        backfillStopRequested.set(true);
        return backfillStatus;
    }

    public BackfillStatus backfillStatus() {
        return backfillStatus;
    }

    public void syncNewMoviesAsync(List<MovieSummary> items) {
        if (items == null || items.isEmpty() || tmdbService == null) {
            return;
        }
        boolean addedAny = false;
        for (MovieSummary item : items) {
            if (item == null || !hasText(item.slug())) {
                continue;
            }
            String provider = normalizeProvider(item.provider());
            String slug = item.slug().trim();
            String key = provider + ":" + slug;
            if (shouldSkipBackgroundCrawl(key)) {
                continue;
            }
            if (queuedSyncKeys.putIfAbsent(key, Boolean.TRUE) == null) {
                if (syncQueue.offer(new SyncTarget(provider, slug))) {
                    addedAny = true;
                } else {
                    queuedSyncKeys.remove(key);
                }
            }
        }
        if (addedAny && syncWorkerScheduled.compareAndSet(false, true)) {
            syncExecutor.submit(this::drainSyncQueue);
        }
    }

    private void runBackfillTask(String targetProvider, int safePages, String startedAt) {
        int processed = 0;
        int resolved = 0;
        int missing = 0;
        int skipped = 0;
        int errors = 0;
        String lastSlug = "";
        String lastMessage = "Hoàn tất.";
        try {
            Map<String, SyncTarget> targets = collectBackfillTargets(targetProvider, safePages);
            int total = targets.size();
            backfillStatus = new BackfillStatus(
                    true, targetProvider, safePages, total, 0, 0, 0, 0, 0, "",
                    "Đã gom " + total + " phim cần kiểm tra logo.", startedAt, null);

            for (Map.Entry<String, SyncTarget> entry : targets.entrySet()) {
                if (backfillStopRequested.get() || Thread.currentThread().isInterrupted()) {
                    lastMessage = "Đã dừng theo yêu cầu quản trị viên.";
                    break;
                }
                String key = entry.getKey();
                SyncTarget target = entry.getValue();
                lastSlug = target.slug();

                if (shouldSkipBackgroundCrawl(key)) {
                    skipped++;
                    processed++;
                    backfillStatus = new BackfillStatus(
                            true, targetProvider, safePages, total, processed, resolved, missing, skipped, errors,
                            lastSlug, "Bỏ qua " + key + " (đã có cache).", startedAt, null);
                    continue;
                }

                ResolveOutcome outcome = resolveInternal(target.provider(), target.slug(), null, null, false);
                processed++;
                String st = outcome.entry().status();
                if ("resolved".equals(st)) {
                    resolved++;
                    lastMessage = "Đã gắn URL logo cho " + key;
                } else if ("missing".equals(st)) {
                    missing++;
                    lastMessage = "Không có logo cho " + key;
                } else {
                    errors++;
                    lastMessage = "Lỗi khi tra cứu " + key;
                }

                backfillStatus = new BackfillStatus(
                        true, targetProvider, safePages, total, processed, resolved, missing, skipped, errors,
                        lastSlug, lastMessage, startedAt, null);

                long waitMs = outcome.rateLimited() ? RATE_LIMIT_BACKOFF_MS : REQUEST_SPACING_MS;
                if (outcome.rateLimited()) {
                    log.warn("[movie-logos] Gap gioi han 429 khi backfill {}, tam nghi {}ms", key, waitMs);
                }
                if (!sleepSafely(waitMs)) {
                    lastMessage = "Đã dừng do gián đoạn luồng.";
                    break;
                }
            }
        } catch (RuntimeException ex) {
            errors++;
            lastMessage = "Backfill dừng vì lỗi: " + ex.getMessage();
            log.warn("[movie-logos] Backfill gap loi: {}", ex.getMessage());
        } finally {
            backfillRunning.set(false);
            backfillStopRequested.set(false);
            int totalQueued = Math.max(backfillStatus.totalQueued(), processed);
            backfillStatus = new BackfillStatus(
                    false, targetProvider, safePages, totalQueued, processed, resolved, missing, skipped, errors,
                    lastSlug, lastMessage, startedAt, Instant.now().toString());
        }
    }

    private Map<String, SyncTarget> collectBackfillTargets(String targetProvider, int safePages) {
        Map<String, SyncTarget> targets = new LinkedHashMap<>();
        for (int page = 1; page <= safePages; page++) {
            if (backfillStopRequested.get()) {
                break;
            }
            try {
                PageResponse<MovieSummary> res = movieService.latest(targetProvider, MovieQuery.of(page, 24));
                if (res == null || res.items() == null || res.items().isEmpty()) {
                    break;
                }
                for (MovieSummary item : res.items()) {
                    if (item == null || !hasText(item.slug())) {
                        continue;
                    }
                    String p = normalizeProvider(hasText(item.provider()) ? item.provider() : targetProvider);
                    String s = item.slug().trim();
                    targets.putIfAbsent(p + ":" + s, new SyncTarget(p, s));
                }
            } catch (RuntimeException ex) {
                log.warn("[movie-logos] Bo qua trang {} nguon {}: {}", page, targetProvider, ex.getMessage());
            }
        }

        CmsMoviesService cms = cmsMoviesProvider != null ? cmsMoviesProvider.getIfAvailable() : null;
        if (cms != null) {
            for (CmsMovie m : cms.allRawMovies()) {
                if (m != null && !m.hidden() && hasText(m.slug())) {
                    String s = m.slug().trim();
                    targets.putIfAbsent(CmsMoviesService.PROVIDER_CODE + ":" + s,
                            new SyncTarget(CmsMoviesService.PROVIDER_CODE, s));
                }
            }
        }

        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (adminState != null) {
            for (MovieOverride ov : adminState.movieOverrides()) {
                if (ov != null && !ov.hidden() && hasText(ov.slug())) {
                    String p = normalizeProvider(ov.provider());
                    String s = ov.slug().trim();
                    targets.putIfAbsent(p + ":" + s, new SyncTarget(p, s));
                }
            }
        }
        return targets;
    }

    private void drainSyncQueue() {
        try {
            while (!Thread.currentThread().isInterrupted()) {
                SyncTarget next = syncQueue.poll();
                if (next == null) {
                    break;
                }
                String key = next.provider() + ":" + next.slug();
                try {
                    if (shouldSkipBackgroundCrawl(key)) {
                        continue;
                    }
                    ResolveOutcome outcome = resolveInternal(next.provider(), next.slug(), null, null, false);
                    long waitMs = outcome.rateLimited() ? RATE_LIMIT_BACKOFF_MS : REQUEST_SPACING_MS;
                    if (!sleepSafely(waitMs)) {
                        break;
                    }
                } catch (RuntimeException ex) {
                    log.debug("[movie-logos] Sync nen loi cho {}: {}", key, ex.getMessage());
                } finally {
                    queuedSyncKeys.remove(key);
                }
            }
        } finally {
            syncWorkerScheduled.set(false);
            if (!syncQueue.isEmpty() && syncWorkerScheduled.compareAndSet(false, true)) {
                syncExecutor.submit(this::drainSyncQueue);
            }
        }
    }

    @PreDestroy
    void shutdownExecutors() {
        backfillStopRequested.set(true);
        backfillExecutor.shutdownNow();
        syncExecutor.shutdownNow();
    }

    // ------------------------------------------------------------------ Helpers noi bo & Luu tru nguyen tu

    private ArtworkCandidate searchBestCandidate(MovieDetail movie, String imdbId,
                                                 String explicitTmdbId, String expectedMediaType) {
        if (tmdbService == null) {
            return null;
        }
        String originName = movie != null ? trimToNull(movie.originName()) : null;
        String name = movie != null ? trimToNull(movie.name()) : null;
        Integer year = movie != null ? movie.year() : null;
        String searchType = hasText(expectedMediaType) ? expectedMediaType : "all";

        if (hasText(imdbId) || hasText(explicitTmdbId)) {
            List<ArtworkCandidate> direct = tmdbService.searchArtworks(
                    firstNonBlank(originName, name, ""), imdbId, explicitTmdbId, searchType, year);
            ArtworkCandidate best = pickBestCandidate(direct, name, originName, year, expectedMediaType, true);
            if (best != null) {
                return best;
            }
        }

        if (originName != null) {
            List<ArtworkCandidate> byOrigin = tmdbService.searchArtworks(originName, null, null, searchType, year);
            ArtworkCandidate best = pickBestCandidate(byOrigin, name, originName, year, expectedMediaType, false);
            if (best != null) {
                return best;
            }
        }

        if (name != null && !name.equalsIgnoreCase(originName)) {
            List<ArtworkCandidate> byName = tmdbService.searchArtworks(name, null, null, searchType, year);
            return pickBestCandidate(byName, name, originName, year, expectedMediaType, false);
        }
        return null;
    }

    static ArtworkCandidate pickBestCandidate(List<ArtworkCandidate> candidates,
                                                String name, String originName,
                                                Integer movieYear, String expectedMediaType,
                                                boolean trustDirectId) {
        if (candidates == null || candidates.isEmpty()) {
            return null;
        }
        ArtworkCandidate best = null;
        double bestScore = -1.0;

        for (ArtworkCandidate cand : candidates) {
            if (cand == null || !hasText(cand.id())) {
                continue;
            }
            if (!isYearCompatible(movieYear, cand.year())) {
                continue;
            }
            double sim = maxTitleSimilarity(name, originName, cand.title(), cand.originalTitle());
            if (!trustDirectId && sim < MIN_CANDIDATE_SIMILARITY) {
                continue;
            }
            double score = sim;
            if (hasText(expectedMediaType) && expectedMediaType.equalsIgnoreCase(cand.mediaType())) {
                score += 0.10;
            }
            if (movieYear != null && parseYear(cand.year()) != null && movieYear.equals(parseYear(cand.year()))) {
                score += 0.05;
            }
            if (score > bestScore) {
                bestScore = score;
                best = cand;
            }
        }
        return best;
    }

    private static boolean isYearCompatible(Integer movieYear, String candYearRaw) {
        if (movieYear == null || movieYear < 1800) {
            return true;
        }
        Integer candYear = parseYear(candYearRaw);
        return candYear == null || Math.abs(candYear - movieYear) <= 1;
    }

    private static Integer parseYear(String raw) {
        if (!hasText(raw)) {
            return null;
        }
        String digits = raw.trim();
        if (digits.length() >= 4) {
            digits = digits.substring(0, 4);
        }
        try {
            int y = Integer.parseInt(digits);
            return (y >= 1800 && y <= 2100) ? y : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static double maxTitleSimilarity(String name, String originName, String candTitle, String candOrig) {
        String[] lefts = {name, originName};
        String[] rights = {candTitle, candOrig};
        double best = 0.0;
        for (String l : lefts) {
            for (String r : rights) {
                double sim = titleSimilarity(l, r);
                if (sim > best) {
                    best = sim;
                }
            }
        }
        return best;
    }

    static double titleSimilarity(String aRaw, String bRaw) {
        String a = normalizeTitle(aRaw);
        String b = normalizeTitle(bRaw);
        if (a.isEmpty() || b.isEmpty()) {
            return 0.0;
        }
        if (a.equals(b)) {
            return 1.0;
        }
        if (a.contains(b) || b.contains(a)) {
            int min = Math.min(a.length(), b.length());
            int max = Math.max(a.length(), b.length());
            return 0.65 + 0.30 * ((double) min / max);
        }
        double tokenScore = jaccardTokens(a, b);
        double diceScore = diceBigrams(a, b);
        return Math.max(tokenScore, diceScore);
    }

    private static String normalizeTitle(String raw) {
        if (raw == null) {
            return "";
        }
        String decomposed = Normalizer.normalize(raw, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        return decomposed.replaceAll("[^a-z0-9\\s]", " ").replaceAll("\\s+", " ").trim();
    }

    private static double jaccardTokens(String a, String b) {
        Set<String> sa = new HashSet<>(List.of(a.split(" ")));
        Set<String> sb = new HashSet<>(List.of(b.split(" ")));
        sa.remove("");
        sb.remove("");
        if (sa.isEmpty() || sb.isEmpty()) {
            return 0.0;
        }
        int intersect = 0;
        for (String t : sa) {
            if (sb.contains(t)) {
                intersect++;
            }
        }
        int union = sa.size() + sb.size() - intersect;
        return union == 0 ? 0.0 : (double) intersect / union;
    }

    private static double diceBigrams(String a, String b) {
        String ca = a.replace(" ", "");
        String cb = b.replace(" ", "");
        if (ca.length() < 2 || cb.length() < 2) {
            return ca.equals(cb) ? 1.0 : 0.0;
        }
        Set<String> ba = new HashSet<>();
        for (int i = 0; i < ca.length() - 1; i++) {
            ba.add(ca.substring(i, i + 2));
        }
        Set<String> bb = new HashSet<>();
        for (int i = 0; i < cb.length() - 1; i++) {
            bb.add(cb.substring(i, i + 2));
        }
        int overlap = 0;
        for (String g : ba) {
            if (bb.contains(g)) {
                overlap++;
            }
        }
        return (2.0 * overlap) / (ba.size() + bb.size());
    }

    private MovieDetail findMovieQuietly(String provider, String slug) {
        if (movieService == null) {
            return null;
        }
        try {
            return movieService.findBySlug(provider, slug);
        } catch (RuntimeException ex) {
            return null;
        }
    }

    private MovieOverride findOverrideQuietly(String key) {
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        return adminState != null ? adminState.movieOverridesMap().get(key) : null;
    }

    private boolean shouldSkipBackgroundCrawl(String key) {
        MovieLogoEntry existing = snapshot.get(key);
        if (existing == null) {
            return false;
        }
        if ("resolved".equals(existing.status()) && hasText(existing.logoUrl())) {
            return true;
        }
        return isMissingCacheValid(existing);
    }

    private boolean isMissingCacheValid(MovieLogoEntry entry) {
        if (entry == null || !"missing".equals(entry.status())) {
            return false;
        }
        boolean tmdbReady = tmdbService != null && tmdbService.isConfigured();
        if ("tmdb_empty".equals(entry.sourceType())) {
            return isWithinTtl(entry.lastCrawledAt(), NEGATIVE_CACHE_TTL);
        }
        if ("no_tmdb_key".equals(entry.sourceType()) && !tmdbReady) {
            return isWithinTtl(entry.lastCrawledAt(), NO_KEY_RETRY_TTL);
        }
        return false;
    }

    private static boolean isWithinTtl(String lastCrawledAt, Duration ttl) {
        if (!hasText(lastCrawledAt)) {
            return false;
        }
        try {
            Instant crawled = Instant.parse(lastCrawledAt.trim());
            return Instant.now().isBefore(crawled.plus(ttl));
        } catch (RuntimeException ex) {
            return false;
        }
    }

    private static boolean isRateLimitError(Throwable ex) {
        for (Throwable cur = ex; cur != null; cur = cur.getCause()) {
            if (cur instanceof HttpClientErrorException httpEx && httpEx.getStatusCode().value() == 429) {
                return true;
            }
            String msg = cur.getMessage();
            if (msg != null && (msg.contains("429") || msg.toLowerCase(Locale.ROOT).contains("quá nhiều"))) {
                return true;
            }
        }
        return false;
    }

    private static boolean sleepSafely(long millis) {
        if (millis <= 0) {
            return true;
        }
        try {
            Thread.sleep(millis);
            return true;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return false;
        }
    }

    private void saveEntry(MovieLogoEntry entry, boolean bumpVersion) {
        synchronized (stateLock) {
            Map<String, MovieLogoEntry> next = new LinkedHashMap<>(snapshot);
            next.put(entry.key(), entry);
            persistAndSwap(next);
        }
        if (bumpVersion) {
            bumpConfigVersionSafely();
        }
    }

    private void bumpConfigVersionSafely() {
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (adminState != null) {
            adminState.bumpConfigVersion();
        }
    }

    private Path stateFile() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return (parent != null ? parent : Path.of("data").toAbsolutePath()).resolve("movie-logos.json");
    }

    private Map<String, MovieLogoEntry> loadOrDefault() {
        Path path = stateFile();
        if (!Files.exists(path)) {
            this.loadFailed = false;
            return Map.of();
        }
        try {
            PersistedMovieLogos loaded = mapper.readValue(path.toFile(), PersistedMovieLogos.class);
            this.loadFailed = false;
            if (loaded == null || loaded.entries() == null || loaded.entries().isEmpty()) {
                return Map.of();
            }
            Map<String, MovieLogoEntry> map = new LinkedHashMap<>();
            for (MovieLogoEntry e : loaded.entries()) {
                if (e == null || !hasText(e.slug())) {
                    continue;
                }
                String provider = normalizeProvider(e.provider());
                String slug = e.slug().trim();
                String key = hasText(e.key()) ? normalizeKey(e.key()) : (provider + ":" + slug);
                MovieLogoEntry normalized = new MovieLogoEntry(
                        key, provider, slug,
                        nullToEmpty(e.tmdbId()),
                        normalizeOptionalMediaType(e.mediaType()),
                        nullToEmpty(e.logoUrl()),
                        nullToEmpty(e.sourceType()).isEmpty() ? "none" : e.sourceType(),
                        nullToEmpty(e.language()),
                        e.aspectRatio(),
                        nullToEmpty(e.status()).isEmpty() ? "missing" : e.status(),
                        Math.max(0, e.attempts()),
                        nullToEmpty(e.lastCrawledAt()),
                        nullToEmpty(e.updatedAt())
                );
                map.put(key, normalized);
            }
            return Collections.unmodifiableMap(map);
        } catch (RuntimeException ex) {
            this.loadFailed = true;
            log.warn("[movie-logos] Tep {} hong ({}) — tam khoa ghi de tu dong.", path, ex.getMessage());
            return Map.of();
        }
    }

    private void persistAndSwap(Map<String, MovieLogoEntry> next) {
        if (loadFailed) {
            throw new IllegalStateException(
                    "Tệp movie-logos.json bị hỏng lúc khởi động — tạm khóa ghi đè để tránh mất dữ liệu.");
        }
        try {
            writeToDisk(new PersistedMovieLogos(List.copyOf(next.values())));
            this.snapshot = Collections.unmodifiableMap(next);
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được danh mục logo phim xuống ổ đĩa.", ex);
        }
    }

    private void writeToDisk(PersistedMovieLogos target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = Files.createTempFile(dir, "movie-logos", ".tmp");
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

    // ------------------------------------------------------------------ String & Type helpers

    public static String buildKey(String provider, String slug) {
        return normalizeProvider(provider) + ":" + cleanText(slug, 180, "");
    }

    private static String normalizeKey(String key) {
        String trimmed = key.trim();
        int idx = trimmed.indexOf(':');
        if (idx <= 0) {
            return "kkphim:" + trimmed;
        }
        return normalizeProvider(trimmed.substring(0, idx)) + ":" + trimmed.substring(idx + 1).trim();
    }

    private static String normalizeProvider(String provider) {
        return (provider == null || provider.isBlank()) ? "kkphim" : provider.trim().toLowerCase(Locale.ROOT);
    }

    private static String normalizeMediaTypeWithFallback(String raw) {
        if (raw == null || raw.isBlank()) {
            return "movie";
        }
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "tv", "series", "hoathinh", "tvshows" -> "tv";
            default -> "movie";
        };
    }

    private static String normalizeOptionalMediaType(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        return normalizeMediaTypeWithFallback(raw);
    }

    private boolean isUsableId(String id) {
        if (!hasText(id)) {
            return false;
        }
        String trimmed = id.trim();
        if (PublicArtworkClient.isImdbId(trimmed)) {
            return tmdbService != null && !tmdbService.isConfigured();
        }
        return trimmed.matches("^\\d{1,12}$") && tmdbService != null && tmdbService.isConfigured();
    }

    private static String stripQueryAndFragment(String url) {
        int q = url.indexOf('?');
        int h = url.indexOf('#');
        int cut = -1;
        if (q >= 0 && h >= 0) {
            cut = Math.min(q, h);
        } else if (q >= 0) {
            cut = q;
        } else if (h >= 0) {
            cut = h;
        }
        return cut >= 0 ? url.substring(0, cut) : url;
    }

    private static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return fallback;
        }
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    private static String firstNonBlank(String... values) {
        for (String v : values) {
            if (hasText(v)) {
                return v;
            }
        }
        return null;
    }

    private static String trimToNull(String value) {
        return hasText(value) ? value.trim() : null;
    }

    private static String nullToEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static boolean containsIgnoreCase(String text, String needle) {
        return text != null && text.toLowerCase(Locale.ROOT).contains(needle);
    }

    // ------------------------------------------------------------------ Records

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record MovieLogoEntry(
            String key,
            String provider,
            String slug,
            String tmdbId,
            String mediaType,
            String logoUrl,
            String sourceType,
            String language,
            Double aspectRatio,
            String status,
            int attempts,
            String lastCrawledAt,
            String updatedAt
    ) {
        @JsonCreator
        public static MovieLogoEntry fromJson(
                @JsonProperty("key") String key,
                @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug,
                @JsonProperty("tmdbId") String tmdbId,
                @JsonProperty("mediaType") String mediaType,
                @JsonProperty("logoUrl") String logoUrl,
                @JsonProperty("sourceType") String sourceType,
                @JsonProperty("language") String language,
                @JsonProperty("aspectRatio") Double aspectRatio,
                @JsonProperty("status") String status,
                @JsonProperty("attempts") Integer attempts,
                @JsonProperty("lastCrawledAt") String lastCrawledAt,
                @JsonProperty("updatedAt") String updatedAt
        ) {
            return new MovieLogoEntry(
                    key, provider, slug, tmdbId, mediaType, logoUrl, sourceType, language,
                    aspectRatio, status, attempts == null ? 0 : attempts, lastCrawledAt, updatedAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedMovieLogos(List<MovieLogoEntry> entries) {
        @JsonCreator
        public static PersistedMovieLogos fromJson(@JsonProperty("entries") List<MovieLogoEntry> entries) {
            return new PersistedMovieLogos(entries == null ? List.of() : entries);
        }
    }

    public record BackfillStatus(
            boolean running,
            String provider,
            int maxPages,
            int totalQueued,
            int processed,
            int resolved,
            int missing,
            int skipped,
            int errors,
            String lastSlug,
            String lastMessage,
            String startedAt,
            String finishedAt
    ) {
        public static BackfillStatus idle() {
            return new BackfillStatus(false, "kkphim", 0, 0, 0, 0, 0, 0, 0, "", "Chưa chạy backfill.", null, null);
        }
    }

    private record SyncTarget(String provider, String slug) {}

    private record ResolveOutcome(MovieLogoEntry entry, boolean rateLimited) {}
}
