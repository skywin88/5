package com.rapphim.warehouse.adult.moderation;

import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultCategoryRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultEpisodeRecord;
import com.rapphim.warehouse.adult.model.AdultDomainModels.AdultVideoRecord;
import com.rapphim.warehouse.adult.repo.AdultWarehouseStore;
import com.rapphim.warehouse.adult.settings.AdultSettingsService;
import com.rapphim.warehouse.adult.settings.AdultSettingsService.AdultSettings;
import com.rapphim.warehouse.adult.storage.R2S3Client;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Config;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2DirectoryListing;
import com.rapphim.warehouse.adult.storage.R2S3Client.R2Object;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import static com.rapphim.warehouse.adult.model.AdultDomainModels.cleanText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.computeOrientation;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.hasText;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.nowIso;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.sanitizeTags;
import static com.rapphim.warehouse.adult.model.AdultDomainModels.slugify;

/**
 * Quet dong bo kho HLS cong khai tren Cloudflare R2 (Hentai/, Phim18/, Reels/ va fallback chu thuong)
 * 2 lan/ngay luc 00:00 va 06:00 gio Viet Nam hoac khi quan tri vien kich hoat thu cong, bao ve Class A ops bang delimiter='/'.
 */
@Service
public class AdultR2SyncService {

    private static final Logger log = LoggerFactory.getLogger(AdultR2SyncService.class);
    private static final ZoneId VN_ZONE = ZoneId.of("Asia/Ho_Chi_Minh");
    private static final DateTimeFormatter SLOT_KEY_FMT = DateTimeFormatter.ofPattern("yyyy-MM-dd-HH");
    public static final List<String> SCAN_PREFIXES = List.of("Hentai/", "Phim18/", "Reels/");
    private static final List<String> LOWERCASE_FALLBACK_PREFIXES = List.of("hentai/", "phim18/", "reels/");
    private static final int MAX_MOVIE_JSON_BYTES = 1024 * 1024;
    private static final int WRITE_BATCH_SIZE = 50;
    private static final Pattern HTML_TAG_PATTERN = Pattern.compile("</?[a-zA-Z][^>]*>");
    private static final Pattern DIGITS_PATTERN = Pattern.compile("(\\d+)");

    private final AdultWarehouseStore store;
    private final R2S3Client r2Client;
    private final ObjectMapper mapper;
    private final AdultSettingsService settingsService;
    private final AtomicBoolean running = new AtomicBoolean(false);
    private final Object scheduleLock = new Object();
    private volatile R2SyncStatus lastStatus = R2SyncStatus.idle();
    private volatile String lastFixedSlotKey = "";
    private volatile long lastAutoRunEpochMs = 0L;

    public AdultR2SyncService(AdultWarehouseStore store, R2S3Client r2Client, ObjectMapper mapper) {
        this(store, r2Client, mapper, null);
    }

    @Autowired
    public AdultR2SyncService(
            AdultWarehouseStore store,
            R2S3Client r2Client,
            ObjectMapper mapper,
            AdultSettingsService settingsService
    ) {
        this.store = store;
        this.r2Client = r2Client;
        this.mapper = mapper != null ? mapper : new ObjectMapper();
        this.settingsService = settingsService;
    }

    public record R2ScheduleConfig(
            boolean autoSyncEnabled,
            String scheduleMode,
            String scheduleHours,
            int intervalMinutes
    ) {}

    public record R2SchedulePatch(
            Boolean autoSyncEnabled,
            String scheduleMode,
            String scheduleHours,
            Integer intervalMinutes
    ) {}

    public record R2SyncStatus(
            boolean running,
            String lastRunAt,
            String lastStatus,
            String lastSummary,
            List<String> scannedPrefixes,
            int importedCount,
            int updatedCount,
            int skippedCount,
            boolean autoSyncEnabled,
            String scheduleMode,
            String scheduleHours,
            int intervalMinutes
    ) {
        public R2SyncStatus(
                boolean running,
                String lastRunAt,
                String lastStatus,
                String lastSummary,
                List<String> scannedPrefixes,
                int importedCount,
                int updatedCount,
                int skippedCount
        ) {
            this(running, lastRunAt, lastStatus, lastSummary, scannedPrefixes, importedCount, updatedCount, skippedCount,
                    true, "fixed_hours", AdultSettingsService.DEFAULT_R2_SYNC_HOURS,
                    AdultSettingsService.DEFAULT_R2_SYNC_INTERVAL_MINUTES);
        }

        static R2SyncStatus idle() {
            return new R2SyncStatus(false, null, "idle", "Chưa chạy đồng bộ R2.", SCAN_PREFIXES, 0, 0, 0);
        }
    }

    public R2ScheduleConfig getSchedule() {
        if (settingsService == null) {
            return new R2ScheduleConfig(
                    true,
                    "fixed_hours",
                    AdultSettingsService.DEFAULT_R2_SYNC_HOURS,
                    AdultSettingsService.DEFAULT_R2_SYNC_INTERVAL_MINUTES
            );
        }
        AdultSettings s = settingsService.getSettings();
        return new R2ScheduleConfig(
                s.r2AutoSyncEnabled(),
                s.r2SyncScheduleMode(),
                s.r2SyncHours(),
                s.r2SyncIntervalMinutes()
        );
    }

