package com.rapphim.warehouse.service;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.model.AdultDomainModels.CropBox;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.social.SocialService;
import com.rapphim.warehouse.adult.social.SocialService.ProfilePatchInput;
import com.rapphim.warehouse.adult.social.SocialService.SocialProfileView;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ViewerAuthService.ProfileUpdateInput;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.ViewerAuthService.ViewerProfileView;
import com.rapphim.warehouse.service.admin.AdminUsersModels.UserPatchInput;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.mock.web.MockMultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu Spec 005: phan quyen avatar/background/GIF theo Free, VIP, Mod va Admin gifAllowed,
 * luu toa do cat (CropBox) va dong bo thong tin ca nhan Image-3 giua ViewerAuthService va SocialService.
 */
class ViewerAvatarGifPermissionTest {

    @TempDir
    Path tempDir;

    @Test
    void enforcesAvatarBgGifPermissionsAndSyncsCropAndProfileFields() {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties adminProps = new AdminProperties(
                null,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        AdultProperties adultProps = AdultProperties.defaults();
        AdultWarehouseStore adultStore = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
        AdultSettingsService adultSettings = new AdultSettingsService(
                tempDir.resolve("adult-settings.json"), mapper, adultProps);

        AtomicReference<AdminUsersService> adminUsersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(
                adminProps,
                mapper,
                lazyProvider(adminUsersRef::get),
                null,
                lazyProvider(() -> adultStore)
        );
        AdminUsersService adminUsers = new AdminUsersService(adminProps, mapper, viewerAuth);
        adminUsersRef.set(adminUsers);

        SocialService socialService = new SocialService(
                adultStore,
                adultSettings,
                viewerAuth,
                null,
                lazyProvider(() -> adminUsers),
                null
        );

        MockMultipartFile pngAvatar = new MockMultipartFile("file", "avatar.png", "image/png", samplePngBytes());
        MockMultipartFile gifAvatar = new MockMultipartFile("file", "avatar.gif", "image/gif", sampleGifBytes());
        MockMultipartFile pngBg = new MockMultipartFile("file", "bg.png", "image/png", samplePngBytes());
        MockMultipartFile gifBg = new MockMultipartFile("file", "bg.gif", "image/gif", sampleGifBytes());

        // 1. Free user: Static avatar OK + crop metadata; GIF avatar & background bi tu choi
        var freeRes = viewerAuth.register(new RegisterInput(
                "free@example.com", "Secret123", "Secret123", "Free User", "blue", "1998-01-20"));
        ViewerProfileView freeStatic = viewerAuth.saveAvatar(freeRes.token(), pngAvatar, 32.5, 64.0, 1.8);
        assertFalse(freeStatic.avatarUrl().isBlank());
        assertEquals(32.5, freeStatic.avatarCrop().x(), 0.01);
        assertEquals(64.0, freeStatic.avatarCrop().y(), 0.01);
        assertEquals(1.8, freeStatic.avatarCrop().scale(), 0.01);

        IllegalArgumentException freeGifEx = assertThrows(IllegalArgumentException.class,
                () -> viewerAuth.saveAvatar(freeRes.token(), gifAvatar));
        assertTrue(freeGifEx.getMessage().contains("GIF"));

        assertThrows(IllegalArgumentException.class,
                () -> viewerAuth.saveBackground(freeRes.token(), pngBg));

        // 2. VIP user: Static BG OK + crop metadata; GIF avatar/BG bi tu choi khi gifAllowed = false
        var vipRes = viewerAuth.register(new RegisterInput(
                "vip@example.com", "Secret123", "Secret123", "Vip User", "purple", "1994-06-15"));
        adminUsers.onViewerLoggedIn(
                viewerAuth.findAccountById(vipRes.user().id()),
                0L, "127.0.0.1", "JUnit", "VN");
        String vipShortId = adminUsers.shortIdForUser(vipRes.user().id());
        String futureVip = Instant.now().plus(30, ChronoUnit.DAYS).toString();
        adminUsers.updateUser(vipShortId, new UserPatchInput(
                null, "vip", futureVip, false, null, null, null, null, null, null, null, null, false
        ), "admin");

        ViewerProfileView vipBgSaved = viewerAuth.saveBackground(vipRes.token(), pngBg, 40.0, 55.0, 2.2);
        assertFalse(vipBgSaved.vipBgUrl().isBlank());
        assertEquals(40.0, vipBgSaved.bgCrop().x(), 0.01);
        assertEquals(2.2, vipBgSaved.bgCrop().scale(), 0.01);

        assertThrows(IllegalArgumentException.class,
                () -> viewerAuth.saveAvatar(vipRes.token(), gifAvatar));
        assertThrows(IllegalArgumentException.class,
                () -> viewerAuth.saveBackground(vipRes.token(), gifBg));

        // Admin cap quyen gifAllowed = true cho VIP -> GIF avatar & BG thanh cong
        adminUsers.updateGifAllowedByUserId(vipShortId, true, "admin");
        ViewerProfileView vipGifAvatar = viewerAuth.saveAvatar(vipRes.token(), gifAvatar, 45.0, 50.0, 1.5);
        assertTrue(vipGifAvatar.gifAllowed());
        assertTrue(vipGifAvatar.avatarUrl().endsWith(".gif"));
        ViewerProfileView vipGifBg = viewerAuth.saveBackground(vipRes.token(), gifBg, 10.0, 20.0, 1.25);
        assertTrue(vipGifBg.vipBgUrl().endsWith(".gif"));

        // 3. Mod user: GIF avatar & GIF BG thanh cong mac dinh
        var modRes = viewerAuth.register(new RegisterInput(
                "mod@example.com", "Secret123", "Secret123", "Mod User", "green", "1992-03-10"));
        adminUsers.onViewerLoggedIn(
                viewerAuth.findAccountById(modRes.user().id()),
                0L, "127.0.0.1", "JUnit", "VN");
        String modShortId = adminUsers.shortIdForUser(modRes.user().id());
        adminUsers.updateUser(modShortId, new UserPatchInput(
                null, null, null, false, null, null, null, null, null, null, null, "mod", null
        ), "admin");
        assertTrue(viewerAuth.saveAvatar(modRes.token(), gifAvatar).avatarUrl().endsWith(".gif"));
        assertTrue(viewerAuth.saveBackground(modRes.token(), gifBg).vipBgUrl().endsWith(".gif"));

        // 4. Dong bo Image-3 & bannerUrl qua SocialService
        String longBio = "Tieu su dai hon 400 ky tu ".repeat(25);
        SocialProfileView myUpdated = socialService.updateProfile(vipRes.user().id(), new ProfilePatchInput(
                "vip_creator",
                longBio,
                "Việt Nam",
                "TP. Hồ Chí Minh",
                "Nữ",
                "Độc thân",
                "Song tính",
                "1994-06-15",
                new CropBox(12.0, 34.0, 1.75),
                new CropBox(66.0, 77.0, 2.0),
                false,
                "Vip Updated"
        ));
        assertTrue(myUpdated.bio().length() > 400);
        assertEquals("Việt Nam", myUpdated.country());
        assertEquals("TP. Hồ Chí Minh", myUpdated.city());
        assertEquals("1994-06-15", myUpdated.dob());
        assertTrue(myUpdated.adultVerified());
        assertEquals(vipGifBg.vipBgUrl(), myUpdated.bannerUrl());
        assertEquals(12.0, myUpdated.avatarCrop().x(), 0.01);

        // Trang cong khai an dob goc nhung giu bannerUrl va adultVerified
        SocialProfileView publicView = socialService.getUserByHandle(freeRes.user().id(), "vip_creator");
        assertNull(publicView.dob());
        assertTrue(publicView.adultVerified());
        assertEquals(vipGifBg.vipBgUrl(), publicView.bannerUrl());
        assertEquals("Việt Nam", publicView.country());

        // Kiem tra ViewerAuthService nhan dung thong tin da dong bo
        ViewerProfileView authView = viewerAuth.me(vipRes.token());
        assertEquals("Vip Updated", authView.name());
        assertEquals("Việt Nam", authView.country());
        assertEquals("Song tính", authView.sexualOrientation());
    }

    private static <T> ObjectProvider<T> lazyProvider(Supplier<T> supplier) {
        return new ObjectProvider<>() {
            @Override public T getObject(Object... args) { return supplier.get(); }
            @Override public T getIfAvailable() { return supplier.get(); }
            @Override public T getIfUnique() { return supplier.get(); }
            @Override public T getObject() { return supplier.get(); }
        };
    }

    private static byte[] samplePngBytes() {
        return new byte[]{(byte) 0x89, 'P', 'N', 'G', 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13, 'I', 'H', 'D', 'R'};
    }

    private static byte[] sampleGifBytes() {
        return new byte[]{'G', 'I', 'F', '8', '9', 'a', 1, 0, 1, 0, (byte) 0x80, 0, 0, 0, 0, 0};
    }
}
