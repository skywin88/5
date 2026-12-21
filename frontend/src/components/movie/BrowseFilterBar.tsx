"use client";

import { useRouter } from "next/navigation";
import { useCallback, useMemo, useState } from "react";

import { ChevronDownIcon, CloseIcon, SlidersIcon } from "@/components/ui/icons";
import { formatCount } from "@/lib/format";
import { PROVIDER_PARAM } from "@/lib/provider-alias";
import type { ListTypeOption, Taxonomy } from "@/lib/types";

export type BrowseSortField = "modified.time" | "most_viewed" | "year" | "tmdb";

interface BrowseFilterBarProps {
  type: string;
  category: string;
  country: string;
  year?: number;
  sortField: BrowseSortField;
  sortType?: "asc" | "desc";
  provider?: string;
  hasExplicitProvider?: boolean;
  categories: Taxonomy[];
  countries: Taxonomy[];
  years: number[];
  listTypes: ListTypeOption[];
  totalItems?: number;
  page?: number;
  totalPages?: number;
}

const SORT_OPTIONS: ReadonlyArray<{ value: BrowseSortField; label: string }> = [
  { value: "modified.time", label: "Mới nhất" },
  { value: "most_viewed", label: "Nhiều lượt xem" },
  { value: "year", label: "Năm phát hành" },
  { value: "tmdb", label: "Đánh giá TMDB" },
];

interface ActiveFilterPill {
  key: "type" | "category" | "country" | "year" | "sortField";
  label: string;
  value: string;
}

function buildBrowseUrl(params: {
  type?: string;
  category?: string;
  country?: string;
  year?: string;
  sortField?: string;
  sortType?: string;
  provider?: string;
}): string {
  const search = new URLSearchParams();
  if (params.provider) search.set(PROVIDER_PARAM, params.provider);
  if (params.type && params.type !== "all" && params.type !== "latest") {
    search.set("type", params.type);
  }
  if (params.category) search.set("category", params.category);
  if (params.country) search.set("country", params.country);
  if (params.year) search.set("year", params.year);
  if (params.sortField && params.sortField !== "modified.time") {
    search.set("sortField", params.sortField);
  }
  if (params.sortType && params.sortType !== "desc") {
    search.set("sortType", params.sortType);
  }
  const qs = search.toString();
  return qs ? `/duyet?${qs}` : "/duyet";
}

/**
 * Thanh loc 5 dropdown ngang cho trang Kho phim:
 * The loai, Quoc gia, Nam, Loai phim, Sap xep + nut dat lai, tu dong dieu huong qua router.push.
 */
