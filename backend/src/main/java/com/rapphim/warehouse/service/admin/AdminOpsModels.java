package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Mo hinh du lieu cho SEO, Tuong lua & Chong Scrape, Cron Jobs, SMTP an mat khau
 * va Sao luu/Khoi phuc ZIP luu trong {@code ops-state.json}.
 */
public final class AdminOpsModels {

    private AdminOpsModels() {}

    public static final int MAX_EXTRA_SITEMAP_URLS = 50;
    public static final int MAX_BLOCKED_COUNTRIES = 100;
    public static final int MAX_HOTLINK_DOMAINS = 50;
    public static final int MIN_RATE_LIMIT = 10;
    public static final int MAX_RATE_LIMIT = 600;
    public static final int MAX_CMS_PUBLIC_SLUGS = 200;
    public static final int MIN_DEVTOOLS_STRIKES = 3;
    public static final int MAX_DEVTOOLS_STRIKES = 20;
    public static final int DEFAULT_DEVTOOLS_STRIKES = 5;
    public static final int MAX_DEVTOOLS_WHITELIST_IPS = 50;

    public static final List<String> FIXED_CRON_IDS = List.of(
            "auto-crawl-sync", "expire-vip-sweep", "broken-link-scan", "cache-cleanup"
    );

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SeoConfig(
            String canonicalBaseUrl,
            String defaultTitle,
            String titleTemplate,
            String defaultDescription,
            String defaultOgImage,
            String movieTitleTemplate,
            String movieDescTemplate,
            String customRobotsTxt,
            List<String> extraSitemapUrls,
            String keywords,
            String googleSiteVerification,
            boolean allowAdultIndexing
    ) {
        public SeoConfig(
                String canonicalBaseUrl,
                String defaultTitle,
                String titleTemplate,
                String defaultDescription,
                String defaultOgImage,
                String movieTitleTemplate,
                String movieDescTemplate,
                String customRobotsTxt,
                List<String> extraSitemapUrls
        ) {
            this(canonicalBaseUrl, defaultTitle, titleTemplate, defaultDescription,
                    defaultOgImage, movieTitleTemplate, movieDescTemplate, customRobotsTxt,
                    extraSitemapUrls, "", "", true);
        }

        @JsonCreator
        public static SeoConfig fromJson(
                @JsonProperty("canonicalBaseUrl") String canonicalBaseUrl,
                @JsonProperty("defaultTitle") String defaultTitle,
                @JsonProperty("titleTemplate") String titleTemplate,
                @JsonProperty("defaultDescription") String defaultDescription,
                @JsonProperty("defaultOgImage") String defaultOgImage,
                @JsonProperty("movieTitleTemplate") String movieTitleTemplate,
                @JsonProperty("movieDescTemplate") String movieDescTemplate,
                @JsonProperty("customRobotsTxt") String customRobotsTxt,
                @JsonProperty("extraSitemapUrls") List<String> extraSitemapUrls,
                @JsonProperty("keywords") String keywords,
                @JsonProperty("googleSiteVerification") String googleSiteVerification,
                @JsonProperty("allowAdultIndexing") Boolean allowAdultIndexing
        ) {
            return sanitize(new SeoConfig(
                    canonicalBaseUrl, defaultTitle, titleTemplate, defaultDescription,
                    defaultOgImage, movieTitleTemplate, movieDescTemplate, customRobotsTxt, extraSitemapUrls,
                    keywords, googleSiteVerification, allowAdultIndexing == null || allowAdultIndexing
            ));
        }

        public static SeoConfig defaults() {
            return new SeoConfig(
                    "https://vuaphim.vn",
                    "VuaPhim — Xem Phim Online Miễn Phí Chất Lượng Cao",
                    "%s | VuaPhim",
                    "Xem phim bộ, phim lẻ, hoạt hình Vietsub, Thuyết Minh chất lượng HD/4K nhanh và mượt trên VuaPhim.",
                    "",
                    "Xem phim %title% (%year%) %quality% %lang% — VuaPhim",
                    "Xem phim %title% (%originName%) bản đẹp %quality% %lang% miễn phí tại VuaPhim.",
                    "User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/",
                    List.of(),
                    "xem phim online, phim hay, phim vietsub, phim thuyet minh, phim ngan, anime, vuaphim, vuaphimx",
                    "",
                    true
            );
        }

        public static SeoConfig sanitize(SeoConfig raw) {
            SeoConfig d = defaults();
            if (raw == null) return d;
            String baseUrl = (raw.canonicalBaseUrl() != null && raw.canonicalBaseUrl().isBlank())
                    ? ""
                    : sanitizeHttpBaseUrl(raw.canonicalBaseUrl(), d.canonicalBaseUrl());
            List<String> urls = new ArrayList<>();
            if (raw.extraSitemapUrls() != null) {
                Set<String> seen = new LinkedHashSet<>();
                for (String u : raw.extraSitemapUrls()) {
                    if (seen.size() >= MAX_EXTRA_SITEMAP_URLS) break;
                    String clean = sanitizeUrlOrPath(u, "");
                    if (!clean.isEmpty()) seen.add(clean);
                }
                urls.addAll(seen);
            }
            return new SeoConfig(
                    baseUrl,
                    cleanText(raw.defaultTitle(), 140, d.defaultTitle()),
                    cleanText(raw.titleTemplate(), 80, d.titleTemplate()),
                    cleanText(raw.defaultDescription(), 320, d.defaultDescription()),
                    sanitizeUrlOrPath(raw.defaultOgImage(), ""),
                    cleanText(raw.movieTitleTemplate(), 180, d.movieTitleTemplate()),
                    cleanText(raw.movieDescTemplate(), 320, d.movieDescTemplate()),
                    cleanText(raw.customRobotsTxt(), 4000, d.customRobotsTxt()),
                    List.copyOf(urls),
                    raw.keywords() == null ? d.keywords() : cleanText(raw.keywords(), 400, ""),
                    raw.googleSiteVerification() == null ? "" : cleanText(raw.googleSiteVerification(), 120, ""),
                    raw.allowAdultIndexing()
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record FirewallConfig(
            boolean rateLimitEnabled,
            int maxReqPerMin,
            boolean underAttackMode,
            List<String> blockedCountries,
            List<String> blockHotlinkDomains,
            boolean scraperBlockEnabled,
            boolean antiDevToolsEnabled,
            int maxDevToolsStrikes,
            List<String> antiDevToolsWhitelistIps
    ) {
        public FirewallConfig(
                boolean rateLimitEnabled,
                int maxReqPerMin,
                boolean underAttackMode,
                List<String> blockedCountries,
                List<String> blockHotlinkDomains,
                boolean scraperBlockEnabled
        ) {
            this(rateLimitEnabled, maxReqPerMin, underAttackMode, blockedCountries, blockHotlinkDomains,
                    scraperBlockEnabled, true, DEFAULT_DEVTOOLS_STRIKES, List.of());
        }

        @JsonCreator
        public static FirewallConfig fromJson(
                @JsonProperty("rateLimitEnabled") Boolean rateLimitEnabled,
                @JsonProperty("maxReqPerMin") Integer maxReqPerMin,
                @JsonProperty("underAttackMode") Boolean underAttackMode,
                @JsonProperty("blockedCountries") List<String> blockedCountries,
                @JsonProperty("blockHotlinkDomains") List<String> blockHotlinkDomains,
                @JsonProperty("scraperBlockEnabled") Boolean scraperBlockEnabled,
                @JsonProperty("antiDevToolsEnabled") Boolean antiDevToolsEnabled,
                @JsonProperty("maxDevToolsStrikes") Integer maxDevToolsStrikes,
                @JsonProperty("antiDevToolsWhitelistIps") List<String> antiDevToolsWhitelistIps
        ) {
            FirewallConfig d = defaults();
            return sanitize(new FirewallConfig(
                    rateLimitEnabled == null ? d.rateLimitEnabled() : rateLimitEnabled,
                    maxReqPerMin == null ? d.maxReqPerMin() : maxReqPerMin,
                    Boolean.TRUE.equals(underAttackMode),
                    blockedCountries,
                    blockHotlinkDomains,
                    Boolean.TRUE.equals(scraperBlockEnabled),
                    antiDevToolsEnabled == null ? d.antiDevToolsEnabled() : antiDevToolsEnabled,
                    maxDevToolsStrikes == null ? d.maxDevToolsStrikes() : maxDevToolsStrikes,
                    antiDevToolsWhitelistIps
            ));
        }

        public static FirewallConfig defaults() {
            return new FirewallConfig(true, 120, false, List.of(), List.of(), false,
                    true, DEFAULT_DEVTOOLS_STRIKES, List.of());
        }

        public static FirewallConfig sanitize(FirewallConfig raw) {
            if (raw == null) return defaults();
            Set<String> countries = new LinkedHashSet<>();
            if (raw.blockedCountries() != null) {
                for (String code : raw.blockedCountries()) {
                    if (countries.size() >= MAX_BLOCKED_COUNTRIES) break;
                    if (code == null) continue;
                    String c = code.trim().toUpperCase(Locale.ROOT);
                    if (c.matches("^[A-Z]{2}$")) countries.add(c);
                }
            }
            Set<String> domains = new LinkedHashSet<>();
            if (raw.blockHotlinkDomains() != null) {
                for (String dom : raw.blockHotlinkDomains()) {
                    if (domains.size() >= MAX_HOTLINK_DOMAINS) break;
                    String clean = cleanDomain(dom);
                    if (!clean.isEmpty()) domains.add(clean);
                }
            }
            Set<String> whitelist = new LinkedHashSet<>();
            if (raw.antiDevToolsWhitelistIps() != null) {
                for (String entry : raw.antiDevToolsWhitelistIps()) {
                    if (whitelist.size() >= MAX_DEVTOOLS_WHITELIST_IPS) break;
                    if (entry == null || entry.isBlank()) continue;
                    try {
                        whitelist.add(IpMatcher.normalizeTarget(entry));
                    } catch (IllegalArgumentException ignored) {
                        // Bo qua IP/CIDR khong hop le de giu cau hinh tuong lua on dinh.
                    }
                }
            }
            int rate = clampInt(raw.maxReqPerMin() <= 0 ? 120 : raw.maxReqPerMin(), MIN_RATE_LIMIT, MAX_RATE_LIMIT);
            int strikes = clampInt(
                    raw.maxDevToolsStrikes() <= 0 ? DEFAULT_DEVTOOLS_STRIKES : raw.maxDevToolsStrikes(),
                    MIN_DEVTOOLS_STRIKES, MAX_DEVTOOLS_STRIKES
            );
            return new FirewallConfig(
                    raw.rateLimitEnabled(),
                    rate,
                    raw.underAttackMode(),
                    List.copyOf(countries),
                    List.copyOf(domains),
                    raw.scraperBlockEnabled(),
                    raw.antiDevToolsEnabled(),
                    strikes,
                    List.copyOf(whitelist)
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CronJobState(
            String id,
            String name,
            String description,
            String scheduleLabel,
            boolean enabled,
            int intervalMinutes,
            String lastRunAt,
            String lastStatus,
            String lastSummary,
            long runCount
    ) {
        @JsonCreator
        public static CronJobState fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("name") String name,
                @JsonProperty("description") String description,
                @JsonProperty("scheduleLabel") String scheduleLabel,
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("intervalMinutes") Integer intervalMinutes,
                @JsonProperty("lastRunAt") String lastRunAt,
                @JsonProperty("lastStatus") String lastStatus,
                @JsonProperty("lastSummary") String lastSummary,
                @JsonProperty("runCount") Long runCount
        ) {
            int mins = intervalMinutes == null ? 60 : clampInt(intervalMinutes, 5, 10_080);
            String label = (scheduleLabel == null || scheduleLabel.isBlank())
                    ? formatScheduleLabel(mins) : cleanText(scheduleLabel, 60, formatScheduleLabel(mins));
            return new CronJobState(
                    id, name, description, label,
                    enabled == null || enabled,
                    mins,
                    lastRunAt,
                    lastStatus == null ? "idle" : lastStatus,
                    lastSummary == null ? "" : lastSummary,
                    runCount == null ? 0L : Math.max(0L, runCount)
            );
        }

        public CronJobState withUpdatedSchedule(boolean nextEnabled, int nextIntervalMinutes) {
            int mins = clampInt(nextIntervalMinutes, 5, 10_080);
            return new CronJobState(id, name, description, formatScheduleLabel(mins), nextEnabled,
                    mins, lastRunAt, lastStatus, lastSummary, runCount);
        }

        public CronJobState withExecution(String atIso, String status, String summary) {
            return new CronJobState(id, name, description, scheduleLabel, enabled, intervalMinutes,
                    atIso, status, cleanText(summary, 300, ""), runCount + 1);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CronUpdateInput(Boolean enabled, Integer intervalMinutes) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SmtpConfigStored(
            boolean enabled,
            String host,
            int port,
            String username,
            String fromAddress,
            boolean useTls,
            String password,
            boolean forgotPasswordEnabled
    ) {
        public SmtpConfigStored(
                boolean enabled,
                String host,
                int port,
                String username,
                String fromAddress,
                boolean useTls,
                String password
        ) {
            this(enabled, host, port, username, fromAddress, useTls, password, true);
        }

        @JsonCreator
        public static SmtpConfigStored fromJson(
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("host") String host,
                @JsonProperty("port") Integer port,
                @JsonProperty("username") String username,
                @JsonProperty("fromAddress") String fromAddress,
                @JsonProperty("useTls") Boolean useTls,
                @JsonProperty("password") String password,
                @JsonProperty("forgotPasswordEnabled") Boolean forgotPasswordEnabled
        ) {
            return new SmtpConfigStored(
                    Boolean.TRUE.equals(enabled),
                    cleanText(host, 160, ""),
                    port == null || port <= 0 ? 587 : clampInt(port, 1, 65535),
                    cleanText(username, 160, ""),
                    cleanText(fromAddress, 160, ""),
                    useTls == null || useTls,
                    password == null ? "" : password,
                    forgotPasswordEnabled == null || forgotPasswordEnabled
            );
        }

        public static SmtpConfigStored defaults() {
            return new SmtpConfigStored(false, "", 587, "", "", true, "", true);
        }

        public SmtpConfigView toView() {
            return new SmtpConfigView(enabled, host, port, username, fromAddress, useTls,
                    password != null && !password.isBlank(), forgotPasswordEnabled);
        }
    }

    public record SmtpConfigView(
            boolean enabled,
            String host,
            int port,
            String username,
            String fromAddress,
            boolean useTls,
            boolean passwordSet,
            boolean forgotPasswordEnabled
    ) {
        public SmtpConfigView(
                boolean enabled,
                String host,
                int port,
                String username,
                String fromAddress,
                boolean useTls,
                boolean passwordSet
        ) {
            this(enabled, host, port, username, fromAddress, useTls, passwordSet, true);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SmtpConfigInput(
            Boolean enabled,
            String host,
            Integer port,
            String username,
            String fromAddress,
            Boolean useTls,
            String password,
            Boolean clearPassword,
            Boolean forgotPasswordEnabled
    ) {
        public SmtpConfigInput(
                Boolean enabled,
                String host,
                Integer port,
                String username,
                String fromAddress,
                Boolean useTls,
                String password,
                Boolean clearPassword
        ) {
            this(enabled, host, port, username, fromAddress, useTls, password, clearPassword, null);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record SmtpTestInput(String toEmail) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedOpsState(
            SeoConfig seo,
            FirewallConfig firewall,
            List<CronJobState> crons,
            SmtpConfigStored smtp
    ) {
        public static PersistedOpsState defaults() {
            return new PersistedOpsState(
                    SeoConfig.defaults(), FirewallConfig.defaults(), defaultCrons(), SmtpConfigStored.defaults());
        }

        public PersistedOpsState normalized() {
            Map<String, CronJobState> byId = new LinkedHashMap<>();
            for (CronJobState seed : defaultCrons()) byId.put(seed.id(), seed);
            if (crons != null) {
                for (CronJobState c : crons) {
                    if (c == null || !byId.containsKey(c.id())) continue;
                    CronJobState base = byId.get(c.id());
                    int mins = clampInt(c.intervalMinutes() <= 0 ? base.intervalMinutes() : c.intervalMinutes(), 5, 10_080);
                    String label = (c.scheduleLabel() == null || c.scheduleLabel().isBlank())
                            ? formatScheduleLabel(mins) : cleanText(c.scheduleLabel(), 60, formatScheduleLabel(mins));
                    byId.put(c.id(), new CronJobState(
                            base.id(), base.name(), base.description(), label, c.enabled(),
                            mins, c.lastRunAt(), c.lastStatus() == null ? "idle" : c.lastStatus(),
                            c.lastSummary() == null ? "" : c.lastSummary(), Math.max(0L, c.runCount())
                    ));
                }
            }
            return new PersistedOpsState(
                    SeoConfig.sanitize(seo),
                    FirewallConfig.sanitize(firewall),
                    List.copyOf(byId.values()),
                    smtp == null ? SmtpConfigStored.defaults() : smtp
            );
        }
    }

    public record OpsOverview(
            SeoConfig seo,
            FirewallConfig firewall,
            SmtpConfigView smtp,
            List<CronJobState> crons,
            List<String> backupFiles
    ) {}

    public record PublicSeoPayload(
            String canonicalBaseUrl,
            String defaultTitle,
            String titleTemplate,
            String defaultDescription,
            String defaultOgImage,
            String movieTitleTemplate,
            String movieDescTemplate,
            String customRobotsTxt,
            List<String> extraSitemapUrls,
            String keywords,
            String googleSiteVerification,
            boolean allowAdultIndexing,
            boolean underAttackMode,
            List<String> cmsSlugs,
            SeoConfig seo
    ) {
        public PublicSeoPayload(SeoConfig seo, boolean underAttackMode, List<String> cmsSlugs) {
            this(
                    seo.canonicalBaseUrl(), seo.defaultTitle(), seo.titleTemplate(),
                    seo.defaultDescription(), seo.defaultOgImage(), seo.movieTitleTemplate(),
                    seo.movieDescTemplate(), seo.customRobotsTxt(), seo.extraSitemapUrls(),
                    seo.keywords(), seo.googleSiteVerification(), seo.allowAdultIndexing(),
                    underAttackMode, cmsSlugs == null ? List.of() : cmsSlugs, seo
            );
        }
    }

    public record BackupRestoreResult(
            List<String> restoredFiles,
            List<String> skippedFiles,
            int fileCount,
            long totalBytes,
            String restoredAt,
            String message
    ) {}

    public static List<CronJobState> defaultCrons() {
        return List.of(
                new CronJobState("auto-crawl-sync", "Đồng bộ phim tự động",
                        "Cập nhật phim mới từ nguồn chính và làm mới bộ nhớ đệm.",
                        "Mỗi 1 giờ", false, 60, null, "idle", "Chưa chạy", 0L),
                new CronJobState("expire-vip-sweep", "Quét tài khoản VIP hết hạn",
                        "Tự động hạ hạng tài khoản VIP đã quá thời hạn sử dụng.",
                        "Mỗi 1 giờ", true, 60, null, "idle", "Chưa chạy", 0L),
                new CronJobState("broken-link-scan", "Quét liên kết phát hỏng",
                        "Kiểm tra tình trạng phản hồi các tập phim mới cập nhật.",
                        "Mỗi 6 giờ", false, 360, null, "idle", "Chưa chạy", 0L),
                new CronJobState("cache-cleanup", "Dọn dẹp bộ nhớ đệm",
                        "Làm sạch cache cũ để tối ưu mức dùng RAM máy chủ.",
                        "Mỗi 3 giờ", true, 180, null, "idle", "Chưa chạy", 0L)
        );
    }

    static String formatScheduleLabel(int intervalMinutes) {
        if (intervalMinutes >= 60 && intervalMinutes % 60 == 0) {
            return "Mỗi " + (intervalMinutes / 60) + " giờ";
        }
        return "Mỗi " + intervalMinutes + " phút";
    }

    static String cleanDomain(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String s = raw.trim().toLowerCase(Locale.ROOT);
        if (s.startsWith("http://")) s = s.substring(7);
        if (s.startsWith("https://")) s = s.substring(8);
        int slash = s.indexOf('/');
        if (slash > 0) s = s.substring(0, slash);
        int colon = s.indexOf(':');
        if (colon > 0) s = s.substring(0, colon);
        if (s.startsWith("www.")) s = s.substring(4);
        s = s.replaceAll("[^a-z0-9.-]", "");
        return s.length() > 120 ? s.substring(0, 120) : s;
    }

    static String sanitizeHttpBaseUrl(String raw, String fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        String trimmed = raw.trim();
        if (!(trimmed.startsWith("http://") || trimmed.startsWith("https://"))) {
            return fallback;
        }
        while (trimmed.endsWith("/") && trimmed.length() > 8) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed.length() > 240 ? trimmed.substring(0, 240) : trimmed;
    }

    static String sanitizeUrlOrPath(String raw, String fallback) {
        if (raw == null || raw.isBlank()) return fallback;
        String trimmed = raw.trim();
        if (trimmed.startsWith("/") || trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return trimmed.length() > 500 ? trimmed.substring(0, 500) : trimmed;
        }
        return fallback;
    }

    static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    static int clampInt(int value, int min, int max) {
        return Math.min(max, Math.max(min, value));
    }
}
