package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.WatchRoomService;
import com.rapphim.warehouse.service.WatchRoomService.ChatInput;
import com.rapphim.warehouse.service.WatchRoomService.ChatRateLimitException;
import com.rapphim.warehouse.service.WatchRoomService.CreateRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.JoinResult;
import com.rapphim.warehouse.service.WatchRoomService.JoinRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.RoomCapacityException;
import com.rapphim.warehouse.service.WatchRoomService.RoomForbiddenException;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfig;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfigInput;
import com.rapphim.warehouse.service.admin.CommunityModels.AlreadyVotedException;
import com.rapphim.warehouse.service.admin.CommunityModels.CommentInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CreatePollInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ErrorReportInput;
import com.rapphim.warehouse.service.admin.CommunityModels.FilterConfig;
import com.rapphim.warehouse.service.admin.CommunityModels.RatingInput;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.node.StringNode;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Kiem thu Pha 3A: Quan tri WatchRoom truc tiep (config, mute, kick+banIP, chat filter,
 * thong bao, control play/pause/close, SSE events) va Cong dong ben vung (binh luan,
 * regex filter, shadowban, bao cao loi, danh gia sao, khao sat Poll va RBAC).
 */
@SpringBootTest
@AutoConfigureMockMvc
@org.junit.jupiter.api.TestMethodOrder(org.junit.jupiter.api.MethodOrderer.MethodName.class)
class WatchRoomModerationAndCommunityTest {

