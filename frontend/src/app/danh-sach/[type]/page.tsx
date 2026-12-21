import { notFound } from "next/navigation";

import { FeaturedSpotlightStrip } from "@/components/movie/FeaturedSpotlightStrip";
import { MovieListView } from "@/components/movie/MovieListView";
import { PosterMarqueeBackdrop } from "@/components/movie/PosterMarqueeBackdrop";
import { ErrorState } from "@/components/ui/States";
import { api, errorMessage, isUnreachable, safe } from "@/lib/api";
import { formatCount } from "@/lib/format";
import { buildChips, LIST_TYPES, readPage, readProvider } from "@/lib/nav";
import { PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import type { MovieSummary, PageResponse, TrendingMovieItem } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/danh-sach/[type]">) {
  const { type } = await params;
  const label = LIST_TYPES.find((item) => item.slug === type)?.label ?? "Danh sách phim";
  return { title: label };
}

function resolveTrendingType(type: string): string {
  if (type === "phim-bo" || type === "phim-le" || type === "hoat-hinh") {
    return type;
  }
  return "all";
}

export default async function ListTypePage({
  params,
  searchParams,
}: PageProps<"/danh-sach/[type]">) {
  const { type } = await params;
  const search = await searchParams;

  const listType = LIST_TYPES.find((item) => item.slug === type);
  if (!listType) {
    notFound();
  }

  const provider = readProvider(search.sv ?? search.provider);
  const page = readPage(search.page);
  const basePath = `/danh-sach/${type}`;

  let result: PageResponse<MovieSummary> | null = null;
  let failure: string | null = null;
  let unreachable = false;

  const [listOutcome, trending] = await Promise.all([
    api
      .listByType(type, { page, limit: 24, provider })
      .then((data) => ({ ok: true as const, data }))
      .catch((error) => ({ ok: false as const, error })),
    safe(api.trending({ type: resolveTrendingType(type), limit: 12 }), [] as TrendingMovieItem[]),
  ]);

  if (listOutcome.ok) {
    result = listOutcome.data;
  } else {
    failure = errorMessage(listOutcome.error);
    unreachable = isUnreachable(listOutcome.error);
  }

  if (!result) {
    return (
      <div className="px-4 py-5 sm:px-6">
        <ErrorState message={failure ?? "Không tải được danh sách phim."} unreachable={unreachable} />
      </div>
    );
  }

  const marqueePosters = [
    ...trending.map((item) => item.movie.posterUrl || item.movie.thumbUrl || ""),
    ...result.items.map((item) => item.posterUrl || item.thumbUrl || ""),
  ].filter(Boolean);

  return (
    <MovieListView
      title={listType.label}
      page={result}
      basePath={basePath}
      chips={buildChips(basePath, provider)}
      query={{ [PROVIDER_PARAM]: provider === PUBLIC_DEFAULT_PROVIDER ? undefined : provider }}
      beforeContent={
        <div className="mb-6 space-y-6">
          <section className="relative overflow-hidden rounded-2xl border border-border bg-surface/85 px-5 py-4 sm:px-7 sm:py-5">
            <PosterMarqueeBackdrop
              images={marqueePosters}
              durationSec={44}
              opacityClassName="opacity-[0.32]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 z-[1] bg-gradient-to-r from-canvas/85 via-canvas/50 to-transparent"
            />
            <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-brand">
                  Danh mục tuyển chọn
                </p>
                <p className="mt-1 text-lg font-extrabold tracking-tight text-fg sm:text-xl">
                  {listType.label} · Xem nhiều &amp; mới nhất
                </p>
              </div>
              {result.meta.totalItems > 0 && (
                <span className="inline-flex items-center rounded-full border border-border bg-surface/90 px-3 py-1 text-xs font-semibold tabular-nums text-fg backdrop-blur-sm">
                  {formatCount(result.meta.totalItems)} phim
                </span>
              )}
            </div>
          </section>
          {trending.length > 0 && (
            <FeaturedSpotlightStrip
              items={trending}
              title={`Nổi bật & Nhiều lượt xem · ${listType.label}`}
              viewAllHref="/kham-pha"
            />
          )}
        </div>
      }
    />
  );
}
