package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.adult.model.AdultDomainModels.CropBox;
import org.springframework.http.MediaType;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.JsonNode;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Mo hinh du lieu, hang so gioi han bo nho va ham chuan hoa cho cong dong:
 * binh luan, bo loc tu dong regex, bao cao loi, danh gia phim va khao sat (Poll).
 */
public final class CommunityModels {

    private CommunityModels() {}

    public static final int MAX_COMMENTS = 2000;
    public static final int MAX_REPORTS = 500;
    public static final int MAX_RATED_MOVIES = 1000;
    public static final int MAX_POLLS = 30;
    public static final int MAX_BLOCKED_KEYWORDS = 200;
    public static final int MAX_REGEX_PATTERNS = 50;
    public static final int MAX_VOTERS_PER_MOVIE = 5000;
    public static final int MAX_VOTERS_PER_POLL = 10_000;
    public static final int MAX_LIKES_PER_TOPIC = 10_000;
    public static final int MAX_TOPICS = 200;
    public static final int MAX_COMMUNITY_CHAT_MESSAGES = 2000;
    public static final int MAX_ANNOUNCEMENTS = 50;
    public static final int CHAT_RETENTION_DAYS = 7;
    public static final int MAX_TOPIC_TITLE_LEN = 140;
    public static final int MAX_TOPIC_CONTENT_LEN = 3000;
    public static final int MAX_COMMUNITY_CHAT_LEN = 1000;
    public static final int MAX_ANNOUNCEMENT_TITLE_LEN = 140;
    public static final int MAX_ANNOUNCEMENT_CONTENT_LEN = 1500;
    public static final long MAX_CHAT_GIF_BYTES = 5L * 1024 * 1024;
    public static final int MAX_DANMAKU_LEN = 140;
    public static final String DEFAULT_DANMAKU_COLOR = "#ffffff";
    public static final Pattern SAFE_GIF_FILE_NAME = Pattern.compile("^[a-zA-Z0-9_-]+\\.gif$");
    public static final Pattern SAFE_ROOM_MEDIA_FILE_NAME = Pattern.compile("^[a-zA-Z0-9_-]+\\.(?:gif|png|jpe?g|webp)$", Pattern.CASE_INSENSITIVE);
    public static final Pattern SAFE_STICKER_ID_PATTERN = Pattern.compile("^[a-z0-9_-]{2,48}$");
    public static final Pattern SAFE_HEX_COLOR_PATTERN = Pattern.compile("^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$");
    public static final Set<String> SAFE_DANMAKU_COLOR_PRESETS = Set.of(
            "white", "gold", "amber", "brand", "red", "blue", "green", "cyan", "purple", "pink", "slate"
    );
    public static final String COMMUNITY_MEDIA_URL_PREFIX = "/api/v1/community/media/";

    public static final Set<String> VALID_COMMENT_STATUSES = Set.of("approved", "pending", "hidden", "spam");
    public static final Set<String> VALID_REPORT_CATEGORIES = Set.of("audio", "subtitle", "video", "broken", "other");
    public static final Set<String> VALID_REPORT_STATUSES = Set.of("open", "investigating", "resolved", "rejected");
    public static final Set<String> VALID_POLL_PLACEMENTS = Set.of("home", "watch", "all");
    public static final Set<String> VALID_ANNOUNCEMENT_SEVERITIES = Set.of("info", "warning", "critical");
    public static final Set<String> VALID_COMMUNITY_BADGES = Set.of("mod", "vip");

