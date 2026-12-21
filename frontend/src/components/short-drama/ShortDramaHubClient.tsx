"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { ChipBar, type Chip } from "@/components/movie/ChipBar";
import { HeroBanner } from "@/components/movie/HeroBanner";
import { MovieCarousel } from "@/components/movie/MovieCarousel";
import { MovieGrid } from "@/components/movie/MovieGrid";
import { Pagination } from "@/components/movie/Pagination";
import { PosterMarqueeBackdrop } from "@/components/movie/PosterMarqueeBackdrop";
import { ShortDramaSearchBar } from "@/components/short-drama/ShortDramaSearchBar";
import { ScrollRevealHeading } from "@/components/ui/ScrollRevealHeading";
import { EmptyState } from "@/components/ui/States";
import type { ShortDramaHubPayload, ShortDramaRankEntry } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { movieInfoHref } from "@/lib/movie-routes";
import { PUBLIC_DEFAULT_PROVIDER, PUBLIC_SHORT_PROVIDER } from "@/lib/provider-alias";
import { DEFAULT_STUDIO } from "@/lib/studio-types";
import type { MovieSummary, PageResponse } from "@/lib/types";

type ShortRankTab = "most_viewed" | "latest" | "ai_anime";

interface NormalizedRankItem {
  rank: number;
  slug: string;
  provider: string;
  title: string;
  backdropUrl: string | null;
  views: number;
  episodeLabel: string | null;
  lang: string | null;
  badge: string | null;
}

function normalizeRankList(
  entries: ShortDramaRankEntry[] | MovieSummary[] | undefined,
  fallbackMovies: MovieSummary[],
): NormalizedRankItem[] {
  const source = entries && entries.length > 0 ? entries : fallbackMovies;
  const out: NormalizedRankItem[] = [];
  for (let i = 0; i < source.length; i += 1) {
    const raw = source[i] as ShortDramaRankEntry;
    const m = raw.movie ?? (raw as unknown as MovieSummary);
    const slug = (m?.slug || raw.slug || "").trim();
    const title = (m?.name || raw.title || raw.name || "").trim();
    if (!slug || !title) continue;
    const provider = (m?.provider || raw.provider || PUBLIC_SHORT_PROVIDER).trim();
    const views =
      typeof raw.views === "number" && raw.views > 0
        ? raw.views
        : typeof raw.periodViews === "number" && raw.periodViews > 0
          ? raw.periodViews
          : 0;
    out.push({
      rank: typeof raw.rank === "number" && raw.rank > 0 ? raw.rank : i + 1,
      slug,
      provider,
      title,
      backdropUrl: m?.thumbUrl || m?.posterUrl || raw.thumbUrl || raw.posterUrl || null,
      views,
      episodeLabel: m?.episodeCurrent || raw.episodeCurrent || raw.duration || null,
      lang: m?.lang || raw.lang || null,
      badge: raw.badge || raw.categoryLabel || m?.quality || raw.quality || null,
    });
    if (out.length >= 10) break;
  }
  return out;
}

function rankAccentClass(rank: number): string {
  if (rank === 1) return "text-brand drop-shadow-[0_0_10px_rgba(201,164,92,0.45)]";
  if (rank === 2) return "text-slate-200";
  if (rank === 3) return "text-amber-500";
  return "text-muted/70";
}

interface ShortDramaHubClientProps {
  initialHub: ShortDramaHubPayload | null;
  initialPage: PageResponse<MovieSummary>;
  genres: Array<{ slug: string; name: string; total: number }>;
  activeCategory?: string;
  activeSort?: "latest" | "most_viewed";
}

/**
 * Trang Phim Ngan chuan OTT dong bo mau sac & hieu ung 4 mua cua website:
 * - Tang 1: HeroBanner (ho tro Admin Phim Ngan Studio)
 * - Tang 2: Thanh tim kiem nhanh rieng cho >51.000 Phim Ngan
 * - Tang 3: Bo cuc 2 cot (trai: Carousel + Kho loc the loai day du; phai sticky: BXH 3 tab)
 */
