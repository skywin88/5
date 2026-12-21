package com.rapphim.warehouse.service.admin;

import com.rapphim.warehouse.config.AdminProperties;
import com.rapphim.warehouse.exception.ResourceNotFoundException;
import com.rapphim.warehouse.service.AdminStateService;
import com.rapphim.warehouse.service.AdminStateService.SiteConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.AnimeStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.FeaturedTop10Config;
import com.rapphim.warehouse.service.admin.AdminStudioModels.HeroStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.NavFooterConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.PersistedStudioState;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ShortDramaStudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioBundle;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioConfig;
import com.rapphim.warehouse.service.admin.AdminStudioModels.StudioRevision;
import com.rapphim.warehouse.service.admin.AdminStudioModels.ThemeStylingConfig;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;

import static com.rapphim.warehouse.service.admin.AdminStudioModels.MAX_REVISIONS;
import static com.rapphim.warehouse.service.admin.AdminStudioModels.cleanText;

/**
 * Quan ly trang thai nhap/xuat ban/khoi phuc phien ban cho Trang Studio trong tep
 * {@code studio-state.json}, dong bo theme/footer voi {@code AdminStateService}.
 */
@Service
public class AdminStudioService {

    private static final Logger log = LoggerFactory.getLogger(AdminStudioService.class);

    private final AdminProperties adminProperties;
    private final ObjectMapper mapper;
    private final ObjectProvider<AdminStateService> adminStateProvider;
    private final AdminStateService directAdminState;

    private volatile PersistedStudioState state;
    private volatile boolean loadFailed;

