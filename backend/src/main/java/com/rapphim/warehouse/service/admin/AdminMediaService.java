package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.text.Normalizer;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import tools.jackson.databind.JsonNode;

/**
 * Quan ly thu vien media tinh cho Studio & Quang cao trong {@code /app/data/media/}
 * kem chi muc {@code media-index.json}, ho tro cat clip Hero <= 25s qua ffmpeg.
 */
@Service
public class AdminMediaService {

    private static final Logger log = LoggerFactory.getLogger(AdminMediaService.class);

    public static final int MAX_ASSETS = 150;
    public static final long MAX_UPLOAD_BYTES = 1024L * 1024 * 1024;
    public static final long MAX_REMOTE_IMAGE_BYTES = 15L * 1024 * 1024;
    public static final int FFMPEG_TIMEOUT_SECONDS = 240;
    public static final int FFPROBE_TIMEOUT_SECONDS = 10;
    public static final long MAX_COMPRESSED_VIDEO_BYTES = 200L * 1024 * 1024;
    private static final long TARGET_VIDEO_TOTAL_BYTES = 190L * 1024 * 1024;
    private static final long AUDIO_BITRATE_BPS = 128_000L;
    private static final long MIN_VIDEO_BITRATE_BPS = 600_000L;
    public static final Pattern SAFE_FILE_NAME = Pattern.compile("^[a-zA-Z0-9._-]+$");
    public static final Set<String> ALLOWED_FOLDERS = Set.of(
            "", "images/pc", "images/mobile", "images/logos", "images/tv-logos", "images/other",
            "videos/pc", "videos/mobile", "subtitles"
    );
    private static final List<String> MEDIA_SUBFOLDERS = List.of(
            "images/pc", "images/mobile", "images/logos", "images/tv-logos", "images/other",
            "videos/pc", "videos/mobile", "subtitles"
    );
    private static final List<String> VIDEO_FOLDERS = List.of("videos/pc", "videos/mobile");
    private static final Set<String> TRUSTED_ARTWORK_HOSTS = Set.of(
            "image.tmdb.org",
            "images.metahub.space",
            "live.metahub.space",
            "static.tvmaze.com",
            "media.kitsu.app",
            "media.kitsu.io",
            "s4.anilist.co",
            "shikimori.one",
            "desu.shikimori.one",
            "nyaa.shikimori.one",
            "m.media-amazon.com",
            "is1-ssl.mzstatic.com",
            "is2-ssl.mzstatic.com",
            "is3-ssl.mzstatic.com",
            "is4-ssl.mzstatic.com",
            "is5-ssl.mzstatic.com",
            "upload.wikimedia.org",
            "phimimg.com",
            "img.phimapi.com",
            "phim.nguonc.com",
            "vsmov.com"
    );
    private static final HttpClient ARTWORK_HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    private static final Set<String> IMAGE_EXTS = Set.of("jpg", "jpeg", "png", "webp", "gif", "avif", "svg");
    static final Set<String> VIDEO_EXTS = Set.of("mp4", "webm", "mov", "m4v", "mkv", "avi", "ts", "ogv");
    private static final Set<String> NON_WEB_VIDEO_EXTS = Set.of("mov", "m4v", "mkv", "avi", "ts", "ogv");
    private static final Set<String> BROWSER_SAFE_VIDEO_CODECS = Set.of("h264", "vp8", "vp9", "av1");
    private static final Set<String> BROWSER_SAFE_AUDIO_CODECS = Set.of("aac", "mp3", "opus", "vorbis", "flac");
    private static final Set<String> NON_BROWSER_AUDIO_CODECS = Set.of(
            "ac3", "eac3", "dts", "truehd", "mlp", "mp2", "wmav1", "wmav2"
    );
    private static final Set<String> SUBTITLE_EXTS = Set.of("vtt", "srt");
    private static final Map<String, String> EXT_MIME = Map.ofEntries(
            Map.entry("jpg", "image/jpeg"),
            Map.entry("jpeg", "image/jpeg"),
            Map.entry("png", "image/png"),
            Map.entry("webp", "image/webp"),
            Map.entry("gif", "image/gif"),
            Map.entry("avif", "image/avif"),
            Map.entry("svg", "image/svg+xml"),
            Map.entry("mp4", "video/mp4"),
            Map.entry("webm", "video/webm"),
            Map.entry("mov", "video/quicktime"),
            Map.entry("m4v", "video/x-m4v"),
            Map.entry("mkv", "video/x-matroska"),
            Map.entry("avi", "video/x-msvideo"),
            Map.entry("ts", "video/mp2t"),
            Map.entry("ogv", "video/ogg"),
            Map.entry("m3u8", "application/vnd.apple.mpegurl"),
            Map.entry("m4s", "video/iso.segment"),
            Map.entry("vtt", "text/vtt"),
            Map.entry("srt", "application/x-subrip")
    );
    private static final Map<String, String> MIME_EXT = Map.ofEntries(
            Map.entry("image/jpeg", "jpg"),
            Map.entry("image/png", "png"),
            Map.entry("image/webp", "webp"),
            Map.entry("image/gif", "gif"),
            Map.entry("image/avif", "avif"),
            Map.entry("image/svg+xml", "svg"),
            Map.entry("video/mp4", "mp4"),
            Map.entry("video/webm", "webm"),
            Map.entry("video/quicktime", "mov"),
            Map.entry("video/x-m4v", "m4v"),
            Map.entry("video/m4v", "m4v"),
            Map.entry("video/mp4v-es", "m4v"),
            Map.entry("video/x-matroska", "mkv"),
            Map.entry("video/matroska", "mkv"),
            Map.entry("video/x-msvideo", "avi"),
            Map.entry("video/avi", "avi"),
            Map.entry("video/mp2t", "ts"),
            Map.entry("video/ogg", "ogv"),
            Map.entry("text/vtt", "vtt"),
            Map.entry("application/x-subrip", "srt"),
            Map.entry("text/srt", "srt"),
            Map.entry("text/plain", "vtt")
    );

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final String ffmpegBin;
    private final Semaphore ffmpegSemaphore = new Semaphore(1);
    private final ExecutorService hlsWorker = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rapphim-hls-fmp4-worker");
        t.setDaemon(true);
        return t;
    });
    private final ConcurrentHashMap<String, HlsTranscodeJob> hlsJobs = new ConcurrentHashMap<>();
    private final Object indexLock = new Object();

    private volatile List<MediaAsset> assets;

    public AdminMediaService(AdminProperties adminProperties, ObjectMapper mapper) {
        this(adminProperties, mapper, "ffmpeg");
    }

    @Autowired
    public AdminMediaService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             @Value("${rapphim.media.ffmpeg-bin:ffmpeg}") String ffmpegBin) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.ffmpegBin = (ffmpegBin == null || ffmpegBin.isBlank()) ? "ffmpeg" : ffmpegBin.trim();
        ensureMediaFolders();
        normalizeVideoFolders();
        this.assets = loadIndex();
    }

    public void ensureMediaFolders() {
        Path root = mediaDir();
        try {
            Files.createDirectories(root);
        } catch (IOException | RuntimeException ex) {
            log.warn("[media] Khong tao duoc thu muc goc {}: {}", root, ex.getMessage());
            return;
        }
        for (String sub : MEDIA_SUBFOLDERS) {
            try {
                Files.createDirectories(root.resolve(sub));
            } catch (IOException | RuntimeException ex) {
                log.warn("[media] Khong tao duoc thu muc con {}: {}", sub, ex.getMessage());
            }
        }
    }

    public List<MediaAsset> listAssets() {
        return assets;
    }

    public MediaAsset findAsset(String pathOrFileName) {
        if (!isValidRelativePath(pathOrFileName)) {
            return null;
        }
        String needle = pathOrFileName.trim();
        for (MediaAsset asset : assets) {
            if (needle.equals(asset.relativePath())) {
                return asset;
            }
        }
        for (MediaAsset asset : assets) {
            if (needle.equals(asset.fileName())) {
                return asset;
            }
        }
        return null;
    }

    public Path resolveReadableMediaPath(String relativePath) {
        if (!isValidRelativePath(relativePath)) {
            return null;
        }
        String clean = relativePath.trim();
        Path root = mediaDir().normalize();
        Path target = root.resolve(clean).normalize();
        if (target.startsWith(root) && Files.isRegularFile(target) && Files.isReadable(target)) {
            return target;
        }
        // Fallback tuong thich nguoc cho client/test chi truyen fileName khong kem thu muc con
        if (!clean.contains("/")) {
            MediaAsset asset = findAsset(clean);
            if (asset != null && asset.relativePath() != null && !asset.relativePath().equals(clean)) {
                Path nested = root.resolve(asset.relativePath()).normalize();
                if (nested.startsWith(root) && Files.isRegularFile(nested) && Files.isReadable(nested)) {
                    return nested;
                }
            }
        }
        return null;
    }

    public Path resolveReadableMediaFile(String fileName) {
        return resolveReadableMediaPath(fileName);
    }

    public static String validateRelativePath(String relativePath) {
        if (relativePath == null || relativePath.isBlank() || relativePath.contains("\\")) {
            throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
        }
        String trimmed = relativePath.trim();
        if (trimmed.startsWith("/") || trimmed.endsWith("/")) {
            throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
        }
        String[] parts = trimmed.split("/", -1);
        if (parts.length == 0 || parts.length > 4) {
            throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
        }
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part) || "..".equals(part) || !SAFE_FILE_NAME.matcher(part).matches()) {
                throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
            }
        }
        return trimmed;
    }

    public static boolean isValidRelativePath(String relativePath) {
        try {
            validateRelativePath(relativePath);
            return true;
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    public MediaType resolveMediaType(String pathOrFileName) {
        MediaAsset meta = findAsset(pathOrFileName);
        if (meta != null && meta.mimeType() != null && !meta.mimeType().isBlank()) {
            try {
                return MediaType.parseMediaType(meta.mimeType());
            } catch (RuntimeException ignored) {}
        }
        int dot = pathOrFileName == null ? -1 : pathOrFileName.lastIndexOf('.');
        String ext = dot >= 0 ? pathOrFileName.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        String mime = EXT_MIME.getOrDefault(ext, MediaType.APPLICATION_OCTET_STREAM_VALUE);
        return MediaType.parseMediaType(mime);
    }

    public MediaAsset upload(MultipartFile file, boolean trimPreview, String actor) {
        return upload(file, trimPreview, false, null, actor);
    }

    public MediaAsset upload(MultipartFile file, boolean trimPreview, String folder, String actor) {
        return upload(file, trimPreview, false, folder, actor);
    }

    public MediaAsset upload(MultipartFile file, boolean trimPreview, boolean muteAudio, String folder, String actor) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Chưa chọn tệp để tải lên.");
        }
        if (file.getSize() > MAX_UPLOAD_BYTES) {
            throw new IllegalArgumentException("Tệp vượt quá giới hạn tối đa 1GB.");
        }
        synchronized (indexLock) {
            if (assets.size() >= MAX_ASSETS) {
                throw new IllegalArgumentException("Thư viện media đã đạt tối đa 150 tệp. Vui lòng xoá bớt tệp cũ.");
            }
        }

        String originalName = cleanOriginalName(file.getOriginalFilename());
        String ext = resolveAllowedExtension(originalName, file.getContentType());
        String mediaKind = VIDEO_EXTS.contains(ext) ? "video" : (SUBTITLE_EXTS.contains(ext) ? "subtitle" : "image");
        String targetFolder = resolveTargetFolder(folder, mediaKind);
        String id = "asset-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);

        Path dir = resolveFolderDir(targetFolder);
        Path srcTemp = null;
        Path procTemp = null;
        Path finalPath = null;

        try {
            Files.createDirectories(dir);
            srcTemp = Files.createTempFile(dir, ".upload-src-", "." + ext);
            try (InputStream in = file.getInputStream()) {
                Files.copy(in, srcTemp, StandardCopyOption.REPLACE_EXISTING);
            }
            if (Files.size(srcTemp) > MAX_UPLOAD_BYTES) {
                throw new IllegalArgumentException("Tệp vượt quá giới hạn tối đa 1GB.");
            }

            ProcessedVideo processed = processUploadedVideoIfNeeded(
                    srcTemp, dir, ".upload-proc-", mediaKind, ext, trimPreview, muteAudio);
            procTemp = processed.outputTemp();
            boolean trimmed = processed.trimmedPreview();
            String finalExt = processed.finalExt();
            String finalMime = processed.finalMime();

            String finalFileName = buildReadableFileName(originalName, finalExt);
            finalPath = dir.resolve(finalFileName).normalize();
            if (!finalPath.startsWith(dir.normalize())) {
                throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
            }

            Path sourceToKeep = procTemp != null ? procTemp : srcTemp;
            moveAtomically(sourceToKeep, finalPath);
            long finalSize = Files.size(finalPath);

            MediaAsset asset = buildAssetRecord(
                    id, finalFileName, originalName, mediaKind, finalMime, finalSize, trimmed, targetFolder, actor);
            registerAsset(asset, finalPath);
            return asset;
        } catch (IOException ex) {
            if (finalPath != null) {
                quietDelete(finalPath);
            }
            throw new IllegalStateException("Không lưu được tệp media xuống ổ đĩa.", ex);
        } finally {
            if (srcTemp != null) quietDelete(srcTemp);
            if (procTemp != null) quietDelete(procTemp);
        }
    }

    /**
     * Thay the noi dung tep media da ton tai (cung loai image/video/subtitle).
     * Neu cung phan mo rong thi ghi de nguyen tu tai dung relativePath va giu nguyen publicUrl;
     * neu khac phan mo rong thi tao ten tep moi trong cung thu muc, cap nhat chi muc roi xoa tep cu.
     */
    public MediaAsset replaceAsset(String relativePath, MultipartFile file, boolean trimPreview, String actor) {
        return replaceAsset(relativePath, file, trimPreview, false, actor);
    }

    public MediaAsset replaceAsset(String relativePath, MultipartFile file, boolean trimPreview, boolean muteAudio, String actor) {
        String cleanPath = validateRelativePath(relativePath);
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Chưa chọn tệp để thay thế.");
        }
        if (file.getSize() > MAX_UPLOAD_BYTES) {
            throw new IllegalArgumentException("Tệp vượt quá giới hạn tối đa 1GB.");
        }

        MediaAsset existing = findAsset(cleanPath);
        Path oldFilePath = existing != null ? resolveReadableMediaPath(existing.relativePath()) : null;
        if (existing == null || oldFilePath == null) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp media '" + cleanPath + "'.");
        }

        String originalName = cleanOriginalName(file.getOriginalFilename());
        String ext = resolveAllowedExtension(originalName, file.getContentType());
        String newMediaKind = VIDEO_EXTS.contains(ext) ? "video" : (SUBTITLE_EXTS.contains(ext) ? "subtitle" : "image");
        if (!existing.mediaKind().equals(newMediaKind)) {
            throw new IllegalArgumentException(
                    "Tệp thay thế phải cùng loại '" + existing.mediaKind() + "'.");
        }

        String folder = existing.folder() == null ? "" : existing.folder();
        Path dir = resolveFolderDir(folder);
        Path srcTemp = null;
        Path procTemp = null;
        Path newTempTarget = null;

        try {
            Files.createDirectories(dir);
            srcTemp = Files.createTempFile(dir, ".replace-src-", "." + ext);
            try (InputStream in = file.getInputStream()) {
                Files.copy(in, srcTemp, StandardCopyOption.REPLACE_EXISTING);
            }
            if (Files.size(srcTemp) > MAX_UPLOAD_BYTES) {
                throw new IllegalArgumentException("Tệp vượt quá giới hạn tối đa 1GB.");
            }

            ProcessedVideo processed = processUploadedVideoIfNeeded(
                    srcTemp, dir, ".replace-proc-", newMediaKind, ext, trimPreview, muteAudio);
            procTemp = processed.outputTemp();
            boolean trimmed = processed.trimmedPreview();
            String finalExt = processed.finalExt();
            String finalMime = processed.finalMime();

            Path sourceToKeep = procTemp != null ? procTemp : srcTemp;
            String oldExt = extractExtension(existing.fileName());
            boolean sameExt = oldExt.equalsIgnoreCase(finalExt);
            String nextFileName = sameExt ? existing.fileName() : buildReadableFileName(originalName, finalExt);
            Path nextPath = dir.resolve(nextFileName).normalize();
            if (!nextPath.startsWith(dir.normalize())) {
                throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
            }
            if (!sameExt) {
                newTempTarget = nextPath;
            }

            moveAtomically(sourceToKeep, nextPath);
            long finalSize = Files.size(nextPath);
            String nextRelPath = folder.isEmpty() ? nextFileName : folder + "/" + nextFileName;
            MediaAsset updated = new MediaAsset(
                    existing.id(),
                    nextFileName,
                    originalName,
                    existing.mediaKind(),
                    finalMime,
                    finalSize,
                    trimmed,
                    "/api/media/" + nextRelPath,
                    AdminStudioModels.cleanText(actor, 60, "admin"),
                    Instant.now().toString(),
                    folder,
                    nextRelPath
            );

            synchronized (indexLock) {
                int idx = -1;
                for (int i = 0; i < assets.size(); i++) {
                    if (assets.get(i).relativePath().equals(existing.relativePath())) {
                        idx = i;
                        break;
                    }
                }
                if (idx < 0) {
                    throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp media '" + cleanPath + "'.");
                }
                List<MediaAsset> nextList = new ArrayList<>(assets);
                nextList.set(idx, updated);
                List<MediaAsset> immutable = List.copyOf(nextList);
                writeIndexToDisk(immutable);
                this.assets = immutable;
            }

            if (!sameExt && !oldFilePath.equals(nextPath)) {
                quietDelete(oldFilePath);
            }
            newTempTarget = null;
            return updated;
        } catch (IOException ex) {
            if (newTempTarget != null) {
                quietDelete(newTempTarget);
            }
            throw new IllegalStateException("Không thể thay thế tệp media trên ổ đĩa.", ex);
        } finally {
            if (srcTemp != null) quietDelete(srcTemp);
            if (procTemp != null) quietDelete(procTemp);
        }
    }

    /** Tai anh tu kho anh hop le (TMDB / Metahub) ve thu vien noi bo, chong SSRF & redirect la. */
    public MediaAsset importRemoteImage(String externalUrl, String suggestedName, String actor, TmdbProperties tmdbProps) {
        return importRemoteImage(externalUrl, suggestedName, "images/other", actor, tmdbProps);
    }

    public MediaAsset importRemoteImage(String externalUrl, String suggestedName, String folder,
                                        String actor, TmdbProperties tmdbProps) {
        URI current = requireAllowedArtworkUri(externalUrl, tmdbProps);
        String targetFolder = resolveTargetFolder(folder, "image");
        synchronized (indexLock) {
            if (assets.size() >= MAX_ASSETS) {
                throw new IllegalArgumentException("Thư viện media đã đạt tối đa 150 tệp. Vui lòng xoá bớt tệp cũ.");
            }
        }

        Path dir = resolveFolderDir(targetFolder);
        Path tempFile = null;
        Path finalPath = null;
        try {
            HttpResponse<InputStream> resp = fetchImageWithSafeRedirects(current, tmdbProps, 2);
            byte[] bytes;
            try (InputStream bodyStream = resp.body()) {
                if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                    throw new IllegalArgumentException("Không tải được ảnh từ nguồn ngoài (HTTP " + resp.statusCode() + ").");
                }
                long contentLen = resp.headers().firstValueAsLong("Content-Length").orElse(-1L);
                if (contentLen > MAX_REMOTE_IMAGE_BYTES) {
                    throw new IllegalArgumentException("Kích thước ảnh vượt quá giới hạn 15MB hoặc rỗng.");
                }
                bytes = readStreamBounded(bodyStream, (int) MAX_REMOTE_IMAGE_BYTES);
                if (bytes == null || bytes.length == 0) {
                    throw new IllegalArgumentException("Kích thước ảnh vượt quá giới hạn 15MB hoặc rỗng.");
                }
            }

            String ct = resp.headers().firstValue("Content-Type").orElse("").split(";")[0].trim().toLowerCase(Locale.ROOT);
            String ext = MIME_EXT.get(ct);
            if (ext == null || !IMAGE_EXTS.contains(ext) || "svg".equals(ext)) {
                String pathLower = current.getPath() == null ? "" : current.getPath().toLowerCase(Locale.ROOT);
                if (pathLower.endsWith(".png")) ext = "png";
                else if (pathLower.endsWith(".webp")) ext = "webp";
                else ext = "jpg";
                ct = EXT_MIME.getOrDefault(ext, "image/jpeg");
            }

            String safeTitle = cleanOriginalName(
                    (suggestedName == null || suggestedName.isBlank()) ? "tmdb-artwork." + ext : suggestedName + "." + ext);
            String id = "asset-" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            String finalFileName = buildReadableFileName(safeTitle, ext);
            Files.createDirectories(dir);
            tempFile = Files.createTempFile(dir, ".mirror-img-", "." + ext);
            Files.write(tempFile, bytes);

            finalPath = dir.resolve(finalFileName).normalize();
            if (!finalPath.startsWith(dir.normalize())) {
                throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
            }
            moveAtomically(tempFile, finalPath);
            MediaAsset asset = buildAssetRecord(
                    id, finalFileName, safeTitle, "image", ct, bytes.length, false, targetFolder, actor);
            registerAsset(asset, finalPath);
            return asset;
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("Bị gián đoạn khi tải ảnh.", ex);
        } catch (IOException ex) {
            if (finalPath != null) quietDelete(finalPath);
            throw new IllegalStateException("Không lưu được ảnh từ kho xuống ổ đĩa.", ex);
        } finally {
            if (tempFile != null) quietDelete(tempFile);
        }
    }

    private MediaAsset buildAssetRecord(String id, String fileName, String originalName, String mediaKind,
                                        String mimeType, long sizeBytes, boolean trimmed, String folder, String actor) {
        String safeFolder = folder == null ? "" : folder;
        String relativePath = safeFolder.isEmpty() ? fileName : safeFolder + "/" + fileName;
        return new MediaAsset(
                id,
                fileName,
                originalName,
                mediaKind,
                mimeType,
                sizeBytes,
                trimmed,
                "/api/media/" + relativePath,
                AdminStudioModels.cleanText(actor, 60, "admin"),
                Instant.now().toString(),
                safeFolder,
                relativePath
        );
    }

    private void registerAsset(MediaAsset asset, Path finalPath) throws IOException {
        synchronized (indexLock) {
            if (assets.size() >= MAX_ASSETS) {
                Files.deleteIfExists(finalPath);
                throw new IllegalArgumentException("Thư viện media đã đạt tối đa 150 tệp. Vui lòng xoá bớt tệp cũ.");
            }
            List<MediaAsset> next = new ArrayList<>(assets.size() + 1);
            next.add(asset);
            next.addAll(assets);
            List<MediaAsset> immutable = List.copyOf(next);
            writeIndexToDisk(immutable);
            this.assets = immutable;
        }
    }

    private static URI requireAllowedArtworkUri(String rawUrl, TmdbProperties tmdbProps) {
        URI uri = OutboundUrlGuard.requirePublicHttpUrl(rawUrl);
        String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
        String customHost = null;
        if (tmdbProps != null && tmdbProps.imageBaseUrl() != null) {
            try {
                customHost = URI.create(tmdbProps.imageBaseUrl()).getHost();
            } catch (RuntimeException ignored) {}
        }
        boolean allowed = TRUSTED_ARTWORK_HOSTS.contains(host)
                || (customHost != null && host.equalsIgnoreCase(customHost));
        if (!allowed) {
            throw new IllegalArgumentException("Chỉ hỗ trợ tải ảnh về từ TMDB hoặc Metahub hợp lệ.");
        }
        return uri;
    }

    public static byte[] readStreamBounded(InputStream in, int maxBytes) throws IOException {
        if (in == null) {
            return null;
        }
        // Chi doc toi da maxBytes + 1 byte de tu choi anh qua lon truoc khi cap phat heap
        byte[] raw = in.readNBytes(maxBytes + 1);
        if (raw.length > maxBytes) {
            return null;
        }
        return raw;
    }

    private static HttpResponse<InputStream> fetchImageWithSafeRedirects(URI uri, TmdbProperties props, int hopsLeft)
            throws IOException, InterruptedException {
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofSeconds(10))
                .header("Accept", "image/*,*/*")
                .header("User-Agent", "Mozilla/5.0 RapPhimArtwork/1.0")
                .GET()
                .build();
        HttpResponse<InputStream> resp = ARTWORK_HTTP.send(req, HttpResponse.BodyHandlers.ofInputStream());
        if (hopsLeft > 0 && resp.statusCode() >= 300 && resp.statusCode() < 400) {
            String loc = resp.headers().firstValue("Location").orElse(null);
            if (loc != null && !loc.isBlank()) {
                try (InputStream ignored = resp.body()) {
                    // Dong luong redirect truoc khi theo URL tiep theo
                }
                URI next = requireAllowedArtworkUri(uri.resolve(loc.trim()).toString(), props);
                return fetchImageWithSafeRedirects(next, props, hopsLeft - 1);
            }
        }
        return resp;
    }

    public boolean deleteAsset(String pathOrFileName) {
        String target = validateRelativePath(pathOrFileName);
        Path root = mediaDir().normalize();
        Path fileOnDisk;

        synchronized (indexLock) {
            MediaAsset matched = null;
            for (MediaAsset item : assets) {
                if (target.equals(item.relativePath())) {
                    matched = item;
                    break;
                }
            }
            if (matched == null) {
                for (MediaAsset item : assets) {
                    if (target.equals(item.fileName())) {
                        matched = item;
                        break;
                    }
                }
            }

            String diskRel = matched != null ? matched.relativePath() : target;
            fileOnDisk = root.resolve(diskRel).normalize();
            if (!fileOnDisk.startsWith(root)) {
                throw new IllegalArgumentException("Tên tệp media không hợp lệ.");
            }

            MediaAsset toRemove = matched;
            List<MediaAsset> next = toRemove == null
                    ? assets
                    : assets.stream().filter(item -> item != toRemove).toList();
            boolean inIndex = next.size() != assets.size();
            boolean onDisk = Files.exists(fileOnDisk);
            if (!inIndex && !onDisk) {
                return false;
            }
            if (inIndex) {
                try {
                    writeIndexToDisk(next);
                    this.assets = next;
                } catch (IOException ex) {
                    throw new IllegalStateException("Không cập nhật được chỉ mục media.", ex);
                }
            }
        }
        if (Files.isDirectory(fileOnDisk)) {
            quietDeleteRecursive(fileOnDisk);
        } else {
            quietDelete(fileOnDisk);
        }
        deleteLinkedHlsOutputs(fileOnDisk.equals(root) ? target : root.relativize(fileOnDisk).toString().replace('\\', '/'));
        return true;
    }

    // ------------------------------------------------------------------ ffmpeg & tien ich tep

    private ProcessedVideo processUploadedVideoIfNeeded(Path srcTemp, Path dir, String tempPrefix,
                                                        String mediaKind, String ext,
                                                        boolean trimPreview, boolean muteAudio) throws IOException {
        String origMime = EXT_MIME.get(ext);
        if (!"video".equals(mediaKind)) {
            return new ProcessedVideo(null, ext, origMime, false);
        }

        VideoStreamProbe probe = probeVideoStreams(srcTemp);
        Path procTemp = Files.createTempFile(dir, tempPrefix, ".mp4");
        if (processVideoWithFfmpeg(
                srcTemp, procTemp, trimPreview, muteAudio, false,
                probe.width(), probe.height(), null)) {
            long pass1Size = Files.size(procTemp);
            if (pass1Size <= MAX_COMPRESSED_VIDEO_BYTES) {
                return new ProcessedVideo(procTemp, "mp4", "video/mp4", trimPreview);
            }

            double durationSec = probe.durationSec();
            if (durationSec <= 0) {
                durationSec = probeVideoStreams(procTemp).durationSec();
            }
            if (trimPreview) {
                durationSec = durationSec > 0 ? Math.min(25.0, durationSec) : 25.0;
            }

            if (durationSec > 0) {
                long audioBps = muteAudio ? 0L : AUDIO_BITRATE_BPS;
                long rawBitrate = (long) ((TARGET_VIDEO_TOTAL_BYTES * 8.0) / durationSec) - audioBps;
                long targetBitrateBps = Math.max(MIN_VIDEO_BITRATE_BPS, rawBitrate);
                Path pass2Temp = Files.createTempFile(dir, tempPrefix + "p2-", ".mp4");
                if (processVideoWithFfmpeg(
                        srcTemp, pass2Temp, trimPreview, muteAudio, false,
                        probe.width(), probe.height(), targetBitrateBps)) {
                    long pass2Size = Files.size(pass2Temp);
                    if (pass2Size <= MAX_COMPRESSED_VIDEO_BYTES) {
                        quietDelete(procTemp);
                        return new ProcessedVideo(pass2Temp, "mp4", "video/mp4", trimPreview);
                    }
                }
                quietDelete(pass2Temp);
            }

            quietDelete(procTemp);
            throw new IllegalArgumentException(
                    "Video sau khi nén vẫn vượt quá giới hạn 200 MB. Vui lòng dùng trailer ngắn hơn.");
        }

        quietDelete(procTemp);
        if (Files.size(srcTemp) > MAX_COMPRESSED_VIDEO_BYTES) {
            throw new IllegalArgumentException(
                    "Video sau khi nén vẫn vượt quá giới hạn 200 MB. Vui lòng dùng trailer ngắn hơn.");
        }
        return new ProcessedVideo(null, ext, origMime, false);
    }

    static boolean isBrowserSafeAudio(String audioCodec) {
        if (audioCodec == null || audioCodec.isBlank()) {
            return true;
        }
        String lower = audioCodec.trim().toLowerCase(Locale.ROOT);
        if (NON_BROWSER_AUDIO_CODECS.contains(lower) || lower.startsWith("pcm_")) {
            return false;
        }
        return BROWSER_SAFE_AUDIO_CODECS.contains(lower);
    }

    static String buildScaleFilter(int sourceWidth, int sourceHeight) {
        if (sourceWidth > 0 && sourceHeight > 0) {
            if (sourceWidth >= sourceHeight && sourceWidth > 1920) {
                return "scale='min(1920,iw)':-2";
            }
            if (sourceHeight > sourceWidth && sourceHeight > 1920) {
                return "scale=-2:'min(1920,ih)'";
            }
            return "scale=trunc(iw/2)*2:trunc(ih/2)*2";
        }
        // Khi chua biet kich thuoc tu ffprobe, giu nguyen neu <= 1920 va chi thu ve toi da 1920
        return "scale='trunc(if(gte(iw,ih),min(1920,iw),if(gt(ih,1920),iw*1920/ih,iw))/2)*2':"
                + "'trunc(if(gte(iw,ih),if(gt(iw,1920),ih*1920/iw,ih),min(1920,ih))/2)*2'";
    }

    static List<String> buildFfmpegArgs(Path src, Path dst, boolean trimTo25s, boolean muteAudio) {
        return buildFfmpegArgs("ffmpeg", src, dst, trimTo25s, muteAudio, false, 0, 0, null);
    }

    static List<String> buildFfmpegArgs(String ffmpegBin, Path src, Path dst,
                                        boolean trimTo25s, boolean muteAudio, boolean copyVideo) {
        return buildFfmpegArgs(ffmpegBin, src, dst, trimTo25s, muteAudio, copyVideo, 0, 0, null);
    }

    static List<String> buildFfmpegArgs(String ffmpegBin, Path src, Path dst,
                                        boolean trimTo25s, boolean muteAudio, boolean copyVideo,
                                        int sourceWidth, int sourceHeight, Long targetVideoBitrateBps) {
        List<String> cmd = new ArrayList<>();
        cmd.add(ffmpegBin);
        cmd.add("-y");
        cmd.add("-nostdin");
        cmd.add("-i");
        cmd.add(src.toString());
        if (trimTo25s) {
            cmd.add("-t");
            cmd.add("25");
        }
        cmd.add("-map");
        cmd.add("0:v:0");
        cmd.add("-map");
        cmd.add("0:a:0?");
        if (copyVideo) {
            cmd.add("-c:v");
            cmd.add("copy");
        } else {
            cmd.add("-vf");
            cmd.add(buildScaleFilter(sourceWidth, sourceHeight));
            cmd.add("-c:v");
            cmd.add("libx264");
            cmd.add("-pix_fmt");
            cmd.add("yuv420p");
            cmd.add("-preset");
            cmd.add("veryfast");
            if (targetVideoBitrateBps != null && targetVideoBitrateBps > 0) {
                cmd.add("-b:v");
                cmd.add(String.valueOf(targetVideoBitrateBps));
                cmd.add("-maxrate");
                cmd.add(String.valueOf(targetVideoBitrateBps));
                cmd.add("-bufsize");
                cmd.add(String.valueOf(targetVideoBitrateBps * 2));
            } else {
                cmd.add("-crf");
                cmd.add("24");
            }
            cmd.add("-threads");
            cmd.add("2");
        }
        if (muteAudio) {
            cmd.add("-an");
        } else {
            cmd.add("-c:a");
            cmd.add("aac");
            cmd.add("-b:a");
            cmd.add("128k");
            cmd.add("-ac");
            cmd.add("2");
        }
        cmd.add("-movflags");
        cmd.add("+faststart");
        cmd.add(dst.toString());
        return List.copyOf(cmd);
    }

    boolean processVideoWithFfmpeg(Path src, Path dst, boolean trimTo25s, boolean muteAudio) {
        return processVideoWithFfmpeg(src, dst, trimTo25s, muteAudio, false, 0, 0, null);
    }

    boolean processVideoWithFfmpeg(Path src, Path dst, boolean trimTo25s, boolean muteAudio,
                                   boolean copyVideo, int sourceWidth, int sourceHeight,
                                   Long targetVideoBitrateBps) {
        boolean acquired = false;
        try {
            acquired = ffmpegSemaphore.tryAcquire(FFMPEG_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!acquired) {
                log.warn("[media] Het thoi gian cho khoa ffmpeg, giu nguyen video goc.");
                return false;
            }
            Process process = new ProcessBuilder(buildFfmpegArgs(
                    ffmpegBin, src, dst, trimTo25s, muteAudio, copyVideo,
                    sourceWidth, sourceHeight, targetVideoBitrateBps))
                    .redirectError(ProcessBuilder.Redirect.DISCARD)
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .start();

            if (!process.waitFor(FFMPEG_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                log.warn("[media] ffmpeg vuot qua {}s, fallback ve video goc.", FFMPEG_TIMEOUT_SECONDS);
                return false;
            }
            return process.exitValue() == 0 && Files.isRegularFile(dst) && Files.size(dst) > 0;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        } catch (IOException | RuntimeException ex) {
            log.warn("[media] Khong chay duoc ffmpeg ({}), giu nguyen video goc.", ex.getMessage());
            return false;
        } finally {
            if (acquired) {
                ffmpegSemaphore.release();
            }
        }
    }

    VideoStreamProbe probeVideoStreams(Path file) {
        if (file == null || !Files.isRegularFile(file)) {
            return VideoStreamProbe.unknown();
        }
        String ffprobeBin = resolveFfprobeBin(ffmpegBin);
        Process process = null;
        try {
            process = new ProcessBuilder(
                    ffprobeBin,
                    "-v", "error",
                    "-show_entries", "stream=codec_type,codec_name,width,height,duration:format=duration",
                    "-of", "json",
                    file.toString()
            )
                    .redirectError(ProcessBuilder.Redirect.DISCARD)
                    .start();

            final Process started = process;
            CompletableFuture<byte[]> stdoutFuture = CompletableFuture.supplyAsync(() -> {
                try (InputStream in = started.getInputStream()) {
                    return in.readAllBytes();
                } catch (IOException ex) {
                    return new byte[0];
                }
            });

            if (!process.waitFor(FFPROBE_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                log.warn("[media] ffprobe vuot qua {}s.", FFPROBE_TIMEOUT_SECONDS);
                return VideoStreamProbe.unknown();
            }
            if (process.exitValue() != 0) {
                return VideoStreamProbe.unknown();
            }
            byte[] raw = stdoutFuture.get(2, TimeUnit.SECONDS);
            return parseFfprobeJson(new String(raw, StandardCharsets.UTF_8));
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            if (process != null) process.destroyForcibly();
            return VideoStreamProbe.unknown();
        } catch (Exception ex) {
            log.debug("[media] ffprobe khong kha dung ({}): {}", ffprobeBin, ex.getMessage());
            if (process != null) process.destroyForcibly();
            return VideoStreamProbe.unknown();
        }
    }

    VideoStreamProbe parseFfprobeJson(String json) {
        if (json == null || json.isBlank()) {
            return VideoStreamProbe.unknown();
        }
        try {
            JsonNode root = mapper.readTree(json);
            JsonNode streams = root.path("streams");
            if (!streams.isArray()) {
                return VideoStreamProbe.unknown();
            }
            String videoCodec = null;
            String audioCodec = null;
            int width = 0;
            int height = 0;
            double streamDuration = 0.0;
            for (JsonNode stream : streams) {
                String type = stream.path("codec_type").asText("");
                String codec = stream.path("codec_name").asText("").trim().toLowerCase(Locale.ROOT);
                if ("video".equals(type)) {
                    if (videoCodec == null && !codec.isEmpty()) {
                        videoCodec = codec;
                    }
                    if (width <= 0) {
                        width = Math.max(0, stream.path("width").asInt(0));
                    }
                    if (height <= 0) {
                        height = Math.max(0, stream.path("height").asInt(0));
                    }
                    if (streamDuration <= 0.0) {
                        streamDuration = parsePositiveDouble(stream.path("duration").asText(""));
                    }
                } else if ("audio".equals(type) && audioCodec == null && !codec.isEmpty()) {
                    audioCodec = codec;
                }
            }
            double formatDuration = parsePositiveDouble(root.path("format").path("duration").asText(""));
            double durationSec = formatDuration > 0.0 ? formatDuration : streamDuration;
            return new VideoStreamProbe(true, videoCodec, audioCodec, width, height, durationSec);
        } catch (RuntimeException ex) {
            return VideoStreamProbe.unknown();
        }
    }

    private static double parsePositiveDouble(String raw) {
        if (raw == null || raw.isBlank()) {
            return 0.0;
        }
        try {
            double v = Double.parseDouble(raw.trim());
            return Double.isFinite(v) && v > 0.0 ? v : 0.0;
        } catch (NumberFormatException ex) {
            return 0.0;
        }
    }

    static String resolveFfprobeBin(String ffmpegBin) {
        if (ffmpegBin == null || ffmpegBin.isBlank() || "ffmpeg".equals(ffmpegBin)) {
            return "ffprobe";
        }
        Path p = Path.of(ffmpegBin);
        String name = p.getFileName() != null ? p.getFileName().toString() : ffmpegBin;
        String replaced = name.replaceFirst("(?i)ffmpeg", "ffprobe");
        if (replaced.equals(name)) {
            return "ffprobe";
        }
        return p.getParent() != null ? p.getParent().resolve(replaced).toString() : replaced;
    }

    record VideoStreamProbe(boolean probed, String videoCodec, String audioCodec,
                            int width, int height, double durationSec) {
        VideoStreamProbe(boolean probed, String videoCodec, String audioCodec) {
            this(probed, videoCodec, audioCodec, 0, 0, 0.0);
        }

        static VideoStreamProbe unknown() {
            return new VideoStreamProbe(false, null, null, 0, 0, 0.0);
        }
    }

    private record ProcessedVideo(Path outputTemp, String finalExt, String finalMime, boolean trimmedPreview) {}

    private String resolveAllowedExtension(String originalName, String contentType) {
        int dot = originalName.lastIndexOf('.');
        if (dot >= 0 && dot < originalName.length() - 1) {
            String ext = originalName.substring(dot + 1).toLowerCase(Locale.ROOT);
            if (IMAGE_EXTS.contains(ext) || VIDEO_EXTS.contains(ext) || SUBTITLE_EXTS.contains(ext)) {
                return ext;
            }
            throw new IllegalArgumentException(
                    "Định dạng tệp không hợp lệ. Chỉ hỗ trợ ảnh (jpg, png, webp, gif, avif, svg), video (mp4, webm, mov, m4v, mkv, avi, ts, ogv) hoặc phụ đề (srt, vtt).");
        }
        if (contentType != null && !contentType.isBlank()) {
            String baseMime = contentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
            String inferred = MIME_EXT.get(baseMime);
            if (inferred != null) {
                return inferred;
            }
        }
        throw new IllegalArgumentException(
                "Định dạng tệp không hợp lệ. Chỉ hỗ trợ ảnh (jpg, png, webp, gif, avif, svg), video (mp4, webm, mov, m4v, mkv, avi, ts, ogv) hoặc phụ đề (srt, vtt).");
    }

    private static String resolveTargetFolder(String folder, String mediaKind) {
        if (folder == null || folder.isBlank()) {
            if ("video".equals(mediaKind)) return "videos/pc";
            if ("subtitle".equals(mediaKind)) return "subtitles";
            return "images/other";
        }
        String normalized = folder.trim()
                .replace('\\', '/')
                .replaceAll("^/+|/+$", "")
                .toLowerCase(Locale.ROOT);
        if (normalized.isEmpty() || !ALLOWED_FOLDERS.contains(normalized)) {
            throw new IllegalArgumentException("Thư mục media không hợp lệ: " + folder);
        }
        return normalized;
    }

    private Path resolveFolderDir(String folder) {
        if (folder == null || folder.isEmpty()) {
            return mediaDir();
        }
        return mediaDir().resolve(folder).normalize();
    }

    private static String buildReadableFileName(String originalName, String ext) {
        String base = originalName == null ? "" : originalName;
        int dot = base.lastIndexOf('.');
        String stem = dot > 0 ? base.substring(0, dot) : base;
        String decomposed = Normalizer.normalize(stem, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        String slug = decomposed
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        if (slug.length() > 48) {
            slug = slug.substring(0, 48).replaceAll("-+$", "");
        }
        if (slug.isEmpty()) {
            slug = "media";
        }
        String hex = UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String candidate = slug + "-" + hex + "." + ext;
        if (!SAFE_FILE_NAME.matcher(candidate).matches()) {
            return "media-" + hex + "." + ext;
        }
        return candidate;
    }

    private static String extractExtension(String fileName) {
        if (fileName == null) return "";
        int dot = fileName.lastIndexOf('.');
        return (dot >= 0 && dot < fileName.length() - 1)
                ? fileName.substring(dot + 1).toLowerCase(Locale.ROOT)
                : "";
    }

    private static String cleanOriginalName(String raw) {
        if (raw == null || raw.isBlank()) return "upload";
        String base = raw.replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) base = base.substring(slash + 1);
        String trimmed = base.trim();
        return trimmed.length() > 140 ? trimmed.substring(0, 140) : trimmed;
    }

    private Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    private Path mediaDir() {
        return dataDir().resolve("media");
    }

    private Path indexFile() {
        return dataDir().resolve("media-index.json");
    }

    /**
     * Chuan hoa ten tep video co dau cach hoac ky tu Unicode trong videos/pc va videos/mobile
     * ve dang ASCII khong dau (vi du 'solo leveling.mp4' -> 'solo-leveling.mp4') va cap nhat media-index.json.
     */
    public int normalizeVideoFolders() {
        synchronized (indexLock) {
            Map<String, String> renamedRelPaths = new HashMap<>();
            for (String folder : VIDEO_FOLDERS) {
                Path dir = resolveFolderDir(folder);
                if (!Files.isDirectory(dir)) {
                    continue;
                }
                List<Path> entries;
                try (Stream<Path> stream = Files.list(dir)) {
                    entries = stream.filter(Files::isRegularFile).toList();
                } catch (IOException ex) {
                    log.warn("[media] Khong quet duoc thu muc video {}: {}", dir, ex.getMessage());
                    continue;
                }
                for (Path file : entries) {
                    Path fileNamePath = file.getFileName();
                    if (fileNamePath == null) {
                        continue;
                    }
                    String fileName = fileNamePath.toString();
                    if (fileName.startsWith(".") || SAFE_FILE_NAME.matcher(fileName).matches()) {
                        continue;
                    }
                    String ext = extractExtension(fileName);
                    if (!VIDEO_EXTS.contains(ext)) {
                        continue;
                    }
                    String targetName = resolveUniqueSafeFileName(dir, normalizeSafeFileName(fileName));
                    Path targetPath = dir.resolve(targetName).normalize();
                    if (!targetPath.startsWith(dir.normalize()) || targetPath.equals(file)) {
                        continue;
                    }
                    try {
                        moveAtomically(file, targetPath);
                        renamedRelPaths.put(folder + "/" + fileName, folder + "/" + targetName);
                        log.info("[media] Da chuan hoa ten tep video: {}/{} -> {}/{}", folder, fileName, folder, targetName);
                    } catch (IOException ex) {
                        log.warn("[media] Khong doi ten duoc tep video {}: {}", file, ex.getMessage());
                    }
                }
            }
            if (!renamedRelPaths.isEmpty()) {
                updateMediaIndexPaths(renamedRelPaths);
            }
            return renamedRelPaths.size();
        }
    }

    /** Chuyen ten tep co dau/khoang trang ve ten ASCII an toan thoa SAFE_FILE_NAME va giu nguyen duoi mo rong. */
    public static String normalizeSafeFileName(String rawFileName) {
        if (rawFileName == null || rawFileName.isBlank()) {
            return "media";
        }
        String trimmed = rawFileName.trim();
        if (SAFE_FILE_NAME.matcher(trimmed).matches()) {
            return trimmed;
        }
        int dot = trimmed.lastIndexOf('.');
        String stem = dot > 0 ? trimmed.substring(0, dot) : trimmed;
        String rawExt = (dot > 0 && dot < trimmed.length() - 1) ? trimmed.substring(dot + 1) : "";
        String decomposed = Normalizer.normalize(stem, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd')
                .replace('Đ', 'D')
                .toLowerCase(Locale.ROOT);
        String slug = decomposed
                .replaceAll("[^a-z0-9]+", "-")
                .replaceAll("^-+|-+$", "");
        if (slug.length() > 80) {
            slug = slug.substring(0, 80).replaceAll("-+$", "");
        }
        if (slug.isEmpty()) {
            slug = "media";
        }
        String cleanExt = rawExt.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]+", "");
        String candidate = cleanExt.isEmpty() ? slug : slug + "." + cleanExt;
        return SAFE_FILE_NAME.matcher(candidate).matches() ? candidate : "media" + (cleanExt.isEmpty() ? "" : "." + cleanExt);
    }

    private static String resolveUniqueSafeFileName(Path dir, String candidate) {
        if (!Files.exists(dir.resolve(candidate))) {
            return candidate;
        }
        int dot = candidate.lastIndexOf('.');
        String stem = dot > 0 ? candidate.substring(0, dot) : candidate;
        String ext = dot > 0 ? candidate.substring(dot) : "";
        for (int i = 1; i < 1000; i++) {
            String alt = stem + "-" + i + ext;
            if (!Files.exists(dir.resolve(alt))) {
                return alt;
            }
        }
        return stem + "-" + UUID.randomUUID().toString().substring(0, 8) + ext;
    }

    private void updateMediaIndexPaths(Map<String, String> renamedRelPaths) {
        Path path = indexFile();
        if (!Files.exists(path)) {
            return;
        }
        try {
            PersistedMediaIndex parsed = mapper.readValue(path.toFile(), PersistedMediaIndex.class);
            if (parsed == null || parsed.assets() == null || parsed.assets().isEmpty()) {
                return;
            }
            boolean changed = false;
            List<MediaAsset> updated = new ArrayList<>(parsed.assets().size());
            for (MediaAsset item : parsed.assets()) {
                if (item == null) continue;
                String oldRel = item.relativePath();
                String newRel = renamedRelPaths.get(oldRel);
                if (newRel == null && item.folder() != null && !item.folder().isBlank() && item.fileName() != null) {
                    newRel = renamedRelPaths.get(item.folder() + "/" + item.fileName());
                }
                if (newRel != null) {
                    int slash = newRel.lastIndexOf('/');
                    String nextFileName = slash >= 0 ? newRel.substring(slash + 1) : newRel;
                    String nextFolder = slash >= 0 ? newRel.substring(0, slash) : "";
                    updated.add(new MediaAsset(
                            item.id(),
                            nextFileName,
                            item.originalName(),
                            item.mediaKind(),
                            item.mimeType(),
                            item.sizeBytes(),
                            item.trimmedPreview(),
                            "/api/media/" + newRel,
                            item.uploadedBy(),
                            item.createdAt(),
                            nextFolder,
                            newRel
                    ));
                    changed = true;
                } else {
                    updated.add(item);
                }
            }
            if (changed) {
                List<MediaAsset> immutable = List.copyOf(updated);
                writeIndexToDisk(immutable);
                this.assets = immutable;
            }
        } catch (IOException | RuntimeException ex) {
            log.warn("[media] Khong cap nhat duoc media-index.json sau khi chuan hoa ten video: {}", ex.getMessage());
        }
    }

    public void reloadFromDisk() {
        synchronized (indexLock) {
            normalizeVideoFolders();
            this.assets = loadIndex();
        }
    }

    private List<MediaAsset> loadIndex() {
        Path path = indexFile();
        if (!Files.exists(path)) {
            return List.of();
        }
        try {
            PersistedMediaIndex parsed = mapper.readValue(path.toFile(), PersistedMediaIndex.class);
            if (parsed == null || parsed.assets() == null) {
                return List.of();
            }
            return parsed.assets().stream()
                    .filter(item -> item != null && item.fileName() != null
                            && SAFE_FILE_NAME.matcher(item.fileName()).matches()
                            && isValidRelativePath(item.relativePath()))
                    .limit(MAX_ASSETS)
                    .toList();
        } catch (RuntimeException ex) {
            log.warn("[media] Tep {} hong ({}), khoi tao danh sach rong.", path, ex.getMessage());
            return List.of();
        }
    }

    private void writeIndexToDisk(List<MediaAsset> nextAssets) throws IOException {
        Path file = indexFile();
        Path dir = file.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = Files.createTempFile(dir, "media-index", ".tmp");
        try {
            mapper.writerWithDefaultPrettyPrinter()
                    .writeValue(temp.toFile(), new PersistedMediaIndex(nextAssets));
            moveAtomically(temp, file);
        } finally {
            quietDelete(temp);
        }
    }

    private static void moveAtomically(Path src, Path dst) throws IOException {
        try {
            Files.move(src, dst, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
        } catch (AtomicMoveNotSupportedException ex) {
            Files.move(src, dst, StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static void quietDelete(Path path) {
        try {
            Files.deleteIfExists(path);
        } catch (IOException ignored) {}
    }

    private static void quietDeleteRecursive(Path dir) {
        if (dir == null || !Files.exists(dir)) {
            return;
        }
        try (Stream<Path> walk = Files.walk(dir)) {
            walk.sorted(Comparator.reverseOrder()).forEach(AdminMediaService::quietDelete);
        } catch (IOException ignored) {}
    }

    private void deleteLinkedHlsOutputs(String sourceRelativePath) {
        if (sourceRelativePath == null || sourceRelativePath.isBlank()) {
            return;
        }
        hlsJobs.entrySet().removeIf(entry -> {
            HlsTranscodeJob job = entry.getValue();
            if (job != null && sourceRelativePath.equals(job.sourcePath())) {
                Path jobDir = mediaDir().resolve("hls/" + job.jobId()).normalize();
                if (jobDir.startsWith(mediaDir().normalize())) {
                    quietDeleteRecursive(jobDir);
                }
                return true;
            }
            return false;
        });

        Path hlsRoot = mediaDir().resolve("hls").normalize();
        if (!Files.isDirectory(hlsRoot)) {
            return;
        }
        try (Stream<Path> children = Files.list(hlsRoot)) {
            children.filter(Files::isDirectory).forEach(subDir -> {
                Path marker = subDir.resolve(".source");
                if (!Files.isRegularFile(marker)) return;
                try {
                    String recorded = Files.readString(marker, StandardCharsets.UTF_8).trim();
                    if (sourceRelativePath.equals(recorded)) {
                        quietDeleteRecursive(subDir);
                    }
                } catch (IOException ignored) {}
            });
        } catch (IOException ignored) {}
    }

    public record MediaAsset(
            String id,
            String fileName,
            String originalName,
            String mediaKind,
            String mimeType,
            long sizeBytes,
            boolean trimmedPreview,
            String publicUrl,
            String uploadedBy,
            String createdAt,
            String folder,
            String relativePath
    ) {
        public MediaAsset(
                String id,
                String fileName,
                String originalName,
                String mediaKind,
                String mimeType,
                long sizeBytes,
                boolean trimmedPreview,
                String publicUrl,
                String uploadedBy,
                String createdAt
        ) {
            this(
                    id, fileName, originalName, mediaKind, mimeType, sizeBytes,
                    trimmedPreview, publicUrl, uploadedBy, createdAt, "", fileName
            );
        }

        @JsonCreator
        public static MediaAsset fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("fileName") String fileName,
                @JsonProperty("originalName") String originalName,
                @JsonProperty("mediaKind") String mediaKind,
                @JsonProperty("mimeType") String mimeType,
                @JsonProperty("sizeBytes") Long sizeBytes,
                @JsonProperty("trimmedPreview") Boolean trimmedPreview,
                @JsonProperty("publicUrl") String publicUrl,
                @JsonProperty("uploadedBy") String uploadedBy,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("folder") String folder,
                @JsonProperty("relativePath") String relativePath
        ) {
            String safeFolder = (folder == null || folder.isBlank() || !ALLOWED_FOLDERS.contains(folder.trim()))
                    ? ""
                    : folder.trim();
            String safeRel = (relativePath == null || relativePath.isBlank())
                    ? (safeFolder.isEmpty() ? fileName : safeFolder + "/" + fileName)
                    : relativePath.trim();
            String safeUrl = (publicUrl == null || publicUrl.isBlank())
                    ? "/api/media/" + safeRel
                    : publicUrl;
            return new MediaAsset(
                    id, fileName, originalName, mediaKind, mimeType,
                    sizeBytes == null ? 0L : sizeBytes,
                    Boolean.TRUE.equals(trimmedPreview),
                    safeUrl, uploadedBy, createdAt,
                    safeFolder, safeRel
            );
        }
    }

    /**
     * Dung lenh ffmpeg chuyen doi video trailer sang chuan HLS fMP4 (media.m3u8 + init.mp4 + seg-XXX.m4s)
     * voi phan doan 3 giay, ho tro tat am thanh (-an) cho banner tu chay de tiet kiem bang thong.
     */
    static List<String> buildHlsFmp4Args(String ffmpegBin, Path src, Path outputDir,
                                        boolean trimTo25s, boolean muteAudio, int segmentSec) {
        int safeSeg = Math.max(2, Math.min(4, segmentSec));
        List<String> cmd = new ArrayList<>();
        cmd.add(ffmpegBin);
        cmd.add("-y");
        cmd.add("-nostdin");
        cmd.add("-i");
        cmd.add(src.toString());
        if (trimTo25s) {
            cmd.add("-t");
            cmd.add("25");
        }
        cmd.add("-map");
        cmd.add("0:v:0");
        if (!muteAudio) {
            cmd.add("-map");
            cmd.add("0:a:0?");
        }
        cmd.add("-vf");
        cmd.add(buildScaleFilter(0, 0));
        cmd.add("-c:v");
        cmd.add("libx264");
        cmd.add("-pix_fmt");
        cmd.add("yuv420p");
        cmd.add("-preset");
        cmd.add("veryfast");
        cmd.add("-crf");
        cmd.add("24");
        cmd.add("-g");
        cmd.add("48");
        cmd.add("-keyint_min");
        cmd.add("48");
        cmd.add("-sc_threshold");
        cmd.add("0");
        cmd.add("-threads");
        cmd.add("2");
        if (muteAudio) {
            cmd.add("-an");
        } else {
            cmd.add("-c:a");
            cmd.add("aac");
            cmd.add("-b:a");
            cmd.add("96k");
            cmd.add("-ac");
            cmd.add("2");
        }
        cmd.add("-f");
        cmd.add("hls");
        cmd.add("-hls_time");
        cmd.add(String.valueOf(safeSeg));
        cmd.add("-hls_playlist_type");
        cmd.add("vod");
        cmd.add("-hls_segment_type");
        cmd.add("fmp4");
        cmd.add("-hls_fmp4_init_filename");
        cmd.add("init.mp4");
        cmd.add("-hls_segment_filename");
        cmd.add(outputDir.resolve("seg-%03d.m4s").toString());
        cmd.add(outputDir.resolve("media.m3u8").toString());
        return List.copyOf(cmd);
    }

    /** Dua tac vu chuyen HLS fMP4 vao hang doi don luong nen de khong nghen HTTP hay qua tai CPU VPS. */
    public HlsTranscodeJob enqueueHlsFmp4Conversion(String relativePath, boolean trimTo25s, boolean muteAudio) {
        String cleanPath = validateRelativePath(relativePath);
        Path src = resolveReadableMediaPath(cleanPath);
        if (src == null) {
            throw new ResourceNotFoundException("MEDIA_NOT_FOUND", "Không tìm thấy tệp media '" + cleanPath + "'.");
        }
        String jobId = "hls-" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
        String outRelDir = "hls/" + jobId;
        Path outDir = mediaDir().resolve(outRelDir).normalize();
        String playlistRel = outRelDir + "/media.m3u8";
        HlsTranscodeJob queued = new HlsTranscodeJob(
                jobId, cleanPath, "QUEUED", "/api/media/" + playlistRel, muteAudio, trimTo25s, null, Instant.now().toString()
        );
        if (hlsJobs.size() > 200) {
            hlsJobs.entrySet().removeIf(e -> !"QUEUED".equals(e.getValue().status()) && !"RUNNING".equals(e.getValue().status()));
        }
        hlsJobs.put(jobId, queued);

        hlsWorker.submit(() -> runHlsTranscodeJob(jobId, src, outDir, cleanPath, playlistRel, trimTo25s, muteAudio));
        return queued;
    }

    public HlsTranscodeJob getHlsJobStatus(String jobId) {
        if (jobId == null || jobId.isBlank()) {
            return null;
        }
        return hlsJobs.get(jobId.trim());
    }

    private void runHlsTranscodeJob(String jobId, Path src, Path outDir, String sourcePath,
                                    String playlistRel, boolean trimTo25s, boolean muteAudio) {
        hlsJobs.put(jobId, new HlsTranscodeJob(
                jobId, sourcePath, "RUNNING", "/api/media/" + playlistRel, muteAudio, trimTo25s, null, Instant.now().toString()
        ));
        boolean acquired = false;
        try {
            Files.createDirectories(outDir);
            Files.writeString(outDir.resolve(".source"), sourcePath, StandardCharsets.UTF_8);
            acquired = ffmpegSemaphore.tryAcquire(FFMPEG_TIMEOUT_SECONDS, TimeUnit.SECONDS);
            if (!acquired) {
                throw new IllegalStateException("Hết thời gian chờ hàng đợi FFmpeg.");
            }
            Process process = new ProcessBuilder(buildHlsFmp4Args(ffmpegBin, src, outDir, trimTo25s, muteAudio, 3))
                    .redirectError(ProcessBuilder.Redirect.DISCARD)
                    .redirectOutput(ProcessBuilder.Redirect.DISCARD)
                    .start();
            if (!process.waitFor(FFMPEG_TIMEOUT_SECONDS, TimeUnit.SECONDS)) {
                process.destroyForcibly();
                throw new IllegalStateException("Quá thời gian xử lý FFmpeg.");
            }
            Path m3u8 = outDir.resolve("media.m3u8");
            if (process.exitValue() != 0 || !Files.isRegularFile(m3u8)) {
                throw new IllegalStateException("FFmpeg kết thúc với mã lỗi " + process.exitValue());
            }
            hlsJobs.put(jobId, new HlsTranscodeJob(
                    jobId, sourcePath, "READY", "/api/media/" + playlistRel, muteAudio, trimTo25s, null, Instant.now().toString()
            ));
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            quietDeleteRecursive(outDir);
            hlsJobs.put(jobId, new HlsTranscodeJob(
                    jobId, sourcePath, "FAILED", "/api/media/" + playlistRel, muteAudio, trimTo25s, "Tác vụ bị gián đoạn.", Instant.now().toString()
            ));
        } catch (IOException | RuntimeException ex) {
            log.warn("[media-hls] Loi chuyen doi {}: {}", sourcePath, ex.getMessage());
            quietDeleteRecursive(outDir);
            hlsJobs.put(jobId, new HlsTranscodeJob(
                    jobId, sourcePath, "FAILED", "/api/media/" + playlistRel, muteAudio, trimTo25s, ex.getMessage(), Instant.now().toString()
            ));
        } finally {
            if (acquired) {
                ffmpegSemaphore.release();
            }
        }
    }

    @PreDestroy
    public void shutdown() {
        hlsWorker.shutdownNow();
    }

    public record HlsTranscodeJob(
            String jobId,
            String sourcePath,
            String status,
            String playlistUrl,
            boolean muted,
            boolean trimmedPreview,
            String error,
            String updatedAt
    ) {}

    public record PersistedMediaIndex(List<MediaAsset> assets) {}
}
