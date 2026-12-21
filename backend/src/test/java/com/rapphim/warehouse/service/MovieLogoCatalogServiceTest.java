package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.ImdbRef;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.TmdbRef;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkAsset;
import com.rapphim.warehouse.provider.tmdb.model.TmdbModels.ArtworkGalleryResponse;
import com.rapphim.warehouse.service.MovieLogoCatalogService.MovieLogoEntry;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;

class MovieLogoCatalogServiceTest {

    @TempDir
    Path tempDir;

    private final ObjectMapper mapper = new ObjectMapper();
    private final MovieService movieService = mock(MovieService.class);
    private final TmdbService tmdbService = mock(TmdbService.class);

    private MovieLogoCatalogService newService() {
        AdminProperties props = new AdminProperties(
                null,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        return new MovieLogoCatalogService(props, mapper, movieService, tmdbService);
    }

    private static MovieDetail sampleSoloLeveling() {
        return new MovieDetail(
                "sl-1", "thang-cap-mot-minh", "Thang cap mot minh", "Solo Leveling",
                "", "", "", "", 2024, "hoathinh", "ongoing", "FHD", "Vietsub",
                "24 phut", "Tap 12", "12", List.of(), List.of(), List.of(), List.of(), List.of(),
                new TmdbRef("127532", "tv", 1, 8.7, 1826),
                new ImdbRef("tt21209876", 8.5, 112703),
                "kkphim",
                "2026-12-06T01:30:00Z"
        );
    }

    @Test
    @DisplayName("Chua cau hinh TMDB van tu dong fallback sang IMDb/Metahub thay vi bo cuoc hay truyen TMDB ID so")
    void resolvesMetahubViaImdbWhenTmdbKeyMissing() {
        MovieLogoCatalogService catalog = newService();
        given(tmdbService.isConfigured()).willReturn(false);
        given(movieService.findBySlug("kkphim", "thang-cap-mot-minh")).willReturn(sampleSoloLeveling());
        given(tmdbService.artworkGallery("cinemeta", "tv", "tt21209876"))
                .willReturn(new ArtworkGalleryResponse(
                        "cinemeta", false, "tv", "tt21209876", "tt21209876", "Solo Leveling",
                        List.of(), List.of(),
                        List.of(new ArtworkAsset(
                                "logo",
                                "https://images.metahub.space/logo/medium/tt21209876/img",
                                "https://images.metahub.space/logo/medium/tt21209876/img",
                                null, 800, 310, 2.58, "en", "cinemeta"))
                ));

        MovieLogoEntry entry = catalog.resolvePublicLazy("kkphim", "thang-cap-mot-minh");

        assertThat(entry.status()).isEqualTo("resolved");
        assertThat(entry.sourceType()).isEqualTo("metahub");
        assertThat(entry.logoUrl()).isEqualTo("https://images.metahub.space/logo/medium/tt21209876/img");
        verify(tmdbService, never()).artworkGallery("tmdb", "tv", "127532");
    }

    @Test
    @DisplayName("Ban ghi 'none' bi missing tu ban cu duoc tu dong thu lai thay vi bi khoa negative cache 7 ngay")
    void retriesLegacyNoneMissingEntryAutomatically() throws Exception {
        String nowIso = Instant.now().toString();
        String seed = """
                {
                  "entries": [
                    {
                      "key": "kkphim:thang-cap-mot-minh",
                      "provider": "kkphim",
                      "slug": "thang-cap-mot-minh",
                      "tmdbId": "127532",
                      "mediaType": "tv",
                      "logoUrl": "",
                      "sourceType": "none",
                      "language": "",
                      "status": "missing",
                      "attempts": 1,
                      "lastCrawledAt": "%s",
                      "updatedAt": "%s"
                    }
                  ]
                }
                """.formatted(nowIso, nowIso);
        Files.writeString(tempDir.resolve("movie-logos.json"), seed);

        MovieLogoCatalogService catalog = newService();
        given(tmdbService.isConfigured()).willReturn(false);
        given(movieService.findBySlug("kkphim", "thang-cap-mot-minh")).willReturn(sampleSoloLeveling());
        given(tmdbService.artworkGallery("cinemeta", "tv", "tt21209876"))
                .willReturn(new ArtworkGalleryResponse(
                        "cinemeta", false, "tv", "tt21209876", "tt21209876", "Solo Leveling",
                        List.of(), List.of(),
                        List.of(new ArtworkAsset(
                                "logo",
                                "https://images.metahub.space/logo/medium/tt21209876/img",
                                "https://images.metahub.space/logo/medium/tt21209876/img",
                                null, 800, 310, 2.58, "en", "cinemeta"))
                ));

        MovieLogoEntry refreshed = catalog.resolvePublicLazy("kkphim", "thang-cap-mot-minh");
        assertThat(refreshed.status()).isEqualTo("resolved");
        assertThat(refreshed.attempts()).isEqualTo(2);
    }

    @Test
    @DisplayName("pickBestLogo uu tien tieng Viet (.png) hon tieng Anh va khong ngon ngu")
    void pickBestLogoPrefersVietnamesePng() {
        ArtworkAsset en = new ArtworkAsset("logo", "https://image.tmdb.org/t/p/w500/en.png",
                "https://image.tmdb.org/t/p/original/en.png", "/en.png", 900, 300, 3.0, "en", "tmdb");
        ArtworkAsset vi = new ArtworkAsset("logo", "https://image.tmdb.org/t/p/w500/vi.png",
                "https://image.tmdb.org/t/p/original/vi.png", "/vi.png", 800, 280, 2.85, "vi", "tmdb");

        ArtworkAsset picked = MovieLogoCatalogService.pickBestLogo(List.of(en, vi));
        assertThat(picked).isNotNull();
        assertThat(picked.language()).isEqualTo("vi");
    }
}
