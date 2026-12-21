import type {
  AdAnimationPreset,
  AdItem as RuntimeAdItem,
  AdMediaType,
  AdPlacementType,
  AdScope,
} from "@/components/ads/SiteRuntimeProvider";

import type { MobileVideoAspect } from "@/lib/banner-video";
import type { FrameCropConfig, MediaFolder } from "@/lib/studio-types";

export type { FrameCropConfig, MediaFolder };

export type HeroDisplayMode = "static" | "slider" | "video";
export type HeroLockAspectRatio = "viewport" | "16:9" | "21:9";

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
  description?: string;
  enabled: boolean;
  startAt: string | null;
  endAt: string | null;
}

export interface HeroStudioConfig {
  displayMode: HeroDisplayMode;
  autoplay: boolean;
  mutedByDefault: boolean;
  loop: boolean;
  disableVideoOnMobile: boolean;
  lockAspectRatio: HeroLockAspectRatio;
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
}

export type HomeSectionType =
  | "categories"
  | "continue_watching"
  | "recommended"
  | "carousel"
  | "spotlight"
  | "ad_row"
  | "community_highlights";

export type HomeSectionVariant = "landscape" | "portrait" | "featured-portrait";

export interface HomeSectionConfig {
  id: string;
  type: HomeSectionType;
  title: string;
  sourceType: string;
  variant: HomeSectionVariant;
  numbered: boolean;
  limit: number;
  enabled: boolean;
  order: number;
  adId: string | null;
}

export type ThemeBorderRadiusPreset = "sharp" | "cinematic" | "pill";
export type UiSkinMode = "classic" | "midnight_slate";
export type ThemeFontPreset = "be_vietnam" | "playfair" | "system";
export type ThemeCardStyle = "auto" | "portrait" | "landscape";
export type SeasonalEffectMode = "off" | "auto" | "spring" | "summer" | "fall" | "winter" | "rain" | "moonlight";
export type SeasonalIntensity = "low" | "medium" | "high";
export type SeasonalFrostLevel = "off" | "light" | "medium" | "heavy";
export type SpringEffectStyle = "blossom_mix" | "petals_only" | "full_blooms";
export type SummerSunLevel = "off" | "soft" | "warm" | "bright";
export type FallLeafStyle = "maple_mix" | "golden" | "crimson";
export type RainEffectStyle = "drizzle" | "steady" | "downpour";
export type RainThunderFrequency = "rare" | "medium" | "frequent";
export type SeasonalTargetArea = "home" | "search" | "tv" | "audio" | "watch_room";

export interface ThemeStylingConfig {
  defaultTheme: "dark" | "light";
  brandColor: string;
  lightBrandColor: string;
  borderRadiusPreset: ThemeBorderRadiusPreset;
  fontPreset: ThemeFontPreset;
  cardStyle: ThemeCardStyle;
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
  hideShortDramaLink?: boolean;
  footerQrEnabled?: boolean;
  footerSignalBadgeEnabled?: boolean;
  footerSignalUrl?: string;
}

export interface Top10PinItem {
  rank: number;
  provider: string;
  slug: string;
  enabled: boolean;
  customNote?: string;
  pinnedAt?: string;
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

export interface StudioRevision {
  versionId: string;
  versionNumber: number;
  actor: string;
  note: string;
  savedAt: string;
  config: StudioConfig;
}

export interface StudioBundle {
  draft: StudioConfig;
  published: StudioConfig;
  hasUnpublishedChanges: boolean;
  publishedVersion: number;
  revisions: StudioRevision[];
}

export interface MediaAssetItem {
  id: string;
  fileName: string;
  originalName: string;
  mediaKind: "image" | "video";
  mimeType: string;
  sizeBytes: number;
  trimmedPreview: boolean;
  publicUrl: string;
  folder?: string;
  relativePath?: string;
  uploadedBy: string;
  createdAt: string;
}

export type { AdPlacementType };

export type AdAnchorPosition =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left"
  | "center";

export type AdClosePosition = "top-right" | "top-left";

export interface AdItem
  extends Omit<
    RuntimeAdItem,
    | "placement"
    | "anchorPosition"
    | "offsetX"
    | "offsetY"
    | "zIndex"
    | "closePosition"
    | "includePaths"
    | "targetCountries"
    | "maxImpressionsPerHour"
    | "weight"
    | "midrollAtSeconds"
    | "midrollMode"
    | "midrollIntervalMinutes"
    | "midrollPercent"
    | "maxAdsPerEpisode"
  > {
  placement: AdPlacementType;
  anchorPosition?: AdAnchorPosition;
  offsetX?: number;
  offsetY?: number;
  zIndex?: number;
  closePosition?: AdClosePosition;
  includePaths?: string;
  targetCountries?: string;
  maxImpressionsPerHour?: number;
  weight?: number;
  midrollAtSeconds?: number;
  midrollMode?: "once" | "interval" | "percent";
  midrollIntervalMinutes?: number;
  midrollPercent?: number;
  maxAdsPerEpisode?: number;
}

export interface AdInputPayload {
  id?: string;
  title: string;
  placement: AdPlacementType;
  mediaType: AdMediaType;
  mediaUrl: string;
  mobileMediaUrl: string;
  targetUrl: string;
  htmlContent: string;
  vastUrl: string;
  animationPreset: AdAnimationPreset;
  deviceTarget: "all" | "desktop" | "mobile";
  scope: AdScope;
  isActive: boolean;
  priority: number;
  allowClose: boolean;
  openInNewTab: boolean;
  skipDelaySeconds: number;
  cooldownMinutes: number;
  startAt: string | null;
  endAt: string | null;
  excludePaths: string;
  includePaths: string;
  targetCountries: string;
  ctaText: string;
  badgeLabel: string;
  widthPx: number | null;
  heightPx: number | null;
  anchorPosition: AdAnchorPosition;
  offsetX: number;
  offsetY: number;
  zIndex: number;
  closePosition: AdClosePosition;
  maxImpressionsPerHour: number;
  weight: number;
  midrollAtSeconds: number;
  midrollMode: "once" | "interval" | "percent";
  midrollIntervalMinutes: number;
  midrollPercent: number;
  maxAdsPerEpisode: number;
}
