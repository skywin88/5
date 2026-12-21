import type { CreativeRenderer } from "@/components/ads/CreativeRenderer";
import { normalizeMobileVideoAspect } from "@/lib/banner-video";
import {
  clampFrameCrop,
  HERO_STANDARD_FADE_LAYOUT_PATCH,
  resolveHeroImageLayoutMetrics,
} from "@/lib/hero-frame";
import {
  DEFAULT_THEME_PREVIEW_SETTINGS,
  resolveThemePreviewSettings,
} from "@/lib/movie-preview-cache";

import type {
  AdInputPayload,
  AdItem,
  AnimeStudioConfig,
  FeaturedTop10Config,
  HeroSlideItem,
  HeroStudioConfig,
  HomeSectionConfig,
  NavFooterConfig,
  ShortDramaStudioConfig,
  StudioConfig,
  ThemeStylingConfig,
} from "./admin-types";

const DEFAULT_HERO_CONFIG: HeroStudioConfig = {
  displayMode: "slider",
  autoplay: true,
  mutedByDefault: true,
  loop: true,
  disableVideoOnMobile: false,
  lockAspectRatio: "viewport",
  heightDesktopPx: 780,
  heightTabletPx: 620,
  heightMobilePx: 520,
  titleSizeDesktopPx: 48,
  titleSizeMobilePx: 28,
  ...HERO_STANDARD_FADE_LAYOUT_PATCH,
  watchNowLabel: "Xem ngay",
  detailLabel: "Chi tiết",
  videoStartDelayMs: 1250,
  slides: [],
};

const DEFAULT_HOME_SECTIONS: HomeSectionConfig[] = [
  { id: "sec-categories", type: "categories", title: "Khám phá thể loại", sourceType: "", variant: "landscape", numbered: false, limit: 6, enabled: true, order: 0, adId: null },
  { id: "sec-continue", type: "continue_watching", title: "Tiếp tục xem", sourceType: "", variant: "landscape", numbered: false, limit: 12, enabled: true, order: 1, adId: null },
  { id: "sec-recommended", type: "recommended", title: "Có thể bạn quan tâm", sourceType: "recommended", variant: "portrait", numbered: false, limit: 12, enabled: true, order: 2, adId: null },
  { id: "sec-latest", type: "carousel", title: "Phim vừa lên sóng", sourceType: "latest", variant: "portrait", numbered: false, limit: 24, enabled: true, order: 3, adId: null },
  { id: "sec-trending", type: "carousel", title: "Top Thịnh Hành", sourceType: "trending", variant: "featured-portrait", numbered: true, limit: 10, enabled: true, order: 4, adId: null },
  { id: "sec-phim-bo", type: "carousel", title: "Phim bộ mới cập nhật", sourceType: "phim-bo", variant: "portrait", numbered: false, limit: 18, enabled: true, order: 5, adId: null },
  { id: "sec-phim-le", type: "carousel", title: "Phim lẻ đặc sắc", sourceType: "phim-le", variant: "portrait", numbered: false, limit: 18, enabled: true, order: 6, adId: null },
  { id: "sec-spotlight", type: "spotlight", title: "Đề xuất nổi bật", sourceType: "", variant: "landscape", numbered: false, limit: 4, enabled: true, order: 7, adId: null },
  { id: "sec-theater", type: "carousel", title: "Phim chiếu rạp", sourceType: "theater", variant: "portrait", numbered: false, limit: 18, enabled: true, order: 8, adId: null },
  { id: "sec-hoat-hinh", type: "carousel", title: "Hoạt hình", sourceType: "hoat-hinh", variant: "portrait", numbered: false, limit: 18, enabled: true, order: 9, adId: null },
];

