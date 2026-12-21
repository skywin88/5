package com.rapphim.warehouse.web;

import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.WatchRoomService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.hamcrest.Matchers.matchesPattern;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem tra tang web Watch Together: endpoint REST, kenh SSE va ma loi HTTP.
 */
@WebMvcTest(WatchRoomController.class)
@AutoConfigureMockMvc
@Import(WatchRoomService.class)
class WatchRoomControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private WatchRoomController controller;

    @MockitoBean
    private ViewerAuthService viewerAuthService;

    private static final java.util.concurrent.atomic.AtomicInteger VIEWER_SEQ = new java.util.concurrent.atomic.AtomicInteger();
    private String defaultViewerToken;

    @BeforeEach
    void stubViewerAuth() {
        defaultViewerToken = "member-token-" + VIEWER_SEQ.incrementAndGet();
        given(viewerAuthService.authenticateTokenUserId(anyString()))
                .willAnswer(invocation -> "uid-" + invocation.getArgument(0, String.class));
    }

    private JsonNode postJson(String url, String token, String bodyJson) throws Exception {
        return postJsonAsViewer(url, defaultViewerToken, token, bodyJson);
    }

    private JsonNode postJsonAsViewer(String url, String viewerToken, String token, String bodyJson) throws Exception {
        var req = post(url)
                .header("X-Viewer-Token", viewerToken)
                .contentType(MediaType.APPLICATION_JSON)
                .content(bodyJson);
        if (token != null) {
            req.header("X-Room-Token", token);
        }
        MvcResult result = mockMvc.perform(req)
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(result.getResponse().getContentAsString());
    }

    @Test
    void khachChuaDangNhapBiTuChoiKhiTaoVaThamGiaPhong() throws Exception {
        mockMvc.perform(post("/api/v1/rooms")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"movieSlug":"mai-2024","provider":"kkphim"}
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

        JsonNode created = postJson("/api/v1/rooms", null, """
                {"movieSlug":"mai-2024","provider":"kkphim"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();

        mockMvc.perform(post("/api/v1/rooms/{roomId}/join", roomId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"Khach"}
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
    }

    @Test
    void luongTaoPhongThamGiaDieuKhienDoiTapCaiDatChatVaRoiPhong() throws Exception {
        // 1. Tao phong co mat khau -> ma 6 ky tu
        JsonNode created = postJson("/api/v1/rooms", null, """
                {
                  "movieSlug": "mai-2024",
                  "provider": "KKPhim",
                  "movieName": "Mai",
                  "posterUrl": "https://img.example/mai.webp",
                  "serverIndex": 0,
                  "episodeIndex": 0,
                  "episodeName": "Full",
                  "password": "secret",
                  "controlMode": "host_only",
                  "hostName": "Chu phong",
                  "hostColor": "#c9a45c"
                }
                """);

        String roomId = created.path("data").path("room").path("roomId").asText();
        String hostToken = created.path("data").path("token").asText();
        assertTrue(roomId.matches("^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$"));

        // 2. Lay thong tin cong khai
        mockMvc.perform(get("/api/v1/rooms/{roomId}", roomId.toLowerCase()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.roomId").value(matchesPattern("^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$")))
                .andExpect(jsonPath("$.data.hasPassword").value(true))
                .andExpect(jsonPath("$.data.memberCount").value(1));

        // 3. Tham gia sai mat khau -> 401 INVALID_ROOM_PASSWORD
        mockMvc.perform(post("/api/v1/rooms/{roomId}/join", roomId)
                        .header("X-Viewer-Token", "guest-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"password":"wrong","name":"Khach","color":"#38bdf8"}
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_ROOM_PASSWORD"));

        // Tham gia dung mat khau -> 200
        JsonNode joined = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "guest-token", null, """
                {"password":"secret","name":"Khach","color":"#38bdf8"}
                """);
        String guestToken = joined.path("data").path("token").asText();

        // 4. Khach bi chan playback khi host_only -> 403 ROOM_FORBIDDEN
        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"play","positionSec":15.0}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        // Thieu token -> 401 ROOM_TOKEN_INVALID
        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"play","positionSec":15.0}
                                """))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("ROOM_TOKEN_INVALID"));

        // Chu phong phat tai vi tri 120s
        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"play","positionSec":120.0,"playbackRate":1.5}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.playing").value(true))
                .andExpect(jsonPath("$.data.positionSec").value(120.0))
                .andExpect(jsonPath("$.data.playbackRate").value(1.5));

        // 5. Doi server/tap reset positionSec ve 0
        mockMvc.perform(post("/api/v1/rooms/{roomId}/episode", roomId)
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"serverIndex":1,"episodeIndex":2,"episodeName":"Tap 3"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.serverIndex").value(1))
                .andExpect(jsonPath("$.data.episodeIndex").value(2))
                .andExpect(jsonPath("$.data.episodeName").value("Tap 3"))
                .andExpect(jsonPath("$.data.positionSec").value(0.0))
                .andExpect(jsonPath("$.data.playing").value(true));

        // 6. Cap nhat cai dat: mo quyen everyone & xoa mat khau
        mockMvc.perform(post("/api/v1/rooms/{roomId}/settings", roomId)
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"controlMode":"everyone","clearPassword":true}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.controlMode").value("everyone"))
                .andExpect(jsonPath("$.data.hasPassword").value(false));

        // Khach bay gio dieu khien duoc playback
        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"pause","positionSec":45.0}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.playing").value(false))
                .andExpect(jsonPath("$.data.positionSec").value(45.0));

        // 7. Gui 55 tin nhan chat -> lich su giu toi da 50 tin
        for (int i = 1; i <= 55; i++) {
            mockMvc.perform(post("/api/v1/rooms/{roomId}/chat", roomId)
                            .header("X-Room-Token", guestToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"text\":\"Chat " + i + "\"}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.text").value("Chat " + i));
        }

        JsonNode observer = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "observer-token", null, """
                {"name":"Nguoi xem"}
                """);
        JsonNode messages = observer.path("data").path("room").path("messages");
        assertEquals(50, messages.size());
        assertEquals("Chat 6", messages.get(0).path("text").asText());
        assertEquals("Chat 55", messages.get(49).path("text").asText());

        // 8. Roi phong
        mockMvc.perform(post("/api/v1/rooms/{roomId}/leave", roomId)
                        .header("X-Room-Token", guestToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true));
    }

    @Test
    void kenhSseTraSnapshotVaXuLyLoiPhongDayPhongKhongTonTai() throws Exception {
        // Phong khong ton tai -> 404 ROOM_NOT_FOUND
        mockMvc.perform(get("/api/v1/rooms/ZZZZZZ"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("ROOM_NOT_FOUND"));

        JsonNode created = postJson("/api/v1/rooms", null, """
                {"movieSlug":"test-sse","provider":"kkphim"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();
        String hostToken = created.path("data").path("token").asText();

        // SSE thieu token -> 401 ROOM_TOKEN_INVALID
        mockMvc.perform(get("/api/v1/rooms/{roomId}/events", roomId))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("ROOM_TOKEN_INVALID"));

        // SSE hop le nhan event snapshot ban dau
        MvcResult sseResult = mockMvc.perform(get("/api/v1/rooms/{roomId}/events", roomId)
                        .param("token", hostToken))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();
        String body = sseResult.getResponse().getContentAsString();
        assertTrue(body.contains("event:snapshot"));
        assertTrue(body.contains(roomId));

        // Lap day 30 thanh vien -> nguoi thu 31 bi 409 ROOM_FULL
        for (int i = 0; i < WatchRoomService.MAX_MEMBERS - 1; i++) {
            postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "guest-token-" + i, null, "{\"name\":\"Guest " + i + "\"}");
        }
        mockMvc.perform(post("/api/v1/rooms/{roomId}/join", roomId)
                        .header("X-Viewer-Token", "over-token")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Over\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ROOM_FULL"));
    }

    @Test
    void doiPhimTrongPhongTheoQuyenDieuKhien() throws Exception {
        JsonNode created = postJson("/api/v1/rooms", null, """
                {"movieSlug":"phim-dau","provider":"kkphim","movieName":"Phim Dau","controlMode":"host_only"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();
        String hostToken = created.path("data").path("token").asText();

        JsonNode joined = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "guest-token", null, """
                {"name":"Khach"}
                """);
        String guestToken = joined.path("data").path("token").asText();

        // host_only chan khach -> 403 ROOM_FORBIDDEN
        mockMvc.perform(post("/api/v1/rooms/{roomId}/movie", roomId)
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"movieSlug":"phim-hai","provider":"nguonc","movieName":"Phim Hai"}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        // Chu phong doi phim -> 200 va reset positionSec ve 0
        mockMvc.perform(post("/api/v1/rooms/{roomId}/movie", roomId)
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "movieSlug": "phim-hai",
                                  "provider": "NguonC",
                                  "movieName": "Phim Hai",
                                  "posterUrl": "https://img.example/hai.webp",
                                  "serverIndex": 1,
                                  "episodeIndex": 2,
                                  "episodeName": "Tap 3"
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roomId").value(roomId))
                .andExpect(jsonPath("$.data.movieSlug").value("phim-hai"))
                .andExpect(jsonPath("$.data.provider").value("nguonc"))
                .andExpect(jsonPath("$.data.movieName").value("Phim Hai"))
                .andExpect(jsonPath("$.data.serverIndex").value(1))
                .andExpect(jsonPath("$.data.episodeIndex").value(2))
                .andExpect(jsonPath("$.data.episodeName").value("Tap 3"))
                .andExpect(jsonPath("$.data.positionSec").value(0.0))
                .andExpect(jsonPath("$.data.playing").value(true))
                .andExpect(jsonPath("$.data.members.length()").value(2));

        // Mo quyen everyone -> khach doi phim thanh cong
        postJson("/api/v1/rooms/" + roomId + "/settings", hostToken, """
                {"controlMode":"everyone"}
                """);
        mockMvc.perform(post("/api/v1/rooms/{roomId}/movie", roomId)
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"movieSlug":"phim-ba","provider":"kkphim","movieName":"Phim Ba"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.movieSlug").value("phim-ba"))
                .andExpect(jsonPath("$.data.provider").value("kkphim"))
                .andExpect(jsonPath("$.data.positionSec").value(0.0));
    }

    @Test
    void chuPhongCamChatVaKickThanhVien() throws Exception {
        JsonNode created = postJsonAsViewer("/api/v1/rooms", "owner-tok", null, """
                {"movieSlug":"phim-mot","provider":"kkphim","movieName":"Phim Mot","hostName":"Chu Phong"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();
        String hostToken = created.path("data").path("token").asText();
        String hostMemberId = created.path("data").path("memberId").asText();

        JsonNode joined = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "viewer-tok", null, """
                {"name":"Nguoi Xem"}
                """);
        String guestToken = joined.path("data").path("token").asText();
        String guestMemberId = joined.path("data").path("memberId").asText();

        // Khach thuong khong co quyen cam chat -> 403 ROOM_FORBIDDEN
        mockMvc.perform(post("/api/v1/rooms/{roomId}/mute", roomId)
                        .header("X-Viewer-Token", "viewer-tok")
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"memberId\":\"" + hostMemberId + "\",\"muted\":true}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        // Chu phong cam chat khach -> 200 & member.muted=true
        mockMvc.perform(post("/api/v1/rooms/{roomId}/mute", roomId)
                        .header("X-Viewer-Token", "owner-tok")
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"memberId\":\"" + guestMemberId + "\",\"muted\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.memberId").value(guestMemberId))
                .andExpect(jsonPath("$.data.muted").value(true));

        // Khach gui chat luc dang bi mute -> 403
        mockMvc.perform(post("/api/v1/rooms/{roomId}/chat", roomId)
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"hello\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        // Khach F5/join lai cung userId van giu trang thai bi cam chat
        JsonNode rejoined = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "viewer-tok", null, """
                {"name":"Nguoi Xem"}
                """);
        String rejoinedGuestToken = rejoined.path("data").path("token").asText();
        String rejoinedMemberId = rejoined.path("data").path("memberId").asText();
        assertTrue(rejoined.path("data").path("room").path("members").get(1).path("muted").asBoolean());

        mockMvc.perform(post("/api/v1/rooms/{roomId}/chat", roomId)
                        .header("X-Room-Token", rejoinedGuestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"van bi chan\"}"))
                .andExpect(status().isForbidden());

        // Chu phong mo lai chat -> khach gui duoc tin nhan
        postJsonAsViewer("/api/v1/rooms/" + roomId + "/mute", "owner-tok", hostToken,
                "{\"memberId\":\"" + rejoinedMemberId + "\",\"muted\":false}");
        mockMvc.perform(post("/api/v1/rooms/{roomId}/chat", roomId)
                        .header("X-Room-Token", rejoinedGuestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"da duoc mo chat\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.text").value("da duoc mo chat"));

        // Chu phong kick khach -> kick 200 va khach thu vao lai bi chan 403
        postJsonAsViewer("/api/v1/rooms/" + roomId + "/kick", "owner-tok", hostToken,
                "{\"memberId\":\"" + rejoinedMemberId + "\",\"reason\":\"Spam\"}");
        mockMvc.perform(post("/api/v1/rooms/{roomId}/join", roomId)
                        .header("X-Viewer-Token", "viewer-tok")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Nguoi Xem\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));
    }

    @Test
    void iceConfigEndpointTraVeCauHinhStunTurn() throws Exception {
        mockMvc.perform(get("/api/v1/rooms/ice-config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.iceServers").isArray())
                .andExpect(jsonPath("$.data.iceServers[0].urls[0]").exists());

        given(viewerAuthService.authenticateTokenUserId("bad-viewer-token"))
                .willThrow(new UnauthorizedException("Token khong hop le"));

        // Chua dang nhap hoac token sai -> chi tra STUN cong khai, an TURN credential
        var anonRes = controller.buildIceConfigResponse(
                null, null, null, null, null, "127.0.0.1",
                "stun:stun.example:3478", "turn:turn.example:3478", "turn-user", "turn-secret");
        @SuppressWarnings("unchecked")
        var anonServers = (java.util.List<java.util.Map<String, Object>>) anonRes.getBody().data().get("iceServers");
        assertEquals(1, anonServers.size());
        assertFalse(anonServers.get(0).containsKey("credential"));

        var badTokRes = controller.buildIceConfigResponse(
                "bad-viewer-token", null, null, null, null, "127.0.0.1",
                "stun:stun.example:3478", "turn:turn.example:3478", "turn-user", "turn-secret");
        @SuppressWarnings("unchecked")
        var badTokServers = (java.util.List<java.util.Map<String, Object>>) badTokRes.getBody().data().get("iceServers");
        assertEquals(1, badTokServers.size());

        // Co X-Viewer-Token hop le -> tra ca STUN lan TURN credential
        var viewerRes = controller.buildIceConfigResponse(
                defaultViewerToken, null, null, null, null, "127.0.0.1",
                "stun:stun.example:3478", "turn:turn.example:3478", "turn-user", "turn-secret");
        @SuppressWarnings("unchecked")
        var viewerServers = (java.util.List<java.util.Map<String, Object>>) viewerRes.getBody().data().get("iceServers");
        assertEquals(2, viewerServers.size());
        assertEquals("turn-user", viewerServers.get(1).get("username"));
        assertEquals("turn-secret", viewerServers.get(1).get("credential"));

        // Co X-Room-Token hop le theo dung roomId -> tra TURN; sai roomId -> chi tra STUN
        JsonNode created = postJson("/api/v1/rooms", null, """
                {"movieSlug":"ice-room","provider":"kkphim"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();
        String roomToken = created.path("data").path("token").asText();

        var roomOkRes = controller.buildIceConfigResponse(
                null, roomToken, roomId, null, null, "127.0.0.1",
                "stun:stun.example:3478", "turn:turn.example:3478", "turn-user", "turn-secret");
        @SuppressWarnings("unchecked")
        var roomOkServers = (java.util.List<java.util.Map<String, Object>>) roomOkRes.getBody().data().get("iceServers");
        assertEquals(2, roomOkServers.size());

        var wrongRoomRes = controller.buildIceConfigResponse(
                null, roomToken, "ZZZZZZ", null, null, "127.0.0.1",
                "stun:stun.example:3478", "turn:turn.example:3478", "turn-user", "turn-secret");
        @SuppressWarnings("unchecked")
        var wrongRoomServers = (java.util.List<java.util.Map<String, Object>>) wrongRoomRes.getBody().data().get("iceServers");
        assertEquals(1, wrongRoomServers.size());
    }

    @Test
    void throttleSaiMatKhauPhongVaGioiHanDoDaiMatKhauQuaHttp() throws Exception {
        JsonNode created = postJson("/api/v1/rooms", null, """
                {"movieSlug":"pass-limit","provider":"kkphim","password":"correct-pass"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();

        String longPass = "x".repeat(129);
        mockMvc.perform(post("/api/v1/rooms/{roomId}/join", roomId)
                        .header("X-Viewer-Token", "guest-long")
                        .header("X-Forwarded-For", "198.51.100.60")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"" + longPass + "\",\"name\":\"Guest\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"));

        for (int i = 0; i < 8; i++) {
            mockMvc.perform(post("/api/v1/rooms/{roomId}/join", roomId)
                            .header("X-Viewer-Token", "guest-bf-" + i)
                            .header("X-Forwarded-For", "198.51.100.61")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"password\":\"wrong-" + i + "\",\"name\":\"Guest\"}"))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("INVALID_ROOM_PASSWORD"));
        }

        mockMvc.perform(post("/api/v1/rooms/{roomId}/join", roomId)
                        .header("X-Viewer-Token", "guest-bf-9")
                        .header("X-Forwarded-For", "198.51.100.61")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"password\":\"correct-pass\",\"name\":\"Guest\"}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("TOO_MANY_ATTEMPTS"));
    }

    @Test
    void playbackActionRateVaGetSnapshotHoatDongDung() throws Exception {
        JsonNode created = postJsonAsViewer("/api/v1/rooms", "owner-rate", null, """
                {"movieSlug":"phim-rate","provider":"kkphim","movieName":"Phim Rate","hostName":"Chu Phong"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();
        String hostToken = created.path("data").path("token").asText();

        JsonNode guest = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "guest-rate", null, """
                {"name":"Khach"}
                """);
        String guestToken = guest.path("data").path("token").asText();

        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"action":"rate","positionSec":65.5,"playbackRate":2.0}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.playbackRate").value(2.0))
                .andExpect(jsonPath("$.data.positionSec").value(65.5));

        mockMvc.perform(get("/api/v1/rooms/{roomId}/snapshot", roomId)
                        .header("X-Room-Token", guestToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.playbackRate").value(2.0))
                .andExpect(jsonPath("$.data.positionSec").value(65.5));
    }

    @Test
    void daNguoiDungBurstPlaybackStateVersionVaAnchorQuaHttp() throws Exception {
        JsonNode created = postJsonAsViewer("/api/v1/rooms", "multi-host", null, """
                {"movieSlug":"mai-2024","provider":"kkphim","movieName":"Mai","controlMode":"host_only"}
                """);
        String roomId = created.path("data").path("room").path("roomId").asText();
        String hostToken = created.path("data").path("token").asText();
        assertEquals(1L, created.path("data").path("room").path("stateVersion").asLong());

        JsonNode viewer1 = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "multi-v1", null, """
                {"name":"Viewer 1"}
                """);
        JsonNode viewer2 = postJsonAsViewer("/api/v1/rooms/" + roomId + "/join", "multi-v2", null, """
                {"name":"Viewer 2"}
                """);
        String v1Token = viewer1.path("data").path("token").asText();
        String v2Token = viewer2.path("data").path("token").asText();

        // host_only chan ca 2 viewer khi tua/play/anchor
        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", v1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"seek\",\"positionSec\":30.0}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));
        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", v2Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"anchor\",\"positionSec\":30.0}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        // Host gui anchor khi dang pause -> playing van false, stateVersion=2
        JsonNode anchorPaused = postJsonAsViewer("/api/v1/rooms/" + roomId + "/playback", "multi-host", hostToken, """
                {"action":"anchor","positionSec":14.5}
                """);
        assertEquals(false, anchorPaused.path("data").path("playing").asBoolean());
        assertEquals(14.5, anchorPaused.path("data").path("positionSec").asDouble());
        assertEquals(2L, anchorPaused.path("data").path("stateVersion").asLong());

        // Gui anchor lien tiep trong < 2s -> HTTP 429 CHAT_RATE_LIMITED
        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"anchor\",\"positionSec\":15.0}"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("CHAT_RATE_LIMITED"));

        Thread.sleep(2_050L);

        // Burst play -> seek -> rate -> pause -> anchor tu host: stateVersion don dieu tang
        long expectedVersion = 2L;
        for (String payload : new String[]{
                "{\"action\":\"play\",\"positionSec\":15.0}",
                "{\"action\":\"seek\",\"positionSec\":42.0}",
                "{\"action\":\"rate\",\"positionSec\":43.0,\"playbackRate\":1.5}",
                "{\"action\":\"anchor\",\"positionSec\":48.25}",
                "{\"action\":\"pause\",\"positionSec\":50.0}"
        }) {
            expectedVersion++;
            JsonNode step = postJsonAsViewer(
                    "/api/v1/rooms/" + roomId + "/playback", "multi-host", hostToken, payload);
            assertEquals(expectedVersion, step.path("data").path("stateVersion").asLong());
        }

        // Chuyen sang everyone: viewer1 va viewer2 dieu khien play/seek duoc nhung van bi chan anchor
        postJsonAsViewer("/api/v1/rooms/" + roomId + "/settings", "multi-host", hostToken, """
                {"controlMode":"everyone"}
                """);
        JsonNode v1Play = postJsonAsViewer("/api/v1/rooms/" + roomId + "/playback", "multi-v1", v1Token, """
                {"action":"play","positionSec":70.0}
                """);
        assertEquals(++expectedVersion, v1Play.path("data").path("stateVersion").asLong());

        JsonNode v2Seek = postJsonAsViewer("/api/v1/rooms/" + roomId + "/playback", "multi-v2", v2Token, """
                {"action":"seek","positionSec":85.0}
                """);
        assertEquals(++expectedVersion, v2Seek.path("data").path("stateVersion").asLong());

        mockMvc.perform(post("/api/v1/rooms/{roomId}/playback", roomId)
                        .header("X-Room-Token", v1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"anchor\",\"positionSec\":88.0}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        mockMvc.perform(get("/api/v1/rooms/{roomId}/snapshot", roomId)
                        .header("X-Room-Token", v2Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stateVersion").value(expectedVersion))
                .andExpect(jsonPath("$.data.positionSec").value(85.0));
    }
}
