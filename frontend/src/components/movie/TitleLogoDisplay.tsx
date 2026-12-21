"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

import { PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import { sanitizeLogoUrl } from "@/lib/title-logo";

const LOGO_CACHE_MAX = 250;
const lazyLogoCache = new Map<string, string | null>();
const lazyLogoInflight = new Map<string, Promise<string | null>>();

/** Map co tran: day key cu nhat ra khi vuot LOGO_CACHE_MAX de khong phinh RAM theo so phim da xem. */
function setBounded<V>(map: Map<string, V>, key: string, value: V): void {
  if (!map.has(key) && map.size >= LOGO_CACHE_MAX) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
  map.set(key, value);
}

function fetchAndCacheLogo(normProvider: string, cleanSlug: string, key: string): Promise<string | null> {
  let req = lazyLogoInflight.get(key);
  if (!req) {
    req = fetch(
      `/api/public/logos/${encodeURIComponent(normProvider)}/${encodeURIComponent(cleanSlug)}`,
      { cache: "no-store" },
    )
      .then(async (res) => {
        if (!res.ok) return null;
        const json = (await res.json()) as { data?: { logoUrl?: string | null }; logoUrl?: string | null };
        return sanitizeLogoUrl(json?.data?.logoUrl ?? json?.logoUrl ?? null);
      })
      .catch(() => null)
      .then((url) => {
        setBounded(lazyLogoCache, key, url);
        lazyLogoInflight.delete(key);
        return url;
      });
    lazyLogoInflight.set(key, req);
  }
  return req;
}

/**
 * Tai truoc URL Title Logo PNG cho cac slide Hero lan can de tranh chop chu mac dinh khi chuyen slide.
 */
export function prefetchMovieLogos(
  items: Array<{ provider?: string | null; slug?: string | null; disabled?: boolean }>,
): void {
  if (typeof window === "undefined") return;
  for (const item of items) {
    if (item.disabled) continue;
    const normProvider = (item.provider?.trim() || PUBLIC_DEFAULT_PROVIDER).toLowerCase();
    const cleanSlug = item.slug?.trim() || "";
    if (!cleanSlug) continue;
    const key = `${normProvider}:${cleanSlug}`;
    if (lazyLogoCache.has(key) || lazyLogoInflight.has(key)) continue;
    void fetchAndCacheLogo(normProvider, cleanSlug, key);
  }
}

export interface LazyMovieLogoResult {
  url: string | null;
  pending: boolean;
}

/**
 * Tu dong hoi endpoint /api/public/logos mot lan theo key provider:slug neu
 * logo chua co san trong SiteRuntimeProvider, tra kem co `pending` de khong chop chu mac dinh.
 */
export function useLazyMovieLogo(
  provider: string | null | undefined,
  slug: string | null | undefined,
  currentUrl: string | null | undefined,
  disabled = false,
): LazyMovieLogoResult {
  const normProvider = (provider?.trim() || PUBLIC_DEFAULT_PROVIDER).toLowerCase();
  const cleanSlug = slug?.trim() || "";
  const key = cleanSlug ? `${normProvider}:${cleanSlug}` : "";
  const [resolved, setResolved] = useState<{ key: string; url: string | null } | null>(null);

  const shouldFetch = Boolean(key) && !currentUrl && !disabled && !lazyLogoCache.has(key);

  useEffect(() => {
    if (!shouldFetch || !key) return;
    let cancelled = false;
    void fetchAndCacheLogo(normProvider, cleanSlug, key).then((url) => {
      if (!cancelled) setResolved({ key, url });
    });
    return () => {
      cancelled = true;
    };
  }, [shouldFetch, key, normProvider, cleanSlug]);

  if (currentUrl) return { url: currentUrl, pending: false };
  if (!key || disabled) return { url: null, pending: false };
  if (lazyLogoCache.has(key)) return { url: lazyLogoCache.get(key) ?? null, pending: false };
  if (resolved?.key === key) return { url: resolved.url, pending: false };
  return { url: null, pending: true };
}

export type TitleLogoSize = "hero" | "preview" | "player" | "admin";
type AspectBucket = "compact" | "balanced" | "wide";

interface TitleLogoDisplayProps {
  src?: string | null;
  title: string;
  subtitle?: string | null;
  size?: TitleLogoSize;
  /** Dang doi API phan giai logo — giu placeholder thay vi nhay chu mac dinh truoc khi logo hien. */
  pending?: boolean;
  /** Render the <h1> tag on Hero banner when fallback typography is used. */
  asHeading?: boolean;
  headingStyle?: CSSProperties;
  className?: string;
}

function classifyAspect(ratio: number | null): AspectBucket {
  if (ratio === null || !Number.isFinite(ratio) || ratio <= 0) return "balanced";
  if (ratio < 1.85) return "compact";
  if (ratio >= 3.1) return "wide";
  return "balanced";
}

const ADAPTIVE_IMAGE_CLASSES: Record<TitleLogoSize, Record<AspectBucket, string>> = {
  hero: {
    compact:
      "h-[74px] w-auto max-w-[min(78vw,280px)] sm:h-[128px] sm:max-w-[400px] lg:h-[156px] lg:max-w-[440px] object-contain object-center md:object-left",
    balanced:
      "h-[64px] w-auto max-w-[min(82vw,310px)] sm:h-[112px] sm:max-w-[460px] lg:h-[140px] lg:max-w-[520px] object-contain object-center md:object-left",
    wide:
      "h-auto max-h-[56px] w-[min(86vw,340px)] sm:max-h-[92px] sm:w-[480px] lg:max-h-[114px] lg:w-[min(46vw,560px)] object-contain object-center md:object-left",
  },
  player: {
    compact: "h-[36px] w-auto max-w-[148px] sm:h-[76px] sm:max-w-[260px] object-contain object-left",
    balanced: "h-[34px] w-auto max-w-[185px] sm:h-[66px] sm:max-w-[340px] object-contain object-left",
    wide: "h-auto max-h-[32px] w-[min(52vw,210px)] sm:max-h-[54px] sm:w-[360px] object-contain object-left",
  },
  preview: {
    compact: "h-12 w-auto max-w-full object-contain object-left",
    balanced: "h-10 w-auto max-w-full object-contain object-left",
    wide: "h-auto max-h-9 w-full max-w-[225px] object-contain object-left",
  },
  admin: {
    compact: "max-h-16 w-auto max-w-full object-contain",
    balanced: "max-h-16 w-auto max-w-full object-contain",
    wide: "max-h-14 w-auto max-w-full object-contain",
  },
};

const FALLBACK_TEXT_CLASSES: Record<TitleLogoSize, string> = {
  hero: "hero-lu-stagger hero-lu-title line-clamp-2-title border-l-0 pl-0 text-center text-[clamp(28px,7.6vw,max(38px,var(--hero-title-m)))] font-black uppercase leading-[1.06] tracking-tight text-white md:border-l-[3px] md:border-brand md:pl-3.5 md:text-left sm:text-[clamp(30px,4.4vw,var(--hero-title-d))] lg:text-[length:var(--hero-title-d)]",
  preview: "line-clamp-1 border-l-[2.5px] border-brand pl-2 text-sm font-extrabold tracking-tight text-white drop-shadow",
  player: "line-clamp-2 border-l-[3px] border-brand pl-3 text-sm font-black uppercase tracking-tight text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.9)] sm:text-2xl",
  admin: "line-clamp-1 border-l-2 border-brand pl-2.5 text-sm font-black uppercase tracking-tight text-white",
};

const LOGO_LOAD_TIMEOUT_MS = 2200;

type LogoSurfaceKind = "normal" | "dark-ink" | "white-box-dark" | "white-box-light";

const surfaceCache = new Map<string, LogoSurfaceKind>();

/**
 * Phan tich nhanh anh logo cung goc tren canvas 48x24 de xu ly 2 loi pho bien:
 * 1) Logo nen trang dac (opaque white box) -> dao mau + screen blend thanh chu trang trong suot hoac bo khung gon.
 * 2) Logo chu den/toi trong suot tren nen toi -> dao sang chu trang noi bat.
 */
function analyzeLogoSurface(img: HTMLImageElement): LogoSurfaceKind {
  try {
    const w = 48;
    const h = 24;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return "normal";
    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);

    let borderSamples = 0;
    let opaqueWhiteBorder = 0;
    let transparentPixels = 0;
    let opaquePixels = 0;
    let lumSum = 0;
    let darkInkPixels = 0;
    let brightInkPixels = 0;
    const total = w * h;

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const a = data[idx + 3];
        const isBorder = x < 3 || x >= w - 3 || y < 2 || y >= h - 2;
        if (isBorder) {
          borderSamples++;
          if (a >= 225 && r >= 230 && g >= 230 && b >= 230) {
            opaqueWhiteBorder++;
          }
        }
        if (a < 28) {
          transparentPixels++;
          continue;
        }
        opaquePixels++;
        const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
        lumSum += lum;
        if (lum < 72) darkInkPixels++;
        if (lum > 180) brightInkPixels++;
      }
    }

    const whiteBorderRatio = borderSamples > 0 ? opaqueWhiteBorder / borderSamples : 0;
    if (whiteBorderRatio >= 0.65 && opaquePixels > 0) {
      const darkRatio = darkInkPixels / opaquePixels;
      return darkRatio >= 0.05 ? "white-box-dark" : "white-box-light";
    }

    const transparentRatio = transparentPixels / total;
    if (transparentRatio >= 0.2 && opaquePixels > 0) {
      const avgLum = lumSum / opaquePixels;
      const brightRatio = brightInkPixels / opaquePixels;
      if (avgLum < 68 && brightRatio < 0.08) {
        return "dark-ink";
      }
    }
    return "normal";
  } catch {
    return "normal";
  }
}

