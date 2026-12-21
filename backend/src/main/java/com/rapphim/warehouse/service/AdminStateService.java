package com.rapphim.warehouse.service;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.CacheConfig;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthModels.StaffSaveInput;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import com.rapphim.warehouse.service.admin.AdminOpsService;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioService;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.PlayerInfraConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ServerNodeConfig;
import com.rapphim.warehouse.service.admin.StreamingInfraService;
import jakarta.annotation.PreDestroy;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.cache.CacheManager;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicLong;

import static com.rapphim.warehouse.service.AdminStatePersistence.clamp;

/**
 * Quan ly trang thai tap trung cho Trang Admin & He thong Quang cao trong {@code admin-state.json}.
 */
@Service
public class AdminStateService {

    private static final Logger log = LoggerFactory.getLogger(AdminStateService.class);

    public static final Set<String> VALID_ROLES = Set.of(
            "superadmin", "admin", "editor", "moderator",
            "super_admin", "content_admin", "ad_manager", "uploader",
            "compliance", "finance"
    );
    private static final Map<String, Integer> ROLE_LEVEL = Map.ofEntries(
            Map.entry("superadmin", 4), Map.entry("super_admin", 4),
            Map.entry("admin", 3), Map.entry("content_admin", 3),
            Map.entry("ad_manager", 2), Map.entry("editor", 2), Map.entry("uploader", 2),
            Map.entry("compliance", 2), Map.entry("finance", 2),
            Map.entry("moderator", 1)
    );

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final CacheManager cacheManager;
    private final MovieService movieService;
    private final AdminAuthService authService;
    private final ObjectProvider<AdminStudioService> studioProvider;
    private final ObjectProvider<StreamingInfraService> streamingInfraProvider;
    private final ObjectProvider<AdminOpsService> opsProvider;
    private final ObjectProvider<MovieLogoCatalogService> logoCatalogProvider;
    private final ObjectProvider<SettingsService> settingsProvider;

