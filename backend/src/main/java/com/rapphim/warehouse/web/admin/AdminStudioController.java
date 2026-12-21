package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkCandidate;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.MovieLogoCatalogService;
import com.rapphim.warehouse.service.MovieLogoCatalogService.BackfillStatus;
import com.rapphim.warehouse.service.MovieLogoCatalogService.MovieLogoEntry;
import com.rapphim.warehouse.service.TmdbService;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminMediaService;
import com.rapphim.warehouse.service.admin.AdminMediaService.MediaAsset;
import com.rapphim.warehouse.service.admin.AdminStudioModels.AnimeStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.FeaturedTop10Config;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ShortDramaStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioBundle;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioDraftInput;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioPublishInput;
import com.rapphim.warehouse.service.admin.AdminStudioService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;

/**
 * REST API quan tri v2 cho Trang Studio (nhap, xuat ban, khoi phuc phien ban)
 * va Thu vien Media tinh (tai len anh/video, cat clip Hero qua ffmpeg, xoa tep).
 */
@RestController
@RequestMapping("/api/v1/admin/v2")
@Tag(name = "Studio & Media v2", description = "Cau hinh giao dien trang chu Studio va thu vien media")
public class AdminStudioController {

    private final AdminAuthService adminAuth;
    private final AdminStudioService studioService;
    private final AdminMediaService mediaService;
    private final AuditService audit;
    private final ObjectProvider<TmdbService> tmdbProvider;
    private final ObjectProvider<TmdbProperties> tmdbPropsProvider;
    private final ObjectProvider<MovieLogoCatalogService> logoCatalogProvider;
    private final ObjectProvider<AdminStateService> adminStateProvider;

    public AdminStudioController(AdminAuthService adminAuth,
                                 AdminStudioService studioService,
                                 AdminMediaService mediaService,
                                 AuditService audit) {
        this(adminAuth, studioService, mediaService, audit, null, null, null, null);
    }

    public AdminStudioController(AdminAuthService adminAuth,
                                 AdminStudioService studioService,
                                 AdminMediaService mediaService,
                                 AuditService audit,
                                 ObjectProvider<TmdbService> tmdbProvider,
                                 ObjectProvider<TmdbProperties> tmdbPropsProvider) {
        this(adminAuth, studioService, mediaService, audit, tmdbProvider, tmdbPropsProvider, null, null);
    }

    @Autowired
    public AdminStudioController(AdminAuthService adminAuth,
                                 AdminStudioService studioService,
                                 AdminMediaService mediaService,
                                 AuditService audit,
                                 ObjectProvider<TmdbService> tmdbProvider,
                                 ObjectProvider<TmdbProperties> tmdbPropsProvider,
                                 ObjectProvider<MovieLogoCatalogService> logoCatalogProvider,
                                 ObjectProvider<AdminStateService> adminStateProvider) {
        this.adminAuth = adminAuth;
        this.studioService = studioService;
        this.mediaService = mediaService;
        this.audit = audit;
        this.tmdbProvider = tmdbProvider;
        this.tmdbPropsProvider = tmdbPropsProvider;
        this.logoCatalogProvider = logoCatalogProvider;
        this.adminStateProvider = adminStateProvider;
    }

