package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.CmsMoviesModels.CmsMovie;
import com.rapphim.warehouse.service.admin.CmsMoviesService;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.BrokenLinkPatchInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.BrokenLinkReport;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.HlsStripRules;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PlayerInfraConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PlayerInfraPatchInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ProbeNodesInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ScanLinksInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ScanLinksResult;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeUpdateInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.StreamingOverview;
import com.rapphim.warehouse.service.admin.StreamingInfraService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * REST API quan tri v2 cho Kho phim tu quan CMS ({@code movies}) va
 * Ha tang Streaming / Player / Quet link hong / HLS Rules ({@code streaming}).
 */
@RestController
@RequestMapping("/api/v1/admin/v2")
@Tag(name = "CMS & Streaming v2", description = "Quan tri phim tu quan CMS, can bang tai server, player, link hong va HLS rules")
public class AdminStreamingAndMoviesController {

    private final AdminAuthService adminAuth;
    private final CmsMoviesService cmsMovies;
    private final StreamingInfraService streamingInfra;
    private final AuditService audit;

    public AdminStreamingAndMoviesController(AdminAuthService adminAuth,
                                             CmsMoviesService cmsMovies,
                                             StreamingInfraService streamingInfra,
                                             AuditService audit) {
        this.adminAuth = adminAuth;
        this.cmsMovies = cmsMovies;
        this.streamingInfra = streamingInfra;
        this.audit = audit;
    }

