import { NextResponse, type NextRequest } from "next/server";

import { api, safe } from "@/lib/api";
import { maskPublicPayload } from "@/lib/opaque-url";
import type { MovieSummary, ViewerRecommendations } from "@/lib/types";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

const BASE =
  process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";

const GENRE_LABELS: Record<string, string> = {
  "hanh-dong": "Hành động",
  "tinh-cam": "Tình cảm",
  "hai-huoc": "Hài hước",
  "kinh-di": "Kinh dị",
  "hoat-hinh": "Hoạt hình",
  "vien-tuong": "Viễn tưởng",
  "co-trang": "Cổ trang",
  "tam-ly": "Tâm lý",
  "hinh-su": "Hình sự",
  "phieu-luu": "Phiêu lưu",
  "vo-thuat": "Võ thuật",
  "bi-an": "Bí ẩn",
  "chieu-rap": "Chiếu rạp",
  "phim-bo": "Phim bộ",
  "phim-le": "Phim lẻ",
};

const KEYWORD_GENRE_HINTS: Array<[string, string[]]> = [
  ["hanh-dong", ["hanh dong", "action", "chien dau", "ban sung", "sat thu", "marvel"]],
  ["tinh-cam", ["tinh cam", "romance", "ngon tinh", "lang man", "tinh yeu"]],
  ["hai-huoc", ["hai huoc", "comedy", "phim hai", "vui nhon"]],
  ["kinh-di", ["kinh di", "horror", "ma", "xac song", "zombie", "am anh"]],
  ["hoat-hinh", ["hoat hinh", "anime", "dong hua", "hoat hoa", "naruto", "one piece"]],
  ["vien-tuong", ["vien tuong", "sci-fi", "khoa hoc", "khong gian", "sieu anh hung"]],
  ["co-trang", ["co trang", "kiem hiep", "tien hiep", "xuyen khong", "cung dau"]],
  ["tam-ly", ["tam ly", "drama", "chinh kich", "gia dinh"]],
  ["hinh-su", ["hinh su", "crime", "trinh tham", "toi pham", "canh sat"]],
  ["phieu-luu", ["phieu luu", "adventure", "tham hiem"]],
  ["vo-thuat", ["vo thuat", "kungfu", "kung fu"]],
  ["bi-an", ["bi an", "mystery", "giat gan", "thriller"]],
];

interface GuestCategoryRef {
  name?: string;
  slug?: string;
}

interface GuestMovieSignal {
  name?: string;
  type?: string | null;
  categories?: GuestCategoryRef[];
}

interface GuestInputBody {
  favorites?: GuestMovieSignal[];
  history?: GuestMovieSignal[];
  searches?: Array<string | { keyword?: string }>;
  recentTopics?: Array<string | { topic?: string; slug?: string }>;
  recentKeywords?: string[];
  historyCategories?: string[];
  favoriteCategories?: string[];
}

function foldAscii(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

function normalizeSlug(raw: string): string {
  return foldAscii(raw)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 40);
}

function scoreKeywordHints(text: string, weight: number, scores: Map<string, number>) {
  const norm = foldAscii(text);
  if (!norm) return;
  for (const [genreSlug, hints] of KEYWORD_GENRE_HINTS) {
    if (hints.some((hint) => norm.includes(hint))) {
      scores.set(genreSlug, (scores.get(genreSlug) ?? 0) + weight);
    }
  }
}

function inferFromGuestInput(body: GuestInputBody | null): {
  genres: string[];
  rawKeywords: string[];
} {
  if (!body) return { genres: [], rawKeywords: [] };
  const scores = new Map<string, number>();
  const rawKeywords: string[] = [];

  const scoreMovies = (list: GuestMovieSignal[] | undefined, weight: number) => {
    if (!Array.isArray(list)) return;
    for (const item of list.slice(0, 20)) {
      let hasCat = false;
      if (Array.isArray(item.categories)) {
        for (const cat of item.categories) {
          const slug = cat?.slug ? normalizeSlug(cat.slug) : "";
          if (slug && slug !== "phim-18") {
            scores.set(slug, (scores.get(slug) ?? 0) + weight);
            hasCat = true;
          }
        }
      }
      if (!hasCat && item.type) {
        const t = normalizeSlug(item.type);
        if (t === "hoathinh" || t === "hoat-hinh") {
          scores.set("hoat-hinh", (scores.get("hoat-hinh") ?? 0) + weight);
        }
      }
      if (item.name) {
        scoreKeywordHints(item.name, 1, scores);
      }
    }
  };

  scoreMovies(body.favorites, 4);
  scoreMovies(body.history, 3);

  if (Array.isArray(body.recentTopics)) {
    for (const entry of body.recentTopics.slice(0, 12)) {
      const topic = typeof entry === "string" ? entry : entry?.topic ?? "";
      const slug = typeof entry === "string" ? "" : entry?.slug ?? "";
      if (slug && slug !== "phim-18") {
        const cleanSlug = normalizeSlug(slug);
        if (cleanSlug) scores.set(cleanSlug, (scores.get(cleanSlug) ?? 0) + 3);
      }
      if (topic.trim()) {
        rawKeywords.push(topic.trim());
        scoreKeywordHints(topic, 2, scores);
      }
    }
  }

  if (Array.isArray(body.searches)) {
    for (const entry of body.searches.slice(0, 12)) {
      const kw = typeof entry === "string" ? entry : entry?.keyword ?? "";
      if (kw.trim()) {
        rawKeywords.push(kw.trim());
        scoreKeywordHints(kw, 2, scores);
      }
    }
  }

  if (Array.isArray(body.favoriteCategories)) {
    for (const slug of body.favoriteCategories.slice(0, 12)) {
      const clean = slug ? normalizeSlug(slug) : "";
      if (clean && clean !== "phim-18") scores.set(clean, (scores.get(clean) ?? 0) + 4);
    }
  }

  if (Array.isArray(body.historyCategories)) {
    for (const slug of body.historyCategories.slice(0, 12)) {
      const clean = slug ? normalizeSlug(slug) : "";
      if (clean && clean !== "phim-18") scores.set(clean, (scores.get(clean) ?? 0) + 3);
    }
  }

  if (Array.isArray(body.recentKeywords)) {
    for (const kw of body.recentKeywords.slice(0, 12)) {
      if (typeof kw === "string" && kw.trim()) {
        rawKeywords.push(kw.trim());
        scoreKeywordHints(kw, 2, scores);
      }
    }
  }

  const genres = [...scores.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([slug]) => slug);

  return {
    genres,
    rawKeywords: [...new Set(rawKeywords)].slice(0, 3),
  };
}

