import { NextResponse, type NextRequest } from "next/server";

import { maskAudioPayload, normalizeAudioEpisodesResponse } from "@/lib/audio-mask";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (session?.mode !== "user") {
    return NextResponse.json(
      {
        success: false,
        code: "AUTH_REQUIRED",
        message: "Vui lòng đăng nhập tài khoản để nghe Audio & Sách nói.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const incoming = request.nextUrl.searchParams;
  const sp = new URLSearchParams();

  const rawPage = Number.parseInt(incoming.get("page") ?? "1", 10);
  const page = Number.isFinite(rawPage) ? Math.min(10_000, Math.max(1, rawPage)) : 1;
  sp.set("page", String(page));

  const rawLimit = Number.parseInt(incoming.get("limit") ?? "36", 10);
  const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, rawLimit)) : 36;
  sp.set("limit", String(limit));

  const q = (incoming.get("q") ?? "").trim().slice(0, 120);
  if (q) sp.set("q", q);

  const categoryId = (incoming.get("categoryId") ?? "").trim().slice(0, 80);
  if (categoryId && categoryId !== "all") sp.set("categoryId", categoryId);

  const channelId = (incoming.get("channelId") ?? "").trim().slice(0, 80);
  if (channelId && channelId !== "all") sp.set("channelId", channelId);

  const rawSort = (incoming.get("sort") ?? "").trim().toLowerCase();
  if (rawSort === "popular" || rawSort === "latest") {
    sp.set("sort", rawSort);
  }

  const url = `${INTERNAL_API_BASE}/api/v1/audio/episodes?${sp.toString()}`;

  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskAudioPayload(normalizeAudioEpisodesResponse(parsed)), {
        status: res.status,
        headers: { "cache-control": "no-store" },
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
      { success: false, message: "Không tải được danh sách đầu mục Audio." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
