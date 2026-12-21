"use client";

import { CornerDownLeft, Search, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";

import { useShell } from "@/components/layout/ShellContext";
import { FilmIcon } from "@/components/ui/icons";
import { movieInfoHref } from "@/lib/movie-routes";
import type { MovieSummary, ProviderCode, Taxonomy, Top10PublicResponse } from "@/lib/types";

const DEBOUNCE_MS = 220;
const MAX_TOP_ITEMS = 8;
const MAX_LIVE_MOVIES = 8;
const MAX_GENRES = 4;

interface PaletteMovie {
  slug: string;
  name: string;
  originName?: string | null;
  year: number | null;
  score: number | null;
  type?: string | null;
  episodeCurrent?: string | null;
  posterUrl: string | null;
  thumbUrl: string | null;
  provider: ProviderCode;
}

type PaletteEntry =
  | { kind: "genre"; genre: Taxonomy }
  | { kind: "movie"; movie: PaletteMovie };

interface SuggestApiPayload {
  genres?: Taxonomy[];
  movies?: Array<{
    slug: string;
    name: string;
    originName?: string | null;
    year: number | null;
    type?: string | null;
    episodeCurrent?: string | null;
    thumbUrl: string | null;
    posterUrl: string | null;
    provider: ProviderCode;
    tmdb?: { voteAverage?: number | null } | null;
    imdb?: { voteAverage?: number | null } | null;
  }>;
  totalMovies?: number;
}

function formatMovieTypeUpper(type: string | null | undefined): string | null {
  if (!type) return null;
  const clean = type.trim().toLowerCase();
  if (clean === "series") return "PHIM BỘ";
  if (clean === "single") return "PHIM LẺ";
  if (clean === "hoathinh") return "ANIME";
  if (clean === "tvshows") return "TV SHOW";
  return clean.toUpperCase();
}

function fromMovieSummary(movie: MovieSummary): PaletteMovie {
  const rawScore = movie.tmdb?.voteAverage ?? movie.imdb?.voteAverage ?? 0;
  return {
    slug: movie.slug,
    name: movie.name,
    originName: movie.originName ?? null,
    year: movie.year ?? null,
    score: rawScore > 0 ? rawScore : null,
    type: movie.type ?? null,
    episodeCurrent: movie.episodeCurrent ?? null,
    posterUrl: movie.posterUrl ?? null,
    thumbUrl: movie.thumbUrl ?? null,
    provider: movie.provider,
  };
}

function fromSuggestMovie(movie: NonNullable<SuggestApiPayload["movies"]>[number]): PaletteMovie {
  const rawScore = movie.tmdb?.voteAverage ?? movie.imdb?.voteAverage ?? 0;
  return {
    slug: movie.slug,
    name: movie.name,
    originName: movie.originName ?? null,
    year: movie.year ?? null,
    score: rawScore > 0 ? rawScore : null,
    type: movie.type ?? null,
    episodeCurrent: movie.episodeCurrent ?? null,
    posterUrl: movie.posterUrl ?? null,
    thumbUrl: movie.thumbUrl ?? null,
    provider: movie.provider,
  };
}

/** Hop thoai tim kiem Command-K kieu rapphim.vip: nen mo, TOP PHIM TUAN mac dinh, go live + dieu huong phim mui ten. */
export function QuickSearchModal() {
  const { searchOpen, closeSearch } = useShell();
  const searchParams = useSearchParams();
  const urlKeyword = searchParams.get("keyword") ?? "";

  if (!searchOpen) return null;

  return <QuickSearchPalette key={urlKeyword} initialKeyword={urlKeyword} onClose={closeSearch} />;
}

function QuickSearchPalette({
  initialKeyword,
  onClose,
}: {
  initialKeyword: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const [value, setValue] = useState(initialKeyword);
  const [topMovies, setTopMovies] = useState<PaletteMovie[]>([]);
  const [topLoading, setTopLoading] = useState(true);
  const [liveGenres, setLiveGenres] = useState<Taxonomy[]>([]);
  const [liveMovies, setLiveMovies] = useState<PaletteMovie[]>([]);
  const [totalMatches, setTotalMatches] = useState(0);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const query = value.trim();
  const isTyping = query.length >= 2;

  useEffect(() => {
    inputRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Tai danh sach TOP PHIM TUAN khi mo modal (fallback sang goi y moi cap nhat neu top10 loi/rong).
  useEffect(() => {
    const controller = new AbortController();
    async function loadTopWeekly() {
      try {
        const res = await fetch("/api/public/top10", { signal: controller.signal });
        if (res.ok) {
          const json = (await res.json()) as { data?: Top10PublicResponse } & Partial<Top10PublicResponse>;
          const rawItems = json?.data?.items ?? json?.items ?? [];
          const mapped = rawItems
            .filter((item) => item?.movie?.slug)
            .slice(0, MAX_TOP_ITEMS)
            .map((item) => fromMovieSummary(item.movie));
          if (!controller.signal.aborted && mapped.length > 0) {
            setTopMovies(mapped);
            setTopLoading(false);
            return;
          }
        }
      } catch {
        // Fallback ben duoi neu top10 loi mang.
      }
      try {
        const fbRes = await fetch(`/api/suggest?mode=recommended&limit=${MAX_TOP_ITEMS}`, {
          signal: controller.signal,
        });
        if (fbRes.ok) {
          const fbJson = (await fbRes.json()) as SuggestApiPayload;
          if (!controller.signal.aborted && Array.isArray(fbJson?.movies)) {
            setTopMovies(fbJson.movies.slice(0, MAX_TOP_ITEMS).map(fromSuggestMovie));
          }
        }
      } catch {
        // Bo qua neu ca hai deu tam ngat.
      } finally {
        if (!controller.signal.aborted) setTopLoading(false);
      }
    }
    void loadTopWeekly();
    return () => controller.abort();
  }, []);

  // Tim kiem live khi nguoi dung go >= 2 ky tu.
  useEffect(() => {
    if (!isTyping) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      fetch(`/api/suggest?keyword=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<SuggestApiPayload>) : null))
        .then((payload) => {
          if (controller.signal.aborted) return;
          setLiveGenres((payload?.genres ?? []).slice(0, MAX_GENRES));
          setLiveMovies((payload?.movies ?? []).slice(0, MAX_LIVE_MOVIES).map(fromSuggestMovie));
          setTotalMatches(typeof payload?.totalMovies === "number" ? payload.totalMovies : 0);
          setActiveIndex(0);
          setSearching(false);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setLiveGenres([]);
            setLiveMovies([]);
            setTotalMatches(0);
            setSearching(false);
          }
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isTyping, query]);

  const displayedGenres = useMemo(
    () => (isTyping ? liveGenres : []),
    [isTyping, liveGenres],
  );
  const displayedMovies = useMemo(
    () => (isTyping ? liveMovies : topMovies),
    [isTyping, liveMovies, topMovies],
  );

  const entries = useMemo<PaletteEntry[]>(
    () => [
      ...displayedGenres.map((genre): PaletteEntry => ({ kind: "genre", genre })),
      ...displayedMovies.map((movie): PaletteEntry => ({ kind: "movie", movie })),
    ],
    [displayedGenres, displayedMovies],
  );

  const safeActiveIndex = entries.length === 0 ? -1 : Math.min(activeIndex, entries.length - 1);

  useEffect(() => {
    if (safeActiveIndex < 0) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-entry-idx="${safeActiveIndex}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [safeActiveIndex]);

  const navigateTo = useCallback(
    (entry: PaletteEntry) => {
      onClose();
      if (entry.kind === "genre") {
        router.push(`/the-loai/${entry.genre.slug}`);
      } else {
        const href = entry.movie.slug
          ? movieInfoHref(entry.movie.slug, entry.movie.provider)
          : "/tim-kiem";
        router.push(href);
      }
    },
    [onClose, router],
  );

  const submitQuery = useCallback(() => {
    const clean = query;
    if (!clean) return;
    onClose();
    router.push(`/tim-kiem?keyword=${encodeURIComponent(clean)}`);
  }, [onClose, query, router]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === "ArrowDown" && entries.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % entries.length);
      } else if (event.key === "ArrowUp" && entries.length > 0) {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + entries.length) % entries.length);
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (safeActiveIndex >= 0 && entries[safeActiveIndex]) {
          navigateTo(entries[safeActiveIndex]);
        } else if (query) {
          submitQuery();
        }
      }
    },
    [entries, navigateTo, onClose, query, safeActiveIndex, submitQuery],
  );

  const showLoading = isTyping ? searching && liveMovies.length === 0 : topLoading;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tìm kiếm phim"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 p-3 pt-8 backdrop-blur-md sm:p-4 sm:pt-20"
    >
      <button
        type="button"
        aria-label="Đóng tìm kiếm"
        onClick={onClose}
        className="fixed inset-0 cursor-default"
      />

      <div className="motion-pop-in relative z-10 w-full max-w-[600px] overflow-hidden rounded-2xl border border-white/10 bg-[#141720]/95 shadow-[0_28px_80px_rgba(0,0,0,0.85)]">
        {/* Thanh tim kiem tren cung */}
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3.5">
          <Search className="size-4 shrink-0 text-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            value={value}
            onChange={(event) => {
              const next = event.target.value;
              setValue(next);
              setActiveIndex(0);
              if (next.trim().length < 2) {
                setLiveGenres([]);
                setLiveMovies([]);
                setTotalMatches(0);
                setSearching(false);
              }
            }}
            onKeyDown={handleKeyDown}
            placeholder="Tìm phim, anime, diễn viên..."
            aria-label="Tìm phim, anime, diễn viên"
            aria-activedescendant={
              safeActiveIndex >= 0 ? `palette-entry-${safeActiveIndex}` : undefined
            }
            autoComplete="off"
            className="min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted sm:text-[15px]"
          />

          <button
            type="button"
            onClick={onClose}
            className="hidden shrink-0 rounded-md border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-semibold tracking-wider text-muted transition-colors hover:bg-white/10 hover:text-fg sm:inline-flex"
          >
            ESC
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-white/10 hover:text-fg"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Noi dung ket qua / TOP PHIM TUAN */}
        <div
          ref={listRef}
          role="listbox"
          aria-label={isTyping ? "Kết quả tìm kiếm" : "Top phim tuần"}
          className="max-h-[min(66vh,460px)] overflow-y-auto py-2"
        >
          <div className="flex items-center justify-between px-4 pb-1.5 pt-1">
            <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">
              {isTyping ? "KẾT QUẢ TÌM KIẾM" : "TOP PHIM TUẦN"}
            </span>
            {isTyping && totalMatches > 0 && (
              <button
                type="button"
                onClick={submitQuery}
                className="text-[11px] font-semibold text-brand transition-colors hover:underline"
              >
                Xem tất cả {totalMatches}
              </button>
            )}
          </div>

          {displayedGenres.length > 0 && (
            <div className="flex flex-wrap gap-1.5 px-4 pb-2.5 pt-1">
              {displayedGenres.map((genre, idx) => {
                const isActive = idx === safeActiveIndex;
                return (
                  <button
                    key={genre.slug}
                    id={`palette-entry-${idx}`}
                    data-entry-idx={idx}
                    role="option"
                    aria-selected={isActive}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigateTo({ kind: "genre", genre })}
                    className={`rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                      isActive
                        ? "border-brand bg-brand/20 text-brand"
                        : "border-white/10 bg-white/5 text-fg/90 hover:border-brand/40"
                    }`}
                  >
                    #{genre.name}
                  </button>
                );
              })}
            </div>
          )}

          {showLoading ? (
            <div className="space-y-2 px-4 py-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="flex items-center gap-3 py-1">
                  <div className="skeleton h-14 w-10 shrink-0 rounded" />
                  <div className="flex-1 space-y-2">
                    <div className="skeleton h-3.5 w-3/5 rounded" />
                    <div className="skeleton h-3 w-2/5 rounded" />
                  </div>
                </div>
              ))}
            </div>
          ) : displayedMovies.length === 0 ? (
            <div className="px-4 py-8 text-center">
              <p className="text-sm text-muted">
                {isTyping
                  ? `Không tìm thấy phim khớp "${query}".`
                  : "Chưa tải được danh sách Top phim tuần."}
              </p>
              {isTyping && (
                <button
                  type="button"
                  onClick={submitQuery}
                  className="mt-3 rounded-full bg-brand px-4 py-1.5 text-xs font-bold text-chip-active-fg transition-[filter] hover:brightness-110"
                >
                  Tìm trên toàn bộ kho phim
                </button>
              )}
            </div>
          ) : (
            <div className="px-2">
              {displayedMovies.map((movie, idx) => {
                const entryIdx = displayedGenres.length + idx;
                const isActive = entryIdx === safeActiveIndex;
                const poster = movie.posterUrl || movie.thumbUrl;
                const typeUpper = formatMovieTypeUpper(movie.type);
                const metaParts = [
                  movie.score ? `★ ${movie.score.toFixed(1)}` : null,
                  movie.year ? String(movie.year) : null,
                  typeUpper || movie.episodeCurrent || null,
                ].filter(Boolean);

                return (
                  <button
                    key={`${movie.provider}-${movie.slug}-${idx}`}
                    id={`palette-entry-${entryIdx}`}
                    data-entry-idx={entryIdx}
                    role="option"
                    aria-selected={isActive}
                    type="button"
                    onMouseEnter={() => setActiveIndex(entryIdx)}
                    onClick={() => navigateTo({ kind: "movie", movie })}
                    className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors ${
                      isActive ? "bg-white/[0.08]" : "hover:bg-white/[0.06]"
                    }`}
                  >
                    {poster ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={poster}
                        alt=""
                        loading="lazy"
                        className="h-14 w-10 shrink-0 rounded border border-white/10 object-cover"
                      />
                    ) : (
                      <span className="grid h-14 w-10 shrink-0 place-items-center rounded border border-white/10 bg-surface-strong text-muted">
                        <FilmIcon width={16} height={16} />
                      </span>
                    )}

                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-fg">{movie.name}</p>
                      {metaParts.length > 0 && (
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 truncate text-xs text-muted">
                          {metaParts.map((part, pIdx) => (
                            <span
                              key={`${part}-${pIdx}`}
                              className={
                                pIdx === 0 && movie.score
                                  ? "font-semibold tabular-nums text-amber-400"
                                  : "tabular-nums"
                              }
                            >
                              {pIdx > 0 && <span className="mr-1.5 text-muted/60">·</span>}
                              {part}
                            </span>
                          ))}
                        </p>
                      )}
                    </div>

                    <CornerDownLeft
                      aria-hidden="true"
                      className={`size-4 shrink-0 transition-[opacity,transform] duration-150 motion-reduce:transition-none ${
                        isActive ? "translate-x-0 text-fg/80 opacity-100" : "-translate-x-1 opacity-0"
                      }`}
                    />
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer dieu huong nhanh */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-black/25 px-4 py-2.5 text-[11px] text-muted">
          <div className="hidden items-center gap-3 sm:flex">
            <span>
              <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-sans text-[10px] text-fg/80">
                ↑↓
              </kbd>{" "}
              Di chuyển
            </span>
            <span>
              <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-sans text-[10px] text-fg/80">
                ↵
              </kbd>{" "}
              Mở
            </span>
            <span>
              <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-sans text-[10px] text-fg/80">
                ESC
              </kbd>{" "}
              Đóng
            </span>
          </div>
          <Link
            href="/duyet"
            onClick={onClose}
            className="ml-auto font-semibold text-brand transition-colors hover:underline"
          >
            Mở bộ lọc phim →
          </Link>
        </div>
      </div>
    </div>
  );
}
