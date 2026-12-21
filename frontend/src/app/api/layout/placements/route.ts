import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const sp = new URLSearchParams(request.nextUrl.searchParams);
  sp.delete("vip");
  const qs = sp.toString();
  const target = `${BASE}/api/v1/layout/placements${qs ? `?${qs}` : ""}`;
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  const headers: Record<string, string> = {};
  if (session?.mode === "user" && session.backendToken) {
    headers["x-viewer-token"] = session.backendToken;
  }
  const forwardedFor =
    request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip");
  if (forwardedFor) {
    headers["x-forwarded-for"] = forwardedFor;
  }
  const cfCountry = request.headers.get("cf-ipcountry");
  if (cfCountry) {
    headers["cf-ipcountry"] = cfCountry;
  }

  try {
    const res = await fetch(target, { cache: "no-store", headers });
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskPublicPayload(parsed), {
        status: res.status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store, no-cache, must-revalidate",
        },
      });
    } catch {
      return new NextResponse(rawText, {
        status: res.status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store, no-cache, must-revalidate",
        },
      });
    }
  } catch {
    return NextResponse.json(
      { success: true, data: { enabled: false, placements: [], configVersion: 0 } },
      { status: 200, headers: { "cache-control": "no-store" } },
    );
  }
}
