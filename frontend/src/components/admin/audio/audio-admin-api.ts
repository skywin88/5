import type {
  AudioAdminOverview,
  AudioCategory,
  AudioChannel,
  AudioDiscoverItem,
  AudioSyncResult,
} from "@/lib/audio-types";

import { adminFetch } from "../shared/admin-api";

interface BackendAudioCategory {
  id: string;
  name: string;
  slug: string;
  description?: string;
  order?: number;
  hidden?: boolean;
}

interface BackendAudioChannel {
  id: string;
  categoryId: string;
  title: string;
  author?: string;
  description?: string;
  sourceType?: string;
  feedUrl?: string;
  coverUrl?: string;
  hidden?: boolean;
  featured?: boolean;
  playCount?: number;
  order?: number;
  episodeCountHint?: number;
  updatedAt?: string;
}

interface BackendAudioAdminBundle {
  config?: {
    enabled?: boolean;
    heroTitle?: string;
    heroSubtitle?: string;
    lastSyncedAt?: string | null;
  };
  categories?: BackendAudioCategory[];
  channels?: BackendAudioChannel[];
  totalUniqueEpisodes?: number;
  lastSyncedAt?: string | null;
}

interface BackendAudioDiscoverItem {
  title: string;
  author?: string;
  sourceType?: string;
  feedUrl?: string;
  coverUrl?: string;
  episodeCount?: number;
  genre?: string;
}

function mapCategory(cat: BackendAudioCategory): AudioCategory {
  return {
    id: cat.id,
    slug: cat.slug || cat.id,
    name: cat.name,
    description: cat.description ?? "",
    order: cat.order ?? 0,
    enabled: !cat.hidden,
  };
}

function mapChannel(ch: BackendAudioChannel): AudioChannel {
  return {
    id: ch.id,
    categoryId: ch.categoryId,
    title: ch.title,
    author: ch.author ?? "",
    description: ch.description ?? "",
    sourceType: ch.sourceType ?? "rss",
    rssUrl: ch.feedUrl ?? "",
    externalId: ch.sourceType === "archive" ? (ch.feedUrl ?? "") : undefined,
    coverUrl: ch.coverUrl ?? "",
    hidden: Boolean(ch.hidden),
    featured: Boolean(ch.featured),
    playCount: typeof ch.playCount === "number" ? ch.playCount : 0,
    order: ch.order ?? 0,
    episodeCount: ch.episodeCountHint ?? 0,
    updatedAt: ch.updatedAt,
  };
}

function mapBundle(bundle: BackendAudioAdminBundle | null): AudioAdminOverview {
  return {
    enabled: bundle?.config?.enabled ?? true,
    categories: Array.isArray(bundle?.categories) ? bundle.categories.map(mapCategory) : [],
    channels: Array.isArray(bundle?.channels) ? bundle.channels.map(mapChannel) : [],
    totalUniqueEpisodes:
      typeof bundle?.totalUniqueEpisodes === "number" ? bundle.totalUniqueEpisodes : undefined,
    lastSyncedAt: bundle?.lastSyncedAt ?? bundle?.config?.lastSyncedAt ?? null,
    lastRefreshedAt: new Date().toISOString(),
  };
}

export async function getAudioAdminOverview(): Promise<AudioAdminOverview> {
  const data = await adminFetch<BackendAudioAdminBundle | null>("/api/admin/v2/audio/bundle");
  return mapBundle(data);
}

export async function saveAudioMasterConfig(enabled: boolean): Promise<{ enabled: boolean }> {
  const saved = await adminFetch<{ enabled?: boolean }>("/api/admin/v2/audio/config", {
    method: "PUT",
    body: JSON.stringify({ enabled }),
  });
  return { enabled: saved?.enabled ?? enabled };
}

export async function saveAudioCategory(
  input: Partial<AudioCategory> & { name: string },
): Promise<AudioCategory> {
  const saved = await adminFetch<BackendAudioCategory>("/api/admin/v2/audio/categories", {
    method: "POST",
    body: JSON.stringify({
      id: input.id,
      name: input.name,
      slug: input.slug,
      description: input.description ?? "",
      order: input.order ?? 0,
      hidden: input.enabled === false,
    }),
  });
  return mapCategory(saved);
}

