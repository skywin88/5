package com.rapphim.warehouse.adult.moderation;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultAuditRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultReportRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BannedTermRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BlockedHashRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ModerationReviewRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.TakedownRequestRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Object;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.AuthVerificationService;
import com.rapphim.warehouse.service.admin.AdminStudioModels;
import com.rapphim.warehouse.service.admin.AdminStudioModels.NavFooterConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserPatchInput;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import jakarta.annotation.PreDestroy;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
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
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.REPORT_TARGETS;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.VALID_VIDEO_TYPES;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.categoryFolderForType;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.detectImageMime;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.detectPreviewVideoMime;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.foldAsciiLower;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeSha256;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeVideoType;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.resolveSafeFallbackPath;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.sanitizeTags;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.slugify;

/**
 * Nghiep vu kiem duyet noi dung, xu ly ho so KYC, go khan cap,
 * danh sach chan hash/tu cam, bao cao vi pham va yeu cau go bo /phim18.
 */
@Service
public class AdultModerationService {

    private static final Logger log = LoggerFactory.getLogger(AdultModerationService.class);
    private static final long MAX_ADMIN_POSTER_BYTES = 10L * 1024 * 1024;
    private static final long MAX_PREVIEW_UPLOAD_BYTES = 5L * 1024 * 1024;
    private static final long MAX_BACKFILL_DOWNLOAD_BYTES = 200L * 1024 * 1024;
    private static final int MAX_BULK_REGENERATE_IDS = 200;
    private static final String PREVIEW_CACHE_CONTROL = "public, max-age=31536000, immutable";
    private static final HttpClient BACKFILL_HTTP_CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
    private static final Set<String> ALLOWED_ADMIN_VIDEO_EXTS = Set.of("mp4", "mov", "webm", "mkv", "m4v");
    private static final Set<String> ALLOWED_ADMIN_VIDEO_MIMES = Set.of(
            "video/mp4", "video/quicktime", "video/webm", "video/x-matroska", "video/matroska",
            "video/x-m4v", "application/octet-stream"
    );
    private static final Set<String> ALLOWED_POSTER_EXTS = Set.of("jpg", "jpeg", "png", "webp");
    private static final List<String> CHILD_SAFETY_KEYWORDS = List.of(
            "csam", "minor", "underage", "child", "tre em", "vi thanh nien", "duoi 18", "18-", "loli", "shota"
    );

    private final AdultWarehouseStore store;
    private final AdultProperties adultProperties;
    private final R2S3Client r2Client;
    private final ObjectMapper mapper;
    private final AuditService auditService;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AuthVerificationService> authVerificationProvider;
    private final ObjectProvider<AdminStudioService> studioProvider;
    private final ObjectProvider<AdultSettingsService> settingsProvider;
    private final ExecutorService backfillExecutor;
    private final AtomicBoolean backfillRunning = new AtomicBoolean(false);
    private final AtomicBoolean backfillStopRequested = new AtomicBoolean(false);
    private final AtomicReference<PreviewBackfillStatus> backfillStatus =
            new AtomicReference<>(PreviewBackfillStatus.idle());

    public AdultModerationService(
            AdultWarehouseStore store,
            AdultProperties adultProperties,
            R2S3Client r2Client,
            ObjectMapper mapper,
            AuditService auditService,
            ObjectProvider<AdminUsersService> adminUsersProvider,
            ObjectProvider<AuthVerificationService> authVerificationProvider,
            ObjectProvider<AdminStudioService> studioProvider
    ) {
        this(store, adultProperties, r2Client, mapper, auditService,
                adminUsersProvider, authVerificationProvider, studioProvider, null);
    }

    @Autowired
    public AdultModerationService(
            AdultWarehouseStore store,
            AdultProperties adultProperties,
            R2S3Client r2Client,
            ObjectMapper mapper,
            AuditService auditService,
            ObjectProvider<AdminUsersService> adminUsersProvider,
            ObjectProvider<AuthVerificationService> authVerificationProvider,
            ObjectProvider<AdminStudioService> studioProvider,
            ObjectProvider<AdultSettingsService> settingsProvider
    ) {
        this.store = store;
        this.adultProperties = adultProperties;
        this.r2Client = r2Client;
        this.mapper = mapper != null ? mapper : new ObjectMapper();
        this.auditService = auditService;
        this.adminUsersProvider = adminUsersProvider;
        this.authVerificationProvider = authVerificationProvider;
        this.studioProvider = studioProvider;
        this.settingsProvider = settingsProvider;
        this.backfillExecutor = Executors.newSingleThreadExecutor(r -> {
            Thread t = new Thread(r, "adult-preview-backfill");
            t.setDaemon(true);
            return t;
        });
    }

    @PreDestroy
    public void shutdown() {
        backfillStopRequested.set(true);
        backfillExecutor.shutdownNow();
    }

    public record AdultDashboardView(
            long totalVideos,
            long publishedVideos,
            long pendingReviewVideos,
            long processingVideos,
            long failedVideos,
            long pendingApplications,
            long openReports,
            long openTakedowns,
            long urgentTakedowns,
            long queuedJobs,
            long blockedHashes,
            long bannedTerms
    ) {}

    public record AdminVideoCreateInput(
            String title,
            String description,
            String type,
            String categorySlug,
            List<String> tags,
            String hlsMasterUrl,
            String posterUrl,
            String thumbUrl,
            String previewUrl,
            Integer durationSec,
            Integer width,
            Integer height,
            Boolean publishImmediately
    ) {}

    public record AdminVideoPatchInput(
            String title,
            String description,
            String categorySlug,
            List<String> tags,
            String status,
            String posterUrl,
            String type
    ) {
        public AdminVideoPatchInput(
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String status,
                String posterUrl
        ) {
            this(title, description, categorySlug, tags, status, posterUrl, null);
        }
    }

    public record AdultVideoDetailView(
            AdultVideoRecord video,
            List<ModerationReviewRecord> reviews,
            List<AdultTranscodeJobRecord> jobs
    ) {}

    public record ReviewPlaylistView(long videoId, String playlist, int expiresInSec) {}

    public record TakedownCreateInput(
            Long videoId,
            String requesterName,
            String requesterEmail,
            String claimType,
            String evidenceUrl,
            String description,
            String turnstileToken
    ) {}

    public record ReportCreateInput(
            String targetType,
            String targetId,
            String reasonCode,
            String detail
    ) {}

    public record ContactView(
            boolean signalEnabled,
            String signalUrl,
            String supportNote,
            boolean qrEnabled,
            String qrImageUrl
    ) {
        public ContactView(boolean signalEnabled, String signalUrl, String supportNote) {
            this(signalEnabled, signalUrl, supportNote, true, "/images/signal-qr.jpg");
        }
    }

    public record EmergencyTakedownResult(
            AdultVideoRecord video,
            boolean hashBlocked,
            boolean uploaderRevoked,
            boolean userBanned
    ) {}

    public record BulkRegenerateResult(
            int queuedCount,
            int skippedCount,
            List<Long> queuedVideoIds,
            List<Long> skippedVideoIds,
            List<AdultTranscodeJobRecord> jobs
    ) {}

    public record PreviewBackfillInput(
            Integer limit,
            String type,
            Boolean includeFailed,
            Boolean force,
            Boolean runLocally
    ) {}

    public record PreviewBackfillStatus(
            boolean running,
            boolean stopRequested,
            int totalCandidates,
            int enqueuedCount,
            int skippedM3u8Count,
            int skippedNoSourceCount,
            int processedLocallyCount,
            int failedCount,
            String lastRunAt,
            String lastSummary
    ) {
        static PreviewBackfillStatus idle() {
            return new PreviewBackfillStatus(false, false, 0, 0, 0, 0, 0, 0, null, "Chưa chạy backfill preview.");
        }
    }

    // ------------------------------------------------------------------ Public / User Safety

