package com.rapphim.warehouse.service.admin;

import com.github.benmanes.caffeine.cache.Cache;
import com.github.benmanes.caffeine.cache.Caffeine;
import com.rapphim.warehouse.service.SettingsService;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.http.client.SimpleClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientResponseException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.PrivateKey;
import java.security.Signature;
import java.security.spec.PKCS8EncodedKeySpec;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/**
 * Truy van Google Analytics 4 Realtime Data API (v1beta) bang JWT RSA-SHA256
 * tu Service Account JSON va cache ket qua bang Caffeine gioi han bo nho.
 */
@Service
public class GoogleAnalyticsRealtimeService {

    private static final Logger log = LoggerFactory.getLogger(GoogleAnalyticsRealtimeService.class);
    private static final String OAUTH_BASE_URL = "https://oauth2.googleapis.com";
    private static final String OAUTH_TOKEN_URL = "https://oauth2.googleapis.com/token";
    private static final String GA_DATA_BASE_URL = "https://analyticsdata.googleapis.com";
    private static final String GA_READONLY_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
    private static final int MAX_TOP_PAGES = 8;

    private final SettingsService settings;
    private final ObjectMapper mapper;
    private final RestClient oauthClient;
    private final RestClient gaDataClient;

    private final Cache<String, String> tokenCache = Caffeine.newBuilder()
            .maximumSize(4)
            .expireAfterWrite(50, TimeUnit.MINUTES)
            .build();

    private final Cache<String, Ga4RealtimeSnapshot> snapshotCache = Caffeine.newBuilder()
            .maximumSize(4)
            .expireAfterWrite(30, TimeUnit.SECONDS)
            .build();

    @Autowired
    public GoogleAnalyticsRealtimeService(SettingsService settings, ObjectMapper mapper) {
        this(settings, mapper, buildClient(OAUTH_BASE_URL), buildClient(GA_DATA_BASE_URL));
    }

    GoogleAnalyticsRealtimeService(SettingsService settings,
                                   ObjectMapper mapper,
                                   RestClient oauthClient,
                                   RestClient gaDataClient) {
        this.settings = settings;
        this.mapper = mapper;
        this.oauthClient = oauthClient;
        this.gaDataClient = gaDataClient;
    }

    private static RestClient buildClient(String baseUrl) {
        SimpleClientHttpRequestFactory factory = new SimpleClientHttpRequestFactory();
        factory.setConnectTimeout(4_000);
        factory.setReadTimeout(7_000);
        return RestClient.builder().baseUrl(baseUrl).requestFactory(factory).build();
    }