    private final AtomicLong configVersion = new AtomicLong(System.currentTimeMillis());
    private final AtomicLong adRotationStep = new AtomicLong(0L);
    private final AtomicBoolean telemetryDirty = new AtomicBoolean(false);
    private final AtomicBoolean telemetryFlushQueued = new AtomicBoolean(false);
    private final ScheduledExecutorService telemetryExecutor = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "rapphim-ad-telemetry");
        t.setDaemon(true);
        return t;
    });
    private PersistedState state;
    private volatile CachedSitePayload cachedPublicPayload;

    private record CachedSitePayload(long configVersion, long createdAtMs, PublicSitePayload payload) {}

    public AdminStateService(AdminProperties adminProperties, ObjectMapper mapper,
                             CacheManager cacheManager, MovieService movieService) {
        this(adminProperties, mapper, cacheManager, movieService,
                new AdminAuthService(adminProperties, mapper), null, null, null, null, null);
    }

    public AdminStateService(AdminProperties adminProperties, ObjectMapper mapper,
                             CacheManager cacheManager, MovieService movieService,
                             AdminAuthService authService) {
        this(adminProperties, mapper, cacheManager, movieService, authService, null, null, null, null, null);
    }

    public AdminStateService(AdminProperties adminProperties, ObjectMapper mapper,
                             CacheManager cacheManager, MovieService movieService,
                             AdminAuthService authService,
                             ObjectProvider<AdminStudioService> studioProvider) {
        this(adminProperties, mapper, cacheManager, movieService, authService, studioProvider, null, null, null, null);
    }

    public AdminStateService(AdminProperties adminProperties, ObjectMapper mapper,
                             CacheManager cacheManager, MovieService movieService,
                             AdminAuthService authService,
                             ObjectProvider<AdminStudioService> studioProvider,
                             ObjectProvider<StreamingInfraService> streamingInfraProvider) {
        this(adminProperties, mapper, cacheManager, movieService, authService,
                studioProvider, streamingInfraProvider, null, null, null);
    }

    public AdminStateService(AdminProperties adminProperties, ObjectMapper mapper,
                             CacheManager cacheManager, MovieService movieService,
                             AdminAuthService authService,
                             ObjectProvider<AdminStudioService> studioProvider,
                             ObjectProvider<StreamingInfraService> streamingInfraProvider,
                             ObjectProvider<AdminOpsService> opsProvider) {
        this(adminProperties, mapper, cacheManager, movieService, authService,
                studioProvider, streamingInfraProvider, opsProvider, null, null);
    }

    public AdminStateService(AdminProperties adminProperties, ObjectMapper mapper,
                             CacheManager cacheManager, MovieService movieService,
                             AdminAuthService authService,
                             ObjectProvider<AdminStudioService> studioProvider,
                             ObjectProvider<StreamingInfraService> streamingInfraProvider,
                             ObjectProvider<AdminOpsService> opsProvider,
                             ObjectProvider<MovieLogoCatalogService> logoCatalogProvider) {
        this(adminProperties, mapper, cacheManager, movieService, authService,
                studioProvider, streamingInfraProvider, opsProvider, logoCatalogProvider, null);
    }

    @Autowired
    public AdminStateService(AdminProperties adminProperties, ObjectMapper mapper,
                             CacheManager cacheManager, MovieService movieService,
                             AdminAuthService authService,
                             ObjectProvider<AdminStudioService> studioProvider,
                             ObjectProvider<StreamingInfraService> streamingInfraProvider,
                             ObjectProvider<AdminOpsService> opsProvider,
                             ObjectProvider<MovieLogoCatalogService> logoCatalogProvider,
                             ObjectProvider<SettingsService> settingsProvider) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.cacheManager = cacheManager;
        this.movieService = movieService;
        this.authService = authService;
        this.studioProvider = studioProvider;
        this.streamingInfraProvider = streamingInfraProvider;
        this.opsProvider = opsProvider;
        this.logoCatalogProvider = logoCatalogProvider;
        this.settingsProvider = settingsProvider;
        this.state = AdminStatePersistence.loadOrDefault(adminProperties, mapper);
        if (!this.state.staffAccounts().isEmpty()) {
            this.authService.migrateLegacyStaffIfNeeded(AdminStatePersistence.toLegacyStaff(this.state.staffAccounts()));
        }
    }

    // ------------------------------------------------------------------ xac thuc & RBAC

    public boolean needsInitialSetup() { return authService.needsInitialSetup(); }

    public AuthPrincipal setupInitialSuperadmin(String username, String password, String displayName) {
        return toLegacyPrincipal(authService.setupInitialSuperadmin(username, password, displayName));
    }

    public AuthPrincipal authenticate(String token, String username, String password, String clientIp) {
        return toLegacyPrincipal(authService.authenticate(token, username, password, clientIp));
    }

    public AuthPrincipal verifyRequest(String adminToken, String sessionToken, String minRole) {
        AdminPrincipal principal = authService.verifyTokenOrSession(adminToken, sessionToken, null, null, null);
        int required = ROLE_LEVEL.getOrDefault(minRole, 1);
        int actual = ROLE_LEVEL.getOrDefault(principal.role(), 0);
        if (actual < required) {
            throw new ForbiddenRoleException("Vai trò '" + principal.role() + "' không đủ quyền thực hiện thao tác này.");
        }
        return toLegacyPrincipal(principal);
    }

    public boolean isWritableConfigured() { return authService.isWritableConfigured(); }

    private static AuthPrincipal toLegacyPrincipal(AdminPrincipal p) {
        return new AuthPrincipal(p.actor(), p.displayName(), AdminAuthService.toLegacyRole(p.role()), p.sessionToken());
    }

    // ------------------------------------------------------------------ SiteConfig & Studio Sync

    public synchronized SiteConfig siteConfig() {
        SiteConfig cur = state.siteConfig();
        String resolved = resolveAllowedBrowseProvider(cur.defaultBrowseProvider());
        return Objects.equals(resolved, cur.defaultBrowseProvider()) ? cur : cur.withDefaultBrowseProvider(resolved);
    }

    public synchronized SiteConfig updateSiteConfig(SiteConfig nextConfig) {
        String requested = nextConfig != null ? nextConfig.defaultBrowseProvider() : null;
        SiteConfig clean = AdminStatePersistence.sanitizeSiteConfig(nextConfig)
                .withDefaultBrowseProvider(resolveAllowedBrowseProvider(requested));
        persistAndSwap(state.withSiteConfig(clean));
        return clean;
    }

    public synchronized void syncStudioSiteSettings(String brandColor, String defaultTheme, String footerText) {
        SiteConfig cur = state.siteConfig();
        SiteConfig next = AdminStatePersistence.applyStudioSettings(cur, brandColor, defaultTheme, footerText)
                .withDefaultBrowseProvider(cur.defaultBrowseProvider());
        if (!Objects.equals(cur, next)) {
            persistAndSwap(state.withSiteConfig(next));
        } else {
            configVersion.incrementAndGet();
        }
    }

    public long bumpConfigVersion() { return configVersion.incrementAndGet(); }

    // ------------------------------------------------------------------ He thong Quang cao (Ads Manager)

    public synchronized AdsBundle adminAdsBundle() {
        return new AdsBundle(state.adsConfig(), List.copyOf(state.ads()), configVersion.get());
    }

    public synchronized AdsConfig updateAdsConfig(AdsConfig next) {
        AdsConfig clean = new AdsConfig(
                next.masterEnabled(), next.hideForVip(), next.prerollEnabled(),
                next.popunderEnabled(), clamp(next.popunderCooldownSec(), 5, 3600)
        );
        persistAndSwap(state.withAdsConfig(clean));
        return clean;
    }

    public synchronized AdItem saveAd(AdInput input) {
        String id = (input != null && input.id() != null && !input.id().isBlank()) ? input.id().trim() : null;
        AdItem existing = id == null ? null : state.ads().stream()
                .filter(a -> a.id().equals(id)).findFirst().orElse(null);
        AdItem item = AdminStateAdsExtension.buildAdItem(input, existing);
        persistAndSwap(state.withAds(AdminStatePersistence.upsert(state.ads(), item, AdItem::id)));
        return item;
    }

    public synchronized boolean deleteAd(String id) {
        List<AdItem> nextAds = state.ads().stream().filter(a -> !a.id().equals(id)).toList();
        if (nextAds.size() == state.ads().size()) return false;
        persistAndSwap(state.withAds(nextAds));
        return true;
    }

    public synchronized PublicPlacementsResponse publicPlacements(String device, String currentPath, boolean isVip) {
        return publicPlacements(device, currentPath, isVip, null);
    }

    public synchronized PublicPlacementsResponse publicPlacements(String device, String currentPath,
                                                                 boolean isVip, String countryCode) {
        long step = adRotationStep.getAndIncrement();
        return AdminStateAdsExtension.filterAndOrderPlacements(
                state.ads(), state.adsConfig(), device, currentPath, isVip, countryCode, configVersion.get(), step);
    }

    public void recordAdTelemetry(String adId, String eventType) {
        if (adId == null || adId.isBlank()) return;
        boolean isClick = "click".equalsIgnoreCase(eventType) || "c".equalsIgnoreCase(eventType);
        synchronized (this) {
            List<AdItem> nextAds = AdminStateAdsExtension.withTelemetryIncremented(state.ads(), adId, isClick);
            if (nextAds == null) return;
            state = state.withAds(nextAds);
            telemetryDirty.set(true);
        }
        if (telemetryFlushQueued.compareAndSet(false, true)) {
            telemetryExecutor.schedule(this::flushTelemetrySafely, 5, TimeUnit.SECONDS);
        }
    }

    public synchronized void flushTelemetryIfDirty() {
        if (!telemetryDirty.compareAndSet(true, false)) return;
        try {
            AdminStatePersistence.writeToDisk(adminProperties, mapper, state);
        } catch (IOException ex) {
            telemetryDirty.set(true);
            log.warn("[ads-telemetry] Ghi dem quang cao loi: {}", ex.getMessage());
        }
    }

    private void flushTelemetrySafely() {
        telemetryFlushQueued.set(false);
        flushTelemetryIfDirty();
    }

    @PreDestroy
    void shutdownTelemetryFlusher() {
        flushTelemetryIfDirty();
        telemetryExecutor.shutdownNow();
    }

    // ------------------------------------------------------------------ Quan ly nguoi dung, RBAC & Thong bao

    public synchronized UsersPayload usersPayload() {
        List<StaffView> staff = authService.staffList().stream()
                .map(s -> new StaffView(s.id(), s.username(), s.displayName(), s.legacyRole(), s.enabled(), s.createdAt()))
                .toList();
        return new UsersPayload(staff, List.copyOf(state.members()), List.copyOf(state.notices()));
    }

    public StaffView saveStaff(StaffInput input) {
        var saved = authService.saveStaff(new StaffSaveInput(
                null, input.username(), input.displayName(), input.role(), input.password(), input.enabled(), null));
        return new StaffView(saved.id(), saved.username(), saved.displayName(),
                saved.legacyRole(), saved.enabled(), saved.createdAt());
    }

    public boolean deleteStaff(String id) { return authService.deleteStaff(id); }

    public synchronized UserRecord saveMember(UserRecord input) {
        UserRecord saved = AdminStatePersistence.sanitizeMember(input);
        persistAndSwap(state.withMembers(AdminStatePersistence.upsert(state.members(), saved, UserRecord::id)));
        return saved;
    }

    public synchronized boolean deleteMember(String id) {
        List<UserRecord> next = state.members().stream().filter(u -> !u.id().equals(id)).toList();
        if (next.size() == state.members().size()) return false;
        persistAndSwap(state.withMembers(next));
        return true;
    }

    public synchronized SystemNotice addNotice(String title, String message, String target) {
        SystemNotice notice = AdminStatePersistence.buildNotice(title, message, target);
        List<SystemNotice> next = new ArrayList<>();
        next.add(notice);
        state.notices().stream().limit(19).forEach(next::add);
        persistAndSwap(state.withNotices(next));
        return notice;
    }

    public synchronized boolean deleteNotice(String id) {
        List<SystemNotice> next = state.notices().stream().filter(n -> !n.id().equals(id)).toList();
        if (next.size() == state.notices().size()) return false;
        persistAndSwap(state.withNotices(next));
        return true;
    }

    // ------------------------------------------------------------------ Quan ly Phim & Crawl / Sync

    public synchronized List<MovieOverride> movieOverrides() { return List.copyOf(state.movieOverrides()); }

    public synchronized Map<String, MovieOverride> movieOverridesMap() {
        if (state.movieOverrides().isEmpty()) return Map.of();
        Map<String, MovieOverride> map = new LinkedHashMap<>();
        for (MovieOverride ov : state.movieOverrides()) map.put(ov.key(), ov);
        return Map.copyOf(map);
    }

    public synchronized MovieOverride saveMovieOverride(MovieOverrideInput input) {
        String provider = AdminStatePersistence.cleanText(input.provider(), 32, "kkphim").toLowerCase(java.util.Locale.ROOT);
        String slug = AdminStatePersistence.cleanText(input.slug(), 180, "");
        MovieOverride existing = slug.isEmpty() ? null : movieOverridesMap().get(provider + ":" + slug);
        MovieOverride saved = AdminStatePersistence.buildMovieOverride(input, existing);
        persistAndSwap(state.withMovieOverrides(
                AdminStatePersistence.upsert(state.movieOverrides(), saved, MovieOverride::key)));
        AdminStatePersistence.purgeCache(cacheManager, CacheConfig.MOVIE_LIST_CACHE);
        AdminStatePersistence.purgeCache(cacheManager, CacheConfig.MOVIE_DETAIL_CACHE);
        AdminStatePersistence.purgeCache(cacheManager, CacheConfig.MOVIE_PREVIEW_CACHE);
        return saved;
    }

    public synchronized MovieOverride upsertLogoOverride(
            String provider, String slug, String tmdbId, String tmdbType,
            String customTitleLogo, String titleLogoMode, String playerOverlayMode) {
        String normProvider = AdminStatePersistence.cleanText(provider, 32, "kkphim").toLowerCase(java.util.Locale.ROOT);
        String cleanSlug = AdminStatePersistence.cleanText(slug, 180, "");
        if (cleanSlug.isEmpty()) {
            throw new IllegalArgumentException("Thiếu slug phim cần cập nhật.");
        }
        String key = normProvider + ":" + cleanSlug;
        MovieOverride existing = movieOverridesMap().get(key);
        MovieOverrideInput input = new MovieOverrideInput(
                normProvider,
                cleanSlug,
                existing != null && existing.hidden(),
                existing != null && existing.featured(),
                existing != null ? existing.badge() : "",
                existing != null ? existing.customTitle() : "",
                existing != null ? existing.customPoster() : "",
                existing != null ? existing.notice() : "",
                tmdbId != null ? tmdbId : (existing != null ? existing.tmdbId() : ""),
                tmdbType != null ? tmdbType : (existing != null ? existing.tmdbType() : ""),
                customTitleLogo != null ? customTitleLogo : (existing != null ? existing.customTitleLogo() : ""),
                titleLogoMode != null ? titleLogoMode : (existing != null ? existing.titleLogoMode() : "auto"),
                playerOverlayMode != null ? playerOverlayMode : (existing != null ? existing.playerOverlayMode() : "inherit"),
                existing != null ? existing.customBackupUrl() : "",
                existing != null ? existing.viewAspect() : "auto"
        );
        return saveMovieOverride(input);
    }

    public synchronized boolean deleteMovieOverride(String key) {
        List<MovieOverride> next = state.movieOverrides().stream().filter(o -> !o.key().equals(key)).toList();
        if (next.size() == state.movieOverrides().size()) return false;
        persistAndSwap(state.withMovieOverrides(next));
        AdminStatePersistence.purgeCache(cacheManager, CacheConfig.MOVIE_LIST_CACHE);
        AdminStatePersistence.purgeCache(cacheManager, CacheConfig.MOVIE_DETAIL_CACHE);
        AdminStatePersistence.purgeCache(cacheManager, CacheConfig.MOVIE_PREVIEW_CACHE);
        return true;
    }

    public synchronized CrawlConfig crawlConfig() { return state.crawlConfig(); }

    public synchronized CrawlConfig updateCrawlConfig(CrawlConfigInput input) {
        CrawlConfig next = AdminStatePersistence.sanitizeCrawlConfig(state.crawlConfig(), input);
        persistAndSwap(state.withCrawlConfig(next));
        return next;
    }

    public CrawlConfig runCrawlSync(String provider, int pages, String singleSlug, boolean clearCacheFirst) {
        if (clearCacheFirst) purgeCache("all");
        CrawlConfig current = crawlConfig();
        MovieLogoCatalogService logoCatalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        CrawlConfig updated = AdminStatePersistence.runCrawlSync(movieService, logoCatalog, provider, pages, singleSlug, current);
        synchronized (this) {
            persistAndSwap(state.withCrawlConfig(updated));
            return updated;
        }
    }

    public List<String> purgeCache(String cacheName) {
        List<String> cleared = AdminStatePersistence.purgeCache(cacheManager, cacheName);
        configVersion.incrementAndGet();
        return cleared;
    }

    public synchronized void reloadFromDisk() {
        this.state = AdminStatePersistence.loadOrDefault(adminProperties, mapper);
        AdminStatePersistence.purgeCache(cacheManager, "all");
        this.configVersion.incrementAndGet();
    }

    public synchronized PublicSitePayload publicSitePayload() {
        long ver = configVersion.get();
        long now = System.currentTimeMillis();
        CachedSitePayload cached = this.cachedPublicPayload;
        if (cached != null && cached.configVersion() == ver && (now - cached.createdAtMs()) < 5_000L) {
            return cached.payload();
        }
        Map<String, MovieOverride> overridesMap = movieOverridesMap();
        AdminStudioService studioSvc = studioProvider != null ? studioProvider.getIfAvailable() : null;
        StudioConfig studio = studioSvc != null ? studioSvc.publicStudio() : StudioConfig.defaults();
        StreamingInfraService infraSvc = streamingInfraProvider != null ? streamingInfraProvider.getIfAvailable() : null;
        PlayerInfraConfig playerConfig = infraSvc != null ? infraSvc.getPlayerConfig() : PlayerInfraConfig.defaults();
        List<ServerNodeConfig> serverNodes = infraSvc != null ? infraSvc.listServerNodes() : List.of();
        AdminOpsService opsSvc = opsProvider != null ? opsProvider.getIfAvailable() : null;
        boolean underAttack = opsSvc != null && opsSvc.isUnderAttackMode();
        boolean antiDevToolsEnabled = opsSvc == null || opsSvc.getFirewallConfig().antiDevToolsEnabled();
        MovieLogoCatalogService logoCatalog = logoCatalogProvider != null ? logoCatalogProvider.getIfAvailable() : null;
        Map<String, String> movieLogos = logoCatalog != null ? logoCatalog.publicLogosMap() : Map.of();
        SettingsService settingsSvc = settingsProvider != null ? settingsProvider.getIfAvailable() : null;
        String rawGaId = settingsSvc != null ? settingsSvc.gaMeasurementId() : null;
        String gaMeasurementId = rawGaId != null ? rawGaId : "";
        SiteConfig safeSite = siteConfig();
        PublicSitePayload built = new PublicSitePayload(
                safeSite, state.adsConfig(), List.copyOf(state.notices()),
                overridesMap, ver, studio, playerConfig, serverNodes,
                underAttack, movieLogos, gaMeasurementId, antiDevToolsEnabled
        );
        this.cachedPublicPayload = new CachedSitePayload(ver, now, built);
        return built;
    }

    private String resolveAllowedBrowseProvider(String raw) {
        String clean = (raw == null || raw.isBlank()) ? "kkphim" : raw.trim().toLowerCase(Locale.ROOT);
        if (SiteConfig.DISABLED_LEGACY_PROVIDERS.contains(clean)) {
            return "kkphim";
        }
        StreamingInfraService infra = streamingInfraProvider != null ? streamingInfraProvider.getIfAvailable() : null;
        if (infra != null) {
            for (ServerNodeConfig node : infra.listServerNodes()) {
                if (node.code().equals(clean)) {
                    return node.enabled() ? clean : infra.resolveActiveProvider(clean);
                }
            }
        }
        return SiteConfig.VALID_BROWSE_PROVIDERS.contains(clean) ? clean : "kkphim";
    }

    public long configVersion() { return configVersion.get(); }

    private void persistAndSwap(PersistedState next) {
        try {
            AdminStatePersistence.writeToDisk(adminProperties, mapper, next);
            this.state = next;
            this.telemetryDirty.set(false);
            this.configVersion.incrementAndGet();
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được cấu hình xuống ổ đĩa.", ex);
        }
    }

    // ------------------------------------------------------------------ Exception & Records

    public static class ForbiddenRoleException extends RuntimeException {
        public ForbiddenRoleException(String message) { super(message); }
    }

    public record AuthPrincipal(String actor, String displayName, String role, String sessionToken) {}

    public record SiteConfig(
            String siteName, String siteSlogan, String logoUrl, String faviconUrl,
            boolean headerAnnouncementEnabled, String headerAnnouncementText, String headerAnnouncementLink,
            String playerNoticeText, String footerText, boolean maintenanceMode, String maintenanceMessage,
            String defaultTheme, String brandColor, String defaultBrowseProvider,
            boolean footerBadgeEnabled, String footerBadgeText
    ) {
        public static final Set<String> VALID_BROWSE_PROVIDERS = Set.of("kkphim", "homelab", "cms");
        private static final Set<String> DISABLED_LEGACY_PROVIDERS = Set.of("nguonc", "vsmov");
        public static final String DEFAULT_FOOTER_BADGE_TEXT = "Việt Nam Tôi Yêu";
        private static final String LEGACY_FOOTER_BADGE_TEXT = "Hoàng Sa & Trường Sa là của Việt Nam!";

        public SiteConfig {
            defaultBrowseProvider = sanitizeBrowseProviderCandidate(defaultBrowseProvider);
            if (footerBadgeText == null) {
                footerBadgeText = DEFAULT_FOOTER_BADGE_TEXT;
            }
        }

        // Ham dung 13 tham so tuong thich nguoc cho cac noi goi cu
        public SiteConfig(
                String siteName, String siteSlogan, String logoUrl, String faviconUrl,
                boolean headerAnnouncementEnabled, String headerAnnouncementText, String headerAnnouncementLink,
                String playerNoticeText, String footerText, boolean maintenanceMode, String maintenanceMessage,
                String defaultTheme, String brandColor
        ) {
            this(
                    siteName, siteSlogan, logoUrl, faviconUrl,
                    headerAnnouncementEnabled, headerAnnouncementText, headerAnnouncementLink,
                    playerNoticeText, footerText, maintenanceMode, maintenanceMessage,
                    defaultTheme, brandColor, "kkphim", true, DEFAULT_FOOTER_BADGE_TEXT
            );
        }

        // Ham dung 14 tham so tuong thich nguoc cho cac noi goi cu
        public SiteConfig(
                String siteName, String siteSlogan, String logoUrl, String faviconUrl,
                boolean headerAnnouncementEnabled, String headerAnnouncementText, String headerAnnouncementLink,
                String playerNoticeText, String footerText, boolean maintenanceMode, String maintenanceMessage,
                String defaultTheme, String brandColor, String defaultBrowseProvider
        ) {
            this(
                    siteName, siteSlogan, logoUrl, faviconUrl,
                    headerAnnouncementEnabled, headerAnnouncementText, headerAnnouncementLink,
                    playerNoticeText, footerText, maintenanceMode, maintenanceMessage,
                    defaultTheme, brandColor, defaultBrowseProvider, true, DEFAULT_FOOTER_BADGE_TEXT
            );
        }

        @JsonCreator
        public static SiteConfig fromJson(
                @JsonProperty("siteName") String siteName,
                @JsonProperty("siteSlogan") String siteSlogan,
                @JsonProperty("logoUrl") String logoUrl,
                @JsonProperty("faviconUrl") String faviconUrl,
                @JsonProperty("headerAnnouncementEnabled") Boolean headerAnnouncementEnabled,
                @JsonProperty("headerAnnouncementText") String headerAnnouncementText,
                @JsonProperty("headerAnnouncementLink") String headerAnnouncementLink,
                @JsonProperty("playerNoticeText") String playerNoticeText,
                @JsonProperty("footerText") String footerText,
                @JsonProperty("maintenanceMode") Boolean maintenanceMode,
                @JsonProperty("maintenanceMessage") String maintenanceMessage,
                @JsonProperty("defaultTheme") String defaultTheme,
                @JsonProperty("brandColor") String brandColor,
                @JsonProperty("defaultBrowseProvider") String defaultBrowseProvider,
                @JsonProperty("footerBadgeEnabled") Boolean footerBadgeEnabled,
                @JsonProperty("footerBadgeText") String footerBadgeText
        ) {
            return new SiteConfig(
                    siteName, siteSlogan, logoUrl, faviconUrl,
                    Boolean.TRUE.equals(headerAnnouncementEnabled), headerAnnouncementText, headerAnnouncementLink,
                    playerNoticeText, footerText, Boolean.TRUE.equals(maintenanceMode), maintenanceMessage,
                    defaultTheme, brandColor, sanitizeBrowseProviderCandidate(defaultBrowseProvider),
                    footerBadgeEnabled == null || footerBadgeEnabled,
                    (footerBadgeText == null || LEGACY_FOOTER_BADGE_TEXT.equals(footerBadgeText.trim()))
                            ? DEFAULT_FOOTER_BADGE_TEXT
                            : footerBadgeText
            );
        }

        public SiteConfig withDefaultBrowseProvider(String nextBrowseProvider) {
            return new SiteConfig(
                    siteName, siteSlogan, logoUrl, faviconUrl,
                    headerAnnouncementEnabled, headerAnnouncementText, headerAnnouncementLink,
                    playerNoticeText, footerText, maintenanceMode, maintenanceMessage,
                    defaultTheme, brandColor, sanitizeBrowseProviderCandidate(nextBrowseProvider),
                    footerBadgeEnabled, footerBadgeText
            );
        }

        public static String sanitizeBrowseProvider(String raw) {
            if (raw == null || raw.isBlank()) {
                return "kkphim";
            }
            String clean = raw.trim().toLowerCase(Locale.ROOT);
            return VALID_BROWSE_PROVIDERS.contains(clean) ? clean : "kkphim";
        }

        private static String sanitizeBrowseProviderCandidate(String raw) {
            if (raw == null || raw.isBlank()) {
                return "kkphim";
            }
            String clean = raw.trim().toLowerCase(Locale.ROOT);
            if (DISABLED_LEGACY_PROVIDERS.contains(clean)) {
                return "kkphim";
            }
            if (VALID_BROWSE_PROVIDERS.contains(clean)) {
                return clean;
            }
            return clean.matches("[a-z0-9_-]{1,32}") ? clean : "kkphim";
        }

        public static SiteConfig defaults() {
            return new SiteConfig(
                    "VuaPhim", "Đang mở phim...", "", "",
                    false, "", "", "",
                    "VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao.", false,
                    "Hệ thống đang bảo trì nâng cấp, vui lòng quay lại sau ít phút.", "dark", "#c9a45c", "kkphim",
                    true, DEFAULT_FOOTER_BADGE_TEXT
            );
        }
    }

    public record AdsConfig(
            boolean masterEnabled, boolean hideForVip, boolean prerollEnabled,
            boolean popunderEnabled, int popunderCooldownSec
    ) {
        public static AdsConfig defaults() { return new AdsConfig(true, true, true, false, 90); }
    }

    public record AdItem(
            String id, String title, String placement, String mediaType, String mediaUrl,
            String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
            String animationPreset, String deviceTarget, boolean isActive, int priority,
            boolean allowClose, boolean openInNewTab, int skipDelaySeconds, int cooldownMinutes,
            String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
            Integer widthPx, Integer heightPx, long impressions, long clicks, String createdAt,
            String anchorPosition, int offsetX, int offsetY, int zIndex, String closePosition,
            String includePaths, String targetCountries, int maxImpressionsPerHour,
            int weight, int midrollAtSeconds,
            String midrollMode, int midrollIntervalMinutes, int midrollPercent, int maxAdsPerEpisode,
            String scope
    ) {
        public AdItem {
            anchorPosition = (anchorPosition == null || anchorPosition.isBlank()) ? "auto" : anchorPosition;
            zIndex = zIndex <= 0 ? 40 : zIndex;
            closePosition = (closePosition == null || closePosition.isBlank()) ? "top-right" : closePosition;
            includePaths = includePaths == null ? "" : includePaths;
            targetCountries = targetCountries == null ? "" : targetCountries;
            weight = weight <= 0 ? 50 : weight;
            midrollMode = (midrollMode == null || midrollMode.isBlank()) ? "once" : midrollMode;
            scope = (scope == null || scope.isBlank()) ? "all" : scope.trim().toLowerCase(Locale.ROOT);
        }

        @JsonCreator
        public static AdItem fromJson(
                @JsonProperty("id") String id, @JsonProperty("title") String title,
                @JsonProperty("placement") String placement, @JsonProperty("mediaType") String mediaType,
                @JsonProperty("mediaUrl") String mediaUrl, @JsonProperty("mobileMediaUrl") String mobileMediaUrl,
                @JsonProperty("targetUrl") String targetUrl, @JsonProperty("htmlContent") String htmlContent,
                @JsonProperty("vastUrl") String vastUrl, @JsonProperty("animationPreset") String animationPreset,
                @JsonProperty("deviceTarget") String deviceTarget, @JsonProperty("isActive") Boolean isActive,
                @JsonProperty("priority") Integer priority, @JsonProperty("allowClose") Boolean allowClose,
                @JsonProperty("openInNewTab") Boolean openInNewTab, @JsonProperty("skipDelaySeconds") Integer skipDelaySeconds,
                @JsonProperty("cooldownMinutes") Integer cooldownMinutes, @JsonProperty("startAt") String startAt,
                @JsonProperty("endAt") String endAt, @JsonProperty("excludePaths") String excludePaths,
                @JsonProperty("ctaText") String ctaText, @JsonProperty("badgeLabel") String badgeLabel,
                @JsonProperty("widthPx") Integer widthPx, @JsonProperty("heightPx") Integer heightPx,
                @JsonProperty("impressions") Long impressions, @JsonProperty("clicks") Long clicks,
                @JsonProperty("createdAt") String createdAt, @JsonProperty("anchorPosition") String anchorPosition,
                @JsonProperty("offsetX") Integer offsetX, @JsonProperty("offsetY") Integer offsetY,
                @JsonProperty("zIndex") Integer zIndex, @JsonProperty("closePosition") String closePosition,
                @JsonProperty("includePaths") String includePaths, @JsonProperty("targetCountries") String targetCountries,
                @JsonProperty("maxImpressionsPerHour") Integer maxImpressionsPerHour,
                @JsonProperty("weight") Integer weight, @JsonProperty("midrollAtSeconds") Integer midrollAtSeconds,
                @JsonProperty("midrollMode") String midrollMode,
                @JsonProperty("midrollIntervalMinutes") Integer midrollIntervalMinutes,
                @JsonProperty("midrollPercent") Integer midrollPercent,
                @JsonProperty("maxAdsPerEpisode") Integer maxAdsPerEpisode,
                @JsonProperty("scope") String scope
        ) {
            return new AdItem(
                    id, title, placement, mediaType, mediaUrl, mobileMediaUrl, targetUrl, htmlContent,
                    vastUrl, animationPreset, deviceTarget, isActive == null || isActive,
                    priority == null ? 50 : priority, allowClose == null || allowClose,
                    openInNewTab == null || openInNewTab, skipDelaySeconds == null ? 5 : skipDelaySeconds,
                    cooldownMinutes == null ? 0 : cooldownMinutes, startAt, endAt, excludePaths,
                    ctaText, badgeLabel, widthPx, heightPx, impressions == null ? 0L : impressions,
                    clicks == null ? 0L : clicks, createdAt, anchorPosition,
                    offsetX == null ? 0 : offsetX, offsetY == null ? 0 : offsetY,
                    zIndex == null ? 40 : zIndex, closePosition, includePaths, targetCountries,
                    maxImpressionsPerHour == null ? 0 : maxImpressionsPerHour,
                    weight == null ? 50 : weight, midrollAtSeconds == null ? 0 : midrollAtSeconds,
                    midrollMode == null ? "once" : midrollMode,
                    midrollIntervalMinutes == null ? 0 : midrollIntervalMinutes,
                    midrollPercent == null ? 0 : midrollPercent,
                    maxAdsPerEpisode == null ? 0 : maxAdsPerEpisode,
                    scope == null ? "all" : scope
            );
        }

        public AdItem(
                String id, String title, String placement, String mediaType, String mediaUrl,
                String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
                String animationPreset, String deviceTarget, boolean isActive, int priority,
                boolean allowClose, boolean openInNewTab, int skipDelaySeconds, int cooldownMinutes,
                String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
                Integer widthPx, Integer heightPx, long impressions, long clicks, String createdAt,
                String anchorPosition, int offsetX, int offsetY, int zIndex, String closePosition,
                String includePaths, String targetCountries, int maxImpressionsPerHour,
                int weight, int midrollAtSeconds,
                String midrollMode, int midrollIntervalMinutes, int midrollPercent, int maxAdsPerEpisode
        ) {
            this(id, title, placement, mediaType, mediaUrl, mobileMediaUrl, targetUrl, htmlContent,
                    vastUrl, animationPreset, deviceTarget, isActive, priority, allowClose, openInNewTab,
                    skipDelaySeconds, cooldownMinutes, startAt, endAt, excludePaths, ctaText, badgeLabel,
                    widthPx, heightPx, impressions, clicks, createdAt, anchorPosition, offsetX, offsetY,
                    zIndex, closePosition, includePaths, targetCountries, maxImpressionsPerHour, weight,
                    midrollAtSeconds, midrollMode, midrollIntervalMinutes, midrollPercent, maxAdsPerEpisode, "all");
        }

        public AdItem(
                String id, String title, String placement, String mediaType, String mediaUrl,
                String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
                String animationPreset, String deviceTarget, boolean isActive, int priority,
                boolean allowClose, boolean openInNewTab, int skipDelaySeconds, int cooldownMinutes,
                String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
                Integer widthPx, Integer heightPx, long impressions, long clicks, String createdAt,
                String anchorPosition, int offsetX, int offsetY, int zIndex, String closePosition,
                String includePaths, String targetCountries, int maxImpressionsPerHour,
                int weight, int midrollAtSeconds
        ) {
            this(id, title, placement, mediaType, mediaUrl, mobileMediaUrl, targetUrl, htmlContent,
                    vastUrl, animationPreset, deviceTarget, isActive, priority, allowClose, openInNewTab,
                    skipDelaySeconds, cooldownMinutes, startAt, endAt, excludePaths, ctaText, badgeLabel,
                    widthPx, heightPx, impressions, clicks, createdAt, anchorPosition, offsetX, offsetY,
                    zIndex, closePosition, includePaths, targetCountries, maxImpressionsPerHour, weight,
                    midrollAtSeconds, "once", 0, 0, 0, "all");
        }

        public AdItem(
                String id, String title, String placement, String mediaType, String mediaUrl,
                String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
                String animationPreset, String deviceTarget, boolean isActive, int priority,
                boolean allowClose, boolean openInNewTab, int skipDelaySeconds, int cooldownMinutes,
                String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
                Integer widthPx, Integer heightPx, long impressions, long clicks, String createdAt
        ) {
            this(id, title, placement, mediaType, mediaUrl, mobileMediaUrl, targetUrl, htmlContent,
                    vastUrl, animationPreset, deviceTarget, isActive, priority, allowClose, openInNewTab,
                    skipDelaySeconds, cooldownMinutes, startAt, endAt, excludePaths, ctaText, badgeLabel,
                    widthPx, heightPx, impressions, clicks, createdAt,
                    "auto", 0, 0, 40, "top-right", "", "", 0, 50, 0,
                    "once", 0, 0, 0, "all");
        }
    }

    public record AdInput(
            String id, String title, String placement, String mediaType, String mediaUrl,
            String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
            String animationPreset, String deviceTarget, Boolean isActive, Integer priority,
            Boolean allowClose, Boolean openInNewTab, Integer skipDelaySeconds, Integer cooldownMinutes,
            String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
            Integer widthPx, Integer heightPx, String anchorPosition, Integer offsetX, Integer offsetY,
            Integer zIndex, String closePosition, String includePaths, String targetCountries,
            Integer maxImpressionsPerHour, Integer weight, Integer midrollAtSeconds,
            String midrollMode, Integer midrollIntervalMinutes, Integer midrollPercent, Integer maxAdsPerEpisode,
            String scope
    ) {
        @JsonCreator
        public AdInput {}

        public AdInput(
                String id, String title, String placement, String mediaType, String mediaUrl,
                String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
                String animationPreset, String deviceTarget, Boolean isActive, Integer priority,
                Boolean allowClose, Boolean openInNewTab, Integer skipDelaySeconds, Integer cooldownMinutes,
                String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
                Integer widthPx, Integer heightPx, String anchorPosition, Integer offsetX, Integer offsetY,
                Integer zIndex, String closePosition, String includePaths, String targetCountries,
                Integer maxImpressionsPerHour, Integer weight, Integer midrollAtSeconds,
                String midrollMode, Integer midrollIntervalMinutes, Integer midrollPercent, Integer maxAdsPerEpisode
        ) {
            this(id, title, placement, mediaType, mediaUrl, mobileMediaUrl, targetUrl, htmlContent,
                    vastUrl, animationPreset, deviceTarget, isActive, priority, allowClose, openInNewTab,
                    skipDelaySeconds, cooldownMinutes, startAt, endAt, excludePaths, ctaText, badgeLabel,
                    widthPx, heightPx, anchorPosition, offsetX, offsetY, zIndex, closePosition,
                    includePaths, targetCountries, maxImpressionsPerHour, weight, midrollAtSeconds,
                    midrollMode, midrollIntervalMinutes, midrollPercent, maxAdsPerEpisode, null);
        }

        public AdInput(
                String id, String title, String placement, String mediaType, String mediaUrl,
                String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
                String animationPreset, String deviceTarget, Boolean isActive, Integer priority,
                Boolean allowClose, Boolean openInNewTab, Integer skipDelaySeconds, Integer cooldownMinutes,
                String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
                Integer widthPx, Integer heightPx, String anchorPosition, Integer offsetX, Integer offsetY,
                Integer zIndex, String closePosition, String includePaths, String targetCountries,
                Integer maxImpressionsPerHour, Integer weight, Integer midrollAtSeconds
        ) {
            this(id, title, placement, mediaType, mediaUrl, mobileMediaUrl, targetUrl, htmlContent,
                    vastUrl, animationPreset, deviceTarget, isActive, priority, allowClose, openInNewTab,
                    skipDelaySeconds, cooldownMinutes, startAt, endAt, excludePaths, ctaText, badgeLabel,
                    widthPx, heightPx, anchorPosition, offsetX, offsetY, zIndex, closePosition,
                    includePaths, targetCountries, maxImpressionsPerHour, weight, midrollAtSeconds,
                    null, null, null, null, null);
        }

        public AdInput(
                String id, String title, String placement, String mediaType, String mediaUrl,
                String mobileMediaUrl, String targetUrl, String htmlContent, String vastUrl,
                String animationPreset, String deviceTarget, Boolean isActive, Integer priority,
                Boolean allowClose, Boolean openInNewTab, Integer skipDelaySeconds, Integer cooldownMinutes,
                String startAt, String endAt, String excludePaths, String ctaText, String badgeLabel,
                Integer widthPx, Integer heightPx
        ) {
            this(id, title, placement, mediaType, mediaUrl, mobileMediaUrl, targetUrl, htmlContent,
                    vastUrl, animationPreset, deviceTarget, isActive, priority, allowClose, openInNewTab,
                    skipDelaySeconds, cooldownMinutes, startAt, endAt, excludePaths, ctaText, badgeLabel,
                    widthPx, heightPx, null, null, null, null, null, null, null, null, null, null,
                    null, null, null, null, null);
        }
    }

    public record StaffAccount(String id, String username, String displayName, String role,
                               String passwordHash, boolean enabled, String createdAt) {}
    public record StaffView(String id, String username, String displayName, String role,
                            boolean enabled, String createdAt) {}
    public record StaffInput(String username, String displayName, String role, String password, Boolean enabled) {}
    public record UserRecord(String id, String name, String tier, String vipExpiresAt,
                             boolean banned, String banReason, String note, String updatedAt) {}
    public record SystemNotice(String id, String title, String message, String target, String createdAt) {}
    public record MovieOverride(
            String key, String provider, String slug, boolean hidden, boolean featured,
            String badge, String customTitle, String customPoster, String notice, String updatedAt,
            String tmdbId, String tmdbType, String customTitleLogo, String titleLogoMode,
            String playerOverlayMode, String customBackupUrl, String viewAspect
    ) {
        @JsonCreator
        public MovieOverride(
                @JsonProperty("key") String key,
                @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug,
                @JsonProperty("hidden") boolean hidden,
                @JsonProperty("featured") boolean featured,
                @JsonProperty("badge") String badge,
                @JsonProperty("customTitle") String customTitle,
                @JsonProperty("customPoster") String customPoster,
                @JsonProperty("notice") String notice,
                @JsonProperty("updatedAt") String updatedAt,
                @JsonProperty("tmdbId") String tmdbId,
                @JsonProperty("tmdbType") String tmdbType,
                @JsonProperty("customTitleLogo") String customTitleLogo,
                @JsonProperty("titleLogoMode") String titleLogoMode,
                @JsonProperty("playerOverlayMode") String playerOverlayMode,
                @JsonProperty("customBackupUrl") String customBackupUrl,
                @JsonProperty("viewAspect") String viewAspect
        ) {
            this.key = key;
            this.provider = provider;
            this.slug = slug;
            this.hidden = hidden;
            this.featured = featured;
            this.badge = badge == null ? "" : badge;
            this.customTitle = customTitle == null ? "" : customTitle;
            this.customPoster = customPoster == null ? "" : customPoster;
            this.notice = notice == null ? "" : notice;
            this.updatedAt = updatedAt;
            this.tmdbId = tmdbId == null ? "" : tmdbId;
            this.tmdbType = tmdbType == null ? "" : tmdbType;
            this.customTitleLogo = customTitleLogo == null ? "" : customTitleLogo;
            this.titleLogoMode = (titleLogoMode == null || titleLogoMode.isBlank()) ? "auto" : titleLogoMode;
            this.playerOverlayMode = (playerOverlayMode == null || playerOverlayMode.isBlank()) ? "inherit" : playerOverlayMode;
            this.customBackupUrl = customBackupUrl == null ? "" : customBackupUrl;
            this.viewAspect = normalizeViewAspect(viewAspect);
        }

        private static String normalizeViewAspect(String raw) {
            if (raw == null || raw.isBlank()) return "auto";
            return switch (raw.trim().toLowerCase(Locale.ROOT)) {
                case "vertical" -> "vertical";
                case "landscape" -> "landscape";
                default -> "auto";
            };
        }

        public MovieOverride(
                String key, String provider, String slug, boolean hidden, boolean featured,
                String badge, String customTitle, String customPoster, String notice, String updatedAt,
                String tmdbId, String tmdbType, String customTitleLogo, String titleLogoMode,
                String playerOverlayMode, String customBackupUrl
        ) {
            this(key, provider, slug, hidden, featured, badge, customTitle, customPoster, notice, updatedAt,
                    tmdbId, tmdbType, customTitleLogo, titleLogoMode, playerOverlayMode, customBackupUrl, "auto");
        }

        public MovieOverride(
                String key, String provider, String slug, boolean hidden, boolean featured,
                String badge, String customTitle, String customPoster, String notice, String updatedAt,
                String tmdbId, String tmdbType, String customTitleLogo, String titleLogoMode, String playerOverlayMode
        ) {
            this(key, provider, slug, hidden, featured, badge, customTitle, customPoster, notice, updatedAt,
                    tmdbId, tmdbType, customTitleLogo, titleLogoMode, playerOverlayMode, "", "auto");
        }

        public MovieOverride(String key, String provider, String slug, boolean hidden, boolean featured,
                             String badge, String customTitle, String customPoster, String notice, String updatedAt) {
            this(key, provider, slug, hidden, featured, badge, customTitle, customPoster, notice, updatedAt,
                    "", "", "", "auto", "inherit", "", "auto");
        }
    }

    public record MovieOverrideInput(
            String provider, String slug, Boolean hidden, Boolean featured,
            String badge, String customTitle, String customPoster, String notice,
            String tmdbId, String tmdbType, String customTitleLogo, String titleLogoMode,
            String playerOverlayMode, String customBackupUrl, String viewAspect
    ) {
        @JsonCreator
        public MovieOverrideInput {}

        public MovieOverrideInput(
                String provider, String slug, Boolean hidden, Boolean featured,
                String badge, String customTitle, String customPoster, String notice,
                String tmdbId, String tmdbType, String customTitleLogo, String titleLogoMode,
                String playerOverlayMode, String customBackupUrl
        ) {
            this(provider, slug, hidden, featured, badge, customTitle, customPoster, notice,
                    tmdbId, tmdbType, customTitleLogo, titleLogoMode, playerOverlayMode, customBackupUrl, null);
        }

        public MovieOverrideInput(
                String provider, String slug, Boolean hidden, Boolean featured,
                String badge, String customTitle, String customPoster, String notice,
                String tmdbId, String tmdbType, String customTitleLogo, String titleLogoMode, String playerOverlayMode
        ) {
            this(provider, slug, hidden, featured, badge, customTitle, customPoster, notice,
                    tmdbId, tmdbType, customTitleLogo, titleLogoMode, playerOverlayMode, null, null);
        }

        public MovieOverrideInput(String provider, String slug, Boolean hidden, Boolean featured,
                                  String badge, String customTitle, String customPoster, String notice) {
            this(provider, slug, hidden, featured, badge, customTitle, customPoster, notice,
                    null, null, null, null, null, null, null);
        }
    }
    public record CrawlConfig(boolean autoSyncEnabled, int intervalMinutes, int pagesPerRun,
                              String lastRunAt, String lastStatus, String lastSummary) {
        public static CrawlConfig defaults() {
            return new CrawlConfig(false, 60, 2, null, "idle", "Chưa chạy đồng bộ thủ công.");
        }
    }
    public record CrawlConfigInput(Boolean autoSyncEnabled, Integer intervalMinutes, Integer pagesPerRun) {}
    public record AdsBundle(AdsConfig config, List<AdItem> items, long configVersion) {}
    public record PublicPlacementsResponse(boolean enabled, AdsConfig config, List<AdItem> placements, long configVersion) {}

    public record PublicSitePayload(
            SiteConfig site, AdsConfig ads, List<SystemNotice> notices,
            Map<String, MovieOverride> movieOverrides, long configVersion, StudioConfig studio,
            PlayerInfraConfig playerConfig, List<ServerNodeConfig> serverNodes,
            boolean underAttackMode, Map<String, String> movieLogos, String gaMeasurementId,
            boolean antiDevToolsEnabled
    ) {
        @JsonCreator
        public PublicSitePayload(
                @JsonProperty("site") SiteConfig site,
                @JsonProperty("ads") AdsConfig ads,
                @JsonProperty("notices") List<SystemNotice> notices,
                @JsonProperty("movieOverrides") Map<String, MovieOverride> movieOverrides,
                @JsonProperty("configVersion") long configVersion,
                @JsonProperty("studio") StudioConfig studio,
                @JsonProperty("playerConfig") PlayerInfraConfig playerConfig,
                @JsonProperty("serverNodes") List<ServerNodeConfig> serverNodes,
                @JsonProperty("underAttackMode") boolean underAttackMode,
                @JsonProperty("movieLogos") Map<String, String> movieLogos,
                @JsonProperty("gaMeasurementId") String gaMeasurementId,
                @JsonProperty("antiDevToolsEnabled") Boolean antiDevToolsEnabled
        ) {
            this(site, ads, notices, movieOverrides, configVersion, studio, playerConfig, serverNodes,
                    underAttackMode, movieLogos, gaMeasurementId,
                    antiDevToolsEnabled == null || antiDevToolsEnabled);
        }

        public PublicSitePayload {
            movieLogos = movieLogos == null ? Map.of() : movieLogos;
            gaMeasurementId = gaMeasurementId == null ? "" : gaMeasurementId;
        }

        public PublicSitePayload(SiteConfig site, AdsConfig ads, List<SystemNotice> notices,
                                 Map<String, MovieOverride> movieOverrides, long configVersion, StudioConfig studio,
                                 PlayerInfraConfig playerConfig, List<ServerNodeConfig> serverNodes,
                                 boolean underAttackMode, Map<String, String> movieLogos, String gaMeasurementId) {
            this(site, ads, notices, movieOverrides, configVersion, studio, playerConfig, serverNodes,
                    underAttackMode, movieLogos, gaMeasurementId, true);
        }

        public PublicSitePayload(SiteConfig site, AdsConfig ads, List<SystemNotice> notices,
                                 Map<String, MovieOverride> movieOverrides, long configVersion) {
            this(site, ads, notices, movieOverrides, configVersion, null, null, List.of(), false, Map.of(), "");
        }

        public PublicSitePayload(SiteConfig site, AdsConfig ads, List<SystemNotice> notices,
                                 Map<String, MovieOverride> movieOverrides, long configVersion, StudioConfig studio) {
            this(site, ads, notices, movieOverrides, configVersion, studio, null, List.of(), false, Map.of(), "");
        }

        public PublicSitePayload(SiteConfig site, AdsConfig ads, List<SystemNotice> notices,
                                 Map<String, MovieOverride> movieOverrides, long configVersion, StudioConfig studio,
                                 PlayerInfraConfig playerConfig, List<ServerNodeConfig> serverNodes) {
            this(site, ads, notices, movieOverrides, configVersion, studio, playerConfig, serverNodes, false, Map.of(), "");
        }

        public PublicSitePayload(SiteConfig site, AdsConfig ads, List<SystemNotice> notices,
                                 Map<String, MovieOverride> movieOverrides, long configVersion, StudioConfig studio,
                                 PlayerInfraConfig playerConfig, List<ServerNodeConfig> serverNodes,
                                 boolean underAttackMode) {
            this(site, ads, notices, movieOverrides, configVersion, studio, playerConfig, serverNodes, underAttackMode, Map.of(), "");
        }

        public PublicSitePayload(SiteConfig site, AdsConfig ads, List<SystemNotice> notices,
                                 Map<String, MovieOverride> movieOverrides, long configVersion, StudioConfig studio,
                                 PlayerInfraConfig playerConfig, List<ServerNodeConfig> serverNodes,
                                 boolean underAttackMode, Map<String, String> movieLogos) {
            this(site, ads, notices, movieOverrides, configVersion, studio, playerConfig, serverNodes, underAttackMode, movieLogos, "");
        }
    }

    public record UsersPayload(List<StaffView> staff, List<UserRecord> members, List<SystemNotice> notices) {}

    public record PersistedState(
            SiteConfig siteConfig, AdsConfig adsConfig, List<AdItem> ads,
            List<StaffAccount> staffAccounts, List<UserRecord> members,
            List<SystemNotice> notices, List<MovieOverride> movieOverrides, CrawlConfig crawlConfig
    ) {
        static PersistedState defaults() {
            return new PersistedState(SiteConfig.defaults(), AdsConfig.defaults(),
                    List.of(), List.of(), List.of(), List.of(), List.of(), CrawlConfig.defaults());
        }

        PersistedState normalized() {
            List<AdItem> normAds = ads == null ? List.of() : ads.stream()
                    .map(AdminStateAdsExtension::normalizeAdItem)
                    .filter(Objects::nonNull).toList();
            SiteConfig normSite = siteConfig == null
                    ? SiteConfig.defaults()
                    : siteConfig.withDefaultBrowseProvider(siteConfig.defaultBrowseProvider());
            return new PersistedState(
                    normSite,
                    adsConfig == null ? AdsConfig.defaults() : adsConfig,
                    normAds,
                    staffAccounts == null ? List.of() : staffAccounts,
                    members == null ? List.of() : members,
                    notices == null ? List.of() : notices,
                    movieOverrides == null ? List.of() : movieOverrides,
                    crawlConfig == null ? CrawlConfig.defaults() : crawlConfig
            );
        }

        PersistedState withSiteConfig(SiteConfig next) {
            return new PersistedState(next, adsConfig, ads, staffAccounts, members, notices, movieOverrides, crawlConfig);
        }
        PersistedState withAdsConfig(AdsConfig next) {
            return new PersistedState(siteConfig, next, ads, staffAccounts, members, notices, movieOverrides, crawlConfig);
        }
        PersistedState withAds(List<AdItem> next) {
            return new PersistedState(siteConfig, adsConfig, next, staffAccounts, members, notices, movieOverrides, crawlConfig);
        }
        PersistedState withMembers(List<UserRecord> next) {
            return new PersistedState(siteConfig, adsConfig, ads, staffAccounts, next, notices, movieOverrides, crawlConfig);
        }
        PersistedState withNotices(List<SystemNotice> next) {
            return new PersistedState(siteConfig, adsConfig, ads, staffAccounts, members, next, movieOverrides, crawlConfig);
        }
        PersistedState withMovieOverrides(List<MovieOverride> next) {
            return new PersistedState(siteConfig, adsConfig, ads, staffAccounts, members, notices, next, crawlConfig);
        }
        PersistedState withCrawlConfig(CrawlConfig next) {
            return new PersistedState(siteConfig, adsConfig, ads, staffAccounts, members, notices, movieOverrides, next);
        }
    }
}
