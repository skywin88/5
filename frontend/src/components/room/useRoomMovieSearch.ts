"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { ProviderCode } from "@/lib/types";

export interface RoomSearchMovie {
  slug: string;
  name: string;
  originName: string | null;
  year: number | null;
  quality: string | null;
  episodeCurrent: string | null;
  thumbUrl: string | null;
  posterUrl: string | null;
  provider: ProviderCode;
}

interface SearchPagePayload {
  movies?: RoomSearchMovie[];
  totalMovies?: number;
  page?: number;
  totalPages?: number;
  hasMore?: boolean;
  message?: string;
}

const DEFAULT_PAGE_SIZE = 24;
const DEBOUNCE_MS = 280;

function mergeUniqueMovies(prev: RoomSearchMovie[], next: RoomSearchMovie[]): RoomSearchMovie[] {
  const seen = new Set(prev.map((m) => `${m.provider}:${m.slug}`));
  const merged = [...prev];
  for (const item of next) {
    const key = `${item.provider}:${item.slug}`;
    if (!seen.has(key)) {
      seen.add(key);
      merged.push(item);
    }
  }
  return merged;
}

/**
 * Hook tim kiem phim co phan trang dung chung cho Sanh Xem chung va Modal doi phim trong phong:
 * - Debounce + AbortController chong race condition khi go nhanh.
 * - Tai tuan tu toi het toan bo trang ket qua giong trang /tim-kiem.
 */
export function useRoomMovieSearch({
  keyword,
  enabled = true,
  pageSize = DEFAULT_PAGE_SIZE,
}: {
  keyword: string;
  enabled?: boolean;
  pageSize?: number;
}) {
  const trimmed = keyword.trim();
  const active = enabled && trimmed.length >= 2;

  const [movies, setMovies] = useState<RoomSearchMovie[]>([]);
  const [totalMovies, setTotalMovies] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const activeQueryRef = useRef("");
  const loadMoreControllerRef = useRef<AbortController | null>(null);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    activeQueryRef.current = active ? trimmed : "";
    loadMoreControllerRef.current?.abort();
    loadMoreControllerRef.current = null;
    loadingMoreRef.current = false;

    if (!active) return;

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setLoadingMore(false);
      setError(null);
      try {
        const res = await fetch(
          `/api/suggest?keyword=${encodeURIComponent(trimmed)}&page=1&limit=${pageSize}`,
          { signal: controller.signal },
        );
        const data = (await res.json().catch(() => null)) as SearchPagePayload | null;
        if (controller.signal.aborted || activeQueryRef.current !== trimmed) return;

        if (!res.ok) {
          setMovies([]);
          setTotalMovies(0);
          setPage(1);
          setTotalPages(0);
          setHasMore(false);
          setError(data?.message ?? `Tìm kiếm thất bại (HTTP ${res.status}).`);
          return;
        }

        const list = Array.isArray(data?.movies) ? data.movies : [];
        const total = typeof data?.totalMovies === "number" ? data.totalMovies : list.length;
        const curPage = typeof data?.page === "number" ? data.page : 1;
        const totPages = typeof data?.totalPages === "number" ? data.totalPages : list.length > 0 ? 1 : 0;

        setMovies(list);
        setTotalMovies(Math.max(total, list.length));
        setPage(curPage);
        setTotalPages(totPages);
        setHasMore(Boolean(data?.hasMore ?? curPage < totPages));
      } catch {
        if (!controller.signal.aborted) {
          setError("Không kết nối được tới máy chủ tìm kiếm.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [active, trimmed, pageSize, retryToken]);

  const loadMore = useCallback(async () => {
    if (!active || searching || loadingMoreRef.current || !hasMore) return;
    const nextPage = page + 1;
    const querySnapshot = trimmed;

    loadMoreControllerRef.current?.abort();
    const controller = new AbortController();
    loadMoreControllerRef.current = controller;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/suggest?keyword=${encodeURIComponent(querySnapshot)}&page=${nextPage}&limit=${pageSize}`,
        { signal: controller.signal },
      );
      const data = (await res.json().catch(() => null)) as SearchPagePayload | null;
      if (controller.signal.aborted || activeQueryRef.current !== querySnapshot) return;

      if (!res.ok) {
        setError(data?.message ?? `Không tải thêm được (HTTP ${res.status}).`);
        return;
      }

      const incoming = Array.isArray(data?.movies) ? data.movies : [];
      const curPage = typeof data?.page === "number" ? data.page : nextPage;
      const totPages = typeof data?.totalPages === "number" ? data.totalPages : totalPages;

      setMovies((prev) => mergeUniqueMovies(prev, incoming));
      if (typeof data?.totalMovies === "number") {
        setTotalMovies((prev) => Math.max(prev, data.totalMovies ?? 0));
      }
      setPage(curPage);
      setTotalPages(totPages);
      setHasMore(Boolean(data?.hasMore ?? curPage < totPages));
    } catch {
      if (!controller.signal.aborted) {
        setError("Không tải thêm được kết quả.");
      }
    } finally {
      if (loadMoreControllerRef.current === controller) {
        loadMoreControllerRef.current = null;
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, [active, searching, hasMore, page, trimmed, pageSize, totalPages]);

  const retry = useCallback(() => {
    if (movies.length > 0 && hasMore) {
      void loadMore();
      return;
    }
    setRetryToken((n) => n + 1);
  }, [movies.length, hasMore, loadMore]);

  if (!active) {
    return {
      trimmed,
      movies: [] as RoomSearchMovie[],
      totalMovies: 0,
      page: 1,
      totalPages: 0,
      hasMore: false,
      searching: false,
      loadingMore: false,
      error: null as string | null,
      loadMore,
      retry,
    };
  }

  return {
    trimmed,
    movies,
    totalMovies: Math.max(totalMovies, movies.length),
    page,
    totalPages,
    hasMore,
    searching,
    loadingMore,
    error,
    loadMore,
    retry,
  };
}
