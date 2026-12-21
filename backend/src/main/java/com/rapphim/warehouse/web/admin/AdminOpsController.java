package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.AnalyticsOverview;
import com.rapphim.warehouse.service.admin.AdminAnalyticsService;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.AdContract;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.AdContractInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.Giftcode;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.GiftcodeCreateInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.GiftcodeToggleInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.MonetizationOverview;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.PaymentTransaction;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.TransactionCreateInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.TransactionPatchInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.VipPlan;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.VipPlanInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationService;
import com.rapphim.warehouse.service.admin.AdminOpsModels.BackupRestoreResult;
import com.rapphim.warehouse.service.admin.AdminOpsModels.CronJobState;
import com.rapphim.warehouse.service.admin.AdminOpsModels.CronUpdateInput;
import com.rapphim.warehouse.service.admin.AdminOpsModels.FirewallConfig;
import com.rapphim.warehouse.service.admin.AdminOpsModels.OpsOverview;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SeoConfig;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigInput;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigView;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpTestInput;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.web.FirewallFilter;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Pattern;

/**
 * REST API quan tri v2 cho Phan tich/Thong ke ({@code overview}),
 * Goi VIP & Doanh thu ({@code users}) va SEO/Tuong lua/Cron/SMTP/Backup ({@code system}).
 */
@RestController
@RequestMapping("/api/v1/admin/v2")
@Tag(name = "Analytics, Monetization & Ops v2", description = "Thong ke, VIP/Giftcode, SEO, Tuong lua, Cron va Backup")
public class AdminOpsController {

    private static final Pattern SMTP_TEST_EMAIL_PATTERN =
            Pattern.compile("^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}$");

    private final AdminAuthService adminAuth;
    private final AdminAnalyticsService analyticsService;
    private final AdminMonetizationService monetizationService;
    private final AdminOpsService opsService;
    private final ObjectProvider<FirewallFilter> firewallFilterProvider;
    private final AuditService audit;

    public AdminOpsController(AdminAuthService adminAuth,
                              AdminAnalyticsService analyticsService,
                              AdminMonetizationService monetizationService,
                              AdminOpsService opsService,
                              ObjectProvider<FirewallFilter> firewallFilterProvider,
                              AuditService audit) {
        this.adminAuth = adminAuth;
        this.analyticsService = analyticsService;
        this.monetizationService = monetizationService;
        this.opsService = opsService;
        this.firewallFilterProvider = firewallFilterProvider;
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

    // ------------------------------------------------------------------ Analytics (RBAC: overview)

    @GetMapping("/analytics/overview")
    @Operation(summary = "Tong quan luot truy cap, CCU, JVM, Phim, Nguoi dung va Quang cao")
    public ResponseEntity<ApiResponse<AnalyticsOverview>> analyticsOverview(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(defaultValue = "7d") String period,
            HttpServletRequest req) {
        authorise(token, session, "overview", "view", req);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(analyticsService.getOverview(period)));
    }

