"use client";

import {
  ChevronLeft,
  ChevronRight,
  Film,
  Search,
  SlidersHorizontal,
  Sparkles,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { AdultVideoCard } from "@/components/adult/AdultVideoCard";
import { listAdultCatalog, listAdultCategories, type AdultCatalogSort } from "@/lib/adult-api";
import type { AdultCategory, AdultVideoItem, AdultVideoType } from "@/lib/adult-types";

const PAGE_SIZE = 24;

type SearchSortOption =
  | "new"
  | "views_today"
  | "views_week"
  | "views_all"
  | "likes"
  | "duration";

const TYPE_TABS: Array<{ value: AdultVideoType | "ALL"; label: string }> = [
  { value: "ALL", label: "Tất cả" },
  { value: "MOVIE_18", label: "Phim 18+" },
  { value: "HENTAI", label: "Hentai" },
  { value: "REELS", label: "Reels" },
];

const SORT_OPTIONS: Array<{ value: SearchSortOption; label: string }> = [
  { value: "new", label: "Mới nhất" },
  { value: "views_today", label: "Xem nhiều hôm nay" },
  { value: "views_week", label: "Xem nhiều tuần" },
  { value: "views_all", label: "Xem nhiều nhất" },
  { value: "likes", label: "Nhiều thích" },
  { value: "duration", label: "Thời lượng dài" },
];

function parseTypeParam(raw: string | null): AdultVideoType | "ALL" {
  const up = (raw ?? "").trim().toUpperCase();
  if (up === "MOVIE_18" || up === "HENTAI" || up === "REELS") return up;
  return "ALL";
}

function parseSortParam(raw: string | null): SearchSortOption {
  const low = (raw ?? "").trim().toLowerCase();
  if (
    low === "new" ||
    low === "views_today" ||
    low === "views_week" ||
    low === "views_all" ||
    low === "likes" ||
    low === "duration"
  ) {
    return low;
  }
  return "new";
}

function buildPageNumbers(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

function AdultSearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const urlQuery = (searchParams.get("q") ?? "").trim();
  const urlType = parseTypeParam(searchParams.get("type"));
  const urlCategory = (searchParams.get("category") ?? "").trim().toLowerCase();
  const urlSort = parseSortParam(searchParams.get("sort"));
  const urlPage = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const [prevUrlQuery, setPrevUrlQuery] = useState(urlQuery);
  const [inputValue, setInputValue] = useState(urlQuery);
  const [categories, setCategories] = useState<AdultCategory[]>([]);
  const [showAllCats, setShowAllCats] = useState(false);

  const [items, setItems] = useState<AdultVideoItem[]>([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  if (prevUrlQuery !== urlQuery) {
    setPrevUrlQuery(urlQuery);
    setInputValue(urlQuery);
  }

  useEffect(() => {
    let cancelled = false;
    void listAdultCategories(true)
      .then((list) => {
        if (!cancelled) setCategories(list.filter((c) => c.enabled));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const updateUrl = useCallback(
    (patch: {
      q?: string;
      type?: AdultVideoType | "ALL";
      category?: string;
      sort?: SearchSortOption;
      page?: number;
    }) => {
      const nextQ = patch.q !== undefined ? patch.q.trim() : urlQuery;
      const nextType = patch.type ?? urlType;
      const nextCategory = patch.category !== undefined ? patch.category : urlCategory;
      const nextSort = patch.sort ?? urlSort;
      const nextPage = patch.page ?? 1;

      const sp = new URLSearchParams();
      if (nextQ) sp.set("q", nextQ);
      if (nextType !== "ALL") sp.set("type", nextType);
      if (nextCategory) sp.set("category", nextCategory);
      if (nextSort !== "new") sp.set("sort", nextSort);
      if (nextPage > 1) sp.set("page", String(nextPage));

      const qs = sp.toString();
      router.push(qs ? `/phim18/tim-kiem?${qs}` : "/phim18/tim-kiem");
    },
    [router, urlCategory, urlQuery, urlSort, urlType],
  );

  useEffect(() => {
    let cancelled = false;
    async function runSearch() {
      setLoading(true);
      setError(null);
      try {
        const res = await listAdultCatalog({
          q: urlQuery || undefined,
          type: urlType,
          category: urlCategory || undefined,
          sort: urlSort as AdultCatalogSort,
          page: urlPage,
          size: PAGE_SIZE,
        });
        if (cancelled) return;
        setItems(res.items);
        setTotalItems(res.totalItems);
        setTotalPages(Math.max(1, res.totalPages));
      } catch (err) {
        if (cancelled) return;
        setItems([]);
        setTotalItems(0);
        setTotalPages(1);
        setError(err instanceof Error ? err.message : "Không thể tìm kiếm video lúc này.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void runSearch();
    return () => {
      cancelled = true;
    };
  }, [urlCategory, urlPage, urlQuery, urlSort, urlType]);

  const handleSubmit = useCallback(
    (event?: FormEvent<HTMLFormElement>) => {
      event?.preventDefault();
      updateUrl({ q: inputValue, page: 1 });
    },
    [inputValue, updateUrl],
  );

  const handleClearFilters = useCallback(() => {
    setInputValue("");
    router.push("/phim18/tim-kiem");
  }, [router]);

  const pageNumbers = useMemo(
    () => buildPageNumbers(urlPage, totalPages),
    [totalPages, urlPage],
  );

  const hasActiveFilter =
    urlQuery.length > 0 || urlType !== "ALL" || urlCategory.length > 0 || urlSort !== "new";

  const isPortraitGrid = urlType === "HENTAI" || urlType === "REELS";
  const gridClassName = isPortraitGrid
    ? "grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5"
    : "grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4";

  const visibleCategories = showAllCats ? categories : categories.slice(0, 14);

  return (
    <div className="mx-auto w-full max-w-[1680px] space-y-6 pb-8">
      {/* Tieu de & thanh tim kiem trung tam */}
      <section className="motion-fade-up space-y-4 rounded-3xl border border-border bg-surface/85 p-4 shadow-sm sm:p-6">
        <div className="mx-auto max-w-2xl space-y-1 text-center">
          <h1 className="text-xl font-extrabold tracking-tight text-fg sm:text-2xl">
            Tìm kiếm VuaPhimX
          </h1>
          <p className="text-xs text-muted">
            Tìm nhanh Phim 18+, Hentai và Reels theo tiêu đề, từ khoá không dấu hoặc thể loại
          </p>
        </div>

        <form
          onSubmit={handleSubmit}
          role="search"
          aria-label="Tìm kiếm video trên VuaPhimX"
          className="mx-auto flex max-w-2xl items-center gap-2 rounded-2xl border border-border bg-canvas/90 p-1.5 shadow-inner transition-colors focus-within:border-brand/70"
        >
          <Search className="ml-2.5 size-4 shrink-0 text-brand" aria-hidden="true" />
          <input
            type="search"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder="Nhập từ khoá tiếng Việt hoặc không dấu..."
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
          {inputValue && (
            <button
              type="button"
              onClick={() => setInputValue("")}
              aria-label="Xoá từ khoá"
              className="grid size-8 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-surface hover:text-fg"
            >
              <X className="size-4" />
            </button>
          )}
          <button
            type="submit"
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-brand px-5 text-xs font-bold text-brand-fg shadow-sm transition hover:brightness-105 active:scale-95"
          >
            <Search className="size-3.5" aria-hidden="true" />
            <span>Tìm</span>
          </button>
        </form>

        {/* Tab loai video + Sap xep */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 pt-4">
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {TYPE_TABS.map((tab) => {
              const active = urlType === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => updateUrl({ type: tab.value, page: 1 })}
                  className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? "bg-brand text-brand-fg shadow-sm"
                      : "border border-border bg-canvas/75 text-muted hover:border-brand/45 hover:text-fg"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <SlidersHorizontal className="size-3.5 text-muted" aria-hidden="true" />
            <select
              aria-label="Sắp xếp kết quả"
              value={urlSort}
              onChange={(e) =>
                updateUrl({ sort: parseSortParam(e.target.value), page: 1 })
              }
              className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-fg outline-none transition focus:border-brand"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Chip the loai co the mo rong / cuon */}
        {categories.length > 0 && (
          <div className="space-y-2">
            <div className="no-scrollbar flex flex-nowrap items-center gap-1.5 overflow-x-auto pb-0.5 sm:flex-wrap sm:overflow-visible">
              <button
                type="button"
                onClick={() => updateUrl({ category: "", page: 1 })}
                className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                  urlCategory === ""
                    ? "border border-brand/60 bg-brand/15 text-brand"
                    : "border border-border bg-canvas/65 text-muted hover:border-brand/40 hover:text-fg"
                }`}
              >
                Tất cả thể loại
              </button>
              {visibleCategories.map((cat) => {
                const active = urlCategory === cat.slug.toLowerCase();
                return (
                  <button
                    key={cat.slug}
                    type="button"
                    onClick={() => updateUrl({ category: active ? "" : cat.slug, page: 1 })}
                    className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                      active
                        ? "border border-brand/60 bg-brand/15 text-brand"
                        : "border border-border bg-canvas/65 text-muted hover:border-brand/40 hover:text-fg"
                    }`}
                  >
                    {cat.name}
                  </button>
                );
              })}
              {categories.length > 14 && (
                <button
                  type="button"
                  onClick={() => setShowAllCats((prev) => !prev)}
                  className="shrink-0 rounded-full border border-dashed border-border px-3 py-1 text-[11px] font-semibold text-muted transition hover:border-brand/45 hover:text-brand"
                >
                  {showAllCats ? "Thu gọn" : `+${categories.length - 14} thể loại`}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* So luong ket qua */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-xs text-muted sm:text-sm">
          {loading ? (
            "Đang tìm kiếm..."
          ) : (
            <>
              Tìm thấy{" "}
              <span className="font-bold tabular-nums text-fg">
                {totalItems.toLocaleString("vi-VN")}
              </span>{" "}
              kết quả
              {urlQuery ? (
                <>
                  {" "}
                  cho <span className="font-bold text-brand">&ldquo;{urlQuery}&rdquo;</span>
                </>
              ) : null}
            </>
          )}
        </p>

        {hasActiveFilter && (
          <button
            type="button"
            onClick={handleClearFilters}
            className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-muted transition hover:border-brand/45 hover:text-fg"
          >
            <X className="size-3" />
            <span>Xoá bộ lọc</span>
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-fg">
          {error}
        </div>
      )}

      {/* Luoi ket qua */}
      {loading ? (
        <div className={gridClassName}>
          {Array.from({ length: isPortraitGrid ? 10 : 8 }, (_, idx) => (
            <div
              key={idx}
              className={`animate-pulse rounded-[var(--ux-radius-card,0.3125rem)] bg-surface ${
                isPortraitGrid ? "aspect-[2/3]" : "aspect-video"
              }`}
            />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="motion-fade-up flex flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-border bg-surface/65 px-6 py-14 text-center">
          <span className="grid size-14 place-items-center rounded-2xl bg-brand/12 text-brand">
            <Film className="size-7" />
          </span>
          <div className="space-y-1">
            <h2 className="text-base font-bold text-fg">Không tìm thấy video phù hợp</h2>
            <p className="max-w-md text-xs leading-relaxed text-muted">
              {urlQuery
                ? `Không có kết quả nào khớp với "${urlQuery}". Hãy thử rút gọn từ khoá, gõ không dấu hoặc bỏ bớt bộ lọc thể loại.`
                : "Chưa có video nào khớp bộ lọc hiện tại."}
            </p>
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg transition hover:brightness-105"
              >
                <X className="size-3.5" />
                <span>Đặt lại tìm kiếm</span>
              </button>
            )}
            <Link
              href="/phim18"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-canvas px-4 text-xs font-semibold text-fg transition hover:border-brand/50 hover:text-brand"
            >
              <Sparkles className="size-3.5" />
              <span>Khám phá Trang chủ 18+</span>
            </Link>
          </div>
        </div>
      ) : (
        <div className={gridClassName}>
          {items.map((video) => (
            <AdultVideoCard
              key={String(video.id)}
              video={video}
              orientation={urlType === "HENTAI" ? "portrait" : "landscape"}
              aspect={
                urlType === "HENTAI"
                  ? "portrait"
                  : video.type === "REELS"
                    ? "portrait"
                    : "landscape"
              }
            />
          ))}
        </div>
      )}

      {/* Phan trang */}
      {totalPages > 1 && (
        <nav
          aria-label="Phân trang kết quả tìm kiếm"
          className="flex flex-wrap items-center justify-center gap-1.5 pt-2"
        >
          <button
            type="button"
            disabled={urlPage <= 1}
            onClick={() => updateUrl({ page: Math.max(1, urlPage - 1) })}
            aria-label="Trang trước"
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-40"
          >
            <ChevronLeft className="size-3.5" />
            <span className="hidden sm:inline">Trước</span>
          </button>

          {pageNumbers.map((entry, idx) =>
            entry === "ellipsis" ? (
              <span key={`e-${idx}`} className="px-1.5 text-xs text-muted">
                …
              </span>
            ) : (
              <button
                key={entry}
                type="button"
                aria-current={entry === urlPage ? "page" : undefined}
                onClick={() => updateUrl({ page: entry })}
                className={`grid h-9 min-w-9 place-items-center rounded-xl px-2.5 text-xs font-bold tabular-nums transition ${
                  entry === urlPage
                    ? "bg-brand text-brand-fg shadow-sm"
                    : "border border-border bg-surface text-fg/85 hover:border-brand/50 hover:text-brand"
                }`}
              >
                {entry}
              </button>
            ),
          )}

          <button
            type="button"
            disabled={urlPage >= totalPages}
            onClick={() => updateUrl({ page: Math.min(totalPages, urlPage + 1) })}
            aria-label="Trang sau"
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-40"
          >
            <span className="hidden sm:inline">Sau</span>
            <ChevronRight className="size-3.5" />
          </button>
        </nav>
      )}
    </div>
  );
}

export default function AdultSearchPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto w-full max-w-[1680px] space-y-5">
          <div className="h-44 animate-pulse rounded-3xl bg-surface" />
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            {Array.from({ length: 8 }, (_, idx) => (
              <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
            ))}
          </div>
        </div>
      }
    >
      <AdultSearchContent />
    </Suspense>
  );
}
