import Link from "next/link";

import { PlacementSlot } from "@/components/ads/PlacementSlot";
import { SearchBox } from "@/components/layout/SearchBox";
import { MovieCard } from "@/components/movie/MovieCard";
import { Pagination } from "@/components/movie/Pagination";
import { SearchResultList } from "@/components/movie/SearchResultList";
import { ErrorState, PageHeading } from "@/components/ui/States";
import { api, errorMessage, safe } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { readPage, readProvider } from "@/lib/nav";
import { PROVIDER_PARAM } from "@/lib/provider-alias";
import { fetchServerSiteRuntime } from "@/lib/site-config-server";
import type { MovieSummary, PageResponse } from "@/lib/types";

export const metadata = {
  title: "Tìm kiếm phim",
};

const QUICK_SUGGESTIONS = [
  { label: "Hành động", href: "/the-loai/hanh-dong" },
  { label: "Tình cảm", href: "/the-loai/tinh-cam" },
  { label: "Kinh dị", href: "/the-loai/kinh-di" },
  { label: "Cổ trang", href: "/the-loai/co-trang" },
  { label: "Hoạt hình", href: "/the-loai/hoat-hinh" },
  { label: "Hàn Quốc", href: "/quoc-gia/han-quoc" },
  { label: "Trung Quốc", href: "/quoc-gia/trung-quoc" },
  { label: "Âu Mỹ", href: "/quoc-gia/au-my" },
] as const;

export default async function SearchPage({ searchParams }: PageProps<"/tim-kiem">) {
  const [params, runtime] = await Promise.all([searchParams, fetchServerSiteRuntime()]);
  const defaultProvider = readProvider(runtime.site.defaultBrowseProvider);
  const rawParam = params.keyword ?? params.q;
  const raw = Array.isArray(rawParam) ? rawParam[0] : rawParam;
  const keyword = (raw ?? "").trim();
  const rawSv = params.sv ?? params.provider;
  const hasExplicitProvider = Boolean((Array.isArray(rawSv) ? rawSv[0] : rawSv)?.trim());
  const provider = hasExplicitProvider ? readProvider(rawSv) : defaultProvider;
  const page = readPage(params.page);

  return (
    <div className="mx-auto max-w-[1440px] px-4 pb-16 pt-8 sm:px-6 md:pt-12 lg:px-10">
      <PlacementSlot placement="header_banner" className="mb-8" />

      {/* Header va thanh tim kiem can giua */}
      <div className="mx-auto mb-10 max-w-3xl text-center">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-[0.22em] text-brand">
          Tìm kiếm phim
        </p>
        <h1 className="text-2xl font-bold tracking-tight text-fg sm:text-3xl">
          Bạn muốn xem gì hôm nay?
        </h1>
        <p className="mt-2 text-sm text-muted">
          Tìm theo tên tiếng Việt, tên gốc, anime hoặc khám phá xu hướng nổi bật trong tuần.
        </p>
        <div className="mx-auto mt-6 max-w-2xl text-left">
          <SearchBox key={keyword} initialKeyword={keyword} />
        </div>

        {!keyword && (
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            {QUICK_SUGGESTIONS.map((chip) => (
              <Link
                key={chip.href}
                href={chip.href}
                className="rounded-full border border-border bg-chip px-3 py-1 text-xs font-medium text-fg/85 transition-colors hover:border-brand/50 hover:bg-chip-hover hover:text-brand"
              >
                {chip.label}
              </Link>
            ))}
          </div>
        )}
      </div>

      {!keyword ? (
        <TrendingWeeklyFallback provider={defaultProvider} />
      ) : (
        <div className="mx-auto max-w-6xl">
          <SearchResults
            keyword={keyword}
            provider={provider}
            hasExplicitProvider={hasExplicitProvider}
            page={page}
          />
        </div>
      )}
    </div>
  );
}

async function TrendingWeeklyFallback({
  provider,
}: {
  provider: ReturnType<typeof readProvider>;
}) {
  const top10 = await safe(api.top10(), null);
  let movies: MovieSummary[] = (top10?.items ?? [])
    .filter((item) => item?.movie?.slug)
    .map((item) => item.movie);

  if (movies.length === 0) {
    const latest = await safe(api.latest({ provider, limit: 12 }), null);
    movies = latest?.items ?? [];
  }

  if (movies.length === 0) return null;

  return (
    <section aria-labelledby="search-top-weekly-heading">
      <div className="mb-5 flex items-center justify-between gap-3 border-b border-border/80 pb-3">
        <div className="flex items-center gap-2.5">
          <span className="h-4 w-1 rounded-full bg-brand" aria-hidden="true" />
          <h2
            id="search-top-weekly-heading"
            className="text-sm font-bold uppercase tracking-[0.14em] text-fg sm:text-base"
          >
            TOP PHIM TUẦN
          </h2>
        </div>
        <Link
          href="/duyet"
          className="text-xs font-semibold text-brand transition-colors hover:underline"
        >
          Mở bộ lọc →
        </Link>
      </div>

      <ul className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
        {movies.slice(0, 12).map((movie, idx) => (
          <li key={`${movie.provider ?? provider}-${movie.slug}-${idx}`} className="min-w-0">
            <MovieCard movie={movie} provider={movie.provider ?? provider} variant="portrait" />
          </li>
        ))}
      </ul>
    </section>
  );
}

async function SearchResults({
  keyword,
  provider,
  hasExplicitProvider,
  page,
}: {
  keyword: string;
  provider: ReturnType<typeof readProvider>;
  hasExplicitProvider: boolean;
  page: number;
}) {
  let result: PageResponse<MovieSummary> | null = null;
  let failure: string | null = null;

  try {
    result = await api.search(keyword, { page, limit: 24, provider });
  } catch (error) {
    failure = errorMessage(error);
  }

  if (!result) {
    return <ErrorState message={failure ?? "Không tìm kiếm được."} />;
  }

  const { items, meta } = result;

  return (
    <>
      <PageHeading
        title={`Kết quả cho "${keyword}"`}
        subtitle={`${formatCount(meta.totalItems)} phim • trang ${meta.page}/${formatCount(meta.totalPages)}`}
      />

      <SearchResultList movies={items} provider={result.provider} keyword={keyword} />

      <Pagination
        page={meta.page}
        totalPages={meta.totalPages}
        basePath="/tim-kiem"
        query={{
          keyword,
          [PROVIDER_PARAM]: hasExplicitProvider ? provider : undefined,
        }}
      />
    </>
  );
}
