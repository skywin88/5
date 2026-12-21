package com.rapphim.warehouse.service;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.dto.MovieQuery;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.service.AdminStateService.CrawlConfig;
import com.rapphim.warehouse.service.AdminStateService.CrawlConfigInput;
import com.rapphim.warehouse.service.AdminStateService.MovieOverride;
import com.rapphim.warehouse.service.AdminStateService.MovieOverrideInput;
import com.rapphim.warehouse.service.AdminStateService.PersistedState;
import com.rapphim.warehouse.service.AdminStateService.SiteConfig;
import com.rapphim.warehouse.service.AdminStateService.StaffAccount;
import com.rapphim.warehouse.service.AdminStateService.SystemNotice;
import com.rapphim.warehouse.service.AdminStateService.UserRecord;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.cache.Cache;
import org.springframework.cache.CacheManager;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;
import java.util.function.Function;

/**
 * Luu tru nguyen tu cho {@code admin-state.json} va tien ich chuan hoa du lieu dung chung.
 */
final class AdminStatePersistence {

    private static final Logger log = LoggerFactory.getLogger(AdminStatePersistence.class);

    private AdminStatePersistence() {}

    static Path stateFile(AdminProperties adminProperties) {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return (parent != null ? parent : Path.of("data").toAbsolutePath()).resolve("admin-state.json");
    }

    static PersistedState loadOrDefault(AdminProperties adminProperties, ObjectMapper mapper) {
        Path path = stateFile(adminProperties);
        if (!Files.exists(path)) {
            return PersistedState.defaults();
        }
        try {
            PersistedState loaded = mapper.readValue(path.toFile(), PersistedState.class);
            return loaded == null ? PersistedState.defaults() : loaded.normalized();
        } catch (RuntimeException ex) {
            log.warn("[admin-state] Tep {} hong ({}), dung cau hinh mac dinh.", path, ex.getMessage());
            return PersistedState.defaults();
        }
    }

