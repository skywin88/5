import { NextResponse, type NextRequest } from "next/server";

import { getAdStripConfigAsync, normalizeAdStripProfile } from "@/lib/ad-strip-config";
import {
  cleanM3u8Manifest,
  resolveManifestRelativeUrls,
  resolveSafePublicUrl,
} from "@/lib/m3u8-cleaner";
import { decodeOpaqueUrl, encodeExpiringOpaqueUrl } from "@/lib/opaque-url";
import { PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import { toInternalProvider, toPublicProvider } from "@/lib/provider-server-alias";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const GUEST_MAX_DURATION_SEC = 600;

const MAX_PROXY_DEPTH = 4;
const MAX_REDIRECT_HOPS = 3;
const MANIFEST_CACHE_TTL_MS = 45_000;
const MANIFEST_CACHE_MAX = 120;
const CONVERT_PROBE_TTL_MS = 300_000;

interface CachedManifestEntry {
  manifest: string;
  mode: string;
  strippedCount: number;
  cacheable: boolean;
  expiresAt: number;
}

interface InFlightManifestEntry {
  promise: Promise<CachedManifestEntry>;
  shared: boolean;
  activeCallers: number;
  abortController: AbortController;
}

const manifestCache = new Map<string, CachedManifestEntry>();
const inFlightManifests = new Map<string, InFlightManifestEntry>();
const convertProbeCache = new Map<string, { ok: boolean; expiresAt: number }>();

function setBoundedCache<T>(map: Map<string, T>, key: string, value: T, maxSize: number): void {
  if (map.has(key)) map.delete(key);
  while (map.size >= maxSize) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
  map.set(key, value);
}

/** Xac minh nhanh 1 segment goc khi bo /convertv* de tranh 404 giua chung lam dut luong. */
async function probeRestoredConvertSegment(sampleUrl: string): Promise<boolean> {
  const safe = await resolveSafePublicUrl(sampleUrl);
  if (!safe) return false;
  const dirKey = `${safe.origin}${safe.pathname.slice(0, safe.pathname.lastIndexOf("/") + 1)}`;
  const cached = convertProbeCache.get(dirKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.ok;
  }

  let ok = true;
  try {
    const res = await fetch(safe.toString(), {
      method: "HEAD",
      redirect: "manual",
      signal: AbortSignal.timeout(1200),
      headers: { "user-agent": "RapPhimWareHouse-StreamCleaner/1.0" },
    });
    if (res.status === 404 || res.status === 410) {
      ok = false;
    }
  } catch {
    ok = true;
  }

  setBoundedCache(convertProbeCache, dirKey, { ok, expiresAt: Date.now() + CONVERT_PROBE_TTL_MS }, 200);
  return ok;
}

const PROXY_SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "default-src 'none'; sandbox",
};

function buildChildProxyUrl(
  absUrl: string,
  source: string,
  profile: string,
  depth: number,
  useOpaqueToken: boolean,
): string {
  const params = new URLSearchParams();
  if (useOpaqueToken) {
    params.set("t", encodeExpiringOpaqueUrl(absUrl));
  } else {
    params.set("url", absUrl);
  }
  params.set(PROVIDER_PARAM, toPublicProvider(source || PUBLIC_DEFAULT_PROVIDER));
  params.set("depth", String(depth));
  if (profile && profile !== "auto" && !useOpaqueToken) {
    params.set("profile", profile);
  }
  return `/api/stream/clean-m3u8?${params.toString()}`;
}

function buildTvSegmentProxyUrl(absUrl: string): string {
  return `/api/stream/tv-segment?t=${encodeURIComponent(encodeExpiringOpaqueUrl(absUrl))}`;
}

