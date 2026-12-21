import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

/**
 * Proxy cung goc lay thong tin cong khai hoac dong/xoa mot phong xem chung.
 */

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ roomId: string }> };

async function forwardRoomSingle(request: NextRequest, roomId: string, method: "GET" | "DELETE") {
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

  const target = `${INTERNAL_API_BASE}/api/v1/rooms/${encodeURIComponent(roomId)}`;

  try {
    const headers = await buildViewerForwardHeaders(request, { Accept: "application/json" });
    const response = await fetch(target, {
      method,
      cache: "no-store",
      headers,
    });

    const rawText = await response.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskPublicPayload(parsed), {
        status: response.status,
        headers: { "cache-control": "no-store" },
      });
    } catch {
      return new NextResponse(rawText, {
        status: response.status,
        headers: {
          "content-type": response.headers.get("content-type") ?? "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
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

export async function GET(request: NextRequest, { params }: RouteContext) {
  return forwardRoomSingle(request, (await params).roomId, "GET");
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  return forwardRoomSingle(request, (await params).roomId, "DELETE");
}
