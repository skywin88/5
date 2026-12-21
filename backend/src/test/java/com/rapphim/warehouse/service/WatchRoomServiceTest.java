package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.WatchRoomService.ChatInput;
import com.rapphim.warehouse.service.WatchRoomService.ChatMessage;
import com.rapphim.warehouse.service.WatchRoomService.ChatRateLimitException;
import com.rapphim.warehouse.service.WatchRoomService.CreateRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.EpisodeInput;
import com.rapphim.warehouse.service.WatchRoomService.InvalidPasswordException;
import com.rapphim.warehouse.service.WatchRoomService.JoinResult;
import com.rapphim.warehouse.service.WatchRoomService.JoinRoomInput;
import com.rapphim.warehouse.service.WatchRoomService.ModerateMemberInput;
import com.rapphim.warehouse.service.WatchRoomService.MovieInput;
import com.rapphim.warehouse.service.WatchRoomService.PlaybackInput;
import com.rapphim.warehouse.service.WatchRoomService.PublicRoomInfo;
import com.rapphim.warehouse.service.WatchRoomService.RoomCapacityException;
import com.rapphim.warehouse.service.WatchRoomService.RoomForbiddenException;
import com.rapphim.warehouse.service.WatchRoomService.RoomSnapshot;
import com.rapphim.warehouse.service.WatchRoomService.RoomTokenException;
import com.rapphim.warehouse.service.WatchRoomService.SettingsInput;
import com.rapphim.warehouse.service.WatchRoomService.VoiceSignalInput;
import com.rapphim.warehouse.service.WatchRoomService.VoiceStateInput;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminRoomsModels.RoomGlobalConfigInput;
import com.rapphim.warehouse.service.admin.AdminRoomsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.VoiceBanInput;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.test.util.ReflectionTestUtils;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;

class WatchRoomServiceTest {

    private final WatchRoomService service = new WatchRoomService();

    @AfterEach
    void tearDown() {
        service.shutdown();
    }

    private JoinResult createAsMember(CreateRoomInput input, String userId) {
        return service.createRoom(input, "127.0.0.1", "JUnit", userId, "USR-001");
    }

    private JoinResult joinAsMember(String roomId, JoinRoomInput input, String userId) {
        return service.joinRoom(roomId, input, "127.0.0.1", "JUnit", userId, "USR-002");
    }

    @Test
    void yeuCauDangNhapThanhVienKhiTaoVaThamGiaPhong() {
        CreateRoomInput createInput = new CreateRoomInput(
                "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", null, "host_only", "Host", "#c9a45c"
        );
        UnauthorizedException createEx = assertThrows(UnauthorizedException.class,
                () -> service.createRoom(createInput));
        assertEquals("Vui lòng đăng nhập tài khoản thành viên để sử dụng Xem chung.", createEx.getMessage());
        assertThrows(UnauthorizedException.class,
                () -> service.createRoom(createInput, "127.0.0.1", "JUnit", "   ", null));

        JoinResult room = createAsMember(createInput, "member-host");
        String roomId = room.room().roomId();

        UnauthorizedException joinEx = assertThrows(UnauthorizedException.class,
                () -> service.joinRoom(roomId, new JoinRoomInput(null, "Khach", "#38bdf8")));
        assertEquals("Vui lòng đăng nhập tài khoản thành viên để sử dụng Xem chung.", joinEx.getMessage());
        assertThrows(UnauthorizedException.class,
                () -> service.joinRoom(roomId, new JoinRoomInput(null, "Khach", "#38bdf8"),
                        "127.0.0.1", "JUnit", "", null));
    }