    public R2ScheduleConfig updateSchedule(R2SchedulePatch patch) {
        if (settingsService == null) {
            return getSchedule();
        }
        if (patch != null) {
            settingsService.updateR2Schedule(
                    patch.autoSyncEnabled(),
                    patch.scheduleMode(),
                    patch.scheduleHours(),
                    patch.intervalMinutes()
            );
        }
        return getSchedule();
    }

    public R2SyncStatus status() {
        R2SyncStatus cur = lastStatus;
        R2ScheduleConfig sched = getSchedule();
        return new R2SyncStatus(
                running.get(),
                cur.lastRunAt(),
                cur.lastStatus(),
                cur.lastSummary(),
                cur.scannedPrefixes(),
                cur.importedCount(),
                cur.updatedCount(),
                cur.skippedCount(),
                sched.autoSyncEnabled(),
                sched.scheduleMode(),
                sched.scheduleHours(),
                sched.intervalMinutes()
        );
    }

    /** Kiem tra lich quet tu dong R2 moi phut tren RAM; chi goi R2 khi dung gio/chu ky va dang bat. */
    @Scheduled(cron = "0 * * * * *", zone = "Asia/Ho_Chi_Minh")
    public void scheduledHourlyScan() {
        evaluateScheduleAndRun(ZonedDateTime.now(VN_ZONE));
    }

    public boolean evaluateScheduleAndRun(ZonedDateTime nowVn) {
        if (nowVn == null || running.get()) {
            return false;
        }
        R2ScheduleConfig cfg = getSchedule();
        if (!cfg.autoSyncEnabled()) {
            return false;
        }
        boolean shouldRun = false;
        long nowMs = nowVn.toInstant().toEpochMilli();
        synchronized (scheduleLock) {
            if ("interval".equalsIgnoreCase(cfg.scheduleMode())) {
                long intervalMs = Math.max(60, cfg.intervalMinutes()) * 60_000L;
                if (lastAutoRunEpochMs <= 0L || (nowMs - lastAutoRunEpochMs) >= intervalMs) {
                    lastAutoRunEpochMs = nowMs;
                    shouldRun = true;
                }
            } else if (nowVn.getMinute() == 0 && parseHours(cfg.scheduleHours()).contains(nowVn.getHour())) {
                String slotKey = nowVn.format(SLOT_KEY_FMT);
                if (!slotKey.equals(lastFixedSlotKey)) {
                    lastFixedSlotKey = slotKey;
                    lastAutoRunEpochMs = nowMs;
                    shouldRun = true;
                }
            }
        }
        if (!shouldRun) {
            return false;
        }
        scanNow("cron");
        return true;
    }

    private static Set<Integer> parseHours(String csv) {
        Set<Integer> hours = new HashSet<>();
        if (csv == null || csv.isBlank()) {
            hours.add(0);
            hours.add(6);
            return hours;
        }
        for (String token : csv.split(",")) {
            String trimmed = token.trim();
            if (trimmed.isEmpty()) continue;
            try {
                int h = Integer.parseInt(trimmed);
                if (h >= 0 && h <= 23) {
                    hours.add(h);
                }
            } catch (NumberFormatException ignored) {}
        }
        if (hours.isEmpty()) {
            hours.add(0);
            hours.add(6);
        }
        return hours;
    }

    public R2SyncStatus scanNow(String triggerActor) {
        return scanNow(triggerActor, null, false);
    }

