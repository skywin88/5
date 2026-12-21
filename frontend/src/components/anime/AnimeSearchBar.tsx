"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";

import { Thumb } from "@/components/movie/Thumb";
import { ChevronRightIcon, CloseIcon, SearchIcon } from "@/components/ui/icons";
import { ScrambleLabel } from "@/components/ui/ScrambleLabel";
import { movieInfoHref } from "@/lib/movie-routes";
import type { MovieSummary } from "@/lib/types";

const DEBOUNCE_MS = 250;
const MAX_SUGGESTED = 8;
const SEARCH_LIMIT = 10;

interface AnimeSearchBarProps {
  suggestedMovies: MovieSummary[];
}

interface SearchState {
  query: string;
  status: "idle" | "loading" | "done" | "error";
  movies: MovieSummary[];
  total: number;
}

const INITIAL_SEARCH_STATE: SearchState = {
  query: "",
  status: "idle",
  movies: [],
  total: 0,
};

function extractSearchResults(payload: unknown): { movies: MovieSummary[]; total: number } {
  if (!payload || typeof payload !== "object") return { movies: [], total: 0 };
  const root = payload as Record<string, unknown>;
  const data =
    root.data && typeof root.data === "object" && !Array.isArray(root.data)
      ? (root.data as Record<string, unknown>)
      : root;

  const list = Array.isArray(root.data)
    ? root.data
    : Array.isArray(data.movies)
      ? data.movies
      : Array.isArray(data.items)
        ? data.items
        : Array.isArray(root.movies)
          ? root.movies
          : Array.isArray(root.items)
            ? root.items
            : [];

  const movies = list.filter(
    (item): item is MovieSummary =>
      typeof item === "object" &&
      item !== null &&
      typeof (item as Partial<MovieSummary>).slug === "string" &&
      typeof (item as Partial<MovieSummary>).name === "string",
  );

  const meta =
    data.meta && typeof data.meta === "object" ? (data.meta as Record<string, unknown>) : null;
  const totalRaw =
    typeof data.totalMovies === "number"
      ? data.totalMovies
      : typeof data.total === "number"
        ? data.total
        : typeof meta?.totalItems === "number"
          ? meta.totalItems
          : movies.length;

  return { movies, total: Math.max(movies.length, totalRaw) };
}

/**
 * Thanh tim kiem danh rieng cho trang Anime:
 * - Khi focus va chua go >= 2 ky tu: hien bang DE XUAT tu cac anime noi bat.
 * - Khi go >= 2 ky tu: debounce 250ms goi /api/anime/search?keyword=...&limit=10.
 */
