package com.rapphim.warehouse.adult.moderation;

import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultReportRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.TakedownRequestRecord;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.ContactView;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.ReportCreateInput;
import com.rapphim.warehouse.adult.moderation.AdultModerationService.TakedownCreateInput;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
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

/**
 * API an toan noi dung /phim18: yeu cau go bo cong khai, lien he Signal va bao cao vi pham.
 */
@RestController
@RequestMapping("/api/v1/adult")
@Tag(name = "Adult 18+ Safety", description = "Yeu cau go bo noi dung, lien he Signal va bao cao vi pham")
public class AdultSafetyController {

    private final AdultModerationService moderationService;

    public AdultSafetyController(AdultModerationService moderationService) {
        this.moderationService = moderationService;
    }

    @PostMapping("/takedown-requests")
    @Operation(summary = "Gui yeu cau go noi dung cong khai (co xac minh Turnstile CAPTCHA)")
    public ResponseEntity<ApiResponse<TakedownRequestRecord>> createTakedownRequest(
            @RequestBody(required = false) TakedownCreateInput body,
            HttpServletRequest request
    ) {
        TakedownRequestRecord created = moderationService.createTakedownRequest(
                body, ClientIpResolver.resolve(request));
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(created));
    }

    @GetMapping("/contact")
    @Operation(summary = "Doc thong tin lien he Signal cong khai cho khu vuc 18+")
    public ResponseEntity<ApiResponse<ContactView>> contact() {
        return ResponseEntity.ok(ApiResponse.ok(moderationService.publicContact()));
    }

    @PostMapping("/reports")
    @Operation(summary = "Nguoi dung da qua cong 18+ gui bao cao vi pham")
    public ResponseEntity<ApiResponse<AdultReportRecord>> createReport(
            @RequestBody(required = false) ReportCreateInput body,
            HttpServletRequest request
    ) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        String userId = attr != null ? attr.toString() : null;
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(moderationService.createReport(userId, body)));
    }
}
