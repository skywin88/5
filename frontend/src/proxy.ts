import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_COOKIE_NAME, ADMIN_PAGE_PATH, isAdminPagePath, verifyAdminCookie } from "@/lib/admin-auth";
import { isAdultPath, isAdultSurfacePath, isPublicAdultLegalPath } from "@/lib/adult-gate";
import { isSafeRedirectPath, verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export { isAdultPath };

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";
const PUBLIC_ADMIN_AUTH_PATHS = new Set(["/api/admin/auth"]);
const STATIC_EXT_RE =
  /\.(?:svg|png|jpg|jpeg|webp|gif|ico|css|js|woff2?|map|txt|xml|webmanifest|mp3|ogg|wav)$/i;
const CRAWLER_UA_RE =
  /Googlebot|Bingbot|Slurp|DuckDuckBot|facebookexternalhit|Facebot|Zalo|TelegramBot|Twitterbot|Discordbot/i;
const CRAWLER_READONLY_EXACT_PATHS = new Set([
  "/",
  "/phimhay",
  "/duyet",
  "/anime",
  "/kham-pha",
  "/truyen-hinh",
  "/audio",
  "/phim-ngan",
]);
const CRAWLER_READONLY_PREFIXES = [
  "/phim/",
  "/danh-sach/",
  "/the-loai/",
  "/quoc-gia/",
  "/nam/",
  "/kham-pha/",
  "/audio/",
];

function isCrawlerReadOnlyAllowedPath(pathname: string): boolean {
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  if (CRAWLER_READONLY_EXACT_PATHS.has(normalized)) {
    return true;
  }
  return CRAWLER_READONLY_PREFIXES.some(
    (prefix) => normalized.startsWith(prefix) && normalized.length > prefix.length,
  );
}
const ADMIN_SLUG_RE = /^[a-zA-Z0-9_-]{2,48}$/;
const RESERVED_SLUGS = new Set(["admin", "cms", "login", "api", "_next", "mralex", "blocked"]);
const ADMIN_SLUG_CACHE_TTL_MS = 15_000;
const ADMIN_SLUG_ERROR_TTL_MS = 5_000;
const ACCESS_CHECK_TIMEOUT_MS = 300;
const KNOWN_EXACT_PATHS = new Set([
  "/",
  "/phimhay",
  "/anime",
  "/login",
  "/blocked",
  "/duyet",
  "/tim-kiem",
  "/xem-chung",
  "/kham-pha",
  "/truyen-hinh",
  "/audio",
  "/phim-ngan",
  "/phim18",
  "/tv",
  "/tv-confirm",
  "/ban-be",
  "/cong-dong",
  "/da-luu",
  "/dang-xem",
  "/ho-so",
  "/thong-bao",
  "/lich-su-tim-kiem",
  "/robots.txt",
  "/sitemap.xml",
  "/manifest.webmanifest",
]);
const KNOWN_DYNAMIC_PREFIXES = [
  "/phim/",
  "/phim18/",
  "/u/",
  "/xem-phim/",
  "/xem-chung/",
  "/danh-sach/",
  "/the-loai/",
  "/quoc-gia/",
  "/nam/",
  "/kham-pha/",
  "/audio/",
];

const CRAWLER_ADULT_INDEX_EXACT_PATHS = new Set([
  "/phim18",
  "/phim18/video",
  "/phim18/hentai",
  "/phim18/clip-ngan",
  "/phim18/moi",
]);

function isAdultCrawlerIndexablePath(pathname: string): boolean {
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  if (CRAWLER_ADULT_INDEX_EXACT_PATHS.has(normalized)) return true;
  return normalized.startsWith("/phim18/xem/") && normalized.length > "/phim18/xem/".length;
}

function withAdultSecurityHeaders(
  pathname: string,
  response: NextResponse,
  allowAdultIndexing = false,
): NextResponse {
  if (isAdultSurfacePath(pathname)) {
    const keepIndexable = allowAdultIndexing && isAdultCrawlerIndexablePath(pathname);
    if (!keepIndexable) {
      response.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
    response.headers.set("Cache-Control", "no-store");
  }
  return response;
}

function isKnownAppPath(pathname: string): boolean {
  const normalized = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  if (KNOWN_EXACT_PATHS.has(normalized)) {
    return true;
  }
  return KNOWN_DYNAMIC_PREFIXES.some(
    (prefix) => normalized.startsWith(prefix) && normalized.length > prefix.length,
  );
}

let cachedSlug: { value: string | null; expiresAt: number } | null = null;
let inFlightSlug: Promise<string | null> | null = null;
let cachedAdultSeo: { value: boolean; expiresAt: number } | null = null;
let inFlightAdultSeo: Promise<boolean> | null = null;

async function resolveAllowAdultIndexing(): Promise<boolean> {
  const now = Date.now();
  if (cachedAdultSeo && now < cachedAdultSeo.expiresAt) {
    return cachedAdultSeo.value;
  }
  if (inFlightAdultSeo) {
    return inFlightAdultSeo;
  }
  inFlightAdultSeo = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 500);
    try {
      const res = await fetch(`${BASE}/api/v1/seo/public`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        cachedAdultSeo = { value: true, expiresAt: Date.now() + ADMIN_SLUG_ERROR_TTL_MS };
        return true;
      }
      const json = (await res.json().catch(() => null)) as {
        data?: { allowAdultIndexing?: unknown };
      } | null;
      const val = json?.data?.allowAdultIndexing !== false;
      cachedAdultSeo = { value: val, expiresAt: Date.now() + ADMIN_SLUG_CACHE_TTL_MS };
      return val;
    } catch {
      cachedAdultSeo = { value: true, expiresAt: Date.now() + ADMIN_SLUG_ERROR_TTL_MS };
      return true;
    } finally {
      clearTimeout(timer);
      inFlightAdultSeo = null;
    }
  })();
  return inFlightAdultSeo;
}

