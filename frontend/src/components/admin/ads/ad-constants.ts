import type {
  AdAnchorPosition,
  AdClosePosition,
  AdInputPayload,
  AdItem,
  AdPlacementType,
} from "../shared/admin-types";

export type RoPhimPlacementKey =
  | "hero_native"
  | "topic_native"
  | "sponsor_row"
  | "card_corner"
  | "mid_leaderboard"
  | "mid_double"
  | "bottom_double"
  | "catfish_bottom";

export type AdPlacementPresetKey = AdPlacementType | RoPhimPlacementKey;

export interface PlacementPresetMeta {
  key: RoPhimPlacementKey;
  label: string;
  group: string;
  description: string;
  desktopWidthPx: number;
  desktopHeightPx: number;
  mobileWidthPx: number;
  mobileHeightPx: number;
  aspectLabel: string;
  tileCount?: number;
  sizeTag: string;
}

export interface QuickSizePreset {
  label: string;
  widthPx: number;
  heightPx: number;
  mobileWidthPx: number;
  mobileHeightPx: number;
}

export const QUICK_SIZE_PRESETS: QuickSizePreset[] = [
  { label: "1000×60", widthPx: 1000, heightPx: 60, mobileWidthPx: 360, mobileHeightPx: 54 },
  { label: "728×90", widthPx: 728, heightPx: 90, mobileWidthPx: 360, mobileHeightPx: 64 },
  { label: "300×150", widthPx: 300, heightPx: 150, mobileWidthPx: 300, mobileHeightPx: 150 },
  { label: "300×300", widthPx: 300, heightPx: 300, mobileWidthPx: 260, mobileHeightPx: 260 },
  { label: "2160×1050", widthPx: 2160, heightPx: 1050, mobileWidthPx: 390, mobileHeightPx: 210 },
];

export const ROPHIM_PLACEMENT_PRESETS: Record<RoPhimPlacementKey, PlacementPresetMeta> = {
  hero_native: {
    key: "hero_native",
    label: "Hero Native (Full Slide)",
    group: "RoPhim Presets",
    description: "Banner tài trợ toàn khung đầu trang giống slide phim nổi bật.",
    desktopWidthPx: 2160,
    desktopHeightPx: 1050,
    mobileWidthPx: 390,
    mobileHeightPx: 210,
    aspectLabel: "2160:1050",
    sizeTag: "2160×1050",
  },
  topic_native: {
    key: "topic_native",
    label: "Topic Native (Thẻ chủ đề)",
    group: "RoPhim Presets",
    description: "Thẻ tài trợ nhỏ hoà vào hàng chủ đề / thể loại.",
    desktopWidthPx: 300,
    desktopHeightPx: 150,
    mobileWidthPx: 300,
    mobileHeightPx: 150,
    aspectLabel: "2:1",
    sizeTag: "300×150",
  },
  sponsor_row: {
    key: "sponsor_row",
    label: "Hàng nhà tài trợ (5 ô vuông)",
    group: "RoPhim Presets",
    description: "Tối đa 5 ô vuông đối tác 108×108 xếp hàng ngang dưới mục chủ đề.",
    desktopWidthPx: 108,
    desktopHeightPx: 108,
    mobileWidthPx: 72,
    mobileHeightPx: 72,
    aspectLabel: "1:1",
    tileCount: 5,
    sizeTag: "5× 108×108",
  },
  card_corner: {
    key: "card_corner",
    label: "Huy hiệu góc Card phim",
    group: "RoPhim Presets",
    description: "Nhãn tài trợ nhỏ gọn 84×34 đặt ở góc thẻ poster phim.",
    desktopWidthPx: 84,
    desktopHeightPx: 34,
    mobileWidthPx: 72,
    mobileHeightPx: 28,
    aspectLabel: "84:34",
    sizeTag: "84×34",
  },
  mid_leaderboard: {
    key: "mid_leaderboard",
    label: "Mid Leaderboard (Giữa trang)",
    group: "RoPhim Presets",
    description: "Banner ngang mảnh 1000×60 nằm gọn giữa hai khối danh sách phim.",
    desktopWidthPx: 1000,
    desktopHeightPx: 60,
    mobileWidthPx: 360,
    mobileHeightPx: 54,
    aspectLabel: "1000:60",
    sizeTag: "1000×60",
  },
  mid_double: {
    key: "mid_double",
    label: "Mid Double (Cặp 728×90 giữa trang)",
    group: "RoPhim Presets",
    description: "Hai banner 728×90 song song trên desktop, tự xếp dọc trên tablet/mobile.",
    desktopWidthPx: 728,
    desktopHeightPx: 90,
    mobileWidthPx: 360,
    mobileHeightPx: 64,
    aspectLabel: "728:90",
    tileCount: 2,
    sizeTag: "2× 728×90",
  },
  bottom_double: {
    key: "bottom_double",
    label: "Bottom Double (Cặp 728×90 cuối trang)",
    group: "RoPhim Presets",
    description: "Hai banner 728×90 cuối trang chủ, tự xếp dọc không tràn ngang.",
    desktopWidthPx: 728,
    desktopHeightPx: 90,
    mobileWidthPx: 360,
    mobileHeightPx: 64,
    aspectLabel: "728:90",
    tileCount: 2,
    sizeTag: "2× 728×90",
  },
  catfish_bottom: {
    key: "catfish_bottom",
    label: "Catfish cố định đáy (728×90)",
    group: "Lớp phủ",
    description: "Thanh dính đáy có nút đóng × rõ ràng, ghi nhớ tắt trong phiên.",
    desktopWidthPx: 728,
    desktopHeightPx: 90,
    mobileWidthPx: 360,
    mobileHeightPx: 60,
    aspectLabel: "728:90",
    sizeTag: "728×90",
  },
};

