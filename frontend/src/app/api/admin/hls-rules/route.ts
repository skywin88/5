import { NextResponse, type NextRequest } from "next/server";

import { resetAdStripConfigCache } from "@/lib/ad-strip-config";
import { ADMIN_COOKIE_NAME, verifyAdminCookie } from "@/lib/admin-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getBackendBase(): string {
  return (
    process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080"
  );
}

function clientAddress(request: NextRequest): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || null;
  return request.headers.get("x-real-ip")?.trim() || null;
}

function cleanHeaderToken(raw: string | null): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || trimmed === "cookie-session") return null;
  return trimmed;
}

/**
 * Chuyen tiep cau hinh rule loc HLS sang endpoint quan tri cua backend,
 * khong ghi file cau hinh xuong o dia container web.
 */
async function forward(request: NextRequest, method: "GET" | "PUT") {
  const target = `${getBackendBase()}/api/v1/admin/v2/streaming/hls-rules${request.nextUrl.search}`;
  const cookieSession = await verifyAdminCookie(request.cookies.get(ADMIN_COOKIE_NAME)?.value);
  const explicitToken = cleanHeaderToken(request.headers.get("x-admin-token"));
  const explicitSession = cleanHeaderToken(request.headers.get("x-admin-session"));
  const token = explicitToken ?? cookieSession?.backendToken ?? null;
  const sessionToken = cookieSession?.backendSession ?? explicitSession ?? null;

  if (!token && !sessionToken) {
    return NextResponse.json(
      { success: false, status: 401, code: "UNAUTHORIZED", message: "Chưa đăng nhập quản trị." },
      { status: 401 },
    );
  }

  const address = clientAddress(request);
  const agent = request.headers.get("user-agent");

  let body: BodyInit | undefined;
  if (method === "PUT") {
    const text = await request.text();
    body = text.length > 0 ? text : undefined;
  }

  try {
    const response = await fetch(target, {
      method,
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        ...(token ? { "x-admin-token": token } : {}),
        ...(sessionToken ? { "x-admin-session": sessionToken } : {}),
        ...(address ? { "x-forwarded-for": address } : {}),
        ...(agent ? { "user-agent": agent } : {}),
      },
      body,
    });

    if (method === "PUT" && response.ok) {
      resetAdStripConfigCache();
    }

    const responseType = response.headers.get("content-type") ?? "application/json; charset=utf-8";
    return new NextResponse(
      response.status === 204 || response.status === 304 ? null : response.body,
      {
        status: response.status,
        headers: {
          "content-type": responseType,
          "cache-control": "no-store",
        },
      },
    );
  } catch {
    return NextResponse.json(
      { success: false, status: 502, code: "UPSTREAM_ERROR", message: "Không kết nối được tới API." },
      { status: 502 },
    );
  }
}

export async function GET(request: NextRequest) {
  return forward(request, "GET");
}

export async function PUT(request: NextRequest) {
  return forward(request, "PUT");
}