    @ExceptionHandler(ForbiddenRoleException.class)
    public ResponseEntity<ApiError> handleForbiddenRole(ForbiddenRoleException ex, HttpServletRequest req) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "FORBIDDEN", ex.getMessage(), req.getRequestURI()));
    }

    @ExceptionHandler(AdminRateLimitException.class)
    public ResponseEntity<ApiError> handleAdminRateLimit(AdminRateLimitException ex, HttpServletRequest req) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, "TOO_MANY_ATTEMPTS", ex.getMessage(), req.getRequestURI()));
    }

    // ------------------------------------------------------------------ CMS Movies (RBAC: movies)

    @GetMapping("/cms/movies")
    @Operation(summary = "Danh sach phim tu quan CMS co tim kiem, loc loai va trang thai")
    public ResponseEntity<ApiResponse<PageResponse<CmsMovie>>> listCmsMovies(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String type,
            @RequestParam(required = false) String status,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest req) {
        authorise(token, session, "movies", "view", req);
        return ResponseEntity.ok(ApiResponse.ok(cmsMovies.list(q, type, status, page, size)));
    }

    @GetMapping("/cms/movies/{slug}")
    @Operation(summary = "Chi tiet mot phim tu quan CMS theo slug")
    public ResponseEntity<ApiResponse<CmsMovie>> getCmsMovie(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String slug,
            HttpServletRequest req) {
        authorise(token, session, "movies", "view", req);
        return ResponseEntity.ok(ApiResponse.ok(cmsMovies.getAdminBySlug(slug)));
    }

    @PostMapping("/cms/movies")
    @Operation(summary = "Tao moi hoac cap nhat mot phim tu quan CMS")
    public ResponseEntity<ApiResponse<CmsMovie>> saveCmsMovie(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody CmsMovie body,
            HttpServletRequest req) {
        String action = (body != null && cmsMovies.existsByIdOrSlug(body.id(), body.slug())) ? "edit" : "create";
        AdminPrincipal actor = authorise(token, session, "movies", action, req);
        CmsMovie saved = cmsMovies.save(body);
        audit.record(req, "cms.movie.save", saved.slug(), true, actor.actor() + ": " + saved.name());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/cms/movies/{slug}")
    @Operation(summary = "Xoa mot phim tu quan CMS")
    public ResponseEntity<ApiResponse<Void>> deleteCmsMovie(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String slug,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "movies", "delete", req);
        if (!cmsMovies.delete(slug)) {
            throw new ResourceNotFoundException("CMS_MOVIE_NOT_FOUND", "Không tìm thấy phim CMS '" + slug + "'.");
        }
        audit.record(req, "cms.movie.delete", slug, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    // ------------------------------------------------------------------ Streaming Infra (RBAC: streaming)

    @GetMapping("/streaming/overview")
    @Operation(summary = "Tong quan may chu phat, cau hinh player va danh sach link hong")
    public ResponseEntity<ApiResponse<StreamingOverview>> streamingOverview(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req) {
        authoriseStreamingOrAds(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(streamingInfra.getOverview()));
    }

    @PostMapping("/streaming/nodes")
    @Operation(summary = "Cap nhat thu tu uu tien, trong so, vung, trang thai bat/tat va du phong cua may chu")
    public ResponseEntity<ApiResponse<List<ServerNodeConfig>>> saveServerNodes(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody ServerNodeUpdateInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "streaming", "edit", req);
        List<ServerNodeConfig> saved = streamingInfra.updateServerNodes(body);
        audit.record(req, "streaming.nodes.save", actor.actor(), true, "nodes=" + saved.size());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PostMapping("/streaming/nodes/probe")
    @Operation(summary = "Kiem tra suc khoe va do tre cua cac may chu dang bat (gioi han 4s)")
    public ResponseEntity<ApiResponse<List<ServerNodeConfig>>> probeNodes(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ProbeNodesInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "streaming", "edit", req);
        List<ServerNodeConfig> requested = body != null ? body.nodes() : null;
        List<ServerNodeConfig> probed = streamingInfra.probeServerNodes(requested);
        audit.record(req, "streaming.nodes.probe", actor.actor(), true, "checked=" + probed.size());
        return ResponseEntity.ok(ApiResponse.ok(probed));
    }

    @PostMapping("/streaming/player")
    @Operation(summary = "Luu cau hinh trinh phat mac dinh va tang configVersion")
    public ResponseEntity<ApiResponse<PlayerInfraConfig>> savePlayerConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody PlayerInfraConfig body,
            HttpServletRequest req) {
        AdminPrincipal actor = authoriseStreamingOrAds(token, session, "edit", req);
        PlayerInfraConfig saved = streamingInfra.updatePlayerConfig(body);
        audit.record(req, "streaming.player.save", actor.actor(), true,
                "quality=" + saved.preferredQuality() + ", rate=" + saved.defaultPlaybackRate());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PatchMapping("/streaming/player")
    @Operation(summary = "Cap nhat tung phan cau hinh trinh phat hoac Web Intro va tang configVersion")
    public ResponseEntity<ApiResponse<PlayerInfraConfig>> patchPlayerConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) PlayerInfraPatchInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authoriseStreamingOrAds(token, session, "edit", req);
        PlayerInfraConfig saved = streamingInfra.patchPlayerConfig(body);
        audit.record(req, "streaming.player.patch", actor.actor(), true,
                "quality=" + saved.preferredQuality() + ", webIntro=" + saved.webIntroEnabled());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @GetMapping("/streaming/broken-links")
    @Operation(summary = "Danh sach bao cao link phat bi hong")
    public ResponseEntity<ApiResponse<List<BrokenLinkReport>>> listBrokenLinks(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String status,
            HttpServletRequest req) {
        authorise(token, session, "streaming", "view", req);
        return ResponseEntity.ok(ApiResponse.ok(streamingInfra.listBrokenLinks(status)));
    }

    @PostMapping("/streaming/scan-links")
    @Operation(summary = "Quet toi da 30 link tap phim gan day de phat hien link hong")
    public ResponseEntity<ApiResponse<ScanLinksResult>> scanLinks(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ScanLinksInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "streaming", "create", req);
        String provider = body != null ? body.provider() : null;
        int limitPages = (body != null && body.limitPages() != null) ? body.limitPages() : 2;
        Integer maxLinks = body != null ? body.maxLinks() : null;
        ScanLinksResult result = streamingInfra.scanBrokenLinks(provider, limitPages, maxLinks);
        audit.record(req, "streaming.links.scan", provider == null ? "kkphim" : provider, true,
                actor.actor() + ": scanned=" + result.scannedCount() + ", broken=" + result.brokenFoundCount());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    @PatchMapping("/streaming/broken-links/{id}")
    @Operation(summary = "Cap nhat trang thai bao cao link hong (broken/resolved/ignored)")
    public ResponseEntity<ApiResponse<BrokenLinkReport>> patchBrokenLink(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            @RequestBody BrokenLinkPatchInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "streaming", "edit", req);
        BrokenLinkReport updated = streamingInfra.updateBrokenLinkStatus(id, body != null ? body.status() : null);
        audit.record(req, "streaming.links.patch", id, true, actor.actor() + ": status=" + updated.status());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/streaming/broken-links/{id}")
    @Operation(summary = "Xoa mot bao cao link hong")
    public ResponseEntity<ApiResponse<Void>> deleteBrokenLink(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "streaming", "delete", req);
        if (!streamingInfra.deleteBrokenLink(id)) {
            throw new ResourceNotFoundException("BROKEN_LINK_NOT_FOUND", "Không tìm thấy báo cáo link hỏng.");
        }
        audit.record(req, "streaming.links.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/streaming/hls-rules")
    @Operation(summary = "Doc cau hinh bo loc quang cao HLS")
    public ResponseEntity<ApiResponse<HlsStripRules>> getHlsRules(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req) {
        authorise(token, session, "streaming", "view", req);
        return ResponseEntity.ok(ApiResponse.ok(streamingInfra.getHlsRules()));
    }

    @PutMapping("/streaming/hls-rules")
    @Operation(summary = "Cap nhat cau hinh bo loc quang cao HLS va luu vao /app/data/hls-rules.json")
    public ResponseEntity<ApiResponse<HlsStripRules>> putHlsRules(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody HlsStripRules body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "streaming", "edit", req);
        HlsStripRules saved = streamingInfra.updateHlsRules(body);
        audit.record(req, "streaming.hls_rules.save", actor.actor(), true,
                "enabled=" + saved.enabled() + ", profile=" + saved.profile());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    private AdminPrincipal authorise(String token, String session, String module, String action,
                                     HttpServletRequest req) {
        return adminAuth.verifyTokenOrSession(token, session, module, action, clientIp(req));
    }

    private AdminPrincipal authoriseStreamingOrAds(String token, String session, String action,
                                                 HttpServletRequest req) {
        AdminPrincipal principal = adminAuth.verifyTokenOrSession(token, session, null, null, clientIp(req));
        if (!principal.can("streaming", action)
                && !principal.can("ads", action)
                && !principal.can("studio", action)) {
            throw new com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action
                            + "' ở phân hệ 'streaming', 'ads' hoặc 'studio'.");
        }
        return principal;
    }

    private static String clientIp(HttpServletRequest req) {
        return com.rapphim.warehouse.common.ClientIpResolver.resolve(req);
    }
}
