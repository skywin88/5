package com.rapphim.warehouse.web;

import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.admin.AdminMediaService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.ResourceRegion;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpRange;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.time.temporal.ChronoUnit;
import java.util.List;

/**
 * Phuc vu cac tep media tinh da tai len qua Trang Studio & Quang cao, ho tro Range streaming va cache ETag.
 */
@RestController
@RequestMapping("/api/v1/media")
@Tag(name = "Media", description = "Phuc vu hinh anh va clip ngan cho Hero & Quang cao")
public class PublicMediaController {

    public static final long MAX_RANGE_CHUNK_BYTES = 256L * 1024 * 1024;
    private static final String MEDIA_ROUTE_PREFIX = "/api/v1/media/";
    private static final CacheControl MEDIA_CACHE_CONTROL = CacheControl.maxAge(Duration.ofDays(30))
            .mustRevalidate()
            .cachePublic();
    private static final CacheControl PLAYLIST_CACHE_CONTROL = CacheControl.maxAge(Duration.ofSeconds(60)).cachePublic();

    private static CacheControl cacheFor(MediaType mediaType) {
        if (mediaType != null && "application".equals(mediaType.getType())
                && "vnd.apple.mpegurl".equalsIgnoreCase(mediaType.getSubtype())) {
            return PLAYLIST_CACHE_CONTROL;
        }
        return MEDIA_CACHE_CONTROL;
    }

    private final AdminMediaService mediaService;

    public PublicMediaController(AdminMediaService mediaService) {
        this.mediaService = mediaService;
    }

