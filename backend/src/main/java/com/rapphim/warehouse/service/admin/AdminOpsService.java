package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AuditService;
import com.rapphim.warehouse.service.CustomSourceService;
import com.rapphim.warehouse.service.MovieViewService;
import com.rapphim.warehouse.service.SettingsService;
import com.rapphim.warehouse.service.admin.AdminOpsModels.BackupRestoreResult;
import com.rapphim.warehouse.service.admin.AdminOpsModels.CronJobState;
import com.rapphim.warehouse.service.admin.AdminOpsModels.CronUpdateInput;
import com.rapphim.warehouse.service.admin.AdminOpsModels.FirewallConfig;
import com.rapphim.warehouse.service.admin.AdminOpsModels.OpsOverview;
import com.rapphim.warehouse.service.admin.AdminOpsModels.PersistedOpsState;
import com.rapphim.warehouse.service.admin.AdminOpsModels.PublicSeoPayload;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SeoConfig;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigInput;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigStored;
import com.rapphim.warehouse.service.admin.AdminOpsModels.SmtpConfigView;
import com.rapphim.warehouse.service.admin.CmsMoviesModels.CmsMovie;
import com.rapphim.warehouse.service.admin.StreamingInfraModels.ScanLinksResult;
import jakarta.annotation.PreDestroy;
import jakarta.mail.MessagingException;
import jakarta.mail.internet.MimeMessage;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.mail.MailException;
import org.springframework.mail.javamail.JavaMailSenderImpl;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Properties;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;

import static com.rapphim.warehouse.service.admin.AdminOpsModels.MAX_CMS_PUBLIC_SLUGS;
import static com.rapphim.warehouse.service.admin.AdminOpsModels.clampInt;
import static com.rapphim.warehouse.service.admin.AdminOpsModels.cleanText;

/**
 * Quan ly van hanh he thong trong {@code ops-state.json}: SEO, Tuong lua/WAF,
 * 4 tac vu Cron co dinh, SMTP an mat khau va sao luu/khoi phuc ZIP.
 */
@Service
public class AdminOpsService {

    private static final Logger log = LoggerFactory.getLogger(AdminOpsService.class);

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final Supplier<AdminStateService> adminStateSup;
    private final Supplier<AdminUsersService> adminUsersSup;
    private final Supplier<StreamingInfraService> streamingInfraSup;
    private final Supplier<CmsMoviesService> cmsMoviesSup;
    private final Supplier<AdminAnalyticsService> analyticsSup;
    private final Supplier<AdminMonetizationService> monetizationSup;
    private final Supplier<CommunityForumService> forumSup;
    private final List<Runnable> extraReloaders;

    private final ScheduledExecutorService cronScheduler = Executors.newSingleThreadScheduledExecutor(r -> {
        Thread t = new Thread(r, "rapphim-ops-cron");
        t.setDaemon(true);
        return t;
    });
    private final ReentrantLock cronLock = new ReentrantLock();
    private volatile PersistedOpsState state;

    public AdminOpsService(AdminProperties adminProperties,
                           ObjectMapper mapper,
                           AdminStateService adminStateService,
                           AdminUsersService adminUsersService,
                           StreamingInfraService streamingInfraService,
                           CmsMoviesService cmsMoviesService) {
        this(adminProperties, mapper,
                () -> adminStateService, () -> adminUsersService,
                () -> streamingInfraService, () -> cmsMoviesService,
                () -> null, () -> null, () -> null, List.of(), false);
    }

