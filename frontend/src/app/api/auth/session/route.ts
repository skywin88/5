import { NextResponse, type NextRequest } from "next/server";

import { isHttpsRequest } from "@/lib/proxy-headers";
import {
  signViewerCookie,
  verifyViewerCookie,
  VIEWER_COOKIE_NAME,
  VIEWER_SESSION_MAX_AGE_SEC,
  type ViewerCookieSession,
} from "@/lib/viewer-auth";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

interface CropBoxShape {
  x: number;
  y: number;
  scale: number;
}

const DEFAULT_CROP_BOX: CropBoxShape = { x: 50, y: 50, scale: 1 };

function normalizeCropBox(raw: { x?: unknown; y?: unknown; scale?: unknown } | null | undefined): CropBoxShape {
  if (!raw || typeof raw !== "object") return DEFAULT_CROP_BOX;
  const x = typeof raw.x === "number" && Number.isFinite(raw.x) ? Math.min(100, Math.max(0, raw.x)) : 50;
  const y = typeof raw.y === "number" && Number.isFinite(raw.y) ? Math.min(100, Math.max(0, raw.y)) : 50;
  const scale =
    typeof raw.scale === "number" && Number.isFinite(raw.scale)
      ? Math.min(5, Math.max(1, raw.scale))
      : 1;
  return { x, y, scale };
}

interface UpstreamViewerUser {
  id: string;
  email: string;
  name: string;
  color: string;
  avatarUrl?: string | null;
  createdAt: string;
  authProvider?: string;
  hasPassword?: boolean;
  vipActive?: boolean;
  tier?: string;
  vipExpiresAt?: string | null;
  vipThemeEnabled?: boolean;
  vipBgUrl?: string | null;
  communityRole?: string;
  voiceBanExpiresAt?: string | null;
  voiceBanReason?: string | null;
  dob?: string | null;
  adultVerified?: boolean;
  gifAllowed?: boolean;
  avatarCrop?: { x?: number; y?: number; scale?: number } | null;
  bgCrop?: { x?: number; y?: number; scale?: number } | null;
  country?: string | null;
  city?: string | null;
  gender?: string | null;
  relationshipStatus?: string | null;
  sexualOrientation?: string | null;
  bio?: string | null;
}

function cleanStr(val: unknown): string {
  return typeof val === "string" ? val.trim() : "";
}

function extractVipFields(user: UpstreamViewerUser) {
  const vipActive = Boolean(user.vipActive);
  const vipThemeEnabled =
    typeof user.vipThemeEnabled === "boolean" ? user.vipThemeEnabled : true;
  const vipExpiresAt =
    typeof user.vipExpiresAt === "string" && user.vipExpiresAt.trim()
      ? user.vipExpiresAt.trim()
      : null;
  const vipBgUrl =
    typeof user.vipBgUrl === "string" && user.vipBgUrl.trim() ? user.vipBgUrl.trim() : null;
  const tier =
    typeof user.tier === "string" && user.tier.trim()
      ? user.tier.trim()
      : vipActive
        ? "vip"
        : "free";
  const communityRole =
    typeof user.communityRole === "string" && user.communityRole.trim()
      ? user.communityRole.trim().toLowerCase()
      : "none";
  const voiceBanExpiresAt =
    typeof user.voiceBanExpiresAt === "string" && user.voiceBanExpiresAt.trim()
      ? user.voiceBanExpiresAt.trim()
      : null;
  const voiceBanReason =
    typeof user.voiceBanReason === "string" && user.voiceBanReason.trim()
      ? user.voiceBanReason.trim()
      : null;
  const dob = typeof user.dob === "string" && user.dob.trim() ? user.dob.trim() : null;
  return {
    ...(typeof user.authProvider === "string" ? { authProvider: user.authProvider } : {}),
    ...(typeof user.hasPassword === "boolean" ? { hasPassword: user.hasPassword } : {}),
    vipActive,
    tier,
    vipExpiresAt,
    vipThemeEnabled,
    vipBgUrl,
    communityRole,
    voiceBanExpiresAt,
    voiceBanReason,
    dob,
    adultVerified: Boolean(user.adultVerified),
    gifAllowed: Boolean(user.gifAllowed),
    avatarCrop: normalizeCropBox(user.avatarCrop),
    bgCrop: normalizeCropBox(user.bgCrop),
    country: cleanStr(user.country),
    city: cleanStr(user.city),
    gender: cleanStr(user.gender),
    relationshipStatus: cleanStr(user.relationshipStatus),
    sexualOrientation: cleanStr(user.sexualOrientation),
    bio: cleanStr(user.bio),
  };
}

