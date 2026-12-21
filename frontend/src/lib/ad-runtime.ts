export type AdPlacementType =
  | "header_banner"
  | "sidebar_banner"
  | "watch_below_player"
  | "catfish_bottom"
  | "floating_corner"
  | "popup_overlay"
  | "player_preroll"
  | "popunder"
  | "interstitial"
  | "skin_takeover"
  | "inline_section"
  | "player_midroll"
  | "player_postroll"
  | "player_overlay"
  | "player_pause"
  | "short_preroll"
  | "short_feed_ad"
  | "short_midroll"
  | "short_popup"
  | "short_pause"
  | "short_overlay"
  | "hero_native"
  | "topic_native"
  | "sponsor_row"
  | "card_corner"
  | "mid_leaderboard"
  | "mid_double"
  | "bottom_double";

export type AdMediaType =
  | "image"
  | "animated_image"
  | "video"
  | "vast_xml"
  | "custom_html"
  | "iframe";

export type AdAnimationPreset =
  | "none"
  | "glow_pulse"
  | "shimmer"
  | "shake"
  | "hover_zoom"
  | "neon_flash"
  | "urgent_blink"
  | "pulse_scale";

export function adAnimationClass(preset?: AdAnimationPreset | string | null): string {
  switch (preset) {
    case "glow_pulse":
      return "ad-glow-pulse";
    case "shimmer":
      return "ad-shimmer";
    case "shake":
      return "ad-shake";
    case "hover_zoom":
      return "ad-hover-zoom";
    case "neon_flash":
      return "ad-neon-flash";
    case "urgent_blink":
      return "ad-urgent-blink";
    case "pulse_scale":
      return "ad-pulse-scale";
    default:
      return "";
  }
}

export type AdAnchorPosition =
  | "bottom-right"
  | "bottom-left"
  | "top-right"
  | "top-left"
  | "center";

export type AdClosePosition = "top-right" | "top-left";
export type AdScope = "all" | "main" | "adult";

export interface AdItem {
  id: string;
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
  scope?: AdScope;
  isActive: boolean;
  priority: number;
  allowClose: boolean;
  openInNewTab: boolean;
  skipDelaySeconds: number;
  cooldownMinutes: number;
  startAt: string | null;
  endAt: string | null;
  excludePaths: string;
  ctaText: string;
  badgeLabel: string;
  widthPx: number | null;
  heightPx: number | null;
  impressions: number;
  clicks: number;
  createdAt: string;
  anchorPosition?: AdAnchorPosition;
  offsetX?: number;
  offsetY?: number;
  zIndex?: number | null;
  closePosition?: AdClosePosition;
  includePaths?: string;
  targetCountries?: string;
  maxImpressionsPerHour?: number | null;
  weight?: number;
  midrollAtSeconds?: number | null;
  midrollMode?: "once" | "interval" | "percent";
  midrollIntervalMinutes?: number | null;
  midrollPercent?: number | null;
  maxAdsPerEpisode?: number | null;
}

export interface SiteConfig {
  siteName: string;
  siteSlogan: string;
  logoUrl: string;
  faviconUrl: string;
  headerAnnouncementEnabled: boolean;
  headerAnnouncementText: string;
  headerAnnouncementLink: string;
  playerNoticeText: string;
  footerText: string;
  footerBadgeEnabled?: boolean;
  footerBadgeText?: string;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  defaultTheme: "dark" | "light";
  brandColor: string;
  defaultBrowseProvider?: string;
}

export interface AdsConfig {
  masterEnabled: boolean;
  hideForVip: boolean;
  prerollEnabled: boolean;
  popunderEnabled: boolean;
  popunderCooldownSec: number;
}

export type MovieViewAspect = "auto" | "vertical" | "landscape";

