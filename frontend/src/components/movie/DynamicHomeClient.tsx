"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";

import { InlineAdRow, PlacementSlot } from "@/components/ads/PlacementSlot";
import {
  DEFAULT_STUDIO,
  useOptionalSiteRuntime,
  type HomeSectionConfig,
  type MovieOverride,
  type ThemeStylingConfig,
} from "@/components/ads/SiteRuntimeProvider";
import { ContinueWatching } from "@/components/library/ContinueWatching";
import { CategoryShowcase, type CategoryShowcaseItem } from "@/components/movie/CategoryShowcase";
import { CommunityHighlightsSection } from "@/components/movie/CommunityHighlightsSection";
import { FeaturedSpotlightStrip } from "@/components/movie/FeaturedSpotlightStrip";
import { MovieCarousel } from "@/components/movie/MovieCarousel";
import { CommunityPollWidget } from "@/components/watch/CommunityWidgets";
import { prioritizeMoviesForVariant, type MovieImageVariant } from "@/lib/format";
import type { MovieSummary, Top10PublicResponse, TrendingMovieItem, ViewerRecommendations } from "@/lib/types";

export interface HomeMoviePools {
  latest: MovieSummary[];
  trending: MovieSummary[];
  "phim-bo": MovieSummary[];
  "phim-le": MovieSummary[];
  theater: MovieSummary[];
  "hoat-hinh": MovieSummary[];
  "hanh-dong"?: MovieSummary[];
  "kinh-di"?: MovieSummary[];
  "tinh-cam"?: MovieSummary[];
  [extraSlug: string]: MovieSummary[] | undefined;
}

interface DynamicHomeClientProps {
  pools: HomeMoviePools;
  categoryItems: CategoryShowcaseItem[];
  spotlightMovies: MovieSummary[];
  top10Initial?: Top10PublicResponse | null;
  sectionsOverride?: HomeSectionConfig[];
  themeOverride?: ThemeStylingConfig;
  recommendations?: ViewerRecommendations | null;
}

const DEFAULT_HREF_BY_SOURCE: Record<string, string> = {
  latest: "/duyet",
  trending: "/duyet",
  "phim-bo": "/danh-sach/phim-bo",
  "phim-le": "/danh-sach/phim-le",
  theater: "/danh-sach/phim-le?sortField=year",
  "hoat-hinh": "/danh-sach/hoat-hinh",
  "hanh-dong": "/the-loai/hanh-dong",
  "kinh-di": "/the-loai/kinh-di",
  "tinh-cam": "/the-loai/tinh-cam",
};

function resolveRecommendedMovies(
  pools: HomeMoviePools,
  genres: string[],
): { movies: MovieSummary[]; href: string | undefined } {
  if (!genres.length) {
    return { movies: pools.trending.length > 0 ? pools.trending : pools.latest, href: "/duyet" };
  }
  const seen = new Set<string>();
  const matched: MovieSummary[] = [];
  const allLists = Object.values(pools);

  for (const slug of genres) {
    const direct = pools[slug];
    if (direct) {
      for (const m of direct) {
        const key = `${m.provider}:${m.slug}`;
        if (!seen.has(key)) {
          seen.add(key);
          matched.push(m);
        }
      }
    }
    for (const list of allLists) {
      if (!list) continue;
      for (const m of list) {
        const key = `${m.provider}:${m.slug}`;
        if (seen.has(key)) continue;
        if (m.categories?.some((c) => c.slug === slug)) {
          seen.add(key);
          matched.push(m);
        }
      }
    }
  }

  const first = genres[0];
  const href = first ? DEFAULT_HREF_BY_SOURCE[first] ?? `/the-loai/${first}` : "/duyet";
  return {
    movies: matched.length > 0 ? matched : pools.trending,
    href,
  };
}

