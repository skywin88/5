package com.rapphim.warehouse.service;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.ImdbRef;
import com.rapphim.warehouse.dto.ListType;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.TmdbRef;
import com.rapphim.warehouse.dto.TrendingMovieItem;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService.MovieOverride;
import com.rapphim.warehouse.service.AdminStateService.PublicSitePayload;
import com.rapphim.warehouse.service.MovieViewService.PersistedMovieViews;
import com.rapphim.warehouse.service.MovieViewService.TrackedMovie;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Kiem tra ghi nhan luot xem noi bo, chong F5 trung lap, loc theo nhom/khoang thoi gian,
 * luu tru nguyen tu va bo sung phim du phong khi danh sach tracked chua du limit.
 */
class MovieViewServiceTest {

    @TempDir
    Path tempDir;

    private final ObjectMapper mapper = new ObjectMapper();

    private MovieViewService newService(MovieService movieService, AdminStateService adminStateService) {
        AdminProperties props = new AdminProperties(
                null,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        return new MovieViewService(props, mapper, movieService, adminStateService);
    }

    private static MovieSummary sampleSummary(String slug, String type, Double voteAverage) {
        return new MovieSummary(
                "id-" + slug, slug, "Phim " + slug, "Origin " + slug,
                "https://phimimg.com/" + slug + ".webp", "https://phimimg.com/" + slug + "-t.webp",
                2026, type, "FHD", "Vietsub", "45 phut", "Tap 1",
                List.of(), List.of(),
                voteAverage == null ? null : new TmdbRef("100", "movie", null, voteAverage, 50),
                new ImdbRef("tt0001", null, null),
                "kkphim", "2026-12-01T00:00:00Z");
    }

    private static MovieDetail sampleDetail(String slug, String type) {
        return new MovieDetail(
                "id-" + slug, slug, "Phim " + slug, "Origin " + slug,
                "Mo ta", "https://phimimg.com/" + slug + ".webp", "https://phimimg.com/" + slug + "-t.webp",
                null, 2026, type, "ongoing", "FHD", "Vietsub", "45 phut", "Tap 1", "10",
                List.of(), List.of(), List.of(), List.of(), List.of(),
                new TmdbRef("100", "tv", 1, 7.5, 40),
                new ImdbRef("tt0001", null, null),
                "kkphim", "2026-12-01T00:00:00Z");
    }

    @Test
    void ghiNhanLuotXemChongTrungLapTrongCooldownVaTangKhiKhacIp() {
        MovieService movieService = mock(MovieService.class);
        AdminStateService adminStateService = mock(AdminStateService.class);
        when(adminStateService.publicSitePayload()).thenReturn(new PublicSitePayload(null, null, List.of(), Map.of(), 1L));
        when(movieService.findBySlug("kkphim", "tu-dong-fetch"))
                .thenReturn(sampleDetail("tu-dong-fetch", "series"));
        when(movieService.findBySlug("kkphim", "khong-tim-thay"))
                .thenThrow(new ResourceNotFoundException("MOVIE_NOT_FOUND", "Khong co"));

        MovieViewService service = newService(movieService, adminStateService);
        MovieSummary snapshot = sampleSummary("dao-pho", "single", 8.1);

        assertEquals(1L, service.recordView("dao-pho", "KKPHIM", snapshot, "10.0.0.1"));
        // F5 tu cung IP trong 10 phut khong tang them
        assertEquals(1L, service.recordView("dao-pho", "kkphim", snapshot, "10.0.0.1"));
        // IP khac tang binh thuong
        assertEquals(2L, service.recordView("dao-pho", "kkphim", null, "10.0.0.2"));

        // Khi snapshot null, tu dong lay chi tiet qua MovieService
        assertEquals(1L, service.recordView("tu-dong-fetch", null, null, "10.0.0.1"));
        // Neu nguon ngoai loi khi lay snapshot van khong lam sap track view
        assertEquals(1L, service.recordView("khong-tim-thay", "kkphim", null, "10.0.0.1"));

        assertThrows(IllegalArgumentException.class, () ->
                service.recordView("   ", "kkphim", snapshot, "10.0.0.1"));
    }

    @Test
    void locTheoLoaiVaKhoangThoiGianTrending() throws Exception {
        LocalDate today = LocalDate.now(ZoneOffset.UTC);
        String todayKey = today.toString();
        String threeDaysAgo = today.minusDays(3).toString();
        String tenDaysAgo = today.minusDays(10).toString();

        Map<String, TrackedMovie> seeded = new LinkedHashMap<>();
        seeded.put("kkphim:bo-cu", new TrackedMovie(
                "kkphim:bo-cu", "kkphim", "bo-cu", sampleSummary("bo-cu", "series", 7.0),
                50L, Map.of(tenDaysAgo, 50L), 1000L));
        seeded.put("kkphim:le-tuan", new TrackedMovie(
                "kkphim:le-tuan", "kkphim", "le-tuan", sampleSummary("le-tuan", "single", 7.5),
                20L, Map.of(threeDaysAgo, 20L), 2000L));
        seeded.put("kkphim:bo-hom-nay", new TrackedMovie(
                "kkphim:bo-hom-nay", "kkphim", "bo-hom-nay", sampleSummary("bo-hom-nay", "series", 8.0),
                5L, Map.of(todayKey, 5L), 3000L));

        mapper.writerWithDefaultPrettyPrinter()
                .writeValue(tempDir.resolve("movie-views.json").toFile(), new PersistedMovieViews(seeded));

        MovieService movieService = mock(MovieService.class);
        AdminStateService adminStateService = mock(AdminStateService.class);
        when(adminStateService.publicSitePayload()).thenReturn(new PublicSitePayload(null, null, List.of(), Map.of(), 1L));

        MovieViewService service = newService(movieService, adminStateService);

        // Window = today -> bo-hom-nay (5) dung dau
        List<TrendingMovieItem> todayRank = service.trending("all", "today", 3);
        assertEquals(3, todayRank.size());
        assertEquals("bo-hom-nay", todayRank.get(0).movie().slug());
        assertEquals(1, todayRank.get(0).rank());
        assertEquals(5L, todayRank.get(0).periodViews());
        assertEquals(5L, todayRank.get(0).views());

        // Window = week -> le-tuan (20), bo-hom-nay (5), bo-cu (0)
        List<TrendingMovieItem> weekRank = service.trending("all", "week", 3);
        assertEquals(List.of("le-tuan", "bo-hom-nay", "bo-cu"),
                weekRank.stream().map(i -> i.movie().slug()).toList());
        assertEquals(20L, weekRank.get(0).periodViews());

        // Window = all -> bo-cu (50), le-tuan (20), bo-hom-nay (5)
        List<TrendingMovieItem> allRank = service.trending("all", "all", 3);
        assertEquals(List.of("bo-cu", "le-tuan", "bo-hom-nay"),
                allRank.stream().map(i -> i.movie().slug()).toList());

        // Filter type = phim-bo (chi lay series)
        List<TrendingMovieItem> seriesRank = service.trending("phim-bo", "all", 2);
        assertEquals(List.of("bo-cu", "bo-hom-nay"),
                seriesRank.stream().map(i -> i.movie().slug()).toList());

        // Filter type = phim-le (chi lay single)
        List<TrendingMovieItem> singleRank = service.trending("phim-le", "all", 1);
        assertEquals(1, singleRank.size());
        assertEquals("le-tuan", singleRank.get(0).movie().slug());
    }

    @Test
    void luuTruNguyenTuBenVungQuaLanKhoiTaoMoi() {
        MovieService movieService = mock(MovieService.class);
        AdminStateService adminStateService = mock(AdminStateService.class);
        when(adminStateService.publicSitePayload()).thenReturn(new PublicSitePayload(null, null, List.of(), Map.of(), 1L));

        MovieViewService first = newService(movieService, adminStateService);
        first.recordView("phim-ben-vung", "kkphim", sampleSummary("phim-ben-vung", "single", 8.2), "1.1.1.1");
        first.recordView("phim-ben-vung", "kkphim", null, "2.2.2.2");

        Path statePath = tempDir.resolve("movie-views.json");
        assertTrue(Files.exists(statePath));

        MovieViewService reloaded = newService(movieService, adminStateService);
        List<TrendingMovieItem> items = reloaded.trending("all", "all", 1);
        assertEquals(1, items.size());
        assertEquals("phim-ben-vung", items.get(0).movie().slug());
        assertEquals(2L, items.get(0).views());
        assertEquals(2L, items.get(0).periodViews());
    }

    @Test
    void boSungPhimDuPhongVaUuTienFeaturedTmdbKhiChuaDuLimit() {
        MovieService movieService = mock(MovieService.class);
        AdminStateService adminStateService = mock(AdminStateService.class);

        Map<String, MovieOverride> overrides = Map.of(
                "kkphim:uu-tien-admin", new MovieOverride(
                        "kkphim:uu-tien-admin", "kkphim", "uu-tien-admin",
                        false, true, "Hot", "", "", "", "2026-12-01T00:00:00Z"),
                "kkphim:bi-an", new MovieOverride(
                        "kkphim:bi-an", "kkphim", "bi-an",
                        true, false, "", "", "", "", "2026-12-01T00:00:00Z")
        );
        when(adminStateService.publicSitePayload())
                .thenReturn(new PublicSitePayload(null, null, List.of(), overrides, 1L));

        MovieSummary trackedMovie = sampleSummary("da-xem", "series", 6.0);
        MovieSummary featuredFallback = sampleSummary("uu-tien-admin", "series", 5.5);
        MovieSummary highTmdb = sampleSummary("diem-cao", "single", 9.1);
        MovieSummary lowTmdb = sampleSummary("diem-thap", "single", 6.2);
        MovieSummary hiddenMovie = sampleSummary("bi-an", "single", 9.9);

        when(movieService.latest(eq("kkphim"), any(MovieQuery.class)))
                .thenReturn(PageResponse.of(
                        List.of(trackedMovie, lowTmdb, hiddenMovie, highTmdb, featuredFallback),
                        new PageMeta(1, 5, 5, 1),
                        "kkphim"));

        MovieViewService service = newService(movieService, adminStateService);
        service.recordView("da-xem", "kkphim", trackedMovie, "10.0.0.1");
        service.recordView("da-xem", "kkphim", trackedMovie, "10.0.0.2");

        List<TrendingMovieItem> result = service.trending("all", "all", 4);
        assertEquals(4, result.size());
        assertEquals(List.of("da-xem", "uu-tien-admin", "diem-cao", "diem-thap"),
                result.stream().map(i -> i.movie().slug()).toList());

        assertEquals(1, result.get(0).rank());
        assertEquals(2L, result.get(0).views());
        assertEquals(2L, result.get(0).periodViews());

        assertEquals(2, result.get(1).rank());
        assertTrue(result.get(1).featured());
        assertEquals(0L, result.get(1).views());
        assertEquals(0L, result.get(1).periodViews());

        assertEquals(3, result.get(2).rank());
        assertEquals(0L, result.get(2).views());
        assertEquals(4, result.get(3).rank());

        // Kiem tra fallback theo nhom hoat-hinh goi dung listByType va khong crash khi upstream loi
        when(movieService.listByType(eq("kkphim"), eq(ListType.HOAT_HINH), any(MovieQuery.class)))
                .thenThrow(new RuntimeException("Upstream timeout"));
        assertTrue(service.trending("hoat-hinh", "all", 10).isEmpty());
    }

    @Test
    void goBoTokenApiImgKhiLuuVaTaiTuDia() throws Exception {
        String encodedPoster = "aHR0cHM6Ly9waGltaW1nLmNvbS9wb3N0ZXIud2VicA";
        String encodedThumb = "aHR0cHM6Ly9waGltaW1nLmNvbS90aHVtYi53ZWJw";
        MovieSummary maskedLegacy = new MovieSummary(
                "id-1", "phim-cu", "Phim Cu", "Old Movie",
                "/api/img/" + encodedPoster + ".DeadBeef12345678",
                "/api/img/" + encodedThumb + ".DeadBeef12345678",
                2026, "single", "FHD", "Vietsub", "90 phut", "Full",
                List.of(), List.of(), null, null, "kkphim", "2026-12-01T00:00:00Z");

        Map<String, TrackedMovie> seeded = new LinkedHashMap<>();
        seeded.put("kkphim:phim-cu", new TrackedMovie(
                "kkphim:phim-cu", "kkphim", "phim-cu", maskedLegacy,
                3L, Map.of(), 1000L));
        mapper.writerWithDefaultPrettyPrinter()
                .writeValue(tempDir.resolve("movie-views.json").toFile(), new PersistedMovieViews(seeded));

        MovieService movieService = mock(MovieService.class);
        AdminStateService adminStateService = mock(AdminStateService.class);
        when(adminStateService.publicSitePayload()).thenReturn(new PublicSitePayload(null, null, List.of(), Map.of(), 1L));

        MovieViewService reloaded = newService(movieService, adminStateService);
        List<TrendingMovieItem> loaded = reloaded.trending("all", "all", 1);
        assertEquals(1, loaded.size());
        assertEquals("https://phimimg.com/poster.webp", loaded.get(0).movie().posterUrl());
        assertEquals("https://phimimg.com/thumb.webp", loaded.get(0).movie().thumbUrl());

        reloaded.recordView("phim-moi", "kkphim", new MovieSummary(
                "id-2", "phim-moi", "Phim Moi", "New Movie",
                "/api/img/" + encodedPoster + ".AnySignatureHere",
                "/api/img/" + encodedThumb + ".AnySignatureHere",
                2026, "single", "FHD", "Vietsub", "90 phut", "Full",
                List.of(), List.of(), null, null, "kkphim", "2026-12-01T00:00:00Z"), "9.9.9.9");
        List<TrendingMovieItem> afterRecord = reloaded.trending("all", "all", 5);
        MovieSummary recorded = afterRecord.stream()
                .map(TrendingMovieItem::movie)
                .filter(m -> "phim-moi".equals(m.slug()))
                .findFirst()
                .orElseThrow();
        assertEquals("https://phimimg.com/poster.webp", recorded.posterUrl());
        assertEquals("https://phimimg.com/thumb.webp", recorded.thumbUrl());
    }

    @Test
    void xoaBanGhiLuotXemCuTheoNguonVaBiDanhPhimNgan() throws Exception {
        Map<String, TrackedMovie> seeded = new LinkedHashMap<>();
        seeded.put("phimngan:giu-lai", new TrackedMovie(
                "phimngan:giu-lai", "phimngan", "giu-lai", sampleSummary("giu-lai", "phim-ngan", null),
                12L, Map.of(), 1000L));
        seeded.put("phimngan:da-xoa-1", new TrackedMovie(
                "phimngan:da-xoa-1", "phimngan", "da-xoa-1", sampleSummary("da-xoa-1", "phim-ngan", null),
                9L, Map.of(), 1000L));
        seeded.put("meophim.com-s6:da-xoa-2", new TrackedMovie(
                "meophim.com-s6:da-xoa-2", "meophim.com-s6", "da-xoa-2", sampleSummary("da-xoa-2", "phim-ngan", null),
                8L, Map.of(), 1000L));
        seeded.put("phim-ngan:da-xoa-3", new TrackedMovie(
                "phim-ngan:da-xoa-3", "phim-ngan", "da-xoa-3", sampleSummary("da-xoa-3", "phim-ngan", null),
                7L, Map.of(), 1000L));
        seeded.put("kkphim:khong-cham", new TrackedMovie(
                "kkphim:khong-cham", "kkphim", "khong-cham", sampleSummary("khong-cham", "single", 8.0),
                20L, Map.of(), 1000L));

        mapper.writerWithDefaultPrettyPrinter()
                .writeValue(tempDir.resolve("movie-views.json").toFile(), new PersistedMovieViews(seeded));

        MovieService movieService = mock(MovieService.class);
        AdminStateService adminStateService = mock(AdminStateService.class);
        when(adminStateService.publicSitePayload()).thenReturn(new PublicSitePayload(null, null, List.of(), Map.of(), 1L));

        MovieViewService service = newService(movieService, adminStateService);
        int removed = service.purgeStaleByProvider("phimngan", Set.of("giu-lai"));
        assertEquals(3, removed);

        // Reload tu dia de chac chan da ghi nguyen tu
        MovieViewService reloaded = newService(movieService, adminStateService);
        List<String> remainingKeys = reloaded.snapshotTrackedMovies().stream()
                .map(TrackedMovie::key).sorted().toList();
        assertEquals(List.of("kkphim:khong-cham", "phimngan:giu-lai"), remainingKeys);
        assertEquals(0, reloaded.purgeStaleByProvider("phimngan", Set.of("giu-lai")));
    }
}
