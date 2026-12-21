package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.dto.ImdbRef;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.ProviderType;
import com.rapphim.warehouse.dto.TmdbRef;
import com.rapphim.warehouse.dto.TrendingMovieItem;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.MovieBatchService;
import com.rapphim.warehouse.service.MovieService;
import com.rapphim.warehouse.service.MovieViewService;
import com.rapphim.warehouse.service.ShortDramaService;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroStudioConfig;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.BDDMockito.given;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem tra tang web: dinh dang envelope, doc enum tu slug va cac tinh huong loi.
 * Tang service duoc thay bang mock nen test khong goi ra nguon ben ngoai.
 */
@WebMvcTest(MovieController.class)
@AutoConfigureMockMvc
class MovieControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private MovieService movieService;

    // Controller can bean nay de phuc vu endpoint /batch, du cac test duoi khong dung toi.
    @MockitoBean
    private MovieBatchService batchService;

    @MockitoBean
    private MovieViewService viewService;

    @MockitoBean
    private ShortDramaService shortDramaService;

    private static MovieSummary sampleMovie() {
        return new MovieSummary(
                "id-1", "doi-chung", "Đối Chứng", "Cause Of Death",
                "https://phimimg.com/poster.webp", "https://phimimg.com/thumb.webp",
                2026, "series", "FHD", "Lồng Tiếng", "45 phút/tập", "Tập 2",
                List.of(), List.of(),
                new TmdbRef("331912", "tv", 1, 7.4, 1280),
                new ImdbRef("tt37015024", null, null),
                "kkphim", "2026-09-08T20:42:25Z");
    }

    @Test
    @DisplayName("GET /api/v1/movies/latest tra ve envelope kem meta phan trang")
    void latestReturnsWrappedPage() throws Exception {
        PageResponse<MovieSummary> page = PageResponse.of(
                List.of(sampleMovie()), new PageMeta(1, 24, 100, 5), "kkphim");
        given(movieService.latest(eq("kkphim"), any(MovieQuery.class))).willReturn(page);

        mockMvc.perform(get("/api/v1/movies/latest").param("limit", "24"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.items.length()").value(1))
                .andExpect(jsonPath("$.data.items[0].slug").value("doi-chung"))
                .andExpect(jsonPath("$.data.meta.totalItems").value(100))
                .andExpect(jsonPath("$.data.meta.totalPages").value(5))
                .andExpect(jsonPath("$.data.provider").value("kkphim"));
    }

    @Test
    @DisplayName("Tham so provider va type nhan gia tri dang slug")
    void enumParametersAcceptSlugValues() throws Exception {
        PageResponse<MovieSummary> page = PageResponse.of(
                List.of(sampleMovie()), new PageMeta(1, 24, 10, 1), "nguonc");
        given(movieService.listByType(eq("nguonc"), eq(ListType.PHIM_BO), any(MovieQuery.class)))
                .willReturn(page);

        mockMvc.perform(get("/api/v1/movies")
                        .param("type", "phim-bo")
                        .param("provider", "nguonc"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.provider").value("nguonc"));
    }

    @Test
    @DisplayName("Slug khong ton tai tra ve 404 kem ma MOVIE_NOT_FOUND")
    void unknownSlugReturnsNotFound() throws Exception {
        given(movieService.findBySlug(eq("kkphim"), eq("khong-co")))
                .willThrow(new ResourceNotFoundException("MOVIE_NOT_FOUND", "Khong tim thay phim"));

        mockMvc.perform(get("/api/v1/movies/khong-co"))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.status").value(404))
                .andExpect(jsonPath("$.code").value("MOVIE_NOT_FOUND"));
    }

    @Test
    @DisplayName("Nguon khong hop le tra ve 400 kem ma INVALID_PARAMETER")
    void invalidProviderReturnsBadRequest() throws Exception {
        // Tham so nguon la chuoi chu khong con la enum, vi nguon do nguoi dung tu them
        // khong the nam trong enum. Viec kiem tra ma hop le nam o ProviderRegistry, nen
        // o day phai gia lap dung cho do nem loi thay vi trong cho tang chuyen doi.
        given(movieService.latest(eq("khong-ton-tai"), any(MovieQuery.class)))
                .willThrow(new IllegalArgumentException("Nguon 'khong-ton-tai' khong hop le"));

        mockMvc.perform(get("/api/v1/movies/latest").param("provider", "khong-ton-tai"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"));
    }

    @Test
    @DisplayName("limit vuot nguong cho phep bi chan tu tang validate")
    void limitAboveMaximumIsRejected() throws Exception {
        mockMvc.perform(get("/api/v1/movies/latest").param("limit", "999"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_FAILED"));
    }

    @Test
    @DisplayName("Thieu tu khoa tim kiem tra ve 400 kem ma MISSING_PARAMETER")
    void searchWithoutKeywordIsRejected() throws Exception {
        mockMvc.perform(get("/api/v1/movies/search"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("MISSING_PARAMETER"));
    }

    @Test
    @DisplayName("GET /api/v1/movies/trending tra ve bang xep hang phim xem nhieu")
    void trendingReturnsRankedItems() throws Exception {
        List<TrendingMovieItem> items = List.of(
                new TrendingMovieItem(1, 120L, 45L, true, sampleMovie())
        );
        given(viewService.trending("phim-bo", "week", 12)).willReturn(items);

        mockMvc.perform(get("/api/v1/movies/trending")
                        .param("type", "phim-bo")
                        .param("window", "week")
                        .param("limit", "12"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.length()").value(1))
                .andExpect(jsonPath("$.data[0].rank").value(1))
                .andExpect(jsonPath("$.data[0].views").value(120))
                .andExpect(jsonPath("$.data[0].periodViews").value(45))
                .andExpect(jsonPath("$.data[0].featured").value(true))
                .andExpect(jsonPath("$.data[0].movie.slug").value("doi-chung"));
    }

    @Test
    @DisplayName("POST /api/v1/movies/{slug}/view ghi nhan luot xem voi IP va body tuy chon")
    void trackViewRecordsAndReturnsTotalViews() throws Exception {
        given(viewService.recordView(eq("doi-chung"), eq("kkphim"), isNull(), eq("203.0.113.9")))
                .willReturn(15L);
        given(viewService.recordView(eq("doi-chung"), isNull(), isNull(), any()))
                .willReturn(16L);

        mockMvc.perform(post("/api/v1/movies/doi-chung/view")
                        .header("X-Forwarded-For", "203.0.113.9, 10.0.0.1")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"kkphim\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.views").value(15));

        mockMvc.perform(post("/api/v1/movies/doi-chung/view"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.views").value(16));
    }

    @Test
    @DisplayName("GET /api/v1/movies/short-dramas/hub va /search hoat dong dung")
    void shortDramaHubAndSearchEndpoints() throws Exception {
        MovieSummary shortMovie = new MovieSummary(
                "phim-ngan-1", "phim-ngan-1", "Phim Ngắn 1", "",
                "https://api.meophim.net/phimngan/phim-ngan-1/tap-01/seg_0000.jpg",
                "https://api.meophim.net/phimngan/phim-ngan-1/tap-01/seg_0000.jpg",
                null, "phim-ngan", "HD", "Vietsub", "10 tập", "Tập 10",
                List.of(), List.of(), null, null, "phimngan", "2026-12-16T08:19:51Z");
        ShortDramaService.ShortDramaHubPayload hub = new ShortDramaService.ShortDramaHubPayload(
                true, 1, List.of(), HeroStudioConfig.defaults(), List.of(),
                List.of(shortMovie), List.of(shortMovie), List.of(),
                List.of(), List.of(), List.of(),
                List.of(new ShortDramaService.ShortDramaGenre("hoat-hinh-ai", "Hoạt hình AI", 1))
        );
        given(shortDramaService.getHub()).willReturn(hub);
        given(shortDramaService.searchShortDramas("phim", "hoat-hinh-ai", 1, 24))
                .willReturn(PageResponse.of(List.of(shortMovie), PageMeta.of(1, 24, 1), null));

        mockMvc.perform(get("/api/v1/movies/short-dramas/hub"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.enabled").value(true))
                .andExpect(jsonPath("$.data.totalCount").value(1))
                .andExpect(jsonPath("$.data.latestUpdated[0].slug").value("phim-ngan-1"))
                .andExpect(jsonPath("$.data.genres[0].slug").value("hoat-hinh-ai"));

        mockMvc.perform(get("/api/v1/movies/short-dramas/search")
                        .param("q", "phim")
                        .param("category", "hoat-hinh-ai"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.items[0].slug").value("phim-ngan-1"))
                .andExpect(jsonPath("$.data.meta.totalItems").value(1));

        given(shortDramaService.listShortDramas(1, 12, "ngon-tinh", "most_viewed"))
                .willReturn(PageResponse.of(List.of(shortMovie), PageMeta.of(1, 12, 1), null));
        mockMvc.perform(get("/api/v1/movies/short-dramas")
                        .param("page", "1")
                        .param("limit", "12")
                        .param("category", "ngon-tinh")
                        .param("sort", "most_viewed"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.items[0].slug").value("phim-ngan-1"));
    }
}
