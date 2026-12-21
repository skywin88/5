package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.CustomSource;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.*;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.CustomSourceService;
import com.rapphim.warehouse.service.SettingsService;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffSaveInput;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * Trang quan tri hop nhat: xac thuc & phan quyen RBAC, nguon phim, crawl/cache,
 * phim/kho rieng, nguoi dung/thong bao, giao dien va quan ly quang cao.
 */
@RestController
@RequestMapping("/api/v1/admin")
@Tag(name = "Quan tri", description = "Dieu khien he thong, nguon phim, quang cao va bao mat")
public class AdminController {

    private final CustomSourceService sources;
    private final AdminProperties properties;
    private final SettingsService settings;
    private final AuditService audit;
    private final AdminStateService adminState;
    private final AdminAuthService adminAuth;

    public AdminController(CustomSourceService sources,
                           AdminProperties properties,
                           SettingsService settings,
                           AuditService audit,
                           AdminStateService adminState,
                           AdminAuthService adminAuth) {
        this.sources = sources;
        this.properties = properties;
        this.settings = settings;
        this.audit = audit;
        this.adminState = adminState;
        this.adminAuth = adminAuth;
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

    // ------------------------------------------------------------------ xac thuc

    @GetMapping("/auth/status")
    @Operation(summary = "Kiem tra may chu da khoi tao quyen quan tri hay chua")
    public ResponseEntity<ApiResponse<Map<String, Object>>> authStatus() {
        return ResponseEntity.ok(ApiResponse.ok(adminAuth.authStatus()));
    }

    @PostMapping("/auth/setup")
    @Operation(summary = "Tao tai khoan superadmin dau tien (chi chay khi chua co token va nhan su)")
    public ResponseEntity<ApiResponse<AdminAuthResponse>> setup(
            @RequestBody SetupBody body,
            HttpServletRequest request) {
        AdminPrincipal principal = adminAuth.setupInitialSuperadmin(
                body.username(), body.password(), body.displayName());
        audit.record(request, "auth.setup", principal.actor(), true, principal.role());
        return ResponseEntity.ok(ApiResponse.ok(toAuthResponse(principal)));
    }

    @PostMapping("/auth/verify")
    @Operation(summary = "Xac thuc khoa quan tri hoac tai khoan nhan su")
    public ResponseEntity<ApiResponse<AdminAuthResponse>> verify(
            @RequestBody LoginBody body,
            HttpServletRequest request) {
        String ip = clientIp(request);
        try {
            AdminPrincipal principal = adminAuth.authenticate(
                    body.token(), body.username(), body.password(), ip);
            audit.record(request, "auth.login", principal.actor(), true, principal.role());
            return ResponseEntity.ok(ApiResponse.ok(toAuthResponse(principal)));
        } catch (RuntimeException ex) {
            audit.record(request, "auth.login", body.username() != null ? body.username() : "token", false,
                    ex.getMessage());
            throw ex;
        }
    }

    // ------------------------------------------------------------------ nhat ky & khoa he thong

    @GetMapping("/audit")
    @Operation(summary = "Nhat ky cac thay doi gan day")
    public ResponseEntity<ApiResponse<List<AuditService.Entry>>> audit(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "system", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(audit.recent(80)));
    }

