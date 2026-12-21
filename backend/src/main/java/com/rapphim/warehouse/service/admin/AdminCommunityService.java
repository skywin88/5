package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.adult.model.AdultDomainModels.CropBox;
import com.rapphim.warehouse.adult.social.SocialService;
import com.rapphim.warehouse.adult.social.SocialService.SocialUserSummary;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.dto.Taxonomy;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.MovieViewService;
import com.rapphim.warehouse.service.MovieViewService.TrackedMovie;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.admin.CommunityModels.*;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.function.UnaryOperator;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

import static com.rapphim.warehouse.service.admin.CommunityModels.*;
import static com.rapphim.warehouse.service.admin.CommunityStore.*;

/**
 * Quan ly ben vung cong dong trong {@code community-state.json}: binh luan,
 * bo loc tu dong regex, bao cao loi phim, danh gia sao va khao sat (Poll).
 */
@Service
public class AdminCommunityService {

    public static final long COMMUNITY_CHAT_TTL_HOURS = 24L;
    public static final long USER_TOPIC_TTL_HOURS = 48L;

    private final CommunityStore store;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<MovieViewService> movieViewProvider;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<SocialService> socialServiceProvider;
    private volatile PersistedCommunityState state;
    private volatile List<Pattern> compiledPatterns;

    public AdminCommunityService(AdminProperties adminProperties, ObjectMapper mapper) {
        this(adminProperties, mapper, null, null, null, null);
    }

