package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.Episode;
import com.rapphim.warehouse.dto.EpisodeServer;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.ProviderType;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.provider.MovieProvider;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.service.CustomSourceService;
import com.rapphim.warehouse.service.MovieService;
import com.rapphim.warehouse.service.admin.CmsMoviesModels.CmsMovie;
import com.rapphim.warehouse.service.admin.CmsMoviesModels.CmsSubtitle;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.BrokenLinkReport;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PlayerInfraConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ScanLinksResult;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeUpdateInput;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.ObjectMapper;

import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu bo sung Pha 4: CMS Movies CRUD + tim khong dau + MovieService,
 * StreamingInfra probe/player/HttpServer scan-links (405 HEAD -> GET Range),
 * upload phu de .vtt/.srt + nosniff, HLS rules va phan quyen RBAC.
 */
@SpringBootTest
@AutoConfigureMockMvc
class CmsAndStreamingInfraTest {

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

    private static AdminProperties propsFor(Path dir) {
        return new AdminProperties("", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
    }

    private static CmsMovie sampleCmsMovie(String id, String slug, String name, String type, boolean hidden) {
        return new CmsMovie(
                id, slug, "cms", name, "Origin " + name, "Mo ta phim",
                "/api/media/poster.webp", "/api/media/thumb.webp", "",
                2026, type, "completed", "4K", "Vietsub", "120 phut", "Full", "1",
                List.of("Tran Thanh"), List.of("Dao Dien A"),
                List.of(new Taxonomy("cat-1", "Tâm Lý", "tam-ly")),
                List.of(new Taxonomy("vn", "Việt Nam", "viet-nam")),
                List.of(new EpisodeServer("VIP #1", List.of(
                        new Episode("Full", "full", "movie.m3u8", "", "https://cdn.example/video.m3u8")
                ))),
                List.of(new CmsSubtitle("vi", "Tiếng Việt", "/api/media/sub-vi.vtt")),
                hidden, true, "HOT", "", 0, null, null
        );
    }

    // ------------------------------------------------------------------ 1. CmsMoviesService & MovieService

    @Test
    void cmsMoviesCrudTimKhongDauPhanTrangAnHienVaMovieService(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        CmsMoviesService cms = new CmsMoviesService(props, mapper);

        CmsMovie saved1 = cms.save(sampleCmsMovie(null, null, "Đào, Phở và Piano", "single", false));
        assertEquals("dao-pho-va-piano", saved1.slug());
        for (int i = 2; i <= 5; i++) {
            cms.save(sampleCmsMovie(null, "phim-bo-" + i, "Phim Bộ Số " + i, "series", false));
        }

        // Tim kiem tieng Viet khong dau + phan trang
        var searchNoAccent = cms.list("dao pho", null, null, 1, 10);
        assertEquals(1, searchNoAccent.items().size());
        assertEquals("dao-pho-va-piano", searchNoAccent.items().get(0).slug());

        var page1 = cms.list(null, null, null, 1, 2);
        assertEquals(2, page1.items().size());
        assertEquals(5, page1.meta().totalItems());
        assertEquals(3, page1.meta().totalPages());
        assertEquals(1, cms.list(null, null, null, 3, 2).items().size());

        // MovieService list(cms) va detail(cms, slug)
        MovieProvider kkphimMock = mock(MovieProvider.class);
        when(kkphimMock.type()).thenReturn(ProviderType.KKPHIM);
        ProviderRegistry registry = new ProviderRegistry(
                List.of(kkphimMock), new CustomSourceService(props, mapper), new SimpleProvider<>(() -> cms));
        MovieService movieService = new MovieService(registry, new SimpleProvider<>(() -> cms), null);

        PageResponse<MovieSummary> latestCms = movieService.latest("cms", MovieQuery.of(1, 3));
        assertEquals("cms", latestCms.provider());
        assertEquals(3, latestCms.items().size());
        assertEquals(5, latestCms.meta().totalItems());

        assertEquals(1, movieService.listByType("cms", ListType.PHIM_LE, MovieQuery.of(1, 10)).items().size());
        MovieDetail detail = movieService.findBySlug("cms", "dao-pho-va-piano");
        assertEquals("Đào, Phở và Piano", detail.name());
        assertEquals(1, detail.servers().get(0).episodes().get(0).subtitles().size());

        // An phim -> public bi 404, admin van loc duoc theo status=hidden
        cms.save(sampleCmsMovie(saved1.id(), saved1.slug(), "Đào, Phở và Piano", "single", true));
        assertEquals(4, movieService.latest("cms", MovieQuery.of(1, 10)).items().size());
        assertEquals(1, cms.list(null, null, "hidden", 1, 10).items().size());
        assertThrows(ResourceNotFoundException.class, () -> movieService.findBySlug("cms", "dao-pho-va-piano"));

        assertTrue(cms.delete("dao-pho-va-piano"));
        assertFalse(cms.delete("dao-pho-va-piano"));
    }

    // ------------------------------------------------------------------ 2. StreamingInfraService & HttpServer

    @Test
    void streamingInfraProbePlayerVaScanBrokenLinksHttpServer(@TempDir Path dir) throws Exception {
        AtomicBoolean flakyRecovered = new AtomicBoolean(false);
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/head-405.m3u8", ex -> {
            if ("HEAD".equalsIgnoreCase(ex.getRequestMethod())) {
                ex.sendResponseHeaders(405, -1);
            } else {
                String range = ex.getRequestHeaders().getFirst("Range");
                int code = "bytes=0-0".equals(range) ? 206 : 400;
                byte[] body = "ok".getBytes(StandardCharsets.UTF_8);
                ex.sendResponseHeaders(code, code == 206 ? body.length : -1);
                if (code == 206) ex.getResponseBody().write(body);
            }
            ex.close();
        });
        server.createContext("/broken.m3u8", ex -> {
            ex.sendResponseHeaders(404, -1);
            ex.close();
        });
        server.createContext("/flaky.m3u8", ex -> {
            int code = flakyRecovered.get() ? 200 : 500;
            ex.sendResponseHeaders(code, -1);
            ex.close();
        });
        server.start();

        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            ObjectMapper mapper = new ObjectMapper();
            AdminProperties props = propsFor(dir);
            CmsMoviesService cms = new CmsMoviesService(props, mapper);
            cms.save(sampleCmsMovie(null, "test-links", "Test Links", "single", false));

