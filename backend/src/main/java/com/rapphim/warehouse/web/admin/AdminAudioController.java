package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.audio.AudioModels.AudioAdminBundle;
import com.rapphim.warehouse.service.audio.AudioModels.AudioAdminChannelEpisodes;
import com.rapphim.warehouse.service.audio.AudioModels.AudioCategory;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannel;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannelPatchInput;
import com.rapphim.warehouse.service.audio.AudioModels.AudioConfig;
import com.rapphim.warehouse.service.audio.AudioModels.AudioDiscoverItem;
import com.rapphim.warehouse.service.audio.AudioModels.AudioEpisodeVisibilityInput;
import com.rapphim.warehouse.service.audio.AudioModels.AudioSyncSummary;
import com.rapphim.warehouse.service.audio.AudioService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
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
 * REST API quan tri v2 cho phan he Sach noi & Truyen Audio (cau hinh, danh muc, kenh, an/hien tap, tim kiem nguon).
 */
@RestController
@RequestMapping({"/api/v1/admin/v2/audio", "/api/v1/admin/audio"})
@Tag(name = "Audio Admin v2", description = "Quan tri sach noi, truyen audio, RSS va Internet Archive")
public class AdminAudioController {

    private final AdminAuthService adminAuth;
    private final AudioService audioService;
    private final AuditService audit;

    public AdminAudioController(AdminAuthService adminAuth,
                                AudioService audioService,
                                AuditService audit) {
        this.adminAuth = adminAuth;
        this.audioService = audioService;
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

    @GetMapping("/bundle")
    @Operation(summary = "Lay toan bo cau hinh, danh muc, kenh va danh sach tap bi an cho trang quan tri")
    public ResponseEntity<ApiResponse<AudioAdminBundle>> bundle(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        authoriseMoviesOrSystem(token, session, "view", request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(audioService.adminBundle()));
    }

    @PutMapping("/config")
    @Operation(summary = "Cap nhat cau hinh chung cua khu vuc Sach noi & Truyen Audio")
    public ResponseEntity<ApiResponse<AudioConfig>> updateConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AudioConfig body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, "edit", request);
        AudioConfig saved = audioService.updateConfig(body);
        audit.record(request, "audio.config.save", "global", true,
                actor.actor() + ": enabled=" + saved.enabled());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PostMapping("/categories")
    @Operation(summary = "Tao moi hoac cap nhat mot danh muc Sach noi / Truyen Audio")
    public ResponseEntity<ApiResponse<AudioCategory>> saveCategory(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AudioCategory body,
            HttpServletRequest request) {
        String action = (body != null && audioService.existsCategory(body.id())) ? "edit" : "create";
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, action, request);
        AudioCategory saved = audioService.upsertCategory(body);
        audit.record(request, "audio.category.save", saved.id(), true, actor.actor() + ": " + saved.name());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @DeleteMapping("/categories/{id}")
    @Operation(summary = "Xoa mot danh muc Audio (khi khong con kenh nao ben trong)")
    public ResponseEntity<ApiResponse<Void>> deleteCategory(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, "delete", request);
        if (!audioService.deleteCategory(id)) {
            throw new ResourceNotFoundException("AUDIO_CATEGORY_NOT_FOUND", "Không tìm thấy danh mục Audio.");
        }
        audit.record(request, "audio.category.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/channels")
    @Operation(summary = "Tao moi hoac cap nhat mot kenh Sach noi / Truyen Audio (RSS hoac Internet Archive)")
    public ResponseEntity<ApiResponse<AudioChannel>> saveChannel(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AudioChannel body,
            HttpServletRequest request) {
        String action = (body != null && audioService.existsChannel(body.id())) ? "edit" : "create";
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, action, request);
        AudioChannel saved = audioService.upsertChannel(body);
        audit.record(request, "audio.channel.save", saved.id(), true,
                actor.actor() + ": " + saved.title() + " (" + saved.sourceType() + ")");
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PatchMapping("/channels/{id}")
    @Operation(summary = "Cap nhat nhanh trang thai an/hien, thu tu hoac thong tin mot kenh Audio")
    public ResponseEntity<ApiResponse<AudioChannel>> patchChannel(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            @RequestBody AudioChannelPatchInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, "edit", request);
        AudioChannel updated = audioService.patchChannel(id, body);
        audit.record(request, "audio.channel.patch", id, true,
                actor.actor() + ": hidden=" + updated.hidden() + ", order=" + updated.order());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/channels/{id}")
    @Operation(summary = "Xoa mot kenh Audio khoi danh sach quan tri")
    public ResponseEntity<ApiResponse<Void>> deleteChannel(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, "delete", request);
        if (!audioService.deleteChannel(id)) {
            throw new ResourceNotFoundException("AUDIO_CHANNEL_NOT_FOUND", "Không tìm thấy kênh sách nói.");
        }
        audit.record(request, "audio.channel.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/channels/{id}/episodes")
    @Operation(summary = "Xem danh sach toan bo tap cua kenh (bao gom tap dang bi an) de quan tri")
    public ResponseEntity<ApiResponse<AudioAdminChannelEpisodes>> channelEpisodes(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id,
            HttpServletRequest request) {
        authoriseMoviesOrSystem(token, session, "view", request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(audioService.adminChannelEpisodes(id)));
    }

