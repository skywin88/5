/**
 * Kiem tra URL an toan cho creative/tracking quang cao (chi chap nhan http/https,
 * tuy chon cho phep duong dan tuong doi noi bo "/...").
 */
export function isSafeHttpUrl(
  url: string | null | undefined,
  options?: { allowRelative?: boolean },
): string | null {
  if (!url) return null;
  const trimmed = url.trim();
  if (!trimmed || /[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  if (
    options?.allowRelative !== false &&
    trimmed.startsWith("/") &&
    !trimmed.startsWith("//") &&
    !trimmed.startsWith("/\\")
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}