export const ROPHIM_PLACEMENT_KEYS: readonly RoPhimPlacementKey[] = [
  "hero_native",
  "topic_native",
  "sponsor_row",
  "card_corner",
  "mid_leaderboard",
  "mid_double",
  "bottom_double",
  "catfish_bottom",
];

export function isRoPhimPlacement(val: string): val is RoPhimPlacementKey {
  return val in ROPHIM_PLACEMENT_PRESETS;
}

export function getPlacementPresetMeta(placement: string): PlacementPresetMeta | null {
  return isRoPhimPlacement(placement) ? ROPHIM_PLACEMENT_PRESETS[placement] : null;
}

export const PLACEMENT_OPTIONS: Array<{
  value: AdPlacementPresetKey;
  label: string;
  group: string;
  sizeTag?: string;
}> = [
  { value: "header_banner", label: "Banner đầu trang", group: "Trang chủ" },
  { value: "hero_native", label: "Hero Native (Full Slide)", group: "RoPhim Presets", sizeTag: "2160×1050" },
  { value: "topic_native", label: "Topic Native (Thẻ chủ đề)", group: "RoPhim Presets", sizeTag: "300×150" },
  { value: "sponsor_row", label: "Hàng nhà tài trợ (5 ô vuông)", group: "RoPhim Presets", sizeTag: "5× 108×108" },
  { value: "card_corner", label: "Huy hiệu góc Card phim", group: "RoPhim Presets", sizeTag: "84×34" },
  { value: "mid_leaderboard", label: "Mid Leaderboard (Giữa trang)", group: "RoPhim Presets", sizeTag: "1000×60" },
  { value: "mid_double", label: "Mid Double (Cặp giữa trang)", group: "RoPhim Presets", sizeTag: "2× 728×90" },
  { value: "bottom_double", label: "Bottom Double (Cặp cuối trang)", group: "RoPhim Presets", sizeTag: "2× 728×90" },
  { value: "sidebar_banner", label: "Banner cột phải (Xem phim)", group: "Trang xem" },
  { value: "watch_below_player", label: "Banner dưới Player", group: "Trang xem" },
  { value: "inline_section", label: "Hàng xen kẽ trang chủ (ad_row)", group: "Trang chủ" },
  { value: "catfish_bottom", label: "Catfish cố định đáy", group: "Lớp phủ", sizeTag: "728×90" },
  { value: "floating_corner", label: "Góc nổi (Floating)", group: "Lớp phủ" },
  { value: "popup_overlay", label: "Popup giữa màn hình", group: "Lớp phủ" },
  { value: "interstitial", label: "Chuyển trang toàn màn hình", group: "Lớp phủ" },
  { value: "skin_takeover", label: "Phủ nền hai bên (Skin Takeover)", group: "Lớp phủ" },
  { value: "player_preroll", label: "Video Pre-roll / VAST", group: "Trình phát" },
  { value: "player_midroll", label: "Video Mid-roll (giữa phim)", group: "Trình phát" },
  { value: "player_postroll", label: "Video Post-roll (hết tập)", group: "Trình phát" },
  { value: "player_overlay", label: "Banner góc trong Player (Overlay)", group: "Trình phát" },
  { value: "player_pause", label: "Banner khi Tạm dừng (Pause)", group: "Trình phát" },
  { value: "popunder", label: "Popunder click", group: "Trình phát" },
  { value: "short_preroll", label: "Đầu phim / Pre-roll Phim Ngắn (9:16)", group: "Phim Ngắn (9:16)" },
  { value: "short_feed_ad", label: "Xen giữa các tập kiểu TikTok (Feed Card)", group: "Phim Ngắn (9:16)" },
  { value: "short_midroll", label: "Giữa tập Phim Ngắn (Mid-roll)", group: "Phim Ngắn (9:16)" },
  { value: "short_popup", label: "Popup giữa khung Phim Ngắn", group: "Phim Ngắn (9:16)" },
  { value: "short_pause", label: "Banner khi Tạm dừng Phim Ngắn", group: "Phim Ngắn (9:16)" },
  { value: "short_overlay", label: "Thẻ tài trợ nổi trong khung 9:16", group: "Phim Ngắn (9:16)" },
];

export const PLACEMENT_LABEL_MAP = new Map<string, string>(
  PLACEMENT_OPTIONS.map((o) => [o.value, o.label]),
);

