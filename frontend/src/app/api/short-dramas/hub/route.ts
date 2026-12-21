import { NextResponse } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const res = await fetch(`${INTERNAL_API_BASE}/api/v1/movies/short-dramas/hub`, {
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
      return NextResponse.json(
        { success: false, message: "Dữ liệu Phim Ngắn tạm thời không hợp lệ." },
        {
          status: res.ok ? 502 : res.status,
          headers: { "cache-control": "no-store" },
        },
      );
    }
  } catch {
    return NextResponse.json(
      { success: false, message: "Không tải được dữ liệu trang Phim Ngắn." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
