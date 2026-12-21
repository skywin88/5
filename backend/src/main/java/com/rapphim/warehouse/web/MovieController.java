package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.ProviderType;
import com.rapphim.warehouse.dto.TrendingMovieItem;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.MovieBatchService;
import com.rapphim.warehouse.service.MovieService;
import com.rapphim.warehouse.service.MovieService.RelatedMoviesResponse;
import com.rapphim.warehouse.service.MovieViewService;
import com.rapphim.warehouse.service.ShortDramaService;
import com.rapphim.warehouse.service.ShortDramaService.ShortDramaAccessPolicy;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import jakarta.servlet.http.Cookie;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Content;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponses;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.validation.annotation.Validated;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.concurrent.TimeUnit;

import java.util.Arrays;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/**
 * Cac endpoint doc du lieu phim.
 */
@RestController
@RequestMapping("/api/v1/movies")
@Validated
@Tag(name = "Movies", description = "Danh sach, tim kiem va chi tiet phim")
public class MovieController {

    private final MovieService movieService;
    private final MovieBatchService batchService;
    private final MovieViewService viewService;
    private final ObjectProvider<ShortDramaService> shortDramaProvider;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;

    public MovieController(MovieService movieService,
                           MovieBatchService batchService,
                           MovieViewService viewService) {
        this(movieService, batchService, viewService, null, null);
    }

    public MovieController(MovieService movieService,
                           MovieBatchService batchService,
                           MovieViewService viewService,
                           ObjectProvider<ShortDramaService> shortDramaProvider) {
        this(movieService, batchService, viewService, shortDramaProvider, null);
    }

    @Autowired
    public MovieController(MovieService movieService,
                           MovieBatchService batchService,
                           MovieViewService viewService,
                           ObjectProvider<ShortDramaService> shortDramaProvider,
                           ObjectProvider<ViewerAuthService> viewerAuthProvider) {
        this.movieService = movieService;
        this.batchService = batchService;
        this.viewService = viewService;
        this.shortDramaProvider = shortDramaProvider;
        this.viewerAuthProvider = viewerAuthProvider;
    }

    @GetMapping("/short-dramas")
    @Operation(summary = "Danh sach Phim Ngan doc lap (du lieu snapshot cuc bo & PhimAIHot, tu dong cap nhat)")
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> shortDramas(
            @RequestParam(defaultValue = "1") @Min(1) int page,
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit,
            @RequestParam(required = false) String category,
            @RequestParam(required = false) String sort) {
        ShortDramaService svc = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
        if (svc == null) {
            return ResponseEntity.ok(ApiResponse.ok(PageResponse.empty(page, limit, "phimngan")));
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(svc.listShortDramas(page, limit, category, sort)));
    }

    @GetMapping("/short-dramas/hub")
    @Operation(summary = "Du lieu trang kho Phim Ngan: Hero, moi cap nhat, xem nhieu, the loai noi bat va bang xep hang")
    public ResponseEntity<ApiResponse<ShortDramaService.ShortDramaHubPayload>> shortDramaHub() {
        ShortDramaService svc = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
        if (svc == null) {
            throw new ResourceNotFoundException("SHORT_DRAMA_UNAVAILABLE", "Dịch vụ Phim Ngắn chưa sẵn sàng.");
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(svc.getHub()));
    }

    @GetMapping("/short-dramas/search")
    @Operation(summary = "Tim kiem nhanh trong kho Phim Ngan doc lap")
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> shortDramaSearch(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String category,
            @RequestParam(defaultValue = "1") @Min(1) int page,
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit) {
        ShortDramaService svc = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
        if (svc == null) {
            return ResponseEntity.ok(ApiResponse.ok(PageResponse.empty(page, limit, "phimngan")));
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(svc.searchShortDramas(q, category, page, limit)));
    }

