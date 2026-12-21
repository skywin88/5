package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.MovieOverride;
import com.rapphim.warehouse.service.AdminStateService.PublicPlacementsResponse;
import com.rapphim.warehouse.service.AdminStateService.PublicSitePayload;
import com.rapphim.warehouse.service.MovieLogoCatalogService;
import com.rapphim.warehouse.service.MovieLogoCatalogService.MovieLogoEntry;
import com.rapphim.warehouse.service.MovieViewService;
import com.rapphim.warehouse.service.MovieViewService.Top10Response;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioService;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;

/**
 * Cac endpoint cong khai (ten trung tinh) tra cau hinh giao dien, Studio, thong bao va
 * vi tri quang cao da loc theo thiet bi/lich/VIP/quoc gia. Khong cache lau de thay doi trong
 * Admin phan anh ngay ra giao dien nguoi xem.
 */
@RestController
@RequestMapping("/api/v1")
@Tag(name = "Layout & Site Config", description = "Cau hinh giao dien va vi tri quang cao cong khai")
public class PublicLayoutController {

    private static final int MAX_VAST_BYTES = 512 * 1024;
    private static final HttpClient VAST_HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(5))
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();

    private final AdminStateService adminState;
    private final ObjectProvider<AdminUsersService> adminUsersProvider;
    private final ObjectProvider<AdminStudioService> studioProvider;
    private final ObjectProvider<MovieLogoCatalogService> logoCatalogProvider;
    private final ObjectProvider<MovieViewService> movieViewProvider;

    public PublicLayoutController(AdminStateService adminState,
                                ObjectProvider<AdminUsersService> adminUsersProvider) {
        this(adminState, adminUsersProvider, null, null, null);
    }

    public PublicLayoutController(AdminStateService adminState,
                                ObjectProvider<AdminUsersService> adminUsersProvider,
                                ObjectProvider<AdminStudioService> studioProvider) {
        this(adminState, adminUsersProvider, studioProvider, null, null);
    }

    public PublicLayoutController(AdminStateService adminState,
                                ObjectProvider<AdminUsersService> adminUsersProvider,
                                ObjectProvider<AdminStudioService> studioProvider,
                                ObjectProvider<MovieLogoCatalogService> logoCatalogProvider) {
        this(adminState, adminUsersProvider, studioProvider, logoCatalogProvider, null);
    }

    @Autowired
    public PublicLayoutController(AdminStateService adminState,
                                ObjectProvider<AdminUsersService> adminUsersProvider,
                                ObjectProvider<AdminStudioService> studioProvider,
                                ObjectProvider<MovieLogoCatalogService> logoCatalogProvider,
                                ObjectProvider<MovieViewService> movieViewProvider) {
        this.adminState = adminState;
        this.adminUsersProvider = adminUsersProvider;
        this.studioProvider = studioProvider;
        this.logoCatalogProvider = logoCatalogProvider;
        this.movieViewProvider = movieViewProvider;
    }

    @GetMapping("/layout/placements")
    @Operation(summary = "Danh sach quang cao dang hoat dong da loc theo thiet bi, duong dan, VIP va quoc gia")
    public ResponseEntity<ApiResponse<PublicPlacementsResponse>> placements(
            @RequestParam(defaultValue = "desktop") String device,
            @RequestParam(defaultValue = "/") String path,
            @RequestHeader(value = "X-Viewer-Token", required = false) String viewerToken,
            @RequestHeader(value = "CF-IPCountry", required = false) String countryCode) {
        AdminUsersService users = adminUsersProvider != null ? adminUsersProvider.getIfAvailable() : null;
        boolean effectiveVip = users != null && users.isViewerVipActive(viewerToken);
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(adminState.publicPlacements(device, path, effectiveVip, countryCode)));
    }

    @GetMapping("/layout/vast-proxy")
    @Operation(summary = "Tai VAST/VMAP XML qua proxy may chu (chan CORS va SSRF)")
    public ResponseEntity<String> vastProxy(@RequestParam String url) {
        URI currentUri = OutboundUrlGuard.requirePublicHttpUrl(url);
        try {
            HttpResponse<InputStream> resp = fetchVastFollowingSafeRedirects(currentUri, 2);
            try (InputStream body = resp.body()) {
                if (resp.statusCode() < 200 || resp.statusCode() >= 300) {
                    return ResponseEntity.status(502).cacheControl(CacheControl.noStore()).body("");
                }
                long contentLen = resp.headers().firstValueAsLong("Content-Length").orElse(-1L);
                if (contentLen > MAX_VAST_BYTES) {
                    return ResponseEntity.status(502).cacheControl(CacheControl.noStore()).body("");
                }
                byte[] raw = readStreamBounded(body, MAX_VAST_BYTES);
                if (raw == null || raw.length == 0) {
                    return ResponseEntity.status(502).cacheControl(CacheControl.noStore()).body("");
                }
                String xml = new String(raw, StandardCharsets.UTF_8).trim();
                if (!xml.startsWith("<")) {
                    return ResponseEntity.status(502).cacheControl(CacheControl.noStore()).body("");
                }
                return ResponseEntity.ok()
                        .contentType(MediaType.APPLICATION_XML)
                        .cacheControl(CacheControl.noStore())
                        .body(xml);
            }
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            return ResponseEntity.status(502).cacheControl(CacheControl.noStore()).body("");
        } catch (Exception ex) {
            return ResponseEntity.status(502).cacheControl(CacheControl.noStore()).body("");
        }
    }

    public static byte[] readStreamBounded(InputStream in, int maxBytes) throws IOException {
        if (in == null) {
            return null;
        }
        // Chi doc toi da maxBytes + 1 byte de tu choi payload qua lon ma khong cap phat heap vo han
        byte[] raw = in.readNBytes(maxBytes + 1);
        if (raw.length > maxBytes) {
            return null;
        }
        return raw;
    }

    private static HttpResponse<InputStream> fetchVastFollowingSafeRedirects(URI uri, int hopsLeft) throws Exception {
        HttpRequest req = HttpRequest.newBuilder(uri)
                .timeout(Duration.ofSeconds(5))
                .header("Accept", "application/xml, text/xml, */*")
                .header("User-Agent", "Mozilla/5.0 RapPhimVastProxy/1.0")
                .GET()
                .build();
        HttpResponse<InputStream> resp = VAST_HTTP.send(req, HttpResponse.BodyHandlers.ofInputStream());
        if (hopsLeft > 0 && resp.statusCode() >= 300 && resp.statusCode() < 400) {
            String loc = resp.headers().firstValue("Location").orElse(null);
            if (loc != null && !loc.isBlank()) {
                try (InputStream ignored = resp.body()) {
                    // Dong luong redirect truoc khi theo URL tiep theo
                }
                URI next = OutboundUrlGuard.requirePublicHttpUrl(uri.resolve(loc.trim()).toString());
                return fetchVastFollowingSafeRedirects(next, hopsLeft - 1);
            }
        }
        return resp;
    }

    @PostMapping("/layout/telemetry")
    @Operation(summary = "Ghi nhan luot hien thi hoac bam quang cao")
    public ResponseEntity<ApiResponse<Void>> telemetry(@RequestBody TelemetryBody body) {
        if (body != null) {
            adminState.recordAdTelemetry(body.id(), body.t());
        }
        return ResponseEntity.ok(ApiResponse.ok(null));
    }

    @GetMapping("/site/config")
    @Operation(summary = "Cau hinh thuong hieu, logo, thong bao, Studio va bao tri cong khai")
    public ResponseEntity<ApiResponse<PublicSitePayload>> siteConfig() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(adminState.publicSitePayload()));
    }

    @GetMapping("/studio/public")
    @Operation(summary = "Cau hinh Studio da xuat ban cho SSR trang nguoi xem")
    public ResponseEntity<ApiResponse<StudioConfig>> publicStudio() {
        AdminStudioService studio = studioProvider != null ? studioProvider.getIfAvailable() : null;
        StudioConfig config = studio != null ? studio.publicStudio() : StudioConfig.defaults();
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(config));
    }

    @GetMapping("/public/top10")
    @Operation(summary = "Danh sach Top 10 Bo Phim Hay Nhat da dong bo tu Admin & luot xem")
    public ResponseEntity<ApiResponse<Top10Response>> publicTop10() {
        MovieViewService viewSvc = movieViewProvider != null ? movieViewProvider.getIfAvailable() : null;
        Top10Response payload = viewSvc != null
                ? viewSvc.resolveTop10()
                : new Top10Response(true, "Top 10 Bộ Phim Hay Nhất", "", "hybrid_auto", List.of());
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(ApiResponse.ok(payload));
    }

    @GetMapping("/public/logos/{provider}/{slug}")
    @Operation(summary = "Phan giai URL logo tua de TMDB theo tung phim (tu dong cap nhat neu chua co)")
    public ResponseEntity<ApiResponse<PublicMovieLogoResponse>> publicMovieLogo(
            @PathVariable String provider,
            @PathVariable String slug) {
        String key = MovieLogoCatalogService.buildKey(provider, slug);
        MovieOverride ov = adminState.movieOverridesMap().get(key);
        if (ov != null && "none".equalsIgnoreCase(ov.titleLogoMode())) {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .body(ApiResponse.ok(new PublicMovieLogoResponse(key, "", ov.tmdbId(), ov.tmdbType(), "disabled")));
        }
        if (ov != null && ov.customTitleLogo() != null && !ov.customTitleLogo().isBlank()) {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .body(ApiResponse.ok(new PublicMovieLogoResponse(
                            key, ov.customTitleLogo().trim(), ov.tmdbId(), ov.tmdbType(), "custom")));
        }
        MovieLogoCatalogService catalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        if (catalog == null) {
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .body(ApiResponse.ok(new PublicMovieLogoResponse(key, "", "", "", "missing")));
        }
        MovieLogoEntry entry = catalog.resolvePublicLazy(provider, slug);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(new PublicMovieLogoResponse(
                        entry.key(), entry.logoUrl(), entry.tmdbId(), entry.mediaType(), entry.status())));
    }

    public record PublicMovieLogoResponse(String key, String logoUrl, String tmdbId, String mediaType, String status) {}

    public record TelemetryBody(String id, String t) {}
}
