package com.rapphim.warehouse.adult.settings;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.common.AtomicFiles;
import com.rapphim.warehouse.config.AdminProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;

/**
 * Quan ly cau hinh nghiep vu cua phan he Phim 18+ (/phim18) luu tai {@code data/adult-settings.json}
 * va dong bo sang bang {@code adult_site_setting} khi ha tang PostgreSQL duoc bat.
 */
@Service
public class AdultSettingsService {

    private static final Logger log = LoggerFactory.getLogger(AdultSettingsService.class);
    private static final String SETTINGS_FILE_NAME = "adult-settings.json";
    private static final String DEFAULT_NEUTRAL_EXIT_URL = "/phimhay";
    private static final String DEFAULT_RTA_LABEL = "";
    private static final Set<String> VALID_APPROVAL_MODES = Set.of("manual_all", "trusted_skip");
    private static final Set<String> VALID_SYNC_MODES = Set.of("fixed_hours", "interval");
    private static final Set<String> VALID_PREVIEW_MOBILE_MODES = Set.of("viewport", "longpress", "glide", "off");
    public static final String DEFAULT_R2_SYNC_HOURS = "0,6";
    public static final int DEFAULT_R2_SYNC_INTERVAL_MINUTES = 720;
    public static final long DEFAULT_CRYPTO_VND_RATE = 25_500L;
    public static final List<String> DEFAULT_EWALLETS = List.of(
            "MoMo", "ZaloPay", "VNPay", "Viettel Money", "ShopeePay");
    public static final List<BankChannel> DEFAULT_BANKS = List.of(
            new BankChannel("vietcombank", "Vietcombank", "VCB", true),
            new BankChannel("mbbank", "MBBank", "MB", true),
            new BankChannel("techcombank", "Techcombank", "TCB", true),
            new BankChannel("acb", "ACB", "ACB", true),
            new BankChannel("bidv", "BIDV", "BIDV", true),
            new BankChannel("vietinbank", "VietinBank", "CTG", true),
            new BankChannel("tpbank", "TPBank", "TPB", true),
            new BankChannel("vpbank", "VPBank", "VPB", true)
    );
    public static final List<CryptoChannel> DEFAULT_CRYPTO_CHANNELS = List.of(
            new CryptoChannel("binance_pay", "Binance Pay / UID", "USDT", "BINANCE_PAY", true, false, false, 50_000L, 0.0, true),
            new CryptoChannel("usdt_trc20", "USDT (TRC20)", "USDT", "TRC20", false, true, false, 100_000L, 1.0, true),
            new CryptoChannel("usdt_bep20", "USDT (BEP20)", "USDT", "BEP20", false, true, false, 100_000L, 0.5, true),
            new CryptoChannel("usdt_erc20", "USDT (ERC20)", "USDT", "ERC20", false, true, false, 200_000L, 2.0, true),
            new CryptoChannel("usdt_sol", "USDT (SOL)", "USDT", "SOL", false, true, false, 100_000L, 0.5, true),
            new CryptoChannel("ton", "TON", "TON", "TON", false, true, true, 100_000L, 0.5, true)
    );

    private final Path settingsFile;
    private final ObjectMapper mapper;
    private final AdultProperties adultProperties;
    private final ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider;
    private final Object lock = new Object();

    private volatile AdultSettings current;

    @Autowired
    public AdultSettingsService(
            AdminProperties adminProperties,
            AdultProperties adultProperties,
            ObjectMapper mapper,
            @Qualifier("adultNamedJdbc") ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider
    ) {
        this(resolveSettingsPath(adminProperties), mapper, adultProperties, adultJdbcProvider);
    }

    public AdultSettingsService(Path settingsFile, ObjectMapper mapper, AdultProperties adultProperties) {
        this(settingsFile, mapper, adultProperties, null);
    }

