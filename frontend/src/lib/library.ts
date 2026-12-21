"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  hydrateStorageValue,
  readStorageJson,
  scopedKey,
  useHydrated,
  useLocalStorage,
  useStorageScope,
  writeStorageQuiet,
} from "@/lib/browser-store";
import { PROVIDER_PARAM } from "@/lib/provider-alias";
import {
  groupEntriesForRefresh,
  isPublicAliasedProvider,
  mergeHealedImages,
  snapshotKey,
  type ImageSnapshotLike,
} from "@/lib/snapshot-heal";
import type { MovieDetail, MovieSummary, ProviderCode, TmdbRef } from "@/lib/types";

/**
 * Thu vien ca nhan luu ngay trong trinh duyet: phim da luu va phim dang xem do dang.
 *
 * Ung dung chua co dang nhap nen khong co cach nao gan du lieu nay voi mot tai khoan.
 * Vi vay thu vien nam trong localStorage: rieng tu, khong can server, nhung chi
 * ton tai tren dung trinh duyet do. Muon dong bo nhieu may thi phai them dang nhap
 * va mot noi luu tru phia backend.
 */

const FAVORITES_KEY = "favorites";
const HISTORY_KEY = "history";
const SEARCHES_KEY = "searches";
const POSITIONS_KEY = "positions";
const CHAPTERS_KEY = "chapters";
const RECENT_TOPICS_KEY = "rapphim.recent_topics";

/** Gioi han so muc de localStorage khong phinh to theo thoi gian. */
const MAX_FAVORITES = 200;
const MAX_HISTORY = 30;
const MAX_SEARCHES = 30;
const MAX_CHAPTERS = 50;
const MAX_TOPICS = 24;

/**
 * Anh chup gon cua mot phim - du de dung lai the phim ma khong phai goi lai API,
 * dong thoi giu toi da 6 the loai de phan tich gu xem.
 */
export interface MovieSnapshot {
  slug: string;
  name: string;
  originName: string | null;
  thumbUrl: string | null;
  posterUrl: string | null;
  year: number | null;
  type: string | null;
  quality: string | null;
  lang: string | null;
  time: string | null;
  episodeCurrent: string | null;
  categories?: Array<{ name: string; slug: string }>;
  tmdb: TmdbRef | null;
  provider: ProviderCode;
}

export interface FavoriteEntry extends MovieSnapshot {
  /** Moc thoi gian luu, dung de sap xep moi nhat len dau. */
  savedAt: number;
}

/** Mot lan tim kiem da luu. */
export interface SearchEntry {
  keyword: string;
  /** Moc thoi gian tim. Ban ghi cu chi co chuoi nen khong co moc, luc do bang 0. */
  at: number;
}

export interface HistoryEntry extends MovieSnapshot {
  serverIndex: number;
  episodeIndex: number;
  serverName: string | null;
  episodeName: string | null;
  episodeSlug?: string | null;
  positionSec?: number;
  durationSec?: number;
  watchedAt: number;
}

/** Tinh phan tram tien do xem (1..99), tra null neu khong hop le hoac da xem gan xong. */
export function historyProgressPercent(
  entry: Pick<HistoryEntry, "positionSec" | "durationSec"> | null | undefined,
): number | null {
  const pos = entry?.positionSec;
  const dur = entry?.durationSec;
  if (
    typeof pos !== "number" ||
    typeof dur !== "number" ||
    !Number.isFinite(pos) ||
    !Number.isFinite(dur) ||
    dur <= 0 ||
    pos <= 0
  ) {
    return null;
  }
  const pct = (pos / dur) * 100;
  if (pct < 1 || pct >= 98) return null;
  return Math.min(99, Math.max(1, Math.round(pct)));
}