    /**
     * Lay anh chup thoi gian thuc GA4. Khong bao gio bia so lieu: neu chua cau hinh
     * hoac goi API that bai, tra ve {@code configured=false} va thong bao ro rang.
     */
    public Ga4RealtimeSnapshot fetchRealtimeSnapshot() {
        String measurementId = safeTrim(settings.gaMeasurementId());
        String propertyId = normalizePropertyId(settings.gaPropertyId());
        String saJson = safeTrim(settings.gaServiceAccountJson());
        boolean hasMeasurement = !measurementId.isEmpty();
        boolean hasProperty = !propertyId.isEmpty();
        boolean hasServiceAccount = !saJson.isEmpty();

        if (!hasProperty || !hasServiceAccount) {
            return unconfigured(hasMeasurement, hasProperty, hasServiceAccount, measurementId,
                    missingConfigMessage(hasMeasurement, hasProperty, measurementId));
        }
        if (!propertyId.matches("\\d+")) {
            return unconfigured(hasMeasurement, true, true, measurementId,
                    "GA4 Property ID phải là dãy số (ví dụ: 123456789).");
        }

        String cacheKey = measurementId + "|" + propertyId + "|" + sha256Hex(saJson);
        Ga4RealtimeSnapshot cached = snapshotCache.getIfPresent(cacheKey);
        if (cached != null) {
            return cached;
        }

        try {
            ServiceAccountCreds creds = parseServiceAccount(saJson);
            String accessToken = resolveAccessToken(creds);
            DeviceTotals totals = queryDeviceTotals(propertyId, accessToken);
            List<Ga4TopPage> topPages = queryTopPagesSafely(propertyId, accessToken);
            Ga4RealtimeSnapshot fresh = new Ga4RealtimeSnapshot(
                    true, hasMeasurement, true, true, measurementId,
                    totals.activeUsers(), totals.screenPageViews30m(), totals.eventCount30m(),
                    totals.byDevice(), topPages, Instant.now().toString(),
                    "Đã kết nối GA4 Realtime Data API."
            );
            snapshotCache.put(cacheKey, fresh);
            return fresh;
        } catch (RestClientResponseException ex) {
            log.warn("[ga4] GA4 Data API tra ve HTTP {}: {}", ex.getStatusCode().value(), ex.getMessage());
            return unconfigured(hasMeasurement, true, true, measurementId, describeHttpError(ex, propertyId));
        } catch (GeneralSecurityException | IllegalArgumentException ex) {
            log.warn("[ga4] Loi khoa Service Account: {}", ex.getMessage());
            return unconfigured(hasMeasurement, true, true, measurementId,
                    "Không đọc được khoá Service Account JSON (cần định dạng PKCS#8 PEM hợp lệ).");
        } catch (Exception ex) {
            log.warn("[ga4] Loi ket noi GA4 Realtime API: {}", ex.getMessage());
            return unconfigured(hasMeasurement, true, true, measurementId,
                    "Không kết nối được GA4 Realtime Data API (" + ex.getClass().getSimpleName() + ").");
        }
    }

    // ------------------------------------------------------------------ Truc tiep goi GA4 Data API

    private DeviceTotals queryDeviceTotals(String propertyId, String accessToken) {
        Map<String, Object> body = Map.of(
                "dimensions", List.of(Map.of("name", "deviceCategory")),
                "metrics", List.of(
                        Map.of("name", "activeUsers"),
                        Map.of("name", "screenPageViews"),
                        Map.of("name", "eventCount")
                )
        );
        String raw = postRealtimeReport(propertyId, accessToken, body);
        JsonNode root = mapper.readTree(raw);
        long activeUsers = 0L;
        long pageViews = 0L;
        long events = 0L;
        Map<String, Long> byDevice = new LinkedHashMap<>();

        JsonNode rows = root.path("rows");
        if (rows.isArray()) {
            for (JsonNode row : rows) {
                String device = normalizeDeviceCategory(readDim(row, 0));
                long rowUsers = readMetric(row, 0);
                long rowViews = readMetric(row, 1);
                long rowEvents = readMetric(row, 2);
                activeUsers += rowUsers;
                pageViews += rowViews;
                events += rowEvents;
                if (rowUsers > 0) {
                    byDevice.merge(device, rowUsers, Long::sum);
                }
            }
        }
        return new DeviceTotals(activeUsers, pageViews, events, Collections.unmodifiableMap(byDevice));
    }

    private List<Ga4TopPage> queryTopPagesSafely(String propertyId, String accessToken) {
        try {
            Map<String, Object> body = Map.of(
                    "dimensions", List.of(Map.of("name", "unifiedScreenName")),
                    "metrics", List.of(
                            Map.of("name", "activeUsers"),
                            Map.of("name", "screenPageViews")
                    ),
                    "orderBys", List.of(Map.of(
                            "metric", Map.of("metricName", "screenPageViews"),
                            "desc", true
                    )),
                    "limit", MAX_TOP_PAGES
            );
            String raw = postRealtimeReport(propertyId, accessToken, body);
            JsonNode rows = mapper.readTree(raw).path("rows");
            if (!rows.isArray()) {
                return List.of();
            }
            List<Ga4TopPage> pages = new ArrayList<>();
            for (JsonNode row : rows) {
                String title = readDim(row, 0);
                long users = readMetric(row, 0);
                long views = readMetric(row, 1);
                pages.add(new Ga4TopPage(title.isEmpty() ? "(Chưa đặt tiêu đề)" : title, users, views));
            }
            return List.copyOf(pages);
        } catch (Exception ex) {
            log.debug("[ga4] Bo qua top pages realtime vi loi phu: {}", ex.getMessage());
            return List.of();
        }
    }

