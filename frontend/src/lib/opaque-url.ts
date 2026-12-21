import { createHmac, timingSafeEqual } from "node:crypto";

import { PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER } from "./provider-alias";
import {
  sanitizePublicNoticeText,
  stripExternalServerBrand,
  toPublicCompositeKey,
  toPublicPrefixedId,
  toPublicProvider,
} from "./provider-server-alias";

const DEFAULT_OPAQUE_SECRET = "rapphim-opaque-default-key-v1";
const SIGNATURE_LENGTH = 16;
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const EXPIRING_PAYLOAD_RE = /^(\d+)\|(https?:\/\/.+)$/i;
const DEFAULT_STREAM_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const CLEAN_M3U8_PREFIX = "/api/stream/clean-m3u8";
const WRAPPER_EMBED_M3U8_RE = /[?&](?:url|link|source|file|m3u8)=([^&#]+)/i;

const IMAGE_FIELD_KEYS = new Set([
  "posterUrl",
  "poster_url",
  "thumbUrl",
  "thumb_url",
  "logoUrl",
  "desktopMediaUrl",
  "mobileMediaUrl",
  "titleLogoUrl",
  "desktopThumb",
  "mobileThumb",
  "logo",
  "avatarUrl",
  "ogImage",
  "defaultOgImage",
  "mediaUrl",
  "imageUrl",
  "backdropUrl",
  "profileUrl",
  "customPoster",
  "customTitleLogo",
  "faviconUrl",
  "tmdbLogoUrl",
  "coverUrl",
  "bannerUrl",
]);

const globalForOpaque = globalThis as unknown as { __rapphimOpaqueWarned?: boolean };

function getOpaqueSecret(): string {
  const explicit = process.env.OPAQUE_URL_SECRET?.trim();
  if (explicit) {
    return explicit;
  }

  const baseSecret =
    process.env.VIEWER_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.ADMIN_COOKIE_SECRET?.trim() ||
    "";
  if (baseSecret) {
    return createHmac("sha256", baseSecret).update("opaque-url-v1").digest("base64url");
  }

  if (process.env.NODE_ENV === "production" && !globalForOpaque.__rapphimOpaqueWarned) {
    globalForOpaque.__rapphimOpaqueWarned = true;
    console.warn(
      "[opaque-url] Thieu OPAQUE_URL_SECRET trong production; dang dung khoa mac dinh.",
    );
  }
  return DEFAULT_OPAQUE_SECRET;
}

function signPayload(payload: string): string {
  return createHmac("sha256", getOpaqueSecret())
    .update(payload)
    .digest("base64url")
    .slice(0, SIGNATURE_LENGTH);
}

/** Ma hoa URL ngoai thanh token co chu ky HMAC-SHA256 ngan gon, an toan tren URL. */
export function encodeOpaqueUrl(rawUrl: string): string {
  const payload = Buffer.from(rawUrl, "utf8").toString("base64url");
  const signature = signPayload(payload);
  return `${payload}.${signature}`;
}

/** Ma hoa URL kem han su dung (expMs) cho link stream ngan han. */
export function encodeExpiringOpaqueUrl(
  rawUrl: string,
  ttlMs = DEFAULT_STREAM_TOKEN_TTL_MS,
): string {
  const expMs = Date.now() + Math.max(60_000, ttlMs);
  return encodeOpaqueUrl(`${expMs}|${rawUrl}`);
}

/** Giai ma va xac thuc token bang so sanh constant-time; chi cho phep HTTP/HTTPS va kiem tra han neu co. */
export function decodeOpaqueUrl(token: string): string | null {
  if (typeof token !== "string") return null;
  const trimmed = token.trim();
  const dotIndex = trimmed.indexOf(".");
  if (dotIndex <= 0 || trimmed.indexOf(".", dotIndex + 1) !== -1) {
    return null;
  }

  const payload = trimmed.slice(0, dotIndex);
  const sig = trimmed.slice(dotIndex + 1);
  if (
    sig.length !== SIGNATURE_LENGTH ||
    !BASE64URL_RE.test(payload) ||
    !BASE64URL_RE.test(sig)
  ) {
    return null;
  }

  const expectedSig = signPayload(payload);
  const sigBuf = Buffer.from(sig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const decoded = Buffer.from(payload, "base64url").toString("utf8");
    let targetUrl = decoded;
    const expMatch = decoded.match(EXPIRING_PAYLOAD_RE);
    if (expMatch) {
      const expMs = Number(expMatch[1]);
      if (!Number.isFinite(expMs) || Date.now() > expMs) {
        return null;
      }
      targetUrl = expMatch[2];
    }
    const parsed = new URL(targetUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    return targetUrl;
  } catch {
    return null;
  }
}

/**
 * Go bo lop boc /api/img/<token> de lay lai URL nguon goc truoc khi luu tru ben vung
 * (tranh dong bang chu ky HMAC tam thoi vao DB/snapshot). Khong dung thay decodeOpaqueUrl o route proxy.
 */
export function unwrapOpaqueImageUrl(raw?: string | null): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/api/img/")) return raw;

  const token = trimmed.slice("/api/img/".length).split(/[?#]/, 1)[0];
  const dotIndex = token.indexOf(".");
  const payload = dotIndex > 0 ? token.slice(0, dotIndex) : token;
  if (!payload || !BASE64URL_RE.test(payload)) {
    return raw;
  }

  try {
    const decoded = Buffer.from(payload, "base64url").toString("utf8");
    const expMatch = decoded.match(EXPIRING_PAYLOAD_RE);
    const candidate = expMatch ? expMatch[2] : decoded;
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return raw;
    }
    return parsed.toString();
  } catch {
    return raw;
  }
}

/** Boc URL anh ngoai thanh /api/img/<token>; giu nguyen duong dan noi bo, data/blob hoac rong. */
export function maskExternalImageUrl(raw?: string | null): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return null;

  const trimmed = raw.trim();
  if (!trimmed) return raw;

  if (
    (trimmed.startsWith("/") && !trimmed.startsWith("//")) ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("blob:")
  ) {
    return raw;
  }

  const candidate = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return raw;
    }
    return `/api/img/${encodeOpaqueUrl(parsed.toString())}`;
  } catch {
    return raw;
  }
}

