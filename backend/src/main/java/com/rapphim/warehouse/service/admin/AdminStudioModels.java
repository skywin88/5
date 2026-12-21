package com.rapphim.warehouse.service.admin;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.annotation.JsonProperty;

import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

/**
 * Mo hinh du lieu, hang so gioi han bo nho va ham chuan hoa cho Trang Studio.
 */
public final class AdminStudioModels {

    private AdminStudioModels() {}

    public static final int MAX_REVISIONS = 10;
    public static final int MAX_SLIDES = 12;
    public static final int MAX_SECTIONS = 20;
    public static final int MAX_TOP10_ITEMS = 10;
    public static final int MAX_ANIME_SCHEDULES = 50;
    public static final int DEFAULT_HERO_VIDEO_START_DELAY_MS = 1250;
    public static final int DEFAULT_HERO_IMAGE_FRAME_HEIGHT_MOBILE_PCT = 76;
    public static final String DEFAULT_SIGNAL_GROUP_URL =
            "https://signal.group/#CjQKIEWX99p1yoXiy0IR1L796MGD1egjvfGLE3xBEQPFtAj-EhCEdSP7XUyR2kY7N_PkURHY";

    private static final Set<String> DISPLAY_MODES = Set.of("static", "slider", "video");
    private static final Set<String> SKIN_MODES = Set.of("classic", "midnight_slate");
    private static final Set<String> ASPECT_RATIOS = Set.of("viewport", "16:9", "21:9");
    private static final Set<String> TOP10_FILL_MODES = Set.of("hybrid_auto", "pinned_only");
    private static final Set<String> ANIME_SEASONS = Set.of("WINTER", "SPRING", "SUMMER", "FALL");
    private static final Set<String> SECTION_TYPES = Set.of(
            "categories", "continue_watching", "recommended", "carousel", "spotlight", "ad_row", "community_highlights"
    );
    private static final Set<String> SECTION_VARIANTS = Set.of("landscape", "portrait", "featured-portrait");
    private static final Set<String> RADIUS_PRESETS = Set.of("sharp", "cinematic", "pill");
    private static final Set<String> FONT_PRESETS = Set.of("be_vietnam", "playfair", "system");
    private static final Set<String> CARD_STYLES = Set.of("auto", "portrait", "landscape");
    private static final Set<String> SEASONAL_EFFECTS = Set.of("off", "auto", "spring", "summer", "fall", "winter", "rain", "moonlight");
    private static final Set<String> SEASONAL_INTENSITIES = Set.of("low", "medium", "high");
    private static final Set<String> FROST_LEVELS = Set.of("off", "light", "medium", "heavy");
    private static final Set<String> SPRING_STYLES = Set.of("blossom_mix", "petals_only", "full_blooms");
    private static final Set<String> SUMMER_SUN_INTENSITIES = Set.of("off", "soft", "warm", "bright");
    private static final Set<String> FALL_LEAF_STYLES = Set.of("maple_mix", "golden", "crimson");
    private static final Set<String> RAIN_STYLES = Set.of("drizzle", "steady", "downpour");
    private static final Set<String> THUNDER_FREQUENCIES = Set.of("rare", "medium", "frequent");
    public static final List<String> DEFAULT_SEASONAL_TARGETS = List.of("home", "search", "tv", "audio", "watch_room");
    private static final Set<String> SEASONAL_TARGETS_SET = Set.of("home", "search", "tv", "audio", "watch_room");
    private static final Set<String> MOBILE_VIDEO_ASPECTS = Set.of("auto", "9:16", "4:5", "16:9");
    private static final Set<String> PREVIEW_MOBILE_POPUP_MODES = Set.of("tap", "longpress", "off");

    public record FrameCropConfig(int top, int right, int bottom, int left, int radius) {
        @JsonCreator
        public static FrameCropConfig fromJson(
                @JsonProperty("top") Integer top,
                @JsonProperty("right") Integer right,
                @JsonProperty("bottom") Integer bottom,
                @JsonProperty("left") Integer left,
                @JsonProperty("radius") Integer radius
        ) {
            return new FrameCropConfig(
                    top == null ? 0 : clamp(top, 0, 40),
                    right == null ? 0 : clamp(right, 0, 40),
                    bottom == null ? 0 : clamp(bottom, 0, 40),
                    left == null ? 0 : clamp(left, 0, 40),
                    radius == null ? 0 : clamp(radius, 0, 64)
            );
        }

        public static FrameCropConfig defaults() {
            return new FrameCropConfig(0, 0, 0, 0, 0);
        }

        public static FrameCropConfig sanitize(FrameCropConfig raw) {
            if (raw == null) return defaults();
            return new FrameCropConfig(
                    clamp(raw.top(), 0, 40),
                    clamp(raw.right(), 0, 40),
                    clamp(raw.bottom(), 0, 40),
                    clamp(raw.left(), 0, 40),
                    clamp(raw.radius(), 0, 64)
            );
        }
    }

    public record HeroSlideItem(
            String id, String title, String subtitle, String provider, String slug,
            String desktopMediaUrl, String mobileMediaUrl, String videoUrl, String mobileVideoUrl,
            String mobileVideoAspect,
            String titleLogoUrl, int focalX, int focalY, int mediaScale,
            int mobileFocalX, int mobileFocalY, int mobileMediaScale,
            int videoFocalX, int videoFocalY, int videoScale,
            int mobileVideoFocalX, int mobileVideoFocalY, int mobileVideoScale,
            FrameCropConfig imageCrop, FrameCropConfig mobileImageCrop,
            FrameCropConfig videoCrop, FrameCropConfig mobileVideoCrop,
            String description, boolean enabled, String startAt, String endAt
    ) {
        // Ham dung tuong thich: payload chua co videoFocal/videoScale va FrameCropConfig
        public HeroSlideItem(
                String id, String title, String subtitle, String provider, String slug,
                String desktopMediaUrl, String mobileMediaUrl, String videoUrl, String mobileVideoUrl,
                String mobileVideoAspect,
                String titleLogoUrl, int focalX, int focalY, int mediaScale,
                int mobileFocalX, int mobileFocalY, int mobileMediaScale,
                String description, boolean enabled, String startAt, String endAt
        ) {
            this(
                    id, title, subtitle, provider, slug,
                    desktopMediaUrl, mobileMediaUrl, videoUrl, mobileVideoUrl,
                    mobileVideoAspect, titleLogoUrl,
                    focalX, focalY, mediaScale, mobileFocalX, mobileFocalY, mobileMediaScale,
                    50, 50, 100, 50, 50, 100,
                    FrameCropConfig.defaults(), FrameCropConfig.defaults(),
                    FrameCropConfig.defaults(), FrameCropConfig.defaults(),
                    description, enabled, startAt, endAt
            );
        }

        // Ham dung tuong thich: payload chua co mobileFocal/mobileMediaScale
        public HeroSlideItem(
                String id, String title, String subtitle, String provider, String slug,
                String desktopMediaUrl, String mobileMediaUrl, String videoUrl, String mobileVideoUrl,
                String mobileVideoAspect,
                String titleLogoUrl, int focalX, int focalY, int mediaScale, String description,
                boolean enabled, String startAt, String endAt
        ) {
            this(
                    id, title, subtitle, provider, slug,
                    desktopMediaUrl, mobileMediaUrl, videoUrl, mobileVideoUrl,
                    mobileVideoAspect, titleLogoUrl,
                    focalX, focalY, mediaScale, 50, 50, 100, description, enabled, startAt, endAt
            );
        }

        // Ham dung tuong thich: payload cu chua co mediaScale & description
        public HeroSlideItem(
                String id, String title, String subtitle, String provider, String slug,
                String desktopMediaUrl, String mobileMediaUrl, String videoUrl, String mobileVideoUrl,
                String mobileVideoAspect,
                String titleLogoUrl, int focalX, int focalY, boolean enabled, String startAt, String endAt
        ) {
            this(
                    id, title, subtitle, provider, slug,
                    desktopMediaUrl, mobileMediaUrl, videoUrl, mobileVideoUrl,
                    mobileVideoAspect, titleLogoUrl,
                    focalX, focalY, 100, 50, 50, 100, "", enabled, startAt, endAt
            );
        }

        // Ham dung tuong thich: payload cu chua co mobileVideoAspect
        public HeroSlideItem(
                String id, String title, String subtitle, String provider, String slug,
                String desktopMediaUrl, String mobileMediaUrl, String videoUrl, String mobileVideoUrl,
                String titleLogoUrl, int focalX, int focalY, boolean enabled, String startAt, String endAt
        ) {
            this(
                    id, title, subtitle, provider, slug,
                    desktopMediaUrl, mobileMediaUrl, videoUrl, mobileVideoUrl, "auto", titleLogoUrl,
                    focalX, focalY, 100, 50, 50, 100, "", enabled, startAt, endAt
            );
        }

        public HeroSlideItem(
                String id, String title, String subtitle, String provider, String slug,
                String desktopMediaUrl, String mobileMediaUrl, String videoUrl, String titleLogoUrl,
                int focalX, int focalY, boolean enabled, String startAt, String endAt
        ) {
            this(
                    id, title, subtitle, provider, slug,
                    desktopMediaUrl, mobileMediaUrl, videoUrl, "", "auto", titleLogoUrl,
                    focalX, focalY, 100, 50, 50, 100, "", enabled, startAt, endAt
            );
        }

        @JsonCreator
        public static HeroSlideItem fromJson(
                @JsonProperty("id") String id, @JsonProperty("title") String title,
                @JsonProperty("subtitle") String subtitle, @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug, @JsonProperty("desktopMediaUrl") String desktopMediaUrl,
                @JsonProperty("mobileMediaUrl") String mobileMediaUrl, @JsonProperty("videoUrl") String videoUrl,
                @JsonProperty("mobileVideoUrl") String mobileVideoUrl,
                @JsonProperty("mobileVideoAspect") String mobileVideoAspect,
                @JsonProperty("titleLogoUrl") String titleLogoUrl, @JsonProperty("focalX") Integer focalX,
                @JsonProperty("focalY") Integer focalY, @JsonProperty("mediaScale") Integer mediaScale,
                @JsonProperty("mobileFocalX") Integer mobileFocalX, @JsonProperty("mobileFocalY") Integer mobileFocalY,
                @JsonProperty("mobileMediaScale") Integer mobileMediaScale,
                @JsonProperty("videoFocalX") Integer videoFocalX, @JsonProperty("videoFocalY") Integer videoFocalY,
                @JsonProperty("videoScale") Integer videoScale,
                @JsonProperty("mobileVideoFocalX") Integer mobileVideoFocalX,
                @JsonProperty("mobileVideoFocalY") Integer mobileVideoFocalY,
                @JsonProperty("mobileVideoScale") Integer mobileVideoScale,
                @JsonProperty("imageCrop") FrameCropConfig imageCrop,
                @JsonProperty("mobileImageCrop") FrameCropConfig mobileImageCrop,
                @JsonProperty("videoCrop") FrameCropConfig videoCrop,
                @JsonProperty("mobileVideoCrop") FrameCropConfig mobileVideoCrop,
                @JsonProperty("description") String description, @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("startAt") String startAt, @JsonProperty("endAt") String endAt
        ) {
            return new HeroSlideItem(
                    id, title, subtitle, provider, slug,
                    desktopMediaUrl, mobileMediaUrl, videoUrl, mobileVideoUrl,
                    mobileVideoAspect == null ? "auto" : mobileVideoAspect, titleLogoUrl,
                    focalX == null ? 50 : clamp(focalX, 0, 100),
                    focalY == null ? 50 : clamp(focalY, 0, 100),
                    mediaScale == null ? 100 : clamp(mediaScale, 40, 220),
                    mobileFocalX == null ? 50 : clamp(mobileFocalX, 0, 100),
                    mobileFocalY == null ? 50 : clamp(mobileFocalY, 0, 100),
                    mobileMediaScale == null ? 100 : clamp(mobileMediaScale, 40, 220),
                    videoFocalX == null ? 50 : clamp(videoFocalX, 0, 100),
                    videoFocalY == null ? 50 : clamp(videoFocalY, 0, 100),
                    videoScale == null ? 100 : clamp(videoScale, 40, 220),
                    mobileVideoFocalX == null ? 50 : clamp(mobileVideoFocalX, 0, 100),
                    mobileVideoFocalY == null ? 50 : clamp(mobileVideoFocalY, 0, 100),
                    mobileVideoScale == null ? 100 : clamp(mobileVideoScale, 40, 220),
                    FrameCropConfig.sanitize(imageCrop),
                    FrameCropConfig.sanitize(mobileImageCrop),
                    FrameCropConfig.sanitize(videoCrop),
                    FrameCropConfig.sanitize(mobileVideoCrop),
                    description == null ? "" : description,
                    enabled == null || enabled,
                    startAt, endAt
            );
        }

        public static HeroSlideItem sanitize(HeroSlideItem raw, boolean strict) {
            if (raw == null) return null;
            String startAt = cleanIsoOrNull(raw.startAt(), strict);
            String endAt = cleanIsoOrNull(raw.endAt(), strict);
            if (startAt != null && endAt != null && Instant.parse(endAt).isBefore(Instant.parse(startAt))) {
                if (strict) {
                    throw new IllegalArgumentException("Thời gian kết thúc slide phải sau thời gian bắt đầu.");
                }
                endAt = null;
            }
            String slug = cleanText(raw.slug(), 180, "");
            String provider = cleanText(raw.provider(), 32, slug.isEmpty() ? "" : "kkphim")
                    .toLowerCase(Locale.ROOT);
            int safeScale = raw.mediaScale() == 0 ? 100 : clamp(raw.mediaScale(), 40, 220);
            int safeMobScale = raw.mobileMediaScale() == 0 ? 100 : clamp(raw.mobileMediaScale(), 40, 220);
            int safeVideoScale = raw.videoScale() == 0 ? 100 : clamp(raw.videoScale(), 40, 220);
            int safeMobVideoScale = raw.mobileVideoScale() == 0 ? 100 : clamp(raw.mobileVideoScale(), 40, 220);
            return new HeroSlideItem(
                    cleanId(raw.id(), "slide"),
                    cleanText(raw.title(), 140, ""),
                    cleanText(raw.subtitle(), 320, ""),
                    provider,
                    slug,
                    sanitizeUrlOrPath(raw.desktopMediaUrl(), ""),
                    sanitizeUrlOrPath(raw.mobileMediaUrl(), ""),
                    sanitizeVideoUrlOrEmbed(raw.videoUrl(), ""),
                    sanitizeVideoUrlOrEmbed(raw.mobileVideoUrl(), ""),
                    raw.mobileVideoAspect() != null && MOBILE_VIDEO_ASPECTS.contains(raw.mobileVideoAspect())
                            ? raw.mobileVideoAspect() : "auto",
                    sanitizeUrlOrPath(raw.titleLogoUrl(), ""),
                    clamp(raw.focalX(), 0, 100),
                    clamp(raw.focalY(), 0, 100),
                    safeScale,
                    clamp(raw.mobileFocalX(), 0, 100),
                    clamp(raw.mobileFocalY(), 0, 100),
                    safeMobScale,
                    clamp(raw.videoFocalX(), 0, 100),
                    clamp(raw.videoFocalY(), 0, 100),
                    safeVideoScale,
                    clamp(raw.mobileVideoFocalX(), 0, 100),
                    clamp(raw.mobileVideoFocalY(), 0, 100),
                    safeMobVideoScale,
                    FrameCropConfig.sanitize(raw.imageCrop()),
                    FrameCropConfig.sanitize(raw.mobileImageCrop()),
                    FrameCropConfig.sanitize(raw.videoCrop()),
                    FrameCropConfig.sanitize(raw.mobileVideoCrop()),
                    cleanText(raw.description(), 400, ""),
                    raw.enabled(),
                    startAt,
                    endAt
            );
        }
    }

