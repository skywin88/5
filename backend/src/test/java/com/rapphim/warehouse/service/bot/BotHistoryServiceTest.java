package com.rapphim.warehouse.service.bot;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.config.TmdbProperties;
import com.rapphim.warehouse.config.ZCloudProperties;
import com.rapphim.warehouse.service.SettingsService;
import com.rapphim.warehouse.service.ViewerAuthService;
import com.rapphim.warehouse.service.ViewerAuthService.RegisterInput;
import com.rapphim.warehouse.service.admin.AdminUsersService;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotChatRequest;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotChatResponse;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotHistoryView;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotMessage;
import com.rapphim.warehouse.service.bot.BotHistoryService.BotQuotaExceededException;
import com.rapphim.warehouse.service.bot.BotHistoryService.MovieContextItem;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.beans.factory.ObjectProvider;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.Authenticator;
import java.net.CookieHandler;
import java.net.ProxySelector;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpHeaders;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.Executor;
import java.util.concurrent.Flow;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Supplier;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLParameters;
import javax.net.ssl.SSLSession;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Kiem thu lich su tro ly AI: co lap theo tai khoan va scope (main/adult), TTL 48h,
 * tran 25 tin, han muc 30/80 luot moi ngay, parse steps[] va KHONG tru han muc khi loi.
 */
class BotHistoryServiceTest {

    private static final String TEST_KEY = "dummy-gemini-key-test-only";
    private static final String STEPS_OK_JSON =
            "{\"steps\":[{\"type\":\"thought\",\"content\":[{\"type\":\"text\",\"text\":\"dang phan tich\"}]},"
                    + "{\"type\":\"model_output\",\"content\":[{\"type\":\"text\",\"text\":\"Goi y phim that cho ban\"}]}]}";

    private static AdminProperties propsFor(Path dir) {
        return new AdminProperties("", dir.resolve("custom-sources.json").toString(),
                Duration.ofSeconds(5), Duration.ofSeconds(10));
    }

    private static final class MutableClock extends Clock {
        private Instant instant;

        MutableClock(Instant initial) {
            this.instant = initial;
        }

        void advance(Duration delta) {
            this.instant = this.instant.plus(delta);
        }

        @Override
        public ZoneOffset getZone() {
            return ZoneOffset.UTC;
        }

        @Override
        public Clock withZone(java.time.ZoneId zone) {
            return this;
        }

        @Override
        public Instant instant() {
            return instant;
        }
    }

    private static final class SimpleProvider<T> implements ObjectProvider<T> {
        private final Supplier<T> supplier;

        SimpleProvider(Supplier<T> supplier) {
            this.supplier = supplier;
        }

        @Override
        public T getObject() {
            return supplier.get();
        }

        @Override
        public T getObject(Object... args) {
            return supplier.get();
        }

        @Override
        public T getIfAvailable() {
            return supplier.get();
        }

        @Override
        public T getIfUnique() {
            return supplier.get();
        }
    }