const SURFACE_EFFECT_CLASSES: Record<LogoSurfaceKind, string> = {
  normal:
    "drop-shadow-[0_4px_20px_rgba(0,0,0,0.92)] drop-shadow-[0_0_2px_rgba(255,255,255,0.28)]",
  "dark-ink":
    "brightness-0 invert drop-shadow-[0_4px_18px_rgba(0,0,0,0.92)]",
  "white-box-dark":
    "invert mix-blend-screen contrast-125 drop-shadow-[0_2px_14px_rgba(0,0,0,0.85)]",
  "white-box-light":
    "rounded-xl bg-white/95 px-3 py-1.5 shadow-[0_8px_28px_rgba(0,0,0,0.65)]",
};

const PENDING_PLACEHOLDER_CLASSES: Record<TitleLogoSize, string> = {
  hero: "h-[54px] w-48 sm:h-[82px] sm:w-64 lg:h-[96px] lg:w-72 rounded-xl bg-white/[0.04]",
  player: "h-[32px] w-32 sm:h-[48px] sm:w-44 rounded-lg bg-white/[0.04]",
  preview: "h-9 w-32 rounded bg-white/[0.04]",
  admin: "h-12 w-32 rounded bg-white/[0.04]",
};

/**
 * Hien thi TMDB Title Logo PNG trong suot voi kich thuoc thich ung theo ty le anh
 * (tranh logo vuong/thu phap bi be). Giu placeholder nhe khi dang cho hoac dang tai anh
 * de khong nhay chu mac dinh truoc khi logo hien; chi roi ve chu neu khong co logo / loi / timeout.
 */
