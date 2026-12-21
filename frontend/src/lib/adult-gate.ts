import { verifyViewerCookie } from "@/lib/viewer-auth";

export const ADULT_GATE_COOKIE_NAME = "rapphim_adult_gate";
export const ADULT_GATE_DEFAULT_TTL_DAYS = 30;
export const ADULT_GATE_PERSIST_DAYS = 10 * 365;
export const ADULT_GATE_PERSIST_MAX_AGE_SEC = ADULT_GATE_PERSIST_DAYS * 86_400;
export const DEFAULT_RTA_LABEL = "";
export const DEFAULT_NEUTRAL_EXIT_URL = "/phimhay";

export const PUBLIC_ADULT_LEGAL_PATHS = new Set([
  "/phim18/yeu-cau-go-bo",
  "/phim18/quy-dinh",
  "/phim18/lien-he",
]);

export interface PublicAdultConfig {
  enabled: boolean;
  neutralExitUrl: string;
  gateCookieTtlDays: number;
  reviewEtaHours: string;
  roomsMaxMembers: number;
  quickExitEscEnabled: boolean;
  tvModeEnabled: boolean;
  rtaLabel: string;
  reelsEnabled?: boolean;
  moviesEnabled?: boolean;
  hentaiEnabled?: boolean;
  roomsEnabled?: boolean;
  communityEnabled?: boolean;
  leaderboardEnabled?: boolean;
  nowWatchingEnabled?: boolean;
  topTodayEnabled?: boolean;
  adultPreviewEnabled: boolean;
  adultPreviewDesktopEnabled: boolean;
  adultPreviewMobileMode: "viewport" | "longpress" | "glide" | "off";
  adultPreviewTvEnabled: boolean;
  adultPreviewHoverDelayMs: number;
  adultPreviewLongPressMs: number;
  adultPreviewProgressBar: boolean;
}

export const DEFAULT_PUBLIC_ADULT_CONFIG: PublicAdultConfig = {
  enabled: false,
  neutralExitUrl: DEFAULT_NEUTRAL_EXIT_URL,
  gateCookieTtlDays: ADULT_GATE_DEFAULT_TTL_DAYS,
  reviewEtaHours: "24-72",
  roomsMaxMembers: 5,
  quickExitEscEnabled: true,
  tvModeEnabled: false,
  rtaLabel: DEFAULT_RTA_LABEL,
  adultPreviewEnabled: true,
  adultPreviewDesktopEnabled: true,
  adultPreviewMobileMode: "glide",
  adultPreviewTvEnabled: true,
  adultPreviewHoverDelayMs: 160,
  adultPreviewLongPressMs: 120,
  adultPreviewProgressBar: true,
};

export interface AdultGateCookiePayload {
  userId: string;
  backendGateToken: string;
  exp: number;
}

export interface AdultGateState {
  enabled: boolean;
  authenticated: boolean;
  isUser: boolean;
  gateValid: boolean;
  dobOnFile: boolean;
  needsDob: boolean;
  userId: string | null;
  backendGateToken: string | null;
  neutralExitUrl: string;
  rtaLabel: string;
  quickExitEscEnabled: boolean;
  publicConfig: PublicAdultConfig;
}

const globalForSecret = globalThis as unknown as { __rapphimAdultGateSecret?: string };

function getAdultGateSecret(): string {
  const envSecret =
    process.env.ADULT_GATE_SECRET?.trim() ||
    process.env.VIEWER_SESSION_SECRET?.trim() ||
    process.env.ADMIN_SESSION_SECRET?.trim() ||
    process.env.RAPPHIM_ADMIN_TOKEN?.trim() ||
    "";
  if (envSecret) {
    return `rapphim-adult-gate:${envSecret}`;
  }
  if (!globalForSecret.__rapphimAdultGateSecret) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "[adult-gate] Thieu ADULT_GATE_SECRET/VIEWER_SESSION_SECRET trong production; dang dung khoa tam thoi (mat cong 18+ khi khoi dong lai).",
      );
    }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    globalForSecret.__rapphimAdultGateSecret = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  }
  return globalForSecret.__rapphimAdultGateSecret;
}

