import { NextResponse, type NextRequest } from "next/server";

import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_FILE_RE = /^[a-zA-Z0-9._-]+$/;
const ALLOWED_RASTER_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ file: string }> },
) {
  const { file } = await params;
  if (!file || file === "." || file === ".." || !SAFE_FILE_RE.test(file)) {
    return new NextResponse("Tên tệp ảnh đại diện không hợp lệ.", { status: 400 });
  }

  try {
    const upstream = await fetch(
      `${INTERNAL_API_BASE}/api/v1/auth/avatar/${encodeURIComponent(file)}`,
      { cache: "no-store" },
    );

    if (!upstream.ok) {
      return new NextResponse(null, { status: upstream.status });
    }

    const rawType = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (!ALLOWED_RASTER_TYPES.has(rawType)) {
      return new NextResponse("Định dạng ảnh không hợp lệ.", { status: 415 });
    }

    const headers = new Headers();
    headers.set("content-type", rawType);
    headers.set("cache-control", "public, max-age=2592000");
    headers.set("x-content-type-options", "nosniff");

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) headers.set("content-length", contentLength);

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch {
    return new NextResponse("Không tải được ảnh đại diện từ máy chủ.", { status: 502 });
  }
}
