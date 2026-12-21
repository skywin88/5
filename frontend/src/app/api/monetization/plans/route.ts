import { NextResponse } from "next/server";

import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

/** Proxy lay danh sach goi VIP cong khai tu backend. */
export async function GET() {
  try {
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/monetization/plans`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không tải được danh sách gói VIP." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