export function toSnapshot(movie: MovieSummary | MovieDetail): MovieSnapshot {
  return {
    slug: movie.slug,
    name: movie.name,
    originName: movie.originName,
    thumbUrl: movie.thumbUrl,
    posterUrl: movie.posterUrl,
    year: movie.year,
    type: movie.type,
    quality: movie.quality,
    lang: movie.lang,
    time: movie.time,
    episodeCurrent: movie.episodeCurrent,
    categories: (movie.categories ?? []).slice(0, 6).map((c) => ({ name: c.name, slug: c.slug })),
    tmdb: movie.tmdb,
    provider: movie.provider,
  };
}

/** Dung lai MovieSummary tu anh chup de tai su dung cac component san co. */
export function toSummary(snapshot: MovieSnapshot): MovieSummary {
  return {
    ...snapshot,
    id: snapshot.slug,
    categories: (snapshot.categories ?? []).map((c) => ({ id: c.slug, name: c.name, slug: c.slug })),
    countries: [],
    imdb: null,
    modifiedAt: null,
  };
}

function isSnapshot(value: unknown): value is MovieSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const { slug, name, provider } = value as Partial<MovieSnapshot>;
  return typeof slug === "string" && typeof name === "string" && typeof provider === "string";
}

function parseFavorites(value: unknown): FavoriteEntry[] | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (item): item is FavoriteEntry =>
      isSnapshot(item) && typeof (item as FavoriteEntry).savedAt === "number",
  );
}

function dedupeSnapshotEntries<T extends Pick<MovieSnapshot, "provider" | "slug">>(
  entries: T[],
): T[] {
  const aliasedSlugs = new Set<string>();
  for (const item of entries) {
    if (isPublicAliasedProvider(item.provider)) {
      aliasedSlugs.add(item.slug.trim());
    }
  }
  const seenKeys = new Set<string>();
  const out: T[] = [];
  for (const item of entries) {
    const slugKey = item.slug.trim();
    if (!isPublicAliasedProvider(item.provider) && aliasedSlugs.has(slugKey)) {
      continue;
    }
    const key = snapshotKey(item.provider, slugKey);
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push(item);
  }
  return out;
}

function parseHistory(value: unknown): HistoryEntry[] | null {
  if (!Array.isArray(value)) return null;
  const valid = value.filter((item): item is HistoryEntry => {
    if (!isSnapshot(item)) return false;
    const entry = item as HistoryEntry;
    return (
      typeof entry.watchedAt === "number" &&
      Number.isInteger(entry.serverIndex) &&
      Number.isInteger(entry.episodeIndex)
    );
  });
  return dedupeSnapshotEntries(valid);
}

/**
 * Doc lich su tim kiem. Ban cu luu mang chuoi, ban moi luu kem moc thoi gian;
 * ham nay nhan ca hai nen nguoi dung khong mat lich su da co.
 */
function parseSearches(value: unknown): SearchEntry[] | null {
  if (!Array.isArray(value)) return null;

  return value
    .map((item): SearchEntry | null => {
      if (typeof item === "string") {
        return item.trim() ? { keyword: item, at: 0 } : null;
      }
      if (typeof item === "object" && item !== null) {
        const entry = item as Partial<SearchEntry>;
        if (typeof entry.keyword === "string" && entry.keyword.trim()) {
          return { keyword: entry.keyword, at: typeof entry.at === "number" ? entry.at : 0 };
        }
      }
      return null;
    })
    .filter((entry): entry is SearchEntry => entry !== null);
}

const EMPTY_FAVORITES: FavoriteEntry[] = [];
const EMPTY_HISTORY: HistoryEntry[] = [];
const EMPTY_SEARCHES: SearchEntry[] = [];
const EMPTY_TOPICS: RecentTopicEntry[] = [];

interface RecentTopicEntry {
  topic: string;
  slug?: string;
  weight: number;
  at: number;
}

