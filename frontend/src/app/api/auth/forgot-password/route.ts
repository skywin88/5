import { NextResponse, type NextRequest } from "next/server";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

function buildForwardHeaders(request: NextRequest): Record<string, string> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const cfConnectingIp = request.headers.get("cf-connecting-ip")?.trim();
  const xForwardedFor = request.headers.get("x-forwarded-for")?.trim();
  const xRealIp = request.headers.get("x-real-ip")?.trim();
  const userAgent = request.headers.get("user-agent")?.trim();
  const cfCountry = request.headers.get("cf-ipcountry")?.trim();

  if (cfConnectingIp) headers["cf-connecting-ip"] = cfConnectingIp;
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
  if (userAgent) headers["user-agent"] = userAgent;
  if (cfCountry) headers["cf-ipcountry"] = cfCountry;
  return headers;
}

export async function POST(request: NextRequest) {
  let body: { email?: string; turnstileToken?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    const upstream = await fetch(`${BASE}/api/v1/auth/forgot-password`, {
      method: "POST",
      cache: "no-store",
      headers: buildForwardHeaders(request),
      body: JSON.stringify({
        email: typeof body.email === "string" ? body.email.trim() : "",
        turnstileToken: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
      }),
    });

    const parsed = (await upstream.json().catch(() => null)) as {
      success?: boolean;
      code?: string;
      message?: string;
      data?: unknown;
    } | null;

    if (!upstream.ok) {
      return NextResponse.json(
        {
          success: false,
          code: parsed?.code ?? "FORGOT_PASSWORD_FAILED",
          message:
            parsed?.message ??
            (upstream.status === 403 || upstream.status === 503
              ? "Tính năng quên mật khẩu qua email hiện chưa sẵn sàng. Vui lòng liên hệ Hỗ trợ hoặc Quản trị viên để được cấp lại mật khẩu."
              : "Không thể gửi mã OTP. Vui lòng thử lại."),
        },
        { status: upstream.status, headers: { "cache-control": "no-store" } },
      );
    }

    return NextResponse.json(
      {
        success: true,
        message:
          parsed?.message ??
          "Mã OTP gồm 6 chữ số đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư.",
        data: parsed?.data ?? { sent: true },
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ xác thực." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
