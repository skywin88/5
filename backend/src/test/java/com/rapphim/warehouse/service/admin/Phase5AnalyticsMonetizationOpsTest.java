package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.service.MovieViewService;
import com.rapphim.warehouse.service.admin.AdminAnalyticsModels.AnalyticsOverview;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserPatchInput;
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

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import java.util.zip.ZipOutputStream;

import static org.hamcrest.Matchers.greaterThanOrEqualTo;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Pha 5: Analytics JSON + CSV injection escaping, VIP giftcode cong don & TX auto-VIP,
 * SEO/SMTP an mat khau, Cron expire-vip, Tuong lua WAF (geo/hotlink/scraper/SSR/rate-limit),
 * Backup ZIP export/restore (Zip-Slip, loai secret) va phan quyen RBAC.
 */
@SpringBootTest
@AutoConfigureMockMvc
class Phase5AnalyticsMonetizationOpsTest {

    @TempDir
    static Path webTempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> webTempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
    }

    @Autowired private MockMvc mockMvc;
    @Autowired private ObjectMapper objectMapper;
    @Autowired private MovieViewService movieViewService;
    @Autowired private AdminUsersService adminUsersService;

    private static AdminProperties propsFor(Path dir) {
        return new AdminProperties("", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
    }

    // ------------------------------------------------------------------ 1. Unit: Analytics Bounds & Persistence

    @Test
    void analyticsBoundedReferrersDeviceNormalizationVaPersistence(@TempDir Path dir) {
        AdminProperties props = propsFor(dir);
        ObjectMapper mapper = new ObjectMapper();
        AdminAnalyticsService svc = new AdminAnalyticsService(props, mapper);

        svc.recordVisit("Mozilla/5.0 (Windows NT 10.0) Chrome/121.0", "https://www.google.com/search?q=phim");
        svc.recordVisit("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile", "");
        svc.recordVisit("Mozilla/5.0 (iPad; CPU OS 17_0)", "facebook.com/share");
        for (int i = 1; i <= 50; i++) {
            svc.recordVisit("desktop", "https://ref" + i + ".example.com/path");
        }
        svc.flush();
        assertTrue(Files.exists(dir.resolve("analytics-state.json")));

        AdminAnalyticsService reloaded = new AdminAnalyticsService(props, mapper);
        AnalyticsOverview overview = reloaded.getOverview("14d");
        assertEquals(53L, overview.totalVisits());
        assertTrue(overview.referrers().size() <= AdminAnalyticsModels.MAX_REFERRERS);
        assertEquals(14, overview.dailySeries().size());
        assertEquals(51L, overview.deviceCounts().get("desktop"));
        assertEquals(1L, overview.deviceCounts().get("mobile"));
        assertEquals(1L, overview.deviceCounts().get("tablet"));
    }

    // ------------------------------------------------------------------ 2. Full End-to-End Integration (MockMvc)

    @Test
    void luongTichHopDayDuAnalyticsMonetizationSeoFirewallBackupVaRbac() throws Exception {
        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"opsboss","password":"RootPassword123","displayName":"Ops Boss"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String rootSession = objectMapper.readTree(setupRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        // Tao nhan su ad_manager & uploader de kiem RBAC
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"adman5","displayName":"Ad Man","role":"ad_manager","password":"AdPass123"}
                                """))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"up5","displayName":"Uploader","role":"uploader","password":"UpPass123"}
                                """))
                .andExpect(status().isOk());
        String adSession = loginSession("adman5", "AdPass123");
        String upSession = loginSession("up5", "UpPass123");

        // RBAC check: ad_manager xem duoc analytics (overview:view), bi chan monetization (users:view)
        mockMvc.perform(get("/api/v1/admin/v2/analytics/overview").header("X-Admin-Session", adSession))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/admin/v2/monetization/overview").header("X-Admin-Session", adSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/v2/ops/overview").header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/v2/ops/backup/export.zip").header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());

        // --- A. Analytics & CSV injection escaping ---
        movieViewService.recordView("evil-film", "kkphim", new MovieSummary(
                "evil-1", "evil-film", "=CMD|'/C calc'!A0", "Origin", null, null,
                2026, "single", "FHD", "Vietsub", "90p", "Full",
                List.of(), List.of(), null, null, "kkphim", "2026-12-01T00:00:00Z"), "203.0.113.10");
        mockMvc.perform(post("/api/v1/admin/ads")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"=HYPERLINK(\\"http://evil\\",\\"Click\\")","placement":"header_banner","mediaType":"image","mediaUrl":"https://cdn.example/a.webp","targetUrl":"https://example.com"}
                                """))
                .andExpect(status().isOk());

        // Dang ky viewer + gui pulse kem Referer de ghi telemetry analytics
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"vip5@example.com","password":"ViewerPass123","name":"Khach VIP 5","color":"brand"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String viewerToken = objectMapper.readTree(regRes.getResponse().getContentAsString())
                .path("data").path("token").asText();

        mockMvc.perform(post("/api/v1/auth/pulse")
                        .header("X-Viewer-Token", viewerToken)
                        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0) Chrome/122.0")
                        .header("Referer", "https://www.google.com/")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"path\":\"/\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/admin/v2/analytics/overview?period=7d")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.system.heapUsedBytes", greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.data.dailySeries.length()").value(7))
                .andExpect(jsonPath("$.data.totalVisits", greaterThanOrEqualTo(1)))
                .andExpect(jsonPath("$.data.topMovies[0].slug").value("evil-film"));

        MvcResult csvRes = mockMvc.perform(get("/api/v1/admin/v2/analytics/export.csv?period=7d")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andReturn();
        byte[] csvBytes = csvRes.getResponse().getContentAsByteArray();
        assertEquals((byte) 0xEF, csvBytes[0]);
        assertEquals((byte) 0xBB, csvBytes[1]);
        assertEquals((byte) 0xBF, csvBytes[2]);
        String csvText = new String(csvBytes, StandardCharsets.UTF_8);
        assertTrue(csvText.contains("'=CMD"));
        assertTrue(csvText.contains("'=HYPERLINK"));

        // --- B. Monetization: 3 default plans, Giftcode cong don VIP, TX confirm -> grant VIP ---
        mockMvc.perform(get("/api/v1/monetization/plans"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(3))
                .andExpect(jsonPath("$.data[0].code").value("vip-30d"))
                .andExpect(jsonPath("$.data[0].priceVnd").value(49000));

        mockMvc.perform(post("/api/v1/admin/v2/monetization/giftcodes")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"code":"GIFT30X2","planCode":"vip-30d","durationDays":30,"maxUses":2,"count":1,"note":"Test stack"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].code").value("GIFT30X2"));

        MvcResult redeem1 = mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"gift30x2\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.vipActive").value(true))
                .andExpect(jsonPath("$.data.tier").value("vip"))
                .andReturn();
        Instant exp1 = Instant.parse(objectMapper.readTree(redeem1.getResponse().getContentAsString())
                .path("data").path("vipExpiresAt").asText());

        // Cung 1 tai khoan doi lai cung ma GIFT30X2 -> 400 (chan trung shortId)
        mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"GIFT30X2\"}"))
                .andExpect(status().isBadRequest());

        // Tai khoan thu 2 doi luot con lai cua GIFT30X2 -> 200 (tong usedCount = 2/2)
        MvcResult regRes2 = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"vip5b@example.com","password":"ViewerPass123","name":"Khach VIP 5B","color":"blue"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String viewerToken2 = objectMapper.readTree(regRes2.getResponse().getContentAsString())
                .path("data").path("token").asText();

        mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", viewerToken2)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"GIFT30X2\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.vipActive").value(true));

        // Tao ma GIFT30B cho user 1 doi -> cong don them 30 ngay (tong ~60 ngay)
        mockMvc.perform(post("/api/v1/admin/v2/monetization/giftcodes")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"code":"GIFT30B","planCode":"vip-30d","durationDays":30,"maxUses":1,"count":1,"note":"Test stack B"}
                                """))
                .andExpect(status().isOk());

        MvcResult redeem2 = mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"GIFT30B\"}"))
                .andExpect(status().isOk())
                .andReturn();
        Instant exp2 = Instant.parse(objectMapper.readTree(redeem2.getResponse().getContentAsString())
                .path("data").path("vipExpiresAt").asText());
        assertTrue(Duration.between(exp1, exp2).toDays() >= 29);

        // Lan doi tiep GIFT30X2 het luot -> 400
        mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"GIFT30X2\"}"))
                .andExpect(status().isBadRequest());

        // Kiem tra monetization/overview co truong redemptions da lam phang tu giftcodes
        mockMvc.perform(get("/api/v1/admin/v2/monetization/overview")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.redemptions.length()").value(3))
                .andExpect(jsonPath("$.data.redemptions[0].code").isNotEmpty())
                .andExpect(jsonPath("$.data.redemptions[0].userShortId").isNotEmpty())
                .andExpect(jsonPath("$.data.redemptions[0].planCode").value("vip-30d"))
                .andExpect(jsonPath("$.data.redemptions[0].durationDays").value(30));

        // Tao TX pending -> confirm tu dong cong them ngay VIP; chuyen trang thai sai bi chan 400
        String shortId = adminUsersService.listUsers("vip5@example.com", null, null, 1, 10)
                .items().get(0).shortId();
        MvcResult txRes = mockMvc.perform(post("/api/v1/admin/v2/monetization/transactions")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"userShortId":"%s","planCode":"vip-90d","durationDays":90,"amountVnd":129000,"type":"bank_transfer"}
                                """.formatted(shortId)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andReturn();
        String txId = objectMapper.readTree(txRes.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(patch("/api/v1/admin/v2/monetization/transactions/" + txId)
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"confirmed\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("confirmed"));

        String vipExpAfterTx = adminUsersService.getUserDetail(shortId).user().vipExpiresAt();
        assertTrue(Duration.between(Instant.now(), Instant.parse(vipExpAfterTx)).toDays() >= 145);

        mockMvc.perform(patch("/api/v1/admin/v2/monetization/transactions/" + txId)
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"status\":\"failed\"}"))
                .andExpect(status().isBadRequest());

        // --- C. SEO, SMTP (an mat khau), Cron & Firewall ---
        mockMvc.perform(post("/api/v1/admin/v2/cms/movies")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Phim SEO Test\",\"slug\":\"phim-seo-test\",\"type\":\"single\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(put("/api/v1/admin/v2/ops/seo")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"canonicalBaseUrl":"https://rapphim.vn/","defaultTitle":"RapPhim Chinh Thuc","extraSitemapUrls":["/vip","/live"]}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.canonicalBaseUrl").value("https://rapphim.vn"));

        mockMvc.perform(put("/api/v1/admin/v2/ops/smtp")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"enabled":true,"host":"smtp.example.com","port":587,"username":"mailer","fromAddress":"no-reply@rapphim.vn","useTls":true,"password":"SuperSecretSmtpPassword!"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.passwordSet").value(true))
                .andExpect(jsonPath("$.data.password").doesNotExist());

        MvcResult opsOverview = mockMvc.perform(get("/api/v1/admin/v2/ops/overview")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.smtp.passwordSet").value(true))
                .andExpect(jsonPath("$.data.crons[0].scheduleLabel").isString())
                .andReturn();
        assertFalse(opsOverview.getResponse().getContentAsString().contains("SuperSecretSmtpPassword!"));

        // Chay cron expire-vip-sweep voi mot tai khoan VIP da het han
        adminUsersService.updateUser(shortId, new UserPatchInput(
                null, "vip", Instant.now().minusSeconds(60).toString(), null, null, null, null, null, null), "test");
        mockMvc.perform(post("/api/v1/admin/v2/ops/crons/expire-vip-sweep/run")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.lastStatus").value("ok"));
        assertEquals("free", adminUsersService.getUserDetail(shortId).user().tier());

        // Cau hinh Firewall va kiem thu Geo / Hotlink / Scraper / SSR-exempt / RateLimit
        mockMvc.perform(put("/api/v1/admin/v2/ops/firewall")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "rateLimitEnabled":true,
                                  "maxReqPerMin":10,
                                  "underAttackMode":true,
                                  "blockedCountries":["KP"],
                                  "blockHotlinkDomains":["leech.example"],
                                  "scraperBlockEnabled":true
                                }
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/seo/public"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.canonicalBaseUrl").value("https://rapphim.vn"))
                .andExpect(jsonPath("$.data.underAttackMode").value(true))
                .andExpect(jsonPath("$.data.cmsSlugs[0]").value("phim-seo-test"));

        mockMvc.perform(get("/api/v1/site/config").header("CF-IPCountry", "KP"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.underAttackMode").value(true));

        // Admin van qua binh thuong du co CF-IPCountry: KP
        mockMvc.perform(get("/api/v1/admin/v2/ops/overview")
                        .header("X-Admin-Session", rootSession)
                        .header("CF-IPCountry", "KP"))
                .andExpect(status().isOk());

        // Loopback SSR khong X-Forwarded-For duoc mien scraperBlockEnabled
        mockMvc.perform(get("/api/v1/layout/placements"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/movies/latest").param("provider", "cms")
                        .header("X-Forwarded-For", "198.51.100.1")
                        .header("CF-IPCountry", "KP")
                        .header("User-Agent", "Mozilla/5.0 Chrome/122"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("GEO_BLOCKED"));

        mockMvc.perform(get("/api/v1/streaming/hls-rules")
                        .header("X-Forwarded-For", "198.51.100.2")
                        .header("Referer", "https://bad.leech.example/play")
                        .header("User-Agent", "Mozilla/5.0 Chrome/122"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("HOTLINK_BLOCKED"));

        mockMvc.perform(get("/api/v1/movies/latest").param("provider", "cms")
                        .header("X-Forwarded-For", "198.51.100.3")
                        .header("User-Agent", "curl/8.0"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("SCRAPER_BLOCKED"));

        for (int i = 0; i < 10; i++) {
            mockMvc.perform(get("/api/v1/movies/latest").param("provider", "cms")
                            .header("X-Forwarded-For", "198.51.100.88")
                            .header("User-Agent", "Mozilla/5.0 Chrome/122"))
                    .andExpect(status().isOk());
        }
        mockMvc.perform(get("/api/v1/movies/latest").param("provider", "cms")
                        .header("X-Forwarded-For", "198.51.100.88")
                        .header("User-Agent", "Mozilla/5.0 Chrome/122"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));

        // Loopback SSR khong X-Forwarded-For khong bi rate-limit du vuot nguong maxReqPerMin=10
        for (int i = 0; i < 15; i++) {
            mockMvc.perform(get("/api/v1/movies/latest").param("provider", "cms")
                            .header("User-Agent", "Mozilla/5.0 Chrome/122"))
                    .andExpect(status().isOk());
        }
        mockMvc.perform(get("/api/v1/movies/latest").param("provider", "cms")
                        .header("X-Forwarded-For", "198.51.100.88")
                        .header("User-Agent", "Mozilla/5.0 Chrome/122"))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("RATE_LIMITED"));

        mockMvc.perform(put("/api/v1/admin/v2/ops/firewall")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"rateLimitEnabled\":true,\"maxReqPerMin\":120,\"underAttackMode\":false,\"scraperBlockEnabled\":false}"))
                .andExpect(status().isOk());

        // --- D. Backup ZIP Export (exclude secrets) + Zip-Slip rejection + Restore ---
        Files.writeString(webTempDir.resolve("settings.json"), "{\"zcloudApiKey\":\"SECRET_KEY_VALUE\"}");
        MvcResult zipRes = mockMvc.perform(get("/api/v1/admin/v2/ops/backup/export.zip")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andReturn();
        Set<String> zipNames = new HashSet<>();
        String opsJsonInsideZip = "";
        try (ZipInputStream zis = new ZipInputStream(new ByteArrayInputStream(zipRes.getResponse().getContentAsByteArray()))) {
            ZipEntry entry;
            while ((entry = zis.getNextEntry()) != null) {
                zipNames.add(entry.getName());
                if ("ops-state.json".equals(entry.getName())) {
                    opsJsonInsideZip = new String(zis.readAllBytes(), StandardCharsets.UTF_8);
                }
            }
        }
        assertFalse(zipNames.contains("settings.json"));
        assertFalse(zipNames.contains("admin-rbac.json"));
        assertFalse(zipNames.contains("viewer-state.json"));
        assertTrue(zipNames.contains("ops-state.json"));
        assertTrue(zipNames.contains("monetization-state.json"));
        assertFalse(opsJsonInsideZip.contains("SuperSecretSmtpPassword!"));

        byte[] zipSlipBytes = buildSingleEntryZip("../../evil.json", "{\"hack\":true}");
        mockMvc.perform(multipart("/api/v1/admin/v2/ops/backup/restore")
                        .file(new MockMultipartFile("file", "bad.zip", "application/zip", zipSlipBytes))
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isBadRequest());

        byte[] badJsonZip = buildSingleEntryZip("cms-movies.json", "{not-valid-json");
        mockMvc.perform(multipart("/api/v1/admin/v2/ops/backup/restore")
                        .file(new MockMultipartFile("file", "corrupt.zip", "application/zip", badJsonZip))
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isBadRequest());

        ByteArrayOutputStream validZipBaos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(validZipBaos)) {
            zos.putNextEntry(new ZipEntry("cms-movies.json"));
            zos.write("{\"movies\":[]}".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
            zos.putNextEntry(new ZipEntry("settings.json"));
            zos.write("{\"zcloudApiKey\":\"HACKED\"}".getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        mockMvc.perform(multipart("/api/v1/admin/v2/ops/backup/restore")
                        .file(new MockMultipartFile("file", "valid.zip", "application/zip", validZipBaos.toByteArray()))
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.restoredFiles[0]").value("cms-movies.json"))
                .andExpect(jsonPath("$.data.skippedFiles[0]").value("settings.json"));
        assertTrue(Files.readString(webTempDir.resolve("settings.json")).contains("SECRET_KEY_VALUE"));
    }

    private String loginSession(String username, String password) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"%s","password":"%s"}
                                """.formatted(username, password)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode root = objectMapper.readTree(res.getResponse().getContentAsString());
        return root.path("data").path("sessionToken").asText();
    }

    private static byte[] buildSingleEntryZip(String entryName, String content) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        try (ZipOutputStream zos = new ZipOutputStream(baos)) {
            zos.putNextEntry(new ZipEntry(entryName));
            zos.write(content.getBytes(StandardCharsets.UTF_8));
            zos.closeEntry();
        }
        return baos.toByteArray();
    }
}
