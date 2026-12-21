package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.provider.tmdb.PublicArtworkClient;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkCandidate;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.AdInput;
import com.rapphim.warehouse.service.AdminStateService.AdItem;
import com.rapphim.warehouse.service.AdminStateService.SiteConfig;
import com.rapphim.warehouse.service.MovieService;
import com.rapphim.warehouse.service.admin.AdminStudioModels.AnimeStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.FrameCropConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroSlideItem;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HomeSectionConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.NavFooterConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ShortDramaStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioBundle;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ThemeStylingConfig;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.cache.support.NoOpCacheManager;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Pha 2A: Studio Draft/Publish/Rollback, Media Upload + FFmpeg fallback,
 * Extended Ads Placements (includePaths, CF-IPCountry, weighted priority) & Public Sync API.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdminStudioAndAdsTest {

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

    private static AdminProperties propsFor(Path dir, String token) {
        return new AdminProperties(
                token,
                dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
    }

    // ------------------------------------------------------------------ Unit tests: Studio Draft / Publish / Rollback

    @Test
    void studioSeedSyncValidationPublishRingBufferVaRollback(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "studio-token");
        AdminStateService stateSvc = new AdminStateService(
                props, mapper, new NoOpCacheManager(), mock(MovieService.class));

        stateSvc.updateSiteConfig(new SiteConfig(
                "RapPhim", "Slogan", "", "", false, "", "", "",
                "Custom Seed Footer", false, "", "light", "#e11d48"
        ));

        AdminStudioService studio = new AdminStudioService(props, mapper, stateSvc);
        StudioBundle initial = studio.getWorkspaceBundle();
        assertFalse(initial.hasUnpublishedChanges());
        assertEquals(1L, initial.publishedVersion());
        assertEquals("light", initial.published().theme().defaultTheme());
        assertEquals("#e11d48", initial.published().theme().brandColor());
        assertEquals("Custom Seed Footer", initial.published().navFooter().footerText());
        assertEquals(9, initial.published().sections().size());
        assertEquals("categories", initial.published().sections().get(0).type());
        assertEquals("hoat-hinh", initial.published().sections().get(8).sourceType());

        // Kiem tra gioi han MAX_SLIDES=12, MAX_SECTIONS=20 va clamp thong so
        List<HeroSlideItem> tooManySlides = new ArrayList<>();
        for (int i = 0; i < 15; i++) {
            tooManySlides.add(new HeroSlideItem(
                    "s-" + i, "Slide " + i, "Sub", "kkphim", "phim-" + i,
                    "/api/media/bg.webp", "", "/api/media/desk.mp4",
                    i == 0 ? "/api/media/mob.mp4" : "javascript:alert(1)",
                    i == 0 ? "9:16" : "7:3",
                    "", -10, 150, true, null, null
            ));
        }
        List<HomeSectionConfig> tooManySections = new ArrayList<>();
        for (int i = 0; i < 25; i++) {
            tooManySections.add(new HomeSectionConfig(
                    "sec-" + i, "carousel", "Row " + i, "latest", "portrait",
                    false, 99, true, i, null
            ));
        }
        StudioConfig badDates = new StudioConfig(
                new HeroStudioConfig("video", true, true, true, true, "16:9",
                        1500, 100, 100, 100, 10, 5, "Xem", "Info",
                        List.of(new HeroSlideItem("bad", "Bad", "", "kkphim", "bad",
                                "", "", "", "", 50, 50, true,
                                "2026-06-02T00:00:00Z", "2026-06-01T00:00:00Z"))),
                tooManySections, ThemeStylingConfig.defaults(), NavFooterConfig.defaults()
        );
        assertThrows(IllegalArgumentException.class, () -> studio.saveDraft(badDates));

        StudioConfig draftInput = new StudioConfig(
                new HeroStudioConfig("video", true, false, true, true, "21:9",
                        1500, 100, 100, 100, 10, 120, "Phat ngay", "Thong tin", tooManySlides),
                tooManySections,
                new ThemeStylingConfig("dark", "#10b981", "#059669", "pill", "playfair",
                        "landscape", 10, 1, true),
                new NavFooterConfig("Tim nhanh...", "Studio Footer v2", "Mien tru v2", true, false)
        );
        StudioBundle drafted = studio.saveDraft(draftInput);
        assertTrue(drafted.hasUnpublishedChanges());
        assertEquals(AdminStudioModels.MAX_SLIDES, drafted.draft().hero().slides().size());
        assertEquals(0, drafted.draft().hero().slides().get(0).focalX());
        assertEquals(100, drafted.draft().hero().slides().get(0).focalY());
        assertEquals("/api/media/mob.mp4", drafted.draft().hero().slides().get(0).mobileVideoUrl());
        assertEquals("", drafted.draft().hero().slides().get(1).mobileVideoUrl());
        assertEquals("9:16", drafted.draft().hero().slides().get(0).mobileVideoAspect());
        assertEquals("auto", drafted.draft().hero().slides().get(1).mobileVideoAspect());
        assertEquals(1440, drafted.draft().hero().heightDesktopPx());
        assertEquals(AdminStudioModels.MAX_SECTIONS, drafted.draft().sections().size());
        assertEquals(24, drafted.draft().sections().get(0).limit());
        assertEquals(6, drafted.draft().theme().gridColumnsDesktop());
        assertEquals("light", studio.publicStudio().theme().defaultTheme());

        long vBefore = stateSvc.configVersion();
        StudioBundle pub1 = studio.publishDraft("Ban Tet", "admin1");
        assertFalse(pub1.hasUnpublishedChanges());
        assertEquals(2L, pub1.publishedVersion());
        assertEquals(1, pub1.revisions().size());
        assertTrue(stateSvc.configVersion() > vBefore);
        assertFalse(HeroStudioConfig.defaults().disableVideoOnMobile());
        assertEquals("#10b981", stateSvc.siteConfig().brandColor());
        assertEquals("dark", stateSvc.siteConfig().defaultTheme());
        assertEquals("Studio Footer v2", stateSvc.siteConfig().footerText());

        // Rollback ve v1 truoc khi ring-buffer day 10 phien ban
        String targetRollbackId = pub1.revisions().get(0).versionId();
        StudioBundle rolledBack = studio.rollback(targetRollbackId, "admin2");
        assertFalse(rolledBack.hasUnpublishedChanges());
        assertEquals("light", rolledBack.published().theme().defaultTheme());
        assertEquals("#e11d48", stateSvc.siteConfig().brandColor());
        assertEquals("Custom Seed Footer", stateSvc.siteConfig().footerText());
        assertThrows(ResourceNotFoundException.class, () -> studio.rollback("khong-ton-tai", "admin2"));

        // Xuat ban them 11 lan nua de kiem tra tran MAX_REVISIONS=10 va day phien ban cu nhat ra ngoai
        for (int i = 0; i < 11; i++) {
            StudioConfig next = new StudioConfig(
                    pub1.draft().hero(), pub1.draft().sections(),
                    new ThemeStylingConfig("light", "#10b98" + (i % 10), "#059669", "pill",
                            "be_vietnam", "auto", 5, 2, true),
                    new NavFooterConfig("Tim", "Footer #" + i, "Disclaimer", false, false)
            );
            studio.saveDraft(next);
            studio.publishDraft("Rev " + i, "admin1");
        }
        assertEquals(AdminStudioModels.MAX_REVISIONS, studio.getWorkspaceBundle().revisions().size());
        assertThrows(ResourceNotFoundException.class, () -> studio.rollback(targetRollbackId, "admin2"));

        // Khoi dong lai doc tu dia
        AdminStudioService reloaded = new AdminStudioService(props, mapper, stateSvc);
        assertEquals("light", reloaded.publicStudio().theme().defaultTheme());
        assertEquals(AdminStudioModels.MAX_REVISIONS, reloaded.getWorkspaceBundle().revisions().size());
        assertEquals("/api/media/mob.mp4", reloaded.getWorkspaceBundle().published().hero().slides().get(0).mobileVideoUrl());
        assertEquals("", reloaded.getWorkspaceBundle().published().hero().slides().get(1).mobileVideoUrl());
        assertEquals("9:16", reloaded.getWorkspaceBundle().published().hero().slides().get(0).mobileVideoAspect());
        assertEquals("auto", reloaded.getWorkspaceBundle().published().hero().slides().get(1).mobileVideoAspect());
    }

    // ------------------------------------------------------------------ Unit tests: Media Upload & FFmpeg Fallback

    @Test
    void mediaUploadGioiHan40MbMax150VaFallbackFfmpeg(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "media-token");
        AdminMediaService media = new AdminMediaService(props, mapper, "missing-ffmpeg-binary-xyz");

        MockMultipartFile img = new MockMultipartFile(
                "file", "hero-bg.png", "image/png", new byte[]{1, 2, 3, 4});
        var uploadedImg = media.upload(img, false, "editor1");
        assertEquals("image", uploadedImg.mediaKind());
        assertEquals("images/other", uploadedImg.folder());
        assertTrue(uploadedImg.fileName().startsWith("hero-bg-") && uploadedImg.fileName().endsWith(".png"));
        assertEquals("images/other/" + uploadedImg.fileName(), uploadedImg.relativePath());
        assertEquals("/api/media/" + uploadedImg.relativePath(), uploadedImg.publicUrl());
        assertNotNull(media.resolveReadableMediaPath(uploadedImg.relativePath()));

        // Video voi trimPreview=true nhung khong co ffmpeg -> fallback ve tep goc khong loi
        MockMultipartFile video = new MockMultipartFile(
                "file", "trailer.mp4", "video/mp4", "fake-mp4-bytes".getBytes(StandardCharsets.UTF_8));
        var uploadedVid = media.upload(video, true, "editor1");
        assertEquals("video", uploadedVid.mediaKind());
        assertEquals("videos/pc", uploadedVid.folder());
        assertFalse(uploadedVid.trimmedPreview());
        assertEquals("video/mp4", uploadedVid.mimeType());
        assertTrue(Files.exists(dir.resolve("media").resolve(uploadedVid.relativePath())));

        // Tu choi dinh dang nguy hiem & tep > 1GB
        MockMultipartFile exe = new MockMultipartFile(
                "file", "bad.exe", "application/octet-stream", new byte[]{1, 2});
        assertThrows(IllegalArgumentException.class, () -> media.upload(exe, false, "editor1"));

        assertEquals(1024L * 1024 * 1024, AdminMediaService.MAX_UPLOAD_BYTES);
        MultipartFile oversized = mock(MultipartFile.class);
        when(oversized.isEmpty()).thenReturn(false);
        when(oversized.getSize()).thenReturn(AdminMediaService.MAX_UPLOAD_BYTES + 1);
        assertThrows(IllegalArgumentException.class, () -> media.upload(oversized, false, "editor1"));

        // Lap day toi MAX_ASSETS=150 va kiem tra chan tep thu 151
        for (int i = 2; i < AdminMediaService.MAX_ASSETS; i++) {
            media.upload(new MockMultipartFile("file", "a" + i + ".webp", "image/webp", new byte[]{9}),
                    false, "bot");
        }
        assertEquals(AdminMediaService.MAX_ASSETS, media.listAssets().size());
        assertThrows(IllegalArgumentException.class, () -> media.upload(img, false, "bot"));
        assertTrue(media.deleteAsset(uploadedVid.relativePath()));
        assertFalse(Files.exists(dir.resolve("media").resolve(uploadedVid.relativePath())));
    }

    @Test
    void mediaSubfoldersReplaceReadableNameVaChongPathTraversal(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "media-sub-token");
        AdminMediaService media = new AdminMediaService(props, mapper, "missing-ffmpeg");

        // Dam bao cac thu muc con da duoc tao san khi khoi tao
        for (String sub : List.of("images/pc", "images/mobile", "images/logos", "images/other",
                "videos/pc", "videos/mobile", "subtitles")) {
            assertTrue(Files.isDirectory(dir.resolve("media").resolve(sub)), "Thieu thu muc " + sub);
        }

        // Ten tep tieng Viet co dau phai chuyen thanh slug doc duoc + 8 hex
        MockMultipartFile pcImg = new MockMultipartFile(
                "file", "Ảnh Banner Mới 2026.png", "image/png", new byte[]{10, 20, 30, 40});
        var savedPc = media.upload(pcImg, false, "images/pc", "editor1");
        assertEquals("images/pc", savedPc.folder());
        assertTrue(savedPc.fileName().matches("^anh-banner-moi-2026-[0-9a-f]{8}\\.png$"),
                "Ten tep thuc te: " + savedPc.fileName());
        assertEquals("images/pc/" + savedPc.fileName(), savedPc.relativePath());
        assertEquals("/api/media/" + savedPc.relativePath(), savedPc.publicUrl());

        var savedMobVid = media.upload(
                new MockMultipartFile("file", "Trailer Dọc.mp4", "video/mp4", new byte[]{1, 2, 3, 4, 5}),
                false, "videos/mobile", "editor1");
        assertEquals("videos/mobile", savedMobVid.folder());
        assertNotNull(media.findAsset(savedMobVid.relativePath()));
        assertNotNull(media.findAsset(savedMobVid.fileName()));

        // Tu choi thu muc khong hop le va path traversal
        assertThrows(IllegalArgumentException.class,
                () -> media.upload(pcImg, false, "../etc", "editor1"));
        assertThrows(IllegalArgumentException.class,
                () -> media.upload(pcImg, false, "images/unknown", "editor1"));
        assertNull(media.resolveReadableMediaPath("../custom-sources.json"));
        assertNull(media.resolveReadableMediaPath("images/../secret.png"));
        assertThrows(IllegalArgumentException.class,
                () -> media.deleteAsset("images/../secret.png"));

        // Replace cung phan mo rong: giu nguyen relativePath va publicUrl
        byte[] updatedPngBytes = new byte[]{99, 98, 97, 96, 95, 94};
        var replacedSameExt = media.replaceAsset(
                savedPc.relativePath(),
                new MockMultipartFile("file", "replaced.png", "image/png", updatedPngBytes),
                false, "editor2");
        assertEquals(savedPc.fileName(), replacedSameExt.fileName());
        assertEquals(savedPc.relativePath(), replacedSameExt.relativePath());
        assertEquals(savedPc.publicUrl(), replacedSameExt.publicUrl());
        assertEquals(updatedPngBytes.length, replacedSameExt.sizeBytes());
        assertArrayEquals(updatedPngBytes, Files.readAllBytes(dir.resolve("media").resolve(savedPc.relativePath())));

        // Replace khac loai (image -> video) phai bi tu choi
        assertThrows(IllegalArgumentException.class, () -> media.replaceAsset(
                savedPc.relativePath(),
                new MockMultipartFile("file", "clip.mp4", "video/mp4", new byte[]{1, 2, 3}),
                false, "editor2"));

        // Replace khac phan mo rong cung loai (png -> webp): giu cung thu muc, doi ten moi va xoa tep cu
        byte[] webpBytes = new byte[]{11, 22, 33};
        var replacedDiffExt = media.replaceAsset(
                savedPc.relativePath(),
                new MockMultipartFile("file", "banner-v2.webp", "image/webp", webpBytes),
                false, "editor2");
        assertEquals("images/pc", replacedDiffExt.folder());
        assertTrue(replacedDiffExt.fileName().endsWith(".webp"));
        assertFalse(Files.exists(dir.resolve("media").resolve(savedPc.relativePath())));
        assertTrue(Files.exists(dir.resolve("media").resolve(replacedDiffExt.relativePath())));

        // Xoa theo relativePath
        assertTrue(media.deleteAsset(replacedDiffExt.relativePath()));
        assertFalse(Files.exists(dir.resolve("media").resolve(replacedDiffExt.relativePath())));

        // Tuong thich nguoc JSON cu khong co folder & relativePath
        String legacyIndex = """
                {
                  "assets": [
                    {
                      "id": "asset-legacy1",
                      "fileName": "asset-legacy1.png",
                      "originalName": "old.png",
                      "mediaKind": "image",
                      "mimeType": "image/png",
                      "sizeBytes": 12,
                      "trimmedPreview": false,
                      "publicUrl": "/api/media/asset-legacy1.png",
                      "uploadedBy": "admin",
                      "createdAt": "2026-01-01T00:00:00Z"
                    }
                  ]
                }
                """;
        Files.writeString(dir.resolve("media-index.json"), legacyIndex);
        media.reloadFromDisk();
        assertEquals(1, media.listAssets().size());
        assertEquals("", media.listAssets().get(0).folder());
        assertEquals("asset-legacy1.png", media.listAssets().get(0).relativePath());
    }

    // ------------------------------------------------------------------ Unit tests: Extended Ads & Legacy Compat

    @Test
    void extendedAdsPlacementsIncludePathsTargetCountriesWeightedOrderVaLegacyJson(@TempDir Path dir)
            throws Exception {
        String legacyState = """
                {
                  "ads": [
                    {
                      "id": "legacy-ad-1",
                      "title": "Quang cao cu",
                      "placement": "header_banner",
                      "mediaType": "image",
                      "mediaUrl": "https://cdn.example/old.webp",
                      "targetUrl": "https://example.com",
                      "animationPreset": "none",
                      "deviceTarget": "all",
                      "isActive": true,
                      "priority": 60,
                      "allowClose": true,
                      "openInNewTab": true,
                      "skipDelaySeconds": 5,
                      "cooldownMinutes": 0,
                      "excludePaths": "/admin,/cms",
                      "impressions": 3,
                      "clicks": 1,
                      "createdAt": "2026-01-01T00:00:00Z"
                    }
                  ]
                }
                """;
        Files.writeString(dir.resolve("admin-state.json"), legacyState);
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "ads-token");
        AdminStateService svc = new AdminStateService(
                props, mapper, new NoOpCacheManager(), mock(MovieService.class));

        AdItem migrated = svc.adminAdsBundle().items().get(0);
        assertEquals("auto", migrated.anchorPosition());
        assertEquals(40, migrated.zIndex());
        assertEquals("top-right", migrated.closePosition());
        assertEquals(50, migrated.weight());
        assertTrue(svc.deleteAd("legacy-ad-1"));

        // Kiem tra includePaths & targetCountries + placement moi
        AdItem homeVnAd = svc.saveAd(new AdInput(
                null, "Interstitial Home VN", "interstitial", "image",
                "/api/media/a.webp", "", "https://example.com", "", "",
                "glow_pulse", "all", true, 90, true, true, 5, 10,
                null, null, "/admin,/cms", "Xem", "QC", 600, 400,
                "center", 12, -16, 80, "top-left", "/", "VN, SG", 5, 90, 0
        ));
        assertEquals("interstitial", homeVnAd.placement());
        assertEquals("center", homeVnAd.anchorPosition());
        assertEquals(80, homeVnAd.zIndex());
        assertEquals("VN,SG", homeVnAd.targetCountries());

        assertEquals(1, svc.publicPlacements("desktop", "/", false, "vn").placements().size());
        assertEquals(0, svc.publicPlacements("desktop", "/phim/mai", false, "vn").placements().size());
        assertEquals(0, svc.publicPlacements("desktop", "/", false, "US").placements().size());
        assertEquals(0, svc.publicPlacements("desktop", "/", false, null).placements().size());
        assertTrue(svc.deleteAd(homeVnAd.id()));

        // Kiem tra weighted priority ordering trong cung tang priority=50 va uu tien tang cao hon=90
        AdItem topTier = svc.saveAd(new AdInput(
                null, "Top Tier", "inline_section", "image", "/t.webp", "", "https://example.com",
                "", "", "none", "all", true, 90, true, true, 0, 0,
                null, null, "/admin", "", "QC", null, null,
                "auto", 0, 0, 40, "top-right", "", "", 0, 1, 0
        ));
        AdItem heavy = svc.saveAd(new AdInput(
                null, "Heavy 80", "inline_section", "image", "/a.webp", "", "https://example.com",
                "", "", "none", "all", true, 50, true, true, 0, 0,
                null, null, "/admin", "", "QC", null, null,
                "auto", 0, 0, 40, "top-right", "", "", 0, 80, 0
        ));
        AdItem light = svc.saveAd(new AdInput(
                null, "Light 20", "inline_section", "image", "/b.webp", "", "https://example.com",
                "", "", "none", "all", true, 50, true, true, 0, 0,
                null, null, "/admin", "", "QC", null, null,
                "auto", 0, 0, 40, "top-right", "", "", 0, 20, 0
        ));
        int heavySecondCount = 0;
        for (int i = 0; i < 100; i++) {
            List<AdItem> ranked = svc.publicPlacements("desktop", "/", false, "VN").placements();
            assertEquals(topTier.id(), ranked.get(0).id());
            if (ranked.get(1).id().equals(heavy.id())) {
                heavySecondCount++;
            }
        }
        assertTrue(heavySecondCount >= 72 && heavySecondCount <= 88,
                "Ky vong phan bo ~80/20, thuc te heavy dung thu hai: " + heavySecondCount + "/100");
        assertNotNull(light.id());
    }

    // ------------------------------------------------------------------ HTTP Integration Test (MockMvc)

    @Test
    void luongHttpTichHopStudioMediaRbacPublicSyncVaCfIpCountry() throws Exception {
        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType("application/json")
                        .content("""
                                {"username":"studioboss","password":"RootPassword123","displayName":"Boss"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String rootSession = objectMapper.readTree(setupRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"username":"adman","displayName":"Ad Man","role":"ad_manager","password":"AdPass123"}
                                """))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"username":"up01","displayName":"Uploader","role":"uploader","password":"UpPass123"}
                                """))
                .andExpect(status().isOk());

        String adSession = loginSession("adman", "AdPass123");
        String upSession = loginSession("up01", "UpPass123");

        // RBAC: uploader bi chan Studio & xoa Media, nhung xem Media duoc (qua quyen streaming); ad_manager xem Studio + CRUD Media duoc, sua Studio bi 403
        mockMvc.perform(get("/api/v1/admin/v2/studio").header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/v2/media").header("X-Admin-Session", upSession))
                .andExpect(status().isOk());
        mockMvc.perform(delete("/api/v1/admin/v2/media/non-existent.png").header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/admin/v2/studio").header("X-Admin-Session", adSession))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/admin/v2/studio/draft")
                        .header("X-Admin-Session", adSession)
                        .contentType("application/json")
                        .content("""
                                {"config":{"theme":{"brandColor":"#ef4444"}}}
                                """))
                .andExpect(status().isForbidden());

        // Media upload (ad_manager), serve cong khai /api/v1/media/** (200 + 206 Range), replace & delete
        byte[] pngBytes = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01};
        MockMultipartFile uploadFile = new MockMultipartFile("file", "banner.png", "image/png", pngBytes);
        MvcResult uploadRes = mockMvc.perform(multipart("/api/v1/admin/v2/media/upload")
                        .file(uploadFile)
                        .param("trimPreview", "false")
                        .param("folder", "images/pc")
                        .header("X-Admin-Session", adSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mediaKind").value("image"))
                .andExpect(jsonPath("$.data.folder").value("images/pc"))
                .andExpect(jsonPath("$.data.publicUrl", containsString("/api/media/images/pc/")))
                .andReturn();
        var uploadData = objectMapper.readTree(uploadRes.getResponse().getContentAsString()).path("data");
        String fileName = uploadData.path("fileName").asText();
        String relPath = uploadData.path("relativePath").asText();

        mockMvc.perform(get("/api/v1/media/" + relPath))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Accept-Ranges", "bytes"))
                .andExpect(content().bytes(pngBytes));
        mockMvc.perform(get("/api/v1/media/" + relPath)
                        .header("Range", "bytes=0-3"))
                .andExpect(status().isPartialContent())
                .andExpect(header().string("Accept-Ranges", "bytes"))
                .andExpect(header().string("Content-Range", "bytes 0-3/" + pngBytes.length))
                .andExpect(content().bytes(new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47}));
        mockMvc.perform(get("/api/v1/media/bad%20name.png"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/v1/media/images/..%2Fsecret.png"))
                .andExpect(status().isBadRequest());
        mockMvc.perform(get("/api/v1/media/images/pc/does-not-exist.png"))
                .andExpect(status().isNotFound());

        // Replace qua HTTP (/media/replace) giu nguyen duong dan
        byte[] replacedBytes = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x11, 0x22};
        mockMvc.perform(multipart("/api/v1/admin/v2/media/replace")
                        .file(new MockMultipartFile("file", "banner.png", "image/png", replacedBytes))
                        .param("path", relPath)
                        .param("trimPreview", "false")
                        .header("X-Admin-Session", adSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.relativePath").value(relPath))
                .andExpect(jsonPath("$.data.sizeBytes").value(replacedBytes.length));
        mockMvc.perform(get("/api/v1/media/" + relPath))
                .andExpect(status().isOk())
                .andExpect(content().bytes(replacedBytes));

        // Studio draft -> publish -> public sync -> rollback
        MvcResult beforePub = mockMvc.perform(get("/api/v1/admin/v2/studio")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andReturn();
        String defaultThemeBefore = objectMapper.readTree(beforePub.getResponse().getContentAsString())
                .path("data").path("published").path("theme").path("defaultTheme").asText();
        assertEquals("dark", defaultThemeBefore);

        mockMvc.perform(post("/api/v1/admin/v2/studio/draft")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {
                                  "config": {
                                    "hero": {
                                      "displayMode": "video",
                                      "slides": [
                                        {
                                          "id": "hero-1",
                                          "title": "Mai 2026",
                                          "desktopMediaUrl": "/api/media/%s",
                                          "mobileVideoUrl": "/api/media/hero-mobile.mp4",
                                          "focalX": 35,
                                          "focalY": 65,
                                          "enabled": true
                                        }
                                      ]
                                    },
                                    "theme": {
                                      "defaultTheme": "light",
                                      "brandColor": "#0ea5e9",
                                      "gridColumnsDesktop": 4
                                    },
                                    "navFooter": {
                                      "searchPlaceholder": "Tim phim ngay...",
                                      "footerText": "RapPhim Studio Live",
                                      "hideTvLink": true
                                    }
                                  }
                                }
                                """.formatted(fileName)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasUnpublishedChanges").value(true))
                .andExpect(jsonPath("$.data.draft.hero.slides[0].focalX").value(35))
                .andExpect(jsonPath("$.data.draft.hero.slides[0].mobileVideoUrl").value("/api/media/hero-mobile.mp4"));

        // Trang cong khai van giu ban cu truoc khi publish
        mockMvc.perform(get("/api/v1/studio/public"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.theme.defaultTheme").value("dark"));

        MvcResult pubRes = mockMvc.perform(post("/api/v1/admin/v2/studio/publish")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"note":"Xuat ban giao dien moi"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.hasUnpublishedChanges").value(false))
                .andExpect(jsonPath("$.data.publishedVersion").value(2))
                .andReturn();
        String revId = objectMapper.readTree(pubRes.getResponse().getContentAsString())
                .path("data").path("revisions").get(0).path("versionId").asText();

        mockMvc.perform(get("/api/v1/studio/public"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.theme.brandColor").value("#0ea5e9"))
                .andExpect(jsonPath("$.data.navFooter.hideTvLink").value(true));
        mockMvc.perform(get("/api/v1/site/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.site.brandColor").value("#0ea5e9"))
                .andExpect(jsonPath("$.data.studio.theme.gridColumnsDesktop").value(4));

        mockMvc.perform(post("/api/v1/admin/v2/studio/rollback/" + revId)
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.published.theme.defaultTheme").value("dark"));
        mockMvc.perform(get("/api/v1/studio/public"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.theme.defaultTheme").value("dark"));

        // Extended Ads placement + CF-IPCountry + includePaths qua HTTP
        mockMvc.perform(post("/api/v1/admin/ads")
                        .header("X-Admin-Session", adSession)
                        .contentType("application/json")
                        .content("""
                                {
                                  "title": "Midroll VN Watch",
                                  "placement": "player_midroll",
                                  "mediaType": "image",
                                  "mediaUrl": "/api/media/%s",
                                  "targetUrl": "https://example.com",
                                  "includePaths": "/xem",
                                  "targetCountries": "VN",
                                  "midrollAtSeconds": 180,
                                  "midrollMode": "interval",
                                  "midrollIntervalMinutes": 1,
                                  "maxAdsPerEpisode": 4,
                                  "isActive": true
                                }
                                """.formatted(fileName)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.midrollAtSeconds").value(180))
                .andExpect(jsonPath("$.data.midrollMode").value("interval"))
                .andExpect(jsonPath("$.data.midrollIntervalMinutes").value(1))
                .andExpect(jsonPath("$.data.maxAdsPerEpisode").value(4));

        // Placement moi: player_postroll va player_overlay duoc luu va chi ra o dung duong dan
        for (String[] pair : new String[][]{{"player_postroll", "/post-only"}, {"player_overlay", "/ov-only"}}) {
            mockMvc.perform(post("/api/v1/admin/ads")
                            .header("X-Admin-Session", adSession)
                            .contentType("application/json")
                            .content("""
                                    {
                                      "title": "%s",
                                      "placement": "%s",
                                      "mediaType": "image",
                                      "mediaUrl": "/api/media/%s",
                                      "targetUrl": "https://example.com",
                                      "includePaths": "%s",
                                      "isActive": true
                                    }
                                    """.formatted(pair[0], pair[0], fileName, pair[1])))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.placement").value(pair[0]));
            mockMvc.perform(get("/api/v1/layout/placements")
                            .param("path", pair[1])
                            .header("CF-IPCountry", "VN"))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.placements.length()").value(1))
                    .andExpect(jsonPath("$.data.placements[0].placement").value(pair[0]));
        }

        // VAST proxy chan SSRF: dia chi private / metadata / scheme la deu bi tu choi
        for (String bad : new String[]{"http://127.0.0.1:8080/x", "http://169.254.169.254/latest/meta-data/", "file:///etc/passwd"}) {
            mockMvc.perform(get("/api/v1/layout/vast-proxy").param("url", bad))
                    .andExpect(status().is4xxClientError());
        }

        // Mirror anh tu kho ngoai phai chan host la chong SSRF
        mockMvc.perform(post("/api/v1/admin/v2/tmdb/mirror")
                        .header("X-Admin-Session", adSession)
                        .contentType("application/json")
                        .content("""
                                {"imageUrl":"http://127.0.0.1:8080/api/media/a.jpg","suggestedName":"evil"}
                                """))
                .andExpect(status().isBadRequest());
        mockMvc.perform(post("/api/v1/admin/v2/tmdb/mirror")
                        .header("X-Admin-Session", adSession)
                        .contentType("application/json")
                        .content("""
                                {"imageUrl":"https://evil.example/a.jpg","suggestedName":"evil2"}
                                """))
                .andExpect(status().isBadRequest());

        mockMvc.perform(get("/api/v1/layout/placements")
                        .param("path", "/xem/mai")
                        .header("CF-IPCountry", "VN"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.placements.length()").value(1));
        mockMvc.perform(get("/api/v1/layout/placements")
                        .param("path", "/xem/mai")
                        .header("CF-IPCountry", "JP"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.placements.length()").value(0));

        // Xoa media theo ?path=: uploader van bi chan 403, ad_manager xoa thanh cong
        mockMvc.perform(delete("/api/v1/admin/v2/media")
                        .param("path", relPath)
                        .header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(delete("/api/v1/admin/v2/media")
                        .param("path", relPath)
                        .header("X-Admin-Session", adSession))
                .andExpect(status().isOk());
        mockMvc.perform(get("/api/v1/media/" + relPath))
                .andExpect(status().isNotFound());
    }

    @Test
    void publicArtworkClientTraCuuIMDbVaImportRemoteImage(@TempDir Path dir) throws Exception {
        byte[] dummyPng = new byte[]{(byte) 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a};
        HttpServer srv = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        String base = "http://127.0.0.1:" + srv.getAddress().getPort();
        srv.createContext("/catalog/movie/top/search=Doraemon.json", ex -> {
            byte[] body = """
                    {"metas":[{"id":"tt33512868","imdb_id":"tt33512868","name":"Doraemon: Art World Tales","releaseInfo":"2025"}]}
                    """.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        srv.createContext("/catalog/series/top/search=Doraemon.json", ex -> {
            byte[] body = """
                    {"metas":[]}
                    """.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        srv.createContext("/meta/movie/tt33512868.json", ex -> {
            byte[] body = """
                    {"meta":{"id":"tt33512868","imdb_id":"tt33512868","name":"Doraemon: Art World Tales","year":"2025"}}
                    """.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });
        srv.createContext("/", ex -> {
            String p = ex.getRequestURI().getPath();
            if (p.endsWith("/img")) {
                ex.getResponseHeaders().add("Content-Type", p.contains("/logo/") ? "image/png" : "image/jpeg");
                if ("HEAD".equalsIgnoreCase(ex.getRequestMethod())) {
                    ex.sendResponseHeaders(200, -1);
                } else {
                    ex.sendResponseHeaders(200, dummyPng.length);
                    ex.getResponseBody().write(dummyPng);
                }
            } else {
                ex.sendResponseHeaders(404, -1);
            }
            ex.close();
        });
        srv.start();
        try {
            ObjectMapper localMapper = new ObjectMapper();
            PublicArtworkClient client = PublicArtworkClient.forCustomBase(localMapper, base, base);
            List<ArtworkCandidate> found = client.searchCatalog("Doraemon", null, "all", 2025);
            assertEquals(1, found.size());
            assertEquals("tt33512868", found.get(0).imdbId());

            ArtworkGalleryResponse gallery = client.artworkGallery("movie", "tt33512868");
            assertEquals("cinemeta", gallery.source());
            assertFalse(gallery.backdrops().isEmpty());
            assertFalse(gallery.posters().isEmpty());
            assertFalse(gallery.logos().isEmpty());
            assertTrue(gallery.logos().get(0).fullUrl().contains("/logo/"));

            // OutboundUrlGuard phai chan IP noi bo ke ca khi TmdbProperties tro toi loopback.
            AdminMediaService media = new AdminMediaService(propsFor(dir, "art-tok"), localMapper, "missing-ffmpeg");
            TmdbProperties mockTmdbProps = new TmdbProperties(null, base, null, null, null);
            assertThrows(IllegalArgumentException.class, () -> media.importRemoteImage(
                    gallery.logos().get(0).fullUrl(), "doraemon-logo", "tester", mockTmdbProps));
        } finally {
            srv.stop(0);
        }
    }

    @Test
    void chuanHoaMediaScaleMoTaVaDongBoAnimeHeroConfig() {
        HeroSlideItem slide = new HeroSlideItem(
                "s1", "One Piece", "Đảo Hải Tặc", "kkphim", "dao-hai-tac",
                "https://phimimg.com/thumb.jpg", "", "", "", "auto", "",
                35, 65, 320, 72, 25, 84,
                "Hành trình tìm kho báu One Piece.", true,
                "2026-12-06T08:00:00Z", null
        );
        HeroSlideItem sanitized = HeroSlideItem.sanitize(slide, true);
        assertEquals(220, sanitized.mediaScale());
        assertEquals(72, sanitized.mobileFocalX());
        assertEquals(25, sanitized.mobileFocalY());
        assertEquals(84, sanitized.mobileMediaScale());
        assertEquals("Hành trình tìm kho báu One Piece.", sanitized.description());

        HeroStudioConfig nestedHero = new HeroStudioConfig(
                "video", true, false, true, false, "16:9",
                760, 600, 500, 44, 26, 80, "Xem anime", "Thông tin",
                List.of(sanitized)
        );
        AnimeStudioConfig anime = AnimeStudioConfig.sanitize(new AnimeStudioConfig(
                true, List.of(), "FALL", 2026, List.of(), List.of(),
                "slider", false, true, false, nestedHero
        ), true);
        assertNotNull(anime.hero());
        assertEquals(1, anime.heroSlides().size());
        assertEquals(220, anime.heroSlides().get(0).mediaScale());
        assertEquals("video", anime.heroDisplayMode());
        assertEquals("Hành trình tìm kho báu One Piece.", anime.hero().slides().get(0).description());
    }

    @Test
    void heroFrameCropVaSeparateOverlayFadeSerialization() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        String payload = """
                {
                  "displayMode": "video",
                  "gradientOpacity": 0,
                  "mobileGradientOpacity": 120,
                  "imageFadeHeightDesktopPct": 65,
                  "imageFadeHeightMobilePct": -5,
                  "videoGradientOpacity": 22,
                  "videoGradientOpacityMobile": 48,
                  "videoFadeHeightDesktopPct": 18,
                  "videoFadeHeightMobilePct": 95,
                  "slides": [
                    {
                      "id": "s-crop",
                      "title": "Demo Crop",
                      "desktopMediaUrl": "/api/media/images/pc/a.png",
                      "videoUrl": "/api/media/videos/pc/v.mp4",
                      "videoFocalX": 140,
                      "videoFocalY": -10,
                      "videoScale": 250,
                      "mobileVideoFocalX": 60,
                      "mobileVideoFocalY": 35,
                      "mobileVideoScale": 30,
                      "imageCrop": {"top": 12, "right": 55, "bottom": -4, "left": 8, "radius": 80},
                      "mobileImageCrop": {"top": 5, "right": 5, "bottom": 10, "left": 5, "radius": 16},
                      "videoCrop": {"top": 4, "right": 6, "bottom": 8, "left": 2, "radius": 24}
                    }
                  ]
                }
                """;
        HeroStudioConfig parsed = mapper.readValue(payload, HeroStudioConfig.class);
        HeroStudioConfig clean = HeroStudioConfig.sanitize(parsed, true);
        assertEquals(0, clean.gradientOpacity());
        assertEquals(100, clean.mobileGradientOpacity());
        assertEquals(65, clean.imageFadeHeightDesktopPct());
        assertEquals(0, clean.imageFadeHeightMobilePct());
        assertEquals(22, clean.videoGradientOpacity());
        assertEquals(48, clean.videoGradientOpacityMobile());
        assertEquals(18, clean.videoFadeHeightDesktopPct());
        assertEquals(95, clean.videoFadeHeightMobilePct());

        HeroSlideItem s = clean.slides().get(0);
        assertEquals(100, s.videoFocalX());
        assertEquals(0, s.videoFocalY());
        assertEquals(220, s.videoScale());
        assertEquals(60, s.mobileVideoFocalX());
        assertEquals(35, s.mobileVideoFocalY());
        assertEquals(40, s.mobileVideoScale());
        assertEquals(new FrameCropConfig(12, 40, 0, 8, 64), s.imageCrop());
        assertEquals(new FrameCropConfig(5, 5, 10, 5, 16), s.mobileImageCrop());
        assertEquals(new FrameCropConfig(4, 6, 8, 2, 24), s.videoCrop());
        assertEquals(FrameCropConfig.defaults(), s.mobileVideoCrop());

        // Dong bo tat ca 8 truong opacity/fade qua AnimeStudioConfig.sanitize
        AnimeStudioConfig anime = AnimeStudioConfig.sanitize(
                new AnimeStudioConfig(true, List.of(), "WINTER", 2026, List.of(), List.of(),
                        "video", true, true, true, clean),
                true);
        assertEquals(0, anime.hero().gradientOpacity());
        assertEquals(100, anime.hero().mobileGradientOpacity());
        assertEquals(65, anime.hero().imageFadeHeightDesktopPct());
        assertEquals(0, anime.hero().imageFadeHeightMobilePct());
        assertEquals(22, anime.hero().videoGradientOpacity());
        assertEquals(48, anime.hero().videoGradientOpacityMobile());
        assertEquals(18, anime.hero().videoFadeHeightDesktopPct());
        assertEquals(95, anime.hero().videoFadeHeightMobilePct());
        assertEquals(new FrameCropConfig(12, 40, 0, 8, 64), anime.hero().slides().get(0).imageCrop());

        // Round-trip JSON
        String json = mapper.writeValueAsString(clean);
        HeroStudioConfig roundTrip = mapper.readValue(json, HeroStudioConfig.class);
        assertEquals(clean, roundTrip);
    }

    @Test
    void videoExtsBuildFfmpegArgsFfprobeVaTvLogosPublicMedia(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "video-token");
        AdminMediaService media = new AdminMediaService(props, mapper, "missing-ffmpeg-binary-xyz");

        // VIDEO_EXTS chap nhan mp4, webm, mov, m4v, mkv, avi, ts, ogv
        for (String ext : List.of("mp4", "webm", "mov", "m4v", "mkv", "avi", "ts", "ogv")) {
            assertTrue(AdminMediaService.VIDEO_EXTS.contains(ext), "Thieu dinh dang " + ext);
        }
        var movAsset = media.upload(
                new MockMultipartFile("file", "promo.mov", "video/quicktime", new byte[]{1, 2, 3, 4}),
                false, false, "videos/pc", "editor1");
        assertEquals("video", movAsset.mediaKind());
        assertEquals("video/quicktime", movAsset.mimeType());
        assertFalse(movAsset.trimmedPreview());

        var mkvAsset = media.upload(
                new MockMultipartFile("file", "clip.mkv", "video/x-matroska", new byte[]{5, 6, 7, 8}),
                false, true, "videos/mobile", "editor1");
        assertEquals("video", mkvAsset.mediaKind());

        // buildFfmpegArgs: khong ep -an khi muteAudio=false, giu -map 0:v:0 -map 0:a:0? va -c:a aac
        Path src = dir.resolve("in.mov");
        Path dst = dir.resolve("out.mp4");
        List<String> argsWithAudio = AdminMediaService.buildFfmpegArgs(src, dst, true, false);
        assertFalse(argsWithAudio.contains("-an"));
        assertTrue(argsWithAudio.contains("-t"));
        assertTrue(argsWithAudio.contains("25"));
        assertTrue(argsWithAudio.contains("0:v:0"));
        assertTrue(argsWithAudio.contains("0:a:0?"));
        assertTrue(argsWithAudio.contains("-c:a"));
        assertTrue(argsWithAudio.contains("aac"));
        assertTrue(argsWithAudio.contains("yuv420p"));
        assertTrue(argsWithAudio.contains("+faststart"));

        // buildFfmpegArgs: chi them -an khi muteAudio=true
        List<String> argsMuted = AdminMediaService.buildFfmpegArgs(src, dst, true, true);
        assertTrue(argsMuted.contains("-an"));
        assertFalse(argsMuted.contains("-c:a"));

        // buildFfmpegArgs: normalize full duration (-c:v copy + aac, khong co -t)
        List<String> argsNormalize = AdminMediaService.buildFfmpegArgs("ffmpeg", src, dst, false, false, true);
        assertFalse(argsNormalize.contains("-t"));
        assertFalse(argsNormalize.contains("-an"));
        assertTrue(argsNormalize.contains("-c:v"));
        assertTrue(argsNormalize.contains("copy"));
        assertTrue(argsNormalize.contains("aac"));

        // ffprobe json parsing & browser-safe audio detection
        var parsedProbe = media.parseFfprobeJson("""
                {"streams":[{"codec_type":"video","codec_name":"h264"},{"codec_type":"audio","codec_name":"eac3"}]}
                """);
        assertTrue(parsedProbe.probed());
        assertEquals("h264", parsedProbe.videoCodec());
        assertEquals("eac3", parsedProbe.audioCodec());
        assertFalse(AdminMediaService.isBrowserSafeAudio("eac3"));
        assertFalse(AdminMediaService.isBrowserSafeAudio("ac3"));
        assertFalse(AdminMediaService.isBrowserSafeAudio("dts"));
        assertFalse(AdminMediaService.isBrowserSafeAudio("pcm_s16le"));
        assertTrue(AdminMediaService.isBrowserSafeAudio("aac"));

        // Thu muc images/tv-logos cho phep phuc vu qua PublicMediaController ma khong tinh vao MAX_ASSETS
        assertTrue(AdminMediaService.ALLOWED_FOLDERS.contains("images/tv-logos"));
        assertTrue(Files.isDirectory(dir.resolve("media").resolve("images").resolve("tv-logos")));

        byte[] tvLogoBytes = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A};
        Path tvLogosDir = webTempDir.resolve("media").resolve("images").resolve("tv-logos");
        Files.createDirectories(tvLogosDir);
        Files.write(tvLogosDir.resolve("vtv1-a1b2c3d4.png"), tvLogoBytes);
        mockMvc.perform(get("/api/v1/media/images/tv-logos/vtv1-a1b2c3d4.png"))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "image/png"))
                .andExpect(content().bytes(tvLogoBytes));
    }

    @Test
    void videoCompressionBoundsScaleFilterAnd200MbCap(@TempDir Path dir) throws Exception {
        assertEquals(240, AdminMediaService.FFMPEG_TIMEOUT_SECONDS);
        assertEquals(200L * 1024 * 1024, AdminMediaService.MAX_COMPRESSED_VIDEO_BYTES);

        // Scale filter: khong bao gio ha duoi 1080p, 4K ve 1080p, doc giu max 1920, <=1080p giu nguyen
        assertEquals("scale='min(1920,iw)':-2", AdminMediaService.buildScaleFilter(3840, 2160));
        assertEquals("scale=-2:'min(1920,ih)'", AdminMediaService.buildScaleFilter(2160, 3840));
        assertEquals("scale=trunc(iw/2)*2:trunc(ih/2)*2", AdminMediaService.buildScaleFilter(1920, 1080));
        assertEquals("scale=trunc(iw/2)*2:trunc(ih/2)*2", AdminMediaService.buildScaleFilter(1280, 720));

        Path src = dir.resolve("trailer.mp4");
        Path dst = dir.resolve("out.mp4");
        List<String> pass1Args = AdminMediaService.buildFfmpegArgs(
                "ffmpeg", src, dst, false, false, false, 3840, 2160, null);
        assertFalse(pass1Args.contains("-t"));
        assertTrue(pass1Args.contains("-crf"));
        assertTrue(pass1Args.contains("24"));
        assertTrue(pass1Args.contains("-threads"));
        assertTrue(pass1Args.contains("2"));
        assertTrue(pass1Args.contains("scale='min(1920,iw)':-2"));

        List<String> pass2Args = AdminMediaService.buildFfmpegArgs(
                "ffmpeg", src, dst, false, false, false, 1920, 1080, 2_500_000L);
        assertFalse(pass2Args.contains("-crf"));
        assertTrue(pass2Args.contains("-b:v"));
        assertTrue(pass2Args.contains("2500000"));
        assertTrue(pass2Args.contains("-maxrate"));
        assertTrue(pass2Args.contains("-bufsize"));
        assertTrue(pass2Args.contains("5000000"));
        assertTrue(pass2Args.contains("scale=trunc(iw/2)*2:trunc(ih/2)*2"));

        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "compress-token");
        List<Long> capturedBitrates = new ArrayList<>();
        AdminMediaService twoPassMedia = new AdminMediaService(props, mapper, "ffmpeg") {
            @Override
            VideoStreamProbe probeVideoStreams(Path file) {
                return new VideoStreamProbe(true, "h264", "aac", 3840, 2160, 120.0);
            }

            @Override
            boolean processVideoWithFfmpeg(Path s, Path d, boolean trimTo25s, boolean muteAudio,
                                           boolean copyVideo, int sourceWidth, int sourceHeight,
                                           Long targetVideoBitrateBps) {
                capturedBitrates.add(targetVideoBitrateBps);
                try (var out = java.nio.channels.FileChannel.open(d,
                        java.nio.file.StandardOpenOption.CREATE,
                        java.nio.file.StandardOpenOption.WRITE,
                        java.nio.file.StandardOpenOption.TRUNCATE_EXISTING)) {
                    long targetSize = targetVideoBitrateBps == null
                            ? AdminMediaService.MAX_COMPRESSED_VIDEO_BYTES + 1024
                            : 40L * 1024 * 1024;
                    out.position(targetSize - 1);
                    out.write(java.nio.ByteBuffer.wrap(new byte[]{1}));
                    return true;
                } catch (Exception ex) {
                    return false;
                }
            }
        };

        MockMultipartFile trailer = new MockMultipartFile(
                "file", "hero-4k.mp4", "video/mp4", new byte[]{1, 2, 3, 4});
        var saved = twoPassMedia.upload(trailer, false, "videos/pc", "editor1");
        assertEquals(2, capturedBitrates.size());
        assertNull(capturedBitrates.get(0));
        assertNotNull(capturedBitrates.get(1));
        assertTrue(capturedBitrates.get(1) >= 600_000L);
        assertFalse(saved.trimmedPreview());
        assertEquals(40L * 1024 * 1024, saved.sizeBytes());

        var probedWithMeta = twoPassMedia.parseFfprobeJson("""
                {"streams":[{"codec_type":"video","codec_name":"h264","width":3840,"height":2160}],"format":{"duration":"95.5"}}
                """);
        assertEquals(3840, probedWithMeta.width());
        assertEquals(2160, probedWithMeta.height());
        assertEquals(95.5, probedWithMeta.durationSec(), 0.01);

        // Tu choi neu ket qua cuoi cung van vuot qua 200 MB
        AdminMediaService alwaysTooBig = new AdminMediaService(props, mapper, "ffmpeg") {
            @Override
            VideoStreamProbe probeVideoStreams(Path file) {
                return new VideoStreamProbe(true, "h264", "aac", 1920, 1080, 120.0);
            }

            @Override
            boolean processVideoWithFfmpeg(Path s, Path d, boolean trimTo25s, boolean muteAudio,
                                           boolean copyVideo, int sourceWidth, int sourceHeight,
                                           Long targetVideoBitrateBps) {
                try (var out = java.nio.channels.FileChannel.open(d,
                        java.nio.file.StandardOpenOption.CREATE,
                        java.nio.file.StandardOpenOption.WRITE,
                        java.nio.file.StandardOpenOption.TRUNCATE_EXISTING)) {
                    out.position(AdminMediaService.MAX_COMPRESSED_VIDEO_BYTES + 2048);
                    out.write(java.nio.ByteBuffer.wrap(new byte[]{1}));
                    return true;
                } catch (Exception ex) {
                    return false;
                }
            }
        };
        IllegalArgumentException overLimitEx = assertThrows(IllegalArgumentException.class,
                () -> alwaysTooBig.upload(trailer, false, "videos/pc", "editor1"));
        assertTrue(overLimitEx.getMessage().contains("200 MB"));
    }

    @Test
    void publicMediaSupportsEtagConditional304IfRangeAnd8MbRangeCap() throws Exception {
        Path videosPc = webTempDir.resolve("media").resolve("videos").resolve("pc");
        Files.createDirectories(videosPc);

        // 1. Tep lon 9 MB de kiem tra tran chunk 8 MB khi Range: bytes=0-
        long nineMb = 9L * 1024 * 1024;
        Path largeMp4 = videosPc.resolve("hero-cache-9mb.mp4");
        try (var ch = java.nio.channels.FileChannel.open(largeMp4,
                java.nio.file.StandardOpenOption.CREATE,
                java.nio.file.StandardOpenOption.WRITE,
                java.nio.file.StandardOpenOption.TRUNCATE_EXISTING)) {
            ch.position(nineMb - 1);
            ch.write(java.nio.ByteBuffer.wrap(new byte[]{7}));
        }

        // 2. Tep nho 1 KB de kiem tra ETag, 304 Not Modified va If-Range
        byte[] smallBytes = new byte[1024];
        for (int i = 0; i < smallBytes.length; i++) {
            smallBytes[i] = (byte) (i & 0xFF);
        }
        Path smallMp4 = videosPc.resolve("hero-cache-small.mp4");
        Files.write(smallMp4, smallBytes);

        MvcResult fullRes = mockMvc.perform(get("/api/v1/media/videos/pc/hero-cache-small.mp4"))
                .andExpect(status().isOk())
                .andExpect(header().string("Accept-Ranges", "bytes"))
                .andExpect(header().string("Cache-Control", containsString("max-age=2592000")))
                .andExpect(header().string("Cache-Control", containsString("public")))
                .andExpect(header().exists("ETag"))
                .andExpect(header().exists("Last-Modified"))
                .andExpect(content().bytes(smallBytes))
                .andReturn();

        String eTag = fullRes.getResponse().getHeader("ETag");
        String lastModified = fullRes.getResponse().getHeader("Last-Modified");
        assertNotNull(eTag);
        assertTrue(eTag.startsWith("W/\""));
        assertNotNull(lastModified);

        // If-None-Match khop -> 304 Not Modified + cache headers, body rong
        mockMvc.perform(get("/api/v1/media/videos/pc/hero-cache-small.mp4")
                        .header("If-None-Match", eTag))
                .andExpect(status().isNotModified())
                .andExpect(header().string("ETag", eTag))
                .andExpect(header().string("Last-Modified", lastModified))
                .andExpect(header().string("Cache-Control", containsString("max-age=2592000")))
                .andExpect(content().bytes(new byte[0]));

        // If-None-Match sai -> 200 OK
        mockMvc.perform(get("/api/v1/media/videos/pc/hero-cache-small.mp4")
                        .header("If-None-Match", "W/\"0-0\""))
                .andExpect(status().isOk())
                .andExpect(content().bytes(smallBytes));

        // Range: bytes=0- tren tep 9 MB -> 206 Partial Content tra tron trong 1 request (tran 256 MB > 200 MB HeroBanner)
        MvcResult rangeLarge = mockMvc.perform(get("/api/v1/media/videos/pc/hero-cache-9mb.mp4")
                        .header("Range", "bytes=0-"))
                .andExpect(status().isPartialContent())
                .andExpect(header().exists("ETag"))
                .andExpect(header().exists("Last-Modified"))
                .andExpect(header().string("Accept-Ranges", "bytes"))
                .andExpect(header().string("Content-Range", "bytes 0-" + (nineMb - 1) + "/" + nineMb))
                .andReturn();
        assertEquals(nineMb, rangeLarge.getResponse().getContentAsByteArray().length);

        // If-Range khop ETag -> 206 Partial Content
        mockMvc.perform(get("/api/v1/media/videos/pc/hero-cache-small.mp4")
                        .header("Range", "bytes=0-99")
                        .header("If-Range", eTag))
                .andExpect(status().isPartialContent())
                .andExpect(header().string("Content-Range", "bytes 0-99/1024"))
                .andExpect(header().string("ETag", eTag));

        // If-Range khop Last-Modified -> 206 Partial Content
        mockMvc.perform(get("/api/v1/media/videos/pc/hero-cache-small.mp4")
                        .header("Range", "bytes=0-99")
                        .header("If-Range", lastModified))
                .andExpect(status().isPartialContent())
                .andExpect(header().string("Content-Range", "bytes 0-99/1024"));

        // If-Range khong khop -> 200 OK tra ve toan bo tep theo RFC 9110
        mockMvc.perform(get("/api/v1/media/videos/pc/hero-cache-small.mp4")
                        .header("Range", "bytes=0-99")
                        .header("If-Range", "W/\"999-0\""))
                .andExpect(status().isOk())
                .andExpect(header().string("ETag", eTag))
                .andExpect(content().bytes(smallBytes));
    }

    @Test
    void hlsFmp4ArgsAndMimeResolution(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminMediaService media = new AdminMediaService(propsFor(dir, "hls-tok"), mapper, "ffmpeg");

        assertEquals("application/vnd.apple.mpegurl", media.resolveMediaType("hls/demo/media.m3u8").toString());
        assertEquals("video/iso.segment", media.resolveMediaType("hls/demo/seg-001.m4s").toString());

        List<String> args = AdminMediaService.buildHlsFmp4Args(
                "ffmpeg",
                dir.resolve("input.mp4"),
                dir.resolve("hls-out"),
                true,
                true,
                3
        );
        assertTrue(args.contains("-an"));
        assertTrue(args.contains("fmp4"));
        assertTrue(args.contains("init.mp4"));
        assertTrue(args.contains("3"));
        assertTrue(args.stream().anyMatch(a -> a.endsWith("media.m3u8")));
    }

    @Test
    void themeStylingSiteBackgroundVaHeroVideoUrlCompat() throws Exception {
        ThemeStylingConfig defaults = ThemeStylingConfig.defaults();
        assertFalse(defaults.siteBackgroundEnabled());
        assertEquals("", defaults.siteBackgroundUrl());

        // Tuong thich nguoc constructor 9 va 32 tham so
        ThemeStylingConfig compat9 = new ThemeStylingConfig(
                "dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam", "portrait", 5, 2, true);
        assertFalse(compat9.siteBackgroundEnabled());
        assertEquals("", compat9.siteBackgroundUrl());

        ThemeStylingConfig compat32 = new ThemeStylingConfig(
                "dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam", "portrait", 5, 2, true,
                "off", "medium", true, "medium", "heavy", "medium", true,
                "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                true, "medium", "", "", AdminStudioModels.DEFAULT_SEASONAL_TARGETS,
                true, 65, 35, 15, 65);
        assertFalse(compat32.siteBackgroundEnabled());
        assertEquals("", compat32.siteBackgroundUrl());

        // Sanitize siteBackgroundUrl hop le va tu choi javascript: / //
        ThemeStylingConfig validBg = ThemeStylingConfig.sanitize(new ThemeStylingConfig(
                "dark", "#c9a45c", "#8a6a2f", "cinematic", "be_vietnam", "portrait", 5, 2, true,
                "off", "medium", true, "medium", "heavy", "medium", true,
                "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                true, "medium", "", "", AdminStudioModels.DEFAULT_SEASONAL_TARGETS,
                true, 65, 35, 15, 65, true, "https://pub-demo.r2.dev/bg/cinema.webp"));
        assertTrue(validBg.siteBackgroundEnabled());
        assertEquals("https://pub-demo.r2.dev/bg/cinema.webp", validBg.siteBackgroundUrl());

        ThemeStylingConfig invalidBg = new ObjectMapper().readValue("""
                {"siteBackgroundEnabled":true,"siteBackgroundUrl":"javascript:alert(1)"}
                """, ThemeStylingConfig.class);
        assertTrue(invalidBg.siteBackgroundEnabled());
        assertEquals("", ThemeStylingConfig.sanitize(invalidBg).siteBackgroundUrl());

        ThemeStylingConfig protoRelBg = new ObjectMapper().readValue("""
                {"siteBackgroundEnabled":true,"siteBackgroundUrl":"//evil.example/bg.png"}
                """, ThemeStylingConfig.class);
        assertEquals("", ThemeStylingConfig.sanitize(protoRelBg).siteBackgroundUrl());

        // Kiem tra HeroSlideItem.sanitizeVideoUrlOrEmbed voi R2, custom domain, /api/media/ va iframe:/embed:
        HeroSlideItem r2Slide = HeroSlideItem.sanitize(new HeroSlideItem(
                "s-r2", "R2", "", "kkphim", "phim-r2",
                "/api/media/images/pc/bg.webp", "",
                "https://pub-demo.r2.dev/videos/trailer.m3u8",
                "embed:https://cdn.anhuyphim.vn/embed/trailer",
                "9:16", "", 50, 50, true, null, null), false);
        assertEquals("https://pub-demo.r2.dev/videos/trailer.m3u8", r2Slide.videoUrl());
        assertEquals("embed:https://cdn.anhuyphim.vn/embed/trailer", r2Slide.mobileVideoUrl());

        HeroSlideItem iframeSlide = HeroSlideItem.sanitize(new HeroSlideItem(
                "s-if", "Iframe", "", "kkphim", "phim-if",
                "https://cdn.anhuyphim.vn/poster.webp", "",
                "iframe:https://player.anhuyphim.vn/v/1",
                "/api/media/videos/mobile/m.mp4",
                "auto", "", 50, 50, true, null, null), false);
        assertEquals("iframe:https://player.anhuyphim.vn/v/1", iframeSlide.videoUrl());
        assertEquals("/api/media/videos/mobile/m.mp4", iframeSlide.mobileVideoUrl());
    }

    @Test
    void shortDramaStudioTuongThichNguocJsonCuVaDuocBaoToanKhiLuuTop10Anime(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        // JSON studio-state.json cu chua co truong shortDramaStudio -> phai mac dinh enabled=true & Hero defaults
        String legacyStudioJson = """
                {
                  "hero": {"displayMode": "slider", "slides": []},
                  "sections": [],
                  "theme": {"defaultTheme": "dark"},
                  "navFooter": {"footerText": "99Phim"}
                }
                """;
        StudioConfig parsedLegacy = mapper.readValue(legacyStudioJson, StudioConfig.class);
        assertNotNull(parsedLegacy.shortDramaStudio());
        assertTrue(parsedLegacy.shortDramaStudio().enabled());
        assertNotNull(parsedLegacy.shortDramaStudio().hero());

        AdminProperties props = propsFor(dir, "sd-studio-token");
        AdminStateService stateSvc = new AdminStateService(
                props, mapper, new NoOpCacheManager(), mock(MovieService.class));
        AdminStudioService studio = new AdminStudioService(props, mapper, stateSvc);

        HeroSlideItem sdSlide = new HeroSlideItem(
                "sd-1", "Short Hero", "Sub", "phimngan", "phim-1",
                "/api/media/sd.webp", "", "", "", 50, 50, true, null, null);
        StudioConfig cur = studio.getWorkspaceBundle().draft();
        studio.saveDraft(new StudioConfig(
                cur.hero(), cur.sections(), cur.theme(), cur.navFooter(), cur.top10(), cur.animeStudio(),
                new ShortDramaStudioConfig(false, new HeroStudioConfig(
                        "video", true, true, true, false, "16:9",
                        780, 620, 520, 48, 28, 85, "Xem", "Chi tiết", List.of(sdSlide)))
        ));
        studio.publishDraft("Luu shortDramaStudio", "admin");

        studio.saveTop10AndPublish(cur.top10(), "admin");
        studio.saveAnimeStudioAndPublish(cur.animeStudio(), "admin");

        StudioConfig pub = studio.publicStudio();
        assertFalse(pub.shortDramaStudio().enabled());
        assertEquals(1, pub.shortDramaStudio().hero().slides().size());
        assertEquals("sd-1", pub.shortDramaStudio().hero().slides().get(0).id());
    }

    @Test
    void heroImageFrameHeightAndContentOffsetsClampingAndLegacyDeserialize() throws Exception {
        ObjectMapper mapper = new ObjectMapper();

        // 1. Gia tri mac dinh tren HeroStudioConfig.defaults()
        HeroStudioConfig defs = HeroStudioConfig.defaults();
        assertEquals(76, defs.imageFrameHeightMobilePct());
        assertEquals(0, defs.imageContentOffsetMobilePx());
        assertEquals(0, defs.imageContentOffsetDesktopPx());

        // 2. Payload cu thieu 3 truong moi -> mac dinh 76, 0, 0
        String legacyJson = """
                {
                  "displayMode": "static",
                  "heightDesktopPx": 760,
                  "slides": []
                }
                """;
        HeroStudioConfig parsedLegacy = mapper.readValue(legacyJson, HeroStudioConfig.class);
        assertEquals(76, parsedLegacy.imageFrameHeightMobilePct());
        assertEquals(0, parsedLegacy.imageContentOffsetMobilePx());
        assertEquals(0, parsedLegacy.imageContentOffsetDesktopPx());

        // 3. Kep gia tri bien (duoi min & tren max) khi deserialize va sanitize
        String outOfBoundsJson = """
                {
                  "displayMode": "slider",
                  "imageFrameHeightMobilePct": 15,
                  "imageContentOffsetMobilePx": -260,
                  "imageContentOffsetDesktopPx": 350
                }
                """;
        HeroStudioConfig clampedLower = HeroStudioConfig.sanitize(
                mapper.readValue(outOfBoundsJson, HeroStudioConfig.class), true);
        assertEquals(35, clampedLower.imageFrameHeightMobilePct());
        assertEquals(-200, clampedLower.imageContentOffsetMobilePx());
        assertEquals(240, clampedLower.imageContentOffsetDesktopPx());

        HeroStudioConfig clampedUpper = HeroStudioConfig.sanitize(
                mapper.readValue("""
                        {
                          "displayMode": "slider",
                          "imageFrameHeightMobilePct": 140,
                          "imageContentOffsetMobilePx": 500,
                          "imageContentOffsetDesktopPx": -999
                        }
                        """, HeroStudioConfig.class), true);
        assertEquals(100, clampedUpper.imageFrameHeightMobilePct());
        assertEquals(240, clampedUpper.imageContentOffsetMobilePx());
        assertEquals(-200, clampedUpper.imageContentOffsetDesktopPx());

        // 4. Gia tri hop le duoc giu nguyen qua AnimeStudioConfig, ShortDramaStudioConfig va round-trip JSON
        HeroStudioConfig custom = HeroStudioConfig.sanitize(
                mapper.readValue("""
                        {
                          "displayMode": "static",
                          "imageFrameHeightMobilePct": 68,
                          "imageContentOffsetMobilePx": -45,
                          "imageContentOffsetDesktopPx": 110
                        }
                        """, HeroStudioConfig.class), true);
        assertEquals(68, custom.imageFrameHeightMobilePct());
        assertEquals(-45, custom.imageContentOffsetMobilePx());
        assertEquals(110, custom.imageContentOffsetDesktopPx());

        AnimeStudioConfig anime = AnimeStudioConfig.sanitize(
                new AnimeStudioConfig(true, List.of(), "SPRING", 2026, List.of(), List.of(),
                        "static", true, true, true, custom), true);
        assertEquals(68, anime.hero().imageFrameHeightMobilePct());
        assertEquals(-45, anime.hero().imageContentOffsetMobilePx());
        assertEquals(110, anime.hero().imageContentOffsetDesktopPx());

        ShortDramaStudioConfig shortDrama = ShortDramaStudioConfig.sanitize(
                new ShortDramaStudioConfig(true, custom), true);
        assertEquals(68, shortDrama.hero().imageFrameHeightMobilePct());
        assertEquals(-45, shortDrama.hero().imageContentOffsetMobilePx());
        assertEquals(110, shortDrama.hero().imageContentOffsetDesktopPx());
        assertEquals("static", shortDrama.heroDisplayMode());

        // Dong bo 5 truong phang cua ShortDramaStudioConfig tu JSON StudioWorkspace
        ShortDramaStudioConfig flatShort = ShortDramaStudioConfig.sanitize(
                mapper.readValue("""
                        {
                          "enabled": true,
                          "heroDisplayMode": "video",
                          "heroAutoplay": false,
                          "heroMutedByDefault": false,
                          "heroLoop": false,
                          "heroSlides": [
                            {
                              "id": "sd-flat-1",
                              "title": "Short Flat",
                              "desktopMediaUrl": "/api/media/images/pc/sd.webp"
                            }
                          ]
                        }
                        """, ShortDramaStudioConfig.class), true);
        assertEquals("video", flatShort.hero().displayMode());
        assertFalse(flatShort.hero().autoplay());
        assertFalse(flatShort.hero().mutedByDefault());
        assertFalse(flatShort.hero().loop());
        assertEquals(1, flatShort.hero().slides().size());
        assertEquals(1, flatShort.heroSlides().size());

        HeroStudioConfig roundTrip = mapper.readValue(mapper.writeValueAsString(custom), HeroStudioConfig.class);
        assertEquals(custom, roundTrip);
    }

    @Test
    void midnightSlateSkinModeVaFooterSignalQrSanitize(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        ThemeStylingConfig legacyTheme = mapper.readValue("""
                {"defaultTheme":"dark","brandColor":"#c9a45c"}
                """, ThemeStylingConfig.class);
        assertEquals("classic", legacyTheme.uiSkinMode());

        ThemeStylingConfig invalidSkin = ThemeStylingConfig.sanitize(mapper.readValue("""
                {"defaultTheme":"dark","uiSkinMode":"unknown_skin"}
                """, ThemeStylingConfig.class));
        assertEquals("classic", invalidSkin.uiSkinMode());

        ThemeStylingConfig midnight = ThemeStylingConfig.sanitize(mapper.readValue("""
                {"defaultTheme":"dark","uiSkinMode":"MIDNIGHT_SLATE"}
                """, ThemeStylingConfig.class));
        assertEquals("midnight_slate", midnight.uiSkinMode());

        NavFooterConfig legacyNav = mapper.readValue("""
                {"footerText":"Custom Footer"}
                """, NavFooterConfig.class);
        assertTrue(legacyNav.footerQrEnabled());
        assertTrue(legacyNav.footerSignalBadgeEnabled());
        assertEquals(AdminStudioModels.DEFAULT_SIGNAL_GROUP_URL, legacyNav.footerSignalUrl());

        NavFooterConfig badUrlNav = NavFooterConfig.sanitize(mapper.readValue("""
                {"footerQrEnabled":false,"footerSignalBadgeEnabled":true,"footerSignalUrl":"javascript:alert(1)"}
                """, NavFooterConfig.class));
        assertFalse(badUrlNav.footerQrEnabled());
        assertTrue(badUrlNav.footerSignalBadgeEnabled());
        assertEquals(AdminStudioModels.DEFAULT_SIGNAL_GROUP_URL, badUrlNav.footerSignalUrl());

        NavFooterConfig slashBackslashNav = NavFooterConfig.sanitize(mapper.readValue("""
                {"footerSignalUrl":"/\\\\evil.example"}
                """, NavFooterConfig.class));
        assertEquals(AdminStudioModels.DEFAULT_SIGNAL_GROUP_URL, slashBackslashNav.footerSignalUrl());

        AdminProperties props = propsFor(dir, "studio-token");
        AdminStateService stateSvc = new AdminStateService(
                props, mapper, new NoOpCacheManager(), mock(MovieService.class));
        AdminStudioService studio = new AdminStudioService(props, mapper, stateSvc);
        StudioConfig cur = studio.getWorkspaceBundle().draft();
        ThemeStylingConfig nextTheme = new ThemeStylingConfig(
                cur.theme().defaultTheme(), cur.theme().brandColor(), cur.theme().lightBrandColor(),
                cur.theme().borderRadiusPreset(), cur.theme().fontPreset(), cur.theme().cardStyle(),
                cur.theme().gridColumnsDesktop(), cur.theme().gridColumnsMobile(), cur.theme().enableHoverPreview(),
                cur.theme().seasonalEffect(), cur.theme().seasonalIntensity(), cur.theme().winterFrostBorder(),
                cur.theme().winterCardFrost(), cur.theme().winterSectionFrost(), cur.theme().winterPanelFrost(),
                cur.theme().fallLeafAccumulation(), cur.theme().springStyle(), cur.theme().summerSunIntensity(),
                cur.theme().summerFocusGlow(), cur.theme().fallLeafStyle(), cur.theme().rainStyle(),
                cur.theme().rainCardDrip(), cur.theme().rainThunderEnabled(), cur.theme().rainThunderFrequency(),
                cur.theme().seasonalHideLabel(), cur.theme().seasonalShowLabel(), cur.theme().seasonalTargets(),
                cur.theme().seasonalSoundEnabled(), cur.theme().seasonalSoundVolume(),
                cur.theme().moonlightDarkness(), cur.theme().moonlightCardDim(), cur.theme().moonlightBrightness(),
                cur.theme().siteBackgroundEnabled(), cur.theme().siteBackgroundUrl(), "midnight_slate"
        );
        NavFooterConfig nextNav = new NavFooterConfig(
                cur.navFooter().searchPlaceholder(), cur.navFooter().footerText(), cur.navFooter().footerDisclaimer(),
                cur.navFooter().hideTvLink(), cur.navFooter().hideWatchRoomLink(), cur.navFooter().hideShortDramaLink(),
                true, false, "https://signal.group/#CjQKTestGroup"
        );
        studio.saveDraft(new StudioConfig(
                cur.hero(), cur.sections(), nextTheme, nextNav,
                cur.top10(), cur.animeStudio(), cur.shortDramaStudio()
        ));
        studio.publishDraft("Bat Midnight Slate va Signal QR", "admin");
        StudioConfig pub = studio.publicStudio();
        assertEquals("midnight_slate", pub.theme().uiSkinMode());
        assertTrue(pub.navFooter().footerQrEnabled());
        assertFalse(pub.navFooter().footerSignalBadgeEnabled());
        assertEquals("https://signal.group/#CjQKTestGroup", pub.navFooter().footerSignalUrl());

        ThemeStylingConfig customColors = ThemeStylingConfig.sanitize(mapper.readValue("""
                {
                  "uiSkinMode": "midnight_slate",
                  "heroFadeColor": "#112233",
                  "pageBgColor": "#141824",
                  "surfaceColor": "#1f2433",
                  "footerBgColor": "#0c0f17",
                  "footerElementColor": "javascript:bad"
                }
                """, ThemeStylingConfig.class));
        assertEquals("#112233", customColors.heroFadeColor());
        assertEquals("#141824", customColors.pageBgColor());
        assertEquals("#1f2433", customColors.surfaceColor());
        assertEquals("#0c0f17", customColors.footerBgColor());
        assertEquals("", customColors.footerElementColor());
    }

    @Test
    void shortDramaAdPlacementsVaPrerollGate(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "short-ads-token");
        AdminStateService svc = new AdminStateService(
                props, mapper, new NoOpCacheManager(), mock(MovieService.class));

        List<String> shortPlacements = List.of(
                "short_preroll", "short_feed_ad", "short_midroll",
                "short_popup", "short_pause", "short_overlay"
        );
        for (String placement : shortPlacements) {
            AdItem saved = svc.saveAd(new AdInput(
                    null, "Short Ad " + placement, placement, "image",
                    "/api/media/a.webp", "", "https://example.com", "", "",
                    "none", "all", true, 50, true, true, 5, 0,
                    null, null, "/admin,/cms", "Xem", "QC", null, null,
                    "auto", 0, 0, 40, "top-right", "", "", 0, 50, 0
            ));
            assertEquals(placement, saved.placement());
        }

        // Khi prerollEnabled=true -> ca 6 vi tri deu tra ve
        svc.updateAdsConfig(new AdminStateService.AdsConfig(true, true, true, false, 90));
        assertEquals(6, svc.publicPlacements("mobile", "/phim-ngan", false, "VN").placements().size());

        // Khi prerollEnabled=false -> short_preroll, short_midroll, short_feed_ad bi an, 3 vi tri con lai van hien
        svc.updateAdsConfig(new AdminStateService.AdsConfig(true, true, false, false, 90));
        List<String> activeWhenPrerollOff = svc.publicPlacements("mobile", "/phim-ngan", false, "VN")
                .placements().stream().map(AdItem::placement).sorted().toList();
        assertEquals(List.of("short_overlay", "short_pause", "short_popup"), activeWhenPrerollOff);
    }

    @Test
    void heroOverlayScrimSeamFadeHeightAndAdultHeroPersistAcrossStudioSections(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "adult-hero-fade-token");
        AdminStateService stateSvc = new AdminStateService(
                props, mapper, new NoOpCacheManager(), mock(MovieService.class));
        AdminStudioService studio = new AdminStudioService(props, mapper, stateSvc);

        String heroJson = """
                {
                  "displayMode": "video",
                  "heightDesktopPx": 920,
                  "heightTabletPx": 700,
                  "heightMobilePx": 640,
                  "gradientOpacity": 0,
                  "mobileGradientOpacity": 0,
                  "imageFadeHeightDesktopPct": 12,
                  "imageFadeHeightMobilePct": 15,
                  "videoGradientOpacity": 0,
                  "videoGradientOpacityMobile": 18,
                  "videoFadeHeightDesktopPct": 22,
                  "videoFadeHeightMobilePct": 26,
                  "imageScrimOpacityPct": 44,
                  "mobileScrimOpacityPct": 37,
                  "videoScrimOpacityPct": 29,
                  "videoScrimOpacityMobilePct": 51,
                  "mobileSeamFadeOpacityPct": 16,
                  "mobileSeamFadeHeightPct": 31
                }
                """;
        HeroStudioConfig parsedAdultHero = mapper.readValue(heroJson, HeroStudioConfig.class);

        // 1. Luu rieng HeroBanner Phim 18+ va kiem tra khong roi 6 truong scrim/seam hay height
        studio.saveAdultHeroAndPublish(parsedAdultHero, "admin");
        studio.reloadFromDisk();

        HeroStudioConfig liveAdult = studio.publicStudio().adultHero();
        assertEquals("video", liveAdult.displayMode());
        assertEquals(920, liveAdult.heightDesktopPx());
        assertEquals(700, liveAdult.heightTabletPx());
        assertEquals(640, liveAdult.heightMobilePx());
        assertEquals(44, liveAdult.imageScrimOpacityPct());
        assertEquals(37, liveAdult.mobileScrimOpacityPct());
        assertEquals(29, liveAdult.videoScrimOpacityPct());
        assertEquals(51, liveAdult.videoScrimOpacityMobilePct());
        assertEquals(16, liveAdult.mobileSeamFadeOpacityPct());
        assertEquals(31, liveAdult.mobileSeamFadeHeightPct());

        // 2. Luu Anime Studio va Short Drama Studio cung bao toan 6 truong scrim/seam + giu nguyen adultHero
        AnimeStudioConfig animeInput = new AnimeStudioConfig(
                true, List.of(), "SPRING", 2026, List.of(), List.of(),
                "video", true, true, true, parsedAdultHero
        );
        studio.saveAnimeStudioAndPublish(animeInput, "admin");
        ShortDramaStudioConfig shortInput = new ShortDramaStudioConfig(true, parsedAdultHero);
        studio.saveShortDramaStudioAndPublish(shortInput, "admin");

        StudioConfig afterAll = studio.publicStudio();
        assertEquals(44, afterAll.animeStudio().hero().imageScrimOpacityPct());
        assertEquals(16, afterAll.animeStudio().hero().mobileSeamFadeOpacityPct());
        assertEquals(31, afterAll.shortDramaStudio().hero().mobileSeamFadeHeightPct());
        assertEquals(37, afterAll.shortDramaStudio().hero().mobileScrimOpacityPct());
        assertEquals(16, afterAll.adultHero().mobileSeamFadeOpacityPct());
    }

    @Test
    void themeStylingConfigPreviewFieldsDefaultsLegacyAndClamping() throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        ThemeStylingConfig defs = ThemeStylingConfig.defaults();
        assertTrue(defs.previewDesktopEnabled());
        assertTrue(defs.previewMobileEnabled());
        assertTrue(defs.previewAutoplayTrailer());
        assertEquals(300, defs.previewHoverDelayMs());
        assertEquals(500, defs.previewLongPressMs());
        assertEquals("tap", defs.previewMobilePopupMode());
        assertTrue(defs.previewTvEnabled());
        assertTrue(defs.previewProgressBar());

        String legacyThemeJson = """
                {
                  "defaultTheme": "dark",
                  "brandColor": "#c9a45c"
                }
                """;
        ThemeStylingConfig parsedLegacy = mapper.readValue(legacyThemeJson, ThemeStylingConfig.class);
        assertTrue(parsedLegacy.previewDesktopEnabled());
        assertTrue(parsedLegacy.previewMobileEnabled());
        assertTrue(parsedLegacy.previewAutoplayTrailer());
        assertEquals(300, parsedLegacy.previewHoverDelayMs());
        assertEquals(500, parsedLegacy.previewLongPressMs());
        assertEquals("tap", parsedLegacy.previewMobilePopupMode());
        assertTrue(parsedLegacy.previewTvEnabled());
        assertTrue(parsedLegacy.previewProgressBar());

        String clampedJson = """
                {
                  "previewDesktopEnabled": false,
                  "previewMobileEnabled": true,
                  "previewAutoplayTrailer": false,
                  "previewHoverDelayMs": 50,
                  "previewLongPressMs": 2500
                }
                """;
        ThemeStylingConfig clamped = ThemeStylingConfig.sanitize(mapper.readValue(clampedJson, ThemeStylingConfig.class));
        assertFalse(clamped.previewDesktopEnabled());
        assertTrue(clamped.previewMobileEnabled());
        assertFalse(clamped.previewAutoplayTrailer());
        assertEquals(150, clamped.previewHoverDelayMs());
        assertEquals(1200, clamped.previewLongPressMs());
    }

    private String loginSession(String username, String password) throws Exception {
        MvcResult res = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType("application/json")
                        .content("""
                                {"username":"%s","password":"%s"}
                                """.formatted(username, password)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(res.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }
}