export const ANCHOR_OPTIONS: Array<{ value: AdAnchorPosition; label: string }> = [
  { value: "bottom-right", label: "Dưới phải" },
  { value: "bottom-left", label: "Dưới trái" },
  { value: "top-right", label: "Trên phải" },
  { value: "top-left", label: "Trên trái" },
  { value: "center", label: "Chính giữa" },
];

export const CLOSE_POS_OPTIONS: Array<{ value: AdClosePosition; label: string }> = [
  { value: "top-right", label: "Góc trên phải" },
  { value: "top-left", label: "Góc trên trái" },
];

export const EMPTY_AD_INPUT: AdInputPayload = {
  title: "",
  placement: "header_banner",
  mediaType: "image",
  mediaUrl: "",
  mobileMediaUrl: "",
  targetUrl: "",
  htmlContent: "",
  vastUrl: "",
  animationPreset: "none",
  deviceTarget: "all",
  scope: "all",
  isActive: true,
  priority: 60,
  allowClose: true,
  openInNewTab: true,
  skipDelaySeconds: 5,
  cooldownMinutes: 0,
  startAt: null,
  endAt: null,
  excludePaths: "/admin,/cms",
  includePaths: "",
  targetCountries: "",
  ctaText: "Xem ngay",
  badgeLabel: "Tài trợ",
  widthPx: null,
  heightPx: null,
  anchorPosition: "bottom-right",
  offsetX: 12,
  offsetY: 12,
  zIndex: 40,
  closePosition: "top-right",
  maxImpressionsPerHour: 0,
  weight: 50,
  midrollAtSeconds: 0,
  midrollMode: "once",
  midrollIntervalMinutes: 0,
  midrollPercent: 0,
  maxAdsPerEpisode: 3,
};

/** Nhan tom tat cach chen Mid-roll hien trong danh sach chien dich. */
export function midrollSummary(ad: AdItem): string {
  const cap = ad.maxAdsPerEpisode && ad.maxAdsPerEpisode > 0 ? ` (tối đa ${ad.maxAdsPerEpisode}/tập)` : "";
  if (ad.midrollMode === "interval") {
    return `Lặp mỗi ${Math.max(1, ad.midrollIntervalMinutes ?? 0)} phút${cap}`;
  }
  if (ad.midrollMode === "percent") {
    return `Chèn ở ${ad.midrollPercent ?? 0}% tập${cap}`;
  }
  return `Chèn ở ${ad.midrollAtSeconds ?? 0}s`;
}

/** Nhan tom tat tan suat chen quang cao giua cac tap Phim Ngan (short_feed_ad). */
export function shortFeedCadenceLabel(ad: AdItem): string {
  const cadence = Math.max(1, ad.midrollAtSeconds && ad.midrollAtSeconds > 0 ? ad.midrollAtSeconds : 3);
  const cap = ad.maxAdsPerEpisode && ad.maxAdsPerEpisode > 0 ? ` · tối đa ${ad.maxAdsPerEpisode}/phim` : "";
  return `Mỗi ${cadence} tập${cap}`;
}

export function adItemToInput(ad: AdItem): AdInputPayload {
  return {
    ...EMPTY_AD_INPUT,
    ...ad,
    scope: ad.scope ?? "all",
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
    midrollMode: ad.midrollMode ?? "once",
    midrollIntervalMinutes: ad.midrollIntervalMinutes ?? 0,
    midrollPercent: ad.midrollPercent ?? 0,
    maxAdsPerEpisode: ad.maxAdsPerEpisode ?? 0,
  };
}

export function applyUtmParams(
  rawUrl: string,
  utm: { source: string; medium: string; campaign: string },
): string {
  const base = rawUrl.trim();
  if (!base) return "";
  try {
    const isRelative = base.startsWith("/");
    const parsed = new URL(base, "https://vuaphim.local");
    if (utm.source.trim()) parsed.searchParams.set("utm_source", utm.source.trim());
    if (utm.medium.trim()) parsed.searchParams.set("utm_medium", utm.medium.trim());
    if (utm.campaign.trim()) parsed.searchParams.set("utm_campaign", utm.campaign.trim());
    return isRelative ? `${parsed.pathname}${parsed.search}${parsed.hash}` : parsed.toString();
  } catch {
    return base;
  }
}

export function scheduleStatusOf(ad: AdItem): { label: string; tone: "ok" | "warn" | "muted" } {
  const now = Date.now();
  const startMs = ad.startAt ? Date.parse(ad.startAt) : NaN;
  const endMs = ad.endAt ? Date.parse(ad.endAt) : NaN;
  if (!Number.isNaN(startMs) && now < startMs) return { label: "Sắp chạy", tone: "warn" };
  if (!Number.isNaN(endMs) && now > endMs) return { label: "Đã hết hạn", tone: "muted" };
  if (ad.startAt || ad.endAt) return { label: "Đang theo lịch", tone: "ok" };
  return { label: "Luôn chạy", tone: "ok" };
}