const DEFAULT_THEME_CONFIG: ThemeStylingConfig = {
  defaultTheme: "dark",
  brandColor: "#c9a45c",
  lightBrandColor: "#8a6a2f",
  borderRadiusPreset: "cinematic",
  fontPreset: "be_vietnam",
  cardStyle: "portrait",
  gridColumnsDesktop: 5,
  gridColumnsMobile: 2,
  ...DEFAULT_THEME_PREVIEW_SETTINGS,
  seasonalEffect: "off",
  seasonalIntensity: "medium",
  winterFrostBorder: true,
  winterCardFrost: "medium",
  winterSectionFrost: "off",
  winterPanelFrost: "medium",
  fallLeafAccumulation: true,
  springStyle: "blossom_mix",
  summerSunIntensity: "warm",
  summerFocusGlow: false,
  fallLeafStyle: "maple_mix",
  rainStyle: "steady",
  rainCardDrip: "medium",
  rainThunderEnabled: true,
  rainThunderFrequency: "medium",
  seasonalHideLabel: "",
  seasonalShowLabel: "",
  seasonalTargets: ["home", "search", "tv", "audio", "watch_room"],
  seasonalSoundEnabled: true,
  seasonalSoundVolume: 65,
  moonlightDarkness: 35,
  moonlightCardDim: 15,
  moonlightBrightness: 65,
  siteBackgroundEnabled: false,
  siteBackgroundUrl: "",
  uiSkinMode: "classic",
  heroFadeColor: "",
  pageBgColor: "",
  surfaceColor: "",
  footerBgColor: "",
  footerElementColor: "",
};

const DEFAULT_NAV_FOOTER_CONFIG: NavFooterConfig = {
  searchPlaceholder: "Tìm kiếm phim",
  footerText: "VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao.",
  footerDisclaimer: "Không lưu trữ nội dung trên máy chủ.",
  hideTvLink: false,
  hideWatchRoomLink: false,
  hideShortDramaLink: false,
  footerQrEnabled: true,
  footerSignalBadgeEnabled: true,
  footerSignalUrl:
    "https://signal.group/#CjQKIEWX99p1yoXiy0IR1L796MGD1egjvfGLE3xBEQPFtAj-EhCEdSP7XUyR2kY7N_PkURHY",
};

const DEFAULT_TOP10_CONFIG: FeaturedTop10Config = {
  enabled: true,
  title: "Top 10 Bộ Phim Hay Nhất",
  subtitle: "Tuyển chọn bởi Ban Biên Tập & lượt xem nổi bật",
  fillMode: "hybrid_auto",
  items: [],
};

const DEFAULT_ANIME_STUDIO_CONFIG: AnimeStudioConfig = {
  enabled: true,
  heroSlides: [],
  featuredSeason: "WINTER",
  featuredYear: 2026,
  pinnedTrending: [],
  customSchedules: [],
  heroDisplayMode: "slider",
  heroAutoplay: true,
  heroMutedByDefault: true,
  heroLoop: true,
  hero: DEFAULT_HERO_CONFIG,
};

const DEFAULT_SHORT_DRAMA_STUDIO_CONFIG: ShortDramaStudioConfig = {
  enabled: true,
  heroSlides: [],
  heroDisplayMode: "slider",
  heroAutoplay: true,
  heroMutedByDefault: true,
  heroLoop: true,
  hero: DEFAULT_HERO_CONFIG,
};

export const DEFAULT_STUDIO_CONFIG: StudioConfig = {
  hero: DEFAULT_HERO_CONFIG,
  sections: DEFAULT_HOME_SECTIONS,
  theme: DEFAULT_THEME_CONFIG,
  navFooter: DEFAULT_NAV_FOOTER_CONFIG,
  top10: DEFAULT_TOP10_CONFIG,
  animeStudio: DEFAULT_ANIME_STUDIO_CONFIG,
  shortDramaStudio: DEFAULT_SHORT_DRAMA_STUDIO_CONFIG,
};

