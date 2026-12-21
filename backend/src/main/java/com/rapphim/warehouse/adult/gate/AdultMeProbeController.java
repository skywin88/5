package com.rapphim.warehouse.adult.gate;

import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Endpoint kiem tra nhanh tang bao ve {@link AdultGateInterceptor} cho /api/v1/adult/me/ping.
 */
@RestController
@RequestMapping("/api/v1/adult/me")
@Tag(name = "Adult 18+ Me", description = "Kiem tra xac thuc va cong 18+ cua nguoi xem")
public class AdultMeProbeController {

    @GetMapping("/ping")
    @Operation(summary = "Kiem tra quyen truy cap khu vuc 18+ sau khi qua AdultGateInterceptor")
    public ResponseEntity<ApiResponse<Map<String, Object>>> ping(HttpServletRequest request) {
        Object userId = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of(
                        "ok", true,
                        "userId", userId != null ? userId.toString() : ""
                )));
    }
}
