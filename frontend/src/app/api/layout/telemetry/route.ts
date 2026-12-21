import { NextResponse, type NextRequest } from "next/server";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export async function POST(request: NextRequest) {
  try {
    const body = await request.text();
    await fetch(`${BASE}/api/v1/layout/telemetry`, {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/json" },
      body,
    });
  } catch {
    // Khong lam gian doan giao dien nguoi xem khi telemetry loi.
  }
  return NextResponse.json({ success: true });
}