    @Test
    void coLapLichSuGiuaHaiTaiKhoanVaXoaRieng(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        Path historyFile = dir.resolve("bot-history.json");
        RecordingHttpClient http = new RecordingHttpClient(200, STEPS_OK_JSON);
        BotHistoryService svc = new BotHistoryService(
                historyFile, mapper, null, TEST_KEY, "gemini-4-hydrogen", http, Clock.systemUTC());

        BotChatResponse resA = svc.chat("user-a", new BotChatRequest("Goi y phim hai", List.of()));
        BotChatResponse resB = svc.chat("user-b", new BotChatRequest("Goi y phim kinh di", List.of()));

        assertFalse(resA.fallback());
        assertNull(resA.errorCode());
        assertEquals("Goi y phim that cho ban", resA.reply());
        assertEquals(2, resA.messages().size());
        assertEquals(2, resB.messages().size());
        assertEquals(BotHistoryService.DAILY_LIMIT_FREE - 1, resA.remainingQuota());
        assertEquals(BotHistoryService.DAILY_LIMIT_FREE, resA.dailyLimit());
        assertFalse(resA.isVip());
        assertEquals(48, resA.ttlHours());

        BotHistoryView viewA = svc.getHistory("user-a");
        BotHistoryView viewB = svc.getHistory("user-b");
        assertEquals(List.of("Goi y phim hai", "Goi y phim that cho ban"),
                viewA.messages().stream().map(BotMessage::content).toList());
        assertEquals(List.of("Goi y phim kinh di", "Goi y phim that cho ban"),
                viewB.messages().stream().map(BotMessage::content).toList());
        assertEquals(48, viewA.ttlHours());
        assertNull(viewA.reply());
        assertFalse(viewA.fallback());
        assertNull(viewA.errorCode());

        // Xoa lich su user-a khong anh huong user-b va khong reset han muc ngay
        BotHistoryView clearedA = svc.clearHistory("user-a");
        assertTrue(clearedA.messages().isEmpty());
        assertEquals(BotHistoryService.DAILY_LIMIT_FREE - 1, clearedA.remainingQuota());
        assertEquals(2, svc.getHistory("user-b").messages().size());

        // Khoi dong lai van doc duoc tu dia
        assertTrue(Files.exists(historyFile));
        BotHistoryService reloaded = new BotHistoryService(
                historyFile, mapper, null, TEST_KEY, "gemini-4-hydrogen", http, Clock.systemUTC());
        assertTrue(reloaded.getHistory("user-a").messages().isEmpty());
        assertEquals(2, reloaded.getHistory("user-b").messages().size());
    }

    @Test
    void coLapHoanToanGiuaScopeMainVaAdult(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        Path historyFile = dir.resolve("bot-history.json");
        RecordingHttpClient http = new RecordingHttpClient(200, STEPS_OK_JSON);
        BotHistoryService svc = new BotHistoryService(
                historyFile, mapper, null, TEST_KEY, "gemini-4-hydrogen", http, Clock.systemUTC());

        MovieContextItem adultItem = new MovieContextItem(
                "Video Adult 18+", "video-adult-1", "adult", "2026", "hentai", "HD",
                null, null, null, "Hentai moi", "/phim18/xem/video-adult-1");
        MovieContextItem leakedIntoMain = new MovieContextItem(
                "Leaked 18+", "leaked-18", "adult", "2026", "18+", "HD",
                null, null, null, "leak", "/phim18/xem/leaked-18");
        MovieContextItem safeMainItem = new MovieContextItem(
                "Mai", "mai", "kkphim", "2024", "Tinh cam", "FHD",
                "8.1", "Vietsub", "Full", "Phim tam ly", "/phim/mai");

        // 1. Main phai loc bo context 18+ va an token /phim18 trong prompt
        BotChatResponse mainRes = svc.chat("user-iso",
                new BotChatRequest("Xem gi hom nay /phim18", List.of(leakedIntoMain, safeMainItem), "main"));
        assertFalse(mainRes.fallback());
        String mainPrompt = http.lastBody.get();
        assertTrue(mainPrompt.contains("Mai"));
        assertTrue(mainPrompt.contains("Diem: 8.1"));
        assertTrue(mainPrompt.contains("Vietsub"));
        assertTrue(mainPrompt.contains("Full"));
        assertFalse(mainPrompt.contains("leaked-18"));
        assertFalse(mainPrompt.contains("/phim18/xem/"));

        // 2. Adult giu context rieng trong bucket :adult, KHONG tran sang main
        BotChatResponse adultRes = svc.chat("user-iso",
                new BotChatRequest("Hentai xem nhieu", List.of(adultItem), "adult"));
        assertFalse(adultRes.fallback());
        String adultPrompt = http.lastBody.get();
        assertTrue(adultPrompt.contains("Video Adult 18+"));
        assertTrue(adultPrompt.contains("Danh sach video 18+ tham khao"));

        BotHistoryView mainView = svc.getHistory("user-iso", "main");
        BotHistoryView adultView = svc.getHistory("user-iso", "adult");
        assertEquals(2, mainView.messages().size());
        assertEquals(2, adultView.messages().size());
        assertTrue(mainView.messages().get(0).content().contains("Xem gi hom nay"));
        assertFalse(mainView.messages().get(0).content().contains("Hentai"));
        assertTrue(adultView.messages().get(0).content().contains("Hentai xem nhieu"));

        // 3. Xoa lich su adult khong anh huong main
        BotHistoryView clearedAdult = svc.clearHistory("user-iso", "adult");
        assertTrue(clearedAdult.messages().isEmpty());
        assertEquals(2, svc.getHistory("user-iso", "main").messages().size());
    }

