import type { Metadata } from "next";
import { cookies, headers } from "next/headers";

import { PlacementSlot } from "@/components/ads/PlacementSlot";
import { ContinueWatching } from "@/components/library/ContinueWatching";
import { type CategoryShowcaseItem } from "@/components/movie/CategoryShowcase";
import { DynamicHomeClient, type HomeMoviePools } from "@/components/movie/DynamicHomeClient";
import { HeroBanner, type HeroSlide } from "@/components/movie/HeroBanner";
import { MovieListView } from "@/components/movie/MovieListView";
import { ErrorState } from "@/components/ui/States";
import { api, errorMessage, isUnreachable, safe } from "@/lib/api";
import { serverDetail } from "@/lib/api-server";
import {
  getBestMovieImage,
  getFallbackMovieImage,
  prioritizeMoviesForVariant,
} from "@/lib/format";
import { buildChips, readPage, readProvider } from "@/lib/nav";
import { maskExternalImageUrl, maskPublicPayload } from "@/lib/opaque-url";
import { PROVIDER_PARAM, PUBLIC_NODE5_PROVIDER } from "@/lib/provider-alias";
import { fetchPublicSeo, splitSeoKeywords } from "@/lib/seo";
import { fetchServerSiteRuntime } from "@/lib/site-config-server";
import type { MovieDetail, MovieSummary, PageResponse, ViewerRecommendations } from "@/lib/types";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

const INTERNAL_API =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

