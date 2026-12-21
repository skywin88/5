import { PROVIDER_PARAM } from "@/lib/provider-alias";
import type { HeroSlideItem, HeroStudioConfig } from "@/lib/studio-types";
import type {
  ApiResponse,
  ListParams,
  ListTypeOption,
  MovieDetail,
  MovieSummary,
  PageResponse,
  ProviderCode,
  Taxonomy,
  Top10PublicResponse,
  TrendingMovieItem,
  TvChannel,
  TmdbDetail,
  TmdbDiscoverItem,
  TmdbPerson,
  TmdbStatus,
  ViewerRecommendations,
} from "@/lib/types";

/**
 * Dia chi API cho ma chay tren server.
 *
 * <p>Chi phia server dung dia chi nay. Trinh duyet khong bao gio goi thang backend:
 * moi thu no can deu di qua route handler cua chinh ung dung Next. Nho vay dia chi
 * backend khong bi nhung vao ma luc build, va mot anh Docker dung duoc o may nay thi
 * cung dung duoc o may khac.</p>
 *
 * <p>{@code API_INTERNAL_URL} danh cho luc chay bang Docker - luc do backend nam
 * trong mang rieng cua Docker, goi thang ten dich vu nhanh hon va chac hon.</p>
 */
const BASE_URL =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

/** Loi tra ve tu backend, giu lai ma loi de trang goi co the phan biet 404 voi loi khac. */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }

  get isNotFound() {
    return this.status === 404;
  }
}

function buildQuery(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

/**
 * Goi backend va boc tach envelope ApiResponse.
 *
 * @param path duong dan tuong doi, vi du "/api/v1/movies/latest"
 * @param params tham so query, gia tri undefined se bi bo qua
 */
async function request<T>(
  path: string,
  params: Record<string, unknown> = {},
  extraHeaders?: Record<string, string>,
): Promise<T> {
  const url = `${BASE_URL}${path}${buildQuery(params)}`;

  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: "application/json", ...extraHeaders },
      cache: "no-store",
      signal: AbortSignal.timeout(12_000),
    });
  } catch {
    throw new ApiRequestError(
      503,
      "BACKEND_UNREACHABLE",
      `Khong kết nối được tới API tại ${BASE_URL}. Hãy chắc chắn backend đang chạy.`,
    );
  }

  const payload = await response.json().catch(() => null);

  if (!response.ok) {
    const code = (payload as { code?: string } | null)?.code ?? "UNKNOWN_ERROR";
    const message =
      (payload as { message?: string } | null)?.message ?? `Yêu cầu thất bại (HTTP ${response.status})`;
    throw new ApiRequestError(response.status, code, message);
  }

  const data = (payload as ApiResponse<T>).data;
  if (typeof window === "undefined") {
    const { maskPublicPayload } = await import("@/lib/opaque-url");
    return maskPublicPayload(data);
  }
  return data;
}

async function normalizeProviderParam(provider?: string): Promise<string | undefined> {
  if (!provider) return undefined;
  const { toInternalProvider } = await import("@/lib/provider-server-alias");
  return toInternalProvider(provider);
}

async function listParams(params: ListParams = {}) {
  return {
    page: params.page ?? 1,
    limit: params.limit ?? 24,
    category: params.category,
    country: params.country,
    year: params.year,
    sortField: params.sortField,
    sortType: params.sortType,
    provider: await normalizeProviderParam(params.provider),
  };
}

