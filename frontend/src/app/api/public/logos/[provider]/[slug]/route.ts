import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { toInternalProvider } from "@/lib/provider-server-alias";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ provider: string; slug: string }> };

export async function GET(_request: NextRequest, context: Params) {
  const { provider, slug } = await context.params;
  const internalProvider = toInternalProvider(provider);
  try {
    const target = `${BASE}/api/v1/public/logos/${encodeURIComponent(internalProvider)}/${encodeURIComponent(slug)}`;
    const res = await fetch(target, { cache: "no-store", signal: AbortSignal.timeout(4500) });
    const rawText = await res.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      const status = (parsed as { data?: { status?: string } } | null)?.data?.status;
      return NextResponse.json(maskPublicPayload(parsed), {
        status: res.status,
        headers: {
          "cache-control":
            res.ok && status !== "missing"
              ? "public, max-age=3600, stale-while-revalidate=86400"
              : "no-store",
        },
      });
    } catch {
      return new NextResponse(rawText, {
        status: res.status,
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
  } catch {
    return NextResponse.json(
      { success: false, message: "Không phân giải được logo tiêu đề." },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
