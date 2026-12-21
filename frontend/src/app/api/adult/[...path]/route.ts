import { NextResponse, type NextRequest } from "next/server";

import { ADULT_GATE_COOKIE_NAME, verifyAdultGateCookie } from "@/lib/adult-gate";
import { INTERNAL_API_BASE, resolveClientAddress } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const ADULT_HEADERS = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
} as const;

async function forwardAdultRequest(request: NextRequest, path: string[], method: string) {
  if (!Array.isArray(path) || path.length === 0 || path.some((seg) => !seg || seg === "." || seg === "..")) {
    return NextResponse.json(
      { success: false, code: "INVALID_PATH", message: "Đường dẫn không hợp lệ." },
      { status: 400, headers: ADULT_HEADERS },
    );
  }

  const joinedPath = path.map(encodeURIComponent).join("/");
  const isSse =
    path[path.length - 1] === "events" ||
    (request.headers.get("accept") ?? "").toLowerCase().includes("text/event-stream");
  const target = `${INTERNAL_API_BASE}/api/v1/adult/${joinedPath}${request.nextUrl.search}`;

  const viewerSession = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  const isUser = Boolean(viewerSession && viewerSession.mode === "user" && viewerSession.backendToken);
  const gateCookie =
    isUser && viewerSession
      ? await verifyAdultGateCookie(request.cookies.get(ADULT_GATE_COOKIE_NAME)?.value, viewerSession.id)
      : null;

  const incomingType = request.headers.get("content-type") ?? "";
  const isMultipart = incomingType.toLowerCase().includes("multipart/form-data");

  const headers: Record<string, string> = {};
  if (isSse) {
    headers["accept"] = "text/event-stream";
  }
  if (isUser && viewerSession?.backendToken) {
    headers["x-viewer-token"] = viewerSession.backendToken;
  }
  if (gateCookie?.backendGateToken) {
    headers["x-adult-gate"] = gateCookie.backendGateToken;
  }

  const address = resolveClientAddress(request);
  const cfIp = request.headers.get("cf-connecting-ip")?.trim();
  const realIp = request.headers.get("x-real-ip")?.trim();
  const agent = request.headers.get("user-agent")?.trim();
  const country = request.headers.get("cf-ipcountry")?.trim();
  const range = request.headers.get("range")?.trim();

  if (address) headers["x-forwarded-for"] = address;
  if (cfIp) headers["cf-connecting-ip"] = cfIp;
  if (realIp) headers["x-real-ip"] = realIp;
  if (agent) headers["user-agent"] = agent;
  if (country) headers["cf-ipcountry"] = country;
  if (range) headers["range"] = range;

  let body: BodyInit | undefined;
  let useStreamDuplex = false;

  if (method !== "GET" && method !== "HEAD") {
    if (isMultipart) {
      headers["content-type"] = incomingType;
      if (request.body) {
        body = request.body;
        useStreamDuplex = true;
      } else {
        body = await request.arrayBuffer();
      }
    } else {
      const text = await request.text();
      if (text.length > 0) {
        body = text;
        headers["content-type"] = incomingType || "application/json";
      } else if (incomingType) {
        headers["content-type"] = incomingType;
      }
    }
  }

  try {
    const fetchInit: RequestInit & { duplex?: "half" } = {
      method,
      cache: "no-store",
      headers,
      body,
      signal: isSse ? request.signal : AbortSignal.timeout(isMultipart ? 240_000 : 30_000),
      ...(useStreamDuplex ? { duplex: "half" as const } : {}),
    };

    const upstream = await fetch(target, fetchInit);
    const upstreamType = upstream.headers.get("content-type") ?? "application/json; charset=utf-8";
    if (isSse && upstream.ok && upstreamType.toLowerCase().includes("text/event-stream")) {
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
          "x-robots-tag": "noindex, nofollow",
        },
      });
    }

    const responseHeaders: Record<string, string> = {
      "content-type": upstreamType,
      ...ADULT_HEADERS,
    };

    for (const headerName of ["content-disposition", "content-length", "content-range", "accept-ranges"]) {
      const val = upstream.headers.get(headerName);
      if (val) responseHeaders[headerName] = val;
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới API 18+." },
      { status: 502, headers: ADULT_HEADERS },
    );
  }
}

type Params = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: Params) {
  return forwardAdultRequest(request, (await params).path, "GET");
}

export async function POST(request: NextRequest, { params }: Params) {
  return forwardAdultRequest(request, (await params).path, "POST");
}

export async function PUT(request: NextRequest, { params }: Params) {
  return forwardAdultRequest(request, (await params).path, "PUT");
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return forwardAdultRequest(request, (await params).path, "PATCH");
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return forwardAdultRequest(request, (await params).path, "DELETE");
}
