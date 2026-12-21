import { NextResponse } from "next/server";

import { errorMessage } from "@/lib/api";
import { fetchMaskedTvChannels } from "@/lib/tv-channels";

export const dynamic = "force-dynamic";

/** Proxy cung goc lay danh sach kenh truyen hinh da che URL goc cho Phong xem chung. */
export async function GET() {
  try {
    const channels = await fetchMaskedTvChannels();
    return NextResponse.json(
      { success: true, data: channels },
      { headers: { "cache-control": "public, max-age=180, stale-while-revalidate=600" } },
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        code: "TV_CHANNELS_FAILED",
        message: errorMessage(error),
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
