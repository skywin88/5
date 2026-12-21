import { NextResponse } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetch(`${BASE}/api/v1/public/top10`, {
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskPublicPayload(parsed), {
        status: res.status,
        headers: {
          "cache-control": res.ok
            ? "public, max-age=60, stale-while-revalidate=180"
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
      { success: false, message: "Không tải được danh sách Top 10." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
