"use client";

import { ArrowRight, CornerDownLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { CloseIcon, FilmIcon, HistoryIcon, SearchIcon, TagIcon } from "@/components/ui/icons";
import { formatCount, thumbOf } from "@/lib/format";
import { animateSearchBarFocusOrMount, animateSearchDropdown } from "@/lib/gsap-ui";
import { useRecentSearches } from "@/lib/library";
import { movieInfoHref } from "@/lib/movie-routes";
import type { ProviderCode, Taxonomy } from "@/lib/types";

const MAX_GENRES = 4;
const MAX_MOVIES = 8;
const MAX_RECENT = 5;
const DEBOUNCE_MS = 220;

interface SuggestMovie {
  slug: string;
  name: string;
  originName?: string | null;
  year: number | null;
  quality?: string | null;
  episodeCurrent?: string | null;
  type?: string | null;
  thumbUrl: string | null;
  posterUrl: string | null;
  provider: ProviderCode;
}

interface SuggestData {
  genres: Taxonomy[];
  movies: SuggestMovie[];
  totalMovies: number;
}

const EMPTY: SuggestData = { genres: [], movies: [], totalMovies: 0 };

interface SearchBoxProps {
  /** Tu khoa dang co tren URL. Trang /tim-kiem dat lam `key` de doi URL tu nap lai. */
  initialKeyword: string;
  /** Goi sau khi gui tim kiem. */
  onSubmitted?: () => void;
  autoFocus?: boolean;
}

type Entry =
  | { kind: "genre"; genre: Taxonomy }
  | { kind: "movie"; movie: SuggestMovie }
  | { kind: "recent"; keyword: string }
  | { kind: "all"; keyword: string };

function movieHref(movie: SuggestMovie): string {
  const safeSlug = movie.slug?.trim();
  return safeSlug ? movieInfoHref(safeSlug, movie.provider) : "/tim-kiem";
}

function formatTypeUpper(type: string | null | undefined): string | null {
  if (!type) return null;
  const clean = type.trim().toLowerCase();
  if (clean === "series") return "PHIM BỘ";
  if (clean === "single") return "PHIM LẺ";
  if (clean === "hoathinh") return "ANIME";
  if (clean === "tvshows") return "TV SHOW";
  return clean.toUpperCase();
}

/**
 * O tim kiem kem goi y live dong bo giao dien Obsidian + vang am (brand).
 */
export function SearchBox({ initialKeyword, onSubmitted, autoFocus = false }: SearchBoxProps) {
  const pathname = usePathname() || "/";
  const router = useRouter();
  const runtime = useOptionalSiteRuntime();
  const placeholder =
    runtime?.studio.navFooter.searchPlaceholder?.trim() || "Tìm phim, anime, diễn viên...";
  const { searches, push, remove } = useRecentSearches();

  const [value, setValue] = useState(initialKeyword);
  const [open, setOpen] = useState(autoFocus);
  const [data, setData] = useState<SuggestData>(EMPTY);
  const [recommended, setRecommended] = useState<SuggestMovie[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(-1);
  const containerRef = useRef<HTMLDivElement>(null);
  const searchPillRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const focusAnimCleanupRef = useRef<(() => void) | null>(null);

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

  const query = value.trim();

  // Tai 1 lan danh sach goi y khi mo o tim kiem rong.
  useEffect(() => {
    if (!open || query.length >= 2 || recommended.length > 0) return;
    const controller = new AbortController();
    fetch("/api/suggest?mode=recommended&limit=6", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((body: SuggestData | null) => {
        if (!controller.signal.aborted && Array.isArray(body?.movies)) {
          setRecommended(body.movies);
        }
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [open, query.length, recommended.length]);

  useEffect(() => {
    if (autoFocus) {
      inputRef.current?.focus();
    }
  }, [autoFocus]);

  useEffect(() => {
    if (!autoFocus && pathname === "/tim-kiem") return;
    function onKeyDown(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable === true;
      const slash = event.key === "/" && !typing;
      const commandK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      if (slash || commandK) {
        event.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [autoFocus, pathname]);

  useEffect(() => {
    if (!open || query.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setLoading(true);
      fetch(`/api/suggest?keyword=${encodeURIComponent(query)}`, { signal: controller.signal })
        .then((response) => (response.ok ? response.json() : EMPTY))
        .then((body: SuggestData) => {
          if (controller.signal.aborted) return;
          setData({
            genres: body.genres ?? [],
            movies: body.movies ?? [],
            totalMovies: typeof body.totalMovies === "number" ? body.totalMovies : 0,
          });
          setLoading(false);
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setData(EMPTY);
            setLoading(false);
          }
        });
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, open]);

  const recent = useMemo(() => {
    const needle = query.toLowerCase();
    const matched = needle
      ? searches.filter(
          (item) =>
            item.keyword.toLowerCase().includes(needle) && item.keyword.toLowerCase() !== needle,
        )
      : searches;
    return matched.slice(0, MAX_RECENT).map((item) => item.keyword);
  }, [searches, query]);

  const liveGenres = useMemo(
    () => (query.length >= 2 ? data.genres.slice(0, MAX_GENRES) : []),
    [data.genres, query],
  );
  const liveMovies = useMemo(
    () => (query.length >= 2 ? data.movies.slice(0, MAX_MOVIES) : []),
    [data.movies, query],
  );
  const defaultRecommended = useMemo(
    () => (query.length < 2 ? recommended.slice(0, 5) : []),
    [query, recommended],
  );
  const shownMovies = query.length >= 2 ? liveMovies : defaultRecommended;
  const hasAllFooter = query.length >= 2 && (data.totalMovies > 0 || liveMovies.length > 0);
  const totalMatches = Math.max(data.totalMovies, liveMovies.length);
  const remainingMovies = Math.max(0, totalMatches - liveMovies.length);

  const entries = useMemo<Entry[]>(
    () => [
      ...liveGenres.map((genre): Entry => ({ kind: "genre", genre })),
      ...shownMovies.map((movie): Entry => ({ kind: "movie", movie })),
      ...recent.map((keyword): Entry => ({ kind: "recent", keyword })),
      ...(hasAllFooter ? [{ kind: "all" as const, keyword: query }] : []),
    ],
    [liveGenres, shownMovies, recent, hasAllFooter, query],
  );

  const go = useCallback(
    (keyword: string) => {
      const target = keyword.trim();
      if (!target) return;
      push(target);
      setOpen(false);
      onSubmitted?.();
      router.push(`/tim-kiem?keyword=${encodeURIComponent(target)}`);
    },
    [push, onSubmitted, router],
  );

  const select = useCallback(
    (entry: Entry) => {
      setOpen(false);
      inputRef.current?.blur();
      onSubmitted?.();
      if (entry.kind === "genre") {
        router.push(`/the-loai/${entry.genre.slug}`);
      } else if (entry.kind === "movie") {
        router.push(movieHref(entry.movie));
      } else {
        go(entry.keyword);
      }
    },
    [router, onSubmitted, go],
  );

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Escape") {
      if (open) {
        event.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (event.key === "ArrowDown" && entries.length > 0) {
      event.preventDefault();
      setOpen(true);
      setActive((current) => Math.min(current + 1, entries.length - 1));
    } else if (event.key === "ArrowUp" && entries.length > 0) {
      event.preventDefault();
      setActive((current) => Math.max(current - 1, -1));
    } else if (event.key === "Enter" && active >= 0 && active < entries.length) {
      event.preventDefault();
      select(entries[active]);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    go(value);
  }

  useEffect(() => {
    return animateSearchBarFocusOrMount(searchPillRef.current);
  }, []);

  useEffect(() => {
    return () => {
      focusAnimCleanupRef.current?.();
      focusAnimCleanupRef.current = null;
    };
  }, []);

  const showDropdown = open && (entries.length > 0 || (loading && query.length >= 2));

  useEffect(() => {
    if (!showDropdown) return;
    return animateSearchDropdown(dropdownRef.current);
  }, [showDropdown]);

  const movieOffset = liveGenres.length;
  const recentOffset = liveGenres.length + shownMovies.length;
  const allOffset = recentOffset + recent.length;

  return (
    <div ref={containerRef} className="relative w-full max-w-full">
      <form onSubmit={submit} role="search" className="flex items-center">
        <div
          ref={searchPillRef}
          className="seasonal-frost-panel flex h-12 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-white/15 bg-surface/95 px-4 shadow-lg shadow-black/35 backdrop-blur-md transition-[border-color,box-shadow] duration-200 focus-within:border-brand/70 focus-within:ring-2 focus-within:ring-brand/20"
        >
          <span data-search-icon="" className="inline-flex shrink-0 text-muted">
            <SearchIcon width={19} height={19} />
          </span>
          <input
            ref={inputRef}
            type="text"
            name="keyword"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setActive(-1);
              setOpen(true);
              if (event.target.value.trim().length < 2) {
                setData(EMPTY);
              }
            }}
            onFocus={() => {
              setOpen(true);
              focusAnimCleanupRef.current?.();
              focusAnimCleanupRef.current = animateSearchBarFocusOrMount(searchPillRef.current, {
                focused: true,
              });
            }}
            onKeyDown={onInputKeyDown}
            placeholder={placeholder}
            aria-label={placeholder}
            autoComplete="off"
            className="h-full w-full min-w-0 bg-transparent text-sm text-fg outline-none placeholder:text-muted sm:text-base"
          />
          {value.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setValue("");
                setData(EMPTY);
                setActive(-1);
                inputRef.current?.focus();
              }}
              aria-label="Xoá từ khoá"
              className="grid size-7 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-fg"
            >
              <CloseIcon width={15} height={15} />
            </button>
          ) : (
            <kbd
              aria-hidden="true"
              className="hidden h-7 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 px-2 text-[11px] font-semibold text-muted sm:grid"
            >
              Ctrl K
            </kbd>
          )}
        </div>
      </form>

      {showDropdown && (
        <div
          ref={dropdownRef}
          className="seasonal-frost-panel absolute inset-x-0 top-[calc(100%+0.5rem)] z-40 overflow-hidden rounded-2xl border border-white/10 bg-[#141720]/95 shadow-[0_24px_60px_rgba(0,0,0,0.85)] backdrop-blur-xl"
        >
          <div className="max-h-[min(62vh,440px)] overflow-y-auto pb-1.5 pt-2">
            {liveGenres.length > 0 && (
              <Section title="Thể loại">
                {liveGenres.map((genre, i) => {
                  const rowIndex = i;
                  return (
                    <Row
                      key={`g-${genre.slug}`}
                      active={rowIndex === active}
                      onMouseEnter={() => setActive(rowIndex)}
                      onClick={() => select({ kind: "genre", genre })}
                    >
                      <TagIcon width={17} height={17} className="shrink-0 text-brand" />
                      <span className="truncate">{genre.name}</span>
                      <CornerDownLeft
                        className={`ml-auto size-3.5 shrink-0 ${
                          rowIndex === active ? "text-fg/80 opacity-100" : "opacity-0"
                        }`}
                        aria-hidden="true"
                      />
                    </Row>
                  );
                })}
              </Section>
            )}

            {shownMovies.length > 0 && (
              <Section
                title={query.length >= 2 ? "Kết quả phim" : "Gợi ý nổi bật"}
                action={
                  query.length >= 2 && totalMatches > 0 ? (
                    <span className="text-[11px] font-medium text-muted">
                      {remainingMovies > 0
                        ? `Hiện ${shownMovies.length} / ${formatCount(totalMatches)}`
                        : `${formatCount(totalMatches)} phim`}
                    </span>
                  ) : undefined
                }
              >
                {shownMovies.map((movie, i) => {
                  const rowIndex = movieOffset + i;
                  const thumb = movie.posterUrl || thumbOf(movie);
                  const metaParts = [
                    movie.year,
                    formatTypeUpper(movie.type) || movie.episodeCurrent,
                  ].filter(Boolean);
                  return (
                    <Row
                      key={`m-${movie.provider}-${movie.slug}`}
                      active={rowIndex === active}
                      onMouseEnter={() => setActive(rowIndex)}
                      onClick={() => select({ kind: "movie", movie })}
                    >
                      {thumb ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumb}
                          alt=""
                          loading="lazy"
                          className="h-14 w-10 shrink-0 rounded border border-white/10 object-cover"
                        />
                      ) : (
                        <span className="grid h-14 w-10 shrink-0 place-items-center rounded border border-white/10 bg-surface-strong text-muted">
                          <FilmIcon width={16} height={16} />
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-fg">{movie.name}</span>
                        {metaParts.length > 0 && (
                          <span className="mt-0.5 block truncate text-xs text-muted">
                            {metaParts.join(" · ")}
                          </span>
                        )}
                      </span>
                      <CornerDownLeft
                        className={`size-4 shrink-0 ${
                          rowIndex === active ? "text-fg/80 opacity-100" : "opacity-0"
                        }`}
                        aria-hidden="true"
                      />
                    </Row>
                  );
                })}
              </Section>
            )}

            {recent.length > 0 && (
              <Section
                title="Tìm kiếm gần đây"
                action={
                  <Link
                    href="/lich-su-tim-kiem"
                    onClick={() => setOpen(false)}
                    className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] font-medium text-muted transition-colors hover:border-brand/40 hover:text-brand"
                  >
                    Xem tất cả
                  </Link>
                }
              >
                {recent.map((keyword, i) => {
                  const rowIndex = recentOffset + i;
                  return (
                    <div key={`r-${keyword}`} className="search-stagger-item flex items-center gap-2 px-2">
                      <button
                        type="button"
                        onMouseEnter={() => setActive(rowIndex)}
                        onClick={() => select({ kind: "recent", keyword })}
                        className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors ${
                          rowIndex === active ? "bg-white/[0.08] text-fg" : "text-fg/90 hover:bg-white/[0.06]"
                        }`}
                      >
                        <HistoryIcon width={17} height={17} className="shrink-0 text-muted" />
                        <span className="truncate">{keyword}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => remove(keyword)}
                        aria-label={`Xoá từ khoá ${keyword}`}
                        title="Xoá khỏi lịch sử tìm kiếm"
                        className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-fg"
                      >
                        <CloseIcon width={15} height={15} />
                      </button>
                    </div>
                  );
                })}
              </Section>
            )}

            {loading && entries.length === 0 && (
              <p className="px-4 py-3 text-sm text-muted">Đang tìm…</p>
            )}
          </div>

          {hasAllFooter && (
            <button
              type="button"
              onMouseEnter={() => setActive(allOffset)}
              onClick={() => select({ kind: "all", keyword: query })}
              className={`search-stagger-item relative z-10 flex w-full items-center justify-between gap-3 border-t border-white/10 px-4 py-2.5 text-left text-xs font-semibold transition-colors ${
                active === allOffset
                  ? "bg-brand/20 text-brand"
                  : "bg-black/25 text-brand hover:bg-brand/15"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2 truncate">
                <SearchIcon width={15} height={15} className="shrink-0" />
                <span className="truncate">
                  {remainingMovies > 0
                    ? `Xem tất cả ${formatCount(totalMatches)} phim cho "${query}"`
                    : `Xem toàn bộ ${formatCount(totalMatches)} kết quả cho "${query}"`}
                </span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-brand/30 bg-brand/15 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                Enter <ArrowRight className="size-3" aria-hidden="true" />
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function Section({
  title,
  action,
  children,
}: {
  title: ReactNode;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="pb-1">
      <div className="flex items-center justify-between gap-2 px-4 py-1.5">
        <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-muted">{title}</p>
        {action}
      </div>
      {children}
    </div>
  );
}

function Row({
  active,
  onMouseEnter,
  onClick,
  children,
}: {
  active: boolean;
  onMouseEnter: () => void;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onMouseDown={(event) => event.preventDefault()}
      onMouseEnter={onMouseEnter}
      onClick={onClick}
      className={`search-stagger-item flex w-full min-w-0 items-center gap-3 px-4 py-2 text-left text-sm transition-colors ${
        active ? "bg-white/[0.08] text-fg" : "text-fg/90 hover:bg-white/[0.06]"
      }`}
    >
      {children}
    </button>
  );
}
