import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

/** Proxy doi ma Giftcode VIP cho tai khoan nguoi xem da dang nhap. */
export async function POST(request: NextRequest) {
  const headers = await buildViewerForwardHeaders(request, {
    "content-type": "application/json",
  });
  if (!headers["x-viewer-token"]) {
    return NextResponse.json(
      {
        success: false,
        code: "UNAUTHORIZED",
        message: "Vui lòng đăng nhập tài khoản thành viên để kích hoạt Giftcode.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let bodyText = "{}";
  try {
    const parsed = (await request.json()) as { code?: unknown };
    const code = typeof parsed?.code === "string" ? parsed.code.trim() : "";
    if (!code) {
      return NextResponse.json(
        { success: false, code: "INVALID_CODE", message: "Vui lòng nhập mã Giftcode." },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }
    bodyText = JSON.stringify({ code });
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/auth/redeem-giftcode`, {
      method: "POST",
      cache: "no-store",
      headers,
      body: bodyText,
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