function toBase64Url(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

async function importHmacKey(): Promise<CryptoKey> {
  const raw = new TextEncoder().encode(getAdultGateSecret());
  return crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);
}

function bytesToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!hex || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== "number" || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(val)));
}

/** Chi cho phep URL thoat an toan: duong dan noi bo hoac http/https hop le (chan javascript:, //evil.com). */
export function sanitizeNeutralExitUrl(raw?: unknown): string {
  if (typeof raw !== "string") return DEFAULT_NEUTRAL_EXIT_URL;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.includes("\\") ||
    /[\u0000-\u0020\u007f]/.test(trimmed)
  ) {
    return DEFAULT_NEUTRAL_EXIT_URL;
  }
  if (trimmed.startsWith("/")) {
    return trimmed.startsWith("//") ? DEFAULT_NEUTRAL_EXIT_URL : trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const protocol = parsed.protocol.toLowerCase();
    if ((protocol !== "http:" && protocol !== "https:") || !parsed.host || trimmed.includes("@")) {
      return DEFAULT_NEUTRAL_EXIT_URL;
    }
    return parsed.toString();
  } catch {
    return DEFAULT_NEUTRAL_EXIT_URL;
  }
}

export function normalizePublicAdultConfig(raw: unknown): PublicAdultConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_PUBLIC_ADULT_CONFIG };
  }
  const obj = raw as Record<string, unknown>;
  const rawEta = obj.reviewEtaHours;
  const reviewEtaHours =
    typeof rawEta === "string" && rawEta.trim()
      ? rawEta.trim().slice(0, 32)
      : typeof rawEta === "number" && Number.isFinite(rawEta)
        ? String(rawEta)
        : DEFAULT_PUBLIC_ADULT_CONFIG.reviewEtaHours;
  const rtaLabel =
    typeof obj.rtaLabel === "string" && obj.rtaLabel.trim()
      ? obj.rtaLabel.trim()
      : DEFAULT_RTA_LABEL;

  const rawMobileMode = obj.adultPreviewMobileMode;
  const adultPreviewMobileMode: PublicAdultConfig["adultPreviewMobileMode"] =
    rawMobileMode === "viewport" ||
    rawMobileMode === "longpress" ||
    rawMobileMode === "glide" ||
    rawMobileMode === "off"
      ? rawMobileMode
      : DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewMobileMode;

  return {
    enabled: obj.enabled === true,
    neutralExitUrl: sanitizeNeutralExitUrl(obj.neutralExitUrl),
    gateCookieTtlDays: clampInt(obj.gateCookieTtlDays, 1, 365, ADULT_GATE_DEFAULT_TTL_DAYS),
    reviewEtaHours,
    roomsMaxMembers: clampInt(obj.roomsMaxMembers, 2, 10, DEFAULT_PUBLIC_ADULT_CONFIG.roomsMaxMembers),
    quickExitEscEnabled:
      typeof obj.quickExitEscEnabled === "boolean"
        ? obj.quickExitEscEnabled
        : DEFAULT_PUBLIC_ADULT_CONFIG.quickExitEscEnabled,
    tvModeEnabled: obj.tvModeEnabled === true,
    rtaLabel,
    reelsEnabled: typeof obj.reelsEnabled === "boolean" ? obj.reelsEnabled : true,
    moviesEnabled: typeof obj.moviesEnabled === "boolean" ? obj.moviesEnabled : true,
    hentaiEnabled: typeof obj.hentaiEnabled === "boolean" ? obj.hentaiEnabled : true,
    roomsEnabled: typeof obj.roomsEnabled === "boolean" ? obj.roomsEnabled : true,
    communityEnabled: typeof obj.communityEnabled === "boolean" ? obj.communityEnabled : true,
    leaderboardEnabled: typeof obj.leaderboardEnabled === "boolean" ? obj.leaderboardEnabled : true,
    nowWatchingEnabled: typeof obj.nowWatchingEnabled === "boolean" ? obj.nowWatchingEnabled : true,
    topTodayEnabled: typeof obj.topTodayEnabled === "boolean" ? obj.topTodayEnabled : true,
    adultPreviewEnabled:
      typeof obj.adultPreviewEnabled === "boolean"
        ? obj.adultPreviewEnabled
        : DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewEnabled,
    adultPreviewDesktopEnabled:
      typeof obj.adultPreviewDesktopEnabled === "boolean"
        ? obj.adultPreviewDesktopEnabled
        : DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewDesktopEnabled,
    adultPreviewMobileMode,
    adultPreviewTvEnabled:
      typeof obj.adultPreviewTvEnabled === "boolean"
        ? obj.adultPreviewTvEnabled
        : DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewTvEnabled,
    adultPreviewHoverDelayMs: clampInt(
      typeof obj.adultPreviewHoverDelayMs === "number" && obj.adultPreviewHoverDelayMs > 0
        ? obj.adultPreviewHoverDelayMs
        : undefined,
      150,
      2000,
      DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewHoverDelayMs,
    ),
    adultPreviewLongPressMs: clampInt(
      obj.adultPreviewLongPressMs,
      0,
      1200,
      DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewLongPressMs,
    ),
    adultPreviewProgressBar:
      typeof obj.adultPreviewProgressBar === "boolean"
        ? obj.adultPreviewProgressBar
        : DEFAULT_PUBLIC_ADULT_CONFIG.adultPreviewProgressBar,
  };
}

