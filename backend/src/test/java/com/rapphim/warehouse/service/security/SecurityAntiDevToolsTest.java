package com.rapphim.warehouse.service.security;

import com.github.benmanes.caffeine.cache.Ticker;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.admin.AdminOpsModels.FirewallConfig;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanEntry;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.security.AntiDevToolsService.DevToolsStatusResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

import static org.hamcrest.Matchers.containsString;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Anti-DevTools (Caffeine 24h + cooldown 5s + auto-ban 3 ngay o lan thu 5),
 * whitelist/crawler bypass, ClientIpResolver, Admin self-rescue trong FirewallFilter va xoa strike khi go ban.
 */
@SpringBootTest
@AutoConfigureMockMvc
class SecurityAntiDevToolsTest {

    @TempDir
    static Path tempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> tempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        System.setProperty("rapphim.security.trusted-proxies", "127.0.0.1");
    }

    @org.junit.jupiter.api.AfterAll
    static void cleanupTrustedProxies() {
        System.clearProperty("rapphim.security.trusted-proxies");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private AdminUsersService adminUsersService;

    @Autowired
    private AdminOpsService adminOpsService;

    @Autowired
    private AntiDevToolsService antiDevToolsService;

    private static AdminProperties propsFor(Path dir) {
        return new AdminProperties(
                null,
                dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
    }

    @Test
    void clientIpResolverPrioritizesCfConnectingIpThenXRealIpThenXForwardedFor() {
        String prev = System.getProperty("rapphim.security.trusted-proxies");
        try {
            // Chua cau hinh trusted-proxies thi khong duoc tin CF-Connecting-IP gia mao
            System.clearProperty("rapphim.security.trusted-proxies");
            MockHttpServletRequest spoofReq = new MockHttpServletRequest();
            spoofReq.setRemoteAddr("172.18.0.2");
            spoofReq.addHeader("CF-Connecting-IP", "198.51.100.10");
            spoofReq.addHeader("X-Real-IP", "198.51.100.20");
            assertEquals("198.51.100.20", ClientIpResolver.resolve(spoofReq));

            System.setProperty("rapphim.security.trusted-proxies", "127.0.0.1,172.18.0.2");
            MockHttpServletRequest cfReq = new MockHttpServletRequest();
            cfReq.setRemoteAddr("172.18.0.2");
            cfReq.addHeader("CF-Connecting-IP", "198.51.100.10");
            cfReq.addHeader("X-Real-IP", "198.51.100.20");
            cfReq.addHeader("X-Forwarded-For", "198.51.100.30, 172.18.0.2");
            assertTrue(ClientIpResolver.isTrustedProxyRequest(cfReq));
            assertEquals("198.51.100.10", ClientIpResolver.resolve(cfReq));

            MockHttpServletRequest realIpReq = new MockHttpServletRequest();
            realIpReq.setRemoteAddr("127.0.0.1");
            realIpReq.addHeader("CF-Connecting-IP", "not-an-ip");
            realIpReq.addHeader("X-Real-IP", "198.51.100.20");
            realIpReq.addHeader("X-Forwarded-For", "198.51.100.30");
            assertEquals("198.51.100.20", ClientIpResolver.resolve(realIpReq));

            MockHttpServletRequest xffReq = new MockHttpServletRequest();
            xffReq.setRemoteAddr("10.0.0.5");
            xffReq.addHeader("X-Forwarded-For", "203.0.113.9, 172.29.0.1");
            assertEquals("203.0.113.9", ClientIpResolver.resolve(xffReq));

            MockHttpServletRequest untrustedReq = new MockHttpServletRequest();
            untrustedReq.setRemoteAddr("203.0.113.55");
            untrustedReq.addHeader("CF-Connecting-IP", "1.1.1.1");
            assertFalse(ClientIpResolver.isTrustedProxyRequest(untrustedReq));
            assertEquals("203.0.113.55", ClientIpResolver.resolve(untrustedReq));
        } finally {
            if (prev == null) System.clearProperty("rapphim.security.trusted-proxies");
            else System.setProperty("rapphim.security.trusted-proxies", prev);
        }
    }

    @Test
    void cooldown5sAndFifthStrikeAutoBan3DaysAndClearOnUnban(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        AtomicReference<AntiDevToolsService> antiRef = new AtomicReference<>();
        AtomicLong clockNanos = new AtomicLong(1_000_000_000L);
        Ticker ticker = clockNanos::get;

        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(
                props, mapper, viewerAuth, null, new SimpleProvider<>(antiRef::get));
        usersRef.set(users);

        AntiDevToolsService anti = new AntiDevToolsService(
                props,
                new SimpleProvider<>(() -> users),
                null,
                "10.88.0.0/16",
                5,
                ticker
        );
        antiRef.set(anti);

        String attackerIp = "198.51.100.77";
        String ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/125.0";

        // Lan 1 -> strike = 1
        DevToolsStatusResponse s1 = anti.recordViolation(attackerIp, ua, "/xem/phim-1", "devtools");
        assertEquals(1, s1.strikes());
        assertEquals(4, s1.remaining());
        assertFalse(s1.banned());

        // Goi lap lai trong vong 5s cooldown (tai +2s) -> van giu strike = 1
        clockNanos.addAndGet(TimeUnit.SECONDS.toNanos(2));
        DevToolsStatusResponse s1Dup = anti.recordViolation(attackerIp, ua, "/xem/phim-1", "devtools");
        assertEquals(1, s1Dup.strikes());
        assertFalse(s1Dup.banned());

        // Sau 5s cooldown troi qua -> strike 2, 3, 4
        for (int expected = 2; expected <= 4; expected++) {
            clockNanos.addAndGet(TimeUnit.SECONDS.toNanos(6));
            DevToolsStatusResponse res = anti.recordViolation(attackerIp, ua, "/xem/phim-" + expected, "debugger");
            assertEquals(expected, res.strikes());
            assertFalse(res.banned());
        }

        // Lan thu 5 -> auto-ban 3 ngay (72h) & dong bo nginx-banned-ips.conf
        clockNanos.addAndGet(TimeUnit.SECONDS.toNanos(6));
        Instant beforeBan = Instant.now();
        DevToolsStatusResponse s5 = anti.recordViolation(attackerIp, ua, "/xem/phim-5", "console");
        assertTrue(s5.banned());
        assertEquals(5, s5.strikes());
        assertEquals(0, s5.remaining());
        assertNotNull(s5.bannedUntil());

        IpBanEntry ban = users.findActiveIpBan(attackerIp);
        assertNotNull(ban);
        assertEquals("anti_devtools", ban.source());
        assertEquals(ua, ban.userAgent());
        assertEquals("/xem/phim-5", ban.lastPath());
        long hours = Duration.between(beforeBan, Instant.parse(ban.expiresAt())).toHours();
        assertTrue(hours >= 71 && hours <= 72, "Ky vong ban ~72h nhung nhan duoc " + hours + "h");

        Path nginxConf = dir.resolve("nginx-banned-ips.conf");
        assertTrue(Files.exists(nginxConf));
        assertTrue(Files.readString(nginxConf).contains("deny " + attackerIp + ";"));

        // Whitelist CIDR & Crawler Googlebot duoc mien tru hoan toan
        DevToolsStatusResponse wl = anti.recordViolation("10.88.12.34", ua, "/xem/a", "devtools");
        assertTrue(wl.bypassed());
        assertFalse(wl.banned());
        assertEquals(0, wl.strikes());

        DevToolsStatusResponse bot = anti.recordViolation("66.249.66.1",
                "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", "/", "devtools");
        assertTrue(bot.bypassed());
        assertFalse(bot.banned());

        // Go ban -> tu dong xoa strikes va cap nhat nginx-banned-ips.conf
        assertTrue(users.removeIpBan(ban.id()));
        assertNull(users.findActiveIpBan(attackerIp));
        assertFalse(Files.readString(nginxConf).contains("deny " + attackerIp + ";"));
        assertEquals(0, anti.statusForIp(attackerIp).strikes());

        // Sau khi go ban, vi pham moi bat dau lai tu strike 1 (sau khi cooldown qua)
        clockNanos.addAndGet(TimeUnit.SECONDS.toNanos(6));
        DevToolsStatusResponse afterUnban = anti.recordViolation(attackerIp, ua, "/", "devtools");
        assertEquals(1, afterUnban.strikes());
        assertFalse(afterUnban.banned());
    }

    @Test
    void firewallFilterBlocksPublicApiAndAllowsAdminSelfRescueWhenIpBanned() throws Exception {
        // Khoi tao admin root de lay session token
        MvcResult setupRes = mockMvc.perform(post("/api/v1/admin/auth/setup")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"username":"rescueadmin","password":"RescuePassword123","displayName":"Rescue Admin"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String adminSession = objectMapper.readTree(setupRes.getResponse().getContentAsString())
                .path("data").path("sessionToken").asText();

        String bannedIp = "203.0.113.144";
        IpBanEntry autoBan = adminUsersService.upsertAutoIpBan(
                bannedIp,
                "Mở DevTools trái phép (vượt ngưỡng 5 lần)",
                Instant.now().plusSeconds(AntiDevToolsService.AUTO_BAN_DURATION_SECONDS),
                "Mozilla/5.0",
                "/xem/test"
        );

        // 1. Public API (/api/v1/movies/...) tu IP bi ban -> 403 IP_BLOCKED kem expiresAt & remainingSeconds
        mockMvc.perform(get("/api/v1/movies/latest")
                        .param("provider", "cms")
                        .header("CF-Connecting-IP", bannedIp))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("IP_BLOCKED"))
                .andExpect(jsonPath("$.expiresAt").value(autoBan.expiresAt()))
                .andExpect(jsonPath("$.remainingSeconds").isNumber());

        // 2. Accept: text/html -> tra ve trang HTML countdown doc lap
        mockMvc.perform(get("/api/v1/movies/latest")
                        .param("provider", "cms")
                        .header("CF-Connecting-IP", bannedIp)
                        .header("Accept", "text/html,application/xhtml+xml"))
                .andExpect(status().isForbidden())
                .andExpect(content().contentTypeCompatibleWith(MediaType.TEXT_HTML))
                .andExpect(content().string(containsString("Địa chỉ IP đang bị hạn chế")))
                .andExpect(content().string(containsString(bannedIp)));

        // 3. Telemetry access-check & sendBeacon text/plain ping van hoat dong
        mockMvc.perform(get("/api/v1/layout/access-check")
                        .header("CF-Connecting-IP", bannedIp))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.blocked").value(true))
                .andExpect(jsonPath("$.data.clientIp").value(bannedIp))
                .andExpect(jsonPath("$.data.remainingSeconds").isNumber());

        mockMvc.perform(post("/api/v1/layout/ping")
                        .header("CF-Connecting-IP", "198.51.100.200")
                        .contentType(MediaType.TEXT_PLAIN)
                        .content("{\"kind\":\"hb\",\"path\":\"/phim/test\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.token").isNotEmpty());

        // 4. ADMIN SELF-RESCUE: du goi tu chinh IP dang bi ban, /api/v1/admin/** van hoat dong!
        mockMvc.perform(get("/api/v1/admin/v2/users/anti-devtools/status")
                        .header("CF-Connecting-IP", bannedIp)
                        .header("X-Admin-Session", adminSession))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.clientIp").value(bannedIp))
                .andExpect(jsonPath("$.data.nginxBlocklist").value(containsString("deny " + bannedIp + ";")));

        mockMvc.perform(post("/api/v1/admin/v2/users/anti-devtools/clear-strikes")
                        .header("CF-Connecting-IP", bannedIp)
                        .header("X-Admin-Session", adminSession)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"target\":\"" + bannedIp + "\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.target").value(bannedIp));

        mockMvc.perform(delete("/api/v1/admin/v2/users/ip-bans/" + autoBan.id())
                        .header("CF-Connecting-IP", bannedIp)
                        .header("X-Admin-Session", adminSession))
                .andExpect(status().isOk());

        // Sau khi Admin tu go ban -> IP truy cap lai binh thuong
        mockMvc.perform(get("/api/v1/layout/access-check")
                        .header("CF-Connecting-IP", bannedIp))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.blocked").value(false));

        // Kiem tra FirewallConfig backward-compat + whitelist config
        FirewallConfig updated = adminOpsService.updateFirewallConfig(new FirewallConfig(
                true, 120, false, List.of(), List.of(), false, false, 7, List.of("198.51.100.0/24")
        ));
        assertFalse(updated.antiDevToolsEnabled());
        assertEquals(7, updated.maxDevToolsStrikes());
        assertTrue(antiDevToolsService.isWhitelisted("198.51.100.44"));
    }

    @Test
    void httpPingKindStrikeCounts1To5AndBansIp72Hours() throws Exception {
        FirewallConfig previousCfg = adminOpsService.getFirewallConfig();
        String strikeIp = "198.51.100.88";
        try {
            adminOpsService.updateFirewallConfig(new FirewallConfig(
                    true, 120, false, List.of(), List.of(), false, true, 5, List.of()
            ));
            antiDevToolsService.clearStrikes(strikeIp);
            IpBanEntry staleBan = adminUsersService.findActiveIpBan(strikeIp);
            if (staleBan != null) {
                adminUsersService.removeIpBan(staleBan.id());
            }

            String payload = "{\"kind\":\"strike\",\"reason\":\"viewport-threshold\",\"path\":\"/xem/phim-test\"}";
            String ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0";

            // Lan 1 -> strike = 1, remaining = 4
            mockMvc.perform(post("/api/v1/layout/ping")
                            .header("CF-Connecting-IP", strikeIp)
                            .header("User-Agent", ua)
                            .contentType(MediaType.TEXT_PLAIN)
                            .content(payload))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.strikes").value(1))
                    .andExpect(jsonPath("$.data.maxStrikes").value(5))
                    .andExpect(jsonPath("$.data.remaining").value(4))
                    .andExpect(jsonPath("$.data.banned").value(false));

            // Goi lap trong cooldown 5s -> van giu strike = 1
            mockMvc.perform(post("/api/v1/layout/ping")
                            .header("CF-Connecting-IP", strikeIp)
                            .header("User-Agent", ua)
                            .contentType(MediaType.TEXT_PLAIN)
                            .content(payload))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.strikes").value(1))
                    .andExpect(jsonPath("$.data.banned").value(false));

            // Lan 2, 3, 4
            for (int expected = 2; expected <= 4; expected++) {
                antiDevToolsService.resetCooldownForTest(strikeIp);
                mockMvc.perform(post("/api/v1/layout/ping")
                                .header("CF-Connecting-IP", strikeIp)
                                .header("User-Agent", ua)
                                .contentType(MediaType.TEXT_PLAIN)
                                .content(payload))
                        .andExpect(status().isOk())
                        .andExpect(jsonPath("$.data.strikes").value(expected))
                        .andExpect(jsonPath("$.data.remaining").value(5 - expected))
                        .andExpect(jsonPath("$.data.banned").value(false));
            }

            // Lan 5 -> khoa IP 72h (3 ngay)
            antiDevToolsService.resetCooldownForTest(strikeIp);
            Instant beforeBan = Instant.now();
            mockMvc.perform(post("/api/v1/layout/ping")
                            .header("CF-Connecting-IP", strikeIp)
                            .header("User-Agent", ua)
                            .contentType(MediaType.TEXT_PLAIN)
                            .content(payload))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.strikes").value(5))
                    .andExpect(jsonPath("$.data.remaining").value(0))
                    .andExpect(jsonPath("$.data.banned").value(true))
                    .andExpect(jsonPath("$.data.bannedUntil").isNotEmpty());

            IpBanEntry ban = adminUsersService.findActiveIpBan(strikeIp);
            assertNotNull(ban);
            assertEquals("anti_devtools", ban.source());
            long hours = Duration.between(beforeBan, Instant.parse(ban.expiresAt())).toHours();
            assertTrue(hours >= 71 && hours <= 72, "Ky vong ban ~72h nhung nhan duoc " + hours + "h");

            mockMvc.perform(get("/api/v1/layout/access-check")
                            .header("CF-Connecting-IP", strikeIp))
                    .andExpect(status().isOk())
                    .andExpect(jsonPath("$.data.blocked").value(true))
                    .andExpect(jsonPath("$.data.strikes").value(5))
                    .andExpect(jsonPath("$.data.maxStrikes").value(5));

            mockMvc.perform(get("/api/v1/movies/latest")
                            .param("provider", "cms")
                            .header("CF-Connecting-IP", strikeIp))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("IP_BLOCKED"));
        } finally {
            IpBanEntry ban = adminUsersService.findActiveIpBan(strikeIp);
            if (ban != null) {
                adminUsersService.removeIpBan(ban.id());
            }
            antiDevToolsService.clearStrikes(strikeIp);
            adminOpsService.updateFirewallConfig(previousCfg);
        }
    }

    @Test
    void loopbackAndPrivateProxyIpsNeverTriggerGlobal72hAutoBan(@TempDir Path dir) throws Exception {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        AtomicReference<AntiDevToolsService> antiRef = new AtomicReference<>();
        AtomicLong clockNanos = new AtomicLong(1_000_000_000L);
        Ticker ticker = clockNanos::get;

        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(
                props, mapper, viewerAuth, null, new SimpleProvider<>(antiRef::get));
        usersRef.set(users);

        AntiDevToolsService anti = new AntiDevToolsService(
                props,
                new SimpleProvider<>(() -> users),
                null,
                "",
                5,
                ticker
        );
        antiRef.set(anti);

        String ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0";
        for (String proxyIp : List.of("127.0.0.1", "172.18.0.2")) {
            for (int i = 1; i <= 6; i++) {
                clockNanos.addAndGet(TimeUnit.SECONDS.toNanos(6));
                DevToolsStatusResponse res = anti.recordViolation(proxyIp, ua, "/xem/test", "devtools");
                assertFalse(res.banned(), "Khong duoc khoa tu dong IP noi bo " + proxyIp);
            }
            assertNull(users.findActiveIpBan(proxyIp));
        }

        Path nginxConf = dir.resolve("nginx-banned-ips.conf");
        if (Files.exists(nginxConf)) {
            String conf = Files.readString(nginxConf);
            assertFalse(conf.contains("127.0.0.1"));
            assertFalse(conf.contains("172.18.0.2"));
        }

        // Neu du lieu cu da co ban anti_devtools cho IP proxy, isAutoBanExempt van mien tru
        IpBanEntry staleProxyBan = users.upsertAutoIpBan(
                "172.18.0.2",
                "Ban cu",
                Instant.now().plusSeconds(3600),
                ua,
                "/xem/test"
        );
        assertTrue(anti.isAutoBanExempt("172.18.0.2", staleProxyBan));
        assertTrue(anti.isAutoBanExempt("127.0.0.1", staleProxyBan));

        IpBanEntry publicBan = users.upsertAutoIpBan(
                "198.51.100.99",
                "Ban public",
                Instant.now().plusSeconds(3600),
                ua,
                "/xem/test"
        );
        assertFalse(anti.isAutoBanExempt("198.51.100.99", publicBan));
    }

    private static final class SimpleProvider<T> implements ObjectProvider<T> {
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
