import { NextResponse, type NextRequest } from "next/server";

import { api, ApiRequestError, errorMessage, safe } from "@/lib/api";
import { readProvider } from "@/lib/nav";
import { maskPublicPayload } from "@/lib/opaque-url";
import { PROVIDER_PARAM, PUBLIC_TV_PROVIDER } from "@/lib/provider-alias";
import { toInternalProvider } from "@/lib/provider-server-alias";
import { tvChannelToMovieDetail } from "@/lib/room";
import { fetchMaskedTvChannels } from "@/lib/tv-channels";
import type { MovieDetail, MovieSummary, ProviderCode } from "@/lib/types";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ slug: string }> };

function excludeCurrent(items: MovieSummary[] | undefined, slug: string): MovieSummary[] {
  return (items ?? []).filter((item) => item.slug !== slug).slice(0, 8);
}

async function loadRelatedMovies(movie: MovieDetail, provider: ProviderCode): Promise<MovieSummary[]> {
  const params = { limit: 12, provider } as const;

  if (movie.categories[0]) {
    const page = await safe(api.listByCategory(movie.categories[0].slug, params), null);
    const items = excludeCurrent(page?.items, movie.slug);
    if (items.length > 0) return items;
  }

  if (movie.countries[0]) {
    const page = await safe(api.listByCountry(movie.countries[0].slug, params), null);
    const items = excludeCurrent(page?.items, movie.slug);
    if (items.length > 0) return items;
  }

  const page = await safe(api.latest(params), null);
  return excludeCurrent(page?.items, movie.slug);
}

/**
 * Proxy cung goc lay chi tiet phim kem toi da 8 phim de xuat
 * de phong xem chung doi phim muot ma khong can tai lai trang.
 */
export async function GET(request: NextRequest, { params }: RouteContext) {
  const { slug } = await params;
  const sp = request.nextUrl.searchParams;
  const rawProvider = (sp.get(PROVIDER_PARAM) ?? sp.get("provider"))?.trim().toLowerCase();

  try {
    if (rawProvider === "tv" || rawProvider === PUBLIC_TV_PROVIDER) {
      const channels = await fetchMaskedTvChannels();
      const channel = channels.find((c) => c.id === slug);
      if (!channel) {
        return NextResponse.json(
          {
            success: false,
            status: 404,
            code: "TV_CHANNEL_NOT_FOUND",
            message: "Không tìm thấy kênh truyền hình.",
          },
          { status: 404, headers: { "cache-control": "no-store" } },
        );
      }
      return NextResponse.json(
        { success: true, data: maskPublicPayload({ movie: tvChannelToMovieDetail(channel), related: [] }) },
        { headers: { "cache-control": "public, max-age=120, stale-while-revalidate=300" } },
      );
    }

    const provider = toInternalProvider(readProvider(rawProvider ?? undefined));
    const isShortDrama = provider === "phimngan" || provider.startsWith("short-");
    let detailHeaders: Record<string, string> | undefined;
    if (isShortDrama) {
      const viewerSession = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value).catch(() => null);
      if (viewerSession?.mode === "user" && viewerSession.backendToken) {
        detailHeaders = { "x-viewer-token": viewerSession.backendToken };
      }
    }
    const movie = await api.detail(slug, provider, detailHeaders);
    const related = await loadRelatedMovies(movie, provider);

    return NextResponse.json(
      { success: true, data: maskPublicPayload({ movie, related }) },
      {
        headers: {
          "cache-control": isShortDrama
            ? "private, no-store"
            : "public, max-age=120, stale-while-revalidate=300",
        },
      },
    );
  } catch (error) {
    if (error instanceof ApiRequestError) {
      return NextResponse.json(
        {
          success: false,
          status: error.status,
          code: error.code,
          message: error.message,
        },
        { status: error.status, headers: { "cache-control": "no-store" } },
      );
    }

    return NextResponse.json(
      {
        success: false,
        status: 500,
        code: "INTERNAL_ERROR",
        message: errorMessage(error),
      },
      { status: 500, headers: { "cache-control": "no-store" } },
    );
  }
}