    public record HeroStudioConfig(
            String displayMode, boolean autoplay, boolean mutedByDefault, boolean loop,
            boolean disableVideoOnMobile, String lockAspectRatio, int heightDesktopPx,
            int heightTabletPx, int heightMobilePx, int titleSizeDesktopPx,
            int titleSizeMobilePx, int gradientOpacity,
            int mobileGradientOpacity, int imageFadeHeightDesktopPct, int imageFadeHeightMobilePct,
            int videoGradientOpacity, int videoGradientOpacityMobile,
            int videoFadeHeightDesktopPct, int videoFadeHeightMobilePct,
            String watchNowLabel, String detailLabel, List<HeroSlideItem> slides,
            int videoStartDelayMs,
            int imageFrameHeightMobilePct, int imageContentOffsetMobilePx, int imageContentOffsetDesktopPx,
            int imageScrimOpacityPct, int mobileScrimOpacityPct,
            int videoScrimOpacityPct, int videoScrimOpacityMobilePct,
            int mobileSeamFadeOpacityPct, int mobileSeamFadeHeightPct
    ) {
        // Ham dung tuong thich 26 tham so cho caller cu chua truyen 6 truong scrim/seam moi
        public HeroStudioConfig(
                String displayMode, boolean autoplay, boolean mutedByDefault, boolean loop,
                boolean disableVideoOnMobile, String lockAspectRatio, int heightDesktopPx,
                int heightTabletPx, int heightMobilePx, int titleSizeDesktopPx,
                int titleSizeMobilePx, int gradientOpacity,
                int mobileGradientOpacity, int imageFadeHeightDesktopPct, int imageFadeHeightMobilePct,
                int videoGradientOpacity, int videoGradientOpacityMobile,
                int videoFadeHeightDesktopPct, int videoFadeHeightMobilePct,
                String watchNowLabel, String detailLabel, List<HeroSlideItem> slides,
                int videoStartDelayMs,
                int imageFrameHeightMobilePct, int imageContentOffsetMobilePx, int imageContentOffsetDesktopPx
        ) {
            this(
                    displayMode, autoplay, mutedByDefault, loop, disableVideoOnMobile, lockAspectRatio,
                    heightDesktopPx, heightTabletPx, heightMobilePx, titleSizeDesktopPx, titleSizeMobilePx,
                    gradientOpacity, mobileGradientOpacity, imageFadeHeightDesktopPct, imageFadeHeightMobilePct,
                    videoGradientOpacity, videoGradientOpacityMobile, videoFadeHeightDesktopPct, videoFadeHeightMobilePct,
                    watchNowLabel, detailLabel, slides, videoStartDelayMs,
                    imageFrameHeightMobilePct, imageContentOffsetMobilePx, imageContentOffsetDesktopPx,
                    gradientOpacity == 0 ? 0 : 65,
                    mobileGradientOpacity == 0 ? 0 : 55,
                    videoGradientOpacity == 0 ? 0 : 60,
                    videoGradientOpacityMobile == 0 ? 0 : 60,
                    52, 18
            );
        }

        // Ham dung tuong thich 23 tham so cho caller cu chua truyen 3 truong khung/le anh
        public HeroStudioConfig(
                String displayMode, boolean autoplay, boolean mutedByDefault, boolean loop,
                boolean disableVideoOnMobile, String lockAspectRatio, int heightDesktopPx,
                int heightTabletPx, int heightMobilePx, int titleSizeDesktopPx,
                int titleSizeMobilePx, int gradientOpacity,
                int mobileGradientOpacity, int imageFadeHeightDesktopPct, int imageFadeHeightMobilePct,
                int videoGradientOpacity, int videoGradientOpacityMobile,
                int videoFadeHeightDesktopPct, int videoFadeHeightMobilePct,
                String watchNowLabel, String detailLabel, List<HeroSlideItem> slides,
                int videoStartDelayMs
        ) {
            this(
                    displayMode, autoplay, mutedByDefault, loop, disableVideoOnMobile, lockAspectRatio,
                    heightDesktopPx, heightTabletPx, heightMobilePx, titleSizeDesktopPx, titleSizeMobilePx,
                    gradientOpacity, mobileGradientOpacity, imageFadeHeightDesktopPct, imageFadeHeightMobilePct,
                    videoGradientOpacity, videoGradientOpacityMobile, videoFadeHeightDesktopPct, videoFadeHeightMobilePct,
                    watchNowLabel, detailLabel, slides, videoStartDelayMs,
                    DEFAULT_HERO_IMAGE_FRAME_HEIGHT_MOBILE_PCT, 0, 0
            );
        }

        // Ham dung tuong thich 22 tham so cho caller cu chua truyen videoStartDelayMs
        public HeroStudioConfig(
                String displayMode, boolean autoplay, boolean mutedByDefault, boolean loop,
                boolean disableVideoOnMobile, String lockAspectRatio, int heightDesktopPx,
                int heightTabletPx, int heightMobilePx, int titleSizeDesktopPx,
                int titleSizeMobilePx, int gradientOpacity,
                int mobileGradientOpacity, int imageFadeHeightDesktopPct, int imageFadeHeightMobilePct,
                int videoGradientOpacity, int videoGradientOpacityMobile,
                int videoFadeHeightDesktopPct, int videoFadeHeightMobilePct,
                String watchNowLabel, String detailLabel, List<HeroSlideItem> slides
        ) {
            this(
                    displayMode, autoplay, mutedByDefault, loop, disableVideoOnMobile, lockAspectRatio,
                    heightDesktopPx, heightTabletPx, heightMobilePx, titleSizeDesktopPx, titleSizeMobilePx,
                    gradientOpacity, mobileGradientOpacity, imageFadeHeightDesktopPct, imageFadeHeightMobilePct,
                    videoGradientOpacity, videoGradientOpacityMobile, videoFadeHeightDesktopPct, videoFadeHeightMobilePct,
                    watchNowLabel, detailLabel, slides, DEFAULT_HERO_VIDEO_START_DELAY_MS,
                    DEFAULT_HERO_IMAGE_FRAME_HEIGHT_MOBILE_PCT, 0, 0
            );
        }

        // Ham dung tuong thich 15 tham so cho payload/test cu
        public HeroStudioConfig(
                String displayMode, boolean autoplay, boolean mutedByDefault, boolean loop,
                boolean disableVideoOnMobile, String lockAspectRatio, int heightDesktopPx,
                int heightTabletPx, int heightMobilePx, int titleSizeDesktopPx,
                int titleSizeMobilePx, int gradientOpacity, String watchNowLabel,
                String detailLabel, List<HeroSlideItem> slides
        ) {
            this(
                    displayMode, autoplay, mutedByDefault, loop, disableVideoOnMobile, lockAspectRatio,
                    heightDesktopPx, heightTabletPx, heightMobilePx, titleSizeDesktopPx, titleSizeMobilePx,
                    gradientOpacity, 85, 78, 78, 38, 42, 32, 36,
                    watchNowLabel, detailLabel, slides, DEFAULT_HERO_VIDEO_START_DELAY_MS,
                    DEFAULT_HERO_IMAGE_FRAME_HEIGHT_MOBILE_PCT, 0, 0
            );
        }

        @JsonCreator
        public static HeroStudioConfig fromJson(
                @JsonProperty("displayMode") String displayMode, @JsonProperty("autoplay") Boolean autoplay,
                @JsonProperty("mutedByDefault") Boolean mutedByDefault, @JsonProperty("loop") Boolean loop,
                @JsonProperty("disableVideoOnMobile") Boolean disableVideoOnMobile,
                @JsonProperty("lockAspectRatio") String lockAspectRatio,
                @JsonProperty("heightDesktopPx") Integer heightDesktopPx, @JsonProperty("heightTabletPx") Integer heightTabletPx,
                @JsonProperty("heightMobilePx") Integer heightMobilePx,
                @JsonProperty("titleSizeDesktopPx") Integer titleSizeDesktopPx,
                @JsonProperty("titleSizeMobilePx") Integer titleSizeMobilePx,
                @JsonProperty("gradientOpacity") Integer gradientOpacity,
                @JsonProperty("mobileGradientOpacity") Integer mobileGradientOpacity,
                @JsonProperty("imageFadeHeightDesktopPct") Integer imageFadeHeightDesktopPct,
                @JsonProperty("imageFadeHeightMobilePct") Integer imageFadeHeightMobilePct,
                @JsonProperty("videoGradientOpacity") Integer videoGradientOpacity,
                @JsonProperty("videoGradientOpacityMobile") Integer videoGradientOpacityMobile,
                @JsonProperty("videoFadeHeightDesktopPct") Integer videoFadeHeightDesktopPct,
                @JsonProperty("videoFadeHeightMobilePct") Integer videoFadeHeightMobilePct,
                @JsonProperty("watchNowLabel") String watchNowLabel, @JsonProperty("detailLabel") String detailLabel,
                @JsonProperty("slides") List<HeroSlideItem> slides,
                @JsonProperty("videoStartDelayMs") Integer videoStartDelayMs,
                @JsonProperty("imageFrameHeightMobilePct") Integer imageFrameHeightMobilePct,
                @JsonProperty("imageContentOffsetMobilePx") Integer imageContentOffsetMobilePx,
                @JsonProperty("imageContentOffsetDesktopPx") Integer imageContentOffsetDesktopPx,
                @JsonProperty("imageScrimOpacityPct") Integer imageScrimOpacityPct,
                @JsonProperty("mobileScrimOpacityPct") Integer mobileScrimOpacityPct,
                @JsonProperty("videoScrimOpacityPct") Integer videoScrimOpacityPct,
                @JsonProperty("videoScrimOpacityMobilePct") Integer videoScrimOpacityMobilePct,
                @JsonProperty("mobileSeamFadeOpacityPct") Integer mobileSeamFadeOpacityPct,
                @JsonProperty("mobileSeamFadeHeightPct") Integer mobileSeamFadeHeightPct
        ) {
            int safeGrad = gradientOpacity == null ? 85 : gradientOpacity;
            int safeMobileGrad = mobileGradientOpacity == null ? 85 : mobileGradientOpacity;
            int safeVideoGrad = videoGradientOpacity == null ? 38 : videoGradientOpacity;
            int safeVideoMobGrad = videoGradientOpacityMobile == null ? 42 : videoGradientOpacityMobile;
            return new HeroStudioConfig(
                    displayMode,
                    autoplay == null || autoplay,
                    mutedByDefault == null || mutedByDefault,
                    loop == null || loop,
                    disableVideoOnMobile != null && disableVideoOnMobile,
                    lockAspectRatio,
                    heightDesktopPx == null ? 780 : heightDesktopPx,
                    heightTabletPx == null ? 620 : heightTabletPx,
                    heightMobilePx == null ? 520 : heightMobilePx,
                    titleSizeDesktopPx == null ? 48 : titleSizeDesktopPx,
                    titleSizeMobilePx == null ? 28 : titleSizeMobilePx,
                    safeGrad,
                    safeMobileGrad,
                    imageFadeHeightDesktopPct == null ? 78 : imageFadeHeightDesktopPct,
                    imageFadeHeightMobilePct == null ? 78 : imageFadeHeightMobilePct,
                    safeVideoGrad,
                    safeVideoMobGrad,
                    videoFadeHeightDesktopPct == null ? 32 : videoFadeHeightDesktopPct,
                    videoFadeHeightMobilePct == null ? 36 : videoFadeHeightMobilePct,
                    watchNowLabel,
                    detailLabel,
                    slides == null ? List.of() : slides,
                    videoStartDelayMs == null ? DEFAULT_HERO_VIDEO_START_DELAY_MS : clamp(videoStartDelayMs, 0, 10000),
                    imageFrameHeightMobilePct == null
                            ? DEFAULT_HERO_IMAGE_FRAME_HEIGHT_MOBILE_PCT
                            : clamp(imageFrameHeightMobilePct, 35, 100),
                    imageContentOffsetMobilePx == null ? 0 : clamp(imageContentOffsetMobilePx, -200, 240),
                    imageContentOffsetDesktopPx == null ? 0 : clamp(imageContentOffsetDesktopPx, -200, 240),
                    imageScrimOpacityPct == null ? (safeGrad == 0 ? 0 : 65) : clamp(imageScrimOpacityPct, 0, 100),
                    mobileScrimOpacityPct == null ? (safeMobileGrad == 0 ? 0 : 55) : clamp(mobileScrimOpacityPct, 0, 100),
                    videoScrimOpacityPct == null ? (safeVideoGrad == 0 ? 0 : 60) : clamp(videoScrimOpacityPct, 0, 100),
                    videoScrimOpacityMobilePct == null ? (safeVideoMobGrad == 0 ? 0 : 60) : clamp(videoScrimOpacityMobilePct, 0, 100),
                    mobileSeamFadeOpacityPct == null ? 52 : clamp(mobileSeamFadeOpacityPct, 0, 100),
                    mobileSeamFadeHeightPct == null ? 18 : clamp(mobileSeamFadeHeightPct, 4, 40)
            );
        }

        public static HeroStudioConfig defaults() {
            return new HeroStudioConfig(
                    "slider", true, true, true, false, "viewport",
                    780, 620, 520, 48, 28,
                    85, 85, 78, 78, 38, 42, 32, 36,
                    "Xem ngay", "Chi tiết", List.of(), DEFAULT_HERO_VIDEO_START_DELAY_MS,
                    DEFAULT_HERO_IMAGE_FRAME_HEIGHT_MOBILE_PCT, 0, 0,
                    65, 55, 60, 60, 52, 18
            );
        }

        public HeroStudioConfig withSlides(List<HeroSlideItem> nextSlides) {
            return new HeroStudioConfig(
                    displayMode, autoplay, mutedByDefault, loop, disableVideoOnMobile, lockAspectRatio,
                    heightDesktopPx, heightTabletPx, heightMobilePx, titleSizeDesktopPx, titleSizeMobilePx,
                    gradientOpacity, mobileGradientOpacity, imageFadeHeightDesktopPct, imageFadeHeightMobilePct,
                    videoGradientOpacity, videoGradientOpacityMobile, videoFadeHeightDesktopPct, videoFadeHeightMobilePct,
                    watchNowLabel, detailLabel, nextSlides == null ? List.of() : List.copyOf(nextSlides), videoStartDelayMs,
                    imageFrameHeightMobilePct, imageContentOffsetMobilePx, imageContentOffsetDesktopPx,
                    imageScrimOpacityPct, mobileScrimOpacityPct, videoScrimOpacityPct, videoScrimOpacityMobilePct,
                    mobileSeamFadeOpacityPct, mobileSeamFadeHeightPct
            );
        }

        public HeroStudioConfig withPlaybackAndSlides(
                String nextDisplayMode, boolean nextAutoplay, boolean nextMutedByDefault,
                boolean nextLoop, List<HeroSlideItem> nextSlides
        ) {
            return new HeroStudioConfig(
                    nextDisplayMode, nextAutoplay, nextMutedByDefault, nextLoop,
                    disableVideoOnMobile, lockAspectRatio,
                    heightDesktopPx, heightTabletPx, heightMobilePx, titleSizeDesktopPx, titleSizeMobilePx,
                    gradientOpacity, mobileGradientOpacity, imageFadeHeightDesktopPct, imageFadeHeightMobilePct,
                    videoGradientOpacity, videoGradientOpacityMobile, videoFadeHeightDesktopPct, videoFadeHeightMobilePct,
                    watchNowLabel, detailLabel, nextSlides == null ? List.of() : List.copyOf(nextSlides), videoStartDelayMs,
                    imageFrameHeightMobilePct, imageContentOffsetMobilePx, imageContentOffsetDesktopPx,
                    imageScrimOpacityPct, mobileScrimOpacityPct, videoScrimOpacityPct, videoScrimOpacityMobilePct,
                    mobileSeamFadeOpacityPct, mobileSeamFadeHeightPct
            );
        }

        public static HeroStudioConfig sanitize(HeroStudioConfig raw, boolean strict) {
            if (raw == null) return defaults();
            List<HeroSlideItem> cleanSlides = new ArrayList<>();
            if (raw.slides() != null) {
                for (HeroSlideItem s : raw.slides()) {
                    if (cleanSlides.size() >= MAX_SLIDES) break;
                    HeroSlideItem clean = HeroSlideItem.sanitize(s, strict);
                    if (clean != null) cleanSlides.add(clean);
                }
            }
            return new HeroStudioConfig(
                    normalizeChoice(raw.displayMode(), DISPLAY_MODES, "slider"),
                    raw.autoplay(),
                    raw.mutedByDefault(),
                    raw.loop(),
                    raw.disableVideoOnMobile(),
                    normalizeChoice(raw.lockAspectRatio(), ASPECT_RATIOS, "viewport"),
                    positiveOrDefault(raw.heightDesktopPx(), 780, 520, 1440),
                    positiveOrDefault(raw.heightTabletPx(), 620, 440, 840),
                    positiveOrDefault(raw.heightMobilePx(), 520, 360, 920),
                    positiveOrDefault(raw.titleSizeDesktopPx(), 48, 24, 72),
                    positiveOrDefault(raw.titleSizeMobilePx(), 28, 20, 44),
                    clamp(raw.gradientOpacity(), 0, 100),
                    clamp(raw.mobileGradientOpacity(), 0, 100),
                    clamp(raw.imageFadeHeightDesktopPct(), 0, 100),
                    clamp(raw.imageFadeHeightMobilePct(), 0, 100),
                    clamp(raw.videoGradientOpacity(), 0, 100),
                    clamp(raw.videoGradientOpacityMobile(), 0, 100),
                    clamp(raw.videoFadeHeightDesktopPct(), 0, 100),
                    clamp(raw.videoFadeHeightMobilePct(), 0, 100),
                    cleanText(raw.watchNowLabel(), 40, "Xem ngay"),
                    cleanText(raw.detailLabel(), 40, "Chi tiết"),
                    List.copyOf(cleanSlides),
                    clamp(raw.videoStartDelayMs(), 0, 10000),
                    clamp(raw.imageFrameHeightMobilePct(), 35, 100),
                    clamp(raw.imageContentOffsetMobilePx(), -200, 240),
                    clamp(raw.imageContentOffsetDesktopPx(), -200, 240),
                    clamp(raw.imageScrimOpacityPct(), 0, 100),
                    clamp(raw.mobileScrimOpacityPct(), 0, 100),
                    clamp(raw.videoScrimOpacityPct(), 0, 100),
                    clamp(raw.videoScrimOpacityMobilePct(), 0, 100),
                    clamp(raw.mobileSeamFadeOpacityPct(), 0, 100),
                    clamp(raw.mobileSeamFadeHeightPct(), 4, 40)
            );
        }
    }

