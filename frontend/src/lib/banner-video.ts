type BannerVideoKind =
  | "mp4"
  | "hls"
  | "bunny_embed"
  | "cloudflare_stream"
  | "youtube"
  | "vimeo"
  | "dailymotion"
  | "gdrive_embed"
  | "embed_iframe";

export interface BannerVideoSource {
  kind: BannerVideoKind;
  src: string;
  embedUrl: string;
  videoId?: string;
  originalUrl: string;
}

/** Ty le video mobile do admin cau hinh cho tung slide ("auto" = tu do). */
export type MobileVideoAspect = "auto" | "9:16" | "4:5" | "16:9";
/** Ty le khung hinh thuc te sau khi giai quyet: "fill" = phu kin khung, khong biet ti le. */
export type ResolvedMobileAspect = "9:16" | "4:5" | "16:9" | "fill";

const MOBILE_VIDEO_ASPECTS: readonly MobileVideoAspect[] = ["auto", "9:16", "4:5", "16:9"];

/** Gia tri khong hop le -> "auto". */
export function normalizeMobileVideoAspect(raw: unknown): MobileVideoAspect {
  return MOBILE_VIDEO_ASPECTS.find((v) => v === raw) ?? "auto";
}

const YOUTUBE_ID_REGEX = /^[a-zA-Z0-9_-]{6,20}$/;
const HLS_URL_REGEX = /\.m3u8(?:$|\?|#)/i;

function isControlCharFree(value: string): boolean {
  return !/[\u0000-\u001f\u007f]/.test(value);
}

/** Trich xuat YouTube Video ID tu watch, youtu.be, shorts, live, embed. */
function extractYouTubeVideoId(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "youtu.be") {
    const seg = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return YOUTUBE_ID_REGEX.test(seg) ? seg : null;
  }

  if (
    host === "youtube.com" ||
    host === "m.youtube.com" ||
    host === "music.youtube.com" ||
    host === "youtube-nocookie.com"
  ) {
    const vParam = url.searchParams.get("v")?.trim() ?? "";
    if (YOUTUBE_ID_REGEX.test(vParam)) return vParam;

    const parts = url.pathname.split("/").filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live" || parts[0] === "v") &&
      YOUTUBE_ID_REGEX.test(parts[1])
    ) {
      return parts[1];
    }
  }
  return null;
}

function normalizeBunnyEmbedUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase();
  if (!host.endsWith(".mediadelivery.net") && host !== "mediadelivery.net") {
    return null;
  }
  const normalized = new URL(url.toString());
  if (normalized.pathname.startsWith("/play/")) {
    normalized.pathname = `/embed/${normalized.pathname.slice("/play/".length)}`;
  }
  if (!normalized.pathname.startsWith("/embed/")) {
    return null;
  }
  normalized.searchParams.set("autoplay", "true");
  normalized.searchParams.set("loop", "true");
  normalized.searchParams.set("muted", "true");
  normalized.searchParams.set("preload", "true");
  normalized.searchParams.set("responsive", "true");
  return normalized.href;
}

const DIRECT_VIDEO_EXT_RE = /\.(?:mp4|webm|mov|ogg|ogv|m4v|mkv)(?:$|\?|#)/i;
const VIMEO_ID_RE = /^[0-9]{5,14}$/;
const DM_ID_RE = /^[a-zA-Z0-9]{5,14}$/;
const GDRIVE_ID_RE = /^[a-zA-Z0-9_-]{12,64}$/;
const STREAMABLE_ID_RE = /^[a-zA-Z0-9]{4,16}$/;

function normalizeVimeoEmbedUrl(url: URL): { embedUrl: string; videoId: string } | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "vimeo.com" && host !== "player.vimeo.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const id = host === "player.vimeo.com" && parts[0] === "video" ? parts[1] : parts[0];
  if (!id || !VIMEO_ID_RE.test(id)) return null;
  return {
    videoId: id,
    embedUrl: `https://player.vimeo.com/video/${id}?autoplay=1&muted=1&loop=1&background=1&autopause=0`,
  };
}

function normalizeDailymotionEmbedUrl(url: URL): { embedUrl: string; videoId: string } | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | undefined;
  if (host === "dai.ly") {
    id = parts[0];
  } else if (host === "dailymotion.com" || host === "geo.dailymotion.com") {
    if (parts[0] === "video") id = parts[1];
    else if (parts[0] === "embed" && parts[1] === "video") id = parts[2];
  }
  if (!id) return null;
  const cleanId = id.split("_")[0] ?? "";
  if (!DM_ID_RE.test(cleanId)) return null;
  return {
    videoId: cleanId,
    embedUrl: `https://www.dailymotion.com/embed/video/${cleanId}?autoplay=1&mute=1&controls=0&queue-enable=false`,
  };
}

