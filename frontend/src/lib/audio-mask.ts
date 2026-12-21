import {
  encodeOpaqueUrl,
  maskExternalImageUrl,
  maskPublicPayload,
} from "@/lib/opaque-url";

const AUDIO_STREAM_KEYS = new Set([
  "audioUrl",
  "streamUrl",
  "enclosureUrl",
  "mp3Url",
  "fileUrl",
]);

const EXTRA_IMAGE_KEYS = new Set(["artworkUrl", "iconUrl"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object") return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/** Boc URL am thanh ngoai thanh /api/audio/stream?t=<token>. */
function maskExternalAudioStreamUrl(raw?: string | null): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== "string") return null;

  const trimmed = raw.trim();
  if (!trimmed) return raw;
  if (trimmed.startsWith("/api/audio/stream")) return raw;

  const candidate = trimmed.startsWith("//") ? `https:${trimmed}` : trimmed;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return raw;
    }
    return `/api/audio/stream?t=${encodeURIComponent(encodeOpaqueUrl(parsed.toString()))}`;
  } catch {
    return raw;
  }
}

function maskAudioFieldsRecursive<T>(data: T): T {
  if (data === null || data === undefined || typeof data !== "object") {
    return data;
  }
  if (Array.isArray(data)) {
    return data.map((item) => maskAudioFieldsRecursive(item)) as unknown as T;
  }
  if (!isPlainObject(data)) {
    return data;
  }

  const cloned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" && AUDIO_STREAM_KEYS.has(key)) {
      cloned[key] = maskExternalAudioStreamUrl(value);
    } else if (typeof value === "string" && EXTRA_IMAGE_KEYS.has(key)) {
      cloned[key] = maskExternalImageUrl(value);
    } else if (value !== null && typeof value === "object") {
      cloned[key] = maskAudioFieldsRecursive(value);
    } else {
      cloned[key] = value;
    }
  }
  return cloned as T;
}

/** Boc toan bo anh va duong dan phat am thanh ngoai trong payload Audio cong khai. */
export function maskAudioPayload<T>(data: T): T {
  return maskAudioFieldsRecursive(maskPublicPayload(data));
}

function normalizeAudioEpisodeRecord(raw: unknown): Record<string, unknown> {
  const ep = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const rawDuration = typeof ep.duration === "string" ? ep.duration.trim() : "";
  const rawDurationText = typeof ep.durationText === "string" ? ep.durationText.trim() : "";
  return {
    ...ep,
    ...(rawDurationText || rawDuration ? { durationText: rawDurationText || rawDuration } : {}),
    ...(typeof ep.playCount === "number" ? { playCount: ep.playCount } : {}),
    ...(ep.explicit !== undefined ? { explicit: Boolean(ep.explicit) } : {}),
  };
}

function normalizeAudioChannelRecord(raw: unknown): Record<string, unknown> {
  const ch = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    ...ch,
    rssUrl: typeof ch.rssUrl === "string" ? ch.rssUrl : (typeof ch.feedUrl === "string" ? ch.feedUrl : ""),
    featured: ch.featured !== undefined ? Boolean(ch.featured) : false,
    ...(typeof ch.playCount === "number" ? { playCount: ch.playCount } : {}),
    episodeCount:
      typeof ch.episodeCount === "number"
        ? ch.episodeCount
        : (typeof ch.episodeCountHint === "number" ? ch.episodeCountHint : undefined),
    ...(Array.isArray(ch.episodes) ? { episodes: ch.episodes.map(normalizeAudioEpisodeRecord) } : {}),
  };
}

function normalizeAudioCategoryRecord(raw: unknown): Record<string, unknown> {
  const cat = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    ...cat,
    enabled: cat.enabled !== undefined ? Boolean(cat.enabled) : !Boolean(cat.hidden),
  };
}

