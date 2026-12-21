import { NextResponse, type NextRequest } from "next/server";

import { maskPublicPayload } from "@/lib/opaque-url";
import { toInternalProvider } from "@/lib/provider-server-alias";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

export const dynamic = "force-dynamic";

function normalizeLibraryBody(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return raw;
    const obj = parsed as Record<string, unknown>;
    const mapList = (list: unknown): unknown =>
      Array.isArray(list)
        ? list.map((item) => {
            if (!item || typeof item !== "object" || Array.isArray(item)) return item;
            const entry = item as Record<string, unknown>;
            if (typeof entry.provider === "string" && entry.provider.trim()) {
              return { ...entry, provider: toInternalProvider(entry.provider) };
            }
            return entry;
          })
        : list;
    return JSON.stringify({
      ...obj,
      ...(obj.favorites !== undefined ? { favorites: mapList(obj.favorites) } : {}),
      ...(obj.history !== undefined ? { history: mapList(obj.history) } : {}),
      ...(typeof obj.provider === "string" && obj.provider.trim()
        ? { provider: toInternalProvider(obj.provider) }
        : {}),
    });
  } catch {
    return raw;
  }
}

async function forwardLibrary(request: NextRequest, method: "GET" | "PUT") {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (!session || session.mode !== "user" || !session.backendToken) {
    return NextResponse.json(
      { success: false, code: "UNAUTHORIZED", message: "Chỉ tài khoản đã đăng ký mới đồng bộ thư viện." },
      { status: 401 },
    );
  }

  try {
    const body = method === "PUT" ? normalizeLibraryBody(await request.text()) : undefined;
    const upstream = await fetch(`${BASE}/api/v1/auth/library`, {
      method,
      cache: "no-store",
      headers: {
        "content-type": "application/json",
        "x-viewer-token": session.backendToken,
      },
      body,
    });

    const rawText = await upstream.text();
    try {
      const parsed = JSON.parse(rawText) as unknown;
      return NextResponse.json(maskPublicPayload(parsed), {
        status: upstream.status,
        headers: { "cache-control": "no-store" },
      });
    } catch {
      return new NextResponse(rawText, {
        status: upstream.status,
        headers: {
          "content-type": upstream.headers.get("content-type") ?? "application/json; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }
  } catch {
    return NextResponse.json(
      { success: false, code: "UPSTREAM_ERROR", message: "Không kết nối được tới máy chủ." },
      { status: 502 },
    );
  }
}

export async function GET(request: NextRequest) {
  return forwardLibrary(request, "GET");
}

export async function PUT(request: NextRequest) {
  return forwardLibrary(request, "PUT");
}
