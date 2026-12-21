import { NextResponse, type NextRequest } from "next/server";

import { unwrapOpaqueImageUrl } from "@/lib/opaque-url";
import { toInternalProvider } from "@/lib/provider-server-alias";

export const dynamic = "force-dynamic";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

type RouteContext = { params: Promise<{ slug: string }> };

function clientAddress(request: NextRequest): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip");
}

/**
 * Proxy cung goc ghi nhan luot xem phim khi nguoi dung mo khung phat.
 * Trinh duyet khong bao gio goi thang dia chi backend.
 */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const { slug } = await params;
  const trimmedSlug = slug?.trim();
  if (!trimmedSlug) {
    return NextResponse.json(
      { success: false, code: "INVALID_SLUG", message: "Thiếu slug phim." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  let body: { provider?: unknown; movie?: unknown } = {};
  try {
    const parsed = (await request.json()) as { provider?: unknown; movie?: unknown } | null;
    if (parsed && typeof parsed === "object") {
      const normProvider =
        typeof parsed.provider === "string" && parsed.provider.trim()
          ? toInternalProvider(parsed.provider)
          : parsed.provider;
      let normMovie = parsed.movie;
      if (normMovie && typeof normMovie === "object" && !Array.isArray(normMovie)) {
        const mObj = normMovie as Record<string, unknown>;
        const nextObj: Record<string, unknown> = { ...mObj };
        if (typeof mObj.provider === "string" && mObj.provider.trim()) {
          nextObj.provider = toInternalProvider(mObj.provider);
        }
        if (typeof mObj.posterUrl === "string") {
          nextObj.posterUrl = unwrapOpaqueImageUrl(mObj.posterUrl);
        }
        if (typeof mObj.thumbUrl === "string") {
          nextObj.thumbUrl = unwrapOpaqueImageUrl(mObj.thumbUrl);
        }
        normMovie = nextObj;
      }
      body = { provider: normProvider, movie: normMovie };
    }
  } catch {
    body = {};
  }

  const address = clientAddress(request);
  try {
    const upstream = await fetch(`${BASE}/api/v1/movies/${encodeURIComponent(trimmedSlug)}/view`, {
      method: "POST",
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        ...(address ? { "x-forwarded-for": address } : {}),
      },
      body: JSON.stringify(body),
    });
    if (!upstream.ok) {
      return NextResponse.json(
        { success: false, status: upstream.status },
        { status: upstream.status, headers: { "cache-control": "no-store" } },
      );
    }
    const payload = await upstream.json().catch(() => ({ success: true }));
    return NextResponse.json(payload, { headers: { "cache-control": "no-store" } });
  } catch {
    // Khong lam gian doan trai nghiem xem phim khi API ghi view tam loi.
    return NextResponse.json(
      { success: false, code: "UPSTREAM_UNREACHABLE" },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