    @Test
    void choPhepKhachTaoPhongKhiRequireLoginToCreateTatVoiGioiHanThuong(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = new AdminProperties("", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        AdminRoomsService roomsService = new AdminRoomsService(props, mapper);
        roomsService.updateConfig(new RoomGlobalConfigInput(
                true, false, 50, 10, 2, 0L, true));
        WatchRoomService guestEnabledSvc = new WatchRoomService(
                new SimpleProvider<>(() -> roomsService), null, null);
        try {
            JoinResult guestRoom = guestEnabledSvc.createRoom(
                    new CreateRoomInput("mai-2024", "kkphim", "Mai", "", 0, 0, "Full",
                            null, "host_only", "Khach Host", "#c9a45c", true, true),
                    "203.0.113.55", "JUnit", null, null);
            assertTrue(guestRoom.host());
            assertEquals(2, guestRoom.room().maxMembers());
            assertFalse(guestRoom.room().voiceCapable());
            assertFalse(guestRoom.room().isPublic());

            // Cung IP khach bi gioi han 1 phong dang hoat dong
            assertThrows(RoomForbiddenException.class, () -> guestEnabledSvc.createRoom(
                    new CreateRoomInput("mai-2024", "kkphim", "Mai 2", "", 0, 0, "Full",
                            null, "host_only", "Khach Host", "#c9a45c"),
                    "203.0.113.55", "JUnit", null, null));
        } finally {
            guestEnabledSvc.shutdown();
        }
    }

    @Test
    void taoPhongCoVaKhongMatKhauDungDinhDangMa6KyTu() {
        JoinResult openRoom = createAsMember(new CreateRoomInput(
                "mai-2024", "KKPhim", "Mai", "https://cdn.example/mai.jpg",
                0, 0, "Full", null, null, "Minh", "#f59e0b"
        ), "member-1");

        assertNotNull(openRoom.token());
        assertTrue(openRoom.host());
        assertEquals(openRoom.memberId(), openRoom.room().hostMemberId());
        assertFalse(openRoom.room().hasPassword());
        assertEquals("kkphim", openRoom.room().provider());
        assertEquals("host_only", openRoom.room().controlMode());
        assertEquals(1.0, openRoom.room().playbackRate());
        assertTrue(openRoom.room().serverNowMs() > 0);
        assertTrue(openRoom.room().roomId().matches("^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$"));

        PublicRoomInfo publicInfo = service.getPublicInfo("  " + openRoom.room().roomId().toLowerCase() + " ");
        assertFalse(publicInfo.hasPassword());
        assertEquals(1, publicInfo.memberCount());
        assertEquals(openRoom.room().roomId(), publicInfo.roomId());

        JoinResult lockedRoom = createAsMember(new CreateRoomInput(
                "dao-pho-va-piano", "nguonc", "Dao Pho", "",
                1, 2, "Tap 3", "matkhau123", "everyone", "Lan", "#38bdf8"
        ), "member-2");

        assertTrue(lockedRoom.room().hasPassword());
        assertEquals("everyone", lockedRoom.room().controlMode());
        assertTrue(lockedRoom.room().roomId().matches("^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{6}$"));
        assertNotEquals(openRoom.room().roomId(), lockedRoom.room().roomId());
    }

    @Test
    void thamGiaPhongVoiMatKhauDungVaSai() {
        JoinResult created = createAsMember(new CreateRoomInput(
                "phim-test", "kkphim", "Phim Test", "",
                0, 0, "Tap 1", "bi-mat-99", "host_only", "Chu phong", "#c9a45c"
        ), "member-host");
        String roomId = created.room().roomId();

        assertThrows(InvalidPasswordException.class, () ->
                joinAsMember(roomId, new JoinRoomInput("sai-roi", "Khach", "#10b981"), "member-g1"));
        assertThrows(InvalidPasswordException.class, () ->
                joinAsMember(roomId, new JoinRoomInput(null, "Khach", "#10b981"), "member-g2"));

        JoinResult joined = joinAsMember(roomId, new JoinRoomInput("bi-mat-99", "Khach A", "#10b981"), "member-g3");
        assertFalse(joined.host());
        assertEquals(2, joined.room().members().size());
        assertEquals(2, service.getPublicInfo(roomId).memberCount());
    }

    @Test
    void phanQuyenDieuKhienPhatVaGioiHanTocDo() {
        JoinResult host = createAsMember(new CreateRoomInput(
                "phim-sync", "kkphim", "Phim Sync", "",
                0, 0, "Tap 1", null, "host_only", "Host", "#c9a45c"
        ), "member-host");
        String roomId = host.room().roomId();
        JoinResult guest = joinAsMember(roomId, new JoinRoomInput(null, "Khach", "#22c55e"), "member-guest");

        // Che do host_only chan khach dieu khien phat
        assertThrows(RoomForbiddenException.class, () ->
                service.updatePlayback(roomId, guest.token(), new PlaybackInput("play", 15.0, null)));

        // Chu phong phat va tua voi toc do vuot nguong duoc kep ve [0.25, 2.0]
        RoomSnapshot playing = service.updatePlayback(roomId, host.token(), new PlaybackInput("play", 42.5, 3.0));
        assertTrue(playing.playing());
        assertEquals(42.5, playing.positionSec());
        assertEquals(2.0, playing.playbackRate());

        RoomSnapshot paused = service.updatePlayback(roomId, host.token(), new PlaybackInput("pause", 50.0, 0.1));
        assertFalse(paused.playing());
        assertEquals(50.0, paused.positionSec());
        assertEquals(0.25, paused.playbackRate());

        // Seek giu nguyen trang thai tam dung
        RoomSnapshot seeked = service.updatePlayback(roomId, host.token(), new PlaybackInput("seek", 120.0, null));
        assertFalse(seeked.playing());
        assertEquals(120.0, seeked.positionSec());

        // Chuyen sang everyone cho phep khach dieu khien
        service.updateSettings(roomId, host.token(), new SettingsInput("everyone", null, false));
        RoomSnapshot guestControlled = service.updatePlayback(
                roomId, guest.token(), new PlaybackInput("play", 130.0, 1.25));
        assertTrue(guestControlled.playing());
        assertEquals(130.0, guestControlled.positionSec());
        assertEquals(1.25, guestControlled.playbackRate());
    }

    @Test
    void doiTapHoacServerDatViTriVeKhong() {
        JoinResult host = createAsMember(new CreateRoomInput(
                "phim-bo", "nguonc", "Phim Bo", "",
                0, 0, "Tap 1", null, "host_only", "Host", "#c9a45c"
        ), "member-host");
        String roomId = host.room().roomId();
        JoinResult guest = joinAsMember(roomId, new JoinRoomInput(null, "Khach", "#38bdf8"), "member-guest");

        service.updatePlayback(roomId, host.token(), new PlaybackInput("play", 315.5, 1.0));

        assertThrows(RoomForbiddenException.class, () ->
                service.changeEpisode(roomId, guest.token(), new EpisodeInput(1, 4, "Tap 5")));

        RoomSnapshot switched = service.changeEpisode(roomId, host.token(), new EpisodeInput(1, 4, "Tap 5"));
        assertEquals(1, switched.serverIndex());
        assertEquals(4, switched.episodeIndex());
        assertEquals("Tap 5", switched.episodeName());
        assertEquals(0.0, switched.positionSec());
        assertTrue(switched.playing());
    }

    @Test
    void doiPhimGiuNguyenPhongVaThanhVienTheoQuyenDieuKhien() {
        JoinResult host = createAsMember(new CreateRoomInput(
                "phim-cu", "kkphim", "Phim Cu", "https://img.example/cu.jpg",
                0, 0, "Tap 1", null, "host_only", "Host", "#c9a45c"
        ), "member-host");
        String roomId = host.room().roomId();
        JoinResult guest = joinAsMember(roomId, new JoinRoomInput(null, "Khach", "#38bdf8"), "member-guest");

        service.updatePlayback(roomId, host.token(), new PlaybackInput("play", 240.0, 1.0));

        // host_only chan thanh vien thuong doi phim
        assertThrows(RoomForbiddenException.class, () ->
                service.changeMovie(roomId, guest.token(), new MovieInput(
                        "phim-moi", "NguonC", "Phim Moi", "https://img.example/moi.jpg", 1, 2, "Tap 3"
                )));

        // Chu phong doi phim -> giu nguyen roomId va danh sach thanh vien, reset positionSec ve 0
        RoomSnapshot hostSwitched = service.changeMovie(roomId, host.token(), new MovieInput(
                "phim-moi", "NguonC", "Phim Moi", "https://img.example/moi.jpg", 1, 2, "Tap 3"
        ));
        assertEquals(roomId, hostSwitched.roomId());
        assertEquals(2, hostSwitched.members().size());
        assertEquals("phim-moi", hostSwitched.movieSlug());
        assertEquals("nguonc", hostSwitched.provider());
        assertEquals("Phim Moi", hostSwitched.movieName());
        assertEquals("https://img.example/moi.jpg", hostSwitched.posterUrl());
        assertEquals(1, hostSwitched.serverIndex());
        assertEquals(2, hostSwitched.episodeIndex());
        assertEquals("Tap 3", hostSwitched.episodeName());
        assertEquals(0.0, hostSwitched.positionSec());
        assertTrue(hostSwitched.playing());

        // everyone cho phep thanh vien thuong doi phim
        service.updateSettings(roomId, host.token(), new SettingsInput("everyone", null, false));
        RoomSnapshot guestSwitched = service.changeMovie(roomId, guest.token(), new MovieInput(
                "phim-thu-ba", "KKPhim", null, null, null, null, null
        ));
        assertEquals("phim-thu-ba", guestSwitched.movieSlug());
        assertEquals("kkphim", guestSwitched.provider());
        assertEquals("phim-thu-ba", guestSwitched.movieName());
        assertEquals(0, guestSwitched.serverIndex());
        assertEquals(0, guestSwitched.episodeIndex());
        assertEquals(0.0, guestSwitched.positionSec());
        assertEquals(roomId, guestSwitched.roomId());
        assertEquals(2, guestSwitched.members().size());
    }

    @Test
    void capNhatCaiDatPhongDoiQuyenVaMatKhau() {
        JoinResult host = createAsMember(new CreateRoomInput(
                "phim-setting", "kkphim", "Phim Setting", "",
                0, 0, "Tap 1", null, "host_only", "Host", "#c9a45c"
        ), "member-host");
        String roomId = host.room().roomId();
        JoinResult guest = joinAsMember(roomId, new JoinRoomInput(null, "Khach", "#38bdf8"), "member-guest");

        assertThrows(RoomForbiddenException.class, () ->
                service.updateSettings(roomId, guest.token(), new SettingsInput("everyone", null, false)));

        // Dat mat khau va doi che do dieu khien
        RoomSnapshot withPass = service.updateSettings(
                roomId, host.token(), new SettingsInput("everyone", "pass-moi", false));
        assertTrue(withPass.hasPassword());
        assertEquals("everyone", withPass.controlMode());
        assertThrows(InvalidPasswordException.class, () ->
                joinAsMember(roomId, new JoinRoomInput("sai", "Khach 2", "#fff"), "member-g2"));

        // Xoa mat khau
        RoomSnapshot cleared = service.updateSettings(
                roomId, host.token(), new SettingsInput("host_only", null, true));
        assertFalse(cleared.hasPassword());
        assertEquals("host_only", cleared.controlMode());
        assertDoesNotThrow(() -> joinAsMember(roomId, new JoinRoomInput(null, "Khach 2", "#fff"), "member-g2"));
    }

    @Test
    void lichSuChatGioiHan50TinNhan() {
        JoinResult host = createAsMember(new CreateRoomInput(
                "phim-chat", "kkphim", "Phim Chat", "",
                0, 0, "Tap 1", null, "host_only", "Host", "#c9a45c"
        ), "member-host");
        String roomId = host.room().roomId();

        assertThrows(IllegalArgumentException.class, () ->
                service.sendChat(roomId, host.token(), new ChatInput("   ")));

        for (int i = 1; i <= 60; i++) {
            ChatMessage msg = service.sendChat(roomId, host.token(), new ChatInput("Tin nhan " + i));
            assertTrue(msg.host());
        }

        // Lay snapshot thong qua mot khach moi tham gia
        JoinResult observer = joinAsMember(roomId, new JoinRoomInput(null, "Observer", "#8b5cf6"), "member-obs");
        List<ChatMessage> history = observer.room().messages();
        assertEquals(WatchRoomService.MAX_MESSAGES, history.size());
        assertEquals("Tin nhan 11", history.get(0).text());
        assertEquals("Tin nhan 60", history.get(49).text());
    }

    @Test
    void roiPhongChuyenQuyenChuPhongVaKiemTraTokenGioiHanThanhVien() {
        JoinResult host = createAsMember(new CreateRoomInput(
                "phim-leave", "kkphim", "Phim Leave", "",
                0, 0, "Tap 1", null, "host_only", "Host", "#c9a45c"
        ), "member-host1");
        String roomId = host.room().roomId();
        JoinResult secondRoom = createAsMember(new CreateRoomInput(
                "phim-khac", "kkphim", "Phim Khac", "",
                0, 0, "Tap 1", null, "host_only", "Host 2", "#c9a45c"
        ), "member-host2");

        // Token gia mao hoac dung nham phong bi tu choi
        assertThrows(RoomTokenException.class, () ->
                service.updatePlayback(roomId, host.token() + "tampered", new PlaybackInput("play", 0, null)));
        assertThrows(RoomTokenException.class, () ->
                service.updatePlayback(roomId, secondRoom.token(), new PlaybackInput("play", 0, null)));

        // Dang ky SSE danh dau thanh vien online
        SseEmitter hostEmitter = service.subscribe(roomId, host.token());
        assertNotNull(hostEmitter);

        JoinResult guest = joinAsMember(roomId, new JoinRoomInput(null, "Guest 1", "#10b981"), "member-g1");
        assertTrue(guest.room().members().stream()
                .filter(m -> m.memberId().equals(host.memberId()))
                .findFirst().orElseThrow().online());

        // Chu phong roi phong -> quyen chu phong chuyen cho Guest 1
        service.leaveRoom(roomId, host.token());
        RoomSnapshot afterLeave = service.updatePlayback(
                roomId, guest.token(), new PlaybackInput("play", 10.0, null));
        assertEquals(guest.memberId(), afterLeave.hostMemberId());
        assertEquals(1, afterLeave.members().size());

        // Kiem tra gioi han 30 thanh vien (hien co 1, them 29 thanh vien nua se day)
        for (int i = 0; i < WatchRoomService.MAX_MEMBERS - 1; i++) {
            joinAsMember(roomId, new JoinRoomInput(null, "Member " + i, "#38bdf8"), "member-fill-" + i);
        }
        assertThrows(RoomCapacityException.class, () ->
                joinAsMember(roomId, new JoinRoomInput(null, "Vuot gioi han", "#38bdf8"), "member-over"));

        // Phong khong ton tai tra ResourceNotFoundException
        assertThrows(ResourceNotFoundException.class, () -> service.getPublicInfo("ZZZZZZ"));
    }

    @Test
    void tuDongXoaPhongTrongSau7PhutNhungGiuPhongCoNguoiXemSse() {
        assertEquals(7 * 60 * 1000L, WatchRoomService.EMPTY_ROOM_TTL_MS);

        JoinResult emptyHost = createAsMember(new CreateRoomInput(
                "phim-trong", "kkphim", "Phim Trong", "",
                0, 0, "Tap 1", null, "host_only", "Host Trong", "#c9a45c"
        ), "member-empty");
        String emptyRoomId = emptyHost.room().roomId();

        JoinResult activeHost = createAsMember(new CreateRoomInput(
                "phim-co-sse", "kkphim", "Phim Co SSE", "",
                0, 0, "Tap 1", null, "host_only", "Host Active", "#c9a45c"
        ), "member-active");
        String activeRoomId = activeHost.room().roomId();
        SseEmitter emitter = service.subscribe(activeRoomId, activeHost.token());
        assertNotNull(emitter);

        long baseNow = System.currentTimeMillis();

        // Truoc moc 7 phut: ca 2 phong van ton tai
        service.evictExpiredRooms(baseNow + WatchRoomService.EMPTY_ROOM_TTL_MS - 5_000L);
        assertEquals(emptyRoomId, service.getPublicInfo(emptyRoomId).roomId());
        assertEquals(activeRoomId, service.getPublicInfo(activeRoomId).roomId());

        // Sau moc 7 phut: phong 0 nguoi xem SSE bi xoa, phong co SSE emitter van giu nguyen
        service.evictExpiredRooms(baseNow + WatchRoomService.EMPTY_ROOM_TTL_MS + 1_000L);
        assertThrows(ResourceNotFoundException.class, () -> service.getPublicInfo(emptyRoomId));
        assertEquals(activeRoomId, service.getPublicInfo(activeRoomId).roomId());

        // Khi nguoi xem cuoi cung roi phong (khong con SSE emitter), sau 7 phut phong cung bi xoa
        service.leaveRoom(activeRoomId, activeHost.token());
        long afterLeaveNow = System.currentTimeMillis();
        service.evictExpiredRooms(afterLeaveNow + WatchRoomService.EMPTY_ROOM_TTL_MS + 1_000L);
        assertThrows(ResourceNotFoundException.class, () -> service.getPublicInfo(activeRoomId));
    }

    @Test
    void chuPhongVinhVienTuThuHoiQuyenVaTuOutSau10GiayMatKetNoi() {
        JoinResult owner = createAsMember(new CreateRoomInput(
                "bo-gia", "kkphim", "Bố Già", "", 0, 0, "Full", "secret", "host_only", "Owner", "#c9a45c", false
        ), "user-owner");
        String roomId = owner.room().roomId();

        // Phong do chinh nguoi tao van hien trong danh sach sanh cua ho du khong cong khai
        List<PublicRoomInfo> ownerLobby = service.listLobbyRooms("user-owner");
        assertTrue(ownerLobby.stream().anyMatch(r -> r.roomId().equals(roomId) && r.owner()));

        // Guest vao phong nhap mat khau -> chu phong tam thoat -> guest tam giu host
        JoinResult guest = service.joinRoom(roomId, new JoinRoomInput("secret", "Guest", "#10b981"),
                "127.0.0.1", "JUnit", "user-guest", "USR-G");
        SseEmitter guestSse = service.subscribe(roomId, guest.token());
        assertNotNull(guestSse);
        service.leaveRoom(roomId, owner.token());
        RoomSnapshot afterLeave = service.updatePlayback(roomId, guest.token(), new PlaybackInput("play", 15.0, null));
        assertEquals(guest.memberId(), afterLeave.hostMemberId());

        // Chu phong quay lai (khong can nhap lai pass) -> tu thu hoi quyen host
        JoinResult ownerBack = service.joinRoom(roomId, new JoinRoomInput(null, "Owner", "#c9a45c"),
                "127.0.0.1", "JUnit", "user-owner", "USR-O");
        assertTrue(ownerBack.host());
        assertEquals(ownerBack.memberId(), ownerBack.room().hostMemberId());

        // Guest ngat ket noi SSE -> truoc 35s van con (tranh out khi dut mang ngan), sau 35s tu bi loai khoi phong
        SseEmitter ownerSse = service.subscribe(roomId, ownerBack.token());
        assertNotNull(ownerSse);
        guestSse.complete();
        service.sendHeartbeat(System.currentTimeMillis());
        long afterDisconnect = System.currentTimeMillis();
        service.evictDisconnectedMembers(afterDisconnect + 20_000L);
        assertEquals(2, service.getPublicInfo(roomId).memberCount());

        // Doi async SSE lane xu ly ping loi va danh dau guest disconnect (toi da 2s)
        long deadline = System.currentTimeMillis() + 2000L;
        while (System.currentTimeMillis() < deadline) {
            service.evictDisconnectedMembers(afterDisconnect + 35_500L);
            if (service.getPublicInfo(roomId).memberCount() == 1) {
                break;
            }
            java.util.concurrent.locks.LockSupport.parkNanos(10_000_000L);
        }
        assertEquals(1, service.getPublicInfo(roomId).memberCount());
    }

    @Test
    void dongBoTocDo2xVaResetKhiChuyenTapHoacPhimVaGetSnapshotVaAdminPause() {
        JoinResult host = createAsMember(new CreateRoomInput(
                "phim-toc-do", "kkphim", "Phim Toc Do", "",
                0, 0, "Tap 1", null, "host_only", "Host", "#c9a45c"
        ), "member-host-rate");
        String roomId = host.room().roomId();
        JoinResult guest = joinAsMember(roomId, new JoinRoomInput(null, "Guest", "#38bdf8"), "member-guest-rate");

        // Thieu playbackRate khi action="rate" -> 400 IllegalArgumentException
        assertThrows(IllegalArgumentException.class, () ->
                service.updatePlayback(roomId, host.token(), new PlaybackInput("rate", 12.0, null)));

        // Nguoi xem thuong khong duoc doi toc do khi host_only
        assertThrows(RoomForbiddenException.class, () ->
                service.updatePlayback(roomId, guest.token(), new PlaybackInput("rate", 12.0, 2.0)));

        // Chu phong doi toc do 2.0x -> duoc cap nhat dung va giu nguyen
        RoomSnapshot rated = service.updatePlayback(roomId, host.token(), new PlaybackInput("rate", 45.0, 2.0));
        assertEquals(2.0, rated.playbackRate());
        assertEquals(45.0, rated.positionSec());

        // getSnapshot tra ve trang thai hien tai (bao gom toc do 2x)
        RoomSnapshot snap = service.getSnapshot(roomId, guest.token());
        assertEquals(2.0, snap.playbackRate());
        assertEquals(45.0, snap.positionSec());

        // Doi tap / doi phim reset playbackRate ve 1.0 va positionSec ve 0.0
        RoomSnapshot epSwitched = service.changeEpisode(roomId, host.token(), new EpisodeInput(0, 1, "Tap 2"));
        assertEquals(1.0, epSwitched.playbackRate());
        assertEquals(0.0, epSwitched.positionSec());

        service.updatePlayback(roomId, host.token(), new PlaybackInput("rate", 30.0, 1.75));
        RoomSnapshot movieSwitched = service.changeMovie(roomId, host.token(), new MovieInput(
                "phim-moi-rate", "kkphim", "Phim Moi Rate", "", 0, 0, "Tap 1"));
        assertEquals(1.0, movieSwitched.playbackRate());
        assertEquals(0.0, movieSwitched.positionSec());

        // Admin tam dung khong lam tut positionSec ve moc cu khi dang phat o 2.0x
        service.updatePlayback(roomId, host.token(), new PlaybackInput("play", 100.0, 2.0));
        var adminPaused = service.controlRoomByAdmin(roomId, "pause", null);
        assertFalse(adminPaused.playing());
        RoomSnapshot afterAdminPause = service.getSnapshot(roomId, host.token());
        assertFalse(afterAdminPause.playing());
        assertTrue(afterAdminPause.positionSec() >= 100.0);
        assertEquals(2.0, afterAdminPause.playbackRate());
    }

    @Test
    void gioiHan1PhongChoTaiKhoanThuongVaGiaiPhongKhiDongPhong() {
        CreateRoomInput input = new CreateRoomInput(
                "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", null, "host_only", "Host", "#c9a45c"
        );
        JoinResult first = createAsMember(input, "free-user-cap");
        assertThrows(RoomForbiddenException.class, () -> createAsMember(input, "free-user-cap"));

        service.closeRoomByViewer(first.room().roomId(), "free-user-cap", "127.0.0.1");
        assertDoesNotThrow(() -> createAsMember(input, "free-user-cap"));
    }

    @Test
    void daNguoiDungStateVersionDonDieuTangVaAnchorChiChuPhong() throws InterruptedException {
        JoinResult host = createAsMember(new CreateRoomInput(
                "mai-2024", "kkphim", "Mai", "",
                0, 0, "Tap 1", null, "host_only", "Chu Phong", "#c9a45c"
        ), "user-host-multi");
        String roomId = host.room().roomId();
        assertEquals(1L, host.room().stateVersion());

        JoinResult viewer1 = joinAsMember(roomId, new JoinRoomInput(null, "Nguoi Xem 1", "#38bdf8"), "user-v1");
        JoinResult viewer2 = joinAsMember(roomId, new JoinRoomInput(null, "Nguoi Xem 2", "#10b981"), "user-v2");
        assertEquals(1L, viewer1.room().stateVersion());
        assertEquals(1L, viewer2.room().stateVersion());

        // Trong che do host_only: ca 2 viewer deu bi chan dieu khien phat, tua va anchor
        assertThrows(RoomForbiddenException.class, () ->
                service.updatePlayback(roomId, viewer1.token(), new PlaybackInput("play", 10.0, null)));
        assertThrows(RoomForbiddenException.class, () ->
                service.updatePlayback(roomId, viewer2.token(), new PlaybackInput("seek", 25.0, null)));
        assertThrows(RoomForbiddenException.class, () ->
                service.updatePlayback(roomId, viewer1.token(), new PlaybackInput("anchor", 15.0, null)));
        assertThrows(RoomForbiddenException.class, () ->
                service.changeEpisode(roomId, viewer2.token(), new EpisodeInput(0, 1, "Tap 2")));
        assertThrows(RoomForbiddenException.class, () ->
                service.changeMovie(roomId, viewer1.token(), new MovieInput(
                        "phim-khac", "kkphim", "Phim Khac", "", 0, 0, "Tap 1")));

        // Chu phong gui anchor luc dang tam dung (playing=false) -> khong tu y doi thanh true
        RoomSnapshot anchoredWhilePaused = service.updatePlayback(
                roomId, host.token(), new PlaybackInput("anchor", 18.5, 1.75));
        assertFalse(anchoredWhilePaused.playing());
        assertEquals(18.5, anchoredWhilePaused.positionSec());
        assertEquals(1.0, anchoredWhilePaused.playbackRate());
        assertEquals(2L, anchoredWhilePaused.stateVersion());

        // Gui anchor lien tiep trong < 2s bi chan boi rate limit
        assertThrows(ChatRateLimitException.class, () ->
                service.updatePlayback(roomId, host.token(), new PlaybackInput("anchor", 19.0, null)));

        Thread.sleep(2_050L);

        // Chuoi burst play / seek / rate / anchor / pause lien tiep -> stateVersion don dieu tang
        long prevVersion = anchoredWhilePaused.stateVersion();
        List<PlaybackInput> burst = List.of(
                new PlaybackInput("play", 20.0, null),
                new PlaybackInput("seek", 45.0, null),
                new PlaybackInput("rate", 46.0, 1.5),
                new PlaybackInput("anchor", 52.25, null),
                new PlaybackInput("pause", 55.0, null)
        );
        for (PlaybackInput cmd : burst) {
            RoomSnapshot step = service.updatePlayback(roomId, host.token(), cmd);
            assertTrue(step.stateVersion() > prevVersion,
                    "stateVersion phai tang sau moi thao tac: " + cmd.action());
            prevVersion = step.stateVersion();
        }
        assertEquals(7L, prevVersion);

        // Chu phong phat lai va gui anchor khi dang phat -> giu playing=true va cap nhat positionSec
        RoomSnapshot playing = service.updatePlayback(roomId, host.token(), new PlaybackInput("play", 60.0, null));
        assertTrue(playing.playing());
        assertEquals(8L, playing.stateVersion());

        Thread.sleep(2_050L);
        RoomSnapshot anchoredPlaying = service.updatePlayback(
                roomId, host.token(), new PlaybackInput("anchor", 64.75, 2.0));
        assertTrue(anchoredPlaying.playing());
        assertEquals(64.75, anchoredPlaying.positionSec());
        assertEquals(1.5, anchoredPlaying.playbackRate());
        assertEquals(9L, anchoredPlaying.stateVersion());

        // Chuyen sang everyone: viewer1/viewer2 dieu khien duoc play/pause/seek/rate nhung van bi chan anchor
        service.updateSettings(roomId, host.token(), new SettingsInput("everyone", null, false));
        RoomSnapshot v1Seek = service.updatePlayback(roomId, viewer1.token(), new PlaybackInput("seek", 90.0, null));
        assertEquals(10L, v1Seek.stateVersion());
        RoomSnapshot v2Rate = service.updatePlayback(roomId, viewer2.token(), new PlaybackInput("rate", 92.0, 1.25));
        assertEquals(11L, v2Rate.stateVersion());
        assertEquals(1.25, v2Rate.playbackRate());

        assertThrows(RoomForbiddenException.class, () ->
                service.updatePlayback(roomId, viewer1.token(), new PlaybackInput("anchor", 95.0, null)));
        assertThrows(RoomForbiddenException.class, () ->
                service.updatePlayback(roomId, viewer2.token(), new PlaybackInput("anchor", 95.0, null)));

        // changeEpisode, changeMovie va controlRoomByAdmin cung tang stateVersion don dieu
        RoomSnapshot epChanged = service.changeEpisode(roomId, viewer1.token(), new EpisodeInput(0, 2, "Tap 3"));
        assertEquals(12L, epChanged.stateVersion());
        RoomSnapshot movieChanged = service.changeMovie(roomId, viewer2.token(), new MovieInput(
                "phim-moi", "kkphim", "Phim Moi", "", 0, 0, "Tap 1"));
        assertEquals(13L, movieChanged.stateVersion());

        service.controlRoomByAdmin(roomId, "pause", null);
        RoomSnapshot latestForV1 = service.getSnapshot(roomId, viewer1.token());
        assertFalse(latestForV1.playing());
        assertEquals(14L, latestForV1.stateVersion());
    }

    @Test
    void relayVoiceSignalBiChanKhiVoiceMutedHoacVoiceBanVaValidatePayloadRateLimit(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = new AdminProperties("", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth);
        usersRef.set(users);

        WatchRoomService svc = new WatchRoomService(null, null, new SimpleProvider<>(() -> users));
        try {
            var vipHost = viewerAuth.register(
                    new RegisterInput("v-host@example.com", "Secret123", "VIP Host", "amber"),
                    "198.51.100.1", "Chrome", "VN");
            var guest = viewerAuth.register(
                    new RegisterInput("v-guest@example.com", "Secret123", "Guest", "blue"),
                    "198.51.100.2", "Chrome", "VN");
            String vipShortId = users.shortIdForUser(vipHost.user().id());
            String guestShortId = users.shortIdForUser(guest.user().id());
            users.grantVipByDays(vipShortId, 30, "VIP", "boss");

            JoinResult room = svc.createRoom(new CreateRoomInput(
                    "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", null, "host_only", "Host", "#c9a45c"
            ), "198.51.100.1", "JUnit", vipHost.user().id(), vipShortId);
            String roomId = room.room().roomId();

            JoinResult guestJoin = svc.joinRoom(roomId, new JoinRoomInput(null, "Guest", "#38bdf8"),
                    "198.51.100.2", "JUnit", guest.user().id(), guestShortId);

            // 1. Khi voiceMuted == true -> relayVoiceSignal nem RoomForbiddenException
            svc.voiceMuteMemberByHost(roomId, vipHost.user().id(), room.token(),
                    new ModerateMemberInput(guestJoin.memberId(), true, null));
            RoomForbiddenException mutedEx = assertThrows(RoomForbiddenException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "offer", Map.of("type", "offer", "sdp", "v=0"))));
            assertEquals("Bạn không có quyền gửi tín hiệu thoại lúc này.", mutedEx.getMessage());

            svc.voiceMuteMemberByHost(roomId, vipHost.user().id(), room.token(),
                    new ModerateMemberInput(guestJoin.memberId(), false, null));

            // 2. Khi bi voiceBan -> relayVoiceSignal nem RoomForbiddenException
            users.updateUserVoiceBan(guestShortId, new VoiceBanInput(10, null, false, "Spam voice"), "boss");
            RoomForbiddenException bannedEx = assertThrows(RoomForbiddenException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "offer", Map.of("type", "offer", "sdp", "v=0"))));
            assertEquals("Bạn không có quyền gửi tín hiệu thoại lúc này.", bannedEx.getMessage());

            users.updateUserVoiceBan(guestShortId, new VoiceBanInput(0, null, true, ""), "boss");

            // 3. Validate payload: null, lech type SDP, thieu sdp, ICE sai candidate, vuot 32KB
            assertThrows(IllegalArgumentException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "offer", null)));
            assertThrows(IllegalArgumentException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "offer", Map.of("type", "answer", "sdp", "v=0"))));
            assertThrows(IllegalArgumentException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "answer", Map.of("type", "answer", "sdp", "   "))));
            assertThrows(IllegalArgumentException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "ice", Map.of("candidate", 12345))));
            String oversizedSdp = "a".repeat(33_000);
            assertThrows(IllegalArgumentException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "offer", Map.of("type", "offer", "sdp", oversizedSdp))));

            // 4. Rate limit relayVoiceSignal (120 / 5000ms) & updateVoiceState (10 / 5000ms)
            for (int i = 0; i < 120; i++) {
                svc.relayVoiceSignal(roomId, guestJoin.token(),
                        new VoiceSignalInput(room.memberId(), "ice", Map.of("candidate", "cand-" + i)));
            }
            assertThrows(ChatRateLimitException.class, () ->
                    svc.relayVoiceSignal(roomId, guestJoin.token(),
                            new VoiceSignalInput(room.memberId(), "ice", Map.of("candidate", "cand-over"))));

            for (int i = 0; i < 10; i++) {
                svc.updateVoiceState(roomId, guestJoin.token(), new VoiceStateInput(i % 2 == 0));
            }
            assertThrows(ChatRateLimitException.class, () ->
                    svc.updateVoiceState(roomId, guestJoin.token(), new VoiceStateInput(true)));

            // 5. Kiem tra ice_batch hop le va tu choi batch rong / sai candidate
            assertThrows(IllegalArgumentException.class, () ->
                    svc.relayVoiceSignal(roomId, room.token(),
                            new VoiceSignalInput(guestJoin.memberId(), "ice_batch", Map.of("candidates", List.of()))));
            assertThrows(IllegalArgumentException.class, () ->
                    svc.relayVoiceSignal(roomId, room.token(),
                            new VoiceSignalInput(guestJoin.memberId(), "ice_batch",
                                    Map.of("candidates", List.of(Map.of("candidate", 123))))));
            svc.relayVoiceSignal(roomId, room.token(),
                    new VoiceSignalInput(guestJoin.memberId(), "ice_batch",
                            Map.of("candidates", List.of(
                                    Map.of("candidate", "candidate:1 1 udp 1 127.0.0.1 5000 typ host"),
                                    Map.of("candidate", "candidate:2 1 udp 2 127.0.0.1 5001 typ srflx")))));
        } finally {
            svc.shutdown();
        }
    }

    @Test
    void baoMatGioiHanEmitterMatKhau128KyTuThrottleSaiMatKhauVaGiuDisconnectedAtMs() {
        String longPass = "p".repeat(129);
        assertThrows(IllegalArgumentException.class, () -> createAsMember(new CreateRoomInput(
                "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", longPass, "host_only", "Host", "#c9a45c"
        ), "user-long-pass"));

        JoinResult host = createAsMember(new CreateRoomInput(
                "mai-2024", "kkphim", "Mai", "", 0, 0, "Full", "dung-123", "everyone", "Host", "#c9a45c"
        ), "user-sec-host");
        String roomId = host.room().roomId();

        // updateSettings tu choi mat khau > 128 ky tu
        assertThrows(IllegalArgumentException.class, () ->
                service.updateSettings(roomId, host.token(), new SettingsInput(null, longPass, false)));
        // joinRoom tu choi mat khau > 128 ky tu truoc khi verify
        assertThrows(IllegalArgumentException.class, () ->
                service.joinRoom(roomId, new JoinRoomInput(longPass, "Guest", "#fff"),
                        "198.51.100.50", "JUnit", "user-long-join", "U1"));

        // Sai mat khau 8 lan / 30s tren cung room+IP -> lan thu 9 bi throttle
        for (int i = 0; i < 8; i++) {
            final int attempt = i;
            assertThrows(InvalidPasswordException.class, () ->
                    service.joinRoom(roomId, new JoinRoomInput("sai-" + attempt, "Guest", "#fff"),
                            "198.51.100.88", "JUnit", "user-brute-" + attempt, "U"));
        }
        assertThrows(AdminRateLimitException.class, () ->
                service.joinRoom(roomId, new JoinRoomInput("dung-123", "Guest", "#fff"),
                        "198.51.100.88", "JUnit", "user-brute-9", "U"));

        // subscribe gioi han toi da 4 SSE emitter tren moi member
        for (int i = 0; i < 6; i++) {
            assertNotNull(service.subscribe(roomId, host.token()));
        }
        @SuppressWarnings("unchecked")
        var roomsMap = (java.util.Map<String, ?>) ReflectionTestUtils.getField(service, "rooms");
        var roomObj = roomsMap.get(roomId);
        @SuppressWarnings("unchecked")
        var membersMap = (java.util.Map<String, ?>) ReflectionTestUtils.getField(roomObj, "members");
        var hostMember = membersMap.get(host.memberId());
        @SuppressWarnings("unchecked")
        var hostEmitters = (List<SseEmitter>) ReflectionTestUtils.getField(hostMember, "emitters");
        assertEquals(4, hostEmitters.size());

        // getSnapshot chi dat disconnectedAtMs khi == 0, khong day lui han evict khi poll lien tuc
        JoinResult poller = service.joinRoom(roomId, new JoinRoomInput("dung-123", "Poller", "#10b981"),
                "198.51.100.99", "JUnit", "user-poller", "UP");
        service.getSnapshot(roomId, poller.token());
        var pollerMember = membersMap.get(poller.memberId());
        long firstDisconnectedAt = (Long) ReflectionTestUtils.getField(pollerMember, "disconnectedAtMs");
        assertTrue(firstDisconnectedAt > 0L);

        service.getSnapshot(roomId, poller.token());
        long secondDisconnectedAt = (Long) ReflectionTestUtils.getField(pollerMember, "disconnectedAtMs");
        assertEquals(firstDisconnectedAt, secondDisconnectedAt);

        service.evictDisconnectedMembers(firstDisconnectedAt + 35_500L);
        assertEquals(1, service.getPublicInfo(roomId).memberCount());

        // Rate limit updatePlayback: toi da 20 lan / 3000ms
        for (int i = 0; i < 20; i++) {
            service.updatePlayback(roomId, host.token(), new PlaybackInput("seek", i + 1.0, null));
        }
        assertThrows(ChatRateLimitException.class, () ->
                service.updatePlayback(roomId, host.token(), new PlaybackInput("seek", 99.0, null)));
    }

    private static final class SimpleProvider<T> implements ObjectProvider<T> {
        private final Supplier<T> supplier;
        SimpleProvider(Supplier<T> supplier) { this.supplier = supplier; }
        @Override public T getObject() { return supplier.get(); }
        @Override public T getObject(Object... args) { return supplier.get(); }
        @Override public T getIfAvailable() { return supplier.get(); }
        @Override public T getIfUnique() { return supplier.get(); }
    }
}
