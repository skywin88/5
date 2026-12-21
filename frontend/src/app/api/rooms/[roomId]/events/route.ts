import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

/**
 * Proxy SSE cung goc cho luong su kien phong xem chung.
 * Truyen thang body dang stream va tat bo dem trung gian de su kien toi tuc thi.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type RouteContext = { params: Promise<{ roomId: string }> };

export async function GET(request: NextRequest, { params }: RouteContext) {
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

  const { roomId } = await params;
  const search = new URLSearchParams(request.nextUrl.searchParams);
  const headerToken = request.headers.get("x-room-token")?.trim();
  const token = search.get("token")?.trim() || headerToken || "";

  if (!search.has("token") && token) {
    search.set("token", token);
  }

  const query = search.toString();
  const target = `${INTERNAL_API_BASE}/api/v1/rooms/${encodeURIComponent(roomId)}/events${query ? `?${query}` : ""}`;

  try {
    const headers = await buildViewerForwardHeaders(request, {
      Accept: "text/event-stream",
      ...(token ? { "x-room-token": token } : {}),
    });
    const upstream = await fetch(target, {
      method: "GET",
      cache: "no-store",
      signal: request.signal,
      headers,
    });

    if (!upstream.ok) {
      const errorText = await upstream.text();
      return new NextResponse(
        errorText ||
          JSON.stringify({
            success: false,
            status: upstream.status,
            code: "UPSTREAM_ERROR",
            message: "Không thể kết nối luồng sự kiện phòng xem chung.",
          }),
        {
          status: upstream.status,
          headers: {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
          },
        },
      );
    }

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
      },
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        status: 502,
        code: "UPSTREAM_ERROR",
        message: "Không kết nối được tới máy chủ phòng xem chung.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
