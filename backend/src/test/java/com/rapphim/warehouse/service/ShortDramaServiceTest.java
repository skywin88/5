package com.rapphim.warehouse.service;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.config.ZCloudProperties;
import com.rapphim.warehouse.dto.CustomSource;
import com.rapphim.warehouse.dto.Episode;
import com.rapphim.warehouse.dto.EpisodeServer;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.service.ShortDramaService.ShortDramaHubPayload;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroSlideItem;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ShortDramaStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioService;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.cache.support.NoOpCacheManager;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Kiem tra kho Phim Ngan XAPI, bo loc chat phimngan, giu nguyen duoi file,
 * cap nhat tang dan, chi tiet nhieu tap cuc bo, search, hub payload va dinh tuyen offline.
 */
class ShortDramaServiceTest {

    @TempDir
    Path tempDir;

    private final ObjectMapper mapper = JsonMapper.builder().build();

    private static MovieSummary sampleMovie(String id, String slug, String name, String quality,
                                            List<Taxonomy> cats, String modifiedAt) {
        String poster = "https://api.meophim.net/phimngan/" + slug + "/tap-01/seg_0000.jpg";
        return new MovieSummary(
                id, slug, name, "",
                poster, poster,
                null, "phim-ngan", quality, "Vietsub", "12 tập", "Tập 12",
                cats,
                List.of(new Taxonomy("trung-quoc", "Trung Quốc", "trung-quoc")),
                null, null, "phimngan", modifiedAt
        );
    }

    private static MovieDetail sampleDetail(MovieSummary summary, String videoUrl, boolean directMp4) {
        Episode ep1 = new Episode("Tập 1", "tap-1", null, null, videoUrl, directMp4 ? videoUrl : null, List.of());
        return new MovieDetail(
                summary.id(), summary.slug(), summary.name(), summary.originName(),
                summary.name() + " — Phim Ngắn",
                summary.posterUrl(), summary.thumbUrl(), null, summary.year(), summary.type(),
                "ongoing", summary.quality(), summary.lang(), summary.time(),
                summary.episodeCurrent(), "1", List.of(), List.of(),
                summary.categories(), summary.countries(),
                List.of(new EpisodeServer(summary.lang(), List.of(ep1))),
                summary.tmdb(), summary.imdb(), "phimngan", summary.modifiedAt()
        );
    }

    private void seedSnapshotAndDetails(Path snapFile, List<MovieSummary> items, Map<String, MovieDetail> details)
            throws Exception {
        Files.writeString(snapFile, mapper.writeValueAsString(
                new ShortDramaService.ShortDramaSnapshot(1_700_000_000L, "xapi:2026-12-16 08:00:00", 1_700_000_000_000L, items, List.of())));
        Files.writeString(snapFile.resolveSibling("short-drama-details.json"), mapper.writeValueAsString(details));
    }

