package com.rapphim.warehouse.adult.gate;

import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.service.ViewerAuthService;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.web.servlet.HandlerInterceptor;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.charset.StandardCharsets;

/**
 * Chan moi truy cap vao {@code /api/v1/adult/**} (tru cac endpoint cong khai/cong)
 * neu chua dang nhap, phan he dang tat, chua du 18 tuoi hoac thieu token cong hop le.
 */
@Component
public class AdultGateInterceptor implements HandlerInterceptor {

    public static final String ATTR_ADULT_USER_ID = "adultUserId";

    private final ObjectProvider<ViewerAuthService> viewerAuthProvider;
    private final ObjectProvider<AdultSettingsService> adultSettingsProvider;
    private final ObjectProvider<AdultGateService> adultGateProvider;
    private final ObjectMapper objectMapper;

    public AdultGateInterceptor(
            ObjectProvider<ViewerAuthService> viewerAuthProvider,
            ObjectProvider<AdultSettingsService> adultSettingsProvider,
            ObjectProvider<AdultGateService> adultGateProvider,
            ObjectMapper objectMapper
    ) {
        this.viewerAuthProvider = viewerAuthProvider;
        this.adultSettingsProvider = adultSettingsProvider;
        this.adultGateProvider = adultGateProvider;
        this.objectMapper = objectMapper;
    }

    @Override
    public boolean preHandle(HttpServletRequest request, HttpServletResponse response, Object handler)
            throws IOException {
        ViewerAuthService viewerAuthService = viewerAuthProvider != null ? viewerAuthProvider.getIfAvailable() : null;
        AdultSettingsService adultSettingsService = adultSettingsProvider != null ? adultSettingsProvider.getIfAvailable() : null;
        AdultGateService adultGateService = adultGateProvider != null ? adultGateProvider.getIfAvailable() : null;

        if (viewerAuthService == null) {
            writeError(response, request, HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập để truy cập khu vực 18+.");
            return false;
        }

        String viewerToken = request.getHeader("X-Viewer-Token");
        String userId = viewerAuthService.resolveUserIdIfValid(viewerToken);
        if (userId == null) {
            writeError(response, request, HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập để truy cập khu vực 18+.");
            return false;
        }

        if (adultSettingsService == null || !adultSettingsService.getSettings().enabled()) {
            writeError(response, request, HttpStatus.FORBIDDEN, "ADULT_DISABLED",
                    "Khu vực Phim 18+ hiện đang tạm đóng.");
            return false;
        }

        String gateToken = adultGateService != null ? adultGateService.extractGateToken(request) : null;
        if (adultGateService == null
                || !adultGateService.verifyGateToken(gateToken, userId)
                || !viewerAuthService.isAdultEligible(userId)) {
            writeError(response, request, HttpStatus.FORBIDDEN, "ADULT_GATE_REQUIRED",
                    "Vui lòng xác nhận đủ 18 tuổi để tiếp tục.");
            return false;
        }

        request.setAttribute(ATTR_ADULT_USER_ID, userId);
        return true;
    }

    private void writeError(HttpServletResponse response,
                            HttpServletRequest request,
                            HttpStatus status,
                            String code,
                            String message) throws IOException {
        response.setStatus(status.value());
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        response.setContentType(MediaType.APPLICATION_JSON_VALUE);
        response.setHeader("Cache-Control", "no-store");
        ApiError error = ApiError.of(status.value(), code, message, request.getRequestURI());
        response.getWriter().write(objectMapper.writeValueAsString(error));
    }
}
