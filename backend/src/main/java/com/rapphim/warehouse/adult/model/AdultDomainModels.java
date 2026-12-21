package com.rapphim.warehouse.adult.model;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.text.Normalizer;
import java.time.Instant;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

/**
 * Cac mo hinh mien (domain models) bat bien cho phan he Phim 18+ (/phim18).
 */
public final class AdultDomainModels {

    private AdultDomainModels() {}

    public static final Set<String> VALID_VIDEO_TYPES = Set.of("REELS", "MOVIE_18", "HENTAI");
    public static final Set<String> UPLOADER_ALLOWED_TYPES = Set.of("REELS", "MOVIE_18");
    public static final Set<String> REPORT_TARGETS = Set.of("video", "user", "comment", "message", "room");
    private static final Pattern NON_ASCII_DIACRITICS = Pattern.compile("\\p{InCombiningDiacriticalMarks}+");
    private static final Pattern NON_SLUG_CHARS = Pattern.compile("[^a-z0-9]+");
    private static final Pattern SHA256_HEX = Pattern.compile("^[a-f0-9]{64}$");
    private static final Pattern HANDLE_PATTERN = Pattern.compile("^[a-z0-9_.-]{3,32}$");
    public static final Set<String> VALID_PROFILE_VISIBILITIES = Set.of("public", "friends", "private");
    public static final Set<String> VALID_FRIEND_REQUEST_POLICIES = Set.of("everyone", "friends_of_friends", "nobody");
    public static final Set<String> VALID_ROOM_INVITE_POLICIES = Set.of("everyone", "friends", "nobody");
    public static final Set<String> VALID_ROOM_PRIVACIES = Set.of("PUBLIC", "FRIENDS", "INVITE_ONLY");
    public static final Set<String> VALID_VIDEO_VISIBILITIES = Set.of("PUBLIC", "PRIVATE_AGE_18");
    public static final Set<String> VALID_PAYOUT_METHODS = Set.of("EWALLET", "BANK", "CRYPTO");
    public static final Set<String> VALID_PREVIEW_STATUSES = Set.of("NONE", "QUEUED", "PROCESSING", "READY", "FAILED");
    public static final Set<String> VALID_JOB_KINDS = Set.of("FULL_UPLOAD", "PREVIEW_ONLY");

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CropBox(double x, double y, double scale) {
        public CropBox {
            x = Double.isFinite(x) ? Math.max(0.0, Math.min(100.0, x)) : 50.0;
            y = Double.isFinite(y) ? Math.max(0.0, Math.min(100.0, y)) : 50.0;
            scale = Double.isFinite(scale) ? Math.max(1.0, Math.min(5.0, scale)) : 1.0;
        }

        public static CropBox defaults() {
            return new CropBox(50.0, 50.0, 1.0);
        }

        @JsonCreator
        public static CropBox fromJson(
                @JsonProperty("x") Double x,
                @JsonProperty("y") Double y,
                @JsonProperty("scale") Double scale
        ) {
            return new CropBox(
                    x != null ? x : 50.0,
                    y != null ? y : 50.0,
                    scale != null ? scale : 1.0
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultEpisodeRecord(
            String slug,
            String name,
            String hlsUrl
    ) {
        public AdultEpisodeRecord {
            slug = hasText(slug) ? slug.trim() : "";
            name = hasText(name) ? name.trim() : "";
            hlsUrl = hasText(hlsUrl) ? hlsUrl.trim() : "";
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultVideoRecord(
            long id,
            String slug,
            String type,
            String title,
            String description,
            String categorySlug,
            List<String> tags,
            String uploaderUserId,
            String sourceKind,
            String status,
            int durationSec,
            int width,
            int height,
            String orientation,
            long fileSizeBytes,
            String sha256Hash,
            String rawKey,
            String privateHlsPrefix,
            String publicHlsPrefix,
            String posterUrl,
            String thumbUrl,
            String previewUrl,
            String hlsMasterUrl,
            boolean customPoster,
            List<String> candidatePosterKeys,
            int segmentCount,
            String privateToken,
            String uploadId,
            boolean autoSubmitted,
            boolean consentAdult18,
            boolean consentParticipants,
            boolean consentRights,
            boolean consentTerms,
            String moderationReason,
            String moderationNotes,
            String r2Fingerprint,
            long viewCount,
            long likeCount,
            long dislikeCount,
            long commentCount,
            String publishedAt,
            String createdAt,
            String updatedAt,
            List<AdultEpisodeRecord> episodes,
            String visibility,
            String previewStatus,
            int previewDurationMs,
            String previewUpdatedAt,
            String previewWebmUrl
    ) {
        public AdultVideoRecord {
            tags = tags == null ? List.of() : List.copyOf(tags);
            candidatePosterKeys = candidatePosterKeys == null ? List.of() : List.copyOf(candidatePosterKeys);
            episodes = episodes == null ? List.of() : List.copyOf(episodes);
            orientation = hasText(orientation) ? orientation : computeOrientation(width, height);
            sourceKind = hasText(sourceKind) ? sourceKind : "user_upload";
            status = hasText(status) ? status : "DRAFT";
            visibility = normalizeVideoVisibility(visibility);
            previewStatus = normalizePreviewStatus(previewStatus, previewUrl);
            previewDurationMs = Math.max(0, previewDurationMs);
            previewUpdatedAt = hasText(previewUpdatedAt) ? previewUpdatedAt.trim() : null;
            previewWebmUrl = previewWebmUrl == null ? "" : previewWebmUrl.trim();
        }

        public AdultVideoRecord(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String sourceKind,
                String status,
                int durationSec,
                int width,
                int height,
                String orientation,
                long fileSizeBytes,
                String sha256Hash,
                String rawKey,
                String privateHlsPrefix,
                String publicHlsPrefix,
                String posterUrl,
                String thumbUrl,
                String previewUrl,
                String hlsMasterUrl,
                boolean customPoster,
                List<String> candidatePosterKeys,
                int segmentCount,
                String privateToken,
                String uploadId,
                boolean autoSubmitted,
                boolean consentAdult18,
                boolean consentParticipants,
                boolean consentRights,
                boolean consentTerms,
                String moderationReason,
                String moderationNotes,
                String r2Fingerprint,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                String publishedAt,
                String createdAt,
                String updatedAt,
                List<AdultEpisodeRecord> episodes,
                String visibility
        ) {
            this(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind, status,
                    durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, updatedAt,
                    episodes, visibility,
                    hasText(previewUrl) ? "READY" : "NONE", 0, null, ""
            );
        }

        public AdultVideoRecord(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String sourceKind,
                String status,
                int durationSec,
                int width,
                int height,
                String orientation,
                long fileSizeBytes,
                String sha256Hash,
                String rawKey,
                String privateHlsPrefix,
                String publicHlsPrefix,
                String posterUrl,
                String thumbUrl,
                String previewUrl,
                String hlsMasterUrl,
                boolean customPoster,
                List<String> candidatePosterKeys,
                int segmentCount,
                String privateToken,
                String uploadId,
                boolean autoSubmitted,
                boolean consentAdult18,
                boolean consentParticipants,
                boolean consentRights,
                boolean consentTerms,
                String moderationReason,
                String moderationNotes,
                String r2Fingerprint,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                String publishedAt,
                String createdAt,
                String updatedAt,
                List<AdultEpisodeRecord> episodes
        ) {
            this(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind, status,
                    durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, updatedAt,
                    episodes, "PUBLIC"
            );
        }

        public AdultVideoRecord(
                long id,
                String slug,
                String type,
                String title,
                String description,
                String categorySlug,
                List<String> tags,
                String uploaderUserId,
                String sourceKind,
                String status,
                int durationSec,
                int width,
                int height,
                String orientation,
                long fileSizeBytes,
                String sha256Hash,
                String rawKey,
                String privateHlsPrefix,
                String publicHlsPrefix,
                String posterUrl,
                String thumbUrl,
                String previewUrl,
                String hlsMasterUrl,
                boolean customPoster,
                List<String> candidatePosterKeys,
                int segmentCount,
                String privateToken,
                String uploadId,
                boolean autoSubmitted,
                boolean consentAdult18,
                boolean consentParticipants,
                boolean consentRights,
                boolean consentTerms,
                String moderationReason,
                String moderationNotes,
                String r2Fingerprint,
                long viewCount,
                long likeCount,
                long dislikeCount,
                long commentCount,
                String publishedAt,
                String createdAt,
                String updatedAt
        ) {
            this(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind, status,
                    durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, updatedAt,
                    List.of(), "PUBLIC"
            );
        }

        @JsonCreator
        public static AdultVideoRecord fromJson(
                @JsonProperty("id") Long id,
                @JsonProperty("slug") String slug,
                @JsonProperty("type") String type,
                @JsonProperty("title") String title,
                @JsonProperty("description") String description,
                @JsonProperty("categorySlug") String categorySlug,
                @JsonProperty("tags") List<String> tags,
                @JsonProperty("uploaderUserId") String uploaderUserId,
                @JsonProperty("sourceKind") String sourceKind,
                @JsonProperty("status") String status,
                @JsonProperty("durationSec") Integer durationSec,
                @JsonProperty("width") Integer width,
                @JsonProperty("height") Integer height,
                @JsonProperty("orientation") String orientation,
                @JsonProperty("fileSizeBytes") Long fileSizeBytes,
                @JsonProperty("sha256Hash") String sha256Hash,
                @JsonProperty("rawKey") String rawKey,
                @JsonProperty("privateHlsPrefix") String privateHlsPrefix,
                @JsonProperty("publicHlsPrefix") String publicHlsPrefix,
                @JsonProperty("posterUrl") String posterUrl,
                @JsonProperty("thumbUrl") String thumbUrl,
                @JsonProperty("previewUrl") String previewUrl,
                @JsonProperty("hlsMasterUrl") String hlsMasterUrl,
                @JsonProperty("customPoster") Boolean customPoster,
                @JsonProperty("candidatePosterKeys") List<String> candidatePosterKeys,
                @JsonProperty("segmentCount") Integer segmentCount,
                @JsonProperty("privateToken") String privateToken,
                @JsonProperty("uploadId") String uploadId,
                @JsonProperty("autoSubmitted") Boolean autoSubmitted,
                @JsonProperty("consentAdult18") Boolean consentAdult18,
                @JsonProperty("consentParticipants") Boolean consentParticipants,
                @JsonProperty("consentRights") Boolean consentRights,
                @JsonProperty("consentTerms") Boolean consentTerms,
                @JsonProperty("moderationReason") String moderationReason,
                @JsonProperty("moderationNotes") String moderationNotes,
                @JsonProperty("r2Fingerprint") String r2Fingerprint,
                @JsonProperty("viewCount") Long viewCount,
                @JsonProperty("likeCount") Long likeCount,
                @JsonProperty("dislikeCount") Long dislikeCount,
                @JsonProperty("commentCount") Long commentCount,
                @JsonProperty("publishedAt") String publishedAt,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("episodes") List<AdultEpisodeRecord> episodes,
                @JsonProperty("visibility") String visibility,
                @JsonProperty("previewStatus") String previewStatus,
                @JsonProperty("previewDurationMs") Integer previewDurationMs,
                @JsonProperty("previewUpdatedAt") String previewUpdatedAt,
                @JsonProperty("previewWebmUrl") String previewWebmUrl
        ) {
            return new AdultVideoRecord(
                    id != null ? id : 0L,
                    slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind, status,
                    durationSec != null ? durationSec : 0,
                    width != null ? width : 0,
                    height != null ? height : 0,
                    orientation,
                    fileSizeBytes != null ? fileSizeBytes : 0L,
                    sha256Hash, rawKey, privateHlsPrefix, publicHlsPrefix,
                    posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    Boolean.TRUE.equals(customPoster),
                    candidatePosterKeys,
                    segmentCount != null ? segmentCount : 0,
                    privateToken, uploadId,
                    Boolean.TRUE.equals(autoSubmitted),
                    Boolean.TRUE.equals(consentAdult18),
                    Boolean.TRUE.equals(consentParticipants),
                    Boolean.TRUE.equals(consentRights),
                    Boolean.TRUE.equals(consentTerms),
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount != null ? viewCount : 0L,
                    likeCount != null ? likeCount : 0L,
                    dislikeCount != null ? dislikeCount : 0L,
                    commentCount != null ? commentCount : 0L,
                    publishedAt, createdAt, updatedAt,
                    episodes,
                    visibility,
                    normalizePreviewStatus(previewStatus, previewUrl),
                    previewDurationMs != null ? Math.max(0, previewDurationMs) : 0,
                    previewUpdatedAt,
                    previewWebmUrl
            );
        }

        public boolean hasAllConsents() {
            return consentAdult18 && consentParticipants && consentRights && consentTerms;
        }

        public AdultVideoRecord withStatus(String nextStatus, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    nextStatus, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withVisibility(String nextVisibility, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    status, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, nextVisibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withUploadCompleted(String nextSha256, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    "DRAFT", durationSec, width, height, orientation, fileSizeBytes, nextSha256,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withPoster(String nextPosterUrl, boolean nextCustomPoster, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    status, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, nextPosterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    nextCustomPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withConsents(boolean c1, boolean c2, boolean c3, boolean c4, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    status, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    c1, c2, c3, c4, moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withSubmitted(String nextPrivateHlsPrefix, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    "QUEUED", durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, nextPrivateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, true,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withMetadataEdited(
                String nextTitle, String nextDesc, String nextCat, List<String> nextTags,
                String nextStatus, String nextPoster, String now) {
            return new AdultVideoRecord(
                    id, slug, type,
                    nextTitle != null ? nextTitle : title,
                    nextDesc != null ? nextDesc : description,
                    nextCat != null ? nextCat : categorySlug,
                    nextTags != null ? List.copyOf(nextTags) : tags,
                    uploaderUserId, sourceKind,
                    nextStatus != null ? nextStatus : status,
                    durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix,
                    nextPoster != null ? nextPoster : posterUrl,
                    thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withWorkerOutput(
                String nextSha256, int nextDurationSec, int nextWidth, int nextHeight, String nextOrientation,
                String nextPrivateHlsPrefix, String nextHlsUrl, String nextPreviewUrl,
                String nextPosterUrl, List<String> nextCandidatePosters, int nextSegmentCount,
                String nextStatus, String nextReason, String nextNotes, String now) {
            return withWorkerOutput(
                    nextSha256, nextDurationSec, nextWidth, nextHeight, nextOrientation,
                    nextPrivateHlsPrefix, nextHlsUrl, nextPreviewUrl,
                    nextPosterUrl, nextCandidatePosters, nextSegmentCount,
                    nextStatus, nextReason, nextNotes, now,
                    hasText(nextPreviewUrl) ? "READY" : "NONE",
                    previewDurationMs,
                    hasText(nextPreviewUrl) ? now : previewUpdatedAt,
                    previewWebmUrl
            );
        }

        public AdultVideoRecord withWorkerOutput(
                String nextSha256, int nextDurationSec, int nextWidth, int nextHeight, String nextOrientation,
                String nextPrivateHlsPrefix, String nextHlsUrl, String nextPreviewUrl,
                String nextPosterUrl, List<String> nextCandidatePosters, int nextSegmentCount,
                String nextStatus, String nextReason, String nextNotes, String now,
                String nextPreviewStatus, int nextPreviewDurationMs, String nextPreviewUpdatedAt,
                String nextPreviewWebmUrl) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    nextStatus, nextDurationSec, nextWidth, nextHeight,
                    hasText(nextOrientation) ? nextOrientation : computeOrientation(nextWidth, nextHeight),
                    fileSizeBytes,
                    hasText(nextSha256) ? nextSha256 : sha256Hash,
                    rawKey, nextPrivateHlsPrefix, publicHlsPrefix, nextPosterUrl, thumbUrl,
                    nextPreviewUrl, nextHlsUrl, customPoster, nextCandidatePosters, nextSegmentCount,
                    privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    nextReason, nextNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount,
                    "PUBLISHED".equals(nextStatus) ? (hasText(publishedAt) ? publishedAt : now) : publishedAt,
                    createdAt, now, episodes, visibility,
                    nextPreviewStatus, nextPreviewDurationMs, nextPreviewUpdatedAt, nextPreviewWebmUrl
            );
        }

        public AdultVideoRecord withPreviewStatus(String nextPreviewStatus, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    status, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    nextPreviewStatus, previewDurationMs, now, previewWebmUrl
            );
        }

        public AdultVideoRecord withPreviewUpdated(
                String nextPreviewUrl,
                String nextPreviewWebmUrl,
                String nextPreviewStatus,
                int nextPreviewDurationMs,
                String now
        ) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    status, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl,
                    nextPreviewUrl != null ? nextPreviewUrl : previewUrl,
                    hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    nextPreviewStatus, nextPreviewDurationMs, now,
                    nextPreviewWebmUrl != null ? nextPreviewWebmUrl : previewWebmUrl
            );
        }

        public AdultVideoRecord withPublishedCleanup(
                String nextPublicPrefix, String nextHlsUrl, String nextRawKey, String nextPrivatePrefix,
                String nextStatus, String nextReason, String nextNotes, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    nextStatus, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    nextRawKey, nextPrivatePrefix, nextPublicPrefix, posterUrl, thumbUrl, previewUrl, nextHlsUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    nextReason, nextNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount,
                    "PUBLISHED".equals(nextStatus) ? (hasText(publishedAt) ? publishedAt : now) : publishedAt,
                    createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withModeration(String nextStatus, String nextReason, String nextNotes, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    nextStatus, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    nextReason, nextNotes, r2Fingerprint,
                    viewCount, likeCount, dislikeCount, commentCount, publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }

        public AdultVideoRecord withCounters(
                long nextViews, long nextLikes, long nextDislikes, long nextComments, String now) {
            return new AdultVideoRecord(
                    id, slug, type, title, description, categorySlug, tags, uploaderUserId, sourceKind,
                    status, durationSec, width, height, orientation, fileSizeBytes, sha256Hash,
                    rawKey, privateHlsPrefix, publicHlsPrefix, posterUrl, thumbUrl, previewUrl, hlsMasterUrl,
                    customPoster, candidatePosterKeys, segmentCount, privateToken, uploadId, autoSubmitted,
                    consentAdult18, consentParticipants, consentRights, consentTerms,
                    moderationReason, moderationNotes, r2Fingerprint,
                    Math.max(0L, nextViews), Math.max(0L, nextLikes),
                    Math.max(0L, nextDislikes), Math.max(0L, nextComments),
                    publishedAt, createdAt, now, episodes, visibility,
                    previewStatus, previewDurationMs, previewUpdatedAt, previewWebmUrl
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record UploaderApplicationRecord(
            long id,
            String userId,
            String email,
            String fullName,
            String idDocR2Key,
            String selfieR2Key,
            String status,
            boolean trusted,
            int strikeCount,
            String reviewerActor,
            String rejectReason,
            String reviewedAt,
            String kycPurgeAt,
            String createdAt,
            String updatedAt
    ) {
        public UploaderApplicationRecord withDecision(
                String nextStatus, boolean nextTrusted, String actor, String reason, String now) {
            return new UploaderApplicationRecord(
                    id, userId, email, fullName, idDocR2Key, selfieR2Key,
                    nextStatus, nextTrusted, strikeCount, actor, reason, now, kycPurgeAt, createdAt, now
            );
        }

        public UploaderApplicationRecord withStrikeIncrement(String now) {
            return new UploaderApplicationRecord(
                    id, userId, email, fullName, idDocR2Key, selfieR2Key,
                    status, trusted, strikeCount + 1, reviewerActor, rejectReason, reviewedAt, kycPurgeAt, createdAt, now
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultTranscodeJobRecord(
            long id,
            long videoId,
            String rawR2Key,
            String outputR2Prefix,
            String status,
            int attempts,
            String workerId,
            String errorMessage,
            String startedAt,
            String finishedAt,
            String createdAt,
            String updatedAt,
            String jobKind,
            String sourceUrl
    ) {
        public AdultTranscodeJobRecord {
            jobKind = normalizeJobKind(jobKind);
            sourceUrl = sourceUrl == null ? "" : sourceUrl.trim();
        }

        public AdultTranscodeJobRecord(
                long id,
                long videoId,
                String rawR2Key,
                String outputR2Prefix,
                String status,
                int attempts,
                String workerId,
                String errorMessage,
                String startedAt,
                String finishedAt,
                String createdAt,
                String updatedAt
        ) {
            this(id, videoId, rawR2Key, outputR2Prefix, status, attempts, workerId,
                    errorMessage, startedAt, finishedAt, createdAt, updatedAt, "FULL_UPLOAD", "");
        }

        @JsonCreator
        public static AdultTranscodeJobRecord fromJson(
                @JsonProperty("id") Long id,
                @JsonProperty("videoId") Long videoId,
                @JsonProperty("rawR2Key") String rawR2Key,
                @JsonProperty("outputR2Prefix") String outputR2Prefix,
                @JsonProperty("status") String status,
                @JsonProperty("attempts") Integer attempts,
                @JsonProperty("workerId") String workerId,
                @JsonProperty("errorMessage") String errorMessage,
                @JsonProperty("startedAt") String startedAt,
                @JsonProperty("finishedAt") String finishedAt,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("jobKind") String jobKind,
                @JsonProperty("sourceUrl") String sourceUrl
        ) {
            return new AdultTranscodeJobRecord(
                    id != null ? id : 0L,
                    videoId != null ? videoId : 0L,
                    rawR2Key,
                    outputR2Prefix,
                    status,
                    attempts != null ? attempts : 0,
                    workerId,
                    errorMessage,
                    startedAt,
                    finishedAt,
                    createdAt,
                    updatedAt,
                    jobKind,
                    sourceUrl
            );
        }

        public AdultTranscodeJobRecord withClaimed(String nextWorkerId, String now) {
            return new AdultTranscodeJobRecord(
                    id, videoId, rawR2Key, outputR2Prefix, "PROCESSING",
                    attempts, nextWorkerId, "", now, finishedAt, createdAt, now, jobKind, sourceUrl
            );
        }

        public AdultTranscodeJobRecord withFinished(String nextStatus, String nextError, String now) {
            return new AdultTranscodeJobRecord(
                    id, videoId, rawR2Key, outputR2Prefix, nextStatus,
                    attempts, workerId, nextError, startedAt, now, createdAt, now, jobKind, sourceUrl
            );
        }

        public AdultTranscodeJobRecord withFailedAttempt(int nextAttempts, String nextStatus, String err, String now) {
            return new AdultTranscodeJobRecord(
                    id, videoId, rawR2Key, outputR2Prefix, nextStatus,
                    nextAttempts, "QUEUED".equals(nextStatus) ? null : workerId, err,
                    "QUEUED".equals(nextStatus) ? null : startedAt,
                    "FAILED".equals(nextStatus) ? now : finishedAt,
                    createdAt, now, jobKind, sourceUrl
            );
        }

        public AdultTranscodeJobRecord withRetried(String now) {
            return new AdultTranscodeJobRecord(
                    id, videoId, rawR2Key, outputR2Prefix, "QUEUED",
                    0, null, "", null, null, createdAt, now, jobKind, sourceUrl
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultCategoryRecord(
            String slug,
            String name,
            String description,
            int sortOrder,
            boolean enabled,
            String createdAt,
            String scopeType
    ) {
        public AdultCategoryRecord {
            scopeType = hasText(scopeType) ? normalizeVideoType(scopeType) : "";
        }

        public AdultCategoryRecord(
                String slug,
                String name,
                String description,
                int sortOrder,
                boolean enabled,
                String createdAt
        ) {
            this(slug, name, description, sortOrder, enabled, createdAt, "");
        }

        @JsonCreator
        public static AdultCategoryRecord fromJson(
                @JsonProperty("slug") String slug,
                @JsonProperty("name") String name,
                @JsonProperty("description") String description,
                @JsonProperty("sortOrder") Integer sortOrder,
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("scopeType") String scopeType
        ) {
            return new AdultCategoryRecord(
                    slug,
                    name,
                    description,
                    sortOrder != null ? sortOrder : 100,
                    enabled == null || enabled,
                    createdAt,
                    scopeType
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ModerationReviewRecord(
            long id,
            long videoId,
            String reviewerActor,
            String decision,
            String reason,
            String notes,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record BlockedHashRecord(
            String sha256Hash,
            String reason,
            String addedBy,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record BannedTermRecord(
            long id,
            String term,
            String matchMode,
            String severity,
            String addedBy,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultReportRecord(
            long id,
            String targetType,
            String targetId,
            String reporterUserId,
            String reasonCode,
            String detail,
            String status,
            String resolvedBy,
            String resolvedAt,
            String createdAt
    ) {
        public AdultReportRecord withResolution(String nextStatus, String actor, String now) {
            return new AdultReportRecord(
                    id, targetType, targetId, reporterUserId, reasonCode, detail,
                    nextStatus, actor, now, createdAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TakedownRequestRecord(
            long id,
            Long videoId,
            String requesterName,
            String requesterEmail,
            String claimType,
            String evidenceUrl,
            String description,
            String priority,
            String status,
            String handledBy,
            String handledAt,
            String createdAt
    ) {
        public TakedownRequestRecord withResolution(String nextStatus, String actor, String now) {
            return new TakedownRequestRecord(
                    id, videoId, requesterName, requesterEmail, claimType, evidenceUrl,
                    description, priority, nextStatus, actor, now, createdAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultAuditRecord(
            String at,
            String actor,
            String action,
            String target,
            boolean ok,
            String detail
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultCommentRecord(
            long id,
            long videoId,
            String userId,
            Long parentId,
            String body,
            String status,
            String createdAt,
            String updatedAt
    ) {
        public AdultCommentRecord {
            status = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "visible";
        }

        public AdultCommentRecord withStatus(String nextStatus, String now) {
            return new AdultCommentRecord(id, videoId, userId, parentId, body, nextStatus, createdAt, now);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultWatchHistoryRecord(
            String userId,
            long videoId,
            int positionSec,
            int durationSec,
            String lastWatchedAt
    ) {
        public AdultWatchHistoryRecord {
            positionSec = Math.max(0, positionSec);
            durationSec = Math.max(0, durationSec);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultPinConfigRecord(
            String userId,
            String pinHash,
            String updatedAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ContributorLedgerRecord(
            long id,
            String userId,
            String reasonCode,
            int deltaPoints,
            Long refVideoId,
            String note,
            String actor,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SocialProfileRecord(
            String userId,
            String handle,
            String bio,
            String profileVisibility,
            String whoCanFriendRequest,
            String whoCanInviteRoom,
            boolean showOnline,
            String adultPinHash,
            String createdAt,
            String updatedAt,
            String country,
            String city,
            String gender,
            String relationshipStatus,
            String sexualOrientation,
            CropBox avatarCrop,
            CropBox bgCrop,
            boolean hideBackgroundPublic,
            boolean socialLocked
    ) {
        public SocialProfileRecord {
            handle = hasText(handle) ? handle.trim().toLowerCase(Locale.ROOT) : "";
            bio = cleanText(bio, 1000, "");
            profileVisibility = normalizeChoice(profileVisibility, VALID_PROFILE_VISIBILITIES, "public");
            whoCanFriendRequest = normalizeChoice(whoCanFriendRequest, VALID_FRIEND_REQUEST_POLICIES, "everyone");
            whoCanInviteRoom = normalizeChoice(whoCanInviteRoom, VALID_ROOM_INVITE_POLICIES, "everyone");
            country = cleanText(country, 80, "");
            city = cleanText(city, 80, "");
            gender = cleanText(gender, 40, "");
            relationshipStatus = cleanText(relationshipStatus, 60, "");
            sexualOrientation = cleanText(sexualOrientation, 60, "");
            avatarCrop = avatarCrop != null ? avatarCrop : CropBox.defaults();
            bgCrop = bgCrop != null ? bgCrop : CropBox.defaults();
        }

        public SocialProfileRecord(
                String userId,
                String handle,
                String bio,
                String profileVisibility,
                String whoCanFriendRequest,
                String whoCanInviteRoom,
                boolean showOnline,
                String adultPinHash,
                String createdAt,
                String updatedAt
        ) {
            this(userId, handle, bio, profileVisibility, whoCanFriendRequest, whoCanInviteRoom,
                    showOnline, adultPinHash, createdAt, updatedAt,
                    "", "", "", "", "", CropBox.defaults(), CropBox.defaults(), false, false);
        }

        @JsonCreator
        public static SocialProfileRecord fromJson(
                @JsonProperty("userId") String userId,
                @JsonProperty("handle") String handle,
                @JsonProperty("bio") String bio,
                @JsonProperty("profileVisibility") String profileVisibility,
                @JsonProperty("whoCanFriendRequest") String whoCanFriendRequest,
                @JsonProperty("whoCanInviteRoom") String whoCanInviteRoom,
                @JsonProperty("showOnline") Boolean showOnline,
                @JsonProperty("adultPinHash") String adultPinHash,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("country") String country,
                @JsonProperty("city") String city,
                @JsonProperty("gender") String gender,
                @JsonProperty("relationshipStatus") String relationshipStatus,
                @JsonProperty("sexualOrientation") String sexualOrientation,
                @JsonProperty("avatarCrop") CropBox avatarCrop,
                @JsonProperty("bgCrop") CropBox bgCrop,
                @JsonProperty("hideBackgroundPublic") Boolean hideBackgroundPublic,
                @JsonProperty("socialLocked") Boolean socialLocked
        ) {
            return new SocialProfileRecord(
                    userId, handle, bio, profileVisibility, whoCanFriendRequest, whoCanInviteRoom,
                    showOnline == null || showOnline, adultPinHash, createdAt, updatedAt,
                    country, city, gender, relationshipStatus, sexualOrientation,
                    avatarCrop, bgCrop,
                    Boolean.TRUE.equals(hideBackgroundPublic),
                    Boolean.TRUE.equals(socialLocked)
            );
        }

        public SocialProfileRecord withProfile(String nextHandle, String nextBio, String now) {
            return new SocialProfileRecord(
                    userId, nextHandle, nextBio, profileVisibility, whoCanFriendRequest,
                    whoCanInviteRoom, showOnline, adultPinHash, createdAt, now,
                    country, city, gender, relationshipStatus, sexualOrientation,
                    avatarCrop, bgCrop, hideBackgroundPublic, socialLocked
            );
        }

        public SocialProfileRecord withFullProfile(
                String nextHandle,
                String nextBio,
                String nextCountry,
                String nextCity,
                String nextGender,
                String nextRelationshipStatus,
                String nextSexualOrientation,
                CropBox nextAvatarCrop,
                CropBox nextBgCrop,
                boolean nextHideBgPublic,
                String now
        ) {
            return new SocialProfileRecord(
                    userId, nextHandle, nextBio, profileVisibility, whoCanFriendRequest,
                    whoCanInviteRoom, showOnline, adultPinHash, createdAt, now,
                    nextCountry, nextCity, nextGender, nextRelationshipStatus, nextSexualOrientation,
                    nextAvatarCrop, nextBgCrop, nextHideBgPublic, socialLocked
            );
        }

        public SocialProfileRecord withAdminSocialModeration(
                Boolean nextSocialLocked,
                Boolean nextHideBackgroundPublic,
                String nextBio,
                String nextCountry,
                String nextCity,
                String nextGender,
                String nextRelationshipStatus,
                String nextSexualOrientation,
                String now
        ) {
            return new SocialProfileRecord(
                    userId, handle,
                    nextBio != null ? nextBio : bio,
                    profileVisibility, whoCanFriendRequest, whoCanInviteRoom, showOnline, adultPinHash, createdAt, now,
                    nextCountry != null ? nextCountry : country,
                    nextCity != null ? nextCity : city,
                    nextGender != null ? nextGender : gender,
                    nextRelationshipStatus != null ? nextRelationshipStatus : relationshipStatus,
                    nextSexualOrientation != null ? nextSexualOrientation : sexualOrientation,
                    avatarCrop, bgCrop,
                    nextHideBackgroundPublic != null ? nextHideBackgroundPublic : hideBackgroundPublic,
                    nextSocialLocked != null ? nextSocialLocked : socialLocked
            );
        }

        public SocialProfileRecord withPrivacy(
                String nextVis, String nextFriendPolicy, String nextInvitePolicy, Boolean nextShowOnline, String now) {
            return new SocialProfileRecord(
                    userId, handle, bio,
                    nextVis != null ? nextVis : profileVisibility,
                    nextFriendPolicy != null ? nextFriendPolicy : whoCanFriendRequest,
                    nextInvitePolicy != null ? nextInvitePolicy : whoCanInviteRoom,
                    nextShowOnline != null ? nextShowOnline : showOnline,
                    adultPinHash, createdAt, now,
                    country, city, gender, relationshipStatus, sexualOrientation,
                    avatarCrop, bgCrop, hideBackgroundPublic, socialLocked
            );
        }

        public SocialProfileRecord withAdultPinHash(String nextPinHash, String now) {
            return new SocialProfileRecord(
                    userId, handle, bio, profileVisibility, whoCanFriendRequest,
                    whoCanInviteRoom, showOnline, nextPinHash, createdAt, now,
                    country, city, gender, relationshipStatus, sexualOrientation,
                    avatarCrop, bgCrop, hideBackgroundPublic, socialLocked
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record FriendshipRecord(
            long id,
            String requesterId,
            String addresseeId,
            String status,
            String createdAt,
            String updatedAt
    ) {
        public FriendshipRecord {
            status = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "pending";
        }

        public FriendshipRecord withStatus(String nextStatus, String now) {
            return new FriendshipRecord(id, requesterId, addresseeId, nextStatus, createdAt, now);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record UserBlockRecord(
            String blockerId,
            String blockedId,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record DirectMessageRecord(
            long id,
            String senderId,
            String recipientId,
            String body,
            String readAt,
            String createdAt,
            Long replyToId,
            Map<String, List<String>> reactions,
            String editedAt,
            boolean deleted
    ) {
        public DirectMessageRecord {
            reactions = sanitizeReactions(reactions);
            editedAt = hasText(editedAt) ? editedAt.trim() : null;
            if (deleted) {
                body = "";
            }
        }

        public DirectMessageRecord(
                long id,
                String senderId,
                String recipientId,
                String body,
                String readAt,
                String createdAt
        ) {
            this(id, senderId, recipientId, body, readAt, createdAt, null, Map.of(), null, false);
        }

        @JsonCreator
        public static DirectMessageRecord fromJson(
                @JsonProperty("id") Long id,
                @JsonProperty("senderId") String senderId,
                @JsonProperty("recipientId") String recipientId,
                @JsonProperty("body") String body,
                @JsonProperty("readAt") String readAt,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("replyToId") Long replyToId,
                @JsonProperty("reactions") Map<String, List<String>> reactions,
                @JsonProperty("editedAt") String editedAt,
                @JsonProperty("deleted") Boolean deleted
        ) {
            return new DirectMessageRecord(
                    id != null ? id : 0L,
                    senderId,
                    recipientId,
                    body == null ? "" : body,
                    readAt,
                    createdAt,
                    replyToId,
                    reactions,
                    editedAt,
                    Boolean.TRUE.equals(deleted)
            );
        }

        public DirectMessageRecord withReadAt(String now) {
            return new DirectMessageRecord(id, senderId, recipientId, body, now, createdAt, replyToId, reactions, editedAt, deleted);
        }

        public DirectMessageRecord withBodyEdited(String nextBody, String now) {
            return new DirectMessageRecord(id, senderId, recipientId, nextBody, readAt, createdAt, replyToId, reactions, now, deleted);
        }

        public DirectMessageRecord withReactions(Map<String, List<String>> nextReactions) {
            return new DirectMessageRecord(id, senderId, recipientId, body, readAt, createdAt, replyToId, nextReactions, editedAt, deleted);
        }

        public DirectMessageRecord withDeleted(String now) {
            return new DirectMessageRecord(id, senderId, recipientId, "", readAt, createdAt, replyToId, Map.of(), now, true);
        }

        private static Map<String, List<String>> sanitizeReactions(Map<String, List<String>> raw) {
            if (raw == null || raw.isEmpty()) {
                return Map.of();
            }
            Map<String, List<String>> out = new LinkedHashMap<>();
            for (Map.Entry<String, List<String>> entry : raw.entrySet()) {
                String emoji = entry.getKey() == null ? "" : entry.getKey().trim();
                List<String> users = entry.getValue();
                if (emoji.isEmpty() || users == null || users.isEmpty()) {
                    continue;
                }
                List<String> cleanUsers = new ArrayList<>();
                for (String uid : users) {
                    if (hasText(uid) && !cleanUsers.contains(uid.trim())) {
                        cleanUsers.add(uid.trim());
                    }
                }
                if (!cleanUsers.isEmpty()) {
                    out.put(emoji, List.copyOf(cleanUsers));
                }
            }
            return out.isEmpty() ? Map.of() : Map.copyOf(out);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SocialNotificationRecord(
            long id,
            String userId,
            String kind,
            String title,
            String body,
            String linkUrl,
            String readAt,
            String createdAt
    ) {
        public SocialNotificationRecord withReadAt(String now) {
            return new SocialNotificationRecord(id, userId, kind, title, body, linkUrl, now, createdAt);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultRoomRecord(
            String roomCode,
            String hostUserId,
            long videoId,
            String videoSlug,
            String title,
            String privacy,
            int maxMembers,
            boolean videoAllowed,
            boolean playing,
            double positionSec,
            double playbackRate,
            List<String> memberUserIds,
            String status,
            String createdAt,
            String updatedAt
    ) {
        public AdultRoomRecord {
            privacy = normalizeChoice(privacy != null ? privacy.toUpperCase(Locale.ROOT) : null,
                    VALID_ROOM_PRIVACIES, "PUBLIC");
            maxMembers = Math.max(2, Math.min(10, maxMembers <= 0 ? 5 : maxMembers));
            videoAllowed = false;
            playbackRate = playbackRate <= 0.0 ? 1.0 : Math.max(0.5, Math.min(2.0, playbackRate));
            memberUserIds = memberUserIds == null ? List.of() : List.copyOf(memberUserIds);
            status = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "active";
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultRoomMessageRecord(
            long id,
            String roomCode,
            String userId,
            String displayName,
            String body,
            String createdAt,
            String expiresAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultVideoReactionRecord(
            long videoId,
            String userId,
            String reaction,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultFavoriteRecord(
            String userId,
            long videoId,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ChannelSubscriptionRecord(
            String subscriberUserId,
            String creatorUserId,
            String createdAt
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultDailyStatRecord(
            String statDate,
            long videoId,
            long views,
            long likes,
            long watchSeconds,
            long comments,
            long tokensEarned
    ) {
        public AdultDailyStatRecord(String statDate, long videoId, long views, long likes) {
            this(statDate, videoId, views, likes, 0L, 0L, 0L);
        }

        @JsonCreator
        public static AdultDailyStatRecord fromJson(
                @JsonProperty("statDate") String statDate,
                @JsonProperty("videoId") Long videoId,
                @JsonProperty("views") Long views,
                @JsonProperty("likes") Long likes,
                @JsonProperty("watchSeconds") Long watchSeconds,
                @JsonProperty("comments") Long comments,
                @JsonProperty("tokensEarned") Long tokensEarned
        ) {
            return new AdultDailyStatRecord(
                    statDate,
                    videoId != null ? videoId : 0L,
                    views != null ? Math.max(0L, views) : 0L,
                    likes != null ? Math.max(0L, likes) : 0L,
                    watchSeconds != null ? Math.max(0L, watchSeconds) : 0L,
                    comments != null ? Math.max(0L, comments) : 0L,
                    tokensEarned != null ? Math.max(0L, tokensEarned) : 0L
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultPayoutRequestRecord(
            long id,
            String userId,
            String period,
            long amountVnd,
            String walletProvider,
            String accountNumber,
            String accountHolder,
            String note,
            String status,
            String adminNote,
            String processedBy,
            String createdAt,
            String updatedAt,
            String payoutMethod,
            String network,
            String coinSymbol,
            String memoTag,
            double cryptoVndRate,
            double estimatedCrypto,
            String txHash
    ) {
        public AdultPayoutRequestRecord {
            status = hasText(status) ? status.trim().toUpperCase(Locale.ROOT) : "PENDING";
            walletProvider = cleanText(walletProvider, 64, "");
            accountNumber = cleanText(accountNumber, 140, "");
            accountHolder = cleanText(accountHolder, 100, "");
            note = cleanText(note, 500, "");
            adminNote = cleanText(adminNote, 500, "");
            processedBy = cleanText(processedBy, 80, "");
            payoutMethod = normalizePayoutMethod(payoutMethod);
            network = cleanText(network, 40, "");
            coinSymbol = cleanText(coinSymbol, 24, "");
            memoTag = cleanText(memoTag, 120, "");
            cryptoVndRate = Double.isFinite(cryptoVndRate) && cryptoVndRate > 0 ? cryptoVndRate : 0.0;
            estimatedCrypto = Double.isFinite(estimatedCrypto) && estimatedCrypto > 0 ? estimatedCrypto : 0.0;
            txHash = cleanText(txHash, 160, "");
        }

        public AdultPayoutRequestRecord(
                long id,
                String userId,
                String period,
                long amountVnd,
                String walletProvider,
                String accountNumber,
                String accountHolder,
                String note,
                String status,
                String adminNote,
                String processedBy,
                String createdAt,
                String updatedAt
        ) {
            this(id, userId, period, amountVnd, walletProvider, accountNumber, accountHolder,
                    note, status, adminNote, processedBy, createdAt, updatedAt,
                    "EWALLET", "", "", "", 0.0, 0.0, "");
        }

        @JsonCreator
        public static AdultPayoutRequestRecord fromJson(
                @JsonProperty("id") Long id,
                @JsonProperty("userId") String userId,
                @JsonProperty("period") String period,
                @JsonProperty("amountVnd") Long amountVnd,
                @JsonProperty("walletProvider") String walletProvider,
                @JsonProperty("accountNumber") String accountNumber,
                @JsonProperty("accountHolder") String accountHolder,
                @JsonProperty("note") String note,
                @JsonProperty("status") String status,
                @JsonProperty("adminNote") String adminNote,
                @JsonProperty("processedBy") String processedBy,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("payoutMethod") String payoutMethod,
                @JsonProperty("network") String network,
                @JsonProperty("coinSymbol") String coinSymbol,
                @JsonProperty("memoTag") String memoTag,
                @JsonProperty("cryptoVndRate") Double cryptoVndRate,
                @JsonProperty("estimatedCrypto") Double estimatedCrypto,
                @JsonProperty("txHash") String txHash
        ) {
            return new AdultPayoutRequestRecord(
                    id != null ? id : 0L,
                    userId,
                    period,
                    amountVnd != null ? amountVnd : 0L,
                    walletProvider,
                    accountNumber,
                    accountHolder,
                    note,
                    status,
                    adminNote,
                    processedBy,
                    createdAt,
                    updatedAt,
                    payoutMethod,
                    network,
                    coinSymbol,
                    memoTag,
                    cryptoVndRate != null ? cryptoVndRate : 0.0,
                    estimatedCrypto != null ? estimatedCrypto : 0.0,
                    txHash
            );
        }

        public AdultPayoutRequestRecord withStatus(
                String nextStatus, String nextAdminNote, String nextProcessedBy, String now) {
            return new AdultPayoutRequestRecord(
                    id, userId, period, amountVnd, walletProvider, accountNumber, accountHolder, note,
                    nextStatus, nextAdminNote, nextProcessedBy, createdAt, now,
                    payoutMethod, network, coinSymbol, memoTag, cryptoVndRate, estimatedCrypto, txHash);
        }

        public AdultPayoutRequestRecord withAdminEdit(
                long nextAmountVnd,
                String nextWalletProvider,
                String nextAccountNumber,
                String nextAccountHolder,
                String nextNetwork,
                String nextCoinSymbol,
                String nextMemoTag,
                double nextEstimatedCrypto,
                String nextTxHash,
                String nextStatus,
                String nextAdminNote,
                String nextProcessedBy,
                String now
        ) {
            return new AdultPayoutRequestRecord(
                    id, userId, period, nextAmountVnd, nextWalletProvider, nextAccountNumber, nextAccountHolder, note,
                    nextStatus, nextAdminNote, nextProcessedBy, createdAt, now,
                    payoutMethod, nextNetwork, nextCoinSymbol, nextMemoTag, cryptoVndRate, nextEstimatedCrypto, nextTxHash);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultCommunityPostRecord(
            long id,
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            String rankTier,
            String rankColor,
            String title,
            String content,
            String roomCode,
            long likeCount,
            List<String> likedByUserIds,
            String createdAt,
            List<String> images,
            int commentCount,
            String status,
            boolean vipActive,
            String communityRole
    ) {
        public AdultCommunityPostRecord {
            likedByUserIds = likedByUserIds == null ? List.of() : List.copyOf(likedByUserIds);
            images = images == null ? List.of() : List.copyOf(images);
            likeCount = Math.max(0L, likeCount);
            commentCount = Math.max(0, commentCount);
            status = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "visible";
            communityRole = hasText(communityRole) ? communityRole.trim().toLowerCase(Locale.ROOT) : "";
        }

        public AdultCommunityPostRecord(
                long id,
                String userId,
                String handle,
                String displayName,
                String avatarUrl,
                String rankTier,
                String rankColor,
                String title,
                String content,
                String roomCode,
                long likeCount,
                List<String> likedByUserIds,
                String createdAt
        ) {
            this(
                    id, userId, handle, displayName, avatarUrl, rankTier, rankColor,
                    title, content, roomCode, likeCount, likedByUserIds, createdAt,
                    List.of(), 0, "visible", false, ""
            );
        }

        @JsonCreator
        public static AdultCommunityPostRecord fromJson(
                @JsonProperty("id") Long id,
                @JsonProperty("userId") String userId,
                @JsonProperty("handle") String handle,
                @JsonProperty("displayName") String displayName,
                @JsonProperty("avatarUrl") String avatarUrl,
                @JsonProperty("rankTier") String rankTier,
                @JsonProperty("rankColor") String rankColor,
                @JsonProperty("title") String title,
                @JsonProperty("content") String content,
                @JsonProperty("roomCode") String roomCode,
                @JsonProperty("likeCount") Long likeCount,
                @JsonProperty("likedByUserIds") List<String> likedByUserIds,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("images") List<String> images,
                @JsonProperty("commentCount") Integer commentCount,
                @JsonProperty("status") String status,
                @JsonProperty("vipActive") Boolean vipActive,
                @JsonProperty("communityRole") String communityRole
        ) {
            return new AdultCommunityPostRecord(
                    id != null ? id : 0L,
                    userId,
                    handle,
                    displayName,
                    avatarUrl,
                    rankTier,
                    rankColor,
                    title,
                    content,
                    roomCode,
                    likeCount != null ? likeCount : 0L,
                    likedByUserIds,
                    createdAt,
                    images,
                    commentCount != null ? commentCount : 0,
                    status,
                    Boolean.TRUE.equals(vipActive),
                    communityRole
            );
        }

        public AdultCommunityPostRecord withStatus(String nextStatus) {
            return new AdultCommunityPostRecord(
                    id, userId, handle, displayName, avatarUrl, rankTier, rankColor,
                    title, content, roomCode, likeCount, likedByUserIds, createdAt,
                    images, commentCount, nextStatus, vipActive, communityRole
            );
        }

        public AdultCommunityPostRecord withCommentCount(int nextCommentCount) {
            return new AdultCommunityPostRecord(
                    id, userId, handle, displayName, avatarUrl, rankTier, rankColor,
                    title, content, roomCode, likeCount, likedByUserIds, createdAt,
                    images, Math.max(0, nextCommentCount), status, vipActive, communityRole
            );
        }

        public AdultCommunityPostRecord withLikes(long nextLikeCount, List<String> nextLikedByUserIds) {
            return new AdultCommunityPostRecord(
                    id, userId, handle, displayName, avatarUrl, rankTier, rankColor,
                    title, content, roomCode, Math.max(0L, nextLikeCount), nextLikedByUserIds, createdAt,
                    images, commentCount, status, vipActive, communityRole
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultCommunityCommentRecord(
            long id,
            long postId,
            Long parentId,
            String userId,
            String handle,
            String displayName,
            String avatarUrl,
            boolean vipActive,
            String communityRole,
            String body,
            String createdAt,
            String status
    ) {
        public AdultCommunityCommentRecord {
            handle = handle == null ? "" : handle.trim();
            displayName = hasText(displayName) ? displayName.trim() : "Thành viên";
            avatarUrl = avatarUrl == null ? "" : avatarUrl.trim();
            communityRole = hasText(communityRole) ? communityRole.trim().toLowerCase(Locale.ROOT) : "";
            body = body == null ? "" : body;
            status = hasText(status) ? status.trim().toLowerCase(Locale.ROOT) : "visible";
        }

        @JsonCreator
        public static AdultCommunityCommentRecord fromJson(
                @JsonProperty("id") Long id,
                @JsonProperty("postId") Long postId,
                @JsonProperty("parentId") Long parentId,
                @JsonProperty("userId") String userId,
                @JsonProperty("handle") String handle,
                @JsonProperty("displayName") String displayName,
                @JsonProperty("avatarUrl") String avatarUrl,
                @JsonProperty("vipActive") Boolean vipActive,
                @JsonProperty("communityRole") String communityRole,
                @JsonProperty("body") String body,
                @JsonProperty("createdAt") String createdAt,
                @JsonProperty("status") String status
        ) {
            return new AdultCommunityCommentRecord(
                    id != null ? id : 0L,
                    postId != null ? postId : 0L,
                    parentId,
                    userId,
                    handle,
                    displayName,
                    avatarUrl,
                    Boolean.TRUE.equals(vipActive),
                    communityRole,
                    body,
                    createdAt,
                    status
            );
        }

        public AdultCommunityCommentRecord withStatus(String nextStatus) {
            return new AdultCommunityCommentRecord(
                    id, postId, parentId, userId, handle, displayName, avatarUrl,
                    vipActive, communityRole, body, createdAt, nextStatus
            );
        }
    }

    // ------------------------------------------------------------------ Helpers

    public static String nowIso() {
        return Instant.now().toString();
    }

    public static boolean hasText(String s) {
        return s != null && !s.isBlank();
    }

    public static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    public static String normalizeVideoType(String raw) {
        if (!hasText(raw)) return "";
        String upper = raw.trim().toUpperCase(Locale.ROOT).replace('-', '_');
        if ("PHIM18".equals(upper) || "PHIM_18".equals(upper) || "MOVIE18".equals(upper)) {
            return "MOVIE_18";
        }
        if ("REEL".equals(upper)) {
            return "REELS";
        }
        return VALID_VIDEO_TYPES.contains(upper) ? upper : "";
    }

    public static String categoryFolderForType(String type) {
        return switch (normalizeVideoType(type)) {
            case "REELS" -> "reels";
            case "HENTAI" -> "hentai";
            default -> "phim18";
        };
    }

    public static String computeOrientation(int width, int height) {
        if (width <= 0 || height <= 0) return "horizontal";
        if (height > width) return "vertical";
        if (width == height) return "square";
        return "horizontal";
    }

    public static String normalizeSha256(String raw) {
        if (!hasText(raw)) return null;
        String low = raw.trim().toLowerCase(Locale.ROOT);
        if (!SHA256_HEX.matcher(low).matches()) {
            throw new IllegalArgumentException("Mã SHA-256 phải gồm đúng 64 ký tự hex.");
        }
        return low;
    }

    public static String normalizeSha256OrEmpty(String raw) {
        if (!hasText(raw)) return "";
        String low = raw.trim().toLowerCase(Locale.ROOT);
        return SHA256_HEX.matcher(low).matches() ? low : "";
    }

    public static String slugify(String raw, String fallback) {
        if (!hasText(raw)) return fallback;
        String normalized = Normalizer.normalize(raw.trim(), Normalizer.Form.NFD)
                .replace('đ', 'd')
                .replace('Đ', 'D');
        String ascii = NON_ASCII_DIACRITICS.matcher(normalized).replaceAll("")
                .toLowerCase(Locale.ROOT);
        String slug = NON_SLUG_CHARS.matcher(ascii).replaceAll("-");
        while (slug.startsWith("-")) slug = slug.substring(1);
        while (slug.endsWith("-")) slug = slug.substring(0, slug.length() - 1);
        if (slug.length() > 110) slug = slug.substring(0, 110);
        return slug.isEmpty() ? fallback : slug;
    }

    public static String foldAsciiLower(String raw) {
        if (!hasText(raw)) return "";
        String normalized = Normalizer.normalize(raw.trim(), Normalizer.Form.NFD)
                .replace('đ', 'd')
                .replace('Đ', 'D');
        return NON_ASCII_DIACRITICS.matcher(normalized).replaceAll("").toLowerCase(Locale.ROOT);
    }

    public static List<String> sanitizeTags(List<String> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<String> out = new ArrayList<>();
        for (String t : raw) {
            String clean = cleanText(t, 48, "");
            if (!clean.isEmpty() && !out.contains(clean) && out.size() < 20) {
                out.add(clean);
            }
        }
        return List.copyOf(out);
    }

    /** Kiem tra magic bytes anh JPEG/PNG/WEBP, tra ve MIME type hoac null neu khong hop le. */
    public static String detectImageMime(byte[] bytes) {
        if (bytes == null || bytes.length < 12) {
            return null;
        }
        // JPEG: FF D8 FF
        if ((bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF) {
            return "image/jpeg";
        }
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if ((bytes[0] & 0xFF) == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47
                && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A) {
            return "image/png";
        }
        // WEBP: RIFF....WEBP
        if (bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P') {
            return "image/webp";
        }
        return null;
    }

    /** Kiem tra magic bytes clip xem truoc MP4/WebM, tra ve MIME type hoac null neu khong hop le. */
    public static String detectPreviewVideoMime(byte[] bytes) {
        if (bytes == null || bytes.length < 12) {
            return null;
        }
        // MP4 / ISO BMFF: ....ftyp
        if (bytes[4] == 'f' && bytes[5] == 't' && bytes[6] == 'y' && bytes[7] == 'p') {
            return "video/mp4";
        }
        // WebM / EBML: 1A 45 DF A3
        if ((bytes[0] & 0xFF) == 0x1A && bytes[1] == 0x45
                && (bytes[2] & 0xFF) == 0xDF && (bytes[3] & 0xFF) == 0xA3) {
            return "video/webm";
        }
        return null;
    }

    public static String normalizePreviewStatus(String raw, String previewUrl) {
        if (hasText(raw)) {
            String upper = raw.trim().toUpperCase(Locale.ROOT);
            if (VALID_PREVIEW_STATUSES.contains(upper)) {
                return upper;
            }
        }
        return hasText(previewUrl) ? "READY" : "NONE";
    }

    public static String normalizeJobKind(String raw) {
        if (hasText(raw)) {
            String upper = raw.trim().toUpperCase(Locale.ROOT);
            if (VALID_JOB_KINDS.contains(upper)) {
                return upper;
            }
        }
        return "FULL_UPLOAD";
    }

    /** Giai quyet duong dan cuc bo an toan trong thu muc du phong, chan path traversal. */
    public static java.nio.file.Path resolveSafeFallbackPath(java.nio.file.Path baseDir, String key) {
        if (!hasText(key)) {
            throw new IllegalArgumentException("Khóa đối tượng không được rỗng.");
        }
        java.nio.file.Path root = baseDir.toAbsolutePath().normalize();
        java.nio.file.Path resolved = root.resolve(key.trim()).normalize();
        if (!resolved.startsWith(root) || resolved.equals(root)) {
            throw new IllegalArgumentException("Đường dẫn tệp không hợp lệ.");
        }
        return resolved;
    }

    public static String normalizeChoice(String raw, Set<String> allowed, String fallback) {
        if (!hasText(raw)) return fallback;
        String trimmed = raw.trim();
        return allowed.contains(trimmed) ? trimmed : fallback;
    }

    public static String normalizeVideoVisibility(String raw) {
        if (!hasText(raw)) return "PUBLIC";
        String upper = raw.trim().toUpperCase(Locale.ROOT).replace('-', '_');
        if ("PRIVATE_AGE_18".equals(upper) || "PRIVATE".equals(upper) || "AGE_18".equals(upper) || "18+".equals(upper)) {
            return "PRIVATE_AGE_18";
        }
        return "PUBLIC";
    }

    public static String normalizePayoutMethod(String raw) {
        if (!hasText(raw)) return "EWALLET";
        String upper = raw.trim().toUpperCase(Locale.ROOT);
        return VALID_PAYOUT_METHODS.contains(upper) ? upper : "EWALLET";
    }

    public static String normalizeHandle(String raw) {
        if (!hasText(raw)) {
            throw new IllegalArgumentException("Handle không được để trống.");
        }
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        if (clean.startsWith("@")) {
            clean = clean.substring(1);
        }
        if (!HANDLE_PATTERN.matcher(clean).matches()) {
            throw new IllegalArgumentException("Handle chỉ gồm 3-32 ký tự chữ thường, số, '_', '.' hoặc '-'.");
        }
        if (Set.of("admin", "system", "me", "search", "root", "support", "mod").contains(clean)) {
            throw new IllegalArgumentException("Handle này đã được hệ thống đặt trước.");
        }
        return clean;
    }

    public static List<BannedTermRecord> matchBannedTerms(String text, List<BannedTermRecord> terms) {
        if (!hasText(text) || terms == null || terms.isEmpty()) {
            return List.of();
        }
        String folded = foldAsciiLower(text);
        List<BannedTermRecord> matched = new ArrayList<>();
        for (BannedTermRecord t : terms) {
            if (t == null || !hasText(t.term())) continue;
            String mode = hasText(t.matchMode()) ? t.matchMode().toLowerCase(Locale.ROOT) : "contains";
            boolean hit = switch (mode) {
                case "regex" -> {
                    try {
                        yield Pattern.compile(t.term(), Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE)
                                .matcher(text).find();
                    } catch (PatternSyntaxException ex) {
                        yield folded.contains(foldAsciiLower(t.term()));
                    }
                }
                case "exact" -> {
                    String needle = foldAsciiLower(t.term());
                    yield folded.equals(needle)
                            || Pattern.compile("\\b" + Pattern.quote(needle) + "\\b").matcher(folded).find();
                }
                default -> folded.contains(foldAsciiLower(t.term()));
            };
            if (hit) {
                matched.add(t);
            }
        }
        return List.copyOf(matched);
    }
}
