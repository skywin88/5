package com.rapphim.warehouse.service;

import com.rapphim.warehouse.common.AtomicFiles;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.config.ZCloudProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Cac khoa co the dat ngay tren trang quan tri.
 *
 * <p>Truoc day khoa ZCloud va TMDB chi doc duoc tu bien moi truong, nen bang tong quan
 * chi ra "chua cau hinh" ma khong co cach nao sua - phai vao may chu, sua .env roi khoi
 * dong lai. Gio dat duoc ngay tren giao dien.</p>
 *
 * <h2>Thu tu uu tien</h2>
 * <p>Gia tri dat tren giao dien duoc dung truoc bien moi truong. Chua dat gi tren giao
 * dien thi van dung bien moi truong nhu cu, nen cach trien khai bang Docker khong doi.</p>
 *
 * <h2>Khoa khong bao gio duoc doc nguoc ra</h2>
 * <p>API chi tra ve <b>da dat hay chua</b> va lay tu dau. Doc nguoc gia tri ra thi bat
 * ky ai mo duoc trang quan tri cung lay duoc khoa that.</p>
 */
@Service
public class SettingsService {

    private static final Logger log = LoggerFactory.getLogger(SettingsService.class);

    /** Cac khoa cho phep dat tren giao dien. */
    public static final String ZCLOUD_API_KEY = "zcloudApiKey";
    public static final String TMDB_ACCESS_TOKEN = "tmdbAccessToken";
    public static final String TMDB_API_KEY = "tmdbApiKey";
    public static final String TURNSTILE_SITE_KEY = "turnstileSiteKey";
    public static final String TURNSTILE_SECRET_KEY = "turnstileSecretKey";
    public static final String TURNSTILE_ENABLED = "turnstileEnabled";
    public static final String GOOGLE_CLIENT_ID = "googleClientId";
    public static final String GA_MEASUREMENT_ID = "gaMeasurementId";
    public static final String GA_PROPERTY_ID = "gaPropertyId";
    public static final String GA_SERVICE_ACCOUNT_JSON = "gaServiceAccountJson";
    public static final String SHORT_DRAMA_API_BASE_URL = "shortDramaApiBaseUrl";
    public static final String SHORT_DRAMA_MEDIA_BASE_URL = "shortDramaMediaBaseUrl";
    public static final String SHORT_DRAMA_API_DOMAIN = "shortDramaApiDomain";
    public static final String SHORT_DRAMA_API_KEY = "shortDramaApiKey";
    public static final String SHORT_DRAMA_R2_ENDPOINT = "shortDramaR2Endpoint";
    public static final String SHORT_DRAMA_R2_BUCKET = "shortDramaR2Bucket";
    public static final String SHORT_DRAMA_R2_ACCESS_KEY_ID = "shortDramaR2AccessKeyId";
    public static final String SHORT_DRAMA_R2_SECRET_ACCESS_KEY = "shortDramaR2SecretAccessKey";
    public static final String GEMINI_API_KEY = "geminiApiKey";
    public static final String GEMINI_MODEL = "geminiModel";

    private static final String DEFAULT_SHORT_DRAMA_API_BASE_URL = "https://xapi.meophim.net";
    private static final String DEFAULT_SHORT_DRAMA_MEDIA_BASE_URL = "https://api.meophim.net";
    private static final String DEFAULT_SHORT_DRAMA_API_DOMAIN = "meophim.net";
    private static final String DEFAULT_SHORT_DRAMA_R2_BUCKET = "helloworld";

    private final AdminProperties admin;
    private final ZCloudProperties zcloud;
    private final TmdbProperties tmdb;
    private final ObjectMapper mapper;
    private final String envTurnstileSiteKey;
    private final String envTurnstileSecretKey;
    private final String envGoogleClientId;
    private final String envGaMeasurementId;
    private final String envGaPropertyId;
    private final String envGaServiceAccountJson;
    private final String envShortDramaApiBaseUrl;
    private final String envShortDramaMediaBaseUrl;
    private final String envShortDramaApiDomain;
    private final String envShortDramaApiKey;
    private final String envShortDramaR2Endpoint;
    private final String envShortDramaR2Bucket;
    private final String envShortDramaR2AccessKeyId;
    private final String envShortDramaR2SecretAccessKey;
    private final String envGeminiApiKey;
    private final String envGeminiModel;

