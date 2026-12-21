"use client";

export const MAX_COMMUNITY_GIF_BYTES = 5 * 1024 * 1024;

const BACKEND_MEDIA_PREFIX = "/api/v1/community/media/";
const PROXY_MEDIA_PREFIX = "/api/community/media/";
const SAFE_GIF_FILE_RE = /^[a-zA-Z0-9_-]+\.gif$/;

function extractCommunityGifFileName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let fileName = "";
  if (trimmed.startsWith(BACKEND_MEDIA_PREFIX)) {
    fileName = trimmed.slice(BACKEND_MEDIA_PREFIX.length);
  } else if (trimmed.startsWith(PROXY_MEDIA_PREFIX)) {
    fileName = trimmed.slice(PROXY_MEDIA_PREFIX.length);
  } else {
    return null;
  }

  return SAFE_GIF_FILE_RE.test(fileName) ? fileName : null;
}

/**
 * Chuan hoa duong dan GIF ve dinh dang backend yeu cau (/api/v1/community/media/*.gif).
 */
export function toBackendCommunityGifUrl(raw: unknown): string | null {
  const fileName = extractCommunityGifFileName(raw);
  return fileName ? `${BACKEND_MEDIA_PREFIX}${fileName}` : null;
}

/**
 * Chuyen duong dan GIF cong dong sang proxy cung goc cua Next.js (/api/community/media/*.gif)
 * de trinh duyet tai anh an toan ma khong goi truc tiep backend.
 */
export function toBrowserCommunityGifUrl(raw: unknown): string | null {
  const fileName = extractCommunityGifFileName(raw);
  return fileName ? `${PROXY_MEDIA_PREFIX}${fileName}` : null;
}

/**
 * Tai tep GIF cong dong len server (chi danh cho Dieu phoi vien Mod / Quan tri vien)
 * va tra ve duong dan chuan de dinh kem vao tin nhan hoac binh luan.
 */
export async function uploadCommunityGif(file: File): Promise<string> {
  const lowerName = file.name.toLowerCase();
  const mime = file.type.trim().toLowerCase();
  if (mime && mime !== "image/gif" && !lowerName.endsWith(".gif")) {
    throw new Error("Chỉ chấp nhận tệp ảnh động định dạng GIF (.gif).");
  }
  if (!mime && !lowerName.endsWith(".gif")) {
    throw new Error("Chỉ chấp nhận tệp ảnh động định dạng GIF (.gif).");
  }
  if (file.size <= 0) {
    throw new Error("Tệp GIF trống hoặc không hợp lệ.");
  }
  if (file.size > MAX_COMMUNITY_GIF_BYTES) {
    throw new Error("Ảnh GIF không được vượt quá 5 MB.");
  }

  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/community/chat/gif", {
    method: "POST",
    body: formData,
    cache: "no-store",
  });

  const json = (await res.json().catch(() => null)) as {
    success?: boolean;
    message?: string;
    data?: { url?: unknown } | null;
  } | null;

  if (!res.ok || json?.success === false) {
    throw new Error(json?.message?.trim() || `Tải ảnh GIF thất bại (HTTP ${res.status}).`);
  }

  const normalizedUrl = toBackendCommunityGifUrl(json?.data?.url);
  if (!normalizedUrl) {
    throw new Error("Máy chủ không trả về đường dẫn ảnh GIF hợp lệ.");
  }
  return normalizedUrl;
}