export interface MovieOverride {
  key: string;
  provider: string;
  slug: string;
  hidden: boolean;
  featured: boolean;
  badge: string;
  customTitle: string;
  customPoster: string;
  notice: string;
  tmdbId?: string;
  tmdbType?: string;
  customTitleLogo?: string;
  titleLogoMode?: "auto" | "custom" | "none";
  playerOverlayMode?: "inherit" | "show" | "hide";
  customBackupUrl?: string;
  viewAspect?: MovieViewAspect;
}

export interface SystemNotice {
  id: string;
  title: string;
  message: string;
  target: string;
  createdAt: string;
}

export interface PlayerInfraConfig {
  defaultPlaybackRate: number;
  defaultSeekStepSec: number;
  autoNextEpisode: boolean;
  autoSkipIntroSeconds: number;
  showQualityBadge: boolean;
  enableAudioBoost: boolean;
  preferredQuality: string;
  showTitleLogoOverlay?: boolean;
  titleOverlayIntroSeconds?: number;
  webIntroEnabled: boolean;
  webIntroUrl: string;
  webIntroMobileUrl: string;
  webIntroSkipAfterSec: number;
}

export interface ServerNodeConfig {
  code: string;
  label: string;
  enabled: boolean;
  priority: number;
  weight: number;
  region: string;
  backupCode: string;
  healthStatus: string;
  lastLatencyMs: number;
}

const LEGACY_SOURCE_TEXT_RE = /đa nguồn|nguồn công khai/i;

export function cleanSiteText(
  raw: string | undefined | null,
  fallback: string,
): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || LEGACY_SOURCE_TEXT_RE.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

export const DEFAULT_SITE: SiteConfig = {
  siteName: "VuaPhim",
  siteSlogan: "Đang mở phim...",
  logoUrl: "",
  faviconUrl: "",
  headerAnnouncementEnabled: false,
  headerAnnouncementText: "",
  headerAnnouncementLink: "",
  playerNoticeText: "",
  footerText: "VuaPhim — Xem phim điện ảnh trực tuyến chất lượng cao.",
  footerBadgeEnabled: true,
  footerBadgeText: "Tôi yêu Việt Nam",
  maintenanceMode: false,
  maintenanceMessage: "Hệ thống đang bảo trì nâng cấp, vui lòng quay lại sau ít phút.",
  defaultTheme: "dark",
  brandColor: "#c9a45c",
  defaultBrowseProvider: "meophim.com",
};

export const DEFAULT_ADS_CONFIG: AdsConfig = {
  masterEnabled: true,
  hideForVip: true,
  prerollEnabled: true,
  popunderEnabled: false,
  popunderCooldownSec: 90,
};

export const DEFAULT_PLAYER_CONFIG: PlayerInfraConfig = {
  defaultPlaybackRate: 1,
  defaultSeekStepSec: 10,
  autoNextEpisode: true,
  autoSkipIntroSeconds: 0,
  showQualityBadge: true,
  enableAudioBoost: true,
  preferredQuality: "auto",
  showTitleLogoOverlay: true,
  titleOverlayIntroSeconds: 5,
  webIntroEnabled: false,
  webIntroUrl: "",
  webIntroMobileUrl: "",
  webIntroSkipAfterSec: 5,
};

