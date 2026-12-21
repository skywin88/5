package com.rapphim.warehouse.config;

import org.springframework.boot.context.properties.ConfigurationProperties;
import org.springframework.boot.context.properties.bind.ConstructorBinding;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;

/**
 * Cau hinh trang quan tri, doc tu tien to {@code rapphim.admin}.
 *
 * <p>Khoa quan tri <b>khong duoc dat cung trong ma nguon</b>. Dat qua bien moi truong
 * {@code RAPPHIM_ADMIN_TOKEN}. Chua dat thi cac endpoint sua doi tra ve 503 va trang
 * quan tri chi xem duoc - an toan hon la de mo cho ai cung sua duoc nguon phim.</p>
 *
 * @param token          khoa goi cac endpoint sua doi
 * @param sourcesFile    noi luu danh sach nguon tu them
 * @param connectTimeout thoi gian cho ket noi toi nguon tu them
 * @param readTimeout    thoi gian cho du lieu tu nguon tu them
 */
@ConfigurationProperties(prefix = "rapphim.admin")
public record AdminProperties(
        String token,
        String sourcesFile,
        Duration connectTimeout,
        Duration readTimeout,
        String bootstrapUsername,
        String bootstrapPassword
) {

    @ConstructorBinding
    public AdminProperties {
        token = (token == null || token.isBlank()) ? null : token;
        sourcesFile = (sourcesFile == null || sourcesFile.isBlank())
                ? "data/custom-sources.json"
                : sourcesFile;
        connectTimeout = connectTimeout == null ? Duration.ofSeconds(5) : connectTimeout;
        readTimeout = readTimeout == null ? Duration.ofSeconds(20) : readTimeout;
        bootstrapUsername = (bootstrapUsername == null || bootstrapUsername.isBlank()) ? null : bootstrapUsername.trim();
        bootstrapPassword = (bootstrapPassword == null || bootstrapPassword.isBlank()) ? null : bootstrapPassword.trim();
    }

    /** Ham dung tuong thich nguoc 4 tham so cho test va caller cu. */
    public AdminProperties(String token, String sourcesFile, Duration connectTimeout, Duration readTimeout) {
        this(token, sourcesFile, connectTimeout, readTimeout, null, null);
    }

    /** Da dat khoa quan tri chua. */
    public boolean isConfigured() {
        return token != null;
    }

    /** Da cau hinh tai khoan khoi tao qua bien moi truong chua. */
    public boolean hasBootstrapCredentials() {
        return bootstrapUsername != null && bootstrapUsername.length() >= 3
                && bootstrapPassword != null && bootstrapPassword.length() >= 8;
    }

    /** So sanh khoa gui len voi khoa da cau hinh theo thoi gian hang so. */
    public boolean matches(String candidate) {
        if (token == null || candidate == null) {
            return false;
        }
        return MessageDigest.isEqual(
                token.getBytes(StandardCharsets.UTF_8),
                candidate.getBytes(StandardCharsets.UTF_8)
        );
    }
}
