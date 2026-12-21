package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu chuan hoa ten tep video Unicode / co dau cach trong videos/pc va videos/mobile
 * cua AdminMediaService de thoa SAFE_FILE_NAME va cap nhat media-index.json.
 */
class AdminMediaServiceFilenameTest {

    @TempDir
    Path tempDir;

    @Test
    void normalizesUnicodeAndSpacedVideoFilenamesOnStartupAndUpdatesMediaIndex() throws Exception {
        Path pcDir = tempDir.resolve("media/videos/pc");
        Path mobileDir = tempDir.resolve("media/videos/mobile");
        Files.createDirectories(pcDir);
        Files.createDirectories(mobileDir);

        Files.writeString(pcDir.resolve("hellparad\u00ede.mp4"), "hp", StandardCharsets.UTF_8);
        Files.writeString(pcDir.resolve("solo leveling.mp4"), "sl", StandardCharsets.UTF_8);
        Files.writeString(pcDir.resolve("whale fall.mp4"), "wf", StandardCharsets.UTF_8);
        Files.writeString(pcDir.resolve("clayface.mp4"), "cf", StandardCharsets.UTF_8);
        Files.writeString(mobileDir.resolve("Clip Tiếng Việt.mp4"), "mv", StandardCharsets.UTF_8);

        ObjectMapper mapper = new ObjectMapper();
        AdminMediaService.MediaAsset indexedSpaced = new AdminMediaService.MediaAsset(
                "asset-vid1",
                "solo leveling.mp4",
                "solo leveling.mp4",
                "video",
                "video/mp4",
                2L,
                false,
                "/api/media/videos/pc/solo leveling.mp4",
                "admin",
                "2026-12-18T00:00:00Z",
                "videos/pc",
                "videos/pc/solo leveling.mp4"
        );
        mapper.writerWithDefaultPrettyPrinter().writeValue(
                tempDir.resolve("media-index.json").toFile(),
                new AdminMediaService.PersistedMediaIndex(List.of(indexedSpaced))
        );

        AdminProperties props = new AdminProperties(
                "tok", tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(5));
        AdminMediaService media = new AdminMediaService(props, mapper, "missing-ffmpeg");

        assertTrue(Files.exists(pcDir.resolve("hellparadie.mp4")));
        assertTrue(Files.exists(pcDir.resolve("solo-leveling.mp4")));
        assertTrue(Files.exists(pcDir.resolve("whale-fall.mp4")));
        assertTrue(Files.exists(pcDir.resolve("clayface.mp4")));
        assertTrue(Files.exists(mobileDir.resolve("clip-tieng-viet.mp4")));

        assertFalse(Files.exists(pcDir.resolve("hellparad\u00ede.mp4")));
        assertFalse(Files.exists(pcDir.resolve("solo leveling.mp4")));
        assertFalse(Files.exists(pcDir.resolve("whale fall.mp4")));
        assertFalse(Files.exists(mobileDir.resolve("Clip Tiếng Việt.mp4")));

        assertNotNull(media.resolveReadableMediaPath("videos/pc/hellparadie.mp4"));
        assertNotNull(media.resolveReadableMediaPath("videos/pc/solo-leveling.mp4"));
        assertNotNull(media.resolveReadableMediaPath("videos/pc/whale-fall.mp4"));
        assertNotNull(media.resolveReadableMediaPath("videos/mobile/clip-tieng-viet.mp4"));

        assertEquals(1, media.listAssets().size());
        AdminMediaService.MediaAsset updated = media.listAssets().get(0);
        assertEquals("solo-leveling.mp4", updated.fileName());
        assertEquals("videos/pc/solo-leveling.mp4", updated.relativePath());
        assertEquals("/api/media/videos/pc/solo-leveling.mp4", updated.publicUrl());

        // Khi file dich da ton tai, them file cung slug co dau cach khong ghi de file cu
        Files.writeString(pcDir.resolve("solo  leveling.mp4"), "sl-new", StandardCharsets.UTF_8);
        int renamed = media.normalizeVideoFolders();
        assertEquals(1, renamed);
        assertTrue(Files.exists(pcDir.resolve("solo-leveling.mp4")));
        assertTrue(Files.exists(pcDir.resolve("solo-leveling-1.mp4")));
        assertEquals("sl", Files.readString(pcDir.resolve("solo-leveling.mp4")));
        assertEquals("sl-new", Files.readString(pcDir.resolve("solo-leveling-1.mp4")));
    }
}
