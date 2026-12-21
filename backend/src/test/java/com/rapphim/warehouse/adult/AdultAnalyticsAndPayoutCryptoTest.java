package com.rapphim.warehouse.adult;

import com.rapphim.warehouse.adult.config.AdultProperties;
import com.rapphim.warehouse.adult.discovery.AdultDiscoveryService;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.AdminPayoutEditInput;
import com.rapphim.warehouse.adult.leaderboard.AdultLeaderboardService.PayoutCreateInput;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.SocialProfileRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.UploaderApplicationRecord;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettingsPatch;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.BankChannel;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.CryptoChannel;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.PayoutChannelsPatch;
import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import tools.jackson.databind.ObjectMapper;

import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.function.Supplier;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu Spec 004 & 006: thong ke Creator Realtime (today/7d/30d/365d), theo doi kenh,
 * chan ngan hang/kenh crypto bi Admin tat, tinh estimatedCrypto va Admin sua don rut.
 */
class AdultAnalyticsAndPayoutCryptoTest {

    @TempDir
    Path tempDir;

    @Test
    void tracksCreatorAnalyticsAndEnforcesBankAndCryptoPayouts() {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties adminProps = new AdminProperties(
                null,
                tempDir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5),
                Duration.ofSeconds(10)
        );
        AdultProperties adultProps = AdultProperties.defaults();
        AdultWarehouseStore store = new AdultWarehouseStore(tempDir.resolve("adult-warehouse.json"), mapper);
        AdultSettingsService settingsService = new AdultSettingsService(
                tempDir.resolve("adult-settings.json"), mapper, adultProps);
        settingsService.updateSettings(new AdultSettingsPatch(
                true, true, true, true, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null,
                null, null, null, null, null, null, null, null, null, null, null,
                5_000L, 50_000L
        ));

        ViewerAuthService viewerAuth = new ViewerAuthService(adminProps, mapper);
        var creator = viewerAuth.register(new RegisterInput(
                "creator@example.com", "Secret123", "Secret123", "Creator Channel", "brand", "1993-02-14"));
        var viewer1 = viewerAuth.register(new RegisterInput(
                "alice@example.com", "Secret123", "Secret123", "Alice Fan", "blue", "1997-08-01"));
        var viewer2 = viewerAuth.register(new RegisterInput(
                "bob@example.com", "Secret123", "Secret123", "Bob Watcher", "green", "1998-09-02"));

        String now = Instant.now().toString();
        long videoId = store.write(m -> {
            m.socialProfiles.add(new SocialProfileRecord(
                    creator.user().id(), "creator_one", "Bio", "public", "everyone", "everyone", true, null, now, now));
            m.socialProfiles.add(new SocialProfileRecord(
                    viewer1.user().id(), "alice_fan", "", "public", "everyone", "everyone", true, null, now, now));
            m.applications.add(new UploaderApplicationRecord(
                    m.nextApplicationId++, creator.user().id(), "creator@example.com", "Creator Channel",
                    "", "", "approved", true, 0, "admin", "", now, now, now, now));
            long vid = m.nextVideoId++;
            m.videos.add(new AdultVideoRecord(
                    vid, "creator-clip-" + vid, "REELS", "Creator Clip", "Desc", "reels", List.of(),
                    creator.user().id(), "user_upload", "PUBLISHED",
                    120, 720, 1280, "vertical", 5000L, null,
                    "", "", "adult-public/clip-" + vid + "/", "", "", "", "index.m3u8",
                    false, List.of(), 1, "t", "", true,
                    true, true, true, true, "", "", "",
                    200_000L, 10L, 0L, 0L, now, now, now
            ));
            return vid;
        });

        AdultLeaderboardService leaderboardService = new AdultLeaderboardService(
                store, settingsService, lazyProvider(() -> viewerAuth), null, mapper);
        AdultDiscoveryService discoveryService = new AdultDiscoveryService(
                store, settingsService, lazyProvider(() -> viewerAuth), lazyProvider(() -> leaderboardService), null);

        // 1. Heartbeat ghi nhan watchSeconds + view + tokensEarned + comment + subscribe
        discoveryService.heartbeat(videoId, viewer1.user().id(), 65);
        discoveryService.heartbeat(videoId, viewer2.user().id(), 65);
        discoveryService.addComment(videoId, viewer1.user().id(), null, "Video rat hay!");

        var sub1 = discoveryService.toggleChannelSubscription(viewer1.user().id(), "creator_one", true);
        assertTrue(sub1.subscribed());
        assertEquals(1L, sub1.subscriberCount());
        var sub2 = discoveryService.toggleChannelSubscription(viewer2.user().id(), "creator_one", true);
        assertEquals(2L, sub2.subscriberCount());

        for (String range : List.of("today", "7d", "30d", "365d")) {
            var analytics = discoveryService.getCreatorAnalytics(creator.user().id(), range, null);
            assertEquals(range, analytics.range());
            assertTrue(analytics.views() >= 2L);
            assertTrue(analytics.watchMinutes() >= 2L);
            assertTrue(analytics.tokens() > 0L);
            assertEquals(1L, analytics.comments());
            assertEquals(2L, analytics.subscribers());
            assertFalse(analytics.currentSeries().isEmpty());
            assertEquals(analytics.currentSeries().size(), analytics.previousSeries().size());
            assertEquals(1, analytics.topVideos().size());
            assertEquals(2, analytics.recentSubscribers().size());
        }

