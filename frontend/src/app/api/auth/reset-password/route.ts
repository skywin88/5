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
  let body: {
    email?: string;
    otp?: string;
    code?: string;
    newPassword?: string;
    password?: string;
    confirmPassword?: string;
  };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { success: false, code: "INVALID_BODY", message: "Dữ liệu gửi lên không hợp lệ." },
      { status: 400 },
    );
  }

  try {
    const cleanOtp =
      typeof body.otp === "string"
        ? body.otp.trim()
        : typeof body.code === "string"
          ? body.code.trim()
          : "";
    const nextPassword =
      typeof body.newPassword === "string"
        ? body.newPassword
        : typeof body.password === "string"
          ? body.password
          : "";

    const upstream = await fetch(`${BASE}/api/v1/auth/reset-password`, {
      method: "POST",
      cache: "no-store",
      headers: buildForwardHeaders(request),
      body: JSON.stringify({
        email: typeof body.email === "string" ? body.email.trim() : "",
        otp: cleanOtp,
        newPassword: nextPassword,
        confirmPassword: typeof body.confirmPassword === "string" ? body.confirmPassword : "",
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
          code: parsed?.code ?? "RESET_PASSWORD_FAILED",
          message: parsed?.message ?? "Không thể đặt lại mật khẩu. Vui lòng kiểm tra mã OTP và thử lại.",
        },
        { status: upstream.status, headers: { "cache-control": "no-store" } },
      );
    }

    return NextResponse.json(
      {
        success: true,
        message: parsed?.message ?? "Đặt lại mật khẩu thành công! Vui lòng đăng nhập lại.",
        data: parsed?.data ?? { reset: true },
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
