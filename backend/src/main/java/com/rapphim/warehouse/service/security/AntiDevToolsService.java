package com.rapphim.warehouse.service.security;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.github.benmanes.caffeine.cache.Ticker;
import com.rapphim.warehouse.common.AtomicFiles;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.admin.AdminOpsModels.FirewallConfig;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBanEntry;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.IpMatcher;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.io.IOException;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * Dich vu chong mo DevTools phia may chu: theo doi so lan vi pham bang Caffeine (24h),
 * chong trung lap trong 5 giay (cooldown), tu dong khoa IP 3 ngay (72h) tai lan vi pham thu N,
 * ho tro whitelist IP/CIDR, bo qua crawler tim kiem, kill switch va dong bo nginx-banned-ips.conf.
 */
@Service
public class AntiDevToolsService {

    private static final Logger log = LoggerFactory.getLogger(AntiDevToolsService.class);

    public static final long AUTO_BAN_DURATION_SECONDS = 259_200L; // 3 ngay = 72 gio
    public static final int DEFAULT_MAX_STRIKES = 5;
    private static final int MIN_STRIKES = 3;
    private static final int MAX_STRIKES = 20;
    private static final long MAX_CACHE_SIZE = 20_000L;
    private static final long TOKEN_MAX_AGE_SECONDS = 86_400L;
    private static final List<String> CRAWLER_UA_TOKENS = List.of(
            "googlebot", "bingbot", "duckduckbot", "slurp", "yandexbot", "applebot"
    );

    private final AdminProperties adminProperties;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdminOpsService> adminOpsProvider;
    private final List<String> envWhitelistTargets;
    private final int envFallbackMaxStrikes;
    private final byte[] hmacSecret;

    private final Cache<String, StrikeRecord> strikesCache;
    private final Cache<String, Boolean> cooldownCache;
    private final Cache<String, HeartbeatEntry> heartbeatCache;

    @Autowired
    public AntiDevToolsService(
            AdminProperties adminProperties,
            ObjectProvider<AdminUsersService> adminUsersProvider,
            ObjectProvider<AdminOpsService> adminOpsProvider,
            @Value("${ANTI_DEVTOOLS_WHITELIST_IPS:}") String envWhitelistIps,
            @Value("${MAX_DEVTOOLS_STRIKES:5}") int envFallbackMaxStrikes
    ) {
        this(adminProperties, adminUsersProvider, adminOpsProvider,
                envWhitelistIps, envFallbackMaxStrikes, Ticker.systemTicker());
    }

    AntiDevToolsService(
            AdminProperties adminProperties,
            ObjectProvider<AdminUsersService> adminUsersProvider,
            ObjectProvider<AdminOpsService> adminOpsProvider,
            String envWhitelistIps,
            int envFallbackMaxStrikes,
            Ticker ticker
    ) {
        this.adminProperties = adminProperties;
        this.adminUsersProvider = adminUsersProvider;
        this.adminOpsProvider = adminOpsProvider;
        this.envWhitelistTargets = parseWhitelistTargets(envWhitelistIps);
        this.envFallbackMaxStrikes = clampStrikes(envFallbackMaxStrikes <= 0 ? DEFAULT_MAX_STRIKES : envFallbackMaxStrikes);
        this.hmacSecret = new byte[32];
        new SecureRandom().nextBytes(this.hmacSecret);

        Ticker effectiveTicker = ticker != null ? ticker : Ticker.systemTicker();
        this.strikesCache = Caffeine.newBuilder()
                .ticker(effectiveTicker)
                .maximumSize(MAX_CACHE_SIZE)
                .expireAfterWrite(Duration.ofHours(24))
                .build();
        this.cooldownCache = Caffeine.newBuilder()
                .ticker(effectiveTicker)
                .maximumSize(MAX_CACHE_SIZE)
                .expireAfterWrite(Duration.ofSeconds(5))
                .build();
        this.heartbeatCache = Caffeine.newBuilder()
                .ticker(effectiveTicker)
                .maximumSize(MAX_CACHE_SIZE)
                .expireAfterWrite(Duration.ofMinutes(10))
                .build();
    }

