package com.rapphim.warehouse.exception;

import org.springframework.http.HttpStatus;

/**
 * Ngoai le khi xac minh Cloudflare Turnstile thieu token, that bai hoac loi upstream.
 */
public class CaptchaVerificationException extends RuntimeException {

    private final String code;
    private final HttpStatus status;

    public CaptchaVerificationException(String code, String message, HttpStatus status) {
        super(message);
        this.code = code;
        this.status = status;
    }

    public String getCode() {
        return code;
    }

    public HttpStatus getStatus() {
        return status;
    }
}