function parseTopics(value: unknown): RecentTopicEntry[] | null {
  if (!Array.isArray(value)) return null;
  const result: RecentTopicEntry[] = [];
  for (const item of value) {
    if (typeof item === "string" && item.trim()) {
      result.push({ topic: item.trim(), weight: 1, at: 0 });
    } else if (typeof item === "object" && item !== null) {
      const entry = item as Partial<RecentTopicEntry>;
      if (typeof entry.topic === "string" && entry.topic.trim()) {
        result.push({
          topic: entry.topic.trim(),
          slug: typeof entry.slug === "string" ? entry.slug : undefined,
          weight: typeof entry.weight === "number" && entry.weight > 0 ? entry.weight : 1,
          at: typeof entry.at === "number" ? entry.at : 0,
        });
      }
    }
  }
  return result;
}

/** Doc nhanh danh sach chu de / tu khoa gan day tu localStorage. */
function readRecentTopics(): RecentTopicEntry[] {
  if (typeof window === "undefined") return EMPTY_TOPICS;
  return readStorageJson<RecentTopicEntry[]>(RECENT_TOPICS_KEY, EMPTY_TOPICS, parseTopics);
}

/** Ghi nhan cac tu khoa hoac the loai vua xem/tim kiem vao rapphim.recent_topics. */
function trackRecentTopics(
  items: Array<string | { topic: string; slug?: string }>,
): void {
  if (typeof window === "undefined" || items.length === 0) return;
  const current = readRecentTopics();
  const next = [...current];
  const now = Date.now();

  for (const raw of items) {
    const topic = (typeof raw === "string" ? raw : raw.topic).trim();
    const slug = typeof raw === "string" ? undefined : raw.slug?.trim() || undefined;
    if (!topic || topic.length < 2) continue;
    const norm = topic.toLowerCase();
    const idx = next.findIndex(
      (entry) => entry.topic.toLowerCase() === norm || (slug && entry.slug === slug),
    );
    if (idx >= 0) {
      const existing = next[idx];
      next.splice(idx, 1);
      next.unshift({
        topic,
        slug: slug ?? existing.slug,
        weight: Math.min(20, existing.weight + 1),
        at: now,
      });
    } else {
      next.unshift({ topic, slug, weight: 1, at: now });
    }
  }

  hydrateStorageValue(RECENT_TOPICS_KEY, next.slice(0, MAX_TOPICS));
}

function extractMovieTopics(
  movie: MovieSummary | MovieDetail,
): Array<{ topic: string; slug?: string }> {
  const topics: Array<{ topic: string; slug?: string }> = [];
  for (const cat of (movie.categories ?? []).slice(0, 4)) {
    if (cat?.name?.trim()) {
      topics.push({ topic: cat.name.trim(), slug: cat.slug });
    }
  }
  return topics;
}

/** Chu de / tu khoa nguoi dung vua xem hoac tim kiem gan day. */
export function useRecentTopics() {
  const [topics, write] = useLocalStorage<RecentTopicEntry[]>(
    RECENT_TOPICS_KEY,
    EMPTY_TOPICS,
    parseTopics,
  );
  const clear = useCallback(() => write(EMPTY_TOPICS), [write]);
  return { topics, clear };
}

/** Danh sach phim da luu, moi nhat dung dau. */
export function useFavorites() {
  const scope = useStorageScope();
  const [favorites, write] = useLocalStorage<FavoriteEntry[]>(
    scopedKey(FAVORITES_KEY, scope),
    EMPTY_FAVORITES,
    parseFavorites,
  );

  const isSaved = useCallback(
    (slug: string, provider: string) =>
      favorites.some((item) => item.slug === slug && item.provider === provider),
    [favorites],
  );

  /** Luu neu chua co, bo luu neu da co. */
  const toggle = useCallback(
    (movie: MovieSummary | MovieDetail) => {
      write((current) => {
        const movieIsAliased = isPublicAliasedProvider(movie.provider);
        const rest = current.filter((item) => {
          if (item.slug !== movie.slug) return true;
          if (item.provider === movie.provider) return false;
          return !(movieIsAliased && !isPublicAliasedProvider(item.provider));
        });
        if (rest.length !== current.length) {
          return rest;
        }
        const entry: FavoriteEntry = { ...toSnapshot(movie), savedAt: Date.now() };
        const topics = extractMovieTopics(movie);
        if (topics.length > 0) {
          queueMicrotask(() => trackRecentTopics(topics));
        }
        return [entry, ...rest].slice(0, MAX_FAVORITES);
      });
    },
    [write],
  );

  const remove = useCallback(
    (slug: string, provider: string) => {
      write((current) =>
        current.filter((item) => !(item.slug === slug && item.provider === provider)),
      );
    },
    [write],
  );

  const clear = useCallback(() => write([]), [write]);

  const refreshImages = useCallback(
    (updates: readonly Pick<MovieSummary, "slug" | "provider" | "thumbUrl" | "posterUrl">[]) => {
      write((current) => {
        const { items, changed } = mergeHealedImages(current, updates);
        return changed ? dedupeSnapshotEntries(items) : current;
      });
    },
    [write],
  );

  return { favorites, isSaved, toggle, remove, clear, refreshImages };
}

