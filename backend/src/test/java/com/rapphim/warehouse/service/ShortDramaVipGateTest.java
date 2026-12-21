package com.rapphim.warehouse.service;

import com.rapphim.warehouse.dto.Episode;
import com.rapphim.warehouse.dto.EpisodeServer;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import com.rapphim.warehouse.web.MovieController;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import java.util.List;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu cong VIP cho Phim Ngan (phimngan / short-*):
 * Tap 1 luon mo khoa cho khach & tai khoan thuong; Tap 2+ bi xoa link va vipLocked=true khi !vipActive.
 */
class ShortDramaVipGateTest {

    private static MovieDetail sampleShortMovie(String provider) {
        Episode ep1 = new Episode(
                "Tập 1", "tap-1", "tap1.mp4",
                "https://embed.example/ep1", "https://cdn.example/ep1/index.m3u8",
                "https://cdn.example/ep1.mp4", List.of()
        );
        Episode ep2 = new Episode(
                "Tập 2", "tap-2", "tap2.mp4",
                "https://embed.example/ep2", "https://cdn.example/ep2/index.m3u8",
                "https://cdn.example/ep2.mp4", List.of()
        );
        Episode ep3 = new Episode(
                "Tập 3", "tap-3", "tap3.mp4",
                "https://embed.example/ep3", "https://cdn.example/ep3/index.m3u8",
                null, List.of()
        );
        return new MovieDetail(
                "short-1", "tong-tai-ba-dao", "Tổng Tài Bá Đạo", "CEO",
                "Mo ta phim ngan", "https://cdn.example/poster.jpg", "https://cdn.example/thumb.jpg",
                null, 2026, "phim-ngan", "ongoing", "HD", "Vietsub", "3 tập", "Tập 3", "3",
                List.of(), List.of(), List.of(), List.of(),
                List.of(new EpisodeServer("Vietsub #1", List.of(ep1, ep2, ep3))),
                null, null, provider, "2026-12-18T00:00:00Z"
        );
    }

    @Test
    void applyVipEpisodeGateMasksCopyWithoutMutatingCachedOriginal() {
        MovieDetail cached = sampleShortMovie("phimngan");

        MovieDetail nonVip = ShortDramaService.applyVipEpisodeGate(cached, false);
        assertNotSame(cached, nonVip);

        List<Episode> maskedEps = nonVip.servers().get(0).episodes();
        assertEquals("https://embed.example/ep1", maskedEps.get(0).linkEmbed());
        assertEquals("https://cdn.example/ep1/index.m3u8", maskedEps.get(0).linkM3u8());
        assertFalse(maskedEps.get(0).vipLocked());

        assertEquals("", maskedEps.get(1).linkEmbed());
        assertEquals("", maskedEps.get(1).linkM3u8());
        assertEquals("", maskedEps.get(1).linkDirect());
        assertTrue(maskedEps.get(1).vipLocked());

        assertEquals("", maskedEps.get(2).linkEmbed());
        assertEquals("", maskedEps.get(2).linkM3u8());
        assertTrue(maskedEps.get(2).vipLocked());

        // Ban goc trong cache Caffeine khong bi thay doi
        List<Episode> originalEps = cached.servers().get(0).episodes();
        assertEquals("https://cdn.example/ep2/index.m3u8", originalEps.get(1).linkM3u8());
        assertFalse(originalEps.get(1).vipLocked());

        // VIP duoc giu nguyen tat ca cac tap
        MovieDetail vip = ShortDramaService.applyVipEpisodeGate(cached, true);
        assertEquals("https://cdn.example/ep2/index.m3u8", vip.servers().get(0).episodes().get(1).linkM3u8());
        assertFalse(vip.servers().get(0).episodes().get(1).vipLocked());
    }

    @Test
    @SuppressWarnings("unchecked")
    void movieControllerDetailGatesShortDramaByViewerVipStatus() throws Exception {
        MovieService movieService = mock(MovieService.class);
        MovieBatchService batchService = mock(MovieBatchService.class);
        MovieViewService viewService = mock(MovieViewService.class);
        ViewerAuthService viewerAuth = mock(ViewerAuthService.class);

        ObjectProvider<ShortDramaService> shortProvider = mock(ObjectProvider.class);
        ObjectProvider<ViewerAuthService> authProvider = mock(ObjectProvider.class);
        when(authProvider.getIfAvailable()).thenReturn(viewerAuth);

        MovieDetail phimNganDetail = sampleShortMovie("phimngan");
        MovieDetail customShortDetail = sampleShortMovie("short-custom");
        when(movieService.findBySlug("phimngan", "tong-tai-ba-dao")).thenReturn(phimNganDetail);
        when(movieService.findBySlug("short-custom", "tong-tai-ba-dao")).thenReturn(customShortDetail);

        when(viewerAuth.me("free-tok")).thenReturn(new ViewerProfileView(
                "u-free", "free@example.com", "Free User", "brand", "2026-01-01T00:00:00Z",
                "local", true, "", false, "free", null, true, null, "none", null));
        when(viewerAuth.me("vip-tok")).thenReturn(new ViewerProfileView(
                "u-vip", "vip@example.com", "VIP User", "amber", "2026-01-01T00:00:00Z",
                "local", true, "", true, "vip", "2027-01-01T00:00:00Z", true, null, "none", null));

        MovieController controller = new MovieController(
                movieService, batchService, viewService, shortProvider, authProvider);
        MockMvc mockMvc = MockMvcBuilders.standaloneSetup(controller).build();

        // 1. Khach vang lai (khong token): Tap 1 mo, Tap 2 khoa + Cache-Control no-store
        mockMvc.perform(get("/api/v1/movies/tong-tai-ba-dao").param("provider", "phimngan"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.data.servers[0].episodes[0].linkM3u8").value("https://cdn.example/ep1/index.m3u8"))
                .andExpect(jsonPath("$.data.servers[0].episodes[0].vipLocked").value(false))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].linkM3u8").value(""))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].linkEmbed").value(""))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].vipLocked").value(true));

        // 2. Tai khoan thuong (!vipActive) voi nguon short-custom: Tap 1 mo, Tap 2+ khoa
        mockMvc.perform(get("/api/v1/movies/tong-tai-ba-dao")
                        .param("provider", "short-custom")
                        .header("X-Viewer-Token", "free-tok"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.servers[0].episodes[0].linkEmbed").value("https://embed.example/ep1"))
                .andExpect(jsonPath("$.data.servers[0].episodes[0].vipLocked").value(false))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].linkM3u8").value(""))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].vipLocked").value(true))
                .andExpect(jsonPath("$.data.servers[0].episodes[2].vipLocked").value(true));

        // 3. Tai khoan VIP (X-Viewer-Token): mo day du Tap 1, 2, 3
        mockMvc.perform(get("/api/v1/movies/tong-tai-ba-dao")
                        .param("provider", "phimngan")
                        .header("X-Viewer-Token", "vip-tok"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.servers[0].episodes[0].vipLocked").value(false))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].linkM3u8").value("https://cdn.example/ep2/index.m3u8"))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].linkEmbed").value("https://embed.example/ep2"))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].vipLocked").value(false));

        // 4. Tai khoan VIP qua cookie viewer_token: mo day du
        mockMvc.perform(get("/api/v1/movies/tong-tai-ba-dao")
                        .param("provider", "short-custom")
                        .cookie(new Cookie("viewer_token", "vip-tok")))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.servers[0].episodes[1].linkM3u8").value("https://cdn.example/ep2/index.m3u8"))
                .andExpect(jsonPath("$.data.servers[0].episodes[1].vipLocked").value(false));
    }
}
