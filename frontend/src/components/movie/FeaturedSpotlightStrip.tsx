"use client";

import Link from "next/link";
import { useCallback, useMemo, useRef, useState } from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { SaveButton } from "@/components/library/SaveButton";
import { PosterMarqueeBackdrop } from "@/components/movie/PosterMarqueeBackdrop";
import { Thumb } from "@/components/movie/Thumb";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  InfoIcon,
  PlayIcon,
} from "@/components/ui/icons";
import { ScrambleLabel } from "@/components/ui/ScrambleLabel";
import {
  badgeLabel,
  getBestMovieImage,
  getFallbackMovieImage,
  ratingLabel,
} from "@/lib/format";
import { useHealedMovieImages } from "@/lib/library";
import { movieInfoHref } from "@/lib/movie-routes";
import type { TrendingMovieItem } from "@/lib/types";
import { useDragScroll } from "@/lib/useDragScroll";

interface FeaturedSpotlightStripProps {
  items: TrendingMovieItem[];
  title?: string;
  subtitle?: string;
  viewAllHref?: string;
  /** Che do gon de dat 2 banner spotlight canh nhau tren desktop. */
  compact?: boolean;
  /** An lop marquee poster nen, chi hien thi backdrop sac net va lop scrim toi can bang. */
  hideMarquee?: boolean;
}

/**
 * The spotlight full-bleed lon voi cum thong tin, 3 nut hanh dong tron
 * va dai thumbnail doc cuon ngang de doi phim ngay ben trong khung.
 */
