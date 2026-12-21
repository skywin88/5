package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * Mo hinh du lieu quan tri kenh truyen hinh (an/hien kenh, ket qua tham do stream, cache logo cuc bo).
 */
public final class TvChannelAdminModels {

    private TvChannelAdminModels() {}

    public static final String PROBE_ALIVE = "alive";
    public static final String PROBE_DEAD = "dead";
    public static final String PROBE_UNKNOWN = "unknown";

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record TvChannelOverride(
            String key,
            boolean hidden,
            boolean manualOverride,
            String probeStatus,
            String probeReason,
            String checkedAt,
            String cachedLogoUrl
    ) {
        @JsonCreator
        public static TvChannelOverride fromJson(
                @JsonProperty("key") String key,
                @JsonProperty("hidden") Boolean hidden,
                @JsonProperty("manualOverride") Boolean manualOverride,
                @JsonProperty("probeStatus") String probeStatus,
                @JsonProperty("probeReason") String probeReason,
                @JsonProperty("checkedAt") String checkedAt,
                @JsonProperty("cachedLogoUrl") String cachedLogoUrl
        ) {
            return new TvChannelOverride(
                    key == null ? "" : key.trim(),
                    Boolean.TRUE.equals(hidden),
                    Boolean.TRUE.equals(manualOverride),
                    normalizeProbeStatus(probeStatus),
                    probeReason == null ? "" : probeReason,
                    checkedAt == null ? "" : checkedAt,
                    cachedLogoUrl == null ? "" : cachedLogoUrl.trim()
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PersistedTvOverrides(
            Map<String, TvChannelOverride> overrides,
            String lastProbedAt
    ) {
        public static PersistedTvOverrides empty() {
            return new PersistedTvOverrides(Map.of(), "");
        }

        @JsonCreator
        public static PersistedTvOverrides fromJson(
                @JsonProperty("overrides") Map<String, TvChannelOverride> overrides,
                @JsonProperty("lastProbedAt") String lastProbedAt
        ) {
            if (overrides == null || overrides.isEmpty()) {
                return new PersistedTvOverrides(Map.of(), lastProbedAt == null ? "" : lastProbedAt);
            }
            Map<String, TvChannelOverride> clean = new LinkedHashMap<>();
            for (Map.Entry<String, TvChannelOverride> entry : overrides.entrySet()) {
                if (entry.getKey() == null || entry.getKey().isBlank() || entry.getValue() == null) {
                    continue;
                }
                TvChannelOverride val = entry.getValue();
                String k = entry.getKey().trim();
                clean.put(k, new TvChannelOverride(
                        k,
                        val.hidden(),
                        val.manualOverride(),
                        normalizeProbeStatus(val.probeStatus()),
                        val.probeReason(),
                        val.checkedAt(),
                        val.cachedLogoUrl()
                ));
            }
            return new PersistedTvOverrides(
                    Collections.unmodifiableMap(clean),
                    lastProbedAt == null ? "" : lastProbedAt
            );
        }
    }

    public record TvChannelAdminItem(
            String key,
            String id,
            String name,
            String logo,
            String cachedLogoUrl,
            String group,
            String url,
            boolean hidden,
            String probeStatus,
            String probeReason,
            String checkedAt
    ) {}

    public record TvChannelAdminBundle(
            List<TvChannelAdminItem> channels,
            int total,
            int visibleCount,
            int hiddenCount,
            int aliveCount,
            int deadCount,
            int unknownCount,
            String lastProbedAt
    ) {}

    public record TvVisibilityItem(String key, Boolean hidden) {}

    public record TvVisibilityRequest(
            String key,
            Boolean hidden,
            List<TvVisibilityItem> updates,
            String action
    ) {}

    public static String normalizeProbeStatus(String raw) {
        if (raw == null) {
            return PROBE_UNKNOWN;
        }
        return switch (raw.trim().toLowerCase()) {
            case PROBE_ALIVE -> PROBE_ALIVE;
            case PROBE_DEAD -> PROBE_DEAD;
            default -> PROBE_UNKNOWN;
        };
    }
}