    @GetMapping("/analytics/export.csv")
    @Operation(summary = "Xuat bao cao thong ke CSV co BOM UTF-8 va chan CSV injection")
    public ResponseEntity<byte[]> exportAnalyticsCsv(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(defaultValue = "7d") String period,
            HttpServletRequest req) {
        authorise(token, session, "overview", "view", req);
        byte[] csvBytes = analyticsService.exportCsv(period).getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"rapphim-analytics.csv\"")
                .contentType(MediaType.parseMediaType("text/csv; charset=UTF-8"))
                .body(csvBytes);
    }

    @PostMapping("/analytics/reset")
    @Operation(summary = "Dat lai toan bo so lieu thong ke truy cap va luot xem phim ve 0")
    public ResponseEntity<ApiResponse<AnalyticsOverview>> resetAnalytics(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(defaultValue = "7d") String period,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "overview", "delete", req);
        analyticsService.resetAllAnalytics();
        audit.record(req, "analytics.reset", actor.actor(), true, "period=" + period);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(analyticsService.getOverview(period)));
    }

    // ------------------------------------------------------------------ Monetization (RBAC: users)

    @GetMapping("/monetization/overview")
    @Operation(summary = "Tong quan goi VIP, ma qua tang, giao dich va hop dong quang cao")
    public ResponseEntity<ApiResponse<MonetizationOverview>> monetizationOverview(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req) {
        authorise(token, session, "users", "view", req);
        return ResponseEntity.ok(ApiResponse.ok(monetizationService.getOverview()));
    }

    @PostMapping("/monetization/plans")
    @Operation(summary = "Tao hoac cap nhat goi VIP")
    public ResponseEntity<ApiResponse<VipPlan>> savePlan(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody VipPlanInput body,
            HttpServletRequest req) {
        boolean isEdit = body != null && (monetizationService.planExists(body.id()) || monetizationService.planExists(body.code()));
        AdminPrincipal actor = authorise(token, session, "users", isEdit ? "edit" : "create", req);
        VipPlan saved = monetizationService.savePlan(body);
        audit.record(req, "monetization.plan.save", saved.code(), true, actor.actor() + ": " + saved.priceVnd());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/monetization/plans/{id}")
    @Operation(summary = "Xoa mot goi VIP")
    public ResponseEntity<ApiResponse<Void>> deletePlan(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "users", "delete", req);
        if (!monetizationService.deletePlan(id)) {
            throw new ResourceNotFoundException("PLAN_NOT_FOUND", "Không tìm thấy gói VIP.");
        }
        audit.record(req, "monetization.plan.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/monetization/giftcodes")
    @Operation(summary = "Tao 1 den 20 ma qua tang VIP")
    public ResponseEntity<ApiResponse<List<Giftcode>>> createGiftcodes(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody GiftcodeCreateInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "users", "create", req);
        List<Giftcode> created = monetizationService.createGiftcodes(body, actor.actor());
        audit.record(req, "monetization.giftcode.create", actor.actor(), true, "count=" + created.size());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @PatchMapping("/monetization/giftcodes/{id}")
    @Operation(summary = "Bat hoac tat trang thai hoat dong cua mot ma qua tang")
    public ResponseEntity<ApiResponse<Giftcode>> toggleGiftcode(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            @RequestBody(required = false) GiftcodeToggleInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "users", "edit", req);
        Giftcode updated = monetizationService.toggleGiftcode(id, body != null ? body.active() : null);
        audit.record(req, "monetization.giftcode.toggle", updated.code(), true,
                actor.actor() + ": active=" + updated.active());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/monetization/giftcodes/{id}")
    @Operation(summary = "Xoa mot ma qua tang")
    public ResponseEntity<ApiResponse<Void>> deleteGiftcode(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "users", "delete", req);
        if (!monetizationService.deleteGiftcode(id)) {
            throw new ResourceNotFoundException("GIFTCODE_NOT_FOUND", "Không tìm thấy mã quà tặng.");
        }
        audit.record(req, "monetization.giftcode.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/monetization/transactions")
    @Operation(summary = "Tao giao dich VIP thu cong hoac ghi nhan don moi")
    public ResponseEntity<ApiResponse<PaymentTransaction>> createTransaction(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody TransactionCreateInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "users", "create", req);
        PaymentTransaction created = monetizationService.createTransaction(body, actor.actor());
        audit.record(req, "monetization.tx.create", created.id(), true,
                created.userShortId() + ":" + created.status());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @PatchMapping("/monetization/transactions/{id}")
    @Operation(summary = "Duyet hoac cap nhat trang thai giao dich VIP")
    public ResponseEntity<ApiResponse<PaymentTransaction>> patchTransaction(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            @RequestBody TransactionPatchInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "users", "edit", req);
        PaymentTransaction updated = monetizationService.updateTransactionStatus(
                id, body != null ? body.status() : null, actor.actor(), body != null ? body.note() : null);
        audit.record(req, "monetization.tx.patch", updated.id(), true,
                actor.actor() + ": status=" + updated.status());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/monetization/contracts")
    @Operation(summary = "Tao hoac cap nhat hop dong quang cao")
    public ResponseEntity<ApiResponse<AdContract>> saveContract(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AdContractInput body,
            HttpServletRequest req) {
        boolean isEdit = body != null && monetizationService.contractExists(body.id());
        AdminPrincipal actor = authorise(token, session, "users", isEdit ? "edit" : "create", req);
        AdContract saved = monetizationService.saveContract(body);
        audit.record(req, "monetization.contract.save", saved.id(), true,
                actor.actor() + ": " + saved.partnerName());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/monetization/contracts/{id}")
    @Operation(summary = "Xoa mot hop dong quang cao")
    public ResponseEntity<ApiResponse<Void>> deleteContract(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "users", "delete", req);
        if (!monetizationService.deleteContract(id)) {
            throw new ResourceNotFoundException("CONTRACT_NOT_FOUND", "Không tìm thấy hợp đồng.");
        }
        audit.record(req, "monetization.contract.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    // ------------------------------------------------------------------ Ops, SEO, Firewall, Crons, SMTP & Backup (RBAC: system)

    @GetMapping("/ops/overview")
    @Operation(summary = "Tong quan SEO, Tuong lua, Cron jobs, SMTP (an mat khau) va tep sao luu")
    public ResponseEntity<ApiResponse<OpsOverview>> opsOverview(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req) {
        authorise(token, session, "system", "view", req);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(opsService.getOverview()));
    }

    @RequestMapping(path = "/ops/seo", method = {RequestMethod.PUT, RequestMethod.POST})
    @Operation(summary = "Cap nhat cau hinh SEO, robots.txt va extra sitemap URLs")
    public ResponseEntity<ApiResponse<SeoConfig>> saveSeo(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody SeoConfig body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "system", "edit", req);
        SeoConfig saved = opsService.updateSeoConfig(body);
        audit.record(req, "ops.seo.save", actor.actor(), true, saved.canonicalBaseUrl());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @RequestMapping(path = "/ops/firewall", method = {RequestMethod.PUT, RequestMethod.POST})
    @Operation(summary = "Cap nhat cau hinh tuong lua, rate-limit, geo-block va anti-hotlink")
    public ResponseEntity<ApiResponse<FirewallConfig>> saveFirewall(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody FirewallConfig body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "system", "edit", req);
        FirewallConfig saved = opsService.updateFirewallConfig(body);
        FirewallFilter filter = firewallFilterProvider != null ? firewallFilterProvider.getIfAvailable() : null;
        if (filter != null) filter.resetRateLimits();
        audit.record(req, "ops.firewall.save", actor.actor(), true,
                "rate=" + saved.rateLimitEnabled() + ", max=" + saved.maxReqPerMin() + ", uam=" + saved.underAttackMode());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @RequestMapping(path = "/ops/smtp", method = {RequestMethod.PUT, RequestMethod.POST})
    @Operation(summary = "Cap nhat cau hinh may chu gui mail SMTP (khong bao gio tra nguoc mat khau)")
    public ResponseEntity<ApiResponse<SmtpConfigView>> saveSmtp(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody SmtpConfigInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "system", "edit", req);
        SmtpConfigView saved = opsService.updateSmtpConfig(body);
        // Khong ghi mat khau SMTP vao audit log
        audit.record(req, "ops.smtp.save", actor.actor(), true,
                "enabled=" + saved.enabled() + ", host=" + saved.host() + ", passSet=" + saved.passwordSet());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PostMapping("/ops/smtp/test")
    @Operation(summary = "Gui email kiem tra ket noi SMTP da cau hinh")
    public ResponseEntity<ApiResponse<Map<String, Object>>> testSmtp(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) SmtpTestInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "system", "edit", req);
        String rawEmail = body != null && body.toEmail() != null ? body.toEmail().trim() : "";
        String cleanEmail = rawEmail.toLowerCase(Locale.ROOT);
        if (cleanEmail.isEmpty() || cleanEmail.length() > 160 || !SMTP_TEST_EMAIL_PATTERN.matcher(cleanEmail).matches()) {
            throw new IllegalArgumentException("Email nhận thử không hợp lệ.");
        }
        if (!opsService.isSmtpConfiguredAndEnabled()) {
            throw new IllegalArgumentException(
                    "Hệ thống gửi email SMTP chưa được cấu hình đầy đủ hoặc đang tắt. Vui lòng lưu cấu hình SMTP trước khi gửi thử.");
        }
        try {
            opsService.sendSmtpMail(
                    cleanEmail,
                    "[VuaPhim] Kiểm tra kết nối SMTP",
                    "Xin chào,\n\nĐây là email kiểm tra cấu hình SMTP cho tính năng Quên mật khẩu (OTP) và cảnh báo hệ thống trên VuaPhim.\nNếu bạn nhận được email này, máy chủ gửi thư đã hoạt động bình thường."
            );
        } catch (IllegalStateException ex) {
            audit.record(req, "ops.smtp.test", actor.actor(), false, "to=" + cleanEmail);
            throw new IllegalArgumentException(ex.getMessage(), ex);
        }
        audit.record(req, "ops.smtp.test", actor.actor(), true, "to=" + cleanEmail);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("sent", true, "toEmail", cleanEmail)));
    }

    @PostMapping("/ops/crons/{id}/run")
    @Operation(summary = "Kich hoat chay thu cong mot tac vu Cron ngay lap tuc")
    public ResponseEntity<ApiResponse<CronJobState>> runCron(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "system", "create", req);
        CronJobState result = opsService.runCronNow(id);
        audit.record(req, "ops.cron.run", result.id(), "ok".equals(result.lastStatus()),
                actor.actor() + ": " + result.lastSummary());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    @PatchMapping("/ops/crons/{id}")
    @Operation(summary = "Bat/tat hoac thay doi chu ky phut cua mot tac vu Cron")
    public ResponseEntity<ApiResponse<CronJobState>> patchCron(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            @RequestBody CronUpdateInput body,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "system", "edit", req);
        CronJobState updated = opsService.updateCron(id, body);
        audit.record(req, "ops.cron.patch", updated.id(), true,
                actor.actor() + ": enabled=" + updated.enabled() + ", every=" + updated.intervalMinutes() + "m");
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @GetMapping("/ops/backup/export.zip")
    @Operation(summary = "Tai xuong ban sao luu ZIP cac tep cau hinh JSON an toan (khong gom secret)")
    public void exportBackupZip(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req,
            HttpServletResponse resp) throws IOException {
        AdminPrincipal actor = authorise(token, session, "system", "edit", req);
        resp.setStatus(HttpServletResponse.SC_OK);
        resp.setContentType("application/zip");
        resp.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
        resp.setHeader(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"rapphim-backup.zip\"");
        opsService.exportBackupZip(resp.getOutputStream());
        audit.record(req, "ops.backup.export", actor.actor(), true, null);
    }

    @PostMapping(value = "/ops/backup/restore", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Khoi phuc cau hinh tu tep sao luu ZIP kem kiem tra Zip-Slip va JSON hop le")
    public ResponseEntity<ApiResponse<BackupRestoreResult>> restoreBackupZip(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam("file") MultipartFile file,
            HttpServletRequest req) throws IOException {
        AdminPrincipal actor = authorise(token, session, "system", "edit", req);
        BackupRestoreResult result = opsService.restoreBackupZip(file);
        audit.record(req, "ops.backup.restore", actor.actor(), true,
                "files=" + result.fileCount() + ", bytes=" + result.totalBytes());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    private AdminPrincipal authorise(String token, String session, String module, String action,
                                     HttpServletRequest req) {
        return adminAuth.verifyTokenOrSession(token, session, module, action, clientIp(req));
    }

    private static String clientIp(HttpServletRequest req) {
        return com.rapphim.warehouse.common.ClientIpResolver.resolve(req);
    }
}