/** Lich su xem: phim nao dang xem toi tap nao. */
export function useWatchHistory() {
  const scope = useStorageScope();
  const [history, write] = useLocalStorage<HistoryEntry[]>(
    scopedKey(HISTORY_KEY, scope),
    EMPTY_HISTORY,
    parseHistory,
  );

  const entryFor = useCallback(
    (slug: string, provider: string): HistoryEntry | null =>
      history.find((item) => item.slug === slug && item.provider === provider) ?? null,
    [history],
  );

  /** Ghi lai tap dang xem, day phim len dau danh sach. */
  const record = useCallback(
    (
      movie: MovieSummary | MovieDetail,
      position: {
        serverIndex: number;
        episodeIndex: number;
        serverName: string | null;
        episodeName: string | null;
        episodeSlug?: string | null;
        positionSec?: number;
        durationSec?: number;
      },
    ) => {
      write((current) => {
        const movieIsAliased = isPublicAliasedProvider(movie.provider);
        const existing = current.find(
          (item) =>
            item.slug === movie.slug &&
            (item.provider === movie.provider ||
              (movieIsAliased && !isPublicAliasedProvider(item.provider))),
        );
        const sameEpisode =
          existing !== undefined &&
          existing.serverIndex === position.serverIndex &&
          existing.episodeIndex === position.episodeIndex;
        const hasPosition =
          typeof position.positionSec === "number" && Number.isFinite(position.positionSec);
        const hasDuration =
          typeof position.durationSec === "number" && Number.isFinite(position.durationSec);
        const nextPositionSec = hasPosition
          ? Math.max(0, Math.floor(position.positionSec as number))
          : sameEpisode
            ? existing.positionSec
            : undefined;
        const nextDurationSec = hasDuration
          ? Math.max(0, Math.floor(position.durationSec as number))
          : sameEpisode
            ? existing.durationSec
            : undefined;
        if (
          sameEpisode &&
          current[0] === existing &&
          existing.positionSec === nextPositionSec &&
          existing.durationSec === nextDurationSec
        ) {
          return current;
        }
        const entry: HistoryEntry = {
          ...toSnapshot(movie),
          ...position,
          ...(nextPositionSec !== undefined ? { positionSec: nextPositionSec } : {}),
          ...(nextDurationSec !== undefined ? { durationSec: nextDurationSec } : {}),
          watchedAt: Date.now(),
        };
        const rest = current.filter((item) => {
          if (item.slug !== movie.slug) return true;
          if (item.provider === movie.provider) return false;
          return !(movieIsAliased && !isPublicAliasedProvider(item.provider));
        });
        const topics = !sameEpisode ? extractMovieTopics(movie) : [];
        if (topics.length > 0) {
          queueMicrotask(() => trackRecentTopics(topics));
        }
        return [entry, ...rest].slice(0, MAX_HISTORY);
      });
    },
    [write],
  );

  const remove = useCallback(
    (slug: string, provider: string) => {
      write((current) =>
        current.filter((item) => !(item.slug === slug && item.provider === provider)),
      );
    },
    [write],
  );

  const clear = useCallback(() => write([]), [write]);

  const refreshImages = useCallback(
    (updates: readonly Pick<MovieSummary, "slug" | "provider" | "thumbUrl" | "posterUrl">[]) => {
      write((current) => {
        const { items, changed } = mergeHealedImages(current, updates);
        return changed ? dedupeSnapshotEntries(items) : current;
      });
    },
    [write],
  );

  return { history, entryFor, record, remove, clear, refreshImages };
}

