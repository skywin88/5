package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.WatchRoomService;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminCommunityService;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.*;
import com.rapphim.warehouse.service.admin.AdminRoomsService;
import com.rapphim.warehouse.service.admin.CommunityForumService;
import com.rapphim.warehouse.service.admin.CommunityModels.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;

/**
 * REST API quan tri v2 cho giam sat Phong xem chung (WatchRoom) va Cong dong
 * (binh luan, bo loc regex, bao cao loi, danh gia phim, khao sat Poll) theo quyen RBAC {@code rooms}.
 */
@RestController
@RequestMapping("/api/v1/admin/v2")
@Tag(name = "Quan tri Phong & Cong dong v2", description = "Giam sat WatchRoom live, binh luan, bo loc regex, bao cao loi, danh gia va Poll")
public class AdminCommunityController {

    private final AdminAuthService adminAuth;
    private final AdminRoomsService adminRooms;
    private final AdminCommunityService adminCommunity;
    private final ObjectProvider<CommunityForumService> forumServiceProvider;
    private final ObjectProvider<WatchRoomService> watchRoomProvider;
    private final AuditService audit;

    public AdminCommunityController(AdminAuthService adminAuth, AdminRoomsService adminRooms,
                                    AdminCommunityService adminCommunity, AuditService audit) {
        this(adminAuth, adminRooms, adminCommunity, null, null, audit);
    }

    public AdminCommunityController(AdminAuthService adminAuth, AdminRoomsService adminRooms,
                                    AdminCommunityService adminCommunity,
                                    ObjectProvider<CommunityForumService> forumServiceProvider,
                                    AuditService audit) {
        this(adminAuth, adminRooms, adminCommunity, forumServiceProvider, null, audit);
    }

