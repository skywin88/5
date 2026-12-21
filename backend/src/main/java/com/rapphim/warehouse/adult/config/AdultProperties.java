package com.rapphim.warehouse.adult.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

/**
 * Cau hinh ha tang cho phan he Phim 18+ (/phim18), doc tu tien to {@code rapphim.adult}.
 * Mac dinh {@code infraEnabled=false} de site chinh JSON/Caffeine khong doi PostgreSQL hay Redis.
 */
@ConfigurationProperties(prefix = "rapphim.adult")
public record AdultProperties(
        boolean infraEnabled,
        String gateSecret,
        String kycEncryptionKey,
        String workerSharedSecret,
        String neutralExitUrl,
        Postgres postgres,
        Redis redis,
        R2 r2
) {

    @ConstructorBinding
    public AdultProperties {
        gateSecret = trimOrEmpty(gateSecret);
        kycEncryptionKey = trimOrEmpty(kycEncryptionKey);
        workerSharedSecret = trimOrEmpty(workerSharedSecret);
        neutralExitUrl = hasText(neutralExitUrl) ? neutralExitUrl.trim() : "/phimhay";
        postgres = postgres == null ? Postgres.defaults() : postgres;
        redis = redis == null ? Redis.defaults() : redis;
        r2 = r2 == null ? R2.defaults() : r2;
    }

    public static AdultProperties defaults() {
        return new AdultProperties(false, "", "", "", "/phimhay",
                Postgres.defaults(), Redis.defaults(), R2.defaults());
    }

    public record Postgres(
            String url,
            String username,
            String password,
            int maxPoolSize
    ) {
        @ConstructorBinding
        public Postgres {
            url = hasText(url) ? url.trim() : "jdbc:postgresql://localhost:5432/rapphim_adult";
            username = hasText(username) ? username.trim() : "rapphim";
            password = password == null ? "" : password;
            maxPoolSize = maxPoolSize <= 0 ? 10 : Math.max(2, Math.min(20, maxPoolSize));
        }

        public static Postgres defaults() {
            return new Postgres("jdbc:postgresql://localhost:5432/rapphim_adult", "rapphim", "", 10);
        }
    }

    public record Redis(
            String host,
            int port,
            String password
    ) {
        @ConstructorBinding
        public Redis {
            host = hasText(host) ? host.trim() : "localhost";
            port = port <= 0 ? 6379 : port;
            password = password == null ? "" : password;
        }

        public static Redis defaults() {
            return new Redis("localhost", 6379, "");
        }
    }

    public record R2(
            String endpoint,
            String bucket,
            String publicDomain,
            String accessKeyId,
            String secretAccessKey,
            String privatePrefix,
            String kycPrefix,
            String publicPrefix,
            String hlsSegmentExt,
            int hlsSegmentSeconds,
            int hlsTargetHeight
    ) {
        @ConstructorBinding
        public R2 {
            endpoint = stripTrailingSlashes(trimOrEmpty(endpoint));
            bucket = hasText(bucket) ? bucket.trim() : "helloworld";
            publicDomain = stripTrailingSlashes(trimOrEmpty(publicDomain));
            accessKeyId = trimOrEmpty(accessKeyId);
            secretAccessKey = trimOrEmpty(secretAccessKey);
            privatePrefix = stripBoundarySlashes(hasText(privatePrefix) ? privatePrefix : "adult-private");
            kycPrefix = stripBoundarySlashes(hasText(kycPrefix) ? kycPrefix : "adult-kyc");
            publicPrefix = stripBoundarySlashes(hasText(publicPrefix) ? publicPrefix : "adult-public");
            hlsSegmentExt = hasText(hlsSegmentExt) ? hlsSegmentExt.trim() : "jpg";
            hlsSegmentSeconds = hlsSegmentSeconds <= 0 ? 2 : Math.max(2, Math.min(6, hlsSegmentSeconds));
            hlsTargetHeight = hlsTargetHeight <= 0 ? 1080 : hlsTargetHeight;
        }

        public static R2 defaults() {
            return new R2("", "helloworld", "", "", "",
                    "adult-private", "adult-kyc", "adult-public", "jpg", 2, 1080);
        }
    }

    private static boolean hasText(String value) {
        return value != null && !value.isBlank();
    }

    private static String trimOrEmpty(String value) {
        return value == null ? "" : value.trim();
    }

    private static String stripTrailingSlashes(String value) {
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
