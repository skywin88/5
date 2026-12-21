package com.rapphim.warehouse.adult.config;

import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import io.lettuce.core.ClientOptions;
import io.lettuce.core.SocketOptions;
import org.flywaydb.core.Flyway;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.data.redis.connection.RedisConnectionFactory;
import org.springframework.data.redis.connection.RedisPassword;
import org.springframework.data.redis.connection.RedisStandaloneConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceClientConfiguration;
import org.springframework.data.redis.connection.lettuce.LettuceConnectionFactory;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.datasource.DataSourceTransactionManager;
import org.springframework.transaction.PlatformTransactionManager;

import javax.sql.DataSource;
import java.time.Duration;

/**
 * Ha tang PostgreSQL + Flyway + Redis cho phan he Phim 18+.
 * Chi kich hoat khi {@code rapphim.adult.infra-enabled=true}.
 * Khong gan {@code @Primary} va khong khai bao {@code CacheManager} de giu nguyen Caffeine cua site chinh.
 */
@Configuration
@ConditionalOnProperty(prefix = "rapphim.adult", name = "infra-enabled", havingValue = "true")
public class AdultInfraConfig {

    private static final Logger log = LoggerFactory.getLogger(AdultInfraConfig.class);

    @Bean(name = "adultDataSource", destroyMethod = "close")
    public HikariDataSource adultDataSource(AdultProperties properties) {
        AdultProperties.Postgres pg = properties.postgres();
        int clampedPool = Math.max(2, Math.min(20, pg.maxPoolSize()));
        HikariConfig config = new HikariConfig();
        config.setPoolName("rapphim-adult-hikari");
        config.setJdbcUrl(pg.url());
        config.setUsername(pg.username());
        config.setPassword(pg.password());
        config.setMaximumPoolSize(clampedPool);
        config.setMinimumIdle(Math.min(2, clampedPool));
        config.setConnectionTimeout(10_000L);
        config.setIdleTimeout(300_000L);
        config.setMaxLifetime(1_800_000L);
        config.setKeepaliveTime(120_000L);
        config.setValidationTimeout(3_000L);
        config.setInitializationFailTimeout(-1L);
        config.setLeakDetectionThreshold(15_000L);
        config.addDataSourceProperty("reWriteBatchedInserts", "true");
        config.addDataSourceProperty("socketTimeout", "10");
        config.addDataSourceProperty("options", "-c statement_timeout=5000");
        return new HikariDataSource(config);
    }

    @Bean(name = "adultJdbcTemplate")
    public JdbcTemplate adultJdbcTemplate(@Qualifier("adultDataSource") DataSource dataSource) {
        return new JdbcTemplate(dataSource);
    }

    @Bean(name = "adultNamedJdbc")
    public NamedParameterJdbcTemplate adultNamedJdbc(@Qualifier("adultDataSource") DataSource dataSource) {
        return new NamedParameterJdbcTemplate(dataSource);
    }

    @Bean(name = "adultTxManager")
    public PlatformTransactionManager adultTxManager(@Qualifier("adultDataSource") DataSource dataSource) {
        return new DataSourceTransactionManager(dataSource);
    }

    @Bean(name = "adultFlyway")
    public Flyway adultFlyway(@Qualifier("adultDataSource") DataSource dataSource) {
        Flyway flyway = Flyway.configure()
                .dataSource(dataSource)
                .locations("classpath:db/adult/migration")
                .table("flyway_adult_schema_history")
                .baselineOnMigrate(true)
                .load();
        try {
            flyway.migrate();
        } catch (Exception ex) {
            // Khong de su co PostgreSQL tam thoi lam sap qua trinh khoi dong /phimhay
            log.error("[adult-infra] Flyway migrate that bai khi khoi dong (site chinh van tiep tuc chay): {}",
                    ex.getMessage());
        }
        return flyway;
    }

    @Bean(name = "adultRedisConnectionFactory")
    public LettuceConnectionFactory adultRedisConnectionFactory(AdultProperties properties) {
        AdultProperties.Redis redis = properties.redis();
        RedisStandaloneConfiguration cfg = new RedisStandaloneConfiguration(redis.host(), redis.port());
        if (redis.password() != null && !redis.password().isBlank()) {
            cfg.setPassword(RedisPassword.of(redis.password()));
        }
        // Fail-fast khi Redis cham hoac mat ket noi de khong treo thread phuc vu API.
        SocketOptions socketOptions = SocketOptions.builder()
                .connectTimeout(Duration.ofSeconds(3))
                .build();
        ClientOptions clientOptions = ClientOptions.builder()
                .socketOptions(socketOptions)
                .build();
        LettuceClientConfiguration clientConfig = LettuceClientConfiguration.builder()
                .clientOptions(clientOptions)
                .commandTimeout(Duration.ofSeconds(2))
                .build();
        return new LettuceConnectionFactory(cfg, clientConfig);
    }

    @Bean(name = "adultStringRedisTemplate")
    public StringRedisTemplate adultStringRedisTemplate(
            @Qualifier("adultRedisConnectionFactory") RedisConnectionFactory connectionFactory) {
        return new StringRedisTemplate(connectionFactory);
    }
}
