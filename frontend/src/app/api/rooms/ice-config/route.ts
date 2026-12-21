import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

/** Proxy cung goc lay danh sach STUN/TURN tu backend cho WebRTC Xem chung. */
export async function GET(request: NextRequest) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (session?.mode !== "user") {
    return NextResponse.json(
      {
        success: false,
        code: "AUTH_REQUIRED",
        message: "Vui lòng đăng nhập tài khoản để sử dụng Xem chung.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const headers = await buildViewerForwardHeaders(request, { Accept: "application/json" });
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/rooms/ice-config`, {
      method: "GET",
      cache: "no-store",
      headers,
    });
    const text = await upstream.text();
    return new NextResponse(text, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      {
        success: true,
        data: {
          iceServers: [
            { urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] },
          ],
        },
      },
      { status: 200, headers: { "cache-control": "no-store" } },
    );
  }
}
