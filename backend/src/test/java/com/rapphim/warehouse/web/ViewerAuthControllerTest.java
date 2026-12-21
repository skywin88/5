package com.rapphim.warehouse.web;

import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigInput;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import jakarta.mail.Session;
import jakarta.mail.internet.MimeMessage;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Properties;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem tra tang web xac thuc nguoi xem, dong bo thu vien va luong SMTP/OTP qua MockMvc.
 */
@SpringBootTest
@AutoConfigureMockMvc
class ViewerAuthControllerTest {

    private static final String TEST_ADMIN_TOKEN = "test-admin-token";

    @TempDir
    static Path tempDir;

    @DynamicPropertySource
    static void overrideSourcesFile(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> tempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> TEST_ADMIN_TOKEN);
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AdminOpsService adminOpsService;

    @Test
    void luongDangKyDangNhapHoSoVaDongBoThuVien() throws Exception {
        // 1. Dang ky thanh cong
        MvcResult regResult = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"viewer@example.com","password":"password123","name":"Khan Gia","color":"blue"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.success").value(true))
                .andExpect(jsonPath("$.data.user.email").value("viewer@example.com"))
                .andExpect(jsonPath("$.data.user.name").value("Khan Gia"))
                .andExpect(jsonPath("$.data.user.color").value("blue"))
                .andExpect(jsonPath("$.data.token").isString())
                .andReturn();

        JsonNode regJson = objectMapper.readTree(regResult.getResponse().getContentAsString());
        String token = regJson.path("data").path("token").asText();

        // 2. Dang ky trung email -> 409 EMAIL_EXISTS
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"VIEWER@example.com","password":"password123","name":"Trung","color":"green"}
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("EMAIL_EXISTS"));

        // 3. GET /me khong token -> 401 UNAUTHORIZED
        mockMvc.perform(get("/api/v1/auth/me"))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

        // GET /me co token -> 200
        mockMvc.perform(get("/api/v1/auth/me")
                        .header("X-Viewer-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.email").value("viewer@example.com"))
                .andExpect(jsonPath("$.data.name").value("Khan Gia"));

        // 4. PUT /profile cap nhat ten va mau
        mockMvc.perform(put("/api/v1/auth/profile")
                        .header("X-Viewer-Token", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"Khan Gia Pro","color":"purple"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.name").value("Khan Gia Pro"))
                .andExpect(jsonPath("$.data.color").value("purple"));

        // 5. GET /library ban dau rong -> PUT /library -> GET /library
        mockMvc.perform(get("/api/v1/auth/library")
                        .header("X-Viewer-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.favorites.length()").value(0))
                .andExpect(jsonPath("$.data.history.length()").value(0))
                .andExpect(jsonPath("$.data.searches.length()").value(0));

        mockMvc.perform(put("/api/v1/auth/library")
                        .header("X-Viewer-Token", token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "favorites": [{"slug":"mai-2024"}],
                                  "history": [{"slug":"dao-pho"}],
                                  "searches": ["hanh dong"],
                                  "positions": {"kkphim:mai-2024:0:0": 180, "invalid": 0}
                                }
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.favorites.length()").value(1))
                .andExpect(jsonPath("$.data.positions['kkphim:mai-2024:0:0']").value(180))
                .andExpect(jsonPath("$.data.positions.invalid").doesNotExist())
                .andExpect(jsonPath("$.data.updatedAt").isString());

        mockMvc.perform(get("/api/v1/auth/library")
                        .header("X-Viewer-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.favorites[0].slug").value("mai-2024"))
                .andExpect(jsonPath("$.data.searches[0]").value("hanh dong"))
                .andExpect(jsonPath("$.data.positions['kkphim:mai-2024:0:0']").value(180));

        // 6. Dang nhap thanh cong, roi thu sai 5 lan -> lan 6 tra 429 TOO_MANY_ATTEMPTS
        mockMvc.perform(post("/api/v1/auth/login")
                        .header("X-Forwarded-For", "203.0.113.9")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"viewer@example.com","password":"password123"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.user.name").value("Khan Gia Pro"));

        for (int i = 0; i < 5; i++) {
            mockMvc.perform(post("/api/v1/auth/login")
                            .header("X-Forwarded-For", "203.0.113.9")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"email":"viewer@example.com","password":"sai-mat-khau"}
                                    """))
                    .andExpect(status().isUnauthorized())
                    .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));
        }

        mockMvc.perform(post("/api/v1/auth/login")
                        .header("X-Forwarded-For", "203.0.113.9")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"viewer@example.com","password":"password123"}
                                """))
                .andExpect(status().isTooManyRequests())
                .andExpect(jsonPath("$.code").value("TOO_MANY_ATTEMPTS"));
    }

    @Test
    void luongUploadPhucVuXoaAvatarVaChanSvg() throws Exception {
        MvcResult regResult = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"ava@example.com","password":"password123","name":"Ava","color":"green"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.user.avatarUrl").value(""))
                .andReturn();

        String token = objectMapper.readTree(regResult.getResponse().getContentAsString())
                .path("data").path("token").asText();

        byte[] pngBytes = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00};
        MockMultipartFile pngFile = new MockMultipartFile("file", "avatar.png", "image/png", pngBytes);

        MvcResult uploadResult = mockMvc.perform(multipart("/api/v1/auth/avatar")
                        .file(pngFile)
                        .header("X-Viewer-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.avatarUrl").isString())
                .andReturn();

        String avatarUrl = objectMapper.readTree(uploadResult.getResponse().getContentAsString())
                .path("data").path("avatarUrl").asText();
        String fileName = avatarUrl.substring("/api/auth/avatar/".length());

        // Doc tep avatar cong khai kem header bao mat & cache 30 ngay
        mockMvc.perform(get("/api/v1/auth/avatar/" + fileName))
                .andExpect(status().isOk())
                .andExpect(header().string("Content-Type", "image/png"))
                .andExpect(header().string("X-Content-Type-Options", "nosniff"))
                .andExpect(header().string("Cache-Control", containsString("max-age=2592000")));

        // Tu choi tep SVG de chong XSS
        MockMultipartFile svgFile = new MockMultipartFile(
                "file", "xss.svg", "image/svg+xml", "<svg><script>alert(1)</script></svg>".getBytes(StandardCharsets.UTF_8));
        mockMvc.perform(multipart("/api/v1/auth/avatar")
                        .file(svgFile)
                        .header("X-Viewer-Token", token))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"));

        // Xoa avatar -> avatarUrl tro ve "" va GET lai tra 404
        mockMvc.perform(delete("/api/v1/auth/avatar")
                        .header("X-Viewer-Token", token))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.avatarUrl").value(""));

        mockMvc.perform(get("/api/v1/auth/avatar/" + fileName))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("AVATAR_NOT_FOUND"));
    }

    @Test
    void dangKyLechConfirmPasswordVaQuenMatKhauKhiChuaCauHinhSmtp() throws Exception {
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"badconfirm@example.com","password":"password123","confirmPassword":"other123","name":"Test","color":"blue"}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"))
                .andExpect(jsonPath("$.message").value("Mật khẩu nhập lại không khớp."));

        mockMvc.perform(get("/api/v1/auth/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.turnstileEnabled").value(false))
                .andExpect(jsonPath("$.data.forgotPasswordEnabled").value(true))
                .andExpect(jsonPath("$.data.forgotPasswordSmtpReady").value(false));

        mockMvc.perform(post("/api/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"viewer@example.com"}
                                """))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("SMTP_NOT_CONFIGURED"))
                .andExpect(jsonPath("$.message").value(containsString("Hỗ trợ")));
    }

    @Test
    void guiEmailSmtpTestVaQuenMatKhauOtpEndToEndQuaLoopbackSmtp() throws Exception {
        try (LoopbackSmtpServer smtpServer = new LoopbackSmtpServer()) {
            try {
                adminOpsService.updateSmtpConfig(new SmtpConfigInput(
                        true,
                        "127.0.0.1",
                        smtpServer.port(),
                        "mailer@99phim.test",
                        "99Phim <no-reply@99phim.test>",
                        false,
                        "smtp-secret-pass",
                        false,
                        true
                ));

                // 1. Kiem tra validate email va gui mail thu nghiem qua AdminOpsController
                mockMvc.perform(post("/api/v1/admin/v2/ops/smtp/test")
                                .header("X-Admin-Token", TEST_ADMIN_TOKEN)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"toEmail":"khong-hop-le"}
                                        """))
                        .andExpect(status().isBadRequest())
                        .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"));

                mockMvc.perform(post("/api/v1/admin/v2/ops/smtp/test")
                                .header("X-Admin-Token", TEST_ADMIN_TOKEN)
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"toEmail":"admin-check@example.com"}
                                        """))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.sent").value(true))
                        .andExpect(jsonPath("$.data.toEmail").value("admin-check@example.com"));

                String rawTestMime = smtpServer.awaitMessage();
                MimeMessage testMime = parseMime(rawTestMime);
                assertEquals("[VuaPhim] Kiểm tra kết nối SMTP", testMime.getSubject());
                assertTrue(String.valueOf(testMime.getContent()).contains("kiểm tra cấu hình SMTP"));

                // 2. Dang ky tai khoan -> yeu cau quen mat khau -> doc OTP tu SMTP loopback -> dat lai mat khau
                mockMvc.perform(post("/api/v1/auth/register")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"email":"e2e-forgot@example.com","password":"OldPassword123","confirmPassword":"OldPassword123","name":"E2E User","color":"blue"}
                                        """))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.user.email").value("e2e-forgot@example.com"));

                mockMvc.perform(post("/api/v1/auth/forgot-password")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"email":"e2e-forgot@example.com"}
                                        """))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.sent").value(true));

                String rawOtpMime = smtpServer.awaitMessage();
                MimeMessage otpMime = parseMime(rawOtpMime);
                assertTrue(otpMime.getSubject().contains("VuaPhim"));
                String decodedBody = String.valueOf(otpMime.getContent());
                Matcher otpMatcher = Pattern.compile("Mã OTP xác nhận của bạn là:\\s*(\\d{6})").matcher(decodedBody);
                assertTrue(otpMatcher.find(), "Khong tim thay ma OTP 6 chu so trong noi dung email");
                String otp = otpMatcher.group(1);

                mockMvc.perform(post("/api/v1/auth/reset-password")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"email":"e2e-forgot@example.com","otp":"%s","newPassword":"NewPassword456","confirmPassword":"NewPassword456"}
                                        """.formatted(otp)))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.reset").value(true));

                // 3. Mat khau cu bi tu choi, mat khau moi dang nhap thanh cong
                mockMvc.perform(post("/api/v1/auth/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"email":"e2e-forgot@example.com","password":"OldPassword123"}
                                        """))
                        .andExpect(status().isUnauthorized())
                        .andExpect(jsonPath("$.code").value("UNAUTHORIZED"));

                mockMvc.perform(post("/api/v1/auth/login")
                                .contentType(MediaType.APPLICATION_JSON)
                                .content("""
                                        {"email":"e2e-forgot@example.com","password":"NewPassword456"}
                                        """))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.user.email").value("e2e-forgot@example.com"));
            } finally {
                // Khoi phuc trang thai SMTP chua cau hinh cho cac test khac trong cung lop
                adminOpsService.updateSmtpConfig(new SmtpConfigInput(
                        false, "", 587, "", "", true, "", true, true
                ));
            }
        }
    }

    private static MimeMessage parseMime(String rawMime) throws Exception {
        Session session = Session.getInstance(new Properties());
        return new MimeMessage(session, new ByteArrayInputStream(rawMime.getBytes(StandardCharsets.ISO_8859_1)));
    }

    /** May chu SMTP loopback toi gian bang ServerSocket de kiem thu gui mail TCP that. */
    private static final class LoopbackSmtpServer implements AutoCloseable {

        private final ServerSocket serverSocket;
        private final BlockingQueue<String> messages = new LinkedBlockingQueue<>();
        private final Thread worker;

        LoopbackSmtpServer() throws IOException {
            this.serverSocket = new ServerSocket(0, 10, InetAddress.getByName("127.0.0.1"));
            this.worker = new Thread(this::acceptLoop, "test-loopback-smtp");
            this.worker.setDaemon(true);
            this.worker.start();
        }

        int port() {
            return serverSocket.getLocalPort();
        }

        String awaitMessage() throws InterruptedException {
            String msg = messages.poll(5, TimeUnit.SECONDS);
            assertNotNull(msg, "Khong nhan duoc email nao qua SMTP loopback");
            return msg;
        }

        private void acceptLoop() {
            while (!serverSocket.isClosed()) {
                try (Socket client = serverSocket.accept()) {
                    handleSession(client);
                } catch (IOException ignored) {
                    if (serverSocket.isClosed()) {
                        break;
                    }
                }
            }
        }

        private void handleSession(Socket client) throws IOException {
            client.setSoTimeout(5_000);
            BufferedReader reader = new BufferedReader(
                    new InputStreamReader(client.getInputStream(), StandardCharsets.ISO_8859_1));
            PrintWriter writer = new PrintWriter(
                    new OutputStreamWriter(client.getOutputStream(), StandardCharsets.ISO_8859_1), false);

            sendLine(writer, "220 localhost ESMTP Loopback");
            String line;
            while ((line = reader.readLine()) != null) {
                String upper = line.toUpperCase(Locale.ROOT);
                if (upper.startsWith("EHLO")) {
                    sendLine(writer, "250-localhost");
                    sendLine(writer, "250-AUTH PLAIN LOGIN");
                    sendLine(writer, "250 OK");
                } else if (upper.startsWith("HELO")) {
                    sendLine(writer, "250 localhost");
                } else if (upper.startsWith("AUTH PLAIN")) {
                    if (line.trim().length() == "AUTH PLAIN".length()) {
                        sendLine(writer, "334 ");
                        reader.readLine();
                    }
                    sendLine(writer, "235 2.7.0 Authentication successful");
                } else if (upper.startsWith("AUTH LOGIN")) {
                    if (line.trim().length() == "AUTH LOGIN".length()) {
                        sendLine(writer, "334 VXNlcm5hbWU6");
                        reader.readLine();
                    }
                    sendLine(writer, "334 UGFzc3dvcmQ6");
                    reader.readLine();
                    sendLine(writer, "235 2.7.0 Authentication successful");
                } else if (upper.startsWith("MAIL FROM:") || upper.startsWith("RCPT TO:")
                        || upper.startsWith("RSET") || upper.startsWith("NOOP")) {
                    sendLine(writer, "250 2.0.0 OK");
                } else if (upper.equals("DATA")) {
                    sendLine(writer, "354 End data with <CR><LF>.<CR><LF>");
                    StringBuilder rawMime = new StringBuilder();
                    String dataLine;
                    while ((dataLine = reader.readLine()) != null) {
                        if (dataLine.equals(".")) {
                            break;
                        }
                        if (dataLine.startsWith("..")) {
                            dataLine = dataLine.substring(1);
                        }
                        rawMime.append(dataLine).append("\r\n");
                    }
                    messages.offer(rawMime.toString());
                    sendLine(writer, "250 2.0.0 OK");
                } else if (upper.equals("QUIT")) {
                    sendLine(writer, "221 2.0.0 Bye");
                    break;
                } else {
                    sendLine(writer, "250 OK");
                }
            }
        }

        private static void sendLine(PrintWriter writer, String line) {
            writer.print(line);
            writer.print("\r\n");
            writer.flush();
        }

        @Override
        public void close() throws IOException {
            serverSocket.close();
        }
    }
}
