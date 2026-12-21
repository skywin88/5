import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

/** Proxy lay danh sach don hang VIP cua nguoi dung hien tai. */
export async function GET(request: NextRequest) {
  const headers = await buildViewerForwardHeaders(request, {
    Accept: "application/json",
  });
  if (!headers["x-viewer-token"]) {
    return NextResponse.json(
      {
        success: false,
        code: "UNAUTHORIZED",
        message: "Vui lòng đăng nhập tài khoản thành viên để xem đơn hàng VIP.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/monetization/orders/mine`, {
      cache: "no-store",
      headers,
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không tải được danh sách đơn nâng cấp VIP." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}

/** Proxy dat mua goi VIP cho nguoi dung hien tai. */
export async function POST(request: NextRequest) {
  const headers = await buildViewerForwardHeaders(request, {
    "content-type": "application/json",
    Accept: "application/json",
  });
  if (!headers["x-viewer-token"]) {
    return NextResponse.json(
      {
        success: false,
        code: "UNAUTHORIZED",
        message: "Vui lòng đăng nhập tài khoản thành viên để đặt mua gói VIP.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let bodyText = "{}";
  try {
    const raw = await request.text();
    bodyText = raw && raw.trim().length > 0 ? raw : "{}";
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu đơn hàng không hợp lệ." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/monetization/orders`, {
      method: "POST",
      cache: "no-store",
      headers,
      body: bodyText,
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không tạo được đơn nâng cấp VIP." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
