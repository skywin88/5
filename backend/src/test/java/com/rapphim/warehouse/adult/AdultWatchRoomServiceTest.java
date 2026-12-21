package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomController;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.AdultRoomSnapshot;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.AdultRoomSummary;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.CreateRoomInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.PlaybackSyncInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.RoomSettingsInput;
import com.rapphim.warehouse.adult.rooms.AdultWatchRoomService.SwitchVideoInput;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.social.SocialService;
import com.rapphim.warehouse.adult.social.SocialService.SocialUserSummary;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu dong bo phat trong AdultWatchRoomService:
 * stateVersion tang don dieu, stateUpdatedAtMs, host_only 403, anchor + cooldown, switchVideo va ping 4s.
 */
class AdultWatchRoomServiceTest {

    @TempDir
    Path tempDir;

    private AdultWarehouseStore store;
    private AdultWatchRoomService roomService;
    private long video1Id;
    private long video2Id;

    @BeforeEach
    void setUp() {
        ObjectMapper mapper = new ObjectMapper();
        AdultProperties props = AdultProperties.defaults();
        store = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
        AdultSettingsService settingsSvc = new AdultSettingsService(
                tempDir.resolve("adult-settings.json"), mapper, props);
        settingsSvc.updateSettings(new AdultSettingsPatch(
                true, true, true, true, true, true, true,
                true, true, true, null, null, null,
                null, null, null, null, null, 5,
                null, null, null, null, null, null, null, null, null, null, null
        ));

        SocialService social = mock(SocialService.class);
        when(social.toUserSummaryById(anyString())).thenAnswer(inv -> {
            String uid = inv.getArgument(0, String.class);
            return new SocialUserSummary(uid, uid, "User " + uid, "", "none", "#ffffff");
        });
        when(social.isBlockedEitherWay(anyString(), anyString())).thenReturn(false);

        video1Id = seedPublishedVideo("adult-clip-1", "Clip 1");
        video2Id = seedPublishedVideo("adult-clip-2", "Clip 2");

        roomService = new AdultWatchRoomService(store, settingsSvc, social, null, null, null);
    }

    @AfterEach
    void tearDown() {
        if (roomService != null) {
            roomService.shutdown();
        }
    }

