"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";

import { SaveButton } from "@/components/library/SaveButton";
import { MovieCard } from "@/components/movie/MovieCard";
import { Thumb } from "@/components/movie/Thumb";
import { EmptyState } from "@/components/ui/States";
import { PlayIcon } from "@/components/ui/icons";
import {
  badgeLabel,
  formatCount,
  getBestMovieImage,
  getFallbackMovieImage,
  typeLabel,
} from "@/lib/format";
import { animateBxhView, captureBxhFlipState, type BxhFlipState } from "@/lib/gsap-ui";
import { movieInfoHref } from "@/lib/movie-routes";
import type { TrendingMovieItem } from "@/lib/types";

export type TrendingTypeFilter = "all" | "phim-bo" | "phim-le";
export type TrendingWindowFilter = "all" | "week" | "today";

interface TrendingRankViewProps {
  items: TrendingMovieItem[];
  activeType: TrendingTypeFilter;
  activeWindow: TrendingWindowFilter;
}

const TYPE_OPTIONS: Array<{ value: TrendingTypeFilter; label: string }> = [
  { value: "all", label: "Tất cả" },
  { value: "phim-bo", label: "Phim bộ" },
  { value: "phim-le", label: "Phim lẻ" },
];

const WINDOW_OPTIONS: Array<{ value: TrendingWindowFilter; label: string }> = [
  { value: "all", label: "Mọi lúc" },
  { value: "week", label: "Tuần này" },
  { value: "today", label: "Hôm nay" },
];

const PODIUM_STYLES: Record<
  number,
  {
    card: string;
    medal: string;
    ring: string;
  }
> = {
  1: {
    card: "border-amber-400/50 bg-gradient-to-br from-amber-500/15 via-surface to-surface shadow-xl shadow-amber-500/10",
    medal: "bg-gradient-to-br from-amber-200 via-amber-400 to-yellow-600 text-zinc-950 shadow-lg shadow-amber-500/35",
    ring: "ring-1 ring-amber-400/40",
  },
  2: {
    card: "border-slate-300/40 bg-gradient-to-br from-slate-300/12 via-surface to-surface shadow-lg shadow-black/25",
    medal: "bg-gradient-to-br from-slate-100 via-slate-300 to-slate-500 text-zinc-950 shadow-lg shadow-slate-300/25",
    ring: "ring-1 ring-slate-300/35",
  },
  3: {
    card: "border-orange-400/40 bg-gradient-to-br from-orange-500/12 via-surface to-surface shadow-lg shadow-black/25",
    medal: "bg-gradient-to-br from-amber-500 via-orange-500 to-amber-800 text-white shadow-lg shadow-orange-600/30",
    ring: "ring-1 ring-orange-400/35",
  },
};

function trendingHref(type: TrendingTypeFilter, window: TrendingWindowFilter): string {
  const qs = new URLSearchParams();
  if (type !== "all") qs.set("type", type);
  if (window !== "all") qs.set("window", window);
  const query = qs.toString();
  return query ? `/kham-pha?${query}` : "/kham-pha";
}

function movieDetailHref(item: TrendingMovieItem): string {
  const safeSlug = item.movie.slug?.trim();
  return safeSlug ? movieInfoHref(safeSlug, item.movie.provider) : "/phimhay";
}

function itemViewCount(item: TrendingMovieItem, activeWindow: TrendingWindowFilter): number {
  return activeWindow === "all"
    ? item.views
    : item.periodViews > 0
      ? item.periodViews
      : item.views;
}

function viewsLabel(item: TrendingMovieItem, activeWindow: TrendingWindowFilter): string {
  const count = itemViewCount(item, activeWindow);
  return count > 0 ? `${formatCount(count)} lượt xem` : "Đề xuất nổi bật";
}

/**
 * Bang xep hang xu huong xem nhieu nhat:
 * - Bo loc loai phim (Tat ca / Phim bo / Phim le) & khung thoi gian (Moi luc / Tuan nay / Hom nay)
 * - Top 1-3 podium noi bat + luoi xep hang tu #4 tro di.
 */
