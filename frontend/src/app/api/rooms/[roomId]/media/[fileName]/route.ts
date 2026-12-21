import { NextResponse, type NextRequest } from "next/server";

import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const dynamic = "force-dynamic";

const SAFE_ROOM_ID = /^[A-Za-z0-9]{1,32}$/;
const SAFE_ROOM_MEDIA_FILE = /^[a-zA-Z0-9_-]+\.(?:gif|png|jpe?g|webp)$/i;

type RouteContext = { params: Promise<{ roomId: string; fileName: string }> };

/**
 * Proxy cung goc phuc vu tep anh (GIF/PNG/JPG/WebP) da tai len trong phong xem chung.
 */
export async function GET(_request: NextRequest, { params }: RouteContext) {
  const { roomId, fileName } = await params;
  const cleanRoomId = roomId.trim();
  const cleanFileName = fileName.trim();

  if (!SAFE_ROOM_ID.test(cleanRoomId) || !SAFE_ROOM_MEDIA_FILE.test(cleanFileName)) {
    return NextResponse.json(
      {
        success: false,
        status: 400,
        code: "INVALID_MEDIA_PATH",
        message: "Đường dẫn tệp ảnh không hợp lệ.",
      },
      { status: 400, headers: { "cache-control": "no-store" } },
    );
  }

  const target = `${INTERNAL_API_BASE}/api/v1/rooms/${encodeURIComponent(cleanRoomId)}/media/${encodeURIComponent(cleanFileName)}`;

  try {
    const upstream = await fetch(target, {
      method: "GET",
      cache: "no-store",
    });

    if (!upstream.ok) {
      return new NextResponse(await upstream.text(), {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    const contentType = upstream.headers.get("content-type") || "image/gif";
    const cacheControl = upstream.headers.get("cache-control") || "public, max-age=604800";

    return new NextResponse(upstream.body, {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": cacheControl,
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        status: 502,
        code: "UPSTREAM_ERROR",
        message: "Không tải được tệp GIF từ máy chủ phòng xem chung.",
      },
      { status: 502, headers: { "cache-control": "no-store" } },
    );
  }
}
