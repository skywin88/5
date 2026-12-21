package com.rapphim.warehouse.service.audio;

import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UpstreamException;
import com.rapphim.warehouse.service.audio.AudioModels.AudioAdminBundle;
import com.rapphim.warehouse.service.audio.AudioModels.AudioCategory;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannel;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannelPatchInput;
import com.rapphim.warehouse.service.audio.AudioModels.AudioConfig;
import com.rapphim.warehouse.service.audio.AudioModels.AudioDiscoverItem;
import com.rapphim.warehouse.service.audio.AudioModels.AudioEpisode;
import com.rapphim.warehouse.service.audio.AudioModels.AudioEpisodesPageResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioHubResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioPlayResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioSyncSummary;
import com.rapphim.warehouse.web.PublicAudioController;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.ResponseEntity;
import org.springframework.mock.web.MockHttpServletResponse;
import tools.jackson.databind.ObjectMapper;

import javax.net.ssl.SSLSession;
import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu don vi cho AudioService: phan tich RSS (chong XXE), Internet Archive JSON,
 * an/hien danh muc/kenh/tap, chong SSRF va luu tru JSON nguyen tu.
 */
class AudioServiceTest {

    @TempDir
    Path tempDir;

    private AdminProperties testProperties() {
        return new AdminProperties(
                "test-admin-token",
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(3),
                Duration.ofSeconds(5)
        );
    }

    private AudioService newService() {
        return new AudioService(testProperties(), new ObjectMapper());
    }

    private AudioService newStubbedService(Map<String, String> responsesByUrl) {
        return new AudioService(testProperties(), new ObjectMapper()) {
            @Override
            String fetchTextSafe(String rawUrl, String sourceLabel) {
                for (Map.Entry<String, String> entry : responsesByUrl.entrySet()) {
                    if (rawUrl.equals(entry.getKey()) || rawUrl.startsWith(entry.getKey())) {
                        String val = entry.getValue();
                        if ("__ERROR__".equals(val)) {
                            throw new UpstreamException("audio", "Simulated upstream error for " + sourceLabel);
                        }
                        return val;
                    }
                }
                throw new UpstreamException("audio", "Unstubbed URL: " + rawUrl);
            }
        };
    }

    @Test
    void seedsDefaultCategoriesAndCuratedChannelsOnStartup() {
        AudioService service = newService();
        AudioHubResponse hub = service.publicHub();
        AudioAdminBundle bundle = service.adminBundle();

        assertTrue(hub.config().enabled());
        assertEquals(8, hub.categories().size());
        assertFalse(hub.categories().stream().anyMatch(c -> "audio-18".equals(c.id())));
        assertEquals(9, bundle.categories().size());
        assertTrue(bundle.categories().stream().anyMatch(c ->
                "audio-18".equals(c.id()) && "Audio 18+".equals(c.name()) && c.hidden()));
        assertTrue(hub.categories().stream().anyMatch(c ->
                "van-hoc-viet-nam".equals(c.id()) && "Audio Văn học Việt Nam".equals(c.name())));
        assertTrue(hub.categories().stream().anyMatch(c ->
                "nghe-truyen-dem-khuya".equals(c.id()) && "Nghe truyện đêm khuya".equals(c.name())));
        assertEquals(30, hub.channels().size());
        assertFalse(bundle.channels().stream().anyMatch(c -> "18-audio-erotica".equals(c.id())));
        assertTrue(Files.exists(tempDir.resolve("audio-state.json")));
    }

