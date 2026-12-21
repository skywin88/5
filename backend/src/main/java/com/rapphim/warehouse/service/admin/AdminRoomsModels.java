package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.service.WatchRoomService.ChatMessage;

import java.util.List;

/**
 * Mo hinh du lieu cho cau hinh toan cuc va giam sat phong xem chung (WatchRoom Admin).
 */
public final class AdminRoomsModels {

    private AdminRoomsModels() {}

    public static final int DEFAULT_MAX_ROOMS = 200;
    public static final int DEFAULT_MAX_MEMBERS = 5;
    public static final int DEFAULT_FREE_MAX_MEMBERS = 2;
    public static final int MIN_FREE_MAX_MEMBERS = 1;
    public static final int MAX_FREE_MAX_MEMBERS = 50;

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record RoomGlobalConfig(
            boolean allowCreateRoom,
            boolean requireLoginToCreate,
            int maxRooms,
            int maxMembersPerRoom,
            int freeMaxMembersPerRoom,
            long chatCooldownMs,
            boolean autoFilterRoomChat
    ) {
        public RoomGlobalConfig(
                boolean allowCreateRoom,
                boolean requireLoginToCreate,
                int maxRooms,
                int maxMembersPerRoom,
                long chatCooldownMs,
                boolean autoFilterRoomChat
        ) {
            this(allowCreateRoom, requireLoginToCreate, maxRooms, maxMembersPerRoom,
                    DEFAULT_FREE_MAX_MEMBERS, chatCooldownMs, autoFilterRoomChat);
        }

        @JsonCreator
        public static RoomGlobalConfig fromJson(
                @JsonProperty("allowCreateRoom") Boolean allowCreateRoom,
                @JsonProperty("requireLoginToCreate") Boolean requireLoginToCreate,
                @JsonProperty("maxRooms") Integer maxRooms,
                @JsonProperty("maxMembersPerRoom") Integer maxMembersPerRoom,
                @JsonProperty("freeMaxMembersPerRoom") Integer freeMaxMembersPerRoom,
                @JsonProperty("chatCooldownMs") Long chatCooldownMs,
                @JsonProperty("autoFilterRoomChat") Boolean autoFilterRoomChat
        ) {
            return new RoomGlobalConfig(
                    allowCreateRoom == null || allowCreateRoom,
                    requireLoginToCreate == null || requireLoginToCreate,
                    maxRooms == null ? DEFAULT_MAX_ROOMS : clampInt(maxRooms, 1, 1000),
                    maxMembersPerRoom == null ? DEFAULT_MAX_MEMBERS : clampInt(maxMembersPerRoom, 1, 200),
                    freeMaxMembersPerRoom == null
                            ? DEFAULT_FREE_MAX_MEMBERS
                            : clampInt(freeMaxMembersPerRoom, MIN_FREE_MAX_MEMBERS, MAX_FREE_MAX_MEMBERS),
                    chatCooldownMs == null ? 0L : Math.max(0L, Math.min(60_000L, chatCooldownMs)),
                    autoFilterRoomChat == null || autoFilterRoomChat
            );
        }

        public static RoomGlobalConfig defaults() {
            return new RoomGlobalConfig(
                    true, true, DEFAULT_MAX_ROOMS, DEFAULT_MAX_MEMBERS, DEFAULT_FREE_MAX_MEMBERS, 0L, true
            );
        }

        public int vipMaxMembersPerRoom() {
            return maxMembersPerRoom;
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record RoomGlobalConfigInput(
            Boolean allowCreateRoom,
            Boolean requireLoginToCreate,
            Integer maxRooms,
            Integer maxMembersPerRoom,
            Integer freeMaxMembersPerRoom,
            Long chatCooldownMs,
            Boolean autoFilterRoomChat
    ) {
        public RoomGlobalConfigInput(
                Boolean allowCreateRoom,
                Boolean requireLoginToCreate,
                Integer maxRooms,
                Integer maxMembersPerRoom,
                Long chatCooldownMs,
                Boolean autoFilterRoomChat
        ) {
            this(allowCreateRoom, requireLoginToCreate, maxRooms, maxMembersPerRoom,
                    null, chatCooldownMs, autoFilterRoomChat);
        }
    }

    public record AdminRoomSummary(
            String roomId,
            String movieSlug,
            String provider,
            String movieName,
            String episodeName,
            boolean playing,
            double positionSec,
            String controlMode,
            boolean hasPassword,
            int memberCount,
            int messageCount,
            long createdAtMs,
            long lastActiveAtMs,
            boolean voiceCapable,
            boolean voiceEnabled
    ) {
        public AdminRoomSummary(
                String roomId, String movieSlug, String provider, String movieName, String episodeName,
                boolean playing, double positionSec, String controlMode, boolean hasPassword,
                int memberCount, int messageCount, long createdAtMs, long lastActiveAtMs
        ) {
            this(roomId, movieSlug, provider, movieName, episodeName, playing, positionSec,
                    controlMode, hasPassword, memberCount, messageCount, createdAtMs, lastActiveAtMs,
                    false, false);
        }
    }

    public record AdminRoomMember(
            String memberId,
            String name,
            String color,
            boolean host,
            String shortId,
            String ip,
            String userAgent,
            long joinedAtMs,
            boolean muted,
            boolean voiceMuted
    ) {
        public AdminRoomMember(
                String memberId, String name, String color, boolean host, String shortId,
                String ip, String userAgent, long joinedAtMs, boolean muted
        ) {
            this(memberId, name, color, host, shortId, ip, userAgent, joinedAtMs, muted, false);
        }
    }

    public record AdminRoomDetail(
            AdminRoomSummary summary,
            String hostMemberId,
            List<String> bannedIps,
            List<AdminRoomMember> members,
            List<ChatMessage> messages
    ) {}

    public record RoomNoticeInput(String message) {}

    public record RoomNoticeResult(String roomId, String message, long atMs) {}

    public record RoomControlInput(String action, String reason) {}

    public record RoomControlResult(String roomId, String action, boolean closed, boolean playing, String reason) {}

    public record MuteMemberInput(Boolean muted) {}

    public record VoiceMuteMemberInput(Boolean voiceMuted) {}

    public record KickMemberInput(Boolean banIp, String reason) {}

    public record RoomLiveStats(int liveRooms, int roomViewers) {}

    public static int clampInt(int value, int min, int max) {
        return Math.min(max, Math.max(min, value));
    }
}