function normalizeGDriveEmbedUrl(url: URL): { embedUrl: string; videoId: string } | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "drive.google.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const dIdx = parts.indexOf("d");
  const candidate = dIdx >= 0 ? parts[dIdx + 1] : url.searchParams.get("id") ?? "";
  if (!candidate || !GDRIVE_ID_RE.test(candidate)) return null;
  return {
    videoId: candidate,
    embedUrl: `https://drive.google.com/file/d/${candidate}/preview`,
  };
}

const CF_STREAM_ID_RE = /^[a-zA-Z0-9._-]{8,512}$/;

function normalizeCloudflareStreamUrl(
  url: URL,
): { kind: "hls" | "mp4" | "cloudflare_stream"; src: string; embedUrl: string; videoId?: string } | null {
  const host = url.hostname.toLowerCase();
  const isCfStreamHost =
    host === "iframe.videodelivery.net" ||
    host === "watch.cloudflarestream.com" ||
    host === "videodelivery.net" ||
    host.endsWith(".cloudflarestream.com");
  if (!isCfStreamHost) return null;

  if (HLS_URL_REGEX.test(url.pathname) || HLS_URL_REGEX.test(url.href)) {
    return {
      kind: "hls",
      src: url.href,
      embedUrl: url.href,
    };
  }
  if (DIRECT_VIDEO_EXT_RE.test(url.pathname)) {
    return {
      kind: "mp4",
      src: url.href,
      embedUrl: url.href,
    };
  }

  const parts = url.pathname.split("/").filter(Boolean);
  const id = parts[0] ?? "";
  if (!id || !CF_STREAM_ID_RE.test(id)) return null;

  const baseEmbed = host.endsWith(".cloudflarestream.com") && host !== "watch.cloudflarestream.com"
    ? `https://${host}/${id}/iframe`
    : `https://iframe.videodelivery.net/${id}`;
  const out = new URL(baseEmbed);
  url.searchParams.forEach((value, key) => {
    out.searchParams.set(key, value);
  });
  out.searchParams.set("autoplay", "true");
  out.searchParams.set("muted", "true");
  out.searchParams.set("loop", "true");
  out.searchParams.set("preload", "true");
  return {
    kind: "cloudflare_stream",
    src: url.href,
    embedUrl: out.href,
    videoId: id,
  };
}

function normalizeStreamableEmbedUrl(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "streamable.com") return null;
  const parts = url.pathname.split("/").filter(Boolean);
  const id = parts[0] === "e" || parts[0] === "o" ? parts[1] : parts[0];
  if (!id || !STREAMABLE_ID_RE.test(id)) return null;
  return `https://streamable.com/e/${id}?autoplay=1&muted=1&loop=1`;
}

/**
 * Chon ty le khung Hero Mobile: uu tien cau hinh admin; "auto" suy ra tu nguon video
 * (YouTube Shorts -> 9:16, embed khac -> 16:9, mp4/hls -> do kich thuoc thuc te neu da biet).
 */
export function resolveMobileVideoAspect(opts: {
  configured: MobileVideoAspect | undefined;
  source: BannerVideoSource | null;
  detected?: { width: number; height: number } | null;
}): ResolvedMobileAspect {
  const { configured, source, detected } = opts;
  if (configured && configured !== "auto") return configured;
  if (!source) return "fill";
  if (source.kind === "youtube") {
    return /\/shorts\//i.test(source.originalUrl) ? "9:16" : "16:9";
  }
  if (source.kind !== "mp4" && source.kind !== "hls") return "16:9";
  if (!detected || detected.width <= 0 || detected.height <= 0) return "fill";
  const ratio = detected.width / detected.height;
  if (ratio <= 0.75) return "9:16";
  if (ratio <= 1.1) return "4:5";
  return "16:9";
}

/**
 * Bo phan giai nguon Video Hero Banner thong nhat:
 * ho tro File Upload / MP4 / WebM, HLS (.m3u8), Bunny Stream, YouTube,
 * Vimeo, Dailymotion, Google Drive, Streamable va URL iframe nhung (iframe:/embed:).
 */