export const THEME_PRESETS: Array<{
  id: string;
  label: string;
  brandColor: string;
  lightBrandColor: string;
}> = [
  { id: "gold", label: "Obsidian Gold", brandColor: "#c9a45c", lightBrandColor: "#8a6a2f" },
  { id: "crimson", label: "Crimson", brandColor: "#e11d48", lightBrandColor: "#be123c" },
  { id: "ocean", label: "Ocean", brandColor: "#0ea5e9", lightBrandColor: "#0284c7" },
  { id: "emerald", label: "Emerald", brandColor: "#10b981", lightBrandColor: "#059669" },
];

export const SOURCE_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "latest", label: "Phim mới cập nhật (latest)" },
  { value: "trending", label: "Top Thịnh Hành (trending)" },
  { value: "phim-bo", label: "Phim bộ (phim-bo)" },
  { value: "phim-le", label: "Phim lẻ (phim-le)" },
  { value: "theater", label: "Phim chiếu rạp (theater)" },
  { value: "hoat-hinh", label: "Hoạt hình (hoat-hinh)" },
  { value: "hanh-dong", label: "Thể loại: Hành động" },
  { value: "kinh-di", label: "Thể loại: Kinh dị" },
  { value: "tinh-cam", label: "Thể loại: Tình cảm" },
];

export function clampMediaScale(val: number | undefined, fallback = 100): number {
  if (typeof val !== "number" || !Number.isFinite(val) || val === 0) return fallback;
  return Math.round(Math.min(220, Math.max(40, val)));
}

function clampPctValue(val: unknown, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.min(100, Math.max(0, val));
}

export function normalizeSlide(raw: Partial<HeroSlideItem>, index: number): HeroSlideItem {
  return {
    id: raw.id || `slide-${index + 1}`,
    title: raw.title ?? "",
    subtitle: raw.subtitle ?? "",
    description: raw.description ?? "",
    provider: raw.provider || "kkphim",
    slug: raw.slug ?? "",
    desktopMediaUrl: raw.desktopMediaUrl ?? "",
    mobileMediaUrl: raw.mobileMediaUrl ?? "",
    videoUrl: raw.videoUrl ?? "",
    mobileVideoUrl: (raw.mobileVideoUrl ?? "").trim(),
    mobileVideoAspect: normalizeMobileVideoAspect(raw.mobileVideoAspect),
    titleLogoUrl: raw.titleLogoUrl ?? "",
    focalX: clampPctValue(raw.focalX, 50),
    focalY: clampPctValue(raw.focalY, 50),
    mediaScale: clampMediaScale(raw.mediaScale, 100),
    mobileFocalX: clampPctValue(raw.mobileFocalX, 50),
    mobileFocalY: clampPctValue(raw.mobileFocalY, 50),
    mobileMediaScale: clampMediaScale(raw.mobileMediaScale, 100),
    videoFocalX: clampPctValue(raw.videoFocalX, 50),
    videoFocalY: clampPctValue(raw.videoFocalY, 50),
    videoScale: clampMediaScale(raw.videoScale, 100),
    mobileVideoFocalX: clampPctValue(raw.mobileVideoFocalX, 50),
    mobileVideoFocalY: clampPctValue(raw.mobileVideoFocalY, 50),
    mobileVideoScale: clampMediaScale(raw.mobileVideoScale, 100),
    imageCrop: clampFrameCrop(raw.imageCrop),
    mobileImageCrop: clampFrameCrop(raw.mobileImageCrop),
    videoCrop: clampFrameCrop(raw.videoCrop),
    mobileVideoCrop: clampFrameCrop(raw.mobileVideoCrop),
    enabled: raw.enabled ?? true,
    startAt: raw.startAt ?? null,
    endAt: raw.endAt ?? null,
  };
}

