package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvChannelAdminBundle;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvVisibilityRequest;
import com.rapphim.warehouse.service.admin.TvChannelOverrideService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST API quan tri v2 cho danh sach kenh truyen hinh (tham do luong phat, cache logo, an/hien kenh).
 */
@RestController
@RequestMapping("/api/v1/admin/v2/tv")
@Tag(name = "TV Admin v2", description = "Quan tri kenh truyen hinh, tham do luong phat va an/hien")
public class AdminTvController {

    private final AdminAuthService adminAuth;
    private final TvChannelOverrideService tvOverrideService;
    private final AuditService audit;

    public AdminTvController(AdminAuthService adminAuth,
                             TvChannelOverrideService tvOverrideService,
                             AuditService audit) {
        this.adminAuth = adminAuth;
        this.tvOverrideService = tvOverrideService;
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

    @GetMapping("/channels")
    @Operation(summary = "Danh sach tat ca kenh truyen hinh kem trang thai tham do va an/hien")
    public ResponseEntity<ApiResponse<TvChannelAdminBundle>> listChannels(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authoriseStreamingOrStudio(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(tvOverrideService.listAdminChannels()));
    }

    @PostMapping("/probe")
    @Operation(summary = "Tham do toan bo kenh truyen hinh va tuy chon tu dong an kenh chet")
    public ResponseEntity<ApiResponse<TvChannelAdminBundle>> probeChannels(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "autoHideDead", defaultValue = "true") boolean autoHideDead,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStreamingOrStudio(token, session, "edit", request);
        TvChannelAdminBundle result = tvOverrideService.probeAllChannels(autoHideDead);
        audit.record(request, "tv.probe", "autoHideDead=" + autoHideDead, true,
                actor.actor() + ": alive=" + result.aliveCount() + ", dead=" + result.deadCount()
                        + ", hidden=" + result.hiddenCount());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    @PutMapping("/visibility")
    @Operation(summary = "Cap nhat trang thai an/hien cho mot kenh, nhieu kenh hoac hang loat")
    public ResponseEntity<ApiResponse<TvChannelAdminBundle>> updateVisibility(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) TvVisibilityRequest body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseStreamingOrStudio(token, session, "edit", request);
        TvChannelAdminBundle result = tvOverrideService.updateVisibility(body);
        String target = body != null && body.action() != null ? body.action()
                : (body != null && body.key() != null ? body.key() : "batch");
        audit.record(request, "tv.visibility", target, true,
                actor.actor() + ": visible=" + result.visibleCount() + ", hidden=" + result.hiddenCount());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    private AdminPrincipal authoriseStreamingOrStudio(String token, String session, String action,
                                                      HttpServletRequest request) {
        AdminPrincipal principal = adminAuth.verifyTokenOrSession(
                token, session, null, null, ClientIpResolver.resolve(request));
        if (!principal.can("streaming", action) && !principal.can("studio", action)) {
            throw new ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action
                            + "' ở phân hệ 'streaming' hoặc 'studio'.");
        }
        return principal;
    }
}
