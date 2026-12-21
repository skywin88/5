import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";

/**
 * Proxy SSE cung goc cho luong su kien dien dan & phong chat cong dong (/api/v1/community/events).
 * Truyen thang body dang stream va tat bo dem trung gian de tin nhan toi tuc thi.
 */
export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const target = `${INTERNAL_API_BASE}/api/v1/community/events${request.nextUrl.search}`;

  try {
    const headers = await buildViewerForwardHeaders(request, {
      Accept: "text/event-stream",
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
            message: "Không thể kết nối luồng sự kiện cộng đồng.",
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
        message: "Không kết nối được tới máy chủ sự kiện cộng đồng.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
