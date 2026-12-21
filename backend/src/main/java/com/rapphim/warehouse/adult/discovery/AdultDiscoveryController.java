package com.rapphim.warehouse.adult.discovery;

import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.ChannelSubscriptionResult;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommentView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommunityCommentCreateInput;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommunityCommentView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommunityMediaAsset;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommunityMediaUploadResult;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommunityPostCreateInput;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommunityPostLikeResult;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CommunityPostView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CreatorAnalyticsView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.CursorPageView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.HeartbeatResult;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.HistoryEntryView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.PinStatusView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.PublicVideoView;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.VideoDetailView;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService.LocalMediaResult;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService.PlaybackInfoView;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService.StreamedAssetResult;
import com.rapphim.warehouse.adult.gate.AdultGateInterceptor;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultWatchHistoryRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.FileSystemResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.net.URI;
import java.util.List;
import java.util.Map;

/**
 * REST API kham pha, tim kiem, phat HLS ky ten 5 phut, tuong tac,
 * lich su xem co lap va khoa PIN cho /phim18.
 */
@RestController
@RequestMapping("/api/v1/adult")
@Tag(name = "Adult 18+ Discovery & Playback", description = "Kham pha, tim kiem, phat stream ky ten va ca nhan hoa /phim18")
public class AdultDiscoveryController {

    private final AdultDiscoveryService discoveryService;
    private final AdultPlaybackService playbackService;

    public AdultDiscoveryController(
            AdultDiscoveryService discoveryService,
            AdultPlaybackService playbackService
    ) {
        this.discoveryService = discoveryService;
        this.playbackService = playbackService;
    }

    public record ProgressInput(int positionSec, int durationSec) {}

    public record HeartbeatInput(Integer watchDeltaSec) {}

    public record SubscribeInput(Boolean subscribe) {}

    public record CommentCreateInput(Long parentId, String body) {}

    public record PinInput(String pin) {}

    // ------------------------------------------------------------------ Discovery

    @GetMapping("/discovery/hero")
    @Operation(summary = "Danh sach video noi bat cho Hero /phim18")
    public ResponseEntity<ApiResponse<List<PublicVideoView>>> hero() {
        return ResponseEntity.ok(ApiResponse.ok(discoveryService.hero()));
    }

