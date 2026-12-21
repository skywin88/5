export const ADMIN_COOKIE_NAME = "rapphim_admin_session";
export const ADMIN_PAGE_PATH = "/mralex/no1/superadmin";
const SESSION_MAX_AGE_SEC = 60 * 60 * 12; // 12 gio

export function isAdminPagePath(pathname: string): boolean {
  return pathname === ADMIN_PAGE_PATH || pathname.startsWith(`${ADMIN_PAGE_PATH}/`);
}

export type AdminRole =
  | "super_admin"
  | "content_admin"
  | "ad_manager"
  | "moderator"
  | "uploader"
  | "compliance"
  | "finance"
  | "superadmin"
  | "admin"
  | "editor";

export type AdminPermissions = Record<string, string[]>;

export interface AdminCookieSession {
  actor: string;
  displayName: string;
  role: AdminRole;
  permissions?: AdminPermissions;
  backendToken?: string;
  backendSession?: string;
  exp: number;
}

const globalForSecret = globalThis as unknown as { __rapphimCookieSecret?: string };

function getCookieSecret(): string {
  const envSecret =
    process.env.ADMIN_SESSION_SECRET?.trim() || process.env.RAPPHIM_ADMIN_TOKEN?.trim() || "";
  if (envSecret) {
    return `rapphim-cookie:${envSecret}`;
  }
  if (!globalForSecret.__rapphimCookieSecret) {
    if (process.env.NODE_ENV === "production") {
      console.warn(
        "[admin-auth] Thieu ADMIN_SESSION_SECRET/RAPPHIM_ADMIN_TOKEN trong production; dang dung khoa tam thoi (mat phien khi khoi dong lai).",
      );
    }
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    globalForSecret.__rapphimCookieSecret = Array.from(bytes, (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  }
  return globalForSecret.__rapphimCookieSecret;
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
  const raw = new TextEncoder().encode(getCookieSecret());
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

export async function signAdminCookie(
  session: Omit<AdminCookieSession, "exp">,
): Promise<string> {
  const full: AdminCookieSession = {
    ...session,
    exp: Date.now() + SESSION_MAX_AGE_SEC * 1000,
  };
  const payload = toBase64Url(JSON.stringify(full));
  const key = await importHmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return `${payload}.${bytesToHex(sig)}`;
}

export async function verifyAdminCookie(rawCookie?: string | null): Promise<AdminCookieSession | null> {
  if (!rawCookie) return null;
  const dot = rawCookie.indexOf(".");
  if (dot <= 0) return null;
  const payload = rawCookie.slice(0, dot);
  const sigHex = rawCookie.slice(dot + 1);
  const sigBytes = hexToBytes(sigHex);
  if (!sigBytes) return null;

  try {
    const key = await importHmacKey();
    const ok = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes.buffer as ArrayBuffer,
      new TextEncoder().encode(payload),
    );
    if (!ok) return null;
    const parsed = JSON.parse(fromBase64Url(payload)) as AdminCookieSession;
    if (
      !parsed ||
      typeof parsed.actor !== "string" ||
      typeof parsed.role !== "string" ||
      typeof parsed.exp !== "number" ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export { SESSION_MAX_AGE_SEC };