    public TakedownRequestRecord createTakedownRequest(TakedownCreateInput input, String remoteIp) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin yêu cầu gỡ nội dung.");
        }
        AuthVerificationService authVerif = authVerificationProvider != null
                ? authVerificationProvider.getIfAvailable() : null;
        if (authVerif != null) {
            authVerif.verifyTurnstile(input.turnstileToken(), remoteIp);
        }

        String claimType = cleanText(input.claimType(), 32, "");
        String desc = cleanText(input.description(), 4000, "");
        String name = cleanText(input.requesterName(), 160, "");
        String email = cleanText(input.requesterEmail(), 160, "");
        if (claimType.isEmpty() || desc.isEmpty() || (name.isEmpty() && email.isEmpty())) {
            throw new IllegalArgumentException("Vui lòng điền đầy đủ thông tin người gửi, loại khiếu nại và mô tả.");
        }
        String evidence = cleanText(input.evidenceUrl(), 1000, "");
        String priority = containsChildSafetyKeyword(claimType + " " + desc) ? "urgent" : "high";
        String now = nowIso();

        TakedownRequestRecord created = store.write(m -> {
            long id = m.nextTakedownId++;
            TakedownRequestRecord rec = new TakedownRequestRecord(
                    id, input.videoId(), name, email, claimType, evidence, desc,
                    priority, "open", null, null, now
            );
            m.takedowns.add(rec);
            return rec;
        });

        store.syncTakedownToDb(created);
        store.appendAudit("public", "adult.takedown.create", "takedown:" + created.id(), true,
                "priority=" + priority + ", claimType=" + claimType);
        return created;
    }

    public ContactView publicContact() {
        AdminStudioService studio = studioProvider != null ? studioProvider.getIfAvailable() : null;
        StudioConfig pub = studio != null ? studio.publicStudio() : null;
        NavFooterConfig nav = pub != null ? pub.navFooter() : null;
        boolean enabled = nav == null || nav.footerSignalBadgeEnabled();
        boolean qrEnabled = nav == null || nav.footerQrEnabled();
        String url = (nav != null && hasText(nav.footerSignalUrl()))
                ? nav.footerSignalUrl()
                : AdminStudioModels.DEFAULT_SIGNAL_GROUP_URL;
        return new ContactView(
                enabled,
                url,
                "Kênh hỗ trợ khẩn cấp và yêu cầu gỡ nội dung 18+ VuaPhimX qua Signal.",
                qrEnabled,
                qrEnabled ? "/images/signal-qr.jpg" : ""
        );
    }

    public AdultReportRecord createReport(String reporterUserId, ReportCreateInput input) {
        if (!hasText(reporterUserId)) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED", "Vui lòng đăng nhập để báo cáo.");
        }
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin báo cáo.");
        }
        String targetType = cleanText(input.targetType(), 24, "").toLowerCase(Locale.ROOT);
        if (!REPORT_TARGETS.contains(targetType)) {
            throw new IllegalArgumentException("Loại đối tượng báo cáo không hợp lệ.");
        }
        String targetId = cleanText(input.targetId(), 64, "");
        String reasonCode = cleanText(input.reasonCode(), 48, "");
        if (targetId.isEmpty() || reasonCode.isEmpty()) {
            throw new IllegalArgumentException("Thiếu mã đối tượng hoặc lý do báo cáo.");
        }
        String detail = cleanText(input.detail(), 2000, "");
        String now = nowIso();

        AdultReportRecord created = store.write(m -> {
            long id = m.nextReportId++;
            AdultReportRecord rec = new AdultReportRecord(
                    id, targetType, targetId, reporterUserId, reasonCode, detail,
                    "open", null, null, now
            );
            m.reports.add(rec);
            return rec;
        });
        store.syncReportToDb(created);
        return created;
    }

    // ------------------------------------------------------------------ Dashboard & Videos

    public AdultDashboardView dashboard() {
        var s = store.snapshot();
        long total = s.videos().stream().filter(v -> !"DELETED".equals(v.status())).count();
        long published = s.videos().stream().filter(v -> "PUBLISHED".equals(v.status())).count();
        long pendingReview = s.videos().stream().filter(v -> "PENDING_REVIEW".equals(v.status())).count();
        long processing = s.videos().stream()
                .filter(v -> "QUEUED".equals(v.status()) || "PROCESSING".equals(v.status())).count();
        long failed = s.videos().stream().filter(v -> "PROCESSING_FAILED".equals(v.status())).count();
        long pendingApps = s.applications().stream().filter(a -> "pending".equalsIgnoreCase(a.status())).count();
        long openReports = s.reports().stream().filter(r -> "open".equalsIgnoreCase(r.status())).count();
        long openTakedowns = s.takedowns().stream().filter(t -> "open".equalsIgnoreCase(t.status())).count();
        long urgentTakedowns = s.takedowns().stream()
                .filter(t -> "open".equalsIgnoreCase(t.status()) && "urgent".equalsIgnoreCase(t.priority())).count();
        long queuedJobs = s.jobs().stream().filter(j -> "QUEUED".equals(j.status())).count();

        return new AdultDashboardView(
                total, published, pendingReview, processing, failed,
                pendingApps, openReports, openTakedowns, urgentTakedowns, queuedJobs,
                s.blockedHashes().size(), s.bannedTerms().size()
        );
    }

    public PageResponse<AdultVideoRecord> listVideos(
            String status, String type, String category, String q, int page, int size) {
        int safePage = Math.max(1, page);
        int safeSize = Math.max(1, Math.min(100, size));
        String normStatus = hasText(status) ? status.trim().toUpperCase(Locale.ROOT) : "";
        String normType = hasText(type) ? normalizeVideoType(type) : "";
        String normCat = hasText(category) ? category.trim().toLowerCase(Locale.ROOT) : "";
        String normQ = foldAsciiLower(q);

        List<AdultVideoRecord> filtered = store.snapshot().videos().stream()
                .filter(v -> normStatus.isEmpty() ? !"DELETED".equals(v.status()) : normStatus.equals(v.status()))
                .filter(v -> normType.isEmpty() || normType.equals(v.type()))
                .filter(v -> normCat.isEmpty() || normCat.equalsIgnoreCase(v.categorySlug()))
                .filter(v -> normQ.isEmpty()
                        || foldAsciiLower(v.title()).contains(normQ)
                        || foldAsciiLower(v.slug()).contains(normQ))
                .sorted(Comparator.comparingLong(AdultVideoRecord::id).reversed())
                .toList();

        int from = Math.min((safePage - 1) * safeSize, filtered.size());
        int to = Math.min(from + safeSize, filtered.size());
        return PageResponse.of(filtered.subList(from, to), PageMeta.of(safePage, safeSize, filtered.size()), "adult");
    }

    public AdultVideoRecord createAdminVideo(AdminVideoCreateInput input, String actor) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin tạo video.");
        }
        String type = normalizeVideoType(input.type());
        if (!VALID_VIDEO_TYPES.contains(type)) {
            throw new IllegalArgumentException("Loại video phải là REELS, MOVIE_18 hoặc HENTAI.");
        }
        String title = cleanText(input.title(), 255, "");
        if (title.isEmpty()) {
            throw new IllegalArgumentException("Tiêu đề video không được để trống.");
        }
        String defaultCat = switch (type) {
            case "HENTAI" -> "hentai";
            case "REELS" -> "reels";
            default -> "phim-18";
        };
        String catSlug = cleanText(input.categorySlug(), 64, defaultCat).toLowerCase(Locale.ROOT);
        store.findCategory(catSlug)
                .orElseThrow(() -> new IllegalArgumentException("Danh mục '" + catSlug + "' không tồn tại."));

        boolean publish = input.publishImmediately() == null || input.publishImmediately();
        String status = publish ? "PUBLISHED" : "DRAFT";
        String now = nowIso();
        int dur = input.durationSec() != null ? Math.max(0, input.durationSec()) : 0;
        int w = input.width() != null ? Math.max(0, input.width()) : 0;
        int h = input.height() != null ? Math.max(0, input.height()) : 0;

        AdultVideoRecord created = store.write(m -> {
            long id = m.nextVideoId++;
            String slug = slugify(title, "video-" + id) + "-" + id;
            AdultVideoRecord rec = new AdultVideoRecord(
                    id, slug, type, title, cleanText(input.description(), 4000, ""),
                    catSlug, sanitizeTags(input.tags()), actor, "admin_upload", status,
                    dur, w, h, null, 0L, null,
                    "", "", R2S3Client.publicHlsPrefix(categoryFolderForType(type), slug),
                    cleanText(input.posterUrl(), 1000, ""),
                    cleanText(input.thumbUrl(), 1000, ""),
                    cleanText(input.previewUrl(), 1000, ""),
                    cleanText(input.hlsMasterUrl(), 1000, ""),
                    hasText(input.posterUrl()), List.of(), 0, "", "", false,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, publish ? now : null, now, now
            );
            m.videos.add(rec);
            return rec;
        });

        store.syncVideoToDb(created);
        store.appendAudit(actor, "adult.video.admin_create", "video:" + created.id(), true,
                "type=" + type + ", status=" + status);
        return created;
    }

    /**
     * Quan tri vien tai truc tiep tep video (mp4/mov/webm/mkv) va poster tuy chon,
     * luu cuc bo duoi {@code adult-media/<videoId>/}, day len R2 neu da cau hinh va tao job transcode khi infra bat.
     */
    public AdultVideoRecord uploadAdminVideo(
            String rawType,
            String rawTitle,
            String rawDescription,
            String rawCategorySlug,
            String rawTags,
            Boolean autoPublish,
            MultipartFile videoFile,
            MultipartFile posterFile,
            String actor
    ) {
        String type = normalizeVideoType(rawType);
        if (!VALID_VIDEO_TYPES.contains(type)) {
            throw new IllegalArgumentException("Loại video phải là REELS, MOVIE_18 hoặc HENTAI.");
        }
        String title = cleanText(rawTitle, 255, "");
        if (title.isEmpty()) {
            throw new IllegalArgumentException("Tiêu đề video không được để trống.");
        }
        String catSlug = resolveAdminCategorySlug(type, rawCategorySlug);
        String description = cleanText(rawDescription, 4000, "");
        List<String> tags = parseAdminTags(rawTags);
        boolean publish = autoPublish == null || autoPublish;

        String videoExt = validateAdminVideoFile(videoFile);
        String videoMime = videoMimeForExt(videoExt);
        ValidatedPoster validatedPoster = validateAdminPosterFile(posterFile);

        Path mediaRoot = store.dataDir().resolve("adult-media").toAbsolutePath().normalize();
        Path tempVideoFile = null;
        try {
            Files.createDirectories(mediaRoot);
            Path canonicalRoot = mediaRoot.toRealPath();
            tempVideoFile = Files.createTempFile(canonicalRoot, "upload-", "." + videoExt);
            StagedVideo staged = stageVideoAndHash(videoFile, tempVideoFile);
            if (store.isHashBlocked(staged.sha256())) {
                throw new AdultStatusException(
                        HttpStatus.FORBIDDEN,
                        "BLOCKED_CONTENT_HASH",
                        "Tệp video này bị từ chối vì mã SHA-256 nằm trong danh sách chặn."
                );
            }

            long videoId = store.write(m -> m.nextVideoId++);
            String slug = slugify(title, "video-" + videoId) + "-" + videoId;
            String rawToken = UUID.randomUUID().toString().replace("-", "").substring(0, 12);
            String videoFileName = "source." + videoExt;
            String posterFileName = validatedPoster != null ? "poster." + validatedPoster.ext() : "";

            Path videoDir = resolveSafeFallbackPath(canonicalRoot, String.valueOf(videoId));
            Files.createDirectories(videoDir);
            if (!videoDir.toRealPath().startsWith(canonicalRoot)) {
                throw new IllegalArgumentException("Đường dẫn thư mục media không hợp lệ.");
            }

            Path localVideoPath = resolveSafeFallbackPath(videoDir, videoFileName);
            Files.move(tempVideoFile, localVideoPath, StandardCopyOption.REPLACE_EXISTING);
            if (!localVideoPath.toRealPath().startsWith(canonicalRoot)) {
                throw new IllegalArgumentException("Đường dẫn tệp video không hợp lệ.");
            }

            if (validatedPoster != null) {
                Path localPosterPath = resolveSafeFallbackPath(videoDir, posterFileName);
                Files.write(localPosterPath, validatedPoster.bytes());
                if (!localPosterPath.toRealPath().startsWith(canonicalRoot)) {
                    throw new IllegalArgumentException("Đường dẫn tệp poster không hợp lệ.");
                }
            }

            String folder = categoryFolderForType(type);
            String rawKey = R2S3Client.rawKey(folder, String.valueOf(videoId), rawToken, videoFileName);
            String privateHlsPrefix = R2S3Client.privateHlsPrefix(folder, slug, rawToken);
            String publicHlsPrefix = R2S3Client.publicHlsPrefix(folder, slug);

            R2Config r2Cfg = r2Client.resolveConfig();
            boolean r2Active = r2Cfg.isConfigured();
            boolean infraActive = adultProperties != null && adultProperties.infraEnabled();
            boolean enqueueJob = r2Active && infraActive;

            if (r2Active) {
                uploadAdminAssetsToR2(r2Cfg, rawKey, videoMime, localVideoPath, staged.sizeBytes(),
                        publish ? publicHlsPrefix + posterFileName : "adult-private/posters/" + videoId + "/" + posterFileName,
                        validatedPoster);
            }

            String localVideoUrl = "/api/v1/adult/stream/local/" + videoId + "/" + videoFileName;
            String localPosterUrl = validatedPoster != null
                    ? "/api/v1/adult/stream/local/" + videoId + "/" + posterFileName
                    : "";
            String status = publish ? "PUBLISHED" : (enqueueJob ? "QUEUED" : "PENDING_REVIEW");
            String now = nowIso();

            record UploadOutcome(AdultVideoRecord video, AdultTranscodeJobRecord job) {}
            UploadOutcome outcome = store.write(m -> {
                AdultVideoRecord rec = new AdultVideoRecord(
                        videoId, slug, type, title, description, catSlug, tags,
                        actor, "admin_upload", status,
                        0, 0, 0, "horizontal", staged.sizeBytes(), staged.sha256(),
                        rawKey, enqueueJob ? privateHlsPrefix : "", publicHlsPrefix,
                        localPosterUrl, "", "", localVideoUrl,
                        validatedPoster != null, List.of(), 0, rawToken, "", publish,
                        true, true, true, true, "", "", "",
                        0L, 0L, 0L, 0L, publish ? now : null, now, now
                );
                m.videos.add(rec);
                AdultTranscodeJobRecord job = null;
                if (enqueueJob) {
                    long jobId = m.nextJobId++;
                    job = new AdultTranscodeJobRecord(
                            jobId, videoId, rawKey, privateHlsPrefix,
                            "QUEUED", 0, null, "", null, null, now, now
                    );
                    m.jobs.add(job);
                }
                return new UploadOutcome(rec, job);
            });

            store.syncVideoToDb(outcome.video());
            if (outcome.job() != null) {
                store.syncJobToDb(outcome.job());
            }
            store.appendAudit(actor, "adult.video.admin_upload", "video:" + outcome.video().id(), true,
                    "type=" + type + ", status=" + status + ", r2=" + r2Active + ", job=" + (outcome.job() != null));
            return outcome.video();
        } catch (IOException ex) {
            throw new IllegalStateException("Không thể lưu tệp video quản trị: " + ex.getMessage(), ex);
        } finally {
            if (tempVideoFile != null) {
                try {
                    Files.deleteIfExists(tempVideoFile);
                } catch (IOException ignored) {
                    // Bo qua neu tep tam da duoc di chuyen
                }
            }
        }
    }

    public AdultVideoDetailView getVideoDetail(long videoId) {
        AdultVideoRecord video = requireVideo(videoId);
        return new AdultVideoDetailView(
                video,
                store.listReviewsForVideo(videoId),
                store.listJobsForVideo(videoId)
        );
    }

    public AdultVideoRecord patchVideo(long videoId, AdminVideoPatchInput input, String actor) {
        AdultVideoRecord existing = requireVideo(videoId);
        if (input == null) {
            return existing;
        }
        String nextCat = existing.categorySlug();
        if (hasText(input.categorySlug())) {
            String candidate = input.categorySlug().trim().toLowerCase(Locale.ROOT);
            store.findCategory(candidate)
                    .orElseThrow(() -> new IllegalArgumentException("Danh mục '" + candidate + "' không tồn tại."));
            nextCat = candidate;
        }
        String nextStatus = existing.status();
        if (hasText(input.status())) {
            nextStatus = input.status().trim().toUpperCase(Locale.ROOT);
        }
        String nextType = existing.type();
        if (hasText(input.type())) {
            String candidateType = normalizeVideoType(input.type());
            if (!VALID_VIDEO_TYPES.contains(candidateType)) {
                throw new IllegalArgumentException("Loại video phải là REELS, MOVIE_18 hoặc HENTAI.");
            }
            nextType = candidateType;
        }

        String finalCat = nextCat;
        String finalStatus = nextStatus;
        String finalType = nextType;
        AdultVideoRecord updated = replaceVideo(videoId, v -> {
            AdultVideoRecord edited = v.withMetadataEdited(
                    hasText(input.title()) ? cleanText(input.title(), 255, v.title()) : v.title(),
                    input.description() != null ? cleanText(input.description(), 4000, "") : v.description(),
                    finalCat,
                    input.tags() != null ? sanitizeTags(input.tags()) : v.tags(),
                    finalStatus,
                    input.posterUrl() != null ? cleanText(input.posterUrl(), 1000, "") : v.posterUrl(),
                    nowIso()
            );
            return finalType.equals(edited.type()) ? edited : copyWithType(edited, finalType);
        });
        store.syncVideoToDb(updated);
        store.appendAudit(actor, "adult.video.patch", "video:" + videoId, true, "status=" + finalStatus + ", type=" + finalType);
        return updated;
    }

    public AdultVideoRecord replaceVideoPoster(long videoId, MultipartFile posterFile, String actor) {
        AdultVideoRecord video = requireVideo(videoId);
        ValidatedPoster validated = validateAdminPosterFile(posterFile);
        if (validated == null) {
            throw new IllegalArgumentException("Thiếu tệp ảnh poster hợp lệ (JPG, JPEG, PNG hoặc WEBP).");
        }
        String hash12 = sha256HexBytes(validated.bytes()).substring(0, 12);
        String posterFileName = "poster-" + hash12 + "." + validated.ext();
        R2Config r2Cfg = r2Client.resolveConfig();
        String now = nowIso();
        String resolvedUrl;
        String auditTarget;

        boolean usePublicR2 = r2Cfg.isConfigured()
                && hasText(video.publicHlsPrefix())
                && !"PRIVATE_AGE_18".equalsIgnoreCase(video.visibility());
        if (usePublicR2) {
            String prefix = video.publicHlsPrefix().endsWith("/")
                    ? video.publicHlsPrefix()
                    : video.publicHlsPrefix() + "/";
            String key = prefix + posterFileName;
            r2Client.putObject(r2Cfg, key, validated.mime(), PREVIEW_CACHE_CONTROL, validated.bytes());
            resolvedUrl = resolvePublicUrl(r2Cfg, key);
            auditTarget = key;
        } else {
            if (r2Cfg.isConfigured()) {
                String privateKey = "adult-private/posters/" + videoId + "/" + posterFileName;
                r2Client.putObject(r2Cfg, privateKey, validated.mime(), validated.bytes());
                auditTarget = privateKey;
            } else {
                auditTarget = posterFileName;
            }
            try {
                Path mediaRoot = store.dataDir().resolve("adult-media").toAbsolutePath().normalize();
                Files.createDirectories(mediaRoot);
                Path canonicalRoot = mediaRoot.toRealPath();
                Path videoDir = resolveSafeFallbackPath(canonicalRoot, String.valueOf(videoId));
                Files.createDirectories(videoDir);
                Path localTarget = resolveSafeFallbackPath(videoDir, posterFileName);
                Files.write(localTarget, validated.bytes());
                if (!localTarget.toRealPath().startsWith(canonicalRoot)) {
                    throw new IllegalArgumentException("Đường dẫn tệp poster không hợp lệ.");
                }
            } catch (IOException ex) {
                throw new IllegalStateException("Không lưu được ảnh poster cục bộ: " + ex.getMessage(), ex);
            }
            resolvedUrl = "/api/v1/adult/stream/local/" + videoId + "/" + posterFileName;
        }

        AdultVideoRecord updated = replaceVideo(videoId, v -> v.withPoster(resolvedUrl, true, now));
        store.syncVideoToDb(updated);
        store.appendAudit(actor, "adult.video.poster_replace", "video:" + videoId, true, auditTarget);
        return updated;
    }

    public void deleteVideo(long videoId, boolean purge, String actor) {
        AdultVideoRecord video = requireVideo(videoId);
        if (!purge) {
            AdultVideoRecord deleted = replaceVideo(videoId, v -> v.withStatus("DELETED", nowIso()));
            store.syncVideoToDb(deleted);
            store.appendAudit(actor, "adult.video.soft_delete", "video:" + videoId, true, "");
            return;
        }

        R2Config r2Cfg = r2Client.resolveConfig();
        if (r2Cfg.isConfigured()) {
            deleteR2ResourcesQuietly(r2Cfg, video);
        }
        store.write(m -> {
            m.videos.removeIf(v -> v.id() == videoId);
            m.jobs.removeIf(j -> j.videoId() == videoId);
            m.reviews.removeIf(r -> r.videoId() == videoId);
            return null;
        });
        store.appendAudit(actor, "adult.video.purge", "video:" + videoId, true, "purged");
    }

    public ReviewPlaylistView reviewPlaylist(long videoId) {
        AdultVideoRecord video = requireVideo(videoId);
        String prefix = hasText(video.privateHlsPrefix()) ? video.privateHlsPrefix() : video.publicHlsPrefix();
        if (!hasText(prefix)) {
            throw new ResourceNotFoundException("PLAYLIST_NOT_FOUND", "Video chưa có playlist HLS để xem duyệt.");
        }
        String cleanPrefix = prefix.endsWith("/") ? prefix : prefix + "/";
        String m3u8Key = cleanPrefix + "index.m3u8";

        R2Config r2Cfg = r2Client.resolveConfig();
        if (!r2Cfg.isConfigured()) {
            return new ReviewPlaylistView(videoId, "#EXTM3U\n# offline dev mode: " + m3u8Key, 3600);
        }

        byte[] raw = r2Client.getObjectBytes(r2Cfg, m3u8Key, 2 * 1024 * 1024);
        String rawText = new String(raw, StandardCharsets.UTF_8);
        String[] lines = rawText.split("\\r?\\n", -1);
        StringBuilder rewritten = new StringBuilder(rawText.length() * 2);
        for (int i = 0; i < lines.length; i++) {
            String line = lines[i];
            String trimmed = line.trim();
            if (trimmed.isEmpty() || trimmed.startsWith("#")) {
                rewritten.append(line);
            } else if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
                rewritten.append(trimmed);
            } else {
                String cleanSeg = trimmed.startsWith("/") ? trimmed.substring(1) : trimmed;
                rewritten.append(r2Client.presignGetObject(r2Cfg, cleanPrefix + cleanSeg, 3600));
            }
            if (i < lines.length - 1) {
                rewritten.append('\n');
            }
        }
        return new ReviewPlaylistView(videoId, rewritten.toString(), 3600);
    }

    public AdultVideoRecord approveVideo(long videoId, String actor, String notes) {
        AdultVideoRecord video = requireVideo(videoId);
        AdultVideoRecord published = promoteToPublicAndCleanupRaw(video, actor, cleanText(notes, 1000, ""));
        store.appendAudit(actor, "adult.video.approve", "video:" + videoId, true, published.slug());
        return published;
    }

    /**
     * Xuat ban video: sao chep HLS tu private sang adult-public, ghi movie.json,
     * xoa ngay rawKey goc va don prefix HLS tam.
     */
    public AdultVideoRecord promoteToPublicAndCleanupRaw(AdultVideoRecord video, String actor, String notes) {
        boolean isPrivateAge18 = "PRIVATE_AGE_18".equalsIgnoreCase(video.visibility());
        String folder = categoryFolderForType(video.type());
        String publicPrefix = isPrivateAge18 ? "" : R2S3Client.publicHlsPrefix(folder, video.slug());
        R2Config r2Cfg = r2Client.resolveConfig();
        String now = nowIso();
        String hlsUrl = isPrivateAge18
                ? (hasText(video.hlsMasterUrl()) ? video.hlsMasterUrl() : "")
                : resolvePublicUrl(r2Cfg, publicPrefix + "index.m3u8");

        if (r2Cfg.isConfigured()) {
            String srcPrefix = hasText(video.privateHlsPrefix()) ? video.privateHlsPrefix() : "";
            if (!isPrivateAge18 && !srcPrefix.isEmpty()) {
                String normSrc = srcPrefix.endsWith("/") ? srcPrefix : srcPrefix + "/";
                List<R2Object> objects = r2Client.listObjectsV2(r2Cfg, normSrc);
                for (R2Object obj : objects) {
                    if (!obj.key().startsWith(normSrc)) continue;
                    String rel = obj.key().substring(normSrc.length());
                    if (rel.isEmpty()) continue;
                    String dstKey = publicPrefix + rel;
                    r2Client.copyObject(r2Cfg, obj.key(), dstKey, contentTypeForKey(dstKey));
                }
            }

            if (!isPrivateAge18) {
                Map<String, Object> movieJson = new LinkedHashMap<>();
                movieJson.put("id", video.id());
                movieJson.put("slug", video.slug());
                movieJson.put("type", video.type());
                movieJson.put("title", video.title());
                movieJson.put("description", video.description());
                movieJson.put("category", video.categorySlug());
                movieJson.put("tags", video.tags());
                movieJson.put("durationSec", video.durationSec());
                movieJson.put("width", video.width());
                movieJson.put("height", video.height());
                movieJson.put("orientation", video.orientation());
                movieJson.put("poster", video.posterUrl());
                movieJson.put("preview", video.previewUrl());
                movieJson.put("hls", hlsUrl);
                movieJson.put("publishedAt", hasText(video.publishedAt()) ? video.publishedAt() : now);

                byte[] movieJsonBytes = mapper.writerWithDefaultPrettyPrinter()
                        .writeValueAsString(movieJson)
                        .getBytes(StandardCharsets.UTF_8);
                r2Client.putObject(r2Cfg, publicPrefix + "movie.json", "application/json", movieJsonBytes);
            }

            // Xoa tep tho rawKey; chi xoa prefix HLS tam sau khi da copy sang adult-public (video PRIVATE_AGE_18 giu nguyen o privateHlsPrefix).
            if (hasText(video.rawKey())) {
                r2Client.deleteObject(r2Cfg, video.rawKey());
            }
            if (!isPrivateAge18 && !srcPrefix.isEmpty()) {
                r2Client.deletePrefix(r2Cfg, srcPrefix);
            }
        }

        String nextPrivatePrefix = isPrivateAge18
                ? (hasText(video.privateHlsPrefix()) ? video.privateHlsPrefix() : "")
                : "";
        AdultVideoRecord updated = store.write(m -> {
            AdultVideoRecord nextVideo = null;
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord cur = m.videos.get(i);
                if (cur.id() == video.id()) {
                    nextVideo = cur.withPublishedCleanup(
                            publicPrefix, hlsUrl, "", nextPrivatePrefix, "PUBLISHED", "", notes, now);
                    m.videos.set(i, nextVideo);
                    break;
                }
            }
            if (nextVideo == null) {
                throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
            }
            long revId = m.nextReviewId++;
            ModerationReviewRecord rev = new ModerationReviewRecord(
                    revId, video.id(), cleanText(actor, 80, "admin"), "approved", "", notes, now);
            m.reviews.add(rev);
            return nextVideo;
        });

        store.syncVideoToDb(updated);
        List<ModerationReviewRecord> revs = store.listReviewsForVideo(video.id());
        if (!revs.isEmpty()) {
            store.syncReviewToDb(revs.get(revs.size() - 1));
        }
        return updated;
    }

    public AdultVideoRecord rejectVideo(long videoId, String actor, String reason, String notes) {
        AdultVideoRecord video = requireVideo(videoId);
        String cleanReason = cleanText(reason, 500, "Vi phạm quy định nội dung 18+");
        String cleanNotes = cleanText(notes, 1000, "");
        String now = nowIso();

        R2Config r2Cfg = r2Client.resolveConfig();
        if (r2Cfg.isConfigured() && hasText(video.rawKey())) {
            try {
                r2Client.deleteObject(r2Cfg, video.rawKey());
            } catch (RuntimeException ex) {
                log.warn("[adult-mod] Xoa rawKey khi tu choi video {} loi: {}", videoId, ex.getMessage());
            }
        }

        AdultVideoRecord updated = store.write(m -> {
            AdultVideoRecord nextVideo = null;
            for (int i = 0; i < m.videos.size(); i++) {
                if (m.videos.get(i).id() == videoId) {
                    nextVideo = m.videos.get(i).withModeration("REJECTED", cleanReason, cleanNotes, now);
                    m.videos.set(i, nextVideo);
                    break;
                }
            }
            if (nextVideo == null) {
                throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
            }
            long revId = m.nextReviewId++;
            m.reviews.add(new ModerationReviewRecord(revId, videoId, actor, "rejected", cleanReason, cleanNotes, now));
            return nextVideo;
        });

        store.syncVideoToDb(updated);
        store.appendAudit(actor, "adult.video.reject", "video:" + videoId, true, cleanReason);
        return updated;
    }

    public AdultVideoRecord requestChanges(long videoId, String actor, String reason, String notes) {
        requireVideo(videoId);
        String cleanReason = cleanText(reason, 500, "Cần chỉnh sửa lại thông tin hoặc nội dung.");
        String cleanNotes = cleanText(notes, 1000, "");
        String now = nowIso();

        AdultVideoRecord updated = store.write(m -> {
            AdultVideoRecord nextVideo = null;
            for (int i = 0; i < m.videos.size(); i++) {
                if (m.videos.get(i).id() == videoId) {
                    nextVideo = m.videos.get(i).withModeration("CHANGES_REQUESTED", cleanReason, cleanNotes, now);
                    m.videos.set(i, nextVideo);
                    break;
                }
            }
            if (nextVideo == null) {
                throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
            }
            long revId = m.nextReviewId++;
            m.reviews.add(new ModerationReviewRecord(
                    revId, videoId, actor, "changes_requested", cleanReason, cleanNotes, now));
            return nextVideo;
        });

        store.syncVideoToDb(updated);
        store.appendAudit(actor, "adult.video.request_changes", "video:" + videoId, true, cleanReason);
        return updated;
    }

    public EmergencyTakedownResult emergencyTakedown(
            long videoId, String actor, String rawReason, HttpServletRequest request) {
        AdultVideoRecord video = requireVideo(videoId);
        String reason = cleanText(rawReason, 500, "Gỡ khẩn cấp do vi phạm nghiêm trọng");
        String now = nowIso();

        R2Config r2Cfg = r2Client.resolveConfig();
        if (r2Cfg.isConfigured()) {
            deleteR2ResourcesQuietly(r2Cfg, video);
        }

        boolean hashBlocked = false;
        String sha = hasText(video.sha256Hash()) ? video.sha256Hash().trim().toLowerCase(Locale.ROOT) : "";
        boolean uploaderRevoked = false;

        final boolean[] revokedHolder = {false};
        final boolean[] hashHolder = {false};
        final List<UploaderApplicationRecord> revokedApps = new ArrayList<>();
        final List<AdultVideoRecord> hiddenVideos = new ArrayList<>();

        AdultVideoRecord updatedVideo = store.write(m -> {
            AdultVideoRecord nextV = null;
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord cur = m.videos.get(i);
                if (cur.id() == videoId) {
                    nextV = cur.withModeration("REJECTED", reason, "emergency_takedown", now);
                    m.videos.set(i, nextV);
                    break;
                }
            }
            if (!sha.isEmpty() && m.blockedHashes.stream().noneMatch(b -> sha.equalsIgnoreCase(b.sha256Hash()))) {
                m.blockedHashes.add(new BlockedHashRecord(sha, reason, actor, now));
                hashHolder[0] = true;
            }
            if (hasText(video.uploaderUserId())) {
                String uid = video.uploaderUserId();
                for (int i = 0; i < m.applications.size(); i++) {
                    UploaderApplicationRecord app = m.applications.get(i);
                    if (uid.equals(app.userId())) {
                        UploaderApplicationRecord nextApp = app.withDecision("revoked", false, actor, reason, now)
                                .withStrikeIncrement(now);
                        m.applications.set(i, nextApp);
                        revokedApps.add(nextApp);
                        revokedHolder[0] = true;
                    }
                }
                for (int i = 0; i < m.videos.size(); i++) {
                    AdultVideoRecord uv = m.videos.get(i);
                    if (uid.equals(uv.uploaderUserId()) && uv.id() != videoId
                            && !"DELETED".equals(uv.status()) && !"REJECTED".equals(uv.status())) {
                        AdultVideoRecord hidden = uv.withStatus("HIDDEN", now);
                        m.videos.set(i, hidden);
                        hiddenVideos.add(hidden);
                    }
                }
            }
            long revId = m.nextReviewId++;
            m.reviews.add(new ModerationReviewRecord(
                    revId, videoId, actor, "emergency_takedown", reason, "urgent", now));
            return nextV;
        });

        hashBlocked = hashHolder[0];
        uploaderRevoked = revokedHolder[0];

        boolean userBanned = false;
        if (hasText(video.uploaderUserId())) {
            AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
            if (users != null) {
                try {
                    users.updateUser(
                            video.uploaderUserId(),
                            new UserPatchInput(null, null, null, null, "permanent", reason, null,
                                    "Emergency takedown /phim18 video:" + videoId, null),
                            actor
                    );
                    userBanned = true;
                } catch (ResourceNotFoundException ignored) {
                    // Tai khoan khong nam trong danh ba AdminUsersService
                }
            }
        }

        store.syncVideoToDb(updatedVideo);
        for (AdultVideoRecord hv : hiddenVideos) {
            store.syncVideoToDb(hv);
        }
        for (UploaderApplicationRecord ra : revokedApps) {
            store.syncApplicationToDb(ra);
        }
        if (hashBlocked) {
            store.syncBlockedHashToDb(new BlockedHashRecord(sha, reason, actor, now));
        }
        if (auditService != null && request != null) {
            auditService.record(request, "adult.video.emergency_takedown", "video:" + videoId, true,
                    actor + ": " + reason);
        }
        store.appendAudit(actor, "adult.video.emergency_takedown", "video:" + videoId, true, reason);
        return new EmergencyTakedownResult(updatedVideo, hashBlocked, uploaderRevoked, userBanned);
    }

    public AdultTranscodeJobRecord retryJob(long videoId, String actor) {
        AdultVideoRecord video = requireVideo(videoId);
        String now = nowIso();
        record RetryOutcome(AdultTranscodeJobRecord job, AdultVideoRecord video) {}
        RetryOutcome outcome = store.write(m -> {
            AdultTranscodeJobRecord target = null;
            int targetIdx = -1;
            for (int i = m.jobs.size() - 1; i >= 0; i--) {
                if (m.jobs.get(i).videoId() == videoId) {
                    target = m.jobs.get(i);
                    targetIdx = i;
                    break;
                }
            }
            AdultTranscodeJobRecord nextJob;
            if (target != null) {
                nextJob = target.withRetried(now);
                m.jobs.set(targetIdx, nextJob);
            } else {
                String prefix = hasText(video.privateHlsPrefix())
                        ? video.privateHlsPrefix()
                        : R2S3Client.privateHlsPrefix(categoryFolderForType(video.type()), video.slug(),
                        hasText(video.privateToken()) ? video.privateToken() : "retry");
                long jobId = m.nextJobId++;
                nextJob = new AdultTranscodeJobRecord(
                        jobId, videoId, video.rawKey(), prefix, "QUEUED", 0, null, "", null, null, now, now);
                m.jobs.add(nextJob);
            }
            AdultVideoRecord nextVideo = null;
            for (int i = 0; i < m.videos.size(); i++) {
                if (m.videos.get(i).id() == videoId) {
                    nextVideo = m.videos.get(i).withStatus("QUEUED", now);
                    m.videos.set(i, nextVideo);
                    break;
                }
            }
            return new RetryOutcome(nextJob, nextVideo);
        });

        store.syncJobToDb(outcome.job());
        store.syncVideoToDb(outcome.video());
        store.appendAudit(actor, "adult.video.retry_job", "video:" + videoId, true, "job:" + outcome.job().id());
        return outcome.job();
    }

    // ------------------------------------------------------------------ Spec 009 Preview Regenerate / Upload / Backfill

    public AdultTranscodeJobRecord regeneratePreview(long videoId, String actor) {
        AdultVideoRecord video = requireVideo(videoId);
        if ("DELETED".equalsIgnoreCase(video.status()) || "REJECTED".equalsIgnoreCase(video.status())) {
            throw new IllegalArgumentException("Không thể tạo preview cho video đã xóa hoặc bị từ chối.");
        }
        String rawKey = hasText(video.rawKey()) ? video.rawKey().trim() : "";
        String sourceUrl = rawKey.isEmpty() && hasText(video.hlsMasterUrl()) ? video.hlsMasterUrl().trim() : "";
        if (rawKey.isEmpty() && sourceUrl.isEmpty()) {
            throw new IllegalArgumentException("Video chưa có nguồn (rawKey hoặc hlsMasterUrl) để tạo clip xem trước.");
        }
        if (rawKey.isEmpty()) {
            AdultSettings settings = settingsProvider != null && settingsProvider.getIfAvailable() != null
                    ? settingsProvider.getIfAvailable().getSettings()
                    : null;
            if (settings == null || !settings.adultPreviewGenerateFromM3u8()) {
                throw new IllegalArgumentException("Chức năng tạo preview từ nguồn .m3u8 ngoài đang tắt trong Cài đặt.");
            }
            OutboundUrlGuard.requirePublicHttpUrl(sourceUrl);
        }
        String now = nowIso();
        String outputPrefix = "previews/" + videoId + "/";

        record EnqueueResult(AdultTranscodeJobRecord job, AdultVideoRecord video) {}
        EnqueueResult res = store.write(m -> {
            AdultTranscodeJobRecord activeJob = null;
            for (int i = m.jobs.size() - 1; i >= 0; i--) {
                AdultTranscodeJobRecord j = m.jobs.get(i);
                if (j.videoId() == videoId
                        && "PREVIEW_ONLY".equalsIgnoreCase(j.jobKind())
                        && ("QUEUED".equalsIgnoreCase(j.status()) || "PROCESSING".equalsIgnoreCase(j.status()))) {
                    activeJob = j;
                    break;
                }
            }
            AdultTranscodeJobRecord targetJob = activeJob;
            if (targetJob == null) {
                long jobId = m.nextJobId++;
                targetJob = new AdultTranscodeJobRecord(
                        jobId, videoId, rawKey, outputPrefix, "QUEUED", 0,
                        null, "", null, null, now, now, "PREVIEW_ONLY", sourceUrl
                );
                m.jobs.add(targetJob);
            }
            AdultVideoRecord nextVideo = null;
            for (int i = 0; i < m.videos.size(); i++) {
                if (m.videos.get(i).id() == videoId) {
                    nextVideo = m.videos.get(i).withPreviewStatus("QUEUED", now);
                    m.videos.set(i, nextVideo);
                    break;
                }
            }
            return new EnqueueResult(targetJob, nextVideo);
        });

        store.syncJobToDb(res.job());
        store.syncVideoToDb(res.video());
        store.appendAudit(actor, "adult.video.preview_regenerate", "video:" + videoId, true, "job:" + res.job().id());
        return res.job();
    }

    public BulkRegenerateResult bulkRegeneratePreviews(List<Long> rawVideoIds, String actor) {
        if (rawVideoIds == null || rawVideoIds.isEmpty()) {
            throw new IllegalArgumentException("Danh sách videoIds không được rỗng.");
        }
        Set<Long> uniqueIds = new LinkedHashSet<>();
        for (Long id : rawVideoIds) {
            if (id != null && id > 0) {
                uniqueIds.add(id);
                if (uniqueIds.size() >= MAX_BULK_REGENERATE_IDS) {
                    break;
                }
            }
        }
        if (uniqueIds.isEmpty()) {
            throw new IllegalArgumentException("Không có videoId hợp lệ.");
        }

        List<Long> queuedIds = new ArrayList<>();
        List<Long> skippedIds = new ArrayList<>();
        List<AdultTranscodeJobRecord> jobs = new ArrayList<>();
        for (Long vid : uniqueIds) {
            try {
                AdultTranscodeJobRecord job = regeneratePreview(vid, actor);
                queuedIds.add(vid);
                jobs.add(job);
            } catch (RuntimeException ex) {
                skippedIds.add(vid);
            }
        }
        store.appendAudit(actor, "adult.video.preview_bulk_regenerate", "bulk",
                true, "queued=" + queuedIds.size() + ", skipped=" + skippedIds.size());
        return new BulkRegenerateResult(
                queuedIds.size(), skippedIds.size(),
                List.copyOf(queuedIds), List.copyOf(skippedIds), List.copyOf(jobs));
    }

    public AdultVideoRecord uploadPreviewClip(long videoId, MultipartFile file, String actor) {
        AdultVideoRecord video = requireVideo(videoId);
        if (file == null || file.isEmpty() || file.getSize() <= 0) {
            throw new IllegalArgumentException("Thiếu tệp clip xem trước (MP4/WebM).");
        }
        if (file.getSize() > MAX_PREVIEW_UPLOAD_BYTES) {
            throw new IllegalArgumentException("Clip xem trước không được vượt quá 5MB.");
        }
        byte[] bytes;
        try {
            bytes = file.getBytes();
        } catch (IOException ex) {
            throw new IllegalArgumentException("Không đọc được tệp clip xem trước.");
        }
        if (bytes.length == 0 || bytes.length > MAX_PREVIEW_UPLOAD_BYTES) {
            throw new IllegalArgumentException("Dung lượng clip xem trước không hợp lệ (tối đa 5MB).");
        }
        String mime = detectPreviewVideoMime(bytes);
        if (mime == null) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_FILE_TYPE",
                    "Clip xem trước chỉ chấp nhận tệp MP4 hoặc WebM hợp lệ."
            );
        }
        String ext = "video/webm".equals(mime) ? "webm" : "mp4";
        String hash12 = sha256HexBytes(bytes).substring(0, 12);
        String key = R2S3Client.previewObjectKey(videoId, hash12, ext);
        R2Config r2Cfg = r2Client.resolveConfig();
        String now = nowIso();
        String resolvedUrl;
        if (r2Cfg.isConfigured()) {
            r2Client.putObject(r2Cfg, key, mime, PREVIEW_CACHE_CONTROL, bytes);
            resolvedUrl = resolvePublicUrl(r2Cfg, key);
        } else {
            String localFileName = "preview-" + hash12 + "." + ext;
            try {
                Path mediaRoot = store.dataDir().resolve("adult-media").toAbsolutePath().normalize();
                Path videoDir = resolveSafeFallbackPath(mediaRoot, String.valueOf(videoId));
                Files.createDirectories(videoDir);
                Path localTarget = resolveSafeFallbackPath(videoDir, localFileName);
                Files.write(localTarget, bytes);
            } catch (IOException ex) {
                throw new IllegalStateException("Không lưu được clip xem trước cục bộ: " + ex.getMessage(), ex);
            }
            resolvedUrl = "/api/v1/adult/stream/local/" + videoId + "/" + localFileName;
        }

        String nextPreviewUrl = "webm".equals(ext)
                ? (hasText(video.previewUrl()) ? video.previewUrl() : resolvedUrl)
                : resolvedUrl;
        String nextWebmUrl = "webm".equals(ext) ? resolvedUrl : video.previewWebmUrl();

        AdultVideoRecord updated = replaceVideo(videoId, v -> v.withPreviewUpdated(
                nextPreviewUrl, nextWebmUrl, "READY", v.previewDurationMs(), now));
        store.syncVideoToDb(updated);
        store.appendAudit(actor, "adult.video.preview_upload", "video:" + videoId, true, key);
        return updated;
    }

    public PreviewBackfillStatus previewBackfillStatus() {
        return backfillStatus.get();
    }

    public PreviewBackfillStatus stopPreviewBackfill(String actor) {
        backfillStopRequested.set(true);
        backfillRunning.set(false);
        PreviewBackfillStatus prev = backfillStatus.get();
        PreviewBackfillStatus next = new PreviewBackfillStatus(
                false, true,
                prev.totalCandidates(), prev.enqueuedCount(),
                prev.skippedM3u8Count(), prev.skippedNoSourceCount(),
                prev.processedLocallyCount(), prev.failedCount(),
                nowIso(), "Đã dừng backfill preview theo yêu cầu " + cleanText(actor, 60, "admin") + "."
        );
        backfillStatus.set(next);
        store.appendAudit(actor, "adult.preview.backfill_stop", "backfill", true, next.lastSummary());
        return next;
    }

    public PreviewBackfillStatus startPreviewBackfill(PreviewBackfillInput input, String actor) {
        if (backfillRunning.get()) {
            return backfillStatus.get();
        }
        backfillStopRequested.set(false);

        AdultSettings settings = settingsProvider != null && settingsProvider.getIfAvailable() != null
                ? settingsProvider.getIfAvailable().getSettings()
                : null;
        boolean allowM3u8 = settings != null && settings.adultPreviewGenerateFromM3u8();
        boolean allowLocalFallback = settings == null || settings.adultPreviewLocalFfmpegFallback();

        int limit = input != null && input.limit() != null ? Math.max(1, Math.min(500, input.limit())) : 50;
        String typeFilter = input != null && hasText(input.type()) ? normalizeVideoType(input.type()) : "";
        boolean includeFailed = input != null && Boolean.TRUE.equals(input.includeFailed());
        boolean force = input != null && Boolean.TRUE.equals(input.force());
        boolean runLocally = input != null && Boolean.TRUE.equals(input.runLocally());
        String now = nowIso();

        record BackfillPlan(
                int totalCandidates,
                int skippedM3u8,
                int skippedNoSource,
                List<AdultTranscodeJobRecord> jobs,
                List<AdultVideoRecord> videos
        ) {}

        BackfillPlan plan = store.write(m -> {
            Set<Long> activePreviewVideoIds = new LinkedHashSet<>();
            for (AdultTranscodeJobRecord j : m.jobs) {
                if ("PREVIEW_ONLY".equalsIgnoreCase(j.jobKind())
                        && ("QUEUED".equalsIgnoreCase(j.status()) || "PROCESSING".equalsIgnoreCase(j.status()))) {
                    activePreviewVideoIds.add(j.videoId());
                }
            }

            int totalCandidates = 0;
            int skippedM3u8 = 0;
            int skippedNoSource = 0;
            List<AdultTranscodeJobRecord> createdJobs = new ArrayList<>();
            List<AdultVideoRecord> updatedVideos = new ArrayList<>();

            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord v = m.videos.get(i);
                if ("DELETED".equalsIgnoreCase(v.status()) || "REJECTED".equalsIgnoreCase(v.status())) {
                    continue;
                }
                if (!typeFilter.isEmpty() && !typeFilter.equalsIgnoreCase(v.type())) {
                    continue;
                }
                String pStatus = hasText(v.previewStatus()) ? v.previewStatus().trim().toUpperCase(Locale.ROOT) : "NONE";
                if (!force) {
                    boolean needs = "NONE".equals(pStatus) || (includeFailed && "FAILED".equals(pStatus));
                    if (!needs) continue;
                }
                if (activePreviewVideoIds.contains(v.id())) {
                    continue;
                }
                totalCandidates++;

                String rawKey = hasText(v.rawKey()) ? v.rawKey().trim() : "";
                String sourceUrl = "";
                if (rawKey.isEmpty()) {
                    if (!hasText(v.hlsMasterUrl())) {
                        skippedNoSource++;
                        continue;
                    }
                    String hls = v.hlsMasterUrl().trim();
                    if (!allowM3u8) {
                        skippedM3u8++;
                        continue;
                    }
                    sourceUrl = hls;
                }

                if (createdJobs.size() >= limit) {
                    continue;
                }
                long jobId = m.nextJobId++;
                AdultTranscodeJobRecord job = new AdultTranscodeJobRecord(
                        jobId, v.id(), rawKey, "previews/" + v.id() + "/",
                        "QUEUED", 0, null, "", null, null, now, now, "PREVIEW_ONLY", sourceUrl
                );
                m.jobs.add(job);
                createdJobs.add(job);

                AdultVideoRecord nextV = v.withPreviewStatus("QUEUED", now);
                m.videos.set(i, nextV);
                updatedVideos.add(nextV);
            }
            return new BackfillPlan(totalCandidates, skippedM3u8, skippedNoSource, createdJobs, updatedVideos);
        });

        for (AdultTranscodeJobRecord j : plan.jobs()) store.syncJobToDb(j);
        for (AdultVideoRecord v : plan.videos()) store.syncVideoToDb(v);

        boolean launchLocal = runLocally && allowLocalFallback && !plan.jobs().isEmpty();
        String summary = "Backfill preview: đưa vào hàng đợi " + plan.jobs().size()
                + ", bỏ qua .m3u8=" + plan.skippedM3u8()
                + ", thiếu nguồn=" + plan.skippedNoSource() + ".";
        PreviewBackfillStatus initialStatus = new PreviewBackfillStatus(
                launchLocal, false, plan.totalCandidates(), plan.jobs().size(),
                plan.skippedM3u8(), plan.skippedNoSource(), 0, 0, now, summary
        );
        backfillStatus.set(initialStatus);
        store.appendAudit(actor, "adult.preview.backfill", "backfill", true, summary);

        if (launchLocal && backfillRunning.compareAndSet(false, true)) {
            AdultSettings effectiveSettings = settings;
            backfillExecutor.submit(() -> runLocalFfmpegBackfill(plan.jobs(), effectiveSettings));
        }
        return initialStatus;
    }

    private void runLocalFfmpegBackfill(List<AdultTranscodeJobRecord> jobs, AdultSettings settings) {
        int durSec = settings != null ? settings.adultPreviewDurationSec() : 4;
        int maxW = settings != null ? settings.adultPreviewMaxWidth() : 480;
        int processed = 0;
        int failed = 0;
        R2Config r2Cfg = r2Client.resolveConfig();

        try {
            for (AdultTranscodeJobRecord job : jobs) {
                if (backfillStopRequested.get() || Thread.currentThread().isInterrupted()) {
                    break;
                }
                Path workDir = null;
                try {
                    workDir = Files.createTempDirectory("adult-prev-");
                    Path inputPath = workDir.resolve("input.mp4");
                    if (hasText(job.rawR2Key()) && r2Cfg.isConfigured()) {
                        r2Client.downloadObjectToFile(r2Cfg, job.rawR2Key(), inputPath);
                    } else if (hasText(job.sourceUrl())) {
                        // Chan SSRF qua ffmpeg .m3u8: chi tai truc tiep MP4/WebM bang JDK HttpClient Redirect.NEVER.
                        downloadValidatedBackfillSource(job.sourceUrl().trim(), inputPath);
                    } else {
                        throw new IllegalStateException("Thiếu nguồn đầu vào ffmpeg.");
                    }

                    Path outMp4 = workDir.resolve("preview.mp4");
                    Path ffmpegLog = workDir.resolve("ffmpeg.log");
                    List<String> cmd = new ArrayList<>();
                    cmd.add("ffmpeg");
                    cmd.add("-y");
                    cmd.add("-protocol_whitelist");
                    cmd.add("file,pipe");
                    cmd.add("-i");
                    cmd.add(inputPath.toAbsolutePath().toString());
                    cmd.add("-t");
                    cmd.add(String.valueOf(durSec));
                    cmd.add("-vf");
                    cmd.add("scale='min(" + maxW + ",iw)':-2,fps=24");
                    cmd.add("-c:v");
                    cmd.add("libx264");
                    cmd.add("-profile:v");
                    cmd.add("baseline");
                    cmd.add("-crf");
                    cmd.add("28");
                    cmd.add("-an");
                    cmd.add("-movflags");
                    cmd.add("+faststart");
                    cmd.add(outMp4.toAbsolutePath().toString());
                    ProcessBuilder pb = new ProcessBuilder(cmd);
                    pb.redirectErrorStream(true);
                    pb.redirectOutput(ffmpegLog.toFile());
                    Process p = pb.start();
                    boolean finished = p.waitFor(90, TimeUnit.SECONDS);
                    if (!finished) {
                        p.destroyForcibly();
                        throw new IllegalStateException("ffmpeg preview timeout sau 90s.");
                    }
                    int code = p.exitValue();
                    if (code != 0 || !Files.isRegularFile(outMp4) || Files.size(outMp4) == 0) {
                        throw new IllegalStateException("ffmpeg thoát với mã " + code);
                    }
                    byte[] mp4Bytes = Files.readAllBytes(outMp4);
                    String hash12 = sha256HexBytes(mp4Bytes).substring(0, 12);
                    String key = R2S3Client.previewObjectKey(job.videoId(), hash12, "mp4");
                    String now = nowIso();
                    String url;
                    if (r2Cfg.isConfigured()) {
                        r2Client.putObject(r2Cfg, key, "video/mp4", PREVIEW_CACHE_CONTROL, mp4Bytes);
                        url = resolvePublicUrl(r2Cfg, key);
                    } else {
                        Path mediaRoot = store.dataDir().resolve("adult-media").toAbsolutePath().normalize();
                        Path videoDir = resolveSafeFallbackPath(mediaRoot, String.valueOf(job.videoId()));
                        Files.createDirectories(videoDir);
                        String localName = "preview-" + hash12 + ".mp4";
                        Files.write(resolveSafeFallbackPath(videoDir, localName), mp4Bytes);
                        url = "/api/v1/adult/stream/local/" + job.videoId() + "/" + localName;
                    }
                    record BackfillUpdate(AdultTranscodeJobRecord job, AdultVideoRecord video) {}
                    BackfillUpdate doneUpdate = store.write(m -> {
                        AdultTranscodeJobRecord nextJob = null;
                        for (int i = 0; i < m.jobs.size(); i++) {
                            if (m.jobs.get(i).id() == job.id()) {
                                nextJob = m.jobs.get(i).withFinished("DONE", "", now);
                                m.jobs.set(i, nextJob);
                                break;
                            }
                        }
                        AdultVideoRecord nextVideo = null;
                        for (int i = 0; i < m.videos.size(); i++) {
                            AdultVideoRecord v = m.videos.get(i);
                            if (v.id() == job.videoId()) {
                                nextVideo = v.withPreviewUpdated(url, v.previewWebmUrl(), "READY", durSec * 1000, now);
                                m.videos.set(i, nextVideo);
                                break;
                            }
                        }
                        return new BackfillUpdate(nextJob, nextVideo);
                    });
                    store.syncJobToDb(doneUpdate.job());
                    store.syncVideoToDb(doneUpdate.video());
                    processed++;
                } catch (Exception ex) {
                    failed++;
                    String now = nowIso();
                    record BackfillUpdate(AdultTranscodeJobRecord job, AdultVideoRecord video) {}
                    BackfillUpdate failUpdate = store.write(m -> {
                        AdultTranscodeJobRecord nextJob = null;
                        for (int i = 0; i < m.jobs.size(); i++) {
                            if (m.jobs.get(i).id() == job.id()) {
                                nextJob = m.jobs.get(i).withFinished("FAILED", cleanText(ex.getMessage(), 300, "ffmpeg error"), now);
                                m.jobs.set(i, nextJob);
                                break;
                            }
                        }
                        AdultVideoRecord nextVideo = null;
                        for (int i = 0; i < m.videos.size(); i++) {
                            if (m.videos.get(i).id() == job.videoId()) {
                                nextVideo = m.videos.get(i).withPreviewStatus("FAILED", now);
                                m.videos.set(i, nextVideo);
                                break;
                            }
                        }
                        return new BackfillUpdate(nextJob, nextVideo);
                    });
                    store.syncJobToDb(failUpdate.job());
                    store.syncVideoToDb(failUpdate.video());
                } finally {
                    deleteDirQuietly(workDir);
                }
                PreviewBackfillStatus cur = backfillStatus.get();
                backfillStatus.set(new PreviewBackfillStatus(
                        true, backfillStopRequested.get(),
                        cur.totalCandidates(), cur.enqueuedCount(),
                        cur.skippedM3u8Count(), cur.skippedNoSourceCount(),
                        processed, failed, nowIso(), cur.lastSummary()
                ));
            }
        } finally {
            backfillRunning.set(false);
            PreviewBackfillStatus cur = backfillStatus.get();
            backfillStatus.set(new PreviewBackfillStatus(
                    false, backfillStopRequested.get(),
                    cur.totalCandidates(), cur.enqueuedCount(),
                    cur.skippedM3u8Count(), cur.skippedNoSourceCount(),
                    processed, failed, nowIso(),
                    "Backfill local hoàn tất: thành công=" + processed + ", lỗi=" + failed + "."
            ));
        }
    }

    private static String sha256HexBytes(byte[] bytes) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(bytes);
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static void deleteDirQuietly(Path dir) {
        if (dir == null) return;
        try (var stream = Files.walk(dir)) {
            stream.sorted(Comparator.reverseOrder()).forEach(p -> {
                try {
                    Files.deleteIfExists(p);
                } catch (IOException ignored) {}
            });
        } catch (IOException ignored) {}
    }

    // ------------------------------------------------------------------ Uploader Applications & KYC

    public List<UploaderApplicationRecord> listApplications(String status) {
        String norm = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "";
        return store.snapshot().applications().stream()
                .filter(a -> norm.isEmpty() || norm.equalsIgnoreCase(a.status()))
                .sorted(Comparator.comparingLong(UploaderApplicationRecord::id).reversed())
                .toList();
    }

    public UploaderApplicationRecord approveApplication(long appId, boolean trusted, String actor) {
        String now = nowIso();
        UploaderApplicationRecord updated = store.write(m -> {
            for (int i = 0; i < m.applications.size(); i++) {
                UploaderApplicationRecord cur = m.applications.get(i);
                if (cur.id() == appId) {
                    UploaderApplicationRecord next = cur.withDecision("approved", trusted, actor, "", now);
                    m.applications.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("APPLICATION_NOT_FOUND", "Không tìm thấy hồ sơ người đóng góp.");
        });
        store.syncApplicationToDb(updated);
        store.appendAudit(actor, "adult.uploader.approve", "app:" + appId, true,
                "userId=" + updated.userId() + ", trusted=" + trusted);
        return updated;
    }

    public UploaderApplicationRecord rejectApplication(long appId, String reason, String actor) {
        String cleanReason = cleanText(reason, 500, "Hồ sơ xác minh danh tính chưa đạt yêu cầu.");
        String now = nowIso();
        UploaderApplicationRecord updated = store.write(m -> {
            for (int i = 0; i < m.applications.size(); i++) {
                UploaderApplicationRecord cur = m.applications.get(i);
                if (cur.id() == appId) {
                    UploaderApplicationRecord next = cur.withDecision("rejected", false, actor, cleanReason, now);
                    m.applications.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("APPLICATION_NOT_FOUND", "Không tìm thấy hồ sơ người đóng góp.");
        });
        store.syncApplicationToDb(updated);
        store.appendAudit(actor, "adult.uploader.reject", "app:" + appId, true, cleanReason);
        return updated;
    }

    public UploaderApplicationRecord revokeApplication(long appId, String reason, String actor) {
        String cleanReason = cleanText(reason, 500, "Thu hồi quyền người đóng góp.");
        String now = nowIso();
        final List<AdultVideoRecord> hiddenVideos = new ArrayList<>();

        UploaderApplicationRecord updated = store.write(m -> {
            UploaderApplicationRecord target = null;
            for (int i = 0; i < m.applications.size(); i++) {
                UploaderApplicationRecord cur = m.applications.get(i);
                if (cur.id() == appId) {
                    target = cur.withDecision("revoked", false, actor, cleanReason, now);
                    m.applications.set(i, target);
                    break;
                }
            }
            if (target == null) {
                throw new ResourceNotFoundException("APPLICATION_NOT_FOUND", "Không tìm thấy hồ sơ người đóng góp.");
            }
            String uid = target.userId();
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord v = m.videos.get(i);
                if (uid.equals(v.uploaderUserId())
                        && !"DELETED".equals(v.status())
                        && !"REJECTED".equals(v.status())) {
                    AdultVideoRecord hidden = v.withStatus("HIDDEN", now);
                    m.videos.set(i, hidden);
                    hiddenVideos.add(hidden);
                }
            }
            return target;
        });

        store.syncApplicationToDb(updated);
        for (AdultVideoRecord hv : hiddenVideos) {
            store.syncVideoToDb(hv);
        }
        store.appendAudit(actor, "adult.uploader.revoke", "app:" + appId, true,
                "userId=" + updated.userId() + ", hiddenVideos=" + hiddenVideos.size());
        return updated;
    }

    // ------------------------------------------------------------------ CRUD phu tro

    public List<BlockedHashRecord> listBlockedHashes() {
        return store.snapshot().blockedHashes();
    }

    public BlockedHashRecord addBlockedHash(String rawSha256, String reason, String actor) {
        String sha = normalizeSha256(rawSha256);
        if (sha == null) {
            throw new IllegalArgumentException("Thiếu mã SHA-256 cần chặn.");
        }
        String cleanReason = cleanText(reason, 500, "Nội dung bị chặn theo chính sách an toàn");
        String now = nowIso();
        BlockedHashRecord rec = store.write(m -> {
            m.blockedHashes.removeIf(b -> sha.equalsIgnoreCase(b.sha256Hash()));
            BlockedHashRecord next = new BlockedHashRecord(sha, cleanReason, actor, now);
            m.blockedHashes.add(0, next);
            return next;
        });
        store.syncBlockedHashToDb(rec);
        store.appendAudit(actor, "adult.blocked_hash.add", sha, true, cleanReason);
        return rec;
    }

    public void deleteBlockedHash(String rawSha256, String actor) {
        String sha = normalizeSha256(rawSha256);
        boolean removed = store.write(m -> m.blockedHashes.removeIf(b -> sha != null && sha.equalsIgnoreCase(b.sha256Hash())));
        if (!removed) {
            throw new ResourceNotFoundException("HASH_NOT_FOUND", "Không tìm thấy hash cần xóa.");
        }
        store.deleteBlockedHashFromDb(sha);
        store.appendAudit(actor, "adult.blocked_hash.delete", sha, true, "");
    }

    public List<BannedTermRecord> listBannedTerms() {
        return store.snapshot().bannedTerms();
    }

    public BannedTermRecord addBannedTerm(String rawTerm, String matchMode, String severity, String actor) {
        String term = cleanText(rawTerm, 160, "");
        if (term.isEmpty()) {
            throw new IllegalArgumentException("Từ khóa cấm không được để trống.");
        }
        String mode = cleanText(matchMode, 24, "contains").toLowerCase(Locale.ROOT);
        if (!Set.of("contains", "exact", "regex").contains(mode)) {
            mode = "contains";
        }
        String sev = cleanText(severity, 24, "flag").toLowerCase(Locale.ROOT);
        if (!Set.of("flag", "block").contains(sev)) {
            sev = "flag";
        }
        String finalMode = mode;
        String finalSev = sev;
        String now = nowIso();
        BannedTermRecord rec = store.write(m -> {
            m.bannedTerms.removeIf(t -> t.term().equalsIgnoreCase(term));
            long id = m.nextTermId++;
            BannedTermRecord next = new BannedTermRecord(id, term, finalMode, finalSev, actor, now);
            m.bannedTerms.add(next);
            return next;
        });
        store.syncBannedTermToDb(rec);
        store.appendAudit(actor, "adult.banned_term.add", term, true, finalMode + "/" + finalSev);
        return rec;
    }

    public void deleteBannedTerm(long id, String actor) {
        String removedTerm = store.write(m -> {
            for (int i = 0; i < m.bannedTerms.size(); i++) {
                BannedTermRecord cur = m.bannedTerms.get(i);
                if (cur.id() == id) {
                    m.bannedTerms.remove(i);
                    return cur.term();
                }
            }
            return null;
        });
        if (removedTerm == null) {
            throw new ResourceNotFoundException("TERM_NOT_FOUND", "Không tìm thấy từ khóa cấm.");
        }
        store.deleteBannedTermFromDb(removedTerm);
        store.appendAudit(actor, "adult.banned_term.delete", "term:" + id, true, "");
    }

    public List<AdultCategoryRecord> listAllCategories() {
        return store.listCategories(true, true);
    }

    public AdultCategoryRecord upsertCategory(
            String rawSlug, String rawName, String rawDesc, Integer sortOrder, Boolean enabled, String actor) {
        String slug = slugify(rawSlug, "");
        if (slug.isEmpty()) {
            throw new IllegalArgumentException("Slug danh mục không hợp lệ.");
        }
        String name = cleanText(rawName, 120, slug);
        String desc = cleanText(rawDesc, 500, "");
        int order = sortOrder != null ? sortOrder : 100;
        boolean en = enabled == null || enabled;
        String now = nowIso();

        AdultCategoryRecord saved = store.write(m -> {
            for (int i = 0; i < m.categories.size(); i++) {
                if (m.categories.get(i).slug().equalsIgnoreCase(slug)) {
                    AdultCategoryRecord next = new AdultCategoryRecord(
                            slug, name, desc, order, en, m.categories.get(i).createdAt());
                    m.categories.set(i, next);
                    return next;
                }
            }
            AdultCategoryRecord created = new AdultCategoryRecord(slug, name, desc, order, en, now);
            m.categories.add(created);
            return created;
        });
        store.syncCategoryToDb(saved);
        store.appendAudit(actor, "adult.category.save", slug, true, name);
        return saved;
    }

    public AdultCategoryRecord patchCategory(
            String rawSlug, String rawName, String rawDesc, Integer sortOrder, Boolean enabled, String actor) {
        String slug = slugify(rawSlug, "");
        if (slug.isEmpty()) {
            throw new ResourceNotFoundException("CATEGORY_NOT_FOUND", "Slug danh mục không hợp lệ.");
        }
        AdultCategoryRecord saved = store.write(m -> {
            for (int i = 0; i < m.categories.size(); i++) {
                AdultCategoryRecord cur = m.categories.get(i);
                if (cur.slug().equalsIgnoreCase(slug)) {
                    AdultCategoryRecord next = new AdultCategoryRecord(
                            cur.slug(),
                            hasText(rawName) ? cleanText(rawName, 120, cur.name()) : cur.name(),
                            rawDesc != null ? cleanText(rawDesc, 500, "") : cur.description(),
                            sortOrder != null ? sortOrder : cur.sortOrder(),
                            enabled != null ? enabled : cur.enabled(),
                            cur.createdAt()
                    );
                    m.categories.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("CATEGORY_NOT_FOUND", "Không tìm thấy danh mục '" + slug + "'.");
        });
        store.syncCategoryToDb(saved);
        store.appendAudit(actor, "adult.category.patch", slug, true, "");
        return saved;
    }

    public void deleteCategory(String rawSlug, String actor) {
        String slug = slugify(rawSlug, "");
        if (slug.isEmpty()) {
            throw new ResourceNotFoundException("CATEGORY_NOT_FOUND", "Slug danh mục không hợp lệ.");
        }
        boolean removed = store.write(m -> m.categories.removeIf(c -> c.slug().equalsIgnoreCase(slug)));
        if (!removed) {
            throw new ResourceNotFoundException("CATEGORY_NOT_FOUND", "Không tìm thấy danh mục.");
        }
        store.deleteCategoryFromDb(slug);
        store.appendAudit(actor, "adult.category.delete", slug, true, "");
    }

    public List<AdultReportRecord> listReports(String status) {
        String norm = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "";
        return store.snapshot().reports().stream()
                .filter(r -> norm.isEmpty() || norm.equalsIgnoreCase(r.status()))
                .sorted(Comparator.comparingLong(AdultReportRecord::id).reversed())
                .toList();
    }

    public AdultReportRecord patchReport(long id, String status, String actor) {
        String norm = cleanText(status, 24, "resolved").toLowerCase(Locale.ROOT);
        String now = nowIso();
        AdultReportRecord updated = store.write(m -> {
            for (int i = 0; i < m.reports.size(); i++) {
                if (m.reports.get(i).id() == id) {
                    AdultReportRecord next = m.reports.get(i).withResolution(norm, actor, now);
                    m.reports.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("REPORT_NOT_FOUND", "Không tìm thấy báo cáo.");
        });
        store.syncReportToDb(updated);
        store.appendAudit(actor, "adult.report.patch", "report:" + id, true, norm);
        return updated;
    }

    public List<TakedownRequestRecord> listTakedowns(String status) {
        String norm = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "";
        return store.snapshot().takedowns().stream()
                .filter(t -> norm.isEmpty() || norm.equalsIgnoreCase(t.status()))
                .sorted(Comparator.comparingLong(TakedownRequestRecord::id).reversed())
                .toList();
    }

    public TakedownRequestRecord patchTakedown(long id, String status, String actor) {
        String norm = cleanText(status, 24, "resolved").toLowerCase(Locale.ROOT);
        String now = nowIso();
        TakedownRequestRecord updated = store.write(m -> {
            for (int i = 0; i < m.takedowns.size(); i++) {
                if (m.takedowns.get(i).id() == id) {
                    TakedownRequestRecord next = m.takedowns.get(i).withResolution(norm, actor, now);
                    m.takedowns.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("TAKEDOWN_NOT_FOUND", "Không tìm thấy yêu cầu gỡ nội dung.");
        });
        store.syncTakedownToDb(updated);
        store.appendAudit(actor, "adult.takedown.patch", "takedown:" + id, true, norm);
        return updated;
    }

    public List<AdultAuditRecord> listAudits(int limit) {
        int safe = Math.max(1, Math.min(500, limit));
        return store.snapshot().audits().stream().limit(safe).toList();
    }

    public Map<String, Object> getRunbook() {
        return Map.of(
                "title", "Quy trình vận hành và xử lý sự cố khẩn cấp /phim18",
                "steps", List.of(
                        "1. Khi phát hiện nội dung vi phạm nghiêm trọng / CSAM / không đồng thuận: gọi POST /videos/{id}/emergency-takedown để xóa R2 public, chặn SHA-256, thu hồi uploader và khóa tài khoản.",
                        "2. Kiểm duyệt hồ sơ xác minh danh tính chỉ dành cho vai trò Compliance hoặc Super Admin; mọi lượt xem được ghi vào nhật ký kiểm toán.",
                        "3. Kiểm duyệt video chờ duyệt qua URL playlist có chữ ký tạm thời 1 giờ (/review-playlist) trước khi duyệt xuất bản.",
                        "4. Worker transcode sử dụng HMAC-SHA256 (+/-300s) tại /api/v1/internal/adult/worker/* và tự thu hồi job treo quá 20 phút.",
                        "5. Đồng bộ R2 công khai chạy tự động lúc 00:00 và 06:00 giờ Việt Nam (hoặc kích hoạt tay qua /r2/scan)."
                )
        );
    }

    // ------------------------------------------------------------------ Helpers

    private AdultVideoRecord requireVideo(long videoId) {
        return store.findVideoById(videoId)
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));
    }

    private AdultVideoRecord replaceVideo(long videoId, java.util.function.UnaryOperator<AdultVideoRecord> updater) {
        return store.write(m -> {
            for (int i = 0; i < m.videos.size(); i++) {
                if (m.videos.get(i).id() == videoId) {
                    AdultVideoRecord next = updater.apply(m.videos.get(i));
                    m.videos.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
        });
    }

    private void deleteR2ResourcesQuietly(R2Config r2Cfg, AdultVideoRecord video) {
        if (hasText(video.publicHlsPrefix())) {
            try {
                r2Client.deletePrefix(r2Cfg, video.publicHlsPrefix());
            } catch (RuntimeException ex) {
                log.warn("[adult-mod] Xoa publicHlsPrefix {} loi: {}", video.publicHlsPrefix(), ex.getMessage());
            }
        }
        if (hasText(video.privateHlsPrefix())) {
            try {
                r2Client.deletePrefix(r2Cfg, video.privateHlsPrefix());
            } catch (RuntimeException ex) {
                log.warn("[adult-mod] Xoa privateHlsPrefix {} loi: {}", video.privateHlsPrefix(), ex.getMessage());
            }
        }
        if (hasText(video.rawKey())) {
            try {
                r2Client.deleteObject(r2Cfg, video.rawKey());
            } catch (RuntimeException ex) {
                log.warn("[adult-mod] Xoa rawKey {} loi: {}", video.rawKey(), ex.getMessage());
            }
        }
    }

    private static boolean containsChildSafetyKeyword(String raw) {
        String folded = foldAsciiLower(raw);
        for (String kw : CHILD_SAFETY_KEYWORDS) {
            if (folded.contains(kw)) {
                return true;
            }
        }
        return false;
    }

    private static String resolvePublicUrl(R2Config cfg, String key) {
        if (hasText(cfg.publicDomain())) {
            return cfg.publicDomain() + "/" + key;
        }
        return key;
    }

    private static String contentTypeForKey(String key) {
        String low = key.toLowerCase(Locale.ROOT);
        if (low.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
        if (low.endsWith(".ts")) return "video/mp2t";
        if (low.endsWith(".jpg") || low.endsWith(".jpeg")) return "image/jpeg";
        if (low.endsWith(".png")) return "image/png";
        if (low.endsWith(".webp")) return "image/webp";
        if (low.endsWith(".json")) return "application/json";
        if (low.endsWith(".mp4")) return "video/mp4";
        return "application/octet-stream";
    }

    private record StagedVideo(long sizeBytes, String sha256) {}

    private record ValidatedPoster(byte[] bytes, String mime, String ext) {}

    private String resolveAdminCategorySlug(String type, String rawCategorySlug) {
        String defaultCat = switch (type) {
            case "HENTAI" -> "hentai";
            case "REELS" -> "reels";
            default -> "phim-18";
        };
        String catSlug = cleanText(rawCategorySlug, 64, defaultCat).toLowerCase(Locale.ROOT);
        store.findCategory(catSlug)
                .orElseThrow(() -> new IllegalArgumentException("Danh mục '" + catSlug + "' không tồn tại."));
        return catSlug;
    }

    private static List<String> parseAdminTags(String rawTags) {
        if (!hasText(rawTags)) {
            return List.of();
        }
        List<String> parsed = new ArrayList<>();
        for (String part : rawTags.split(",")) {
            if (hasText(part)) {
                parsed.add(part.trim());
            }
        }
        return sanitizeTags(parsed);
    }

    private static String validateAdminVideoFile(MultipartFile videoFile) {
        if (videoFile == null || videoFile.isEmpty() || videoFile.getSize() <= 0) {
            throw new IllegalArgumentException("Thiếu tệp video hợp lệ (dung lượng phải lớn hơn 0).");
        }
        String ext = extractExtension(videoFile.getOriginalFilename());
        if (!ALLOWED_ADMIN_VIDEO_EXTS.contains(ext)) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_FILE_TYPE",
                    "Tệp video chỉ hỗ trợ định dạng mp4, mov, webm, mkv hoặc m4v."
            );
        }
        String rawContentType = videoFile.getContentType();
        if (hasText(rawContentType)) {
            String baseMime = rawContentType.split(";")[0].trim().toLowerCase(Locale.ROOT);
            if (!ALLOWED_ADMIN_VIDEO_MIMES.contains(baseMime)) {
                throw new AdultStatusException(
                        HttpStatus.BAD_REQUEST,
                        "INVALID_FILE_TYPE",
                        "MIME type video không hợp lệ: " + baseMime
                );
            }
        }
        return ext;
    }

    private static ValidatedPoster validateAdminPosterFile(MultipartFile posterFile) {
        if (posterFile == null || posterFile.isEmpty()) {
            return null;
        }
        if (posterFile.getSize() > MAX_ADMIN_POSTER_BYTES) {
            throw new IllegalArgumentException("Ảnh poster không được vượt quá 10MB.");
        }
        String origExt = extractExtension(posterFile.getOriginalFilename());
        if (!origExt.isEmpty() && !ALLOWED_POSTER_EXTS.contains(origExt)) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_FILE_TYPE",
                    "Poster chỉ chấp nhận định dạng jpg, jpeg, png hoặc webp."
            );
        }
        byte[] bytes;
        try {
            bytes = posterFile.getBytes();
        } catch (IOException ex) {
            throw new IllegalArgumentException("Không đọc được tệp ảnh poster.");
        }
        if (bytes.length == 0 || bytes.length > MAX_ADMIN_POSTER_BYTES) {
            throw new IllegalArgumentException("Dung lượng ảnh poster không hợp lệ (tối đa 10MB).");
        }
        String mime = detectImageMime(bytes);
        if (mime == null) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "INVALID_FILE_TYPE",
                    "Poster chỉ chấp nhận ảnh JPG, JPEG, PNG hoặc WEBP hợp lệ."
            );
        }
        String ext = switch (mime) {
            case "image/png" -> "png";
            case "image/webp" -> "webp";
            default -> "jpg";
        };
        return new ValidatedPoster(bytes, mime, ext);
    }

    private static StagedVideo stageVideoAndHash(MultipartFile videoFile, Path tempTarget) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
        long written = 0L;
        byte[] buffer = new byte[64 * 1024];
        try (InputStream in = videoFile.getInputStream();
             DigestInputStream dis = new DigestInputStream(in, digest);
             var out = Files.newOutputStream(tempTarget)) {
            int read;
            while ((read = dis.read(buffer)) != -1) {
                out.write(buffer, 0, read);
                written += read;
            }
        }
        if (written <= 0L) {
            throw new IllegalArgumentException("Tệp video rỗng (0 byte).");
        }
        return new StagedVideo(written, HexFormat.of().formatHex(digest.digest()));
    }

    private void uploadAdminAssetsToR2(
            R2Config r2Cfg,
            String rawKey,
            String videoMime,
            Path localVideoPath,
            long videoSizeBytes,
            String posterR2Key,
            ValidatedPoster poster
    ) throws IOException {
        r2Client.putObjectFromFile(r2Cfg, rawKey, videoMime, localVideoPath);
        if (poster != null && hasText(posterR2Key)) {
            r2Client.putObject(r2Cfg, posterR2Key, poster.mime(), poster.bytes());
        }
    }

    private static String extractExtension(String filename) {
        if (!hasText(filename)) {
            return "";
        }
        String base = filename.trim().replace('\\', '/');
        int slash = base.lastIndexOf('/');
        if (slash >= 0) {
            base = base.substring(slash + 1);
        }
        int dot = base.lastIndexOf('.');
        if (dot <= 0 || dot == base.length() - 1) {
            return "";
        }
        return base.substring(dot + 1).toLowerCase(Locale.ROOT);
    }

    private static String videoMimeForExt(String ext) {
        return switch (ext) {
            case "mov" -> "video/quicktime";
            case "webm" -> "video/webm";
            case "mkv" -> "video/x-matroska";
            case "m4v" -> "video/x-m4v";
            default -> "video/mp4";
        };
    }

    private static void downloadValidatedBackfillSource(String sourceUrl, Path destPath)
            throws IOException, InterruptedException {
        URI uri = OutboundUrlGuard.requirePublicHttpUrl(sourceUrl);
        String pathLower = uri.getPath() == null ? "" : uri.getPath().toLowerCase(Locale.ROOT);
        if (pathLower.endsWith(".m3u8")) {
            throw new AdultStatusException(
                    HttpStatus.BAD_REQUEST,
                    "REMOTE_M3U8_UNSUPPORTED",
                    "Không hỗ trợ backfill ffmpeg cục bộ từ URL .m3u8 từ xa."
            );
        }
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofSeconds(30))
                .GET()
                .build();
        HttpResponse<InputStream> resp = BACKFILL_HTTP_CLIENT.send(req, HttpResponse.BodyHandlers.ofInputStream());
        try (InputStream in = resp.body()) {
            int status = resp.statusCode();
            if (status != 200) {
                throw new AdultStatusException(
                        HttpStatus.BAD_REQUEST,
                        "REMOTE_SOURCE_ERROR",
                        "Không tải được video nguồn cho backfill (HTTP " + status + ")."
                );
            }
            String contentType = resp.headers().firstValue("Content-Type").orElse("").toLowerCase(Locale.ROOT);
            if (contentType.contains("mpegurl")) {
                throw new AdultStatusException(
                        HttpStatus.BAD_REQUEST,
                        "REMOTE_M3U8_UNSUPPORTED",
                        "Không hỗ trợ backfill ffmpeg cục bộ từ playlist HLS (.m3u8) từ xa."
                );
            }
            byte[] buf = new byte[64 * 1024];
            long total = 0L;
            boolean headerChecked = false;
            try (var out = Files.newOutputStream(destPath)) {
                int read;
                while ((read = in.read(buf)) != -1) {
                    if (!headerChecked) {
                        String head = new String(buf, 0, Math.min(read, 32), StandardCharsets.UTF_8)
                                .replace("\uFEFF", "").trim();
                        if (head.startsWith("#EXTM3U")) {
                            throw new AdultStatusException(
                                    HttpStatus.BAD_REQUEST,
                                    "REMOTE_M3U8_UNSUPPORTED",
                                    "Không hỗ trợ backfill ffmpeg cục bộ từ nội dung playlist HLS (#EXTM3U)."
                            );
                        }
                        headerChecked = true;
                    }
                    total += read;
                    if (total > MAX_BACKFILL_DOWNLOAD_BYTES) {
                        throw new AdultStatusException(
                                HttpStatus.BAD_REQUEST,
                                "REMOTE_SOURCE_TOO_LARGE",
                                "Tệp video nguồn vượt quá giới hạn 200MB cho backfill cục bộ."
                        );
                    }
                    out.write(buf, 0, read);
                }
            }
            if (total <= 0L) {
                throw new IllegalStateException("Tệp video nguồn rỗng.");
            }
        }
    }

    private static AdultVideoRecord copyWithType(AdultVideoRecord v, String nextType) {
        return new AdultVideoRecord(
                v.id(), v.slug(), nextType, v.title(), v.description(), v.categorySlug(), v.tags(),
                v.uploaderUserId(), v.sourceKind(), v.status(), v.durationSec(), v.width(), v.height(),
                v.orientation(), v.fileSizeBytes(), v.sha256Hash(), v.rawKey(), v.privateHlsPrefix(),
                v.publicHlsPrefix(), v.posterUrl(), v.thumbUrl(), v.previewUrl(), v.hlsMasterUrl(),
                v.customPoster(), v.candidatePosterKeys(), v.segmentCount(), v.privateToken(), v.uploadId(),
                v.autoSubmitted(), v.consentAdult18(), v.consentParticipants(), v.consentRights(), v.consentTerms(),
                v.moderationReason(), v.moderationNotes(), v.r2Fingerprint(), v.viewCount(), v.likeCount(),
                v.dislikeCount(), v.commentCount(), v.publishedAt(), v.createdAt(), v.updatedAt(), v.episodes(),
                v.visibility(), v.previewStatus(), v.previewDurationMs(), v.previewUpdatedAt(), v.previewWebmUrl()
        );
    }
}