    @Test
    void tuDongXoaTinQua48Gio(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        Path historyFile = dir.resolve("bot-history.json");
        Instant start = Instant.parse("2026-12-20T10:00:00Z");
        MutableClock clock = new MutableClock(start);
        RecordingHttpClient http = new RecordingHttpClient(200, STEPS_OK_JSON);

        BotHistoryService svc = new BotHistoryService(
                historyFile, mapper, null, TEST_KEY, "gemini-4-hydrogen", http, clock);
        svc.chat("user-ttl", new BotChatRequest("Tin cu", List.of()));

        clock.advance(Duration.ofHours(47));
        assertEquals(2, svc.getHistory("user-ttl").messages().size());

        svc.chat("user-ttl", new BotChatRequest("Tin moi", List.of()));
        assertEquals(4, svc.getHistory("user-ttl").messages().size());

        // Qua 48h tinh tu "Tin cu" nhung chua qua 48h tinh tu "Tin moi"
        clock.advance(Duration.ofHours(2));
        BotHistoryView afterPrune = svc.getHistory("user-ttl");
        assertEquals(2, afterPrune.messages().size());
        assertEquals("Tin moi", afterPrune.messages().get(0).content());

        // Qua tiep 47h nua -> het han toan bo
        clock.advance(Duration.ofHours(47));
        assertEquals(0, svc.getHistory("user-ttl").messages().size());
    }

    @Test
    void gioiHanToiDa25TinNhanMoiTaiKhoan(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        Path historyFile = dir.resolve("bot-history.json");
        AtomicInteger seq = new AtomicInteger(0);
        RecordingHttpClient http = new RecordingHttpClient(200,
                () -> "{\"steps\":[{\"type\":\"model_output\",\"content\":[{\"type\":\"text\",\"text\":\"Tra loi "
                        + seq.incrementAndGet() + "\"}]}]}");
        BotHistoryService svc = new BotHistoryService(
                historyFile, mapper, null, TEST_KEY, "gemini-4-hydrogen", http, Clock.systemUTC());

        for (int i = 1; i <= 15; i++) {
            svc.chat("user-cap", new BotChatRequest("Tin so " + i, List.of()));
        }

        BotHistoryView view = svc.getHistory("user-cap");
        assertEquals(25, view.messages().size());
        assertEquals("Tin so 15", view.messages().get(23).content());
        assertEquals("Tra loi 15", view.messages().get(24).content());
        assertEquals(BotHistoryService.DAILY_LIMIT_FREE - 15, view.remainingQuota());
    }

