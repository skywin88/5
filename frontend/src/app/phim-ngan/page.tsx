import type { Metadata } from "next";

import { ShortDramaHubClient } from "@/components/short-drama/ShortDramaHubClient";
import { ErrorState } from "@/components/ui/States";
import { api, errorMessage, isUnreachable, safe } from "@/lib/api";
import { readPage } from "@/lib/nav";
import { extractBrandName, fetchPublicSeo } from "@/lib/seo";
import { fetchServerSiteRuntime } from "@/lib/site-config-server";
import type { MovieSummary, PageResponse } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPublicSeo();
  const brand = extractBrandName(seo);
  return {
    title: `Phim Ngắn & Hoạt Hình AI · ${brand}`,
    description: `Kho phim ngắn và hoạt hình AI tổng hợp Vietsub & Thuyết minh trên ${brand}, xếp hạng xem nhiều và lọc theo từng thể loại.`,
    alternates: { canonical: "/phim-ngan" },
  };
}

export default async function ShortDramasPage({
  searchParams,
}: {
  searchParams: Promise<{
    page?: string | string[];
    category?: string | string[];
    sort?: string | string[];
  }>;
}) {
  const [runtime, search] = await Promise.all([fetchServerSiteRuntime(), searchParams]);
  if (runtime.studio.shortDramaStudio?.enabled === false || runtime.studio.navFooter.hideShortDramaLink) {
    return (
      <div className="px-4 py-10 sm:px-6">
        <ErrorState message="Mục Phim Ngắn hiện đang tạm tắt trong quản trị." />
      </div>
    );
  }

  const page = readPage(search.page);
  const rawCategory = Array.isArray(search.category) ? search.category[0] : search.category;
  const category = rawCategory?.trim() || undefined;
  const rawSort = Array.isArray(search.sort) ? search.sort[0] : search.sort;
  const trimmedSort = rawSort?.trim();
  const sort =
    trimmedSort === "most_viewed" || trimmedSort === "latest" ? trimmedSort : undefined;

  const hubPromise = safe(api.shortDramaHub(), null);
  let result: PageResponse<MovieSummary> | null = null;
  let failure: string | null = null;
  let unreachable = false;

  try {
    result = await api.listShortDramas({ page, limit: 24, category, sort });
  } catch (error) {
    failure = errorMessage(error);
    unreachable = isUnreachable(error);
  }

  const hub = await hubPromise;

  if (!result) {
    return (
      <div className="px-4 py-5 sm:px-6">
        <ErrorState
          message={failure ?? "Không tải được danh sách Phim Ngắn."}
          unreachable={unreachable}
        />
      </div>
    );
  }

  const effectiveGenres = hub?.genres ?? [];

  return (
    <ShortDramaHubClient
      initialHub={hub}
      initialPage={result}
      genres={effectiveGenres}
      activeCategory={category}
      activeSort={sort}
    />
  );
}