    @PostMapping("/episodes/visibility")
    @Operation(summary = "An hoac hien mot tap Audio cu the theo ma tap")
    public ResponseEntity<ApiResponse<List<String>>> toggleEpisodeVisibility(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AudioEpisodeVisibilityInput body,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, "edit", request);
        if (body == null) {
            throw new IllegalArgumentException("Thiếu thông tin cập nhật trạng thái tập Audio.");
        }
        List<String> hiddenIds = audioService.toggleEpisodeHidden(body.episodeId(), body.hidden());
        audit.record(request, "audio.episode.visibility", body.episodeId(), true,
                actor.actor() + ": hiddenCount=" + hiddenIds.size());
        return ResponseEntity.ok(ApiResponse.ok(hiddenIds));
    }

    @GetMapping("/discover")
    @Operation(summary = "Tim kiem podcast/sach noi tu iTunes Search VN hoac Internet Archive")
    public ResponseEntity<ApiResponse<List<AudioDiscoverItem>>> discover(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String q,
            @RequestParam(defaultValue = "itunes") String source,
            HttpServletRequest request) {
        authoriseMoviesOrSystem(token, session, "view", request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(audioService.discover(q, source)));
    }

    @PostMapping("/refresh")
    @Operation(summary = "Xoa cache danh sach tap/tim kiem va tang configVersion de dong bo ngay")
    public ResponseEntity<ApiResponse<AudioAdminBundle>> refreshCaches(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, "edit", request);
        AudioAdminBundle bundle = audioService.refreshAllCaches();
        audit.record(request, "audio.refresh", "all", true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(bundle));
    }

    @PostMapping("/sync")
    @Operation(summary = "Dong bo toan bo kenh RSS/Archive, cap nhat anh bia va chi muc tap khong trung lap")
    public ResponseEntity<ApiResponse<AudioSyncSummary>> sync(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest request) {
        AdminPrincipal actor = authoriseMoviesOrSystem(token, session, "edit", request);
        AudioSyncSummary summary = audioService.syncAllChannels(true);
        audit.record(request, "audio.sync", "all", true,
                actor.actor() + ": synced=" + summary.syncedChannels()
                        + "/" + summary.totalChannels()
                        + ", uniqueEpisodes=" + summary.totalUniqueEpisodes());
        return ResponseEntity.ok(ApiResponse.ok(summary));
    }

    private AdminPrincipal authoriseMoviesOrSystem(String token, String session, String action,
                                                   HttpServletRequest request) {
        AdminPrincipal principal = adminAuth.verifyTokenOrSession(
                token, session, null, null, ClientIpResolver.resolve(request));
        if (!principal.can("movies", action) && !principal.can("system", action)) {
            throw new ForbiddenRoleException(
                    "Tài khoản '" + principal.actor() + "' không có quyền '" + action
                            + "' ở phân hệ 'movies' hoặc 'system'.");
        }
        return principal;
    }
}