    public R2SyncStatus scanNow(String triggerActor, List<String> requestedPrefixes, boolean force) {
        if (!running.compareAndSet(false, true)) {
            return status();
        }
        String now = nowIso();
        List<String> reportedPrefixes = resolveReportedPrefixes(requestedPrefixes);
        List<String> prefixesToScan = resolveEffectivePrefixes(requestedPrefixes);
        try {
            R2ScheduleConfig sched = getSchedule();
            R2Config r2Cfg = r2Client.resolveConfig();
            if (!r2Cfg.isConfigured()) {
                lastStatus = new R2SyncStatus(
                        false, now, "skipped", "Chưa cấu hình kết nối Cloudflare R2.",
                        reportedPrefixes, 0, 0, 0,
                        sched.autoSyncEnabled(), sched.scheduleMode(), sched.scheduleHours(), sched.intervalMinutes());
                return lastStatus;
            }

            int imported = 0;
            int updated = 0;
            int skipped = 0;
            Set<String> seenSlugsInRun = new HashSet<>();
            List<SyncCandidate> pendingBatch = new ArrayList<>();
            List<AdultVideoRecord> changedRecords = new ArrayList<>();
            List<AdultCategoryRecord> changedCategories = new ArrayList<>();

            for (String prefix : prefixesToScan) {
                if (prefix.startsWith(r2Cfg.privatePrefix() + "/")
                        || prefix.equals(r2Cfg.privatePrefix())
                        || prefix.startsWith(r2Cfg.kycPrefix() + "/")
                        || prefix.equals(r2Cfg.kycPrefix())) {
                    continue;
                }

                List<String> slugFolderPrefixes = r2Client.listCommonPrefixes(r2Cfg, prefix);
                for (String folderPrefix : slugFolderPrefixes) {
                    String slug = extractSlugFromFolderPrefix(prefix, folderPrefix);
                    if (slug.isEmpty() || !seenSlugsInRun.add(slug.toLowerCase(Locale.ROOT))) {
                        continue;
                    }

                    R2DirectoryListing level = r2Client.listObjectsAtLevel(r2Cfg, folderPrefix);
                    FolderObjects folder = inspectFolderLevel(folderPrefix, level);
                    if (folder.movieJson == null && folder.indexM3u8 == null && folder.episodeFolders.isEmpty()) {
                        continue;
                    }

                    String fingerprint = buildFingerprint(folder);
                    AdultVideoRecord existing = store.findVideoBySlug(slug).orElse(null);
                    boolean hasCompleteExisting = existing != null
                            && ("PUBLISHED".equalsIgnoreCase(existing.status()) || isProtectedModerationStatus(existing.status()))
                            && "r2_sync".equals(existing.sourceKind())
                            && hasText(existing.hlsMasterUrl())
                            && !existing.episodes().isEmpty();
                    if (!force && hasCompleteExisting && fingerprint.equals(existing.r2Fingerprint())) {
                        skipped++;
                        continue;
                    }

                    String type = typeForPrefix(prefix);
                    String defaultCat = defaultCategoryForPrefix(prefix);
                    MovieJsonMeta meta = readMovieJsonIfPresent(r2Cfg, folder, folderPrefix, slug, defaultCat);

                    List<AdultEpisodeRecord> episodes = !meta.episodes().isEmpty()
                            ? meta.episodes()
                            : discoverEpisodesFromSubfolders(r2Cfg, folder, folderPrefix);
                    if (episodes.isEmpty()) {
                        continue;
                    }

                    String hlsUrl = episodes.get(0).hlsUrl();
                    String title = hasText(meta.title()) ? meta.title() : humanizeSlug(slug);
                    String desc = meta.description() != null ? meta.description() : "";
                    String primaryCat = !meta.categories().isEmpty()
                            ? meta.categories().get(0).slug()
                            : resolveLegacyCategorySlug(meta.legacyCategorySlug(), defaultCat);
                    String poster = hasText(meta.poster())
                            ? meta.poster()
                            : (hasText(meta.thumb())
                                    ? meta.thumb()
                                    : (folder.poster != null ? resolvePublicUrl(r2Cfg, folder.poster.key()) : ""));
                    String thumb = hasText(meta.thumb()) ? meta.thumb() : poster;
                    String preview = hasText(meta.preview())
                            ? meta.preview()
                            : (folder.previewMp4 != null ? resolvePublicUrl(r2Cfg, folder.previewMp4.key()) : "");
                    String previewWebm = folder.previewWebm != null
                            ? resolvePublicUrl(r2Cfg, folder.previewWebm.key())
                            : "";

                    List<String> mergedTags = buildVideoTags(meta, defaultCat);

                    if (existing == null) {
                        imported++;
                    } else {
                        updated++;
                    }
                    pendingBatch.add(new SyncCandidate(
                            slug, type, title, desc, primaryCat, mergedTags,
                            meta.durationSec(), meta.width(), meta.height(),
                            folderPrefix, poster, thumb, preview, previewWebm, hlsUrl,
                            episodes, fingerprint, meta.views(), meta.categories()
                    ));

                    if (pendingBatch.size() >= WRITE_BATCH_SIZE) {
                        flushBatch(pendingBatch, changedRecords, changedCategories, now);
                        pendingBatch.clear();
                    }
                }
            }

            if (!pendingBatch.isEmpty()) {
                flushBatch(pendingBatch, changedRecords, changedCategories, now);
                pendingBatch.clear();
            }

            store.syncCategoriesBatchToDb(changedCategories);
            store.syncVideosBatchToDb(changedRecords);

            String summary = "Quét R2 hoàn tất: thêm " + imported + ", cập nhật " + updated + ", bỏ qua " + skipped + ".";
            lastStatus = new R2SyncStatus(
                    false, now, "ok", summary, reportedPrefixes, imported, updated, skipped,
                    sched.autoSyncEnabled(), sched.scheduleMode(), sched.scheduleHours(), sched.intervalMinutes());
            store.appendAudit(cleanText(triggerActor, 80, "system"), "adult.r2.scan", "r2", true, summary);
            return lastStatus;
        } catch (RuntimeException ex) {
            log.warn("[adult-r2-sync] Quet R2 loi: {}", ex.getMessage());
            R2ScheduleConfig sched = getSchedule();
            lastStatus = new R2SyncStatus(
                    false, now, "error", "Lỗi quét R2: " + ex.getMessage(),
                    reportedPrefixes, 0, 0, 0,
                    sched.autoSyncEnabled(), sched.scheduleMode(), sched.scheduleHours(), sched.intervalMinutes());
            return lastStatus;
        } finally {
            running.set(false);
        }
    }

    // ------------------------------------------------------------------ Helpers

    private static final Set<String> PROTECTED_MODERATION_STATUSES = Set.of(
            "HIDDEN", "REJECTED", "DELETED", "PENDING_REVIEW", "CHANGES_REQUESTED"
    );

    private static boolean isProtectedModerationStatus(String status) {
        return hasText(status) && PROTECTED_MODERATION_STATUSES.contains(status.trim().toUpperCase(Locale.ROOT));
    }