    @Test
    void hanMucNgay30ChoThuongVa80ChoVip(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        AtomicReference<AdminUsersService> usersRef = new AtomicReference<>();
        ViewerAuthService viewerAuth = new ViewerAuthService(props, mapper, new SimpleProvider<>(usersRef::get));
        AdminUsersService users = new AdminUsersService(props, mapper, viewerAuth);
        usersRef.set(users);

        var freeUser = viewerAuth.register(
                new RegisterInput("freebot@example.com", "Secret123", "Free Bot", "blue"),
                "198.51.100.1", "Chrome", "VN");
        var vipUser = viewerAuth.register(
                new RegisterInput("vipbot@example.com", "Secret123", "VIP Bot", "amber"),
                "198.51.100.2", "Chrome", "VN");
        users.grantVipByDays(users.shortIdForUser(vipUser.user().id()), 30, "VIP bot test", "boss");

        Instant start = Instant.parse("2026-12-21T03:00:00Z"); // 10:00 gio VN
        MutableClock clock = new MutableClock(start);
        RecordingHttpClient http = new RecordingHttpClient(200, STEPS_OK_JSON);
        BotHistoryService svc = new BotHistoryService(
                dir.resolve("bot-history.json"),
                mapper,
                new SimpleProvider<>(() -> users),
                TEST_KEY,
                "gemini-4-hydrogen",
                http,
                clock
        );

        // User thuong: duoc 30 luot, luot 31 nem BotQuotaExceededException
        for (int i = 0; i < 30; i++) {
            BotChatResponse r = svc.chat(freeUser.user().id(), new BotChatRequest("Hoi " + i, List.of()));
            assertEquals(30, r.dailyLimit());
            assertEquals(30 - i - 1, r.remainingQuota());
            assertFalse(r.fallback());
            assertNull(r.errorCode());
            assertFalse(r.isVip());
        }
        BotQuotaExceededException freeEx = assertThrows(BotQuotaExceededException.class,
                () -> svc.chat(freeUser.user().id(), new BotChatRequest("Qua han muc", List.of())));
        assertEquals(30, freeEx.getDailyLimit());

        // User VIP: duoc 80 luot, luot 81 nem BotQuotaExceededException
        assertTrue(svc.getHistory(vipUser.user().id()).isVip());
        for (int i = 0; i < 80; i++) {
            BotChatResponse r = svc.chat(vipUser.user().id(), new BotChatRequest("VIP hoi " + i, List.of()));
            assertEquals(80, r.dailyLimit());
            assertEquals(80 - i - 1, r.remainingQuota());
            assertTrue(r.isVip());
        }
        BotQuotaExceededException vipEx = assertThrows(BotQuotaExceededException.class,
                () -> svc.chat(vipUser.user().id(), new BotChatRequest("VIP qua han muc", List.of())));
        assertEquals(80, vipEx.getDailyLimit());

        // Sang ngay moi theo gio VN -> reset han muc ve 30/80
        clock.advance(Duration.ofHours(20));
        assertEquals(30, svc.getHistory(freeUser.user().id()).remainingQuota());
        assertEquals(80, svc.getHistory(vipUser.user().id()).remainingQuota());
    }

    @Test
    void parseInteractionsReplyHoTroStepsVaCacSchemaCu(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        BotHistoryService svc = new BotHistoryService(
                dir.resolve("bot-history.json"), mapper, null, "", "gemini-4-hydrogen", null, Clock.systemUTC());

        // Schema steps[] moi (uu tien model_output, bo qua thought)
        assertEquals("Goi y tu steps", svc.parseInteractionsReply(
                "{\"steps\":[{\"type\":\"thought\",\"content\":[{\"type\":\"text\",\"text\":\"dang nghi\"}]},"
                        + "{\"type\":\"model_output\",\"content\":[{\"type\":\"text\",\"text\":\"Goi y tu steps\"}]}]}"));

        // Fallback steps[] khi khong co model_output ro rang nhung van bo qua thought/user_input
        assertEquals("Buoc cuoi hop le", svc.parseInteractionsReply(
                "{\"steps\":[{\"type\":\"user_input\",\"content\":[{\"type\":\"text\",\"text\":\"cau hoi\"}]},"
                        + "{\"type\":\"message\",\"content\":[{\"type\":\"text\",\"text\":\"Buoc cuoi hop le\"}]},"
                        + "{\"type\":\"thought\",\"content\":[{\"type\":\"text\",\"text\":\"suy nghi sau\"}]}]}"));

        // Legacy outputs[], output, text, candidates[]
        assertEquals("Gợi ý: Mai", svc.parseInteractionsReply(
                "{\"outputs\":[{\"type\":\"thought\",\"text\":\"dang nghi\"},{\"type\":\"text\",\"text\":\"Gợi ý: Mai\"}]}"));
        assertEquals("Xin chào", svc.parseInteractionsReply("{\"output\":\"Xin chào\"}"));
        assertEquals("Chào bạn", svc.parseInteractionsReply("{\"text\":\"Chào bạn\"}"));
        assertEquals("Từ candidate", svc.parseInteractionsReply(
                "{\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Từ candidate\"}]}}]}"));
        assertNull(svc.parseInteractionsReply("{\"steps\":[{\"type\":\"thought\",\"content\":[{\"type\":\"text\",\"text\":\"chi nghi\"}]}]}"));
        assertNull(svc.parseInteractionsReply("not-json"));
    }

