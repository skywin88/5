package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.admin.CommunityModels.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

import static com.rapphim.warehouse.service.admin.CommunityModels.*;

/**
 * Luu tru nguyen tu tep {@code community-state.json} va cac tien ich loc noi dung,
 * cap nhat danh gia phim va khao sat (Poll) cho {@link AdminCommunityService}.
 */
final class CommunityStore {

    private static final Logger log = LoggerFactory.getLogger(CommunityStore.class);
    private static final Pattern LINK_PATTERN = Pattern.compile(
            "(?i)(https?://\\S+|www\\.\\S+|\\b[a-z0-9-]+\\.(com|net|org|info|biz|vn|io|me|tv|xyz|club|vip|bet|win|top|site|online|click|link|cc|co|us|uk|ly|gl|gg|to|shop|fun|live|pro)(?:/\\S*)?\\b)"
    );
    private static final Pattern DANGEROUS_SCHEME_PATTERN = Pattern.compile(
            "(?i)(?:javascript|vbscript|data)\\s*:"
    );

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;

    CommunityStore(AdminProperties adminProperties, ObjectMapper mapper) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
    }

    Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    Path communityMediaDir() {
        return dataDir().resolve("community-media");
    }

    Path stateFile() {
        return dataDir().resolve("community-state.json");
    }

    PersistedCommunityState loadRawOrNull() {
        Path path = stateFile();
        if (!Files.exists(path)) return null;
        try {
            return mapper.readValue(path.toFile(), PersistedCommunityState.class);
        } catch (RuntimeException ex) {
            log.warn("[community] Tep {} hong ({}), khoi tao trang thai mac dinh.", path, ex.getMessage());
            return null;
        }
    }

    PersistedCommunityState loadOrDefault() {
        PersistedCommunityState loaded = loadRawOrNull();
        return loaded == null ? PersistedCommunityState.defaults() : loaded.normalized();
    }

    /** Don cac tep GIF mo coi trong community-media khong con tham chieu va da qua thoi gian cho. */
    void sweepOrphanedCommunityMedia(PersistedCommunityState current, long minAgeMs) {
        Path mediaRoot = communityMediaDir().normalize();
        if (!Files.isDirectory(mediaRoot)) {
            return;
        }
        Set<String> keep = current == null ? Set.of() : collectReferencedMediaFiles(current);
        long cutoffMs = System.currentTimeMillis() - Math.max(60_000L, minAgeMs);
        try (var files = Files.list(mediaRoot)) {
            files.filter(Files::isRegularFile).forEach(path -> {
                String name = path.getFileName().toString();
                if (!SAFE_GIF_FILE_NAME.matcher(name).matches() || keep.contains(name)) {
                    return;
                }
                try {
                    if (Files.getLastModifiedTime(path).toMillis() <= cutoffMs) {
                        Files.deleteIfExists(path);
                    }
                } catch (IOException ex) {
                    log.warn("[community-media] Khong don duoc tep GIF mo coi {}: {}", path, ex.getMessage());
                }
            });
        } catch (IOException ex) {
            log.warn("[community-media] Loi khi quet thu muc {}: {}", mediaRoot, ex.getMessage());
        }
    }

    /** Xoa cac tep GIF trong community-media khong con duoc tham chieu boi bat ky comment hay chat nao. */
    void deleteUnreferencedCommunityMedia(PersistedCommunityState previous, PersistedCommunityState next) {
        if (previous == null) return;
        Set<String> prevFiles = collectReferencedMediaFiles(previous);
        if (prevFiles.isEmpty()) return;
        Set<String> nextFiles = next == null ? Set.of() : collectReferencedMediaFiles(next);
        Path mediaRoot = communityMediaDir().normalize();
        for (String fileName : prevFiles) {
            if (nextFiles.contains(fileName)) continue;
            Path target = mediaRoot.resolve(fileName).normalize();
            if (!target.startsWith(mediaRoot)) continue;
            try {
                Files.deleteIfExists(target);
            } catch (IOException ex) {
                log.warn("[community-media] Khong xoa duoc tep GIF {}: {}", target, ex.getMessage());
            }
        }
    }

    private static Set<String> collectReferencedMediaFiles(PersistedCommunityState state) {
        Set<String> files = new LinkedHashSet<>();
        if (state.comments() != null) {
            for (CommentItem c : state.comments()) {
                if (c == null) continue;
                String name = extractCommunityGifFileName(c.gifUrl());
                if (name != null) files.add(name);
            }
        }
        if (state.chatMessages() != null) {
            for (CommunityChatMessage m : state.chatMessages()) {
                if (m == null) continue;
                String name = extractCommunityGifFileName(m.gifUrl());
                if (name != null) files.add(name);
            }
        }
        return files;
    }

    void writeToDisk(PersistedCommunityState target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) Files.createDirectories(dir);
        Path temp = Files.createTempFile(dir, "community-state", ".tmp");
        try {
            mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), target);
            try {
                Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    static boolean isBlockedByFilter(String text, FilterConfig cfg, List<Pattern> patterns) {
        return isBlockedByFilter(text, cfg, patterns, false);
    }

    static boolean isBlockedByFilter(String text, FilterConfig cfg, List<Pattern> patterns, boolean allowPlainLinks) {
        if (DANGEROUS_SCHEME_PATTERN.matcher(text).find()) return true;
        if (!allowPlainLinks && cfg.blockLinks() && LINK_PATTERN.matcher(text).find()) return true;
        String lower = text.toLowerCase(Locale.ROOT);
        for (String kw : cfg.blockedKeywords()) {
            if (!kw.isEmpty() && lower.contains(kw)) return true;
        }
        for (Pattern pattern : patterns) {
            if (pattern.matcher(text).find()) return true;
        }
        return false;
    }

    static List<Pattern> compileQuietly(List<String> rawPatterns) {
        if (rawPatterns == null || rawPatterns.isEmpty()) return List.of();
        List<Pattern> list = new ArrayList<>();
        for (String pat : rawPatterns) {
            try {
                list.add(Pattern.compile(pat, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE));
            } catch (PatternSyntaxException ex) {
                log.warn("[community] Bo qua regex hong '{}': {}", pat, ex.getDescription());
            }
        }
        return List.copyOf(list);
    }

    static List<String> normalizeUniqueInputList(List<String> raw, int max, int maxLen,
                                                boolean lowercase, String errMsg) {
        if (raw == null || raw.isEmpty()) return List.of();
        Set<String> unique = new LinkedHashSet<>();
        for (String s : raw) {
            if (s == null || s.isBlank()) continue;
            String clean = s.trim();
            if (lowercase) clean = clean.toLowerCase(Locale.ROOT);
            if (clean.length() > maxLen) clean = clean.substring(0, maxLen);
            unique.add(clean);
            if (unique.size() > max) throw new IllegalArgumentException(errMsg);
        }
        return List.copyOf(unique);
    }

    static boolean isCommentAuthor(CommentItem c, String viewerUserId, String normIp) {
        if (hasText(c.authorUserId())) {
            return hasText(viewerUserId) && c.authorUserId().equals(viewerUserId.trim());
        }
        return !hasText(viewerUserId) && hasText(normIp) && !"local".equals(normIp) && normIp.equals(c.authorIp());
    }

    static PublicCommentView toPublicCommentView(CommentItem c, boolean mine, String notice) {
        return toPublicCommentView(c, mine, notice, c.authorAvatarUrl(), c.authorBadge(), null);
    }

    static PublicCommentView toPublicCommentView(CommentItem c, boolean mine, String notice,
                                                 String resolvedAvatarUrl, String resolvedBadge) {
        return toPublicCommentView(c, mine, notice, resolvedAvatarUrl, resolvedBadge, null);
    }

    static PublicCommentView toPublicCommentView(CommentItem c, boolean mine, String notice,
                                                 String resolvedAvatarUrl, String resolvedBadge,
                                                 String voterKey) {
        String visibleStatus = c.shadowbanned() ? "approved" : c.status();
        Set<String> likes = c.likedVoterKeys() == null ? Set.of() : c.likedVoterKeys();
        boolean likedByMe = hasText(voterKey) && likes.contains(voterKey.trim());
        return new PublicCommentView(c.id(), c.provider(), c.slug(), c.movieName(), c.authorShortId(),
                c.authorName(), c.authorColor(), resolvedAvatarUrl, resolvedBadge,
                c.text(), c.gifUrl(), c.stickerId(), visibleStatus, c.pinned(), c.replyAdminText(),
                c.createdAt(), c.updatedAt(), mine, notice, likes.size(), likedByMe);
    }

    static PublicPollView toPublicPollView(PollItem p, String voterKey) {
        boolean voted = hasText(voterKey) && p.voterKeys().contains(voterKey);
        return new PublicPollView(p.id(), p.question(), p.placement(), p.active(),
                p.options(), p.totalVotes(), voted, p.createdAt());
    }

    static Map<String, MovieRatingAggregate> upsertRating(
            Map<String, MovieRatingAggregate> currentMap, RatingInput input, String voterKey,
            String key, String provider, String slug, String movieName) {
        int score = input.score();
        Map<String, MovieRatingAggregate> nextMap = new LinkedHashMap<>(currentMap);
        MovieRatingAggregate cur = nextMap.remove(key);
        long totalVotes = cur != null ? cur.totalVotes() : 0L;
        long sumScores = cur != null ? cur.sumScores() : 0L;
        Map<String, Integer> voters = new LinkedHashMap<>(cur != null ? cur.voterScores() : Map.of());
        Integer previous = voters.remove(voterKey);
        if (previous != null) {
            sumScores += (score - previous);
        } else {
            totalVotes++;
            sumScores += score;
        }
        voters.put(voterKey, score);
        while (voters.size() > MAX_VOTERS_PER_MOVIE) {
            voters.remove(voters.keySet().iterator().next());
        }
        MovieRatingAggregate updated = new MovieRatingAggregate(
                key, provider, slug, movieName, totalVotes, sumScores,
                computeAvg(sumScores, totalVotes), Collections.unmodifiableMap(voters)
        );
        Map<String, MovieRatingAggregate> ordered = new LinkedHashMap<>();
        ordered.put(key, updated);
        for (Map.Entry<String, MovieRatingAggregate> e : nextMap.entrySet()) {
            if (ordered.size() >= MAX_RATED_MOVIES) break;
            ordered.put(e.getKey(), e.getValue());
        }
        return Collections.unmodifiableMap(ordered);
    }

    static List<PollItem> applyPollVote(List<PollItem> current, String pollId, String optId, String voterKey) {
        List<PollItem> next = new ArrayList<>(current);
        for (int i = 0; i < next.size(); i++) {
            PollItem cur = next.get(i);
            if (!cur.id().equals(pollId)) continue;
            if (!cur.active()) throw new IllegalArgumentException("Cuộc bình chọn này đã đóng.");
            if (cur.voterKeys().contains(voterKey)) {
                throw new AlreadyVotedException("Bạn đã tham gia bình chọn này rồi.");
            }
            List<PollOption> nextOpts = new ArrayList<>(cur.options().size());
            boolean matchedOpt = false;
            for (PollOption opt : cur.options()) {
                if (opt.id().equals(optId)) {
                    matchedOpt = true;
                    nextOpts.add(new PollOption(opt.id(), opt.label(), opt.votes() + 1));
                } else {
                    nextOpts.add(opt);
                }
            }
            if (!matchedOpt) throw new IllegalArgumentException("Lựa chọn bình chọn không hợp lệ.");
            List<String> nextVoters = new ArrayList<>(cur.voterKeys());
            if (nextVoters.size() < MAX_VOTERS_PER_POLL) nextVoters.add(voterKey);
            next.set(i, new PollItem(cur.id(), cur.question(), cur.placement(), cur.active(),
                    List.copyOf(nextOpts), cur.totalVotes() + 1, List.copyOf(nextVoters), cur.createdAt()));
            return List.copyOf(next);
        }
        throw new ResourceNotFoundException("POLL_NOT_FOUND", "Không tìm thấy cuộc bình chọn.");
    }

    static PollItem buildPoll(CreatePollInput input) {
        if (input == null) throw new IllegalArgumentException("Thiếu dữ liệu tạo bình chọn.");
        String question = cleanText(input.question(), 240, "");
        if (question.isEmpty()) throw new IllegalArgumentException("Câu hỏi bình chọn không được để trống.");
        String placement = "all";
        if (hasText(input.placement())) {
            String cand = input.placement().trim().toLowerCase(Locale.ROOT);
            if (!VALID_POLL_PLACEMENTS.contains(cand)) {
                throw new IllegalArgumentException("Vị trí hiển thị bình chọn không hợp lệ.");
            }
            placement = cand;
        }
        List<PollOption> options = parsePollOptions(input.options());
        if (options.size() < 2) throw new IllegalArgumentException("Bình chọn cần tối thiểu 2 lựa chọn hợp lệ.");
        return new PollItem(UUID.randomUUID().toString(), question, placement,
                input.active() == null || input.active(), options, 0L, List.of(), Instant.now().toString());
    }

    private static List<PollOption> parsePollOptions(List<JsonNode> rawOptions) {
        if (rawOptions == null || rawOptions.isEmpty()) return List.of();
        List<PollOption> out = new ArrayList<>();
        for (JsonNode node : rawOptions) {
            if (node == null || node.isNull()) continue;
            String label = node.isValueNode() ? node.asText("") : node.path("label").asText("");
            String clean = cleanText(label, 140, "");
            if (clean.isEmpty()) continue;
            String id = (!node.isValueNode() && hasText(node.path("id").asText("")))
                    ? node.path("id").asText("").trim() : UUID.randomUUID().toString();
            out.add(new PollOption(id, clean, 0L));
            if (out.size() >= 10) break;
        }
        return List.copyOf(out);
    }

    static boolean hasText(String s) {
        return s != null && !s.isBlank();
    }

    static String resolveLiveBadge(AdminUsersService users, String userId, String fallback) {
        if (users != null && hasText(userId)) {
            return cleanBadgeOrNull(users.resolveCommunityBadgeByUserId(userId.trim()));
        }
        return fallback;
    }

    static String resolveLiveAvatar(AdminUsersService users, String userId, String fallback) {
        if (users != null && hasText(userId)) {
            return cleanAvatarUrlOrNull(users.resolveAvatarUrlByUserId(userId.trim()));
        }
        return fallback;
    }

    static ForumTopic enrichTopic(ForumTopic t, AdminUsersService users) {
        return new ForumTopic(
                t.id(), t.title(), t.content(), t.authorUserId(), t.authorShortId(),
                t.authorName(), t.authorColor(),
                resolveLiveAvatar(users, t.authorUserId(), t.authorAvatarUrl()),
                resolveLiveBadge(users, t.authorUserId(), t.authorBadge()),
                t.pinned(), t.locked(), t.replyCount(), t.createdAt(), t.updatedAt(),
                t.likedByUserIds()
        );
    }

    static ForumTopicView toTopicView(ForumTopic t, AdminUsersService users, String viewerUserId) {
        ForumTopic enriched = enrichTopic(t, users);
        return new ForumTopicView(
                enriched.id(), enriched.title(), enriched.content(),
                enriched.authorUserId(), enriched.authorShortId(),
                enriched.authorName(), enriched.authorColor(),
                enriched.authorAvatarUrl(), enriched.authorBadge(),
                enriched.pinned(), enriched.locked(), enriched.replyCount(),
                enriched.likesCount(), enriched.isLikedBy(viewerUserId),
                enriched.createdAt(), enriched.updatedAt()
        );
    }

    static CommunityChatMessage enrichChatMessage(CommunityChatMessage m, AdminUsersService users) {
        return new CommunityChatMessage(
                m.id(), m.topicId(), m.authorUserId(), m.authorShortId(), m.authorName(), m.authorColor(),
                resolveLiveAvatar(users, m.authorUserId(), m.authorAvatarUrl()),
                resolveLiveBadge(users, m.authorUserId(), m.authorBadge()),
                m.text(), m.gifUrl(), m.stickerId(), m.edited(), m.shadowbanned(), m.createdAt(), m.updatedAt()
        );
    }

    static GlobalAnnouncement enrichAnnouncement(GlobalAnnouncement a, AdminUsersService users) {
        return new GlobalAnnouncement(
                a.id(), a.title(), a.content(), a.severity(), a.authorUserId(), a.authorShortId(),
                a.authorName(), resolveLiveAvatar(users, a.authorUserId(), a.authorAvatarUrl()),
                "mod", a.pinned(), a.createdAt(), a.updatedAt()
        );
    }

    static boolean visibleToViewer(CommunityChatMessage m, String viewerUserId) {
        if (!m.shadowbanned()) return true;
        return hasText(viewerUserId) && Objects.equals(m.authorUserId(), viewerUserId.trim());
    }

    static List<ForumTopic> recountTopicReplies(List<ForumTopic> topics,
                                                List<CommunityChatMessage> msgs,
                                                String topicId) {
        if (topicId == null || topics.isEmpty()) return topics;
        int count = (int) msgs.stream().filter(m -> topicId.equals(m.topicId())).count();
        List<ForumTopic> next = new ArrayList<>(topics.size());
        for (ForumTopic t : topics) {
            if (t.id().equals(topicId)) {
                next.add(new ForumTopic(t.id(), t.title(), t.content(), t.authorUserId(), t.authorShortId(),
                        t.authorName(), t.authorColor(), t.authorAvatarUrl(), t.authorBadge(),
                        t.pinned(), t.locked(), count, t.createdAt(), t.updatedAt(), t.likedByUserIds()));
            } else {
                next.add(t);
            }
        }
        return List.copyOf(next);
    }

    static List<ForumTopic> recountAllTopicReplies(List<ForumTopic> topics, List<CommunityChatMessage> msgs) {
        if (topics.isEmpty()) return topics;
        Map<String, Integer> counts = new HashMap<>();
        for (CommunityChatMessage m : msgs) {
            if (m.topicId() != null) counts.merge(m.topicId(), 1, Integer::sum);
        }
        List<ForumTopic> next = new ArrayList<>(topics.size());
        for (ForumTopic t : topics) {
            int c = counts.getOrDefault(t.id(), 0);
            next.add(c == t.replyCount() ? t : new ForumTopic(
                    t.id(), t.title(), t.content(), t.authorUserId(), t.authorShortId(),
                    t.authorName(), t.authorColor(), t.authorAvatarUrl(), t.authorBadge(),
                    t.pinned(), t.locked(), c, t.createdAt(), t.updatedAt(), t.likedByUserIds()));
        }
        return List.copyOf(next);
    }
}
