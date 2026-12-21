package com.rapphim.warehouse.adult.discovery;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.gate.AdultGateService;
import com.rapphim.warehouse.adult.gate.SelfDeclaredAgeVerificationProvider;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultEpisodeRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.ViewerAuthService;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.io.InputStreamResource;
import org.springframework.core.io.Resource;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.StreamingResponseBody;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.PushbackInputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.resolveSafeFallbackPath;

/**
 * Cap token phat HLS ngan han (5 phut, HMAC-SHA256) va proxy noi dung HLS/segment/poster
 * tu R2 ma khong de lo duong dan goc {@code adult-private}.
 */
@Service
public class AdultPlaybackService {

    public static final int STREAM_TOKEN_TTL_SEC = 300;
    private static final int MAX_M3U8_BYTES = 2 * 1024 * 1024;
    private static final int MAX_SEGMENT_BYTES = 25 * 1024 * 1024;
    private static final int STREAM_BUFFER_BYTES = 64 * 1024;
    private static final HttpClient STREAM_HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private static final HexFormat HEX = HexFormat.of();
    private static final Pattern SAFE_ASSET_PATH = Pattern.compile("^[a-zA-Z0-9._/-]{1,400}$");
    private static final Pattern SAFE_LOCAL_FILENAME = Pattern.compile("^[a-zA-Z0-9._-]+$");
    private static final String LOCAL_STREAM_PREFIX = "/api/v1/adult/stream/local/";
    private static final Set<String> ALLOWED_ASSET_EXTS = Set.of(
            "m3u8", "ts", "m4s", "jpg", "jpeg", "png", "webp", "mp4", "mov", "webm", "mkv", "key"
    );

    private final AdultWarehouseStore store;
    private final AdultSettingsService settingsService;
    private final R2S3Client r2Client;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<AdultGateService> adultGateProvider;
    private final byte[] hmacKey;

