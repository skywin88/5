/**
 * Dinh nghia kieu du lieu Studio (Hero, Trang chu dong, Theme & Chan trang) dong bo voi
 * Backend Pha 2A (AdminStudioModels) va Admin Live Preview Pha 2C.
 */

import { normalizeMobileVideoAspect, type MobileVideoAspect } from "@/lib/banner-video";
import {
  clampFrameCrop,
  DEFAULT_FRAME_CROP,
  DEFAULT_HERO_IMAGE_LAYOUT,
  resolveHeroImageLayoutMetrics,
} from "@/lib/hero-frame";
import { PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";

export type HeroDisplayMode = "static" | "slider" | "video";
export type HeroLockAspectRatio = "viewport" | "16:9" | "21:9";

export interface FrameCropConfig {
  top: number;
  right: number;
  bottom: number;
  left: number;
  radius: number;
}

export type MediaFolder =
  | "images/pc"
  | "images/mobile"
  | "images/logos"
  | "images/other"
  | "videos/pc"
  | "videos/mobile"
  | "subtitles";

export interface HeroSlideItem {
  id: string;
  title: string;
  subtitle: string;
  provider: string;
  slug: string;
  desktopMediaUrl: string;
  mobileMediaUrl: string;
  videoUrl: string;
  mobileVideoUrl: string;
  mobileVideoAspect: MobileVideoAspect;
  titleLogoUrl: string;
  focalX: number;
  focalY: number;
  mediaScale?: number;
  mobileFocalX?: number;
  mobileFocalY?: number;
  mobileMediaScale?: number;
  videoFocalX?: number;
  videoFocalY?: number;
  videoScale?: number;
  mobileVideoFocalX?: number;
  mobileVideoFocalY?: number;
  mobileVideoScale?: number;
  imageCrop?: FrameCropConfig;
  mobileImageCrop?: FrameCropConfig;
  videoCrop?: FrameCropConfig;
  mobileVideoCrop?: FrameCropConfig;
  enabled: boolean;
  startAt: string | null;
  endAt: string | null;
  // Cac truong mo rong tuy chon phia public hoac tuong thich ban cu.
  originName?: string;
  description?: string;
  desktopThumb?: string;
  mobileThumb?: string;
  watchUrl?: string;
  detailUrl?: string;
  badgeText?: string;
  quality?: string;
  lang?: string;
  year?: number | null;
  episodeCurrent?: string;
  score?: string;
  order?: number;
}

export interface HeroStudioConfig {
  displayMode: HeroDisplayMode;
  autoplay: boolean;
  mutedByDefault: boolean;
  loop: boolean;
  disableVideoOnMobile: boolean;
  lockAspectRatio: HeroLockAspectRatio | boolean;
  heightDesktopPx: number;
  heightTabletPx: number;
  heightMobilePx: number;
  titleSizeDesktopPx: number;
  titleSizeMobilePx: number;
  gradientOpacity: number;
  mobileGradientOpacity?: number;
  imageFadeHeightDesktopPct?: number;
  imageFadeHeightMobilePct?: number;
  imageScrimOpacityPct?: number;
  mobileScrimOpacityPct?: number;
  videoGradientOpacity?: number;
  videoGradientOpacityMobile?: number;
  videoFadeHeightDesktopPct?: number;
  videoFadeHeightMobilePct?: number;
  videoScrimOpacityPct?: number;
  videoScrimOpacityMobilePct?: number;
  mobileSeamFadeOpacityPct?: number;
  mobileSeamFadeHeightPct?: number;
  imageFrameHeightMobilePct?: number;
  imageContentOffsetMobilePx?: number;
  imageContentOffsetDesktopPx?: number;
  watchNowLabel: string;
  detailLabel: string;
  videoStartDelayMs?: number;
  slides: HeroSlideItem[];
  // Tuy chon phu khong bat buoc tu phia server.
  autoAdvanceMs?: number;
  showMetaBadges?: boolean;
}

export type HomeSectionType =
  | "categories"
  | "continue_watching"
  | "recommended"
  | "carousel"
  | "spotlight"
  | "ad_row"
  | "community_highlights";

export type HomeSectionPool =
  | "latest"
  | "trending"
  | "phim-bo"
  | "phim-le"
  | "theater"
  | "hoat-hinh"
  | "hanh-dong"
  | "kinh-di"
  | "tinh-cam";

export type CardVariant = "landscape" | "portrait" | "featured-portrait";

export interface HomeSectionConfig {
  id: string;
  type: HomeSectionType;
  title: string;
  sourceType: string;
  variant: CardVariant;
  numbered: boolean;
  limit: number;
  enabled: boolean;
  order: number;
  adId: string | null;
  // Tuong thich nguoc voi ten truong cu neu co.
  pool?: string;
  href?: string;
}

export type CardRadiusPreset = "sharp" | "cinematic" | "pill";
export type UiSkinMode = "classic" | "midnight_slate";
export const DEFAULT_SIGNAL_GROUP_URL =
  "https://signal.group/#CjQKIEWX99p1yoXiy0IR1L796MGD1egjvfGLE3xBEQPFtAj-EhCEdSP7XUyR2kY7N_PkURHY";
export type FontPreset = "be_vietnam" | "playfair" | "system";
export type CardStylePreset = "auto" | "portrait" | "landscape" | "featured-portrait";
export type SeasonalEffectMode = "off" | "auto" | "spring" | "summer" | "fall" | "winter" | "rain" | "moonlight";
export type SeasonalIntensity = "low" | "medium" | "high";
export type SeasonalFrostLevel = "off" | "light" | "medium" | "heavy";
export type SpringEffectStyle = "blossom_mix" | "petals_only" | "full_blooms";
export type SummerSunLevel = "off" | "soft" | "warm" | "bright";
export type FallLeafStyle = "maple_mix" | "golden" | "crimson";
export type RainEffectStyle = "drizzle" | "steady" | "downpour";
export type RainThunderFrequency = "rare" | "medium" | "frequent";
export type SeasonalTargetArea = "home" | "search" | "tv" | "audio" | "watch_room";
export const DEFAULT_SEASONAL_TARGETS: SeasonalTargetArea[] = [
  "home",
  "search",
  "tv",
  "audio",
  "watch_room",
];

export interface ThemeStylingConfig {
  defaultTheme: "dark" | "light";
  brandColor: string;
  lightBrandColor: string;
  borderRadiusPreset: CardRadiusPreset;
  fontPreset: FontPreset;
  cardStyle: CardStylePreset;
  gridColumnsDesktop: number;
  gridColumnsMobile: number;
  enableHoverPreview: boolean;
  seasonalEffect?: SeasonalEffectMode;
  seasonalIntensity?: SeasonalIntensity;
  winterFrostBorder?: boolean;
  winterCardFrost?: SeasonalFrostLevel;
  winterSectionFrost?: SeasonalFrostLevel;
  winterPanelFrost?: SeasonalFrostLevel;
  fallLeafAccumulation?: boolean;
  springStyle?: SpringEffectStyle;
  summerSunIntensity?: SummerSunLevel;
  summerFocusGlow?: boolean;
  fallLeafStyle?: FallLeafStyle;
  rainStyle?: RainEffectStyle;
  rainCardDrip?: SeasonalFrostLevel;
  rainThunderEnabled?: boolean;
  rainThunderFrequency?: RainThunderFrequency;
  seasonalHideLabel?: string;
  seasonalShowLabel?: string;
  seasonalTargets?: SeasonalTargetArea[];
  seasonalSoundEnabled?: boolean;
  seasonalSoundVolume?: number;
  moonlightDarkness?: number;
  moonlightCardDim?: number;
  moonlightBrightness?: number;
  siteBackgroundEnabled?: boolean;
  siteBackgroundUrl?: string;
  uiSkinMode?: UiSkinMode;
  heroFadeColor?: string;
  pageBgColor?: string;
  surfaceColor?: string;
  footerBgColor?: string;
  footerElementColor?: string;
}

export interface NavFooterConfig {
  searchPlaceholder: string;
  footerText: string;
  footerDisclaimer: string;
  hideTvLink: boolean;
  hideWatchRoomLink: boolean;
  hideShortDramaLink: boolean;
  footerQrEnabled?: boolean;
  footerSignalBadgeEnabled?: boolean;
  footerSignalUrl?: string;
}

export interface Top10PinItem {
  rank: number;
  provider: string;
  slug: string;
  enabled: boolean;
  customNote: string;
  pinnedAt?: string | null;
}

export interface FeaturedTop10Config {
  enabled: boolean;
  title: string;
  subtitle: string;
  fillMode: "hybrid_auto" | "pinned_only";
  items: Top10PinItem[];
}

export type AnimeSeasonCode = "WINTER" | "SPRING" | "SUMMER" | "FALL";

export interface AnimeSchedulePin {
  id: string;
  dayOfWeek: number;
  timeHHmm: string;
  title: string;
  episodeLabel: string;
  provider: string;
  slug: string;
  posterUrl: string;
  score: string;
}

export interface AnimeStudioConfig {
  enabled: boolean;
  heroSlides: HeroSlideItem[];
  featuredSeason: AnimeSeasonCode;
  featuredYear: number;
  pinnedTrending: Top10PinItem[];
  customSchedules: AnimeSchedulePin[];
  heroDisplayMode?: "slider" | "static" | "video";
  heroAutoplay?: boolean;
  heroMutedByDefault?: boolean;
  heroLoop?: boolean;
  hero?: HeroStudioConfig;
}

export interface ShortDramaStudioConfig {
  enabled: boolean;
  heroSlides?: HeroSlideItem[];
  heroDisplayMode?: "slider" | "static" | "video";
  heroAutoplay?: boolean;
  heroMutedByDefault?: boolean;
  heroLoop?: boolean;
  hero?: HeroStudioConfig;
}

export interface StudioConfig {
  hero: HeroStudioConfig;
  sections: HomeSectionConfig[];
  theme: ThemeStylingConfig;
  navFooter: NavFooterConfig;
  top10?: FeaturedTop10Config;
  animeStudio?: AnimeStudioConfig;
  shortDramaStudio?: ShortDramaStudioConfig;
  adultHero?: HeroStudioConfig;
}

const DEFAULT_HERO_SLIDE: HeroSlideItem = {
  id: "",
  title: "",
  subtitle: "",
  provider: PUBLIC_DEFAULT_PROVIDER,
  slug: "",
  desktopMediaUrl: "",
  mobileMediaUrl: "",
  videoUrl: "",
  mobileVideoUrl: "",
  mobileVideoAspect: "auto",
  titleLogoUrl: "",
  focalX: 50,
  focalY: 50,
  mediaScale: 100,
  mobileFocalX: 50,
  mobileFocalY: 50,
  mobileMediaScale: 100,
  videoFocalX: 50,
  videoFocalY: 50,
  videoScale: 100,
  mobileVideoFocalX: 50,
  mobileVideoFocalY: 50,
  mobileVideoScale: 100,
  imageCrop: { ...DEFAULT_FRAME_CROP },
  mobileImageCrop: { ...DEFAULT_FRAME_CROP },
  videoCrop: { ...DEFAULT_FRAME_CROP },
  mobileVideoCrop: { ...DEFAULT_FRAME_CROP },
  enabled: true,
  startAt: null,
  endAt: null,
};

export const DEFAULT_STUDIO: StudioConfig = {
  hero: {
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
    gradientOpacity: 85,
    mobileGradientOpacity: 85,
    imageFadeHeightDesktopPct: 78,
    imageFadeHeightMobilePct: 78,
    imageScrimOpacityPct: 65,
    mobileScrimOpacityPct: 55,
    videoGradientOpacity: 38,
    videoGradientOpacityMobile: 42,
    videoFadeHeightDesktopPct: 32,
    videoFadeHeightMobilePct: 36,
    videoScrimOpacityPct: 60,
    videoScrimOpacityMobilePct: 60,
    mobileSeamFadeOpacityPct: 52,
    mobileSeamFadeHeightPct: 18,
    ...DEFAULT_HERO_IMAGE_LAYOUT,
    watchNowLabel: "Xem ngay",
    detailLabel: "Chi tiết",
    videoStartDelayMs: 1250,
    autoAdvanceMs: 6000,
    slides: [],
  },
  sections: [
    {
      id: "sec-categories",
      type: "categories",
      title: "Khám phá thể loại",
      sourceType: "",
      variant: "landscape",
      numbered: false,
      limit: 6,
      enabled: true,
      order: 0,
      adId: null,
    },
    {
      id: "sec-continue",
      type: "continue_watching",
      title: "Tiếp tục xem",
      sourceType: "",
      variant: "landscape",
      numbered: false,
      limit: 12,
      enabled: true,
      order: 1,
      adId: null,
    },
    {
      id: "sec-recommended",
      type: "recommended",
      title: "Có thể bạn quan tâm",
      sourceType: "recommended",
      variant: "portrait",
      numbered: false,
      limit: 12,
      enabled: true,
      order: 2,
      adId: null,
    },
    {
      id: "sec-latest",
      type: "carousel",
      title: "Phim vừa lên sóng",
      sourceType: "latest",
      variant: "portrait",
      numbered: false,
      limit: 24,
      enabled: true,
      order: 3,
      adId: null,
    },
    {
      id: "sec-trending",
      type: "carousel",
      title: "Top Thịnh Hành",
      sourceType: "trending",
      variant: "featured-portrait",
      numbered: true,
      limit: 10,
      enabled: true,
      order: 3,
      adId: null,
    },
    {
      id: "sec-phim-bo",
      type: "carousel",
      title: "Phim bộ mới cập nhật",
      sourceType: "phim-bo",
      variant: "portrait",
      numbered: false,
      limit: 18,
      enabled: true,
      order: 4,
      adId: null,
    },
    {
      id: "sec-phim-le",
      type: "carousel",
      title: "Phim lẻ đặc sắc",
      sourceType: "phim-le",
      variant: "portrait",
      numbered: false,
      limit: 18,
      enabled: true,
      order: 5,
      adId: null,
    },
    {
      id: "sec-spotlight",
      type: "spotlight",
      title: "Đề xuất nổi bật",
      sourceType: "",
      variant: "landscape",
      numbered: false,
      limit: 4,
      enabled: true,
      order: 6,
      adId: null,
    },
    {
      id: "sec-theater",
      type: "carousel",
      title: "Phim chiếu rạp",
      sourceType: "theater",
      variant: "portrait",
      numbered: false,
      limit: 18,
      enabled: true,
      order: 7,
      adId: null,
    },
    {
      id: "sec-hoat-hinh",
      type: "carousel",
      title: "Hoạt hình",
      sourceType: "hoat-hinh",
      variant: "portrait",
      numbered: false,
      limit: 18,
      enabled: true,
      order: 8,
      adId: null,
    },
  ],
  theme: {
    defaultTheme: "dark",
    brandColor: "#c9a45c",
    lightBrandColor: "#8a6a2f",
    borderRadiusPreset: "cinematic",
    fontPreset: "be_vietnam",
    cardStyle: "portrait",
    gridColumnsDesktop: 5,
    gridColumnsMobile: 2,
    enableHoverPreview: true,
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
    seasonalTargets: [...DEFAULT_SEASONAL_TARGETS],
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
  },
  navFooter: {
    searchPlaceholder: "Tìm kiếm phim",
    footerText: "VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao.",
    footerDisclaimer: "Không lưu trữ nội dung trên máy chủ.",
    hideTvLink: false,
    hideWatchRoomLink: false,
    hideShortDramaLink: false,
    footerQrEnabled: true,
    footerSignalBadgeEnabled: true,
    footerSignalUrl: DEFAULT_SIGNAL_GROUP_URL,
  },
  top10: {
    enabled: true,
    title: "Top 10 Bộ Phim Hay Nhất",
    subtitle: "Tuyển chọn bởi Ban Biên Tập & lượt xem nổi bật",
    fillMode: "hybrid_auto",
    items: [],
  },
  animeStudio: {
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
  },
  shortDramaStudio: {
    enabled: true,
    heroSlides: [],
    heroDisplayMode: "slider",
    heroAutoplay: true,
    heroMutedByDefault: true,
    heroLoop: true,
  },
};

DEFAULT_STUDIO.animeStudio!.hero = DEFAULT_STUDIO.hero;
DEFAULT_STUDIO.shortDramaStudio!.hero = DEFAULT_STUDIO.hero;
DEFAULT_STUDIO.adultHero = DEFAULT_STUDIO.hero;

const HEX_COLOR_RE = /^#[0-9a-fA-F]{3,8}$/;

export function isHexColor(value: string | undefined | null): value is string {
  return Boolean(value && HEX_COLOR_RE.test(value.trim()));
}

/** Chuyen ma hex #RGB / #RRGGBB thanh chuoi "R, G, B" de dung trong rgba(var(--...), alpha). */
function hexToRgbTriplet(value: string | undefined | null): string | null {
  if (!isHexColor(value)) return null;
  const raw = value.trim().slice(1);
  let r: number;
  let g: number;
  let b: number;
  if (raw.length === 3 || raw.length === 4) {
    r = Number.parseInt(raw[0] + raw[0], 16);
    g = Number.parseInt(raw[1] + raw[1], 16);
    b = Number.parseInt(raw[2] + raw[2], 16);
  } else if (raw.length >= 6) {
    r = Number.parseInt(raw.slice(0, 2), 16);
    g = Number.parseInt(raw.slice(2, 4), 16);
    b = Number.parseInt(raw.slice(4, 6), 16);
  } else {
    return null;
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) return null;
  return `${r}, ${g}, ${b}`;
}

export const CUSTOM_SURFACE_VAR_KEYS = [
  "--custom-hero-fade-rgb",
  "--custom-hero-fade-canvas",
  "--custom-bg-main",
  "--custom-canvas",
  "--custom-bg-surface",
  "--custom-surface",
  "--custom-footer-bg",
  "--custom-footer-el-bg",
] as const;

/** Tao map CSS custom properties (--custom-*) cho 5 vung mau tuy chinh, tranh ghi de html.light va html.vip-theme. */
export function buildCustomSurfaceCssVars(
  theme: Partial<ThemeStylingConfig> | undefined | null,
  isBgImageActive = false,
): Record<string, string> {
  if (!theme) return {};
  const vars: Record<string, string> = {};

  if (isHexColor(theme.heroFadeColor)) {
    const clean = theme.heroFadeColor.trim();
    const rgb = hexToRgbTriplet(clean);
    vars["--custom-hero-fade-canvas"] = clean;
    if (rgb) {
      vars["--custom-hero-fade-rgb"] = rgb;
    }
  }

  if (isHexColor(theme.pageBgColor)) {
    const clean = theme.pageBgColor.trim();
    const rgb = hexToRgbTriplet(clean);
    vars["--custom-bg-main"] = clean;
    vars["--custom-canvas"] = isBgImageActive && rgb ? `rgba(${rgb}, 0.36)` : clean;
  }

  if (isHexColor(theme.surfaceColor)) {
    const clean = theme.surfaceColor.trim();
    const rgb = hexToRgbTriplet(clean);
    vars["--custom-bg-surface"] = clean;
    vars["--custom-surface"] = isBgImageActive && rgb ? `rgba(${rgb}, 0.78)` : clean;
  }

  if (isHexColor(theme.footerBgColor)) {
    vars["--custom-footer-bg"] = theme.footerBgColor.trim();
  }

  if (isHexColor(theme.footerElementColor)) {
    vars["--custom-footer-el-bg"] = theme.footerElementColor.trim();
  }

  return vars;
}

function normalizeFontPreset(raw: unknown): FontPreset {
  if (raw === "playfair" || raw === "editorial" || raw === "serif") return "playfair";
  if (raw === "system") return "system";
  return "be_vietnam";
}

function normalizeRadiusPreset(raw: unknown): CardRadiusPreset {
  if (raw === "sharp" || raw === "pill") return raw;
  return "cinematic";
}

function normalizeUiSkinMode(raw: unknown): UiSkinMode {
  return raw === "midnight_slate" ? "midnight_slate" : "classic";
}

function normalizeCardStyle(raw: unknown): CardStylePreset {
  if (raw === "auto" || raw === "landscape" || raw === "portrait" || raw === "featured-portrait") {
    return raw;
  }
  return "portrait";
}

function normalizeDisplayMode(raw: unknown): HeroDisplayMode {
  if (raw === "static" || raw === "video") return raw;
  return "slider";
}

function normalizeLockAspectRatio(raw: unknown): HeroLockAspectRatio | boolean {
  if (raw === "16:9" || raw === "21:9" || raw === "viewport") return raw;
  if (typeof raw === "boolean") return raw ? "16:9" : "viewport";
  return "viewport";
}

function clampFinitePct(raw: unknown, fallback: number): number {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return fallback;
  return Math.min(100, Math.max(0, raw));
}

function clampSlideScale(raw: unknown, fallback = 100): number {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw === 0) return fallback;
  return Math.round(Math.min(220, Math.max(40, raw)));
}

