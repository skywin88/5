package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.service.SettingsService;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.hasSize;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Phase 4 /phim18: discovery feature flags, tim kiem khong dau, reels cursor,
 * signed 5m HLS stream proxy (video/mp2t), presence heartbeat, lich su co lap, PIN 4-6 so,
 * binh luan loc BannedTerm, bang xep hang Top 1/2/3, kenh va so cai Ledger.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdultPhase4DiscoveryRankTest {

    private static HttpServer mockR2Server;
    private static int mockR2Port;
    private static final Map<String, byte[]> r2Objects = new ConcurrentHashMap<>();

    @TempDir
    static Path tempDir;

    @BeforeAll
    static void startMockR2() throws IOException {
        mockR2Server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockR2Port = mockR2Server.getAddress().getPort();
        mockR2Server.createContext("/", AdultPhase4DiscoveryRankTest::handleMockR2);
        mockR2Server.start();
    }

    @AfterAll
    static void stopMockR2() {
        if (mockR2Server != null) {
            mockR2Server.stop(0);
        }
    }

    private static void handleMockR2(HttpExchange exchange) throws IOException {
        String path = exchange.getRequestURI().getPath();
        String key = path.startsWith("/helloworld/") ? path.substring("/helloworld/".length()) : path.substring(1);
        byte[] data = r2Objects.get(key);
        if (data == null) {
            exchange.sendResponseHeaders(404, 0);
            exchange.close();
            return;
        }
        exchange.sendResponseHeaders(200, data.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(data);
        }
    }

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> tempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        registry.add("rapphim.adult.gate-secret", () -> "test-phase4-adult-gate-secret-32!!");
        registry.add("rapphim.adult.r2.endpoint", () -> "http://127.0.0.1:" + mockR2Port);
        registry.add("rapphim.adult.r2.bucket", () -> "helloworld");
        registry.add("rapphim.adult.r2.access-key-id", () -> "test-ak");
        registry.add("rapphim.adult.r2.secret-access-key", () -> "test-sk");
    }

    @TestConfiguration
    static class LoopbackR2TestConfig {
        @Bean
        @Primary
        R2S3Client testR2S3Client(AdultProperties props, ObjectProvider<SettingsService> settings) {
            return new R2S3Client(props, settings, HttpClient.newHttpClient(), false);
        }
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
    private AdultPlaybackService playbackService;

    @Test
    void phase4DiscoveryStreamHistoryPinCommentsLeaderboardAndLedger() throws Exception {
        String rootSession = ensureRootSession();
        String financeSession = createAndLoginStaff(rootSession, "fin_p4", "Finance P4", "finance", "FinPass123");
        String modSession = createAndLoginStaff(rootSession, "mod_p4", "Mod P4", "moderator", "ModPass123");

        // Bat phan he 18+ nhung GIU nowWatchingEnabled=false & topTodayEnabled=false ban dau
        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, true, true, true,
                false, false, true, null, null, null,
                null, null, null, null, null, 5,
                null, null, null, null,
                10, 1, 3, 50, null, null, null
        ));

        // Dang ky 4 nguoi dung du 18 tuoi va lay gate token
        UserAuth u1 = registerAndConfirmGate("u1_p4@example.com", "User One");
        UserAuth u2 = registerAndConfirmGate("u2_p4@example.com", "User Two");
        UserAuth u3 = registerAndConfirmGate("u3_p4@example.com", "User Three");
        UserAuth u4 = registerAndConfirmGate("u4_p4@example.com", "User Four");

        // Seed video PUBLISHED & DRAFT + R2 HLS playlist va segment .jpg chua sync byte 0x47
        long v1Id = seedVideo("phim-chon-loc-so-1", "MOVIE_18", "Phim Chọn Lọc Đặc Biệt",
                "Mô tả tiếng Việt có dấu", "phim-18", List.of("đặc biệt", "chọn lọc"),
                u1.userId(), "PUBLISHED", 1200, "adult-public/phim18/phim-chon-loc-so-1/");
        seedVideo("reel-ngan-1", "REELS", "Reel Ngắn Số 1", "Clip ngắn", "reels",
                List.of("ngan"), u2.userId(), "PUBLISHED", 45, "adult-public/reels/reel-ngan-1/");
        seedVideo("reel-ngan-2", "REELS", "Reel Ngắn Số 2", "Clip ngắn 2", "reels",
                List.of("ngan"), u3.userId(), "PUBLISHED", 60, "adult-public/reels/reel-ngan-2/");
        long v4Id = seedVideo("video-u4", "MOVIE_18", "Video Của User 4", "", "phim-18",
                List.of(), u4.userId(), "PUBLISHED", 300, "adult-public/phim18/video-u4/");
        long unapprovedId = seedVideo("video-chua-duyet", "MOVIE_18", "Video Chưa Duyệt", "", "phim-18",
                List.of(), u1.userId(), "PENDING_REVIEW", 300, "adult-private/hls/phim18/video-chua-duyet/");

        r2Objects.put("adult-public/phim18/phim-chon-loc-so-1/index.m3u8", """
                #EXTM3U
                #EXT-X-VERSION:3
                #EXT-X-TARGETDURATION:2
                #EXTINF:2.0,
                seg_000.jpg
                #EXT-X-ENDLIST
                """.getBytes(StandardCharsets.UTF_8));
        r2Objects.put("adult-public/phim18/phim-chon-loc-so-1/seg_000.jpg", new byte[]{0x47, 0x40, 0x11, 0x10});
        r2Objects.put("adult-public/phim18/phim-chon-loc-so-1/poster.jpg", new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x00});

        // (a) nowWatchingEnabled=false & topTodayEnabled=false -> 404
        mockMvc.perform(get("/api/v1/adult/discovery/now-watching")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOW_WATCHING_DISABLED"));

        mockMvc.perform(get("/api/v1/adult/discovery/top-today")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("TOP_TODAY_DISABLED"));

        // Tim kiem khong dau + Reels cursor pagination
        mockMvc.perform(get("/api/v1/adult/videos")
                        .param("q", "chon loc dac biet")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items", hasSize(1)))
                .andExpect(jsonPath("$.data.items[0].slug").value("phim-chon-loc-so-1"));

        MvcResult reelsPage1 = mockMvc.perform(get("/api/v1/adult/discovery/reels")
                        .param("limit", "1")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items", hasSize(1)))
                .andExpect(jsonPath("$.data.hasMore").value(true))
                .andReturn();
        String nextCursor = objectMapper.readTree(reelsPage1.getResponse().getContentAsString())
                .path("data").path("nextCursor").asText();
        assertFalse(nextCursor.isBlank());

        mockMvc.perform(get("/api/v1/adult/discovery/reels")
                        .param("cursor", nextCursor)
                        .param("limit", "1")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items", hasSize(1)))
                .andExpect(jsonPath("$.data.hasMore").value(false));

        // (d) 5m signed stream token, m3u8 rewrite, video/mp2t segment, reject tampered/expired/unapproved
        mockMvc.perform(get("/api/v1/adult/videos/video-chua-duyet/playback")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isNotFound());

        MvcResult playRes = mockMvc.perform(get("/api/v1/adult/videos/phim-chon-loc-so-1/playback")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.expiresInSec").value(300))
                .andExpect(jsonPath("$.data.hlsUrl").value(containsString("/api/v1/adult/stream/")))
                .andReturn();
        JsonNode playData = objectMapper.readTree(playRes.getResponse().getContentAsString()).path("data");
        String streamToken = playData.path("streamToken").asText();
        String hlsUrl = playData.path("hlsUrl").asText();
        assertFalse(hlsUrl.contains("adult-private"));

        // Stream index.m3u8 khong can AdultGate header (dung signed stream token)
        mockMvc.perform(get(hlsUrl))
                .andExpect(status().isOk())
                .andExpect(content().string(containsString("/api/v1/adult/stream/" + streamToken + "/seg_000.jpg")));

        // Segment .jpg phai tra Content-Type video/mp2t cho hls.js
        mockMvc.perform(get("/api/v1/adult/stream/" + streamToken + "/seg_000.jpg"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", containsString("video/mp2t")));

        // Poster .jpg phai tra image/jpeg
        mockMvc.perform(get("/api/v1/adult/stream/" + streamToken + "/poster.jpg"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", containsString("image/jpeg")));

        // Tampered token -> 401
        mockMvc.perform(get("/api/v1/adult/stream/" + streamToken + "tamper/index.m3u8"))
                .andExpect(status().isUnauthorized());

        // Video chua duyet -> 403
        String unapprovedToken = playbackService.mintStreamToken(unapprovedId, u1.userId(), "user", 300);
        mockMvc.perform(get("/api/v1/adult/stream/" + unapprovedToken + "/index.m3u8"))
                .andExpect(status().isForbidden());

        // Bat nowWatchingEnabled & topTodayEnabled + heartbeat
        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, true, true, true,
                true, true, true, null, null, null,
                null, null, null, null, null, 5,
                null, null, null, null,
                10, 1, 3, 50, null, null, null
        ));
        mockMvc.perform(post("/api/v1/adult/videos/" + v1Id + "/heartbeat")
                        .header("X-Viewer-Token", u2.token())
                        .header("X-Adult-Gate", u2.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.activeWatchers").value(1))
                .andExpect(jsonPath("$.data.viewsToday").value(1));

        mockMvc.perform(get("/api/v1/adult/discovery/now-watching")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(v1Id))
                .andExpect(jsonPath("$.data[0].activeWatchers").value(1));

        mockMvc.perform(get("/api/v1/adult/discovery/top-today")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(v1Id));

        // (b) Lich su xem Phim 18+ co lap hoan toan voi lich su /phimhay trong ViewerAuthService
        viewerAuthService.saveLibrary(u1.token(), new ViewerLibrary(
                List.of(), List.of(Map.of("slug", "phim-main-hay", "provider", "kkphim")),
                List.of(), Map.of(), null));

        mockMvc.perform(post("/api/v1/adult/videos/" + v1Id + "/progress")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"positionSec\":145,\"durationSec\":1200}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/adult/me/history")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data", hasSize(1)))
                .andExpect(jsonPath("$.data[0].slug").value("phim-chon-loc-so-1"))
                .andExpect(jsonPath("$.data[0].positionSec").value(145));

        ViewerLibrary mainLib = viewerAuthService.getLibrary(u1.token());
        assertEquals(1, mainLib.history().size());
        assertTrue(mainLib.history().get(0).toString().contains("phim-main-hay"));

        // (c) PIN 4-6 so: set -> verify sai (403) -> verify dung (200) -> delete
        mockMvc.perform(post("/api/v1/adult/me/pin/set")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pin\":\"246810\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasPin").value(true));

        mockMvc.perform(post("/api/v1/adult/me/pin/verify")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pin\":\"111111\"}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("INVALID_PIN"));

        mockMvc.perform(post("/api/v1/adult/me/pin/verify")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pin\":\"246810\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.verified").value(true));

        mockMvc.perform(delete("/api/v1/adult/me/pin")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"pin\":\"246810\"}"))
                .andExpect(status().isOk());

        // Binh luan + BannedTerm filter
        mockMvc.perform(post("/api/v1/admin/v2/adult/banned-terms")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"term\":\"camtuyetdoi\",\"matchMode\":\"contains\",\"severity\":\"block\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/adult/videos/" + v1Id + "/comments")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Binh luan chua camtuyetdoi bi chan\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("BANNED_TERM"));

        mockMvc.perform(post("/api/v1/adult/videos/" + v1Id + "/comments")
                        .header("X-Viewer-Token", u2.token())
                        .header("X-Adult-Gate", u2.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"body\":\"Phim chất lượng rất nét!\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("visible"));

        // (e) Leaderboard Top 1/2/3 + Ledger (finance allowed, moderator rejected 403)
        mockMvc.perform(post("/api/v1/adult/videos/" + v1Id + "/like")
                        .header("X-Viewer-Token", u3.token())
                        .header("X-Adult-Gate", u3.gateToken()))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/admin/v2/adult/ledger")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/admin/v2/adult/ledger")
                        .header("X-Admin-Session", financeSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"userId":"%s","reasonCode":"bonus","deltaPoints":500,"note":"Thuong Top 1"}
                                """.formatted(u1.userId())))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/admin/v2/adult/ledger")
                        .header("X-Admin-Session", financeSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"userId":"%s","reasonCode":"bonus","deltaPoints":300,"note":"Thuong Top 2"}
                                """.formatted(u2.userId())))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/admin/v2/adult/ledger")
                        .header("X-Admin-Session", financeSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"userId":"%s","reasonCode":"bonus","deltaPoints":100,"note":"Thuong Top 3"}
                                """.formatted(u3.userId())))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/adult/leaderboard")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].tier").value("top1"))
                .andExpect(jsonPath("$.data[0].color").value("#ef4444"))
                .andExpect(jsonPath("$.data[0].userId").value(u1.userId()))
                .andExpect(jsonPath("$.data[1].tier").value("top2"))
                .andExpect(jsonPath("$.data[1].color").value("#3b82f6"))
                .andExpect(jsonPath("$.data[1].userId").value(u2.userId()))
                .andExpect(jsonPath("$.data[2].tier").value("top3"))
                .andExpect(jsonPath("$.data[2].color").value("#22c55e"))
                .andExpect(jsonPath("$.data[2].userId").value(u3.userId()))
                .andExpect(jsonPath("$.data[3].tier").value("normal"));

        mockMvc.perform(get("/api/v1/adult/channels/" + u4.userId())
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.videos[0].id").value(v4Id));

        mockMvc.perform(get("/api/v1/adult/me/earnings")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.tier").value("top1"))
                .andExpect(jsonPath("$.data.ledgerBalance").value(500));

        // (f) E-Wallet Payout request + Admin ledger summary / PATCH status + Community posts
        store.write(m -> {
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord v = m.videos.get(i);
                if (v.id() == v1Id) {
                    m.videos.set(i, new AdultVideoRecord(
                            v.id(), v.slug(), v.type(), v.title(), v.description(), v.categorySlug(), v.tags(),
                            v.uploaderUserId(), v.sourceKind(), v.status(),
                            v.durationSec(), v.width(), v.height(), v.orientation(), v.fileSizeBytes(), v.sha256Hash(),
                            v.rawKey(), v.privateHlsPrefix(), v.publicHlsPrefix(), v.posterUrl(), v.thumbUrl(),
                            v.previewUrl(), v.hlsMasterUrl(), v.customPoster(), v.candidatePosterKeys(),
                            v.segmentCount(), v.privateToken(), v.uploadId(), v.autoSubmitted(),
                            v.consentAdult18(), v.consentParticipants(), v.consentRights(), v.consentTerms(),
                            v.moderationReason(), v.moderationNotes(), v.r2Fingerprint(),
                            20_000L, v.likeCount(), v.dislikeCount(), v.commentCount(),
                            v.publishedAt(), v.createdAt(), v.updatedAt(), v.episodes()
                    ));
                }
            }
            return null;
        });

        // Vi khong nam trong danh sach ho tro -> 400
        mockMvc.perform(post("/api/v1/adult/me/earnings/payout")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"amountVnd":60000,"walletProvider":"PayPal","accountNumber":"0901234567","accountHolder":"NGUYEN VAN A"}
                                """))
                .andExpect(status().isBadRequest());

        MvcResult payoutRes = mockMvc.perform(post("/api/v1/adult/me/earnings/payout")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"amountVnd":60000,"walletProvider":"momo","accountNumber":"0901234567","accountHolder":"NGUYEN VAN A","note":"Rut thang"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalEarnedVnd").value(100000))
                .andExpect(jsonPath("$.data.pendingVnd").value(60000))
                .andExpect(jsonPath("$.data.availableVnd").value(40000))
                .andExpect(jsonPath("$.data.payoutEntries[0].walletProvider").value("MoMo"))
                .andReturn();
        long payoutId = objectMapper.readTree(payoutRes.getResponse().getContentAsString())
                .path("data").path("payoutEntries").get(0).path("id").asLong();

        mockMvc.perform(get("/api/v1/admin/v2/adult/ledger/summary")
                        .header("X-Admin-Session", financeSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.totalPendingVnd").value(60000))
                .andExpect(jsonPath("$.data.pendingCount").value(1));

        mockMvc.perform(get("/api/v1/admin/v2/adult/ledger")
                        .header("X-Admin-Session", financeSession)
                        .param("status", "PENDING"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(payoutId))
                .andExpect(jsonPath("$.data[0].walletProvider").value("MoMo"));

        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch("/api/v1/admin/v2/adult/ledger/" + payoutId)
                        .header("X-Admin-Session", financeSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"status":"PAID","note":"Da chuyen MoMo"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PAID"));

        mockMvc.perform(get("/api/v1/adult/earnings/me")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.paidVnd").value(60000))
                .andExpect(jsonPath("$.data.pendingVnd").value(0))
                .andExpect(jsonPath("$.data.availableVnd").value(40000));

        // Community posts
        MvcResult postRes = mockMvc.perform(post("/api/v1/adult/community/posts")
                        .header("X-Viewer-Token", u1.token())
                        .header("X-Adult-Gate", u1.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Chia se phim","content":"Moi nguoi vao xem chung","roomCode":"R18ABC"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roomCode").value("R18ABC"))
                .andReturn();
        long postId = objectMapper.readTree(postRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(post("/api/v1/adult/community/posts/" + postId + "/like")
                        .header("X-Viewer-Token", u2.token())
                        .header("X-Adult-Gate", u2.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.likeCount").value(1))
                .andExpect(jsonPath("$.data.liked").value(true));

        mockMvc.perform(get("/api/v1/adult/community/posts")
                        .header("X-Viewer-Token", u2.token())
                        .header("X-Adult-Gate", u2.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(postId))
                .andExpect(jsonPath("$.data[0].liked").value(true));
    }

    private long seedVideo(String slug, String type, String title, String desc, String catSlug,
                           List<String> tags, String uploaderId, String status, int durationSec,
                           String hlsPrefix) {
        String now = "2026-01-15T10:00:00Z";
        return store.write(m -> {
            long id = m.nextVideoId++;
            AdultVideoRecord v = new AdultVideoRecord(
                    id, slug, type, title, desc, catSlug, tags, uploaderId, "user_upload", status,
                    durationSec, 1920, 1080, "horizontal", 1024L, null,
                    "", "PUBLISHED".equals(status) ? "" : hlsPrefix,
                    "PUBLISHED".equals(status) ? hlsPrefix : "",
                    "poster.jpg", "", "preview.mp4", hlsPrefix + "index.m3u8",
                    true, List.of(), 1, "tok", "up", true,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, "PUBLISHED".equals(status) ? now : null, now, now
            );
            m.videos.add(v);
            return id;
        });
    }

    private record UserAuth(String userId, String token, String gateToken) {}

    private UserAuth registerAndConfirmGate(String email, String name) throws Exception {
        var res = viewerAuthService.register(new RegisterInput(email, "Secret123", "Secret123", name, "blue", "1996-05-10"));
        MvcResult gateRes = mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .header("X-Viewer-Token", res.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dob\":\"1996-05-10\",\"selfDeclaredAdult\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String gateToken = objectMapper.readTree(gateRes.getResponse().getContentAsString())
                .path("data").path("gateToken").asText();
        return new UserAuth(res.user().id(), res.token(), gateToken);
    }

    private String ensureRootSession() throws Exception {
        MvcResult statusRes = mockMvc.perform(get("/api/v1/admin/auth/status"))
                .andExpect(status().isOk())
                .andReturn();
        boolean needsSetup = objectMapper.readTree(statusRes.getResponse().getContentAsString())
                .path("data").path("needsSetup").asBoolean();
        if (needsSetup) {
            MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"username":"p4root","password":"RootPassword123","displayName":"P4 Root"}
                                    """))
                    .andExpect(status().isOk())
                    .andReturn();
            return objectMapper.readTree(setupRes.getResponse().getContentAsString())
                    .path("data").path("sessionToken").asText();
        }
        MvcResult loginRes = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"p4root","password":"RootPassword123"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }

    private String createAndLoginStaff(String rootSession, String user, String display, String role, String pass) throws Exception {
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"%s","displayName":"%s","role":"%s","password":"%s"}
                                """.formatted(user, display, role, pass)))
                .andExpect(status().isOk());

        MvcResult loginRes = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"%s","password":"%s"}
                                """.formatted(user, pass)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }
}