    public AdminCommunityService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 ObjectProvider<AdminUsersService> adminUsersProvider) {
        this(adminProperties, mapper, adminUsersProvider, null, null, null);
    }

    public AdminCommunityService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 ObjectProvider<AdminUsersService> adminUsersProvider,
                                 ObjectProvider<MovieViewService> movieViewProvider) {
        this(adminProperties, mapper, adminUsersProvider, movieViewProvider, null, null);
    }

    @Autowired
    public AdminCommunityService(AdminProperties adminProperties,
                                 ObjectMapper mapper,
                                 ObjectProvider<AdminUsersService> adminUsersProvider,
                                 ObjectProvider<MovieViewService> movieViewProvider,
                                 @Lazy ObjectProvider<ViewerAuthService> viewerAuthProvider,
                                 @Lazy ObjectProvider<SocialService> socialServiceProvider) {
        this.store = new CommunityStore(adminProperties, mapper);
        this.adminUsersProvider = adminUsersProvider;
        this.movieViewProvider = movieViewProvider;
        this.viewerAuthProvider = viewerAuthProvider;
        this.socialServiceProvider = socialServiceProvider;
        PersistedCommunityState raw = store.loadRawOrNull();
        PersistedCommunityState loaded = raw == null ? PersistedCommunityState.defaults() : raw.normalized();
        this.state = loaded;
        this.compiledPatterns = compileQuietly(loaded.filterConfig().regexPatterns());
        if (raw != null) {
            store.deleteUnreferencedCommunityMedia(raw, loaded);
        }
        store.sweepOrphanedCommunityMedia(loaded, TimeUnit.HOURS.toMillis(2));
    }

    public Path dataDir() {
        return store.dataDir();
    }

    // ------------------------------------------------------------------ Bo loc tu dong & Chat WatchRoom

    /** Loc tin nhan WatchRoom theo FilterConfig: tra ve van ban sach hoac null neu bi chan. */
    public String filterChatOrNull(String text) {
        return filterChatOrNull(text, false);
    }

    /** Loc noi dung chat kem tuy chon cho phep gui link thuan an toan (https://...). */
    public String filterChatOrNull(String text, boolean allowPlainLinks) {
        if (text == null || text.isBlank()) return null;
        String clean = text.trim();
        FilterConfig cfg = state.filterConfig();
        if (!cfg.autoModeration()) return clean;
        return isBlockedByFilter(clean, cfg, compiledPatterns, allowPlainLinks) ? null : clean;
    }

    /** Kiem tra quyen Dieu phoi vien (Mod) toan he thong cho userId. */
    public boolean isUserMod(String userId) {
        AdminUsersService users = adminUsers();
        return users != null && hasText(userId) && users.isUserIdMod(userId.trim());
    }

    /** Doc trang thai cong dong hop nhat hien tai (tu dong don tin > 24h va chu de thanh vien > 48h). */
    public synchronized PersistedCommunityState currentState() {
        pruneExpiredCommunityDataLocked(Instant.now());
        return state;
    }

    /** Don dinh ky tin nhan cong dong > 24h, tep media mo coi va chu de nguoi dung tao > 48h. */
    @Scheduled(fixedRate = 1_800_000L)
    public synchronized int scheduledCommunityCleanup() {
        int removed = pruneExpiredCommunityDataLocked(Instant.now());
        store.sweepOrphanedCommunityMedia(state, TimeUnit.HOURS.toMillis(COMMUNITY_CHAT_TTL_HOURS));
        return removed;
    }

    /** Xoa tin nhan chat cong dong qua 24h (kem tep media lien quan) va chu de nguoi dung tao qua 48h. */
    public synchronized int pruneExpiredCommunityData(Instant referenceNow) {
        return pruneExpiredCommunityDataLocked(referenceNow != null ? referenceNow : Instant.now());
    }

    private int pruneExpiredCommunityDataLocked(Instant now) {
        Instant chatCutoff = now.minus(COMMUNITY_CHAT_TTL_HOURS, java.time.temporal.ChronoUnit.HOURS);
        Instant topicCutoff = now.minus(USER_TOPIC_TTL_HOURS, java.time.temporal.ChronoUnit.HOURS);
        PersistedCommunityState cur = this.state;

        Set<String> expiredTopicIds = new LinkedHashSet<>();
        for (ForumTopic t : cur.topics()) {
            if (isUserCreatedTopicExpired(t, topicCutoff)) {
                expiredTopicIds.add(t.id());
            }
        }
        boolean hasExpiredChat = cur.chatMessages().stream()
                .anyMatch(m -> isChatExpired(m, chatCutoff)
                        || (m.topicId() != null && expiredTopicIds.contains(m.topicId())));
        if (expiredTopicIds.isEmpty() && !hasExpiredChat) {
            return 0;
        }

        List<ForumTopic> nextTopics = expiredTopicIds.isEmpty()
                ? cur.topics()
                : cur.topics().stream().filter(t -> !expiredTopicIds.contains(t.id())).toList();
        List<CommunityChatMessage> nextMsgs = cur.chatMessages().stream()
                .filter(m -> !isChatExpired(m, chatCutoff))
                .filter(m -> m.topicId() == null || !expiredTopicIds.contains(m.topicId()))
                .toList();
        int removed = (cur.topics().size() - nextTopics.size()) + (cur.chatMessages().size() - nextMsgs.size());
        if (removed == 0) {
            return 0;
        }
        List<ForumTopic> recountedTopics = recountAllTopicReplies(nextTopics, nextMsgs);
        persistAndSwap(cur.withTopics(recountedTopics).withChatMessages(nextMsgs));
        return removed;
    }

    private boolean isUserCreatedTopicExpired(ForumTopic topic, Instant cutoff) {
        if (topic == null || topic.pinned()) {
            return false;
        }
        // Khong bao gio tu dong xoa chu de do Mod hoac Quan tri vien tao
        String authorId = topic.authorUserId();
        if (!hasText(authorId) || authorId.trim().startsWith("admin:")) {
            return false;
        }
        if ("mod".equalsIgnoreCase(topic.authorBadge()) || isUserMod(authorId)) {
            return false;
        }
        Instant created = null;
        if (hasText(topic.createdAt())) {
            try {
                created = Instant.parse(topic.createdAt().trim());
            } catch (RuntimeException ignored) {
                created = null;
            }
        }
        return created == null || created.isBefore(cutoff);
    }

    /** Cap nhat nguyen tu trang thai cong dong hop nhat va luu xuong community-state.json. */
    public synchronized PersistedCommunityState mutateState(UnaryOperator<PersistedCommunityState> mutator) {
        PersistedCommunityState next = mutator.apply(state).normalized();
        persistAndSwap(next);
        return next;
    }

    public FilterConfig getFilterConfig() {
        return state.filterConfig();
    }

    public boolean isDanmakuEnabled() {
        return state.danmakuEnabled();
    }

    public CommunityConfig getCommunityConfig() {
        return new CommunityConfig(state.danmakuEnabled());
    }

    public synchronized CommunityConfig saveCommunityConfig(CommunityConfigInput input) {
        if (input == null || input.danmakuEnabled() == null) {
            return new CommunityConfig(state.danmakuEnabled());
        }
        persistAndSwap(state.withDanmakuEnabled(input.danmakuEnabled()));
        return new CommunityConfig(state.danmakuEnabled());
    }

    /** Luu tep GIF chat/binh luan cong dong (chi danh cho Mod/Admin) vao community-media. */
    public String saveCommunityGif(MultipartFile file) {
        byte[] bytes = validateAndReadGifBytes(file);
        String fileName = UUID.randomUUID().toString().replace("-", "") + ".gif";
        Path dir = store.communityMediaDir().normalize();
        Path target = dir.resolve(fileName).normalize();
        if (!target.startsWith(dir)) {
            throw new IllegalArgumentException("Tên tệp GIF không hợp lệ.");
        }
        try {
            Files.createDirectories(dir);
            Path temp = Files.createTempFile(dir, "community-gif-", ".tmp");
            try {
                Files.write(temp, bytes);
                try {
                    Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException ex) {
                    Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temp);
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Không thể lưu tệp GIF xuống ổ đĩa.", ex);
        }
        return COMMUNITY_MEDIA_URL_PREFIX + fileName;
    }

    /** Kiem tra ten tep GIF va tra ve duong dan an toan neu ton tai. */
    public Path resolveCommunityMediaFile(String fileName) {
        if (fileName == null || !SAFE_GIF_FILE_NAME.matcher(fileName.trim()).matches()) {
            throw new IllegalArgumentException("Tên tệp GIF không hợp lệ.");
        }
        Path root = store.communityMediaDir().normalize();
        Path target = root.resolve(fileName.trim()).normalize();
        if (!target.startsWith(root)) {
            throw new IllegalArgumentException("Tên tệp GIF không hợp lệ.");
        }
        if (!Files.isRegularFile(target) || !Files.isReadable(target)) {
            return null;
        }
        return target;
    }

    public synchronized FilterConfig saveFilterConfig(FilterConfig input) {
        if (input == null) throw new IllegalArgumentException("Thiếu cấu hình bộ lọc.");
        List<String> keywords = normalizeUniqueInputList(
                input.blockedKeywords(), MAX_BLOCKED_KEYWORDS, 100, true,
                "Tối đa " + MAX_BLOCKED_KEYWORDS + " từ khóa bị chặn.");
        List<String> rawPatterns = normalizeUniqueInputList(
                input.regexPatterns(), MAX_REGEX_PATTERNS, 200, false,
                "Tối đa " + MAX_REGEX_PATTERNS + " biểu thức regex.");

        List<Pattern> nextCompiled = new ArrayList<>(rawPatterns.size());
        for (String pat : rawPatterns) {
            try {
                nextCompiled.add(Pattern.compile(pat, Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE));
            } catch (PatternSyntaxException ex) {
                throw new IllegalArgumentException("Biểu thức regex không hợp lệ '" + pat + "': " + ex.getDescription());
            }
        }
        FilterConfig clean = new FilterConfig(
                input.autoModeration(), input.requireApproval(), input.blockLinks(), keywords, rawPatterns);
        persistAndSwap(state.withFilterConfig(clean));
        this.compiledPatterns = List.copyOf(nextCompiled);
        return clean;
    }

    // ------------------------------------------------------------------ Binh luan (Public + Admin)

    public List<PublicCommentView> listPublicComments(String provider, String slug, String viewerUserId, String clientIp) {
        String cleanSlug = requireSlug(slug);
        String cleanProv = cleanProvider(provider);
        String normIp = ClientMetaParser.normalizeIp(clientIp);
        String voterKey = resolveCommentVoterKey(viewerUserId, normIp);
        AdminUsersService users = adminUsers();
        ViewerAuthService viewerAuth = viewerAuth();
        SocialService social = socialService();
        Map<String, AuthorMeta> authorCache = new HashMap<>();
        return state.comments().stream()
                .filter(c -> c.provider().equals(cleanProv) && c.slug().equals(cleanSlug))
                .filter(c -> ("approved".equals(c.status()) && !c.shadowbanned())
                        || (isCommentAuthor(c, viewerUserId, normIp)
                        && (c.shadowbanned() || "pending".equals(c.status()))))
                .sorted(publicCommentOrder())
                .map(c -> enrichPublicCommentView(
                        toPublicCommentView(
                                c,
                                isCommentAuthor(c, viewerUserId, normIp),
                                null,
                                resolveLiveAvatar(users, c.authorUserId(), c.authorAvatarUrl()),
                                resolveLiveBadge(users, c.authorUserId(), c.authorBadge()),
                                voterKey),
                        resolveAuthorMetaCached(c.authorUserId(), viewerAuth, social, authorCache)))
                .toList();
    }

    /** Bat/tat luot thich (tim) cho mot binh luan phim cong khai. */
    public synchronized PublicCommentView toggleCommentLike(String commentId, String viewerUserId, String clientIp) {
        String id = requireId(commentId, "Thiếu mã bình luận.");
        String normIp = ClientMetaParser.normalizeIp(clientIp);
        String voterKey = resolveCommentVoterKey(viewerUserId, normIp);
        if (!hasText(voterKey)) {
            throw new IllegalArgumentException("Không xác định được người bình chọn.");
        }
        AdminUsersService users = adminUsers();
        List<CommentItem> next = new ArrayList<>(state.comments());
        for (int i = 0; i < next.size(); i++) {
            CommentItem cur = next.get(i);
            if (!cur.id().equals(id)) continue;
            if (!"approved".equals(cur.status()) || cur.shadowbanned()) {
                throw new ResourceNotFoundException("COMMENT_NOT_FOUND", "Không tìm thấy bình luận.");
            }
            Set<String> likes = new LinkedHashSet<>(cur.likedVoterKeys() == null ? Set.of() : cur.likedVoterKeys());
            if (!likes.remove(voterKey)) {
                while (likes.size() >= MAX_VOTERS_PER_MOVIE) {
                    likes.remove(likes.iterator().next());
                }
                likes.add(voterKey);
            }
            CommentItem updated = new CommentItem(
                    cur.id(), cur.provider(), cur.slug(), cur.movieName(),
                    cur.authorUserId(), cur.authorShortId(), cur.authorName(), cur.authorColor(),
                    cur.authorAvatarUrl(), cur.authorBadge(), cur.authorIp(),
                    cur.text(), cur.gifUrl(), cur.stickerId(),
                    cur.status(), cur.pinned(), cur.shadowbanned(),
                    cur.replyAdminText(), cur.createdAt(), cur.updatedAt(),
                    Collections.unmodifiableSet(likes)
            );
            next.set(i, updated);
            persistAndSwap(state.withComments(List.copyOf(next)));
            return enrichPublicCommentView(
                    toPublicCommentView(
                            updated,
                            isCommentAuthor(updated, viewerUserId, normIp),
                            null,
                            resolveLiveAvatar(users, updated.authorUserId(), updated.authorAvatarUrl()),
                            resolveLiveBadge(users, updated.authorUserId(), updated.authorBadge()),
                            voterKey),
                    resolveAuthorMeta(updated.authorUserId(), viewerAuth(), socialService()));
        }
        throw new ResourceNotFoundException("COMMENT_NOT_FOUND", "Không tìm thấy bình luận.");
    }

    /** Tong hop du lieu noi bat cong dong tren trang chu tu 100% du lieu that. */
    public CommunityHighlightsView getCommunityHighlights() {
        AdminUsersService users = adminUsers();
        ViewerAuthService viewerAuth = viewerAuth();
        SocialService social = socialService();
        Map<String, AuthorMeta> authorCache = new HashMap<>();
        MovieViewService views = movieViewProvider != null ? movieViewProvider.getIfAvailable() : null;
        Map<String, TrackedMovie> trackedByKey = new HashMap<>();
        if (views != null) {
            for (TrackedMovie tm : views.snapshotTrackedMovies()) {
                if (tm != null && hasText(tm.key())) {
                    trackedByKey.put(tm.key(), tm);
                }
            }
        }

        List<CommentItem> approvedComments = state.comments().stream()
                .filter(c -> "approved".equals(c.status()) && !c.shadowbanned())
                .toList();

        List<HighlightCommentItem> topComments = approvedComments.stream()
                .filter(c -> hasText(c.text()))
                .sorted(Comparator
                        .comparingInt((CommentItem c) -> c.likedVoterKeys() != null ? c.likedVoterKeys().size() : 0).reversed()
                        .thenComparing(Comparator.comparing(CommentItem::pinned).reversed())
                        .thenComparing(CommentItem::createdAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .limit(8)
                .map(c -> toHighlightComment(c, users, trackedByKey,
                        resolveAuthorMetaCached(c.authorUserId(), viewerAuth, social, authorCache)))
                .toList();

        List<HighlightCommentItem> latestComments = approvedComments.stream()
                .filter(c -> hasText(c.text()))
                .sorted(Comparator.comparing(CommentItem::createdAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .limit(8)
                .map(c -> toHighlightComment(c, users, trackedByKey,
                        resolveAuthorMetaCached(c.authorUserId(), viewerAuth, social, authorCache)))
                .toList();

        Map<String, MovieHighlightAcc> accByKey = new LinkedHashMap<>();
        for (CommentItem c : approvedComments) {
            String key = movieKey(c.provider(), c.slug());
            MovieHighlightAcc acc = accByKey.computeIfAbsent(key, k -> new MovieHighlightAcc(c.provider(), c.slug(), c.movieName()));
            acc.commentCount++;
            acc.likeCount += c.likedVoterKeys() != null ? c.likedVoterKeys().size() : 0;
            if (!hasText(acc.name) && hasText(c.movieName())) acc.name = c.movieName();
        }
        for (MovieRatingAggregate r : state.ratings().values()) {
            MovieHighlightAcc acc = accByKey.computeIfAbsent(r.key(), k -> new MovieHighlightAcc(r.provider(), r.slug(), r.movieName()));
            acc.ratingVotes = r.totalVotes();
            acc.avgRating = r.avgRating();
            if (!hasText(acc.name) && hasText(r.movieName())) acc.name = r.movieName();
        }
        for (TrackedMovie tm : trackedByKey.values()) {
            MovieSummary m = tm.movie();
            if (m == null) continue;
            MovieHighlightAcc acc = accByKey.computeIfAbsent(tm.key(), k -> new MovieHighlightAcc(tm.provider(), tm.slug(), m.name()));
            acc.totalViews = tm.totalViews();
            acc.posterUrl = firstNonBlank(m.posterUrl(), m.thumbUrl());
            if (!hasText(acc.name) && hasText(m.name())) acc.name = m.name();
        }
        for (MovieHighlightAcc acc : accByKey.values()) {
            TrackedMovie tm = trackedByKey.get(movieKey(acc.provider, acc.slug));
            if (tm != null && tm.movie() != null) {
                if (!hasText(acc.posterUrl)) acc.posterUrl = firstNonBlank(tm.movie().posterUrl(), tm.movie().thumbUrl());
                if (!hasText(acc.name)) acc.name = tm.movie().name();
                if (acc.totalViews == 0L) acc.totalViews = tm.totalViews();
            }
        }

        List<HighlightMovieItem> mostDiscussed = accByKey.values().stream()
                .filter(a -> a.commentCount > 0 || a.totalViews > 0)
                .sorted(Comparator
                        .comparingLong((MovieHighlightAcc a) -> a.commentCount * 10L + a.ratingVotes * 2L + Math.min(a.totalViews, 5000L))
                        .reversed())
                .limit(5)
                .map(MovieHighlightAcc::toView)
                .toList();

        List<HighlightMovieItem> mostLiked = accByKey.values().stream()
                .filter(a -> a.likeCount > 0 || a.ratingVotes > 0 || a.totalViews > 0)
                .sorted(Comparator
                        .comparingDouble((MovieHighlightAcc a) -> (a.avgRating * a.ratingVotes * 10.0) + a.likeCount * 8.0 + Math.min(a.totalViews, 2000L) * 0.1)
                        .reversed())
                .limit(5)
                .map(MovieHighlightAcc::toView)
                .toList();

        Map<String, GenreAcc> genreScores = new LinkedHashMap<>();
        for (TrackedMovie tm : trackedByKey.values()) {
            MovieSummary m = tm.movie();
            if (m == null || m.categories() == null) continue;
            long weight = Math.max(1L, tm.totalViews());
            for (Taxonomy cat : m.categories()) {
                if (cat == null || !hasText(cat.slug()) || !hasText(cat.name())) continue;
                String slugKey = cat.slug().trim().toLowerCase(Locale.ROOT);
                GenreAcc g = genreScores.computeIfAbsent(slugKey, k -> new GenreAcc(slugKey, cat.name().trim()));
                g.score += weight;
            }
        }
        List<HighlightGenreItem> hotGenres = genreScores.values().stream()
                .sorted(Comparator.comparingLong((GenreAcc g) -> g.score).reversed())
                .limit(5)
                .map(g -> new HighlightGenreItem(g.slug, g.name, g.score))
                .toList();

        return new CommunityHighlightsView(topComments, latestComments, mostDiscussed, mostLiked, hotGenres);
    }

    public synchronized PublicCommentView addComment(CommentInput input, String userId, String shortId,
                                                     String resolvedName, String resolvedColor,
                                                     String clientIp, boolean isShadowbanned) {
        if (input == null) throw new IllegalArgumentException("Thiếu dữ liệu bình luận.");
        String slug = requireSlug(input.slug());
        String provider = cleanProvider(input.provider());
        String text = cleanText(input.text(), 1000, "");
        String gifUrl = requireValidCommunityGifUrl(input.gifUrl());
        String stickerId = requireValidStickerId(input.stickerId());
        if (text.isEmpty() && gifUrl == null && stickerId == null) {
            throw new IllegalArgumentException("Nội dung bình luận không được để trống.");
        }

        String cleanUid = hasText(userId) ? userId.trim() : null;
        AdminUsersService users = adminUsers();
        boolean isMod = users != null && cleanUid != null && users.isUserIdMod(cleanUid);
        boolean isVip = users != null && cleanUid != null && users.isUserIdVipActive(cleanUid);
        if (gifUrl != null && !isMod) {
            throw new ForbiddenRoleException("Chỉ Điều phối viên (Mod) hoặc Quản trị viên mới được gửi ảnh GIF.");
        }
        if (stickerId != null && !isMod && !isVip) {
            throw new ForbiddenRoleException("Tính năng nhãn dán (Sticker) chỉ dành cho tài khoản VIP hoặc Điều phối viên.");
        }

        String normIp = ClientMetaParser.normalizeIp(clientIp);
        String voterKey = resolveCommentVoterKey(cleanUid, normIp);
        String name = hasText(resolvedName) ? cleanText(resolvedName, 40, "Khách")
                : cleanText(input.authorName(), 40, "Khách");
        String color = hasText(resolvedColor) ? cleanText(resolvedColor, 24, "#c9a45c")
                : cleanText(input.authorColor(), 24, "#c9a45c");
        String movieName = cleanText(input.movieName(), 200, slug);

        FilterConfig cfg = state.filterConfig();
        String status = "approved";
        String notice = null;
        if (!isShadowbanned && !text.isEmpty()) {
            if (cfg.autoModeration() && isBlockedByFilter(text, cfg, compiledPatterns)) {
                status = "spam";
                notice = "Bình luận chứa liên kết hoặc từ khóa bị hạn chế và đang chờ kiểm duyệt.";
            } else if (cfg.requireApproval()) {
                status = "pending";
                notice = "Bình luận đã gửi và đang chờ quản trị viên duyệt.";
            }
        }

        String avatarUrl = resolveLiveAvatar(users, cleanUid, null);
        String badge = resolveLiveBadge(users, cleanUid, null);
        String now = Instant.now().toString();
        CommentItem created = new CommentItem(
                UUID.randomUUID().toString(), provider, slug, movieName,
                cleanUid, hasText(shortId) ? shortId.trim() : null,
                name, color, avatarUrl, badge, normIp, text, gifUrl, stickerId,
                status, false, isShadowbanned, null, now, now, Set.of()
        );
        List<CommentItem> next = new ArrayList<>(state.comments().size() + 1);
        next.add(created);
        next.addAll(state.comments());
        persistAndSwap(state.withComments(trimComments(next)));
        return enrichPublicCommentView(
                toPublicCommentView(created, true, notice, avatarUrl, badge, voterKey),
                resolveAuthorMeta(cleanUid, viewerAuth(), socialService()));
    }

    public synchronized void deleteOwnComment(String commentId, String viewerUserId, String clientIp) {
        String id = requireId(commentId, "Thiếu mã bình luận.");
        String normIp = ClientMetaParser.normalizeIp(clientIp);
        CommentItem target = state.comments().stream().filter(c -> c.id().equals(id)).findFirst()
                .orElseThrow(() -> new ResourceNotFoundException("COMMENT_NOT_FOUND", "Không tìm thấy bình luận."));
        if (!isCommentAuthor(target, viewerUserId, normIp)) {
            throw new ForbiddenRoleException("Bạn không có quyền xoá bình luận của người khác.");
        }
        persistAndSwap(state.withComments(state.comments().stream().filter(c -> !c.id().equals(id)).toList()));
    }

    public synchronized List<CommentItem> listAdminComments(String status, String q) {
        String normStatus = status == null ? "" : status.trim().toLowerCase(Locale.ROOT);
        String normQ = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        AdminUsersService users = adminUsers();
        return state.comments().stream()
                .filter(c -> normStatus.isEmpty() || "all".equals(normStatus) || c.status().equals(normStatus))
                .filter(c -> normQ.isEmpty() || c.text().toLowerCase(Locale.ROOT).contains(normQ)
                        || c.authorName().toLowerCase(Locale.ROOT).contains(normQ)
                        || (c.authorShortId() != null && c.authorShortId().toLowerCase(Locale.ROOT).contains(normQ))
                        || c.slug().toLowerCase(Locale.ROOT).contains(normQ)
                        || c.movieName().toLowerCase(Locale.ROOT).contains(normQ)
                        || c.authorIp().toLowerCase(Locale.ROOT).contains(normQ))
                .sorted(publicCommentOrder())
                .map(c -> new CommentItem(
                        c.id(), c.provider(), c.slug(), c.movieName(), c.authorUserId(), c.authorShortId(),
                        c.authorName(), c.authorColor(),
                        resolveLiveAvatar(users, c.authorUserId(), c.authorAvatarUrl()),
                        resolveLiveBadge(users, c.authorUserId(), c.authorBadge()),
                        c.authorIp(), c.text(), c.gifUrl(), c.stickerId(),
                        c.status(), c.pinned(), c.shadowbanned(),
                        c.replyAdminText(), c.createdAt(), c.updatedAt(), c.likedVoterKeys()))
                .toList();
    }

    public synchronized CommentItem patchComment(String id, CommentPatchInput input) {
        String needle = requireId(id, "Thiếu mã bình luận.");
        if (input == null) throw new IllegalArgumentException("Thiếu dữ liệu cập nhật bình luận.");
        List<CommentItem> next = new ArrayList<>(state.comments());
        AdminUsersService users = adminUsers();
        for (int i = 0; i < next.size(); i++) {
            CommentItem cur = next.get(i);
            if (!cur.id().equals(needle)) continue;
            String nextStatus = cur.status();
            if (hasText(input.status())) {
                String cand = input.status().trim().toLowerCase(Locale.ROOT);
                if (!VALID_COMMENT_STATUSES.contains(cand)) {
                    throw new IllegalArgumentException("Trạng thái bình luận không hợp lệ: " + input.status());
                }
                nextStatus = cand;
            }
            boolean nextPinned = input.pinned() != null ? input.pinned() : cur.pinned();
            String nextReply = input.replyAdminText() != null
                    ? (input.replyAdminText().isBlank() ? null : cleanText(input.replyAdminText(), 600, null))
                    : cur.replyAdminText();
            CommentItem updated = new CommentItem(
                    cur.id(), cur.provider(), cur.slug(), cur.movieName(),
                    cur.authorUserId(), cur.authorShortId(), cur.authorName(), cur.authorColor(),
                    resolveLiveAvatar(users, cur.authorUserId(), cur.authorAvatarUrl()),
                    resolveLiveBadge(users, cur.authorUserId(), cur.authorBadge()),
                    cur.authorIp(), cur.text(), cur.gifUrl(), cur.stickerId(),
                    nextStatus, nextPinned, cur.shadowbanned(), nextReply,
                    cur.createdAt(), Instant.now().toString(), cur.likedVoterKeys()
            );
            next.set(i, updated);
            persistAndSwap(state.withComments(List.copyOf(next)));
            return updated;
        }
        throw new ResourceNotFoundException("COMMENT_NOT_FOUND", "Không tìm thấy bình luận.");
    }

    public synchronized boolean deleteComment(String id) {
        if (!hasText(id)) return false;
        List<CommentItem> next = state.comments().stream().filter(c -> !c.id().equals(id.trim())).toList();
        if (next.size() == state.comments().size()) return false;
        persistAndSwap(state.withComments(next));
        return true;
    }

    // ------------------------------------------------------------------ Bao cao loi phim (Error Reports)

    public synchronized ErrorReportItem submitReport(ErrorReportInput input, String reporterShortId,
                                                     String resolvedName, String clientIp) {
        if (input == null) throw new IllegalArgumentException("Thiếu thông tin báo lỗi.");
        String slug = requireSlug(input.slug());
        String provider = cleanProvider(input.provider());
        String description = cleanText(input.description(), 1000, "");
        if (description.isEmpty()) throw new IllegalArgumentException("Vui lòng mô tả lỗi bạn gặp phải.");

        String category = "other";
        if (hasText(input.category())) {
            String cand = input.category().trim().toLowerCase(Locale.ROOT);
            if (!VALID_REPORT_CATEGORIES.contains(cand)) {
                throw new IllegalArgumentException("Loại báo lỗi không hợp lệ: " + input.category());
            }
            category = cand;
        }
        String name = hasText(resolvedName) ? cleanText(resolvedName, 40, "Khách")
                : cleanText(input.reporterName(), 40, "Khách");
        String now = Instant.now().toString();
        ErrorReportItem created = new ErrorReportItem(
                UUID.randomUUID().toString(), provider, slug, cleanText(input.movieName(), 200, slug),
                cleanText(input.episodeName(), 120, ""),
                input.serverIndex() == null ? 0 : Math.max(0, input.serverIndex()),
                category, description, hasText(reporterShortId) ? reporterShortId.trim() : null,
                name, ClientMetaParser.normalizeIp(clientIp), "open", null, now, now
        );
        List<ErrorReportItem> next = new ArrayList<>(state.reports().size() + 1);
        next.add(created);
        next.addAll(state.reports());
        persistAndSwap(state.withReports(trimReports(next)));
        return created;
    }

    public synchronized List<ErrorReportItem> listReports(String status) {
        String normStatus = status == null ? "" : status.trim().toLowerCase(Locale.ROOT);
        return state.reports().stream()
                .filter(r -> normStatus.isEmpty() || "all".equals(normStatus) || r.status().equals(normStatus))
                .toList();
    }

    public synchronized ErrorReportItem patchReport(String id, ReportPatchInput input) {
        String needle = requireId(id, "Thiếu mã báo lỗi.");
        if (input == null) throw new IllegalArgumentException("Thiếu dữ liệu cập nhật báo lỗi.");
        List<ErrorReportItem> next = new ArrayList<>(state.reports());
        for (int i = 0; i < next.size(); i++) {
            ErrorReportItem cur = next.get(i);
            if (!cur.id().equals(needle)) continue;
            String nextStatus = cur.status();
            if (hasText(input.status())) {
                String cand = input.status().trim().toLowerCase(Locale.ROOT);
                if (!VALID_REPORT_STATUSES.contains(cand)) {
                    throw new IllegalArgumentException("Trạng thái báo lỗi không hợp lệ: " + input.status());
                }
                nextStatus = cand;
            }
            String nextNote = input.adminNote() != null
                    ? (input.adminNote().isBlank() ? null : cleanText(input.adminNote(), 600, null))
                    : cur.adminNote();
            ErrorReportItem updated = new ErrorReportItem(
                    cur.id(), cur.provider(), cur.slug(), cur.movieName(), cur.episodeName(), cur.serverIndex(),
                    cur.category(), cur.description(), cur.reporterShortId(), cur.reporterName(), cur.reporterIp(),
                    nextStatus, nextNote, cur.createdAt(), Instant.now().toString()
            );
            next.set(i, updated);
            persistAndSwap(state.withReports(List.copyOf(next)));
            return updated;
        }
        throw new ResourceNotFoundException("REPORT_NOT_FOUND", "Không tìm thấy báo lỗi.");
    }

    public synchronized boolean deleteReport(String id) {
        if (!hasText(id)) return false;
        List<ErrorReportItem> next = state.reports().stream().filter(r -> !r.id().equals(id.trim())).toList();
        if (next.size() == state.reports().size()) return false;
        persistAndSwap(state.withReports(next));
        return true;
    }

    // ------------------------------------------------------------------ Danh gia sao & Khao sat (Ratings & Polls)

    public PublicRatingView getPublicRating(String provider, String slug, String voterKey) {
        String cleanSlug = requireSlug(slug);
        String cleanProv = cleanProvider(provider);
        String key = movieKey(cleanProv, cleanSlug);
        MovieRatingAggregate agg = state.ratings().get(key);
        if (agg == null) {
            return new PublicRatingView(key, cleanProv, cleanSlug, cleanSlug, 0.0, 0L, null);
        }
        Integer myScore = hasText(voterKey) ? agg.voterScores().get(voterKey) : null;
        return new PublicRatingView(agg.key(), agg.provider(), agg.slug(), agg.movieName(),
                agg.avgRating(), agg.totalVotes(), myScore);
    }

    public synchronized PublicRatingView submitRating(RatingInput input, String voterKey) {
        if (input == null || input.score() == null || input.score() < 1 || input.score() > 5) {
            throw new IllegalArgumentException("Điểm đánh giá phải từ 1 đến 5 sao.");
        }
        String slug = requireSlug(input.slug());
        String provider = cleanProvider(input.provider());
        String key = movieKey(provider, slug);
        MovieRatingAggregate prev = state.ratings().get(key);
        String movieName = hasText(input.movieName()) ? cleanText(input.movieName(), 200, slug)
                : (prev != null ? prev.movieName() : slug);
        Map<String, MovieRatingAggregate> ordered = upsertRating(
                state.ratings(), input, voterKey, key, provider, slug, movieName);
        persistAndSwap(state.withRatings(ordered));
        MovieRatingAggregate saved = ordered.get(key);
        return new PublicRatingView(key, provider, slug, movieName,
                saved.avgRating(), saved.totalVotes(), input.score());
    }

    public synchronized List<MovieRatingAggregate> listRatings() {
        return state.ratings().values().stream()
                .sorted(Comparator.comparingLong(MovieRatingAggregate::totalVotes).reversed()
                        .thenComparingDouble(MovieRatingAggregate::avgRating).reversed())
                .toList();
    }

    public synchronized boolean deleteRating(String key) {
        if (!hasText(key)) return false;
        String norm = key.trim().toLowerCase(Locale.ROOT);
        if (!state.ratings().containsKey(norm)) return false;
        Map<String, MovieRatingAggregate> next = new LinkedHashMap<>(state.ratings());
        next.remove(norm);
        persistAndSwap(state.withRatings(Collections.unmodifiableMap(next)));
        return true;
    }

    public List<PublicPollView> listActivePolls(String placement, String voterKey) {
        String norm = placement == null ? "" : placement.trim().toLowerCase(Locale.ROOT);
        return state.polls().stream()
                .filter(PollItem::active)
                .filter(p -> norm.isEmpty() || "all".equals(norm)
                        || "all".equals(p.placement()) || p.placement().equals(norm))
                .map(p -> toPublicPollView(p, voterKey))
                .toList();
    }

    public synchronized PublicPollView votePoll(String pollId, String optionId, String voterKey) {
        String id = requireId(pollId, "Thiếu mã bình chọn.");
        String optId = requireId(optionId, "Thiếu lựa chọn bình chọn.");
        List<PollItem> next = applyPollVote(state.polls(), id, optId, voterKey);
        persistAndSwap(state.withPolls(next));
        PollItem updated = next.stream().filter(p -> p.id().equals(id)).findFirst().orElseThrow();
        return toPublicPollView(updated, voterKey);
    }

    public List<PollItem> listPolls() {
        return state.polls();
    }

    public synchronized PollItem createPoll(CreatePollInput input) {
        PollItem created = buildPoll(input);
        List<PollItem> next = new ArrayList<>(state.polls().size() + 1);
        next.add(created);
        next.addAll(state.polls());
        persistAndSwap(state.withPolls(trimPolls(next)));
        return created;
    }

    public synchronized PollItem togglePoll(String id, Boolean activeOverride) {
        String needle = requireId(id, "Thiếu mã bình chọn.");
        List<PollItem> next = new ArrayList<>(state.polls());
        for (int i = 0; i < next.size(); i++) {
            PollItem cur = next.get(i);
            if (!cur.id().equals(needle)) continue;
            boolean nextActive = activeOverride != null ? activeOverride : !cur.active();
            PollItem updated = new PollItem(cur.id(), cur.question(), cur.placement(), nextActive,
                    cur.options(), cur.totalVotes(), cur.voterKeys(), cur.createdAt());
            next.set(i, updated);
            persistAndSwap(state.withPolls(List.copyOf(next)));
            return updated;
        }
        throw new ResourceNotFoundException("POLL_NOT_FOUND", "Không tìm thấy cuộc bình chọn.");
    }

    public synchronized boolean deletePoll(String id) {
        if (!hasText(id)) return false;
        List<PollItem> next = state.polls().stream().filter(p -> !p.id().equals(id.trim())).toList();
        if (next.size() == state.polls().size()) return false;
        persistAndSwap(state.withPolls(next));
        return true;
    }

    private static String resolveCommentVoterKey(String viewerUserId, String normIp) {
        if (hasText(viewerUserId)) return "usr:" + viewerUserId.trim();
        if (hasText(normIp)) return "ip:" + normIp.trim();
        return null;
    }

    private static String firstNonBlank(String a, String b) {
        if (hasText(a)) return a.trim();
        return hasText(b) ? b.trim() : "";
    }

    private record AuthorMeta(String userId, String handle, CropBox avatarCrop) {
        static final AuthorMeta EMPTY = new AuthorMeta(null, null, null);
    }

    private static PublicCommentView enrichPublicCommentView(PublicCommentView base, AuthorMeta author) {
        AuthorMeta meta = author != null ? author : AuthorMeta.EMPTY;
        return new PublicCommentView(
                base.id(), base.provider(), base.slug(), base.movieName(),
                base.authorShortId(), base.authorName(), base.authorColor(),
                base.authorAvatarUrl(), base.authorBadge(),
                base.text(), base.gifUrl(), base.stickerId(),
                base.status(), base.pinned(), base.replyAdminText(),
                base.createdAt(), base.updatedAt(), base.mine(), base.notice(),
                base.likeCount(), base.likedByMe(),
                meta.userId(), meta.handle(), meta.avatarCrop()
        );
    }

    private static AuthorMeta resolveAuthorMetaCached(String rawUserId,
                                                      ViewerAuthService viewerAuth,
                                                      SocialService social,
                                                      Map<String, AuthorMeta> cache) {
        if (!hasText(rawUserId)) return AuthorMeta.EMPTY;
        return cache.computeIfAbsent(rawUserId.trim(), uid -> resolveAuthorMeta(uid, viewerAuth, social));
    }

    private static AuthorMeta resolveAuthorMeta(String rawUserId,
                                                ViewerAuthService viewerAuth,
                                                SocialService social) {
        if (!hasText(rawUserId)) return AuthorMeta.EMPTY;
        String uid = rawUserId.trim();
        // Chi doc userId/handle/avatarCrop cong khai, khong goi ensureProfile de tranh ghi dia khi doc.
        String handle = null;
        if (social != null) {
            SocialUserSummary summary = social.toUserSummaryById(uid);
            if (summary != null && hasText(summary.handle())) {
                handle = summary.handle().trim();
            }
        }
        CropBox avatarCrop = null;
        if (viewerAuth != null) {
            ViewerAccount acc = viewerAuth.findAccountById(uid);
            if (acc != null) {
                avatarCrop = acc.resolvedAvatarCrop();
            }
        }
        return new AuthorMeta(uid, handle, avatarCrop);
    }

    private static HighlightCommentItem toHighlightComment(CommentItem c,
                                                             AdminUsersService users,
                                                             Map<String, TrackedMovie> trackedByKey,
                                                             AuthorMeta author) {
        TrackedMovie tm = trackedByKey.get(movieKey(c.provider(), c.slug()));
        String posterUrl = (tm != null && tm.movie() != null)
                ? firstNonBlank(tm.movie().posterUrl(), tm.movie().thumbUrl())
                : "";
        String movieName = hasText(c.movieName()) ? c.movieName()
                : (tm != null && tm.movie() != null && hasText(tm.movie().name()) ? tm.movie().name() : c.slug());
        int likes = c.likedVoterKeys() == null ? 0 : c.likedVoterKeys().size();
        AuthorMeta meta = author != null ? author : AuthorMeta.EMPTY;
        return new HighlightCommentItem(
                c.id(),
                c.provider(),
                c.slug(),
                movieName,
                c.authorName(),
                c.authorColor(),
                resolveLiveAvatar(users, c.authorUserId(), c.authorAvatarUrl()),
                resolveLiveBadge(users, c.authorUserId(), c.authorBadge()),
                c.text(),
                likes,
                c.createdAt(),
                posterUrl,
                meta.userId(),
                meta.handle(),
                meta.avatarCrop()
        );
    }

    private static final class MovieHighlightAcc {
        final String provider;
        final String slug;
        String name;
        String posterUrl = "";
        long commentCount;
        long likeCount;
        long ratingVotes;
        double avgRating;
        long totalViews;

        MovieHighlightAcc(String provider, String slug, String name) {
            this.provider = provider;
            this.slug = slug;
            this.name = name == null ? "" : name;
        }

        HighlightMovieItem toView() {
            return new HighlightMovieItem(
                    provider, slug, hasText(name) ? name : slug, posterUrl,
                    commentCount, likeCount, avgRating, totalViews
            );
        }
    }

    private static final class GenreAcc {
        final String slug;
        final String name;
        long score;

        GenreAcc(String slug, String name) {
            this.slug = slug;
            this.name = name;
        }
    }

    private AdminUsersService adminUsers() {
        return adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
    }

    private ViewerAuthService viewerAuth() {
        return viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
    }

    private SocialService socialService() {
        return socialServiceProvider != null ? socialServiceProvider.getIfAvailable() : null;
    }

    private static String resolveLiveBadge(AdminUsersService users, String userId, String fallback) {
        if (users != null && hasText(userId)) {
            return cleanBadgeOrNull(users.resolveCommunityBadgeByUserId(userId.trim()));
        }
        return fallback;
    }

    private static String resolveLiveAvatar(AdminUsersService users, String userId, String fallback) {
        if (users != null && hasText(userId)) {
            return cleanAvatarUrlOrNull(users.resolveAvatarUrlByUserId(userId.trim()));
        }
        return fallback;
    }

    private static String requireSlug(String slug) {
        if (!hasText(slug)) throw new IllegalArgumentException("Thiếu mã phim (slug).");
        return cleanSlug(slug);
    }

    private static String requireId(String id, String msg) {
        if (!hasText(id)) throw new IllegalArgumentException(msg);
        return id.trim();
    }

    public synchronized void reloadFromDisk() {
        PersistedCommunityState raw = store.loadRawOrNull();
        PersistedCommunityState loaded = raw == null ? PersistedCommunityState.defaults() : raw.normalized();
        this.state = loaded;
        this.compiledPatterns = compileQuietly(loaded.filterConfig().regexPatterns());
        if (raw != null) {
            store.deleteUnreferencedCommunityMedia(raw, loaded);
        }
        store.sweepOrphanedCommunityMedia(loaded, TimeUnit.HOURS.toMillis(2));
    }

    private void persistAndSwap(PersistedCommunityState next) {
        PersistedCommunityState previous = this.state;
        try {
            store.writeToDisk(next);
            this.state = next;
            store.deleteUnreferencedCommunityMedia(previous, next);
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được dữ liệu cộng đồng xuống ổ đĩa.", ex);
        }
    }
}