function normalizeSlide(raw: Partial<HeroSlideItem>, index: number): HeroSlideItem {
  const desktopMediaUrl = (raw.desktopMediaUrl ?? raw.desktopThumb ?? "").trim();
  const mobileMediaUrl = (raw.mobileMediaUrl ?? raw.mobileThumb ?? "").trim();
  const subtitle = (raw.subtitle ?? raw.originName ?? "").trim();

  return {
    ...DEFAULT_HERO_SLIDE,
    ...raw,
    id: raw.id || `slide-${index + 1}`,
    title: raw.title ?? "",
    subtitle,
    enabled: raw.enabled ?? true,
    provider: (raw.provider || PUBLIC_DEFAULT_PROVIDER).trim(),
    slug: (raw.slug || "").trim(),
    desktopMediaUrl,
    mobileMediaUrl,
    videoUrl: (raw.videoUrl ?? "").trim(),
    mobileVideoUrl: (raw.mobileVideoUrl ?? "").trim(),
    mobileVideoAspect: normalizeMobileVideoAspect(raw.mobileVideoAspect),
    titleLogoUrl: (raw.titleLogoUrl ?? "").trim(),
    focalX: clampFinitePct(raw.focalX, 50),
    focalY: clampFinitePct(raw.focalY, 50),
    mediaScale: clampSlideScale(raw.mediaScale, 100),
    mobileFocalX: clampFinitePct(raw.mobileFocalX, 50),
    mobileFocalY: clampFinitePct(raw.mobileFocalY, 50),
    mobileMediaScale: clampSlideScale(raw.mobileMediaScale, 100),
    videoFocalX: clampFinitePct(raw.videoFocalX, 50),
    videoFocalY: clampFinitePct(raw.videoFocalY, 50),
    videoScale: clampSlideScale(raw.videoScale, 100),
    mobileVideoFocalX: clampFinitePct(raw.mobileVideoFocalX, 50),
    mobileVideoFocalY: clampFinitePct(raw.mobileVideoFocalY, 50),
    mobileVideoScale: clampSlideScale(raw.mobileVideoScale, 100),
    imageCrop: clampFrameCrop(raw.imageCrop),
    mobileImageCrop: clampFrameCrop(raw.mobileImageCrop),
    videoCrop: clampFrameCrop(raw.videoCrop),
    mobileVideoCrop: clampFrameCrop(raw.mobileVideoCrop),
    startAt: raw.startAt ?? null,
    endAt: raw.endAt ?? null,
  };
}

