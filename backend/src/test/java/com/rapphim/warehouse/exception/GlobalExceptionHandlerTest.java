package com.rapphim.warehouse.exception;

import com.rapphim.warehouse.dto.ProviderType;
import com.rapphim.warehouse.service.AdminStateService.SiteConfig;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.async.AsyncRequestNotUsableException;

import java.io.IOException;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Kiem tra xu ly AsyncRequestNotUsableException khi client SSE ngat ket noi som
 * va cac chuoi thuong hieu da duoc trung lap hoa.
 */
class GlobalExceptionHandlerTest {

    @RestController
    static class SseDisconnectController {
        @GetMapping(value = "/sse-disconnect", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
        public String disconnect() throws AsyncRequestNotUsableException {
            throw new AsyncRequestNotUsableException("Broken pipe", new IOException("Broken pipe"));
        }
    }

    @Test
    @DisplayName("SSE client ngat ket noi khong roi vao handleUnexpected va khong loi converter")
    void asyncRequestNotUsableIsIgnoredCleanly() throws Exception {
        MockMvc mvc = MockMvcBuilders.standaloneSetup(new SseDisconnectController())
                .setControllerAdvice(new GlobalExceptionHandler())
                .build();

        mvc.perform(get("/sse-disconnect").accept(MediaType.TEXT_EVENT_STREAM))
                .andExpect(status().isOk())
                .andExpect(content().string(""));
    }

    @Test
    @DisplayName("SiteConfig mac dinh va ProviderType loi khong chua ten nguon thu ba")
    void neutralBrandingDefaultsAndErrors() {
        SiteConfig defaults = SiteConfig.defaults();
        assertThat(defaults.siteSlogan()).isEqualTo("Đang mở phim...");
        assertThat(defaults.footerText()).isEqualTo("VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao.");

        assertThatThrownBy(() -> ProviderType.from("unknown-source"))
                .isInstanceOf(IllegalArgumentException.class)
                .hasMessage("Máy chủ 'unknown-source' không hợp lệ.");
    }
}
