package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.WatchRoomService;
import com.rapphim.warehouse.service.WatchRoomService.ChatInput;
import com.rapphim.warehouse.service.WatchRoomService.ChatMessage;
import com.rapphim.warehouse.service.WatchRoomService.ChatRateLimitException;
import com.rapphim.warehouse.service.WatchRoomService.CreateRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.EpisodeInput;
import com.rapphim.warehouse.service.WatchRoomService.InvalidPasswordException;
import com.rapphim.warehouse.service.WatchRoomService.JoinResult;
import com.rapphim.warehouse.service.WatchRoomService.JoinRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.MemberView;
import com.rapphim.warehouse.service.WatchRoomService.ModerateMemberInput;
import com.rapphim.warehouse.service.WatchRoomService.MovieInput;
import com.rapphim.warehouse.service.WatchRoomService.PlaybackInput;
import com.rapphim.warehouse.service.WatchRoomService.PublicRoomInfo;
import com.rapphim.warehouse.service.WatchRoomService.RoomCapacityException;
import com.rapphim.warehouse.service.WatchRoomService.RoomForbiddenException;
import com.rapphim.warehouse.service.WatchRoomService.RoomInviteInput;
import com.rapphim.warehouse.service.WatchRoomService.RoomInviteResult;
import com.rapphim.warehouse.service.WatchRoomService.RoomSnapshot;
import com.rapphim.warehouse.service.WatchRoomService.RoomTokenException;
import com.rapphim.warehouse.service.WatchRoomService.SettingsInput;
import com.rapphim.warehouse.service.WatchRoomService.VoiceSignalInput;
import com.rapphim.warehouse.service.WatchRoomService.VoiceStateInput;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBlockedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.ViewerBannedException;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.CommunityModels;
import com.rapphim.warehouse.service.admin.CommunityModels.DanmakuEvent;
import com.rapphim.warehouse.service.admin.CommunityModels.DanmakuInput;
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
 * REST API va kenh SSE cho tinh nang Xem chung (Watch Together).
 */
@RestController
@RequestMapping("/api/v1/rooms")
@Tag(name = "Watch Together", description = "Tao phong, tham gia, dong bo phat va chat thoi gian thuc")
public class WatchRoomController {

    private final WatchRoomService watchRoomService;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdminAuthService> adminAuthProvider;

    @Autowired
    public WatchRoomController(WatchRoomService watchRoomService,
                               ObjectProvider<ViewerAuthService> viewerAuthProvider,
                               ObjectProvider<AdminUsersService> adminUsersProvider,
                               ObjectProvider<AdminAuthService> adminAuthProvider) {
        this.watchRoomService = watchRoomService;
        this.viewerAuthProvider = viewerAuthProvider;
        this.adminUsersProvider = adminUsersProvider;
        this.adminAuthProvider = adminAuthProvider;
    }

