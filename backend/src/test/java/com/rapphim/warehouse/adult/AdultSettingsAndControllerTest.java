package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthService;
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

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu AdultSettingsService, AdultInfraHealthService, AdminAdultController, PublicAdultConfigController
 * va mo rong RBAC (adult module + compliance/finance roles).
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdultSettingsAndControllerTest {

    @TempDir
    static Path webTempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> webTempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void unitDefaultsRejectApprovalOffAndUpgradeLegacyRbac(@TempDir Path dir) throws Exception {
        AdultSettingsService svc = new AdultSettingsService(
                dir.resolve("adult-settings.json"), objectMapper, AdultProperties.defaults());
        var defaults = svc.getSettings();
        assertFalse(defaults.enabled());
        assertEquals("manual_all", defaults.approvalMode());
        assertEquals(5, defaults.roomsMaxMembers());
        assertEquals("/phimhay", defaults.neutralExitUrl());
        assertEquals(30, defaults.gateCookieTtlDays());
        assertEquals(30, defaults.kycRetentionDays());
        assertEquals("jpg", defaults.hlsSegmentExt());
        assertEquals(2, defaults.hlsSegmentSeconds());
        assertEquals(1080, defaults.hlsTargetHeight());

        assertThrows(IllegalArgumentException.class, () -> svc.updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null, null, null, null, null, null, null,
                "off", null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null
        )));

        // Nang cap file admin-rbac.json cu (chua co module "adult", adultRbacUpgraded=false)
        String legacyRbacJson = """
                {
                  "hmacSecretBase64": "",
                  "legacyStaffMigrated": true,
                  "rolePermissions": {
                    "super_admin": {
                      "overview": {"view": true, "create": true, "edit": true, "delete": true},
                      "users": {"view": true, "create": true, "edit": true, "delete": true},
                      "system": {"view": true, "create": true, "edit": true, "delete": true}
                    },
                    "content_admin": {
                      "overview": {"view": true, "create": false, "edit": false, "delete": false}
                    },
                    "moderator": {
                      "rooms": {"view": true, "create": true, "edit": true, "delete": true}
                    }
                  },
                  "staffAccounts": [],
                  "moderatorRbacUpgraded": true
                }
                """;
        Files.writeString(dir.resolve("admin-rbac.json"), legacyRbacJson);
        AdminProperties adminProps = new AdminProperties(
                null, dir.resolve("custom-sources.json").toString(), Duration.ofSeconds(5), Duration.ofSeconds(10),
                "bossadmin", "BossPassword123");
        AdminAuthService auth = new AdminAuthService(adminProps, objectMapper);
        AdminPrincipal boss = auth.authenticate(null, "bossadmin", "BossPassword123", "127.0.0.1");
        assertTrue(boss.can("adult", "view"));
        assertTrue(boss.can("adult", "edit"));
        assertTrue(boss.can("adult", "delete"));

        var snapshot = auth.rbacSnapshot(boss);
        assertEquals(7, snapshot.roles().size());
        assertEquals(9, snapshot.modules().size());
        assertTrue(Boolean.TRUE.equals(snapshot.rolePermissions().get("content_admin").get("adult").get("delete")));
        assertTrue(Boolean.TRUE.equals(snapshot.rolePermissions().get("moderator").get("adult").get("edit")));
        assertTrue(Boolean.TRUE.equals(snapshot.rolePermissions().get("compliance").get("adult").get("create")));
        assertTrue(Boolean.TRUE.equals(snapshot.rolePermissions().get("finance").get("adult").get("edit")));
    }

    @Test
    void httpPublicConfigZeroLeakStatusAndRbacEnforcement() throws Exception {
        String rootSession = ensureRootSession();

        // 1. Public config mac dinh enabled=false, khong ro ri media/secrets
        MvcResult pubRes = mockMvc.perform(get("/api/v1/adult/public-config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(false))
                .andExpect(jsonPath("$.data.neutralExitUrl").value("/phimhay"))
                .andExpect(jsonPath("$.data.gateCookieTtlDays").value(30))
                .andExpect(jsonPath("$.data.reviewEtaHours").value("24-72"))
                .andExpect(jsonPath("$.data.roomsMaxMembers").value(5))
                .andExpect(jsonPath("$.data.quickExitEscEnabled").value(true))
                .andExpect(jsonPath("$.data.tvModeEnabled").value(false))
                .andExpect(jsonPath("$.data.rtaLabel").isString())
                .andExpect(jsonPath("$.data.rtaLabel").value(""))
                .andReturn();
        JsonNode pubData = objectMapper.readTree(pubRes.getResponse().getContentAsString()).path("data");
        assertEquals(16, pubData.size());
        assertTrue(pubData.path("adultPreviewEnabled").asBoolean());
        assertEquals("glide", pubData.path("adultPreviewMobileMode").asText());
        assertTrue(pubData.path("videos").isMissingNode());
        assertTrue(pubData.path("gateSecret").isMissingNode());

        // 2. Infra status khi infra-enabled=false khong nem loi
        mockMvc.perform(get("/api/v1/admin/v2/adult/status")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.infraEnabled").value(false))
                .andExpect(jsonPath("$.data.postgresConnected").value(false))
                .andExpect(jsonPath("$.data.redisConnected").value(false))
                .andExpect(jsonPath("$.data.bucket").value("helloworld"));

        // 3. Khong co session -> 401
        mockMvc.perform(get("/api/v1/admin/v2/adult/settings"))
                .andExpect(status().isUnauthorized());

        // 4. Tao staff compliance, finance, ad_manager
        String complianceSession = createAndLoginStaff(rootSession, "comp01", "Compliance", "compliance", "CompPass123");
        String financeSession = createAndLoginStaff(rootSession, "fin01", "Finance", "finance", "FinPass123");
        String adSession = createAndLoginStaff(rootSession, "ad01", "Ad Manager", "ad_manager", "AdPass123");

        // ad_manager bi chan 403 o module adult
        mockMvc.perform(get("/api/v1/admin/v2/adult/status")
                        .header("X-Admin-Session", adSession))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));
        mockMvc.perform(get("/api/v1/admin/v2/adult/settings")
                        .header("X-Admin-Session", adSession))
                .andExpect(status().isForbidden());
        mockMvc.perform(put("/api/v1/admin/v2/adult/settings")
                        .header("X-Admin-Session", adSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":true}"))
                .andExpect(status().isForbidden());

        // compliance va finance doc & sua duoc /settings
        mockMvc.perform(get("/api/v1/admin/v2/adult/settings")
                        .header("X-Admin-Session", complianceSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(false));

        mockMvc.perform(put("/api/v1/admin/v2/adult/settings")
                        .header("X-Admin-Session", financeSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"enabled":true,"approvalMode":"trusted_skip","roomsMaxMembers":4}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(true))
                .andExpect(jsonPath("$.data.approvalMode").value("trusted_skip"))
                .andExpect(jsonPath("$.data.roomsMaxMembers").value(4));

        // 5. approvalMode="off" bi tu choi 400
        mockMvc.perform(put("/api/v1/admin/v2/adult/settings")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"approvalMode":"off"}
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"))
                .andExpect(jsonPath("$.message").value(containsString("không được phép tắt duyệt")));

        // 5b. neutralExitUrl doc hai (/\\evil.com, javascript:, user:pass@) bi tu choi 400
        for (String badExit : new String[]{"/\\evil.com", "javascript:alert(1)", "https://user:pass@evil.com"}) {
            mockMvc.perform(put("/api/v1/admin/v2/adult/settings")
                            .header("X-Admin-Session", rootSession)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(java.util.Map.of("neutralExitUrl", badExit))))
                    .andExpect(status().isBadRequest())
                    .andExpect(jsonPath("$.code").value("INVALID_PARAMETER"));
        }

        // 5c. Du lieu ban tren dia bi sanitize khi khoi tao AdultSettingsService
        Path dirtySettingsFile = webTempDir.resolve("dirty-adult-settings.json");
        Files.writeString(dirtySettingsFile, """
                {"approvalMode":"off","neutralExitUrl":"javascript:alert(1)","hlsSegmentExt":"php"}
                """);
        AdultSettingsService sanitized = new AdultSettingsService(dirtySettingsFile, objectMapper, AdultProperties.defaults());
        assertEquals("manual_all", sanitized.getSettings().approvalMode());
        assertEquals("/phimhay", sanitized.getSettings().neutralExitUrl());
        assertEquals("jpg", sanitized.getSettings().hlsSegmentExt());

        // 6. Public config phan anh enabled=true sau khi update
        mockMvc.perform(get("/api/v1/adult/public-config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(true))
                .andExpect(jsonPath("$.data.roomsMaxMembers").value(4));

        // 7. Spec 008: payoutEnabled/payoutNotice va GET/PUT /r2/schedule + RBAC
        mockMvc.perform(get("/api/v1/admin/v2/adult/r2/schedule")
                        .header("X-Admin-Session", adSession))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/v1/admin/v2/adult/r2/schedule")
                        .header("X-Admin-Session", financeSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.autoSyncEnabled").value(true))
                .andExpect(jsonPath("$.data.scheduleMode").value("fixed_hours"))
                .andExpect(jsonPath("$.data.scheduleHours").value("0,6"))
                .andExpect(jsonPath("$.data.intervalMinutes").value(720));

        mockMvc.perform(put("/api/v1/admin/v2/adult/r2/schedule")
                        .header("X-Admin-Session", financeSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"autoSyncEnabled":false,"scheduleMode":"interval","scheduleHours":"12, 4","intervalMinutes":180}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.autoSyncEnabled").value(false))
                .andExpect(jsonPath("$.data.scheduleMode").value("interval"))
                .andExpect(jsonPath("$.data.scheduleHours").value("4,12"))
                .andExpect(jsonPath("$.data.intervalMinutes").value(180));

        mockMvc.perform(put("/api/v1/admin/v2/adult/settings")
                        .header("X-Admin-Session", financeSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"payoutEnabled":false,"payoutNotice":"Tam ngung chi tra de doi soat"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.payoutEnabled").value(false))
                .andExpect(jsonPath("$.data.payoutNotice").value("Tam ngung chi tra de doi soat"));

        // 8. GlobalExceptionHandler tra R2_AUTH_ERROR (502) khi R2 tu choi xac thuc 403
        var r2Handler = new com.rapphim.warehouse.exception.GlobalExceptionHandler();
        var mockReq = new org.springframework.mock.web.MockHttpServletRequest("POST", "/api/v1/adult/upload/init");
        var r2Resp = r2Handler.handleIllegalState(
                new IllegalStateException("Cloudflare R2 từ chối xác thực (HTTP 403)."), mockReq);
        assertEquals(502, r2Resp.getStatusCode().value());
        assertNotNull(r2Resp.getBody());
        assertEquals("R2_AUTH_ERROR", r2Resp.getBody().code());
        assertTrue(r2Resp.getBody().message().contains("403"));
    }

    private String ensureRootSession() throws Exception {
        MvcResult statusRes = mockMvc.perform(get("/api/v1/admin/auth/status"))
                .andExpect(status().isOk())
                .andReturn();
        boolean needsSetup = objectMapper.readTree(statusRes.getResponse().getContentAsString())
                .path("data").path("needsSetup").asBoolean();
        if (needsSetup) {
            MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                            .contentType(MediaType.APPLICATION_JSON)
                            .content("""
                                    {"username":"adultroot","password":"RootPassword123","displayName":"Adult Root"}
                                    """))
                    .andExpect(status().isOk())
                    .andReturn();
            return objectMapper.readTree(setupRes.getResponse().getContentAsString())
                    .path("data").path("sessionToken").asText();
        }
        MvcResult loginRes = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"adultroot","password":"RootPassword123"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }

    private String createAndLoginStaff(String rootSession, String user, String display, String role, String pass) throws Exception {
        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"%s","displayName":"%s","role":"%s","password":"%s"}
                                """.formatted(user, display, role, pass)))
                .andExpect(status().isOk());

        MvcResult loginRes = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"%s","password":"%s"}
                                """.formatted(user, pass)))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }
}