    private void flushBatch(
            List<SyncCandidate> batch,
            List<AdultVideoRecord> changedVideos,
            List<AdultCategoryRecord> changedCategories,
            String now
    ) {
        if (batch.isEmpty()) {
            return;
        }
        record BatchOutcome(List<AdultVideoRecord> videos, List<AdultCategoryRecord> categories) {}
        BatchOutcome out = store.write(m -> {
            List<AdultVideoRecord> savedVideos = new ArrayList<>(batch.size());
            List<AdultCategoryRecord> savedCategories = new ArrayList<>();
            int maxSort = m.categories.stream().mapToInt(AdultCategoryRecord::sortOrder).max().orElse(10);

            for (SyncCandidate item : batch) {
                for (DiscoveredCategory dc : item.discoveredCategories()) {
                    boolean catExists = false;
                    for (AdultCategoryRecord curCat : m.categories) {
                        if (curCat.slug().equalsIgnoreCase(dc.slug())) {
                            catExists = true;
                            break;
                        }
                    }
                    if (!catExists) {
                        AdultCategoryRecord createdCat = new AdultCategoryRecord(
                                dc.slug(), dc.name(), "", ++maxSort, true, now, item.type());
                        m.categories.add(createdCat);
                        savedCategories.add(createdCat);
                    }
                }

                AdultVideoRecord updated = null;
                for (int i = 0; i < m.videos.size(); i++) {
                    AdultVideoRecord cur = m.videos.get(i);
                    if (item.slug().equalsIgnoreCase(cur.slug())) {
                        int w = item.width() > 0 ? item.width() : cur.width();
                        int h = item.height() > 0 ? item.height() : cur.height();
                        int dur = item.durationSec() > 0 ? item.durationSec() : cur.durationSec();
                        long views = cur.viewCount() > 0 ? cur.viewCount() : item.views();
                        String resolvedPreview = hasText(item.preview()) ? item.preview() : cur.previewUrl();
                        String resolvedPreviewWebm = hasText(item.previewWebm()) ? item.previewWebm() : cur.previewWebmUrl();
                        String resolvedPreviewStatus = hasText(resolvedPreview) ? "READY" : cur.previewStatus();
                        String resolvedPreviewUpdatedAt = hasText(item.preview()) ? now : cur.previewUpdatedAt();
                        // Giu nguyen trang thai kiem duyet/an/xoa de R2 sync khong hoi sinh video da xu ly.
                        String nextStatus = isProtectedModerationStatus(cur.status()) ? cur.status() : "PUBLISHED";
                        String nextPublishedAt = hasText(cur.publishedAt())
                                ? cur.publishedAt()
                                : ("PUBLISHED".equalsIgnoreCase(nextStatus) ? now : null);
                        updated = new AdultVideoRecord(
                                cur.id(), cur.slug(), item.type(), item.title(), item.description(),
                                item.categorySlug(), item.tags().isEmpty() ? cur.tags() : item.tags(),
                                cur.uploaderUserId(), "r2_sync", nextStatus,
                                dur, w, h, computeOrientation(w, h),
                                cur.fileSizeBytes(), cur.sha256Hash(),
                                "", "", item.folderPrefix(),
                                hasText(item.poster()) ? item.poster() : cur.posterUrl(),
                                hasText(item.thumb()) ? item.thumb() : cur.thumbUrl(),
                                resolvedPreview,
                                item.hlsUrl(),
                                hasText(item.poster()) || cur.customPoster(),
                                cur.candidatePosterKeys(),
                                item.episodes().size(),
                                cur.privateToken(), cur.uploadId(), cur.autoSubmitted(),
                                true, true, true, true,
                                cur.moderationReason(), cur.moderationNotes(), item.fingerprint(),
                                views, cur.likeCount(), cur.dislikeCount(), cur.commentCount(),
                                nextPublishedAt,
                                cur.createdAt(), now,
                                item.episodes(),
                                cur.visibility(),
                                resolvedPreviewStatus,
                                cur.previewDurationMs(),
                                resolvedPreviewUpdatedAt,
                                resolvedPreviewWebm
                        );
                        m.videos.set(i, updated);
                        break;
                    }
                }
                if (updated == null) {
                    long id = m.nextVideoId++;
                    String previewStatus = hasText(item.preview()) ? "READY" : "NONE";
                    String previewUpdatedAt = hasText(item.preview()) ? now : null;
                    updated = new AdultVideoRecord(
                            id, item.slug(), item.type(), item.title(), item.description(),
                            item.categorySlug(), item.tags(),
                            "r2-sync", "r2_sync", "PUBLISHED",
                            item.durationSec(), item.width(), item.height(),
                            computeOrientation(item.width(), item.height()), 0L, null,
                            "", "", item.folderPrefix(),
                            item.poster(), item.thumb(), item.preview(), item.hlsUrl(),
                            hasText(item.poster()), List.of(), item.episodes().size(), "", "", false,
                            true, true, true, true, "", "", item.fingerprint(),
                            item.views(), 0L, 0L, 0L, now, now, now,
                            item.episodes(),
                            "PUBLIC",
                            previewStatus,
                            0,
                            previewUpdatedAt,
                            item.previewWebm()
                    );
                    m.videos.add(updated);
                }
                savedVideos.add(updated);
            }
            return new BatchOutcome(savedVideos, savedCategories);
        });

        changedCategories.addAll(out.categories());
        changedVideos.addAll(out.videos());
    }

