package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.WatchRoomService.ChatInput;
import com.rapphim.warehouse.service.WatchRoomService.ChatMessage;
import com.rapphim.warehouse.service.WatchRoomService.CreateRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.JoinResult;
import com.rapphim.warehouse.service.WatchRoomService.JoinRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.ModerateMemberInput;
import com.rapphim.warehouse.service.WatchRoomService.RoomCapacityException;
import com.rapphim.warehouse.service.WatchRoomService.RoomForbiddenException;
import com.rapphim.warehouse.service.WatchRoomService.SettingsInput;
import com.rapphim.warehouse.service.WatchRoomService.VoiceStateInput;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffSaveInput;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminCommunityService;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfig;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfigInput;
import com.rapphim.warehouse.service.admin.AdminRoomsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserPatchInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.VoiceBanInput;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.CommunityForumService;
import com.rapphim.warehouse.service.admin.CommunityModels.CommentInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatMessage;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumOverview;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopicCreateInput;
import com.rapphim.warehouse.service.admin.CommunityModels.PersistedCommunityState;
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
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

/**
 * Kiem thu nang cap RBAC moderator, Watch Party VIP/Thuong + badge/avatar,
 * binh luan phim badge dong, dien dan & chat cong dong real-time (7 ngay) + thong bao tong.
 */
@SpringBootTest
@AutoConfigureMockMvc
class WatchRoomAndCommunityTest {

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

    @Autowired
    private AdminOpsService adminOpsService;

    private static AdminProperties propsFor(Path dir) {
        return new AdminProperties("", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
    }

    // ------------------------------------------------------------------ 1. RBAC Moderator Upgrade

    @Test
    void rbacModeratorCoToanQuyenRoomsVaUsersNhungGiuNguyenRoleKhacVaKhoaSystem(@TempDir Path dir) throws Exception {
        String legacyRbacJson = """
                {
                  "hmacSecretBase64": "",
                  "legacyStaffMigrated": true,
                  "rolePermissions": {
                    "moderator": {
                      "overview": {"view": true, "create": false, "edit": false, "delete": false},
                      "movies": {"view": true, "create": false, "edit": false, "delete": false},
                      "rooms": {"view": true, "create": false, "edit": true, "delete": true},
                      "users": {"view": true, "create": true, "edit": true, "delete": false}
                    },
                    "uploader": {
                      "overview": {"view": true, "create": false, "edit": false, "delete": false},
                      "movies": {"view": true, "create": true, "edit": true, "delete": false},
                      "rooms": {"view": false, "create": false, "edit": false, "delete": false}
                    }
                  },
                  "staffAccounts": []
                }
                """;
        Files.writeString(dir.resolve("admin-rbac.json"), legacyRbacJson);

        AdminAuthService auth = new AdminAuthService(propsFor(dir), new ObjectMapper());
        auth.setupInitialSuperadmin("bossrb", "RootPassword123", "Boss");
        auth.saveStaff(new StaffSaveInput(null, "modrb", "Dieu Phoi Vien", "moderator", "ModPass123", true, null));
        auth.saveStaff(new StaffSaveInput(null, "uprb", "Uploader", "uploader", "UpPass123", true, null));

        AdminPrincipal mod = auth.authenticate(null, "modrb", "ModPass123", "127.0.0.1");
        assertTrue(mod.can("rooms", "view"));
        assertTrue(mod.can("rooms", "create"));
        assertTrue(mod.can("rooms", "edit"));
        assertTrue(mod.can("rooms", "delete"));
        assertTrue(mod.can("users", "view"));
        assertTrue(mod.can("users", "create"));
        assertTrue(mod.can("users", "edit"));
        assertTrue(mod.can("users", "delete"));
        assertFalse(mod.can("system", "view"));
        assertFalse(mod.can("system", "edit"));

        AdminPrincipal up = auth.authenticate(null, "uprb", "UpPass123", "127.0.0.1");
        assertTrue(up.can("movies", "create"));
        assertFalse(up.can("movies", "delete"));
        assertFalse(up.can("rooms", "view"));
        assertFalse(up.can("users", "view"));
    }

    // ------------------------------------------------------------------ 2. Watch Party VIP vs Free Cap + Badges + Avatar

    @Test
    void watchPartyGioiHan2NguoiThuongVs10NguoiVipVaHuyHieuAvatar(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);

        // Tuong thich nguoc rooms-config.json cu thieu freeMaxMembersPerRoom -> mac dinh 2, VIP mac dinh 10
        Files.writeString(dir.resolve("rooms-config.json"), """
                {
                  "allowCreateRoom": true,
                  "requireLoginToCreate": true,
                  "maxRooms": 200,
                  "maxMembersPerRoom": 10,
                  "chatCooldownMs": 0,
                  "autoFilterRoomChat": true
                }
                """);

        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth);
        usersRef.set(users);

        AdminCommunityService community = new AdminCommunityService(props, mapper, new SimpleProvider<>(() -> users));
        AdminRoomsService[] roomsHolder = new AdminRoomsService[1];
        WatchRoomService watchRoom = new WatchRoomService(
                new SimpleProvider<>(() -> roomsHolder[0]),
                new SimpleProvider<>(() -> community),
                new SimpleProvider<>(() -> users)
        );
        roomsHolder[0] = new AdminRoomsService(props, mapper, watchRoom);

