package com.rapphim.warehouse.adult.worker;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BannedTermRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.ModerationReviewRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.moderation.AdultModerationService;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;

import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.computeOrientation;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.foldAsciiLower;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.normalizeSha256OrEmpty;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;

/**
 * Quan ly hang doi cong viec transcode HLS cho worker ngoai vi va thu hoi job treo.
 */
@Service
public class AdultWorkerService {

    private static final Logger log = LoggerFactory.getLogger(AdultWorkerService.class);
    public static final int MAX_JOB_ATTEMPTS = 3;
    public static final Duration STALE_PROCESSING_AGE = Duration.ofMinutes(20);

    private final AdultWarehouseStore store;
    private final AdultSettingsService settingsService;
    private final AdultModerationService moderationService;
    private final ObjectProvider<R2S3Client> r2ClientProvider;

    public AdultWorkerService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            AdultModerationService moderationService
    ) {
        this(store, settingsService, moderationService, null);
    }

    @Autowired
    public AdultWorkerService(
            AdultWarehouseStore store,
            AdultSettingsService settingsService,
            AdultModerationService moderationService,
            ObjectProvider<R2S3Client> r2ClientProvider
    ) {
        this.store = store;
        this.settingsService = settingsService;
        this.moderationService = moderationService;
        this.r2ClientProvider = r2ClientProvider;
    }

    public record NextJobPayload(
            long jobId,
            long videoId,
            String category,
            String slug,
            String sourceKey,
            String outputPrefix,
            String segmentExt,
            int segmentSeconds,
            int targetHeight,
            String jobKind,
            String sourceUrl,
            int previewDurationSec,
            int previewMaxWidth,
            boolean previewReelMode,
            boolean previewGenerateWebm
    ) {
        @JsonCreator
        public NextJobPayload {}

        public NextJobPayload(
                long jobId,
                long videoId,
                String category,
                String slug,
                String sourceKey,
                String outputPrefix,
                String segmentExt,
                int segmentSeconds,
                int targetHeight
        ) {
            this(jobId, videoId, category, slug, sourceKey, outputPrefix,
                    segmentExt, segmentSeconds, targetHeight,
                    "FULL_UPLOAD", "", 4, 480, true, false);
        }
    }

    public record WorkerCompleteInput(
            String sha256,
            int durationSec,
            int width,
            int height,
            String orientation,
            String hlsPrefix,
            String previewKey,
            String posterKey,
            List<String> candidatePosterKeys,
            int segmentCount,
            Integer previewDurationMs,
            String previewWebmKey
    ) {
        @JsonCreator
        public WorkerCompleteInput {}

        public WorkerCompleteInput(
                String sha256,
                int durationSec,
                int width,
                int height,
                String orientation,
                String hlsPrefix,
                String previewKey,
                String posterKey,
                List<String> candidatePosterKeys,
                int segmentCount
        ) {
            this(sha256, durationSec, width, height, orientation, hlsPrefix,
                    previewKey, posterKey, candidatePosterKeys, segmentCount, null, null);
        }
    }

    public Optional<NextJobPayload> claimNextJob(String rawWorkerId) {
        String workerId = cleanText(rawWorkerId, 80, "worker");
        String now = nowIso();
        AdultSettings settings = settingsService.getSettings();

        record ClaimedPair(AdultTranscodeJobRecord job, AdultVideoRecord video) {}

        ClaimedPair claimed = store.write(m -> {
            int bestIdx = -1;
            long minJobId = Long.MAX_VALUE;
            for (int i = 0; i < m.jobs.size(); i++) {
                AdultTranscodeJobRecord j = m.jobs.get(i);
                if (!"QUEUED".equalsIgnoreCase(j.status()) || j.id() >= minJobId) {
                    continue;
                }
                if (!isJobClaimableForVideo(m, j)) {
                    continue;
                }
                minJobId = j.id();
                bestIdx = i;
            }
            if (bestIdx < 0) {
                return null;
            }
            AdultTranscodeJobRecord nextJob = m.jobs.get(bestIdx).withClaimed(workerId, now);
            m.jobs.set(bestIdx, nextJob);
            boolean isPreviewOnly = "PREVIEW_ONLY".equalsIgnoreCase(nextJob.jobKind());

            AdultVideoRecord nextVideo = null;
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord v = m.videos.get(i);
                if (v.id() == nextJob.videoId()) {
                    nextVideo = isPreviewOnly
                            ? v.withPreviewStatus("PROCESSING", now)
                            : v.withStatus("PROCESSING", now);
                    m.videos.set(i, nextVideo);
                    break;
                }
            }
            return new ClaimedPair(nextJob, nextVideo);
        });

        if (claimed == null || claimed.video() == null) {
            return Optional.empty();
        }
        store.syncJobToDb(claimed.job());
        store.syncVideoToDb(claimed.video());

        String outputPrefix = hasText(claimed.job().outputR2Prefix())
                ? claimed.job().outputR2Prefix()
                : buildHandleFallbackPrefix(claimed.video().uploaderUserId(), claimed.video().id());

        return Optional.of(new NextJobPayload(
                claimed.job().id(),
                claimed.video().id(),
                claimed.video().categorySlug(),
                claimed.video().slug(),
                claimed.job().rawR2Key(),
                outputPrefix,
                settings.hlsSegmentExt(),
                settings.hlsSegmentSeconds(),
                settings.hlsTargetHeight(),
                claimed.job().jobKind(),
                claimed.job().sourceUrl(),
                settings.adultPreviewDurationSec(),
                settings.adultPreviewMaxWidth(),
                settings.adultPreviewReelMode(),
                settings.adultPreviewGenerateWebm()
        ));
    }

    public AdultVideoRecord completeJob(long jobId, WorkerCompleteInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu dữ liệu hoàn tất job transcode.");
        }
        String now = nowIso();
        String sha256 = normalizeSha256OrEmpty(input.sha256());

        AdultTranscodeJobRecord existingJob = store.findJobById(jobId)
                .orElseThrow(() -> new ResourceNotFoundException("JOB_NOT_FOUND", "Không tìm thấy job transcode."));
        if (!"PROCESSING".equalsIgnoreCase(existingJob.status())) {
            throw new AdultStatusException(HttpStatus.CONFLICT, "INVALID_JOB_STATUS",
                    "Job không ở trạng thái PROCESSING.");
        }

        if ("PREVIEW_ONLY".equalsIgnoreCase(existingJob.jobKind())) {
            return completePreviewOnlyJob(existingJob, input, now);
        }

        if (!sha256.isEmpty() && store.isHashBlocked(sha256)) {
            AdultVideoRecord rejected = store.write(m -> {
                markJobFinished(m, jobId, "DONE", "blocked_hash", now);
                AdultVideoRecord nextVideo = null;
                for (int i = 0; i < m.videos.size(); i++) {
                    AdultVideoRecord v = m.videos.get(i);
                    if (v.id() == existingJob.videoId()) {
                        nextVideo = v.withModeration(
                                "REJECTED",
                                "Phát hiện mã hash nằm trong danh sách chặn.",
                                "urgent:blocked_hash:" + sha256,
                                now
                        );
                        m.videos.set(i, nextVideo);
                        break;
                    }
                }
                long revId = m.nextReviewId++;
                m.reviews.add(new ModerationReviewRecord(
                        revId, existingJob.videoId(), "system-worker", "rejected",
                        "blocked_hash", "Tu dong tu choi vi trung blocked_hash", now));
                return nextVideo;
            });
            store.syncVideoToDb(rejected);
            store.appendAudit("system-worker", "adult.worker.blocked_hash",
                    "video:" + existingJob.videoId(), false, "urgent blocked_hash=" + sha256);
            return rejected;
        }

        AdultVideoRecord currentVideo = store.findVideoById(existingJob.videoId())
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));

        List<String> matchedTerms = findMatchedBannedTerms(currentVideo, store.snapshot().bannedTerms());
        boolean autoFlagged = !matchedTerms.isEmpty();
        String flagNotes = autoFlagged
                ? "Tự động gắn cờ từ khóa cấm: " + String.join(", ", matchedTerms)
                : "";

        AdultSettings settings = settingsService.getSettings();
        boolean isTrusted = store.isUploaderTrusted(currentVideo.uploaderUserId());
        boolean autoPublish = !autoFlagged
                && "trusted_skip".equalsIgnoreCase(settings.approvalMode())
                && isTrusted
                && currentVideo.autoSubmitted();

        String nextPrefix = hasText(input.hlsPrefix()) ? input.hlsPrefix().trim() : existingJob.outputR2Prefix();
        if (!nextPrefix.isEmpty() && !nextPrefix.endsWith("/")) {
            nextPrefix = nextPrefix + "/";
        }
        String finalPrefix = nextPrefix;
        String finalHls = finalPrefix.isEmpty() ? "" : finalPrefix + "index.m3u8";
        String nextPoster = (currentVideo.customPoster() && hasText(currentVideo.posterUrl()))
                ? currentVideo.posterUrl()
                : cleanText(input.posterKey(), 1000, "");
        boolean hasPreviewKey = hasText(input.previewKey());
        String nextPreview = hasPreviewKey
                ? resolvePreviewPublicUrl(input.previewKey(), currentVideo.previewUrl())
                : currentVideo.previewUrl();
        String nextPreviewWebm = hasText(input.previewWebmKey())
                ? resolvePreviewPublicUrl(input.previewWebmKey(), currentVideo.previewWebmUrl())
                : currentVideo.previewWebmUrl();
        String nextPreviewStatus = hasPreviewKey ? "READY" : "NONE";
        int nextPreviewDurationMs = input.previewDurationMs() != null
                ? Math.max(0, input.previewDurationMs())
                : (hasPreviewKey ? currentVideo.previewDurationMs() : 0);
        String nextPreviewUpdatedAt = hasPreviewKey ? now : currentVideo.previewUpdatedAt();

        List<String> candidatePosters = input.candidatePosterKeys() != null
                ? input.candidatePosterKeys() : List.of();
        String nextOrientation = hasText(input.orientation())
                ? input.orientation().trim().toLowerCase(Locale.ROOT)
                : computeOrientation(input.width(), input.height());
        String intermediateStatus = autoPublish ? "PROCESSING" : "PENDING_REVIEW";

        AdultVideoRecord updatedVideo = store.write(m -> {
            markJobFinished(m, jobId, "DONE", "", now);
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord v = m.videos.get(i);
                if (v.id() == existingJob.videoId()) {
                    AdultVideoRecord next = v.withWorkerOutput(
                            sha256,
                            Math.max(0, input.durationSec()),
                            Math.max(0, input.width()),
                            Math.max(0, input.height()),
                            nextOrientation,
                            finalPrefix,
                            finalHls,
                            nextPreview,
                            nextPoster,
                            candidatePosters,
                            Math.max(0, input.segmentCount()),
                            intermediateStatus,
                            "",
                            flagNotes,
                            now,
                            nextPreviewStatus,
                            nextPreviewDurationMs,
                            nextPreviewUpdatedAt,
                            nextPreviewWebm
                    );
                    m.videos.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
        });

        store.findJobById(jobId).ifPresent(store::syncJobToDb);

        if (autoPublish) {
            return moderationService.promoteToPublicAndCleanupRaw(
                    updatedVideo, "system-trusted-auto", "Tự động xuất bản theo chế độ trusted_skip");
        }

        store.syncVideoToDb(updatedVideo);
        return updatedVideo;
    }

    private AdultVideoRecord completePreviewOnlyJob(
            AdultTranscodeJobRecord existingJob, WorkerCompleteInput input, String now) {
        AdultVideoRecord currentVideo = store.findVideoById(existingJob.videoId())
                .orElseThrow(() -> new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video."));
        boolean hasPreviewKey = hasText(input.previewKey());
        String nextPreviewUrl = hasPreviewKey
                ? resolvePreviewPublicUrl(input.previewKey(), currentVideo.previewUrl())
                : currentVideo.previewUrl();
        String nextPreviewWebmUrl = hasText(input.previewWebmKey())
                ? resolvePreviewPublicUrl(input.previewWebmKey(), "")
                : (hasPreviewKey ? "" : currentVideo.previewWebmUrl());
        int nextPreviewDurationMs = input.previewDurationMs() != null
                ? Math.max(0, input.previewDurationMs())
                : currentVideo.previewDurationMs();
        String nextPreviewStatus = hasPreviewKey && hasText(nextPreviewUrl) ? "READY" : "FAILED";

        AdultVideoRecord updatedVideo = store.write(m -> {
            markJobFinished(m, existingJob.id(), "DONE", "", now);
            for (int i = 0; i < m.videos.size(); i++) {
                AdultVideoRecord v = m.videos.get(i);
                if (v.id() == existingJob.videoId()) {
                    AdultVideoRecord next = v.withPreviewUpdated(
                            nextPreviewUrl, nextPreviewWebmUrl, nextPreviewStatus, nextPreviewDurationMs, now);
                    m.videos.set(i, next);
                    return next;
                }
            }
            throw new ResourceNotFoundException("VIDEO_NOT_FOUND", "Không tìm thấy video.");
        });
        store.findJobById(existingJob.id()).ifPresent(store::syncJobToDb);
        store.syncVideoToDb(updatedVideo);
        return updatedVideo;
    }

    public AdultTranscodeJobRecord failJob(long jobId, String rawError) {
        String err = sanitizeError(rawError);
        String now = nowIso();

        record FailResult(AdultTranscodeJobRecord job, AdultVideoRecord video) {}

        FailResult result = store.write(m -> {
            for (int i = 0; i < m.jobs.size(); i++) {
                AdultTranscodeJobRecord j = m.jobs.get(i);
                if (j.id() == jobId) {
                    int nextAttempts = j.attempts() + 1;
                    boolean exhausted = nextAttempts >= MAX_JOB_ATTEMPTS;
                    String nextJobStatus = exhausted ? "FAILED" : "QUEUED";
                    boolean isPreviewOnly = "PREVIEW_ONLY".equalsIgnoreCase(j.jobKind());

                    AdultTranscodeJobRecord nextJob = j.withFailedAttempt(nextAttempts, nextJobStatus, err, now);
                    m.jobs.set(i, nextJob);

                    AdultVideoRecord nextVideo = null;
                    for (int vi = 0; vi < m.videos.size(); vi++) {
                        AdultVideoRecord v = m.videos.get(vi);
                        if (v.id() == j.videoId()) {
                            nextVideo = isPreviewOnly
                                    ? v.withPreviewStatus(exhausted ? "FAILED" : "QUEUED", now)
                                    : v.withStatus(exhausted ? "PROCESSING_FAILED" : "QUEUED", now);
                            m.videos.set(vi, nextVideo);
                            break;
                        }
                    }
                    return new FailResult(nextJob, nextVideo);
                }
            }
            throw new ResourceNotFoundException("JOB_NOT_FOUND", "Không tìm thấy job transcode.");
        });

        store.syncJobToDb(result.job());
        store.syncVideoToDb(result.video());
        return result.job();
    }

    @Scheduled(fixedDelay = 60_000)
    public void scheduledReapStaleJobs() {
        reapStaleJobs(Instant.now().minus(STALE_PROCESSING_AGE));
    }

    public int reapStaleJobs(Instant cutoff) {
        String now = nowIso();
        List<AdultTranscodeJobRecord> reapedJobs = new ArrayList<>();
        List<AdultVideoRecord> reapedVideos = new ArrayList<>();

        store.write(m -> {
            for (int i = 0; i < m.jobs.size(); i++) {
                AdultTranscodeJobRecord j = m.jobs.get(i);
                if (!"PROCESSING".equalsIgnoreCase(j.status()) || !hasText(j.startedAt())) {
                    continue;
                }
                Instant started;
                try {
                    started = Instant.parse(j.startedAt());
                } catch (Exception ex) {
                    started = Instant.EPOCH;
                }
                if (!started.isBefore(cutoff)) {
                    continue;
                }
                AdultTranscodeJobRecord resetJob = j.withFailedAttempt(
                        j.attempts(), "QUEUED", "Worker quá hạn 20 phút, tự động đưa lại hàng đợi.", now);
                m.jobs.set(i, resetJob);
                reapedJobs.add(resetJob);
                boolean isPreviewOnly = "PREVIEW_ONLY".equalsIgnoreCase(j.jobKind());

                for (int vi = 0; vi < m.videos.size(); vi++) {
                    AdultVideoRecord v = m.videos.get(vi);
                    if (v.id() == j.videoId()) {
                        if (isPreviewOnly && "PROCESSING".equalsIgnoreCase(v.previewStatus())) {
                            AdultVideoRecord resetVideo = v.withPreviewStatus("QUEUED", now);
                            m.videos.set(vi, resetVideo);
                            reapedVideos.add(resetVideo);
                        } else if (!isPreviewOnly && "PROCESSING".equals(v.status())) {
                            AdultVideoRecord resetVideo = v.withStatus("QUEUED", now);
                            m.videos.set(vi, resetVideo);
                            reapedVideos.add(resetVideo);
                        }
                        break;
                    }
                }
            }
            return reapedJobs.size();
        });

        for (AdultTranscodeJobRecord j : reapedJobs) store.syncJobToDb(j);
        for (AdultVideoRecord v : reapedVideos) store.syncVideoToDb(v);
        if (!reapedJobs.isEmpty()) {
            log.info("[adult-worker] Da thu hoi {} job treo qua 20 phut ve QUEUED.", reapedJobs.size());
        }
        return reapedJobs.size();
    }

    private String resolvePreviewPublicUrl(String rawKeyOrUrl, String fallback) {
        String cleaned = cleanText(rawKeyOrUrl, 1000, "");
        if (!hasText(cleaned)) {
            return fallback != null ? fallback : "";
        }
        if (cleaned.startsWith("http://") || cleaned.startsWith("https://")
                || cleaned.startsWith("/") || cleaned.startsWith("adult-private/")) {
            return cleaned;
        }
        R2S3Client r2 = r2ClientProvider != null ? r2ClientProvider.getIfAvailable() : null;
        if (r2 != null) {
            R2Config cfg = r2.resolveConfig();
            if (cfg != null && hasText(cfg.publicDomain())) {
                return cfg.publicDomain() + "/" + cleaned;
            }
        }
        return cleaned;
    }

    // ------------------------------------------------------------------ Helpers

    private static boolean isJobClaimableForVideo(AdultWarehouseStore.MutableState m, AdultTranscodeJobRecord job) {
        AdultVideoRecord linked = null;
        for (int i = 0; i < m.videos.size(); i++) {
            if (m.videos.get(i).id() == job.videoId()) {
                linked = m.videos.get(i);
                break;
            }
        }
        if (linked == null) return false;
        String vStatus = linked.status() == null ? "" : linked.status().toUpperCase(Locale.ROOT);
        if ("PREVIEW_ONLY".equalsIgnoreCase(job.jobKind())) {
            return !"DELETED".equals(vStatus) && !"REJECTED".equals(vStatus);
        }
        // Chi cho phep worker nhan job FULL_UPLOAD khi video da o QUEUED hoac APPROVED (chan PENDING_REVIEW/DRAFT/REJECTED/HIDDEN).
        return "QUEUED".equals(vStatus) || "APPROVED".equals(vStatus);
    }

    private String buildHandleFallbackPrefix(String userId, long videoId) {
        String rawHandle = store.snapshot().socialProfiles().stream()
                .filter(p -> userId != null && userId.equals(p.userId()))
                .map(p -> p.handle() == null ? "" : p.handle())
                .findFirst()
                .orElse("");
        String stripped = rawHandle.startsWith("@") ? rawHandle.substring(1) : rawHandle;
        String seg = stripped.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_-]", "-").replaceAll("-{2,}", "-");
        while (seg.startsWith("-")) seg = seg.substring(1);
        while (seg.endsWith("-")) seg = seg.substring(0, seg.length() - 1);
        if (seg.isEmpty()) {
            String uSeg = userId == null ? "" : userId.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_-]", "-");
            seg = uSeg.isEmpty() ? "user-unknown" : "user-" + uSeg;
        }
        return "adult-private/" + seg + "/" + videoId + "/";
    }

    private static void markJobFinished(
            AdultWarehouseStore.MutableState m, long jobId, String status, String err, String now) {
        for (int i = 0; i < m.jobs.size(); i++) {
            if (m.jobs.get(i).id() == jobId) {
                m.jobs.set(i, m.jobs.get(i).withFinished(status, err, now));
                return;
            }
        }
    }

    private static List<String> findMatchedBannedTerms(AdultVideoRecord video, List<BannedTermRecord> terms) {
        if (terms == null || terms.isEmpty()) return List.of();
        String combined = (video.title() == null ? "" : video.title())
                + "\n" + (video.description() == null ? "" : video.description())
                + "\n" + String.join(" ", video.tags());
        String foldedCombined = foldAsciiLower(combined);
        List<String> matched = new ArrayList<>();

        for (BannedTermRecord t : terms) {
            if (!hasText(t.term())) continue;
            String mode = hasText(t.matchMode()) ? t.matchMode().toLowerCase(Locale.ROOT) : "contains";
            boolean hit = switch (mode) {
                case "regex" -> {
                    try {
                        yield Pattern.compile(t.term(), Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE)
                                .matcher(combined).find();
                    } catch (PatternSyntaxException ex) {
                        yield foldedCombined.contains(foldAsciiLower(t.term()));
                    }
                }
                case "exact" -> {
                    String needle = foldAsciiLower(t.term());
                    yield foldedCombined.equals(needle)
                            || Pattern.compile("\\b" + Pattern.quote(needle) + "\\b").matcher(foldedCombined).find();
                }
                default -> foldedCombined.contains(foldAsciiLower(t.term()));
            };
            if (hit) {
                matched.add(t.term());
            }
        }
        return matched.stream().sorted(Comparator.naturalOrder()).toList();
    }

    private static String sanitizeError(String raw) {
        if (!hasText(raw)) return "Lỗi xử lý video không xác định";
        StringBuilder sb = new StringBuilder();
        String trimmed = raw.trim();
        for (int i = 0; i < trimmed.length() && sb.length() < 500; i++) {
            char c = trimmed.charAt(i);
            sb.append(c < 0x20 ? ' ' : c);
        }
        return sb.toString().trim();
    }
}
