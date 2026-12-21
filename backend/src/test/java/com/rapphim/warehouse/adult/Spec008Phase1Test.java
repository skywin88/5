package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultInfraConfig;
import com.rapphim.warehouse.adult.config.AdultInfraHealthService;
import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.PayoutCreateInput;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService.R2SchedulePatch;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.uploader.AdultUploaderController;
import com.rapphim.warehouse.adult.uploader.AdultUploaderService;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ShortDramaService;
import com.rapphim.warehouse.service.ShortDramaService.ShortScheduleUpdateInput;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import tools.jackson.databind.ObjectMapper;

import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.List;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Spec 008 Phase 1: dang ky Uploader khong can CCCD, fallback previewUrl cong khai
 * khong lo PRIVATE_AGE_18, bat/tat Rut tien + thong bao, va lich quet dong R2 + Phim Ngan.
 */
class Spec008Phase1Test {

    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");

    @TempDir
    Path tempDir;

    @Test
    void noCccdApplyViaJsonAndAdultHealthReportsLatencyStatus() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties adminProps = new AdminProperties(
                null, tempDir.resolve("custom-sources.json").toString(), Duration.ofSeconds(5), Duration.ofSeconds(10));
        AdultProperties adultProps = AdultProperties.defaults();
        AdultWarehouseStore store = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
        AdultSettingsService settingsSvc = new AdultSettingsService(
                tempDir.resolve("adult-settings.json"), mapper, adultProps);
        ViewerAuthService viewerAuth = new ViewerAuthService(adminProps, mapper);

        var adultUser = viewerAuth.register(new RegisterInput(
                "nocccd@example.com", "Secret123", "Secret123", "No CCCD", "blue", "1994-05-10"));

        R2S3Client r2 = new R2S3Client(adultProps, null, HttpClient.newHttpClient(), false);
        AdultUploaderService uploaderSvc = new AdultUploaderService(
                store, adultProps, settingsSvc, r2, null,
                lazyProvider(() -> viewerAuth), null, null);
        AdultUploaderController controller = new AdultUploaderController(uploaderSvc);
        MockMvc mvc = MockMvcBuilders.standaloneSetup(controller).build();

        mvc.perform(post("/api/v1/adult/uploader/apply")
                        .requestAttr("adultUserId", adultUser.user().id())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"fullName":"Nguyen Van Khong CCCD","email":"nocccd@example.com","agreedTerms":true}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andExpect(jsonPath("$.data.applicationId").isNumber());

        var app = store.findLatestApplicationByUserId(adultUser.user().id()).orElseThrow();
        assertEquals("", app.idDocR2Key());
        assertEquals("", app.selfieR2Key());

        AdultInfraHealthService healthSvc = new AdultInfraHealthService(adultProps, null, null, null);
        var health = healthSvc.health();
        assertEquals("disabled", health.status());
        assertEquals(-1L, health.postgresLatencyMs());
        assertEquals(-1L, health.redisLatencyMs());

