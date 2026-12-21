import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const keyword = (request.nextUrl.searchParams.get("keyword") ?? "").trim();
  const limitParam = request.nextUrl.searchParams.get("limit");
  const limit = Math.min(48, Math.max(1, Number.parseInt(limitParam ?? "24", 10) || 24));

  if (!keyword) {
    return NextResponse.json(
      { movies: [], totalMovies: 0 },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const sp = new URLSearchParams();
  sp.set("keyword", keyword);
  if (limitParam) {
    sp.set("limit", String(limit));
  }

  try {
    const res = await fetch(`${INTERNAL_API_BASE}/api/v1/anime/playable-search?${sp.toString()}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });

    const parsed = (await res.json().catch(() => null)) as {
      data?: unknown;
      movies?: unknown[];
      totalMovies?: number;
      message?: string;
    } | null;

    if (!res.ok) {
      return NextResponse.json(
        {
          movies: [],
          totalMovies: 0,
          message: parsed?.message ?? "Không tìm được anime lúc này.",
        },
        { status: res.status, headers: { "cache-control": "no-store" } },
      );
    }

    const payload = (parsed && typeof parsed === "object" && "data" in parsed ? parsed.data : parsed) as
      | { movies?: unknown[]; items?: unknown[]; totalMovies?: number; total?: number; meta?: { totalItems?: number } }
      | unknown[]
      | null;

    let rawMovies: unknown[] = [];
    let totalMovies = 0;

    if (Array.isArray(payload)) {
      rawMovies = payload;
      totalMovies = payload.length;
    } else if (payload && typeof payload === "object") {
      if (Array.isArray(payload.movies)) {
        rawMovies = payload.movies;
      } else if (Array.isArray(payload.items)) {
        rawMovies = payload.items;
      }
      if (typeof payload.totalMovies === "number") {
        totalMovies = payload.totalMovies;
      } else if (typeof payload.total === "number") {
        totalMovies = payload.total;
      } else if (typeof payload.meta?.totalItems === "number") {
        totalMovies = payload.meta.totalItems;
      } else {
        totalMovies = rawMovies.length;
      }
    }

    const masked = maskPublicPayload({
      movies: rawMovies.slice(0, limit),
      totalMovies,
    });

    return NextResponse.json(masked, {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      {
        movies: [],
        totalMovies: 0,
        message: "Không tải được kết quả tìm kiếm Anime.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
