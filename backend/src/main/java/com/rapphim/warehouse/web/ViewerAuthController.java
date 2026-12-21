package com.rapphim.warehouse.web;

import com.rapphim.warehouse.adult.gate.AdultGateService;
import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AuthVerificationService;
import com.rapphim.warehouse.service.AuthVerificationService.GoogleUserInfo;
import com.rapphim.warehouse.service.SettingsService;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.AuthResult;
import com.rapphim.warehouse.service.ViewerAuthService.EmailExistsException;
import com.rapphim.warehouse.service.ViewerAuthService.ForgotPasswordDisabledException;
import com.rapphim.warehouse.service.ViewerAuthService.LoginInput;
import com.rapphim.warehouse.service.ViewerAuthService.ProfileUpdateInput;
import com.rapphim.warehouse.service.ViewerAuthService.RateLimitException;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.ViewerAuthService.SmtpUnavailableException;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import com.rapphim.warehouse.service.admin.AdminAnalyticsService;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.RedeemGiftcodeInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.RedeemResult;
import com.rapphim.warehouse.service.admin.AdminMonetizationService;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBlockedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PulseInput;
import com.rapphim.warehouse.service.admin.AdminUsersModels.PulseResponse;
import com.rapphim.warehouse.service.admin.AdminUsersModels.SupportTicket;
import com.rapphim.warehouse.service.admin.AdminUsersModels.ViewerBannedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.ViewerSupportInput;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.admin.ClientMetaParser;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaAnalysis;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaRules;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.RecommendationInput;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.RecommendationView;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * REST API cho tai khoan nguoi xem, dong bo thu vien, Pulse va ho tro truc tuyen.
 */
@RestController
@RequestMapping("/api/v1/auth")
@Tag(name = "Nguoi xem", description = "Dang ky, dang nhap, ho so, pulse va dong bo thu vien ca nhan")
public class ViewerAuthController {

    private final ViewerAuthService viewerAuthService;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final ObjectProvider<AdminAnalyticsService> analyticsProvider;
    private final ObjectProvider<AdminMonetizationService> monetizationProvider;
    private final ObjectProvider<SettingsService> settingsProvider;
    private final ObjectProvider<AuthVerificationService> verificationProvider;
    private final ObjectProvider<AdminOpsService> adminOpsProvider;
    private final ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider;

    public ViewerAuthController(ViewerAuthService viewerAuthService,
                                ObjectProvider<AdminUsersService> adminUsersProvider,
                                ObjectProvider<AdminStateService> adminStateProvider) {
        this(viewerAuthService, adminUsersProvider, adminStateProvider, null, null, null, null, null, null);
    }

    public ViewerAuthController(ViewerAuthService viewerAuthService,
                                ObjectProvider<AdminUsersService> adminUsersProvider,
                                ObjectProvider<AdminStateService> adminStateProvider,
                                ObjectProvider<AdminAnalyticsService> analyticsProvider,
                                ObjectProvider<AdminMonetizationService> monetizationProvider,
                                ObjectProvider<SettingsService> settingsProvider,
                                ObjectProvider<AuthVerificationService> verificationProvider) {
        this(viewerAuthService, adminUsersProvider, adminStateProvider,
                analyticsProvider, monetizationProvider, settingsProvider, verificationProvider, null, null);
    }

    public ViewerAuthController(ViewerAuthService viewerAuthService,
                                ObjectProvider<AdminUsersService> adminUsersProvider,
                                ObjectProvider<AdminStateService> adminStateProvider,
                                ObjectProvider<AdminAnalyticsService> analyticsProvider,
                                ObjectProvider<AdminMonetizationService> monetizationProvider,
                                ObjectProvider<SettingsService> settingsProvider,
                                ObjectProvider<AuthVerificationService> verificationProvider,
                                ObjectProvider<AdminOpsService> adminOpsProvider) {
        this(viewerAuthService, adminUsersProvider, adminStateProvider,
                analyticsProvider, monetizationProvider, settingsProvider, verificationProvider, adminOpsProvider, null);
    }