    AdultSettingsService(
            Path settingsFile,
            ObjectMapper mapper,
            AdultProperties adultProperties,
            ObjectProvider<NamedParameterJdbcTemplate> adultJdbcProvider
    ) {
        this.settingsFile = settingsFile;
        this.mapper = mapper != null ? mapper : new ObjectMapper();
        this.adultProperties = adultProperties != null ? adultProperties : AdultProperties.defaults();
        this.adultJdbcProvider = adultJdbcProvider;
        this.current = loadFromDisk();
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record BankChannel(
            String id,
            String name,
            String code,
            boolean enabled
    ) {
        public BankChannel {
            id = cleanSlug(id, cleanSlug(code, name));
            name = cleanChannelLabel(name, 80, id);
            code = cleanChannelLabel(code, 24, id.toUpperCase(Locale.ROOT));
        }

        @JsonCreator
        public static BankChannel fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("name") String name,
                @JsonProperty("code") String code,
                @JsonProperty("enabled") Boolean enabled
        ) {
            return new BankChannel(id, name, code, enabled == null || enabled);
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record CryptoChannel(
            String id,
            String label,
            String coin,
            String network,
            boolean requiresUid,
            boolean requiresAddress,
            boolean requiresMemo,
            long minVnd,
            double feePct,
            boolean enabled
    ) {
        public CryptoChannel {
            id = cleanSlug(id, cleanSlug(label, coin + "_" + network));
            label = cleanChannelLabel(label, 80, id);
            coin = cleanChannelLabel(coin, 24, "USDT").toUpperCase(Locale.ROOT);
            network = cleanChannelLabel(network, 40, "TRC20").toUpperCase(Locale.ROOT);
            minVnd = Math.max(1000L, minVnd);
            feePct = Double.isFinite(feePct) ? Math.max(0.0, Math.min(50.0, feePct)) : 0.0;
        }

        @JsonCreator
        public static CryptoChannel fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("label") String label,
                @JsonProperty("coin") String coin,
                @JsonProperty("network") String network,
                @JsonProperty("requiresUid") Boolean requiresUid,
                @JsonProperty("requiresAddress") Boolean requiresAddress,
                @JsonProperty("requiresMemo") Boolean requiresMemo,
                @JsonProperty("minVnd") Long minVnd,
                @JsonProperty("feePct") Double feePct,
                @JsonProperty("enabled") Boolean enabled
        ) {
            return new CryptoChannel(
                    id, label, coin, network,
                    Boolean.TRUE.equals(requiresUid),
                    requiresAddress == null ? !Boolean.TRUE.equals(requiresUid) : requiresAddress,
                    Boolean.TRUE.equals(requiresMemo),
                    minVnd != null ? minVnd : 50_000L,
                    feePct != null ? feePct : 0.0,
                    enabled == null || enabled
            );
        }
    }

    public record PayoutChannelsConfig(
            List<String> enabledEwallets,
            List<BankChannel> banks,
            List<CryptoChannel> cryptoChannels,
            long cryptoVndRate
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record PayoutChannelsPatch(
            List<String> enabledEwallets,
            List<BankChannel> banks,
            List<CryptoChannel> cryptoChannels,
            Long cryptoVndRate
    ) {}

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultSettings(
            boolean enabled,
            boolean reelsEnabled,
            boolean moviesEnabled,
            boolean hentaiEnabled,
            boolean roomsEnabled,
            boolean communityEnabled,
            boolean leaderboardEnabled,
            boolean nowWatchingEnabled,
            boolean topTodayEnabled,
            boolean dmEnabled,
            boolean imagesEnabled,
            boolean tvModeEnabled,
            boolean quickExitEscEnabled,
            String approvalMode,
            String neutralExitUrl,
            int gateCookieTtlDays,
            String reviewEtaHours,
            int kycRetentionDays,
            int roomsMaxMembers,
            int maxReelDurationSec,
            int maxReelSizeMb,
            int maxMovieDurationSec,
            int maxMovieSizeMb,
            int rankUploadWeight,
            int rankViewWeight,
            int rankLikeWeight,
            int rankPenaltyWeight,
            String hlsSegmentExt,
            int hlsSegmentSeconds,
            int hlsTargetHeight,
            long rpmVnd,
            long minPayoutVnd,
            boolean allowPublicProfiles,
            boolean allowPublicBackgrounds,
            boolean socialFriendsEnabled,
            boolean socialDmEnabled,
            List<String> enabledEwallets,
            List<BankChannel> banks,
            List<CryptoChannel> cryptoChannels,
            long cryptoVndRate,
            boolean payoutEnabled,
            String payoutNotice,
            boolean r2AutoSyncEnabled,
            String r2SyncScheduleMode,
            String r2SyncHours,
            int r2SyncIntervalMinutes,
            boolean adultPreviewEnabled,
            boolean adultPreviewDesktopEnabled,
            String adultPreviewMobileMode,
            boolean adultPreviewTvEnabled,
            int adultPreviewHoverDelayMs,
            int adultPreviewLongPressMs,
            int adultPreviewDurationSec,
            int adultPreviewMaxWidth,
            boolean adultPreviewReelMode,
            boolean adultPreviewGenerateWebm,
            boolean adultPreviewGenerateFromM3u8,
            boolean adultPreviewLocalFfmpegFallback,
            boolean adultPreviewProgressBar
    ) {
        public AdultSettings {
            enabledEwallets = enabledEwallets == null ? DEFAULT_EWALLETS : List.copyOf(enabledEwallets);
            banks = banks == null ? DEFAULT_BANKS : List.copyOf(banks);
            cryptoChannels = cryptoChannels == null ? DEFAULT_CRYPTO_CHANNELS : List.copyOf(cryptoChannels);
            cryptoVndRate = Math.max(1000L, cryptoVndRate);
            payoutNotice = sanitizePayoutNotice(payoutNotice);
            r2SyncScheduleMode = normalizeSyncModeOrDefault(r2SyncScheduleMode);
            r2SyncHours = normalizeSyncHoursOrDefault(r2SyncHours);
            r2SyncIntervalMinutes = clamp(r2SyncIntervalMinutes <= 0 ? DEFAULT_R2_SYNC_INTERVAL_MINUTES : r2SyncIntervalMinutes, 60, 1440);
            adultPreviewMobileMode = normalizePreviewMobileModeOrDefault(adultPreviewMobileMode);
            adultPreviewHoverDelayMs = clamp(adultPreviewHoverDelayMs <= 0 ? 160 : adultPreviewHoverDelayMs, 150, 2000);
            adultPreviewLongPressMs = clamp(adultPreviewLongPressMs < 0 ? 120 : adultPreviewLongPressMs, 0, 1200);
            adultPreviewDurationSec = clamp(adultPreviewDurationSec <= 0 ? 4 : adultPreviewDurationSec, 3, 6);
            adultPreviewMaxWidth = clamp(adultPreviewMaxWidth <= 0 ? 480 : adultPreviewMaxWidth, 360, 720);
        }

        public AdultSettings(
                boolean enabled, boolean reelsEnabled, boolean moviesEnabled, boolean hentaiEnabled,
                boolean roomsEnabled, boolean communityEnabled, boolean leaderboardEnabled,
                boolean nowWatchingEnabled, boolean topTodayEnabled, boolean dmEnabled,
                boolean imagesEnabled, boolean tvModeEnabled, boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, int gateCookieTtlDays, String reviewEtaHours,
                int kycRetentionDays, int roomsMaxMembers,
                int maxReelDurationSec, int maxReelSizeMb, int maxMovieDurationSec, int maxMovieSizeMb,
                int rankUploadWeight, int rankViewWeight, int rankLikeWeight, int rankPenaltyWeight,
                String hlsSegmentExt, int hlsSegmentSeconds, int hlsTargetHeight,
                long rpmVnd, long minPayoutVnd,
                boolean allowPublicProfiles, boolean allowPublicBackgrounds,
                boolean socialFriendsEnabled, boolean socialDmEnabled,
                List<String> enabledEwallets, List<BankChannel> banks,
                List<CryptoChannel> cryptoChannels, long cryptoVndRate,
                boolean payoutEnabled, String payoutNotice,
                boolean r2AutoSyncEnabled, String r2SyncScheduleMode,
                String r2SyncHours, int r2SyncIntervalMinutes
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, rpmVnd, minPayoutVnd,
                    allowPublicProfiles, allowPublicBackgrounds, socialFriendsEnabled, socialDmEnabled,
                    enabledEwallets, banks, cryptoChannels, cryptoVndRate,
                    payoutEnabled, payoutNotice, r2AutoSyncEnabled, r2SyncScheduleMode,
                    r2SyncHours, r2SyncIntervalMinutes,
                    true, true, "glide", true, 160, 120, 4, 480,
                    true, false, false, true, true);
        }

        public AdultSettings(
                boolean enabled, boolean reelsEnabled, boolean moviesEnabled, boolean hentaiEnabled,
                boolean roomsEnabled, boolean communityEnabled, boolean leaderboardEnabled,
                boolean nowWatchingEnabled, boolean topTodayEnabled, boolean dmEnabled,
                boolean imagesEnabled, boolean tvModeEnabled, boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, int gateCookieTtlDays, String reviewEtaHours,
                int kycRetentionDays, int roomsMaxMembers,
                int maxReelDurationSec, int maxReelSizeMb, int maxMovieDurationSec, int maxMovieSizeMb,
                int rankUploadWeight, int rankViewWeight, int rankLikeWeight, int rankPenaltyWeight,
                String hlsSegmentExt, int hlsSegmentSeconds, int hlsTargetHeight
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, 5000L, 50000L,
                    true, true, true, true,
                    DEFAULT_EWALLETS, DEFAULT_BANKS, DEFAULT_CRYPTO_CHANNELS, DEFAULT_CRYPTO_VND_RATE,
                    true, "", true, "fixed_hours", DEFAULT_R2_SYNC_HOURS, DEFAULT_R2_SYNC_INTERVAL_MINUTES);
        }

        public AdultSettings(
                boolean enabled, boolean reelsEnabled, boolean moviesEnabled, boolean hentaiEnabled,
                boolean roomsEnabled, boolean communityEnabled, boolean leaderboardEnabled,
                boolean nowWatchingEnabled, boolean topTodayEnabled, boolean dmEnabled,
                boolean imagesEnabled, boolean tvModeEnabled, boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, int gateCookieTtlDays, String reviewEtaHours,
                int kycRetentionDays, int roomsMaxMembers,
                int maxReelDurationSec, int maxReelSizeMb, int maxMovieDurationSec, int maxMovieSizeMb,
                int rankUploadWeight, int rankViewWeight, int rankLikeWeight, int rankPenaltyWeight,
                String hlsSegmentExt, int hlsSegmentSeconds, int hlsTargetHeight,
                long rpmVnd, long minPayoutVnd
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, rpmVnd, minPayoutVnd,
                    true, true, true, true,
                    DEFAULT_EWALLETS, DEFAULT_BANKS, DEFAULT_CRYPTO_CHANNELS, DEFAULT_CRYPTO_VND_RATE,
                    true, "", true, "fixed_hours", DEFAULT_R2_SYNC_HOURS, DEFAULT_R2_SYNC_INTERVAL_MINUTES);
        }

