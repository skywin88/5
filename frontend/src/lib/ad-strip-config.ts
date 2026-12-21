import { readFileSync, statSync } from "node:fs";
import path from "node:path";

/** Che do loc quang cao HLS tuong thich cau hinh ServerNode sau nay cua Admin. */
export type AdStripProfile = "auto" | "kkphim" | "kkphim_strict" | "aggressive" | "none";

export interface AdStripConfig {
  enabled: boolean;
  profile: AdStripProfile;
  timeoutMs: number;
  maxManifestBytes: number;
  maxAdGroupSeconds: number;
  maxAdGroupSegments: number;
  dominantRatio: number;
  maxRemovedRatio: number;
  blockedDomains: string[];
  adKeywords: string[];
  adUrlRegexes: string[];
  convertHostMarkers: string[];
  providerDisclosures: string[];
}

export const DEFAULT_AD_STRIP_CONFIG: AdStripConfig = {
  enabled: true,
  profile: "auto",
  timeoutMs: 5500,
  maxManifestBytes: 2 * 1024 * 1024,
  maxAdGroupSeconds: 120,
  maxAdGroupSegments: 60,
  dominantRatio: 0.6,
  maxRemovedRatio: 0.45,
  blockedDomains: [],
  adKeywords: [
    "adjump", "adsegment", "adsegments", "adserv", "quangcao", "quang-cao", "nhacai", "nha-cai",
    "gamebai", "taixiu", "casino", "shbet", "fb88", "w88", "jun88", "789bet", "hi88", "okvip",
    "new88", "bk8", "mb66", "kufun", "ku777", "thabet", "kubet", "go88", "sunwin", "rikvip",
    "sv388", "soc88", "bet88", "vip88", "nohu", "doubleclick", "googlesyndication", "preroll",
    "midroll", "outstream", "sponsor", "bumper", "9922", "789club", "b52", "hitclub", "iwin",
    "gemwin", "manclub", "yo88", "sun52", "f8bet", "ae888", "mot88", "mu9", "red88", "debet",
    "dabet", "five88", "sin88", "zbet", "may88", "oxbet", "sky88", "ta88", "luck8", "vn88",
    "fun88", "12bet", "m88", "188bet", "v9bet", "dafabet", "ku888", "8xbet", "rik88", "vn138",
    "qh88", "mu88", "tk88", "sodo66", "k8cc", "bong88", "sbotop", "cmd368", "ee88", "onbet",
    "vwin", "win88", "cwin", "uu88", "ku11", "j88", "gk88", "abc8", "hb88", "alo789", "da88",
    "33win", "78win", "88online", "99ok", "bet365", "i999", "i999.ai",
  ],
  adUrlRegexes: [
    "/(?:ads?|ad_?seg(?:ments?)?|qc|promo|commercial(?:_network)?|quang-?cao|adjump|preroll|midroll|sponsor)/",
    "/v\\d+/[a-zA-Z0-9_-]{16,64}/",
  ],
  convertHostMarkers: ["phim1280", "phimapi", "kkphim", "phimimg", "opstream", "streamc", "kvp1202", "kkphimplayer"],
  providerDisclosures: ["kkphim", "phimapi", "ophim", "nguonc", "vsmov", "streamc", "phimimg"],
};

const PROFILE_ALIASES: Record<string, AdStripProfile> = {
  auto: "auto",
  kk: "kkphim",
  kkphim: "kkphim",
  ks: "kkphim_strict",
  kkphim_strict: "kkphim_strict",
  ag: "aggressive",
  aggressive: "aggressive",
  no: "none",
  none: "none",
};

export function normalizeAdStripProfile(profile?: string | null): AdStripProfile {
  const key = String(profile ?? "auto").trim().toLowerCase();
  return PROFILE_ALIASES[key] ?? "auto";
}

function cleanStringArray(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter(Boolean);
}

