package com.rapphim.warehouse.service;

import com.rapphim.warehouse.dto.Episode;
import com.rapphim.warehouse.dto.EpisodeServer;
import com.rapphim.warehouse.dto.MovieDetail;
import com.rapphim.warehouse.service.ShortDramaService.AccessPolicyUpdateInput;
import com.rapphim.warehouse.service.ShortDramaService.AccessRule;
import com.rapphim.warehouse.service.ShortDramaService.AccessRulePair;
import com.rapphim.warehouse.service.ShortDramaService.SeriesAccessPolicyUpdateInput;
import com.rapphim.warehouse.service.ShortDramaService.ShortDramaAccessPolicy;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu chinh sach mo khoa tap Phim Ngan (Spec 012):
 * UNLOCK_ALL, FREE_FIRST_N, LOCK_ALL, ghi de tung bo, xoa URL tap khoa va doc JSON cu.
 */
class ShortDramaAccessPolicyTest {

    private static final ObjectMapper MAPPER = new ObjectMapper();

    private static MovieDetail sampleSeries(String provider, String slug) {
        List<Episode> episodes = List.of(
                new Episode("Tập 1", "tap-1", "t1.mp4", "https://embed/1", "https://cdn/1.m3u8", "https://cdn/1.mp4", List.of()),
                new Episode("Tập 2", "tap-2", "t2.mp4", "https://embed/2", "https://cdn/2.m3u8", "https://cdn/2.mp4", List.of()),
                new Episode("Tập 3", "tap-3", "t3.mp4", "https://embed/3", "https://cdn/3.m3u8", "https://cdn/3.mp4", List.of()),
                new Episode("Tập 4", "tap-4", "t4.mp4", "https://embed/4", "https://cdn/4.m3u8", "https://cdn/4.mp4", List.of())
        );
        return new MovieDetail(
                "sd-1", slug, "Phim Ngắn Test", "Test",
                "Mo ta", "https://cdn/poster.jpg", "https://cdn/thumb.jpg",
                null, 2026, "phim-ngan", "ongoing", "HD", "Vietsub", "4 tập", "Tập 4", "4",
                List.of(), List.of(), List.of(), List.of(),
                List.of(new EpisodeServer("Vietsub #1", episodes)),
                null, null, provider, "2026-12-20T00:00:00Z"
        );
    }

    @Test
    void unlockAllFreeFirstNAndLockAllGateEpisodesAndClearUrls() {
        MovieDetail original = sampleSeries("phimngan", "bo-test");

        ShortDramaAccessPolicy policy = new ShortDramaAccessPolicy(
                ShortDramaService.ACCESS_FREE_FIRST_N, 2,
                ShortDramaService.ACCESS_LOCK_ALL, 0,
                Map.of()
        );

        // Thuong: mo 2 tap dau, khoa tap 3 va 4 va xoa sach URL
        MovieDetail normalView = ShortDramaService.applyEpisodeGate(original, false, policy);
        List<Episode> normalEps = normalView.servers().get(0).episodes();
        assertFalse(normalEps.get(0).vipLocked());
        assertEquals("https://cdn/1.m3u8", normalEps.get(0).linkM3u8());
        assertFalse(normalEps.get(1).vipLocked());
        assertEquals("https://embed/2", normalEps.get(1).linkEmbed());
        assertTrue(normalEps.get(2).vipLocked());
        assertEquals("", normalEps.get(2).linkEmbed());
        assertEquals("", normalEps.get(2).linkM3u8());
        assertEquals("", normalEps.get(2).linkDirect());
        assertTrue(normalEps.get(3).vipLocked());
        assertEquals("", normalEps.get(3).linkM3u8());

        // VIP bi LOCK_ALL -> khoa ca 4 tap va xoa sach URL
        MovieDetail vipLockedView = ShortDramaService.applyEpisodeGate(original, true, policy);
        for (Episode ep : vipLockedView.servers().get(0).episodes()) {
            assertTrue(ep.vipLocked());
            assertEquals("", ep.linkEmbed());
            assertEquals("", ep.linkM3u8());
            assertEquals("", ep.linkDirect());
        }

        // UNLOCK_ALL -> mo full ca 4 tap
        ShortDramaAccessPolicy unlockPolicy = new ShortDramaAccessPolicy(
                ShortDramaService.ACCESS_UNLOCK_ALL, 0,
                ShortDramaService.ACCESS_UNLOCK_ALL, 0,
                Map.of()
        );
        MovieDetail unlockedView = ShortDramaService.applyEpisodeGate(original, false, unlockPolicy);
        for (Episode ep : unlockedView.servers().get(0).episodes()) {
            assertFalse(ep.vipLocked());
            assertFalse(ep.linkM3u8().isBlank());
        }

        // Ban goc khong bi thay doi
        assertFalse(original.servers().get(0).episodes().get(2).vipLocked());
        assertEquals("https://cdn/3.m3u8", original.servers().get(0).episodes().get(2).linkM3u8());
    }

