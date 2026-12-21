// Giu lai type/helper cau hinh theme de khong lam gay cac module admin/runtime khac.
export type PreviewMobilePopupMode = "tap" | "longpress" | "off";

export interface PreviewThemeExtras {
  previewDesktopEnabled?: boolean;
  previewMobileEnabled?: boolean;
  previewMobilePopupMode?: PreviewMobilePopupMode;
  previewTvEnabled?: boolean;
  previewAutoplayTrailer?: boolean;
  previewProgressBar?: boolean;
  previewHoverDelayMs?: number;
  previewLongPressMs?: number;
}

export interface ThemePreviewSettings {
  enableHoverPreview: boolean;
  previewDesktopEnabled: boolean;
  previewMobileEnabled: boolean;
  previewMobilePopupMode: PreviewMobilePopupMode;
  previewTvEnabled: boolean;
  previewAutoplayTrailer: boolean;
  previewProgressBar: boolean;
  previewHoverDelayMs: number;
  previewLongPressMs: number;
}

export const DEFAULT_THEME_PREVIEW_SETTINGS: ThemePreviewSettings = {
  enableHoverPreview: true,
  previewDesktopEnabled: true,
  previewMobileEnabled: true,
  previewMobilePopupMode: "longpress",
  previewTvEnabled: true,
  previewAutoplayTrailer: true,
  previewProgressBar: true,
  previewHoverDelayMs: 300,
  previewLongPressMs: 220,
};

function clampPreviewMs(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.round(Math.min(max, Math.max(min, value)));
}

/** Chuan hoa cau hinh Movie Card Preview tu ThemeStylingConfig voi gia tri mac dinh an toan. */
export function resolveThemePreviewSettings(
  raw?: (Partial<ThemePreviewSettings> & { enableHoverPreview?: boolean }) | null,
): ThemePreviewSettings {
  const rawMode = raw?.previewMobilePopupMode;
  const previewMobilePopupMode: PreviewMobilePopupMode =
    rawMode === "tap" || rawMode === "longpress" || rawMode === "off"
      ? rawMode
      : raw?.previewMobileEnabled === false
        ? "off"
        : DEFAULT_THEME_PREVIEW_SETTINGS.previewMobilePopupMode;

  const previewMobileEnabled =
    previewMobilePopupMode === "off"
      ? false
      : typeof raw?.previewMobileEnabled === "boolean"
        ? raw.previewMobileEnabled
        : true;

  return {
    enableHoverPreview: raw?.enableHoverPreview ?? DEFAULT_THEME_PREVIEW_SETTINGS.enableHoverPreview,
    previewDesktopEnabled:
      typeof raw?.previewDesktopEnabled === "boolean"
        ? raw.previewDesktopEnabled
        : DEFAULT_THEME_PREVIEW_SETTINGS.previewDesktopEnabled,
    previewMobileEnabled,
    previewMobilePopupMode,
    previewTvEnabled:
      typeof raw?.previewTvEnabled === "boolean"
        ? raw.previewTvEnabled
        : DEFAULT_THEME_PREVIEW_SETTINGS.previewTvEnabled,
    previewAutoplayTrailer:
      typeof raw?.previewAutoplayTrailer === "boolean"
        ? raw.previewAutoplayTrailer
        : DEFAULT_THEME_PREVIEW_SETTINGS.previewAutoplayTrailer,
    previewProgressBar:
      typeof raw?.previewProgressBar === "boolean"
        ? raw.previewProgressBar
        : DEFAULT_THEME_PREVIEW_SETTINGS.previewProgressBar,
    previewHoverDelayMs: clampPreviewMs(
      raw?.previewHoverDelayMs,
      150,
      2000,
      DEFAULT_THEME_PREVIEW_SETTINGS.previewHoverDelayMs,
    ),
    previewLongPressMs: clampPreviewMs(
      raw?.previewLongPressMs,
      200,
      1200,
      DEFAULT_THEME_PREVIEW_SETTINGS.previewLongPressMs,
    ),
  };
}

const HLS_URL_RE = /\.m3u8(?:$|\?|#)/i;

export type ClassifiedPreviewVideo =
  | { kind: "hls"; src: string }
  | { kind: "mp4"; src: string };

/** Phan loai URL video xem truoc (HLS .m3u8, MP4/WebM) va chan protocol khong an toan. */
export function classifyPreviewVideoUrl(
  rawUrl: string | null | undefined,
): ClassifiedPreviewVideo | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;

  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
    try {
      const parsed = new URL(trimmed, "https://local.invalid");
      if (parsed.origin !== "https://local.invalid") return null;
      const safePath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return parsed.pathname === "/api/stream/clean-m3u8" || HLS_URL_RE.test(parsed.pathname)
        ? { kind: "hls", src: safePath }
        : { kind: "mp4", src: safePath };
    } catch {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (/(?:^|\.)(?:youtube\.com|youtu\.be|youtube-nocookie\.com)$/i.test(parsed.hostname)) {
    return null;
  }

  if (HLS_URL_RE.test(parsed.pathname) || HLS_URL_RE.test(parsed.href)) {
    return { kind: "hls", src: parsed.href };
  }

  return { kind: "mp4", src: parsed.href };
}
