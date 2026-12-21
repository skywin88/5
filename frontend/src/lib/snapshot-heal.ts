import { PUBLIC_DEFAULT_PROVIDER } from "./provider-alias";
import type { MovieSummary } from "./types";

export interface ImageSnapshotLike {
  slug: string;
  provider: string;
  thumbUrl: string | null;
  posterUrl: string | null;
}

const DEFAULT_BATCH_LIMIT = 30;

export function isPublicAliasedProvider(provider: string | null | undefined): boolean {
  const norm = (provider ?? "").trim().toLowerCase();
  return norm === PUBLIC_DEFAULT_PROVIDER || norm.startsWith(`${PUBLIC_DEFAULT_PROVIDER}-`);
}

export function snapshotKey(provider: string, slug: string): string {
  return `${provider.trim().toLowerCase()}:${slug.trim()}`;
}

/** Gom nhom cac muc anh hong theo provider de goi batch /api/updates, bo qua key da thu. */
export function groupEntriesForRefresh<T extends Pick<ImageSnapshotLike, "slug" | "provider">>(
  entries: readonly T[],
  attemptedKeys: ReadonlySet<string>,
  maxPerProvider = DEFAULT_BATCH_LIMIT,
): Map<string, string[]> {
  const byProvider = new Map<string, string[]>();
  for (const entry of entries) {
    const slug = entry.slug?.trim();
    const provider = entry.provider?.trim();
    if (!slug || !provider) continue;
    const key = snapshotKey(provider, slug);
    if (attemptedKeys.has(key)) continue;

    const list = byProvider.get(provider) ?? [];
    if (list.length < maxPerProvider && !list.includes(slug)) {
      list.push(slug);
    }
    byProvider.set(provider, list);
  }
  return byProvider;
}

/** Cap nhat thumbUrl/posterUrl moi cho cac ban chup trong history/favorites ma khong ghi de khac truong. */
export function mergeHealedImages<T extends ImageSnapshotLike>(
  entries: readonly T[],
  updates: readonly Pick<MovieSummary, "slug" | "provider" | "thumbUrl" | "posterUrl">[],
): { items: T[]; changed: boolean } {
  if (entries.length === 0 || updates.length === 0) {
    return { items: entries.slice(), changed: false };
  }

  const byKey = new Map<string, Pick<MovieSummary, "slug" | "provider" | "thumbUrl" | "posterUrl">>();
  const bySlug = new Map<string, Pick<MovieSummary, "slug" | "provider" | "thumbUrl" | "posterUrl">>();
  for (const u of updates) {
    if (u.slug && u.provider) {
      byKey.set(snapshotKey(u.provider, u.slug), u);
      const slugKey = u.slug.trim();
      if (!bySlug.has(slugKey)) {
        bySlug.set(slugKey, u);
      }
    }
  }

  let changed = false;
  const items = entries.map((entry) => {
    const exact = byKey.get(snapshotKey(entry.provider, entry.slug));
    const latest =
      exact ?? (!isPublicAliasedProvider(entry.provider) ? bySlug.get(entry.slug.trim()) : undefined);
    if (!latest) return entry;

    const nextThumb = latest.thumbUrl || entry.thumbUrl;
    const nextPoster = latest.posterUrl || entry.posterUrl;
    const nextProvider =
      !isPublicAliasedProvider(entry.provider) && latest.provider
        ? latest.provider
        : entry.provider;
    if (
      nextThumb === entry.thumbUrl &&
      nextPoster === entry.posterUrl &&
      nextProvider === entry.provider
    ) {
      return entry;
    }
    changed = true;
    return {
      ...entry,
      provider: nextProvider,
      thumbUrl: nextThumb,
      posterUrl: nextPoster,
    };
  });

  return { items, changed };
}
