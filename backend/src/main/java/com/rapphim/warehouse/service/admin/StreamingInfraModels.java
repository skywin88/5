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
 * Mo hinh du lieu, hang so gioi han va ham chuan hoa cho ha tang streaming
 * ({@code streaming-infra.json}) va bo loc quang cao HLS ({@code hls-rules.json}).
 */
public final class StreamingInfraModels {

    private StreamingInfraModels() {}

    public static final int MAX_BROKEN_LINKS = 100;
    public static final int MAX_SCAN_LINKS = 30;
    public static final int PROBE_TIMEOUT_SECONDS = 4;

    public static final Set<String> VALID_REGIONS = Set.of("all", "vn", "intl");
    public static final Set<String> VALID_HEALTH_STATUSES = Set.of("unknown", "healthy", "degraded", "down");
    public static final Set<String> VALID_QUALITIES = Set.of("auto", "4k", "1080p", "720p", "480p");
    public static final Set<Integer> VALID_SEEK_STEPS = Set.of(5, 10, 15, 30);
    public static final Set<Double> VALID_PLAYBACK_RATES = Set.of(0.75, 1.0, 1.25, 1.5, 2.0);
    public static final Set<String> VALID_BROKEN_STATUSES = Set.of("broken", "resolved", "ignored");
    public static final Set<String> VALID_HLS_PROFILES = Set.of(
            "auto", "kkphim", "kkphim_strict", "aggressive", "none"
    );

    public static final List<String> DEFAULT_AD_KEYWORDS = List.of(
            "adjump", "adsegment", "adsegments", "adserv", "quangcao", "quang-cao", "nhacai", "nha-cai",
            "gamebai", "taixiu", "casino", "shbet", "fb88", "w88", "jun88", "789bet", "hi88", "okvip",
            "new88", "bk8", "mb66", "kufun", "ku777", "thabet", "kubet", "go88", "sunwin", "rikvip",
            "sv388", "soc88", "bet88", "vip88", "nohu", "doubleclick", "googlesyndication", "preroll",
            "midroll", "outstream", "sponsor", "bumper", "9922", "789club", "b52", "hitclub", "iwin",
            "gemwin", "manclub", "yo88", "sun52", "f8bet", "ae888", "mot88", "mu9", "red88", "debet",
            "dabet", "five88", "sin88", "zbet", "may88", "oxbet", "sky88", "ta88", "luck8", "vn88",
            "fun88", "12bet", "m88", "188bet", "v9bet", "dafabet", "ku888", "8xbet", "rik88", "vn138",
            "qh88", "mu88", "tk88", "sodo66", "k8cc", "bong88", "sbotop", "cmd368", "ee88", "onbet",
            "vwin", "win88", "cwin", "uu88", "ku11", "j88", "gk88", "abc8", "hb88", "alo789", "da88",
            "33win", "78win", "88online", "99ok", "bet365", "i999", "i999.ai"
    );

    public static final List<String> DEFAULT_AD_URL_REGEXES = List.of(
            "/(?:ads?|ad_?seg(?:ments?)?|qc|promo|commercial(?:_network)?|quang-?cao|adjump|preroll|midroll|sponsor)/",
            "/v\\d+/[a-zA-Z0-9_-]{16,64}/"
    );

    public static final List<String> DEFAULT_CONVERT_HOST_MARKERS = List.of(
            "phim1280", "phimapi", "kkphim", "phimimg", "opstream", "streamc"
    );

