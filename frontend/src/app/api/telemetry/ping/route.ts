import { NextResponse, type NextRequest } from "next/server";

import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

const DEGRADED_FALLBACK = {
  success: true,
  data: {
    strikes: 0,
    maxStrikes: 5,
    remaining: 5,
    banned: false,
    expiresAt: null,
    degraded: true,
  },
};

function buildTelemetryHeaders(request: NextRequest): Record<string, string> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json",
  };
  const cfIp = request.headers.get("cf-connecting-ip");
  const realIp = request.headers.get("x-real-ip");
  const forwardedFor = request.headers.get("x-forwarded-for");
  const userAgent = request.headers.get("user-agent");

  if (cfIp) headers["cf-connecting-ip"] = cfIp;
  if (realIp) headers["x-real-ip"] = realIp;
  if (forwardedFor) headers["x-forwarded-for"] = forwardedFor;
  if (userAgent) headers["user-agent"] = userAgent;

  return headers;
}

/** Proxy cung goc chuyen tiep tin hieu strike / heartbeat va IP goc cua nguoi xem toi backend. */
export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const payload = rawBody.trim() ? rawBody : "{}";
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/layout/ping`, {
      method: "POST",
      cache: "no-store",
      headers: buildTelemetryHeaders(request),
      body: payload,
      signal: AbortSignal.timeout(2500),
    });

    const text = await upstream.text();
    try {
      const json = JSON.parse(text) as unknown;
      return NextResponse.json(json, {
        status: upstream.status,
        headers: { "cache-control": "no-store, no-cache, must-revalidate" },
      });
    } catch {
      return NextResponse.json(DEGRADED_FALLBACK, {
        status: 200,
        headers: { "cache-control": "no-store" },
      });
    }
  } catch {
    return NextResponse.json(DEGRADED_FALLBACK, {
      status: 200,
      headers: { "cache-control": "no-store" },
    });
  }
}
