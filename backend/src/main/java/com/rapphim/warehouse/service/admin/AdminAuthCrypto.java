package com.rapphim.warehouse.service.admin;

import javax.crypto.Mac;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;
import java.util.concurrent.TimeUnit;

/**
 * Tien ich mat ma hoa cho trang quan tri: PBKDF2WithHmacSHA256 (65.536 vong),
 * kiem tra SHA-256 cu de nang cap tu dong va ky token phien HMAC-SHA256.
 */
final class AdminAuthCrypto {

    private static final int PBKDF2_ITERATIONS = 65_536;
    private static final int PBKDF2_KEY_BITS = 256;
    private static final int SALT_BYTES = 16;
    private static final String PBKDF2_PREFIX = "pbkdf2$";
    private static final String PBKDF2_ALGORITHM = "PBKDF2WithHmacSHA256";

    private final SecureRandom random = new SecureRandom();

    record PasswordCheck(boolean matched, boolean needsUpgrade) {
        static final PasswordCheck FAILED = new PasswordCheck(false, false);
    }

    record TokenClaims(String actor, String role, long expiresAtMs, String pwTag) {
        TokenClaims(String actor, String role, long expiresAtMs) {
            this(actor, role, expiresAtMs, "");
        }
    }

    String hashPassword(String plain) {
        byte[] salt = new byte[SALT_BYTES];
        random.nextBytes(salt);
        byte[] derived = pbkdf2(plain.toCharArray(), salt, PBKDF2_ITERATIONS, PBKDF2_KEY_BITS);
        return PBKDF2_PREFIX + Base64.getEncoder().encodeToString(salt)
                + "$" + Base64.getEncoder().encodeToString(derived);
    }

    PasswordCheck verifyPassword(String plain, String stored) {
        if (plain == null || stored == null || stored.isBlank()) {
            return PasswordCheck.FAILED;
        }
        if (stored.startsWith(PBKDF2_PREFIX)) {
            String rest = stored.substring(PBKDF2_PREFIX.length());
            int sep = rest.indexOf('$');
            if (sep <= 0 || sep == rest.length() - 1) {
                return PasswordCheck.FAILED;
            }
            try {
                byte[] salt = Base64.getDecoder().decode(rest.substring(0, sep));
                byte[] expected = Base64.getDecoder().decode(rest.substring(sep + 1));
                if (salt.length == 0 || expected.length == 0) {
                    return PasswordCheck.FAILED;
                }
                byte[] actual = pbkdf2(plain.toCharArray(), salt, PBKDF2_ITERATIONS, expected.length * 8);
                return MessageDigest.isEqual(actual, expected)
                        ? new PasswordCheck(true, false)
                        : PasswordCheck.FAILED;
            } catch (IllegalArgumentException ex) {
                return PasswordCheck.FAILED;
            }
        }
        // Ho tro SHA-256 cu (saltHex:sha256Hex) de nang cap tu dong len PBKDF2
        int sep = stored.indexOf(':');
        if (sep <= 0 || sep == stored.length() - 1) {
            return PasswordCheck.FAILED;
        }
        String saltHex = stored.substring(0, sep);
        String expectedHex = stored.substring(sep + 1);
        String actualHex = HexFormat.of().formatHex(sha256Bytes(saltHex + ":" + plain));
        boolean ok = MessageDigest.isEqual(
                actualHex.getBytes(StandardCharsets.UTF_8),
                expectedHex.getBytes(StandardCharsets.UTF_8));
        return ok ? new PasswordCheck(true, true) : PasswordCheck.FAILED;
    }

    String signSessionToken(byte[] hmacKey, String actor, String role, int ttlHours) {
        return signSessionToken(hmacKey, actor, role, ttlHours, "");
    }

    String signSessionToken(byte[] hmacKey, String actor, String role, int ttlHours, String pwTag) {
        long exp = System.currentTimeMillis() + TimeUnit.HOURS.toMillis(ttlHours);
        String safeTag = pwTag == null ? "" : pwTag;
        String payload = Base64.getUrlEncoder().withoutPadding().encodeToString(
                (actor + "|" + role + "|" + exp + (safeTag.isEmpty() ? "" : "|" + safeTag))
                        .getBytes(StandardCharsets.UTF_8));
        return payload + "." + hmacHex(hmacKey, payload);
    }

    String passwordFingerprint(String passwordHash) {
        if (passwordHash == null || passwordHash.isBlank()) return "";
        return HexFormat.of().formatHex(sha256Bytes(passwordHash)).substring(0, 16);
    }

    TokenClaims verifySessionToken(byte[] hmacKey, String token) {
        int dot = token.indexOf('.');
        if (dot <= 0) {
            return null;
        }
        String payloadB64 = token.substring(0, dot);
        String sig = token.substring(dot + 1);
        String expected = hmacHex(hmacKey, payloadB64);
        if (!MessageDigest.isEqual(sig.getBytes(StandardCharsets.UTF_8), expected.getBytes(StandardCharsets.UTF_8))) {
            return null;
        }
        try {
            String decoded = new String(Base64.getUrlDecoder().decode(payloadB64), StandardCharsets.UTF_8);
            String[] parts = decoded.split("\\|", 4);
            if (parts.length < 3 || parts.length > 4) {
                return null;
            }
            long exp = Long.parseLong(parts[2]);
            if (System.currentTimeMillis() > exp) {
                return null;
            }
            String pwTag = parts.length == 4 ? parts[3] : "";
            return new TokenClaims(parts[0], parts[1], exp, pwTag);
        } catch (RuntimeException ex) {
            return null;
        }
    }

    byte[] randomSecretBytes(int size) {
        byte[] key = new byte[size];
        random.nextBytes(key);
        return key;
    }

    static byte[] decodeSecretKey(String base64) {
        if (base64 == null || base64.isBlank()) {
            return null;
        }
        try {
            byte[] decoded = Base64.getDecoder().decode(base64.trim());
            return decoded.length >= 16 ? decoded : null;
        } catch (IllegalArgumentException ex) {
            return null;
        }
    }

    static byte[] sha256Bytes(String value) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));
        } catch (NoSuchAlgorithmException ex) {
            throw new IllegalStateException(ex);
        }
    }

    private static byte[] pbkdf2(char[] password, byte[] salt, int iterations, int keyBits) {
        PBEKeySpec spec = new PBEKeySpec(password, salt, iterations, keyBits);
        try {
            SecretKeyFactory factory = SecretKeyFactory.getInstance(PBKDF2_ALGORITHM);
            return factory.generateSecret(spec).getEncoded();
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể băm mật khẩu quản trị.", ex);
        } finally {
            spec.clearPassword();
        }
    }

    private static String hmacHex(byte[] hmacKey, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(hmacKey, "HmacSHA256"));
            return HexFormat.of().formatHex(mac.doFinal(data.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException ex) {
            throw new IllegalStateException("Không thể ký phiên quản trị.", ex);
        }
    }
}
