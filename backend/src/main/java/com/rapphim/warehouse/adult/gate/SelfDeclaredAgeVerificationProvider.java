package com.rapphim.warehouse.adult.gate;

import org.springframework.stereotype.Component;

import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.regex.Pattern;

/**
 * Phuong thuc xac minh do tuoi tu khai bao: kiem tra ngay sinh YYYY-MM-DD >= 18 tuoi
 * theo mui gio Asia/Ho_Chi_Minh va xac nhan selfDeclaredAdult=true.
 */
@Component
public class SelfDeclaredAgeVerificationProvider implements AgeVerificationProvider {

    public static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    public static final LocalDate MIN_DOB = LocalDate.of(1900, 1, 1);
    public static final String INVALID_DOB_MESSAGE =
            "Bạn phải đủ 18 tuổi trở lên và nhập ngày sinh hợp lệ (YYYY-MM-DD).";
    private static final Pattern STRICT_DOB_PATTERN = Pattern.compile("^\\d{4}-\\d{2}-\\d{2}$");

    @Override
    public String method() {
        return "self_declared";
    }

    @Override
    public VerificationResult verify(VerificationRequest request) {
        if (request == null || !request.selfDeclaredAdult()) {
            return new VerificationResult(false, null, "Bạn phải xác nhận đã đủ 18 tuổi để tiếp tục.");
        }
        LocalDate parsed = parseAdultDob(request.dob());
        if (parsed == null) {
            return new VerificationResult(false, null, INVALID_DOB_MESSAGE);
        }
        return new VerificationResult(true, parsed.toString(), null);
    }

    /**
     * Phan tich ngay sinh chuan YYYY-MM-DD va kiem tra >= 18 tuoi theo mui gio Viet Nam.
     * Tra ve null neu khong hop le hoac chua du 18 tuoi.
     */
    public static LocalDate parseAdultDob(String rawDob) {
        if (rawDob == null || rawDob.isBlank()) {
            return null;
        }
        String trimmed = rawDob.trim();
        if (!STRICT_DOB_PATTERN.matcher(trimmed).matches()) {
            return null;
        }
        LocalDate dob;
        try {
            dob = LocalDate.parse(trimmed, DateTimeFormatter.ISO_LOCAL_DATE);
        } catch (DateTimeParseException ex) {
            return null;
        }
        LocalDate today = LocalDate.now(VN_ZONE);
        if (dob.isBefore(MIN_DOB) || dob.isAfter(today)) {
            return null;
        }
        if (dob.plusYears(18).isAfter(today)) {
            return null;
        }
        return dob;
    }

    /** Xac thuc ngay sinh >= 18 tuoi, nem IllegalArgumentException neu khong dat. */
    public static String requireValidAdultDob(String rawDob) {
        LocalDate parsed = parseAdultDob(rawDob);
        if (parsed == null) {
            throw new IllegalArgumentException(INVALID_DOB_MESSAGE);
        }
        return parsed.toString();
    }
}
