package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.AdInput;
import com.rapphim.warehouse.service.AdminStateService.AdItem;
import com.rapphim.warehouse.service.AdminStateService.PublicPlacementsResponse;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem thu Phase 6: Quang cao scope (all/main/adult) + tat o phong xem chung,
 * API Signal contact va luong dang nhap TV bang ma QR 1 lan.
 */
@SpringBootTest
@AutoConfigureMockMvc
class Phase6AdsAndTvQrTest {

    @TempDir
    static Path tempDir;

    @DynamicPropertySource
    static void overrideProps(DynamicPropertyRegistry registry) {
        registry.add("rapphim.admin.sources-file", () -> tempDir.resolve("custom-sources.json").toString());
        registry.add("rapphim.admin.token", () -> "");
    }

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private AdminStateService adminStateService;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void adScopeFilteringAndWatchRoomSuppression() throws Exception {
        // Legacy JSON khong co truong scope van doc mac dinh thanh "all"
        AdItem legacyAd = objectMapper.readValue("""
                {"id":"legacy-1","title":"Legacy Banner","placement":"header_banner","mediaType":"image","mediaUrl":"https://cdn.example.com/a.jpg"}
                """, AdItem.class);
        assertEquals("all", legacyAd.scope());

        AdItem mainOnly = adminStateService.saveAd(new AdInput(
                null, "Main Banner", "header_banner", "image",
                "https://cdn.example.com/main.jpg", "", "https://example.com", "", "",
                "none", "all", true, 60, true, true, 5, 0,
                null, null, "/admin", "Xem", "Tai tro", null, null,
                "auto", 0, 0, 40, "top-right", "", "", 0, 50, 0,
                "once", 0, 0, 0, "main"
        ));
        AdItem adultOnly = adminStateService.saveAd(new AdInput(
                null, "Adult Banner", "header_banner", "image",
                "https://cdn.example.com/adult.jpg", "", "https://example.com", "", "",
                "none", "all", true, 70, true, true, 5, 0,
                null, null, "/admin", "Xem", "Tai tro", null, null,
                "auto", 0, 0, 40, "top-right", "", "", 0, 50, 0,
                "once", 0, 0, 0, "adult"
        ));
        assertEquals("main", mainOnly.scope());
        assertEquals("adult", adultOnly.scope());

        PublicPlacementsResponse mainResp = adminStateService.publicPlacements("desktop", "/phimhay", false);
        List<String> mainIds = mainResp.placements().stream().map(AdItem::id).toList();
        assertTrue(mainIds.contains(mainOnly.id()));
        assertFalse(mainIds.contains(adultOnly.id()));

        PublicPlacementsResponse adultResp = adminStateService.publicPlacements("desktop", "/phim18/video", false);
        List<String> adultIds = adultResp.placements().stream().map(AdItem::id).toList();
        assertTrue(adultIds.contains(adultOnly.id()));
        assertFalse(adultIds.contains(mainOnly.id()));

        // Phong xem chung ca site chinh va 18+ deu tat quang cao hoan toan
        assertTrue(adminStateService.publicPlacements("desktop", "/xem-chung/ABC123", false).placements().isEmpty());
        assertTrue(adminStateService.publicPlacements("desktop", "/phim18/xem-chung/XYZ999", false).placements().isEmpty());
    }

    @Test
    void tvQrLoginLifecycleEnforcesVerifierAndSinglePickupAndSignalContactWorks() throws Exception {
        // 1. Signal contact endpoint cong khai
        mockMvc.perform(get("/api/v1/adult/contact"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.signalUrl").isString())
                .andExpect(jsonPath("$.data.qrEnabled").isBoolean());

        // 2. Dang ky tai khoan nguoi xem de quet xac nhan TV
        MvcResult regRes = mockMvc.perform(post("/api/v1/auth/register")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("""
                                {"email":"tvuser@example.com","password":"TvPassword123!","confirmPassword":"TvPassword123!","name":"TV User","color":"blue","dob":"1998-05-10"}
                                """))
                .andExpect(status().isOk())
                .andReturn();
        String viewerToken = objectMapper.readTree(regRes.getResponse().getContentAsString())
                .path("data").path("token").asText();

        // 3. TV tao phien QR
        MvcResult createRes = mockMvc.perform(post("/api/v1/auth/tv-qr/session"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.code").isString())
                .andExpect(jsonPath("$.data.secretVerifier").isString())
                .andReturn();
        JsonNode sessionData = objectMapper.readTree(createRes.getResponse().getContentAsString()).path("data");
        String code = sessionData.path("code").asText();
        String verifier = sessionData.path("secretVerifier").asText();

        // 4. Poll sai verifier -> 403; poll dung -> pending
        mockMvc.perform(get("/api/v1/auth/tv-qr/session/" + code + "/status").param("verifier", "wrong"))
                .andExpect(status().isForbidden());
        mockMvc.perform(get("/api/v1/auth/tv-qr/session/" + code + "/status").param("verifier", verifier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("pending"));

        // 5. Confirm khong token -> 401; confirm voi token hop le -> 200
        mockMvc.perform(post("/api/v1/auth/tv-qr/confirm")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", code))))
                .andExpect(status().isUnauthorized());

        mockMvc.perform(post("/api/v1/auth/tv-qr/confirm")
                        .header("X-Viewer-Token", viewerToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(Map.of("code", code))))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.approved").value(true));

        // 6. TV poll nhan token 1 lan duy nhat, lan 2 bi het han (anti-replay)
        MvcResult pickupRes = mockMvc.perform(get("/api/v1/auth/tv-qr/session/" + code + "/status")
                        .param("verifier", verifier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("approved"))
                .andExpect(jsonPath("$.data.auth.token").isString())
                .andReturn();
        String tvToken = objectMapper.readTree(pickupRes.getResponse().getContentAsString())
                .path("data").path("auth").path("token").asText();
        assertFalse(tvToken.isBlank());

        mockMvc.perform(get("/api/v1/auth/tv-qr/session/" + code + "/status").param("verifier", verifier))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.status").value("expired"));
    }
}