function normalizeHeroConfig(
  rawHero: Partial<HeroStudioConfig> | undefined | null,
  slides: HeroSlideItem[],
): HeroStudioConfig {
  const hero = rawHero ?? {};
  return {
    ...DEFAULT_HERO_CONFIG,
    ...hero,
    gradientOpacity: clampPctValue(hero.gradientOpacity, DEFAULT_HERO_CONFIG.gradientOpacity),
    mobileGradientOpacity: clampPctValue(
      hero.mobileGradientOpacity,
      DEFAULT_HERO_CONFIG.mobileGradientOpacity ?? 92,
    ),
    imageFadeHeightDesktopPct: clampPctValue(
      hero.imageFadeHeightDesktopPct,
      DEFAULT_HERO_CONFIG.imageFadeHeightDesktopPct ?? 82,
    ),
    imageFadeHeightMobilePct: clampPctValue(
      hero.imageFadeHeightMobilePct,
      DEFAULT_HERO_CONFIG.imageFadeHeightMobilePct ?? 84,
    ),
    videoGradientOpacity: clampPctValue(
      hero.videoGradientOpacity,
      DEFAULT_HERO_CONFIG.videoGradientOpacity ?? 38,
    ),
    videoGradientOpacityMobile: clampPctValue(
      hero.videoGradientOpacityMobile,
      DEFAULT_HERO_CONFIG.videoGradientOpacityMobile ?? 42,
    ),
    videoFadeHeightDesktopPct: clampPctValue(
      hero.videoFadeHeightDesktopPct,
      DEFAULT_HERO_CONFIG.videoFadeHeightDesktopPct ?? 32,
    ),
    videoFadeHeightMobilePct: clampPctValue(
      hero.videoFadeHeightMobilePct,
      DEFAULT_HERO_CONFIG.videoFadeHeightMobilePct ?? 36,
    ),
    imageScrimOpacityPct: clampPctValue(
      hero.imageScrimOpacityPct,
      hero.gradientOpacity === 0 ? 0 : (DEFAULT_HERO_CONFIG.imageScrimOpacityPct ?? 68),
    ),
    mobileScrimOpacityPct: clampPctValue(
      hero.mobileScrimOpacityPct,
      hero.mobileGradientOpacity === 0 ? 0 : (DEFAULT_HERO_CONFIG.mobileScrimOpacityPct ?? 65),
    ),
    videoScrimOpacityPct: clampPctValue(
      hero.videoScrimOpacityPct,
      hero.videoGradientOpacity === 0 ? 0 : (DEFAULT_HERO_CONFIG.videoScrimOpacityPct ?? 60),
    ),
    videoScrimOpacityMobilePct: clampPctValue(
      hero.videoScrimOpacityMobilePct,
      hero.videoGradientOpacityMobile === 0
        ? 0
        : (DEFAULT_HERO_CONFIG.videoScrimOpacityMobilePct ?? 60),
    ),
    mobileSeamFadeOpacityPct: clampPctValue(
      hero.mobileSeamFadeOpacityPct,
      DEFAULT_HERO_CONFIG.mobileSeamFadeOpacityPct ?? 88,
    ),
    mobileSeamFadeHeightPct:
      typeof hero.mobileSeamFadeHeightPct === "number" && Number.isFinite(hero.mobileSeamFadeHeightPct)
        ? Math.min(40, Math.max(4, hero.mobileSeamFadeHeightPct))
        : (DEFAULT_HERO_CONFIG.mobileSeamFadeHeightPct ?? 28),
    ...resolveHeroImageLayoutMetrics(hero),
    videoStartDelayMs:
      typeof hero.videoStartDelayMs === "number" && Number.isFinite(hero.videoStartDelayMs)
        ? Math.min(5000, Math.max(0, Math.round(hero.videoStartDelayMs)))
        : 1250,
    slides,
  };
}

