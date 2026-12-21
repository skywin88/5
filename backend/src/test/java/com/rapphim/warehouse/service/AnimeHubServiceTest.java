package com.rapphim.warehouse.service;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.dto.AnimeSummary;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.service.AnimeHubService.AnimeHubPayload;
import com.rapphim.warehouse.service.AnimeHubService.SeasonalAnimeCard;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.ObjectProvider;

import java.util.List;
import java.util.function.Supplier;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;

class AnimeHubServiceTest {

    @Test
    void seasonalCardsEnrichFromSearchFallbackAndOrderPlayableFirst() {
        AnimeService animeService = mock(AnimeService.class);
        MovieService movieService = mock(MovieService.class);
        ProviderRegistry registry = mock(ProviderRegistry.class);

        given(registry.availableCodes()).willReturn(List.of("cms", "kkphim", "nguonc"));

        MovieSummary poolAnime = summary("1", "pool-hit", "Pool Hit VN", "Pool Hit Romaji",
                "kkphim", 2026, "FHD", "Vietsub", "2026-01-02T00:00:00Z");
        MovieSummary searchHit = summary("2", "kensaku-hit", "Tim Kiem Hit", "Kensaku Hit",
                "nguonc", 2026, "HD", "Thuyết Minh", "2026-01-03T00:00:00Z");

        given(movieService.listByType(eq("kkphim"), eq(ListType.HOAT_HINH), eq(MovieQuery.of(1, 24))))
                .willReturn(PageResponse.of(List.of(poolAnime), PageMeta.of(1, 24, 1), "kkphim"));
        given(movieService.listByType(eq("kkphim"), eq(ListType.HOAT_HINH), eq(MovieQuery.of(2, 24))))
                .willReturn(PageResponse.of(List.of(), PageMeta.of(2, 24, 1), "kkphim"));

        given(animeService.trending(anyInt(), anyInt()))
                .willReturn(PageResponse.of(List.of(), PageMeta.of(1, 18, 0), "anilist"));
        given(animeService.topRated(anyInt(), anyInt()))
                .willReturn(PageResponse.of(List.of(), PageMeta.of(1, 18, 0), "anilist"));
        given(animeService.weeklySchedule()).willReturn(List.of());
        given(animeService.seasonal("WINTER", 2026, 1, 18)).willReturn(PageResponse.of(List.of(
                new AnimeSummary("10", "Unmatched Upcoming", "Mada Konai", null, "TV", 12, 2026, 75,
                        List.of(), "https://al/10.jpg", null, "https://anilist.co/anime/10", "anilist"),
                new AnimeSummary("20", "Pool Hit", "Pool Hit Romaji", null, "TV", 12, 2026, 85,
                        List.of(), "https://al/20.jpg", null, "https://anilist.co/anime/20", "anilist"),
                new AnimeSummary("30", "Search Fallback Hit", "Kensaku Hit", null, "TV", 24, 2026, 90,
                        List.of(), "https://al/30.jpg", null, "https://anilist.co/anime/30", "anilist")
        ), PageMeta.of(1, 18, 3), "anilist"));

        given(movieService.search(anyString(), anyString(), any(MovieQuery.class)))
                .willReturn(PageResponse.of(List.of(), PageMeta.of(1, 12, 0), "kkphim"));
        given(movieService.search(eq("nguonc"), eq("Kensaku Hit"), any(MovieQuery.class)))
                .willReturn(PageResponse.of(List.of(searchHit), PageMeta.of(1, 12, 1), "nguonc"));

        AnimeHubService hubService = new AnimeHubService(
                animeService, movieService, null, null, null, simpleProvider(() -> registry));

        AnimeHubPayload payload = hubService.buildHub("WINTER", 2026);
        List<SeasonalAnimeCard> seasonal = payload.seasonalItems();

        assertThat(seasonal).hasSize(3);
        assertThat(seasonal.get(0).id()).isEqualTo("al-20");
        assertThat(seasonal.get(0).watchProvider()).isEqualTo("kkphim");
        assertThat(seasonal.get(0).watchSlug()).isEqualTo("pool-hit");
        assertThat(seasonal.get(0).quality()).isEqualTo("FHD");
        assertThat(seasonal.get(0).lang()).isEqualTo("Vietsub");
        assertThat(seasonal.get(0).modifiedAt()).isEqualTo("2026-01-02T00:00:00Z");

        assertThat(seasonal.get(1).id()).isEqualTo("al-30");
        assertThat(seasonal.get(1).watchProvider()).isEqualTo("nguonc");
        assertThat(seasonal.get(1).watchSlug()).isEqualTo("kensaku-hit");
        assertThat(seasonal.get(1).year()).isEqualTo(2026);
        assertThat(seasonal.get(1).quality()).isEqualTo("HD");
        assertThat(seasonal.get(1).lang()).isEqualTo("Thuyết Minh");
        assertThat(seasonal.get(1).modifiedAt()).isEqualTo("2026-01-03T00:00:00Z");

        // Muc chua co nguon phat bi day xuong sau cac muc da khop
        assertThat(seasonal.get(2).id()).isEqualTo("al-10");
        assertThat(seasonal.get(2).watchSlug()).isNull();
        assertThat(seasonal.get(2).year()).isEqualTo(2026);

        // Goi lan 2 dung cache tim kiem seasonal, khong goi lai movieService.search
        hubService.buildHub("WINTER", 2026);
        verify(movieService, times(1)).search(eq("nguonc"), eq("Kensaku Hit"), any(MovieQuery.class));
        verify(movieService, times(1)).search(eq("kkphim"), eq("Mada Konai"), any(MovieQuery.class));
    }