    @GetMapping("/discovery/now-watching")
    @Operation(summary = "Video dang co nhieu nguoi xem truc tiep (tuan thu co nowWatchingEnabled)")
    public ResponseEntity<ApiResponse<List<PublicVideoView>>> nowWatching() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.nowWatching()));
    }

    @GetMapping("/discovery/top-today")
    @Operation(summary = "Top video hom nay theo luot xem (tuan thu co topTodayEnabled)")
    public ResponseEntity<ApiResponse<List<PublicVideoView>>> topToday() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.topToday()));
    }

    @GetMapping("/discovery/new")
    @Operation(summary = "Danh sach video moi nhat")
    public ResponseEntity<ApiResponse<List<PublicVideoView>>> newest(
            @RequestParam(value = "limit", defaultValue = "20") int limit
    ) {
        return ResponseEntity.ok(ApiResponse.ok(discoveryService.newest(limit)));
    }

    @GetMapping("/discovery/reels")
    @Operation(summary = "Reels cursor feed theo co reelsEnabled")
    public ResponseEntity<ApiResponse<CursorPageView<PublicVideoView>>> reelsFeed(
            @RequestParam(value = "cursor", required = false) String cursor,
            @RequestParam(value = "limit", defaultValue = "12") int limit
    ) {
        return ResponseEntity.ok(ApiResponse.ok(discoveryService.reelsFeed(cursor, limit)));
    }

    @GetMapping(value = "/events", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    @Operation(summary = "Kenh SSE cap nhat now-watching va top-today cho /phim18")
    public SseEmitter events(HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-cache");
        response.setHeader("X-Accel-Buffering", "no");
        return discoveryService.subscribeEvents();
    }

    // ------------------------------------------------------------------ Catalog & Playback

    @GetMapping("/videos")
    @Operation(summary = "Danh muc va tim kiem khong dau video /phim18")
    public ResponseEntity<ApiResponse<CursorPageView<PublicVideoView>>> catalog(
            @RequestParam(value = "type", required = false) String type,
            @RequestParam(value = "category", required = false) String category,
            @RequestParam(value = "sort", defaultValue = "new") String sort,
            @RequestParam(value = "q", required = false) String q,
            @RequestParam(value = "cursor", required = false) String cursor,
            @RequestParam(value = "limit", defaultValue = "24") int limit
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.catalog(type, category, sort, q, cursor, limit)));
    }

    @GetMapping("/videos/{slug}")
    @Operation(summary = "Chi tiet video da xuat ban")
    public ResponseEntity<ApiResponse<VideoDetailView>> videoDetail(
            @PathVariable("slug") String slug,
            HttpServletRequest request
    ) {
        String userId = requireUserId(request);
        return ResponseEntity.ok(ApiResponse.ok(discoveryService.videoDetail(slug, userId)));
    }

    @GetMapping("/videos/{slug}/playback")
    @Operation(summary = "Cap stream token 5 phut ky ten cho index.m3u8, preview.mp4 va poster.jpg")
    public ResponseEntity<ApiResponse<PlaybackInfoView>> playback(
            @PathVariable("slug") String slug,
            @RequestParam(value = "ep", required = false) String ep,
            HttpServletRequest request
    ) {
        String userId = requireUserId(request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(playbackService.getPlaybackInfo(slug, userId, ep)));
    }

    @GetMapping("/stream/local/{videoId}/{filename}")
    @Operation(summary = "Phat video/poster cuc bo du phong voi xac thuc token hoac cong 18+")
    public ResponseEntity<Resource> streamLocalAsset(
            @PathVariable("videoId") long videoId,
            @PathVariable("filename") String filename,
            @RequestParam(value = "token", required = false) String streamToken,
            HttpServletRequest request
    ) {
        LocalMediaResult res = playbackService.serveLocalMedia(videoId, filename, streamToken, request);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(res.contentType()))
                .header("X-Content-Type-Options", "nosniff")
                .body(new FileSystemResource(res.filePath()));
    }

    @GetMapping("/stream/{streamToken}/{*asset}")
    @Operation(summary = "Proxy HLS playlist (viet lai segment) va tai nguyen phat bang HMAC token 5 phut")
    public ResponseEntity<Resource> streamAsset(
            @PathVariable("streamToken") String streamToken,
            @PathVariable("asset") String asset
    ) {
        StreamedAssetResult res = playbackService.streamAsset(streamToken, asset);
        if (res.redirectUrl() != null) {
            return ResponseEntity.status(HttpStatus.FOUND)
                    .location(URI.create(res.redirectUrl()))
                    .cacheControl(CacheControl.noStore())
                    .build();
        }
        ResponseEntity.BodyBuilder builder = ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(res.contentType()))
                .header("X-Content-Type-Options", "nosniff");
        if (res.contentLength() >= 0) {
            builder.contentLength(res.contentLength());
        }
        if (res.filePath() != null) {
            return builder.body(new FileSystemResource(res.filePath()));
        }
        if (res.streamResource() != null) {
            return builder.body(res.streamResource());
        }
        return builder.body(new ByteArrayResource(res.bytes() != null ? res.bytes() : new byte[0]));
    }

    // ------------------------------------------------------------------ Reactions, Progress, Heartbeat, Comments

    @PostMapping("/videos/{id}/like")
    @Operation(summary = "Thich video 18+")
    public ResponseEntity<ApiResponse<PublicVideoView>> like(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.setReaction(id, requireUserId(request), "like")));
    }

    @DeleteMapping("/videos/{id}/like")
    @Operation(summary = "Bo thich video 18+")
    public ResponseEntity<ApiResponse<PublicVideoView>> unlike(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.setReaction(id, requireUserId(request), null)));
    }

    @PostMapping("/videos/{id}/dislike")
    @Operation(summary = "Khong thich video 18+")
    public ResponseEntity<ApiResponse<PublicVideoView>> dislike(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.setReaction(id, requireUserId(request), "dislike")));
    }

    @DeleteMapping("/videos/{id}/dislike")
    @Operation(summary = "Bo khong thich video 18+")
    public ResponseEntity<ApiResponse<PublicVideoView>> undislike(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.setReaction(id, requireUserId(request), null)));
    }

    @PostMapping("/videos/{id}/favorite")
    @Operation(summary = "Them video vao danh sach yeu thich 18+")
    public ResponseEntity<ApiResponse<Map<String, Object>>> favorite(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.setFavorite(id, requireUserId(request), true)));
    }

    @DeleteMapping("/videos/{id}/favorite")
    @Operation(summary = "Bo video khoi danh sach yeu thich 18+")
    public ResponseEntity<ApiResponse<Map<String, Object>>> unfavorite(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.setFavorite(id, requireUserId(request), false)));
    }

    @PostMapping("/videos/{id}/progress")
    @Operation(summary = "Luu tien do xem rieng cua phan he 18+ (tach biet /phimhay)")
    public ResponseEntity<ApiResponse<AdultWatchHistoryRecord>> progress(
            @PathVariable("id") long id,
            @RequestBody(required = false) ProgressInput body,
            HttpServletRequest request
    ) {
        int pos = body != null ? body.positionSec() : 0;
        int dur = body != null ? body.durationSec() : 0;
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.recordProgress(id, requireUserId(request), pos, dur)));
    }

    @PostMapping("/videos/{id}/heartbeat")
    @Operation(summary = "Cap nhat presence dang xem (ZSET/memory), thoi luong xem va luot xem trong ngay")
    public ResponseEntity<ApiResponse<HeartbeatResult>> heartbeat(
            @PathVariable("id") long id,
            @RequestBody(required = false) HeartbeatInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(
                discoveryService.heartbeat(id, requireUserId(request), body != null ? body.watchDeltaSec() : null)));
    }

    @PostMapping("/channels/{handle}/subscribe")
    @Operation(summary = "Theo doi hoac huy theo doi kenh nguoi dong gop")
    public ResponseEntity<ApiResponse<ChannelSubscriptionResult>> subscribeChannel(
            @PathVariable("handle") String handle,
            @RequestBody(required = false) SubscribeInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.toggleChannelSubscription(
                        requireUserId(request), handle, body != null ? body.subscribe() : null)));
    }

    @GetMapping("/me/analytics")
    @Operation(summary = "Thong ke kenh nguoi sang tao theo khoang thoi gian (today, 7d, 30d, 365d)")
    public ResponseEntity<ApiResponse<CreatorAnalyticsView>> creatorAnalytics(
            @RequestParam(value = "range", defaultValue = "7d") String range,
            @RequestParam(value = "q", required = false) String q,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.getCreatorAnalytics(
                        requireUserId(request), range, q)));
    }

    @GetMapping("/videos/{id}/comments")
    @Operation(summary = "Danh sach binh luan hien thi cua video")
    public ResponseEntity<ApiResponse<List<CommentView>>> listComments(@PathVariable("id") long id) {
        return ResponseEntity.ok(ApiResponse.ok(discoveryService.listComments(id)));
    }

    @PostMapping("/videos/{id}/comments")
    @Operation(summary = "Dang binh luan moi (co bo loc BannedTerm)")
    public ResponseEntity<ApiResponse<CommentView>> addComment(
            @PathVariable("id") long id,
            @RequestBody(required = false) CommentCreateInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok(ApiResponse.ok(discoveryService.addComment(
                id,
                requireUserId(request),
                body != null ? body.parentId() : null,
                body != null ? body.body() : ""
        )));
    }

    @DeleteMapping("/comments/{id}")
    @Operation(summary = "Xoa binh luan cua chinh minh")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteComment(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        discoveryService.deleteComment(id, requireUserId(request));
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "id", id)));
    }

    // ------------------------------------------------------------------ Me: History, Favorites & PIN

    @GetMapping("/me/history")
    @Operation(summary = "Lich su xem rieng cua /phim18")
    public ResponseEntity<ApiResponse<List<HistoryEntryView>>> history(HttpServletRequest request) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.listHistory(requireUserId(request))));
    }

    @DeleteMapping("/me/history/{id}")
    @Operation(summary = "Xoa mot muc lich su xem /phim18")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteHistoryItem(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        discoveryService.deleteHistoryItem(requireUserId(request), id);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("deleted", true, "videoId", id)));
    }

    @DeleteMapping("/me/history")
    @Operation(summary = "Xoa toan bo lich su xem /phim18")
    public ResponseEntity<ApiResponse<Map<String, Object>>> clearHistory(HttpServletRequest request) {
        int removed = discoveryService.clearHistory(requireUserId(request));
        return ResponseEntity.ok(ApiResponse.ok(Map.of("cleared", true, "removedCount", removed)));
    }

    @GetMapping("/me/favorites")
    @Operation(summary = "Danh sach video yeu thich rieng cua /phim18")
    public ResponseEntity<ApiResponse<List<PublicVideoView>>> favorites(HttpServletRequest request) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.listFavorites(requireUserId(request))));
    }

    @GetMapping("/me/pin/status")
    @Operation(summary = "Kiem tra trang thai khoa PIN 4-6 so cua /phim18")
    public ResponseEntity<ApiResponse<PinStatusView>> pinStatus(HttpServletRequest request) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.getPinStatus(requireUserId(request))));
    }

    @PostMapping("/me/pin/set")
    @Operation(summary = "Dat hoac doi ma PIN 4-6 so")
    public ResponseEntity<ApiResponse<PinStatusView>> setPin(
            @RequestBody(required = false) PinInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.setPin(
                        requireUserId(request), body != null ? body.pin() : null)));
    }

    @PostMapping("/me/pin/verify")
    @Operation(summary = "Xac minh ma PIN 4-6 so")
    public ResponseEntity<ApiResponse<Map<String, Object>>> verifyPin(
            @RequestBody(required = false) PinInput body,
            HttpServletRequest request
    ) {
        boolean ok = discoveryService.verifyPin(
                requireUserId(request), body != null ? body.pin() : null);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("verified", ok)));
    }

    @DeleteMapping("/me/pin")
    @Operation(summary = "Go bo khoa PIN /phim18")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deletePin(
            @RequestBody(required = false) PinInput body,
            HttpServletRequest request
    ) {
        discoveryService.clearPin(requireUserId(request), body != null ? body.pin() : null);
        return ResponseEntity.ok(ApiResponse.ok(Map.of("cleared", true)));
    }

    @GetMapping("/community/posts")
    @Operation(summary = "Danh sach bai viet cong dong /phim18")
    public ResponseEntity<ApiResponse<List<CommunityPostView>>> listCommunityPosts(
            @RequestParam(value = "limit", defaultValue = "30") int limit,
            @RequestParam(value = "beforeId", required = false) Long beforeId,
            HttpServletRequest request
    ) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        String userId = attr != null ? attr.toString() : null;
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.listCommunityPosts(userId, limit, beforeId)));
    }

    @PostMapping("/community/posts")
    @Operation(summary = "Dang bai viet moi vao cong dong /phim18")
    public ResponseEntity<ApiResponse<CommunityPostView>> createCommunityPost(
            @RequestBody(required = false) CommunityPostCreateInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.createCommunityPost(requireUserId(request), body)));
    }

    @PostMapping(value = "/community/posts/media", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Tai len mot anh dinh kem bai viet cong dong /phim18 (JPEG/PNG/WEBP/GIF, toi da 5MB)")
    public ResponseEntity<ApiResponse<CommunityMediaUploadResult>> uploadCommunityMedia(
            @RequestParam("file") MultipartFile file,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .header("X-Robots-Tag", "noindex, nofollow")
                .body(ApiResponse.ok(discoveryService.uploadCommunityImage(requireUserId(request), file)));
    }

    @GetMapping("/community/posts/media/{fileName}")
    @Operation(summary = "Phuc vu anh dinh kem bai viet cong dong /phim18 (chong path traversal)")
    public ResponseEntity<Resource> serveCommunityMedia(
            @PathVariable("fileName") String fileName,
            HttpServletRequest request
    ) {
        requireUserId(request);
        CommunityMediaAsset asset = discoveryService.serveCommunityImage(fileName);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .contentType(MediaType.parseMediaType(asset.contentType()))
                .header("X-Content-Type-Options", "nosniff")
                .header("X-Robots-Tag", "noindex, nofollow")
                .body(new ByteArrayResource(asset.bytes()));
    }

    @DeleteMapping("/community/posts/{id}")
    @Operation(summary = "Xoa bai viet cong dong (tac gia hoac Mod/Admin)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteCommunityPost(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        discoveryService.deleteCommunityPost(requireUserId(request), id);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("deleted", true, "id", id)));
    }

    @GetMapping("/community/posts/{id}/comments")
    @Operation(summary = "Danh sach binh luan bai viet cong dong /phim18")
    public ResponseEntity<ApiResponse<List<CommunityCommentView>>> listCommunityComments(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        String userId = attr != null ? attr.toString() : null;
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.listCommunityComments(id, userId)));
    }

    @PostMapping("/community/posts/{id}/comments")
    @Operation(summary = "Them binh luan hoac tra loi (2 cap) vao bai viet cong dong /phim18")
    public ResponseEntity<ApiResponse<CommunityCommentView>> addCommunityComment(
            @PathVariable("id") long id,
            @RequestBody(required = false) CommunityCommentCreateInput body,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.addCommunityComment(requireUserId(request), id, body)));
    }

    @DeleteMapping("/community/posts/{id}/comments/{commentId}")
    @Operation(summary = "Xoa binh luan bai viet cong dong (tac gia hoac Mod/Admin)")
    public ResponseEntity<ApiResponse<Map<String, Object>>> deleteCommunityComment(
            @PathVariable("id") long id,
            @PathVariable("commentId") long commentId,
            HttpServletRequest request
    ) {
        int remaining = discoveryService.deleteCommunityComment(requireUserId(request), id, commentId);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(Map.of("deleted", true, "id", commentId, "commentCount", remaining)));
    }

    @PostMapping("/community/posts/{id}/like")
    @Operation(summary = "Thich hoac bo thich bai viet cong dong /phim18")
    public ResponseEntity<ApiResponse<CommunityPostLikeResult>> likeCommunityPost(
            @PathVariable("id") long id,
            HttpServletRequest request
    ) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(discoveryService.toggleCommunityPostLike(requireUserId(request), id)));
    }

    private static String requireUserId(HttpServletRequest request) {
        Object attr = request.getAttribute(AdultGateInterceptor.ATTR_ADULT_USER_ID);
        if (attr == null || attr.toString().isBlank()) {
            throw new AdultStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED",
                    "Vui lòng đăng nhập và xác nhận 18+.");
        }
        return attr.toString();
    }
}