export function normalizeAnimeHeroConfig(raw?: Partial<AnimeStudioConfig> | null): HeroStudioConfig {
  const legacySlides = Array.isArray(raw?.heroSlides)
    ? raw.heroSlides.map((s, idx) => normalizeSlide(s, idx))
    : [];
  const heroSlidesRaw = Array.isArray(raw?.hero?.slides) && raw.hero.slides.length > 0
    ? raw.hero.slides.map((s, idx) => normalizeSlide(s, idx))
    : legacySlides;
  const displayMode =
    raw?.hero?.displayMode ??
    (raw?.heroDisplayMode === "video" || raw?.heroDisplayMode === "static"
      ? raw.heroDisplayMode
      : "slider");
  return normalizeHeroConfig(
    {
      ...(raw?.hero ?? {}),
      displayMode,
      autoplay: raw?.hero?.autoplay ?? raw?.heroAutoplay ?? true,
      mutedByDefault: raw?.hero?.mutedByDefault ?? raw?.heroMutedByDefault ?? true,
      loop: raw?.hero?.loop ?? raw?.heroLoop ?? true,
    },
    heroSlidesRaw,
  );
}

export function normalizeShortDramaHeroConfig(
  raw?: Partial<ShortDramaStudioConfig> | null,
): HeroStudioConfig {
  const legacySlides = Array.isArray(raw?.heroSlides)
    ? raw.heroSlides.map((s, idx) => normalizeSlide(s, idx))
    : [];
  const heroSlidesRaw =
    Array.isArray(raw?.hero?.slides) && raw.hero.slides.length > 0
      ? raw.hero.slides.map((s, idx) => normalizeSlide(s, idx))
      : legacySlides;
  const displayMode =
    raw?.hero?.displayMode ??
    (raw?.heroDisplayMode === "video" || raw?.heroDisplayMode === "static"
      ? raw.heroDisplayMode
      : "slider");
  return normalizeHeroConfig(
    {
      ...(raw?.hero ?? {}),
      displayMode,
      autoplay: raw?.hero?.autoplay ?? raw?.heroAutoplay ?? true,
      mutedByDefault: raw?.hero?.mutedByDefault ?? raw?.heroMutedByDefault ?? true,
      loop: raw?.hero?.loop ?? raw?.heroLoop ?? true,
    },
    heroSlidesRaw,
  );
}

export function normalizeAdultHeroConfig(
  raw?: Partial<HeroStudioConfig> | null,
): HeroStudioConfig {
  const heroSlidesRaw = Array.isArray(raw?.slides)
    ? raw.slides.map((s, idx) => normalizeSlide(s, idx))
    : [];
  return normalizeHeroConfig(raw, heroSlidesRaw);
}