function normalizeHeroSectionConfig(
  raw: (Partial<HeroStudioConfig> & LegacyHeroExtras) | undefined | null,
  slides: HeroSlideItem[],
): HeroStudioConfig {
  const heroRaw = raw ?? {};
  const mutedByDefault =
    typeof heroRaw.mutedByDefault === "boolean"
      ? heroRaw.mutedByDefault
      : typeof heroRaw.defaultMuted === "boolean"
        ? heroRaw.defaultMuted
        : DEFAULT_STUDIO.hero.mutedByDefault;

  return {
    ...DEFAULT_STUDIO.hero,
    ...heroRaw,
    displayMode: normalizeDisplayMode(heroRaw.displayMode),
    autoplay: heroRaw.autoplay ?? DEFAULT_STUDIO.hero.autoplay,
    mutedByDefault,
    loop: heroRaw.loop ?? DEFAULT_STUDIO.hero.loop,
    disableVideoOnMobile: heroRaw.disableVideoOnMobile ?? DEFAULT_STUDIO.hero.disableVideoOnMobile,
    lockAspectRatio: normalizeLockAspectRatio(heroRaw.lockAspectRatio),
    gradientOpacity: clampFinitePct(heroRaw.gradientOpacity, DEFAULT_STUDIO.hero.gradientOpacity),
    mobileGradientOpacity: clampFinitePct(
      heroRaw.mobileGradientOpacity,
      DEFAULT_STUDIO.hero.mobileGradientOpacity ?? 85,
    ),
    imageFadeHeightDesktopPct: clampFinitePct(
      heroRaw.imageFadeHeightDesktopPct,
      DEFAULT_STUDIO.hero.imageFadeHeightDesktopPct ?? 78,
    ),
    imageFadeHeightMobilePct: clampFinitePct(
      heroRaw.imageFadeHeightMobilePct,
      DEFAULT_STUDIO.hero.imageFadeHeightMobilePct ?? 78,
    ),
    imageScrimOpacityPct: clampFinitePct(
      heroRaw.imageScrimOpacityPct,
      heroRaw.gradientOpacity === 0 ? 0 : (DEFAULT_STUDIO.hero.imageScrimOpacityPct ?? 65),
    ),
    mobileScrimOpacityPct: clampFinitePct(
      heroRaw.mobileScrimOpacityPct,
      heroRaw.mobileGradientOpacity === 0
        ? 0
        : (DEFAULT_STUDIO.hero.mobileScrimOpacityPct ?? 55),
    ),
    videoGradientOpacity: clampFinitePct(
      heroRaw.videoGradientOpacity,
      DEFAULT_STUDIO.hero.videoGradientOpacity ?? 38,
    ),
    videoGradientOpacityMobile: clampFinitePct(
      heroRaw.videoGradientOpacityMobile,
      DEFAULT_STUDIO.hero.videoGradientOpacityMobile ?? 42,
    ),
    videoFadeHeightDesktopPct: clampFinitePct(
      heroRaw.videoFadeHeightDesktopPct,
      DEFAULT_STUDIO.hero.videoFadeHeightDesktopPct ?? 32,
    ),
    videoFadeHeightMobilePct: clampFinitePct(
      heroRaw.videoFadeHeightMobilePct,
      DEFAULT_STUDIO.hero.videoFadeHeightMobilePct ?? 36,
    ),
    videoScrimOpacityPct: clampFinitePct(
      heroRaw.videoScrimOpacityPct,
      heroRaw.videoGradientOpacity === 0
        ? 0
        : (DEFAULT_STUDIO.hero.videoScrimOpacityPct ?? 60),
    ),
    videoScrimOpacityMobilePct: clampFinitePct(
      heroRaw.videoScrimOpacityMobilePct,
      heroRaw.videoGradientOpacityMobile === 0
        ? 0
        : (DEFAULT_STUDIO.hero.videoScrimOpacityMobilePct ?? 60),
    ),
    mobileSeamFadeOpacityPct: clampFinitePct(
      heroRaw.mobileSeamFadeOpacityPct,
      DEFAULT_STUDIO.hero.mobileSeamFadeOpacityPct ?? 52,
    ),
    mobileSeamFadeHeightPct:
      typeof heroRaw.mobileSeamFadeHeightPct === "number" &&
      Number.isFinite(heroRaw.mobileSeamFadeHeightPct)
        ? Math.min(40, Math.max(4, heroRaw.mobileSeamFadeHeightPct))
        : (DEFAULT_STUDIO.hero.mobileSeamFadeHeightPct ?? 18),
    ...resolveHeroImageLayoutMetrics(heroRaw),
    videoStartDelayMs:
      typeof heroRaw.videoStartDelayMs === "number" && Number.isFinite(heroRaw.videoStartDelayMs)
        ? Math.min(5000, Math.max(0, Math.round(heroRaw.videoStartDelayMs)))
        : 1250,
    slides,
  };
}