    private final Map<String, String> overrides = new LinkedHashMap<>();

    public SettingsService(AdminProperties admin,
                           ZCloudProperties zcloud,
                           TmdbProperties tmdb,
                           ObjectMapper mapper) {
        this(admin, zcloud, tmdb, mapper, "", "", "", "", "", "");
    }

    public SettingsService(AdminProperties admin,
                           ZCloudProperties zcloud,
                           TmdbProperties tmdb,
                           ObjectMapper mapper,
                           String envTurnstileSiteKey,
                           String envTurnstileSecretKey,
                           String envGoogleClientId) {
        this(admin, zcloud, tmdb, mapper, envTurnstileSiteKey, envTurnstileSecretKey, envGoogleClientId,
                "", "", "");
    }

    public SettingsService(AdminProperties admin,
                           ZCloudProperties zcloud,
                           TmdbProperties tmdb,
                           ObjectMapper mapper,
                           String envTurnstileSiteKey,
                           String envTurnstileSecretKey,
                           String envGoogleClientId,
                           String envGaMeasurementId,
                           String envGaPropertyId,
                           String envGaServiceAccountJson) {
        this(admin, zcloud, tmdb, mapper,
                envTurnstileSiteKey, envTurnstileSecretKey, envGoogleClientId,
                envGaMeasurementId, envGaPropertyId, envGaServiceAccountJson,
                DEFAULT_SHORT_DRAMA_API_BASE_URL,
                DEFAULT_SHORT_DRAMA_MEDIA_BASE_URL,
                DEFAULT_SHORT_DRAMA_API_DOMAIN,
                "");
    }

    public SettingsService(AdminProperties admin,
                           ZCloudProperties zcloud,
                           TmdbProperties tmdb,
                           ObjectMapper mapper,
                           String envTurnstileSiteKey,
                           String envTurnstileSecretKey,
                           String envGoogleClientId,
                           String envGaMeasurementId,
                           String envGaPropertyId,
                           String envGaServiceAccountJson,
                           String envShortDramaApiBaseUrl,
                           String envShortDramaMediaBaseUrl,
                           String envShortDramaApiDomain,
                           String envShortDramaApiKey) {
        this(admin, zcloud, tmdb, mapper,
                envTurnstileSiteKey, envTurnstileSecretKey, envGoogleClientId,
                envGaMeasurementId, envGaPropertyId, envGaServiceAccountJson,
                envShortDramaApiBaseUrl, envShortDramaMediaBaseUrl, envShortDramaApiDomain, envShortDramaApiKey,
                "", DEFAULT_SHORT_DRAMA_R2_BUCKET, "", "");
    }

    public SettingsService(AdminProperties admin,
                           ZCloudProperties zcloud,
                           TmdbProperties tmdb,
                           ObjectMapper mapper,
                           String envTurnstileSiteKey,
                           String envTurnstileSecretKey,
                           String envGoogleClientId,
                           String envGaMeasurementId,
                           String envGaPropertyId,
                           String envGaServiceAccountJson,
                           String envShortDramaApiBaseUrl,
                           String envShortDramaMediaBaseUrl,
                           String envShortDramaApiDomain,
                           String envShortDramaApiKey,
                           String envShortDramaR2Endpoint,
                           String envShortDramaR2Bucket,
                           String envShortDramaR2AccessKeyId,
                           String envShortDramaR2SecretAccessKey) {
        this(admin, zcloud, tmdb, mapper,
                envTurnstileSiteKey, envTurnstileSecretKey, envGoogleClientId,
                envGaMeasurementId, envGaPropertyId, envGaServiceAccountJson,
                envShortDramaApiBaseUrl, envShortDramaMediaBaseUrl, envShortDramaApiDomain, envShortDramaApiKey,
                envShortDramaR2Endpoint, envShortDramaR2Bucket, envShortDramaR2AccessKeyId, envShortDramaR2SecretAccessKey,
                "", "");
    }

