import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { PROVIDER_PARAM } from "@/lib/provider-alias";
import { toInternalProvider } from "@/lib/provider-server-alias";
import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";

/**
 * Proxy cung goc cho cac API cong dong (/api/v1/community/*):
 * binh luan, danh gia sao, bao cao loi tap phim va binh chon cong dong.
 */
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path: string[] }> };

function buildUpstreamSearch(request: NextRequest): string {
  const sp = new URLSearchParams(request.nextUrl.searchParams);
  const rawSv = sp.get(PROVIDER_PARAM) ?? sp.get("provider");
  if (sp.has(PROVIDER_PARAM) || sp.has("provider")) {
    sp.delete(PROVIDER_PARAM);
    if (rawSv && rawSv.trim()) {
      sp.set("provider", toInternalProvider(rawSv));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : "";
}

function normalizeOutgoingBody(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.provider === "string" && obj.provider.trim()) {
        return JSON.stringify({ ...obj, provider: toInternalProvider(obj.provider) });
      }
    }
  } catch {
    // Giu nguyen neu khong phai JSON object.
  }
  return raw;
}

async function forwardCommunity(
  request: NextRequest,
  path: string[],
  method: "GET" | "POST" | "PATCH" | "DELETE",
) {
  if (!path || path.length === 0 || path.some((seg) => !seg || seg === "." || seg === "..")) {
    return NextResponse.json(
      {
        success: false,
        status: 400,
        code: "INVALID_PATH",
        message: "Đường dẫn API cộng đồng không hợp lệ.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const encodedPath = path.map(encodeURIComponent).join("/");
  const target = `${INTERNAL_API_BASE}/api/v1/community/${encodedPath}${buildUpstreamSearch(request)}`;

  let body: string | undefined;
  if (method !== "GET") {
    try {
      const raw = await request.text();
      body = raw.length > 0 ? normalizeOutgoingBody(raw) : undefined;
    } catch {
      body = undefined;
    }
  }

  try {
    const headers = await buildViewerForwardHeaders(request, {
      Accept: "application/json",
      ...(method === "POST" || method === "PATCH" || body
        ? { "content-type": "application/json" }
        : {}),
    });

    const upstream = await fetch(target, {
      method,
      cache: "no-store",
      headers,
      body,
    });

    const rawText = await upstream.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskPublicPayload(parsed), {
        status: upstream.status,
        headers: { "cache-control": "no-store" },
      });
    } catch {
      return new NextResponse(rawText, {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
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
        message: "Không kết nối được tới máy chủ cộng đồng.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}

export async function GET(request: NextRequest, { params }: RouteContext) {
  return forwardCommunity(request, (await params).path, "GET");
}

export async function POST(request: NextRequest, { params }: RouteContext) {
  return forwardCommunity(request, (await params).path, "POST");
}

export async function PATCH(request: NextRequest, { params }: RouteContext) {
  return forwardCommunity(request, (await params).path, "PATCH");
}

export async function DELETE(request: NextRequest, { params }: RouteContext) {
  return forwardCommunity(request, (await params).path, "DELETE");
}
