import { PROVIDER_PARAM, PUBLIC_UNKNOWN_PROVIDER } from "./provider-alias";
import type { Episode, EpisodeServer } from "./types";

const CLEAN_M3U8_ROUTE = "/api/stream/clean-m3u8";
const TV_SEGMENT_ROUTE = "/api/stream/tv-segment";
const DIRECT_VIDEO_FILE_RE = /\.(?:mp4|webm|mov|m4v)(?:$|[?#&])/i;

interface PlayableStream {
  /** Duong phat cuoi cung dua vao Player (moi .m3u8 deu qua proxy loc quang cao). */
  streamUrl: string | null;
  /** URL .m3u8 goc da chuan hoa truoc proxy (dung de doi chieu/fallback an toan). */
  rawStreamUrl: string | null;
  sourceKind: "hls" | "file";
  embedUrl: string | null;
  extractedFromEmbed: boolean;
}

function sanitizeHttpUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function sanitizeStreamOrProxyUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/api/stream/")) {
    return trimmed;
  }
  return sanitizeHttpUrl(trimmed);
}

/** Tao URL du phong phat truc tiep qua /api/stream/tv-segment tu proxy /api/stream/clean-m3u8?t=... */
export function buildTvSegmentFallbackUrl(streamUrl?: string | null): string | null {
  if (!streamUrl || !streamUrl.startsWith(`${CLEAN_M3U8_ROUTE}?`)) return null;
  try {
    const token = new URL(streamUrl, "http://local").searchParams.get("t");
    return token ? `${TV_SEGMENT_ROUTE}?t=${encodeURIComponent(token)}` : null;
  } catch {
    return null;
  }
}

/**
 * Boc tach link .m3u8 goc tu cac wrapper embed (VD: player.phimapi.com/player/?url=...).
 * Thu giai ma toi da 3 lop query param truoc khi ket luan la link iframe thuan.
 */
