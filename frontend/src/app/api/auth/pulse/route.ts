import { NextResponse, type NextRequest } from "next/server";

import { isHttpsRequest, resolveClientAddress } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

interface PulseResponseShape {
  code?: string;
  data?: {
    forcedLogout?: boolean;
    banned?: boolean;
    ipBlocked?: boolean;
    vipActive?: boolean;
    vip?: boolean;
    vipThemeEnabled?: boolean;
  };
  forcedLogout?: boolean;
  banned?: boolean;
  ipBlocked?: boolean;
  vipActive?: boolean;
  vip?: boolean;
  vipThemeEnabled?: boolean;
}

export async function POST(request: NextRequest) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (session?.mode === "user" && session.backendToken) {
    headers["x-viewer-token"] = session.backendToken;
  }
  const address = resolveClientAddress(request);
  const cfConnectingIp = request.headers.get("cf-connecting-ip")?.trim();
  const xRealIp = request.headers.get("x-real-ip")?.trim();
  const agent = request.headers.get("user-agent")?.trim();
  const country = request.headers.get("cf-ipcountry")?.trim();
  const referer = request.headers.get("referer")?.trim();
  if (cfConnectingIp) headers["cf-connecting-ip"] = cfConnectingIp;
  if (address) headers["x-forwarded-for"] = address;
  if (xRealIp) headers["x-real-ip"] = xRealIp;
  else if (cfConnectingIp) headers["x-real-ip"] = cfConnectingIp;
  if (agent) headers["user-agent"] = agent;
  if (country) headers["cf-ipcountry"] = country;
  if (referer) headers["referer"] = referer;

  let bodyText = "{}";
  try {
    const raw = await request.text();
    if (raw && raw.trim().length > 0) bodyText = raw;
  } catch {
    bodyText = "{}";
  }

  try {
    const upstream = await fetch(`${BASE}/api/v1/auth/pulse`, {
      method: "POST",
      cache: "no-store",
      headers,
      body: bodyText,
    });

    const rawResponse = await upstream.text();
    let parsed: PulseResponseShape | null = null;

    try {
      parsed = JSON.parse(rawResponse) as PulseResponseShape;
    } catch {
      parsed = null;
    }

    const payload = parsed?.data ?? parsed;
    const isBanOrBlockCode =
      parsed?.code === "IP_BLOCKED" ||
      parsed?.code === "ACCOUNT_BANNED" ||
      upstream.status === 403 ||
      Boolean(payload?.banned) ||
      Boolean(payload?.ipBlocked);
    // Giu nguyen cookie phien HMAC khi bi ban/chan IP de nguoi dung van mo duoc hoi thoai Ho tro (/api/auth/support).
    const shouldClearCookie =
      upstream.status === 401 || (Boolean(payload?.forcedLogout) && !isBanOrBlockCode);

    const response = new NextResponse(rawResponse, {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store, no-cache, must-revalidate",
      },
    });

    const secure = isHttpsRequest(request);
    if (shouldClearCookie) {
      response.cookies.set(VIEWER_COOKIE_NAME, "", {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
        maxAge: 0,
      });
    }

    return response;
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