async function fetchViewerRecommendations(): Promise<ViewerRecommendations | null> {
  try {
    const [cookieStore, reqHeaders] = await Promise.all([cookies(), headers()]);
    const viewerSession = await verifyViewerCookie(cookieStore.get(VIEWER_COOKIE_NAME)?.value);
    const ua = reqHeaders.get("user-agent") ?? "";
    const res = await fetch(`${INTERNAL_API}/api/v1/auth/recommendations`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2000),
      headers: {
        ...(viewerSession?.backendToken ? { "x-viewer-token": viewerSession.backendToken } : {}),
        ...(ua ? { "user-agent": ua } : {}),
      },
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { data?: ViewerRecommendations } | null;
    return json?.data ? maskPublicPayload(json.data) : null;
  } catch {
    return null;
  }
}

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPublicSeo();
  if (!seo.fromBackend) {
    return {
      title: "VuaPhim - Trang chủ điện ảnh",
      description:
        "Trải nghiệm xem phim trực tuyến toàn màn hình với kho phim lẻ, phim bộ và anime tuyển chọn.",
    };
  }

  const ogImage = maskExternalImageUrl(seo.defaultOgImage.trim()) ?? "";
  const keywords = splitSeoKeywords(seo.keywords);
  return {
    title: { absolute: seo.defaultTitle },
    description: seo.defaultDescription,
    ...(keywords.length > 0 ? { keywords } : {}),
    alternates: {
      canonical: "/phimhay",
    },
    openGraph: {
      title: seo.defaultTitle,
      description: seo.defaultDescription,
      type: "website",
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}

const HERO_SLIDE_COUNT = 6;
const HIGH_RES_PATTERN = /4k|fhd/i;

function pickBackdrop(movies: MovieSummary[] | undefined, fallback: MovieSummary[]) {
  const source = movies && movies.length > 0 ? movies : fallback;
  const top = prioritizeMoviesForVariant(source, "landscape")[0];
  return {
    backdropSrc: top ? getBestMovieImage(top, "landscape") : null,
    fallbackSrc: top ? getFallbackMovieImage(top, "landscape") : null,
  };
}

function mergeUniqueMovies(primary: MovieSummary[], secondary: MovieSummary[]): MovieSummary[] {
  const seen = new Set<string>();
  const merged: MovieSummary[] = [];
  for (const item of [...primary, ...secondary]) {
    const key = `${item.provider}:${item.slug}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(item);
  }
  return merged;
}

function isPinnedSlideActiveNow(
  startAt: string | null | undefined,
  endAt: string | null | undefined,
  nowMs: number,
): boolean {
  if (nowMs <= 0) return true;
  if (startAt) {
    const start = Date.parse(startAt);
    if (Number.isFinite(start) && nowMs < start) return false;
  }
  if (endAt) {
    const end = Date.parse(endAt);
    if (Number.isFinite(end) && nowMs > end) return false;
  }
  return true;
}

function detailToHeroSlide(detail: MovieDetail): HeroSlide {
  return {
    id: detail.id,
    slug: detail.slug,
    name: detail.name,
    originName: detail.originName,
    posterUrl: detail.posterUrl,
    thumbUrl: detail.thumbUrl,
    year: detail.year,
    type: detail.type,
    quality: detail.quality,
    lang: detail.lang,
    time: detail.time,
    episodeCurrent: detail.episodeCurrent,
    categories: detail.categories ?? [],
    countries: detail.countries ?? [],
    tmdb: detail.tmdb ?? null,
    imdb: detail.imdb ?? null,
    provider: detail.provider,
    modifiedAt: detail.modifiedAt ?? null,
    content: detail.content ?? null,
  };
}

function pickSpotlightMovies(
  pools: MovieSummary[],
  heroSlugs: Set<string>,
): MovieSummary[] {
  const ordered = prioritizeMoviesForVariant(pools, "portrait");
  const seen = new Set<string>();
  const fresh: MovieSummary[] = [];
  const fallback: MovieSummary[] = [];

  for (const movie of ordered) {
    if (seen.has(movie.slug)) continue;
    seen.add(movie.slug);
    if (heroSlugs.has(movie.slug)) {
      fallback.push(movie);
    } else {
      fresh.push(movie);
    }
  }

  return [...fresh, ...fallback].slice(0, 2);
}

export default async function HomePage({ searchParams }: PageProps<"/phimhay">) {
  const [params, rawRuntime] = await Promise.all([
    searchParams,
    fetchServerSiteRuntime(),
  ]);
  const runtime = maskPublicPayload(rawRuntime);
  const defaultProvider = readProvider(runtime.site.defaultBrowseProvider);
  const rawSv = params.sv ?? params.provider;
  const hasExplicitProvider = Boolean((Array.isArray(rawSv) ? rawSv[0] : rawSv)?.trim());
  const provider = hasExplicitProvider ? readProvider(rawSv) : defaultProvider;
  const page = readPage(params.page);

  // Khi co ?sv=... hoac ?page>1, giu che do danh sach phan trang theo dung URL.
  if (hasExplicitProvider || page > 1) {
    let result: PageResponse<MovieSummary> | null = null;
    let failure: string | null = null;
    let unreachable = false;

    try {
      result = await api.latest({ page, limit: 24, provider });
    } catch (error) {
      failure = errorMessage(error);
      unreachable = isUnreachable(error);
    }

    if (!result) {
      return (
        <div className="px-5 pb-14 pt-20 sm:px-8 md:pt-8 lg:px-12">
          <ErrorState
            message={failure ?? "Không tải được danh sách phim."}
            unreachable={unreachable}
          />
        </div>
      );
    }

    return (
      <MovieListView
        title="Phim mới cập nhật"
        page={result}
        basePath="/phimhay"
        chips={buildChips("/phimhay", provider)}
        query={{ [PROVIDER_PARAM]: hasExplicitProvider ? provider : undefined }}
        beforeContent={<ContinueWatching />}
      />
    );
  }

  let latest: PageResponse<MovieSummary> | null = null;
  let failure: string | null = null;
  let unreachable = false;

  const [primaryResult, cmsLatest, recommendations] = await Promise.all([
    api
      .latest({ page: 1, limit: 24, provider: defaultProvider })
      .then((data) => ({ data, error: null as unknown }))
      .catch((error: unknown) => ({ data: null, error })),
    safe(api.latest({ page: 1, limit: 12, provider: PUBLIC_NODE5_PROVIDER }), null),
    fetchViewerRecommendations(),
  ]);

  latest = primaryResult.data;
  if (!latest && primaryResult.error) {
    failure = errorMessage(primaryResult.error);
    unreachable = isUnreachable(primaryResult.error);
  }

  if (!latest) {
    return (
      <div className="px-5 pb-14 pt-20 sm:px-8 md:pt-8 lg:px-12">
        <ErrorState
          message={failure ?? "Không tải được danh sách phim."}
          unreachable={unreachable}
        />
      </div>
    );
  }

  const combinedLatest = mergeUniqueMovies(cmsLatest?.items ?? [], latest.items);

  // Nap song song cac danh muc, the loai, xu huong va chi tiet phim Hero (bao gom slide ghim trong Studio).
  const heroCandidates = latest.items.slice(0, HERO_SLIDE_COUNT);
  const candidateKeys = new Set(heroCandidates.map((item) => `${item.provider}:${item.slug}`));
  const pinnedTargets: Array<{ slug: string; provider: string }> = [];
  for (const slide of runtime.studio.hero.slides) {
    if (!slide.enabled || !slide.slug?.trim()) continue;
    if (!isPinnedSlideActiveNow(slide.startAt, slide.endAt, runtime.serverNowMs)) continue;
    const slideProvider = slide.provider?.trim() || defaultProvider;
    const slideSlug = slide.slug.trim();
    const key = `${slideProvider}:${slideSlug}`;
    if (candidateKeys.has(key)) continue;
    candidateKeys.add(key);
    pinnedTargets.push({ slug: slideSlug, provider: slideProvider });
  }

  const topRecSlug = recommendations?.effectiveGenres?.[0];
  const presetSlugs = new Set([
    "latest",
    "trending",
    "phim-bo",
    "phim-le",
    "theater",
    "hoat-hinh",
    "hanh-dong",
    "kinh-di",
    "tinh-cam",
  ]);
  const needExtraRec = Boolean(topRecSlug && !presetSlugs.has(topRecSlug));

  const [
    top10Res,
    trendingItems,
    seriesPage,
    singlePage,
    theaterPage,
    animePage,
    actionPage,
    horrorPage,
    romancePage,
    extraRecPage,
    ...detailResults
  ] = await Promise.all([
    safe(api.top10(), null),
    safe(api.trending({ limit: 18 }), []),
    safe(api.listByType("phim-bo", { page: 1, limit: 18, provider: defaultProvider }), null),
    safe(api.listByType("phim-le", { page: 1, limit: 18, provider: defaultProvider }), null),
    safe(
      api.listByType("phim-le", {
        page: 1,
        limit: 18,
        sortField: "year",
        sortType: "desc",
        provider: defaultProvider,
      }),
      null,
    ),
    safe(api.listByType("hoat-hinh", { page: 1, limit: 18, provider: defaultProvider }), null),
    safe(api.listByCategory("hanh-dong", { page: 1, limit: 12, provider: defaultProvider }), null),
    safe(api.listByCategory("kinh-di", { page: 1, limit: 12, provider: defaultProvider }), null),
    safe(api.listByCategory("tinh-cam", { page: 1, limit: 12, provider: defaultProvider }), null),
    needExtraRec && topRecSlug
      ? safe(api.listByCategory(topRecSlug, { page: 1, limit: 12, provider: defaultProvider }), null)
      : Promise.resolve(null),
    ...heroCandidates.map((item) => safe(serverDetail(item.slug, item.provider), null)),
    ...pinnedTargets.map((item) => safe(serverDetail(item.slug, item.provider), null)),
  ]);

  const heroDetails = detailResults.slice(0, heroCandidates.length);
  const pinnedDetails = detailResults.slice(heroCandidates.length);

  const heroSlides: HeroSlide[] = [
    ...heroCandidates.map((item, index) => {
      const detail = heroDetails[index];
      return {
        ...item,
        content: detail?.content ?? null,
        categories: detail?.categories?.length ? detail.categories : item.categories,
        tmdb: detail?.tmdb ?? item.tmdb,
        imdb: detail?.imdb ?? item.imdb,
      };
    }),
    ...pinnedDetails
      .filter((detail): detail is MovieDetail => detail !== null)
      .map(detailToHeroSlide),
  ];

  const highResMovies = combinedLatest.filter((movie) =>
    HIGH_RES_PATTERN.test(movie.quality ?? ""),
  );

  const categoryItems: CategoryShowcaseItem[] = [
    {
      id: "4k",
      title: "Phim 4K",
      href: "/duyet?sortField=year",
      count: highResMovies.length,
      ...pickBackdrop(highResMovies, combinedLatest),
    },
    {
      id: "phim-le",
      title: "Phim lẻ",
      href: "/danh-sach/phim-le",
      count: singlePage?.meta.totalItems ?? 0,
      ...pickBackdrop(singlePage?.items, latest.items),
    },
    {
      id: "phim-bo",
      title: "Phim bộ",
      href: "/danh-sach/phim-bo",
      count: seriesPage?.meta.totalItems ?? 0,
      ...pickBackdrop(seriesPage?.items, latest.items),
    },
    {
      id: "hanh-dong",
      title: "Hành Động",
      href: "/the-loai/hanh-dong",
      count: actionPage?.meta.totalItems ?? 0,
      ...pickBackdrop(actionPage?.items, latest.items),
    },
    {
      id: "kinh-di",
      title: "Kinh Dị",
      href: "/the-loai/kinh-di",
      count: horrorPage?.meta.totalItems ?? 0,
      ...pickBackdrop(horrorPage?.items, latest.items),
    },
    {
      id: "tinh-cam",
      title: "Tình Cảm",
      href: "/the-loai/tinh-cam",
      count: romancePage?.meta.totalItems ?? 0,
      ...pickBackdrop(romancePage?.items, latest.items),
    },
  ];

  const heroSlugs = new Set(heroCandidates.map((item) => item.slug));

  const pools: HomeMoviePools = {
    latest: combinedLatest,
    trending: trendingItems.length > 0 ? trendingItems.map((entry) => entry.movie) : combinedLatest,
    "phim-bo": seriesPage?.items ?? [],
    "phim-le": singlePage?.items ?? [],
    theater: theaterPage?.items ?? [],
    "hoat-hinh": animePage?.items ?? [],
    "hanh-dong": actionPage?.items ?? [],
    "kinh-di": horrorPage?.items ?? [],
    "tinh-cam": romancePage?.items ?? [],
    ...(topRecSlug && extraRecPage?.items ? { [topRecSlug]: extraRecPage.items } : {}),
  };
  const spotlightMovies = pickSpotlightMovies(
    [
      ...(singlePage?.items ?? []),
      ...(seriesPage?.items ?? []),
      ...(actionPage?.items ?? []),
      ...combinedLatest,
    ],
    heroSlugs,
  );

  return (
    <div className="pb-16">
      <HeroBanner slides={heroSlides} />

      <PlacementSlot
        placement="header_banner"
        className="px-5 pt-6 sm:px-8 lg:px-12 xl:px-[calc(3rem+var(--ad-safe-x,0px))]"
      />

      <DynamicHomeClient
        pools={pools}
        categoryItems={categoryItems}
        spotlightMovies={spotlightMovies}
        top10Initial={top10Res}
        recommendations={recommendations}
      />
    </div>
  );
}