    public static class AlreadyVotedException extends IllegalStateException {
        public AlreadyVotedException(String message) {
            super(message);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CommentItem(
            String id,
            String provider,
            String slug,
            String movieName,
            String authorUserId,
            String authorShortId,
            String authorName,
            String authorColor,
            String authorAvatarUrl,
            String authorBadge,
            String authorIp,
            String text,
            String gifUrl,
            String stickerId,
            String status,
            boolean pinned,
            boolean shadowbanned,
            String replyAdminText,
            String createdAt,
            String updatedAt,
            Set<String> likedVoterKeys
    ) {
        public CommentItem(
                String id, String provider, String slug, String movieName,
                String authorUserId, String authorShortId, String authorName, String authorColor,
                String authorIp, String text, String status, boolean pinned, boolean shadowbanned,
                String replyAdminText, String createdAt, String updatedAt
        ) {
            this(id, provider, slug, movieName, authorUserId, authorShortId, authorName, authorColor,
                    null, null, authorIp, text, null, null, status, pinned, shadowbanned, replyAdminText, createdAt, updatedAt, Set.of());
        }

        public CommentItem(
                String id, String provider, String slug, String movieName,
                String authorUserId, String authorShortId, String authorName, String authorColor,
                String authorAvatarUrl, String authorBadge, String authorIp, String text,
                String status, boolean pinned, boolean shadowbanned,
                String replyAdminText, String createdAt, String updatedAt
        ) {
            this(id, provider, slug, movieName, authorUserId, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, authorIp, text, null, null, status, pinned, shadowbanned,
                    replyAdminText, createdAt, updatedAt, Set.of());
        }

        public CommentItem(
                String id, String provider, String slug, String movieName,
                String authorUserId, String authorShortId, String authorName, String authorColor,
                String authorAvatarUrl, String authorBadge, String authorIp, String text,
                String gifUrl, String stickerId, String status, boolean pinned, boolean shadowbanned,
                String replyAdminText, String createdAt, String updatedAt
        ) {
            this(id, provider, slug, movieName, authorUserId, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, authorIp, text, gifUrl, stickerId, status, pinned, shadowbanned,
                    replyAdminText, createdAt, updatedAt, Set.of());
        }

        @JsonCreator
        public static CommentItem fromJson(
                @JsonProperty("id") String id, @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug, @JsonProperty("movieName") String movieName,
                @JsonProperty("authorUserId") String authorUserId, @JsonProperty("authorShortId") String authorShortId,
                @JsonProperty("authorName") String authorName, @JsonProperty("authorColor") String authorColor,
                @JsonProperty("authorAvatarUrl") String authorAvatarUrl, @JsonProperty("authorBadge") String authorBadge,
                @JsonProperty("authorIp") String authorIp, @JsonProperty("text") String text,
                @JsonProperty("gifUrl") String gifUrl, @JsonProperty("stickerId") String stickerId,
                @JsonProperty("status") String status, @JsonProperty("pinned") Boolean pinned,
                @JsonProperty("shadowbanned") Boolean shadowbanned, @JsonProperty("replyAdminText") String replyAdminText,
                @JsonProperty("createdAt") String createdAt, @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("likedVoterKeys") Set<String> likedVoterKeys
        ) {
            String safeStatus = (status != null && VALID_COMMENT_STATUSES.contains(status.trim().toLowerCase(Locale.ROOT)))
                    ? status.trim().toLowerCase(Locale.ROOT) : "approved";
            Set<String> cleanLikes = Set.of();
            if (likedVoterKeys != null && !likedVoterKeys.isEmpty()) {
                Set<String> buf = new LinkedHashSet<>();
                for (String key : likedVoterKeys) {
                    if (key == null || key.isBlank()) continue;
                    buf.add(key.trim());
                    if (buf.size() >= MAX_VOTERS_PER_MOVIE) break;
                }
                cleanLikes = Collections.unmodifiableSet(buf);
            }
            return new CommentItem(
                    id, cleanProvider(provider), cleanSlug(slug), cleanText(movieName, 200, ""),
                    authorUserId, authorShortId, cleanText(authorName, 40, "Khách"),
                    cleanText(authorColor, 24, "#c9a45c"),
                    cleanAvatarUrlOrNull(authorAvatarUrl), cleanBadgeOrNull(authorBadge),
                    cleanText(authorIp, 64, "local"),
                    cleanText(text, 1000, ""),
                    cleanCommunityGifUrlOrNull(gifUrl),
                    cleanStickerIdOrNull(stickerId),
                    safeStatus,
                    Boolean.TRUE.equals(pinned), Boolean.TRUE.equals(shadowbanned),
                    replyAdminText == null ? null : cleanText(replyAdminText, 600, null),
                    createdAt, updatedAt, cleanLikes
            );
        }
    }

    public record PublicCommentView(
            String id,
            String provider,
            String slug,
            String movieName,
            String authorShortId,
            String authorName,
            String authorColor,
            String authorAvatarUrl,
            String authorBadge,
            String text,
            String gifUrl,
            String stickerId,
            String status,
            boolean pinned,
            String replyAdminText,
            String createdAt,
            String updatedAt,
            boolean mine,
            String notice,
            int likeCount,
            boolean likedByMe,
            String authorUserId,
            String authorHandle,
            CropBox avatarCrop
    ) {
        public PublicCommentView(
                String id, String provider, String slug, String movieName,
                String authorShortId, String authorName, String authorColor,
                String text, String status, boolean pinned, String replyAdminText,
                String createdAt, String updatedAt, boolean mine, String notice
        ) {
            this(id, provider, slug, movieName, authorShortId, authorName, authorColor,
                    null, null, text, null, null, status, pinned, replyAdminText, createdAt, updatedAt,
                    mine, notice, 0, false, null, null, null);
        }

        public PublicCommentView(
                String id, String provider, String slug, String movieName,
                String authorShortId, String authorName, String authorColor,
                String authorAvatarUrl, String authorBadge, String text,
                String status, boolean pinned, String replyAdminText,
                String createdAt, String updatedAt, boolean mine, String notice
        ) {
            this(id, provider, slug, movieName, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, text, null, null, status, pinned, replyAdminText,
                    createdAt, updatedAt, mine, notice, 0, false, null, null, null);
        }

        public PublicCommentView(
                String id, String provider, String slug, String movieName,
                String authorShortId, String authorName, String authorColor,
                String authorAvatarUrl, String authorBadge, String text,
                String gifUrl, String stickerId, String status, boolean pinned, String replyAdminText,
                String createdAt, String updatedAt, boolean mine, String notice
        ) {
            this(id, provider, slug, movieName, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, text, gifUrl, stickerId, status, pinned, replyAdminText,
                    createdAt, updatedAt, mine, notice, 0, false, null, null, null);
        }

        public PublicCommentView(
                String id, String provider, String slug, String movieName,
                String authorShortId, String authorName, String authorColor,
                String authorAvatarUrl, String authorBadge, String text,
                String gifUrl, String stickerId, String status, boolean pinned, String replyAdminText,
                String createdAt, String updatedAt, boolean mine, String notice,
                int likeCount, boolean likedByMe
        ) {
            this(id, provider, slug, movieName, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, text, gifUrl, stickerId, status, pinned, replyAdminText,
                    createdAt, updatedAt, mine, notice, likeCount, likedByMe, null, null, null);
        }
    }

    public record HighlightCommentItem(
            String id,
            String provider,
            String slug,
            String movieName,
            String authorName,
            String authorColor,
            String authorAvatarUrl,
            String authorBadge,
            String text,
            int likeCount,
            String createdAt,
            String posterUrl,
            String authorUserId,
            String authorHandle,
            CropBox avatarCrop
    ) {
        public HighlightCommentItem(
                String id, String provider, String slug, String movieName,
                String authorName, String authorColor, String authorAvatarUrl, String authorBadge,
                String text, int likeCount, String createdAt, String posterUrl
        ) {
            this(id, provider, slug, movieName, authorName, authorColor, authorAvatarUrl, authorBadge,
                    text, likeCount, createdAt, posterUrl, null, null, null);
        }
    }

    public record HighlightMovieItem(
            String provider,
            String slug,
            String name,
            String posterUrl,
            long commentCount,
            long likeCount,
            double avgRating,
            long totalViews
    ) {}

    public record HighlightGenreItem(
            String slug,
            String name,
            long count
    ) {}

    public record CommunityHighlightsView(
            List<HighlightCommentItem> topComments,
            List<HighlightCommentItem> latestComments,
            List<HighlightMovieItem> mostDiscussed,
            List<HighlightMovieItem> mostLiked,
            List<HighlightGenreItem> hotGenres
    ) {}

    public record CommentInput(
            String provider,
            String slug,
            String movieName,
            String text,
            String authorName,
            String authorColor,
            String gifUrl,
            String stickerId
    ) {
        public CommentInput(
                String provider, String slug, String movieName,
                String text, String authorName, String authorColor
        ) {
            this(provider, slug, movieName, text, authorName, authorColor, null, null);
        }
    }

    public record CommentPatchInput(
            String status,
            Boolean pinned,
            String replyAdminText
    ) {}

    public record FilterConfig(
            boolean autoModeration,
            boolean requireApproval,
            boolean blockLinks,
            List<String> blockedKeywords,
            List<String> regexPatterns
    ) {
        @JsonCreator
        public static FilterConfig fromJson(
                @JsonProperty("autoModeration") Boolean autoModeration,
                @JsonProperty("requireApproval") Boolean requireApproval,
                @JsonProperty("blockLinks") Boolean blockLinks,
                @JsonProperty("blockedKeywords") List<String> blockedKeywords,
                @JsonProperty("regexPatterns") List<String> regexPatterns
        ) {
            return new FilterConfig(
                    autoModeration == null || autoModeration,
                    Boolean.TRUE.equals(requireApproval),
                    blockLinks == null || blockLinks,
                    cleanStringList(blockedKeywords, MAX_BLOCKED_KEYWORDS, 100, true),
                    cleanStringList(regexPatterns, MAX_REGEX_PATTERNS, 200, false)
            );
        }

        public static FilterConfig defaults() {
            return new FilterConfig(true, false, true, List.of(), List.of());
        }
    }

    public record ErrorReportItem(
            String id,
            String provider,
            String slug,
            String movieName,
            String episodeName,
            int serverIndex,
            String category,
            String description,
            String reporterShortId,
            String reporterName,
            String reporterIp,
            String status,
            String adminNote,
            String createdAt,
            String updatedAt
    ) {
        @JsonCreator
        public static ErrorReportItem fromJson(
                @JsonProperty("id") String id, @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug, @JsonProperty("movieName") String movieName,
                @JsonProperty("episodeName") String episodeName, @JsonProperty("serverIndex") Integer serverIndex,
                @JsonProperty("category") String category, @JsonProperty("description") String description,
                @JsonProperty("reporterShortId") String reporterShortId, @JsonProperty("reporterName") String reporterName,
                @JsonProperty("reporterIp") String reporterIp, @JsonProperty("status") String status,
                @JsonProperty("adminNote") String adminNote, @JsonProperty("createdAt") String createdAt,
                @JsonProperty("updatedAt") String updatedAt
        ) {
            return new ErrorReportItem(
                    id, cleanProvider(provider), cleanSlug(slug), cleanText(movieName, 200, ""),
                    cleanText(episodeName, 120, ""), serverIndex == null ? 0 : Math.max(0, serverIndex),
                    normalizeChoice(category, VALID_REPORT_CATEGORIES, "other"),
                    cleanText(description, 1000, ""),
                    reporterShortId, cleanText(reporterName, 40, "Khách"),
                    cleanText(reporterIp, 64, "local"),
                    normalizeChoice(status, VALID_REPORT_STATUSES, "open"),
                    adminNote == null ? null : cleanText(adminNote, 600, null),
                    createdAt, updatedAt
            );
        }
    }

    public record ErrorReportInput(
            String provider,
            String slug,
            String movieName,
            String episodeName,
            Integer serverIndex,
            String category,
            String description,
            String reporterName
    ) {}

    public record ReportPatchInput(String status, String adminNote) {}

    public record MovieRatingAggregate(
            String key,
            String provider,
            String slug,
            String movieName,
            long totalVotes,
            long sumScores,
            double avgRating,
            Map<String, Integer> voterScores
    ) {
        @JsonCreator
        public static MovieRatingAggregate fromJson(
                @JsonProperty("key") String key, @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug, @JsonProperty("movieName") String movieName,
                @JsonProperty("totalVotes") Long totalVotes, @JsonProperty("sumScores") Long sumScores,
                @JsonProperty("avgRating") Double avgRating, @JsonProperty("voterScores") Map<String, Integer> voterScores
        ) {
            String p = cleanProvider(provider);
            String s = cleanSlug(slug);
            String resolvedKey = (key != null && !key.isBlank()) ? key.trim().toLowerCase(Locale.ROOT) : movieKey(p, s);
            long votes = totalVotes == null ? 0L : Math.max(0L, totalVotes);
            long sum = sumScores == null ? 0L : Math.max(0L, sumScores);
            double avg = avgRating == null ? computeAvg(sum, votes) : avgRating;
            Map<String, Integer> safeVoters = sanitizeVoterScores(voterScores);
            return new MovieRatingAggregate(resolvedKey, p, s, cleanText(movieName, 200, s),
                    votes, sum, avg, safeVoters);
        }
    }

    public record RatingInput(String provider, String slug, String movieName, Integer score) {}

    public record PublicRatingView(
            String key,
            String provider,
            String slug,
            String movieName,
            double avgRating,
            long totalVotes,
            Integer myScore
    ) {}

    public record PollOption(String id, String label, long votes) {
        @JsonCreator
        public static PollOption fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("label") String label,
                @JsonProperty("votes") Long votes
        ) {
            return new PollOption(
                    (id != null && !id.isBlank()) ? id.trim() : UUID.randomUUID().toString(),
                    cleanText(label, 140, "Lựa chọn"),
                    votes == null ? 0L : Math.max(0L, votes)
            );
        }
    }

