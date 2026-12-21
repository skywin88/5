package com.rapphim.warehouse.adult.gate;

import com.rapphim.warehouse.adult.gate.AgeVerificationProvider.VerificationRequest;
import com.rapphim.warehouse.adult.gate.AgeVerificationProvider.VerificationResult;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.PublicAdultConfig;
import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.time.Instant;
import java.util.Map;

/**
 * API cong xac minh do tuoi 18+ cho /phim18: kiem tra trang thai, cap token cong va thoat nhanh.
 */
@RestController
@RequestMapping("/api/v1/adult/gate")
@Tag(name = "Adult 18+ Gate", description = "Kiem tra trang thai va cap token cong xac minh 18+")
public class AdultGateController {

    private final ViewerAuthService viewerAuthService;
    private final AdultSettingsService adultSettingsService;
    private final AdultGateService adultGateService;
    private final AgeVerificationProvider ageVerificationProvider;

    public AdultGateController(
            ViewerAuthService viewerAuthService,
            AdultSettingsService adultSettingsService,
            AdultGateService adultGateService,
            AgeVerificationProvider ageVerificationProvider
    ) {
        this.viewerAuthService = viewerAuthService;
        this.adultSettingsService = adultSettingsService;
        this.adultGateService = adultGateService;
        this.ageVerificationProvider = ageVerificationProvider;
    }

    @ExceptionHandler(AdultDisabledException.class)
    public ResponseEntity<ApiError> handleAdultDisabled(AdultDisabledException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .cacheControl(CacheControl.noStore())
                .body(ApiError.of(403, "ADULT_DISABLED", ex.getMessage(), request.getRequestURI()));
    }

    @GetMapping("/status")
    @Operation(summary = "Kiem tra trang thai dang nhap, xac minh tuoi va token cong 18+ (khong tra media)")
    public ResponseEntity<ApiResponse<GateStatusResponse>> status(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "X-Adult-Gate", required = false) String gateHeader,
            HttpServletRequest request
    ) {
        String userId = viewerAuthService.resolveRegisteredUserId(viewerToken);
        String gateToken = (gateHeader != null && !gateHeader.isBlank())
                ? gateHeader.trim()
                : adultGateService.extractGateToken(request);

        PublicAdultConfig pub = adultSettingsService.publicConfig();
        boolean authenticated = userId != null;
        boolean hasDob = authenticated && viewerAuthService.findDobByUserId(userId) != null;
        boolean ageVerified = authenticated && viewerAuthService.isAdultEligible(userId);
        boolean gateValid = authenticated && ageVerified && adultGateService.verifyGateToken(gateToken, userId);

        GateStatusResponse payload = new GateStatusResponse(
                pub.enabled(),
                authenticated,
                ageVerified,
                hasDob,
                gateValid,
                pub.neutralExitUrl(),
                pub.gateCookieTtlDays(),
                pub.quickExitEscEnabled(),
                pub.rtaLabel()
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(payload));
    }

    @PostMapping("/confirm")
    @Operation(summary = "Xac nhan du 18 tuoi va cap HMAC gateToken cho tai khoan da dang nhap")
    public ResponseEntity<ApiResponse<GateConfirmResponse>> confirm(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) GateConfirmRequest body,
            HttpServletRequest request
    ) {
        String userId = viewerAuthService.authenticateTokenUserId(viewerToken);
        AdultSettings settings = adultSettingsService.getSettings();
        if (!settings.enabled()) {
            throw new AdultDisabledException("Khu vực Phim 18+ hiện đang tạm đóng.");
        }

        String bodyDob = body != null ? body.dob() : null;
        boolean hasNewDob = bodyDob != null && !bodyDob.isBlank();
        String effectiveDob = hasNewDob ? bodyDob : viewerAuthService.findDobByUserId(userId);
        boolean selfDeclared = body != null && Boolean.TRUE.equals(body.selfDeclaredAdult());

        VerificationResult verification = ageVerificationProvider.verify(
                new VerificationRequest(userId, effectiveDob, selfDeclared));
        if (!verification.verified()) {
            throw new IllegalArgumentException(verification.reason());
        }

        if (hasNewDob || !viewerAuthService.isAdultEligible(userId)) {
            ViewerProfileView updated = viewerAuthService.updateAdultAge(
                    userId, verification.normalizedDob(), true);
            adultGateService.syncAdultUserProfile(userId, updated.name(), updated.dob());
        }

        int ttlDays = settings.gateCookieTtlDays();
        String gateToken = adultGateService.mintGateToken(userId, ttlDays);
        long maxAgeSec = (long) ttlDays * 86_400L;
        String expiresAt = Instant.now().plusSeconds(maxAgeSec).toString();

        adultGateService.recordGateAction(
                userId,
                ClientIpResolver.resolve(request),
                request.getHeader("User-Agent"),
                "confirm"
        );

        GateConfirmResponse response = new GateConfirmResponse(
                gateToken,
                maxAgeSec,
                expiresAt,
                settings.neutralExitUrl()
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(response));
    }

    @PostMapping("/exit")
    @Operation(summary = "Ghi nhan thoat khoi cong 18+ va tra ve URL trung tinh")
    public ResponseEntity<ApiResponse<Map<String, String>>> exit(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            HttpServletRequest request
    ) {
        String userId = viewerAuthService.resolveRegisteredUserId(viewerToken);
        if (userId != null) {
            adultGateService.recordGateAction(
                    userId,
                    ClientIpResolver.resolve(request),
                    request.getHeader("User-Agent"),
                    "exit"
            );
        }
        String redirectUrl = adultSettingsService.getSettings().neutralExitUrl();
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("redirectUrl", redirectUrl)));
    }

    public record GateConfirmRequest(String dob, Boolean selfDeclaredAdult) {}

    public record GateStatusResponse(
            boolean enabled,
            boolean authenticated,
            boolean ageVerified,
            boolean hasDob,
            boolean gateValid,
            String neutralExitUrl,
            int gateCookieTtlDays,
            boolean quickExitEscEnabled,
            String rtaLabel
    ) {}

    public record GateConfirmResponse(
            String gateToken,
            long maxAgeSec,
            String expiresAt,
            String neutralExitUrl
    ) {}

    public static class AdultDisabledException extends RuntimeException {
        public AdultDisabledException(String message) {
            super(message);
        }
    }
}
