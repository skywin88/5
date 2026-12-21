package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerLibrary;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserPatchInput;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaAnalysis;
import com.rapphim.warehouse.service.admin.PersonaAnalyzer.PersonaRules;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;

class PersonaAnalyzerTest {

    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    @DisplayName("Suy luan gu the loai tu lich su xem, tim kiem, thiet bi va ghi de tu Admin")
    void inferAndOverridePersona() {
        ViewerLibrary lib = new ViewerLibrary(
                List.of(Map.of("name", "One Piece", "categories", List.of(Map.of("slug", "hoat-hinh", "name", "Hoạt hình")))),
                List.of(Map.of("name", "John Wick", "categories", List.of(Map.of("slug", "hanh-dong", "name", "Hành động")))),
                List.of(Map.of("keyword", "anime hanh dong", "at", 1000L)),
                Map.of(),
                null
        );

        PersonaAnalysis auto = PersonaAnalyzer.analyze(
                List.of(), "", lib, "iOS • Safari", PersonaRules.defaults(), 14);
        assertThat(auto.source()).isEqualTo("watch_habits");
        assertThat(auto.deviceCategory()).isEqualTo("Mobile");
        assertThat(auto.effectiveGenres()).containsExactlyInAnyOrder("hoat-hinh", "hanh-dong");
        assertThat(auto.personalityLabel()).doesNotContain("Xem qua điện thoại");
        assertThat(auto.personalityLabel()).contains("Hợp ");

        PersonaAnalysis overridden = PersonaAnalyzer.analyze(
                List.of("co-trang", "tinh-cam"), "Fan cổ trang cứng", lib, "iOS • Safari", PersonaRules.defaults(), 14);
        assertThat(overridden.source()).isEqualTo("admin_override");
        assertThat(overridden.effectiveGenres()).containsExactly("co-trang", "tinh-cam");
        assertThat(overridden.personalityLabel()).isEqualTo("Fan cổ trang cứng");

        PersonaAnalysis fallbackNight = PersonaAnalyzer.analyze(
                List.of(), "", ViewerLibrary.empty(), "Windows • Chrome", PersonaRules.defaults(), 23);
        assertThat(fallbackNight.source()).isEqualTo("device_rule");
        assertThat(fallbackNight.effectiveGenres()).containsExactly("kinh-di", "hanh-dong");
        assertThat(fallbackNight.personalityLabel()).contains("Cày đêm");
    }

    @Test
    @DisplayName("AdminUsersService luu preferredGenres, personalityLabel va personaRules")
    void adminServicePersistsPersonaAndRules(@TempDir Path tempDir) {
        AdminProperties adminProps = new AdminProperties("", tempDir.resolve("custom-sources.json").toString(), null, null);
        ViewerAuthService viewerAuth = new ViewerAuthService(adminProps, mapper);
        AdminUsersService adminUsers = new AdminUsersService(adminProps, mapper, viewerAuth);

        var auth = viewerAuth.register(
                new RegisterInput("fan@example.com", "secret123", "Movie Fan", "brand"));
        var acc = viewerAuth.snapshotAccounts().get(0);
        adminUsers.onViewerLoggedIn(
                acc,
                System.currentTimeMillis(),
                "203.0.113.10",
                "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1",
                "VN"
        );
        var list = adminUsers.listUsers(null, null, null, 1, 20);
        assertThat(list.items()).hasSize(1);
        var summary = list.items().get(0);
        assertThat(summary.authProvider()).isEqualTo("local");
        assertThat(summary.hasPassword()).isTrue();
        assertThat(summary.currentDevice()).isEqualTo("iOS • Safari");

        var patched = adminUsers.updateUser(
                summary.shortId(),
                new UserPatchInput(true, "free", null, null, "none", "", null, "Ghi chu", "Movie Fan",
                        List.of("vien-tuong", "bi-an"), "Thích giải đố sci-fi"),
                "superadmin"
        );
        assertThat(patched.preferredGenres()).containsExactly("vien-tuong", "bi-an");
        assertThat(patched.effectiveGenres()).containsExactly("vien-tuong", "bi-an");
        assertThat(patched.personalityLabel()).isEqualTo("Thích giải đố sci-fi");

        PersonaRules savedRules = adminUsers.updatePersonaRules(
                new PersonaRules(false, List.of("hai-huoc"), List.of("tam-ly"), List.of("kinh-di"), "Chỉnh từ Admin"));
        assertThat(savedRules.autoInferFromHistory()).isFalse();
        assertThat(savedRules.mobileDefaultGenres()).containsExactly("hai-huoc");

        var rec = adminUsers.recommendForViewer(auth.user().id(), null);
        assertThat(rec.effectiveGenres()).containsExactly("vien-tuong", "bi-an");
        assertThat(rec.customBannerNote()).isEqualTo("Chỉnh từ Admin");

        var guestRec = adminUsers.recommendForViewer(null, "Mozilla/5.0 (Linux; Android 14) Chrome/120.0");
        assertThat(guestRec.deviceCategory()).isEqualTo("Mobile");
        assertThat(guestRec.effectiveGenres()).isNotEmpty();
    }
}