    @Test
    void khongTruQuotaVaKhongLuuTinLoiKhiThieuKhoaHoacUpstreamLoi(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();

        // 1. Thieu khoa -> khong tru quota, khong luu tin nhan rong
        BotHistoryService noKeySvc = new BotHistoryService(
                dir.resolve("bot-nokey.json"), mapper, null, "   ", "gemini-4-hydrogen", null, Clock.systemUTC());
        BotChatResponse noKeyRes = noKeySvc.chat("user-nokey", new BotChatRequest("Phim tam ly nao hay?", List.of()));
        assertNull(noKeyRes.reply());
        assertTrue(noKeyRes.fallback());
        assertEquals("BOT_KEY_MISSING", noKeyRes.errorCode());
        assertEquals(30, noKeyRes.remainingQuota());
        assertEquals(30, noKeyRes.dailyLimit());
        assertFalse(noKeyRes.isVip());
        assertEquals(48, noKeyRes.ttlHours());
        assertTrue(noKeyRes.messages().isEmpty());
        assertEquals(30, noKeySvc.getHistory("user-nokey").remainingQuota());

        // 2. Upstream HTTP 500 -> khong tru quota, khong luu tin nhan mo coi
        RecordingHttpClient failHttp = new RecordingHttpClient(500,
                "{\"error\":{\"status\":\"INTERNAL\",\"message\":\"Loi tam thoi " + TEST_KEY + "\"}}");
        BotHistoryService failSvc = new BotHistoryService(
                dir.resolve("bot-fail.json"), mapper, null, TEST_KEY, "gemini-4-hydrogen", failHttp, Clock.systemUTC());
        BotChatResponse failRes = failSvc.chat("user-fail", new BotChatRequest("Goi y phim", List.of()));
        assertNull(failRes.reply());
        assertTrue(failRes.fallback());
        assertEquals(BotHistoryService.ERROR_UPSTREAM, failRes.errorCode());
        assertEquals(30, failRes.remainingQuota());
        assertTrue(failRes.messages().isEmpty());
        assertEquals(Duration.ofSeconds(30), failHttp.lastTimeout.get());

        // 3. Upstream HTTP 200 nhung JSON khong parse duoc -> khong tru quota
        RecordingHttpClient badJsonHttp = new RecordingHttpClient(200, "not-valid-json");
        BotHistoryService badJsonSvc = new BotHistoryService(
                dir.resolve("bot-badjson.json"), mapper, null, TEST_KEY, "gemini-4-hydrogen", badJsonHttp, Clock.systemUTC());
        BotChatResponse badJsonRes = badJsonSvc.chat("user-badjson", new BotChatRequest("Goi y phim", List.of()));
        assertNull(badJsonRes.reply());
        assertTrue(badJsonRes.fallback());
        assertEquals(BotHistoryService.ERROR_UPSTREAM, badJsonRes.errorCode());
        assertEquals(30, badJsonRes.remainingQuota());
        assertTrue(badJsonRes.messages().isEmpty());

        // 4. Prune expired hoat dong tren du lieu hop le
        RecordingHttpClient okHttp = new RecordingHttpClient(200, STEPS_OK_JSON);
        BotHistoryService okSvc = new BotHistoryService(
                dir.resolve("bot-prune.json"), mapper, null, TEST_KEY, "gemini-4-hydrogen", okHttp, Clock.systemUTC());
        okSvc.chat("user-prune", new BotChatRequest("Phim hay", List.of()));
        assertEquals(2, okSvc.getHistory("user-prune").messages().size());
        assertEquals(2, okSvc.pruneExpired(Instant.now().plus(49, ChronoUnit.HOURS)));
        assertEquals(0, okSvc.getHistory("user-prune").messages().size());
    }

