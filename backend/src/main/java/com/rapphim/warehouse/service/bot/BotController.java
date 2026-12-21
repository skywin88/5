package com.rapphim.warehouse.service.bot;

import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.exception.UnauthorizedException;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotChatRequest;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotChatResponse;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotHistoryView;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotQuotaExceededException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * REST API cho tro ly AI rieng tung tai khoan (lich su 48h, gioi han 25 tin, han muc ngay).
 */
@RestController
@RequestMapping("/api/v1/bot")
@Tag(name = "Tro ly AI", description = "Lich su hoi thoai 48h va tro chuyen Gemini Interactions API theo tai khoan")
public class BotController {

    private final BotHistoryService botHistoryService;
    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;

    public BotController(BotHistoryService botHistoryService,
                         ObjectProvider<ViewerAuthService> viewerAuthProvider) {
        this.botHistoryService = botHistoryService;
        this.viewerAuthProvider = viewerAuthProvider;
    }

    @ExceptionHandler(BotQuotaExceededException.class)
    public ResponseEntity<ApiError> handleQuotaExceeded(BotQuotaExceededException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.TOO_MANY_REQUESTS)
                .body(ApiError.of(429, BotHistoryService.ERROR_QUOTA_EXCEEDED,
                        ex.getMessage(), request.getRequestURI()));
    }

    @GetMapping("/history")
    @Operation(summary = "Lay lich su chat bot (48h) va han muc con lai cua tai khoan dang dang nhap")
    public ResponseEntity<ApiResponse<BotHistoryView>> getHistory(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestParam(value = "scope", defaultValue = BotHistoryService.SCOPE_MAIN) String scope) {
        ViewerProfileView profile = requireViewer(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(botHistoryService.getHistory(profile.id(), scope)));
    }

    @DeleteMapping("/history")
    @Operation(summary = "Xoa toan bo lich su chat bot cua chinh tai khoan dang dang nhap theo pham vi")
    public ResponseEntity<ApiResponse<BotHistoryView>> clearHistory(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestParam(value = "scope", defaultValue = BotHistoryService.SCOPE_MAIN) String scope) {
        ViewerProfileView profile = requireViewer(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(botHistoryService.clearHistory(profile.id(), scope)));
    }

    @PostMapping("/chat")
    @Operation(summary = "Gui tin nhan toi tro ly AI (co kiem tra han muc ngay va fallback an toan)")
    public ResponseEntity<ApiResponse<BotChatResponse>> chat(
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestBody BotChatRequest body) {
        ViewerProfileView profile = requireViewer(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(botHistoryService.chat(profile.id(), body)));
    }

    private ViewerProfileView requireViewer(String viewerToken) {
        if (viewerToken == null || viewerToken.isBlank()) {
            throw new UnauthorizedException("Vui lòng đăng nhập để sử dụng trợ lý AI.");
        }
        ViewerAuthService auth = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        if (auth == null) {
            throw new UnauthorizedException("Dịch vụ xác thực người dùng chưa sẵn sàng.");
        }
        ViewerProfileView profile = auth.me(viewerToken);
        if (profile == null || profile.id() == null || profile.id().isBlank()) {
            throw new UnauthorizedException("Phiên đăng nhập không hợp lệ.");
        }
        return profile;
    }
}