    @Autowired
    public SettingsService(AdminProperties admin,
                           ZCloudProperties zcloud,
                           TmdbProperties tmdb,
                           ObjectMapper mapper,
                           @Value("${rapphim.auth.turnstile.site-key:${TURNSTILE_SITE_KEY:}}") String envTurnstileSiteKey,
                           @Value("${rapphim.auth.turnstile.secret-key:${TURNSTILE_SECRET_KEY:}}") String envTurnstileSecretKey,
                           @Value("${rapphim.auth.google.client-id:${GOOGLE_CLIENT_ID:}}") String envGoogleClientId,
                           @Value("${rapphim.analytics.ga-measurement-id:${GA_MEASUREMENT_ID:}}") String envGaMeasurementId,
                           @Value("${rapphim.analytics.ga-property-id:${GA_PROPERTY_ID:}}") String envGaPropertyId,
                           @Value("${rapphim.analytics.ga-service-account-json:${GA_SERVICE_ACCOUNT_JSON:}}") String envGaServiceAccountJson,
                           @Value("${rapphim.short-drama.api-base-url:${SHORT_DRAMA_API_BASE_URL:https://xapi.meophim.net}}") String envShortDramaApiBaseUrl,
                           @Value("${rapphim.short-drama.media-base-url:${SHORT_DRAMA_MEDIA_BASE_URL:https://api.meophim.net}}") String envShortDramaMediaBaseUrl,
                           @Value("${rapphim.short-drama.api-domain:${SHORT_DRAMA_API_DOMAIN:meophim.net}}") String envShortDramaApiDomain,
                           @Value("${rapphim.short-drama.api-key:${SHORT_DRAMA_API_KEY:}}") String envShortDramaApiKey,
                           @Value("${rapphim.short-drama.r2-endpoint:${SHORT_DRAMA_R2_ENDPOINT:}}") String envShortDramaR2Endpoint,
                           @Value("${rapphim.short-drama.r2-bucket:${SHORT_DRAMA_R2_BUCKET:helloworld}}") String envShortDramaR2Bucket,
                           @Value("${rapphim.short-drama.r2-access-key-id:${SHORT_DRAMA_R2_ACCESS_KEY_ID:}}") String envShortDramaR2AccessKeyId,
                           @Value("${rapphim.short-drama.r2-secret-access-key:${SHORT_DRAMA_R2_SECRET_ACCESS_KEY:}}") String envShortDramaR2SecretAccessKey,
                           @Value("${gemini.api-key:${GEMINI_API_KEY:}}") String envGeminiApiKey,
                           @Value("${gemini.model:${GEMINI_MODEL:}}") String envGeminiModel) {
        this.admin = admin;
        this.zcloud = zcloud;
        this.tmdb = tmdb;
        this.mapper = mapper;
        this.envTurnstileSiteKey = envTurnstileSiteKey == null ? "" : envTurnstileSiteKey.trim();
        this.envTurnstileSecretKey = envTurnstileSecretKey == null ? "" : envTurnstileSecretKey.trim();
        this.envGoogleClientId = envGoogleClientId == null ? "" : envGoogleClientId.trim();
        this.envGaMeasurementId = envGaMeasurementId == null ? "" : envGaMeasurementId.trim();
        this.envGaPropertyId = envGaPropertyId == null ? "" : envGaPropertyId.trim();
        this.envGaServiceAccountJson = envGaServiceAccountJson == null ? "" : envGaServiceAccountJson.trim();
        this.envShortDramaApiBaseUrl = normalizeBaseUrlOrEmpty(envShortDramaApiBaseUrl);
        this.envShortDramaMediaBaseUrl = normalizeBaseUrlOrEmpty(envShortDramaMediaBaseUrl);
        this.envShortDramaApiDomain = envShortDramaApiDomain == null ? "" : envShortDramaApiDomain.trim();
        this.envShortDramaApiKey = envShortDramaApiKey == null ? "" : envShortDramaApiKey.trim();
        this.envShortDramaR2Endpoint = normalizeBaseUrlOrEmpty(envShortDramaR2Endpoint);
        this.envShortDramaR2Bucket = envShortDramaR2Bucket == null ? "" : envShortDramaR2Bucket.trim();
        this.envShortDramaR2AccessKeyId = envShortDramaR2AccessKeyId == null ? "" : envShortDramaR2AccessKeyId.trim();
        this.envShortDramaR2SecretAccessKey = envShortDramaR2SecretAccessKey == null ? "" : envShortDramaR2SecretAccessKey.trim();
        this.envGeminiApiKey = envGeminiApiKey == null ? "" : envGeminiApiKey.trim();
        this.envGeminiModel = envGeminiModel == null ? "" : envGeminiModel.trim();
        load();
    }

