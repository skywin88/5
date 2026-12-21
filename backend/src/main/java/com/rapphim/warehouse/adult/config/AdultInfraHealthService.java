package com.rapphim.warehouse.adult.config;

import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.data.redis.connection.RedisConnectionCommands;
import org.springframework.data.redis.core.RedisCallback;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Service;

import javax.sql.DataSource;
import java.sql.Connection;

/**
 * Kiem tra suc khoe ha tang cho phan he Phim 18+ (/phim18) ma khong nem loi khi {@code infra-enabled=false}.
 */
@Service
public class AdultInfraHealthService {

    private final AdultProperties properties;
    private final ObjectProvider<DataSource> dataSourceProvider;
    private final ObjectProvider<StringRedisTemplate> redisProvider;
    private final ObjectProvider<R2S3Client> r2ClientProvider;

    public AdultInfraHealthService(
            AdultProperties properties,
            @Qualifier("adultDataSource") ObjectProvider<DataSource> dataSourceProvider,
            @Qualifier("adultStringRedisTemplate") ObjectProvider<StringRedisTemplate> redisProvider,
            ObjectProvider<R2S3Client> r2ClientProvider
    ) {
        this.properties = properties;
        this.dataSourceProvider = dataSourceProvider;
        this.redisProvider = redisProvider;
        this.r2ClientProvider = r2ClientProvider;
    }

    public record AdultInfraHealth(
            boolean infraEnabled,
            boolean postgresConnected,
            boolean redisConnected,
            boolean r2Configured,
            String bucket,
            long postgresLatencyMs,
            long redisLatencyMs,
            String status
    ) {
        public AdultInfraHealth(
                boolean infraEnabled,
                boolean postgresConnected,
                boolean redisConnected,
                boolean r2Configured,
                String bucket
        ) {
            this(infraEnabled, postgresConnected, redisConnected, r2Configured, bucket,
                    -1L, -1L, !infraEnabled ? "disabled" : ((postgresConnected && redisConnected) ? "ok" : "degraded"));
        }
    }

    public AdultInfraHealth health() {
        boolean infraEnabled = properties.infraEnabled();
        long pgStart = System.nanoTime();
        boolean postgresConnected = infraEnabled && checkPostgres();
        long postgresLatencyMs = infraEnabled ? Math.max(0L, (System.nanoTime() - pgStart) / 1_000_000L) : -1L;

        long redisStart = System.nanoTime();
        boolean redisConnected = infraEnabled && checkRedis();
        long redisLatencyMs = infraEnabled ? Math.max(0L, (System.nanoTime() - redisStart) / 1_000_000L) : -1L;

        R2S3Client r2Client = r2ClientProvider != null ? r2ClientProvider.getIfAvailable() : null;
        R2Config r2Config = r2Client != null ? r2Client.resolveConfig() : null;
        boolean r2Configured = r2Config != null && r2Config.isConfigured();
        String bucket = (r2Config != null && !r2Config.bucket().isBlank())
                ? r2Config.bucket()
                : properties.r2().bucket();

        String status = !infraEnabled
                ? "disabled"
                : ((postgresConnected && redisConnected) ? "ok" : "degraded");

        return new AdultInfraHealth(
                infraEnabled,
                postgresConnected,
                redisConnected,
                r2Configured,
                bucket,
                postgresLatencyMs,
                redisLatencyMs,
                status
        );
    }

    private boolean checkPostgres() {
        DataSource ds = dataSourceProvider != null ? dataSourceProvider.getIfAvailable() : null;
        if (ds == null) {
            return false;
        }
        try (Connection conn = ds.getConnection()) {
            return conn.isValid(2);
        } catch (Exception ex) {
            return false;
        }
    }

    private boolean checkRedis() {
        StringRedisTemplate redis = redisProvider != null ? redisProvider.getIfAvailable() : null;
        if (redis == null) {
            return false;
        }
        try {
            String pong = redis.execute((RedisCallback<String>) RedisConnectionCommands::ping);
            return "PONG".equalsIgnoreCase(pong);
        } catch (Exception ex) {
            return false;
        }
    }
}