    @ExceptionHandler(InvalidPasswordException.class)
    public ResponseEntity<ApiError> handleInvalidPassword(InvalidPasswordException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiError.of(401, "INVALID_ROOM_PASSWORD", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(RoomForbiddenException.class)
    public ResponseEntity<ApiError> handleForbidden(RoomForbiddenException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "ROOM_FORBIDDEN", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(RoomTokenException.class)
    public ResponseEntity<ApiError> handleTokenInvalid(RoomTokenException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiError.of(401, "ROOM_TOKEN_INVALID", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(RoomCapacityException.class)
    public ResponseEntity<ApiError> handleRoomFull(RoomCapacityException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(ApiError.of(409, "ROOM_FULL", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(ChatRateLimitException.class)
    public ResponseEntity<ApiError> handleChatRateLimit(ChatRateLimitException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, "CHAT_RATE_LIMITED", ex.getMessage(), request.getRequestURI()));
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
    public ResponseEntity<ApiError> handleForbiddenRole(ForbiddenRoleException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "FORBIDDEN", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(AdminRateLimitException.class)
    public ResponseEntity<ApiError> handleAdminRateLimit(AdminRateLimitException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, "TOO_MANY_ATTEMPTS", ex.getMessage(), request.getRequestURI()));
    }

    @GetMapping("/ice-config")
    @Operation(summary = "Lay danh sach STUN/TURN cho kenh voice WebRTC")
    public ResponseEntity<ApiResponse<Map<String, Object>>> iceConfig(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Room-Token", required = false) String roomToken,
            @RequestParam(value = "roomId", required = false) String roomId,
            @RequestHeader(value = "X-Admin-Token", required = false) String adminToken,
            @RequestHeader(value = "X-Admin-Session", required = false) String adminSession,
            HttpServletRequest request) {
        String clientIp = request != null ? extractClientIp(request) : "local";
        return buildIceConfigResponse(
                viewerToken,
                roomToken,
                roomId,
                adminToken,
                adminSession,
                clientIp,
                System.getenv("RAPPHIM_STUN_URLS"),
                System.getenv("RAPPHIM_TURN_URLS"),
                System.getenv("RAPPHIM_TURN_USER"),
                System.getenv("RAPPHIM_TURN_CREDENTIAL")
        );
    }

    ResponseEntity<ApiResponse<Map<String, Object>>> buildIceConfigResponse(
            String viewerToken, String roomToken, String roomId,
            String adminToken, String adminSession, String clientIp,
            String stunRaw, String turnRaw, String turnUser, String turnCred) {
        boolean includeTurn = hasTurnAccess(viewerToken, roomToken, roomId, adminToken, adminSession, clientIp);
        List<Map<String, Object>> servers = new java.util.ArrayList<>();
        List<String> stunUrls = (stunRaw != null && !stunRaw.isBlank())
                ? java.util.Arrays.stream(stunRaw.split(","))
                        .map(String::trim).filter(s -> !s.isEmpty()).toList()
                : List.of("stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302");
        if (!stunUrls.isEmpty()) {
            servers.add(Map.of("urls", stunUrls));
        }
        if (includeTurn && turnRaw != null && !turnRaw.isBlank()) {
            List<String> turnUrls = java.util.Arrays.stream(turnRaw.split(","))
                    .map(String::trim).filter(s -> !s.isEmpty()).toList();
            if (!turnUrls.isEmpty()) {
                Map<String, Object> turn = new java.util.LinkedHashMap<>();
                turn.put("urls", turnUrls);
                if (turnUser != null && !turnUser.isBlank()) turn.put("username", turnUser.trim());
                if (turnCred != null && !turnCred.isBlank()) turn.put("credential", turnCred.trim());
                servers.add(turn);
            }
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("iceServers", servers)));
    }

    private boolean hasTurnAccess(String viewerToken, String roomToken, String roomId,
                                  String adminToken, String adminSession, String clientIp) {
        if (viewerToken != null && !viewerToken.isBlank()) {
            String[] viewer = resolveViewerIdentity(viewerToken);
            if (viewer[0] != null) {
                return true;
            }
        }
        if (roomToken != null && !roomToken.isBlank()
                && watchRoomService.isValidRoomToken(roomToken, roomId)) {
            return true;
        }
        if ((adminToken != null && !adminToken.isBlank()) || (adminSession != null && !adminSession.isBlank())) {
            AdminAuthService adminAuth = adminAuthProvider != null ? adminAuthProvider.getIfAvailable() : null;
            if (adminAuth != null) {
                try {
                    adminAuth.verifyTokenOrSession(adminToken, adminSession, "rooms", "view", clientIp);
                    return true;
                } catch (RuntimeException ignored) {
                    // Token/session quan tri khong hop le -> chi tra STUN cong khai
                }
            }
        }
        return false;
    }

    @GetMapping("")
    @Operation(summary = "Danh sach phong xem chung cong khai va phong do ban tao")
    public ResponseEntity<ApiResponse<List<PublicRoomInfo>>> listRooms(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken) {
        String[] viewer = resolveViewerIdentity(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(watchRoomService.listLobbyRooms(viewer[0])));
    }

    @PostMapping("")
    @Operation(summary = "Tao phong xem chung moi")
    public ResponseEntity<ApiResponse<JoinResult>> createRoom(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody CreateRoomInput body,
            HttpServletRequest request) {
        String[] viewer = resolveViewerIdentity(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(watchRoomService.createRoom(
                body, extractClientIp(request), request.getHeader("User-Agent"), viewer[0], viewer[1])));
    }

    @GetMapping("/{roomId}")
    @Operation(summary = "Lay thong tin cong khai cua phong xem chung")
    public ResponseEntity<ApiResponse<PublicRoomInfo>> getPublicInfo(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken) {
        String[] viewer = resolveViewerIdentity(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(watchRoomService.getPublicInfo(roomId, viewer[0])));
    }

    @DeleteMapping("/{roomId}")
    @Operation(summary = "Dong va xoa phong xem chung (Chu phong, Mod hoac Quan tri vien)")
    public ResponseEntity<ApiResponse<Void>> deleteRoom(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Admin-Token", required = false) String adminToken,
            @RequestHeader(value = "X-Admin-Session", required = false) String adminSession,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        if ((adminToken != null && !adminToken.isBlank()) || (adminSession != null && !adminSession.isBlank())) {
            AdminAuthService adminAuth = adminAuthProvider != null ? adminAuthProvider.getIfAvailable() : null;
            if (adminAuth == null) {
                throw new UnauthorizedException("Dịch vụ xác thực quản trị chưa sẵn sàng.");
            }
            adminAuth.verifyTokenOrSession(adminToken, adminSession, "rooms", "delete", ip);
            watchRoomService.closeRoomByAdmin(roomId, "Phòng đã bị đóng bởi quản trị viên.");
            return ResponseEntity.ok(ApiResponse.ok(null));
        }
        String userId = requireViewerUserId(viewerToken);
        watchRoomService.closeRoomByViewer(roomId, userId, ip);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @PostMapping("/{roomId}/join")
    @Operation(summary = "Tham gia phong xem chung")
    public ResponseEntity<ApiResponse<JoinResult>> joinRoom(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) JoinRoomInput body,
            HttpServletRequest request) {
        String[] viewer = resolveViewerIdentity(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(watchRoomService.joinRoom(
                roomId, body, extractClientIp(request), request.getHeader("User-Agent"), viewer[0], viewer[1])));
    }

    @GetMapping(value = "/{roomId}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Dang ky luong SSE nhan trang thai phat, thanh vien va chat")
    public SseEmitter events(
            @PathVariable String roomId,
            @RequestParam(required = false) String token,
            @RequestHeader(value = "X-Room-Token", required = false) String headerToken,
            HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        String resolvedToken = (token != null && !token.isBlank()) ? token : headerToken;
        return watchRoomService.subscribe(roomId, resolvedToken);
    }

    @GetMapping("/{roomId}/snapshot")
    @Operation(summary = "Lay anh chup trang thai hien tai cua phong (fallback khi SSE tre)")
    public ResponseEntity<ApiResponse<RoomSnapshot>> getSnapshot(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(watchRoomService.getSnapshot(roomId, token)));
    }

    @PostMapping("/{roomId}/playback")
    @Operation(summary = "Dieu khien trang thai phat (play, pause, seek, rate, anchor)")
    public ResponseEntity<ApiResponse<RoomSnapshot>> updatePlayback(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token,
            @RequestBody PlaybackInput body) {
        return ResponseEntity.ok(ApiResponse.ok(watchRoomService.updatePlayback(roomId, token, body)));
    }

    @PostMapping("/{roomId}/episode")
    @Operation(summary = "Chuyen server hoac tap phim trong phong")
    public ResponseEntity<ApiResponse<RoomSnapshot>> changeEpisode(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token,
            @RequestBody EpisodeInput body) {
        return ResponseEntity.ok(ApiResponse.ok(watchRoomService.changeEpisode(roomId, token, body)));
    }

    @PostMapping("/{roomId}/movie")
    @Operation(summary = "Doi phim dang xem cho ca phong")
    public ResponseEntity<ApiResponse<RoomSnapshot>> changeMovie(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token,
            @RequestBody MovieInput body) {
        return ResponseEntity.ok(ApiResponse.ok(watchRoomService.changeMovie(roomId, token, body)));
    }

    @PostMapping("/{roomId}/settings")
    @Operation(summary = "Cap nhat cai dat phong (chi chu phong)")
    public ResponseEntity<ApiResponse<RoomSnapshot>> updateSettings(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token,
            @RequestBody SettingsInput body) {
        return ResponseEntity.ok(ApiResponse.ok(watchRoomService.updateSettings(roomId, token, body)));
    }

    @PostMapping("/{roomId}/mute")
    @Operation(summary = "Chu phong hoac Mod cam/mo chat mot thanh vien trong phong")
    public ResponseEntity<ApiResponse<MemberView>> muteMember(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Room-Token", required = false) String roomToken,
            @RequestBody ModerateMemberInput body) {
        String userId = requireViewerUserId(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(
                watchRoomService.muteMemberByHost(roomId, userId, roomToken, body)));
    }

    @PostMapping("/{roomId}/voice-mute")
    @Operation(summary = "Chu phong hoac Mod cam/mo mic mot thanh vien trong phong")
    public ResponseEntity<ApiResponse<MemberView>> voiceMuteMember(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Room-Token", required = false) String roomToken,
            @RequestBody ModerateMemberInput body) {
        String userId = requireViewerUserId(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(
                watchRoomService.voiceMuteMemberByHost(roomId, userId, roomToken, body)));
    }

    @PostMapping("/{roomId}/voice-state")
    @Operation(summary = "Thanh vien bat hoac tat mic trong phong xem chung")
    public ResponseEntity<ApiResponse<MemberView>> updateVoiceState(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token,
            @RequestBody VoiceStateInput body) {
        return ResponseEntity.ok(ApiResponse.ok(
                watchRoomService.updateVoiceState(roomId, token, body)));
    }

    @PostMapping("/{roomId}/voice-signal")
    @Operation(summary = "Chuyen tiep tin hieu WebRTC (offer/answer/ice) cho kenh voice xem chung")
    public ResponseEntity<ApiResponse<Map<String, Object>>> relayVoiceSignal(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token,
            @RequestBody VoiceSignalInput body) {
        boolean sent = watchRoomService.relayVoiceSignal(roomId, token, body);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("sent", sent, "queued", !sent)));
    }

    @PostMapping("/{roomId}/invite")
    @Operation(summary = "Moi thanh vien khac vao phong xem chung qua thong bao thoi gian thuc")
    public ResponseEntity<ApiResponse<RoomInviteResult>> inviteMember(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) RoomInviteInput body,
            HttpServletRequest request) {
        String userId = requireViewerUserId(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(
                watchRoomService.inviteUser(roomId, userId, extractClientIp(request), body)));
    }

    @PostMapping("/{roomId}/kick")
    @Operation(summary = "Chu phong hoac Mod moi mot thanh vien ra khoi phong")
    public ResponseEntity<ApiResponse<Map<String, Object>>> kickMember(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Room-Token", required = false) String roomToken,
            @RequestBody ModerateMemberInput body) {
        String userId = requireViewerUserId(viewerToken);
        watchRoomService.kickMemberByHost(roomId, userId, roomToken, body);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("kicked", true)));
    }

    @PostMapping("/{roomId}/chat")
    @Operation(summary = "Gui tin nhan chat trong phong")
    public ResponseEntity<ApiResponse<ChatMessage>> sendChat(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token,
            @RequestBody ChatInput body) {
        return ResponseEntity.ok(ApiResponse.ok(watchRoomService.sendChat(roomId, token, body)));
    }

    @PostMapping(value = "/{roomId}/chat/gif", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai len anh GIF chat trong phong xem chung (chi thanh vien Mod)")
    public ResponseEntity<ApiResponse<Map<String, String>>> uploadChatGif(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Room-Token", required = false) String roomToken,
            @RequestParam("file") MultipartFile file,
            HttpServletRequest request) {
        String userId = requireViewerUserId(viewerToken);
        String url = watchRoomService.saveRoomGif(roomId, userId, roomToken, extractClientIp(request), file);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("url", url)));
    }

    @GetMapping("/{roomId}/media/{fileName}")
    @Operation(summary = "Phuc vu tep anh cua phong xem chung")
    public ResponseEntity<Resource> serveRoomMedia(
            @PathVariable String roomId,
            @PathVariable String fileName) {
        Path file = watchRoomService.resolveRoomMediaFile(roomId, fileName);
        if (file == null) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp ảnh trong phòng.");
        }
        MediaType mediaType = CommunityModels.mediaTypeForRoomFile(file.getFileName().toString());
        return ResponseEntity.ok()
                .contentType(mediaType)
                .cacheControl(CacheControl.maxAge(Duration.ofDays(7)).cachePublic())
                .header("X-Content-Type-Options", "nosniff")
                .body(new FileSystemResource(file));
    }

    @PostMapping("/{roomId}/danmaku")
    @Operation(summary = "Phat Danmaku trong phong xem chung (chi Mod hoac Admin)")
    public ResponseEntity<ApiResponse<DanmakuEvent>> sendDanmaku(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Admin-Token", required = false) String adminToken,
            @RequestHeader(value = "X-Admin-Session", required = false) String adminSession,
            @RequestBody DanmakuInput body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        if ((adminToken != null && !adminToken.isBlank()) || (adminSession != null && !adminSession.isBlank())) {
            AdminAuthService adminAuth = adminAuthProvider != null ? adminAuthProvider.getIfAvailable() : null;
            if (adminAuth == null) {
                throw new UnauthorizedException("Dịch vụ xác thực quản trị chưa sẵn sàng.");
            }
            AdminPrincipal actor = adminAuth.verifyTokenOrSession(adminToken, adminSession, "rooms", "edit", ip);
            return ResponseEntity.ok(ApiResponse.ok(
                    watchRoomService.sendDanmakuByAdmin(roomId, body, actor.displayName())));
        }
        String userId = requireViewerUserId(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(
                watchRoomService.sendDanmakuByViewer(roomId, userId, ip, body)));
    }

    @PostMapping("/{roomId}/leave")
    @Operation(summary = "Roi phong xem chung")
    public ResponseEntity<ApiResponse<Void>> leaveRoom(
            @PathVariable String roomId,
            @RequestHeader(value = "X-Room-Token", required = false) String token) {
        watchRoomService.leaveRoom(roomId, token);
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    private String requireViewerUserId(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên.");
        }
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (viewerAuth == null) {
            throw new UnauthorizedException("Dịch vụ xác thực thành viên chưa sẵn sàng.");
        }
        return viewerAuth.authenticateTokenUserId(viewerToken);
    }

    private String[] resolveViewerIdentity(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) {
            return new String[]{null, null};
        }
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (viewerAuth == null) {
            return new String[]{null, null};
        }
        String userId = null;
        try {
            userId = viewerAuth.authenticateTokenUserId(viewerToken);
        } catch (UnauthorizedException ignored) {
            // Token het han hoac sai -> xu ly nhu khach
        }
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        String shortId = (userId != null && users != null) ? users.shortIdForUser(userId) : null;
        return new String[]{userId, shortId};
    }

    private static String extractClientIp(HttpServletRequest request) {
        String ip = com.rapphim.warehouse.common.ClientIpResolver.resolve(request);
        return (ip == null || ip.isBlank()) ? "local" : ip;
    }
}