            MovieProvider kkphimMock = mock(MovieProvider.class);
            when(kkphimMock.type()).thenReturn(ProviderType.KKPHIM);
            when(kkphimMock.latest(any())).thenThrow(new RuntimeException("Simulated upstream failure"));
            ProviderRegistry registry = new ProviderRegistry(
                    List.of(kkphimMock), new CustomSourceService(props, mapper), new SimpleProvider<>(() -> cms));

            MovieService movieServiceMock = mock(MovieService.class);
            MovieSummary summary = new MovieSummary("m1", "scan-film", "Phim Quet", "Scan", null, null,
                    2026, "single", "HD", "Vietsub", "90p", "Full", List.of(), List.of(),
                    null, null, "kkphim", "2026-12-01T00:00:00Z");
            when(movieServiceMock.latest("kkphim", MovieQuery.of(1, 12)))
                    .thenReturn(PageResponse.of(List.of(summary), PageMeta.of(1, 12, 1), "kkphim"));
            when(movieServiceMock.findBySlug("kkphim", "scan-film")).thenReturn(new MovieDetail(
                    "m1", "scan-film", "Phim Quet", "Scan", "Mo ta", null, null, null,
                    2026, "single", "completed", "HD", "Vietsub", "90p", "Full", "1",
                    List.of(), List.of(), List.of(), List.of(),
                    List.of(new EpisodeServer("S1", List.of(
                            new Episode("Tap 1", "t1", "", "", base + "/head-405.m3u8"),
                            new Episode("Tap 2", "t2", "", "", base + "/broken.m3u8"),
                            new Episode("Tap 3", "t3", "", "", base + "/flaky.m3u8")
                    ))), null, null, "kkphim", "2026-12-01T00:00:00Z"
            ));

            StreamingInfraService infra = new StreamingInfraService(
                    props, mapper, null, movieServiceMock, registry, cms);
            infra.enableLoopbackProbeForTest();

            List<ServerNodeConfig> nodes = infra.updateServerNodes(new ServerNodeUpdateInput(
                    "vsmov", "VSMOV Backup", false, 20, 10, "vn", "kkphim", null));
            assertFalse(nodes.stream().filter(n -> "vsmov".equals(n.code())).findFirst().orElseThrow().enabled());

            List<ServerNodeConfig> probed = infra.probeServerNodes();
            assertEquals("healthy", probed.stream().filter(n -> "cms".equals(n.code())).findFirst().orElseThrow().healthStatus());
            assertEquals("down", probed.stream().filter(n -> "kkphim".equals(n.code())).findFirst().orElseThrow().healthStatus());
            assertEquals("unknown", probed.stream().filter(n -> "vsmov".equals(n.code())).findFirst().orElseThrow().healthStatus());

