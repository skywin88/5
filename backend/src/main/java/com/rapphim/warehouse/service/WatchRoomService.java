package com.rapphim.warehouse.service;

import com.rapphim.warehouse.adult.social.SocialService;
import com.rapphim.warehouse.adult.social.SocialService.SocialUserSummary;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerAccount;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminCommunityService;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.AdminRoomDetail;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.AdminRoomMember;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.AdminRoomSummary;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomControlResult;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfig;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomNoticeResult;
import com.rapphim.warehouse.service.admin.AdminRoomsService;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.AdminUsersService.ViewerProfileExtras;
import com.rapphim.warehouse.service.admin.ClientMetaParser;
import com.rapphim.warehouse.service.admin.CommunityModels;
import com.rapphim.warehouse.service.admin.CommunityModels.DanmakuEvent;
import com.rapphim.warehouse.service.admin.CommunityModels.DanmakuInput;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/**
 * Quan ly cac phong xem chung (Watch Together) trong bo nho:
 * trang thai phat dong bo, danh sach thanh vien, chat va kenh SSE thoi gian thuc.
 */
@Service
public class WatchRoomService {

    private static final Logger log = LoggerFactory.getLogger(WatchRoomService.class);

    public static final long ROOM_IDLE_TTL_MS = TimeUnit.HOURS.toMillis(2);
    public static final long EMPTY_ROOM_TTL_MS = TimeUnit.MINUTES.toMillis(7);
    public static final int MAX_MEMBERS = com.rapphim.warehouse.service.admin.AdminRoomsModels.DEFAULT_MAX_MEMBERS;
    public static final int MAX_MESSAGES = 50;

    private static final long TOKEN_TTL_MS = TimeUnit.HOURS.toMillis(24);
    private static final long HEARTBEAT_INTERVAL_SEC = 4L;
    private static final long DISCONNECT_LEAVE_MS = 35_000L;
    private static final long DISCONNECT_SWEEP_INTERVAL_SEC = 2L;
    private static final int MAX_PENDING_VOICE_SIGNALS = 32;
    private static final long VOICE_SIGNAL_TTL_MS = 15_000L;
    private static final int MAX_EMITTERS_PER_MEMBER = 4;
    private static final int SSE_DISPATCH_LANES = 8;
    private static final int SSE_DISPATCH_QUEUE_CAPACITY = 256;
    private static final int SSE_PING_RESERVE_SLOTS = SSE_DISPATCH_QUEUE_CAPACITY / 4;
    private static final int MAX_ROOM_PASSWORD_LENGTH = 128;
    private static final int MAX_PASSWORD_FAILS_PER_WINDOW = 8;
    private static final long PASSWORD_FAIL_WINDOW_MS = 30_000L;
    private static final int MAX_VOICE_SIGNAL_PAYLOAD_CHARS = 32_768;
    private static final int VOICE_SIGNAL_RATE_LIMIT = 120;
    private static final long VOICE_SIGNAL_WINDOW_MS = 5_000L;
    private static final int VOICE_STATE_RATE_LIMIT = 10;
    private static final long VOICE_STATE_WINDOW_MS = 5_000L;
    private static final int PLAYBACK_RATE_LIMIT = 20;
    private static final long PLAYBACK_WINDOW_MS = 3_000L;
    private static final long ANCHOR_COOLDOWN_MS = 2_000L;
    private static final ObjectMapper VOICE_SIGNAL_MAPPER = new ObjectMapper();
    public static final int FREE_MAX_ROOMS_PER_USER = 1;
    public static final int VIP_MAX_ROOMS_PER_USER = 2;
    public static final int UNLIMITED_MAX_MEMBERS = 0;
    public static final int MAX_VOICE_SPEAKERS_UNLIMITED = 6;
    private static final Set<String> VALID_VOICE_SIGNAL_TYPES = Set.of("offer", "answer", "ice", "ice_batch");
    private static final int ROOM_ID_LENGTH = 6;
    private static final String ROOM_ID_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final int PBKDF2_ITERATIONS = 65_536;
    private static final int PBKDF2_KEY_LENGTH = 256;
    private static final int SALT_BYTES = 16;
    private static final int MAX_CHAT_LENGTH = 300;
    private static final String DEFAULT_COLOR = "#c9a45c";
    private static final Set<String> VALID_CONTROL_MODES = Set.of("host_only", "everyone");
    private static final Set<String> VALID_PLAYBACK_ACTIONS = Set.of("play", "pause", "seek", "rate", "anchor");
    private static final String ROOM_MEDIA_DIR_NAME = "watch-room-media";
    private static final Pattern SAFE_ROOM_ID_DIR = Pattern.compile("^[A-Z0-9]{1,32}$");

    private final ConcurrentHashMap<String, Room> rooms = new ConcurrentHashMap<>();
    private final Object roomCreationLock = new Object();
    private final SecureRandom random = new SecureRandom();
    private final byte[] tokenHmacKey;
    private final ScheduledExecutorService scheduler;
    private final ThreadPoolExecutor[] sseDispatchLanes;
    private final AtomicLong joinOrderCounter = new AtomicLong(0);
    private final ObjectProvider<AdminRoomsService> adminRoomsProvider;
    private final ObjectProvider<AdminCommunityService> adminCommunityProvider;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdminProperties> adminPropertiesProvider;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<SocialService> socialServiceProvider;

    public WatchRoomService() {
        this(null, null, null, null, null, null);
    }

    public WatchRoomService(ObjectProvider<AdminRoomsService> adminRoomsProvider,
                            ObjectProvider<AdminCommunityService> adminCommunityProvider,
                            ObjectProvider<AdminUsersService> adminUsersProvider) {
        this(adminRoomsProvider, adminCommunityProvider, adminUsersProvider, null, null, null);
    }

    public WatchRoomService(ObjectProvider<AdminRoomsService> adminRoomsProvider,
                            ObjectProvider<AdminCommunityService> adminCommunityProvider,
                            ObjectProvider<AdminUsersService> adminUsersProvider,
                            ObjectProvider<AdminProperties> adminPropertiesProvider) {
        this(adminRoomsProvider, adminCommunityProvider, adminUsersProvider, adminPropertiesProvider, null, null);
    }

    @Autowired
    public WatchRoomService(ObjectProvider<AdminRoomsService> adminRoomsProvider,
                            ObjectProvider<AdminCommunityService> adminCommunityProvider,
                            ObjectProvider<AdminUsersService> adminUsersProvider,
                            ObjectProvider<AdminProperties> adminPropertiesProvider,
                            @Lazy ObjectProvider<ViewerAuthService> viewerAuthProvider,
                            @Lazy ObjectProvider<SocialService> socialServiceProvider) {
        this.adminRoomsProvider = adminRoomsProvider;
        this.adminCommunityProvider = adminCommunityProvider;
        this.adminUsersProvider = adminUsersProvider;
        this.adminPropertiesProvider = adminPropertiesProvider;
        this.viewerAuthProvider = viewerAuthProvider;
        this.socialServiceProvider = socialServiceProvider;
        byte[] key = new byte[32];
        this.random.nextBytes(key);
        this.tokenHmacKey = key;
        this.sseDispatchLanes = createSseDispatchLanes();

        this.scheduler = Executors.newSingleThreadScheduledExecutor(runnable -> {
            Thread thread = new Thread(runnable, "watch-room-heartbeat");
            thread.setDaemon(true);
            return thread;
        });
        this.scheduler.scheduleAtFixedRate(
                this::runHeartbeatAndEviction,
                HEARTBEAT_INTERVAL_SEC,
                HEARTBEAT_INTERVAL_SEC,
                TimeUnit.SECONDS
        );
        this.scheduler.scheduleAtFixedRate(
                this::runDisconnectSweep,
                DISCONNECT_SWEEP_INTERVAL_SEC,
                DISCONNECT_SWEEP_INTERVAL_SEC,
                TimeUnit.SECONDS
        );
    }

    @PostConstruct
    public void cleanupOrphanMediaDirs() {
        Path root = watchRoomMediaRoot();
        if (!Files.isDirectory(root)) {
            return;
        }
        try (Stream<Path> children = Files.list(root)) {
            children.forEach(entry -> {
                String dirName = entry.getFileName() != null ? entry.getFileName().toString() : "";
                if (!rooms.containsKey(dirName)) {
                    deleteDirectoryQuietly(entry);
                }
            });
        } catch (IOException ex) {
            log.warn("[watch-room] Khong quet duoc thu muc media du thua {}: {}", root, ex.getMessage());
        }
    }

    @PreDestroy
    public void shutdown() {
        scheduler.shutdownNow();
        for (ThreadPoolExecutor lane : sseDispatchLanes) {
            lane.shutdownNow();
        }
        for (Room room : rooms.values()) {
            closeAllEmitters(collectAllEmitters(room));
            deleteRoomMediaDir(room.roomId);
        }
        rooms.clear();
    }

    // ------------------------------------------------------------------ Nghiep vu phong xem chung

    /** Tao phong xem chung moi va tra ve token cho chu phong. */
    public JoinResult createRoom(CreateRoomInput input) {
        return createRoom(input, null, null, null, null);
    }

