package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.service.admin.GoogleAnalyticsRealtimeService.Ga4RealtimeSnapshot;

import java.net.URI;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Mo hinh du lieu, hang so gioi han bo nho va tien ich chuan hoa cho
 * Thong ke luu luong, CCU, JVM, Phim va Quang cao ({@code analytics-state.json}).
 */
public final class AdminAnalyticsModels {

    private AdminAnalyticsModels() {}

    public static final int MAX_DAILY_DAYS = 14;
    public static final int MAX_REFERRERS = 40;
    public static final int MAX_TOP_ITEMS = 10;

    public static final Set<String> VALID_DEVICES = Set.of("desktop", "mobile", "tablet", "other");
    public static final Set<String> VALID_PERIODS = Set.of("1d", "7d", "14d");

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedAnalyticsState(
            Map<String, Long> dailyVisits,
            Map<String, Long> referrers,
            Map<String, Long> deviceCounts,
            String updatedAt
    ) {
        @JsonCreator
        public static PersistedAnalyticsState fromJson(
                @JsonProperty("dailyVisits") Map<String, Long> dailyVisits,
                @JsonProperty("referrers") Map<String, Long> referrers,
                @JsonProperty("deviceCounts") Map<String, Long> deviceCounts,
                @JsonProperty("updatedAt") String updatedAt
        ) {
            return new PersistedAnalyticsState(dailyVisits, referrers, deviceCounts, updatedAt).normalized();
        }

        public static PersistedAnalyticsState defaults() {
            return new PersistedAnalyticsState(Map.of(), Map.of(), defaultDeviceMap(), null);
        }

        public PersistedAnalyticsState normalized() {
            LocalDate cutoff = LocalDate.now(ZoneOffset.UTC).minusDays(MAX_DAILY_DAYS - 1L);
            Map<String, Long> cleanDaily = new LinkedHashMap<>();
            if (dailyVisits != null) {
                dailyVisits.entrySet().stream()
                        .filter(e -> e.getKey() != null && e.getValue() != null && e.getValue() > 0)
                        .forEach(e -> {
                            try {
                                LocalDate d = LocalDate.parse(e.getKey().trim());
                                if (!d.isBefore(cutoff)) {
                                    cleanDaily.put(d.toString(), e.getValue());
                                }
                            } catch (RuntimeException ignored) {}
                        });
            }

            Map<String, Long> cleanRefs = new LinkedHashMap<>();
            if (referrers != null) {
                referrers.entrySet().stream()
                        .filter(e -> e.getKey() != null && e.getValue() != null && e.getValue() > 0)
                        .sorted(Map.Entry.<String, Long>comparingByValue(Comparator.reverseOrder())
                                .thenComparing(Map.Entry.comparingByKey()))
                        .limit(MAX_REFERRERS)
                        .forEach(e -> cleanRefs.put(normalizeReferrer(e.getKey()), e.getValue()));
            }

            Map<String, Long> cleanDevices = new LinkedHashMap<>(defaultDeviceMap());
            if (deviceCounts != null) {
                for (String key : VALID_DEVICES) {
                    Long val = deviceCounts.get(key);
                    if (val != null && val > 0) {
                        cleanDevices.put(key, val);
                    }
                }
            }
            return new PersistedAnalyticsState(
                    Collections.unmodifiableMap(cleanDaily),
                    Collections.unmodifiableMap(cleanRefs),
                    Collections.unmodifiableMap(cleanDevices),
                    updatedAt
            );
        }
    }

    public record CcuSnapshot(int liveRooms, int roomViewers, int onlineRecentUsers, int estimatedCcu) {}

    public record SystemSnapshot(
            long heapUsedMb,
            long heapMaxMb,
            long heapUsedBytes,
            long heapMaxBytes,
            double heapPercent,
            int threadCount,
            long uptimeSec,
            int availableProcessors
    ) {}

    public record UsersAnalyticsSummary(
            int totalUsers,
            int verifiedCount,
            int activeVipCount,
            int onlineRecentCount,
            int unreadSupportCount,
            int bannedCount
    ) {}

    public record CatalogAnalyticsSummary(
            int cmsMovies,
            int movieOverrides,
            int brokenLinks,
            int enabledNodes,
            int totalNodes
    ) {}

    public record DailyMetricPoint(String date, long visits, long movieViews) {}

    public record ReferrerStat(String domain, long count) {}

    public record TopMovieMetric(String provider, String slug, String name, long periodViews, long totalViews) {}

    public record TopAdMetric(
            String id,
            String title,
            String placement,
            long impressions,
            long clicks,
            double ctrPercent,
            boolean active
    ) {}

    public record AdPerformanceSummary(
            int totalAds,
            int activeAds,
            long totalImpressions,
            long totalClicks,
            double ctrPercent,
            List<TopAdMetric> topAds
    ) {}

