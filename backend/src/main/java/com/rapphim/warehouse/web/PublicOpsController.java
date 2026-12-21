package com.rapphim.warehouse.web;

import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.AdultSeoDetail;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService.AdultSeoEntry;
import com.rapphim.warehouse.common.ApiError;
import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.service.ShortDramaService;
import com.rapphim.warehouse.service.ShortDramaService.ShortSeoEntry;
import com.rapphim.warehouse.service.TaxonomyService;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.CreateOrderInput;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.PaymentTransaction;
import com.rapphim.warehouse.service.admin.AdminMonetizationModels.VipPlan;
import com.rapphim.warehouse.service.admin.AdminMonetizationService;
import com.rapphim.warehouse.service.admin.AdminOpsModels.PublicSeoPayload;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminUsersModels.IpBlockedException;
import com.rapphim.warehouse.service.admin.AdminUsersModels.ViewerBannedException;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/**
 * Endpoint cong khai cho metadata SEO/Sitemap va danh sach goi VIP dang hoat dong.
 */
@RestController
@RequestMapping("/api/v1")
@Tag(name = "Public SEO & VIP Plans", description = "Thong tin SEO/sitemap va goi VIP cong khai")
public class PublicOpsController {

    private final AdminOpsService opsService;
    private final AdminMonetizationService monetizationService;
    private final ObjectProvider<ShortDramaService> shortDramaProvider;
    private final ObjectProvider<AdultDiscoveryService> adultDiscoveryProvider;
    private final ObjectProvider<TaxonomyService> taxonomyProvider;

    public PublicOpsController(AdminOpsService opsService, AdminMonetizationService monetizationService) {
        this(opsService, monetizationService, null, null, null);
    }

    @Autowired
    public PublicOpsController(
            AdminOpsService opsService,
            AdminMonetizationService monetizationService,
            ObjectProvider<ShortDramaService> shortDramaProvider,
            ObjectProvider<AdultDiscoveryService> adultDiscoveryProvider,
            ObjectProvider<TaxonomyService> taxonomyProvider) {
        this.opsService = opsService;
        this.monetizationService = monetizationService;
        this.shortDramaProvider = shortDramaProvider;
        this.adultDiscoveryProvider = adultDiscoveryProvider;
        this.taxonomyProvider = taxonomyProvider;
    }

    public record SitemapCatalogPayload(
            List<ShortSeoEntry> shortDramas,
            List<AdultSeoEntry> adultVideos,
            List<String> categorySlugs,
            List<String> countrySlugs
    ) {}

    @ExceptionHandler(IpBlockedException.class)
    public ResponseEntity<ApiError> handleIpBlocked(IpBlockedException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "IP_BLOCKED", ex.getMessage(), request.getRequestURI()));
    }

    @ExceptionHandler(ViewerBannedException.class)
    public ResponseEntity<ApiError> handleViewerBanned(ViewerBannedException ex, HttpServletRequest request) {
        return ResponseEntity.status(HttpStatus.FORBIDDEN)
                .body(ApiError.of(403, "ACCOUNT_BANNED", ex.getMessage(), request.getRequestURI()));
    }

    @GetMapping("/seo/public")
    @Operation(summary = "Doc cau hinh SEO, trang thai underAttackMode va danh sach slug CMS cho sitemap")
    public ResponseEntity<ApiResponse<PublicSeoPayload>> publicSeo() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(opsService.getPublicSeoPayload()));
    }

    @GetMapping("/seo/sitemap")
    @Operation(summary = "Doc danh sach slug Phim Ngan, The loai, Quoc gia va Phim 18+ cho sitemap")
    public ResponseEntity<ApiResponse<SitemapCatalogPayload>> publicSitemapCatalog() {
        PublicSeoPayload seo = opsService.getPublicSeoPayload();
        ShortDramaService shortSvc = shortDramaProvider != null ? shortDramaProvider.getIfAvailable() : null;
        AdultDiscoveryService adultSvc = adultDiscoveryProvider != null ? adultDiscoveryProvider.getIfAvailable() : null;
        TaxonomyService taxSvc = taxonomyProvider != null ? taxonomyProvider.getIfAvailable() : null;

        List<ShortSeoEntry> shortDramas = shortSvc != null ? shortSvc.listSeoEntries(600) : List.of();
        List<AdultSeoEntry> adultVideos = (seo.allowAdultIndexing() && adultSvc != null)
                ? adultSvc.listPublicSeoEntries(600)
                : List.of();
        List<String> categorySlugs = taxSvc != null
                ? taxSvc.categories("kkphim").stream().map(c -> c.slug()).toList()
                : List.of();
        List<String> countrySlugs = taxSvc != null
                ? taxSvc.countries("kkphim").stream().map(c -> c.slug()).toList()
                : List.of();

        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(new SitemapCatalogPayload(shortDramas, adultVideos, categorySlugs, countrySlugs)));
    }

    @GetMapping("/seo/adult/{slug}")
    @Operation(summary = "Doc metadata van ban an toan cho SEO trang chi tiet 18+ (khong kem stream)")
    public ResponseEntity<ApiResponse<AdultSeoDetail>> publicAdultSeoDetail(@PathVariable String slug) {
        PublicSeoPayload seo = opsService.getPublicSeoPayload();
        if (!seo.allowAdultIndexing()) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ApiResponse.ok(null));
        }
        AdultDiscoveryService adultSvc = adultDiscoveryProvider != null ? adultDiscoveryProvider.getIfAvailable() : null;
        AdultSeoDetail detail = adultSvc != null ? adultSvc.findPublicSeoDetail(slug) : null;
        if (detail == null) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(ApiResponse.ok(null));
        }
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(detail));
    }

    @GetMapping("/monetization/plans")
    @Operation(summary = "Danh sach goi VIP dang hoat dong sap theo thu tu hien thi")
    public ResponseEntity<ApiResponse<List<VipPlan>>> publicVipPlans() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(monetizationService.listPublicPlans()));
    }

    @PostMapping("/monetization/orders")
    @Operation(summary = "Tao don nang cap VIP trang thai cho duyet cho nguoi xem dang dang nhap")
    public ResponseEntity<ApiResponse<PaymentTransaction>> createOrder(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token,
            @RequestBody(required = false) CreateOrderInput body,
            HttpServletRequest request) {
        String ip = com.rapphim.warehouse.common.ClientIpResolver.resolve(request);
        String clientIp = (ip == null || ip.isBlank()) ? "local" : ip;
        return ResponseEntity.ok(ApiResponse.ok(monetizationService.createViewerOrder(token, body, clientIp)));
    }

    @GetMapping("/monetization/orders/mine")
    @Operation(summary = "Lay danh sach don nang cap VIP cua nguoi xem hien tai")
    public ResponseEntity<ApiResponse<List<PaymentTransaction>>> myOrders(
            @RequestHeader(value = "X-Viewer-Token", required = false) String token) {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(monetizationService.listViewerOrders(token)));
    }
}
