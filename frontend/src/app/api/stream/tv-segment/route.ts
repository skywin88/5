import { NextResponse, type NextRequest } from "next/server";

import { resolveSafePublicUrl } from "@/lib/m3u8-cleaner";
import { decodeOpaqueUrl } from "@/lib/opaque-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SEGMENT_CONNECT_TIMEOUT_MS = 12_000;
const MAX_REDIRECT_HOPS = 3;

async function handleSegmentRequest(request: NextRequest): Promise<Response> {
  const token = request.nextUrl.searchParams.get("t")?.trim() ?? "";
  const decodedUrl = decodeOpaqueUrl(token);
  if (!decodedUrl) {
    return new NextResponse("Token luồng phát không hợp lệ.", { status: 400 });
  }

  let currentUrl = await resolveSafePublicUrl(decodedUrl);
  if (!currentUrl) {
    return new NextResponse("URL luồng phát bị chặn hoặc không hợp lệ.", { status: 403 });
  }

  const rangeHeader = request.headers.get("range");
  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), SEGMENT_CONNECT_TIMEOUT_MS);

  const onClientAbort = () => controller.abort();
  if (request.signal.aborted) {
    clearTimeout(timeoutTimer);
    return new Response(null, { status: 499 });
  }
  request.signal.addEventListener("abort", onClientAbort, { once: true });

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const headers: Record<string, string> = {
        accept: "*/*",
        "user-agent": "RapPhimWareHouse-StreamCleaner/1.0",
      };
      if (rangeHeader) {
        headers.range = rangeHeader;
      }

      const upstream = await fetch(currentUrl.toString(), {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
        headers,
      });

      if (upstream.status >= 300 && upstream.status < 400) {
        const location = upstream.headers.get("location");
        await upstream.body?.cancel().catch(() => {});
        if (!location) {
          clearTimeout(timeoutTimer);
          return new NextResponse("Chuyển hướng luồng phát thiếu đích đến.", { status: 502 });
        }
        const nextUrl = await resolveSafePublicUrl(new URL(location, currentUrl).toString());
        if (!nextUrl) {
          clearTimeout(timeoutTimer);
          return new NextResponse("Chuyển hướng luồng phát bị chặn.", { status: 403 });
        }
        currentUrl = nextUrl;
        continue;
      }

      // Chi ap timeout cho pha ket noi + doc header, tranh cat luong video live dai.
      clearTimeout(timeoutTimer);

      if (!upstream.ok && upstream.status !== 206) {
        return new NextResponse("Không tải được phân đoạn luồng phát.", { status: 502 });
      }

      const responseHeaders = new Headers({
        "content-type": upstream.headers.get("content-type") ?? "application/octet-stream",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      });
      const contentLength = upstream.headers.get("content-length");
      if (contentLength) responseHeaders.set("content-length", contentLength);
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) responseHeaders.set("content-range", contentRange);
      const acceptRanges = upstream.headers.get("accept-ranges");
      if (acceptRanges) responseHeaders.set("accept-ranges", acceptRanges);

      return new Response(request.method === "HEAD" ? null : upstream.body, {
        status: upstream.status === 206 ? 206 : 200,
        headers: responseHeaders,
      });
    }

    clearTimeout(timeoutTimer);
    return new NextResponse("Quá nhiều lần chuyển hướng luồng phát.", { status: 502 });
  } catch {
    clearTimeout(timeoutTimer);
    return new NextResponse("Không tải được phân đoạn luồng phát.", { status: 502 });
  } finally {
    request.signal.removeEventListener("abort", onClientAbort);
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleSegmentRequest(request);
}

export async function HEAD(request: NextRequest): Promise<Response> {
  return handleSegmentRequest(request);
}
