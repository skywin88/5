package com.rapphim.warehouse.adult.web;

import com.rapphim.warehouse.adult.config.AdultInfraHealthService;
import com.rapphim.warehouse.adult.config.AdultInfraHealthService.AdultInfraHealth;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.AdminPayoutEditInput;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.AdminPayoutLedgerItemView;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.LedgerCreateInput;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.PayoutLedgerSummaryView;
import com.rapphim.warehouse.adult.model.AdultDomainModels;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultAuditRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultReportRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BannedTermRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BlockedHashRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ContributorLedgerRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.CropBox;
import com.rapphim.warehouse.adult.model.AdultDomainModels.DirectMessageRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.TakedownRequestRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.moderation.AdultModerationService;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.AdminVideoCreateInput;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.AdminVideoPatchInput;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.AdultDashboardView;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.AdultVideoDetailView;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.BulkRegenerateResult;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.EmergencyTakedownResult;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.PreviewBackfillInput;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.PreviewBackfillStatus;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.ReviewPlaylistView;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService.R2ScheduleConfig;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService.R2SchedulePatch;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService.R2SyncStatus;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.PayoutChannelsConfig;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.PayoutChannelsPatch;
import com.rapphim.warehouse.adult.social.SocialService;
import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.AdminUsersService.ViewerProfileExtras;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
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
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Quan tri ha tang, cau hinh, kiem duyet noi dung, KYC va dong bo R2 phan he Phim 18+ (/phim18).
 * Bao ve boi RBAC module {@code adult}.
 */
@RestController
@RequestMapping("/api/v1/admin/v2/adult")
@Tag(name = "Adult 18+ Admin", description = "Quan tri ha tang, cau hinh va kiem duyet phan he Phim 18+")
public class AdminAdultController {

    private final AdminAuthService adminAuth;
    private final AdultInfraHealthService healthService;
    private final AdultSettingsService settingsService;
    private final AuditService audit;
    private final AdultModerationService moderationService;
    private final AdultR2SyncService r2SyncService;
    private final AdultLeaderboardService leaderboardService;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdultWarehouseStore> adultStoreProvider;
    private final ObjectProvider<SocialService> socialServiceProvider;

    private static final Set<String> LEDGER_ALLOWED_ROLES = Set.of(
            "finance", "super_admin", "superadmin"
    );

    public AdminAdultController(
            AdminAuthService adminAuth,
            AdultInfraHealthService healthService,
            AdultSettingsService settingsService,
            AuditService audit
    ) {
        this(adminAuth, healthService, settingsService, audit, null, null, null, null, null, null, null);
    }

    public AdminAdultController(
            AdminAuthService adminAuth,
            AdultInfraHealthService healthService,
            AdultSettingsService settingsService,
            AuditService audit,
            AdultModerationService moderationService,
            AdultR2SyncService r2SyncService
    ) {
        this(adminAuth, healthService, settingsService, audit, moderationService, r2SyncService, null, null, null, null, null);
    }

    public AdminAdultController(
            AdminAuthService adminAuth,
            AdultInfraHealthService healthService,
            AdultSettingsService settingsService,
            AuditService audit,
            AdultModerationService moderationService,
            AdultR2SyncService r2SyncService,
            AdultLeaderboardService leaderboardService
    ) {
        this(adminAuth, healthService, settingsService, audit, moderationService, r2SyncService, leaderboardService,
                null, null, null, null);
    }

    @Autowired
    public AdminAdultController(
            AdminAuthService adminAuth,
            AdultInfraHealthService healthService,
            AdultSettingsService settingsService,
            AuditService audit,
            AdultModerationService moderationService,
            AdultR2SyncService r2SyncService,
            AdultLeaderboardService leaderboardService,
            @Lazy ObjectProvider<ViewerAuthService> viewerAuthProvider,
            @Lazy ObjectProvider<AdminUsersService> adminUsersProvider,
            @Lazy ObjectProvider<AdultWarehouseStore> adultStoreProvider,
            @Lazy ObjectProvider<SocialService> socialServiceProvider
    ) {
        this.adminAuth = adminAuth;
        this.healthService = healthService;
        this.settingsService = settingsService;
        this.audit = audit;
        this.moderationService = moderationService;
        this.r2SyncService = r2SyncService;
        this.leaderboardService = leaderboardService;
        this.viewerAuthProvider = viewerAuthProvider;
        this.adminUsersProvider = adminUsersProvider;
        this.adultStoreProvider = adultStoreProvider;
        this.socialServiceProvider = socialServiceProvider;
    }

    public record ModerationDecisionInput(String reason, String notes) {}

    public record ApproveApplicationInput(Boolean trusted) {}

    public record BlockedHashInput(String sha256, String sha256Hash, String reason) {
        String resolvedSha() {
            return (sha256 != null && !sha256.isBlank()) ? sha256 : sha256Hash;
        }
    }

    public record BannedTermInput(String term, String matchMode, String severity) {}

    public record CategorySaveInput(String slug, String name, String description, Integer sortOrder, Boolean enabled) {}

    public record StatusPatchInput(String status) {}

    public record BulkPreviewRegenerateInput(List<Long> videoIds) {}