        var filteredAnalytics = discoveryService.getCreatorAnalytics(creator.user().id(), "7d", "alice");
        assertEquals(1, filteredAnalytics.recentSubscribers().size());
        assertEquals("alice_fan", filteredAnalytics.recentSubscribers().get(0).handle());

        // 2. Spec 006: Admin tat ngan hang MBBank & kenh USDT (TRC20), doi ty gia 25000
        List<BankChannel> nextBanks = settingsService.payoutChannelsConfig().banks().stream()
                .map(b -> "mbbank".equalsIgnoreCase(b.id()) ? new BankChannel(b.id(), b.name(), b.code(), false) : b)
                .toList();
        List<CryptoChannel> nextCrypto = settingsService.payoutChannelsConfig().cryptoChannels().stream()
                .map(c -> "usdt_trc20".equalsIgnoreCase(c.id())
                        ? new CryptoChannel(c.id(), c.label(), c.coin(), c.network(),
                                c.requiresUid(), c.requiresAddress(), c.requiresMemo(), c.minVnd(), c.feePct(), false)
                        : c)
                .toList();
        settingsService.updatePayoutChannels(new PayoutChannelsPatch(
                List.of("MoMo", "ZaloPay"), nextBanks, nextCrypto, 25_000L));

        var earningsBefore = leaderboardService.getMyEarnings(creator.user().id());
        assertTrue(earningsBefore.banks().stream().noneMatch(b -> "mbbank".equalsIgnoreCase(b.id())));
        assertTrue(earningsBefore.cryptoChannels().stream().noneMatch(c -> "usdt_trc20".equalsIgnoreCase(c.id())));
        assertEquals(25_000L, earningsBefore.cryptoVndRate());

        // Rut ve ngan hang bi tat -> bi tu choi
        assertThrows(IllegalArgumentException.class, () -> leaderboardService.requestPayout(
                creator.user().id(),
                new PayoutCreateInput(100_000L, "MBBank", "123456789", "CREATOR", "test",
                        "BANK", "mbbank", null, null, null)
        ));

        // Rut ve kenh Crypto bi tat -> bi tu choi
        assertThrows(IllegalArgumentException.class, () -> leaderboardService.requestPayout(
                creator.user().id(),
                new PayoutCreateInput(100_000L, "USDT (TRC20)", "TAbcd123456", "CREATOR", "test",
                        "CRYPTO", "usdt_trc20", "TRC20", "USDT", null)
        ));

        // Rut ve ngan hang Vietcombank dang bat -> thanh cong
        var afterBank = leaderboardService.requestPayout(
                creator.user().id(),
                new PayoutCreateInput(100_000L, "Vietcombank", "0011001234567", "CREATOR CHANNEL", "Bank payout",
                        "BANK", "vcb", null, null, null)
        );
        assertEquals("BANK", afterBank.payoutEntries().get(0).payoutMethod());

        // Rut ve Crypto Binance Pay dang bat -> tinh dung estimatedCrypto = 250_000 / 25_000 = 10.0 USDT
        var afterCrypto = leaderboardService.requestPayout(
                creator.user().id(),
                new PayoutCreateInput(250_000L, "Binance Pay / UID", "889900112", "CREATOR CHANNEL", "Crypto payout",
                        "CRYPTO", "binance_pay", "BINANCE_PAY", "USDT", "")
        );
        var cryptoRec = afterCrypto.payoutEntries().get(0);
        assertEquals("CRYPTO", cryptoRec.payoutMethod());
        assertEquals(10.0, cryptoRec.estimatedCrypto(), 0.0001);
        assertEquals(25_000.0, cryptoRec.cryptoVndRate(), 0.01);

        // 3. Admin sua so tien, txHash, trang thai va ghi chu don rut Crypto
        var edited = leaderboardService.adminEditPayout(
                cryptoRec.id(),
                new AdminPayoutEditInput(
                        300_000L, null, "889900999", null, null, null, "memo1", "0xtxhash999", "PAID", "Da chuyen USDT"),
                "finance-admin"
        );
        assertEquals(300_000L, edited.amountVnd());
        assertEquals(12.0, edited.estimatedCrypto(), 0.0001);
        assertEquals("0xtxhash999", edited.txHash());
        assertEquals("PAID", edited.status());
        assertEquals("Da chuyen USDT", edited.adminNote());
    }

    private static <T> ObjectProvider<T> lazyProvider(Supplier<T> supplier) {
        return new ObjectProvider<>() {
            @Override public T getObject(Object... args) { return supplier.get(); }
            @Override public T getIfAvailable() { return supplier.get(); }
            @Override public T getIfUnique() { return supplier.get(); }
            @Override public T getObject() { return supplier.get(); }
        };
    }
}