    public AdultPlaybackService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            R2S3Client r2Client,
            AdultProperties adultProperties,
            AdminProperties adminProperties
    ) {
        this(store, settingsService, r2Client, adultProperties, adminProperties, null, null);
    }

    @Autowired
    public AdultPlaybackService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            R2S3Client r2Client,
            AdultProperties adultProperties,
            AdminProperties adminProperties,
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            ObjectProvider<AdultGateService> adultGateProvider
    ) {
        this.store = store;
        this.settingsService = settingsService;
        this.r2Client = r2Client;
        this.viewerAuthProvider = viewerAuthProvider;
        this.adultGateProvider = adultGateProvider;
        this.hmacKey = resolveStreamHmacKey(adultProperties, adminProperties);
    }

    public record PlaybackEpisodeView(String slug, String name, String streamUrl) {}

    public record PlaybackInfoView(
            long videoId,
            String slug,
            String streamToken,
            int expiresInSec,
            String hlsUrl,
            String previewUrl,
            String posterUrl,
            int durationSec,
            String orientation,
            String streamUrl,
            String currentEpisodeSlug,
            List<PlaybackEpisodeView> episodes
    ) {
        public PlaybackInfoView {
            episodes = episodes == null ? List.of() : List.copyOf(episodes);
        }

        public PlaybackInfoView(
                long videoId,
                String slug,
                String streamToken,
                int expiresInSec,
                String hlsUrl,
                String previewUrl,
                String posterUrl,
                int durationSec,
                String orientation
        ) {
            this(videoId, slug, streamToken, expiresInSec, hlsUrl, previewUrl, posterUrl,
                    durationSec, orientation, hlsUrl, "", List.of());
        }
    }

    public record VerifiedStreamToken(long videoId, String userId, String mode, long expiresAtEpochSec) {}

    public record StreamAssetResult(byte[] bytes, String contentType, String redirectUrl) {}

    public record StreamedAssetResult(
            byte[] bytes,
            Path filePath,
            StreamingResponseBody streamBody,
            Resource streamResource,
            long contentLength,
            String contentType,
            String redirectUrl
    ) {
        public StreamedAssetResult(
                byte[] bytes,
                Path filePath,
                StreamingResponseBody streamBody,
                long contentLength,
                String contentType,
                String redirectUrl
        ) {
            this(bytes, filePath, streamBody, null, contentLength, contentType, redirectUrl);
        }
    }

    public record LocalMediaResult(Path filePath, String contentType) {}

    private record StreamContext(
            String assetPath,
            AdultVideoRecord video,
            String prefix,
            String objectKey,
            R2Config r2Cfg
    ) {}

    public PlaybackInfoView getPlaybackInfo(String slug, String userId) {
        return getPlaybackInfo(slug, userId, null);
    }

    public PlaybackInfoView getPlaybackInfo(String slug, String userId, String epSlug) {
        AdultVideoRecord video = store.findVideoBySlug(slug)
                .filter(v -> "PUBLISHED".equalsIgnoreCase(v.status()))
                .filter(v -> isVideoTypeEnabled(v.type(), settingsService.getSettings()))
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));
        if ("PRIVATE_AGE_18".equalsIgnoreCase(video.visibility())) {
            requireAge18Verified(userId);
        }

        String token = mintStreamToken(video.id(), userId, "user", STREAM_TOKEN_TTL_SEC);
        String base = "/api/v1/adult/stream/" + token + "/";
        String prefix = resolvePrefix(video, false);

        List<PlaybackEpisodeView> episodeViews = video.episodes().stream()
                .map(ep -> new PlaybackEpisodeView(
                        ep.slug(),
                        ep.name(),
                        resolveStreamUrlForTarget(base, token, prefix, ep.hlsUrl())
                ))
                .toList();

        String currentEpisodeSlug;
        String hlsUrl;
        if (!episodeViews.isEmpty()) {
            PlaybackEpisodeView selected = episodeViews.get(0);
            if (hasText(epSlug)) {
                String wanted = epSlug.trim();
                for (PlaybackEpisodeView ev : episodeViews) {
                    if (ev.slug().equalsIgnoreCase(wanted)) {
                        selected = ev;
                        break;
                    }
                }
            }
            currentEpisodeSlug = selected.slug();
            hlsUrl = selected.streamUrl();
        } else {
            currentEpisodeSlug = hasText(epSlug) ? epSlug.trim() : "";
            hlsUrl = resolveStreamUrlForTarget(base, token, prefix, video.hlsMasterUrl());
        }

        String previewStatus = hasText(video.previewStatus()) ? video.previewStatus().trim().toUpperCase(Locale.ROOT) : "";
        boolean previewReady = hasText(video.previewUrl())
                && !"QUEUED".equals(previewStatus)
                && !"PROCESSING".equals(previewStatus)
                && !"FAILED".equals(previewStatus);
        String previewUrl;
        if (!previewReady) {
            previewUrl = "";
        } else {
            String rawPreview = video.previewUrl().trim();
            if (rawPreview.startsWith(LOCAL_STREAM_PREFIX)) {
                previewUrl = rawPreview + "?token=" + token;
            } else if (isExternalAssetOutsidePrefix(rawPreview, prefix)) {
                previewUrl = rawPreview;
            } else {
                previewUrl = base + "preview.mp4";
            }
        }
        String posterUrl;
        if (hasText(video.posterUrl()) && video.posterUrl().trim().startsWith(LOCAL_STREAM_PREFIX)) {
            posterUrl = video.posterUrl().trim() + "?token=" + token;
        } else if (hasText(video.posterUrl()) && isExternalAssetOutsidePrefix(video.posterUrl(), prefix)) {
            posterUrl = video.posterUrl().trim();
        } else {
            posterUrl = (hasText(video.posterUrl()) || hasText(video.publicHlsPrefix()))
                    ? base + "poster.jpg"
                    : "";
        }

        return new PlaybackInfoView(
                video.id(),
                video.slug(),
                token,
                STREAM_TOKEN_TTL_SEC,
                hlsUrl,
                previewUrl,
                posterUrl,
                video.durationSec(),
                video.orientation(),
                hlsUrl,
                currentEpisodeSlug,
                episodeViews
        );
    }

    public String mintStreamToken(long videoId, String userId, String mode, int ttlSec) {
        int safeTtl = Math.max(10, Math.min(3600, ttlSec));
        String cleanUser = hasText(userId) ? userId.trim() : "viewer";
        String cleanMode = "admin_review".equalsIgnoreCase(mode) ? "admin_review" : "user";
        long exp = Instant.now().getEpochSecond() + safeTtl;
        String rawPayload = videoId + "|" + cleanUser + "|" + cleanMode + "|" + exp;
        String payloadB64 = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(rawPayload.getBytes(StandardCharsets.UTF_8));
        String sigHex = HEX.formatHex(hmacSha256(("s1." + payloadB64).getBytes(StandardCharsets.UTF_8)));
        return "s1." + payloadB64 + "." + sigHex;
    }

    public VerifiedStreamToken verifyStreamToken(String token) {
        if (!hasText(token)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "INVALID_STREAM_TOKEN",
                    "Thiếu token phát video hợp lệ.");
        }
        String[] parts = token.trim().split("\\.", -1);
        if (parts.length != 3 || !"s1".equals(parts[0]) || parts[2].length() != 64) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "INVALID_STREAM_TOKEN",
                    "Token phát video không hợp lệ.");
        }

        byte[] providedSig;
        try {
            providedSig = HEX.parseHex(parts[2]);
        } catch (IllegalArgumentException ex) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "INVALID_STREAM_TOKEN",
                    "Chữ ký token phát video không hợp lệ.");
        }

        byte[] expectedSig = hmacSha256((parts[0] + "." + parts[1]).getBytes(StandardCharsets.UTF_8));
        if (!MessageDigest.isEqual(providedSig, expectedSig)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "INVALID_STREAM_TOKEN",
                    "Token phát video đã bị thay đổi hoặc sai chữ ký.");
        }

        String decoded;
        try {
            decoded = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
        } catch (IllegalArgumentException ex) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "INVALID_STREAM_TOKEN",
                    "Dữ liệu token phát video không hợp lệ.");
        }

        String[] fields = decoded.split("\\|", -1);
        if (fields.length != 4) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "INVALID_STREAM_TOKEN",
                    "Cấu trúc token phát video không hợp lệ.");
        }

        long videoId;
        long exp;
        try {
            videoId = Long.parseLong(fields[0]);
            exp = Long.parseLong(fields[3]);
        } catch (NumberFormatException ex) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "INVALID_STREAM_TOKEN",
                    "Token phát video không hợp lệ.");
        }

        if (Instant.now().getEpochSecond() > exp) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "STREAM_TOKEN_EXPIRED",
                    "Liên kết phát video đã hết hạn (5 phút). Vui lòng tải lại luồng phát.");
        }

        return new VerifiedStreamToken(videoId, fields[1], fields[2], exp);
    }

    public StreamAssetResult serveStreamAsset(String streamToken, String rawAssetPath) {
        StreamContext ctx = resolveStreamContext(streamToken, rawAssetPath);
        String assetPath = ctx.assetPath();
        AdultVideoRecord video = ctx.video();
        String prefix = ctx.prefix();
        String objectKey = ctx.objectKey();
        R2Config r2Cfg = ctx.r2Cfg();

        if (r2Cfg.isConfigured()) {
            try {
                if (isPlaylist(assetPath)) {
                    byte[] rawBytes = fetchR2BytesOrThrow(r2Cfg, objectKey, MAX_M3U8_BYTES);
                    String rewritten = rewriteM3u8Playlist(
                            new String(rawBytes, StandardCharsets.UTF_8), streamToken, assetPath);
                    return new StreamAssetResult(rewritten.getBytes(StandardCharsets.UTF_8),
                            "application/vnd.apple.mpegurl", null);
                }
                if (isLargeMp4(assetPath)) {
                    String presigned = r2Client.presignGetObject(r2Cfg, objectKey, STREAM_TOKEN_TTL_SEC);
                    return new StreamAssetResult(null, "video/mp4", presigned);
                }
                byte[] bytes = fetchR2BytesOrThrow(r2Cfg, objectKey, MAX_SEGMENT_BYTES);
                return new StreamAssetResult(bytes, resolveContentType(assetPath, bytes), null);
            } catch (ResourceNotFoundException r2NotFound) {
                StreamAssetResult localHit = tryServeLocalMediaForStreamAsset(video, assetPath);
                if (localHit != null) {
                    return localHit;
                }
                throw r2NotFound;
            }
        }

        // Che do cuc bo khi chua cau hinh R2: doc thu muc du phong hoac tra playlist mau hop le
        Path fallbackDir = store.dataDir().resolve("adult-stream-fallback");
        if (hasText(objectKey)) {
            Path fallbackFile = resolveSafeFallbackPath(fallbackDir, objectKey);
            if (Files.isRegularFile(fallbackFile)) {
                try {
                    long size = Files.size(fallbackFile);
                    long maxBytes = isPlaylist(assetPath) ? MAX_M3U8_BYTES : MAX_SEGMENT_BYTES;
                    if (size > maxBytes) {
                        throw new IllegalStateException("Tệp stream cục bộ vượt quá giới hạn kích thước.");
                    }
                    byte[] bytes = Files.readAllBytes(fallbackFile);
                    if (isPlaylist(assetPath)) {
                        String rewritten = rewriteM3u8Playlist(
                                new String(bytes, StandardCharsets.UTF_8), streamToken, assetPath);
                        return new StreamAssetResult(rewritten.getBytes(StandardCharsets.UTF_8),
                                "application/vnd.apple.mpegurl", null);
                    }
                    return new StreamAssetResult(bytes, resolveContentType(assetPath, bytes), null);
                } catch (IOException ex) {
                    throw new IllegalStateException("Không đọc được tệp stream cục bộ.", ex);
                }
            }
        }

        StreamAssetResult localHit = tryServeLocalMediaForStreamAsset(video, assetPath);
        if (localHit != null) {
            return localHit;
        }

        if ("index.m3u8".equalsIgnoreCase(assetPath) && (hasText(prefix) || hasText(video.hlsMasterUrl()))) {
            byte[] sampleBytes = buildSampleM3u8Bytes(streamToken, assetPath);
            return new StreamAssetResult(sampleBytes, "application/vnd.apple.mpegurl", null);
        }

        throw new ResourceNotFoundException("ASSET_NOT_FOUND", "Không tìm thấy tệp phát video.");
    }

    /**
     * Phuc vu stream dang luong (tranh nap 25MB byte[] vao JVM heap) cho controller.
     */
    public StreamedAssetResult streamAsset(String streamToken, String rawAssetPath) {
        StreamContext ctx = resolveStreamContext(streamToken, rawAssetPath);
        String assetPath = ctx.assetPath();
        AdultVideoRecord video = ctx.video();
        String prefix = ctx.prefix();
        String objectKey = ctx.objectKey();
        R2Config r2Cfg = ctx.r2Cfg();

        if (r2Cfg.isConfigured()) {
            try {
                if (isPlaylist(assetPath)) {
                    byte[] rawBytes = fetchR2BytesOrThrow(r2Cfg, objectKey, MAX_M3U8_BYTES);
                    byte[] rewritten = rewriteM3u8Playlist(
                            new String(rawBytes, StandardCharsets.UTF_8), streamToken, assetPath)
                            .getBytes(StandardCharsets.UTF_8);
                    return new StreamedAssetResult(
                            rewritten, null, null, rewritten.length, "application/vnd.apple.mpegurl", null);
                }
                if (isLargeMp4(assetPath)) {
                    String presigned = r2Client.presignGetObject(r2Cfg, objectKey, STREAM_TOKEN_TTL_SEC);
                    return new StreamedAssetResult(null, null, null, -1L, "video/mp4", presigned);
                }
                return streamR2Segment(r2Cfg, objectKey, assetPath);
            } catch (ResourceNotFoundException r2NotFound) {
                StreamedAssetResult localHit = tryServeLocalMediaStream(video, assetPath);
                if (localHit != null) {
                    return localHit;
                }
                throw r2NotFound;
            }
        }

        Path fallbackDir = store.dataDir().resolve("adult-stream-fallback");
        if (hasText(objectKey)) {
            Path fallbackFile = resolveSafeFallbackPath(fallbackDir, objectKey);
            if (Files.isRegularFile(fallbackFile)) {
                try {
                    long size = Files.size(fallbackFile);
                    long maxBytes = isPlaylist(assetPath) ? MAX_M3U8_BYTES : MAX_SEGMENT_BYTES;
                    if (size > maxBytes) {
                        throw new IllegalStateException("Tệp stream cục bộ vượt quá giới hạn kích thước.");
                    }
                    if (isPlaylist(assetPath)) {
                        String raw = Files.readString(fallbackFile, StandardCharsets.UTF_8);
                        byte[] rewritten = rewriteM3u8Playlist(raw, streamToken, assetPath)
                                .getBytes(StandardCharsets.UTF_8);
                        return new StreamedAssetResult(
                                rewritten, null, null, rewritten.length, "application/vnd.apple.mpegurl", null);
                    }
                    String ct = resolveContentTypeForFile(assetPath, fallbackFile);
                    return new StreamedAssetResult(null, fallbackFile, null, size, ct, null);
                } catch (IOException ex) {
                    throw new IllegalStateException("Không đọc được tệp stream cục bộ.", ex);
                }
            }
        }

        StreamedAssetResult localHit = tryServeLocalMediaStream(video, assetPath);
        if (localHit != null) {
            return localHit;
        }

        if ("index.m3u8".equalsIgnoreCase(assetPath) && (hasText(prefix) || hasText(video.hlsMasterUrl()))) {
            byte[] sampleBytes = buildSampleM3u8Bytes(streamToken, assetPath);
            return new StreamedAssetResult(
                    sampleBytes, null, null, sampleBytes.length, "application/vnd.apple.mpegurl", null);
        }

        throw new ResourceNotFoundException("ASSET_NOT_FOUND", "Không tìm thấy tệp phát video.");
    }

    private StreamContext resolveStreamContext(String streamToken, String rawAssetPath) {
        VerifiedStreamToken verified = verifyStreamToken(streamToken);
        String assetPath = sanitizeAssetPath(rawAssetPath);

        AdultVideoRecord video = store.findVideoById(verified.videoId())
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));

        boolean isAdminReview = "admin_review".equals(verified.mode());
        if (isAdminReview) {
            if (!"PENDING_REVIEW".equalsIgnoreCase(video.status())
                    && !"PROCESSING".equalsIgnoreCase(video.status())
                    && !"PUBLISHED".equalsIgnoreCase(video.status())) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "VIDEO_UNAVAILABLE",
                        "Video này không còn khả dụng để xem duyệt.");
            }
        } else {
            if (!"PUBLISHED".equalsIgnoreCase(video.status())
                    || !isVideoTypeEnabled(video.type(), settingsService.getSettings())) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "VIDEO_UNAVAILABLE",
                        "Video chưa được xuất bản hoặc đang tạm ẩn.");
            }
            if ("PRIVATE_AGE_18".equalsIgnoreCase(video.visibility())) {
                requireAge18Verified(verified.userId());
            }
        }

        String prefix = resolvePrefix(video, isAdminReview);
        String objectKey = resolveObjectKey(video, prefix, assetPath, isAdminReview);
        return new StreamContext(assetPath, video, prefix, objectKey, r2Client.resolveConfig());
    }

    private static byte[] buildSampleM3u8Bytes(String streamToken, String assetPath) {
        String sampleM3u8 = """
                #EXTM3U
                #EXT-X-VERSION:3
                #EXT-X-TARGETDURATION:2
                #EXTINF:2.0,
                seg_000.jpg
                #EXT-X-ENDLIST
                """;
        return rewriteM3u8Playlist(sampleM3u8, streamToken, assetPath).getBytes(StandardCharsets.UTF_8);
    }

    private StreamedAssetResult streamR2Segment(R2Config r2Cfg, String objectKey, String assetPath) {
        if (!hasText(objectKey)) {
            throw new ResourceNotFoundException("ASSET_NOT_FOUND", "Không tìm thấy đường dẫn tệp phát.");
        }
        String presigned = r2Client.presignGetObject(r2Cfg, objectKey, STREAM_TOKEN_TTL_SEC);
        if (!hasText(presigned)) {
            // Du phong khi mock R2S3Client trong test khong stub presignGetObject
            byte[] bytes = fetchR2BytesOrThrow(r2Cfg, objectKey, MAX_SEGMENT_BYTES);
            return new StreamedAssetResult(
                    bytes, null, null, bytes.length, resolveContentType(assetPath, bytes), null);
        }
        HttpRequest req = HttpRequest.newBuilder(URI.create(presigned))
                .timeout(Duration.ofSeconds(30))
                .GET()
                .build();
        HttpResponse<InputStream> resp;
        try {
            resp = STREAM_HTTP.send(req, HttpResponse.BodyHandlers.ofInputStream());
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Đã hủy luồng tải tệp phát video.", ex);
        } catch (IOException ex) {
            throw new IllegalStateException("Không kết nối được Cloudflare R2: " + ex.getMessage(), ex);
        }

        int code = resp.statusCode();
        if (code == 404) {
            closeQuietly(resp.body());
            throw new ResourceNotFoundException("ASSET_NOT_FOUND", "Không tìm thấy tệp phát video trên kho lưu trữ.");
        }
        if (code == 401 || code == 403) {
            closeQuietly(resp.body());
            throw new IllegalStateException("Cloudflare R2 từ chối xác thực (HTTP " + code + ").");
        }
        if (code < 200 || code >= 300) {
            closeQuietly(resp.body());
            throw new IllegalStateException("Cloudflare R2 trả về lỗi HTTP " + code + ".");
        }

        long contentLength = resp.headers().firstValueAsLong("Content-Length").orElse(-1L);
        if (contentLength > MAX_SEGMENT_BYTES) {
            closeQuietly(resp.body());
            throw new IllegalStateException("Tệp phát vượt quá giới hạn " + MAX_SEGMENT_BYTES + " bytes.");
        }

        InputStream rawStream = resp.body();
        if (rawStream == null) {
            return new StreamedAssetResult(
                    new byte[0], null, null, 0L, resolveContentType(assetPath, null), null);
        }

        PushbackInputStream pushback = new PushbackInputStream(rawStream, 1);
        byte[] firstByte = null;
        try {
            int b = pushback.read();
            if (b != -1) {
                pushback.unread(b);
                firstByte = new byte[]{(byte) b};
            }
        } catch (IOException ex) {
            closeQuietly(pushback);
            throw new IllegalStateException("Lỗi đọc luồng phát từ R2: " + ex.getMessage(), ex);
        }
        String contentType = resolveContentType(assetPath, firstByte);
        InputStream bounded = new FilterInputStream(pushback) {
            private long total;

            @Override
            public int read() throws IOException {
                int b = super.read();
                if (b != -1 && ++total > MAX_SEGMENT_BYTES) {
                    throw new IOException("Tep phat vuot qua gioi han " + MAX_SEGMENT_BYTES + " bytes.");
                }
                return b;
            }

            @Override
            public int read(byte[] b, int off, int len) throws IOException {
                int n = super.read(b, off, len);
                if (n > 0) {
                    total += n;
                    if (total > MAX_SEGMENT_BYTES) {
                        throw new IOException("Tep phat vuot qua gioi han " + MAX_SEGMENT_BYTES + " bytes.");
                    }
                }
                return n;
            }
        };
        StreamingResponseBody body = out -> {
            byte[] buf = new byte[STREAM_BUFFER_BYTES];
            try (InputStream stream = bounded) {
                int n;
                while ((n = stream.read(buf)) != -1) {
                    out.write(buf, 0, n);
                }
            }
        };
        Resource streamResource = new InputStreamResource(bounded) {
            @Override
            public long contentLength() throws IOException {
                if (contentLength >= 0) {
                    return contentLength;
                }
                throw new IOException("Chua ro Content-Length cua luong R2.");
            }
        };
        return new StreamedAssetResult(null, null, body, streamResource, contentLength, contentType, null);
    }

    /**
     * Phuc vu tep video/poster cuc bo du phong tai {@code /api/v1/adult/stream/local/{videoId}/{filename}}.
     * Bat buoc xac thuc bang {@code streamToken} hop le hoac quy tac cong 18+ (viewer token + gate cookie/header).
     */
    public LocalMediaResult serveLocalMedia(
            long videoId,
            String rawFilename,
            String streamToken,
            HttpServletRequest request
    ) {
        String filename = validateLocalFilename(rawFilename);
        boolean isAdminReview = authorizeLocalAccess(videoId, streamToken, request);

        AdultVideoRecord video = store.findVideoById(videoId)
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));
        ensureVideoPlayable(video, isAdminReview);
        if (!isAdminReview && "PRIVATE_AGE_18".equalsIgnoreCase(video.visibility())) {
            if (hasText(streamToken)) {
                requireAge18Verified(verifyStreamToken(streamToken).userId());
            } else {
                ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
                String viewerToken = request != null ? request.getHeader("X-Viewer-Token") : null;
                String uid = viewerAuth != null ? viewerAuth.resolveUserIdIfValid(viewerToken) : null;
                requireAge18Verified(uid);
            }
        }

        Path target = resolveLocalMediaFile(videoId, filename);
        if (!Files.isRegularFile(target)) {
            throw new ResourceNotFoundException("ASSET_NOT_FOUND", "Không tìm thấy tệp phát video cục bộ.");
        }
        return new LocalMediaResult(target, resolveContentType(filename, null));
    }

    public static String rewriteM3u8Playlist(String rawM3u8, String streamToken, String currentAssetPath) {
        if (rawM3u8 == null) {
            return "";
        }
        String parentDir = "";
        int lastSlash = currentAssetPath.lastIndexOf('/');
        if (lastSlash > 0) {
            parentDir = currentAssetPath.substring(0, lastSlash + 1);
        }

        String[] lines = rawM3u8.split("\\r?\\n", -1);
        StringBuilder out = new StringBuilder(rawM3u8.length() * 2);
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            String trimmed = line.trim();
            if (trimmed.isEmpty() || trimmed.startsWith("#")) {
                out.append(line);
            } else {
                String cleanSeg = trimmed;
                while (cleanSeg.startsWith("./")) {
                    cleanSeg = cleanSeg.substring(2);
                }
                while (cleanSeg.startsWith("/")) {
                    cleanSeg = cleanSeg.substring(1);
                }
                if (cleanSeg.startsWith("http://") || cleanSeg.startsWith("https://")) {
                    int idx = cleanSeg.lastIndexOf('/');
                    cleanSeg = idx >= 0 && idx < cleanSeg.length() - 1 ? cleanSeg.substring(idx + 1) : cleanSeg;
                }
                String resolved = cleanSeg.contains("/") ? cleanSeg : parentDir + cleanSeg;
                out.append("/api/v1/adult/stream/").append(streamToken).append("/").append(resolved);
            }
            if (i < lines.length - 1) {
                out.append('\n');
            }
        }
        return out.toString();
    }

    public static boolean isVideoTypeEnabled(String type, AdultSettings settings) {
        if (settings == null || !hasText(type)) {
            return false;
        }
        return switch (type.trim().toUpperCase(Locale.ROOT)) {
            case "REELS" -> settings.reelsEnabled();
            case "MOVIE_18" -> settings.moviesEnabled();
            case "HENTAI" -> settings.hentaiEnabled();
            default -> false;
        };
    }

    private byte[] fetchR2BytesOrThrow(R2Config cfg, String key, int maxBytes) {
        if (!hasText(key)) {
            throw new ResourceNotFoundException("ASSET_NOT_FOUND", "Không tìm thấy đường dẫn tệp phát.");
        }
        try {
            return r2Client.getObjectBytes(cfg, key, maxBytes);
        } catch (IllegalStateException ex) {
            if (ex.getMessage() != null && ex.getMessage().contains("404")) {
                throw new ResourceNotFoundException("ASSET_NOT_FOUND", "Không tìm thấy tệp phát video trên kho lưu trữ.");
            }
            throw ex;
        }
    }

    private static String resolvePrefix(AdultVideoRecord video, boolean isAdminReview) {
        String raw = isAdminReview && hasText(video.privateHlsPrefix())
                ? video.privateHlsPrefix()
                : video.publicHlsPrefix();
        if (!hasText(raw)) {
            return "";
        }
        String trimmed = raw.trim();
        return trimmed.endsWith("/") ? trimmed : trimmed + "/";
    }

    private static String resolveStreamUrlForTarget(String base, String token, String prefix, String rawTargetUrl) {
        if (hasText(rawTargetUrl) && rawTargetUrl.trim().startsWith(LOCAL_STREAM_PREFIX)) {
            return rawTargetUrl.trim() + "?token=" + token;
        }
        String relAsset = extractRelativeAssetPath(rawTargetUrl, prefix);
        if (hasText(relAsset)) {
            return base + relAsset;
        }
        return base + "index.m3u8";
    }

    private static String extractRelativeAssetPath(String rawUrl, String prefix) {
        if (!hasText(rawUrl)) {
            return "";
        }
        String path = extractPathWithoutLeadingSlash(rawUrl.trim());
        if (hasText(prefix) && path.startsWith(prefix)) {
            String rel = path.substring(prefix.length());
            while (rel.startsWith("/")) {
                rel = rel.substring(1);
            }
            return rel;
        }
        if (!rawUrl.trim().startsWith("http://") && !rawUrl.trim().startsWith("https://")
                && !rawUrl.trim().startsWith("/") && !path.isEmpty() && !path.contains("..")) {
            return path;
        }
        return "";
    }

    private static boolean isExternalAssetOutsidePrefix(String rawUrl, String prefix) {
        String trimmed = rawUrl.trim();
        if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://")) {
            return false;
        }
        String path = extractPathWithoutLeadingSlash(trimmed);
        return !hasText(prefix) || !path.startsWith(prefix);
    }

    private static String extractPathWithoutLeadingSlash(String rawUrl) {
        String candidate = rawUrl;
        if (candidate.startsWith("http://") || candidate.startsWith("https://")) {
            try {
                String uriPath = URI.create(candidate).getPath();
                candidate = uriPath != null ? uriPath : "";
            } catch (IllegalArgumentException ex) {
                return "";
            }
        }
        while (candidate.startsWith("/")) {
            candidate = candidate.substring(1);
        }
        return candidate;
    }

    private static String resolveObjectKey(
            AdultVideoRecord video, String prefix, String assetPath, boolean isAdminReview) {
        String low = assetPath.toLowerCase(Locale.ROOT);
        if (low.startsWith("poster.") && hasText(video.posterUrl())) {
            String trimmed = video.posterUrl().trim();
            if (!trimmed.startsWith("http://") && !trimmed.startsWith("https://") && !trimmed.startsWith("/")) {
                if (!isAdminReview && trimmed.startsWith("adult-private/")) {
                    return prefix + assetPath;
                }
                return trimmed.contains("/") ? trimmed : prefix + trimmed;
            }
            String urlPath = extractPathWithoutLeadingSlash(trimmed);
            if (hasText(prefix) && urlPath.startsWith(prefix)) {
                return urlPath;
            }
        }
        if (low.startsWith("preview.") && hasText(video.previewUrl())
                && !video.previewUrl().startsWith("http://")
                && !video.previewUrl().startsWith("https://")
                && !video.previewUrl().trim().startsWith("/")) {
            String candidate = video.previewUrl().trim();
            if (!isAdminReview && candidate.startsWith("adult-private/")) {
                return prefix + assetPath;
            }
            return candidate.contains("/") ? candidate : prefix + candidate;
        }
        return prefix + assetPath;
    }

    private static String sanitizeAssetPath(String raw) {
        if (!hasText(raw)) {
            throw new IllegalArgumentException("Thiếu tên tệp tài nguyên cần phát.");
        }
        String clean = raw.trim();
        while (clean.startsWith("/")) {
            clean = clean.substring(1);
        }
        if (clean.contains("..") || clean.contains("\\") || !SAFE_ASSET_PATH.matcher(clean).matches()) {
            throw new IllegalArgumentException("Đường dẫn tệp phát không hợp lệ.");
        }
        int dot = clean.lastIndexOf('.');
        if (dot < 0 || dot == clean.length() - 1) {
            throw new IllegalArgumentException("Định dạng tệp phát không được hỗ trợ.");
        }
        String ext = clean.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (!ALLOWED_ASSET_EXTS.contains(ext)) {
            throw new IllegalArgumentException("Phần mở rộng tệp phát không được phép.");
        }
        return clean;
    }

    private static boolean isPlaylist(String assetPath) {
        return assetPath.toLowerCase(Locale.ROOT).endsWith(".m3u8");
    }

    private static boolean isLargeMp4(String assetPath) {
        return assetPath.toLowerCase(Locale.ROOT).endsWith(".mp4");
    }

    private static String resolveContentType(String assetPath, byte[] bytes) {
        String low = assetPath.toLowerCase(Locale.ROOT);
        String fileName = low.contains("/") ? low.substring(low.lastIndexOf('/') + 1) : low;
        if (low.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
        if (low.endsWith(".ts")) return "video/mp2t";
        if (low.endsWith(".m4s")) return "video/iso.segment";
        if (low.endsWith(".mp4")) return "video/mp4";
        if (low.endsWith(".mov")) return "video/quicktime";
        if (low.endsWith(".webm")) return "video/webm";
        if (low.endsWith(".mkv")) return "video/x-matroska";
        if (low.endsWith(".key")) return "application/octet-stream";
        if (low.endsWith(".png")) return "image/png";
        if (low.endsWith(".webp")) return "image/webp";
        if (low.endsWith(".jpg") || low.endsWith(".jpeg")) {
            boolean isImageAsset = fileName.startsWith("poster") || fileName.startsWith("thumb");
            boolean hasTsSyncByte = bytes != null && bytes.length > 0 && (bytes[0] & 0xFF) == 0x47;
            if (!isImageAsset || hasTsSyncByte) {
                return "video/mp2t";
            }
            return "image/jpeg";
        }
        return "application/octet-stream";
    }

    private byte[] hmacSha256(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(hmacKey, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể ký token phát video.", ex);
        }
    }

    private static byte[] resolveStreamHmacKey(AdultProperties adultProperties, AdminProperties adminProperties) {
        if (adultProperties != null && hasText(adultProperties.gateSecret())) {
            return sha256Bytes("rapphim-adult-stream:" + adultProperties.gateSecret().trim());
        }
        if (adminProperties != null && adminProperties.isConfigured()) {
            return sha256Bytes("rapphim-adult-stream-fallback:" + adminProperties.token());
        }
        byte[] randomKey = new byte[32];
        new SecureRandom().nextBytes(randomKey);
        return randomKey;
    }

    private boolean authorizeLocalAccess(long videoId, String streamToken, HttpServletRequest request) {
        if (hasText(streamToken)) {
            VerifiedStreamToken verified = verifyStreamToken(streamToken);
            if (verified.videoId() != videoId) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "INVALID_STREAM_TOKEN",
                        "Token phát video không khớp với video yêu cầu.");
            }
            return "admin_review".equals(verified.mode());
        }

        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        AdultGateService gateService = adultGateProvider != null ? adultGateProvider.getIfAvailable() : null;
        String viewerToken = request != null ? request.getHeader("X-Viewer-Token") : null;
        String userId = viewerAuth != null ? viewerAuth.resolveUserIdIfValid(viewerToken) : null;
        if (userId == null) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập để truy cập khu vực 18+.");
        }
        if (!settingsService.getSettings().enabled()) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "ADULT_DISABLED",
                    "Khu vực Phim 18+ hiện đang tạm đóng.");
        }
        String gateToken = gateService != null ? gateService.extractGateToken(request) : null;
        if (gateService == null
                || !gateService.verifyGateToken(gateToken, userId)
                || !viewerAuth.isAdultEligible(userId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "ADULT_GATE_REQUIRED",
                    "Vui lòng xác nhận đủ 18 tuổi để tiếp tục.");
        }
        return false;
    }

    private void ensureVideoPlayable(AdultVideoRecord video, boolean isAdminReview) {
        if (isAdminReview) {
            if (!"PENDING_REVIEW".equalsIgnoreCase(video.status())
                    && !"PROCESSING".equalsIgnoreCase(video.status())
                    && !"PUBLISHED".equalsIgnoreCase(video.status())) {
                throw new AdultStatusException(HttpStatus.FORBIDDEN, "VIDEO_UNAVAILABLE",
                        "Video này không còn khả dụng để xem duyệt.");
            }
            return;
        }
        if (!"PUBLISHED".equalsIgnoreCase(video.status())
                || !isVideoTypeEnabled(video.type(), settingsService.getSettings())) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "VIDEO_UNAVAILABLE",
                    "Video chưa được xuất bản hoặc đang tạm ẩn.");
        }
    }

    // Kiem tra tai khoan da dang nhap va khai bao ngay sinh du 18 tuoi voi video PRIVATE_AGE_18
    private void requireAge18Verified(String userId) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "AGE_18_REQUIRED",
                    "Video riêng tư 18+ yêu cầu đăng nhập và xác minh ngày sinh đủ 18 tuổi.");
        }
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (viewerAuth == null) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "AGE_18_REQUIRED",
                    "Không thể xác minh độ tuổi cho video riêng tư 18+.");
        }
        ViewerAuthService.ViewerAccount account = viewerAuth.findAccountById(userId);
        if (account == null || SelfDeclaredAgeVerificationProvider.parseAdultDob(account.dob()) == null) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "AGE_18_REQUIRED",
                    "Video riêng tư 18+ chỉ dành cho tài khoản đã khai báo ngày sinh đủ 18 tuổi.");
        }
    }

    private StreamAssetResult tryServeLocalMediaForStreamAsset(AdultVideoRecord video, String assetPath) {
        LocalMediaResult local = resolveLocalStreamCandidate(video, assetPath);
        if (local == null) {
            return null;
        }
        try {
            byte[] bytes = Files.readAllBytes(local.filePath());
            return new StreamAssetResult(bytes, local.contentType(), null);
        } catch (IOException ex) {
            throw new IllegalStateException("Không đọc được tệp phát video cục bộ.", ex);
        }
    }

    private StreamedAssetResult tryServeLocalMediaStream(AdultVideoRecord video, String assetPath) {
        LocalMediaResult local = resolveLocalStreamCandidate(video, assetPath);
        if (local == null) {
            return null;
        }
        try {
            long size = Files.size(local.filePath());
            return new StreamedAssetResult(null, local.filePath(), null, size, local.contentType(), null);
        } catch (IOException ex) {
            throw new IllegalStateException("Không đọc được tệp phát video cục bộ.", ex);
        }
    }

    private LocalMediaResult resolveLocalStreamCandidate(AdultVideoRecord video, String assetPath) {
        String candidateName = assetPath.contains("/")
                ? assetPath.substring(assetPath.lastIndexOf('/') + 1)
                : assetPath;
        if (!SAFE_LOCAL_FILENAME.matcher(candidateName).matches()) {
            return null;
        }
        Path candidate = resolveLocalMediaFile(video.id(), candidateName);
        if (!Files.isRegularFile(candidate) && "poster.jpg".equalsIgnoreCase(candidateName)
                && hasText(video.posterUrl()) && video.posterUrl().trim().startsWith(LOCAL_STREAM_PREFIX)) {
            String localPrefix = LOCAL_STREAM_PREFIX + video.id() + "/";
            if (video.posterUrl().trim().startsWith(localPrefix)) {
                String actualPosterName = video.posterUrl().trim().substring(localPrefix.length());
                if (SAFE_LOCAL_FILENAME.matcher(actualPosterName).matches()) {
                    candidate = resolveLocalMediaFile(video.id(), actualPosterName);
                    candidateName = actualPosterName;
                }
            }
        }
        if (!Files.isRegularFile(candidate)) {
            return null;
        }
        try {
            long size = Files.size(candidate);
            if (size > MAX_SEGMENT_BYTES) {
                return null;
            }
            return new LocalMediaResult(candidate, resolveContentTypeForFile(candidateName, candidate));
        } catch (IOException ex) {
            throw new IllegalStateException("Không đọc được tệp phát video cục bộ.", ex);
        }
    }

    private static String resolveContentTypeForFile(String assetPath, Path file) throws IOException {
        String low = assetPath.toLowerCase(Locale.ROOT);
        if (low.endsWith(".jpg") || low.endsWith(".jpeg")) {
            try (InputStream in = Files.newInputStream(file)) {
                int first = in.read();
                byte[] header = first == -1 ? null : new byte[]{(byte) first};
                return resolveContentType(assetPath, header);
            }
        }
        return resolveContentType(assetPath, null);
    }

    private static void closeQuietly(InputStream in) {
        if (in != null) {
            try {
                in.close();
            } catch (IOException ignored) {
            }
        }
    }

    private Path resolveLocalMediaFile(long videoId, String filename) {
        Path mediaRoot = store.dataDir().resolve("adult-media").toAbsolutePath().normalize();
        Path videoDir = resolveSafeFallbackPath(mediaRoot, String.valueOf(videoId));
        Path target = resolveSafeFallbackPath(videoDir, filename);
        try {
            if (Files.exists(mediaRoot) && Files.exists(target)) {
                Path canonicalRoot = mediaRoot.toRealPath();
                if (!target.toRealPath().startsWith(canonicalRoot)) {
                    throw new IllegalArgumentException("Đường dẫn tệp phát không hợp lệ.");
                }
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Không kiểm tra được đường dẫn tệp cục bộ.", ex);
        }
        return target;
    }

    private static String validateLocalFilename(String rawFilename) {
        if (!hasText(rawFilename)) {
            throw new IllegalArgumentException("Thiếu tên tệp phát.");
        }
        String clean = rawFilename.trim();
        if (".".equals(clean) || "..".equals(clean) || clean.contains("..")
                || clean.length() > 120 || !SAFE_LOCAL_FILENAME.matcher(clean).matches()) {
            throw new IllegalArgumentException("Tên tệp phát không hợp lệ.");
        }
        int dot = clean.lastIndexOf('.');
        if (dot <= 0 || dot == clean.length() - 1) {
            throw new IllegalArgumentException("Định dạng tệp phát không được hỗ trợ.");
        }
        String ext = clean.substring(dot + 1).toLowerCase(Locale.ROOT);
        if (!ALLOWED_ASSET_EXTS.contains(ext)) {
            throw new IllegalArgumentException("Phần mở rộng tệp phát không được phép.");
        }
        return clean;
    }

    private static byte[] sha256Bytes(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }
}
