package com.rapphim.warehouse.adult.gate;

/**
 * Hop dong mo rong xac minh do tuoi 18+ cho phan he /phim18.
 */
public interface AgeVerificationProvider {

    /** Dinh danh phuong thuc xac minh (vi du: self_declared, ekyc). */
    String method();

    /** Kiem tra dieu kien du 18 tuoi tu du lieu nguoi dung cung cap. */
    VerificationResult verify(VerificationRequest request);

    record VerificationRequest(
            String userId,
            String dob,
            boolean selfDeclaredAdult
    ) {}

    record VerificationResult(
            boolean verified,
            String normalizedDob,
            String reason
    ) {}
}