    public AdminStudioService(AdminProperties adminProperties,
                              ObjectMapper mapper,
                              AdminStateService adminStateService) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.adminStateProvider = null;
        this.directAdminState = adminStateService;
        this.state = loadOrSeed();
    }

    @Autowired
    public AdminStudioService(AdminProperties adminProperties,
                              ObjectMapper mapper,
                              ObjectProvider<AdminStateService> adminStateProvider) {
        this.adminProperties = adminProperties;
        this.mapper = mapper;
        this.adminStateProvider = adminStateProvider;
        this.directAdminState = null;
        this.state = loadOrSeed();
    }

    public synchronized StudioBundle getWorkspaceBundle() {
        return toBundle(state);
    }

    public synchronized StudioBundle saveDraft(StudioConfig input) {
        if (input == null) {
            throw new IllegalArgumentException("Thiếu dữ liệu cấu hình Studio.");
        }
        StudioConfig clean = StudioConfig.sanitize(input, true);
        PersistedStudioState next = new PersistedStudioState(
                clean, state.published(), state.revisions(), state.nextVersion()
        );
        persistAndSwap(next);
        return toBundle(next);
    }

    public synchronized StudioBundle publishDraft(String note, String actor) {
        long currentPublishedVersion = Math.max(1L, state.nextVersion() - 1);
        StudioRevision snapshot = new StudioRevision(
                UUID.randomUUID().toString(),
                currentPublishedVersion,
                cleanText(actor, 60, "admin"),
                cleanText(note, 240, ""),
                Instant.now().toString(),
                state.published()
        );
        List<StudioRevision> nextRevs = new ArrayList<>();
        nextRevs.add(snapshot);
        state.revisions().stream().limit(MAX_REVISIONS - 1).forEach(nextRevs::add);

        StudioConfig nextPublished = state.draft();
        PersistedStudioState next = new PersistedStudioState(
                nextPublished,
                nextPublished,
                List.copyOf(nextRevs),
                state.nextVersion() + 1
        );
        persistAndSwap(next);
        syncToAdminState(nextPublished);
        return toBundle(next);
    }

    public synchronized StudioBundle rollback(String versionId, String actor) {
        if (versionId == null || versionId.isBlank()) {
            throw new IllegalArgumentException("Thiếu mã phiên bản cần khôi phục.");
        }
        String needle = versionId.trim();
        StudioRevision target = state.revisions().stream()
                .filter(rev -> rev.versionId().equals(needle))
                .findFirst()
                .orElseThrow(() -> new ResourceNotFoundException(
                        "REVISION_NOT_FOUND", "Không tìm thấy phiên bản Studio '" + needle + "'."));

        StudioConfig restored = StudioConfig.sanitize(target.config(), false);
        PersistedStudioState next = new PersistedStudioState(
                restored,
                restored,
                state.revisions(),
                state.nextVersion() + 1
        );
        persistAndSwap(next);
        syncToAdminState(restored);
        log.info("[studio] Khoi phuc phien ban {} boi {}", target.versionNumber(), cleanText(actor, 60, "admin"));
        return toBundle(next);
    }

    public StudioConfig publicStudio() {
        return state.published();
    }

    public synchronized StudioBundle saveTop10AndPublish(FeaturedTop10Config rawTop10, String actor) {
        FeaturedTop10Config clean = FeaturedTop10Config.sanitize(rawTop10);
        return updateDraftAndPublish(
                s -> new StudioConfig(s.hero(), s.sections(), s.theme(), s.navFooter(),
                        clean, s.animeStudio(), s.shortDramaStudio(), s.adultHero()),
                "Top 10", actor);
    }

    public synchronized StudioBundle saveAnimeStudioAndPublish(AnimeStudioConfig rawAnime, String actor) {
        AnimeStudioConfig clean = AnimeStudioConfig.sanitize(rawAnime, true);
        return updateDraftAndPublish(
                s -> new StudioConfig(s.hero(), s.sections(), s.theme(), s.navFooter(),
                        s.top10(), clean, s.shortDramaStudio(), s.adultHero()),
                "Anime Studio", actor);
    }

    public synchronized StudioBundle saveShortDramaStudioAndPublish(ShortDramaStudioConfig rawShort, String actor) {
        ShortDramaStudioConfig clean = ShortDramaStudioConfig.sanitize(rawShort, true);
        return updateDraftAndPublish(
                s -> new StudioConfig(s.hero(), s.sections(), s.theme(), s.navFooter(),
                        s.top10(), s.animeStudio(), clean, s.adultHero()),
                "Phim Ngan Studio", actor);
    }

    public synchronized StudioBundle saveAdultHeroAndPublish(HeroStudioConfig rawAdultHero, String actor) {
        HeroStudioConfig clean = HeroStudioConfig.sanitize(rawAdultHero, true);
        return updateDraftAndPublish(
                s -> new StudioConfig(s.hero(), s.sections(), s.theme(), s.navFooter(),
                        s.top10(), s.animeStudio(), s.shortDramaStudio(), clean),
                "HeroBanner Phim 18+", actor);
    }

    private StudioBundle updateDraftAndPublish(
            java.util.function.UnaryOperator<StudioConfig> updater, String sectionLabel, String actor) {
        PersistedStudioState next = new PersistedStudioState(
                updater.apply(state.draft()),
                updater.apply(state.published()),
                state.revisions(),
                state.nextVersion() + 1
        );
        persistAndSwap(next);
        AdminStateService adminState = resolveAdminState();
        if (adminState != null) {
            adminState.bumpConfigVersion();
        }
        log.info("[studio] Cap nhat & xuat ban {} boi {}", sectionLabel, cleanText(actor, 60, "admin"));
        return toBundle(next);
    }

    // ------------------------------------------------------------------ dong bo & luu tru nguyen tu

    private StudioBundle toBundle(PersistedStudioState current) {
        long publishedVersion = Math.max(1L, current.nextVersion() - 1);
        boolean dirty = !Objects.equals(current.draft(), current.published());
        return new StudioBundle(
                current.draft(),
                current.published(),
                dirty,
                publishedVersion,
                current.revisions()
        );
    }

    private void syncToAdminState(StudioConfig published) {
        AdminStateService adminState = resolveAdminState();
        if (adminState == null || published == null) {
            return;
        }
        ThemeStylingConfig theme = published.theme();
        NavFooterConfig nav = published.navFooter();
        adminState.syncStudioSiteSettings(
                theme != null ? theme.brandColor() : null,
                theme != null ? theme.defaultTheme() : null,
                nav != null ? nav.footerText() : null
        );
    }

    private AdminStateService resolveAdminState() {
        if (directAdminState != null) {
            return directAdminState;
        }
        return adminStateProvider != null ? adminStateProvider.getIfAvailable() : null;
    }

    private PersistedStudioState loadOrSeed() {
        Path path = stateFile();
        if (Files.exists(path)) {
            try {
                PersistedStudioState loaded = mapper.readValue(path.toFile(), PersistedStudioState.class);
                this.loadFailed = false;
                if (loaded != null) {
                    return loaded.normalized();
                }
            } catch (RuntimeException ex) {
                this.loadFailed = true;
                log.warn("[studio] Tep {} hong ({}) — tam khoa ghi de tu dong.", path, ex.getMessage());
                return PersistedStudioState.seeded(seedFromSiteConfig());
            }
        }
        this.loadFailed = false;
        return PersistedStudioState.seeded(seedFromSiteConfig());
    }

    private StudioConfig seedFromSiteConfig() {
        StudioConfig base = StudioConfig.defaults();
        AdminStateService adminState = resolveAdminState();
        if (adminState == null) {
            return base;
        }
        SiteConfig site = adminState.siteConfig();
        if (site == null) {
            return base;
        }
        ThemeStylingConfig theme = new ThemeStylingConfig(
                site.defaultTheme(),
                site.brandColor(),
                base.theme().lightBrandColor(),
                base.theme().borderRadiusPreset(),
                base.theme().fontPreset(),
                base.theme().cardStyle(),
                base.theme().gridColumnsDesktop(),
                base.theme().gridColumnsMobile(),
                base.theme().enableHoverPreview()
        );
        NavFooterConfig navFooter = new NavFooterConfig(
                base.navFooter().searchPlaceholder(),
                site.footerText(),
                base.navFooter().footerDisclaimer(),
                base.navFooter().hideTvLink(),
                base.navFooter().hideWatchRoomLink()
        );
        return StudioConfig.sanitize(
                new StudioConfig(base.hero(), base.sections(), theme, navFooter), false
        );
    }

    private Path stateFile() {
        Path sourcesPath = Path.of(adminProperties.sourcesFile()).toAbsolutePath();
        Path parent = sourcesPath.getParent();
        return (parent != null ? parent : Path.of("data").toAbsolutePath()).resolve("studio-state.json");
    }

    public synchronized void reloadFromDisk() {
        this.state = loadOrSeed();
    }

    private void persistAndSwap(PersistedStudioState next) {
        if (loadFailed) {
            throw new IllegalStateException(
                    "Tệp studio-state.json bị hỏng lúc khởi động — tạm khóa ghi đè để tránh mất dữ liệu.");
        }
        try {
            writeToDisk(next);
            this.state = next;
        } catch (IOException ex) {
            throw new IllegalStateException("Không ghi được cấu hình Studio xuống ổ đĩa.", ex);
        }
    }

    private void writeToDisk(PersistedStudioState target) throws IOException {
        Path file = stateFile();
        Path dir = file.getParent();
        if (dir != null) {
            Files.createDirectories(dir);
        }
        Path temp = Files.createTempFile(dir, "studio-state", ".tmp");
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
}
