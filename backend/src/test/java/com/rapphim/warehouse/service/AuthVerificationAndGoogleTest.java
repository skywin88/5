package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.config.ZCloudProperties;
import com.rapphim.warehouse.exception.CaptchaVerificationException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AuthVerificationService.GoogleUserInfo;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.test.web.client.MockRestServiceServer;
import org.springframework.web.client.RestClient;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Instant;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.hamcrest.Matchers.containsString;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.content;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.method;
import static org.springframework.test.web.client.match.MockRestRequestMatchers.requestTo;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withStatus;
import static org.springframework.test.web.client.response.MockRestResponseCreators.withSuccess;

class AuthVerificationAndGoogleTest {

    private final ObjectMapper mapper = new ObjectMapper();

    private SettingsService newSettings(Path tempDir) {
        AdminProperties admin = new AdminProperties("", tempDir.resolve("custom-sources.json").toString(), null, null);
        ZCloudProperties zcloud = new ZCloudProperties(null, null, null, null, null, 0);
        TmdbProperties tmdb = new TmdbProperties(null, null, null, null, null);
        return new SettingsService(admin, zcloud, tmdb, mapper);
    }

    @Test
    @DisplayName("SettingsService giu bi mat turnstileSecretKey, chi tra public config an toan")
    void settingsNeverExposesTurnstileSecret(@TempDir Path tempDir) {
        SettingsService settings = newSettings(tempDir);
        settings.put(SettingsService.TURNSTILE_SITE_KEY, "test-site-key");
        settings.put(SettingsService.TURNSTILE_SECRET_KEY, "test-secret-value");
        settings.put(SettingsService.GOOGLE_CLIENT_ID, "test-google-client-id");

        Map<String, Object> pub = settings.publicAuthConfig();
        assertThat(pub.get("turnstileEnabled")).isEqualTo(true);
        assertThat(pub.get("turnstileSiteKey")).isEqualTo("test-site-key");
        assertThat(pub.get("googleEnabled")).isEqualTo(true);
        assertThat(pub.get("googleClientId")).isEqualTo("test-google-client-id");
        assertThat(pub.toString()).doesNotContain("test-secret-value");
        assertThat(settings.status().toString()).doesNotContain("test-secret-value");

        settings.put(SettingsService.TURNSTILE_ENABLED, "false");
        assertThat(settings.isTurnstileActive()).isFalse();
        assertThat(settings.publicAuthConfig().get("turnstileEnabled")).isEqualTo(false);
    }

    @Test
    @DisplayName("publicAuthConfig chi bat turnstileEnabled khi co du ca Site Key va Secret Key")
    void publicAuthConfigRequiresBothTurnstileKeys(@TempDir Path tempDir) {
        SettingsService settings = newSettings(tempDir);
        settings.put(SettingsService.TURNSTILE_SITE_KEY, "only-site-key");

        Map<String, Object> missingSecret = settings.publicAuthConfig();
        assertThat(missingSecret.get("turnstileEnabled")).isEqualTo(false);
        assertThat(missingSecret.get("turnstileSiteKey")).isEqualTo("");

        settings.put(SettingsService.TURNSTILE_SECRET_KEY, "now-secret-present");
        Map<String, Object> complete = settings.publicAuthConfig();
        assertThat(complete.get("turnstileEnabled")).isEqualTo(true);
        assertThat(complete.get("turnstileSiteKey")).isEqualTo("only-site-key");
    }

