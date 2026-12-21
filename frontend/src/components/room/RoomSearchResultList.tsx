"use client";

import { useEffect, useRef } from "react";

import { Thumb } from "@/components/movie/Thumb";
import type { RoomSearchMovie } from "@/components/room/useRoomMovieSearch";
import { getBestMovieImage, getFallbackMovieImage } from "@/lib/format";

interface RoomSearchResultListProps {
  trimmed: string;
  movies: RoomSearchMovie[];
  totalMovies: number;
  hasMore: boolean;
  searching: boolean;
  loadingMore: boolean;
  error: string | null;
  disabled?: boolean;
  emptyPrompt?: string;
  maxHeightClass?: string;
  actionLabel: (movie: RoomSearchMovie) => string;
  onSelect: (movie: RoomSearchMovie) => void;
  onLoadMore: () => void;
  onRetry: () => void;
}

/**
 * Danh sach ket qua tim phim dung chung cho Sanh Xem chung va Modal trong phong:
 * hien ro tong so ket qua va tu dong tai them khi cuon den cuoi danh sach.
 */
export function RoomSearchResultList({
  trimmed,
  movies,
  totalMovies,
  hasMore,
  searching,
  loadingMore,
  error,
  disabled = false,
  emptyPrompt,
  maxHeightClass = "max-h-80",
  actionLabel,
  onSelect,
  onLoadMore,
  onRetry,
}: RoomSearchResultListProps) {
  const scrollRootRef = useRef<HTMLDivElement | null>(null);
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const root = scrollRootRef.current;
    const sentinel = sentinelRef.current;
    if (!root || !sentinel || !hasMore || searching || loadingMore || error) return;
    if (typeof IntersectionObserver === "undefined") return;

    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          onLoadMore();
        }
      },
      { root, rootMargin: "80px" },
    );
    io.observe(sentinel);
    return () => io.disconnect();
  }, [hasMore, searching, loadingMore, error, onLoadMore, movies.length]);

  const showHeader = trimmed.length >= 2 && !searching && (movies.length > 0 || totalMovies > 0);
  const remaining = Math.max(0, totalMovies - movies.length);

  return (
    <div className="mt-3 min-w-0 max-w-full space-y-2 overflow-hidden">
      {showHeader && (
        <div className="flex min-w-0 items-center justify-between gap-2 px-0.5 text-xs text-muted">
          <span className="truncate">
            Tìm thấy <strong className="font-semibold text-fg">{totalMovies}</strong> kết quả
          </span>
          {movies.length < totalMovies && (
            <span className="shrink-0 whitespace-nowrap">
              Đang hiện {movies.length}/{totalMovies}
            </span>
          )}
        </div>
      )}

      <div
        ref={scrollRootRef}
        className={`${maxHeightClass} min-w-0 max-w-full space-y-2 overflow-x-hidden overflow-y-auto pr-0.5`}
      >
        {trimmed.length < 2 && emptyPrompt && (
          <p className="py-6 text-center text-xs text-muted">{emptyPrompt}</p>
        )}

        {trimmed.length >= 2 && searching && (
          <p className="py-6 text-center text-xs text-muted">Đang tìm phim...</p>
        )}

        {trimmed.length >= 2 && !searching && error && movies.length === 0 && (
          <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-center text-xs text-red-300">
            <p>{error}</p>
            <button
              type="button"
              onClick={onRetry}
              className="mt-2 rounded-lg border border-red-400/40 px-3 py-1 font-semibold text-red-200 transition hover:bg-red-500/20"
            >
              Thử lại
            </button>
          </div>
        )}

        {trimmed.length >= 2 && !searching && !error && movies.length === 0 && (
          <p className="py-6 text-center text-xs text-muted">Không tìm thấy phim phù hợp.</p>
        )}

        {movies.map((movie) => {
          const itemKey = `${movie.provider}:${movie.slug}`;
          const metaParts = [
            movie.year ? `Năm ${movie.year}` : null,
            movie.quality,
            movie.episodeCurrent,
          ].filter(Boolean);

          return (
            <button
              key={itemKey}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(movie)}
              className="flex w-full min-w-0 max-w-full items-center gap-2.5 overflow-hidden rounded-xl border border-border bg-chip/60 p-2.5 text-left transition hover:border-brand/50 hover:bg-chip-hover disabled:cursor-wait disabled:opacity-65 sm:gap-3"
            >
              <div className="relative aspect-[2/3] w-10 shrink-0 overflow-hidden rounded-lg bg-surface-hover">
                <Thumb
                  src={getBestMovieImage(movie, "portrait")}
                  fallbackSrc={getFallbackMovieImage(movie, "portrait")}
                  alt={movie.name}
                  sizes="44px"
                  objectPosition="top"
                  expectedAspect="portrait"
                />
              </div>
              <div className="min-w-0 flex-1 overflow-hidden">
                <p className="truncate text-sm font-semibold text-fg">{movie.name}</p>
                {movie.originName && movie.originName !== movie.name && (
                  <p className="truncate text-[11px] text-muted">{movie.originName}</p>
                )}
                <p className="truncate text-xs text-muted">
                  {metaParts.length > 0 ? metaParts.join(" · ") : "Mới cập nhật"}
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-full bg-brand/15 px-2.5 py-1 text-[11px] font-semibold text-brand sm:px-3 sm:text-xs">
                {actionLabel(movie)}
              </span>
            </button>
          );
        })}

        {error && movies.length > 0 && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-300">
            <span className="truncate">{error}</span>
            <button
              type="button"
              onClick={onRetry}
              className="shrink-0 font-semibold text-red-200 underline"
            >
              Thử lại
            </button>
          </div>
        )}

        {hasMore && (
          <div ref={sentinelRef} className="pt-1 text-center">
            <button
              type="button"
              disabled={disabled || loadingMore}
              onClick={onLoadMore}
              className="w-full rounded-xl border border-border bg-chip/50 py-2 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-chip-hover disabled:opacity-60"
            >
              {loadingMore
                ? "Đang tải thêm phim..."
                : remaining > 0
                  ? `Tải thêm (còn ${remaining} phim)`
                  : "Tải thêm phim"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