function unwrapEmbeddedM3u8Url(raw: string): string | null {
  const m = raw.match(WRAPPER_EMBED_M3U8_RE);
  if (!m?.[1]) return null;
  let candidate = m[1].trim();
  for (let i = 0; i < 3; i++) {
    if (!candidate.includes("%")) break;
    try {
      const next = decodeURIComponent(candidate).trim();
      if (next === candidate) break;
      candidate = next;
    } catch {
      break;
    }
  }
  if (/\.m3u8(?:$|[?#&])/i.test(candidate)) {
    return candidate.startsWith("//") ? `https:${candidate}` : candidate;
  }
  return null;
}

/** Boc URL luong phat ngoai thanh /api/stream/clean-m3u8?t=<token>&sv=... */
export function maskExternalStreamUrl(
  raw?: string | null,
  source = "tv",
  ttlMs = DEFAULT_STREAM_TOKEN_TTL_MS,
): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return null;

  const trimmed = raw.trim();
  if (!trimmed) return raw;
  if (trimmed.startsWith("/api/stream/")) return raw;

  const extracted = unwrapEmbeddedM3u8Url(trimmed);
  const candidate = extracted ?? (trimmed.startsWith("//") ? `https:${trimmed}` : trimmed);
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return raw;
    }
    const token = encodeExpiringOpaqueUrl(parsed.toString(), ttlMs);
    const publicSource = toPublicProvider(source.trim().toLowerCase() || "tv");
    return `${CLEAN_M3U8_PREFIX}?t=${encodeURIComponent(token)}&${PROVIDER_PARAM}=${encodeURIComponent(publicSource)}`;
  } catch {
    return raw;
  }
}

/** Boc URL segment/file phat truc tiep qua /api/stream/tv-segment?t=<token>. */
export function maskTvSegmentUrl(raw: string, ttlMs = DEFAULT_STREAM_TOKEN_TTL_MS): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.startsWith("/api/stream/")) return raw;
  const candidate = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return raw;
    }
    return `/api/stream/tv-segment?t=${encodeURIComponent(encodeExpiringOpaqueUrl(parsed.toString(), ttlMs))}`;
  } catch {
    return raw;
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function maskMovieLogosMap(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const publicKey = toPublicCompositeKey(k);
    out[publicKey] = typeof v === "string" ? (maskExternalImageUrl(v) ?? v) : v;
  }
  return out;
}