/**
 * Tu dong khoi phuc URL anh (/api/img/...) trong thu vien khi token cu het han HMAC sau deploy
 * hoac CDN nguon loi tam thoi, gom batch qua /api/updates toi da 1 lan/phim/phien.
 */
export function useSnapshotImageHeal(
  applyUpdates: (
    updates: readonly Pick<MovieSummary, "slug" | "provider" | "thumbUrl" | "posterUrl">[],
  ) => void,
) {
  const attemptedRef = useRef<Set<string>>(new Set());
  const pendingRef = useRef<Map<string, Pick<ImageSnapshotLike, "slug" | "provider">>>(new Map());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const applyRef = useRef(applyUpdates);

  useEffect(() => {
    applyRef.current = applyUpdates;
  }, [applyUpdates]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  return useCallback((entry: Pick<ImageSnapshotLike, "slug" | "provider">) => {
    const key = snapshotKey(entry.provider, entry.slug);
    if (attemptedRef.current.has(key)) return;
    pendingRef.current.set(key, { slug: entry.slug, provider: entry.provider });

    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(async () => {
      const batchEntries = Array.from(pendingRef.current.values());
      pendingRef.current.clear();
      const grouped = groupEntriesForRefresh(batchEntries, attemptedRef.current);
      if (grouped.size === 0) return;

      for (const [provider, slugs] of grouped) {
        for (const slug of slugs) {
          attemptedRef.current.add(snapshotKey(provider, slug));
        }
      }

      const settled = await Promise.all(
        Array.from(grouped.entries()).map(async ([provider, slugs]) => {
          try {
            const url = `/api/updates?slugs=${encodeURIComponent(slugs.join(","))}&${PROVIDER_PARAM}=${encodeURIComponent(provider)}`;
            const res = await fetch(url, { cache: "no-store" });
            if (!res.ok) return [] as MovieSummary[];
            const body = (await res.json().catch(() => null)) as { items?: MovieSummary[] } | null;
            return Array.isArray(body?.items) ? body.items : [];
          } catch {
            return [] as MovieSummary[];
          }
        }),
      );

      const updates = settled.flat();
      if (updates.length > 0) {
        applyRef.current(updates);
      }
    }, 120);
  }, []);
}

type HealedImageEntry = Pick<MovieSummary, "posterUrl" | "thumbUrl">;

/** Hook dung chung giup cac muc Read-only (Noi bat / Cong dong) tu va anh khi snapshot hong. */
export function useHealedMovieImages() {
  const [healedByKey, setHealedByKey] = useState<Record<string, HealedImageEntry>>({});
  const applyUpdates = useCallback(
    (updates: readonly Pick<MovieSummary, "slug" | "provider" | "thumbUrl" | "posterUrl">[]) => {
      setHealedByKey((prev) => {
        const next = { ...prev };
        let dirty = false;
        for (const u of updates) {
          if (!u.slug || !u.provider) continue;
          const entry = { posterUrl: u.posterUrl, thumbUrl: u.thumbUrl };
          next[snapshotKey(u.provider, u.slug)] = entry;
          next[u.slug.trim()] = entry;
          dirty = true;
        }
        return dirty ? next : prev;
      });
    },
    [],
  );
  const requestHeal = useSnapshotImageHeal(applyUpdates);
  const resolveHealed = useCallback(
    (provider: string, slug: string): HealedImageEntry | undefined =>
      healedByKey[snapshotKey(provider, slug)] ?? healedByKey[slug.trim()],
    [healedByKey],
  );
  return { resolveHealed, requestHeal };
}

/** Giay da xem cua tung tap, khoa la "provider:slug:server:episode". */
type Positions = Record<string, number>;

const EMPTY_POSITIONS: Positions = {};

function parsePositions(value: unknown): Positions | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const result: Positions = {};
  for (const [key, seconds] of Object.entries(value as Record<string, unknown>)) {
    if (typeof seconds === "number" && seconds > 0) {
      result[key] = seconds;
    }
  }
  return result;
}