    private String postRealtimeReport(String propertyId, String accessToken, Map<String, Object> body) {
        return gaDataClient.post()
                .uri("/v1beta/properties/{propertyId}:runRealtimeReport", propertyId)
                .header("Authorization", "Bearer " + accessToken)
                .contentType(MediaType.APPLICATION_JSON)
                .body(body)
                .retrieve()
                .body(String.class);
    }

    // ------------------------------------------------------------------ OAuth2 JWT RSA-SHA256

    private String resolveAccessToken(ServiceAccountCreds creds) throws GeneralSecurityException {
        String tokenKey = sha256Hex(creds.clientEmail() + "|" + creds.privateKeyPem());
        String cached = tokenCache.getIfPresent(tokenKey);
        if (cached != null) {
            return cached;
        }
        String assertion = buildSignedJwt(creds);
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "urn:ietf:params:oauth:grant-type:jwt-bearer");
        form.add("assertion", assertion);

        String raw = oauthClient.post()
                .uri("/token")
                .contentType(MediaType.APPLICATION_FORM_URLENCODED)
                .body(form)
                .retrieve()
                .body(String.class);
        String token = mapper.readTree(raw).path("access_token").asText("");
        if (token.isBlank()) {
            throw new IllegalStateException("Google OAuth2 không trả về access_token.");
        }
        tokenCache.put(tokenKey, token);
        return token;
    }

    private String buildSignedJwt(ServiceAccountCreds creds) throws GeneralSecurityException {
        long now = Instant.now().getEpochSecond();
        String headerJson = mapper.writeValueAsString(Map.of("alg", "RS256", "typ", "JWT"));
        String claimsJson = mapper.writeValueAsString(Map.of(
                "iss", creds.clientEmail(),
                "scope", GA_READONLY_SCOPE,
                "aud", OAUTH_TOKEN_URL,
                "iat", now,
                "exp", now + 3600L
        ));
        Base64.Encoder urlEnc = Base64.getUrlEncoder().withoutPadding();
        String signingInput = urlEnc.encodeToString(headerJson.getBytes(StandardCharsets.UTF_8))
                + "." + urlEnc.encodeToString(claimsJson.getBytes(StandardCharsets.UTF_8));

        PrivateKey privateKey = parseRsaPrivateKey(creds.privateKeyPem());
        Signature signer = Signature.getInstance("SHA256withRSA");
        signer.initSign(privateKey);
        signer.update(signingInput.getBytes(StandardCharsets.UTF_8));
        String signature = urlEnc.encodeToString(signer.sign());
        return signingInput + "." + signature;
    }

    private static PrivateKey parseRsaPrivateKey(String pem) throws GeneralSecurityException {
        String body = pem
                .replace("-----BEGIN PRIVATE KEY-----", "")
                .replace("-----END PRIVATE KEY-----", "")
                .replace("\\n", "")
                .replaceAll("\\s+", "");
        byte[] decoded = Base64.getDecoder().decode(body);
        return KeyFactory.getInstance("RSA").generatePrivate(new PKCS8EncodedKeySpec(decoded));
    }

    private ServiceAccountCreds parseServiceAccount(String saJson) {
        JsonNode root = mapper.readTree(saJson);
        String email = root.path("client_email").asText("").trim();
        String privateKey = root.path("private_key").asText("").trim();
        if (email.isEmpty() || privateKey.isEmpty()) {
            throw new IllegalArgumentException("Thiếu client_email hoặc private_key trong Service Account JSON.");
        }
        return new ServiceAccountCreds(email, privateKey);
    }

    // ------------------------------------------------------------------ Helpers & Records

    private static Ga4RealtimeSnapshot unconfigured(boolean measurementConfigured,
                                                    boolean propertyConfigured,
                                                    boolean serviceAccountConfigured,
                                                    String measurementId,
                                                    String statusMessage) {
        return new Ga4RealtimeSnapshot(
                false, measurementConfigured, propertyConfigured, serviceAccountConfigured,
                measurementId, 0L, 0L, 0L, Map.of(), List.of(), Instant.now().toString(), statusMessage
        );
    }

    private static String missingConfigMessage(boolean hasMeasurement, boolean hasProperty, String measurementId) {
        if (!hasMeasurement && !hasProperty) {
            return "Chưa cấu hình Google Analytics 4 (Measurement ID, Property ID và Service Account JSON).";
        }
        if (hasMeasurement && !hasProperty) {
            return "Đã gắn gtag.js (" + measurementId + "). Cần thêm Property ID và Service Account JSON để đọc Realtime Data API.";
        }
        if (!hasProperty) {
            return "Thiếu GA4 Property ID (số) để gọi Realtime Data API.";
        }
        return "Thiếu Google Cloud Service Account JSON để xác thực GA4 Realtime Data API.";
    }

    private static String describeHttpError(RestClientResponseException ex, String propertyId) {
        int code = ex.getStatusCode().value();
        if (code == 401 || code == 403) {
            return "Service Account chưa được cấp quyền Viewer trên GA4 Property hoặc token bị từ chối (HTTP " + code + ").";
        }
        if (code == 404) {
            return "Không tìm thấy GA4 Property ID " + propertyId + ".";
        }
        if (code == 429) {
            return "GA4 Data API đang giới hạn tần suất (429), vui lòng thử lại sau.";
        }
        return "GA4 Data API trả về lỗi HTTP " + code + ".";
    }

    private static String readDim(JsonNode row, int index) {
        return row.path("dimensionValues").path(index).path("value").asText("").trim();
    }

    private static long readMetric(JsonNode row, int index) {
        String raw = row.path("metricValues").path(index).path("value").asText("0").trim();
        try {
            return Math.max(0L, Long.parseLong(raw));
        } catch (NumberFormatException ex) {
            return 0L;
        }
    }

    private static String normalizeDeviceCategory(String raw) {
        String lower = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        return switch (lower) {
            case "desktop", "mobile", "tablet" -> lower;
            default -> "other";
        };
    }

    private static String normalizePropertyId(String raw) {
        String trimmed = safeTrim(raw);
        if (trimmed.startsWith("properties/")) {
            return trimmed.substring("properties/".length()).trim();
        }
        return trimmed;
    }

    private static String safeTrim(String raw) {
        return raw == null ? "" : raw.trim();
    }

    private static String sha256Hex(String input) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (GeneralSecurityException ex) {
            return Integer.toHexString(input.hashCode());
        }
    }

    private record ServiceAccountCreds(String clientEmail, String privateKeyPem) {}

    private record DeviceTotals(long activeUsers, long screenPageViews30m, long eventCount30m,
                                Map<String, Long> byDevice) {}

    public record Ga4TopPage(String title, long activeUsers, long screenPageViews) {}

    public record Ga4RealtimeSnapshot(
            boolean configured,
            boolean measurementConfigured,
            boolean propertyConfigured,
            boolean serviceAccountConfigured,
            String measurementId,
            long activeUsers,
            long screenPageViews30m,
            long eventCount30m,
            Map<String, Long> byDevice,
            List<Ga4TopPage> topPages,
            String fetchedAt,
            String statusMessage
    ) {}
}