function normalizeSection(raw: Partial<HomeSectionConfig>, index: number): HomeSectionConfig {
  const fallback = DEFAULT_STUDIO.sections[index] ?? DEFAULT_STUDIO.sections[2];
  const sourceType =
    typeof raw.sourceType === "string"
      ? raw.sourceType.trim()
      : typeof raw.pool === "string"
        ? raw.pool.trim()
        : fallback.sourceType;
  const adId =
    typeof raw.adId === "string" && raw.adId.trim() ? raw.adId.trim() : null;

  return {
    id: raw.id || fallback.id || `sec-${index}`,
    type: raw.type ?? fallback.type,
    title: typeof raw.title === "string" && raw.title.trim() ? raw.title : fallback.title,
    sourceType,
    variant:
      raw.variant === "landscape" ||
      raw.variant === "portrait" ||
      raw.variant === "featured-portrait"
        ? raw.variant
        : fallback.variant,
    numbered: Boolean(raw.numbered),
    limit:
      typeof raw.limit === "number" && Number.isFinite(raw.limit) && raw.limit > 0
        ? raw.limit
        : fallback.limit,
    enabled: raw.enabled ?? true,
    order: typeof raw.order === "number" && Number.isFinite(raw.order) ? raw.order : index,
    adId,
    href: typeof raw.href === "string" ? raw.href : undefined,
  };
}

