import { isPublicDefaultProvider, PROVIDER_PARAM } from "@/lib/provider-alias";
import type { Episode, EpisodeServer } from "@/lib/types";

/** Loai bo ki tu du thua khoi nhan Server am thanh de giu giao dien trung tinh. */
export function neutralServerLabel(rawName: string, index: number): string {
  const cleaned = (rawName ?? "")
    .replace(/\[\s*\]|\(\s*\)/g, "")
    .replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned || `Bản phát #${index + 1}`;
}

/** Tao URL trang thong tin `/phim/[slug]`, chi kem `?sv=...` khi khac mac dinh. */
export function movieInfoHref(slug: string, provider?: string | null): string {
  const safeSlug = encodeURIComponent(slug.trim());
  const cleanProvider = provider?.trim();
  return cleanProvider && !isPublicDefaultProvider(cleanProvider)
    ? `/phim/${safeSlug}?${PROVIDER_PARAM}=${encodeURIComponent(cleanProvider)}`
    : `/phim/${safeSlug}`;
}

function toSafeSegment(raw: string | null | undefined): string {
  if (!raw) return "";
  const cleaned = raw
    .trim()
    .replace(/[đĐ]/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned && /[a-z0-9]/.test(cleaned) ? cleaned : "";
}

/** Lay slug tap an toan `[a-z0-9-_]` cho URL `/xem-phim/[slug]/[ep]`. */
export function episodeSlugOf(
  episode: Pick<Episode, "slug" | "name"> | null | undefined,
  index: number,
): string {
  const fromSlug = toSafeSegment(episode?.slug);
  if (fromSlug) return fromSlug;
  const fromName = toSafeSegment(episode?.name);
  if (fromName) return fromName;
  const safeIndex = Number.isInteger(index) && index >= 0 ? index : 0;
  return `tap-${safeIndex + 1}`;
}

/** Tao URL xem tap `/xem-phim/[slug]/[ep]` kem query `sv` va `server` khi hop le. */
export function watchEpisodeHref(options: {
  slug: string;
  episodeSlug?: string | null;
  provider?: string | null;
  serverIndex?: number | null;
}): string {
  const safeSlug = encodeURIComponent(options.slug.trim());
  const ep = toSafeSegment(options.episodeSlug) || "tap-1";
  const params = new URLSearchParams();
  const cleanProvider = options.provider?.trim();
  if (cleanProvider && !isPublicDefaultProvider(cleanProvider)) {
    params.set(PROVIDER_PARAM, cleanProvider);
  }
  if (
    typeof options.serverIndex === "number" &&
    Number.isInteger(options.serverIndex) &&
    options.serverIndex >= 0
  ) {
    params.set("server", String(options.serverIndex));
  }
  const query = params.toString();
  const base = `/xem-phim/${safeSlug}/${encodeURIComponent(ep)}`;
  return query ? `${base}?${query}` : base;
}

function isValidServer(servers: EpisodeServer[], idx: number | null | undefined): idx is number {
  return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 && idx < servers.length;
}

function findEpisodeBySlug(episodes: Episode[], rawParam: string, safeParam: string): number {
  return episodes.findIndex((ep, idx) => {
    const rawSlug = ep.slug?.trim();
    if (rawSlug && rawSlug === rawParam) return true;
    const normalized = episodeSlugOf(ep, idx);
    return normalized === rawParam || (safeParam !== "" && normalized === safeParam);
  });
}

function parseEpisodeNumberIndex(slug: string, episodeCount: number): number | null {
  if (episodeCount <= 0) return null;
  const match = slug.match(/(?:^|-)tap-(\d+)/i) ?? slug.match(/(\d+)$/);
  if (!match?.[1]) return null;
  const parsed = Number.parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.min(parsed - 1, episodeCount - 1) : null;
}

/** Xac dinh cap (serverIndex, episodeIndex) hop le tu tham so URL va vi tri du phong. */
export function resolveEpisodePosition(
  servers: EpisodeServer[],
  episodeSlugParam?: string | null,
  serverParam?: number | null,
  fallbackServerIndex = 0,
  fallbackEpisodeIndex = 0,
): { serverIndex: number; episodeIndex: number } {
  if (servers.length === 0) return { serverIndex: 0, episodeIndex: 0 };

  const hasExplicitServer = isValidServer(servers, serverParam);
  const serverIdx = hasExplicitServer
    ? serverParam
    : isValidServer(servers, fallbackServerIndex)
      ? fallbackServerIndex
      : 0;

  const episodes = servers[serverIdx]?.episodes ?? [];
  const safeFallbackEpIdx =
    Number.isInteger(fallbackEpisodeIndex) &&
    fallbackEpisodeIndex >= 0 &&
    fallbackEpisodeIndex < episodes.length
      ? fallbackEpisodeIndex
      : 0;

  const rawParam = episodeSlugParam?.trim() ?? "";
  if (!rawParam) return { serverIndex: serverIdx, episodeIndex: safeFallbackEpIdx };

  const safeParam = toSafeSegment(rawParam);
  const matchedInServer = findEpisodeBySlug(episodes, rawParam, safeParam);
  if (matchedInServer >= 0) return { serverIndex: serverIdx, episodeIndex: matchedInServer };

  if (!hasExplicitServer) {
    for (let idx = 0; idx < servers.length; idx += 1) {
      if (idx === serverIdx) continue;
      const matchedOther = findEpisodeBySlug(servers[idx].episodes, rawParam, safeParam);
      if (matchedOther >= 0) return { serverIndex: idx, episodeIndex: matchedOther };
    }
  }

  const parsedIdx = parseEpisodeNumberIndex(safeParam || rawParam, episodes.length);
  return { serverIndex: serverIdx, episodeIndex: parsedIdx ?? safeFallbackEpIdx };
}