    // ------------------------------------------------------------------ doc gia tri

    public synchronized String zcloudApiKey() {
        return pick(ZCLOUD_API_KEY, zcloud.apiKey());
    }

    public synchronized String tmdbAccessToken() {
        return pick(TMDB_ACCESS_TOKEN, tmdb.accessToken());
    }

    public synchronized String tmdbApiKey() {
        return pick(TMDB_API_KEY, tmdb.apiKey());
    }

    public synchronized String turnstileSiteKey() {
        return pick(TURNSTILE_SITE_KEY, envTurnstileSiteKey);
    }

    public synchronized String turnstileSecretKey() {
        return pick(TURNSTILE_SECRET_KEY, envTurnstileSecretKey);
    }

    public synchronized String googleClientId() {
        return pick(GOOGLE_CLIENT_ID, envGoogleClientId);
    }

    public synchronized String gaMeasurementId() {
        return pick(GA_MEASUREMENT_ID, envGaMeasurementId);
    }

    public synchronized String gaPropertyId() {
        return pick(GA_PROPERTY_ID, envGaPropertyId);
    }

    public synchronized String gaServiceAccountJson() {
        return pick(GA_SERVICE_ACCOUNT_JSON, envGaServiceAccountJson);
    }

    public synchronized String shortDramaApiBaseUrl() {
        return normalizeBaseUrlOrEmpty(pick(SHORT_DRAMA_API_BASE_URL, envShortDramaApiBaseUrl));
    }

    public synchronized String shortDramaMediaBaseUrl() {
        return normalizeBaseUrlOrEmpty(pick(SHORT_DRAMA_MEDIA_BASE_URL, envShortDramaMediaBaseUrl));
    }

    public synchronized String shortDramaApiDomain() {
        return pick(SHORT_DRAMA_API_DOMAIN, envShortDramaApiDomain);
    }

    public synchronized String shortDramaApiKey() {
        return pick(SHORT_DRAMA_API_KEY, envShortDramaApiKey);
    }

    public synchronized String shortDramaR2Endpoint() {
        return normalizeBaseUrlOrEmpty(pick(SHORT_DRAMA_R2_ENDPOINT, envShortDramaR2Endpoint));
    }

    public synchronized String shortDramaR2Bucket() {
        return pick(SHORT_DRAMA_R2_BUCKET, envShortDramaR2Bucket);
    }

    public synchronized String shortDramaR2AccessKeyId() {
        return pick(SHORT_DRAMA_R2_ACCESS_KEY_ID, envShortDramaR2AccessKeyId);
    }

    public synchronized String shortDramaR2SecretAccessKey() {
        return pick(SHORT_DRAMA_R2_SECRET_ACCESS_KEY, envShortDramaR2SecretAccessKey);
    }

    public synchronized String geminiApiKey() {
        return pick(GEMINI_API_KEY, envGeminiApiKey);
    }

    public synchronized String geminiModel() {
        return pick(GEMINI_MODEL, envGeminiModel);
    }

    public synchronized boolean isGaMeasurementConfigured() {
        String id = gaMeasurementId();
        return id != null && !id.isBlank();
    }

    public synchronized boolean isGaRealtimeApiConfigured() {
        String prop = gaPropertyId();
        String json = gaServiceAccountJson();
        return prop != null && !prop.isBlank() && json != null && !json.isBlank();
    }

    public synchronized boolean isTurnstileConfigured() {
        return turnstileSiteKey() != null && turnstileSecretKey() != null;
    }

    public synchronized boolean isTurnstileEnabledFlag() {
        String raw = overrides.get(TURNSTILE_ENABLED);
        if (raw == null || raw.isBlank()) {
            return true;
        }
        return !"false".equalsIgnoreCase(raw.trim()) && !"0".equals(raw.trim());
    }

    public synchronized boolean isTurnstileActive() {
        return isTurnstileConfigured() && isTurnstileEnabledFlag();
    }