    public record HomeSectionConfig(
            String id, String type, String title, String sourceType, String variant,
            boolean numbered, int limit, boolean enabled, int order, String adId
    ) {
        @JsonCreator
        public static HomeSectionConfig fromJson(
                @JsonProperty("id") String id, @JsonProperty("type") String type,
                @JsonProperty("title") String title, @JsonProperty("sourceType") String sourceType,
                @JsonProperty("variant") String variant, @JsonProperty("numbered") Boolean numbered,
                @JsonProperty("limit") Integer limit, @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("order") Integer order, @JsonProperty("adId") String adId
        ) {
            return new HomeSectionConfig(
                    id, type, title, sourceType, variant,
                    Boolean.TRUE.equals(numbered),
                    limit == null ? 18 : limit,
                    enabled == null || enabled,
                    order == null ? 0 : order,
                    adId
            );
        }

        public static HomeSectionConfig sanitize(HomeSectionConfig raw, int fallbackOrder) {
            if (raw == null) return null;
            String type = normalizeChoice(raw.type(), SECTION_TYPES, "carousel");
            String adId = (raw.adId() != null && !raw.adId().isBlank()) ? cleanText(raw.adId(), 80, "") : null;
            if (!"ad_row".equals(type) && adId != null && adId.isBlank()) {
                adId = null;
            }
            return new HomeSectionConfig(
                    cleanId(raw.id(), "sec"),
                    type,
                    cleanText(raw.title(), 80, defaultTitleFor(type)),
                    cleanSourceType(raw.sourceType()),
                    normalizeChoice(raw.variant(), SECTION_VARIANTS, "portrait"),
                    raw.numbered(),
                    positiveOrDefault(raw.limit(), 18, 4, 24),
                    raw.enabled(),
                    raw.order() < 0 ? fallbackOrder : raw.order(),
                    adId
            );
        }

        private static String defaultTitleFor(String type) {
            return switch (type) {
                case "categories" -> "Khám phá thể loại";
                case "continue_watching" -> "Tiếp tục xem";
                case "spotlight" -> "Đề xuất nổi bật";
                case "ad_row" -> "Quảng cáo tài trợ";
                case "community_highlights" -> "Cộng đồng & Bình luận";
                default -> "Danh sách phim";
            };
        }
    }

