package com.rapphim.warehouse.adult.worker;

import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultTranscodeJobRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.worker.AdultWorkerService.NextJobPayload;
import com.rapphim.warehouse.adult.worker.AdultWorkerService.WorkerCompleteInput;
import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.util.Optional;

/**
 * Endpoint noi bo danh cho worker transcode HLS (/api/v1/internal/adult/worker/**),
 * xac thuc bang HMAC-SHA256 kem cua so chong phat lai +/-300 giay.
 */
@RestController
@RequestMapping("/api/v1/internal/adult/worker")
@Tag(name = "Adult 18+ Worker", description = "API noi bo worker transcode HLS duoc bao ve bang HMAC-SHA256")
public class AdultWorkerController {

    private final AdultWorkerAuthService authService;
    private final AdultWorkerService workerService;
    private final ObjectMapper mapper;

    public AdultWorkerController(
            AdultWorkerAuthService authService,
            AdultWorkerService workerService,
            ObjectMapper mapper
    ) {
        this.authService = authService;
        this.workerService = workerService;
        this.mapper = mapper;
    }

    public record NextJobRequest(String workerId) {}

    public record FailJobRequest(String error) {}

    @PostMapping("/next")
    @Operation(summary = "Nhan cong viec transcode tiep theo tu hang doi (204 neu rong)")
    public ResponseEntity<ApiResponse<NextJobPayload>> next(
            @RequestHeader(value = AdultWorkerAuthService.HEADER_TIMESTAMP, required = false) String ts,
            @RequestHeader(value = AdultWorkerAuthService.HEADER_SIGNATURE, required = false) String sig,
            @RequestBody(required = false) byte[] rawBytes
    ) {
        String rawBody = toUtf8(rawBytes);
        authService.verifyOrThrow(ts, sig, rawBody);
        NextJobRequest req = parseOrNull(rawBody, NextJobRequest.class);
        Optional<NextJobPayload> claimed = workerService.claimNextJob(req != null ? req.workerId() : "worker");
        if (claimed.isEmpty()) {
            return ResponseEntity.noContent().cacheControl(CacheControl.noStore()).build();
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(claimed.get()));
    }

    @PostMapping("/jobs/{jobId}/complete")
    @Operation(summary = "Bao cao hoan tat job transcode va chuyen trang thai kiem duyet / xuat ban")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> complete(
            @PathVariable("jobId") long jobId,
            @RequestHeader(value = AdultWorkerAuthService.HEADER_TIMESTAMP, required = false) String ts,
            @RequestHeader(value = AdultWorkerAuthService.HEADER_SIGNATURE, required = false) String sig,
            @RequestBody(required = false) byte[] rawBytes
    ) {
        String rawBody = toUtf8(rawBytes);
        authService.verifyOrThrow(ts, sig, rawBody);
        WorkerCompleteInput input = parseOrNull(rawBody, WorkerCompleteInput.class);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(workerService.completeJob(jobId, input)));
    }

    @PostMapping("/jobs/{jobId}/fail")
    @Operation(summary = "Bao cao job transcode that bai (< 3 lan dua lai hang doi, >= 3 lan danh dau PROCESSING_FAILED)")
    public ResponseEntity<ApiResponse<AdultTranscodeJobRecord>> fail(
            @PathVariable("jobId") long jobId,
            @RequestHeader(value = AdultWorkerAuthService.HEADER_TIMESTAMP, required = false) String ts,
            @RequestHeader(value = AdultWorkerAuthService.HEADER_SIGNATURE, required = false) String sig,
            @RequestBody(required = false) byte[] rawBytes
    ) {
        String rawBody = toUtf8(rawBytes);
        authService.verifyOrThrow(ts, sig, rawBody);
        FailJobRequest req = parseOrNull(rawBody, FailJobRequest.class);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(workerService.failJob(jobId, req != null ? req.error() : "")));
    }

    private static String toUtf8(byte[] bytes) {
        return bytes == null ? "" : new String(bytes, StandardCharsets.UTF_8);
    }

    private <T> T parseOrNull(String rawBody, Class<T> type) {
        if (rawBody == null || rawBody.isBlank()) {
            return null;
        }
        try {
            return mapper.readValue(rawBody, type);
        } catch (Exception ex) {
            throw new IllegalArgumentException("Payload JSON worker không hợp lệ.");
        }
    }
}
