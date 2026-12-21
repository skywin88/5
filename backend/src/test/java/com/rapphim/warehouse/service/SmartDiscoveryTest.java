package com.rapphim.warehouse.service;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.ImdbRef;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.dto.TmdbRef;
import com.rapphim.warehouse.provider.MovieProvider;
import com.rapphim.warehouse.provider.ProviderRegistry;
import com.rapphim.warehouse.service.AdminStateService.MovieOverride;
import com.rapphim.warehouse.service.AdminStateService.PublicSitePayload;
import com.rapphim.warehouse.service.MovieService.RelatedMoviesResponse;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaAnalysis;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaRules;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.RecommendationInput;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Kiem thu loc hau kiem kho phim, xep hang most_viewed co loc chat che,
 * tinh diem phim lien quan va suy luan gu xem phim cho Khach tu tu khoa/lich su.
 */
class SmartDiscoveryTest {

    @TempDir
    Path tempDir;

    private final ObjectMapper mapper = new ObjectMapper();

    private static MovieSummary movie(String slug,
                                      String name,
                                      String originName,
                                      String provider,
                                      String type,
                                      Integer year,
                                      List<Taxonomy> categories,
                                      List<Taxonomy> countries,
                                      Double tmdbVote) {
        return new MovieSummary(
                "id-" + slug,
                slug,
                name,
                originName,
                "https://phimimg.com/" + slug + ".webp",
                "https://phimimg.com/" + slug + "-t.webp",
                year,
                type,
                "FHD",
                "Vietsub",
                "45 phut",
                "Tap 1",
                categories,
                countries,
                tmdbVote == null ? null : new TmdbRef("101", "movie", null, tmdbVote, 120),
                new ImdbRef("tt0001", null, null),
                provider,
                "2026-12-01T00:00:00Z"
        );
    }

    private static Taxonomy tax(String slug, String name) {
        return new Taxonomy("id-" + slug, name, slug);
    }

