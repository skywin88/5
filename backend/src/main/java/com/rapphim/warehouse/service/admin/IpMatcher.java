package com.rapphim.warehouse.service.admin;

import java.net.Inet4Address;
import java.net.Inet6Address;
import java.net.InetAddress;
import java.net.UnknownHostException;
import java.util.Arrays;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Tien ich chuan hoa, kiem tra dinh dang va doi chieu IPv4, IPv6 va dai IPv4 CIDR
 * ma khong thuc hien tra cuu DNS ra mang ngoai.
 */
public final class IpMatcher {

    private static final Pattern IPV4_PATTERN =
            Pattern.compile("^(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})$");
    private static final Pattern IPV6_CHAR_PATTERN =
            Pattern.compile("^[0-9a-fA-F:.]+$");

    private IpMatcher() {}

    /** Chuan hoa dia chi IP/CIDR hop le; nem IllegalArgumentException neu sai dinh dang. */
    public static String normalizeTarget(String raw) {
        if (raw == null || raw.isBlank()) {
            throw new IllegalArgumentException("Địa chỉ IP hoặc CIDR không được để trống.");
        }
        String trimmed = raw.trim();
        int slash = trimmed.indexOf('/');
        if (slash >= 0) {
            String ipPart = trimmed.substring(0, slash).trim();
            String prefixPart = trimmed.substring(slash + 1).trim();
            InetAddress addr = parseNumericIp(ipPart);
            if (!(addr instanceof Inet4Address)) {
                throw new IllegalArgumentException("Hiện chỉ hỗ trợ dải CIDR cho IPv4 (ví dụ 192.168.1.0/24).");
            }
            int prefix;
            try {
                prefix = Integer.parseInt(prefixPart);
            } catch (NumberFormatException ex) {
                throw new IllegalArgumentException("Độ dài subnet mask CIDR không hợp lệ.");
            }
            if (prefix < 0 || prefix > 32) {
                throw new IllegalArgumentException("Subnet mask IPv4 phải từ 0 đến 32.");
            }
            int ipInt = ipv4ToInt((Inet4Address) addr);
            int mask = prefix == 0 ? 0 : (-1 << (32 - prefix));
            int networkInt = ipInt & mask;
            return intToIpv4(networkInt) + "/" + prefix;
        }
        InetAddress addr = parseNumericIp(trimmed);
        if (addr == null) {
            throw new IllegalArgumentException("Địa chỉ IP không hợp lệ: " + trimmed);
        }
        return addr.getHostAddress();
    }

    /** Kiem tra ip co khop voi target (IP don hoac IPv4 CIDR) hay khong. */
    public static boolean matches(String clientIp, String target) {
        if (clientIp == null || clientIp.isBlank() || target == null || target.isBlank()) {
            return false;
        }
        InetAddress clientAddr = parseNumericIp(clientIp);
        if (clientAddr == null) {
            return false;
        }
        String cleanTarget = target.trim();
        int slash = cleanTarget.indexOf('/');
        if (slash >= 0) {
            InetAddress netAddr = parseNumericIp(cleanTarget.substring(0, slash));
            if (!(netAddr instanceof Inet4Address) || !(clientAddr instanceof Inet4Address)) {
                return false;
            }
            try {
                int prefix = Integer.parseInt(cleanTarget.substring(slash + 1).trim());
                if (prefix < 0 || prefix > 32) {
                    return false;
                }
                int mask = prefix == 0 ? 0 : (-1 << (32 - prefix));
                return (ipv4ToInt((Inet4Address) clientAddr) & mask)
                        == (ipv4ToInt((Inet4Address) netAddr) & mask);
            } catch (NumberFormatException ex) {
                return false;
            }
        }
        InetAddress targetAddr = parseNumericIp(cleanTarget);
        return targetAddr != null && Arrays.equals(clientAddr.getAddress(), targetAddr.getAddress());
    }

    /** Xac dinh IP noi bo / loopback / LAN / CGNAT. */
    public static boolean isPrivateOrLocal(String rawIp) {
        if (rawIp == null || rawIp.isBlank()) {
            return true;
        }
        String trimmed = rawIp.trim().toLowerCase(Locale.ROOT);
        if ("local".equals(trimmed) || "localhost".equals(trimmed)) {
            return true;
        }
        InetAddress addr = parseNumericIp(trimmed);
        if (addr == null) {
            return false;
        }
        if (addr.isLoopbackAddress() || addr.isSiteLocalAddress()
                || addr.isLinkLocalAddress() || addr.isAnyLocalAddress()) {
            return true;
        }
        if (addr instanceof Inet4Address v4) {
            byte[] b = v4.getAddress();
            int first = b[0] & 0xFF;
            int second = b[1] & 0xFF;
            // CGNAT 100.64.0.0/10
            return first == 100 && second >= 64 && second <= 127;
        }
        if (addr instanceof Inet6Address v6) {
            byte[] b = v6.getAddress();
            // Unique local fc00::/7
            return (b[0] & 0xFE) == 0xFC;
        }
        return false;
    }

    /** Phan giai IP dang so thu cong de tranh goi DNS ngoai. */
    public static InetAddress parseNumericIp(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return null;
        }
        // Loai bo zone id cua IPv6 neu co (vi du fe80::1%eth0)
        int zoneIdx = trimmed.indexOf('%');
        if (zoneIdx > 0) {
            trimmed = trimmed.substring(0, zoneIdx);
        }
        if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
            trimmed = trimmed.substring(1, trimmed.length() - 1);
        }
        var v4Matcher = IPV4_PATTERN.matcher(trimmed);
        if (v4Matcher.matches()) {
            for (int i = 1; i <= 4; i++) {
                int octet = Integer.parseInt(v4Matcher.group(i));
                if (octet > 255) {
                    return null;
                }
            }
            try {
                return InetAddress.getByName(trimmed);
            } catch (UnknownHostException ex) {
                return null;
            }
        }
        if (trimmed.contains(":") && IPV6_CHAR_PATTERN.matcher(trimmed).matches()) {
            try {
                return InetAddress.getByName(trimmed);
            } catch (UnknownHostException ex) {
                return null;
            }
        }
        return null;
    }

    private static int ipv4ToInt(Inet4Address addr) {
        byte[] b = addr.getAddress();
        return ((b[0] & 0xFF) << 24)
                | ((b[1] & 0xFF) << 16)
                | ((b[2] & 0xFF) << 8)
                | (b[3] & 0xFF);
    }

    private static String intToIpv4(int val) {
        return ((val >>> 24) & 0xFF) + "."
                + ((val >>> 16) & 0xFF) + "."
                + ((val >>> 8) & 0xFF) + "."
                + (val & 0xFF);
    }
}
