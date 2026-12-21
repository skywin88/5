package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.uploader.AdultUploaderService;
import com.rapphim.warehouse.adult.worker.AdultWorkerAuthService;
import com.rapphim.warehouse.adult.worker.AdultWorkerService;
import com.rapphim.warehouse.service.SettingsService;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Primary;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoSpyBean;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Method;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.doNothing;
import static org.mockito.Mockito.doReturn;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu tich hop Phase 2 & 3 /phim18: KYC OTP + AES-256-GCM + RBAC compliance,
 * upload pipeline + chan Hentai cho uploader, worker HMAC + fail 3x + stale reaper,
 * duyet xuat ban xoa rawKey tren mock R2, go khan cap, thu hoi va quet dong bo R2.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdultUploadWorkerAndModerationTest {

    private static final String TEST_KYC_KEY = "test-adult-kyc-encryption-key-32-bytes!";
    private static final String TEST_WORKER_SECRET = "test-worker-hmac-secret-32-bytes!!";
    private static final String TEST_BUCKET = "helloworld";

    private static HttpServer mockR2Server;
    private static int mockR2Port;
    private static final Map<String, byte[]> r2Objects = new ConcurrentHashMap<>();

    @TempDir
    static Path webTempDir;

    @BeforeAll
    static void startMockR2() throws IOException {
        mockR2Server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mockR2Port = mockR2Server.getAddress().getPort();
        mockR2Server.createContext("/", AdultUploadWorkerAndModerationTest::handleMockR2);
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
        registry.add("rapphim.adult.gate-secret", () -> "test-phase23-adult-gate-secret-32!!");
        registry.add("rapphim.adult.kyc-encryption-key", () -> TEST_KYC_KEY);
        registry.add("rapphim.adult.worker-shared-secret", () -> TEST_WORKER_SECRET);
        registry.add("rapphim.adult.r2.endpoint", () -> "http://127.0.0.1:" + mockR2Port);
        registry.add("rapphim.adult.r2.bucket", () -> TEST_BUCKET);
        registry.add("rapphim.adult.r2.public-domain", () -> "https://cdn.example.test");
        registry.add("rapphim.adult.r2.access-key-id", () -> "test-access-key");
        registry.add("rapphim.adult.r2.secret-access-key", () -> "test-secret-key");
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
    private AdultSettingsService adultSettingsService;

    @Autowired
    private AdultWorkerService workerService;

    @MockitoSpyBean
    private AdminOpsService adminOpsService;

    @Test
    void unitFailClosedKycKeyMagicBytesStoreSeedStaleReaperAndR2CronSchedule(@TempDir Path dir) throws Exception {
        // 1. Seed dung 6 danh muc mac dinh
        AdultWarehouseStore isolatedStore = new AdultWarehouseStore(dir.resolve("adult-warehouse.json"), objectMapper);
        List<String> slugs = isolatedStore.listCategories(true, true).stream()
                .map(AdultCategoryRecord::slug)
                .toList();
        assertEquals(List.of("reels", "phim-18", "hentai", "ai-18", "chau-au", "nhat-han"), slugs);

        // 2. Dang ky uploader khong con yeu cau file CCCD/selfie hay ADULT_KYC_ENCRYPTION_KEY (Spec 008)
        AdultProperties missingKeyProps = AdultProperties.defaults();
        AdultSettingsService isolatedSettings = new AdultSettingsService(
                dir.resolve("adult-settings.json"), objectMapper, missingKeyProps);
        R2S3Client offlineR2 = new R2S3Client(missingKeyProps, null, HttpClient.newHttpClient(), false);
        AdultUploaderService noCccdUploader = new AdultUploaderService(
                isolatedStore, missingKeyProps, isolatedSettings, offlineR2, adminOpsService);

        UploaderApplicationRecord createdApp = noCccdUploader.apply(
                "u-sec", "User Sec", "sec@example.com", true);
        assertEquals("pending", createdApp.status());
        assertEquals("", createdApp.idDocR2Key());
        assertEquals("", createdApp.selfieR2Key());

        // 3. Stale job reaper reset job PROCESSING > 20 phut ve QUEUED
        String staleAt = Instant.now().minus(25, ChronoUnit.MINUTES).toString();
        AdultTranscodeJobRecord staleJob = isolatedStore.write(m -> {
            long vid = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    vid, "stale-" + vid, "REELS", "Stale", "", "reels", List.of(),
                    "u-sec", "user_upload", "PROCESSING",
                    0, 0, 0, "horizontal", 1000L, null,
                    "adult-private/raw/reels/1_t/a.mp4", "adult-private/hls/reels/stale-1_t/", "",
                    "", "", "", "", false, List.of(), 0, "t", "u", true,
                    true, true, true, true, "", "", "", 0L, 0L, 0L, 0L, null, staleAt, staleAt
            ));
            long jid = m.nextJobId++;
            AdultTranscodeJobRecord j = new AdultTranscodeJobRecord(
                    jid, vid, "adult-private/raw/reels/1_t/a.mp4", "adult-private/hls/reels/stale-1_t/",
                    "PROCESSING", 0, "dead-worker", "", staleAt, null, staleAt, staleAt
            );
            m.jobs.add(j);
            return j;
        });

        AdultWorkerService isolatedWorker = new AdultWorkerService(isolatedStore, isolatedSettings, null);
        int reaped = isolatedWorker.reapStaleJobs(Instant.now().minus(AdultWorkerService.STALE_PROCESSING_AGE));
        assertEquals(1, reaped);
        assertEquals("QUEUED", isolatedStore.findJobById(staleJob.id()).orElseThrow().status());
        assertEquals("QUEUED", isolatedStore.findVideoById(staleJob.videoId()).orElseThrow().status());

        // 4. Kiem tra @Scheduled tick 1 phut cua AdultR2SyncService (doc lich dong trong RAM) (Spec 008)
        Method cronMethod = AdultR2SyncService.class.getMethod("scheduledHourlyScan");
        Scheduled scheduled = cronMethod.getAnnotation(Scheduled.class);
        assertNotNull(scheduled);
        assertEquals("0 * * * * *", scheduled.cron());
        assertEquals("Asia/Ho_Chi_Minh", scheduled.zone());
    }

    @Test
    void endToEndKycUploadWorkerModerationEmergencyTakedownAndR2Sync() throws Exception {
        r2Objects.clear();

        // Bat /phim18
        adultSettingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null, null, null, null, null,
                "manual_all", null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null
        ));

        String rootSession = ensureRootSession();
        String complianceSession = createAndLoginStaff(rootSession, "comp_p2", "Compliance", "compliance", "CompPass123");
        String contentAdminSession = createAndLoginStaff(rootSession, "cadmin_p2", "Content Admin", "content_admin", "AdminPass123");

        // Tao 2 user qua cong 18+
        UserSession uploaderUser = registerAndUnlockGate("uploader1@example.com", "Uploader One", "1995-04-12");
        UserSession reporterUser = registerAndUnlockGate("reporter1@example.com", "Reporter One", "1994-09-20");

        // Categories mac dinh an hentai
        mockMvc.perform(get("/api/v1/adult/categories")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[?(@.slug=='hentai')]").isEmpty())
                .andExpect(jsonPath("$.data[?(@.slug=='reels')]").isNotEmpty());

        // ------------------------------------------------------------------ 1. Dang ky Uploader khong can CCCD/selfie + KYC endpoint tra 410 GONE
        MvcResult applyRes = mockMvc.perform(multipart("/api/v1/adult/uploader/apply")
                        .param("fullName", "Nguyen Van A")
                        .param("email", "uploader1@example.com")
                        .param("agreedTerms", "true")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andReturn();
        long appId = objectMapper.readTree(applyRes.getResponse().getContentAsString())
                .path("data").path("applicationId").asLong();

        var savedApp = store.findApplicationById(appId).orElseThrow();
        assertEquals("", savedApp.idDocR2Key());
        assertEquals("", savedApp.selfieR2Key());
        assertTrue(r2Objects.isEmpty());

        // Cac endpoint xem anh CCCD cu da bi vo hieu hoa -> 410 GONE
        mockMvc.perform(get("/api/v1/admin/v2/adult/uploader-apps/" + appId + "/kyc/id")
                        .header("X-Admin-Session", complianceSession))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("KYC_DISABLED"));

        mockMvc.perform(get("/api/v1/admin/v2/adult/uploader-applications/" + appId + "/kyc/id")
                        .header("X-Admin-Session", complianceSession))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("KYC_DISABLED"));

        mockMvc.perform(get("/api/v1/admin/v2/adult/uploader-apps/" + appId + "/kyc-image")
                        .param("side", "front")
                        .header("X-Admin-Session", complianceSession))
                .andExpect(status().isGone())
                .andExpect(jsonPath("$.code").value("KYC_DISABLED"));

        // ------------------------------------------------------------------ 2. Uploader chan HENTAI, duoc REELS/MOVIE_18
        mockMvc.perform(post("/api/v1/adult/upload/init")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"filename":"clip.mp4","sizeBytes":1048576,"mimeType":"video/mp4","type":"REELS","title":"Chua duyet","categorySlug":"reels"}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("UPLOADER_NOT_APPROVED"));

        // Admin duyet uploader
        mockMvc.perform(post("/api/v1/admin/v2/adult/uploader-apps/" + appId + "/approve")
                        .header("X-Admin-Session", contentAdminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"trusted\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"));

        mockMvc.perform(get("/api/v1/adult/uploader/me")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"))
                .andExpect(jsonPath("$.data.approvedCategories[0]").value("REELS"))
                .andExpect(jsonPath("$.data.approvedCategories[1]").value("MOVIE_18"));

        // Kiem tra alias GET /account/status, PATCH /account/profile, /uploader-apps (termsAccepted), va /videos/presign + upload-local
        mockMvc.perform(get("/api/v1/adult/account/status")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.uploaderStatus").value("approved"))
                .andExpect(jsonPath("$.data.email").value("uploader1@example.com"));

        mockMvc.perform(org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch("/api/v1/adult/account/profile")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"displayName\":\"Uploader Updated\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.displayName").value("Uploader Updated"));

        MvcResult presignRes = mockMvc.perform(post("/api/v1/adult/videos/presign")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"fileName":"local-clip.mp4","fileSizeBytes":1024,"contentType":"video/mp4","type":"REELS","title":"Local Fallback Clip","categorySlug":"reels"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        long localVideoId = objectMapper.readTree(presignRes.getResponse().getContentAsString())
                .path("data").path("videoId").asLong();
        mockMvc.perform(multipart("/api/v1/adult/videos/" + localVideoId + "/upload-local")
                        .file(new MockMultipartFile("file", "local-clip.mp4", "video/mp4", "demo-mp4".getBytes(StandardCharsets.UTF_8)))
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DRAFT"));

        UserSession applicant2 = registerAndUnlockGate("applicant2@example.com", "Applicant Two", "1996-03-11");
        mockMvc.perform(multipart("/api/v1/adult/uploader-apps")
                        .param("fullName", "Applicant Two")
                        .param("email", "applicant2@example.com")
                        .param("termsAccepted", "true")
                        .header("X-Viewer-Token", applicant2.viewerToken())
                        .header("X-Adult-Gate", applicant2.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.uploaderStatus").value("pending"))
                .andExpect(jsonPath("$.data.applicationId").isNumber());

        // Uploader dang HENTAI -> 403 FORBIDDEN_CATEGORY
        mockMvc.perform(post("/api/v1/adult/upload/init")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"filename":"anime.mp4","sizeBytes":1048576,"mimeType":"video/mp4","type":"HENTAI","title":"Forbidden","categorySlug":"hentai"}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN_CATEGORY"));

        // Admin dang HENTAI truc tiep -> 200 PUBLISHED
        mockMvc.perform(post("/api/v1/admin/v2/adult/videos")
                        .header("X-Admin-Session", contentAdminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Admin Hentai Demo","type":"HENTAI","categorySlug":"hentai","hlsMasterUrl":"https://cdn.example.test/hentai/a/index.m3u8"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.type").value("HENTAI"))
                .andExpect(jsonPath("$.data.status").value("PUBLISHED"));

        // Uploader tao REELS hop le
        MvcResult initRes = mockMvc.perform(post("/api/v1/adult/upload/init")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"filename":"my reel.mp4","sizeBytes":2097152,"mimeType":"video/mp4","type":"REELS","title":"Reel So Mot","description":"Mo ta reel","categorySlug":"reels","tags":["hot","new"]}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.presignedPartUrls.length()").value(1))
                .andReturn();
        JsonNode initData = objectMapper.readTree(initRes.getResponse().getContentAsString()).path("data");
        long video1Id = initData.path("videoId").asLong();
        String rawKey1 = initData.path("rawKey").asText();
        r2Objects.put(rawKey1, "fake-mp4-binary".getBytes(StandardCharsets.UTF_8));

        String validSha = "a".repeat(64);
        mockMvc.perform(post("/api/v1/adult/upload/" + video1Id + "/complete")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parts\":[{\"partNumber\":1,\"eTag\":\"etag1\"}],\"sha256\":\"" + validSha + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("DRAFT"));

        // Custom poster duoc giu lai khi worker hoan tat
        mockMvc.perform(multipart("/api/v1/adult/upload/" + video1Id + "/poster")
                        .file(new MockMultipartFile("file", "poster.png", "image/png", samplePngBytes()))
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.customPoster").value(true));

        String customPosterUrl = store.findVideoById(video1Id).orElseThrow().posterUrl();

        // Cam ket thieu 1 field -> 400
        mockMvc.perform(post("/api/v1/adult/upload/" + video1Id + "/declaration")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"consentAdult18\":true,\"consentParticipants\":true,\"consentRights\":true,\"consentTerms\":false}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("CONSENT_REQUIRED"));

        mockMvc.perform(post("/api/v1/adult/upload/" + video1Id + "/declaration")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"consentAdult18\":true,\"consentParticipants\":true,\"consentRights\":true,\"consentTerms\":true}"))
                .andExpect(status().isOk());

        MvcResult submitRes = mockMvc.perform(post("/api/v1/adult/upload/" + video1Id + "/submit")
                        .header("X-Viewer-Token", uploaderUser.viewerToken())
                        .header("X-Adult-Gate", uploaderUser.gateToken()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.video.status").value("QUEUED"))
                .andReturn();
        long job1Id = objectMapper.readTree(submitRes.getResponse().getContentAsString())
                .path("data").path("job").path("id").asLong();

        // ------------------------------------------------------------------ 3. Worker HMAC Auth + Complete + Blocked Hash + Fail 3x
        // Sai chu ky -> 401
        long nowSec = Instant.now().getEpochSecond();
        mockMvc.perform(post("/api/v1/internal/adult/worker/next")
                        .header(AdultWorkerAuthService.HEADER_TIMESTAMP, String.valueOf(nowSec))
                        .header(AdultWorkerAuthService.HEADER_SIGNATURE, "00".repeat(32))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"workerId\":\"w1\"}"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("INVALID_WORKER_SIGNATURE"));

        // Timestamp qua han (>300s) -> 401
        long expiredTs = nowSec - 400;
        String nextBody = "{\"workerId\":\"w1\"}";
        mockMvc.perform(post("/api/v1/internal/adult/worker/next")
                        .header(AdultWorkerAuthService.HEADER_TIMESTAMP, String.valueOf(expiredTs))
                        .header(AdultWorkerAuthService.HEADER_SIGNATURE,
                                AdultWorkerAuthService.signPayload(TEST_WORKER_SECRET, expiredTs, nextBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(nextBody))
                .andExpect(status().isUnauthorized());

        // Hop le -> nhan job 1
        MvcResult nextRes = mockMvc.perform(post("/api/v1/internal/adult/worker/next")
                        .header(AdultWorkerAuthService.HEADER_TIMESTAMP, String.valueOf(nowSec))
                        .header(AdultWorkerAuthService.HEADER_SIGNATURE,
                                AdultWorkerAuthService.signPayload(TEST_WORKER_SECRET, nowSec, nextBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(nextBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.jobId").value(job1Id))
                .andExpect(jsonPath("$.data.videoId").value(video1Id))
                .andExpect(jsonPath("$.data.segmentExt").value("jpg"))
                .andReturn();
        String outputPrefix1 = objectMapper.readTree(nextRes.getResponse().getContentAsString())
                .path("data").path("outputPrefix").asText();

        // Hang doi rong -> 204
        mockMvc.perform(post("/api/v1/internal/adult/worker/next")
                        .header(AdultWorkerAuthService.HEADER_TIMESTAMP, String.valueOf(nowSec))
                        .header(AdultWorkerAuthService.HEADER_SIGNATURE,
                                AdultWorkerAuthService.signPayload(TEST_WORKER_SECRET, nowSec, nextBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(nextBody))
                .andExpect(status().isNoContent());

        // Gia lap HLS do worker day len private R2
        r2Objects.put(outputPrefix1 + "index.m3u8", "#EXTM3U\n#EXTINF:2.0,\nseg000.jpg\n#EXT-X-ENDLIST\n"
                .getBytes(StandardCharsets.UTF_8));
        r2Objects.put(outputPrefix1 + "seg000.jpg", new byte[]{1, 2, 3, 4});

        String completeBody1 = objectMapper.writeValueAsString(Map.of(
                "sha256", validSha,
                "durationSec", 45,
                "width", 720,
                "height", 1280,
                "hlsPrefix", outputPrefix1,
                "previewKey", outputPrefix1 + "preview.mp4",
                "posterKey", outputPrefix1 + "auto-poster.jpg",
                "candidatePosterKeys", List.of(outputPrefix1 + "p1.jpg"),
                "segmentCount", 1
        ));
        mockMvc.perform(post("/api/v1/internal/adult/worker/jobs/" + job1Id + "/complete")
                        .header(AdultWorkerAuthService.HEADER_TIMESTAMP, String.valueOf(nowSec))
                        .header(AdultWorkerAuthService.HEADER_SIGNATURE,
                                AdultWorkerAuthService.signPayload(TEST_WORKER_SECRET, nowSec, completeBody1))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completeBody1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PENDING_REVIEW"))
                .andExpect(jsonPath("$.data.orientation").value("vertical"))
                .andExpect(jsonPath("$.data.posterUrl").value(customPosterUrl));

        // Review playlist ky presigned URL 1 gio cho segment
        mockMvc.perform(get("/api/v1/admin/v2/adult/videos/" + video1Id + "/review-playlist")
                        .header("X-Admin-Session", contentAdminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.expiresInSec").value(3600))
                .andExpect(jsonPath("$.data.playlist").value(containsString("X-Amz-Signature=")));

        // ------------------------------------------------------------------ 4. Admin approve -> adult-public populated & rawKey DELETED
        mockMvc.perform(post("/api/v1/admin/v2/adult/videos/" + video1Id + "/approve")
                        .header("X-Admin-Session", contentAdminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"notes\":\"OK\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("PUBLISHED"));

        String slug1 = store.findVideoById(video1Id).orElseThrow().slug();
        String publicPrefix1 = "adult-public/reels/" + slug1 + "/";
        assertTrue(r2Objects.containsKey(publicPrefix1 + "index.m3u8"));
        assertTrue(r2Objects.containsKey(publicPrefix1 + "seg000.jpg"));
        assertTrue(r2Objects.containsKey(publicPrefix1 + "movie.json"));
        assertFalse(r2Objects.containsKey(rawKey1), "rawKey phai bi xoa ngay sau khi xuat ban");
        assertFalse(r2Objects.containsKey(outputPrefix1 + "index.m3u8"), "private HLS tam phai bi xoa");

        // Blocked SHA-256 -> worker tu dong REJECTED; Fail 3x -> PROCESSING_FAILED
        String badHash = "b".repeat(64);
        mockMvc.perform(post("/api/v1/admin/v2/adult/blocked-hashes")
                        .header("X-Admin-Session", contentAdminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"sha256\":\"" + badHash + "\",\"reason\":\"Ban hash\"}"))
                .andExpect(status().isOk());

        long video2Id = initCompleteDeclareAndSubmit(uploaderUser, "Video Bi Chan Hash", "MOVIE_18", "phim-18", "c".repeat(64));
        var next2 = workerService.claimNextJob("w1").orElseThrow();
        String completeBadBody = objectMapper.writeValueAsString(Map.of(
                "sha256", badHash, "durationSec", 10, "width", 1280, "height", 720,
                "hlsPrefix", next2.outputPrefix(), "previewKey", "", "posterKey", "",
                "candidatePosterKeys", List.of(), "segmentCount", 1
        ));
        mockMvc.perform(post("/api/v1/internal/adult/worker/jobs/" + next2.jobId() + "/complete")
                        .header(AdultWorkerAuthService.HEADER_TIMESTAMP, String.valueOf(nowSec))
                        .header(AdultWorkerAuthService.HEADER_SIGNATURE,
                                AdultWorkerAuthService.signPayload(TEST_WORKER_SECRET, nowSec, completeBadBody))
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(completeBadBody))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("REJECTED"));

        // Fail 3x -> PROCESSING_FAILED
        long video3Id = initCompleteDeclareAndSubmit(uploaderUser, "Video Loi Transcode", "REELS", "reels", "d".repeat(64));
        String failBody = "{\"error\":\"ffmpeg exit code 1\"}";
        for (int attempt = 1; attempt <= 3; attempt++) {
            var claimed = workerService.claimNextJob("w1").orElseThrow();
            mockMvc.perform(post("/api/v1/internal/adult/worker/jobs/" + claimed.jobId() + "/fail")
                            .header(AdultWorkerAuthService.HEADER_TIMESTAMP, String.valueOf(nowSec))
                            .header(AdultWorkerAuthService.HEADER_SIGNATURE,
                                    AdultWorkerAuthService.signPayload(TEST_WORKER_SECRET, nowSec, failBody))
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(failBody))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.status").value(attempt < 3 ? "QUEUED" : "FAILED"));
        }
        assertEquals("PROCESSING_FAILED", store.findVideoById(video3Id).orElseThrow().status());

        // Public takedown request (khong can gate token) + Contact + Report
        mockMvc.perform(post("/api/v1/adult/takedown-requests")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"videoId":%d,"requesterName":"Legal","requesterEmail":"legal@example.com","claimType":"safety","description":"Suspected underage content"}
                                """.formatted(video1Id)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.priority").value("urgent"));

        mockMvc.perform(get("/api/v1/adult/contact"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.signalUrl").value(containsString("signal.group")));

        mockMvc.perform(post("/api/v1/adult/reports")
                        .header("X-Viewer-Token", reporterUser.viewerToken())
                        .header("X-Adult-Gate", reporterUser.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"targetType":"video","targetId":"%d","reasonCode":"abuse","detail":"Report test"}
                                """.formatted(video1Id)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("open"));

        // Emergency takedown video 1 -> xoa public R2, block sha256, thu hoi uploader, ban user & an video khac
        long video4Id = initCompleteDeclareAndSubmit(uploaderUser, "Video Se Bi An", "REELS", "reels", "e".repeat(64));
        mockMvc.perform(post("/api/v1/admin/v2/adult/videos/" + video1Id + "/emergency-takedown")
                        .header("X-Admin-Session", contentAdminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Vi pham khan cap\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.video.status").value("REJECTED"))
                .andExpect(jsonPath("$.data.hashBlocked").value(true))
                .andExpect(jsonPath("$.data.uploaderRevoked").value(true))
                .andExpect(jsonPath("$.data.userBanned").value(true));

        assertFalse(r2Objects.containsKey(publicPrefix1 + "index.m3u8"));
        assertTrue(store.isHashBlocked(validSha));
        assertEquals("HIDDEN", store.findVideoById(video4Id).orElseThrow().status());

        // Test revoke uploader doc lap an toan bo video cua uploader thu 2
        UserSession uploader2 = registerAndUnlockGate("uploader2@example.com", "Uploader Two", "1993-02-02");
        long app2Id = submitAndApproveUploader(uploader2, contentAdminSession, "Tran Van B", "uploader2@example.com");
        long u2VideoId = initCompleteDeclareAndSubmit(uploader2, "U2 Video", "MOVIE_18", "phim-18", "f".repeat(64));
        mockMvc.perform(post("/api/v1/admin/v2/adult/uploader-apps/" + app2Id + "/revoke")
                        .header("X-Admin-Session", contentAdminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"reason\":\"Thu hoi thu nghiem\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("revoked"));
        assertEquals("HIDDEN", store.findVideoById(u2VideoId).orElseThrow().status());

        // R2 Sync Scan (chi quet hentai/, phim18/, reels/, bo qua adult-private/ va bo qua item khong doi)
        r2Objects.put("hentai/r2-demo-hentai/index.m3u8", "#EXTM3U\n".getBytes(StandardCharsets.UTF_8));
        r2Objects.put("hentai/r2-demo-hentai/movie.json",
                "{\"title\":\"R2 Hentai Synced\",\"durationSec\":600}".getBytes(StandardCharsets.UTF_8));
        r2Objects.put("adult-private/secret-folder/index.m3u8", "#EXTM3U\n".getBytes(StandardCharsets.UTF_8));

        mockMvc.perform(post("/api/v1/admin/v2/adult/r2/scan")
                        .header("X-Admin-Session", contentAdminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.lastStatus").value("ok"))
                .andExpect(jsonPath("$.data.importedCount").value(1));

        var syncedVideo = store.findVideoBySlug("r2-demo-hentai").orElseThrow();
        assertEquals("PUBLISHED", syncedVideo.status());
        assertEquals("R2 Hentai Synced", syncedVideo.title());
        assertTrue(store.findVideoBySlug("secret-folder").isEmpty());

        // Lan quet thu 2 khong doi gi -> skippedCount = 1, importedCount = 0
        mockMvc.perform(post("/api/v1/admin/v2/adult/r2/scan")
                        .header("X-Admin-Session", contentAdminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.importedCount").value(0))
                .andExpect(jsonPath("$.data.skippedCount").value(1));
    }

    // ------------------------------------------------------------------ Test Helpers

    private record UserSession(String viewerToken, String gateToken) {}

    private UserSession registerAndUnlockGate(String email, String name, String dob) throws Exception {
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", email, "password", "pass1234", "name", name, "dob", dob))))
                .andExpect(status().isOk())
                .andReturn();
        String viewerToken = objectMapper.readTree(regRes.getResponse().getContentAsString())
                .path("data").path("token").asText();

        MvcResult gateRes = mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selfDeclaredAdult\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String gateToken = objectMapper.readTree(gateRes.getResponse().getContentAsString())
                .path("data").path("gateToken").asText();
        return new UserSession(viewerToken, gateToken);
    }

    private long submitAndApproveUploader(
            UserSession user, String adminSession, String fullName, String email) throws Exception {
        MvcResult applyRes = mockMvc.perform(multipart("/api/v1/adult/uploader/apply")
                        .file(new MockMultipartFile("idDoc", "id.jpg", "image/jpeg", sampleJpegBytes()))
                        .file(new MockMultipartFile("selfie", "self.png", "image/png", samplePngBytes()))
                        .param("fullName", fullName)
                        .param("email", email)
                        .param("agreedTerms", "true")
                        .header("X-Viewer-Token", user.viewerToken())
                        .header("X-Adult-Gate", user.gateToken()))
                .andExpect(status().isOk())
                .andReturn();
        long appId = objectMapper.readTree(applyRes.getResponse().getContentAsString())
                .path("data").path("applicationId").asLong();

        mockMvc.perform(post("/api/v1/admin/v2/adult/uploader-apps/" + appId + "/approve")
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"trusted\":false}"))
                .andExpect(status().isOk());
        return appId;
    }

    private long initCompleteDeclareAndSubmit(
            UserSession user, String title, String type, String cat, String sha256) throws Exception {
        MvcResult initRes = mockMvc.perform(post("/api/v1/adult/upload/init")
                        .header("X-Viewer-Token", user.viewerToken())
                        .header("X-Adult-Gate", user.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "filename", "video.mp4",
                                "sizeBytes", 1024_000,
                                "mimeType", "video/mp4",
                                "type", type,
                                "title", title,
                                "categorySlug", cat
                        ))))
                .andExpect(status().isOk())
                .andReturn();
        long vid = objectMapper.readTree(initRes.getResponse().getContentAsString())
                .path("data").path("videoId").asLong();

        mockMvc.perform(post("/api/v1/adult/upload/" + vid + "/complete")
                        .header("X-Viewer-Token", user.viewerToken())
                        .header("X-Adult-Gate", user.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"parts\":[{\"partNumber\":1,\"eTag\":\"et1\"}],\"sha256\":\"" + sha256 + "\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/adult/upload/" + vid + "/declaration")
                        .header("X-Viewer-Token", user.viewerToken())
                        .header("X-Adult-Gate", user.gateToken())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"consentAdult18\":true,\"consentParticipants\":true,\"consentRights\":true,\"consentTerms\":true}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/adult/upload/" + vid + "/submit")
                        .header("X-Viewer-Token", user.viewerToken())
                        .header("X-Adult-Gate", user.gateToken()))
                .andExpect(status().isOk());
        return vid;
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
                            .content("{\"username\":\"adultroot2\",\"password\":\"RootPassword123\",\"displayName\":\"Root\"}"))
                    .andExpect(status().isOk())
                    .andReturn();
            return objectMapper.readTree(setupRes.getResponse().getContentAsString())
                    .path("data").path("sessionToken").asText();
        }
        MvcResult loginRes = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"username\":\"adultroot2\",\"password\":\"RootPassword123\"}"))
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

    private static String extractOtp(String body) {
        Matcher m = Pattern.compile("\\b(\\d{6})\\b").matcher(body);
        assertTrue(m.find(), "Email phai chua ma OTP 6 chu so");
        return m.group(1);
    }

    private static byte[] sampleJpegBytes() {
        return new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1, 1, 0, 0, 1};
    }

    private static byte[] samplePngBytes() {
        return new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 'I', 'H', 'D', 'R'};
    }

    // ------------------------------------------------------------------ Mock R2 S3 HttpServer

    private static void handleMockR2(HttpExchange exchange) throws IOException {
        String method = exchange.getRequestMethod();
        String rawPath = exchange.getRequestURI().getRawPath();
        String query = exchange.getRequestURI().getRawQuery();
        byte[] reqBody = exchange.getRequestBody().readAllBytes();

        String bucketPrefix = "/" + TEST_BUCKET;
        String key = "";
        if (rawPath.startsWith(bucketPrefix + "/")) {
            key = URLDecoder.decode(rawPath.substring(bucketPrefix.length() + 1), StandardCharsets.UTF_8);
        }

        if ("GET".equals(method) && query != null && query.contains("list-type=2")) {
            String prefix = extractQueryParam(query, "prefix");
            String delimiter = extractQueryParam(query, "delimiter");
            StringBuilder xml = new StringBuilder("<ListBucketResult><IsTruncated>false</IsTruncated>");
            if ("/".equals(delimiter)) {
                java.util.LinkedHashSet<String> cpSet = new java.util.LinkedHashSet<>();
                for (Map.Entry<String, byte[]> entry : r2Objects.entrySet()) {
                    String objKey = entry.getKey();
                    if (!prefix.isEmpty() && !objKey.startsWith(prefix)) continue;
                    String rest = objKey.substring(prefix.length());
                    int slash = rest.indexOf('/');
                    if (slash >= 0) {
                        cpSet.add(prefix + rest.substring(0, slash + 1));
                    } else {
                        xml.append("<Contents><Key>").append(escapeXml(objKey)).append("</Key>")
                                .append("<Size>").append(entry.getValue().length).append("</Size>")
                                .append("<ETag>\"etag-").append(entry.getValue().length).append("\"</ETag>")
                                .append("<LastModified>2026-12-17T00:00:00Z</LastModified></Contents>");
                    }
                }
                for (String cp : cpSet) {
                    xml.append("<CommonPrefixes><Prefix>").append(escapeXml(cp)).append("</Prefix></CommonPrefixes>");
                }
            } else {
                for (Map.Entry<String, byte[]> entry : r2Objects.entrySet()) {
                    if (prefix.isEmpty() || entry.getKey().startsWith(prefix)) {
                        xml.append("<Contents><Key>").append(escapeXml(entry.getKey())).append("</Key>")
                                .append("<Size>").append(entry.getValue().length).append("</Size>")
                                .append("<ETag>\"etag-").append(entry.getValue().length).append("\"</ETag>")
                                .append("<LastModified>2026-12-17T00:00:00Z</LastModified></Contents>");
                    }
                }
            }
            xml.append("</ListBucketResult>");
            sendResponse(exchange, 200, "application/xml", xml.toString().getBytes(StandardCharsets.UTF_8));
            return;
        }

        if ("POST".equals(method) && query != null && query.contains("uploads=")) {
            String xml = "<InitiateMultipartUploadResult><UploadId>mock-upload-1</UploadId></InitiateMultipartUploadResult>";
            sendResponse(exchange, 200, "application/xml", xml.getBytes(StandardCharsets.UTF_8));
            return;
        }

        if ("POST".equals(method) && query != null && query.contains("uploadId=")) {
            r2Objects.putIfAbsent(key, new byte[]{9, 9, 9});
            String xml = "<CompleteMultipartUploadResult><ETag>\"complete-etag\"</ETag></CompleteMultipartUploadResult>";
            sendResponse(exchange, 200, "application/xml", xml.getBytes(StandardCharsets.UTF_8));
            return;
        }

        if ("PUT".equals(method)) {
            String copySource = exchange.getRequestHeaders().getFirst("x-amz-copy-source");
            if (copySource != null && !copySource.isBlank()) {
                String decoded = URLDecoder.decode(copySource, StandardCharsets.UTF_8);
                if (decoded.startsWith(bucketPrefix + "/")) {
                    decoded = decoded.substring(bucketPrefix.length() + 1);
                }
                byte[] srcBytes = r2Objects.get(decoded);
                if (srcBytes == null) {
                    sendResponse(exchange, 404, "text/plain", new byte[0]);
                    return;
                }
                r2Objects.put(key, srcBytes);
                String xml = "<CopyObjectResult><ETag>\"copy-etag\"</ETag></CopyObjectResult>";
                sendResponse(exchange, 200, "application/xml", xml.getBytes(StandardCharsets.UTF_8));
                return;
            }
            r2Objects.put(key, reqBody);
            exchange.getResponseHeaders().add("ETag", "\"put-etag\"");
            sendResponse(exchange, 200, "text/plain", new byte[0]);
            return;
        }

        if ("GET".equals(method)) {
            byte[] val = r2Objects.get(key);
            if (val == null) {
                sendResponse(exchange, 404, "text/plain", new byte[0]);
                return;
            }
            sendResponse(exchange, 200, "application/octet-stream", val);
            return;
        }

        if ("DELETE".equals(method)) {
            r2Objects.remove(key);
            sendResponse(exchange, 204, "text/plain", new byte[0]);
            return;
        }

        sendResponse(exchange, 400, "text/plain", new byte[0]);
    }

    private static void sendResponse(HttpExchange ex, int status, String contentType, byte[] body) throws IOException {
        ex.getResponseHeaders().add("Content-Type", contentType);
        ex.sendResponseHeaders(status, body.length == 0 ? -1 : body.length);
        if (body.length > 0) {
            try (OutputStream os = ex.getResponseBody()) {
                os.write(body);
            }
        } else {
            ex.close();
        }
    }

    private static String extractQueryParam(String query, String name) {
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && pair.substring(0, eq).equals(name)) {
                return URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
            }
        }
        return "";
    }

    private static String escapeXml(String s) {
        return s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;");
    }
}
