package com.rapphim.warehouse.adult.gate;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.config.AdminProperties;
import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.sql.Date;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.HexFormat;
import java.util.List;

/**
 * Cap va xac minh token cong 18+ (HMAC-SHA256), bam IP truoc khi ghi nhat ky
 * vao {@code adult_gate_log} hoac bo nho dem vong tron khi chua bat PostgreSQL.
 */
@Service
public class AdultGateService {

    private static final Logger log = LoggerFactory.getLogger(AdultGateService.class);

    public static final String GATE_HEADER = "X-Adult-Gate";
    public static final String GATE_COOKIE = "rapphim_adult_gate";
    private static final int MAX_RING_BUFFER_SIZE = 500;
    private static final HexFormat HEX = HexFormat.of();

    private final byte[] hmacKey;
    private final ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider;
    private final ArrayDeque<GateLogEntry> gateLogs = new ArrayDeque<>(MAX_RING_BUFFER_SIZE);
    private final Object logLock = new Object();

    public AdultGateService(AdultProperties adultProperties, AdminProperties adminProperties) {
        this(adultProperties, adminProperties, null);
    }

    @Autowired
    public AdultGateService(
            AdultProperties adultProperties,
            AdminProperties adminProperties,
            @Qualifier("adultNamedJdbc") ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider
    ) {
        this.adultJdbcProvider = adultJdbcProvider;
        this.hmacKey = resolveGateHmacKey(adultProperties, adminProperties);
    }

    public record GateLogEntry(
            String userId,
            String ipHash,
            String userAgent,
            String action,
            Instant createdAt
    ) {}

    /** Phat hanh token cong 18+ dang {@code v1.{base64UrlUserId}.{expEpochSec}.{hmacHex}}. */
    public String mintGateToken(String userId, int ttlDays) {
        if (userId == null || userId.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã người dùng để cấp token cổng 18+.");
        }
        int clampedDays = Math.max(1, Math.min(365, ttlDays));
        String userB64 = Base64.getUrlEncoder().withoutPadding()
                .encodeToString(userId.trim().getBytes(StandardCharsets.UTF_8));
        long expEpochSec = Instant.now().plusSeconds((long) clampedDays * 86_400L).getEpochSecond();
        String payload = "v1." + userB64 + "." + expEpochSec;
        String hmacHex = HEX.formatHex(hmacSha256(payload.getBytes(StandardCharsets.UTF_8)));
        return payload + "." + hmacHex;
    }

    /** Xac minh token cong 18+ khop chu ky HMAC, con han va dung userId mong doi. */
    public boolean verifyGateToken(String token, String expectedUserId) {
        if (token == null || token.isBlank() || expectedUserId == null || expectedUserId.isBlank()) {
            return false;
        }
        String[] parts = token.trim().split("\\.", -1);
        if (parts.length != 4 || !"v1".equals(parts[0]) || parts[3].length() != 64) {
            return false;
        }

        long expEpochSec;
        try {
            expEpochSec = Long.parseLong(parts[2]);
        } catch (NumberFormatException ex) {
            return false;
        }
        if (Instant.now().getEpochSecond() > expEpochSec) {
            return false;
        }

        String decodedUserId;
        byte[] providedSig;
        try {
            decodedUserId = new String(Base64.getUrlDecoder().decode(parts[1]), StandardCharsets.UTF_8);
            providedSig = HEX.parseHex(parts[3]);
        } catch (IllegalArgumentException ex) {
            return false;
        }

        if (!expectedUserId.equals(decodedUserId)) {
            return false;
        }

        String payload = parts[0] + "." + parts[1] + "." + parts[2];
        byte[] expectedSig = hmacSha256(payload.getBytes(StandardCharsets.UTF_8));
        return MessageDigest.isEqual(providedSig, expectedSig);
    }

    /** Doc token cong 18+ tu header X-Adult-Gate hoac cookie rapphim_adult_gate. */
    public String extractGateToken(HttpServletRequest request) {
        if (request == null) {
            return null;
        }
        String header = request.getHeader(GATE_HEADER);
        if (header != null && !header.isBlank()) {
            return header.trim();
        }
        Cookie[] cookies = request.getCookies();
        if (cookies != null) {
            for (Cookie cookie : cookies) {
                if (cookie != null && GATE_COOKIE.equals(cookie.getName())
                        && cookie.getValue() != null && !cookie.getValue().isBlank()) {
                    return cookie.getValue().trim();
                }
            }
        }
        return null;
    }