    private MovieViewService newViewService(MovieService movieService, AdminStateService adminStateService) {
        AdminProperties props = new AdminProperties(
                null,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        return new MovieViewService(props, mapper, movieService, adminStateService);
    }

    @Test
    void verifyMatchesFilterRejectsOffTopicCategoryAndCountryItems() {
        MovieService service = new MovieService(mock(ProviderRegistry.class));

        MovieSummary validKkphim = movie(
                "chuan-kkphim", "Hanh Dong Han", "Action KR", "kkphim", "series", 2025,
                List.of(tax("hanh-dong", "Hành Động"), tax("hinh-su", "Hình Sự")),
                List.of(tax("han-quoc", "Hàn Quốc")),
                8.0
        );
        MovieSummary wrongCategory = movie(
                "sai-the-loai", "Tinh Cam Han", "Romance KR", "kkphim", "series", 2025,
                List.of(tax("tinh-cam", "Tình Cảm")),
                List.of(tax("han-quoc", "Hàn Quốc")),
                7.5
        );
        MovieSummary wrongCountry = movie(
                "sai-quoc-gia", "Hanh Dong My", "Action US", "kkphim", "series", 2025,
                List.of(tax("hanh-dong", "Hành Động")),
                List.of(tax("au-my", "Âu Mỹ")),
                7.8
        );
        MovieSummary wrongType = movie(
                "sai-loai", "Phim Le Hanh Dong", "Single Action", "kkphim", "single", 2025,
                List.of(tax("hanh-dong", "Hành Động")),
                List.of(tax("han-quoc", "Hàn Quốc")),
                7.2
        );
        MovieSummary missingTaxKkphim = movie(
                "thieu-tax-kkphim", "Thieu Tax", "Missing Tax", "kkphim", "series", 2025,
                List.of(), List.of(), 7.0
        );
        MovieSummary sparseNguonc = movie(
                "nguonc-thieu-tax", "NguonC List", "NguonC", "nguonc", "series", 2025,
                List.of(), List.of(), null
        );
        MovieSummary wrongYearNguonc = movie(
                "nguonc-sai-nam", "NguonC Old", "NguonC Old", "nguonc", "series", 2020,
                List.of(), List.of(), null
        );

        List<MovieSummary> filtered = service.verifyMatchesFilter(
                List.of(validKkphim, wrongCategory, wrongCountry, wrongType, missingTaxKkphim, sparseNguonc, wrongYearNguonc),
                "hanh-dong", "han-quoc", 2025, "phim-bo"
        );

        assertEquals(List.of("chuan-kkphim", "nguonc-thieu-tax"),
                filtered.stream().map(MovieSummary::slug).toList());
    }

    @Test
    void queryMostViewedRanksAndFiltersByCategoryAndType() {
        MovieService movieService = mock(MovieService.class);
        AdminStateService adminStateService = mock(AdminStateService.class);
        Map<String, MovieOverride> overrides = Map.of(
                "kkphim:bi-an-admin", new MovieOverride(
                        "kkphim:bi-an-admin", "kkphim", "bi-an-admin",
                        true, false, "", "", "", "", "2026-12-01T00:00:00Z")
        );
        when(adminStateService.publicSitePayload())
                .thenReturn(new PublicSitePayload(null, null, List.of(), overrides, 1L));

        MovieViewService viewService = newViewService(movieService, adminStateService);

        MovieSummary actionTop = movie(
                "hanh-dong-top", "Hanh Dong Top", "Action Top", "kkphim", "series", 2025,
                List.of(tax("hanh-dong", "Hành Động")), List.of(tax("han-quoc", "Hàn Quốc")), 8.2);
        MovieSummary actionSecond = movie(
                "hanh-dong-nhi", "Hanh Dong Nhi", "Action Second", "kkphim", "series", 2025,
                List.of(tax("hanh-dong", "Hành Động")), List.of(tax("han-quoc", "Hàn Quốc")), 7.4);
        MovieSummary actionSingle = movie(
                "hanh-dong-le", "Hanh Dong Le", "Action Single", "kkphim", "single", 2025,
                List.of(tax("hanh-dong", "Hành Động")), List.of(tax("han-quoc", "Hàn Quốc")), 8.5);
        MovieSummary romanceSeries = movie(
                "tinh-cam-bo", "Tinh Cam Bo", "Romance Series", "kkphim", "series", 2025,
                List.of(tax("tinh-cam", "Tình Cảm")), List.of(tax("han-quoc", "Hàn Quốc")), 8.8);
        MovieSummary hiddenAction = movie(
                "bi-an-admin", "Bi An", "Hidden", "kkphim", "series", 2025,
                List.of(tax("hanh-dong", "Hành Động")), List.of(tax("han-quoc", "Hàn Quốc")), 9.0);

        for (int i = 1; i <= 4; i++) {
            viewService.recordView("hanh-dong-top", "kkphim", actionTop, "10.0.0." + i);
        }
        viewService.recordView("hanh-dong-nhi", "kkphim", actionSecond, "10.0.0.1");
        viewService.recordView("hanh-dong-nhi", "kkphim", actionSecond, "10.0.0.2");
        for (int i = 1; i <= 6; i++) {
            viewService.recordView("hanh-dong-le", "kkphim", actionSingle, "10.0.1." + i);
            viewService.recordView("tinh-cam-bo", "kkphim", romanceSeries, "10.0.2." + i);
            viewService.recordView("bi-an-admin", "kkphim", hiddenAction, "10.0.3." + i);
        }

        PageResponse<MovieSummary> filteredSeries = viewService.queryMostViewed(
                "phim-bo", "hanh-dong", "han-quoc", 2025, "kkphim", 1, 10);
        assertEquals(2L, filteredSeries.meta().totalItems());
        assertEquals(List.of("hanh-dong-top", "hanh-dong-nhi"),
                filteredSeries.items().stream().map(MovieSummary::slug).toList());

        PageResponse<MovieSummary> allAction = viewService.queryMostViewed(
                "all", "hanh-dong", null, null, "kkphim", 1, 10);
        assertEquals(List.of("hanh-dong-le", "hanh-dong-top", "hanh-dong-nhi"),
                allAction.items().stream().map(MovieSummary::slug).toList());
    }

    @Test
    void relatedMoviesRanksKeywordMatchingMovieHigherThanUnrelated() {
        ProviderRegistry registry = mock(ProviderRegistry.class);
        MovieProvider provider = mock(MovieProvider.class);
        when(registry.get("kkphim")).thenReturn(provider);

        MovieDetail target = new MovieDetail(
                "id-target",
                "nguoi-nhen-khong-con-nha",
                "Người Nhện: Không Còn Nhà",
                "Spider-Man: No Way Home",
                "Mo ta",
                "https://phimimg.com/spidey.webp",
                "https://phimimg.com/spidey-t.webp",
                null,
                2021,
                "single",
                "completed",
                "FHD",
                "Vietsub",
                "148 phut",
                "Full",
                "1",
                List.of("Tom Holland"),
                List.of("Jon Watts"),
                List.of(tax("hanh-dong", "Hành Động"), tax("vien-tuong", "Viễn Tưởng")),
                List.of(tax("au-my", "Âu Mỹ")),
                List.of(),
                new TmdbRef("634649", "movie", null, 8.2, 18000),
                new ImdbRef("tt10872600", null, null),
                "kkphim",
                "2026-12-01T00:00:00Z"
        );
        when(provider.findBySlug("nguoi-nhen-khong-con-nha")).thenReturn(Optional.of(target));

        MovieSummary selfCopy = movie(
                "nguoi-nhen-khong-con-nha", "Người Nhện: Không Còn Nhà", "Spider-Man: No Way Home",
                "kkphim", "single", 2021,
                List.of(tax("hanh-dong", "Hành Động")), List.of(tax("au-my", "Âu Mỹ")), 8.2);
        MovieSummary keywordMatch = movie(
                "nguoi-nhen-vu-tru-moi", "Người Nhện: Vũ Trụ Mới", "Spider-Man: Into the Spider-Verse",
                "kkphim", "single", 2019,
                List.of(tax("hanh-dong", "Hành Động")), List.of(tax("au-my", "Âu Mỹ")), 8.4);
        MovieSummary categoryOnly = movie(
                "quai-xe-bao-thu", "Quái Xế Báo Thù", "Baby Driver",
                "kkphim", "single", 2020,
                List.of(tax("hanh-dong", "Hành Động"), tax("vien-tuong", "Viễn Tưởng")),
                List.of(tax("au-my", "Âu Mỹ")), 7.8);
        MovieSummary unrelated = movie(
                "vuon-sao-bang", "Vườn Sao Băng", "Boys Over Flowers",
                "kkphim", "series", 2009,
                List.of(tax("tinh-cam", "Tình Cảm")), List.of(tax("han-quoc", "Hàn Quốc")), 7.1);

        when(provider.search(any(), any(MovieQuery.class)))
                .thenReturn(PageResponse.of(List.of(selfCopy, keywordMatch, unrelated), new PageMeta(1, 24, 3, 1), "kkphim"));
        when(provider.listByCategory(eq("hanh-dong"), any(MovieQuery.class)))
                .thenReturn(PageResponse.of(List.of(categoryOnly), new PageMeta(1, 24, 1, 1), "kkphim"));
        when(provider.listByCategory(eq("vien-tuong"), any(MovieQuery.class)))
                .thenReturn(PageResponse.empty(1, 24, "kkphim"));

        MovieService movieService = new MovieService(registry);
        RelatedMoviesResponse response = movieService.relatedMovies(
                "nguoi-nhen-khong-con-nha", "kkphim", List.of("spider"));

        assertFalse(response.items().isEmpty());
        assertFalse(response.items().stream().anyMatch(m -> "nguoi-nhen-khong-con-nha".equals(m.slug())));
        assertEquals("nguoi-nhen-vu-tru-moi", response.items().get(0).slug());
        assertEquals("quai-xe-bao-thu", response.items().get(1).slug());
        assertEquals("vuon-sao-bang", response.items().get(2).slug());
        assertTrue(response.reason().contains("Khớp từ khoá"));
    }

    @Test
    void personaAnalyzerScoresGuestKeywordAndHistoryInputsAccurately() {
        RecommendationInput romanceCultivation = new RecommendationInput(
                List.of("tu tien", "tong tai ngon tinh"),
                List.of("co-trang"),
                List.of("tinh-cam"),
                List.of("Đấu Phá Thương Khung", "Tổng Tài Bá Đạo")
        );
        ViewerLibrary mergedGuest = PersonaAnalyzer.mergeSignals(ViewerLibrary.empty(), romanceCultivation);
        PersonaAnalysis analysis = PersonaAnalyzer.analyze(
                List.of(), "", mergedGuest, "Windows • Chrome", PersonaRules.defaults(), 14);

        assertEquals("watch_habits", analysis.source());
        assertTrue(analysis.effectiveGenres().contains("co-trang"));
        assertTrue(analysis.effectiveGenres().contains("tinh-cam"));

        // Kiem tra tu khoa moi mo rong va tranh khop nham "ma" trong "drama"
        RecommendationInput horrorAndCrime = new RecommendationInput(
                List.of("phim ma zombie", "trinh tham pha an", "thanh xuan hoc duong"),
                List.of(),
                List.of(),
                List.of()
        );
        PersonaAnalysis horrorAnalysis = PersonaAnalyzer.analyze(
                List.of(), "",
                PersonaAnalyzer.mergeSignals(ViewerLibrary.empty(), horrorAndCrime),
                "iOS • Safari", PersonaRules.defaults(), 15);
        assertEquals("watch_habits", horrorAnalysis.source());
        assertTrue(horrorAnalysis.inferredGenres().containsAll(List.of("kinh-di", "hinh-su", "hoc-duong")));

        RecommendationInput dramaOnly = new RecommendationInput(
                List.of("drama gia dinh"),
                List.of(), List.of(), List.of()
        );
        PersonaAnalysis dramaAnalysis = PersonaAnalyzer.analyze(
                List.of(), "",
                PersonaAnalyzer.mergeSignals(ViewerLibrary.empty(), dramaOnly),
                "Windows • Chrome", PersonaRules.defaults(), 15);
        assertFalse(dramaAnalysis.inferredGenres().contains("kinh-di"));
        assertTrue(dramaAnalysis.inferredGenres().contains("tam-ly"));
    }
}