    @GetMapping("/settings")
    @Operation(summary = "Tinh trang cac khoa, khong kem gia tri")
    public ResponseEntity<ApiResponse<Map<String, Object>>> settings(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "system", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(Map.of(
                "items", settings.status(),
                "writable", adminAuth.isWritableConfigured())));
    }

    @PostMapping("/settings")
    @Operation(summary = "Dat hoac xoa mot khoa")
    public ResponseEntity<ApiResponse<Map<String, Object>>> saveSetting(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody Map<String, String> body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "system", "edit", request);

        String name = body.get("name");
        if (name == null || name.isBlank()) {
            throw new IllegalArgumentException("Thiếu tên khoá cần đặt.");
        }
        String value = body.get("value");
        try {
            settings.put(name, value);
            audit.record(request, value == null || value.isBlank() ? "setting.clear" : "setting.set",
                    name, true, actor.actor());
        } catch (RuntimeException ex) {
            audit.record(request, "setting.set", name, false, actor.actor() + ": " + ex.getMessage());
            throw ex;
        }

        return ResponseEntity.ok(ApiResponse.ok(Map.of(
                "items", settings.status(),
                "writable", true)));
    }

    // ------------------------------------------------------------------ nguon phim

    @GetMapping("/sources")
    @Operation(summary = "Danh sach nguon tu them")
    public ResponseEntity<ApiResponse<Map<String, Object>>> list(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "streaming", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(Map.of(
                "items", sources.all(),
                "writable", adminAuth.isWritableConfigured())));
    }

    @PostMapping("/sources")
    @Operation(summary = "Them hoac cap nhat mot nguon")
    public ResponseEntity<ApiResponse<CustomSource>> save(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @Valid @RequestBody CustomSource source,
            HttpServletRequest request) {
        String action = sources.find(source.id()).isPresent() ? "edit" : "create";
        AdminPrincipal actor = authorise(token, session, "streaming", action, request);
        try {
            CustomSource saved = sources.save(source);
            audit.record(request, "source.save", source.id(), true,
                    actor.actor() + ": " + (source.enabled() ? "đang bật" : "đang tắt"));
            return ResponseEntity.ok(ApiResponse.ok(saved));
        } catch (RuntimeException ex) {
            audit.record(request, "source.save", source.id(), false, actor.actor() + ": " + ex.getMessage());
            throw ex;
        }
    }

    @PostMapping("/sources/probe")
    @Operation(summary = "Goi thu mot nguon truoc khi luu")
    public ResponseEntity<?> probe(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @Valid @RequestBody CustomSource source,
            HttpServletRequest request) {
        authorise(token, session, "streaming", "view", request);
        try {
            return ResponseEntity.ok(ApiResponse.ok(Map.of("message", sources.probe(source))));
        } catch (RuntimeException ex) {
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                    .body(ApiError.of(502, "SOURCE_PROBE_FAILED",
                            "Không gọi được: " + rootMessage(ex), request.getRequestURI()));
        }
    }

    @DeleteMapping("/sources/{id}")
    @Operation(summary = "Xoa mot nguon")
    public ResponseEntity<ApiResponse<List<CustomSource>>> remove(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        authorise(token, session, "streaming", "delete", request);
        if (!sources.remove(id)) {
            audit.record(request, "source.delete", id, false, "không có máy chủ này");
            throw new ResourceNotFoundException("SOURCE_NOT_FOUND", "Không có máy chủ '" + id + "'");
        }
        audit.record(request, "source.delete", id, true, null);
        return ResponseEntity.ok(ApiResponse.ok(sources.all()));
    }

    // ------------------------------------------------------------------ cau hinh giao dien & thong bao

    @GetMapping("/site-config")
    @Operation(summary = "Doc cau hinh giao dien, logo, thong bao va bao tri")
    public ResponseEntity<ApiResponse<SiteConfig>> getSiteConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "studio", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(adminState.siteConfig()));
    }

    @PostMapping("/site-config")
    @Operation(summary = "Cap nhat giao dien, logo, thong bao va bao tri")
    public ResponseEntity<ApiResponse<SiteConfig>> saveSiteConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody SiteConfig body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "studio", "edit", request);
        SiteConfig saved = adminState.updateSiteConfig(body);
        audit.record(request, "site.save", actor.actor(), true, saved.siteName());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    // ------------------------------------------------------------------ quan ly quang cao (Ads Manager)

    @GetMapping("/ads")
    @Operation(summary = "Danh sach quang cao va cong tac tong")
    public ResponseEntity<ApiResponse<AdsBundle>> listAds(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "ads", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(adminState.adminAdsBundle()));
    }

    @PostMapping("/ads")
    @Operation(summary = "Them hoac sua mot quang cao")
    public ResponseEntity<ApiResponse<AdItem>> saveAd(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AdInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "ads",
                (body.id() == null || body.id().isBlank()) ? "create" : "edit", request);
        AdItem saved = adminState.saveAd(body);
        audit.record(request, "ad.save", saved.id(), true,
                actor.actor() + ": " + saved.placement() + " (" + saved.title() + ")");
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PostMapping("/ads/config")
    @Operation(summary = "Cap nhat cong tac tong quang cao, VIP va pre-roll")
    public ResponseEntity<ApiResponse<AdsConfig>> saveAdsConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AdsConfig body,
            HttpServletRequest request) {
        authorise(token, session, "ads", "edit", request);
        AdsConfig saved = adminState.updateAdsConfig(body);
        audit.record(request, "ads.config", "master", true,
                "master=" + saved.masterEnabled() + ", vipHide=" + saved.hideForVip());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/ads/{id}")
    @Operation(summary = "Xoa mot quang cao")
    public ResponseEntity<ApiResponse<Void>> deleteAd(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        authorise(token, session, "ads", "delete", request);
        if (!adminState.deleteAd(id)) {
            throw new ResourceNotFoundException("AD_NOT_FOUND", "Không tìm thấy quảng cáo '" + id + "'");
        }
        audit.record(request, "ad.delete", id, true, null);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    // ------------------------------------------------------------------ nguoi dung, phan quyen & thong bao

    @GetMapping("/users")
    @Operation(summary = "Danh sach nhan su RBAC, thanh vien VIP/ban va thong bao")
    public ResponseEntity<ApiResponse<UsersPayload>> users(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "users", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(adminState.usersPayload()));
    }

    @PostMapping("/users/staff")
    @Operation(summary = "Them hoac cap nhat nhan su phan quyen (chi SuperAdmin)")
    public ResponseEntity<ApiResponse<com.rapphim.warehouse.service.admin.AdminAuthModels.StaffView>> saveStaff(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody StaffInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "system", "edit", request);
        var saved = adminAuth.saveStaff(new StaffSaveInput(
                null, body.username(), body.displayName(), body.role(), body.password(), body.enabled(), null),
                actor.actor(), actor.role());
        audit.record(request, "staff.save", saved.username(), true, saved.role());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/users/staff/{id}")
    @Operation(summary = "Xoa tai khoan nhan su (chi SuperAdmin)")
    public ResponseEntity<ApiResponse<Void>> deleteStaff(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        AdminPrincipal actor = authorise(token, session, "system", "delete", request);
        if (!adminAuth.deleteStaff(id, actor.actor(), actor.role())) {
            throw new ResourceNotFoundException("STAFF_NOT_FOUND", "Không tìm thấy nhân sự.");
        }
        audit.record(request, "staff.delete", id, true, null);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/users/members")
    @Operation(summary = "Cap nhat ho so thanh vien (VIP / khoa tai khoan)")
    public ResponseEntity<ApiResponse<UserRecord>> saveMember(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody UserRecord body,
            HttpServletRequest request) {
        authorise(token, session, "users", "edit", request);
        UserRecord saved = adminState.saveMember(body);
        audit.record(request, "member.save", saved.id(), true, "tier=" + saved.tier() + ", banned=" + saved.banned());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/users/members/{id}")
    @Operation(summary = "Xoa ho so thanh vien")
    public ResponseEntity<ApiResponse<Void>> deleteMember(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        authorise(token, session, "users", "delete", request);
        if (!adminState.deleteMember(id)) {
            throw new ResourceNotFoundException("MEMBER_NOT_FOUND", "Không tìm thấy thành viên.");
        }
        audit.record(request, "member.delete", id, true, null);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/users/notices")
    @Operation(summary = "Gui thong bao he thong toi nguoi xem")
    public ResponseEntity<ApiResponse<SystemNotice>> addNotice(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody NoticeBody body,
            HttpServletRequest request) {
        authorise(token, session, "users", "create", request);
        SystemNotice saved = adminState.addNotice(body.title(), body.message(), body.target());
        audit.record(request, "notice.send", saved.id(), true, saved.title());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/users/notices/{id}")
    @Operation(summary = "Xoa thong bao he thong")
    public ResponseEntity<ApiResponse<Void>> deleteNotice(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        authorise(token, session, "users", "delete", request);
        if (!adminState.deleteNotice(id)) {
            throw new ResourceNotFoundException("NOTICE_NOT_FOUND", "Không tìm thấy thông báo.");
        }
        audit.record(request, "notice.delete", id, true, null);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    // ------------------------------------------------------------------ phim, kho rieng & crawl/cache

    @GetMapping("/movies/overrides")
    @Operation(summary = "Danh sach ghi de phim (ghim, an, nhan, thong bao)")
    public ResponseEntity<ApiResponse<List<MovieOverride>>> movieOverrides(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "movies", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(adminState.movieOverrides()));
    }

    @PostMapping("/movies/overrides")
    @Operation(summary = "Ghim, an hoac sua thong tin hien thi phim")
    public ResponseEntity<ApiResponse<MovieOverride>> saveMovieOverride(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody MovieOverrideInput body,
            HttpServletRequest request) {
        authorise(token, session, "movies", "edit", request);
        MovieOverride saved = adminState.saveMovieOverride(body);
        audit.record(request, "movie.override", saved.key(), true,
                "hidden=" + saved.hidden() + ", featured=" + saved.featured());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/movies/overrides/{key}")
    @Operation(summary = "Bo ghi de cua mot phim")
    public ResponseEntity<ApiResponse<Void>> deleteMovieOverride(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String key,
            HttpServletRequest request) {
        authorise(token, session, "movies", "delete", request);
        if (!adminState.deleteMovieOverride(key)) {
            throw new ResourceNotFoundException("OVERRIDE_NOT_FOUND", "Không tìm thấy cấu hình phim.");
        }
        audit.record(request, "movie.override.delete", key, true, null);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/crawl")
    @Operation(summary = "Trang thai crawl & dong bo cache")
    public ResponseEntity<ApiResponse<CrawlConfig>> crawlStatus(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authorise(token, session, "streaming", "view", request);
        return ResponseEntity.ok(ApiResponse.ok(adminState.crawlConfig()));
    }

    @PostMapping("/crawl/config")
    @Operation(summary = "Luu cau hinh dong bo tu dong")
    public ResponseEntity<ApiResponse<CrawlConfig>> saveCrawlConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody CrawlConfigInput body,
            HttpServletRequest request) {
        authorise(token, session, "streaming", "edit", request);
        CrawlConfig saved = adminState.updateCrawlConfig(body);
        audit.record(request, "crawl.config", "auto", true, "enabled=" + saved.autoSyncEnabled());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PostMapping("/crawl/run")
    @Operation(summary = "Chay crawl/nap truoc cache tu nguon phim")
    public ResponseEntity<ApiResponse<CrawlConfig>> runCrawl(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody CrawlRunBody body,
            HttpServletRequest request) {
        authorise(token, session, "streaming", "create", request);
        CrawlConfig result = adminState.runCrawlSync(
                body.provider(),
                body.pages() != null ? body.pages() : 1,
                body.slug(),
                Boolean.TRUE.equals(body.clearCacheFirst()));
        audit.record(request, "crawl.run", body.provider() != null ? body.provider() : "kkphim",
                true, result.lastSummary());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    @PostMapping("/cache/purge")
    @Operation(summary = "Xoa cache Caffeine ngay lap tuc")
    public ResponseEntity<ApiResponse<Map<String, Object>>> purgeCache(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) Map<String, String> body,
            HttpServletRequest request) {
        authorise(token, session, "streaming", "edit", request);
        String cacheName = body != null ? body.get("cacheName") : "all";
        List<String> cleared = adminState.purgeCache(cacheName);
        audit.record(request, "cache.purge", cacheName == null ? "all" : cacheName, true,
                String.join(",", cleared));
        return ResponseEntity.ok(ApiResponse.ok(Map.of("cleared", cleared)));
    }

    // ------------------------------------------------------------------ helpers

    private AdminPrincipal authorise(String token, String session, String module, String action, HttpServletRequest request) {
        return adminAuth.verifyTokenOrSession(token, session, module, action, clientIp(request));
    }

    private AdminAuthResponse toAuthResponse(AdminPrincipal principal) {
        return new AdminAuthResponse(
                principal.actor(),
                principal.displayName(),
                AdminAuthService.toLegacyRole(principal.role()),
                principal.role(),
                principal.permissions(),
                adminAuth.adminSlug(),
                principal.sessionToken()
        );
    }

    private static String clientIp(HttpServletRequest request) {
        return com.rapphim.warehouse.common.ClientIpResolver.resolve(request);
    }

    private String rootMessage(Throwable error) {
        Throwable current = error;
        while (current.getCause() != null && current.getCause() != current) {
            current = current.getCause();
        }
        return current.getMessage() == null ? current.getClass().getSimpleName() : current.getMessage();
    }

    public record AdminAuthResponse(
            String actor, String displayName, String role, String canonicalRole,
            Map<String, Map<String, Boolean>> permissions, String adminSlug, String sessionToken
    ) {}
    public record SetupBody(String username, String password, String displayName) {}
    public record LoginBody(String token, String username, String password) {}
    public record NoticeBody(String title, String message, String target) {}
    public record CrawlRunBody(String provider, Integer pages, String slug, Boolean clearCacheFirst) {}
}
