package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.WatchRoomService;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.AdminRoomDetail;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.AdminRoomMember;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.AdminRoomSummary;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomControlInput;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomControlResult;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfig;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfigInput;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomLiveStats;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomNoticeResult;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;

import static com.rapphim.warehouse.service.admin.AdminRoomsModels.clampInt;

/**
 * Quan ly cau hinh toan cuc phong xem chung ({@code rooms-config.json}) va
 * dieu phoi thao tac kiem duyet truc tiep tren cac phong dang hoat dong.
 */
@Service
public class AdminRoomsService {

    private static final Logger log = LoggerFactory.getLogger(AdminRoomsService.class);

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final WatchRoomService watchRoomService;
    private volatile RoomGlobalConfig config;

    public AdminRoomsService(AdminProperties adminProperties, ObjectMapper mapper) {
        this(adminProperties, mapper, null);
    }

    @Autowired
    public AdminRoomsService(AdminProperties adminProperties,
                             ObjectMapper mapper,
                             @Lazy WatchRoomService watchRoomService) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.watchRoomService = watchRoomService;
        this.config = loadOrDefault();
    }

    public RoomGlobalConfig getConfig() {
        return config;
    }

    public synchronized RoomGlobalConfig updateConfig(RoomGlobalConfigInput input) {
        if (input == null) return config;
        RoomGlobalConfig cur = config;
        if (input.maxRooms() != null && input.maxRooms() < 1) {
            throw new IllegalArgumentException("Giới hạn số phòng tối đa phải lớn hơn 0.");
        }
        if (input.maxMembersPerRoom() != null && input.maxMembersPerRoom() < 1) {
            throw new IllegalArgumentException("Số thành viên tối đa mỗi phòng VIP phải lớn hơn 0.");
        }
        if (input.freeMaxMembersPerRoom() != null && input.freeMaxMembersPerRoom() < 1) {
            throw new IllegalArgumentException("Số thành viên tối đa mỗi phòng Thường phải lớn hơn 0.");
        }
        if (input.chatCooldownMs() != null && input.chatCooldownMs() < 0) {
            throw new IllegalArgumentException("Thời gian chờ giữa hai tin nhắn không được âm.");
        }

        RoomGlobalConfig next = new RoomGlobalConfig(
                input.allowCreateRoom() != null ? input.allowCreateRoom() : cur.allowCreateRoom(),
                input.requireLoginToCreate() != null ? input.requireLoginToCreate() : cur.requireLoginToCreate(),
                input.maxRooms() != null ? clampInt(input.maxRooms(), 1, 1000) : cur.maxRooms(),
                input.maxMembersPerRoom() != null ? clampInt(input.maxMembersPerRoom(), 1, 200) : cur.maxMembersPerRoom(),
                input.freeMaxMembersPerRoom() != null
                        ? clampInt(input.freeMaxMembersPerRoom(), AdminRoomsModels.MIN_FREE_MAX_MEMBERS, AdminRoomsModels.MAX_FREE_MAX_MEMBERS)
                        : cur.freeMaxMembersPerRoom(),
                input.chatCooldownMs() != null ? Math.min(60_000L, input.chatCooldownMs()) : cur.chatCooldownMs(),
                input.autoFilterRoomChat() != null ? input.autoFilterRoomChat() : cur.autoFilterRoomChat()
        );
        persistAndSwap(next);
        return next;
    }

    // ------------------------------------------------------------------ Dieu hanh phong xem chung

    public List<AdminRoomSummary> listRooms() {
        return requireWatchRoomService().listRoomSummaries();
    }

    public RoomLiveStats liveStats() {
        if (watchRoomService == null) {
            return new RoomLiveStats(0, 0);
        }
        List<AdminRoomSummary> rooms = watchRoomService.listRoomSummaries();
        int viewers = 0;
        for (AdminRoomSummary r : rooms) {
            viewers += Math.max(0, r.memberCount());
        }
        return new RoomLiveStats(rooms.size(), viewers);
    }

    public AdminRoomDetail getRoomDetail(String roomId) {
        return requireWatchRoomService().getAdminRoomDetail(roomId);
    }

    public RoomNoticeResult sendNotice(String roomId, String message) {
        return requireWatchRoomService().sendAdminNotice(roomId, message);
    }

    public RoomControlResult controlRoom(String roomId, RoomControlInput input) {
        String action = input != null ? input.action() : null;
        String reason = input != null ? input.reason() : null;
        return requireWatchRoomService().controlRoomByAdmin(roomId, action, reason);
    }

    public AdminRoomMember muteMember(String roomId, String memberId, boolean muted) {
        return requireWatchRoomService().muteMemberByAdmin(roomId, memberId, muted);
    }

    public AdminRoomMember voiceMuteMember(String roomId, String memberId, boolean voiceMuted) {
        return requireWatchRoomService().voiceMuteMemberByAdmin(roomId, memberId, voiceMuted);
    }

    public void kickMember(String roomId, String memberId, boolean banIp, String reason) {
        requireWatchRoomService().kickMemberByAdmin(roomId, memberId, banIp, reason);
    }

    public void deleteChatMessage(String roomId, String messageId) {
        requireWatchRoomService().deleteChatMessageByAdmin(roomId, messageId);
    }

    public void clearChat(String roomId) {
        requireWatchRoomService().clearChatByAdmin(roomId);
    }

    public void closeRoom(String roomId, String reason) {
        requireWatchRoomService().closeRoomByAdmin(roomId, reason);
    }

    private WatchRoomService requireWatchRoomService() {
        if (watchRoomService == null) {
            throw new IllegalStateException("Dịch vụ phòng xem chung chưa sẵn sàng.");
        }
        return watchRoomService;
    }

    // ------------------------------------------------------------------ Luu tru nguyen tu

    private Path configFile() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return (parent != null ? parent : Path.of("data").toAbsolutePath()).resolve("rooms-config.json");
    }

    public synchronized void reloadFromDisk() {
        this.config = loadOrDefault();
    }

    private RoomGlobalConfig loadOrDefault() {
        Path path = configFile();
        if (!Files.exists(path)) return RoomGlobalConfig.defaults();
        try {
            RoomGlobalConfig loaded = mapper.readValue(path.toFile(), RoomGlobalConfig.class);
            return loaded == null ? RoomGlobalConfig.defaults() : loaded;
        } catch (RuntimeException ex) {
            log.warn("[admin-rooms] Tep {} hong ({}), dung cau hinh mac dinh.", path, ex.getMessage());
            return RoomGlobalConfig.defaults();
        }
    }

    private void persistAndSwap(RoomGlobalConfig next) {
        try {
            Path file = configFile();
            Path dir = file.getParent();
            if (dir != null) Files.createDirectories(dir);
            Path temp = Files.createTempFile(dir, "rooms-config", ".tmp");
            try {
                mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), next);
                try {
                    Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                } catch (AtomicMoveNotSupportedException ex) {
                    Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
                }
            } finally {
                Files.deleteIfExists(temp);
            }
            this.config = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được cấu hình phòng xem chung xuống ổ đĩa.", ex);
        }
    }
}
