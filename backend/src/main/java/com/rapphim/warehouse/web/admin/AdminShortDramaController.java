package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.ShortDramaService;
import com.rapphim.warehouse.service.ShortDramaService.AccessPolicyUpdateInput;
import com.rapphim.warehouse.service.ShortDramaService.SeriesAccessPolicyUpdateInput;
import com.rapphim.warehouse.service.ShortDramaService.ShortAdminItem;
import com.rapphim.warehouse.service.ShortDramaService.ShortCrawlSchedule;
import com.rapphim.warehouse.service.ShortDramaService.ShortDramaAccessPolicy;
import com.rapphim.warehouse.service.ShortDramaService.ShortScheduleUpdateInput;
import com.rapphim.warehouse.service.ShortDramaService.ShortSourceView;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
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

import java.util.List;
import java.util.Map;

/**
 * Quan tri muc Phim Ngan: them/xoa nguon, cao lai, an/hien phim. Dung quyen phan he "movies".
 */
@RestController
@RequestMapping("/api/v1/admin/v2/short-dramas")
@Tag(name = "Short Dramas Admin", description = "Quan tri kho Phim Ngan: nguon, cao phim, an/hien")
public class AdminShortDramaController {

    private final AdminAuthService adminAuth;
    private final ShortDramaService shortDramas;
    private final AuditService audit;