    private record DiscoveredCategory(String slug, String name) {}

    private record SyncCandidate(
            String slug,
            String type,
            String title,
            String description,
            String categorySlug,
            List<String> tags,
            int durationSec,
            int width,
            int height,
            String folderPrefix,
            String poster,
            String thumb,
            String preview,
            String previewWebm,
            String hlsUrl,
            List<AdultEpisodeRecord> episodes,
            String fingerprint,
            long views,
            List<DiscoveredCategory> discoveredCategories
    ) {}

    private static final class FolderObjects {
        R2Object indexM3u8;
        R2Object movieJson;
        R2Object poster;
        R2Object previewMp4;
        R2Object previewWebm;
        final List<String> episodeFolders = new ArrayList<>();
    }

    private record MovieJsonMeta(
            String title,
            String description,
            String legacyCategorySlug,
            List<DiscoveredCategory> categories,
            String poster,
            String thumb,
            String preview,
            List<String> tags,
            int durationSec,
            int width,
            int height,
            long views,
            List<AdultEpisodeRecord> episodes
    ) {
        static MovieJsonMeta empty(String defaultCat) {
            return new MovieJsonMeta("", "", defaultCat, List.of(), "", "", "", List.of(), 0, 0, 0, 0L, List.of());
        }
    }

    private static FolderObjects inspectFolderLevel(String folderPrefix, R2DirectoryListing level) {
        FolderObjects fo = new FolderObjects();
        if (level == null) {
            return fo;
        }
        for (R2Object obj : level.objects()) {
            if (obj == null || !hasText(obj.key())) continue;
            String key = obj.key().trim();
            if (!key.startsWith(folderPrefix)) continue;
            String rel = key.substring(folderPrefix.length()).trim();
            if (rel.isEmpty() || rel.contains("/")) continue;
            String lowRel = rel.toLowerCase(Locale.ROOT);
            if ("index.m3u8".equals(lowRel)) {
                fo.indexM3u8 = obj;
            } else if ("movie.json".equals(lowRel)) {
                fo.movieJson = obj;
            } else if ("poster.jpg".equals(lowRel) || "poster.png".equals(lowRel) || "poster.webp".equals(lowRel)) {
                fo.poster = obj;
            } else if (fo.poster == null
                    && ("thumb.jpg".equals(lowRel) || "thumb.png".equals(lowRel) || "thumb.webp".equals(lowRel))) {
                fo.poster = obj;
            } else if ("preview.mp4".equals(lowRel)) {
                fo.previewMp4 = obj;
            } else if ("preview.webm".equals(lowRel)) {
                fo.previewWebm = obj;
            }
        }
        for (String cp : level.commonPrefixes()) {
            if (!hasText(cp) || !cp.startsWith(folderPrefix)) continue;
            String sub = cp.substring(folderPrefix.length());
            if (sub.endsWith("/")) {
                sub = sub.substring(0, sub.length() - 1);
            }
            sub = sub.trim();
            if (!sub.isEmpty() && !sub.contains("/")) {
                fo.episodeFolders.add(sub);
            }
        }
        fo.episodeFolders.sort(naturalEpisodeComparator());
        return fo;
    }