function normalizeAdminSlug(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().replace(/^\/+|\/+$/g, "");
  if (!cleaned || RESERVED_SLUGS.has(cleaned.toLowerCase())) return null;
  return ADMIN_SLUG_RE.test(cleaned) ? cleaned : null;
}

function getEnvAdminSlug(): string | null {
  return normalizeAdminSlug(process.env.ADMIN_CUSTOM_SLUG ?? process.env.ADMIN_PATH_SLUG);
}

async function resolveCustomAdminSlug(): Promise<string | null> {
  const now = Date.now();
  if (cachedSlug && now < cachedSlug.expiresAt) {
    return cachedSlug.value;
  }
  if (inFlightSlug) {
    return inFlightSlug;
  }

  inFlightSlug = (async () => {
    const envFallback = getEnvAdminSlug();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 800);
    try {
      const res = await fetch(`${BASE}/api/v1/admin/auth/status`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) {
        cachedSlug = { value: envFallback, expiresAt: Date.now() + ADMIN_SLUG_ERROR_TTL_MS };
        return envFallback;
      }
      const json = (await res.json().catch(() => null)) as {
        data?: { adminSlug?: unknown };
      } | null;
      const slug = normalizeAdminSlug(json?.data?.adminSlug) ?? envFallback;
      cachedSlug = { value: slug, expiresAt: Date.now() + ADMIN_SLUG_CACHE_TTL_MS };
      return slug;
    } catch {
      cachedSlug = { value: envFallback, expiresAt: Date.now() + ADMIN_SLUG_ERROR_TTL_MS };
      return envFallback;
    } finally {
      clearTimeout(timer);
      inFlightSlug = null;
    }
  })();

  return inFlightSlug;
}

function createSanitizedHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  headers.delete("x-rp-admin-route");
  headers.delete("x-rp-blocked-route");
  headers.delete("x-rp-adult-route");
  headers.delete("x-rp-pathname");
  headers.delete("x-rp-crawler-seo");
  return headers;
}

interface IpBanResult {
  message: string;
  expiresAt: string | number | null;
}

// Cache ngan ket qua access-check theo IP de cac dot request (HTML + API) khong lap lai vong goi backend.
const IP_VERDICT_TTL_MS = 5_000;
const IP_VERDICT_MAX = 1_000;
const ipVerdictCache = new Map<string, { value: IpBanResult | null; expiresAt: number }>();

async function checkIpBlocked(request: NextRequest): Promise<IpBanResult | null> {
  const ua = request.headers.get("user-agent") ?? "";
  if (ua && CRAWLER_UA_RE.test(ua)) {
    return null;
  }

  const clientIp =
    request.headers.get("cf-connecting-ip")?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    request.headers.get("x-forwarded-for")?.trim() ||
    "";
  const now = Date.now();
  if (clientIp) {
    const cached = ipVerdictCache.get(clientIp);
    if (cached && cached.expiresAt > now) return cached.value;
  }

  const verdict = await fetchIpVerdict(request);
  if (clientIp && !verdict.failed) {
    if (ipVerdictCache.size >= IP_VERDICT_MAX) {
      const oldest = ipVerdictCache.keys().next().value;
      if (oldest !== undefined) ipVerdictCache.delete(oldest);
    }
    ipVerdictCache.set(clientIp, { value: verdict.value, expiresAt: now + IP_VERDICT_TTL_MS });
  }
  return verdict.value;
}

