package com.rapphim.warehouse.service.admin;

import java.util.Locale;

/**
 * Phan tich thong tin trinh duyet (OS, Browser, Device) va khu vuc dia ly
 * tu header {@code User-Agent} va {@code CF-IPCountry}.
 */
public final class ClientMetaParser {

    private ClientMetaParser() {}

    public record ParsedClient(
            String ip,
            String geo,
            String os,
            String browser,
            String device,
            String userAgent
    ) {}

    public static ParsedClient parse(String rawIp, String rawUserAgent, String rawCfCountry) {
        String ip = normalizeIp(rawIp);
        String geo = resolveGeo(ip, rawCfCountry);
        String ua = cleanUserAgent(rawUserAgent);
        String os = detectOs(ua);
        String browser = detectBrowser(ua);
        String device = buildDeviceLabel(os, browser);
        return new ParsedClient(ip, geo, os, browser, device, ua);
    }

    public static String normalizeIp(String rawIp) {
        if (rawIp == null || rawIp.isBlank()) {
            return "local";
        }
        String first = rawIp.split(",")[0].trim();
        return first.isEmpty() ? "local" : (first.length() > 64 ? first.substring(0, 64) : first);
    }

    public static String resolveGeo(String ip, String rawCfCountry) {
        if (IpMatcher.isPrivateOrLocal(ip)) {
            return "Nội bộ";
        }
        if (rawCfCountry != null) {
            String code = rawCfCountry.trim().toUpperCase(Locale.ROOT);
            if (code.matches("^[A-Z]{2}$") && !"XX".equals(code) && !"T1".equals(code)) {
                return code;
            }
        }
        return "Không rõ";
    }

    private static String cleanUserAgent(String rawUa) {
        if (rawUa == null || rawUa.isBlank()) {
            return "";
        }
        String trimmed = rawUa.trim();
        return trimmed.length() > 240 ? trimmed.substring(0, 240) : trimmed;
    }

    private static String detectOs(String ua) {
        if (ua.isEmpty()) {
            return "Không rõ";
        }
        String lower = ua.toLowerCase(Locale.ROOT);
        if (lower.contains("iphone") || lower.contains("ipad") || lower.contains("ipod")) {
            return "iOS";
        }
        if (lower.contains("android")) {
            return "Android";
        }
        if (lower.contains("windows")) {
            return "Windows";
        }
        if (lower.contains("mac os x") || lower.contains("macintosh")) {
            return "macOS";
        }
        if (lower.contains("linux")) {
            return "Linux";
        }
        return "Không rõ";
    }

    public static String deviceCategoryFromOs(String os) {
        if ("iOS".equalsIgnoreCase(os) || "Android".equalsIgnoreCase(os)) {
            return "Mobile";
        }
        if ("Windows".equalsIgnoreCase(os) || "macOS".equalsIgnoreCase(os) || "Linux".equalsIgnoreCase(os)) {
            return "Desktop";
        }
        return "Other";
    }

    public static String deviceCategoryFromDeviceLabel(String deviceLabel) {
        if (deviceLabel == null || deviceLabel.isBlank()) {
            return "Other";
        }
        String lower = deviceLabel.toLowerCase(Locale.ROOT);
        if (lower.contains("ios") || lower.contains("android") || lower.contains("iphone") || lower.contains("ipad")) {
            return "Mobile";
        }
        if (lower.contains("windows") || lower.contains("macos") || lower.contains("linux")) {
            return "Desktop";
        }
        return "Other";
    }

    private static String detectBrowser(String ua) {
        if (ua.isEmpty()) {
            return "Không rõ";
        }
        String lower = ua.toLowerCase(Locale.ROOT);
        if (lower.contains("edg/") || lower.contains("edge/")) {
            return "Edge";
        }
        if (lower.contains("opr/") || lower.contains("opera")) {
            return "Opera";
        }
        if (lower.contains("firefox/") || lower.contains("fxios/")) {
            return "Firefox";
        }
        if (lower.contains("chrome/") || lower.contains("crios/")) {
            return "Chrome";
        }
        if (lower.contains("safari/") && !lower.contains("chrome/")) {
            return "Safari";
        }
        if (lower.contains("curl/") || lower.contains("java/") || lower.contains("okhttp")) {
            return "API Client";
        }
        return "Trình duyệt khác";
    }

    private static String buildDeviceLabel(String os, String browser) {
        if ("Không rõ".equals(os) && "Không rõ".equals(browser)) {
            return "Không rõ";
        }
        if ("Không rõ".equals(browser)) {
            return os;
        }
        if ("Không rõ".equals(os)) {
            return browser;
        }
        return os + " • " + browser;
    }
}
