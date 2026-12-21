package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.CompletedPart;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2DirectoryListing;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Object;
import com.rapphim.warehouse.adult.storage.R2S3ClientTestAccess;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.config.ZCloudProperties;
import com.rapphim.warehouse.service.SettingsService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Arrays;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu R2S3Client voi HttpServer gia lap: ListObjectsV2, Put/Get/Copy/Delete,
 * Multipart + Presigned URL, fallback cau hinh SettingsService, SSRF guard va ma hoa KYC AES-256-GCM.
 */
class R2S3ClientTest {

    @TempDir
    Path tempDir;

    @Test
    void s3OperationsAndMultipartAndPresignRoundtrip() throws Exception {
        Map<String, StoredObject> store = new ConcurrentHashMap<>();
        Map<String, String> multipartUploads = new ConcurrentHashMap<>();
        AtomicInteger uploadSeq = new AtomicInteger(1);

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/helloworld", exchange -> {
            String method = exchange.getRequestMethod();
            String path = exchange.getRequestURI().getPath();
            String query = exchange.getRequestURI().getRawQuery();
            String auth = exchange.getRequestHeaders().getFirst("Authorization");

            boolean hasSigQuery = query != null && query.contains("X-Amz-Algorithm=AWS4-HMAC-SHA256")
                    && query.contains("X-Amz-Signature=");
            boolean hasSigHeader = auth != null && auth.startsWith("AWS4-HMAC-SHA256 Credential=ak_test/");
            if (!hasSigQuery && !hasSigHeader) {
                send(exchange, 403, "application/xml", "<Error><Code>AccessDenied</Code></Error>".getBytes(StandardCharsets.UTF_8), Map.of());
                return;
            }

            if ("GET".equals(method) && "/helloworld".equals(path) && query != null && query.contains("list-type=2")) {
                String reqPrefix = extractQueryParam(query, "prefix");
                String delimiter = extractQueryParam(query, "delimiter");
                List<String> keys = store.keySet().stream()
                        .filter(k -> reqPrefix.isEmpty() || k.startsWith(reqPrefix))
                        .sorted()
                        .toList();
                if ("/".equals(delimiter)) {
                    java.util.LinkedHashSet<String> cpSet = new java.util.LinkedHashSet<>();
                    List<String> directKeys = new java.util.ArrayList<>();
                    for (String k : keys) {
                        String rest = k.substring(reqPrefix.length());
                        int slash = rest.indexOf('/');
                        if (slash >= 0) {
                            cpSet.add(reqPrefix + rest.substring(0, slash + 1));
                        } else {
                            directKeys.add(k);
                        }
                    }
                    List<String> cpList = List.copyOf(cpSet);
                    boolean page2 = query.contains("continuation-token=cp-2");
                    StringBuilder xml = new StringBuilder("<ListBucketResult><Prefix>")
                            .append(reqPrefix).append("</Prefix>");
                    if (!page2 && cpList.size() > 1) {
                        xml.append("<IsTruncated>true</IsTruncated><NextContinuationToken>cp-2</NextContinuationToken>");
                        for (String dk : directKeys) {
                            appendObjectXml(xml, dk, store.get(dk));
                        }
                        xml.append("<CommonPrefixes><Prefix>").append(cpList.get(0)).append("</Prefix></CommonPrefixes>");
                    } else {
                        xml.append("<IsTruncated>false</IsTruncated>");
                        if (!page2) {
                            for (String dk : directKeys) {
                                appendObjectXml(xml, dk, store.get(dk));
                            }
                        }
                        int start = page2 ? 1 : 0;
                        for (int i = start; i < cpList.size(); i++) {
                            xml.append("<CommonPrefixes><Prefix>").append(cpList.get(i)).append("</Prefix></CommonPrefixes>");
                        }
                    }
                    xml.append("</ListBucketResult>");
                    send(exchange, 200, "application/xml", xml.toString().getBytes(StandardCharsets.UTF_8), Map.of());
                    return;
                }
                boolean page2 = query.contains("continuation-token=tok-2");
                StringBuilder xml = new StringBuilder("<ListBucketResult>");
                if (!page2 && keys.size() > 1) {
                    xml.append("<IsTruncated>true</IsTruncated><NextContinuationToken>tok-2</NextContinuationToken>");
                    appendObjectXml(xml, keys.get(0), store.get(keys.get(0)));
                } else {
                    xml.append("<IsTruncated>false</IsTruncated>");
                    int start = page2 ? 1 : 0;
                    for (int i = start; i < keys.size(); i++) {
                        appendObjectXml(xml, keys.get(i), store.get(keys.get(i)));
                    }
                }
                xml.append("</ListBucketResult>");
                send(exchange, 200, "application/xml", xml.toString().getBytes(StandardCharsets.UTF_8), Map.of());
                return;
            }

            String key = path.startsWith("/helloworld/") ? path.substring("/helloworld/".length()) : "";
            if (key.isEmpty()) {
                send(exchange, 400, "text/plain", new byte[0], Map.of());
                return;
            }

            if ("POST".equals(method) && query != null && query.startsWith("uploads")) {
                String uploadId = "up-" + uploadSeq.getAndIncrement();
                multipartUploads.put(uploadId, key);
                String xml = "<InitiateMultipartUploadResult><UploadId>" + uploadId + "</UploadId></InitiateMultipartUploadResult>";
                send(exchange, 200, "application/xml", xml.getBytes(StandardCharsets.UTF_8), Map.of());
                return;
            }

            if ("POST".equals(method) && query != null && query.contains("uploadId=")) {
                byte[] body = exchange.getRequestBody().readAllBytes();
                String bodyStr = new String(body, StandardCharsets.UTF_8);
                assertTrue(bodyStr.contains("<CompleteMultipartUpload>"));
                assertTrue(bodyStr.contains("<PartNumber>1</PartNumber>"));
                store.put(key, new StoredObject("video/mp4", "final-video-bytes".getBytes(StandardCharsets.UTF_8), "etag-complete"));
                String xml = "<CompleteMultipartUploadResult><ETag>\"etag-complete\"</ETag></CompleteMultipartUploadResult>";
                send(exchange, 200, "application/xml", xml.getBytes(StandardCharsets.UTF_8), Map.of("ETag", "\"etag-complete\""));
                return;
            }

            if ("PUT".equals(method) && query != null && query.contains("partNumber=")) {
                byte[] partData = exchange.getRequestBody().readAllBytes();
                assertTrue(partData.length > 0);
                send(exchange, 200, "text/plain", new byte[0], Map.of("ETag", "\"part-etag-1\""));
                return;
            }

            if ("DELETE".equals(method) && query != null && query.contains("uploadId=")) {
                String uid = query.substring(query.indexOf("uploadId=") + "uploadId=".length());
                multipartUploads.remove(uid);
                send(exchange, 204, "text/plain", new byte[0], Map.of());
                return;
            }

            if ("PUT".equals(method)) {
                String copySource = exchange.getRequestHeaders().getFirst("x-amz-copy-source");
                if (copySource != null) {
                    String srcKey = copySource.startsWith("/helloworld/") ? copySource.substring("/helloworld/".length()) : copySource;
                    StoredObject src = store.get(srcKey);
                    if (src == null) {
                        send(exchange, 404, "text/plain", new byte[0], Map.of());
                        return;
                    }
                    String ct = exchange.getRequestHeaders().getFirst("Content-Type");
                    store.put(key, new StoredObject(ct != null ? ct : src.contentType(), src.data(), "etag-copied"));
                    String xml = "<CopyObjectResult><ETag>\"etag-copied\"</ETag></CopyObjectResult>";
                    send(exchange, 200, "application/xml", xml.getBytes(StandardCharsets.UTF_8), Map.of("ETag", "\"etag-copied\""));
                    return;
                }
                byte[] data = exchange.getRequestBody().readAllBytes();
                String ct = exchange.getRequestHeaders().getFirst("Content-Type");
                store.put(key, new StoredObject(ct, data, "etag-" + data.length));
                send(exchange, 200, "text/plain", new byte[0], Map.of("ETag", "\"etag-" + data.length + "\""));
                return;
            }

            if ("GET".equals(method)) {
                StoredObject obj = store.get(key);
                if (obj == null) {
                    send(exchange, 404, "text/plain", new byte[0], Map.of());
                    return;
                }
                send(exchange, 200, obj.contentType(), obj.data(), Map.of("ETag", "\"" + obj.etag() + "\""));
                return;
            }

            if ("DELETE".equals(method)) {
                store.remove(key);
                send(exchange, 204, "text/plain", new byte[0], Map.of());
                return;
            }

            send(exchange, 405, "text/plain", new byte[0], Map.of());
        });
        server.start();

        try {
            String endpoint = "http://127.0.0.1:" + server.getAddress().getPort();
            R2Config cfg = new R2Config(endpoint, "helloworld", "ak_test", "sk_test",
                    "https://cdn.example.com", "adult-private", "adult-kyc", "adult-public");
            R2S3Client client = R2S3ClientTestAccess.forMockServer(HttpClient.newHttpClient());

            // 1. putObject + getObjectBytes + copyObject
            String segKey = R2S3Client.privateHlsPrefix("movies", "clip-1", "tok123") + "seg_00001.jpg";
            String pubKey = R2S3Client.publicHlsPrefix("movies", "clip-1") + "seg_00001.jpg";
            byte[] segmentBytes = "ts-packet-data".getBytes(StandardCharsets.UTF_8);

            assertEquals("etag-" + segmentBytes.length, client.putObject(cfg, segKey, "video/mp2t", segmentBytes));
            assertArrayEquals(segmentBytes, client.getObjectBytes(cfg, segKey, 1024));

            String copyEtag = client.copyObject(cfg, segKey, pubKey, "video/mp2t");
            assertEquals("etag-copied", copyEtag);
            assertEquals("video/mp2t", store.get(pubKey).contentType());

            // 2. listObjectsV2 + listCommonPrefixes + listObjectsAtLevel voi phan trang
            List<R2Object> listed = client.listObjectsV2(cfg, "adult-");
            assertEquals(2, listed.size());
            assertTrue(listed.stream().anyMatch(o -> o.key().equals(segKey)));
            assertTrue(listed.stream().anyMatch(o -> o.key().equals(pubKey)));

            client.putObject(cfg, "Hentai/slug-a/movie.json", "application/json", "{}".getBytes(StandardCharsets.UTF_8));
            client.putObject(cfg, "Hentai/slug-a/tap-01/seg_000.jpg", "video/mp2t", segmentBytes);
            client.putObject(cfg, "Hentai/slug-b/full/seg_000.jpg", "video/mp2t", segmentBytes);

            List<String> topSlugs = client.listCommonPrefixes(cfg, "Hentai/");
            assertEquals(List.of("Hentai/slug-a/", "Hentai/slug-b/"), topSlugs);

            R2DirectoryListing slugALevel = client.listObjectsAtLevel(cfg, "Hentai/slug-a/");
            assertEquals(1, slugALevel.objects().size());
            assertEquals("Hentai/slug-a/movie.json", slugALevel.objects().get(0).key());
            assertEquals(List.of("Hentai/slug-a/tap-01/"), slugALevel.commonPrefixes());

            client.deletePrefix(cfg, "Hentai/");

            // 3. putObjectFromFile + downloadObjectToFile
            Path srcFile = tempDir.resolve("upload.bin");
            Files.writeString(srcFile, "hello-file-r2");
            String rawKey = R2S3Client.rawKey("reels", "clip-2", "tok999", "source.mp4");
            client.putObjectFromFile(cfg, rawKey, "video/mp4", srcFile);

            Path dlFile = tempDir.resolve("nested/downloaded.bin");
            long dlSize = client.downloadObjectToFile(cfg, rawKey, dlFile);
            assertEquals("hello-file-r2".length(), dlSize);
            assertEquals("hello-file-r2", Files.readString(dlFile));

            // 4. Multipart upload + presignUploadPart + completeMultipartUpload + presignGetObject
            String uploadId = client.createMultipartUpload(cfg, rawKey, "video/mp4");
            assertEquals("up-1", uploadId);
            String presignedPut = client.presignUploadPart(cfg, rawKey, uploadId, 1, 300);
            assertTrue(presignedPut.contains("partNumber=1"));
            assertTrue(presignedPut.contains("uploadId=up-1"));
            assertTrue(presignedPut.contains("X-Amz-Signature="));

            HttpResponse<String> putPartResp = HttpClient.newHttpClient().send(
                    HttpRequest.newBuilder(URI.create(presignedPut))
                            .PUT(HttpRequest.BodyPublishers.ofString("part-1-payload"))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertEquals(200, putPartResp.statusCode());

            String completeEtag = client.completeMultipartUpload(cfg, rawKey, uploadId, List.of(new CompletedPart(1, "part-etag-1")));
            assertEquals("etag-complete", completeEtag);

            String presignedGet = client.presignGetObject(cfg, rawKey, 120);
            HttpResponse<String> getResp = HttpClient.newHttpClient().send(
                    HttpRequest.newBuilder(URI.create(presignedGet)).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertEquals(200, getResp.statusCode());
            assertEquals("final-video-bytes", getResp.body());

            // 5. abortMultipartUpload + deleteObject + deletePrefix
            String upload2 = client.createMultipartUpload(cfg, rawKey, "video/mp4");
            client.abortMultipartUpload(cfg, rawKey, upload2);
            assertFalse(multipartUploads.containsKey(upload2));

            client.deleteObject(cfg, rawKey);
            assertNull(store.get(rawKey));

            int deletedCount = client.deletePrefix(cfg, "adult-");
            assertEquals(2, deletedCount);
            assertTrue(store.isEmpty());
        } finally {
            server.stop(0);
        }
    }

    @Test
    void keyValidationKycEncryptionSsrfAndSettingsFallback() throws Exception {
        // Key helpers & rejection of path traversal / control chars
        assertEquals("adult-private/raw/reels/slug-1_tok1/source.mp4",
                R2S3Client.rawKey("reels", "slug-1", "tok1", "source.mp4"));
        assertEquals("adult-private/hls/movies/slug-2_tok2/",
                R2S3Client.privateHlsPrefix("movies", "slug-2", "tok2"));
        assertEquals("adult-public/hentai/slug-3/",
                R2S3Client.publicHlsPrefix("hentai", "slug-3"));
        assertEquals("adult-kyc/user-1/doc-1.enc",
                R2S3Client.kycKey("user-1", "doc-1"));

        assertThrows(IllegalArgumentException.class, () -> R2S3Client.rawKey("reels", "../bad", "t", "f.mp4"));
        assertThrows(IllegalArgumentException.class, () -> R2S3Client.kycKey("u\\1", "doc"));
        assertThrows(IllegalArgumentException.class, () -> R2S3Client.publicHlsPrefix("movies", "bad\u0000slug"));

        // KYC AES-256-GCM encryption/decryption + tu choi khoa yeu < 32 ky tu
        String validSecret = "kyc-super-secret-at-least-32-chars!";
        String wrongSecret = "wrong-secret-must-also-be-32-chars!!";
        byte[] plain = "cccd-front-image-bytes".getBytes(StandardCharsets.UTF_8);
        byte[] enc1 = R2S3Client.encryptKycBytes(plain, validSecret);
        byte[] enc2 = R2S3Client.encryptKycBytes(plain, validSecret);
        assertFalse(Arrays.equals(enc1, enc2)); // Random 12-byte IV
        assertArrayEquals(plain, R2S3Client.decryptKycBytes(enc1, validSecret));
        assertArrayEquals(plain, R2S3Client.decryptKycBytes(enc2, validSecret));
        assertThrows(IllegalStateException.class, () -> R2S3Client.decryptKycBytes(enc1, wrongSecret));
        assertThrows(IllegalArgumentException.class, () -> R2S3Client.encryptKycBytes(plain, "too-short-secret"));

        // S3 HTTP 200 <Error> XML payload bi tu choi o CopyObject
        HttpServer errorServer = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        errorServer.createContext("/", exchange -> send(
                exchange,
                200,
                "application/xml",
                "<Error><Code>InternalError</Code><Message>Simulated S3 error</Message></Error>".getBytes(StandardCharsets.UTF_8),
                Map.of()
        ));
        errorServer.start();
        try {
            R2S3Client mockClient = R2S3ClientTestAccess.forMockServer(HttpClient.newHttpClient());
            R2Config errCfg = new R2Config("http://127.0.0.1:" + errorServer.getAddress().getPort(),
                    "helloworld", "ak", "sk", "", null, null, null);
            assertThrows(IllegalStateException.class,
                    () -> mockClient.copyObject(errCfg, "adult-private/a.jpg", "adult-public/a.jpg", "video/mp2t"));
        } finally {
            errorServer.stop(0);
        }

        // SSRF check rejects localhost when enforcePublicUrl=true
        R2S3Client strictClient = new R2S3Client(AdultProperties.defaults(), null);
        R2Config localCfg = new R2Config("http://127.0.0.1:9000", "helloworld", "ak", "sk", "", null, null, null);
        assertThrows(IllegalArgumentException.class, () -> strictClient.listObjectsV2(localCfg, "adult-"));

        // Fallback to SettingsService when AdultProperties R2 is blank
        AdminProperties adminProps = new AdminProperties(null, tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
        SettingsService settings = new SettingsService(
                adminProps,
                new ZCloudProperties("http://192.168.100.169:8080", "", "", "", Duration.ofHours(6), 1000),
                new TmdbProperties("https://api.themoviedb.org/3", "https://image.tmdb.org/t/p", "vi-VN", "", ""),
                new ObjectMapper(),
                "", "", "", "", "", "",
                "https://xapi.meophim.net", "https://api.meophim.net", "meophim.net", "",
                "https://r2-fallback.example.com", "fallback-bucket", "ak_fb", "sk_fb"
        );
        R2S3Client withFallback = new R2S3Client(AdultProperties.defaults(), new SimpleProvider<>(() -> settings));
        R2Config resolved = withFallback.resolveConfig();
        assertTrue(resolved.isConfigured());
        assertEquals("https://r2-fallback.example.com", resolved.endpoint());
        assertEquals("fallback-bucket", resolved.bucket());
        assertEquals("ak_fb", resolved.accessKeyId());
        assertEquals("sk_fb", resolved.secretAccessKey());
        assertEquals("https://api.meophim.net", resolved.publicDomain());
    }

    @Test
    void parseCommonPrefixesIgnoresTopLevelPrefixAndExtractsFolders() {
        String xml = """
                <ListBucketResult>
                  <Name>helloworld</Name>
                  <Prefix>Hentai/</Prefix>
                  <Delimiter>/</Delimiter>
                  <IsTruncated>false</IsTruncated>
                  <CommonPrefixes><Prefix>Hentai/bo-1/</Prefix></CommonPrefixes>
                  <CommonPrefixes><Prefix>Hentai/bo-2/</Prefix></CommonPrefixes>
                  <CommonPrefixes><Prefix>Hentai/bo-1/</Prefix></CommonPrefixes>
                </ListBucketResult>
                """;
        List<String> prefixes = R2S3Client.parseCommonPrefixes(xml.getBytes(StandardCharsets.UTF_8));
        assertEquals(List.of("Hentai/bo-1/", "Hentai/bo-2/"), prefixes);
    }

    private static String extractQueryParam(String query, String name) {
        if (query == null) return "";
        for (String pair : query.split("&")) {
            int eq = pair.indexOf('=');
            if (eq > 0 && pair.substring(0, eq).equals(name)) {
                return java.net.URLDecoder.decode(pair.substring(eq + 1), StandardCharsets.UTF_8);
            }
        }
        return "";
    }

    private static void appendObjectXml(StringBuilder xml, String key, StoredObject obj) {
        xml.append("<Contents>")
                .append("<Key>").append(key).append("</Key>")
                .append("<Size>").append(obj.data().length).append("</Size>")
                .append("<ETag>\"").append(obj.etag()).append("\"</ETag>")
                .append("<LastModified>2026-12-17T00:00:00Z</LastModified>")
                .append("</Contents>");
    }

    private static void send(HttpExchange exchange, int status, String contentType, byte[] body, Map<String, String> headers) throws IOException {
        if (contentType != null) {
            exchange.getResponseHeaders().set("Content-Type", contentType);
        }
        headers.forEach((k, v) -> exchange.getResponseHeaders().set(k, v));
        exchange.sendResponseHeaders(status, body.length == 0 && status == 204 ? -1 : body.length);
        if (body.length > 0) {
            exchange.getResponseBody().write(body);
        }
        exchange.close();
    }

    private record StoredObject(String contentType, byte[] data, String etag) {}

    private static final class SimpleProvider<T> implements ObjectProvider<T> {
        private final java.util.function.Supplier<T> supplier;

        SimpleProvider(java.util.function.Supplier<T> supplier) {
            this.supplier = supplier;
        }

        @Override public T getObject() { return supplier.get(); }
        @Override public T getObject(Object... args) { return supplier.get(); }
        @Override public T getIfAvailable() { return supplier.get(); }
        @Override public T getIfUnique() { return supplier.get(); }
    }
}