interface RememberPositionOptions {
  allowClearUnderTen?: boolean;
}

/** Tinh map vi tri moi: giu moc >= 10s truoc cold-start <10s, va day key vua cap nhat xuong cuoi object. */
export function resolveNextPositionsMap(
  current: Positions,
  key: string,
  seconds: number,
  duration: number,
  options?: RememberPositionOptions,
): Positions {
  const nearlyDone = duration > 0 && seconds > duration - 30;
  const allowClearUnderTen = options?.allowClearUnderTen === true;
  const existing = current[key] ?? 0;

  if (nearlyDone) {
    if (current[key] === undefined) return current;
    const next = { ...current };
    delete next[key];
    return next;
  }

  if (seconds < 10) {
    if (existing >= 10 && !allowClearUnderTen) {
      return current;
    }
    if (current[key] === undefined) return current;
    const next = { ...current };
    delete next[key];
    return next;
  }

  const floored = Math.floor(seconds);
  const keys = Object.keys(current);
  if (current[key] === floored && keys[keys.length - 1] === key) {
    return current;
  }

  const next = { ...current };
  delete next[key];
  next[key] = floored;
  return next;
}

/**
 * Nho vi tri dang xem cua tung tap de mo lai la phat tiep dung cho.
 *
 * Tap xem gan xong thi khong luu: lan sau mo lai nen bat dau tu dau
 * thay vi nhay thang vao doan ket.
 */
export function usePlaybackPositions() {
  const scope = useStorageScope();
  const hydrated = useHydrated();
  const storageKey = scopedKey(POSITIONS_KEY, scope);
  const [positions] = useLocalStorage<Positions>(
    storageKey,
    EMPTY_POSITIONS,
    parsePositions,
  );

  // Sau hydrate doc truc tiep tu cache (duoc writeStorageQuiet cap nhat) de tranh re-render ca trang moi 5s.
  const positionOf = useCallback(
    (key: string) => {
      if (!hydrated) return positions[key] ?? 0;
      return readStorageJson(storageKey, EMPTY_POSITIONS, parsePositions)[key] ?? 0;
    },
    [hydrated, positions, storageKey],
  );

  const remember = useCallback(
    (key: string, seconds: number, duration: number, options?: RememberPositionOptions) => {
      writeStorageQuiet(storageKey, EMPTY_POSITIONS, parsePositions, (current) =>
        resolveNextPositionsMap(current, key, seconds, duration, options),
      );
    },
    [storageKey],
  );

  return { positionOf, remember };
}

/** Mot moc chuong do nguoi dung dat trong mot tap. */
export interface Chapter {
  /** Giay bat dau cua chuong. */
  at: number;
  title: string;
}

/**
 * Chuong cua tung tap, khoa la "provider:slug:server:tap".
 *
 * Khac moc gioi thieu (dat cho ca bo phim vi tap nao cung cung mot doan dau),
 * chuong gan voi noi dung cu the cua tung tap nen phai luu rieng.
 */
type ChapterMap = Record<string, Chapter[]>;

const EMPTY_CHAPTERS: ChapterMap = {};

/** Mang rong dung chung: tra ve [] moi lan se lam cac useMemo ben ngoai chay lai. */
const EMPTY_LIST: Chapter[] = [];

