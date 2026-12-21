import { NextResponse, type NextRequest } from "next/server";

import { isHttpsRequest } from "@/lib/proxy-headers";
import {
  signViewerCookie,
  verifyViewerCookie,
  VIEWER_COOKIE_NAME,
  VIEWER_SESSION_MAX_AGE_SEC,
} from "@/lib/viewer-auth";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

interface UpstreamTvUser {
  id: string;
  email: string;
  name: string;
  color: string;
  avatarUrl?: string | null;
  createdAt: string;
  vipActive?: boolean;
  tier?: string;
  vipExpiresAt?: string | null;
  vipThemeEnabled?: boolean;
  vipBgUrl?: string | null;
  communityRole?: string;
  voiceBanExpiresAt?: string | null;
  voiceBanReason?: string | null;
}

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code")?.trim() ?? "";
  const verifier = request.nextUrl.searchParams.get("verifier")?.trim() ?? "";
  if (!code || !verifier) {
    return NextResponse.json(
      { success: false, message: "Thiếu mã phiên TV hoặc verifier." },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(
      `${BASE}/api/v1/auth/tv-qr/session/${encodeURIComponent(code)}/status?verifier=${encodeURIComponent(verifier)}`,
      { cache: "no-store" },
    );
    const body = (await upstream.json().catch(() => null)) as {
      success?: boolean;
      message?: string;
      data?: {
        status?: "pending" | "approved" | "expired";
        auth?: { user: UpstreamTvUser; token: string };
      };
    } | null;

    if (!upstream.ok || !body?.data) {
      return NextResponse.json(
        { success: false, message: body?.message ?? "Không kiểm tra được trạng thái QR TV." },
        { status: upstream.status },
      );
    }

    const { status, auth } = body.data;
    if (status === "approved" && auth?.token && auth?.user) {
      const user = auth.user;
      const vipActive = Boolean(user.vipActive);
      const signed = await signViewerCookie({
        mode: "user",
        id: user.id,
        email: user.email,
        name: user.name,
        color: user.color,
        avatarUrl: user.avatarUrl ?? null,
        createdAt: Date.parse(user.createdAt) || Date.now(),
        backendToken: auth.token,
      });

      const response = NextResponse.json(
        {
          success: true,
          data: {
            status: "approved",
            user: {
              id: user.id,
              email: user.email,
              name: user.name,
              color: user.color,
              avatarUrl: user.avatarUrl ?? null,
              vipActive,
              tier: user.tier || (vipActive ? "vip" : "free"),
              vipExpiresAt: user.vipExpiresAt ?? null,
              vipThemeEnabled:
                typeof user.vipThemeEnabled === "boolean" ? user.vipThemeEnabled : true,
              vipBgUrl: user.vipBgUrl ?? null,
              communityRole: user.communityRole ?? "none",
              voiceBanExpiresAt: user.voiceBanExpiresAt ?? null,
              voiceBanReason: user.voiceBanReason ?? null,
            },
          },
        },
        { headers: { "cache-control": "no-store" } },
      );

      response.cookies.set(VIEWER_COOKIE_NAME, signed, {
        httpOnly: true,
        sameSite: "lax",
        secure: isHttpsRequest(request),
        path: "/",
        maxAge: VIEWER_SESSION_MAX_AGE_SEC,
      });
      return response;
    }

    return NextResponse.json(
      { success: true, data: { status: status ?? "pending" } },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { success: false, message: "Không kết nối được backend QR TV." },
      { status: 502 },
    );
  }
}

export async function POST(request: NextRequest) {
  let body: { action?: string; code?: string } = {};
  try {
    body = (await request.json()) as { action?: string; code?: string };
  } catch {
    body = {};
  }

  if (body.action === "create") {
    try {
      const upstream = await fetch(`${BASE}/api/v1/auth/tv-qr/session`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        cache: "no-store",
      });
      const json = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
      return NextResponse.json(json ?? { success: false }, {
        status: upstream.status,
        headers: { "cache-control": "no-store" },
      });
    } catch {
      return NextResponse.json(
        { success: false, message: "Không tạo được phiên QR TV." },
        { status: 502 },
      );
    }
  }

  if (body.action === "confirm") {
    const code = body.code?.trim() ?? "";
    if (!code) {
      return NextResponse.json(
        { success: false, message: "Thiếu mã ghép nối TV." },
        { status: 400 },
      );
    }
    const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
    if (!session || session.mode !== "user" || !session.backendToken) {
      return NextResponse.json(
        { success: false, code: "UNAUTHORIZED", message: "Bạn cần đăng nhập trên điện thoại trước." },
        { status: 401 },
      );
    }

    try {
      const upstream = await fetch(`${BASE}/api/v1/auth/tv-qr/confirm`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-viewer-token": session.backendToken,
        },
        body: JSON.stringify({ code }),
        cache: "no-store",
      });
      const json = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
      return NextResponse.json(json ?? { success: false }, {
        status: upstream.status,
        headers: { "cache-control": "no-store" },
      });
    } catch {
      return NextResponse.json(
        { success: false, message: "Không xác nhận được đăng nhập TV." },
        { status: 502 },
      );
    }
  }

  return NextResponse.json(
    { success: false, message: "Hành động không hợp lệ." },
    { status: 400 },
  );
}