    @Test
    void dongBoXapiPhanTrangLocChatPhimNganGiuNguyenDuoiFileVaCapNhatTangDan() throws Exception {
        Path snapFile = tempDir.resolve("short-dramas.json");
        // Seed snapshot cu kieu phimaihot-local de kiem tra tu dong xoa sach du lieu YouTube cu
        MovieSummary legacyYoutube = new MovieSummary(
                "yt-old", "phim-youtube-cu", "Phim YouTube Cũ", "",
                "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
                "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
                null, "phim-ngan", "HD", "Vietsub", "1 giờ", "Trọn bộ",
                List.of(new Taxonomy("ngon-tinh", "Ngôn tình", "ngon-tinh")),
                List.of(), null, null, "phimngan", "2026-12-01T00:00:00Z");
        Files.writeString(snapFile, mapper.writeValueAsString(
                new ShortDramaService.ShortDramaSnapshot(1_700_000_000L, "phimaihot-local", 1_700_000_000_000L,
                        List.of(legacyYoutube), List.of("phimngan:phim-youtube-cu"))));

        AtomicBoolean phaseTwo = new AtomicBoolean(false);
        List<String> listQueries = new CopyOnWriteArrayList<>();
        List<String> detailHits = new CopyOnWriteArrayList<>();
        AtomicInteger authFailures = new AtomicInteger(0);

        HttpServer srv = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        srv.createContext("/api/v1/movies", ex -> {
            String domain = ex.getRequestHeaders().getFirst("X-Domain");
            String apiKey = ex.getRequestHeaders().getFirst("X-API-Key");
            if (!"meophim.net".equals(domain) || !"secret-xapi-key".equals(apiKey)) {
                authFailures.incrementAndGet();
                ex.sendResponseHeaders(401, -1);
                ex.close();
                return;
            }
            String path = ex.getRequestURI().getPath();
            String query = ex.getRequestURI().getRawQuery();
            String json;
            int status = 200;

            if ("/api/v1/movies".equals(path)) {
                listQueries.add(query == null ? "" : query);
                if (phaseTwo.get()) {
                    if (query != null && query.contains("updated_after=2026-12-16+08%3A21%3A00")) {
                        json = """
                                {
                                  "items": [
                                    {"slug": "tap-99", "title": "Tap 99", "updated_at": "2026-12-16 09:00:00"},
                                    {"slug": "ban-dong-hanh", "title": "Bạn Đồng Hành", "updated_at": "2026-12-16 09:05:00"}
                                  ],
                                  "next_cursor": null
                                }
                                """;
                    } else {
                        json = "{\"items\":[],\"next_cursor\":null}";
                    }
                } else if (query == null || !query.contains("cursor_slug=solo-leveling")) {
                    json = """
                            {
                              "items": [
                                {"slug": "tap-61", "title": "Tập 61", "updated_at": "2026-12-16 08:10:00"},
                                {"slug": "51-cua-toi-luat-cua-toi", "title": "51% Của Tôi", "updated_at": "2026-12-16 08:19:51"},
                                {"slug": "solo-leveling", "title": "Solo Leveling", "updated_at": "2026-12-16 08:20:00"}
                              ],
                              "next_cursor": {"updated_after": "2026-12-16 08:20:00", "cursor_slug": "solo-leveling"}
                            }
                            """;
                } else {
                    json = """
                            {
                              "items": [
                                {"slug": "phim-mp4-khong-cat", "title": "Phim Ngắn MP4", "updated_at": "2026-12-16 08:20:30"},
                                {"slug": "phim-khong-tap", "title": "Phim 0 Tập", "updated_at": "2026-12-16 08:21:00"}
                              ],
                              "next_cursor": null
                            }
                            """;
                }
            } else {
                String slug = path.substring("/api/v1/movies/".length());
                detailHits.add(slug);
                json = switch (slug) {
                    case "51-cua-toi-luat-cua-toi" -> """
                            {
                              "slug": "51-cua-toi-luat-cua-toi",
                              "title": "51% Của Tôi, Luật Của Tôi",
                              "poster": "phimngan/51-cua-toi-luat-cua-toi/long-tieng/tap-01/seg_0000.jpg",
                              "description": null,
                              "status": "ongoing",
                              "total_episodes": 2,
                              "updated_at": "2026-12-16 08:19:51",
                              "categories": [{"slug": "phim-ngan", "name": "Phim Ngắn"}],
                              "episodes": [
                                {"id": 2, "ep_number": 2, "ep_name": "Tập 2", "video_path": "phimngan/51-cua-toi-luat-cua-toi/long-tieng/tap-02/index.m3u8"},
                                {"id": 1, "ep_number": 1, "ep_name": "Tập 1", "video_path": "phimngan/51-cua-toi-luat-cua-toi/long-tieng/tap-01/index.m3u8"}
                              ]
                            }
                            """;
                    case "solo-leveling" -> """
                            {
                              "slug": "solo-leveling",
                              "title": "Solo Leveling",
                              "poster": "",
                              "status": "ongoing",
                              "categories": [],
                              "episodes": [
                                {"id": 58, "ep_number": 1, "ep_name": "Tập 1", "video_path": "phim/solo-leveling/full/index.m3u8"}
                              ]
                            }
                            """;
                    case "phim-mp4-khong-cat" -> """
                            {
                              "slug": "phim-mp4-khong-cat",
                              "title": "Phim Ngắn MP4",
                              "poster": "/phimngan/phim-mp4-khong-cat/poster.jpg",
                              "description": "Mô tả phim MP4",
                              "status": "completed",
                              "updated_at": "2026-12-16 08:20:30",
                              "categories": [],
                              "episodes": [
                                {"id": 10, "ep_number": 1, "ep_name": "Full", "video_path": "/phimngan/phim-mp4-khong-cat/ep1.mp4"}
                              ]
                            }
                            """;
                    case "phim-khong-tap" -> """
                            {
                              "slug": "phim-khong-tap",
                              "title": "Phim 0 Tập",
                              "categories": [{"slug": "phim-ngan", "name": "Phim Ngắn"}],
                              "episodes": []
                            }
                            """;
                    case "ban-dong-hanh" -> """
                            {
                              "slug": "ban-dong-hanh",
                              "title": "Bạn Đồng Hành",
                              "poster": "phimngan/ban-dong-hanh/tap-01/thumb.jpg",
                              "status": "ongoing",
                              "updated_at": "2026-12-16 09:05:00",
                              "categories": [{"slug": "phim-ngan", "name": "Phim Ngắn"}],
                              "episodes": [
                                {"id": 21, "ep_number": 1, "ep_name": "Tập 1", "video_path": "phimngan/ban-dong-hanh/tap-01/index.m3u8"}
                              ]
                            }
                            """;
                    default -> {
                        status = 404;
                        yield "{\"error\":\"not found\"}";
                    }
                };
            }

            byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json; charset=utf-8");
            ex.sendResponseHeaders(status, bytes.length);
            ex.getResponseBody().write(bytes);
            ex.close();
        });
        srv.start();

        try {
            String apiBase = "http://127.0.0.1:" + srv.getAddress().getPort();
            String mediaBase = "https://api.meophim.net";
            ShortDramaService svc = new ShortDramaService(
                    snapFile, mapper, null, null, null, null, null,
                    apiBase, mediaBase, "meophim.net", "secret-xapi-key",
                    HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build()
            );

            // 1. Lan dong bo dau: snapshot phimaihot-local bi xoa sach, chi giu phimngan hop le
            ShortDramaService.ShortDramaSnapshot snap1 = svc.syncBuiltInXapi(false);
            assertEquals(0, authFailures.get());
            assertFalse(detailHits.contains("tap-61"), "Phai bo qua tap-* truoc khi goi detail");
            assertEquals(2, snap1.items().size());
            assertTrue(snap1.removedCursor().startsWith("xapi:2026-12-16 08:21:00"));
            assertTrue(snap1.items().stream().noneMatch(m -> "phim-youtube-cu".equals(m.slug())));
            assertTrue(snap1.items().stream().noneMatch(m -> "solo-leveling".equals(m.slug())));
            assertTrue(snap1.items().stream().noneMatch(m -> "phim-khong-tap".equals(m.slug())));
            assertTrue(snap1.hidden().isEmpty());

            // Kiem tra sap xep tap tang dan, giu nguyen duoi .jpg / .m3u8 / .mp4, khong co youtube
            MovieDetail detail51 = svc.findLocalDetail("51-cua-toi-luat-cua-toi").orElseThrow();
            assertEquals("https://api.meophim.net/phimngan/51-cua-toi-luat-cua-toi/long-tieng/tap-01/seg_0000.jpg",
                    detail51.posterUrl());
            assertEquals("Lồng Tiếng", detail51.lang());
            List<Episode> eps51 = detail51.servers().get(0).episodes();
            assertEquals(2, eps51.size());
            assertEquals("tap-1", eps51.get(0).slug());
            assertEquals("tap-2", eps51.get(1).slug());
            assertNull(eps51.get(0).linkEmbed());
            assertNull(eps51.get(0).linkDirect());
            assertEquals("https://api.meophim.net/phimngan/51-cua-toi-luat-cua-toi/long-tieng/tap-01/index.m3u8",
                    eps51.get(0).linkM3u8());

            MovieDetail detailMp4 = svc.findLocalDetail("phim-mp4-khong-cat").orElseThrow();
            assertEquals("https://api.meophim.net/phimngan/phim-mp4-khong-cat/poster.jpg", detailMp4.posterUrl());
            Episode epMp4 = detailMp4.servers().get(0).episodes().get(0);
            assertNull(epMp4.linkEmbed());
            assertNull(epMp4.linkM3u8());
            assertEquals("https://api.meophim.net/phimngan/phim-mp4-khong-cat/ep1.mp4", epMp4.linkDirect());
            assertEquals("Mô tả phim MP4", detailMp4.content());

            // 2. Cap nhat tang dan theo watermark xapi:2026-12-16 08:21:00
            phaseTwo.set(true);
            detailHits.clear();
            ShortDramaService.ShortDramaSnapshot snap2 = svc.syncBuiltInXapi(false);
            assertEquals(3, snap2.items().size());
            assertEquals("xapi:2026-12-16 09:05:00", snap2.removedCursor());
            assertFalse(detailHits.contains("tap-99"));
            assertTrue(svc.findLocalDetail("ban-dong-hanh").isPresent());

            // 3. Nap lai tu dia (short-dramas.json + short-drama-details.json)
            ShortDramaService reloaded = new ShortDramaService(snapFile, mapper);
            assertEquals(3, reloaded.latestShortDramas(1, 24).meta().totalItems());
            assertTrue(reloaded.findLocalDetail("51-cua-toi-luat-cua-toi").isPresent());
            assertTrue(reloaded.findLocalDetail("ban-dong-hanh").isPresent());
            var builtInView = reloaded.listSources().get(0);
            assertEquals("phimngan", builtInView.id());
            assertEquals(ShortDramaService.BUILT_IN_SOURCE_NAME, builtInView.name());
            assertEquals(ShortDramaService.BUILT_IN_BASE_URL, builtInView.baseUrl());
        } finally {
            srv.stop(0);
        }
    }

