import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";

import { ADMIN_COOKIE_NAME, verifyAdminCookie } from "@/lib/admin-auth";

export const maxDuration = 300;

/**
 * Cau noi toi cac endpoint quan tri cua backend, chuyen tiep xac thuc tu cookie HttpOnly.
 */

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

function clientAddress(request: NextRequest): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim() || null;
  return request.headers.get("x-real-ip")?.trim() || null;
}

function cleanHeaderToken(raw: string | null): string | null {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed || trimmed === "cookie-session") return null;
  return trimmed;
}

function shouldRevalidatePublicLayout(path: string[]): boolean {
  const joined = path.join("/").toLowerCase();
  const normalized = joined.startsWith("v2/") ? joined.slice(3) : joined;

  // Khong revalidate voi probe/scan/verify/backup, moderation phong xem chung, chat/forum va ho tro/nguoi dung.
  if (
    normalized.includes("/probe") ||
    normalized.endsWith("probe") ||
    normalized.includes("scan-links") ||
    normalized.includes("verify") ||
    normalized.includes("backup/") ||
    normalized.startsWith("studio/draft") ||
    normalized.startsWith("rooms") ||
    normalized.startsWith("community/") ||
    (normalized.startsWith("users/") && !normalized.startsWith("users/notices")) ||
    normalized.startsWith("rbac") ||
    normalized.startsWith("analytics")
  ) {
    return false;
  }

  return (
    normalized.startsWith("studio") ||
    normalized.startsWith("site-config") ||
    normalized.startsWith("ads") ||
    normalized.startsWith("sources") ||
    normalized.startsWith("cms/") ||
    normalized.startsWith("movies") ||
    normalized.startsWith("short-dramas") ||
    normalized.startsWith("audio") ||
    normalized.startsWith("adult") ||
    normalized.startsWith("tv") ||
    normalized.startsWith("streaming/nodes") ||
    normalized.startsWith("streaming/player") ||
    normalized.startsWith("ops/seo") ||
    normalized.startsWith("ops/firewall") ||
    normalized.startsWith("tmdb/logos") ||
    normalized.startsWith("users/notices") ||
    normalized.startsWith("cache/purge") ||
    normalized.startsWith("crawl") ||
    normalized.startsWith("settings")
  );
}

async function forward(request: NextRequest, path: string[], method: string) {
  const target = `${BASE}/api/v1/admin/${path.map(encodeURIComponent).join("/")}${request.nextUrl.search}`;
  const cookieSession = await verifyAdminCookie(request.cookies.get(ADMIN_COOKIE_NAME)?.value);
  const explicitToken = cleanHeaderToken(request.headers.get("x-admin-token"));
  const explicitSession = cleanHeaderToken(request.headers.get("x-admin-session"));
  const token = explicitToken ?? cookieSession?.backendToken ?? null;
  const sessionToken = cookieSession?.backendSession ?? explicitSession ?? null;

  if (!token && !sessionToken) {
    return NextResponse.json(
      { success: false, status: 401, code: "UNAUTHORIZED", message: "Chưa đăng nhập quản trị." },
      { status: 401 },
    );
  }

  const address = clientAddress(request);
  const cfIp = request.headers.get("cf-connecting-ip")?.trim() ?? "";
  const realIp = request.headers.get("x-real-ip")?.trim() ?? "";
  const agent = request.headers.get("user-agent");
  const incomingType = request.headers.get("content-type") ?? "";
  const lowerType = incomingType.toLowerCase();
  const isMultipart = lowerType.includes("multipart/form-data");
  const isJsonOrText =
    lowerType === "" || lowerType.includes("application/json") || lowerType.startsWith("text/");

  let body: BodyInit | undefined;
  let useStreamDuplex = false;
  if (method !== "GET" && method !== "HEAD") {
    if (isMultipart || !isJsonOrText) {
      if (request.body) {
        body = request.body;
        useStreamDuplex = true;
      }
    } else {
      const text = await request.text();
      body = text.length > 0 ? text : undefined;
    }
  }

  try {
    const isLongAudioTask =
      path.includes("audio") && (path.includes("sync") || path.includes("refresh"));
    const timeoutMs = isMultipart ? 290_000 : isLongAudioTask ? 240_000 : 90_000;
    const fetchInit: RequestInit & { duplex?: "half" } = {
      method,
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "content-type": isMultipart || !isJsonOrText ? incomingType : "application/json",
        ...(token ? { "x-admin-token": token } : {}),
        ...(sessionToken ? { "x-admin-session": sessionToken } : {}),
        ...(address ? { "x-forwarded-for": address } : {}),
        ...(cfIp ? { "cf-connecting-ip": cfIp } : {}),
        ...(realIp ? { "x-real-ip": realIp } : {}),
        ...(agent ? { "user-agent": agent } : {}),
      },
      body,
      ...(useStreamDuplex ? { duplex: "half" as const } : {}),
    };
    const response = await fetch(target, fetchInit);

    const responseType = response.headers.get("content-type") ?? "application/json; charset=utf-8";
    const headers: Record<string, string> = {
      "content-type": responseType,
      "cache-control": "no-store",
    };
    const disposition = response.headers.get("content-disposition");
    if (disposition) {
      headers["content-disposition"] = disposition;
    }

    if (method !== "GET" && method !== "HEAD" && response.ok && shouldRevalidatePublicLayout(path)) {
      try {
        revalidatePath("/", "layout");
        const joined = path.join("/").toLowerCase();
        const normalized = joined.startsWith("v2/") ? joined.slice(3) : joined;
        if (normalized.startsWith("adult")) {
          revalidatePath("/phim18");
          revalidatePath("/phim18/clip-ngan");
          revalidatePath("/phim18/video");
          revalidatePath("/phim18/hentai");
          revalidatePath("/phim18/moi");
        }
      } catch {
        // Bo qua neu goi ngoai ngu canh request Next.js.
      }
    }

    return new NextResponse(
      response.status === 204 || response.status === 304 ? null : response.body,
      {
        status: response.status,
        headers,
      },
    );
  } catch {
    return NextResponse.json(
      { success: false, status: 502, code: "UPSTREAM_ERROR", message: "Không kết nối được tới API." },
      { status: 502 },
    );
  }
}

type Params = { params: Promise<{ path: string[] }> };

export async function GET(request: NextRequest, { params }: Params) {
  return forward(request, (await params).path, "GET");
}

export async function POST(request: NextRequest, { params }: Params) {
  return forward(request, (await params).path, "POST");
}

export async function PUT(request: NextRequest, { params }: Params) {
  return forward(request, (await params).path, "PUT");
}

export async function PATCH(request: NextRequest, { params }: Params) {
  return forward(request, (await params).path, "PATCH");
}

export async function DELETE(request: NextRequest, { params }: Params) {
  return forward(request, (await params).path, "DELETE");
}
