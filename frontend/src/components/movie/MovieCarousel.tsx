/* Lucian UX/UI Prompt #339 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#339 */
"use client";

import Link from "next/link";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { MovieCard, type MovieCardVariant } from "@/components/movie/MovieCard";
import { ChevronLeftIcon, ChevronRightIcon } from "@/components/ui/icons";
import { ScrambleLabel } from "@/components/ui/ScrambleLabel";
import { historyProgressPercent, useWatchHistory } from "@/lib/library";
import type { MovieSummary } from "@/lib/types";
import { useDragScroll } from "@/lib/useDragScroll";

interface MovieCarouselProps {
  title: string;
  subtitle?: string;
  href?: string;
  movies: MovieSummary[];
  provider?: string;
  variant?: MovieCardVariant;
  numbered?: boolean;
  rankNotes?: Record<string, string>;
  contained?: boolean;
  priorityFirst?: boolean;
}

const ITEM_WIDTH_BY_VARIANT: Record<MovieCardVariant, string> = {
  landscape: "w-[230px] shrink-0 snap-start sm:w-[265px] lg:w-[290px]",
  portrait:
    "w-[138px] shrink-0 snap-start sm:w-[156px] md:w-[168px] lg:w-[174px] xl:w-[170px] 2xl:w-[182px]",
  "featured-portrait": "w-[210px] shrink-0 snap-start sm:w-[238px] lg:w-[266px]",
  short:
    "w-[144px] shrink-0 snap-start sm:w-[162px] md:w-[176px] lg:w-[184px] xl:w-[180px] 2xl:w-[192px]",
};

/**
 * Hang phim truot ngang phong cach OTT: co nut mui ten kinh mo hai ben,
 * ho tro cuon ngang muot va snap tung card theo 3 bien the anh.
 */
export const MovieCarousel = memo(function MovieCarousel({
  title,
  subtitle,
  href,
  movies,
  provider,
  variant = "portrait",
  numbered = false,
  rankNotes,
  contained = false,
  priorityFirst = false,
}: MovieCarouselProps) {
  const runtime = useOptionalSiteRuntime();
  const { entryFor } = useWatchHistory();
  const visibleMovies = useMemo(() => {
    const overrides = runtime?.movieOverrides;
    if (!overrides) return movies;
    return movies.filter((m) => !overrides[`${provider ?? m.provider}:${m.slug}`]?.hidden);
  }, [movies, provider, runtime?.movieOverrides]);

  const trackRef = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const { isDragging, dragHandlers } = useDragScroll(trackRef);

  const measure = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft < max - 4 });
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure, visibleMovies.length]);

  const scroll = useCallback((direction: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.78, behavior: "smooth" });
  }, []);

  if (visibleMovies.length === 0) return null;

  return (
    <section className="relative">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="border-0 text-lg font-bold tracking-tight text-fg sm:text-xl">
            <ScrambleLabel text={title} triggerOnView />
          </h2>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => scroll(-1)}
              disabled={!edges.left}
              aria-label={`Cuộn ${title} sang trái`}
              className="motion-btn grid size-8 place-items-center rounded-full border border-border bg-surface/90 text-fg hover:border-brand/50 hover:bg-surface-hover disabled:opacity-30"
            >
              <ChevronLeftIcon width={18} height={18} />
            </button>
            <button
              type="button"
              onClick={() => scroll(1)}
              disabled={!edges.right}
              aria-label={`Cuộn ${title} sang phải`}
              className="motion-btn grid size-8 place-items-center rounded-full border border-border bg-surface/90 text-fg hover:border-brand/50 hover:bg-surface-hover disabled:opacity-30"
            >
              <ChevronRightIcon width={18} height={18} />
            </button>
          </div>

          {href && (
            <Link
              href={href}
              className="inline-flex items-center gap-1 rounded-full border border-sky-400/30 bg-sky-500/10 px-3.5 py-1.5 text-xs font-semibold text-sky-400 transition-[background-color,border-color,color] duration-200 ease-[var(--ease-out)] hover:border-sky-400/60 hover:bg-sky-500/20 hover:text-sky-300"
            >
              Xem tất cả
              <ChevronRightIcon width={14} height={14} />
            </Link>
          )}
        </div>
      </div>

      <ul
        ref={trackRef}
        {...dragHandlers}
        className={`ux no-scrollbar flex snap-x snap-mandatory select-none gap-4 overflow-x-auto pb-2 ${
          contained ? "mx-0 px-0" : "-mx-5 px-5 sm:-mx-8 sm:px-8 lg:-mx-12 lg:px-12"
        } ${
          isDragging ? "cursor-grabbing" : edges.left || edges.right ? "cursor-grab" : ""
        }`}
      >
        {visibleMovies.map((movie, index) => {
          const cardSource = provider ?? movie.provider;
          const progressPercent = historyProgressPercent(entryFor(movie.slug, cardSource));
          return (
            <li
              key={`${movie.provider}-${movie.slug}-${index}`}
              className={ITEM_WIDTH_BY_VARIANT[variant]}
            >
              <MovieCard
                movie={movie}
                provider={cardSource}
                priority={priorityFirst && index < 2}
                variant={variant}
                rank={numbered ? index + 1 : undefined}
                rankNote={rankNotes?.[`${cardSource}:${movie.slug}`]}
                progressPercent={progressPercent}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
});