    public DevToolsStatusResponse recordViolation(String ip, String ua, String path, String signalReason) {
        String normIp = normalizeIpKey(ip);
        int maxStrikes = effectiveMaxStrikes();
        if (!isAntiDevToolsEnabled()) {
            return new DevToolsStatusResponse(0, maxStrikes, maxStrikes, false, null, false, true, "");
        }
        if (normIp == null || isWhitelisted(normIp) || isCrawlerUa(ua)) {
            return new DevToolsStatusResponse(0, maxStrikes, maxStrikes, false, null, true, false, "");
        }

        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        IpBanEntry existingBan = users != null ? users.findActiveIpBan(normIp) : null;
        if (existingBan != null) {
            return new DevToolsStatusResponse(
                    maxStrikes, maxStrikes, 0, true, existingBan.expiresAt(), false, false, "");
        }

        StrikeRecord record = strikesCache.get(normIp, k -> new StrikeRecord());
        boolean triggeredBan = false;
        int currentStrikes;
        synchronized (record) {
            if (cooldownCache.getIfPresent(normIp) == null) {
                cooldownCache.put(normIp, Boolean.TRUE);
                currentStrikes = record.incrementAndUpdate(path, ua, signalReason);
                if (currentStrikes >= maxStrikes) {
                    triggeredBan = true;
                }
            } else {
                currentStrikes = record.count();
            }
        }

        if (triggeredBan) {
            if (ClientIpResolver.isLoopbackOrPrivateProxy(normIp)) {
                log.warn("[anti-devtools] Bo qua tu dong khoa 72h cho IP proxy/noi bo {} (kiem tra cau hinh header proxy).",
                        normIp);
                return new DevToolsStatusResponse(
                        currentStrikes, maxStrikes, 0, false, null, true, false, "");
            }
            Instant expiresAt = Instant.now().plusSeconds(AUTO_BAN_DURATION_SECONDS);
            String reason = "Mở DevTools trái phép (vượt ngưỡng " + maxStrikes + " lần)";
            String bannedUntilIso = expiresAt.toString();
            if (users != null) {
                IpBanEntry saved = users.upsertAutoIpBan(normIp, reason, expiresAt, ua, path);
                bannedUntilIso = saved.expiresAt();
                exportNginxDenyConf();
            }
            return new DevToolsStatusResponse(
                    currentStrikes, maxStrikes, 0, true, bannedUntilIso, false, false, "");
        }

        int remaining = Math.max(0, maxStrikes - currentStrikes);
        return new DevToolsStatusResponse(
                currentStrikes, maxStrikes, remaining, false, null, false, false, signToken(normIp));
    }

    public DevToolsStatusResponse heartbeat(String ip, String ua, String path, String token) {
        String normIp = normalizeIpKey(ip);
        int maxStrikes = effectiveMaxStrikes();
        if (!isAntiDevToolsEnabled()) {
            return new DevToolsStatusResponse(0, maxStrikes, maxStrikes, false, null, false, true, "");
        }
        if (normIp == null || isWhitelisted(normIp) || isCrawlerUa(ua)) {
            return new DevToolsStatusResponse(0, maxStrikes, maxStrikes, false, null, true, false, "");
        }

        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        IpBanEntry existingBan = users != null ? users.findActiveIpBan(normIp) : null;
        if (existingBan != null) {
            return new DevToolsStatusResponse(
                    maxStrikes, maxStrikes, 0, true, existingBan.expiresAt(), false, false, "");
        }

        String validToken = verifyToken(token, normIp) ? token : signToken(normIp);
        heartbeatCache.put(normIp, new HeartbeatEntry(normIp, cleanShort(ua, 240), cleanShort(path, 200), Instant.now()));

        StrikeRecord record = strikesCache.getIfPresent(normIp);
        int currentStrikes = record != null ? record.count() : 0;
        int remaining = Math.max(0, maxStrikes - currentStrikes);
        return new DevToolsStatusResponse(
                currentStrikes, maxStrikes, remaining, false, null, false, false, validToken);
    }

    public DevToolsStatusResponse statusForIp(String ip) {
        String normIp = normalizeIpKey(ip);
        int maxStrikes = effectiveMaxStrikes();
        boolean enabled = isAntiDevToolsEnabled();
        if (!enabled) {
            return new DevToolsStatusResponse(0, maxStrikes, maxStrikes, false, null, false, true, "");
        }
        if (normIp == null || isWhitelisted(normIp)) {
            return new DevToolsStatusResponse(0, maxStrikes, maxStrikes, false, null, true, false, "");
        }
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        IpBanEntry existingBan = users != null ? users.findActiveIpBan(normIp) : null;
        if (existingBan != null) {
            return new DevToolsStatusResponse(
                    maxStrikes, maxStrikes, 0, true, existingBan.expiresAt(), false, false, "");
        }
        StrikeRecord record = strikesCache.getIfPresent(normIp);
        int currentStrikes = record != null ? record.count() : 0;
        return new DevToolsStatusResponse(
                currentStrikes, maxStrikes, Math.max(0, maxStrikes - currentStrikes),
                false, null, false, false, "");
    }