export function TrendingRankView({
  items,
  activeType,
  activeWindow,
}: TrendingRankViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const flipStateRef = useRef<BxhFlipState>(null);
  const podium = items.slice(0, 3);
  const rest = items.slice(3);
  const totalTopViews = items.reduce((acc, item) => acc + itemViewCount(item, activeWindow), 0);

  useEffect(() => {
    const prevFlip = flipStateRef.current;
    flipStateRef.current = null;
    return animateBxhView(containerRef.current, prevFlip);
  }, [activeType, activeWindow, items]);

  const handleCaptureFlip = () => {
    flipStateRef.current = captureBxhFlipState(containerRef.current);
  };

  return (
    <div ref={containerRef} className="space-y-8">
      {/* Tieu de BXH + bo dem luot xem GSAP */}
      <div className="motion-fade-up flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-brand/25 bg-surface/95 px-4 py-3">
        <div className="flex items-center gap-3">
          <span
            aria-hidden="true"
            className="h-6 w-1 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 shadow-[0_0_10px_rgba(56,189,248,0.6)]"
          />
          <div>
            <h2
              data-gsap-bxh-title=""
              className="text-sm font-extrabold uppercase tracking-wider text-fg sm:text-base"
            >
              Bảng Xếp Hạng Thịnh Hành
            </h2>
            <p className="text-[11px] text-muted">Cập nhật theo lượt xem thực tế</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs font-semibold">
          <span className="rounded-full border border-sky-400/35 bg-sky-500/15 px-3 py-1 text-sky-400 tabular-nums">
            <span data-gsap-count={items.length} data-gsap-suffix=" phim">
              {items.length} phim
            </span>
          </span>
          {totalTopViews > 0 && (
            <span className="rounded-full border border-blue-500/35 bg-blue-600/15 px-3 py-1 text-sky-300 tabular-nums">
              <span data-gsap-count={totalTopViews} data-gsap-suffix=" lượt xem">
                {formatCount(totalTopViews)} lượt xem
              </span>
            </span>
          )}
        </div>
      </div>

      {/* Thanh bo loc nhanh bang pill */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Lọc theo loại phim"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-surface/90 p-1"
        >
          {TYPE_OPTIONS.map((opt) => {
            const active = activeType === opt.value;
            return (
              <Link
                key={opt.value}
                href={trendingHref(opt.value, activeWindow)}
                scroll={false}
                onClick={handleCaptureFlip}
                aria-current={active ? "page" : undefined}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-md shadow-blue-500/25"
                    : "text-muted hover:bg-surface-hover hover:text-fg"
                }`}
              >
                {opt.label}
              </Link>
            );
          })}
        </div>

        <div
          role="group"
          aria-label="Lọc theo khoảng thời gian"
          className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-border bg-surface/90 p-1"
        >
          {WINDOW_OPTIONS.map((opt) => {
            const active = activeWindow === opt.value;
            return (
              <Link
                key={opt.value}
                href={trendingHref(activeType, opt.value)}
                scroll={false}
                onClick={handleCaptureFlip}
                aria-current={active ? "page" : undefined}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-md shadow-blue-500/25"
                    : "text-muted hover:bg-surface-hover hover:text-fg"
                }`}
              >
                {opt.label}
              </Link>
            );
          })}
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="Chưa có dữ liệu xu hướng"
          description="Chưa ghi nhận lượt xem nào cho bộ lọc này. Hãy xem phim hoặc thử khung thời gian khác."
        />
      ) : (
        <>
          {/* Top 1, 2, 3 podium */}
          <section aria-label="Top 3 nổi bật nhất" className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {podium.map((item, idx) => {
              const rank = item.rank > 0 ? item.rank : idx + 1;
              const style = PODIUM_STYLES[rank] ?? PODIUM_STYLES[3];
              const { movie } = item;
              const href = movieDetailHref(item);
              const imgSrc = getBestMovieImage(movie, "portrait");
              const fallbackSrc = getFallbackMovieImage(movie, "portrait");
              const epBadge = badgeLabel(movie);
              const kindLabel = typeLabel(movie.type);
              const viewCount = itemViewCount(item, activeWindow);
              const viewText = viewsLabel(item, activeWindow);

              return (
                <article
                  key={`${movie.provider}:${movie.slug}:${rank}`}
                  data-gsap-bxh-podium=""
                  data-gsap-flip-id={`${movie.provider}:${movie.slug}`}
                  className={`group relative overflow-hidden rounded-[var(--ux-radius-card,0.5rem)] border p-3.5 transition duration-300 hover:-translate-y-0.5 ${style.card}`}
                >
                  <div className={`seasonal-movie-card relative aspect-[2/3] overflow-hidden rounded-[var(--ux-radius-card,0.5rem)] bg-surface ${style.ring}`}>
                    <Thumb
                      src={imgSrc}
                      fallbackSrc={fallbackSrc}
                      alt={movie.name}
                      priority
                      objectPosition="top"
                      expectedAspect="portrait"
                      sizes="(max-width: 1024px) 100vw, 33vw"
                      className="transition-transform duration-500 group-hover:scale-105"
                    />

                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/20 to-transparent"
                    />

                    <Link href={href} tabIndex={-1} aria-hidden="true" className="absolute inset-0" />

                    <span
                      aria-label={`Hạng ${rank}`}
                      className={`pointer-events-none absolute left-2.5 top-2.5 inline-flex h-8 min-w-8 items-center justify-center rounded-full px-2.5 text-xs font-black tracking-tight ${style.medal}`}
                    >
                      #<span data-gsap-count={rank}>{rank}</span>
                    </span>

                    <SaveButton movie={movie} className="absolute right-2.5 top-2.5" />

                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 scale-90 place-items-center rounded-full bg-gradient-to-r from-sky-400 to-blue-600 text-white opacity-0 shadow-[0_0_20px_rgba(37,99,235,0.65)] transition duration-300 group-hover:scale-100 group-hover:opacity-100"
                    >
                      <PlayIcon width={20} height={20} />
                    </span>

                    <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5 flex items-center justify-between gap-2">
                      <span className="rounded-full border border-sky-400/35 bg-black/75 px-2.5 py-0.5 text-[11px] font-semibold text-sky-400 backdrop-blur-sm">
                        {viewCount > 0 ? (
                          <span data-gsap-count={viewCount} data-gsap-suffix=" lượt xem">
                            {viewText}
                          </span>
                        ) : (
                          viewText
                        )}
                      </span>
                      {epBadge && (
                        <span className="rounded-md border border-white/15 bg-black/75 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                          {epBadge}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="mt-3 space-y-1.5">
                    <h2 className="line-clamp-2-title text-base font-bold leading-snug text-fg transition-colors group-hover:text-brand">
                      <Link href={href}>{movie.name}</Link>
                    </h2>

                    {movie.originName && (
                      <p className="truncate text-xs text-muted">{movie.originName}</p>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      {movie.year && (
                        <span className="rounded-md bg-chip px-2 py-0.5 text-[11px] font-medium text-fg/85">
                          {movie.year}
                        </span>
                      )}
                      {kindLabel && (
                        <span className="rounded-md bg-chip px-2 py-0.5 text-[11px] font-medium text-fg/85">
                          {kindLabel}
                        </span>
                      )}
                      {movie.quality && (
                        <span className="rounded-md bg-brand/15 px-2 py-0.5 text-[11px] font-semibold text-brand">
                          {movie.quality}
                        </span>
                      )}
                      {movie.categories.slice(0, 2).map((cat) => (
                        <Link
                          key={cat.slug}
                          href={`/the-loai/${cat.slug}`}
                          className="rounded-md bg-chip px-2 py-0.5 text-[11px] text-muted transition hover:bg-chip-hover hover:text-fg"
                        >
                          {cat.name}
                        </Link>
                      ))}
                    </div>
                  </div>
                </article>
              );
            })}
          </section>

          {/* Hang #4 tro di */}
          {rest.length > 0 && (
            <section aria-label="Bảng xếp hạng tiếp theo" className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-bold text-fg sm:text-lg">Bảng xếp hạng tiếp theo</h2>
                <span className="text-xs text-muted">Top {items.length}</span>
              </div>

              <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
                {rest.map((item, idx) => {
                  const rank = item.rank > 0 ? item.rank : idx + 4;
                  return (
                    <MovieCard
                      key={`${item.movie.provider}:${item.movie.slug}:${rank}`}
                      movie={item.movie}
                      variant="portrait"
                      rank={rank}
                      footnote={viewsLabel(item, activeWindow)}
                      priority={idx < 6}
                    />
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