    public record PollItem(
            String id,
            String question,
            String placement,
            boolean active,
            List<PollOption> options,
            long totalVotes,
            List<String> voterKeys,
            String createdAt
    ) {
        @JsonCreator
        public static PollItem fromJson(
                @JsonProperty("id") String id, @JsonProperty("question") String question,
                @JsonProperty("placement") String placement, @JsonProperty("active") Boolean active,
                @JsonProperty("options") List<PollOption> options, @JsonProperty("totalVotes") Long totalVotes,
                @JsonProperty("voterKeys") List<String> voterKeys, @JsonProperty("createdAt") String createdAt
        ) {
            List<PollOption> safeOpts = options == null ? List.of()
                    : options.stream().filter(o -> o != null).limit(10).toList();
            long calcVotes = safeOpts.stream().mapToLong(PollOption::votes).sum();
            long votes = totalVotes == null ? calcVotes : Math.max(totalVotes, calcVotes);
            List<String> safeVoters = voterKeys == null ? List.of()
                    : voterKeys.stream().filter(v -> v != null && !v.isBlank()).limit(MAX_VOTERS_PER_POLL).toList();
            return new PollItem(
                    id, cleanText(question, 240, "Bình chọn"),
                    normalizeChoice(placement, VALID_POLL_PLACEMENTS, "all"),
                    active == null || active, List.copyOf(safeOpts), votes, List.copyOf(safeVoters), createdAt
            );
        }
    }

    public record PublicPollView(
            String id,
            String question,
            String placement,
            boolean active,
            List<PollOption> options,
            long totalVotes,
            boolean voted,
            String createdAt
    ) {}

    public record CreatePollInput(String question, String placement, Boolean active, List<JsonNode> options) {}

    public record PollVoteInput(String optionId) {}

    public record PollToggleInput(Boolean active) {}