        AdultInfraConfig infraCfg = new AdultInfraConfig();
        var redisFactory = infraCfg.adultRedisConnectionFactory(adultProps);
        assertEquals(Duration.ofSeconds(2), redisFactory.getClientConfiguration().getCommandTimeout());
        var clientOpts = redisFactory.getClientConfiguration().getClientOptions().orElseThrow();
        assertEquals(Duration.ofSeconds(3), clientOpts.getSocketOptions().getConnectTimeout());
    }

    @Test
    void publicPreviewFallsBackToHlsOnlyWhenNotPrivateAge18() {
        ObjectMapper mapper = new ObjectMapper();
        AdultProperties props = AdultProperties.defaults();
        AdultWarehouseStore store = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
        AdultSettingsService settingsSvc = new AdultSettingsService(
                tempDir.resolve("adult-settings.json"), mapper, props);
        settingsSvc.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null
        ));
        AdultDiscoveryService discovery = new AdultDiscoveryService(store, settingsSvc, null, null, null);
        String now = Instant.now().toString();

        store.write(m -> {
            m.videos.add(new AdultVideoRecord(
                    m.nextVideoId++, "pub-no-preview", "MOVIE_18", "Public Video", "", "phim-18", List.of(),
                    "r2-sync", "r2_sync", "PUBLISHED", 120, 1280, 720, "horizontal", 0L, null,
                    "", "", "Phim18/pub-no-preview/", "https://cdn.test/poster.jpg", "", "",
                    "https://cdn.test/Phim18/pub-no-preview/index.m3u8",
                    true, List.of(), 1, "", "", false,
                    true, true, true, true, "", "", "",
                    10L, 0L, 0L, 0L, now, now, now, List.of(), "PUBLIC"
            ));
            m.videos.add(new AdultVideoRecord(
                    m.nextVideoId++, "pub-with-preview", "MOVIE_18", "Explicit Preview", "", "phim-18", List.of(),
                    "r2-sync", "r2_sync", "PUBLISHED", 120, 1280, 720, "horizontal", 0L, null,
                    "", "", "Phim18/pub-with-preview/", "https://cdn.test/poster2.jpg", "",
                    "https://cdn.test/Phim18/pub-with-preview/preview.mp4",
                    "https://cdn.test/Phim18/pub-with-preview/index.m3u8",
                    true, List.of(), 1, "", "", false,
                    true, true, true, true, "", "", "",
                    10L, 0L, 0L, 0L, now, now, now, List.of(), "PUBLIC"
            ));
            m.videos.add(new AdultVideoRecord(
                    m.nextVideoId++, "private-age-18", "REELS", "Private 18 Video", "", "reels", List.of(),
                    "u1", "user_upload", "PUBLISHED", 60, 720, 1280, "vertical", 0L, null,
                    "", "", "adult-public/private-age-18/", "", "", "",
                    "https://cdn.test/adult-public/private-age-18/index.m3u8",
                    false, List.of(), 1, "priv-tok", "", false,
                    true, true, true, true, "", "", "",
                    10L, 0L, 0L, 0L, now, now, now, List.of(), "PRIVATE_AGE_18"
            ));
            return null;
        });

        var page = discovery.catalog(null, null, "new", null, null, 20);
        var pubNoPreview = page.items().stream().filter(v -> "pub-no-preview".equals(v.slug())).findFirst().orElseThrow();
        var pubWithPreview = page.items().stream().filter(v -> "pub-with-preview".equals(v.slug())).findFirst().orElseThrow();
        var priv = page.items().stream().filter(v -> "private-age-18".equals(v.slug())).findFirst().orElseThrow();

        assertEquals("https://cdn.test/Phim18/pub-no-preview/index.m3u8", pubNoPreview.previewUrl());
        assertEquals("https://cdn.test/Phim18/pub-with-preview/preview.mp4", pubWithPreview.previewUrl());
        assertEquals("", priv.previewUrl());
    }

    @Test
    void payoutToggleAndNoticeEnforcedOnEarningsAndRequestPayout() {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties adminProps = new AdminProperties(
                null, tempDir.resolve("custom-sources.json").toString(), Duration.ofSeconds(5), Duration.ofSeconds(10));
        AdultProperties props = AdultProperties.defaults();
        AdultWarehouseStore store = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
        AdultSettingsService settingsSvc = new AdultSettingsService(
                tempDir.resolve("adult-settings.json"), mapper, props);
        ViewerAuthService viewerAuth = new ViewerAuthService(adminProps, mapper);
        var creator = viewerAuth.register(new RegisterInput(
                "payout@example.com", "Secret123", "Secret123", "Creator", "blue", "1993-01-01"));

        String now = Instant.now().toString();
        store.write(m -> {
            m.applications.add(new UploaderApplicationRecord(
                    m.nextApplicationId++, creator.user().id(), "payout@example.com", "Creator",
                    "", "", "approved", false, 0, "admin", "", now, null, now, now));
            m.videos.add(new AdultVideoRecord(
                    m.nextVideoId++, "earned-clip", "REELS", "Earned Clip", "", "reels", List.of(),
                    creator.user().id(), "user_upload", "PUBLISHED", 60, 720, 1280, "vertical", 100L, null,
                    "", "", "adult-public/earned/", "", "", "", "index.m3u8",
                    false, List.of(), 1, "", "", false,
                    true, true, true, true, "", "", "",
                    100_000L, 0L, 0L, 0L, now, now, now
            ));
            return null;
        });

        AdultLeaderboardService lb = new AdultLeaderboardService(
                store, settingsSvc, lazyProvider(() -> viewerAuth), null, mapper);

        assertTrue(lb.getMyEarnings(creator.user().id()).payoutEnabled());
        assertTrue(lb.getMyEarnings(creator.user().id()).payoutEligible());

        settingsSvc.updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null,
                false, "Bảo trì đối soát cuối tháng", null, null, null, null
        ));

        var disabledEarnings = lb.getMyEarnings(creator.user().id());
        assertFalse(disabledEarnings.payoutEnabled());
        assertEquals("Bảo trì đối soát cuối tháng", disabledEarnings.payoutNotice());
        assertFalse(disabledEarnings.payoutEligible());

        AdultStatusException ex = assertThrows(AdultStatusException.class, () -> lb.requestPayout(
                creator.user().id(),
                new PayoutCreateInput(100_000L, "MoMo", "0901234567", "CREATOR", "rut")
        ));
        assertEquals(HttpStatus.FORBIDDEN, ex.getStatus());
        assertEquals("PAYOUT_DISABLED", ex.getCode());
        assertEquals("Bảo trì đối soát cuối tháng", ex.getMessage());

        settingsSvc.updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null,
                true, "", null, null, null, null
        ));

        var afterEnable = lb.requestPayout(
                creator.user().id(),
                new PayoutCreateInput(100_000L, "MoMo", "0901234567", "CREATOR", "rut")
        );
        assertEquals(1, afterEnable.payoutEntries().size());
    }

    @Test
    void dynamicR2AndShortDramaSchedulesSkipWhenDisabledAndRespectSlots() throws Exception {
        AtomicInteger r2Calls = new AtomicInteger(0);
        HttpServer r2Server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        r2Server.createContext("/helloworld", ex -> {
            r2Calls.incrementAndGet();
            byte[] xml = "<ListBucketResult><IsTruncated>false</IsTruncated></ListBucketResult>"
                    .getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "application/xml");
            ex.sendResponseHeaders(200, xml.length);
            ex.getResponseBody().write(xml);
            ex.close();
        });
        r2Server.start();

        try {
            String endpoint = "http://127.0.0.1:" + r2Server.getAddress().getPort();
            ObjectMapper mapper = new ObjectMapper();
            AdultProperties props = new AdultProperties(
                    false, "test-gate-secret-32-chars-minimum!!", "", "", "/phimhay",
                    AdultProperties.Postgres.defaults(),
                    AdultProperties.Redis.defaults(),
                    new AdultProperties.R2(endpoint, "helloworld", "https://cdn.test",
                            "ak", "sk", "adult-private", "adult-kyc", "adult-public", "jpg", 2, 1080)
            );
            AdultWarehouseStore store = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
            AdultSettingsService settingsSvc = new AdultSettingsService(
                    tempDir.resolve("adult-settings.json"), mapper, props);
            R2S3Client r2 = new R2S3Client(props, null, HttpClient.newHttpClient(), false);
            AdultR2SyncService r2Sync = new AdultR2SyncService(store, r2, mapper, settingsSvc);

            // 1. Tat autoSyncEnabled -> 0 R2 call ke ca dung gio 00:00
            r2Sync.updateSchedule(new R2SchedulePatch(false, "fixed_hours", "18, 1, 1", 120));
            assertEquals("1,18", r2Sync.getSchedule().scheduleHours());
            assertFalse(r2Sync.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 1, 0, 0, 0, VN_ZONE)));
            assertEquals(0, r2Calls.get());

            // 2. Bat lai -> phut != 0 bi bo qua; dung slot 01:00 chay 1 lan va khong lap lai trong cung gio
            r2Sync.updateSchedule(new R2SchedulePatch(true, "fixed_hours", "1,13", null));
            assertFalse(r2Sync.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 1, 5, 0, 0, VN_ZONE)));
            assertEquals(0, r2Calls.get());
            assertTrue(r2Sync.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 1, 0, 0, 0, VN_ZONE)));
            int callsAfterFirst = r2Calls.get();
            assertTrue(callsAfterFirst > 0);
            assertFalse(r2Sync.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 1, 0, 30, 0, VN_ZONE)));
            assertEquals(callsAfterFirst, r2Calls.get());

            // 3. Che do interval=120 phut
            r2Sync.updateSchedule(new R2SchedulePatch(true, "interval", null, 120));
            assertFalse(r2Sync.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 2, 0, 0, 0, VN_ZONE)));
            assertTrue(r2Sync.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 3, 0, 0, 0, VN_ZONE)));
            assertTrue(r2Calls.get() > callsAfterFirst);

            // 4. ShortDramaService schedule persistence, legacy fallback va evaluateScheduleAndRun
            Path shortFile = tempDir.resolve("short-dramas.json");
            Files.writeString(shortFile, """
                    {"lastUpdatedAt":1700000000,"removedCursor":"xapi:2026-12-16","syncedAtMs":1700000000000,"items":[],"hidden":[]}
                    """);
            ShortDramaService shortSvc = new ShortDramaService(shortFile, mapper);
            assertTrue(shortSvc.getSchedule().autoSyncEnabled());
            assertEquals("fixed_hours", shortSvc.getSchedule().scheduleMode());
            assertEquals("0,6", shortSvc.getSchedule().scheduleHours());

            shortSvc.updateSchedule(new ShortScheduleUpdateInput(false, "fixed_hours", "15,3,3", 180));
            assertEquals("3,15", shortSvc.getSchedule().scheduleHours());
            assertFalse(shortSvc.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 3, 0, 0, 0, VN_ZONE)));

            ShortDramaService reloadedShort = new ShortDramaService(shortFile, mapper);
            assertFalse(reloadedShort.getSchedule().autoSyncEnabled());
            assertEquals("3,15", reloadedShort.getSchedule().scheduleHours());

            reloadedShort.updateSchedule(new ShortScheduleUpdateInput(true, "fixed_hours", "3,15", 180));
            assertFalse(reloadedShort.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 3, 7, 0, 0, VN_ZONE)));
            assertTrue(reloadedShort.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 3, 0, 0, 0, VN_ZONE)));
            assertEquals("2026-12-18-03", reloadedShort.getSchedule().lastSlotKey());
            assertFalse(reloadedShort.evaluateScheduleAndRun(ZonedDateTime.of(2026, 12, 18, 3, 0, 15, 0, VN_ZONE)));
        } finally {
            r2Server.stop(0);
        }
    }

    private static <T> ObjectProvider<T> lazyProvider(Supplier<T> supplier) {
        return new ObjectProvider<>() {
            @Override
            public T getObject() {
                return supplier.get();
            }

            @Override
            public T getObject(Object... args) {
                return supplier.get();
            }

            @Override
            public T getIfAvailable() {
                return supplier.get();
            }

            @Override
            public T getIfUnique() {
                return supplier.get();
            }
        };
    }
}