export function normalizePlayerConfig(raw: unknown): PlayerInfraConfig {
  if (!raw || typeof raw !== "object") return DEFAULT_PLAYER_CONFIG;
  const obj = raw as Record<string, unknown>;
  return {
    defaultPlaybackRate:
      typeof obj.defaultPlaybackRate === "number" &&
      Number.isFinite(obj.defaultPlaybackRate) &&
      obj.defaultPlaybackRate > 0
        ? obj.defaultPlaybackRate
        : DEFAULT_PLAYER_CONFIG.defaultPlaybackRate,
    defaultSeekStepSec:
      typeof obj.defaultSeekStepSec === "number" &&
      Number.isFinite(obj.defaultSeekStepSec) &&
      obj.defaultSeekStepSec > 0
        ? obj.defaultSeekStepSec
        : DEFAULT_PLAYER_CONFIG.defaultSeekStepSec,
    autoNextEpisode:
      typeof obj.autoNextEpisode === "boolean"
        ? obj.autoNextEpisode
        : DEFAULT_PLAYER_CONFIG.autoNextEpisode,
    autoSkipIntroSeconds:
      typeof obj.autoSkipIntroSeconds === "number" &&
      Number.isFinite(obj.autoSkipIntroSeconds) &&
      obj.autoSkipIntroSeconds >= 0
        ? obj.autoSkipIntroSeconds
        : DEFAULT_PLAYER_CONFIG.autoSkipIntroSeconds,
    showQualityBadge:
      typeof obj.showQualityBadge === "boolean"
        ? obj.showQualityBadge
        : DEFAULT_PLAYER_CONFIG.showQualityBadge,
    enableAudioBoost:
      typeof obj.enableAudioBoost === "boolean"
        ? obj.enableAudioBoost
        : DEFAULT_PLAYER_CONFIG.enableAudioBoost,
    preferredQuality:
      typeof obj.preferredQuality === "string" && obj.preferredQuality.trim()
        ? obj.preferredQuality.trim()
        : DEFAULT_PLAYER_CONFIG.preferredQuality,
    showTitleLogoOverlay:
      typeof obj.showTitleLogoOverlay === "boolean"
        ? obj.showTitleLogoOverlay
        : DEFAULT_PLAYER_CONFIG.showTitleLogoOverlay,
    titleOverlayIntroSeconds:
      typeof obj.titleOverlayIntroSeconds === "number" &&
      Number.isFinite(obj.titleOverlayIntroSeconds) &&
      obj.titleOverlayIntroSeconds >= 0
        ? Math.min(15, Math.round(obj.titleOverlayIntroSeconds))
        : DEFAULT_PLAYER_CONFIG.titleOverlayIntroSeconds,
    webIntroEnabled: Boolean(obj.webIntroEnabled),
    webIntroUrl:
      typeof obj.webIntroUrl === "string"
        ? obj.webIntroUrl.trim()
        : DEFAULT_PLAYER_CONFIG.webIntroUrl,
    webIntroMobileUrl:
      typeof obj.webIntroMobileUrl === "string"
        ? obj.webIntroMobileUrl.trim()
        : DEFAULT_PLAYER_CONFIG.webIntroMobileUrl,
    webIntroSkipAfterSec:
      typeof obj.webIntroSkipAfterSec === "number" &&
      Number.isFinite(obj.webIntroSkipAfterSec) &&
      obj.webIntroSkipAfterSec >= 0
        ? Math.min(30, Math.round(obj.webIntroSkipAfterSec))
        : DEFAULT_PLAYER_CONFIG.webIntroSkipAfterSec,
  };
}

export function normalizeServerNodes(raw: unknown): ServerNodeConfig[] {
  if (!Array.isArray(raw)) return [];
  const nodes: ServerNodeConfig[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const code = typeof obj.code === "string" ? obj.code.trim() : "";
    if (!code) continue;
    nodes.push({
      code,
      label: typeof obj.label === "string" && obj.label.trim() ? obj.label.trim() : code,
      enabled: typeof obj.enabled === "boolean" ? obj.enabled : true,
      priority: typeof obj.priority === "number" && Number.isFinite(obj.priority) ? obj.priority : 0,
      weight: typeof obj.weight === "number" && Number.isFinite(obj.weight) ? obj.weight : 1,
      region: typeof obj.region === "string" ? obj.region.trim() : "",
      backupCode: typeof obj.backupCode === "string" ? obj.backupCode.trim() : "",
      healthStatus: typeof obj.healthStatus === "string" ? obj.healthStatus.trim() : "unknown",
      lastLatencyMs:
        typeof obj.lastLatencyMs === "number" && Number.isFinite(obj.lastLatencyMs)
          ? obj.lastLatencyMs
          : 0,
    });
  }
  return nodes;
}

