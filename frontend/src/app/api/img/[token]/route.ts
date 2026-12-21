import { NextResponse, type NextRequest } from "next/server";

import { resolveSafePublicUrl } from "@/lib/m3u8-cleaner";
import { decodeOpaqueUrl } from "@/lib/opaque-url";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const IMAGE_TIMEOUT_MS = 8000;
const IMAGE_MAX_BYTES = 15 * 1024 * 1024;
const MAX_REDIRECT_HOPS = 3;

async function handleImageRequest(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  const { token } = await context.params;
  const decodedUrl = decodeOpaqueUrl(token);
  if (!decodedUrl) {
    return new NextResponse("Token ảnh không hợp lệ.", { status: 400 });
  }

  let currentUrl = await resolveSafePublicUrl(decodedUrl);
  if (!currentUrl) {
    return new NextResponse("URL ảnh bị chặn hoặc không hợp lệ.", { status: 403 });
  }

  const ifNoneMatch = request.headers.get("if-none-match");
  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), IMAGE_TIMEOUT_MS);
  const onClientAbort = () => controller.abort();
  if (request.signal.aborted) {
    clearTimeout(timeoutTimer);
    return new Response(null, { status: 499 });
  }
  request.signal.addEventListener("abort", onClientAbort, { once: true });

  const cleanup = () => {
    clearTimeout(timeoutTimer);
    request.signal.removeEventListener("abort", onClientAbort);
  };

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const upstreamHeaders: Record<string, string> = {
        accept: "image/*,*/*",
        "user-agent": "RapPhimWareHouse-ImageProxy/1.0",
      };
      if (ifNoneMatch) {
        upstreamHeaders["if-none-match"] = ifNoneMatch;
      }

      const response = await fetch(currentUrl.toString(), {
        method: request.method === "HEAD" ? "HEAD" : "GET",
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
        headers: upstreamHeaders,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        if (!location) {
          cleanup();
          return new NextResponse("Chuyển hướng ảnh thiếu đích đến.", { status: 502 });
        }
        const nextUrl = await resolveSafePublicUrl(new URL(location, currentUrl).toString());
        if (!nextUrl) {
          cleanup();
          return new NextResponse("Chuyển hướng ảnh bị chặn.", { status: 403 });
        }
        currentUrl = nextUrl;
        continue;
      }

      if (response.status === 304) {
        cleanup();
        await response.body?.cancel().catch(() => {});
        const headers304 = new Headers({
          "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
          "x-content-type-options": "nosniff",
        });
        const etag = response.headers.get("etag");
        if (etag) headers304.set("etag", etag);
        return new Response(null, { status: 304, headers: headers304 });
      }

      if (!response.ok) {
        cleanup();
        await response.body?.cancel().catch(() => {});
        return new NextResponse("Không tải được ảnh từ máy chủ nguồn.", { status: 502 });
      }

      const rawContentType = response.headers.get("content-type") ?? "";
      const mimeType = rawContentType.split(";")[0].trim().toLowerCase();
      if (!mimeType.startsWith("image/")) {
        cleanup();
        await response.body?.cancel().catch(() => {});
        return new NextResponse("Tài nguyên nguồn không phải hình ảnh hợp lệ.", { status: 415 });
      }

      const declaredLength = Number(response.headers.get("content-length") ?? "0");
      if (Number.isFinite(declaredLength) && declaredLength > IMAGE_MAX_BYTES) {
        cleanup();
        await response.body?.cancel().catch(() => {});
        return new NextResponse("Kích thước ảnh vượt quá giới hạn cho phép.", { status: 413 });
      }

      const headers = new Headers({
        "content-type": rawContentType,
        "x-content-type-options": "nosniff",
        "cache-control": "public, max-age=3600, stale-while-revalidate=86400",
      });
      if (mimeType.includes("svg")) {
        headers.set("content-security-policy", "default-src 'none'; sandbox");
      }
      const etag = response.headers.get("etag");
      if (etag) {
        headers.set("etag", etag);
      }

      if (request.method === "HEAD") {
        cleanup();
        await response.body?.cancel().catch(() => {});
        if (declaredLength > 0 && Number.isFinite(declaredLength)) {
          headers.set("content-length", String(declaredLength));
        }
        return new Response(null, { status: 200, headers });
      }

      const reader = response.body?.getReader();
      if (!reader) {
        cleanup();
        return new Response(null, { status: 200, headers });
      }

      if (declaredLength > 0 && Number.isFinite(declaredLength)) {
        headers.set("content-length", String(declaredLength));
      }

      // Stream truc tiep qua ReadableStream de tranh giu tron buffer anh trong RAM.
      let totalBytes = 0;
      const stream = new ReadableStream<Uint8Array>({
        async pull(streamController) {
          try {
            const { done, value } = await reader.read();
            if (done) {
              cleanup();
              streamController.close();
              return;
            }
            if (value) {
              totalBytes += value.byteLength;
              if (totalBytes > IMAGE_MAX_BYTES) {
                cleanup();
                await reader.cancel().catch(() => {});
                streamController.error(new Error("IMAGE_TOO_LARGE"));
                return;
              }
              streamController.enqueue(value);
            }
          } catch (err) {
            cleanup();
            await reader.cancel().catch(() => {});
            streamController.error(err);
          }
        },
        async cancel() {
          cleanup();
          await reader.cancel().catch(() => {});
        },
      });

      return new Response(stream, { status: 200, headers });
    }

    cleanup();
    return new NextResponse("Quá nhiều lần chuyển hướng ảnh.", { status: 502 });
  } catch {
    cleanup();
    return new NextResponse("Không tải được ảnh từ máy chủ nguồn.", { status: 502 });
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  return handleImageRequest(request, context);
}

export async function HEAD(
  request: NextRequest,
  context: { params: Promise<{ token: string }> },
): Promise<Response> {
  return handleImageRequest(request, context);
}
