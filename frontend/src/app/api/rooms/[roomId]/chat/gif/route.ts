import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_GIF_BYTES = 5 * 1024 * 1024;
const MAX_GIF_MULTIPART_BYTES = MAX_GIF_BYTES + 64 * 1024;

type RouteContext = { params: Promise<{ roomId: string }> };

/**
 * Proxy cung goc cho tai len anh GIF chat trong phong xem chung (chi Mod).
 * Kiem tra gioi han 5MB qua content-length va formData truoc khi chuyen tiep.
 */
export async function POST(request: NextRequest, { params }: RouteContext) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (session?.mode !== "user" || !session.backendToken) {
    return NextResponse.json(
      {
        success: false,
        code: "AUTH_REQUIRED",
        message: "Vui lòng đăng nhập tài khoản thành viên để tải ảnh GIF.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const incomingType = request.headers.get("content-type") ?? "";
  if (!incomingType.toLowerCase().includes("multipart/form-data")) {
    return NextResponse.json(
      {
        success: false,
        code: "INVALID_CONTENT_TYPE",
        message: "Yêu cầu tải GIF phải dùng multipart/form-data.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  // Chan som theo content-length truoc khi doc hoac buffer body de tranh OOM.
  const rawContentLength = request.headers.get("content-length");
  if (rawContentLength !== null) {
    const contentLength = Number(rawContentLength);
    if (Number.isFinite(contentLength) && contentLength > MAX_GIF_MULTIPART_BYTES) {
      return NextResponse.json(
        {
          success: false,
          code: "FILE_TOO_LARGE",
          message: "Ảnh GIF không được vượt quá 5 MB.",
        },
        { status: 413, headers: { "cache-control": "no-store" } },
      );
    }
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        success: false,
        code: "EMPTY_BODY",
        message: "Không có dữ liệu tệp GIF tải lên.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json(
      {
        success: false,
        code: "EMPTY_BODY",
        message: "Không có dữ liệu tệp GIF tải lên.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  if (file.size > MAX_GIF_BYTES) {
    return NextResponse.json(
      {
        success: false,
        code: "FILE_TOO_LARGE",
        message: "Ảnh GIF không được vượt quá 5 MB.",
      },
      { status: 413, headers: { "cache-control": "no-store" } },
    );
  }

  const { roomId } = await params;
  const roomToken = request.headers.get("x-room-token")?.trim();
  const target = `${INTERNAL_API_BASE}/api/v1/rooms/${encodeURIComponent(roomId)}/chat/gif`;

  try {
    const upstreamForm = new FormData();
    upstreamForm.append("file", file, file.name || "room.gif");

    const headers = await buildViewerForwardHeaders(request, {
      Accept: "application/json",
      ...(roomToken ? { "x-room-token": roomToken } : {}),
    });
    headers["x-viewer-token"] = session.backendToken;

    const response = await fetch(target, {
      method: "POST",
      cache: "no-store",
      headers,
      body: upstreamForm,
    });

    return new NextResponse(
      response.status === 204 || response.status === 304 ? null : response.body,
      {
        status: response.status,
        headers: {
          "content-type": response.headers.get("content-type") ?? "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        success: false,
        status: 502,
        code: "UPSTREAM_ERROR",
        message: "Không kết nối được tới máy chủ tải GIF phòng xem chung.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
