import type { MetadataRoute } from "next";

import { PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import { toInternalProvider, toPublicProvider } from "@/lib/provider-server-alias";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { fetchPublicSeo, fetchPublicSitemapCatalog, resolveCanonicalOrigin } from "@/lib/seo";
import { fetchServerSiteRuntime } from "@/lib/site-config-server";
import type { ApiResponse, MovieSummary, PageResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

const SITEMAP_TIMEOUT_MS = 3000;

const CORE_STATIC_ROUTES: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}> = [
  { path: "/", changeFrequency: "hourly", priority: 1.0 },
  { path: "/phimhay", changeFrequency: "hourly", priority: 0.95 },
  { path: "/anime", changeFrequency: "daily", priority: 0.9 },
  { path: "/phim-ngan", changeFrequency: "daily", priority: 0.9 },
  { path: "/danh-sach/phim-le", changeFrequency: "daily", priority: 0.9 },
  { path: "/danh-sach/phim-bo", changeFrequency: "daily", priority: 0.9 },
  { path: "/danh-sach/hoat-hinh", changeFrequency: "daily", priority: 0.8 },
  { path: "/danh-sach/tv-shows", changeFrequency: "daily", priority: 0.8 },
  { path: "/kham-pha", changeFrequency: "daily", priority: 0.8 },
  { path: "/duyet", changeFrequency: "daily", priority: 0.8 },
  { path: "/truyen-hinh", changeFrequency: "weekly", priority: 0.6 },
  { path: "/audio", changeFrequency: "weekly", priority: 0.6 },
  { path: "/xem-chung", changeFrequency: "weekly", priority: 0.6 },
  { path: "/the-loai/hanh-dong", changeFrequency: "daily", priority: 0.7 },
  { path: "/the-loai/tinh-cam", changeFrequency: "daily", priority: 0.7 },
  { path: "/the-loai/kinh-di", changeFrequency: "daily", priority: 0.7 },
  { path: "/the-loai/hai-huoc", changeFrequency: "daily", priority: 0.7 },
];

async function fetchPublicMoviesPages(provider: string, maxPages = 5): Promise<MovieSummary[]> {
  const pages = Array.from({ length: maxPages }, (_, idx) => idx + 1);
  const batches = await Promise.all(
    pages.map(async (page) => {
      try {
        const sp = new URLSearchParams({ provider, page: String(page) });
        const response = await fetch(`${INTERNAL_API_BASE}/api/v1/movies?${sp.toString()}`, {
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(SITEMAP_TIMEOUT_MS),
        });
        if (!response.ok) return [];
        const payload = (await response.json().catch(() => null)) as ApiResponse<
          PageResponse<MovieSummary>
        > | null;
        return Array.isArray(payload?.data?.items) ? payload.data.items : [];
      } catch {
        return [];
      }
    }),
  );
  return batches.flat();
}

function resolveSitemapUrl(raw: string, origin: string): string | null {
  const clean = raw.trim();
  if (!clean) return null;
  if (/^https?:\/\//i.test(clean)) {
    try {
      return new URL(clean).toString();
    } catch {
      return null;
    }
  }
  const path = clean.startsWith("/") ? clean : `/${clean}`;
  return `${origin}${path}`;
}

function buildCmsMovieUrl(rawSlug: string, origin: string): string | null {
  const trimmed = rawSlug.trim().replace(/^\/+|\/+$/g, "");
  if (!trimmed) return null;
  const normalizedSlug = trimmed.startsWith("phim/") ? trimmed.slice(5) : trimmed;
  if (!normalizedSlug) return null;
  if (normalizedSlug.includes("?")) {
    return `${origin}/phim/${normalizedSlug}`;
  }
  return `${origin}/phim/${encodeURIComponent(normalizedSlug)}?sv=meophim.com-s5`;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [seo, runtime, catalog] = await Promise.all([
    fetchPublicSeo(SITEMAP_TIMEOUT_MS),
    fetchServerSiteRuntime(SITEMAP_TIMEOUT_MS),
    fetchPublicSitemapCatalog(5000),
  ]);
  const defaultProvider = toInternalProvider(runtime.site.defaultBrowseProvider);
  const movies = await fetchPublicMoviesPages(defaultProvider, 5);

  const origin = resolveCanonicalOrigin(seo.canonicalBaseUrl);
  const now = new Date();
  const seen = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];

  const pushEntry = (item: MetadataRoute.Sitemap[number]) => {
    if (!item.url || seen.has(item.url)) return;
    seen.add(item.url);
    entries.push(item);
  };

  for (const route of CORE_STATIC_ROUTES) {
    pushEntry({
      url: route.path === "/" ? origin : `${origin}${route.path}`,
      lastModified: now,
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    });
  }

  for (const movie of movies) {
    if (!movie?.slug) continue;
    const publicProvider = movie.provider ? toPublicProvider(movie.provider) : PUBLIC_DEFAULT_PROVIDER;
    const providerQuery =
      publicProvider !== PUBLIC_DEFAULT_PROVIDER
        ? `?${PROVIDER_PARAM}=${encodeURIComponent(publicProvider)}`
        : "";
    const parsedModified = movie.modifiedAt ? new Date(movie.modifiedAt) : null;
    const lastModified =
      parsedModified && !Number.isNaN(parsedModified.getTime()) ? parsedModified : now;
    pushEntry({
      url: `${origin}/phim/${encodeURIComponent(movie.slug)}${providerQuery}`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  for (const cmsSlug of seo.cmsSlugs) {
    const url = buildCmsMovieUrl(cmsSlug, origin);
    if (url) {
      pushEntry({
        url,
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.75,
      });
    }
  }

  for (const catSlug of catalog.categorySlugs) {
    if (!catSlug) continue;
    pushEntry({
      url: `${origin}/the-loai/${encodeURIComponent(catSlug)}`,
      lastModified: now,
      changeFrequency: "daily",
      priority: 0.7,
    });
  }

  for (const countrySlug of catalog.countrySlugs) {
    if (!countrySlug) continue;
    pushEntry({
      url: `${origin}/quoc-gia/${encodeURIComponent(countrySlug)}`,
      lastModified: now,
      changeFrequency: "weekly",
      priority: 0.65,
    });
  }

  for (const shortItem of catalog.shortDramas) {
    if (!shortItem?.slug) continue;
    const publicProvider = shortItem.provider ? toPublicProvider(shortItem.provider) : "meophim.com-s7";
    const parsedMod = shortItem.modifiedAt ? new Date(shortItem.modifiedAt) : null;
    const lastModified =
      parsedMod && !Number.isNaN(parsedMod.getTime()) ? parsedMod : now;
    pushEntry({
      url: `${origin}/phim/${encodeURIComponent(shortItem.slug)}?${PROVIDER_PARAM}=${encodeURIComponent(publicProvider)}`,
      lastModified,
      changeFrequency: "weekly",
      priority: 0.7,
    });
  }

  if (seo.allowAdultIndexing) {
    for (const adultPath of ["/phim18", "/phim18/video", "/phim18/hentai", "/phim18/clip-ngan", "/phim18/moi"]) {
      pushEntry({
        url: `${origin}${adultPath}`,
        lastModified: now,
        changeFrequency: "daily",
        priority: 0.75,
      });
    }
    for (const adultItem of catalog.adultVideos) {
      if (!adultItem?.slug) continue;
      const parsedMod = adultItem.updatedAt ? new Date(adultItem.updatedAt) : null;
      const lastModified =
        parsedMod && !Number.isNaN(parsedMod.getTime()) ? parsedMod : now;
      pushEntry({
        url: `${origin}/phim18/xem/${encodeURIComponent(adultItem.slug)}`,
        lastModified,
        changeFrequency: "weekly",
        priority: 0.65,
      });
    }
  }

  for (const rawExtra of seo.extraSitemapUrls) {
    const url = resolveSitemapUrl(rawExtra, origin);
    if (url) {
      pushEntry({
        url,
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }
  }

  return entries;
}