            PlayerInfraConfig player = infra.updatePlayerConfig(
                    new PlayerInfraConfig(99.0, 99, true, 300, true, true, "4k"));
            assertEquals(1.0, player.defaultPlaybackRate());
            assertEquals(10, player.defaultSeekStepSec());
            assertEquals(180, player.autoSkipIntroSeconds());
            assertEquals("4k", player.preferredQuality());

            // Lan quet 1: head-405 OK (fallback GET Range), broken (404) & flaky (500) -> broken
            ScanLinksResult scan1 = infra.scanBrokenLinks("kkphim", 1, 10);
            assertEquals(3, scan1.scannedCount());
            assertEquals(2, scan1.brokenFoundCount());
            assertEquals(2, infra.listBrokenLinks("broken").size());

            BrokenLinkReport broken404 = scan1.brokenLinks().stream()
                    .filter(r -> r.url().endsWith("/broken.m3u8")).findFirst().orElseThrow();
            infra.updateBrokenLinkStatus(broken404.id(), "ignored");
            assertEquals(1, infra.listBrokenLinks("ignored").size());

            // Lan quet 2: flaky phuc hoi 200 -> tu dong chuyen sang resolved; broken404 giu ignored
            flakyRecovered.set(true);
            ScanLinksResult scan2 = infra.scanBrokenLinks("kkphim", 1, 10);
            assertEquals(1, scan2.brokenFoundCount());
            assertEquals(1, infra.listBrokenLinks("resolved").size());
            assertEquals(1, infra.listBrokenLinks("ignored").size());
            assertTrue(infra.deleteBrokenLink(broken404.id()));

            // Xoa node mac dinh va reload tu dia -> khong tu dong them lai node da xoa
            infra.updateServerNodes(new ServerNodeUpdateInput(
                    null, null, null, null, null, null, null,
                    List.of(
                            new ServerNodeUpdateInput("cms", "CMS Only", true, 100, 80, "all", "", null),
                            new ServerNodeUpdateInput("kkphim", "KKPhim", true, 90, 50, "all", "cms", null)
                    )
            ));
            StreamingInfraService reloaded = new StreamingInfraService(
                    props, mapper, null, movieServiceMock, registry, cms);
            assertEquals(2, reloaded.listServerNodes().size());
            assertTrue(reloaded.listServerNodes().stream().noneMatch(n -> "vsmov".equals(n.code())));

