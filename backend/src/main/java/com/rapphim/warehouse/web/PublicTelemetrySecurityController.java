package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanEntry;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.security.AntiDevToolsService;
import com.rapphim.warehouse.service.security.AntiDevToolsService.DevToolsStatusResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.Duration;
import java.time.Instant;

/**
 * Cac endpoint cong khai phuc vu telemetry bao mat trinh duyet ({@code /ping})
 * va kiem tra trang thai han che truy cap theo IP ({@code /access-check}).
 */
@RestController
@RequestMapping("/api/v1/layout")
@Tag(name = "Layout Telemetry & Access", description = "Telemetry phien trinh duyet va kiem tra trang thai truy cap IP")
public class PublicTelemetrySecurityController {

    private final AntiDevToolsService antiDevTools;
    private final AdminUsersService adminUsers;
    private final ObjectMapper objectMapper;

    public PublicTelemetrySecurityController(AntiDevToolsService antiDevTools,
                                             AdminUsersService adminUsers,
                                             ObjectMapper objectMapper) {
        this.antiDevTools = antiDevTools;
        this.adminUsers = adminUsers;
        this.objectMapper = objectMapper;
    }

    @PostMapping("/ping")
    @Operation(summary = "Nhan tin hieu heartbeat hoac canh bao vi pham giao dien (ho tro sendBeacon text/plain)")
    public ResponseEntity<ApiResponse<DevToolsStatusResponse>> ping(
            @RequestBody(required = false) String rawBody,
            HttpServletRequest request) {
        String ip = ClientIpResolver.resolve(request);
        String ua = request.getHeader("User-Agent");

        String kind = "hb";
        String path = "/";
        String reason = "devtools";
        String token = "";

        if (rawBody != null && !rawBody.isBlank()) {
            try {
                JsonNode node = objectMapper.readTree(rawBody);
                if (node != null && node.isObject()) {
                    if (node.hasNonNull("kind")) kind = node.path("kind").asText("hb");
                    if (node.hasNonNull("path")) path = node.path("path").asText("/");
                    if (node.hasNonNull("reason")) {
                        reason = node.path("reason").asText("devtools");
                    } else if (node.hasNonNull("signal")) {
                        reason = node.path("signal").asText("devtools");
                    }
                    if (node.hasNonNull("token")) token = node.path("token").asText("");
                }
            } catch (RuntimeException ignored) {
                // Bo qua payload loi dinh dang de tranh phat sinh loi 500 tu sendBeacon
            }
        }

        DevToolsStatusResponse result = ("dv".equalsIgnoreCase(kind) || "strike".equalsIgnoreCase(kind))
                ? antiDevTools.recordViolation(ip, ua, path, reason)
                : antiDevTools.heartbeat(ip, ua, path, token);

        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(result));
    }

    @GetMapping("/access-check")
    @Operation(summary = "Kiem tra trang thai IP hien tai co dang bi khoa hay mien tru chong DevTools")
    public ResponseEntity<ApiResponse<AccessCheckResponse>> accessCheck(HttpServletRequest request) {
        String ip = ClientIpResolver.resolve(request);
        String ua = request.getHeader("User-Agent");
        boolean enabled = antiDevTools.isAntiDevToolsEnabled();
        boolean whitelistedOrCrawler = antiDevTools.isWhitelisted(ip) || antiDevTools.isCrawlerUa(ua);

        IpBanEntry activeBan = adminUsers.findActiveIpBan(ip);
        if (activeBan != null && antiDevTools.isAutoBanExempt(ip, activeBan)) {
            activeBan = null;
        }

        DevToolsStatusResponse status = antiDevTools.statusForIp(ip);
        boolean blocked = activeBan != null;
        long remainingSeconds = computeRemainingSeconds(activeBan);

        AccessCheckResponse payload = new AccessCheckResponse(
                blocked,
                ip,
                blocked ? activeBan.reason() : "",
                blocked ? activeBan.createdAt() : null,
                blocked ? activeBan.expiresAt() : null,
                remainingSeconds,
                whitelistedOrCrawler ? 0 : status.strikes(),
                status.maxStrikes(),
                enabled
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(payload));
    }

    private static long computeRemainingSeconds(IpBanEntry ban) {
        if (ban == null || ban.expiresAt() == null || ban.expiresAt().isBlank()) {
            return 0L;
        }
        try {
            return Math.max(0L, Duration.between(Instant.now(), Instant.parse(ban.expiresAt())).getSeconds());
        } catch (RuntimeException ex) {
            return 0L;
        }
    }

    public record AccessCheckResponse(
            boolean blocked,
            String clientIp,
            String reason,
            String bannedAt,
            String expiresAt,
            long remainingSeconds,
            int strikes,
            int maxStrikes,
            boolean antiDevToolsEnabled
    ) {}
}