export function resolveBannerVideo(rawUrl: string | null | undefined): BannerVideoSource | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed || !isControlCharFree(trimmed)) return null;

  const lower = trimmed.toLowerCase();
  if (lower.startsWith("iframe:") || lower.startsWith("embed:")) {
    const target = trimmed.replace(/^(?:iframe|embed):/i, "").trim();
    try {
      const embedParsed = new URL(target);
      if (embedParsed.protocol === "http:" || embedParsed.protocol === "https:") {
        return {
          kind: "embed_iframe",
          src: embedParsed.href,
          embedUrl: embedParsed.href,
          originalUrl: trimmed,
        };
      }
    } catch {
      return null;
    }
    return null;
  }

  // Duong dan tuong doi noi bo (vd: /api/media/asset-xxx.mp4)
  if (trimmed.startsWith("/")) {
    if (trimmed.startsWith("//") || trimmed.startsWith("/\\")) return null;
    try {
      const parsed = new URL(trimmed, "https://local.invalid");
      if (parsed.origin !== "https://local.invalid") return null;
      const safePath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      return {
        kind: HLS_URL_REGEX.test(parsed.pathname) ? "hls" : "mp4",
        src: safePath,
        embedUrl: safePath,
        originalUrl: trimmed,
      };
    } catch {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return null;
  }

  const ytId = extractYouTubeVideoId(parsed);
  if (ytId) {
    const embedUrl =
      `https://www.youtube.com/embed/${ytId}` +
      `?autoplay=1&mute=1&controls=0&disablekb=1&fs=0&iv_load_policy=3` +
      `&loop=1&playlist=${ytId}&playsinline=1&rel=0&modestbranding=1&enablejsapi=1`;
    return {
      kind: "youtube",
      src: parsed.href,
      embedUrl,
      videoId: ytId,
      originalUrl: trimmed,
    };
  }

  const bunnyEmbed = normalizeBunnyEmbedUrl(parsed);
  if (bunnyEmbed) {
    return {
      kind: "bunny_embed",
      src: parsed.href,
      embedUrl: bunnyEmbed,
      originalUrl: trimmed,
    };
  }

  const cfStream = normalizeCloudflareStreamUrl(parsed);
  if (cfStream) {
    return {
      kind: cfStream.kind,
      src: cfStream.src,
      embedUrl: cfStream.embedUrl,
      ...(cfStream.videoId ? { videoId: cfStream.videoId } : {}),
      originalUrl: trimmed,
    };
  }

  const vimeo = normalizeVimeoEmbedUrl(parsed);
  if (vimeo) {
    return {
      kind: "vimeo",
      src: parsed.href,
      embedUrl: vimeo.embedUrl,
      videoId: vimeo.videoId,
      originalUrl: trimmed,
    };
  }

  const dailymotion = normalizeDailymotionEmbedUrl(parsed);
  if (dailymotion) {
    return {
      kind: "dailymotion",
      src: parsed.href,
      embedUrl: dailymotion.embedUrl,
      videoId: dailymotion.videoId,
      originalUrl: trimmed,
    };
  }

  const gdrive = normalizeGDriveEmbedUrl(parsed);
  if (gdrive) {
    return {
      kind: "gdrive_embed",
      src: parsed.href,
      embedUrl: gdrive.embedUrl,
      videoId: gdrive.videoId,
      originalUrl: trimmed,
    };
  }

  const streamable = normalizeStreamableEmbedUrl(parsed);
  if (streamable) {
    return {
      kind: "embed_iframe",
      src: parsed.href,
      embedUrl: streamable,
      originalUrl: trimmed,
    };
  }

  if (HLS_URL_REGEX.test(parsed.pathname) || HLS_URL_REGEX.test(parsed.href)) {
    return {
      kind: "hls",
      src: parsed.href,
      embedUrl: parsed.href,
      originalUrl: trimmed,
    };
  }

  if (
    !DIRECT_VIDEO_EXT_RE.test(parsed.pathname) &&
    /\/(?:embed|e|preview)(?:\/|$)/i.test(parsed.pathname)
  ) {
    return {
      kind: "embed_iframe",
      src: parsed.href,
      embedUrl: parsed.href,
      originalUrl: trimmed,
    };
  }

  return {
    kind: "mp4",
    src: parsed.href,
    embedUrl: parsed.href,
    originalUrl: trimmed,
  };
}

const DYNAMIC_RESOLVE_TIMEOUT_MS = 4000;
const DYNAMIC_VIDEO_CACHE = new Map<string, BannerVideoSource>();