    @Autowired
    public AdminCommunityController(AdminAuthService adminAuth, AdminRoomsService adminRooms,
                                    AdminCommunityService adminCommunity,
                                    ObjectProvider<CommunityForumService> forumServiceProvider,
                                    ObjectProvider<WatchRoomService> watchRoomProvider,
                                    AuditService audit) {
        this.adminAuth = adminAuth;
        this.adminRooms = adminRooms;
        this.adminCommunity = adminCommunity;
        this.forumServiceProvider = forumServiceProvider;
        this.watchRoomProvider = watchRoomProvider;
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

    // ------------------------------------------------------------------ WatchRoom Live Control

    @GetMapping("/rooms") @Operation(summary = "Danh sach cac phong xem chung dang hoat dong")
    public ResponseEntity<ApiResponse<List<AdminRoomSummary>>> listRooms(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminRooms.listRooms()));
    }

    @GetMapping("/rooms/config") @Operation(summary = "Doc cau hinh toan cuc phong xem chung")
    public ResponseEntity<ApiResponse<RoomGlobalConfig>> getRoomsConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminRooms.getConfig()));
    }

    @PostMapping("/rooms/config") @Operation(summary = "Cap nhat cau hinh toan cuc phong xem chung")
    public ResponseEntity<ApiResponse<RoomGlobalConfig>> saveRoomsConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody RoomGlobalConfigInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        RoomGlobalConfig saved = adminRooms.updateConfig(body);
        audit.record(req, "rooms.config.save", actor.actor(), true,
                "allow=" + saved.allowCreateRoom() + ", maxRooms=" + saved.maxRooms());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @GetMapping("/rooms/{roomId}") @Operation(summary = "Chi tiet phong xem chung")
    public ResponseEntity<ApiResponse<AdminRoomDetail>> roomDetail(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminRooms.getRoomDetail(roomId)));
    }

    @PostMapping("/rooms/{roomId}/notice") @Operation(summary = "Phat thong bao khan vao phong xem chung")
    public ResponseEntity<ApiResponse<RoomNoticeResult>> sendRoomNotice(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, @RequestBody RoomNoticeInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        RoomNoticeResult res = adminRooms.sendNotice(roomId, body != null ? body.message() : null);
        audit.record(req, "rooms.notice", res.roomId(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(res));
    }

    @PostMapping("/rooms/{roomId}/control") @Operation(summary = "Dieu khien phat (play/pause) hoac dong phong xem chung")
    public ResponseEntity<ApiResponse<RoomControlResult>> controlRoom(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, @RequestBody RoomControlInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        RoomControlResult res = adminRooms.controlRoom(roomId, body);
        audit.record(req, "rooms.control", res.roomId(), true, actor.actor() + ": " + res.action());
        return ResponseEntity.ok(ApiResponse.ok(res));
    }

    @PostMapping("/rooms/{roomId}/members/{memberId}/mute")
    @Operation(summary = "Tat tieng hoac bo tat tieng chat mot thanh vien")
    public ResponseEntity<ApiResponse<AdminRoomMember>> muteMember(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, @PathVariable String memberId,
            @RequestBody(required = false) MuteMemberInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        boolean muted = body == null || body.muted() == null || body.muted();
        AdminRoomMember updated = adminRooms.muteMember(roomId, memberId, muted);
        audit.record(req, "rooms.member.mute", roomId + "/" + memberId, true, actor.actor() + ": muted=" + muted);
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/rooms/{roomId}/members/{memberId}/voice-mute")
    @Operation(summary = "Cam hoac mo mic mot thanh vien trong phong xem chung")
    public ResponseEntity<ApiResponse<AdminRoomMember>> voiceMuteMember(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, @PathVariable String memberId,
            @RequestBody(required = false) VoiceMuteMemberInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        boolean voiceMuted = body == null || body.voiceMuted() == null || body.voiceMuted();
        AdminRoomMember updated = adminRooms.voiceMuteMember(roomId, memberId, voiceMuted);
        audit.record(req, "rooms.member.voice_mute", roomId + "/" + memberId, true, actor.actor() + ": voiceMuted=" + voiceMuted);
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PostMapping("/rooms/{roomId}/members/{memberId}/kick")
    @Operation(summary = "Duoi thanh vien khoi phong va tuy chon chan IP trong phong")
    public ResponseEntity<ApiResponse<Map<String, Object>>> kickMember(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, @PathVariable String memberId,
            @RequestBody(required = false) KickMemberInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        boolean banIp = body != null && Boolean.TRUE.equals(body.banIp());
        adminRooms.kickMember(roomId, memberId, banIp, body != null ? body.reason() : null);
        audit.record(req, "rooms.member.kick", roomId + "/" + memberId, true, actor.actor() + ": banIp=" + banIp);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("kicked", true, "memberId", memberId, "banIp", banIp)));
    }

    @DeleteMapping("/rooms/{roomId}/chat/{messageId}")
    @Operation(summary = "Xoa mot tin nhan chat trong phong")
    public ResponseEntity<ApiResponse<Void>> deleteRoomChatMessage(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, @PathVariable String messageId, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        adminRooms.deleteChatMessage(roomId, messageId);
        audit.record(req, "rooms.chat.delete", roomId + "/" + messageId, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @DeleteMapping("/rooms/{roomId}/chat")
    @Operation(summary = "Xoa toan bo lich su chat trong phong")
    public ResponseEntity<ApiResponse<Void>> clearRoomChat(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        adminRooms.clearChat(roomId);
        audit.record(req, "rooms.chat.clear", roomId, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @DeleteMapping("/rooms/{roomId}")
    @Operation(summary = "Dong ngay lap tuc mot phong xem chung")
    public ResponseEntity<ApiResponse<Void>> closeRoom(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        adminRooms.closeRoom(roomId, null);
        audit.record(req, "rooms.close", roomId, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    // ------------------------------------------------------------------ Community Moderation & Polls

    @GetMapping("/community/comments") @Operation(summary = "Danh sach binh luan kem bo loc")
    public ResponseEntity<ApiResponse<List<CommentItem>>> listComments(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String status, @RequestParam(required = false) String q, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminCommunity.listAdminComments(status, q)));
    }

    @PatchMapping("/community/comments/{id}") @Operation(summary = "Duyet, an, ghim hoac phan hoi binh luan")
    public ResponseEntity<ApiResponse<CommentItem>> patchComment(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, @RequestBody CommentPatchInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        CommentItem updated = adminCommunity.patchComment(id, body);
        audit.record(req, "community.comment.patch", id, true, actor.actor() + ": status=" + updated.status());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/community/comments/{id}") @Operation(summary = "Xoa vinh vien mot binh luan")
    public ResponseEntity<ApiResponse<Void>> deleteComment(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        if (!adminCommunity.deleteComment(id)) {
            throw new ResourceNotFoundException("COMMENT_NOT_FOUND", "Không tìm thấy bình luận.");
        }
        audit.record(req, "community.comment.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/community/filters") @Operation(summary = "Doc cau hinh bo loc tu dong va regex")
    public ResponseEntity<ApiResponse<FilterConfig>> getFilters(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminCommunity.getFilterConfig()));
    }

    @PostMapping("/community/filters") @Operation(summary = "Luu cau hinh bo loc tu khoa, chan lien ket va regex")
    public ResponseEntity<ApiResponse<FilterConfig>> saveFilters(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody FilterConfig body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        FilterConfig saved = adminCommunity.saveFilterConfig(body);
        audit.record(req, "community.filters.save", actor.actor(), true,
                "keywords=" + saved.blockedKeywords().size() + ", regex=" + saved.regexPatterns().size());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @GetMapping("/community/reports") @Operation(summary = "Danh sach bao cao loi tu nguoi xem")
    public ResponseEntity<ApiResponse<List<ErrorReportItem>>> listReports(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String status, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminCommunity.listReports(status)));
    }

    @PatchMapping("/community/reports/{id}") @Operation(summary = "Cap nhat trang thai xu ly bao cao loi")
    public ResponseEntity<ApiResponse<ErrorReportItem>> patchReport(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, @RequestBody ReportPatchInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        ErrorReportItem updated = adminCommunity.patchReport(id, body);
        audit.record(req, "community.report.patch", id, true, actor.actor() + ": status=" + updated.status());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/community/reports/{id}") @Operation(summary = "Xoa mot bao cao loi")
    public ResponseEntity<ApiResponse<Void>> deleteReport(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        if (!adminCommunity.deleteReport(id)) {
            throw new ResourceNotFoundException("REPORT_NOT_FOUND", "Không tìm thấy báo lỗi.");
        }
        audit.record(req, "community.report.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/community/ratings") @Operation(summary = "Thong ke diem danh gia phim")
    public ResponseEntity<ApiResponse<List<MovieRatingAggregate>>> listRatings(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminCommunity.listRatings()));
    }

    @DeleteMapping("/community/ratings/{key}") @Operation(summary = "Dat lai / xoa du lieu danh gia cua mot phim")
    public ResponseEntity<ApiResponse<Void>> deleteRating(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String key, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        if (!adminCommunity.deleteRating(key)) {
            throw new ResourceNotFoundException("RATING_NOT_FOUND", "Không tìm thấy dữ liệu đánh giá.");
        }
        audit.record(req, "community.rating.delete", key, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/community/polls") @Operation(summary = "Danh sach cac cuoc khao sat")
    public ResponseEntity<ApiResponse<List<PollItem>>> listPolls(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminCommunity.listPolls()));
    }

    @PostMapping("/community/polls") @Operation(summary = "Tao cuoc khao sat moi")
    public ResponseEntity<ApiResponse<PollItem>> createPoll(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody CreatePollInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "create", req);
        PollItem created = adminCommunity.createPoll(body);
        audit.record(req, "community.poll.create", created.id(), true, actor.actor() + ": " + created.question());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @PatchMapping("/community/polls/{id}/toggle") @Operation(summary = "Bat hoac tam dong mot cuoc khao sat")
    public ResponseEntity<ApiResponse<PollItem>> togglePoll(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, @RequestBody(required = false) PollToggleInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        PollItem updated = adminCommunity.togglePoll(id, body != null ? body.active() : null);
        audit.record(req, "community.poll.toggle", id, true, actor.actor() + ": active=" + updated.active());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/community/polls/{id}") @Operation(summary = "Xoa mot cuoc khao sat")
    public ResponseEntity<ApiResponse<Void>> deletePoll(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        if (!adminCommunity.deletePoll(id)) {
            throw new ResourceNotFoundException("POLL_NOT_FOUND", "Không tìm thấy cuộc bình chọn.");
        }
        audit.record(req, "community.poll.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    // ------------------------------------------------------------------ Forum, Community Chat & Global Announcements

    @GetMapping("/community/forum/overview")
    @Operation(summary = "Tong quan dien dan, thong bao tong va sanh chat cong dong (Admin)")
    public ResponseEntity<ApiResponse<ForumOverview>> forumOverview(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String period,
            HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(requireForumService().getOverview(null, period)));
    }

    @PostMapping("/community/forum/topics")
    @Operation(summary = "Tao chu de dien dan moi voi tu cach quan tri")
    public ResponseEntity<ApiResponse<ForumTopicView>> createForumTopic(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody ForumTopicCreateInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "create", req);
        ForumTopicView created = requireForumService().createTopic(
                body, "admin:" + actor.actor(), null, actor.displayName(), "#a855f7", true);
        audit.record(req, "community.forum.topic.create", created.id(), true, actor.actor() + ": " + created.title());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @PatchMapping("/community/forum/topics/{id}")
    @Operation(summary = "Ghim, khoa hoac sua chu de dien dan")
    public ResponseEntity<ApiResponse<ForumTopicView>> patchForumTopic(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, @RequestBody ForumTopicPatchInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        ForumTopicView updated = requireForumService().updateTopic(id, body, null, true);
        audit.record(req, "community.forum.topic.patch", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/community/forum/topics/{id}")
    @Operation(summary = "Xoa chu de dien dan va cac tin nhan thuoc chu de")
    public ResponseEntity<ApiResponse<Void>> deleteForumTopic(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        requireForumService().deleteTopic(id, null, true);
        audit.record(req, "community.forum.topic.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/community/forum/chat")
    @Operation(summary = "Danh sach tin nhan chat cong dong hoac theo chu de")
    public ResponseEntity<ApiResponse<List<CommunityChatMessage>>> listForumChat(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String topicId, HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(requireForumService().listChatMessages(topicId, null)));
    }

    @PostMapping("/community/forum/chat")
    @Operation(summary = "Gui tin nhan cong dong voi tu cach quan tri")
    public ResponseEntity<ApiResponse<CommunityChatMessage>> postForumChat(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody CommunityChatInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "create", req);
        CommunityChatMessage created = requireForumService().postChatMessage(
                body, null, null, actor.displayName(), "#a855f7", false, true);
        audit.record(req, "community.forum.chat.post", created.id(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @PatchMapping("/community/forum/chat/{id}")
    @Operation(summary = "Chinh sua noi dung tin nhan chat cong dong")
    public ResponseEntity<ApiResponse<CommunityChatMessage>> editForumChat(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, @RequestBody CommunityChatPatchInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        CommunityChatMessage updated = requireForumService().editChatMessage(id, body, null, true);
        audit.record(req, "community.forum.chat.edit", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @DeleteMapping("/community/forum/chat/{id}")
    @Operation(summary = "Xoa mot tin nhan chat cong dong")
    public ResponseEntity<ApiResponse<Void>> deleteForumChat(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        requireForumService().deleteChatMessage(id, null, true);
        audit.record(req, "community.forum.chat.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @DeleteMapping("/community/forum/chat")
    @Operation(summary = "Xoa sach tin nhan chat trong sanh hoac mot chu de")
    public ResponseEntity<ApiResponse<Map<String, Object>>> clearForumChat(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestParam(required = false) String topicId, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        int removed = requireForumService().clearChatMessages(topicId, null, true);
        audit.record(req, "community.forum.chat.clear", topicId != null ? topicId : "lobby",
                true, actor.actor() + ": removed=" + removed);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("removed", removed)));
    }

    @PostMapping("/community/forum/prune")
    @Operation(summary = "Don dep thu cong cac tin nhan chat cong dong cu hon 7 ngay")
    public ResponseEntity<ApiResponse<Map<String, Object>>> pruneForumChat(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        int removed = requireForumService().pruneExpiredMessages();
        audit.record(req, "community.forum.prune", "7d", true, actor.actor() + ": removed=" + removed);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("removed", removed)));
    }

    @GetMapping({"/community/announcements", "/community/forum/announcements"})
    @Operation(summary = "Danh sach thong bao tong cong dong (Admin)")
    public ResponseEntity<ApiResponse<List<GlobalAnnouncement>>> listAnnouncements(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(requireForumService().listAnnouncements()));
    }

    @PostMapping({"/community/announcements", "/community/forum/announcements"})
    @Operation(summary = "Tao thong bao tong cong dong (Admin / Dieu phoi vien)")
    public ResponseEntity<ApiResponse<GlobalAnnouncement>> createAnnouncement(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody AnnouncementCreateInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "create", req);
        GlobalAnnouncement created = requireForumService().createAnnouncement(
                body, null, null, actor.displayName(), true);
        audit.record(req, "community.announcement.create", created.id(), true, actor.actor() + ": " + created.title());
        return ResponseEntity.ok(ApiResponse.ok(created));
    }

    @DeleteMapping({"/community/announcements/{id}", "/community/forum/announcements/{id}"})
    @Operation(summary = "Xoa mot thong bao tong cong dong")
    public ResponseEntity<ApiResponse<Void>> deleteAnnouncement(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String id, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "delete", req);
        requireForumService().deleteAnnouncement(id, null, true);
        audit.record(req, "community.announcement.delete", id, true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/community/config")
    @Operation(summary = "Doc cau hinh cong dong (bat/tat Danmaku)")
    public ResponseEntity<ApiResponse<CommunityConfig>> getCommunityConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            HttpServletRequest req) {
        authorise(token, session, "view", req);
        return ResponseEntity.ok(ApiResponse.ok(adminCommunity.getCommunityConfig()));
    }

    @RequestMapping(value = "/community/config", method = {RequestMethod.POST, RequestMethod.PATCH})
    @Operation(summary = "Cap nhat cau hinh cong dong (bat/tat Danmaku)")
    public ResponseEntity<ApiResponse<CommunityConfig>> saveCommunityConfig(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody CommunityConfigInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        CommunityConfig saved = adminCommunity.saveCommunityConfig(body);
        CommunityForumService forum = forumServiceProvider != null ? forumServiceProvider.getIfAvailable() : null;
        if (forum != null) {
            forum.broadcastDanmakuConfig(saved.danmakuEnabled());
        }
        audit.record(req, "community.config.save", actor.actor(), true,
                "danmakuEnabled=" + saved.danmakuEnabled());
        return ResponseEntity.ok(ApiResponse.ok(saved));
    }

    @PostMapping({"/community/rooms/{roomId}/danmaku", "/rooms/{roomId}/danmaku"})
    @Operation(summary = "Gui Danmaku truc tiep vao mot WatchRoom tu trang quan tri")
    public ResponseEntity<ApiResponse<DanmakuEvent>> sendRoomDanmaku(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @PathVariable String roomId, @RequestBody DanmakuInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        DanmakuEvent event = requireWatchRoomService().sendDanmakuByAdmin(roomId, body, actor.displayName());
        audit.record(req, "rooms.danmaku", event.roomId(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(event));
    }

    @PostMapping("/community/danmaku")
    @Operation(summary = "Gui Danmaku len trang xem phim cong khai tu trang quan tri")
    public ResponseEntity<ApiResponse<DanmakuEvent>> sendPublicDanmaku(
            @RequestHeader(value = "X-Admin-Token", required = false) String token,
            @RequestHeader(value = "X-Admin-Session", required = false) String session,
            @RequestBody DanmakuInput body, HttpServletRequest req) {
        AdminPrincipal actor = authorise(token, session, "edit", req);
        DanmakuEvent event = requireForumService().sendDanmaku(body, null, actor.displayName(), true);
        audit.record(req, "community.danmaku", event.scope(), true, actor.actor());
        return ResponseEntity.ok(ApiResponse.ok(event));
    }

    private WatchRoomService requireWatchRoomService() {
        WatchRoomService svc = watchRoomProvider != null ? watchRoomProvider.getIfAvailable() : null;
        if (svc == null) {
            throw new IllegalStateException("Dịch vụ phòng xem chung chưa sẵn sàng.");
        }
        return svc;
    }

    private CommunityForumService requireForumService() {
        CommunityForumService svc = forumServiceProvider != null ? forumServiceProvider.getIfAvailable() : null;
        if (svc == null) {
            throw new IllegalStateException("Dịch vụ diễn đàn cộng đồng chưa sẵn sàng.");
        }
        return svc;
    }

    private AdminPrincipal authorise(String token, String session, String action, HttpServletRequest req) {
        return adminAuth.verifyTokenOrSession(token, session, "rooms", action, clientIp(req));
    }

    private static String clientIp(HttpServletRequest req) {
        return com.rapphim.warehouse.common.ClientIpResolver.resolve(req);
    }
}
