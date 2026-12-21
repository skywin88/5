package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminCommunityService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBlockedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.ViewerBannedException;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.ClientMetaParser;
import com.rapphim.warehouse.service.admin.CommunityForumService;
import com.rapphim.warehouse.service.admin.CommunityForumService.ChatRateLimitException;
import com.rapphim.warehouse.service.admin.CommunityModels.AlreadyVotedException;
import com.rapphim.warehouse.service.admin.CommunityModels.AnnouncementCreateInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CommentInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatMessage;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatPatchInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityConfig;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityHighlightsView;
import com.rapphim.warehouse.service.admin.CommunityModels.DanmakuEvent;
import com.rapphim.warehouse.service.admin.CommunityModels.DanmakuInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ErrorReportInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ErrorReportItem;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumOverview;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopicCreateInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopicPatchInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopicView;
import com.rapphim.warehouse.service.admin.CommunityModels.GlobalAnnouncement;
import com.rapphim.warehouse.service.admin.CommunityModels.PollVoteInput;
import com.rapphim.warehouse.service.admin.CommunityModels.PublicCommentView;
import com.rapphim.warehouse.service.admin.CommunityModels.PublicPollView;
import com.rapphim.warehouse.service.admin.CommunityModels.PublicRatingView;
import com.rapphim.warehouse.service.admin.CommunityModels.RatingInput;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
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
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;

/**
 * REST API cong khai cho cong dong nguoi xem: binh luan phim, danh gia sao,
 * bao cao loi tap phim va tham gia khao sat (Poll).
 */
@RestController
@RequestMapping("/api/v1/community")
@Tag(name = "Cong dong", description = "Binh luan, danh gia sao, bao cao loi va binh chon cong khai")
public class PublicCommunityController {

    private final AdminCommunityService communityService;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<CommunityForumService> forumServiceProvider;
    private final ObjectProvider<AdminAuthService> adminAuthProvider;

    public PublicCommunityController(AdminCommunityService communityService,
                                     ObjectProvider<ViewerAuthService> viewerAuthProvider,
                                     ObjectProvider<AdminUsersService> adminUsersProvider) {
        this(communityService, viewerAuthProvider, adminUsersProvider, null, null);
    }

    public PublicCommunityController(AdminCommunityService communityService,
                                     ObjectProvider<ViewerAuthService> viewerAuthProvider,
                                     ObjectProvider<AdminUsersService> adminUsersProvider,
                                     ObjectProvider<CommunityForumService> forumServiceProvider) {
        this(communityService, viewerAuthProvider, adminUsersProvider, forumServiceProvider, null);
    }

    @Autowired
    public PublicCommunityController(AdminCommunityService communityService,
                                     ObjectProvider<ViewerAuthService> viewerAuthProvider,
                                     ObjectProvider<AdminUsersService> adminUsersProvider,
                                     ObjectProvider<CommunityForumService> forumServiceProvider,
                                     ObjectProvider<AdminAuthService> adminAuthProvider) {
        this.communityService = communityService;
        this.viewerAuthProvider = viewerAuthProvider;
        this.adminUsersProvider = adminUsersProvider;
        this.forumServiceProvider = forumServiceProvider;
        this.adminAuthProvider = adminAuthProvider;
    }