    @Test
    void parsesRssXmlAndBlocksXxeInjection() {
        AudioService service = newService();

        String xxePayload = """
                <?xml version="1.0" encoding="UTF-8"?>
                <!DOCTYPE rss [
                  <!ENTITY secret SYSTEM "file:///etc/passwd">
                ]>
                <rss version="2.0"><channel><title>Evil</title><item><title>&secret;</title></item></channel></rss>
                """;
        assertThrows(IllegalArgumentException.class,
                () -> service.parseRssXml("test-ch", xxePayload));

        String validRss = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
                  <channel>
                    <title>Sách Nói Test</title>
                    <itunes:image href="https://cdn.example.com/channel-cover.jpg" />
                    <item>
                      <guid>ep-guid-1</guid>
                      <title>Tập 1: Khởi đầu</title>
                      <description>&lt;p&gt;Nội dung &lt;b&gt;tóm tắt&lt;/b&gt; tập một.&lt;/p&gt;</description>
                      <enclosure url="https://cdn.example.com/ep1.mp3" length="123456" type="audio/mpeg" />
                      <itunes:duration>1845</itunes:duration>
                      <pubDate>Mon, 01 Jan 2026 08:00:00 GMT</pubDate>
                    </item>
                    <item>
                      <guid>ep-guid-2</guid>
                      <title>Tập 2: Mở rộng</title>
                      <enclosure url="https://cdn.example.com/ep2.m4a" type="audio/mp4" />
                      <itunes:duration>42:10</itunes:duration>
                      <itunes:image href="https://cdn.example.com/ep2-cover.jpg" />
                    </item>
                    <item>
                      <title>Mục thiếu enclosure</title>
                    </item>
                  </channel>
                </rss>
                """;

        AudioService.RssParseResult parsed = service.parseRssFeed("test-ch", validRss);
        assertEquals("https://cdn.example.com/channel-cover.jpg", parsed.channelCover());
        assertEquals(2, parsed.episodes().size());

        AudioEpisode ep1 = parsed.episodes().get(0);
        assertEquals("Tập 1: Khởi đầu", ep1.title());
        assertEquals("Nội dung tóm tắt tập một.", ep1.description());
        assertEquals("https://cdn.example.com/ep1.mp3", ep1.audioUrl());
        assertEquals("30:45", ep1.duration());
        assertEquals("https://cdn.example.com/channel-cover.jpg", ep1.coverUrl());
        assertEquals("Mon, 01 Jan 2026 08:00:00 GMT", ep1.publishedAt());

        AudioEpisode ep2 = parsed.episodes().get(1);
        assertEquals("https://cdn.example.com/ep2.m4a", ep2.audioUrl());
        assertEquals("42:10", ep2.duration());
        assertEquals("https://cdn.example.com/ep2-cover.jpg", ep2.coverUrl());
    }

    @Test
    void parsesInternetArchiveMetadataFilteringAudioAndEncodingPaths() {
        AudioService service = newService();
        String archiveJson = """
                {
                  "metadata": {
                    "title": "Truyện Đêm Khuya VOV",
                    "publicdate": "2020-08-15T00:00:00Z"
                  },
                  "files": [
                    { "name": "truyendemkhuyavov2020_files.xml", "format": "Metadata" },
                    { "name": "cover.jpg", "format": "JPEG" },
                    { "name": "Tap 02 - Dem Trang.mp3", "source": "original", "track": "2", "length": "905.2" },
                    { "name": "Tap 01 - Mua Thu.mp3", "source": "original", "track": "1", "title": "Tập 01: Mùa Thu", "length": "1200" },
                    { "name": "Tap 01 - Mua Thu.ogg", "source": "derivative", "track": "1", "length": "1200" },
                    { "name": "Bonus_story.m4a", "source": "original", "length": "25:30" }
                  ]
                }
                """;

        List<AudioEpisode> episodes = service.parseArchiveMetadata("vov-arch", "truyendemkhuyavov2020", archiveJson);
        assertEquals(3, episodes.size());

        assertEquals("Tập 01: Mùa Thu", episodes.get(0).title());
        assertEquals("https://archive.org/download/truyendemkhuyavov2020/Tap%2001%20-%20Mua%20Thu.mp3",
                episodes.get(0).audioUrl());
        assertEquals("20:00", episodes.get(0).duration());
        assertEquals("https://archive.org/services/img/truyendemkhuyavov2020", episodes.get(0).coverUrl());

        assertEquals("https://archive.org/download/truyendemkhuyavov2020/Tap%2002%20-%20Dem%20Trang.mp3",
                episodes.get(1).audioUrl());
        assertEquals("15:05", episodes.get(1).duration());

        assertEquals("https://archive.org/download/truyendemkhuyavov2020/Bonus_story.m4a",
                episodes.get(2).audioUrl());
        assertEquals("25:30", episodes.get(2).duration());
    }

    @Test
    void filtersHiddenChannelsCategoriesAndEpisodesAndPersistsAcrossRestart() {
        AudioService service = newService();

        // An mot kenh va kiem tra publicHub vs adminBundle
        AudioChannel patched = service.patchChannel("fonos-thu-vien-sach-noi",
                new AudioChannelPatchInput(true, 1, null, null, null, null, null, null, null));
        assertTrue(patched.hidden());

        AudioHubResponse hubAfterHideChannel = service.publicHub();
        assertFalse(hubAfterHideChannel.channels().stream()
                .anyMatch(c -> "fonos-thu-vien-sach-noi".equals(c.id())));
        assertThrows(ResourceNotFoundException.class,
                () -> service.publicChannelDetail("fonos-thu-vien-sach-noi"));

        // Admin van nhin thay kenh bi an
        AudioAdminBundle adminBundle = service.adminBundle();
        assertEquals(30, adminBundle.channels().size());

        // An mot danh muc -> cac kenh thuoc danh muc do cung bi an khoi publicHub
        service.upsertCategory(new AudioCategory(
                "truyen-kiem-hiep", "Truyện Kiếm hiệp & Tiên hiệp", "truyen-kiem-hiep", "Mô tả", 8, true));
        AudioHubResponse hubAfterHideCat = service.publicHub();
        assertFalse(hubAfterHideCat.categories().stream().anyMatch(c -> "truyen-kiem-hiep".equals(c.id())));
        assertFalse(hubAfterHideCat.channels().stream().anyMatch(c -> "truyen-kiem-hiep".equals(c.categoryId())));

        // Cap nhat config + them kenh archive moi + an 1 tap -> kiem tra doc lai tu dia
        service.updateConfig(new AudioConfig(false, "Tiêu đề mới", "Phụ đề mới"));
        AudioCategory customCat = service.upsertCategory(
                new AudioCategory("tam-linh", "Tâm linh & Thiền", "tam-linh", "Sách thiền", 5, false));
        AudioChannel archiveChannel = service.upsertChannel(new AudioChannel(
                "thien-archive", customCat.id(), "Thiền Buông Thư", "Thích Nhất Hạnh",
                "Bài giảng thiền", "archive", "thien_test_2026", "", false, 20, 0L, ""));
        List<String> hiddenEps = service.toggleEpisodeHidden("ep-blocked-99", true);
        assertTrue(hiddenEps.contains("ep-blocked-99"));

        // Khoi tao instance moi doc tu cung thu muc -> xac nhan du lieu ben vung
        AudioService reloaded = newService();
        AudioAdminBundle reloadedBundle = reloaded.adminBundle();
        assertFalse(reloadedBundle.config().enabled());
        assertEquals("Tiêu đề mới", reloadedBundle.config().heroTitle());
        assertTrue(reloadedBundle.categories().stream().anyMatch(c -> "tam-linh".equals(c.id())));
        assertTrue(reloadedBundle.channels().stream().anyMatch(c -> archiveChannel.id().equals(c.id())));
        assertTrue(reloadedBundle.hiddenEpisodeIds().contains("ep-blocked-99"));
    }

    @Test
    void rejectsSsrfUrlsInChannelSaveAndStreamProxy() {
        AudioService service = newService();
        PublicAudioController controller = new PublicAudioController(service);

        AudioChannel ssrfChannel = new AudioChannel(
                "evil-rss", "truyen-kiem-hiep", "Evil", "Attacker", "",
                "rss", "http://127.0.0.1:8080/internal.xml", "", false, 99, 0L, "");
        assertThrows(IllegalArgumentException.class, () -> service.upsertChannel(ssrfChannel));

        AudioChannel imdsChannel = new AudioChannel(
                "evil-imds", "truyen-kiem-hiep", "Evil IMDS", "Attacker", "",
                "rss", "http://169.254.169.254/latest/meta-data/", "", false, 99, 0L, "");
        assertThrows(IllegalArgumentException.class, () -> service.upsertChannel(imdsChannel));

        assertThrows(IllegalArgumentException.class,
                () -> controller.streamAudio("http://127.0.0.1:8080/secret.mp3", null, new MockHttpServletResponse()));
        assertThrows(IllegalArgumentException.class,
                () -> controller.streamAudio("http://169.254.169.254/latest/meta-data/", null, new MockHttpServletResponse()));
    }

    @Test
    void parsesItunesAndArchiveDiscoverPayloads() {
        AudioService service = newService();

        String itunesJson = """
                {
                  "results": [
                    {
                      "collectionName": "Tóm Tắt Sách Hay",
                      "artistName": "BookPod VN",
                      "feedUrl": "https://feeds.example.com/tom-tat-sach.xml",
                      "artworkUrl600": "https://img.example.com/600.jpg",
                      "trackCount": 42,
                      "primaryGenreName": "Education"
                    },
                    {
                      "collectionName": "Missing Feed",
                      "artistName": "NoFeed"
                    }
                  ]
                }
                """;
        List<AudioDiscoverItem> itunesItems = service.parseItunesDiscoverJson(itunesJson);
        assertEquals(1, itunesItems.size());
        assertEquals("rss", itunesItems.get(0).sourceType());
        assertEquals("https://feeds.example.com/tom-tat-sach.xml", itunesItems.get(0).feedUrl());
        assertEquals(42, itunesItems.get(0).episodeCount());

        String archiveSearchJson = """
                {
                  "response": {
                    "docs": [
                      {
                        "identifier": "sachnoi_dacnhantam",
                        "title": "Đắc Nhân Tâm",
                        "creator": ["Dale Carnegie"]
                      }
                    ]
                  }
                }
                """;
        List<AudioDiscoverItem> archiveItems = service.parseArchiveDiscoverJson(archiveSearchJson);
        assertEquals(1, archiveItems.size());
        assertEquals("archive", archiveItems.get(0).sourceType());
        assertEquals("sachnoi_dacnhantam", archiveItems.get(0).feedUrl());
        assertEquals("https://archive.org/services/img/sachnoi_dacnhantam", archiveItems.get(0).coverUrl());
    }

    @Test
    void syncExtractsAndPersistsCoversDeduplicatesAcrossChannelsAndToleratesFailures() {
        String rssWithItunesCover = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
                  <channel>
                    <title>Đắc Nhân Tâm Channel</title>
                    <itunes:image href="https://cdn.example.com/ch1-cover.jpg" />
                    <item>
                      <guid>g-1</guid>
                      <title>Đắc Nhân Tâm - Chương 1</title>
                      <enclosure url="https://cdn.example.com/shared.mp3?utm_source=rss" type="audio/mpeg" />
                      <pubDate>Mon, 07 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                    <item>
                      <guid>g-1-dup</guid>
                      <title>Đắc Nhân Tâm - Chương 1 (Bản trùng)</title>
                      <enclosure url="https://cdn.example.com/shared.mp3" type="audio/mpeg" />
                      <pubDate>Mon, 07 Dec 2026 07:00:00 GMT</pubDate>
                    </item>
                    <item>
                      <guid>g-2</guid>
                      <title>Tư Duy Phản Biện - Chương 2</title>
                      <enclosure url="https://cdn.example.com/ep2.mp3" type="audio/mpeg" />
                      <itunes:image href="https://cdn.example.com/ep2-custom.jpg" />
                      <pubDate>Sun, 06 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                  </channel>
                </rss>
                """;

        String rssWithNestedImageNoItunes = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0">
                  <channel>
                    <title>Kênh Không Có iTunes Tag</title>
                    <image>
                      <url>https://cdn.example.com/nested-channel-cover.png</url>
                    </image>
                    <item>
                      <guid>c2-1</guid>
                      <title>Đắc Nhân Tâm - Chương 1</title>
                      <enclosure url="https://cdn.example.com/shared.mp3" type="audio/mpeg" />
                      <pubDate>Sat, 05 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                    <item>
                      <guid>c2-2</guid>
                      <title>Nghệ Thuật Lãnh Đạo</title>
                      <enclosure url="https://cdn.example.com/ch2-unique.mp3" type="audio/mpeg" />
                      <pubDate>Fri, 04 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                  </channel>
                </rss>
                """;

        String rssNoCoverAtAll = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0">
                  <channel>
                    <title>Kênh Cần iTunes Fallback</title>
                    <item>
                      <guid>c3-1</guid>
                      <title>Tập Từ Kênh Fallback Cover</title>
                      <enclosure url="https://cdn.example.com/ch3-ep1.mp3" type="audio/mpeg" />
                      <pubDate>Thu, 03 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                  </channel>
                </rss>
                """;

        String itunesFallbackJson = """
                {
                  "results": [
                    {
                      "collectionName": "Kênh Cần iTunes Fallback",
                      "artistName": "Author",
                      "feedUrl": "https://anchor.fm/s/116ebff0c/podcast/rss",
                      "artworkUrl600": "https://img.example.com/itunes-600.jpg",
                      "trackCount": 1
                    }
                  ]
                }
                """;

        String archiveJson = """
                {
                  "metadata": { "publicdate": "2026-12-01T00:00:00Z" },
                  "files": [
                    { "name": "Dem_Khuya_01.mp3", "source": "original", "track": "1", "length": "600" },
                    { "name": "Dem_Khuya_02.mp3", "source": "original", "track": "2", "length": "720" }
                  ]
                }
                """;

        Map<String, String> stubs = new ConcurrentHashMap<>();
        stubs.put("https://feeds.transistor.fm/thu-vien-sach-noi-fonos", rssWithItunesCover);
        stubs.put("https://feeds.transistor.fm/phat-tri-n-b-n-than", rssWithNestedImageNoItunes);
        stubs.put("https://anchor.fm/s/116ebff0c/podcast/rss", rssNoCoverAtAll);
        stubs.put("https://anchor.fm/s/e670d988/podcast/rss", "__ERROR__");
        stubs.put("https://archive.org/metadata/truyendemkhuyavov2020", archiveJson);
        stubs.put("https://itunes.apple.com/search", itunesFallbackJson);

        AudioService service = newStubbedService(stubs);
        // Xoa cover mac dinh cua kenh 1, 2, 6 va kenh archive de kiem tra sync tu cao & luu anh bia
        service.patchChannel("fonos-thu-vien-sach-noi",
                new AudioChannelPatchInput(null, null, null, null, null, null, "", null, null));
        service.patchChannel("fonos-phat-trien-ban-than",
                new AudioChannelPatchInput(null, null, null, null, null, null, "", null, null));
        service.patchChannel("sach-hay-nen-doc",
                new AudioChannelPatchInput(null, null, null, null, null, null, "", null, null));
        service.patchChannel("truyendemkhuyavov2020",
                new AudioChannelPatchInput(null, null, null, null, null, null, "", null, null));

        // An bot cac kenh mac dinh con lai de kiem thu nhanh chi 5 kenh nay (4 song + 1 loi)
        for (AudioChannel ch : service.adminBundle().channels()) {
            if (!List.of("fonos-thu-vien-sach-noi", "fonos-phat-trien-ban-than",
                    "sach-hay-nen-doc", "review-sach-hay", "truyendemkhuyavov2020").contains(ch.id())) {
                service.patchChannel(ch.id(),
                        new AudioChannelPatchInput(true, null, null, null, null, null, null, null, null));
            }
        }

        AudioSyncSummary summary = service.syncAllChannels(false);
        assertEquals(5, summary.totalChannels());
        assertEquals(4, summary.syncedChannels());
        assertEquals(1, summary.failedChannels());
        assertEquals(6L, summary.totalUniqueEpisodes());
        assertFalse(summary.lastSyncedAt().isBlank());
        assertEquals(4, summary.updatedCovers());

        // Kiem tra coverUrl duoc luu vao AudioChannel va AudioEpisode sau sync
        AudioHubResponse hub = service.publicHub();
        assertEquals(6L, hub.totalUniqueEpisodes());
        assertEquals(summary.lastSyncedAt(), hub.lastSyncedAt());

        AudioChannel ch1 = hub.channels().stream()
                .filter(c -> "fonos-thu-vien-sach-noi".equals(c.id())).findFirst().orElseThrow();
        assertEquals("https://cdn.example.com/ch1-cover.jpg", ch1.coverUrl());

        AudioChannel ch2 = hub.channels().stream()
                .filter(c -> "fonos-phat-trien-ban-than".equals(c.id())).findFirst().orElseThrow();
        assertEquals("https://cdn.example.com/nested-channel-cover.png", ch2.coverUrl());

        AudioChannel chFallback = hub.channels().stream()
                .filter(c -> "sach-hay-nen-doc".equals(c.id())).findFirst().orElseThrow();
        assertEquals("https://img.example.com/itunes-600.jpg", chFallback.coverUrl());

        AudioChannel chArch = hub.channels().stream()
                .filter(c -> "truyendemkhuyavov2020".equals(c.id())).findFirst().orElseThrow();
        assertEquals("https://archive.org/services/img/truyendemkhuyavov2020", chArch.coverUrl());

        // Reload tu dia de dam bao anh bia & lastSyncedAt da duoc AtomicFiles ghi ben vung
        AudioService reloaded = newService();
        assertEquals(summary.lastSyncedAt(), reloaded.adminBundle().lastSyncedAt());
        assertTrue(reloaded.adminBundle().channels().stream()
                .filter(c -> "sach-hay-nen-doc".equals(c.id()))
                .findFirst().orElseThrow()
                .coverUrl().equals("https://img.example.com/itunes-600.jpg"));
    }

