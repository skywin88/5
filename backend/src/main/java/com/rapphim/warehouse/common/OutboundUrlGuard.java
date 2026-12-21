package com.rapphim.warehouse.common;

import com.rapphim.warehouse.service.admin.IpMatcher;

import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.util.Locale;

/**
 * Bao ve chong SSRF cho cac URL ben ngoai do nguoi dung / Admin nhap (nguon tuy chinh, VAST XML, quet link).
 */
public final class OutboundUrlGuard {

    private OutboundUrlGuard() {}

    /**
     * Bat buoc URL HTTP/HTTPS cong khai: chan loopback, site-local RFC1918, link-local (IMDS), CGNAT va ULA.
     */
    public static URI requirePublicHttpUrl(String rawUrl) {
        URI uri = parseHttpUri(rawUrl);
        String host = uri.getHost();
        if ("localhost".equalsIgnoreCase(host) || host.toLowerCase(Locale.ROOT).endsWith(".localhost")) {
            throw new IllegalArgumentException("Không được phép trỏ tới địa chỉ nội bộ (localhost).");
        }
        InetAddress[] addresses = resolveHost(host);
        for (InetAddress addr : addresses) {
            if (IpMatcher.isPrivateOrLocal(addr.getHostAddress()) || addr.isMulticastAddress()) {
                throw new IllegalArgumentException(
                        "Địa chỉ máy chủ không hợp lệ hoặc thuộc dải mạng nội bộ / riêng tư: " + host);
            }
        }
        return uri;
    }

    /**
     * Kiem tra URL phat stream trong link-scanner/TV probe: chan loopback, RFC1918, link-local, CGNAT, ULA va multicast.
     */
    public static URI validateProbeUrl(String rawUrl) {
        return requirePublicHttpUrl(rawUrl);
    }

    private static URI parseHttpUri(String rawUrl) {
        if (rawUrl == null || rawUrl.isBlank()) {
            throw new IllegalArgumentException("URL không được để trống.");
        }
        URI uri;
        try {
            uri = URI.create(rawUrl.trim());
        } catch (IllegalArgumentException ex) {
            throw new IllegalArgumentException("URL không hợp lệ: " + rawUrl);
        }
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (!"http".equals(scheme) && !"https".equals(scheme)) {
            throw new IllegalArgumentException("Chỉ hỗ trợ giao thức HTTP hoặc HTTPS.");
        }
        String host = uri.getHost();
        if (host == null || host.isBlank()) {
            throw new IllegalArgumentException("URL thiếu tên miền hoặc địa chỉ máy chủ.");
        }
        return uri;
    }

    private static InetAddress[] resolveHost(String host) {
        try {
            InetAddress[] resolved = InetAddress.getAllByName(host);
            if (resolved == null || resolved.length == 0) {
                throw new IllegalArgumentException("Không phân giải được tên miền: " + host);
            }
            return resolved;
        } catch (UnknownHostException ex) {
            throw new IllegalArgumentException("Không phân giải được tên miền: " + host);
        }
    }
}