    @GetMapping("/short-dramas/genres")
    @Operation(summary = "Danh sach the loai va so luong phim trong kho Phim Ngan")
    public ResponseEntity<ApiResponse<List<ShortDramaService.ShortDramaGenre>>> shortDramaGenres() {
        ShortDramaService svc = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
        List<ShortDramaService.ShortDramaGenre> genres = svc != null ? svc.listShortDramaGenres() : List.of();
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(genres));
    }

    @GetMapping("/latest")
    @Operation(
            summary = "Phim moi cap nhat",
            description = "Tra ve cac phim vua duoc nguon cap nhat, sap xep theo thoi diem cap nhat giam dan. "
                    + "Day la endpoint dung cho trang chu.")
    @ApiResponses({
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "200", description = "Lay danh sach thanh cong"),
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "502", description = "Nguon phim loi hoac timeout",
                    content = @Content(schema = @Schema(implementation = ApiError.class)))
    })
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> latest(
            @Parameter(description = "Trang can lay, bat dau tu 1", example = "1")
            @RequestParam(defaultValue = "1") @Min(1) int page,

            @Parameter(description = "So phim moi trang, toi da 64", example = "24")
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider) {

        MovieQuery query = MovieQuery.of(page, limit);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(movieService.latest(provider, query)));
    }

    @GetMapping
    @Operation(
            summary = "Danh sach phim theo nhom",
            description = "Lay phim theo nhom (phim bo, phim le, tv shows, hoat hinh...) kem cac bo loc "
                    + "the loai, quoc gia, nam va tuy chon sap xep. "
                    + "Luu y: nguon 'nguonc' chi ho tro phim-bo, phim-le, tv-shows, hoat-hinh va bo qua bo loc.")
    @ApiResponses({
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "200", description = "Lay danh sach thanh cong"),
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "400", description = "Tham so khong hop le",
                    content = @Content(schema = @Schema(implementation = ApiError.class)))
    })
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> listByType(
            @Parameter(description = "Nhom danh sach can lay (all, latest hoac slug ListType)", example = "all")
            @RequestParam(defaultValue = "all") String type,

            @Parameter(description = "Trang can lay, bat dau tu 1", example = "1")
            @RequestParam(defaultValue = "1") @Min(1) int page,

            @Parameter(description = "So phim moi trang, toi da 64", example = "24")
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit,

            @Parameter(description = "Loc theo slug the loai", example = "hanh-dong")
            @RequestParam(required = false) String category,

            @Parameter(description = "Loc theo slug quoc gia", example = "han-quoc")
            @RequestParam(required = false) String country,

            @Parameter(description = "Loc theo nam phat hanh", example = "2026")
            @RequestParam(required = false) Integer year,

            @Parameter(description = "Truong dung de sap xep", example = "modified.time",
                    schema = @Schema(allowableValues = {"modified.time", "_id", "year", "most_viewed", "tmdb"}))
            @RequestParam(name = "sortField", defaultValue = "modified.time") String sortField,

            @Parameter(description = "Chieu sap xep", example = "desc",
                    schema = @Schema(allowableValues = {"asc", "desc"}))
            @RequestParam(name = "sortType", defaultValue = "desc") String sortType,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider) {

        String cleanSortField = sortField == null ? MovieQuery.DEFAULT_SORT_FIELD : sortField.trim();
        if ("most_viewed".equalsIgnoreCase(cleanSortField)) {
            return ResponseEntity.ok(ApiResponse.ok(
                    viewService.queryMostViewed(type, category, country, year, provider, page, limit)));
        }

        boolean sortByTmdb = "tmdb".equalsIgnoreCase(cleanSortField);
        String upstreamSortField = sortByTmdb ? MovieQuery.DEFAULT_SORT_FIELD : cleanSortField;
        String cleanType = (type == null || type.isBlank()) ? "all" : type.trim().toLowerCase(Locale.ROOT);

        PageResponse<MovieSummary> result;
        if ("all".equals(cleanType) || "latest".equals(cleanType)) {
            if (category != null && !category.isBlank()) {
                MovieQuery query = new MovieQuery(page, limit, null, country, year, upstreamSortField, sortType);
                result = movieService.listByCategory(provider, category.trim(), query);
            } else if (country != null && !country.isBlank()) {
                MovieQuery query = new MovieQuery(page, limit, null, null, year, upstreamSortField, sortType);
                result = movieService.listByCountry(provider, country.trim(), query);
            } else if (year != null) {
                MovieQuery query = new MovieQuery(page, limit, null, null, null, upstreamSortField, sortType);
                result = movieService.listByYear(provider, year, query);
            } else {
                MovieQuery query = new MovieQuery(page, limit, null, null, null, upstreamSortField, sortType);
                result = movieService.latest(provider, query);
            }
        } else {
            ListType listType = ListType.from(type);
            MovieQuery query = new MovieQuery(page, limit, category, country, year, upstreamSortField, sortType);
            result = movieService.listByType(provider, listType, query);
        }

        if (sortByTmdb && result != null && result.items() != null && result.items().size() > 1) {
            List<MovieSummary> sorted = result.items().stream()
                    .sorted(Comparator.comparingDouble((MovieSummary m) ->
                            (m.tmdb() != null && m.tmdb().voteAverage() != null) ? m.tmdb().voteAverage() : -1.0)
                            .reversed())
                    .toList();
            result = PageResponse.of(sorted, result.meta(), result.provider());
        }

        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(result));
    }

    @GetMapping("/search")
    @Operation(
            summary = "Tim kiem phim theo tu khoa",
            description = "Tim theo ten tieng Viet hoac ten goc. Tu khoa khong phan biet hoa thuong.")
    @ApiResponses({
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "200", description = "Tim kiem thanh cong"),
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "400", description = "Thieu tu khoa",
                    content = @Content(schema = @Schema(implementation = ApiError.class)))
    })
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> search(
            @Parameter(description = "Tu khoa tim kiem", example = "nguoi nhen", required = true)
            @RequestParam @NotBlank String keyword,

            @Parameter(description = "Trang can lay, bat dau tu 1", example = "1")
            @RequestParam(defaultValue = "1") @Min(1) int page,

            @Parameter(description = "So phim moi trang, toi da 64", example = "24")
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider) {

        MovieQuery query = MovieQuery.of(page, limit);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(movieService.search(provider, keyword, query)));
    }

    @GetMapping("/category/{slug}")
    @Operation(
            summary = "Danh sach phim theo the loai",
            description = "Lay phim thuoc mot the loai. Slug lay tu endpoint GET /api/v1/categories.")
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> listByCategory(
            @Parameter(description = "Slug the loai", example = "hanh-dong", required = true)
            @PathVariable String slug,

            @Parameter(description = "Trang can lay, bat dau tu 1", example = "1")
            @RequestParam(defaultValue = "1") @Min(1) int page,

            @Parameter(description = "So phim moi trang, toi da 64", example = "24")
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit,

            @Parameter(description = "Loc them theo slug quoc gia", example = "han-quoc")
            @RequestParam(required = false) String country,

            @Parameter(description = "Loc them theo nam phat hanh", example = "2026")
            @RequestParam(required = false) Integer year,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider) {

        MovieQuery query = new MovieQuery(page, limit, null, country, year, null, null);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(movieService.listByCategory(provider, slug, query)));
    }

    @GetMapping("/country/{slug}")
    @Operation(
            summary = "Danh sach phim theo quoc gia",
            description = "Lay phim thuoc mot quoc gia. Slug lay tu endpoint GET /api/v1/countries.")
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> listByCountry(
            @Parameter(description = "Slug quoc gia", example = "han-quoc", required = true)
            @PathVariable String slug,

            @Parameter(description = "Trang can lay, bat dau tu 1", example = "1")
            @RequestParam(defaultValue = "1") @Min(1) int page,

            @Parameter(description = "So phim moi trang, toi da 64", example = "24")
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit,

            @Parameter(description = "Loc them theo slug the loai", example = "hanh-dong")
            @RequestParam(required = false) String category,

            @Parameter(description = "Loc them theo nam phat hanh", example = "2026")
            @RequestParam(required = false) Integer year,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider) {

        MovieQuery query = new MovieQuery(page, limit, category, null, year, null, null);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(movieService.listByCountry(provider, slug, query)));
    }

    @GetMapping("/year/{year}")
    @Operation(summary = "Danh sach phim theo nam phat hanh")
    public ResponseEntity<ApiResponse<PageResponse<MovieSummary>>> listByYear(
            @Parameter(description = "Nam phat hanh, trong khoang 1900-2100", example = "2026", required = true)
            @PathVariable int year,

            @Parameter(description = "Trang can lay, bat dau tu 1", example = "1")
            @RequestParam(defaultValue = "1") @Min(1) int page,

            @Parameter(description = "So phim moi trang, toi da 64", example = "24")
            @RequestParam(defaultValue = "24") @Min(1) @Max(64) int limit,

            @Parameter(description = "Loc them theo slug the loai", example = "hanh-dong")
            @RequestParam(required = false) String category,

            @Parameter(description = "Loc them theo slug quoc gia", example = "han-quoc")
            @RequestParam(required = false) String country,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider) {

        MovieQuery query = new MovieQuery(page, limit, category, country, null, null, null);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(movieService.listByYear(provider, year, query)));
    }

    @GetMapping("/batch")
    @Operation(
            summary = "Trang thai hien tai cua nhieu phim",
            description = "Tra ve thong tin moi nhat cua cac phim theo danh sach slug. "
                    + "Dung de doi chieu xem phim minh dang theo doi da co tap moi hay chua: "
                    + "client giu ban chup cu roi so voi 'episodeCurrent' va 'modifiedAt' tra ve day. "
                    + "Phim khong con ton tai se bi bo qua thay vi lam hong ca danh sach.")
    @ApiResponses({
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "200", description = "Tra cuu thanh cong"),
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "400", description = "Gui qua so phim cho phep",
                    content = @Content(schema = @Schema(implementation = ApiError.class)))
    })
    public ResponseEntity<ApiResponse<List<MovieSummary>>> batch(
            @Parameter(description = "Danh sach slug, ngan bang dau phay. Toi da 30 phim",
                    example = "doi-chung,quy-ong-the-gioi-ngam-phan-2", required = true)
            @RequestParam List<String> slugs,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider) {

        return ResponseEntity.ok(ApiResponse.ok(batchService.findAll(provider, slugs)));
    }

    @GetMapping("/trending")
    @Operation(
            summary = "Bang xep hang phim xem nhieu",
            description = "Tra ve danh sach phim xep hang theo luot xem noi bo (loc theo nhom va khoang thoi gian), "
                    + "bo sung phim moi khi du lieu luot xem chua du.")
    public ResponseEntity<ApiResponse<List<TrendingMovieItem>>> trending(
            @Parameter(description = "Nhom phim: all | phim-bo | phim-le | hoat-hinh", example = "all")
            @RequestParam(defaultValue = "all") String type,

            @Parameter(description = "Khoang thoi gian: today | week | all", example = "all")
            @RequestParam(defaultValue = "all") String window,

            @Parameter(description = "So phim toi da (1-48)", example = "24")
            @RequestParam(defaultValue = "24") int limit) {

        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(60, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(viewService.trending(type, window, limit)));
    }

    @PostMapping("/{slug}/view")
    @Operation(
            summary = "Ghi nhan luot xem phim",
            description = "Tang 1 luot xem noi bo cho phim (chong F5 trung lap trong 10 phut theo IP).")
    public ResponseEntity<ApiResponse<ViewTrackResult>> trackView(
            @Parameter(description = "Slug cua phim", example = "doi-chung", required = true)
            @PathVariable String slug,

            @RequestBody(required = false) ViewTrackInput body,
            HttpServletRequest request) {

        String provider = body != null ? body.provider() : null;
        MovieSummary snapshot = body != null ? body.movie() : null;
        long views = viewService.recordView(slug, provider, snapshot, extractClientIp(request));
        return ResponseEntity.ok(ApiResponse.ok(new ViewTrackResult(views)));
    }

    @GetMapping("/{slug}/related")
    @Operation(
            summary = "Phim lien quan thong minh",
            description = "Goi y toi da 12 phim tuong dong dua tren tu khoa ten phim, the loai, quoc gia, nam va diem TMDB.")
    public ResponseEntity<ApiResponse<RelatedMoviesResponse>> related(
            @Parameter(description = "Slug cua phim", example = "doi-chung", required = true)
            @PathVariable String slug,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider,

            @Parameter(description = "Tu khoa bo sung, ngan cach bang dau phay")
            @RequestParam(required = false) String keywords) {

        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(120, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(
                        movieService.relatedMovies(slug, provider, parseCommaSeparated(keywords))));
    }

    @GetMapping("/{slug}")
    @Operation(
            summary = "Chi tiet mot phim",
            description = "Tra ve thong tin day du kem danh sach server va tap phim. "
                    + "Moi tap co link embed va (voi nguon kkphim) ca link HLS .m3u8.")
    @ApiResponses({
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "200", description = "Tim thay phim"),
            @io.swagger.v3.oas.annotations.responses.ApiResponse(
                    responseCode = "404", description = "Khong tim thay phim voi slug da cho",
                    content = @Content(schema = @Schema(implementation = ApiError.class)))
    })
    public ResponseEntity<ApiResponse<MovieDetail>> detail(
            @Parameter(description = "Slug cua phim", example = "doi-chung", required = true)
            @PathVariable String slug,

            @Parameter(description = "Nguon du lieu", example = "kkphim")
            @RequestParam(defaultValue = "kkphim") String provider,

            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request) {

        MovieDetail detail = movieService.findBySlug(provider, slug);
        boolean isShort = ShortDramaService.isShortDramaProvider(provider)
                || (detail != null && ShortDramaService.isShortDramaProvider(detail.provider()));
        if (isShort) {
            boolean vipActive = isViewerVipActive(resolveViewerToken(viewerToken, request));
            ShortDramaService shortSvc = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
            ShortDramaAccessPolicy policy = shortSvc != null
                    ? shortSvc.getAccessPolicy()
                    : ShortDramaAccessPolicy.defaults();
            MovieDetail gated = ShortDramaService.applyEpisodeGate(detail, provider, vipActive, policy);
            return ResponseEntity.ok()
                    .cacheControl(CacheControl.noStore())
                    .body(ApiResponse.ok(gated));
        }

        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(300, TimeUnit.SECONDS).cachePublic())
                .body(ApiResponse.ok(detail));
    }

    private boolean isViewerVipActive(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) {
            return false;
        }
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (viewerAuth == null) {
            return false;
        }
        try {
            ViewerProfileView profile = viewerAuth.me(viewerToken);
            return profile != null && profile.vipActive();
        } catch (RuntimeException ignored) {
            return false;
        }
    }

    private static String resolveViewerToken(String headerToken, HttpServletRequest request) {
        if (headerToken != null && !headerToken.isBlank()) {
            return headerToken.trim();
        }
        if (request == null || request.getCookies() == null) {
            return null;
        }
        for (Cookie cookie : request.getCookies()) {
            if (cookie == null) continue;
            String name = cookie.getName();
            if ("X-Viewer-Token".equalsIgnoreCase(name) || "viewer_token".equalsIgnoreCase(name)) {
                String val = cookie.getValue();
                if (val != null && !val.isBlank()) {
                    return val.trim();
                }
            }
        }
        return null;
    }

    private static List<String> parseCommaSeparated(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        return Arrays.stream(raw.split(","))
                .map(String::trim)
                .filter(s -> !s.isEmpty())
                .toList();
    }

    private static String extractClientIp(HttpServletRequest request) {
        String ip = com.rapphim.warehouse.common.ClientIpResolver.resolve(request);
        return (ip == null || ip.isBlank()) ? "local" : ip;
    }

    public record ViewTrackInput(String provider, MovieSummary movie) {}

    public record ViewTrackResult(long views) {}
}