function resolvePoolAndHref(
  pools: HomeMoviePools,
  section: HomeSectionConfig,
): { sourceMovies: MovieSummary[]; href: string | undefined } {
  const rawSource = (section.sourceType || section.pool || "latest").trim();
  const catSlug = rawSource.startsWith("category:")
    ? rawSource.slice("category:".length).trim()
    : "";
  const poolKey = (catSlug || rawSource) as keyof HomeMoviePools;

  let matched = pools[poolKey];
  if (!matched && catSlug) {
    const seen = new Set<string>();
    const combined: MovieSummary[] = [];
    const allLists: Array<MovieSummary[] | undefined> = [
      pools.latest,
      pools.trending,
      pools["phim-bo"],
      pools["phim-le"],
      pools.theater,
      pools["hoat-hinh"],
      pools["hanh-dong"],
      pools["kinh-di"],
      pools["tinh-cam"],
    ];
    for (const list of allLists) {
      if (!list) continue;
      for (const movie of list) {
        const key = `${movie.provider}:${movie.slug}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (movie.categories?.some((cat) => cat.slug === catSlug)) {
          combined.push(movie);
        }
      }
    }
    matched = combined;
  }

  const href =
    section.href?.trim() ||
    (catSlug ? `/the-loai/${catSlug}` : DEFAULT_HREF_BY_SOURCE[poolKey]) ||
    undefined;

  return {
    sourceMovies: matched && matched.length > 0 ? matched : pools.latest,
    href,
  };
}

function filterAndOrderMovies(
  source: MovieSummary[],
  variant: MovieImageVariant,
  movieOverrides: Record<string, MovieOverride>,
): MovieSummary[] {
  const visible = source.filter(
    (movie) => !movieOverrides[`${movie.provider}:${movie.slug}`]?.hidden,
  );
  const prioritized = prioritizeMoviesForVariant(visible, variant);
  const featured: MovieSummary[] = [];
  const normal: MovieSummary[] = [];
  for (const movie of prioritized) {
    if (movieOverrides[`${movie.provider}:${movie.slug}`]?.featured) {
      featured.push(movie);
    } else {
      normal.push(movie);
    }
  }
  return [...featured, ...normal];
}

function stableSlugRank(slug: string, salt: string): number {
  let h = 2166136261;
  const input = `${salt}:${slug}`;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Dao thu tu phim theo hash on dinh (khong lech hydration SSR/Client), uu tien phim duoc Admin ghim. */
function shuffleSpotlightDeterministic(
  movies: MovieSummary[],
  movieOverrides: Record<string, MovieOverride>,
  salt: string,
): MovieSummary[] {
  const featured: MovieSummary[] = [];
  const rest: MovieSummary[] = [];
  for (const movie of movies) {
    if (movieOverrides[`${movie.provider}:${movie.slug}`]?.featured) {
      featured.push(movie);
    } else {
      rest.push(movie);
    }
  }
  rest.sort((a, b) => stableSlugRank(a.slug, salt) - stableSlugRank(b.slug, salt));
  return [...featured, ...rest];
}

function toTrendingItems(
  movies: MovieSummary[],
  movieOverrides: Record<string, MovieOverride>,
  excludeSlugs: Set<string>,
  limit = 12,
): TrendingMovieItem[] {
  const out: TrendingMovieItem[] = [];
  const localSeen = new Set<string>();
  for (const movie of movies) {
    const normSlug = movie.slug?.trim().toLowerCase();
    if (!normSlug || excludeSlugs.has(normSlug) || localSeen.has(normSlug)) continue;
    const key = `${movie.provider}:${movie.slug}`;
    if (movieOverrides[key]?.hidden) continue;
    localSeen.add(normSlug);
    out.push({
      rank: out.length + 1,
      views: 0,
      periodViews: 0,
      featured: Boolean(movieOverrides[key]?.featured),
      movie,
    });
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * Trang chu dong (Live Sync): sap xep, bat/tat, doi bien the & xen ke quang cao
 * cac khoi noi dung dua tren `studio.sections` va `movieOverrides`.
 */
export function DynamicHomeClient({
  pools,
  categoryItems,
  spotlightMovies,
  top10Initial = null,
  sectionsOverride,
  themeOverride,
  recommendations,
}: DynamicHomeClientProps) {
  const runtime = useOptionalSiteRuntime();

  const sections = sectionsOverride ?? runtime?.studio.sections ?? DEFAULT_STUDIO.sections;
  const theme = themeOverride ?? runtime?.studio.theme ?? DEFAULT_STUDIO.theme;
  const top10Studio = runtime?.studio.top10;
  const movieOverrides = useMemo(
    () => runtime?.movieOverrides ?? {},
    [runtime?.movieOverrides],
  );
  const [liveTop10, setLiveTop10] = useState<Top10PublicResponse | null>(top10Initial);
  const [slotEpoch, setSlotEpoch] = useState(0);
  const initialVersionRef = useRef(runtime?.configVersion ?? 0);

  // Tu dong xoay cap phim spotlight moi 30 phut (1_800_000 ms), tranh lech hydration SSR/Client.
  useEffect(() => {
    const syncSlot = () => {
      const next = Math.floor(Date.now() / 1_800_000);
      setSlotEpoch((prev) => (prev === next ? prev : next));
    };
    const initTimer = window.setTimeout(syncSlot, 0);
    const intervalTimer = window.setInterval(syncSlot, 60_000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(intervalTimer);
    };
  }, []);

  useEffect(() => {
    const curVer = runtime?.configVersion ?? 0;
    if (!curVer || curVer === initialVersionRef.current) return;
    initialVersionRef.current = curVer;
    let cancelled = false;
    async function refreshTop10() {
      try {
        const res = await fetch("/api/public/top10", { cache: "no-store" });
        if (!cancelled && res.ok) {
          const json = (await res.json()) as { data?: Top10PublicResponse };
          if (json?.data) setLiveTop10(json.data);
        }
      } catch {
        // Giu du lieu hien co neu mang tam ngat.
      }
    }
    void refreshTop10();
    return () => {
      cancelled = true;
    };
  }, [runtime?.configVersion]);

  const top10RankNotes = useMemo(() => {
    const notes: Record<string, string> = {};
    for (const item of liveTop10?.items ?? []) {
      if (item.note && item.movie) {
        notes[`${item.movie.provider}:${item.movie.slug}`] = item.note;
      }
    }
    return notes;
  }, [liveTop10]);

  const effectiveRecommendations = recommendations ?? null;

  const activeSections = useMemo(() => {
    const sorted = [...sections].filter((sec) => sec.enabled).sort((a, b) => a.order - b.order);
    const hasConfiguredRecommended = sections.some((sec) => sec.type === "recommended");
    if (
      !hasConfiguredRecommended &&
      Boolean(effectiveRecommendations?.effectiveGenres?.length)
    ) {
      const continueIdx = sorted.findIndex((sec) => sec.type === "continue_watching");
      const injected: HomeSectionConfig = {
        id: "sec-recommended-auto",
        type: "recommended",
        title: "Có thể bạn quan tâm",
        sourceType: "recommended",
        variant: "portrait",
        numbered: false,
        limit: 12,
        enabled: true,
        order: 2,
        adId: null,
      };
      const next = [...sorted];
      next.splice(continueIdx >= 0 ? continueIdx + 1 : 0, 0, injected);
      return next;
    }
    return sorted;
  }, [effectiveRecommendations, sections]);

  const orderedSpotlight = useMemo<TrendingMovieItem[]>(() => {
    const filtered = filterAndOrderMovies(spotlightMovies, "landscape", movieOverrides);
    const trendingSource =
      liveTop10 && liveTop10.items.length > 0
        ? liveTop10.items.map((item, idx) => ({
            rank: idx + 1,
            views: item.views ?? 0,
            periodViews: item.views ?? 0,
            featured: true,
            movie: item.movie,
          }))
        : [];
    const seen = new Set<string>();
    const combined: TrendingMovieItem[] = [];
    for (const entry of trendingSource) {
      if (!entry.movie || movieOverrides[`${entry.movie.provider}:${entry.movie.slug}`]?.hidden) {
        continue;
      }
      const key = `${entry.movie.provider}:${entry.movie.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push({ ...entry, rank: combined.length + 1 });
    }
    for (const m of filtered) {
      const key = `${m.provider}:${m.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push({
        rank: combined.length + 1,
        views: 0,
        periodViews: 0,
        featured: Boolean(movieOverrides[key]?.featured),
        movie: m,
      });
    }
    return combined.slice(0, 12);
  }, [spotlightMovies, movieOverrides, liveTop10]);
  const { leftSpotlight, rightSpotlight, rightIsHorror } = useMemo(() => {
    const fallbackMovies = orderedSpotlight.map((entry) => entry.movie);
    const seriesPool = pools["phim-bo"] ?? [];
    const rawSeries = filterAndOrderMovies(
      seriesPool.length > 0 ? seriesPool : fallbackMovies,
      "landscape",
      movieOverrides,
    );
    const shuffledSeries = shuffleSpotlightDeterministic(
      [...rawSeries, ...fallbackMovies],
      movieOverrides,
      `spotlight-left-series:${slotEpoch}`,
    );
    const leftItems = toTrendingItems(shuffledSeries, movieOverrides, new Set<string>(), 12);
    const leftSlugs = new Set(
      leftItems.map((entry) => entry.movie.slug.trim().toLowerCase()).filter(Boolean),
    );

    // Uu tien phim kinh di cho banner phai; neu thieu se bu bang phim bo/noi bat con lai va loc trung slug tuyet doi.
    const directHorror = pools["kinh-di"] ?? [];
    const matchedHorror: MovieSummary[] = [...directHorror];
    if (matchedHorror.length < 4) {
      for (const list of Object.values(pools)) {
        if (!list) continue;
        for (const m of list) {
          if (m.categories?.some((c) => c.slug === "kinh-di")) {
            matchedHorror.push(m);
          }
        }
      }
    }
    const filteredHorror = filterAndOrderMovies(matchedHorror, "landscape", movieOverrides);
    const shuffledHorror = shuffleSpotlightDeterministic(
      filteredHorror,
      movieOverrides,
      `spotlight-right-horror:${slotEpoch}`,
    );
    const horrorCandidates = toTrendingItems(shuffledHorror, movieOverrides, leftSlugs, 12);
    const useHorror = horrorCandidates.length >= 3;

    const rightSource = useHorror
      ? [...shuffledHorror, ...shuffledSeries]
      : shuffleSpotlightDeterministic(
          [...rawSeries, ...fallbackMovies],
          movieOverrides,
          `spotlight-right-series:${slotEpoch}`,
        );
    const rightItems = toTrendingItems(rightSource, movieOverrides, leftSlugs, 12);

    return {
      leftSpotlight: leftItems,
      rightSpotlight: rightItems,
      rightIsHorror: useHorror,
    };
  }, [orderedSpotlight, pools, movieOverrides, slotEpoch]);
  const firstSpotlightId = useMemo(
    () => activeSections.find((s) => s.type === "spotlight")?.id ?? null,
    [activeSections],
  );
  const firstCarouselId = useMemo(
    () => activeSections.find((s) => s.type === "carousel" || s.type === "recommended")?.id ?? null,
    [activeSections],
  );
  const communityAnchorId = useMemo(
    () =>
      activeSections.find(
        (s) => s.id === "sec-phim-bo" || s.sourceType === "phim-bo",
      )?.id ?? null,
    [activeSections],
  );
  const midDoubleAnchorId = useMemo(
    () =>
      activeSections.find(
        (s) => s.id === "sec-phim-le" || s.sourceType === "phim-le",
      )?.id ?? null,
    [activeSections],
  );
  const hasExplicitCommunitySection = useMemo(
    () => sections.some((s) => s.type === "community_highlights"),
    [sections],
  );

  return (
    <div className="relative z-10 mt-2 space-y-10 px-5 pt-4 sm:mt-4 sm:px-8 lg:px-12 xl:px-[calc(3rem+var(--ad-safe-x,0px))] 2xl:px-[calc(4.5rem+var(--ad-safe-x,0px))]">
      <CommunityPollWidget placement="home" />
      {activeSections.map((section) => {
        if (section.type === "community_highlights") {
          return (
            <CommunityHighlightsSection
              key={section.id}
              pools={pools}
              title={section.title}
            />
          );
        }

        const injectCommunityBefore =
          !hasExplicitCommunitySection && communityAnchorId === section.id;

        if (section.type === "categories") {
          return (
            <Fragment key={section.id}>
              <CategoryShowcase
                items={categoryItems}
                title={section.title}
              />
              <PlacementSlot placement="sponsor_row" />
            </Fragment>
          );
        }

        if (section.type === "continue_watching") {
          return (
            <ContinueWatching
              key={section.id}
              limit={section.limit > 0 ? section.limit : 12}
              title={section.title}
            />
          );
        }

        if (section.type === "spotlight") {
          // Chi hien thi toi da 1 khoi spotlight kep tren trang chu du Studio bat nhieu muc spotlight.
          if (section.id !== firstSpotlightId) return null;
          if (leftSpotlight.length === 0 && rightSpotlight.length === 0) return null;
          const customTitle = section.title?.trim();
          const leftTitle =
            customTitle && customTitle !== "Nổi bật & Nhiều lượt xem"
              ? customTitle
              : "Phim bộ nổi bật";
          const rightTitle = rightIsHorror ? "Phim kinh dị" : "Tuyển chọn phim bộ";
          const rightSubtitle = rightIsHorror
            ? "Kịch tính, rùng rợn và đầy bất ngờ"
            : "Những bộ phim nhiều tập đáng xem tiếp theo";
          const rightHref = rightIsHorror ? "/the-loai/kinh-di" : "/danh-sach/phim-bo";
          return (
            <Fragment key={section.id}>
              <div className="mb-8 grid grid-cols-1 gap-4 lg:grid-cols-2">
                {leftSpotlight.length > 0 && (
                  <FeaturedSpotlightStrip
                    items={leftSpotlight}
                    title={leftTitle}
                    subtitle="Tuyển tập phim bộ hấp dẫn cập nhật mới"
                    viewAllHref="/danh-sach/phim-bo"
                    compact
                    hideMarquee
                  />
                )}
                {rightSpotlight.length > 0 && (
                  <FeaturedSpotlightStrip
                    items={rightSpotlight}
                    title={rightTitle}
                    subtitle={rightSubtitle}
                    viewAllHref={rightHref}
                    compact
                    hideMarquee
                  />
                )}
              </div>
              <PlacementSlot placement="mid_leaderboard" />
            </Fragment>
          );
        }

        if (section.type === "ad_row") {
          return <InlineAdRow key={section.id} adId={section.adId ?? undefined} />;
        }

        if (section.type === "recommended") {
          const genres = effectiveRecommendations?.effectiveGenres ?? [];
          const { movies: rawRec, href } = resolveRecommendedMovies(pools, genres);
          const effectiveVariant: MovieImageVariant =
            section.variant === "featured-portrait" || theme.cardStyle === "featured-portrait"
              ? "featured-portrait"
              : "portrait";
          const limit = section.limit > 0 ? section.limit : 12;
          const movies = filterAndOrderMovies(rawRec, effectiveVariant, movieOverrides).slice(0, limit);
          if (movies.length === 0) return null;
          const recTitle =
            !section.title.trim() || section.title === "Đề xuất theo gu của bạn"
              ? "Có thể bạn quan tâm"
              : section.title;
          const cleanPersonaLabel = effectiveRecommendations?.personalityLabel
            ?.replace(/\s*·\s*(?:Xem qua điện thoại|Màn hình lớn PC|Đa thiết bị)/gi, "")
            .trim();
          return (
            <div key={section.id} className="space-y-2">
              {cleanPersonaLabel && (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                  <span className="rounded-full border border-brand/35 bg-brand/12 px-2.5 py-0.5 font-semibold text-brand">
                    {cleanPersonaLabel}
                  </span>
                  {effectiveRecommendations?.customBannerNote && (
                    <span>{effectiveRecommendations.customBannerNote}</span>
                  )}
                </div>
              )}
              <MovieCarousel
                title={recTitle}
                variant={effectiveVariant}
                numbered={Boolean(section.numbered)}
                href={href}
                movies={movies}
                priorityFirst={section.id === firstCarouselId}
              />
            </div>
          );
        }

        const isTop10Section =
          section.id === "sec-trending" || (section.sourceType || section.pool) === "trending";
        const top10ManagedEnabled = top10Studio?.enabled ?? liveTop10?.enabled ?? true;
        if (isTop10Section && !top10ManagedEnabled) {
          return null;
        }
        const effectiveTop10Movies =
          isTop10Section && liveTop10 && liveTop10.items.length > 0
            ? liveTop10.items
                .map((entry) => entry.movie)
                .filter((m) => !movieOverrides[`${m.provider}:${m.slug}`]?.hidden)
            : null;
        const { sourceMovies, href } = resolvePoolAndHref(pools, section);
        const effectiveVariant: MovieImageVariant =
          theme.cardStyle === "featured-portrait" || section.variant === "featured-portrait"
            ? "featured-portrait"
            : "portrait";
        const limit = section.limit > 0 ? section.limit : 18;
        const movies = (
          effectiveTop10Movies ??
          filterAndOrderMovies(sourceMovies, effectiveVariant, movieOverrides)
        ).slice(0, limit);

        if (movies.length === 0) return null;

        const sectionTitle =
          isTop10Section && (top10Studio?.title || liveTop10?.title)
            ? top10Studio?.title || liveTop10?.title || section.title
            : section.title;
        const sectionSubtitle = isTop10Section
          ? top10Studio?.subtitle || liveTop10?.subtitle
          : undefined;

        return (
          <Fragment key={section.id}>
            <div className={injectCommunityBefore ? "space-y-10" : undefined}>
              {injectCommunityBefore && <CommunityHighlightsSection pools={pools} />}
              <MovieCarousel
                title={sectionTitle}
                subtitle={sectionSubtitle}
                variant={effectiveVariant}
                numbered={Boolean(section.numbered)}
                href={href}
                movies={movies}
                rankNotes={isTop10Section ? top10RankNotes : undefined}
                priorityFirst={section.id === firstCarouselId}
              />
            </div>
            {midDoubleAnchorId === section.id && <PlacementSlot placement="mid_double" />}
          </Fragment>
        );
      })}
      {!hasExplicitCommunitySection && !communityAnchorId && (
        <CommunityHighlightsSection pools={pools} />
      )}
      <PlacementSlot placement="bottom_double" />
      <PlacementSlot placement="catfish_bottom" />
    </div>
  );
}