export function normalizeStudioConfig(raw?: Partial<StudioConfig> | null): StudioConfig {
  const heroRaw = raw?.hero;
  const sectionsRaw =
    Array.isArray(raw?.sections) && raw.sections.length > 0
      ? raw.sections
      : DEFAULT_HOME_SECTIONS;
  const slides = Array.isArray(heroRaw?.slides)
    ? heroRaw.slides.map((s, idx) => normalizeSlide(s, idx))
    : [];

  return {
    hero: normalizeHeroConfig(heroRaw, slides),
    sections: [...sectionsRaw]
      .map((s, idx) => ({
        ...s,
        order: typeof s.order === "number" ? s.order : idx + 1,
        adId: s.adId ?? null,
      }))
      .sort((a, b) => a.order - b.order),
    theme: {
      ...DEFAULT_THEME_CONFIG,
      ...(raw?.theme ?? {}),
      ...resolveThemePreviewSettings(raw?.theme),
      siteBackgroundEnabled: Boolean(raw?.theme?.siteBackgroundEnabled),
      siteBackgroundUrl:
        typeof raw?.theme?.siteBackgroundUrl === "string"
          ? raw.theme.siteBackgroundUrl.trim()
          : "",
    },
    navFooter: { ...DEFAULT_NAV_FOOTER_CONFIG, ...(raw?.navFooter ?? {}) },
    top10: {
      ...DEFAULT_TOP10_CONFIG,
      ...(raw?.top10 ?? {}),
      fillMode: raw?.top10?.fillMode === "pinned_only" ? "pinned_only" : "hybrid_auto",
      items: Array.isArray(raw?.top10?.items) ? raw.top10.items : [],
    },
    animeStudio: (() => {
      const normalizedHero = normalizeAnimeHeroConfig(raw?.animeStudio);
      return {
        ...DEFAULT_ANIME_STUDIO_CONFIG,
        ...(raw?.animeStudio ?? {}),
        heroSlides: normalizedHero.slides,
        featuredSeason:
          raw?.animeStudio?.featuredSeason === "SPRING" ||
          raw?.animeStudio?.featuredSeason === "SUMMER" ||
          raw?.animeStudio?.featuredSeason === "FALL"
            ? raw.animeStudio.featuredSeason
            : "WINTER",
        featuredYear:
          typeof raw?.animeStudio?.featuredYear === "number" && raw.animeStudio.featuredYear >= 2000
            ? raw.animeStudio.featuredYear
            : 2026,
        pinnedTrending: Array.isArray(raw?.animeStudio?.pinnedTrending)
          ? raw.animeStudio.pinnedTrending
          : [],
        customSchedules: Array.isArray(raw?.animeStudio?.customSchedules)
          ? raw.animeStudio.customSchedules
          : [],
        heroDisplayMode: normalizedHero.displayMode,
        heroAutoplay: normalizedHero.autoplay,
        heroMutedByDefault: normalizedHero.mutedByDefault,
        heroLoop: normalizedHero.loop,
        hero: normalizedHero,
      };
    })(),
    shortDramaStudio: (() => {
      const normalizedHero = normalizeShortDramaHeroConfig(raw?.shortDramaStudio);
      return {
        ...DEFAULT_SHORT_DRAMA_STUDIO_CONFIG,
        ...(raw?.shortDramaStudio ?? {}),
        heroSlides: normalizedHero.slides,
        heroDisplayMode: normalizedHero.displayMode,
        heroAutoplay: normalizedHero.autoplay,
        heroMutedByDefault: normalizedHero.mutedByDefault,
        heroLoop: normalizedHero.loop,
        hero: normalizedHero,
      };
    })(),
    adultHero: normalizeAdultHeroConfig(raw?.adultHero),
  };
}

export function toLocalDateTimeInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalDateTimeInput(val: string): string | null {
  const trimmed = val.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

type CreativeRendererAdProp = Parameters<typeof CreativeRenderer>[0]["ad"];

const BASE_CREATIVE_PLACEMENTS = new Set<string>([
  "header_banner",
  "sidebar_banner",
  "watch_below_player",
  "catfish_bottom",
  "floating_corner",
  "popup_overlay",
  "player_preroll",
  "popunder",
]);

function isBasePlacement(val: string): val is CreativeRendererAdProp["placement"] {
  return BASE_CREATIVE_PLACEMENTS.has(val);
}

/** Chuyen doi AdItem / AdInputPayload sang prop tuong thich CreativeRenderer (khong dung any). */
export function toCreativeRendererAd(ad: AdInputPayload | AdItem): CreativeRendererAdProp {
  const safePlacement: CreativeRendererAdProp["placement"] = isBasePlacement(ad.placement)
    ? ad.placement
    : "header_banner";
  const merged = {
    ...ad,
    id: ad.id || "preview",
    title: ad.title || "Bản xem trước quảng cáo",
    placement: safePlacement,
    impressions: "impressions" in ad ? ad.impressions : 0,
    clicks: "clicks" in ad ? ad.clicks : 0,
    createdAt: "createdAt" in ad ? ad.createdAt : "",
    anchorPosition: ad.anchorPosition ?? "bottom-right",
    offsetX: ad.offsetX ?? 12,
    offsetY: ad.offsetY ?? 12,
    zIndex: ad.zIndex ?? 40,
    closePosition: ad.closePosition ?? "top-right",
    includePaths: ad.includePaths ?? "",
    targetCountries: ad.targetCountries ?? "",
    maxImpressionsPerHour: ad.maxImpressionsPerHour ?? 0,
    weight: ad.weight ?? 50,
    midrollAtSeconds: ad.midrollAtSeconds ?? 0,
  };
  return merged as CreativeRendererAdProp;
}