    @Test
    void paginatesSearchesAndFiltersDeduplicatedEpisodesAndFiltersSpamOnDiscover() {
        StringBuilder rss1 = new StringBuilder("""
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
                  <channel>
                    <title>Kênh Kinh Doanh Alpha</title>
                    <itunes:image href="https://cdn.example.com/alpha.jpg" />
                """);
        for (int i = 1; i <= 25; i++) {
            rss1.append("""
                    <item>
                      <guid>alpha-%d</guid>
                      <title>Bài học Kinh Doanh số %d</title>
                      <enclosure url="https://cdn.example.com/alpha-%d.mp3" type="audio/mpeg" />
                      <pubDate>Mon, %02d Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                    """.formatted(i, i, i, Math.min(28, i)));
        }
        rss1.append("</channel></rss>");

        StringBuilder rss2 = new StringBuilder("""
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
                  <channel>
                    <title>Kênh Truyện Beta</title>
                    <itunes:image href="https://cdn.example.com/beta.jpg" />
                    <item>
                      <guid>beta-dup</guid>
                      <title>Bài học Kinh Doanh số 1</title>
                      <enclosure url="https://cdn.example.com/alpha-1.mp3?fbclid=xyz" type="audio/mpeg" />
                      <pubDate>Mon, 01 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                """);
        for (int i = 1; i <= 15; i++) {
            rss2.append("""
                    <item>
                      <guid>beta-%d</guid>
                      <title>Đắc Nhân Tâm Chương %d</title>
                      <enclosure url="https://cdn.example.com/beta-%d.mp3" type="audio/mpeg" />
                      <pubDate>Tue, %02d Nov 2026 08:00:00 GMT</pubDate>
                    </item>
                    """.formatted(i, i, i, Math.min(28, i)));
        }
        rss2.append("</channel></rss>");

        String itunesWithSpam = """
                {
                  "results": [
                    {
                      "collectionName": "HB88: Cá Cược Trực Tuyến Làm Giàu",
                      "artistName": "Spam",
                      "feedUrl": "https://spam.example.com/rss",
                      "artworkUrl600": "https://spam.example.com/1.jpg",
                      "trackCount": 10
                    },
                    {
                      "collectionName": "Sách Nói Khám Phá Mới",
                      "artistName": "Reader VN",
                      "feedUrl": "https://feeds.example.com/kham-pha-moi.xml",
                      "artworkUrl600": "https://img.example.com/kham-pha.jpg",
                      "trackCount": 12
                    }
                  ]
                }
                """;
        String discoveredFeed = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0">
                  <channel>
                    <title>Sách Nói Khám Phá Mới</title>
                    <item>
                      <guid>kp-1</guid>
                      <title>Khám Phá Tập 1</title>
                      <enclosure url="https://cdn.example.com/kp-1.mp3" type="audio/mpeg" />
                      <pubDate>Wed, 02 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                  </channel>
                </rss>
                """;
        String emptyArchiveSearch = """
                { "response": { "docs": [] } }
                """;

        Map<String, String> stubs = new ConcurrentHashMap<>();
        stubs.put("https://anchor.fm/s/67f14638/podcast/rss", rss1.toString());
        stubs.put("https://anchor.fm/s/ccc8a36c/podcast/rss", rss2.toString());
        stubs.put("https://feeds.example.com/kham-pha-moi.xml", discoveredFeed);
        stubs.put("https://itunes.apple.com/search", itunesWithSpam);
        stubs.put("https://archive.org/advancedsearch.php", emptyArchiveSearch);

        AudioService service = newStubbedService(stubs);
        for (AudioChannel ch : service.adminBundle().channels()) {
            if (!List.of("sach-noi-kinh-doanh", "truyen-audio-suu-tam").contains(ch.id())) {
                service.patchChannel(ch.id(),
                        new AudioChannelPatchInput(true, null, null, null, null, null, null, null, null));
            }
        }

        // Sync kem auto-discover -> phai loc bo HB88 spam va chi them kenh hop le
        AudioSyncSummary summary = service.syncAllChannels(true);
        assertEquals(41L, summary.totalUniqueEpisodes());
        assertFalse(service.adminBundle().channels().stream()
                .anyMatch(c -> c.title().contains("HB88")));
        assertTrue(service.adminBundle().channels().stream()
                .anyMatch(c -> "https://feeds.example.com/kham-pha-moi.xml".equals(c.feedUrl())));

        PublicAudioController controller = new PublicAudioController(service);
        ResponseEntity<ApiResponse<AudioEpisodesPageResponse>> page1Resp =
                controller.episodes(null, null, null, 1, 15);
        AudioEpisodesPageResponse page1 = page1Resp.getBody().data();
        assertEquals(15, page1.items().size());
        assertEquals(1, page1.page());
        assertEquals(15, page1.limit());
        assertEquals(41L, page1.total());
        assertEquals(3, page1.totalPages());
        assertEquals(41L, page1.totalUniqueEpisodes());
        assertFalse(page1.items().get(0).channelTitle().isBlank());

        ResponseEntity<ApiResponse<AudioEpisodesPageResponse>> page3Resp =
                controller.episodes(null, null, null, 3, 15);
        assertEquals(11, page3Resp.getBody().data().items().size());

        // Tim kiem khong dau "dac nhan tam" trong danh muc truyen-ngon-tinh
        AudioEpisodesPageResponse searched = controller.episodes("dac nhan tam", "truyen-ngon-tinh", null, 1, 36)
                .getBody().data();
        assertEquals(15L, searched.total());
        assertTrue(searched.items().stream().allMatch(ep -> "truyen-audio-suu-tam".equals(ep.channelId())));

        // An mot tap -> bi loai bo ngay lap tuc khoi /episodes
        String hideTargetId = searched.items().get(0).id();
        service.toggleEpisodeHidden(hideTargetId, true);
        AudioEpisodesPageResponse afterHide = controller.episodes("dac nhan tam", "truyen-ngon-tinh", null, 1, 36)
                .getBody().data();
        assertEquals(14L, afterHide.total());
    }

    @Test
    void migratesLegacyAudioStateWithoutDroppingAdminChannels() throws Exception {
        String legacyJson = """
                {
                  "config": { "enabled": true, "heroTitle": "Custom Hero", "heroSubtitle": "Sub" },
                  "categories": [
                    { "id": "sach-noi-lam-giau", "name": "Sách nói Làm giàu", "slug": "sach-noi-lam-giau", "order": 1, "hidden": false },
                    { "id": "truyen-audio", "name": "Truyện Audio", "slug": "truyen-audio", "order": 2, "hidden": false }
                  ],
                  "channels": [
                    {
                      "id": "co-chan-nhan-audio",
                      "categoryId": "truyen-audio",
                      "title": "Cổ Chân Nhân Audio",
                      "author": "Cổ Chân Nhân",
                      "sourceType": "rss",
                      "feedUrl": "https://anchor.fm/s/10a478c30/podcast/rss",
                      "hidden": false,
                      "order": 1
                    },
                    {
                      "id": "mao-son-troc-quy-nhan-audio",
                      "categoryId": "truyen-audio",
                      "title": "Mao Sơn Tróc Quỷ Nhân Audio",
                      "author": "Mao Sơn",
                      "sourceType": "rss",
                      "feedUrl": "https://anchor.fm/s/7785fa08/podcast/rss",
                      "hidden": false,
                      "order": 2
                    },
                    {
                      "id": "admin-custom-vn",
                      "categoryId": "truyen-audio",
                      "title": "Hồ Biểu Chánh Tuyển Chọn",
                      "author": "Hồ Biểu Chánh",
                      "sourceType": "rss",
                      "feedUrl": "https://cdn.example.com/ho-bieu-chanh.xml",
                      "hidden": false,
                      "order": 3
                    }
                  ],
                  "hiddenEpisodeIds": []
                }
                """;
        Files.writeString(tempDir.resolve("audio-state.json"), legacyJson, StandardCharsets.UTF_8);

        AudioService migrated = newService();
        AudioAdminBundle bundle = migrated.adminBundle();
        assertEquals("Custom Hero", bundle.config().heroTitle());
        assertEquals(9, bundle.categories().size());
        assertFalse(bundle.categories().stream().anyMatch(c -> "truyen-audio".equals(c.id())));

        Map<String, String> catByChannel = new ConcurrentHashMap<>();
        for (AudioChannel ch : bundle.channels()) {
            catByChannel.put(ch.id(), ch.categoryId());
        }
        assertEquals("truyen-kiem-hiep", catByChannel.get("co-chan-nhan-audio"));
        assertEquals("truyen-kinh-di-trinh-tham", catByChannel.get("mao-son-troc-quy-nhan-audio"));
        assertEquals("van-hoc-viet-nam", catByChannel.get("admin-custom-vn"));
    }

    @Test
    void removesEnglish18ChannelAndAutoHidesEmptyAudio18OnMigration(@TempDir Path migDir) throws Exception {
        AdminProperties migProps = new AdminProperties(
                "test-admin-token",
                migDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(3),
                Duration.ofSeconds(5)
        );
        String legacyWithEnglish18 = """
                {
                  "config": { "enabled": true, "heroTitle": "Audio", "heroSubtitle": "Sub" },
                  "categories": [
                    { "id": "audio-18", "name": "Audio 18+", "slug": "audio-18", "order": 1, "hidden": false },
                    { "id": "van-hoc-viet-nam", "name": "Văn học VN", "slug": "van-hoc-viet-nam", "order": 2, "hidden": false },
                    { "id": "van-hoc-the-gioi", "name": "Văn học TG", "slug": "van-hoc-the-gioi", "order": 3, "hidden": false },
                    { "id": "sach-noi-lam-giau", "name": "Làm giàu", "slug": "sach-noi-lam-giau", "order": 4, "hidden": false },
                    { "id": "phat-trien-ban-than", "name": "Phát triển", "slug": "phat-trien-ban-than", "order": 5, "hidden": false },
                    { "id": "truyen-ngon-tinh", "name": "Ngôn tình", "slug": "truyen-ngon-tinh", "order": 6, "hidden": false },
                    { "id": "truyen-kinh-di-trinh-tham", "name": "Trinh thám", "slug": "truyen-kinh-di-trinh-tham", "order": 7, "hidden": false },
                    { "id": "truyen-kiem-hiep", "name": "Kiếm hiệp", "slug": "truyen-kiem-hiep", "order": 8, "hidden": false },
                    { "id": "nghe-truyen-dem-khuya", "name": "Đêm khuya", "slug": "nghe-truyen-dem-khuya", "order": 9, "hidden": false }
                  ],
                  "channels": [
                    {
                      "id": "18-audio-erotica",
                      "categoryId": "audio-18",
                      "title": "English Erotica 18+",
                      "author": "English",
                      "sourceType": "rss",
                      "feedUrl": "https://cdn.example.com/erotica.xml",
                      "hidden": false,
                      "order": 1
                    }
                  ],
                  "hiddenEpisodeIds": []
                }
                """;
        Files.writeString(migDir.resolve("audio-state.json"), legacyWithEnglish18, StandardCharsets.UTF_8);

        AudioService migrated = new AudioService(migProps, new ObjectMapper());
        AudioAdminBundle bundle = migrated.adminBundle();
        assertFalse(bundle.channels().stream().anyMatch(c -> "18-audio-erotica".equals(c.id())));
        AudioCategory audio18 = bundle.categories().stream()
                .filter(c -> "audio-18".equals(c.id()))
                .findFirst().orElseThrow();
        assertTrue(audio18.hidden());
        assertFalse(migrated.publicHub().categories().stream().anyMatch(c -> "audio-18".equals(c.id())));

        // Khi Admin them kenh tieng Viet vao audio-18 va bat hien lai thi duoc giu nguyen
        migrated.upsertChannel(new AudioChannel(
                "truyen-18-vn", "audio-18", "Truyện Đêm Muộn 18+", "VN Voice",
                "Truyện Việt", "archive", "truyen_vn_18_test", "", false, 2, 0L, ""));
        migrated.upsertCategory(new AudioCategory(
                "audio-18", "Audio 18+", "audio-18", "Mô tả", 1, false));
        AudioService reloadedWithVn = new AudioService(migProps, new ObjectMapper());
        assertTrue(reloadedWithVn.publicHub().categories().stream().anyMatch(c -> "audio-18".equals(c.id())));
    }

    @Test
    void strictlyClassifiesAudio18AndSeparatesTopics() {
        // Ngon tinh / Dam my / Kinh di / VOV du co itunes:explicit=true cung KHONG duoc vao audio-18
        assertEquals("truyen-ngon-tinh", AudioCategoryClassifier.classifyCategory(
                "Truyện Ngôn Tình Sủng Ngọt Đêm Khuya", "Tác giả A", "Tình cảm", "Fiction", true, "audio-18"));
        assertEquals("truyen-ngon-tinh", AudioCategoryClassifier.classifyCategory(
                "Truyện Đam Mỹ Full", "Tác giả B", "", "Podcast", true, "audio-18"));
        assertEquals("truyen-kinh-di-trinh-tham", AudioCategoryClassifier.classifyCategory(
                "Truyện Ma Kinh Dị Nguyễn Ngọc Ngạn", "Nguyễn Ngọc Ngạn", "", "Fiction", true, "audio-18"));
        assertEquals("nghe-truyen-dem-khuya", AudioCategoryClassifier.classifyCategory(
                "VOV Live Đọc Truyện Đêm Khuya", "VOV", "", "Arts", true, "audio-18"));

        // Chi noi dung 18+ / erotica / adult story that moi vao audio-18
        assertEquals("audio-18", AudioCategoryClassifier.classifyCategory(
                "Truyện Audio 18+ Đêm Muộn", "Adult Voice", "", "Podcast", false, "phat-trien-ban-than"));
        assertEquals("audio-18", AudioCategoryClassifier.classifyCategory(
                "Midnight Erotica Adult Story", "Reader", "", "Fiction", true, "phat-trien-ban-than"));
        assertEquals("audio-18", AudioCategoryClassifier.classifyCategory(
                "Truyện Người Lớn Chọn Lọc", "Audio", "", "Podcast", false, "phat-trien-ban-than"));

        // Van hoc Viet Nam & The gioi
        assertEquals("van-hoc-viet-nam", AudioCategoryClassifier.classifyCategory(
                "Chí Phèo - Tuyển Tập Nam Cao", "Nam Cao", "Văn học Việt Nam", "Books", false, "phat-trien-ban-than"));
        assertEquals("van-hoc-the-gioi", AudioCategoryClassifier.classifyCategory(
                "The Count of Monte Cristo (LibriVox)", "Alexandre Dumas", "", "Books", false, "phat-trien-ban-than"));

        // RSS parser phai doc duoc itunes:explicit
        AudioService service = newService();
        String explicitRss = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
                  <channel>
                    <title>Kênh 18+ Test</title>
                    <itunes:explicit>yes</itunes:explicit>
                    <item>
                      <guid>exp-1</guid>
                      <title>Tập 1</title>
                      <enclosure url="https://cdn.example.com/exp1.mp3" type="audio/mpeg" />
                    </item>
                    <item>
                      <guid>clean-2</guid>
                      <title>Tập 2</title>
                      <itunes:explicit>false</itunes:explicit>
                      <enclosure url="https://cdn.example.com/clean2.mp3" type="audio/mpeg" />
                    </item>
                  </channel>
                </rss>
                """;
        List<AudioEpisode> eps = service.parseRssXml("explicit-ch", explicitRss);
        assertEquals(2, eps.size());
        assertTrue(eps.get(0).explicit());
        assertFalse(eps.get(1).explicit());
    }

