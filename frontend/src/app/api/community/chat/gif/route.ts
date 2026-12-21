import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_COOKIE_NAME, verifyAdminCookie } from "@/lib/admin-auth";
import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_COMMUNITY_GIF_BYTES = 5 * 1024 * 1024;

function cleanAdminHeader(raw: string | null): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || trimmed === "cookie-session") return null;
  return trimmed;
}

/**
 * Proxy POST /api/community/chat/gif -> backend /api/v1/community/chat/gif.
 * Yeu cau phien viewer (Mod) hoac phien quan tri (Admin) hop le,
 * kiem tra tep GIF <= 5MB va chuyen tiep multipart/form-data nguyen ven.
 */
export async function POST(request: NextRequest) {
  const [viewerSession, adminCookie] = await Promise.all([
    verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value),
    verifyAdminCookie(request.cookies.get(ADMIN_COOKIE_NAME)?.value),
  ]);

  const adminToken =
    cleanAdminHeader(request.headers.get("x-admin-token")) ?? adminCookie?.backendToken ?? null;
  const adminSession =
    adminCookie?.backendSession ?? cleanAdminHeader(request.headers.get("x-admin-session")) ?? null;

  const hasViewerAuth = viewerSession?.mode === "user" && Boolean(viewerSession.backendToken);
  const hasAdminAuth = Boolean(adminToken || adminSession);

  if (!hasViewerAuth && !hasAdminAuth) {
    return NextResponse.json(
      {
        success: false,
        status: 401,
        code: "AUTH_REQUIRED",
        message: "Chỉ Điều phối viên (Mod) hoặc Quản trị viên đã đăng nhập mới được tải ảnh GIF lên.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        success: false,
        status: 400,
        code: "INVALID_BODY",
        message: "Dữ liệu tải lên phải ở dạng multipart/form-data.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json(
      {
        success: false,
        status: 400,
        code: "INVALID_FILE",
        message: "Chưa chọn tệp ảnh GIF để tải lên.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  if (file.size > MAX_COMMUNITY_GIF_BYTES) {
    return NextResponse.json(
      {
        success: false,
        status: 400,
        code: "FILE_TOO_LARGE",
        message: "Ảnh GIF không được vượt quá 5 MB.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength <= 0 || buffer.byteLength > MAX_COMMUNITY_GIF_BYTES) {
      return NextResponse.json(
        {
          success: false,
          status: 400,
          code: "FILE_TOO_LARGE",
          message: "Ảnh GIF không được vượt quá 5 MB.",
        },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }

    const upstreamForm = new FormData();
    upstreamForm.append(
      "file",
      new Blob([buffer], { type: file.type || "image/gif" }),
      file.name || "community.gif",
    );

    const headers = await buildViewerForwardHeaders(request, {
      Accept: "application/json",
      ...(adminToken ? { "x-admin-token": adminToken } : {}),
      ...(adminSession ? { "x-admin-session": adminSession } : {}),
    });

    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/community/chat/gif`, {
      method: "POST",
      cache: "no-store",
      headers,
      body: upstreamForm,
    });

    const text = await upstream.text();
    return new NextResponse(
      text ||
        JSON.stringify({
          success: false,
          status: upstream.status,
          code: "GIF_UPLOAD_FAILED",
          message: "Không tải được ảnh GIF lên máy chủ.",
        }),
      {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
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
        message: "Không kết nối được tới máy chủ tải ảnh GIF.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
