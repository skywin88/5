package com.rapphim.warehouse.web.admin;

import com.rapphim.warehouse.common.PageMeta;
import com.rapphim.warehouse.common.PageResponse;
import com.rapphim.warehouse.dto.MovieSummary;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.ShortDramaService;
import com.rapphim.warehouse.service.ShortDramaService.ShortAdminItem;
import com.rapphim.warehouse.service.ShortDramaService.ShortCrawlSchedule;
import com.rapphim.warehouse.service.ShortDramaService.ShortSourceView;
import com.rapphim.warehouse.service.admin.AdminAuthModels.AdminPrincipal;
import com.rapphim.warehouse.service.admin.AdminAuthService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.BDDMockito.given;
import static org.mockito.Mockito.verify;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem tra tang web REST API quan tri Phim Ngan: danh sach an/hien, nguon cao va kiem tra quyen.
 */
@WebMvcTest(AdminShortDramaController.class)
@AutoConfigureMockMvc
class AdminShortDramaControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private AdminAuthService adminAuth;

    @MockitoBean
    private ShortDramaService shortDramas;

    @MockitoBean
    private AuditService audit;

    private static AdminPrincipal fullAdmin() {
        return new AdminPrincipal("boss", "Admin", "super_admin",
                Map.of("movies", Map.of("view", true, "create", true, "edit", true, "delete", true)),
                "sess-1");
    }

    private static AdminPrincipal readOnlyMod() {
        return new AdminPrincipal("mod", "Mod", "moderator",
                Map.of("movies", Map.of("view", true, "create", false, "edit", false, "delete", false)),
                "sess-2");
    }

    @Test
    void quanTriListNguonVaBatTatAnHienHoatDongDung() throws Exception {
        given(adminAuth.verifyTokenOrSession(any(), any(), any(), any(), any())).willReturn(fullAdmin());

        MovieSummary item = new MovieSummary("s1", "phim-a", "Phim A", "", "", "", 2026,
                "phim-ngan", "FHD", "Vietsub", "Phim ngan", "Tron bo", List.of(), List.of(),
                null, null, "phimngan", "2026-12-12T00:00:00Z");
        given(shortDramas.adminList(anyString(), anyString(), anyString(), anyInt(), anyInt()))
                .willReturn(PageResponse.of(List.of(new ShortAdminItem(item, true)), PageMeta.of(1, 20, 1), null));
        ShortSourceView src = new ShortSourceView("phimngan", ShortDramaService.BUILT_IN_SOURCE_NAME,
                ShortDramaService.BUILT_IN_BASE_URL,
                ShortDramaService.BUILT_IN_MEDIA_BASE_URL, true, true, 12, 1, false, 1000L, null);
        given(shortDramas.listSources()).willReturn(List.of(src));
        given(shortDramas.addSource(eq("Demo"), eq("https://example.com"), eq(""))).willReturn(src);
        given(shortDramas.startCrawl("short-demo")).willReturn(true);
        given(shortDramas.setHiddenBulk("phimngan", true)).willReturn(10);

        mockMvc.perform(get("/api/v1/admin/v2/short-dramas"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.items[0].hidden").value(true))
                .andExpect(jsonPath("$.data.items[0].movie.slug").value("phim-a"));

        mockMvc.perform(get("/api/v1/admin/v2/short-dramas/sources"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data[0].id").value("phimngan"));

        mockMvc.perform(post("/api/v1/admin/v2/short-dramas/sources")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Demo\",\"baseUrl\":\"https://example.com\",\"cdnImage\":\"\"}"))
                .andExpect(status().isOk());

        mockMvc.perform(post("/api/v1/admin/v2/short-dramas/sources/short-demo/crawl"))
                .andExpect(status().isOk());

        mockMvc.perform(put("/api/v1/admin/v2/short-dramas/sources/short-demo/enabled")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"enabled\":false}"))
                .andExpect(status().isOk());
        verify(shortDramas).setSourceEnabled("short-demo", false);

        mockMvc.perform(put("/api/v1/admin/v2/short-dramas/visibility")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"phimngan\",\"slug\":\"phim-a\",\"hidden\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.changed").value(1));
        verify(shortDramas).setHidden("phimngan", "phim-a", true);

        mockMvc.perform(put("/api/v1/admin/v2/short-dramas/visibility")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"phimngan\",\"hidden\":true,\"all\":true}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.changed").value(10));

        mockMvc.perform(delete("/api/v1/admin/v2/short-dramas/sources/short-demo"))
                .andExpect(status().isOk());
        verify(shortDramas).removeSource("short-demo");

        ShortCrawlSchedule sched = new ShortCrawlSchedule(false, "interval", "0,6", 180, "");
        given(shortDramas.getSchedule()).willReturn(sched);
        given(shortDramas.updateSchedule(any())).willReturn(sched);

        mockMvc.perform(get("/api/v1/admin/v2/short-dramas/schedule"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.autoSyncEnabled").value(false))
                .andExpect(jsonPath("$.data.scheduleMode").value("interval"))
                .andExpect(jsonPath("$.data.intervalMinutes").value(180));

        mockMvc.perform(put("/api/v1/admin/v2/short-dramas/schedule")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"autoSyncEnabled\":false,\"scheduleMode\":\"interval\",\"intervalMinutes\":180}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.data.intervalMinutes").value(180));
    }

    @Test
    void tuChoiKhiThieuQuyenSuaHoacXoa() throws Exception {
        given(adminAuth.verifyTokenOrSession(any(), any(), any(), any(), any())).willReturn(readOnlyMod());

        mockMvc.perform(put("/api/v1/admin/v2/short-dramas/visibility")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"provider\":\"phimngan\",\"slug\":\"phim-a\",\"hidden\":true}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(post("/api/v1/admin/v2/short-dramas/sources")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"name\":\"Demo\",\"baseUrl\":\"https://example.com\",\"cdnImage\":\"\"}"))
                .andExpect(status().isForbidden());

        mockMvc.perform(put("/api/v1/admin/v2/short-dramas/schedule")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"autoSyncEnabled\":false}"))
                .andExpect(status().isForbidden());
    }
}