    private long seedPublishedVideo(String slug, String title) {
        String now = "2026-12-18T00:00:00Z";
        return store.write(m -> {
            long id = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    id, slug, "MOVIE_18", title, "Mo ta", "phim-18", List.of("18+"),
                    "u-uploader", "r2_sync", "PUBLISHED", 120, 1280, 720, "horizontal",
                    1024L, null, "", "", "phim18/" + slug + "/",
                    "", "", "", "https://cdn.example/" + slug + "/index.m3u8",
                    false, List.of(), 1, "", "", false,
                    true, true, true, true, "", "", "fp-" + slug,
                    0L, 0L, 0L, 0L, now, now, now, List.of()
            ));
            return id;
        });
    }

    @Test
    void hostOnlyBlocksNonHostAndAllowsAfterSwitchToEveryoneWithMonotonicStateVersion() {
        AdultRoomSnapshot created = roomService.createRoom("host-1",
                new CreateRoomInput(video1Id, null, "Phong Dong Bo", "PUBLIC", 5));
        String code = created.roomCode();
        assertEquals("host_only", created.controlMode());
        assertEquals(1L, created.stateVersion());
        assertTrue(created.stateUpdatedAtMs() > 0L);
        assertTrue(created.serverNowMs() > 0L);

        roomService.joinRoom(code, "guest-1");

        // Non-host bi chan 403 o che do host_only cho ca play/seek/switchVideo/anchor
        AdultStatusException playBlocked = assertThrows(AdultStatusException.class, () ->
                roomService.updatePlayback(code, "guest-1", new PlaybackSyncInput("play", true, 12.0, null, null, null)));
        assertEquals(HttpStatus.FORBIDDEN, playBlocked.getStatus());

        AdultStatusException switchBlocked = assertThrows(AdultStatusException.class, () ->
                roomService.switchVideo(code, "guest-1", new SwitchVideoInput(video2Id, null)));
        assertEquals(HttpStatus.FORBIDDEN, switchBlocked.getStatus());

        AdultStatusException anchorBlocked = assertThrows(AdultStatusException.class, () ->
                roomService.updatePlayback(code, "guest-1", new PlaybackSyncInput("anchor", null, 15.0, null, null, null)));
        assertEquals(HttpStatus.FORBIDDEN, anchorBlocked.getStatus());

        // Host play & seek -> stateVersion tang don dieu va cap nhat stateUpdatedAtMs
        AdultRoomSnapshot played = roomService.updatePlayback(code, "host-1",
                new PlaybackSyncInput("play", true, 20.5, null, null, null));
        assertTrue(played.playing());
        assertEquals(20.5, played.positionSec());
        assertEquals(2L, played.stateVersion());
        assertTrue(played.stateUpdatedAtMs() >= created.stateUpdatedAtMs());

        // Host anchor giu nguyen playing=true, cap nhat positionSec va stateVersion++
        AdultRoomSnapshot anchored = roomService.updatePlayback(code, "host-1",
                new PlaybackSyncInput("anchor", false, 33.25, 1.5, null, null));
        assertTrue(anchored.playing());
        assertEquals(33.25, anchored.positionSec());
        assertEquals(1.0, anchored.playbackRate());
        assertEquals(3L, anchored.stateVersion());

        // Anchor thu 2 trong < 2s bi chan cooldown 429
        AdultStatusException cooldownEx = assertThrows(AdultStatusException.class, () ->
                roomService.updatePlayback(code, "host-1", new PlaybackSyncInput("anchor", null, 34.0, null, null, null)));
        assertEquals(HttpStatus.TOO_MANY_REQUESTS, cooldownEx.getStatus());

        // Chuyen sang everyone -> guest-1 dieu khien duoc play/rate, nhung van bi chan anchor
        AdultRoomSnapshot updatedSettings = roomService.updateRoomSettings(code, "host-1",
                new RoomSettingsInput("everyone", null, null, false, 10, null));
        assertEquals("everyone", updatedSettings.controlMode());
        assertFalse(updatedSettings.voiceEnabled());
        assertEquals(5, updatedSettings.maxMembers()); // cap boi roomsMaxMembers=5
        assertEquals(4L, updatedSettings.stateVersion());

        AdultRoomSnapshot guestRate = roomService.updatePlayback(code, "guest-1",
                new PlaybackSyncInput("rate", null, null, 1.5, null, null));
        assertEquals(1.5, guestRate.playbackRate());
        assertEquals(5L, guestRate.stateVersion());

        AdultStatusException guestAnchorStillBlocked = assertThrows(AdultStatusException.class, () ->
                roomService.updatePlayback(code, "guest-1", new PlaybackSyncInput("anchor", null, 40.0, null, null, null)));
        assertEquals(HttpStatus.FORBIDDEN, guestAnchorStillBlocked.getStatus());

        // switchVideo reset positionSec=0, tang stateVersion
        AdultRoomSnapshot switched = roomService.switchVideo(code, "guest-1",
                new SwitchVideoInput(video2Id, null));
        assertEquals(video2Id, switched.videoId());
        assertEquals("adult-clip-2", switched.videoSlug());
        assertEquals(0.0, switched.positionSec());
        assertEquals(6L, switched.stateVersion());

        // listRoomSummaries tra du controlMode, stateVersion, stateUpdatedAtMs, serverNowMs
        List<AdultRoomSummary> summaries = roomService.listRoomSummaries("host-1");
        assertEquals(1, summaries.size());
        assertEquals("everyone", summaries.get(0).controlMode());
        assertEquals(6L, summaries.get(0).stateVersion());
        assertTrue(summaries.get(0).stateUpdatedAtMs() > 0L);
        assertTrue(summaries.get(0).serverNowMs() > 0L);
    }

    @Test
    @SuppressWarnings("unchecked")
    void playbackAndPingHeartbeatsEmitExpectedSyncPayloads() throws Exception {
        AdultRoomSnapshot created = roomService.createRoom("host-sse",
                new CreateRoomInput(video1Id, null, "Phong SSE", "PUBLIC", 5));
        String code = created.roomCode();

        SseEmitter emitter = roomService.subscribe(code, "host-sse");
        Set<ResponseBodyEmitter.DataWithMediaType> sent =
                (Set<ResponseBodyEmitter.DataWithMediaType>) ReflectionTestUtils.getField(emitter, "earlySendAttempts");
        assertNotNull(sent);
        sent.clear();

        roomService.updatePlayback(code, "host-sse",
                new PlaybackSyncInput("play", true, 42.5, null, null, null));

        // Doi lane SSE bat dong bo gui su kien playback (toi da 2s)
        long deadline1 = System.currentTimeMillis() + 2000L;
        while (System.currentTimeMillis() < deadline1
                && sent.stream().map(ResponseBodyEmitter.DataWithMediaType::getData).noneMatch(Map.class::isInstance)) {
            Thread.sleep(10L);
        }
        List<Object> playbackItems = sent.stream()
                .map(ResponseBodyEmitter.DataWithMediaType::getData)
                .toList();
        assertTrue(playbackItems.stream().anyMatch(d -> String.valueOf(d).contains("event:playback")));
        Map<String, Object> playbackPayload = playbackItems.stream()
                .filter(Map.class::isInstance)
                .map(m -> (Map<String, Object>) m)
                .findFirst()
                .orElseThrow();
        assertEquals(true, playbackPayload.get("playing"));
        assertEquals(42.5, playbackPayload.get("positionSec"));
        assertEquals(1.0, playbackPayload.get("playbackRate"));
        assertEquals(2L, playbackPayload.get("stateVersion"));
        assertEquals("play", playbackPayload.get("action"));
        assertEquals("host-sse", playbackPayload.get("actorUserId"));
        assertEquals("User host-sse", playbackPayload.get("actorName"));
        assertEquals(video1Id, playbackPayload.get("videoId"));
        assertEquals("adult-clip-1", playbackPayload.get("videoSlug"));
        assertNotNull(playbackPayload.get("stateUpdatedAtMs"));
        assertNotNull(playbackPayload.get("serverNowMs"));

        sent.clear();
        long pingTs = System.currentTimeMillis();
        // Kich hoat heartbeat 4s truc tiep de kiem tra payload ping
        var sendHeartbeat = AdultWatchRoomService.class.getDeclaredMethod("sendHeartbeat", long.class);
        sendHeartbeat.setAccessible(true);
        sendHeartbeat.invoke(roomService, pingTs);

        // Doi lane SSE bat dong bo gui su kien ping (toi da 2s)
        long deadline2 = System.currentTimeMillis() + 2000L;
        while (System.currentTimeMillis() < deadline2
                && sent.stream().map(ResponseBodyEmitter.DataWithMediaType::getData).noneMatch(Map.class::isInstance)) {
            Thread.sleep(10L);
        }
        List<Object> pingItems = sent.stream()
                .map(ResponseBodyEmitter.DataWithMediaType::getData)
                .toList();
        assertTrue(pingItems.stream().anyMatch(d -> String.valueOf(d).contains("event:ping")));
        Map<String, Object> pingPayload = pingItems.stream()
                .filter(Map.class::isInstance)
                .map(m -> (Map<String, Object>) m)
                .findFirst()
                .orElseThrow();
        assertEquals(2L, pingPayload.get("stateVersion"));
        assertEquals(true, pingPayload.get("playing"));
        assertEquals(42.5, pingPayload.get("positionSec"));
        assertEquals(1.0, pingPayload.get("playbackRate"));
        assertEquals(pingTs, pingPayload.get("serverNowMs"));
        assertNotNull(pingPayload.get("stateUpdatedAtMs"));
    }

    @Test
    @SuppressWarnings("unchecked")
    void emptySubscriberRoomIsEvictedAfterSevenMinutesAndSseEmittersCappedPerMember() throws Exception {
        AdultRoomSnapshot created = roomService.createRoom("host-evict",
                new CreateRoomInput(video1Id, null, "Phong Evict", "PUBLIC", 5));
        String code = created.roomCode();

        // Moi thanh vien toi da 4 ket noi SSE: ket noi thu 5 tro di day ket noi cu nhat ra
        for (int i = 0; i < 6; i++) {
            roomService.subscribe(code, "host-evict");
        }
        Map<String, Object> liveRooms = (Map<String, Object>) ReflectionTestUtils.getField(roomService, "liveRooms");
        Object room = liveRooms.get(code);
        List<?> subs = (List<?>) ReflectionTestUtils.getField(room, "subscribers");
        assertEquals(4, subs.size());

        // Con subscriber thi khong bi evict du qua 7 phut
        var sendHeartbeat = AdultWatchRoomService.class.getDeclaredMethod("sendHeartbeat", long.class);
        sendHeartbeat.setAccessible(true);
        long now = System.currentTimeMillis();
        sendHeartbeat.invoke(roomService, now + 8 * 60_000L);
        assertTrue(liveRooms.containsKey(code));

        // Het subscriber: lan 1 danh dau, qua 7 phut sau do thi phong bi go
        subs.clear();
        sendHeartbeat.invoke(roomService, now + 9 * 60_000L);
        assertTrue(liveRooms.containsKey(code));
        sendHeartbeat.invoke(roomService, now + 9 * 60_000L + 7 * 60_000L + 1_000L);
        assertFalse(liveRooms.containsKey(code));
    }

    @Test
    void controllerEndpointsForSettingsAndSwitchVideoWork() throws Exception {
        AdultRoomSnapshot created = roomService.createRoom("host-ctrl",
                new CreateRoomInput(video1Id, null, "Phong Ctrl", "PUBLIC", 5));
        String code = created.roomCode();

        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(new AdultWatchRoomController(roomService)).build();

        mockMvc.perform(patch("/api/v1/adult/rooms/" + code + "/settings")
                        .requestAttr(AdultGateInterceptor.ATTR_ADULT_USER_ID, "host-ctrl")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"controlMode\":\"everyone\",\"voiceEnabled\":false,\"maxMembers\":4}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.controlMode").value("everyone"))
                .andExpect(jsonPath("$.data.voiceEnabled").value(false))
                .andExpect(jsonPath("$.data.maxMembers").value(4))
                .andExpect(jsonPath("$.data.stateVersion").value(2));

        mockMvc.perform(post("/api/v1/adult/rooms/" + code + "/video")
                        .requestAttr(AdultGateInterceptor.ATTR_ADULT_USER_ID, "host-ctrl")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"videoId\":" + video2Id + "}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.videoId").value(video2Id))
                .andExpect(jsonPath("$.data.videoSlug").value("adult-clip-2"))
                .andExpect(jsonPath("$.data.positionSec").value(0.0))
                .andExpect(jsonPath("$.data.stateVersion").value(3));

        mockMvc.perform(get("/api/v1/adult/rooms/" + code + "/snapshot")
                        .requestAttr(AdultGateInterceptor.ATTR_ADULT_USER_ID, "host-ctrl"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stateVersion").value(3))
                .andExpect(jsonPath("$.data.controlMode").value("everyone"));
    }
}