    @ExceptionHandler(ForbiddenRoleException.class)
    public ResponseEntity<ApiError> handleForbiddenRole(ForbiddenRoleException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .cacheControl(CacheControl.noStore())
                .body(ApiError.of(403, "FORBIDDEN", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(AdminRateLimitException.class)
    public ResponseEntity<ApiError> handleAdminRateLimit(AdminRateLimitException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .cacheControl(CacheControl.noStore())
                .body(ApiError.of(429, "TOO_MANY_ATTEMPTS", ex.getMessage(), request.getRequestURI()));
    }

    @GetMapping("/status")
    @Operation(summary = "Kiem tra trang thai ha tang PostgreSQL, Redis va Cloudflare R2 cho phan he 18+")
    public ResponseEntity<ApiResponse<AdultInfraHealth>> status(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(healthService.health()));
    }

    @GetMapping("/settings")
    @Operation(summary = "Doc toan bo cau hinh phan he Phim 18+")
    public ResponseEntity<ApiResponse<AdultSettings>> getSettings(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(settingsService.getSettings()));
    }

    @PutMapping("/settings")
    @Operation(summary = "Cap nhat cau hinh phan he Phim 18+ (bat/tat tinh nang, che do duyet, nguong xep hang)")
    public ResponseEntity<ApiResponse<AdultSettings>> updateSettings(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AdultSettingsPatch body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        if (body != null) {
            AdultSettings existing = settingsService.getSettings();
            boolean touchesPayout =
                    (body.rpmVnd() != null && !body.rpmVnd().equals(existing.rpmVnd()))
                    || (body.minPayoutVnd() != null && !body.minPayoutVnd().equals(existing.minPayoutVnd()))
                    || (body.payoutEnabled() != null && !body.payoutEnabled().equals(existing.payoutEnabled()))
                    || (body.payoutNotice() != null && !body.payoutNotice().trim().equals(existing.payoutNotice()))
                    || (body.enabledEwallets() != null && !body.enabledEwallets().equals(existing.enabledEwallets()))
                    || (body.banks() != null && !body.banks().equals(existing.banks()))
                    || (body.cryptoChannels() != null && !body.cryptoChannels().equals(existing.cryptoChannels()))
                    || (body.cryptoVndRate() != null && !body.cryptoVndRate().equals(existing.cryptoVndRate()));
            if (touchesPayout) {
                requireLedgerRole(actor);
            }
        }
        try {
            AdultSettings updated = settingsService.updateSettings(body);
            audit.record(request, "adult.settings.update", "adult-settings", true,
                    actor.actor() + ": enabled=" + updated.enabled() + ", approvalMode=" + updated.approvalMode());
            return ResponseEntity.ok(ApiResponse.ok(updated));
        } catch (RuntimeException ex) {
            audit.record(request, "adult.settings.update", "adult-settings", false, ex.getMessage());
            throw ex;
        }
    }

    // ------------------------------------------------------------------ Dashboard & Video Moderation

    @GetMapping("/dashboard")
    @Operation(summary = "Tong quan so lieu kiem duyet, hang doi worker va an toan /phim18")
    public ResponseEntity<ApiResponse<AdultDashboardView>> dashboard(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.dashboard()));
    }

    @GetMapping("/videos")
    @Operation(summary = "Danh sach video 18+ theo bo loc trang thai, loai va danh muc")
    public ResponseEntity<ApiResponse<PageResponse<AdultVideoRecord>>> listVideos(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "status", required = false) String status,
            @RequestParam(value = "type", required = false) String type,
            @RequestParam(value = "category", required = false) String category,
            @RequestParam(value = "q", required = false) String q,
            @RequestParam(value = "page", defaultValue = "1") int page,
            @RequestParam(value = "size", defaultValue = "20") int size,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listVideos(status, type, category, q, page, size)));
    }

    @PostMapping("/videos")
    @Operation(summary = "Quan tri vien tao va xuat ban truc tiep video (bao gom HENTAI, MOVIE_18, REELS)")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> createVideo(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) AdminVideoCreateInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "create", request);
        AdultVideoRecord created = moderationService.createAdminVideo(body, actor.actor());
        audit.record(request, "adult.video.admin_create", "video:" + created.id(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @PostMapping(value = {"/videos/upload", "/videos"}, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Quan tri vien tai len truc tiep tep video va poster (bao gom HENTAI, MOVIE_18, REELS)")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> uploadVideo(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestPart("video") MultipartFile video,
            @RequestPart(value = "poster", required = false) MultipartFile poster,
            @RequestParam(value = "type", required = false) String type,
            @RequestParam(value = "title", required = false) String title,
            @RequestParam(value = "description", required = false) String description,
            @RequestParam(value = "categorySlug", required = false) String categorySlug,
            @RequestParam(value = "tags", required = false) String tags,
            @RequestParam(value = "autoPublish", required = false, defaultValue = "true") Boolean autoPublish,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "create", request);
        AdultVideoRecord created = moderationService.uploadAdminVideo(
                type, title, description, categorySlug, tags, autoPublish, video, poster, actor.actor());
        audit.record(request, "adult.video.admin_upload", "video:" + created.id(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @GetMapping("/videos/{id}")
    @Operation(summary = "Xem chi tiet video kem lich su duyet va job transcode")
    public ResponseEntity<ApiResponse<AdultVideoDetailView>> getVideo(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.getVideoDetail(id)));
    }

    @PatchMapping("/videos/{id}")
    @Operation(summary = "Cap nhat thong tin hoac trang thai an/hien video")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> patchVideo(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) AdminVideoPatchInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultVideoRecord updated = moderationService.patchVideo(id, body, actor.actor());
        audit.record(request, "adult.video.patch", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping(value = "/videos/{id}/poster", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Thay anh poster cho video 18+")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> replaceVideoPoster(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestPart("poster") MultipartFile poster,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultVideoRecord updated = moderationService.replaceVideoPoster(id, poster, actor.actor());
        audit.record(request, "adult.video.poster_replace", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/videos/{id}")
    @Operation(summary = "Xoa mem hoac xoa vinh vien video va du lieu R2")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteVideo(
            @PathVariable("id") long id,
            @RequestParam(value = "purge", defaultValue = "false") boolean purge,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "delete", request);
        moderationService.deleteVideo(id, purge, actor.actor());
        audit.record(request, purge ? "adult.video.purge" : "adult.video.delete", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "id", id, "purged", purge)));
    }

    @GetMapping({"/videos/{id}/review-playlist", "/videos/{id}/preview-playlist"})
    @Operation(summary = "Lay playlist .m3u8 voi presigned URL 1 gio cho video dang cho duyet")
    public ResponseEntity<ApiResponse<ReviewPlaylistView>> reviewPlaylist(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(moderationService.reviewPlaylist(id)));
    }

    @PostMapping("/videos/{id}/approve")
    @Operation(summary = "Duyet xuat ban video: sao chep len adult-public, ghi movie.json va xoa ngay rawKey")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> approveVideo(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ModerationDecisionInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultVideoRecord published = moderationService.approveVideo(id, actor.actor(), body != null ? body.notes() : "");
        audit.record(request, "adult.video.approve", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(published));
    }

    @PostMapping("/videos/{id}/reject")
    @Operation(summary = "Tu choi video kem ly do")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> rejectVideo(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ModerationDecisionInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultVideoRecord rejected = moderationService.rejectVideo(
                id, actor.actor(), body != null ? body.reason() : "", body != null ? body.notes() : "");
        audit.record(request, "adult.video.reject", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(rejected));
    }

    @PostMapping("/videos/{id}/request-changes")
    @Operation(summary = "Yeu cau nguoi dong gop chinh sua thong tin video")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> requestChanges(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ModerationDecisionInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultVideoRecord updated = moderationService.requestChanges(
                id, actor.actor(), body != null ? body.reason() : "", body != null ? body.notes() : "");
        audit.record(request, "adult.video.request_changes", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/videos/{id}/emergency-takedown")
    @Operation(summary = "Go khan cap video vi pham: xoa R2, chan SHA-256, thu hoi uploader va khoa tai khoan")
    public ResponseEntity<ApiResponse<EmergencyTakedownResult>> emergencyTakedown(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ModerationDecisionInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        EmergencyTakedownResult res = moderationService.emergencyTakedown(
                id, actor.actor(), body != null ? body.reason() : "", request);
        return ResponseEntity.ok(ApiResponse.ok(res));
    }

    @PostMapping("/videos/{id}/retry-job")
    @Operation(summary = "Dua job transcode loi ve hang doi chay lai")
    public ResponseEntity<ApiResponse<AdultTranscodeJobRecord>> retryJob(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultTranscodeJobRecord job = moderationService.retryJob(id, actor.actor());
        audit.record(request, "adult.video.retry_job", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(job));
    }

    @PostMapping("/videos/{id}/preview/regenerate")
    @Operation(summary = "Dua yeu cau tao lai clip xem truoc (PREVIEW_ONLY) cho video")
    public ResponseEntity<ApiResponse<AdultTranscodeJobRecord>> regeneratePreview(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultTranscodeJobRecord job = moderationService.regeneratePreview(id, actor.actor());
        audit.record(request, "adult.video.preview_regenerate", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(job));
    }

    @PostMapping("/videos/preview/bulk-regenerate")
    @Operation(summary = "Tao lai hang loat clip xem truoc cho danh sach videoIds")
    public ResponseEntity<ApiResponse<BulkRegenerateResult>> bulkRegeneratePreviews(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) BulkPreviewRegenerateInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        BulkRegenerateResult result = moderationService.bulkRegeneratePreviews(
                body != null ? body.videoIds() : List.of(), actor.actor());
        audit.record(request, "adult.video.preview_bulk_regenerate", "bulk", true,
                actor.actor() + ": queued=" + result.queuedCount());
        return ResponseEntity.ok(ApiResponse.ok(result));
    }

    @PostMapping(value = "/videos/{id}/preview/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai len thu cong clip xem truoc MP4/WebM <= 5MB cho video")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> uploadPreviewClip(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestPart("file") MultipartFile file,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultVideoRecord updated = moderationService.uploadPreviewClip(id, file, actor.actor());
        audit.record(request, "adult.video.preview_upload", "video:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/previews/backfill")
    @Operation(summary = "Chay backfill tao clip xem truoc theo lo cho video chua co preview")
    public ResponseEntity<ApiResponse<PreviewBackfillStatus>> startPreviewBackfill(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) PreviewBackfillInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        PreviewBackfillStatus status = moderationService.startPreviewBackfill(body, actor.actor());
        audit.record(request, "adult.preview.backfill", "backfill", true,
                actor.actor() + ": enqueued=" + status.enqueuedCount());
        return ResponseEntity.ok(ApiResponse.ok(status));
    }

    @GetMapping("/previews/backfill/status")
    @Operation(summary = "Xem tien do backfill clip xem truoc")
    public ResponseEntity<ApiResponse<PreviewBackfillStatus>> previewBackfillStatus(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.previewBackfillStatus()));
    }

    @PostMapping("/previews/backfill/stop")
    @Operation(summary = "Dung tien trinh backfill clip xem truoc")
    public ResponseEntity<ApiResponse<PreviewBackfillStatus>> stopPreviewBackfill(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        PreviewBackfillStatus status = moderationService.stopPreviewBackfill(actor.actor());
        audit.record(request, "adult.preview.backfill_stop", "backfill", true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(status));
    }

    // ------------------------------------------------------------------ Uploader Apps & KYC

    @GetMapping("/uploader-apps")
    @Operation(summary = "Danh sach ho so dang ky nguoi dong gop")
    public ResponseEntity<ApiResponse<List<UploaderApplicationRecord>>> listUploaderApps(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "status", required = false) String status,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listApplications(status)));
    }

    @PostMapping("/uploader-apps/{id}/approve")
    @Operation(summary = "Duyet ho so nguoi dong gop 18+")
    public ResponseEntity<ApiResponse<UploaderApplicationRecord>> approveUploaderApp(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ApproveApplicationInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        boolean trusted = body != null && Boolean.TRUE.equals(body.trusted());
        UploaderApplicationRecord updated = moderationService.approveApplication(id, trusted, actor.actor());
        audit.record(request, "adult.uploader.approve", "app:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/uploader-apps/{id}/reject")
    @Operation(summary = "Tu choi ho so nguoi dong gop 18+")
    public ResponseEntity<ApiResponse<UploaderApplicationRecord>> rejectUploaderApp(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ModerationDecisionInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        UploaderApplicationRecord updated = moderationService.rejectApplication(
                id, body != null ? body.reason() : "", actor.actor());
        audit.record(request, "adult.uploader.reject", "app:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/uploader-apps/{id}/revoke")
    @Operation(summary = "Thu hoi quyen nguoi dong gop va an toan bo video cua ho")
    public ResponseEntity<ApiResponse<UploaderApplicationRecord>> revokeUploaderApp(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) ModerationDecisionInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        UploaderApplicationRecord updated = moderationService.revokeApplication(
                id, body != null ? body.reason() : "", actor.actor());
        audit.record(request, "adult.uploader.revoke", "app:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @GetMapping({
            "/uploader-apps/{id}/kyc/{docType}",
            "/uploader-applications/{id}/kyc/{docType}",
            "/uploader-apps/{id}/kyc-image"
    })
    @Operation(summary = "Da bo thu thap va luu tru anh CCCD/selfie (tra 410 GONE)")
    public ResponseEntity<ApiError> viewKycDisabled(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.status(HttpStatus.GONE)
                .cacheControl(CacheControl.noStore())
                .body(ApiError.of(410, "KYC_DISABLED", "Hệ thống đã bỏ thu thập ảnh CCCD.", request.getRequestURI()));
    }

    // ------------------------------------------------------------------ Blocked Hashes, Banned Terms & Categories

    @GetMapping("/blocked-hashes")
    @Operation(summary = "Danh sach ma SHA-256 bi chan")
    public ResponseEntity<ApiResponse<List<BlockedHashRecord>>> listBlockedHashes(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listBlockedHashes()));
    }

    @PostMapping("/blocked-hashes")
    @Operation(summary = "Them ma SHA-256 vao danh sach chan")
    public ResponseEntity<ApiResponse<BlockedHashRecord>> addBlockedHash(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) BlockedHashInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "create", request);
        BlockedHashRecord rec = moderationService.addBlockedHash(
                body != null ? body.resolvedSha() : null,
                body != null ? body.reason() : null,
                actor.actor()
        );
        audit.record(request, "adult.blocked_hash.add", rec.sha256Hash(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(rec));
    }

    @DeleteMapping("/blocked-hashes/{sha256}")
    @Operation(summary = "Xoa ma SHA-256 khoi danh sach chan")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteBlockedHash(
            @PathVariable("sha256") String sha256,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "delete", request);
        moderationService.deleteBlockedHash(sha256, actor.actor());
        audit.record(request, "adult.blocked_hash.delete", sha256, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "sha256", sha256)));
    }

    @GetMapping("/banned-terms")
    @Operation(summary = "Danh sach tu khoa cam tu dong gan co")
    public ResponseEntity<ApiResponse<List<BannedTermRecord>>> listBannedTerms(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listBannedTerms()));
    }

    @PostMapping("/banned-terms")
    @Operation(summary = "Them tu khoa cam")
    public ResponseEntity<ApiResponse<BannedTermRecord>> addBannedTerm(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) BannedTermInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "create", request);
        BannedTermRecord rec = moderationService.addBannedTerm(
                body != null ? body.term() : null,
                body != null ? body.matchMode() : null,
                body != null ? body.severity() : null,
                actor.actor()
        );
        audit.record(request, "adult.banned_term.add", rec.term(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(rec));
    }

    @DeleteMapping("/banned-terms/{id}")
    @Operation(summary = "Xoa tu khoa cam")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteBannedTerm(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "delete", request);
        moderationService.deleteBannedTerm(id, actor.actor());
        audit.record(request, "adult.banned_term.delete", "term:" + id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "id", id)));
    }

    @GetMapping("/categories")
    @Operation(summary = "Danh sach tat ca danh muc /phim18 (bao gom Hentai va danh muc an)")
    public ResponseEntity<ApiResponse<List<AdultCategoryRecord>>> listCategories(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listAllCategories()));
    }

    @PostMapping("/categories")
    @Operation(summary = "Tao hoac cap nhat danh muc /phim18")
    public ResponseEntity<ApiResponse<AdultCategoryRecord>> saveCategory(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) CategorySaveInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "create", request);
        AdultCategoryRecord rec = moderationService.upsertCategory(
                body != null ? body.slug() : null,
                body != null ? body.name() : null,
                body != null ? body.description() : null,
                body != null ? body.sortOrder() : null,
                body != null ? body.enabled() : null,
                actor.actor()
        );
        return ResponseEntity.ok(ApiResponse.ok(rec));
    }

    @PatchMapping("/categories/{slug}")
    @Operation(summary = "Cap nhat danh muc /phim18")
    public ResponseEntity<ApiResponse<AdultCategoryRecord>> patchCategory(
            @PathVariable("slug") String slug,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) CategorySaveInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        AdultCategoryRecord rec = moderationService.patchCategory(
                slug,
                body != null ? body.name() : null,
                body != null ? body.description() : null,
                body != null ? body.sortOrder() : null,
                body != null ? body.enabled() : null,
                actor.actor()
        );
        return ResponseEntity.ok(ApiResponse.ok(rec));
    }

    @DeleteMapping("/categories/{slug}")
    @Operation(summary = "Xoa danh muc /phim18")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteCategory(
            @PathVariable("slug") String slug,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "delete", request);
        moderationService.deleteCategory(slug, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "slug", slug)));
    }

    // ------------------------------------------------------------------ Reports, Takedowns, Audit, Runbook, R2 Sync

    @GetMapping("/reports")
    @Operation(summary = "Danh sach bao cao vi pham trong phan he 18+")
    public ResponseEntity<ApiResponse<List<AdultReportRecord>>> listReports(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "status", required = false) String status,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listReports(status)));
    }

    @PatchMapping("/reports/{id}")
    @Operation(summary = "Cap nhat trang thai bao cao vi pham")
    public ResponseEntity<ApiResponse<AdultReportRecord>> patchReport(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) StatusPatchInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        return ResponseEntity.ok(ApiResponse.ok(
                moderationService.patchReport(id, body != null ? body.status() : "resolved", actor.actor())));
    }

    @GetMapping("/takedown-requests")
    @Operation(summary = "Danh sach yeu cau go bo noi dung cong khai")
    public ResponseEntity<ApiResponse<List<TakedownRequestRecord>>> listTakedowns(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "status", required = false) String status,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listTakedowns(status)));
    }

    @PatchMapping("/takedown-requests/{id}")
    @Operation(summary = "Cap nhat trang thai xu ly yeu cau go bo noi dung")
    public ResponseEntity<ApiResponse<TakedownRequestRecord>> patchTakedown(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) StatusPatchInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        return ResponseEntity.ok(ApiResponse.ok(
                moderationService.patchTakedown(id, body != null ? body.status() : "resolved", actor.actor())));
    }

    @GetMapping("/audit")
    @Operation(summary = "Nhat ky kiem toan nghiep vu /phim18")
    public ResponseEntity<ApiResponse<List<AdultAuditRecord>>> auditLog(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "limit", defaultValue = "100") int limit,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.listAudits(limit)));
    }

    @GetMapping("/runbook")
    @Operation(summary = "Quy trinh van hanh va xu ly su co khan cap /phim18")
    public ResponseEntity<ApiResponse<Map<String, Object>>> runbook(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(moderationService.getRunbook()));
    }

    @PostMapping("/r2/scan")
    @Operation(summary = "Kich hoat quet dong bo R2 ngay cho Hentai/, Phim18/, Reels/")
    public ResponseEntity<ApiResponse<R2SyncStatus>> scanR2(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(value = "prefixes", required = false) List<String> prefixes,
            @RequestParam(value = "force", defaultValue = "false") boolean force,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        R2SyncStatus res = r2SyncService.scanNow(actor.actor(), prefixes, force);
        audit.record(request, "adult.r2.scan", "r2", "ok".equals(res.lastStatus()), res.lastSummary());
        return ResponseEntity.ok(ApiResponse.ok(res));
    }

    @GetMapping("/r2/status")
    @Operation(summary = "Xem trang thai dong bo R2 cua /phim18")
    public ResponseEntity<ApiResponse<R2SyncStatus>> r2Status(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(r2SyncService.status()));
    }

    @GetMapping("/r2/schedule")
    @Operation(summary = "Doc cau hinh lich quet tu dong R2 cua /phim18")
    public ResponseEntity<ApiResponse<R2ScheduleConfig>> getR2Schedule(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(r2SyncService.getSchedule()));
    }

    @PutMapping("/r2/schedule")
    @Operation(summary = "Cap nhat cong tac va lich quet tu dong R2 cua /phim18")
    public ResponseEntity<ApiResponse<R2ScheduleConfig>> updateR2Schedule(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) R2SchedulePatch body,
            HttpServletRequest request
    ) {
        AdminPrincipal actor = verify(token, session, "edit", request);
        R2ScheduleConfig updated = r2SyncService.updateSchedule(body);
        audit.record(request, "adult.r2.schedule", "r2-schedule", true,
                actor.actor() + ": enabled=" + updated.autoSyncEnabled() + ", mode=" + updated.scheduleMode());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    // ------------------------------------------------------------------ Contributor Ledger (Finance / Admin)

    public record PayoutStatusPatchInput(
            String status,
            String note,
            Long amountVnd,
            String walletProvider,
            String accountNumber,
            String accountHolder,
            String network,
            String coinSymbol,
            String memoTag,
            String txHash
    ) {
        public PayoutStatusPatchInput(String status, String note) {
            this(status, note, null, null, null, null, null, null, null, null);
        }

        boolean hasEditFields() {
            return amountVnd != null || walletProvider != null || accountNumber != null
                    || accountHolder != null || network != null || coinSymbol != null
                    || memoTag != null || txHash != null || "PENDING".equalsIgnoreCase(status);
        }
    }

    public record AdminSocialUserView(
            String userId,
            String handle,
            String displayName,
            String email,
            String avatarUrl,
            String bannerUrl,
            String dob,
            String bio,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            boolean vipActive,
            String communityRole,
            boolean gifAllowed,
            boolean hideBackgroundPublic,
            boolean socialLocked,
            CropBox avatarCrop,
            CropBox bgCrop
    ) {}

    public record AdminSocialUserPatchInput(
            Boolean gifAllowed,
            Boolean socialLocked,
            Boolean hideBackgroundPublic,
            Boolean clearAvatar,
            Boolean clearBackground,
            String bio,
            String dob,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            String displayName
    ) {}

    public record AdminDmView(
            long id,
            String senderId,
            String senderHandle,
            String senderName,
            String recipientId,
            String recipientHandle,
            String recipientName,
            String body,
            String createdAt
    ) {}

    @GetMapping("/payout-channels")
    @Operation(summary = "Doc cau hinh vi dien tu, ngan hang VN va kenh Crypto / Binance (chi finance/admin)")
    public ResponseEntity<ApiResponse<PayoutChannelsConfig>> getPayoutChannels(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "view", request);
        requireLedgerRole(principal);
        return ResponseEntity.ok(ApiResponse.ok(settingsService.payoutChannelsConfig()));
    }

    @PutMapping("/payout-channels")
    @Operation(summary = "Cap nhat bat/tat vi dien tu, ngan hang VN, kenh Crypto va ty gia USDT (chi finance/admin)")
    public ResponseEntity<ApiResponse<PayoutChannelsConfig>> updatePayoutChannels(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) PayoutChannelsPatch body,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "edit", request);
        requireLedgerRole(principal);
        PayoutChannelsConfig updated = settingsService.updatePayoutChannels(body);
        audit.record(request, "adult.payout_channels.update", "adult-payout-channels", true,
                principal.actor() + ": rate=" + updated.cryptoVndRate() + ", banks=" + updated.banks().size());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @GetMapping("/ledger/summary")
    @Operation(summary = "Tong hop so lieu doi soat chi tra vi dien tu (chi finance/admin)")
    public ResponseEntity<ApiResponse<PayoutLedgerSummaryView>> ledgerSummary(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "view", request);
        requireLedgerRole(principal);
        return ResponseEntity.ok(ApiResponse.ok(leaderboardService.getPayoutLedgerSummary()));
    }

    @GetMapping("/ledger")
    @Operation(summary = "Danh sach yeu cau rut tien va doi soat nguoi dong gop (chi finance/admin)")
    public ResponseEntity<ApiResponse<List<AdminPayoutLedgerItemView>>> listLedger(
            @RequestParam(value = "status", required = false) String status,
            @RequestParam(value = "q", required = false) String q,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "view", request);
        requireLedgerRole(principal);
        return ResponseEntity.ok(ApiResponse.ok(leaderboardService.listPayoutLedger(status, q)));
    }

    @GetMapping("/ledger/points")
    @Operation(summary = "Danh sach but toan diem thuong/phat nguoi dong gop (chi finance/admin)")
    public ResponseEntity<ApiResponse<List<ContributorLedgerRecord>>> listLedgerPoints(
            @RequestParam(value = "userId", required = false) String userId,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "view", request);
        requireLedgerRole(principal);
        return ResponseEntity.ok(ApiResponse.ok(leaderboardService.listLedger(userId)));
    }

    @PatchMapping("/ledger/{id}")
    @Operation(summary = "Sua thong tin, duyet, danh dau da chi tra hoac tu choi yeu cau rut tien (chi finance/admin)")
    public ResponseEntity<ApiResponse<AdminPayoutLedgerItemView>> patchLedgerPayout(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) PayoutStatusPatchInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "edit", request);
        requireLedgerRole(principal);
        AdminPayoutLedgerItemView updated;
        if (body != null && body.hasEditFields()) {
            updated = leaderboardService.adminEditPayout(
                    id,
                    new AdminPayoutEditInput(
                            body.amountVnd(),
                            body.walletProvider(),
                            body.accountNumber(),
                            body.accountHolder(),
                            body.network(),
                            body.coinSymbol(),
                            body.memoTag(),
                            body.txHash(),
                            body.status(),
                            body.note()
                    ),
                    principal.actor()
            );
            audit.record(request, "adult.payout.edit", "payout:" + id, true,
                    principal.actor() + ": " + updated.status() + " (" + updated.amountVnd() + " VND)");
        } else {
            updated = leaderboardService.updatePayoutStatus(
                    id,
                    body != null ? body.status() : null,
                    body != null ? body.note() : null,
                    principal.actor()
            );
            audit.record(request, "adult.payout.status", "payout:" + id, true,
                    principal.actor() + ": " + updated.status() + " (" + updated.amountVnd() + " VND)");
        }
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    // ------------------------------------------------------------------ Admin Social Moderation (Spec 005)

    @GetMapping("/social/users")
    @Operation(summary = "Danh sach ho so xa hoi va quyen GIF/anh bia de Admin kiem duyet")
    public ResponseEntity<ApiResponse<List<AdminSocialUserView>>> listSocialUsers(
            @RequestParam(value = "q", required = false) String q,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        return ResponseEntity.ok(ApiResponse.ok(buildAdminSocialUsers(q)));
    }

    @PatchMapping("/social/users/{userId}")
    @Operation(summary = "Admin bat/tat quyen GIF, khoa mang xa hoi, an hinh nen, xoa avatar/BG hoac sua bio/ngay sinh")
    public ResponseEntity<ApiResponse<AdminSocialUserView>> patchSocialUser(
            @PathVariable("userId") String userId,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) AdminSocialUserPatchInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "edit", request);
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        AdultWarehouseStore adultStore = adultStoreProvider != null ? adultStoreProvider.getIfAvailable() : null;

        if (viewerAuth == null || viewerAuth.findAccountById(userId) == null) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy tài khoản người dùng.");
        }
        if (body != null) {
            if (body.gifAllowed() != null && adminUsers != null) {
                adminUsers.updateGifAllowedByUserId(userId, body.gifAllowed(), principal.actor());
            }
            if (Boolean.TRUE.equals(body.clearAvatar())) {
                viewerAuth.adminClearAvatarByUserId(userId);
            }
            if (Boolean.TRUE.equals(body.clearBackground()) && adminUsers != null) {
                adminUsers.updateVipBgUrl(userId, null);
            }
            if (body.displayName() != null || body.bio() != null || body.dob() != null
                    || body.country() != null || body.city() != null || body.gender() != null
                    || body.relationshipStatus() != null || body.sexualOrientation() != null) {
                viewerAuth.syncPersonalInfoFromSocial(
                        userId,
                        body.displayName(),
                        body.bio(),
                        body.country(),
                        body.city(),
                        body.gender(),
                        body.relationshipStatus(),
                        body.sexualOrientation(),
                        body.dob(),
                        null,
                        null
                );
            }
            if (adultStore != null && (body.socialLocked() != null || body.hideBackgroundPublic() != null
                    || body.bio() != null || body.country() != null || body.city() != null
                    || body.gender() != null || body.relationshipStatus() != null || body.sexualOrientation() != null)) {
                SocialService social = socialServiceProvider != null ? socialServiceProvider.getIfAvailable() : null;
                if (social != null) {
                    social.ensureProfile(userId);
                }
                String now = AdultDomainModels.nowIso();
                SocialProfileRecord updated = adultStore.write(m -> {
                    for (int i = 0; i < m.socialProfiles.size(); i++) {
                        SocialProfileRecord sp = m.socialProfiles.get(i);
                        if (userId.equals(sp.userId())) {
                            SocialProfileRecord next = sp.withAdminSocialModeration(
                                    body.socialLocked(),
                                    body.hideBackgroundPublic(),
                                    body.bio(),
                                    body.country(),
                                    body.city(),
                                    body.gender(),
                                    body.relationshipStatus(),
                                    body.sexualOrientation(),
                                    now
                            );
                            m.socialProfiles.set(i, next);
                            return next;
                        }
                    }
                    return null;
                });
                if (updated != null) {
                    adultStore.syncSocialProfileToDb(updated);
                }
            }
        }
        audit.record(request, "adult.social.user.patch", "user:" + userId, true,
                principal.actor() + ": cap nhat ho so xa hoi");
        AdminSocialUserView view = buildAdminSocialUsers(null).stream()
                .filter(u -> userId.equals(u.userId()))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng."));
        return ResponseEntity.ok(ApiResponse.ok(view));
    }

    @GetMapping("/social/dms")
    @Operation(summary = "Admin kiem duyet danh sach tin nhan rieng (DM)")
    public ResponseEntity<ApiResponse<List<AdminDmView>>> listSocialDms(
            @RequestParam(value = "q", required = false) String q,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        verify(token, session, "view", request);
        AdultWarehouseStore adultStore = adultStoreProvider != null ? adultStoreProvider.getIfAvailable() : null;
        if (adultStore == null) {
            return ResponseEntity.ok(ApiResponse.ok(List.of()));
        }
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        var snap = adultStore.snapshot();
        Map<String, ViewerAccount> accById = new HashMap<>();
        if (viewerAuth != null) {
            for (ViewerAccount acc : viewerAuth.snapshotAccounts()) {
                accById.put(acc.id(), acc);
            }
        }
        Map<String, SocialProfileRecord> spById = new HashMap<>();
        for (SocialProfileRecord sp : snap.socialProfiles()) {
            spById.put(sp.userId(), sp);
        }
        String normQ = AdultDomainModels.foldAsciiLower(q);
        List<AdminDmView> out = new ArrayList<>();
        List<DirectMessageRecord> sorted = snap.directMessages().stream()
                .sorted(Comparator.comparingLong(DirectMessageRecord::id).reversed())
                .toList();
        for (DirectMessageRecord dm : sorted) {
            ViewerAccount sAcc = accById.get(dm.senderId());
            ViewerAccount rAcc = accById.get(dm.recipientId());
            SocialProfileRecord sSp = spById.get(dm.senderId());
            SocialProfileRecord rSp = spById.get(dm.recipientId());
            String sName = sAcc != null ? sAcc.displayName() : dm.senderId();
            String rName = rAcc != null ? rAcc.displayName() : dm.recipientId();
            String sHandle = sSp != null ? sSp.handle() : "";
            String rHandle = rSp != null ? rSp.handle() : "";
            if (!normQ.isEmpty()
                    && !AdultDomainModels.foldAsciiLower(dm.body()).contains(normQ)
                    && !AdultDomainModels.foldAsciiLower(sName).contains(normQ)
                    && !AdultDomainModels.foldAsciiLower(rName).contains(normQ)
                    && !AdultDomainModels.foldAsciiLower(sHandle).contains(normQ)
                    && !AdultDomainModels.foldAsciiLower(rHandle).contains(normQ)) {
                continue;
            }
            out.add(new AdminDmView(
                    dm.id(), dm.senderId(), sHandle, sName,
                    dm.recipientId(), rHandle, rName, dm.body(), dm.createdAt()));
            if (out.size() >= 200) {
                break;
            }
        }
        return ResponseEntity.ok(ApiResponse.ok(out));
    }

    @DeleteMapping("/social/dms/{id}")
    @Operation(summary = "Admin xoa tin nhan rieng (DM) vi pham")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteSocialDm(
            @PathVariable("id") long id,
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "edit", request);
        AdultWarehouseStore adultStore = adultStoreProvider != null ? adultStoreProvider.getIfAvailable() : null;
        if (adultStore == null) {
            throw new ResourceNotFoundException("DM_NOT_FOUND", "Không tìm thấy tin nhắn.");
        }
        boolean removed = adultStore.write(m -> m.directMessages.removeIf(d -> d.id() == id));
        if (!removed) {
            throw new ResourceNotFoundException("DM_NOT_FOUND", "Không tìm thấy tin nhắn.");
        }
        audit.record(request, "adult.social.dm.delete", "dm:" + id, true, principal.actor() + ": xoa DM #" + id);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "id", id)));
    }

    private List<AdminSocialUserView> buildAdminSocialUsers(String q) {
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (viewerAuth == null) {
            return List.of();
        }
        AdminUsersService adminUsers = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        AdultWarehouseStore adultStore = adultStoreProvider != null ? adultStoreProvider.getIfAvailable() : null;
        Map<String, SocialProfileRecord> spById = new HashMap<>();
        if (adultStore != null) {
            for (SocialProfileRecord sp : adultStore.snapshot().socialProfiles()) {
                spById.put(sp.userId(), sp);
            }
        }
        String normQ = AdultDomainModels.foldAsciiLower(q);
        List<AdminSocialUserView> result = new ArrayList<>();
        for (ViewerAccount acc : viewerAuth.snapshotAccounts()) {
            SocialProfileRecord sp = spById.get(acc.id());
            String handle = sp != null ? sp.handle() : "";
            if (!normQ.isEmpty()
                    && !AdultDomainModels.foldAsciiLower(acc.displayName()).contains(normQ)
                    && !AdultDomainModels.foldAsciiLower(acc.email()).contains(normQ)
                    && !AdultDomainModels.foldAsciiLower(handle).contains(normQ)
                    && !AdultDomainModels.foldAsciiLower(acc.id()).contains(normQ)) {
                continue;
            }
            ViewerProfileExtras extras = adminUsers != null ? adminUsers.resolveProfileExtras(acc.id()) : null;
            boolean vipActive = extras != null && extras.vipActive();
            String communityRole = extras != null && extras.communityRole() != null ? extras.communityRole() : "";
            boolean gifAllowed = extras != null && extras.gifAllowed();
            String bannerUrl = extras != null && extras.vipBgUrl() != null ? extras.vipBgUrl() : "";
            String bio = sp != null && !sp.bio().isBlank() ? sp.bio() : acc.resolvedBio();
            String country = sp != null && !sp.country().isBlank() ? sp.country() : acc.resolvedCountry();
            String city = sp != null && !sp.city().isBlank() ? sp.city() : acc.resolvedCity();
            String gender = sp != null && !sp.gender().isBlank() ? sp.gender() : acc.resolvedGender();
            String rel = sp != null && !sp.relationshipStatus().isBlank()
                    ? sp.relationshipStatus() : acc.resolvedRelationshipStatus();
            String orientation = sp != null && !sp.sexualOrientation().isBlank()
                    ? sp.sexualOrientation() : acc.resolvedSexualOrientation();
            result.add(new AdminSocialUserView(
                    acc.id(),
                    handle,
                    acc.displayName(),
                    acc.email(),
                    acc.resolvedAvatarUrl(),
                    bannerUrl,
                    acc.dob(),
                    bio,
                    country,
                    city,
                    gender,
                    rel,
                    orientation,
                    vipActive,
                    communityRole,
                    gifAllowed,
                    sp != null && sp.hideBackgroundPublic(),
                    sp != null && sp.socialLocked(),
                    sp != null && sp.avatarCrop() != null ? sp.avatarCrop() : acc.resolvedAvatarCrop(),
                    sp != null && sp.bgCrop() != null ? sp.bgCrop() : acc.resolvedBgCrop()
            ));
        }
        return result;
    }

    @PostMapping("/ledger")
    @Operation(summary = "Tao but toan cong/tru diem cho nguoi dong gop (chi finance/admin)")
    public ResponseEntity<ApiResponse<ContributorLedgerRecord>> addLedger(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody(required = false) LedgerCreateInput body,
            HttpServletRequest request
    ) {
        AdminPrincipal principal = verify(token, session, "edit", request);
        requireLedgerRole(principal);
        ContributorLedgerRecord created = leaderboardService.addLedgerEntry(body, principal.actor());
        audit.record(request, "adult.ledger.create", "user:" + created.userId(), true,
                principal.actor() + ": " + created.reasonCode() + " (" + created.deltaPoints() + ")");
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    private AdminPrincipal verify(String token, String session, String action, HttpServletRequest request) {
        return adminAuth.verifyTokenOrSession(token, session, "adult", action, ClientIpResolver.resolve(request));
    }

    private static void requireLedgerRole(AdminPrincipal principal) {
        String role = principal != null && principal.role() != null
                ? principal.role().trim().toLowerCase(Locale.ROOT)
                : "";
        if (!LEDGER_ALLOWED_ROLES.contains(role)) {
            throw new ForbiddenRoleException("Chỉ vai trò Tài chính (Finance) hoặc Quản trị viên mới được truy cập sổ cái.");
        }
    }
}