export function BrowseFilterBar({
  type,
  category,
  country,
  year,
  sortField,
  sortType = "desc",
  provider,
  hasExplicitProvider = false,
  categories,
  countries,
  years,
  listTypes,
  totalItems,
  page = 1,
  totalPages = 1,
}: BrowseFilterBarProps) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(true);

  const preservedProvider = hasExplicitProvider ? provider : undefined;

  const navigateWith = useCallback(
    (patch: {
      type?: string;
      category?: string;
      country?: string;
      year?: string;
      sortField?: string;
      sortType?: string;
    }) => {
      router.push(
        buildBrowseUrl({
          provider: preservedProvider,
          type: patch.type !== undefined ? patch.type : type,
          category: patch.category !== undefined ? patch.category : category,
          country: patch.country !== undefined ? patch.country : country,
          year: patch.year !== undefined ? patch.year : year ? String(year) : "",
          sortField: patch.sortField !== undefined ? patch.sortField : sortField,
          sortType: patch.sortType !== undefined ? patch.sortType : sortType,
        }),
      );
    },
    [router, preservedProvider, type, category, country, year, sortField, sortType],
  );

  const handleReset = useCallback(() => {
    router.push(buildBrowseUrl({ provider: preservedProvider }));
  }, [router, preservedProvider]);

  const activeCount = useMemo(
    () =>
      [
        type !== "all" && type !== "latest" ? type : "",
        category,
        country,
        year ? String(year) : "",
        sortField !== "modified.time" ? sortField : "",
      ].filter(Boolean).length,
    [type, category, country, year, sortField],
  );

  const hasAnyFilter = activeCount > 0;

  const categoryNameMap = useMemo(
    () => new Map(categories.map((item) => [item.slug, item.name])),
    [categories],
  );
  const countryNameMap = useMemo(
    () => new Map(countries.map((item) => [item.slug, item.name])),
    [countries],
  );
  const typeLabelMap = useMemo(
    () => new Map(listTypes.map((item) => [item.slug, item.label])),
    [listTypes],
  );
  const sortLabelMap = useMemo(
    () => new Map<string, string>(SORT_OPTIONS.map((item) => [item.value, item.label])),
    [],
  );

  const activePills = useMemo<ActiveFilterPill[]>(() => {
    const pills: ActiveFilterPill[] = [];
    if (category) {
      pills.push({
        key: "category",
        label: "Thể loại",
        value: categoryNameMap.get(category) ?? category,
      });
    }
    if (country) {
      pills.push({
        key: "country",
        label: "Quốc gia",
        value: countryNameMap.get(country) ?? country,
      });
    }
    if (year) {
      pills.push({
        key: "year",
        label: "Năm",
        value: String(year),
      });
    }
    if (type && type !== "all" && type !== "latest") {
      pills.push({
        key: "type",
        label: "Loại phim",
        value: typeLabelMap.get(type) ?? type,
      });
    }
    if (sortField !== "modified.time") {
      pills.push({
        key: "sortField",
        label: "Sắp xếp",
        value: sortLabelMap.get(sortField) ?? sortField,
      });
    }
    return pills;
  }, [category, country, year, type, sortField, categoryNameMap, countryNameMap, typeLabelMap, sortLabelMap]);

  const handleRemovePill = useCallback(
    (key: ActiveFilterPill["key"]) => {
      if (key === "type") navigateWith({ type: "all" });
      else if (key === "category") navigateWith({ category: "" });
      else if (key === "country") navigateWith({ country: "" });
      else if (key === "year") navigateWith({ year: "" });
      else if (key === "sortField") navigateWith({ sortField: "modified.time", sortType: "desc" });
    },
    [navigateWith],
  );

  const countText =
    totalItems !== undefined
      ? `Tìm thấy ${formatCount(totalItems)} phim · Trang ${page}/${formatCount(Math.max(1, totalPages))}`
      : null;

  return (
    <section className="mb-8 space-y-3.5" aria-label="Bộ lọc kho phim">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            className="inline-flex h-9 items-center gap-2 rounded-full border border-sky-400/35 bg-surface/85 px-4 text-xs font-semibold text-fg transition hover:border-sky-400 md:hidden"
          >
            <SlidersIcon width={14} height={14} className="text-sky-400" />
            <span>Bộ lọc</span>
            {activeCount > 0 && (
              <span className="inline-grid size-5 place-items-center rounded-full bg-blue-600 text-[11px] font-bold text-white shadow-sm shadow-blue-500/30">
                {activeCount}
              </span>
            )}
            <ChevronDownIcon
              width={15}
              height={15}
              className={`text-muted transition-transform ${mobileOpen ? "rotate-180" : ""}`}
            />
          </button>

          {countText && (
            <p className="text-xs font-medium text-muted sm:text-sm">{countText}</p>
          )}
        </div>

        {hasAnyFilter && (
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-chip px-3.5 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-chip-hover"
          >
            <CloseIcon width={13} height={13} className="text-brand" />
            <span>Đặt lại bộ lọc</span>
          </button>
        )}
      </div>

      <div
        className={`${
          mobileOpen ? "block" : "hidden"
        } rounded-2xl border border-border bg-surface/80 p-3.5 shadow-sm backdrop-blur-xl sm:p-4 md:block`}
      >
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
          <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <span>Thể loại</span>
            <select
              aria-label="Lọc theo thể loại"
              value={category}
              onChange={(e) => navigateWith({ category: e.target.value })}
              className="h-10 w-full rounded-xl border border-border bg-canvas/90 px-3 text-xs font-medium normal-case tracking-normal text-fg outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-400/25"
            >
              <option value="">Tất cả thể loại</option>
              {categories.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <span>Quốc gia</span>
            <select
              aria-label="Lọc theo quốc gia"
              value={country}
              onChange={(e) => navigateWith({ country: e.target.value })}
              className="h-10 w-full rounded-xl border border-border bg-canvas/90 px-3 text-xs font-medium normal-case tracking-normal text-fg outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-400/25"
            >
              <option value="">Tất cả quốc gia</option>
              {countries.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <span>Năm</span>
            <select
              aria-label="Lọc theo năm"
              value={year ? String(year) : ""}
              onChange={(e) => navigateWith({ year: e.target.value })}
              className="h-10 w-full rounded-xl border border-border bg-canvas/90 px-3 text-xs font-medium normal-case tracking-normal text-fg outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-400/25"
            >
              <option value="">Tất cả năm</option>
              {years.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            <span>Loại phim</span>
            <select
              aria-label="Lọc theo loại phim"
              value={type === "latest" ? "all" : type}
              onChange={(e) => navigateWith({ type: e.target.value })}
              className="h-10 w-full rounded-xl border border-border bg-canvas/90 px-3 text-xs font-medium normal-case tracking-normal text-fg outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-400/25"
            >
              <option value="all">Tất cả loại phim</option>
              {listTypes.map((item) => (
                <option key={item.slug} value={item.slug}>
                  {item.label}
                </option>
              ))}
            </select>
          </label>

          <label className="col-span-2 flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-wider text-muted sm:col-span-1">
            <span>Sắp xếp</span>
            <select
              aria-label="Sắp xếp kết quả"
              value={sortField}
              onChange={(e) => navigateWith({ sortField: e.target.value as BrowseSortField })}
              className="h-10 w-full rounded-xl border border-border bg-canvas/90 px-3 text-xs font-medium normal-case tracking-normal text-fg outline-none transition focus:border-sky-400 focus:ring-2 focus:ring-sky-400/25"
            >
              {SORT_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {activePills.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Đang áp dụng:
          </span>
          {activePills.map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => handleRemovePill(pill.key)}
              aria-label={`Bỏ lọc ${pill.label}: ${pill.value}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/50 bg-sky-500/15 px-3 py-1 text-xs font-medium text-fg transition hover:border-sky-400 hover:bg-sky-500/25"
            >
              <span className="text-muted">{pill.label}:</span>
              <span className="font-semibold text-sky-400">{pill.value}</span>
              <CloseIcon width={13} height={13} className="text-sky-300" />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