    /** Cau hinh dang nhap cong khai (chi tra Site Key & Client ID, khong bao gio tra Secret Key). */
    public synchronized Map<String, Object> publicAuthConfig() {
        String siteKey = turnstileSiteKey();
        String gClientId = googleClientId();
        boolean widgetEnabled = isTurnstileActive();
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("turnstileEnabled", widgetEnabled);
        out.put("turnstileSiteKey", widgetEnabled && siteKey != null ? siteKey : "");
        out.put("googleEnabled", gClientId != null && !gClientId.isBlank());
        out.put("googleClientId", gClientId != null ? gClientId : "");
        return out;
    }

    /**
     * Khoa dung cho kieu goi v4 (gui bang header {@code Authorization}).
     *
     * <p>Chi tra ve khi gia tri that su la token v4. Truoc day cu co gi trong o do la
     * gui di theo kieu v4, nen mot khoa v3 dan nham o se bi TheMovieDB tu choi thang -
     * trong khi chinh khoa do goi kieu v3 thi chay tot.</p>
     */
    public synchronized String tmdbBearerToken() {
        String token = pick(TMDB_ACCESS_TOKEN, tmdb.accessToken());
        return "v4".equals(shapeOf(token)) ? token : null;
    }

    /**
     * Khoa dung cho kieu goi v3 (gui bang tham so {@code api_key}).
     *
     * <p>Nhan ca khoa v3 bi dan nham vao o token v4: no van la khoa that, chi nam sai
     * cho. Bat nguoi dung dan lai cho dung khi minh doan duoc y ho la lam kho khong can
     * thiet.</p>
     */
    public synchronized String tmdbQueryKey() {
        String key = pick(TMDB_API_KEY, tmdb.apiKey());
        if (key != null) {
            return key;
        }
        String token = pick(TMDB_ACCESS_TOKEN, tmdb.accessToken());
        return "v3".equals(shapeOf(token)) ? token : null;
    }

    /** Gia tri dat tren giao dien di truoc, khong co thi lui ve bien moi truong. */
    private String pick(String name, String fromEnvironment) {
        String saved = overrides.get(name);
        if (saved != null && !saved.isBlank()) {
            return saved;
        }
        return (fromEnvironment == null || fromEnvironment.isBlank()) ? null : fromEnvironment;
    }

    // ------------------------------------------------------------------ ghi gia tri

    /**
     * Dat hoac xoa mot khoa.
     *
     * <p>Gia tri rong nghia la xoa gia tri dat tren giao dien, luc do he thong quay ve
     * dung bien moi truong neu co.</p>
     */
    public synchronized void put(String name, String value) {
        if (!ZCLOUD_API_KEY.equals(name)
                && !TMDB_ACCESS_TOKEN.equals(name)
                && !TMDB_API_KEY.equals(name)
                && !TURNSTILE_SITE_KEY.equals(name)
                && !TURNSTILE_SECRET_KEY.equals(name)
                && !TURNSTILE_ENABLED.equals(name)
                && !GOOGLE_CLIENT_ID.equals(name)
                && !GA_MEASUREMENT_ID.equals(name)
                && !GA_PROPERTY_ID.equals(name)
                && !GA_SERVICE_ACCOUNT_JSON.equals(name)
                && !SHORT_DRAMA_API_BASE_URL.equals(name)
                && !SHORT_DRAMA_MEDIA_BASE_URL.equals(name)
                && !SHORT_DRAMA_API_DOMAIN.equals(name)
                && !SHORT_DRAMA_API_KEY.equals(name)
                && !SHORT_DRAMA_R2_ENDPOINT.equals(name)
                && !SHORT_DRAMA_R2_BUCKET.equals(name)
                && !SHORT_DRAMA_R2_ACCESS_KEY_ID.equals(name)
                && !SHORT_DRAMA_R2_SECRET_ACCESS_KEY.equals(name)
                && !GEMINI_API_KEY.equals(name)
                && !GEMINI_MODEL.equals(name)) {
            throw new IllegalArgumentException("Không đặt được khoá '" + name + "'.");
        }

        Map<String, String> next = new LinkedHashMap<>(overrides);
        if (TURNSTILE_ENABLED.equals(name)) {
            boolean enabled = value == null || value.isBlank()
                    || ("true".equalsIgnoreCase(value.trim()) || "1".equals(value.trim()));
            next.put(name, enabled ? "true" : "false");
        } else if (value == null || value.isBlank()) {
            next.remove(name);
        } else {
            String trimmed = value.trim();
            if (GA_SERVICE_ACCOUNT_JSON.equals(name)) {
                validateServiceAccountJson(trimmed);
            } else if (SHORT_DRAMA_API_BASE_URL.equals(name)
                    || SHORT_DRAMA_MEDIA_BASE_URL.equals(name)
                    || SHORT_DRAMA_R2_ENDPOINT.equals(name)) {
                OutboundUrlGuard.requirePublicHttpUrl(trimmed);
                trimmed = normalizeBaseUrlOrEmpty(trimmed);
            }
            next.put(name, trimmed);
        }

        // Ghi xuong dia truoc roi moi doi bo nho, giong cach lam voi danh sach nguon:
        // ghi hong thi khong de lai hai ban khac nhau.
        persist(next);
        overrides.clear();
        overrides.putAll(next);
    }

