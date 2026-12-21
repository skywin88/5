package com.rapphim.warehouse.adult.uploader;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.uploader.AdultUploaderService.AccountProfilePatchInput;
import com.rapphim.warehouse.adult.uploader.AdultUploaderService.UploaderStatusView;
import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

/**
 * API dang ky quyen nguoi dong gop 18+ (khong thu thap anh CCCD/selfie).
 */
@RestController
@RequestMapping("/api/v1/adult")
@Tag(name = "Adult 18+ Uploader", description = "Dang ky va quan ly ho so nguoi dong gop 18+")
public class AdultUploaderController {

    private final AdultUploaderService uploaderService;

    public AdultUploaderController(AdultUploaderService uploaderService) {
        this.uploaderService = uploaderService;
    }

    public record ApplyResponse(long applicationId, String status, String kycPurgeAt) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ApplyInput(String fullName, String email, Boolean agreedTerms, Boolean termsAccepted) {}

    @PostMapping(value = "/uploader/apply", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Dang ky quyen nguoi dong gop 18+ (multipart khong bat buoc tep dinh kem)")
    public ResponseEntity<ApiResponse<ApplyResponse>> apply(
            @RequestParam("fullName") String fullName,
            @RequestParam("email") String email,
            @RequestParam(value = "agreedTerms", defaultValue = "false") boolean agreedTerms,
            @RequestParam(value = "termsAccepted", defaultValue = "false") boolean termsAccepted,
            @RequestPart(value = "idDoc", required = false) MultipartFile idDoc,
            @RequestPart(value = "selfie", required = false) MultipartFile selfie,
            HttpServletRequest request
    ) {
        String userId = currentUserId(request);
        UploaderApplicationRecord rec = uploaderService.apply(
                userId, fullName, email, agreedTerms || termsAccepted, idDoc, selfie);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(new ApplyResponse(rec.id(), rec.status(), rec.kycPurgeAt())));
    }

    @PostMapping(value = "/uploader/apply", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Operation(summary = "Dang ky quyen nguoi dong gop 18+ bang JSON")
    public ResponseEntity<ApiResponse<ApplyResponse>> applyJson(
            @RequestBody(required = false) ApplyInput body,
            HttpServletRequest request
    ) {
        String userId = currentUserId(request);
        UploaderApplicationRecord rec = uploaderService.apply(
                userId,
                body != null ? body.fullName() : "",
                body != null ? body.email() : "",
                body != null && (Boolean.TRUE.equals(body.agreedTerms()) || Boolean.TRUE.equals(body.termsAccepted()))
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(new ApplyResponse(rec.id(), rec.status(), rec.kycPurgeAt())));
    }

    @PostMapping(value = "/uploader-apps", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Dang ky ho so nguoi dong gop va tra ve trang thai tai khoan moi nhat (multipart)")
    public ResponseEntity<ApiResponse<UploaderStatusView>> submitUploaderApp(
            @RequestParam("fullName") String fullName,
            @RequestParam("email") String email,
            @RequestParam(value = "agreedTerms", defaultValue = "false") boolean agreedTerms,
            @RequestParam(value = "termsAccepted", defaultValue = "false") boolean termsAccepted,
            @RequestPart(value = "idDoc", required = false) MultipartFile idDoc,
            @RequestPart(value = "selfie", required = false) MultipartFile selfie,
            HttpServletRequest request
    ) {
        String userId = currentUserId(request);
        uploaderService.apply(userId, fullName, email, agreedTerms || termsAccepted, idDoc, selfie);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploaderService.me(userId)));
    }

    @PostMapping(value = "/uploader-apps", consumes = MediaType.APPLICATION_JSON_VALUE)
    @Operation(summary = "Dang ky ho so nguoi dong gop va tra ve trang thai tai khoan moi nhat (JSON)")
    public ResponseEntity<ApiResponse<UploaderStatusView>> submitUploaderAppJson(
            @RequestBody(required = false) ApplyInput body,
            HttpServletRequest request
    ) {
        String userId = currentUserId(request);
        uploaderService.apply(
                userId,
                body != null ? body.fullName() : "",
                body != null ? body.email() : "",
                body != null && (Boolean.TRUE.equals(body.agreedTerms()) || Boolean.TRUE.equals(body.termsAccepted()))
        );
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploaderService.me(userId)));
    }

    @GetMapping({"/uploader/me", "/account/status"})
    @Operation(summary = "Xem trang thai tai khoan va ho so nguoi dong gop cua toi")
    public ResponseEntity<ApiResponse<UploaderStatusView>> me(HttpServletRequest request) {
        String userId = currentUserId(request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploaderService.me(userId)));
    }

    @PatchMapping("/account/profile")
    @Operation(summary = "Cap nhat ten hien thi va ho so xa hoi dong bo voi trang ca nhan")
    public ResponseEntity<ApiResponse<UploaderStatusView>> patchAccountProfile(
            @RequestBody(required = false) AccountProfilePatchInput body,
            HttpServletRequest request
    ) {
        String userId = currentUserId(request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploaderService.updateAccountProfile(userId, body)));
    }

    private static String currentUserId(HttpServletRequest request) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        return attr != null ? attr.toString() : null;
    }
}
