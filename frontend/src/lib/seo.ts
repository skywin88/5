import { cache } from "react";

import { maskExternalImageUrl } from "@/lib/opaque-url";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export interface PublicSeoConfig {
  canonicalBaseUrl: string;
  defaultTitle: string;
  titleTemplate: string;
  defaultDescription: string;
  defaultOgImage: string;
  movieTitleTemplate: string;
  movieDescTemplate: string;
  customRobotsTxt: string;
  extraSitemapUrls: string[];
  keywords: string;
  googleSiteVerification: string;
  allowAdultIndexing: boolean;
  cmsSlugs: string[];
}

export interface SitemapShortEntry {
  slug: string;
  provider?: string | null;
  modifiedAt?: string | null;
}

export interface SitemapAdultEntry {
  slug: string;
  title: string;
  type: string;
  updatedAt?: string | null;
}

export interface SitemapCatalogPayload {
  shortDramas: SitemapShortEntry[];
  adultVideos: SitemapAdultEntry[];
  categorySlugs: string[];
  countrySlugs: string[];
}

export interface AdultPublicSeoDetail {
  slug: string;
  title: string;
  description: string;
  type: string;
  tags: string[];
  durationSec: number;
  publishedAt?: string | null;
  updatedAt?: string | null;
}

interface LoadedPublicSeo extends PublicSeoConfig {
  fromBackend: boolean;
}

const DEFAULT_PUBLIC_SEO: PublicSeoConfig = {
  canonicalBaseUrl: "",
  defaultTitle: "VuaPhim - Xem phim điện ảnh trực tuyến",
  titleTemplate: "%s | VuaPhim",
  defaultDescription:
    "Kho phim điện ảnh trực tuyến chất lượng cao: phim lẻ, phim bộ, anime và truyền hình.",
  defaultOgImage: "",
  movieTitleTemplate: "{name}",
  movieDescTemplate: "",
  customRobotsTxt: "",
  extraSitemapUrls: [],
  keywords:
    "xem phim online, phim hay, phim vietsub, phim thuyet minh, phim ngan, anime, vuaphim, vuaphimx",
  googleSiteVerification: "",
  allowAdultIndexing: true,
  cmsSlugs: [],
};

