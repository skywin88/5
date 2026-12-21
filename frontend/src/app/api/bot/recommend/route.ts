import { NextResponse, type NextRequest } from "next/server";

import { ADULT_GATE_COOKIE_NAME, verifyAdultGateCookie } from "@/lib/adult-gate";
import { api } from "@/lib/api";
import { isPublicDefaultProvider, PROVIDER_PARAM } from "@/lib/provider-alias";
import { buildViewerForwardHeaders, INTERNAL_API_BASE } from "@/lib/proxy-headers";
import type { MovieSummary, PageResponse, Taxonomy } from "@/lib/types";
import { verifyViewerCookie, VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

export type BotScope = "main" | "adult";

export interface BotMovieRecommendation {
  slug: string;
  name: string;
  originName: string | null;
  posterUrl: string | null;
  year: number | null;
  quality: string | null;
  rating: number | null;
  provider: string;
  href: string;
  reason: string;
  lang?: string | null;
  episodeCurrent?: string | null;
  genres?: string | null;
  durationSec?: number | null;
  views?: number | null;
  likes?: number | null;
  category?: string | null;
  videoType?: string | null;
}

export interface BotQuotaInfo {
  used: number;
  limit: number;
  remaining: number;
  isVip: boolean;
  resetAt?: string | null;
}

export interface BotHistoryMessage {
  id: string;
  role: "user" | "bot";
  text: string;
  sourceQuery?: string;
  offset?: number;
  movies?: BotMovieRecommendation[];
  followUpChips?: string[];
  source?: "gemini" | "catalog";
  errorCode?: string | null;
  createdAt: number;
}

export interface BotHistoryResponse {
  authenticated: boolean;
  messages: BotHistoryMessage[];
  quota: BotQuotaInfo | null;
  retentionHours: number;
  fallback?: boolean;
  errorCode?: string | null;
  scope?: BotScope;
}

export interface BotRecommendResponse {
  reply: string;
  intent: string;
  movies: BotMovieRecommendation[];
  followUpChips: string[];
  quota?: BotQuotaInfo | null;
  source?: "gemini" | "catalog";
  fallback?: boolean;
  code?: string;
  errorCode?: string | null;
  scope?: BotScope;
}

interface MainPersonalizationInput {
  recentTopics: string[];
  recentSearches: string[];
  watchedGenres: string[];
}

interface AdultPublicVideo {
  id?: number;
  slug?: string;
  type?: string;
  title?: string;
  categorySlug?: string | null;
  tags?: string[] | null;
  durationSec?: number | null;
  height?: number | null;
  posterUrl?: string | null;
  viewCount?: number | null;
  likeCount?: number | null;
  viewsToday?: number | null;
  publishedAt?: string | null;
}

const DEFAULT_MAIN_CHIPS = [
  "Top 10 hôm nay",
  "Xem nhiều tuần này",
  "Phim thuyết minh hay",
  "Anime mới",
  "Phim ngắn hot",
  "Chọn ngẫu nhiên",
];

const DEFAULT_ADULT_CHIPS = [
  "Top hôm nay 18+",
  "Hentai xem nhiều",
  "Video dài mới",
  "Clip ngắn hot",
  "Nhiều lượt thích",
];

const STATIC_COUNTRY_RULES: Array<{ slug: string; label: string; patterns: string[] }> = [
  { slug: "han-quoc", label: "Hàn Quốc", patterns: ["han quoc", "k-drama", "kdrama", "korean", "korea", "phim han", "han"] },
  { slug: "trung-quoc", label: "Trung Quốc", patterns: ["trung quoc", "c-drama", "cdrama", "hoa ngu", "phim trung", "trung"] },
  { slug: "nhat-ban", label: "Nhật Bản", patterns: ["nhat ban", "j-drama", "jdrama", "japan", "phim nhat", "nhat"] },
  { slug: "au-my", label: "Âu Mỹ", patterns: ["au my", "hollywood", "us-uk", "usuk", "usa", "america", "phim my", "my"] },
  { slug: "viet-nam", label: "Việt Nam", patterns: ["viet nam", "phim viet", "viet"] },
  { slug: "thai-lan", label: "Thái Lan", patterns: ["thai lan", "lakorn", "phim thai", "thai"] },
  { slug: "hong-kong", label: "Hồng Kông", patterns: ["hong kong", "tvb"] },
  { slug: "dai-loan", label: "Đài Loan", patterns: ["dai loan"] },
];

const MOOD_RULES: Array<{
  categorySlug: string;
  label: string;
  patterns: string[];
  replyHint: string;
}> = [
  {
    categorySlug: "tinh-cam",
    label: "Tình Cảm / Tâm Lý",
    patterns: ["buon", "khoc", "nuoc mat", "cam dong", "tan vo", "dau long", "bi kich", "tinh cam", "lang man", "tam ly", "deep"],
    replyHint: "cảm xúc và sâu lắng",
  },
  {
    categorySlug: "kinh-di",
    label: "Kinh Dị",
    patterns: ["kinh di", "ma quai", "rung ron", "dem khuya", "horror", "ac mong", "am anh", "ma"],
    replyHint: "giật gân, hợp xem đêm khuya",
  },
  {
    categorySlug: "hai-huoc",
    label: "Hài Hước",
    patterns: ["hai huoc", "cuoi", "vui ve", "giai tri", "comedy", "vui", "hai"],
    replyHint: "nhẹ nhàng, giải trí xả stress",
  },
  {
    categorySlug: "hanh-dong",
    label: "Hành Động",
    patterns: ["hanh dong", "danh nhau", "vo thuat", "gay can", "ban sung", "action", "man nhan", "kich tinh"],
    replyHint: "mãn nhãn và kịch tính",
  },
  {
    categorySlug: "vien-tuong",
    label: "Viễn Tưởng",
    patterns: ["vien tuong", "sci-fi", "scifi", "tuong lai", "khong gian", "du hanh", "robot", "sieu anh hung"],
    replyHint: "giàu trí tưởng tượng",
  },
  {
    categorySlug: "co-trang",
    label: "Cổ Trang",
    patterns: ["co trang", "kiem hiep", "tien hiep", "cung dau", "huyen huyen", "xuyen khong"],
    replyHint: "bối cảnh cổ trang cuốn hút",
  },
  {
    categorySlug: "bi-an",
    label: "Bí Ẩn / Trinh Thám",
    patterns: ["bi an", "trinh tham", "hinh su", "pha an", "plot twist", "cang thang"],
    replyHint: "xoắn não và hấp dẫn",
  },
  {
    categorySlug: "gia-dinh",
    label: "Gia Đình / Chữa Lành",
    patterns: ["gia dinh", "chua lanh", "nhe nhang", "healing", "am ap"],
    replyHint: "ấm áp và dễ xem",
  },
];

const TYPE_RULES: Array<{ typeSlug: string; label: string; patterns: string[] }> = [
  { typeSlug: "phim-thuyet-minh", label: "Phim Thuyết Minh", patterns: ["thuyet minh", "phim thuyet minh"] },
  { typeSlug: "phim-long-tieng", label: "Phim Lồng Tiếng", patterns: ["long tieng", "phim long tieng"] },
  { typeSlug: "phim-vietsub", label: "Phim Vietsub", patterns: ["vietsub", "phu de"] },
  { typeSlug: "dang-chieu", label: "Phim Đang Chiếu", patterns: ["dang chieu", "dang ra"] },
  { typeSlug: "hoat-hinh", label: "Anime / Hoạt Hình", patterns: ["anime", "hoat hinh", "cartoon", "donghua"] },
  { typeSlug: "phim-le", label: "Phim Lẻ", patterns: ["phim le", "chieu rap", "dien anh", "movie", "mot tap"] },
  { typeSlug: "phim-bo", label: "Phim Bộ", patterns: ["phim bo", "nhieu tap", "series"] },
  { typeSlug: "tv-shows", label: "TV Show", patterns: ["tv show", "tv-show", "chuong trinh"] },
];

const SHORT_PATTERNS = [
  "phim ngan",
  "short drama",
  "short-drama",
  "drama ngan",
  "phim doc",
  "tap ngan",
  "ngon tinh",
  "tong tai",
];

const ANIME_PATTERNS = ["anime", "hoat hinh nhat", "donghua", "manga"];

const RANDOM_PATTERNS = [
  "ngau nhien",
  "random",
  "chon ho",
  "xem gi",
  "bat ky",
  "goi y nhanh",
  "goi y cho toi",
  "goi y cho minh",
  "khong biet xem gi",
  "doi phim khac",
];

const TOP_PATTERNS = [
  "top 10",
  "top10",
  "xu huong",
  "trending",
  "bang xep hang",
  "bxh",
  "noi bat",
];

const FILLER_REGEX =
  /\b(cho minh|cho toi|tim giup|tim phim|goi y|de xuat|xem phim|muon xem|co phim nao|hay nhat|moi nhat|xem nhieu|diem cao|rating cao|imdb cao|tmdb cao|hom nay|tuan nay|nhe|nha|di|oi|bot|vuaphimbot|phim|nao|hay|cua|ve|gi|la)\b/g;

// Cache ngan han (10 phut) cho danh muc the loai va quoc gia dong tu backend
const TAXONOMY_CACHE_TTL_MS = 10 * 60 * 1000;
let taxonomyCache: {
  categories: Taxonomy[];
  countries: Taxonomy[];
  expiresAt: number;
} | null = null;

const NO_STORE = { "cache-control": "no-store" } as const;
const ADULT_NO_STORE = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow",
} as const;