export function AnimeSearchBar({ suggestedMovies }: AnimeSearchBarProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const dotPatternId = useId();
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searchState, setSearchState] = useState<SearchState>(INITIAL_SEARCH_STATE);

  const query = value.trim();
  const isLiveMode = query.length >= 2;

  const dedupedSuggested = useMemo<MovieSummary[]>(() => {
    const seen = new Set<string>();
    const list: MovieSummary[] = [];
    for (const movie of suggestedMovies) {
      if (!movie?.slug) continue;
      const key = `${(movie.provider || "meophim.com").toLowerCase()}:${movie.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(movie);
      if (list.length >= MAX_SUGGESTED) break;
    }
    return list;
  }, [suggestedMovies]);

  useEffect(() => {
    if (!open || !isLiveMode) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearchState((prev) => ({
        query,
        status: "loading",
        movies: prev.query === query ? prev.movies : [],
        total: prev.query === query ? prev.total : 0,
      }));

      fetch(
        `/api/anime/search?keyword=${encodeURIComponent(query)}&limit=${SEARCH_LIMIT}`,
        { signal: controller.signal, cache: "no-store" },
      )
        .then(async (res) => {
          const json = (await res.json().catch(() => null)) as unknown;
          if (!res.ok) {
            throw new Error("SEARCH_FAILED");
          }
          return extractSearchResults(json);
        })
        .then(({ movies, total }) => {
          if (controller.signal.aborted) return;
          setSearchState({ query, status: "done", movies, total });
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setSearchState({ query, status: "error", movies: [], total: 0 });
        });
    }, DEBOUNCE_MS);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isLiveMode, open, query]);

  const activeItems = useMemo(
    () => (isLiveMode ? (searchState.query === query ? searchState.movies : []) : dedupedSuggested),
    [dedupedSuggested, isLiveMode, query, searchState.movies, searchState.query],
  );

  const isLoading = isLiveMode && (searchState.query !== query || searchState.status === "loading");
  const isError = isLiveMode && searchState.query === query && searchState.status === "error";
  const showEmptySearch =
    isLiveMode &&
    !isLoading &&
    !isError &&
    searchState.query === query &&
    searchState.status === "done" &&
    activeItems.length === 0;

  const fullSearchHref = isLiveMode
    ? `/tim-kiem?keyword=${encodeURIComponent(query)}`
    : "/duyet?type=hoat-hinh";

  const handleClear = useCallback(() => {
    setValue("");
    setActiveIndex(-1);
    setSearchState(INITIAL_SEARCH_STATE);
    inputRef.current?.focus();
    setOpen(true);
  }, []);

  const handleOpenMovie = useCallback(
    (movie: MovieSummary) => {
      setOpen(false);
      router.push(movieInfoHref(movie.slug, movie.provider || "meophim.com"));
    },
    [router],
  );

  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (activeIndex >= 0 && activeIndex < activeItems.length) {
        handleOpenMovie(activeItems[activeIndex]);
        return;
      }
      if (!query) return;
      setOpen(false);
      router.push(`/tim-kiem?keyword=${encodeURIComponent(query)}`);
    },
    [activeIndex, activeItems, handleOpenMovie, query, router],
  );

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (event.key === "ArrowDown" && activeItems.length > 0) {
        event.preventDefault();
        setOpen(true);
        setActiveIndex((prev) => (prev + 1) % activeItems.length);
      } else if (event.key === "ArrowUp" && activeItems.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev <= 0 ? activeItems.length - 1 : prev - 1));
      }
    },
    [activeItems.length],
  );

  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const container = containerRef.current;
      if (container && !container.contains(event.target as Node | null)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  const showDropdown =
    open && (isLiveMode ? true : dedupedSuggested.length > 0);

  return (
    <div
      ref={containerRef}
      className="relative z-30 mb-6 w-full max-w-2xl sm:mb-8"
    >
      <form onSubmit={handleSubmit} role="search" aria-label="Tìm kiếm Anime">
        <div className="seasonal-frost-panel flex h-11 items-center gap-2.5 rounded-full border border-sky-500/45 bg-[#08111f]/90 px-4 shadow-[0_0_24px_rgba(14,165,233,0.14)] backdrop-blur-md transition focus-within:border-sky-400 focus-within:ring-2 focus-within:ring-sky-400/25 focus-within:shadow-[0_0_28px_rgba(56,189,248,0.28)] sm:h-12">
          <SearchIcon width={18} height={18} className="shrink-0 text-sky-400" />
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setActiveIndex(-1);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={handleKeyDown}
            placeholder="Tìm anime..."
            aria-label="Tìm anime..."
            autoComplete="off"
            className="h-full min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-sky-200/45 sm:text-[15px]"
          />
          {value.length > 0 ? (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Xoá từ khoá tìm kiếm"
              className="grid size-7 shrink-0 place-items-center rounded-full text-sky-200/70 transition hover:bg-sky-500/15 hover:text-white"
            >
              <CloseIcon width={15} height={15} />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="hidden h-7 w-7 shrink-0 place-items-center rounded-lg border border-sky-400/25 bg-sky-500/10 text-xs font-semibold text-sky-300 sm:grid"
            >
              /
            </kbd>
          )}
        </div>
      </form>

      {showDropdown && (
        <div className="seasonal-frost-panel absolute inset-x-0 top-[calc(100%+0.5rem)] z-40 overflow-hidden rounded-2xl border border-sky-400/25 bg-[#0a1322]/95 shadow-[0_24px_60px_rgba(2,10,24,0.88)] backdrop-blur-xl">
          <svg
            aria-hidden="true"
            viewBox="0 0 180 180"
            className="pointer-events-none absolute -right-4 -top-4 size-44 text-sky-400/20"
            fill="none"
          >
            <circle cx="140" cy="40" r="28" stroke="currentColor" strokeWidth="1" />
            <circle cx="140" cy="40" r="48" stroke="currentColor" strokeWidth="1" />
            <circle cx="140" cy="40" r="68" stroke="currentColor" strokeWidth="1" />
            <circle cx="140" cy="40" r="88" stroke="currentColor" strokeWidth="1" />
          </svg>
          {/* Hoa tiet luoi cham tinh te o goc duoi trai (tham chieu Anh 7) */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute bottom-2 left-2 h-16 w-20 text-sky-400/15"
            fill="currentColor"
          >
            <defs>
              <pattern id={dotPatternId} x="0" y="0" width="12" height="12" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1.25" />
              </pattern>
            </defs>
            <rect width="100%" height="100%" fill={`url(#${dotPatternId})`} />
          </svg>
          <div className="relative z-10 flex items-center justify-between border-b border-sky-400/15 px-4 py-2.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300/80">
              {isLiveMode ? (
                "Kết quả Anime"
              ) : (
                <ScrambleLabel text="ĐỀ XUẤT" active={showDropdown && !isLiveMode} />
              )}
            </span>
            {isLiveMode && !isLoading && searchState.total > 0 && (
              <span className="text-[11px] font-medium text-sky-200/65">
                {searchState.total} kết quả
              </span>
            )}
          </div>

          <div className="relative z-10 max-h-[min(60vh,420px)] overflow-y-auto p-1.5">
            {isLoading && activeItems.length === 0 ? (
              <div className="flex items-center gap-2.5 px-3 py-5 text-sm text-muted">
                <span className="size-4 animate-spin rounded-full border-2 border-brand border-t-transparent" />
                <span>Đang tìm anime...</span>
              </div>
            ) : isError ? (
              <p className="px-3 py-5 text-center text-sm text-muted">
                Không thể tìm kiếm anime lúc này. Vui lòng thử lại.
              </p>
            ) : showEmptySearch ? (
              <p className="px-3 py-5 text-center text-sm text-muted">
                Không tìm thấy anime phù hợp cho &ldquo;{query}&rdquo;.
              </p>
            ) : (
              <ul className="space-y-0.5">
                {activeItems.map((movie, index) => {
                  const active = index === activeIndex;
                  const meta = [movie.year, movie.episodeCurrent, movie.quality]
                    .filter(Boolean)
                    .join(" · ");
                  const href = movieInfoHref(movie.slug, movie.provider || "meophim.com");

                  return (
                    <li key={`${movie.provider || "meophim.com"}-${movie.slug}`}>
                      <Link
                        href={href}
                        onClick={() => setOpen(false)}
                        onMouseEnter={() => setActiveIndex(index)}
                        className={`group flex items-center gap-3 rounded-xl px-2.5 py-2 transition ${
                          active ? "bg-sky-500/15" : "hover:bg-sky-500/10"
                        }`}
                      >
                        <div className="relative h-14 w-10 shrink-0 overflow-hidden rounded-lg border border-sky-400/15 bg-sky-950/60">
                          <Thumb
                            src={movie.posterUrl || movie.thumbUrl}
                            fallbackSrc={movie.thumbUrl || movie.posterUrl}
                            alt={movie.name}
                            sizes="48px"
                            className="size-full object-cover"
                          />
                        </div>

                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-white transition-colors group-hover:text-sky-300">
                            {movie.name}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-sky-200/60">
                            {meta || movie.originName || "Anime"}
                          </p>
                        </div>

                        <ChevronRightIcon
                          width={16}
                          height={16}
                          className="shrink-0 text-sky-300/60 transition group-hover:translate-x-0.5 group-hover:text-sky-300"
                        />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {isLiveMode && (
            <div className="relative z-10 border-t border-sky-400/15 bg-[#08111f]/90 px-4 py-2.5">
              <Link
                href={fullSearchHref}
                onClick={() => setOpen(false)}
                className="flex items-center justify-between gap-2 text-xs font-semibold text-sky-400 transition hover:underline"
              >
                <span className="truncate">
                  Xem đầy đủ kết quả cho &ldquo;{query}&rdquo;
                </span>
                <span className="shrink-0 rounded border border-sky-400/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] text-sky-300">
                  Enter
                </span>
              </Link>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
