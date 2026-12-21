package com.rapphim.warehouse.service.admin;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfig;
import com.rapphim.warehouse.service.admin.CommunityModels.AnnouncementCreateInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatInput;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatMessage;
import com.rapphim.warehouse.service.admin.CommunityModels.CommunityChatPatchInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumOverview;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopic;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopicCreateInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopicPatchInput;
import com.rapphim.warehouse.service.admin.CommunityModels.ForumTopicView;
import com.rapphim.warehouse.service.admin.CommunityModels.GlobalAnnouncement;
import com.rapphim.warehouse.service.admin.CommunityModels.PersistedCommunityState;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

import static com.rapphim.warehouse.service.admin.CommunityModels.*;
import static com.rapphim.warehouse.service.admin.CommunityStore.*;

/**
 * Quan ly Dien dan thao luan, Phong chat cong dong real-time (tu xoa sau 7 ngay),
 * Thong bao tong va kenh SSE su kien cong dong.
 */
@Service
public class CommunityForumService {

    private static final Logger log = LoggerFactory.getLogger(CommunityForumService.class);
    private static final long SSE_TIMEOUT_MS = TimeUnit.MINUTES.toMillis(10);
    private static final long HEARTBEAT_INTERVAL_SEC = 25L;
    private static final int MAX_SUBSCRIBERS = 1000;
    private static final long DEFAULT_CHAT_COOLDOWN_MS = 1200L;

    public static class ChatRateLimitException extends IllegalStateException {
        public ChatRateLimitException(String message) {
            super(message);
        }
    }

    private record Subscriber(SseEmitter emitter, String viewerUserId) {}

    private record DanmakuSubscriber(SseEmitter emitter, String provider, String slug) {}

    private final AdminCommunityService adminCommunity;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdminRoomsService> adminRoomsProvider;
    private final CopyOnWriteArrayList<Subscriber> subscribers = new CopyOnWriteArrayList<>();
    private final CopyOnWriteArrayList<DanmakuSubscriber> danmakuSubscribers = new CopyOnWriteArrayList<>();
    // Gioi han kich thuoc + TTL de khong tich luy userId vo han trong JVM heap
    private final Cache<String, Long> lastChatByUser = Caffeine.newBuilder()
            .maximumSize(20_000)
            .expireAfterWrite(Duration.ofMinutes(15))
            .build();
    private final ScheduledExecutorService scheduler;
    private volatile long cooldownOverrideMs = -1L;