async function fetchUpstreamManifest(
  initialUrl: URL,
  timeoutMs: number,
  maxBytes: number,
  isTv: boolean,
  upstreamSignal?: AbortSignal,
): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = initialUrl;
  const controller = new AbortController();
  const timeoutTimer = setTimeout(() => controller.abort(), timeoutMs);
  const onUpstreamAbort = () => controller.abort();
  if (upstreamSignal?.aborted) {
    clearTimeout(timeoutTimer);
    throw new Error("aborted");
  }
  upstreamSignal?.addEventListener("abort", onUpstreamAbort, { once: true });

  try {
    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const response = await fetch(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        cache: "no-store",
        signal: controller.signal,
        headers: {
          accept: "application/vnd.apple.mpegurl, application/x-mpegurl, text/plain, */*",
          "user-agent": "RapPhimWareHouse-StreamCleaner/1.0",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel().catch(() => {});
        if (!location) {
          throw new Error(`redirect_missing_location:${response.status}`);
        }
        const nextSafeUrl = await resolveSafePublicUrl(new URL(location, currentUrl).toString());
        if (!nextSafeUrl) {
          throw new Error("redirect_blocked_ssrf");
        }
        currentUrl = nextSafeUrl;
        continue;
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`upstream_http_${response.status}`);
      }

      const contentType = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
      if (isTv && (contentType.startsWith("video/") || contentType.startsWith("audio/"))) {
        await response.body?.cancel().catch(() => undefined);
        throw new Error("direct_media_stream");
      }

      const declaredLength = Number(response.headers.get("content-length") ?? "0");
      if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
        await response.body?.cancel().catch(() => {});
        throw new Error(`manifest_too_large_${declaredLength}`);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        const text = await response.text();
        return { text, finalUrl: currentUrl.toString() };
      }

      const chunks: Uint8Array[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > maxBytes) {
            await reader.cancel().catch(() => undefined);
            throw new Error(`manifest_exceeded_${maxBytes}_bytes`);
          }
          chunks.push(value);
        }
      }

      const combined = Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf-8");
      return { text: combined, finalUrl: currentUrl.toString() };
    }

    throw new Error("too_many_redirects");
  } finally {
    clearTimeout(timeoutTimer);
    upstreamSignal?.removeEventListener("abort", onUpstreamAbort);
  }
}