function clampNumber(value: unknown, fallback: number, min: number, max: number): number {
  const num = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function normalizeAdStripConfig(raw: unknown): AdStripConfig {
  const obj = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const envEnabled = process.env.AD_STRIP_ENABLED;
  const enabled =
    envEnabled === "false" || envEnabled === "0"
      ? false
      : envEnabled === "true" || envEnabled === "1"
        ? true
        : typeof obj.enabled === "boolean"
          ? obj.enabled
          : DEFAULT_AD_STRIP_CONFIG.enabled;

  return {
    enabled,
    profile: normalizeAdStripProfile(
      typeof obj.profile === "string" ? obj.profile : DEFAULT_AD_STRIP_CONFIG.profile,
    ),
    timeoutMs: clampNumber(obj.timeoutMs, DEFAULT_AD_STRIP_CONFIG.timeoutMs, 1000, 30000),
    maxManifestBytes: clampNumber(
      obj.maxManifestBytes,
      DEFAULT_AD_STRIP_CONFIG.maxManifestBytes,
      64 * 1024,
      10 * 1024 * 1024,
    ),
    maxAdGroupSeconds: clampNumber(
      obj.maxAdGroupSeconds,
      DEFAULT_AD_STRIP_CONFIG.maxAdGroupSeconds,
      5,
      600,
    ),
    maxAdGroupSegments: clampNumber(
      obj.maxAdGroupSegments,
      DEFAULT_AD_STRIP_CONFIG.maxAdGroupSegments,
      1,
      300,
    ),
    dominantRatio: clampNumber(obj.dominantRatio, DEFAULT_AD_STRIP_CONFIG.dominantRatio, 0.3, 0.95),
    maxRemovedRatio: clampNumber(
      obj.maxRemovedRatio,
      DEFAULT_AD_STRIP_CONFIG.maxRemovedRatio,
      0.05,
      0.9,
    ),
    blockedDomains: cleanStringArray(obj.blockedDomains, DEFAULT_AD_STRIP_CONFIG.blockedDomains).map(
      (d) => d.toLowerCase().replace(/^\.+/, ""),
    ),
    adKeywords: cleanStringArray(obj.adKeywords, DEFAULT_AD_STRIP_CONFIG.adKeywords),
    adUrlRegexes: cleanStringArray(obj.adUrlRegexes, DEFAULT_AD_STRIP_CONFIG.adUrlRegexes),
    convertHostMarkers: cleanStringArray(
      obj.convertHostMarkers,
      DEFAULT_AD_STRIP_CONFIG.convertHostMarkers,
    ).map((m) => m.toLowerCase()),
    providerDisclosures: cleanStringArray(
      obj.providerDisclosures,
      DEFAULT_AD_STRIP_CONFIG.providerDisclosures,
    ).map((d) => d.toLowerCase()),
  };
}

const REMOTE_CACHE_TTL_MS = 30_000;
const FALLBACK_CACHE_TTL_MS = 5_000;

let cachedPath = "";
let cachedMtimeMs = -1;
let cachedConfig: AdStripConfig | null = null;
let remoteCachedConfig: AdStripConfig | null = null;
let remoteCacheExpiresAt = 0;
let remoteFetchInFlight: Promise<AdStripConfig> | null = null;
let cacheEpoch = 0;

function getBackendBase(): string {
  return (
    process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080"
  );
}

/** Xoa cache noi bo de test hoac sau khi Admin luu rule moi. */
export function resetAdStripConfigCache(): void {
  cachedPath = "";
  cachedMtimeMs = -1;
  cachedConfig = null;
  remoteCachedConfig = null;
  remoteCacheExpiresAt = 0;
  remoteFetchInFlight = null;
  cacheEpoch += 1;
}

/**
 * Nap cau hinh loc quang cao tu JSON tap trung (`config/ad-strip.config.json`).
 * Tu dong doc lai khi file thay doi mtime, giup trang Admin sua rule ma khong can sua code.
 */
export function getAdStripConfig(configPath?: string): AdStripConfig {
  const customPath = configPath ?? process.env.AD_STRIP_CONFIG_PATH;
  const defaultPath = path.join(process.cwd(), "config", "ad-strip.config.json");
  const resolvedPath = customPath ?? defaultPath;

  try {
    const stat = customPath
      ? statSync(/*turbopackIgnore: true*/ customPath)
      : statSync(defaultPath);
    if (cachedConfig && cachedPath === resolvedPath && cachedMtimeMs === stat.mtimeMs) {
      return cachedConfig;
    }
    const content = customPath
      ? readFileSync(/*turbopackIgnore: true*/ customPath, "utf-8")
      : readFileSync(defaultPath, "utf-8");
    const raw = JSON.parse(content);
    const normalized = normalizeAdStripConfig(raw);
    cachedPath = resolvedPath;
    cachedMtimeMs = stat.mtimeMs;
    cachedConfig = normalized;
    return normalized;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== "ENOENT") {
      console.warn(
        `[ad-strip-config] Khong doc duoc cau hinh tai ${resolvedPath}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    return normalizeAdStripConfig(DEFAULT_AD_STRIP_CONFIG);
  }
}

/**
 * Nap cau hinh loc quang cao bat dong bo cho proxy HLS: uu tien file chi dinh qua
 * AD_STRIP_CONFIG_PATH (neu ton tai), neu khong doc tu backend /api/v1/streaming/hls-rules
 * voi cache RAM TTL 30 giay va fallback an toan ve getAdStripConfig().
 */
export async function getAdStripConfigAsync(configPath?: string): Promise<AdStripConfig> {
  const customPath = configPath ?? process.env.AD_STRIP_CONFIG_PATH;
  if (customPath) {
    try {
      statSync(/*turbopackIgnore: true*/ customPath);
      return getAdStripConfig(customPath);
    } catch {
      // Neu file tuy chinh khong ton tai thi doc tu backend.
    }
  }

  if (remoteCachedConfig && Date.now() < remoteCacheExpiresAt) {
    return remoteCachedConfig;
  }

  if (remoteFetchInFlight) {
    return remoteFetchInFlight;
  }

  const epoch = cacheEpoch;
  const task = (async (): Promise<AdStripConfig> => {
    try {
      const res = await fetch(`${getBackendBase()}/api/v1/streaming/hls-rules`, {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(2500),
        headers: { accept: "application/json" },
      });
      if (!res.ok) {
        throw new Error(`hls_rules_http_${res.status}`);
      }
      const payload = (await res.json()) as unknown;
      if (!payload || typeof payload !== "object") {
        throw new Error("hls_rules_invalid_json");
      }
      const record = payload as Record<string, unknown>;
      if (record.success === false) {
        throw new Error("hls_rules_unsuccessful");
      }
      const rawConfig =
        "data" in record && record.data && typeof record.data === "object" ? record.data : record;
      const normalized = normalizeAdStripConfig(rawConfig);
      if (epoch === cacheEpoch) {
        remoteCachedConfig = normalized;
        remoteCacheExpiresAt = Date.now() + REMOTE_CACHE_TTL_MS;
      }
      return normalized;
    } catch {
      const fallback = (epoch === cacheEpoch ? remoteCachedConfig : null) ?? getAdStripConfig();
      if (epoch === cacheEpoch) {
        remoteCachedConfig = fallback;
        remoteCacheExpiresAt = Date.now() + FALLBACK_CACHE_TTL_MS;
      }
      return fallback;
    } finally {
      if (epoch === cacheEpoch) {
        remoteFetchInFlight = null;
      }
    }
  })();

  remoteFetchInFlight = task;
  return task;
}
