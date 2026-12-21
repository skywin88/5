import {
  TrendingRankView,
  type TrendingTypeFilter,
  type TrendingWindowFilter,
} from "@/components/movie/TrendingRankView";
import { ErrorState, PageHeading } from "@/components/ui/States";
import { api, ApiRequestError, blockedHint, errorMessage, isUnreachable } from "@/lib/api";
import type { TrendingMovieItem } from "@/lib/types";

export const metadata = {
  title: "Xu hướng xem nhiều nhất",
  description:
    "Bảng xếp hạng phim được xem nhiều nhất trên VuaPhim theo ngày, tuần và mọi lúc.",
};

function readTypeFilter(value: string | string[] | undefined): TrendingTypeFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "phim-bo" || raw === "phim-le") return raw;
  return "all";
}

function readWindowFilter(value: string | string[] | undefined): TrendingWindowFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "week" || raw === "today") return raw;
  return "all";
}

export default async function TrendingPage({ searchParams }: PageProps<"/kham-pha">) {
  const params = await searchParams;
  const type = readTypeFilter(params.type);
  const window = readWindowFilter(params.window);

  let items: TrendingMovieItem[] = [];
  let failure: string | null = null;
  let hint: string | undefined;
  let unreachable = false;

  try {
    const response = await api.trending({ type, window, limit: 24 });
    items = Array.isArray(response) ? response : [];
  } catch (error) {
    if (error instanceof ApiRequestError && error.isNotFound) {
      items = [];
    } else {
      failure = errorMessage(error);
      unreachable = isUnreachable(error);
      hint = blockedHint(error);
    }
  }

  return (
    <div className="px-5 pb-14 pt-6 sm:px-8 md:pt-8 lg:px-12">
      <PageHeading
        title="Xu hướng xem nhiều nhất"
        subtitle="Bảng xếp hạng phim thu hút lượt xem cao nhất trên VuaPhim"
      />

      {failure ? (
        <ErrorState message={failure} unreachable={unreachable} hint={hint} />
      ) : (
        <TrendingRankView items={items} activeType={type} activeWindow={window} />
      )}
    </div>
  );
}
