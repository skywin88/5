package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.service.audio.AudioModels.AudioChannelDetailResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioEpisodesPageResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioHubResponse;
import com.rapphim.warehouse.service.audio.AudioModels.AudioPlayResponse;
import com.rapphim.warehouse.service.audio.AudioService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;

/**
 * REST API cong khai cho phan he Sach noi & Truyen Audio va proxy phat Range an toan chong SSRF.
 */
@RestController
@RequestMapping("/api/v1/audio")
@Tag(name = "Audio", description = "Sach noi, Truyen Audio va proxy phat luong am thanh")
public class PublicAudioController {

    private static final Logger log = LoggerFactory.getLogger(PublicAudioController.class);
    private static final int MAX_REDIRECTS = 5;
    private static final Duration STREAM_CONNECT_TIMEOUT = Duration.ofSeconds(5);
    private static final Duration STREAM_READ_TIMEOUT = Duration.ofSeconds(20);
    private static final String STREAM_USER_AGENT = "Mozilla/5.0 (compatible; RapPhimAudioStream/1.0)";
    private static final Pattern VALID_RANGE_PATTERN = Pattern.compile("^bytes=\\d*-\\d*(,\\s*\\d*-\\d*)*$");

    private static final HttpClient STREAM_HTTP = HttpClient.newBuilder()
            .version(HttpClient.Version.HTTP_1_1)
            .connectTimeout(STREAM_CONNECT_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    private final AudioService audioService;

    public PublicAudioController(AudioService audioService) {
        this.audioService = audioService;
    }

    @GetMapping("/hub")
    @Operation(summary = "Danh sach danh muc, kenh sach noi cong khai va tap moi goi y")
    public ResponseEntity<ApiResponse<AudioHubResponse>> hub() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(audioService.publicHub()));
    }

    @GetMapping("/channels/{id}")
    @Operation(summary = "Chi tiet kenh sach noi va danh sach tap cong khai (da loc tap bi an)")
    public ResponseEntity<ApiResponse<AudioChannelDetailResponse>> channelDetail(@PathVariable String id) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(audioService.publicChannelDetail(id)));
    }

    @GetMapping("/episodes")
    @Operation(summary = "Danh sach tap audio da loai trung va phan trang, ho tro tim kiem, loc va sap xep")
    public ResponseEntity<ApiResponse<AudioEpisodesPageResponse>> episodes(
            @RequestParam(required = false) String q,
            @RequestParam(required = false) String categoryId,
            @RequestParam(required = false) String channelId,
            @RequestParam(defaultValue = "latest") String sort,
            @RequestParam(defaultValue = "1") int page,
            @RequestParam(defaultValue = "36") int limit
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(audioService.publicEpisodes(q, categoryId, channelId, sort, page, limit)));
    }

    public ResponseEntity<ApiResponse<AudioEpisodesPageResponse>> episodes(
            String q,
            String categoryId,
            String channelId,
            int page,
            int limit
    ) {
        return episodes(q, categoryId, channelId, "latest", page, limit);
    }

    @PostMapping("/episodes/{id}/play")
    @Operation(summary = "Ghi nhan mot luot nghe cho tap Audio va tra ve tong luot nghe moi")
    public ResponseEntity<ApiResponse<AudioPlayResponse>> recordPlay(@PathVariable String id) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(audioService.recordEpisodePlay(id)));
    }

    @GetMapping("/stream")
    @Operation(summary = "Proxy phat luong audio ho tro HTTP Range va kiem tra chong SSRF")
    public void streamAudio(
            @RequestParam String url,
            @RequestHeader(value = HttpHeaders.RANGE, required = false) String rangeHeader,
            HttpServletResponse response
    ) throws IOException {
        URI targetUri = OutboundUrlGuard.requirePublicHttpUrl(url);
        String safeRange = sanitizeRangeHeader(rangeHeader);
        if (rangeHeader != null && !rangeHeader.isBlank() && safeRange == null) {
            response.setHeader("X-Content-Type-Options", "nosniff");
            response.sendError(HttpServletResponse.SC_REQUESTED_RANGE_NOT_SATISFIABLE, "Header Range không hợp lệ.");
            return;
        }

        try {
            HttpResponse<InputStream> upstream = openStreamResponse(targetUri, safeRange);
            try (InputStream body = upstream.body()) {
                int status = upstream.statusCode();
                if (status == 416) {
                    response.setStatus(416);
                    response.setHeader("X-Content-Type-Options", "nosniff");
                    upstream.headers().firstValue(HttpHeaders.CONTENT_RANGE)
                            .ifPresent(cr -> response.setHeader(HttpHeaders.CONTENT_RANGE, cr));
                    return;
                }
                if (status < 200 || status >= 300) {
                    response.sendError(502, "Không tải được luồng audio từ nguồn ngoài.");
                    return;
                }

                String contentType = upstream.headers().firstValue(HttpHeaders.CONTENT_TYPE)
                        .orElse("audio/mpeg");
                if (isBlockedContentType(contentType)) {
                    response.setHeader("X-Content-Type-Options", "nosniff");
                    response.sendError(HttpServletResponse.SC_UNSUPPORTED_MEDIA_TYPE,
                            "Nguồn ngoài không trả về định dạng âm thanh hợp lệ.");
                    return;
                }

                response.setStatus(status == 206 ? 206 : 200);
                response.setContentType(contentType);
                response.setHeader(HttpHeaders.CACHE_CONTROL, "no-store");
                response.setHeader("X-Content-Type-Options", "nosniff");
                response.setHeader(HttpHeaders.ACCEPT_RANGES,
                        upstream.headers().firstValue(HttpHeaders.ACCEPT_RANGES).orElse("bytes"));

                Optional<String> contentRange = upstream.headers().firstValue(HttpHeaders.CONTENT_RANGE);
                contentRange.ifPresent(cr -> response.setHeader(HttpHeaders.CONTENT_RANGE, cr));

                Optional<String> contentLength = upstream.headers().firstValue(HttpHeaders.CONTENT_LENGTH);
                contentLength.ifPresent(cl -> response.setHeader(HttpHeaders.CONTENT_LENGTH, cl));

                if (body != null) {
                    OutputStream out = response.getOutputStream();
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = body.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                    }
                    out.flush();
                }
            }
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            if (!response.isCommitted()) {
                response.sendError(502, "Kết nối luồng audio bị gián đoạn.");
            }
        } catch (IOException ex) {
            // Client tua hoac dong trinh phat giua chung la binh thuong
            log.debug("Ngat ket noi luong audio: {}", ex.getMessage());
            if (!response.isCommitted()) {
                response.sendError(502, "Không thể truyền phát luồng audio.");
            }
        }
    }

    protected HttpResponse<InputStream> openStreamResponse(URI targetUri, String safeRange)
            throws IOException, InterruptedException {
        return sendAudioFollowingSafeRedirects(targetUri, safeRange, MAX_REDIRECTS);
    }

    private static HttpResponse<InputStream> sendAudioFollowingSafeRedirects(
            URI uri, String safeRange, int hopsLeft) throws IOException, InterruptedException {
        HttpRequest.Builder builder = HttpRequest.newBuilder(uri)
                .timeout(STREAM_READ_TIMEOUT)
                .header(HttpHeaders.USER_AGENT, STREAM_USER_AGENT)
                .header(HttpHeaders.ACCEPT, "audio/*, application/octet-stream;q=0.9, */*;q=0.5")
                .GET();
        if (safeRange != null) {
            builder.header(HttpHeaders.RANGE, safeRange);
        }
        HttpResponse<InputStream> resp = STREAM_HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream());
        int code = resp.statusCode();
        if (hopsLeft > 0 && code >= 300 && code < 400) {
            resp.body().close();
            String location = resp.headers().firstValue("Location").orElse(null);
            if (location != null && !location.isBlank()) {
                URI nextUri = OutboundUrlGuard.requirePublicHttpUrl(uri.resolve(location.trim()).toString());
                return sendAudioFollowingSafeRedirects(nextUri, safeRange, hopsLeft - 1);
            }
        }
        return resp;
    }

    static String sanitizeRangeHeader(String rangeHeader) {
        if (rangeHeader == null || rangeHeader.isBlank()) {
            return null;
        }
        String clean = rangeHeader.trim();
        if (clean.indexOf('\r') >= 0 || clean.indexOf('\n') >= 0 || clean.length() > 128) {
            return null;
        }
        if (!VALID_RANGE_PATTERN.matcher(clean).matches()) {
            return null;
        }
        // Bat buoc moi khoang range phai co it nhat mot chu so (tranh 'bytes=-')
        String spec = clean.substring("bytes=".length());
        for (String part : spec.split(",")) {
            String trimmedPart = part.trim();
            if ("-".equals(trimmedPart) || trimmedPart.isEmpty()) {
                return null;
            }
        }
        return clean;
    }

    static boolean isBlockedContentType(String contentType) {
        if (contentType == null) {
            return false;
        }
        String lower = contentType.toLowerCase(Locale.ROOT);
        int semi = lower.indexOf(';');
        String mediaType = (semi >= 0 ? lower.substring(0, semi) : lower).trim();
        return mediaType.contains("text/html")
                || mediaType.contains("application/xhtml")
                || mediaType.contains("javascript")
                || mediaType.contains("ecmascript")
                || mediaType.contains("image/svg+xml")
                || mediaType.contains("text/xml")
                || mediaType.contains("application/xml");
    }
}
