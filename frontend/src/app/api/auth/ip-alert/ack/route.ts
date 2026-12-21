import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

/** Proxy xac nhan da doc canh bao thay doi IP dang nhap. */
export async function POST(request: NextRequest) {
  const headers = await buildViewerForwardHeaders(request, {
    "content-type": "application/json",
    Accept: "application/json",
  });
  if (!headers["x-viewer-token"]) {
    return NextResponse.json(
      { success: false, code: "UNAUTHORIZED", message: "Chưa đăng nhập tài khoản thành viên." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/auth/ip-alert/ack`, {
      method: "POST",
      cache: "no-store",
      headers,
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
