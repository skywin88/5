import { isPublicDefaultProvider, PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import type { MovieOverride } from "@/components/ads/SiteRuntimeProvider";
import { normalizeMobileVideoAspect, type MobileVideoAspect } from "@/lib/banner-video";
import { stripHtml, thumbOf } from "@/lib/format";
import { clampFrameCrop, DEFAULT_FRAME_CROP } from "@/lib/hero-frame";
import type { FrameCropConfig, HeroSlideItem, HeroStudioConfig } from "@/lib/studio-types";
import { resolveEffectiveTitleLogo } from "@/lib/title-logo";
import type { MovieSummary, Taxonomy } from "@/lib/types";

export interface HeroSlide extends MovieSummary {
  content?: string | null;
}

export interface ResolvedHeroSlide {
  id: string;
  provider: string;
  slug: string;
  name: string;
  originName: string | null;
  description: string;
  desktopThumb: string | null;
  mobileThumb: string | null;
  fallbackThumb: string | null;
  videoUrl: string | null;
  mobileVideoUrl: string | null;
  mobileVideoAspect: MobileVideoAspect;
  titleLogoUrl: string | null;
  watchHref: string;
  detailHref: string;
  badgeText: string | null;
  quality: string | null;
  lang: string | null;
  year: number | null;
  episodeCurrent: string | null;
  score: string | null;
  categories: Taxonomy[];
  focalX: number;
  focalY: number;
  mediaScale: number;
  mobileFocalX: number;
  mobileFocalY: number;
  mobileMediaScale: number;
  videoFocalX: number;
  videoFocalY: number;
  videoScale: number;
  mobileVideoFocalX: number;
  mobileVideoFocalY: number;
  mobileVideoScale: number;
  imageCrop: FrameCropConfig;
  mobileImageCrop: FrameCropConfig;
  videoCrop: FrameCropConfig;
  mobileVideoCrop: FrameCropConfig;
  movieForSave: MovieSummary | null;
}

function safeUrl(raw: string | null | undefined, allowAnchor = false): string | null {
  const val = raw?.trim();
  if (!val || /[\u0000-\u001f\u007f]/.test(val)) return null;
  if (allowAnchor && val.startsWith("#")) return val;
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

export function movieDetailHref(provider: string, slug: string): string {
  if (!slug) return "/";
  const safeSlug = encodeURIComponent(slug.trim());
  return provider && !isPublicDefaultProvider(provider)
    ? `/phim/${safeSlug}?${PROVIDER_PARAM}=${encodeURIComponent(provider.trim())}`
    : `/phim/${safeSlug}`;
}

function appendPlayFlag(href: string): string {
  if (href === "/" || href.startsWith("#")) return href;
  return href.includes("?") ? `${href}&play=1` : `${href}?play=1`;
}

function scoreOf(movie: HeroSlide): string | null {
  const tmdb = movie.tmdb?.voteAverage;
  if (tmdb && tmdb > 0) return tmdb.toFixed(1);
  const imdb = movie.imdb?.voteAverage;
  if (imdb && imdb > 0) return imdb.toFixed(1);
  return null;
}

function clampPercent(value: number | undefined, fallback = 50): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(100, Math.max(0, value));
}

function clampMediaScale(value: number | undefined, fallback = 100): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value === 0) return fallback;
  return Math.round(Math.min(220, Math.max(40, value)));
}

function isHeroSlideActive(item: HeroSlideItem, nowMs: number): boolean {
  if (!item.enabled) return false;
  if (nowMs <= 0) return true;
  if (item.startAt) {
    const start = Date.parse(item.startAt);
    if (Number.isFinite(start) && nowMs < start) return false;
  }
  if (item.endAt) {
    const end = Date.parse(item.endAt);
    if (Number.isFinite(end) && nowMs > end) return false;
  }
  return true;
}

