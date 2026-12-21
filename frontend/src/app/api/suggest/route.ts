import { NextResponse, type NextRequest } from "next/server";

import { api } from "@/lib/api";
import { maskPublicPayload } from "@/lib/opaque-url";
import { PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";

/**
 * Goi y khi go o o tim kiem (giong YouTube): tra ve vai phim khop ten va vai the
 * loai khop, chia thanh nhom.
 *
 * Chay o server nen dia chi backend khong lo ra trinh duyet va khong vuong CORS -
 * cung ly do nhu /api/updates. Goi y la thu "co cung tot, khong co cung khong sao"
 * nen dung Promise.allSettled: mot nhanh hong khong lam mat ca hai.
 */

/** Bo dau tieng Viet de so khop khong phan biet dau. */
function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

export async function GET(request: NextRequest) {
  const keyword = (request.nextUrl.searchParams.get("keyword") ?? "").trim();
  const mode = (request.nextUrl.searchParams.get("mode") ?? "").trim();
  const pageParam = request.nextUrl.searchParams.get("page");
  const limitParam = request.nextUrl.searchParams.get("limit");
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const limit = Math.min(24, Math.max(1, Number.parseInt(limitParam ?? "10", 10) || 10));
  const includeGenres = page === 1 && !limitParam;

  // Khi nguoi dung mo o tim kiem rong, co the lay danh sach De xuat moi cap nhat.
  if (keyword.length < 2) {
    if (mode === "recommended") {
      try {
        const latest = await api.latest({ provider: PUBLIC_DEFAULT_PROVIDER, limit: 6 });
        const recMovies = latest.items.slice(0, Math.min(limit, 6)).map((movie) => ({
          slug: movie.slug,
          name: movie.name,
          originName: movie.originName ?? null,
          year: movie.year,
          quality: movie.quality ?? null,
          episodeCurrent: movie.episodeCurrent ?? null,
          type: movie.type ?? null,
          thumbUrl: movie.thumbUrl,
          posterUrl: movie.posterUrl,
          provider: movie.provider,
        }));
        return NextResponse.json(
          maskPublicPayload({
            genres: [],
            movies: recMovies,
            totalMovies: recMovies.length,
            page: 1,
            totalPages: 1,
            hasMore: false,
          }),
        );
      } catch {
        // Fallback rong an toan.
      }
    }
    return NextResponse.json({
      genres: [],
      movies: [],
      totalMovies: 0,
      page: 1,
      totalPages: 0,
      hasMore: false,
    });
  }

  const norm = normalize(keyword);

  const [movieResult, categoryResult] = await Promise.allSettled([
    api.search(keyword, { page, limit }),
    includeGenres ? api.categories() : Promise.resolve([]),
  ]);

  if (movieResult.status === "rejected" && (limitParam !== null || page > 1)) {
    const err = movieResult.reason as { status?: number; message?: string } | null;
    const status = typeof err?.status === "number" && err.status >= 400 ? err.status : 502;
    return NextResponse.json(
      {
        genres: [],
        movies: [],
        totalMovies: 0,
        page,
        totalPages: 0,
        hasMore: false,
        message: err?.message ?? "Không tải được danh sách phim lúc này.",
      },
      { status },
    );
  }

  const pageData = movieResult.status === "fulfilled" ? movieResult.value : null;
  const movies = pageData
    ? pageData.items.slice(0, limit).map((movie) => ({
        slug: movie.slug,
        name: movie.name,
        originName: movie.originName ?? null,
        year: movie.year,
        quality: movie.quality ?? null,
        episodeCurrent: movie.episodeCurrent ?? null,
        thumbUrl: movie.thumbUrl,
        posterUrl: movie.posterUrl,
        provider: movie.provider,
      }))
    : [];

  const totalMovies = pageData ? pageData.meta.totalItems : 0;
  const currentPage = pageData ? pageData.meta.page : page;
  const totalPages = pageData ? pageData.meta.totalPages : 0;
  const hasMore = currentPage < totalPages;

  const genres =
    includeGenres && categoryResult.status === "fulfilled"
      ? categoryResult.value
          .filter((genre) => normalize(genre.name).includes(norm))
          .slice(0, 4)
      : [];

  return NextResponse.json({
    genres,
    movies,
    totalMovies,
    page: currentPage,
    totalPages,
    hasMore,
  });
}