        try {
            RoomGlobalConfig cfg = roomsHolder[0].getConfig();
            assertEquals(10, cfg.maxMembersPerRoom());
            assertEquals(2, cfg.freeMaxMembersPerRoom());

            // Clamp 1..50 khi cap nhat
            roomsHolder[0].updateConfig(new RoomGlobalConfigInput(null, null, null, null, 99, null, null));
            assertEquals(50, roomsHolder[0].getConfig().freeMaxMembersPerRoom());
            roomsHolder[0].updateConfig(new RoomGlobalConfigInput(null, null, null, 10, 2, null, null));
            assertEquals(2, roomsHolder[0].getConfig().freeMaxMembersPerRoom());

            var freeHost = viewerAuth.register(
                    new RegisterInput("freehost@example.com", "Secret123", "Free Host", "blue"),
                    "198.51.100.1", "Chrome", "VN");
            var vipHost = viewerAuth.register(
                    new RegisterInput("viphost@example.com", "Secret123", "VIP Host", "amber"),
                    "198.51.100.2", "Chrome", "VN");
            var modGuest = viewerAuth.register(
                    new RegisterInput("modguest@example.com", "Secret123", "Mod Guest", "purple"),
                    "198.51.100.3", "Chrome", "VN");

            String vipShortId = users.shortIdForUser(vipHost.user().id());
            String modShortId = users.shortIdForUser(modGuest.user().id());
            users.grantVipByDays(vipShortId, 30, "Test VIP", "boss");
            users.updateUser(modShortId, new UserPatchInput(
                    null, null, null, null, null, null, null, null, null, null, null, "mod"
            ), "boss");

            // Upload 1x1 PNG avatar cho modGuest
            byte[] png = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
            viewerAuth.saveAvatar(modGuest.token(), new MockMultipartFile("file", "a.png", "image/png", png));

            // Phong Thuong -> maxMembers = 2
            CreateRoomInput input = new CreateRoomInput(
                    "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", null, "host_only", "Host", "#c9a45c");
            JoinResult freeRoom = watchRoom.createRoom(input, "198.51.100.1", "Chrome", freeHost.user().id(), null);
            assertEquals(2, freeRoom.room().maxMembers());
            assertEquals(2, watchRoom.getPublicInfo(freeRoom.room().roomId()).maxMembers());
            assertNull(freeRoom.room().members().get(0).badge());

            JoinResult modJoinedFree = watchRoom.joinRoom(
                    freeRoom.room().roomId(), new JoinRoomInput(null, "Mod", "#a855f7"),
                    "198.51.100.3", "Chrome", modGuest.user().id(), modShortId);
            assertEquals("mod", modJoinedFree.room().members().get(1).badge());
            assertNotNull(modJoinedFree.room().members().get(1).avatarUrl());
            assertTrue(modJoinedFree.room().members().get(1).avatarUrl().startsWith("/api/auth/avatar/"));

            ChatMessage modChat = watchRoom.sendChat(
                    freeRoom.room().roomId(), modJoinedFree.token(), new ChatInput("Xin chao"));
            assertEquals("mod", modChat.badge());
            assertNotNull(modChat.avatarUrl());

            RoomCapacityException fullFreeEx = assertThrows(RoomCapacityException.class, () ->
                    watchRoom.joinRoom(freeRoom.room().roomId(), new JoinRoomInput(null, "Extra", "#fff"),
                            "198.51.100.4", "Chrome", vipHost.user().id(), vipShortId));
            assertTrue(fullFreeEx.getMessage().contains("2"));
            assertTrue(fullFreeEx.getMessage().contains("10"));

            // Phong VIP -> maxMembers = 10
            JoinResult vipRoom = watchRoom.createRoom(input, "198.51.100.2", "Chrome", vipHost.user().id(), vipShortId);
            assertEquals(10, vipRoom.room().maxMembers());
            assertEquals("vip", vipRoom.room().members().get(0).badge());
            for (int i = 0; i < 9; i++) {
                watchRoom.joinRoom(vipRoom.room().roomId(), new JoinRoomInput(null, "Guest " + i, "#38bdf8"),
                        "198.51.100." + (10 + i), "Chrome", "uid-extra-" + i, null);
            }
            assertThrows(RoomCapacityException.class, () ->
                    watchRoom.joinRoom(vipRoom.room().roomId(), new JoinRoomInput(null, "Guest 10", "#38bdf8"),
                            "198.51.100.99", "Chrome", "uid-over", null));

            // Gioi han so phong theo bac: Free <= 1, VIP <= 2, Mod khong gioi han phong & thanh vien
            assertThrows(RoomForbiddenException.class, () ->
                    watchRoom.createRoom(input, "198.51.100.1", "Chrome", freeHost.user().id(), null));
            JoinResult vipSecond = watchRoom.createRoom(input, "198.51.100.2", "Chrome", vipHost.user().id(), vipShortId);
            assertNotNull(vipSecond.room().roomId());
            assertThrows(RoomForbiddenException.class, () ->
                    watchRoom.createRoom(input, "198.51.100.2", "Chrome", vipHost.user().id(), vipShortId));

            JoinResult modRoom1 = watchRoom.createRoom(input, "198.51.100.3", "Chrome", modGuest.user().id(), modShortId);
            JoinResult modRoom2 = watchRoom.createRoom(input, "198.51.100.3", "Chrome", modGuest.user().id(), modShortId);
            JoinResult modRoom3 = watchRoom.createRoom(input, "198.51.100.3", "Chrome", modGuest.user().id(), modShortId);
            assertEquals(WatchRoomService.UNLIMITED_MAX_MEMBERS, modRoom1.room().maxMembers());
            assertTrue(modRoom1.room().unlimitedMembers());
            assertNotEquals(modRoom2.room().roomId(), modRoom3.room().roomId());
        } finally {
            watchRoom.shutdown();
        }
    }

    // ------------------------------------------------------------------ 3. Movie Comments Live Badge + Avatar + Legacy JSON

    @Test
    void binhLuanPhimDocJsonCuVaCapNhatBadgeVipModTheoThoiGianThuc(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);

        // JSON community-state.json cu khong co authorAvatarUrl, authorBadge, topics, chatMessages, announcements
        Files.writeString(dir.resolve("community-state.json"), """
                {
                  "filterConfig": {"autoModeration": true, "requireApproval": false, "blockLinks": true, "blockedKeywords": [], "regexPatterns": []},
                  "comments": [
                    {
                      "id": "legacy-cmt-1",
                      "provider": "kkphim",
                      "slug": "mai-2024",
                      "movieName": "Mai",
                      "authorUserId": null,
                      "authorShortId": null,
                      "authorName": "Khach Cu",
                      "authorColor": "#c9a45c",
                      "authorIp": "10.0.0.1",
                      "text": "Binh luan cu",
                      "status": "approved",
                      "pinned": false,
                      "shadowbanned": false,
                      "createdAt": "2026-01-01T00:00:00Z",
                      "updatedAt": "2026-01-01T00:00:00Z"
                    }
                  ],
                  "reports": [],
                  "ratings": {},
                  "polls": []
                }
                """);

        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth);
        usersRef.set(users);

        AdminCommunityService community = new AdminCommunityService(props, mapper, new SimpleProvider<>(() -> users));

        var acc = viewerAuth.register(
                new RegisterInput("cmtuser@example.com", "Secret123", "Commenter", "blue"),
                "198.51.100.21", "Chrome", "VN");
        String shortId = users.shortIdForUser(acc.user().id());
        users.grantVipByDays(shortId, 15, "VIP", "boss");

        var created = community.addComment(
                new CommentInput("kkphim", "mai-2024", "Mai", "Phim qua dinh", "Commenter", "#38bdf8"),
                acc.user().id(), shortId, "Commenter", "blue", "198.51.100.21", false);
        assertEquals("vip", created.authorBadge());

        // Nang cap len Mod -> listPublicComments phan anh ngay "mod"
        users.updateUser(shortId, new UserPatchInput(
                null, null, null, null, null, null, null, null, null, null, null, "mod"
        ), "boss");
        var commentsAfterMod = community.listPublicComments("kkphim", "mai-2024", acc.user().id(), "198.51.100.21");
        assertEquals(2, commentsAfterMod.size());
        assertEquals("mod", commentsAfterMod.stream()
                .filter(c -> c.id().equals(created.id())).findFirst().orElseThrow().authorBadge());

        // Ha ve none + xoa VIP -> badge ve null ngay lap tuc
        users.updateUser(shortId, new UserPatchInput(
                null, "free", null, true, null, null, null, null, null, null, null, "none"
        ), "boss");
        var commentsAfterDemote = community.listPublicComments("kkphim", "mai-2024", acc.user().id(), "198.51.100.21");
        assertNull(commentsAfterDemote.stream()
                .filter(c -> c.id().equals(created.id())).findFirst().orElseThrow().authorBadge());
    }

    // ------------------------------------------------------------------ 4. Forum + Chat 7-day Prune + Announcements + SSE (MockMvc)

    @Test
    void dienDanPhongChatCongDongTuXoa7NgayThongBaoTongVaSseRealtime(@TempDir Path tempDir) throws Exception {
        // 4A. Unit check 7-day auto-prune va cron hook
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(tempDir);
        String oldIso = Instant.now().minus(8, ChronoUnit.DAYS).toString();
        String freshIso = Instant.now().minus(1, ChronoUnit.DAYS).toString();
        Files.writeString(tempDir.resolve("community-state.json"), """
                {
                  "filterConfig": {"autoModeration": true, "requireApproval": false, "blockLinks": true, "blockedKeywords": ["badword"], "regexPatterns": []},
                  "comments": [],
                  "reports": [],
                  "ratings": {},
                  "polls": [],
                  "topics": [],
                  "chatMessages": [
                    {"id": "old-1", "topicId": null, "authorUserId": "u1", "authorName": "Old", "authorColor": "#fff", "text": "Tin cu 8 ngay", "edited": false, "shadowbanned": false, "createdAt": "%s", "updatedAt": "%s"},
                    {"id": "new-1", "topicId": null, "authorUserId": "u1", "authorName": "New", "authorColor": "#fff", "text": "Tin moi 1 ngay", "edited": false, "shadowbanned": false, "createdAt": "%s", "updatedAt": "%s"}
                  ],
                  "announcements": []
                }
                """.formatted(oldIso, oldIso, freshIso, freshIso));

        AdminCommunityService unitCommunity = new AdminCommunityService(props, mapper);
        CommunityForumService unitForum = new CommunityForumService(unitCommunity, null, null);
        assertEquals(1, unitForum.listChatMessages(null, null).size());
        assertEquals("new-1", unitForum.listChatMessages(null, null).get(0).id());

        // Khi thoi gian troi qua 7 ngay, pruneExpiredMessages xoa tin nhan het han
        assertEquals(0, unitForum.pruneExpiredMessages());
        assertEquals(1, unitForum.pruneExpiredMessages(Instant.now().plus(7, ChronoUnit.DAYS)));
        assertEquals(0, unitForum.listChatMessages(null, null).size());
        unitForum.shutdown();

        // 4B. Integration HTTP MockMvc: RBAC, Forum, Chat (plain https + cooldown + mod edit/delete), Announcements, SSE, Cron
        String rootSession = ensureForumAdminSession();

        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"modforum","displayName":"Mod Forum","role":"moderator","password":"ModPassword123"}
                                """))
                .andExpect(status().isOk());

        MvcResult modLogin = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"modforum","password":"ModPassword123"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String modSession = objectMapper.readTree(modLogin.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        // Moderator tao duoc poll va truy cap users delete, nhung van bi chan o /rbac (module system)
        mockMvc.perform(post("/api/v1/admin/v2/community/polls")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"question":"Mod tao poll duoc khong?","placement":"all","options":["Co","Khong"]}
                                """))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/admin/v2/rbac").header("X-Admin-Session", modSession))
                .andExpect(status().isForbidden());

        String userToken = registerViewer("forumuser@example.com", "ViewerPass123", "Thanh Vien A", "198.51.100.31");
        String modViewerToken = registerViewer("forummod@example.com", "ViewerPass123", "Mod Cong Dong", "198.51.100.32");

        // Gan communityRole = mod cho forummod
        String modViewerShortId = lookupShortId(modSession, "forummod@example.com");
        mockMvc.perform(patch("/api/v1/admin/v2/users/" + modViewerShortId)
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"communityRole":"mod"}
                                """))
                .andExpect(status().isOk());

        // Dang ky kenh SSE /api/v1/community/events
        MvcResult sseRes = mockMvc.perform(get("/api/v1/community/events").param("token", userToken))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();

        // User thuong bi chan dang thong bao tong (403); Viewer Mod & Admin dang duoc va luon gan badge "mod"
        mockMvc.perform(post("/api/v1/community/announcements")
                        .header("X-Viewer-Token", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Hack","content":"Khong duoc phep"}
                                """))
                .andExpect(status().isForbidden());

        MvcResult annRes = mockMvc.perform(post("/api/v1/community/announcements")
                        .header("X-Viewer-Token", modViewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Lich chieu tuan","content":"Cap nhat phim moi https://99phim.vn","severity":"info","pinned":true}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.authorBadge").value("mod"))
                .andReturn();
        String annId = objectMapper.readTree(annRes.getResponse().getContentAsString()).path("data").path("id").asText();

        // Tao chu de dien dan -> user thuong khong duoc ghim/khoa, Mod ghim/khoa duoc
        MvcResult topicRes = mockMvc.perform(post("/api/v1/community/forum/topics")
                        .header("X-Viewer-Token", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Thao luan phim Tet","content":"Moi nguoi xem phim gi roi? https://example.com"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pinned").value(false))
                .andReturn();
        String topicId = objectMapper.readTree(topicRes.getResponse().getContentAsString()).path("data").path("id").asText();

        mockMvc.perform(patch("/api/v1/community/forum/topics/" + topicId)
                        .header("X-Viewer-Token", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pinned":true}
                                """))
                .andExpect(status().isForbidden());

        mockMvc.perform(patch("/api/v1/community/forum/topics/" + topicId)
                        .header("X-Viewer-Token", modViewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"pinned":true,"locked":false}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.pinned").value(true));

        // Luu bo loc tu khoa nhung van cho phep gui link thuan https://... trong chat cong dong
        mockMvc.perform(post("/api/v1/admin/v2/community/filters")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"autoModeration":true,"requireApproval":false,"blockLinks":true,"blockedKeywords":["scam"],"regexPatterns":[]}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/community/forum/chat")
                        .header("X-Viewer-Token", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"text":"Vao nhom scam di"}
                                """))
                .andExpect(status().isBadRequest());

        MvcResult chatRes = mockMvc.perform(post("/api/v1/community/forum/chat")
                        .header("X-Viewer-Token", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"topicId":"%s","text":"Xem trailer tai https://youtube.com/watch?v=abc"}
                                """.formatted(topicId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.text").value("Xem trailer tai https://youtube.com/watch?v=abc"))
                .andReturn();
        String chatId = objectMapper.readTree(chatRes.getResponse().getContentAsString()).path("data").path("id").asText();

        // Cooldown spam -> 429 CHAT_RATE_LIMITED
        mockMvc.perform(post("/api/v1/community/forum/chat")
                        .header("X-Viewer-Token", userToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"text":"Spam lien tiep"}
                                """))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("CHAT_RATE_LIMITED"));

        // Mod sua va xoa tin nhan, xoa thong bao, xoa chu de
        mockMvc.perform(patch("/api/v1/community/forum/chat/" + chatId)
                        .header("X-Viewer-Token", modViewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"text":"Noi dung da duoc Mod chinh sua"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.edited").value(true));

        mockMvc.perform(get("/api/v1/community/forum/overview"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.retentionDays").value(7))
                .andExpect(jsonPath("$.data.announcements.length()").value(1))
                .andExpect(jsonPath("$.data.topics.length()").value(1))
                .andExpect(jsonPath("$.data.topics[0].likesCount").value(0))
                .andExpect(jsonPath("$.data.topics[0].viewerHasLiked").value(false))
                .andExpect(jsonPath("$.data.topics[0].likedByUserIds").doesNotExist());

        mockMvc.perform(delete("/api/v1/community/forum/chat/" + chatId)
                        .header("X-Viewer-Token", modViewerToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/admin/v2/community/forum/chat")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"text":"Tin nhan tu quan tri"}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/admin/v2/community/forum/chat")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.removed").value(1));

        mockMvc.perform(delete("/api/v1/admin/v2/community/announcements/" + annId)
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/admin/v2/community/forum/topics/" + topicId)
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());

        // Cron cache-cleanup chay ma khong loi
        assertDoesNotThrow(() -> adminOpsService.runCronNow("cache-cleanup"));

        String sseLog = sseRes.getResponse().getContentAsString();
        assertTrue(sseLog.contains("event:snapshot"));
        assertTrue(sseLog.contains("event:announcement_created"));
        assertTrue(sseLog.contains("event:topic_created"));
        assertTrue(sseLog.contains("event:topic_updated"));
        assertTrue(sseLog.contains("event:chat_message"));
        assertTrue(sseLog.contains("event:chat_edited"));
        assertTrue(sseLog.contains("event:chat_deleted"));
        assertTrue(sseLog.contains("event:chat_cleared"));
        assertTrue(sseLog.contains("event:announcement_deleted"));
        assertTrue(sseLog.contains("event:topic_deleted"));
    }

    @Test
    void dienDanGioiHan1ChuDeLikeVaXepHangTopNgayTuanThang(@TempDir Path tempDir) throws Exception {
        // 1. Unit test: tuong thich nguoc JSON cu thieu likedByUserIds + loc period=day|week|month + diem likes*2+reply
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(tempDir);
        String twoHoursAgo = Instant.now().minus(2, ChronoUnit.HOURS).toString();
        String threeDaysAgo = Instant.now().minus(3, ChronoUnit.DAYS).toString();
        String twentyDaysAgo = Instant.now().minus(20, ChronoUnit.DAYS).toString();
        Files.writeString(tempDir.resolve("community-state.json"), """
                {
                  "filterConfig": {"autoModeration": true, "requireApproval": false, "blockLinks": true, "blockedKeywords": [], "regexPatterns": []},
                  "comments": [],
                  "reports": [],
                  "ratings": {},
                  "polls": [],
                  "topics": [
                    {"id":"t-day","title":"Top Ngay","content":"Noi dung","authorUserId":"u-day","authorName":"A","authorColor":"#fff","pinned":false,"locked":false,"replyCount":1,"createdAt":"%s","updatedAt":"%s"},
                    {"id":"t-week","title":"Top Tuan","content":"Noi dung","authorUserId":"u-week","authorName":"B","authorColor":"#fff","pinned":false,"locked":false,"replyCount":5,"createdAt":"%s","updatedAt":"%s"},
                    {"id":"t-month","title":"Top Thang","content":"Noi dung","authorUserId":"u-month","authorName":"C","authorColor":"#fff","pinned":false,"locked":false,"replyCount":20,"createdAt":"%s","updatedAt":"%s"}
                  ],
                  "chatMessages": [],
                  "announcements": []
                }
                """.formatted(twoHoursAgo, twoHoursAgo, threeDaysAgo, threeDaysAgo, twentyDaysAgo, twentyDaysAgo));

        AdminCommunityService unitCommunity = new AdminCommunityService(props, mapper);
        CommunityForumService unitForum = new CommunityForumService(unitCommunity, null, null);
        try {
            var dayList = unitForum.getOverview("u-viewer", "day").topics();
            assertEquals(1, dayList.size());
            assertEquals("t-day", dayList.get(0).id());
            assertEquals(0, dayList.get(0).likesCount());

            // Like t-day 3 lan -> diem 3*2 + 1 = 7 > t-week (0*2 + 5 = 5)
            unitForum.toggleTopicLike("t-day", "u-1");
            unitForum.toggleTopicLike("t-day", "u-2");
            unitForum.toggleTopicLike("t-day", "u-3");
            ForumOverview weekTop = unitForum.getOverview("u-1", "week");
            assertEquals(2, weekTop.topics().size());
            assertEquals("t-day", weekTop.topics().get(0).id());
            assertTrue(weekTop.topics().get(0).viewerHasLiked());
            assertEquals(3, weekTop.topics().get(0).likesCount());
            assertEquals("t-week", weekTop.topics().get(1).id());

            // Top month co ca 3 chu de, t-month replyCount=20 xep dau
            var monthList = unitForum.getOverview("u-1", "month").topics();
            assertEquals(3, monthList.size());
            assertEquals("t-month", monthList.get(0).id());

            // User thuong chi duoc tao toi da 1 chu de, xoa xong duoc tao lai
            assertThrows(IllegalArgumentException.class, () ->
                    unitForum.createTopic(new ForumTopicCreateInput("Moi", "Noi dung"), "u-day", null, "A", "#fff"));
            unitForum.deleteTopic("t-day", "u-day", false);
            assertDoesNotThrow(() ->
                    unitForum.createTopic(new ForumTopicCreateInput("Tao Lai", "Noi dung"), "u-day", null, "A", "#fff"));
        } finally {
            unitForum.shutdown();
        }

        // 2. HTTP MockMvc: 1 chu de / user, mod bypass, like toggle + SSE topic_liked, overview?period=day
        String user1Token = registerViewer("likeuser1@example.com", "ViewerPass123", "User One", "198.51.100.41");
        String user2Token = registerViewer("likeuser2@example.com", "ViewerPass123", "User Two", "198.51.100.42");
        String modToken = registerViewer("likemod@example.com", "ViewerPass123", "Like Mod", "198.51.100.43");

        String adminSession = ensureForumAdminSession();
        String modShortId = lookupShortId(adminSession, "likemod@example.com");
        mockMvc.perform(patch("/api/v1/admin/v2/users/" + modShortId)
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityRole\":\"mod\"}"))
                .andExpect(status().isOk());

        MvcResult sseRes = mockMvc.perform(get("/api/v1/community/events").param("token", user1Token))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();

        MvcResult t1Res = mockMvc.perform(post("/api/v1/community/forum/topics")
                        .header("X-Viewer-Token", user1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Chu de 1\",\"content\":\"Noi dung chu de 1\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.likesCount").value(0))
                .andExpect(jsonPath("$.data.viewerHasLiked").value(false))
                .andExpect(jsonPath("$.data.likedByUserIds").doesNotExist())
                .andReturn();
        String t1Id = objectMapper.readTree(t1Res.getResponse().getContentAsString()).path("data").path("id").asText();

        // User 1 khong the tao chu de thu 2 khi chu de 1 chua bi xoa
        mockMvc.perform(post("/api/v1/community/forum/topics")
                        .header("X-Viewer-Token", user1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Chu de 2\",\"content\":\"Khong duoc phep\"}"))
                .andExpect(status().isBadRequest());

        // Mod tao nhieu chu de binh thuong
        MvcResult modT1 = mockMvc.perform(post("/api/v1/community/forum/topics")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Mod Topic A\",\"content\":\"Noi dung A\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String modT1Id = objectMapper.readTree(modT1.getResponse().getContentAsString()).path("data").path("id").asText();
        MvcResult modT2 = mockMvc.perform(post("/api/v1/community/forum/topics")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Mod Topic B\",\"content\":\"Noi dung B\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String modT2Id = objectMapper.readTree(modT2.getResponse().getContentAsString()).path("data").path("id").asText();

        // User 2 va Mod tha tim cho t1Id -> likesCount = 2; ranking day dua t1Id len dau
        mockMvc.perform(post("/api/v1/community/forum/topics/" + t1Id + "/like")
                        .header("X-Viewer-Token", user2Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.likesCount").value(1))
                .andExpect(jsonPath("$.data.viewerHasLiked").value(true));
        mockMvc.perform(post("/api/v1/community/forum/topics/" + t1Id + "/like")
                        .header("X-Viewer-Token", modToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.likesCount").value(2))
                .andExpect(jsonPath("$.data.viewerHasLiked").value(true));

        mockMvc.perform(get("/api/v1/community/forum/overview")
                        .param("period", "day")
                        .header("X-Viewer-Token", user2Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.topics[0].id").value(t1Id))
                .andExpect(jsonPath("$.data.topics[0].likesCount").value(2))
                .andExpect(jsonPath("$.data.topics[0].viewerHasLiked").value(true));

        // Bo tim lan nua -> likesCount = 1, viewerHasLiked = false
        mockMvc.perform(post("/api/v1/community/forum/topics/" + t1Id + "/like")
                        .header("X-Viewer-Token", user2Token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.likesCount").value(1))
                .andExpect(jsonPath("$.data.viewerHasLiked").value(false));

        // User 1 xoa chu de cu -> tao lai duoc chu de moi
        mockMvc.perform(delete("/api/v1/community/forum/topics/" + t1Id)
                        .header("X-Viewer-Token", user1Token))
                .andExpect(status().isOk());
        MvcResult t1Recreate = mockMvc.perform(post("/api/v1/community/forum/topics")
                        .header("X-Viewer-Token", user1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"title\":\"Chu de moi sau khi xoa\",\"content\":\"Hop le\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String recreatedId = objectMapper.readTree(t1Recreate.getResponse().getContentAsString()).path("data").path("id").asText();

        // Don dep chu de da tao trong test
        mockMvc.perform(delete("/api/v1/community/forum/topics/" + recreatedId).header("X-Viewer-Token", user1Token))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/community/forum/topics/" + modT1Id).header("X-Viewer-Token", modToken))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/community/forum/topics/" + modT2Id).header("X-Viewer-Token", modToken))
                .andExpect(status().isOk());

        String sseLog = sseRes.getResponse().getContentAsString();
        assertTrue(sseLog.contains("event:topic_liked"));
    }

    // ------------------------------------------------------------------ 5. Part 2: hostBgUrl, Mod GIF + Cleanup, Stickers, Independent Danmaku

    @Test
    void watchRoomHostBgUrlKeThuaVaDonDepMediaKhiDongHoacHetHan(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);

        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth);
        usersRef.set(users);

        AdminCommunityService community = new AdminCommunityService(props, mapper, new SimpleProvider<>(() -> users));
        AdminRoomsService[] roomsHolder = new AdminRoomsService[1];
        WatchRoomService watchRoom = new WatchRoomService(
                new SimpleProvider<>(() -> roomsHolder[0]),
                new SimpleProvider<>(() -> community),
                new SimpleProvider<>(() -> users),
                new SimpleProvider<>(() -> props)
        );
        roomsHolder[0] = new AdminRoomsService(props, mapper, watchRoom);

        try {
            var vipHost = viewerAuth.register(
                    new RegisterInput("p2vipbg@example.com", "Secret123", "VIP Host", "amber"),
                    "198.51.100.51", "Chrome", "VN");
            var freeGuest = viewerAuth.register(
                    new RegisterInput("p2freeg@example.com", "Secret123", "Free Guest", "blue"),
                    "198.51.100.52", "Chrome", "VN");
            var modMember = viewerAuth.register(
                    new RegisterInput("p2modbg@example.com", "Secret123", "Mod Member", "purple"),
                    "198.51.100.53", "Chrome", "VN");

            String vipShortId = users.shortIdForUser(vipHost.user().id());
            String modShortId = users.shortIdForUser(modMember.user().id());
            users.grantVipByDays(vipShortId, 30, "VIP BG", "boss");
            users.updateUser(modShortId, new UserPatchInput(
                    null, null, null, null, null, null, null, null, null, null, null, "mod"
            ), "boss");

            // VIP upload hinh nen -> vipBgUrl khac rong
            byte[] png = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
            var vipProfile = viewerAuth.saveBackground(
                    vipHost.token(), new MockMultipartFile("file", "bg.png", "image/png", png));
            assertNotNull(vipProfile.vipBgUrl());
            assertFalse(vipProfile.vipBgUrl().isBlank());

            // 1. VIP tao phong -> hostBgUrl bang vipBgUrl
            CreateRoomInput input = new CreateRoomInput(
                    "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", null, "host_only", "VIP Host", "#c9a45c");
            JoinResult room = watchRoom.createRoom(input, "198.51.100.51", "Chrome", vipHost.user().id(), vipShortId);
            String roomId = room.room().roomId();
            assertEquals(vipProfile.vipBgUrl(), room.room().hostBgUrl());

            // Free guest tham gia -> thay cung hostBgUrl
            JoinResult guestJoined = watchRoom.joinRoom(roomId, new JoinRoomInput(null, "Free Guest", "#38bdf8"),
                    "198.51.100.52", "Chrome", freeGuest.user().id(), null);
            assertEquals(vipProfile.vipBgUrl(), guestJoined.room().hostBgUrl());

            // Mod tham gia va tai GIF len phong
            JoinResult modJoined = watchRoom.joinRoom(roomId, new JoinRoomInput(null, "Mod", "#a855f7"),
                    "198.51.100.53", "Chrome", modMember.user().id(), modShortId);

            // VIP host roi phong -> quyen chu phong chuyen sang Free Guest, nhung hostBgUrl van giu nguyen
            watchRoom.leaveRoom(roomId, room.token());
            JoinResult afterLeave = watchRoom.joinRoom(roomId, new JoinRoomInput(null, "Observer", "#fff"),
                    "198.51.100.54", "Chrome", "uid-obs", null);
            assertEquals(guestJoined.memberId(), afterLeave.room().hostMemberId());
            assertEquals(vipProfile.vipBgUrl(), afterLeave.room().hostBgUrl());

            // Free user tao phong -> hostBgUrl la null
            JoinResult freeRoom = watchRoom.createRoom(input, "198.51.100.52", "Chrome", freeGuest.user().id(), null);
            assertNull(freeRoom.room().hostBgUrl());

            // 2. Mod tai GIF89a len phong -> tao thu muc watch-room-media/<roomId>
            byte[] gif89a = "GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;".getBytes(StandardCharsets.ISO_8859_1);
            String gifUrl = watchRoom.saveRoomGif(roomId, modMember.user().id(), modJoined.token(), "198.51.100.53",
                    new MockMultipartFile("file", "dance.gif", "image/gif", gif89a));
            assertTrue(gifUrl.startsWith("/api/v1/rooms/" + roomId + "/media/"));
            Path roomMediaDir = dir.resolve("watch-room-media").resolve(roomId);
            assertTrue(Files.isDirectory(roomMediaDir));

            // 3. Evict phong het han -> xoa sach thu muc media tren dia
            watchRoom.evictExpiredRooms(System.currentTimeMillis() + WatchRoomService.ROOM_IDLE_TTL_MS + 1000L);
            assertFalse(Files.exists(roomMediaDir));

            // 4. Orphan cleanup khi khoi dong lai
            Path orphanDir = dir.resolve("watch-room-media").resolve("ORPHAN1");
            Files.createDirectories(orphanDir);
            Files.write(orphanDir.resolve("stale.gif"), gif89a);
            watchRoom.cleanupOrphanMediaDirs();
            assertFalse(Files.exists(orphanDir));
        } finally {
            watchRoom.shutdown();
        }
    }

    @Test
    void communityChat7DayPruneXoaTepGifTrenDia(@TempDir Path tempDir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(tempDir);
        byte[] gif89a = "GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;".getBytes(StandardCharsets.ISO_8859_1);
        Path mediaDir = tempDir.resolve("community-media");
        Files.createDirectories(mediaDir);
        Path expiredGif = mediaDir.resolve("expired7d.gif");
        Files.write(expiredGif, gif89a);

        String freshIso = Instant.now().minus(1, ChronoUnit.DAYS).toString();
        Files.writeString(tempDir.resolve("community-state.json"), """
                {
                  "filterConfig": {"autoModeration": true, "requireApproval": false, "blockLinks": true, "blockedKeywords": [], "regexPatterns": []},
                  "comments": [],
                  "reports": [],
                  "ratings": {},
                  "polls": [],
                  "topics": [],
                  "chatMessages": [
                    {"id": "gif-msg-1", "topicId": null, "authorUserId": "u1", "authorName": "Mod", "authorColor": "#fff", "text": "", "gifUrl": "/api/v1/community/media/expired7d.gif", "edited": false, "shadowbanned": false, "createdAt": "%s", "updatedAt": "%s"}
                  ],
                  "announcements": []
                }
                """.formatted(freshIso, freshIso));

        AdminCommunityService unitCommunity = new AdminCommunityService(props, mapper);
        CommunityForumService unitForum = new CommunityForumService(unitCommunity, null, null);
        try {
            assertTrue(Files.exists(expiredGif));
            assertEquals(1, unitForum.pruneExpiredMessages(Instant.now().plus(7, ChronoUnit.DAYS)));
            assertFalse(Files.exists(expiredGif));
        } finally {
            unitForum.shutdown();
        }
    }

    @Test
    void part2GifModOnlyStickersVipModVaDanmakuDocLapMockMvc() throws Exception {
        String adminSession = ensureForumAdminSession();

        String freeToken = registerViewer("p2free@example.com", "ViewerPass123", "Free User", "198.51.100.61");
        String vipToken = registerViewer("p2vip@example.com", "ViewerPass123", "VIP User", "198.51.100.62");
        String modToken = registerViewer("p2mod@example.com", "ViewerPass123", "Mod User", "198.51.100.63");

        String vipShortId = lookupShortId(adminSession, "p2vip@example.com");
        String modShortId = lookupShortId(adminSession, "p2mod@example.com");

        // Cap VIP cho p2vip va Mod cho p2mod
        mockMvc.perform(patch("/api/v1/admin/v2/users/" + vipShortId)
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"tier\":\"vip\",\"vipDays\":30}"))
                .andExpect(status().isOk());
        mockMvc.perform(patch("/api/v1/admin/v2/users/" + modShortId)
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"communityRole\":\"mod\"}"))
                .andExpect(status().isOk());

        byte[] gif89a = "GIF89a\u0001\u0000\u0001\u0000\u0000\u0000\u0000;".getBytes(StandardCharsets.ISO_8859_1);
        byte[] fakePng = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3, 4};

        // 1. Tao 2 phong WatchRoom A (VIP tao de maxMembers = 10) va B
        MvcResult roomARes = mockMvc.perform(post("/api/v1/rooms")
                        .header("X-Viewer-Token", vipToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"movieSlug\":\"phim-a\",\"provider\":\"kkphim\",\"movieName\":\"Phim A\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String roomA = objectMapper.readTree(roomARes.getResponse().getContentAsString()).path("data").path("room").path("roomId").asText();
        String vipRoomAToken = objectMapper.readTree(roomARes.getResponse().getContentAsString()).path("data").path("token").asText();

        MvcResult roomBRes = mockMvc.perform(post("/api/v1/rooms")
                        .header("X-Viewer-Token", vipToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"movieSlug\":\"phim-b\",\"provider\":\"kkphim\",\"movieName\":\"Phim B\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String roomB = objectMapper.readTree(roomBRes.getResponse().getContentAsString()).path("data").path("room").path("roomId").asText();

        // Free va Mod tham gia Room A
        MvcResult freeJoinA = mockMvc.perform(post("/api/v1/rooms/" + roomA + "/join")
                        .header("X-Viewer-Token", freeToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Free\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String freeRoomAToken = objectMapper.readTree(freeJoinA.getResponse().getContentAsString()).path("data").path("token").asText();

        MvcResult modJoinA = mockMvc.perform(post("/api/v1/rooms/" + roomA + "/join")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Mod\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String modRoomAToken = objectMapper.readTree(modJoinA.getResponse().getContentAsString()).path("data").path("token").asText();

        // 2. Upload anh WatchRoom: Free -> 403, VIP -> 403, tep khong phai anh -> 400, Mod voi GIF89a -> 200
        mockMvc.perform(multipart("/api/v1/rooms/" + roomA + "/chat/gif")
                        .file(new MockMultipartFile("file", "a.gif", "image/gif", gif89a))
                        .header("X-Viewer-Token", freeToken)
                        .header("X-Room-Token", freeRoomAToken))
                .andExpect(status().isForbidden());

        mockMvc.perform(multipart("/api/v1/rooms/" + roomA + "/chat/gif")
                        .file(new MockMultipartFile("file", "a.gif", "image/gif", gif89a))
                        .header("X-Viewer-Token", vipToken)
                        .header("X-Room-Token", vipRoomAToken))
                .andExpect(status().isForbidden());

        byte[] invalidImage = "not-an-image".getBytes(java.nio.charset.StandardCharsets.UTF_8);
        mockMvc.perform(multipart("/api/v1/rooms/" + roomA + "/chat/gif")
                        .file(new MockMultipartFile("file", "fake.gif", "image/gif", invalidImage))
                        .header("X-Viewer-Token", modToken)
                        .header("X-Room-Token", modRoomAToken))
                .andExpect(status().isBadRequest());

        MvcResult roomGifRes = mockMvc.perform(multipart("/api/v1/rooms/" + roomA + "/chat/gif")
                        .file(new MockMultipartFile("file", "ok.gif", "image/gif", gif89a))
                        .header("X-Viewer-Token", modToken)
                        .header("X-Room-Token", modRoomAToken))
                .andExpect(status().isOk())
                .andReturn();
        String roomGifUrl = objectMapper.readTree(roomGifRes.getResponse().getContentAsString()).path("data").path("url").asText();
        assertTrue(roomGifUrl.startsWith("/api/v1/rooms/" + roomA + "/media/"));
        String roomGifFileName = roomGifUrl.substring(("/api/v1/rooms/" + roomA + "/media/").length());

        // Serve room GIF
        mockMvc.perform(get(roomGifUrl))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_GIF));

        // Mod gui chat chi co GIF -> 200; Free/VIP gan gifUrl -> 403
        mockMvc.perform(post("/api/v1/rooms/" + roomA + "/chat")
                        .header("X-Room-Token", modRoomAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gifUrl\":\"" + roomGifUrl + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.gifUrl").value(roomGifUrl));

        mockMvc.perform(post("/api/v1/rooms/" + roomA + "/chat")
                        .header("X-Room-Token", vipRoomAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gifUrl\":\"" + roomGifUrl + "\"}"))
                .andExpect(status().isForbidden());

        // 3. Stickers: Free -> 403, VIP -> 200, Mod -> 200 (WatchRoom, Community Chat, Movie Comments)
        mockMvc.perform(post("/api/v1/rooms/" + roomA + "/chat")
                        .header("X-Room-Token", freeRoomAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stickerId\":\"pepe_clap\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/rooms/" + roomA + "/chat")
                        .header("X-Room-Token", vipRoomAToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stickerId\":\"pepe_clap\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stickerId").value("pepe_clap"));

        mockMvc.perform(post("/api/v1/community/forum/chat")
                        .header("X-Viewer-Token", freeToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stickerId\":\"cat_nod\"}"))
                .andExpect(status().isForbidden());
        MvcResult vipChatRes = mockMvc.perform(post("/api/v1/community/forum/chat")
                        .header("X-Viewer-Token", vipToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"stickerId\":\"cat_nod\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stickerId").value("cat_nod"))
                .andReturn();
        String vipChatId = objectMapper.readTree(vipChatRes.getResponse().getContentAsString()).path("data").path("id").asText();
        mockMvc.perform(delete("/api/v1/community/forum/chat/" + vipChatId)
                        .header("X-Viewer-Token", vipToken))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", freeToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"phim-1\",\"stickerId\":\"doge_wow\"}"))
                .andExpect(status().isForbidden());
        MvcResult vipCmtRes = mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", vipToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"phim-1\",\"stickerId\":\"doge_wow\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stickerId").value("doge_wow"))
                .andReturn();
        String vipCmtId = objectMapper.readTree(vipCmtRes.getResponse().getContentAsString()).path("data").path("id").asText();
        mockMvc.perform(delete("/api/v1/community/comments/" + vipCmtId)
                        .header("X-Viewer-Token", vipToken))
                .andExpect(status().isOk());

        // 4. Community GIF upload (Free/VIP -> 403, Mod -> 200) & xoa file tren dia khi xoa tin nhan/binh luan
        mockMvc.perform(multipart("/api/v1/community/chat/gif")
                        .file(new MockMultipartFile("file", "c.gif", "image/gif", gif89a))
                        .header("X-Viewer-Token", vipToken))
                .andExpect(status().isForbidden());

        MvcResult commGifRes = mockMvc.perform(multipart("/api/v1/community/chat/gif")
                        .file(new MockMultipartFile("file", "c.gif", "image/gif", gif89a))
                        .header("X-Viewer-Token", modToken))
                .andExpect(status().isOk())
                .andReturn();
        String commGifUrl = objectMapper.readTree(commGifRes.getResponse().getContentAsString()).path("data").path("url").asText();
        String commGifName = commGifUrl.substring("/api/v1/community/media/".length());
        Path commGifPath = webTempDir.resolve("community-media").resolve(commGifName);
        assertTrue(Files.exists(commGifPath));

        mockMvc.perform(get(commGifUrl))
                .andExpect(status().isOk())
                .andExpect(content().contentType(MediaType.IMAGE_GIF));

        // Gan cung 1 GIF vao ca chat cong dong va binh luan phim
        MvcResult commChatMsgRes = mockMvc.perform(post("/api/v1/community/forum/chat")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"gifUrl\":\"" + commGifUrl + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String commChatMsgId = objectMapper.readTree(commChatMsgRes.getResponse().getContentAsString()).path("data").path("id").asText();

        MvcResult commCmtRes = mockMvc.perform(post("/api/v1/community/comments")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"phim-1\",\"gifUrl\":\"" + commGifUrl + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        String commCmtId = objectMapper.readTree(commCmtRes.getResponse().getContentAsString()).path("data").path("id").asText();

        // Xoa chat message -> tep van con vi comment van dang tham chieu
        mockMvc.perform(delete("/api/v1/community/forum/chat/" + commChatMsgId)
                        .header("X-Viewer-Token", modToken))
                .andExpect(status().isOk());
        assertTrue(Files.exists(commGifPath));

        // Xoa comment -> khong con tham chieu -> tep GIF bi xoa khoi dia
        mockMvc.perform(delete("/api/v1/community/comments/" + commCmtId)
                        .header("X-Viewer-Token", modToken))
                .andExpect(status().isOk());
        assertFalse(Files.exists(commGifPath));

        // 5. Danmaku doc lap 2 pham vi (WatchRoom vs Public Watch) + Admin toggle
        MvcResult sseRoomA = mockMvc.perform(get("/api/v1/rooms/" + roomA + "/events").param("token", modRoomAToken))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();
        String roomBToken = objectMapper.readTree(roomBRes.getResponse().getContentAsString()).path("data").path("token").asText();
        MvcResult sseRoomB = mockMvc.perform(get("/api/v1/rooms/" + roomB + "/events").param("token", roomBToken))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();
        MvcResult sseMovie1 = mockMvc.perform(get("/api/v1/community/danmaku/events")
                        .param("provider", "kkphim").param("slug", "phim-1"))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();
        MvcResult sseMovie2 = mockMvc.perform(get("/api/v1/community/danmaku/events")
                        .param("provider", "kkphim").param("slug", "phim-2"))
                .andExpect(request().asyncStarted())
                .andExpect(status().isOk())
                .andReturn();

        // Free & VIP bi chan 403 khi gui Danmaku
        mockMvc.perform(post("/api/v1/rooms/" + roomA + "/danmaku")
                        .header("X-Viewer-Token", freeToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Free hack\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/rooms/" + roomA + "/danmaku")
                        .header("X-Viewer-Token", vipToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"VIP hack\"}"))
                .andExpect(status().isForbidden());
        mockMvc.perform(post("/api/v1/community/danmaku")
                        .header("X-Viewer-Token", vipToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"phim-1\",\"text\":\"VIP hack\"}"))
                .andExpect(status().isForbidden());

        // Mod gui Danmaku vao Room A -> chi Room A nhan
        mockMvc.perform(post("/api/v1/rooms/" + roomA + "/danmaku")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Danmaku Phong A\",\"color\":\"#ff00aa\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roomId").value(roomA));

        // Admin gui Danmaku vao Room B -> chi Room B nhan
        mockMvc.perform(post("/api/v1/admin/v2/community/rooms/" + roomB + "/danmaku")
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"text\":\"Danmaku Phong B\",\"color\":\"gold\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roomId").value(roomB));

        // Mod gui Danmaku cho phim-1 -> chi sseMovie1 nhan
        mockMvc.perform(post("/api/v1/community/danmaku")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\",\"slug\":\"phim-1\",\"scope\":\"movie\",\"text\":\"Danmaku Phim 1\",\"color\":\"#22c55e\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope").value("movie"));

        // Mod gui Danmaku all_public -> ca movie 1 va movie 2 nhan, KHONG vao Room A/B
        mockMvc.perform(post("/api/v1/community/danmaku")
                        .header("X-Viewer-Token", modToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"scope\":\"all_public\",\"text\":\"Thong bao toan rap\",\"color\":\"cyan\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.scope").value("all_public"));

        try {
            // Admin tat danmakuEnabled -> Mod gui Danmaku bi chan 403
            mockMvc.perform(post("/api/v1/admin/v2/community/config")
                            .header("X-Admin-Session", adminSession)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"danmakuEnabled\":false}"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.danmakuEnabled").value(false));

            mockMvc.perform(get("/api/v1/community/config"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.danmakuEnabled").value(false));

            mockMvc.perform(post("/api/v1/rooms/" + roomA + "/danmaku")
                            .header("X-Viewer-Token", modToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"text\":\"Bi chan\"}"))
                    .andExpect(status().isForbidden());
            mockMvc.perform(post("/api/v1/community/danmaku")
                            .header("X-Viewer-Token", modToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"provider\":\"kkphim\",\"slug\":\"phim-1\",\"text\":\"Bi chan\"}"))
                    .andExpect(status().isForbidden());
        } finally {
            // Bat lai danmakuEnabled = true
            mockMvc.perform(post("/api/v1/admin/v2/community/config")
                            .header("X-Admin-Session", adminSession)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("{\"danmakuEnabled\":true}"))
                    .andExpect(status().isOk());
        }

        // Dong Room A qua Admin -> thu muc watch-room-media/<roomA> bi xoa khoi dia va GET media tra 404
        Path roomAGifPath = webTempDir.resolve("watch-room-media").resolve(roomA).resolve(roomGifFileName);
        assertTrue(Files.exists(roomAGifPath));
        mockMvc.perform(delete("/api/v1/admin/v2/rooms/" + roomA)
                        .header("X-Admin-Session", adminSession))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/admin/v2/rooms/" + roomB)
                        .header("X-Admin-Session", adminSession))
                .andExpect(status().isOk());
        assertFalse(Files.exists(webTempDir.resolve("watch-room-media").resolve(roomA)));
        mockMvc.perform(get(roomGifUrl)).andExpect(status().isNotFound());

        // Kiem tra co lap SSE giua 4 kenh
        String logRoomA = sseRoomA.getResponse().getContentAsString();
        String logRoomB = sseRoomB.getResponse().getContentAsString();
        String logMovie1 = sseMovie1.getResponse().getContentAsString();
        String logMovie2 = sseMovie2.getResponse().getContentAsString();

        assertTrue(logRoomA.contains("Danmaku Phong A"));
        assertFalse(logRoomA.contains("Danmaku Phong B"));
        assertFalse(logRoomA.contains("Danmaku Phim 1"));
        assertFalse(logRoomA.contains("Thong bao toan rap"));

        assertTrue(logRoomB.contains("Danmaku Phong B"));
        assertFalse(logRoomB.contains("Danmaku Phong A"));
        assertFalse(logRoomB.contains("Thong bao toan rap"));

        assertTrue(logMovie1.contains("Danmaku Phim 1"));
        assertTrue(logMovie1.contains("Thong bao toan rap"));
        assertTrue(logMovie1.contains("event:danmaku_config"));
        assertFalse(logMovie1.contains("Danmaku Phong A"));

        assertTrue(logMovie2.contains("Thong bao toan rap"));
        assertFalse(logMovie2.contains("Danmaku Phim 1"));
        assertFalse(logMovie2.contains("Danmaku Phong A"));
    }

    @Test
    void watchPartyVoiceQuyenVipModTachMuteChatVaMicVaAdminKhoaMicCoThoiHan(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);

        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        AtomicReference<WatchRoomService> watchRoomRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth, null, null,
                new SimpleProvider<>(watchRoomRef::get));
        usersRef.set(users);

        AdminCommunityService community = new AdminCommunityService(props, mapper, new SimpleProvider<>(() -> users));
        AdminRoomsService[] roomsHolder = new AdminRoomsService[1];
        WatchRoomService watchRoom = new WatchRoomService(
                new SimpleProvider<>(() -> roomsHolder[0]),
                new SimpleProvider<>(() -> community),
                new SimpleProvider<>(() -> users)
        );
        watchRoomRef.set(watchRoom);
        roomsHolder[0] = new AdminRoomsService(props, mapper, watchRoom);

        try {
            var freeUser = viewerAuth.register(
                    new RegisterInput("voicefree@example.com", "Secret123", "Free User", "blue"),
                    "198.51.100.11", "Chrome", "VN");
            var vipHost = viewerAuth.register(
                    new RegisterInput("voicevip@example.com", "Secret123", "VIP Host", "amber"),
                    "198.51.100.12", "Chrome", "VN");
            var guestUser = viewerAuth.register(
                    new RegisterInput("voiceguest@example.com", "Secret123", "Guest User", "green"),
                    "198.51.100.13", "Chrome", "VN");

            String vipShortId = users.shortIdForUser(vipHost.user().id());
            String guestShortId = users.shortIdForUser(guestUser.user().id());
            users.grantVipByDays(vipShortId, 30, "Test VIP", "boss");

            CreateRoomInput roomInput = new CreateRoomInput(
                    "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", null, "host_only", "Host", "#c9a45c");

            // Phong Free khong ho tro voice
            JoinResult freeRoom = watchRoom.createRoom(roomInput, "198.51.100.11", "Chrome", freeUser.user().id(), null);
            assertFalse(freeRoom.room().voiceCapable());
            assertFalse(freeRoom.room().voiceEnabled());
            assertThrows(RoomForbiddenException.class, () ->
                    watchRoom.updateVoiceState(freeRoom.room().roomId(), freeRoom.token(), new VoiceStateInput(true)));

            // Phong VIP mac dinh toi da 5 thanh vien & bat san voiceCapable
            JoinResult vipRoom = watchRoom.createRoom(roomInput, "198.51.100.12", "Chrome", vipHost.user().id(), vipShortId);
            assertEquals(5, vipRoom.room().maxMembers());
            assertTrue(vipRoom.room().voiceCapable());
            assertTrue(vipRoom.room().voiceEnabled());

            JoinResult guestJoin = watchRoom.joinRoom(vipRoom.room().roomId(), new JoinRoomInput(null, "Guest", "#10b981"),
                    "198.51.100.13", "Chrome", guestUser.user().id(), guestShortId);

            // Tach biet mute chat va mute mic
            watchRoom.voiceMuteMemberByHost(vipRoom.room().roomId(), vipHost.user().id(), vipRoom.token(),
                    new ModerateMemberInput(guestJoin.memberId(), true, null));
            // Bi cam mic van chat duoc binh thuong, nhung khong bat duoc mic
            ChatMessage chatOk = watchRoom.sendChat(vipRoom.room().roomId(), guestJoin.token(), new ChatInput("Van chat duoc"));
            assertEquals("Van chat duoc", chatOk.text());
            assertThrows(RoomForbiddenException.class, () ->
                    watchRoom.updateVoiceState(vipRoom.room().roomId(), guestJoin.token(), new VoiceStateInput(true)));

            // Mo lai mic & bat mic thanh cong
            watchRoom.voiceMuteMemberByHost(vipRoom.room().roomId(), vipHost.user().id(), vipRoom.token(),
                    new ModerateMemberInput(guestJoin.memberId(), false, null));
            var micOn = watchRoom.updateVoiceState(vipRoom.room().roomId(), guestJoin.token(), new VoiceStateInput(true));
            assertTrue(micOn.voiceActive());

            // Cam chat khong khoa mic
            watchRoom.muteMemberByHost(vipRoom.room().roomId(), vipHost.user().id(), vipRoom.token(),
                    new ModerateMemberInput(guestJoin.memberId(), true, null));
            assertThrows(RoomForbiddenException.class, () ->
                    watchRoom.sendChat(vipRoom.room().roomId(), guestJoin.token(), new ChatInput("Bi cam chat")));
            assertTrue(watchRoom.updateVoiceState(vipRoom.room().roomId(), guestJoin.token(), new VoiceStateInput(true)).voiceActive());

            // Admin khoa mic co thoi han -> tat mic ngay va chan bat lai cho den khi go khoa
            users.updateUserVoiceBan(guestShortId, new VoiceBanInput(15, null, false, "Noi on"), "boss");
            assertTrue(users.isUserIdVoiceBanned(guestUser.user().id()));
            assertThrows(RoomForbiddenException.class, () ->
                    watchRoom.updateVoiceState(vipRoom.room().roomId(), guestJoin.token(), new VoiceStateInput(true)));

            users.updateUserVoiceBan(guestShortId, new VoiceBanInput(0, null, true, ""), "boss");
            assertFalse(users.isUserIdVoiceBanned(guestUser.user().id()));
            assertTrue(watchRoom.updateVoiceState(vipRoom.room().roomId(), guestJoin.token(), new VoiceStateInput(true)).voiceActive());

            // Tin hieu WebRTC khi nguoi nhan chua ket noi SSE: giu lai offer du trickle nhieu ICE (>32)
            assertFalse(watchRoom.relayVoiceSignal(vipRoom.room().roomId(), vipRoom.token(),
                    new WatchRoomService.VoiceSignalInput(guestJoin.memberId(), "offer", java.util.Map.of("type", "offer", "sdp", "v=0"))));
            for (int i = 0; i < 40; i++) {
                watchRoom.relayVoiceSignal(vipRoom.room().roomId(), vipRoom.token(),
                        new WatchRoomService.VoiceSignalInput(guestJoin.memberId(), "ice", java.util.Map.of("candidate", "c-" + i)));
            }
            // Kiem tra hang doi pending giu dung 32 phan tu va van bao toan "offer"
            @SuppressWarnings("unchecked")
            var roomObj = ((java.util.concurrent.ConcurrentHashMap<String, ?>) org.springframework.test.util.ReflectionTestUtils.getField(watchRoom, "rooms")).get(vipRoom.room().roomId());
            @SuppressWarnings("unchecked")
            var membersMap = (java.util.Map<String, ?>) org.springframework.test.util.ReflectionTestUtils.getField(roomObj, "members");
            var guestMemberObj = membersMap.get(guestJoin.memberId());
            @SuppressWarnings("unchecked")
            var pendingQueue = (java.util.Deque<?>) org.springframework.test.util.ReflectionTestUtils.getField(guestMemberObj, "pendingVoiceSignals");
            assertEquals(32, pendingQueue.size());
            assertTrue(pendingQueue.stream().anyMatch(sig -> "offer".equals(
                    ((java.util.Map<?, ?>) org.springframework.test.util.ReflectionTestUtils.getField(sig, "payload")).get("type"))));

            // Khi guest ket noi SSE lai -> pending signals duoc flush ra emitter
            var guestEmitter = watchRoom.subscribe(vipRoom.room().roomId(), guestJoin.token());
            assertNotNull(guestEmitter);
            assertTrue(pendingQueue.isEmpty());

            // Neu emitter nem IOException khi relayVoiceSignal -> tu xep lai vao pendingVoiceSignals
            SseEmitter brokenEmitter = new SseEmitter(0L) {
                @Override
                public void send(SseEventBuilder builder) throws java.io.IOException {
                    throw new java.io.IOException("Broken pipe");
                }
            };
            @SuppressWarnings("unchecked")
            var guestEmitters = (java.util.List<SseEmitter>) org.springframework.test.util.ReflectionTestUtils.getField(guestMemberObj, "emitters");
            guestEmitters.clear();
            guestEmitters.add(brokenEmitter);
            assertFalse(watchRoom.relayVoiceSignal(vipRoom.room().roomId(), vipRoom.token(),
                    new WatchRoomService.VoiceSignalInput(guestJoin.memberId(), "offer", java.util.Map.of("type", "offer", "sdp", "v=retry"))));
            assertFalse(pendingQueue.isEmpty());

            // Chu phong tat voice toan phong -> xoa trang thai mic va chan bat mic
            var afterDisable = watchRoom.updateSettings(vipRoom.room().roomId(), vipRoom.token(),
                    new SettingsInput(null, null, null, null, false));
            assertFalse(afterDisable.voiceEnabled());
            assertFalse(afterDisable.members().stream()
                    .filter(m -> m.memberId().equals(guestJoin.memberId()))
                    .findFirst().orElseThrow().voiceActive());
            assertThrows(RoomForbiddenException.class, () ->
                    watchRoom.updateVoiceState(vipRoom.room().roomId(), guestJoin.token(), new VoiceStateInput(true)));
        } finally {
            watchRoom.shutdown();
        }
    }

    private String ensureForumAdminSession() throws Exception {
        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"bossforum","password":"RootPassword123","displayName":"Boss Forum"}
                                """))
                .andReturn();
        if (setupRes.getResponse().getStatus() == 200) {
            return objectMapper.readTree(setupRes.getResponse().getContentAsString())
                    .path("data").path("sessionToken").asText();
        }
        return loginExistingAdmin("bossforum", "RootPassword123");
    }

    private String loginExistingAdmin(String username, String password) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"%s\",\"password\":\"%s\"}".formatted(username, password)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString()).path("data").path("sessionToken").asText();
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