    public AdminShortDramaController(AdminAuthService adminAuth, ShortDramaService shortDramas, AuditService audit) {
        this.adminAuth = adminAuth;
        this.shortDramas = shortDramas;
        this.audit = audit;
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

    @GetMapping
    @Operation(summary = "Danh sach phim ngan (ke ca phim dang an) cho trang quan tri")
    public ResponseEntity<ApiResponse<PageResponse<ShortAdminItem>>> list(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(defaultValue = "") String q,
            @RequestParam(defaultValue = "all") String source,
            @RequestParam(defaultValue = "all") String visibility,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "20") int size,
            HttpServletRequest request) {
        authorise(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.adminList(q, source, visibility, page, size)));
    }

    @GetMapping("/sources")
    @Operation(summary = "Danh sach nguon cua muc Phim Ngan")
    public ResponseEntity<ApiResponse<List<ShortSourceView>>> sources(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.listSources()));
    }

    @PostMapping("/sources")
    @Operation(summary = "Them nguon KKPhim-compatible cho muc Phim Ngan va bat dau cao")
    public ResponseEntity<ApiResponse<List<ShortSourceView>>> addSource(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AddSourceBody body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "create", request);
        try {
            ShortSourceView added = shortDramas.addSource(body.name(), body.baseUrl(), body.cdnImage());
            audit.record(request, "short.source.add", added.id(), true, actor.actor());
        } catch (RuntimeException ex) {
            audit.record(request, "short.source.add", body != null ? body.name() : "", false, ex.getMessage());
            throw ex;
        }
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.listSources()));
    }

    @PostMapping("/sources/{id}/crawl")
    @Operation(summary = "Cao lai mot nguon (chay nen)")
    public ResponseEntity<ApiResponse<List<ShortSourceView>>> crawl(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "edit", request);
        boolean started = shortDramas.startCrawl(id);
        audit.record(request, "short.source.crawl", id, true, actor.actor() + (started ? "" : " (dang cao)"));
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.listSources()));
    }

    @PutMapping("/sources/{id}/enabled")
    @Operation(summary = "Bat/tat mot nguon tu them (tat thi phim cua nguon khong hien ra ngoai)")
    public ResponseEntity<ApiResponse<List<ShortSourceView>>> setEnabled(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            @RequestBody EnabledBody body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "edit", request);
        shortDramas.setSourceEnabled(id, body.enabled());
        audit.record(request, "short.source.enabled", id, true, actor.actor() + ": " + body.enabled());
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.listSources()));
    }

    @DeleteMapping("/sources/{id}")
    @Operation(summary = "Xoa nguon tu them va toan bo phim cua nguon do")
    public ResponseEntity<ApiResponse<List<ShortSourceView>>> removeSource(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "delete", request);
        shortDramas.removeSource(id);
        audit.record(request, "short.source.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.listSources()));
    }

    @PutMapping("/visibility")
    @Operation(summary = "An/hien mot phim, hoac hang loat theo nguon (all=true)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> visibility(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody VisibilityBody body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "edit", request);
        int changed;
        if (Boolean.TRUE.equals(body.all())) {
            changed = shortDramas.setHiddenBulk(body.provider(), body.hidden());
        } else {
            shortDramas.setHidden(body.provider(), body.slug(), body.hidden());
            changed = 1;
        }
        audit.record(request, "short.visibility",
                Boolean.TRUE.equals(body.all()) ? "bulk:" + body.provider() : body.provider() + ":" + body.slug(),
                true, actor.actor() + ": hidden=" + body.hidden() + ", changed=" + changed);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("changed", changed, "hidden", body.hidden())));
    }

    @GetMapping("/schedule")
    @Operation(summary = "Doc cau hinh lich quet tu dong Phim Ngan")
    public ResponseEntity<ApiResponse<ShortCrawlSchedule>> getSchedule(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.getSchedule()));
    }

    @PutMapping("/schedule")
    @Operation(summary = "Cap nhat cong tac va lich quet tu dong Phim Ngan")
    public ResponseEntity<ApiResponse<ShortCrawlSchedule>> updateSchedule(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ShortScheduleUpdateInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "edit", request);
        ShortCrawlSchedule updated = shortDramas.updateSchedule(body);
        audit.record(request, "short.schedule.update", "short-schedule", true,
                actor.actor() + ": enabled=" + updated.autoSyncEnabled() + ", mode=" + updated.scheduleMode());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @GetMapping("/access-policy")
    @Operation(summary = "Doc chinh sach mo khoa tap Phim Ngan (Thuong vs VIP)")
    public ResponseEntity<ApiResponse<ShortDramaAccessPolicy>> getAccessPolicy(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(shortDramas.getAccessPolicy()));
    }

    @PutMapping("/access-policy")
    @Operation(summary = "Cap nhat chinh sach mo khoa toan cuc cho Phim Ngan (Thuong vs VIP)")
    public ResponseEntity<ApiResponse<ShortDramaAccessPolicy>> updateAccessPolicy(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) AccessPolicyUpdateInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "edit", request);
        ShortDramaAccessPolicy updated = shortDramas.updateAccessPolicy(body);
        audit.record(request, "short.access_policy.update", "global", true,
                actor.actor() + ": normal=" + updated.normalMode() + "(" + updated.normalFreeEpisodes()
                        + "), vip=" + updated.vipMode() + "(" + updated.vipFreeEpisodes() + ")");
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PutMapping("/{provider}/{slug}/access-policy")
    @Operation(summary = "Ghi de hoac khoi phuc chinh sach mo khoa rieng cho mot bo Phim Ngan")
    public ResponseEntity<ApiResponse<ShortDramaAccessPolicy>> updateSeriesAccessPolicy(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String provider,
            @PathVariable String slug,
            @RequestBody(required = false) SeriesAccessPolicyUpdateInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "edit", request);
        ShortDramaAccessPolicy updated = shortDramas.updateSeriesAccessPolicy(provider, slug, body);
        boolean cleared = body == null || Boolean.TRUE.equals(body.inherit())
                || (body.normal() == null && body.vip() == null);
        audit.record(request, "short.access_policy.series.update", provider + ":" + slug, true,
                actor.actor() + ": " + (cleared ? "inherit" : "override"));
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    private AdminPrincipal authorise(String token, String session, String action, HttpServletRequest request) {
        AdminPrincipal principal = adminAuth.verifyTokenOrSession(
                token, session, null, null, ClientIpResolver.resolve(request));
        if (!principal.can("movies", action)) {
            throw new ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action + "' ở phân hệ 'movies'.");
        }
        return principal;
    }

    public record AddSourceBody(String name, String baseUrl, String cdnImage) {
    }

    public record EnabledBody(boolean enabled) {
    }

    public record VisibilityBody(String provider, String slug, boolean hidden, Boolean all) {
    }
}