    // ------------------------------------------------------------------ Dien dan, Chat cong dong & Thong bao tong

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ForumTopic(
            String id,
            String title,
            String content,
            String authorUserId,
            String authorShortId,
            String authorName,
            String authorColor,
            String authorAvatarUrl,
            String authorBadge,
            boolean pinned,
            boolean locked,
            int replyCount,
            String createdAt,
            String updatedAt,
            List<String> likedByUserIds
    ) {
        public ForumTopic {
            likedByUserIds = cleanStringList(likedByUserIds, MAX_LIKES_PER_TOPIC, 128, false);
        }

        public ForumTopic(
                String id, String title, String content, String authorUserId, String authorShortId,
                String authorName, String authorColor, String authorAvatarUrl, String authorBadge,
                boolean pinned, boolean locked, int replyCount, String createdAt, String updatedAt
        ) {
            this(id, title, content, authorUserId, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, pinned, locked, replyCount, createdAt, updatedAt, List.of());
        }

        @JsonCreator
        public static ForumTopic fromJson(
                @JsonProperty("id") String id, @JsonProperty("title") String title,
                @JsonProperty("content") String content, @JsonProperty("authorUserId") String authorUserId,
                @JsonProperty("authorShortId") String authorShortId, @JsonProperty("authorName") String authorName,
                @JsonProperty("authorColor") String authorColor, @JsonProperty("authorAvatarUrl") String authorAvatarUrl,
                @JsonProperty("authorBadge") String authorBadge, @JsonProperty("pinned") Boolean pinned,
                @JsonProperty("locked") Boolean locked, @JsonProperty("replyCount") Integer replyCount,
                @JsonProperty("createdAt") String createdAt, @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("likedByUserIds") List<String> likedByUserIds
        ) {
            return new ForumTopic(
                    (id != null && !id.isBlank()) ? id.trim() : UUID.randomUUID().toString(),
                    cleanText(title, MAX_TOPIC_TITLE_LEN, "Chủ đề"),
                    cleanText(content, MAX_TOPIC_CONTENT_LEN, ""),
                    authorUserId, authorShortId,
                    cleanText(authorName, 40, "Thành viên"),
                    cleanText(authorColor, 24, "#c9a45c"),
                    cleanAvatarUrlOrNull(authorAvatarUrl),
                    cleanBadgeOrNull(authorBadge),
                    Boolean.TRUE.equals(pinned),
                    Boolean.TRUE.equals(locked),
                    replyCount == null ? 0 : Math.max(0, replyCount),
                    createdAt,
                    updatedAt != null ? updatedAt : createdAt,
                    likedByUserIds
            );
        }

        public int likesCount() {
            return likedByUserIds.size();
        }

        public boolean isLikedBy(String userId) {
            return userId != null && !userId.isBlank() && likedByUserIds.contains(userId.trim());
        }

        public ForumTopic withLikes(List<String> nextLikes) {
            return new ForumTopic(
                    id, title, content, authorUserId, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, pinned, locked, replyCount, createdAt, updatedAt, nextLikes
            );
        }
    }

    public record ForumTopicView(
            String id,
            String title,
            String content,
            String authorUserId,
            String authorShortId,
            String authorName,
            String authorColor,
            String authorAvatarUrl,
            String authorBadge,
            boolean pinned,
            boolean locked,
            int replyCount,
            int likesCount,
            boolean viewerHasLiked,
            String createdAt,
            String updatedAt
    ) {}

    public record ForumTopicCreateInput(String title, String content) {}

    public record ForumTopicPatchInput(String title, String content, Boolean pinned, Boolean locked) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CommunityChatMessage(
            String id,
            String topicId,
            String authorUserId,
            String authorShortId,
            String authorName,
            String authorColor,
            String authorAvatarUrl,
            String authorBadge,
            String text,
            String gifUrl,
            String stickerId,
            boolean edited,
            boolean shadowbanned,
            String createdAt,
            String updatedAt
    ) {
        public CommunityChatMessage(
                String id, String topicId, String authorUserId, String authorShortId,
                String authorName, String authorColor, String authorAvatarUrl, String authorBadge,
                String text, boolean edited, boolean shadowbanned, String createdAt, String updatedAt
        ) {
            this(id, topicId, authorUserId, authorShortId, authorName, authorColor,
                    authorAvatarUrl, authorBadge, text, null, null, edited, shadowbanned, createdAt, updatedAt);
        }

        @JsonCreator
        public static CommunityChatMessage fromJson(
                @JsonProperty("id") String id, @JsonProperty("topicId") String topicId,
                @JsonProperty("authorUserId") String authorUserId, @JsonProperty("authorShortId") String authorShortId,
                @JsonProperty("authorName") String authorName, @JsonProperty("authorColor") String authorColor,
                @JsonProperty("authorAvatarUrl") String authorAvatarUrl, @JsonProperty("authorBadge") String authorBadge,
                @JsonProperty("text") String text, @JsonProperty("gifUrl") String gifUrl,
                @JsonProperty("stickerId") String stickerId, @JsonProperty("edited") Boolean edited,
                @JsonProperty("shadowbanned") Boolean shadowbanned,
                @JsonProperty("createdAt") String createdAt, @JsonProperty("updatedAt") String updatedAt
        ) {
            String cleanTopic = (topicId != null && !topicId.isBlank()) ? topicId.trim() : null;
            return new CommunityChatMessage(
                    (id != null && !id.isBlank()) ? id.trim() : UUID.randomUUID().toString(),
                    cleanTopic, authorUserId, authorShortId,
                    cleanText(authorName, 40, "Thành viên"),
                    cleanText(authorColor, 24, "#c9a45c"),
                    cleanAvatarUrlOrNull(authorAvatarUrl),
                    cleanBadgeOrNull(authorBadge),
                    cleanText(text, MAX_COMMUNITY_CHAT_LEN, ""),
                    cleanCommunityGifUrlOrNull(gifUrl),
                    cleanStickerIdOrNull(stickerId),
                    Boolean.TRUE.equals(edited),
                    Boolean.TRUE.equals(shadowbanned),
                    createdAt,
                    updatedAt != null ? updatedAt : createdAt
            );
        }
    }

    public record CommunityChatInput(String topicId, String text, String gifUrl, String stickerId) {
        public CommunityChatInput(String topicId, String text) {
            this(topicId, text, null, null);
        }
    }

