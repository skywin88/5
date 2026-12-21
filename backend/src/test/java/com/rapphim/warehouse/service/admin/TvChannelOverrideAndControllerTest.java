package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.TvChannel;
import com.rapphim.warehouse.service.TvChannelService;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvChannelAdminBundle;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvVisibilityItem;
import com.rapphim.warehouse.service.admin.TvChannelAdminModels.TvVisibilityRequest;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.ObjectMapper;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.List;

import static org.hamcrest.Matchers.startsWith;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu TvChannelOverrideService, tham do HLS/binary, cache logo cuc bo,
 * an/hien kenh giu nguyen danh sach goc va AdminTvController / TvController.
 */
@SpringBootTest
@AutoConfigureMockMvc
class TvChannelOverrideAndControllerTest {

    @TempDir
    static Path webTempDir;

    private static HttpServer mockStreamServer;
    private static String serverBaseUrl;

    @BeforeAll
    static void startMockStreamServer() throws Exception {
        mockStreamServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        serverBaseUrl = "http://127.0.0.1:" + mockStreamServer.getAddress().getPort();

        byte[] pngLogo = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01};
        byte[] tsBytes = new byte[]{0x47, 0x40, 0x00, 0x10};

        mockStreamServer.createContext("/iptv/countries/vn.m3u", ex -> {
            String m3u = """
                    #EXTM3U
                    #EXTINF:-1 tvg-id="VTV1.vn" tvg-logo="%s/logos/vtv1.png" group-title="National",VTV1 HD
                    #EXTVLCOPT:http-user-agent=RapPhimTest
                    %s/hls/master.m3u8
                    #EXTINF:-1 tvg-id="DeadTV.vn" tvg-logo="%s/logos/not-an-image.html" group-title="News",Dead TV
                    %s/hls/dead.m3u8
                    #EXTINF:-1 tvg-id="DirectTS.vn" group-title="General",Direct Stream
                    %s/live/stream.ts
                    """.formatted(serverBaseUrl, serverBaseUrl, serverBaseUrl, serverBaseUrl, serverBaseUrl);
            byte[] body = m3u.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "audio/x-mpegurl; charset=utf-8");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });

        mockStreamServer.createContext("/hls/master.m3u8", ex -> {
            byte[] body = """
                    #EXTM3U
                    #EXT-X-STREAM-INF:BANDWIDTH=1200000
                    variant.m3u8
                    """.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/vnd.apple.mpegurl");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });

        mockStreamServer.createContext("/hls/variant.m3u8", ex -> {
            byte[] body = """
                    #EXTM3U
                    #EXT-X-TARGETDURATION:4
                    #EXTINF:4.0,
                    seg0.ts
                    """.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/vnd.apple.mpegurl");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });

        mockStreamServer.createContext("/hls/seg0.ts", ex -> {
            ex.getResponseHeaders().add("Content-Type", "video/mp2t");
            ex.sendResponseHeaders(200, tsBytes.length);
            ex.getResponseBody().write(tsBytes);
            ex.close();
        });

        mockStreamServer.createContext("/live/stream.ts", ex -> {
            ex.getResponseHeaders().add("Content-Type", "video/mp2t");
            ex.sendResponseHeaders(200, tsBytes.length);
            ex.getResponseBody().write(tsBytes);
            ex.close();
        });

        mockStreamServer.createContext("/hls/dead.m3u8", ex -> {
            ex.sendResponseHeaders(404, -1);
            ex.close();
        });

        mockStreamServer.createContext("/hls/broken-seg.m3u8", ex -> {
            byte[] body = """
                    #EXTM3U
                    #EXTINF:4.0,
                    missing-seg.ts
                    """.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/vnd.apple.mpegurl");
            ex.sendResponseHeaders(200, body.length);
            ex.getResponseBody().write(body);
            ex.close();
        });

        mockStreamServer.createContext("/logos/vtv1.png", ex -> {
            ex.getResponseHeaders().add("Content-Type", "image/png");
            ex.sendResponseHeaders(200, pngLogo.length);
            ex.getResponseBody().write(pngLogo);
            ex.close();
        });

        mockStreamServer.createContext("/logos/not-an-image.html", ex -> {
            byte[] html = "<html>404</html>".getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "text/html");
            ex.sendResponseHeaders(200, html.length);
            ex.getResponseBody().write(html);
            ex.close();
        });

        mockStreamServer.start();
    }

    @AfterAll
    static void stopMockStreamServer() {
        if (mockStreamServer != null) {
            mockStreamServer.stop(0);
        }
    }

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> webTempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        registry.add("rapphim.iptv.base-url", () -> serverBaseUrl);
        registry.add("rapphim.iptv.vn-path", () -> "/iptv/countries/vn.m3u");
        registry.add("rapphim.iptv.enforce-public-url", () -> "false");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    private static AdminProperties propsFor(Path dir) {
        return new AdminProperties(
                "tv-test-token",
                dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
    }

    @Test
    void unitPersistenceProbeAutoHideDeadManualVisibilityVaGiuNguyen111Kenh(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);

        // Tao danh sach 111 kenh (2 kenh dau tro toi mock HLS song/chet, con lai tro toi 404/broken-seg)
        List<TvChannel> all111 = new ArrayList<>();
        all111.add(new TvChannel("VTV1.vn", "VTV1 HD", serverBaseUrl + "/logos/vtv1.png", "National",
                serverBaseUrl + "/hls/master.m3u8"));
        all111.add(new TvChannel("DirectTS.vn", "Direct TS", null, "General",
                serverBaseUrl + "/live/stream.ts"));
        all111.add(new TvChannel("BrokenSeg.vn", "Broken Segment", serverBaseUrl + "/logos/not-an-image.html", "News",
                serverBaseUrl + "/hls/broken-seg.m3u8"));
        for (int i = 3; i < 111; i++) {
            all111.add(new TvChannel("Ch" + i + ".vn", "Channel " + i, null, "Local",
                    serverBaseUrl + "/hls/dead.m3u8"));
        }

        TvChannelService mockTvService = mock(TvChannelService.class);
        when(mockTvService.vietnamChannels()).thenReturn(List.copyOf(all111));

        // enforcePublicLogoUrl=false chi dung trong unit test de kiem tra tai logo tu mock HttpServer 127.0.0.1
        TvChannelOverrideService service = new TvChannelOverrideService(props, mapper, mockTvService, false, false);

        TvChannelAdminBundle initial = service.listAdminChannels();
        assertEquals(111, initial.total());
        assertEquals(111, initial.visibleCount());
        assertEquals(0, initial.hiddenCount());

        // Probe voi autoHideDead=true: 2 kenh song hien thi, 109 kenh chet tu dong an, giu nguyen du 111 kenh
        TvChannelAdminBundle probed = service.probeAllChannels(true);
        assertEquals(111, probed.total());
        assertEquals(111, probed.channels().size());
        assertEquals(2, probed.aliveCount());
        assertEquals(109, probed.deadCount());
        assertEquals(2, probed.visibleCount());
        assertEquals(109, probed.hiddenCount());

        // VTV1 logo da duoc cache cuc bo ve /api/media/images/tv-logos/..., HTML logo bi bo qua an toan
        var vtv1Item = probed.channels().get(0);
        assertTrue(vtv1Item.cachedLogoUrl().startsWith("/api/media/images/tv-logos/vtv1-hd-"));
        assertEquals(vtv1Item.cachedLogoUrl(), vtv1Item.logo());
        assertTrue(Files.isRegularFile(dir.resolve("media").resolve(
                vtv1Item.cachedLogoUrl().substring("/api/media/".length()))));
        assertEquals("", probed.channels().get(2).cachedLogoUrl());

        // Loc kenh cong khai: chi con 2 kenh va logo VTV1 da doi sang duong dan cuc bo
        List<TvChannel> pubAfterProbe = service.filterPublicChannels(all111);
        assertEquals(2, pubAfterProbe.size());
        assertEquals(vtv1Item.cachedLogoUrl(), pubAfterProbe.get(0).logo());

        // Thu cong bat lai 1 kenh chet & an 1 kenh song -> tong so kenh admin van la 111
        String brokenKey = probed.channels().get(2).key();
        String directKey = probed.channels().get(1).key();
        TvChannelAdminBundle updated = service.updateVisibility(new TvVisibilityRequest(
                null, null,
                List.of(new TvVisibilityItem(brokenKey, false), new TvVisibilityItem(directKey, true)),
                null
        ));
        assertEquals(111, updated.total());
        assertEquals(2, updated.visibleCount());
        assertEquals(109, updated.hiddenCount());
        assertFalse(updated.channels().get(2).hidden());
        assertTrue(updated.channels().get(1).hidden());

        // Reload tu dia (tv-channel-overrides.json): trang thai van giu nguyen
        TvChannelOverrideService reloaded = new TvChannelOverrideService(props, mapper, mockTvService, false, true);
        TvChannelAdminBundle afterReload = reloaded.listAdminChannels();
        assertEquals(111, afterReload.total());
        assertEquals(2, afterReload.aliveCount());
        assertEquals(109, afterReload.deadCount());
        assertFalse(afterReload.channels().get(2).hidden());
        assertTrue(afterReload.channels().get(1).hidden());
        assertEquals(vtv1Item.cachedLogoUrl(), afterReload.channels().get(0).logo());

        // Action show_all -> tat ca 111 kenh hien thi tro lai
        TvChannelAdminBundle shownAll = reloaded.updateVisibility(new TvVisibilityRequest(null, null, null, "show_all"));
        assertEquals(111, shownAll.visibleCount());
        assertEquals(0, shownAll.hiddenCount());
        assertEquals(111, reloaded.filterPublicChannels(all111).size());

        // Action hide_dead -> an lai 109 kenh chet
        TvChannelAdminBundle hidDead = reloaded.updateVisibility(new TvVisibilityRequest(null, null, null, "hide_dead"));
        assertEquals(2, hidDead.visibleCount());
        assertEquals(109, hidDead.hiddenCount());
    }

    @Test
    void unitLogoDownloadEnforcesOutboundGuardWhenEnabled(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        TvChannelService mockTvService = mock(TvChannelService.class);
        TvChannelOverrideService strictService = new TvChannelOverrideService(
                propsFor(dir), mapper, mockTvService, false, true);
        TvChannel loopbackLogo = new TvChannel("VTV1.vn", "VTV1", "http://127.0.0.1:8080/logo.png", "National",
                serverBaseUrl + "/live/stream.ts");
        String cached = strictService.cacheChannelLogoIfNeeded(
                TvChannelOverrideService.channelKey(loopbackLogo), loopbackLogo, null);
        assertEquals("", cached);
    }

    @Test
    void httpIntegrationAdminTvControllerRbacProbeVisibilityVaPublicFilter() throws Exception {
        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType("application/json")
                        .content("""
                                {"username":"tvboss","password":"RootPassword123","displayName":"TV Boss"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String rootSession = objectMapper.readTree(setupRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"username":"modtv","displayName":"Mod","role":"moderator","password":"ModPass123"}
                                """))
                .andExpect(status().isOk());
        String modSession = loginSession("modtv", "ModPass123");

        // Moderator bi chan khoi Admin TV (403)
        mockMvc.perform(get("/api/v1/admin/v2/tv/channels").header("X-Admin-Session", modSession))
                .andExpect(status().isForbidden());

        // Truoc probe: cong khai co ca 3 kenh tu mock M3U
        mockMvc.perform(get("/api/v1/tv/channels"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(3));

        // Admin xem tat ca 3 kenh
        MvcResult adminList = mockMvc.perform(get("/api/v1/admin/v2/tv/channels")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(3))
                .andExpect(jsonPath("$.data.channels[0].name").value("VTV1 HD"))
                .andReturn();
        String vtv1Key = objectMapper.readTree(adminList.getResponse().getContentAsString())
                .path("data").path("channels").get(0).path("key").asText();
        String deadKey = objectMapper.readTree(adminList.getResponse().getContentAsString())
                .path("data").path("channels").get(1).path("key").asText();

        // Probe & auto-hide dead -> cong khai chi con 2 kenh song (VTV1 HD & Direct Stream)
        mockMvc.perform(post("/api/v1/admin/v2/tv/probe")
                        .param("autoHideDead", "true")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.total").value(3))
                .andExpect(jsonPath("$.data.aliveCount").value(2))
                .andExpect(jsonPath("$.data.deadCount").value(1))
                .andExpect(jsonPath("$.data.visibleCount").value(2))
                .andExpect(jsonPath("$.data.hiddenCount").value(1));

        mockMvc.perform(get("/api/v1/tv/channels"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].name").value("VTV1 HD"))
                .andExpect(jsonPath("$.data[0].logo", startsWith("/api/media/images/tv-logos/vtv1-hd-")));

        // An VTV1 HD va hien lai Dead TV qua PUT /visibility
        mockMvc.perform(put("/api/v1/admin/v2/tv/visibility")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"key":"%s","hidden":true}
                                """.formatted(vtv1Key)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.visibleCount").value(1));

        mockMvc.perform(put("/api/v1/admin/v2/tv/visibility")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"key":"%s","hidden":false}
                                """.formatted(deadKey)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.visibleCount").value(2));

        mockMvc.perform(get("/api/v1/tv/channels"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(2))
                .andExpect(jsonPath("$.data[0].name").value("Dead TV"));
    }

    @Test
    void uuTienXepVtv1VaCacKenhLonLenDau(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        List<TvChannel> mixed = List.of(
                new TvChannel("AnGiangTV1.vn@SD", "An Giang TV 1 (576p)", null, "Local", "https://a.example/ag.m3u8"),
                new TvChannel("HTV7.vn@HD", "HTV7 (720p)", null, "General", "https://a.example/htv7.m3u8"),
                new TvChannel("VTV3.vn@SD", "VTV3 (576p)", null, "National", "https://a.example/vtv3sd.m3u8"),
                new TvChannel("VTV3.vn@HD", "VTV3 HD (720p)", null, "National", "https://a.example/vtv3hd.m3u8"),
                new TvChannel("VTV1.vn@HD", "VTV1 HD (720p)", null, "News", "https://a.example/vtv1.m3u8")
        );
        TvChannelService mockTvService = mock(TvChannelService.class);
        when(mockTvService.vietnamChannels()).thenReturn(mixed);

        TvChannelOverrideService service = new TvChannelOverrideService(props, mapper, mockTvService, false, false);
        List<TvChannel> sorted = service.filterPublicChannels(mixed);

        assertEquals(List.of("VTV1 HD (720p)", "VTV3 HD (720p)", "VTV3 (576p)", "HTV7 (720p)", "An Giang TV 1 (576p)"),
                sorted.stream().map(TvChannel::name).toList());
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
