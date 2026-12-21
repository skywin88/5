import { PlacementSlot } from "@/components/ads/PlacementSlot";
import { BrowseFilterBar, type BrowseSortField } from "@/components/movie/BrowseFilterBar";
import { FeaturedSpotlightStrip } from "@/components/movie/FeaturedSpotlightStrip";
import { MovieGrid } from "@/components/movie/MovieGrid";
import { Pagination } from "@/components/movie/Pagination";
import { PosterMarqueeBackdrop } from "@/components/movie/PosterMarqueeBackdrop";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { api, errorMessage, isUnreachable, safe } from "@/lib/api";
import { serverCategories, serverCountries } from "@/lib/api-server";
import { formatCount } from "@/lib/format";
import { LIST_TYPES, readPage, readProvider } from "@/lib/nav";
import { PROVIDER_PARAM } from "@/lib/provider-alias";
import { fetchServerSiteRuntime } from "@/lib/site-config-server";
import type { MovieSummary, PageResponse, Taxonomy, TrendingMovieItem } from "@/lib/types";

export const metadata = {
  title: "Kho phim - Lọc & khám phá phim",
  description:
    "Lọc phim theo thể loại, quốc gia, năm và bản phát Vietsub, Thuyết minh, Lồng tiếng.",
};

const SLUG_RE = /^[a-z0-9-]+$/i;
const VALID_SORT_FIELDS = new Set<BrowseSortField>([
  "modified.time",
  "most_viewed",
  "year",
  "tmdb",
]);

function readParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

function readSlugParam(value: string | string[] | undefined): string {
  const raw = readParam(value);
  return SLUG_RE.test(raw) ? raw : "";
}

function readYearParam(value: string | string[] | undefined): number | undefined {
  const raw = readParam(value);
  if (!raw) return undefined;
  const num = Number.parseInt(raw, 10);
  return Number.isFinite(num) && num >= 1900 && num <= 2100 ? num : undefined;
}

function readSortField(value: string | string[] | undefined): BrowseSortField {
  const raw = readParam(value) as BrowseSortField;
  return VALID_SORT_FIELDS.has(raw) ? raw : "modified.time";
}

function readSortType(value: string | string[] | undefined): "asc" | "desc" {
  return readParam(value) === "asc" ? "asc" : "desc";
}

export default async function BrowsePage({ searchParams }: PageProps<"/duyet">) {
  const [params, runtime] = await Promise.all([searchParams, fetchServerSiteRuntime()]);
  const defaultProvider = readProvider(runtime.site.defaultBrowseProvider);
  const rawProvider = readParam(params.sv ?? params.provider);
  const hasExplicitProvider = Boolean(rawProvider);
  const provider = hasExplicitProvider ? readProvider(rawProvider) : defaultProvider;

  const rawType = readParam(params.type);
  const type =
    rawType === "all" || rawType === "latest" || !rawType
      ? "all"
      : LIST_TYPES.some((item) => item.slug === rawType)
        ? rawType
        : "all";

  const category = readSlugParam(params.category);
  const country = readSlugParam(params.country);
  const year = readYearParam(params.year);
  const sortField = readSortField(params.sortField);
  const sortType = readSortType(params.sortType);
  const page = readPage(params.page);

  let result: PageResponse<MovieSummary> | null = null;
  let failure: string | null = null;
  let unreachable = false;

  const [categories, countries, trending, listOutcome] = await Promise.all([
    safe(serverCategories(provider), [] as Taxonomy[]),
    safe(serverCountries(provider), [] as Taxonomy[]),
    safe(api.trending({ limit: 12 }), [] as TrendingMovieItem[]),
    api
      .listByType(type === "latest" ? "all" : type, {
        page,
        limit: 24,
        category: category || undefined,
        country: country || undefined,
        year,
        sortField,
        sortType,
        provider,
      })
      .then((data) => ({ data, error: null as unknown }))
      .catch((error: unknown) => ({ data: null, error })),
  ]);

  if (listOutcome.data) {
    result = listOutcome.data;
  } else if (listOutcome.error) {
    failure = errorMessage(listOutcome.error);
    unreachable = isUnreachable(listOutcome.error);
  }

  const currentYear = new Date().getFullYear();
  const years = Array.from({ length: 24 }, (_, idx) => currentYear - idx);

  const paginationQuery: Record<string, string | undefined> = {
    [PROVIDER_PARAM]: hasExplicitProvider ? provider : undefined,
    type: type === "all" ? undefined : type,
    category: category || undefined,
    country: country || undefined,
    year: year ? String(year) : undefined,
    sortField: sortField === "modified.time" ? undefined : sortField,
    sortType: sortType === "desc" ? undefined : sortType,
  };

  const marqueePosters = [
    ...trending.map((item) => item.movie.posterUrl || item.movie.thumbUrl || ""),
    ...(result?.items ?? []).map((item) => item.posterUrl || item.thumbUrl || ""),
  ].filter(Boolean);

  return (
    <div className="px-5 pb-14 pt-6 sm:px-8 md:pt-8 lg:px-12">
      <PlacementSlot placement="header_banner" className="mb-6" />

      <section className="relative mb-6 overflow-hidden rounded-2xl border border-border bg-surface/85 px-5 py-5 sm:px-7 sm:py-6">
        <PosterMarqueeBackdrop
          images={marqueePosters}
          durationSec={44}
          opacityClassName="opacity-[0.32]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-canvas/85 via-canvas/50 to-transparent"
        />
        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-md">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand">
              Kho phim trực tuyến
            </p>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
              Kho phim
            </h1>
            <p className="mt-1 text-xs text-muted sm:text-sm">
              Lọc nhanh theo thể loại, quốc gia, năm và bản phát yêu thích.
            </p>
          </div>
          {result && result.meta.totalItems > 0 && (
            <span className="inline-flex items-center rounded-full border border-border bg-surface/90 px-3 py-1 text-xs font-semibold tabular-nums text-fg backdrop-blur-sm">
              {formatCount(result.meta.totalItems)} phim
            </span>
          )}
        </div>
      </section>

      {trending.length > 0 && <FeaturedSpotlightStrip items={trending} />}

      <BrowseFilterBar
        key={`${provider}-${type}-${category}-${country}-${year ?? ""}-${sortField}-${sortType}`}
        type={type}
        category={category}
        country={country}
        year={year}
        sortField={sortField}
        sortType={sortType}
        provider={provider}
        hasExplicitProvider={hasExplicitProvider}
        categories={categories}
        countries={countries}
        years={years}
        listTypes={LIST_TYPES}
        totalItems={result?.meta.totalItems}
        page={result?.meta.page}
        totalPages={result?.meta.totalPages}
      />

      {!result ? (
        <ErrorState
          message={failure ?? "Không tải được danh sách phim."}
          unreachable={unreachable}
        />
      ) : result.items.length === 0 ? (
        <EmptyState description="Không có phim khớp bộ lọc này. Hãy thử nới lỏng hoặc xoá bớt tiêu chí lọc." />
      ) : (
        <>
          <MovieGrid movies={result.items} provider={result.provider} />
          <Pagination
            page={result.meta.page}
            totalPages={result.meta.totalPages}
            basePath="/duyet"
            query={paginationQuery}
          />
        </>
      )}
    </div>
  );
}
