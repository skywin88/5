package com.rapphim.warehouse.adult.tv;

import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.AuthResult;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Quan ly phien dang nhap TV bang ma QR (chi dung 1 lan, thoi han 5 phut, kem verifier chong do ma).
 */
@Service
public class TvDeviceLoginService {

    private static final int CODE_LENGTH = 8;
    private static final String CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
    private static final long SESSION_TTL_MS = 5 * 60_000L;
    private static final int MAX_ACTIVE_SESSIONS = 2_000;

    private final ViewerAuthService viewerAuthService;
    private final SecureRandom random = new SecureRandom();
    private final ConcurrentHashMap<String, TvQrSession> sessions = new ConcurrentHashMap<>();

    public TvDeviceLoginService(ViewerAuthService viewerAuthService) {
        this.viewerAuthService = viewerAuthService;
    }

    public record TvQrCreateView(
            String code,
            String secretVerifier,
            String confirmPath,
            String expiresAt,
            int ttlSeconds
    ) {}

    public record TvQrStatusView(
            String status,
            AuthResult auth
    ) {}

    public record TvQrConfirmView(
            boolean approved,
            String code
    ) {}

    private static final class TvQrSession {
        final String code;
        final String verifier;
        final long expiresAtMs;
        volatile AuthResult approvedAuth;
        volatile boolean consumed;

        TvQrSession(String code, String verifier, long expiresAtMs) {
            this.code = code;
            this.verifier = verifier;
            this.expiresAtMs = expiresAtMs;
        }
    }

    public TvQrCreateView createSession() {
        long now = System.currentTimeMillis();
        evictExpired(now);
        if (sessions.size() >= MAX_ACTIVE_SESSIONS) {
            throw new AdultStatusException(
                    HttpStatus.TOO_MANY_REQUESTS,
                    "TV_QR_CAPACITY",
                    "Hệ thống tạo mã QR TV đang quá tải, vui lòng thử lại sau."
            );
        }

        for (int attempt = 0; attempt < 16; attempt++) {
            String candidate = randomCode();
            String verifier = randomVerifier();
            long expiresAtMs = now + SESSION_TTL_MS;
            TvQrSession created = new TvQrSession(candidate, verifier, expiresAtMs);
            if (sessions.putIfAbsent(candidate, created) == null) {
                return new TvQrCreateView(
                        candidate,
                        verifier,
                        "/tv-confirm?code=" + candidate,
                        Instant.ofEpochMilli(expiresAtMs).toString(),
                        (int) (SESSION_TTL_MS / 1000L)
                );
            }
        }
        throw new IllegalStateException("Không khởi tạo được mã QR TV.");
    }

    public TvQrStatusView checkStatus(String rawCode, String rawVerifier) {
        String code = normalizeCode(rawCode);
        String verifier = rawVerifier == null ? "" : rawVerifier.trim();
        TvQrSession session = sessions.get(code);
        long now = System.currentTimeMillis();
        if (session == null || now > session.expiresAtMs) {
            sessions.remove(code);
            return new TvQrStatusView("expired", null);
        }
        if (verifier.isEmpty() || !constantTimeEquals(session.verifier, verifier)) {
            throw new AdultStatusException(
                    HttpStatus.FORBIDDEN,
                    "INVALID_TV_VERIFIER",
                    "Mã xác thực thiết bị TV không hợp lệ."
            );
        }
        synchronized (session) {
            if (session.consumed) {
                sessions.remove(code);
                return new TvQrStatusView("expired", null);
            }
            if (session.approvedAuth != null) {
                AuthResult result = session.approvedAuth;
                session.consumed = true;
                session.approvedAuth = null;
                sessions.remove(code);
                return new TvQrStatusView("approved", result);
            }
            return new TvQrStatusView("pending", null);
        }
    }

    public TvQrConfirmView confirmSession(String viewerToken, String rawCode, String clientIp, String userAgent) {
        String userId = viewerAuthService.resolveRegisteredUserId(viewerToken);
        if (userId == null) {
            throw new AdultStatusException(
                    HttpStatus.UNAUTHORIZED,
                    "UNAUTHORIZED",
                    "Vui lòng đăng nhập tài khoản thành viên trước khi xác nhận TV."
            );
        }
        String code = normalizeCode(rawCode);
        TvQrSession session = sessions.get(code);
        long now = System.currentTimeMillis();
        if (session == null || now > session.expiresAtMs) {
            sessions.remove(code);
            throw new AdultStatusException(
                    HttpStatus.NOT_FOUND,
                    "TV_QR_EXPIRED",
                    "Mã đăng nhập TV không tồn tại hoặc đã hết hạn."
            );
        }
        AuthResult authResult = viewerAuthService.issueSessionForUserId(userId, clientIp, userAgent);
        synchronized (session) {
            if (session.consumed || System.currentTimeMillis() > session.expiresAtMs) {
                sessions.remove(code);
                throw new AdultStatusException(
                        HttpStatus.CONFLICT,
                        "TV_QR_ALREADY_USED",
                        "Mã đăng nhập TV đã được sử dụng hoặc hết hạn."
                );
            }
            session.approvedAuth = authResult;
        }
        return new TvQrConfirmView(true, code);
    }

    private void evictExpired(long now) {
        Iterator<Map.Entry<String, TvQrSession>> it = sessions.entrySet().iterator();
        while (it.hasNext()) {
            TvQrSession s = it.next().getValue();
            if (s == null || s.consumed || now > s.expiresAtMs) {
                it.remove();
            }
        }
    }

    private String randomCode() {
        StringBuilder sb = new StringBuilder(CODE_LENGTH);
        for (int i = 0; i < CODE_LENGTH; i++) {
            sb.append(CODE_ALPHABET.charAt(random.nextInt(CODE_ALPHABET.length())));
        }
        return sb.toString();
    }

    private String randomVerifier() {
        byte[] bytes = new byte[24];
        random.nextBytes(bytes);
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    private static String normalizeCode(String raw) {
        if (raw == null) return "";
        return raw.trim().toUpperCase();
    }

    private static boolean constantTimeEquals(String a, String b) {
        return MessageDigest.isEqual(
                a.getBytes(StandardCharsets.UTF_8),
                b.getBytes(StandardCharsets.UTF_8)
        );
    }
}