export function splitSeoKeywords(raw?: string | null, extra: Array<string | null | undefined> = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const push = (val: string) => {
    const clean = val.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  for (const item of extra) {
    if (item) push(item);
  }
  if (raw) {
    for (const part of raw.split(/[\r\n,]+/)) {
      push(part);
    }
  }
  return out;
}

const SEO_FETCH_TIMEOUT_MS = 3000;

function normalizeLegacyBrandText(text: string): string {
  return text
    .replace(/99phim\.vn/gi, "vuaphim.vn")
    .replace(/99\s*phim|rap\s*phim/gi, "VuaPhim");
}

function cleanString(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const trimmed = normalizeLegacyBrandText(value.trim());
  return trimmed.length > 0 ? trimmed : fallback;
}

function normalizeStringList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  if (typeof raw === "string") {
    return raw
      .split(/[\r\n,]+/)
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
}

/** Chuan hoa origin goc cho canonical, sitemap, robots va metadataBase. */
export function resolveCanonicalOrigin(rawBase?: string | null): string {
  const candidate =
    rawBase?.trim() ||
    process.env.PUBLIC_WEB_URL?.trim() ||
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    "http://localhost:3000";

  const withProtocol = /^https?:\/\//i.test(candidate)
    ? candidate
    : candidate.startsWith("localhost") || candidate.startsWith("127.")
      ? `http://${candidate}`
      : `https://${candidate}`;

  try {
    return new URL(withProtocol).origin;
  } catch {
    return "http://localhost:3000";
  }
}

export function resolveMetadataBase(rawBase?: string | null): URL {
  return new URL(resolveCanonicalOrigin(rawBase));
}

function normalizeTitleTemplate(raw: string): string {
  const clean = raw.trim();
  if (!clean) return DEFAULT_PUBLIC_SEO.titleTemplate;
  return clean.includes("%s") ? clean : `%s | ${clean}`;
}

export function extractBrandName(seo: Pick<PublicSeoConfig, "titleTemplate" | "defaultTitle">): string {
  const fromTemplate = seo.titleTemplate
    .replace("%s", "")
    .replace(/^[\s|\-:—]+|[\s|\-:—]+$/g, "")
    .trim();
  if (fromTemplate) return fromTemplate;

  const firstPart = seo.defaultTitle.split(/[|\-—]/)[0]?.trim();
  return firstPart || "VuaPhim";
}

interface SeoTemplateVars {
  name: string;
  originName?: string | null;
  year?: number | string | null;
  brand?: string | null;
  quality?: string | null;
  lang?: string | null;
  description?: string | null;
}

/** Thay the placeholder {name}/%title%, {originName}/%originName%, {year}/%year%, %quality%, %lang%, {brand}/%brand%. */
export function formatSeoTemplate(template: string, vars: SeoTemplateVars): string {
  const name = vars.name.trim();
  const originName = vars.originName?.trim() ?? "";
  const year = vars.year !== null && vars.year !== undefined ? String(vars.year).trim() : "";
  const brand = vars.brand?.trim() || "VuaPhim";
  const quality = vars.quality?.trim() ?? "";
  const lang = vars.lang?.trim() ?? "";
  const description = vars.description?.trim() ?? "";

  const replaced = template
    .replace(/\{name\}|%title%|\{title\}/gi, name)
    .replace(/\{originName\}|%originName%/gi, originName)
    .replace(/\{year\}|%year%/gi, year)
    .replace(/\{quality\}|%quality%/gi, quality)
    .replace(/\{lang\}|%lang%/gi, lang)
    .replace(/\{brand\}|%brand%/gi, brand)
    .replace(/\{description\}|\{summary\}|\{content\}|%description%/gi, description);

  return replaced
    .replace(/\(\s*\)/g, "")
    .replace(/\[\s*\]/g, "")
    .replace(/\s+([\-|–—])\s*\1+/g, " $1 ")
    .replace(/\s{2,}/g, " ")
    .replace(/^[\s|\-–—]+|[\s|\-–—]+$/g, "")
    .trim();
}

/** Doc cau hinh SEO cong khai tu backend (dedup theo luot SSR) voi timeout ngan va fallback an toan. */
export const fetchPublicSeo = cache(async function fetchPublicSeo(
  timeoutMs = SEO_FETCH_TIMEOUT_MS,
): Promise<LoadedPublicSeo> {
  try {
    const response = await fetch(`${INTERNAL_API_BASE}/api/v1/seo/public`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return { ...DEFAULT_PUBLIC_SEO, fromBackend: false };
    }
    const payload = (await response.json().catch(() => null)) as {
      data?: Record<string, unknown>;
    } | null;
    const data = payload?.data;
    if (!data || typeof data !== "object") {
      return { ...DEFAULT_PUBLIC_SEO, fromBackend: false };
    }

    return {
      canonicalBaseUrl: cleanString(data.canonicalBaseUrl, DEFAULT_PUBLIC_SEO.canonicalBaseUrl),
      defaultTitle: cleanString(data.defaultTitle, DEFAULT_PUBLIC_SEO.defaultTitle),
      titleTemplate: normalizeTitleTemplate(
        cleanString(data.titleTemplate, DEFAULT_PUBLIC_SEO.titleTemplate),
      ),
      defaultDescription: cleanString(
        data.defaultDescription,
        DEFAULT_PUBLIC_SEO.defaultDescription,
      ),
      defaultOgImage:
        maskExternalImageUrl(
          cleanString(data.defaultOgImage, DEFAULT_PUBLIC_SEO.defaultOgImage),
        ) ?? "",
      movieTitleTemplate: cleanString(
        data.movieTitleTemplate,
        DEFAULT_PUBLIC_SEO.movieTitleTemplate,
      ),
      movieDescTemplate: cleanString(
        data.movieDescTemplate,
        DEFAULT_PUBLIC_SEO.movieDescTemplate,
      ),
      customRobotsTxt: cleanString(data.customRobotsTxt, DEFAULT_PUBLIC_SEO.customRobotsTxt),
      extraSitemapUrls: normalizeStringList(data.extraSitemapUrls),
      keywords: cleanString(data.keywords, DEFAULT_PUBLIC_SEO.keywords),
      googleSiteVerification: typeof data.googleSiteVerification === "string" ? data.googleSiteVerification.trim() : "",
      allowAdultIndexing: typeof data.allowAdultIndexing === "boolean" ? data.allowAdultIndexing : true,
      cmsSlugs: normalizeStringList(data.cmsSlugs),
      fromBackend: true,
    };
  } catch {
    return { ...DEFAULT_PUBLIC_SEO, fromBackend: false };
  }
});

/** Doc danh sach slug Phim Ngan, The loai, Quoc gia va Phim 18+ cho sitemap. */
export async function fetchPublicSitemapCatalog(
  timeoutMs = 5000,
): Promise<SitemapCatalogPayload> {
  const empty: SitemapCatalogPayload = {
    shortDramas: [],
    adultVideos: [],
    categorySlugs: [],
    countrySlugs: [],
  };
  try {
    const response = await fetch(`${INTERNAL_API_BASE}/api/v1/seo/sitemap`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return empty;
    const payload = (await response.json().catch(() => null)) as {
      data?: Partial<SitemapCatalogPayload>;
    } | null;
    const data = payload?.data;
    if (!data) return empty;
    return {
      shortDramas: Array.isArray(data.shortDramas) ? data.shortDramas : [],
      adultVideos: Array.isArray(data.adultVideos) ? data.adultVideos : [],
      categorySlugs: Array.isArray(data.categorySlugs) ? data.categorySlugs : [],
      countrySlugs: Array.isArray(data.countrySlugs) ? data.countrySlugs : [],
    };
  } catch {
    return empty;
  }
}

/** Doc metadata van ban an toan cho trang chi tiet 18+ (khong kem stream). */
export const fetchAdultSeoDetail = cache(async function fetchAdultSeoDetail(
  slug: string,
  timeoutMs = SEO_FETCH_TIMEOUT_MS,
): Promise<AdultPublicSeoDetail | null> {
  const clean = slug.trim();
  if (!clean) return null;
  try {
    const response = await fetch(
      `${INTERNAL_API_BASE}/api/v1/seo/adult/${encodeURIComponent(clean)}`,
      {
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      },
    );
    if (!response.ok) return null;
    const payload = (await response.json().catch(() => null)) as {
      data?: AdultPublicSeoDetail | null;
    } | null;
    return payload?.data ?? null;
  } catch {
    return null;
  }
});
