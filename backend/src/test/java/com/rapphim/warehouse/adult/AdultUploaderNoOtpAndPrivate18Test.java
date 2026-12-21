package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.discovery.AdultPlaybackService;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultStatusException;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.upload.AdultUploadService;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.ProfileUpdateInput;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Spec 004 & 005: bo hoan toan Email OTP khi dang ky nguoi dong gop
 * va chan video PRIVATE_AGE_18 voi khach/duoi 18 tuoi, cho phep nguoi dung >= 18 tuoi.
 */
@SpringBootTest
@AutoConfigureMockMvc
class AdultUploaderNoOtpAndPrivate18Test {

    @TempDir
    static Path tempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> tempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
        registry.add("rapphim.adult.kyc-encryption-key", () -> "0123456789abcdef0123456789abcdef");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private ViewerAuthService viewerAuthService;

    @Autowired
    private AdultWarehouseStore store;

    @Autowired
    private AdultSettingsService settingsService;

    @Autowired
    private AdultUploadService uploadService;

    @Autowired
    private AdultPlaybackService playbackService;

    @Autowired
    private AdultDiscoveryService discoveryService;

    @Test
    void uploaderApplyRequiresNoOtpAndPrivate18PlaybackGatesStrictly() throws Exception {
        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null
        ));

        var adultReg = viewerAuthService.register(new RegisterInput(
                "adult-nootp@example.com", "Secret123", "Secret123", "Adult Creator", "blue", "1995-04-12"));
        var minorReg = viewerAuthService.register(new RegisterInput(
                "minor-user@example.com", "Secret123", "Secret123", "Minor User", "green", null));
        String underageDob = LocalDate.now().minusYears(16).toString();
        viewerAuthService.updateProfile(minorReg.token(), new ProfileUpdateInput(
                "Minor User", "green", null, null, null, null, null, null, underageDob, null, null, null));
        var noDobReg = viewerAuthService.register(new RegisterInput(
                "nodob-user@example.com", "Secret123", "Secret123", "No Dob User", "amber", null));

        MvcResult gateRes = mockMvc.perform(post("/api/v1/adult/gate/confirm")
                        .header("X-Viewer-Token", adultReg.token())
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"dob\":\"1995-04-12\",\"selfDeclaredAdult\":true}"))
                .andExpect(status().isOk())
                .andReturn();
        String gateToken = objectMapper.readTree(gateRes.getResponse().getContentAsString())
                .path("data").path("gateToken").asText();

        // 1. Endpoint email-otp cu khong con hoat dong
        mockMvc.perform(post("/api/v1/adult/uploader/email-otp/send")
                        .header("X-Viewer-Token", adultReg.token())
                        .header("X-Adult-Gate", gateToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"email\":\"adult-nootp@example.com\"}"))
                .andExpect(status().isNotFound());

        // 2. Nop ho so nguoi dong gop truc tiep khong can OTP
        mockMvc.perform(multipart("/api/v1/adult/uploader/apply")
                        .file(new MockMultipartFile("idDoc", "id.jpg", "image/jpeg", sampleJpegBytes()))
                        .file(new MockMultipartFile("selfie", "selfie.png", "image/png", samplePngBytes()))
                        .param("fullName", "Adult Creator")
                        .param("email", "adult-nootp@example.com")
                        .param("agreedTerms", "true")
                        .header("X-Viewer-Token", adultReg.token())
                        .header("X-Adult-Gate", gateToken))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"))
                .andExpect(jsonPath("$.data.applicationId").isNumber());

        // 3. Video PRIVATE_AGE_18 hien thi visibility trong catalog nhung chan playback neu khong du 18 tuoi
        String now = Instant.now().toString();
        AdultVideoRecord privateVideo = store.write(m -> {
            long id = m.nextVideoId++;
            AdultVideoRecord rec = new AdultVideoRecord(
                    id, "private-18-" + id, "REELS", "Private 18 Video", "Desc", "reels", List.of("vip"),
                    adultReg.user().id(), "user_upload", "PUBLISHED",
                    45, 720, 1280, "vertical", 2048L, null,
                    "", "", "adult-public/private-18-" + id + "/",
                    "", "", "", "index.m3u8",
                    false, List.of(), 1, "tok", "", true,
                    true, true, true, true, "", "", "",
                    0L, 0L, 0L, 0L, now, now, now, List.of(), "PRIVATE_AGE_18"
            );
            m.videos.add(rec);
            return rec;
        });

        Path fallbackDir = store.dataDir().resolve("adult-stream-fallback")
                .resolve("adult-public").resolve(privateVideo.slug());
        Files.createDirectories(fallbackDir);
        Files.writeString(fallbackDir.resolve("index.m3u8"), "#EXTM3U\n#EXT-X-ENDLIST\n", StandardCharsets.UTF_8);

        var catalog = discoveryService.catalog("REELS", "reels", "new", null, null, 20);
        assertTrue(catalog.items().stream()
                .anyMatch(item -> item.id() == privateVideo.id() && "PRIVATE_AGE_18".equals(item.visibility())));

        // Guest bi chan 403 AGE_18_REQUIRED
        AdultStatusException guestEx = assertThrows(AdultStatusException.class,
                () -> playbackService.getPlaybackInfo(privateVideo.slug(), null, null));
        assertEquals("AGE_18_REQUIRED", guestEx.getCode());

        // Tai khoan chua co ngay sinh bi chan 403 AGE_18_REQUIRED
        AdultStatusException noDobEx = assertThrows(AdultStatusException.class,
                () -> playbackService.getPlaybackInfo(privateVideo.slug(), noDobReg.user().id(), null));
        assertEquals("AGE_18_REQUIRED", noDobEx.getCode());

        // Tai khoan duoi 18 tuoi bi chan 403 AGE_18_REQUIRED
        AdultStatusException minorEx = assertThrows(AdultStatusException.class,
                () -> playbackService.getPlaybackInfo(privateVideo.slug(), minorReg.user().id(), null));
        assertEquals("AGE_18_REQUIRED", minorEx.getCode());

        // Stream asset token khach cung bi chan 403 AGE_18_REQUIRED
        String guestToken = playbackService.mintStreamToken(privateVideo.id(), "", "user", 300);
        AdultStatusException streamEx = assertThrows(AdultStatusException.class,
                () -> playbackService.serveStreamAsset(guestToken, "index.m3u8"));
        assertEquals("AGE_18_REQUIRED", streamEx.getCode());

        // Tai khoan da xac minh ngay sinh >= 18 tuoi duoc phat binh thuong
        var okInfo = playbackService.getPlaybackInfo(privateVideo.slug(), adultReg.user().id(), null);
        assertEquals(privateVideo.id(), okInfo.videoId());
        assertFalse(okInfo.streamToken().isBlank());
        var asset = playbackService.serveStreamAsset(okInfo.streamToken(), "index.m3u8");
        assertNotNull(asset.bytes());
    }

    private static byte[] sampleJpegBytes() {
        return new byte[]{(byte) 0xFF, (byte) 0xD8, (byte) 0xFF, (byte) 0xE0, 0, 16, 'J', 'F', 'I', 'F', 0, 1, 1, 0};
    }

    private static byte[] samplePngBytes() {
        return new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 'I', 'H', 'D', 'R'};
    }
}