    @Autowired
    public CommunityForumService(AdminCommunityService adminCommunity,
                                 ObjectProvider<AdminUsersService> adminUsersProvider,
                                 ObjectProvider<AdminRoomsService> adminRoomsProvider) {
        this.adminCommunity = adminCommunity;
        this.adminUsersProvider = adminUsersProvider;
        this.adminRoomsProvider = adminRoomsProvider;
        this.scheduler = Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "community-forum-sse");
            t.setDaemon(true);
            return t;
        });
        this.scheduler.scheduleAtFixedRate(
                this::sendHeartbeatPing, HEARTBEAT_INTERVAL_SEC, HEARTBEAT_INTERVAL_SEC, TimeUnit.SECONDS);
    }

    @PreDestroy
    public void shutdown() {
        scheduler.shutdownNow();
        for (Subscriber sub : subscribers) {
            completeQuietly(sub.emitter());
        }
        subscribers.clear();
        for (DanmakuSubscriber sub : danmakuSubscribers) {
            completeQuietly(sub.emitter());
        }
        danmakuSubscribers.clear();
    }

    public void reloadFromDisk() {
        adminCommunity.reloadFromDisk();
    }

    void setCooldownOverrideMs(long ms) {
        this.cooldownOverrideMs = ms;
    }

    // ------------------------------------------------------------------ Overview & SSE

    public ForumOverview getOverview(String viewerUserId) {
        return getOverview(viewerUserId, null);
    }

    public ForumOverview getOverview(String viewerUserId, String sortOrPeriod) {
        pruneIfAnyExpired();
        PersistedCommunityState cur = adminCommunity.currentState();
        AdminUsersService users = adminUsers();
        List<GlobalAnnouncement> announcements = cur.announcements().stream()
                .map(a -> enrichAnnouncement(a, users))
                .toList();
        Instant periodCutoff = resolvePeriodCutoff(sortOrPeriod);
        List<ForumTopicView> topics = (periodCutoff != null
                ? cur.topics().stream()
                        .filter(t -> {
                            Instant act = topicActivityInstant(t);
                            return act != null && !act.isBefore(periodCutoff);
                        })
                        .sorted(forumTopicTopOrder())
                : cur.topics().stream())
                .map(t -> toTopicView(t, users, viewerUserId))
                .toList();
        List<CommunityChatMessage> lobby = cur.chatMessages().stream()
                .filter(m -> m.topicId() == null)
                .filter(m -> visibleToViewer(m, viewerUserId))
                .sorted(chatChronologicalOrder())
                .map(m -> enrichChatMessage(m, users))
                .toList();
        return new ForumOverview(announcements, topics, lobby, CHAT_RETENTION_DAYS, cur.danmakuEnabled());
    }

    public SseEmitter subscribe(String viewerUserId) {
        if (subscribers.size() >= MAX_SUBSCRIBERS) {
            throw new IllegalStateException("Kênh cộng đồng đang quá tải kết nối, vui lòng thử lại sau.");
        }
        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        Subscriber sub = new Subscriber(emitter, hasText(viewerUserId) ? viewerUserId.trim() : null);
        subscribers.add(sub);

        AtomicBoolean cleaned = new AtomicBoolean(false);
        Runnable cleanup = () -> {
            if (cleaned.compareAndSet(false, true)) {
                subscribers.remove(sub);
            }
        };
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            completeQuietly(emitter);
            cleanup.run();
        });
        emitter.onError(ex -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("snapshot")
                    .data(getOverview(sub.viewerUserId()), MediaType.APPLICATION_JSON));
        } catch (IOException | IllegalStateException ex) {
            cleanup.run();
            emitter.completeWithError(ex);
        }
        return emitter;
    }

    // ------------------------------------------------------------------ Dien dan (Topics)

    public ForumTopicView createTopic(ForumTopicCreateInput input, String userId, String shortId,
                                      String resolvedName, String resolvedColor) {
        return createTopic(input, userId, shortId, resolvedName, resolvedColor, false);
    }

    public ForumTopicView createTopic(ForumTopicCreateInput input, String userId, String shortId,
                                      String resolvedName, String resolvedColor, boolean isAdminAuthorized) {
        if (!hasText(userId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập để tạo chủ đề diễn đàn.");
        }
        if (input == null) {
            throw new IllegalArgumentException("Thiếu dữ liệu tạo chủ đề.");
        }
        String rawTitle = cleanText(input.title(), MAX_TOPIC_TITLE_LEN, "");
        String rawContent = cleanText(input.content(), MAX_TOPIC_CONTENT_LEN, "");
        if (rawTitle.isEmpty()) throw new IllegalArgumentException("Tiêu đề chủ đề không được để trống.");
        if (rawContent.isEmpty()) throw new IllegalArgumentException("Nội dung chủ đề không được để trống.");

        String cleanTitle = adminCommunity.filterChatOrNull(rawTitle, true);
        String cleanContent = adminCommunity.filterChatOrNull(rawContent, true);
        if (cleanTitle == null || cleanContent == null) {
            throw new IllegalArgumentException("Nội dung chủ đề chứa từ khóa hoặc liên kết không an toàn.");
        }

        String uid = userId.trim();
        boolean isMod = isAdminAuthorized || isUserMod(uid);
        AdminUsersService users = adminUsers();
        String badge = resolveLiveBadge(users, uid, null);
        String avatar = resolveLiveAvatar(users, uid, null);
        String now = Instant.now().toString();
        ForumTopic created = new ForumTopic(
                UUID.randomUUID().toString(),
                cleanTitle,
                cleanContent,
                uid,
                hasText(shortId) ? shortId.trim() : null,
                cleanText(resolvedName, 40, "Thành viên"),
                cleanText(resolvedColor, 24, "#c9a45c"),
                avatar,
                badge,
                false,
                false,
                0,
                now,
                now,
                List.of()
        );
        adminCommunity.mutateState(cur -> {
            if (!isMod && cur.topics().stream().anyMatch(t -> Objects.equals(uid, t.authorUserId()))) {
                throw new IllegalArgumentException(
                        "Mỗi tài khoản chỉ được tạo tối đa 1 chủ đề. Hãy xoá chủ đề cũ trước khi tạo mới.");
            }
            List<ForumTopic> next = new ArrayList<>(cur.topics().size() + 1);
            next.add(created);
            next.addAll(cur.topics());
            return cur.withTopics(trimTopics(next));
        });
        broadcast("topic_created", toTopicView(created, users, null));
        return toTopicView(created, users, uid);
    }

    public ForumTopicView updateTopic(String topicId, ForumTopicPatchInput input,
                                      String viewerUserId, boolean isAdminAuthorized) {
        String id = requireId(topicId, "Thiếu mã chủ đề.");
        if (input == null) throw new IllegalArgumentException("Thiếu dữ liệu cập nhật chủ đề.");
        boolean isMod = isAdminAuthorized || isUserMod(viewerUserId);
        if (!isMod && !hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập để chỉnh sửa chủ đề.");
        }

        final ForumTopic[] holder = new ForumTopic[1];
        AdminUsersService users = adminUsers();
        adminCommunity.mutateState(cur -> {
            List<ForumTopic> next = new ArrayList<>(cur.topics());
            for (int i = 0; i < next.size(); i++) {
                ForumTopic t = next.get(i);
                if (!t.id().equals(id)) continue;
                boolean isAuthor = hasText(viewerUserId) && Objects.equals(t.authorUserId(), viewerUserId.trim());
                if (!isMod && !isAuthor) {
                    throw new ForbiddenRoleException("Bạn không có quyền chỉnh sửa chủ đề này.");
                }
                if (!isMod && (input.pinned() != null || input.locked() != null)) {
                    throw new ForbiddenRoleException("Chỉ quản trị viên hoặc Điều phối viên mới được ghim hoặc khoá chủ đề.");
                }
                if (!isMod && t.locked()) {
                    throw new ForbiddenRoleException("Chủ đề đã bị khoá và không thể chỉnh sửa.");
                }

                String nextTitle = t.title();
                if (input.title() != null) {
                    String cand = cleanText(input.title(), MAX_TOPIC_TITLE_LEN, "");
                    if (cand.isEmpty()) throw new IllegalArgumentException("Tiêu đề chủ đề không được để trống.");
                    String filtered = adminCommunity.filterChatOrNull(cand, true);
                    if (filtered == null) throw new IllegalArgumentException("Tiêu đề chứa từ khóa không được phép.");
                    nextTitle = filtered;
                }
                String nextContent = t.content();
                if (input.content() != null) {
                    String cand = cleanText(input.content(), MAX_TOPIC_CONTENT_LEN, "");
                    if (cand.isEmpty()) throw new IllegalArgumentException("Nội dung chủ đề không được để trống.");
                    String filtered = adminCommunity.filterChatOrNull(cand, true);
                    if (filtered == null) throw new IllegalArgumentException("Nội dung chứa từ khóa không được phép.");
                    nextContent = filtered;
                }
                boolean nextPinned = input.pinned() != null ? input.pinned() : t.pinned();
                boolean nextLocked = input.locked() != null ? input.locked() : t.locked();
                ForumTopic updated = new ForumTopic(
                        t.id(), nextTitle, nextContent, t.authorUserId(), t.authorShortId(),
                        t.authorName(), t.authorColor(),
                        resolveLiveAvatar(users, t.authorUserId(), t.authorAvatarUrl()),
                        resolveLiveBadge(users, t.authorUserId(), t.authorBadge()),
                        nextPinned, nextLocked, t.replyCount(), t.createdAt(), Instant.now().toString(),
                        t.likedByUserIds()
                );
                next.set(i, updated);
                holder[0] = updated;
                return cur.withTopics(trimTopics(next));
            }
            throw new ResourceNotFoundException("TOPIC_NOT_FOUND", "Không tìm thấy chủ đề diễn đàn.");
        });

        broadcast("topic_updated", toTopicView(holder[0], users, null));
        return toTopicView(holder[0], users, viewerUserId);
    }

    public ForumTopicView toggleTopicLike(String topicId, String userId) {
        String id = requireId(topicId, "Thiếu mã chủ đề.");
        if (!hasText(userId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập để thích chủ đề diễn đàn.");
        }
        String uid = userId.trim();
        final ForumTopic[] holder = new ForumTopic[1];
        final boolean[] likedHolder = new boolean[1];
        AdminUsersService users = adminUsers();
        adminCommunity.mutateState(cur -> {
            List<ForumTopic> next = new ArrayList<>(cur.topics());
            for (int i = 0; i < next.size(); i++) {
                ForumTopic t = next.get(i);
                if (!t.id().equals(id)) continue;
                Set<String> likes = new LinkedHashSet<>(t.likedByUserIds());
                boolean nowLiked;
                if (likes.contains(uid)) {
                    likes.remove(uid);
                    nowLiked = false;
                } else {
                    likes.add(uid);
                    nowLiked = true;
                }
                ForumTopic updated = t.withLikes(List.copyOf(likes));
                next.set(i, updated);
                holder[0] = updated;
                likedHolder[0] = nowLiked;
                return cur.withTopics(next);
            }
            throw new ResourceNotFoundException("TOPIC_NOT_FOUND", "Không tìm thấy chủ đề diễn đàn.");
        });

        ForumTopic updated = holder[0];
        Map<String, Object> ssePayload = new LinkedHashMap<>();
        ssePayload.put("id", updated.id());
        ssePayload.put("likesCount", updated.likesCount());
        ssePayload.put("viewerHasLiked", likedHolder[0]);
        ssePayload.put("actorUserId", uid);
        if (hasText(updated.authorUserId())) {
            ssePayload.put("authorUserId", updated.authorUserId());
        }
        broadcast("topic_liked", ssePayload);
        return toTopicView(updated, users, uid);
    }

    public void deleteTopic(String topicId, String viewerUserId, boolean isAdminAuthorized) {
        String id = requireId(topicId, "Thiếu mã chủ đề.");
        boolean isMod = isAdminAuthorized || isUserMod(viewerUserId);
        if (!isMod && !hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập để xoá chủ đề.");
        }
        adminCommunity.mutateState(cur -> {
            ForumTopic target = cur.topics().stream()
                    .filter(t -> t.id().equals(id))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("TOPIC_NOT_FOUND", "Không tìm thấy chủ đề diễn đàn."));
            boolean isAuthor = hasText(viewerUserId) && Objects.equals(target.authorUserId(), viewerUserId.trim());
            if (!isMod && !isAuthor) {
                throw new ForbiddenRoleException("Bạn không có quyền xoá chủ đề này.");
            }
            List<ForumTopic> nextTopics = cur.topics().stream().filter(t -> !t.id().equals(id)).toList();
            List<CommunityChatMessage> nextMsgs = cur.chatMessages().stream()
                    .filter(m -> !id.equals(m.topicId()))
                    .toList();
            return cur.withTopics(nextTopics).withChatMessages(nextMsgs);
        });
        broadcast("topic_deleted", Map.of("id", id));
    }

    // ------------------------------------------------------------------ Phong chat cong dong (7 ngay)

    public List<CommunityChatMessage> listChatMessages(String topicId, String viewerUserId) {
        pruneIfAnyExpired();
        String cleanTopicId = hasText(topicId) ? topicId.trim() : null;
        PersistedCommunityState cur = adminCommunity.currentState();
        if (cleanTopicId != null && cur.topics().stream().noneMatch(t -> t.id().equals(cleanTopicId))) {
            throw new ResourceNotFoundException("TOPIC_NOT_FOUND", "Không tìm thấy chủ đề diễn đàn.");
        }
        AdminUsersService users = adminUsers();
        return cur.chatMessages().stream()
                .filter(m -> Objects.equals(cleanTopicId, m.topicId()))
                .filter(m -> visibleToViewer(m, viewerUserId))
                .sorted(chatChronologicalOrder())
                .map(m -> enrichChatMessage(m, users))
                .toList();
    }

    public CommunityChatMessage postChatMessage(CommunityChatInput input, String userId, String shortId,
                                                String resolvedName, String resolvedColor,
                                                boolean isShadowbanned, boolean isAdminAuthorized) {
        if (!hasText(userId) && !isAdminAuthorized) {
            throw new UnauthorizedException("Vui lòng đăng nhập để nhắn tin trong cộng đồng.");
        }
        if (input == null) throw new IllegalArgumentException("Thiếu dữ liệu tin nhắn.");
        String rawText = cleanText(input.text(), MAX_COMMUNITY_CHAT_LEN, "");
        String gifUrl = requireValidCommunityGifUrl(input.gifUrl());
        String stickerId = requireValidStickerId(input.stickerId());
        if (rawText.isEmpty() && gifUrl == null && stickerId == null) {
            throw new IllegalArgumentException("Nội dung tin nhắn không được để trống.");
        }

        String uid = hasText(userId) ? userId.trim() : "admin";
        boolean isMod = isAdminAuthorized || isUserMod(uid);
        boolean isVip = isUserVipActive(uid);
        if (gifUrl != null && !isMod) {
            throw new ForbiddenRoleException("Chỉ Điều phối viên (Mod) hoặc Quản trị viên mới được gửi ảnh GIF.");
        }
        if (stickerId != null && !isMod && !isVip) {
            throw new ForbiddenRoleException("Tính năng nhãn dán (Sticker) chỉ dành cho tài khoản VIP hoặc Điều phối viên.");
        }

        long nowMs = System.currentTimeMillis();
        long cooldownMs = effectiveCooldownMs();
        if (!isMod && cooldownMs > 0) {
            Long prev = lastChatByUser.getIfPresent(uid);
            if (prev != null && (nowMs - prev) < cooldownMs) {
                throw new ChatRateLimitException("Bạn gửi tin nhắn quá nhanh, vui lòng chờ giây lát.");
            }
        }

        String filtered = "";
        if (!rawText.isEmpty()) {
            filtered = adminCommunity.filterChatOrNull(rawText, true);
            if (filtered == null) {
                throw new IllegalArgumentException("Tin nhắn chứa từ khóa hoặc liên kết không an toàn.");
            }
        }

        String cleanTopicId = hasText(input.topicId()) ? input.topicId().trim() : null;
        AdminUsersService users = adminUsers();
        String badge = isAdminAuthorized && !hasText(userId) ? "mod" : resolveLiveBadge(users, uid, null);
        String avatar = hasText(userId) ? resolveLiveAvatar(users, uid, null) : null;
        String nowIso = Instant.now().toString();
        CommunityChatMessage created = new CommunityChatMessage(
                UUID.randomUUID().toString(),
                cleanTopicId,
                hasText(userId) ? uid : null,
                hasText(shortId) ? shortId.trim() : null,
                cleanText(resolvedName, 40, isAdminAuthorized ? "Quản trị viên" : "Thành viên"),
                cleanText(resolvedColor, 24, "#c9a45c"),
                avatar,
                badge,
                filtered,
                gifUrl,
                stickerId,
                false,
                isShadowbanned,
                nowIso,
                nowIso
        );

        final ForumTopic[] updatedTopicHolder = new ForumTopic[1];
        adminCommunity.mutateState(cur -> {
            List<ForumTopic> nextTopics = cur.topics();
            if (cleanTopicId != null) {
                List<ForumTopic> mutableTopics = new ArrayList<>(cur.topics());
                boolean found = false;
                for (int i = 0; i < mutableTopics.size(); i++) {
                    ForumTopic t = mutableTopics.get(i);
                    if (!t.id().equals(cleanTopicId)) continue;
                    found = true;
                    if (t.locked() && !isMod) {
                        throw new ForbiddenRoleException("Chủ đề này đã bị khoá bình luận.");
                    }
                    int count = (int) cur.chatMessages().stream()
                            .filter(m -> cleanTopicId.equals(m.topicId()) && !isChatExpired(m, chatCutoffInstant()))
                            .count() + 1;
                    ForumTopic updatedTopic = new ForumTopic(
                            t.id(), t.title(), t.content(), t.authorUserId(), t.authorShortId(),
                            t.authorName(), t.authorColor(), t.authorAvatarUrl(), t.authorBadge(),
                            t.pinned(), t.locked(), count, t.createdAt(), nowIso, t.likedByUserIds()
                    );
                    mutableTopics.set(i, updatedTopic);
                    updatedTopicHolder[0] = updatedTopic;
                    break;
                }
                if (!found) {
                    throw new ResourceNotFoundException("TOPIC_NOT_FOUND", "Không tìm thấy chủ đề diễn đàn.");
                }
                nextTopics = trimTopics(mutableTopics);
            }
            List<CommunityChatMessage> nextMsgs = new ArrayList<>(cur.chatMessages().size() + 1);
            nextMsgs.addAll(cur.chatMessages());
            nextMsgs.add(created);
            return cur.withTopics(nextTopics).withChatMessages(nextMsgs);
        });

        lastChatByUser.put(uid, nowMs);
        if (!isShadowbanned) {
            broadcast("chat_message", created);
            if (updatedTopicHolder[0] != null) {
                broadcast("topic_updated", toTopicView(updatedTopicHolder[0], users, null));
            }
        }
        return created;
    }

    public CommunityChatMessage editChatMessage(String messageId, CommunityChatPatchInput input,
                                                String viewerUserId, boolean isAdminAuthorized) {
        String id = requireId(messageId, "Thiếu mã tin nhắn.");
        boolean isMod = isAdminAuthorized || isUserMod(viewerUserId);
        if (!isMod) {
            throw new ForbiddenRoleException("Chỉ quản trị viên hoặc Điều phối viên mới được sửa tin nhắn cộng đồng.");
        }
        if (input == null) throw new IllegalArgumentException("Thiếu nội dung tin nhắn mới.");
        String rawText = cleanText(input.text(), MAX_COMMUNITY_CHAT_LEN, "");
        if (rawText.isEmpty()) throw new IllegalArgumentException("Nội dung tin nhắn không được để trống.");
        String filtered = adminCommunity.filterChatOrNull(rawText, true);
        if (filtered == null) {
            throw new IllegalArgumentException("Tin nhắn chứa từ khóa hoặc liên kết không an toàn.");
        }

        final CommunityChatMessage[] holder = new CommunityChatMessage[1];
        AdminUsersService users = adminUsers();
        adminCommunity.mutateState(cur -> {
            List<CommunityChatMessage> next = new ArrayList<>(cur.chatMessages());
            for (int i = 0; i < next.size(); i++) {
                CommunityChatMessage m = next.get(i);
                if (!m.id().equals(id)) continue;
                CommunityChatMessage updated = new CommunityChatMessage(
                        m.id(), m.topicId(), m.authorUserId(), m.authorShortId(), m.authorName(), m.authorColor(),
                        resolveLiveAvatar(users, m.authorUserId(), m.authorAvatarUrl()),
                        resolveLiveBadge(users, m.authorUserId(), m.authorBadge()),
                        filtered, m.gifUrl(), m.stickerId(), true, m.shadowbanned(), m.createdAt(), Instant.now().toString()
                );
                next.set(i, updated);
                holder[0] = updated;
                return cur.withChatMessages(next);
            }
            throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn.");
        });
        broadcast("chat_edited", holder[0]);
        return holder[0];
    }

    public void deleteChatMessage(String messageId, String viewerUserId, boolean isAdminAuthorized) {
        String id = requireId(messageId, "Thiếu mã tin nhắn.");
        boolean isMod = isAdminAuthorized || isUserMod(viewerUserId);
        if (!isMod && !hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập để xoá tin nhắn.");
        }
        final String[] topicIdHolder = new String[1];
        adminCommunity.mutateState(cur -> {
            CommunityChatMessage target = cur.chatMessages().stream()
                    .filter(m -> m.id().equals(id))
                    .findFirst()
                    .orElseThrow(() -> new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn."));
            boolean isAuthor = hasText(viewerUserId) && Objects.equals(target.authorUserId(), viewerUserId.trim());
            if (!isMod && !isAuthor) {
                throw new ForbiddenRoleException("Bạn không có quyền xoá tin nhắn của người khác.");
            }
            topicIdHolder[0] = target.topicId();
            List<CommunityChatMessage> nextMsgs = cur.chatMessages().stream().filter(m -> !m.id().equals(id)).toList();
            List<ForumTopic> nextTopics = recountTopicReplies(cur.topics(), nextMsgs, target.topicId());
            return cur.withTopics(nextTopics).withChatMessages(nextMsgs);
        });
        broadcast("chat_deleted", Map.of("id", id, "topicId", topicIdHolder[0] != null ? topicIdHolder[0] : ""));
    }

    public int clearChatMessages(String topicId, String viewerUserId, boolean isAdminAuthorized) {
        boolean isMod = isAdminAuthorized || isUserMod(viewerUserId);
        if (!isMod) {
            throw new ForbiddenRoleException("Chỉ quản trị viên hoặc Điều phối viên mới được xoá sạch lịch sử chat.");
        }
        String cleanTopicId = hasText(topicId) ? topicId.trim() : null;
        AtomicInteger removedCount = new AtomicInteger();
        adminCommunity.mutateState(cur -> {
            List<CommunityChatMessage> nextMsgs = new ArrayList<>(cur.chatMessages().size());
            for (CommunityChatMessage m : cur.chatMessages()) {
                if (Objects.equals(cleanTopicId, m.topicId())) {
                    removedCount.incrementAndGet();
                } else {
                    nextMsgs.add(m);
                }
            }
            List<ForumTopic> nextTopics = recountTopicReplies(cur.topics(), nextMsgs, cleanTopicId);
            return cur.withTopics(nextTopics).withChatMessages(nextMsgs);
        });
        broadcast("chat_cleared", Map.of("topicId", cleanTopicId != null ? cleanTopicId : ""));
        return removedCount.get();
    }

    /** Xoa toan bo tin nhan chat cong dong cu hon 7 ngay va cap nhat replyCount dien dan. */
    public int pruneExpiredMessages() {
        return pruneExpiredMessages(Instant.now());
    }

    public int pruneExpiredMessages(Instant referenceNow) {
        Instant now = referenceNow != null ? referenceNow : Instant.now();
        Instant cutoff = now.minus(CHAT_RETENTION_DAYS, java.time.temporal.ChronoUnit.DAYS);
        PersistedCommunityState snapshot = adminCommunity.currentState();
        long expiredCount = snapshot.chatMessages().stream().filter(m -> isChatExpired(m, cutoff)).count();
        if (expiredCount == 0) {
            return 0;
        }
        AtomicInteger removed = new AtomicInteger();
        adminCommunity.mutateState(cur -> {
            List<CommunityChatMessage> active = new ArrayList<>();
            for (CommunityChatMessage m : cur.chatMessages()) {
                if (isChatExpired(m, cutoff)) {
                    removed.incrementAndGet();
                } else {
                    active.add(m);
                }
            }
            if (removed.get() == 0) return cur;
            List<ForumTopic> updatedTopics = recountAllTopicReplies(cur.topics(), active);
            return cur.withTopics(updatedTopics).withChatMessages(active);
        });
        return removed.get();
    }

    public int pruneExpiredChatMessages() {
        return pruneExpiredMessages();
    }

    // ------------------------------------------------------------------ Thong bao tong (Announcements)

    public List<GlobalAnnouncement> listAnnouncements() {
        AdminUsersService users = adminUsers();
        return adminCommunity.currentState().announcements().stream()
                .map(a -> enrichAnnouncement(a, users))
                .toList();
    }

    public GlobalAnnouncement createAnnouncement(AnnouncementCreateInput input,
                                                 String actorUserId, String actorShortId,
                                                 String actorName, boolean isAdminAuthorized) {
        boolean isMod = isAdminAuthorized || isUserMod(actorUserId);
        if (!isMod) {
            if (!hasText(actorUserId) && !isAdminAuthorized) {
                throw new UnauthorizedException("Vui lòng đăng nhập tài khoản Điều phối viên hoặc Quản trị viên.");
            }
            throw new ForbiddenRoleException("Chỉ Điều phối viên hoặc Quản trị viên mới được đăng thông báo tổng.");
        }
        if (input == null) throw new IllegalArgumentException("Thiếu nội dung thông báo tổng.");
        String rawBody = hasText(input.content()) ? input.content() : input.message();
        String content = cleanText(rawBody, MAX_ANNOUNCEMENT_CONTENT_LEN, "");
        if (content.isEmpty()) throw new IllegalArgumentException("Nội dung thông báo tổng không được để trống.");
        String title = cleanText(input.title(), MAX_ANNOUNCEMENT_TITLE_LEN, "Thông báo chung");
        String severity = normalizeChoice(input.severity(), VALID_ANNOUNCEMENT_SEVERITIES, "info");
        boolean pinned = input.pinned() == null || input.pinned();

        AdminUsersService users = adminUsers();
        String avatar = hasText(actorUserId) ? resolveLiveAvatar(users, actorUserId.trim(), null) : null;
        String now = Instant.now().toString();
        GlobalAnnouncement created = new GlobalAnnouncement(
                UUID.randomUUID().toString(),
                title,
                content,
                severity,
                hasText(actorUserId) ? actorUserId.trim() : null,
                hasText(actorShortId) ? actorShortId.trim() : null,
                cleanText(actorName, 40, "Điều phối viên"),
                avatar,
                "mod",
                pinned,
                now,
                now
        );
        adminCommunity.mutateState(cur -> {
            List<GlobalAnnouncement> next = new ArrayList<>(cur.announcements().size() + 1);
            next.add(created);
            next.addAll(cur.announcements());
            return cur.withAnnouncements(trimAnnouncements(next));
        });
        broadcast("announcement_created", created);
        return created;
    }

    public void deleteAnnouncement(String id, String actorUserId, boolean isAdminAuthorized) {
        String needle = requireId(id, "Thiếu mã thông báo tổng.");
        boolean isMod = isAdminAuthorized || isUserMod(actorUserId);
        if (!isMod) {
            if (!hasText(actorUserId) && !isAdminAuthorized) {
                throw new UnauthorizedException("Vui lòng đăng nhập tài khoản Điều phối viên hoặc Quản trị viên.");
            }
            throw new ForbiddenRoleException("Chỉ Điều phối viên hoặc Quản trị viên mới được xoá thông báo tổng.");
        }
        adminCommunity.mutateState(cur -> {
            List<GlobalAnnouncement> next = cur.announcements().stream()
                    .filter(a -> !a.id().equals(needle))
                    .toList();
            if (next.size() == cur.announcements().size()) {
                throw new ResourceNotFoundException("ANNOUNCEMENT_NOT_FOUND", "Không tìm thấy thông báo tổng.");
            }
            return cur.withAnnouncements(next);
        });
        broadcast("announcement_deleted", Map.of("id", needle));
    }

    // ------------------------------------------------------------------ Danmaku trang xem phim cong khai (Scope B)

    /** Dang ky kenh SSE nhan Danmaku cho trang /xem-phim (tach biet hoan toan voi WatchRoom). */
    public SseEmitter subscribeDanmaku(String rawProvider, String rawSlug) {
        if (!hasText(rawSlug)) {
            throw new IllegalArgumentException("Thiếu mã phim (slug).");
        }
        if (danmakuSubscribers.size() >= MAX_SUBSCRIBERS) {
            throw new IllegalStateException("Kênh Danmaku đang quá tải kết nối, vui lòng thử lại sau.");
        }
        String provider = cleanProvider(rawProvider);
        String slug = cleanSlug(rawSlug);

        SseEmitter emitter = new SseEmitter(SSE_TIMEOUT_MS);
        DanmakuSubscriber sub = new DanmakuSubscriber(emitter, provider, slug);
        danmakuSubscribers.add(sub);

        AtomicBoolean cleaned = new AtomicBoolean(false);
        Runnable cleanup = () -> {
            if (cleaned.compareAndSet(false, true)) {
                danmakuSubscribers.remove(sub);
            }
        };
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            completeQuietly(emitter);
            cleanup.run();
        });
        emitter.onError(ex -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("snapshot")
                    .data(Map.of(
                            "danmakuEnabled", adminCommunity.isDanmakuEnabled(),
                            "provider", provider,
                            "slug", slug,
                            "serverNowMs", System.currentTimeMillis()
                    ), MediaType.APPLICATION_JSON));
        } catch (IOException | IllegalStateException ex) {
            cleanup.run();
            emitter.completeWithError(ex);
        }
        return emitter;
    }

    /** Phat Danmaku len trang xem phim cong khai (chi Mod/Admin): pham vi movie hoac all_public. */
    public DanmakuEvent sendDanmaku(DanmakuInput input, String viewerUserId,
                                    String senderName, boolean isAdminAuthorized) {
        boolean isMod = isAdminAuthorized || isUserMod(viewerUserId);
        if (!isMod) {
            if (!hasText(viewerUserId) && !isAdminAuthorized) {
                throw new UnauthorizedException("Vui lòng đăng nhập tài khoản Điều phối viên hoặc Quản trị viên.");
            }
            throw new ForbiddenRoleException("Chỉ Điều phối viên (Mod) hoặc Quản trị viên mới được gửi Danmaku.");
        }
        if (!adminCommunity.isDanmakuEnabled()) {
            throw new ForbiddenRoleException("Tính năng Danmaku hiện đang tắt bởi quản trị viên.");
        }
        if (input == null) {
            throw new IllegalArgumentException("Thiếu dữ liệu Danmaku.");
        }
        String scope = hasText(input.scope()) ? input.scope().trim().toLowerCase(Locale.ROOT) : "movie";
        if (!"movie".equals(scope) && !"all_public".equals(scope)) {
            throw new IllegalArgumentException("Phạm vi Danmaku không hợp lệ (chỉ hỗ trợ movie hoặc all_public).");
        }
        String provider = null;
        String slug = null;
        if ("movie".equals(scope)) {
            if (!hasText(input.slug())) {
                throw new IllegalArgumentException("Thiếu mã phim (slug) cho Danmaku theo phim.");
            }
            provider = cleanProvider(input.provider());
            slug = cleanSlug(input.slug());
        }

        String text = sanitizeDanmakuText(input.text());
        String color = sanitizeDanmakuColor(input.color());
        String cleanSender = cleanText(senderName, 40, isAdminAuthorized ? "Quản trị viên" : "Điều phối viên");
        DanmakuEvent event = new DanmakuEvent(
                UUID.randomUUID().toString(),
                scope,
                null,
                provider,
                slug,
                text,
                color,
                cleanSender,
                "mod",
                System.currentTimeMillis()
        );
        broadcastPublicDanmaku(event);
        return event;
    }

    /** Dong bo trang thai bat/tat Danmaku toi cac kenh SSE cong khai. */
    public void broadcastDanmakuConfig(boolean enabled) {
        Map<String, Object> payload = Map.of(
                "danmakuEnabled", enabled,
                "serverNowMs", System.currentTimeMillis()
        );
        broadcast("danmaku_config", payload);
        for (DanmakuSubscriber sub : danmakuSubscribers) {
            try {
                sub.emitter().send(SseEmitter.event()
                        .name("danmaku_config")
                        .data(payload, MediaType.APPLICATION_JSON));
            } catch (IOException | IllegalStateException ex) {
                danmakuSubscribers.remove(sub);
                completeQuietly(sub.emitter());
            }
        }
    }

    private void broadcastPublicDanmaku(DanmakuEvent event) {
        if (danmakuSubscribers.isEmpty()) return;
        boolean allPublic = "all_public".equals(event.scope());
        for (DanmakuSubscriber sub : danmakuSubscribers) {
            if (!allPublic && (!sub.provider().equals(event.provider()) || !sub.slug().equals(event.slug()))) {
                continue;
            }
            try {
                sub.emitter().send(SseEmitter.event()
                        .name("danmaku")
                        .data(event, MediaType.APPLICATION_JSON));
            } catch (IOException | IllegalStateException ex) {
                danmakuSubscribers.remove(sub);
                completeQuietly(sub.emitter());
            }
        }
    }

    // ------------------------------------------------------------------ Helpers

    private void pruneIfAnyExpired() {
        Instant cutoff = chatCutoffInstant();
        boolean hasExpired = adminCommunity.currentState().chatMessages().stream()
                .anyMatch(m -> isChatExpired(m, cutoff));
        if (hasExpired) {
            pruneExpiredMessages();
        }
    }

    private void sendHeartbeatPing() {
        Map<String, Object> ping = Map.of("serverNowMs", System.currentTimeMillis());
        if (!subscribers.isEmpty()) {
            broadcast("ping", ping);
        }
        if (!danmakuSubscribers.isEmpty()) {
            for (DanmakuSubscriber sub : danmakuSubscribers) {
                try {
                    sub.emitter().send(SseEmitter.event()
                            .name("ping")
                            .data(ping, MediaType.APPLICATION_JSON));
                } catch (IOException | IllegalStateException ex) {
                    danmakuSubscribers.remove(sub);
                    completeQuietly(sub.emitter());
                }
            }
        }
    }

    private void broadcast(String eventName, Object payload) {
        if (subscribers.isEmpty()) return;
        for (Subscriber sub : subscribers) {
            try {
                sub.emitter().send(SseEmitter.event()
                        .name(eventName)
                        .data(payload, MediaType.APPLICATION_JSON));
            } catch (IOException | IllegalStateException ex) {
                subscribers.remove(sub);
                completeQuietly(sub.emitter());
            }
        }
    }

    private static void completeQuietly(SseEmitter emitter) {
        try {
            emitter.complete();
        } catch (RuntimeException ignored) {}
    }

    private long effectiveCooldownMs() {
        if (cooldownOverrideMs >= 0) return cooldownOverrideMs;
        AdminRoomsService rooms = adminRoomsProvider != null ? adminRoomsProvider.getIfAvailable() : null;
        long cfgCooldown = rooms != null ? rooms.getConfig().chatCooldownMs() : 0L;
        return Math.max(DEFAULT_CHAT_COOLDOWN_MS, cfgCooldown);
    }

    private AdminUsersService adminUsers() {
        return adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
    }

    private boolean isUserMod(String userId) {
        AdminUsersService users = adminUsers();
        return users != null && hasText(userId) && users.isUserIdMod(userId.trim());
    }

    private boolean isUserVipActive(String userId) {
        AdminUsersService users = adminUsers();
        return users != null && hasText(userId) && users.isUserIdVipActive(userId.trim());
    }

    private static Instant resolvePeriodCutoff(String sortOrPeriod) {
        if (!hasText(sortOrPeriod)) return null;
        return switch (sortOrPeriod.trim().toLowerCase(Locale.ROOT)) {
            case "day" -> Instant.now().minus(1, ChronoUnit.DAYS);
            case "week" -> Instant.now().minus(7, ChronoUnit.DAYS);
            case "month" -> Instant.now().minus(30, ChronoUnit.DAYS);
            default -> null;
        };
    }

    private static String requireId(String id, String msg) {
        if (!hasText(id)) throw new IllegalArgumentException(msg);
        return id.trim();
    }
}
