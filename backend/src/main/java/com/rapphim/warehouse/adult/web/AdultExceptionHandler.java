package com.rapphim.warehouse.adult.web;

import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.common.ApiError;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * Chuyen doi {@link AdultStatusException} thanh {@link ApiError} co ma loi on dinh.
 */
@RestControllerAdvice(basePackages = "com.rapphim.warehouse.adult")
@Order(Ordered.HIGHEST_PRECEDENCE)
public class AdultExceptionHandler {

    @ExceptionHandler(AdultStatusException.class)
    public ResponseEntity<ApiError> handleAdultStatus(AdultStatusException ex, HttpServletRequest request) {
        return ResponseEntity.status(ex.getStatus())
                .cacheControl(CacheControl.noStore())
                .body(ApiError.of(ex.getStatus().value(), ex.getCode(), ex.getMessage(), request.getRequestURI()));
    }
}
