package com.rapphim.warehouse.adult.tv;

import com.rapphim.warehouse.adult.tv.TvDeviceLoginService.TvQrConfirmView;
import com.rapphim.warehouse.adult.tv.TvDeviceLoginService.TvQrCreateView;
import com.rapphim.warehouse.adult.tv.TvDeviceLoginService.TvQrStatusView;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.ClientIpResolver;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * API dang nhap TV bang ma QR xac nhan qua dien thoai.
 */
@RestController
@RequestMapping("/api/v1/auth/tv-qr")
@Tag(name = "TV QR Login", description = "Tao ma QR tren TV va xac nhan dang nhap tu dien thoai")
public class TvDeviceLoginController {

    private final TvDeviceLoginService tvLoginService;

    public TvDeviceLoginController(TvDeviceLoginService tvLoginService) {
        this.tvLoginService = tvLoginService;
    }

    public record ConfirmBody(String code) {}

    @PostMapping("/session")
    @Operation(summary = "Thiet bi TV tao phien dang nhap QR (TTL 5 phut)")
    public ResponseEntity<ApiResponse<TvQrCreateView>> createSession() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(tvLoginService.createSession()));
    }

    @GetMapping("/session/{code}/status")
    @Operation(summary = "TV kiem tra trang thai cho/duyet va nhan session 1 lan duy nhat")
    public ResponseEntity<ApiResponse<TvQrStatusView>> status(
            @PathVariable String code,
            @RequestParam(value = "verifier", required = false) String verifier
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(tvLoginService.checkStatus(code, verifier)));
    }

    @PostMapping("/confirm")
    @Operation(summary = "Dien thoai da dang nhap quet ma va xac nhan dang nhap cho TV")
    public ResponseEntity<ApiResponse<TvQrConfirmView>> confirm(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody(required = false) ConfirmBody body,
            HttpServletRequest request
    ) {
        String code = body != null ? body.code() : null;
        String ip = ClientIpResolver.resolve(request);
        String ua = request.getHeader("User-Agent");
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(tvLoginService.confirmSession(viewerToken, code, ip, ua)));
    }
}
