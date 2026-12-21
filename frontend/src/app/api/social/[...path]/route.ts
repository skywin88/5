import { NextResponse, type NextRequest } from "next/server";

import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

const NO_STORE_HEADERS = {
  "cache-control": "no-store",
} as const;

async function forwardSocialRequest(request: NextRequest, path: string[], method: string) {
  if (
    !Array.isArray(path) ||
    path.length === 0 ||
    path.some((seg) => !seg || seg === "." || seg === "..")
  ) {
    return NextResponse.json(
      { success: false, code: "INVALID_PATH", message: "Đường dẫn không hợp lệ." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const viewerSession = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (!viewerSession || viewerSession.mode !== "user" || !viewerSession.backendToken) {
    return NextResponse.json(
      {
        success: false,
        code: "UNAUTHORIZED",
        message: "Vui lòng đăng nhập tài khoản thành viên để sử dụng tính năng xã hội.",
      },
      { status: 401, headers: NO_STORE_HEADERS },
    );
  }

  const joined = path.map(encodeURIComponent).join("/");
  const isSsePath = joined === "events" || (request.headers.get("accept") ?? "").includes("text/event-stream");
  const target = `${INTERNAL_API_BASE}/api/v1/social/${joined}${request.nextUrl.search}`;

  const incomingType = request.headers.get("content-type") ?? "";
  const isMultipart = incomingType.toLowerCase().includes("multipart/form-data");
  const headers = await buildViewerForwardHeaders(
    request,
    isSsePath ? { Accept: "text/event-stream" } : {},
  );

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
      signal: isSsePath ? request.signal : AbortSignal.timeout(30_000),
      ...(useStreamDuplex ? { duplex: "half" as const } : {}),
    };

    const upstream = await fetch(target, fetchInit);
    const upstreamType = upstream.headers.get("content-type") ?? "";
    const streamingSse = isSsePath && upstream.ok && upstreamType.includes("text/event-stream");

    if (streamingSse) {
      return new NextResponse(upstream.body, {
        status: 200,
        headers: {
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
          "x-accel-buffering": "no",
        },
      });
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers: {
        "content-type": upstreamType || "application/json; charset=utf-8",
        ...NO_STORE_HEADERS,
      },
    });
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới dịch vụ xã hội." },
      { status: 502, headers: NO_STORE_HEADERS },
    );
  }
}

type Params = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: Params) {
  return forwardSocialRequest(request, (await params).path, "GET");
}

export async function POST(request: NextRequest, { params }: Params) {
  return forwardSocialRequest(request, (await params).path, "POST");
}

export async function PUT(request: NextRequest, { params }: Params) {
  return forwardSocialRequest(request, (await params).path, "PUT");
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return forwardSocialRequest(request, (await params).path, "PATCH");
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return forwardSocialRequest(request, (await params).path, "DELETE");
}