    public static final List<String> DEFAULT_PROVIDER_DISCLOSURES = List.of(
            "kkphim", "phimapi", "ophim", "nguonc", "streamc", "phimimg"
    );

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ServerNodeConfig(
            String code,
            String label,
            boolean enabled,
            int priority,
            int weight,
            String region,
            String backupCode,
            String healthStatus,
            long lastLatencyMs,
            String lastCheckedAt
    ) {
        @JsonCreator
        public static ServerNodeConfig fromJson(
                @JsonProperty("code") String code,
                @JsonProperty("label") String label,
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("priority") Integer priority,
                @JsonProperty("weight") Integer weight,
                @JsonProperty("region") String region,
                @JsonProperty("backupCode") String backupCode,
                @JsonProperty("healthStatus") String healthStatus,
                @JsonProperty("lastLatencyMs") Long lastLatencyMs,
                @JsonProperty("lastCheckedAt") String lastCheckedAt
        ) {
            return new ServerNodeConfig(
                    code, label,
                    enabled == null || enabled,
                    priority == null ? 50 : priority,
                    weight == null ? 50 : weight,
                    region, backupCode, healthStatus,
                    lastLatencyMs == null ? 0L : lastLatencyMs,
                    lastCheckedAt
            );
        }

        public ServerNodeConfig withHealth(String nextStatus, long nextLatencyMs, String nextCheckedAt) {
            return new ServerNodeConfig(
                    code, label, enabled, priority, weight, region, backupCode,
                    normalizeChoice(nextStatus, VALID_HEALTH_STATUSES, "unknown"),
                    Math.max(0L, nextLatencyMs),
                    nextCheckedAt
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ServerNodeUpdateInput(
            String code,
            String label,
            Boolean enabled,
            Integer priority,
            Integer weight,
            String region,
            String backupCode,
            List<ServerNodeUpdateInput> nodes
    ) {
        public List<ServerNodeUpdateInput> resolvedUpdates() {
            if (nodes != null && !nodes.isEmpty()) {
                return nodes;
            }
            if (code != null && !code.isBlank()) {
                return List.of(this);
            }
            return List.of();
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ProbeNodesInput(List<ServerNodeConfig> nodes) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PlayerInfraPatchInput(
            Double defaultPlaybackRate,
            Integer defaultSeekStepSec,
            Boolean autoNextEpisode,
            Integer autoSkipIntroSeconds,
            Boolean showQualityBadge,
            Boolean enableAudioBoost,
            String preferredQuality,
            Boolean showTitleLogoOverlay,
            Integer titleOverlayIntroSeconds,
            Boolean webIntroEnabled,
            String webIntroUrl,
            String webIntroMobileUrl,
            Integer webIntroSkipAfterSec
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PlayerInfraConfig(
            double defaultPlaybackRate,
            int defaultSeekStepSec,
            boolean autoNextEpisode,
            int autoSkipIntroSeconds,
            boolean showQualityBadge,
            boolean enableAudioBoost,
            String preferredQuality,
            boolean showTitleLogoOverlay,
            int titleOverlayIntroSeconds,
            boolean webIntroEnabled,
            String webIntroUrl,
            String webIntroMobileUrl,
            int webIntroSkipAfterSec
    ) {
        /** Constructor 7 tham so giu tuong thich nguoc cho unit test va caller cu. */
        public PlayerInfraConfig(
                double defaultPlaybackRate,
                int defaultSeekStepSec,
                boolean autoNextEpisode,
                int autoSkipIntroSeconds,
                boolean showQualityBadge,
                boolean enableAudioBoost,
                String preferredQuality
        ) {
            this(defaultPlaybackRate, defaultSeekStepSec, autoNextEpisode, autoSkipIntroSeconds,
                    showQualityBadge, enableAudioBoost, preferredQuality, true, 5,
                    false, "", "", 0);
        }

        /** Constructor 9 tham so giu tuong thich nguoc cho caller cu chua co Web Intro. */
        public PlayerInfraConfig(
                double defaultPlaybackRate,
                int defaultSeekStepSec,
                boolean autoNextEpisode,
                int autoSkipIntroSeconds,
                boolean showQualityBadge,
                boolean enableAudioBoost,
                String preferredQuality,
                boolean showTitleLogoOverlay,
                int titleOverlayIntroSeconds
        ) {
            this(defaultPlaybackRate, defaultSeekStepSec, autoNextEpisode, autoSkipIntroSeconds,
                    showQualityBadge, enableAudioBoost, preferredQuality,
                    showTitleLogoOverlay, titleOverlayIntroSeconds,
                    false, "", "", 0);
        }

        @JsonCreator
        public static PlayerInfraConfig fromJson(
                @JsonProperty("defaultPlaybackRate") Double defaultPlaybackRate,
                @JsonProperty("defaultSeekStepSec") Integer defaultSeekStepSec,
                @JsonProperty("autoNextEpisode") Boolean autoNextEpisode,
                @JsonProperty("autoSkipIntroSeconds") Integer autoSkipIntroSeconds,
                @JsonProperty("showQualityBadge") Boolean showQualityBadge,
                @JsonProperty("enableAudioBoost") Boolean enableAudioBoost,
                @JsonProperty("preferredQuality") String preferredQuality,
                @JsonProperty("showTitleLogoOverlay") Boolean showTitleLogoOverlay,
                @JsonProperty("titleOverlayIntroSeconds") Integer titleOverlayIntroSeconds,
                @JsonProperty("webIntroEnabled") Boolean webIntroEnabled,
                @JsonProperty("webIntroUrl") String webIntroUrl,
                @JsonProperty("webIntroMobileUrl") String webIntroMobileUrl,
                @JsonProperty("webIntroSkipAfterSec") Integer webIntroSkipAfterSec
        ) {
            return sanitize(new PlayerInfraConfig(
                    defaultPlaybackRate == null ? 1.0 : defaultPlaybackRate,
                    defaultSeekStepSec == null ? 10 : defaultSeekStepSec,
                    autoNextEpisode == null || autoNextEpisode,
                    autoSkipIntroSeconds == null ? 0 : autoSkipIntroSeconds,
                    showQualityBadge == null || showQualityBadge,
                    Boolean.TRUE.equals(enableAudioBoost),
                    preferredQuality,
                    showTitleLogoOverlay == null || showTitleLogoOverlay,
                    titleOverlayIntroSeconds == null ? 5 : titleOverlayIntroSeconds,
                    Boolean.TRUE.equals(webIntroEnabled),
                    webIntroUrl,
                    webIntroMobileUrl,
                    webIntroSkipAfterSec == null ? 0 : webIntroSkipAfterSec
            ));
        }

        public static PlayerInfraConfig defaults() {
            return new PlayerInfraConfig(
                    1.0, 10, true, 0, true, false, "auto", true, 5,
                    false, "", "", 0
            );
        }

        public static PlayerInfraConfig sanitize(PlayerInfraConfig raw) {
            if (raw == null) return defaults();
            double rate = normalizePlaybackRate(raw.defaultPlaybackRate());
            int seek = VALID_SEEK_STEPS.contains(raw.defaultSeekStepSec()) ? raw.defaultSeekStepSec() : 10;
            int intro = clampInt(raw.autoSkipIntroSeconds(), 0, 180);
            String quality = normalizeChoice(raw.preferredQuality(), VALID_QUALITIES, "auto");
            int logoIntro = clampInt(raw.titleOverlayIntroSeconds(), 0, 15);
            // Chuan hoa URL intro web: chap nhan duong dan noi bo (/...), http(s)://, iframe:, embed:
            String introUrl = sanitizeWebIntroUrl(raw.webIntroUrl());
            String introMobileUrl = sanitizeWebIntroUrl(raw.webIntroMobileUrl());
            int introSkipAfter = clampInt(raw.webIntroSkipAfterSec(), 0, 30);
            return new PlayerInfraConfig(
                    rate, seek, raw.autoNextEpisode(), intro,
                    raw.showQualityBadge(), raw.enableAudioBoost(), quality,
                    raw.showTitleLogoOverlay(), logoIntro,
                    raw.webIntroEnabled(), introUrl, introMobileUrl, introSkipAfter
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record BrokenLinkReport(
            String id,
            String provider,
            String slug,
            String movieName,
            String serverName,
            String episodeName,
            String url,
            int httpStatus,
            String error,
            String checkedAt,
            String status
    ) {
        @JsonCreator
        public static BrokenLinkReport fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug,
                @JsonProperty("movieName") String movieName,
                @JsonProperty("serverName") String serverName,
                @JsonProperty("episodeName") String episodeName,
                @JsonProperty("url") String url,
                @JsonProperty("httpStatus") Integer httpStatus,
                @JsonProperty("error") String error,
                @JsonProperty("checkedAt") String checkedAt,
                @JsonProperty("status") String status
        ) {
            return new BrokenLinkReport(
                    id, provider, slug, movieName, serverName, episodeName, url,
                    httpStatus == null ? 0 : httpStatus,
                    error == null ? "" : error,
                    checkedAt,
                    normalizeChoice(status, VALID_BROKEN_STATUSES, "broken")
            );
        }

        public BrokenLinkReport withStatus(String nextStatus) {
            return new BrokenLinkReport(
                    id, provider, slug, movieName, serverName, episodeName, url,
                    httpStatus, error, checkedAt,
                    normalizeChoice(nextStatus, VALID_BROKEN_STATUSES, status)
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record ScanLinksInput(String provider, Integer limitPages, Integer maxLinks) {}

    public record ScanLinksResult(int scannedCount, int brokenFoundCount, List<BrokenLinkReport> brokenLinks) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record BrokenLinkPatchInput(String status) {}

    public record StreamingOverview(
            List<ServerNodeConfig> nodes,
            PlayerInfraConfig playerConfig,
            List<BrokenLinkReport> brokenLinks
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record HlsStripRules(
            boolean enabled,
            String profile,
            int timeoutMs,
            int maxManifestBytes,
            int maxAdGroupSeconds,
            int maxAdGroupSegments,
            double dominantRatio,
            double maxRemovedRatio,
            List<String> blockedDomains,
            List<String> adKeywords,
            List<String> adUrlRegexes,
            List<String> convertHostMarkers,
            List<String> providerDisclosures
    ) {
        @JsonCreator
        public static HlsStripRules fromJson(
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("profile") String profile,
                @JsonProperty("timeoutMs") Integer timeoutMs,
                @JsonProperty("maxManifestBytes") Integer maxManifestBytes,
                @JsonProperty("maxAdGroupSeconds") Integer maxAdGroupSeconds,
                @JsonProperty("maxAdGroupSegments") Integer maxAdGroupSegments,
                @JsonProperty("dominantRatio") Double dominantRatio,
                @JsonProperty("maxRemovedRatio") Double maxRemovedRatio,
                @JsonProperty("blockedDomains") List<String> blockedDomains,
                @JsonProperty("adKeywords") List<String> adKeywords,
                @JsonProperty("adUrlRegexes") List<String> adUrlRegexes,
                @JsonProperty("convertHostMarkers") List<String> convertHostMarkers,
                @JsonProperty("providerDisclosures") List<String> providerDisclosures
        ) {
            HlsStripRules d = defaults();
            return sanitize(new HlsStripRules(
                    enabled == null ? d.enabled() : enabled,
                    profile == null ? d.profile() : profile,
                    timeoutMs == null ? d.timeoutMs() : timeoutMs,
                    maxManifestBytes == null ? d.maxManifestBytes() : maxManifestBytes,
                    maxAdGroupSeconds == null ? d.maxAdGroupSeconds() : maxAdGroupSeconds,
                    maxAdGroupSegments == null ? d.maxAdGroupSegments() : maxAdGroupSegments,
                    dominantRatio == null ? d.dominantRatio() : dominantRatio,
                    maxRemovedRatio == null ? d.maxRemovedRatio() : maxRemovedRatio,
                    blockedDomains,
                    adKeywords,
                    adUrlRegexes,
                    convertHostMarkers,
                    providerDisclosures
            ));
        }

        public static HlsStripRules defaults() {
            return new HlsStripRules(
                    true,
                    "auto",
                    5500,
                    2 * 1024 * 1024,
                    120,
                    60,
                    0.6,
                    0.45,
                    List.of(),
                    DEFAULT_AD_KEYWORDS,
                    DEFAULT_AD_URL_REGEXES,
                    DEFAULT_CONVERT_HOST_MARKERS,
                    DEFAULT_PROVIDER_DISCLOSURES
            );
        }

        public static HlsStripRules sanitize(HlsStripRules raw) {
            if (raw == null) return defaults();
            HlsStripRules d = defaults();
            List<String> cleanDomains = cleanStringList(raw.blockedDomains(), d.blockedDomains(), true).stream()
                    .map(s -> s.replaceAll("^\\.+", ""))
                    .filter(s -> !s.isEmpty())
                    .toList();
            return new HlsStripRules(
                    raw.enabled(),
                    normalizeHlsProfile(raw.profile()),
                    clampInt(raw.timeoutMs(), 1000, 30_000),
                    clampInt(raw.maxManifestBytes(), 64 * 1024, 10 * 1024 * 1024),
                    clampInt(raw.maxAdGroupSeconds(), 5, 600),
                    clampInt(raw.maxAdGroupSegments(), 1, 300),
                    clampDouble(raw.dominantRatio(), d.dominantRatio(), 0.3, 0.95),
                    clampDouble(raw.maxRemovedRatio(), d.maxRemovedRatio(), 0.05, 0.9),
                    cleanDomains,
                    cleanStringList(raw.adKeywords(), d.adKeywords(), false),
                    cleanStringList(raw.adUrlRegexes(), d.adUrlRegexes(), false),
                    cleanStringList(raw.convertHostMarkers(), d.convertHostMarkers(), true),
                    cleanStringList(raw.providerDisclosures(), d.providerDisclosures(), true)
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedStreamingInfra(
            List<ServerNodeConfig> nodes,
            PlayerInfraConfig playerConfig,
            List<BrokenLinkReport> brokenLinks
    ) {
        public static PersistedStreamingInfra defaults() {
            return new PersistedStreamingInfra(
                    defaultNodes(),
                    PlayerInfraConfig.defaults(),
                    List.of()
            );
        }

        public PersistedStreamingInfra normalized() {
            Map<String, ServerNodeConfig> defaultsByCode = new LinkedHashMap<>();
            for (ServerNodeConfig seed : defaultNodes()) {
                defaultsByCode.put(seed.code(), seed);
            }
            Map<String, ServerNodeConfig> merged = new LinkedHashMap<>();
            if (nodes == null) {
                // Chi nap danh sach mac dinh khi JSON chua co truong nodes
                merged.putAll(defaultsByCode);
            } else {
                for (ServerNodeConfig n : nodes) {
                    if (n == null || n.code() == null || n.code().isBlank()) continue;
                    String code = cleanCode(n.code());
                    if (code.isEmpty()) continue;
                    ServerNodeConfig base = defaultsByCode.get(code);
                    merged.put(code, sanitizeNode(n, base));
                }
            }
            List<BrokenLinkReport> cleanBroken = new ArrayList<>();
            if (brokenLinks != null) {
                for (BrokenLinkReport report : brokenLinks) {
                    if (cleanBroken.size() >= MAX_BROKEN_LINKS) break;
                    if (report == null || report.url() == null || report.url().isBlank()) continue;
                    cleanBroken.add(BrokenLinkReport.fromJson(
                            report.id(), report.provider(), report.slug(), report.movieName(),
                            report.serverName(), report.episodeName(), report.url(),
                            report.httpStatus(), report.error(), report.checkedAt(), report.status()
                    ));
                }
            }
            return new PersistedStreamingInfra(
                    List.copyOf(merged.values()),
                    PlayerInfraConfig.sanitize(playerConfig),
                    List.copyOf(cleanBroken)
            );
        }
    }

    public static List<ServerNodeConfig> defaultNodes() {
        return List.of(
                new ServerNodeConfig("kkphim", "Server #1 (KKPhim)", true, 100, 60, "all", "cms", "unknown", 0L, null),
                new ServerNodeConfig("cms", "Phim Tự Quản (CMS)", true, 95, 50, "all", "kkphim", "unknown", 0L, null),
                new ServerNodeConfig("homelab", "Kho Riêng (Homelab)", true, 90, 50, "all", "cms", "unknown", 0L, null),
                new ServerNodeConfig("nguonc", "Server #2 (NguonC)", false, 80, 40, "all", "kkphim", "unknown", 0L, null),
                new ServerNodeConfig("vsmov", "Server #3 (VSMOV)", false, 60, 30, "vn", "kkphim", "unknown", 0L, null)
        );
    }

    public static ServerNodeConfig sanitizeNode(ServerNodeConfig raw, ServerNodeConfig fallback) {
        String code = cleanCode(raw.code());
        String label = cleanText(raw.label(), 80, fallback != null ? fallback.label() : code);
        int priority = clampInt(raw.priority() <= 0 && fallback != null ? fallback.priority() : raw.priority(), 1, 100);
        int weight = clampInt(raw.weight() <= 0 && fallback != null ? fallback.weight() : raw.weight(), 1, 100);
        String region = normalizeChoice(raw.region(), VALID_REGIONS, fallback != null ? fallback.region() : "all");
        String backup = cleanCode(raw.backupCode());
        if (backup.equals(code)) backup = "";
        String health = normalizeChoice(raw.healthStatus(), VALID_HEALTH_STATUSES, "unknown");
        return new ServerNodeConfig(
                code, label, raw.enabled(), priority, weight, region, backup,
                health, Math.max(0L, raw.lastLatencyMs()), raw.lastCheckedAt()
        );
    }

    public static String normalizeHlsProfile(String raw) {
        if (raw == null || raw.isBlank()) return "auto";
        return switch (raw.trim().toLowerCase(Locale.ROOT)) {
            case "kk", "kkphim" -> "kkphim";
            case "ks", "kkphim_strict" -> "kkphim_strict";
            case "ag", "aggressive" -> "aggressive";
            case "no", "none" -> "none";
            default -> "auto";
        };
    }

    private static double normalizePlaybackRate(double rate) {
        if (!Double.isFinite(rate)) return 1.0;
        for (double valid : VALID_PLAYBACK_RATES) {
            if (Math.abs(rate - valid) < 0.01) return valid;
        }
        return 1.0;
    }

    private static List<String> cleanStringList(List<String> raw, List<String> fallback, boolean lowercase) {
        if (raw == null) return List.copyOf(fallback);
        Set<String> seen = new LinkedHashSet<>();
        for (String item : raw) {
            if (item == null) continue;
            String trimmed = item.trim();
            if (trimmed.isEmpty()) continue;
            seen.add(lowercase ? trimmed.toLowerCase(Locale.ROOT) : trimmed);
        }
        return List.copyOf(seen);
    }

    static String sanitizeWebIntroUrl(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return "";
        String lower = trimmed.toLowerCase(Locale.ROOT);
        boolean valid = (trimmed.startsWith("/") && !trimmed.startsWith("//"))
                || lower.startsWith("https://")
                || lower.startsWith("http://")
                || lower.startsWith("iframe:https://")
                || lower.startsWith("iframe:http://")
                || lower.startsWith("embed:https://")
                || lower.startsWith("embed:http://");
        if (!valid) return "";
        return trimmed.length() > 1000 ? trimmed.substring(0, 1000) : trimmed;
    }

    static String cleanCode(String raw) {
        if (raw == null) return "";
        String clean = raw.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_-]", "");
        return clean.length() > 32 ? clean.substring(0, 32) : clean;
    }

    static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    static String normalizeChoice(String value, Set<String> allowed, String fallback) {
        if (value == null) return fallback;
        String clean = value.trim().toLowerCase(Locale.ROOT);
        return allowed.contains(clean) ? clean : fallback;
    }

    static int clampInt(int value, int min, int max) {
        return Math.min(max, Math.max(min, value));
    }

    private static double clampDouble(double value, double fallback, double min, double max) {
        if (!Double.isFinite(value)) return fallback;
        return Math.min(max, Math.max(min, value));
    }
}