    /** Tao phong xem chung moi kem thong tin IP, trinh duyet va nguoi dung da xac thuc. */
    public JoinResult createRoom(CreateRoomInput input, String clientIp, String userAgent,
                                 String viewerUserId, String shortId) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin tạo phòng.");
        }
        assertViewerAllowed(clientIp, viewerUserId);
        RoomGlobalConfig cfg = currentGlobalConfig();
        if (!cfg.allowCreateRoom()) {
            throw new RoomForbiddenException("Tính năng tạo phòng xem chung đang tạm tắt bởi quản trị viên.");
        }
        if (cfg.requireLoginToCreate() && !hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên để sử dụng Xem chung.");
        }
        String movieSlug = requireNonBlank(input.movieSlug(), "Thiếu mã phim (movieSlug).");
        String provider = requireNonBlank(input.provider(), "Thiếu nguồn phim (provider).")
                .toLowerCase(Locale.ROOT);

        long now = System.currentTimeMillis();
        int serverIndex = normalizeNonNegativeInt(input.serverIndex());
        int episodeIndex = normalizeNonNegativeInt(input.episodeIndex());
        String movieName = cleanText(input.movieName(), 200, movieSlug);
        String posterUrl = cleanText(input.posterUrl(), 1000, "");
        String episodeName = cleanText(input.episodeName(), 100, "");
        String controlMode = normalizeControlMode(input.controlMode(), "host_only");
        if (hasText(input.password())) {
            validateRoomPasswordLength(input.password());
        }
        PasswordHash passwordHash = hasText(input.password()) ? hashPassword(input.password()) : null;

        String hostMemberId = UUID.randomUUID().toString();
        boolean hasAuthUser = hasText(viewerUserId);
        String normalizedIp = normalizeOptionalIp(clientIp);
        String ownerUserId = hasAuthUser
                ? cleanText(viewerUserId, 80, null)
                : (hasText(normalizedIp) ? "guest:" + normalizedIp : "guest:" + hostMemberId);
        String hostName = cleanText(input.hostName(), 40, "Chủ phòng");
        String hostColor = sanitizeColor(input.hostColor(), DEFAULT_COLOR);
        AdminUsersService users = adminUsers();
        boolean isMod = hasAuthUser && users != null && users.isUserIdMod(viewerUserId);
        boolean isVip = hasAuthUser && users != null && users.isUserIdVipActive(viewerUserId);
        boolean unlimitedMembers = isMod;
        boolean voiceCapable = isMod || isVip;
        boolean voiceEnabled = voiceCapable && !Boolean.FALSE.equals(input.voiceEnabled());
        boolean isPublic = Boolean.TRUE.equals(input.isPublic()) && (isMod || isVip);
        int freeLimit = Math.min(cfg.maxMembersPerRoom(), cfg.freeMaxMembersPerRoom());
        int roomMaxMembers = isMod
                ? UNLIMITED_MAX_MEMBERS
                : (!hasAuthUser
                        ? freeLimit
                        : (users != null
                                ? (isVip ? cfg.maxMembersPerRoom() : freeLimit)
                                : cfg.maxMembersPerRoom()));
        String hostBadge = hasAuthUser ? resolveBadge(viewerUserId) : null;
        String hostAvatarUrl = hasAuthUser ? resolveAvatarUrl(viewerUserId) : null;
        String hostBgUrl = hasAuthUser ? resolveHostBgUrl(users, viewerUserId) : null;
        long hostSessionEpoch = (hasAuthUser && users != null) ? users.sessionMinEpochForUser(viewerUserId) : 0L;
        Member hostMember = new Member(hostMemberId, hostName, hostColor, joinOrderCounter.incrementAndGet(),
                hasAuthUser ? cleanText(shortId, 32, null) : null, ownerUserId,
                hostBadge, hostAvatarUrl,
                normalizedIp, cleanText(userAgent, 240, ""), now, hostSessionEpoch);

        Room room;
        synchronized (roomCreationLock) {
            evictExpiredRooms(now);
            if (rooms.size() >= cfg.maxRooms()) {
                throw new RoomCapacityException("Hệ thống phòng xem chung đang đầy, vui lòng thử lại sau.");
            }
            if (!isMod && hasText(ownerUserId)) {
                int ownedActive = countActiveOwnedRooms(ownerUserId);
                int maxAllowedForTier = isVip ? VIP_MAX_ROOMS_PER_USER : FREE_MAX_ROOMS_PER_USER;
                if (ownedActive >= maxAllowedForTier) {
                    String tierMsg = isVip
                            ? "Tài khoản VIP chỉ được tạo tối đa " + VIP_MAX_ROOMS_PER_USER + " phòng xem chung đang hoạt động."
                            : "Tài khoản thường chỉ được tạo tối đa " + FREE_MAX_ROOMS_PER_USER + " phòng xem chung đang hoạt động.";
                    throw new RoomForbiddenException(tierMsg);
                }
            }
            room = allocateRoom(
                    movieSlug, provider, movieName, posterUrl,
                    serverIndex, episodeIndex, episodeName,
                    passwordHash, controlMode, hostMemberId, ownerUserId, hostName,
                    isPublic, unlimitedMembers, voiceCapable, voiceEnabled,
                    hostBgUrl, hostMember, roomMaxMembers, now
            );
        }

        String token = issueToken(room.roomId, hostMemberId, true, now + TOKEN_TTL_MS);
        RoomSnapshot snapshot;
        synchronized (room) {
            snapshot = toSnapshot(room, now, viewerUserId);
        }
        return new JoinResult(snapshot, hostMemberId, true, token);
    }

    /** Lay thong tin cong khai cua phong de hien thi truoc khi nhap mat khau/tham gia. */
    public PublicRoomInfo getPublicInfo(String roomId) {
        return getPublicInfo(roomId, null);
    }

    /** Lay thong tin phong kem co xac dinh quyen chu phong cho nguoi xem hien tai. */
    public PublicRoomInfo getPublicInfo(String roomId, String viewerUserId) {
        Room room = findActiveRoom(roomId);
        synchronized (room) {
            return toPublicRoomInfo(room, viewerUserId);
        }
    }

    /** Liet ke phong cong khai (do VIP/Mod tao), phong do chinh nguoi dung tao va tat ca phong voi Mod. */
    public List<PublicRoomInfo> listLobbyRooms(String viewerUserId) {
        long now = System.currentTimeMillis();
        evictDisconnectedMembers(now);
        evictExpiredRooms(now);
        String cleanViewerId = cleanText(viewerUserId, 80, null);
        AdminUsersService users = adminUsers();
        boolean isMod = cleanViewerId != null && users != null && users.isUserIdMod(cleanViewerId);

        List<PublicRoomInfo> list = new ArrayList<>();
        for (Room room : rooms.values()) {
            synchronized (room) {
                if (isExpired(room, now)) {
                    continue;
                }
                boolean isOwner = cleanViewerId != null && cleanViewerId.equals(room.ownerUserId);
                if (room.isPublic || isOwner || isMod) {
                    list.add(toPublicRoomInfo(room, cleanViewerId));
                }
            }
        }
        list.sort(Comparator.comparingLong(PublicRoomInfo::createdAtMs).reversed());
        return List.copyOf(list);
    }

    /** Moi thanh vien khac vao phong xem chung qua thong bao thoi gian thuc (SocialService SSE). */
    public RoomInviteResult inviteUser(String roomId, String inviterUserId, String clientIp, RoomInviteInput input) {
        if (!hasText(inviterUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên.");
        }
        assertViewerAllowed(clientIp, inviterUserId);
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin lời mời vào phòng.");
        }
        Room room = findActiveRoom(roomId);
        String cleanInviterId = inviterUserId.trim();
        String resolvedRoomId;
        String movieName;
        String inviterName = null;
        synchronized (room) {
            if (rooms.get(room.roomId) != room || isExpired(room, System.currentTimeMillis())) {
                throw new ResourceNotFoundException("ROOM_NOT_FOUND",
                        "Không tìm thấy phòng xem chung hoặc phòng đã hết hạn.");
            }
            boolean isOwner = cleanInviterId.equals(room.ownerUserId);
            boolean isMember = false;
            for (Member member : room.members.values()) {
                if (cleanInviterId.equals(member.userId)) {
                    isMember = true;
                    if (hasText(member.name)) {
                        inviterName = member.name;
                    }
                    break;
                }
            }
            if (!isOwner && !isMember) {
                throw new RoomForbiddenException("Chỉ thành viên trong phòng hoặc chủ phòng mới được gửi lời mời.");
            }
            resolvedRoomId = room.roomId;
            movieName = hasText(room.movieName) ? room.movieName : room.movieSlug;
            if (!hasText(inviterName) && isOwner && hasText(room.ownerName)) {
                inviterName = room.ownerName;
            }
        }

        String rawTargetId = hasText(input.targetUserId()) ? input.targetUserId().trim() : null;
        String rawHandle = hasText(input.handle()) ? input.handle().trim()
                : (hasText(input.targetHandle()) ? input.targetHandle().trim() : null);
        if (rawTargetId == null && rawHandle == null) {
            throw new IllegalArgumentException("Thiếu người dùng cần mời (targetUserId hoặc handle).");
        }

        SocialService social = socialServiceProvider != null ? socialServiceProvider.getIfAvailable() : null;
        if (social == null) {
            throw new IllegalStateException("Dịch vụ thông báo xã hội chưa sẵn sàng.");
        }
        ViewerAuthService viewerAuth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;

        String targetId;
        if (rawTargetId != null) {
            ViewerAccount directAcc = viewerAuth != null ? viewerAuth.findAccountById(rawTargetId) : null;
            targetId = directAcc != null ? directAcc.id() : social.resolveUserIdByHandleOrId(rawTargetId);
        } else {
            targetId = social.resolveUserIdByHandleOrId(rawHandle);
        }
        if (!hasText(targetId)) {
            throw new ResourceNotFoundException("USER_NOT_FOUND", "Không tìm thấy người dùng được mời.");
        }
        if (cleanInviterId.equals(targetId)) {
            throw new IllegalArgumentException("Bạn không thể tự mời chính mình vào phòng.");
        }
        if (social.ensureProfile(cleanInviterId).socialLocked()) {
            throw new RoomForbiddenException("Tài khoản của bạn đang bị khóa tính năng mời phòng.");
        }
        if (social.isBlockedEitherWay(cleanInviterId, targetId)) {
            throw new RoomForbiddenException("Không thể mời người dùng do có chặn giữa hai tài khoản.");
        }
        if (!social.canInviteToRoom(cleanInviterId, targetId)) {
            throw new RoomForbiddenException("Người dùng này đã giới hạn quyền nhận lời mời vào phòng.");
        }

        if (!hasText(inviterName)) {
            SocialUserSummary inviter = social.toUserSummaryById(cleanInviterId);
            inviterName = (inviter != null && hasText(inviter.displayName())) ? inviter.displayName() : "Thành viên";
        }
        // Khong kem mat khau phong trong noi dung thong bao
        social.pushNotification(
                targetId,
                "room_invite",
                "Lời mời vào phòng xem chung",
                inviterName + " mời bạn vào phòng #" + resolvedRoomId + ": " + movieName,
                "/xem-chung/" + resolvedRoomId
        );
        return new RoomInviteResult(true, resolvedRoomId, "direct", targetId);
    }

    /** Dong va xoa phong xem chung theo yeu cau cua Chu phong hoac Mod. */
    public void closeRoomByViewer(String roomId, String viewerUserId, String clientIp) {
        if (!hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên.");
        }
        assertViewerAllowed(clientIp, viewerUserId);
        Room room = findActiveRoom(roomId);
        String cleanUserId = viewerUserId.trim();
        AdminUsersService users = adminUsers();
        boolean isMod = users != null && users.isUserIdMod(cleanUserId);
        boolean isOwner;
        synchronized (room) {
            isOwner = cleanUserId.equals(room.ownerUserId);
        }
        if (!isOwner && !isMod) {
            throw new RoomForbiddenException("Chỉ chủ phòng hoặc Điều phối viên (Mod) mới được xoá phòng này.");
        }
        closeRoomInternal(room, isMod && !isOwner
                ? "Phòng đã bị đóng bởi Điều phối viên (Mod)."
                : "Phòng đã được đóng bởi chủ phòng.");
    }

    /** Tham gia vao phong xem chung da ton tai. */
    public JoinResult joinRoom(String roomId, JoinRoomInput input) {
        return joinRoom(roomId, input, null, null, null, null);
    }

    /** Tham gia phong xem chung kem kiem tra IP ban, gioi han thanh vien va thong tin client. */
    public JoinResult joinRoom(String roomId, JoinRoomInput input, String clientIp, String userAgent,
                               String viewerUserId, String shortId) {
        assertViewerAllowed(clientIp, viewerUserId);
        if (!hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên để sử dụng Xem chung.");
        }
        Room room = findActiveRoom(roomId);
        JoinRoomInput safeInput = input == null ? new JoinRoomInput(null, null, null) : input;
        RoomGlobalConfig cfg = currentGlobalConfig();
        String cleanIp = normalizeOptionalIp(clientIp);

        long now = System.currentTimeMillis();
        String memberId = UUID.randomUUID().toString();
        String name = cleanText(safeInput.name(), 40, "Khách");
        String color = sanitizeColor(safeInput.color(), DEFAULT_COLOR);
        String cleanUserId = cleanText(viewerUserId, 80, null);
        AdminUsersService users = adminUsers();
        boolean isMod = cleanUserId != null && users != null && users.isUserIdMod(cleanUserId);

        RoomSnapshot snapshot;
        MembersEvent membersEvent;
        List<SseEmitter> targets;
        List<SseEmitter> staleEmitters = List.of();
        boolean isOwnerJoin;

        synchronized (room) {
            isOwnerJoin = cleanUserId != null && cleanUserId.equals(room.ownerUserId);

            // Neu chinh tai khoan nay dang co phien cu (F5 / vao lai nhanh), don phien cu truoc khi kiem tra si so.
            if (cleanUserId != null) {
                List<String> staleIds = new ArrayList<>();
                for (Member existing : room.members.values()) {
                    if (cleanUserId.equals(existing.userId)) {
                        staleIds.add(existing.memberId);
                    }
                }
                if (!staleIds.isEmpty()) {
                    staleEmitters = new ArrayList<>();
                    for (String staleId : staleIds) {
                        Member removed = removeMemberAndReassignHostLocked(room, staleId);
                        if (removed != null && !removed.emitters.isEmpty()) {
                            staleEmitters.addAll(removed.emitters);
                            removed.emitters.clear();
                        }
                    }
                }
            }

            if (!isMod && !isOwnerJoin) {
                if ((cleanUserId != null && room.kickedUserIds.contains(cleanUserId))
                        || (!cleanIp.isEmpty() && room.bannedIps.contains(cleanIp))) {
                    throw new RoomForbiddenException("Bạn đã bị mời khỏi phòng xem chung này.");
                }
                if (room.passwordHash != null) {
                    String ipKey = cleanIp.isEmpty() ? "local" : cleanIp;
                    if (isPasswordAttemptThrottled(room, ipKey, now)) {
                        throw new AdminRateLimitException(
                                "Nhập sai mật khẩu phòng quá nhiều lần, vui lòng thử lại sau 30 giây.");
                    }
                    validateRoomPasswordLength(safeInput.password());
                    if (!verifyPassword(safeInput.password(), room.passwordHash)) {
                        recordPasswordFailure(room, ipKey, now);
                        throw new InvalidPasswordException("Mật khẩu phòng không đúng.");
                    }
                    room.failedPasswordAttempts.remove(ipKey);
                }
                if (!room.unlimitedMembers && room.members.size() >= room.maxMembers) {
                    throw new RoomCapacityException(
                            "Phòng xem chung đã đạt giới hạn tối đa " + room.maxMembers
                            + " thành viên (Phòng Thường tối đa " + cfg.freeMaxMembersPerRoom()
                            + " người, Phòng VIP tối đa " + cfg.maxMembersPerRoom() + " người).");
                }
            }

            String badge = resolveBadge(viewerUserId);
            String avatarUrl = resolveAvatarUrl(viewerUserId);
            long joinSessionEpoch = users != null && hasText(cleanUserId)
                    ? users.sessionMinEpochForUser(cleanUserId) : 0L;
            Member member = new Member(memberId, name, color, joinOrderCounter.incrementAndGet(),
                    cleanText(shortId, 32, null), cleanUserId,
                    badge, avatarUrl,
                    cleanIp, cleanText(userAgent, 240, ""), now, joinSessionEpoch);
            if (cleanUserId != null && room.mutedUserIds.contains(cleanUserId)) {
                member.muted = true;
            }
            if (cleanUserId != null && room.voiceMutedUserIds.contains(cleanUserId)) {
                member.voiceMuted = true;
            }
            room.members.put(memberId, member);
            if (isOwnerJoin) {
                room.hostMemberId = memberId;
            }
            room.lastActiveAtMs = now;
            if (countConnectedEmitters(room) > 0) {
                room.emptySinceMs = 0L;
            } else {
                // Lam moi moc cho ket noi SSE cho phong dang trong
                room.emptySinceMs = now;
            }

            snapshot = toSnapshot(room, now, cleanUserId);
            membersEvent = toMembersEvent(room);
            targets = collectOtherEmitters(room, memberId);
        }

        closeAllEmitters(staleEmitters);
        broadcastEvent(room, targets, "members", membersEvent);
        String token = issueToken(room.roomId, memberId, isOwnerJoin, now + TOKEN_TTL_MS);
        return new JoinResult(snapshot, memberId, isOwnerJoin, token);
    }

    /** Doc anh chup trang thai hien tai cua phong (fallback khi SSE bi tre/mat dong bo). */
    public RoomSnapshot getSnapshot(String rawRoomId, String token) {
        Room room = findActiveRoom(rawRoomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        long now = System.currentTimeMillis();
        synchronized (room) {
            if (room.kickedMemberIds.contains(claims.memberId())) {
                throw new RoomForbiddenException("Bạn đã bị mời khỏi phòng xem chung này.");
            }
            Member member = requireMember(room, claims.memberId());
            if (member.emitters.isEmpty()) {
                if (member.disconnectedAtMs == 0L) {
                    member.disconnectedAtMs = now;
                }
            } else {
                member.disconnectedAtMs = 0L;
            }
            room.lastActiveAtMs = now;
            return toSnapshot(room, now, member.userId);
        }
    }

    /** Dang ky kenh SSE de nhan dong bo trang thai va chat thoi gian thuc. */
    public SseEmitter subscribe(String roomId, String token) {
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);

        SseEmitter emitter = new SseEmitter(0L);
        long now = System.currentTimeMillis();

        Member member;
        RoomSnapshot snapshot;
        MembersEvent membersEvent;
        List<SseEmitter> otherEmitters;
        List<Map<String, Object>> pendingSignals = List.of();
        List<SseEmitter> evictedEmitters = List.of();

        synchronized (room) {
            if (room.kickedMemberIds.contains(claims.memberId())) {
                throw new RoomForbiddenException("Bạn đã bị mời khỏi phòng xem chung này.");
            }
            member = requireMember(room, claims.memberId());
            while (member.emitters.size() >= MAX_EMITTERS_PER_MEMBER) {
                SseEmitter oldest = member.emitters.remove(0);
                if (evictedEmitters.isEmpty()) {
                    evictedEmitters = new ArrayList<>();
                }
                evictedEmitters.add(oldest);
            }
            member.emitters.add(emitter);
            member.disconnectedAtMs = 0L;
            room.lastActiveAtMs = now;
            room.emptySinceMs = 0L;

            snapshot = toSnapshot(room, now, member.userId);
            membersEvent = toMembersEvent(room);
            otherEmitters = collectOtherEmittersExcluding(room, emitter);
            if (!member.pendingVoiceSignals.isEmpty()) {
                List<Map<String, Object>> flushed = new ArrayList<>();
                while (!member.pendingVoiceSignals.isEmpty()) {
                    PendingVoiceSignal sig = member.pendingVoiceSignals.pollFirst();
                    if (sig != null && now - sig.createdAtMs() <= VOICE_SIGNAL_TTL_MS) {
                        flushed.add(sig.payload());
                    }
                }
                pendingSignals = flushed;
            }
        }

        closeAllEmitters(evictedEmitters);

        AtomicBoolean cleaned = new AtomicBoolean(false);
        Runnable cleanup = () -> {
            if (cleaned.compareAndSet(false, true)) {
                handleEmitterClosed(room, member, emitter);
            }
        };
        emitter.onCompletion(cleanup);
        emitter.onTimeout(() -> {
            emitter.complete();
            cleanup.run();
        });
        emitter.onError(ex -> cleanup.run());

        try {
            emitter.send(SseEmitter.event()
                    .name("snapshot")
                    .data(snapshot, MediaType.APPLICATION_JSON));
            for (Map<String, Object> sigPayload : pendingSignals) {
                emitter.send(SseEmitter.event()
                        .name("voice_signal")
                        .data(sigPayload, MediaType.APPLICATION_JSON));
            }
        } catch (IOException | IllegalStateException ex) {
            cleanup.run();
            emitter.completeWithError(ex);
            return emitter;
        }

        broadcastEvent(room, otherEmitters, "members", membersEvent);
        return emitter;
    }

    /** Cap nhat trang thai phat (play/pause/seek/rate/anchor) va phat su kien SSE cho ca phong. */
    public RoomSnapshot updatePlayback(String roomId, String token, PlaybackInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin điều khiển phát.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);

        String action = normalizePlaybackAction(input.action());
        double positionSec = validatePositionSec(input.positionSec());
        Double requestedRate = validatePlaybackRate(input.playbackRate());
        if ("rate".equals(action) && requestedRate == null) {
            throw new IllegalArgumentException("Thiếu tốc độ phát hợp lệ.");
        }

        long now = System.currentTimeMillis();
        RoomSnapshot snapshot;
        PlaybackEvent event;
        List<SseEmitter> targets;

        synchronized (room) {
            boolean isAnchor = "anchor".equals(action);
            Member actor;
            if (isAnchor) {
                actor = requireMember(room, claims.memberId());
                if (!claims.memberId().equals(room.hostMemberId)) {
                    throw new RoomForbiddenException("Chỉ chủ phòng mới có quyền hiệu chỉnh mốc phát (anchor).");
                }
            } else {
                actor = requireControlPermission(room, claims.memberId(),
                        "Chỉ chủ phòng mới có quyền điều khiển phát.");
            }
            if (isAnchor && actor.lastAnchorAtMs > 0L && now - actor.lastAnchorAtMs < ANCHOR_COOLDOWN_MS) {
                throw new ChatRateLimitException("Hiệu chỉnh mốc phát quá nhanh, vui lòng chờ giây lát.");
            }
            if (!checkAndRecordRateLimit(actor.playbackTimestamps, PLAYBACK_RATE_LIMIT, PLAYBACK_WINDOW_MS, now)) {
                throw new ChatRateLimitException("Thao tác điều khiển phát quá nhanh, vui lòng chờ giây lát.");
            }
            if (isAnchor) {
                actor.lastAnchorAtMs = now;
            }

            if ("play".equals(action)) {
                room.playing = true;
            } else if ("pause".equals(action)) {
                room.playing = false;
            }
            room.positionSec = positionSec;
            if (!isAnchor && requestedRate != null) {
                room.playbackRate = requestedRate;
            }
            room.stateUpdatedAtMs = now;
            room.lastActiveAtMs = now;
            room.stateVersion++;
            markActiveEmitterState(room, now);

            snapshot = toSnapshot(room, now, actor.userId);
            event = new PlaybackEvent(
                    room.playing,
                    room.positionSec,
                    room.playbackRate,
                    room.stateUpdatedAtMs,
                    now,
                    actor.memberId,
                    actor.name,
                    action,
                    room.stateVersion
            );
            targets = collectAllEmitters(room);
        }

        broadcastEvent(room, targets, "playback", event);
        return snapshot;
    }

    /** Chuyen server hoac tap phim, dong thoi dat vi tri phat ve 0 va phat tiep. */
    public RoomSnapshot changeEpisode(String roomId, String token, EpisodeInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin tập phim.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);

        int serverIndex = normalizeNonNegativeInt(input.serverIndex());
        int episodeIndex = normalizeNonNegativeInt(input.episodeIndex());
        String episodeName = cleanText(input.episodeName(), 100, "");
        long now = System.currentTimeMillis();

        RoomSnapshot snapshot;
        EpisodeEvent event;
        List<SseEmitter> targets;

        synchronized (room) {
            Member actor = requireControlPermission(room, claims.memberId(),
                    "Chỉ chủ phòng mới có quyền đổi tập phim.");
            if (!checkAndRecordRateLimit(actor.playbackTimestamps, PLAYBACK_RATE_LIMIT, PLAYBACK_WINDOW_MS, now)) {
                throw new ChatRateLimitException("Thao tác đổi tập quá nhanh, vui lòng chờ giây lát.");
            }

            room.serverIndex = serverIndex;
            room.episodeIndex = episodeIndex;
            room.episodeName = episodeName;
            room.positionSec = 0.0;
            room.playbackRate = 1.0;
            room.playing = true;
            room.stateUpdatedAtMs = now;
            room.lastActiveAtMs = now;
            room.stateVersion++;
            markActiveEmitterState(room, now);

            snapshot = toSnapshot(room, now, actor.userId);
            event = new EpisodeEvent(
                    room.serverIndex,
                    room.episodeIndex,
                    room.episodeName,
                    room.playing,
                    room.positionSec,
                    room.playbackRate,
                    room.stateUpdatedAtMs,
                    now,
                    actor.memberId,
                    actor.name,
                    room.stateVersion
            );
            targets = collectAllEmitters(room);
        }

        broadcastEvent(room, targets, "episode", event);
        return snapshot;
    }

    /** Doi phim dang xem cho ca phong, dat vi tri phat ve 0 va phat tiep. */
    public RoomSnapshot changeMovie(String roomId, String token, MovieInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin phim mới.");
        }
        String movieSlug = requireNonBlank(input.movieSlug(), "Thiếu mã phim (movieSlug).");
        String provider = requireNonBlank(input.provider(), "Thiếu nguồn phim (provider).")
                .toLowerCase(Locale.ROOT);

        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);

        String movieName = cleanText(input.movieName(), 200, movieSlug);
        String posterUrl = cleanText(input.posterUrl(), 1000, "");
        int serverIndex = normalizeNonNegativeInt(input.serverIndex());
        int episodeIndex = normalizeNonNegativeInt(input.episodeIndex());
        String episodeName = cleanText(input.episodeName(), 100, "");
        long now = System.currentTimeMillis();

        RoomSnapshot snapshot;
        MovieChangeEvent event;
        List<SseEmitter> targets;

        synchronized (room) {
            Member actor = requireControlPermission(room, claims.memberId(),
                    "Chỉ chủ phòng mới có quyền đổi phim.");
            if (!checkAndRecordRateLimit(actor.playbackTimestamps, PLAYBACK_RATE_LIMIT, PLAYBACK_WINDOW_MS, now)) {
                throw new ChatRateLimitException("Thao tác đổi phim quá nhanh, vui lòng chờ giây lát.");
            }

            room.movieSlug = movieSlug;
            room.provider = provider;
            room.movieName = movieName;
            room.posterUrl = posterUrl;
            room.serverIndex = serverIndex;
            room.episodeIndex = episodeIndex;
            room.episodeName = episodeName;
            room.positionSec = 0.0;
            room.playbackRate = 1.0;
            room.playing = true;
            room.stateUpdatedAtMs = now;
            room.lastActiveAtMs = now;
            room.stateVersion++;
            markActiveEmitterState(room, now);

            snapshot = toSnapshot(room, now, actor.userId);
            event = new MovieChangeEvent(
                    room.movieSlug,
                    room.provider,
                    room.movieName,
                    room.posterUrl,
                    room.serverIndex,
                    room.episodeIndex,
                    room.episodeName,
                    room.playing,
                    room.positionSec,
                    room.playbackRate,
                    room.stateUpdatedAtMs,
                    now,
                    actor.memberId,
                    actor.name,
                    room.stateVersion
            );
            targets = collectAllEmitters(room);
        }

        broadcastEvent(room, targets, "movie", event);
        return snapshot;
    }

    /** Cap nhat cai dat phong (chi chu phong): che do dieu khien va mat khau. */
    public RoomSnapshot updateSettings(String roomId, String token, SettingsInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu thông tin cài đặt phòng.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        long now = System.currentTimeMillis();

        RoomSnapshot snapshot;
        SettingsEvent event;
        List<SseEmitter> targets;

        synchronized (room) {
            Member actor = requireMember(room, claims.memberId());
            if (!claims.memberId().equals(room.hostMemberId)) {
                throw new RoomForbiddenException("Chỉ chủ phòng mới có quyền thay đổi cài đặt phòng.");
            }

            if (hasText(input.controlMode())) {
                String cleanMode = input.controlMode().trim().toLowerCase(Locale.ROOT);
                if (!VALID_CONTROL_MODES.contains(cleanMode)) {
                    throw new IllegalArgumentException("Chế độ điều khiển không hợp lệ.");
                }
                room.controlMode = cleanMode;
            }

            if (Boolean.TRUE.equals(input.clearPassword())) {
                room.passwordHash = null;
            } else if (hasText(input.password())) {
                validateRoomPasswordLength(input.password());
                room.passwordHash = hashPassword(input.password());
            }

            if (input.isPublic() != null) {
                AdminUsersService users = adminUsers();
                boolean canTogglePublic = users != null && hasText(actor.userId)
                        && (users.isUserIdVipActive(actor.userId) || users.isUserIdMod(actor.userId));
                if (Boolean.TRUE.equals(input.isPublic()) && !canTogglePublic) {
                    throw new RoomForbiddenException("Chỉ tài khoản VIP hoặc Điều phối viên mới được công khai phòng lên sảnh.");
                }
                room.isPublic = canTogglePublic && Boolean.TRUE.equals(input.isPublic());
            }

            if (input.voiceEnabled() != null) {
                boolean wantVoice = Boolean.TRUE.equals(input.voiceEnabled());
                if (wantVoice && !room.voiceCapable) {
                    throw new RoomForbiddenException("Chỉ phòng do tài khoản VIP hoặc Điều phối viên (Mod) tạo mới sử dụng được voice.");
                }
                room.voiceEnabled = room.voiceCapable && wantVoice;
                if (!room.voiceEnabled) {
                    for (Member m : room.members.values()) {
                        m.voiceActive = false;
                    }
                }
            }

            room.lastActiveAtMs = now;
            markActiveEmitterState(room, now);
            snapshot = toSnapshot(room, now, actor.userId);
            event = new SettingsEvent(room.controlMode, room.passwordHash != null, room.isPublic, room.voiceEnabled);
            targets = collectAllEmitters(room);
        }

        broadcastEvent(room, targets, "settings", event);
        return snapshot;
    }

    /** Gui tin nhan chat trong phong (gioi han lich su toi da 50 tin; ho tro GIF Mod va Sticker VIP/Mod). */
    public ChatMessage sendChat(String roomId, String token, ChatInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Nội dung tin nhắn không được để trống.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        String text = cleanText(input.text(), MAX_CHAT_LENGTH, "");
        String gifUrl = validateWatchRoomGifUrlOrNull(input.gifUrl(), room.roomId);
        String stickerId = CommunityModels.requireValidStickerId(input.stickerId());
        if (text.isEmpty() && gifUrl == null && stickerId == null) {
            throw new IllegalArgumentException("Nội dung tin nhắn không được để trống.");
        }

        RoomGlobalConfig cfg = currentGlobalConfig();
        long now = System.currentTimeMillis();

        ChatMessage message;
        List<SseEmitter> targets;

        synchronized (room) {
            Member member = requireMember(room, claims.memberId());
            if (member.muted) {
                throw new RoomForbiddenException("Bạn đang bị tắt tiếng trong phòng xem chung này.");
            }
            AdminUsersService users = adminUsers();
            boolean isMod = users != null && hasText(member.userId) && users.isUserIdMod(member.userId);
            boolean isVip = users != null && hasText(member.userId) && users.isUserIdVipActive(member.userId);
            if (gifUrl != null && !isMod) {
                throw new RoomForbiddenException("Chỉ Điều phối viên (Mod) mới được gửi ảnh GIF trong chat.");
            }
            if (stickerId != null && !isMod && !isVip) {
                throw new RoomForbiddenException("Tính năng nhãn dán (Sticker) chỉ dành cho tài khoản VIP hoặc Điều phối viên.");
            }
            if (cfg.chatCooldownMs() > 0 && member.lastChatAtMs > 0
                    && (now - member.lastChatAtMs) < cfg.chatCooldownMs()) {
                throw new ChatRateLimitException("Bạn gửi tin nhắn quá nhanh, vui lòng chờ giây lát.");
            }
            if (!text.isEmpty() && cfg.autoFilterRoomChat()) {
                AdminCommunityService community = adminCommunity();
                if (community != null) {
                    String filtered = community.filterChatOrNull(text);
                    if (filtered == null) {
                        throw new IllegalArgumentException("Tin nhắn chứa nội dung hoặc liên kết không được phép.");
                    }
                    text = filtered;
                }
            }
            member.lastChatAtMs = now;
            boolean isHost = member.memberId.equals(room.hostMemberId);
            String badge = hasText(member.userId) ? resolveBadge(member.userId) : member.badge;
            String avatarUrl = hasText(member.userId) ? resolveAvatarUrl(member.userId) : member.avatarUrl;
            message = new ChatMessage(
                    UUID.randomUUID().toString(),
                    member.memberId,
                    member.name,
                    member.color,
                    isHost,
                    text,
                    now,
                    badge,
                    avatarUrl,
                    gifUrl,
                    stickerId,
                    publicUserId(member.userId)
            );
            room.messages.addLast(message);
            List<ChatMessage> evicted = List.of();
            while (room.messages.size() > MAX_MESSAGES) {
                ChatMessage oldest = room.messages.removeFirst();
                if (hasText(oldest.gifUrl())) {
                    if (evicted.isEmpty()) evicted = new ArrayList<>();
                    evicted.add(oldest);
                }
            }
            for (ChatMessage dropped : evicted) {
                deleteRoomMessageMediaQuietly(room.roomId, dropped.gifUrl());
            }
            room.lastActiveAtMs = now;
            markActiveEmitterState(room, now);
            targets = collectAllEmitters(room);
        }

        broadcastEvent(room, targets, "chat", message);
        return message;
    }

    /** Tai len anh GIF chat trong phong xem chung (chi thanh vien hop le va la Mod). */
    public String saveRoomGif(String rawRoomId, String viewerUserId, String roomToken,
                              String clientIp, MultipartFile file) {
        if (!hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản thành viên để sử dụng tính năng này.");
        }
        assertViewerAllowed(clientIp, viewerUserId);
        Room room = findActiveRoom(rawRoomId);
        String cleanUserId = viewerUserId.trim();

        synchronized (room) {
            Member member;
            if (hasText(roomToken)) {
                TokenClaims claims = verifyToken(roomToken, room.roomId);
                member = requireMember(room, claims.memberId());
                if (hasText(member.userId) && !member.userId.equals(cleanUserId)) {
                    throw new RoomForbiddenException("Token phòng không khớp với tài khoản hiện tại.");
                }
            } else {
                member = room.members.values().stream()
                        .filter(m -> cleanUserId.equals(m.userId))
                        .findFirst()
                        .orElse(null);
                if (member == null) {
                    throw new RoomForbiddenException("Bạn không phải thành viên của phòng xem chung này.");
                }
            }
            if (member.muted) {
                throw new RoomForbiddenException("Bạn đang bị tắt tiếng trong phòng xem chung này.");
            }
        }

        AdminUsersService users = adminUsers();
        if (users == null || !users.isUserIdMod(cleanUserId)) {
            throw new RoomForbiddenException("Chỉ Điều phối viên (Mod) mới được tải ảnh lên phòng xem chung.");
        }

        CommunityModels.ChatImagePayload payload = CommunityModels.validateAndReadChatImageBytes(file);
        String fileName = UUID.randomUUID().toString().replace("-", "") + "." + payload.extension();
        Path roomDir = watchRoomMediaDir(room.roomId).normalize();
        Path target = roomDir.resolve(fileName).normalize();
        if (!target.startsWith(roomDir)) {
            throw new IllegalArgumentException("Tên tệp ảnh không hợp lệ.");
        }
        try {
            Files.createDirectories(roomDir);
            Path temp = Files.createTempFile(roomDir, "room-img-", ".tmp");
            try {
                Files.write(temp, payload.bytes());
                try {
                    Files.move(temp, target, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException ex) {
                    Files.move(temp, target, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temp);
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Không lưu được tệp ảnh xuống ổ đĩa.", ex);
        }

        // Neu phong da bi dong/het han ngay trong luc dang ghi tep -> don sach ngay
        if (!rooms.containsKey(room.roomId)) {
            deleteRoomMediaDir(room.roomId);
            throw new ResourceNotFoundException("ROOM_NOT_FOUND",
                    "Không tìm thấy phòng xem chung hoặc phòng đã hết hạn.");
        }
        return "/api/v1/rooms/" + room.roomId + "/media/" + fileName;
    }

    /** Kiem tra duong dan an toan va tra ve tep anh trong thu muc watch-room-media cua phong. */
    public Path resolveRoomMediaFile(String rawRoomId, String fileName) {
        String roomId = normalizeRoomId(rawRoomId);
        if (!SAFE_ROOM_ID_DIR.matcher(roomId).matches()
                || fileName == null || !CommunityModels.SAFE_ROOM_MEDIA_FILE_NAME.matcher(fileName.trim()).matches()) {
            throw new IllegalArgumentException("Đường dẫn tệp ảnh không hợp lệ.");
        }
        Path root = watchRoomMediaRoot().normalize();
        Path roomDir = root.resolve(roomId).normalize();
        Path target = roomDir.resolve(fileName.trim()).normalize();
        if (!roomDir.startsWith(root) || !target.startsWith(roomDir)) {
            throw new IllegalArgumentException("Đường dẫn tệp GIF không hợp lệ.");
        }
        if (!Files.isRegularFile(target) || !Files.isReadable(target)) {
            return null;
        }
        return target;
    }

    /** Phat Danmaku trong mot WatchRoom cu the (chi Mod). */
    public DanmakuEvent sendDanmakuByViewer(String roomId, String viewerUserId, String clientIp, DanmakuInput input) {
        if (!hasText(viewerUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản Điều phối viên (Mod).");
        }
        assertViewerAllowed(clientIp, viewerUserId);
        String cleanUid = viewerUserId.trim();
        AdminUsersService users = adminUsers();
        if (users == null || !users.isUserIdMod(cleanUid)) {
            throw new RoomForbiddenException("Chỉ Điều phối viên (Mod) hoặc Quản trị viên mới được gửi Danmaku.");
        }
        assertDanmakuEnabled();
        Room room = findActiveRoom(roomId);
        String text = CommunityModels.sanitizeDanmakuText(input != null ? input.text() : null);
        String color = CommunityModels.sanitizeDanmakuColor(input != null ? input.color() : null);
        String senderName = "Điều phối viên";
        List<SseEmitter> targets;
        synchronized (room) {
            for (Member m : room.members.values()) {
                if (cleanUid.equals(m.userId) && hasText(m.name)) {
                    senderName = m.name;
                    break;
                }
            }
            room.lastActiveAtMs = System.currentTimeMillis();
            targets = collectAllEmitters(room);
        }
        DanmakuEvent event = new DanmakuEvent(
                UUID.randomUUID().toString(),
                "room",
                room.roomId,
                null,
                null,
                text,
                color,
                senderName,
                "mod",
                System.currentTimeMillis()
        );
        broadcastEvent(room, targets, "danmaku", event);
        return event;
    }

    /** Phat Danmaku trong mot WatchRoom cu the tu trang quan tri (Admin staff). */
    public DanmakuEvent sendDanmakuByAdmin(String roomId, DanmakuInput input, String adminDisplayName) {
        assertDanmakuEnabled();
        Room room = findActiveRoom(roomId);
        String text = CommunityModels.sanitizeDanmakuText(input != null ? input.text() : null);
        String color = CommunityModels.sanitizeDanmakuColor(input != null ? input.color() : null);
        String senderName = cleanText(adminDisplayName, 40, "Quản trị viên");
        List<SseEmitter> targets;
        synchronized (room) {
            room.lastActiveAtMs = System.currentTimeMillis();
            targets = collectAllEmitters(room);
        }
        DanmakuEvent event = new DanmakuEvent(
                UUID.randomUUID().toString(),
                "room",
                room.roomId,
                null,
                null,
                text,
                color,
                senderName,
                "mod",
                System.currentTimeMillis()
        );
        broadcastEvent(room, targets, "danmaku", event);
        return event;
    }

    /** Roi phong, dong cac SSE emitter cua thanh vien va chuyen quyen chu phong neu can. */
    public void leaveRoom(String roomId, String token) {
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        long now = System.currentTimeMillis();

        List<SseEmitter> removedEmitters = List.of();
        MembersEvent membersEvent = null;
        List<SseEmitter> remainingTargets = List.of();

        synchronized (room) {
            Member removed = removeMemberAndReassignHostLocked(room, claims.memberId());
            if (removed != null) {
                removedEmitters = new ArrayList<>(removed.emitters);
                removed.emitters.clear();
            }

            room.lastActiveAtMs = now;
            if (countConnectedEmitters(room) == 0 && room.emptySinceMs == 0L) {
                room.emptySinceMs = now;
            }
            if (!room.members.isEmpty()) {
                membersEvent = toMembersEvent(room);
                remainingTargets = collectAllEmitters(room);
            }
        }

        closeAllEmitters(removedEmitters);
        if (membersEvent != null && !remainingTargets.isEmpty()) {
            broadcastEvent(room, remainingTargets, "members", membersEvent);
        }
    }

    // ------------------------------------------------------------------ Hooks quan tri WatchRoom (AdminRoomsService)

    public List<AdminRoomSummary> listRoomSummaries() {
        evictExpiredRooms(System.currentTimeMillis());
        List<AdminRoomSummary> list = new ArrayList<>();
        for (Room room : rooms.values()) {
            synchronized (room) {
                list.add(toAdminSummary(room));
            }
        }
        list.sort(Comparator.comparingLong(AdminRoomSummary::createdAtMs).reversed());
        return List.copyOf(list);
    }

    public AdminRoomDetail getAdminRoomDetail(String roomId) {
        Room room = findActiveRoom(roomId);
        synchronized (room) {
            return new AdminRoomDetail(
                    toAdminSummary(room),
                    room.hostMemberId,
                    List.copyOf(room.bannedIps),
                    toAdminMembers(room),
                    List.copyOf(room.messages)
            );
        }
    }

    public RoomNoticeResult sendAdminNotice(String roomId, String message) {
        String cleanMsg = cleanText(requireNonBlank(message, "Nội dung thông báo không được để trống."), 300, "");
        Room room = findActiveRoom(roomId);
        long atMs = System.currentTimeMillis();
        List<SseEmitter> targets;
        synchronized (room) {
            targets = collectAllEmitters(room);
        }
        broadcastEvent(room, targets, "admin_notice", Map.of("message", cleanMsg, "atMs", atMs));
        return new RoomNoticeResult(room.roomId, cleanMsg, atMs);
    }

    public RoomControlResult controlRoomByAdmin(String roomId, String rawAction, String reason) {
        String action = hasText(rawAction) ? rawAction.trim().toLowerCase(Locale.ROOT) : "";
        if ("close".equals(action)) {
            String cleanReason = cleanText(reason, 200, "Phòng đã bị đóng bởi quản trị viên.");
            closeRoomByAdmin(roomId, cleanReason);
            return new RoomControlResult(normalizeRoomId(roomId), "close", true, false, cleanReason);
        }
        if (!"play".equals(action) && !"pause".equals(action)) {
            throw new IllegalArgumentException("Hành động quản trị phòng không hợp lệ (chỉ hỗ trợ play, pause, close).");
        }
        Room room = findActiveRoom(roomId);
        long now = System.currentTimeMillis();
        PlaybackEvent event;
        List<SseEmitter> targets;
        boolean playing;
        synchronized (room) {
            if (room.playing && room.stateUpdatedAtMs > 0L && now > room.stateUpdatedAtMs) {
                double elapsedSec = (now - room.stateUpdatedAtMs) / 1000.0;
                double rate = room.playbackRate > 0 ? room.playbackRate : 1.0;
                room.positionSec = Math.max(0.0, room.positionSec + elapsedSec * rate);
            }
            room.playing = "play".equals(action);
            room.stateUpdatedAtMs = now;
            room.lastActiveAtMs = now;
            room.stateVersion++;
            markActiveEmitterState(room, now);
            playing = room.playing;
            event = new PlaybackEvent(room.playing, room.positionSec, room.playbackRate,
                    room.stateUpdatedAtMs, now, "admin", "Quản trị viên", action, room.stateVersion);
            targets = collectAllEmitters(room);
        }
        broadcastEvent(room, targets, "playback", event);
        return new RoomControlResult(room.roomId, action, false, playing, null);
    }

    public AdminRoomMember muteMemberByAdmin(String roomId, String memberId, boolean muted) {
        Room room = findActiveRoom(roomId);
        AdminRoomMember view;
        List<SseEmitter> targets;
        synchronized (room) {
            Member member = requireAdminMember(room, memberId);
            applyMemberMuteLocked(room, member, muted);
            targets = collectAllEmitters(room);
            view = toAdminMember(room, member);
        }
        broadcastEvent(room, targets, "member_muted",
                Map.of("memberId", memberId, "muted", muted, "actorRole", "admin"));
        return view;
    }

    public AdminRoomMember voiceMuteMemberByAdmin(String roomId, String memberId, boolean voiceMuted) {
        Room room = findActiveRoom(roomId);
        AdminRoomMember view;
        List<SseEmitter> targets;
        boolean voiceActive;
        synchronized (room) {
            Member member = requireAdminMember(room, memberId);
            applyMemberVoiceMuteLocked(room, member, voiceMuted);
            voiceActive = member.voiceActive;
            targets = collectAllEmitters(room);
            view = toAdminMember(room, member);
        }
        broadcastEvent(room, targets, "member_voice_muted",
                Map.of("memberId", memberId, "voiceMuted", voiceMuted, "voiceActive", voiceActive, "actorRole", "admin"));
        return view;
    }

    public MemberView voiceMuteMemberByHost(String roomId, String viewerUserId, String token, ModerateMemberInput input) {
        if (input == null || !hasText(input.memberId())) {
            throw new IllegalArgumentException("Thiếu mã thành viên cần thao tác.");
        }
        String cleanUserId = cleanText(viewerUserId, 80, null);
        if (!hasText(cleanUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản để quản lý phòng.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        String targetMemberId = input.memberId().trim();
        AdminUsersService users = adminUsers();

        MemberView view;
        boolean nextVoiceMuted;
        boolean voiceActive;
        List<SseEmitter> targets;
        synchronized (room) {
            Member actor = requireMember(room, claims.memberId());
            boolean isMod = users != null && users.isUserIdMod(cleanUserId);
            boolean isOwner = cleanUserId.equals(room.ownerUserId);
            if (!isOwner && !isMod) {
                throw new RoomForbiddenException("Chỉ chủ phòng hoặc Mod mới có quyền cấm mic thành viên.");
            }
            Member target = requireModerationTargetLocked(room, actor, targetMemberId, cleanUserId, isMod, users);
            nextVoiceMuted = input.muted() != null ? input.muted() : !target.voiceMuted;
            applyMemberVoiceMuteLocked(room, target, nextVoiceMuted);
            voiceActive = target.voiceActive;
            targets = collectAllEmitters(room);
            view = toMemberView(room, target, users);
        }
        String actorRole = (users != null && users.isUserIdMod(cleanUserId) && !cleanUserId.equals(room.ownerUserId))
                ? "mod" : "owner";
        broadcastEvent(room, targets, "member_voice_muted",
                Map.of("memberId", targetMemberId, "voiceMuted", nextVoiceMuted,
                        "voiceActive", voiceActive, "actorRole", actorRole));
        return view;
    }

    public MemberView updateVoiceState(String roomId, String token, VoiceStateInput input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu trạng thái mic.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        boolean wantActive = Boolean.TRUE.equals(input.active());
        AdminUsersService users = adminUsers();

        MemberView view;
        List<SseEmitter> targets;
        synchronized (room) {
            Member member = requireMember(room, claims.memberId());
            if (wantActive) {
                if (!room.voiceCapable) {
                    throw new RoomForbiddenException("Chỉ phòng do VIP hoặc Điều phối viên (Mod) tạo mới hỗ trợ trò chuyện giọng nói.");
                }
                if (!room.voiceEnabled) {
                    throw new RoomForbiddenException("Chủ phòng hiện đang tắt tính năng voice của phòng này.");
                }
                if (member.voiceMuted) {
                    throw new RoomForbiddenException("Bạn đang bị chủ phòng hoặc Mod tắt mic trong phòng này.");
                }
                if (users != null && hasText(member.userId)) {
                    String banExp = users.activeVoiceBanExpiresAtForUser(member.userId);
                    if (banExp != null) {
                        String reason = users.activeVoiceBanReasonForUser(member.userId);
                        throw new RoomForbiddenException(hasText(reason)
                                ? "Tài khoản đang bị quản trị viên khóa mic (" + reason + ")."
                                : "Tài khoản đang bị quản trị viên khóa mic tạm thời.");
                    }
                }
                if (room.unlimitedMembers) {
                    long activeCount = room.members.values().stream()
                            .filter(m -> m.voiceActive && !m.memberId.equals(member.memberId))
                            .count();
                    if (activeCount >= MAX_VOICE_SPEAKERS_UNLIMITED) {
                        throw new RoomCapacityException("Đã đạt giới hạn tối đa " + MAX_VOICE_SPEAKERS_UNLIMITED + " người bật mic cùng lúc.");
                    }
                }
            }
            long now = System.currentTimeMillis();
            if (!checkAndRecordRateLimit(member.voiceStateTimestamps, VOICE_STATE_RATE_LIMIT, VOICE_STATE_WINDOW_MS, now)) {
                throw new ChatRateLimitException("Bật/tắt mic quá nhanh, vui lòng chờ giây lát.");
            }
            member.voiceActive = wantActive;
            room.lastActiveAtMs = now;
            targets = collectAllEmitters(room);
            view = toMemberView(room, member, users);
        }
        broadcastEvent(room, targets, "voice_state",
                Map.of("memberId", view.memberId(), "voiceActive", view.voiceActive()));
        return view;
    }

    public boolean relayVoiceSignal(String roomId, String token, VoiceSignalInput input) {
        if (input == null || !hasText(input.targetMemberId()) || !hasText(input.type())) {
            throw new IllegalArgumentException("Thiếu thông tin tín hiệu WebRTC (targetMemberId, type).");
        }
        String cleanType = input.type().trim().toLowerCase(Locale.ROOT);
        if (!VALID_VOICE_SIGNAL_TYPES.contains(cleanType)) {
            throw new IllegalArgumentException("Loại tín hiệu voice không hợp lệ.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        validateVoiceSignalPayload(cleanType, input.payload());
        String targetMemberId = input.targetMemberId().trim();

        long now = System.currentTimeMillis();
        Map<String, Object> eventPayload = new java.util.LinkedHashMap<>();
        List<SseEmitter> targetEmitters = List.of();
        synchronized (room) {
            Member sender = requireMember(room, claims.memberId());
            if (!room.voiceCapable || !room.voiceEnabled) {
                throw new RoomForbiddenException("Tính năng voice hiện không khả dụng trong phòng này.");
            }
            if (sender.voiceMuted) {
                throw new RoomForbiddenException("Bạn không có quyền gửi tín hiệu thoại lúc này.");
            }
            AdminUsersService users = adminUsers();
            if (users != null && hasText(sender.userId)
                    && users.activeVoiceBanExpiresAtForUser(sender.userId) != null) {
                throw new RoomForbiddenException("Bạn không có quyền gửi tín hiệu thoại lúc này.");
            }
            if (!checkAndRecordRateLimit(sender.voiceSignalTimestamps, VOICE_SIGNAL_RATE_LIMIT, VOICE_SIGNAL_WINDOW_MS, now)) {
                throw new ChatRateLimitException("Gửi tín hiệu thoại quá nhanh, vui lòng chờ giây lát.");
            }
            if (sender.memberId.equals(targetMemberId)) {
                return false;
            }
            Member target = room.members.get(targetMemberId);
            if (target == null) {
                return false;
            }
            eventPayload.put("fromMemberId", sender.memberId);
            eventPayload.put("targetMemberId", targetMemberId);
            eventPayload.put("type", cleanType);
            eventPayload.put("payload", input.payload());
            if (target.emitters.isEmpty()) {
                enqueuePendingVoiceSignalLocked(target, Map.copyOf(eventPayload), now);
                return false;
            }
            targetEmitters = List.copyOf(target.emitters);
        }

        return sendVoiceSignalToTarget(room, targetMemberId, targetEmitters, Map.copyOf(eventPayload), now);
    }

    private static void enqueuePendingVoiceSignalLocked(Member target, Map<String, Object> eventPayload, long now) {
        // Luu tam tin hieu khi ben nhan dang reconnect SSE de khong mat offer/ICE.
        while (!target.pendingVoiceSignals.isEmpty()
                && now - target.pendingVoiceSignals.peekFirst().createdAtMs() > VOICE_SIGNAL_TTL_MS) {
            target.pendingVoiceSignals.pollFirst();
        }
        while (target.pendingVoiceSignals.size() >= MAX_PENDING_VOICE_SIGNALS) {
            // Uu tien loai bo ICE cu truoc de khong lam roi offer/answer khi trickle nhieu candidate.
            PendingVoiceSignal oldestIce = null;
            for (PendingVoiceSignal sig : target.pendingVoiceSignals) {
                Object typeObj = sig.payload().get("type");
                if ("ice".equals(typeObj) || "ice_batch".equals(typeObj)) {
                    oldestIce = sig;
                    break;
                }
            }
            if (oldestIce != null) {
                target.pendingVoiceSignals.remove(oldestIce);
            } else {
                target.pendingVoiceSignals.pollFirst();
            }
        }
        target.pendingVoiceSignals.addLast(new PendingVoiceSignal(eventPayload, now));
    }

    private boolean sendVoiceSignalToTarget(
            Room room,
            String targetMemberId,
            List<SseEmitter> targetEmitters,
            Map<String, Object> eventPayload,
            long now
    ) {
        int delivered = 0;
        for (SseEmitter emitter : targetEmitters) {
            try {
                emitter.send(SseEmitter.event()
                        .name("voice_signal")
                        .data(eventPayload, MediaType.APPLICATION_JSON));
                delivered++;
            } catch (IOException | IllegalStateException ex) {
                removeDeadEmitter(room, emitter);
                try {
                    emitter.complete();
                } catch (RuntimeException ignored) {
                    // Bo qua loi khi dong emitter da ngat ket noi
                }
            }
        }
        if (delivered > 0) {
            return true;
        }
        synchronized (room) {
            Member target = room.members.get(targetMemberId);
            if (target != null) {
                enqueuePendingVoiceSignalLocked(target, eventPayload, now);
            }
        }
        return false;
    }

    /** Dong bo ngay trang thai khoa mic tu Admin vao cac phong xem chung dang hoat dong. */
    public void syncUserVoiceBan(String userId, String voiceBanExpiresAt, String voiceBanReason) {
        if (!hasText(userId)) {
            return;
        }
        String cleanUserId = userId.trim();
        for (Room room : rooms.values()) {
            List<String> affectedMemberIds = new ArrayList<>();
            List<SseEmitter> targets = List.of();
            synchronized (room) {
                for (Member m : room.members.values()) {
                    if (cleanUserId.equals(m.userId)) {
                        if (hasText(voiceBanExpiresAt)) {
                            m.voiceActive = false;
                        }
                        affectedMemberIds.add(m.memberId);
                    }
                }
                if (!affectedMemberIds.isEmpty()) {
                    targets = collectAllEmitters(room);
                }
            }
            if (!affectedMemberIds.isEmpty() && !targets.isEmpty()) {
                for (String mid : affectedMemberIds) {
                    Map<String, Object> payload = new java.util.LinkedHashMap<>();
                    payload.put("memberId", mid);
                    payload.put("voiceBanExpiresAt", voiceBanExpiresAt != null ? voiceBanExpiresAt : "");
                    payload.put("voiceBanReason", voiceBanReason != null ? voiceBanReason : "");
                    payload.put("voiceActive", false);
                    broadcastEvent(room, targets, "user_voice_ban", payload);
                }
            }
        }
    }

    public MemberView muteMemberByHost(String roomId, String viewerUserId, String token, ModerateMemberInput input) {
        if (input == null || !hasText(input.memberId())) {
            throw new IllegalArgumentException("Thiếu mã thành viên cần thao tác.");
        }
        String cleanUserId = cleanText(viewerUserId, 80, null);
        if (!hasText(cleanUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản để quản lý phòng.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        String targetMemberId = input.memberId().trim();
        AdminUsersService users = adminUsers();

        MemberView view;
        boolean nextMuted;
        List<SseEmitter> targets;
        synchronized (room) {
            Member actor = requireMember(room, claims.memberId());
            boolean isMod = users != null && users.isUserIdMod(cleanUserId);
            boolean isOwner = cleanUserId.equals(room.ownerUserId);
            if (!isOwner && !isMod) {
                throw new RoomForbiddenException("Chỉ chủ phòng hoặc Mod mới có quyền cấm chat thành viên.");
            }
            Member target = requireModerationTargetLocked(room, actor, targetMemberId, cleanUserId, isMod, users);
            nextMuted = input.muted() != null ? input.muted() : !target.muted;
            applyMemberMuteLocked(room, target, nextMuted);
            targets = collectAllEmitters(room);
            view = toMemberView(room, target, users);
        }
        String actorRole = (users != null && users.isUserIdMod(cleanUserId) && !cleanUserId.equals(room.ownerUserId))
                ? "mod" : "owner";
        broadcastEvent(room, targets, "member_muted",
                Map.of("memberId", targetMemberId, "muted", nextMuted, "actorRole", actorRole));
        return view;
    }

    public void kickMemberByAdmin(String roomId, String memberId, boolean banIp, String reason) {
        Room room = findActiveRoom(roomId);
        String cleanReason = cleanText(reason, 200, "Bạn đã bị mời khỏi phòng bởi quản trị viên.");
        applyMemberKick(room, memberId, banIp, cleanReason, "admin");
    }

    public void kickMemberByHost(String roomId, String viewerUserId, String token, ModerateMemberInput input) {
        if (input == null || !hasText(input.memberId())) {
            throw new IllegalArgumentException("Thiếu mã thành viên cần mời khỏi phòng.");
        }
        String cleanUserId = cleanText(viewerUserId, 80, null);
        if (!hasText(cleanUserId)) {
            throw new UnauthorizedException("Vui lòng đăng nhập tài khoản để quản lý phòng.");
        }
        Room room = findActiveRoom(roomId);
        TokenClaims claims = verifyToken(token, room.roomId);
        String targetMemberId = input.memberId().trim();
        AdminUsersService users = adminUsers();
        boolean isMod = users != null && users.isUserIdMod(cleanUserId);
        boolean isOwner = cleanUserId.equals(room.ownerUserId);

        synchronized (room) {
            Member actor = requireMember(room, claims.memberId());
            if (!isOwner && !isMod) {
                throw new RoomForbiddenException("Chỉ chủ phòng hoặc Mod mới có quyền mời người xem khỏi phòng.");
            }
            requireModerationTargetLocked(room, actor, targetMemberId, cleanUserId, isMod, users);
        }

        String actorRole = isMod && !isOwner ? "mod" : "owner";
        String defaultReason = "mod".equals(actorRole)
                ? "Bạn đã bị Mod mời khỏi phòng xem chung này."
                : "Bạn đã bị chủ phòng mời khỏi phòng xem chung này.";
        String cleanReason = cleanText(input.reason(), 200, defaultReason);
        applyMemberKick(room, targetMemberId, false, cleanReason, actorRole);
    }

    private static void applyMemberVoiceMuteLocked(Room room, Member target, boolean voiceMuted) {
        target.voiceMuted = voiceMuted;
        if (voiceMuted) {
            target.voiceActive = false;
        }
        if (hasText(target.userId)) {
            if (voiceMuted) {
                room.voiceMutedUserIds.add(target.userId);
            } else {
                room.voiceMutedUserIds.remove(target.userId);
            }
        }
    }

    private static void applyMemberMuteLocked(Room room, Member target, boolean muted) {
        target.muted = muted;
        if (hasText(target.userId)) {
            if (muted) {
                room.mutedUserIds.add(target.userId);
            } else {
                room.mutedUserIds.remove(target.userId);
            }
        }
    }

    private static Member requireModerationTargetLocked(Room room, Member actor, String targetMemberId,
                                                        String actorUserId, boolean actorIsMod,
                                                        AdminUsersService users) {
        Member target = requireAdminMember(room, targetMemberId);
        if (target.memberId.equals(actor.memberId)
                || (hasText(target.userId) && target.userId.equals(actorUserId))) {
            throw new IllegalArgumentException("Không thể tự thực hiện thao tác này với chính mình.");
        }
        boolean targetIsOwner = hasText(target.userId) && target.userId.equals(room.ownerUserId);
        boolean targetIsMod = hasText(target.userId) && users != null && users.isUserIdMod(target.userId);
        if (targetIsOwner || (!actorIsMod && targetIsMod)) {
            throw new RoomForbiddenException("Không thể cấm chat hoặc mời chủ phòng / Mod khỏi phòng.");
        }
        return target;
    }

    private void applyMemberKick(Room room, String memberId, boolean banIp, String cleanReason, String actorRole) {
        List<SseEmitter> allBeforeClose;
        List<SseEmitter> kickedEmitters;
        List<SseEmitter> remainingTargets = List.of();
        MembersEvent membersEvent = null;
        synchronized (room) {
            Member removed = room.members.remove(memberId);
            if (removed == null) {
                throw new ResourceNotFoundException("MEMBER_NOT_FOUND", "Không tìm thấy thành viên trong phòng.");
            }
            room.kickedMemberIds.add(memberId);
            if (hasText(removed.userId) && !removed.userId.equals(room.ownerUserId)) {
                room.kickedUserIds.add(removed.userId);
            }
            if (banIp && hasText(removed.ip)) {
                room.bannedIps.add(removed.ip);
            }
            kickedEmitters = new ArrayList<>(removed.emitters);
            removed.emitters.clear();
            if (countConnectedEmitters(room) == 0 && room.emptySinceMs == 0L) {
                room.emptySinceMs = System.currentTimeMillis();
            }
            if (memberId.equals(room.hostMemberId) && !room.members.isEmpty()) {
                room.members.values().stream()
                        .min(Comparator.comparingLong(m -> m.joinOrder))
                        .ifPresent(next -> room.hostMemberId = next.memberId);
            }
            allBeforeClose = collectAllEmitters(room);
            allBeforeClose.addAll(kickedEmitters);
            if (!room.members.isEmpty()) {
                membersEvent = toMembersEvent(room);
                remainingTargets = collectAllEmitters(room);
            }
        }
        broadcastEvent(room, allBeforeClose, "member_kicked",
                Map.of("memberId", memberId, "reason", cleanReason, "actorRole", actorRole));
        enqueueCloseEmitters(room, kickedEmitters);
        if (membersEvent != null && !remainingTargets.isEmpty()) {
            broadcastEvent(room, remainingTargets, "members", membersEvent);
        }
    }

    public void deleteChatMessageByAdmin(String roomId, String messageId) {
        Room room = findActiveRoom(roomId);
        List<SseEmitter> targets;
        ChatMessage removed = null;
        synchronized (room) {
            var it = room.messages.iterator();
            while (it.hasNext()) {
                ChatMessage current = it.next();
                if (current.id().equals(messageId)) {
                    removed = current;
                    it.remove();
                    break;
                }
            }
            if (removed == null) {
                throw new ResourceNotFoundException("MESSAGE_NOT_FOUND", "Không tìm thấy tin nhắn cần xoá.");
            }
            deleteRoomMessageMediaQuietly(room.roomId, removed.gifUrl());
            targets = collectAllEmitters(room);
        }
        broadcastEvent(room, targets, "chat_deleted", Map.of("messageId", messageId));
    }

    public void clearChatByAdmin(String roomId) {
        Room room = findActiveRoom(roomId);
        List<SseEmitter> targets;
        synchronized (room) {
            for (ChatMessage msg : room.messages) {
                deleteRoomMessageMediaQuietly(room.roomId, msg.gifUrl());
            }
            room.messages.clear();
            targets = collectAllEmitters(room);
        }
        broadcastEvent(room, targets, "chat_cleared", Map.of());
    }

    public void closeRoomByAdmin(String roomId, String reason) {
        Room room = findActiveRoom(roomId);
        String cleanReason = cleanText(reason, 200, "Phòng đã bị đóng bởi quản trị viên.");
        closeRoomInternal(room, cleanReason);
    }

    private void closeRoomInternal(Room room, String reason) {
        List<SseEmitter> targets;
        synchronized (room) {
            targets = collectAllEmitters(room);
            clearAllEmitters(room);
        }
        rooms.remove(room.roomId, room);
        broadcastEvent(room, targets, "room_closed", Map.of("reason", reason));
        enqueueCloseEmitters(room, targets);
        deleteRoomMediaDir(room.roomId);
    }

    // ------------------------------------------------------------------ Heartbeat & don dep phong het han

    private void runDisconnectSweep() {
        try {
            evictDisconnectedMembers(System.currentTimeMillis());
        } catch (Throwable ex) {
            log.warn("[watch-room] Loi khi don thanh vien mat ket noi: {}", ex.getMessage());
        }
    }

    void evictDisconnectedMembers(long now) {
        for (Room room : rooms.values()) {
            MembersEvent event = null;
            List<SseEmitter> targets = List.of();
            synchronized (room) {
                List<String> staleIds = new ArrayList<>();
                for (Member member : room.members.values()) {
                    if (member.emitters.isEmpty()
                            && member.disconnectedAtMs > 0L
                            && now - member.disconnectedAtMs >= DISCONNECT_LEAVE_MS) {
                        staleIds.add(member.memberId);
                    }
                }
                if (!staleIds.isEmpty()) {
                    for (String staleId : staleIds) {
                        removeMemberAndReassignHostLocked(room, staleId);
                    }
                    if (countConnectedEmitters(room) == 0 && room.emptySinceMs == 0L) {
                        room.emptySinceMs = now;
                    }
                    if (!room.members.isEmpty()) {
                        event = toMembersEvent(room);
                        targets = collectAllEmitters(room);
                    }
                }
            }
            if (event != null && !targets.isEmpty()) {
                broadcastEvent(room, targets, "members", event);
            }
        }
    }

    private static Member removeMemberAndReassignHostLocked(Room room, String memberId) {
        Member removed = room.members.remove(memberId);
        if (memberId != null && memberId.equals(room.hostMemberId) && !room.members.isEmpty()) {
            Member nextHost = room.members.values().stream()
                    .sorted(Comparator
                            .comparing((Member m) -> m.emitters.isEmpty())
                            .thenComparingLong(m -> m.joinOrder))
                    .findFirst()
                    .orElse(null);
            if (nextHost != null) {
                room.hostMemberId = nextHost.memberId;
            }
        }
        return removed;
    }

    private void runHeartbeatAndEviction() {
        try {
            long now = System.currentTimeMillis();
            evictDisconnectedMembers(now);
            evictExpiredRooms(now);
            sendHeartbeat(now);
        } catch (Throwable ex) {
            log.warn("[watch-room] Loi khi gui heartbeat hoac don phong het han: {}", ex.getMessage());
        }
    }

    void sendHeartbeat(long now) {
        for (Room room : rooms.values()) {
            List<SseEmitter> targets;
            PingEvent ping;
            synchronized (room) {
                targets = collectAllEmitters(room);
                ping = new PingEvent(
                        now,
                        room.playing,
                        room.positionSec,
                        room.playbackRate,
                        room.stateUpdatedAtMs,
                        room.serverIndex,
                        room.episodeIndex,
                        room.stateVersion
                );
            }
            if (!targets.isEmpty()) {
                broadcastEvent(room, targets, "ping", ping);
            }
        }
    }

    void evictExpiredRooms(long now) {
        for (var entry : rooms.entrySet()) {
            Room room = entry.getValue();
            boolean expired;
            List<SseEmitter> emittersToClose = List.of();
            synchronized (room) {
                expired = isExpired(room, now);
                if (expired) {
                    emittersToClose = collectAllEmitters(room);
                    clearAllEmitters(room);
                }
            }
            if (expired && rooms.remove(entry.getKey(), room)) {
                closeAllEmitters(emittersToClose);
                deleteRoomMediaDir(room.roomId);
            }
        }
    }

    // ------------------------------------------------------------------ Helpers quan ly phong va SSE

    private Room allocateRoom(String movieSlug, String provider, String movieName, String posterUrl,
                              int serverIndex, int episodeIndex, String episodeName,
                              PasswordHash passwordHash, String controlMode,
                              String hostMemberId, String ownerUserId, String ownerName,
                              boolean isPublic, boolean unlimitedMembers,
                              boolean voiceCapable, boolean voiceEnabled,
                              String hostBgUrl, Member hostMember, int maxMembers, long now) {
        for (int attempt = 0; attempt < 25; attempt++) {
            String candidateId = generateRoomId();
            Room candidate = new Room(
                    candidateId, movieSlug, provider, movieName, posterUrl,
                    serverIndex, episodeIndex, episodeName,
                    passwordHash, controlMode, hostMemberId, ownerUserId, ownerName,
                    isPublic, unlimitedMembers, voiceCapable, voiceEnabled, hostBgUrl, maxMembers, now
            );
            candidate.members.put(hostMemberId, hostMember);
            if (rooms.putIfAbsent(candidateId, candidate) == null) {
                return candidate;
            }
        }
        throw new RoomCapacityException("Không thể cấp mã phòng xem chung lúc này, vui lòng thử lại.");
    }

    private Room findActiveRoom(String rawRoomId) {
        String normalized = normalizeRoomId(rawRoomId);
        if (normalized.isEmpty()) {
            throw new ResourceNotFoundException("ROOM_NOT_FOUND",
                    "Không tìm thấy phòng xem chung hoặc phòng đã hết hạn.");
        }
        Room room = rooms.get(normalized);
        if (room == null) {
            throw new ResourceNotFoundException("ROOM_NOT_FOUND",
                    "Không tìm thấy phòng xem chung hoặc phòng đã hết hạn.");
        }
        long now = System.currentTimeMillis();
        boolean expired;
        List<SseEmitter> emittersToClose = List.of();
        synchronized (room) {
            expired = isExpired(room, now);
            if (expired) {
                emittersToClose = collectAllEmitters(room);
                clearAllEmitters(room);
            }
        }
        if (expired) {
            rooms.remove(normalized, room);
            closeAllEmitters(emittersToClose);
            deleteRoomMediaDir(room.roomId);
            throw new ResourceNotFoundException("ROOM_NOT_FOUND",
                    "Không tìm thấy phòng xem chung hoặc phòng đã hết hạn.");
        }
        return room;
    }

    private int countActiveOwnedRooms(String ownerUserId) {
        if (!hasText(ownerUserId)) {
            return 0;
        }
        int count = 0;
        for (Room room : rooms.values()) {
            if (ownerUserId.equals(room.ownerUserId)) {
                count += 1;
            }
        }
        return count;
    }

    private static boolean isExpired(Room room, long now) {
        if (room.emptySinceMs > 0L && now - room.emptySinceMs >= EMPTY_ROOM_TTL_MS) {
            return true;
        }
        return now - room.lastActiveAtMs >= ROOM_IDLE_TTL_MS;
    }

    private static int countConnectedEmitters(Room room) {
        int total = 0;
        for (Member member : room.members.values()) {
            total += member.emitters.size();
        }
        return total;
    }

    private static void markActiveEmitterState(Room room, long now) {
        if (countConnectedEmitters(room) > 0) {
            room.emptySinceMs = 0L;
        } else if (room.emptySinceMs == 0L) {
            room.emptySinceMs = now;
        }
    }

    private Member requireMember(Room room, String memberId) {
        Member member = room.members.get(memberId);
        if (member == null) {
            throw new RoomTokenException("Thành viên không còn trong phòng xem chung.");
        }
        if (hasText(member.userId)) {
            AdminUsersService users = adminUsers();
            if (users != null) {
                long minEpoch = users.sessionMinEpochForUser(member.userId);
                if (minEpoch > member.sessionEpochAtJoin) {
                    throw UnauthorizedException.sessionReplaced(
                            "SESSION_REPLACED: Tài khoản vừa được đăng nhập từ thiết bị hoặc trình duyệt khác.");
                }
            }
        }
        return member;
    }

    private Member requireControlPermission(Room room, String memberId, String deniedMessage) {
        Member member = requireMember(room, memberId);
        boolean isHost = memberId.equals(room.hostMemberId);
        if (!isHost && !"everyone".equals(room.controlMode)) {
            throw new RoomForbiddenException(deniedMessage);
        }
        return member;
    }

    private void handleEmitterClosed(Room room, Member member, SseEmitter emitter) {
        boolean removed = member.emitters.remove(emitter);
        if (!removed) {
            return;
        }
        MembersEvent event = null;
        List<SseEmitter> targets = List.of();
        synchronized (room) {
            long now = System.currentTimeMillis();
            if (countConnectedEmitters(room) == 0 && room.emptySinceMs == 0L) {
                room.emptySinceMs = now;
            }
            if (member.emitters.isEmpty() && room.members.containsKey(member.memberId)) {
                member.disconnectedAtMs = now;
                event = toMembersEvent(room);
                targets = collectAllEmitters(room);
            }
        }
        if (event != null && !targets.isEmpty()) {
            broadcastEvent(room, targets, "members", event);
        }
    }

    private static ThreadPoolExecutor[] createSseDispatchLanes() {
        ThreadPoolExecutor[] lanes = new ThreadPoolExecutor[SSE_DISPATCH_LANES];
        for (int i = 0; i < SSE_DISPATCH_LANES; i++) {
            final int laneIndex = i;
            lanes[i] = new ThreadPoolExecutor(
                    1, 1,
                    0L, TimeUnit.MILLISECONDS,
                    new ArrayBlockingQueue<>(SSE_DISPATCH_QUEUE_CAPACITY),
                    runnable -> {
                        Thread thread = new Thread(runnable, "watch-room-sse-dispatch-" + laneIndex);
                        thread.setDaemon(true);
                        return thread;
                    },
                    new ThreadPoolExecutor.AbortPolicy()
            );
        }
        return lanes;
    }

    private void broadcastEvent(Room room, List<SseEmitter> targets, String eventName, Object payload) {
        if (targets.isEmpty()) {
            return;
        }
        // Chia lane theo roomId de giu thu tu su kien trong phong ma khong chan luong HTTP hay heartbeat
        List<SseEmitter> snapshot = List.copyOf(targets);
        dispatchToRoomLane(room.roomId, eventName,
                () -> sendEventToTargets(room, snapshot, eventName, payload), null);
    }

    private void sendEventToTargets(Room room, List<SseEmitter> targets, String eventName, Object payload) {
        for (SseEmitter emitter : targets) {
            try {
                emitter.send(SseEmitter.event()
                        .name(eventName)
                        .data(payload, MediaType.APPLICATION_JSON));
            } catch (IOException | IllegalStateException ex) {
                removeDeadEmitter(room, emitter);
                try {
                    emitter.complete();
                } catch (RuntimeException ignored) {
                    // Bo qua loi khi dong emitter da ngat ket noi
                }
            }
        }
    }

    private void enqueueCloseEmitters(Room room, List<SseEmitter> emitters) {
        if (emitters.isEmpty()) {
            return;
        }
        List<SseEmitter> snapshot = List.copyOf(emitters);
        // Dong sau su kien member_kicked / room_closed tren cung lane de tranh complete truoc khi gui xong
        dispatchToRoomLane(room.roomId, "close",
                () -> closeAllEmitters(snapshot), () -> closeAllEmitters(snapshot));
    }

    private void dispatchToRoomLane(String roomId, String eventName, Runnable task, Runnable onRejected) {
        ThreadPoolExecutor lane = sseDispatchLanes[Math.floorMod(roomId.hashCode(), sseDispatchLanes.length)];
        if (lane.isShutdown()) {
            if (onRejected != null) {
                onRejected.run();
            }
            return;
        }
        if ("ping".equals(eventName) && lane.getQueue().remainingCapacity() < SSE_PING_RESERVE_SLOTS) {
            // Nhuong cho trong hang doi cho su kien dong bo va chat khi phong dang nghen
            return;
        }
        try {
            lane.execute(task);
        } catch (RejectedExecutionException ex) {
            if ("ping".equals(eventName)) {
                log.debug("[watch-room] Bo qua ping SSE vi lane phong {} dang day.", roomId);
            } else {
                log.warn("[watch-room] Hang doi SSE phong {} day, bo qua su kien {}.", roomId, eventName);
            }
            if (onRejected != null) {
                onRejected.run();
            }
        }
    }

    private void removeDeadEmitter(Room room, SseEmitter dead) {
        MembersEvent event = null;
        List<SseEmitter> targets = List.of();
        synchronized (room) {
            long now = System.currentTimeMillis();
            boolean wentOffline = false;
            for (Member member : room.members.values()) {
                if (member.emitters.remove(dead) && member.emitters.isEmpty()) {
                    member.disconnectedAtMs = now;
                    wentOffline = true;
                }
            }
            if (countConnectedEmitters(room) == 0 && room.emptySinceMs == 0L) {
                room.emptySinceMs = now;
            }
            if (wentOffline) {
                event = toMembersEvent(room);
                targets = collectAllEmitters(room);
            }
        }
        if (event != null && !targets.isEmpty()) {
            for (SseEmitter target : targets) {
                try {
                    target.send(SseEmitter.event()
                            .name("members")
                            .data(event, MediaType.APPLICATION_JSON));
                } catch (IOException | IllegalStateException ignored) {
                    // Tranh de quy vo han neu emitter khac cung da ngat
                }
            }
        }
    }

    private static List<SseEmitter> collectAllEmitters(Room room) {
        List<SseEmitter> result = new ArrayList<>();
        for (Member member : room.members.values()) {
            result.addAll(member.emitters);
        }
        return result;
    }

    private static List<SseEmitter> collectOtherEmitters(Room room, String excludedMemberId) {
        List<SseEmitter> result = new ArrayList<>();
        for (Member member : room.members.values()) {
            if (!member.memberId.equals(excludedMemberId)) {
                result.addAll(member.emitters);
            }
        }
        return result;
    }

    private static List<SseEmitter> collectOtherEmittersExcluding(Room room, SseEmitter excluded) {
        List<SseEmitter> result = new ArrayList<>();
        for (Member member : room.members.values()) {
            for (SseEmitter emitter : member.emitters) {
                if (emitter != excluded) {
                    result.add(emitter);
                }
            }
        }
        return result;
    }

    private static void clearAllEmitters(Room room) {
        for (Member member : room.members.values()) {
            member.emitters.clear();
        }
    }

    private static void closeAllEmitters(List<SseEmitter> emitters) {
        for (SseEmitter emitter : emitters) {
            try {
                emitter.complete();
            } catch (RuntimeException ignored) {
                // Bo qua loi khi don dep emitter
            }
        }
    }

    private PublicRoomInfo toPublicRoomInfo(Room room, String viewerUserId) {
        String cleanViewerId = cleanText(viewerUserId, 80, null);
        boolean isOwner = cleanViewerId != null && cleanViewerId.equals(room.ownerUserId);
        return new PublicRoomInfo(
                room.roomId,
                room.passwordHash != null,
                room.movieSlug,
                room.provider,
                room.movieName,
                room.posterUrl,
                room.serverIndex,
                room.episodeIndex,
                room.episodeName,
                room.controlMode,
                room.members.size(),
                room.maxMembers,
                room.createdAtMs,
                room.isPublic,
                isOwner,
                room.unlimitedMembers,
                room.ownerName,
                room.voiceCapable,
                room.voiceEnabled
        );
    }

    private RoomSnapshot toSnapshot(Room room, long now, String viewerUserId) {
        String cleanViewerId = cleanText(viewerUserId, 80, null);
        boolean isOwner = cleanViewerId != null && cleanViewerId.equals(room.ownerUserId);
        int maxSpeakers = room.voiceCapable
                ? (room.unlimitedMembers ? MAX_VOICE_SPEAKERS_UNLIMITED : room.maxMembers)
                : 0;
        return new RoomSnapshot(
                room.roomId,
                room.passwordHash != null,
                room.movieSlug,
                room.provider,
                room.movieName,
                room.posterUrl,
                room.serverIndex,
                room.episodeIndex,
                room.episodeName,
                room.playing,
                room.positionSec,
                room.playbackRate,
                room.stateUpdatedAtMs,
                room.controlMode,
                room.hostMemberId,
                room.maxMembers,
                toMemberViews(room),
                List.copyOf(room.messages),
                now,
                room.hostBgUrl,
                room.isPublic,
                isOwner,
                room.unlimitedMembers,
                room.voiceCapable,
                room.voiceEnabled,
                maxSpeakers,
                room.stateVersion
        );
    }

    private MembersEvent toMembersEvent(Room room) {
        return new MembersEvent(room.hostMemberId, toMemberViews(room));
    }

    private List<MemberView> toMemberViews(Room room) {
        AdminUsersService users = adminUsers();
        return room.members.values().stream()
                .sorted(Comparator.comparingLong(m -> m.joinOrder))
                .map(m -> toMemberView(room, m, users))
                .toList();
    }

    private MemberView toMemberView(Room room, Member m, AdminUsersService users) {
        String badge = (users != null && hasText(m.userId))
                ? users.resolveCommunityBadgeByUserId(m.userId)
                : m.badge;
        String avatarUrl = (users != null && hasText(m.userId))
                ? users.resolveAvatarUrlByUserId(m.userId)
                : m.avatarUrl;
        String voiceBanExp = (users != null && hasText(m.userId))
                ? users.activeVoiceBanExpiresAtForUser(m.userId)
                : null;
        return new MemberView(
                m.memberId,
                m.name,
                m.color,
                m.memberId.equals(room.hostMemberId),
                !m.emitters.isEmpty(),
                badge,
                avatarUrl,
                m.muted,
                m.voiceMuted,
                m.voiceActive,
                voiceBanExp,
                publicUserId(m.userId)
        );
    }

    private static String publicUserId(String userId) {
        if (!hasText(userId)) {
            return null;
        }
        String trimmed = userId.trim();
        return trimmed.startsWith("guest:") ? null : trimmed;
    }

    // ------------------------------------------------------------------ Bao mat: Ma phong, PBKDF2 & HMAC Token

    private String generateRoomId() {
        StringBuilder sb = new StringBuilder(ROOM_ID_LENGTH);
        for (int i = 0; i < ROOM_ID_LENGTH; i++) {
            sb.append(ROOM_ID_ALPHABET.charAt(random.nextInt(ROOM_ID_ALPHABET.length())));
        }
        return sb.toString();
    }

    private static String normalizeRoomId(String raw) {
        return raw == null ? "" : raw.trim().toUpperCase(Locale.ROOT);
    }

    private PasswordHash hashPassword(String password) {
        byte[] salt = new byte[SALT_BYTES];
        random.nextBytes(salt);
        byte[] hash = pbkdf2(password, salt);
        return new PasswordHash(salt, hash);
    }

    private static boolean verifyPassword(String candidate, PasswordHash stored) {
        if (!hasText(candidate) || stored == null) {
            return false;
        }
        byte[] actual = pbkdf2(candidate, stored.salt());
        return MessageDigest.isEqual(stored.hash(), actual);
    }

    private static byte[] pbkdf2(String password, byte[] salt) {
        try {
            SecretKeyFactory factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            PBEKeySpec spec = new PBEKeySpec(password.toCharArray(), salt, PBKDF2_ITERATIONS, PBKDF2_KEY_LENGTH);
            try {
                return factory.generateSecret(spec).getEncoded();
            } finally {
                spec.clearPassword();
            }
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể băm mật khẩu phòng.", ex);
        }
    }

    private String issueToken(String roomId, String memberId, boolean host, long expMs) {
        String payload = roomId + "|" + memberId + "|" + (host ? "1" : "0") + "|" + expMs;
        String encodedPayload = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(payload.getBytes(StandardCharsets.UTF_8));
        byte[] signature = hmacSha256(encodedPayload.getBytes(StandardCharsets.UTF_8));
        String encodedSig = Base64.getUrlEncoder().withoutPadding().encodeToString(signature);
        return encodedPayload + "." + encodedSig;
    }

    /** Kiem tra nhanh token phong con hieu luc (khong nem ngoai le). */
    public boolean isValidRoomToken(String rawToken, String expectedRoomId) {
        if (!hasText(rawToken)) {
            return false;
        }
        try {
            TokenClaims claims = verifyTokenSignature(rawToken);
            if (hasText(expectedRoomId)) {
                String normalizedExpected = normalizeRoomId(expectedRoomId);
                if (!MessageDigest.isEqual(
                        claims.roomId().getBytes(StandardCharsets.UTF_8),
                        normalizedExpected.getBytes(StandardCharsets.UTF_8))) {
                    return false;
                }
            }
            Room room = rooms.get(claims.roomId());
            if (room == null) {
                return false;
            }
            long now = System.currentTimeMillis();
            synchronized (room) {
                if (isExpired(room, now) || room.kickedMemberIds.contains(claims.memberId())) {
                    return false;
                }
                Member member = room.members.get(claims.memberId());
                if (member == null) {
                    return false;
                }
                if (hasText(member.userId)) {
                    AdminUsersService users = adminUsers();
                    if (users != null && users.sessionMinEpochForUser(member.userId) > member.sessionEpochAtJoin) {
                        return false;
                    }
                }
                return true;
            }
        } catch (RuntimeException ex) {
            return false;
        }
    }

    private TokenClaims verifyToken(String rawToken, String expectedRoomId) {
        TokenClaims claims = verifyTokenSignature(rawToken);
        if (!MessageDigest.isEqual(
                claims.roomId().getBytes(StandardCharsets.UTF_8),
                expectedRoomId.getBytes(StandardCharsets.UTF_8))) {
            throw new RoomTokenException("Token không khớp với phòng xem chung này.");
        }
        return claims;
    }

    private TokenClaims verifyTokenSignature(String rawToken) {
        if (!hasText(rawToken)) {
            throw new RoomTokenException("Thiếu token xác thực phòng xem chung.");
        }
        String trimmed = rawToken.trim();
        String[] segments = trimmed.split("\\.", -1);
        if (segments.length != 2 || segments[0].isEmpty() || segments[1].isEmpty()) {
            throw new RoomTokenException("Token phòng xem chung không hợp lệ.");
        }

        byte[] actualSig;
        byte[] payloadBytes;
        try {
            actualSig = Base64.getUrlDecoder().decode(segments[1]);
            payloadBytes = Base64.getUrlDecoder().decode(segments[0]);
        } catch (IllegalArgumentException ex) {
            throw new RoomTokenException("Token phòng xem chung không hợp lệ.");
        }

        byte[] expectedSig = hmacSha256(segments[0].getBytes(StandardCharsets.UTF_8));
        if (!MessageDigest.isEqual(expectedSig, actualSig)) {
            throw new RoomTokenException("Token phòng xem chung không hợp lệ.");
        }

        String payload = new String(payloadBytes, StandardCharsets.UTF_8);
        String[] parts = payload.split("\\|", -1);
        if (parts.length != 4) {
            throw new RoomTokenException("Token phòng xem chung không hợp lệ.");
        }

        String tokenRoomId = parts[0];
        String memberId = parts[1];
        String hostFlag = parts[2];
        long expMs;
        try {
            expMs = Long.parseLong(parts[3]);
        } catch (NumberFormatException ex) {
            throw new RoomTokenException("Token phòng xem chung không hợp lệ.");
        }

        if (System.currentTimeMillis() > expMs) {
            throw new RoomTokenException("Phiên phòng xem chung đã hết hạn.");
        }
        if (!hasText(tokenRoomId) || !hasText(memberId) || (!"1".equals(hostFlag) && !"0".equals(hostFlag))) {
            throw new RoomTokenException("Token phòng xem chung không hợp lệ.");
        }

        return new TokenClaims(tokenRoomId, memberId, "1".equals(hostFlag), expMs);
    }

    private byte[] hmacSha256(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(tokenHmacKey, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể ký token phòng.", ex);
        }
    }

    // ------------------------------------------------------------------ Helpers validate du lieu

    private static void validateRoomPasswordLength(String password) {
        if (password != null && password.length() > MAX_ROOM_PASSWORD_LENGTH) {
            throw new IllegalArgumentException("Mật khẩu phòng tối đa " + MAX_ROOM_PASSWORD_LENGTH + " ký tự.");
        }
    }

    private static boolean isPasswordAttemptThrottled(Room room, String ipKey, long now) {
        ArrayDeque<Long> fails = room.failedPasswordAttempts.get(ipKey);
        if (fails == null || fails.isEmpty()) {
            return false;
        }
        while (!fails.isEmpty() && now - fails.peekFirst() >= PASSWORD_FAIL_WINDOW_MS) {
            fails.pollFirst();
        }
        if (fails.isEmpty()) {
            room.failedPasswordAttempts.remove(ipKey);
            return false;
        }
        return fails.size() >= MAX_PASSWORD_FAILS_PER_WINDOW;
    }

    private static void recordPasswordFailure(Room room, String ipKey, long now) {
        if (room.failedPasswordAttempts.size() > 256) {
            room.failedPasswordAttempts.entrySet().removeIf(entry -> {
                ArrayDeque<Long> q = entry.getValue();
                while (!q.isEmpty() && now - q.peekFirst() >= PASSWORD_FAIL_WINDOW_MS) {
                    q.pollFirst();
                }
                return q.isEmpty();
            });
        }
        ArrayDeque<Long> fails = room.failedPasswordAttempts.computeIfAbsent(ipKey, k -> new ArrayDeque<>());
        while (!fails.isEmpty() && now - fails.peekFirst() >= PASSWORD_FAIL_WINDOW_MS) {
            fails.pollFirst();
        }
        fails.addLast(now);
    }

    private static boolean checkAndRecordRateLimit(ArrayDeque<Long> window, int maxCount, long windowMs, long now) {
        while (!window.isEmpty() && now - window.peekFirst() >= windowMs) {
            window.pollFirst();
        }
        if (window.size() >= maxCount) {
            return false;
        }
        window.addLast(now);
        return true;
    }

    private static void validateVoiceSignalPayload(String cleanType, Object payload) {
        if (payload == null) {
            throw new IllegalArgumentException("Thiếu nội dung tín hiệu voice.");
        }
        String serialized;
        JsonNode node;
        try {
            serialized = VOICE_SIGNAL_MAPPER.writeValueAsString(payload);
            if (serialized.length() > MAX_VOICE_SIGNAL_PAYLOAD_CHARS) {
                throw new IllegalArgumentException("Nội dung tín hiệu voice vượt quá 32KB.");
            }
            node = VOICE_SIGNAL_MAPPER.readTree(serialized);
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (RuntimeException ex) {
            throw new IllegalArgumentException("Nội dung tín hiệu voice không hợp lệ.");
        }
        if (node == null || !node.isObject()) {
            throw new IllegalArgumentException("Nội dung tín hiệu voice phải là đối tượng JSON hợp lệ.");
        }
        if ("offer".equals(cleanType) || "answer".equals(cleanType)) {
            JsonNode typeNode = node.get("type");
            if (typeNode == null || !typeNode.isString() || !cleanType.equals(typeNode.asString())) {
                throw new IllegalArgumentException("Loại SDP trong tín hiệu voice không khớp.");
            }
            JsonNode sdpNode = node.get("sdp");
            if (sdpNode == null || !sdpNode.isString() || sdpNode.asString().isBlank()) {
                throw new IllegalArgumentException("Nội dung SDP trong tín hiệu voice không hợp lệ.");
            }
        } else if ("ice".equals(cleanType)) {
            JsonNode candidateNode = node.get("candidate");
            if (candidateNode == null || !candidateNode.isString()) {
                throw new IllegalArgumentException("Ứng viên ICE trong tín hiệu voice không hợp lệ.");
            }
        } else if ("ice_batch".equals(cleanType)) {
            JsonNode candidatesNode = node.get("candidates");
            if (candidatesNode == null || !candidatesNode.isArray()
                    || candidatesNode.isEmpty() || candidatesNode.size() > 32) {
                throw new IllegalArgumentException("Danh sách ICE batch trong tín hiệu voice không hợp lệ.");
            }
            for (JsonNode item : candidatesNode) {
                if (item == null || !item.isObject()
                        || item.get("candidate") == null || !item.get("candidate").isString()) {
                    throw new IllegalArgumentException("Ứng viên ICE trong batch không hợp lệ.");
                }
            }
        }
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static String requireNonBlank(String value, String message) {
        if (!hasText(value)) {
            throw new IllegalArgumentException(message);
        }
        return value.trim();
    }

    private static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return fallback;
        }
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    private static String sanitizeColor(String raw, String fallback) {
        if (raw == null) {
            return fallback;
        }
        String trimmed = raw.trim();
        return trimmed.matches("^#[0-9a-fA-F]{3,8}$") ? trimmed : fallback;
    }

    private static int normalizeNonNegativeInt(Integer value) {
        return value == null ? 0 : Math.max(0, value);
    }

    private static String normalizeControlMode(String raw, String fallback) {
        if (!hasText(raw)) {
            return fallback;
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        return VALID_CONTROL_MODES.contains(normalized) ? normalized : fallback;
    }

    private static String normalizePlaybackAction(String raw) {
        if (!hasText(raw)) {
            throw new IllegalArgumentException("Thiếu hành động điều khiển phát (play, pause, seek, rate, anchor).");
        }
        String normalized = raw.trim().toLowerCase(Locale.ROOT);
        if (!VALID_PLAYBACK_ACTIONS.contains(normalized)) {
            throw new IllegalArgumentException("Hành động phát không hợp lệ (chỉ hỗ trợ play, pause, seek, rate, anchor).");
        }
        return normalized;
    }

    private static double validatePositionSec(double positionSec) {
        if (Double.isNaN(positionSec) || Double.isInfinite(positionSec)) {
            throw new IllegalArgumentException("Vị trí phát không hợp lệ.");
        }
        return Math.max(0.0, positionSec);
    }

    private static Double validatePlaybackRate(Double rate) {
        if (rate == null) {
            return null;
        }
        if (Double.isNaN(rate) || Double.isInfinite(rate)) {
            throw new IllegalArgumentException("Tốc độ phát không hợp lệ.");
        }
        return Math.min(2.0, Math.max(0.25, rate));
    }

    private RoomGlobalConfig currentGlobalConfig() {
        AdminRoomsService svc = adminRoomsProvider != null ? adminRoomsProvider.getIfAvailable() : null;
        return svc != null ? svc.getConfig() : RoomGlobalConfig.defaults();
    }

    private AdminCommunityService adminCommunity() {
        return adminCommunityProvider != null ? adminCommunityProvider.getIfAvailable() : null;
    }

    private AdminUsersService adminUsers() {
        return adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
    }

    private String resolveBadge(String viewerUserId) {
        AdminUsersService users = adminUsers();
        if (users == null || !hasText(viewerUserId)) {
            return null;
        }
        return users.resolveCommunityBadgeByUserId(viewerUserId);
    }

    private String resolveAvatarUrl(String viewerUserId) {
        AdminUsersService users = adminUsers();
        if (users == null || !hasText(viewerUserId)) {
            return null;
        }
        return users.resolveAvatarUrlByUserId(viewerUserId);
    }

    private static String resolveHostBgUrl(AdminUsersService users, String viewerUserId) {
        if (users == null || !hasText(viewerUserId)) {
            return null;
        }
        ViewerProfileExtras extras = users.resolveProfileExtras(viewerUserId);
        if (extras == null) {
            return null;
        }
        boolean canShareBg = extras.vipActive() || "mod".equals(extras.communityRole());
        if (!canShareBg || !hasText(extras.vipBgUrl())) {
            return null;
        }
        return cleanText(extras.vipBgUrl(), 500, null);
    }

    private void assertDanmakuEnabled() {
        AdminCommunityService community = adminCommunity();
        if (community != null && !community.isDanmakuEnabled()) {
            throw new RoomForbiddenException("Tính năng Danmaku hiện đang tắt bởi quản trị viên.");
        }
    }

    private static String validateWatchRoomGifUrlOrNull(String raw, String roomId) {
        if (!hasText(raw)) {
            return null;
        }
        String trimmed = raw.trim();
        String roomPrefix = "/api/v1/rooms/" + roomId + "/media/";
        if (trimmed.startsWith(roomPrefix)) {
            String fileName = trimmed.substring(roomPrefix.length());
            if (CommunityModels.SAFE_ROOM_MEDIA_FILE_NAME.matcher(fileName).matches()) {
                return trimmed;
            }
            throw new IllegalArgumentException("Đường dẫn ảnh không hợp lệ.");
        }
        if (trimmed.startsWith(CommunityModels.COMMUNITY_MEDIA_URL_PREFIX)) {
            String fileName = trimmed.substring(CommunityModels.COMMUNITY_MEDIA_URL_PREFIX.length());
            if (CommunityModels.SAFE_GIF_FILE_NAME.matcher(fileName).matches()) {
                return trimmed;
            }
        }
        throw new IllegalArgumentException("Đường dẫn ảnh GIF không hợp lệ.");
    }

    private Path dataDir() {
        AdminProperties props = adminPropertiesProvider != null ? adminPropertiesProvider.getIfAvailable() : null;
        if (props != null) {
            Path sourcesPath = Path.of(props.sourcesFile()).toAbsolutePath();
            Path parent = sourcesPath.getParent();
            return parent != null ? parent : Path.of("data").toAbsolutePath();
        }
        AdminCommunityService community = adminCommunity();
        if (community != null) {
            return community.dataDir();
        }
        return Path.of("data").toAbsolutePath();
    }

    private Path watchRoomMediaRoot() {
        return dataDir().resolve(ROOM_MEDIA_DIR_NAME);
    }

    private Path watchRoomMediaDir(String roomId) {
        return watchRoomMediaRoot().resolve(roomId);
    }

    void deleteRoomMediaDir(String roomId) {
        if (!hasText(roomId)) {
            return;
        }
        String norm = normalizeRoomId(roomId);
        if (!SAFE_ROOM_ID_DIR.matcher(norm).matches()) {
            return;
        }
        Path root = watchRoomMediaRoot().normalize();
        Path roomDir = root.resolve(norm).normalize();
        if (!roomDir.startsWith(root) || !Files.exists(roomDir)) {
            return;
        }
        deleteDirectoryQuietly(roomDir);
    }

    private void deleteRoomMessageMediaQuietly(String roomId, String gifUrl) {
        if (!hasText(roomId) || !hasText(gifUrl)) {
            return;
        }
        String normRoomId = normalizeRoomId(roomId);
        String prefix = "/api/v1/rooms/" + normRoomId + "/media/";
        String trimmed = gifUrl.trim();
        if (!trimmed.startsWith(prefix)) {
            return;
        }
        String fileName = trimmed.substring(prefix.length());
        if (!CommunityModels.SAFE_ROOM_MEDIA_FILE_NAME.matcher(fileName).matches()) {
            return;
        }
        Path roomDir = watchRoomMediaDir(normRoomId).normalize();
        Path file = roomDir.resolve(fileName).normalize();
        if (file.startsWith(roomDir)) {
            try {
                Files.deleteIfExists(file);
            } catch (IOException ex) {
                log.warn("[watch-room] Khong xoa duoc tep tin nhan {}: {}", file, ex.getMessage());
            }
        }
    }

    private void deleteDirectoryQuietly(Path dir) {
        if (dir == null || !Files.exists(dir)) {
            return;
        }
        try (Stream<Path> walk = Files.walk(dir)) {
            walk.sorted(Comparator.reverseOrder()).forEach(path -> {
                try {
                    Files.deleteIfExists(path);
                } catch (IOException ex) {
                    log.warn("[watch-room] Khong xoa duoc tep media {}: {}", path, ex.getMessage());
                }
            });
        } catch (IOException ex) {
            log.warn("[watch-room] Loi khi don thu muc media {}: {}", dir, ex.getMessage());
        }
    }

    private void assertViewerAllowed(String clientIp, String viewerUserId) {
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        if (users == null) return;
        users.assertIpNotBlocked(clientIp);
        if (hasText(viewerUserId)) {
            users.assertAccountNotBanned(viewerUserId);
        }
    }

    private static String normalizeOptionalIp(String clientIp) {
        return hasText(clientIp) ? ClientMetaParser.normalizeIp(clientIp) : "";
    }

    private static Member requireAdminMember(Room room, String memberId) {
        Member m = room.members.get(memberId);
        if (m == null) {
            throw new ResourceNotFoundException("MEMBER_NOT_FOUND", "Không tìm thấy thành viên trong phòng.");
        }
        return m;
    }

    private static AdminRoomSummary toAdminSummary(Room room) {
        return new AdminRoomSummary(
                room.roomId, room.movieSlug, room.provider, room.movieName, room.episodeName,
                room.playing, room.positionSec, room.controlMode, room.passwordHash != null,
                room.members.size(), room.messages.size(), room.createdAtMs, room.lastActiveAtMs,
                room.voiceCapable, room.voiceEnabled
        );
    }

    private static List<AdminRoomMember> toAdminMembers(Room room) {
        return room.members.values().stream()
                .sorted(Comparator.comparingLong(m -> m.joinOrder))
                .map(m -> toAdminMember(room, m))
                .toList();
    }

    private static AdminRoomMember toAdminMember(Room room, Member m) {
        return new AdminRoomMember(
                m.memberId, m.name, m.color, m.memberId.equals(room.hostMemberId),
                m.shortId, m.ip.isEmpty() ? "local" : m.ip, m.userAgent, m.joinedAtMs,
                m.muted, m.voiceMuted
        );
    }

    // ------------------------------------------------------------------ Internal State

    private static final class Room {
        final String roomId;
        String movieSlug;
        String provider;
        String movieName;
        String posterUrl;
        int serverIndex;
        int episodeIndex;
        String episodeName;
        boolean playing;
        double positionSec;
        double playbackRate = 1.0;
        long stateUpdatedAtMs;
        long stateVersion = 1L;
        PasswordHash passwordHash;
        String controlMode;
        String hostMemberId;
        final String ownerUserId;
        final String ownerName;
        boolean isPublic;
        final boolean unlimitedMembers;
        final boolean voiceCapable;
        boolean voiceEnabled;
        final String hostBgUrl;
        final int maxMembers;
        final long createdAtMs;
        long lastActiveAtMs;
        volatile long emptySinceMs;
        final ConcurrentHashMap<String, Member> members = new ConcurrentHashMap<>();
        final ArrayDeque<ChatMessage> messages = new ArrayDeque<>();
        final Set<String> bannedIps = ConcurrentHashMap.newKeySet();
        final Set<String> kickedMemberIds = ConcurrentHashMap.newKeySet();
        final Set<String> kickedUserIds = ConcurrentHashMap.newKeySet();
        final Set<String> mutedUserIds = ConcurrentHashMap.newKeySet();
        final Set<String> voiceMutedUserIds = ConcurrentHashMap.newKeySet();
        final Map<String, ArrayDeque<Long>> failedPasswordAttempts = new HashMap<>();

        Room(String roomId, String movieSlug, String provider, String movieName, String posterUrl,
             int serverIndex, int episodeIndex, String episodeName,
             PasswordHash passwordHash, String controlMode, String hostMemberId,
             String ownerUserId, String ownerName, boolean isPublic, boolean unlimitedMembers,
             boolean voiceCapable, boolean voiceEnabled,
             String hostBgUrl, int maxMembers, long now) {
            this.roomId = roomId;
            this.movieSlug = movieSlug;
            this.provider = provider;
            this.movieName = movieName;
            this.posterUrl = posterUrl;
            this.serverIndex = serverIndex;
            this.episodeIndex = episodeIndex;
            this.episodeName = episodeName;
            this.playing = false;
            this.positionSec = 0.0;
            this.stateUpdatedAtMs = now;
            this.passwordHash = passwordHash;
            this.controlMode = controlMode;
            this.hostMemberId = hostMemberId;
            this.ownerUserId = ownerUserId;
            this.ownerName = ownerName;
            this.isPublic = isPublic;
            this.unlimitedMembers = unlimitedMembers;
            this.voiceCapable = voiceCapable;
            this.voiceEnabled = voiceCapable && voiceEnabled;
            this.hostBgUrl = hostBgUrl;
            this.maxMembers = unlimitedMembers ? UNLIMITED_MAX_MEMBERS : Math.max(1, maxMembers);
            this.createdAtMs = now;
            this.lastActiveAtMs = now;
            this.emptySinceMs = now;
        }
    }

    private static final class Member {
        final String memberId;
        final String name;
        final String color;
        final long joinOrder;
        final String shortId;
        final String userId;
        final String badge;
        final String avatarUrl;
        final String ip;
        final String userAgent;
        final long joinedAtMs;
        final long sessionEpochAtJoin;
        volatile long disconnectedAtMs;
        volatile boolean muted;
        volatile boolean voiceMuted;
        volatile boolean voiceActive;
        long lastChatAtMs;
        long lastAnchorAtMs;
        final ArrayDeque<Long> voiceSignalTimestamps = new ArrayDeque<>();
        final ArrayDeque<Long> voiceStateTimestamps = new ArrayDeque<>();
        final ArrayDeque<Long> playbackTimestamps = new ArrayDeque<>();
        final CopyOnWriteArrayList<SseEmitter> emitters = new CopyOnWriteArrayList<>();
        final ArrayDeque<PendingVoiceSignal> pendingVoiceSignals = new ArrayDeque<>();

        Member(String memberId, String name, String color, long joinOrder,
               String shortId, String userId, String badge, String avatarUrl,
               String ip, String userAgent, long joinedAtMs, long sessionEpochAtJoin) {
            this.memberId = memberId;
            this.name = name;
            this.color = color;
            this.joinOrder = joinOrder;
            this.shortId = shortId;
            this.userId = userId;
            this.badge = badge;
            this.avatarUrl = avatarUrl;
            this.ip = ip == null ? "" : ip;
            this.userAgent = userAgent == null ? "" : userAgent;
            this.joinedAtMs = joinedAtMs;
            this.sessionEpochAtJoin = sessionEpochAtJoin;
        }
    }

    private record PendingVoiceSignal(Map<String, Object> payload, long createdAtMs) {}

    private record PasswordHash(byte[] salt, byte[] hash) {}

    private record TokenClaims(String roomId, String memberId, boolean host, long expMs) {}

    // ------------------------------------------------------------------ Exceptions & Public DTOs

    public static class InvalidPasswordException extends RuntimeException {
        public InvalidPasswordException(String message) {
            super(message);
        }
    }

    public static class RoomForbiddenException extends RuntimeException {
        public RoomForbiddenException(String message) {
            super(message);
        }
    }

    public static class RoomTokenException extends RuntimeException {
        public RoomTokenException(String message) {
            super(message);
        }
    }

    public static class RoomCapacityException extends IllegalStateException {
        public RoomCapacityException(String message) {
            super(message);
        }
    }

    public static class ChatRateLimitException extends IllegalStateException {
        public ChatRateLimitException(String message) {
            super(message);
        }
    }

    public record CreateRoomInput(
            String movieSlug,
            String provider,
            String movieName,
            String posterUrl,
            Integer serverIndex,
            Integer episodeIndex,
            String episodeName,
            String password,
            String controlMode,
            String hostName,
            String hostColor,
            Boolean isPublic,
            Boolean voiceEnabled
    ) {
        public CreateRoomInput(
                String movieSlug, String provider, String movieName, String posterUrl,
                Integer serverIndex, Integer episodeIndex, String episodeName,
                String password, String controlMode, String hostName, String hostColor
        ) {
            this(movieSlug, provider, movieName, posterUrl, serverIndex, episodeIndex, episodeName,
                    password, controlMode, hostName, hostColor, null, null);
        }

        public CreateRoomInput(
                String movieSlug, String provider, String movieName, String posterUrl,
                Integer serverIndex, Integer episodeIndex, String episodeName,
                String password, String controlMode, String hostName, String hostColor, Boolean isPublic
        ) {
            this(movieSlug, provider, movieName, posterUrl, serverIndex, episodeIndex, episodeName,
                    password, controlMode, hostName, hostColor, isPublic, null);
        }
    }

    public record JoinRoomInput(
            String password,
            String name,
            String color
    ) {}

    public record PlaybackInput(
            String action,
            double positionSec,
            Double playbackRate
    ) {}

    public record EpisodeInput(
            Integer serverIndex,
            Integer episodeIndex,
            String episodeName
    ) {}

    public record MovieInput(
            String movieSlug,
            String provider,
            String movieName,
            String posterUrl,
            Integer serverIndex,
            Integer episodeIndex,
            String episodeName
    ) {}

    public record SettingsInput(
            String controlMode,
            String password,
            Boolean clearPassword,
            Boolean isPublic,
            Boolean voiceEnabled
    ) {
        public SettingsInput(String controlMode, String password, Boolean clearPassword) {
            this(controlMode, password, clearPassword, null, null);
        }
    }

    public record VoiceStateInput(Boolean active) {}

    public record VoiceSignalInput(
            String targetMemberId,
            String type,
            Object payload
    ) {}

    public record ChatInput(
            String text,
            String gifUrl,
            String stickerId
    ) {
        public ChatInput(String text) {
            this(text, null, null);
        }
    }

    public record ModerateMemberInput(
            String memberId,
            Boolean muted,
            String reason
    ) {}

    public record RoomInviteInput(
            String targetUserId,
            String handle,
            String targetHandle
    ) {}

    public record RoomInviteResult(
            boolean invited,
            String roomId,
            String channel,
            String targetUserId
    ) {}

    public record JoinResult(
            RoomSnapshot room,
            String memberId,
            boolean host,
            String token
    ) {}

    public record PublicRoomInfo(
            String roomId,
            boolean hasPassword,
            String movieSlug,
            String provider,
            String movieName,
            String posterUrl,
            int serverIndex,
            int episodeIndex,
            String episodeName,
            String controlMode,
            int memberCount,
            int maxMembers,
            long createdAtMs,
            boolean isPublic,
            boolean owner,
            boolean unlimitedMembers,
            String ownerName,
            boolean voiceCapable,
            boolean voiceEnabled
    ) {}

    public record MemberView(
            String memberId,
            String name,
            String color,
            boolean host,
            boolean online,
            String badge,
            String avatarUrl,
            boolean muted,
            boolean voiceMuted,
            boolean voiceActive,
            String voiceBanExpiresAt,
            String userId
    ) {
        public MemberView(
                String memberId, String name, String color, boolean host, boolean online,
                String badge, String avatarUrl, boolean muted, boolean voiceMuted,
                boolean voiceActive, String voiceBanExpiresAt
        ) {
            this(memberId, name, color, host, online, badge, avatarUrl, muted, voiceMuted,
                    voiceActive, voiceBanExpiresAt, null);
        }
    }

    public record ChatMessage(
            String id,
            String memberId,
            String name,
            String color,
            boolean host,
            String text,
            long createdAtMs,
            String badge,
            String avatarUrl,
            String gifUrl,
            String stickerId,
            String userId
    ) {
        public ChatMessage(
                String id, String memberId, String name, String color, boolean host,
                String text, long createdAtMs, String badge, String avatarUrl,
                String gifUrl, String stickerId
        ) {
            this(id, memberId, name, color, host, text, createdAtMs, badge, avatarUrl,
                    gifUrl, stickerId, null);
        }
    }

    public record RoomSnapshot(
            String roomId,
            boolean hasPassword,
            String movieSlug,
            String provider,
            String movieName,
            String posterUrl,
            int serverIndex,
            int episodeIndex,
            String episodeName,
            boolean playing,
            double positionSec,
            double playbackRate,
            long stateUpdatedAtMs,
            String controlMode,
            String hostMemberId,
            int maxMembers,
            List<MemberView> members,
            List<ChatMessage> messages,
            long serverNowMs,
            String hostBgUrl,
            boolean isPublic,
            boolean owner,
            boolean unlimitedMembers,
            boolean voiceCapable,
            boolean voiceEnabled,
            int maxVoiceSpeakers,
            long stateVersion
    ) {
        public RoomSnapshot(
                String roomId, boolean hasPassword, String movieSlug, String provider, String movieName,
                String posterUrl, int serverIndex, int episodeIndex, String episodeName, boolean playing,
                double positionSec, double playbackRate, long stateUpdatedAtMs, String controlMode,
                String hostMemberId, int maxMembers, List<MemberView> members, List<ChatMessage> messages,
                long serverNowMs, String hostBgUrl, boolean isPublic, boolean owner, boolean unlimitedMembers,
                boolean voiceCapable, boolean voiceEnabled, int maxVoiceSpeakers
        ) {
            this(
                    roomId, hasPassword, movieSlug, provider, movieName, posterUrl, serverIndex, episodeIndex,
                    episodeName, playing, positionSec, playbackRate, stateUpdatedAtMs, controlMode, hostMemberId,
                    maxMembers, members, messages, serverNowMs, hostBgUrl, isPublic, owner, unlimitedMembers,
                    voiceCapable, voiceEnabled, maxVoiceSpeakers, 1L
            );
        }
    }

    public record PlaybackEvent(
            boolean playing,
            double positionSec,
            double playbackRate,
            long stateUpdatedAtMs,
            long serverNowMs,
            String actorId,
            String actorName,
            String action,
            long stateVersion
    ) {
        public PlaybackEvent(
                boolean playing, double positionSec, double playbackRate, long stateUpdatedAtMs,
                long serverNowMs, String actorId, String actorName, String action
        ) {
            this(playing, positionSec, playbackRate, stateUpdatedAtMs, serverNowMs, actorId, actorName, action, 1L);
        }
    }

    public record EpisodeEvent(
            int serverIndex,
            int episodeIndex,
            String episodeName,
            boolean playing,
            double positionSec,
            double playbackRate,
            long stateUpdatedAtMs,
            long serverNowMs,
            String actorId,
            String actorName,
            long stateVersion
    ) {
        public EpisodeEvent(
                int serverIndex, int episodeIndex, String episodeName, boolean playing, double positionSec,
                double playbackRate, long stateUpdatedAtMs, long serverNowMs, String actorId, String actorName
        ) {
            this(serverIndex, episodeIndex, episodeName, playing, positionSec, playbackRate,
                    stateUpdatedAtMs, serverNowMs, actorId, actorName, 1L);
        }
    }

    public record MovieChangeEvent(
            String movieSlug,
            String provider,
            String movieName,
            String posterUrl,
            int serverIndex,
            int episodeIndex,
            String episodeName,
            boolean playing,
            double positionSec,
            double playbackRate,
            long stateUpdatedAtMs,
            long serverNowMs,
            String actorId,
            String actorName,
            long stateVersion
    ) {
        public MovieChangeEvent(
                String movieSlug, String provider, String movieName, String posterUrl, int serverIndex,
                int episodeIndex, String episodeName, boolean playing, double positionSec, double playbackRate,
                long stateUpdatedAtMs, long serverNowMs, String actorId, String actorName
        ) {
            this(movieSlug, provider, movieName, posterUrl, serverIndex, episodeIndex, episodeName,
                    playing, positionSec, playbackRate, stateUpdatedAtMs, serverNowMs, actorId, actorName, 1L);
        }
    }

    public record SettingsEvent(
            String controlMode,
            boolean hasPassword,
            boolean isPublic,
            boolean voiceEnabled
    ) {}

    public record MembersEvent(
            String hostMemberId,
            List<MemberView> members
    ) {}

    public record PingEvent(
            long serverNowMs,
            boolean playing,
            double positionSec,
            double playbackRate,
            long stateUpdatedAtMs,
            int serverIndex,
            int episodeIndex,
            long stateVersion
    ) {
        public PingEvent(
                long serverNowMs, boolean playing, double positionSec, double playbackRate,
                long stateUpdatedAtMs, int serverIndex, int episodeIndex
        ) {
            this(serverNowMs, playing, positionSec, playbackRate, stateUpdatedAtMs, serverIndex, episodeIndex, 1L);
        }
    }
}