async function fetchIpVerdict(
  request: NextRequest,
): Promise<{ value: IpBanResult | null; failed: boolean }> {
  const forwardHeaders: Record<string, string> = { accept: "application/json" };
  for (const key of ["cf-connecting-ip", "x-real-ip", "x-forwarded-for", "user-agent"]) {
    const val = request.headers.get(key)?.trim();
    if (val) forwardHeaders[key] = val;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ACCESS_CHECK_TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE}/api/v1/layout/access-check`, {
      cache: "no-store",
      headers: forwardHeaders,
      signal: controller.signal,
    });
    // Loi/timeout khong duoc cache: lan sau van hoi lai backend.
    if (!res.ok) return { value: null, failed: true };
    const json = (await res.json().catch(() => null)) as
      | { data?: { blocked?: unknown; message?: unknown; expiresAt?: unknown } }
      | { blocked?: unknown; message?: unknown; expiresAt?: unknown }
      | null;
    if (!json || typeof json !== "object") return { value: null, failed: true };
    const payload =
      "data" in json && json.data && typeof json.data === "object" ? json.data : json;
    if (payload && "blocked" in payload && payload.blocked === true) {
      const message =
        "message" in payload && typeof payload.message === "string" && payload.message.trim()
          ? payload.message.trim()
          : "Địa chỉ IP của bạn đang bị tạm khóa do vi phạm bảo mật.";
      const expiresAt =
        "expiresAt" in payload &&
        (typeof payload.expiresAt === "string" || typeof payload.expiresAt === "number")
          ? payload.expiresAt
          : null;
      return { value: { message, expiresAt }, failed: false };
    }
    return { value: null, failed: false };
  } catch {
    return { value: null, failed: true };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Middleware (Next.js 16 proxy):
 * 1) Bao ve /api/admin/* bang phien quan tri HttpOnly hoac header x-admin-token (bo qua placeholder "cookie-session").
 * 2) Ho tro duong dan quan tri tuy chinh (adminSlug cache 15s) rewrite an toan ve /mralex/no1/superadmin voi quyen mien tru IP ban.
 * 3) Cong kiem tra IP ban (access-check) cho route cong khai va API, bo qua admin/telemetry/blocked/bot tim kiem.
 * 4) Auth Gate cho giao dien nguoi xem: chua co phien User/Guest thi dua ve /login.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const response = await handleProxy(request);
  const allowAdultIndexing = isAdultSurfacePath(pathname)
    ? await resolveAllowAdultIndexing()
    : false;
  return withAdultSecurityHeaders(pathname, response, allowAdultIndexing);
}

async function handleProxy(request: NextRequest): Promise<NextResponse> {
  const { pathname, search } = request.nextUrl;

  if (pathname.startsWith("/api/admin/")) {
    if (PUBLIC_ADMIN_AUTH_PATHS.has(pathname)) {
      return NextResponse.next();
    }

    const cookieValue = request.cookies.get(ADMIN_COOKIE_NAME)?.value;
    const session = await verifyAdminCookie(cookieValue);
    const rawToken = request.headers.get("x-admin-token")?.trim() ?? "";
    const explicitToken = rawToken && rawToken !== "cookie-session" ? rawToken : "";

    if (!session && !explicitToken) {
      return NextResponse.json(
        {
          success: false,
          status: 401,
          code: "UNAUTHORIZED",
          message: "Yêu cầu đăng nhập quản trị để truy cập API này.",
        },
        { status: 401 },
      );
    }

    return NextResponse.next();
  }

  // Bo qua tai nguyen tinh va duong dan noi bo Next.js.
  if (
    pathname.startsWith("/_next/") ||
    pathname === "/favicon.ico" ||
    pathname.startsWith("/assets/") ||
    STATIC_EXT_RE.test(pathname)
  ) {
    return NextResponse.next();
  }

  const sanitizedHeaders = createSanitizedHeaders(request);

  // Mien tru tuyet doi cho duong dan quan tri mac dinh (admin self-rescue).
  if (isAdminPagePath(pathname)) {
    sanitizedHeaders.set("x-rp-admin-route", "1");
    return NextResponse.next({ request: { headers: sanitizedHeaders } });
  }

  // Mien tru tuyet doi cho duong dan quan tri tuy chinh (adminSlug) truoc cong IP ban.
  if (!pathname.startsWith("/api/") && pathname !== "/login" && pathname !== "/blocked") {
    const customSlug = await resolveCustomAdminSlug();
    if (
      customSlug &&
      (pathname === `/${customSlug}` || pathname.startsWith(`/${customSlug}/`))
    ) {
      sanitizedHeaders.set("x-rp-admin-route", "1");
      const rest = pathname.slice(customSlug.length + 1);
      const rewriteUrl = request.nextUrl.clone();
      rewriteUrl.pathname = `${ADMIN_PAGE_PATH}${rest}`;
      return NextResponse.rewrite(rewriteUrl, { request: { headers: sanitizedHeaders } });
    }
  }

  if (pathname.startsWith("/api/telemetry/")) {
    return NextResponse.next();
  }

  // Nhip pulse 25s/lan: khong can hoi access-check moi lan, route tu xac thuc cookie phien.
  if (pathname === "/api/auth/pulse") {
    return NextResponse.next({ request: { headers: sanitizedHeaders } });
  }

  // Anh qua proxy /api/img/* da duoc ky HMAC va tu chan SSRF, khong can goi access-check moi lan tai anh.
  if (pathname.startsWith("/api/img/")) {
    return NextResponse.next();
  }

  if (pathname === "/api/audio/stream" || pathname.startsWith("/api/audio/stream/")) {
    return NextResponse.next({ request: { headers: sanitizedHeaders } });
  }

  if (pathname === "/blocked") {
    sanitizedHeaders.set("x-rp-blocked-route", "1");
    return NextResponse.next({ request: { headers: sanitizedHeaders } });
  }

  const ban = await checkIpBlocked(request);
  if (ban) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        {
          success: false,
          code: "IP_BLOCKED",
          message: ban.message,
          expiresAt: ban.expiresAt,
        },
        { status: 403, headers: { "cache-control": "no-store" } },
      );
    }
    sanitizedHeaders.set("x-rp-blocked-route", "1");
    return NextResponse.rewrite(new URL("/blocked", request.url), {
      status: 403,
      request: { headers: sanitizedHeaders },
    });
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.next({ request: { headers: sanitizedHeaders } });
  }

  if (!isKnownAppPath(pathname)) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  if (pathname === "/" || pathname === "/tv") {
    return NextResponse.next({ request: { headers: sanitizedHeaders } });
  }

  const viewerSession = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);

  if (pathname === "/login") {
    if (viewerSession && viewerSession.mode === "user") {
      const target = isSafeRedirectPath(request.nextUrl.searchParams.get("next"));
      return NextResponse.redirect(new URL(target, request.url));
    }
    return NextResponse.next({ request: { headers: sanitizedHeaders } });
  }

  if (isAdultPath(pathname)) {
    sanitizedHeaders.set("x-rp-adult-route", "1");
    sanitizedHeaders.set("x-rp-pathname", pathname);
    const allowAdultIndexing = await resolveAllowAdultIndexing();
    const ua = request.headers.get("user-agent") ?? "";
    if (ua && CRAWLER_UA_RE.test(ua)) {
      if (allowAdultIndexing && isAdultCrawlerIndexablePath(pathname)) {
        sanitizedHeaders.set("x-rp-crawler-seo", "1");
        return withAdultSecurityHeaders(
          pathname,
          NextResponse.next({ request: { headers: sanitizedHeaders } }),
          true,
        );
      }
      return NextResponse.json(
        {
          success: false,
          code: "CRAWLER_FORBIDDEN",
          message: "Không cho phép thu thập dữ liệu tại khu vực này.",
        },
        { status: 403 },
      );
    }
    if (isPublicAdultLegalPath(pathname)) {
      return withAdultSecurityHeaders(
        pathname,
        NextResponse.next({ request: { headers: sanitizedHeaders } }),
        allowAdultIndexing,
      );
    }
    if (!viewerSession || viewerSession.mode !== "user") {
      const nextPath = `${pathname}${search}`;
      const loginUrl = new URL("/login", request.url);
      if (nextPath && nextPath !== "/") {
        loginUrl.searchParams.set("next", nextPath);
      }
      return withAdultSecurityHeaders(pathname, NextResponse.redirect(loginUrl), allowAdultIndexing);
    }
    return withAdultSecurityHeaders(
      pathname,
      NextResponse.next({ request: { headers: sanitizedHeaders } }),
      allowAdultIndexing,
    );
  }

  if (!viewerSession) {
    const ua = request.headers.get("user-agent") ?? "";
    if (ua && CRAWLER_UA_RE.test(ua) && isCrawlerReadOnlyAllowedPath(pathname)) {
      return NextResponse.next({ request: { headers: sanitizedHeaders } });
    }
    const nextPath = `${pathname}${search}`;
    const loginUrl = new URL("/login", request.url);
    if (nextPath && nextPath !== "/") {
      loginUrl.searchParams.set("next", nextPath);
    }
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next({ request: { headers: sanitizedHeaders } });
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
