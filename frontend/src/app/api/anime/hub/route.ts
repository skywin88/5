import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const sp = new URLSearchParams();
  const season = request.nextUrl.searchParams.get("season")?.trim();
  const year = request.nextUrl.searchParams.get("year")?.trim();
  if (season) sp.set("season", season);
  if (year) sp.set("year", year);
  const qs = sp.toString();

  try {
    const res = await fetch(`${BASE}/api/v1/anime/hub${qs ? `?${qs}` : ""}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskPublicPayload(parsed), {
        status: res.status,
        headers: {
          "cache-control": res.ok
            ? "public, max-age=120, stale-while-revalidate=300"
            : "no-store",
        },
      });
    } catch {
      return new NextResponse(rawText, {
        status: res.status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
  } catch {
    return NextResponse.json(
      { success: false, message: "Không tải được dữ liệu trang Anime." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