export const api = {
  /** Phim moi cap nhat, dung cho trang chu. */
  async latest(params: ListParams = {}) {
    return request<PageResponse<MovieSummary>>("/api/v1/movies/latest", await listParams(params));
  },

  /** Bang xep hang phim xu huong xem nhieu nhat. */
  trending(params: TrendingParams = {}) {
    return request<TrendingMovieItem[]>(
      "/api/v1/movies/trending",
      {
        type: params.type,
        window: params.window,
        limit: params.limit ?? 24,
      },
    );
  },

  /** Danh sach Top 10 Bo Phim Hay Nhat da dong bo giua Admin ghim va luot xem thuc te. */
  top10() {
    return request<Top10PublicResponse>("/api/v1/public/top10", {});
  },

  /** Danh sach theo nhom: phim-bo, phim-le, tv-shows, hoat-hinh... */
  async listByType(type: string, params: ListParams = {}) {
    return request<PageResponse<MovieSummary>>(
      "/api/v1/movies",
      { type, ...(await listParams(params)) },
    );
  },

  /** Tim kiem theo tu khoa. */
  async search(keyword: string, params: ListParams = {}) {
    return request<PageResponse<MovieSummary>>(
      "/api/v1/movies/search",
      { keyword, ...(await listParams(params)) },
    );
  },

  /** Kenh truyen hinh truc tiep (nguon IPTV, backend da cache). */
  channels() {
    return request<TvChannel[]>("/api/v1/tv/channels", {});
  },

  async listByCategory(slug: string, params: ListParams = {}) {
    return request<PageResponse<MovieSummary>>(
      `/api/v1/movies/category/${slug}`,
      await listParams(params),
    );
  },

  async listShortDramas(params: {
    page?: number;
    limit?: number;
    category?: string;
    sort?: "latest" | "most_viewed";
  } = {}) {
    return request<PageResponse<MovieSummary>>("/api/v1/movies/short-dramas", {
      page: params.page ?? 1,
      limit: params.limit ?? 24,
      category: params.category || undefined,
      sort: params.sort || undefined,
    });
  },

  async shortDramaGenres() {
    return request<Array<{ slug: string; name: string; total: number }>>("/api/v1/movies/short-dramas/genres", {});
  },

  async shortDramaHub() {
    return request<ShortDramaHubPayload>("/api/v1/movies/short-dramas/hub", {});
  },

  async listByCountry(slug: string, params: ListParams = {}) {
    return request<PageResponse<MovieSummary>>(
      `/api/v1/movies/country/${slug}`,
      await listParams(params),
    );
  },

  async listByYear(year: number, params: ListParams = {}) {
    return request<PageResponse<MovieSummary>>(
      `/api/v1/movies/year/${year}`,
      await listParams(params),
    );
  },

  /**
   * Trang thai hien tai cua nhieu phim. Dung de doi chieu xem phim dang theo doi
   * da co tap moi chua. Toi da 30 slug moi lan.
   */
  async batch(slugs: string[], provider?: string) {
    return request<MovieSummary[]>(
      "/api/v1/movies/batch",
      { slugs: slugs.join(","), provider: await normalizeProviderParam(provider) },
    );
  },

  /** Chi tiet phim kem danh sach tap. */
  async detail(slug: string, provider?: string, extraHeaders?: Record<string, string>) {
    return request<MovieDetail>(
      `/api/v1/movies/${slug}`,
      { provider: await normalizeProviderParam(provider) },
      extraHeaders,
    );
  },

  async categories(provider?: string) {
    return request<Taxonomy[]>("/api/v1/categories", {
      provider: await normalizeProviderParam(provider),
    });
  },

  async countries(provider?: string) {
    return request<Taxonomy[]>("/api/v1/countries", {
      provider: await normalizeProviderParam(provider),
    });
  },

  listTypes() {
    return request<ListTypeOption[]>("/api/v1/list-types", {});
  },

  /** Duyet tim phim tren TheMovieDB. TMDB co dinh 20 ket qua moi trang. */
  tmdbDiscover(params: TmdbDiscoverParams = {}) {
    return request<PageResponse<TmdbDiscoverItem>>(
      "/api/v1/tmdb/discover",
      {
        page: params.page ?? 1,
        sortBy: params.sortBy,
        withGenres: params.withGenres,
        withOriginalLanguage: params.withOriginalLanguage,
        year: params.year,
        voteAverageGte: params.voteAverageGte,
        voteCountGte: params.voteCountGte,
        region: params.region,
      },
    );
  },

  /** Danh muc the loai cua TMDB, dung de dich genreIds sang ten. */
  tmdbGenres(type: "movie" | "tv" = "movie") {
    return request<Taxonomy[]>("/api/v1/tmdb/genres", { type });
  },

  /** Chi tiet mot phim tren TMDB, tra theo ma TMDB. */
  tmdbMovie(id: string, type: "movie" | "tv" = "movie") {
    return request<TmdbDetail>(`/api/v1/tmdb/movies/${id}`, { type });
  },

  /** Mot dien vien kem cac phim ho tung dong, tra theo ma TMDB. */
  tmdbPerson(id: string) {
    return request<TmdbPerson>(`/api/v1/tmdb/person/${id}`, {});
  },

  tmdbStatus() {
    return request<TmdbStatus>("/api/v1/tmdb/status", {});
  },

  /**
   * Lay phim de xuat tuc thi theo phim dang xem + tu khoa/chu de vua xem hoac tim kiem.
   * Tren trinh duyet goi qua proxy cung goc /api/movies/related.
   */
  async related(
    slug: string,
    provider?: string,
    keywords?: string[],
    signal?: AbortSignal,
  ): Promise<RelatedMoviesResult> {
    if (typeof window !== "undefined") {
      const qs = new URLSearchParams({ slug });
      if (provider) qs.set(PROVIDER_PARAM, provider);
      const cleanKw = (keywords ?? []).map((k) => k.trim()).filter(Boolean).slice(0, 4);
      if (cleanKw.length > 0) qs.set("keywords", cleanKw.join(","));
      const res = await fetch(`/api/movies/related?${qs.toString()}`, {
        cache: "no-store",
        signal,
      });
      if (!res.ok) return { movies: [] };
      const json = (await res.json().catch(() => null)) as { data?: RelatedMoviesResult } | null;
      return json?.data ?? { movies: [] };
    }

    const movie = slug ? await safe(api.detail(slug, provider), null) : null;
    const params = { limit: 12, provider: provider as ProviderCode | undefined };
    const primaryCat = movie?.categories?.[0];
    const primaryCountry = movie?.countries?.[0];
    const firstKw = (keywords ?? []).find((k) => k.trim().length >= 2)?.trim();

    const [catPage, countryPage, kwPage] = await Promise.all([
      primaryCat ? safe(api.listByCategory(primaryCat.slug, params), null) : Promise.resolve(null),
      primaryCountry
        ? safe(api.listByCountry(primaryCountry.slug, params), null)
        : Promise.resolve(null),
      firstKw ? safe(api.search(firstKw, params), null) : Promise.resolve(null),
    ]);

    const seen = new Set<string>();
    const combined: MovieSummary[] = [];
    for (const items of [kwPage?.items, catPage?.items, countryPage?.items]) {
      for (const item of items ?? []) {
        if (item.slug === slug) continue;
        const key = `${item.provider}:${item.slug}`;
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(item);
      }
    }
    if (combined.length === 0) {
      const latestPage = await safe(api.latest(params), null);
      for (const item of latestPage?.items ?? []) {
        if (item.slug === slug) continue;
        const key = `${item.provider}:${item.slug}`;
        if (seen.has(key)) continue;
        seen.add(key);
        combined.push(item);
      }
    }

    const reason =
      firstKw && (kwPage?.items?.length ?? 0) > 0
        ? `gợi ý theo "${firstKw}"`
        : primaryCat && (catPage?.items?.length ?? 0) > 0
          ? `cùng thể loại ${primaryCat.name}`
          : primaryCountry && (countryPage?.items?.length ?? 0) > 0
            ? `cùng quốc gia ${primaryCountry.name}`
            : combined.length > 0
              ? "mới cập nhật"
              : undefined;

    return { movies: combined.slice(0, 10), reason };
  },

  /**
   * Lay ho so de xuat ca nhan hoa ("Co the ban quan tam") cho thanh vien hoac Khach.
   * Tren trinh duyet goi qua route handler cung goc /api/auth/recommendations.
   */
  async recommendations(
    guestInput?: GuestRecommendationInput,
    signal?: AbortSignal,
  ): Promise<RecommendationResult | null> {
    if (typeof window !== "undefined") {
      const res = await fetch("/api/auth/recommendations", {
        method: guestInput ? "POST" : "GET",
        cache: "no-store",
        signal,
        headers: guestInput ? { "content-type": "application/json" } : undefined,
        body: guestInput ? JSON.stringify(guestInput) : undefined,
      });
      if (!res.ok) return null;
      const json = (await res.json().catch(() => null)) as {
        data?: RecommendationResult;
      } | null;
      return json?.data ?? null;
    }

    return safe(request<RecommendationResult>("/api/v1/auth/recommendations", {}), null);
  },
};

