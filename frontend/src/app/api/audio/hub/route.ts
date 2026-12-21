import { NextResponse, type NextRequest } from "next/server";

import { maskAudioPayload, normalizeAudioHubResponse } from "@/lib/audio-mask";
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

  const qs = request.nextUrl.searchParams.toString();
  const url = `${INTERNAL_API_BASE}/api/v1/audio/hub${qs ? `?${qs}` : ""}`;

  try {
    const res = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
    });
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskAudioPayload(normalizeAudioHubResponse(parsed)), {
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
      { success: false, message: "Không tải được dữ liệu Sách nói & Audio." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
