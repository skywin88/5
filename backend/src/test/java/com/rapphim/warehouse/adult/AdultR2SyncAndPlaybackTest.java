package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryController;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService.PlaybackInfoView;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService.StreamAssetResult;
import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService;
import com.rapphim.warehouse.adult.moderation.AdultR2SyncService.R2SyncStatus;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.config.AdminProperties;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu crawl R2 layout that (Hentai/, Phim18/, Reels/), bao ve Class A ops bang delimiter='/',
 * parse movie.json boc {movie, episodes} + fallback thu muc con, tu tao danh muc theo scopeType,
 * bo qua ETag khong doi va chon tap khi phat HLS (?ep=...).
 */
class AdultR2SyncAndPlaybackTest {

    @TempDir
    Path tempDir;

    @Test
    void crawlsRealBucketLayoutWithClassAProtectionCategoriesMultiEpisodeAndPlaybackSelection() throws Exception {
        Map<String, StoredObj> bucket = new ConcurrentHashMap<>();
        AtomicInteger listRequests = new AtomicInteger(0);
        AtomicInteger listWithoutDelimiter = new AtomicInteger(0);
        AtomicInteger getObjectRequests = new AtomicInteger(0);

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/helloworld", exchange -> {
            String method = exchange.getRequestMethod();
            String rawPath = exchange.getRequestURI().getRawPath();
            String query = exchange.getRequestURI().getRawQuery();
            if ("GET".equals(method) && "/helloworld".equals(rawPath) && query != null && query.contains("list-type=2")) {
                listRequests.incrementAndGet();
                String prefix = extractQueryParam(query, "prefix");
                String delimiter = extractQueryParam(query, "delimiter");
                if (!"/".equals(delimiter)) {
                    listWithoutDelimiter.incrementAndGet();
                }
                List<String> keys = bucket.keySet().stream()
                        .filter(k -> prefix.isEmpty() || k.startsWith(prefix))
                        .sorted()
                        .toList();
                StringBuilder xml = new StringBuilder("<ListBucketResult><Prefix>")
                        .append(escapeXml(prefix)).append("</Prefix><IsTruncated>false</IsTruncated>");
                if ("/".equals(delimiter)) {
                    LinkedHashSet<String> cps = new LinkedHashSet<>();
                    for (String k : keys) {
                        String rest = k.substring(prefix.length());
                        int slash = rest.indexOf('/');
                        if (slash >= 0) {
                            cps.add(prefix + rest.substring(0, slash + 1));
                        } else {
                            StoredObj o = bucket.get(k);
                            xml.append("<Contents><Key>").append(escapeXml(k)).append("</Key>")
                                    .append("<Size>").append(o.data().length).append("</Size>")
                                    .append("<ETag>\"").append(escapeXml(o.etag())).append("\"</ETag>")
                                    .append("<LastModified>2026-12-17T00:00:00Z</LastModified></Contents>");
                        }
                    }
                    for (String cp : cps) {
                        xml.append("<CommonPrefixes><Prefix>").append(escapeXml(cp)).append("</Prefix></CommonPrefixes>");
                    }
                } else {
                    for (String k : keys) {
                        StoredObj o = bucket.get(k);
                        xml.append("<Contents><Key>").append(escapeXml(k)).append("</Key>")
                                .append("<Size>").append(o.data().length).append("</Size>")
                                .append("<ETag>\"").append(escapeXml(o.etag())).append("\"</ETag>")
                                .append("<LastModified>2026-12-17T00:00:00Z</LastModified></Contents>");
                    }
                }
                xml.append("</ListBucketResult>");
                send(exchange, 200, "application/xml", xml.toString().getBytes(StandardCharsets.UTF_8));
                return;
            }
            if ("GET".equals(method) && rawPath.startsWith("/helloworld/")) {
                getObjectRequests.incrementAndGet();
                String key = URLDecoder.decode(rawPath.substring("/helloworld/".length()), StandardCharsets.UTF_8);
                StoredObj obj = bucket.get(key);
                if (obj == null) {
                    send(exchange, 404, "text/plain", new byte[0]);
                    return;
                }
                send(exchange, 200, "application/octet-stream", obj.data());
                return;
            }
            send(exchange, 405, "text/plain", new byte[0]);
        });
        server.start();

        try {
            String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
            AdultProperties props = new AdultProperties(
                    false, "test-gate-secret-32-chars-minimum!!", "", "", "/phimhay",
                    AdultProperties.Postgres.defaults(),
                    AdultProperties.Redis.defaults(),
                    new AdultProperties.R2(endpoint, "helloworld", "https://api.meophim.net",
                            "ak", "sk", "adult-private", "adult-kyc", "adult-public", "jpg", 2, 1080)
            );
            ObjectMapper mapper = new ObjectMapper();
            AdultWarehouseStore store = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
            AdultSettingsService settingsSvc = new AdultSettingsService(
                    tempDir.resolve("adult-settings.json"), mapper, props);
            settingsSvc.updateSettings(new AdultSettingsPatch(
                    true, true, true, true, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null
            ));
            R2S3Client r2 = new R2S3Client(props, null, HttpClient.newHttpClient(), false);
            AdultR2SyncService syncService = new AdultR2SyncService(store, r2, mapper);
            AdultDiscoveryService discoveryService = new AdultDiscoveryService(store, settingsSvc, null, null, null);
            AdultPlaybackService playbackService = new AdultPlaybackService(
                    store, settingsSvc, r2, props,
                    new AdminProperties(null, tempDir.resolve("custom-sources.json").toString(),
                            Duration.ofSeconds(5), Duration.ofSeconds(10)));
            AdultDiscoveryController controller = new AdultDiscoveryController(discoveryService, playbackService);

            // 1. Hentai da tap voi wrapped movie.json + 50 segment jpg (khong duoc list seg_*.jpg)
            String hentaiSlug = "1ldk-jk-ikinari-doukyo-micchaku-hatsu-ecchi";
            String hentaiMovieJson = """
                    {
                      "movie": {
                        "name": "1LDK JK Doukyo",
                        "slug": "1ldk-jk-ikinari-doukyo-micchaku-hatsu-ecchi",
                        "content": "<p>Noi dung <b>Hentai</b> 2 tap</p>",
                        "poster_url": "Hentai/1ldk-jk-ikinari-doukyo-micchaku-hatsu-ecchi/poster.jpg",
                        "thumb_url": "Hentai/1ldk-jk-ikinari-doukyo-micchaku-hatsu-ecchi/poster.jpg",
                        "type": "hentai",
                        "category": [
                          { "name": "Hentai 2D", "slug": "hentai-2d" },
                          { "name": "Uncensored", "slug": "uncensored" }
                        ],
                        "tags": ["school", "romance"],
                        "duration": 1440,
                        "views": 888
                      },
                      "episodes": [
                        {
                          "server_name": "VIP #1",
                          "server_data": [
                            { "name": "Tập 1", "slug": "tap-01", "link_m3u8": "Hentai/1ldk-jk-ikinari-doukyo-micchaku-hatsu-ecchi/tap-01/index.m3u8" },
                            { "name": "Tập 2", "slug": "tap-02", "link_m3u8": "https://api.meophim.net/Hentai/1ldk-jk-ikinari-doukyo-micchaku-hatsu-ecchi/tap-02/index.m3u8" }
                          ]
                        }
                      ]
                    }
                    """;
            bucket.put("Hentai/" + hentaiSlug + "/movie.json", new StoredObj(hentaiMovieJson.getBytes(StandardCharsets.UTF_8), "etag-h-mj-1"));
            bucket.put("Hentai/" + hentaiSlug + "/poster.jpg", new StoredObj(new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x01}, "etag-h-p"));
            bucket.put("Hentai/" + hentaiSlug + "/tap-01/index.m3u8", new StoredObj("#EXTM3U\n#EXTINF:2.0,\nseg_000.jpg\n#EXT-X-ENDLIST\n".getBytes(StandardCharsets.UTF_8), "etag-h-1"));
            bucket.put("Hentai/" + hentaiSlug + "/tap-02/index.m3u8", new StoredObj("#EXTM3U\n#EXTINF:2.0,\nseg_000.jpg\n#EXT-X-ENDLIST\n".getBytes(StandardCharsets.UTF_8), "etag-h-2"));
            for (int i = 0; i < 25; i++) {
                String seg = String.format("seg_%03d.jpg", i);
                bucket.put("Hentai/" + hentaiSlug + "/tap-01/" + seg, new StoredObj(new byte[]{0x47, 0x40, 0x11, (byte) i}, "e-" + i));
                bucket.put("Hentai/" + hentaiSlug + "/tap-02/" + seg, new StoredObj(new byte[]{0x47, 0x40, 0x12, (byte) i}, "e2-" + i));
            }

            // 2. Phim18 voi movie.json co episodes rong -> fallback sang thu muc full/index.m3u8
            String phimSlug = "hvl-demo-movie";
            String phimMovieJson = """
                    {
                      "movie": {
                        "name": "Phim 18 Full Demo",
                        "content": "Mo ta phim 18",
                        "category": [{ "name": "JAV HD", "slug": "jav-hd" }],
                        "duration": "30 phút"
                      },
                      "episodes": []
                    }
                    """;
            bucket.put("Phim18/" + phimSlug + "/movie.json", new StoredObj(phimMovieJson.getBytes(StandardCharsets.UTF_8), "etag-p-mj-1"));
            bucket.put("Phim18/" + phimSlug + "/poster.jpg", new StoredObj(new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, 0x02}, "etag-p-p"));
            bucket.put("Phim18/" + phimSlug + "/full/index.m3u8", new StoredObj("#EXTM3U\n#EXTINF:2.0,\nseg_000.jpg\n#EXT-X-ENDLIST\n".getBytes(StandardCharsets.UTF_8), "etag-p-full"));
            bucket.put("Phim18/" + phimSlug + "/full/seg_000.jpg", new StoredObj(new byte[]{0x47, 0x40, 0x13, 0x01}, "etag-p-s0"));

            // 3. Reels voi movie.json flat legacy + full/index.m3u8
            String reelSlug = "td-100";
            bucket.put("Reels/" + reelSlug + "/movie.json", new StoredObj(
                    "{\"title\":\"Reel TD 100\",\"durationSec\":45,\"width\":720,\"height\":1280}".getBytes(StandardCharsets.UTF_8),
                    "etag-r-mj-1"));
            bucket.put("Reels/" + reelSlug + "/full/index.m3u8", new StoredObj("#EXTM3U\n".getBytes(StandardCharsets.UTF_8), "etag-r-full"));

            // 4. Legacy lowercase folder van hoat dong binh thuong
            bucket.put("reels/legacy-reel/index.m3u8", new StoredObj("#EXTM3U\n".getBytes(StandardCharsets.UTF_8), "etag-lr-1"));

            R2SyncStatus status1 = syncService.scanNow("admin");
            assertEquals("ok", status1.lastStatus());
            assertEquals(List.of("Hentai/", "Phim18/", "Reels/"), status1.scannedPrefixes());
            assertEquals(4, status1.importedCount());
            assertEquals(0, status1.updatedCount());
            assertEquals(0, status1.skippedCount());
            assertEquals(0, listWithoutDelimiter.get(), "Khong duoc phep goi listObjectsV2 khong co delimiter='/'");

            // Kiem tra metadata + multi-episode + categories + tags
            AdultVideoRecord hentai = store.findVideoBySlug(hentaiSlug).orElseThrow();
            assertEquals("HENTAI", hentai.type());
            assertEquals("1LDK JK Doukyo", hentai.title());
            assertEquals("Noi dung Hentai 2 tap", hentai.description());
            assertEquals("hentai-2d", hentai.categorySlug());
            assertEquals(888L, hentai.viewCount());
            assertEquals(1440, hentai.durationSec());
            assertEquals(2, hentai.episodes().size());
            assertEquals("tap-01", hentai.episodes().get(0).slug());
            assertEquals("https://api.meophim.net/Hentai/" + hentaiSlug + "/tap-01/index.m3u8", hentai.episodes().get(0).hlsUrl());
            assertEquals("tap-02", hentai.episodes().get(1).slug());
            assertEquals(hentai.episodes().get(0).hlsUrl(), hentai.hlsMasterUrl());
            assertTrue(hentai.tags().containsAll(List.of("hentai-2d", "uncensored", "hentai", "r2_sync", "school", "romance")));

            AdultVideoRecord phim = store.findVideoBySlug(phimSlug).orElseThrow();
            assertEquals("MOVIE_18", phim.type());
            assertEquals("jav-hd", phim.categorySlug());
            assertEquals(1800, phim.durationSec());
            assertEquals(1, phim.episodes().size());
            assertEquals("full", phim.episodes().get(0).slug());
            assertEquals("https://api.meophim.net/Phim18/" + phimSlug + "/full/index.m3u8", phim.hlsMasterUrl());

            AdultVideoRecord reel = store.findVideoBySlug(reelSlug).orElseThrow();
            assertEquals("REELS", reel.type());
            assertEquals("vertical", reel.orientation());
            assertEquals("reels", reel.categorySlug());
            assertEquals(1, reel.episodes().size());

            // Kiem tra auto-created categories va scopeType
            AdultCategoryRecord hentai2dCat = store.findCategory("hentai-2d").orElseThrow();
            assertEquals("HENTAI", hentai2dCat.scopeType());
            assertEquals("Hentai 2D", hentai2dCat.name());
            assertTrue(hentai2dCat.enabled());
            AdultCategoryRecord javCat = store.findCategory("jav-hd").orElseThrow();
            assertEquals("MOVIE_18", javCat.scopeType());

            // Loc catalog theo ca root tab ("hentai") lan genre ("hentai-2d", "uncensored")
            assertEquals(1, discoveryService.catalog(null, "hentai", "new", null, null, 20).total());
            assertEquals(1, discoveryService.catalog(null, "hentai-2d", "new", null, null, 20).total());
            assertEquals(1, discoveryService.catalog(null, "uncensored", "new", null, null, 20).total());
            assertEquals(1, discoveryService.catalog(null, "jav-hd", "new", null, null, 20).total());

            // Khi tat hentaiEnabled -> an ca hentai-2d khoi listCategories va catalog
            settingsSvc.updateSettings(new AdultSettingsPatch(
                    true, null, null, false, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null
            ));
            assertTrue(store.listCategories(false, false).stream().noneMatch(c -> "hentai-2d".equals(c.slug())));
            assertEquals(0, discoveryService.catalog(null, "hentai-2d", "new", null, null, 20).total());

            // Bat lai hentaiEnabled de kiem tra playback
            settingsSvc.updateSettings(new AdultSettingsPatch(
                    true, null, null, true, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null
            ));

            // 5. Lan quet thu 2 khong doi gi -> skippedCount = 4, 0 GetObject (khong tai lai movie.json)
            getObjectRequests.set(0);
            listRequests.set(0);
            R2SyncStatus status2 = syncService.scanNow("cron");
            assertEquals("ok", status2.lastStatus());
            assertEquals(0, status2.importedCount());
            assertEquals(0, status2.updatedCount());
            assertEquals(4, status2.skippedCount());
            assertEquals(0, getObjectRequests.get(), "Khong duoc tai lai movie.json khi ETag khong doi");
            assertEquals(0, listWithoutDelimiter.get());
            assertTrue(listRequests.get() <= 12, "So Class A list requests phai cuc nho");

            // 6. Them tap-03 va doi ETag movie.json -> updatedCount = 1, skippedCount = 3
            String tap2FullUrl = "https://api.meophim.net/Hentai/" + hentaiSlug + "/tap-02/index.m3u8";
            String updatedHentaiJson = hentaiMovieJson.replace(
                    "\"" + tap2FullUrl + "\"",
                    "\"" + tap2FullUrl + "\" }, { \"name\": \"Tập 3\", \"slug\": \"tap-03\", \"link_m3u8\": \"Hentai/" + hentaiSlug + "/tap-03/index.m3u8\""
            );
            bucket.put("Hentai/" + hentaiSlug + "/movie.json", new StoredObj(updatedHentaiJson.getBytes(StandardCharsets.UTF_8), "etag-h-mj-2"));
            bucket.put("Hentai/" + hentaiSlug + "/tap-03/index.m3u8", new StoredObj("#EXTM3U\n#EXTINF:2.0,\nseg_000.jpg\n#EXT-X-ENDLIST\n".getBytes(StandardCharsets.UTF_8), "etag-h-3"));
            R2SyncStatus status3 = syncService.scanNow("cron");
            assertEquals(0, status3.importedCount());
            assertEquals(1, status3.updatedCount());
            assertEquals(3, status3.skippedCount());
            assertEquals(3, store.findVideoBySlug(hentaiSlug).orElseThrow().episodes().size());

            // 7. Playback controller ?ep=tap-02 + proxy m3u8 + segment
            MockHttpServletRequest req = new MockHttpServletRequest();
            req.setAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID, "user-1");
            PlaybackInfoView pb = controller.playback(hentaiSlug, "tap-02", req).getBody().data();
            assertNotNull(pb);
            assertEquals("tap-02", pb.currentEpisodeSlug());
            assertEquals(pb.hlsUrl(), pb.streamUrl());
            assertTrue(pb.streamUrl().endsWith("/tap-02/index.m3u8"));
            assertEquals(3, pb.episodes().size());
            assertTrue(pb.episodes().get(0).streamUrl().endsWith("/tap-01/index.m3u8"));
            assertTrue(pb.episodes().get(1).streamUrl().endsWith("/tap-02/index.m3u8"));

            StreamAssetResult playlist = playbackService.serveStreamAsset(pb.streamToken(), "tap-02/index.m3u8");
            String m3u8Text = new String(playlist.bytes(), StandardCharsets.UTF_8);
            assertTrue(m3u8Text.contains("/api/v1/adult/stream/" + pb.streamToken() + "/tap-02/seg_000.jpg"));

            StreamAssetResult seg = playbackService.serveStreamAsset(pb.streamToken(), "tap-02/seg_000.jpg");
            assertEquals("video/mp2t", seg.contentType());
            assertEquals(0x12, seg.bytes()[2]);

            // VideoDetail cung tra ve danh sach episodes
            var detail = discoveryService.videoDetail(hentaiSlug, "user-1");
            assertEquals(3, detail.video().episodes().size());
            assertEquals("tap-01", detail.video().episodes().get(0).slug());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void backwardCompatibleDeserializationOfLegacyAdultWarehouseJson() throws Exception {
        Path legacyFile = tempDir.resolve("legacy-adult-warehouse.json");
        String legacyJson = """
                {
                  "nextVideoId": 2,
                  "categories": [
                    { "slug": "hentai", "name": "Hentai", "description": "Hentai", "sortOrder": 3, "enabled": true, "createdAt": "2026-01-01T00:00:00Z" }
                  ],
                  "videos": [
                    {
                      "id": 1,
                      "slug": "legacy-video",
                      "type": "HENTAI",
                      "title": "Legacy Video",
                      "description": "",
                      "categorySlug": "hentai",
                      "tags": ["hentai"],
                      "uploaderUserId": "r2-sync",
                      "sourceKind": "r2_sync",
                      "status": "PUBLISHED",
                      "publicHlsPrefix": "hentai/legacy-video/",
                      "hlsMasterUrl": "https://cdn.test/hentai/legacy-video/index.m3u8",
                      "r2Fingerprint": "old-fp",
                      "createdAt": "2026-01-01T00:00:00Z",
                      "updatedAt": "2026-01-01T00:00:00Z"
                    }
                  ]
                }
                """;
        Files.writeString(legacyFile, legacyJson);
        AdultWarehouseStore store = new AdultWarehouseStore(legacyFile, new ObjectMapper());
        AdultVideoRecord v = store.findVideoBySlug("legacy-video").orElseThrow();
        assertNotNull(v.episodes());
        assertTrue(v.episodes().isEmpty());
        AdultCategoryRecord cat = store.findCategory("hentai").orElseThrow();
        assertEquals("", cat.scopeType());
    }

    private record StoredObj(byte[] data, String etag) {}

    private static void send(HttpExchange exchange, int status, String contentType, byte[] body) throws IOException {
        exchange.getResponseHeaders().set("Content-Type", contentType);
        exchange.sendResponseHeaders(status, body.length == 0 ? -1 : body.length);
        if (body.length > 0) {
            try (OutputStream os = exchange.getResponseBody()) {
                os.write(body);
            }
        } else {
            exchange.close();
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
