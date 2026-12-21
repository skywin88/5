package com.rapphim.warehouse.service;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryController;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService.StreamedAssetResult;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.provider.tmdb.PublicArtworkClient;
import com.rapphim.warehouse.provider.tmdb.TmdbClient;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import com.rapphim.warehouse.service.MovieLogoCatalogService.MovieLogoEntry;
import com.rapphim.warehouse.service.admin.AdminCommunityService;
import com.rapphim.warehouse.service.admin.AdminMediaService;
import com.rapphim.warehouse.service.admin.CommunityForumService;
import com.rapphim.warehouse.service.admin.CommunityForumService.ChatRateLimitException;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatInput;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraService;
import com.rapphim.warehouse.web.PublicLayoutController;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.core.io.FileSystemResource;
import org.springframework.http.ResponseEntity;
import tools.jackson.databind.ObjectMapper;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class Spec010BackendStreamAndCacheTest {

    @TempDir
    Path tempDir;

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void boundedStreamHelpersStopAtLimitPlusOneWithoutBufferingOversizedPayload() throws Exception {
        int vastLimit = 512 * 1024;
        AtomicLong vastBytesRead = new AtomicLong();
        InputStream hugeVastStream = new CountingConstantStream(100_000_000L, (byte) '<', vastBytesRead);
        assertThat(PublicLayoutController.readStreamBounded(hugeVastStream, vastLimit)).isNull();
        assertThat(vastBytesRead.get()).isEqualTo(vastLimit + 1L);

        byte[] smallXml = "<VAST version=\"3.0\"/>".getBytes(StandardCharsets.UTF_8);
        assertThat(PublicLayoutController.readStreamBounded(
                new ByteArrayInputStream(smallXml), vastLimit)).isEqualTo(smallXml);

        int imgLimit = (int) AdminMediaService.MAX_REMOTE_IMAGE_BYTES;
        AtomicLong imgBytesRead = new AtomicLong();
        InputStream hugeImageStream = new CountingConstantStream(100_000_000L, (byte) 0x42, imgBytesRead);
        assertThat(AdminMediaService.readStreamBounded(hugeImageStream, imgLimit)).isNull();
        assertThat(imgBytesRead.get()).isEqualTo(imgLimit + 1L);

        AdminProperties props = adminProps(tempDir.resolve("media-props"));
        AdminMediaService mediaService = new AdminMediaService(props, mapper, "missing-ffmpeg");
        mediaService.shutdown();
    }

    @Test
    void adultPlaybackStreamsSegmentsWithoutHeapBytesAndCapsLocalFallbackSize() throws Exception {
        Path adultDir = tempDir.resolve("adult-stream");
        Files.createDirectories(adultDir);
        AdultProperties adultProps = new AdultProperties(
                false, "spec010-gate-secret-32-chars-min!!", "", "", "/phimhay",
                AdultProperties.Postgres.defaults(),
                AdultProperties.Redis.defaults(),
                AdultProperties.R2.defaults()
        );
        AdultWarehouseStore store = new AdultWarehouseStore(adultDir.resolve("adult-warehouse.json"), mapper);
        AdultSettingsService settings = new AdultSettingsService(
                adultDir.resolve("adult-settings.json"), mapper, adultProps);
        settings.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null
        ));
        R2S3Client r2 = new R2S3Client(adultProps, null, HttpClient.newHttpClient(), false);
        AdultPlaybackService playback = new AdultPlaybackService(
                store, settings, r2, adultProps, adminProps(adultDir));
        AdultDiscoveryService discovery = new AdultDiscoveryService(store, settings, null, null, null);
        AdultDiscoveryController controller = new AdultDiscoveryController(discovery, playback);

        AdultVideoRecord video = seedPublishedVideo(store, "spec010-stream-video");
        String token = playback.mintStreamToken(video.id(), "user-1", "user", 300);

        Path fallbackSeg = adultDir.resolve("adult-stream-fallback")
                .resolve("adult-public/hentai/spec010-stream-video/seg_000.ts");
        Files.createDirectories(fallbackSeg.getParent());
        byte[] smallSeg = new byte[]{0x47, 0x40, 0x11, 0x10};
        Files.write(fallbackSeg, smallSeg);

        StreamedAssetResult localStream = playback.streamAsset(token, "seg_000.ts");
        assertThat(localStream.bytes()).isNull();
        assertThat(localStream.filePath()).isEqualTo(fallbackSeg);
        assertThat(localStream.contentType()).isEqualTo("video/mp2t");

        ResponseEntity<?> ctrlResp = controller.streamAsset(token, "seg_000.ts");
        assertThat(ctrlResp.getStatusCode().value()).isEqualTo(200);
        assertThat(ctrlResp.getBody()).isInstanceOf(FileSystemResource.class);

        // Tep fallback vuot qua 25MB bi chan ngay ca truoc khi nap vao bo nho
        Path oversizedSeg = adultDir.resolve("adult-stream-fallback")
                .resolve("adult-public/hentai/spec010-stream-video/seg_big.ts");
        try (RandomAccessFile raf = new RandomAccessFile(oversizedSeg.toFile(), "rw")) {
            raf.setLength(25L * 1024 * 1024 + 10L);
        }
        assertThrows(IllegalStateException.class, () -> playback.streamAsset(token, "seg_big.ts"));
        assertThrows(IllegalStateException.class, () -> playback.serveStreamAsset(token, "seg_big.ts"));
    }

    @Test
    void adultPlaybackStreamsR2SegmentsViaStreamingResponseBody() throws Exception {
        byte[] tsPayload = new byte[]{0x47, 0x01, 0x22, 0x33, 0x44};
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/helloworld/adult-public/hentai/r2-stream/seg_000.jpg", ex -> {
            ex.getResponseHeaders().add("Content-Type", "application/octet-stream");
            ex.sendResponseHeaders(200, tsPayload.length);
            ex.getResponseBody().write(tsPayload);
            ex.close();
        });
        server.start();

        try {
            String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
            Path adultDir = tempDir.resolve("adult-r2-stream");
            Files.createDirectories(adultDir);
            AdultProperties adultProps = new AdultProperties(
                    false, "spec010-r2-secret-32-chars-min!!!", "", "", "/phimhay",
                    AdultProperties.Postgres.defaults(),
                    AdultProperties.Redis.defaults(),
                    new AdultProperties.R2(endpoint, "helloworld", "", "ak", "sk",
                            "adult-private", "adult-kyc", "adult-public", "jpg", 2, 1080)
            );
            AdultWarehouseStore store = new AdultWarehouseStore(adultDir.resolve("adult-warehouse.json"), mapper);
            AdultSettingsService settings = new AdultSettingsService(
                    adultDir.resolve("adult-settings.json"), mapper, adultProps);
            settings.updateSettings(new AdultSettingsPatch(
                    true, true, true, true, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null, null
            ));
            R2S3Client r2 = new R2S3Client(adultProps, null, HttpClient.newHttpClient(), false);
            AdultPlaybackService playback = new AdultPlaybackService(
                    store, settings, r2, adultProps, adminProps(adultDir));
            AdultVideoRecord video = seedPublishedVideo(store, "r2-stream");
            String token = playback.mintStreamToken(video.id(), "user-1", "user", 300);

            StreamedAssetResult r2Stream = playback.streamAsset(token, "seg_000.jpg");
            assertThat(r2Stream.bytes()).isNull();
            assertThat(r2Stream.streamBody()).isNotNull();
            assertThat(r2Stream.contentType()).isEqualTo("video/mp2t");

            ByteArrayOutputStream out = new ByteArrayOutputStream();
            r2Stream.streamBody().writeTo(out);
            assertThat(out.toByteArray()).isEqualTo(tsPayload);
        } finally {
            server.stop(0);
        }
    }

    @Test
    void stripedLocksInLogoCatalogAndCaffeineCooldownInCommunityForumWorkCleanly() {
        MovieService movieService = mock(MovieService.class);
        TmdbService tmdbService = mock(TmdbService.class);
        given(tmdbService.isConfigured()).willReturn(false);
        given(movieService.findBySlug("kkphim", "phim-a")).willReturn(null);
        given(movieService.findBySlug("kkphim", "phim-b")).willReturn(null);

        MovieLogoCatalogService logoCatalog = new MovieLogoCatalogService(
                adminProps(tempDir.resolve("logos")), mapper, movieService, tmdbService);
        MovieLogoEntry a = logoCatalog.resolvePublicLazy("kkphim", "phim-a");
        MovieLogoEntry b = logoCatalog.resolvePublicLazy("kkphim", "phim-b");
        assertThat(a.status()).isEqualTo("missing");
        assertThat(b.status()).isEqualTo("missing");

        AdminCommunityService adminCommunity = new AdminCommunityService(
                adminProps(tempDir.resolve("community")), mapper);
        CommunityForumService forum = new CommunityForumService(adminCommunity, null, null);
        try {
            forum.postChatMessage(
                    new CommunityChatInput(null, "Xin chao", null, null),
                    "viewer-1", "v1", "Viewer 1", "#ffffff", false, false);
            assertThrows(ChatRateLimitException.class, () -> forum.postChatMessage(
                    new CommunityChatInput(null, "Spam nhanh", null, null),
                    "viewer-1", "v1", "Viewer 1", "#ffffff", false, false));
        } finally {
            forum.shutdown();
        }
    }

    @Test
    void tmdbAndAnimeHubSkipDisabledLegacyNguoncProvider() {
        StreamingInfraService infra = mock(StreamingInfraService.class);
        given(infra.listServerNodes()).willReturn(List.of(
                new ServerNodeConfig("kkphim", "KKPhim", true, 10, 50, "all", "", "healthy", 10L, null),
                new ServerNodeConfig("nguonc", "NguonC", false, 20, 50, "all", "", "down", 0L, null)
        ));

        MovieService movieService = mock(MovieService.class);
        given(movieService.search(anyString(), anyString(), any(MovieQuery.class)))
                .willReturn(PageResponse.of(List.of(), PageMeta.of(1, 12, 0), "kkphim"));
        given(movieService.listByType(eq("kkphim"), eq(ListType.HOAT_HINH), any(MovieQuery.class)))
                .willReturn(PageResponse.of(List.of(), PageMeta.of(1, 24, 0), "kkphim"));

        TmdbClient tmdbClient = mock(TmdbClient.class);
        PublicArtworkClient artworkClient = mock(PublicArtworkClient.class);
        given(artworkClient.artworkGalleryExpanded("cinemeta", "movie", "tt0001", "Test Movie")).willReturn(
                new ArtworkGalleryResponse("cinemeta", false, "movie", "tt0001", "tt0001", "Test Movie",
                        List.of(), List.of(), List.of()));

        TmdbService tmdbService = new TmdbService(
                tmdbClient, artworkClient, providerOf(() -> movieService), providerOf(() -> infra));
        tmdbService.artworkGalleryExpanded("cinemeta", "movie", "tt0001", "Test Movie");

        verify(movieService).search(eq("kkphim"), eq("Test Movie"), any(MovieQuery.class));
        verify(movieService, never()).search(eq("nguonc"), anyString(), any(MovieQuery.class));

        AnimeService animeService = mock(AnimeService.class);
        ProviderRegistry registry = mock(ProviderRegistry.class);
        given(registry.availableCodes()).willReturn(List.of("kkphim", "nguonc"));

        AnimeHubService animeHub = new AnimeHubService(
                animeService, movieService, null, null, null,
                providerOf(() -> registry), providerOf(() -> infra));
        animeHub.searchPlayableAnime("one piece", 1, 24);

        verify(movieService).search(eq("kkphim"), eq("one piece"), any(MovieQuery.class));
        verify(movieService, never()).search(eq("nguonc"), anyString(), any(MovieQuery.class));
    }

    private static AdultVideoRecord seedPublishedVideo(AdultWarehouseStore store, String slug) {
        String now = Instant.now().toString();
        String prefix = "adult-public/hentai/" + slug + "/";
        return store.write(m -> {
            long id = m.nextVideoId++;
            AdultVideoRecord rec = new AdultVideoRecord(
                    id, slug, "HENTAI", "Test " + slug, "Desc", "hentai", List.of("hentai"),
                    "user-1", "r2_sync", "PUBLISHED",
                    120, 1920, 1080, "16:9", 1024L, null,
                    "", "", prefix,
                    prefix + "poster.jpg", "", "", prefix + "index.m3u8",
                    false, List.of(), 1, "tok-" + id, "", true,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, now, now, now, List.of(), "PUBLIC"
            );
            m.videos.add(rec);
            return rec;
        });
    }

    private AdminProperties adminProps(Path dir) {
        return new AdminProperties(
                null,
                dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
    }

    private static <T> ObjectProvider<T> providerOf(Supplier<T> supplier) {
        return new ObjectProvider<>() {
            @Override public T getObject() { return supplier.get(); }
            @Override public T getObject(Object... args) { return supplier.get(); }
            @Override public T getIfAvailable() { return supplier.get(); }
            @Override public T getIfUnique() { return supplier.get(); }
        };
    }

    private static final class CountingConstantStream extends InputStream {
        private final long totalBytes;
        private final byte value;
        private final AtomicLong readCounter;
        private long pos;

        CountingConstantStream(long totalBytes, byte value, AtomicLong readCounter) {
            this.totalBytes = totalBytes;
            this.value = value;
            this.readCounter = readCounter;
        }

        @Override
        public int read() {
            if (pos >= totalBytes) {
                return -1;
            }
            pos++;
            readCounter.incrementAndGet();
            return value & 0xFF;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (b == null) {
                throw new NullPointerException();
            }
            if (len == 0) {
                return 0;
            }
            if (pos >= totalBytes) {
                return -1;
            }
            int chunk = (int) Math.min(len, totalBytes - pos);
            java.util.Arrays.fill(b, off, off + chunk, value);
            pos += chunk;
            readCounter.addAndGet(chunk);
            return chunk;
        }
    }
}
