import type { MovieOverride } from "@/lib/ad-runtime";
import { PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";

/** Chuan hoa URL an toan cho anh logo tieu de (chi http, https hoac duong dan noi bo bat dau bang /). */
export function sanitizeLogoUrl(raw: string | null | undefined): string | null {
  const val = raw?.trim();
  if (!val || /[\u0000-\u001f\u007f]/.test(val)) return null;
  if (val.startsWith("/")) {
    if (val.startsWith("//") || val.startsWith("/\\")) return null;
    try {
      const parsed = new URL(val, "https://local.invalid");
      return parsed.origin === "https://local.invalid"
        ? `${parsed.pathname}${parsed.search}${parsed.hash}`
        : null;
    } catch {
      return null;
    }
  }
  try {
    const parsed = new URL(val);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export interface ResolveTitleLogoParams {
  provider?: string | null;
  slug?: string | null;
  movieOverrides?: Record<string, MovieOverride>;
  movieLogos?: Record<string, string>;
  slideLogoUrl?: string | null;
  /** Neu slide Hero tu nhap URL rieng thi uu tien truoc; o trang xem/the phim thi bo qua. */
  preferSlideLogo?: boolean;
}

/**
 * Phan giai URL Title Logo PNG dong bo cho Hero, Top 10 va Trinh phat Video:
 * - Neu Admin bat che do "none" -> tra null (hien Fallback Typography).
 * - Neu la slide Hero co nhap logo rieng -> uu tien slideLogoUrl.
 * - Neu Admin gan customTitleLogo trong MovieLogoCatalog / MovieOverride -> uu tien URL do.
 * - Sau cung tra trong bang movieLogos tu TMDB Auto-Crawl.
 */
export function resolveEffectiveTitleLogo({
  provider,
  slug,
  movieOverrides,
  movieLogos,
  slideLogoUrl,
  preferSlideLogo = false,
}: ResolveTitleLogoParams): string | null {
  const slideClean = sanitizeLogoUrl(slideLogoUrl);
  if (preferSlideLogo && slideClean) {
    return slideClean;
  }

  const cleanSlug = slug?.trim() ?? "";
  if (cleanSlug) {
    const normProvider = (provider?.trim() || PUBLIC_DEFAULT_PROVIDER).toLowerCase();
    const key = `${normProvider}:${cleanSlug}`;
    const ov = movieOverrides?.[key];
    if (ov?.titleLogoMode === "none") {
      return null;
    }
    const custom = sanitizeLogoUrl(ov?.customTitleLogo);
    if (custom) {
      return custom;
    }
    const crawled = sanitizeLogoUrl(movieLogos?.[key]);
    if (crawled) {
      return crawled;
    }
  }

  return slideClean;
}