        public AdultSettings(
                boolean enabled, boolean reelsEnabled, boolean moviesEnabled, boolean hentaiEnabled,
                boolean roomsEnabled, boolean communityEnabled, boolean leaderboardEnabled,
                boolean nowWatchingEnabled, boolean topTodayEnabled, boolean dmEnabled,
                boolean imagesEnabled, boolean tvModeEnabled, boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, int gateCookieTtlDays, String reviewEtaHours,
                int kycRetentionDays, int roomsMaxMembers,
                int maxReelDurationSec, int maxReelSizeMb, int maxMovieDurationSec, int maxMovieSizeMb,
                int rankUploadWeight, int rankViewWeight, int rankLikeWeight, int rankPenaltyWeight,
                String hlsSegmentExt, int hlsSegmentSeconds, int hlsTargetHeight,
                long rpmVnd, long minPayoutVnd,
                boolean allowPublicProfiles, boolean allowPublicBackgrounds,
                boolean socialFriendsEnabled, boolean socialDmEnabled,
                List<String> enabledEwallets, List<BankChannel> banks,
                List<CryptoChannel> cryptoChannels, long cryptoVndRate
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, rpmVnd, minPayoutVnd,
                    allowPublicProfiles, allowPublicBackgrounds, socialFriendsEnabled, socialDmEnabled,
                    enabledEwallets, banks, cryptoChannels, cryptoVndRate,
                    true, "", true, "fixed_hours", DEFAULT_R2_SYNC_HOURS, DEFAULT_R2_SYNC_INTERVAL_MINUTES);
        }

        @JsonCreator
        public static AdultSettings fromJson(
                @JsonProperty("enabled") boolean enabled,
                @JsonProperty("reelsEnabled") boolean reelsEnabled,
                @JsonProperty("moviesEnabled") boolean moviesEnabled,
                @JsonProperty("hentaiEnabled") boolean hentaiEnabled,
                @JsonProperty("roomsEnabled") boolean roomsEnabled,
                @JsonProperty("communityEnabled") boolean communityEnabled,
                @JsonProperty("leaderboardEnabled") boolean leaderboardEnabled,
                @JsonProperty("nowWatchingEnabled") boolean nowWatchingEnabled,
                @JsonProperty("topTodayEnabled") boolean topTodayEnabled,
                @JsonProperty("dmEnabled") Boolean dmEnabled,
                @JsonProperty("imagesEnabled") boolean imagesEnabled,
                @JsonProperty("tvModeEnabled") boolean tvModeEnabled,
                @JsonProperty("quickExitEscEnabled") boolean quickExitEscEnabled,
                @JsonProperty("approvalMode") String approvalMode,
                @JsonProperty("neutralExitUrl") String neutralExitUrl,
                @JsonProperty("gateCookieTtlDays") int gateCookieTtlDays,
                @JsonProperty("reviewEtaHours") String reviewEtaHours,
                @JsonProperty("kycRetentionDays") int kycRetentionDays,
                @JsonProperty("roomsMaxMembers") int roomsMaxMembers,
                @JsonProperty("maxReelDurationSec") int maxReelDurationSec,
                @JsonProperty("maxReelSizeMb") int maxReelSizeMb,
                @JsonProperty("maxMovieDurationSec") int maxMovieDurationSec,
                @JsonProperty("maxMovieSizeMb") int maxMovieSizeMb,
                @JsonProperty("rankUploadWeight") int rankUploadWeight,
                @JsonProperty("rankViewWeight") int rankViewWeight,
                @JsonProperty("rankLikeWeight") int rankLikeWeight,
                @JsonProperty("rankPenaltyWeight") int rankPenaltyWeight,
                @JsonProperty("hlsSegmentExt") String hlsSegmentExt,
                @JsonProperty("hlsSegmentSeconds") int hlsSegmentSeconds,
                @JsonProperty("hlsTargetHeight") int hlsTargetHeight,
                @JsonProperty("rpmVnd") Long rpmVnd,
                @JsonProperty("minPayoutVnd") Long minPayoutVnd,
                @JsonProperty("allowPublicProfiles") Boolean allowPublicProfiles,
                @JsonProperty("allowPublicBackgrounds") Boolean allowPublicBackgrounds,
                @JsonProperty("socialFriendsEnabled") Boolean socialFriendsEnabled,
                @JsonProperty("socialDmEnabled") Boolean socialDmEnabled,
                @JsonProperty("enabledEwallets") List<String> enabledEwallets,
                @JsonProperty("banks") List<BankChannel> banks,
                @JsonProperty("cryptoChannels") List<CryptoChannel> cryptoChannels,
                @JsonProperty("cryptoVndRate") Long cryptoVndRate,
                @JsonProperty("payoutEnabled") Boolean payoutEnabled,
                @JsonProperty("payoutNotice") String payoutNotice,
                @JsonProperty("r2AutoSyncEnabled") Boolean r2AutoSyncEnabled,
                @JsonProperty("r2SyncScheduleMode") String r2SyncScheduleMode,
                @JsonProperty("r2SyncHours") String r2SyncHours,
                @JsonProperty("r2SyncIntervalMinutes") Integer r2SyncIntervalMinutes,
                @JsonProperty("adultPreviewEnabled") Boolean adultPreviewEnabled,
                @JsonProperty("adultPreviewDesktopEnabled") Boolean adultPreviewDesktopEnabled,
                @JsonProperty("adultPreviewMobileMode") String adultPreviewMobileMode,
                @JsonProperty("adultPreviewTvEnabled") Boolean adultPreviewTvEnabled,
                @JsonProperty("adultPreviewHoverDelayMs") Integer adultPreviewHoverDelayMs,
                @JsonProperty("adultPreviewLongPressMs") Integer adultPreviewLongPressMs,
                @JsonProperty("adultPreviewDurationSec") Integer adultPreviewDurationSec,
                @JsonProperty("adultPreviewMaxWidth") Integer adultPreviewMaxWidth,
                @JsonProperty("adultPreviewReelMode") Boolean adultPreviewReelMode,
                @JsonProperty("adultPreviewGenerateWebm") Boolean adultPreviewGenerateWebm,
                @JsonProperty("adultPreviewGenerateFromM3u8") Boolean adultPreviewGenerateFromM3u8,
                @JsonProperty("adultPreviewLocalFfmpegFallback") Boolean adultPreviewLocalFfmpegFallback,
                @JsonProperty("adultPreviewProgressBar") Boolean adultPreviewProgressBar
        ) {
            return new AdultSettings(
                    enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled == null || dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight,
                    rpmVnd == null ? 5000L : Math.max(0L, rpmVnd),
                    minPayoutVnd == null ? 50000L : Math.max(1000L, minPayoutVnd),
                    allowPublicProfiles == null || allowPublicProfiles,
                    allowPublicBackgrounds == null || allowPublicBackgrounds,
                    socialFriendsEnabled == null || socialFriendsEnabled,
                    socialDmEnabled == null || socialDmEnabled,
                    enabledEwallets == null ? DEFAULT_EWALLETS : sanitizeEwallets(enabledEwallets),
                    banks == null ? DEFAULT_BANKS : sanitizeBanks(banks),
                    cryptoChannels == null ? DEFAULT_CRYPTO_CHANNELS : sanitizeCryptoChannels(cryptoChannels),
                    cryptoVndRate == null ? DEFAULT_CRYPTO_VND_RATE : Math.max(1000L, cryptoVndRate),
                    payoutEnabled == null || payoutEnabled,
                    sanitizePayoutNotice(payoutNotice),
                    r2AutoSyncEnabled == null || r2AutoSyncEnabled,
                    normalizeSyncModeOrDefault(r2SyncScheduleMode),
                    normalizeSyncHoursOrDefault(r2SyncHours),
                    r2SyncIntervalMinutes == null
                            ? DEFAULT_R2_SYNC_INTERVAL_MINUTES
                            : clamp(r2SyncIntervalMinutes, 60, 1440),
                    adultPreviewEnabled == null || adultPreviewEnabled,
                    adultPreviewDesktopEnabled == null || adultPreviewDesktopEnabled,
                    normalizePreviewMobileModeOrDefault(adultPreviewMobileMode),
                    adultPreviewTvEnabled == null || adultPreviewTvEnabled,
                    adultPreviewHoverDelayMs == null ? 160 : clamp(adultPreviewHoverDelayMs, 150, 2000),
                    adultPreviewLongPressMs == null ? 120 : clamp(adultPreviewLongPressMs, 0, 1200),
                    adultPreviewDurationSec == null ? 4 : clamp(adultPreviewDurationSec, 3, 6),
                    adultPreviewMaxWidth == null ? 480 : clamp(adultPreviewMaxWidth, 360, 720),
                    adultPreviewReelMode == null || adultPreviewReelMode,
                    Boolean.TRUE.equals(adultPreviewGenerateWebm),
                    Boolean.TRUE.equals(adultPreviewGenerateFromM3u8),
                    adultPreviewLocalFfmpegFallback == null || adultPreviewLocalFfmpegFallback,
                    adultPreviewProgressBar == null || adultPreviewProgressBar
            );
        }

        public static AdultSettings defaults(AdultProperties props) {
            AdultProperties p = props != null ? props : AdultProperties.defaults();
            return new AdultSettings(
                    false,
                    false,
                    false,
                    false,
                    false,
                    false,
                    false,
                    false,
                    false,
                    true,
                    false,
                    false,
                    true,
                    "manual_all",
                    sanitizeNeutralExitUrl(p.neutralExitUrl(), props),
                    30,
                    "24-72",
                    30,
                    5,
                    180,
                    200,
                    3600,
                    2048,
                    10,
                    1,
                    3,
                    50,
                    p.r2().hlsSegmentExt(),
                    p.r2().hlsSegmentSeconds(),
                    p.r2().hlsTargetHeight(),
                    5000L,
                    50000L,
                    true,
                    true,
                    true,
                    true,
                    DEFAULT_EWALLETS,
                    DEFAULT_BANKS,
                    DEFAULT_CRYPTO_CHANNELS,
                    DEFAULT_CRYPTO_VND_RATE,
                    true,
                    "",
                    true,
                    "fixed_hours",
                    DEFAULT_R2_SYNC_HOURS,
                    DEFAULT_R2_SYNC_INTERVAL_MINUTES,
                    true,
                    true,
                    "glide",
                    true,
                    160,
                    120,
                    4,
                    480,
                    true,
                    false,
                    false,
                    true,
                    true
            );
        }
    }

    @JsonIgnoreProperties(ignoreUnknown = true)
    public record AdultSettingsPatch(
            Boolean enabled,
            Boolean reelsEnabled,
            Boolean moviesEnabled,
            Boolean hentaiEnabled,
            Boolean roomsEnabled,
            Boolean communityEnabled,
            Boolean leaderboardEnabled,
            Boolean nowWatchingEnabled,
            Boolean topTodayEnabled,
            Boolean dmEnabled,
            Boolean imagesEnabled,
            Boolean tvModeEnabled,
            Boolean quickExitEscEnabled,
            String approvalMode,
            String neutralExitUrl,
            Integer gateCookieTtlDays,
            String reviewEtaHours,
            Integer kycRetentionDays,
            Integer roomsMaxMembers,
            Integer maxReelDurationSec,
            Integer maxReelSizeMb,
            Integer maxMovieDurationSec,
            Integer maxMovieSizeMb,
            Integer rankUploadWeight,
            Integer rankViewWeight,
            Integer rankLikeWeight,
            Integer rankPenaltyWeight,
            String hlsSegmentExt,
            Integer hlsSegmentSeconds,
            Integer hlsTargetHeight,
            Long rpmVnd,
            Long minPayoutVnd,
            Boolean allowPublicProfiles,
            Boolean allowPublicBackgrounds,
            Boolean socialFriendsEnabled,
            Boolean socialDmEnabled,
            List<String> enabledEwallets,
            List<BankChannel> banks,
            List<CryptoChannel> cryptoChannels,
            Long cryptoVndRate,
            Boolean payoutEnabled,
            String payoutNotice,
            Boolean r2AutoSyncEnabled,
            String r2SyncScheduleMode,
            String r2SyncHours,
            Integer r2SyncIntervalMinutes,
            Boolean adultPreviewEnabled,
            Boolean adultPreviewDesktopEnabled,
            String adultPreviewMobileMode,
            Boolean adultPreviewTvEnabled,
            Integer adultPreviewHoverDelayMs,
            Integer adultPreviewLongPressMs,
            Integer adultPreviewDurationSec,
            Integer adultPreviewMaxWidth,
            Boolean adultPreviewReelMode,
            Boolean adultPreviewGenerateWebm,
            Boolean adultPreviewGenerateFromM3u8,
            Boolean adultPreviewLocalFfmpegFallback,
            Boolean adultPreviewProgressBar
    ) {
        @JsonCreator
        public AdultSettingsPatch {}

        public AdultSettingsPatch(
                Boolean enabled, Boolean reelsEnabled, Boolean moviesEnabled, Boolean hentaiEnabled,
                Boolean roomsEnabled, Boolean communityEnabled, Boolean leaderboardEnabled,
                Boolean nowWatchingEnabled, Boolean topTodayEnabled, Boolean dmEnabled,
                Boolean imagesEnabled, Boolean tvModeEnabled, Boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, Integer gateCookieTtlDays, String reviewEtaHours,
                Integer kycRetentionDays, Integer roomsMaxMembers,
                Integer maxReelDurationSec, Integer maxReelSizeMb, Integer maxMovieDurationSec, Integer maxMovieSizeMb,
                Integer rankUploadWeight, Integer rankViewWeight, Integer rankLikeWeight, Integer rankPenaltyWeight,
                String hlsSegmentExt, Integer hlsSegmentSeconds, Integer hlsTargetHeight
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, null, null,
                    null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null, null, null, null);
        }

        public AdultSettingsPatch(
                Boolean enabled, Boolean reelsEnabled, Boolean moviesEnabled, Boolean hentaiEnabled,
                Boolean roomsEnabled, Boolean communityEnabled, Boolean leaderboardEnabled,
                Boolean nowWatchingEnabled, Boolean topTodayEnabled, Boolean dmEnabled,
                Boolean imagesEnabled, Boolean tvModeEnabled, Boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, Integer gateCookieTtlDays, String reviewEtaHours,
                Integer kycRetentionDays, Integer roomsMaxMembers,
                Integer maxReelDurationSec, Integer maxReelSizeMb, Integer maxMovieDurationSec, Integer maxMovieSizeMb,
                Integer rankUploadWeight, Integer rankViewWeight, Integer rankLikeWeight, Integer rankPenaltyWeight,
                String hlsSegmentExt, Integer hlsSegmentSeconds, Integer hlsTargetHeight,
                Long rpmVnd, Long minPayoutVnd
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, rpmVnd, minPayoutVnd,
                    null, null, null, null, null, null, null, null,
                    null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null, null, null, null);
        }

        public AdultSettingsPatch(
                Boolean enabled, Boolean reelsEnabled, Boolean moviesEnabled, Boolean hentaiEnabled,
                Boolean roomsEnabled, Boolean communityEnabled, Boolean leaderboardEnabled,
                Boolean nowWatchingEnabled, Boolean topTodayEnabled, Boolean dmEnabled,
                Boolean imagesEnabled, Boolean tvModeEnabled, Boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, Integer gateCookieTtlDays, String reviewEtaHours,
                Integer kycRetentionDays, Integer roomsMaxMembers,
                Integer maxReelDurationSec, Integer maxReelSizeMb, Integer maxMovieDurationSec, Integer maxMovieSizeMb,
                Integer rankUploadWeight, Integer rankViewWeight, Integer rankLikeWeight, Integer rankPenaltyWeight,
                String hlsSegmentExt, Integer hlsSegmentSeconds, Integer hlsTargetHeight,
                Long rpmVnd, Long minPayoutVnd,
                Boolean allowPublicProfiles, Boolean allowPublicBackgrounds,
                Boolean socialFriendsEnabled, Boolean socialDmEnabled,
                List<String> enabledEwallets, List<BankChannel> banks,
                List<CryptoChannel> cryptoChannels, Long cryptoVndRate
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, rpmVnd, minPayoutVnd,
                    allowPublicProfiles, allowPublicBackgrounds, socialFriendsEnabled, socialDmEnabled,
                    enabledEwallets, banks, cryptoChannels, cryptoVndRate,
                    null, null, null, null, null, null,
                    null, null, null, null, null, null, null, null, null, null, null, null, null);
        }

        public AdultSettingsPatch(
                Boolean enabled, Boolean reelsEnabled, Boolean moviesEnabled, Boolean hentaiEnabled,
                Boolean roomsEnabled, Boolean communityEnabled, Boolean leaderboardEnabled,
                Boolean nowWatchingEnabled, Boolean topTodayEnabled, Boolean dmEnabled,
                Boolean imagesEnabled, Boolean tvModeEnabled, Boolean quickExitEscEnabled,
                String approvalMode, String neutralExitUrl, Integer gateCookieTtlDays, String reviewEtaHours,
                Integer kycRetentionDays, Integer roomsMaxMembers,
                Integer maxReelDurationSec, Integer maxReelSizeMb, Integer maxMovieDurationSec, Integer maxMovieSizeMb,
                Integer rankUploadWeight, Integer rankViewWeight, Integer rankLikeWeight, Integer rankPenaltyWeight,
                String hlsSegmentExt, Integer hlsSegmentSeconds, Integer hlsTargetHeight,
                Long rpmVnd, Long minPayoutVnd,
                Boolean allowPublicProfiles, Boolean allowPublicBackgrounds,
                Boolean socialFriendsEnabled, Boolean socialDmEnabled,
                List<String> enabledEwallets, List<BankChannel> banks,
                List<CryptoChannel> cryptoChannels, Long cryptoVndRate,
                Boolean payoutEnabled, String payoutNotice,
                Boolean r2AutoSyncEnabled, String r2SyncScheduleMode,
                String r2SyncHours, Integer r2SyncIntervalMinutes
        ) {
            this(enabled, reelsEnabled, moviesEnabled, hentaiEnabled, roomsEnabled, communityEnabled,
                    leaderboardEnabled, nowWatchingEnabled, topTodayEnabled, dmEnabled, imagesEnabled,
                    tvModeEnabled, quickExitEscEnabled, approvalMode, neutralExitUrl, gateCookieTtlDays,
                    reviewEtaHours, kycRetentionDays, roomsMaxMembers, maxReelDurationSec, maxReelSizeMb,
                    maxMovieDurationSec, maxMovieSizeMb, rankUploadWeight, rankViewWeight, rankLikeWeight,
                    rankPenaltyWeight, hlsSegmentExt, hlsSegmentSeconds, hlsTargetHeight, rpmVnd, minPayoutVnd,
                    allowPublicProfiles, allowPublicBackgrounds, socialFriendsEnabled, socialDmEnabled,
                    enabledEwallets, banks, cryptoChannels, cryptoVndRate,
                    payoutEnabled, payoutNotice, r2AutoSyncEnabled, r2SyncScheduleMode,
                    r2SyncHours, r2SyncIntervalMinutes,
                    null, null, null, null, null, null, null, null, null, null, null, null, null);
        }
    }

    public record PublicAdultConfig(
            boolean enabled,
            String neutralExitUrl,
            int gateCookieTtlDays,
            String reviewEtaHours,
            int roomsMaxMembers,
            boolean quickExitEscEnabled,
            boolean tvModeEnabled,
            String rtaLabel,
            boolean adultPreviewEnabled,
            boolean adultPreviewDesktopEnabled,
            String adultPreviewMobileMode,
            boolean adultPreviewTvEnabled,
            int adultPreviewHoverDelayMs,
            int adultPreviewLongPressMs,
            int adultPreviewDurationSec,
            boolean adultPreviewProgressBar
    ) {
        public PublicAdultConfig(
                boolean enabled,
                String neutralExitUrl,
                int gateCookieTtlDays,
                String reviewEtaHours,
                int roomsMaxMembers,
                boolean quickExitEscEnabled,
                boolean tvModeEnabled,
                String rtaLabel
        ) {
            this(enabled, neutralExitUrl, gateCookieTtlDays, reviewEtaHours, roomsMaxMembers,
                    quickExitEscEnabled, tvModeEnabled, rtaLabel,
                    true, true, "glide", true, 160, 120, 4, true);
        }
    }

    public AdultSettings getSettings() {
        return current;
    }

    public PublicAdultConfig publicConfig() {
        AdultSettings s = current;
        return new PublicAdultConfig(
                s.enabled(),
                s.neutralExitUrl(),
                s.gateCookieTtlDays(),
                s.reviewEtaHours(),
                s.roomsMaxMembers(),
                s.quickExitEscEnabled(),
                s.tvModeEnabled(),
                DEFAULT_RTA_LABEL,
                s.adultPreviewEnabled(),
                s.adultPreviewDesktopEnabled(),
                s.adultPreviewMobileMode(),
                s.adultPreviewTvEnabled(),
                s.adultPreviewHoverDelayMs(),
                s.adultPreviewLongPressMs(),
                s.adultPreviewDurationSec(),
                s.adultPreviewProgressBar()
        );
    }

    public AdultSettings updateSettings(AdultSettingsPatch patch) {
        if (patch == null) {
            return current;
        }
        synchronized (lock) {
            AdultSettings base = current;

            String approvalMode = base.approvalMode();
            if (patch.approvalMode() != null) {
                String candidate = patch.approvalMode().trim().toLowerCase(Locale.ROOT);
                if (!VALID_APPROVAL_MODES.contains(candidate)) {
                    throw new IllegalArgumentException(
                            "Chế độ duyệt chỉ chấp nhận 'manual_all' hoặc 'trusted_skip', không được phép tắt duyệt.");
                }
                approvalMode = candidate;
            }

            String neutralExitUrl = base.neutralExitUrl();
            if (patch.neutralExitUrl() != null) {
                neutralExitUrl = validateNeutralExitUrl(patch.neutralExitUrl());
            }

            String reviewEtaHours = base.reviewEtaHours();
            if (patch.reviewEtaHours() != null) {
                String trimmed = patch.reviewEtaHours().trim();
                reviewEtaHours = trimmed.isEmpty() ? "24-72" : (trimmed.length() > 32 ? trimmed.substring(0, 32) : trimmed);
            }

            String hlsSegmentExt = base.hlsSegmentExt();
            if (patch.hlsSegmentExt() != null) {
                String ext = patch.hlsSegmentExt().trim().toLowerCase(Locale.ROOT);
                if (!"jpg".equals(ext) && !"ts".equals(ext)) {
                    throw new IllegalArgumentException("Đuôi segment HLS chỉ hỗ trợ 'jpg' hoặc 'ts'.");
                }
                hlsSegmentExt = ext;
            }

            String r2SyncScheduleMode = base.r2SyncScheduleMode();
            if (patch.r2SyncScheduleMode() != null) {
                r2SyncScheduleMode = validateSyncMode(patch.r2SyncScheduleMode());
            }

            String r2SyncHours = base.r2SyncHours();
            if (patch.r2SyncHours() != null) {
                r2SyncHours = validateAndNormalizeSyncHours(patch.r2SyncHours());
            }

            String adultPreviewMobileMode = base.adultPreviewMobileMode();
            if (patch.adultPreviewMobileMode() != null) {
                adultPreviewMobileMode = validatePreviewMobileMode(patch.adultPreviewMobileMode());
            }

            AdultSettings next = new AdultSettings(
                    patch.enabled() != null ? patch.enabled() : base.enabled(),
                    patch.reelsEnabled() != null ? patch.reelsEnabled() : base.reelsEnabled(),
                    patch.moviesEnabled() != null ? patch.moviesEnabled() : base.moviesEnabled(),
                    patch.hentaiEnabled() != null ? patch.hentaiEnabled() : base.hentaiEnabled(),
                    patch.roomsEnabled() != null ? patch.roomsEnabled() : base.roomsEnabled(),
                    patch.communityEnabled() != null ? patch.communityEnabled() : base.communityEnabled(),
                    patch.leaderboardEnabled() != null ? patch.leaderboardEnabled() : base.leaderboardEnabled(),
                    patch.nowWatchingEnabled() != null ? patch.nowWatchingEnabled() : base.nowWatchingEnabled(),
                    patch.topTodayEnabled() != null ? patch.topTodayEnabled() : base.topTodayEnabled(),
                    patch.dmEnabled() != null ? patch.dmEnabled() : base.dmEnabled(),
                    patch.imagesEnabled() != null ? patch.imagesEnabled() : base.imagesEnabled(),
                    patch.tvModeEnabled() != null ? patch.tvModeEnabled() : base.tvModeEnabled(),
                    patch.quickExitEscEnabled() != null ? patch.quickExitEscEnabled() : base.quickExitEscEnabled(),
                    approvalMode,
                    neutralExitUrl,
                    clamp(patch.gateCookieTtlDays() != null ? patch.gateCookieTtlDays() : base.gateCookieTtlDays(), 1, 365),
                    reviewEtaHours,
                    clamp(patch.kycRetentionDays() != null ? patch.kycRetentionDays() : base.kycRetentionDays(), 1, 3650),
                    clamp(patch.roomsMaxMembers() != null ? patch.roomsMaxMembers() : base.roomsMaxMembers(), 2, 10),
                    clamp(patch.maxReelDurationSec() != null ? patch.maxReelDurationSec() : base.maxReelDurationSec(), 10, 1800),
                    clamp(patch.maxReelSizeMb() != null ? patch.maxReelSizeMb() : base.maxReelSizeMb(), 10, 2048),
                    clamp(patch.maxMovieDurationSec() != null ? patch.maxMovieDurationSec() : base.maxMovieDurationSec(), 60, 14400),
                    clamp(patch.maxMovieSizeMb() != null ? patch.maxMovieSizeMb() : base.maxMovieSizeMb(), 50, 10240),
                    clamp(patch.rankUploadWeight() != null ? patch.rankUploadWeight() : base.rankUploadWeight(), 0, 1000),
                    clamp(patch.rankViewWeight() != null ? patch.rankViewWeight() : base.rankViewWeight(), 0, 1000),
                    clamp(patch.rankLikeWeight() != null ? patch.rankLikeWeight() : base.rankLikeWeight(), 0, 1000),
                    clamp(patch.rankPenaltyWeight() != null ? patch.rankPenaltyWeight() : base.rankPenaltyWeight(), 0, 1000),
                    hlsSegmentExt,
                    clamp(patch.hlsSegmentSeconds() != null ? patch.hlsSegmentSeconds() : base.hlsSegmentSeconds(), 2, 6),
                    clamp(patch.hlsTargetHeight() != null ? patch.hlsTargetHeight() : base.hlsTargetHeight(), 360, 2160),
                    Math.min(1_000_000L, Math.max(0L, patch.rpmVnd() != null ? patch.rpmVnd() : base.rpmVnd())),
                    Math.min(50_000_000L, Math.max(1000L, patch.minPayoutVnd() != null ? patch.minPayoutVnd() : base.minPayoutVnd())),
                    patch.allowPublicProfiles() != null ? patch.allowPublicProfiles() : base.allowPublicProfiles(),
                    patch.allowPublicBackgrounds() != null ? patch.allowPublicBackgrounds() : base.allowPublicBackgrounds(),
                    patch.socialFriendsEnabled() != null ? patch.socialFriendsEnabled() : base.socialFriendsEnabled(),
                    patch.socialDmEnabled() != null ? patch.socialDmEnabled() : base.socialDmEnabled(),
                    patch.enabledEwallets() != null ? sanitizeEwallets(patch.enabledEwallets()) : base.enabledEwallets(),
                    patch.banks() != null ? sanitizeBanks(patch.banks()) : base.banks(),
                    patch.cryptoChannels() != null ? sanitizeCryptoChannels(patch.cryptoChannels()) : base.cryptoChannels(),
                    Math.min(1_000_000L, Math.max(1000L, patch.cryptoVndRate() != null ? patch.cryptoVndRate() : base.cryptoVndRate())),
                    patch.payoutEnabled() != null ? patch.payoutEnabled() : base.payoutEnabled(),
                    patch.payoutNotice() != null ? sanitizePayoutNotice(patch.payoutNotice()) : base.payoutNotice(),
                    patch.r2AutoSyncEnabled() != null ? patch.r2AutoSyncEnabled() : base.r2AutoSyncEnabled(),
                    r2SyncScheduleMode,
                    r2SyncHours,
                    clamp(patch.r2SyncIntervalMinutes() != null ? patch.r2SyncIntervalMinutes() : base.r2SyncIntervalMinutes(), 60, 1440),
                    patch.adultPreviewEnabled() != null ? patch.adultPreviewEnabled() : base.adultPreviewEnabled(),
                    patch.adultPreviewDesktopEnabled() != null ? patch.adultPreviewDesktopEnabled() : base.adultPreviewDesktopEnabled(),
                    adultPreviewMobileMode,
                    patch.adultPreviewTvEnabled() != null ? patch.adultPreviewTvEnabled() : base.adultPreviewTvEnabled(),
                    clamp(patch.adultPreviewHoverDelayMs() != null ? patch.adultPreviewHoverDelayMs() : base.adultPreviewHoverDelayMs(), 150, 2000),
                    clamp(patch.adultPreviewLongPressMs() != null ? patch.adultPreviewLongPressMs() : base.adultPreviewLongPressMs(), 0, 1200),
                    clamp(patch.adultPreviewDurationSec() != null ? patch.adultPreviewDurationSec() : base.adultPreviewDurationSec(), 3, 6),
                    clamp(patch.adultPreviewMaxWidth() != null ? patch.adultPreviewMaxWidth() : base.adultPreviewMaxWidth(), 360, 720),
                    patch.adultPreviewReelMode() != null ? patch.adultPreviewReelMode() : base.adultPreviewReelMode(),
                    patch.adultPreviewGenerateWebm() != null ? patch.adultPreviewGenerateWebm() : base.adultPreviewGenerateWebm(),
                    patch.adultPreviewGenerateFromM3u8() != null ? patch.adultPreviewGenerateFromM3u8() : base.adultPreviewGenerateFromM3u8(),
                    patch.adultPreviewLocalFfmpegFallback() != null ? patch.adultPreviewLocalFfmpegFallback() : base.adultPreviewLocalFfmpegFallback(),
                    patch.adultPreviewProgressBar() != null ? patch.adultPreviewProgressBar() : base.adultPreviewProgressBar()
            );

            // Ghi xuong dia truoc roi moi doi bo nho de tranh lech trang thai khi crash/IO loi.
            persistToDisk(next);
            this.current = next;
            syncToDatabaseIfAvailable(next);
            return next;
        }
    }

    public AdultSettings updateR2Schedule(
            Boolean autoSyncEnabled,
            String scheduleMode,
            String scheduleHours,
            Integer intervalMinutes
    ) {
        return updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null,
                autoSyncEnabled, scheduleMode, scheduleHours, intervalMinutes
        ));
    }

    public PayoutChannelsConfig payoutChannelsConfig() {
        AdultSettings s = current;
        return new PayoutChannelsConfig(s.enabledEwallets(), s.banks(), s.cryptoChannels(), s.cryptoVndRate());
    }

    public PayoutChannelsConfig updatePayoutChannels(PayoutChannelsPatch patch) {
        if (patch == null) {
            return payoutChannelsConfig();
        }
        AdultSettings updated = updateSettings(new AdultSettingsPatch(
                null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null,
                patch.enabledEwallets(), patch.banks(), patch.cryptoChannels(), patch.cryptoVndRate(),
                null, null, null, null, null, null
        ));
        return new PayoutChannelsConfig(
                updated.enabledEwallets(), updated.banks(), updated.cryptoChannels(), updated.cryptoVndRate());
    }

    private String validateNeutralExitUrl(String raw) {
        return sanitizeNeutralExitUrlWithFlag(raw, adultProperties, true);
    }

    private static String sanitizeNeutralExitUrl(String raw, AdultProperties props) {
        return sanitizeNeutralExitUrlWithFlag(raw, props, false);
    }

    private static String sanitizeNeutralExitUrlWithFlag(String raw, AdultProperties props, boolean throwOnInvalid) {
        String configuredDefault = props != null ? props.neutralExitUrl() : null;
        String defaultFallback = isValidSafeUrl(configuredDefault)
                ? configuredDefault.trim()
                : DEFAULT_NEUTRAL_EXIT_URL;
        if (raw == null || raw.isBlank()) {
            return defaultFallback;
        }
        String trimmed = raw.trim();
        if (isValidSafeUrl(trimmed)) {
            return trimmed;
        }
        if (throwOnInvalid) {
            throw new IllegalArgumentException("Đường dẫn thoát nhanh không hợp lệ.");
        }
        return defaultFallback;
    }

    private static boolean isValidSafeUrl(String candidate) {
        if (candidate == null || candidate.isBlank()) {
            return false;
        }
        String trimmed = candidate.trim();
        if (trimmed.contains("\\")) {
            return false;
        }
        for (int i = 0; i < trimmed.length(); i++) {
            char c = trimmed.charAt(i);
            if (c <= 0x20 || c == 0x7F) {
                return false;
            }
        }
        if (trimmed.startsWith("/")) {
            return !trimmed.startsWith("//");
        }
        try {
            URI uri = URI.create(trimmed);
            String scheme = uri.getScheme();
            if (scheme == null) {
                return false;
            }
            String lowerScheme = scheme.toLowerCase(Locale.ROOT);
            if (!"http".equals(lowerScheme) && !"https".equals(lowerScheme)) {
                return false;
            }
            return uri.getHost() != null
                    && !uri.getHost().isBlank()
                    && uri.getRawUserInfo() == null
                    && !trimmed.contains("@");
        } catch (IllegalArgumentException ex) {
            return false;
        }
    }

    private AdultSettings loadFromDisk() {
        AdultSettings defaults = AdultSettings.defaults(adultProperties);
        if (settingsFile == null || !Files.exists(settingsFile)) {
            return defaults;
        }
        try {
            AdultSettings loaded = mapper.readValue(Files.readString(settingsFile), AdultSettings.class);
            if (loaded == null) {
                return defaults;
            }
            return normalizeLoaded(loaded, defaults);
        } catch (Exception ex) {
            log.warn("[adult-settings] Khong doc duoc {}: {}", settingsFile, ex.getMessage());
            return defaults;
        }
    }

    private AdultSettings normalizeLoaded(AdultSettings s, AdultSettings defaults) {
        String mode = s.approvalMode() != null ? s.approvalMode().trim().toLowerCase(Locale.ROOT) : defaults.approvalMode();
        if (!VALID_APPROVAL_MODES.contains(mode)) {
            mode = "manual_all";
        }
        String exitUrl = sanitizeNeutralExitUrlWithFlag(s.neutralExitUrl(), adultProperties, false);
        String eta = (s.reviewEtaHours() == null || s.reviewEtaHours().isBlank())
                ? defaults.reviewEtaHours()
                : s.reviewEtaHours().trim();
        String ext = (s.hlsSegmentExt() == null || s.hlsSegmentExt().isBlank())
                ? defaults.hlsSegmentExt()
                : s.hlsSegmentExt().trim().toLowerCase(Locale.ROOT);
        if (!"jpg".equals(ext) && !"ts".equals(ext)) {
            ext = "jpg";
        }
        return new AdultSettings(
                s.enabled(),
                s.reelsEnabled(),
                s.moviesEnabled(),
                s.hentaiEnabled(),
                s.roomsEnabled(),
                s.communityEnabled(),
                s.leaderboardEnabled(),
                s.nowWatchingEnabled(),
                s.topTodayEnabled(),
                s.dmEnabled(),
                s.imagesEnabled(),
                s.tvModeEnabled(),
                s.quickExitEscEnabled(),
                mode,
                exitUrl,
                clamp(s.gateCookieTtlDays() <= 0 ? defaults.gateCookieTtlDays() : s.gateCookieTtlDays(), 1, 365),
                eta,
                clamp(s.kycRetentionDays() <= 0 ? defaults.kycRetentionDays() : s.kycRetentionDays(), 1, 3650),
                clamp(s.roomsMaxMembers() <= 0 ? defaults.roomsMaxMembers() : s.roomsMaxMembers(), 2, 10),
                clamp(s.maxReelDurationSec() <= 0 ? defaults.maxReelDurationSec() : s.maxReelDurationSec(), 10, 1800),
                clamp(s.maxReelSizeMb() <= 0 ? defaults.maxReelSizeMb() : s.maxReelSizeMb(), 10, 2048),
                clamp(s.maxMovieDurationSec() <= 0 ? defaults.maxMovieDurationSec() : s.maxMovieDurationSec(), 60, 14400),
                clamp(s.maxMovieSizeMb() <= 0 ? defaults.maxMovieSizeMb() : s.maxMovieSizeMb(), 50, 10240),
                clamp(s.rankUploadWeight(), 0, 1000),
                clamp(s.rankViewWeight(), 0, 1000),
                clamp(s.rankLikeWeight(), 0, 1000),
                clamp(s.rankPenaltyWeight(), 0, 1000),
                ext,
                clamp(s.hlsSegmentSeconds() <= 0 ? defaults.hlsSegmentSeconds() : s.hlsSegmentSeconds(), 2, 6),
                clamp(s.hlsTargetHeight() <= 0 ? defaults.hlsTargetHeight() : s.hlsTargetHeight(), 360, 2160),
                Math.min(1_000_000L, Math.max(0L, s.rpmVnd())),
                s.minPayoutVnd() <= 0 ? defaults.minPayoutVnd() : Math.min(50_000_000L, Math.max(1000L, s.minPayoutVnd())),
                s.allowPublicProfiles(),
                s.allowPublicBackgrounds(),
                s.socialFriendsEnabled(),
                s.socialDmEnabled(),
                s.enabledEwallets() == null ? DEFAULT_EWALLETS : sanitizeEwallets(s.enabledEwallets()),
                s.banks() == null ? DEFAULT_BANKS : sanitizeBanks(s.banks()),
                s.cryptoChannels() == null ? DEFAULT_CRYPTO_CHANNELS : sanitizeCryptoChannels(s.cryptoChannels()),
                s.cryptoVndRate() <= 0 ? DEFAULT_CRYPTO_VND_RATE : Math.min(1_000_000L, Math.max(1000L, s.cryptoVndRate())),
                s.payoutEnabled(),
                sanitizePayoutNotice(s.payoutNotice()),
                s.r2AutoSyncEnabled(),
                normalizeSyncModeOrDefault(s.r2SyncScheduleMode()),
                normalizeSyncHoursOrDefault(s.r2SyncHours()),
                clamp(s.r2SyncIntervalMinutes() <= 0 ? DEFAULT_R2_SYNC_INTERVAL_MINUTES : s.r2SyncIntervalMinutes(), 60, 1440),
                s.adultPreviewEnabled(),
                s.adultPreviewDesktopEnabled(),
                normalizePreviewMobileModeOrDefault(s.adultPreviewMobileMode()),
                s.adultPreviewTvEnabled(),
                clamp(s.adultPreviewHoverDelayMs() <= 0 ? defaults.adultPreviewHoverDelayMs() : s.adultPreviewHoverDelayMs(), 150, 2000),
                clamp(s.adultPreviewLongPressMs() < 0 ? defaults.adultPreviewLongPressMs() : s.adultPreviewLongPressMs(), 0, 1200),
                clamp(s.adultPreviewDurationSec() <= 0 ? defaults.adultPreviewDurationSec() : s.adultPreviewDurationSec(), 3, 6),
                clamp(s.adultPreviewMaxWidth() <= 0 ? defaults.adultPreviewMaxWidth() : s.adultPreviewMaxWidth(), 360, 720),
                s.adultPreviewReelMode(),
                s.adultPreviewGenerateWebm(),
                s.adultPreviewGenerateFromM3u8(),
                s.adultPreviewLocalFfmpegFallback(),
                s.adultPreviewProgressBar()
        );
    }

    private static String validatePreviewMobileMode(String raw) {
        String candidate = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if (!VALID_PREVIEW_MOBILE_MODES.contains(candidate)) {
            throw new IllegalArgumentException("Chế độ xem trước mobile chỉ hỗ trợ 'viewport', 'longpress', 'glide' hoặc 'off'.");
        }
        return candidate;
    }

    private static String normalizePreviewMobileModeOrDefault(String raw) {
        if (raw == null) return "glide";
        String candidate = raw.trim().toLowerCase(Locale.ROOT);
        return VALID_PREVIEW_MOBILE_MODES.contains(candidate) ? candidate : "glide";
    }

    private static String sanitizePayoutNotice(String raw) {
        if (raw == null) return "";
        String trimmed = raw.trim();
        return trimmed.length() > 500 ? trimmed.substring(0, 500) : trimmed;
    }

    private static String validateSyncMode(String raw) {
        String candidate = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        if (!VALID_SYNC_MODES.contains(candidate)) {
            throw new IllegalArgumentException("Chế độ lịch quét chỉ hỗ trợ 'fixed_hours' hoặc 'interval'.");
        }
        return candidate;
    }

    private static String normalizeSyncModeOrDefault(String raw) {
        if (raw == null) return "fixed_hours";
        String candidate = raw.trim().toLowerCase(Locale.ROOT);
        return VALID_SYNC_MODES.contains(candidate) ? candidate : "fixed_hours";
    }

    private static String validateAndNormalizeSyncHours(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_R2_SYNC_HOURS;
        }
        TreeSet<Integer> hours = new TreeSet<>();
        for (String token : raw.split(",")) {
            String trimmed = token.trim();
            if (trimmed.isEmpty()) continue;
            try {
                int h = Integer.parseInt(trimmed);
                if (h < 0 || h > 23) {
                    throw new IllegalArgumentException("Giờ quét tự động phải từ 0 đến 23 (ví dụ: 0,6,12).");
                }
                hours.add(h);
            } catch (NumberFormatException ex) {
                throw new IllegalArgumentException("Giờ quét tự động phải là danh sách số nguyên 0..23 cách nhau bởi dấu phẩy.");
            }
        }
        if (hours.isEmpty()) {
            return DEFAULT_R2_SYNC_HOURS;
        }
        return String.join(",", hours.stream().map(String::valueOf).toList());
    }

    private static String normalizeSyncHoursOrDefault(String raw) {
        if (raw == null || raw.isBlank()) {
            return DEFAULT_R2_SYNC_HOURS;
        }
        TreeSet<Integer> hours = new TreeSet<>();
        for (String token : raw.split(",")) {
            String trimmed = token.trim();
            if (trimmed.isEmpty()) continue;
            try {
                int h = Integer.parseInt(trimmed);
                if (h >= 0 && h <= 23) {
                    hours.add(h);
                }
            } catch (NumberFormatException ignored) {}
        }
        return hours.isEmpty() ? DEFAULT_R2_SYNC_HOURS : String.join(",", hours.stream().map(String::valueOf).toList());
    }

    private static List<String> sanitizeEwallets(List<String> raw) {
        if (raw == null) return DEFAULT_EWALLETS;
        List<String> out = new ArrayList<>();
        for (String item : raw) {
            if (item == null || item.isBlank()) continue;
            String clean = item.trim();
            if (clean.length() > 40) clean = clean.substring(0, 40);
            if (!out.contains(clean)) {
                out.add(clean);
            }
        }
        return List.copyOf(out);
    }

    private static List<BankChannel> sanitizeBanks(List<BankChannel> raw) {
        if (raw == null) return DEFAULT_BANKS;
        Map<String, BankChannel> byId = new LinkedHashMap<>();
        for (BankChannel b : raw) {
            if (b == null || b.name().isBlank()) continue;
            byId.put(b.id(), b);
        }
        return List.copyOf(byId.values());
    }

    private static List<CryptoChannel> sanitizeCryptoChannels(List<CryptoChannel> raw) {
        if (raw == null) return DEFAULT_CRYPTO_CHANNELS;
        Map<String, CryptoChannel> byId = new LinkedHashMap<>();
        for (CryptoChannel c : raw) {
            if (c == null || c.label().isBlank()) continue;
            byId.put(c.id(), c);
        }
        return List.copyOf(byId.values());
    }

    private static String cleanSlug(String raw, String fallback) {
        String source = (raw != null && !raw.isBlank()) ? raw : fallback;
        if (source == null || source.isBlank()) return "channel";
        String clean = source.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_]+", "_");
        while (clean.startsWith("_")) clean = clean.substring(1);
        while (clean.endsWith("_")) clean = clean.substring(0, clean.length() - 1);
        return clean.isEmpty() ? "channel" : (clean.length() > 40 ? clean.substring(0, 40) : clean);
    }

    private static String cleanChannelLabel(String raw, int maxLen, String fallback) {
        if (raw == null || raw.isBlank()) return fallback != null ? fallback : "";
        String trimmed = raw.trim();
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    private void persistToDisk(AdultSettings snapshot) {
        try {
            AtomicFiles.writeString(settingsFile, mapper.writerWithDefaultPrettyPrinter().writeValueAsString(snapshot));
        } catch (IOException | RuntimeException ex) {
            log.error("[adult-settings] Khong ghi duoc {}: {}", settingsFile, ex.getMessage());
            throw new IllegalStateException("Không lưu được cấu hình phân hệ Phim 18+: " + ex.getMessage(), ex);
        }
    }

    private void syncToDatabaseIfAvailable(AdultSettings s) {
        NamedParameterJdbcTemplate jdbc = adultJdbcProvider != null ? adultJdbcProvider.getIfAvailable() : null;
        if (jdbc == null) {
            return;
        }
        Map<String, String> entries = new LinkedHashMap<>();
        entries.put("adult.enabled", Boolean.toString(s.enabled()));
        entries.put("adult.approval.mode", s.approvalMode());
        entries.put("adult.rooms.maxMembers", Integer.toString(s.roomsMaxMembers()));
        entries.put("adult.neutralExitUrl", s.neutralExitUrl());
        entries.put("adult.gateCookieTtlDays", Integer.toString(s.gateCookieTtlDays()));
        entries.put("adult.reviewEtaHours", s.reviewEtaHours());
        entries.put("adult.kycRetentionDays", Integer.toString(s.kycRetentionDays()));
        entries.put("adult.quickExitEscEnabled", Boolean.toString(s.quickExitEscEnabled()));

        String sql = """
                INSERT INTO adult_site_setting (setting_key, setting_value, updated_at)
                VALUES (:key, :val, NOW())
                ON CONFLICT (setting_key) DO UPDATE
                SET setting_value = EXCLUDED.setting_value, updated_at = NOW()
                """;
        try {
            MapSqlParameterSource[] batch = entries.entrySet().stream()
                    .map(e -> new MapSqlParameterSource()
                            .addValue("key", e.getKey())
                            .addValue("val", e.getValue()))
                    .toArray(MapSqlParameterSource[]::new);
            jdbc.batchUpdate(sql, batch);
        } catch (Exception ex) {
            log.warn("[adult-settings] Dong bo adult_site_setting tam loi: {}", ex.getMessage());
        }
    }

    private static Path resolveSettingsPath(AdminProperties adminProperties) {
        Path sources = Path.of(adminProperties.sourcesFile());
        Path parent = sources.getParent();
        return parent == null ? Path.of(SETTINGS_FILE_NAME) : parent.resolve(SETTINGS_FILE_NAME);
    }

    private static int clamp(int val, int min, int max) {
        return Math.max(min, Math.min(max, val));
    }
}