    private MovieJsonMeta readMovieJsonIfPresent(
            R2Config cfg, FolderObjects folder, String folderPrefix, String slug, String defaultCat) {
        if (folder.movieJson == null) {
            return MovieJsonMeta.empty(defaultCat);
        }
        try {
            byte[] raw = r2Client.getObjectBytes(cfg, folder.movieJson.key(), MAX_MOVIE_JSON_BYTES);
            JsonNode root = mapper.readTree(raw);
            if (root == null || !root.isObject()) {
                return MovieJsonMeta.empty(defaultCat);
            }
            JsonNode movieNode = root.path("movie").isObject() ? root.path("movie") : root;

            String title = cleanText(
                    firstText(movieNode, "name", "title"),
                    255,
                    humanizeSlug(slug)
            );
            String rawDesc = firstText(movieNode, "content", "description");
            String desc = cleanText(stripBasicHtml(rawDesc), 4000, "");

            List<DiscoveredCategory> categories = new ArrayList<>();
            Set<String> seenCatSlugs = new HashSet<>();
            JsonNode catArray = movieNode.path("category").isArray()
                    ? movieNode.path("category")
                    : (movieNode.path("categories").isArray() ? movieNode.path("categories") : null);
            if (catArray != null) {
                for (JsonNode c : catArray) {
                    if (c.isObject()) {
                        String cName = cleanText(c.path("name").asText(""), 120, "");
                        String cSlug = slugify(c.path("slug").asText(""), slugify(cName, ""));
                        if (!cSlug.isEmpty() && seenCatSlugs.add(cSlug)) {
                            categories.add(new DiscoveredCategory(cSlug, hasText(cName) ? cName : humanizeSlug(cSlug)));
                        }
                    } else if (c.isTextual()) {
                        String cName = cleanText(c.asText(""), 120, "");
                        String cSlug = slugify(cName, "");
                        if (!cSlug.isEmpty() && seenCatSlugs.add(cSlug)) {
                            categories.add(new DiscoveredCategory(cSlug, cName));
                        }
                    }
                }
            }

            String legacyCat = "";
            if (categories.isEmpty()) {
                String rawCatText = movieNode.path("category").isTextual()
                        ? movieNode.path("category").asText("")
                        : movieNode.path("categorySlug").asText("");
                legacyCat = cleanText(rawCatText, 64, defaultCat);
            }

            String poster = resolveAssetUrl(cfg, folderPrefix, firstText(movieNode, "poster_url", "posterUrl", "poster"));
            String thumb = resolveAssetUrl(cfg, folderPrefix, firstText(movieNode, "thumb_url", "thumbUrl", "thumb"));
            String preview = resolveAssetUrl(cfg, folderPrefix, firstText(movieNode, "preview_url", "previewUrl", "preview"));

            List<String> tags = new ArrayList<>();
            JsonNode tagsNode = movieNode.path("tags");
            if (tagsNode.isArray()) {
                for (JsonNode t : tagsNode) {
                    if (t.isTextual() && hasText(t.asText())) {
                        tags.add(t.asText().trim());
                    }
                }
            } else if (tagsNode.isTextual() && hasText(tagsNode.asText())) {
                for (String part : tagsNode.asText().split(",")) {
                    if (hasText(part)) {
                        tags.add(part.trim());
                    }
                }
            }

            int durationSec = parseDurationSeconds(movieNode);
            int width = Math.max(0, movieNode.path("width").asInt(0));
            int height = Math.max(0, movieNode.path("height").asInt(0));
            long views = Math.max(0L, firstLong(movieNode, "views", "viewCount", "view_count"));

            JsonNode episodesNode = root.path("episodes").isArray()
                    ? root.path("episodes")
                    : movieNode.path("episodes");
            List<AdultEpisodeRecord> episodes = parseEpisodes(episodesNode, cfg, folderPrefix);

            return new MovieJsonMeta(
                    title, desc, legacyCat, List.copyOf(categories),
                    poster, thumb, preview, sanitizeTags(tags),
                    durationSec, width, height, views, episodes
            );
        } catch (Exception ex) {
            log.warn("[adult-r2-sync] Khong doc duoc movie.json cho {}: {}", slug, ex.getMessage());
            return MovieJsonMeta.empty(defaultCat);
        }
    }

    private List<AdultEpisodeRecord> parseEpisodes(JsonNode episodesNode, R2Config cfg, String folderPrefix) {
        if (episodesNode == null || !episodesNode.isArray()) {
            return List.of();
        }
        Map<String, AdultEpisodeRecord> bySlug = new LinkedHashMap<>();
        int seq = 0;
        for (JsonNode serverNode : episodesNode) {
            JsonNode serverData = serverNode.path("server_data").isArray()
                    ? serverNode.path("server_data")
                    : (serverNode.isObject() && serverNode.has("link_m3u8") ? episodesNode : null);
            if (serverData == null) {
                continue;
            }
            if (serverData == episodesNode) {
                seq++;
                addEpisodeNode(serverNode, seq, cfg, folderPrefix, bySlug);
                break;
            }
            for (JsonNode epNode : serverData) {
                seq++;
                addEpisodeNode(epNode, seq, cfg, folderPrefix, bySlug);
            }
        }
        return List.copyOf(bySlug.values());
    }

    private static void addEpisodeNode(
            JsonNode epNode, int seq, R2Config cfg, String folderPrefix, Map<String, AdultEpisodeRecord> bySlug) {
        if (epNode == null || !epNode.isObject()) {
            return;
        }
        String rawLink = firstText(epNode, "link_m3u8", "linkM3u8", "hlsUrl", "hls_url", "url");
        if (!hasText(rawLink)) {
            return;
        }
        String rawName = cleanText(firstText(epNode, "name", "title"), 120, "");
        String epSlug = slugify(firstText(epNode, "slug", "name"), "tap-" + seq);
        String epName = hasText(rawName) ? rawName : formatEpisodeName(epSlug);
        String resolvedUrl = resolveEpisodeUrl(cfg, folderPrefix, rawLink);
        bySlug.putIfAbsent(epSlug.toLowerCase(Locale.ROOT), new AdultEpisodeRecord(epSlug, epName, resolvedUrl));
    }

    private List<AdultEpisodeRecord> discoverEpisodesFromSubfolders(
            R2Config cfg, FolderObjects folder, String folderPrefix) {
        List<AdultEpisodeRecord> discovered = new ArrayList<>();
        if (!folder.episodeFolders.isEmpty()) {
            for (String epFolder : folder.episodeFolders) {
                String epM3u8Key = folderPrefix + epFolder + "/index.m3u8";
                R2DirectoryListing probe = r2Client.listObjectsAtLevel(cfg, epM3u8Key);
                boolean exists = probe.objects().stream().anyMatch(o -> epM3u8Key.equals(o.key()));
                if (exists) {
                    String epSlug = slugify(epFolder, epFolder);
                    discovered.add(new AdultEpisodeRecord(
                            epSlug,
                            formatEpisodeName(epFolder),
                            resolvePublicUrl(cfg, epM3u8Key)
                    ));
                }
            }
        }
        if (discovered.isEmpty() && folder.indexM3u8 != null) {
            discovered.add(new AdultEpisodeRecord(
                    "full",
                    "Full",
                    resolvePublicUrl(cfg, folder.indexM3u8.key())
            ));
        }
        return List.copyOf(discovered);
    }

