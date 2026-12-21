import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE, isHttpsRequest } from "@/lib/proxy-headers";
import {
  signViewerCookie,
  verifyViewerCookie,
  VIEWER_COOKIE_NAME,
  VIEWER_SESSION_MAX_AGE_SEC,
  type ViewerCookieSession,
} from "@/lib/viewer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const AVATAR_UPSTREAM_TIMEOUT_MS = 30_000;

function resolveAvatarMimeType(file: File): string {
  const rawType = file.type.trim().toLowerCase();
  if (rawType === "image/x-png") return "image/png";
  if (rawType && rawType !== "application/octet-stream") return rawType;
  const lowerName = file.name.trim().toLowerCase();
  if (lowerName.endsWith(".png")) return "image/png";
  if (lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")) return "image/jpeg";
  if (lowerName.endsWith(".webp")) return "image/webp";
  if (lowerName.endsWith(".gif")) return "image/gif";
  return rawType || "application/octet-stream";
}

function attachCookie(response: NextResponse, signed: string, secure: boolean): NextResponse {
  response.cookies.set(VIEWER_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: VIEWER_SESSION_MAX_AGE_SEC,
  });
  return response;
}

export async function POST(request: NextRequest) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (!session || session.mode !== "user" || !session.backendToken) {
    return NextResponse.json(
      { success: false, code: "AUTH_REQUIRED", message: "Chỉ tài khoản đã đăng ký mới đổi được ảnh đại diện." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu tải lên không hợp lệ." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File) || file.size <= 0) {
    return NextResponse.json(
      { success: false, code: "INVALID_FILE", message: "Chưa chọn ảnh đại diện để tải lên." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  if (file.size > MAX_AVATAR_BYTES) {
    return NextResponse.json(
      { success: false, code: "FILE_TOO_LARGE", message: "Ảnh đại diện không được vượt quá 5 MB." },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const buffer = await file.arrayBuffer();
    if (buffer.byteLength <= 0 || buffer.byteLength > MAX_AVATAR_BYTES) {
      return NextResponse.json(
        { success: false, code: "FILE_TOO_LARGE", message: "Ảnh đại diện không được vượt quá 5 MB." },
        { status: 400, headers: { "cache-control": "no-store" } },
      );
    }

    const upstreamForm = new FormData();
    upstreamForm.append(
      "file",
      new Blob([buffer], { type: resolveAvatarMimeType(file) }),
      file.name || "avatar",
    );
    for (const cropKey of ["cropX", "cropY", "cropScale"] as const) {
      const cropVal = formData.get(cropKey);
      if (typeof cropVal === "string" && cropVal.trim()) {
        upstreamForm.append(cropKey, cropVal.trim());
      }
    }

    const headers = await buildViewerForwardHeaders(request);
    headers["x-viewer-token"] = session.backendToken;

    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/auth/avatar`, {
      method: "POST",
      cache: "no-store",
      signal: AbortSignal.timeout(AVATAR_UPSTREAM_TIMEOUT_MS),
      headers,
      body: upstreamForm,
    });

    const parsed = (await upstream.json().catch(() => null)) as {
      data?: {
        name?: string;
        color?: string;
        avatarUrl?: string | null;
      };
      code?: string;
      message?: string;
    } | null;

    if (!upstream.ok || !parsed?.data) {
      return NextResponse.json(
        {
          success: false,
          code: parsed?.code ?? "AVATAR_UPLOAD_FAILED",
          message: parsed?.message ?? "Không tải được ảnh đại diện lên máy chủ.",
        },
        { status: upstream.status, headers: { "cache-control": "no-store" } },
      );
    }

    const cleanAvatar =
      typeof parsed.data.avatarUrl === "string" && parsed.data.avatarUrl.trim()
        ? parsed.data.avatarUrl.trim()
        : null;

    const nextPayload: Omit<ViewerCookieSession, "exp"> = {
      mode: session.mode,
      id: session.id,
      ...(session.email ? { email: session.email } : {}),
      name:
        typeof parsed.data.name === "string" && parsed.data.name.trim()
          ? parsed.data.name.trim().slice(0, 40)
          : session.name,
      color:
        typeof parsed.data.color === "string" && parsed.data.color.trim()
          ? parsed.data.color.trim()
          : session.color,
      avatarUrl: cleanAvatar,
      createdAt: session.createdAt,
      backendToken: session.backendToken,
    };

    const signed = await signViewerCookie(nextPayload);
    return attachCookie(
      NextResponse.json(
        { success: true, data: parsed.data },
        { headers: { "cache-control": "no-store" } },
      ),
      signed,
      isHttpsRequest(request),
    );
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (!session || session.mode !== "user" || !session.backendToken) {
    return NextResponse.json(
      { success: false, code: "AUTH_REQUIRED", message: "Chỉ tài khoản đã đăng ký mới xoá được ảnh đại diện." },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  try {
    const headers = await buildViewerForwardHeaders(request);
    headers["x-viewer-token"] = session.backendToken;

    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/auth/avatar`, {
      method: "DELETE",
      cache: "no-store",
      signal: AbortSignal.timeout(AVATAR_UPSTREAM_TIMEOUT_MS),
      headers,
    });

    const parsed = (await upstream.json().catch(() => null)) as {
      data?: Record<string, unknown>;
      code?: string;
      message?: string;
    } | null;

    if (!upstream.ok) {
      return NextResponse.json(
        {
          success: false,
          code: parsed?.code ?? "AVATAR_DELETE_FAILED",
          message: parsed?.message ?? "Không xoá được ảnh đại diện.",
        },
        { status: upstream.status, headers: { "cache-control": "no-store" } },
      );
    }

    const nextPayload: Omit<ViewerCookieSession, "exp"> = {
      mode: session.mode,
      id: session.id,
      ...(session.email ? { email: session.email } : {}),
      name: session.name,
      color: session.color,
      avatarUrl: null,
      createdAt: session.createdAt,
      backendToken: session.backendToken,
    };
    const signed = await signViewerCookie(nextPayload);

    return attachCookie(
      NextResponse.json(
        { success: true, data: parsed?.data ?? { avatarUrl: null } },
        { headers: { "cache-control": "no-store" } },
      ),
      signed,
      isHttpsRequest(request),
    );
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