    static void writeToDisk(AdminProperties adminProperties, ObjectMapper mapper, PersistedState target)
            throws IOException {
        Path file = stateFile(adminProperties);
        Path dir = file.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = Files.createTempFile(dir, "admin-state", ".tmp");
        try {
            mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), target);
            try {
                Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    static SiteConfig sanitizeSiteConfig(SiteConfig nextConfig) {
        if (nextConfig == null) {
            return SiteConfig.defaults();
        }
        return new SiteConfig(
                cleanText(nextConfig.siteName(), 60, "VuaPhim"),
                cleanText(nextConfig.siteSlogan(), 140, "Đang mở phim..."),
                sanitizeUrlOrPath(nextConfig.logoUrl(), ""),
                sanitizeUrlOrPath(nextConfig.faviconUrl(), ""),
                nextConfig.headerAnnouncementEnabled(),
                cleanText(nextConfig.headerAnnouncementText(), 240, ""),
                sanitizeUrlOrPath(nextConfig.headerAnnouncementLink(), ""),
                cleanText(nextConfig.playerNoticeText(), 280, ""),
                cleanText(nextConfig.footerText(), 280, "VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao."),
                nextConfig.maintenanceMode(),
                cleanText(nextConfig.maintenanceMessage(), 280,
                        "Hệ thống đang bảo trì nâng cấp, vui lòng quay lại sau ít phút."),
                "light".equalsIgnoreCase(nextConfig.defaultTheme()) ? "light" : "dark",
                sanitizeColor(nextConfig.brandColor(), "#c9a45c"),
                nextConfig.defaultBrowseProvider(),
                nextConfig.footerBadgeEnabled(),
                sanitizeBadgeText(nextConfig.footerBadgeText())
        );
    }

    private static String sanitizeBadgeText(String raw) {
        if (raw == null) {
            return SiteConfig.DEFAULT_FOOTER_BADGE_TEXT;
        }
        String trimmed = raw.trim();
        return trimmed.length() > 120 ? trimmed.substring(0, 120) : trimmed;
    }

    static UserRecord sanitizeMember(UserRecord input) {
        String name = cleanText(input.name(), 50, "");
        if (name.isEmpty()) {
            throw new IllegalArgumentException("Tên thành viên không được để trống.");
        }
        String id = (input.id() != null && !input.id().isBlank()) ? input.id().trim() : UUID.randomUUID().toString();
        String tier = "vip".equalsIgnoreCase(input.tier()) ? "vip" : "free";
        return new UserRecord(
                id,
                name,
                tier,
                cleanIsoOrNull(input.vipExpiresAt()),
                input.banned(),
                cleanText(input.banReason(), 160, ""),
                cleanText(input.note(), 160, ""),
                Instant.now().toString()
        );
    }

    static SystemNotice buildNotice(String title, String message, String target) {
        String cleanTitle = cleanText(title, 100, "Thông báo hệ thống");
        String cleanMsg = cleanText(message, 400, "");
        if (cleanMsg.isEmpty()) {
            throw new IllegalArgumentException("Nội dung thông báo không được để trống.");
        }
        return new SystemNotice(
                UUID.randomUUID().toString(),
                cleanTitle,
                cleanMsg,
                "vip".equalsIgnoreCase(target) ? "vip" : "all",
                Instant.now().toString()
        );
    }

    static MovieOverride buildMovieOverride(MovieOverrideInput input) {
        return buildMovieOverride(input, null);
    }

    static MovieOverride buildMovieOverride(MovieOverrideInput input, MovieOverride existing) {
        String provider = cleanText(input.provider(), 32, "kkphim").toLowerCase(Locale.ROOT);
        String slug = cleanText(input.slug(), 180, "");
        if (slug.isEmpty()) {
            throw new IllegalArgumentException("Thiếu slug phim cần cập nhật.");
        }
        String key = provider + ":" + slug;
        String tmdbId = input.tmdbId() != null
                ? cleanText(input.tmdbId(), 32, "")
                : (existing != null ? cleanText(existing.tmdbId(), 32, "") : "");
        String rawType = input.tmdbType() != null
                ? input.tmdbType()
                : (existing != null ? existing.tmdbType() : "");
        String tmdbType = (rawType == null || rawType.isBlank())
                ? ""
                : ("tv".equalsIgnoreCase(rawType.trim()) ? "tv" : "movie");
        String customTitleLogo = input.customTitleLogo() != null
                ? sanitizeUrlOrPath(input.customTitleLogo(), "")
                : (existing != null ? sanitizeUrlOrPath(existing.customTitleLogo(), "") : "");
        String rawLogoMode = input.titleLogoMode() != null
                ? input.titleLogoMode()
                : (existing != null ? existing.titleLogoMode() : "auto");
        String titleLogoMode = normalizeChoice(rawLogoMode, Set.of("auto", "custom", "none"), "auto");
        String rawOverlayMode = input.playerOverlayMode() != null
                ? input.playerOverlayMode()
                : (existing != null ? existing.playerOverlayMode() : "inherit");
        String playerOverlayMode = normalizeChoice(rawOverlayMode, Set.of("inherit", "show", "hide"), "inherit");
        String customBackupUrl = input.customBackupUrl() != null
                ? sanitizeUrlOrPath(input.customBackupUrl(), "")
                : (existing != null ? sanitizeUrlOrPath(existing.customBackupUrl(), "") : "");
        String existingViewAspect = existing != null
                ? normalizeChoice(existing.viewAspect(), Set.of("auto", "vertical", "landscape"), "auto")
                : "auto";
        String viewAspect = (input.viewAspect() == null || input.viewAspect().isBlank())
                ? existingViewAspect
                : normalizeChoice(input.viewAspect(), Set.of("auto", "vertical", "landscape"), "auto");

        return new MovieOverride(
                key,
                provider,
                slug,
                Boolean.TRUE.equals(input.hidden()),
                Boolean.TRUE.equals(input.featured()),
                cleanText(input.badge(), 40, ""),
                cleanText(input.customTitle(), 180, ""),
                sanitizeUrlOrPath(input.customPoster(), ""),
                cleanText(input.notice(), 240, ""),
                Instant.now().toString(),
                tmdbId,
                tmdbType,
                customTitleLogo,
                titleLogoMode,
                playerOverlayMode,
                customBackupUrl,
                viewAspect
        );
    }

    static CrawlConfig sanitizeCrawlConfig(CrawlConfig current, CrawlConfigInput input) {
        return new CrawlConfig(
                input.autoSyncEnabled() == null ? current.autoSyncEnabled() : input.autoSyncEnabled(),
                clamp(input.intervalMinutes() == null ? current.intervalMinutes() : input.intervalMinutes(), 5, 1440),
                clamp(input.pagesPerRun() == null ? current.pagesPerRun() : input.pagesPerRun(), 1, 10),
                current.lastRunAt(),
                current.lastStatus(),
                current.lastSummary()
        );
    }

    static SiteConfig applyStudioSettings(SiteConfig cur, String brandColor, String defaultTheme, String footerText) {
        String nextTheme = (defaultTheme == null || defaultTheme.isBlank())
                ? cur.defaultTheme()
                : ("light".equalsIgnoreCase(defaultTheme) ? "light" : "dark");
        String nextColor = (brandColor == null || brandColor.isBlank())
                ? cur.brandColor()
                : sanitizeColor(brandColor, cur.brandColor());
        String nextFooter = (footerText == null || footerText.isBlank())
                ? cur.footerText()
                : cleanText(footerText, 280, cur.footerText());
        return new SiteConfig(
                cur.siteName(), cur.siteSlogan(), cur.logoUrl(), cur.faviconUrl(),
                cur.headerAnnouncementEnabled(), cur.headerAnnouncementText(), cur.headerAnnouncementLink(),
                cur.playerNoticeText(), nextFooter, cur.maintenanceMode(), cur.maintenanceMessage(),
                nextTheme, nextColor, cur.defaultBrowseProvider(),
                cur.footerBadgeEnabled(), cur.footerBadgeText()
        );
    }

    static List<com.rapphim.warehouse.service.admin.AdminAuthModels.StaffAccount> toLegacyStaff(
            List<StaffAccount> staff) {
        return staff.stream()
                .map(s -> new com.rapphim.warehouse.service.admin.AdminAuthModels.StaffAccount(
                        s.id(), s.username(), s.displayName(), s.role(),
                        s.passwordHash(), s.enabled(), null, s.createdAt()))
                .toList();
    }

    static <T> List<T> upsert(List<T> list, T item, Function<T, String> keyFn) {
        String key = keyFn.apply(item);
        List<T> next = new ArrayList<>(list.size() + 1);
        boolean replaced = false;
        for (T existing : list) {
            if (keyFn.apply(existing).equals(key)) {
                next.add(item);
                replaced = true;
            } else {
                next.add(existing);
            }
        }
        if (!replaced) next.add(0, item);
        return List.copyOf(next);
    }

    static CrawlConfig runCrawlSync(MovieService movieService, MovieLogoCatalogService logoCatalog,
                                    String provider, int pages, String singleSlug, CrawlConfig current) {
        String targetProvider = cleanText(provider, 32, "kkphim").toLowerCase(Locale.ROOT);
        int safePages = clamp(pages, 1, 10);
        int syncedMovies = 0;
        String summary;
        List<MovieSummary> crawledForLogos = new ArrayList<>();
        if (singleSlug != null && !singleSlug.isBlank()) {
            MovieDetail detail = movieService.findBySlug(targetProvider, singleSlug.trim());
            if (detail != null) {
                syncedMovies = 1;
                crawledForLogos.add(MovieSummary.from(detail));
            }
            summary = "Đồng bộ 1 phim '" + singleSlug.trim() + "' từ máy chủ " + targetProvider;
        } else {
            for (int page = 1; page <= safePages; page++) {
                var pageRes = movieService.latest(targetProvider, MovieQuery.of(page, 24));
                syncedMovies += pageRes.items().size();
                crawledForLogos.addAll(pageRes.items());
                if (pageRes.items().isEmpty()) break;
            }
            summary = "Nạp/đồng bộ " + syncedMovies + " phim (" + safePages + " trang) từ máy chủ " + targetProvider;
        }
        if (logoCatalog != null && !crawledForLogos.isEmpty()) {
            logoCatalog.syncNewMoviesAsync(crawledForLogos);
        }
        return new CrawlConfig(current.autoSyncEnabled(), current.intervalMinutes(),
                current.pagesPerRun(), Instant.now().toString(), "ok", summary);
    }

    static List<String> purgeCache(CacheManager cacheManager, String cacheName) {
        List<String> cleared = new ArrayList<>();
        if (cacheName == null || cacheName.isBlank() || "all".equalsIgnoreCase(cacheName)) {
            for (String name : cacheManager.getCacheNames()) {
                Cache cache = cacheManager.getCache(name);
                if (cache != null) {
                    cache.clear();
                    cleared.add(name);
                }
            }
        } else {
            Cache cache = cacheManager.getCache(cacheName.trim());
            if (cache != null) {
                cache.clear();
                cleared.add(cacheName.trim());
            }
        }
        return cleared;
    }

    static String normalizeChoice(String value, Set<String> allowed, String fallback) {
        if (value == null) return fallback;
        String clean = value.trim().toLowerCase(Locale.ROOT);
        return allowed.contains(clean) ? clean : fallback;
    }

    static String cleanIsoOrNull(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw.trim()).toString();
        } catch (RuntimeException ex) {
            throw new IllegalArgumentException("Định dạng thời gian ISO không hợp lệ: " + raw);
        }
    }

    static String cleanIsoOrNullQuiet(String raw) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw.trim()).toString();
        } catch (RuntimeException ex) {
            return null;
        }
    }

    static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    static String sanitizeUrlOrPath(String raw, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        boolean safeRelative = trimmed.startsWith("/") && !trimmed.startsWith("//");
        if (safeRelative || trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
            return trimmed.length() > 1000 ? trimmed.substring(0, 1000) : trimmed;
        }
        return fallback;
    }

    static String sanitizeColor(String raw, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        return trimmed.matches("^#[0-9a-fA-F]{3,8}$") ? trimmed : fallback;
    }

    static int clamp(int value, int min, int max) {
        return Math.min(max, Math.max(min, value));
    }

    static Integer clampNullable(Integer value, int min, int max) {
        if (value == null || value <= 0) return null;
        return clamp(value, min, max);
    }
}
