package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService;
import com.rapphim.warehouse.adult.gate.AdultGateService;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.moderation.AdultModerationService;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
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

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu upload truc tiep cho Admin 18+ (/videos/upload va /videos multipart),
 * luu tru cuc bo/R2, va phat fallback cuc bo co kiem tra quyen cong 18+ / streamToken.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdminAdultDirectUploadTest {

    @TempDir
    static Path webTempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> webTempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        registry.add("rapphim.adult.gate-secret", () -> "test-direct-upload-gate-secret-32!!");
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
    private AdultPlaybackService playbackService;

    @Test
    void adminDirectUploadLocalFallbackAndAuthenticatedStream() throws Exception {
        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null, null, null, null, null,
                "manual_all", null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null
        ));

        String rootSession = ensureRootSession();
        String adSession = createAndLoginStaff(rootSession, "ad_up1", "Ad Mgr", "ad_manager", "AdPass123");
        UserSession viewer = registerAndUnlockGate("viewer_up1@example.com", "Viewer Upload", "1994-05-10");

        byte[] videoBytes = "fake-mp4-video-stream-payload-0123456789".getBytes(StandardCharsets.UTF_8);
        byte[] posterBytes = samplePngBytes();

        // 1. Thieu quyen / sai vai tro bi tu choi
        mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos/upload")
                        .file(new MockMultipartFile("video", "demo.mp4", "video/mp4", videoBytes))
                        .param("type", "HENTAI")
                        .param("title", "Khong Co Quyen"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos/upload")
                        .file(new MockMultipartFile("video", "demo.mp4", "video/mp4", videoBytes))
                        .param("type", "HENTAI")
                        .param("title", "Sai Vai Tro")
                        .header("X-Admin-Session", adSession))
                .andExpect(status().isForbidden());

        // 2. Tu choi dinh dang video va anh poster khong hop le
        mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos/upload")
                        .file(new MockMultipartFile("video", "evil.html", "text/html", "<script>alert(1)</script>".getBytes(StandardCharsets.UTF_8)))
                        .param("type", "HENTAI")
                        .param("title", "Evil Video")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_FILE_TYPE"));

        mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos/upload")
                        .file(new MockMultipartFile("video", "clip.mp4", "video/mp4", videoBytes))
                        .file(new MockMultipartFile("poster", "evil.svg", "image/svg+xml", "<svg/>".getBytes(StandardCharsets.UTF_8)))
                        .param("type", "HENTAI")
                        .param("title", "Evil Poster")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_FILE_TYPE"));

        // 3. Upload hop le qua /videos/upload (autoPublish=true) -> luu cuc bo va xuat ban
        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos/upload")
                        .file(new MockMultipartFile("video", "demo.mp4", "video/mp4", videoBytes))
                        .file(new MockMultipartFile("poster", "cover.png", "image/png", posterBytes))
                        .param("type", "HENTAI")
                        .param("title", "Hentai Truc Tiep Mot")
                        .param("description", "Mo ta test")
                        .param("categorySlug", "hentai")
                        .param("tags", "2d, hoat-hinh")
                        .param("autoPublish", "true")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.type").value("HENTAI"))
                .andExpect(jsonPath("$.data.status").value("PUBLISHED"))
                .andExpect(jsonPath("$.data.customPoster").value(true))
                .andReturn();

        JsonNode uploaded = objectMapper.readTree(uploadRes.getResponse().getContentAsString()).path("data");
        long videoId = uploaded.path("id").asLong();
        String slug = uploaded.path("slug").asText();
        assertEquals("/api/v1/adult/stream/local/" + videoId + "/source.mp4", uploaded.path("hlsMasterUrl").asText());
        assertEquals("/api/v1/adult/stream/local/" + videoId + "/poster.png", uploaded.path("posterUrl").asText());

        Path localVideoFile = webTempDir.resolve("adult-media").resolve(String.valueOf(videoId)).resolve("source.mp4");
        Path localPosterFile = webTempDir.resolve("adult-media").resolve(String.valueOf(videoId)).resolve("poster.png");
        assertTrue(Files.isRegularFile(localVideoFile));
        assertTrue(Files.isRegularFile(localPosterFile));
        assertArrayEquals(videoBytes, Files.readAllBytes(localVideoFile));
        assertArrayEquals(posterBytes, Files.readAllBytes(localPosterFile));

        // 4. Audit log ghi nhan adult.video.admin_upload & ContactView dung thuong hieu VuaPhimX
        mockMvc.perform(get("/api/v1/admin/v2/adult/audit")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.action=='adult.video.admin_upload')]").isNotEmpty());

        mockMvc.perform(get("/api/v1/adult/contact"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.supportNote").value(containsString("VuaPhimX")));

        // 5. Bao mat /stream/local/{videoId}/{filename}: khong cho truy cap an danh hoac thieu cong 18+
        mockMvc.perform(get("/api/v1/adult/stream/local/" + videoId + "/source.mp4"))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(get("/api/v1/adult/stream/local/" + videoId + "/source.mp4")
                        .header("X-Viewer-Token", viewer.viewerToken()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ADULT_GATE_REQUIRED"));

        mockMvc.perform(get("/api/v1/adult/stream/local/" + videoId + "/..secret.mp4")
                        .header("X-Viewer-Token", viewer.viewerToken())
                        .header("X-Adult-Gate", viewer.gateToken()))
                .andExpect(status().isBadRequest());

        // 6. Lay playback info -> tra URL co streamToken, phat duoc qua ca /stream/local va /stream/{token}/...
        MvcResult playRes = mockMvc.perform(get("/api/v1/adult/videos/" + slug + "/playback")
                        .header("X-Viewer-Token", viewer.viewerToken())
                        .header("X-Adult-Gate", viewer.gateToken()))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode playData = objectMapper.readTree(playRes.getResponse().getContentAsString()).path("data");
        String streamToken = playData.path("streamToken").asText();
        String hlsUrl = playData.path("hlsUrl").asText();
        String posterUrl = playData.path("posterUrl").asText();
        assertTrue(hlsUrl.startsWith("/api/v1/adult/stream/local/" + videoId + "/source.mp4?token="));
        assertTrue(posterUrl.startsWith("/api/v1/adult/stream/local/" + videoId + "/poster.png?token="));

        // Phat qua ?token=
        MvcResult streamLocalRes = mockMvc.perform(get(hlsUrl))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", containsString("video/mp4")))
                .andReturn();
        assertArrayEquals(videoBytes, streamLocalRes.getResponse().getContentAsByteArray());

        MvcResult posterLocalRes = mockMvc.perform(get(posterUrl))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", containsString("image/png")))
                .andReturn();
        assertArrayEquals(posterBytes, posterLocalRes.getResponse().getContentAsByteArray());

        // Phat qua cookie cong 18+ + X-Viewer-Token (khong can ?token=)
        MvcResult cookieStreamRes = mockMvc.perform(get("/api/v1/adult/stream/local/" + videoId + "/source.mp4")
                        .header("X-Viewer-Token", viewer.viewerToken())
                        .cookie(new Cookie(AdultGateService.GATE_COOKIE, viewer.gateToken())))
                .andExpect(status().isOk())
                .andReturn();
        assertArrayEquals(videoBytes, cookieStreamRes.getResponse().getContentAsByteArray());

        // Phat qua /api/v1/adult/stream/{token}/source.mp4 va /poster.jpg (fallback local)
        MvcResult tokenAssetRes = mockMvc.perform(get("/api/v1/adult/stream/" + streamToken + "/source.mp4"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", containsString("video/mp4")))
                .andReturn();
        assertArrayEquals(videoBytes, tokenAssetRes.getResponse().getContentAsByteArray());

        MvcResult tokenPosterRes = mockMvc.perform(get("/api/v1/adult/stream/" + streamToken + "/poster.jpg"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", containsString("image/png")))
                .andReturn();
        assertArrayEquals(posterBytes, tokenPosterRes.getResponse().getContentAsByteArray());

        // Token cua video khac khong duoc doc video nay
        String otherVideoToken = playbackService.mintStreamToken(videoId + 999, viewer.userId(), "user", 300);
        mockMvc.perform(get("/api/v1/adult/stream/local/" + videoId + "/source.mp4")
                        .param("token", otherVideoToken))
                .andExpect(status().isForbidden());

        // 7. Tuong thich multipart gui toi /api/v1/admin/v2/adult/videos voi autoPublish=false -> PENDING_REVIEW (bi chan khi stream user)
        MvcResult draftUploadRes = mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos")
                        .file(new MockMultipartFile("video", "clip.webm", "video/webm", videoBytes))
                        .param("type", "REELS")
                        .param("title", "Draft Reel")
                        .param("categorySlug", "reels")
                        .param("autoPublish", "false")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PENDING_REVIEW"))
                .andReturn();
        long draftId = objectMapper.readTree(draftUploadRes.getResponse().getContentAsString())
                .path("data").path("id").asLong();

        mockMvc.perform(get("/api/v1/adult/stream/local/" + draftId + "/source.webm")
                        .header("X-Viewer-Token", viewer.viewerToken())
                        .header("X-Adult-Gate", viewer.gateToken()))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("VIDEO_UNAVAILABLE"));
    }

    @Test
    void unitUploadAdminVideoWithR2AndInfraEnabledEnqueuesJob(@TempDir Path dir) throws Exception {
        Map<String, byte[]> r2Objects = new ConcurrentHashMap<>();
        HttpServer mockR2 = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        int port = mockR2.getAddress().getPort();
        mockR2.createContext("/", exchange -> handleMockR2Put(exchange, r2Objects));
        mockR2.start();
        try {
            AdultProperties props = new AdultProperties(
                    true,
                    "secret-key-32-chars-minimum-12345",
                    "kyc-key-32-chars-minimum-12345678",
                    "worker-secret",
                    "/phimhay",
                    AdultProperties.Postgres.defaults(),
                    AdultProperties.Redis.defaults(),
                    new AdultProperties.R2(
                            "http://127.0.0.1:" + port,
                            "helloworld",
                            "https://cdn.example.test",
                            "ak",
                            "sk",
                            "adult-private",
                            "adult-kyc",
                            "adult-public",
                            "jpg",
                            2,
                            1080
                    )
            );
            AdultWarehouseStore isolatedStore = new AdultWarehouseStore(dir.resolve("adult-warehouse.json"), objectMapper);
            R2S3Client r2Client = new R2S3Client(props, null, HttpClient.newHttpClient(), false);
            AdultModerationService mod = new AdultModerationService(
                    isolatedStore, props, r2Client, objectMapper, null, null, null, null);

            byte[] videoData = "r2-upload-mp4-bytes".getBytes(StandardCharsets.UTF_8);
            byte[] posterData = samplePngBytes();
            AdultVideoRecord rec = mod.uploadAdminVideo(
                    "MOVIE_18",
                    "R2 Admin Movie",
                    "Mo ta",
                    "phim-18",
                    "hot, hd",
                    false,
                    new MockMultipartFile("video", "movie.mp4", "video/mp4", videoData),
                    new MockMultipartFile("poster", "poster.png", "image/png", posterData),
                    "admin-boss"
            );

            assertEquals("QUEUED", rec.status());
            assertTrue(r2Objects.containsKey(rec.rawKey()));
            assertArrayEquals(videoData, r2Objects.get(rec.rawKey()));
            assertTrue(r2Objects.containsKey("adult-private/posters/" + rec.id() + "/poster.png"));
            assertEquals(1, isolatedStore.listJobsForVideo(rec.id()).size());
            assertEquals("QUEUED", isolatedStore.listJobsForVideo(rec.id()).get(0).status());
        } finally {
            mockR2.stop(0);
        }
    }

    // ------------------------------------------------------------------ Helpers

    private record UserSession(String userId, String viewerToken, String gateToken) {}

    private UserSession registerAndUnlockGate(String email, String name, String dob) throws Exception {
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email, "password", "pass1234", "name", name, "dob", dob))))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode regData = objectMapper.readTree(regRes.getResponse().getContentAsString()).path("data");
        String userId = regData.path("user").path("id").asText();
        String viewerToken = regData.path("token").asText();

        MvcResult gateRes = mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selfDeclaredAdult\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String gateToken = objectMapper.readTree(gateRes.getResponse().getContentAsString())
                .path("data").path("gateToken").asText();
        return new UserSession(userId, viewerToken, gateToken);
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
                            .content("{\"username\":\"adultuploadroot\",\"password\":\"RootPassword123\",\"displayName\":\"Root\"}"))
                    .andExpect(status().isOk())
                    .andReturn();
            return objectMapper.readTree(setupRes.getResponse().getContentAsString())
                    .path("data").path("sessionToken").asText();
        }
        MvcResult loginRes = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"adultuploadroot\",\"password\":\"RootPassword123\"}"))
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
                        .content("{\"username\":\"%s\",\"password\":\"%s\"}".formatted(user, pass)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }

    private static byte[] samplePngBytes() {
        return new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 'I', 'H', 'D', 'R'};
    }

    private static void handleMockR2Put(HttpExchange exchange, Map<String, byte[]> r2Objects) throws IOException {
        String rawPath = exchange.getRequestURI().getRawPath();
        byte[] body = exchange.getRequestBody().readAllBytes();
        String key = rawPath.startsWith("/helloworld/")
                ? URLDecoder.decode(rawPath.substring("/helloworld/".length()), StandardCharsets.UTF_8)
                : rawPath;
        if ("PUT".equals(exchange.getRequestMethod())) {
            r2Objects.put(key, body);
            exchange.getResponseHeaders().add("ETag", "\"mock-etag\"");
            exchange.sendResponseHeaders(200, -1);
            exchange.close();
            return;
        }
        exchange.sendResponseHeaders(404, -1);
        exchange.close();
    }
}
