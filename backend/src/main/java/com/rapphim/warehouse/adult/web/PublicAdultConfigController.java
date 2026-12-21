package com.rapphim.warehouse.adult.web;

import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.PublicAdultConfig;
import com.rapphim.warehouse.common.ApiResponse;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Cau hinh cong khai an toan cho phan he Phim 18+ (/phim18). Khong tra du lieu video hay bi mat.
 */
@RestController
@RequestMapping("/api/v1/adult")
@Tag(name = "Adult 18+ Public Config", description = "Cau hinh cong khai cho cong 18+ va nut thoat nhanh")
public class PublicAdultConfigController {

    private final AdultSettingsService settingsService;

    public PublicAdultConfigController(AdultSettingsService settingsService) {
        this.settingsService = settingsService;
    }

    @GetMapping("/public-config")
    @Operation(summary = "Doc cau hinh cong khai cua phan he Phim 18+")
    public ResponseEntity<ApiResponse<PublicAdultConfig>> publicConfig() {
        return ResponseEntity.ok(ApiResponse.ok(settingsService.publicConfig()));
    }
}
