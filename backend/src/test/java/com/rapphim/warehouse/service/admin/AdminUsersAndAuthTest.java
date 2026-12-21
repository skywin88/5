package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService.ForbiddenRoleException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.LoginInput;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminRateLimitException;
import com.rapphim.warehouse.service.admin.AdminAuthModels.SecurityConfigInput;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffSaveInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBlockedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PulseInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserPatchInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.ViewerBannedException;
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
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicReference;

import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.matchesPattern;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu day du Pha 1A: RBAC 5 vai tro x 8x4 quyen, PBKDF2 + nang cap SHA-256 cu,
 * luu ben vung khoa HMAC, IP whitelist, danh ba nguoi dung hop nhat, IP/CIDR ban,
 * canh bao, ho tro, Pulse, forceLogout, resetPassword va dong bo VIP voi quang cao.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdminUsersAndAuthTest {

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

    private static AdminProperties propsFor(Path dir, String token) {
        return new AdminProperties(
                token,
                dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
    }

    // ------------------------------------------------------------------ Unit tests co lap theo thu muc tam

    @Test
    void rbacLucian184KhoaHmacBenVungVaNangCapSha256Cu(@TempDir Path dir) throws Exception {
        String salt = "00112233445566778899aabb";
        byte[] digest = MessageDigest.getInstance("SHA-256")
                .digest((salt + ":legacyPass99").getBytes(StandardCharsets.UTF_8));
        String legacyHash = salt + ":" + HexFormat.of().formatHex(digest);
        String legacyJson = """
                {
                  "staffAccounts": [
                    {
                      "id": "legacy-staff-1",
                      "username": "olduploader",
                      "displayName": "Uploader Cu",
                      "role": "editor",
                      "passwordHash": "%s",
                      "enabled": true,
                      "createdAt": "2025-01-01T00:00:00Z"
                    }
                  ]
                }
                """.formatted(legacyHash);
        Files.writeString(dir.resolve("admin-state.json"), legacyJson);

        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, null);

        AdminAuthService boot1 = new AdminAuthService(props, mapper);
        assertFalse(boot1.needsInitialSetup());

        AdminPrincipal legacyLogin = boot1.authenticate(null, "olduploader", "legacyPass99", "127.0.0.1");
        assertEquals("uploader", legacyLogin.role());
        assertTrue(legacyLogin.can("movies", "edit"));
        assertFalse(legacyLogin.can("system", "edit"));

        String rbacRaw = Files.readString(dir.resolve("admin-rbac.json"));
        assertTrue(rbacRaw.contains("pbkdf2$"));
        assertFalse(rbacRaw.contains(legacyHash));
        assertFalse(rbacRaw.contains("legacyPass99"));

        // Khoi dong lai lan 2: sessionToken cu van hop le nho hmacSecretBase64 trong admin-rbac.json
        AdminAuthService boot2 = new AdminAuthService(props, mapper);
        AdminPrincipal resumed = boot2.verifyTokenOrSession(null, legacyLogin.sessionToken(), "movies", "view", "127.0.0.1");
        assertEquals("olduploader", resumed.actor());

        // Tao super_admin va kiem tra Lucian #184 + custom overrides + IP whitelist + rate limit
        boot2.saveStaff(new StaffSaveInput(null, "boss", "Boss", "superadmin", "BossPass123", true, null));
        boot2.updateRolePermissions("super_admin", Map.of(
                "users", Map.of("view", false, "create", false, "edit", false, "delete", false),
                "system", Map.of("view", false, "create", false, "edit", false, "delete", false)
        ));
        AdminPrincipal boss = boot2.authenticate(null, "boss", "BossPass123", "127.0.0.1");
        assertTrue(boss.can("users", "delete"));
        assertTrue(boss.can("system", "edit"));

        boot2.saveStaff(new StaffSaveInput(null, "admod", "Ad Mod", "ad_manager", "AdPass123", true,
                Map.of("movies", Map.of("view", true))));
        AdminPrincipal adMod = boot2.authenticate(null, "admod", "AdPass123", "127.0.0.1");
        assertTrue(adMod.can("ads", "create"));
        assertTrue(adMod.can("movies", "view"));
        assertFalse(adMod.can("users", "view"));

        var sec = boot2.updateSecurityConfig(new SecurityConfigInput("cua-sau-admin", List.of("10.20.0.0/24"), 24));
        assertEquals("cua-sau-admin", sec.adminSlug());
        assertEquals(24, sec.sessionTtlHours());
        assertDoesNotThrow(() -> boot2.verifyTokenOrSession(null, boss.sessionToken(), "system", "view", "10.20.0.55"));
        assertThrows(ForbiddenRoleException.class,
                () -> boot2.verifyTokenOrSession(null, boss.sessionToken(), "system", "view", "192.168.1.9"));

        for (int i = 0; i < 5; i++) {
            assertThrows(UnauthorizedException.class,
                    () -> boot2.authenticate(null, "boss", "wrong-pw", "10.20.0.55"));
        }
        assertThrows(AdminRateLimitException.class,
                () -> boot2.authenticate(null, "boss", "BossPass123", "10.20.0.55"));
    }

    @Test
    void diTruThanhVienCuShortIdGioiHanBoNhoIpBanVaCidr(@TempDir Path dir) throws Exception {
        String legacyUsersJson = """
                {
                  "members": [
                    {
                      "id": "legacy-member-1",
                      "name": "Khach VIP Cu",
                      "tier": "vip",
                      "vipExpiresAt": "%s",
                      "banned": false,
                      "banReason": "",
                      "note": "Di tru tu ban cu",
                      "updatedAt": "2025-12-01T00:00:00Z"
                    }
                  ]
                }
                """.formatted(Instant.now().plusSeconds(3600).toString());
        Files.writeString(dir.resolve("admin-state.json"), legacyUsersJson);

        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, null);
        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper,
                new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth);
        usersRef.set(users);

        var page = users.listUsers("Khach VIP Cu", null, null, 1, 20);
        assertEquals(1, page.items().size());
        assertTrue(page.items().get(0).shortId().matches("^USR-[A-Z0-9]{6}$"));
        assertTrue(page.items().get(0).vipActive());

        var reg = viewerAuth.register(
                new RegisterInput("tracker@example.com", "secret123", "Tracker", "blue"),
                "203.0.113.10", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0", "VN");
        var found = users.listUsers("tracker@example.com", null, null, 1, 20).items().get(0);
        String shortId = found.shortId();
        assertEquals("VN", found.currentGeo());
        assertEquals("Windows • Chrome", found.currentDevice());

        for (int i = 1; i <= 35; i++) {
            users.pulse(reg.user().id(), new PulseInput("/xem", "watch_tick", "Tap " + i),
                    "198.51.100." + i,
                    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1",
                    null);
        }
        var detail = users.getUserDetail(shortId);
        assertEquals(AdminUsersModels.MAX_IP_HISTORY, detail.ipHistory().size());
        assertEquals(AdminUsersModels.MAX_INTERACTIONS, detail.interactionLogs().size());
        assertEquals("Không rõ", detail.user().currentGeo());
        assertEquals("iOS • Safari", detail.user().currentDevice());

        for (int i = 0; i < 110; i++) {
            users.sendWarning(shortId, "Canh bao " + i, "Noi dung " + i, "info", "mod");
        }
        assertEquals(AdminUsersModels.MAX_WARNINGS, users.getUserDetail(shortId).warnings().size());

        var allWarnings = users.listWarnings();
        assertEquals(AdminUsersModels.MAX_WARNINGS, allWarnings.size());
        assertEquals("Canh bao 109", allWarnings.get(0).title());
        String deletedWarningId = allWarnings.get(0).id();
        users.deleteWarning(deletedWarningId);
        assertEquals(AdminUsersModels.MAX_WARNINGS - 1, users.listWarnings().size());
        assertFalse(users.listWarnings().stream().anyMatch(w -> w.id().equals(deletedWarningId)));
        assertThrows(ResourceNotFoundException.class, () -> users.deleteWarning("missing-warning-id"));

        // Routine heartbeat (khong action, cung IP/UA/geo, < 5 phut) khong ghi de admin-users.json
        Path usersJsonPath = dir.resolve("admin-users.json");
        int logsBeforeThrottle = users.getUserDetail(shortId).interactionLogs().size();
        String rawBeforeThrottle = Files.readString(usersJsonPath);
        var throttledPulse = users.pulse(reg.user().id(), new PulseInput("/phim/mai", null, null),
                "198.51.100.35",
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1",
                null);
        assertEquals(0L, throttledPulse.configVersion());
        assertEquals(rawBeforeThrottle, Files.readString(usersJsonPath));
        assertEquals(logsBeforeThrottle, users.getUserDetail(shortId).interactionLogs().size());

        // Explicit action="watch_tick" van phai ghi xuong dia ngay lap tuc
        users.pulse(reg.user().id(), new PulseInput("/phim/mai", "watch_tick", "Tap cuoi"),
                "198.51.100.35",
                "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1",
                null);
        assertNotEquals(rawBeforeThrottle, Files.readString(usersJsonPath));
        assertEquals("Tap cuoi", users.getUserDetail(shortId).interactionLogs().get(0).detail());

        for (int i = 0; i < 45; i++) {
            users.sendViewerSupportMessage(reg.user().id(), "Ho tro", "Tin " + i);
        }
        assertEquals(AdminUsersModels.MAX_MESSAGES, users.listSupportTickets(null, shortId).get(0).messages().size());

        var cidrBan = users.addIpBan(new IpBanInput("192.168.77.0/24", "Spam subnet", null), "admin");
        var v6Ban = users.addIpBan(new IpBanInput("2001:db8::1", "Spam v6", null), "admin");
        assertTrue(users.isIpBlocked("192.168.77.42"));
        assertFalse(users.isIpBlocked("192.168.78.42"));
        assertTrue(users.isIpBlocked("2001:db8:0:0:0:0:0:1"));
        assertThrows(IpBlockedException.class, () ->
                viewerAuth.login(new LoginInput("tracker@example.com", "secret123"), "192.168.77.9"));
        assertTrue(users.removeIpBan(cidrBan.id()));
        assertTrue(users.removeIpBan(v6Ban.id()));
        assertFalse(users.isIpBlocked("192.168.77.42"));

        users.updateUser(shortId, new UserPatchInput(null, null, null, null, "temporary",
                "Het han", Instant.now().minusSeconds(60).toString(), null, null), "mod");
        assertDoesNotThrow(() -> viewerAuth.me(reg.token()));

        users.updateUser(shortId, new UserPatchInput(null, null, null, null, "shadowban",
                "An danh", null, null, null), "mod");
        assertDoesNotThrow(() -> viewerAuth.me(reg.token()));

        users.updateUser(shortId, new UserPatchInput(null, null, null, null, "permanent",
                "Vi pham nghiem trong", null, null, null), "mod");
        assertThrows(ViewerBannedException.class, () -> viewerAuth.me(reg.token()));
        assertThrows(ViewerBannedException.class,
                () -> viewerAuth.login(new LoginInput("tracker@example.com", "secret123"), "127.0.0.1"));
    }

    // ------------------------------------------------------------------ End-to-End HTTP Integration (MockMvc)

    @Test
    void luongTichHopHttpDayDuRbacUsersPulseCanhBaoHoTroVaVipSync() throws Exception {
        mockMvc.perform(get("/api/v1/admin/auth/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.needsSetup").value(true))
                .andExpect(jsonPath("$.data.adminSlug").value("admin"));

        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"rootadmin","password":"RootPassword123","displayName":"Root Admin"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("superadmin"))
                .andExpect(jsonPath("$.data.canonicalRole").value("super_admin"))
                .andExpect(jsonPath("$.data.permissions.users.delete").value(true))
                .andExpect(jsonPath("$.data.adminSlug").value("admin"))
                .andReturn();

        String rootSession = objectMapper.readTree(setupRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        mockMvc.perform(post("/api/v1/admin/v2/rbac/staff")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"mod01","displayName":"Mod Mot","role":"moderator","password":"ModPass123"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.role").value("moderator"));

        MvcResult modLogin = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"mod01","password":"ModPass123"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.permissions.users.edit").value(true))
                .andExpect(jsonPath("$.data.permissions.system.view").value(false))
                .andReturn();
        String modSession = objectMapper.readTree(modLogin.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        mockMvc.perform(get("/api/v1/admin/v2/rbac")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORBIDDEN"));

        mockMvc.perform(get("/api/v1/admin/v2/users/summary")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/admin/ads")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {
                                  "title": "Banner Kiem Thu VIP",
                                  "placement": "header_banner",
                                  "mediaType": "image",
                                  "mediaUrl": "https://cdn.example/ad.webp",
                                  "targetUrl": "https://example.com",
                                  "deviceTarget": "all",
                                  "isActive": true
                                }
                                """))
                .andExpect(status().isOk());

        MvcResult viewerReg = mockMvc.perform(post("/api/v1/auth/register")
                        .header("X-Forwarded-For", "198.51.100.25")
                        .header("CF-IPCountry", "VN")
                        .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0) Firefox/122.0")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"vip.viewer@example.com","password":"ViewerPass123","name":"Khan Gia VIP","color":"amber"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String viewerToken = objectMapper.readTree(viewerReg.getResponse().getContentAsString())
                .path("data").path("token").asText();

        mockMvc.perform(put("/api/v1/auth/library")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"favorites":[{"slug":"mai-2024"}],"history":[{"slug":"dao-pho"}],"searches":["co trang"],"positions":{"kkphim:mai-2024:0:0":95}}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/layout/placements")
                        .header("X-Viewer-Token", viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.placements.length()").value(1));

        MvcResult usersRes = mockMvc.perform(get("/api/v1/admin/v2/users")
                        .header("X-Admin-Session", modSession)
                        .param("q", "vip.viewer@example.com"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].shortId").value(matchesPattern("^USR-[A-Z0-9]{6}$")))
                .andReturn();
        String shortId = objectMapper.readTree(usersRes.getResponse().getContentAsString())
                .path("data").path("items").get(0).path("shortId").asText();

        mockMvc.perform(patch("/api/v1/admin/v2/users/" + shortId)
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"verified":true,"tier":"vip","vipExpiresAt":"%s","note":"VIP test"}
                                """.formatted(Instant.now().plusSeconds(3600).toString())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.vipActive").value(true))
                .andExpect(jsonPath("$.data.verified").value(true));

        mockMvc.perform(get("/api/v1/layout/placements")
                        .header("X-Viewer-Token", viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.enabled").value(false))
                .andExpect(jsonPath("$.data.placements.length()").value(0));

        MvcResult warnRes = mockMvc.perform(post("/api/v1/admin/v2/users/" + shortId + "/warn")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"title":"Nhac nho","message":"Vui long giu lich su","severity":"warning"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String warningId = objectMapper.readTree(warnRes.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(post("/api/v1/auth/support")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"subject":"Loi phu de","message":"Tap 3 bi lech phu de"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadByAdmin").value(true));

        mockMvc.perform(get("/api/v1/admin/v2/users/support-tickets")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].shortId").value(shortId));

        mockMvc.perform(post("/api/v1/admin/v2/users/" + shortId + "/support")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"message":"Da sua phu de tap 3 cho ban roi nhe!","status":"replied"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadByUser").value(true));

        mockMvc.perform(post("/api/v1/auth/pulse")
                        .header("X-Viewer-Token", viewerToken)
                        .header("X-Forwarded-For", "198.51.100.99")
                        .header("CF-IPCountry", "JP")
                        .header("User-Agent", "Mozilla/5.0 (Linux; Android 14) Chrome/121.0.0.0")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"path":"/xem/mai-2024","action":"watch_tick"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.vipActive").value(true))
                .andExpect(jsonPath("$.data.warnings.length()").value(1))
                .andExpect(jsonPath("$.data.unreadSupportCount").value(1))
                .andExpect(jsonPath("$.data.configVersion").isNumber());

        mockMvc.perform(post("/api/v1/auth/warnings/" + warningId + "/ack")
                        .header("X-Viewer-Token", viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.acked").value(true));

        mockMvc.perform(get("/api/v1/admin/v2/users/warnings")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(warningId));

        mockMvc.perform(delete("/api/v1/admin/v2/users/warnings/" + warningId)
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deleted").value(true))
                .andExpect(jsonPath("$.data.id").value(warningId));

        mockMvc.perform(get("/api/v1/admin/v2/users/warnings")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));

        mockMvc.perform(delete("/api/v1/admin/v2/users/warnings/" + warningId)
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("WARNING_NOT_FOUND"));

        mockMvc.perform(get("/api/v1/auth/support")
                        .header("X-Viewer-Token", viewerToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].messages.length()").value(2));

        mockMvc.perform(get("/api/v1/admin/v2/users/" + shortId)
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.library.favorites[0].slug").value("mai-2024"))
                .andExpect(jsonPath("$.data.ipHistory.length()").value(2))
                .andExpect(jsonPath("$.data.ipHistory[0].ip").value("198.51.100.99"))
                .andExpect(jsonPath("$.data.ipHistory[0].geo").value("JP"))
                .andExpect(jsonPath("$.data.ipHistory[0].device").value("Android • Chrome"))
                .andExpect(jsonPath("$.data.ipHistory[1].ip").value("198.51.100.25"));

        // 7. RBAC matrix, security slug & IP/CIDR ban qua HTTP
        mockMvc.perform(get("/api/v1/admin/v2/rbac")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.roles.length()").value(7))
                .andExpect(jsonPath("$.data.modules.length()").value(9));

        mockMvc.perform(post("/api/v1/admin/v2/rbac/roles")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"role":"super_admin","permissions":{"system":{"view":false,"create":false,"edit":false,"delete":false}}}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.system.edit").value(true))
                .andExpect(jsonPath("$.data.users.delete").value(true));

        mockMvc.perform(post("/api/v1/admin/v2/rbac/security")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"adminSlug":"quantri-rieng","sessionTtlHours":24}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.adminSlug").value("quantri-rieng"))
                .andExpect(jsonPath("$.data.sessionTtlHours").value(24));

        mockMvc.perform(get("/api/v1/admin/auth/status"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.adminSlug").value("quantri-rieng"));

        MvcResult ipBanRes = mockMvc.perform(post("/api/v1/admin/v2/users/ip-bans")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"target":"203.0.113.0/24","reason":"Chan subnet test"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String ipBanId = objectMapper.readTree(ipBanRes.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(get("/api/v1/admin/v2/users/ip-bans")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].target").value("203.0.113.0/24"));

        mockMvc.perform(post("/api/v1/auth/pulse")
                        .header("X-Forwarded-For", "203.0.113.88"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("IP_BLOCKED"));

        mockMvc.perform(delete("/api/v1/admin/v2/users/ip-bans/" + ipBanId)
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/auth/pulse")
                        .header("X-Forwarded-For", "203.0.113.88"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/admin/v2/users/" + shortId + "/force-logout")
                        .header("X-Admin-Session", modSession))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/auth/me")
                        .header("X-Viewer-Token", viewerToken))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/admin/v2/users/" + shortId + "/reset-password")
                        .header("X-Admin-Session", modSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"newPassword":"NewSecretPassword99"}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"vip.viewer@example.com","password":"ViewerPass123"}
                                """))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/auth/login")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"vip.viewer@example.com","password":"NewSecretPassword99"}
                                """))
                .andExpect(status().isOk());

        MvcResult auditRes = mockMvc.perform(get("/api/v1/admin/audit")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andReturn();
        assertFalse(auditRes.getResponse().getContentAsString().contains("NewSecretPassword99"));
    }

    @Test
    void motPhienDuyNhatCanhBaoDoiIpSuperVip5MbUploadVaModRole(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, null);
        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth);
        usersRef.set(users);

        var reg = viewerAuth.register(
                new RegisterInput("single@example.com", "secret123", "Single User", "blue"),
                "198.51.100.10", "Mozilla/5.0 (Windows NT 10.0) Chrome/120.0", "VN");
        String userId = reg.user().id();
        String token1 = reg.token();
        assertNull(reg.user().ipChangeNotice());
        assertEquals("none", reg.user().communityRole());
        assertTrue(reg.user().vipThemeEnabled());

        // Pulse tu cung IP -> khong bat ipChangeNotice
        var sameIpPulse = users.pulse(userId, new PulseInput("/", "watch_tick", "Tap 1"),
                "198.51.100.10", "Mozilla/5.0 (Windows NT 10.0) Chrome/120.0", "VN");
        assertNull(sameIpPulse.ipChangeNotice());

        // Dang nhap lan 2 tu IP khac -> vo hieu hoa token1 ngay lap tuc va bat canh bao doi IP
        var login2 = viewerAuth.login(new LoginInput("single@example.com", "secret123"),
                "203.0.113.55", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1", "JP");
        String token2 = login2.token();
        UnauthorizedException replacedEx = assertThrows(UnauthorizedException.class, () -> viewerAuth.me(token1));
        assertTrue(replacedEx.getMessage().contains("SESSION_REPLACED"));

        // Viewer API khong hien thong bao doi IP cho nguoi dung; chi luu & hien thi trong Admin
        var profile2 = viewerAuth.me(token2);
        assertNull(profile2.ipChangeNotice());
        var adminView2 = users.getUserDetail(userId).user();
        assertNotNull(adminView2.pendingIpAlert());
        assertEquals("198.51.100.10", adminView2.pendingIpAlert().previousIp());
        assertEquals("203.0.113.55", adminView2.pendingIpAlert().currentIp());
        assertEquals("JP", adminView2.pendingIpAlert().currentGeo());

        // Cap nhat dang xem & onlineSinceAt qua pulse
        var watchingPulse = users.pulse(userId, new PulseInput("/xem-phim/ao-ashi/tap-1", null, null, null,
                        "Ao Ashi", "Tập 1", "movie", "ao-ashi", "kkphim"),
                "203.0.113.55", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1", "JP");
        assertNull(watchingPulse.ipChangeNotice());
        var adminWatchingView = users.getUserDetail(userId).user();
        assertNotNull(adminWatchingView.onlineSinceAt());
        assertNotNull(adminWatchingView.watchingNow());
        assertEquals("Ao Ashi", adminWatchingView.watchingNow().title());
        assertEquals("Tập 1", adminWatchingView.watchingNow().episode());

        // Admin xac nhan IP alert -> xoa pendingIpAlert, pulse cung IP khong tao lai alert
        var clearedAlertView = users.ackIpAlertByAdmin(adminView2.shortId(), "admin");
        assertNull(clearedAlertView.pendingIpAlert());
        assertNull(viewerAuth.me(token2).ipChangeNotice());
        var afterAckSameIp = users.pulse(userId, new PulseInput("/", "watch_tick", "Tap 2"),
                "203.0.113.55", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Safari/604.1", "JP");
        assertNull(afterAckSameIp.ipChangeNotice());

        // Tai khoan Thuong upload PNG 3MB (< 5MB) thanh cong, nhung upload GIF bi tu choi
        byte[] png3Mb = new byte[3 * 1024 * 1024];
        png3Mb[0] = (byte) 0x89; png3Mb[1] = 0x50; png3Mb[2] = 0x4E; png3Mb[3] = 0x47;
        png3Mb[4] = 0x0D; png3Mb[5] = 0x0A; png3Mb[6] = 0x1A; png3Mb[7] = 0x0A;
        var pngProfile = viewerAuth.saveAvatar(token2, new MockMultipartFile("file", "big.png", "image/png", png3Mb));
        assertTrue(pngProfile.avatarUrl().endsWith(".png"));
        Path oldPngFile = viewerAuth.resolveAvatarFile(pngProfile.avatarUrl().substring("/api/auth/avatar/".length()));
        assertNotNull(oldPngFile);
        assertTrue(Files.exists(oldPngFile));

        byte[] gifBytes = new byte[]{'G', 'I', 'F', '8', '9', 'a', 0x01, 0x00};
        MockMultipartFile gifAvatar = new MockMultipartFile("file", "anim.gif", "image/gif", gifBytes);
        IllegalArgumentException gifEx = assertThrows(IllegalArgumentException.class,
                () -> viewerAuth.saveAvatar(token2, gifAvatar));
        assertTrue(gifEx.getMessage().contains("GIF"));

        // Tai khoan Thuong upload hinh nen -> tu choi
        byte[] jpgBytes = new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0};
        MockMultipartFile jpgBg1 = new MockMultipartFile("file", "bg1.jpg", "image/jpeg", jpgBytes);
        assertThrows(IllegalArgumentException.class, () -> viewerAuth.saveBackground(token2, jpgBg1));

        // Cap VIP 30 ngay -> cho phep hinh nen tinh, nhung GIF van can Admin bat gifAllowed
        String shortId = users.shortIdForUser(userId);
        users.grantVipByDays(shortId, 30, "Test VIP", "admin");
        assertTrue(users.isUserIdVipActive(userId));
        assertEquals("vip", users.resolveCommunityBadgeByUserId(userId));
        assertThrows(IllegalArgumentException.class, () -> viewerAuth.saveAvatar(token2, gifAvatar));

        users.updateGifAllowedByUserId(shortId, true, "admin");
        var gifProfile = viewerAuth.saveAvatar(token2, gifAvatar);
        assertTrue(gifProfile.avatarUrl().endsWith(".gif"));
        assertFalse(Files.exists(oldPngFile));
        assertEquals(gifProfile.avatarUrl(), users.resolveAvatarUrlByUserId(userId));

        var bg1Profile = viewerAuth.saveBackground(token2, jpgBg1);
        assertNotNull(bg1Profile.vipBgUrl());
        assertTrue(bg1Profile.vipBgUrl().startsWith("/api/auth/background/"));
        Path bg1Path = viewerAuth.resolveBackgroundFile(bg1Profile.vipBgUrl().substring("/api/auth/background/".length()));
        assertNotNull(bg1Path);
        assertTrue(Files.exists(bg1Path));

        // Upload hinh nen thu 2 -> xoa hinh nen cu tren dia
        MockMultipartFile gifBg2 = new MockMultipartFile("file", "bg2.gif", "image/gif", gifBytes);
        var bg2Profile = viewerAuth.saveBackground(token2, gifBg2);
        assertFalse(Files.exists(bg1Path));
        Path bg2Path = viewerAuth.resolveBackgroundFile(bg2Profile.vipBgUrl().substring("/api/auth/background/".length()));
        assertNotNull(bg2Path);
        assertTrue(Files.exists(bg2Path));

        // Tat vipThemeEnabled -> luu ben vung
        var themeOff = viewerAuth.updateVipTheme(token2, false);
        assertFalse(themeOff.vipThemeEnabled());
        assertFalse(viewerAuth.me(token2).vipThemeEnabled());

        // Clear background -> xoa file tren dia va vipBgUrl == null
        var clearedBg = viewerAuth.clearBackground(token2);
        assertNull(clearedBg.vipBgUrl());
        assertFalse(Files.exists(bg2Path));

        // Cap quyen Mod -> uu tien badge "mod"
        users.updateUser(shortId, new UserPatchInput(null, null, null, null, null, null, null, null, null, null, null, "mod"), "admin");
        assertTrue(users.isUserIdMod(userId));
        assertEquals("mod", users.resolveCommunityBadgeByUserId(userId));

        // Thu hoi VIP khi days <= 0 -> ha ve free va xoa vipExpiresAt
        var revoked = users.grantVipByDays(shortId, 0, "Thu hoi", "admin");
        assertEquals("free", revoked.tier());
        assertNull(revoked.vipExpiresAt());
        assertFalse(revoked.vipActive());
        assertEquals("mod", users.resolveCommunityBadgeByUserId(userId));

        // Ban cung -> tat ca helper VIP/Mod/Badge tra false/null
        users.updateUser(shortId, new UserPatchInput(null, null, null, null, "permanent", "Vi pham", null, null, null), "admin");
        assertFalse(users.isUserIdVipActive(userId));
        assertFalse(users.isUserIdMod(userId));
        assertNull(users.resolveCommunityBadgeByUserId(userId));

        // Xoa tai khoan tu Admin -> xoa ca trong ViewerAuthService va AdminUsersService
        users.deleteUser(shortId, "admin");
        assertTrue(viewerAuth.snapshotAccounts().stream().noneMatch(a -> a.id().equals(userId)));
        assertThrows(ResourceNotFoundException.class, () -> users.getUserDetail(shortId));
    }

    @Test
    void luongHttpVipOrdersGiftcodeHistoryVaSupportInboxBanBypass() throws Exception {
        String rootSession = ensureRootSession();

        // Dang ky 2 tai khoan viewer qua HTTP
        MvcResult reg1Res = mockMvc.perform(post("/api/v1/auth/register")
                        .header("X-Forwarded-For", "198.51.100.11")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"order1@example.com","password":"Password123","name":"Order Mot","color":"blue"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String token1 = objectMapper.readTree(reg1Res.getResponse().getContentAsString())
                .path("data").path("token").asText();

        MvcResult reg2Res = mockMvc.perform(post("/api/v1/auth/register")
                        .header("X-Forwarded-For", "198.51.100.12")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"order2@example.com","password":"Password123","name":"Order Hai","color":"green"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String token2 = objectMapper.readTree(reg2Res.getResponse().getContentAsString())
                .path("data").path("token").asText();

        String shortId1 = objectMapper.readTree(mockMvc.perform(get("/api/v1/admin/v2/users")
                        .header("X-Admin-Session", rootSession)
                        .param("q", "order1@example.com"))
                .andReturn().getResponse().getContentAsString())
                .path("data").path("items").get(0).path("shortId").asText();

        // 1. Tao don nang cap VIP pending -> xem trong /orders/mine -> Admin duyet -> VIP kich hoat
        MvcResult orderRes = mockMvc.perform(post("/api/v1/monetization/orders")
                        .header("X-Viewer-Token", token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"planCode":"vip-30d","paymentMethod":"momo","note":"CK nhanh"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andExpect(jsonPath("$.data.referenceCode").value(matchesPattern("^99P-[A-Z0-9]{8}$")))
                .andReturn();
        String orderTxId = objectMapper.readTree(orderRes.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(get("/api/v1/monetization/orders/mine")
                        .header("X-Viewer-Token", token1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(orderTxId));

        mockMvc.perform(patch("/api/v1/admin/v2/monetization/transactions/" + orderTxId)
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"status":"confirmed","note":"Da nhan tien"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("confirmed"));

        mockMvc.perform(get("/api/v1/auth/me")
                        .header("X-Viewer-Token", token1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.vipActive").value(true))
                .andExpect(jsonPath("$.data.tier").value("vip"));

        // 2. Upload hinh nen VIP qua HTTP, serve public voi nosniff, roi thu hoi VIP voi days=0 va DELETE /vip
        byte[] pngBytes = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x01};
        MvcResult bgRes = mockMvc.perform(multipart("/api/v1/auth/background")
                        .file(new MockMultipartFile("file", "bg.png", "image/png", pngBytes))
                        .header("X-Viewer-Token", token1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.vipBgUrl").isString())
                .andReturn();
        String bgUrl = objectMapper.readTree(bgRes.getResponse().getContentAsString())
                .path("data").path("vipBgUrl").asText();
        String bgFileName = bgUrl.substring("/api/auth/background/".length());

        mockMvc.perform(get("/api/v1/auth/background/" + bgFileName))
                .andExpect(status().isOk())
                .andExpect(header().string("X-Content-Type-Options", "nosniff"));

        mockMvc.perform(put("/api/v1/auth/vip-theme")
                        .header("X-Viewer-Token", token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":false}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.vipThemeEnabled").value(false));

        mockMvc.perform(post("/api/v1/admin/v2/users/" + shortId1 + "/vip")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"days\":-1}"))
                .andExpect(status().isBadRequest());

        mockMvc.perform(post("/api/v1/admin/v2/users/" + shortId1 + "/vip")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"days\":0,\"reason\":\"Thu hoi test\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.tier").value("free"))
                .andExpect(jsonPath("$.data.vipActive").value(false));

        // 3. Giftcode lich su su dung & chan dung lai cung shortId
        mockMvc.perform(post("/api/v1/admin/v2/monetization/giftcodes")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"code":"UNIQUE2U","planCode":"vip-30d","durationDays":30,"maxUses":2,"count":1}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"UNIQUE2U\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"UNIQUE2U\"}"))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value(containsString("đã sử dụng")));

        mockMvc.perform(post("/api/v1/auth/redeem-giftcode")
                        .header("X-Viewer-Token", token2)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"code\":\"UNIQUE2U\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/admin/v2/monetization/overview")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.giftcodes[?(@.code=='UNIQUE2U')].redemptions.length()").value(2));

        // 4. Support Inbox: tai khoan bi ban cung + IP bi ban van truy cap duoc /api/v1/auth/support
        String bannedIp = "203.0.113.200";
        MvcResult banRes = mockMvc.perform(post("/api/v1/admin/v2/users/ip-bans")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"target":"%s","reason":"Ban IP test support"}
                                """.formatted(bannedIp)))
                .andExpect(status().isOk())
                .andReturn();
        String ipBanId = objectMapper.readTree(banRes.getResponse().getContentAsString())
                .path("data").path("id").asText();

        mockMvc.perform(patch("/api/v1/admin/v2/users/" + shortId1)
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"banStatus":"permanent","banReason":"Khoa cung test khieu nai"}
                                """))
                .andExpect(status().isOk());

        // /auth/me bi chan do IP ban
        mockMvc.perform(get("/api/v1/auth/me")
                        .header("X-Forwarded-For", bannedIp)
                        .header("X-Viewer-Token", token1))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("IP_BLOCKED"));

        // /auth/support tu IP bi ban + account bi ban van gui & doc duoc neu co HMAC token hop le
        MvcResult supPost = mockMvc.perform(post("/api/v1/auth/support")
                        .header("X-Forwarded-For", bannedIp)
                        .header("X-Viewer-Token", token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"subject":"Khieu nai mo khoa","message":"Toi bi khoa nham"}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadByAdmin").value(true))
                .andReturn();
        String ticketId = objectMapper.readTree(supPost.getResponse().getContentAsString())
                .path("data").path("id").asText();
        String msgId1 = objectMapper.readTree(supPost.getResponse().getContentAsString())
                .path("data").path("messages").get(0).path("id").asText();

        mockMvc.perform(get("/api/v1/auth/support")
                        .header("X-Forwarded-For", bannedIp)
                        .header("X-Viewer-Token", token1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value(ticketId));

        // Admin markRead & close (khong chen tin nhan gia, khong bat unreadByUser)
        mockMvc.perform(post("/api/v1/admin/v2/users/support-tickets/" + ticketId + "/read")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.unreadByAdmin").value(false));

        mockMvc.perform(post("/api/v1/admin/v2/users/support-tickets/" + ticketId + "/close")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("closed"))
                .andExpect(jsonPath("$.data.unreadByAdmin").value(false))
                .andExpect(jsonPath("$.data.unreadByUser").value(false))
                .andExpect(jsonPath("$.data.messages.length()").value(1));

        // Viewer xoa 1 tin nhan, gui lai va tu xoa sach bang DELETE /api/v1/auth/support
        mockMvc.perform(delete("/api/v1/auth/support/" + msgId1)
                        .header("X-Forwarded-For", bannedIp)
                        .header("X-Viewer-Token", token1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deleted").value(true));

        mockMvc.perform(post("/api/v1/auth/support")
                        .header("X-Forwarded-For", bannedIp)
                        .header("X-Viewer-Token", token1)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"subject":"Thu hai","message":"Tin se bi xoa"}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/auth/support")
                        .header("X-Forwarded-For", bannedIp)
                        .header("X-Viewer-Token", token1))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cleared").value(true));

        // Admin xoa 1 tin nhan, xoa 1 ticket, va clearAll
        MvcResult sup2 = mockMvc.perform(post("/api/v1/auth/support")
                        .header("X-Viewer-Token", token2)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"subject":"Ho tro 2","message":"Tin nhan A"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String ticket2Id = objectMapper.readTree(sup2.getResponse().getContentAsString())
                .path("data").path("id").asText();
        String msg2Id = objectMapper.readTree(sup2.getResponse().getContentAsString())
                .path("data").path("messages").get(0).path("id").asText();

        mockMvc.perform(delete("/api/v1/admin/v2/users/support-tickets/" + ticket2Id + "/messages/" + msg2Id)
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.messages.length()").value(0));

        mockMvc.perform(delete("/api/v1/admin/v2/users/support-tickets/" + ticket2Id)
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.deleted").value(true));

        mockMvc.perform(post("/api/v1/auth/support")
                        .header("X-Viewer-Token", token2)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"subject":"Ho tro 3","message":"Tin nhan B"}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(delete("/api/v1/admin/v2/users/support-tickets")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.cleared").value(true));

        mockMvc.perform(get("/api/v1/admin/v2/users/support-tickets")
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.length()").value(0));

        mockMvc.perform(delete("/api/v1/admin/v2/users/ip-bans/" + ipBanId)
                        .header("X-Admin-Session", rootSession))
                .andExpect(status().isOk());
    }

    @Test
    void luongHttpTurnstileConfigVaAdminToggleQuenMatKhauSmtp() throws Exception {
        String rootSession = ensureRootSession();

        // 1. Chi co siteKey (thieu secretKey) -> public /auth/config phai tra turnstileEnabled=false
        mockMvc.perform(post("/api/v1/admin/settings")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"turnstileSiteKey","value":"site-only-key"}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/auth/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.turnstileEnabled").value(false))
                .andExpect(jsonPath("$.data.turnstileSiteKey").value(""));

        // Co ca siteKey + secretKey -> turnstileEnabled=true
        mockMvc.perform(post("/api/v1/admin/settings")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"turnstileSecretKey","value":"secret-key-val"}
                                """))
                .andExpect(status().isOk());

        mockMvc.perform(get("/api/v1/auth/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.turnstileEnabled").value(true))
                .andExpect(jsonPath("$.data.turnstileSiteKey").value("site-only-key"));

        // Don dep Turnstile keys de cac test khac khong bi chan CAPTCHA
        mockMvc.perform(post("/api/v1/admin/settings")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"turnstileSiteKey","value":""}
                                """))
                .andExpect(status().isOk());
        mockMvc.perform(post("/api/v1/admin/settings")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"name":"turnstileSecretKey","value":""}
                                """))
                .andExpect(status().isOk());

        // 2. Admin tat forgotPasswordEnabled qua /api/v1/admin/v2/ops/smtp -> /auth/config & /auth/forgot-password
        mockMvc.perform(put("/api/v1/admin/v2/ops/smtp")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"enabled":true,"host":"smtp.example.com","port":587,"username":"u@99phim.vn","fromAddress":"u@99phim.vn","useTls":true,"password":"pw123","forgotPasswordEnabled":false}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.forgotPasswordEnabled").value(false));

        mockMvc.perform(get("/api/v1/auth/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.forgotPasswordEnabled").value(false))
                .andExpect(jsonPath("$.data.forgotPasswordSmtpReady").value(true));

        mockMvc.perform(post("/api/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"someone@example.com"}
                                """))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("FORGOT_PASSWORD_DISABLED"))
                .andExpect(jsonPath("$.message").value(containsString("Admin tắt")));

        // 3. Bat lai forgotPasswordEnabled nhung tat SMTP -> 503
        mockMvc.perform(put("/api/v1/admin/v2/ops/smtp")
                        .header("X-Admin-Session", rootSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"enabled":false,"clearPassword":true,"forgotPasswordEnabled":true}
                                """))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.forgotPasswordEnabled").value(true));

        mockMvc.perform(get("/api/v1/auth/config"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.forgotPasswordEnabled").value(true))
                .andExpect(jsonPath("$.data.forgotPasswordSmtpReady").value(false));

        mockMvc.perform(post("/api/v1/auth/forgot-password")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"someone@example.com"}
                                """))
                .andExpect(status().isServiceUnavailable())
                .andExpect(jsonPath("$.code").value("SMTP_NOT_CONFIGURED"));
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
                                    {"username":"rootadmin","password":"RootPassword123","displayName":"Root Admin"}
                                    """))
                    .andExpect(status().isOk())
                    .andReturn();
            return objectMapper.readTree(setupRes.getResponse().getContentAsString())
                    .path("data").path("sessionToken").asText();
        }
        MvcResult loginRes = mockMvc.perform(post("/api/v1/admin/auth/verify")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"rootadmin","password":"RootPassword123"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        return objectMapper.readTree(loginRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();
    }

    @Test
    void envBootstrapCreatesAndSyncsSuperadmin(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = new AdminProperties(
                "master-secret",
                dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10),
                "anhuy1202",
                "StrongPass123"
        );

        AdminAuthService svc = new AdminAuthService(props, mapper);
        assertEquals(Boolean.TRUE, svc.authStatus().get("hasStaffAccounts"));
        AdminPrincipal principal = svc.authenticate(null, "anhuy1202", "StrongPass123", "127.0.0.1");
        assertEquals("super_admin", principal.role());
        assertEquals("anhuy1202", principal.actor());

        // Khi doi mat khau trong .env va khoi dong lai, phai dong bo duoc mat khau moi
        AdminProperties rotated = new AdminProperties(
                "master-secret",
                dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10),
                "anhuy1202",
                "RotatedPass456"
        );
        AdminAuthService svc2 = new AdminAuthService(rotated, mapper);
        assertThrows(UnauthorizedException.class,
                () -> svc2.authenticate(null, "anhuy1202", "StrongPass123", "127.0.0.1"));
        assertEquals("anhuy1202",
                svc2.authenticate(null, "anhuy1202", "RotatedPass456", "127.0.0.1").actor());
    }

    @Test
    void xoaUserVipDonHinhNenVaXoaAssetDonThuMucHls(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir, "");
        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService auth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, auth);
        usersRef.set(users);

        var reg = auth.register(new RegisterInput("vipclean@example.com", "Password123", "VIP Clean", "#c9a45c"));
        var secondLogin = auth.login(new LoginInput("vipclean@example.com", "Password123"), "127.0.0.1");
        UnauthorizedException replacedEx = assertThrows(UnauthorizedException.class,
                () -> auth.me(reg.token()));
        assertEquals("SESSION_REPLACED", replacedEx.getCode());

        String shortId = users.listUsers("", null, null, 1, 20).items().get(0).shortId();
        users.updateUser(shortId, new UserPatchInput(
                null, "vip", "2099-01-01T00:00:00Z", null, null, null, null, null, null, null, null, null
        ), "boss");

        byte[] png = new byte[]{(byte) 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 0};
        var bgProfile = auth.saveBackground(
                secondLogin.token(), new MockMultipartFile("file", "bg.png", "image/png", png));
        String bgFile = bgProfile.vipBgUrl().substring("/api/auth/background/".length());
        Path bgPath = dir.resolve("viewer-backgrounds").resolve(bgFile);
        assertTrue(Files.isRegularFile(bgPath));

        users.deleteUser(shortId, "boss");
        assertFalse(Files.exists(bgPath));

        AdminMediaService media = new AdminMediaService(props, mapper);
        byte[] fakeMp4 = new byte[]{0, 0, 0, 24, 'f', 't', 'y', 'p', 'm', 'p', '4', '2', 0, 0, 0, 0};
        var saved = media.upload(
                new MockMultipartFile("file", "clip.mp4", "video/mp4", fakeMp4),
                false, "videos/pc", "boss");
        Path fakeHlsDir = dir.resolve("media").resolve("hls").resolve("hls-test123");
        Files.createDirectories(fakeHlsDir);
        Files.writeString(fakeHlsDir.resolve(".source"), saved.relativePath());
        Files.writeString(fakeHlsDir.resolve("media.m3u8"), "#EXTM3U");

        assertTrue(media.deleteAsset(saved.relativePath()));
        assertFalse(Files.exists(fakeHlsDir));
    }

    private static final class SimpleProvider<T> implements org.springframework.beans.factory.ObjectProvider<T> {
        private final java.util.function.Supplier<T> supplier;

        SimpleProvider(java.util.function.Supplier<T> supplier) {
            this.supplier = supplier;
        }

        @Override public T getObject() { return supplier.get(); }
        @Override public T getObject(Object... args) { return supplier.get(); }
        @Override public T getIfAvailable() { return supplier.get(); }
        @Override public T getIfUnique() { return supplier.get(); }
    }
}
