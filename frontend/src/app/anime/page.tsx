import type { Metadata } from "next";

import { AnimeHubClient, type AnimeHubPayload } from "@/components/anime/AnimeHubClient";
import { safe } from "@/lib/api";
import { serverCategories } from "@/lib/api-server";
import { readProvider } from "@/lib/nav";
import { maskPublicPayload } from "@/lib/opaque-url";

import { extractBrandName, fetchPublicSeo } from "@/lib/seo";
import { fetchServerSiteRuntime } from "@/lib/site-config-server";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPublicSeo();
  const brand = extractBrandName(seo);
  return {
    title: `Anime · ${brand}`,
    description: `Kho Anime chất lượng cao tại ${brand}: mới cập nhật, bảng xếp hạng, theo mùa và lịch phát sóng.`,
    alternates: { canonical: "/anime" },
  };
}

async function fetchAnimeHub(): Promise<AnimeHubPayload | null> {
  try {
    const res = await fetch(`${BASE}/api/v1/anime/hub`, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { data?: AnimeHubPayload };
    return json?.data ? maskPublicPayload(json.data) : null;
  } catch {
    return null;
  }
}

export default async function AnimePage() {
  const [hub, runtime] = await Promise.all([
    fetchAnimeHub(),
    fetchServerSiteRuntime(),
  ]);
  if (!hub) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <h1 className="text-lg font-bold text-white">Không thể tải dữ liệu Anime</h1>
        <p className="mt-2 text-xs text-muted">
          Máy chủ dữ liệu đang bận hoặc chưa khởi động. Vui lòng thử lại sau.
        </p>
      </div>
    );
  }
  const defaultProvider = readProvider(runtime.site.defaultBrowseProvider);
  const categories = await safe(serverCategories(defaultProvider), []);
  return <AnimeHubClient initialHub={hub} categories={categories} />;
}