function buildForwardHeaders(request: NextRequest, includeContentType = true): Record<string, string> {
  const headers: Record<string, string> = {};
  if (includeContentType) {
    headers["content-type"] = "application/json";
  }
  const cfConnectingIp = request.headers.get("cf-connecting-ip")?.trim();
  const xForwardedFor = request.headers.get("x-forwarded-for")?.trim();
  const xRealIp = request.headers.get("x-real-ip")?.trim();
  const userAgent = request.headers.get("user-agent")?.trim();
  const cfCountry = request.headers.get("cf-ipcountry")?.trim();

  if (cfConnectingIp) {
    headers["cf-connecting-ip"] = cfConnectingIp;
  }
  if (xForwardedFor) {
    headers["x-forwarded-for"] = xForwardedFor;
  } else if (cfConnectingIp || xRealIp) {
    headers["x-forwarded-for"] = (cfConnectingIp || xRealIp) as string;
  }
  if (xRealIp) {
    headers["x-real-ip"] = xRealIp;
  } else if (cfConnectingIp) {
    headers["x-real-ip"] = cfConnectingIp;
  }
  if (userAgent) {
    headers["user-agent"] = userAgent;
  }
  if (cfCountry) {
    headers["cf-ipcountry"] = cfCountry;
  }
  return headers;
}

const FALLBACK_AUTH_CONFIG = {
  turnstileEnabled: false,
  turnstileSiteKey: "",
  googleEnabled: false,
  googleClientId: "",
  forgotPasswordEnabled: true,
  forgotPasswordSmtpReady: false,
};

function attachCookie(response: NextResponse, signed: string, secure: boolean): NextResponse {
  response.cookies.set(VIEWER_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: VIEWER_SESSION_MAX_AGE_SEC,
  });
  return response;
}

function clearCookie(response: NextResponse, secure: boolean): NextResponse {
  response.cookies.set(VIEWER_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  });
  return response;
}