    private static List<String> buildVideoTags(MovieJsonMeta meta, String defaultCat) {
        List<String> combined = new ArrayList<>();
        for (DiscoveredCategory dc : meta.categories()) {
            combined.add(dc.slug());
        }
        if (hasText(defaultCat)) {
            combined.add(defaultCat);
        }
        combined.add("r2_sync");
        combined.addAll(meta.tags());
        return sanitizeTags(combined);
    }

    private String resolveLegacyCategorySlug(String candidate, String fallback) {
        if (hasText(candidate)) {
            String clean = candidate.trim().toLowerCase(Locale.ROOT);
            if (store.findCategory(clean).isPresent()) {
                return clean;
            }
        }
        return fallback;
    }

    private static String buildFingerprint(FolderObjects fo) {
        String m3u8Part = fo.indexM3u8 != null
                ? fo.indexM3u8.eTag() + ":" + fo.indexM3u8.size() + ":" + fo.indexM3u8.lastModified()
                : "";
        String metaPart = fo.movieJson != null
                ? fo.movieJson.eTag() + ":" + fo.movieJson.size() + ":" + fo.movieJson.lastModified()
                : "";
        String posterPart = fo.poster != null
                ? fo.poster.eTag() + ":" + fo.poster.size()
                : "";
        String previewPart = (fo.previewMp4 != null ? fo.previewMp4.eTag() + ":" + fo.previewMp4.size() : "")
                + ":"
                + (fo.previewWebm != null ? fo.previewWebm.eTag() + ":" + fo.previewWebm.size() : "");
        String epPart = "epdirs:" + fo.episodeFolders.size() + ":" + String.join(",", fo.episodeFolders);
        return m3u8Part + "|" + metaPart + "|" + posterPart + "|" + previewPart + "|" + epPart;
    }

    private static List<String> resolveReportedPrefixes(List<String> requestedPrefixes) {
        if (requestedPrefixes == null || requestedPrefixes.isEmpty()) {
            return SCAN_PREFIXES;
        }
        Set<String> out = new LinkedHashSet<>();
        for (String p : requestedPrefixes) {
            String norm = normalizePrefix(p);
            if (!norm.isEmpty()) {
                out.add(norm);
            }
        }
        return out.isEmpty() ? SCAN_PREFIXES : List.copyOf(out);
    }

    private static List<String> resolveEffectivePrefixes(List<String> requestedPrefixes) {
        Set<String> out = new LinkedHashSet<>();
        if (requestedPrefixes == null || requestedPrefixes.isEmpty()) {
            out.addAll(SCAN_PREFIXES);
            out.addAll(LOWERCASE_FALLBACK_PREFIXES);
            return List.copyOf(out);
        }
        for (String raw : requestedPrefixes) {
            String norm = normalizePrefix(raw);
            if (norm.isEmpty()) continue;
            String capitalized = capitalizedCounterpart(norm);
            if (hasText(capitalized)) {
                out.add(capitalized);
            }
            out.add(norm);
            String lower = lowercaseCounterpart(norm);
            if (hasText(lower)) {
                out.add(lower);
            }
        }
        return out.isEmpty() ? SCAN_PREFIXES : List.copyOf(out);
    }

    private static String normalizePrefix(String raw) {
        if (!hasText(raw)) return "";
        String s = raw.trim();
        while (s.startsWith("/")) {
            s = s.substring(1);
        }
        if (s.isEmpty()) return "";
        return s.endsWith("/") ? s : s + "/";
    }

    private static String capitalizedCounterpart(String norm) {
        return switch (norm.toLowerCase(Locale.ROOT)) {
            case "hentai/" -> "Hentai/";
            case "phim18/" -> "Phim18/";
            case "reels/" -> "Reels/";
            default -> "";
        };
    }

    private static String lowercaseCounterpart(String norm) {
        return switch (norm.toLowerCase(Locale.ROOT)) {
            case "hentai/" -> "hentai/";
            case "phim18/" -> "phim18/";
            case "reels/" -> "reels/";
            default -> "";
        };
    }

    private static String extractSlugFromFolderPrefix(String topPrefix, String folderPrefix) {
        if (!hasText(folderPrefix) || !folderPrefix.startsWith(topPrefix)) {
            return "";
        }
        String rest = folderPrefix.substring(topPrefix.length());
        if (rest.endsWith("/")) {
            rest = rest.substring(0, rest.length() - 1);
        }
        rest = rest.trim();
        return (rest.isEmpty() || rest.contains("/")) ? "" : rest;
    }

    private static String typeForPrefix(String prefix) {
        String low = prefix == null ? "" : prefix.toLowerCase(Locale.ROOT);
        if (low.startsWith("hentai/")) return "HENTAI";
        if (low.startsWith("reels/")) return "REELS";
        return "MOVIE_18";
    }

    private static String defaultCategoryForPrefix(String prefix) {
        String low = prefix == null ? "" : prefix.toLowerCase(Locale.ROOT);
        if (low.startsWith("hentai/")) return "hentai";
        if (low.startsWith("reels/")) return "reels";
        return "phim-18";
    }

