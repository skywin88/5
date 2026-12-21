package com.rapphim.warehouse.web;

import com.rapphim.warehouse.common.ApiResponse;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.HlsStripRules;
import com.rapphim.warehouse.service.admin.StreamingInfraService;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Endpoint cong khai tra quy tac loc quang cao HLS cho tang proxy phat luong.
 */
@RestController
@RequestMapping("/api/v1/streaming")
@Tag(name = "Streaming Config", description = "Cau hinh loc quang cao HLS cong khai")
public class PublicStreamingController {

    private final StreamingInfraService streamingInfra;

    public PublicStreamingController(StreamingInfraService streamingInfra) {
        this.streamingInfra = streamingInfra;
    }

    @GetMapping("/hls-rules")
    @Operation(summary = "Doc cau hinh bo loc quang cao M3U8 cong khai (khong cache)")
    public ResponseEntity<ApiResponse<HlsStripRules>> hlsRules() {
        return ResponseEntity.ok()
                .cacheControl(CacheControl.noStore())
                .body(ApiResponse.ok(streamingInfra.getHlsRules()));
    }
}
