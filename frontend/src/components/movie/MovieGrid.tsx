"use client";

import { useMemo } from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { MovieCard, type MovieCardVariant } from "@/components/movie/MovieCard";
import type { MovieSummary } from "@/lib/types";

interface MovieGridProps {
  movies: MovieSummary[];
  provider?: string;
  directWatch?: boolean;
}

/**
 * Luoi phim the doc 2 -> 3 -> 4 -> 5 -> 6 -> 7 -> 8 cot responsive tu 360px den 4K,
 * ket hop bo loc phim bi an tu Studio va ty le 4:5 cho Phim Ngan.
 */
export function MovieGrid({ movies, provider, directWatch = false }: MovieGridProps) {
  const runtime = useOptionalSiteRuntime();
  const cardStyle = runtime?.studio.theme.cardStyle ?? "portrait";
  const variant: MovieCardVariant = directWatch
    ? "short"
    : cardStyle === "featured-portrait"
      ? "featured-portrait"
      : "portrait";

  const visibleMovies = useMemo(() => {
    const overrides = runtime?.movieOverrides;
    if (!overrides) return movies;
    return movies.filter((m) => !overrides[`${provider ?? m.provider}:${m.slug}`]?.hidden);
  }, [movies, provider, runtime?.movieOverrides]);

  const gridClass =
    "grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-7 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8";

  return (
    <div className={gridClass}>
      {visibleMovies.map((movie, index) => (
        <MovieCard
          key={`${movie.provider}-${movie.slug}-${index}`}
          movie={movie}
          provider={provider}
          priority={index < 4}
          variant={variant}
          directWatch={directWatch}
        />
      ))}
    </div>
  );
}

/** Khung xuong hien khi du lieu dang duoc tai. */
export function MovieGridSkeleton({
  count = 12,
  short = false,
}: {
  count?: number;
  short?: boolean;
}) {
  return (
    <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-7 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 2xl:grid-cols-7 3xl:grid-cols-8">
      {Array.from({ length: count }, (_, index) => (
        <div key={index}>
          <div
            className={`skeleton ${short ? "aspect-[4/5]" : "aspect-[2/3]"} rounded-[var(--ux-radius-card,0.5rem)]`}
          />
          <div className="mt-2.5 space-y-2">
            <div className="skeleton h-4 w-4/5 rounded" />
            <div className="skeleton h-3 w-3/5 rounded" />
            <div className="skeleton h-3 w-2/5 rounded" />
          </div>
        </div>
      ))}
    </div>
  );
}