    @ExceptionHandler(IpBlockedException.class)
    public ResponseEntity<ApiError> handleIpBlocked(IpBlockedException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "IP_BLOCKED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(ViewerBannedException.class)
    public ResponseEntity<ApiError> handleViewerBanned(ViewerBannedException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "ACCOUNT_BANNED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(ForbiddenRoleException.class)
    public ResponseEntity<ApiError> handleForbidden(ForbiddenRoleException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "FORBIDDEN", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(AlreadyVotedException.class)
    public ResponseEntity<ApiError> handleAlreadyVoted(AlreadyVotedException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(ApiError.of(409, "ALREADY_VOTED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(ChatRateLimitException.class)
    public ResponseEntity<ApiError> handleChatRateLimit(ChatRateLimitException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, "CHAT_RATE_LIMITED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(AdminRateLimitException.class)
    public ResponseEntity<ApiError> handleAdminRateLimit(AdminRateLimitException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, "TOO_MANY_ATTEMPTS", ex.getMessage(), request.getRequestURI()));
    }

    @GetMapping("/comments")
    @Operation(summary = "Danh sach binh luan cong khai cua mot phim (kem binh luan cho/an cua chinh tac gia)")
    public ResponseEntity<ApiResponse<List<PublicCommentView>>> listComments(
            @RequestParam(defaultValue = "kkphim") String provider,
            @RequestParam String slug,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        String userId = resolveUserIdQuietly(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(communityService.listPublicComments(provider, slug, userId, clientIp(request))));
    }

    @PostMapping("/comments")
    @Operation(summary = "Dang binh luan moi kem kiem tra chan IP/tai khoan, shadowban va bo loc tu dong")
    public ResponseEntity<ApiResponse<PublicCommentView>> postComment(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody CommentInput body,
            HttpServletRequest request) {
        String ip = clientIp(request);
        assertIpAllowed(ip);
        ViewerProfileView profile = requireProfileIfTokenProvided(viewerToken);
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        String userId = profile != null ? profile.id() : null;
        String shortId = (userId != null && users != null) ? users.shortIdForUser(userId) : null;
        boolean shadowbanned = userId != null && users != null && users.isShadowbanned(userId);
        return ResponseEntity.ok(ApiResponse.ok(communityService.addComment(
                body, userId, shortId,
                profile != null ? profile.name() : null,
                profile != null ? profile.color() : null,
                ip, shadowbanned
        )));
    }

    @PostMapping("/comments/{id}/like")
    @Operation(summary = "Bat/tat thich (tim) mot binh luan cong khai")
    public ResponseEntity<ApiResponse<PublicCommentView>> toggleCommentLike(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        String ip = clientIp(request);
        assertIpAllowed(ip);
        ViewerProfileView profile = requireProfileIfTokenProvided(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(communityService.toggleCommentLike(
                id, profile != null ? profile.id() : null, ip)));
    }

    @GetMapping("/highlights")
    @Operation(summary = "Tong hop Top binh luan, phim soi noi/yeu thich va the loai hot tu du lieu that")
    public ResponseEntity<ApiResponse<CommunityHighlightsView>> highlights() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(Duration.ofSeconds(15)).cachePublic())
                .body(ApiResponse.ok(communityService.getCommunityHighlights()));
    }

    @DeleteMapping("/comments/{id}")
    @Operation(summary = "Nguoi dung tu xoa binh luan cua chinh minh")
    public ResponseEntity<ApiResponse<Void>> deleteOwnComment(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        String ip = clientIp(request);
        assertIpAllowed(ip);
        ViewerProfileView profile = requireProfileIfTokenProvided(viewerToken);
        communityService.deleteOwnComment(id, profile != null ? profile.id() : null, ip);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/ratings")
    @Operation(summary = "Lay diem danh gia trung binh cua phim va diem cua ban than")
    public ResponseEntity<ApiResponse<PublicRatingView>> getRatings(
            @RequestParam(defaultValue = "kkphim") String provider,
            @RequestParam String slug,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        String voterKey = voterKey(resolveUserIdQuietly(viewerToken), clientIp(request));
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(communityService.getPublicRating(provider, slug, voterKey)));
    }

    @PostMapping("/ratings")
    @Operation(summary = "Gui hoac cap nhat danh gia 1-5 sao cho phim")
    public ResponseEntity<ApiResponse<PublicRatingView>> submitRating(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody RatingInput body,
            HttpServletRequest request) {
        String ip = clientIp(request);
        assertIpAllowed(ip);
        ViewerProfileView profile = requireProfileIfTokenProvided(viewerToken);
        String voterKey = voterKey(profile != null ? profile.id() : null, ip);
        return ResponseEntity.ok(ApiResponse.ok(communityService.submitRating(body, voterKey)));
    }

    @PostMapping("/reports")
    @Operation(summary = "Gui bao cao loi phat phim, am thanh hoac phu de")
    public ResponseEntity<ApiResponse<ErrorReportItem>> submitReport(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody ErrorReportInput body,
            HttpServletRequest request) {
        String ip = clientIp(request);
        assertIpAllowed(ip);
        ViewerProfileView profile = requireProfileIfTokenProvided(viewerToken);
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        String shortId = (profile != null && users != null) ? users.shortIdForUser(profile.id()) : null;
        ErrorReportItem saved = communityService.submitReport(
                body, shortId, profile != null ? profile.name() : null, ip);
        // An dia chi IP trong phan hoi cong khai
        ErrorReportItem safeView = new ErrorReportItem(
                saved.id(), saved.provider(), saved.slug(), saved.movieName(), saved.episodeName(),
                saved.serverIndex(), saved.category(), saved.description(), saved.reporterShortId(),
                saved.reporterName(), null, saved.status(), saved.adminNote(), saved.createdAt(), saved.updatedAt()
        );
        return ResponseEntity.ok(ApiResponse.ok(safeView));
    }

    @GetMapping("/polls/active")
    @Operation(summary = "Danh sach khao sat dang mo theo vi tri hien thi")
    public ResponseEntity<ApiResponse<List<PublicPollView>>> activePolls(
            @RequestParam(required = false) String placement,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        String voterKey = voterKey(resolveUserIdQuietly(viewerToken), clientIp(request));
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(communityService.listActivePolls(placement, voterKey)));
    }

    @PostMapping("/polls/{id}/vote")
    @Operation(summary = "Tham gia bo phieu khao sat")
    public ResponseEntity<ApiResponse<PublicPollView>> votePoll(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody PollVoteInput body,
            HttpServletRequest request) {
        String ip = clientIp(request);
        assertIpAllowed(ip);
        ViewerProfileView profile = requireProfileIfTokenProvided(viewerToken);
        String voterKey = voterKey(profile != null ? profile.id() : null, ip);
        return ResponseEntity.ok(ApiResponse.ok(communityService.votePoll(
                id, body != null ? body.optionId() : null, voterKey)));
    }

    // ------------------------------------------------------------------ Dien dan, Chat cong dong, Thong bao & SSE

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Kenh SSE cong dong real-time (thong bao tong, dien dan, chat)")
    public SseEmitter communityEvents(
            @RequestParam(required = false) String token,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        String resolvedToken = (token != null && !token.isBlank()) ? token : viewerToken;
        return requireForumService().subscribe(resolveUserIdQuietly(resolvedToken));
    }

    @GetMapping("/forum/overview")
    @Operation(summary = "Tong quan dien dan, thong bao tong va sanh chat cong dong")
    public ResponseEntity<ApiResponse<ForumOverview>> forumOverview(
            @RequestParam(required = false) String period,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken) {
        String userId = resolveUserIdQuietly(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(requireForumService().getOverview(userId, period)));
    }

    @PostMapping("/forum/topics")
    @Operation(summary = "Tao chu de thao luan moi tren dien dan")
    public ResponseEntity<ApiResponse<ForumTopicView>> createTopic(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody ForumTopicCreateInput body,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        String shortId = resolveShortId(profile.id());
        return ResponseEntity.ok(ApiResponse.ok(requireForumService().createTopic(
                body, profile.id(), shortId, profile.name(), profile.color())));
    }

    @PatchMapping("/forum/topics/{id}")
    @Operation(summary = "Sua chu de hoac ghim/khoa (Mod/Admin)")
    public ResponseEntity<ApiResponse<ForumTopicView>> updateTopic(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody ForumTopicPatchInput body,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        return ResponseEntity.ok(ApiResponse.ok(
                requireForumService().updateTopic(id, body, profile.id(), false)));
    }

    @PostMapping("/forum/topics/{id}/like")
    @Operation(summary = "Bat/tat thich (tim) chu de dien dan")
    public ResponseEntity<ApiResponse<ForumTopicView>> toggleTopicLike(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        return ResponseEntity.ok(ApiResponse.ok(
                requireForumService().toggleTopicLike(id, profile.id())));
    }

    @DeleteMapping("/forum/topics/{id}")
    @Operation(summary = "Xoa chu de dien dan (chi Mod/Admin toan he thong)")
    public ResponseEntity<ApiResponse<Void>> deleteTopic(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        requireSiteMod(profile.id(), "Chỉ Quản trị viên hoặc Điều phối viên (Mod) mới được xoá chủ đề.");
        requireForumService().deleteTopic(id, profile.id(), false);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/forum/chat")
    @Operation(summary = "Danh sach tin nhan sanh chat hoac chu de dien dan (tu dong xoa > 7 ngay)")
    public ResponseEntity<ApiResponse<List<CommunityChatMessage>>> listForumChat(
            @RequestParam(required = false) String topicId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken) {
        String userId = resolveUserIdQuietly(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(requireForumService().listChatMessages(topicId, userId)));
    }

    @PostMapping("/forum/chat")
    @Operation(summary = "Gui tin nhan vao sanh chat cong dong hoac luong chu de")
    public ResponseEntity<ApiResponse<CommunityChatMessage>> postForumChat(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody CommunityChatInput body,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        String shortId = users != null ? users.shortIdForUser(profile.id()) : null;
        boolean shadowbanned = users != null && users.isShadowbanned(profile.id());
        return ResponseEntity.ok(ApiResponse.ok(requireForumService().postChatMessage(
                body, profile.id(), shortId, profile.name(), profile.color(), shadowbanned, false)));
    }

    @PatchMapping("/forum/chat/{id}")
    @Operation(summary = "Chinh sua tin nhan chat cong dong (Mod)")
    public ResponseEntity<ApiResponse<CommunityChatMessage>> editForumChat(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody CommunityChatPatchInput body,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        return ResponseEntity.ok(ApiResponse.ok(
                requireForumService().editChatMessage(id, body, profile.id(), false)));
    }

    @DeleteMapping("/forum/chat/{id}")
    @Operation(summary = "Xoa tin nhan chat cong dong (chi Mod/Admin toan he thong)")
    public ResponseEntity<ApiResponse<Void>> deleteForumChat(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        requireSiteMod(profile.id(), "Chỉ Quản trị viên hoặc Điều phối viên (Mod) mới được xoá tin nhắn cộng đồng.");
        requireForumService().deleteChatMessage(id, profile.id(), false);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @DeleteMapping("/forum/chat")
    @Operation(summary = "Xoa sach lich su chat trong sanh hoac chu de (Mod)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> clearForumChat(
            @RequestParam(required = false) String topicId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        int removed = requireForumService().clearChatMessages(topicId, profile.id(), false);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("removed", removed)));
    }

    @GetMapping({"/announcements", "/forum/announcements"})
    @Operation(summary = "Danh sach thong bao tong cong dong")
    public ResponseEntity<ApiResponse<List<GlobalAnnouncement>>> listAnnouncements() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(requireForumService().listAnnouncements()));
    }