/** Chuan hoa payload GET /api/v1/audio/hub sang AudioHubPayload cho frontend. */
export function normalizeAudioHubResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  const dataObj = (obj.data && typeof obj.data === "object" ? obj.data : obj) as Record<string, unknown>;
  const cfg = (dataObj.config && typeof dataObj.config === "object" ? dataObj.config : {}) as Record<string, unknown>;
  const normalizedData = {
    enabled: dataObj.enabled !== undefined ? Boolean(dataObj.enabled) : cfg.enabled !== false,
    title:
      typeof dataObj.title === "string"
        ? dataObj.title
        : (typeof cfg.heroTitle === "string" ? cfg.heroTitle : undefined),
    subtitle:
      typeof dataObj.subtitle === "string"
        ? dataObj.subtitle
        : (typeof cfg.heroSubtitle === "string" ? cfg.heroSubtitle : undefined),
    categories: Array.isArray(dataObj.categories) ? dataObj.categories.map(normalizeAudioCategoryRecord) : [],
    channels: Array.isArray(dataObj.channels) ? dataObj.channels.map(normalizeAudioChannelRecord) : [],
    popularEpisodes: Array.isArray(dataObj.popularEpisodes)
      ? dataObj.popularEpisodes.map(normalizeAudioEpisodeRecord)
      : [],
    ...(typeof dataObj.totalUniqueEpisodes === "number"
      ? { totalUniqueEpisodes: dataObj.totalUniqueEpisodes }
      : {}),
    ...(typeof dataObj.lastSyncedAt === "string" ? { lastSyncedAt: dataObj.lastSyncedAt } : {}),
    ...(typeof dataObj.updatedAt === "string" ? { updatedAt: dataObj.updatedAt } : {}),
  };
  return obj.data !== undefined ? { ...obj, data: normalizedData } : normalizedData;
}

/** Chuan hoa payload GET /api/v1/audio/channels/[id] sang AudioChannel + episodes. */
export function normalizeAudioChannelDetailResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  const dataObj = (obj.data && typeof obj.data === "object" ? obj.data : obj) as Record<string, unknown>;
  const channel = normalizeAudioChannelRecord(dataObj.channel ?? dataObj);
  const category = (dataObj.category && typeof dataObj.category === "object"
    ? dataObj.category
    : null) as Record<string, unknown> | null;
  const episodes = Array.isArray(dataObj.episodes)
    ? dataObj.episodes.map(normalizeAudioEpisodeRecord)
    : [];
  const normalizedData = {
    ...channel,
    ...(category && typeof category.name === "string" ? { categoryName: category.name } : {}),
    episodeCount: typeof dataObj.total === "number" ? dataObj.total : episodes.length,
    episodes,
  };
  return obj.data !== undefined ? { ...obj, data: normalizedData } : normalizedData;
}

/** Chuan hoa payload GET /api/v1/audio/episodes sang AudioEpisodesPage. */
export function normalizeAudioEpisodesResponse(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const obj = raw as Record<string, unknown>;
  const dataRaw = obj.data !== undefined ? obj.data : obj;

  if (Array.isArray(dataRaw)) {
    const items = dataRaw.map(normalizeAudioEpisodeRecord);
    const normalized = {
      items,
      page: 1,
      limit: items.length || 36,
      total: items.length,
      totalPages: 1,
    };
    return obj.data !== undefined ? { ...obj, data: normalized } : normalized;
  }

  if (!dataRaw || typeof dataRaw !== "object") return raw;
  const dataObj = dataRaw as Record<string, unknown>;
  const meta = (dataObj.meta && typeof dataObj.meta === "object" ? dataObj.meta : {}) as Record<
    string,
    unknown
  >;
  const rawList = Array.isArray(dataObj.items)
    ? dataObj.items
    : Array.isArray(dataObj.episodes)
      ? dataObj.episodes
      : [];
  const items = rawList.map(normalizeAudioEpisodeRecord);

  const page =
    typeof dataObj.page === "number"
      ? dataObj.page
      : typeof meta.page === "number"
        ? meta.page
        : 1;
  const limit =
    typeof dataObj.limit === "number"
      ? dataObj.limit
      : typeof meta.limit === "number"
        ? meta.limit
        : 36;
  const total =
    typeof dataObj.total === "number"
      ? dataObj.total
      : typeof dataObj.totalItems === "number"
        ? dataObj.totalItems
        : typeof meta.totalItems === "number"
          ? meta.totalItems
          : items.length;
  const totalPages =
    typeof dataObj.totalPages === "number"
      ? dataObj.totalPages
      : typeof meta.totalPages === "number"
        ? meta.totalPages
        : Math.max(1, Math.ceil(total / Math.max(1, limit)));

  const normalizedData = {
    items,
    page,
    limit,
    total,
    totalPages,
    ...(typeof dataObj.totalUniqueEpisodes === "number"
      ? { totalUniqueEpisodes: dataObj.totalUniqueEpisodes }
      : {}),
    ...(typeof dataObj.lastSyncedAt === "string" ? { lastSyncedAt: dataObj.lastSyncedAt } : {}),
  };

  return obj.data !== undefined ? { ...obj, data: normalizedData } : normalizedData;
}