    @Test
    void perSeriesOverrideTakesPrecedenceOverGlobalAndNormalizesKey() {
        MovieDetail overridden = sampleSeries("PhimNgan", "Bo-Dac-Biet");
        MovieDetail other = sampleSeries("phimngan", "bo-thuong");

        ShortDramaAccessPolicy policy = new ShortDramaAccessPolicy(
                ShortDramaService.ACCESS_FREE_FIRST_N, 1,
                ShortDramaService.ACCESS_UNLOCK_ALL, 0,
                Map.of("PHIMNGAN:BO-DAC-BIET", new AccessRulePair(
                        AccessRule.unlockAll(),
                        AccessRule.freeFirst(1)
                ))
        );

        // Bo dac biet: thuong mo full, VIP chi xem tap 1
        MovieDetail normalSpecial = ShortDramaService.applyEpisodeGate(overridden, false, policy);
        assertTrue(normalSpecial.servers().get(0).episodes().stream().noneMatch(Episode::vipLocked));

        MovieDetail vipSpecial = ShortDramaService.applyEpisodeGate(overridden, true, policy);
        assertFalse(vipSpecial.servers().get(0).episodes().get(0).vipLocked());
        assertTrue(vipSpecial.servers().get(0).episodes().get(1).vipLocked());
        assertEquals("", vipSpecial.servers().get(0).episodes().get(1).linkDirect());

        // Bo thuong: theo chinh sach toan cuc
        MovieDetail normalOther = ShortDramaService.applyEpisodeGate(other, false, policy);
        assertFalse(normalOther.servers().get(0).episodes().get(0).vipLocked());
        assertTrue(normalOther.servers().get(0).episodes().get(1).vipLocked());
    }

    @Test
    void legacySnapshotJsonWithoutAccessPolicyLoadsDefaultsAndPersistsUpdates(@TempDir Path tempDir) throws Exception {
        Path snapshotFile = tempDir.resolve("short-dramas.json");
        String legacyJson = """
                {
                  "lastUpdatedAt": 1700000000,
                  "removedCursor": "xapi:2026-12-16 08:00:00",
                  "syncedAtMs": 1700000000000,
                  "items": [],
                  "hidden": []
                }
                """;
        Files.writeString(snapshotFile, legacyJson, StandardCharsets.UTF_8);

        ShortDramaService svc = new ShortDramaService(snapshotFile, MAPPER);
        ShortDramaAccessPolicy loaded = svc.getAccessPolicy();
        assertEquals(ShortDramaService.ACCESS_FREE_FIRST_N, loaded.normalMode());
        assertEquals(1, loaded.normalFreeEpisodes());
        assertEquals(ShortDramaService.ACCESS_UNLOCK_ALL, loaded.vipMode());
        assertEquals(0, loaded.vipFreeEpisodes());
        assertTrue(loaded.seriesOverrides().isEmpty());

        // Cap nhat global va kiem tra khong mat khi them override
        ShortDramaAccessPolicy globalUpdated = svc.updateAccessPolicy(new AccessPolicyUpdateInput(
                "free_first_n", 3, "free_first_n", 2, null));
        assertEquals(ShortDramaService.ACCESS_FREE_FIRST_N, globalUpdated.normalMode());
        assertEquals(3, globalUpdated.normalFreeEpisodes());
        assertEquals(ShortDramaService.ACCESS_FREE_FIRST_N, globalUpdated.vipMode());
        assertEquals(2, globalUpdated.vipFreeEpisodes());

        // Them ghi de rieng
        ShortDramaAccessPolicy withOverride = svc.updateSeriesAccessPolicy(
                "PhimNgan", "Tap-Dac-Biet",
                new SeriesAccessPolicyUpdateInput(false, AccessRule.unlockAll(), AccessRule.unlockAll()));
        assertTrue(withOverride.seriesOverrides().containsKey("phimngan:tap-dac-biet"));

        // Khoi tao service moi doc lai tu dia
        ShortDramaService reloaded = new ShortDramaService(snapshotFile, MAPPER);
        assertEquals(3, reloaded.getAccessPolicy().normalFreeEpisodes());
        assertEquals(2, reloaded.getAccessPolicy().vipFreeEpisodes());
        assertTrue(reloaded.getAccessPolicy().seriesOverrides().containsKey("phimngan:tap-dac-biet"));

        // Reset ve mac dinh toan cuc khi inherit=true
        ShortDramaAccessPolicy reset = reloaded.updateSeriesAccessPolicy(
                "phimngan", "tap-dac-biet",
                new SeriesAccessPolicyUpdateInput(true, null, null));
        assertFalse(reset.seriesOverrides().containsKey("phimngan:tap-dac-biet"));

        // Tu choi mode khong hop le
        assertThrows(IllegalArgumentException.class, () -> reloaded.updateAccessPolicy(
                new AccessPolicyUpdateInput("INVALID_MODE", 1, null, null, null)));
    }

    @Test
    void partialAccessPolicyJsonDefaultsNullFieldsSafely() throws Exception {
        String partial = """
                {
                  "normalMode": "UNKNOWN_LEGACY",
                  "normalFreeEpisodes": -5,
                  "vipMode": null,
                  "vipFreeEpisodes": null
                }
                """;
        ShortDramaAccessPolicy parsed = MAPPER.readValue(partial, ShortDramaAccessPolicy.class);
        assertEquals(ShortDramaService.ACCESS_FREE_FIRST_N, parsed.normalMode());
        assertEquals(0, parsed.normalFreeEpisodes());
        assertEquals(ShortDramaService.ACCESS_UNLOCK_ALL, parsed.vipMode());
        assertEquals(0, parsed.vipFreeEpisodes());
        assertTrue(parsed.seriesOverrides().isEmpty());
    }
}
