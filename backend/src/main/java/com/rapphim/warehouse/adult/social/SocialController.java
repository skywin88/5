package com.rapphim.warehouse.adult.social;

import com.rapphim.warehouse.adult.model.AdultDomainModels.DirectMessageRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.FriendshipRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UserBlockRecord;
import com.rapphim.warehouse.adult.social.SocialService.BlockedUserView;
import com.rapphim.warehouse.adult.social.SocialService.DmConversationSummary;
import com.rapphim.warehouse.adult.social.SocialService.FriendRequestsResponse;
import com.rapphim.warehouse.adult.social.SocialService.NotificationsView;
import com.rapphim.warehouse.adult.social.SocialService.PrivacyPatchInput;
import com.rapphim.warehouse.adult.social.SocialService.ProfilePatchInput;
import com.rapphim.warehouse.adult.social.SocialService.SocialProfileView;
import com.rapphim.warehouse.adult.social.SocialService.SocialUserSummary;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.ViewerAuthService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Map;

/**
 * REST API mang xa hoi toan site (/api/v1/social/**), hoat dong doc lap ngoai cong 18+
 * cho ca nguoi dung /phimhay va /phim18 da dang nhap.
 */
@RestController
@RequestMapping("/api/v1/social")
@Tag(name = "Site-Wide Social", description = "Ho so, quyen rieng tu, ket ban, chan, DM va thong bao toan site")
public class SocialController {

    private final SocialService socialService;
    private final ViewerAuthService viewerAuthService;

    public SocialController(SocialService socialService, ViewerAuthService viewerAuthService) {
        this.socialService = socialService;
        this.viewerAuthService = viewerAuthService;
    }

    public record FriendRequestCreateInput(String targetUserId, String handle) {}

    public record DmCreateInput(String body, Long replyToId) {}

    public record DmEditInput(String body) {}

    public record DmReactInput(String emoji) {}

    public record NotificationsReadInput(List<Long> ids) {}

    // ------------------------------------------------------------------ Profiles & Privacy

