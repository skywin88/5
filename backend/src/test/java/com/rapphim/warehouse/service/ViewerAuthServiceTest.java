package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.ViewerAuthService.AuthResult;
import com.rapphim.warehouse.service.ViewerAuthService.EmailExistsException;
import com.rapphim.warehouse.service.ViewerAuthService.ForgotPasswordDisabledException;
import com.rapphim.warehouse.service.ViewerAuthService.LoginInput;
import com.rapphim.warehouse.service.ViewerAuthService.ProfileUpdateInput;
import com.rapphim.warehouse.service.ViewerAuthService.RateLimitException;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.ViewerAuthService.SmtpUnavailableException;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigInput;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigView;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mock.web.MockMultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem tra nghiep vu xac thuc nguoi xem, bam mat khau, gioi han dang nhap sai,
 * dong bo thu vien co gioi han va luu tru ben vung qua nhieu lan khoi tao.
 */
class ViewerAuthServiceTest {

    @TempDir
    Path tempDir;

    private ViewerAuthService newService(String adminToken) {
        AdminProperties props = new AdminProperties(
                adminToken,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        return new ViewerAuthService(props, new ObjectMapper());
    }

    @Test
    void dangKyTrungEmailVaKiemTraDauVao() {
        ViewerAuthService service = newService(null);

        AuthResult created = service.register(new RegisterInput("  Viewer.One@Example.COM ", "secret123", "", "invalid-color"));
        assertEquals("viewer.one@example.com", created.user().email());
        assertEquals("viewer.one", created.user().name());
        assertEquals("brand", created.user().color());
        assertNotNull(created.user().id());
        assertNotNull(created.user().createdAt());
        assertTrue(created.token().matches("^[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+$"));

        assertThrows(EmailExistsException.class, () ->
                service.register(new RegisterInput("viewer.one@example.com", "anotherPass", "Ten Khac", "blue")));

        assertThrows(IllegalArgumentException.class, () ->
                service.register(new RegisterInput("khong-phai-email", "secret123", "Ten", "blue")));
        assertThrows(IllegalArgumentException.class, () ->
                service.register(new RegisterInput("valid@example.com", "12345", "Ten", "blue")));
    }

    @Test
    void dangNhapSaiMatKhauVaGioiHanSauNamLanThatBai() {
        ViewerAuthService service = newService(null);
        service.register(new RegisterInput("user@example.com", "pass1234", "Nguoi Xem", "purple"));

        AuthResult ok = service.login(new LoginInput("USER@example.com", "pass1234"), "10.0.0.1");
        assertEquals("Nguoi Xem", ok.user().name());
        assertEquals("purple", ok.user().color());

        for (int i = 0; i < 5; i++) {
            assertThrows(UnauthorizedException.class, () ->
                    service.login(new LoginInput("user@example.com", "wrong-pass"), "10.0.0.1"));
        }

        // Lan thu 6 tu cung IP + email phai bi chan 429 du gui dung mat khau
        assertThrows(RateLimitException.class, () ->
                service.login(new LoginInput("user@example.com", "pass1234"), "10.0.0.1"));

        // IP khac van dang nhap duoc binh thuong
        AuthResult otherIp = service.login(new LoginInput("user@example.com", "pass1234"), "10.0.0.2");
        assertEquals("user@example.com", otherIp.user().email());
    }

    @Test
    void xacThucTokenCapNhatHoSoVaGioiHanThuVien() {
        ViewerAuthService service = newService("configured-admin-secret");
        AuthResult created = service.register(new RegisterInput("lib@example.com", "secret99", "Ban Dau", "amber"));
        String token = created.token();

        assertEquals("Ban Dau", service.me(token).name());
        assertThrows(UnauthorizedException.class, () -> service.me(null));
        assertThrows(UnauthorizedException.class, () -> service.me("bad-token"));
        assertThrows(UnauthorizedException.class, () -> service.me(token + "x"));

        ViewerProfileView updated = service.updateProfile(token, new ProfileUpdateInput("Ten Da Doi", "green"));
        assertEquals("Ten Da Doi", updated.name());
        assertEquals("green", updated.color());
        assertEquals("Ten Da Doi", service.me(token).name());

        ViewerLibrary initial = service.getLibrary(token);
        assertTrue(initial.favorites().isEmpty());
        assertTrue(initial.history().isEmpty());
        assertTrue(initial.searches().isEmpty());
        assertTrue(initial.positions().isEmpty());

        List<Object> favorites = new ArrayList<>();
        for (int i = 0; i < 250; i++) {
            favorites.add(Map.of("slug", "phim-" + i));
        }
        List<Object> history = new ArrayList<>();
        for (int i = 0; i < 45; i++) {
            history.add(Map.of("slug", "lich-su-" + i));
        }
        List<Object> searches = new ArrayList<>();
        for (int i = 0; i < 45; i++) {
            searches.add("tu khoa " + i);
        }
        Map<String, Integer> positions = new LinkedHashMap<>();
        positions.put("bo-qua-am", -5);
        positions.put("bo-qua-khong", 0);
        positions.put("   ", 120);
        for (int i = 1; i <= 550; i++) {
            positions.put("kkphim:slug-" + i + ":0:0", i);
        }

        ViewerLibrary saved = service.saveLibrary(token, new ViewerLibrary(favorites, history, searches, positions, null));
        assertEquals(ViewerAuthService.MAX_FAVORITES, saved.favorites().size());
        assertEquals(ViewerAuthService.MAX_HISTORY, saved.history().size());
        assertEquals(ViewerAuthService.MAX_SEARCHES, saved.searches().size());
        assertEquals(ViewerAuthService.MAX_POSITIONS, saved.positions().size());
        assertFalse(saved.positions().containsKey("bo-qua-am"));
        assertFalse(saved.positions().containsKey("bo-qua-khong"));
        assertNotNull(saved.updatedAt());
    }

    @Test
    void saveLibraryUuTienGiuViTriPhimTrongLichSuVaCacMucMoiNhatKhiVuot500() {
        ViewerAuthService service = newService(null);
        AuthResult created = service.register(new RegisterInput("positions@example.com", "secret99", "Positions", "blue"));
        String token = created.token();

        List<Object> history = List.of(
                Map.of("slug", "phim-gan-day-1", "provider", "kkphim"),
                Map.of("slug", "phim-ngan-moi", "provider", "phimngan")
        );

        Map<String, Integer> positions = new LinkedHashMap<>();
        // Dat 2 phim trong lich su o dau map de kiem tra uu tien giu lai du nam o head
        positions.put("kkphim:phim-gan-day-1:0:0", 420);
        positions.put("phimngan:phim-ngan-moi:0:2", 95);
        for (int i = 1; i <= 540; i++) {
            positions.put("kkphim:cu-" + i + ":0:0", i);
        }
        // Dat 2 muc moi nhat o cuoi map (tail)
        positions.put("kkphim:moi-nhat-1:0:0", 300);
        positions.put("kkphim:moi-nhat-2:0:0", 600);

        ViewerLibrary saved = service.saveLibrary(token, new ViewerLibrary(List.of(), history, List.of(), positions, null));
        assertEquals(ViewerAuthService.MAX_POSITIONS, saved.positions().size());
        assertEquals(420, saved.positions().get("kkphim:phim-gan-day-1:0:0"));
        assertEquals(95, saved.positions().get("phimngan:phim-ngan-moi:0:2"));
        assertEquals(300, saved.positions().get("kkphim:moi-nhat-1:0:0"));
        assertEquals(600, saved.positions().get("kkphim:moi-nhat-2:0:0"));
        // Cac muc cu o dau map khong nam trong lich su bi loai bo
        assertFalse(saved.positions().containsKey("kkphim:cu-1:0:0"));
        assertFalse(saved.positions().containsKey("kkphim:cu-44:0:0"));
        assertTrue(saved.positions().containsKey("kkphim:cu-45:0:0"));
    }

    @Test
    void duLieuVaKhoaHmacBenVungQuaLanKhoiTaoMoi() throws Exception {
        ViewerAuthService first = newService(null);
        AuthResult created = first.register(new RegisterInput("persist@example.com", "matkhau123", "Luu Ben", "slate"));
        first.updateProfile(created.token(), new ProfileUpdateInput("Luu Ben V2", "blue"));
        first.saveLibrary(created.token(), new ViewerLibrary(
                List.of(Map.of("slug", "mai-2024")),
                List.of(Map.of("slug", "dao-pho")),
                List.of("kinh di"),
                Map.of("kkphim:mai-2024:0:0", 321),
                null
        ));

        Path statePath = tempDir.resolve("viewer-state.json");
        assertTrue(Files.exists(statePath));
        String rawJson = Files.readString(statePath);
        assertFalse(rawJson.contains("matkhau123"));

        // Khoi tao instance moi doc cung thu muc tam: token cu van hop le nho hmacSecretBase64
        ViewerAuthService second = newService(null);
        ViewerProfileView profile = second.me(created.token());
        assertEquals("Luu Ben V2", profile.name());
        assertEquals("blue", profile.color());

        ViewerLibrary loadedLib = second.getLibrary(created.token());
        assertEquals(1, loadedLib.favorites().size());
        assertEquals(321, loadedLib.positions().get("kkphim:mai-2024:0:0"));

        AuthResult relogin = second.login(new LoginInput("persist@example.com", "matkhau123"), "127.0.0.1");
        assertEquals(created.user().id(), relogin.user().id());
    }

    @Test
    void taiLenThayTheXoaAvatarVaTuChoiSvgHoacSaiDinhDang() throws Exception {
        ViewerAuthService service = newService(null);
        AuthResult created = service.register(new RegisterInput("avatar@example.com", "secret123", "Avatar User", "blue"));
        assertEquals("", created.user().avatarUrl());

        byte[] pngBytes = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x01};
        MockMultipartFile pngFile = new MockMultipartFile("file", "pic.png", "image/png", pngBytes);
        ViewerProfileView withPng = service.saveAvatar(created.token(), pngFile);
        assertTrue(withPng.avatarUrl().startsWith("/api/auth/avatar/"));
        assertTrue(withPng.avatarUrl().endsWith(".png"));

        String pngFileName = withPng.avatarUrl().substring("/api/auth/avatar/".length());
        Path pngOnDisk = service.resolveAvatarFile(pngFileName);
        assertNotNull(pngOnDisk);
        assertTrue(Files.exists(pngOnDisk));

        // Tai anh JPEG moi phai xoa anh PNG cu tren dia
        byte[] jpgBytes = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0x00};
        MockMultipartFile jpgFile = new MockMultipartFile("file", "photo.jpg", "image/jpeg", jpgBytes);
        ViewerProfileView withJpg = service.saveAvatar(created.token(), jpgFile);
        assertTrue(withJpg.avatarUrl().endsWith(".jpg"));
        assertFalse(Files.exists(pngOnDisk));