interface LegacyHeroExtras {
  defaultMuted?: boolean;
}

interface LegacyThemeExtras {
  cardRadiusPreset?: CardRadiusPreset;
}

/** Tron cau hinh Studio tu server voi mac dinh an toan de tranh thieu truong khi nang cap. */
export function mergeStudioConfig(
  rawStudio: Partial<StudioConfig> | undefined | null,
  rawSite?: { defaultTheme?: "dark" | "light"; brandColor?: string; footerText?: string } | null,
): StudioConfig {
  const heroRaw: Partial<HeroStudioConfig> & LegacyHeroExtras = rawStudio?.hero ?? {};
  const themeRaw: Partial<ThemeStylingConfig> & LegacyThemeExtras = rawStudio?.theme ?? {};
  const navRaw: Partial<NavFooterConfig> = rawStudio?.navFooter ?? {};

  const slides = Array.isArray(heroRaw.slides)
    ? heroRaw.slides.map((s, idx) => normalizeSlide(s, idx))
    : DEFAULT_STUDIO.hero.slides;

  const sections =
    Array.isArray(rawStudio?.sections) && rawStudio.sections.length > 0
      ? rawStudio.sections.map((s, idx) => normalizeSection(s, idx))
      : DEFAULT_STUDIO.sections;

  const darkBrand = isHexColor(themeRaw.brandColor)
    ? themeRaw.brandColor
    : isHexColor(rawSite?.brandColor)
      ? rawSite.brandColor
      : DEFAULT_STUDIO.theme.brandColor;

  const lightBrand = isHexColor(themeRaw.lightBrandColor)
    ? themeRaw.lightBrandColor
    : DEFAULT_STUDIO.theme.lightBrandColor;

  const defaultTheme =
    themeRaw.defaultTheme === "light" || themeRaw.defaultTheme === "dark"
      ? themeRaw.defaultTheme
      : rawSite?.defaultTheme === "light" || rawSite?.defaultTheme === "dark"
        ? rawSite.defaultTheme
        : DEFAULT_STUDIO.theme.defaultTheme;

  const footerText =
    navRaw.footerText?.trim() ||
    rawSite?.footerText?.trim() ||
    DEFAULT_STUDIO.navFooter.footerText;

  const animeRaw = rawStudio?.animeStudio;
  const animeHeroRaw = animeRaw?.hero;
  const animeLegacySlides = Array.isArray(animeRaw?.heroSlides)
    ? animeRaw.heroSlides.map((s, idx) => normalizeSlide(s, idx))
    : [];
  const animeSlides =
    Array.isArray(animeHeroRaw?.slides) && animeHeroRaw.slides.length > 0
      ? animeHeroRaw.slides.map((s, idx) => normalizeSlide(s, idx))
      : animeLegacySlides;
  const mergedAnimeHero = normalizeHeroSectionConfig(
    {
      ...(animeHeroRaw ?? {}),
      displayMode: animeHeroRaw?.displayMode ?? animeRaw?.heroDisplayMode,
      autoplay: animeHeroRaw?.autoplay ?? animeRaw?.heroAutoplay,
      mutedByDefault: animeHeroRaw?.mutedByDefault ?? animeRaw?.heroMutedByDefault,
      loop: animeHeroRaw?.loop ?? animeRaw?.heroLoop,
    },
    animeSlides,
  );

  const shortRaw = rawStudio?.shortDramaStudio;
  const shortHeroRaw = shortRaw?.hero;
  const shortLegacySlides = Array.isArray(shortRaw?.heroSlides)
    ? shortRaw.heroSlides.map((s, idx) => normalizeSlide(s, idx))
    : [];
  const shortSlides =
    Array.isArray(shortHeroRaw?.slides) && shortHeroRaw.slides.length > 0
      ? shortHeroRaw.slides.map((s, idx) => normalizeSlide(s, idx))
      : shortLegacySlides;
  const mergedShortHero = normalizeHeroSectionConfig(
    {
      ...(shortHeroRaw ?? {}),
      displayMode: shortHeroRaw?.displayMode ?? shortRaw?.heroDisplayMode,
      autoplay: shortHeroRaw?.autoplay ?? shortRaw?.heroAutoplay,
      mutedByDefault: shortHeroRaw?.mutedByDefault ?? shortRaw?.heroMutedByDefault,
      loop: shortHeroRaw?.loop ?? shortRaw?.heroLoop,
    },
    shortSlides,
  );

  const adultRaw = rawStudio?.adultHero;
  const adultSlides = Array.isArray(adultRaw?.slides)
    ? adultRaw.slides.map((s, idx) => normalizeSlide(s, idx))
    : [];
  const mergedAdultHero = normalizeHeroSectionConfig(adultRaw, adultSlides);

  return {
    hero: normalizeHeroSectionConfig(heroRaw, slides),
    sections,
    theme: {
      ...DEFAULT_STUDIO.theme,
      ...themeRaw,
      defaultTheme,
      brandColor: darkBrand,
      lightBrandColor: lightBrand,
      borderRadiusPreset: normalizeRadiusPreset(
        themeRaw.borderRadiusPreset ?? themeRaw.cardRadiusPreset,
      ),
      fontPreset: normalizeFontPreset(themeRaw.fontPreset),
      cardStyle: normalizeCardStyle(themeRaw.cardStyle),
      enableHoverPreview: themeRaw.enableHoverPreview ?? DEFAULT_STUDIO.theme.enableHoverPreview,
      gridColumnsDesktop:
        typeof themeRaw.gridColumnsDesktop === "number" &&
        themeRaw.gridColumnsDesktop >= 2 &&
        themeRaw.gridColumnsDesktop <= 6
          ? themeRaw.gridColumnsDesktop
          : DEFAULT_STUDIO.theme.gridColumnsDesktop,
      gridColumnsMobile:
        themeRaw.gridColumnsMobile === 1 ||
        themeRaw.gridColumnsMobile === 2 ||
        themeRaw.gridColumnsMobile === 3
          ? themeRaw.gridColumnsMobile
          : DEFAULT_STUDIO.theme.gridColumnsMobile,
      seasonalEffect:
        themeRaw.seasonalEffect === "auto" ||
        themeRaw.seasonalEffect === "spring" ||
        themeRaw.seasonalEffect === "summer" ||
        themeRaw.seasonalEffect === "fall" ||
        themeRaw.seasonalEffect === "winter" ||
        themeRaw.seasonalEffect === "rain" ||
        themeRaw.seasonalEffect === "moonlight"
          ? themeRaw.seasonalEffect
          : "off",
      seasonalIntensity:
        themeRaw.seasonalIntensity === "low" || themeRaw.seasonalIntensity === "high"
          ? themeRaw.seasonalIntensity
          : "medium",
      winterFrostBorder: themeRaw.winterFrostBorder ?? true,
      winterCardFrost:
        themeRaw.winterCardFrost === "off" ||
        themeRaw.winterCardFrost === "light" ||
        themeRaw.winterCardFrost === "medium" ||
        themeRaw.winterCardFrost === "heavy"
          ? themeRaw.winterCardFrost
          : themeRaw.winterFrostBorder === false
            ? "off"
            : "medium",
      winterSectionFrost:
        themeRaw.winterSectionFrost === "off" ||
        themeRaw.winterSectionFrost === "light" ||
        themeRaw.winterSectionFrost === "medium" ||
        themeRaw.winterSectionFrost === "heavy"
          ? themeRaw.winterSectionFrost
          : "off",
      winterPanelFrost:
        themeRaw.winterPanelFrost === "off" ||
        themeRaw.winterPanelFrost === "light" ||
        themeRaw.winterPanelFrost === "medium" ||
        themeRaw.winterPanelFrost === "heavy"
          ? themeRaw.winterPanelFrost
          : themeRaw.winterCardFrost === "off" ||
              themeRaw.winterCardFrost === "light" ||
              themeRaw.winterCardFrost === "medium" ||
              themeRaw.winterCardFrost === "heavy"
            ? themeRaw.winterCardFrost
            : themeRaw.winterFrostBorder === false
              ? "off"
              : "medium",
      fallLeafAccumulation: themeRaw.fallLeafAccumulation ?? true,
      springStyle:
        themeRaw.springStyle === "petals_only" || themeRaw.springStyle === "full_blooms"
          ? themeRaw.springStyle
          : "blossom_mix",
      summerSunIntensity:
        themeRaw.summerSunIntensity === "off" ||
        themeRaw.summerSunIntensity === "soft" ||
        themeRaw.summerSunIntensity === "bright"
          ? themeRaw.summerSunIntensity
          : "warm",
      summerFocusGlow: false,
      fallLeafStyle:
        themeRaw.fallLeafStyle === "golden" || themeRaw.fallLeafStyle === "crimson"
          ? themeRaw.fallLeafStyle
          : "maple_mix",
      rainStyle:
        themeRaw.rainStyle === "drizzle" || themeRaw.rainStyle === "downpour"
          ? themeRaw.rainStyle
          : "steady",
      rainCardDrip:
        themeRaw.rainCardDrip === "off" ||
        themeRaw.rainCardDrip === "light" ||
        themeRaw.rainCardDrip === "medium" ||
        themeRaw.rainCardDrip === "heavy"
          ? themeRaw.rainCardDrip
          : "medium",
      rainThunderEnabled: themeRaw.rainThunderEnabled ?? true,
      rainThunderFrequency:
        themeRaw.rainThunderFrequency === "rare" ||
        themeRaw.rainThunderFrequency === "frequent"
          ? themeRaw.rainThunderFrequency
          : "medium",
      seasonalHideLabel: typeof themeRaw.seasonalHideLabel === "string" ? themeRaw.seasonalHideLabel.trim().slice(0, 40) : "",
      seasonalShowLabel: typeof themeRaw.seasonalShowLabel === "string" ? themeRaw.seasonalShowLabel.trim().slice(0, 40) : "",
      seasonalTargets: Array.isArray(themeRaw.seasonalTargets)
        ? themeRaw.seasonalTargets.filter(
            (t): t is SeasonalTargetArea =>
              t === "home" || t === "search" || t === "tv" || t === "audio" || t === "watch_room",
          )
        : [...DEFAULT_SEASONAL_TARGETS],
      seasonalSoundEnabled: themeRaw.seasonalSoundEnabled ?? true,
      seasonalSoundVolume:
        typeof themeRaw.seasonalSoundVolume === "number" &&
        Number.isFinite(themeRaw.seasonalSoundVolume)
          ? Math.max(0, Math.min(100, Math.round(themeRaw.seasonalSoundVolume)))
          : 65,
      moonlightDarkness:
        typeof themeRaw.moonlightDarkness === "number" &&
        Number.isFinite(themeRaw.moonlightDarkness)
          ? Math.max(0, Math.min(80, Math.round(themeRaw.moonlightDarkness)))
          : 35,
      moonlightCardDim:
        typeof themeRaw.moonlightCardDim === "number" &&
        Number.isFinite(themeRaw.moonlightCardDim)
          ? Math.max(0, Math.min(80, Math.round(themeRaw.moonlightCardDim)))
          : 15,
      moonlightBrightness:
        typeof themeRaw.moonlightBrightness === "number" &&
        Number.isFinite(themeRaw.moonlightBrightness)
          ? Math.max(0, Math.min(100, Math.round(themeRaw.moonlightBrightness)))
          : 65,
      siteBackgroundEnabled: Boolean(themeRaw.siteBackgroundEnabled),
      siteBackgroundUrl:
        typeof themeRaw.siteBackgroundUrl === "string"
          ? themeRaw.siteBackgroundUrl.trim()
          : "",
      uiSkinMode: normalizeUiSkinMode(themeRaw.uiSkinMode),
      heroFadeColor: isHexColor(themeRaw.heroFadeColor) ? themeRaw.heroFadeColor.trim() : "",
      pageBgColor: isHexColor(themeRaw.pageBgColor) ? themeRaw.pageBgColor.trim() : "",
      surfaceColor: isHexColor(themeRaw.surfaceColor) ? themeRaw.surfaceColor.trim() : "",
      footerBgColor: isHexColor(themeRaw.footerBgColor) ? themeRaw.footerBgColor.trim() : "",
      footerElementColor: isHexColor(themeRaw.footerElementColor) ? themeRaw.footerElementColor.trim() : "",
    },
    navFooter: {
      ...DEFAULT_STUDIO.navFooter,
      ...navRaw,
      footerText,
      footerQrEnabled: navRaw.footerQrEnabled ?? true,
      footerSignalBadgeEnabled: navRaw.footerSignalBadgeEnabled ?? true,
      footerSignalUrl:
        typeof navRaw.footerSignalUrl === "string" &&
        !/[\u0000-\u001f\u007f]/.test(navRaw.footerSignalUrl.trim()) &&
        (navRaw.footerSignalUrl.trim().startsWith("https://") ||
          navRaw.footerSignalUrl.trim().startsWith("http://") ||
          (navRaw.footerSignalUrl.trim().startsWith("/") &&
            !navRaw.footerSignalUrl.trim().startsWith("//") &&
            !navRaw.footerSignalUrl.trim().startsWith("/\\")))
          ? navRaw.footerSignalUrl.trim()
          : DEFAULT_SIGNAL_GROUP_URL,
    },
    top10: {
      enabled: rawStudio?.top10?.enabled ?? true,
      title: rawStudio?.top10?.title?.trim() || "Top 10 Bộ Phim Hay Nhất",
      subtitle:
        rawStudio?.top10?.subtitle?.trim() || "Tuyển chọn bởi Ban Biên Tập & lượt xem nổi bật",
      fillMode: rawStudio?.top10?.fillMode === "pinned_only" ? "pinned_only" : "hybrid_auto",
      items: Array.isArray(rawStudio?.top10?.items) ? rawStudio.top10.items : [],
    },
    animeStudio: {
      enabled: animeRaw?.enabled ?? true,
      heroSlides: animeSlides,
      featuredSeason:
        animeRaw?.featuredSeason === "SPRING" ||
        animeRaw?.featuredSeason === "SUMMER" ||
        animeRaw?.featuredSeason === "FALL"
          ? animeRaw.featuredSeason
          : "WINTER",
      featuredYear:
        typeof animeRaw?.featuredYear === "number" &&
        animeRaw.featuredYear >= 2000
          ? animeRaw.featuredYear
          : 2026,
      pinnedTrending: Array.isArray(animeRaw?.pinnedTrending) ? animeRaw.pinnedTrending : [],
      customSchedules: Array.isArray(animeRaw?.customSchedules) ? animeRaw.customSchedules : [],
      heroDisplayMode: mergedAnimeHero.displayMode,
      heroAutoplay: mergedAnimeHero.autoplay,
      heroMutedByDefault: mergedAnimeHero.mutedByDefault,
      heroLoop: mergedAnimeHero.loop,
      hero: mergedAnimeHero,
    },
    shortDramaStudio: {
      enabled: shortRaw?.enabled ?? true,
      heroSlides: shortSlides,
      heroDisplayMode: mergedShortHero.displayMode,
      heroAutoplay: mergedShortHero.autoplay,
      heroMutedByDefault: mergedShortHero.mutedByDefault,
      heroLoop: mergedShortHero.loop,
      hero: mergedShortHero,
    },
    adultHero: mergedAdultHero,
  };
}
