import { isIP } from "node:net";
import { NextResponse, type NextRequest } from "next/server";

import { isSafePublicStreamUrl, resolveSafePublicUrl } from "@/lib/m3u8-cleaner";
import { decodeOpaqueUrl } from "@/lib/opaque-url";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const AUDIO_CONNECT_TIMEOUT_MS = 15_000;
const MAX_REDIRECT_HOPS = 5;
const MAX_CACHE_ENTRIES = 500;
const CACHE_TTL_MS = 10 * 60 * 1000;
const NEGATIVE_DNS_TTL_MS = 15_000;
const AUDIO_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36";

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const resolvedCdnCache = new Map<string, CacheEntry<URL>>();
const safeHostCache = new Map<string, CacheEntry<boolean>>();

function getLru<T>(cache: Map<string, CacheEntry<T>>, key: string): T | null {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() >= hit.expiresAt) {
    cache.delete(key);
    return null;
  }
  // Dua muc vua dung xuong cuoi Map de duy tri thu tu LRU.
  cache.delete(key);
  cache.set(key, hit);
  return hit.value;
}

function setLru<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs = CACHE_TTL_MS,
): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  while (cache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

async function resolveSafePublicUrlCached(rawUrl: string): Promise<URL | null> {
  const parsed = isSafePublicStreamUrl(rawUrl);
  if (!parsed) return null;

  const bareHost = parsed.hostname.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (isIP(bareHost) !== 0) {
    return parsed;
  }

  const cachedSafe = getLru(safeHostCache, bareHost);
  if (cachedSafe !== null) {
    return cachedSafe ? parsed : null;
  }

  const resolved = await resolveSafePublicUrl(rawUrl);
  if (resolved) {
    setLru(safeHostCache, bareHost, true, CACHE_TTL_MS);
    return resolved;
  }
  setLru(safeHostCache, bareHost, false, NEGATIVE_DNS_TTL_MS);
  return null;
}

async function handleAudioStream(request: NextRequest): Promise<Response> {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (session?.mode !== "user") {
    return NextResponse.json(
      {
        success: false,
        code: "AUTH_REQUIRED",
        message: "Vui lòng đăng nhập tài khoản để nghe Audio & Sách nói.",
      },
      { status: 401, headers: { "cache-control": "no-store" } },
    );
  }

  const token = request.nextUrl.searchParams.get("t")?.trim() ?? "";
  const decodedUrl = decodeOpaqueUrl(token);
  if (!decodedUrl) {
    return new NextResponse("Token luồng Audio không hợp lệ.", { status: 400 });
  }

  const cachedFinalUrl = getLru(resolvedCdnCache, decodedUrl);
  let usedCachedTarget = false;
  let currentUrl: URL | null = null;

  if (cachedFinalUrl) {
    currentUrl = await resolveSafePublicUrlCached(cachedFinalUrl.toString());
    if (currentUrl) {
      usedCachedTarget = true;
    } else {
      resolvedCdnCache.delete(decodedUrl);
    }
  }

  if (!currentUrl) {
    currentUrl = await resolveSafePublicUrlCached(decodedUrl);
  }
  if (!currentUrl) {
    return new NextResponse("URL luồng Audio bị chặn hoặc không hợp lệ.", { status: 403 });
  }

  const rangeHeader = request.headers.get("range");
  const ifRangeHeader = request.headers.get("if-range");
  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), AUDIO_CONNECT_TIMEOUT_MS);

  const onClientAbort = () => controller.abort();
  if (request.signal.aborted) {
    clearTimeout(timeoutTimer);
    return new Response(null, { status: 499 });
  }
  request.signal.addEventListener("abort", onClientAbort, { once: true });

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const headers: Record<string, string> = {
        accept: "audio/*, */*;q=0.8",
        "user-agent": AUDIO_USER_AGENT,
      };
      if (rangeHeader) headers.range = rangeHeader;
      if (ifRangeHeader) headers["if-range"] = ifRangeHeader;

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
          if (usedCachedTarget) {
            resolvedCdnCache.delete(decodedUrl);
            const freshUrl = await resolveSafePublicUrlCached(decodedUrl);
            if (freshUrl) {
              currentUrl = freshUrl;
              usedCachedTarget = false;
              hop = -1;
              continue;
            }
          }
          clearTimeout(timeoutTimer);
          return new NextResponse("Chuyển hướng Audio thiếu đích đến.", { status: 502 });
        }
        const nextUrl = await resolveSafePublicUrlCached(new URL(location, currentUrl).toString());
        if (!nextUrl) {
          clearTimeout(timeoutTimer);
          return new NextResponse("Chuyển hướng Audio bị chặn.", { status: 403 });
        }
        currentUrl = nextUrl;
        continue;
      }

      if (!upstream.ok && upstream.status !== 206) {
        await upstream.body?.cancel().catch(() => {});
        if (usedCachedTarget) {
          resolvedCdnCache.delete(decodedUrl);
          const freshUrl = await resolveSafePublicUrlCached(decodedUrl);
          if (freshUrl) {
            currentUrl = freshUrl;
            usedCachedTarget = false;
            hop = -1;
            continue;
          }
        }
        clearTimeout(timeoutTimer);
        return new NextResponse("Không tải được luồng Audio.", { status: 502 });
      }

      // Chi ap timeout cho pha ket noi va doc header, khong cat luong audio dai.
      clearTimeout(timeoutTimer);
      setLru(resolvedCdnCache, decodedUrl, currentUrl, CACHE_TTL_MS);

      const responseHeaders = new Headers({
        "content-type": upstream.headers.get("content-type") ?? "audio/mpeg",
        "accept-ranges": upstream.headers.get("accept-ranges") ?? "bytes",
        "cache-control": "private, max-age=300",
        vary: "Range",
        "x-content-type-options": "nosniff",
      });
      const contentLength = upstream.headers.get("content-length");
      if (contentLength) responseHeaders.set("content-length", contentLength);
      const contentRange = upstream.headers.get("content-range");
      if (contentRange) responseHeaders.set("content-range", contentRange);

      return new Response(request.method === "HEAD" ? null : upstream.body, {
        status: upstream.status === 206 ? 206 : 200,
        headers: responseHeaders,
      });
    }

    clearTimeout(timeoutTimer);
    return new NextResponse("Quá nhiều lần chuyển hướng luồng Audio.", { status: 502 });
  } catch {
    clearTimeout(timeoutTimer);
    return new NextResponse("Không tải được luồng Audio.", { status: 502 });
  } finally {
    request.signal.removeEventListener("abort", onClientAbort);
  }
}

export async function GET(request: NextRequest): Promise<Response> {
  return handleAudioStream(request);
}

export async function HEAD(request: NextRequest): Promise<Response> {
  return handleAudioStream(request);
}