/** Kiem tra URL co can tham do dong hay khong (HTTP/HTTPS hoac API khong ro duoi .mp4/.m3u8). */
export function needsDynamicBannerVideoResolution(source: BannerVideoSource | null): boolean {
  if (!source || source.kind !== "mp4") return false;
  if (source.src.startsWith("/api/media/")) return false;
  try {
    const parsed = new URL(source.src, "https://local.invalid");
    if (DIRECT_VIDEO_EXT_RE.test(parsed.pathname) || HLS_URL_REGEX.test(parsed.pathname)) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractUrlFromDynamicJson(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const candidates: Array<Record<string, unknown>> = [payload as Record<string, unknown>];
  const nestedData = (payload as Record<string, unknown>).data;
  if (nestedData && typeof nestedData === "object") {
    candidates.push(nestedData as Record<string, unknown>);
  }
  const nestedResult = (payload as Record<string, unknown>).result;
  if (nestedResult && typeof nestedResult === "object") {
    candidates.push(nestedResult as Record<string, unknown>);
  }
  for (const obj of candidates) {
    for (const key of ["m3u8", "videoUrl", "url", "src"] as const) {
      const value = obj[key];
      if (typeof value === "string" && value.trim()) {
        return value.trim();
      }
    }
  }
  return null;
}

/**
 * Tham do bat dong bo cho URL Cloudflare Worker / API endpoint / R2 custom domain khong ro dinh dang:
 * ho tro JSON { url | m3u8 | src | videoUrl }, redirect toi .m3u8/.mp4, hoac Content-Type HLS/video/HTML.
 */
export async function resolveDynamicBannerVideo(
  rawUrl: string | null | undefined,
  signal?: AbortSignal,
): Promise<BannerVideoSource | null> {
  const initial = resolveBannerVideo(rawUrl);
  if (!initial || !needsDynamicBannerVideoResolution(initial)) {
    return initial;
  }

  const cached = DYNAMIC_VIDEO_CACHE.get(initial.src);
  if (cached) {
    return { ...cached, originalUrl: initial.originalUrl };
  }

  const controller = new AbortController();
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) return initial;
    signal.addEventListener("abort", onAbort, { once: true });
  }
  const timeoutId = globalThis.setTimeout(() => controller.abort(), DYNAMIC_RESOLVE_TIMEOUT_MS);

  const rememberAndReturn = (resolved: BannerVideoSource): BannerVideoSource => {
    if (DYNAMIC_VIDEO_CACHE.size >= 50) {
      const firstKey = DYNAMIC_VIDEO_CACHE.keys().next().value;
      if (firstKey) DYNAMIC_VIDEO_CACHE.delete(firstKey);
    }
    DYNAMIC_VIDEO_CACHE.set(initial.src, resolved);
    return { ...resolved, originalUrl: initial.originalUrl };
  };

  try {
    const isSameOrigin = initial.src.startsWith("/");
    const res = await fetch(initial.src, {
      method: "GET",
      credentials: isSameOrigin ? "same-origin" : "omit",
      signal: controller.signal,
    });
    if (!res.ok) {
      void res.body?.cancel();
      return initial;
    }

    const finalUrl = res.url || initial.src;
    const contentType = (res.headers.get("content-type") ?? "").toLowerCase();
    let finalPath = finalUrl;
    try {
      finalPath = new URL(finalUrl, "https://local.invalid").pathname;
    } catch {
      // Giu nguyen finalPath.
    }

    if (contentType.includes("mpegurl") || HLS_URL_REGEX.test(finalPath) || HLS_URL_REGEX.test(finalUrl)) {
      void res.body?.cancel();
      return rememberAndReturn({
        kind: "hls",
        src: finalUrl,
        embedUrl: finalUrl,
        originalUrl: initial.originalUrl,
      });
    }

    if (contentType.startsWith("video/") || contentType.startsWith("audio/") || DIRECT_VIDEO_EXT_RE.test(finalPath)) {
      void res.body?.cancel();
      return rememberAndReturn({
        kind: "mp4",
        src: finalUrl,
        embedUrl: finalUrl,
        originalUrl: initial.originalUrl,
      });
    }

    if (contentType.includes("text/html")) {
      void res.body?.cancel();
      return rememberAndReturn({
        kind: "embed_iframe",
        src: finalUrl,
        embedUrl: finalUrl,
        originalUrl: initial.originalUrl,
      });
    }

    if (contentType.includes("application/json") || contentType.includes("text/plain") || !contentType) {
      const text = (await res.text()).slice(0, 65_536).trim();
      if (text.startsWith("#EXTM3U")) {
        return rememberAndReturn({
          kind: "hls",
          src: finalUrl,
          embedUrl: finalUrl,
          originalUrl: initial.originalUrl,
        });
      }
      try {
        const json = JSON.parse(text) as unknown;
        const candidateUrl = extractUrlFromDynamicJson(json);
        if (candidateUrl) {
          const resolved = resolveBannerVideo(candidateUrl);
          if (resolved) {
            return rememberAndReturn(resolved);
          }
        }
      } catch {
        // Khong phai JSON hop le -> giu fallback initial.
      }
    } else {
      void res.body?.cancel();
    }
  } catch {
    // Loi mang, CORS hoac timeout -> fallback ve phan giai tinh ban dau.
  } finally {
    globalThis.clearTimeout(timeoutId);
    signal?.removeEventListener("abort", onAbort);
  }

  return initial;
}