export function isAdultPath(pathname: string): boolean {
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  return normalized === "/phim18" || normalized.startsWith("/phim18/");
}

/** Chi cho phep 3 trang phap ly/go bo cong khai truy cap khong can dang nhap hay cong 18+. */
export function isPublicAdultLegalPath(pathname: string): boolean {
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  return PUBLIC_ADULT_LEGAL_PATHS.has(normalized);
}

export function isAdultSurfacePath(pathname: string): boolean {
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  return isAdultPath(normalized) || normalized === "/api/adult" || normalized.startsWith("/api/adult/");
}

export async function signAdultGateCookie(
  payload: { userId: string; backendGateToken: string; exp?: number },
  ttlDays: number = ADULT_GATE_PERSIST_DAYS,
): Promise<string> {
  const safeDays = clampInt(ttlDays, 1, ADULT_GATE_PERSIST_DAYS, ADULT_GATE_PERSIST_DAYS);
  const exp =
    typeof payload.exp === "number" && Number.isFinite(payload.exp)
      ? payload.exp
      : Date.now() + safeDays * 86_400_000;

  const full: AdultGateCookiePayload = {
    userId: payload.userId,
    backendGateToken: payload.backendGateToken,
    exp,
  };
  const encoded = toBase64Url(JSON.stringify(full));
  const key = await importHmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(encoded));
  return `${encoded}.${bytesToHex(sig)}`;
}

