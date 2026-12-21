import { NextResponse, type NextRequest } from "next/server";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

/** Proxy VAST/VMAP XML qua backend de tranh CORS trinh duyet va duoc kiem tra SSRF. */
export async function GET(request: NextRequest) {
  const rawUrl = request.nextUrl.searchParams.get("url")?.trim() ?? "";
  if (!rawUrl) {
    return NextResponse.json({ message: "Thiếu tham số url." }, { status: 400 });
  }

  try {
    const res = await fetch(
      `${BASE}/api/v1/layout/vast-proxy?url=${encodeURIComponent(rawUrl)}`,
      { cache: "no-store", signal: AbortSignal.timeout(6500) },
    );
    const body = await res.text();
    if (!res.ok || !body) {
      return new NextResponse("", { status: res.status, headers: { "cache-control": "no-store" } });
    }
    return new NextResponse(body, {
      status: 200,
      headers: {
        "content-type": "application/xml; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return new NextResponse("", { status: 502, headers: { "cache-control": "no-store" } });
  }
}
