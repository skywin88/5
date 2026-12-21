import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const spIn = request.nextUrl.searchParams;
  const q = (spIn.get("q") ?? spIn.get("keyword") ?? "").trim();
  const category = (spIn.get("category") ?? "").trim();
  const page = Math.max(1, Number.parseInt(spIn.get("page") ?? "1", 10) || 1);
  const limit = Math.min(48, Math.max(1, Number.parseInt(spIn.get("limit") ?? "20", 10) || 20));

  if (!q && !category) {
    return NextResponse.json(
      {
        success: true,
        data: { items: [], meta: { page, limit, totalItems: 0, totalPages: 0 } },
        movies: [],
        totalMovies: 0,
      },
      { headers: { "cache-control": "no-store" } },
    );
  }

  const sp = new URLSearchParams();
  if (q) {
    sp.set("q", q);
    sp.set("keyword", q);
  }
  if (category) sp.set("category", category);
  sp.set("page", String(page));
  sp.set("limit", String(limit));

  try {
    const res = await fetch(
      `${INTERNAL_API_BASE}/api/v1/movies/short-dramas/search?${sp.toString()}`,
      {
        cache: "no-store",
        signal: AbortSignal.timeout(12000),
      },
    );

    const parsed = (await res.json().catch(() => null)) as {
      data?: unknown;
      movies?: unknown[];
      items?: unknown[];
      totalMovies?: number;
      message?: string;
    } | null;

    if (!res.ok) {
      return NextResponse.json(
        {
          success: false,
          movies: [],
          totalMovies: 0,
          message: parsed?.message ?? "Không tìm được Phim Ngắn lúc này.",
        },
        { status: res.status, headers: { "cache-control": "no-store" } },
      );
    }

    const payload = (
      parsed && typeof parsed === "object" && "data" in parsed ? parsed.data : parsed
    ) as
      | {
          movies?: unknown[];
          items?: unknown[];
          totalMovies?: number;
          total?: number;
          meta?: { totalItems?: number };
        }
      | unknown[]
      | null;

    let rawMovies: unknown[] = [];
    let totalMovies = 0;

    if (Array.isArray(payload)) {
      rawMovies = payload;
      totalMovies = payload.length;
    } else if (payload && typeof payload === "object") {
      if (Array.isArray(payload.items)) {
        rawMovies = payload.items;
      } else if (Array.isArray(payload.movies)) {
        rawMovies = payload.movies;
      }
      if (typeof payload.meta?.totalItems === "number") {
        totalMovies = payload.meta.totalItems;
      } else if (typeof payload.totalMovies === "number") {
        totalMovies = payload.totalMovies;
      } else if (typeof payload.total === "number") {
        totalMovies = payload.total;
      } else {
        totalMovies = rawMovies.length;
      }
    }

    const masked = maskPublicPayload({
      success: true,
      data: payload,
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
        success: false,
        movies: [],
        totalMovies: 0,
        message: "Không tải được kết quả tìm kiếm Phim Ngắn.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
