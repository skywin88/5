package com.rapphim.warehouse.exception;

/**
 * Nem ra khi khoa quan tri hoac phien dang nhap khong hop le / bi thay the.
 */
public class UnauthorizedException extends RuntimeException {

    private final String code;

    public UnauthorizedException(String message) {
        this("UNAUTHORIZED", message);
    }

    public UnauthorizedException(String code, String message) {
        super(message);
        this.code = (code == null || code.isBlank()) ? "UNAUTHORIZED" : code;
    }

    public static UnauthorizedException sessionReplaced(String message) {
        return new UnauthorizedException("SESSION_REPLACED", message);
    }

    public String getCode() {
        return code;
    }
}
