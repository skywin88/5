import { NextResponse, type NextRequest } from "next/server";

import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

function buildForwardHeaders(request: NextRequest, token?: string): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (token) headers["x-viewer-token"] = token;

  const forwarded = request.headers.get("x-forwarded-for");
  const address = forwarded ? forwarded.split(",")[0].trim() : request.headers.get("x-real-ip")?.trim();
  const agent = request.headers.get("user-agent");
  const country = request.headers.get("cf-ipcountry");

  if (address) headers["x-forwarded-for"] = address;
  if (agent) headers["user-agent"] = agent;
  if (country) headers["cf-ipcountry"] = country;
  return headers;
}

export async function GET() {
  // Danh sach canh bao doc qua /api/auth/pulse; endpoint GET nay chi giu tuong thich an toan.
  return NextResponse.json(
    { success: true, data: [] },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  const token = session?.mode === "user" ? session.backendToken : undefined;

  let body: { id?: unknown } = {};
  try {
    body = (await request.json()) as { id?: unknown };
  } catch {
    body = {};
  }

  const queryId = request.nextUrl.searchParams.get("id");
  const warningId =
    typeof body.id === "string" && body.id.trim()
      ? body.id.trim()
      : queryId && queryId.trim()
        ? queryId.trim()
        : "";

  if (!warningId) {
    return NextResponse.json(
      { success: false, code: "INVALID_ID", message: "Thiếu mã cảnh báo cần xác nhận." },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(
      `${BASE}/api/v1/auth/warnings/${encodeURIComponent(warningId)}/ack`,
      {
        method: "POST",
        cache: "no-store",
        headers: buildForwardHeaders(request, token),
        body: JSON.stringify({ id: warningId }),
      },
    );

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