    @Test
    void uuTienKhoaVaModelTuSettingsServiceKhongLoBiMatVaLuiVeEnvKhiRong(@TempDir Path dir) {
        ObjectMapper mapper = new ObjectMapper();
        AdminProperties props = propsFor(dir);
        ZCloudProperties zcloud = new ZCloudProperties("", "", "", "", Duration.ofHours(6), 1000);
        TmdbProperties tmdb = new TmdbProperties("", "", "", "", "vi-VN");
        SettingsService settings = new SettingsService(props, zcloud, tmdb, mapper);

        String cmsFakeKey = "cms-dummy-gemini-key-test";
        String envFakeKey = "env-dummy-gemini-key-test";
        settings.put(SettingsService.GEMINI_API_KEY, cmsFakeKey);
        settings.put(SettingsService.GEMINI_MODEL, "gemini-cms-custom");

        Map<String, Map<String, Object>> status = settings.status();
        assertEquals(true, status.get(SettingsService.GEMINI_API_KEY).get("set"));
        assertEquals("cms", status.get(SettingsService.GEMINI_API_KEY).get("source"));
        assertFalse(status.get(SettingsService.GEMINI_API_KEY).containsKey("value"));
        assertFalse(status.toString().contains(cmsFakeKey));
        assertEquals(true, status.get(SettingsService.GEMINI_MODEL).get("set"));
        assertEquals("cms", status.get(SettingsService.GEMINI_MODEL).get("source"));

        SettingsService reloadedSettings = new SettingsService(props, zcloud, tmdb, mapper);
        assertEquals(cmsFakeKey, reloadedSettings.geminiApiKey());
        assertEquals("gemini-cms-custom", reloadedSettings.geminiModel());

        RecordingHttpClient http = new RecordingHttpClient(200, "{\"text\":\"Xin chao tu stub\"}");
        BotHistoryService svc = new BotHistoryService(
                dir.resolve("bot-history.json"),
                mapper,
                null,
                new SimpleProvider<>(() -> reloadedSettings),
                envFakeKey,
                "gemini-env-fallback",
                http,
                Clock.systemUTC()
        );

        // 1. SettingsService co gia tri -> uu tien hon env/property, payload gon sach chi co model + input
        BotChatResponse fromCms = svc.chat("user-settings", new BotChatRequest("Goi y phim", List.of()));
        assertFalse(fromCms.fallback());
        assertEquals("Xin chao tu stub", fromCms.reply());
        assertEquals(cmsFakeKey, http.lastApiKeyHeader.get());
        assertTrue(http.lastBody.get().contains("\"model\":\"gemini-cms-custom\""));
        assertTrue(http.lastBody.get().contains("\"input\":"));
        assertFalse(http.lastBody.get().contains("thinkingConfig"));

        // 2. Xoa trong SettingsService -> lui ve env/property
        reloadedSettings.put(SettingsService.GEMINI_API_KEY, "   ");
        reloadedSettings.put(SettingsService.GEMINI_MODEL, "");
        assertEquals(false, reloadedSettings.status().get(SettingsService.GEMINI_API_KEY).get("set"));
        assertEquals("none", reloadedSettings.status().get(SettingsService.GEMINI_API_KEY).get("source"));

        BotChatResponse fromEnv = svc.chat("user-settings", new BotChatRequest("Goi y tiep", List.of()));
        assertFalse(fromEnv.fallback());
        assertEquals(envFakeKey, http.lastApiKeyHeader.get());
        assertTrue(http.lastBody.get().contains("\"model\":\"gemini-env-fallback\""));
    }

