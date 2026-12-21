package com.rapphim.warehouse.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import io.swagger.v3.oas.annotations.media.Schema;

import java.util.List;

/**
 * Mot tap phim thuoc mot server phat.
 */
@JsonIgnoreProperties(ignoreUnknown = true)
@Schema(name = "Episode", description = "Mot tap phim")
public record Episode(

        @Schema(description = "Ten tap", example = "Tap 01")
        String name,

        @Schema(description = "Slug cua tap", example = "tap-01")
        String slug,

        @Schema(description = "Ten file goc tu nguon")
        String filename,

        @Schema(description = "Link iframe embed, dung duoc ngay trong the <iframe>")
        String linkEmbed,

        @Schema(description = "Link HLS .m3u8 de phat bang hls.js hoac player ho tro HLS")
        String linkM3u8,

        /*
         * Kho phim rieng khong dong goi HLS ma de nguyen file .mp4 / .mkv, phat bang
         * cach gan thang vao the <video>. Hai nguon cong cong khong co truong nay.
         */
        @Schema(description = "Link file video phat truc tiep (mp4/mkv), dung khi khong co HLS")
        String linkDirect,

        @Schema(description = "Cac duong phu de di kem, rong neu nguon khong co")
        List<Subtitle> subtitles,

        @Schema(description = "Tap nay bi khoa VIP (phim ngan tu tap 2 tro di)")
        boolean vipLocked
) {

    /** Dung cho cac nguon chi co HLS hoac iframe, khong co file roi va phu de. */
    public Episode(String name, String slug, String filename, String linkEmbed, String linkM3u8) {
        this(name, slug, filename, linkEmbed, linkM3u8, null, List.of(), false);
    }

    /** Dung cho cac nguon co file roi va phu de, mac dinh khong khoa VIP. */
    public Episode(String name, String slug, String filename, String linkEmbed, String linkM3u8,
                   String linkDirect, List<Subtitle> subtitles) {
        this(name, slug, filename, linkEmbed, linkM3u8, linkDirect, subtitles, false);
    }

    @JsonCreator
    public static Episode fromJson(
            @JsonProperty("name") String name,
            @JsonProperty("slug") String slug,
            @JsonProperty("filename") String filename,
            @JsonProperty("linkEmbed") String linkEmbed,
            @JsonProperty("linkM3u8") String linkM3u8,
            @JsonProperty("linkDirect") String linkDirect,
            @JsonProperty("subtitles") List<Subtitle> subtitles,
            @JsonProperty("vipLocked") Boolean vipLocked
    ) {
        return new Episode(
                name,
                slug,
                filename,
                linkEmbed,
                linkM3u8,
                linkDirect,
                subtitles == null ? List.of() : List.copyOf(subtitles),
                Boolean.TRUE.equals(vipLocked)
        );
    }
}
