package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.gate.AdultGateService;
import com.rapphim.warehouse.adult.gate.AgeVerificationProvider.VerificationRequest;
import com.rapphim.warehouse.adult.gate.SelfDeclaredAgeVerificationProvider;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import jakarta.servlet.http.Cookie;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.LocalDate;
import java.util.Map;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Phase 1 /phim18: xac minh tuoi (dob + adultConfirmedAt),
 * AdultGateService (HMAC token + bam IP), AdultGateInterceptor (0 leaked bytes),
 * AdultGateController va luong dang ky / cap nhat tuoi.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdultGateAndAuthTest {

    @TempDir
    static Path webTempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> webTempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        registry.add("rapphim.adult.gate-secret", () -> "test-phase1-adult-gate-secret-32chars!");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AdultSettingsService adultSettingsService;

    @Autowired
    private AdultGateService adultGateService;

    @Test
    void unitAgeVerificationGateTokenAndLegacyJsonCompat(@TempDir Path dir) throws Exception {
        // 1. SelfDeclaredAgeVerificationProvider kiem tra tuoi theo Asia/Ho_Chi_Minh
        SelfDeclaredAgeVerificationProvider provider = new SelfDeclaredAgeVerificationProvider();
        assertEquals("self_declared", provider.method());

        LocalDate todayVn = LocalDate.now(SelfDeclaredAgeVerificationProvider.VN_ZONE);
        String exact18 = todayVn.minusYears(18).toString();
        String under18 = todayVn.minusYears(18).plusDays(1).toString();

        assertTrue(provider.verify(new VerificationRequest("u1", exact18, true)).verified());
        assertFalse(provider.verify(new VerificationRequest("u1", exact18, false)).verified());
        assertFalse(provider.verify(new VerificationRequest("u1", under18, true)).verified());
        assertFalse(provider.verify(new VerificationRequest("u1", "1899-12-31", true)).verified());
        assertFalse(provider.verify(new VerificationRequest("u1", "2000-02-30", true)).verified());
        assertFalse(provider.verify(new VerificationRequest("u1", "2000/01/01", true)).verified());

        // 2. AdultGateService mint/verify token, fallback key va ring buffer 500 dong IP hash
        AdultProperties noSecretProps = AdultProperties.defaults();
        AdminProperties adminFallback = new AdminProperties(
                "admin-fallback-secret", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        AdultGateService fallbackGate = new AdultGateService(noSecretProps, adminFallback);
        String token = fallbackGate.mintGateToken("user-123", 30);
        assertTrue(token.startsWith("v1."));
        assertEquals(4, token.split("\\.").length);
        assertTrue(fallbackGate.verifyGateToken(token, "user-123"));
        assertFalse(fallbackGate.verifyGateToken(token, "user-999"));
        assertFalse(fallbackGate.verifyGateToken(token + "0", "user-123"));

        // Tampered expEpochSec
        String[] parts = token.split("\\.");
        String expiredToken = parts[0] + "." + parts[1] + ".1000." + parts[3];
        assertFalse(fallbackGate.verifyGateToken(expiredToken, "user-123"));

        // Ephemeral SecureRandom fallback khi ca gateSecret lan adminToken deu rong
        AdultGateService ephemeralGate = new AdultGateService(
                AdultProperties.defaults(),
                new AdminProperties(null, dir.resolve("custom-sources.json").toString(),
                        Duration.ofSeconds(5), Duration.ofSeconds(10)));
        String ephToken = ephemeralGate.mintGateToken("u-eph", 7);
        assertTrue(ephemeralGate.verifyGateToken(ephToken, "u-eph"));

        // Ring buffer gioi han 500 va khong luu IP tho
        for (int i = 0; i < 510; i++) {
            ephemeralGate.recordGateAction("u-" + i, "203.0.113." + (i % 250), "JUnit", "confirm");
        }
        var logs = ephemeralGate.recentGateLogs();
        assertEquals(500, logs.size());
        assertEquals("u-10", logs.get(0).userId());
        assertEquals(64, logs.get(0).ipHash().length());
        assertFalse(logs.get(0).ipHash().contains("203.0.113"));

        // 3. Tuong thich nguoc JSON cu khong co dob & adultConfirmedAt
        String legacyViewerState = """
                {
                  "hmacSecretBase64": "",
                  "accounts": [
                    {
                      "id": "legacy-user-1",
                      "email": "legacy@example.com",
                      "displayName": "Legacy User",
                      "color": "brand",
                      "passwordHash": "salt:hash",
                      "createdAt": "2025-01-01T00:00:00Z",
                      "authProvider": "local",
                      "sessionMinEpoch": 0
                    }
                  ],
                  "libraries": {}
                }
                """;
        Files.writeString(dir.resolve("viewer-state.json"), legacyViewerState);
        ViewerAuthService authService = new ViewerAuthService(adminFallback, objectMapper);
        assertFalse(authService.isAdultEligible("legacy-user-1"));
        assertNull(authService.findDobByUserId("legacy-user-1"));
        var normalReg = authService.register(new RegisterInput("normal@example.com", "secret123", "Normal", "blue"));
        assertFalse(normalReg.user().adultVerified());
        assertNull(normalReg.user().dob());
    }

    @Test
    void httpInterceptorGateFlowAndZeroLeakedBytes() throws Exception {
        // Dam bao trang thai ban dau tat -> bat trong test
        setAdultEnabled(false);

        // 1. Khong dang nhap / token sai -> 401 voi 0 media bytes
        MvcResult unauthPing = mockMvc.perform(get("/api/v1/adult/me/ping"))
                .andExpect(status().isUnauthorized())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.success").value(false))
                .andExpect(jsonPath("$.code").value("UNAUTHORIZED"))
                .andReturn();
        assertZeroMediaLeak(unauthPing.getResponse().getContentAsString());

        MvcResult guestPing = mockMvc.perform(get("/api/v1/adult/me/ping")
                        .header("X-Viewer-Token", "guest-invalid-token"))
                .andExpect(status().isUnauthorized())
                .andReturn();
        assertZeroMediaLeak(guestPing.getResponse().getContentAsString());

        mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dob\":\"1998-05-20\",\"selfDeclaredAdult\":true}"))
                .andExpect(status().isUnauthorized());

        // 2. Dang ky voi dob duoi 18 tuoi -> 400; dang ky khong dob (site chinh) -> 200; dang ky 18+ -> 200
        String underageDob = LocalDate.now(SelfDeclaredAgeVerificationProvider.VN_ZONE)
                .minusYears(17).toString();
        mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "email", "underage@example.com",
                                "password", "pass1234",
                                "name", "Underage",
                                "dob", underageDob
                        ))))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"));

        String normalToken = registerUser("phimhay-user@example.com", "pass1234", "PhimHay User", null);
        String adultToken = registerUser("adult-user@example.com", "pass1234", "Adult User", "1996-08-15");
        String otherToken = registerUser("other-user@example.com", "pass1234", "Other User", "1995-03-10");

        // 3. Khi adult.enabled=false -> /me/ping va /gate/confirm tra 403 ADULT_DISABLED
        MvcResult disabledPing = mockMvc.perform(get("/api/v1/adult/me/ping")
                        .header("X-Viewer-Token", adultToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ADULT_DISABLED"))
                .andReturn();
        assertZeroMediaLeak(disabledPing.getResponse().getContentAsString());

        mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .header("X-Viewer-Token", adultToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selfDeclaredAdult\":true}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ADULT_DISABLED"));

        // Bat adult.enabled=true
        setAdultEnabled(true);

        // 4. Da dang nhap nhung chua co adult_gate -> 403 ADULT_GATE_REQUIRED
        MvcResult noGatePing = mockMvc.perform(get("/api/v1/adult/me/ping")
                        .header("X-Viewer-Token", adultToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ADULT_GATE_REQUIRED"))
                .andReturn();
        assertZeroMediaLeak(noGatePing.getResponse().getContentAsString());

        // 5. GET /gate/status cho khach & user da dang nhap
        mockMvc.perform(get("/api/v1/adult/gate/status"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.data.enabled").value(true))
                .andExpect(jsonPath("$.data.authenticated").value(false))
                .andExpect(jsonPath("$.data.ageVerified").value(false))
                .andExpect(jsonPath("$.data.hasDob").value(false))
                .andExpect(jsonPath("$.data.gateValid").value(false))
                .andExpect(jsonPath("$.data.neutralExitUrl").value("/phimhay"));

        mockMvc.perform(get("/api/v1/adult/gate/status")
                        .header("X-Viewer-Token", adultToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.authenticated").value(true))
                .andExpect(jsonPath("$.data.ageVerified").value(true))
                .andExpect(jsonPath("$.data.hasDob").value(true))
                .andExpect(jsonPath("$.data.gateValid").value(false));

        // 6. PUT /api/v1/auth/adult-age cho user chua co dob
        mockMvc.perform(put("/api/v1/auth/adult-age")
                        .header("X-Viewer-Token", normalToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of(
                                "dob", underageDob,
                                "selfDeclaredAdult", true
                        ))))
                .andExpect(status().isBadRequest());

        mockMvc.perform(put("/api/v1/auth/adult-age")
                        .header("X-Viewer-Token", normalToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dob\":\"1999-11-20\",\"selfDeclaredAdult\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.dob").value("1999-11-20"))
                .andExpect(jsonPath("$.data.adultVerified").value(true));

        // 7. POST /api/v1/adult/gate/confirm cap gateToken
        MvcResult confirmRes = mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .header("X-Viewer-Token", adultToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"selfDeclaredAdult\":true}"))
                .andExpect(status().isOk())
                .andExpect(header().string("Cache-Control", containsString("no-store")))
                .andExpect(jsonPath("$.data.gateToken").isString())
                .andExpect(jsonPath("$.data.maxAgeSec").value(30L * 86_400L))
                .andExpect(jsonPath("$.data.expiresAt").isString())
                .andExpect(jsonPath("$.data.neutralExitUrl").value("/phimhay"))
                .andReturn();
        String gateToken = objectMapper.readTree(confirmRes.getResponse().getContentAsString())
                .path("data").path("gateToken").asText();

        // Tampered token -> 403
        mockMvc.perform(get("/api/v1/adult/me/ping")
                        .header("X-Viewer-Token", adultToken)
                        .header("X-Adult-Gate", gateToken + "bad"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ADULT_GATE_REQUIRED"));

        // Wrong user -> 403
        mockMvc.perform(get("/api/v1/adult/me/ping")
                        .header("X-Viewer-Token", otherToken)
                        .header("X-Adult-Gate", gateToken))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("ADULT_GATE_REQUIRED"));

        // Valid token qua header -> 200
        mockMvc.perform(get("/api/v1/adult/me/ping")
                        .header("X-Viewer-Token", adultToken)
                        .header("X-Adult-Gate", gateToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.ok").value(true));

        // Valid token qua cookie rapphim_adult_gate -> 200
        mockMvc.perform(get("/api/v1/adult/me/ping")
                        .header("X-Viewer-Token", adultToken)
                        .cookie(new Cookie(AdultGateService.GATE_COOKIE, gateToken)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.ok").value(true));

        // GET /gate/status luc nay gateValid=true
        mockMvc.perform(get("/api/v1/adult/gate/status")
                        .header("X-Viewer-Token", adultToken)
                        .header("X-Adult-Gate", gateToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.gateValid").value(true));

        // POST /gate/exit ghi log va tra redirectUrl
        int logsBeforeExit = adultGateService.recentGateLogs().size();
        mockMvc.perform(post("/api/v1/adult/gate/exit")
                        .header("X-Viewer-Token", adultToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.redirectUrl").value("/phimhay"));
        assertTrue(adultGateService.recentGateLogs().size() > logsBeforeExit);
    }

    private String registerUser(String email, String password, String name, String dob) throws Exception {
        var payload = new java.util.LinkedHashMap<String, Object>();
        payload.put("email", email);
        payload.put("password", password);
        payload.put("name", name);
        if (dob != null) {
            payload.put("dob", dob);
        }
        MvcResult res = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(payload)))
                .andExpect(status().isOk())
                .andReturn();
        JsonNode root = objectMapper.readTree(res.getResponse().getContentAsString());
        if (dob != null) {
            assertTrue(root.path("data").path("user").path("adultVerified").asBoolean());
            assertEquals(dob, root.path("data").path("user").path("dob").asText());
        } else {
            assertFalse(root.path("data").path("user").path("adultVerified").asBoolean());
        }
        return root.path("data").path("token").asText();
    }

    private void setAdultEnabled(boolean enabled) {
        adultSettingsService.updateSettings(new AdultSettingsPatch(
                enabled, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null
        ));
    }

    private void assertZeroMediaLeak(String jsonBody) throws Exception {
        JsonNode node = objectMapper.readTree(jsonBody);
        assertFalse(node.path("success").asBoolean());
        assertTrue(node.path("data").isMissingNode() || node.path("data").isNull());
        assertTrue(node.path("videos").isMissingNode());
        assertTrue(node.path("hlsMasterUrl").isMissingNode());
        assertTrue(node.path("title").isMissingNode());
    }
}
