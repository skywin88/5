import type { CSSProperties } from "react";

import type { FrameCropConfig, HeroStudioConfig } from "@/lib/studio-types";

export const DEFAULT_FRAME_CROP: FrameCropConfig = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  radius: 0,
};

function clampFinite(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/** Gioi han thong so cat vien (0..40%) va bo goc (0..64px) cho khung Hero. */
export function clampFrameCrop(raw?: Partial<FrameCropConfig> | null): FrameCropConfig {
  if (!raw) return { ...DEFAULT_FRAME_CROP };
  return {
    top: clampFinite(raw.top, 0, 40, 0),
    right: clampFinite(raw.right, 0, 40, 0),
    bottom: clampFinite(raw.bottom, 0, 40, 0),
    left: clampFinite(raw.left, 0, 40, 0),
    radius: clampFinite(raw.radius, 0, 64, 0),
  };
}

const FEATHER_MASK_COMPOSITE: Pick<
  CSSProperties,
  "maskComposite" | "WebkitMaskComposite"
> = {
  maskComposite: "intersect",
  WebkitMaskComposite: "source-in",
};

function axisGradient(
  direction: "to right" | "to bottom",
  startTrim: number,
  endTrim: number,
  featherStart: number,
  featherEnd: number,
): string | null {
  if (featherStart <= 0 && featherEnd <= 0 && startTrim <= 0 && endTrim <= 0) {
    return null;
  }
  const stops: string[] = [];
  if (startTrim > 0) {
    stops.push("transparent 0%", `transparent ${startTrim}%`);
  } else if (featherStart > 0) {
    stops.push("transparent 0%");
  } else {
    stops.push("#000 0%");
  }

  const opaqueStart = Math.min(48, startTrim + featherStart);
  const opaqueEnd = Math.max(52, 100 - endTrim - featherEnd);
  if (opaqueStart > startTrim) {
    stops.push(`#000 ${opaqueStart}%`);
  }
  if (opaqueEnd > opaqueStart) {
    stops.push(`#000 ${opaqueEnd}%`);
  }

  if (endTrim > 0) {
    stops.push(`transparent ${100 - endTrim}%`, "transparent 100%");
  } else if (featherEnd > 0) {
    stops.push("transparent 100%");
  } else {
    stops.push("#000 100%");
  }

  return `linear-gradient(${direction}, ${stops.join(", ")})`;
}

/** Tao style clip-path, border-radius va mask lam mem vien cat cho khung Hero. */
export function buildFrameClipStyle(
  crop?: FrameCropConfig | null,
  opts?: { landscapeBottomFade?: boolean },
): CSSProperties | undefined {
  const safe = clampFrameCrop(crop);
  const { top, right, bottom, left, radius } = safe;
  const hasInset = top > 0 || right > 0 || bottom > 0 || left > 0;
  const landscapeBottom = Boolean(opts?.landscapeBottomFade);

  if (!hasInset && radius === 0 && !landscapeBottom) {
    return undefined;
  }

  const hMask = axisGradient(
    "to right",
    left,
    right,
    left > 0 ? 8 : 0,
    right > 0 ? 8 : 0,
  );
  const bottomFeather = bottom > 0 ? (landscapeBottom ? 12 : 8) : landscapeBottom ? 20 : 0;
  const vMask = axisGradient(
    "to bottom",
    top,
    bottom,
    top > 0 ? 8 : 0,
    bottomFeather,
  );
  const layers = [hMask, vMask].filter((v): v is string => Boolean(v));
  const maskValue = layers.length > 0 ? layers.join(", ") : undefined;

  return {
    ...(hasInset || radius > 0
      ? { clipPath: `inset(${top}% ${right}% ${bottom}% ${left}% round ${radius}px)` }
      : {}),
    ...(radius > 0 ? { borderRadius: `${radius}px` } : {}),
    ...(maskValue
      ? {
          maskImage: maskValue,
          WebkitMaskImage: maskValue,
          ...(layers.length > 1 ? FEATHER_MASK_COMPOSITE : {}),
        }
      : {}),
  };
}

/** Tao style thu phong theo diem neo; neu scale < 100% thi tu dong lam mem 4 mep de khong lo duong cat. */
export function buildFocalScaleStyle(
  focalX: number,
  focalY: number,
  scale: number,
  featherScaledDown = true,
): CSSProperties | undefined {
  const fx = clampFinite(focalX, 0, 100, 50);
  const fy = clampFinite(focalY, 0, 100, 50);
  const clampedScale =
    typeof scale === "number" && Number.isFinite(scale) && scale !== 0
      ? Math.min(220, Math.max(40, scale))
      : 100;
  const factor = clampedScale / 100;
  if (factor === 1) return undefined;
  const featherMask =
    featherScaledDown && factor < 1
      ? {
          maskImage:
            "linear-gradient(to right, transparent 0%, #000 7%, #000 93%, transparent 100%), linear-gradient(to bottom, transparent 0%, #000 7%, #000 93%, transparent 100%)",
          WebkitMaskImage:
            "linear-gradient(to right, transparent 0%, #000 7%, #000 93%, transparent 100%), linear-gradient(to bottom, transparent 0%, #000 7%, #000 93%, transparent 100%)",
          ...FEATHER_MASK_COMPOSITE,
        }
      : undefined;
  return {
    transform: `scale(${factor})`,
    transformOrigin: `${fx}% ${fy}%`,
    ...(featherMask ?? {}),
  };
}

/** Quy doi thanh truot 0..100% thanh chieu cao fade day thuc te 4..100% de chi giu mep chong cat 4% khi keo ve 0%. */
export function resolveEffectiveFadeHeightPct(rawPct: number): number {
  const clamped = clampFinite(rawPct, 0, 100, 0);
  return Math.round((4 + (clamped / 100) * 96) * 10) / 10;
}

/** Tao chuoi CSS background ghep lop fade Admin va lop hoa mep day (5-stop muot + san chong cat 0..4% + seam mem cho Mobile tach khung). */
export function buildHeroBottomFadeBackground(opts: {
  baseColor: string;
  scrimAlpha: number;
  fadeHeightPct: number;
  hasMobileImageSplit: boolean;
  isMidnightSkin?: boolean;
  seamAlpha?: number;
  seamHeightPct?: number;
}): string {
  const { baseColor, scrimAlpha, fadeHeightPct, hasMobileImageSplit } = opts;
  const alpha = clampFinite(scrimAlpha, 0, 1, 0);
  const heightPct = clampFinite(fadeHeightPct, 4, 100, 4);
  const pct = (mult: number) => `${Math.round(alpha * mult * 1000) / 10}%`;
  const seamAlpha = clampFinite(opts.seamAlpha, 0, 1, 0.88);
  const seamHeightPct = clampFinite(opts.seamHeightPct, 4, 40, 28);
  const seamPct = (mult: number) => `${Math.round(seamAlpha * mult * 1000) / 10}%`;

  const protectiveFloorLayer = `linear-gradient(0deg, ${baseColor} 0%, color-mix(in srgb, ${baseColor} 78%, transparent) 1.4%, color-mix(in srgb, ${baseColor} 32%, transparent) 2.8%, transparent 4%)`;

  /* Dong bo cung duong cong mu 5 diem muot cho ca PC va Mobile tach khung. */
  const adminFadeLayer = `linear-gradient(0deg, color-mix(in srgb, ${baseColor} ${pct(1)}, transparent) 0%, color-mix(in srgb, ${baseColor} ${pct(0.94)}, transparent) ${(heightPct * 0.16).toFixed(1)}%, color-mix(in srgb, ${baseColor} ${pct(0.64)}, transparent) ${(heightPct * 0.44).toFixed(1)}%, color-mix(in srgb, ${baseColor} ${pct(0.24)}, transparent) ${(heightPct * 0.74).toFixed(1)}%, transparent ${heightPct}%)`;

  if (hasMobileImageSplit) {
    const mobileSeamLayer = `linear-gradient(0deg, color-mix(in srgb, ${baseColor} ${seamPct(1)}, transparent) 0%, color-mix(in srgb, ${baseColor} ${seamPct(0.84)}, transparent) ${(seamHeightPct * 0.25).toFixed(1)}%, color-mix(in srgb, ${baseColor} ${seamPct(0.48)}, transparent) ${(seamHeightPct * 0.58).toFixed(1)}%, color-mix(in srgb, ${baseColor} ${seamPct(0.18)}, transparent) ${(seamHeightPct * 0.82).toFixed(1)}%, transparent ${seamHeightPct}%)`;
    return `${adminFadeLayer}, ${mobileSeamLayer}, ${protectiveFloorLayer}`;
  }

  return `${adminFadeLayer}, ${protectiveFloorLayer}`;
}

export interface HeroOverlayMetrics {
  overlayOpacityPct: number;
  fadeHeightPct: number;
  scrimOpacityPct: number;
  veilOpacityPct: number;
  mobileSeamFadeOpacityPct: number;
  mobileSeamFadeHeightPct: number;
}

/** Tinh do phu fade day, chieu cao fade (san >= 4%) va do duc lop suong mo anh/vien tach biet Anh vs Video, PC vs Mobile. */
export function resolveHeroOverlayMetrics(
  hero: Partial<HeroStudioConfig> | undefined | null,
  opts: { isVideo: boolean; isMobile: boolean },
): HeroOverlayMetrics {
  const { isVideo, isMobile } = opts;
  const mobileSeamFadeOpacityPct = clampFinite(hero?.mobileSeamFadeOpacityPct, 0, 100, 88);
  const mobileSeamFadeHeightPct = clampFinite(hero?.mobileSeamFadeHeightPct, 4, 40, 28);

  if (isVideo) {
    const rawOpacity = isMobile ? hero?.videoGradientOpacityMobile : hero?.videoGradientOpacity;
    const rawFadeHeight = isMobile
      ? hero?.videoFadeHeightMobilePct
      : hero?.videoFadeHeightDesktopPct;
    const rawScrim = isMobile
      ? (hero?.videoScrimOpacityMobilePct ?? hero?.videoScrimOpacityPct)
      : hero?.videoScrimOpacityPct;
    const scrimOpacityPct =
      typeof rawScrim === "number" && Number.isFinite(rawScrim)
        ? clampFinite(rawScrim, 0, 100, 60)
        : rawOpacity === 0
          ? 0
          : 60;
    return {
      overlayOpacityPct: clampFinite(rawOpacity, 0, 100, isMobile ? 42 : 38),
      fadeHeightPct: resolveEffectiveFadeHeightPct(
        clampFinite(rawFadeHeight, 0, 100, isMobile ? 36 : 32),
      ),
      scrimOpacityPct,
      veilOpacityPct: scrimOpacityPct,
      mobileSeamFadeOpacityPct,
      mobileSeamFadeHeightPct,
    };
  }

  const rawOpacity = isMobile ? hero?.mobileGradientOpacity : hero?.gradientOpacity;
  const rawFadeHeight = isMobile
    ? hero?.imageFadeHeightMobilePct
    : hero?.imageFadeHeightDesktopPct;
  const rawScrim = isMobile
    ? (hero?.mobileScrimOpacityPct ?? hero?.imageScrimOpacityPct)
    : hero?.imageScrimOpacityPct;
  const defaultScrim = isMobile ? 65 : 68;
  const scrimOpacityPct =
    typeof rawScrim === "number" && Number.isFinite(rawScrim)
      ? clampFinite(rawScrim, 0, 100, defaultScrim)
      : rawOpacity === 0
        ? 0
        : defaultScrim;
  return {
    overlayOpacityPct: clampFinite(rawOpacity, 0, 100, isMobile ? 92 : 90),
    fadeHeightPct: resolveEffectiveFadeHeightPct(
      clampFinite(rawFadeHeight, 0, 100, isMobile ? 84 : 82),
    ),
    scrimOpacityPct,
    veilOpacityPct: scrimOpacityPct,
    mobileSeamFadeOpacityPct,
    mobileSeamFadeHeightPct,
  };
}

export interface HeroImageLayoutMetrics {
  imageFrameHeightMobilePct: number;
  imageContentOffsetMobilePx: number;
  imageContentOffsetDesktopPx: number;
}

export const DEFAULT_HERO_IMAGE_LAYOUT: HeroImageLayoutMetrics = {
  imageFrameHeightMobilePct: 76,
  imageContentOffsetMobilePx: 0,
  imageContentOffsetDesktopPx: 0,
};

/** Bo thong so mac dinh chuan (Anh + Video) dung chung cho Studio defaults, reset va dong bo 4 Hero. */
export const HERO_STANDARD_FADE_LAYOUT_PATCH = {
  gradientOpacity: 90,
  mobileGradientOpacity: 92,
  imageFadeHeightDesktopPct: 82,
  imageFadeHeightMobilePct: 84,
  imageScrimOpacityPct: 68,
  mobileScrimOpacityPct: 65,
  videoGradientOpacity: 38,
  videoGradientOpacityMobile: 42,
  videoFadeHeightDesktopPct: 32,
  videoFadeHeightMobilePct: 36,
  videoScrimOpacityPct: 60,
  videoScrimOpacityMobilePct: 60,
  mobileSeamFadeOpacityPct: 88,
  mobileSeamFadeHeightPct: 28,
  ...DEFAULT_HERO_IMAGE_LAYOUT,
} as const;

/** Mask alpha day cho khung anh Mobile tach khung (giup LivePreviewContent khop 1:1 voi hero-lucian.css). */
export const MOBILE_SPLIT_BACKDROP_MASK_IMAGE =
  "linear-gradient(180deg, #000 0%, #000 72%, rgba(0, 0, 0, 0.86) 80%, rgba(0, 0, 0, 0.52) 89%, rgba(0, 0, 0, 0.18) 96%, transparent 100%)";

/** Chieu cao khoang trong phia tren khoi chu Mobile che do Anh (de chu de nhe len 1/3 duoi da lam toi khi khung >= 68%). */
export function computeMobileSplitSpacerMinHeightPct(imageFrameHeightMobilePct: number): number {
  return Math.max(18, Math.round(imageFrameHeightMobilePct) - 32);
}

/** Chuan hoa chieu cao khung anh Mobile (35..100%) va do dich chu/nut che do Anh (-200..260px Mobile, -200..240px PC). */
export function resolveHeroImageLayoutMetrics(
  hero: Partial<HeroStudioConfig> | undefined | null,
): HeroImageLayoutMetrics {
  return {
    imageFrameHeightMobilePct: Math.round(
      clampFinite(
        hero?.imageFrameHeightMobilePct,
        35,
        100,
        DEFAULT_HERO_IMAGE_LAYOUT.imageFrameHeightMobilePct,
      ),
    ),
    imageContentOffsetMobilePx: Math.round(
      clampFinite(
        hero?.imageContentOffsetMobilePx,
        -200,
        260,
        DEFAULT_HERO_IMAGE_LAYOUT.imageContentOffsetMobilePx,
      ),
    ),
    imageContentOffsetDesktopPx: Math.round(
      clampFinite(
        hero?.imageContentOffsetDesktopPx,
        -200,
        240,
        DEFAULT_HERO_IMAGE_LAYOUT.imageContentOffsetDesktopPx,
      ),
    ),
  };
}

export interface HeroViewportHeights {
  desktopPx: number;
  tabletPx: number;
  mobilePx: number | null;
  mobileCustomPx: number;
}

/** Chuan hoa chieu cao Hero PC/Tablet/Mobile tu Admin (gia tri Mobile 520px mac dinh o che do tach anh van giu clamp khong ep thap). */
export function resolveHeroViewportHeights(
  hero: Partial<HeroStudioConfig> | undefined | null,
  opts?: { hasMobileImageSplit?: boolean },
): HeroViewportHeights {
  const desktopPx = Math.round(clampFinite(hero?.heightDesktopPx, 520, 1440, 780));
  const tabletPx = Math.round(clampFinite(hero?.heightTabletPx, 440, 840, 620));
  const rawMobile = Math.round(clampFinite(hero?.heightMobilePx, 360, 920, 520));
  const hasSplit = Boolean(opts?.hasMobileImageSplit);
  const mobilePx = hasSplit && rawMobile === 520 ? null : rawMobile;
  return {
    desktopPx,
    tabletPx,
    mobilePx,
    mobileCustomPx: rawMobile,
  };
}