export function ShortDramaHubClient({
  initialHub,
  initialPage,
  genres,
  activeCategory,
  activeSort,
}: ShortDramaHubClientProps) {
  const { studio, configVersion } = useSiteRuntime();
  const [hub, setHub] = useState<ShortDramaHubPayload | null>(initialHub);
  const [rankTab, setRankTab] = useState<ShortRankTab>("most_viewed");
  const [failedBackdrops, setFailedBackdrops] = useState<Record<string, true>>({});
  const rankListRef = useRef<HTMLOListElement>(null);
  const syncedVersionRef = useRef(configVersion);

  useEffect(() => {
    if (configVersion <= 0 || configVersion <= syncedVersionRef.current) return;
    syncedVersionRef.current = configVersion;
    let cancelled = false;
    async function syncLive() {
      try {
        const res = await fetch("/api/short-dramas/hub", { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { data?: ShortDramaHubPayload };
        if (!cancelled && body?.data) setHub(body.data);
      } catch {
        // Giu du lieu hien tai neu tam mat ket noi
      }
    }
    void syncLive();
    return () => {
      cancelled = true;
    };
  }, [configVersion]);

  useEffect(() => {
    const listEl = rankListRef.current;
    if (!listEl || typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const items = Array.from(listEl.querySelectorAll<HTMLElement>("[data-short-rank-item]"));
    if (items.length === 0) return;

    let cancelled = false;
    let ctx: { revert: () => void } | null = null;
    void import("gsap").then((mod) => {
      if (cancelled) return;
      const gsap = mod.gsap ?? mod.default;
      gsap.killTweensOf(items);
      ctx = gsap.context(() => {
        gsap.fromTo(
          items,
          { x: 10, autoAlpha: 0 },
          {
            x: 0,
            autoAlpha: 1,
            duration: 0.28,
            stagger: 0.03,
            ease: "power2.out",
            clearProps: "transform,opacity,visibility",
          },
        );
      }, listEl);
    });
    return () => {
      cancelled = true;
      ctx?.revert();
    };
  }, [rankTab]);

  const shortHeroStudio = useMemo(() => {
    const studioHero = studio.shortDramaStudio?.hero;
    const baseHero =
      studioHero ??
      hub?.heroStudio ??
      hub?.hero ??
      DEFAULT_STUDIO.shortDramaStudio?.hero ??
      DEFAULT_STUDIO.hero;
    const rawSlides =
      studioHero?.slides && studioHero.slides.length > 0
        ? studioHero.slides
        : baseHero.slides && baseHero.slides.length > 0
          ? baseHero.slides
          : hub?.heroSlides ?? studio.shortDramaStudio?.heroSlides ?? [];
    const normalizedSlides = rawSlides.map((slide) => {
      const p = (slide.provider || "").trim().toLowerCase();
      if (!p || p === PUBLIC_DEFAULT_PROVIDER || p === "kkphim") {
        return { ...slide, provider: PUBLIC_SHORT_PROVIDER };
      }
      return slide;
    });
    return {
      ...DEFAULT_STUDIO.hero,
      ...baseHero,
      displayMode: (studio.shortDramaStudio?.heroDisplayMode ??
        baseHero.displayMode ??
        "slider") as "slider" | "static" | "video",
      autoplay: studio.shortDramaStudio?.heroAutoplay ?? baseHero.autoplay ?? true,
      mutedByDefault:
        studio.shortDramaStudio?.heroMutedByDefault ?? baseHero.mutedByDefault ?? true,
      loop: studio.shortDramaStudio?.heroLoop ?? baseHero.loop ?? true,
      slides: normalizedSlides,
    };
  }, [hub?.hero, hub?.heroSlides, hub?.heroStudio, studio.shortDramaStudio]);

  const heroFallbackMovies = useMemo<Array<MovieSummary & { content?: string | null }>>(() => {
    const candidates = [
      ...(hub?.heroDetails ?? []),
      ...(hub?.heroMovies ?? []),
      ...(hub?.mostViewed ?? []),
      ...(hub?.latestUpdated ?? []),
      ...initialPage.items,
    ];
    const seen = new Set<string>();
    const out: Array<MovieSummary & { content?: string | null }> = [];
    for (const item of candidates) {
      if (!item?.slug) continue;
      const provider = item.provider || PUBLIC_SHORT_PROVIDER;
      const key = `${provider}:${item.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ ...item, provider });
      if (out.length >= 10) break;
    }
    return out;
  }, [hub?.heroDetails, hub?.heroMovies, hub?.latestUpdated, hub?.mostViewed, initialPage.items]);

  const hubLatestUpdated = hub?.latestUpdated;
  const latestMovies = useMemo(
    () =>
      hubLatestUpdated && hubLatestUpdated.length > 0
        ? hubLatestUpdated
        : initialPage.items.slice(0, 12),
    [hubLatestUpdated, initialPage.items],
  );

  const mostViewedMovies = useMemo(
    () => hub?.mostViewed ?? [],
    [hub?.mostViewed],
  );

  const featuredGenres = useMemo(
    () =>
      (hub?.featuredGenres ?? [])
        .map((g) => ({ ...g, rowMovies: g.items ?? g.movies ?? [] }))
        .filter((g) => g.rowMovies.length > 0),
    [hub?.featuredGenres],
  );

  const suggestedSearchMovies = useMemo<MovieSummary[]>(() => {
    const combined = [
      ...(hub?.mostViewed ?? []),
      ...(hub?.latestUpdated ?? []),
      ...initialPage.items,
    ];
    const seen = new Set<string>();
    const list: MovieSummary[] = [];
    for (const item of combined) {
      if (!item?.slug) continue;
      const key = `${(item.provider || PUBLIC_SHORT_PROVIDER).toLowerCase()}:${item.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(item);
      if (list.length >= 10) break;
    }
    return list;
  }, [hub?.latestUpdated, hub?.mostViewed, initialPage.items]);

  const aiAnimeFallback = useMemo(() => {
    const aiRow = featuredGenres.find(
      (g) => g.slug.includes("hoat-hinh") || g.slug.includes("ai"),
    );
    return aiRow?.rowMovies ?? [];
  }, [featuredGenres]);

  const rankMostViewed = useMemo(
    () =>
      normalizeRankList(
        hub?.rankMostViewed ?? hub?.rankTrending,
        mostViewedMovies.length > 0 ? mostViewedMovies : latestMovies,
      ),
    [hub?.rankMostViewed, hub?.rankTrending, latestMovies, mostViewedMovies],
  );

  const rankLatest = useMemo(
    () => normalizeRankList(hub?.rankNewest ?? hub?.rankLatest, latestMovies),
    [hub?.rankLatest, hub?.rankNewest, latestMovies],
  );

  const rankAiAnime = useMemo(
    () =>
      normalizeRankList(
        hub?.rankAiHot ?? hub?.rankAiAnime ?? hub?.rankHoatHinh,
        aiAnimeFallback,
      ),
    [aiAnimeFallback, hub?.rankAiAnime, hub?.rankAiHot, hub?.rankHoatHinh],
  );

  const activeRankItems =
    rankTab === "latest"
      ? rankLatest
      : rankTab === "ai_anime"
        ? rankAiAnime
        : rankMostViewed;

  const chips: Chip[] = useMemo(
    () => [
      {
        label: "Tất cả",
        href: "/phim-ngan#kho-phim-ngan",
        active: !activeCategory,
      },
      ...genres.map((genre) => ({
        label: `${genre.name} (${formatCount(genre.total)})`,
        href: `/phim-ngan?category=${encodeURIComponent(genre.slug)}#kho-phim-ngan`,
        active: activeCategory === genre.slug,
      })),
    ],
    [activeCategory, genres],
  );

  const activeGenreName = activeCategory
    ? genres.find((g) => g.slug === activeCategory)?.name
    : null;
  const totalCatalogCount =
    hub?.totalCount && hub.totalCount > 0 ? hub.totalCount : initialPage.meta.totalItems;

  const marqueePosters = useMemo(() => {
    const pool = [
      ...mostViewedMovies,
      ...latestMovies,
      ...heroFallbackMovies,
      ...initialPage.items,
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of pool) {
      const url = (item?.posterUrl || item?.thumbUrl || "").trim();
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push(url);
      if (out.length >= 10) break;
    }
    return out;
  }, [heroFallbackMovies, initialPage.items, latestMovies, mostViewedMovies]);

  const featuredStack = useMemo(() => {
    const pool = [...mostViewedMovies, ...latestMovies, ...heroFallbackMovies, ...initialPage.items];
    const seen = new Set<string>();
    const out: Array<{ key: string; href: string; title: string; image: string }> = [];
    for (const item of pool) {
      if (!item?.slug) continue;
      const image = (item.posterUrl || item.thumbUrl || "").trim();
      if (!image) continue;
      const provider = (item.provider || PUBLIC_SHORT_PROVIDER).trim();
      const key = `${provider}:${item.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        key,
        href: movieInfoHref(item.slug, provider),
        title: item.name,
        image,
      });
      if (out.length >= 3) break;
    }
    return out;
  }, [heroFallbackMovies, initialPage.items, latestMovies, mostViewedMovies]);

  return (
    <div className="min-h-dvh w-full overflow-x-clip bg-canvas text-fg">
      {(shortHeroStudio.slides.length > 0 || heroFallbackMovies.length > 0) && (
        <HeroBanner
          slides={heroFallbackMovies}
          studioOverride={shortHeroStudio}
          categoryHrefMode="short"
        />
      )}

      <div className="relative z-10 bg-canvas pt-6 sm:pt-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-72 opacity-50"
          style={{
            background:
              "radial-gradient(ellipse at top left, color-mix(in srgb, var(--brand) 14%, transparent), transparent 55%)",
            maskImage: "linear-gradient(to bottom, transparent 0%, #000 96px, transparent 100%)",
            WebkitMaskImage:
              "linear-gradient(to bottom, transparent 0%, #000 96px, transparent 100%)",
          }}
        />

        <div className="relative mx-auto max-w-[1680px] px-4 pb-14 sm:px-6 md:pl-20 md:pr-6 lg:pl-24 lg:pr-8">
          <section className="relative mb-6 overflow-hidden rounded-2xl border border-border bg-surface/85 px-5 py-6 sm:px-7 sm:py-8">
            <PosterMarqueeBackdrop
              images={marqueePosters}
              durationSec={42}
              opacityClassName="opacity-[0.34]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-canvas/85 via-canvas/50 to-transparent"
            />
            <div className="relative z-10 flex items-center justify-between gap-6">
              <div className="max-w-md">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-sky-400" />
                  Kho Phim Ngắn &amp; Hoạt Hình AI
                </span>
                <h1 className="mt-3 text-xl font-extrabold leading-[1.2] tracking-tight text-fg sm:text-[26px] lg:text-[28px]">
                  <span>Xem nhanh từng tập,</span>
                  <span className="block text-brand">cuốn trọn từng phút</span>
                </h1>
                <p className="mt-2 text-sm leading-relaxed text-muted">
                  Hơn {formatCount(Math.max(1, totalCatalogCount))} bộ phim ngắn và hoạt hình AI cập
                  nhật liên tục, tối ưu phát mượt trên điện thoại lẫn màn hình lớn.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  <Link
                    href="/phim-ngan#kho-phim-ngan"
                    className="motion-btn inline-flex h-9 items-center rounded-full bg-brand px-4 text-xs font-bold text-brand-fg hover:brightness-105"
                  >
                    Khám phá kho phim
                  </Link>
                  <Link
                    href="/phim-ngan?sort=most_viewed#kho-phim-ngan"
                    className="motion-btn inline-flex h-9 items-center rounded-full border border-border bg-surface/90 px-4 text-xs font-semibold text-fg hover:border-sky-400/50 hover:text-sky-300"
                  >
                    Xem nhiều nhất
                  </Link>
                </div>
              </div>

              {featuredStack.length >= 3 && (
                <div
                  aria-label="Phim ngắn nổi bật"
                  className="hidden shrink-0 items-center pr-3 md:flex"
                >
                  {featuredStack.map((item, idx) => {
                    const cardPose =
                      idx === 0
                        ? "-rotate-6 -mr-6 translate-y-2 z-0"
                        : idx === 1
                          ? "rotate-0 z-10 scale-105 -translate-y-1"
                          : "rotate-6 -ml-6 translate-y-2 z-0";
                    return (
                      <Link
                        key={item.key}
                        href={item.href}
                        title={item.title}
                        className={`group relative h-40 w-28 overflow-hidden rounded-xl border border-white/15 bg-surface-strong shadow-2xl shadow-black/55 [transition:transform_220ms_var(--ease-out)] hover:z-20 hover:-translate-y-2 hover:scale-[1.06] lg:h-48 lg:w-32 ${cardPose}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={item.image}
                          alt={item.title}
                          loading="lazy"
                          decoding="async"
                          className="size-full object-cover"
                        />
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          <ShortDramaSearchBar
            suggestedMovies={suggestedSearchMovies}
            totalCount={totalCatalogCount}
            activeCategory={activeCategory}
          />

          <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_336px] xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-10">
            <main className="min-w-0 space-y-10 overflow-x-clip">
              {latestMovies.length > 0 && (
                <MovieCarousel
                  title="Mới cập nhật"
                  subtitle="Phim ngắn & hoạt hình AI mới nhất trong kho"
                  href="/phim-ngan#kho-phim-ngan"
                  movies={latestMovies}
                  variant="short"
                  contained
                />
              )}

              {mostViewedMovies.length > 0 && (
                <MovieCarousel
                  title="Xem nhiều nhất"
                  subtitle="Được cộng đồng Phim Ngắn theo dõi nổi bật"
                  href="/phim-ngan?sort=most_viewed#kho-phim-ngan"
                  movies={mostViewedMovies}
                  variant="short"
                  contained
                />
              )}

              {featuredGenres.map((genre) => (
                <MovieCarousel
                  key={genre.slug}
                  title={genre.name}
                  subtitle={
                    genre.total
                      ? `${formatCount(genre.total)} phim ngắn`
                      : "Tuyển chọn theo thể loại"
                  }
                  href={`/phim-ngan?category=${encodeURIComponent(genre.slug)}#kho-phim-ngan`}
                  movies={genre.rowMovies}
                  variant="short"
                  contained
                />
              ))}

              <section id="kho-phim-ngan" className="scroll-mt-20 space-y-4">
                <ScrollRevealHeading>
                  <div className="seasonal-section-bar flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="h-5 w-1 rounded-full bg-brand shadow-[0_0_8px_var(--brand)]"
                      />
                      <div>
                        <h2 className="text-lg font-extrabold tracking-tight text-fg sm:text-xl">
                          {activeGenreName
                            ? activeSort === "most_viewed"
                              ? `Kho Phim Ngắn · ${activeGenreName} · Xem nhiều nhất`
                              : `Kho Phim Ngắn · ${activeGenreName}`
                            : activeSort === "most_viewed"
                              ? "Kho Phim Ngắn · Xem nhiều nhất"
                              : "Kho Phim Ngắn Đầy Đủ"}
                        </h2>
                        <p className="mt-0.5 text-xs text-muted">
                          {formatCount(initialPage.meta.totalItems)} phim • trang{" "}
                          {initialPage.meta.page}/
                          {formatCount(Math.max(1, initialPage.meta.totalPages))}
                        </p>
                      </div>
                    </div>
                  </div>
                </ScrollRevealHeading>

                <div className="px-5 sm:px-8 lg:px-12">
                  <ChipBar chips={chips} />
                </div>

                {initialPage.items.length === 0 ? (
                  <EmptyState description="Thử đổi thể loại ở thanh lọc phía trên để xem thêm phim ngắn." />
                ) : (
                  <>
                    <MovieGrid
                      movies={initialPage.items}
                      provider={initialPage.provider ?? undefined}
                    />
                    <Pagination
                      page={initialPage.meta.page}
                      totalPages={initialPage.meta.totalPages}
                      basePath="/phim-ngan"
                      hash="kho-phim-ngan"
                      query={{
                        ...(activeCategory ? { category: activeCategory } : {}),
                        ...(activeSort === "most_viewed" ? { sort: "most_viewed" } : {}),
                      }}
                    />
                  </>
                )}
              </section>
            </main>

            <aside className="min-w-0 w-full space-y-6 lg:sticky lg:top-20">
              <section className="seasonal-frost-panel overflow-hidden rounded-2xl border border-border bg-surface/95 shadow-xl shadow-black/25">
                <div className="border-b border-border px-4 pb-0 pt-4">
                  <ScrollRevealHeading>
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-extrabold uppercase tracking-wide text-fg">
                        Bảng Xếp Hạng Phim Ngắn
                      </h2>
                      <span
                        aria-hidden="true"
                        className="motion-pulse-live h-2 w-2 rounded-full bg-brand shadow-[0_0_8px_var(--brand)]"
                      />
                    </div>
                  </ScrollRevealHeading>

                  <div className="mt-3 grid grid-cols-3 gap-1 text-[11px] font-bold">
                    {(
                      [
                        ["most_viewed", "XEM NHIỀU"],
                        ["latest", "MỚI LÊN SÓNG"],
                        ["ai_anime", "HOẠT HÌNH AI"],
                      ] as const
                    ).map(([id, label]) => {
                      const active = rankTab === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setRankTab(id)}
                          className={`motion-btn border-b-2 pb-2.5 text-center ${
                            active
                              ? "border-brand text-brand"
                              : "border-transparent text-muted hover:text-fg"
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {activeRankItems.length === 0 ? (
                  <p className="p-6 text-center text-xs text-muted">
                    Chưa có dữ liệu xếp hạng cho mục này.
                  </p>
                ) : (
                  <ol ref={rankListRef} className="divide-y divide-border/60 p-2">
                    {activeRankItems.map((item) => {
                      const href = movieInfoHref(
                        item.slug,
                        item.provider || PUBLIC_SHORT_PROVIDER,
                      );
                      const isTop3 = item.rank <= 3;
                      return (
                        <li
                          key={`${rankTab}-${item.provider}-${item.slug}`}
                          data-short-rank-item=""
                        >
                          <Link
                            href={href}
                            className={`group relative flex items-center gap-3 overflow-hidden rounded-xl px-2.5 py-2.5 transition hover:bg-surface-hover ${
                              isTop3 ? "bg-brand/[0.04]" : ""
                            }`}
                          >
                            {item.backdropUrl && !failedBackdrops[item.backdropUrl] && (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={item.backdropUrl}
                                alt=""
                                loading="lazy"
                                onError={() => {
                                  const url = item.backdropUrl;
                                  if (!url) return;
                                  setFailedBackdrops((prev) =>
                                    prev[url] ? prev : { ...prev, [url]: true },
                                  );
                                }}
                                className="pointer-events-none absolute inset-y-0 right-0 h-full w-3/5 object-cover opacity-20 transition duration-300 group-hover:opacity-35 [mask-image:linear-gradient(to_left,black,transparent)]"
                              />
                            )}
                            <span
                              className={`relative z-10 w-7 shrink-0 text-center text-xl font-black italic tabular-nums ${rankAccentClass(
                                item.rank,
                              )}`}
                            >
                              {item.rank}
                            </span>
                            <div className="relative z-10 min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-fg transition-colors group-hover:text-brand">
                                {item.title}
                              </p>
                              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                                {item.views > 0 ? (
                                  <span className="font-semibold text-brand">
                                    {formatCount(item.views)} lượt xem
                                  </span>
                                ) : (
                                  <span className="rounded border border-brand/30 bg-brand/10 px-1.5 py-0.5 text-[10px] font-semibold text-brand">
                                    {rankTab === "ai_anime"
                                      ? "Hoạt hình AI"
                                      : rankTab === "latest"
                                        ? "Mới lên sóng"
                                        : "Nổi bật"}
                                  </span>
                                )}
                                {item.episodeLabel && <span>· {item.episodeLabel}</span>}
                                {item.lang && <span>· {item.lang}</span>}
                              </div>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
