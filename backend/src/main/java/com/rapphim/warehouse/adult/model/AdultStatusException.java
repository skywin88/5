package com.rapphim.warehouse.adult.model;

import org.springframework.http.HttpStatus;

/**
 * Ngoai le nghiep vu co ma loi on dinh va HTTP status cho phan he Phim 18+ (/phim18).
 */
public class AdultStatusException extends RuntimeException {

    private final HttpStatus status;
    private final String code;

    public AdultStatusException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public HttpStatus getStatus() {
        return status;
    }

    public String getCode() {
        return code;
    }
}
