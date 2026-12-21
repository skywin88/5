import { NextResponse, type NextRequest } from "next/server";

import {
  ADULT_GATE_COOKIE_NAME,
  ADULT_GATE_PERSIST_DAYS,
  ADULT_GATE_PERSIST_MAX_AGE_SEC,
  readAdultGateState,
  sanitizeNeutralExitUrl,
  signAdultGateCookie,
  verifyAdultGateCookie,
} from "@/lib/adult-gate";
import {
  buildViewerForwardHeaders,
  INTERNAL_API_BASE,
  isHttpsRequest,
} from "@/lib/proxy-headers";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

const ADULT_HEADERS = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
} as const;

function attachGateCookie(
  response: NextResponse,
  signed: string,
  maxAgeSec: number,
  secure: boolean,
): NextResponse {
  response.cookies.set(ADULT_GATE_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: maxAgeSec,
  });
  return response;
}

function clearGateCookie(response: NextResponse, secure: boolean): NextResponse {
  response.cookies.set(ADULT_GATE_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure,
    path: "/",
    maxAge: 0,
  });
  return response;
}

export async function GET(request: NextRequest) {
  const state = await readAdultGateState({
    rawViewerCookie: request.cookies.get(VIEWER_COOKIE_NAME)?.value,
    rawGateCookie: request.cookies.get(ADULT_GATE_COOKIE_NAME)?.value,
    baseUrl: INTERNAL_API_BASE,
  });

  return NextResponse.json(
    {
      success: true,
      data: {
        enabled: state.enabled,
        authenticated: state.authenticated,
        gateValid: state.gateValid,
        dobOnFile: state.dobOnFile,
        needsDob: state.needsDob,
        neutralExitUrl: state.neutralExitUrl,
        rtaLabel: state.rtaLabel,
        quickExitEscEnabled: state.quickExitEscEnabled,
      },
    },
    { headers: ADULT_HEADERS },
  );
}

export async function POST(request: NextRequest) {
  const secure = isHttpsRequest(request);
  const viewerSession = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);

  if (!viewerSession || viewerSession.mode !== "user" || !viewerSession.backendToken) {
    return NextResponse.json(
      {
        success: false,
        code: "UNAUTHORIZED",
        message: "Vui lòng đăng nhập tài khoản thành viên để xác minh độ tuổi.",
      },
      { status: 401, headers: ADULT_HEADERS },
    );
  }

  let body: { dob?: unknown; selfDeclaredAdult?: unknown };
  try {
    body = (await request.json()) as { dob?: unknown; selfDeclaredAdult?: unknown };
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400, headers: ADULT_HEADERS },
    );
  }

  const cleanDob = typeof body.dob === "string" ? body.dob.trim() : undefined;
  const selfDeclaredAdult = body.selfDeclaredAdult === true;

  if (!selfDeclaredAdult) {
    return NextResponse.json(
      {
        success: false,
        code: "SELF_DECLARATION_REQUIRED",
        message: "Bạn cần xác nhận đã đủ 18 tuổi trước khi tiếp tục.",
      },
      { status: 400, headers: ADULT_HEADERS },
    );
  }

  try {
    const forwardHeaders = await buildViewerForwardHeaders(request, {
      "content-type": "application/json",
      accept: "application/json",
    });

    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/adult/gate/confirm`, {
      method: "POST",
      cache: "no-store",
      headers: forwardHeaders,
      body: JSON.stringify({
        ...(cleanDob ? { dob: cleanDob } : {}),
        selfDeclaredAdult,
      }),
      signal: AbortSignal.timeout(5000),
    });

    const parsed = (await upstream.json().catch(() => null)) as {
      data?: Record<string, unknown>;
      code?: string;
      message?: string;
    } | null;
    const payload =
      parsed && typeof parsed === "object" && "data" in parsed && parsed.data && typeof parsed.data === "object"
        ? parsed.data
        : (parsed as Record<string, unknown> | null);

    if (!upstream.ok) {
      return NextResponse.json(
        {
          success: false,
          code: parsed?.code ?? "ADULT_GATE_DENIED",
          message: parsed?.message ?? "Không đủ điều kiện truy cập khu vực 18+.",
        },
        { status: upstream.status, headers: ADULT_HEADERS },
      );
    }

    const rawGateToken =
      payload?.backendGateToken ?? payload?.gateToken ?? payload?.token;
    const backendGateToken = typeof rawGateToken === "string" ? rawGateToken.trim() : "";

    if (!backendGateToken) {
      return NextResponse.json(
        {
          success: false,
          code: "GATE_TOKEN_MISSING",
          message: "Máy chủ xác minh không trả về phiên hợp lệ.",
        },
        { status: 502, headers: ADULT_HEADERS },
      );
    }

    // Option A: giu cookie xac minh 18+ trong 10 nam de chi hoi nguoi dung mot lan duy nhat.
    const maxAgeSec = ADULT_GATE_PERSIST_MAX_AGE_SEC;
    const neutralExitUrl = sanitizeNeutralExitUrl(payload?.neutralExitUrl);
    const signed = await signAdultGateCookie(
      {
        userId: viewerSession.id,
        backendGateToken,
        exp: Date.now() + maxAgeSec * 1000,
      },
      ADULT_GATE_PERSIST_DAYS,
    );

    const response = NextResponse.json(
      {
        success: true,
        data: {
          authenticated: true,
          gateValid: true,
          neutralExitUrl,
        },
      },
      { headers: ADULT_HEADERS },
    );
    return attachGateCookie(response, signed, maxAgeSec, secure);
  } catch {
    return NextResponse.json(
      {
        success: false,
        code: "UPSTREAM_ERROR",
        message: "Không kết nối được tới máy chủ xác minh 18+.",
      },
      { status: 502, headers: ADULT_HEADERS },
    );
  }
}

export async function DELETE(request: NextRequest) {
  const secure = isHttpsRequest(request);
  const viewerSession = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  const gateCookie =
    viewerSession && viewerSession.mode === "user"
      ? await verifyAdultGateCookie(
          request.cookies.get(ADULT_GATE_COOKIE_NAME)?.value,
          viewerSession.id,
        )
      : null;

  try {
    if (viewerSession?.mode === "user" && viewerSession.backendToken) {
      const headers = await buildViewerForwardHeaders(request, {
        ...(gateCookie?.backendGateToken ? { "x-adult-gate": gateCookie.backendGateToken } : {}),
      });
      await fetch(`${INTERNAL_API_BASE}/api/v1/adult/gate/exit`, {
        method: "POST",
        cache: "no-store",
        headers,
        signal: AbortSignal.timeout(2000),
      }).catch(() => undefined);
    }
  } catch {
    // Best-effort thong bao backend khi thoat cong 18+.
  }

  return clearGateCookie(
    NextResponse.json(
      {
        success: true,
        data: {
          authenticated: Boolean(viewerSession?.mode === "user"),
          gateValid: false,
        },
      },
      { headers: ADULT_HEADERS },
    ),
    secure,
  );
}