    @GetMapping("/me/profile")
    @Operation(summary = "Xem ho so xa hoi cua ban than")
    public ResponseEntity<ApiResponse<SocialProfileView>> myProfile(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(socialService.getMyProfile(userId)));
    }

    @PatchMapping("/me/profile")
    @Operation(summary = "Cap nhat @handle va tieu su ho so xa hoi")
    public ResponseEntity<ApiResponse<SocialProfileView>> patchProfile(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) ProfilePatchInput body
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.updateProfile(userId, body)));
    }

    @PatchMapping("/me/privacy")
    @Operation(summary = "Cap nhat cai dat quyen rieng tu xa hoi")
    public ResponseEntity<ApiResponse<SocialProfileView>> patchPrivacy(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) PrivacyPatchInput body
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.updatePrivacy(userId, body)));
    }

    @GetMapping("/users/search")
    @Operation(summary = "Tim kiem nguoi dung theo handle hoac ten hien thi (bo qua nguoi bi chan/rieng tu)")
    public ResponseEntity<ApiResponse<List<SocialUserSummary>>> searchUsers(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestParam(value = "q", required = false) String q
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.searchUsers(userId, q)));
    }

    @GetMapping("/users/{handle}")
    @Operation(summary = "Xem ho so cong khai cua nguoi dung theo @handle")
    public ResponseEntity<ApiResponse<SocialProfileView>> getUserByHandle(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("handle") String handle
    ) {
        String userId = viewerToken != null && !viewerToken.isBlank()
                ? requireViewer(viewerToken)
                : null;
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(socialService.getUserByHandle(userId, handle)));
    }

    // ------------------------------------------------------------------ Friendships

    @GetMapping("/friends")
    @Operation(summary = "Danh sach ban be")
    public ResponseEntity<ApiResponse<List<SocialUserSummary>>> listFriends(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.listFriends(userId)));
    }

    @GetMapping("/friends/requests")
    @Operation(summary = "Danh sach loi moi ket ban den va da gui")
    public ResponseEntity<ApiResponse<FriendRequestsResponse>> listFriendRequests(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.listFriendRequests(userId)));
    }

    @GetMapping("/friends/suggestions")
    @Operation(summary = "Goi y ket ban")
    public ResponseEntity<ApiResponse<List<SocialUserSummary>>> listFriendSuggestions(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.listFriendSuggestions(userId)));
    }

    @PostMapping("/friends/requests")
    @Operation(summary = "Gui loi moi ket ban")
    public ResponseEntity<ApiResponse<FriendshipRecord>> sendFriendRequest(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) FriendRequestCreateInput body
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.sendFriendRequest(
                userId,
                body != null ? body.targetUserId() : null,
                body != null ? body.handle() : null
        )));
    }

    @PostMapping("/friends/requests/{id}/accept")
    @Operation(summary = "Chap nhan loi moi ket ban")
    public ResponseEntity<ApiResponse<FriendshipRecord>> acceptFriendRequest(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("id") long id
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.respondFriendRequest(id, userId, "accept")));
    }

    @PostMapping("/friends/requests/{id}/decline")
    @Operation(summary = "Tu choi loi moi ket ban")
    public ResponseEntity<ApiResponse<FriendshipRecord>> declineFriendRequest(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("id") long id
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.respondFriendRequest(id, userId, "decline")));
    }

    @PostMapping("/friends/requests/{id}/cancel")
    @Operation(summary = "Huy loi moi ket ban da gui")
    public ResponseEntity<ApiResponse<FriendshipRecord>> cancelFriendRequest(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("id") long id
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.respondFriendRequest(id, userId, "cancel")));
    }

    @DeleteMapping("/friends/{userId}")
    @Operation(summary = "Huy ket ban")
    public ResponseEntity<ApiResponse<Map<String, Object>>> removeFriend(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("userId") String peerUserId
    ) {
        String userId = requireViewer(viewerToken);
        socialService.removeFriend(userId, peerUserId);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("removed", true, "userId", peerUserId)));
    }

    // ------------------------------------------------------------------ Blocks

    @GetMapping("/blocks")
    @Operation(summary = "Danh sach nguoi dung da chan")
    public ResponseEntity<ApiResponse<List<BlockedUserView>>> listBlocks(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.listBlocks(userId)));
    }

    @PostMapping("/blocks/{userId}")
    @Operation(summary = "Chan nguoi dung va tu dong go quan he ban be")
    public ResponseEntity<ApiResponse<UserBlockRecord>> blockUser(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("userId") String targetUserId
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.blockUser(userId, targetUserId)));
    }

    @DeleteMapping("/blocks/{userId}")
    @Operation(summary = "Bo chan nguoi dung")
    public ResponseEntity<ApiResponse<Map<String, Object>>> unblockUser(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("userId") String targetUserId
    ) {
        String userId = requireViewer(viewerToken);
        socialService.unblockUser(userId, targetUserId);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("unblocked", true, "userId", targetUserId)));
    }

    // ------------------------------------------------------------------ Direct Messages

    @GetMapping("/dm/conversations")
    @Operation(summary = "Danh sach hoi thoai DM da co tin nhan, sap xep theo tin moi nhat")
    public ResponseEntity<ApiResponse<List<DmConversationSummary>>> listDmConversations(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(socialService.listDmConversations(userId)));
    }

    @GetMapping("/dm/{peerUserId}")
    @Operation(summary = "Doc lich su tin nhan rieng voi mot nguoi dung (ho tro phan trang beforeId/limit)")
    public ResponseEntity<ApiResponse<List<DirectMessageRecord>>> getDm(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("peerUserId") String peerUserId,
            @RequestParam(value = "beforeId", required = false) Long beforeId,
            @RequestParam(value = "limit", required = false) Integer limit
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(socialService.getDmConversation(userId, peerUserId, beforeId, limit)));
    }

    @PostMapping("/dm/{peerUserId}")
    @Operation(summary = "Gui tin nhan rieng (kiem tra chan, tu cam, replyToId va co dmEnabled)")
    public ResponseEntity<ApiResponse<DirectMessageRecord>> sendDm(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("peerUserId") String peerUserId,
            @RequestBody(required = false) DmCreateInput body
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.sendDm(
                userId,
                peerUserId,
                body != null ? body.body() : "",
                body != null ? body.replyToId() : null
        )));
    }

    @PostMapping("/dm/{peerUserId}/messages/{msgId}/react")
    @Operation(summary = "Bat/tat cam xuc emoji cho tin nhan DM")
    public ResponseEntity<ApiResponse<DirectMessageRecord>> reactDmMessage(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("peerUserId") String peerUserId,
            @PathVariable("msgId") long msgId,
            @RequestBody(required = false) DmReactInput body
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.toggleDmReaction(
                userId, peerUserId, msgId, body != null ? body.emoji() : "")));
    }

    @PatchMapping("/dm/{peerUserId}/messages/{msgId}")
    @Operation(summary = "Chinh sua tin nhan DM cua chinh minh")
    public ResponseEntity<ApiResponse<DirectMessageRecord>> editDmMessage(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("peerUserId") String peerUserId,
            @PathVariable("msgId") long msgId,
            @RequestBody(required = false) DmEditInput body
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.editDmMessage(
                userId, peerUserId, msgId, body != null ? body.body() : "")));
    }

    @DeleteMapping("/dm/{peerUserId}/messages/{msgId}")
    @Operation(summary = "Xoa mem tin nhan DM cua chinh minh")
    public ResponseEntity<ApiResponse<DirectMessageRecord>> deleteDmMessage(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("peerUserId") String peerUserId,
            @PathVariable("msgId") long msgId
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(socialService.deleteDmMessage(userId, peerUserId, msgId)));
    }

    @PostMapping("/dm/{peerUserId}/typing")
    @Operation(summary = "Phat tin hieu dang nhap tin nhan qua SSE (gioi han tan suat, khong ghi dia)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> typingDm(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @PathVariable("peerUserId") String peerUserId
    ) {
        String userId = requireViewer(viewerToken);
        boolean sent = socialService.sendDmTyping(userId, peerUserId);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("sent", sent)));
    }

    // ------------------------------------------------------------------ Notifications & SSE

    @GetMapping("/notifications")
    @Operation(summary = "Danh sach thong bao xa hoi")
    public ResponseEntity<ApiResponse<NotificationsView>> notifications(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(socialService.listNotifications(userId)));
    }

    @PostMapping("/notifications/read")
    @Operation(summary = "Danh dau thong bao da doc")
    public ResponseEntity<ApiResponse<NotificationsView>> readNotifications(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) NotificationsReadInput body
    ) {
        String userId = requireViewer(viewerToken);
        return ResponseEntity.ok(ApiResponse.ok(
                socialService.markNotificationsRead(userId, body != null ? body.ids() : null)));
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Luong SSE nhan thong bao va DM thoi gian thuc")
    public SseEmitter events(
            @RequestHeader(value = "X-Viewer-Token", required = false) String headerToken,
            @RequestParam(value = "token", required = false) String queryToken,
            HttpServletResponse response
    ) {
        String effectiveToken = (headerToken != null && !headerToken.isBlank()) ? headerToken : queryToken;
        String userId = requireViewer(effectiveToken);
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        return socialService.subscribeEvents(userId);
    }

    private String requireViewer(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên.");
        }
        String userId = viewerAuthService.resolveUserIdIfValid(viewerToken);
        if (userId == null) {
            throw new UnauthorizedException("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        }
        socialService.touchUserActivity(userId);
        return userId;
    }
}