function extractM3u8FromEmbedUrl(input?: string | null): string | null {
  const safe = sanitizeHttpUrl(input);
  if (!safe) return null;

  if (safe.includes("?") || safe.includes("&")) {
    const match = safe.match(/[?&](?:url|link|source|file|m3u8)=([^&#]+)/i);
    if (match?.[1]) {
      let candidate = match[1].trim();
      for (let i = 0; i < 3; i++) {
        if (!candidate.includes("%")) break;
        try {
          const decoded = decodeURIComponent(candidate).trim();
          if (decoded === candidate) break;
          candidate = decoded;
        } catch {
          break;
        }
      }
      if (/\.m3u8(?:$|[?#&])/i.test(candidate)) {
        return sanitizeHttpUrl(candidate);
      }
    }
  }

  if (/\.m3u8(?:$|[?#&])/i.test(safe) && !/\/player\/?|\/embed\/?/i.test(safe)) {
    return safe;
  }
  return null;
}

function isHlsStreamUrl(url?: string | null): boolean {
  if (!url) return false;
  if (url.startsWith(CLEAN_M3U8_ROUTE)) return true;
  if (url.startsWith(TV_SEGMENT_ROUTE)) return false;
  return /\.m3u8(?:$|[?#&])/i.test(url);
}

/** Chuyen moi URL .m3u8 qua dung mot proxy trung tam /api/stream/clean-m3u8. */
export function cleanM3u8ProxyUrl(rawM3u8Url: string, sourceProvider?: string | null): string {
  const trimmed = rawM3u8Url.trim();
  if (!trimmed) return trimmed;
  if (trimmed.startsWith(`${CLEAN_M3U8_ROUTE}?`)) return trimmed;

  const source = (sourceProvider ?? PUBLIC_UNKNOWN_PROVIDER).trim().toLowerCase() || PUBLIC_UNKNOWN_PROVIDER;
  const params = new URLSearchParams({
    url: trimmed,
    [PROVIDER_PARAM]: source,
  });
  return `${CLEAN_M3U8_ROUTE}?${params.toString()}`;
}

/**
 * Ham chuan hoa stream DUY NHAT ap dung cho tat ca nguon (kkphim, homelab, cms,
 * nguon tuy chinh tu Admin va kenh TV). Moi luong HLS deu di qua /api/stream/clean-m3u8.
 */
export function resolvePlayableStream(
  episode: Pick<Episode, "linkM3u8" | "linkEmbed" | "linkDirect"> | null | undefined,
  sourceProvider?: string | null,
): PlayableStream {
  if (!episode) {
    return {
      streamUrl: null,
      rawStreamUrl: null,
      sourceKind: "hls",
      embedUrl: null,
      extractedFromEmbed: false,
    };
  }

  const embedUrl = sanitizeHttpUrl(episode.linkEmbed);
  const explicitM3u8 = sanitizeStreamOrProxyUrl(episode.linkM3u8);
  if (explicitM3u8 && explicitM3u8.startsWith(TV_SEGMENT_ROUTE)) {
    return {
      streamUrl: explicitM3u8,
      rawStreamUrl: explicitM3u8,
      sourceKind: "file",
      embedUrl,
      extractedFromEmbed: false,
    };
  }
  const extractedFromExplicit = explicitM3u8 ? extractM3u8FromEmbedUrl(explicitM3u8) : null;
  if (!extractedFromExplicit && explicitM3u8 && DIRECT_VIDEO_FILE_RE.test(explicitM3u8)) {
    return {
      streamUrl: explicitM3u8,
      rawStreamUrl: explicitM3u8,
      sourceKind: "file",
      embedUrl,
      extractedFromEmbed: false,
    };
  }
  const extractedM3u8 = !explicitM3u8 ? extractM3u8FromEmbedUrl(embedUrl) : null;
  const rawM3u8 = explicitM3u8
    ? (extractedFromExplicit ?? explicitM3u8)
    : extractedM3u8;

  if (rawM3u8) {
    return {
      streamUrl: cleanM3u8ProxyUrl(rawM3u8, sourceProvider),
      rawStreamUrl: rawM3u8,
      sourceKind: "hls",
      embedUrl,
      extractedFromEmbed: Boolean(extractedM3u8),
    };
  }

  const directUrl = sanitizeStreamOrProxyUrl(episode.linkDirect);
  if (directUrl) {
    if (isHlsStreamUrl(directUrl)) {
      return {
        streamUrl: cleanM3u8ProxyUrl(directUrl, sourceProvider),
        rawStreamUrl: directUrl,
        sourceKind: "hls",
        embedUrl,
        extractedFromEmbed: false,
      };
    }
    return {
      streamUrl: directUrl,
      rawStreamUrl: directUrl,
      sourceKind: "file",
      embedUrl,
      extractedFromEmbed: false,
    };
  }

  return {
    streamUrl: null,
    rawStreamUrl: null,
    sourceKind: "hls",
    embedUrl,
    extractedFromEmbed: false,
  };
}

/** Uu tien chon server co M3U8/stream sach truc tiep truoc, bo qua server embed ban. */
export function pickPreferredServerIndex(servers: EpisodeServer[], sourceProvider?: string | null): number {
  if (servers.length === 0) return 0;
  const hlsOrDirectIdx = servers.findIndex((server) =>
    server.episodes.some((ep) => resolvePlayableStream(ep, sourceProvider).streamUrl !== null),
  );
  return hlsOrDirectIdx >= 0 ? hlsOrDirectIdx : 0;
}

/** Kiem tra server co it nhat mot tap phat duoc qua luong sach quang cao. */
export function hasCleanPlayableEpisode(server: EpisodeServer, sourceProvider?: string | null): boolean {
  return server.episodes.some(
    (ep) => resolvePlayableStream(ep, sourceProvider).streamUrl !== null,
  );
}