    public record ThemeStylingConfig(
            String defaultTheme, String brandColor, String lightBrandColor,
            String borderRadiusPreset, String fontPreset, String cardStyle,
            int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
            String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
            String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
            String springStyle, String summerSunIntensity, boolean summerFocusGlow,
            String fallLeafStyle, String rainStyle, String rainCardDrip,
            boolean rainThunderEnabled, String rainThunderFrequency,
            String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
            boolean seasonalSoundEnabled, int seasonalSoundVolume,
            int moonlightDarkness, int moonlightCardDim, int moonlightBrightness,
            boolean siteBackgroundEnabled, String siteBackgroundUrl, String uiSkinMode,
            String heroFadeColor, String pageBgColor, String surfaceColor,
            String footerBgColor, String footerElementColor,
            boolean previewDesktopEnabled, boolean previewMobileEnabled, boolean previewAutoplayTrailer,
            int previewHoverDelayMs, int previewLongPressMs,
            String previewMobilePopupMode, boolean previewTvEnabled, boolean previewProgressBar
    ) {
        // Ham dung tuong thich 45 tham so (truoc khi co previewMobilePopupMode, previewTvEnabled, previewProgressBar)
        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
                boolean seasonalSoundEnabled, int seasonalSoundVolume,
                int moonlightDarkness, int moonlightCardDim, int moonlightBrightness,
                boolean siteBackgroundEnabled, String siteBackgroundUrl, String uiSkinMode,
                String heroFadeColor, String pageBgColor, String surfaceColor,
                String footerBgColor, String footerElementColor,
                boolean previewDesktopEnabled, boolean previewMobileEnabled, boolean previewAutoplayTrailer,
                int previewHoverDelayMs, int previewLongPressMs
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    seasonalSoundEnabled, seasonalSoundVolume, moonlightDarkness, moonlightCardDim, moonlightBrightness,
                    siteBackgroundEnabled, siteBackgroundUrl, uiSkinMode,
                    heroFadeColor, pageBgColor, surfaceColor, footerBgColor, footerElementColor,
                    previewDesktopEnabled, previewMobileEnabled, previewAutoplayTrailer,
                    previewHoverDelayMs, previewLongPressMs,
                    "tap", true, true);
        }

        // Ham dung tuong thich 40 tham so (truoc khi co cau hinh card preview)
        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
                boolean seasonalSoundEnabled, int seasonalSoundVolume,
                int moonlightDarkness, int moonlightCardDim, int moonlightBrightness,
                boolean siteBackgroundEnabled, String siteBackgroundUrl, String uiSkinMode,
                String heroFadeColor, String pageBgColor, String surfaceColor,
                String footerBgColor, String footerElementColor
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    seasonalSoundEnabled, seasonalSoundVolume, moonlightDarkness, moonlightCardDim, moonlightBrightness,
                    siteBackgroundEnabled, siteBackgroundUrl, uiSkinMode,
                    heroFadeColor, pageBgColor, surfaceColor, footerBgColor, footerElementColor,
                    true, true, true, 300, 500, "tap", true, true);
        }
        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
                boolean seasonalSoundEnabled, int seasonalSoundVolume,
                int moonlightDarkness, int moonlightCardDim, int moonlightBrightness,
                boolean siteBackgroundEnabled, String siteBackgroundUrl, String uiSkinMode
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    seasonalSoundEnabled, seasonalSoundVolume, moonlightDarkness, moonlightCardDim, moonlightBrightness,
                    siteBackgroundEnabled, siteBackgroundUrl, uiSkinMode, "", "", "", "", "");
        }

        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
                boolean seasonalSoundEnabled, int seasonalSoundVolume,
                int moonlightDarkness, int moonlightCardDim, int moonlightBrightness,
                boolean siteBackgroundEnabled, String siteBackgroundUrl
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    seasonalSoundEnabled, seasonalSoundVolume, moonlightDarkness, moonlightCardDim, moonlightBrightness,
                    siteBackgroundEnabled, siteBackgroundUrl, "classic");
        }
        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    "off", "medium", true, "medium", "heavy", "medium", true,
                    "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                    true, "medium", "", "", DEFAULT_SEASONAL_TARGETS, true, 65, 35, 15, 65);
        }

        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterFrostBorder ? "medium" : "off",
                    winterFrostBorder ? "heavy" : "off",
                    winterFrostBorder ? "medium" : "off",
                    true,
                    "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                    true, "medium", "", "", DEFAULT_SEASONAL_TARGETS, true, 65, 35, 15, 65);
        }

        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, boolean fallLeafAccumulation
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterCardFrost, fallLeafAccumulation,
                    "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                    true, "medium", "", "", DEFAULT_SEASONAL_TARGETS, true, 65, 35, 15, 65);
        }

        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterCardFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, false, fallLeafStyle, rainStyle, rainCardDrip,
                    true, "medium", "", "", DEFAULT_SEASONAL_TARGETS, true, 65, 35, 15, 65);
        }

        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterCardFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    true, 65, 35, 15, 65);
        }

        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    true, 65, 35, 15, 65);
        }

        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
                boolean seasonalSoundEnabled, int seasonalSoundVolume
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    seasonalSoundEnabled, seasonalSoundVolume, 35, 15, 65);
        }

        // Ham dung tuong thich 32 tham so cho caller cu chua co anh nen toan trang
        public ThemeStylingConfig(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                int gridColumnsDesktop, int gridColumnsMobile, boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost, boolean fallLeafAccumulation,
                String springStyle, String summerSunIntensity, boolean summerFocusGlow,
                String fallLeafStyle, String rainStyle, String rainCardDrip,
                boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
                boolean seasonalSoundEnabled, int seasonalSoundVolume,
                int moonlightDarkness, int moonlightCardDim, int moonlightBrightness
        ) {
            this(defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel, seasonalTargets,
                    seasonalSoundEnabled, seasonalSoundVolume, moonlightDarkness, moonlightCardDim, moonlightBrightness,
                    false, "");
        }

        // Overload 32 tham so giu tuong thich nguoc cho caller goi truc tiep fromJson (khong gan @JsonCreator de tranh xung dot Jackson)
        public static ThemeStylingConfig fromJson(
                String defaultTheme, String brandColor, String lightBrandColor,
                String borderRadiusPreset, String fontPreset, String cardStyle,
                Integer gridColumnsDesktop, Integer gridColumnsMobile, Boolean enableHoverPreview,
                String seasonalEffect, String seasonalIntensity, Boolean winterFrostBorder,
                String winterCardFrost, String winterSectionFrost, String winterPanelFrost,
                Boolean fallLeafAccumulation, String springStyle, String summerSunIntensity,
                Boolean summerFocusGlow, String fallLeafStyle, String rainStyle, String rainCardDrip,
                Boolean rainThunderEnabled, String rainThunderFrequency,
                String seasonalHideLabel, String seasonalShowLabel, List<String> seasonalTargets,
                Boolean seasonalSoundEnabled, Integer seasonalSoundVolume,
                Integer moonlightDarkness, Integer moonlightCardDim, Integer moonlightBrightness
        ) {
            return fromJson(
                    defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop, gridColumnsMobile, enableHoverPreview,
                    seasonalEffect, seasonalIntensity, winterFrostBorder,
                    winterCardFrost, winterSectionFrost, winterPanelFrost, fallLeafAccumulation,
                    springStyle, summerSunIntensity, summerFocusGlow, fallLeafStyle, rainStyle, rainCardDrip,
                    rainThunderEnabled, rainThunderFrequency, seasonalHideLabel, seasonalShowLabel,
                    seasonalTargets, seasonalSoundEnabled, seasonalSoundVolume,
                    moonlightDarkness, moonlightCardDim, moonlightBrightness,
                    false, "", "classic", "", "", "", "", "",
                    true, true, true, 300, 500, "tap", true, true
            );
        }

        @JsonCreator
        public static ThemeStylingConfig fromJson(
                @JsonProperty("defaultTheme") String defaultTheme, @JsonProperty("brandColor") String brandColor,
                @JsonProperty("lightBrandColor") String lightBrandColor,
                @JsonProperty("borderRadiusPreset") String borderRadiusPreset,
                @JsonProperty("fontPreset") String fontPreset, @JsonProperty("cardStyle") String cardStyle,
                @JsonProperty("gridColumnsDesktop") Integer gridColumnsDesktop,
                @JsonProperty("gridColumnsMobile") Integer gridColumnsMobile,
                @JsonProperty("enableHoverPreview") Boolean enableHoverPreview,
                @JsonProperty("seasonalEffect") String seasonalEffect,
                @JsonProperty("seasonalIntensity") String seasonalIntensity,
                @JsonProperty("winterFrostBorder") Boolean winterFrostBorder,
                @JsonProperty("winterCardFrost") String winterCardFrost,
                @JsonProperty("winterSectionFrost") String winterSectionFrost,
                @JsonProperty("winterPanelFrost") String winterPanelFrost,
                @JsonProperty("fallLeafAccumulation") Boolean fallLeafAccumulation,
                @JsonProperty("springStyle") String springStyle,
                @JsonProperty("summerSunIntensity") String summerSunIntensity,
                @JsonProperty("summerFocusGlow") Boolean summerFocusGlow,
                @JsonProperty("fallLeafStyle") String fallLeafStyle,
                @JsonProperty("rainStyle") String rainStyle,
                @JsonProperty("rainCardDrip") String rainCardDrip,
                @JsonProperty("rainThunderEnabled") Boolean rainThunderEnabled,
                @JsonProperty("rainThunderFrequency") String rainThunderFrequency,
                @JsonProperty("seasonalHideLabel") String seasonalHideLabel,
                @JsonProperty("seasonalShowLabel") String seasonalShowLabel,
                @JsonProperty("seasonalTargets") List<String> seasonalTargets,
                @JsonProperty("seasonalSoundEnabled") Boolean seasonalSoundEnabled,
                @JsonProperty("seasonalSoundVolume") Integer seasonalSoundVolume,
                @JsonProperty("moonlightDarkness") Integer moonlightDarkness,
                @JsonProperty("moonlightCardDim") Integer moonlightCardDim,
                @JsonProperty("moonlightBrightness") Integer moonlightBrightness,
                @JsonProperty("siteBackgroundEnabled") Boolean siteBackgroundEnabled,
                @JsonProperty("siteBackgroundUrl") String siteBackgroundUrl,
                @JsonProperty("uiSkinMode") String uiSkinMode,
                @JsonProperty("heroFadeColor") String heroFadeColor,
                @JsonProperty("pageBgColor") String pageBgColor,
                @JsonProperty("surfaceColor") String surfaceColor,
                @JsonProperty("footerBgColor") String footerBgColor,
                @JsonProperty("footerElementColor") String footerElementColor,
                @JsonProperty("previewDesktopEnabled") Boolean previewDesktopEnabled,
                @JsonProperty("previewMobileEnabled") Boolean previewMobileEnabled,
                @JsonProperty("previewAutoplayTrailer") Boolean previewAutoplayTrailer,
                @JsonProperty("previewHoverDelayMs") Integer previewHoverDelayMs,
                @JsonProperty("previewLongPressMs") Integer previewLongPressMs,
                @JsonProperty("previewMobilePopupMode") String previewMobilePopupMode,
                @JsonProperty("previewTvEnabled") Boolean previewTvEnabled,
                @JsonProperty("previewProgressBar") Boolean previewProgressBar
        ) {
            boolean legacyFrost = winterFrostBorder == null || winterFrostBorder;
            String resolvedCardFrost = winterCardFrost != null ? winterCardFrost : (legacyFrost ? "medium" : "off");
            String resolvedSectionFrost = winterSectionFrost != null ? winterSectionFrost : (legacyFrost ? "heavy" : "off");
            String resolvedPanelFrost = winterPanelFrost != null ? winterPanelFrost : resolvedCardFrost;
            int resolvedSoundVolume = seasonalSoundVolume == null
                    ? 65
                    : Math.max(0, Math.min(100, seasonalSoundVolume));
            int resolvedMoonDarkness = moonlightDarkness == null ? 35 : Math.max(0, Math.min(80, moonlightDarkness));
            int resolvedMoonCardDim = moonlightCardDim == null ? 15 : Math.max(0, Math.min(80, moonlightCardDim));
            int resolvedMoonBrightness = moonlightBrightness == null ? 65 : Math.max(0, Math.min(100, moonlightBrightness));
            int resolvedHoverDelay = previewHoverDelayMs == null ? 300 : clamp(previewHoverDelayMs, 150, 2000);
            int resolvedLongPress = previewLongPressMs == null ? 500 : clamp(previewLongPressMs, 250, 1200);
            return new ThemeStylingConfig(
                    defaultTheme, brandColor, lightBrandColor, borderRadiusPreset, fontPreset, cardStyle,
                    gridColumnsDesktop == null ? 5 : gridColumnsDesktop,
                    gridColumnsMobile == null ? 2 : gridColumnsMobile,
                    enableHoverPreview == null || enableHoverPreview,
                    seasonalEffect == null ? "off" : seasonalEffect,
                    seasonalIntensity == null ? "medium" : seasonalIntensity,
                    legacyFrost,
                    resolvedCardFrost,
                    resolvedSectionFrost,
                    resolvedPanelFrost,
                    fallLeafAccumulation == null || fallLeafAccumulation,
                    springStyle == null ? "blossom_mix" : springStyle,
                    summerSunIntensity == null ? "warm" : summerSunIntensity,
                    false,
                    fallLeafStyle == null ? "maple_mix" : fallLeafStyle,
                    rainStyle == null ? "steady" : rainStyle,
                    rainCardDrip == null ? "medium" : rainCardDrip,
                    rainThunderEnabled == null || rainThunderEnabled,
                    rainThunderFrequency == null ? "medium" : rainThunderFrequency,
                    seasonalHideLabel == null ? "" : seasonalHideLabel,
                    seasonalShowLabel == null ? "" : seasonalShowLabel,
                    seasonalTargets == null ? DEFAULT_SEASONAL_TARGETS : seasonalTargets,
                    seasonalSoundEnabled == null || seasonalSoundEnabled,
                    resolvedSoundVolume,
                    resolvedMoonDarkness,
                    resolvedMoonCardDim,
                    resolvedMoonBrightness,
                    Boolean.TRUE.equals(siteBackgroundEnabled),
                    sanitizeUrlOrPath(siteBackgroundUrl, ""),
                    normalizeChoice(uiSkinMode, SKIN_MODES, "classic"),
                    sanitizeOptionalColor(heroFadeColor),
                    sanitizeOptionalColor(pageBgColor),
                    sanitizeOptionalColor(surfaceColor),
                    sanitizeOptionalColor(footerBgColor),
                    sanitizeOptionalColor(footerElementColor),
                    previewDesktopEnabled == null || previewDesktopEnabled,
                    previewMobileEnabled == null || previewMobileEnabled,
                    previewAutoplayTrailer == null || previewAutoplayTrailer,
                    resolvedHoverDelay,
                    resolvedLongPress,
                    normalizeChoice(previewMobilePopupMode, PREVIEW_MOBILE_POPUP_MODES, "tap"),
                    previewTvEnabled == null || previewTvEnabled,
                    previewProgressBar == null || previewProgressBar
            );
        }

        public static ThemeStylingConfig defaults() {
            return new ThemeStylingConfig(
                    "dark", "#c9a45c", "#8a6a2f", "cinematic",
                    "be_vietnam", "portrait", 5, 2, true,
                    "off", "medium", true, "medium", "heavy", "medium", true,
                    "blossom_mix", "warm", false, "maple_mix", "steady", "medium",
                    true, "medium", "", "", DEFAULT_SEASONAL_TARGETS, true, 65, 35, 15, 65,
                    false, "", "classic", "", "", "", "", "",
                    true, true, true, 300, 500, "tap", true, true
            );
        }

        public static ThemeStylingConfig sanitize(ThemeStylingConfig raw) {
            if (raw == null) return defaults();
            String cardFrost = normalizeChoice(raw.winterCardFrost(), FROST_LEVELS,
                    raw.winterFrostBorder() ? "medium" : "off");
            String sectionFrost = normalizeChoice(raw.winterSectionFrost(), FROST_LEVELS,
                    raw.winterFrostBorder() ? "heavy" : "off");
            String panelFrost = normalizeChoice(raw.winterPanelFrost(), FROST_LEVELS,
                    cardFrost);
            boolean frostEnabled = !"off".equals(cardFrost) || !"off".equals(sectionFrost) || !"off".equals(panelFrost);
            return new ThemeStylingConfig(
                    "light".equalsIgnoreCase(raw.defaultTheme()) ? "light" : "dark",
                    sanitizeColor(raw.brandColor(), "#c9a45c"),
                    sanitizeColor(raw.lightBrandColor(), "#8a6a2f"),
                    normalizeChoice(raw.borderRadiusPreset(), RADIUS_PRESETS, "cinematic"),
                    normalizeChoice(raw.fontPreset(), FONT_PRESETS, "be_vietnam"),
                    normalizeChoice(raw.cardStyle(), CARD_STYLES, "portrait"),
                    positiveOrDefault(raw.gridColumnsDesktop(), 5, 3, 6),
                    positiveOrDefault(raw.gridColumnsMobile(), 2, 2, 3),
                    raw.enableHoverPreview(),
                    normalizeChoice(raw.seasonalEffect(), SEASONAL_EFFECTS, "off"),
                    normalizeChoice(raw.seasonalIntensity(), SEASONAL_INTENSITIES, "medium"),
                    frostEnabled,
                    cardFrost,
                    sectionFrost,
                    panelFrost,
                    raw.fallLeafAccumulation(),
                    normalizeChoice(raw.springStyle(), SPRING_STYLES, "blossom_mix"),
                    normalizeChoice(raw.summerSunIntensity(), SUMMER_SUN_INTENSITIES, "warm"),
                    false,
                    normalizeChoice(raw.fallLeafStyle(), FALL_LEAF_STYLES, "maple_mix"),
                    normalizeChoice(raw.rainStyle(), RAIN_STYLES, "steady"),
                    normalizeChoice(raw.rainCardDrip(), FROST_LEVELS, "medium"),
                    raw.rainThunderEnabled(),
                    normalizeChoice(raw.rainThunderFrequency(), THUNDER_FREQUENCIES, "medium"),
                    cleanText(raw.seasonalHideLabel(), 40, ""),
                    cleanText(raw.seasonalShowLabel(), 40, ""),
                    sanitizeSeasonalTargets(raw.seasonalTargets()),
                    raw.seasonalSoundEnabled(),
                    Math.max(0, Math.min(100, raw.seasonalSoundVolume())),
                    Math.max(0, Math.min(80, raw.moonlightDarkness())),
                    Math.max(0, Math.min(80, raw.moonlightCardDim())),
                    Math.max(0, Math.min(100, raw.moonlightBrightness())),
                    raw.siteBackgroundEnabled(),
                    sanitizeUrlOrPath(raw.siteBackgroundUrl(), ""),
                    normalizeChoice(raw.uiSkinMode(), SKIN_MODES, "classic"),
                    sanitizeOptionalColor(raw.heroFadeColor()),
                    sanitizeOptionalColor(raw.pageBgColor()),
                    sanitizeOptionalColor(raw.surfaceColor()),
                    sanitizeOptionalColor(raw.footerBgColor()),
                    sanitizeOptionalColor(raw.footerElementColor()),
                    raw.previewDesktopEnabled(),
                    raw.previewMobileEnabled(),
                    raw.previewAutoplayTrailer(),
                    clamp(raw.previewHoverDelayMs() <= 0 ? 300 : raw.previewHoverDelayMs(), 150, 2000),
                    clamp(raw.previewLongPressMs() <= 0 ? 500 : raw.previewLongPressMs(), 250, 1200),
                    normalizeChoice(raw.previewMobilePopupMode(), PREVIEW_MOBILE_POPUP_MODES, "tap"),
                    raw.previewTvEnabled(),
                    raw.previewProgressBar()
            );
        }

        private static List<String> sanitizeSeasonalTargets(List<String> raw) {
            if (raw == null) return DEFAULT_SEASONAL_TARGETS;
            List<String> clean = new ArrayList<>();
            for (String item : raw) {
                if (item == null) continue;
                String norm = item.trim().toLowerCase(Locale.ROOT);
                if (SEASONAL_TARGETS_SET.contains(norm) && !clean.contains(norm)) {
                    clean.add(norm);
                }
            }
            return List.copyOf(clean);
        }
    }

    public record NavFooterConfig(
            String searchPlaceholder, String footerText, String footerDisclaimer,
            boolean hideTvLink, boolean hideWatchRoomLink, boolean hideShortDramaLink,
            boolean footerQrEnabled, boolean footerSignalBadgeEnabled, String footerSignalUrl
    ) {
        public NavFooterConfig(
                String searchPlaceholder, String footerText, String footerDisclaimer,
                boolean hideTvLink, boolean hideWatchRoomLink
        ) {
            this(searchPlaceholder, footerText, footerDisclaimer, hideTvLink, hideWatchRoomLink, false,
                    true, true, DEFAULT_SIGNAL_GROUP_URL);
        }

        public NavFooterConfig(
                String searchPlaceholder, String footerText, String footerDisclaimer,
                boolean hideTvLink, boolean hideWatchRoomLink, boolean hideShortDramaLink
        ) {
            this(searchPlaceholder, footerText, footerDisclaimer, hideTvLink, hideWatchRoomLink, hideShortDramaLink,
                    true, true, DEFAULT_SIGNAL_GROUP_URL);
        }

        @JsonCreator
        public static NavFooterConfig fromJson(
                @JsonProperty("searchPlaceholder") String searchPlaceholder,
                @JsonProperty("footerText") String footerText,
                @JsonProperty("footerDisclaimer") String footerDisclaimer,
                @JsonProperty("hideTvLink") Boolean hideTvLink,
                @JsonProperty("hideWatchRoomLink") Boolean hideWatchRoomLink,
                @JsonProperty("hideShortDramaLink") Boolean hideShortDramaLink,
                @JsonProperty("footerQrEnabled") Boolean footerQrEnabled,
                @JsonProperty("footerSignalBadgeEnabled") Boolean footerSignalBadgeEnabled,
                @JsonProperty("footerSignalUrl") String footerSignalUrl
        ) {
            return new NavFooterConfig(
                    searchPlaceholder, footerText, footerDisclaimer,
                    Boolean.TRUE.equals(hideTvLink), Boolean.TRUE.equals(hideWatchRoomLink),
                    Boolean.TRUE.equals(hideShortDramaLink),
                    footerQrEnabled == null || footerQrEnabled,
                    footerSignalBadgeEnabled == null || footerSignalBadgeEnabled,
                    sanitizeUrlOrPath(footerSignalUrl, DEFAULT_SIGNAL_GROUP_URL)
            );
        }

        public static NavFooterConfig defaults() {
            return new NavFooterConfig(
                    "Tìm kiếm phim",
                    "VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao.",
                    "Không lưu trữ nội dung trên máy chủ.",
                    false,
                    false,
                    false,
                    true,
                    true,
                    DEFAULT_SIGNAL_GROUP_URL
            );
        }

        public static NavFooterConfig sanitize(NavFooterConfig raw) {
            if (raw == null) return defaults();
            return new NavFooterConfig(
                    cleanText(raw.searchPlaceholder(), 80, "Tìm kiếm phim"),
                    cleanText(raw.footerText(), 280, "VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao."),
                    cleanText(raw.footerDisclaimer(), 280, "Không lưu trữ nội dung trên máy chủ."),
                    raw.hideTvLink(),
                    raw.hideWatchRoomLink(),
                    raw.hideShortDramaLink(),
                    raw.footerQrEnabled(),
                    raw.footerSignalBadgeEnabled(),
                    sanitizeUrlOrPath(raw.footerSignalUrl(), DEFAULT_SIGNAL_GROUP_URL)
            );
        }
    }

    public record Top10PinItem(
            int rank,
            String provider,
            String slug,
            boolean enabled,
            String customNote,
            String pinnedAt
    ) {
        @JsonCreator
        public static Top10PinItem fromJson(
                @JsonProperty("rank") Integer rank,
                @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug,
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("customNote") String customNote,
                @JsonProperty("pinnedAt") String pinnedAt
        ) {
            return new Top10PinItem(
                    rank == null ? 1 : rank,
                    provider,
                    slug,
                    enabled == null || enabled,
                    customNote,
                    pinnedAt
            );
        }

        public static Top10PinItem sanitize(Top10PinItem raw, int fallbackRank) {
            if (raw == null || raw.slug() == null || raw.slug().isBlank()) return null;
            String p = cleanText(raw.provider(), 32, "kkphim").toLowerCase(Locale.ROOT);
            String s = cleanText(raw.slug(), 180, "");
            if (s.isEmpty()) return null;
            int r = raw.rank() >= 1 && raw.rank() <= MAX_TOP10_ITEMS ? raw.rank() : fallbackRank;
            return new Top10PinItem(
                    r,
                    p,
                    s,
                    raw.enabled(),
                    cleanText(raw.customNote(), 120, ""),
                    cleanIsoOrNull(raw.pinnedAt(), false)
            );
        }
    }

    public record FeaturedTop10Config(
            boolean enabled,
            String title,
            String subtitle,
            String fillMode,
            List<Top10PinItem> items
    ) {
        @JsonCreator
        public static FeaturedTop10Config fromJson(
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("title") String title,
                @JsonProperty("subtitle") String subtitle,
                @JsonProperty("fillMode") String fillMode,
                @JsonProperty("items") List<Top10PinItem> items
        ) {
            return new FeaturedTop10Config(
                    enabled == null || enabled,
                    title,
                    subtitle,
                    fillMode,
                    items
            );
        }

        public static FeaturedTop10Config defaults() {
            return new FeaturedTop10Config(
                    true,
                    "Top 10 Bộ Phim Hay Nhất",
                    "Tuyển chọn bởi Ban Biên Tập & lượt xem nổi bật",
                    "hybrid_auto",
                    List.of()
            );
        }

        public static FeaturedTop10Config sanitize(FeaturedTop10Config raw) {
            if (raw == null) return defaults();
            List<Top10PinItem> clean = new ArrayList<>();
            java.util.HashSet<String> seenKeys = new java.util.HashSet<>();
            if (raw.items() != null) {
                int idx = 1;
                for (Top10PinItem item : raw.items()) {
                    if (clean.size() >= MAX_TOP10_ITEMS) break;
                    Top10PinItem norm = Top10PinItem.sanitize(item, idx);
                    if (norm == null) continue;
                    String key = norm.provider() + ":" + norm.slug();
                    if (!seenKeys.add(key)) continue;
                    clean.add(norm);
                    idx++;
                }
            }
            clean.sort(Comparator.comparingInt(Top10PinItem::rank));
            return new FeaturedTop10Config(
                    raw.enabled(),
                    cleanText(raw.title(), 80, "Top 10 Bộ Phim Hay Nhất"),
                    cleanText(raw.subtitle(), 160, "Tuyển chọn bởi Ban Biên Tập & lượt xem nổi bật"),
                    normalizeChoice(raw.fillMode(), TOP10_FILL_MODES, "hybrid_auto"),
                    List.copyOf(clean)
            );
        }
    }

    public record AnimeSchedulePin(
            String id,
            int dayOfWeek,
            String timeHHmm,
            String title,
            String episodeLabel,
            String provider,
            String slug,
            String posterUrl,
            String score
    ) {
        @JsonCreator
        public static AnimeSchedulePin fromJson(
                @JsonProperty("id") String id,
                @JsonProperty("dayOfWeek") Integer dayOfWeek,
                @JsonProperty("timeHHmm") String timeHHmm,
                @JsonProperty("title") String title,
                @JsonProperty("episodeLabel") String episodeLabel,
                @JsonProperty("provider") String provider,
                @JsonProperty("slug") String slug,
                @JsonProperty("posterUrl") String posterUrl,
                @JsonProperty("score") String score
        ) {
            return new AnimeSchedulePin(
                    id, dayOfWeek == null ? 1 : dayOfWeek, timeHHmm, title,
                    episodeLabel, provider, slug, posterUrl, score
            );
        }

        public static AnimeSchedulePin sanitize(AnimeSchedulePin raw) {
            if (raw == null || raw.title() == null || raw.title().isBlank()) return null;
            int day = clamp(raw.dayOfWeek(), 1, 7);
            String hhmm = cleanText(raw.timeHHmm(), 8, "20:00");
            if (!hhmm.matches("^\\d{2}:\\d{2}$")) hhmm = "20:00";
            String cleanSlug = cleanText(raw.slug(), 180, "");
            String cleanProvider = cleanSlug.isEmpty() ? "" : cleanText(raw.provider(), 32, "kkphim").toLowerCase(Locale.ROOT);
            return new AnimeSchedulePin(
                    cleanId(raw.id(), "anisch"),
                    day,
                    hhmm,
                    cleanText(raw.title(), 120, ""),
                    cleanText(raw.episodeLabel(), 40, "Tập mới"),
                    cleanProvider,
                    cleanSlug,
                    sanitizeUrlOrPath(raw.posterUrl(), ""),
                    cleanText(raw.score(), 16, "")
            );
        }
    }

    public record AnimeStudioConfig(
            boolean enabled,
            List<HeroSlideItem> heroSlides,
            String featuredSeason,
            int featuredYear,
            List<Top10PinItem> pinnedTrending,
            List<AnimeSchedulePin> customSchedules,
            String heroDisplayMode,
            boolean heroAutoplay,
            boolean heroMutedByDefault,
            boolean heroLoop,
            HeroStudioConfig hero
    ) {
        public AnimeStudioConfig(
                boolean enabled,
                List<HeroSlideItem> heroSlides,
                String featuredSeason,
                int featuredYear,
                List<Top10PinItem> pinnedTrending,
                List<AnimeSchedulePin> customSchedules
        ) {
            this(enabled, heroSlides, featuredSeason, featuredYear, pinnedTrending, customSchedules,
                    "slider", true, true, true, null);
        }

        public AnimeStudioConfig(
                boolean enabled,
                List<HeroSlideItem> heroSlides,
                String featuredSeason,
                int featuredYear,
                List<Top10PinItem> pinnedTrending,
                List<AnimeSchedulePin> customSchedules,
                String heroDisplayMode,
                boolean heroAutoplay,
                boolean heroMutedByDefault,
                boolean heroLoop
        ) {
            this(enabled, heroSlides, featuredSeason, featuredYear, pinnedTrending, customSchedules,
                    heroDisplayMode, heroAutoplay, heroMutedByDefault, heroLoop, null);
        }

        @JsonCreator
        public static AnimeStudioConfig fromJson(
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("heroSlides") List<HeroSlideItem> heroSlides,
                @JsonProperty("featuredSeason") String featuredSeason,
                @JsonProperty("featuredYear") Integer featuredYear,
                @JsonProperty("pinnedTrending") List<Top10PinItem> pinnedTrending,
                @JsonProperty("customSchedules") List<AnimeSchedulePin> customSchedules,
                @JsonProperty("heroDisplayMode") String heroDisplayMode,
                @JsonProperty("heroAutoplay") Boolean heroAutoplay,
                @JsonProperty("heroMutedByDefault") Boolean heroMutedByDefault,
                @JsonProperty("heroLoop") Boolean heroLoop,
                @JsonProperty("hero") HeroStudioConfig hero
        ) {
            return new AnimeStudioConfig(
                    enabled == null || enabled,
                    heroSlides,
                    featuredSeason,
                    featuredYear == null ? 0 : featuredYear,
                    pinnedTrending,
                    customSchedules,
                    heroDisplayMode,
                    heroAutoplay == null || heroAutoplay,
                    heroMutedByDefault == null || heroMutedByDefault,
                    heroLoop == null || heroLoop,
                    hero
            );
        }

        public static AnimeStudioConfig defaults() {
            HeroStudioConfig defaultHero = HeroStudioConfig.defaults();
            return new AnimeStudioConfig(
                    true, List.of(), currentSeasonCode(), currentYearNum(), List.of(), List.of(),
                    "slider", true, true, true, defaultHero
            );
        }

        public static AnimeStudioConfig sanitize(AnimeStudioConfig raw, boolean strict) {
            if (raw == null) return defaults();
            // Dong bo cau hinh HeroStudioConfig day du va cac truong phang tuong thich nguoc
            HeroStudioConfig baseHero = raw.hero() != null
                    ? HeroStudioConfig.sanitize(raw.hero(), strict)
                    : HeroStudioConfig.sanitize(new HeroStudioConfig(
                            raw.heroDisplayMode(),
                            raw.heroAutoplay(),
                            raw.heroMutedByDefault(),
                            raw.heroLoop(),
                            false,
                            "viewport",
                            780, 620, 520, 48, 28, 85,
                            "Xem ngay", "Chi tiết",
                            raw.heroSlides() == null ? List.of() : raw.heroSlides()
                    ), strict);

            List<HeroSlideItem> cleanHeroes = new ArrayList<>();
            List<HeroSlideItem> sourceSlides = (raw.hero() != null && baseHero.slides() != null)
                    ? baseHero.slides()
                    : (raw.heroSlides() != null ? raw.heroSlides() : List.of());
            for (HeroSlideItem item : sourceSlides) {
                if (cleanHeroes.size() >= MAX_SLIDES) break;
                HeroSlideItem clean = HeroSlideItem.sanitize(item, strict);
                if (clean != null) cleanHeroes.add(clean);
            }
            HeroStudioConfig syncedHero = baseHero.withSlides(cleanHeroes);
            List<Top10PinItem> cleanPins = new ArrayList<>();
            java.util.HashSet<String> seenKeys = new java.util.HashSet<>();
            if (raw.pinnedTrending() != null) {
                int idx = 1;
                for (Top10PinItem item : raw.pinnedTrending()) {
                    if (cleanPins.size() >= MAX_TOP10_ITEMS) break;
                    Top10PinItem clean = Top10PinItem.sanitize(item, idx);
                    if (clean == null) continue;
                    String key = clean.provider() + ":" + clean.slug();
                    if (!seenKeys.add(key)) continue;
                    cleanPins.add(clean);
                    idx++;
                }
            }
            cleanPins.sort(Comparator.comparingInt(Top10PinItem::rank));

            List<AnimeSchedulePin> cleanSchedules = new ArrayList<>();
            if (raw.customSchedules() != null) {
                for (AnimeSchedulePin pin : raw.customSchedules()) {
                    if (cleanSchedules.size() >= MAX_ANIME_SCHEDULES) break;
                    AnimeSchedulePin clean = AnimeSchedulePin.sanitize(pin);
                    if (clean != null) cleanSchedules.add(clean);
                }
            }
            String rawSeason = raw.featuredSeason() != null ? raw.featuredSeason().trim().toUpperCase(Locale.ROOT) : "";
            String season = ANIME_SEASONS.contains(rawSeason) ? rawSeason : currentSeasonCode();
            int year = (raw.featuredYear() >= 2000 && raw.featuredYear() <= 2100) ? raw.featuredYear() : currentYearNum();
            return new AnimeStudioConfig(
                    raw.enabled(),
                    List.copyOf(cleanHeroes),
                    season,
                    year,
                    List.copyOf(cleanPins),
                    List.copyOf(cleanSchedules),
                    syncedHero.displayMode(),
                    syncedHero.autoplay(),
                    syncedHero.mutedByDefault(),
                    syncedHero.loop(),
                    syncedHero
            );
        }

        private static String currentSeasonCode() {
            int month = java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).getMonthValue();
            if (month <= 3) return "WINTER";
            if (month <= 6) return "SPRING";
            if (month <= 9) return "SUMMER";
            return "FALL";
        }

        private static int currentYearNum() {
            return java.time.ZonedDateTime.now(java.time.ZoneId.of("Asia/Ho_Chi_Minh")).getYear();
        }
    }

    public record ShortDramaStudioConfig(
            boolean enabled,
            List<HeroSlideItem> heroSlides,
            String heroDisplayMode,
            boolean heroAutoplay,
            boolean heroMutedByDefault,
            boolean heroLoop,
            HeroStudioConfig hero
    ) {
        // Ham dung tuong thich 2 tham so cho caller va test cu
        public ShortDramaStudioConfig(boolean enabled, HeroStudioConfig hero) {
            this(
                    enabled,
                    hero != null && hero.slides() != null ? hero.slides() : List.of(),
                    hero != null ? hero.displayMode() : "slider",
                    hero == null || hero.autoplay(),
                    hero == null || hero.mutedByDefault(),
                    hero == null || hero.loop(),
                    hero
            );
        }

        @JsonCreator
        public static ShortDramaStudioConfig fromJson(
                @JsonProperty("enabled") Boolean enabled,
                @JsonProperty("heroSlides") List<HeroSlideItem> heroSlides,
                @JsonProperty("heroDisplayMode") String heroDisplayMode,
                @JsonProperty("heroAutoplay") Boolean heroAutoplay,
                @JsonProperty("heroMutedByDefault") Boolean heroMutedByDefault,
                @JsonProperty("heroLoop") Boolean heroLoop,
                @JsonProperty("hero") HeroStudioConfig hero
        ) {
            List<HeroSlideItem> resolvedSlides = heroSlides != null
                    ? heroSlides
                    : (hero != null ? hero.slides() : null);
            String resolvedMode = heroDisplayMode != null
                    ? heroDisplayMode
                    : (hero != null ? hero.displayMode() : null);
            boolean resolvedAutoplay = heroAutoplay != null
                    ? heroAutoplay
                    : (hero == null || hero.autoplay());
            boolean resolvedMuted = heroMutedByDefault != null
                    ? heroMutedByDefault
                    : (hero == null || hero.mutedByDefault());
            boolean resolvedLoop = heroLoop != null
                    ? heroLoop
                    : (hero == null || hero.loop());
            return new ShortDramaStudioConfig(
                    enabled == null || enabled,
                    resolvedSlides,
                    resolvedMode,
                    resolvedAutoplay,
                    resolvedMuted,
                    resolvedLoop,
                    hero
            );
        }

        public static ShortDramaStudioConfig defaults() {
            HeroStudioConfig defaultHero = HeroStudioConfig.defaults();
            return new ShortDramaStudioConfig(true, List.of(), "slider", true, true, true, defaultHero);
        }

        public static ShortDramaStudioConfig sanitize(ShortDramaStudioConfig raw, boolean strict) {
            if (raw == null) return defaults();
            // Dong bo cau hinh HeroStudioConfig day du va 5 truong phang tuong thich StudioWorkspace
            HeroStudioConfig baseHero = raw.hero() != null
                    ? HeroStudioConfig.sanitize(raw.hero(), strict)
                    : HeroStudioConfig.sanitize(new HeroStudioConfig(
                            raw.heroDisplayMode(),
                            raw.heroAutoplay(),
                            raw.heroMutedByDefault(),
                            raw.heroLoop(),
                            false,
                            "viewport",
                            780, 620, 520, 48, 28, 85,
                            "Xem ngay", "Chi tiết",
                            raw.heroSlides() == null ? List.of() : raw.heroSlides()
                    ), strict);

            List<HeroSlideItem> sourceSlides = (raw.hero() != null && baseHero.slides() != null && !baseHero.slides().isEmpty())
                    ? baseHero.slides()
                    : (raw.heroSlides() != null && !raw.heroSlides().isEmpty()
                            ? raw.heroSlides()
                            : (baseHero.slides() != null ? baseHero.slides() : List.of()));
            List<HeroSlideItem> cleanHeroes = new ArrayList<>();
            for (HeroSlideItem item : sourceSlides) {
                if (cleanHeroes.size() >= MAX_SLIDES) break;
                HeroSlideItem clean = HeroSlideItem.sanitize(item, strict);
                if (clean != null) cleanHeroes.add(clean);
            }
            HeroStudioConfig syncedHero = baseHero.withSlides(cleanHeroes);
            return new ShortDramaStudioConfig(
                    raw.enabled(),
                    List.copyOf(cleanHeroes),
                    syncedHero.displayMode(),
                    syncedHero.autoplay(),
                    syncedHero.mutedByDefault(),
                    syncedHero.loop(),
                    syncedHero
            );
        }
    }

    public record StudioConfig(
            HeroStudioConfig hero,
            List<HomeSectionConfig> sections,
            ThemeStylingConfig theme,
            NavFooterConfig navFooter,
            FeaturedTop10Config top10,
            AnimeStudioConfig animeStudio,
            ShortDramaStudioConfig shortDramaStudio,
            HeroStudioConfig adultHero
    ) {
        @JsonCreator
        public StudioConfig(
                @JsonProperty("hero") HeroStudioConfig hero,
                @JsonProperty("sections") List<HomeSectionConfig> sections,
                @JsonProperty("theme") ThemeStylingConfig theme,
                @JsonProperty("navFooter") NavFooterConfig navFooter,
                @JsonProperty("top10") FeaturedTop10Config top10,
                @JsonProperty("animeStudio") AnimeStudioConfig animeStudio,
                @JsonProperty("shortDramaStudio") ShortDramaStudioConfig shortDramaStudio,
                @JsonProperty("adultHero") HeroStudioConfig adultHero
        ) {
            this.hero = hero;
            this.sections = sections;
            this.theme = theme;
            this.navFooter = navFooter;
            this.top10 = top10 == null ? FeaturedTop10Config.defaults() : top10;
            this.animeStudio = animeStudio == null ? AnimeStudioConfig.defaults() : animeStudio;
            this.shortDramaStudio = shortDramaStudio == null ? ShortDramaStudioConfig.defaults() : shortDramaStudio;
            this.adultHero = adultHero == null ? HeroStudioConfig.defaults() : adultHero;
        }

        public StudioConfig(
                HeroStudioConfig hero,
                List<HomeSectionConfig> sections,
                ThemeStylingConfig theme,
                NavFooterConfig navFooter,
                FeaturedTop10Config top10,
                AnimeStudioConfig animeStudio,
                ShortDramaStudioConfig shortDramaStudio
        ) {
            this(hero, sections, theme, navFooter, top10, animeStudio, shortDramaStudio, HeroStudioConfig.defaults());
        }

        public StudioConfig(
                HeroStudioConfig hero,
                List<HomeSectionConfig> sections,
                ThemeStylingConfig theme,
                NavFooterConfig navFooter,
                FeaturedTop10Config top10,
                AnimeStudioConfig animeStudio
        ) {
            this(hero, sections, theme, navFooter, top10, animeStudio, ShortDramaStudioConfig.defaults(), HeroStudioConfig.defaults());
        }

        public StudioConfig(
                HeroStudioConfig hero,
                List<HomeSectionConfig> sections,
                ThemeStylingConfig theme,
                NavFooterConfig navFooter,
                FeaturedTop10Config top10
        ) {
            this(hero, sections, theme, navFooter, top10, AnimeStudioConfig.defaults(), ShortDramaStudioConfig.defaults(), HeroStudioConfig.defaults());
        }

        public StudioConfig(
                HeroStudioConfig hero,
                List<HomeSectionConfig> sections,
                ThemeStylingConfig theme,
                NavFooterConfig navFooter
        ) {
            this(hero, sections, theme, navFooter, FeaturedTop10Config.defaults(),
                    AnimeStudioConfig.defaults(), ShortDramaStudioConfig.defaults(), HeroStudioConfig.defaults());
        }

        public static StudioConfig defaults() {
            return new StudioConfig(
                    HeroStudioConfig.defaults(),
                    defaultSections(),
                    ThemeStylingConfig.defaults(),
                    NavFooterConfig.defaults(),
                    FeaturedTop10Config.defaults(),
                    AnimeStudioConfig.defaults(),
                    ShortDramaStudioConfig.defaults(),
                    HeroStudioConfig.defaults()
            );
        }

        public static List<HomeSectionConfig> defaultSections() {
            return List.of(
                    new HomeSectionConfig("sec-categories", "categories", "Khám phá thể loại", "", "landscape", false, 6, true, 0, null),
                    new HomeSectionConfig("sec-continue", "continue_watching", "Tiếp tục xem", "", "landscape", false, 12, true, 1, null),
                    new HomeSectionConfig("sec-latest", "carousel", "Phim vừa lên sóng", "latest", "portrait", false, 24, true, 2, null),
                    new HomeSectionConfig("sec-trending", "carousel", "Top Thịnh Hành", "trending", "featured-portrait", true, 10, true, 3, null),
                    new HomeSectionConfig("sec-phim-bo", "carousel", "Phim bộ mới cập nhật", "phim-bo", "portrait", false, 18, true, 4, null),
                    new HomeSectionConfig("sec-phim-le", "carousel", "Phim lẻ đặc sắc", "phim-le", "portrait", false, 18, true, 5, null),
                    new HomeSectionConfig("sec-spotlight", "spotlight", "Đề xuất nổi bật", "", "landscape", false, 4, true, 6, null),
                    new HomeSectionConfig("sec-theater", "carousel", "Phim chiếu rạp", "theater", "portrait", false, 18, true, 7, null),
                    new HomeSectionConfig("sec-hoat-hinh", "carousel", "Hoạt hình", "hoat-hinh", "portrait", false, 18, true, 8, null)
            );
        }

        public static StudioConfig sanitize(StudioConfig raw, boolean strict) {
            if (raw == null) return defaults();
            List<HomeSectionConfig> cleanSections;
            if (raw.sections() == null || raw.sections().isEmpty()) {
                cleanSections = defaultSections();
            } else {
                List<HomeSectionConfig> buf = new ArrayList<>();
                int idx = 0;
                for (HomeSectionConfig item : raw.sections()) {
                    if (buf.size() >= MAX_SECTIONS) break;
                    HomeSectionConfig clean = HomeSectionConfig.sanitize(item, idx++);
                    if (clean != null) buf.add(clean);
                }
                buf.sort(Comparator.comparingInt(HomeSectionConfig::order));
                cleanSections = buf.isEmpty() ? defaultSections() : List.copyOf(buf);
            }
            return new StudioConfig(
                    HeroStudioConfig.sanitize(raw.hero(), strict),
                    cleanSections,
                    ThemeStylingConfig.sanitize(raw.theme()),
                    NavFooterConfig.sanitize(raw.navFooter()),
                    FeaturedTop10Config.sanitize(raw.top10()),
                    AnimeStudioConfig.sanitize(raw.animeStudio(), strict),
                    ShortDramaStudioConfig.sanitize(raw.shortDramaStudio(), strict),
                    raw.adultHero() != null
                            ? HeroStudioConfig.sanitize(raw.adultHero(), strict)
                            : HeroStudioConfig.defaults()
            );
        }
    }

    public record StudioRevision(
            String versionId, long versionNumber, String actor, String note, String savedAt, StudioConfig config
    ) {
        @JsonCreator
        public static StudioRevision fromJson(
                @JsonProperty("versionId") String versionId, @JsonProperty("versionNumber") Long versionNumber,
                @JsonProperty("actor") String actor, @JsonProperty("note") String note,
                @JsonProperty("savedAt") String savedAt, @JsonProperty("config") StudioConfig config
        ) {
            return new StudioRevision(versionId, versionNumber == null ? 1L : versionNumber, actor, note, savedAt, config);
        }
    }

    public record StudioBundle(
            StudioConfig draft, StudioConfig published, boolean hasUnpublishedChanges,
            long publishedVersion, List<StudioRevision> revisions
    ) {}

    public record StudioDraftInput(
            StudioConfig config, HeroStudioConfig hero, List<HomeSectionConfig> sections,
            ThemeStylingConfig theme, NavFooterConfig navFooter, FeaturedTop10Config top10,
            AnimeStudioConfig animeStudio, ShortDramaStudioConfig shortDramaStudio,
            HeroStudioConfig adultHero
    ) {
        @JsonCreator
        public StudioDraftInput {}

        public StudioDraftInput(
                StudioConfig config, HeroStudioConfig hero, List<HomeSectionConfig> sections,
                ThemeStylingConfig theme, NavFooterConfig navFooter, FeaturedTop10Config top10,
                AnimeStudioConfig animeStudio, ShortDramaStudioConfig shortDramaStudio
        ) {
            this(config, hero, sections, theme, navFooter, top10, animeStudio, shortDramaStudio, null);
        }

        public StudioDraftInput(
                StudioConfig config, HeroStudioConfig hero, List<HomeSectionConfig> sections,
                ThemeStylingConfig theme, NavFooterConfig navFooter, FeaturedTop10Config top10,
                AnimeStudioConfig animeStudio
        ) {
            this(config, hero, sections, theme, navFooter, top10, animeStudio, null, null);
        }

        public StudioDraftInput(
                StudioConfig config, HeroStudioConfig hero, List<HomeSectionConfig> sections,
                ThemeStylingConfig theme, NavFooterConfig navFooter, FeaturedTop10Config top10
        ) {
            this(config, hero, sections, theme, navFooter, top10, null, null, null);
        }

        public StudioDraftInput(
                StudioConfig config, HeroStudioConfig hero, List<HomeSectionConfig> sections,
                ThemeStylingConfig theme, NavFooterConfig navFooter
        ) {
            this(config, hero, sections, theme, navFooter, null, null, null, null);
        }

        public StudioConfig resolvedConfig() {
            if (config != null) return config;
            if (hero != null || sections != null || theme != null || navFooter != null
                    || top10 != null || animeStudio != null || shortDramaStudio != null || adultHero != null) {
                return new StudioConfig(hero, sections, theme, navFooter, top10, animeStudio, shortDramaStudio, adultHero);
            }
            return null;
        }
    }

    public record StudioPublishInput(String note) {}

    public record PersistedStudioState(
            StudioConfig draft, StudioConfig published, List<StudioRevision> revisions, long nextVersion
    ) {
        @JsonCreator
        public static PersistedStudioState fromJson(
                @JsonProperty("draft") StudioConfig draft, @JsonProperty("published") StudioConfig published,
                @JsonProperty("revisions") List<StudioRevision> revisions, @JsonProperty("nextVersion") Long nextVersion
        ) {
            return new PersistedStudioState(draft, published, revisions, nextVersion == null ? 2L : nextVersion);
        }

        public static PersistedStudioState seeded(StudioConfig initial) {
            StudioConfig clean = StudioConfig.sanitize(initial, false);
            return new PersistedStudioState(clean, clean, List.of(), 2L);
        }

        public PersistedStudioState normalized() {
            StudioConfig cleanPub = StudioConfig.sanitize(published, false);
            StudioConfig cleanDraft = draft == null ? cleanPub : StudioConfig.sanitize(draft, false);
            List<StudioRevision> cleanRevs = new ArrayList<>();
            if (revisions != null) {
                for (StudioRevision rev : revisions) {
                    if (cleanRevs.size() >= MAX_REVISIONS) break;
                    if (rev == null || rev.config() == null) continue;
                    cleanRevs.add(new StudioRevision(
                            cleanId(rev.versionId(), "rev"),
                            Math.max(1L, rev.versionNumber()),
                            cleanText(rev.actor(), 60, "admin"),
                            cleanText(rev.note(), 240, ""),
                            rev.savedAt() == null ? Instant.now().toString() : rev.savedAt(),
                            StudioConfig.sanitize(rev.config(), false)
                    ));
                }
            }
            return new PersistedStudioState(
                    cleanDraft, cleanPub, List.copyOf(cleanRevs), Math.max(2L, nextVersion)
            );
        }
    }

    // ------------------------------------------------------------------ tien ich chuan hoa

    static String cleanId(String raw, String prefix) {
        if (raw == null || raw.isBlank()) {
            return prefix + "-" + UUID.randomUUID().toString().substring(0, 8);
        }
        String clean = raw.trim().replaceAll("[^a-zA-Z0-9._-]", "");
        if (clean.isEmpty()) {
            return prefix + "-" + UUID.randomUUID().toString().substring(0, 8);
        }
        return clean.length() > 80 ? clean.substring(0, 80) : clean;
    }

    static String cleanText(String raw, int maxLen, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        return trimmed.length() > maxLen ? trimmed.substring(0, maxLen) : trimmed;
    }

    static String cleanSourceType(String raw) {
        if (raw == null || raw.isBlank()) return "";
        String clean = raw.trim().toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9:_-]", "");
        return clean.length() > 64 ? clean.substring(0, 64) : clean;
    }

    static String sanitizeUrlOrPath(String raw, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        for (int i = 0; i < trimmed.length(); i++) {
            char ch = trimmed.charAt(i);
            if (ch < 0x20 || ch == 0x7f) return fallback;
        }
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if ((trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.startsWith("/\\"))
                || lower.startsWith("https://")
                || lower.startsWith("http://")) {
            return trimmed.length() > 1000 ? trimmed.substring(0, 1000) : trimmed;
        }
        return fallback;
    }

    static String sanitizeVideoUrlOrEmbed(String raw, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) return fallback;
        String lower = trimmed.toLowerCase(Locale.ROOT);
        if (lower.startsWith("iframe:https://") || lower.startsWith("iframe:http://")
                || lower.startsWith("embed:https://") || lower.startsWith("embed:http://")) {
            return trimmed.length() > 1000 ? trimmed.substring(0, 1000) : trimmed;
        }
        return sanitizeUrlOrPath(trimmed, fallback);
    }

    static String sanitizeColor(String raw, String fallback) {
        if (raw == null) return fallback;
        String trimmed = raw.trim();
        return trimmed.matches("^#[0-9a-fA-F]{3,8}$") ? trimmed : fallback;
    }

    static String sanitizeOptionalColor(String raw) {
        if (raw == null || raw.isBlank()) return "";
        return sanitizeColor(raw, "");
    }

    static String normalizeChoice(String value, Set<String> allowed, String fallback) {
        if (value == null) return fallback;
        String clean = value.trim().toLowerCase(Locale.ROOT);
        return allowed.contains(clean) ? clean : fallback;
    }

    static String cleanIsoOrNull(String raw, boolean strict) {
        if (raw == null || raw.isBlank()) return null;
        try {
            return Instant.parse(raw.trim()).toString();
        } catch (RuntimeException ex) {
            if (strict) {
                throw new IllegalArgumentException("Định dạng thời gian ISO không hợp lệ: " + raw);
            }
            return null;
        }
    }

    static int clamp(int value, int min, int max) {
        return Math.min(max, Math.max(min, value));
    }

    static int positiveOrDefault(int value, int fallback, int min, int max) {
        if (value <= 0) return fallback;
        return clamp(value, min, max);
    }
}