    @GetMapping(path = "/**", headers = HttpHeaders.RANGE)
    @Operation(summary = "Stream mot phan tep media cong khai theo HTTP Range")
    public ResponseEntity<ResourceRegion> serveRange(@RequestHeader HttpHeaders headers,
                                                     HttpServletRequest request,
                                                     HttpServletResponse response) throws IOException {
        ResolvedMedia media = resolveMedia(request);
        String ifRange = headers != null ? headers.getFirst(HttpHeaders.IF_RANGE) : null;
        if (ifRange != null && !ifRange.isBlank() && !matchesIfRange(ifRange, media)) {
            writeFullResponseForIfRangeMismatch(media, request, response);
            return null;
        }

        List<HttpRange> ranges = headers != null ? headers.getRange() : List.of();
        long contentLength = media.sizeBytes();
        if (ranges == null || ranges.isEmpty() || contentLength <= 0) {
            return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    .header(HttpHeaders.CONTENT_RANGE, "bytes */" + Math.max(0L, contentLength))
                    .build();
        }
        HttpRange range = ranges.get(0);
        long start = range.getRangeStart(contentLength);
        long end = range.getRangeEnd(contentLength);
        if (start < 0 || start >= contentLength || end < start) {
            return ResponseEntity.status(HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    .header(HttpHeaders.CONTENT_RANGE, "bytes */" + contentLength)
                    .build();
        }
        long count = Math.min(MAX_RANGE_CHUNK_BYTES, end - start + 1);
        ResourceRegion region = new ResourceRegion(new FileSystemResource(media.file()), start, count);
        return applyMediaHeaders(ResponseEntity.status(HttpStatus.PARTIAL_CONTENT), media)
                .body(region);
    }

    @GetMapping("/**")
    @Operation(summary = "Tai tep media cong khai theo duong dan tuong doi an toan")
    public ResponseEntity<Resource> serve(@RequestHeader(value = HttpHeaders.IF_NONE_MATCH, required = false) String ifNoneMatch,
                                          HttpServletRequest request) throws IOException {
        ResolvedMedia media = resolveMedia(request);
        if (matchesIfNoneMatch(ifNoneMatch, media.eTag())) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED)
                    .eTag(media.eTag())
                    .lastModified(media.lastModified())
                    .cacheControl(cacheFor(media.mediaType()))
                    .build();
        }
        return applyMediaHeaders(ResponseEntity.ok(), media)
                .body(new FileSystemResource(media.file()));
    }

    private ResolvedMedia resolveMedia(HttpServletRequest request) throws IOException {
        String rawRelative = extractRelativePath(request);
        String relativePath = AdminMediaService.validateRelativePath(rawRelative);
        Path file = mediaService.resolveReadableMediaPath(relativePath);
        if (file == null) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp media.");
        }
        MediaType mediaType = mediaService.resolveMediaType(relativePath);
        long sizeBytes = Files.size(file);
        long lastModifiedMs = Files.getLastModifiedTime(file).toMillis();
        String eTag = "W/\"" + sizeBytes + "-" + lastModifiedMs + "\"";
        return new ResolvedMedia(file, mediaType, sizeBytes, Instant.ofEpochMilli(lastModifiedMs), eTag);
    }

    private static ResponseEntity.BodyBuilder applyMediaHeaders(ResponseEntity.BodyBuilder builder,
                                                              ResolvedMedia media) {
        MediaType mediaType = media.mediaType();
        builder.contentType(mediaType)
                .cacheControl(cacheFor(mediaType))
                .eTag(media.eTag())
                .lastModified(media.lastModified())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.ACCEPT_RANGES, "bytes");
        if ("image".equals(mediaType.getType()) && "svg+xml".equals(mediaType.getSubtype())) {
            builder.header("Content-Security-Policy", "default-src 'none'; sandbox");
        }
        return builder;
    }

    private static void writeFullResponseForIfRangeMismatch(ResolvedMedia media,
                                                            HttpServletRequest request,
                                                            HttpServletResponse response) throws IOException {
        MediaType mediaType = media.mediaType();
        response.setStatus(HttpStatus.OK.value());
        response.setContentType(mediaType.toString());
        response.setContentLengthLong(media.sizeBytes());
        response.setHeader(HttpHeaders.CACHE_CONTROL, cacheFor(mediaType).getHeaderValue());
        response.setHeader(HttpHeaders.ETAG, media.eTag());
        response.setDateHeader(HttpHeaders.LAST_MODIFIED, media.lastModified().toEpochMilli());
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader(HttpHeaders.ACCEPT_RANGES, "bytes");
        if ("image".equals(mediaType.getType()) && "svg+xml".equals(mediaType.getSubtype())) {
            response.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
        }
        if (!"HEAD".equalsIgnoreCase(request.getMethod())) {
            Files.copy(media.file(), response.getOutputStream());
            response.flushBuffer();
        }
    }

    private static boolean matchesIfNoneMatch(String headerValue, String currentETag) {
        if (headerValue == null || headerValue.isBlank() || currentETag == null) {
            return false;
        }
        String trimmed = headerValue.trim();
        if ("*".equals(trimmed)) {
            return true;
        }
        String currentOpaque = stripWeakPrefix(currentETag);
        for (String token : trimmed.split(",")) {
            String candidate = token.trim();
            if (candidate.isEmpty()) continue;
            if ("*".equals(candidate) || stripWeakPrefix(candidate).equals(currentOpaque)) {
                return true;
            }
        }
        return false;
    }

    private static boolean matchesIfRange(String headerValue, ResolvedMedia media) {
        String trimmed = headerValue.trim();
        if (trimmed.startsWith("\"") || trimmed.startsWith("W/\"") || trimmed.startsWith("w/\"")) {
            return trimmed.equals(media.eTag())
                    || stripWeakPrefix(trimmed).equals(stripWeakPrefix(media.eTag()));
        }
        try {
            Instant clientDate = ZonedDateTime.parse(trimmed, DateTimeFormatter.RFC_1123_DATE_TIME)
                    .toInstant()
                    .truncatedTo(ChronoUnit.SECONDS);
            Instant mediaDate = media.lastModified().truncatedTo(ChronoUnit.SECONDS);
            return !clientDate.isBefore(mediaDate);
        } catch (DateTimeParseException ex) {
            return false;
        }
    }

    private static String stripWeakPrefix(String eTag) {
        String trimmed = eTag.trim();
        if (trimmed.startsWith("W/") || trimmed.startsWith("w/")) {
            return trimmed.substring(2).trim();
        }
        return trimmed;
    }

    private record ResolvedMedia(Path file, MediaType mediaType, long sizeBytes, Instant lastModified, String eTag) {}

    private static String extractRelativePath(HttpServletRequest request) {
        String uri = request.getRequestURI();
        if (uri == null) {
            return "";
        }
        String ctx = request.getContextPath();
        String fullPrefix = (ctx == null ? "" : ctx) + MEDIA_ROUTE_PREFIX;
        int idx = uri.indexOf(fullPrefix);
        if (idx >= 0) {
            return uri.substring(idx + fullPrefix.length());
        }
        int fallbackIdx = uri.indexOf(MEDIA_ROUTE_PREFIX);
        if (fallbackIdx >= 0) {
            return uri.substring(fallbackIdx + MEDIA_ROUTE_PREFIX.length());
        }
        return "";
    }
}