    void resetCooldownForTest(String ip) {
        String normIp = normalizeIpKey(ip);
        if (normIp != null) {
            cooldownCache.invalidate(normIp);
        }
    }

    public int clearStrikes(String ipOrCidr) {
        if (ipOrCidr == null || ipOrCidr.isBlank()) {
            return 0;
        }
        String trimmed = ipOrCidr.trim();
        String normalizedSingle = normalizeIpKey(trimmed);
        int cleared = 0;

        if (normalizedSingle != null && !trimmed.contains("/")) {
            if (strikesCache.getIfPresent(normalizedSingle) != null) {
                cleared++;
            }
            strikesCache.invalidate(normalizedSingle);
            cooldownCache.invalidate(normalizedSingle);
            heartbeatCache.invalidate(normalizedSingle);
            return cleared;
        }

        List<String> matchedKeys = new ArrayList<>();
        for (String key : strikesCache.asMap().keySet()) {
            if (IpMatcher.matches(key, trimmed)) {
                matchedKeys.add(key);
            }
        }
        for (String key : matchedKeys) {
            strikesCache.invalidate(key);
            cleared++;
        }
        for (String key : List.copyOf(cooldownCache.asMap().keySet())) {
            if (IpMatcher.matches(key, trimmed)) {
                cooldownCache.invalidate(key);
            }
        }
        for (String key : List.copyOf(heartbeatCache.asMap().keySet())) {
            if (IpMatcher.matches(key, trimmed)) {
                heartbeatCache.invalidate(key);
            }
        }
        return cleared;
    }

    public String buildNginxDenyConfContent() {
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        List<IpBanEntry> bans = users != null ? users.listIpBans() : List.of();
        Instant now = Instant.now();
        Set<String> targets = new LinkedHashSet<>();
        for (IpBanEntry ban : bans) {
            if (ban == null || isExpired(ban.expiresAt(), now)) continue;
            try {
                targets.add(IpMatcher.normalizeTarget(ban.target()));
            } catch (IllegalArgumentException ignored) {
                // Bo qua muc khong hop le de khong hong file cau hinh nginx
            }
        }
        StringBuilder sb = new StringBuilder("# Auto-generated by RapPhim Anti-DevTools\n");
        for (String target : targets) {
            sb.append("deny ").append(target).append(";\n");
        }
        return sb.toString();
    }

    public void exportNginxDenyConf() {
        Path confPath = dataDir().resolve("nginx-banned-ips.conf");
        try {
            AtomicFiles.writeString(confPath, buildNginxDenyConfContent());
        } catch (IOException ex) {
            log.warn("[anti-devtools] Khong ghi duoc {}: {}", confPath, ex.getMessage());
        }
    }

    public int activeStrikesCount() {
        strikesCache.cleanUp();
        return strikesCache.asMap().size();
    }

    public boolean isAntiDevToolsEnabled() {
        FirewallConfig cfg = currentFirewallConfig();
        return cfg == null || cfg.antiDevToolsEnabled();
    }

    public int effectiveMaxStrikes() {
        FirewallConfig cfg = currentFirewallConfig();
        if (cfg != null) {
            return clampStrikes(cfg.maxDevToolsStrikes());
        }
        return envFallbackMaxStrikes;
    }

    public boolean isWhitelisted(String ip) {
        String normIp = normalizeIpKey(ip);
        if (normIp == null) {
            return false;
        }
        for (String target : envWhitelistTargets) {
            if (IpMatcher.matches(normIp, target)) {
                return true;
            }
        }
        FirewallConfig cfg = currentFirewallConfig();
        if (cfg != null && cfg.antiDevToolsWhitelistIps() != null) {
            for (String entry : cfg.antiDevToolsWhitelistIps()) {
                if (entry == null || entry.isBlank()) continue;
                try {
                    if (IpMatcher.matches(normIp, entry.trim())) {
                        return true;
                    }
                } catch (IllegalArgumentException ignored) {
                    // Fail-safe khi cau hinh whitelist co muc sai dinh dang
                }
            }
        }
        return false;
    }

    public boolean isCrawlerUa(String ua) {
        if (ua == null || ua.isBlank()) {
            return false;
        }
        String lower = ua.toLowerCase(Locale.ROOT);
        for (String token : CRAWLER_UA_TOKENS) {
            if (lower.contains(token)) {
                return true;
            }
        }
        return false;
    }