export function FeaturedSpotlightStrip({
  items,
  title = "Nổi bật & Nhiều lượt xem",
  subtitle = "Những bộ phim được quan tâm và xem nhiều nhất trên VuaPhim",
  viewAllHref = "/kham-pha",
  compact = false,
  hideMarquee = false,
}: FeaturedSpotlightStripProps) {
  const runtime = useOptionalSiteRuntime();
  const overrides = runtime?.movieOverrides;
  const stripRef = useRef<HTMLDivElement>(null);
  const { isDragging, dragHandlers } = useDragScroll(stripRef);
  const [selectedIdx, setSelectedIdx] = useState(0);
  const { resolveHealed, requestHeal } = useHealedMovieImages();

  const visibleItems = useMemo(() => {
    if (!overrides) return items;
    return items.filter((item) => !overrides[`${item.movie.provider}:${item.movie.slug}`]?.hidden);
  }, [items, overrides]);

  const safeIdx = visibleItems.length > 0 ? Math.min(selectedIdx, visibleItems.length - 1) : 0;
  const active = visibleItems[safeIdx] ?? null;

  const stripItems = useMemo(() => visibleItems.slice(0, 12), [visibleItems]);

  const marqueePosters = useMemo(() => {
    if (hideMarquee) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const entry of visibleItems) {
      const ov = overrides?.[`${entry.movie.provider}:${entry.movie.slug}`];
      const healed = resolveHealed(entry.movie.provider, entry.movie.slug);
      const movieImgs = healed ? { ...entry.movie, ...healed } : entry.movie;
      const url = (ov?.customPoster?.trim() || getBestMovieImage(movieImgs, "portrait") || "").trim();
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push(url);
    }
    return out;
  }, [hideMarquee, visibleItems, overrides, resolveHealed]);

  const scrollStrip = useCallback((direction: -1 | 1) => {
    const el = stripRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * Math.max(240, el.clientWidth * 0.65), behavior: "smooth" });
  }, []);

  if (!active || visibleItems.length === 0) return null;

  const activeOv = overrides?.[`${active.movie.provider}:${active.movie.slug}`];
  const activeHealed = resolveHealed(active.movie.provider, active.movie.slug);
  const activeMovieImgs = activeHealed
    ? { ...active.movie, ...activeHealed }
    : active.movie;
  const activeTitle = activeOv?.customTitle?.trim() || active.movie.name;
  const activePoster =
    activeOv?.customPoster?.trim() ||
    activeMovieImgs.thumbUrl ||
    getBestMovieImage(activeMovieImgs, "landscape");
  const activeFallback = getFallbackMovieImage(activeMovieImgs, "landscape");
  const activeHref = movieInfoHref(active.movie.slug, active.movie.provider);
  const activePlayHref = activeHref.includes("?") ? `${activeHref}&play=1` : `${activeHref}?play=1`;
  const activeScore =
    ratingLabel("TMDB", active.movie.tmdb) ?? ratingLabel("IMDb", active.movie.imdb);
  const activeBadge = activeOv?.badge?.trim() || badgeLabel(active.movie);
  const activeSaveMovie = {
    ...activeMovieImgs,
    name: activeTitle,
    posterUrl: activeOv?.customPoster?.trim() || activeMovieImgs.posterUrl,
    thumbUrl: activeOv?.customPoster?.trim() || activeMovieImgs.thumbUrl,
  };

  return (
    <section
      aria-label={title}
      className={compact ? "min-w-0 space-y-2.5 sm:space-y-3" : "mb-8 space-y-3.5 sm:space-y-4"}
    >
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h2
            className={`border-0 font-bold tracking-tight text-fg ${
              compact ? "text-base sm:text-lg" : "text-lg sm:text-xl"
            }`}
          >
            <ScrambleLabel text={title} triggerOnView />
          </h2>
          {subtitle && <p className="mt-0.5 line-clamp-1 text-xs text-muted">{subtitle}</p>}
        </div>

        {viewAllHref && (
          <Link
            href={viewAllHref}
            className={`inline-flex shrink-0 items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/10 font-semibold text-sky-400 transition-[background-color,border-color,color] duration-200 ease-[var(--ease-out)] hover:border-sky-400/60 hover:bg-sky-500/20 hover:text-sky-300 ${
              compact ? "px-3 py-1 text-[11px]" : "px-3.5 py-1.5 text-xs"
            }`}
          >
            Xem tất cả
            <ChevronRightIcon width={14} height={14} />
          </Link>
        )}
      </div>

      {/* The spotlight full-bleed voi backdrop sac net va dai chon thumbnail ben duoi */}
      <div className="relative overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl sm:rounded-3xl">
        {!hideMarquee && (
          <PosterMarqueeBackdrop
            images={marqueePosters}
            durationSec={compact ? 42 : 48}
            opacityClassName="opacity-[0.42]"
          />
        )}
        <div className="pointer-events-none absolute inset-0">
          <div className={`absolute inset-0 ${hideMarquee ? "opacity-100" : "opacity-75"}`}>
            <Thumb
              key={`${active.movie.provider}-${active.movie.slug}`}
              src={activePoster}
              fallbackSrc={activeFallback}
              alt={activeTitle}
              sizes={compact ? "(max-width: 1024px) 100vw, 50vw" : "100vw"}
              expectedAspect="landscape"
              onExhausted={() =>
                requestHeal({ slug: active.movie.slug, provider: active.movie.provider })
              }
              className="motion-fade-in scale-[1.01]"
            />
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#090d16]/90 via-[#090d16]/42 to-[#090d16]/12" />
          <div className="absolute inset-0 bg-gradient-to-r from-[#090d16]/85 via-[#090d16]/35 to-transparent" />
        </div>

        <div
          className={`relative z-10 flex flex-col justify-end ${
            compact
              ? "min-h-[360px] gap-4 p-4 pt-16 sm:p-5 sm:pt-20 lg:min-h-[410px] lg:p-6"
              : "min-h-[430px] gap-5 p-4 pt-24 sm:aspect-[16/8.2] sm:min-h-[460px] sm:p-7 sm:pt-28 lg:aspect-[21/9] lg:min-h-[500px] lg:p-9"
          }`}
        >
          <div className={compact ? "max-w-xl space-y-2.5 sm:space-y-3" : "max-w-2xl space-y-3 sm:space-y-3.5"}>
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {activeScore && (
                <span className="inline-flex items-center gap-1 rounded-full border border-white/20 bg-black/55 px-2.5 py-0.5 text-[11px] font-bold tabular-nums text-white backdrop-blur-md">
                  <span aria-hidden="true" className="text-amber-400">
                    ★
                  </span>
                  <span>{activeScore.replace(/^(TMDB|IMDb)\s+/, "")}</span>
                </span>
              )}
              {active.movie.quality && (
                <span className="rounded-full border border-white/20 bg-black/55 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white backdrop-blur-md">
                  {active.movie.quality}
                </span>
              )}
              {active.movie.year && (
                <span className="rounded-full border border-white/20 bg-black/55 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-white/90 backdrop-blur-md">
                  {active.movie.year}
                </span>
              )}
              {activeBadge && (
                <span className="rounded-full border border-brand/45 bg-brand/25 px-2.5 py-0.5 text-[11px] font-semibold text-white backdrop-blur-md">
                  {activeBadge}
                </span>
              )}
            </div>

            <div>
              <h3
                className={`line-clamp-2 font-extrabold leading-tight tracking-tight text-white drop-shadow-sm ${
                  compact ? "text-xl sm:text-2xl lg:text-[28px]" : "text-2xl sm:text-4xl"
                }`}
              >
                {activeTitle}
              </h3>
              {active.movie.originName && active.movie.originName !== activeTitle && (
                <p className="mt-1 line-clamp-1 text-xs italic text-white/80 sm:text-sm">
                  {active.movie.originName}
                </p>
              )}
              {active.movie.categories.length > 0 && (
                <p className="mt-1.5 line-clamp-1 text-xs text-white/75">
                  {active.movie.categories
                    .slice(0, 4)
                    .map((c) => c.name)
                    .join(" · ")}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2.5 pt-0.5 sm:gap-3">
              <Link
                href={activePlayHref}
                aria-label={`Xem ngay ${activeTitle}`}
                title="Xem ngay"
                className={`motion-btn grid place-items-center rounded-full bg-white text-slate-950 shadow-xl hover:bg-brand hover:text-brand-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  compact ? "size-10 sm:size-11" : "size-12 sm:size-[52px]"
                }`}
              >
                <PlayIcon width={compact ? 19 : 22} height={compact ? 19 : 22} className="translate-x-[1px]" />
              </Link>
              <SaveButton
                movie={activeSaveMovie}
                variant="heart"
                className={compact ? "size-10! sm:size-11!" : ""}
              />
              <Link
                href={activeHref}
                aria-label={`Chi tiết ${activeTitle}`}
                title="Thông tin phim"
                className={`motion-btn grid place-items-center rounded-full border border-white/25 bg-white/10 text-white backdrop-blur-md hover:border-white/50 hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                  compact ? "size-10 sm:size-11" : "size-12"
                }`}
              >
                <InfoIcon width={compact ? 18 : 20} height={compact ? 18 : 20} />
              </Link>
            </div>
          </div>

          {stripItems.length > 1 && (
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => scrollStrip(-1)}
                aria-label="Cuộn danh sách nổi bật sang trái"
                className="motion-btn hidden size-8 shrink-0 place-items-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-md hover:border-white/50 hover:bg-black/75 sm:grid"
              >
                <ChevronLeftIcon width={16} height={16} />
              </button>

              <div
                ref={stripRef}
                onPointerDown={dragHandlers.onPointerDown}
                onClickCapture={dragHandlers.onClickCapture}
                onDragStart={dragHandlers.onDragStart}
                className={`no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto py-1.5 select-none ${
                  compact ? "gap-1.5 sm:gap-2" : "gap-2 sm:gap-2.5"
                } ${
                  isDragging ? "cursor-grabbing" : "cursor-grab"
                }`}
              >
                {stripItems.map((entry, idx) => {
                  const ov = overrides?.[`${entry.movie.provider}:${entry.movie.slug}`];
                  const healed = resolveHealed(entry.movie.provider, entry.movie.slug);
                  const movieImgs = healed ? { ...entry.movie, ...healed } : entry.movie;
                  const itemTitle = ov?.customTitle?.trim() || entry.movie.name;
                  const poster =
                    ov?.customPoster?.trim() || getBestMovieImage(movieImgs, "portrait");
                  const fallback = getFallbackMovieImage(movieImgs, "portrait");
                  const isSelected = idx === safeIdx;

                  return (
                    <button
                      key={`${entry.movie.provider}-${entry.movie.slug}`}
                      type="button"
                      onClick={() => setSelectedIdx(idx)}
                      title={itemTitle}
                      aria-label={`Chọn phim nổi bật: ${itemTitle}`}
                      aria-pressed={isSelected}
                      className={`relative aspect-[2/3] shrink-0 overflow-hidden bg-slate-900 transition-[transform,opacity,border-color] duration-200 ease-[var(--ease-out)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                        compact
                          ? "w-[48px] rounded-lg sm:w-[54px] lg:w-[58px]"
                          : "w-[54px] rounded-xl sm:w-[66px] lg:w-[74px]"
                      } ${
                        isSelected
                          ? "scale-105 border-2 border-white opacity-100 shadow-lg ring-2 ring-brand/45"
                          : "border border-white/20 opacity-65 hover:border-white/60 hover:opacity-100"
                      }`}
                    >
                      <Thumb
                        src={poster}
                        fallbackSrc={fallback}
                        alt={itemTitle}
                        sizes="80px"
                        objectPosition="top"
                        expectedAspect="portrait"
                        onExhausted={() =>
                          requestHeal({ slug: entry.movie.slug, provider: entry.movie.provider })
                        }
                      />
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => scrollStrip(1)}
                aria-label="Cuộn danh sách nổi bật sang phải"
                className="motion-btn hidden size-8 shrink-0 place-items-center rounded-full border border-white/20 bg-black/50 text-white backdrop-blur-md hover:border-white/50 hover:bg-black/75 sm:grid"
              >
                <ChevronRightIcon width={16} height={16} />
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
