import { NextResponse, type NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";
const MEDIA_CONNECT_TIMEOUT_MS = 15_000;

const PASSTHROUGH_HEADERS = [
  "content-type",
  "content-length",
  "content-range",
  "accept-ranges",
  "cache-control",
  "content-security-policy",
  "x-content-type-options",
  "etag",
  "last-modified",
] as const;

/**
 * Proxy tep media (video MP4/WebM, anh banner/logo/poster) tu backend /api/v1/media/{file}.
 * Chuyen tiep header Range de ho tro tua/stream video 206 Partial Content va giu nguyen
 * cac header cache/content cua upstream.
 */
async function proxyMedia(
  request: NextRequest,
  { params }: { params: Promise<{ file: string[] }> },
  method: "GET" | "HEAD",
) {
  const { file } = await params;
  if (!Array.isArray(file) || file.length === 0) {
    return new NextResponse(method === "HEAD" ? null : "Thiếu đường dẫn tệp media.", { status: 400 });
  }

  for (const segment of file) {
    if (!segment || segment === "." || segment === ".." || segment.includes("\\")) {
      return new NextResponse(method === "HEAD" ? null : "Đường dẫn tệp không hợp lệ.", { status: 400 });
    }
  }

  const encodedPath = file.map((segment) => encodeURIComponent(segment)).join("/");
  const target = `${BASE}/api/v1/media/${encodedPath}${request.nextUrl.search}`;

  const upstreamHeaders: Record<string, string> = {};
  const range = request.headers.get("range");
  if (range) upstreamHeaders["range"] = range;
  const ifRange = request.headers.get("if-range");
  if (ifRange) upstreamHeaders["if-range"] = ifRange;
  const ifNoneMatch = request.headers.get("if-none-match");
  if (ifNoneMatch) upstreamHeaders["if-none-match"] = ifNoneMatch;
  const ifModifiedSince = request.headers.get("if-modified-since");
  if (ifModifiedSince) upstreamHeaders["if-modified-since"] = ifModifiedSince;

  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), MEDIA_CONNECT_TIMEOUT_MS);
  const onClientAbort = () => controller.abort();
  if (request.signal.aborted) {
    clearTimeout(timeoutTimer);
    return new NextResponse(null, { status: 499 });
  }
  request.signal.addEventListener("abort", onClientAbort, { once: true });

  try {
    const upstream = await fetch(target, {
      method,
      cache: "no-store",
      signal: controller.signal,
      headers: upstreamHeaders,
    });
    // Chi ap timeout cho pha ket noi + doc header, tranh cat luong video dai.
    clearTimeout(timeoutTimer);

    const headers = new Headers();
    for (const key of PASSTHROUGH_HEADERS) {
      const value = upstream.headers.get(key);
      if (value) headers.set(key, value);
    }
    if (!headers.has("content-type") && upstream.status !== 304) {
      headers.set("content-type", "application/octet-stream");
    }
    if (!headers.has("accept-ranges") && upstream.status !== 304) {
      headers.set("accept-ranges", "bytes");
    }
    if (!headers.has("cache-control")) {
      headers.set("cache-control", "public, max-age=2592000");
    }
    if (!headers.has("x-content-type-options")) {
      headers.set("x-content-type-options", "nosniff");
    }
    const ct = (headers.get("content-type") ?? "").toLowerCase();
    if (ct.includes("svg") && !headers.has("content-security-policy")) {
      headers.set("content-security-policy", "default-src 'none'; sandbox");
    }

    const skipBody = method === "HEAD" || upstream.status === 304;
    if (skipBody) {
      request.signal.removeEventListener("abort", onClientAbort);
      await upstream.body?.cancel().catch(() => {});
    }

    return new NextResponse(skipBody ? null : upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch {
    clearTimeout(timeoutTimer);
    request.signal.removeEventListener("abort", onClientAbort);
    return new NextResponse(method === "HEAD" ? null : "Không tải được tệp media từ máy chủ.", {
      status: 502,
    });
  }
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ file: string[] }> },
) {
  return proxyMedia(request, context, "GET");
}

export async function HEAD(
  request: NextRequest,
  context: { params: Promise<{ file: string[] }> },
) {
  return proxyMedia(request, context, "HEAD");
}
