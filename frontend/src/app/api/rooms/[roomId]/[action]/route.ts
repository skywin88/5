import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { toInternalProvider } from "@/lib/provider-server-alias";
import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

/**
 * Proxy cung goc cho cac hanh dong trong phong xem chung.
 * Chi cho phep danh sach hanh dong hop le de tranh chuyen tiep duong dan la.
 */

const ALLOWED_ACTIONS = new Set([
  "join",
  "playback",
  "episode",
  "movie",
  "settings",
  "chat",
  "danmaku",
  "mute",
  "voice-mute",
  "voice-state",
  "voice-signal",
  "kick",
  "invite",
  "leave",
]);

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ roomId: string; action: string }> };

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

  const { roomId, action } = await params;
  if (action !== "snapshot") {
    return NextResponse.json(
      {
        success: false,
        status: 404,
        code: "NOT_FOUND",
        message: "Hành động phòng xem chung không hợp lệ.",
      },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }

  const target = `${INTERNAL_API_BASE}/api/v1/rooms/${encodeURIComponent(roomId)}/snapshot`;
  const roomToken = request.headers.get("x-room-token")?.trim();

  try {
    const headers = await buildViewerForwardHeaders(request, {
      Accept: "application/json",
      ...(roomToken ? { "x-room-token": roomToken } : {}),
    });
    const response = await fetch(target, {
      method: "GET",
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

export async function POST(request: NextRequest, { params }: RouteContext) {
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

  const { roomId, action } = await params;

  if (!ALLOWED_ACTIONS.has(action)) {
    return NextResponse.json(
      {
        success: false,
        status: 404,
        code: "NOT_FOUND",
        message: "Hành động phòng xem chung không hợp lệ.",
      },
      { status: 404, headers: { "cache-control": "no-store" } },
    );
  }

  const target = `${INTERNAL_API_BASE}/api/v1/rooms/${encodeURIComponent(roomId)}/${action}`;
  const roomToken = request.headers.get("x-room-token")?.trim();

  try {
    let body = await request.text();
    if (body) {
      try {
        const parsed = JSON.parse(body) as unknown;
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const obj = parsed as Record<string, unknown>;
          if (typeof obj.provider === "string" && obj.provider.trim()) {
            body = JSON.stringify({ ...obj, provider: toInternalProvider(obj.provider) });
          }
        }
      } catch {
        // Giu nguyen neu khong phai JSON object.
      }
    }
    const headers = await buildViewerForwardHeaders(request, {
      Accept: "application/json",
      "content-type": "application/json",
      ...(roomToken ? { "x-room-token": roomToken } : {}),
    });
    const response = await fetch(target, {
      method: "POST",
      cache: "no-store",
      headers,
      body: body || undefined,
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
