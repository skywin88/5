import {
  PUBLIC_DEFAULT_PROVIDER,
  PUBLIC_NODE4_PROVIDER,
  PUBLIC_NODE5_PROVIDER,
  PUBLIC_SHORT_PROVIDER,
  PUBLIC_TV_PROVIDER,
  PUBLIC_UNKNOWN_PROVIDER,
} from "./provider-alias";

/**
 * Bang anh xa 2 chieu PHIA SERVER giua ma nguon noi bo (Spring Boot / DB)
 * va ma bi danh cong khai `meophim.com*`. Khong import file nay trong client components.
 */

const INTERNAL_TO_PUBLIC: Record<string, string> = {
  kkphim: PUBLIC_DEFAULT_PROVIDER,
  nguonc: "meophim.com-s2",
  vsmov: "meophim.com-s3",
  homelab: PUBLIC_NODE4_PROVIDER,
  cms: PUBLIC_NODE5_PROVIDER,
  phimngan: PUBLIC_SHORT_PROVIDER,
  tv: PUBLIC_TV_PROVIDER,
  unknown: PUBLIC_UNKNOWN_PROVIDER,
};

const PUBLIC_TO_INTERNAL: Record<string, string> = Object.fromEntries(
  Object.entries(INTERNAL_TO_PUBLIC).map(([internal, pub]) => [pub, internal]),
);

const CUSTOM_PREFIX = "meophim.com-x-";
const EXTERNAL_BRAND_RE = /\b(kkphim|nguonc|vsmov|ophim|homelab|cms|kho\s*ri[eê]ng)\b/gi;
const LEGACY_BRAND_RE = /đa nguồn|nguồn công khai|kkphim|nguonc|vsmov/i;

function encodeHex(value: string): string {
  return Buffer.from(value, "utf8").toString("hex");
}

function decodeHex(hex: string): string | null {
  if (!/^[0-9a-f]{2,80}$/i.test(hex) || hex.length % 2 !== 0) {
    return null;
  }
  try {
    const decoded = Buffer.from(hex, "hex").toString("utf8").trim().toLowerCase();
    return /^[a-z0-9_-]{2,40}$/.test(decoded) ? decoded : null;
  } catch {
    return null;
  }
}

/** Chuyen ma nguon noi bo sang bi danh cong khai `meophim.com*` (bat bien). */
export function toPublicProvider(raw: string | null | undefined): string {
  const norm = (raw ?? "").trim().toLowerCase();
  if (!norm) return PUBLIC_DEFAULT_PROVIDER;
  if (norm === PUBLIC_DEFAULT_PROVIDER || norm.startsWith(`${PUBLIC_DEFAULT_PROVIDER}-`)) {
    return norm;
  }
  const known = INTERNAL_TO_PUBLIC[norm];
  if (known) return known;
  return `${CUSTOM_PREFIX}${encodeHex(norm)}`;
}

/** Giai ma bi danh cong khai `meophim.com*` hoac tham so cu ve ma noi bo cho backend. */
export function toInternalProvider(raw: string | null | undefined): string {
  const norm = (raw ?? "").trim().toLowerCase();
  if (!norm) return "kkphim";
  const mapped = PUBLIC_TO_INTERNAL[norm];
  if (mapped) return mapped;
  if (norm.startsWith(CUSTOM_PREFIX)) {
    const decoded = decodeHex(norm.slice(CUSTOM_PREFIX.length));
    if (decoded) return decoded;
  }
  if (/^[a-z0-9_-]{2,40}$/.test(norm)) {
    return norm;
  }
  return "kkphim";
}

/** Doi khoa "<provider>:<slug>" trong movieOverrides / movieLogos sang "<meophim.com>:<slug>". */
export function toPublicCompositeKey(key: string): string {
  const idx = key.indexOf(":");
  if (idx <= 0) return key;
  const rawProvider = key.slice(0, idx);
  const slug = key.slice(idx + 1);
  return `${toPublicProvider(rawProvider)}:${slug}`;
}

/** Doi id dang "kkphim-slug-123" hoac "kkphim:slug" sang bi danh meophim.com*. */
export function toPublicPrefixedId(rawId: string): string {
  if (!rawId) return rawId;
  if (rawId.includes(":")) {
    return toPublicCompositeKey(rawId);
  }
  const match = rawId.match(/^(kkphim|nguonc|vsmov|homelab|cms|phimngan|tv)-(.*)$/i);
  if (!match) return rawId;
  return `${toPublicProvider(match[1])}-${match[2]}`;
}

/** Loai bo ten nguon thu ba khoi nhan Server am thanh phia server. */
export function stripExternalServerBrand(rawName: string | null | undefined, index = 0): string {
  const cleaned = (rawName ?? "")
    .replace(EXTERNAL_BRAND_RE, "")
    .replace(/\[\s*\]|\(\s*\)/g, "")
    .replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || `Bản phát #${index + 1}`;
}

/** Thay chu nguon ben ngoai trong playerNoticeText / slogan khi phan phoi ra cong khai. */
export function sanitizePublicNoticeText(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || LEGACY_BRAND_RE.test(trimmed)) {
    return "";
  }
  return trimmed;
}