        String jpgFileName = withJpg.avatarUrl().substring("/api/auth/avatar/".length());
        Path jpgOnDisk = service.resolveAvatarFile(jpgFileName);
        assertNotNull(jpgOnDisk);
        assertTrue(Files.exists(jpgOnDisk));

        // Tu choi SVG va gia mao Content-Type
        MockMultipartFile svgFile = new MockMultipartFile(
                "file", "xss.svg", "image/svg+xml", "<svg onload='alert(1)'/>".getBytes(StandardCharsets.UTF_8));
        assertThrows(IllegalArgumentException.class, () -> service.saveAvatar(created.token(), svgFile));

        MockMultipartFile spoofedPng = new MockMultipartFile(
                "file", "fake.png", "image/png", "<svg onload='alert(1)'/>".getBytes(StandardCharsets.UTF_8));
        assertThrows(IllegalArgumentException.class, () -> service.saveAvatar(created.token(), spoofedPng));

        byte[] tooLarge = new byte[(int) ViewerAuthService.MAX_AVATAR_BYTES + 1];
        tooLarge[0] = (byte) 0xFF;
        tooLarge[1] = (byte) 0xD8;
        tooLarge[2] = (byte) 0xFF;
        MockMultipartFile bigJpg = new MockMultipartFile("file", "big.jpg", "image/jpeg", tooLarge);
        assertThrows(IllegalArgumentException.class, () -> service.saveAvatar(created.token(), bigJpg));

