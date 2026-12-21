package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultRoomMessageRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.CreateRoomInput;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.social.SocialService;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.data.redis.core.script.RedisScript;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyList;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Phase 5: Mang xa hoi toan site (/api/v1/social/**), quy tac chan hai chieu,
 * phong xem chung 18+ (/api/v1/adult/rooms/**), audio-only WebRTC, TTL chat 24h,
 * Redis Lua EVAL va bai test dong thoi 8 luong vao phong 5 cho.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdultPhase5SocialRoomConcurrencyTest {

    @TempDir
    static Path tempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> tempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        registry.add("rapphim.adult.gate-secret", () -> "test-phase5-adult-gate-secret-32!!");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AdultWarehouseStore store;

    @Autowired
    private AdultSettingsService settingsService;

    @Autowired
    private ViewerAuthService viewerAuthService;

    @Autowired
    private SocialService socialService;

    @Test
    void socialWorksOnMainSiteBlockEnforcedAcrossProfileDmFriendAndRoomAnd8ThreadConcurrencyCap5() throws Exception {
        // 1. Bat dau voi adult.enabled=false: /api/v1/social/** van hoat dong cho nguoi dung /phimhay
        settingsService.updateSettings(new AdultSettingsPatch(
                false, false, false, false, false, false, false,
                false, false, false, null, null, null,
                null, null, null, null, null, 5,
                null, null, null, null, null, null, null, null, null, null, null
        ));

        // Thieu X-Viewer-Token -> 401
        mockMvc.perform(get("/api/v1/social/me/profile"))
                .andExpect(status().isUnauthorized());

        var mainUserA = viewerAuthService.register(new RegisterInput(
                "main_a@example.com", "Secret123", "Secret123", "Main A", "brand", null));
        var mainUserB = viewerAuthService.register(new RegisterInput(
                "main_b@example.com", "Secret123", "Secret123", "Main B", "blue", null));

        mockMvc.perform(patch("/api/v1/social/me/profile")
                        .header("X-Viewer-Token", mainUserA.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"handle\":\"alice_phim\",\"bio\":\"Thich xem phim\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.handle").value("alice_phim"));

        mockMvc.perform(patch("/api/v1/social/me/profile")
                        .header("X-Viewer-Token", mainUserB.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"handle\":\"bob_phim\",\"bio\":\"Hello\"}"))
                .andExpect(status().isOk());

        // DM khi dmEnabled=false -> 403 DM_DISABLED (mac dinh moi la true nen tat chu dong de test guard)
        settingsService.updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null,
                false, null, null, null, null, null,
                null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null
        ));
        mockMvc.perform(post("/api/v1/social/dm/" + mainUserB.user().id())
                        .header("X-Viewer-Token", mainUserA.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Chao Bob\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("DM_DISABLED"));

        // Bat phan he 18+ va cac co can thiet
        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, true, true, true,
                true, true, true, null, null, null,
                null, null, null, null, null, 5,
                null, null, null, null, null, null, null, null, null, null, null
        ));

        // Ket ban A <-> B
        MvcResult reqRes = mockMvc.perform(post("/api/v1/social/friends/requests")
                        .header("X-Viewer-Token", mainUserA.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"handle\":\"bob_phim\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long friendReqId = objectMapper.readTree(reqRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(post("/api/v1/social/friends/requests/" + friendReqId + "/accept")
                        .header("X-Viewer-Token", mainUserB.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("accepted"));

        mockMvc.perform(get("/api/v1/social/friends")
                        .header("X-Viewer-Token", mainUserA.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)));

        // DM thanh cong va tao thong bao real-time cho B
        mockMvc.perform(post("/api/v1/social/dm/" + mainUserB.user().id())
                        .header("X-Viewer-Token", mainUserA.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Chao Bob nhe!\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/social/notifications")
                        .header("X-Viewer-Token", mainUserB.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadCount").value(2));

        // Tao nguoi dung 18+ cho phong xem chung
        AdultUser host = registerAdult("room_host@example.com", "Room Host");
        AdultUser blockedUser = registerAdult("room_blocked@example.com", "Blocked User");
        mockMvc.perform(patch("/api/v1/social/me/profile")
                        .header("X-Viewer-Token", blockedUser.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"handle\":\"blocked_u\"}"))
                .andExpect(status().isOk());

        // Host va blockedUser ket ban truoc, sau do Host chan blockedUser
        MvcResult r2 = mockMvc.perform(post("/api/v1/social/friends/requests")
                        .header("X-Viewer-Token", host.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":\"" + blockedUser.userId() + "\"}"))
                .andExpect(status().isOk())
                .andReturn();
        long fr2Id = objectMapper.readTree(r2.getResponse().getContentAsString()).path("data").path("id").asLong();
        mockMvc.perform(post("/api/v1/social/friends/requests/" + fr2Id + "/accept")
                        .header("X-Viewer-Token", blockedUser.token()))
                .andExpect(status().isOk());

        long videoId = seedPublishedVideo("room-movie-1");
        MvcResult roomRes = mockMvc.perform(post("/api/v1/adult/rooms")
                        .header("X-Viewer-Token", host.token())
                        .header("X-Adult-Gate", host.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"videoId\":" + videoId + ",\"title\":\"Phòng 18+ Audio\",\"privacy\":\"PUBLIC\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.maxMembers").value(5))
                .andExpect(jsonPath("$.data.videoAllowed").value(false))
                .andExpect(jsonPath("$.data.audioOnly").value(true))
                .andReturn();
        String roomCode = objectMapper.readTree(roomRes.getResponse().getContentAsString())
                .path("data").path("roomCode").asText();

        // (f) Host chan blockedUser -> tu dong go ban be, chan xem ho so, DM, ket ban, va vao phong!
        mockMvc.perform(post("/api/v1/social/blocks/" + blockedUser.userId())
                        .header("X-Viewer-Token", host.token()))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/social/friends")
                        .header("X-Viewer-Token", host.token()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(0)));

        mockMvc.perform(get("/api/v1/social/users/blocked_u")
                        .header("X-Viewer-Token", host.token()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("USER_BLOCKED"));

        mockMvc.perform(post("/api/v1/social/dm/" + host.userId())
                        .header("X-Viewer-Token", blockedUser.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Khong gui duoc\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("USER_BLOCKED"));

        mockMvc.perform(post("/api/v1/social/friends/requests")
                        .header("X-Viewer-Token", blockedUser.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"targetUserId\":\"" + host.userId() + "\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("USER_BLOCKED"));

        mockMvc.perform(post("/api/v1/adult/rooms/" + roomCode + "/join")
                        .header("X-Viewer-Token", blockedUser.token())
                        .header("X-Adult-Gate", blockedUser.gateToken()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("USER_BLOCKED"));

        // WebRTC audio-only ICE config + tu choi video signal + chat TTL 24h + moi cong dong
        mockMvc.perform(get("/api/v1/adult/rooms/" + roomCode + "/ice-config")
                        .header("X-Viewer-Token", host.token())
                        .header("X-Adult-Gate", host.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.videoAllowed").value(false))
                .andExpect(jsonPath("$.data.audioOnly").value(true));

        mockMvc.perform(post("/api/v1/adult/rooms/" + roomCode + "/voice-signal")
                        .header("X-Viewer-Token", host.token())
                        .header("X-Adult-Gate", host.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"type\":\"offer\",\"mediaKind\":\"video\",\"payload\":{}}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VIDEO_NOT_ALLOWED"));

        // Seed mot tin nhan het han (>24h) de kiem tra loc TTL 24h
        store.write(m -> {
            long id = m.nextRoomMessageId++;
            String oldIso = Instant.now().minus(25, ChronoUnit.HOURS).toString();
            m.roomMessages.add(new AdultRoomMessageRecord(
                    id, roomCode, host.userId(), "Host", "Tin nhan het han", oldIso, oldIso));
            return null;
        });

        mockMvc.perform(post("/api/v1/adult/rooms/" + roomCode + "/chat")
                        .header("X-Viewer-Token", host.token())
                        .header("X-Adult-Gate", host.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Chào mừng đến phòng xem chung!\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/adult/rooms/" + roomCode + "/chat")
                        .header("X-Viewer-Token", host.token())
                        .header("X-Adult-Gate", host.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].body").value("Chào mừng đến phòng xem chung!"));

        mockMvc.perform(post("/api/v1/adult/rooms/" + roomCode + "/invite")
                        .header("X-Viewer-Token", host.token())
                        .header("X-Adult-Gate", host.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"channel\":\"community\",\"postToCommunity\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.invited").value(true))
                .andExpect(jsonPath("$.data.channel").value("community"));

        // (g) Bai test dong thoi: 8 luong cung luc join vao phong 5 cho (host + 7 nguoi dung moi)
        // Ket qua bat buoc: DUNG 5 luong thanh cong (200) va DUNG 3 luong bi tu choi day cho (409 ROOM_FULL)
        List<AdultUser> concurrentJoiners = new ArrayList<>();
        concurrentJoiners.add(host);
        for (int i = 1; i <= 7; i++) {
            concurrentJoiners.add(registerAdult("cjoin" + i + "@example.com", "Joiner " + i));
        }

        ExecutorService pool = Executors.newFixedThreadPool(8);
        CountDownLatch ready = new CountDownLatch(8);
        CountDownLatch start = new CountDownLatch(1);
        AtomicInteger successCount = new AtomicInteger(0);
        AtomicInteger fullCount = new AtomicInteger(0);
        List<Future<?>> futures = new ArrayList<>();

        try {
            for (AdultUser u : concurrentJoiners) {
                futures.add(pool.submit(() -> {
                    ready.countDown();
                    start.await(5, TimeUnit.SECONDS);
                    int statusCode = mockMvc.perform(post("/api/v1/adult/rooms/" + roomCode + "/join")
                                    .header("X-Viewer-Token", u.token())
                                    .header("X-Adult-Gate", u.gateToken()))
                            .andReturn()
                            .getResponse()
                            .getStatus();
                    if (statusCode == 200) {
                        successCount.incrementAndGet();
                    } else if (statusCode == 409) {
                        fullCount.incrementAndGet();
                    }
                    return statusCode;
                }));
            }
            assertTrue(ready.await(5, TimeUnit.SECONDS));
            start.countDown();
            for (Future<?> f : futures) {
                f.get(10, TimeUnit.SECONDS);
            }
        } finally {
            pool.shutdownNow();
        }

        assertEquals(5, successCount.get(), "Phai co DUNG 5 luong join thanh cong vao phong 5 cho");
        assertEquals(3, fullCount.get(), "Phai co DUNG 3 luong bi tu choi 409 ROOM_FULL");

        mockMvc.perform(get("/api/v1/adult/rooms/" + roomCode)
                        .header("X-Viewer-Token", host.token())
                        .header("X-Adult-Gate", host.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.memberCount").value(5));
    }

    @Test
    @SuppressWarnings("unchecked")
    void redisLuaEvalConcurrencyCapEnforcedWhenRedisEnabled() throws Exception {
        // Kiem thu duong dan Redis Lua EVAL khi adultStringRedisTemplate duoc kich hoat
        StringRedisTemplate mockRedis = mock(StringRedisTemplate.class);
        Set<String> simulatedRedisSet = ConcurrentHashMap.newKeySet();

        when(mockRedis.execute(any(RedisScript.class), anyList(), any(), any(), any()))
                .thenAnswer(inv -> {
                    String uid = inv.getArgument(2, String.class);
                    int maxMembers = Integer.parseInt(inv.getArgument(3, String.class));
                    synchronized (simulatedRedisSet) {
                        if (simulatedRedisSet.contains(uid)) {
                            return 1L;
                        }
                        if (simulatedRedisSet.size() >= maxMembers) {
                            return 0L;
                        }
                        simulatedRedisSet.add(uid);
                        return 1L;
                    }
                });

        @SuppressWarnings("unchecked")
        ObjectProvider<StringRedisTemplate> redisProvider = mock(ObjectProvider.class);
        when(redisProvider.getIfAvailable()).thenReturn(mockRedis);

        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, true, true, true,
                true, true, true, null, null, null,
                null, null, null, null, null, 5,
                null, null, null, null, null, null, null, null, null, null, null
        ));
        long videoId = seedPublishedVideo("redis-lua-room-video");

        AdultWatchRoomService redisRoomSvc = new AdultWatchRoomService(
                store, settingsService, socialService, null, null, redisProvider);
        try {
            var host = viewerAuthService.register(new RegisterInput(
                    "lua_host@example.com", "Secret123", "Secret123", "Lua Host", "brand", "1995-01-01"));
            var snap = redisRoomSvc.createRoom(host.user().id(),
                    new CreateRoomInput(videoId, null, "Lua Room", "PUBLIC", 5));

            List<String> threadUserIds = new ArrayList<>();
            threadUserIds.add(host.user().id());
            for (int i = 1; i <= 7; i++) {
                var u = viewerAuthService.register(new RegisterInput(
                        "lua_u" + i + "@example.com", "Secret123", "Secret123", "Lua " + i, "blue", "1995-01-01"));
                threadUserIds.add(u.user().id());
            }

            ExecutorService pool = Executors.newFixedThreadPool(8);
            CountDownLatch ready = new CountDownLatch(8);
            CountDownLatch start = new CountDownLatch(1);
            AtomicInteger ok = new AtomicInteger(0);
            AtomicInteger rejected = new AtomicInteger(0);
            List<Future<?>> futures = new ArrayList<>();

            try {
                for (String uid : threadUserIds) {
                    futures.add(pool.submit(() -> {
                        ready.countDown();
                        start.await(5, TimeUnit.SECONDS);
                        try {
                            redisRoomSvc.joinRoom(snap.roomCode(), uid);
                            ok.incrementAndGet();
                        } catch (AdultStatusException ex) {
                            if (ex.getStatus().value() == 409) {
                                rejected.incrementAndGet();
                            }
                        }
                        return null;
                    }));
                }
                assertTrue(ready.await(5, TimeUnit.SECONDS));
                start.countDown();
                for (Future<?> f : futures) {
                    f.get(10, TimeUnit.SECONDS);
                }
            } finally {
                pool.shutdownNow();
            }

            assertEquals(5, ok.get());
            assertEquals(3, rejected.get());
            assertEquals(5, simulatedRedisSet.size());
        } finally {
            redisRoomSvc.shutdown();
        }
    }

    private long seedPublishedVideo(String slug) {
        String now = "2026-01-15T10:00:00Z";
        return store.write(m -> {
            long id = m.nextVideoId++;
            AdultVideoRecord v = new AdultVideoRecord(
                    id, slug, "MOVIE_18", "Phim Phòng Xem Chung", "", "phim-18", List.of(),
                    "admin", "admin_upload", "PUBLISHED", 600, 1920, 1080, "horizontal", 0L, null,
                    "", "", "adult-public/phim18/" + slug + "/", "", "", "",
                    "adult-public/phim18/" + slug + "/index.m3u8",
                    false, List.of(), 1, "", "", true,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, now, now, now
            );
            m.videos.add(v);
            return id;
        });
    }

    private record AdultUser(String userId, String token, String gateToken) {}

    private AdultUser registerAdult(String email, String name) throws Exception {
        var res = viewerAuthService.register(new RegisterInput(email, "Secret123", "Secret123", name, "blue", "1996-05-10"));
        MvcResult gateRes = mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .header("X-Viewer-Token", res.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dob\":\"1996-05-10\",\"selfDeclaredAdult\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String gateToken = objectMapper.readTree(gateRes.getResponse().getContentAsString())
                .path("data").path("gateToken").asText();
        return new AdultUser(res.user().id(), res.token(), gateToken);
    }
}