    @Autowired
    public AdminOpsService(AdminProperties adminProperties,
                           ObjectMapper mapper,
                           ObjectProvider<AdminStateService> adminStateProvider,
                           ObjectProvider<AdminUsersService> adminUsersProvider,
                           ObjectProvider<StreamingInfraService> streamingInfraProvider,
                           ObjectProvider<CmsMoviesService> cmsMoviesProvider,
                           ObjectProvider<AdminAnalyticsService> analyticsProvider,
                           ObjectProvider<AdminMonetizationService> monetizationProvider,
                           ObjectProvider<AdminStudioService> studioProvider,
                           ObjectProvider<AdminRoomsService> roomsProvider,
                           ObjectProvider<AdminCommunityService> communityProvider,
                           ObjectProvider<CommunityForumService> forumProvider,
                           ObjectProvider<AdminMediaService> mediaProvider,
                           ObjectProvider<CustomSourceService> customSourceProvider,
                           ObjectProvider<SettingsService> settingsProvider,
                           ObjectProvider<AuditService> auditProvider,
                           ObjectProvider<MovieViewService> movieViewProvider) {
        this(adminProperties, mapper,
                () -> safeGet(adminStateProvider), () -> safeGet(adminUsersProvider),
                () -> safeGet(streamingInfraProvider), () -> safeGet(cmsMoviesProvider),
                () -> safeGet(analyticsProvider), () -> safeGet(monetizationProvider),
                () -> safeGet(forumProvider),
                List.of(
                        () -> runIfPresent(studioProvider, AdminStudioService::reloadFromDisk),
                        () -> runIfPresent(roomsProvider, AdminRoomsService::reloadFromDisk),
                        () -> runIfPresent(communityProvider, AdminCommunityService::reloadFromDisk),
                        () -> runIfPresent(forumProvider, CommunityForumService::reloadFromDisk),
                        () -> runIfPresent(mediaProvider, AdminMediaService::reloadFromDisk),
                        () -> runIfPresent(customSourceProvider, CustomSourceService::reloadFromDisk),
                        () -> runIfPresent(settingsProvider, SettingsService::reloadFromDisk),
                        () -> runIfPresent(auditProvider, AuditService::reloadFromDisk),
                        () -> runIfPresent(movieViewProvider, MovieViewService::reloadFromDisk)
                ),
                true);
    }

