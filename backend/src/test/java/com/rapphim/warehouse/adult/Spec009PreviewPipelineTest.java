package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.worker.AdultWorkerService;
import com.rapphim.warehouse.adult.worker.AdultWorkerService.WorkerCompleteInput;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.SettingsService;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ThemeStylingConfig;
import com.rapphim.warehouse.service.admin.AdminStudioService;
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
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Spec 009 Track A: PREVIEW_ONLY job pipeline, regenerate/bulk/upload/backfill,
 * skip-m3u8 guard, R2 Cache-Control immutable, PublicAdultConfig, AdminStudio previewMobilePopupMode
 * va AdultDiscoveryService an previewUrl khi QUEUED/PROCESSING/FAILED/PRIVATE_AGE_18.
 */
@SpringBootTest
@AutoConfigureMockMvc
class Spec009PreviewPipelineTest {

    private static final String TEST_BUCKET = "helloworld";
    private static HttpServer mockR2Server;
    private static int mockR2Port;
    private static final Map<String, byte[]> r2Objects = new ConcurrentHashMap<>();
    private static final Map<String, String> r2CacheControlHeaders = new ConcurrentHashMap<>();

    @TempDir
    static Path webTempDir;

    @BeforeAll
    static void startMockR2() throws IOException {
        mockR2Server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockR2Port = mockR2Server.getAddress().getPort();
        mockR2Server.createContext("/", Spec009PreviewPipelineTest::handleMockR2);
        mockR2Server.start();
    }

