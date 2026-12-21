import { NextResponse, type NextRequest } from "next/server";

import { INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

const EPISODE_ID_RE = /^[a-zA-Z0-9_-]{4,64}$/;

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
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

  const { id } = await context.params;
  const cleanId = id?.trim() ?? "";
  if (!EPISODE_ID_RE.test(cleanId)) {
    return NextResponse.json(
      { success: false, message: "Mã tập Audio không hợp lệ." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const url = `${INTERNAL_API_BASE}/api/v1/audio/episodes/${encodeURIComponent(cleanId)}/play`;

  try {
    const res = await fetch(url, {
      method: "POST",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(8_000),
    });
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(parsed, {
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
      { success: false, message: "Không ghi nhận được lượt nghe tập Audio." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