    public record AnalyticsOverview(
            String period,
            String generatedAt,
            CcuSnapshot ccu,
            SystemSnapshot system,
            UsersAnalyticsSummary users,
            CatalogAnalyticsSummary catalog,
            long totalVisits,
            long totalMovieViews,
            long allTimeMovieViews,
            Map<String, Long> deviceCounts,
            List<ReferrerStat> referrers,
            List<DailyMetricPoint> dailySeries,
            List<TopMovieMetric> topMovies,
            AdPerformanceSummary ads,
            Ga4RealtimeSnapshot ga4Realtime
    ) {
        public AnalyticsOverview(
                String period,
                String generatedAt,
                CcuSnapshot ccu,
                SystemSnapshot system,
                UsersAnalyticsSummary users,
                CatalogAnalyticsSummary catalog,
                long totalVisits,
                long totalMovieViews,
                long allTimeMovieViews,
                Map<String, Long> deviceCounts,
                List<ReferrerStat> referrers,
                List<DailyMetricPoint> dailySeries,
                List<TopMovieMetric> topMovies,
                AdPerformanceSummary ads
        ) {
            this(period, generatedAt, ccu, system, users, catalog, totalVisits, totalMovieViews,
                    allTimeMovieViews, deviceCounts, referrers, dailySeries, topMovies, ads, null);
        }
    }

    public static Map<String, Long> defaultDeviceMap() {
        Map<String, Long> map = new LinkedHashMap<>();
        map.put("desktop", 0L);
        map.put("mobile", 0L);
        map.put("tablet", 0L);
        map.put("other", 0L);
        return Collections.unmodifiableMap(map);
    }

    public static String normalizePeriod(String raw) {
        if (raw == null || raw.isBlank()) return "7d";
        String clean = raw.trim().toLowerCase(Locale.ROOT);
        return VALID_PERIODS.contains(clean) ? clean : "7d";
    }

    public static int periodDays(String period) {
        return switch (normalizePeriod(period)) {
            case "1d" -> 1;
            case "14d" -> 14;
            default -> 7;
        };
    }

    public static String normalizeDevice(String raw) {
        if (raw == null || raw.isBlank()) return "other";
        String lower = raw.trim().toLowerCase(Locale.ROOT);
        if (VALID_DEVICES.contains(lower)) return lower;
        if (lower.contains("ipad") || lower.contains("tablet") || lower.contains("playbook") || lower.contains("silk")) {
            return "tablet";
        }
        if (lower.contains("android") && !lower.contains("mobile")) {
            return "tablet";
        }
        if (lower.contains("iphone") || lower.contains("ipod") || lower.contains("mobile")
                || lower.contains("android") || lower.contains("windows phone")) {
            return "mobile";
        }
        if (lower.contains("windows") || lower.contains("mac os x") || lower.contains("macintosh")
                || lower.contains("linux") || lower.contains("cros") || lower.contains("x11")) {
            return "desktop";
        }
        return "other";
    }

    public static String normalizeReferrer(String raw) {
        if (raw == null || raw.isBlank()) return "direct";
        String trimmed = raw.trim();
        if ("direct".equalsIgnoreCase(trimmed)) return "direct";
        String host = trimmed;
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            try {
                host = URI.create(trimmed).getHost();
            } catch (RuntimeException ex) {
                return "direct";
            }
        } else {
            int slash = trimmed.indexOf('/');
            if (slash > 0) host = trimmed.substring(0, slash);
        }
        if (host == null || host.isBlank()) return "direct";
        int colon = host.indexOf(':');
        if (colon > 0) host = host.substring(0, colon);
        String clean = host.trim().toLowerCase(Locale.ROOT);
        if (clean.startsWith("www.")) clean = clean.substring(4);
        clean = clean.replaceAll("[^a-z0-9._-]", "");
        if (clean.isEmpty()) return "direct";
        return clean.length() > 100 ? clean.substring(0, 100) : clean;
    }

    public static String escapeCsvCell(String raw) {
        String val = raw == null ? "" : raw;
        String trimmed = val.trim();
        boolean dangerousPrefix = (!val.isEmpty() && "=+-@\t\r".indexOf(val.charAt(0)) >= 0)
                || (!trimmed.isEmpty() && "=+-@".indexOf(trimmed.charAt(0)) >= 0);
        if (dangerousPrefix) {
            val = "'" + val;
        }
        boolean needsQuotes = dangerousPrefix
                || val.indexOf(',') >= 0
                || val.indexOf('"') >= 0
                || val.indexOf('\n') >= 0
                || val.indexOf('\r') >= 0;
        String escaped = val.replace("\"", "\"\"");
        return needsQuotes ? "\"" + escaped + "\"" : escaped;
    }
}