function parseChapters(value: unknown): ChapterMap | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;

  const result: ChapterMap = {};
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;

    const marks = list
      .filter(
        (item): item is Chapter =>
          typeof item === "object" &&
          item !== null &&
          typeof (item as Chapter).at === "number" &&
          (item as Chapter).at >= 0 &&
          typeof (item as Chapter).title === "string",
      )
      .map((item) => ({ at: Math.round(item.at), title: item.title }))
      .sort((a, b) => a.at - b.at);

    if (marks.length > 0) result[key] = marks;
  }
  return result;
}

/** Bo hai moc trung giay nhau, giu moc dat sau. */
function mergeChapter(list: Chapter[], mark: Chapter): Chapter[] {
  return [...list.filter((item) => item.at !== mark.at), mark]
    .sort((a, b) => a.at - b.at)
    .slice(0, MAX_CHAPTERS);
}

/**
 * Chuong do nguoi dung tu danh dau.
 *
 * Ca KKPhim lan NguonC deu khong tra ve moc chuong, va khong co cach nao doan dung
 * tu luong video, nen day la du lieu nguoi xem tu them - giong cach hoc moc gioi thieu.
 */
export function useChapters() {
  const scope = useStorageScope();
  const [chapters, write] = useLocalStorage<ChapterMap>(
    scopedKey(CHAPTERS_KEY, scope),
    EMPTY_CHAPTERS,
    parseChapters,
  );

  const chaptersOf = useCallback((key: string) => chapters[key] ?? EMPTY_LIST, [chapters]);

  const addChapter = useCallback(
    (key: string, at: number, title: string) => {
      const mark = { at: Math.round(at), title: title.trim() };
      if (!mark.title) return;
      write((current) => ({ ...current, [key]: mergeChapter(current[key] ?? [], mark) }));
    },
    [write],
  );

  const renameChapter = useCallback(
    (key: string, at: number, title: string) => {
      const name = title.trim();
      if (!name) return;
      write((current) => ({
        ...current,
        [key]: (current[key] ?? []).map((item) =>
          item.at === at ? { ...item, title: name } : item,
        ),
      }));
    },
    [write],
  );

  const removeChapter = useCallback(
    (key: string, at: number) => {
      write((current) => {
        const rest = (current[key] ?? []).filter((item) => item.at !== at);
        const next = { ...current };
        if (rest.length > 0) {
          next[key] = rest;
        } else {
          delete next[key];
        }
        return next;
      });
    },
    [write],
  );

  const clearChapters = useCallback(
    (key: string) => {
      write((current) => {
        if (current[key] === undefined) return current;
        const next = { ...current };
        delete next[key];
        return next;
      });
    },
    [write],
  );

  /** Ghi mot loat moc trong mot lan, dung cho ket qua quet canh. */
  const setChapters = useCallback(
    (key: string, marks: Chapter[]) => {
      write((current) => {
        let list = current[key] ?? [];
        for (const mark of marks) {
          list = mergeChapter(list, mark);
        }
        return { ...current, [key]: list };
      });
    },
    [write],
  );

  return { chaptersOf, addChapter, setChapters, renameChapter, removeChapter, clearChapters };
}

/** Cac tu khoa vua tim, hien lai duoi o tim kiem. */
export function useRecentSearches() {
  const scope = useStorageScope();
  const [searches, write] = useLocalStorage<SearchEntry[]>(
    scopedKey(SEARCHES_KEY, scope),
    EMPTY_SEARCHES,
    parseSearches,
  );

  const push = useCallback(
    (keyword: string) => {
      const value = keyword.trim();
      if (!value) return;
      queueMicrotask(() => trackRecentTopics([value]));
      write((current) => {
        const rest = current.filter(
          (item) => item.keyword.toLowerCase() !== value.toLowerCase(),
        );
        return [{ keyword: value, at: Date.now() }, ...rest].slice(0, MAX_SEARCHES);
      });
    },
    [write],
  );

  const remove = useCallback(
    (keyword: string) =>
      write((current) => current.filter((item) => item.keyword !== keyword)),
    [write],
  );

  const clear = useCallback(() => write([]), [write]);

  return { searches, push, remove, clear };
}
