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

async function forwardSupport(
  request: NextRequest,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  const token = session?.mode === "user" ? session.backendToken : undefined;
  const qs = request.nextUrl.searchParams.toString();
  const target = `${BASE}/api/v1/auth/support${qs ? `?${qs}` : ""}`;

  let body: string | undefined;
  if (method !== "GET" && method !== "DELETE") {
    try {
      const raw = await request.text();
      body = raw && raw.trim().length > 0 ? raw : "{}";
    } catch {
      body = "{}";
    }
  }

  try {
    const upstream = await fetch(target, {
      method,
      cache: "no-store",
      headers: buildForwardHeaders(request, token),
      body,
    });
    return new NextResponse(await upstream.text(), {
      status: upstream.status,
      headers: {
        "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ hỗ trợ." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function GET(request: NextRequest) {
  return forwardSupport(request, "GET");
}

export async function POST(request: NextRequest) {
  return forwardSupport(request, "POST");
}

export async function PUT(request: NextRequest) {
  return forwardSupport(request, "PUT");
}

export async function PATCH(request: NextRequest) {
  return forwardSupport(request, "PATCH");
}

export async function DELETE(request: NextRequest) {
  return forwardSupport(request, "DELETE");
}