    @ExceptionHandler(ForbiddenRoleException.class)
    public ResponseEntity<ApiError> handleForbiddenRole(ForbiddenRoleException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "FORBIDDEN", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(AdminRateLimitException.class)
    public ResponseEntity<ApiError> handleAdminRateLimit(AdminRateLimitException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, "TOO_MANY_ATTEMPTS", ex.getMessage(), request.getRequestURI()));
    }

    // ------------------------------------------------------------------ Studio Draft / Publish / Rollback

    @GetMapping("/studio")
    @Operation(summary = "Lay ban nhap, ban dang xuat ban va lich su phien ban Studio")
    public ResponseEntity<ApiResponse<StudioBundle>> getStudio(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "studio", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(studioService.getWorkspaceBundle()));
    }

    @PostMapping("/studio/draft")
    @Operation(summary = "Luu ban nhap Studio (khong anh huong trang cong khai)")
    public ResponseEntity<ApiResponse<StudioBundle>> saveDraft(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) StudioDraftInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        StudioBundle saved = studioService.saveDraft(body != null ? body.resolvedConfig() : null);
        audit.record(request, "studio.draft.save", actor.actor(), true,
                "slides=" + saved.draft().hero().slides().size()
                        + ", sections=" + saved.draft().sections().size());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PostMapping("/studio/publish")
    @Operation(summary = "Xuat ban ban nhap Studio len trang nguoi xem va tao snapshot khoi phuc")
    public ResponseEntity<ApiResponse<StudioBundle>> publish(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) StudioPublishInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        String note = body != null ? body.note() : null;
        StudioBundle published = studioService.publishDraft(note, actor.actor());
        audit.record(request, "studio.publish", "v" + published.publishedVersion(), true,
                actor.actor() + (note != null && !note.isBlank() ? ": " + note : ""));
        return ResponseEntity.ok(ApiResponse.ok(published));
    }

    @PostMapping("/studio/rollback/{versionId}")
    @Operation(summary = "Khoi phuc mot phien ban Studio da xuat ban truoc do")
    public ResponseEntity<ApiResponse<StudioBundle>> rollback(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String versionId,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        StudioBundle restored = studioService.rollback(versionId, actor.actor());
        audit.record(request, "studio.rollback", versionId, true,
                actor.actor() + " -> v" + restored.publishedVersion());
        return ResponseEntity.ok(ApiResponse.ok(restored));
    }

    @PutMapping("/studio/top10")
    @Operation(summary = "Cap nhat va xuat ban ngay muc Top 10 Bo Phim Hay Nhat")
    public ResponseEntity<ApiResponse<StudioBundle>> saveAndPublishTop10(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) FeaturedTop10Config body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        StudioBundle saved = studioService.saveTop10AndPublish(body, actor.actor());
        int count = saved.published().top10() != null ? saved.published().top10().items().size() : 0;
        audit.record(request, "studio.top10.publish", actor.actor(), true, "items=" + count);
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PutMapping("/studio/anime")
    @Operation(summary = "Cap nhat va xuat ban ngay cau hinh trang Anime Studio")
    public ResponseEntity<ApiResponse<StudioBundle>> saveAndPublishAnimeStudio(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) AnimeStudioConfig body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        StudioBundle saved = studioService.saveAnimeStudioAndPublish(body, actor.actor());
        int slides = saved.published().animeStudio() != null ? saved.published().animeStudio().heroSlides().size() : 0;
        audit.record(request, "studio.anime.publish", actor.actor(), true, "slides=" + slides);
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PutMapping("/studio/short-drama")
    @Operation(summary = "Cap nhat va xuat ban ngay cau hinh trang Phim Ngan Studio")
    public ResponseEntity<ApiResponse<StudioBundle>> saveAndPublishShortDramaStudio(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ShortDramaStudioConfig body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        StudioBundle saved = studioService.saveShortDramaStudioAndPublish(body, actor.actor());
        int slides = saved.published().shortDramaStudio() != null ? saved.published().shortDramaStudio().heroSlides().size() : 0;
        audit.record(request, "studio.short_drama.publish", actor.actor(), true, "slides=" + slides);
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PutMapping("/studio/adult-hero")
    @Operation(summary = "Cap nhat va xuat ban ngay HeroBanner Phim 18+ (/phim18)")
    public ResponseEntity<ApiResponse<StudioBundle>> saveAndPublishAdultHero(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) HeroStudioConfig body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        StudioBundle saved = studioService.saveAdultHeroAndPublish(body, actor.actor());
        int slides = saved.published().adultHero() != null ? saved.published().adultHero().slides().size() : 0;
        audit.record(request, "studio.adult_hero.publish", actor.actor(), true, "slides=" + slides);
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    // ------------------------------------------------------------------ Thu vien Media tinh

    @GetMapping("/media")
    @Operation(summary = "Danh sach tep media da tai len cho Studio & Quang cao")
    public ResponseEntity<ApiResponse<List<MediaAsset>>> listMedia(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authoriseMedia(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(mediaService.listAssets()));
    }

    @PostMapping(value = "/media/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai len anh/video ngan va tuy chon cat clip Hero <= 25s qua ffmpeg")
    public ResponseEntity<ApiResponse<MediaAsset>> uploadMedia(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "trimPreview", defaultValue = "false") boolean trimPreview,
            @RequestParam(value = "muteAudio", defaultValue = "false") boolean muteAudio,
            @RequestParam(value = "folder", required = false) String folder,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMedia(token, session, "create", request);
        MediaAsset asset = mediaService.upload(file, trimPreview, muteAudio, folder, actor.actor());
        audit.record(request, "media.upload", asset.relativePath(), true,
                asset.mediaKind() + ", " + asset.sizeBytes() + "B, trimmed=" + asset.trimmedPreview() + ", muted=" + muteAudio);
        return ResponseEntity.ok(ApiResponse.ok(asset));
    }

    @PostMapping(value = "/media/replace", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Thay the noi dung tep media da ton tai (cung loai image/video/subtitle)")
    public ResponseEntity<ApiResponse<MediaAsset>> replaceMedia(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam("path") String path,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "trimPreview", defaultValue = "false") boolean trimPreview,
            @RequestParam(value = "muteAudio", defaultValue = "false") boolean muteAudio,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMedia(token, session, "edit", request);
        MediaAsset updated = mediaService.replaceAsset(path, file, trimPreview, muteAudio, actor.actor());
        audit.record(request, "media.replace", updated.relativePath(), true,
                updated.mediaKind() + ", " + updated.sizeBytes() + "B, trimmed=" + updated.trimmedPreview() + ", muted=" + muteAudio);
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/media/hls")
    @Operation(summary = "Dua video trailer vao hang doi nen chuyen sang HLS fMP4 (media.m3u8 + init.mp4 + seg-*.m4s)")
    public ResponseEntity<ApiResponse<AdminMediaService.HlsTranscodeJob>> enqueueHlsConversion(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam("path") String path,
            @RequestParam(value = "trimPreview", defaultValue = "true") boolean trimPreview,
            @RequestParam(value = "muteAudio", defaultValue = "true") boolean muteAudio,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMedia(token, session, "edit", request);
        AdminMediaService.HlsTranscodeJob job = mediaService.enqueueHlsFmp4Conversion(path, trimPreview, muteAudio);
        audit.record(request, "media.hls.enqueue", path, true, actor.actor() + " -> " + job.jobId());
        return ResponseEntity.accepted().body(ApiResponse.ok(job));
    }

    @GetMapping("/media/hls/{jobId}")
    @Operation(summary = "Kiem tra trang thai chuyen doi HLS fMP4 bat dong bo")
    public ResponseEntity<ApiResponse<AdminMediaService.HlsTranscodeJob>> getHlsConversionStatus(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String jobId,
            HttpServletRequest request) {
        authoriseMedia(token, session, "view", request);
        AdminMediaService.HlsTranscodeJob job = mediaService.getHlsJobStatus(jobId);
        if (job == null) {
            throw new ResourceNotFoundException("HLS_JOB_NOT_FOUND", "Không tìm thấy tác vụ HLS '" + jobId + "'.");
        }
        return ResponseEntity.ok(ApiResponse.ok(job));
    }

    @DeleteMapping("/media")
    @Operation(summary = "Xoa mot tep media khoi thu vien theo duong dan tuong doi")
    public ResponseEntity<ApiResponse<Void>> deleteMediaByPath(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam("path") String path,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrAds(token, session, "delete", request);
        if (!mediaService.deleteAsset(path)) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp media '" + path + "'.");
        }
        audit.record(request, "media.delete", path, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @DeleteMapping("/media/{fileName}")
    @Operation(summary = "Xoa mot tep media khoi thu vien")
    public ResponseEntity<ApiResponse<Void>> deleteMedia(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String fileName,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrAds(token, session, "delete", request);
        if (!mediaService.deleteAsset(fileName)) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp media '" + fileName + "'.");
        }
        audit.record(request, "media.delete", fileName, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    // ------------------------------------------------------------------ Kho anh TMDB / IMDb

    @GetMapping("/tmdb/search")
    @Operation(summary = "Tim phim tren TMDB (hoac nguon cong khai Cinemeta/IMDb neu chua co API key)")
    public ResponseEntity<ApiResponse<ArtworkSearchPayload>> searchArtworks(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "q", defaultValue = "") String q,
            @RequestParam(value = "imdbId", required = false) String imdbId,
            @RequestParam(value = "tmdbId", required = false) String tmdbId,
            @RequestParam(value = "type", defaultValue = "all") String type,
            @RequestParam(value = "year", required = false) Integer year,
            HttpServletRequest request) {
        authoriseStudioOrAds(token, session, "view", request);
        TmdbService tmdb = tmdbProvider != null ? tmdbProvider.getIfAvailable() : null;
        if (tmdb == null) {
            return ResponseEntity.ok(ApiResponse.ok(new ArtworkSearchPayload(false, List.of())));
        }
        List<ArtworkCandidate> items = tmdb.searchArtworks(q, imdbId, tmdbId, type, year);
        return ResponseEntity.ok(ApiResponse.ok(new ArtworkSearchPayload(tmdb.isConfigured(), items)));
    }

    @GetMapping("/tmdb/images")
    @Operation(summary = "Lay danh sach Backdrop, Poster va Logo PNG cua 1 phim")
    public ResponseEntity<ApiResponse<ArtworkGalleryResponse>> artworkImages(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "source", required = false) String source,
            @RequestParam(value = "type", defaultValue = "movie") String type,
            @RequestParam("id") String id,
            @RequestParam(value = "q", required = false) String q,
            HttpServletRequest request) {
        authoriseStudioOrAds(token, session, "view", request);
        TmdbService tmdb = tmdbProvider != null ? tmdbProvider.getIfAvailable() : null;
        if (tmdb == null) {
            return ResponseEntity.ok(ApiResponse.ok(
                    new ArtworkGalleryResponse("none", false, type, id, "", id, List.of(), List.of(), List.of())));
        }
        return ResponseEntity.ok(ApiResponse.ok(tmdb.artworkGalleryExpanded(source, type, id, q)));
    }

    @PostMapping("/tmdb/mirror")
    @Operation(summary = "Tai anh tu kho anh TMDB / Metahub ve luu tai thu vien may chu")
    public ResponseEntity<ApiResponse<MediaAsset>> mirrorArtwork(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) MirrorArtworkInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrAds(token, session, "create", request);
        if (body == null || body.imageUrl() == null || body.imageUrl().isBlank()) {
            throw new IllegalArgumentException("Thiếu địa chỉ ảnh cần lưu.");
        }
        TmdbProperties props = tmdbPropsProvider != null ? tmdbPropsProvider.getIfAvailable() : null;
        MediaAsset saved = mediaService.importRemoteImage(
                body.imageUrl(), body.suggestedName(), body.folder(), actor.actor(), props);
        audit.record(request, "media.mirror", saved.relativePath(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    // ------------------------------------------------------------------ Quan ly URL Logo TMDB theo tung phim

    @GetMapping("/tmdb/logos")
    @Operation(summary = "Danh sach URL logo tua de TMDB da luu va trang thai backfill")
    public ResponseEntity<ApiResponse<MovieLogosBundle>> listMovieLogos(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "q", defaultValue = "") String q,
            HttpServletRequest request) {
        authoriseStudioOrMovies(token, session, "view", request);
        MovieLogoCatalogService catalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        if (catalog == null) {
            return ResponseEntity.ok(ApiResponse.ok(new MovieLogosBundle(List.of(), BackfillStatus.idle())));
        }
        return ResponseEntity.ok(ApiResponse.ok(new MovieLogosBundle(catalog.listEntries(q), catalog.backfillStatus())));
    }

    @PostMapping("/tmdb/logos/crawl-movie")
    @Operation(summary = "Cao lai URL logo TMDB cho 1 bo phim cu the")
    public ResponseEntity<ApiResponse<MovieLogoEntry>> crawlSingleMovieLogo(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) CrawlMovieLogoInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrMovies(token, session, "edit", request);
        MovieLogoCatalogService catalog = requireLogoCatalog();
        if (body == null || body.slug() == null || body.slug().isBlank()) {
            throw new IllegalArgumentException("Thiếu slug phim cần cào logo.");
        }
        boolean force = body.force() == null || body.force();
        MovieLogoEntry result = catalog.resolveAndStore(body.provider(), body.slug(), body.tmdbId(), body.mediaType(), force);
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (adminState != null && result != null && "resolved".equals(result.status())) {
            adminState.upsertLogoOverride(result.provider(), result.slug(), result.tmdbId(), result.mediaType(), "", "auto", null);
        }
        audit.record(request, "tmdb.logo.crawl", MovieLogoCatalogService.buildKey(body.provider(), body.slug()), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    @PutMapping("/tmdb/logos")
    @Operation(summary = "Gan URL logo hoac che do hien thi cho mot bo phim")
    public ResponseEntity<ApiResponse<MovieLogoSaveResult>> saveMovieLogo(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) SaveMovieLogoInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrMovies(token, session, "edit", request);
        if (body == null || body.slug() == null || body.slug().isBlank()) {
            throw new IllegalArgumentException("Thiếu slug phim cần lưu cấu hình logo.");
        }
        MovieLogoCatalogService catalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        MovieLogoEntry entry = null;
        String cleanUrl = body.logoUrl() == null ? "" : body.logoUrl().trim();
        if (catalog != null && !cleanUrl.isEmpty()) {
            entry = catalog.setManualEntry(body.provider(), body.slug(), body.tmdbId(), body.mediaType(), cleanUrl, body.sourceType());
        } else if (catalog != null && Boolean.TRUE.equals(body.clearCatalogEntry())) {
            catalog.deleteEntry(MovieLogoCatalogService.buildKey(body.provider(), body.slug()));
        }
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (adminState != null) {
            adminState.upsertLogoOverride(
                    body.provider(),
                    body.slug(),
                    body.tmdbId(),
                    body.mediaType(),
                    cleanUrl,
                    body.titleLogoMode() != null ? body.titleLogoMode() : (cleanUrl.isEmpty() ? "auto" : "custom"),
                    body.playerOverlayMode()
            );
        }
        String key = MovieLogoCatalogService.buildKey(body.provider(), body.slug());
        audit.record(request, "tmdb.logo.save", key, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(new MovieLogoSaveResult(key, entry, cleanUrl)));
    }

    @DeleteMapping("/tmdb/logos/{key}")
    @Operation(summary = "Xoa logo tuy chinh / cache cua phim de dua ve mac dinh")
    public ResponseEntity<ApiResponse<Void>> deleteMovieLogo(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String key,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrMovies(token, session, "delete", request);
        MovieLogoCatalogService catalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        boolean deletedCatalog = catalog != null && catalog.deleteEntry(key);
        AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
        if (adminState != null) {
            int sep = key.indexOf(':');
            String provider = sep > 0 ? key.substring(0, sep) : "kkphim";
            String slug = sep > 0 ? key.substring(sep + 1) : key;
            if (adminState.movieOverridesMap().containsKey(MovieLogoCatalogService.buildKey(provider, slug))) {
                adminState.upsertLogoOverride(provider, slug, null, null, "", "auto", null);
            }
        }
        audit.record(request, "tmdb.logo.delete", key, true, actor.actor() + " (deletedCatalog=" + deletedCatalog + ")");
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/tmdb/logos/backfill/start")
    @Operation(summary = "Bat dau tien trinh backfill URL logo TMDB cho kho phim")
    public ResponseEntity<ApiResponse<BackfillStatus>> startLogoBackfill(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) BackfillStartInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrMovies(token, session, "edit", request);
        MovieLogoCatalogService catalog = requireLogoCatalog();
        String provider = body != null && body.provider() != null ? body.provider() : "kkphim";
        int maxPages = body != null && body.maxPages() != null ? body.maxPages() : 3;
        BackfillStatus status = catalog.startBackfill(provider, maxPages);
        audit.record(request, "tmdb.logo.backfill.start", provider + " pages=" + maxPages, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(status));
    }

    @PostMapping("/tmdb/logos/backfill/stop")
    @Operation(summary = "Dung tien trinh backfill URL logo TMDB")
    public ResponseEntity<ApiResponse<BackfillStatus>> stopLogoBackfill(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStudioOrMovies(token, session, "edit", request);
        MovieLogoCatalogService catalog = requireLogoCatalog();
        audit.record(request, "tmdb.logo.backfill.stop", actor.actor(), true, null);
        return ResponseEntity.ok(ApiResponse.ok(catalog.stopBackfill()));
    }

    @GetMapping("/tmdb/logos/backfill/status")
    @Operation(summary = "Xem tien do backfill URL logo TMDB")
    public ResponseEntity<ApiResponse<BackfillStatus>> logoBackfillStatus(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authoriseStudioOrMovies(token, session, "view", request);
        MovieLogoCatalogService catalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        return ResponseEntity.ok(ApiResponse.ok(catalog != null ? catalog.backfillStatus() : BackfillStatus.idle()));
    }

    private MovieLogoCatalogService requireLogoCatalog() {
        MovieLogoCatalogService catalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        if (catalog == null) {
            throw new IllegalStateException("Dịch vụ danh mục logo chưa sẵn sàng.");
        }
        return catalog;
    }

    public record MovieLogosBundle(List<MovieLogoEntry> items, BackfillStatus backfill) {}

    public record CrawlMovieLogoInput(String provider, String slug, String tmdbId, String mediaType, Boolean force) {}

    public record SaveMovieLogoInput(
            String provider, String slug, String tmdbId, String mediaType,
            String logoUrl, String sourceType, String titleLogoMode, String playerOverlayMode,
            Boolean clearCatalogEntry
    ) {}

    public record MovieLogoSaveResult(String key, MovieLogoEntry entry, String customTitleLogo) {}

    public record BackfillStartInput(String provider, Integer maxPages) {}

    public record ArtworkSearchPayload(boolean tmdbConfigured, List<ArtworkCandidate> items) {}

    public record MirrorArtworkInput(String imageUrl, String suggestedName, String folder) {
        public MirrorArtworkInput(String imageUrl, String suggestedName) {
            this(imageUrl, suggestedName, null);
        }
    }

    // ------------------------------------------------------------------ helpers

    private AdminPrincipal authorise(String token, String session, String module, String action,
                                     HttpServletRequest request) {
        return adminAuth.verifyTokenOrSession(token, session, module, action, clientIp(request));
    }

    private AdminPrincipal authoriseMedia(String token, String session, String action,
                                          HttpServletRequest request) {
        AdminPrincipal principal = adminAuth.verifyTokenOrSession(token, session, null, null, clientIp(request));
        if (!principal.can("studio", action)
                && !principal.can("ads", action)
                && !principal.can("streaming", action)) {
            throw new ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action
                            + "' ở phân hệ 'studio', 'ads' hoặc 'streaming'.");
        }
        return principal;
    }

    private AdminPrincipal authoriseStudioOrAds(String token, String session, String action,
                                                HttpServletRequest request) {
        AdminPrincipal principal = adminAuth.verifyTokenOrSession(token, session, null, null, clientIp(request));
        if (!principal.can("studio", action) && !principal.can("ads", action)) {
            throw new ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action
                            + "' ở phân hệ 'studio' hoặc 'ads'.");
        }
        return principal;
    }

    private AdminPrincipal authoriseStudioOrMovies(String token, String session, String action,
                                                   HttpServletRequest request) {
        AdminPrincipal principal = adminAuth.verifyTokenOrSession(token, session, null, null, clientIp(request));
        if (!principal.can("studio", action) && !principal.can("movies", action)) {
            throw new ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action
                            + "' ở phân hệ 'studio' hoặc 'movies'.");
        }
        return principal;
    }

    private static String clientIp(HttpServletRequest request) {
        return com.rapphim.warehouse.common.ClientIpResolver.resolve(request);
    }
}
