package com.rapphim.warehouse.dto;

import io.swagger.v3.oas.annotations.media.Schema;

/**
 * Mot muc trong bang xep hang phim xem nhieu.
 */
@Schema(name = "TrendingMovieItem", description = "Thong tin phim trong bang xep hang xem nhieu")
public record TrendingMovieItem(

        @Schema(description = "Thu hang bat dau tu 1", example = "1")
        int rank,

        @Schema(description = "Tong luot xem tich luy trong kho", example = "1520")
        long views,

        @Schema(description = "Luot xem trong khoang thoi gian dang loc (today/week/all)", example = "340")
        long periodViews,

        @Schema(description = "Phim duoc admin danh dau noi bat hay khong", example = "true")
        boolean featured,

        @Schema(description = "Thong tin tom tat cua phim")
        MovieSummary movie
) {
}