        // Chong path traversal
        assertThrows(IllegalArgumentException.class, () -> service.resolveAvatarFile("../viewer-state.json"));
        assertThrows(IllegalArgumentException.class, () -> service.resolveAvatarFile("sub/a.png"));

        // Xoa avatar qua updateProfile(avatarUrl = "")
        ViewerProfileView cleared = service.updateProfile(created.token(), new ProfileUpdateInput(null, null, ""));
        assertEquals("", cleared.avatarUrl());
        assertFalse(Files.exists(jpgOnDisk));
    }

    @Test
    void dangKyTuChoiConfirmPasswordLechVaChapNhanTrungKhop() {
        ViewerAuthService service = newService(null);

        IllegalArgumentException ex = assertThrows(IllegalArgumentException.class, () ->
                service.register(new RegisterInput("mismatch@example.com", "secret123", "khac123", "Tester", "blue")));
        assertEquals("Mật khẩu nhập lại không khớp.", ex.getMessage());

        AuthResult ok = service.register(new RegisterInput("match@example.com", "secret123", "secret123", "Match", "green"));
        assertEquals("match@example.com", ok.user().email());
    }

    @Test
    void quenMatKhauOtpToggleSmtpGioiHanThuSaiVaThuHoiPhienCu() throws Exception {
        AdminProperties props = new AdminProperties(
                null,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        ObjectMapper mapper = new ObjectMapper();

        // Kiem tra tuong thich nguoc ops-state.json cu chua co forgotPasswordEnabled -> mac dinh true
        Files.writeString(tempDir.resolve("ops-state.json"), """
                {
                  "smtp": {
                    "enabled": true,
                    "host": "smtp.example.com",
                    "port": 587,
                    "username": "no-reply@99phim.vn",
                    "fromAddress": "99Phim <no-reply@99phim.vn>",
                    "useTls": true,
                    "password": "smtp-test-password"
                  }
                }
                """);

        AtomicReference<String> capturedSubject = new AtomicReference<>();
        AtomicReference<String> capturedBody = new AtomicReference<>();

        AdminOpsService ops = new AdminOpsService(props, mapper, null, null, null, null) {
            @Override
            public void sendSmtpMail(String toEmail, String subject, String body) {
                capturedSubject.set(subject);
                capturedBody.set(body);
            }
        };
        assertTrue(ops.isForgotPasswordEnabled());
        assertTrue(ops.isSmtpConfiguredAndEnabled());

        ViewerAuthService authService = new ViewerAuthService(
                props, mapper, null, fixedProvider(ops));
        AuthResult reg = authService.register(new RegisterInput(
                "forgot@example.com", "oldPass123", "oldPass123", "Forgot User", "blue"));
        String oldToken = reg.token();

        // 1. Tat forgotPasswordEnabled -> tu choi
        SmtpConfigView toggledOff = ops.updateSmtpConfig(new SmtpConfigInput(
                null, null, null, null, null, null, null, null, false));
        assertFalse(toggledOff.forgotPasswordEnabled());
        assertFalse(ops.isForgotPasswordEnabled());
        assertThrows(ForgotPasswordDisabledException.class, () ->
                authService.requestPasswordReset("forgot@example.com", "10.0.0.5"));

        // 2. Bat lai forgotPasswordEnabled nhung tat SMTP -> bao loi 503 SmtpUnavailableException
        ops.updateSmtpConfig(new SmtpConfigInput(
                false, null, null, null, null, null, null, null, true));
        assertTrue(ops.isForgotPasswordEnabled());
        assertFalse(ops.isSmtpConfiguredAndEnabled());
        assertThrows(SmtpUnavailableException.class, () ->
                authService.requestPasswordReset("forgot@example.com", "10.0.0.5"));

        // Bat lai SMTP -> gui OTP thanh cong va chong spam trong 60s
        ops.updateSmtpConfig(new SmtpConfigInput(
                true, null, null, null, null, null, null, null, true));
        assertThrows(ResourceNotFoundException.class, () ->
                authService.requestPasswordReset("missing@example.com", "10.0.0.5"));

        authService.requestPasswordReset("forgot@example.com", "10.0.0.5");
        assertNotNull(capturedSubject.get());
        assertTrue(capturedSubject.get().contains("VuaPhim"));
        Matcher otpMatcher = Pattern.compile("\\b(\\d{6})\\b").matcher(capturedBody.get());
        assertTrue(otpMatcher.find());
        String validOtp = otpMatcher.group(1);

        assertThrows(RateLimitException.class, () ->
                authService.requestPasswordReset("forgot@example.com", "10.0.0.5"));

        // 3. Nhap sai OTP 5 lan -> huy challenge, lan sau du nhap dung OTP cu cung bi tu choi
        String wrongOtp = "000000".equals(validOtp) ? "111111" : "000000";
        for (int i = 0; i < 4; i++) {
            IllegalArgumentException wrongEx = assertThrows(IllegalArgumentException.class, () ->
                    authService.resetPasswordWithOtp("forgot@example.com", wrongOtp, "newPass123", "newPass123", "10.0.0.5"));
            assertTrue(wrongEx.getMessage().contains("lần thử"));
        }
        IllegalArgumentException fifthEx = assertThrows(IllegalArgumentException.class, () ->
                authService.resetPasswordWithOtp("forgot@example.com", wrongOtp, "newPass123", "newPass123", "10.0.0.5"));
        assertTrue(fifthEx.getMessage().contains("quá 5 lần"));

        assertThrows(IllegalArgumentException.class, () ->
                authService.resetPasswordWithOtp("forgot@example.com", validOtp, "newPass123", "newPass123", "10.0.0.5"));

        // 4. Tao challenge moi cho tai khoan khac de kiem tra doi mat khau thanh cong + thu hoi token cu
        AuthResult reg2 = authService.register(new RegisterInput(
                "resetok@example.com", "oldSecret1", "oldSecret1", "Reset OK", "green"));
        String oldToken2 = reg2.token();
        capturedBody.set(null);
        authService.requestPasswordReset("resetok@example.com", "10.0.0.6");
        Matcher otpMatcher2 = Pattern.compile("\\b(\\d{6})\\b").matcher(capturedBody.get());
        assertTrue(otpMatcher2.find());
        String validOtp2 = otpMatcher2.group(1);

        assertThrows(IllegalArgumentException.class, () ->
                authService.resetPasswordWithOtp("resetok@example.com", validOtp2, "newSecret2", "mismatch2", "10.0.0.6"));

        authService.resetPasswordWithOtp("resetok@example.com", validOtp2, "newSecret2", "newSecret2", "10.0.0.6");

        // Token cu bi thu hoi ngay lap tuc
        assertThrows(UnauthorizedException.class, () -> authService.me(oldToken2));
        // Mat khau cu khong dang nhap duoc, mat khau moi dang nhap thanh cong
        assertThrows(UnauthorizedException.class, () ->
                authService.login(new LoginInput("resetok@example.com", "oldSecret1"), "10.0.0.6"));
        AuthResult relogin = authService.login(new LoginInput("resetok@example.com", "newSecret2"), "10.0.0.6");
        assertEquals(reg2.user().id(), relogin.user().id());
        // OTP da su dung khong the dung lai
        assertThrows(IllegalArgumentException.class, () ->
                authService.resetPasswordWithOtp("resetok@example.com", validOtp2, "another3", "another3", "10.0.0.6"));
        // Token user1 khong bi anh huong
        assertEquals("forgot@example.com", authService.me(oldToken).email());
    }

    private static <T> ObjectProvider<T> fixedProvider(T value) {
        return new ObjectProvider<>() {
            @Override public T getObject() { return value; }
            @Override public T getObject(Object... args) { return value; }
            @Override public T getIfAvailable() { return value; }
            @Override public T getIfUnique() { return value; }
        };
    }
}