function publicUserFromSession(session: ViewerCookieSession) {
  return {
    id: session.id,
    email: session.email ?? null,
    name: session.name,
    color: session.color,
    avatarUrl: session.avatarUrl ?? null,
    createdAt: session.createdAt,
  };
}

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("action") === "config") {
    try {
      const upstream = await fetch(`${BASE}/api/v1/auth/config`, {
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
      if (!upstream.ok) {
        return NextResponse.json(
          { success: false, data: FALLBACK_AUTH_CONFIG },
          { status: upstream.status, headers: { "cache-control": "no-store" } },
        );
      }
      const json = (await upstream.json().catch(() => null)) as {
        data?: typeof FALLBACK_AUTH_CONFIG;
      } | null;
      return NextResponse.json(
        { success: true, data: json?.data ?? FALLBACK_AUTH_CONFIG },
        { headers: { "cache-control": "no-store" } },
      );
    } catch {
      return NextResponse.json(
        { success: false, data: FALLBACK_AUTH_CONFIG },
        { status: 502, headers: { "cache-control": "no-store" } },
      );
    }
  }

  const secure = isHttpsRequest(request);
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json(
      { success: true, data: { authenticated: false, mode: null, user: null } },
      { headers: { "cache-control": "no-store" } },
    );
  }

  if (session.mode === "user" && session.backendToken) {
    try {
      const upstream = await fetch(`${BASE}/api/v1/auth/me`, {
        cache: "no-store",
        headers: { "x-viewer-token": session.backendToken },
      });
      if (upstream.status === 401) {
        const errBody = (await upstream.json().catch(() => null)) as {
          code?: string;
          message?: string;
        } | null;
        const code = errBody?.code ?? "UNAUTHORIZED";
        const message =
          errBody?.message ?? "Phiên đăng nhập không hợp lệ hoặc đã đăng nhập ở thiết bị khác.";
        const replaced = code === "SESSION_REPLACED";
        return clearCookie(
          NextResponse.json(
            {
              success: false,
              code,
              message,
              data: {
                authenticated: false,
                mode: null,
                user: null,
                sessionReplaced: replaced,
                message: replaced ? message : undefined,
              },
            },
            { status: replaced ? 401 : 200, headers: { "cache-control": "no-store" } },
          ),
          secure,
        );
      }
      if (upstream.ok) {
        const body = (await upstream.json().catch(() => null)) as {
          data?: UpstreamViewerUser;
        } | null;
        if (body?.data) {
          const parsedCreatedAt = Date.parse(body.data.createdAt);
          const cleanAvatar =
            typeof body.data.avatarUrl === "string" && body.data.avatarUrl.trim()
              ? body.data.avatarUrl.trim()
              : null;
          const refreshed: Omit<ViewerCookieSession, "exp"> = {
            mode: "user",
            id: body.data.id,
            email: body.data.email,
            name: body.data.name,
            color: body.data.color,
            avatarUrl: cleanAvatar,
            createdAt: Number.isFinite(parsedCreatedAt) ? parsedCreatedAt : session.createdAt,
            backendToken: session.backendToken,
          };
          const vipFields = extractVipFields(body.data);
          const res = NextResponse.json(
            {
              success: true,
              data: {
                authenticated: true,
                mode: "user",
                user: {
                  ...publicUserFromSession({ ...refreshed, exp: 0 }),
                  ...vipFields,
                },
                ...vipFields,
              },
            },
            { headers: { "cache-control": "no-store" } },
          );
          attachCookie(res, await signViewerCookie(refreshed), secure);
          return res;
        }
      }
    } catch {
      // Backend tam ngung van giu phien tu cookie da ky hop le.
    }
  }

  return NextResponse.json(
    {
      success: true,
      data: {
        authenticated: true,
        mode: session.mode,
        user: publicUserFromSession(session),
      },
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function POST(request: NextRequest) {
  let body: {
    action?: string;
    email?: string;
    password?: string;
    confirmPassword?: string;
    name?: string;
    dob?: string;
    color?: string;
    credential?: string;
    turnstileToken?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 },
    );
  }

  const secure = isHttpsRequest(request);
  const action = body.action ?? "login";
  const forwardHeaders = buildForwardHeaders(request);

  if (action === "guest") {
    try {
      const verifyRes = await fetch(`${BASE}/api/v1/auth/guest-verify`, {
        method: "POST",
        cache: "no-store",
        headers: forwardHeaders,
        body: JSON.stringify({ turnstileToken: body.turnstileToken ?? "" }),
      });
      if (!verifyRes.ok) {
        const err = (await verifyRes.json().catch(() => null)) as {
          code?: string;
          message?: string;
        } | null;
        return NextResponse.json(
          {
            success: false,
            code: err?.code ?? "CAPTCHA_FAILED",
            message: err?.message ?? "Xác minh bảo mật thất bại.",
          },
          { status: verifyRes.status },
        );
      }
    } catch {
      return NextResponse.json(
        { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ xác thực." },
        { status: 502 },
      );
    }

    const guestSession: Omit<ViewerCookieSession, "exp"> = {
      mode: "guest",
      id: "guest",
      name: (body.name?.trim() || "Khách").slice(0, 40),
      color: body.color?.trim() || "brand",
      createdAt: Date.now(),
    };
    const signed = await signViewerCookie(guestSession);
    return attachCookie(
      NextResponse.json({
        success: true,
        data: { authenticated: true, mode: "guest", user: publicUserFromSession({ ...guestSession, exp: 0 }) },
      }),
      signed,
      secure,
    );
  }

  if (action !== "login" && action !== "register" && action !== "google") {
    return NextResponse.json(
      { success: false, code: "INVALID_ACTION", message: "Thao tác xác thực không hợp lệ." },
      { status: 400 },
    );
  }

  const cleanDob = typeof body.dob === "string" && body.dob.trim() ? body.dob.trim() : undefined;
  const upstreamPayload =
    action === "google"
      ? {
          credential: body.credential ?? "",
          turnstileToken: body.turnstileToken ?? "",
        }
      : {
          email: body.email ?? "",
          password: body.password ?? "",
          ...(action === "register" ? { confirmPassword: body.confirmPassword ?? "" } : {}),
          ...(action === "register" && cleanDob ? { dob: cleanDob } : {}),
          name: body.name ?? "",
          color: body.color ?? "brand",
          turnstileToken: body.turnstileToken ?? "",
        };

  try {
    const upstream = await fetch(`${BASE}/api/v1/auth/${action}`, {
      method: "POST",
      cache: "no-store",
      headers: forwardHeaders,
      body: JSON.stringify(upstreamPayload),
    });

    const parsed = (await upstream.json().catch(() => null)) as {
      data?: {
        user?: UpstreamViewerUser;
        token?: string;
      };
      code?: string;
      message?: string;
    } | null;

    if (!upstream.ok || !parsed?.data?.user || !parsed.data.token) {
      return NextResponse.json(
        {
          success: false,
          code: parsed?.code ?? "AUTH_FAILED",
          message: parsed?.message ?? "Đăng nhập thất bại.",
        },
        { status: upstream.status },
      );
    }

    const user = parsed.data.user;
    const createdAt = Date.parse(user.createdAt);
    const cleanAvatar =
      typeof user.avatarUrl === "string" && user.avatarUrl.trim() ? user.avatarUrl.trim() : null;
    const cookiePayload: Omit<ViewerCookieSession, "exp"> = {
      mode: "user",
      id: user.id,
      email: user.email,
      name: user.name,
      color: user.color,
      avatarUrl: cleanAvatar,
      createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
      backendToken: parsed.data.token,
    };
    const vipFields = extractVipFields(user);
    const signed = await signViewerCookie(cookiePayload);

    return attachCookie(
      NextResponse.json({
        success: true,
        data: {
          authenticated: true,
          mode: "user",
          user: {
            ...publicUserFromSession({ ...cookiePayload, exp: 0 }),
            ...vipFields,
          },
          ...vipFields,
        },
      }),
      signed,
      secure,
    );
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ xác thực." },
      { status: 502 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (!session) {
    return NextResponse.json(
      { success: false, code: "UNAUTHORIZED", message: "Chưa đăng nhập." },
      { status: 401 },
    );
  }

  let body: { name?: string; color?: string; avatarUrl?: string | null };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu không hợp lệ." },
      { status: 400 },
    );
  }

  let nextName = (body.name?.trim() || session.name).slice(0, 40);
  let nextColor = body.color?.trim() || session.color;
  const clearAvatar = body.avatarUrl === "" || body.avatarUrl === null;
  let nextAvatarUrl: string | null = clearAvatar ? null : (session.avatarUrl ?? null);
  let updatedExtras: Record<string, unknown> = {};

  if (session.mode === "user" && session.backendToken) {
    try {
      const upstream = await fetch(`${BASE}/api/v1/auth/profile`, {
        method: "PUT",
        cache: "no-store",
        headers: {
          "content-type": "application/json",
          "x-viewer-token": session.backendToken,
        },
        body: JSON.stringify({
          name: nextName,
          color: nextColor,
          ...(clearAvatar ? { avatarUrl: "" } : {}),
        }),
      });
      if (!upstream.ok) {
        const err = await upstream.json().catch(() => null);
        return NextResponse.json(
          {
            success: false,
            code: err?.code ?? "UPDATE_FAILED",
            message: err?.message ?? "Không cập nhật được hồ sơ.",
          },
          { status: upstream.status },
        );
      }
      const updatedJson = (await upstream.json().catch(() => null)) as {
        data?: UpstreamViewerUser;
      } | null;
      if (updatedJson?.data) {
        if (typeof updatedJson.data.name === "string" && updatedJson.data.name.trim()) {
          nextName = updatedJson.data.name.trim().slice(0, 40);
        }
        if (typeof updatedJson.data.color === "string" && updatedJson.data.color.trim()) {
          nextColor = updatedJson.data.color.trim();
        }
        nextAvatarUrl =
          typeof updatedJson.data.avatarUrl === "string" && updatedJson.data.avatarUrl.trim()
            ? updatedJson.data.avatarUrl.trim()
            : null;
        updatedExtras = extractVipFields(updatedJson.data);
      }
    } catch {
      return NextResponse.json(
        { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ." },
        { status: 502 },
      );
    }
  }

  const nextPayload: Omit<ViewerCookieSession, "exp"> = {
    mode: session.mode,
    id: session.id,
    ...(session.email ? { email: session.email } : {}),
    name: nextName,
    color: nextColor,
    avatarUrl: nextAvatarUrl,
    createdAt: session.createdAt,
    ...(session.backendToken ? { backendToken: session.backendToken } : {}),
  };
  const signed = await signViewerCookie(nextPayload);
  return attachCookie(
    NextResponse.json({
      success: true,
      data: {
        authenticated: true,
        mode: session.mode,
        user: {
          ...publicUserFromSession({ ...nextPayload, exp: 0 }),
          ...updatedExtras,
        },
        ...updatedExtras,
      },
    }),
    signed,
    isHttpsRequest(request),
  );
}

export async function PUT(request: NextRequest) {
  return PATCH(request);
}

export async function DELETE(request: NextRequest) {
  const secure = isHttpsRequest(request);
  return clearCookie(NextResponse.json({ success: true, data: { authenticated: false } }), secure);
}