    @Test
    @DisplayName("Turnstile fail-closed khi thieu token, tu choi sai va chap nhan khi success=true")
    void turnstileVerificationFlow(@TempDir Path tempDir) {
        SettingsService settings = newSettings(tempDir);
        settings.put(SettingsService.TURNSTILE_SITE_KEY, "test-site-key");
        settings.put(SettingsService.TURNSTILE_SECRET_KEY, "test-secret-value");

        RestClient.Builder turnstileBuilder = RestClient.builder().baseUrl("https://challenges.cloudflare.com/turnstile/v0/siteverify");
        MockRestServiceServer server = MockRestServiceServer.bindTo(turnstileBuilder).build();
        AuthVerificationService verifier = new AuthVerificationService(
                settings, turnstileBuilder.build(), RestClient.builder().baseUrl("https://oauth2.googleapis.com/tokeninfo").build());

        assertThatThrownBy(() -> verifier.verifyTurnstile("", "1.2.3.4"))
                .isInstanceOf(CaptchaVerificationException.class)
                .extracting("code").isEqualTo("CAPTCHA_REQUIRED");

        server.expect(requestTo("https://challenges.cloudflare.com/turnstile/v0/siteverify"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().string(containsString("response=bad-tok")))
                .andRespond(withSuccess("{\"success\":false,\"error-codes\":[\"invalid-input-response\"]}", MediaType.APPLICATION_JSON));
        assertThatThrownBy(() -> verifier.verifyTurnstile("bad-tok", "1.2.3.4"))
                .isInstanceOf(CaptchaVerificationException.class)
                .extracting("code").isEqualTo("CAPTCHA_FAILED");
        server.verify();
        server.reset();

        server.expect(requestTo("https://challenges.cloudflare.com/turnstile/v0/siteverify"))
                .andExpect(method(HttpMethod.POST))
                .andExpect(content().string(containsString("response=ok-tok")))
                .andRespond(withSuccess("{\"success\":true}", MediaType.APPLICATION_JSON));
        verifier.verifyTurnstile("ok-tok", "1.2.3.4");
        server.verify();
        server.reset();

        server.expect(requestTo("https://challenges.cloudflare.com/turnstile/v0/siteverify"))
                .andRespond(withStatus(HttpStatus.BAD_GATEWAY));
        assertThatThrownBy(() -> verifier.verifyTurnstile("err-tok", "1.2.3.4"))
                .isInstanceOf(CaptchaVerificationException.class)
                .extracting("code").isEqualTo("CAPTCHA_VERIFY_ERROR");
        server.verify();
    }

    @Test
    @DisplayName("Google tokeninfo kiem tra aud/iss/exp/verified va loginWithGoogle lien ket dung email")
    void googleTokenAndLogin(@TempDir Path tempDir) {
        SettingsService settings = newSettings(tempDir);
        settings.put(SettingsService.GOOGLE_CLIENT_ID, "test-google-client-id");

        RestClient.Builder googleBuilder = RestClient.builder().baseUrl("https://oauth2.googleapis.com/tokeninfo");
        MockRestServiceServer server = MockRestServiceServer.bindTo(googleBuilder).build();
        AuthVerificationService verifier = new AuthVerificationService(
                settings, RestClient.builder().baseUrl("https://challenges.cloudflare.com/turnstile/v0/siteverify").build(), googleBuilder.build());

        long futureExp = Instant.now().plusSeconds(3600).getEpochSecond();
        server.expect(requestTo(containsString("id_token=wrong-aud")))
                .andRespond(withSuccess(
                        "{\"iss\":\"https://accounts.google.com\",\"aud\":\"other-client\",\"sub\":\"sub1\",\"email\":\"u@example.com\",\"email_verified\":\"true\",\"exp\":\"" + futureExp + "\"}",
                        MediaType.APPLICATION_JSON));
        assertThatThrownBy(() -> verifier.verifyGoogleIdToken("wrong-aud"))
                .isInstanceOf(UnauthorizedException.class);
        server.verify();
        server.reset();

        server.expect(requestTo(containsString("id_token=valid-tok")))
                .andRespond(withSuccess(
                        "{\"iss\":\"https://accounts.google.com\",\"aud\":\"test-google-client-id\",\"sub\":\"sub-123\",\"email\":\"User@Example.com\",\"email_verified\":\"true\",\"name\":\"Alex Nguyen\",\"exp\":\"" + futureExp + "\"}",
                        MediaType.APPLICATION_JSON));
        GoogleUserInfo info = verifier.verifyGoogleIdToken("valid-tok");
        assertThat(info.sub()).isEqualTo("sub-123");
        assertThat(info.email()).isEqualTo("user@example.com");
        assertThat(info.name()).isEqualTo("Alex Nguyen");
        server.verify();

        ViewerAuthService authService = new ViewerAuthService(
                new AdminProperties("", tempDir.resolve("custom-sources.json").toString(), null, null), mapper);
        var googleAuth = authService.loginWithGoogle(info, "1.2.3.4", "Mozilla/5.0 (iPhone)", "VN");
        assertThat(googleAuth.user().authProvider()).isEqualTo("google");
        assertThat(googleAuth.user().hasPassword()).isFalse();
        assertThat(googleAuth.token()).isNotBlank();

        var local = authService.register(new ViewerAuthService.RegisterInput("local@example.com", "secret12", "Local", "brand"));
        assertThat(local.user().hasPassword()).isTrue();
        var merged = authService.loginWithGoogle(
                new GoogleUserInfo("sub-999", "local@example.com", "Local"), "1.2.3.4", "Mozilla/5.0", "VN");
        assertThat(merged.user().id()).isEqualTo(local.user().id());
        assertThat(merged.user().hasPassword()).isTrue();
    }
}