function buildFallbackSaveMovie(
  item: HeroSlideItem,
  desktopThumb: string | null,
): MovieSummary | null {
  if (!item.slug) return null;
  const provider =
    item.provider && item.provider.startsWith("meophim.com")
      ? item.provider
      : PUBLIC_DEFAULT_PROVIDER;
  return {
    id: item.id || item.slug,
    slug: item.slug,
    name: item.title || item.slug,
    originName: item.originName || item.subtitle || null,
    posterUrl: desktopThumb,
    thumbUrl: desktopThumb,
    year: item.year ?? null,
    type: null,
    quality: item.quality || null,
    lang: item.lang || null,
    time: null,
    episodeCurrent: item.episodeCurrent || null,
    categories: [],
    countries: [],
    tmdb: null,
    imdb: null,
    provider,
    modifiedAt: null,
  };
}

export function resolveHeroSlides({
  serverSlides,
  heroConfig,
  movieOverrides,
  movieLogos = {},
  nowMs,
}: {
  serverSlides: HeroSlide[];
  heroConfig: HeroStudioConfig;
  movieOverrides: Record<string, MovieOverride>;
  movieLogos?: Record<string, string>;
  nowMs: number;
}): ResolvedHeroSlide[] {
  const byKey = new Map<string, HeroSlide>();
  const bySlug = new Map<string, HeroSlide>();
  for (const slide of serverSlides) {
    byKey.set(`${slide.provider}:${slide.slug}`, slide);
    if (!bySlug.has(slide.slug)) bySlug.set(slide.slug, slide);
  }

  const activeStudioSlides = heroConfig.slides
    .map((item, idx) => ({ item, idx }))
    .filter(({ item }) => isHeroSlideActive(item, nowMs))
    .sort((a, b) => (a.item.order ?? a.idx) - (b.item.order ?? b.idx))
    .map(({ item }) => item);

  if (activeStudioSlides.length > 0) {
    return activeStudioSlides.map((item, idx) => {
      const key = item.slug ? `${item.provider || PUBLIC_DEFAULT_PROVIDER}:${item.slug}` : "";
      const fallback = (key ? byKey.get(key) : undefined) ?? (item.slug ? bySlug.get(item.slug) : undefined);
      const ov = key ? movieOverrides[key] : undefined;
      const provider = item.provider || fallback?.provider || PUBLIC_DEFAULT_PROVIDER;
      const slug = item.slug || fallback?.slug || "";
      const fallbackImg = fallback ? thumbOf(fallback) : null;
      const secondaryImg =
        fallback?.posterUrl && fallback.posterUrl !== fallbackImg
          ? fallback.posterUrl
          : fallbackImg;
      const desktopThumb =
        safeUrl(item.desktopMediaUrl) ||
        safeUrl(item.desktopThumb) ||
        safeUrl(ov?.customPoster) ||
        safeUrl(fallbackImg) ||
        null;
      const mobileThumb =
        safeUrl(item.mobileMediaUrl) || safeUrl(item.mobileThumb) || desktopThumb;
      const fallbackDetailHref = movieDetailHref(provider, slug);
      const detailHref = safeUrl(item.detailUrl, true) || fallbackDetailHref;
      const watchHref = safeUrl(item.watchUrl, true) || appendPlayFlag(detailHref);

      const sub = item.subtitle?.trim();
      const dupOrigin = Boolean(sub && fallback?.originName && sub === fallback.originName.trim());

      return {
        id: item.id || `${provider}:${slug}:${idx}`,
        provider,
        slug,
        name: item.title?.trim() || ov?.customTitle?.trim() || fallback?.name || "Phim nổi bật",
        originName: item.originName?.trim() || fallback?.originName || (!dupOrigin && sub ? sub : null),
        description: stripHtml(
          item.description?.trim() || fallback?.content || (dupOrigin ? null : sub),
        ),
        desktopThumb,
        mobileThumb,
        fallbackThumb: safeUrl(secondaryImg),
        videoUrl: safeUrl(item.videoUrl),
        mobileVideoUrl: safeUrl(item.mobileVideoUrl),
        mobileVideoAspect: normalizeMobileVideoAspect(item.mobileVideoAspect),
        titleLogoUrl: resolveEffectiveTitleLogo({
          provider,
          slug,
          movieOverrides,
          movieLogos,
          slideLogoUrl: item.titleLogoUrl,
          preferSlideLogo: true,
        }),
        watchHref,
        detailHref,
        badgeText: item.badgeText?.trim() || ov?.badge?.trim() || null,
        quality: item.quality?.trim() || fallback?.quality || null,
        lang: item.lang?.trim() || fallback?.lang || null,
        year: item.year ?? fallback?.year ?? null,
        episodeCurrent: item.episodeCurrent?.trim() || fallback?.episodeCurrent || null,
        score: item.score?.trim() || (fallback ? scoreOf(fallback) : null),
        categories: fallback?.categories ?? [],
        focalX: clampPercent(item.focalX, 50),
        focalY: clampPercent(item.focalY, 50),
        mediaScale: clampMediaScale(item.mediaScale, 100),
        mobileFocalX: clampPercent(item.mobileFocalX, 50),
        mobileFocalY: clampPercent(item.mobileFocalY, 50),
        mobileMediaScale: clampMediaScale(item.mobileMediaScale, 100),
        videoFocalX: clampPercent(item.videoFocalX, 50),
        videoFocalY: clampPercent(item.videoFocalY, 50),
        videoScale: clampMediaScale(item.videoScale, 100),
        mobileVideoFocalX: clampPercent(item.mobileVideoFocalX, 50),
        mobileVideoFocalY: clampPercent(item.mobileVideoFocalY, 50),
        mobileVideoScale: clampMediaScale(item.mobileVideoScale, 100),
        imageCrop: clampFrameCrop(item.imageCrop),
        mobileImageCrop: clampFrameCrop(item.mobileImageCrop),
        videoCrop: clampFrameCrop(item.videoCrop),
        mobileVideoCrop: clampFrameCrop(item.mobileVideoCrop),
        movieForSave: fallback ?? buildFallbackSaveMovie(item, desktopThumb),
      };
    });
  }

  // Fallback ve danh sach server, loc bo phim an va uu tien phim ghim noi bat.
  const visible = serverSlides
    .map((slide, idx) => ({
      slide,
      idx,
      ov: movieOverrides[`${slide.provider}:${slide.slug}`],
    }))
    .filter((entry) => !entry.ov?.hidden)
    .sort((a, b) => {
      const fa = a.ov?.featured ? 1 : 0;
      const fb = b.ov?.featured ? 1 : 0;
      if (fb !== fa) return fb - fa;
      return a.idx - b.idx;
    });

  return visible.map(({ slide, ov }) => {
    const detailHref = movieDetailHref(slide.provider, slide.slug);
    const defaultImg = thumbOf(slide);
    const desktopThumb = safeUrl(ov?.customPoster) || safeUrl(defaultImg);
    const fallbackPoster = safeUrl(slide.posterUrl);
    const fallbackThumb =
      fallbackPoster && fallbackPoster !== desktopThumb ? fallbackPoster : safeUrl(defaultImg);
    return {
      id: `${slide.provider}-${slide.slug}`,
      provider: slide.provider,
      slug: slide.slug,
      name: ov?.customTitle?.trim() || slide.name,
      originName: slide.originName,
      description: stripHtml(slide.content),
      desktopThumb,
      mobileThumb: desktopThumb,
      fallbackThumb,
      videoUrl: null,
      mobileVideoUrl: null,
      mobileVideoAspect: "auto",
      titleLogoUrl: resolveEffectiveTitleLogo({
        provider: slide.provider,
        slug: slide.slug,
        movieOverrides,
        movieLogos,
      }),
      watchHref: appendPlayFlag(detailHref),
      detailHref,
      badgeText: ov?.badge?.trim() || null,
      quality: slide.quality,
      lang: slide.lang,
      year: slide.year,
      episodeCurrent: slide.episodeCurrent,
      score: scoreOf(slide),
      categories: slide.categories,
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
      movieForSave: slide,
    };
  });
}