    private static String resolveEpisodeUrl(R2Config cfg, String folderPrefix, String rawLink) {
        String trimmed = rawLink.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return trimmed;
        }
        while (trimmed.startsWith("/")) {
            trimmed = trimmed.substring(1);
        }
        if (startsWithKnownRootPrefix(trimmed) || trimmed.startsWith(folderPrefix)) {
            return resolvePublicUrl(cfg, trimmed);
        }
        return resolvePublicUrl(cfg, folderPrefix + trimmed);
    }

    private static String resolveAssetUrl(R2Config cfg, String folderPrefix, String rawUrl) {
        if (!hasText(rawUrl)) {
            return "";
        }
        String trimmed = rawUrl.trim();
        if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
            return cleanText(trimmed, 1000, "");
        }
        while (trimmed.startsWith("/")) {
            trimmed = trimmed.substring(1);
        }
        String key = (startsWithKnownRootPrefix(trimmed) || trimmed.startsWith(folderPrefix))
                ? trimmed
                : folderPrefix + trimmed;
        return cleanText(resolvePublicUrl(cfg, key), 1000, "");
    }

    private static boolean startsWithKnownRootPrefix(String key) {
        String low = key.toLowerCase(Locale.ROOT);
        return low.startsWith("hentai/") || low.startsWith("phim18/") || low.startsWith("reels/")
                || low.startsWith("adult-public/");
    }

    private static String resolvePublicUrl(R2Config cfg, String key) {
        if (!hasText(key)) {
            return "";
        }
        String cleanKey = key.trim();
        while (cleanKey.startsWith("/")) {
            cleanKey = cleanKey.substring(1);
        }
        if (cleanKey.startsWith("http://") || cleanKey.startsWith("https://")) {
            return cleanKey;
        }
        return hasText(cfg.publicDomain()) ? cfg.publicDomain() + "/" + cleanKey : cleanKey;
    }

    private static String firstText(JsonNode node, String... fields) {
        for (String field : fields) {
            JsonNode child = node.path(field);
            if (child.isTextual() && hasText(child.asText())) {
                return child.asText().trim();
            }
        }
        return "";
    }

    private static long firstLong(JsonNode node, String... fields) {
        for (String field : fields) {
            JsonNode child = node.path(field);
            if (child.isNumber()) {
                return child.asLong(0L);
            }
            if (child.isTextual() && hasText(child.asText())) {
                try {
                    return Long.parseLong(child.asText().trim());
                } catch (NumberFormatException ignored) {}
            }
        }
        return 0L;
    }

    private static int parseDurationSeconds(JsonNode movieNode) {
        for (String field : List.of("durationSec", "duration_sec", "duration")) {
            JsonNode n = movieNode.path(field);
            if (n.isNumber()) {
                return Math.max(0, n.asInt(0));
            }
            if (n.isTextual() && hasText(n.asText())) {
                String txt = n.asText().trim().toLowerCase(Locale.ROOT);
                if (txt.matches("^\\d+$")) {
                    try {
                        return Math.max(0, Integer.parseInt(txt));
                    } catch (NumberFormatException ignored) {}
                }
                if (txt.contains(":")) {
                    String[] parts = txt.split(":");
                    try {
                        if (parts.length == 2) {
                            return Math.max(0, Integer.parseInt(parts[0].trim()) * 60 + Integer.parseInt(parts[1].trim()));
                        }
                        if (parts.length == 3) {
                            return Math.max(0, Integer.parseInt(parts[0].trim()) * 3600
                                    + Integer.parseInt(parts[1].trim()) * 60
                                    + Integer.parseInt(parts[2].trim()));
                        }
                    } catch (NumberFormatException ignored) {}
                }
                Matcher m = DIGITS_PATTERN.matcher(txt);
                if (m.find()) {
                    try {
                        int val = Integer.parseInt(m.group(1));
                        if (txt.contains("phut") || txt.contains("phút") || txt.contains("min")) {
                            return Math.max(0, val * 60);
                        }
                        return Math.max(0, val);
                    } catch (NumberFormatException ignored) {}
                }
            }
        }
        return 0;
    }

    private static String stripBasicHtml(String raw) {
        if (!hasText(raw)) return "";
        if (!raw.contains("<")) return raw.trim();
        return HTML_TAG_PATTERN.matcher(raw).replaceAll(" ").replaceAll("\\s+", " ").trim();
    }

    private static Comparator<String> naturalEpisodeComparator() {
        return (a, b) -> {
            if ("full".equalsIgnoreCase(a) && !"full".equalsIgnoreCase(b)) return -1;
            if (!"full".equalsIgnoreCase(a) && "full".equalsIgnoreCase(b)) return 1;
            return a.compareToIgnoreCase(b);
        };
    }

    private static String formatEpisodeName(String epFolder) {
        String low = epFolder == null ? "" : epFolder.trim().toLowerCase(Locale.ROOT);
        if ("full".equals(low)) {
            return "Full";
        }
        if (low.startsWith("tap-")) {
            String num = low.substring("tap-".length()).replaceFirst("^0+(?!$)", "");
            return "Tập " + (num.isEmpty() ? epFolder : num);
        }
        return cleanText(epFolder, 120, "Full");
    }

    private static String humanizeSlug(String slug) {
        return cleanText(slug.replace('-', ' '), 255, slug);
    }
}