/**
 * Proxy HLS trung tam cho tat ca nguon (kkphim, nguonc, vsmov, homelab, custom M3U8, TV).
 * Xu ly Master Playlist de quy, loai bo khoi quang cao #EXT-X-DISCONTINUITY & chu ky QC,
 * kem fallback an toan + log ro nguon khi gap su co.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const rawSource = params.get(PROVIDER_PARAM) ?? params.get("source") ?? "unknown";
  const source = toInternalProvider(rawSource);
  const tokenParam = params.get("t")?.trim() ?? "";
  const urlParam = params.get("url")?.trim() ?? "";

  let rawUrl = urlParam;
  let hasValidToken = false;
  if (tokenParam) {
    const decoded = decodeOpaqueUrl(tokenParam);
    if (!decoded) {
      console.warn(`[stream-clean] source=${source} reason=invalid_token`);
      return new NextResponse("Token stream không hợp lệ.", { status: 400 });
    }
    rawUrl = decoded;
    hasValidToken = true;
  }

  // Chi tin source=tv khi kem token ma hoa hop le de chan khach lach gioi han xem thu qua ?source=tv&url=...
  const isTv = source === "tv" && hasValidToken;
  const configuredWebUrl = (
    process.env.PUBLIC_WEB_URL ??
    process.env.NEXT_PUBLIC_SITE_URL ??
    ""
  ).trim();
  const isLocalEnv =
    !configuredWebUrl ||
    /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(configuredWebUrl);
  const requestHost = (request.headers.get("host") ?? request.nextUrl.hostname ?? "").trim();
  const isLocalDirect =
    isLocalEnv &&
    !request.headers.get("cf-connecting-ip") &&
    !request.headers.get("cf-ray") &&
    /^(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(requestHost);
  const proxySegments = isTv || (isLocalDirect && source === "phimngan");

  const depthRaw = Number.parseInt(params.get("depth") ?? "0", 10);
  const depth = Number.isFinite(depthRaw) && depthRaw >= 0 ? depthRaw : 0;
  const profileParam = params.get("profile");

  const safeUrl = await resolveSafePublicUrl(rawUrl);
  if (!safeUrl) {
    console.warn(`[stream-clean] source=${source} reason=invalid_or_blocked_url`);
    return new NextResponse("URL stream không hợp lệ hoặc bị chặn.", { status: 400 });
  }

  if (depth > MAX_PROXY_DEPTH) {
    console.warn(`[stream-clean] source=${source} reason=max_depth_exceeded`);
    return new NextResponse("Vượt quá độ sâu playlist lồng nhau.", { status: 400 });
  }

  const config = await getAdStripConfigAsync();
  const effectiveProfile =
    isTv && !profileParam ? "none" : normalizeAdStripProfile(profileParam ?? config.profile);
  const viewerSession = !isTv
    ? await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value)
    : null;
  const isAuthenticatedUser = viewerSession?.mode === "user";
  const viewerTier = isTv ? "tv" : isAuthenticatedUser ? "user" : "guest";
  const maxDurationSeconds = !isTv && !isAuthenticatedUser ? GUEST_MAX_DURATION_SEC : undefined;
  const cacheKey = `${source}|${effectiveProfile}|${viewerTier}|${depth}|${proxySegments ? "p" : "d"}|${safeUrl.toString()}`;

  if (!isTv) {
    const cached = manifestCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return new NextResponse(cached.manifest, {
        status: 200,
        headers: {
          ...PROXY_SECURITY_HEADERS,
          "content-type": "application/vnd.apple.mpegurl; charset=utf-8",
          "cache-control": "private, no-store",
          vary: "Cookie",
          "x-stream-clean-mode": cached.mode,
          "x-stream-stripped-segments": String(cached.strippedCount),
          "x-stream-cache": "hit",
        },
      });
    }
  }

  const existingFlight = inFlightManifests.get(cacheKey);
  if (existingFlight) {
    existingFlight.shared = true;
    existingFlight.activeCallers += 1;
    const onCoalescedAbort = () => {
      existingFlight.activeCallers = Math.max(0, existingFlight.activeCallers - 1);
      if (existingFlight.activeCallers === 0) {
        existingFlight.abortController.abort();
      }
    };
    request.signal.addEventListener("abort", onCoalescedAbort, { once: true });
    try {
      const resolved = await existingFlight.promise;
      return new NextResponse(resolved.manifest, {
        status: 200,
        headers: {
          ...PROXY_SECURITY_HEADERS,
          "content-type": "application/vnd.apple.mpegurl; charset=utf-8",
          "cache-control": !isTv && resolved.cacheable ? "private, no-store" : "no-store",
          ...(!isTv ? { vary: "Cookie" } : {}),
          "x-stream-clean-mode": resolved.mode,
          "x-stream-stripped-segments": String(resolved.strippedCount),
          "x-stream-cache": "coalesced",
        },
      });
    } catch {
      return new NextResponse("Không tải được luồng phát từ máy chủ.", { status: 502 });
    } finally {
      request.signal.removeEventListener("abort", onCoalescedAbort);
    }
  }

  if (request.signal.aborted) {
    return new NextResponse(null, { status: 499 });
  }

  // Boc ma hoa moi sub-playlist .m3u8 va #EXT-X-KEY/#EXT-X-MAP de khong lo link goc,
  // giu cac doan .ts phim tai thang CDN tren production, va proxy doan phimngan tren localhost de tranh CORS R2.
  const proxyBuilder = (absUrl: string) =>
    buildChildProxyUrl(absUrl, source, effectiveProfile, depth + 1, true);
  const segmentProxyBuilder = proxySegments ? buildTvSegmentProxyUrl : undefined;
  const keyProxyBuilder = buildTvSegmentProxyUrl;

  const flightController = new AbortController();
  const flightEntry: InFlightManifestEntry = {
    promise: Promise.resolve({} as CachedManifestEntry),
    shared: false,
    activeCallers: 1,
    abortController: flightController,
  };

  // Chi huy request upstream khi singleflight chua chia se cho caller khac (hoac tat ca caller da huy).
  const onCreatorAbort = () => {
    flightEntry.activeCallers = Math.max(0, flightEntry.activeCallers - 1);
    if (!flightEntry.shared || flightEntry.activeCallers === 0) {
      flightController.abort();
    }
  };
  request.signal.addEventListener("abort", onCreatorAbort, { once: true });

  const work = (async (): Promise<CachedManifestEntry> => {
    const upstream = await fetchUpstreamManifest(
      safeUrl,
      config.timeoutMs,
      config.maxManifestBytes,
      isTv,
      flightController.signal,
    );
    const fetchedText = upstream.text;
    const finalUrl = upstream.finalUrl;

    if (!fetchedText.includes("#EXTM3U")) {
      throw new Error("non_m3u8_response");
    }

    try {
      let result = cleanM3u8Manifest(fetchedText, finalUrl, {
        config,
        profile: effectiveProfile,
        proxyBuilder,
        segmentProxyBuilder,
        keyProxyBuilder,
        maxDurationSeconds,
      });

      if (result.restoredConvertSampleUrl) {
        const cleanSegmentAlive = await probeRestoredConvertSegment(result.restoredConvertSampleUrl);
        if (!cleanSegmentAlive) {
          console.warn(
            `[stream-clean] source=${source} sample=${result.restoredConvertSampleUrl} reason=clean_convert_404_fallback`,
          );
          result = cleanM3u8Manifest(fetchedText, finalUrl, {
            config,
            profile: effectiveProfile,
            allowConvertStrip: false,
            proxyBuilder,
            segmentProxyBuilder,
            keyProxyBuilder,
            maxDurationSeconds,
          });
        }
      }

      if (result.fallbackReason) {
        console.warn(
          `[stream-clean] source=${source} url=${finalUrl} mode=${result.mode} reason=fallback:${result.fallbackReason}`,
        );
      }

      const entry: CachedManifestEntry = {
        manifest: result.manifest,
        mode: result.mode,
        strippedCount: result.strippedCount,
        cacheable: !isTv && !result.fallbackReason,
        expiresAt: Date.now() + MANIFEST_CACHE_TTL_MS,
      };
      if (entry.cacheable) {
        setBoundedCache(manifestCache, cacheKey, entry, MANIFEST_CACHE_MAX);
      }
      return entry;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      console.error(
        `[stream-clean] source=${source} url=${finalUrl} reason=filter_error_fallback:${reason}`,
      );
      const fallbackManifest =
        maxDurationSeconds && fetchedText.includes("#EXTINF:")
          ? cleanM3u8Manifest(fetchedText, finalUrl, {
              config,
              profile: "none",
              allowConvertStrip: false,
              proxyBuilder,
              segmentProxyBuilder,
              keyProxyBuilder,
              maxDurationSeconds,
            }).manifest
          : resolveManifestRelativeUrls(
              fetchedText,
              finalUrl,
              segmentProxyBuilder,
              proxyBuilder,
              keyProxyBuilder,
            );
      return {
        manifest: fallbackManifest,
        mode: "error-fallback",
        strippedCount: 0,
        cacheable: false,
        expiresAt: 0,
      };
    }
  })();

  flightEntry.promise = work;
  inFlightManifests.set(cacheKey, flightEntry);
  try {
    const resolved = await work;
    return new NextResponse(resolved.manifest, {
      status: 200,
      headers: {
        ...PROXY_SECURITY_HEADERS,
        "content-type": "application/vnd.apple.mpegurl; charset=utf-8",
        "cache-control": !isTv && resolved.cacheable ? "private, no-store" : "no-store",
        ...(!isTv ? { vary: "Cookie" } : {}),
        "x-stream-clean-mode": resolved.mode,
        "x-stream-stripped-segments": String(resolved.strippedCount),
        "x-stream-cache": isTv ? "bypass" : "miss",
      },
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    if (reason === "direct_media_stream") {
      console.warn(`[stream-clean] source=${source} reason=direct_media_stream`);
      return new NextResponse("Luồng phát là media trực tiếp, không phải danh sách phát M3U8.", {
        status: 415,
        headers: { "x-stream-kind": "direct-media", "cache-control": "no-store" },
      });
    }
    if (reason === "non_m3u8_response") {
      console.warn(`[stream-clean] source=${source} reason=non_m3u8_response`);
      return new NextResponse("Phản hồi từ máy chủ không phải danh sách phát M3U8.", { status: 502 });
    }
    console.error(`[stream-clean] source=${source} reason=fetch_failed:${reason}`);
    return new NextResponse("Không tải được luồng phát từ máy chủ.", { status: 502 });
  } finally {
    request.signal.removeEventListener("abort", onCreatorAbort);
    inFlightManifests.delete(cacheKey);
  }
}
