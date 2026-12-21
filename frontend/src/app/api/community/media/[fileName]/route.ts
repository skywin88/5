import { NextResponse, type NextRequest } from "next/server";

import { INTERNAL_API_BASE } from "@/lib/proxy-headers";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const SAFE_GIF_FILE_RE = /^[a-zA-Z0-9_-]+\.gif$/;

type RouteContext = { params: Promise<{ fileName: string }> };

/**
 * Proxy GET /api/community/media/[fileName] -> backend /api/v1/community/media/[fileName].
 * Chi cho phep ten tep GIF an toan va stream nhi phan image/gif kem cache 1 ngay.
 */
export async function GET(_request: NextRequest, { params }: RouteContext) {
  const { fileName } = await params;
  if (!fileName || !SAFE_GIF_FILE_RE.test(fileName)) {
    return new NextResponse("Tên tệp GIF không hợp lệ.", { status: 400 });
  }

  try {
    const upstream = await fetch(
      `${INTERNAL_API_BASE}/api/v1/community/media/${encodeURIComponent(fileName)}`,
      { cache: "no-store" },
    );

    if (!upstream.ok) {
      return new NextResponse(null, { status: upstream.status });
    }

    const rawType = upstream.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
    if (rawType && rawType !== "image/gif") {
      return new NextResponse("Định dạng tệp phương tiện không hợp lệ.", { status: 415 });
    }

    const headers = new Headers();
    headers.set("content-type", "image/gif");
    headers.set("cache-control", "public, max-age=86400");
    headers.set("x-content-type-options", "nosniff");

    const contentLength = upstream.headers.get("content-length");
    if (contentLength) {
      headers.set("content-length", contentLength);
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch {
    return new NextResponse("Không tải được tệp GIF cộng đồng từ máy chủ.", { status: 502 });
  }
}