export async function deleteAudioCategory(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/audio/categories/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function saveAudioChannel(
  input: Partial<AudioChannel> & { title: string; categoryId: string },
): Promise<AudioChannel> {
  const feedUrl = (input.rssUrl || input.externalId || "").trim();
  const saved = await adminFetch<BackendAudioChannel>("/api/admin/v2/audio/channels", {
    method: "POST",
    body: JSON.stringify({
      id: input.id,
      categoryId: input.categoryId,
      title: input.title,
      author: input.author ?? "",
      description: input.description ?? "",
      sourceType: input.sourceType === "archive" ? "archive" : "rss",
      feedUrl,
      coverUrl: input.coverUrl ?? "",
      hidden: Boolean(input.hidden),
      featured: Boolean(input.featured),
      order: input.order ?? 0,
    }),
  });
  return mapChannel(saved);
}

export async function patchAudioChannel(
  id: string,
  patch: Partial<AudioChannel>,
): Promise<AudioChannel> {
  const payload: Record<string, unknown> = {};
  if (patch.categoryId !== undefined) payload.categoryId = patch.categoryId;
  if (patch.title !== undefined) payload.title = patch.title;
  if (patch.author !== undefined) payload.author = patch.author;
  if (patch.description !== undefined) payload.description = patch.description;
  if (patch.coverUrl !== undefined) payload.coverUrl = patch.coverUrl;
  if (patch.rssUrl !== undefined) payload.feedUrl = patch.rssUrl;
  if (patch.hidden !== undefined) payload.hidden = patch.hidden;
  if (patch.featured !== undefined) payload.featured = patch.featured;
  if (patch.order !== undefined) payload.order = patch.order;

  const updated = await adminFetch<BackendAudioChannel>(
    `/api/admin/v2/audio/channels/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  return mapChannel(updated);
}

export async function deleteAudioChannel(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/audio/channels/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function discoverAudioSources(
  source: "apple" | "archive",
  query: string,
): Promise<AudioDiscoverItem[]> {
  const backendSource = source === "apple" ? "itunes" : "archive";
  const sp = new URLSearchParams({ source: backendSource, q: query.trim() });
  const data = await adminFetch<BackendAudioDiscoverItem[] | null>(
    `/api/admin/v2/audio/discover?${sp.toString()}`,
  );
  if (!Array.isArray(data)) return [];
  return data.map((item) => ({
    source: item.sourceType === "archive" ? "archive" : "apple",
    externalId: item.feedUrl ?? item.title,
    title: item.title,
    author: item.author ?? "",
    coverUrl: item.coverUrl ?? "",
    rssUrl: item.feedUrl ?? "",
    episodeCount: item.episodeCount ?? 0,
    genres: item.genre ? [item.genre] : [],
  }));
}

export async function importAudioDiscoverItem(
  item: AudioDiscoverItem,
  categoryId: string,
): Promise<AudioChannel> {
  return saveAudioChannel({
    title: item.title,
    author: item.author,
    categoryId,
    sourceType: item.source === "archive" ? "archive" : "rss",
    rssUrl: item.rssUrl || item.externalId,
    coverUrl: item.coverUrl,
    description: item.description ?? "",
  });
}

export async function forceRefreshAudioRss(): Promise<AudioAdminOverview> {
  const bundle = await adminFetch<BackendAudioAdminBundle | null>(
    "/api/admin/v2/audio/refresh",
    { method: "POST" },
  );
  return mapBundle(bundle);
}

/** Dong bo toan bo danh muc Audio (>20.000 muc) va cao anh bia tu nguon RSS/Archive. */
export async function syncAudioCatalog(): Promise<AudioSyncResult> {
  const res = await adminFetch<AudioSyncResult | null>("/api/admin/audio/sync", {
    method: "POST",
    signal: AbortSignal.timeout(240_000),
  });
  return res ?? {};
}
