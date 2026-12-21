package com.rapphim.warehouse.adult.upload;

import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.upload.AdultUploadService.DeclarationInput;
import com.rapphim.warehouse.adult.upload.AdultUploadService.PartUrlsResult;
import com.rapphim.warehouse.adult.upload.AdultUploadService.SubmitResult;
import com.rapphim.warehouse.adult.upload.AdultUploadService.UploadCompleteInput;
import com.rapphim.warehouse.adult.upload.AdultUploadService.UploadInitInput;
import com.rapphim.warehouse.adult.upload.AdultUploadService.UploadInitResult;
import com.rapphim.warehouse.adult.upload.AdultUploadService.VideoMetadataPatchInput;
import com.rapphim.warehouse.adult.upload.AdultUploadService.VideoSubmitInput;
import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PatchMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RequestPart;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;

import java.util.List;
import java.util.Map;

/**
 * API tai len video 18+ va quan ly danh sach video cua nguoi dong gop.
 */
@RestController
@RequestMapping("/api/v1/adult")
@Tag(name = "Adult 18+ Upload", description = "Danh muc, khoi tao multipart R2, poster, cam ket va quan ly video cua toi")
public class AdultUploadController {

    private final AdultUploadService uploadService;

    public AdultUploadController(AdultUploadService uploadService) {
        this.uploadService = uploadService;
    }

    public record PartUrlsRequest(List<Integer> partNumbers) {}

    @GetMapping("/categories")
    @Operation(summary = "Danh sach danh muc hoat dong cua phan he 18+ (mac dinh an Hentai cho user thuong)")
    public ResponseEntity<ApiResponse<List<AdultCategoryRecord>>> categories(
            @RequestParam(value = "includeHentai", defaultValue = "false") boolean includeHentai
    ) {
        return ResponseEntity.ok(ApiResponse.ok(uploadService.listCategories(includeHentai)));
    }

    @PostMapping({"/upload/init", "/videos/presign"})
    @Operation(summary = "Khoi tao phien tai video len R2 hoac fallback cuc bo (chi cho phep REELS va MOVIE_18)")
    public ResponseEntity<ApiResponse<UploadInitResult>> initUpload(
            @RequestBody(required = false) UploadInitInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.initUpload(currentUserId(request), body)));
    }

    @PostMapping(value = {"/upload/{id}/upload-local", "/videos/{id}/upload-local"}, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai tep video truc tiep len luu tru cuc bo khi R2 chua cau hinh")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> uploadLocal(
            @PathVariable("id") long id,
            @RequestPart("file") MultipartFile file,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.uploadLocal(currentUserId(request), id, file)));
    }

    @PostMapping("/upload/{id}/part-urls")
    @Operation(summary = "Cap presigned URL bo sung cho cac phan (part) multipart upload")
    public ResponseEntity<ApiResponse<PartUrlsResult>> partUrls(
            @PathVariable("id") long id,
            @RequestBody(required = false) PartUrlsRequest body,
            HttpServletRequest request
    ) {
        List<Integer> parts = body != null ? body.partNumbers() : List.of();
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.issuePartUrls(currentUserId(request), id, parts)));
    }

    @PostMapping("/upload/{id}/complete")
    @Operation(summary = "Hoan tat multipart upload va kiem tra SHA-256 voi danh sach blocked_hash")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> complete(
            @PathVariable("id") long id,
            @RequestBody(required = false) UploadCompleteInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.completeUpload(currentUserId(request), id, body)));
    }

    @PostMapping(value = {"/upload/{id}/poster", "/videos/{id}/poster"}, consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai anh bia (poster) tuy chon cho video")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> poster(
            @PathVariable("id") long id,
            @RequestPart("file") MultipartFile file,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.uploadPoster(currentUserId(request), id, file)));
    }

    @PostMapping("/upload/{id}/declaration")
    @Operation(summary = "Xac nhan 4 cam ket phap ly va do tuoi 18+ cho video")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> declaration(
            @PathVariable("id") long id,
            @RequestBody(required = false) DeclarationInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.saveDeclaration(currentUserId(request), id, body)));
    }

    @PostMapping({"/upload/{id}/submit", "/videos/{id}/submit"})
    @Operation(summary = "Gui video vao hang doi transcode va kiem duyet")
    public ResponseEntity<ApiResponse<SubmitResult>> submit(
            @PathVariable("id") long id,
            @RequestBody(required = false) VideoSubmitInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.submit(currentUserId(request), id, body)));
    }

    @PostMapping("/videos/{id}/resubmit")
    @Operation(summary = "Cap nhat thong tin va gui duyet lai video")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> resubmit(
            @PathVariable("id") long id,
            @RequestBody(required = false) VideoMetadataPatchInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.resubmit(currentUserId(request), id, body)));
    }

    @GetMapping({"/me/videos", "/videos/mine"})
    @Operation(summary = "Danh sach video da tai len cua toi")
    public ResponseEntity<ApiResponse<List<AdultVideoRecord>>> myVideos(HttpServletRequest request) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.listMyVideos(currentUserId(request))));
    }

    @PatchMapping({"/me/videos/{id}", "/videos/{id}"})
    @Operation(summary = "Cap nhat thong tin video o trang thai DRAFT hoac CHANGES_REQUESTED")
    public ResponseEntity<ApiResponse<AdultVideoRecord>> patchMyVideo(
            @PathVariable("id") long id,
            @RequestBody(required = false) VideoMetadataPatchInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(uploadService.updateMyVideo(currentUserId(request), id, body)));
    }

    @DeleteMapping({"/me/videos/{id}", "/videos/{id}"})
    @Operation(summary = "Xoa mem video cua toi va don tep tho neu co")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteMyVideo(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        uploadService.deleteMyVideo(currentUserId(request), id);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("deleted", true, "id", id)));
    }

    private static String currentUserId(HttpServletRequest request) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        return attr != null ? attr.toString() : null;
    }
}
