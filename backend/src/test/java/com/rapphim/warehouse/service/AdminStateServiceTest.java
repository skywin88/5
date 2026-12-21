package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService.AdInput;
import com.rapphim.warehouse.service.AdminStateService.AdItem;
import com.rapphim.warehouse.service.AdminStateService.AdsConfig;
import com.rapphim.warehouse.service.AdminStateService.AuthPrincipal;
import com.rapphim.warehouse.service.AdminStateService.CrawlConfigInput;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.AdminStateService.MovieOverrideInput;
import com.rapphim.warehouse.service.AdminStateService.PublicPlacementsResponse;
import com.rapphim.warehouse.service.AdminStateService.SiteConfig;
import com.rapphim.warehouse.service.AdminStateService.StaffInput;
import com.rapphim.warehouse.service.AdminStateService.UserRecord;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.cache.support.NoOpCacheManager;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;

class AdminStateServiceTest {

    @TempDir
    Path tempDir;

    private AdminStateService newService(String token) {
        AdminProperties props = new AdminProperties(
                token,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        return new AdminStateService(props, new ObjectMapper(), new NoOpCacheManager(), mock(MovieService.class));
    }

    @Test
    void quanLyQuangCaoLichHienThiVipThietBiVaTelemetry() {
        AdminStateService svc = newService("secret-admin-token");
        long v1 = svc.configVersion();

        AdItem desktopBanner = svc.saveAd(new AdInput(
                null, "Banner Dau Trang", "header_banner", "image",
                "https://cdn.example/banner.webp", null, "https://target.example",
                null, null, "glow_pulse", "desktop", true, 90,
                true, true, 5, 0,
                Instant.now().minusSeconds(300).toString(),
                Instant.now().plusSeconds(3600).toString(),
                "/admin,/cms", "Xem ngay", "Tài trợ", 970, 90
        ));

        AdItem expiredAd = svc.saveAd(new AdInput(
                null, "Banner Het Han", "catfish_bottom", "image",
                "https://cdn.example/old.webp", null, "https://target.example",
                null, null, "none", "all", true, 50,
                true, true, 5, 0,
                Instant.now().minusSeconds(7200).toString(),
                Instant.now().minusSeconds(60).toString(),
                "/admin,/cms", null, null, null, null
        ));

        assertTrue(svc.configVersion() > v1);

        PublicPlacementsResponse desktopRes = svc.publicPlacements("desktop", "/duyet", false);
        assertEquals(1, desktopRes.placements().size());
        assertEquals(desktopBanner.id(), desktopRes.placements().get(0).id());

        assertEquals(0, svc.publicPlacements("mobile", "/", false).placements().size());
        assertEquals(0, svc.publicPlacements("desktop", "/admin", false).placements().size());
        assertEquals(0, svc.publicPlacements("desktop", "/", true).placements().size());

        svc.recordAdTelemetry(desktopBanner.id(), "impression");
        svc.recordAdTelemetry(desktopBanner.id(), "click");
        AdItem updated = svc.adminAdsBundle().items().stream()
                .filter(a -> a.id().equals(desktopBanner.id())).findFirst().orElseThrow();
        assertEquals(1L, updated.impressions());
        assertEquals(1L, updated.clicks());

        svc.updateAdsConfig(new AdsConfig(false, true, true, false, 90));
        assertFalse(svc.publicPlacements("desktop", "/", false).enabled());
        assertTrue(svc.deleteAd(expiredAd.id()));
    }

    @Test
    void xacThucVaPhanQuyenBonCapPlusSiteConfigVaOverride() {
        AdminStateService svc = newService("master-secret");
        assertFalse(svc.needsInitialSetup());

        AuthPrincipal master = svc.authenticate("master-secret", null, null, "127.0.0.1");
        assertEquals("superadmin", master.role());

        svc.saveStaff(new StaffInput("editor01", "Bien Tap", "editor", "pass1234", true));
        AuthPrincipal editor = svc.authenticate(null, "editor01", "pass1234", "127.0.0.1");
        assertEquals("editor", editor.role());

        assertThrows(ForbiddenRoleException.class,
                () -> svc.verifyRequest(null, editor.sessionToken(), "admin"));
        assertDoesNotThrow(() -> svc.verifyRequest(null, editor.sessionToken(), "editor"));
        assertThrows(UnauthorizedException.class,
                () -> svc.verifyRequest("wrong-token", "invalid-session", "moderator"));

        SiteConfig site = svc.updateSiteConfig(new SiteConfig(
                "RapPhim Pro", "Slogan moi", "/logo.png", "",
                true, "Bao tri luc 2h", "/thong-bao",
                "Neu cham hay doi nguon", "Footer", false, "", "dark", "#f59e0b"
        ));
        assertEquals("RapPhim Pro", site.siteName());
        assertTrue(site.headerAnnouncementEnabled());

        svc.saveMember(new UserRecord("u1", "Khach VIP", "vip", null, false, "", "", null));
        assertEquals(1, svc.usersPayload().members().size());

        svc.saveMovieOverride(new MovieOverrideInput("kkphim", "mai", false, true, "HOT", null, null, null));
        assertTrue(svc.publicSitePayload().movieOverrides().containsKey("kkphim:mai"));

        svc.updateCrawlConfig(new CrawlConfigInput(true, 30, 3));
        assertTrue(svc.crawlConfig().autoSyncEnabled());
    }

    @Test
    void huyHieuFooterVietNamMacDinhVaCapNhatTrongSiteConfig() {
        SiteConfig defaults = SiteConfig.defaults();
        assertTrue(defaults.footerBadgeEnabled());
        assertEquals(SiteConfig.DEFAULT_FOOTER_BADGE_TEXT, defaults.footerBadgeText());

        AdminStateService svc = newService("badge-secret");
        assertTrue(svc.siteConfig().footerBadgeEnabled());
        assertEquals(SiteConfig.DEFAULT_FOOTER_BADGE_TEXT, svc.siteConfig().footerBadgeText());

        SiteConfig updated = svc.updateSiteConfig(new SiteConfig(
                "99Phim", "Slogan", "", "",
                false, "", "", "",
                "Footer", false, "", "dark", "#c9a45c", "kkphim",
                false, "  Tôi yêu Việt Nam  "
        ));
        assertFalse(updated.footerBadgeEnabled());
        assertEquals("Tôi yêu Việt Nam", updated.footerBadgeText());

        svc.reloadFromDisk();
        assertFalse(svc.siteConfig().footerBadgeEnabled());
        assertEquals("Tôi yêu Việt Nam", svc.siteConfig().footerBadgeText());

        SiteConfig cleared = svc.updateSiteConfig(new SiteConfig(
                "99Phim", "Slogan", "", "",
                false, "", "", "",
                "Footer", false, "", "dark", "#c9a45c", "kkphim",
                true, "   "
        ));
        assertTrue(cleared.footerBadgeEnabled());
        assertEquals("", cleared.footerBadgeText());

        String overLimit = "A".repeat(150);
        SiteConfig capped = svc.updateSiteConfig(new SiteConfig(
                "99Phim", "Slogan", "", "",
                false, "", "", "",
                "Footer", false, "", "dark", "#c9a45c", "kkphim",
                true, overLimit
        ));
        assertEquals(120, capped.footerBadgeText().length());

        SiteConfig legacyJson = new ObjectMapper().readValue("""
                {"siteName":"99Phim","defaultBrowseProvider":"kkphim"}
                """, SiteConfig.class);
        assertTrue(legacyJson.footerBadgeEnabled());
        assertEquals(SiteConfig.DEFAULT_FOOTER_BADGE_TEXT, legacyJson.footerBadgeText());
    }

    @Test
    void movieOverrideViewAspectLuuVaGiuNguyenKhiUpsertLogo() {
        AdminStateService svc = newService("aspect-secret");

        var savedVertical = svc.saveMovieOverride(new MovieOverrideInput(
                "kkphim", "phim-doc", false, true, "DOC", null, null, null,
                "12345", "movie", null, "auto", "inherit", null, "vertical"
        ));
        assertEquals("vertical", savedVertical.viewAspect());

        // Goi upsertLogoOverride khong duoc lam mat viewAspect da luu
        var afterLogo = svc.upsertLogoOverride(
                "kkphim", "phim-doc", "12345", "movie",
                "/api/media/images/logos/doc.png", "custom", "show"
        );
        assertEquals("vertical", afterLogo.viewAspect());

        svc.reloadFromDisk();
        assertEquals("vertical", svc.movieOverridesMap().get("kkphim:phim-doc").viewAspect());

        // Doi sang landscape va kiem tra fallback khi input viewAspect rong/null hoac khong hop le
        var savedLandscape = svc.saveMovieOverride(new MovieOverrideInput(
                "kkphim", "phim-doc", false, true, "DOC", null, null, null,
                null, null, null, null, null, null, "  LANDSCAPE  "
        ));
        assertEquals("landscape", savedLandscape.viewAspect());

        var preservedOnBlank = svc.saveMovieOverride(new MovieOverrideInput(
                "kkphim", "phim-doc", false, true, "DOC", null, null, null
        ));
        assertEquals("landscape", preservedOnBlank.viewAspect());

        var resetOnInvalid = svc.saveMovieOverride(new MovieOverrideInput(
                "kkphim", "phim-doc", false, true, "DOC", null, null, null,
                null, null, null, null, null, null, "square"
        ));
        assertEquals("auto", resetOnInvalid.viewAspect());

        // Tuong thich nguoc constructor 10 va 16 tham so cua MovieOverride
        var legacy10 = new AdminStateService.MovieOverride(
                "kkphim:cu", "kkphim", "cu", false, false, "", "", "", "", "2026-12-14T10:00:00Z");
        assertEquals("auto", legacy10.viewAspect());
        var legacy16 = new AdminStateService.MovieOverride(
                "kkphim:cu2", "kkphim", "cu2", false, false, "", "", "", "", "2026-12-14T10:00:00Z",
                "", "", "", "auto", "inherit", "");
        assertEquals("auto", legacy16.viewAspect());
    }
}
