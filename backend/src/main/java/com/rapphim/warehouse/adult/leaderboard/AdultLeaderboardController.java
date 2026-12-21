package com.rapphim.warehouse.adult.leaderboard;

import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.ContributorChannelView;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.EarningsView;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.LeaderboardEntryView;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.PayoutCreateInput;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * REST API bang xep hang nguoi dong gop (Top 1/2/3), kenh nguoi dong gop
 * va bang thu nhap/diem thuong ca nhan cho /phim18.
 */
@RestController
@RequestMapping("/api/v1/adult")
@Tag(name = "Adult 18+ Leaderboard & Channels", description = "Bang xep hang, kenh nguoi dong gop va diem thuong")
public class AdultLeaderboardController {

    private final AdultLeaderboardService leaderboardService;

    public AdultLeaderboardController(AdultLeaderboardService leaderboardService) {
        this.leaderboardService = leaderboardService;
    }

    @GetMapping("/leaderboard")
    @Operation(summary = "Bang xep hang nguoi dong gop /phim18 (Top 1 Do / Top 2 Xanh duong / Top 3 Xanh la)")
    public ResponseEntity<ApiResponse<List<LeaderboardEntryView>>> leaderboard() {
        return ResponseEntity.ok(ApiResponse.ok(leaderboardService.getLeaderboard()));
    }

    @GetMapping("/channels/{handle}")
    @Operation(summary = "Kenh nguoi dong gop va danh sach video da xuat ban")
    public ResponseEntity<ApiResponse<ContributorChannelView>> channel(
            @PathVariable("handle") String handle,
            HttpServletRequest request
    ) {
        String userId = resolveOptionalUserId(request);
        return ResponseEntity.ok(ApiResponse.ok(leaderboardService.getChannel(handle, userId)));
    }

    @GetMapping({"/me/earnings", "/earnings/me"})
    @Operation(summary = "Xem diem xep hang, thu nhap VND va lich su rut tien cua ban than")
    public ResponseEntity<ApiResponse<EarningsView>> myEarnings(HttpServletRequest request) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        if (attr == null || attr.toString().isBlank()) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập và xác nhận 18+.");
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(leaderboardService.getMyEarnings(attr.toString())));
    }

    @PostMapping({"/me/earnings/payout", "/earnings/payout"})
    @Operation(summary = "Gui yeu cau rut thu nhap qua vi dien tu Viet Nam")
    public ResponseEntity<ApiResponse<EarningsView>> requestPayout(
            @RequestBody(required = false) PayoutCreateInput body,
            HttpServletRequest request
    ) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        if (attr == null || attr.toString().isBlank()) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập và xác nhận 18+.");
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(leaderboardService.requestPayout(attr.toString(), body)));
    }

    private static String resolveOptionalUserId(HttpServletRequest request) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        return attr != null ? attr.toString() : null;
    }
}