const COOLDOWN_PREFIX = "rapphim.ad.cool.";
const HOURLY_IMP_PREFIX = "rapphim.ad.imp.";
const ONE_HOUR_MS = 3_600_000;

export function isAdCooldownActive(adId: string, cooldownMinutes: number): boolean {
  if (cooldownMinutes <= 0) return false;
  try {
    const raw = sessionStorage.getItem(`${COOLDOWN_PREFIX}${adId}`);
    if (!raw) return false;
    const closedAt = Number(raw);
    return Number.isFinite(closedAt) && Date.now() - closedAt < cooldownMinutes * 60_000;
  } catch {
    return false;
  }
}

export function setAdCooldownStamp(adId: string, cooldownMinutes: number): void {
  if (cooldownMinutes <= 0) return;
  try {
    sessionStorage.setItem(`${COOLDOWN_PREFIX}${adId}`, String(Date.now()));
  } catch {
    // Bo qua neu sessionStorage bi chan.
  }
}

export function readHourlyTimestamps(adId: string, nowMs: number): number[] {
  try {
    const raw = localStorage.getItem(`${HOURLY_IMP_PREFIX}${adId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (ts): ts is number => typeof ts === "number" && Number.isFinite(ts) && nowMs - ts < ONE_HOUR_MS,
    );
  } catch {
    return [];
  }
}

export function recordHourlyImpression(adId: string, nowMs: number): void {
  try {
    const recent = readHourlyTimestamps(adId, nowMs);
    recent.push(nowMs);
    localStorage.setItem(`${HOURLY_IMP_PREFIX}${adId}`, JSON.stringify(recent.slice(-50)));
  } catch {
    // Bo qua neu localStorage bi chan.
  }
}

export function matchesIncludePaths(currentPath: string, includePaths?: string): boolean {
  if (!includePaths || !includePaths.trim()) return true;
  const rules = includePaths
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);
  if (rules.length === 0) return true;
  return rules.some((rule) => {
    if (rule === "*") return true;
    if (rule === "/") return currentPath === "/";
    const prefix = rule.endsWith("*") ? rule.slice(0, -1) : rule;
    return currentPath.startsWith(prefix);
  });
}

export function isWatchRoomPath(currentPath: string): boolean {
  return (
    currentPath === "/xem-chung" ||
    currentPath.startsWith("/xem-chung/") ||
    currentPath === "/phim18/xem-chung" ||
    currentPath.startsWith("/phim18/xem-chung/")
  );
}

export function matchesAdScope(
  adScope: AdScope | string | undefined,
  currentPath: string,
): boolean {
  if (isWatchRoomPath(currentPath)) return false;
  const normalized = (adScope ?? "all").trim().toLowerCase();
  const isAdultSurface = currentPath === "/phim18" || currentPath.startsWith("/phim18/");
  if (normalized === "adult") return isAdultSurface;
  if (normalized === "main") return !isAdultSurface;
  return true;
}

function seededUnit(seed: number, id: string): number {
  let hash = Math.floor(seed * 1_000_000_007) | 0;
  for (let i = 0; i < id.length; i += 1) {
    hash = Math.imul(hash ^ id.charCodeAt(i), 0x45d9f3b);
    hash ^= hash >>> 16;
  }
  const unit = (hash >>> 0) / 4_294_967_296;
  return Math.max(1e-6, unit);
}

/** Sap xep quang cao theo do uu tien va chon ngau nhien co trong so (Efraimidis-Spirakis). */
export function sortWeightedAds(ads: AdItem[], seed: number): AdItem[] {
  if (ads.length <= 1) return ads;
  return [...ads].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const wa = Math.max(1, a.weight ?? 1);
    const wb = Math.max(1, b.weight ?? 1);
    const sa = Math.pow(seededUnit(seed, a.id), 1 / wa);
    const sb = Math.pow(seededUnit(seed, b.id), 1 / wb);
    return sb - sa;
  });
}