function responseHeadersFor(scope: BotScope): Record<string, string> {
  return scope === "adult" ? ADULT_NO_STORE : NO_STORE;
}

function resolveScope(raw: unknown): BotScope {
  if (typeof raw === "string" && raw.trim().toLowerCase() === "adult") {
    return "adult";
  }
  return "main";
}

function normalizeVi(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function includesPhrase(norm: string, phrase: string): boolean {
  const padded = ` ${norm} `;
  return padded.includes(` ${phrase} `);
}

function sanitizeStringList(raw: unknown, maxItems = 12, maxLen = 80): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const clean = item.trim().slice(0, maxLen);
    if (clean.length < 2) continue;
    const key = normalizeVi(clean);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

async function getDynamicTaxonomies(): Promise<{ categories: Taxonomy[]; countries: Taxonomy[] }> {
  const now = Date.now();
  if (taxonomyCache && taxonomyCache.expiresAt > now) {
    return { categories: taxonomyCache.categories, countries: taxonomyCache.countries };
  }
  const [catRes, countryRes] = await Promise.allSettled([api.categories(), api.countries()]);
  const categories = catRes.status === "fulfilled" && Array.isArray(catRes.value) ? catRes.value : [];
  const countries = countryRes.status === "fulfilled" && Array.isArray(countryRes.value) ? countryRes.value : [];
  if (categories.length > 0 || countries.length > 0) {
    taxonomyCache = { categories, countries, expiresAt: now + TAXONOMY_CACHE_TTL_MS };
  }
  return { categories, countries };
}

function matchDynamicTaxonomy(norm: string, list: Taxonomy[]): { slug: string; label: string } | null {
  let best: { slug: string; label: string; len: number } | null = null;
  for (const item of list) {
    const slug = item.slug?.trim();
    const label = item.name?.trim();
    if (!slug || !label) continue;
    const normLabel = normalizeVi(label);
    const normSlug = normalizeVi(slug.replace(/-/g, " "));
    if (normLabel.length >= 3 && includesPhrase(norm, normLabel)) {
      if (!best || normLabel.length > best.len) {
        best = { slug, label, len: normLabel.length };
      }
    } else if (normSlug.length >= 3 && includesPhrase(norm, normSlug)) {
      if (!best || normSlug.length > best.len) {
        best = { slug, label, len: normSlug.length };
      }
    }
  }
  return best ? { slug: best.slug, label: best.label } : null;
}

function extractRating(movie: MovieSummary): number | null {
  const raw = movie.tmdb?.voteAverage ?? movie.imdb?.voteAverage ?? null;
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  return Math.round(raw * 10) / 10;
}

function buildMovieHref(slug: string, provider?: string | null): string {
  const base = `/phim/${encodeURIComponent(slug)}`;
  if (!provider || isPublicDefaultProvider(provider)) return base;
  return `${base}?${PROVIDER_PARAM}=${encodeURIComponent(provider)}`;
}

function isSafePublicMovieHref(href: unknown): href is string {
  if (typeof href !== "string") return false;
  const trimmed = href.trim();
  return trimmed.startsWith("/phim/") && !trimmed.startsWith("/phim18");
}

function isSafeAdultVideoHref(href: unknown): href is string {
  if (typeof href !== "string") return false;
  return href.trim().startsWith("/phim18/xem/");
}

function toRecommendation(movie: MovieSummary, reason: string): BotMovieRecommendation {
  const genres = Array.isArray(movie.categories)
    ? movie.categories.map((c) => c.name).filter(Boolean).slice(0, 3).join(", ") || null
    : null;
  return {
    slug: movie.slug,
    name: movie.name,
    originName: movie.originName ?? null,
    posterUrl: movie.posterUrl || movie.thumbUrl || null,
    year: typeof movie.year === "number" && movie.year >= 1900 && movie.year <= 2100 ? movie.year : null,
    quality: movie.quality?.trim() || null,
    rating: extractRating(movie),
    provider: movie.provider,
    href: buildMovieHref(movie.slug, movie.provider),
    reason,
    lang: movie.lang?.trim() || null,
    episodeCurrent: movie.episodeCurrent?.trim() || null,
    genres,
  };
}

function buildReasonWithMeta(baseReason: string, movie: MovieSummary): string {
  const parts: string[] = [baseReason];
  const rating = extractRating(movie);
  if (rating !== null && movie.imdb?.voteAverage) {
    parts.push(`IMDb ${rating}`);
  } else if (rating !== null && movie.tmdb?.voteAverage) {
    parts.push(`TMDB ${rating}`);
  }
  if (movie.year && movie.year >= 1900 && !baseReason.includes(String(movie.year))) {
    parts.push(String(movie.year));
  }
  return parts.slice(0, 2).join(" · ");
}

function seededShuffle<T>(items: T[], seedOffset: number): T[] {
  const copy = [...items];
  let seed = (Date.now() ^ (seedOffset * 2654435761)) >>> 0;
  for (let i = copy.length - 1; i > 0; i -= 1) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const j = seed % (i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function extractYearFromQuery(norm: string): number | null {
  const explicitYear = norm.match(/\b(19\d{2}|20\d{2}|2100)\b/);
  if (explicitYear) {
    const parsed = Number.parseInt(explicitYear[1], 10);
    if (parsed >= 1900 && parsed <= 2100) return parsed;
  }
  const decadeMatch = norm.match(/thap nien\s*(19\d0|20\d0|\d0)/);
  if (decadeMatch) {
    const raw = decadeMatch[1];
    if (raw.length === 4) return Number.parseInt(raw, 10) + 5;
    const d = Number.parseInt(raw, 10);
    return d >= 50 ? 1900 + d + 5 : 2000 + d + 5;
  }
  if (includesPhrase(norm, "phim moi") || includesPhrase(norm, "moi ra mat") || includesPhrase(norm, "nam nay")) {
    return new Date().getFullYear();
  }
  return null;
}

function extractSortField(norm: string): "most_viewed" | "tmdb" | "year" | undefined {
  if (
    includesPhrase(norm, "xem nhieu") ||
    includesPhrase(norm, "hot nhat") ||
    includesPhrase(norm, "hot") ||
    includesPhrase(norm, "noi tieng") ||
    includesPhrase(norm, "pho bien")
  ) {
    return "most_viewed";
  }
  if (
    includesPhrase(norm, "diem cao") ||
    includesPhrase(norm, "rating cao") ||
    includesPhrase(norm, "imdb cao") ||
    includesPhrase(norm, "tmdb cao") ||
    includesPhrase(norm, "hay nhat") ||
    includesPhrase(norm, "danh gia cao")
  ) {
    return "tmdb";
  }
  if (includesPhrase(norm, "moi nhat") || includesPhrase(norm, "vua ra") || includesPhrase(norm, "moi cap nhat")) {
    return "year";
  }
  return undefined;
}

function extractTrendingWindow(norm: string): "today" | "week" | "all" {
  if (includesPhrase(norm, "hom nay") || includesPhrase(norm, "ngay hom nay")) return "today";
  if (includesPhrase(norm, "tuan nay") || includesPhrase(norm, "trong tuan")) return "week";
  return "all";
}

function extractRelatedSeed(rawQuery: string): string | null {
  const match = rawQuery.match(/(?:phim\s+)?(?:giống|giong|tương tự|tuong tu|như phim|nhu phim)\s+(.{2,80})/i);
  if (!match) return null;
  const seed = match[1].replace(/[?.!,;:]+$/g, "").trim();
  return seed.length >= 2 ? seed : null;
}

interface ParsedMainIntent {
  isRandom: boolean;
  isTop: boolean;
  isShort: boolean;
  isAnime: boolean;
  relatedSeed: string | null;
  year: number | null;
  sortField?: "most_viewed" | "tmdb" | "year";
  trendingWindow: "today" | "week" | "all";
  country: { slug: string; label: string } | null;
  category: { slug: string; label: string; replyHint?: string } | null;
  type: (typeof TYPE_RULES)[number] | null;
  searchKeyword: string;
}

function parseMainIntent(
  rawQuery: string,
  taxonomies: { categories: Taxonomy[]; countries: Taxonomy[] },
): ParsedMainIntent {
  const norm = normalizeVi(rawQuery);
  const relatedSeed = extractRelatedSeed(rawQuery);
  const year = extractYearFromQuery(norm);
  const sortField = extractSortField(norm);
  const trendingWindow = extractTrendingWindow(norm);

  const isRandom = RANDOM_PATTERNS.some((p) => includesPhrase(norm, p));
  const isTop =
    TOP_PATTERNS.some((p) => includesPhrase(norm, p)) ||
    includesPhrase(norm, "xem nhieu") ||
    includesPhrase(norm, "hom nay") ||
    includesPhrase(norm, "tuan nay");
  const isShort = SHORT_PATTERNS.some((p) => includesPhrase(norm, p));
  const isAnime = ANIME_PATTERNS.some((p) => includesPhrase(norm, p));

  const dynamicCountry = matchDynamicTaxonomy(norm, taxonomies.countries);
  const staticCountry = STATIC_COUNTRY_RULES.find((c) => c.patterns.some((p) => includesPhrase(norm, p))) ?? null;
  const country = dynamicCountry ?? (staticCountry ? { slug: staticCountry.slug, label: staticCountry.label } : null);

  const moodRule = MOOD_RULES.find((m) => m.patterns.some((p) => includesPhrase(norm, p))) ?? null;
  const dynamicCategory = matchDynamicTaxonomy(norm, taxonomies.categories);
  const category = moodRule
    ? { slug: moodRule.categorySlug, label: moodRule.label, replyHint: moodRule.replyHint }
    : dynamicCategory
      ? { slug: dynamicCategory.slug, label: dynamicCategory.label }
      : null;

  const type = TYPE_RULES.find((t) => t.patterns.some((p) => includesPhrase(norm, p))) ?? null;

  const cleaned = norm.replace(FILLER_REGEX, " ").replace(/\s+/g, " ").trim();
  const hasStructuredFilter = Boolean(
    isRandom || isTop || isShort || isAnime || relatedSeed || country || category || type || year || sortField,
  );
  const searchKeyword = hasStructuredFilter ? "" : cleaned.length >= 2 ? rawQuery.trim() : "";

  return {
    isRandom,
    isTop,
    isShort,
    isAnime,
    relatedSeed,
    year,
    sortField,
    trendingWindow,
    country,
    category,
    type,
    searchKeyword,
  };
}

function inferPersonalCategory(
  personal: MainPersonalizationInput | undefined,
  taxonomies: { categories: Taxonomy[]; countries: Taxonomy[] },
): { slug: string; label: string; sourceTerm: string } | null {
  if (!personal) return null;
  const signals = [
    ...personal.watchedGenres,
    ...personal.recentTopics,
    ...personal.recentSearches,
  ];
  if (signals.length === 0) return null;

  const scores = new Map<string, { slug: string; label: string; sourceTerm: string; count: number }>();
  for (const term of signals) {
    const norm = normalizeVi(term);
    if (norm.length < 2) continue;
    const mood = MOOD_RULES.find((m) => m.patterns.some((p) => includesPhrase(norm, p)));
    const matched = mood
      ? { slug: mood.categorySlug, label: mood.label }
      : matchDynamicTaxonomy(norm, taxonomies.categories);
    if (!matched) continue;
    const cur = scores.get(matched.slug);
    if (cur) {
      cur.count += 1;
    } else {
      scores.set(matched.slug, { ...matched, sourceTerm: term, count: 1 });
    }
  }
  const ranked = [...scores.values()].sort((a, b) => b.count - a.count);
  return ranked[0] ?? null;
}

function pickFreshMovies(
  pool: Array<{ movie: MovieSummary; reason: string }>,
  excludeSet: Set<string>,
  count: number,
  shuffle: boolean,
): BotMovieRecommendation[] {
  const seen = new Set<string>();
  const deduped: Array<{ movie: MovieSummary; reason: string }> = [];
  for (const entry of pool) {
    const slug = entry.movie?.slug?.trim();
    const name = entry.movie?.name?.trim();
    if (!slug || !name || seen.has(slug)) continue;
    seen.add(slug);
    deduped.push(entry);
  }

  let candidates = deduped.filter((e) => !excludeSet.has(e.movie.slug));
  if (candidates.length === 0) {
    candidates = deduped;
  }
  if (shuffle) {
    candidates = seededShuffle(candidates, excludeSet.size + 1);
  }

  return candidates
    .slice(0, count)
    .map((entry) => toRecommendation(entry.movie, entry.reason))
    .filter((m) => isSafePublicMovieHref(m.href));
}

function buildMainFollowUpChips(intent: ParsedMainIntent): string[] {
  const chips: string[] = [];
  if (!intent.isTop) chips.push("Top 10 hôm nay");
  if (intent.trendingWindow !== "week") chips.push("Xem nhiều tuần này");
  if (!intent.type || intent.type.typeSlug !== "phim-thuyet-minh") chips.push("Phim thuyết minh hay");
  if (!intent.isAnime) chips.push("Anime mới");
  if (!intent.isShort) chips.push("Phim ngắn hot");
  if (!intent.relatedSeed) chips.push("Phim giống Mai");
  return chips.slice(0, 4);
}

async function fetchJsonInternal<T>(
  pathWithQuery: string,
  headers?: Record<string, string>,
  timeoutMs = 10_000,
): Promise<T | null> {
  try {
    const res = await fetch(`${INTERNAL_API_BASE}${pathWithQuery}`, {
      method: "GET",
      cache: "no-store",
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const json = (await res.json().catch(() => null)) as { data?: T } | T | null;
    if (!json || typeof json !== "object") return null;
    if ("data" in (json as Record<string, unknown>)) {
      return (json as { data?: T }).data ?? null;
    }
    return json as T;
  } catch {
    return null;
  }
}

async function handleMainRecommend(
  rawQuery: string,
  excludeSlugs: string[],
  offset: number,
  personal?: MainPersonalizationInput,
): Promise<BotRecommendResponse> {
  const query = rawQuery.trim();
  const excludeSet = new Set(excludeSlugs.map((s) => s.trim()).filter(Boolean));
  const taxonomies = await getDynamicTaxonomies();
  const intent = parseMainIntent(query, taxonomies);
  const pool: Array<{ movie: MovieSummary; reason: string }> = [];

  let intentLabel = "discover";
  let reply = "";

  try {
    if (intent.relatedSeed) {
      intentLabel = "related";
      const searchPage = await api.search(intent.relatedSeed, { limit: 5 });
      const seedMovie = searchPage.items?.[0];
      if (seedMovie?.slug) {
        const qs = new URLSearchParams({ provider: seedMovie.provider || "kkphim" });
        const related = await fetchJsonInternal<{ items?: MovieSummary[]; reason?: string }>(
          `/api/v1/movies/${encodeURIComponent(seedMovie.slug)}/related?${qs.toString()}`,
        );
        for (const mv of related?.items ?? []) {
          pool.push({
            movie: mv,
            reason: buildReasonWithMeta(related?.reason || `Gần giống ${seedMovie.name}`, mv),
          });
        }
        if (pool.length > 0) {
          reply = `Dựa trên "${seedMovie.name}" trong kho VuaPhim, đây là những phim tương đồng nhất:`;
        } else {
          reply = `Mình tìm thấy "${seedMovie.name}" nhưng chưa có đủ phim tương đồng, gửi bạn vài phim liên quan:`;
          for (const mv of searchPage.items ?? []) {
            pool.push({ movie: mv, reason: buildReasonWithMeta(`Khớp "${intent.relatedSeed}"`, mv) });
          }
        }
      } else {
        const latest = await api.latest({ limit: 12 });
        for (const mv of latest.items ?? []) {
          pool.push({ movie: mv, reason: buildReasonWithMeta("Mới cập nhật", mv) });
        }
        reply = `Chưa tìm thấy phim gốc "${intent.relatedSeed}" trong kho. Bạn xem thử vài phim mới cập nhật này nhé:`;
      }
    } else if (intent.searchKeyword) {
      intentLabel = "search";
      const page = await api.search(intent.searchKeyword, { limit: 16 });
      for (const movie of page.items ?? []) {
        pool.push({
          movie,
          reason: buildReasonWithMeta(`Khớp từ khoá "${intent.searchKeyword}"`, movie),
        });
      }
      if (pool.length > 0) {
        reply = `Mình tìm thấy các phim khớp trực tiếp với "${intent.searchKeyword}" trong kho VuaPhim:`;
      } else {
        const latest = await api.latest({ limit: 12 });
        for (const movie of latest.items ?? []) {
          pool.push({ movie, reason: buildReasonWithMeta("Mới cập nhật", movie) });
        }
        reply = `Mình chưa thấy phim nào khớp đúng "${intent.searchKeyword}" trong kho. Bạn xem thử vài phim mới cập nhật này nhé:`;
      }
    } else if (intent.isShort) {
      intentLabel = "short_drama";
      const norm = normalizeVi(query);
      const shortCategory = includesPhrase(norm, "ngon tinh")
        ? "ngon-tinh"
        : includesPhrase(norm, "tong tai")
          ? "tong-tai"
          : undefined;
      const shortQuery = shortCategory ? "" : intent.searchKeyword;
      const qs = new URLSearchParams({
        page: String(offset > 0 ? Math.min(3, (offset % 3) + 1) : 1),
        limit: "20",
      });
      if (shortQuery) qs.set("q", shortQuery);
      if (shortCategory) qs.set("category", shortCategory);

      const searchData = await fetchJsonInternal<PageResponse<MovieSummary>>(
        `/api/v1/movies/short-dramas/search?${qs.toString()}`,
      );
      const items =
        searchData?.items && searchData.items.length > 0
          ? searchData.items
          : (await api.listShortDramas({ limit: 20, category: shortCategory, sort: "most_viewed" })).items;

      for (const movie of items ?? []) {
        pool.push({ movie, reason: buildReasonWithMeta("Phim ngắn đang hot", movie) });
      }
      reply = shortCategory
        ? `Những bộ Phim Ngắn chủ đề ${shortCategory === "ngon-tinh" ? "ngôn tình" : "tổng tài"} có thật trong kho:`
        : "Vài bộ Phim Ngắn đang được xem nhiều trong kho để bạn cày nhanh:";
    } else if (intent.isAnime) {
      intentLabel = "anime";
      const norm = normalizeVi(query);
      const animeKw = norm.replace(FILLER_REGEX, " ").replace(/\b(anime|hoat hinh|moi|nhat|donghua)\b/g, " ").trim();
      const qs = new URLSearchParams({
        keyword: animeKw,
        page: String(offset > 0 ? Math.min(3, (offset % 3) + 1) : 1),
        limit: "20",
      });
      const [playableRes, trendAnimeRes] = await Promise.allSettled([
        fetchJsonInternal<PageResponse<MovieSummary>>(`/api/v1/anime/playable-search?${qs.toString()}`),
        fetchJsonInternal<PageResponse<{ title?: { native?: string; romaji?: string; english?: string } | string }>>(
          "/api/v1/anime/trending?page=1&perPage=6",
        ),
      ]);
      const playableItems =
        playableRes.status === "fulfilled" && playableRes.value?.items?.length
          ? playableRes.value.items
          : (await api.listByType("hoat-hinh", { limit: 20, sortField: intent.sortField, year: intent.year ?? undefined }))
              .items;

      for (const movie of playableItems ?? []) {
        pool.push({ movie, reason: buildReasonWithMeta("Anime phát được ngay", movie) });
      }
      const trendingHint =
        trendAnimeRes.status === "fulfilled" && trendAnimeRes.value?.items?.length
          ? trendAnimeRes.value.items
              .map((a) => (typeof a.title === "string" ? a.title : a.title?.english || a.title?.romaji || ""))
              .filter(Boolean)
              .slice(0, 3)
              .join(", ")
          : "";
      reply = trendingHint
        ? `Đây là các bộ Anime xem được ngay trên VuaPhim (xu hướng anime quốc tế nổi bật: ${trendingHint}):`
        : "Đây là các bộ Anime / Hoạt Hình xem được ngay trong kho VuaPhim:";
    } else if (intent.isTop && !intent.category && !intent.country && !intent.year) {
      intentLabel = "top10";
      const trendingType =
        intent.type && ["phim-bo", "phim-le", "hoat-hinh"].includes(intent.type.typeSlug)
          ? intent.type.typeSlug
          : "all";
      const [top10Res, trendingRes] = await Promise.allSettled([
        api.top10(),
        api.trending({ type: trendingType, window: intent.trendingWindow, limit: 16 }),
      ]);
      if (intent.trendingWindow === "all" && trendingType === "all" && top10Res.status === "fulfilled") {
        for (const item of top10Res.value.items ?? []) {
          if (!item.movie) continue;
          pool.push({
            movie: item.movie,
            reason: buildReasonWithMeta(`Top ${item.rank} BXH`, item.movie),
          });
        }
      }
      if (trendingRes.status === "fulfilled" && trendingRes.value?.length) {
        const winLabel =
          intent.trendingWindow === "today"
            ? "hôm nay"
            : intent.trendingWindow === "week"
              ? "tuần này"
              : "xu hướng";
        for (const item of trendingRes.value) {
          if (!item.movie) continue;
          pool.push({
            movie: item.movie,
            reason: buildReasonWithMeta(`Xem nhiều ${winLabel} #${item.rank}`, item.movie),
          });
        }
      }
      reply =
        pool.length > 0
          ? `Đây là bảng xếp hạng thật (${intent.trendingWindow === "today" ? "hôm nay" : intent.trendingWindow === "week" ? "tuần này" : "nổi bật"}) trên VuaPhim:`
          : "Hiện chưa tải được bảng xếp hạng, bạn thử lại sau giây lát nhé.";
    } else if (intent.isRandom && !intent.category && !intent.country && !intent.type && !intent.year && !intent.sortField) {
      const personalCat = inferPersonalCategory(personal, taxonomies);
      if (personalCat) {
        intentLabel = "personalized";
        const resPage = await api.listByCategory(personalCat.slug, {
          limit: 20,
          sortField: "most_viewed",
          page: offset > 0 ? Math.min(3, (offset % 3) + 1) : 1,
        });
        for (const movie of resPage.items ?? []) {
          pool.push({ movie, reason: buildReasonWithMeta(`Hợp gu ${personalCat.label}`, movie) });
        }
        reply = `Dựa trên chủ đề bạn hay quan tâm ("${personalCat.sourceTerm}"), mình gợi ý vài phim ${personalCat.label} đang có sẵn trong kho:`;
      } else {
        intentLabel = "random";
        const [topRes, trendRes, latestRes] = await Promise.allSettled([
          api.top10(),
          api.trending({ window: "week", limit: 16 }),
          api.latest({ limit: 18 }),
        ]);
        if (topRes.status === "fulfilled") {
          for (const item of topRes.value.items ?? []) {
            if (item.movie) pool.push({ movie: item.movie, reason: buildReasonWithMeta(`Top ${item.rank}`, item.movie) });
          }
        }
        if (trendRes.status === "fulfilled") {
          for (const item of trendRes.value) {
            if (item.movie) pool.push({ movie: item.movie, reason: buildReasonWithMeta("Xu hướng tuần", item.movie) });
          }
        }
        if (latestRes.status === "fulfilled") {
          for (const item of latestRes.value.items ?? []) {
            pool.push({ movie: item, reason: buildReasonWithMeta("Mới cập nhật", item) });
          }
        }
        reply = "Mình rút ngẫu nhiên vài tựa phim có thật trong kho cho bạn đổi gió:";
      }
    } else {
      const filters = {
        limit: 20,
        year: intent.year ?? undefined,
        country: intent.country?.slug,
        category: intent.category?.slug,
        sortField: intent.sortField,
        page: offset > 0 ? Math.min(3, (offset % 3) + 1) : 1,
      };
      let resPage: PageResponse<MovieSummary>;
      if (intent.type) {
        intentLabel = intent.type.typeSlug;
        resPage = await api.listByType(intent.type.typeSlug, filters);
      } else if (intent.category) {
        intentLabel = intent.category.slug;
        resPage = await api.listByCategory(intent.category.slug, {
          limit: 20,
          year: intent.year ?? undefined,
          country: intent.country?.slug,
          sortField: intent.sortField,
          page: filters.page,
        });
      } else if (intent.country) {
        intentLabel = intent.country.slug;
        resPage = await api.listByCountry(intent.country.slug, {
          limit: 20,
          year: intent.year ?? undefined,
          sortField: intent.sortField,
          page: filters.page,
        });
      } else if (intent.year) {
        intentLabel = `year-${intent.year}`;
        resPage = await api.listByYear(intent.year, {
          limit: 20,
          sortField: intent.sortField,
          page: filters.page,
        });
      } else if (intent.sortField === "most_viewed") {
        intentLabel = "most_viewed";
        resPage = await api.listByType("all", { limit: 20, sortField: "most_viewed", page: filters.page });
      } else if (intent.sortField === "tmdb") {
        intentLabel = "top_rated";
        resPage = await api.listByType("all", { limit: 20, sortField: "tmdb", page: filters.page });
      } else {
        intentLabel = "latest";
        resPage = await api.latest({ limit: 20, page: filters.page });
      }

      const descParts: string[] = [];
      if (intent.type) descParts.push(intent.type.label);
      if (intent.category) descParts.push(intent.category.label);
      if (intent.country) descParts.push(intent.country.label);
      if (intent.year) descParts.push(String(intent.year));
      if (intent.sortField === "most_viewed") descParts.push("Xem nhiều");
      if (intent.sortField === "tmdb") descParts.push("Điểm cao");
      const descLabel = descParts.join(" · ") || "Mới cập nhật";

      for (const movie of resPage.items ?? []) {
        pool.push({ movie, reason: buildReasonWithMeta(descLabel, movie) });
      }

      if (pool.length === 0) {
        const fallback = await api.latest({ limit: 16 });
        for (const movie of fallback.items ?? []) {
          pool.push({ movie, reason: buildReasonWithMeta("Mới cập nhật", movie) });
        }
        reply = `Chưa thấy phim khớp đủ tiêu chí "${descLabel}". Mình gửi tạm vài phim mới cập nhật trong kho để bạn tham khảo:`;
      } else if (intent.category?.replyHint) {
        reply = `Đây là gợi ý ${descLabel} — ${intent.category.replyHint} từ kho phim VuaPhim:`;
      } else {
        reply = `Mình chọn lọc vài phim thật thuộc nhóm ${descLabel} để bạn xem ngay:`;
      }
    }
  } catch {
    return {
      reply: "Kho phim đang phản hồi chậm một chút, bạn bấm thử lại sau vài giây nhé.",
      intent: "error",
      movies: [],
      followUpChips: DEFAULT_MAIN_CHIPS.slice(0, 4),
      scope: "main",
    };
  }

  const shouldShuffle = intent.isRandom || offset > 0 || excludeSet.size > 0;
  const movies = pickFreshMovies(pool, excludeSet, 6, shouldShuffle);

  if (movies.length === 0 && !reply) {
    reply = "Hiện chưa tìm được phim phù hợp trong kho. Bạn thử chọn nhanh một gợi ý bên dưới nhé:";
  }

  return {
    reply,
    intent: intentLabel,
    movies,
    followUpChips: query ? buildMainFollowUpChips(intent) : DEFAULT_MAIN_CHIPS.slice(0, 4),
    scope: "main",
  };
}

// ------------------------------------------------------------------ Adult 18+ specialist (isolated)

function formatDuration(sec?: number | null): string | null {
  if (typeof sec !== "number" || !Number.isFinite(sec) || sec <= 0) return null;
  const total = Math.floor(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function toAdultRecommendation(video: AdultPublicVideo, baseReason: string): BotMovieRecommendation | null {
  const slug = video.slug?.trim();
  const title = video.title?.trim();
  if (!slug || !title) return null;
  const href = `/phim18/xem/${encodeURIComponent(slug)}`;
  if (!isSafeAdultVideoHref(href)) return null;

  const yearMatch = video.publishedAt?.match(/^(\d{4})/);
  const year = yearMatch ? Number.parseInt(yearMatch[1], 10) : null;
  const height = typeof video.height === "number" ? video.height : 0;
  const quality = height >= 1080 ? "FHD" : height >= 720 ? "HD" : null;
  const durationLabel = formatDuration(video.durationSec);
  const typeLabel =
    video.type === "HENTAI"
      ? "Hentai"
      : video.type === "REELS"
        ? "Clip ngắn"
        : video.type === "MOVIE_18"
          ? "Phim dài 18+"
          : "Video 18+";
  const reasonParts = [baseReason || typeLabel];
  if (durationLabel) reasonParts.push(durationLabel);

  return {
    slug,
    name: title,
    originName: null,
    posterUrl: typeof video.posterUrl === "string" && video.posterUrl.trim() ? video.posterUrl.trim() : null,
    year: year && year >= 1900 && year <= 2100 ? year : null,
    quality,
    rating: null,
    provider: "adult",
    href,
    reason: reasonParts.slice(0, 2).join(" · "),
    durationSec: typeof video.durationSec === "number" ? video.durationSec : null,
    views: typeof video.viewCount === "number" ? video.viewCount : null,
    likes: typeof video.likeCount === "number" ? video.likeCount : null,
    category: video.categorySlug ?? null,
    videoType: video.type ?? null,
    genres: video.categorySlug ?? typeLabel,
  };
}

interface AdultAccessResult {
  allowed: boolean;
  headers: Record<string, string>;
  errorCode?: string;
}

async function verifyAdultAccess(request: NextRequest): Promise<AdultAccessResult> {
  const viewerSession = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  if (!viewerSession || viewerSession.mode !== "user" || !viewerSession.backendToken) {
    return { allowed: false, headers: {}, errorCode: "ADULT_GATE_REQUIRED" };
  }

  const gateCookie = await verifyAdultGateCookie(
    request.cookies.get(ADULT_GATE_COOKIE_NAME)?.value,
    viewerSession.id,
  );
  const explicitGateHeader = request.headers.get("x-adult-gate")?.trim();
  const gateToken = gateCookie?.backendGateToken || explicitGateHeader || "";
  if (!gateToken) {
    return { allowed: false, headers: {}, errorCode: "ADULT_GATE_REQUIRED" };
  }

  const headers = await buildViewerForwardHeaders(request, {
    Accept: "application/json",
    "x-adult-gate": gateToken,
  });
  return { allowed: true, headers };
}

async function handleAdultRecommend(
  rawQuery: string,
  excludeSlugs: string[],
  offset: number,
  adultHeaders: Record<string, string>,
): Promise<BotRecommendResponse> {
  const query = rawQuery.trim();
  const norm = normalizeVi(query);
  const excludeSet = new Set(excludeSlugs.map((s) => s.trim()).filter(Boolean));

  const isTopToday = includesPhrase(norm, "top hom nay") || includesPhrase(norm, "hom nay");
  const isReels = includesPhrase(norm, "reels") || includesPhrase(norm, "clip ngan") || includesPhrase(norm, "video ngan");
  const isHentai = includesPhrase(norm, "hentai") || includesPhrase(norm, "hoat hinh 18");
  const isLong = includesPhrase(norm, "video dai") || includesPhrase(norm, "phim dai") || includesPhrase(norm, "dai nhat");
  const isLikes = includesPhrase(norm, "luot thich") || includesPhrase(norm, "like") || includesPhrase(norm, "duoc thich");
  const isWeek = includesPhrase(norm, "tuan nay");
  const isAllViews = includesPhrase(norm, "xem nhieu") || includesPhrase(norm, "hot") || includesPhrase(norm, "pho bien");
  const isNew = includesPhrase(norm, "moi nhat") || includesPhrase(norm, "moi");

  const videoType = isHentai ? "HENTAI" : isReels ? "REELS" : isLong ? "MOVIE_18" : "";
  const sort = isLikes
    ? "likes"
    : isTopToday
      ? "views_today"
      : isWeek
        ? "views_week"
        : isAllViews
          ? "views_all"
          : isLong
            ? "duration"
            : "new";

  const cleanedKeyword = norm
    .replace(/\b(18|top|hom nay|tuan nay|hentai|reels|clip ngan|video ngan|video dai|phim dai|dai nhat|nhieu|luot thich|like|xem nhieu|hot|moi nhat|moi|cho|tim|goi y)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  let rawVideos: AdultPublicVideo[] = [];
  let intentLabel = "adult_catalog";
  let reply = "";

  if (isTopToday && !videoType && !cleanedKeyword) {
    intentLabel = "adult_top_today";
    rawVideos = (await fetchJsonInternal<AdultPublicVideo[]>("/api/v1/adult/discovery/top-today", adultHeaders)) ?? [];
    reply = "Top video xem nhiều hôm nay trong khu vực /phim18:";
  } else if (isReels && !cleanedKeyword && !isLikes && !isAllViews && !isWeek) {
    intentLabel = "adult_reels";
    const page = await fetchJsonInternal<{ items?: AdultPublicVideo[] }>(
      "/api/v1/adult/discovery/reels?limit=16",
      adultHeaders,
    );
    rawVideos = page?.items ?? [];
    reply = "Những clip ngắn nổi bật trong mục Reels /phim18:";
  } else if (isNew && !videoType && !cleanedKeyword && !isLikes && !isAllViews) {
    intentLabel = "adult_new";
    rawVideos = (await fetchJsonInternal<AdultPublicVideo[]>("/api/v1/adult/discovery/new?limit=20", adultHeaders)) ?? [];
    reply = "Video mới đăng gần đây trong kho /phim18:";
  } else {
    const qs = new URLSearchParams({ sort, limit: "20" });
    if (videoType) qs.set("type", videoType);
    if (cleanedKeyword.length >= 2) qs.set("q", query);
    const page = await fetchJsonInternal<{ items?: AdultPublicVideo[] }>(
      `/api/v1/adult/videos?${qs.toString()}`,
      adultHeaders,
    );
    rawVideos = page?.items ?? [];
    const desc = [
      videoType === "HENTAI" ? "Hentai" : videoType === "REELS" ? "Clip ngắn" : videoType === "MOVIE_18" ? "Phim dài 18+" : "Video 18+",
      sort === "likes"
        ? "nhiều lượt thích"
        : sort === "views_today"
          ? "top hôm nay"
          : sort === "views_week"
            ? "xem nhiều tuần này"
            : sort === "views_all"
              ? "xem nhiều nhất"
              : sort === "duration"
                ? "thời lượng dài"
                : "mới nhất",
    ].join(" · ");
    reply =
      rawVideos.length > 0
        ? `Mình lọc từ kho /phim18 theo tiêu chí ${desc}:`
        : "Chưa tìm thấy video khớp trong kho /phim18. Bạn thử chọn nhanh gợi ý bên dưới nhé:";
  }

  const baseReason =
    sort === "likes"
      ? "Nhiều lượt thích"
      : sort === "views_today"
        ? "Top hôm nay"
        : sort === "views_week"
          ? "Xem nhiều tuần"
          : sort === "views_all"
            ? "Xem nhiều"
            : sort === "duration"
              ? "Video dài"
              : "Mới nhất";

  const seen = new Set<string>();
  const converted: BotMovieRecommendation[] = [];
  for (const v of rawVideos) {
    const rec = toAdultRecommendation(v, baseReason);
    if (!rec || seen.has(rec.slug)) continue;
    seen.add(rec.slug);
    converted.push(rec);
  }

  let candidates = converted.filter((m) => !excludeSet.has(m.slug));
  if (candidates.length === 0) candidates = converted;
  if (offset > 0 || excludeSet.size > 0) {
    candidates = seededShuffle(candidates, offset + excludeSet.size + 1);
  }

  return {
    reply,
    intent: intentLabel,
    movies: candidates.slice(0, 6),
    followUpChips: DEFAULT_ADULT_CHIPS.slice(0, 4),
    scope: "adult",
  };
}

// ------------------------------------------------------------------ Shared helpers

function normalizeQuota(raw: unknown): BotQuotaInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const limit = typeof obj.limit === "number" && Number.isFinite(obj.limit) ? Math.max(0, Math.floor(obj.limit)) : null;
  if (limit === null) return null;
  const used = typeof obj.used === "number" && Number.isFinite(obj.used) ? Math.max(0, Math.floor(obj.used)) : 0;
  const remaining =
    typeof obj.remaining === "number" && Number.isFinite(obj.remaining)
      ? Math.max(0, Math.floor(obj.remaining))
      : Math.max(0, limit - used);
  const isVip = Boolean(obj.isVip ?? obj.vip ?? obj.vipActive);
  const resetAt = typeof obj.resetAt === "string" && obj.resetAt.trim() ? obj.resetAt.trim() : null;
  return { used, limit, remaining, isVip, resetAt };
}

function normalizeBackendQuota(
  data: Record<string, unknown>,
  fallbackRoot?: Record<string, unknown> | null,
): BotQuotaInfo | null {
  const nested = normalizeQuota(data.quota ?? fallbackRoot?.quota);
  if (nested) return nested;
  const limitRaw = data.dailyLimit ?? fallbackRoot?.dailyLimit;
  const remainingRaw = data.remainingQuota ?? fallbackRoot?.remainingQuota;
  if (typeof limitRaw === "number" && Number.isFinite(limitRaw) && limitRaw > 0) {
    const limit = Math.floor(limitRaw);
    const remaining =
      typeof remainingRaw === "number" && Number.isFinite(remainingRaw)
        ? Math.max(0, Math.min(limit, Math.floor(remainingRaw)))
        : limit;
    const used = Math.max(0, limit - remaining);
    const isVip = Boolean(data.isVip ?? fallbackRoot?.isVip);
    return { used, limit, remaining, isVip, resetAt: null };
  }
  return null;
}

function normalizeHistoryMessages(raw: unknown, scope: BotScope): BotHistoryMessage[] {
  if (!Array.isArray(raw)) return [];
  const isSafeHref = scope === "adult" ? isSafeAdultVideoHref : isSafePublicMovieHref;
  const out: BotHistoryMessage[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const m = item as Record<string, unknown>;
    const roleRaw = typeof m.role === "string" ? m.role.trim().toLowerCase() : "";
    const role: "user" | "bot" | null =
      roleRaw === "user" ? "user" : roleRaw === "bot" || roleRaw === "assistant" || roleRaw === "model" ? "bot" : null;
    const text =
      (typeof m.text === "string" && m.text) ||
      (typeof m.content === "string" && m.content) ||
      (typeof m.message === "string" && m.message) ||
      "";
    if (!role || !text.trim()) continue;
    const createdRaw = m.createdAt;
    const createdAt =
      typeof createdRaw === "number" && Number.isFinite(createdRaw)
        ? createdRaw
        : typeof createdRaw === "string" && Number.isFinite(Date.parse(createdRaw))
          ? Date.parse(createdRaw)
          : Date.now();
    const movies = Array.isArray(m.movies)
      ? m.movies.filter((mv): mv is BotMovieRecommendation => {
          if (!mv || typeof mv !== "object") return false;
          const rec = mv as Record<string, unknown>;
          return isSafeHref(rec.href) && typeof rec.slug === "string" && typeof rec.name === "string";
        }).slice(0, 8)
      : [];
    out.push({
      id: typeof m.id === "string" && m.id.trim() ? m.id.trim() : `h-${out.length}-${createdAt}`,
      role,
      text,
      ...(movies.length > 0 ? { movies } : {}),
      createdAt,
    });
  }
  return out;
}

function orderVerifiedCandidates(reply: string, safeCandidates: BotMovieRecommendation[]): BotMovieRecommendation[] {
  if (!reply || safeCandidates.length === 0) return safeCandidates;
  const normReply = normalizeVi(reply);
  const mentioned: BotMovieRecommendation[] = [];
  const rest: BotMovieRecommendation[] = [];
  for (const movie of safeCandidates) {
    const normTitle = normalizeVi(movie.name);
    const matchesSlug = movie.slug.length >= 3 && reply.toLowerCase().includes(movie.slug.toLowerCase());
    const matchesTitle = normTitle.length >= 3 && normReply.includes(normTitle);
    if (matchesSlug || matchesTitle) {
      mentioned.push(movie);
    } else {
      rest.push(movie);
    }
  }
  return mentioned.length > 0 ? [...mentioned, ...rest].slice(0, safeCandidates.length) : safeCandidates;
}

function unwrapEnvelope(json: unknown): Record<string, unknown> {
  if (!json || typeof json !== "object") return {};
  const root = json as Record<string, unknown>;
  if (root.data && typeof root.data === "object" && !Array.isArray(root.data)) {
    return root.data as Record<string, unknown>;
  }
  return root;
}

async function isSignedInViewer(request: NextRequest): Promise<boolean> {
  const session = await verifyViewerCookie(request.cookies.get(VIEWER_COOKIE_NAME)?.value);
  return Boolean(session && session.mode === "user" && session.backendToken);
}

function toMovieContext(candidates: BotMovieRecommendation[]) {
  return candidates.slice(0, 10).map((m) => ({
    title: m.name,
    slug: m.slug,
    provider: m.provider,
    year: m.year !== null ? String(m.year) : null,
    genres: m.genres ?? null,
    quality: m.quality ?? null,
    rating: m.rating !== null ? String(m.rating) : null,
    lang: m.lang ?? null,
    episodeCurrent: m.episodeCurrent ?? null,
    reason: m.reason,
    url: m.href,
  }));
}

// ------------------------------------------------------------------ Route Handlers

export async function GET(request: NextRequest) {
  const scope = resolveScope(request.nextUrl.searchParams.get("scope"));
  const headersOut = responseHeadersFor(scope);
  const action = request.nextUrl.searchParams.get("action")?.trim().toLowerCase() ?? "";
  const hasQueryParam = request.nextUrl.searchParams.has("q");

  if (scope === "adult") {
    const access = await verifyAdultAccess(request);
    if (!access.allowed) {
      return NextResponse.json(
        {
          authenticated: false,
          messages: [],
          quota: null,
          retentionHours: 48,
          errorCode: access.errorCode ?? "ADULT_GATE_REQUIRED",
          scope: "adult",
        } satisfies BotHistoryResponse,
        { status: 403, headers: headersOut },
      );
    }
    if (hasQueryParam && action !== "history") {
      const q = request.nextUrl.searchParams.get("q") ?? "top hôm nay";
      const offset = Math.max(0, Number.parseInt(request.nextUrl.searchParams.get("offset") ?? "0", 10) || 0);
      const exclude = (request.nextUrl.searchParams.get("exclude") ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 60);
      const data = await handleAdultRecommend(q, exclude, offset, access.headers);
      return NextResponse.json({ ...data, source: "catalog" as const, fallback: false }, { headers: headersOut });
    }
  }

  if (action === "history" || !hasQueryParam) {
    const signedIn = await isSignedInViewer(request);
    if (!signedIn) {
      const payload: BotHistoryResponse = {
        authenticated: false,
        messages: [],
        quota: null,
        retentionHours: 48,
        scope,
      };
      return NextResponse.json(payload, { headers: headersOut });
    }

    try {
      const headers = await buildViewerForwardHeaders(request, { Accept: "application/json" });
      const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/bot/history?scope=${scope}`, {
        method: "GET",
        cache: "no-store",
        headers,
        signal: AbortSignal.timeout(10_000),
      });
      if (!upstream.ok) {
        return NextResponse.json(
          {
            authenticated: true,
            messages: [],
            quota: null,
            retentionHours: 48,
            fallback: true,
            errorCode: "BOT_UPSTREAM_ERROR",
            scope,
          } satisfies BotHistoryResponse,
          { headers: headersOut },
        );
      }
      const json = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
      const body = unwrapEnvelope(json);
      const rawMessages = body.messages ?? body.items ?? body.history ?? [];
      const ttlRaw = body.ttlHours ?? body.retentionHours;
      const retentionHours =
        typeof ttlRaw === "number" && Number.isFinite(ttlRaw) ? Math.max(1, Math.floor(ttlRaw)) : 48;
      const errorCode = typeof body.errorCode === "string" && body.errorCode.trim() ? body.errorCode.trim() : null;
      return NextResponse.json(
        {
          authenticated: true,
          messages: normalizeHistoryMessages(rawMessages, scope),
          quota: normalizeBackendQuota(body, json),
          retentionHours,
          errorCode,
          scope,
        } satisfies BotHistoryResponse,
        { headers: headersOut },
      );
    } catch {
      return NextResponse.json(
        {
          authenticated: true,
          messages: [],
          quota: null,
          retentionHours: 48,
          fallback: true,
          errorCode: "BOT_UPSTREAM_ERROR",
          scope,
        } satisfies BotHistoryResponse,
        { headers: headersOut },
      );
    }
  }

  const q = request.nextUrl.searchParams.get("q") ?? "top 10 hôm nay";
  const offset = Math.max(0, Number.parseInt(request.nextUrl.searchParams.get("offset") ?? "0", 10) || 0);
  const exclude = (request.nextUrl.searchParams.get("exclude") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 60);

  const data = await handleMainRecommend(q, exclude, offset);
  return NextResponse.json({ ...data, source: "catalog" as const, fallback: false }, { headers: headersOut });
}

export async function DELETE(request: NextRequest) {
  const scope = resolveScope(request.nextUrl.searchParams.get("scope"));
  const headersOut = responseHeadersFor(scope);

  if (scope === "adult") {
    const access = await verifyAdultAccess(request);
    if (!access.allowed) {
      return NextResponse.json(
        { success: false, code: "ADULT_GATE_REQUIRED", message: "Vui lòng xác nhận đủ 18 tuổi." },
        { status: 403, headers: headersOut },
      );
    }
  }

  const signedIn = await isSignedInViewer(request);
  if (!signedIn) {
    return NextResponse.json(
      { success: false, code: "UNAUTHORIZED", message: "Vui lòng đăng nhập để xoá lịch sử." },
      { status: 401, headers: headersOut },
    );
  }

  try {
    const headers = await buildViewerForwardHeaders(request, { Accept: "application/json" });
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/bot/history?scope=${scope}`, {
      method: "DELETE",
      cache: "no-store",
      headers,
      signal: AbortSignal.timeout(10_000),
    });
    if (!upstream.ok && upstream.status !== 404) {
      return NextResponse.json(
        { success: false, code: "BOT_UPSTREAM_ERROR", message: "Không xoá được lịch sử trò chuyện." },
        { status: upstream.status >= 500 ? 502 : upstream.status, headers: headersOut },
      );
    }
    return NextResponse.json(
      { success: true, cleared: true, scope, ...(upstream.status === 404 ? { fallback: true } : {}) },
      { headers: headersOut },
    );
  } catch {
    return NextResponse.json({ success: true, cleared: true, scope, fallback: true }, { headers: headersOut });
  }
}

export async function POST(request: NextRequest) {
  const body = (await request.json().catch(() => null)) as {
    query?: unknown;
    message?: unknown;
    scope?: unknown;
    offset?: unknown;
    excludeSlugs?: unknown;
    recentTopics?: unknown;
    recentSearches?: unknown;
    watchedGenres?: unknown;
  } | null;

  const scope = resolveScope(body?.scope ?? request.nextUrl.searchParams.get("scope"));
  const headersOut = responseHeadersFor(scope);
  const rawPrompt =
    typeof body?.query === "string"
      ? body.query
      : typeof body?.message === "string"
        ? body.message
        : scope === "adult"
          ? "top hôm nay 18+"
          : "top 10 hôm nay";
  const query = rawPrompt.slice(0, 200).trim();
  const offset =
    typeof body?.offset === "number" && Number.isFinite(body.offset)
      ? Math.max(0, Math.floor(body.offset))
      : 0;
  const excludeSlugs = Array.isArray(body?.excludeSlugs)
    ? body.excludeSlugs.filter((s): s is string => typeof s === "string").slice(0, 60)
    : [];

  let catalogData: BotRecommendResponse;
  let safeCandidates: BotMovieRecommendation[];

  if (scope === "adult") {
    const access = await verifyAdultAccess(request);
    if (!access.allowed) {
      return NextResponse.json(
        {
          reply: "Vui lòng xác nhận đủ 18 tuổi để sử dụng trợ lý khu vực /phim18.",
          intent: "adult_gate_required",
          movies: [],
          followUpChips: [],
          source: "catalog",
          fallback: true,
          code: "ADULT_GATE_REQUIRED",
          errorCode: "ADULT_GATE_REQUIRED",
          scope: "adult",
        } satisfies BotRecommendResponse,
        { status: 403, headers: headersOut },
      );
    }
    catalogData = await handleAdultRecommend(query || "top hôm nay 18+", excludeSlugs, offset, access.headers);
    safeCandidates = catalogData.movies.filter((m) => isSafeAdultVideoHref(m.href));
  } else {
    const personal: MainPersonalizationInput = {
      recentTopics: sanitizeStringList(body?.recentTopics),
      recentSearches: sanitizeStringList(body?.recentSearches),
      watchedGenres: sanitizeStringList(body?.watchedGenres),
    };
    catalogData = await handleMainRecommend(query || "top 10 hôm nay", excludeSlugs, offset, personal);
    safeCandidates = catalogData.movies.filter((m) => isSafePublicMovieHref(m.href));
  }

  const signedIn = await isSignedInViewer(request);
  if (!signedIn) {
    return NextResponse.json(
      { ...catalogData, movies: safeCandidates, source: "catalog" as const, fallback: false, errorCode: null, scope },
      { headers: headersOut },
    );
  }

  try {
    const headers = await buildViewerForwardHeaders(request, {
      Accept: "application/json",
      "content-type": "application/json",
    });
    const upstream = await fetch(`${INTERNAL_API_BASE}/api/v1/bot/chat`, {
      method: "POST",
      cache: "no-store",
      headers,
      body: JSON.stringify({
        message: query || (scope === "adult" ? "top hôm nay 18+" : "top 10 hôm nay"),
        movieContext: toMovieContext(safeCandidates),
        scope,
      }),
      signal: AbortSignal.timeout(35_000),
    });

    const json = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
    const data = unwrapEnvelope(json);
    const errorCode =
      (typeof data.errorCode === "string" && data.errorCode.trim()) ||
      (typeof json?.errorCode === "string" && json.errorCode.trim()) ||
      (typeof data.code === "string" && data.code.trim()) ||
      (typeof json?.code === "string" && json.code.trim()) ||
      null;
    const quota = normalizeBackendQuota(data, json);

    if (upstream.status === 429 || errorCode === "BOT_QUOTA_EXCEEDED") {
      const msg =
        (typeof data.reply === "string" && data.reply.trim()) ||
        (typeof data.message === "string" && data.message.trim()) ||
        (typeof json?.message === "string" && json.message.trim()) ||
        "Bạn đã dùng hết lượt hỏi Gemini AI hôm nay. Hạn mức sẽ được làm mới vào ngày mai nhé.";
      return NextResponse.json(
        {
          reply: msg,
          intent: "quota_exceeded",
          movies: [],
          followUpChips: [],
          quota,
          source: "catalog",
          fallback: true,
          code: "BOT_QUOTA_EXCEEDED",
          errorCode: "BOT_QUOTA_EXCEEDED",
          scope,
        } satisfies BotRecommendResponse,
        { status: 429, headers: headersOut },
      );
    }

    const isFallback = Boolean(data.fallback === true || json?.fallback === true);
    if (!upstream.ok || isFallback || errorCode === "BOT_KEY_MISSING" || errorCode === "BOT_UPSTREAM_ERROR") {
      const resolvedError = errorCode || "BOT_UPSTREAM_ERROR";
      return NextResponse.json(
        {
          ...catalogData,
          movies: safeCandidates,
          quota,
          source: "catalog" as const,
          fallback: true,
          code: resolvedError,
          errorCode: resolvedError,
          scope,
        },
        { headers: headersOut },
      );
    }

    const reply =
      (typeof data.reply === "string" && data.reply.trim()) ||
      catalogData.reply;
    const validatedMovies = orderVerifiedCandidates(reply, safeCandidates);

    const payload: BotRecommendResponse = {
      reply,
      intent: catalogData.intent,
      movies: validatedMovies,
      followUpChips: catalogData.followUpChips,
      quota,
      source: "gemini",
      fallback: false,
      errorCode: null,
      scope,
    };
    return NextResponse.json(payload, { headers: headersOut });
  } catch {
    return NextResponse.json(
      {
        ...catalogData,
        movies: safeCandidates,
        source: "catalog" as const,
        fallback: true,
        code: "BOT_UPSTREAM_ERROR",
        errorCode: "BOT_UPSTREAM_ERROR",
        scope,
      },
      { headers: headersOut },
    );
  }
}