    @Test
    void chanSsrfKhiApiBaseUrlTroVeNoiBo() throws Exception {
        AdminProperties props = new AdminProperties("", tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        SettingsService settings = new SettingsService(
                props,
                new ZCloudProperties(null, null, null, null, null, 0),
                new TmdbProperties(null, null, null, null, null),
                mapper
        );
        // Khong cho phep luu URL loopback qua SettingsService
        assertThrows(IllegalArgumentException.class, () ->
                settings.put(SettingsService.SHORT_DRAMA_API_BASE_URL, "http://127.0.0.1:8080"));
        settings.put(SettingsService.SHORT_DRAMA_API_KEY, "valid-key");

        // Neu file settings.json bi sua truc tiep thanh 127.0.0.1 -> ShortDramaService van chan SSRF
        Files.writeString(tempDir.resolve("settings.json"),
                "{\"shortDramaApiBaseUrl\":\"http://127.0.0.1:8080\",\"shortDramaApiKey\":\"valid-key\"}");
        settings.reloadFromDisk();

        ShortDramaService svc = new ShortDramaService(
                props, mapper, null, null, null, null, simpleProvider(settings));
        assertThrows(IllegalArgumentException.class, () -> svc.syncBuiltInXapi(true));
    }

    @Test
    void timKiemNhanhVaHubPayloadVaDinhTuyenMovieServiceOffline() throws Exception {
        Path snapFile = tempDir.resolve("short-dramas.json");
        List<Taxonomy> aiCat = List.of(new Taxonomy("hoat-hinh-ai", "Hoạt hình AI", "hoat-hinh-ai"));
        List<Taxonomy> loveCat = List.of(new Taxonomy("ngon-tinh-tong-tai", "Ngôn tình - Tổng tài", "ngon-tinh-tong-tai"));
        List<Taxonomy> cultCat = List.of(new Taxonomy("tien-hiep-huyen-huyen", "Tiên hiệp - Huyền huyễn", "tien-hiep-huyen-huyen"));
        List<Taxonomy> urbanCat = List.of(new Taxonomy("do-thi-nghich-tap", "Đô thị - Nghịch tập", "do-thi-nghich-tap"));

        List<MovieSummary> items = new ArrayList<>();
        Map<String, MovieDetail> details = new LinkedHashMap<>();
        for (int i = 1; i <= 24; i++) {
            List<Taxonomy> cat = switch (i % 4) {
                case 0 -> aiCat;
                case 1 -> loveCat;
                case 2 -> cultCat;
                default -> urbanCat;
            };
            String slug = "phim-ngan-" + i;
            String name = i == 1 ? "Chiến Thần Nghịch Tập" : "Phim Ngắn Số " + i;
            String quality = (i % 2 == 0) ? "HD · 3D" : "HD · 2D";
            MovieSummary summary = sampleMovie("id-" + i, slug, name, quality, cat, "2026-12-16T08:10:00Z");
            items.add(summary);
            details.put(slug, sampleDetail(summary,
                    "https://api.meophim.net/phimngan/" + slug + "/tap-01/index.m3u8", false));
        }
        seedSnapshotAndDetails(snapFile, items, details);

        ShortDramaService shortSvc = new ShortDramaService(snapFile, mapper);

        // 1. Search khong dau & loc the loai
        PageResponse<MovieSummary> searchHit = shortSvc.searchShortDramas("chien than", null, 1, 24);
        assertEquals(1, searchHit.meta().totalItems());
        assertEquals("phim-ngan-1", searchHit.items().get(0).slug());

        PageResponse<MovieSummary> catSearch = shortSvc.searchShortDramas(null, "hoat-hinh-ai", 1, 24);
        assertEquals(6, catSearch.meta().totalItems());

        // 2. Hub payload voi MovieViewService + AdminStudioService
        AdminProperties props = new AdminProperties("", tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        AdminStateService adminState = new AdminStateService(props, mapper, new NoOpCacheManager(), mock(MovieService.class));
        AdminStudioService studioSvc = new AdminStudioService(props, mapper, adminState);

        MovieViewService viewSvc = new MovieViewService(props, mapper, mock(MovieService.class), adminState);
        // Ghi nhan luot xem cho phim-ngan-5 (phimngan) va 1 phim kkphim (khong duoc lot vao mostViewed cua phimngan)
        viewSvc.recordView("phim-ngan-5", "phimngan", items.get(4), "1.2.3.4");
        viewSvc.recordView("phim-ngan-5", "phimngan", items.get(4), "1.2.3.5");
        viewSvc.recordView("ngoai-kkphim", "kkphim",
                new MovieSummary("k1", "ngoai-kkphim", "Phim KK", "", "", "", 2026, "single", "HD", "Vietsub",
                        "90p", "Full", List.of(), List.of(), null, null, "kkphim", null),
                "1.2.3.4");

        ShortDramaHubPayload hub = shortSvc.getHub(studioSvc, viewSvc);
        assertTrue(hub.enabled());
        assertEquals(24, hub.totalCount());
        assertEquals("phimngan", hub.rankMostViewed().get(0).provider());
        assertEquals(8, hub.heroSlides().size());
        assertTrue(hub.heroSlides().get(0).desktopMediaUrl().startsWith("https://api.meophim.net/phimngan/"));
        assertTrue(hub.heroSlides().get(0).mobileMediaUrl().startsWith("https://api.meophim.net/phimngan/"));
        assertEquals(8, hub.heroDetails().size());
        assertTrue(hub.heroDetails().stream().allMatch(d -> d.servers() != null && d.servers().isEmpty()));
        assertFalse(hub.heroDetails().get(0).categories().isEmpty());
        assertEquals(18, hub.latestUpdated().size());
        assertEquals(18, hub.mostViewed().size());
        assertEquals("phim-ngan-5", hub.mostViewed().get(0).slug());
        assertTrue(hub.mostViewed().stream().noneMatch(m -> "ngoai-kkphim".equals(m.slug())));
        assertEquals(4, hub.featuredGenres().size());
        assertTrue(hub.featuredGenres().get(0).items().size() <= 16);
        assertEquals(10, hub.rankMostViewed().size());
        assertEquals(2L, hub.rankMostViewed().get(0).views());
        assertEquals(10, hub.rankNewest().size());
        assertEquals(10, hub.rankAiHot().size());
        assertEquals(4, hub.genres().size());

        // Khi Admin cau hinh shortDramaStudio.hero().slides() -> uu tien slide cua Admin va lam moi cache
        HeroSlideItem customSlide = new HeroSlideItem(
                "sd-hero-1", "Slide Riêng", "Tùy biến", "phimngan", "phim-ngan-1",
                "/api/media/sd.webp", "", "", "", 50, 50, true, null, null);
        StudioConfig cur = studioSvc.getWorkspaceBundle().draft();
        StudioConfig withShortStudio = new StudioConfig(
                cur.hero(), cur.sections(), cur.theme(), cur.navFooter(), cur.top10(), cur.animeStudio(),
                new ShortDramaStudioConfig(true, new HeroStudioConfig(
                        "slider", true, true, true, false, "viewport",
                        780, 620, 520, 48, 28, 85, "Xem ngay", "Chi tiết", List.of(customSlide)))
        );
        studioSvc.saveDraft(withShortStudio);
        studioSvc.publishDraft("Bat hero phim ngan", "admin");

        ShortDramaHubPayload customHub = shortSvc.getHub(studioSvc, viewSvc);
        assertEquals(1, customHub.heroSlides().size());
        assertEquals("sd-hero-1", customHub.heroSlides().get(0).id());
        assertEquals(1, customHub.heroDetails().size());
        assertTrue(customHub.heroDetails().get(0).servers().isEmpty());
        assertEquals(78, customHub.heroStudio().imageFadeHeightDesktopPct());
        assertEquals(85, customHub.heroStudio().mobileGradientOpacity());

        // 3. Kiem tra ProviderRegistry & MovieService dinh tuyen provider=phimngan 100% offline
        CustomSourceService customSourceSvc = new CustomSourceService(props, mapper);
        ObjectProvider<ShortDramaService> sdsProvider = simpleProvider(shortSvc);
        ProviderRegistry registry = new ProviderRegistry(List.of(), customSourceSvc, null, sdsProvider);
        assertTrue(registry.availableCodes().contains("phimngan"));
        assertFalse(registry.get("phimngan").categories().isEmpty());

        MovieService movieService = new MovieService(registry, null, null, null, null, sdsProvider);
        assertEquals(24, movieService.latest("phimngan", MovieQuery.of(1, 24)).meta().totalItems());
        assertEquals(24, movieService.listByType("phimngan", ListType.PHIM_LE, MovieQuery.of(1, 24)).meta().totalItems());
        assertEquals(1, movieService.search("phimngan", "chien than", MovieQuery.of(1, 24)).meta().totalItems());
        assertEquals(6, movieService.listByCategory("phimngan", "hoat-hinh-ai", MovieQuery.of(1, 24)).meta().totalItems());
        MovieDetail detail = movieService.findBySlug("phimngan", "phim-ngan-1");
        assertEquals("Chiến Thần Nghịch Tập", detail.name());
        assertEquals("https://api.meophim.net/phimngan/phim-ngan-1/tap-01/index.m3u8",
                detail.servers().get(0).episodes().get(0).linkM3u8());
        assertNull(detail.servers().get(0).episodes().get(0).linkEmbed());
    }

    @Test
    void anHienPhimLoaiKhoiDanhSachCongKhaiNhungQuanTriVanThay() throws Exception {
        Path file = tempDir.resolve("hide.json");
        MovieSummary a = sampleMovie("a", "a", "Phim A", "HD", List.of(new Taxonomy("ngon-tinh", "Ngôn Tình", "ngon-tinh")), "2026-12-01T00:00:00Z");
        MovieSummary b = sampleMovie("b", "b", "Phim B", "HD", List.of(new Taxonomy("ngon-tinh", "Ngôn Tình", "ngon-tinh")), "2026-12-02T00:00:00Z");
        seedSnapshotAndDetails(file, List.of(a, b), Map.of(
                "a", sampleDetail(a, "https://api.meophim.net/phimngan/a/ep1.m3u8", false),
                "b", sampleDetail(b, "https://api.meophim.net/phimngan/b/ep1.m3u8", false)
        ));

        ShortDramaService svc = new ShortDramaService(file, mapper);
        assertEquals(2, svc.listShortDramas(1, 24).meta().totalItems());

        svc.setHidden("phimngan", "a", true);
        PageResponse<MovieSummary> publicPage = svc.listShortDramas(1, 24);
        assertEquals(1, publicPage.meta().totalItems());
        assertEquals("b", publicPage.items().get(0).slug());
        assertEquals(1, svc.listShortDramaGenres().get(0).total());
        assertTrue(svc.findLocalDetail("a").isEmpty());

        assertEquals(2, svc.adminList("", "all", "all", 1, 20).meta().totalItems());
        PageResponse<ShortDramaService.ShortAdminItem> hiddenOnly = svc.adminList("", "all", "hidden", 1, 20);
        assertEquals(1, hiddenOnly.meta().totalItems());
        assertTrue(hiddenOnly.items().get(0).hidden());
        assertEquals(1, svc.adminList("", "all", "visible", 1, 20).meta().totalItems());
        assertEquals(1, svc.adminList("phim a", "all", "all", 1, 20).meta().totalItems());
        assertEquals(1, svc.listSources().get(0).hiddenCount());

        ShortDramaService reloaded = new ShortDramaService(file, mapper);
        assertEquals(1, reloaded.listShortDramas(1, 24).meta().totalItems());

        svc.setHidden("phimngan", "a", false);
        assertEquals(2, svc.listShortDramas(1, 24).meta().totalItems());
        assertThrows(IllegalArgumentException.class, () -> svc.setHidden("phimngan", "khong-co", true));

        assertEquals(2, svc.setHiddenBulk("phimngan", true));
        assertEquals(0, svc.listShortDramas(1, 24).meta().totalItems());
        assertEquals(2, svc.setHiddenBulk(null, false));
        assertEquals(2, svc.listShortDramas(1, 24).meta().totalItems());
    }

    @Test
    void nguonTuThemDuocCaoLuuBatTatXoaVaKhongDungToiPhimNguonKhac() throws Exception {
        Path file = tempDir.resolve("src.json");
        seedSnapshotAndDetails(file, List.of(
                sampleMovie("a", "a", "Phim A", "HD", List.of(new Taxonomy("ngon-tinh", "Ngôn Tình", "ngon-tinh")), "2026-12-01T00:00:00Z")
        ), Map.of());

        MovieService movieService = mock(MovieService.class);
        CustomSourceService custom = mock(CustomSourceService.class);

        CustomSource src = new CustomSource("short-demo", "Demo", "https://example.com", "", true);
        AtomicReference<List<CustomSource>> store = new AtomicReference<>(List.of(src));
        when(custom.all()).thenAnswer(inv -> store.get());
        when(custom.find(any())).thenAnswer(inv -> store.get().stream()
                .filter(s -> s.id().equals(inv.getArgument(0))).findFirst());
        when(custom.save(any())).thenAnswer(inv -> {
            CustomSource saved = inv.getArgument(0);
            store.set(List.of(saved));
            return saved;
        });
        when(custom.remove("short-demo")).thenAnswer(inv -> {
            store.set(List.of());
            return true;
        });

        MovieSummary s1 = new MovieSummary("d1", "demo-1", "Demo 1", "", "", "", 2026, "series", "FHD", "Vietsub",
                "2 phút/tập", "Tap 1", List.of(new Taxonomy("drama", "Drama", "drama")), List.of(), null, null,
                "short-demo", "2026-12-01T00:00:00Z");
        MovieSummary s2 = new MovieSummary("d2", "demo-2", "Demo 2", "", "", "", 2026, "series", "FHD", "Vietsub",
                "2 phút/tập", "Tap 1", List.of(new Taxonomy("drama", "Drama", "drama")), List.of(), null, null,
                "short-demo", "2026-12-02T00:00:00Z");
        when(movieService.latest(eq("short-demo"), any(MovieQuery.class)))
                .thenReturn(PageResponse.of(List.of(s1, s2), PageMeta.of(1, 64, 2), "short-demo"));

        ShortDramaService svc = new ShortDramaService(file, mapper, movieService, custom);
        assertEquals(1, svc.listShortDramas(1, 24).meta().totalItems());

        assertEquals(2, svc.crawlSourceNow("short-demo"));
        assertEquals(3, svc.listShortDramas(1, 24).meta().totalItems());
        assertEquals(2, svc.listShortDramas(1, 24, "drama").meta().totalItems());
        List<ShortDramaService.ShortSourceView> views = svc.listSources();
        assertEquals(2, views.size());
        assertEquals("phimngan", views.get(0).id());
        assertTrue(views.get(0).builtIn());
        assertEquals("short-demo", views.get(1).id());
        assertEquals(2, views.get(1).itemCount());
        assertFalse(views.get(1).crawling());
        assertNull(views.get(1).lastError());

        svc.setHidden("short-demo", "demo-1", true);
        assertEquals(2, svc.listShortDramas(1, 24).meta().totalItems());
        svc.setSourceEnabled("short-demo", false);
        assertEquals(1, svc.listShortDramas(1, 24).meta().totalItems());
        assertEquals(3, svc.adminList("", "all", "all", 1, 20).meta().totalItems());
        assertEquals(2, svc.adminList("", "short-demo", "all", 1, 20).meta().totalItems());
        svc.setSourceEnabled("short-demo", true);
        assertEquals(2, svc.listShortDramas(1, 24).meta().totalItems());

        when(movieService.latest(eq("short-demo"), any(MovieQuery.class)))
                .thenThrow(new IllegalStateException("nguon chet"));
        assertEquals(0, svc.crawlSourceNow("short-demo"));
        assertEquals(3, svc.adminList("", "all", "all", 1, 20).meta().totalItems());
        assertEquals("nguon chet", svc.listSources().get(1).lastError());

        assertThrows(IllegalArgumentException.class, () -> svc.setSourceEnabled("kkphim", true));
        assertThrows(IllegalArgumentException.class, () -> svc.removeSource("kkphim"));

        svc.removeSource("short-demo");
        assertEquals(1, svc.adminList("", "all", "all", 1, 20).meta().totalItems());
        assertEquals(0, svc.adminList("", "all", "hidden", 1, 20).meta().totalItems());
        assertEquals(1, svc.listSources().size());
    }

    @Test
    void taoIdNguonTuTenVaChanTenTrongHoacTrung() {
        assertEquals("short-phim-moi", ShortDramaService.buildSourceId("Phim Mới!"));
        assertTrue(ShortDramaService.buildSourceId("Mot ten nguon rat rat rat rat dai dong dai").length() <= 31);
        assertFalse(ShortDramaService.buildSourceId("abc-----------------------------------").endsWith("-"));
        CustomSourceService custom = mock(CustomSourceService.class);
        when(custom.find("short-demo")).thenReturn(java.util.Optional.of(
                new CustomSource("short-demo", "Demo", "https://example.com", "", true)));
        ShortDramaService svc = new ShortDramaService(
                tempDir.resolve("id.json"), mapper, null, custom);
        assertThrows(IllegalArgumentException.class, () -> svc.addSource(" ", "https://example.com", ""));
        assertThrows(IllegalArgumentException.class, () -> svc.addSource("Demo", "https://example.com", ""));
    }

    @Test
    void baoVeFileHongKhiKhoiDong() throws Exception {
        Path corrupt = tempDir.resolve("corrupt-short-dramas.json");
        Files.writeString(corrupt, "{bad json");
        ShortDramaService guardSvc = new ShortDramaService(corrupt, mapper);
        assertEquals(0, guardSvc.listShortDramas(1, 24).meta().totalItems());
        assertEquals("{bad json", Files.readString(corrupt));
    }

    @Test
    void dongBoTrucTiepCloudflareR2MovieJsonVaDuPhongXapiHeadPosterVaXoaViewCu() throws Exception {
        Path snapFile = tempDir.resolve("r2-short-dramas.json");
        // Seed snapshot cu voi cursor "xapi:..." va phim cu de kiem tra upgrade len r2-v1:
        MovieSummary legacyMovie = sampleMovie("old-id", "phim-da-xoa", "Phim Đã Xóa", "HD",
                List.of(new Taxonomy("phim-ngan", "Phim Ngắn", "phim-ngan")), "2026-12-01T00:00:00Z");
        Files.writeString(snapFile, mapper.writeValueAsString(
                new ShortDramaService.ShortDramaSnapshot(1_700_000_000L, "xapi:2026-12-16 08:00:00",
                        1_700_000_000_000L, List.of(legacyMovie), List.of())));

        AdminProperties props = new AdminProperties("", tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        AdminStateService adminState = new AdminStateService(props, mapper, new NoOpCacheManager(), mock(MovieService.class));
        MovieViewService viewSvc = new MovieViewService(props, mapper, mock(MovieService.class), adminState);
        // Seed view cu cho phim da xoa (ca alias meophim.com-s6) va phim se giu lai (r2-phim-1)
        viewSvc.recordView("phim-da-xoa", "meophim.com-s6", legacyMovie, "1.1.1.1");
        viewSvc.recordView("r2-phim-1", "phimngan",
                sampleMovie("r2-phim-1", "r2-phim-1", "Phim R2 1", "1080p", List.of(), "2026-12-16T10:00:00Z"),
                "1.1.1.2");

        List<String> r2Queries = new CopyOnWriteArrayList<>();
        List<String> r2AuthHeaders = new CopyOnWriteArrayList<>();
        List<String> headHits = new CopyOnWriteArrayList<>();

        HttpServer r2Server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        r2Server.createContext("/test-bucket", ex -> {
            String auth = ex.getRequestHeaders().getFirst("Authorization");
            String amzDate = ex.getRequestHeaders().getFirst("x-amz-date");
            String sha = ex.getRequestHeaders().getFirst("x-amz-content-sha256");
            if (auth == null || !auth.startsWith("AWS4-HMAC-SHA256 ") || !auth.contains("/auto/s3/aws4_request")
                    || amzDate == null || sha == null) {
                ex.sendResponseHeaders(403, -1);
                ex.close();
                return;
            }
            r2AuthHeaders.add(auth);
            String query = ex.getRequestURI().getRawQuery();
            r2Queries.add(query == null ? "" : query);

            String xml;
            if (query != null && query.contains("continuation-token=page2")) {
                xml = """
                        <?xml version="1.0" encoding="UTF-8"?>
                        <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
                          <IsTruncated>false</IsTruncated>
                          <CommonPrefixes><Prefix>phimngan/r2-mp4-2/</Prefix></CommonPrefixes>
                          <CommonPrefixes><Prefix>phimngan/xapi-fallback-3/</Prefix></CommonPrefixes>
                        </ListBucketResult>
                        """;
            } else {
                xml = """
                        <?xml version="1.0" encoding="UTF-8"?>
                        <ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">
                          <IsTruncated>true</IsTruncated>
                          <NextContinuationToken>page2</NextContinuationToken>
                          <CommonPrefixes><Prefix>phimngan/r2-phim-1/</Prefix></CommonPrefixes>
                          <CommonPrefixes><Prefix>phimngan/tap-01/</Prefix></CommonPrefixes>
                        </ListBucketResult>
                        """;
            }
            byte[] bytes = xml.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/xml");
            ex.sendResponseHeaders(200, bytes.length);
            ex.getResponseBody().write(bytes);
            ex.close();
        });
        r2Server.start();

        HttpServer mediaAndXapiServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        mediaAndXapiServer.createContext("/phimngan/", ex -> {
            String path = ex.getRequestURI().getPath();
            if ("HEAD".equalsIgnoreCase(ex.getRequestMethod())) {
                headHits.add(path);
                if ("/phimngan/xapi-fallback-3/poster.jpg".equals(path)) {
                    ex.sendResponseHeaders(200, -1);
                } else {
                    ex.sendResponseHeaders(404, -1);
                }
                ex.close();
                return;
            }
            String json = switch (path) {
                case "/phimngan/r2-phim-1/movie.json" -> """
                        {
                          "movie": {
                            "name": "51% Của Tôi, Luật Của Tôi",
                            "slug": "r2-phim-1",
                            "origin_name": "",
                            "content": "Mô tả R2 1",
                            "type": "series",
                            "status": "completed",
                            "poster_url": "phimngan/r2-phim-1/tap-01/seg_0000.jpg",
                            "thumb_url": "",
                            "year": null,
                            "quality": "1080p",
                            "lang": "Lồng Tiếng",
                            "category": [],
                            "country": [],
                            "updated_at": "2026-12-16T11:54:30+07:00"
                          },
                          "episodes": [
                            {
                              "server_name": "Lồng Tiếng",
                              "server_data": [
                                {"name": "Tập 01", "slug": "tap-01", "filename": "tap-01", "link_m3u8": "phimngan/r2-phim-1/tap-01/index.m3u8", "link_embed": ""}
                              ]
                            }
                          ]
                        }
                        """;
                case "/phimngan/r2-mp4-2/movie.json" -> """
                        {
                          "movie": {
                            "name": "Phim MP4 R2",
                            "slug": "r2-mp4-2",
                            "poster_url": "phimngan/r2-mp4-2/poster.jpg",
                            "thumb_url": "phimngan/r2-mp4-2/poster.jpg",
                            "quality": "4K",
                            "lang": "Vietsub",
                            "category": [{"slug": "ngon-tinh", "name": "Ngôn Tình"}],
                            "country": [],
                            "updated_at": "2026-12-16T12:00:00+07:00"
                          },
                          "episodes": [
                            {
                              "server_name": "Vietsub",
                              "server_data": [
                                {"name": "Full", "slug": "full", "filename": "full.mp4", "link_m3u8": "phimngan/r2-mp4-2/full.mp4", "link_embed": ""}
                              ]
                            }
                          ]
                        }
                        """;
                default -> null;
            };
            if (json == null) {
                ex.sendResponseHeaders(404, -1);
                ex.close();
                return;
            }
            byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json; charset=utf-8");
            ex.sendResponseHeaders(200, bytes.length);
            ex.getResponseBody().write(bytes);
            ex.close();
        });
        mediaAndXapiServer.createContext("/api/v1/movies/", ex -> {
            String slug = ex.getRequestURI().getPath().substring("/api/v1/movies/".length());
            if (!"xapi-fallback-3".equals(slug)) {
                ex.sendResponseHeaders(404, -1);
                ex.close();
                return;
            }
            String json = """
                    {
                      "slug": "xapi-fallback-3",
                      "title": "Phim Fallback XAPI",
                      "poster": "phimngan/xapi-fallback-3/tap-01/seg_0000.jpg",
                      "status": "completed",
                      "updated_at": "2026-12-16 09:30:00",
                      "categories": [{"slug": "phim-ngan", "name": "Phim Ngắn"}],
                      "episodes": [
                        {"ep_number": 1, "ep_name": "Tập 1", "video_path": "phimngan/xapi-fallback-3/tap-01/index.m3u8"}
                      ]
                    }
                    """;
            byte[] bytes = json.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().add("Content-Type", "application/json; charset=utf-8");
            ex.sendResponseHeaders(200, bytes.length);
            ex.getResponseBody().write(bytes);
            ex.close();
        });
        mediaAndXapiServer.start();

        try {
            String r2Endpoint = "http://127.0.0.1:" + r2Server.getAddress().getPort();
            String mediaAndApiBase = "http://127.0.0.1:" + mediaAndXapiServer.getAddress().getPort();

            ShortDramaService svc = new ShortDramaService(
                    snapFile, mapper, null, null, null,
                    simpleProvider(viewSvc), null,
                    mediaAndApiBase, mediaAndApiBase, "meophim.net", "test-xapi-token",
                    r2Endpoint, "test-bucket", "test-ak", "test-sk",
                    HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build()
            );

            ShortDramaService.ShortDramaSnapshot snap = svc.syncBuiltIn(true);
            assertEquals(2, r2Queries.size());
            assertTrue(r2Queries.get(0).contains("list-type=2"));
            assertTrue(r2Queries.get(0).contains("prefix=phimngan%2F"));
            assertTrue(r2Queries.get(1).contains("continuation-token=page2"));
            assertTrue(snap.removedCursor().startsWith("r2-v1:"));
            assertEquals(3, snap.items().size());
            assertTrue(snap.items().stream().noneMatch(m -> "phim-da-xoa".equals(m.slug())));

            // r2-phim-1: seg_*.jpg & blank thumb phai doi thanh poster.jpg + category mac dinh phim-ngan
            MovieDetail d1 = svc.findLocalDetail("r2-phim-1").orElseThrow();
            assertEquals(mediaAndApiBase + "/phimngan/r2-phim-1/poster.jpg", d1.posterUrl());
            assertEquals(mediaAndApiBase + "/phimngan/r2-phim-1/poster.jpg", d1.thumbUrl());
            assertEquals("phim-ngan", d1.categories().get(0).slug());
            assertEquals(mediaAndApiBase + "/phimngan/r2-phim-1/tap-01/index.m3u8",
                    d1.servers().get(0).episodes().get(0).linkM3u8());
            assertNull(d1.servers().get(0).episodes().get(0).linkDirect());

            // r2-mp4-2: .mp4 dat vao linkDirect, linkM3u8 = null
            MovieDetail d2 = svc.findLocalDetail("r2-mp4-2").orElseThrow();
            assertNull(d2.servers().get(0).episodes().get(0).linkM3u8());
            assertEquals(mediaAndApiBase + "/phimngan/r2-mp4-2/full.mp4",
                    d2.servers().get(0).episodes().get(0).linkDirect());

            // xapi-fallback-3: movie.json 404 -> fallback XAPI -> HEAD poster.jpg 200 -> nang cap poster.jpg
            MovieDetail d3 = svc.findLocalDetail("xapi-fallback-3").orElseThrow();
            assertEquals(mediaAndApiBase + "/phimngan/xapi-fallback-3/poster.jpg", d3.posterUrl());
            assertTrue(headHits.contains("/phimngan/xapi-fallback-3/poster.jpg"));

            // Purge view cu: phim-da-xoa (meophim.com-s6) da bi xoa khoi MovieViewService, r2-phim-1 duoc giu
            assertEquals(1, viewSvc.snapshotTrackedMovies().size());
            assertEquals("r2-phim-1", viewSvc.snapshotTrackedMovies().get(0).slug());

            // listSources khi R2 bat khong lo secret key
            var sourceView = svc.listSources().get(0);
            assertEquals(ShortDramaService.BUILT_IN_R2_SOURCE_NAME, sourceView.name());
            assertEquals(r2Endpoint + "/test-bucket", sourceView.baseUrl());
            assertFalse(sourceView.toString().contains("test-sk"));
            assertFalse(sourceView.toString().contains("test-ak"));

            // listShortDramas voi sort=most_viewed dua r2-phim-1 (co view) len dau
            PageResponse<MovieSummary> mostViewedPage = svc.listShortDramas(1, 24, null, "most_viewed");
            assertEquals(3, mostViewedPage.meta().totalItems());
            assertEquals("r2-phim-1", mostViewedPage.items().get(0).slug());

            // Ghi nhan them view cho mot phim bi xoa -> buildMostViewed / rankMostViewed van loai bo nghiem ngat
            viewSvc.recordView("ma-da-xoa", "phimngan", legacyMovie, "9.9.9.9");
            ShortDramaHubPayload hub = svc.getHub(null, viewSvc);
            assertTrue(hub.mostViewed().stream().noneMatch(m -> "ma-da-xoa".equals(m.slug())));
            assertTrue(hub.rankMostViewed().stream().noneMatch(r -> "ma-da-xoa".equals(r.slug())));
            assertEquals("r2-phim-1", hub.mostViewed().get(0).slug());
        } finally {
            r2Server.stop(0);
            mediaAndXapiServer.stop(0);
        }
    }

    @Test
    void settingsServiceQuanLyR2KeysChuanHoaEndpointChanSsrfVaKhongLoBiMat() {
        AdminProperties props = new AdminProperties("", tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        SettingsService settings = new SettingsService(
                props,
                new ZCloudProperties(null, null, null, null, null, 0),
                new TmdbProperties(null, null, null, null, null),
                mapper
        );
        assertEquals("helloworld", settings.shortDramaR2Bucket());
        assertThrows(IllegalArgumentException.class, () ->
                settings.put(SettingsService.SHORT_DRAMA_R2_ENDPOINT, "http://127.0.0.1:9000"));

        settings.put(SettingsService.SHORT_DRAMA_R2_ENDPOINT, "https://example.com///");
        settings.put(SettingsService.SHORT_DRAMA_R2_BUCKET, "my-bucket");
        settings.put(SettingsService.SHORT_DRAMA_R2_ACCESS_KEY_ID, "dummy-ak");
        settings.put(SettingsService.SHORT_DRAMA_R2_SECRET_ACCESS_KEY, "dummy-sk-secret");

        assertEquals("https://example.com", settings.shortDramaR2Endpoint());
        assertEquals("my-bucket", settings.shortDramaR2Bucket());
        assertEquals("dummy-ak", settings.shortDramaR2AccessKeyId());
        assertEquals("dummy-sk-secret", settings.shortDramaR2SecretAccessKey());

        Map<String, Map<String, Object>> status = settings.status();
        assertEquals(true, status.get(SettingsService.SHORT_DRAMA_R2_ENDPOINT).get("set"));
        assertEquals("cms", status.get(SettingsService.SHORT_DRAMA_R2_BUCKET).get("source"));
        assertEquals(true, status.get(SettingsService.SHORT_DRAMA_R2_ACCESS_KEY_ID).get("set"));
        assertEquals(true, status.get(SettingsService.SHORT_DRAMA_R2_SECRET_ACCESS_KEY).get("set"));
        assertFalse(status.toString().contains("dummy-sk-secret"));
        assertFalse(status.toString().contains("dummy-ak"));
    }

    @Test
    void lichQuetTuDongChayLuc00Va06GioVnVaAdminQuetThuCongCapNhatPhimMoi() throws Exception {
        var autoMethod = ShortDramaService.class.getDeclaredMethod("scheduledAutoUpdate");
        var autoSched = autoMethod.getAnnotation(org.springframework.scheduling.annotation.Scheduled.class);
        assertNotNull(autoSched);
        assertEquals("0 * * * * *", autoSched.cron());
        assertEquals("Asia/Ho_Chi_Minh", autoSched.zone());

        var defaultSched = ShortDramaService.ShortCrawlSchedule.defaults();
        assertTrue(defaultSched.autoSyncEnabled());
        assertEquals("fixed_hours", defaultSched.scheduleMode());
        assertEquals("0,6", defaultSched.scheduleHours());
        assertEquals(720, defaultSched.intervalMinutes());

        Path snapFile = tempDir.resolve("short-dramas-admin-crawl.json");
        AtomicBoolean phaseTwo = new AtomicBoolean(false);
        HttpServer xapiSrv = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        xapiSrv.createContext("/api/v1/movies", ex -> {
            String path = ex.getRequestURI().getPath();
            String body;
            if ("/api/v1/movies".equals(path)) {
                body = phaseTwo.get()
                        ? """
                          {"items":[{"slug":"phim-1","title":"Phim 1","updated_at":"2026-12-17 00:00:00"},{"slug":"phim-2-moi","title":"Phim 2 Mới","updated_at":"2026-12-17 06:00:00"}],"next_cursor":null}
                          """
                        : """
                          {"items":[{"slug":"phim-1","title":"Phim 1","updated_at":"2026-12-17 00:00:00"}],"next_cursor":null}
                          """;
            } else {
                String slug = path.substring("/api/v1/movies/".length());
                body = """
                        {
                          "slug": "%s",
                          "title": "Phim %s",
                          "poster": "phimngan/%s/long-tieng/tap-01/seg_0000.jpg",
                          "status": "ongoing",
                          "total_episodes": 1,
                          "updated_at": "2026-12-17 00:00:00",
                          "categories": [{"slug": "ngon-tinh", "name": "Ngôn tình"}],
                          "episodes": [{"id": 1, "ep_number": 1, "ep_name": "Tập 1", "video_path": "phimngan/%s/long-tieng/tap-01/index.m3u8"}]
                        }
                        """.formatted(slug, slug, slug, slug);
            }
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            ex.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
            ex.sendResponseHeaders(200, bytes.length);
            ex.getResponseBody().write(bytes);
            ex.close();
        });
        xapiSrv.start();
        try {
            String base = "http://127.0.0.1:" + xapiSrv.getAddress().getPort();
            ShortDramaService svc = new ShortDramaService(
                    snapFile, mapper, null, null, null, null, null,
                    base, base, "meophim.net", "test-key", HttpClient.newHttpClient());
            svc.syncBuiltIn(true);
            assertEquals(1, svc.listShortDramas(1, 20).items().size());

            // Them phim moi phia nguon, gia lap Admin bam nut quet ("startCrawl")
            phaseTwo.set(true);
            assertTrue(svc.startCrawl(ShortDramaService.BUILT_IN_SOURCE));
            long deadline = System.currentTimeMillis() + 5000;
            while (System.currentTimeMillis() < deadline) {
                var builtIn = svc.listSources().stream()
                        .filter(s -> ShortDramaService.BUILT_IN_SOURCE.equals(s.id()))
                        .findFirst().orElseThrow();
                if (!builtIn.crawling() && builtIn.itemCount() >= 2) {
                    break;
                }
                Thread.sleep(50);
            }
            var after = svc.listSources().stream()
                    .filter(s -> ShortDramaService.BUILT_IN_SOURCE.equals(s.id()))
                    .findFirst().orElseThrow();
            assertFalse(after.crawling());
            assertNull(after.lastError());
            assertEquals(2, after.itemCount());
            assertTrue(after.lastCrawledAtMs() > 0);
            assertEquals(2, svc.listShortDramas(1, 20).items().size());
        } finally {
            xapiSrv.stop(0);
        }
    }

    private static <T> ObjectProvider<T> simpleProvider(T instance) {
        return new ObjectProvider<>() {
            @Override public T getObject() { return instance; }
            @Override public T getObject(Object... args) { return instance; }
            @Override public T getIfAvailable() { return instance; }
            @Override public T getIfUnique() { return instance; }
        };
    }
}
