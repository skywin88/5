import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

/** Proxy bat/tat giao dien SuperVIP Obsidian cho tai khoan da dang nhap. */
export async function PUT(request: NextRequest) {
  const headers = await buildViewerForwardHeaders(request, {
    "content-type": "application/json",
    Accept: "application/json",
  });
  if (!headers["x-viewer-token"]) {
    return NextResponse.json(
      { success: false, code: "UNAUTHORIZED", message: "Vui lòng đăng nhập để đổi giao diện SuperVIP." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let enabled = false;
  try {
    const parsed = (await request.json()) as { enabled?: unknown };
    enabled = Boolean(parsed?.enabled);
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/auth/vip-theme`, {
      method: "PUT",
      cache: "no-store",
      headers,
      body: JSON.stringify({ enabled }),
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