    // ------------------------------------------------------------------ bao cao

    /** Tinh trang tung khoa: da dat chua va dat o dau. Khong kem gia tri. */
    public synchronized Map<String, Map<String, Object>> status() {
        Map<String, Map<String, Object>> report = new LinkedHashMap<>();
        report.put(ZCLOUD_API_KEY, describe(ZCLOUD_API_KEY, zcloud.apiKey()));
        report.put(TMDB_ACCESS_TOKEN, describe(TMDB_ACCESS_TOKEN, tmdb.accessToken()));
        report.put(TMDB_API_KEY, describe(TMDB_API_KEY, tmdb.apiKey()));
        report.put(TURNSTILE_SITE_KEY, describe(TURNSTILE_SITE_KEY, envTurnstileSiteKey));
        report.put(TURNSTILE_SECRET_KEY, describe(TURNSTILE_SECRET_KEY, envTurnstileSecretKey));
        report.put(TURNSTILE_ENABLED, Map.of("set", isTurnstileEnabledFlag(), "source", overrides.containsKey(TURNSTILE_ENABLED) ? "cms" : "default"));
        report.put(GOOGLE_CLIENT_ID, describe(GOOGLE_CLIENT_ID, envGoogleClientId));
        report.put(GA_MEASUREMENT_ID, describe(GA_MEASUREMENT_ID, envGaMeasurementId));
        report.put(GA_PROPERTY_ID, describe(GA_PROPERTY_ID, envGaPropertyId));
        report.put(GA_SERVICE_ACCOUNT_JSON, describe(GA_SERVICE_ACCOUNT_JSON, envGaServiceAccountJson));
        report.put(SHORT_DRAMA_API_BASE_URL, describe(SHORT_DRAMA_API_BASE_URL, envShortDramaApiBaseUrl));
        report.put(SHORT_DRAMA_MEDIA_BASE_URL, describe(SHORT_DRAMA_MEDIA_BASE_URL, envShortDramaMediaBaseUrl));
        report.put(SHORT_DRAMA_API_DOMAIN, describe(SHORT_DRAMA_API_DOMAIN, envShortDramaApiDomain));
        report.put(SHORT_DRAMA_API_KEY, describe(SHORT_DRAMA_API_KEY, envShortDramaApiKey));
        report.put(SHORT_DRAMA_R2_ENDPOINT, describe(SHORT_DRAMA_R2_ENDPOINT, envShortDramaR2Endpoint));
        report.put(SHORT_DRAMA_R2_BUCKET, describe(SHORT_DRAMA_R2_BUCKET, envShortDramaR2Bucket));
        report.put(SHORT_DRAMA_R2_ACCESS_KEY_ID, describe(SHORT_DRAMA_R2_ACCESS_KEY_ID, envShortDramaR2AccessKeyId));
        report.put(SHORT_DRAMA_R2_SECRET_ACCESS_KEY, describe(SHORT_DRAMA_R2_SECRET_ACCESS_KEY, envShortDramaR2SecretAccessKey));
        report.put(GEMINI_API_KEY, describe(GEMINI_API_KEY, envGeminiApiKey));
        report.put(GEMINI_MODEL, describe(GEMINI_MODEL, envGeminiModel));
        return report;
    }