export function TitleLogoDisplay({
  src,
  title,
  subtitle,
  size = "hero",
  pending = false,
  asHeading = false,
  headingStyle,
  className = "",
}: TitleLogoDisplayProps) {
  const cleanSrc = src?.trim() || "";
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const [loadedMeta, setLoadedMeta] = useState<{
    src: string;
    ratio: number;
    surface: LogoSurfaceKind;
  } | null>(null);

  const failed = Boolean(cleanSrc) && failedSrc === cleanSrc;
  const isLoaded = Boolean(cleanSrc) && !failed && loadedMeta?.src === cleanSrc;
  const shouldAttemptImage = Boolean(cleanSrc) && !failed;
  const showPlaceholder = !isLoaded && (pending || shouldAttemptImage);
  const activeRatio = isLoaded ? loadedMeta.ratio : null;
  const activeSurface = isLoaded ? loadedMeta.surface : "normal";
  const bucket = classifyAspect(activeRatio);

  const resolveLoaded = useCallback((el: HTMLImageElement, targetSrc: string) => {
    const w = el.naturalWidth;
    const h = el.naturalHeight;
    if (w <= 0 || h <= 0) {
      setFailedSrc(targetSrc);
      return;
    }
    const cachedSurface = surfaceCache.get(targetSrc);
    const surface = cachedSurface ?? analyzeLogoSurface(el);
    setBounded(surfaceCache, targetSrc, surface);
    setLoadedMeta({ src: targetSrc, ratio: w / h, surface });
  }, []);

  useEffect(() => {
    if (!shouldAttemptImage || isLoaded || !cleanSrc) return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
      const raf = requestAnimationFrame(() => {
        resolveLoaded(el, cleanSrc);
      });
      return () => cancelAnimationFrame(raf);
    }

    const timer = window.setTimeout(() => {
      setFailedSrc(cleanSrc);
    }, LOGO_LOAD_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [shouldAttemptImage, isLoaded, cleanSrc, resolveLoaded]);

  const HeadingTag = asHeading ? "h1" : "div";

  return (
    <div
      className={`relative min-w-0 max-w-full ${
        isLoaded
          ? `inline-flex flex-col ${size === "hero" ? "items-center md:items-start" : "items-start"}`
          : ""
      } ${className}`}
    >
      {!isLoaded && (
        showPlaceholder ? (
          <>
            <HeadingTag style={headingStyle} className="sr-only">
              {title}
            </HeadingTag>
            <div
              aria-hidden="true"
              className={`animate-pulse ${PENDING_PLACEHOLDER_CLASSES[size]} ${
                size === "hero" ? "mx-auto md:mx-0" : ""
              }`}
            />
          </>
        ) : (
          <>
            <HeadingTag style={headingStyle} className={FALLBACK_TEXT_CLASSES[size]}>
              {title}
            </HeadingTag>
            {size === "admin" && subtitle && subtitle !== title && (
              <p className="mt-0.5 truncate pl-3 text-[11px] text-white/60">{subtitle}</p>
            )}
          </>
        )
      )}

      {shouldAttemptImage && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          key={cleanSrc}
          src={cleanSrc}
          alt={isLoaded ? title : ""}
          aria-hidden={isLoaded ? undefined : true}
          loading="eager"
          decoding="async"
          onLoad={(event) => resolveLoaded(event.currentTarget, cleanSrc)}
          onError={() => setFailedSrc(cleanSrc)}
          className={
            isLoaded
              ? `${ADAPTIVE_IMAGE_CLASSES[size][bucket]} ${
                  size === "hero" ? "hero-lu-logo-reveal" : ""
                } select-none ${SURFACE_EFFECT_CLASSES[activeSurface]}`
              : "pointer-events-none absolute h-0 w-0 opacity-0"
          }
        />
      )}
    </div>
  );
}