export interface RelatedMoviesResult {
  movies: MovieSummary[];
  reason?: string;
}

export interface ShortDramaRankEntry {
  rank?: number;
  views?: number;
  periodViews?: number;
  badge?: string | null;
  categoryLabel?: string | null;
  duration?: string | null;
  movie?: MovieSummary;
  id?: string;
  slug?: string;
  name?: string;
  title?: string;
  originName?: string | null;
  posterUrl?: string | null;
  thumbUrl?: string | null;
  year?: number | null;
  quality?: string | null;
  lang?: string | null;
  episodeCurrent?: string | null;
  provider?: ProviderCode;
}

export interface ShortDramaGenreRow {
  slug: string;
  name: string;
  total?: number;
  movies?: MovieSummary[];
  items?: MovieSummary[];
}

export interface ShortDramaHubPayload {
  enabled?: boolean;
  totalCount?: number;
  hero?: HeroStudioConfig | null;
  heroStudio?: HeroStudioConfig | null;
  heroSlides?: HeroSlideItem[];
  heroDetails?: Array<MovieSummary & { content?: string | null }>;
  heroMovies?: Array<MovieSummary & { content?: string | null }>;
  latestUpdated?: MovieSummary[];
  mostViewed?: MovieSummary[];
  featuredGenres?: ShortDramaGenreRow[];
  rankMostViewed?: ShortDramaRankEntry[];
  rankTrending?: ShortDramaRankEntry[];
  rankLatest?: ShortDramaRankEntry[];
  rankNewest?: ShortDramaRankEntry[];
  rankAiAnime?: ShortDramaRankEntry[];
  rankAiHot?: ShortDramaRankEntry[];
  rankHoatHinh?: ShortDramaRankEntry[];
  genres?: Array<{ slug: string; name: string; total: number }>;
}

