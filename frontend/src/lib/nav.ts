import type { Chip } from "@/components/movie/ChipBar";
import {
  DIRTY_PUBLIC_PROVIDERS,
  isPublicDefaultProvider,
  PROVIDER_PARAM,
  PUBLIC_DEFAULT_PROVIDER,
  PUBLIC_PROVIDER_LIST,
} from "@/lib/provider-alias";
import type { ProviderCode } from "@/lib/types";

/** Cac nhom danh sach hien tren dai chip. */
const LIST_TYPES: Array<{ slug: string; label: string }> = [
  { slug: "phim-bo", label: "Phim bộ" },
  { slug: "phim-le", label: "Phim lẻ" },
  { slug: "tv-shows", label: "TV Shows" },
  { slug: "hoat-hinh", label: "Hoạt hình" },
  { slug: "phim-vietsub", label: "Vietsub" },
  { slug: "phim-thuyet-minh", label: "Thuyết minh" },
  { slug: "phim-long-tieng", label: "Lồng tiếng" },
];

const PROVIDER_CODE_RE = /^[a-z0-9._-]{2,80}$/;

const PROVIDERS: Array<{ code: ProviderCode; label: string; shortLabel: string }> =
  PUBLIC_PROVIDER_LIST;

/** Kiem tra ma nguon cong khai hop le va khong thuoc nhom embed ban. */
export function isCleanProviderCode(code: string | null | undefined): boolean {
  const normalized = (code ?? "").trim().toLowerCase();
  return PROVIDER_CODE_RE.test(normalized) && !DIRTY_PUBLIC_PROVIDERS.has(normalized);
}

/** Chi kem tham so ?sv=... vao URL khi khac gia tri mac dinh. */
export function withProvider(path: string, provider: string): string {
  const clean = provider?.trim();
  if (!clean || isPublicDefaultProvider(clean)) return path;
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${PROVIDER_PARAM}=${encodeURIComponent(clean)}`;
}

/**
 * Dai chip dung chung cho trang chu va cac trang danh sach:
 * dieu huong nhanh giua cac nhom phim va trang xu huong.
 *
 * @param activePath duong dan dang xem, dung de danh dau chip hien hanh
 * @param provider   nguon dang chon, giu nguyen khi chuyen nhom
 */
export function buildChips(activePath: string, provider: ProviderCode): Chip[] {
  const typeChips: Chip[] = [
    {
      label: "Mới cập nhật",
      href: withProvider("/phimhay", provider),
      active: activePath === "/phimhay" || activePath === "/",
    },
    ...LIST_TYPES.map((type) => ({
      label: type.label,
      href: withProvider(`/danh-sach/${type.slug}`, provider),
      active: activePath === `/danh-sach/${type.slug}`,
    })),
  ];

  // Xu huong lay du lieu tu TMDB nen khong gan voi nguon phim nao.
  const discoverChip: Chip = {
    label: "Xu hướng",
    href: "/kham-pha",
    active: activePath === "/kham-pha",
  };

  return [...typeChips, discoverChip];
}

/**
 * Doc tham so sv/provider tu URL, loai bo nguon embed ban va kiem tra dinh dang hop le.
 */
export function readProvider(
  value: string | string[] | undefined,
  allowedCodes?: string[],
): ProviderCode {
  const raw = (Array.isArray(value) ? value[0] : value)?.trim().toLowerCase() ?? "";
  if (!isCleanProviderCode(raw)) {
    return PUBLIC_DEFAULT_PROVIDER;
  }
  if (allowedCodes && allowedCodes.length > 0) {
    const allowedSet = new Set(
      allowedCodes.map((c) => c.trim().toLowerCase()).filter(Boolean),
    );
    if (allowedSet.has(raw) || PROVIDERS.some((item) => item.code === raw)) {
      return raw as ProviderCode;
    }
    return PUBLIC_DEFAULT_PROVIDER;
  }
  return raw as ProviderCode;
}

/** Doc so trang tu URL, luon tra ve so nguyen duong. */
export function readPage(value: string | string[] | undefined): number {
  const raw = Array.isArray(value) ? value[0] : value;
  const page = Number.parseInt(raw ?? "1", 10);
  return Number.isFinite(page) && page > 0 ? page : 1;
}

export { LIST_TYPES, PROVIDERS };
