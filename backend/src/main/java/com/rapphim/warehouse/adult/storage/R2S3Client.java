package com.rapphim.warehouse.adult.storage;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.common.OutboundUrlGuard;
import com.rapphim.warehouse.service.SettingsService;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;

/**
 * Client Cloudflare R2 (S3 API + AWS SigV4) thuan JDK {@link HttpClient}, ho tro:
 * - Prefix bucket {@code helloworld}: {@code adult-private/}, {@code adult-kyc/}, {@code adult-public/}
 * - ListObjectsV2, GetObject, PutObject, CopyObject, DeleteObject, DeletePrefix
 * - Multipart upload + Presigned URL (UploadPart, GetObject)
 * - Ma hoa / giai ma AES-256-GCM cho tep KYC truoc khi day len R2
 */
@Service
public class R2S3Client {

    private static final String R2_REGION = "auto";
    private static final String R2_SERVICE = "s3";
    private static final String EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
    private static final String UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";
    private static final int MAX_LIST_PAGES = 500;
    private static final int MAX_XML_BYTES = 4 * 1024 * 1024;
    private static final int KYC_IV_BYTES = 12;
    private static final int KYC_TAG_BITS = 128;
    private static final SecureRandom SECURE_RANDOM = new SecureRandom();
    private static final DateTimeFormatter AMZ_DATE_FMT =
            DateTimeFormatter.ofPattern("yyyyMMdd'T'HHmmss'Z'").withZone(ZoneOffset.UTC);
    private static final DateTimeFormatter AMZ_STAMP_FMT =
            DateTimeFormatter.ofPattern("yyyyMMdd").withZone(ZoneOffset.UTC);

    private final AdultProperties adultProperties;
    private final ObjectProvider<SettingsService> settingsProvider;
    private final HttpClient httpClient;
    private final boolean enforcePublicUrl;

    @Autowired
    public R2S3Client(AdultProperties adultProperties, ObjectProvider<SettingsService> settingsProvider) {
        this(adultProperties, settingsProvider, defaultHttpClient(), true);
    }

    R2S3Client(HttpClient httpClient, boolean enforcePublicUrl) {
        this(AdultProperties.defaults(), null, httpClient, enforcePublicUrl);
    }

    public R2S3Client(
            AdultProperties adultProperties,
            ObjectProvider<SettingsService> settingsProvider,
            HttpClient httpClient,
            boolean enforcePublicUrl
    ) {
        this.adultProperties = adultProperties != null ? adultProperties : AdultProperties.defaults();
        this.settingsProvider = settingsProvider;
        this.httpClient = httpClient != null ? httpClient : defaultHttpClient();
        this.enforcePublicUrl = enforcePublicUrl;
    }

    public record R2Config(
            String endpoint,
            String bucket,
            String accessKeyId,
            String secretAccessKey,
            String publicDomain,
            String privatePrefix,
            String kycPrefix,
            String publicPrefix
    ) {
        public R2Config {
            endpoint = stripTrailingSlashes(trimOrEmpty(endpoint));
            bucket = hasText(bucket) ? bucket.trim() : "helloworld";
            accessKeyId = trimOrEmpty(accessKeyId);
            secretAccessKey = trimOrEmpty(secretAccessKey);
            publicDomain = stripTrailingSlashes(trimOrEmpty(publicDomain));
            privatePrefix = stripBoundarySlashes(hasText(privatePrefix) ? privatePrefix : "adult-private");
            kycPrefix = stripBoundarySlashes(hasText(kycPrefix) ? kycPrefix : "adult-kyc");
            publicPrefix = stripBoundarySlashes(hasText(publicPrefix) ? publicPrefix : "adult-public");
        }

        public boolean isConfigured() {
            return hasText(endpoint) && hasText(bucket) && hasText(accessKeyId) && hasText(secretAccessKey);
        }
    }

    public record R2Object(String key, long size, String eTag, String lastModified) {}

    public record R2DirectoryListing(List<R2Object> objects, List<String> commonPrefixes) {}

    public record CompletedPart(int partNumber, String eTag) {}

    // ------------------------------------------------------------------ Cau hinh & key helpers

    /** Giai quyet cau hinh R2 tu {@link AdultProperties}, fallback sang {@link SettingsService} neu thieu. */
    public R2Config resolveConfig() {
        AdultProperties.R2 r2 = adultProperties.r2();
        SettingsService settings = settingsProvider != null ? settingsProvider.getIfAvailable() : null;

        String endpoint = firstNonBlank(r2.endpoint(), settings != null ? settings.shortDramaR2Endpoint() : null, "");
        String bucket = hasText(r2.endpoint())
                ? r2.bucket()
                : firstNonBlank(settings != null ? settings.shortDramaR2Bucket() : null, r2.bucket(), "helloworld");
        String accessKeyId = firstNonBlank(r2.accessKeyId(), settings != null ? settings.shortDramaR2AccessKeyId() : null, "");
        String secretAccessKey = firstNonBlank(r2.secretAccessKey(), settings != null ? settings.shortDramaR2SecretAccessKey() : null, "");
        String publicDomain = firstNonBlank(r2.publicDomain(), settings != null ? settings.shortDramaMediaBaseUrl() : null, "");

        return new R2Config(
                endpoint,
                bucket,
                accessKeyId,
                secretAccessKey,
                publicDomain,
                r2.privatePrefix(),
                r2.kycPrefix(),
                r2.publicPrefix()
        );
    }

    public static String rawKey(String type, String slug, String token, String filename) {
        return "adult-private/raw/"
                + cleanSegment(type, "type") + "/"
                + cleanSegment(slug, "slug") + "_" + cleanSegment(token, "token") + "/"
                + cleanSegment(filename, "filename");
    }