    public boolean isAutoBanExempt(String ip, IpBanEntry ban) {
        return ban != null && "anti_devtools".equals(ban.source())
                && (isWhitelisted(ip) || ClientIpResolver.isLoopbackOrPrivateProxy(ip));
    }

    private FirewallConfig currentFirewallConfig() {
        AdminOpsService ops = adminOpsProvider != null ? adminOpsProvider.getIfAvailable() : null;
        return ops != null ? ops.getFirewallConfig() : null;
    }

    private Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    private String signToken(String normIp) {
        String payload = normIp + "|" + Instant.now().getEpochSecond();
        byte[] payloadBytes = payload.getBytes(StandardCharsets.UTF_8);
        byte[] sig = hmacSha256(payloadBytes);
        Base64.Encoder enc = Base64.getUrlEncoder().withoutPadding();
        return enc.encodeToString(payloadBytes) + "." + enc.encodeToString(sig);
    }

    private boolean verifyToken(String token, String expectedIp) {
        if (token == null || token.isBlank() || expectedIp == null) {
            return false;
        }
        int dot = token.indexOf('.');
        if (dot <= 0 || dot >= token.length() - 1) {
            return false;
        }
        try {
            Base64.Decoder dec = Base64.getUrlDecoder();
            byte[] payloadBytes = dec.decode(token.substring(0, dot));
            byte[] providedSig = dec.decode(token.substring(dot + 1));
            byte[] expectedSig = hmacSha256(payloadBytes);
            if (!MessageDigest.isEqual(expectedSig, providedSig)) {
                return false;
            }
            String payload = new String(payloadBytes, StandardCharsets.UTF_8);
            int sep = payload.lastIndexOf('|');
            if (sep <= 0) {
                return false;
            }
            String tokenIp = payload.substring(0, sep);
            long issuedSec = Long.parseLong(payload.substring(sep + 1));
            long ageSec = Instant.now().getEpochSecond() - issuedSec;
            return expectedIp.equals(tokenIp) && ageSec >= 0 && ageSec <= TOKEN_MAX_AGE_SECONDS;
        } catch (RuntimeException ex) {
            return false;
        }
    }

    private byte[] hmacSha256(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(hmacSecret, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Khong khoi tao duoc HmacSHA256.", ex);
        }
    }

    private static List<String> parseWhitelistTargets(String raw) {
        if (raw == null || raw.isBlank()) {
            return List.of();
        }
        Set<String> targets = new LinkedHashSet<>();
        for (String item : raw.split("[,;\\s]+")) {
            if (item == null || item.isBlank()) continue;
            try {
                targets.add(IpMatcher.normalizeTarget(item));
            } catch (IllegalArgumentException ignored) {
                // Bo qua muc cau hinh sai dinh dang
            }
        }
        return List.copyOf(targets);
    }

    private static String normalizeIpKey(String raw) {
        if (raw == null || raw.isBlank()) {
            return null;
        }
        InetAddress addr = IpMatcher.parseNumericIp(raw.trim());
        return addr != null ? addr.getHostAddress() : null;
    }

    private static boolean isExpired(String expiresAt, Instant now) {
        if (expiresAt == null || expiresAt.isBlank()) {
            return false;
        }
        try {
            return !now.isBefore(Instant.parse(expiresAt));
        } catch (RuntimeException ex) {
            return false;
        }
    }

    private static int clampStrikes(int value) {
        return Math.min(MAX_STRIKES, Math.max(MIN_STRIKES, value));
    }

    private static String cleanShort(String raw, int maxLen) {
        if (raw == null) return "";
        String t = raw.trim();
        return t.length() > maxLen ? t.substring(0, maxLen) : t;
    }

    public record DevToolsStatusResponse(
            int strikes,
            int maxStrikes,
            int remaining,
            boolean banned,
            String bannedUntil,
            boolean bypassed,
            boolean killSwitchOff,
            String token
    ) {}

    public record HeartbeatEntry(String ip, String userAgent, String path, Instant lastSeenAt) {}

    static final class StrikeRecord {
        private final AtomicInteger count = new AtomicInteger(0);
        private volatile String lastPath = "/";
        private volatile String lastUa = "";
        private volatile String lastSignal = "";

        int incrementAndUpdate(String path, String ua, String signal) {
            this.lastPath = cleanShort(path, 200);
            this.lastUa = cleanShort(ua, 240);
            this.lastSignal = cleanShort(signal, 80);
            return count.incrementAndGet();
        }

        int count() {
            return count.get();
        }

        String lastPath() {
            return lastPath;
        }

        String lastUa() {
            return lastUa;
        }

        String lastSignal() {
            return lastSignal;
        }
    }
}
