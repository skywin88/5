package com.rapphim.warehouse.adult.rooms;

import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultRoomMessageRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.AdultRoomSnapshot;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.AdultRoomSummary;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.CreateRoomInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.PlaybackSyncInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.RoomInviteInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.RoomInviteResult;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.RoomSettingsInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.SwitchVideoInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.VoiceSignalInput;
import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.util.List;
import java.util.Map;

/**
 * REST API va SSE cho phong xem chung 18+ (/api/v1/adult/rooms/**),
 * chi cho phep thoai am thanh (audio-only WebRTC) va gioi han toi da roomsMaxMembers.
 */
@RestController
@RequestMapping("/api/v1/adult/rooms")
@Tag(name = "Adult 18+ Watch Rooms", description = "Phong xem chung /phim18, dong bo phat, chat 24h va thoai audio-only")
public class AdultWatchRoomController {

    private final AdultWatchRoomService roomService;

    public AdultWatchRoomController(AdultWatchRoomService roomService) {
        this.roomService = roomService;
    }

    public record RoomChatInput(String body) {}

    @GetMapping("")
    @Operation(summary = "Danh sach phong xem chung 18+ kha dung (da loc nguoi chan va privacy)")
    public ResponseEntity<ApiResponse<List<AdultRoomSnapshot>>> listRooms(HttpServletRequest request) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(roomService.listRooms(requireUserId(request))));
    }

    @PostMapping("")
    @Operation(summary = "Tao phong xem chung 18+ moi")
    public ResponseEntity<ApiResponse<AdultRoomSnapshot>> createRoom(
            @RequestBody(required = false) CreateRoomInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(roomService.createRoom(requireUserId(request), body)));
    }

    @GetMapping("/summaries")
    @Operation(summary = "Danh sach tom tat phong xem chung 18+ kem stateVersion & controlMode")
    public ResponseEntity<ApiResponse<List<AdultRoomSummary>>> listRoomSummaries(HttpServletRequest request) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(roomService.listRoomSummaries(requireUserId(request))));
    }

    @GetMapping("/ice-config")
    @Operation(summary = "Lay cau hinh STUN/TURN cho kenh thoai audio-only cua phong 18+")
    public ResponseEntity<ApiResponse<Map<String, Object>>> iceConfig(HttpServletRequest request) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(roomService.getIceConfig(requireUserId(request))));
    }

    @GetMapping("/{code}/ice-config")
    @Operation(summary = "Lay cau hinh STUN/TURN theo ma phong 18+")
    public ResponseEntity<ApiResponse<Map<String, Object>>> roomIceConfig(
            @PathVariable("code") String code,
            HttpServletRequest request
    ) {
        String userId = requireUserId(request);
        roomService.getRoomSnapshot(code, userId);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(roomService.getIceConfig(userId)));
    }

    @GetMapping("/{code}")
    @Operation(summary = "Lay trang thai hien tai cua phong xem chung 18+")
    public ResponseEntity<ApiResponse<AdultRoomSnapshot>> getRoom(
            @PathVariable("code") String code,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(roomService.getRoomSnapshot(code, requireUserId(request))));
    }

    @GetMapping("/{code}/snapshot")
    @Operation(summary = "Lay anh chup trang thai hien tai cua phong xem chung 18+ (fallback khi SSE tre)")
    public ResponseEntity<ApiResponse<AdultRoomSnapshot>> getRoomSnapshot(
            @PathVariable("code") String code,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(roomService.getRoomSnapshot(code, requireUserId(request))));
    }

    @DeleteMapping("/{code}")
    @Operation(summary = "Dong phong xem chung 18+ (chi chu phong)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> closeRoom(
            @PathVariable("code") String code,
            HttpServletRequest request
    ) {
        roomService.closeRoom(code, requireUserId(request));
        return ResponseEntity.ok(ApiResponse.ok(Map.of("closed", true, "roomCode", code)));
    }

    @PostMapping("/{code}/join")
    @Operation(summary = "Tham gia phong xem chung 18+ (khoa nguyen tu Redis Lua / dong bo)")
    public ResponseEntity<ApiResponse<AdultRoomSnapshot>> joinRoom(
            @PathVariable("code") String code,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(roomService.joinRoom(code, requireUserId(request))));
    }

    @PostMapping("/{code}/leave")
    @Operation(summary = "Roi phong xem chung 18+")
    public ResponseEntity<ApiResponse<Map<String, Object>>> leaveRoom(
            @PathVariable("code") String code,
            HttpServletRequest request
    ) {
        roomService.leaveRoom(code, requireUserId(request));
        return ResponseEntity.ok(ApiResponse.ok(Map.of("left", true, "roomCode", code)));
    }

    @PostMapping("/{code}/playback")
    @Operation(summary = "Dong bo trang thai phat trong phong (play/pause/seek/rate/anchor/change_video)")
    public ResponseEntity<ApiResponse<AdultRoomSnapshot>> updatePlayback(
            @PathVariable("code") String code,
            @RequestBody(required = false) PlaybackSyncInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                roomService.updatePlayback(code, requireUserId(request), body)));
    }

    @RequestMapping(path = "/{code}/settings", method = {RequestMethod.PATCH, RequestMethod.POST})
    @Operation(summary = "Cap nhat cai dat phong xem chung 18+ (chi chu phong)")
    public ResponseEntity<ApiResponse<AdultRoomSnapshot>> updateSettings(
            @PathVariable("code") String code,
            @RequestBody(required = false) RoomSettingsInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                roomService.updateRoomSettings(code, requireUserId(request), body)));
    }

    @PostMapping("/{code}/video")
    @Operation(summary = "Chuyen video dang xem trong phong 18+ (reset positionSec=0, stateVersion++)")
    public ResponseEntity<ApiResponse<AdultRoomSnapshot>> switchVideo(
            @PathVariable("code") String code,
            @RequestBody(required = false) SwitchVideoInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                roomService.switchVideo(code, requireUserId(request), body)));
    }

    @GetMapping("/{code}/chat")
    @Operation(summary = "Doc lich su chat trong phong (tu huy sau 24 gio)")
    public ResponseEntity<ApiResponse<List<AdultRoomMessageRecord>>> listChat(
            @PathVariable("code") String code,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(roomService.listChat(code, requireUserId(request))));
    }

    @PostMapping("/{code}/chat")
    @Operation(summary = "Gui tin nhan chat trong phong (TTL 24 gio)")
    public ResponseEntity<ApiResponse<AdultRoomMessageRecord>> sendChat(
            @PathVariable("code") String code,
            @RequestBody(required = false) RoomChatInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                roomService.sendChat(code, requireUserId(request), body != null ? body.body() : "")));
    }

    @PostMapping("/{code}/voice-signal")
    @Operation(summary = "Chuyen tiep tin hieu WebRTC thoai am thanh (offer/answer/ice, cam video/man hinh)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> relayVoiceSignal(
            @PathVariable("code") String code,
            @RequestBody(required = false) VoiceSignalInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                roomService.relayVoiceSignal(code, requireUserId(request), body)));
    }

    @PostMapping("/{code}/invite")
    @Operation(summary = "Moi nguoi dung hoac dang loi moi len cong dong")
    public ResponseEntity<ApiResponse<RoomInviteResult>> invite(
            @PathVariable("code") String code,
            @RequestBody(required = false) RoomInviteInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                roomService.invite(code, requireUserId(request), body)));
    }

    @GetMapping(value = "/{code}/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Luong SSE nhan dong bo phat, chat va tin hieu thoai WebRTC")
    public SseEmitter events(
            @PathVariable("code") String code,
            HttpServletRequest request,
            HttpServletResponse response
    ) {
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        return roomService.subscribe(code, requireUserId(request));
    }

    private static String requireUserId(HttpServletRequest request) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        if (attr == null || attr.toString().isBlank()) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập và xác nhận 18+.");
        }
        return attr.toString();
    }
}