    @Autowired
    public ViewerAuthController(ViewerAuthService viewerAuthService,
                                ObjectProvider<AdminUsersService> adminUsersProvider,
                                ObjectProvider<AdminStateService> adminStateProvider,
                                ObjectProvider<AdminAnalyticsService> analyticsProvider,
                                ObjectProvider<AdminMonetizationService> monetizationProvider,
                                ObjectProvider<SettingsService> settingsProvider,
                                ObjectProvider<AuthVerificationService> verificationProvider,
                                ObjectProvider<AdminOpsService> adminOpsProvider,
                                @Qualifier("adultNamedJdbc") ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider) {
        this.viewerAuthService = viewerAuthService;
        this.adminUsersProvider = adminUsersProvider;
        this.adminStateProvider = adminStateProvider;
        this.analyticsProvider = analyticsProvider;
        this.monetizationProvider = monetizationProvider;
        this.settingsProvider = settingsProvider;
        this.verificationProvider = verificationProvider;
        this.adminOpsProvider = adminOpsProvider;
        this.adultJdbcProvider = adultJdbcProvider;
    }

    @ExceptionHandler(EmailExistsException.class)
    public ResponseEntity<ApiError> handleEmailExists(EmailExistsException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.CONFLICT)
                .body(ApiError.of(409, "EMAIL_EXISTS", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(RateLimitException.class)
    public ResponseEntity<ApiError> handleRateLimit(RateLimitException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, "TOO_MANY_ATTEMPTS", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(IpBlockedException.class)
    public ResponseEntity<ApiError> handleIpBlocked(IpBlockedException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "IP_BLOCKED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(ViewerBannedException.class)
    public ResponseEntity<ApiError> handleViewerBanned(ViewerBannedException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "ACCOUNT_BANNED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(ForgotPasswordDisabledException.class)
    public ResponseEntity<ApiError> handleForgotPasswordDisabled(ForgotPasswordDisabledException ex,
                                                                 HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "FORGOT_PASSWORD_DISABLED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(SmtpUnavailableException.class)
    public ResponseEntity<ApiError> handleSmtpUnavailable(SmtpUnavailableException ex,
                                                          HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(ApiError.of(503, "SMTP_NOT_CONFIGURED", ex.getMessage(), request.getRequestURI()));
    }

    @GetMapping("/config")
    @Operation(summary = "Cau hinh Turnstile CAPTCHA, Google Login & Quen mat khau cong khai (khong kem secret)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> publicConfig() {
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        Map<String, Object> config = new LinkedHashMap<>();
        if (settings != null) {
            config.putAll(settings.publicAuthConfig());
        } else {
            config.put("turnstileEnabled", false);
            config.put("turnstileSiteKey", "");
            config.put("googleEnabled", false);
            config.put("googleClientId", "");
        }
        AdminOpsService ops = adminOpsProvider != null ? adminOpsProvider.getIfAvailable() : null;
        config.put("forgotPasswordEnabled", ops == null || ops.isForgotPasswordEnabled());
        config.put("forgotPasswordSmtpReady", ops != null && ops.isSmtpConfiguredAndEnabled());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(config));
    }

    @GetMapping("/recommendations")
    @Operation(summary = "De xuat the loai & tinh cach xem phim cho nguoi dung hoac Khach")
    public ResponseEntity<ApiResponse<RecommendationView>> recommendations(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            HttpServletRequest request) {
        String userId = (token != null && !token.isBlank()) ? viewerAuthService.resolveUserIdIfValid(token) : null;
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        RecommendationView view = users != null
                ? users.recommendForViewer(userId, request.getHeader("User-Agent"))
                : new RecommendationView(
                        PersonaRules.defaults().desktopDefaultGenres(),
                        List.of(),
                        "Hợp Phim bộ & Tình cảm · Đa thiết bị",
                        "device_rule",
                        "",
                        "Other");
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(view));
    }

    @PostMapping("/recommendations")
    @Operation(summary = "De xuat the loai & tinh cach xem phim cho Khach hoac nguoi dung tu tin hieu trinh duyet")
    public ResponseEntity<ApiResponse<RecommendationView>> recommendationsFromSignals(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody(required = false) RecommendationInput body,
            HttpServletRequest request) {
        String userId = (token != null && !token.isBlank()) ? viewerAuthService.resolveUserIdIfValid(token) : null;
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        RecommendationView view;
        if (users != null) {
            view = users.recommendForViewer(userId, request.getHeader("User-Agent"), body);
        } else {
            PersonaRules defaults = PersonaRules.defaults();
            String deviceLabel = ClientMetaParser.parse(null, request.getHeader("User-Agent"), null).device();
            PersonaAnalysis analysis = PersonaAnalyzer.analyze(
                    List.of(),
                    "",
                    PersonaAnalyzer.mergeSignals(ViewerLibrary.empty(), body),
                    deviceLabel,
                    defaults,
                    PersonaAnalyzer.currentLocalHour()
            );
            view = new RecommendationView(
                    analysis.effectiveGenres(),
                    analysis.inferredGenres(),
                    analysis.personalityLabel(),
                    analysis.source(),
                    defaults.customBannerNote(),
                    analysis.deviceCategory()
            );
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(view));
    }

    @PostMapping("/register")
    @Operation(summary = "Dang ky tai khoan nguoi xem moi")
    public ResponseEntity<ApiResponse<AuthResult>> register(
            @RequestBody RegisterRequest body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        assertIpAllowed(request);
        verifyTurnstile(body != null ? body.turnstileToken() : null, ip);
        RegisterInput input = body == null ? null : new RegisterInput(
                body.email(), body.password(), body.confirmPassword(), body.name(), body.color(), body.dob());
        AuthResult registered = viewerAuthService.register(
                input, ip, request.getHeader("User-Agent"), request.getHeader("CF-IPCountry"));
        if (registered.user().adultVerified()) {
            NamedParameterJdbcTemplate adultJdbc = adultJdbcProvider != null ? adultJdbcProvider.getIfAvailable() : null;
            AdultGateService.syncAdultUserProfile(
                    adultJdbc, registered.user().id(), registered.user().name(), registered.user().dob());
        }
        return ResponseEntity.ok(ApiResponse.ok(registered));
    }

    @PostMapping("/login")
    @Operation(summary = "Dang nhap tai khoan nguoi xem")
    public ResponseEntity<ApiResponse<AuthResult>> login(
            @RequestBody LoginRequest body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        assertIpAllowed(request);
        verifyTurnstile(body != null ? body.turnstileToken() : null, ip);
        LoginInput input = body == null ? null : new LoginInput(body.email(), body.password());
        return ResponseEntity.ok(ApiResponse.ok(viewerAuthService.login(
                input, ip, request.getHeader("User-Agent"), request.getHeader("CF-IPCountry"))));
    }

    @PostMapping("/google")
    @Operation(summary = "Dang nhap / dang ky bang Google Identity Services ID Token")
    public ResponseEntity<ApiResponse<AuthResult>> loginWithGoogle(
            @RequestBody GoogleLoginRequest body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        assertIpAllowed(request);
        verifyTurnstile(body != null ? body.turnstileToken() : null, ip);
        AuthVerificationService verifier = verificationProvider != null ? verificationProvider.getIfAvailable() : null;
        if (verifier == null) {
            throw new IllegalStateException("Dịch vụ xác minh Google chưa sẵn sàng.");
        }
        GoogleUserInfo info = verifier.verifyGoogleIdToken(body != null ? body.credential() : null);
        return ResponseEntity.ok(ApiResponse.ok(viewerAuthService.loginWithGoogle(
                info, ip, request.getHeader("User-Agent"), request.getHeader("CF-IPCountry"))));
    }

    @PostMapping("/guest-verify")
    @Operation(summary = "Xac minh Cloudflare CAPTCHA cho phien Khach")
    public ResponseEntity<ApiResponse<Map<String, Boolean>>> guestVerify(
            @RequestBody(required = false) GuestVerifyRequest body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        assertIpAllowed(request);
        verifyTurnstile(body != null ? body.turnstileToken() : null, ip);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("verified", true)));
    }

    @PostMapping("/forgot-password")
    @Operation(summary = "Gui ma OTP khoi phuc mat khau qua SMTP quan tri")
    public ResponseEntity<ApiResponse<Map<String, Object>>> forgotPassword(
            @RequestBody(required = false) ForgotPasswordRequest body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        assertIpAllowed(request);
        verifyTurnstile(body != null ? body.turnstileToken() : null, ip);
        viewerAuthService.requestPasswordReset(body != null ? body.email() : null, ip);
        return ResponseEntity.ok(ApiResponse.ok(Map.of(
                "sent", true,
                "message", "Mã OTP khôi phục đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư (kể cả mục Spam).",
                "expiresInSeconds", 600
        )));
    }

    @PostMapping("/reset-password")
    @Operation(summary = "Xac minh ma OTP va dat lai mat khau moi")
    public ResponseEntity<ApiResponse<Map<String, Object>>> resetPassword(
            @RequestBody(required = false) ResetPasswordRequest body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        assertIpAllowed(request);
        viewerAuthService.resetPasswordWithOtp(
                body != null ? body.email() : null,
                body != null ? body.otp() : null,
                body != null ? body.newPassword() : null,
                body != null ? body.confirmPassword() : null,
                ip
        );
        return ResponseEntity.ok(ApiResponse.ok(Map.of(
                "reset", true,
                "message", "Đặt lại mật khẩu thành công. Vui lòng đăng nhập lại bằng mật khẩu mới."
        )));
    }

    private void verifyTurnstile(String token, String ip) {
        AuthVerificationService verifier = verificationProvider != null ? verificationProvider.getIfAvailable() : null;
        if (verifier != null) {
            verifier.verifyTurnstile(token, ip);
        }
    }

    public record RegisterRequest(
            String email,
            String password,
            String confirmPassword,
            String name,
            String color,
            String turnstileToken,
            String dob
    ) {
        public RegisterRequest(String email, String password, String name, String color, String turnstileToken) {
            this(email, password, null, name, color, turnstileToken, null);
        }

        public RegisterRequest(String email, String password, String confirmPassword, String name, String color, String turnstileToken) {
            this(email, password, confirmPassword, name, color, turnstileToken, null);
        }
    }
    public record AdultAgeRequest(String dob, Boolean selfDeclaredAdult) {}
    public record LoginRequest(String email, String password, String turnstileToken) {}
    public record GoogleLoginRequest(String credential, String turnstileToken) {}
    public record GuestVerifyRequest(String turnstileToken) {}
    public record ForgotPasswordRequest(String email, String turnstileToken) {}
    public record ResetPasswordRequest(String email, String otp, String newPassword, String confirmPassword) {}

    @GetMapping("/me")
    @Operation(summary = "Lay thong tin nguoi xem hien tai tu X-Viewer-Token")
    public ResponseEntity<ApiResponse<ViewerProfileView>> me(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            HttpServletRequest request) {
        assertIpAllowed(request);
        return ResponseEntity.ok()
                .cacheControl(org.springframework.http.CacheControl.noStore())
                .body(ApiResponse.ok(viewerAuthService.me(token)));
    }

    @RequestMapping(value = "/profile", method = {RequestMethod.PUT, RequestMethod.PATCH})
    @Operation(summary = "Cap nhat ten hien thi, mau dai dien va thong tin ca nhan nguoi xem")
    public ResponseEntity<ApiResponse<ViewerProfileView>> updateProfile(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody ProfileUpdateInput body,
            HttpServletRequest request) {
        assertIpAllowed(request);
        ViewerProfileView updated = viewerAuthService.updateProfile(token, body);
        if (updated.adultVerified()) {
            NamedParameterJdbcTemplate adultJdbc = adultJdbcProvider != null ? adultJdbcProvider.getIfAvailable() : null;
            AdultGateService.syncAdultUserProfile(adultJdbc, updated.id(), updated.name(), updated.dob());
        }
        return ResponseEntity.ok(ApiResponse.ok(updated));
    }

    @PutMapping("/adult-age")
    @Operation(summary = "Cap nhat ngay sinh va xac nhan du 18 tuoi cho tai khoan nguoi xem")
    public ResponseEntity<ApiResponse<ViewerProfileView>> updateAdultAge(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody(required = false) AdultAgeRequest body,
            HttpServletRequest request) {
        assertIpAllowed(request);
        String userId = viewerAuthService.authenticateTokenUserId(token);
        String dob = body != null ? body.dob() : null;
        boolean selfDeclared = body != null && Boolean.TRUE.equals(body.selfDeclaredAdult());
        ViewerProfileView updated = viewerAuthService.updateAdultAge(userId, dob, selfDeclared);
        NamedParameterJdbcTemplate adultJdbc = adultJdbcProvider != null ? adultJdbcProvider.getIfAvailable() : null;
        AdultGateService.syncAdultUserProfile(adultJdbc, userId, updated.name(), updated.dob());
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(updated));
    }

    @PostMapping(value = "/avatar", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai len anh dai dien nguoi xem (JPEG/PNG/WebP <= 5MB; GIF chi danh cho Mod/Admin chi dinh)")
    public ResponseEntity<ApiResponse<ViewerProfileView>> uploadAvatar(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "cropX", required = false) Double cropX,
            @RequestParam(value = "cropY", required = false) Double cropY,
            @RequestParam(value = "cropScale", required = false) Double cropScale,
            HttpServletRequest request) {
        assertIpAllowed(request);
        return ResponseEntity.ok(ApiResponse.ok(
                viewerAuthService.saveAvatar(token, file, cropX, cropY, cropScale)));
    }

    @DeleteMapping("/avatar")
    @Operation(summary = "Xoa anh dai dien nguoi xem va quay ve chu cai/mau mac dinh")
    public ResponseEntity<ApiResponse<ViewerProfileView>> deleteAvatar(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            HttpServletRequest request) {
        assertIpAllowed(request);
        return ResponseEntity.ok(ApiResponse.ok(viewerAuthService.clearAvatar(token)));
    }

    @GetMapping("/avatar/{fileName}")
    @Operation(summary = "Doc tep anh dai dien nguoi xem cong khai")
    public ResponseEntity<Resource> serveAvatar(@PathVariable String fileName) {
        Path file = viewerAuthService.resolveAvatarFile(fileName);
        String mime = ViewerAuthService.resolveAvatarMimeType(fileName);
        if (file == null || mime == null) {
            throw new ResourceNotFoundException("AVATAR_NOT_FOUND", "Không tìm thấy ảnh đại diện.");
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(mime))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic())
                .header("X-Content-Type-Options", "nosniff")
                .body(new FileSystemResource(file));
    }