    @TempDir
    static Path webTempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> webTempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private static AdminProperties propsFor(Path dir) {
        return new AdminProperties("", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
    }

    // ------------------------------------------------------------------ Unit Tests: WatchRoom Config & Filter

    @Test
    void cauHinhPhongGioiHanCooldownVaLocChatWatchRoom(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        AdminCommunityService community = new AdminCommunityService(props, mapper);
        AdminRoomsService[] roomsHolder = new AdminRoomsService[1];
        WatchRoomService watchRoom = new WatchRoomService(
                new SimpleProvider<>(() -> roomsHolder[0]),
                new SimpleProvider<>(() -> community),
                null
        );
        roomsHolder[0] = new AdminRoomsService(props, mapper, watchRoom);

        try {
            RoomGlobalConfig defaults = roomsHolder[0].getConfig();
            assertTrue(defaults.allowCreateRoom());
            assertTrue(defaults.requireLoginToCreate());
            assertEquals(200, defaults.maxRooms());
            assertEquals(5, defaults.maxMembersPerRoom());
            assertEquals(2, defaults.freeMaxMembersPerRoom());
            assertEquals(0L, defaults.chatCooldownMs());
            assertTrue(defaults.autoFilterRoomChat());

            assertThrows(IllegalArgumentException.class, () ->
                    roomsHolder[0].updateConfig(new RoomGlobalConfigInput(null, null, 0, null, null, null)));

            roomsHolder[0].updateConfig(new RoomGlobalConfigInput(false, true, 2, 2, 5000L, true));
            assertTrue(Files.exists(dir.resolve("rooms-config.json")));

            // Kiem tra nap lai tu dia
            AdminRoomsService reloaded = new AdminRoomsService(props, mapper, watchRoom);
            assertFalse(reloaded.getConfig().allowCreateRoom());
            assertTrue(reloaded.getConfig().requireLoginToCreate());
            assertEquals(2, reloaded.getConfig().maxRooms());
            assertEquals(2, reloaded.getConfig().maxMembersPerRoom());
            assertEquals(5000L, reloaded.getConfig().chatCooldownMs());

            // allowCreateRoom = false chan tao phong
            CreateRoomInput roomInput = new CreateRoomInput(
                    "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", null, "host_only", "Host", "#c9a45c");
            assertThrows(RoomForbiddenException.class, () -> watchRoom.createRoom(roomInput));

            // requireLoginToCreate = true chan khach vang lai, cho phep user da dang nhap
            roomsHolder[0].updateConfig(new RoomGlobalConfigInput(true, true, 1, 2, 5000L, true));
            assertThrows(UnauthorizedException.class, () -> watchRoom.createRoom(roomInput));
            JoinResult host = watchRoom.createRoom(roomInput, "198.51.100.1", "Chrome", "user-1", "USR-000001");
            String roomId = host.room().roomId();

            // maxRooms = 1 chan phong thu 2
            assertThrows(RoomCapacityException.class, () ->
                    watchRoom.createRoom(roomInput, "198.51.100.2", "Chrome", "user-2", "USR-000002"));

            // maxMembersPerRoom = 2
            JoinResult guest = watchRoom.joinRoom(roomId, new JoinRoomInput(null, "Guest", "#10b981"),
                    "198.51.100.3", "Safari", "user-2", "USR-000002");
            assertThrows(RoomCapacityException.class, () ->
                    watchRoom.joinRoom(roomId, new JoinRoomInput(null, "Guest 2", "#10b981"),
                            "198.51.100.4", "Chrome", "user-3", "USR-000003"));

            // Auto filter chat & chatCooldownMs
            community.saveFilterConfig(new FilterConfig(true, false, true,
                    List.of("spamword"), List.of("bad\\d+")));
            assertNull(community.filterChatOrNull("Visit https://evil.com"));
            assertNull(community.filterChatOrNull("Co SPAMWORD o day"));
            assertNull(community.filterChatOrNull("Code bad999"));
            assertEquals("Xin chao", community.filterChatOrNull("  Xin chao  "));

            assertThrows(IllegalArgumentException.class, () ->
                    watchRoom.sendChat(roomId, guest.token(), new ChatInput("Link https://spam.com")));
            assertThrows(IllegalArgumentException.class, () ->
                    watchRoom.sendChat(roomId, guest.token(), new ChatInput("Noi bad42")));

            assertNotNull(watchRoom.sendChat(roomId, guest.token(), new ChatInput("Phim hay qua")));
            assertThrows(ChatRateLimitException.class, () ->
                    watchRoom.sendChat(roomId, guest.token(), new ChatInput("Gui lien tiep")));
        } finally {
            watchRoom.shutdown();
        }
    }

    // ------------------------------------------------------------------ Unit Tests: Community Caps & Regex

    @Test
    void congDongRegexValidationGioiHanMaxVaBenVungKhiTaiLai(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        AdminCommunityService svc = new AdminCommunityService(props, mapper);

        // Regex sai phai nem IllegalArgumentException (HTTP 400)
        assertThrows(IllegalArgumentException.class, () ->
                svc.saveFilterConfig(new FilterConfig(true, false, true, List.of(), List.of("[broken("))));

        // Gioi han MAX_REGEX_PATTERNS = 50 & MAX_BLOCKED_KEYWORDS = 200
        List<String> tooManyRegex = new ArrayList<>();
        for (int i = 0; i < CommunityModels.MAX_REGEX_PATTERNS + 1; i++) {
            tooManyRegex.add("pat" + i);
        }
        assertThrows(IllegalArgumentException.class, () ->
                svc.saveFilterConfig(new FilterConfig(true, false, true, List.of(), tooManyRegex)));

        List<String> tooManyKw = new ArrayList<>();
        for (int i = 0; i < CommunityModels.MAX_BLOCKED_KEYWORDS + 1; i++) {
            tooManyKw.add("kw" + i);
        }
        assertThrows(IllegalArgumentException.class, () ->
                svc.saveFilterConfig(new FilterConfig(true, false, true, tooManyKw, List.of())));

        // Tran MAX_POLLS = 30
        for (int i = 0; i < CommunityModels.MAX_POLLS + 5; i++) {
            svc.createPoll(new CreatePollInput("Cau hoi " + i, "all", true,
                    List.of(StringNode.valueOf("A"), StringNode.valueOf("B"))));
        }
        assertEquals(CommunityModels.MAX_POLLS, svc.listPolls().size());

        // Tran MAX_REPORTS = 500
        for (int i = 0; i < CommunityModels.MAX_REPORTS + 5; i++) {
            svc.submitReport(new ErrorReportInput("kkphim", "phim-a", "Phim A", "Tap 1", 0, "video",
                    "Loi " + i, "User"), null, "User", "10.0.0.1");
        }
        assertEquals(CommunityModels.MAX_REPORTS, svc.listReports(null).size());

        // Tran MAX_RATED_MOVIES = 1000
        for (int i = 0; i < CommunityModels.MAX_RATED_MOVIES + 5; i++) {
            svc.submitRating(new RatingInput("kkphim", "movie-" + i, "Movie " + i, 5), "ip:1.1.1.1");
        }
        assertEquals(CommunityModels.MAX_RATED_MOVIES, svc.listRatings().size());

        // Tran MAX_COMMENTS = 2000 (giu binh luan da ghim)
        var firstComment = svc.addComment(
                new CommentInput("kkphim", "phim-pin", "Phim Pin", "Ghim toi", "Admin", "#fff"),
                "u1", "USR-111111", "PinUser", "#fff", "10.0.0.2", false);
        svc.patchComment(firstComment.id(), new CommunityModels.CommentPatchInput(null, true, null));
        for (int i = 0; i < CommunityModels.MAX_COMMENTS + 5; i++) {
            svc.addComment(new CommentInput("kkphim", "phim-a", "Phim A", "Binh luan " + i, "U", "#fff"),
                    null, null, "U", "#fff", "10.0.0.3", false);
        }
        var allAdminComments = svc.listAdminComments(null, null);
        assertEquals(CommunityModels.MAX_COMMENTS, allAdminComments.size());
        assertTrue(allAdminComments.stream().anyMatch(c -> c.id().equals(firstComment.id())));

        // Poll vote & duplicate check
        var poll = svc.listPolls().get(0);
        String optId = poll.options().get(0).id();
        var voted = svc.votePoll(poll.id(), optId, "usr:u1");
        assertEquals(1L, voted.totalVotes());
        assertThrows(AlreadyVotedException.class, () -> svc.votePoll(poll.id(), optId, "usr:u1"));
        assertThrows(ResourceNotFoundException.class, () -> svc.votePoll("khong-ton-tai", optId, "usr:u1"));

        // Khoi dong lai doc tu community-state.json
        assertTrue(Files.exists(dir.resolve("community-state.json")));
        AdminCommunityService reloaded = new AdminCommunityService(props, mapper);
        assertEquals(CommunityModels.MAX_COMMENTS, reloaded.listAdminComments(null, null).size());
        assertEquals(CommunityModels.MAX_POLLS, reloaded.listPolls().size());
        assertEquals(CommunityModels.MAX_RATED_MOVIES, reloaded.listRatings().size());
    }

    // ------------------------------------------------------------------ End-to-End HTTP Integration Test (MockMvc)

    @Test
    void luongTichHopHttpWatchRoomLiveControlSseRbacVaCongDong() throws Exception {
        // 1. Khoi tao super_admin, moderator va uploader
        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"boss3a","password":"RootPassword123","displayName":"Boss 3A"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String rootSession = objectMapper.readTree(setupRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        createStaff(rootSession, "mod3a", "Mod 3A", "moderator", "ModPass123");
        createStaff(rootSession, "up3a", "Uploader 3A", "uploader", "UpPass123");
        String modSession = loginAdmin("mod3a", "ModPass123");
        String upSession = loginAdmin("up3a", "UpPass123");

        // RBAC module "rooms": uploader bi 403; moderator duoc cap du quyen tao/sua/xoa tren "rooms"
        mockMvc.perform(get("/api/v1/admin/v2/rooms").header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/v2/community/comments").header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/admin/v2/community/polls")
                        .header("X-Admin-Session", upSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"question":"Uploader tao poll?","placement":"all","options":["Co","Khong"]}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
        mockMvc.perform(get("/api/v1/admin/v2/rooms").header("X-Admin-Session", modSession))
                .andExpect(status().isOk());
        MvcResult modPollRes = mockMvc.perform(post("/api/v1/admin/v2/community/polls")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"question":"Mod tao poll?","placement":"all","options":["Co","Khong"]}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String modPollId = objectMapper.readTree(modPollRes.getResponse().getContentAsString())
                .path("data").path("id").asText();
        mockMvc.perform(delete("/api/v1/admin/v2/community/polls/" + modPollId)
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());

        // 2. Dang ky 2 nguoi xem
        String viewerAToken = registerViewer("viewerA3a@example.com", "ViewerPass123", "Khan Gia A", "198.51.100.11");
        String viewerBToken = registerViewer("viewerB3a@example.com", "ViewerPass123", "Khan Gia B", "198.51.100.12");

        // 3. WatchRoom: tao phong, tham gia, SSE + tat ca thao tac Admin Live Control
        MvcResult createRoomRes = mockMvc.perform(post("/api/v1/rooms")
                        .header("X-Viewer-Token", viewerAToken)
                        .header("X-Forwarded-For", "198.51.100.11")
                        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0) Chrome/122.0")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"movieSlug":"mai-2024","provider":"kkphim","movieName":"Mai","hostName":"Chu Phong A"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String roomId = objectMapper.readTree(createRoomRes.getResponse().getContentAsString())
                .path("data").path("room").path("roomId").asText();
        String hostToken = objectMapper.readTree(createRoomRes.getResponse().getContentAsString())
                .path("data").path("token").asText();

        MvcResult joinRoomRes = mockMvc.perform(post("/api/v1/rooms/" + roomId + "/join")
                        .header("X-Viewer-Token", viewerBToken)
                        .header("X-Forwarded-For", "198.51.100.77")
                        .header("User-Agent", "Mozilla/5.0 (iPhone) Safari/604.1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"Khach B","color":"#38bdf8"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode joinJson = objectMapper.readTree(joinRoomRes.getResponse().getContentAsString());
        String guestToken = joinJson.path("data").path("token").asText();
        String guestMemberId = joinJson.path("data").path("memberId").asText();

        MvcResult sseHost = mockMvc.perform(get("/api/v1/rooms/" + roomId + "/events").param("token", hostToken))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();

        mockMvc.perform(get("/api/v1/admin/v2/rooms").header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].roomId").value(roomId))
                .andExpect(jsonPath("$.data[0].memberCount").value(2));

        mockMvc.perform(get("/api/v1/admin/v2/rooms/" + roomId).header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.members.length()").value(2))
                .andExpect(jsonPath("$.data.members[1].ip").value("198.51.100.77"));

        // Chat + delete 1 message + clear chat
        MvcResult chat1 = mockMvc.perform(post("/api/v1/rooms/" + roomId + "/chat")
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Tin nhan 1\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String msg1Id = objectMapper.readTree(chat1.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(post("/api/v1/rooms/" + roomId + "/chat")
                        .header("X-Room-Token", hostToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Tin nhan 2\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/admin/v2/rooms/" + roomId + "/chat/" + msg1Id)
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/admin/v2/rooms/" + roomId + "/chat")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());

        // Admin notice + mute + control play/pause + kick banIp + close room
        mockMvc.perform(post("/api/v1/admin/v2/rooms/" + roomId + "/notice")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"message\":\"Giu van minh nhe\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/admin/v2/rooms/" + roomId + "/members/" + guestMemberId + "/mute")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"muted\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.muted").value(true));

        mockMvc.perform(post("/api/v1/rooms/" + roomId + "/chat")
                        .header("X-Room-Token", guestToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Khong gui duoc\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        mockMvc.perform(post("/api/v1/admin/v2/rooms/" + roomId + "/control")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"play\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.playing").value(true));

        mockMvc.perform(post("/api/v1/admin/v2/rooms/" + roomId + "/members/" + guestMemberId + "/kick")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"banIp\":true,\"reason\":\"Spam\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/rooms/" + roomId + "/join")
                        .header("X-Viewer-Token", viewerBToken)
                        .header("X-Forwarded-For", "198.51.100.77")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Quay Lai\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ROOM_FORBIDDEN"));

        mockMvc.perform(post("/api/v1/admin/v2/rooms/" + roomId + "/control")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"action\":\"close\",\"reason\":\"Bao tri\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.closed").value(true));

        mockMvc.perform(get("/api/v1/rooms/" + roomId)).andExpect(status().isNotFound());

        String sseLog = "";
        long sseDeadline = System.nanoTime() + 2_000_000_000L;
        while (System.nanoTime() < sseDeadline) {
            sseLog = sseHost.getResponse().getContentAsString();
            if (sseLog.contains("event:chat_deleted")
                    && sseLog.contains("event:chat_cleared")
                    && sseLog.contains("event:admin_notice")
                    && sseLog.contains("event:member_muted")
                    && sseLog.contains("event:playback")
                    && sseLog.contains("event:member_kicked")
                    && sseLog.contains("event:room_closed")) {
                break;
            }
            Thread.sleep(20L);
        }
        assertTrue(sseLog.contains("event:chat_deleted"));
        assertTrue(sseLog.contains("event:chat_cleared"));
        assertTrue(sseLog.contains("event:admin_notice"));
        assertTrue(sseLog.contains("event:member_muted"));
        assertTrue(sseLog.contains("event:playback"));
        assertTrue(sseLog.contains("event:member_kicked"));
        assertTrue(sseLog.contains("event:room_closed"));

        // 4. Community: FilterConfig, Comments (approved, spam, pending, shadowban), Ratings, Reports, Polls
        mockMvc.perform(post("/api/v1/admin/v2/community/filters")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"autoModeration\":true,\"requireApproval\":false,\"blockLinks\":true,\"blockedKeywords\":[\"casino\"],\"regexPatterns\":[\"[invalid\"]}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/v1/admin/v2/community/filters")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"autoModeration\":true,\"requireApproval\":false,\"blockLinks\":true,\"blockedKeywords\":[\"casino\"],\"regexPatterns\":[\"quang.?cao\"]}"))
                .andExpect(status().isOk());

        // Binh luan hop le
        MvcResult okCmt = mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", viewerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"mai-2024\",\"movieName\":\"Mai\",\"text\":\"Phim rat hay\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"))
                .andReturn();
        String okCmtId = objectMapper.readTree(okCmt.getResponse().getContentAsString()).path("data").path("id").asText();

        // Binh luan dinh bo loc -> spam, khong hien o public GET
        mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", viewerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"mai-2024\",\"text\":\"Nhan vao https://casino.vip\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("spam"));

        // Bat requireApproval -> binh luan cua B vao pending, chi B thay
        mockMvc.perform(post("/api/v1/admin/v2/community/filters")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"autoModeration\":true,\"requireApproval\":true,\"blockLinks\":true,\"blockedKeywords\":[\"casino\"],\"regexPatterns\":[\"quang.?cao\"]}"))
                .andExpect(status().isOk());

        MvcResult pendingRes = mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", viewerBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"mai-2024\",\"text\":\"Cho duyet\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andReturn();
        String pendingId = objectMapper.readTree(pendingRes.getResponse().getContentAsString()).path("data").path("id").asText();

        mockMvc.perform(get("/api/v1/community/comments?provider=kkphim&slug=mai-2024")
                        .header("X-Viewer-Token", viewerAToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1));
        mockMvc.perform(get("/api/v1/community/comments?provider=kkphim&slug=mai-2024")
                        .header("X-Viewer-Token", viewerBToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2));

        // Admin duyet + ghim + tra loi binh luan cua B
        mockMvc.perform(patch("/api/v1/admin/v2/community/comments/" + pendingId)
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"approved\",\"pinned\":true,\"replyAdminText\":\"Cam on ban\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pinned").value(true))
                .andExpect(jsonPath("$.data.replyAdminText").value("Cam on ban"));

        // Shadowban viewer A -> A dang van thay "approved", nhung B khong thay
        String shortIdA = lookupShortId(modSession, "viewerA3a@example.com");
        mockMvc.perform(patch("/api/v1/admin/v2/users/" + shortIdA)
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"banStatus\":\"shadowban\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", viewerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"mai-2024\",\"text\":\"Binh luan shadow\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"));

        mockMvc.perform(get("/api/v1/community/comments?provider=kkphim&slug=mai-2024")
                        .header("X-Viewer-Token", viewerAToken))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("Binh luan shadow")));
        mockMvc.perform(get("/api/v1/community/comments?provider=kkphim&slug=mai-2024")
                        .header("X-Viewer-Token", viewerBToken))
                .andExpect(status().isOk())
                .andExpect(content().string(not(containsString("Binh luan shadow"))));

        // Nguoi dung xoa binh luan cua chinh minh, bi chan xoa cua nguoi khac
        mockMvc.perform(delete("/api/v1/community/comments/" + okCmtId)
                        .header("X-Viewer-Token", viewerBToken))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/v1/community/comments/" + okCmtId)
                        .header("X-Viewer-Token", viewerAToken))
                .andExpect(status().isOk());

        // Ratings
        mockMvc.perform(post("/api/v1/community/ratings")
                        .header("X-Viewer-Token", viewerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"mai-2024\",\"movieName\":\"Mai\",\"score\":5}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.avgRating").value(5.0))
                .andExpect(jsonPath("$.data.myScore").value(5));
        mockMvc.perform(post("/api/v1/community/ratings")
                        .header("X-Viewer-Token", viewerBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"mai-2024\",\"score\":3}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.avgRating").value(4.0))
                .andExpect(jsonPath("$.data.totalVotes").value(2));
        mockMvc.perform(get("/api/v1/admin/v2/community/ratings").header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].key").value("kkphim:mai-2024"));

        // Error reports
        MvcResult repRes = mockMvc.perform(post("/api/v1/community/reports")
                        .header("X-Viewer-Token", viewerBToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"mai-2024\",\"movieName\":\"Mai\",\"episodeName\":\"Tap 1\",\"serverIndex\":0,\"category\":\"subtitle\",\"description\":\"Lech phu de\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("open"))
                .andReturn();
        String repId = objectMapper.readTree(repRes.getResponse().getContentAsString()).path("data").path("id").asText();
        mockMvc.perform(patch("/api/v1/admin/v2/community/reports/" + repId)
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"resolved\",\"adminNote\":\"Da cap nhat sub\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("resolved"));

        // Polls (super_admin tao -> viewer vote -> chong vote trung -> toggle tat)
        MvcResult pollRes = mockMvc.perform(post("/api/v1/admin/v2/community/polls")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"Chat luong phim?\",\"placement\":\"watch\",\"options\":[\"Tuyet\",\"Tam\"]}"))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode pollNode = objectMapper.readTree(pollRes.getResponse().getContentAsString()).path("data");
        String pollId = pollNode.path("id").asText();
        String optId = pollNode.path("options").get(0).path("id").asText();

        mockMvc.perform(get("/api/v1/community/polls/active?placement=home"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));
        mockMvc.perform(get("/api/v1/community/polls/active?placement=watch"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].voterKeys").doesNotExist());

        mockMvc.perform(post("/api/v1/community/polls/" + pollId + "/vote")
                        .header("X-Viewer-Token", viewerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"optionId\":\"" + optId + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalVotes").value(1))
                .andExpect(jsonPath("$.data.voterKeys").doesNotExist());
        mockMvc.perform(post("/api/v1/community/polls/" + pollId + "/vote")
                        .header("X-Viewer-Token", viewerAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"optionId\":\"" + optId + "\"}"))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("ALREADY_VOTED"));

        mockMvc.perform(patch("/api/v1/admin/v2/community/polls/" + pollId + "/toggle")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.active").value(false));
        mockMvc.perform(delete("/api/v1/admin/v2/community/polls/" + pollId)
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());
    }

    @Test
    void vipCongKhaiModKhongGioiHanUploadPngLikeBinhLuanHighlightsVaSeoSeasonal() throws Exception {
        String adminSession = loginAdmin("boss3a", "RootPassword123");
        String vipToken = registerViewer("vip.room@99phim.vn", "Viewer#1234", "VipHost", "198.51.100.81");
        String modToken = registerViewer("mod.room@99phim.vn", "Viewer#1234", "ModRoom", "198.51.100.82");
        String userToken = registerViewer("user.room@99phim.vn", "Viewer#1234", "UserNormal", "198.51.100.83");

        String vipShort = lookupShortId(adminSession, "vip.room@99phim.vn");
        String modShort = lookupShortId(adminSession, "mod.room@99phim.vn");

        // Cap VIP cho vip.room va Mod cho mod.room
        mockMvc.perform(post("/api/v1/admin/v2/users/" + vipShort + "/vip")
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"days\":30}"))
                .andExpect(status().isOk());
        mockMvc.perform(patch("/api/v1/admin/v2/users/" + modShort)
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityRole\":\"mod\"}"))
                .andExpect(status().isOk());

        // 1. VIP tao phong cong khai co mat khau -> nguoi thuong thay trong /api/v1/rooms, Mod vao khong can mat khau
        MvcResult vipRoomRes = mockMvc.perform(post("/api/v1/rooms")
                        .header("X-Viewer-Token", vipToken)
                        .header("X-Forwarded-For", "198.51.100.81")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"movieSlug\":\"vip-public\",\"provider\":\"kkphim\",\"movieName\":\"Phim VIP\",\"password\":\"1234\",\"isPublic\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.room.isPublic").value(true))
                .andReturn();
        String vipRoomId = objectMapper.readTree(vipRoomRes.getResponse().getContentAsString())
                .path("data").path("room").path("roomId").asText();

        mockMvc.perform(get("/api/v1/rooms")
                        .header("X-Viewer-Token", userToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.roomId == '" + vipRoomId + "')]").isNotEmpty());

        // Mod vao phong VIP co mat khau ma khong can nhap mat khau
        MvcResult modJoinRes = mockMvc.perform(post("/api/v1/rooms/" + vipRoomId + "/join")
                        .header("X-Viewer-Token", modToken)
                        .header("X-Forwarded-For", "198.51.100.82")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"ModRoom\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String modRoomToken = objectMapper.readTree(modJoinRes.getResponse().getContentAsString())
                .path("data").path("token").asText();

        // Mod tai anh PNG hop le vao chat phong Xem chung
        byte[] fakePng = new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
        MockMultipartFile pngFile = new MockMultipartFile("file", "meme.png", "image/png", fakePng);
        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/rooms/" + vipRoomId + "/chat/gif")
                        .file(pngFile)
                        .header("X-Viewer-Token", modToken)
                        .header("X-Room-Token", modRoomToken)
                        .header("X-Forwarded-For", "198.51.100.82"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.url", containsString(".png")))
                .andReturn();
        String uploadedUrl = objectMapper.readTree(uploadRes.getResponse().getContentAsString())
                .path("data").path("url").asText();
        assertTrue(uploadedUrl.startsWith("/api/v1/rooms/" + vipRoomId + "/media/"));

        mockMvc.perform(get(uploadedUrl))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_PNG));

        // 2. Mod tao phong khong gioi han thanh vien va xoa phong
        MvcResult modRoomRes = mockMvc.perform(post("/api/v1/rooms")
                        .header("X-Viewer-Token", modToken)
                        .header("X-Forwarded-For", "198.51.100.82")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"movieSlug\":\"mod-unlim\",\"provider\":\"kkphim\",\"movieName\":\"Phim Mod\",\"isPublic\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.room.unlimitedMembers").value(true))
                .andReturn();
        String modRoomId = objectMapper.readTree(modRoomRes.getResponse().getContentAsString())
                .path("data").path("room").path("roomId").asText();

        // Mod co the xoa bat ky phong nao (bao gom phong cua VIP)
        mockMvc.perform(delete("/api/v1/rooms/" + vipRoomId)
                        .header("X-Viewer-Token", modToken)
                        .header("X-Forwarded-For", "198.51.100.82"))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/rooms/" + vipRoomId))
                .andExpect(status().isNotFound());
        mockMvc.perform(delete("/api/v1/rooms/" + modRoomId)
                        .header("X-Viewer-Token", modToken)
                        .header("X-Forwarded-For", "198.51.100.82"))
                .andExpect(status().isOk());

        // 3. Binh luan + Like binh luan + Highlights cong dong that (dam bao tat duyet thu cong truoc khi gui)
        mockMvc.perform(post("/api/v1/admin/v2/community/filters")
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"autoModeration\":true,\"requireApproval\":false,\"blockLinks\":true,\"blockedKeywords\":[],\"regexPatterns\":[]}"))
                .andExpect(status().isOk());

        MvcResult cmtRes = mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", userToken)
                        .header("X-Forwarded-For", "198.51.100.83")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"phim-hay-test\",\"movieName\":\"Phim Hay Test\",\"text\":\"Phim cực cuốn!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"))
                .andReturn();
        String commentId = objectMapper.readTree(cmtRes.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(post("/api/v1/community/comments/" + commentId + "/like")
                        .header("X-Viewer-Token", vipToken)
                        .header("X-Forwarded-For", "198.51.100.81"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.likeCount").value(1))
                .andExpect(jsonPath("$.data.likedByMe").value(true));

        mockMvc.perform(get("/api/v1/community/highlights"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.topComments[0].id").value(commentId))
                .andExpect(jsonPath("$.data.topComments[0].likeCount").value(1))
                .andExpect(jsonPath("$.data.mostDiscussed[?(@.slug == 'phim-hay-test')]").isNotEmpty());

        // 4. Footer badge moi + SEO xoa canonicalBaseUrl + Studio seasonal
        assertEquals("Việt Nam Tôi Yêu", AdminStateService.SiteConfig.DEFAULT_FOOTER_BADGE_TEXT);
        AdminOpsModels.SeoConfig cleanSeo = AdminOpsModels.SeoConfig.sanitize(
                new AdminOpsModels.SeoConfig("", "Title", "%s | Site", "Desc", "", "{name}", "{name}", "", List.of()));
        assertEquals("", cleanSeo.canonicalBaseUrl());
        AdminStudioModels.ThemeStylingConfig winterTheme = AdminStudioModels.ThemeStylingConfig.sanitize(
                new AdminStudioModels.ThemeStylingConfig("dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam",
                        "portrait", 5, 2, true, "winter", "low", true, "light", "heavy", true));
        assertEquals("winter", winterTheme.seasonalEffect());
        assertEquals("low", winterTheme.seasonalIntensity());
        assertTrue(winterTheme.winterFrostBorder());
        assertEquals("light", winterTheme.winterCardFrost());
        assertEquals("heavy", winterTheme.winterSectionFrost());
        assertEquals("light", winterTheme.winterPanelFrost());

        AdminStudioModels.ThemeStylingConfig rainTheme = AdminStudioModels.ThemeStylingConfig.sanitize(
                new AdminStudioModels.ThemeStylingConfig("dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam",
                        "portrait", 5, 2, true, "rain", "high", false, "off", "off", false,
                        "petals_only", "bright", true, "golden", "downpour", "heavy",
                        true, "frequent", "Tắt mưa", "Mở mưa", List.of("home", "tv", "INVALID")));
        assertEquals("rain", rainTheme.seasonalEffect());
        assertEquals("high", rainTheme.seasonalIntensity());
        assertFalse(rainTheme.winterFrostBorder());
        assertEquals("downpour", rainTheme.rainStyle());
        assertEquals("heavy", rainTheme.rainCardDrip());
        assertEquals("bright", rainTheme.summerSunIntensity());
        assertFalse(rainTheme.summerFocusGlow());
        assertEquals("golden", rainTheme.fallLeafStyle());
        assertEquals("petals_only", rainTheme.springStyle());
        assertTrue(rainTheme.rainThunderEnabled());
        assertEquals("frequent", rainTheme.rainThunderFrequency());
        assertEquals("Tắt mưa", rainTheme.seasonalHideLabel());
        assertEquals("Mở mưa", rainTheme.seasonalShowLabel());
        assertEquals(List.of("home", "tv"), rainTheme.seasonalTargets());
        assertTrue(rainTheme.seasonalSoundEnabled());
        assertEquals(65, rainTheme.seasonalSoundVolume());

        AdminStudioModels.ThemeStylingConfig audioClamped = AdminStudioModels.ThemeStylingConfig.sanitize(
                new AdminStudioModels.ThemeStylingConfig(
                        "dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam", "portrait",
                        5, 2, true, "winter", "medium", true, "medium", "heavy", "medium",
                        true, "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                        true, "medium", "", "", List.of("home"), false, 145));
        assertFalse(audioClamped.seasonalSoundEnabled());
        assertEquals(100, audioClamped.seasonalSoundVolume());
        assertEquals(35, audioClamped.moonlightDarkness());
        assertEquals(15, audioClamped.moonlightCardDim());
        assertEquals(65, audioClamped.moonlightBrightness());

        AdminStudioModels.ThemeStylingConfig moonlightTheme = AdminStudioModels.ThemeStylingConfig.sanitize(
                AdminStudioModels.ThemeStylingConfig.fromJson(
                        "dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam", "portrait",
                        5, 2, true, "moonlight", "medium", false, "off", "off", "off",
                        false, "blossom_mix", "warm", false, "maple_mix", "steady", "off",
                        false, "medium", "", "", List.of("home"), true, 70, 95, -5, 130));
        assertEquals("moonlight", moonlightTheme.seasonalEffect());
        assertEquals(80, moonlightTheme.moonlightDarkness());
        assertEquals(0, moonlightTheme.moonlightCardDim());
        assertEquals(100, moonlightTheme.moonlightBrightness());
    }

    private void createStaff(String session, String user, String name, String role, String pw) throws Exception {
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"%s\",\"displayName\":\"%s\",\"role\":\"%s\",\"password\":\"%s\"}"
                                .formatted(user, name, role, pw)))
                .andExpect(status().isOk());
    }

    private String loginAdmin(String user, String pw) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"%s\",\"password\":\"%s\"}".formatted(user, pw)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }

    private String registerViewer(String email, String pw, String name, String ip) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/auth/register")
                        .header("X-Forwarded-For", ip)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"%s\",\"password\":\"%s\",\"name\":\"%s\",\"color\":\"blue\"}"
                                .formatted(email, pw, name)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .path("data").path("token").asText();
    }

    private String lookupShortId(String adminSession, String email) throws Exception {
        MvcResult res = mockMvc.perform(get("/api/v1/admin/v2/users")
                        .header("X-Admin-Session", adminSession)
                        .param("q", email))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .path("data").path("items").get(0).path("shortId").asText();
    }

    private static final class SimpleProvider<T> implements ObjectProvider<T> {
        private final Supplier<T> supplier;
        SimpleProvider(Supplier<T> supplier) { this.supplier = supplier; }
        @Override public T getObject() { return supplier.get(); }
        @Override public T getObject(Object... args) { return supplier.get(); }
        @Override public T getIfAvailable() { return supplier.get(); }
        @Override public T getIfUnique() { return supplier.get(); }
    }
}