function maskMovieOverridesMap(
  value: Record<string, unknown>,
  inheritedSource: string,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) {
    const publicKey = toPublicCompositeKey(k);
    out[publicKey] = v && typeof v === "object" ? maskPublicPayload(v, inheritedSource) : v;
  }
  return out;
}

/**
 * De quy thuan khiet boc toan bo truong anh ngoai (/api/img/<token>),
 * ma bi danh nguon sang meophim.com*, va URL luong HLS sang /api/stream/clean-m3u8?t=...&sv=...
 * Khong dung ham nay cho /api/admin/*.
 */
export function maskPublicPayload<T>(data: T, inheritedSource = PUBLIC_DEFAULT_PROVIDER): T {
  if (data === null || data === undefined || typeof data !== "object") {
    return data;
  }

  if (Array.isArray(data)) {
    return data.map((item) => maskPublicPayload(item, inheritedSource)) as unknown as T;
  }

  if (!isPlainObject(data)) {
    return data;
  }

  const nextSource =
    typeof data.provider === "string" && data.provider.trim()
      ? data.provider.trim().toLowerCase()
      : inheritedSource;

  const cloned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" && IMAGE_FIELD_KEYS.has(key)) {
      cloned[key] = maskExternalImageUrl(value);
    } else if (
      (key === "provider" || key === "watchProvider" || key === "defaultBrowseProvider") &&
      typeof value === "string"
    ) {
      cloned[key] = toPublicProvider(value);
    } else if (key === "key" && typeof value === "string") {
      cloned[key] = toPublicCompositeKey(value);
    } else if (key === "id" && typeof value === "string") {
      cloned[key] = toPublicPrefixedId(value);
    } else if (key === "playerNoticeText" && typeof value === "string") {
      cloned[key] = sanitizePublicNoticeText(value);
    } else if (key === "serverNodes" && Array.isArray(value)) {
      cloned[key] = value.map((node) => {
        if (!isPlainObject(node)) return maskPublicPayload(node, nextSource);
        const maskedNode = maskPublicPayload(node, nextSource) as Record<string, unknown>;
        if (typeof maskedNode.code === "string") {
          maskedNode.code = toPublicProvider(maskedNode.code);
        }
        if (typeof maskedNode.backupCode === "string" && maskedNode.backupCode.trim()) {
          maskedNode.backupCode = toPublicProvider(maskedNode.backupCode);
        }
        return maskedNode;
      });
    } else if (key === "servers" && Array.isArray(value)) {
      cloned[key] = value.map((srv, idx) => {
        if (!isPlainObject(srv)) return maskPublicPayload(srv, nextSource);
        const maskedSrv = maskPublicPayload(srv, nextSource) as Record<string, unknown>;
        if (typeof maskedSrv.serverName === "string") {
          maskedSrv.serverName = stripExternalServerBrand(maskedSrv.serverName, idx);
        }
        return maskedSrv;
      });
    } else if (key === "linkM3u8" && typeof value === "string") {
      cloned[key] = maskExternalStreamUrl(value, nextSource);
    } else if (
      (key === "linkDirect" || key === "customBackupUrl" || key === "previewVideoUrl") &&
      typeof value === "string" &&
      /\.m3u8(?:$|[?#&])/i.test(value.trim())
    ) {
      cloned[key] = maskExternalStreamUrl(value, nextSource);
    } else if (key === "linkEmbed" && typeof value === "string") {
      const wrappedM3u8 = unwrapEmbeddedM3u8Url(value);
      if (wrappedM3u8) {
        if (!cloned.linkM3u8 && typeof data.linkM3u8 !== "string") {
          cloned.linkM3u8 = maskExternalStreamUrl(wrappedM3u8, nextSource);
        }
        // Khong tra link embed boc tran URL .m3u8 goc xuong HTML/JSON trinh duyet.
        cloned[key] = null;
      } else {
        cloned[key] = value;
      }
    } else if (key === "movieOverrides" && isPlainObject(value)) {
      cloned[key] = maskMovieOverridesMap(value, nextSource);
    } else if (key === "movieLogos" && isPlainObject(value)) {
      cloned[key] = maskMovieLogosMap(value);
    } else if (value !== null && typeof value === "object") {
      cloned[key] = maskPublicPayload(value, nextSource);
    } else {
      cloned[key] = value;
    }
  }
  return cloned as T;
}