    @PostMapping(value = "/background", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai len hinh nen VIP/Mod (JPEG/PNG/WebP <= 5MB; GIF chi danh cho Mod/Admin chi dinh)")
    public ResponseEntity<ApiResponse<ViewerProfileView>> uploadBackground(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestParam("file") MultipartFile file,
            @RequestParam(value = "cropX", required = false) Double cropX,
            @RequestParam(value = "cropY", required = false) Double cropY,
            @RequestParam(value = "cropScale", required = false) Double cropScale,
            HttpServletRequest request) {
        assertIpAllowed(request);
        return ResponseEntity.ok(ApiResponse.ok(
                viewerAuthService.saveBackground(token, file, cropX, cropY, cropScale)));
    }

    @DeleteMapping("/background")
    @Operation(summary = "Xoa hinh nen tuy chinh SuperVIP")
    public ResponseEntity<ApiResponse<ViewerProfileView>> deleteBackground(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            HttpServletRequest request) {
        assertIpAllowed(request);
        return ResponseEntity.ok(ApiResponse.ok(viewerAuthService.clearBackground(token)));
    }

    @GetMapping("/background/{fileName}")
    @Operation(summary = "Doc tep hinh nen SuperVIP cong khai")
    public ResponseEntity<Resource> serveBackground(@PathVariable String fileName) {
        Path file = viewerAuthService.resolveBackgroundFile(fileName);
        String mime = ViewerAuthService.resolveAvatarMimeType(fileName);
        if (file == null || mime == null) {
            throw new ResourceNotFoundException("BACKGROUND_NOT_FOUND", "Không tìm thấy hình nền.");
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(mime))
                .cacheControl(CacheControl.maxAge(Duration.ofDays(30)).cachePublic())
                .header("X-Content-Type-Options", "nosniff")
                .body(new FileSystemResource(file));
    }

    public record VipThemeInput(Boolean enabled) {}

    @PutMapping("/vip-theme")
    @Operation(summary = "Bat hoac tat giao dien SuperVIP cho nguoi xem")
    public ResponseEntity<ApiResponse<ViewerProfileView>> updateVipTheme(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody(required = false) VipThemeInput body,
            HttpServletRequest request) {
        assertIpAllowed(request);
        boolean enabled = body != null && Boolean.TRUE.equals(body.enabled());
        return ResponseEntity.ok(ApiResponse.ok(viewerAuthService.updateVipTheme(token, enabled)));
    }

    @PostMapping("/ip-alert/ack")
    @Operation(summary = "Xac nhan da doc canh bao thay doi IP dang nhap")
    public ResponseEntity<ApiResponse<Map<String, Object>>> ackIpAlert(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            HttpServletRequest request) {
        assertIpAllowed(request);
        String userId = viewerAuthService.authenticateTokenUserId(token);
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        boolean acked = users != null && users.ackIpAlert(userId);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("acked", acked)));
    }

    @GetMapping("/library")
    @Operation(summary = "Tai thu vien ca nhan da dong bo cua nguoi xem")
    public ResponseEntity<ApiResponse<ViewerLibrary>> getLibrary(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            HttpServletRequest request) {
        assertIpAllowed(request);
        return ResponseEntity.ok()
                .cacheControl(org.springframework.http.CacheControl.noStore())
                .body(ApiResponse.ok(viewerAuthService.getLibrary(token)));
    }

    @PutMapping("/library")
    @Operation(summary = "Luu va dong bo thu vien ca nhan cua nguoi xem")
    public ResponseEntity<ApiResponse<ViewerLibrary>> saveLibrary(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody ViewerLibrary body,
            HttpServletRequest request) {
        assertIpAllowed(request);
        return ResponseEntity.ok(ApiResponse.ok(viewerAuthService.saveLibrary(token, body, extractClientIp(request))));
    }

    @PostMapping("/pulse")
    @Operation(summary = "Dong bo trang thai VIP/ban/canh bao va ghi nhan IP/thiet bi")
    public ResponseEntity<ApiResponse<PulseResponse>> pulse(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody(required = false) PulseInput body,
            HttpServletRequest request) {
        String ip = extractClientIp(request);
        AdminAnalyticsService analytics = analyticsProvider != null ? analyticsProvider.getIfAvailable() : null;
        if (analytics != null) {
            String ref = (body != null && body.referrer() != null && !body.referrer().isBlank())
                    ? body.referrer()
                    : request.getHeader("Referer");
            String path = body != null ? body.path() : null;
            analytics.recordPulseVisit(ip, request.getHeader("User-Agent"), ref, path);
        }
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        if (users == null) {
            AdminStateService adminState = adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
            long cfgVersion = adminState != null ? adminState.configVersion() : 0L;
            return ResponseEntity.ok(ApiResponse.ok(new PulseResponse(
                    false, null, "free", false, null, "none", false, List.of(), 0, cfgVersion, Instant.now().toString())));
        }
        String userId = (token != null && !token.isBlank())
                ? viewerAuthService.authenticateTokenUserId(token)
                : null;
        return ResponseEntity.ok(ApiResponse.ok(users.pulse(
                userId, body, ip, request.getHeader("User-Agent"), request.getHeader("CF-IPCountry"))));
    }

    @PostMapping("/redeem-giftcode")
    @Operation(summary = "Doi ma qua tang VIP va cong don thoi han VIP cho tai khoan")
    public ResponseEntity<ApiResponse<RedeemResult>> redeemGiftcode(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody RedeemGiftcodeInput body,
            HttpServletRequest request) {
        assertIpAllowed(request);
        AdminMonetizationService monetization = monetizationProvider != null
                ? monetizationProvider.getIfAvailable() : null;
        if (monetization == null) {
            throw new IllegalStateException("Dịch vụ gói VIP chưa sẵn sàng.");
        }
        String code = body != null ? body.code() : null;
        return ResponseEntity.ok(ApiResponse.ok(
                monetization.redeemGiftcode(token, code, extractClientIp(request))));
    }

    @PostMapping("/warnings/{id}/ack")
    @Operation(summary = "Danh dau da doc mot canh bao tu quan tri")
    public ResponseEntity<ApiResponse<Map<String, Object>>> ackWarning(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @PathVariable String id,
            HttpServletRequest request) {
        assertIpAllowed(request);
        String userId = viewerAuthService.authenticateTokenUserId(token);
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        boolean acked = users != null && users.ackWarning(id, userId);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("acked", acked)));
    }

    @GetMapping("/support")
    @Operation(summary = "Lay danh sach phien ho tro cua nguoi xem (cho phep ca tai khoan dang bi khoa)")
    public ResponseEntity<ApiResponse<List<SupportTicket>>> supportThreads(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token) {
        String userId = requireSupportUserId(token);
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        return ResponseEntity.ok()
                .cacheControl(org.springframework.http.CacheControl.noStore())
                .body(ApiResponse.ok(users != null ? users.viewerSupportThreads(userId) : List.of()));
    }

    @PostMapping("/support")
    @Operation(summary = "Gui tin nhan ho tro toi doi ngu quan tri (cho phep ca tai khoan dang bi khoa)")
    public ResponseEntity<ApiResponse<SupportTicket>> sendSupport(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody ViewerSupportInput body) {
        String userId = requireSupportUserId(token);
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        if (users == null) {
            throw new IllegalStateException("Dịch vụ hỗ trợ chưa sẵn sàng.");
        }
        String subject = body != null ? body.subject() : null;
        String message = body != null ? body.message() : null;
        return ResponseEntity.ok(ApiResponse.ok(users.sendViewerSupportMessage(userId, subject, message)));
    }

    @DeleteMapping("/support")
    @Operation(summary = "Nguoi xem tu xoa sach lich su tin nhan ho tro cua minh")
    public ResponseEntity<ApiResponse<Map<String, Object>>> clearSupport(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token) {
        String userId = requireSupportUserId(token);
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        int deletedCount = users != null ? users.clearViewerSupportMessages(userId) : 0;
        return ResponseEntity.ok(ApiResponse.ok(Map.of("cleared", true, "deletedCount", deletedCount)));
    }

    @DeleteMapping("/support/{messageId}")
    @Operation(summary = "Nguoi xem tu xoa mot tin nhan ho tro cua minh")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteSupportMessage(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @PathVariable String messageId) {
        String userId = requireSupportUserId(token);
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        if (users == null) {
            throw new IllegalStateException("Dịch vụ hỗ trợ chưa sẵn sàng.");
        }
        users.deleteViewerSupportMessage(userId, messageId);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "id", messageId)));
    }

    private String requireSupportUserId(String token) {
        String userId = viewerAuthService.resolveUserIdFromValidHmacToken(token);
        if (userId == null) {
            throw new UnauthorizedException("Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
        }
        return userId;
    }

    private void assertIpAllowed(HttpServletRequest request) {
        AdminUsersService users = adminUsersProvider.getIfAvailable();
        if (users != null) {
            users.assertIpNotBlocked(extractClientIp(request));
        }
    }

    private static String extractClientIp(HttpServletRequest request) {
        String ip = com.rapphim.warehouse.common.ClientIpResolver.resolve(request);
        return (ip == null || ip.isBlank()) ? "local" : ip;
    }
}