    public record CommunityChatPatchInput(String text) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record GlobalAnnouncement(
            String id,
            String title,
            String content,
            String severity,
            String authorUserId,
            String authorShortId,
            String authorName,
            String authorAvatarUrl,
            String authorBadge,
            boolean pinned,
            String createdAt,
            String updatedAt
    ) {
        @JsonCreator
        public static GlobalAnnouncement fromJson(
                @JsonProperty("id") String id, @JsonProperty("title") String title,
                @JsonProperty("content") String content, @JsonProperty("severity") String severity,
                @JsonProperty("authorUserId") String authorUserId, @JsonProperty("authorShortId") String authorShortId,
                @JsonProperty("authorName") String authorName, @JsonProperty("authorAvatarUrl") String authorAvatarUrl,
                @JsonProperty("authorBadge") String authorBadge, @JsonProperty("pinned") Boolean pinned,
                @JsonProperty("createdAt") String createdAt, @JsonProperty("updatedAt") String updatedAt
        ) {
            return new GlobalAnnouncement(
                    (id != null && !id.isBlank()) ? id.trim() : UUID.randomUUID().toString(),
                    cleanText(title, MAX_ANNOUNCEMENT_TITLE_LEN, "Thông báo chung"),
                    cleanText(content, MAX_ANNOUNCEMENT_CONTENT_LEN, ""),
                    normalizeChoice(severity, VALID_ANNOUNCEMENT_SEVERITIES, "info"),
                    authorUserId, authorShortId,
                    cleanText(authorName, 40, "Điều phối viên"),
                    cleanAvatarUrlOrNull(authorAvatarUrl),
                    "mod",
                    pinned == null || pinned,
                    createdAt,
                    updatedAt != null ? updatedAt : createdAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AnnouncementCreateInput(String title, String content, String message, String severity, Boolean pinned) {
        public AnnouncementCreateInput(String title, String content, String severity, Boolean pinned) {
            this(title, content, null, severity, pinned);
        }
    }

    public record ForumOverview(
            List<GlobalAnnouncement> announcements,
            List<ForumTopicView> topics,
            List<CommunityChatMessage> lobbyMessages,
            int retentionDays,
            boolean danmakuEnabled
    ) {
        public ForumOverview(
                List<GlobalAnnouncement> announcements,
                List<ForumTopicView> topics,
                List<CommunityChatMessage> lobbyMessages,
                int retentionDays
        ) {
            this(announcements, topics, lobbyMessages, retentionDays, true);
        }
    }

    public record CommunityConfig(boolean danmakuEnabled) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CommunityConfigInput(Boolean danmakuEnabled) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record DanmakuInput(String provider, String slug, String scope, String text, String color) {
        public DanmakuInput(String text, String color) {
            this(null, null, null, text, color);
        }
    }

    public record DanmakuEvent(
            String id,
            String scope,
            String roomId,
            String provider,
            String slug,
            String text,
            String color,
            String senderName,
            String senderBadge,
            long createdAtMs
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedCommunityState(
            FilterConfig filterConfig,
            List<CommentItem> comments,
            List<ErrorReportItem> reports,
            Map<String, MovieRatingAggregate> ratings,
            List<PollItem> polls,
            List<ForumTopic> topics,
            List<CommunityChatMessage> chatMessages,
            List<GlobalAnnouncement> announcements,
            boolean danmakuEnabled
    ) {
        public PersistedCommunityState(
                FilterConfig filterConfig,
                List<CommentItem> comments,
                List<ErrorReportItem> reports,
                Map<String, MovieRatingAggregate> ratings,
                List<PollItem> polls
        ) {
            this(filterConfig, comments, reports, ratings, polls, List.of(), List.of(), List.of(), true);
        }

        public PersistedCommunityState(
                FilterConfig filterConfig,
                List<CommentItem> comments,
                List<ErrorReportItem> reports,
                Map<String, MovieRatingAggregate> ratings,
                List<PollItem> polls,
                List<ForumTopic> topics,
                List<CommunityChatMessage> chatMessages,
                List<GlobalAnnouncement> announcements
        ) {
            this(filterConfig, comments, reports, ratings, polls, topics, chatMessages, announcements, true);
        }

        @JsonCreator
        public static PersistedCommunityState fromJson(
                @JsonProperty("filterConfig") FilterConfig filterConfig,
                @JsonProperty("comments") List<CommentItem> comments,
                @JsonProperty("reports") List<ErrorReportItem> reports,
                @JsonProperty("ratings") Map<String, MovieRatingAggregate> ratings,
                @JsonProperty("polls") List<PollItem> polls,
                @JsonProperty("topics") List<ForumTopic> topics,
                @JsonProperty("chatMessages") List<CommunityChatMessage> chatMessages,
                @JsonProperty("announcements") List<GlobalAnnouncement> announcements,
                @JsonProperty("danmakuEnabled") Boolean danmakuEnabled
        ) {
            return new PersistedCommunityState(
                    filterConfig, comments, reports, ratings, polls,
                    topics, chatMessages, announcements, danmakuEnabled == null || danmakuEnabled
            );
        }

        public static PersistedCommunityState defaults() {
            return new PersistedCommunityState(
                    FilterConfig.defaults(), List.of(), List.of(), Map.of(), List.of(),
                    List.of(), List.of(), List.of(), true
            );
        }

        public PersistedCommunityState normalized() {
            FilterConfig safeFilter = filterConfig == null ? FilterConfig.defaults() : filterConfig;
            List<CommentItem> safeComments = trimComments(comments);
            List<ErrorReportItem> safeReports = trimReports(reports);
            Map<String, MovieRatingAggregate> safeRatings = trimRatings(ratings);
            List<PollItem> safePolls = trimPolls(polls);
            List<ForumTopic> safeTopics = trimTopics(topics);
            List<CommunityChatMessage> safeChat = pruneAndTrimChatMessages(chatMessages, chatCutoffInstant());
            List<GlobalAnnouncement> safeAnnouncements = trimAnnouncements(announcements);
            return new PersistedCommunityState(
                    safeFilter, safeComments, safeReports, safeRatings, safePolls,
                    safeTopics, safeChat, safeAnnouncements, danmakuEnabled
            );
        }

        public PersistedCommunityState withFilterConfig(FilterConfig next) {
            return new PersistedCommunityState(next, comments, reports, ratings, polls, topics, chatMessages, announcements, danmakuEnabled);
        }

        public PersistedCommunityState withComments(List<CommentItem> next) {
            return new PersistedCommunityState(filterConfig, next, reports, ratings, polls, topics, chatMessages, announcements, danmakuEnabled);
        }

        public PersistedCommunityState withReports(List<ErrorReportItem> next) {
            return new PersistedCommunityState(filterConfig, comments, next, ratings, polls, topics, chatMessages, announcements, danmakuEnabled);
        }

        public PersistedCommunityState withRatings(Map<String, MovieRatingAggregate> next) {
            return new PersistedCommunityState(filterConfig, comments, reports, next, polls, topics, chatMessages, announcements, danmakuEnabled);
        }

        public PersistedCommunityState withPolls(List<PollItem> next) {
            return new PersistedCommunityState(filterConfig, comments, reports, ratings, next, topics, chatMessages, announcements, danmakuEnabled);
        }

        public PersistedCommunityState withTopics(List<ForumTopic> next) {
            return new PersistedCommunityState(filterConfig, comments, reports, ratings, polls, next, chatMessages, announcements, danmakuEnabled);
        }

        public PersistedCommunityState withChatMessages(List<CommunityChatMessage> next) {
            return new PersistedCommunityState(filterConfig, comments, reports, ratings, polls, topics, next, announcements, danmakuEnabled);
        }

        public PersistedCommunityState withAnnouncements(List<GlobalAnnouncement> next) {
            return new PersistedCommunityState(filterConfig, comments, reports, ratings, polls, topics, chatMessages, next, danmakuEnabled);
        }

        public PersistedCommunityState withDanmakuEnabled(boolean next) {
            return new PersistedCommunityState(filterConfig, comments, reports, ratings, polls, topics, chatMessages, announcements, next);
        }
    }

    // ------------------------------------------------------------------ tien ich chuan hoa & cat gioi han

    public static List<CommentItem> trimComments(List<CommentItem> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<CommentItem> list = new ArrayList<>(raw.stream().filter(c -> c != null).toList());
        while (list.size() > MAX_COMMENTS) {
            int dropIdx = -1;
            for (int i = list.size() - 1; i >= 0; i--) {
                if (!list.get(i).pinned()) {
                    dropIdx = i;
                    break;
                }
            }
            list.remove(dropIdx >= 0 ? dropIdx : list.size() - 1);
        }
        return List.copyOf(list);
    }

    public static List<ErrorReportItem> trimReports(List<ErrorReportItem> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<ErrorReportItem> list = new ArrayList<>(raw.stream().filter(r -> r != null).toList());
        while (list.size() > MAX_REPORTS) {
            int dropIdx = -1;
            for (int i = list.size() - 1; i >= 0; i--) {
                String st = list.get(i).status();
                if ("resolved".equals(st) || "rejected".equals(st)) {
                    dropIdx = i;
                    break;
                }
            }
            list.remove(dropIdx >= 0 ? dropIdx : list.size() - 1);
        }
        return List.copyOf(list);
    }

    public static Map<String, MovieRatingAggregate> trimRatings(Map<String, MovieRatingAggregate> raw) {
        if (raw == null || raw.isEmpty()) return Map.of();
        Map<String, MovieRatingAggregate> clean = new LinkedHashMap<>();
        for (Map.Entry<String, MovieRatingAggregate> e : raw.entrySet()) {
            if (e.getKey() == null || e.getValue() == null) continue;
            clean.put(e.getKey().trim().toLowerCase(Locale.ROOT), e.getValue());
            if (clean.size() >= MAX_RATED_MOVIES) break;
        }
        return Collections.unmodifiableMap(clean);
    }

    public static List<PollItem> trimPolls(List<PollItem> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<PollItem> list = new ArrayList<>(raw.stream().filter(p -> p != null).toList());
        while (list.size() > MAX_POLLS) {
            int dropIdx = -1;
            for (int i = list.size() - 1; i >= 0; i--) {
                if (!list.get(i).active()) {
                    dropIdx = i;
                    break;
                }
            }
            list.remove(dropIdx >= 0 ? dropIdx : list.size() - 1);
        }
        return List.copyOf(list);
    }

    static Map<String, Integer> sanitizeVoterScores(Map<String, Integer> raw) {
        if (raw == null || raw.isEmpty()) return Map.of();
        Map<String, Integer> clean = new LinkedHashMap<>();
        for (Map.Entry<String, Integer> e : raw.entrySet()) {
            if (e.getKey() == null || e.getKey().isBlank() || e.getValue() == null) continue;
            int score = Math.min(5, Math.max(1, e.getValue()));
            clean.put(e.getKey().trim(), score);
            if (clean.size() >= MAX_VOTERS_PER_MOVIE) break;
        }
        return Collections.unmodifiableMap(clean);
    }

    public static List<String> cleanStringList(List<String> raw, int maxItems, int maxLen, boolean lowercase) {
        if (raw == null || raw.isEmpty()) return List.of();
        Set<String> unique = new LinkedHashSet<>();
        for (String item : raw) {
            if (item == null || item.isBlank()) continue;
            String clean = item.trim();
            if (lowercase) clean = clean.toLowerCase(Locale.ROOT);
            if (clean.length() > maxLen) clean = clean.substring(0, maxLen);
            unique.add(clean);
            if (unique.size() >= maxItems) break;
        }
        return List.copyOf(unique);
    }

    public static double computeAvg(long sum, long votes) {
        if (votes <= 0) return 0.0;
        return Math.round(((double) sum / votes) * 100.0) / 100.0;
    }

    public static String movieKey(String provider, String slug) {
        return cleanProvider(provider) + ":" + cleanSlug(slug);
    }

    public static String cleanProvider(String raw) {
        if (raw == null || raw.isBlank()) return "kkphim";
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        return clean.length() > 32 ? clean.substring(0, 32) : clean;
    }

    public static String cleanSlug(String raw) {
        if (raw == null) return "";
        String clean = raw.trim();
        return clean.length() > 180 ? clean.substring(0, 180) : clean;
    }

    public static String normalizeChoice(String value, Set<String> allowed, String fallback) {
        if (value == null || value.isBlank()) return fallback;
        String clean = value.trim().toLowerCase(Locale.ROOT);
        return allowed.contains(clean) ? clean : fallback;
    }

    public static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    public static Comparator<CommentItem> publicCommentOrder() {
        return Comparator.comparing(CommentItem::pinned).reversed()
                .thenComparing(CommentItem::createdAt, Comparator.nullsLast(Comparator.reverseOrder()));
    }

    public static Instant chatCutoffInstant() {
        return Instant.now().minus(CHAT_RETENTION_DAYS, ChronoUnit.DAYS);
    }

    public static boolean isChatExpired(CommunityChatMessage msg, Instant cutoff) {
        if (msg == null || msg.createdAt() == null || msg.createdAt().isBlank()) return true;
        try {
            return Instant.parse(msg.createdAt().trim()).isBefore(cutoff);
        } catch (RuntimeException ex) {
            return true;
        }
    }

    public static List<CommunityChatMessage> pruneAndTrimChatMessages(
            List<CommunityChatMessage> raw, Instant cutoff) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<CommunityChatMessage> active = new ArrayList<>();
        for (CommunityChatMessage msg : raw) {
            if (msg != null && !isChatExpired(msg, cutoff)) {
                active.add(msg);
            }
        }
        active.sort(chatChronologicalOrder());
        if (active.size() > MAX_COMMUNITY_CHAT_MESSAGES) {
            active = new ArrayList<>(active.subList(active.size() - MAX_COMMUNITY_CHAT_MESSAGES, active.size()));
        }
        return List.copyOf(active);
    }

    public static List<ForumTopic> trimTopics(List<ForumTopic> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<ForumTopic> list = new ArrayList<>(raw.stream().filter(t -> t != null).toList());
        list.sort(forumTopicOrder());
        while (list.size() > MAX_TOPICS) {
            int dropIdx = -1;
            for (int i = list.size() - 1; i >= 0; i--) {
                if (!list.get(i).pinned()) {
                    dropIdx = i;
                    break;
                }
            }
            list.remove(dropIdx >= 0 ? dropIdx : list.size() - 1);
        }
        return List.copyOf(list);
    }

    public static List<GlobalAnnouncement> trimAnnouncements(List<GlobalAnnouncement> raw) {
        if (raw == null || raw.isEmpty()) return List.of();
        List<GlobalAnnouncement> list = new ArrayList<>(raw.stream().filter(a -> a != null).toList());
        list.sort(announcementOrder());
        if (list.size() > MAX_ANNOUNCEMENTS) {
            list = new ArrayList<>(list.subList(0, MAX_ANNOUNCEMENTS));
        }
        return List.copyOf(list);
    }

    public static Comparator<ForumTopic> forumTopicOrder() {
        return Comparator.comparing(ForumTopic::pinned).reversed()
                .thenComparing(ForumTopic::updatedAt, Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(ForumTopic::createdAt, Comparator.nullsLast(Comparator.reverseOrder()));
    }

    public static int topicEngagementScore(ForumTopic t) {
        if (t == null) return 0;
        return t.likesCount() * 2 + Math.max(0, t.replyCount());
    }

    public static Instant topicActivityInstant(ForumTopic t) {
        if (t == null) return null;
        Instant updated = parseInstantOrNull(t.updatedAt());
        Instant created = parseInstantOrNull(t.createdAt());
        if (updated != null && created != null) {
            return updated.isAfter(created) ? updated : created;
        }
        return updated != null ? updated : created;
    }

    public static Comparator<ForumTopic> forumTopicTopOrder() {
        return Comparator.comparingInt(CommunityModels::topicEngagementScore).reversed()
                .thenComparing(Comparator.comparingInt(ForumTopic::likesCount).reversed())
                .thenComparing(Comparator.comparingInt(ForumTopic::replyCount).reversed())
                .thenComparing(ForumTopic::updatedAt, Comparator.nullsLast(Comparator.reverseOrder()))
                .thenComparing(ForumTopic::createdAt, Comparator.nullsLast(Comparator.reverseOrder()));
    }

    private static Instant parseInstantOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw.trim());
        } catch (RuntimeException ex) {
            return null;
        }
    }

    public static Comparator<GlobalAnnouncement> announcementOrder() {
        return Comparator.comparing(GlobalAnnouncement::pinned).reversed()
                .thenComparing(GlobalAnnouncement::createdAt, Comparator.nullsLast(Comparator.reverseOrder()));
    }

    public static Comparator<CommunityChatMessage> chatChronologicalOrder() {
        return Comparator.comparing(CommunityChatMessage::createdAt, Comparator.nullsFirst(Comparator.naturalOrder()));
    }

    public static String cleanBadgeOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        return VALID_COMMUNITY_BADGES.contains(clean) ? clean : null;
    }