    private AdminOpsService(AdminProperties adminProperties,
                            ObjectMapper mapper,
                            Supplier<AdminStateService> adminStateSup,
                            Supplier<AdminUsersService> adminUsersSup,
                            Supplier<StreamingInfraService> streamingInfraSup,
                            Supplier<CmsMoviesService> cmsMoviesSup,
                            Supplier<AdminAnalyticsService> analyticsSup,
                            Supplier<AdminMonetizationService> monetizationSup,
                            Supplier<CommunityForumService> forumSup,
                            List<Runnable> extraReloaders,
                            boolean startScheduler) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.adminStateSup = adminStateSup;
        this.adminUsersSup = adminUsersSup;
        this.streamingInfraSup = streamingInfraSup;
        this.cmsMoviesSup = cmsMoviesSup;
        this.analyticsSup = analyticsSup;
        this.monetizationSup = monetizationSup;
        this.forumSup = forumSup;
        this.extraReloaders = extraReloaders == null ? List.of() : List.copyOf(extraReloaders);
        this.state = loadOrDefault();
        if (startScheduler) {
            cronScheduler.scheduleWithFixedDelay(this::runDueCronsSafely, 60, 60, TimeUnit.SECONDS);
        }
    }

    private static <T> void runIfPresent(ObjectProvider<T> provider, java.util.function.Consumer<T> action) {
        T bean = safeGet(provider);
        if (bean != null) action.accept(bean);
    }

    // ------------------------------------------------------------------ Overview, SEO, Firewall & SMTP

    public OpsOverview getOverview() {
        PersistedOpsState cur = state;
        return new OpsOverview(
                cur.seo(),
                cur.firewall(),
                cur.smtp().toView(),
                cur.crons(),
                AdminBackupHelper.listAvailableBackupFiles(dataDir())
        );
    }

    public SeoConfig getSeoConfig() {
        return state.seo();
    }

    public FirewallConfig getFirewallConfig() {
        return state.firewall();
    }

    public boolean isUnderAttackMode() {
        return state.firewall().underAttackMode();
    }

    public SmtpConfigView getSmtpConfigView() {
        return state.smtp().toView();
    }

    public boolean isForgotPasswordEnabled() {
        return state.smtp().forgotPasswordEnabled();
    }

    public boolean isSmtpConfiguredAndEnabled() {
        SmtpConfigStored smtp = state.smtp();
        if (smtp == null || !smtp.enabled()) {
            return false;
        }
        String effectiveFrom = (smtp.fromAddress() != null && !smtp.fromAddress().isBlank())
                ? smtp.fromAddress()
                : smtp.username();
        return smtp.host() != null && !smtp.host().isBlank()
                && smtp.port() > 0
                && smtp.username() != null && !smtp.username().isBlank()
                && smtp.password() != null && !smtp.password().isBlank()
                && effectiveFrom != null && !effectiveFrom.isBlank();
    }

    /** Gui email van ban UTF-8 qua cau hinh SMTP quan tri (khong bao gio ghi log mat khau). */
    public void sendSmtpMail(String toEmail, String subject, String body) {
        if (!isSmtpConfiguredAndEnabled()) {
            throw new IllegalStateException("Hệ thống gửi email khôi phục chưa được cấu hình hoặc đang tắt.");
        }
        if (toEmail == null || toEmail.isBlank()) {
            throw new IllegalArgumentException("Thiếu địa chỉ email người nhận.");
        }
        SmtpConfigStored smtp = state.smtp();
        String from = (smtp.fromAddress() != null && !smtp.fromAddress().isBlank())
                ? smtp.fromAddress().trim()
                : smtp.username().trim();
        JavaMailSenderImpl sender = new JavaMailSenderImpl();
        sender.setHost(smtp.host().trim());
        sender.setPort(smtp.port());
        sender.setUsername(smtp.username().trim());
        sender.setPassword(smtp.password());
        sender.setDefaultEncoding(StandardCharsets.UTF_8.name());

        Properties props = sender.getJavaMailProperties();
        props.put("mail.transport.protocol", "smtp");
        props.put("mail.smtp.auth", "true");
        props.put("mail.smtp.connectiontimeout", "10000");
        props.put("mail.smtp.timeout", "10000");
        props.put("mail.smtp.writetimeout", "10000");
        if (smtp.useTls()) {
            if (smtp.port() == 465) {
                props.put("mail.smtp.ssl.enable", "true");
                props.put("mail.smtp.starttls.enable", "false");
            } else {
                props.put("mail.smtp.starttls.enable", "true");
                props.put("mail.smtp.starttls.required", "true");
            }
        } else {
            props.put("mail.smtp.starttls.enable", "false");
            props.put("mail.smtp.ssl.enable", "false");
        }

        try {
            MimeMessage mimeMessage = sender.createMimeMessage();
            MimeMessageHelper helper = new MimeMessageHelper(mimeMessage, false, StandardCharsets.UTF_8.name());
            helper.setFrom(from);
            helper.setTo(toEmail.trim());
            helper.setSubject(subject != null ? subject : "");
            helper.setText(body != null ? body : "", false);
            sender.send(mimeMessage);
        } catch (MailException | MessagingException ex) {
            log.warn("[smtp] Gui email toi {} qua {}:{} that bai: {}", toEmail, smtp.host(), smtp.port(), ex.getMessage());
            throw new IllegalStateException("Không thể gửi email khôi phục qua SMTP. Vui lòng thử lại sau.", ex);
        }
    }

    public PublicSeoPayload getPublicSeoPayload() {
        PersistedOpsState cur = state;
        CmsMoviesService cms = cmsMoviesSup.get();
        List<String> slugs = cms == null ? List.of() : cms.allRawMovies().stream()
                .filter(m -> !m.hidden())
                .sorted(Comparator.comparing(CmsMovie::updatedAt, Comparator.nullsLast(Comparator.reverseOrder())))
                .map(CmsMovie::slug)
                .limit(MAX_CMS_PUBLIC_SLUGS)
                .toList();
        return new PublicSeoPayload(cur.seo(), cur.firewall().underAttackMode(), slugs);
    }

    public synchronized SeoConfig updateSeoConfig(SeoConfig input) {
        SeoConfig clean = SeoConfig.sanitize(input);
        PersistedOpsState next = new PersistedOpsState(clean, state.firewall(), state.crons(), state.smtp());
        persistAndSwap(next);
        bumpConfigVersionSafely();
        return clean;
    }

    public synchronized FirewallConfig updateFirewallConfig(FirewallConfig input) {
        FirewallConfig clean = FirewallConfig.sanitize(input);
        PersistedOpsState next = new PersistedOpsState(state.seo(), clean, state.crons(), state.smtp());
        persistAndSwap(next);
        bumpConfigVersionSafely();
        return clean;
    }

    public synchronized SmtpConfigView updateSmtpConfig(SmtpConfigInput input) {
        if (input == null) return state.smtp().toView();
        SmtpConfigStored cur = state.smtp();
        String nextPass;
        if (Boolean.TRUE.equals(input.clearPassword())) {
            nextPass = "";
        } else if (input.password() != null && !input.password().isBlank()) {
            nextPass = input.password();
        } else {
            nextPass = cur.password();
        }
        int nextPort = input.port() != null ? clampInt(input.port(), 1, 65535) : cur.port();
        SmtpConfigStored saved = new SmtpConfigStored(
                input.enabled() != null ? input.enabled() : cur.enabled(),
                input.host() != null ? cleanText(input.host(), 160, "") : cur.host(),
                nextPort,
                input.username() != null ? cleanText(input.username(), 160, "") : cur.username(),
                input.fromAddress() != null ? cleanText(input.fromAddress(), 160, "") : cur.fromAddress(),
                input.useTls() != null ? input.useTls() : cur.useTls(),
                nextPass,
                input.forgotPasswordEnabled() != null ? input.forgotPasswordEnabled() : cur.forgotPasswordEnabled()
        );
        persistAndSwap(new PersistedOpsState(state.seo(), state.firewall(), state.crons(), saved));
        return saved.toView();
    }

    // ------------------------------------------------------------------ Cron Jobs

    public List<CronJobState> listCrons() {
        return state.crons();
    }

    public synchronized CronJobState updateCron(String id, CronUpdateInput input) {
        CronJobState target = findCronOrThrow(id);
        boolean nextEnabled = input != null && input.enabled() != null ? input.enabled() : target.enabled();
        int nextInterval = input != null && input.intervalMinutes() != null
                ? input.intervalMinutes() : target.intervalMinutes();
        CronJobState updated = target.withUpdatedSchedule(nextEnabled, nextInterval);
        replaceCronAndPersist(updated);
        return updated;
    }

    public CronJobState runCronNow(String id) {
        CronJobState target = findCronOrThrow(id);
        cronLock.lock();
        try {
            String status = "ok";
            String summary;
            try {
                summary = executeCronLogic(target.id());
            } catch (RuntimeException ex) {
                status = "error";
                summary = cleanText(ex.getMessage(), 280, "Lỗi thực thi tác vụ");
            }
            CronJobState updated = findCronOrThrow(target.id())
                    .withExecution(Instant.now().toString(), status, summary);
            synchronized (this) {
                replaceCronAndPersist(updated);
            }
            return updated;
        } finally {
            cronLock.unlock();
        }
    }

    // ------------------------------------------------------------------ Backup ZIP

    public void exportBackupZip(OutputStream out) throws IOException {
        AdminAnalyticsService analytics = analyticsSup.get();
        if (analytics != null) {
            try {
                analytics.flush();
            } catch (RuntimeException ignored) {}
        }
        AdminBackupHelper.exportBackupZip(dataDir(), out, mapper);
    }

    public synchronized BackupRestoreResult restoreBackupZip(MultipartFile file) throws IOException {
        String existingSmtpPassword = state.smtp().password();
        BackupRestoreResult result = AdminBackupHelper.restoreBackupZip(dataDir(), file, mapper);

        PersistedOpsState reloaded = loadOrDefault();
        if ((reloaded.smtp().password() == null || reloaded.smtp().password().isBlank())
                && existingSmtpPassword != null && !existingSmtpPassword.isBlank()) {
            SmtpConfigStored curSmtp = reloaded.smtp();
            reloaded = new PersistedOpsState(reloaded.seo(), reloaded.firewall(), reloaded.crons(),
                    new SmtpConfigStored(curSmtp.enabled(), curSmtp.host(), curSmtp.port(),
                            curSmtp.username(), curSmtp.fromAddress(), curSmtp.useTls(),
                            existingSmtpPassword, curSmtp.forgotPasswordEnabled()));
            writeToDisk(reloaded);
        }
        this.state = reloaded;

        AdminAnalyticsService analytics = analyticsSup.get();
        if (analytics != null) analytics.reloadFromDisk();
        AdminMonetizationService monetization = monetizationSup.get();
        if (monetization != null) monetization.reloadFromDisk();
        AdminStateService adminState = adminStateSup.get();
        if (adminState != null) adminState.reloadFromDisk();
        AdminUsersService adminUsers = adminUsersSup.get();
        if (adminUsers != null) adminUsers.reloadFromDisk();
        StreamingInfraService streamingInfra = streamingInfraSup.get();
        if (streamingInfra != null) streamingInfra.reloadFromDisk();
        CmsMoviesService cmsMovies = cmsMoviesSup.get();
        if (cmsMovies != null) cmsMovies.reloadFromDisk();
        for (Runnable reloader : extraReloaders) {
            reloader.run();
        }
        bumpConfigVersionSafely();
        return result;
    }

    @PreDestroy
    void shutdown() {
        cronScheduler.shutdownNow();
    }

    // ------------------------------------------------------------------ Noi bo Cron & Luu tru nguyen tu

    private void runDueCronsSafely() {
        if (!cronLock.tryLock()) return;
        try {
            for (CronJobState job : state.crons()) {
                if (job.enabled() && isIntervalElapsed(job.lastRunAt(), job.intervalMinutes())) {
                    String status = "ok";
                    String summary;
                    try {
                        summary = executeCronLogic(job.id());
                    } catch (RuntimeException ex) {
                        status = "error";
                        summary = cleanText(ex.getMessage(), 280, "Lỗi thực thi tác vụ");
                    }
                    CronJobState updated = job.withExecution(Instant.now().toString(), status, summary);
                    synchronized (this) {
                        replaceCronAndPersist(updated);
                    }
                }
            }
        } catch (RuntimeException ex) {
            log.warn("[ops-cron] Loi chay tac vu dinh ky: {}", ex.getMessage());
        } finally {
            cronLock.unlock();
        }
    }

    private String executeCronLogic(String id) {
        return switch (id) {
            case "auto-crawl-sync" -> {
                AdminStateService svc = adminStateSup.get();
                if (svc == null) yield "Dịch vụ đồng bộ phim chưa sẵn sàng.";
                var res = svc.runCrawlSync("kkphim", svc.crawlConfig().pagesPerRun(), null, false);
                yield res.lastSummary();
            }
            case "expire-vip-sweep" -> {
                AdminUsersService svc = adminUsersSup.get();
                if (svc == null) yield "Dịch vụ người dùng chưa sẵn sàng.";
                int count = svc.expireStaleVips();
                yield "Đã quét và hạ hạng " + count + " tài khoản VIP hết hạn.";
            }
            case "broken-link-scan" -> {
                StreamingInfraService svc = streamingInfraSup.get();
                if (svc == null) yield "Dịch vụ hạ tầng phát chưa sẵn sàng.";
                ScanLinksResult res = svc.scanBrokenLinks("kkphim", 1, 15);
                yield "Đã quét " + res.scannedCount() + " liên kết, phát hiện " + res.brokenFoundCount() + " lỗi.";
            }
            case "cache-cleanup" -> {
                AdminStateService svc = adminStateSup.get();
                if (svc == null) yield "Dịch vụ cache chưa sẵn sàng.";
                List<String> cleared = svc.purgeCache("all");
                CommunityForumService forum = forumSup.get();
                int pruned = forum != null ? forum.pruneExpiredMessages() : 0;
                yield "Đã làm sạch " + cleared.size() + " vùng nhớ đệm"
                        + (pruned > 0 ? " và xoá " + pruned + " tin nhắn cộng đồng quá 7 ngày." : ".");
            }
            default -> throw new ResourceNotFoundException("CRON_NOT_FOUND", "Không tìm thấy tác vụ '" + id + "'.");
        };
    }

    private CronJobState findCronOrThrow(String id) {
        if (id == null || id.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã tác vụ cron.");
        }
        String needle = id.trim();
        for (CronJobState job : state.crons()) {
            if (job.id().equals(needle)) return job;
        }
        throw new ResourceNotFoundException("CRON_NOT_FOUND", "Không tìm thấy tác vụ cron '" + needle + "'.");
    }

    private void replaceCronAndPersist(CronJobState updated) {
        List<CronJobState> next = new ArrayList<>(state.crons().size());
        for (CronJobState job : state.crons()) {
            next.add(job.id().equals(updated.id()) ? updated : job);
        }
        persistAndSwap(new PersistedOpsState(state.seo(), state.firewall(), List.copyOf(next), state.smtp()));
    }

    private static boolean isIntervalElapsed(String lastRunAt, int intervalMinutes) {
        if (lastRunAt == null || lastRunAt.isBlank()) return true;
        try {
            Instant last = Instant.parse(lastRunAt.trim());
            return !Instant.now().isBefore(last.plus(Duration.ofMinutes(Math.max(5, intervalMinutes))));
        } catch (RuntimeException ex) {
            return true;
        }
    }

    private void bumpConfigVersionSafely() {
        AdminStateService adminState = adminStateSup.get();
        if (adminState != null) adminState.bumpConfigVersion();
    }

    private Path dataDir() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return parent != null ? parent : Path.of("data").toAbsolutePath();
    }

    private Path stateFile() {
        return dataDir().resolve("ops-state.json");
    }

    private PersistedOpsState loadOrDefault() {
        Path path = stateFile();
        if (!Files.exists(path)) {
            return PersistedOpsState.defaults();
        }
        try {
            PersistedOpsState loaded = mapper.readValue(path.toFile(), PersistedOpsState.class);
            return loaded == null ? PersistedOpsState.defaults() : loaded.normalized();
        } catch (RuntimeException ex) {
            log.warn("[ops] Tep {} hong ({}), dung cau hinh mac dinh.", path, ex.getMessage());
            return PersistedOpsState.defaults();
        }
    }

    private void persistAndSwap(PersistedOpsState next) {
        try {
            writeToDisk(next);
            this.state = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được cấu hình vận hành xuống ổ đĩa.", ex);
        }
    }

    private void writeToDisk(PersistedOpsState target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) Files.createDirectories(dir);
        Path temp = Files.createTempFile(dir, "ops-state", ".tmp");
        try {
            mapper.writerWithDefaultPrettyPrinter().writeValue(temp.toFile(), target);
            try {
                Files.move(temp, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            } catch (AtomicMoveNotSupportedException ex) {
                Files.move(temp, file, StandardCopyOption.REPLACE_EXISTING);
            }
        } finally {
            Files.deleteIfExists(temp);
        }
    }

    private static <T> T safeGet(ObjectProvider<T> provider) {
        return provider != null ? provider.getIfAvailable() : null;
    }
}