    @PostMapping({"/announcements", "/forum/announcements"})
    @Operation(summary = "Dang thong bao tong cong dong (Dieu phoi vien Mod)")
    public ResponseEntity<ApiResponse<GlobalAnnouncement>> createAnnouncement(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody AnnouncementCreateInput body,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        String shortId = resolveShortId(profile.id());
        return ResponseEntity.ok(ApiResponse.ok(requireForumService().createAnnouncement(
                body, profile.id(), shortId, profile.name(), false)));
    }

    @DeleteMapping({"/announcements/{id}", "/forum/announcements/{id}"})
    @Operation(summary = "Xoa thong bao tong cong dong (Dieu phoi vien Mod)")
    public ResponseEntity<ApiResponse<Void>> deleteAnnouncement(
            @PathVariable String id,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        requireForumService().deleteAnnouncement(id, profile.id(), false);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/config")
    @Operation(summary = "Doc cau hinh cong dong cong khai (bat/tat Danmaku)")
    public ResponseEntity<ApiResponse<CommunityConfig>> publicCommunityConfig() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(communityService.getCommunityConfig()));
    }

    @PostMapping(value = "/chat/gif", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai len anh GIF cho chat cong dong va binh luan phim (chi Mod hoac Admin)")
    public ResponseEntity<ApiResponse<Map<String, String>>> uploadChatGif(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Admin-Token", required = false) String adminToken,
            @RequestHeader(value = "X-Admin-Session", required = false) String adminSession,
            @RequestParam("file") MultipartFile file,
            HttpServletRequest request) {
        String ip = clientIp(request);
        if ((adminToken != null && !adminToken.isBlank()) || (adminSession != null && !adminSession.isBlank())) {
            requireAdminAuth().verifyTokenOrSession(adminToken, adminSession, "rooms", "create", ip);
        } else {
            ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
            AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
            if (users == null || !users.isUserIdMod(profile.id())) {
                throw new ForbiddenRoleException("Chỉ Điều phối viên (Mod) hoặc Quản trị viên mới được tải ảnh GIF lên.");
            }
        }
        String url = communityService.saveCommunityGif(file);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("url", url)));
    }

    @GetMapping("/media/{fileName}")
    @Operation(summary = "Phuc vu tep GIF cong dong")
    public ResponseEntity<Resource> serveCommunityMedia(@PathVariable String fileName) {
        Path file = communityService.resolveCommunityMediaFile(fileName);
        if (file == null) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp GIF.");
        }
        return ResponseEntity.ok()
                .contentType(MediaType.IMAGE_GIF)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(7)).cachePublic())
                .header("X-Content-Type-Options", "nosniff")
                .body(new FileSystemResource(file));
    }

    @GetMapping(value = "/danmaku/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Kenh SSE nhan Danmaku cho trang xem phim cong khai")
    public SseEmitter danmakuEvents(
            @RequestParam(defaultValue = "kkphim") String provider,
            @RequestParam String slug,
            HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        return requireForumService().subscribeDanmaku(provider, slug);
    }

    @PostMapping("/danmaku")
    @Operation(summary = "Phat Danmaku len trang xem phim cong khai (chi Mod hoac Admin)")
    public ResponseEntity<ApiResponse<DanmakuEvent>> sendDanmaku(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Admin-Token", required = false) String adminToken,
            @RequestHeader(value = "X-Admin-Session", required = false) String adminSession,
            @RequestBody DanmakuInput body,
            HttpServletRequest request) {
        String ip = clientIp(request);
        if ((adminToken != null && !adminToken.isBlank()) || (adminSession != null && !adminSession.isBlank())) {
            AdminPrincipal actor = requireAdminAuth().verifyTokenOrSession(adminToken, adminSession, "rooms", "edit", ip);
            return ResponseEntity.ok(ApiResponse.ok(
                    requireForumService().sendDanmaku(body, null, actor.displayName(), true)));
        }
        ViewerProfileView profile = requireAllowedViewer(viewerToken, request);
        return ResponseEntity.ok(ApiResponse.ok(
                requireForumService().sendDanmaku(body, profile.id(), profile.name(), false)));
    }

    // ------------------------------------------------------------------ helpers

    private AdminAuthService requireAdminAuth() {
        AdminAuthService auth = adminAuthProvider != null ? adminAuthProvider.getIfAvailable() : null;
        if (auth == null) {
            throw new UnauthorizedException("Dịch vụ xác thực quản trị chưa sẵn sàng.");
        }
        return auth;
    }

    private CommunityForumService requireForumService() {
        CommunityForumService svc = forumServiceProvider != null ? forumServiceProvider.getIfAvailable() : null;
        if (svc == null) {
            throw new IllegalStateException("Dịch vụ diễn đàn cộng đồng chưa sẵn sàng.");
        }
        return svc;
    }

    private ViewerProfileView requireAllowedViewer(String viewerToken, HttpServletRequest request) {
        String ip = clientIp(request);
        assertIpAllowed(ip);
        if (viewerToken == null || viewerToken.isBlank()) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên.");
        }
        ViewerProfileView profile = requireProfileIfTokenProvided(viewerToken);
        if (profile == null) {
            throw new UnauthorizedException("Phiên đăng nhập không hợp lệ.");
        }
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        if (users != null) {
            users.assertAccountNotBanned(profile.id());
        }
        return profile;
    }

    private void requireSiteMod(String userId, String message) {
        if (!communityService.isUserMod(userId)) {
            throw new ForbiddenRoleException(message);
        }
    }

    private String resolveShortId(String userId) {
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        return (userId != null && users != null) ? users.shortIdForUser(userId) : null;
    }

    private void assertIpAllowed(String ip) {
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        if (users != null) users.assertIpNotBlocked(ip);
    }

    private ViewerProfileView requireProfileIfTokenProvided(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) return null;
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        return auth != null ? auth.me(viewerToken) : null;
    }

    private String resolveUserIdQuietly(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) return null;
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        return auth != null ? auth.resolveUserIdIfValid(viewerToken) : null;
    }

    private static String voterKey(String userId, String ip) {
        if (userId != null && !userId.isBlank()) return "usr:" + userId.trim();
        return "ip:" + ClientMetaParser.normalizeIp(ip);
    }

    private static String clientIp(HttpServletRequest request) {
        String ip = com.rapphim.warehouse.common.ClientIpResolver.resolve(request);
        return (ip == null || ip.isBlank()) ? "local" : ip;
    }
}
