package com.rapphim.warehouse.common;

import com.rapphim.warehouse.config.AdminProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockHttpServletRequest;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.*;

class SecurityAndStorageGuardTest {

    @Test
    void untrustedRemoteAddrCannotSpoofXForwardedFor() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("203.0.113.55");
        req.addHeader("X-Forwarded-For", "127.0.0.1, 10.0.0.2");

        assertEquals("203.0.113.55", ClientIpResolver.resolve(req));
    }

    @Test
    void trustedProxyExtractsRightmostUntrustedClientIp() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("127.0.0.1");
        req.addHeader("X-Forwarded-For", "127.0.0.1, 198.51.100.24, 172.18.0.5");

        assertEquals("198.51.100.24", ClientIpResolver.resolve(req));
    }

    @Test
    void doubleHopProxySkipsTrustedXRealIpAndResolvesXForwardedForClientIp() {
        MockHttpServletRequest req = new MockHttpServletRequest();
        req.setRemoteAddr("172.18.0.3");
        req.addHeader("X-Real-IP", "172.18.0.2");
        req.addHeader("X-Forwarded-For", "198.51.100.77, 172.18.0.2");

        assertEquals("198.51.100.77", ClientIpResolver.resolve(req));
    }

    @Test
    void outboundUrlGuardBlocksPrivateAndImdsTargets() {
        assertThrows(IllegalArgumentException.class,
                () -> OutboundUrlGuard.requirePublicHttpUrl("http://127.0.0.1:8080/api"));
        assertThrows(IllegalArgumentException.class,
                () -> OutboundUrlGuard.requirePublicHttpUrl("http://169.254.169.254/latest/meta-data/"));
        assertThrows(IllegalArgumentException.class,
                () -> OutboundUrlGuard.requirePublicHttpUrl("http://192.168.1.10/list"));
        assertThrows(IllegalArgumentException.class,
                () -> OutboundUrlGuard.requirePublicHttpUrl("file:///etc/passwd"));

        assertThrows(IllegalArgumentException.class,
                () -> OutboundUrlGuard.validateProbeUrl("http://169.254.169.254/stream.m3u8"));
        assertThrows(IllegalArgumentException.class,
                () -> OutboundUrlGuard.validateProbeUrl("http://127.0.0.1:9000/test.m3u8"));
    }

    @Test
    void atomicFilesWritesContentAndConstantTimeAdminTokenWorks(@TempDir Path dir) throws Exception {
        Path file = dir.resolve("nested/state.json");
        AtomicFiles.writeString(file, "{\"ok\":1}");
        AtomicFiles.writeString(file, "{\"ok\":2}");
        assertEquals("{\"ok\":2}", Files.readString(file));

        AdminProperties props = new AdminProperties("secret-admin-key", file.toString(), null, null);
        assertTrue(props.matches("secret-admin-key"));
        assertFalse(props.matches("secret-admin-kez"));
        assertFalse(props.matches(null));
    }
}