    public static String cleanAvatarUrlOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String clean = raw.trim();
        return clean.length() > 500 ? clean.substring(0, 500) : clean;
    }

    /** Chuan hoa duong dan GIF cong dong tu JSON da luu (bo qua neu khong hop le). */
    public static String cleanCommunityGifUrlOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String trimmed = raw.trim();
        if (!trimmed.startsWith(COMMUNITY_MEDIA_URL_PREFIX)) return null;
        String fileName = trimmed.substring(COMMUNITY_MEDIA_URL_PREFIX.length());
        return SAFE_GIF_FILE_NAME.matcher(fileName).matches() ? trimmed : null;
    }

    /** Kiem tra va tra ve ten tep GIF cong dong hop le tu URL, nguoc lai nem loi 400. */
    public static String requireValidCommunityGifUrl(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String clean = cleanCommunityGifUrlOrNull(raw);
        if (clean == null) {
            throw new IllegalArgumentException("Đường dẫn ảnh GIF không hợp lệ.");
        }
        return clean;
    }

    /** Trich xuat ten tep GIF neu gifUrl thuoc thu muc community-media. */
    public static String extractCommunityGifFileName(String gifUrl) {
        String clean = cleanCommunityGifUrlOrNull(gifUrl);
        return clean == null ? null : clean.substring(COMMUNITY_MEDIA_URL_PREFIX.length());
    }

    /** Chuan hoa ma nhan dan (stickerId) an toan tu JSON da luu. */
    public static String cleanStickerIdOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String norm = raw.trim().toLowerCase(Locale.ROOT);
        return SAFE_STICKER_ID_PATTERN.matcher(norm).matches() ? norm : null;
    }

    /** Kiem tra va tra ve stickerId hop le, nem loi 400 neu sai dinh dang. */
    public static String requireValidStickerId(String raw) {
        if (raw == null || raw.isBlank()) return null;
        String clean = cleanStickerIdOrNull(raw);
        if (clean == null) {
            throw new IllegalArgumentException("Mã nhãn dán (stickerId) không hợp lệ.");
        }
        return clean;
    }

    public record ChatImagePayload(byte[] bytes, String extension, MediaType mediaType) {}

    /** Doc va kiem tra nghiem ngat tep anh chat phong xem chung (GIF/PNG/JPG/WebP <= 5MB). */
    public static ChatImagePayload validateAndReadChatImageBytes(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Chưa chọn tệp ảnh để tải lên.");
        }
        if (file.getSize() > MAX_CHAT_GIF_BYTES) {
            throw new IllegalArgumentException("Ảnh tải lên không được vượt quá 5 MB.");
        }
        String rawCt = file.getContentType();
        if (rawCt != null && !rawCt.isBlank()) {
            int semi = rawCt.indexOf(';');
            String ct = (semi >= 0 ? rawCt.substring(0, semi) : rawCt).trim().toLowerCase(Locale.ROOT);
            if (!ct.isEmpty()
                    && !"image/gif".equals(ct)
                    && !"image/png".equals(ct)
                    && !"image/jpeg".equals(ct)
                    && !"image/jpg".equals(ct)
                    && !"image/webp".equals(ct)) {
                throw new IllegalArgumentException("Chỉ chấp nhận ảnh GIF, PNG, JPG hoặc WebP.");
            }
        }
        byte[] bytes = readLimitedBytes(file, MAX_CHAT_GIF_BYTES,
                "Ảnh tải lên không được vượt quá 5 MB.",
                "Không đọc được dữ liệu tệp ảnh tải lên.");
        if (isGifMagicBytes(bytes)) {
            return new ChatImagePayload(bytes, "gif", MediaType.IMAGE_GIF);
        }
        if (isPngMagicBytes(bytes)) {
            return new ChatImagePayload(bytes, "png", MediaType.IMAGE_PNG);
        }
        if (isJpegMagicBytes(bytes)) {
            return new ChatImagePayload(bytes, "jpg", MediaType.IMAGE_JPEG);
        }
        if (isWebpMagicBytes(bytes)) {
            return new ChatImagePayload(bytes, "webp", MediaType.parseMediaType("image/webp"));
        }
        throw new IllegalArgumentException("Tệp tải lên không đúng định dạng ảnh hợp lệ (GIF, PNG, JPG, WebP).");
    }

    public static MediaType mediaTypeForRoomFile(String fileName) {
        if (fileName == null) return MediaType.APPLICATION_OCTET_STREAM;
        String lower = fileName.trim().toLowerCase(Locale.ROOT);
        if (lower.endsWith(".png")) return MediaType.IMAGE_PNG;
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return MediaType.IMAGE_JPEG;
        if (lower.endsWith(".webp")) return MediaType.parseMediaType("image/webp");
        return MediaType.IMAGE_GIF;
    }

    private static byte[] readLimitedBytes(MultipartFile file, long maxBytes,
                                         String tooLargeMessage, String ioErrorMessage) {
        try (InputStream in = file.getInputStream();
             ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int total = 0;
            int read;
            while ((read = in.read(buf)) != -1) {
                total += read;
                if (total > maxBytes) {
                    throw new IllegalArgumentException(tooLargeMessage);
                }
                out.write(buf, 0, read);
            }
            return out.toByteArray();
        } catch (IOException ex) {
            throw new IllegalStateException(ioErrorMessage, ex);
        }
    }

    /** Doc va kiem tra nghiem ngat tep GIF (toi da 5MB, magic bytes GIF87a/GIF89a). */
    public static byte[] validateAndReadGifBytes(MultipartFile file) {
        if (file == null || file.isEmpty()) {
            throw new IllegalArgumentException("Chưa chọn tệp GIF để tải lên.");
        }
        if (file.getSize() > MAX_CHAT_GIF_BYTES) {
            throw new IllegalArgumentException("Ảnh GIF không được vượt quá 5 MB.");
        }
        String rawCt = file.getContentType();
        if (rawCt != null && !rawCt.isBlank()) {
            int semi = rawCt.indexOf(';');
            String ct = (semi >= 0 ? rawCt.substring(0, semi) : rawCt).trim().toLowerCase(Locale.ROOT);
            if (!ct.isEmpty() && !"image/gif".equals(ct)) {
                throw new IllegalArgumentException("Chỉ chấp nhận tệp ảnh động GIF (image/gif).");
            }
        }
        byte[] bytes = readLimitedBytes(file, MAX_CHAT_GIF_BYTES,
                "Ảnh GIF không được vượt quá 5 MB.",
                "Không đọc được dữ liệu tệp GIF tải lên.");
        if (!isGifMagicBytes(bytes)) {
            throw new IllegalArgumentException("Tệp tải lên không đúng định dạng GIF (GIF87a/GIF89a).");
        }
        return bytes;
    }

    public static boolean isGifMagicBytes(byte[] bytes) {
        return bytes != null && bytes.length >= 6
                && bytes[0] == 'G' && bytes[1] == 'I' && bytes[2] == 'F'
                && bytes[3] == '8' && (bytes[4] == '7' || bytes[4] == '9') && bytes[5] == 'a';
    }

    private static boolean isPngMagicBytes(byte[] bytes) {
        return bytes != null && bytes.length >= 8
                && (bytes[0] & 0xFF) == 0x89 && bytes[1] == 'P' && bytes[2] == 'N' && bytes[3] == 'G'
                && bytes[4] == 0x0D && bytes[5] == 0x0A && bytes[6] == 0x1A && bytes[7] == 0x0A;
    }

    private static boolean isJpegMagicBytes(byte[] bytes) {
        return bytes != null && bytes.length >= 3
                && (bytes[0] & 0xFF) == 0xFF && (bytes[1] & 0xFF) == 0xD8 && (bytes[2] & 0xFF) == 0xFF;
    }

    private static boolean isWebpMagicBytes(byte[] bytes) {
        return bytes != null && bytes.length >= 12
                && bytes[0] == 'R' && bytes[1] == 'I' && bytes[2] == 'F' && bytes[3] == 'F'
                && bytes[8] == 'W' && bytes[9] == 'E' && bytes[10] == 'B' && bytes[11] == 'P';
    }

    /** Lam sach noi dung Danmaku (1..140 ky tu, loai bo ky tu dieu khien). */
    public static String sanitizeDanmakuText(String raw) {
        if (raw == null) {
            throw new IllegalArgumentException("Nội dung Danmaku không được để trống.");
        }
        String cleaned = raw.replaceAll("[\\p{Cntrl}]+", " ").replaceAll("\\s{2,}", " ").trim();
        if (cleaned.isEmpty()) {
            throw new IllegalArgumentException("Nội dung Danmaku không được để trống.");
        }
        if (cleaned.length() > MAX_DANMAKU_LEN) {
            throw new IllegalArgumentException("Nội dung Danmaku tối đa " + MAX_DANMAKU_LEN + " ký tự.");
        }
        return cleaned;
    }

    /** Lam sach mau Danmaku (hex #RGB/#RRGGBB hoac ten mau co san an toan). */
    public static String sanitizeDanmakuColor(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_DANMAKU_COLOR;
        }
        String trimmed = raw.trim();
        if (SAFE_HEX_COLOR_PATTERN.matcher(trimmed).matches()) {
            return trimmed.toLowerCase(Locale.ROOT);
        }
        String lower = trimmed.toLowerCase(Locale.ROOT);
        return SAFE_DANMAKU_COLOR_PRESETS.contains(lower) ? lower : DEFAULT_DANMAKU_COLOR;
    }
}