function buildGuestPersonalityLabel(genres: string[]): string {
  const names = genres.slice(0, 2).map((slug) => GENRE_LABELS[slug] ?? slug);
  const part = names.length > 0 ? names.join(" & ") : "Đa thể loại";
  const hour = new Date().getHours();
  if (hour >= 21 || hour < 5) {
    return `Cày đêm (${part})`;
  }
  return `Gu ${part}`;
}

async function fetchBackendRecommendations(request: NextRequest): Promise<ViewerRecommendations | null> {
  try {
    const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
    const ua = request.headers.get("user-agent") ?? "";
    const res = await fetch(`${BASE}/api/v1/auth/recommendations`, {
      cache: "no-store",
      signal: AbortSignal.timeout(2500),
      headers: {
        ...(session?.backendToken ? { "x-viewer-token": session.backendToken } : {}),
        ...(ua ? { "user-agent": ua } : {}),
      },
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { data?: ViewerRecommendations } | null;
    return json?.data ?? null;
  } catch {
    return null;
  }
}

async function fetchRecommendedMovies(
  genres: string[],
  rawKeywords: string[],
): Promise<MovieSummary[]> {
  const topGenres = genres.filter((g) => g !== "phim-bo" && g !== "phim-le").slice(0, 2);
  const listGenres = genres.filter((g) => g === "phim-bo" || g === "phim-le").slice(0, 1);
  const topKeyword = rawKeywords[0];

  const [catPages, listPages, searchPage] = await Promise.all([
    Promise.all(
      topGenres.map((slug) => safe(api.listByCategory(slug, { page: 1, limit: 12 }), null)),
    ),
    Promise.all(
      listGenres.map((type) => safe(api.listByType(type, { page: 1, limit: 10 }), null)),
    ),
    topKeyword
      ? safe(api.search(topKeyword, { page: 1, limit: 8 }), null)
      : Promise.resolve(null),
  ]);

  const combined: MovieSummary[] = [];
  const seen = new Set<string>();
  const addItems = (items: MovieSummary[] | undefined) => {
    for (const item of items ?? []) {
      const key = `${item.provider}:${item.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      combined.push(item);
    }
  };

  for (const p of catPages) addItems(p?.items);
  for (const p of listPages) addItems(p?.items);
  addItems(searchPage?.items);

  return combined.slice(0, 18);
}

async function handleRecommendations(request: NextRequest, body: GuestInputBody | null) {
  const backendRec = await fetchBackendRecommendations(request);
  const inferredGuest = inferFromGuestInput(body);

  let merged: ViewerRecommendations = backendRec ?? {
    effectiveGenres: ["hanh-dong", "tinh-cam"],
    inferredGenres: [],
    personalityLabel: "Đề xuất cho bạn",
    source: "device_rule",
    customBannerNote: "",
    deviceCategory: "Other",
  };

  // Neu khong bi Admin ep the loai va khach co lich su/tim kiem cuc bo, uu tien gu cuc bo thoi gian thuc.
  if (
    merged.source !== "admin_override" &&
    merged.source !== "watch_habits" &&
    inferredGuest.genres.length > 0
  ) {
    merged = {
      ...merged,
      effectiveGenres: inferredGuest.genres,
      inferredGenres: inferredGuest.genres,
      personalityLabel: buildGuestPersonalityLabel(inferredGuest.genres),
      source: "watch_habits",
    };
  }

  const movies = await fetchRecommendedMovies(
    merged.effectiveGenres,
    inferredGuest.rawKeywords,
  );

  return NextResponse.json(
    {
      success: true,
      data: maskPublicPayload({
        ...merged,
        movies,
      }),
    },
    { headers: { "cache-control": "no-store" } },
  );
}

export async function GET(request: NextRequest) {
  return handleRecommendations(request, null);
}

export async function POST(request: NextRequest) {
  let body: GuestInputBody | null = null;
  try {
    body = (await request.json()) as GuestInputBody;
  } catch {
    body = null;
  }
  return handleRecommendations(request, body);
}
