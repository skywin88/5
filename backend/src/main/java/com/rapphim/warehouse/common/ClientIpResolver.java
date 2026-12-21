package com.rapphim.warehouse.common;

import com.rapphim.warehouse.service.admin.IpMatcher;
import jakarta.servlet.http.HttpServletRequest;

import java.net.InetAddress;
import java.util.ArrayList;
import java.util.List;

/**
 * Phan giai IP client that chong gia mao header proxy:
 * chi doc {@code X-Real-IP}/{@code X-Forwarded-For} khi {@code remoteAddr} nam trong
 * proxy tin cay (loopback, mang noi bo RFC1918 hoac {@code RAPPHIM_TRUSTED_PROXIES}),
 * va chi doc {@code CF-Connecting-IP} khi {@code remoteAddr} khop voi
 * {@code RAPPHIM_TRUSTED_PROXIES} duoc cau hinh tuong minh.
 */
public final class ClientIpResolver {

    private static final List<String> BUILTIN_TRUSTED_PROXIES = List.of(
            "127.0.0.1/32",
            "::1",
            "0:0:0:0:0:0:0:1",
            "10.0.0.0/8",
            "172.16.0.0/12",
            "192.168.0.0/16"
    );

    private ClientIpResolver() {}

    public static String resolve(HttpServletRequest request) {
        if (request == null) {
            return "127.0.0.1";
        }
        String remote = normalizeRawIp(request.getRemoteAddr());
        List<String> trusted = trustedProxyTargets();
        if (!isTrustedProxy(remote, trusted)) {
            return remote;
        }

        // Chi tin CF-Connecting-IP khi remoteAddr khop danh sach proxy/Cloudflare cau hinh tuong minh.
        List<String> explicitTrusted = configuredTrustedProxyTargets();
        if (!explicitTrusted.isEmpty() && isTrustedProxy(remote, explicitTrusted)) {
            String cfIp = parseNumericHeader(request.getHeader("CF-Connecting-IP"));
            if (cfIp != null) {
                return cfIp;
            }
        }

        String realIp = parseNumericHeader(request.getHeader("X-Real-IP"));
        if (realIp != null && !isTrustedProxy(realIp, trusted)) {
            return realIp;
        }

        String xff = request.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            List<String> hops = parseValidHops(xff);
            if (!hops.isEmpty()) {
                for (int i = hops.size() - 1; i >= 0; i--) {
                    String candidate = hops.get(i);
                    if (!isTrustedProxy(candidate, trusted)) {
                        return candidate;
                    }
                }
                return hops.get(0);
            }
        }
        return remote;
    }

    public static boolean isTrustedProxyRequest(HttpServletRequest request) {
        if (request == null) {
            return false;
        }
        String remote = normalizeRawIp(request.getRemoteAddr());
        return isTrustedProxy(remote, trustedProxyTargets());
    }

    private static String parseNumericHeader(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        InetAddress parsed = IpMatcher.parseNumericIp(raw.trim());
        return parsed != null ? parsed.getHostAddress() : null;
    }

    public static boolean isLoopback(String ip) {
        if (ip == null || ip.isBlank()) {
            return false;
        }
        String clean = ip.trim();
        if ("localhost".equalsIgnoreCase(clean)) {
            return true;
        }
        InetAddress addr = IpMatcher.parseNumericIp(clean);
        return addr != null && addr.isLoopbackAddress();
    }

    /**
     * Kiem tra IP thuoc loopback, mang noi bo RFC1918, link-local, unique-local IPv6
     * hoac nam trong danh sach proxy tin cay (de tranh khoa nham IP proxy).
     */
    public static boolean isLoopbackOrPrivateProxy(String ip) {
        if (ip == null || ip.isBlank()) {
            return false;
        }
        String clean = ip.trim();
        if ("localhost".equalsIgnoreCase(clean)) {
            return true;
        }
        InetAddress addr = IpMatcher.parseNumericIp(clean);
        if (addr == null) {
            return false;
        }
        if (addr.isLoopbackAddress() || addr.isSiteLocalAddress()
                || addr.isLinkLocalAddress() || addr.isAnyLocalAddress()) {
            return true;
        }
        byte[] raw = addr.getAddress();
        if (raw.length == 16 && (raw[0] & 0xFE) == 0xFC) {
            return true;
        }
        return isTrustedProxy(addr.getHostAddress(), trustedProxyTargets());
    }

    static boolean isTrustedProxy(String ip, List<String> trustedTargets) {
        if (ip == null || ip.isBlank()) {
            return false;
        }
        for (String cidr : trustedTargets) {
            if (IpMatcher.matches(ip, cidr)) {
                return true;
            }
        }
        return false;
    }

    private static List<String> parseValidHops(String header) {
        String[] parts = header.split(",");
        List<String> valid = new ArrayList<>(parts.length);
        for (String part : parts) {
            if (part == null || part.isBlank()) continue;
            InetAddress addr = IpMatcher.parseNumericIp(part.trim());
            if (addr != null) {
                valid.add(addr.getHostAddress());
            }
        }
        return valid;
    }

    private static List<String> trustedProxyTargets() {
        List<String> explicit = configuredTrustedProxyTargets();
        if (explicit.isEmpty()) {
            return BUILTIN_TRUSTED_PROXIES;
        }
        List<String> merged = new ArrayList<>(BUILTIN_TRUSTED_PROXIES);
        merged.addAll(explicit);
        return List.copyOf(merged);
    }

    private static List<String> configuredTrustedProxyTargets() {
        String configured = System.getProperty("rapphim.security.trusted-proxies");
        if (configured == null || configured.isBlank()) {
            configured = System.getenv("RAPPHIM_TRUSTED_PROXIES");
        }
        if (configured == null || configured.isBlank()) {
            return List.of();
        }
        List<String> parsed = new ArrayList<>();
        for (String item : configured.split("[,;\\s]+")) {
            if (item == null || item.isBlank()) continue;
            try {
                parsed.add(IpMatcher.normalizeTarget(item));
            } catch (IllegalArgumentException ignored) {
                // Bo qua CIDR cau hinh sai de khong lam hong luong HTTP.
            }
        }
        return List.copyOf(parsed);
    }

    private static String normalizeRawIp(String raw) {
        if (raw == null || raw.isBlank()) {
            return "127.0.0.1";
        }
        InetAddress parsed = IpMatcher.parseNumericIp(raw.trim());
        return parsed != null ? parsed.getHostAddress() : raw.trim();
    }
}
