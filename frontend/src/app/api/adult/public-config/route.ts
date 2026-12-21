import { NextResponse } from "next/server";

import { DEFAULT_PUBLIC_ADULT_CONFIG, normalizePublicAdultConfig } from "@/lib/adult-gate";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

const ADULT_RESPONSE_HEADERS = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
} as const;

export async function GET() {
  try {
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/adult/public-config`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!upstream.ok) {
      return NextResponse.json(
        { success: false, data: { ...DEFAULT_PUBLIC_ADULT_CONFIG } },
        { status: 200, headers: ADULT_RESPONSE_HEADERS },
      );
    }
    const json = (await upstream.json().catch(() => null)) as { data?: unknown } | unknown;
    const rawConfig =
      json && typeof json === "object" && "data" in json
        ? (json as { data?: unknown }).data
        : json;
    return NextResponse.json(
      { success: true, data: normalizePublicAdultConfig(rawConfig) },
      { headers: ADULT_RESPONSE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      { success: false, data: { ...DEFAULT_PUBLIC_ADULT_CONFIG } },
      { status: 200, headers: ADULT_RESPONSE_HEADERS },
    );
  }
}