    public static String privateHlsPrefix(String type, String slug, String token) {
        return "adult-private/hls/"
                + cleanSegment(type, "type") + "/"
                + cleanSegment(slug, "slug") + "_" + cleanSegment(token, "token") + "/";
    }

    public static String publicHlsPrefix(String type, String slug) {
        return "adult-public/"
                + cleanSegment(type, "type") + "/"
                + cleanSegment(slug, "slug") + "/";
    }

    public static String kycKey(String userId, String docId) {
        return "adult-kyc/"
                + cleanSegment(userId, "userId") + "/"
                + cleanSegment(docId, "docId") + ".enc";
    }

    public static String previewObjectKey(long videoId, String contentHash, String ext) {
        if (videoId <= 0) {
            throw new IllegalArgumentException("videoId không hợp lệ.");
        }
        String safeHash = cleanSegment(contentHash, "contentHash").toLowerCase(Locale.ROOT);
        String safeExt = cleanSegment(ext, "ext").toLowerCase(Locale.ROOT);
        return "previews/" + videoId + "/" + safeHash + "." + safeExt;
    }

    // ------------------------------------------------------------------ Ma hoa KYC AES-256-GCM

    /** Ma hoa du lieu KYC bang AES-256-GCM (khoa SHA-256 tu secret + 12-byte IV ngau nhien o dau). */
    public static byte[] encryptKycBytes(byte[] plain, String secret) {
        if (plain == null) {
            throw new IllegalArgumentException("Dữ liệu KYC không được null.");
        }
        SecretKeySpec keySpec = deriveKycKey(secret);
        byte[] iv = new byte[KYC_IV_BYTES];
        SECURE_RANDOM.nextBytes(iv);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, keySpec, new GCMParameterSpec(KYC_TAG_BITS, iv));
            byte[] encrypted = cipher.doFinal(plain);
            byte[] out = new byte[iv.length + encrypted.length];
            System.arraycopy(iv, 0, out, 0, iv.length);
            System.arraycopy(encrypted, 0, out, iv.length, encrypted.length);
            return out;
        } catch (Exception ex) {
            throw new IllegalStateException("Không mã hóa được tệp KYC: " + ex.getMessage(), ex);
        }
    }

    /** Giai ma du lieu KYC da ma hoa bang {@link #encryptKycBytes(byte[], String)}. */
    public static byte[] decryptKycBytes(byte[] cipherBytes, String secret) {
        if (cipherBytes == null || cipherBytes.length <= KYC_IV_BYTES) {
            throw new IllegalArgumentException("Dữ liệu KYC mã hóa không hợp lệ.");
        }
        SecretKeySpec keySpec = deriveKycKey(secret);
        byte[] iv = new byte[KYC_IV_BYTES];
        System.arraycopy(cipherBytes, 0, iv, 0, KYC_IV_BYTES);
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, keySpec, new GCMParameterSpec(KYC_TAG_BITS, iv));
            return cipher.doFinal(cipherBytes, KYC_IV_BYTES, cipherBytes.length - KYC_IV_BYTES);
        } catch (Exception ex) {
            throw new IllegalStateException("Không giải mã được tệp KYC: sai khóa hoặc dữ liệu hỏng.", ex);
        }
    }

    private static SecretKeySpec deriveKycKey(String secret) {
        if (!hasText(secret)) {
            throw new IllegalArgumentException("Chưa cấu hình khóa mã hóa KYC (ADULT_KYC_ENCRYPTION_KEY).");
        }
        String normalized = secret.trim();
        if (normalized.length() < 32) {
            throw new IllegalArgumentException("Khóa mã hóa KYC (ADULT_KYC_ENCRYPTION_KEY) phải có tối thiểu 32 ký tự.");
        }
        try {
            byte[] keyBytes = MessageDigest.getInstance("SHA-256")
                    .digest(normalized.getBytes(StandardCharsets.UTF_8));
            return new SecretKeySpec(keyBytes, "AES");
        } catch (Exception ex) {
            throw new IllegalStateException("Lỗi tạo khóa AES KYC: " + ex.getMessage(), ex);
        }
    }

    // ------------------------------------------------------------------ Thao tac S3 / R2

    public List<R2Object> listObjectsV2(R2Config config, String prefix) {
        return listObjectsInternal(config, prefix, null).objects();
    }

    /** Liet ke mot cap thu muc (khong de quy vao thu muc con) bang delimiter='/', bao ve Class A ops. */
    public R2DirectoryListing listObjectsAtLevel(R2Config config, String prefix) {
        return listObjectsInternal(config, prefix, "/");
    }

    /** Liet ke cac tien to thu muc con (CommonPrefixes) ngay duoi prefix bang delimiter='/'. */
    public List<String> listCommonPrefixes(R2Config config, String prefix) {
        return listObjectsAtLevel(config, prefix).commonPrefixes();
    }

    private R2DirectoryListing listObjectsInternal(R2Config config, String prefix, String delimiter) {
        R2Config valid = requireConfigured(config);
        String cleanPrefix = validateOptionalPrefix(prefix);
        URI baseUri = validateEndpoint(valid.endpoint());

        List<R2Object> items = new ArrayList<>();
        List<String> prefixes = new ArrayList<>();
        Set<String> seenPrefixes = new HashSet<>();
        Set<String> seenTokens = new HashSet<>();
        String continuationToken = null;

        for (int page = 0; page < MAX_LIST_PAGES; page++) {
            TreeMap<String, String> queryParams = new TreeMap<>();
            queryParams.put("list-type", "2");
            if (hasText(cleanPrefix)) {
                queryParams.put("prefix", cleanPrefix);
            }
            if (hasText(delimiter)) {
                queryParams.put("delimiter", delimiter);
            }
            if (hasText(continuationToken)) {
                queryParams.put("continuation-token", continuationToken);
            }
            String canonicalQuery = buildCanonicalQuery(queryParams);
            String canonicalUri = bucketCanonicalUri(baseUri, valid.bucket());
            URI targetUri = URI.create(valid.endpoint() + "/" + awsUriEncode(valid.bucket(), true) + "?" + canonicalQuery);

            HttpResponse<InputStream> resp = sendSigned("GET", targetUri, canonicalUri, canonicalQuery,
                    Map.of("Accept", "application/xml"), EMPTY_SHA256, HttpRequest.BodyPublishers.noBody(), valid);
            byte[] xmlBytes = readBodyLimited(resp, MAX_XML_BYTES, "ListObjectsV2");
            ListPage parsed = parseListObjectsXml(xmlBytes);
            items.addAll(parsed.objects());
            for (String cp : parsed.commonPrefixes()) {
                if (seenPrefixes.add(cp)) {
                    prefixes.add(cp);
                }
            }

            if (!parsed.truncated() || !hasText(parsed.nextToken())) {
                break;
            }
            if (!seenTokens.add(parsed.nextToken())) {
                break;
            }
            continuationToken = parsed.nextToken();
        }
        return new R2DirectoryListing(List.copyOf(items), List.copyOf(prefixes));
    }

    public byte[] getObjectBytes(R2Config config, String key, int maxBytes) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        int safeMax = Math.max(1, maxBytes);
        URI baseUri = validateEndpoint(valid.endpoint());

        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        URI targetUri = objectTargetUri(valid, cleanKey, null);
        HttpResponse<InputStream> resp = sendSigned("GET", targetUri, canonicalUri, "",
                Map.of(), EMPTY_SHA256, HttpRequest.BodyPublishers.noBody(), valid);
        return readBodyLimited(resp, safeMax, "GetObject");
    }

    public long downloadObjectToFile(R2Config config, String key, Path destPath) throws IOException {
        if (destPath == null) {
            throw new IllegalArgumentException("Đường dẫn đích không được để trống.");
        }
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        URI baseUri = validateEndpoint(valid.endpoint());

        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        URI targetUri = objectTargetUri(valid, cleanKey, null);
        HttpResponse<InputStream> resp = sendSigned("GET", targetUri, canonicalUri, "",
                Map.of(), EMPTY_SHA256, HttpRequest.BodyPublishers.noBody(), valid);

        Path absTarget = destPath.toAbsolutePath();
        Path parent = absTarget.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }
        Path temp = Files.createTempFile(parent != null ? parent : Path.of("."), "r2-dl-", ".tmp");
        try (InputStream in = resp.body()) {
            if (in != null) {
                Files.copy(in, temp, StandardCopyOption.REPLACE_EXISTING);
            }
            try {
                Files.move(temp, absTarget, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ignored) {
                Files.move(temp, absTarget, StandardCopyOption.REPLACE_EXISTING);
            }
            return Files.size(absTarget);
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    public String putObject(R2Config config, String key, String contentType, byte[] bytes) {
        return putObject(config, key, contentType, null, bytes);
    }

    public String putObject(R2Config config, String key, String contentType, String cacheControl, byte[] bytes) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        byte[] payload = bytes != null ? bytes : new byte[0];
        String mime = hasText(contentType) ? contentType.trim() : "application/octet-stream";
        URI baseUri = validateEndpoint(valid.endpoint());

        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        URI targetUri = objectTargetUri(valid, cleanKey, null);
        String payloadSha = sha256Hex(payload);

        TreeMap<String, String> headers = new TreeMap<>();
        headers.put("Content-Type", mime);
        if (hasText(cacheControl)) {
            headers.put("Cache-Control", cacheControl.trim());
        }

        HttpResponse<InputStream> resp = sendSigned("PUT", targetUri, canonicalUri, "",
                headers, payloadSha, HttpRequest.BodyPublishers.ofByteArray(payload), valid);
        closeQuietly(resp.body());
        return cleanEtag(resp.headers().firstValue("ETag").orElse(""));
    }

    public String putObjectFromFile(R2Config config, String key, String contentType, Path filePath) throws IOException {
        return putObjectFromFile(config, key, contentType, null, filePath);
    }

    public String putObjectFromFile(
            R2Config config, String key, String contentType, String cacheControl, Path filePath) throws IOException {
        if (filePath == null || !Files.isRegularFile(filePath)) {
            throw new IllegalArgumentException("Tệp nguồn không tồn tại: " + filePath);
        }
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        String mime = hasText(contentType) ? contentType.trim() : "application/octet-stream";
        URI baseUri = validateEndpoint(valid.endpoint());

        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        URI targetUri = objectTargetUri(valid, cleanKey, null);
        String payloadSha = sha256FileHex(filePath);

        TreeMap<String, String> headers = new TreeMap<>();
        headers.put("Content-Type", mime);
        if (hasText(cacheControl)) {
            headers.put("Cache-Control", cacheControl.trim());
        }

        HttpResponse<InputStream> resp = sendSigned("PUT", targetUri, canonicalUri, "",
                headers, payloadSha, HttpRequest.BodyPublishers.ofFile(filePath), valid, Duration.ofMinutes(5));
        closeQuietly(resp.body());
        return cleanEtag(resp.headers().firstValue("ETag").orElse(""));
    }

    public String copyObject(R2Config config, String srcKey, String dstKey, String contentType) {
        R2Config valid = requireConfigured(config);
        String cleanSrc = validateKey(srcKey);
        String cleanDst = validateKey(dstKey);
        URI baseUri = validateEndpoint(valid.endpoint());

        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanDst);
        URI targetUri = objectTargetUri(valid, cleanDst, null);
        String copySource = "/" + awsUriEncode(valid.bucket(), true) + "/" + awsUriEncode(cleanSrc, false);

        TreeMap<String, String> headers = new TreeMap<>();
        headers.put("x-amz-copy-source", copySource);
        if (hasText(contentType)) {
            headers.put("x-amz-metadata-directive", "REPLACE");
            headers.put("Content-Type", contentType.trim());
        }

        HttpResponse<InputStream> resp = sendSigned("PUT", targetUri, canonicalUri, "",
                headers, EMPTY_SHA256, HttpRequest.BodyPublishers.noBody(), valid);
        byte[] body = readBodyLimited(resp, MAX_XML_BYTES, "CopyObject");
        ensureNoS3ErrorXml(body, "CopyObject");
        String etag = extractTagText(body, "ETag");
        String resolved = hasText(etag) ? cleanEtag(etag) : cleanEtag(resp.headers().firstValue("ETag").orElse(""));
        if (!hasText(resolved)) {
            throw new IllegalStateException("Cloudflare R2 CopyObject không trả về ETag hợp lệ.");
        }
        return resolved;
    }

    public void deleteObject(R2Config config, String key) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        URI baseUri = validateEndpoint(valid.endpoint());

        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        URI targetUri = objectTargetUri(valid, cleanKey, null);
        HttpResponse<InputStream> resp = sendSigned("DELETE", targetUri, canonicalUri, "",
                Map.of(), EMPTY_SHA256, HttpRequest.BodyPublishers.noBody(), valid);
        closeQuietly(resp.body());
    }

    public int deletePrefix(R2Config config, String prefix) {
        List<R2Object> objects = listObjectsV2(config, prefix);
        int deleted = 0;
        for (R2Object obj : objects) {
            deleteObject(config, obj.key());
            deleted++;
        }
        return deleted;
    }

    public String createMultipartUpload(R2Config config, String key, String contentType) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        String mime = hasText(contentType) ? contentType.trim() : "application/octet-stream";
        URI baseUri = validateEndpoint(valid.endpoint());

        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        String canonicalQuery = "uploads=";
        URI targetUri = objectTargetUri(valid, cleanKey, "uploads=");

        HttpResponse<InputStream> resp = sendSigned("POST", targetUri, canonicalUri, canonicalQuery,
                Map.of("Content-Type", mime), EMPTY_SHA256, HttpRequest.BodyPublishers.noBody(), valid);
        byte[] xmlBytes = readBodyLimited(resp, MAX_XML_BYTES, "CreateMultipartUpload");
        String uploadId = extractTagText(xmlBytes, "UploadId");
        if (!hasText(uploadId)) {
            throw new IllegalStateException("Cloudflare R2 không trả về UploadId khi tạo multipart upload.");
        }
        return uploadId.trim();
    }

    public String presignUploadPart(R2Config config, String key, String uploadId, int partNumber, int ttlSec) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        if (!hasText(uploadId)) {
            throw new IllegalArgumentException("uploadId không được để trống.");
        }
        if (partNumber < 1 || partNumber > 10_000) {
            throw new IllegalArgumentException("partNumber phải nằm trong khoảng 1..10000.");
        }
        TreeMap<String, String> extraQuery = new TreeMap<>();
        extraQuery.put("partNumber", String.valueOf(partNumber));
        extraQuery.put("uploadId", uploadId.trim());
        return presignRequest("PUT", valid, cleanKey, extraQuery, ttlSec);
    }

    public String completeMultipartUpload(
            R2Config config,
            String key,
            String uploadId,
            List<CompletedPart> parts
    ) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        if (!hasText(uploadId)) {
            throw new IllegalArgumentException("uploadId không được để trống.");
        }
        if (parts == null || parts.isEmpty()) {
            throw new IllegalArgumentException("Danh sách part hoàn tất multipart không được rỗng.");
        }
        URI baseUri = validateEndpoint(valid.endpoint());

        List<CompletedPart> sorted = parts.stream()
                .sorted(Comparator.comparingInt(CompletedPart::partNumber))
                .toList();
        StringBuilder xml = new StringBuilder("<CompleteMultipartUpload>");
        for (CompletedPart p : sorted) {
            if (p.partNumber() < 1 || !hasText(p.eTag())) {
                throw new IllegalArgumentException("Part multipart không hợp lệ.");
            }
            String safeEtag = escapeXml(cleanEtag(p.eTag()));
            xml.append("<Part><PartNumber>").append(p.partNumber())
                    .append("</PartNumber><ETag>\"").append(safeEtag).append("\"</ETag></Part>");
        }
        xml.append("</CompleteMultipartUpload>");
        byte[] xmlPayload = xml.toString().getBytes(StandardCharsets.UTF_8);

        TreeMap<String, String> query = new TreeMap<>();
        query.put("uploadId", uploadId.trim());
        String canonicalQuery = buildCanonicalQuery(query);
        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        URI targetUri = objectTargetUri(valid, cleanKey, canonicalQuery);

        HttpResponse<InputStream> resp = sendSigned("POST", targetUri, canonicalUri, canonicalQuery,
                Map.of("Content-Type", "application/xml"), sha256Hex(xmlPayload),
                HttpRequest.BodyPublishers.ofByteArray(xmlPayload), valid);
        byte[] body = readBodyLimited(resp, MAX_XML_BYTES, "CompleteMultipartUpload");
        ensureNoS3ErrorXml(body, "CompleteMultipartUpload");
        String etag = extractTagText(body, "ETag");
        String resolved = hasText(etag) ? cleanEtag(etag) : cleanEtag(resp.headers().firstValue("ETag").orElse(""));
        if (!hasText(resolved)) {
            throw new IllegalStateException("Cloudflare R2 CompleteMultipartUpload không trả về ETag hợp lệ.");
        }
        return resolved;
    }

    public void abortMultipartUpload(R2Config config, String key, String uploadId) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        if (!hasText(uploadId)) {
            throw new IllegalArgumentException("uploadId không được để trống.");
        }
        URI baseUri = validateEndpoint(valid.endpoint());
        TreeMap<String, String> query = new TreeMap<>();
        query.put("uploadId", uploadId.trim());
        String canonicalQuery = buildCanonicalQuery(query);
        String canonicalUri = objectCanonicalUri(baseUri, valid.bucket(), cleanKey);
        URI targetUri = objectTargetUri(valid, cleanKey, canonicalQuery);

        HttpResponse<InputStream> resp = sendSigned("DELETE", targetUri, canonicalUri, canonicalQuery,
                Map.of(), EMPTY_SHA256, HttpRequest.BodyPublishers.noBody(), valid);
        closeQuietly(resp.body());
    }

    public String presignGetObject(R2Config config, String key, int ttlSec) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        return presignRequest("GET", valid, cleanKey, Map.of(), ttlSec);
    }

    public String presignPutObject(R2Config config, String key, int ttlSec) {
        R2Config valid = requireConfigured(config);
        String cleanKey = validateKey(key);
        return presignRequest("PUT", valid, cleanKey, Map.of(), ttlSec);
    }

    // ------------------------------------------------------------------ Ky AWS SigV4 & HTTP

    private String presignRequest(
            String method,
            R2Config config,
            String cleanKey,
            Map<String, String> extraQuery,
            int ttlSec
    ) {
        URI baseUri = validateEndpoint(config.endpoint());
        int safeTtl = Math.max(1, Math.min(604_800, ttlSec));
        Instant now = Instant.now();
        String amzDate = AMZ_DATE_FMT.format(now);
        String dateStamp = AMZ_STAMP_FMT.format(now);
        String credentialScope = dateStamp + "/" + R2_REGION + "/" + R2_SERVICE + "/aws4_request";

        String canonicalUri = objectCanonicalUri(baseUri, config.bucket(), cleanKey);
        URI targetBase = objectTargetUri(config, cleanKey, null);
        String canonicalHost = canonicalHostHeader(targetBase);

        TreeMap<String, String> params = new TreeMap<>();
        if (extraQuery != null) {
            params.putAll(extraQuery);
        }
        params.put("X-Amz-Algorithm", "AWS4-HMAC-SHA256");
        params.put("X-Amz-Credential", config.accessKeyId() + "/" + credentialScope);
        params.put("X-Amz-Date", amzDate);
        params.put("X-Amz-Expires", String.valueOf(safeTtl));
        params.put("X-Amz-SignedHeaders", "host");

        String canonicalQuery = buildCanonicalQuery(params);
        String canonicalRequest = method + "\n"
                + canonicalUri + "\n"
                + canonicalQuery + "\n"
                + "host:" + canonicalHost + "\n\n"
                + "host\n"
                + UNSIGNED_PAYLOAD;

        String stringToSign = "AWS4-HMAC-SHA256\n"
                + amzDate + "\n"
                + credentialScope + "\n"
                + sha256Hex(canonicalRequest);

        byte[] signingKey = deriveSigningKey(config.secretAccessKey(), dateStamp);
        String signature = bytesToHex(hmacSha256(signingKey, stringToSign));

        return targetBase + "?" + canonicalQuery + "&X-Amz-Signature=" + signature;
    }

    private HttpResponse<InputStream> sendSigned(
            String method,
            URI targetUri,
            String canonicalUri,
            String canonicalQuery,
            Map<String, String> extraHeaders,
            String payloadSha256,
            HttpRequest.BodyPublisher bodyPublisher,
            R2Config config
    ) {
        return sendSigned(method, targetUri, canonicalUri, canonicalQuery, extraHeaders,
                payloadSha256, bodyPublisher, config, Duration.ofSeconds(30));
    }

    private HttpResponse<InputStream> sendSigned(
            String method,
            URI targetUri,
            String canonicalUri,
            String canonicalQuery,
            Map<String, String> extraHeaders,
            String payloadSha256,
            HttpRequest.BodyPublisher bodyPublisher,
            R2Config config,
            Duration requestTimeout
    ) {
        IOException lastIo = null;
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                Instant now = Instant.now();
                String amzDate = AMZ_DATE_FMT.format(now);
                String dateStamp = AMZ_STAMP_FMT.format(now);
                String canonicalHost = canonicalHostHeader(targetUri);

                TreeMap<String, String> amzHeadersToSign = new TreeMap<>();
                amzHeadersToSign.put("host", canonicalHost);
                amzHeadersToSign.put("x-amz-content-sha256", payloadSha256);
                amzHeadersToSign.put("x-amz-date", amzDate);

                HttpRequest.Builder builder = HttpRequest.newBuilder(targetUri)
                        .timeout(requestTimeout != null ? requestTimeout : Duration.ofSeconds(30))
                        .header("x-amz-content-sha256", payloadSha256)
                        .header("x-amz-date", amzDate);

                if (extraHeaders != null) {
                    for (Map.Entry<String, String> entry : extraHeaders.entrySet()) {
                        String k = entry.getKey();
                        String v = entry.getValue();
                        if (!hasText(k) || v == null) continue;
                        builder.header(k, v);
                        String low = k.toLowerCase(Locale.ROOT);
                        if (low.startsWith("x-amz-")) {
                            amzHeadersToSign.put(low, v.trim());
                        }
                    }
                }

                String authorization = signAwsV4(
                        method, canonicalUri, canonicalQuery, amzHeadersToSign,
                        amzDate, dateStamp, payloadSha256, config.accessKeyId(), config.secretAccessKey());
                builder.header("Authorization", authorization);
                builder.method(method, bodyPublisher);

                HttpResponse<InputStream> resp = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofInputStream());
                int code = resp.statusCode();
                if (code == 401 || code == 403) {
                    closeQuietly(resp.body());
                    throw new IllegalStateException("Cloudflare R2 từ chối xác thực (HTTP " + code + ").");
                }
                if (code == 404) {
                    closeQuietly(resp.body());
                    throw new IllegalStateException("Không tìm thấy đối tượng trên Cloudflare R2 (HTTP 404).");
                }
                if (code == 429 || code >= 500) {
                    closeQuietly(resp.body());
                    lastIo = new IOException("HTTP " + code + " từ Cloudflare R2");
                    continue;
                }
                if (code < 200 || code >= 300) {
                    closeQuietly(resp.body());
                    throw new IllegalStateException("Cloudflare R2 trả về lỗi HTTP " + code + ".");
                }
                return resp;
            } catch (InterruptedException ex) {
                Thread.currentThread().interrupt();
                throw new IllegalStateException("Đã hủy thao tác Cloudflare R2.", ex);
            } catch (IOException ex) {
                lastIo = ex;
            }
        }
        throw new IllegalStateException(
                "Không kết nối được Cloudflare R2: " + (lastIo != null ? lastIo.getMessage() : "lỗi mạng"), lastIo);
    }

    static String signAwsV4(
            String method,
            String canonicalUri,
            String canonicalQuery,
            TreeMap<String, String> signedHeaderMap,
            String amzDate,
            String dateStamp,
            String payloadSha256,
            String accessKeyId,
            String secretAccessKey
    ) {
        StringBuilder canonicalHeaders = new StringBuilder();
        StringBuilder signedHeaders = new StringBuilder();
        for (Map.Entry<String, String> entry : signedHeaderMap.entrySet()) {
            canonicalHeaders.append(entry.getKey()).append(':').append(entry.getValue()).append('\n');
            if (!signedHeaders.isEmpty()) {
                signedHeaders.append(';');
            }
            signedHeaders.append(entry.getKey());
        }
        String canonicalRequest = method + "\n"
                + canonicalUri + "\n"
                + canonicalQuery + "\n"
                + canonicalHeaders + "\n"
                + signedHeaders + "\n"
                + payloadSha256;

        String credentialScope = dateStamp + "/" + R2_REGION + "/" + R2_SERVICE + "/aws4_request";
        String stringToSign = "AWS4-HMAC-SHA256\n"
                + amzDate + "\n"
                + credentialScope + "\n"
                + sha256Hex(canonicalRequest);

        byte[] signingKey = deriveSigningKey(secretAccessKey, dateStamp);
        String signature = bytesToHex(hmacSha256(signingKey, stringToSign));

        return "AWS4-HMAC-SHA256 Credential=" + accessKeyId + "/" + credentialScope
                + ", SignedHeaders=" + signedHeaders
                + ", Signature=" + signature;
    }

    private static byte[] deriveSigningKey(String secretAccessKey, String dateStamp) {
        byte[] kSecret = ("AWS4" + secretAccessKey).getBytes(StandardCharsets.UTF_8);
        byte[] kDate = hmacSha256(kSecret, dateStamp);
        byte[] kRegion = hmacSha256(kDate, R2_REGION);
        byte[] kService = hmacSha256(kRegion, R2_SERVICE);
        return hmacSha256(kService, "aws4_request");
    }

    // ------------------------------------------------------------------ XML parsing

    private record ListPage(
            List<R2Object> objects,
            List<String> commonPrefixes,
            boolean truncated,
            String nextToken
    ) {}

    /** Tach danh sach CommonPrefixes tu phan hoi XML ListObjectsV2. */
    public static List<String> parseCommonPrefixes(byte[] xmlBytes) {
        return parseListObjectsXml(xmlBytes).commonPrefixes();
    }

    private static ListPage parseListObjectsXml(byte[] xmlBytes) {
        if (xmlBytes == null || xmlBytes.length == 0) {
            return new ListPage(List.of(), List.of(), false, null);
        }
        try {
            Document doc = secureXmlFactory().newDocumentBuilder().parse(new ByteArrayInputStream(xmlBytes));
            Element root = doc.getDocumentElement();
            List<R2Object> objects = new ArrayList<>();
            NodeList contents = root.getElementsByTagName("Contents");
            for (int i = 0; i < contents.getLength(); i++) {
                Element el = (Element) contents.item(i);
                String key = childText(el, "Key");
                if (!hasText(key)) continue;
                long size = parseLongSafe(childText(el, "Size"));
                String etag = cleanEtag(childText(el, "ETag"));
                String lastMod = childText(el, "LastModified");
                objects.add(new R2Object(key.trim(), size, etag, lastMod));
            }
            List<String> commonPrefixes = new ArrayList<>();
            Set<String> seenPrefixes = new HashSet<>();
            NodeList cpNodes = root.getElementsByTagName("CommonPrefixes");
            for (int i = 0; i < cpNodes.getLength(); i++) {
                Element el = (Element) cpNodes.item(i);
                String cp = childText(el, "Prefix");
                if (hasText(cp) && seenPrefixes.add(cp.trim())) {
                    commonPrefixes.add(cp.trim());
                }
            }
            boolean truncated = "true".equalsIgnoreCase(childText(root, "IsTruncated"));
            String nextToken = childText(root, "NextContinuationToken");
            return new ListPage(objects, List.copyOf(commonPrefixes), truncated, nextToken);
        } catch (Exception ex) {
            throw new IllegalStateException("Phản hồi XML ListObjectsV2 từ R2 không hợp lệ: " + ex.getMessage(), ex);
        }
    }

    private static void ensureNoS3ErrorXml(byte[] xmlBytes, String op) {
        if (xmlBytes == null || xmlBytes.length == 0) {
            return;
        }
        try {
            Document doc = secureXmlFactory().newDocumentBuilder().parse(new ByteArrayInputStream(xmlBytes));
            Element root = doc.getDocumentElement();
            if (root != null && "Error".equals(root.getTagName())) {
                String code = childText(root, "Code");
                String msg = childText(root, "Message");
                throw new IllegalStateException("Cloudflare R2 " + op + " lỗi XML (" + code + "): " + msg);
            }
        } catch (IllegalStateException ex) {
            throw ex;
        } catch (Exception ignored) {
            // Khong phai XML hoac khong co nut Error.
        }
    }

    private static String extractTagText(byte[] xmlBytes, String tagName) {
        if (xmlBytes == null || xmlBytes.length == 0) {
            return "";
        }
        try {
            Document doc = secureXmlFactory().newDocumentBuilder().parse(new ByteArrayInputStream(xmlBytes));
            return childText(doc.getDocumentElement(), tagName);
        } catch (Exception ex) {
            return "";
        }
    }

    private static String childText(Element parent, String tag) {
        NodeList nodes = parent.getElementsByTagName(tag);
        if (nodes.getLength() == 0) return "";
        String txt = nodes.item(0).getTextContent();
        return txt == null ? "" : txt.trim();
    }

    private static DocumentBuilderFactory secureXmlFactory() throws Exception {
        DocumentBuilderFactory dbf = DocumentBuilderFactory.newInstance();
        dbf.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        dbf.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        dbf.setFeature("http://xml.org/sax/features/external-general-entities", false);
        dbf.setFeature("http://xml.org/sax/features/external-parameter-entities", false);
        dbf.setFeature("http://apache.org/xml/features/nonvalidating/load-external-dtd", false);
        dbf.setXIncludeAware(false);
        dbf.setExpandEntityReferences(false);
        try {
            dbf.setAttribute(XMLConstants.ACCESS_EXTERNAL_DTD, "");
            dbf.setAttribute(XMLConstants.ACCESS_EXTERNAL_SCHEMA, "");
        } catch (IllegalArgumentException ignored) {
            // Mot so parser khong ho tro ACCESS_EXTERNAL_*.
        }
        return dbf;
    }

    // ------------------------------------------------------------------ Tien ich & kiem tra dau vao

    private R2Config requireConfigured(R2Config config) {
        R2Config effective = config != null ? config : resolveConfig();
        if (!effective.isConfigured()) {
            throw new IllegalStateException("Chưa cấu hình đầy đủ thông tin kết nối Cloudflare R2.");
        }
        return effective;
    }

    private URI validateEndpoint(String endpoint) {
        if (!hasText(endpoint)) {
            throw new IllegalArgumentException("R2 endpoint không được để trống.");
        }
        if (enforcePublicUrl) {
            return OutboundUrlGuard.requirePublicHttpUrl(endpoint);
        }
        URI uri = URI.create(endpoint.trim());
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if ((!"http".equals(scheme) && !"https".equals(scheme)) || !hasText(uri.getHost())) {
            throw new IllegalArgumentException("R2 endpoint không hợp lệ: " + endpoint);
        }
        return uri;
    }

    static String validateKey(String rawKey) {
        if (!hasText(rawKey)) {
            throw new IllegalArgumentException("Object key R2 không được để trống.");
        }
        String key = rawKey.trim();
        if (key.startsWith("/") || key.contains("\\") || hasControlChars(key)) {
            throw new IllegalArgumentException("Object key R2 chứa ký tự không hợp lệ.");
        }
        String[] parts = key.split("/", -1);
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part) || "..".equals(part)) {
                throw new IllegalArgumentException("Object key R2 không được chứa '..' hoặc phân đoạn rỗng.");
            }
        }
        return key;
    }

    private static String validateOptionalPrefix(String rawPrefix) {
        if (!hasText(rawPrefix)) {
            return "";
        }
        String p = rawPrefix.trim();
        if (p.startsWith("/") || p.contains("\\") || hasControlChars(p)) {
            throw new IllegalArgumentException("Prefix R2 chứa ký tự không hợp lệ.");
        }
        String withoutTrailing = p.endsWith("/") ? p.substring(0, p.length() - 1) : p;
        if (withoutTrailing.isEmpty()) {
            return "";
        }
        String[] parts = withoutTrailing.split("/", -1);
        for (String part : parts) {
            if (part.isEmpty() || ".".equals(part) || "..".equals(part)) {
                throw new IllegalArgumentException("Prefix R2 không được chứa '..' hoặc phân đoạn rỗng.");
            }
        }
        return p;
    }

    private static String cleanSegment(String raw, String fieldName) {
        if (!hasText(raw)) {
            throw new IllegalArgumentException(fieldName + " không được để trống.");
        }
        String trimmed = raw.trim();
        if (".".equals(trimmed) || "..".equals(trimmed) || trimmed.contains("/") || trimmed.contains("\\") || trimmed.contains("..") || hasControlChars(trimmed)) {
            throw new IllegalArgumentException(fieldName + " chứa ký tự không hợp lệ.");
        }
        return trimmed;
    }

    private static boolean hasControlChars(String s) {
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c < 0x20 || c == 0x7F) {
                return true;
            }
        }
        return false;
    }

    private static String bucketCanonicalUri(URI baseUri, String bucket) {
        String basePath = stripTrailingSlashes(baseUri.getRawPath());
        return (basePath.isEmpty() ? "" : basePath) + "/" + awsUriEncode(bucket, true);
    }

    private static String objectCanonicalUri(URI baseUri, String bucket, String cleanKey) {
        return bucketCanonicalUri(baseUri, bucket) + "/" + awsUriEncode(cleanKey, false);
    }

    private static URI objectTargetUri(R2Config config, String cleanKey, String canonicalQuery) {
        String base = config.endpoint() + "/" + awsUriEncode(config.bucket(), true) + "/" + awsUriEncode(cleanKey, false);
        return hasText(canonicalQuery) ? URI.create(base + "?" + canonicalQuery) : URI.create(base);
    }

    private static String buildCanonicalQuery(Map<String, String> params) {
        TreeMap<String, String> encoded = new TreeMap<>();
        for (Map.Entry<String, String> entry : params.entrySet()) {
            encoded.put(awsUriEncode(entry.getKey(), true), awsUriEncode(entry.getValue() == null ? "" : entry.getValue(), true));
        }
        StringBuilder sb = new StringBuilder();
        for (Map.Entry<String, String> entry : encoded.entrySet()) {
            if (!sb.isEmpty()) {
                sb.append('&');
            }
            sb.append(entry.getKey()).append('=').append(entry.getValue());
        }
        return sb.toString();
    }

    private static String canonicalHostHeader(URI uri) {
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        int port = uri.getPort();
        String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
        if (port <= 0 || ("http".equals(scheme) && port == 80) || ("https".equals(scheme) && port == 443)) {
            return host;
        }
        return host + ":" + port;
    }

    private static String awsUriEncode(String value, boolean encodeSlash) {
        byte[] bytes = value.getBytes(StandardCharsets.UTF_8);
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            int c = b & 0xFF;
            if ((c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9')
                    || c == '_' || c == '-' || c == '~' || c == '.') {
                out.append((char) c);
            } else if (c == '/' && !encodeSlash) {
                out.append('/');
            } else {
                out.append('%')
                        .append(Character.toUpperCase(Character.forDigit((c >> 4) & 0xF, 16)))
                        .append(Character.toUpperCase(Character.forDigit(c & 0xF, 16)));
            }
        }
        return out.toString();
    }

    private static byte[] readBodyLimited(HttpResponse<InputStream> resp, int maxBytes, String op) {
        try (InputStream in = resp.body()) {
            if (in == null) {
                return new byte[0];
            }
            byte[] bytes = in.readNBytes(maxBytes + 1);
            if (bytes.length > maxBytes) {
                throw new IllegalStateException("Phản hồi R2 " + op + " vượt quá giới hạn " + maxBytes + " bytes.");
            }
            return bytes;
        } catch (IOException ex) {
            throw new IllegalStateException("Lỗi đọc phản hồi R2 " + op + ": " + ex.getMessage(), ex);
        }
    }

    private static void closeQuietly(InputStream in) {
        if (in != null) {
            try {
                in.close();
            } catch (IOException ignored) {
            }
        }
    }

    private static byte[] hmacSha256(byte[] key, String data) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(key, "HmacSHA256"));
            return mac.doFinal(data.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ex) {
            throw new IllegalStateException("Lỗi HMAC-SHA256: " + ex.getMessage(), ex);
        }
    }

    private static String sha256Hex(String data) {
        return sha256Hex(data.getBytes(StandardCharsets.UTF_8));
    }

    private static String sha256Hex(byte[] data) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            return bytesToHex(md.digest(data));
        } catch (Exception ex) {
            throw new IllegalStateException("Lỗi SHA-256: " + ex.getMessage(), ex);
        }
    }

    private static String sha256FileHex(Path path) throws IOException {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] buf = new byte[65_536];
            try (InputStream in = Files.newInputStream(path)) {
                int read;
                while ((read = in.read(buf)) != -1) {
                    md.update(buf, 0, read);
                }
            }
            return bytesToHex(md.digest());
        } catch (IOException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new IllegalStateException("Lỗi SHA-256 tệp: " + ex.getMessage(), ex);
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(Character.forDigit((b >> 4) & 0xF, 16));
            sb.append(Character.forDigit(b & 0xF, 16));
        }
        return sb.toString();
    }

    private static String cleanEtag(String raw) {
        if (!hasText(raw)) return "";
        String t = raw.trim();
        if (t.startsWith("\"") && t.endsWith("\"") && t.length() >= 2) {
            t = t.substring(1, t.length() - 1);
        }
        return t;
    }

    private static String escapeXml(String value) {
        return value.replace("&", "&amp;")
                .replace("<", "&lt;")
                .replace(">", "&gt;")
                .replace("\"", "&quot;")
                .replace("'", "&apos;");
    }

    private static long parseLongSafe(String raw) {
        if (!hasText(raw)) return 0L;
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException ex) {
            return 0L;
        }
    }

    private static HttpClient defaultHttpClient() {
        return HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(10))
                .build();
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static String trimOrEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static String firstNonBlank(String... candidates) {
        for (String c : candidates) {
            if (hasText(c)) return c.trim();
        }
        return "";
    }

    private static String stripTrailingSlashes(String value) {
        if (value == null) return "";
        String out = value;
        while (out.endsWith("/")) {
            out = out.substring(0, out.length() - 1);
        }
        return out;
    }

    private static String stripBoundarySlashes(String value) {
        String out = value.trim();
        while (out.startsWith("/")) {
            out = out.substring(1);
        }
        while (out.endsWith("/")) {
            out = out.substring(0, out.length() - 1);
        }
        return out;
    }
}
