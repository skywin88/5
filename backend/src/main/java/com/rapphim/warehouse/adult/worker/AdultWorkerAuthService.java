package com.rapphim.warehouse.adult.worker;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Locale;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;

/**
 * Xac minh chu ky HMAC-SHA256 va chong phat lai (+/-300s) cho worker transcode /phim18.
 */
@Service
public class AdultWorkerAuthService {

    public static final String HEADER_TIMESTAMP = "X-Worker-Timestamp";
    public static final String HEADER_SIGNATURE = "X-Worker-Signature";
    public static final long MAX_CLOCK_SKEW_SEC = 300L;
    private static final HexFormat HEX = HexFormat.of();

    private final AdultProperties adultProperties;

    public AdultWorkerAuthService(AdultProperties adultProperties) {
        this.adultProperties = adultProperties;
    }

    public void verifyOrThrow(String timestampHeader, String signatureHeader, String rawBody) {
        String secret = adultProperties != null ? adultProperties.workerSharedSecret() : "";
        if (!hasText(secret)) {
            throw new AdultStatusException(
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "WORKER_SECRET_NOT_CONFIGURED",
                    "Chưa cấu hình WORKER_SHARED_SECRET cho máy chủ xử lý video."
            );
        }
        if (!hasText(timestampHeader) || !hasText(signatureHeader)) {
            throw new AdultStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "INVALID_WORKER_SIGNATURE",
                    "Thiếu header xác thực worker."
            );
        }

        long ts;
        try {
            ts = Long.parseLong(timestampHeader.trim());
        } catch (NumberFormatException ex) {
            throw new AdultStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "INVALID_WORKER_SIGNATURE",
                    "X-Worker-Timestamp không hợp lệ."
            );
        }

        long nowSec = Instant.now().getEpochSecond();
        if (Math.abs(nowSec - ts) > MAX_CLOCK_SKEW_SEC) {
            throw new AdultStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "WORKER_TIMESTAMP_EXPIRED",
                    "Yêu cầu worker đã quá hạn thời gian cho phép."
            );
        }

        String sigHex = signatureHeader.trim().toLowerCase(Locale.ROOT);
        if (sigHex.startsWith("sha256=")) {
            sigHex = sigHex.substring("sha256=".length());
        }
        byte[] provided;
        try {
            provided = HEX.parseHex(sigHex);
        } catch (IllegalArgumentException ex) {
            throw new AdultStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "INVALID_WORKER_SIGNATURE",
                    "Chữ ký HMAC worker không đúng định dạng."
            );
        }

        byte[] expected = hmacSha256(secret, ts + "." + (rawBody == null ? "" : rawBody));
        if (!MessageDigest.isEqual(provided, expected)) {
            throw new AdultStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "INVALID_WORKER_SIGNATURE",
                    "Chữ ký HMAC của worker không hợp lệ."
            );
        }
    }

    public static String signPayload(String secret, long timestampSec, String rawBody) {
        return HEX.formatHex(hmacSha256(secret, timestampSec + "." + (rawBody == null ? "" : rawBody)));
    }

    private static byte[] hmacSha256(String secret, String message) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
            return mac.doFinal(message.getBytes(StandardCharsets.UTF_8));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể tính HMAC-SHA256 worker: " + ex.getMessage(), ex);
        }
    }
}