export async function verifyAdultGateCookie(
  rawCookie?: string | null,
  expectedUserId?: string,
): Promise<AdultGateCookiePayload | null> {
  if (!rawCookie) return null;
  const dot = rawCookie.indexOf(".");
  if (dot <= 0) return null;
  const encoded = rawCookie.slice(0, dot);
  const sigHex = rawCookie.slice(dot + 1);
  const sigBytes = hexToBytes(sigHex);
  if (!sigBytes) return null;

  try {
    const key = await importHmacKey();
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(encoded),
    );
    if (!ok) return null;
    const parsed = JSON.parse(fromBase64Url(encoded)) as AdultGateCookiePayload;
    if (
      !parsed ||
      typeof parsed.userId !== "string" ||
      !parsed.userId.trim() ||
      typeof parsed.backendGateToken !== "string" ||
      !parsed.backendGateToken.trim() ||
      typeof parsed.exp !== "number" ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    if (expectedUserId !== undefined && parsed.userId !== expectedUserId) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function fetchServerPublicAdultConfig(baseUrl?: string): Promise<PublicAdultConfig> {
  const base =
    baseUrl ??
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:8080";

  try {
    const res = await fetch(`${base}/api/v1/adult/public-config`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      return { ...DEFAULT_PUBLIC_ADULT_CONFIG };
    }
    const json = (await res.json().catch(() => null)) as { data?: unknown } | unknown;
    const payload =
      json && typeof json === "object" && "data" in json
        ? (json as { data?: unknown }).data
        : json;
    return normalizePublicAdultConfig(payload);
  } catch {
    return { ...DEFAULT_PUBLIC_ADULT_CONFIG };
  }
}

export async function readAdultGateState(params: {
  rawViewerCookie?: string | null;
  rawGateCookie?: string | null;
  baseUrl?: string;
}): Promise<AdultGateState> {
  const base =
    params.baseUrl ??
    process.env.API_INTERNAL_URL ??
    process.env.NEXT_PUBLIC_API_BASE_URL ??
    "http://localhost:8080";

  const [publicConfig, viewerSession] = await Promise.all([
    fetchServerPublicAdultConfig(base),
    verifyViewerCookie(params.rawViewerCookie),
  ]);

  const isUser = Boolean(
    viewerSession && viewerSession.mode === "user" && viewerSession.backendToken,
  );
  const userId = isUser && viewerSession ? viewerSession.id : null;
  const gateCookie =
    isUser && userId ? await verifyAdultGateCookie(params.rawGateCookie, userId) : null;

  if (!publicConfig.enabled) {
    return {
      enabled: false,
      authenticated: isUser,
      isUser,
      gateValid: false,
      dobOnFile: false,
      needsDob: true,
      userId,
      backendGateToken: gateCookie?.backendGateToken ?? null,
      neutralExitUrl: publicConfig.neutralExitUrl,
      rtaLabel: publicConfig.rtaLabel,
      quickExitEscEnabled: publicConfig.quickExitEscEnabled,
      publicConfig,
    };
  }

  if (!isUser || !viewerSession?.backendToken) {
    return {
      enabled: true,
      authenticated: false,
      isUser: false,
      gateValid: false,
      dobOnFile: false,
      needsDob: true,
      userId: null,
      backendGateToken: null,
      neutralExitUrl: publicConfig.neutralExitUrl,
      rtaLabel: publicConfig.rtaLabel,
      quickExitEscEnabled: publicConfig.quickExitEscEnabled,
      publicConfig,
    };
  }

  let statusGateValid = false;
  let dobOnFile = false;
  let needsDob = true;
  let exitUrl = publicConfig.neutralExitUrl;

  try {
    const headers: Record<string, string> = {
      accept: "application/json",
      "x-viewer-token": viewerSession.backendToken,
    };
    if (gateCookie?.backendGateToken) {
      headers["x-adult-gate"] = gateCookie.backendGateToken;
    }

    const res = await fetch(`${base}/api/v1/adult/gate/status`, {
      cache: "no-store",
      headers,
      signal: AbortSignal.timeout(3000),
    });

    if (res.ok) {
      const json = (await res.json().catch(() => null)) as
        | { data?: Record<string, unknown> }
        | Record<string, unknown>
        | null;
      const payload =
        json && typeof json === "object" && "data" in json && json.data && typeof json.data === "object"
          ? (json.data as Record<string, unknown>)
          : (json as Record<string, unknown> | null);

      if (payload) {
        statusGateValid = payload.gateValid === true;
        dobOnFile = payload.dobOnFile === true || payload.hasDob === true;
        if (typeof payload.needsDob === "boolean") {
          needsDob = payload.needsDob;
        } else {
          needsDob = !dobOnFile;
        }
        if (typeof payload.neutralExitUrl === "string" && payload.neutralExitUrl.trim()) {
          exitUrl = sanitizeNeutralExitUrl(payload.neutralExitUrl);
        }
      }
    }
  } catch {
    // Fail-closed: giu gateValid = false neu backend tam gian doan.
    statusGateValid = false;
  }

  // Phai co ca cookie cong lan token backend hop le de tranh trang /phim18 mo ra nhung API bi 403/401 im lang.
  const gateValid = Boolean(gateCookie && statusGateValid);

  return {
    enabled: true,
    authenticated: true,
    isUser: true,
    gateValid,
    dobOnFile,
    needsDob,
    userId,
    backendGateToken: gateCookie?.backendGateToken ?? null,
    neutralExitUrl: exitUrl,
    rtaLabel: publicConfig.rtaLabel,
    quickExitEscEnabled: publicConfig.quickExitEscEnabled,
    publicConfig,
  };
}
