package com.rapphim.warehouse.exception;

import com.rapphim.warehouse.common.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.MissingServletRequestParameterException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.MultipartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

import java.util.List;

/**
 * Gom moi loi cua tang web ve mot dinh dang JSON duy nhat ({@link ApiError}).
 */
@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(ResourceNotFoundException.class)
    public ResponseEntity<ApiError> handleNotFound(ResourceNotFoundException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(ApiError.of(404, ex.getCode(), ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(NoResourceFoundException.class)
    public ResponseEntity<ApiError> handleNoResource(NoResourceFoundException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(ApiError.of(404, "ENDPOINT_NOT_FOUND",
                        "Khong tim thay endpoint '" + request.getRequestURI() + "'", request.getRequestURI()));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiError> handleIllegalArgument(IllegalArgumentException ex, HttpServletRequest request) {
        return ResponseEntity.badRequest()
                .body(ApiError.of(400, "INVALID_PARAMETER", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(MethodArgumentTypeMismatchException.class)
    public ResponseEntity<ApiError> handleTypeMismatch(MethodArgumentTypeMismatchException ex,
                                                       HttpServletRequest request) {
        String message = "Tham so '" + ex.getName() + "' co gia tri khong hop le: " + ex.getValue();
        return ResponseEntity.badRequest()
                .body(ApiError.of(400, "INVALID_PARAMETER", message, request.getRequestURI()));
    }

    @ExceptionHandler(MissingServletRequestParameterException.class)
    public ResponseEntity<ApiError> handleMissingParam(MissingServletRequestParameterException ex,
                                                       HttpServletRequest request) {
        String message = "Thieu tham so bat buoc '" + ex.getParameterName() + "'";
        return ResponseEntity.badRequest()
                .body(ApiError.of(400, "MISSING_PARAMETER", message, request.getRequestURI()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<ApiError> handleValidation(MethodArgumentNotValidException ex, HttpServletRequest request) {
        List<String> details = ex.getBindingResult().getFieldErrors().stream()
                .map(err -> err.getField() + ": " + err.getDefaultMessage())
                .toList();
        return ResponseEntity.badRequest()
                .body(ApiError.of(400, "VALIDATION_FAILED", "Du lieu gui len khong hop le",
                        request.getRequestURI(), details));
    }

    @ExceptionHandler(ConstraintViolationException.class)
    public ResponseEntity<ApiError> handleConstraint(ConstraintViolationException ex, HttpServletRequest request) {
        List<String> details = ex.getConstraintViolations().stream()
                .map(v -> v.getPropertyPath() + ": " + v.getMessage())
                .toList();
        return ResponseEntity.badRequest()
                .body(ApiError.of(400, "VALIDATION_FAILED", "Tham so truy van khong hop le",
                        request.getRequestURI(), details));
    }

    @ExceptionHandler(TmdbNotConfiguredException.class)
    public ResponseEntity<ApiError> handleTmdbNotConfigured(TmdbNotConfiguredException ex,
                                                            HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(ApiError.of(503, "TMDB_NOT_CONFIGURED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(AdminNotConfiguredException.class)
    public ResponseEntity<ApiError> handleAdminNotConfigured(AdminNotConfiguredException ex,
                                                             HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(ApiError.of(503, "ADMIN_NOT_CONFIGURED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(UnauthorizedException.class)
    public ResponseEntity<ApiError> handleUnauthorized(UnauthorizedException ex,
                                                       HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.UNAUTHORIZED)
                .body(ApiError.of(401, ex.getCode(), ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(CaptchaVerificationException.class)
    public ResponseEntity<ApiError> handleCaptcha(CaptchaVerificationException ex,
                                                  HttpServletRequest request) {
        return ResponseEntity.status(ex.getStatus())
                .body(ApiError.of(ex.getStatus().value(), ex.getCode(), ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(UpstreamException.class)
    public ResponseEntity<ApiError> handleUpstream(UpstreamException ex, HttpServletRequest request) {
        log.error("Loi tu nguon '{}': {}", ex.getProvider(), ex.getMessage(), ex);
        return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                .body(ApiError.of(502, ex.getCode(), ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(MaxUploadSizeExceededException.class)
    public ResponseEntity<ApiError> handleMaxUploadSize(MaxUploadSizeExceededException ex,
                                                        HttpServletRequest request) {
        return ResponseEntity.status(413)
                .body(ApiError.of(413, "PAYLOAD_TOO_LARGE",
                        "Tệp tải lên vượt quá giới hạn dung lượng cho phép.", request.getRequestURI()));
    }

    @ExceptionHandler(MultipartException.class)
    public ResponseEntity<ApiError> handleMultipartFailure(MultipartException ex, HttpServletRequest request) {
        log.warn("Loi multipart tai {}: {}", request.getRequestURI(), ex.getMessage());
        return ResponseEntity.badRequest()
                .body(ApiError.of(400, "INVALID_MULTIPART",
                        "Dữ liệu tải lên bị gián đoạn hoặc vượt giới hạn truyền tải.", request.getRequestURI()));
    }

    @ExceptionHandler(AsyncRequestNotUsableException.class)
    public void handleAsyncRequestNotUsable(AsyncRequestNotUsableException ex, HttpServletRequest request) {
        // Client SSE da ngat ket noi truoc khi server ghi xong; bo qua de khong sinh log canh bao.
        log.debug("Client ngat ket noi som tai {}: {}", request.getRequestURI(), ex.getMessage());
    }

    @ExceptionHandler(IllegalStateException.class)
    public ResponseEntity<ApiError> handleIllegalState(IllegalStateException ex, HttpServletRequest request) {
        String msg = ex.getMessage();
        if (isR2AuthError(msg)) {
            String httpStatusText = msg.contains("HTTP 401") ? "401" : "403";
            log.error("Loi xac thuc Cloudflare R2 ({}) tai {}", httpStatusText, request.getRequestURI());
            return ResponseEntity.status(HttpStatus.BAD_GATEWAY)
                    .body(ApiError.of(502, "R2_AUTH_ERROR",
                            "Kho lưu trữ Cloudflare R2 từ chối xác thực (" + httpStatusText
                                    + ") — Admin vui lòng kiểm tra quyền Object Write và cấu hình R2.",
                            request.getRequestURI()));
        }
        log.error("Loi trang thai / luu tru tai {}: {}", request.getRequestURI(), msg, ex);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiError.of(500, "INTERNAL_ERROR",
                        "Không thể xử lý hoặc lưu trữ dữ liệu lúc này. Vui lòng thử lại sau.",
                        request.getRequestURI()));
    }

    private static boolean isR2AuthError(String msg) {
        if (msg == null) return false;
        return msg.contains("Cloudflare R2 từ chối xác thực")
                || (msg.contains("Cloudflare R2") && (msg.contains("HTTP 403") || msg.contains("HTTP 401")));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiError> handleUnexpected(Exception ex, HttpServletRequest request) {
        log.error("Loi khong mong doi tai {}", request.getRequestURI(), ex);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiError.of(500, "INTERNAL_ERROR", "Da co loi xay ra phia server",
                        request.getRequestURI()));
    }
}