    @Test
    void searchPlayableAnimeStrictlyFiltersLiveActionAndSupportsEmptySuggestion() {
        AnimeService animeService = mock(AnimeService.class);
        MovieService movieService = mock(MovieService.class);
        ProviderRegistry registry = mock(ProviderRegistry.class);
        given(registry.availableCodes()).willReturn(List.of("kkphim", "nguonc"));

        MovieSummary poolAnime = summary("1", "dao-hai-tac", "Đảo Hải Tặc", "One Piece",
                "kkphim", 2026, "FHD", "Vietsub", "2026-01-02T00:00:00Z");
        MovieSummary liveActionSeries = new MovieSummary(
                "2", "one-piece-live-action", "Đảo Hải Tặc (Live Action)", "One Piece",
                "https://img/p.jpg", "https://img/t.jpg", 2023, "series", "FHD", "Vietsub",
                "60p/tap", "Tap 8", List.of(new Taxonomy("1", "Phiêu Lưu", "phieu-luu")),
                List.of(), null, null, "kkphim", "2026-01-01T00:00:00Z");
        MovieSummary regularSingle = new MovieSummary(
                "3", "phim-le-thuong", "Phim Lẻ Thường", "Regular Movie",
                "https://img/p.jpg", "https://img/t.jpg", 2025, "single", "FHD", "Vietsub",
                "120p", "Full", List.of(new Taxonomy("2", "Hành Động", "hanh-dong")),
                List.of(), null, null, "nguonc", "2026-01-01T00:00:00Z");
        MovieSummary animeMovieWithCategory = new MovieSummary(
                "4", "conan-movie-27", "Thám Tử Lừng Danh Conan Movie 27", "Detective Conan",
                "https://img/p.jpg", "https://img/t.jpg", 2024, "single", "FHD", "Vietsub",
                "110p", "Full", List.of(new Taxonomy("3", "Hoạt Hình", "hoat-hinh")),
                List.of(), null, null, "nguonc", "2026-01-04T00:00:00Z");

        given(movieService.listByType(eq("kkphim"), eq(ListType.HOAT_HINH), eq(MovieQuery.of(1, 24))))
                .willReturn(PageResponse.of(List.of(poolAnime), PageMeta.of(1, 24, 1), "kkphim"));
        given(movieService.listByType(eq("kkphim"), eq(ListType.HOAT_HINH), eq(MovieQuery.of(2, 24))))
                .willReturn(PageResponse.of(List.of(), PageMeta.of(2, 24, 1), "kkphim"));
        given(movieService.search(eq("kkphim"), eq("one piece"), any(MovieQuery.class)))
                .willReturn(PageResponse.of(List.of(liveActionSeries, poolAnime), PageMeta.of(1, 24, 2), "kkphim"));
        given(movieService.search(eq("nguonc"), eq("one piece"), any(MovieQuery.class)))
                .willReturn(PageResponse.of(List.of(regularSingle, animeMovieWithCategory), PageMeta.of(1, 24, 2), "nguonc"));

        AnimeHubService hubService = new AnimeHubService(
                animeService, movieService, null, null, null, simpleProvider(() -> registry));

        PageResponse<MovieSummary> res = hubService.searchPlayableAnime("one piece", 1, 24);
        assertThat(res.items())
                .extracting(MovieSummary::slug)
                .containsExactly("dao-hai-tac", "conan-movie-27")
                .doesNotContain("one-piece-live-action", "phim-le-thuong");

        // Tu khoa rong (< 2 ky tu) tra ve de xuat tu pool/trending
        PageResponse<MovieSummary> emptyQueryRes = hubService.searchPlayableAnime("", 1, 24);
        assertThat(emptyQueryRes.items())
                .extracting(MovieSummary::slug)
                .containsExactly("dao-hai-tac");
    }

    private static MovieSummary summary(String id, String slug, String name, String originName,
                                        String provider, Integer year, String quality, String lang,
                                        String modifiedAt) {
        return new MovieSummary(
                id, slug, name, originName, "https://img/p.jpg", "https://img/t.jpg",
                year, "hoathinh", quality, lang, "24p/tap", "Tap 1",
                List.of(), List.of(), null, null, provider, modifiedAt
        );
    }

    private static <T> ObjectProvider<T> simpleProvider(Supplier<T> supplier) {
        return new ObjectProvider<>() {
            @Override public T getObject() { return supplier.get(); }
            @Override public T getObject(Object... args) { return supplier.get(); }
            @Override public T getIfAvailable() { return supplier.get(); }
            @Override public T getIfUnique() { return supplier.get(); }
        };
    }
}