    @Test
    void persistsGzipCatalogSnapshotAndBootsFastWithoutNetwork() {
        String rss = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
                  <channel>
                    <title>Kênh Snapshot</title>
                    <itunes:image href="https://cdn.example.com/snap.jpg" />
                    <item>
                      <guid>snap-1</guid>
                      <title>Tập Snapshot 1</title>
                      <enclosure url="https://cdn.example.com/snap-1.mp3" type="audio/mpeg" />
                      <pubDate>Mon, 07 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                    <item>
                      <guid>snap-2</guid>
                      <title>Tập Snapshot 2</title>
                      <enclosure url="https://cdn.example.com/snap-2.mp3" type="audio/mpeg" />
                      <pubDate>Sun, 06 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                  </channel>
                </rss>
                """;

        Map<String, String> stubs = Map.of("https://feeds.transistor.fm/thu-vien-sach-noi-fonos", rss);
        AudioService writer = newStubbedService(stubs);
        for (AudioChannel ch : writer.adminBundle().channels()) {
            if (!"fonos-thu-vien-sach-noi".equals(ch.id())) {
                writer.patchChannel(ch.id(),
                        new AudioChannelPatchInput(true, null, null, null, null, null, null, null, null, null));
            }
        }
        AudioSyncSummary summary = writer.syncAllChannels(false);
        assertEquals(2L, summary.totalUniqueEpisodes());
        assertTrue(Files.exists(tempDir.resolve("audio-catalog.json.gz")));

        // Khoi tao service moi khong co mang -> phai nap ngay 2 tap tu audio-catalog.json.gz
        AudioService offlineBooted = new AudioService(testProperties(), new ObjectMapper()) {
            @Override
            String fetchTextSafe(String rawUrl, String sourceLabel) {
                throw new AssertionError("Khong duoc goi mang khi da co audio-catalog.json.gz");
            }
        };
        AudioHubResponse hub = offlineBooted.publicHub();
        assertEquals(2L, hub.totalUniqueEpisodes());
        assertEquals(2, hub.popularEpisodes().size());

        AudioEpisodesPageResponse page = offlineBooted.publicEpisodes(null, null, null, "latest", 1, 10);
        assertEquals(2L, page.total());
        assertEquals("https://cdn.example.com/snap.jpg", page.items().get(0).coverUrl());
    }

    @Test
    void tracksPlayCountPersistsViewsAndSortsPopularAndHubPopularEpisodes() {
        String rss = """
                <?xml version="1.0" encoding="UTF-8"?>
                <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
                  <channel>
                    <title>Kênh Play Test</title>
                    <itunes:image href="https://cdn.example.com/play.jpg" />
                    <item>
                      <guid>older-hit</guid>
                      <title>Tập Cũ Nhưng Nghe Nhiều</title>
                      <enclosure url="https://cdn.example.com/older-hit.mp3" type="audio/mpeg" />
                      <pubDate>Fri, 01 Jan 2026 08:00:00 GMT</pubDate>
                    </item>
                    <item>
                      <guid>newer-quiet</guid>
                      <title>Tập Mới Ít Nghe</title>
                      <enclosure url="https://cdn.example.com/newer-quiet.mp3" type="audio/mpeg" />
                      <pubDate>Mon, 07 Dec 2026 08:00:00 GMT</pubDate>
                    </item>
                  </channel>
                </rss>
                """;

        AudioService service = newStubbedService(Map.of("https://feeds.transistor.fm/thu-vien-sach-noi-fonos", rss));
        for (AudioChannel ch : service.adminBundle().channels()) {
            if (!"fonos-thu-vien-sach-noi".equals(ch.id())) {
                service.patchChannel(ch.id(),
                        new AudioChannelPatchInput(true, null, null, null, null, null, null, null, null, null));
            }
        }
        service.syncAllChannels(false);

        PublicAudioController controller = new PublicAudioController(service);
        AudioEpisodesPageResponse latestPage = controller.episodes(null, null, null, "latest", 1, 10).getBody().data();
        assertEquals("Tập Mới Ít Nghe", latestPage.items().get(0).title());
        String olderId = latestPage.items().get(1).id();

        // Tang luot nghe cho tap cu qua POST /episodes/{id}/play
        controller.recordPlay(olderId);
        AudioPlayResponse secondPlay = controller.recordPlay(olderId).getBody().data();
        assertEquals(olderId, secondPlay.id());
        assertEquals(2L, secondPlay.playCount());
        assertTrue(Files.exists(tempDir.resolve("audio-views.json")));

        // Kiem tra chan ID doc hai & ID khong ton tai
        assertThrows(IllegalArgumentException.class, () -> controller.recordPlay("../etc/passwd"));
        assertThrows(IllegalArgumentException.class, () -> controller.recordPlay("ab"));
        assertThrows(ResourceNotFoundException.class, () -> controller.recordPlay("unknown_ep_9999"));

        // sort=popular phai dua tap co playCount=2 len dau
        AudioEpisodesPageResponse popularPage = controller.episodes(null, null, null, "popular", 1, 10)
                .getBody().data();
        assertEquals(olderId, popularPage.items().get(0).id());
        assertEquals(2L, popularPage.items().get(0).playCount());

        // Hub popularEpisodes phai dat tap nghe nhieu nhat len dau
        AudioHubResponse hub = controller.hub().getBody().data();
        assertEquals(olderId, hub.popularEpisodes().get(0).id());
        assertEquals(2L, hub.popularEpisodes().get(0).playCount());

        // Reload tu dia -> audio-views.json van giu playCount=2
        AudioService reloaded = newService();
        AudioEpisodesPageResponse reloadedPopular = reloaded.publicEpisodes(null, null, null, "popular", 1, 10);
        assertEquals(olderId, reloadedPopular.items().get(0).id());
        assertEquals(2L, reloadedPopular.items().get(0).playCount());
    }

    @Test
    void hardensStreamProxyMimeTypesAndRangeHeader() throws Exception {
        AudioService service = newService();
        AtomicBoolean upstreamCalled = new AtomicBoolean(false);
        ConcurrentHashMap<String, String> nextMime = new ConcurrentHashMap<>();
        nextMime.put("type", "text/html; charset=utf-8");
        nextMime.put("status", "200");

        PublicAudioController controller = new PublicAudioController(service) {
            @Override
            protected HttpResponse<InputStream> openStreamResponse(URI targetUri, String safeRange) {
                upstreamCalled.set(true);
                int status = Integer.parseInt(nextMime.get("status"));
                String contentType = nextMime.get("type");
                byte[] bytes = "audio-bytes".getBytes(StandardCharsets.UTF_8);
                return stubStreamResponse(targetUri, status, contentType, bytes);
            }
        };

        // Tu choi Range khong hop le truoc khi goi upstream
        MockHttpServletResponse badRangeResp = new MockHttpServletResponse();
        controller.streamAudio("https://1.1.1.1/track.mp3", "bytes=0-1\r\nInject: evil", badRangeResp);
        assertEquals(416, badRangeResp.getStatus());
        assertFalse(upstreamCalled.get());

        MockHttpServletResponse emptyDashRangeResp = new MockHttpServletResponse();
        controller.streamAudio("https://1.1.1.1/track.mp3", "bytes=-", emptyDashRangeResp);
        assertEquals(416, emptyDashRangeResp.getStatus());
        assertFalse(upstreamCalled.get());

        // Tu choi cac MIME nguy hiem voi HTTP 415
        for (String dangerousMime : List.of(
                "text/html; charset=utf-8",
                "application/xhtml+xml",
                "text/javascript",
                "image/svg+xml",
                "text/xml")) {
            nextMime.put("type", dangerousMime);
            MockHttpServletResponse mimeResp = new MockHttpServletResponse();
            controller.streamAudio("https://1.1.1.1/track.mp3", "bytes=0-10", mimeResp);
            assertEquals(415, mimeResp.getStatus(), "Expected 415 for " + dangerousMime);
            assertEquals("nosniff", mimeResp.getHeader("X-Content-Type-Options"));
        }

        // Cho phep luong audio/mpeg hop le kem Range hop le
        nextMime.put("type", "audio/mpeg");
        nextMime.put("status", "206");
        MockHttpServletResponse okResp = new MockHttpServletResponse();
        controller.streamAudio("https://1.1.1.1/track.mp3", "bytes=0-10", okResp);
        assertEquals(206, okResp.getStatus());
        assertEquals("nosniff", okResp.getHeader("X-Content-Type-Options"));
        assertEquals("audio-bytes", okResp.getContentAsString());
    }

    private static HttpResponse<InputStream> stubStreamResponse(URI uri, int status, String contentType, byte[] body) {
        HttpHeaders jdkHeaders = HttpHeaders.of(
                Map.of("Content-Type", List.of(contentType), "Content-Length", List.of(String.valueOf(body.length))),
                (k, v) -> true
        );
        return new HttpResponse<>() {
            @Override
            public int statusCode() { return status; }

            @Override
            public HttpRequest request() { return HttpRequest.newBuilder(uri).GET().build(); }

            @Override
            public Optional<HttpResponse<InputStream>> previousResponse() { return Optional.empty(); }

            @Override
            public HttpHeaders headers() { return jdkHeaders; }

            @Override
            public InputStream body() { return new ByteArrayInputStream(body); }

            @Override
            public Optional<SSLSession> sslSession() { return Optional.empty(); }

            @Override
            public URI uri() { return uri; }

            @Override
            public HttpClient.Version version() { return HttpClient.Version.HTTP_1_1; }
        };
    }
}