    /**
     * Ghi nhan hanh dong xac nhan / thoat cong 18+.
     * Luon bam IP bang SHA-256 kem khoa bi mat truoc khi luu, tuyet doi khong luu IP tho.
     */
    public void recordGateAction(String userId, String clientIp, String userAgent, String action) {
        String ipHash = hashIpWithGateKey(clientIp);
        String cleanUa = truncate(userAgent, 255, "");
        String cleanAction = truncate(action, 32, "unknown");

        NamedParameterJdbcTemplate jdbc = adultJdbcProvider != null ? adultJdbcProvider.getIfAvailable() : null;
        if (jdbc != null) {
            try {
                jdbc.update("""
                        INSERT INTO adult_gate_log (user_id, ip_hash, country_code, user_agent, action)
                        VALUES (:userId, :ipHash, :countryCode, :userAgent, :action)
                        """,
                        new MapSqlParameterSource()
                                .addValue("userId", userId)
                                .addValue("ipHash", ipHash)
                                .addValue("countryCode", "")
                                .addValue("userAgent", cleanUa)
                                .addValue("action", cleanAction));
                return;
            } catch (Exception ex) {
                log.warn("[adult-gate] Ghi adult_gate_log tam loi, luu bo nho dem: {}", ex.getMessage());
            }
        }

        GateLogEntry entry = new GateLogEntry(userId, ipHash, cleanUa, cleanAction, Instant.now());
        synchronized (logLock) {
            if (gateLogs.size() >= MAX_RING_BUFFER_SIZE) {
                gateLogs.removeFirst();
            }
            gateLogs.addLast(entry);
        }
    }

    /** Tra ve ban sao nhat ky cong 18+ trong bo nho dem (dung cho kiem thu/quan sat). */
    public List<GateLogEntry> recentGateLogs() {
        synchronized (logLock) {
            return List.copyOf(gateLogs);
        }
    }

    /** Dong bo ngay sinh va xac nhan 18+ vao bang adult_user_profile khi PostgreSQL san sang. */
    public void syncAdultUserProfile(String userId, String displayName, String dob) {
        NamedParameterJdbcTemplate jdbc = adultJdbcProvider != null ? adultJdbcProvider.getIfAvailable() : null;
        syncAdultUserProfile(jdbc, userId, displayName, dob);
    }

    /** Helper tinh dong bo bang adult_user_profile khi co NamedParameterJdbcTemplate. */
    public static void syncAdultUserProfile(NamedParameterJdbcTemplate jdbc,
                                            String userId,
                                            String displayName,
                                            String dob) {
        if (jdbc == null || userId == null || userId.isBlank() || dob == null || dob.isBlank()) {
            return;
        }
        try {
            Date sqlDob = Date.valueOf(dob.trim());
            String cleanName = truncate(displayName, 80, null);
            jdbc.update("""
                    INSERT INTO adult_user_profile (user_id, display_name, dob, adult_confirmed_at, updated_at)
                    VALUES (:userId, :displayName, :dob, NOW(), NOW())
                    ON CONFLICT (user_id) DO UPDATE
                    SET display_name = COALESCE(EXCLUDED.display_name, adult_user_profile.display_name),
                        dob = EXCLUDED.dob,
                        adult_confirmed_at = COALESCE(adult_user_profile.adult_confirmed_at, NOW()),
                        updated_at = NOW()
                    """,
                    new MapSqlParameterSource()
                            .addValue("userId", userId)
                            .addValue("displayName", cleanName)
                            .addValue("dob", sqlDob));
        } catch (Exception ex) {
            log.warn("[adult-gate] Dong bo adult_user_profile tam loi: {}", ex.getMessage());
        }
    }

    private String hashIpWithGateKey(String rawIp) {
        String normalized = (rawIp == null || rawIp.isBlank()) ? "local" : rawIp.trim();
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update(hmacKey);
            md.update((byte) ':');
            md.update(normalized.getBytes(StandardCharsets.UTF_8));
            return HEX.formatHex(md.digest());
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private byte[] hmacSha256(byte[] data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(hmacKey, "HmacSHA256"));
            return mac.doFinal(data);
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể ký token cổng 18+.", ex);
        }
    }

    private static byte[] resolveGateHmacKey(AdultProperties adultProperties, AdminProperties adminProperties) {
        if (adultProperties != null && !adultProperties.gateSecret().isBlank()) {
            return sha256Bytes("rapphim-adult-gate:" + adultProperties.gateSecret());
        }
        if (adminProperties != null && adminProperties.isConfigured()) {
            log.warn("[adult-gate] Chua dat ADULT_GATE_SECRET, tam dung khoa dan xuat tu RAPPHIM_ADMIN_TOKEN.");
            return sha256Bytes("rapphim-adult-gate-fallback:" + adminProperties.token());
        }
        log.warn("[adult-gate] Chua dat ADULT_GATE_SECRET va RAPPHIM_ADMIN_TOKEN, sinh khoa HMAC tam thoi trong bo nho.");
        byte[] randomKey = new byte[32];
        new SecureRandom().nextBytes(randomKey);
        return randomKey;
    }

    private static byte[] sha256Bytes(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static String truncate(String raw, int maxLen, String fallback) {
        if (raw == null || raw.isBlank()) {
            return fallback;
        }
        String trimmed = raw.trim();
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }
}