    private static String normalizeBaseUrlOrEmpty(String raw) {
        if (raw == null || raw.isBlank()) {
            return "";
        }
        String trimmed = raw.trim();
        while (trimmed.endsWith("/")) {
            trimmed = trimmed.substring(0, trimmed.length() - 1);
        }
        return trimmed;
    }

    /** Kiem tra cau truc JSON Service Account co ban (khong luu log gia tri bi mat). */
    private void validateServiceAccountJson(String rawJson) {
        try {
            JsonNode root = mapper.readTree(rawJson);
            if (root == null || !root.isObject()) {
                throw new IllegalArgumentException("JSON Service Account phải là một đối tượng JSON hợp lệ.");
            }
            String email = root.path("client_email").asText("");
            String privateKey = root.path("private_key").asText("");
            if (email.isBlank() || privateKey.isBlank() || !privateKey.contains("PRIVATE KEY")) {
                throw new IllegalArgumentException(
                        "JSON Service Account thiếu trường client_email hoặc private_key hợp lệ.");
            }
        } catch (IllegalArgumentException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalArgumentException("JSON Service Account không đúng định dạng JSON.", ex);
        }
    }

    private Map<String, Object> describe(String name, String fromEnvironment) {
        boolean onDisk = overrides.get(name) != null && !overrides.get(name).isBlank();
        boolean inEnvironment = fromEnvironment != null && !fromEnvironment.isBlank();

        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("set", onDisk || inEnvironment);
        // "Dat o dau" giup nguoi dung biet sua cho nao khi muon doi.
        entry.put("source", onDisk ? "cms" : (inEnvironment ? "env" : "none"));
        if (TMDB_ACCESS_TOKEN.equals(name)) {
            entry.put("shape", shapeOf(pick(name, fromEnvironment)));
        }
        return entry;
    }

    /**
     * Doan xem gia tri dang giu <i>trong o token v4</i> co dung la token v4 khong.
     *
     * <p>TheMovieDB phat hai thu tren cung mot trang cai dat, dat canh nhau: khoa v3 va
     * token doc v4. Dan nham khoa v3 vao o nay thi no duoc gui di theo kieu v4 va bi tu
     * choi thang - ma man hinh chi bao "tu choi khoa", nguoi dung se di doi khoa moi
     * trong khi khoa cu van dung, chi nam sai o.</p>
     *
     * <p>Chi tra ve <b>dang</b> chu khong bao gio tra ve gia tri: hai thu deu la khoa
     * that, doc nguoc ra la ro ri.</p>
     */
    private String shapeOf(String value) {
        if (value == null || value.isBlank()) {
            return "none";
        }
        String trimmed = value.trim();
        // Token v4 la mot JWT: ba phan ngan cach bang dau cham, mo dau bang "eyJ".
        if (trimmed.startsWith("eyJ") && trimmed.chars().filter(at -> at == '.').count() == 2) {
            return "v4";
        }
        // Khoa v3 la 32 ky tu he 16.
        if (trimmed.matches("[0-9a-fA-F]{32}")) {
            return "v3";
        }
        return "khong ro";
    }

    // ------------------------------------------------------------------ luu tru

    private Path file() {
        Path sources = Path.of(admin.sourcesFile());
        Path parent = sources.getParent();
        return parent == null ? Path.of("settings.json") : parent.resolve("settings.json");
    }

    public synchronized void reloadFromDisk() {
        overrides.clear();
        load();
    }

    @SuppressWarnings("unchecked")
    private void load() {
        Path path = file();
        if (!Files.exists(path)) {
            return;
        }
        try {
            Map<String, String> saved = mapper.readValue(Files.readString(path), Map.class);
            overrides.putAll(saved);
            log.info("Đã nạp {} khoá đặt trên giao diện từ {}", overrides.size(), path);
        } catch (Exception ex) {
            log.warn("Không đọc được {}: {}", path, ex.getMessage());
        }
    }

    private void persist(Map<String, String> snapshot) {
        Path path = file();
        try {
            AtomicFiles.writeString(path, mapper.writeValueAsString(snapshot));
        } catch (IOException | RuntimeException ex) {
            log.error("Không ghi được {}: {}", path, ex.getMessage());
            throw new IllegalStateException("Không lưu được cấu hình: " + ex.getMessage(), ex);
        }
    }
}
