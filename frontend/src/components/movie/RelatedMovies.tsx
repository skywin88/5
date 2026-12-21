"use client";

import { useEffect, useMemo, useState } from "react";

import { MovieCard } from "@/components/movie/MovieCard";
import { fetchRelatedMovies } from "@/lib/api-client";
import { useHydrated } from "@/lib/browser-store";
import { useRecentSearches, useRecentTopics } from "@/lib/library";
import type { MovieSummary } from "@/lib/types";

interface RelatedMoviesProps {
  movies: MovieSummary[];
  /** Nhan mo ta nguon goi y, vi du "cung the loai Hanh Dong". */
  reason?: string;
  /** Hien thi so thu tu xep hang 1, 2, 3... cho cot de xuat ben phai. */
  numbered?: boolean;
  /** Slug & provider phim hien tai de tu dong lam moi goi y theo tu khoa gan day. */
  slug?: string;
  provider?: string;
  /** Tu khoa/the loai cua phim dang xem de phoi hop voi lich su tim/xem. */
  movieKeywords?: string[];
}

/**
 * Hang phim goi y nam ngang ben duoi khu vuc noi dung chinh trang thong tin / xem phim,
 * tu dong cap nhat theo tu khoa/chu de nguoi dung vua xem hoac tim kiem.
 */
export function RelatedMovies({
  movies,
  reason,
  numbered = false,
  slug,
  provider,
  movieKeywords,
}: RelatedMoviesProps) {
  const hydrated = useHydrated();
  const { topics } = useRecentTopics();
  const { searches } = useRecentSearches();

  const [liveState, setLiveState] = useState<{
    key: string;
    movies: MovieSummary[];
    reason?: string;
  } | null>(null);

  const keywords = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    const add = (raw: string | undefined) => {
      const clean = raw?.trim();
      if (!clean || clean.length < 2) return;
      const lower = clean.toLowerCase();
      if (seen.has(lower)) return;
      seen.add(lower);
      list.push(clean);
    };
    for (const s of searches.slice(0, 2)) add(s.keyword);
    for (const t of topics.slice(0, 2)) add(t.topic);
    for (const mk of (movieKeywords ?? []).slice(0, 2)) add(mk);
    return list.slice(0, 4);
  }, [searches, topics, movieKeywords]);

  const requestKey = `${provider ?? ""}:${slug ?? ""}:${keywords.join(",")}`;

  useEffect(() => {
    if (!hydrated || !slug) return;
    if (topics.length === 0 && searches.length === 0) return;

    const controller = new AbortController();
    fetchRelatedMovies(slug, provider, keywords, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (Array.isArray(res?.movies) && res.movies.length > 0) {
          setLiveState({ key: requestKey, movies: res.movies, reason: res.reason });
        }
      })
      .catch(() => {
        // Giu nguyen danh sach SSR neu mang tam ngat.
      });

    return () => controller.abort();
  }, [hydrated, slug, provider, keywords, requestKey, topics.length, searches.length]);

  const activeMovies =
    liveState && liveState.key === requestKey && liveState.movies.length > 0
      ? liveState.movies
      : movies;
  const activeReason =
    liveState && liveState.key === requestKey && liveState.reason
      ? liveState.reason
      : reason;

  if (activeMovies.length === 0) {
    return null;
  }

  return (
    <section className="rounded-xl border border-border bg-surface/55 p-4 sm:p-5">
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg sm:text-base">Phim đề xuất</h2>
        {activeReason && <span className="text-xs text-muted">{activeReason}</span>}
      </div>

      <div className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 lg:grid lg:grid-cols-6 lg:gap-3.5 lg:overflow-visible lg:pb-0 xl:grid-cols-8">
        {activeMovies.slice(0, 8).map((movie, index) => (
          <div
            key={`${movie.provider ?? "meophim.com"}-${movie.slug}-${index}`}
            className="w-[136px] shrink-0 snap-start sm:w-[152px] lg:w-auto [&_.seasonal-movie-card]:!rounded-lg"
          >
            <MovieCard
              movie={movie}
              provider={movie.provider}
              variant="portrait"
              rank={numbered ? index + 1 : undefined}
            />
          </div>
        ))}
      </div>
    </section>
  );
}
