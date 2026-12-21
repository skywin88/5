package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BannedTermRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.BlockedHashRecord;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.jdbc.core.namedparam.SqlParameterSource;
import tools.jackson.databind.ObjectMapper;

import java.lang.reflect.Constructor;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

/**
 * Kiem thu Spec 011: bootstrapDbFromJsonIfEmpty tu dong day du lieu goc JSON sang PostgreSQL
 * khi adult_video dang trong (count=0) va bo qua khi DB da co du lieu (count>0).
 */
class Spec011DeployBootstrapTest {

    @TempDir
    Path tempDir;

    @SuppressWarnings("unchecked")
    private AdultWarehouseStore createStoreWithJdbc(NamedParameterJdbcTemplate jdbc) throws Exception {
        ObjectProvider<NamedParameterJdbcTemplate> provider = mock(ObjectProvider.class);
        when(provider.getIfAvailable()).thenReturn(jdbc);
        Constructor<AdultWarehouseStore> ctor = AdultWarehouseStore.class.getDeclaredConstructor(
                Path.class, ObjectMapper.class, ObjectProvider.class);
        ctor.setAccessible(true);
        return ctor.newInstance(tempDir.resolve("adult-warehouse.json"), new ObjectMapper(), provider);
    }

    @Test
    void bootstrapSyncsCategoriesVideosHashesAndTermsOnlyWhenPgVideoTableEmpty() throws Exception {
        NamedParameterJdbcTemplate jdbc = mock(NamedParameterJdbcTemplate.class);
        when(jdbc.queryForObject(contains("FROM adult_category"), eq(Map.of()), eq(Long.class))).thenReturn(0L);
        when(jdbc.queryForObject(contains("FROM adult_video"), eq(Map.of()), eq(Long.class))).thenReturn(0L);
        when(jdbc.batchUpdate(anyString(), any(SqlParameterSource[].class))).thenReturn(new int[]{1});

        AdultWarehouseStore store = createStoreWithJdbc(jdbc);
        String now = "2026-12-18T00:00:00Z";
        store.write(m -> {
            long id = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    id, "seed-pg-" + id, "MOVIE_18", "Seed Video", "", "phim-18", List.of("18+"),
                    "u1", "r2_sync", "PUBLISHED", 60, 1280, 720, "horizontal", 1024L, null,
                    "", "", "Phim18/seed/", "https://cdn.example/p.jpg", "", "", "https://cdn.example/v.m3u8",
                    true, List.of(), 1, "", "", false,
                    true, true, true, true, "", "", "fp-1",
                    10L, 2L, 0L, 1L, now, now, now, List.of()
            ));
            m.blockedHashes.add(new BlockedHashRecord("a".repeat(64), "test", "admin", now));
            m.bannedTerms.add(new BannedTermRecord(m.nextTermId++, "tu-cam-test", "contains", "block", "admin", now));
            return null;
        });

        store.bootstrapDbFromJsonIfEmpty();

        verify(jdbc, times(2)).batchUpdate(contains("INSERT INTO adult_category"), any(SqlParameterSource[].class));
        verify(jdbc, times(1)).batchUpdate(contains("INSERT INTO adult_video"), any(SqlParameterSource[].class));
        verify(jdbc, times(1)).update(contains("INSERT INTO blocked_hash"), any(SqlParameterSource.class));
        verify(jdbc, times(1)).update(contains("INSERT INTO banned_term"), any(SqlParameterSource.class));

        // Khi PG da co du lieu (count > 0) -> bo qua dong bo lai video
        when(jdbc.queryForObject(contains("FROM adult_category"), eq(Map.of()), eq(Long.class))).thenReturn(5L);
        when(jdbc.queryForObject(contains("FROM adult_video"), eq(Map.of()), eq(Long.class))).thenReturn(1L);
        store.bootstrapDbFromJsonIfEmpty();

        verify(jdbc, times(1)).batchUpdate(contains("INSERT INTO adult_video"), any(SqlParameterSource[].class));
        verify(jdbc, never()).update(contains("DELETE FROM"), any(SqlParameterSource.class));
    }
}