export interface GuestRecommendationInput {
  favorites?: Array<{ name?: string; type?: string | null; categories?: Array<{ name: string; slug: string }> }>;
  history?: Array<{ name?: string; type?: string | null; categories?: Array<{ name: string; slug: string }> }>;
  searches?: Array<string | { keyword: string }>;
  recentTopics?: Array<string | { topic: string; slug?: string }>;
}

export interface RecommendationResult extends ViewerRecommendations {
  movies?: MovieSummary[];
}

/** Tham so truy van danh sach xu huong. */
export interface TrendingParams {
  type?: string;
  window?: string;
  limit?: number;
}

/** Bo tham so cho endpoint duyet tim cua TMDB. */
export interface TmdbDiscoverParams {
  page?: number;
  sortBy?: string;
  withGenres?: string;
  withOriginalLanguage?: string;
  year?: number;
  voteAverageGte?: number;
  voteCountGte?: number;
  region?: string;
}

/**
 * Doi duong phu de cua backend thanh duong cung goc voi trang.
 *
 * <p>Backend tra ve "/api/v1/homelab/subtitle?key=...". The &lt;track&gt; doi phu de
 * cung goc, neu khong phai bat crossOrigin tren ca the &lt;video&gt; - ma lam vay thi
 * duong phat co han cua kho cung bi doi CORS theo. Nen doi sang route handler cua
 * chinh ung dung Next.</p>
 */
export function subtitleUrl(raw: string): string {
  try {
    // Duong tuong doi nen phai ghep tam mot goc de doc duoc tham so.
    const key = new URL(raw, "http://local").searchParams.get("key");
    return key ? `/api/subtitle?key=${encodeURIComponent(key)}` : raw;
  } catch {
    return raw;
  }
}

/** Loi la do khong goi duoc backend, khong phai loi tu nguon ben ngoai. */
export function isUnreachable(error: unknown): boolean {
  return error instanceof ApiRequestError && error.code === "BACKEND_UNREACHABLE";
}

/**
 * Doan xem loi co phai do mang chan nguon ben ngoai khong.
 *
 * <p>Bat tay TLS bi cat giua chung, hoac loi doc ghi khi dang goi, thuong khong phai
 * do nguon hong ma do co gi do tren duong chan lai. Noi thang ra de nguoi dung khoi
 * di sua nham cho - vi day la thu ung dung khong sua duoc.</p>
 */
export function blockedHint(error: unknown): string | undefined {
  // Doc theo ma loi chu khong theo cau chu: backend co the sua lai loi nhan bat cu luc
  // nao, ma so cau chu thi lan sua nao cung am tham lam hong cho nay.
  if (!(error instanceof ApiRequestError) || error.code !== "UPSTREAM_BLOCKED") {
    return undefined;
  }

  return (
    "Máy chủ mở được kết nối nhưng bị cắt ngay khi bắt tay - thường là do mạng chặn " +
    "tên miền này, không phải lỗi hệ thống. Cần cho lưu lượng đi vòng ra ngoài (VPN " +
    "hoặc máy chủ trung gian) thì mới gọi được."
  );
}

/** Doc thong diep loi de hien cho nguoi dung, ke ca khi loi khong phai tu API. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return "Đã có lỗi không xác định.";
}

/**
 * Goi API nhung khong de loi lam vo trang - dung cho cac khoi phu nhu sidebar.
 */
export async function safe<T>(promise: Promise<T>, fallback: T): Promise<T> {
  try {
    return await promise;
  } catch {
    return fallback;
  }
}
