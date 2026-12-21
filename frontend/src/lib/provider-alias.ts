/**
 * Ten ma nguon cong khai hien thi ra ben ngoai (client / URL / DevTools).
 * Tuyet doi khong chua ten nguon goc ben thu ba trong file nay de tranh dong goi vao JS trinh duyet.
 */

export const PUBLIC_DEFAULT_PROVIDER = "meophim.com";
export const PUBLIC_TV_PROVIDER = "meophim.com-tv";
export const PUBLIC_NODE4_PROVIDER = "meophim.com-s4";
export const PUBLIC_NODE5_PROVIDER = "meophim.com-s5";
export const PUBLIC_SHORT_PROVIDER = "meophim.com-s6";
export const PUBLIC_UNKNOWN_PROVIDER = "meophim.com-s0";

export const PROVIDER_PARAM = "sv";

export const DIRTY_PUBLIC_PROVIDERS = new Set([
  "meophim.com-s2",
  "meophim.com-s3",
]);

export const PUBLIC_PROVIDER_LIST: Array<{ code: string; label: string; shortLabel: string }> = [
  { code: PUBLIC_DEFAULT_PROVIDER, label: "Server #1", shortLabel: "Server #1" },
  { code: PUBLIC_NODE4_PROVIDER, label: "Server #4", shortLabel: "Server #4" },
  { code: PUBLIC_NODE5_PROVIDER, label: "Kho Phim Nội Bộ", shortLabel: "Server #5" },
];

export function isPublicDefaultProvider(raw: string | null | undefined): boolean {
  const normalized = (raw ?? "").trim().toLowerCase();
  return !normalized || normalized === PUBLIC_DEFAULT_PROVIDER;
}
