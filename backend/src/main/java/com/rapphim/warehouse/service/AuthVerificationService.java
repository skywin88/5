package com.rapphim.warehouse.service;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.exception.CaptchaVerificationException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;

import java.time.Instant;
import java.util.List;

/**
 * Xac minh token Cloudflare Turnstile va ID Token cua Google Identity Services phia may chu.
 */
@Service
public class AuthVerificationService {

    private static final Logger log = LoggerFactory.getLogger(AuthVerificationService.class);
    private static final String TURNSTILE_VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
    private static final String GOOGLE_TOKENINFO_URL = "https://oauth2.googleapis.com/tokeninfo";

    private final SettingsService settings;
    private final RestClient turnstileClient;
    private final RestClient googleClient;

    @Autowired
    public AuthVerificationService(SettingsService settings) {
        this(settings, buildDefaultClient(TURNSTILE_VERIFY_URL), buildDefaultClient(GOOGLE_TOKENINFO_URL));
    }

    AuthVerificationService(SettingsService settings, RestClient turnstileClient, RestClient googleClient) {
        this.settings = settings;
        this.turnstileClient = turnstileClient;
        this.googleClient = googleClient;
    }

    private static RestClient buildDefaultClient(String baseUrl) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(4_000);
        factory.setReadTimeout(6_000);
        return RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    /** Xac minh Cloudflare Turnstile khi dang bat va da du Site/Secret Key. */
    public void verifyTurnstile(String token, String remoteIp) {
        if (!settings.isTurnstileActive()) {
            return;
        }
        String secret = settings.turnstileSecretKey();
        if (secret == null || secret.isBlank()) {
            return;
        }
        if (token == null || token.isBlank()) {
            throw new CaptchaVerificationException(
                    "CAPTCHA_REQUIRED",
                    "Vui lòng xác minh Cloudflare CAPTCHA trước khi tiếp tục.",
                    HttpStatus.BAD_REQUEST);
        }

        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("secret", secret);
        form.add("response", token.trim());
        if (remoteIp != null && !remoteIp.isBlank() && !"local".equalsIgnoreCase(remoteIp.trim())) {
            form.add("remoteip", remoteIp.trim());
        }

        TurnstileVerifyResponse response;
        try {
            response = turnstileClient.post()
                    .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                    .body(form)
                    .retrieve()
                    .body(TurnstileVerifyResponse.class);
        } catch (RestClientException ex) {
            log.warn("[auth] Loi ket noi Cloudflare Turnstile: {}", ex.getMessage());
            throw new CaptchaVerificationException(
                    "CAPTCHA_VERIFY_ERROR",
                    "Không kết nối được máy chủ xác minh Cloudflare CAPTCHA.",
                    HttpStatus.BAD_GATEWAY);
        }

        if (response == null || !response.success()) {
            log.debug("[auth] Turnstile tu choi token, ma loi={}", response != null ? response.errorCodes() : List.of());
            throw new CaptchaVerificationException(
                    "CAPTCHA_FAILED",
                    "Xác minh Cloudflare CAPTCHA thất bại hoặc đã hết hạn, vui lòng thử lại.",
                    HttpStatus.FORBIDDEN);
        }
    }

    /** Xac minh Google ID Token (credential tu Google Identity Services) qua endpoint tokeninfo. */
    public GoogleUserInfo verifyGoogleIdToken(String idToken) {
        String clientId = settings.googleClientId();
        if (clientId == null || clientId.isBlank()) {
            throw new IllegalStateException("Đăng nhập Google chưa được cấu hình trên máy chủ.");
        }
        if (idToken == null || idToken.isBlank()) {
            throw new UnauthorizedException("Thiếu mã xác thực từ Google.");
        }

        GoogleTokenInfo info;
        try {
            info = googleClient.get()
                    .uri(b -> b.queryParam("id_token", idToken.trim()).build())
                    .retrieve()
                    .body(GoogleTokenInfo.class);
        } catch (RestClientException ex) {
            log.warn("[auth] Loi xac minh Google token: {}", ex.getMessage());
            throw new UnauthorizedException("Mã xác thực Google không hợp lệ hoặc đã hết hạn.");
        }

        if (info == null || !clientId.equals(info.aud())) {
            throw new UnauthorizedException("Mã Google không khớp Client ID của hệ thống.");
        }
        if (!"accounts.google.com".equals(info.iss()) && !"https://accounts.google.com".equals(info.iss())) {
            throw new UnauthorizedException("Nguồn phát hành Google token không hợp lệ.");
        }
        if (!"true".equalsIgnoreCase(info.emailVerified())) {
            throw new UnauthorizedException("Email Google chưa được xác minh.");
        }
        if (info.sub() == null || info.sub().isBlank() || info.email() == null || info.email().isBlank()) {
            throw new UnauthorizedException("Google không trả về đủ thông tin tài khoản.");
        }
        long expSec = parseEpochSec(info.exp());
        if (expSec <= Instant.now().getEpochSecond()) {
            throw new UnauthorizedException("Phiên xác thực Google đã hết hạn, vui lòng thử lại.");
        }

        String displayName = (info.name() != null && !info.name().isBlank())
                ? info.name().trim()
                : info.email().split("@", 2)[0];
        return new GoogleUserInfo(info.sub().trim(), info.email().trim().toLowerCase(), displayName);
    }

    private static long parseEpochSec(String raw) {
        if (raw == null || raw.isBlank()) {
            return 0L;
        }
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException ex) {
            return 0L;
        }
    }

    public record GoogleUserInfo(String sub, String email, String name) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    record TurnstileVerifyResponse(
            boolean success,
            @JsonProperty("error-codes") List<String> errorCodes
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    record GoogleTokenInfo(
            String iss,
            String aud,
            String sub,
            String email,
            @JsonProperty("email_verified") String emailVerified,
            String name,
            String exp
    ) {}
}
