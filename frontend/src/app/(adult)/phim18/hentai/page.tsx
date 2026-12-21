"use client";

import { ChevronLeft, ChevronRight, Eye, Flame, Play, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";

import { AdultCatalogBrowser } from "@/components/adult/AdultCatalogBrowser";
import { formatDurationClock } from "@/components/adult/AdultVideoCard";
import { PosterMarqueeBackdrop } from "@/components/movie/PosterMarqueeBackdrop";
import { listAdultCatalog } from "@/lib/adult-api";
import type { AdultVideoItem } from "@/lib/adult-types";

type TrendingTab = "views" | "latest";

function formatCompactCount(count: number): string {
  const safe = Math.max(0, Math.floor(count || 0));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(safe >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(safe >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  }
  return safe.toLocaleString("vi-VN");
}

function resolveQualityBadge(video: AdultVideoItem): string | null {
  if (video.height >= 2160) return "4K";
  if (video.height >= 1080) return "FHD";
  if (video.height >= 720) return "HD";
  return null;
}

function CatalogLoadingFallback() {
  return (
    <div className="w-full space-y-5">
      <div className="h-16 animate-pulse rounded-2xl bg-surface" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
        {Array.from({ length: 10 }, (_, idx) => (
          <div
            key={idx}
            className="aspect-[2/3] animate-pulse rounded-[var(--ux-radius-card,0.3125rem)] bg-surface"
          />
        ))}
      </div>
    </div>
  );
}

export default function AdultHentaiPage() {
  const [topViewed, setTopViewed] = useState<AdultVideoItem[]>([]);
  const [latestItems, setLatestItems] = useState<AdultVideoItem[]>([]);
  const [sidebarLoading, setSidebarLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TrendingTab>("views");
  const [activeSlideIdx, setActiveSlideIdx] = useState(0);
  const [bannerPaused, setBannerPaused] = useState(false);

  // Tai song song 2 danh sach Hentai phuc vu ca spotlight marquee lan bang Top Trending.
  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [viewsRes, latestRes] = await Promise.all([
          listAdultCatalog({ type: "HENTAI", sort: "views", page: 1, size: 10 }),
          listAdultCatalog({ type: "HENTAI", sort: "latest", page: 1, size: 10 }),
        ]);
        if (cancelled) return;
        setTopViewed(viewsRes.items);
        setLatestItems(latestRes.items);
      } catch {
        if (cancelled) return;
        setTopViewed([]);
        setLatestItems([]);
      } finally {
        if (!cancelled) setSidebarLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const spotlightItems = useMemo(() => {
    const merged: AdultVideoItem[] = [];
    const seen = new Set<string>();
    for (const item of [...topViewed, ...latestItems]) {
      const key = String(item.id);
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
      if (merged.length >= 6) break;
    }
    return merged;
  }, [latestItems, topViewed]);

  const marqueePosters = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of [...topViewed, ...latestItems]) {
      const url = (item.posterUrl || item.thumbUrl || "").trim();
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push(url);
      if (out.length >= 10) break;
    }
    return out;
  }, [latestItems, topViewed]);

  const safeSlideIdx = spotlightItems.length > 0 ? activeSlideIdx % spotlightItems.length : 0;
  const activeSlide = spotlightItems[safeSlideIdx] ?? null;

  useEffect(() => {
    if (bannerPaused || spotlightItems.length <= 1) return;
    const timer = window.setInterval(() => {
      setActiveSlideIdx((prev) => (prev + 1) % spotlightItems.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [bannerPaused, spotlightItems.length]);

  const handlePrevSlide = useCallback(() => {
    if (spotlightItems.length <= 1) return;
    setActiveSlideIdx((prev) => (prev - 1 + spotlightItems.length) % spotlightItems.length);
  }, [spotlightItems.length]);

  const handleNextSlide = useCallback(() => {
    if (spotlightItems.length <= 1) return;
    setActiveSlideIdx((prev) => (prev + 1) % spotlightItems.length);
  }, [spotlightItems.length]);

  const handlePauseBanner = useCallback(() => setBannerPaused(true), []);
  const handleResumeBanner = useCallback(() => setBannerPaused(false), []);

  const rankingItems = activeTab === "views" ? topViewed : latestItems;
  const activeQuality = activeSlide ? resolveQualityBadge(activeSlide) : null;
  const activePoster = activeSlide ? activeSlide.posterUrl || activeSlide.thumbUrl : "";
  const activeWatchHref = activeSlide
    ? `/phim18/xem/${encodeURIComponent(activeSlide.slug)}`
    : "/phim18/hentai";

  return (
    <div className="w-full space-y-6">
      {/* Banner marquee spotlight tai su dung du lieu Hentai da tai */}
      <section
        aria-label="Hentai nổi bật"
        onMouseEnter={handlePauseBanner}
        onMouseLeave={handleResumeBanner}
        className="relative min-h-[210px] overflow-hidden rounded-2xl border border-border bg-surface/90 sm:min-h-[248px] lg:min-h-[272px]"
      >
        <PosterMarqueeBackdrop
          images={marqueePosters}
          durationSec={42}
          opacityClassName="opacity-[0.42]"
        />

        <div className="relative z-10 flex min-h-[210px] items-center justify-between gap-6 p-5 sm:min-h-[248px] sm:p-7 lg:min-h-[272px] lg:px-8">
          <div className="min-w-0 max-w-2xl space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-brand/40 bg-brand/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-brand">
                <Flame className="size-3" aria-hidden="true" />
                <span>Hentai Nổi Bật</span>
              </span>
              {activeQuality && (
                <span className="rounded-md bg-brand px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-fg">
                  {activeQuality}
                </span>
              )}
              {activeSlide && activeSlide.durationSec > 0 && (
                <span className="rounded-md border border-border bg-canvas/80 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-fg">
                  {formatDurationClock(activeSlide.durationSec)}
                </span>
              )}
            </div>

            {activeSlide ? (
              <>
                <h2 className="line-clamp-2 text-xl font-extrabold tracking-tight text-fg sm:text-2xl lg:text-3xl">
                  {activeSlide.title}
                </h2>
                {activeSlide.description && (
                  <p className="line-clamp-2 max-w-xl text-xs leading-relaxed text-fg/80 sm:text-sm">
                    {activeSlide.description}
                  </p>
                )}
                <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Eye className="size-3.5 text-brand" aria-hidden="true" />
                    <span>{formatCompactCount(activeSlide.viewCount ?? 0)} lượt xem</span>
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <ThumbsUp className="size-3.5 text-brand" aria-hidden="true" />
                    <span>{formatCompactCount(activeSlide.likeCount ?? 0)} thích</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Link
                    href={activeWatchHref}
                    className="motion-btn inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-xs font-bold text-brand-fg shadow-md transition-transform duration-150 hover:brightness-105 active:scale-[0.98]"
                  >
                    <Play className="size-3.5 fill-current" aria-hidden="true" />
                    <span>Xem ngay</span>
                  </Link>
                  {spotlightItems.length > 1 && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handlePrevSlide}
                        aria-label="Slide trước"
                        className="grid size-8 place-items-center rounded-full border border-border bg-canvas/75 text-fg transition-colors duration-150 hover:border-brand/50 hover:text-brand"
                      >
                        <ChevronLeft className="size-4" />
                      </button>
                      <button
                        type="button"
                        onClick={handleNextSlide}
                        aria-label="Slide sau"
                        className="grid size-8 place-items-center rounded-full border border-border bg-canvas/75 text-fg transition-colors duration-150 hover:border-brand/50 hover:text-brand"
                      >
                        <ChevronRight className="size-4" />
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <h2 className="text-xl font-extrabold tracking-tight text-fg sm:text-2xl lg:text-3xl">
                  Không gian Hentai tuyển chọn
                </h2>
                <p className="max-w-xl text-xs leading-relaxed text-muted sm:text-sm">
                  Danh mục hoạt hình 18+ được sắp xếp theo thể loại, lượt xem và cập nhật mới nhất.
                </p>
              </>
            )}
          </div>

          {activeSlide && activePoster && (
            <Link
              href={activeWatchHref}
              aria-label={`Xem ${activeSlide.title}`}
              className="group relative hidden aspect-[2/3] w-28 shrink-0 overflow-hidden rounded-[var(--ux-radius-card,0.3125rem)] border border-border bg-canvas shadow-2xl transition-transform duration-200 hover:scale-[1.03] sm:block lg:w-36"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activePoster}
                alt={activeSlide.title}
                className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
              />
            </Link>
          )}
        </div>

        {spotlightItems.length > 1 && (
          <div
            className="absolute bottom-3 right-5 z-10 flex items-center gap-1.5"
            role="tablist"
            aria-label="Chọn banner nổi bật"
          >
            {spotlightItems.map((item, idx) => {
              const isActive = idx === safeSlideIdx;
              return (
                <button
                  key={String(item.id)}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  aria-label={`Xem nổi bật ${idx + 1}`}
                  onClick={() => setActiveSlideIdx(idx)}
                  className={`h-1.5 rounded-full transition-transform duration-200 ${
                    isActive
                      ? "w-6 bg-brand"
                      : "w-1.5 bg-fg/35 hover:bg-fg/60"
                  }`}
                />
              );
            })}
          </div>
        )}
      </section>

      {/* Bo cuc 12 cot: 9 cot luoi doc ben trai + 3 cot Top Trending dinh ben phai */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-9">
          <Suspense fallback={<CatalogLoadingFallback />}>
            <AdultCatalogBrowser
              title="Hentai 18+"
              subtitle="Danh mục hoạt hình 18+ tuyển chọn theo thể loại."
              fixedType="HENTAI"
              cardOrientation="portrait"
            />
          </Suspense>
        </div>

        <aside
          aria-label="Top Trending Hentai"
          className="min-w-0 lg:sticky lg:top-6 lg:col-span-3"
        >
          <div className="rounded-2xl border border-border bg-surface/95 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="inline-flex items-center gap-1.5 text-sm font-extrabold uppercase tracking-wide text-fg">
                <Flame className="size-4 text-brand" aria-hidden="true" />
                <span>Top Trending</span>
              </h2>
            </div>

            <div
              role="tablist"
              aria-label="Chuyển bảng xếp hạng"
              className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-border bg-canvas/70 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "views"}
                onClick={() => setActiveTab("views")}
                className={`rounded-lg py-1.5 text-xs font-bold transition-colors duration-150 ${
                  activeTab === "views"
                    ? "bg-brand text-brand-fg"
                    : "text-muted hover:bg-surface-hover hover:text-fg"
                }`}
              >
                Xem nhiều
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "latest"}
                onClick={() => setActiveTab("latest")}
                className={`rounded-lg py-1.5 text-xs font-bold transition-colors duration-150 ${
                  activeTab === "latest"
                    ? "bg-brand text-brand-fg"
                    : "text-muted hover:bg-surface-hover hover:text-fg"
                }`}
              >
                Mới nhất
              </button>
            </div>

            <div className="mt-3 space-y-2">
              {sidebarLoading ? (
                Array.from({ length: 8 }, (_, idx) => (
                  <div key={idx} className="flex items-center gap-2.5">
                    <div className="h-6 w-7 shrink-0 animate-pulse rounded bg-canvas" />
                    <div className="aspect-[2/3] w-11 shrink-0 animate-pulse rounded-[var(--ux-radius-card,0.3125rem)] bg-canvas" />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="h-3 w-full animate-pulse rounded bg-canvas" />
                      <div className="h-2.5 w-2/3 animate-pulse rounded bg-canvas" />
                    </div>
                  </div>
                ))
              ) : rankingItems.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted">
                  Chưa có dữ liệu xếp hạng.
                </p>
              ) : (
                rankingItems.map((video, idx) => {
                  const rank = idx + 1;
                  const thumb = video.posterUrl || video.thumbUrl || "";
                  const href = `/phim18/xem/${encodeURIComponent(video.slug)}`;
                  const isTopThree = rank <= 3;

                  return (
                    <Link
                      key={String(video.id)}
                      href={href}
                      className="group flex items-center gap-2.5 rounded-xl border border-transparent p-1.5 transition-colors duration-150 hover:border-border hover:bg-surface-hover"
                    >
                      <span
                        aria-hidden="true"
                        className="w-7 shrink-0 text-center text-xl font-black leading-none tabular-nums"
                        style={{
                          color: "transparent",
                          WebkitTextStroke: isTopThree
                            ? "1.5px var(--brand)"
                            : "1.2px var(--muted)",
                        }}
                      >
                        {rank}
                      </span>

                      <div className="aspect-[2/3] w-11 shrink-0 overflow-hidden rounded-[var(--ux-radius-card,0.3125rem)] border border-border/70 bg-canvas">
                        {thumb && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumb}
                            alt={video.title}
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover transition-transform duration-200 group-hover:scale-105"
                          />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-bold leading-snug text-fg transition-colors duration-150 group-hover:text-brand">
                          {video.title}
                        </p>
                        <div className="mt-1 flex items-center gap-2 text-[10.5px] text-muted tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Eye className="size-3" aria-hidden="true" />
                            <span>{formatCompactCount(video.viewCount ?? 0)}</span>
                          </span>
                          {video.durationSec > 0 && (
                            <span className="truncate font-mono text-[10px] opacity-80">
                              {formatDurationClock(video.durationSec)}
                            </span>
                          )}
                        </div>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
