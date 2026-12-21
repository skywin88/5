package com.rapphim.warehouse.adult.upload;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.CompletedPart;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.UPLOADER_ALLOWED_TYPES;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.categoryFolderForType;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.detectImageMime;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeSha256;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeVideoType;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeVideoVisibility;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.resolveSafeFallbackPath;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.sanitizeTags;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.slugify;

/**
 * Quan ly quy trinh tai video 18+ cua nguoi dong gop: khoi tao multipart R2,
 * kiem tra hash chan, anh poster, 4 cam ket phap ly va dua vao hang doi transcode.
 */
@Service
public class AdultUploadService {

    private static final Logger log = LoggerFactory.getLogger(AdultUploadService.class);
    private static final long PART_SIZE_BYTES = 10L * 1024 * 1024;
    private static final long MAX_POSTER_BYTES = 5L * 1024 * 1024;
    private static final int PRESIGN_TTL_SEC = 3600;
    private static final Set<String> ALLOWED_VIDEO_EXTS = Set.of("mp4", "mov", "mkv", "webm", "m4v");

    private final AdultWarehouseStore store;
    private final AdultSettingsService settingsService;
    private final R2S3Client r2Client;

    public AdultUploadService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            R2S3Client r2Client
    ) {
        this.store = store;
        this.settingsService = settingsService;
        this.r2Client = r2Client;
    }

    public record UploadInitInput(
            @JsonAlias({"fileName"}) String filename,
            @JsonAlias({"sizeBytes", "fileSizeBytes"}) long sizeBytes,
            @JsonAlias({"contentType"}) String mimeType,
            String type,
            String title,
            String description,
            String categorySlug,
            List<String> tags,
            Integer durationSec,
            String posterFileName,
            String posterContentType,
            String visibility
    ) {
        public UploadInitInput(
                String filename, long sizeBytes, String mimeType, String type,
                String title, String description, String categorySlug, List<String> tags,
                Integer durationSec, String posterFileName, String posterContentType
        ) {
            this(filename, sizeBytes, mimeType, type, title, description, categorySlug, tags,
                    durationSec, posterFileName, posterContentType, "PUBLIC");
        }

        public UploadInitInput(
                String filename, long sizeBytes, String mimeType, String type,
                String title, String description, String categorySlug, List<String> tags
        ) {
            this(filename, sizeBytes, mimeType, type, title, description, categorySlug, tags, null, null, null, "PUBLIC");
        }
    }

    public record PresignedPartUrl(int partNumber, String url) {}

    public record UploadInitResult(
            long videoId,
            String slug,
            String rawKey,
            String uploadId,
            long partSizeBytes,
            List<PresignedPartUrl> presignedPartUrls,
            boolean directUploadFallback,
            String uploadMode,
            String uploadUrl,
            String method,
            Map<String, String> headers,
            String r2Key,
            String posterUploadUrl,
            Map<String, String> posterHeaders,
            String posterR2Key,
            String multipartEndpoint
    ) {
        public UploadInitResult(
                long videoId, String slug, String rawKey, String uploadId,
                long partSizeBytes, List<PresignedPartUrl> presignedPartUrls, boolean directUploadFallback
        ) {
            this(videoId, slug, rawKey, uploadId, partSizeBytes, presignedPartUrls, directUploadFallback,
                    directUploadFallback ? "local_multipart" : "r2_presigned",
                    null, "PUT", Map.of(), rawKey, null, Map.of(), null,
                    directUploadFallback ? "/api/adult/videos/" + videoId + "/upload-local" : null);
        }
    }

    public record PartUrlsResult(List<PresignedPartUrl> presignedPartUrls, boolean directUploadFallback) {}

    public record UploadCompletePart(int partNumber, String eTag) {}

    public record UploadCompleteInput(List<UploadCompletePart> parts, String sha256) {}

    public record DeclarationInput(
            @JsonAlias({"allParticipantsAdult"}) boolean consentAdult18,
            @JsonAlias({"noProhibitedContent"}) boolean consentParticipants,
            @JsonAlias({"copyrightAuthorized"}) boolean consentRights,
            @JsonAlias({"legalResponsibilityAccepted"}) boolean consentTerms
    ) {}

    public record VideoSubmitInput(
            String title,
            String description,
            String categorySlug,
            List<String> tags,
            String r2Key,
            String posterR2Key,
            String posterUrl,
            Integer durationSec,
            Long fileSizeBytes,
            DeclarationInput declaration,
            String visibility
    ) {
        public VideoSubmitInput(
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String r2Key,
                String posterR2Key,
                String posterUrl,
                Integer durationSec,
                Long fileSizeBytes,
                DeclarationInput declaration
        ) {
            this(title, description, categorySlug, tags, r2Key, posterR2Key, posterUrl,
                    durationSec, fileSizeBytes, declaration, null);
        }
    }

    public record SubmitResult(AdultVideoRecord video, AdultTranscodeJobRecord job) {
        @JsonProperty("id")
        public long id() {
            return video != null ? video.id() : 0L;
        }

        @JsonProperty("slug")
        public String slug() {
            return video != null ? video.slug() : "";
        }
    }

    public record VideoMetadataPatchInput(
            String title,
            String description,
            String categorySlug,
            List<String> tags,
            String visibility
    ) {
        public VideoMetadataPatchInput(
                String title,
                String description,
                String categorySlug,
                List<String> tags
        ) {
            this(title, description, categorySlug, tags, null);
        }
    }

    public List<AdultCategoryRecord> listCategories(boolean includeHentai) {
        return store.listCategories(false, includeHentai);
    }

    public UploadInitResult initUpload(String userId, UploadInitInput input) {
        requireApprovedUploader(userId);
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin khởi tạo tải lên.");
        }

        String type = hasText(input.type()) ? normalizeVideoType(input.type()) : "REELS";
        if ("HENTAI".equals(type)) {
            throw new AdultStatusException(
                    HttpStatus.FORBIDDEN,
                    "FORBIDDEN_CATEGORY",
                    "Người đóng góp chỉ được đăng Reels hoặc Phim 18+, mục Hentai chỉ dành cho Admin."
            );
        }
        if (!UPLOADER_ALLOWED_TYPES.contains(type)) {
            throw new IllegalArgumentException("Loại video phải là REELS hoặc MOVIE_18.");
        }

        String catSlug = cleanText(input.categorySlug(), 64, "REELS".equals(type) ? "reels" : "phim-18")
                .toLowerCase(Locale.ROOT);
        if ("hentai".equals(catSlug)) {
            throw new AdultStatusException(
                    HttpStatus.FORBIDDEN,
                    "FORBIDDEN_CATEGORY",
                    "Người đóng góp chỉ được đăng Reels hoặc Phim 18+, mục Hentai chỉ dành cho Admin."
            );
        }
        AdultCategoryRecord cat = store.findCategory(catSlug)
                .filter(AdultCategoryRecord::enabled)
                .orElseThrow(() -> new IllegalArgumentException("Danh mục '" + catSlug + "' không tồn tại hoặc đang tắt."));

        String cleanFilename = cleanVideoFilename(input.filename());
        String fallbackTitle = cleanFilename.replaceFirst("\\.[^.]+$", "");
        String title = cleanText(input.title(), 255, fallbackTitle);
        if (title.isEmpty()) {
            throw new IllegalArgumentException("Tiêu đề video không được để trống.");
        }
        String description = cleanText(input.description(), 4000, "");
        List<String> tags = sanitizeTags(input.tags());
        int durationSec = input.durationSec() != null ? Math.max(0, input.durationSec()) : 0;

        AdultSettings settings = settingsService.getSettings();
        int maxMb = "REELS".equals(type) ? settings.maxReelSizeMb() : settings.maxMovieSizeMb();
        long maxBytes = (long) maxMb * 1024L * 1024L;
        if (input.sizeBytes() <= 0) {
            throw new IllegalArgumentException("Dung lượng tệp video phải lớn hơn 0.");
        }
        if (input.sizeBytes() > maxBytes) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "FILE_TOO_LARGE",
                    "Dung lượng video vượt quá giới hạn tối đa (" + maxMb + "MB)."
            );
        }

        String rawToken = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
        String categoryFolder = categoryFolderForType(type);
        String visibility = normalizeVideoVisibility(input.visibility());
        String now = nowIso();

        AdultVideoRecord created = store.write(m -> {
            long videoId = m.nextVideoId++;
            String baseSlug = slugify(title, "video-" + videoId);
            String slug = baseSlug + "-" + videoId;
            String rawKey = R2S3Client.rawKey(categoryFolder, String.valueOf(videoId), rawToken, cleanFilename);
            AdultVideoRecord rec = new AdultVideoRecord(
                    videoId, slug, type, title, description, cat.slug(), tags,
                    userId, "user_upload", "UPLOADING",
                    durationSec, 0, 0, "horizontal", input.sizeBytes(), null,
                    rawKey, "", "", "", "", "", "",
                    false, List.of(), 0, rawToken, "", false,
                    false, false, false, false, "", "", "",
                    0L, 0L, 0L, 0L, null, now, now, List.of(), visibility
            );
            m.videos.add(rec);
            return rec;
        });

        R2Config r2Cfg = r2Client.resolveConfig();
        String uploadId;
        List<PresignedPartUrl> partUrls;
        boolean directFallback;
        String uploadMode;
        String singlePutUrl = null;
        Map<String, String> uploadHeaders = Map.of();
        String posterPutUrl = null;
        Map<String, String> posterHeaders = Map.of();
        String posterR2Key = null;
        String multipartEndpoint = null;

        if (r2Cfg.isConfigured()) {
            String mime = hasText(input.mimeType()) ? input.mimeType().trim() : "video/mp4";
            uploadId = r2Client.createMultipartUpload(r2Cfg, created.rawKey(), mime);
            int partCount = (int) Math.max(1L, Math.min(10_000L, (input.sizeBytes() + PART_SIZE_BYTES - 1) / PART_SIZE_BYTES));
            List<PresignedPartUrl> urls = new ArrayList<>(partCount);
            for (int p = 1; p <= partCount; p++) {
                urls.add(new PresignedPartUrl(p, r2Client.presignUploadPart(r2Cfg, created.rawKey(), uploadId, p, PRESIGN_TTL_SEC)));
            }
            partUrls = List.copyOf(urls);
            directFallback = false;
            uploadMode = "r2_presigned";
            singlePutUrl = r2Client.presignPutObject(r2Cfg, created.rawKey(), PRESIGN_TTL_SEC);
            uploadHeaders = Map.of("Content-Type", mime);
            if (hasText(input.posterFileName())) {
                String pExt = inferImageExt(input.posterFileName(), input.posterContentType());
                posterR2Key = "adult-private/posters/" + created.id() + "/" + UUID.randomUUID() + "." + pExt;
                posterPutUrl = r2Client.presignPutObject(r2Cfg, posterR2Key, PRESIGN_TTL_SEC);
                posterHeaders = Map.of("Content-Type", hasText(input.posterContentType()) ? input.posterContentType().trim() : "image/jpeg");
            }
        } else {
            uploadId = "local-" + UUID.randomUUID();
            partUrls = List.of();
            directFallback = true;
            uploadMode = "local_multipart";
            multipartEndpoint = "/api/adult/videos/" + created.id() + "/upload-local";
        }

        AdultVideoRecord updated = store.write(m -> {
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord v = m.videos.get(i);
                if (v.id() == created.id()) {
                    AdultVideoRecord next = new AdultVideoRecord(
                            v.id(), v.slug(), v.type(), v.title(), v.description(), v.categorySlug(), v.tags(),
                            v.uploaderUserId(), v.sourceKind(), v.status(),
                            v.durationSec(), v.width(), v.height(), v.orientation(), v.fileSizeBytes(), v.sha256Hash(),
                            v.rawKey(), v.privateHlsPrefix(), v.publicHlsPrefix(), v.posterUrl(), v.thumbUrl(),
                            v.previewUrl(), v.hlsMasterUrl(), v.customPoster(), v.candidatePosterKeys(),
                            v.segmentCount(), v.privateToken(), uploadId, v.autoSubmitted(),
                            v.consentAdult18(), v.consentParticipants(), v.consentRights(), v.consentTerms(),
                            v.moderationReason(), v.moderationNotes(), v.r2Fingerprint(),
                            v.viewCount(), v.likeCount(), v.dislikeCount(), v.commentCount(),
                            v.publishedAt(), v.createdAt(), nowIso(), v.episodes(), v.visibility()
                    );
                    m.videos.set(i, next);
                    return next;
                }
            }
            return created;
        });

        store.syncVideoToDb(updated);
        return new UploadInitResult(
                updated.id(), updated.slug(), updated.rawKey(), uploadId,
                PART_SIZE_BYTES, partUrls, directFallback,
                uploadMode, singlePutUrl, "PUT", uploadHeaders, updated.rawKey(),
                posterPutUrl, posterHeaders, posterR2Key, multipartEndpoint
        );
    }

    /** Luu tep video tai len cuc bo khi R2 chua cau hinh va tinh SHA-256 kiem tra danh sach chan. */
    public AdultVideoRecord uploadLocal(String userId, long videoId, MultipartFile file) {
        AdultVideoRecord video = requireOwnedVideo(userId, videoId);
        if (!"UPLOADING".equals(video.status()) && !"DRAFT".equals(video.status())) {
            throw new AdultStatusException(HttpStatus.CONFLICT, "INVALID_VIDEO_STATUS",
                    "Video không ở trạng thái có thể tải tệp lên.");
        }
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Thiếu tệp video tải lên.");
        }
        cleanVideoFilename(file.getOriginalFilename());

        AdultSettings settings = settingsService.getSettings();
        int maxMb = "REELS".equals(video.type()) ? settings.maxReelSizeMb() : settings.maxMovieSizeMb();
        long maxBytes = (long) maxMb * 1024L * 1024L;
        if (file.getSize() > maxBytes) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "FILE_TOO_LARGE",
                    "Dung lượng video vượt quá giới hạn tối đa (" + maxMb + "MB).");
        }

        Path target = resolveSafeFallbackPath(store.dataDir().resolve("adult-raw-fallback"), video.rawKey());
        long totalBytes = 0L;
        String sha256;
        try {
            Path parent = target.getParent();
            if (parent != null) Files.createDirectories(parent);
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[8192];
            try (InputStream in = file.getInputStream(); OutputStream out = Files.newOutputStream(target)) {
                int read;
                while ((read = in.read(buf)) != -1) {
                    totalBytes += read;
                    if (totalBytes > maxBytes) {
                        throw new AdultStatusException(HttpStatus.BAD_REQUEST, "FILE_TOO_LARGE",
                                "Dung lượng video vượt quá giới hạn tối đa (" + maxMb + "MB).");
                    }
                    md.update(buf, 0, read);
                    out.write(buf, 0, read);
                }
            }
            sha256 = HexFormat.of().formatHex(md.digest());
        } catch (AdultStatusException ex) {
            deleteQuietly(target);
            throw ex;
        } catch (IOException | NoSuchAlgorithmException ex) {
            deleteQuietly(target);
            throw new IllegalStateException("Không lưu được tệp video cục bộ: " + ex.getMessage(), ex);
        }

        if (store.isHashBlocked(sha256)) {
            deleteQuietly(target);
            AdultVideoRecord rejected = replaceVideo(videoId, v -> v.withModeration(
                    "REJECTED", "Tệp vi phạm nằm trong danh sách hash bị chặn.", "blocked_hash", nowIso()));
            store.syncVideoToDb(rejected);
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "BLOCKED_CONTENT_HASH",
                    "Tệp video này bị từ chối vì mã SHA-256 nằm trong danh sách chặn.");
        }

        long finalSize = totalBytes;
        AdultVideoRecord updated = replaceVideo(videoId, v -> new AdultVideoRecord(
                v.id(), v.slug(), v.type(), v.title(), v.description(), v.categorySlug(), v.tags(),
                v.uploaderUserId(), v.sourceKind(), "DRAFT",
                v.durationSec(), v.width(), v.height(), v.orientation(), finalSize, sha256,
                v.rawKey(), v.privateHlsPrefix(), v.publicHlsPrefix(), v.posterUrl(), v.thumbUrl(),
                v.previewUrl(), v.hlsMasterUrl(), v.customPoster(), v.candidatePosterKeys(),
                v.segmentCount(), v.privateToken(), v.uploadId(), v.autoSubmitted(),
                v.consentAdult18(), v.consentParticipants(), v.consentRights(), v.consentTerms(),
                v.moderationReason(), v.moderationNotes(), v.r2Fingerprint(),
                v.viewCount(), v.likeCount(), v.dislikeCount(), v.commentCount(),
                v.publishedAt(), v.createdAt(), nowIso(), v.episodes(),
                v.visibility()
        ));
        store.syncVideoToDb(updated);
        return updated;
    }

    public PartUrlsResult issuePartUrls(String userId, long videoId, List<Integer> partNumbers) {
        AdultVideoRecord video = requireOwnedVideo(userId, videoId);
        if (!"UPLOADING".equals(video.status())) {
            throw new AdultStatusException(HttpStatus.CONFLICT, "INVALID_VIDEO_STATUS",
                    "Video không ở trạng thái đang tải lên.");
        }
        R2Config r2Cfg = r2Client.resolveConfig();
        if (!r2Cfg.isConfigured() || !hasText(video.uploadId()) || video.uploadId().startsWith("local-")) {
            return new PartUrlsResult(List.of(), true);
        }
        if (partNumbers == null || partNumbers.isEmpty()) {
            throw new IllegalArgumentException("Danh sách partNumbers không được rỗng.");
        }
        List<PresignedPartUrl> urls = new ArrayList<>();
        for (Integer p : partNumbers) {
            if (p == null || p < 1 || p > 10_000) {
                throw new IllegalArgumentException("Số thứ tự part không hợp lệ.");
            }
            urls.add(new PresignedPartUrl(p, r2Client.presignUploadPart(
                    r2Cfg, video.rawKey(), video.uploadId(), p, PRESIGN_TTL_SEC)));
        }
        return new PartUrlsResult(List.copyOf(urls), false);
    }

    public AdultVideoRecord completeUpload(String userId, long videoId, UploadCompleteInput input) {
        AdultVideoRecord video = requireOwnedVideo(userId, videoId);
        String sha256 = input != null && hasText(input.sha256()) ? normalizeSha256(input.sha256()) : null;
        if (sha256 != null && store.isHashBlocked(sha256)) {
            AdultVideoRecord rejected = replaceVideo(videoId, v -> v.withModeration(
                    "REJECTED", "Tệp vi phạm nằm trong danh sách hash bị chặn.", "blocked_hash", nowIso()));
            store.syncVideoToDb(rejected);
            throw new AdultStatusException(
                    HttpStatus.FORBIDDEN,
                    "BLOCKED_CONTENT_HASH",
                    "Tệp video này bị từ chối vì mã SHA-256 nằm trong danh sách chặn."
            );
        }

        R2Config r2Cfg = r2Client.resolveConfig();
        if (r2Cfg.isConfigured() && hasText(video.uploadId()) && !video.uploadId().startsWith("local-")) {
            if (input == null || input.parts() == null || input.parts().isEmpty()) {
                throw new IllegalArgumentException("Thiếu danh sách part hoàn tất multipart R2.");
            }
            List<CompletedPart> completedParts = input.parts().stream()
                    .map(p -> new CompletedPart(p.partNumber(), p.eTag()))
                    .toList();
            r2Client.completeMultipartUpload(r2Cfg, video.rawKey(), video.uploadId(), completedParts);
        }

        AdultVideoRecord updated = replaceVideo(videoId, v -> v.withUploadCompleted(sha256, nowIso()));
        store.syncVideoToDb(updated);
        return updated;
    }

    public AdultVideoRecord uploadPoster(String userId, long videoId, MultipartFile file) {
        requireOwnedVideo(userId, videoId);
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Thiếu tệp ảnh poster.");
        }
        if (file.getSize() > MAX_POSTER_BYTES) {
            throw new IllegalArgumentException("Ảnh poster không được vượt quá 5MB.");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new IllegalArgumentException("Không đọc được tệp ảnh poster.");
        }
        String mime = detectImageMime(bytes);
        if (mime == null) {
            throw new AdultStatusException(HttpStatus.BAD_REQUEST, "INVALID_FILE_TYPE",
                    "Poster chỉ chấp nhận ảnh JPEG, PNG hoặc WEBP.");
        }
        String ext = switch (mime) {
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            default -> "jpg";
        };
        String posterKey = "adult-private/posters/" + videoId + "/" + UUID.randomUUID() + "." + ext;
        R2Config r2Cfg = r2Client.resolveConfig();
        String storedRef;
        if (r2Cfg.isConfigured()) {
            r2Client.putObject(r2Cfg, posterKey, mime, bytes);
            storedRef = hasText(r2Cfg.publicDomain()) ? r2Cfg.publicDomain() + "/" + posterKey : posterKey;
        } else {
            try {
                Path target = resolveSafeFallbackPath(store.dataDir().resolve("adult-private-fallback"), posterKey);
                Path parent = target.getParent();
                if (parent != null) Files.createDirectories(parent);
                Files.write(target, bytes);
            } catch (IOException ex) {
                throw new IllegalStateException("Không lưu được ảnh poster cục bộ: " + ex.getMessage(), ex);
            }
            storedRef = posterKey;
        }

        AdultVideoRecord updated = replaceVideo(videoId, v -> v.withPoster(storedRef, true, nowIso()));
        store.syncVideoToDb(updated);
        return updated;
    }

    public AdultVideoRecord saveDeclaration(String userId, long videoId, DeclarationInput input) {
        requireOwnedVideo(userId, videoId);
        if (input == null || !input.consentAdult18() || !input.consentParticipants()
                || !input.consentRights() || !input.consentTerms()) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "CONSENT_REQUIRED",
                    "Bạn phải xác nhận đầy đủ cả 4 cam kết pháp lý và độ tuổi 18+."
            );
        }
        AdultVideoRecord updated = replaceVideo(videoId, v -> v.withConsents(true, true, true, true, nowIso()));
        store.syncVideoToDb(updated);
        return updated;
    }

    public SubmitResult submit(String userId, long videoId) {
        return submit(userId, videoId, null);
    }

    public SubmitResult submit(String userId, long videoId, VideoSubmitInput body) {
        requireApprovedUploader(userId);
        AdultVideoRecord video = requireOwnedVideo(userId, videoId);
        if (body != null) {
            if (body.declaration() != null) {
                saveDeclaration(userId, videoId, body.declaration());
            }
            applySubmitUpdates(videoId, body);
            video = requireOwnedVideo(userId, videoId);
        }
        if (!video.hasAllConsents()) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "CONSENT_REQUIRED",
                    "Vui lòng hoàn tất cam kết pháp lý trước khi gửi duyệt."
            );
        }
        if ("UPLOADING".equals(video.status())) {
            R2Config r2Cfg = r2Client.resolveConfig();
            boolean hasSinglePutPayload = body != null && hasText(body.r2Key())
                    && body.r2Key().trim().equals(video.rawKey()) && r2Cfg.isConfigured();
            if (!hasSinglePutPayload) {
                throw new AdultStatusException(
                        HttpStatus.CONFLICT,
                        "RAW_NOT_UPLOADED",
                        "Vui lòng hoàn tất tải tệp video gốc trước khi gửi xử lý."
                );
            }
            video = replaceVideo(videoId, v -> v.withUploadCompleted(v.sha256Hash(), nowIso()));
        }
        if ("QUEUED".equals(video.status()) || "PROCESSING".equals(video.status()) || "PUBLISHED".equals(video.status())) {
            throw new AdultStatusException(
                    HttpStatus.CONFLICT,
                    "ALREADY_SUBMITTED",
                    "Video đã được gửi xử lý hoặc đã xuất bản."
            );
        }

        String outputPrefix = buildHandleHlsPrefix(userId, video.id());
        String now = nowIso();

        SubmitResult result = store.write(m -> {
            AdultVideoRecord nextVideo = null;
            for (int i = 0; i < m.videos.size(); i++) {
                if (m.videos.get(i).id() == videoId) {
                    nextVideo = m.videos.get(i).withSubmitted(outputPrefix, now);
                    m.videos.set(i, nextVideo);
                    break;
                }
            }
            if (nextVideo == null) {
                throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
            }
            long jobId = m.nextJobId++;
            AdultTranscodeJobRecord job = new AdultTranscodeJobRecord(
                    jobId, videoId, nextVideo.rawKey(), outputPrefix,
                    "QUEUED", 0, null, "", null, null, now, now
            );
            m.jobs.add(job);
            return new SubmitResult(nextVideo, job);
        });

        store.syncVideoToDb(result.video());
        store.syncJobToDb(result.job());
        return result;
    }

    /** Gui duyet lai video sau khi nguoi dong gop chinh sua thong tin. */
    public AdultVideoRecord resubmit(String userId, long videoId, VideoMetadataPatchInput input) {
        AdultVideoRecord video = requireOwnedVideo(userId, videoId);
        if (!"DRAFT".equals(video.status())
                && !"CHANGES_REQUESTED".equals(video.status())
                && !"REJECTED".equals(video.status())) {
            throw new AdultStatusException(
                    HttpStatus.CONFLICT,
                    "INVALID_VIDEO_STATUS",
                    "Chỉ có thể gửi duyệt lại video ở trạng thái Nháp, Yêu cầu chỉnh sửa hoặc Bị từ chối."
            );
        }
        String nextCat = resolveAllowedCategory(video.categorySlug(), input != null ? input.categorySlug() : null);
        String nextTitle = input != null && hasText(input.title())
                ? cleanText(input.title(), 255, video.title()) : video.title();
        String nextDesc = input != null && input.description() != null
                ? cleanText(input.description(), 4000, "") : video.description();
        List<String> nextTags = input != null && input.tags() != null
                ? sanitizeTags(input.tags()) : video.tags();

        String nextVisibility = input != null && hasText(input.visibility())
                ? normalizeVideoVisibility(input.visibility()) : video.visibility();

        AdultVideoRecord updated = replaceVideo(videoId, v -> v.withMetadataEdited(
                nextTitle, nextDesc, nextCat, nextTags, "PENDING_REVIEW", null, nowIso())
                .withVisibility(nextVisibility, nowIso()));
        store.syncVideoToDb(updated);
        return updated;
    }

    private void applySubmitUpdates(long videoId, VideoSubmitInput body) {
        String resolvedCat = resolveAllowedCategory(null, body.categorySlug());
        replaceVideo(videoId, v -> {
            String nextTitle = hasText(body.title()) ? cleanText(body.title(), 255, v.title()) : v.title();
            String nextDesc = body.description() != null ? cleanText(body.description(), 4000, "") : v.description();
            String nextCat = resolvedCat != null ? resolvedCat : v.categorySlug();
            List<String> nextTags = body.tags() != null ? sanitizeTags(body.tags()) : v.tags();
            int nextDur = body.durationSec() != null ? Math.max(0, body.durationSec()) : v.durationSec();
            long nextSize = body.fileSizeBytes() != null && body.fileSizeBytes() > 0 ? body.fileSizeBytes() : v.fileSizeBytes();
            String nextPoster = v.posterUrl();
            boolean nextCustomPoster = v.customPoster();
            if (hasText(body.posterUrl())) {
                nextPoster = body.posterUrl().trim();
                nextCustomPoster = true;
            } else if (hasText(body.posterR2Key())) {
                R2Config cfg = r2Client.resolveConfig();
                nextPoster = hasText(cfg.publicDomain())
                        ? cfg.publicDomain() + "/" + body.posterR2Key().trim()
                        : body.posterR2Key().trim();
                nextCustomPoster = true;
            }
            String nextVisibility = hasText(body.visibility())
                    ? normalizeVideoVisibility(body.visibility())
                    : v.visibility();
            return new AdultVideoRecord(
                    v.id(), v.slug(), v.type(), nextTitle, nextDesc, nextCat, nextTags,
                    v.uploaderUserId(), v.sourceKind(), v.status(),
                    nextDur, v.width(), v.height(), v.orientation(), nextSize, v.sha256Hash(),
                    v.rawKey(), v.privateHlsPrefix(), v.publicHlsPrefix(), nextPoster, v.thumbUrl(),
                    v.previewUrl(), v.hlsMasterUrl(), nextCustomPoster, v.candidatePosterKeys(),
                    v.segmentCount(), v.privateToken(), v.uploadId(), v.autoSubmitted(),
                    v.consentAdult18(), v.consentParticipants(), v.consentRights(), v.consentTerms(),
                    v.moderationReason(), v.moderationNotes(), v.r2Fingerprint(),
                    v.viewCount(), v.likeCount(), v.dislikeCount(), v.commentCount(),
                    v.publishedAt(), v.createdAt(), nowIso(), v.episodes(), nextVisibility
            );
        });
    }

    private String resolveAllowedCategory(String fallbackCat, String rawCategory) {
        if (!hasText(rawCategory)) {
            return fallbackCat;
        }
        String candidate = rawCategory.trim().toLowerCase(Locale.ROOT);
        if ("hentai".equals(candidate)) {
            throw new AdultStatusException(
                    HttpStatus.FORBIDDEN,
                    "FORBIDDEN_CATEGORY",
                    "Người đóng góp chỉ được đăng Reels hoặc Phim 18+, mục Hentai chỉ dành cho Admin."
            );
        }
        store.findCategory(candidate)
                .filter(AdultCategoryRecord::enabled)
                .orElseThrow(() -> new IllegalArgumentException("Danh mục không hợp lệ."));
        return candidate;
    }

    private static String inferImageExt(String fileName, String contentType) {
        String low = (fileName + " " + contentType).toLowerCase(Locale.ROOT);
        if (low.contains("png")) return "png";
        if (low.contains("webp")) return "webp";
        return "jpg";
    }

    private String buildHandleHlsPrefix(String userId, long videoId) {
        return "adult-private/" + resolveUserHandleSegment(userId) + "/" + videoId + "/";
    }

    private String resolveUserHandleSegment(String userId) {
        String rawHandle = store.snapshot().socialProfiles().stream()
                .filter(p -> userId != null && userId.equals(p.userId()))
                .map(p -> p.handle() == null ? "" : p.handle())
                .findFirst()
                .orElse("");
        String cleanHandle = sanitizePrefixSegment(rawHandle.startsWith("@") ? rawHandle.substring(1) : rawHandle);
        if (!cleanHandle.isEmpty()) {
            return cleanHandle;
        }
        String cleanUser = sanitizePrefixSegment(userId);
        return cleanUser.isEmpty() ? "user-unknown" : "user-" + cleanUser;
    }

    private static String sanitizePrefixSegment(String raw) {
        if (!hasText(raw)) return "";
        String lower = raw.trim().toLowerCase(Locale.ROOT);
        String replaced = lower.replaceAll("[^a-z0-9_-]", "-").replaceAll("-{2,}", "-");
        while (replaced.startsWith("-")) replaced = replaced.substring(1);
        while (replaced.endsWith("-")) replaced = replaced.substring(0, replaced.length() - 1);
        return replaced.length() > 48 ? replaced.substring(0, 48) : replaced;
    }

    private static void deleteQuietly(Path path) {
        try {
            if (path != null) Files.deleteIfExists(path);
        } catch (IOException ignored) {
        }
    }

    public List<AdultVideoRecord> listMyVideos(String userId) {
        requireUserId(userId);
        return store.snapshot().videos().stream()
                .filter(v -> userId.equals(v.uploaderUserId()))
                .filter(v -> !"DELETED".equals(v.status()))
                .sorted(Comparator.comparingLong(AdultVideoRecord::id).reversed())
                .toList();
    }

    public AdultVideoRecord updateMyVideo(String userId, long videoId, VideoMetadataPatchInput input) {
        AdultVideoRecord video = requireOwnedVideo(userId, videoId);
        if (!"DRAFT".equals(video.status()) && !"CHANGES_REQUESTED".equals(video.status())) {
            throw new AdultStatusException(
                    HttpStatus.CONFLICT,
                    "INVALID_VIDEO_STATUS",
                    "Chỉ có thể chỉnh sửa video khi đang ở trạng thái Nháp hoặc Yêu cầu chỉnh sửa."
            );
        }
        if (input == null) {
            return video;
        }
        String nextCat = video.categorySlug();
        if (hasText(input.categorySlug())) {
            String candidate = input.categorySlug().trim().toLowerCase(Locale.ROOT);
            if ("hentai".equals(candidate)) {
                throw new AdultStatusException(
                        HttpStatus.FORBIDDEN,
                        "FORBIDDEN_CATEGORY",
                        "Người đóng góp chỉ được đăng Reels hoặc Phim 18+, mục Hentai chỉ dành cho Admin."
                );
            }
            store.findCategory(candidate)
                    .filter(AdultCategoryRecord::enabled)
                    .orElseThrow(() -> new IllegalArgumentException("Danh mục không hợp lệ."));
            nextCat = candidate;
        }

        String nextTitle = hasText(input.title()) ? cleanText(input.title(), 255, video.title()) : video.title();
        String nextDesc = input.description() != null ? cleanText(input.description(), 4000, "") : video.description();
        List<String> nextTags = input.tags() != null ? sanitizeTags(input.tags()) : video.tags();

        String resolvedCat = nextCat;
        String nextVisibility = hasText(input.visibility())
                ? normalizeVideoVisibility(input.visibility()) : video.visibility();
        AdultVideoRecord updated = replaceVideo(videoId, v -> v.withMetadataEdited(
                nextTitle, nextDesc, resolvedCat, nextTags, null, null, nowIso())
                .withVisibility(nextVisibility, nowIso()));
        store.syncVideoToDb(updated);
        return updated;
    }

    public void deleteMyVideo(String userId, long videoId) {
        AdultVideoRecord video = requireOwnedVideo(userId, videoId);
        R2Config r2Cfg = r2Client.resolveConfig();
        if (r2Cfg.isConfigured() && hasText(video.rawKey())) {
            try {
                r2Client.deleteObject(r2Cfg, video.rawKey());
            } catch (RuntimeException ex) {
                log.warn("[adult-upload] Xoa rawKey {} loi: {}", video.rawKey(), ex.getMessage());
            }
        }
        AdultVideoRecord deleted = replaceVideo(videoId, v -> v.withStatus("DELETED", nowIso()));
        store.syncVideoToDb(deleted);
    }

    // ------------------------------------------------------------------ Helpers

    private void requireApprovedUploader(String userId) {
        requireUserId(userId);
        if (!store.isUploaderApproved(userId)) {
            throw new AdultStatusException(
                    HttpStatus.FORBIDDEN,
                    "UPLOADER_NOT_APPROVED",
                    "Tài khoản chưa được duyệt quyền Người đóng góp 18+."
            );
        }
    }

    private AdultVideoRecord requireOwnedVideo(String userId, long videoId) {
        requireUserId(userId);
        AdultVideoRecord video = store.findVideoById(videoId)
                .filter(v -> !"DELETED".equals(v.status()))
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));
        if (!userId.equals(video.uploaderUserId())) {
            throw new AdultStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN",
                    "Bạn không có quyền thao tác trên video này.");
        }
        return video;
    }

    private AdultVideoRecord replaceVideo(long videoId, java.util.function.UnaryOperator<AdultVideoRecord> updater) {
        return store.write(m -> {
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord cur = m.videos.get(i);
                if (cur.id() == videoId) {
                    AdultVideoRecord next = updater.apply(cur);
                    m.videos.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
        });
    }

    private static void requireUserId(String userId) {
        if (!hasText(userId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập để tiếp tục.");
        }
    }

    private static String cleanVideoFilename(String raw) {
        if (!hasText(raw)) {
            throw new IllegalArgumentException("Tên tệp video không được để trống.");
        }
        String base = raw.trim().replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) base = base.substring(slash + 1);
        String sanitized = base.replaceAll("[^A-Za-z0-9._-]", "_");
        int dot = sanitized.lastIndexOf('.');
        String ext = dot > 0 ? sanitized.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        if (!ALLOWED_VIDEO_EXTS.contains(ext)) {
            throw new IllegalArgumentException("Định dạng tệp video chỉ hỗ trợ mp4, mov, mkv, webm, m4v.");
        }
        return sanitized.length() > 120 ? sanitized.substring(sanitized.length() - 120) : sanitized;
    }
}