            // Probe unsaved nodes khong ghi de danh sach node da luu tren dia
            List<ServerNodeConfig> unsavedProbed = reloaded.probeServerNodes(List.of(
                    new ServerNodeConfig("cms", "CMS Temp", true, 99, 50, "all", "", "unknown", 0L, null),
                    new ServerNodeConfig("nguonc", "NguonC Temp", false, 50, 20, "all", "", "unknown", 0L, null)
            ));
            assertEquals(2, unsavedProbed.size());
            assertEquals("healthy", unsavedProbed.get(0).healthStatus());
            assertEquals(2, reloaded.listServerNodes().size());
            assertTrue(reloaded.listServerNodes().stream().noneMatch(n -> "nguonc".equals(n.code())));
        } finally {
            server.stop(0);
        }
    }

    // ------------------------------------------------------------------ 3 & 4. Subtitles, HLS Rules & RBAC MockMvc

    @Test
    void uploadPhuDeVttSrtHlsRulesVaPhanQuyenRbacMockMvc() throws Exception {
        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType("application/json")
                        .content("""
                                {"username":"phase4boss","password":"RootPassword123","displayName":"Boss"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String rootSession = objectMapper.readTree(setupRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        // Tao uploader mac dinh va restricted_uploader (chan movies:delete & streaming:edit)
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"username":"updefault","displayName":"Uploader","role":"uploader","password":"UpPass123"}
                                """))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {
                                  "username":"uprestricted",
                                  "displayName":"Uploader Han Che",
                                  "role":"uploader",
                                  "password":"UpPass123",
                                  "customPermissions":{"movies":{"delete":false},"streaming":{"edit":false,"delete":false}}
                                }
                                """))
                .andExpect(status().isOk());

        String upSession = loginSession("updefault", "UpPass123");
        String restrictedSession = loginSession("uprestricted", "UpPass123");

        // Upload phu de .vtt va .srt -> serve kem header X-Content-Type-Options: nosniff
        byte[] vttBytes = "WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nXin chào\n".getBytes(StandardCharsets.UTF_8);
        byte[] srtBytes = "1\n00:00:01,000 --> 00:00:03,000\nXin chào\n".getBytes(StandardCharsets.UTF_8);

        MvcResult vttRes = mockMvc.perform(multipart("/api/v1/admin/v2/media/upload")
                        .file(new MockMultipartFile("file", "vi.vtt", "text/vtt", vttBytes))
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mediaKind").value("subtitle"))
                .andReturn();
        String vttFile = objectMapper.readTree(vttRes.getResponse().getContentAsString())
                .path("data").path("fileName").asText();

        MvcResult srtRes = mockMvc.perform(multipart("/api/v1/admin/v2/media/upload")
                        .file(new MockMultipartFile("file", "vi.srt", "application/x-subrip", srtBytes))
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.mediaKind").value("subtitle"))
                .andReturn();
        String srtFile = objectMapper.readTree(srtRes.getResponse().getContentAsString())
                .path("data").path("fileName").asText();

        mockMvc.perform(get("/api/v1/media/" + vttFile))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(content().string(containsString("WEBVTT")));
        mockMvc.perform(get("/api/v1/media/" + srtFile))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"));

        // Tao phim CMS qua HTTP va kiem tra RBAC
        mockMvc.perform(post("/api/v1/admin/v2/cms/movies")
                        .header("X-Admin-Session", upSession)
                        .contentType("application/json")
                        .content("""
                                {"name":"Phim Tu Quan HTTP","slug":"phim-tu-quan-http","type":"single"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.slug").value("phim-tu-quan-http"));

        mockMvc.perform(get("/api/v1/movies/phim-tu-quan-http").param("provider", "cms"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Phim Tu Quan HTTP"));

        // Uploader bi chan xoa streaming infra (default matrix: streaming.delete=false)
        mockMvc.perform(delete("/api/v1/admin/v2/streaming/broken-links/missing-id")
                        .header("X-Admin-Session", upSession))
                .andExpect(status().isForbidden());

        // Restricted uploader bi chan xoa CMS movie & sua HLS rules (streaming.edit=false)
        mockMvc.perform(delete("/api/v1/admin/v2/cms/movies/phim-tu-quan-http")
                        .header("X-Admin-Session", restrictedSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(put("/api/v1/admin/v2/streaming/hls-rules")
                        .header("X-Admin-Session", restrictedSession)
                        .contentType("application/json")
                        .content("{\"enabled\":true,\"profile\":\"aggressive\"}"))
                .andExpect(status().isForbidden());

        // PUT /api/v1/admin/v2/streaming/hls-rules -> GET /api/v1/streaming/hls-rules
        mockMvc.perform(put("/api/v1/admin/v2/streaming/hls-rules")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {
                                  "enabled": true,
                                  "profile": "kkphim_strict",
                                  "timeoutMs": 6000,
                                  "blockedDomains": ["ads.bad.example"]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.profile").value("kkphim_strict"));

        mockMvc.perform(get("/api/v1/streaming/hls-rules"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.data.profile").value("kkphim_strict"))
                .andExpect(jsonPath("$.data.blockedDomains[0]").value("ads.bad.example"));

        // POST /streaming/nodes/probe voi { nodes } (unsaved) va body rong {}
        mockMvc.perform(post("/api/v1/admin/v2/streaming/nodes/probe")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {
                                  "nodes": [
                                    {"code":"cms","label":"CMS Probe","enabled":true,"priority":100,"weight":50,"region":"all","backupCode":""}
                                  ]
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].code").value("cms"))
                .andExpect(jsonPath("$.data[0].healthStatus").value("healthy"));

        mockMvc.perform(post("/api/v1/admin/v2/streaming/nodes/probe")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("{}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(5));

        // PATCH /streaming/player giu nguyen cac truong Player khi cap nhat WebIntro va nguoc lai
        mockMvc.perform(post("/api/v1/admin/v2/streaming/player")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"defaultPlaybackRate":1.25,"defaultSeekStepSec":15,"autoNextEpisode":false,"autoSkipIntroSeconds":45,"showQualityBadge":true,"enableAudioBoost":true,"preferredQuality":"1080p"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.preferredQuality").value("1080p"));

        mockMvc.perform(patch("/api/v1/admin/v2/streaming/player")
                        .header("X-Admin-Session", rootSession)
                        .contentType("application/json")
                        .content("""
                                {"webIntroEnabled":true,"webIntroUrl":"https://cdn.example/intro.m3u8","webIntroSkipAfterSec":5}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.preferredQuality").value("1080p"))
                .andExpect(jsonPath("$.data.defaultPlaybackRate").value(1.25))
                .andExpect(jsonPath("$.data.autoSkipIntroSeconds").value(45))
                .andExpect(jsonPath("$.data.webIntroEnabled").value(true))
                .andExpect(jsonPath("$.data.webIntroUrl").value("https://cdn.example/intro.m3u8"))
                .andExpect(jsonPath("$.data.webIntroSkipAfterSec").value(5));
    }

    @Test
    void playerInfraConfigWebIntroDefaultsSanitizeVaConstructorCompat() throws Exception {
        PlayerInfraConfig defaults = PlayerInfraConfig.defaults();
        assertFalse(defaults.webIntroEnabled());
        assertEquals("", defaults.webIntroUrl());
        assertEquals("", defaults.webIntroMobileUrl());
        assertEquals(0, defaults.webIntroSkipAfterSec());

        // Tuong thich nguoc constructor 7 va 9 tham so
        PlayerInfraConfig compat7 = new PlayerInfraConfig(1.25, 15, true, 30, true, false, "1080p");
        assertFalse(compat7.webIntroEnabled());
        assertEquals("", compat7.webIntroUrl());
        assertEquals("", compat7.webIntroMobileUrl());
        assertEquals(0, compat7.webIntroSkipAfterSec());

        PlayerInfraConfig compat9 = new PlayerInfraConfig(1.0, 10, true, 0, true, false, "auto", false, 8);
        assertFalse(compat9.webIntroEnabled());
        assertFalse(compat9.showTitleLogoOverlay());
        assertEquals(8, compat9.titleOverlayIntroSeconds());
        assertEquals(0, compat9.webIntroSkipAfterSec());

        // Chuan hoa URL hop le (R2 .m3u8, /api/media/..., embed:, iframe:) va clamp 0..30
        PlayerInfraConfig validR2 = PlayerInfraConfig.sanitize(new PlayerInfraConfig(
                1.0, 10, true, 0, true, false, "auto", true, 5,
                true, "https://pub-demo.r2.dev/intro/master.m3u8", "/api/media/videos/mobile/intro.mp4", 99
        ));
        assertTrue(validR2.webIntroEnabled());
        assertEquals("https://pub-demo.r2.dev/intro/master.m3u8", validR2.webIntroUrl());
        assertEquals("/api/media/videos/mobile/intro.mp4", validR2.webIntroMobileUrl());
        assertEquals(30, validR2.webIntroSkipAfterSec());

        PlayerInfraConfig validEmbed = PlayerInfraConfig.sanitize(new PlayerInfraConfig(
                1.0, 10, true, 0, true, false, "auto", true, 5,
                true, "embed:https://cdn.example.com/embed/intro", "iframe:https://cdn.example.com/frame", -10
        ));
        assertEquals("embed:https://cdn.example.com/embed/intro", validEmbed.webIntroUrl());
        assertEquals("iframe:https://cdn.example.com/frame", validEmbed.webIntroMobileUrl());
        assertEquals(0, validEmbed.webIntroSkipAfterSec());

        // Tu choi scheme nguy hiem va duong dan //
        PlayerInfraConfig rejected = PlayerInfraConfig.sanitize(new PlayerInfraConfig(
                1.0, 10, true, 0, true, false, "auto", true, 5,
                true, "javascript:alert(1)", "//evil.example/intro.mp4", 12
        ));
        assertEquals("", rejected.webIntroUrl());
        assertEquals("", rejected.webIntroMobileUrl());
        assertEquals(12, rejected.webIntroSkipAfterSec());

        // JSON cu thieu truong webIntro van deserialize sach se
        PlayerInfraConfig legacyJson = new ObjectMapper().readValue("""
                {"defaultPlaybackRate":1.5,"preferredQuality":"720p"}
                """, PlayerInfraConfig.class);
        assertEquals(1.5, legacyJson.defaultPlaybackRate());
        assertFalse(legacyJson.webIntroEnabled());
        assertEquals("", legacyJson.webIntroUrl());
        assertEquals(0, legacyJson.webIntroSkipAfterSec());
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

    private static final class SimpleProvider<T> implements ObjectProvider<T> {
        private final Supplier<T> supplier;

        SimpleProvider(Supplier<T> supplier) {
            this.supplier = supplier;
        }

        @Override public T getObject() { return supplier.get(); }
        @Override public T getObject(Object... args) { return supplier.get(); }
        @Override public T getIfAvailable() { return supplier.get(); }
        @Override public T getIfUnique() { return supplier.get(); }
    }
}
