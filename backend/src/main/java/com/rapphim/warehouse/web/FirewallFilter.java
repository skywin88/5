package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.admin.AdminOpsModels.FirewallConfig;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanEntry;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.security.AntiDevToolsService;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Bo loc tuong lua ung dung (WAF) cho {@code /api/v1/**}:
 * gioi han tan suat IP, chan theo quoc gia (CF-IPCountry), chan hotlink va chan scraper,
 * mien kiem tra tren cac duong dan quan tri/xac thuc/cau hinh loi va loopback SSR.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 10)
public class FirewallFilter extends OncePerRequestFilter {

    private static final int MAX_BUCKETS = 10_000;
    private static final long WINDOW_MS = 60_000L;
    private static final int AUTH_MAX_REQ_PER_MIN = 25;
    private static final int VOICE_SIGNAL_MAX_REQ_PER_MIN = 480;
    private static final List<String> SCRAPER_TOKENS = List.of(
            "curl/", "wget/", "python-requests", "python-urllib", "scrapy",
            "go-http-client", "libwww-perl", "postmanruntime", "insomnia",
            "okhttp", "apache-httpclient", "headlesschrome", "puppeteer", "playwright"
    );

    private final ObjectProvider<AdminOpsService> opsProvider;
    private final ObjectProvider<AdminUsersService> usersProvider;
    private final ObjectProvider<AntiDevToolsService> antiDevToolsProvider;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectMapper mapper;
    private final ConcurrentHashMap<String, long[]> rateBuckets = new ConcurrentHashMap<>();

    public FirewallFilter(AdminOpsService opsService, ObjectMapper mapper) {
        this.opsProvider = new StaticProvider<>(opsService);
        this.usersProvider = null;
        this.antiDevToolsProvider = null;
        this.viewerAuthProvider = null;
        this.mapper = mapper != null ? mapper : new ObjectMapper();
    }

    public FirewallFilter(ObjectProvider<AdminOpsService> opsProvider,
                          ObjectProvider<ObjectMapper> mapperProvider,
                          ObjectProvider<AdminUsersService> usersProvider,
                          ObjectProvider<AntiDevToolsService> antiDevToolsProvider) {
        this(opsProvider, mapperProvider, usersProvider, antiDevToolsProvider, null);
    }

    @Autowired
    public FirewallFilter(ObjectProvider<AdminOpsService> opsProvider,
                          ObjectProvider<ObjectMapper> mapperProvider,
                          ObjectProvider<AdminUsersService> usersProvider,
                          ObjectProvider<AntiDevToolsService> antiDevToolsProvider,
                          ObjectProvider<ViewerAuthService> viewerAuthProvider) {
        this.opsProvider = opsProvider;
        this.usersProvider = usersProvider;
        this.antiDevToolsProvider = antiDevToolsProvider;
        this.viewerAuthProvider = viewerAuthProvider;
        ObjectMapper resolved = mapperProvider != null ? mapperProvider.getIfAvailable() : null;
        this.mapper = resolved != null ? resolved : new ObjectMapper();
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request,
                                    HttpServletResponse response,
                                    FilterChain filterChain) throws ServletException, IOException {
        String path = request.getRequestURI();
        if (path == null || !path.startsWith("/api/v1/")) {
            filterChain.doFilter(request, response);
            return;
        }

        String clientIp = ClientIpResolver.resolve(request);
        if ("POST".equalsIgnoreCase(request.getMethod()) && isAuthRateLimitedPath(path)) {
            if (isRateLimited("auth:" + clientIp, AUTH_MAX_REQ_PER_MIN)) {
                writeBlocked(response, 429, "RATE_LIMITED",
                        "Bạn gửi quá nhiều yêu cầu xác thực, vui lòng thử lại sau ít phút.", path, true);
                return;
            }
        }
        if (isSupportPath(path)
                && ("POST".equalsIgnoreCase(request.getMethod()) || "DELETE".equalsIgnoreCase(request.getMethod()))) {
            if (isRateLimited("support:" + clientIp, AUTH_MAX_REQ_PER_MIN)) {
                writeBlocked(response, 429, "RATE_LIMITED",
                        "Bạn gửi quá nhiều yêu cầu hỗ trợ, vui lòng thử lại sau ít phút.", path, true);
                return;
            }
        }

        // Kiem tra IP ban SAU cac duong dan mien tru (bao gom /api/v1/admin/** va /api/v1/auth/support co token hop le)
        if (!isIpBanExempt(request, path)) {
            AdminUsersService users = usersProvider != null ? usersProvider.getIfAvailable() : null;
            if (users != null) {
                IpBanEntry activeBan = users.findActiveIpBan(clientIp);
                AntiDevToolsService antiDevTools = antiDevToolsProvider != null
                        ? antiDevToolsProvider.getIfAvailable() : null;
                if (activeBan != null && (antiDevTools == null || !antiDevTools.isAutoBanExempt(clientIp, activeBan))) {
                    writeIpBanBlocked(request, response, path, clientIp, activeBan);
                    return;
                }
            }
        }

        if (isExemptPath(path)) {
            filterChain.doFilter(request, response);
            return;
        }

        AdminOpsService ops = opsProvider != null ? opsProvider.getIfAvailable() : null;
        if (ops == null) {
            filterChain.doFilter(request, response);
            return;
        }

        FirewallConfig cfg = ops.getFirewallConfig();
        // Mien tru ca loopback va dai IP private Docker bridge khi SSR/proxy noi bo khong chuyen tiep IP khach
        boolean isPureLoopback = ClientIpResolver.isLoopbackOrPrivateProxy(clientIp);

        if (!cfg.blockedCountries().isEmpty()) {
            String cfCountry = request.getHeader("CF-IPCountry");
            if (cfCountry != null && !cfCountry.isBlank()) {
                String code = cfCountry.trim().toUpperCase(Locale.ROOT);
                if (cfg.blockedCountries().contains(code)) {
                    writeBlocked(response, 403, "GEO_BLOCKED",
                            "Khu vực của bạn hiện không được phép truy cập.", path, false);
                    return;
                }
            }
        }

        if (!cfg.blockHotlinkDomains().isEmpty()
                && (path.startsWith("/api/v1/movies") || path.startsWith("/api/v1/streaming"))) {
            String refHost = extractRefererHost(request);
            if (!refHost.isEmpty() && matchesBlockedDomain(refHost, cfg.blockHotlinkDomains())) {
                writeBlocked(response, 403, "HOTLINK_BLOCKED",
                        "Nguồn liên kết không được phép truy cập nội dung này.", path, false);
                return;
            }
        }

        if (cfg.scraperBlockEnabled() && !isPureLoopback && isScraperRequest(request.getHeader("User-Agent"))) {
            writeBlocked(response, 403, "SCRAPER_BLOCKED",
                    "Yêu cầu tự động không được phép truy cập.", path, false);
            return;
        }

        // Next.js SSR tren cung host/Docker goi noi bo qua loopback khong duoc gop chung rate-limit IP cong khai (auth endpoints van co bucket rieng).
        boolean isVoiceSignal = path.startsWith("/api/v1/rooms/")
                && (path.endsWith("/voice-signal") || path.endsWith("/voice-state"));
        if (cfg.rateLimitEnabled() && !isPureLoopback) {
            boolean limited = isVoiceSignal
                    ? isRateLimited("voice:" + clientIp, Math.max(VOICE_SIGNAL_MAX_REQ_PER_MIN, cfg.maxReqPerMin()))
                    : isRateLimited(clientIp, cfg.maxReqPerMin());
            if (limited) {
                writeBlocked(response, 429, "RATE_LIMITED",
                        "Bạn gửi quá nhiều yêu cầu, vui lòng thử lại sau ít phút.", path, true);
                return;
            }
        }

        filterChain.doFilter(request, response);
    }

    public void resetRateLimits() {
        rateBuckets.clear();
    }

    private boolean isRateLimited(String ip, int maxReqPerMin) {
        long now = System.currentTimeMillis();
        if (rateBuckets.size() >= MAX_BUCKETS) {
            rateBuckets.entrySet().removeIf(e -> now - e.getValue()[0] >= WINDOW_MS);
            if (rateBuckets.size() >= MAX_BUCKETS) {
                rateBuckets.clear();
            }
        }
        long[] bucket = rateBuckets.computeIfAbsent(ip, k -> new long[]{now, 0L});
        synchronized (bucket) {
            if (now - bucket[0] >= WINDOW_MS) {
                bucket[0] = now;
                bucket[1] = 1L;
                return false;
            }
            bucket[1]++;
            return bucket[1] > maxReqPerMin;
        }
    }

    private static boolean isAuthRateLimitedPath(String path) {
        return "/api/v1/auth/login".equals(path)
                || "/api/v1/auth/register".equals(path)
                || "/api/v1/auth/forgot-password".equals(path)
                || "/api/v1/admin/auth/verify".equals(path)
                || "/api/v1/admin/auth/setup".equals(path);
    }

    private boolean isIpBanExempt(HttpServletRequest request, String path) {
        if (isIpBanExemptPath(path)) {
            return true;
        }
        return isSupportPath(path) && hasValidViewerSupportToken(request);
    }

    private boolean hasValidViewerSupportToken(HttpServletRequest request) {
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth == null) {
            return false;
        }
        String token = request.getHeader("X-Viewer-Token");
        return token != null && !token.isBlank() && auth.resolveUserIdFromValidHmacToken(token) != null;
    }

    private static boolean isSupportPath(String path) {
        return "/api/v1/auth/support".equals(path) || path.startsWith("/api/v1/auth/support/");
    }

    private static boolean isIpBanExemptPath(String path) {
        return path.equals("/api/v1/admin") || path.startsWith("/api/v1/admin/")
                || path.equals("/api/v1/status")
                || path.equals("/actuator") || path.startsWith("/actuator/")
                || path.equals("/api/v1/layout/ping")
                || path.equals("/api/v1/layout/access-check")
                || path.equals("/api/v1/site/config")
                || path.equals("/api/v1/seo") || path.startsWith("/api/v1/seo/");
    }

    private static boolean isExemptPath(String path) {
        return path.equals("/api/v1/admin") || path.startsWith("/api/v1/admin/")
                || path.equals("/api/v1/auth") || path.startsWith("/api/v1/auth/")
                || path.equals("/api/v1/status")
                || path.equals("/api/v1/layout/ping")
                || path.equals("/api/v1/layout/access-check")
                || path.equals("/api/v1/site/config")
                || path.equals("/api/v1/seo") || path.startsWith("/api/v1/seo/")
                || path.equals("/actuator") || path.startsWith("/actuator/");
    }

    private static boolean isLoopback(String ip) {
        return "127.0.0.1".equals(ip)
                || "::1".equals(ip)
                || "0:0:0:0:0:0:0:1".equals(ip)
                || "localhost".equalsIgnoreCase(ip);
    }

    private static boolean isScraperRequest(String ua) {
        if (ua == null || ua.isBlank()) {
            return true;
        }
        String lower = ua.toLowerCase(Locale.ROOT);
        for (String token : SCRAPER_TOKENS) {
            if (lower.contains(token)) return true;
        }
        return false;
    }

    private static String extractRefererHost(HttpServletRequest req) {
        String raw = req.getHeader("Referer");
        if (raw == null || raw.isBlank()) raw = req.getHeader("Origin");
        if (raw == null || raw.isBlank()) return "";
        try {
            String host = URI.create(raw.trim()).getHost();
            if (host == null) return "";
            String lower = host.trim().toLowerCase(Locale.ROOT);
            return lower.startsWith("www.") ? lower.substring(4) : lower;
        } catch (RuntimeException ex) {
            return "";
        }
    }

    private static boolean matchesBlockedDomain(String host, List<String> blockedDomains) {
        for (String blocked : blockedDomains) {
            if (host.equals(blocked) || host.endsWith("." + blocked)) {
                return true;
            }
        }
        return false;
    }

    private void writeIpBanBlocked(HttpServletRequest request,
                                   HttpServletResponse response,
                                   String path,
                                   String clientIp,
                                   IpBanEntry ban) throws IOException {
        String reason = (ban.reason() != null && !ban.reason().isBlank())
                ? ban.reason()
                : "Địa chỉ IP của bạn đang bị chặn truy cập hệ thống.";
        long remainingSeconds = 0L;
        if (ban.expiresAt() != null && !ban.expiresAt().isBlank()) {
            try {
                remainingSeconds = Math.max(0L, Duration.between(Instant.now(), Instant.parse(ban.expiresAt())).getSeconds());
            } catch (RuntimeException ignored) {}
        }

        response.setStatus(403);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setHeader("Cache-Control", "no-store");

        if (prefersHtml(request)) {
            response.setContentType(MediaType.TEXT_HTML_VALUE);
            response.getWriter().write(BanPageHtmlRenderer.render(clientIp, reason, ban.expiresAt(), remainingSeconds));
            return;
        }

        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        Map<String, Object> body = new LinkedHashMap<>();
        body.put("success", false);
        body.put("status", 403);
        body.put("code", "IP_BLOCKED");
        body.put("message", reason);
        body.put("path", path);
        body.put("details", List.of());
        body.put("timestamp", Instant.now().toString());
        body.put("expiresAt", ban.expiresAt());
        body.put("remainingSeconds", remainingSeconds);
        body.put("reason", reason);
        body.put("clientIp", clientIp);
        response.getWriter().write(mapper.writeValueAsString(body));
    }

    private static boolean prefersHtml(HttpServletRequest request) {
        String accept = request.getHeader("Accept");
        if (accept == null || accept.isBlank()) {
            return false;
        }
        String lower = accept.toLowerCase(Locale.ROOT);
        return lower.contains("text/html") && !lower.contains("application/json");
    }

    private void writeBlocked(HttpServletResponse response, int status, String code,
                              String message, String path, boolean addRetryAfter) throws IOException {
        response.setStatus(status);
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        if (addRetryAfter) {
            response.setHeader("Retry-After", "60");
        }
        ApiError error = ApiError.of(status, code, message, path);
        response.getWriter().write(mapper.writeValueAsString(error));
    }

    private static final class StaticProvider<T> implements ObjectProvider<T> {
        private final T instance;

        StaticProvider(T instance) { this.instance = instance; }

        @Override public T getObject() { return instance; }
        @Override public T getObject(Object... args) { return instance; }
        @Override public T getIfAvailable() { return instance; }
        @Override public T getIfUnique() { return instance; }
    }
}