    @AfterAll
    static void stopMockR2() {
        if (mockR2Server != null) {
            mockR2Server.stop(0);
        }
    }

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> webTempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        registry.add("rapphim.adult.gate-secret", () -> "test-spec009-adult-gate-secret-32!!");
        registry.add("rapphim.adult.worker-shared-secret", () -> "test-spec009-worker-hmac-secret-32!!");
        registry.add("rapphim.adult.r2.endpoint", () -> "http://127.0.0.1:" + mockR2Port);
        registry.add("rapphim.adult.r2.bucket", () -> TEST_BUCKET);
        registry.add("rapphim.adult.r2.public-domain", () -> "https://cdn.spec009.test");
        registry.add("rapphim.adult.r2.access-key-id", () -> "test-ak");
        registry.add("rapphim.adult.r2.secret-access-key", () -> "test-sk");
    }

    @TestConfiguration
    static class LoopbackR2Config {
        @Bean
        @Primary
        R2S3Client testR2Client(AdultProperties props, ObjectProvider<SettingsService> settings) {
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
    private AdultWorkerService workerService;

    @Autowired
    private AdultDiscoveryService discoveryService;

    @Autowired
    private AdultR2SyncService r2SyncService;

    @Test
    void adminEndpointsRegenerateBulkUploadBackfillAndPreviewOnlyLifecycle() throws Exception {
        r2Objects.clear();
        r2CacheControlHeaders.clear();

        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null,
                true, true, "viewport", true, 300, 500, 4, 480, false, true, false, true, true
        ));

        String session = ensureRootSession();
        String now = Instant.now().toString();

        // Seed 4 video: 1 co rawKey, 1 chi co .m3u8 (de test skip-m3u8), 1 khong co nguon, 1 PRIVATE_AGE_18
        record SeedIds(long rawVid, long m3u8Vid, long emptyVid, long privVid) {}
        SeedIds ids = store.write(m -> {
            long id1 = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    id1, "spec009-raw-" + id1, "MOVIE_18", "Raw Video", "", "phim-18", List.of(),
                    "u1", "admin_upload", "PUBLISHED", 120, 1280, 720, "horizontal", 1024L, null,
                    "adult-private/raw/phim18/" + id1 + "_tok/src.mp4", "", "adult-public/phim18/spec009-raw/",
                    "https://cdn.spec009.test/poster1.jpg", "", "", "https://cdn.spec009.test/raw/index.m3u8",
                    true, List.of(), 1, "tok", "", false,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, now, now, now, List.of(), "PUBLIC",
                    "NONE", 0, null, ""
            ));
            long id2 = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    id2, "spec009-m3u8-" + id2, "MOVIE_18", "M3U8 Only Video", "", "phim-18", List.of(),
                    "r2-sync", "r2_sync", "PUBLISHED", 120, 1280, 720, "horizontal", 0L, null,
                    "", "", "Phim18/spec009-m3u8/",
                    "https://cdn.spec009.test/poster2.jpg", "", "", "https://1.1.1.1/m3u8/index.m3u8",
                    true, List.of(), 1, "", "", false,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, now, now, now, List.of(), "PUBLIC",
                    "NONE", 0, null, ""
            ));
            long id3 = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    id3, "spec009-empty-" + id3, "REELS", "No Source", "", "reels", List.of(),
                    "u1", "admin_upload", "DRAFT", 0, 0, 0, "horizontal", 0L, null,
                    "", "", "", "", "", "", "",
                    false, List.of(), 0, "", "", false,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, null, now, now, List.of(), "PUBLIC",
                    "NONE", 0, null, ""
            ));
            long id4 = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    id4, "spec009-priv-" + id4, "REELS", "Private 18", "", "reels", List.of(),
                    "u1", "user_upload", "PUBLISHED", 60, 720, 1280, "vertical", 1024L, null,
                    "", "", "", "https://cdn.spec009.test/p4.jpg", "",
                    "https://cdn.spec009.test/previews/" + id4 + "/abc123.mp4",
                    "https://cdn.spec009.test/priv/index.m3u8",
                    true, List.of(), 1, "tok4", "", false,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, now, now, now, List.of(), "PRIVATE_AGE_18",
                    "READY", 4000, now, ""
            ));
            return new SeedIds(id1, id2, id3, id4);
        });

        // 1. Backfill khi adultPreviewGenerateFromM3u8 = false -> bo qua m3u8-only, chi enqueue rawVid
        mockMvc.perform(post("/api/v1/admin/v2/adult/previews/backfill")
                        .header("X-Admin-Session", session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"limit\":20}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enqueuedCount").value(1))
                .andExpect(jsonPath("$.data.skippedM3u8Count").value(1))
                .andExpect(jsonPath("$.data.skippedNoSourceCount").value(1));

        mockMvc.perform(get("/api/v1/admin/v2/adult/previews/backfill/status")
                        .header("X-Admin-Session", session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enqueuedCount").value(1));

        mockMvc.perform(post("/api/v1/admin/v2/adult/previews/backfill/stop")
                        .header("X-Admin-Session", session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.stopRequested").value(true));

        assertEquals("QUEUED", store.findVideoById(ids.rawVid()).orElseThrow().previewStatus());

        // Discovery khong duoc phat previewUrl khi video dang QUEUED hoac PRIVATE_AGE_18
        var catBeforeComplete = discoveryService.catalog(null, null, "new", null, null, 20);
        var rawViewQueued = catBeforeComplete.items().stream()
                .filter(v -> v.id() == ids.rawVid()).findFirst().orElseThrow();
        assertEquals("", rawViewQueued.previewUrl());
        assertEquals("QUEUED", rawViewQueued.previewStatus());

        var privView = catBeforeComplete.items().stream()
                .filter(v -> v.id() == ids.privVid()).findFirst().orElseThrow();
        assertEquals("", privView.previewUrl());

        // 2. Worker claim job PREVIEW_ONLY & complete -> giu nguyen status PUBLISHED, cap nhat previewUrl & previewStatus=READY
        var claimed1 = workerService.claimNextJob("preview-worker-1").orElseThrow();
        assertEquals("PREVIEW_ONLY", claimed1.jobKind());
        assertEquals(4, claimed1.previewDurationSec());
        assertEquals(480, claimed1.previewMaxWidth());
        assertTrue(claimed1.previewGenerateWebm());
        assertEquals("PROCESSING", store.findVideoById(ids.rawVid()).orElseThrow().previewStatus());
        assertEquals("PUBLISHED", store.findVideoById(ids.rawVid()).orElseThrow().status());

        AdultVideoRecord completedRaw = workerService.completeJob(claimed1.jobId(), new WorkerCompleteInput(
                "", 120, 1280, 720, "horizontal", "",
                "previews/" + ids.rawVid() + "/0123456789ab.mp4",
                "", List.of(), 0,
                4000,
                "previews/" + ids.rawVid() + "/0123456789ab.webm"
        ));
        assertEquals("PUBLISHED", completedRaw.status());
        assertEquals("READY", completedRaw.previewStatus());
        assertEquals(4000, completedRaw.previewDurationMs());
        assertEquals("https://cdn.spec009.test/previews/" + ids.rawVid() + "/0123456789ab.mp4", completedRaw.previewUrl());
        assertEquals("https://cdn.spec009.test/previews/" + ids.rawVid() + "/0123456789ab.webm", completedRaw.previewWebmUrl());

        // 3. Bat adultPreviewGenerateFromM3u8 = true -> backfill se lay m3u8Vid; test fail 3x -> previewStatus=FAILED nhung status van PUBLISHED
        settingsService.updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                true, null, null
        ));
        mockMvc.perform(post("/api/v1/admin/v2/adult/previews/backfill")
                        .header("X-Admin-Session", session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"limit\":20}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enqueuedCount").value(1))
                .andExpect(jsonPath("$.data.skippedM3u8Count").value(0));

        for (int attempt = 1; attempt <= 3; attempt++) {
            var claimedM3u8 = workerService.claimNextJob("preview-worker-1").orElseThrow();
            assertEquals("PREVIEW_ONLY", claimedM3u8.jobKind());
            assertEquals("https://1.1.1.1/m3u8/index.m3u8", claimedM3u8.sourceUrl());
            AdultTranscodeJobRecord failedJob = workerService.failJob(claimedM3u8.jobId(), "ffmpeg m3u8 error");
            if (attempt < 3) {
                assertEquals("QUEUED", failedJob.status());
                assertEquals("QUEUED", store.findVideoById(ids.m3u8Vid()).orElseThrow().previewStatus());
            } else {
                assertEquals("FAILED", failedJob.status());
                assertEquals("FAILED", store.findVideoById(ids.m3u8Vid()).orElseThrow().previewStatus());
                assertEquals("PUBLISHED", store.findVideoById(ids.m3u8Vid()).orElseThrow().status());
            }
        }

        // Video previewStatus=FAILED khong phat previewUrl trong discovery
        var catAfterFail = discoveryService.catalog(null, null, "new", null, null, 20);
        var failedM3u8View = catAfterFail.items().stream()
                .filter(v -> v.id() == ids.m3u8Vid()).findFirst().orElseThrow();
        assertEquals("", failedM3u8View.previewUrl());
        assertEquals("FAILED", failedM3u8View.previewStatus());

        // 4. Regenerate single & Bulk Regenerate
        mockMvc.perform(post("/api/v1/admin/v2/adult/videos/" + ids.m3u8Vid() + "/preview/regenerate")
                        .header("X-Admin-Session", session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.jobKind").value("PREVIEW_ONLY"))
                .andExpect(jsonPath("$.data.status").value("QUEUED"));
        assertEquals("QUEUED", store.findVideoById(ids.m3u8Vid()).orElseThrow().previewStatus());

        mockMvc.perform(post("/api/v1/admin/v2/adult/videos/preview/bulk-regenerate")
                        .header("X-Admin-Session", session)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"videoIds\":[" + ids.rawVid() + "," + ids.emptyVid() + ",999999]}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.queuedCount").value(1))
                .andExpect(jsonPath("$.data.skippedCount").value(2));

        // 5. Upload thu cong clip MP4 <= 5MB: kiem tra magic bytes, Cache-Control immutable, key previews/{id}/{hash12}.mp4
        byte[] fakeInvalidBytes = "not-an-mp4-clip".getBytes(StandardCharsets.UTF_8);
        mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos/" + ids.m3u8Vid() + "/preview/upload")
                        .file(new MockMultipartFile("file", "bad.mp4", "video/mp4", fakeInvalidBytes))
                        .header("X-Admin-Session", session))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_FILE_TYPE"));

        byte[] validMp4 = new byte[]{
                0x00, 0x00, 0x00, 0x18, 'f', 't', 'y', 'p', 'm', 'p', '4', '2',
                0x00, 0x00, 0x00, 0x00, 'm', 'p', '4', '2', 'i', 's', 'o', 'm'
        };
        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/admin/v2/adult/videos/" + ids.m3u8Vid() + "/preview/upload")
                        .file(new MockMultipartFile("file", "clip.mp4", "video/mp4", validMp4))
                        .header("X-Admin-Session", session))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.previewStatus").value("READY"))
                .andReturn();

        String uploadedUrl = objectMapper.readTree(uploadRes.getResponse().getContentAsString())
                .path("data").path("previewUrl").asText();
        assertTrue(uploadedUrl.startsWith("https://cdn.spec009.test/previews/" + ids.m3u8Vid() + "/"));
        assertTrue(uploadedUrl.endsWith(".mp4"));
        String uploadedKey = uploadedUrl.substring("https://cdn.spec009.test/".length());
        assertArrayEquals(validMp4, r2Objects.get(uploadedKey));
        assertEquals("public, max-age=31536000, immutable", r2CacheControlHeaders.get(uploadedKey));

        // 6. R2 Sync phat hien preview.mp4 & preview.webm
        r2Objects.clear();
        r2Objects.put("Phim18/synced-with-preview/index.m3u8", "#EXTM3U\n#EXT-X-ENDLIST\n".getBytes(StandardCharsets.UTF_8));
        r2Objects.put("Phim18/synced-with-preview/preview.mp4", validMp4);
        r2Objects.put("Phim18/synced-with-preview/preview.webm", new byte[]{0x1A, 0x45, (byte) 0xDF, (byte) 0xA3, 1, 2, 3, 4});
        var syncStatus = r2SyncService.scanNow("test-admin", List.of("Phim18/"), true);
        assertEquals("ok", syncStatus.lastStatus());
        AdultVideoRecord syncedVideo = store.findVideoBySlug("synced-with-preview").orElseThrow();
        assertEquals("READY", syncedVideo.previewStatus());
        assertEquals("https://cdn.spec009.test/Phim18/synced-with-preview/preview.mp4", syncedVideo.previewUrl());
        assertEquals("https://cdn.spec009.test/Phim18/synced-with-preview/preview.webm", syncedVideo.previewWebmUrl());
    }

    @Test
    void publicConfigAndAdminStudioPreviewMobilePopupMode(@TempDir Path dir) throws Exception {
        // 1. PublicAdultConfigController endpoint khong lo bi mat va co du 8 co preview
        mockMvc.perform(get("/api/v1/adult/public-config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.adultPreviewEnabled").isBoolean())
                .andExpect(jsonPath("$.data.adultPreviewMobileMode").value("glide"))
                .andExpect(jsonPath("$.data.adultPreviewHoverDelayMs").value(160))
                .andExpect(jsonPath("$.data.adultPreviewLongPressMs").value(120))
                .andExpect(jsonPath("$.data.adultPreviewDurationSec").value(4))
                .andExpect(jsonPath("$.data.adultPreviewProgressBar").value(true))
                .andExpect(jsonPath("$.data.adultPreviewGenerateFromM3u8").doesNotExist())
                .andExpect(jsonPath("$.data.gateSecret").doesNotExist());

        AdultProperties adultProps = AdultProperties.defaults();
        AdultSettingsService isolatedSettings = new AdultSettingsService(
                dir.resolve("adult-settings.json"), objectMapper, adultProps);
        isolatedSettings.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null,
                true, false, "longpress", true, 420, 680, 5, 640, true, true, true, false, false
        ));
        var pubCfg = isolatedSettings.publicConfig();
        assertTrue(pubCfg.adultPreviewEnabled());
        assertFalse(pubCfg.adultPreviewDesktopEnabled());
        assertEquals("longpress", pubCfg.adultPreviewMobileMode());
        assertTrue(pubCfg.adultPreviewTvEnabled());
        assertEquals(420, pubCfg.adultPreviewHoverDelayMs());
        assertEquals(680, pubCfg.adultPreviewLongPressMs());
        assertEquals(5, pubCfg.adultPreviewDurationSec());
        assertFalse(pubCfg.adultPreviewProgressBar());

        assertThrows(IllegalArgumentException.class, () -> isolatedSettings.updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null,
                null, null, "invalid_mode", null, null, null, null, null, null, null, null, null, null
        )));

        // 2. AdminStudioService luu va sanitize previewMobilePopupMode / previewTvEnabled / previewProgressBar
        AdminProperties adminProps = new AdminProperties(
                null, dir.resolve("custom-sources.json").toString(), Duration.ofSeconds(5), Duration.ofSeconds(10));
        AdminStudioService studio = new AdminStudioService(adminProps, objectMapper, (com.rapphim.warehouse.service.AdminStateService) null);

        ThemeStylingConfig defaultTheme = studio.publicStudio().theme();
        assertEquals("tap", defaultTheme.previewMobilePopupMode());
        assertTrue(defaultTheme.previewTvEnabled());
        assertTrue(defaultTheme.previewProgressBar());
        assertEquals(300, defaultTheme.previewHoverDelayMs());
        assertEquals(500, defaultTheme.previewLongPressMs());

        ThemeStylingConfig customTheme = new ThemeStylingConfig(
                "dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam", "portrait", 5, 2, true,
                "off", "medium", true, "medium", "heavy", "medium", true,
                "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                true, "medium", "", "", List.of("home"), true, 65, 35, 15, 65,
                false, "", "classic", "", "", "", "", "",
                true, true, true, 350, 600, "longpress", false, false
        );
        StudioConfig base = StudioConfig.defaults();
        studio.saveDraft(new StudioConfig(base.hero(), base.sections(), customTheme, base.navFooter()));
        var published = studio.publishDraft("spec009", "admin").published();
        assertEquals("longpress", published.theme().previewMobilePopupMode());
        assertFalse(published.theme().previewTvEnabled());
        assertFalse(published.theme().previewProgressBar());

        // Mode khong hop le duoc sanitize ve "tap"
        ThemeStylingConfig invalidPopupMode = ThemeStylingConfig.sanitize(new ThemeStylingConfig(
                "dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam", "portrait", 5, 2, true,
                "off", "medium", true, "medium", "heavy", "medium", true,
                "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                true, "medium", "", "", List.of("home"), true, 65, 35, 15, 65,
                false, "", "classic", "", "", "", "", "",
                true, true, true, 350, 600, "bogus", true, true
        ));
        assertEquals("tap", invalidPopupMode.previewMobilePopupMode());
    }

    private String ensureRootSession() throws Exception {
        MvcResult st = mockMvc.perform(get("/api/v1/admin/auth/status"))
                .andExpect(status().isOk())
                .andReturn();
        boolean needsSetup = objectMapper.readTree(st.getResponse().getContentAsString())
                .path("data").path("needsSetup").asBoolean();
        if (needsSetup) {
            MvcResult setup = mockMvc.perform(post("/api/v1/admin/auth/setup")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"username":"root009","password":"RootPassword123","displayName":"Root 009"}
                                    """))
                    .andExpect(status().isOk())
                    .andReturn();
            return objectMapper.readTree(setup.getResponse().getContentAsString())
                    .path("data").path("sessionToken").asText();
        }
        MvcResult login = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"root009","password":"RootPassword123"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(login.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }

    private static void handleMockR2(HttpExchange ex) throws IOException {
        String method = ex.getRequestMethod();
        String path = ex.getRequestURI().getPath();
        String query = ex.getRequestURI().getRawQuery();
        String bucketPrefix = "/" + TEST_BUCKET;
        String key = path.startsWith(bucketPrefix + "/")
                ? path.substring((bucketPrefix + "/").length())
                : (path.startsWith("/") ? path.substring(1) : path);

        if ("PUT".equalsIgnoreCase(method)) {
            byte[] body = ex.getRequestBody().readAllBytes();
            r2Objects.put(key, body);
            String cc = ex.getRequestHeaders().getFirst("Cache-Control");
            if (cc != null) {
                r2CacheControlHeaders.put(key, cc);
            }
            ex.getResponseHeaders().set("ETag", "\"etag-mock\"");
            ex.sendResponseHeaders(200, 0);
            ex.close();
            return;
        }
        if ("GET".equalsIgnoreCase(method) && query != null && query.contains("list-type=2")) {
            String prefix = extractQueryParam(query, "prefix");
            String delimiter = extractQueryParam(query, "delimiter");
            StringBuilder xml = new StringBuilder("<ListBucketResult><IsTruncated>false</IsTruncated>");
            if ("/".equals(delimiter)) {
                java.util.Set<String> common = new java.util.LinkedHashSet<>();
                for (String k : r2Objects.keySet()) {
                    if (!k.startsWith(prefix)) continue;
                    String rest = k.substring(prefix.length());
                    int slash = rest.indexOf('/');
                    if (slash >= 0) {
                        common.add(prefix + rest.substring(0, slash + 1));
                    } else {
                        xml.append("<Contents><Key>").append(k).append("</Key><Size>")
                                .append(r2Objects.get(k).length)
                                .append("</Size><ETag>\"e1\"</ETag><LastModified>2026-12-18T00:00:00Z</LastModified></Contents>");
                    }
                }
                for (String cp : common) {
                    xml.append("<CommonPrefixes><Prefix>").append(cp).append("</Prefix></CommonPrefixes>");
                }
            }
            xml.append("</ListBucketResult>");
            byte[] bytes = xml.toString().getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "application/xml");
            ex.sendResponseHeaders(200, bytes.length);
            try (OutputStream os = ex.getResponseBody()) {
                os.write(bytes);
            }
            return;
        }
        byte[] data = r2Objects.get(key);
        if (data == null) {
            ex.sendResponseHeaders(404, 0);
            ex.close();
            return;
        }
        ex.sendResponseHeaders(200, data.length);
        try (OutputStream os = ex.getResponseBody()) {
            os.write(data);
        }
    }

    private static String extractQueryParam(String rawQuery, String name) {
        if (rawQuery == null) return "";
        for (String pair : rawQuery.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && name.equals(pair.substring(0, eq))) {
                return java.net.URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
            }
        }
        return "";
    }
}