    private static final class RecordingHttpClient extends HttpClient {
        private final int statusCode;
        private final Supplier<String> responseSupplier;
        final AtomicReference<String> lastApiKeyHeader = new AtomicReference<>();
        final AtomicReference<String> lastBody = new AtomicReference<>();
        final AtomicReference<Duration> lastTimeout = new AtomicReference<>();

        RecordingHttpClient(int statusCode, String responseBody) {
            this(statusCode, () -> responseBody);
        }

        RecordingHttpClient(int statusCode, Supplier<String> responseSupplier) {
            this.statusCode = statusCode;
            this.responseSupplier = responseSupplier;
        }

        private String readBody(HttpRequest request) {
            if (request.bodyPublisher().isEmpty()) {
                return "";
            }
            StringBuilder sb = new StringBuilder();
            request.bodyPublisher().get().subscribe(new Flow.Subscriber<>() {
                @Override
                public void onSubscribe(Flow.Subscription subscription) {
                    subscription.request(Long.MAX_VALUE);
                }

                @Override
                public void onNext(ByteBuffer item) {
                    byte[] bytes = new byte[item.remaining()];
                    item.get(bytes);
                    sb.append(new String(bytes, StandardCharsets.UTF_8));
                }

                @Override
                public void onError(Throwable throwable) {}

                @Override
                public void onComplete() {}
            });
            return sb.toString();
        }

        @Override
        @SuppressWarnings("unchecked")
        public <T> HttpResponse<T> send(HttpRequest request, HttpResponse.BodyHandler<T> responseBodyHandler)
                throws IOException {
            lastApiKeyHeader.set(request.headers().firstValue("x-goog-api-key").orElse(null));
            lastBody.set(readBody(request));
            lastTimeout.set(request.timeout().orElse(null));
            String body = responseSupplier.get();
            return (HttpResponse<T>) new HttpResponse<String>() {
                @Override public int statusCode() { return statusCode; }
                @Override public HttpRequest request() { return request; }
                @Override public Optional<HttpResponse<String>> previousResponse() { return Optional.empty(); }
                @Override public HttpHeaders headers() { return HttpHeaders.of(Map.of(), (a, b) -> true); }
                @Override public String body() { return body; }
                @Override public Optional<SSLSession> sslSession() { return Optional.empty(); }
                @Override public URI uri() { return request.uri(); }
                @Override public Version version() { return Version.HTTP_1_1; }
            };
        }

        @Override
        public <T> CompletableFuture<HttpResponse<T>> sendAsync(
                HttpRequest request, HttpResponse.BodyHandler<T> responseBodyHandler) {
            throw new UnsupportedOperationException();
        }

        @Override
        public <T> CompletableFuture<HttpResponse<T>> sendAsync(
                HttpRequest request,
                HttpResponse.BodyHandler<T> responseBodyHandler,
                HttpResponse.PushPromiseHandler<T> pushPromiseHandler) {
            throw new UnsupportedOperationException();
        }

        @Override public Optional<CookieHandler> cookieHandler() { return Optional.empty(); }
        @Override public Optional<Duration> connectTimeout() { return Optional.empty(); }
        @Override public Redirect followRedirects() { return Redirect.NEVER; }
        @Override public Optional<ProxySelector> proxy() { return Optional.empty(); }
        @Override public SSLContext sslContext() { return null; }
        @Override public SSLParameters sslParameters() { return new SSLParameters(); }
        @Override public Optional<Authenticator> authenticator() { return Optional.empty(); }
        @Override public Version version() { return Version.HTTP_1_1; }
        @Override public Optional<Executor> executor() { return Optional.empty(); }
    }
}
