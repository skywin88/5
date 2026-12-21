import { adminFetch } from "./admin-api";
import type {
  AdminTvChannelsBundle,
  BrokenLinkReport,
  BrokenLinkStatus,
  CmsMovieDetail,
  CmsMovieInput,
  CmsMovieListPage,
  PlayerInfraConfig,
  ScanLinksInput,
  ScanLinksResult,
  ServerNodeConfig,
  ShortDramaAdminPage,
  ShortDramaSourceView,
  StreamingOverviewResponse,
} from "./cms-streaming-types";
import { DEFAULT_PLAYER_INFRA_CONFIG } from "./cms-streaming-types";

// ------------------------------------------------------------------ Local Movie & Episode CMS (v2)

export async function listCmsMovies(params: {
  q?: string;
  type?: string;
  status?: string;
  page?: number;
  size?: number;
}): Promise<CmsMovieListPage> {
  const sp = new URLSearchParams();
  sp.set("q", params.q?.trim() ?? "");
  sp.set("type", params.type && params.type !== "all" ? params.type : "");
  sp.set("status", params.status && params.status !== "all" ? params.status : "");
  sp.set("page", String(params.page ?? 1));
  sp.set("size", String(params.size ?? 20));

  const data = await adminFetch<Partial<CmsMovieListPage> | null>(
    `/api/admin/v2/cms/movies?${sp.toString()}`,
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  const meta = data?.meta ?? {
    page: params.page ?? 1,
    limit: params.size ?? 20,
    totalItems: items.length,
    totalPages: 1,
  };
  return { items, meta };
}

export async function getCmsMovieDetail(slug: string): Promise<CmsMovieDetail> {
  return adminFetch<CmsMovieDetail>(`/api/admin/v2/cms/movies/${encodeURIComponent(slug)}`);
}

export async function saveCmsMovie(input: CmsMovieInput): Promise<CmsMovieDetail> {
  return adminFetch<CmsMovieDetail>("/api/admin/v2/cms/movies", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteCmsMovie(slug: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/cms/movies/${encodeURIComponent(slug)}`, {
    method: "DELETE",
  });
}

// ------------------------------------------------------------------ Streaming Infra & Broken Links (v2)

export async function getStreamingOverview(): Promise<StreamingOverviewResponse> {
  const data = await adminFetch<Partial<StreamingOverviewResponse> | null>(
    "/api/admin/v2/streaming/overview",
  );
  return {
    nodes: Array.isArray(data?.nodes) ? data.nodes : [],
    playerConfig: data?.playerConfig
      ? { ...DEFAULT_PLAYER_INFRA_CONFIG, ...data.playerConfig }
      : { ...DEFAULT_PLAYER_INFRA_CONFIG },
    brokenLinks: Array.isArray(data?.brokenLinks) ? data.brokenLinks : [],
  };
}

function unwrapNodesResponse(
  raw: ServerNodeConfig[] | { nodes?: ServerNodeConfig[] } | null,
): ServerNodeConfig[] {
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.nodes)) return raw.nodes;
  return [];
}

export async function saveServerNodes(nodes: ServerNodeConfig[]): Promise<ServerNodeConfig[]> {
  const data = await adminFetch<ServerNodeConfig[] | { nodes?: ServerNodeConfig[] } | null>(
    "/api/admin/v2/streaming/nodes",
    {
      method: "POST",
      body: JSON.stringify({ nodes }),
    },
  );
  return unwrapNodesResponse(data);
}

export async function probeServerNodes(nodes?: ServerNodeConfig[]): Promise<ServerNodeConfig[]> {
  const data = await adminFetch<ServerNodeConfig[] | { nodes?: ServerNodeConfig[] } | null>(
    "/api/admin/v2/streaming/nodes/probe",
    {
      method: "POST",
      body: JSON.stringify(Array.isArray(nodes) ? { nodes } : {}),
    },
  );
  return unwrapNodesResponse(data);
}

export async function savePlayerInfraConfig(
  config: PlayerInfraConfig,
): Promise<PlayerInfraConfig> {
  const data = await adminFetch<PlayerInfraConfig | null>("/api/admin/v2/streaming/player", {
    method: "POST",
    body: JSON.stringify(config),
  });
  return data ? { ...DEFAULT_PLAYER_INFRA_CONFIG, ...data } : config;
}

export async function patchPlayerInfraConfig(
  partial: Partial<PlayerInfraConfig>,
): Promise<PlayerInfraConfig> {
  const data = await adminFetch<PlayerInfraConfig | null>("/api/admin/v2/streaming/player", {
    method: "PATCH",
    body: JSON.stringify(partial),
  });
  return data
    ? { ...DEFAULT_PLAYER_INFRA_CONFIG, ...data }
    : { ...DEFAULT_PLAYER_INFRA_CONFIG, ...partial };
}

export async function listBrokenLinks(status?: string): Promise<BrokenLinkReport[]> {
  const sp = new URLSearchParams();
  if (status && status !== "all") sp.set("status", status);
  const qs = sp.toString();
  const data = await adminFetch<BrokenLinkReport[] | { items?: BrokenLinkReport[] } | null>(
    `/api/admin/v2/streaming/broken-links${qs ? `?${qs}` : ""}`,
  );
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.items)) return data.items;
  return [];
}

export async function scanBrokenLinks(input: ScanLinksInput): Promise<ScanLinksResult> {
  const payload: ScanLinksInput = {};
  if (input.provider?.trim()) payload.provider = input.provider.trim();
  if (typeof input.maxLinks === "number" && Number.isFinite(input.maxLinks)) {
    payload.maxLinks = input.maxLinks;
  }

  const data = await adminFetch<
    | BrokenLinkReport[]
    | {
        brokenLinks?: BrokenLinkReport[];
        items?: BrokenLinkReport[];
        scannedCount?: number;
        scanned?: number;
        brokenFoundCount?: number;
        brokenCount?: number;
      }
    | null
  >("/api/admin/v2/streaming/scan-links", {
    method: "POST",
    body: JSON.stringify(payload),
  });

  if (Array.isArray(data)) {
    return { brokenLinks: data, brokenCount: data.length };
  }
  const list = Array.isArray(data?.brokenLinks)
    ? data.brokenLinks
    : Array.isArray(data?.items)
      ? data.items
      : [];
  return {
    brokenLinks: list,
    scannedCount: data?.scannedCount ?? data?.scanned,
    brokenCount: data?.brokenFoundCount ?? data?.brokenCount ?? list.length,
  };
}

export async function patchBrokenLinkStatus(
  id: string,
  status: BrokenLinkStatus,
): Promise<BrokenLinkReport> {
  return adminFetch<BrokenLinkReport>(
    `/api/admin/v2/streaming/broken-links/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: JSON.stringify({ status }),
    },
  );
}

export async function deleteBrokenLink(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/streaming/broken-links/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

// ------------------------------------------------------------------ Admin TV Channels (v2)

function normalizeTvChannelsBundle(
  raw: Partial<AdminTvChannelsBundle> | null | undefined,
): AdminTvChannelsBundle {
  const channels = Array.isArray(raw?.channels) ? raw.channels : [];
  const total = typeof raw?.total === "number" ? raw.total : channels.length;
  const hidden =
    typeof raw?.hidden === "number"
      ? raw.hidden
      : channels.filter((ch) => ch.hidden).length;
  const visible = typeof raw?.visible === "number" ? raw.visible : Math.max(0, total - hidden);
  const alive =
    typeof raw?.alive === "number"
      ? raw.alive
      : channels.filter((ch) => ch.probeStatus === "alive").length;
  const dead =
    typeof raw?.dead === "number"
      ? raw.dead
      : channels.filter((ch) => ch.probeStatus === "dead").length;
  return { total, visible, hidden, alive, dead, channels };
}

export async function getAdminTvChannels(): Promise<AdminTvChannelsBundle> {
  const data = await adminFetch<Partial<AdminTvChannelsBundle> | null>(
    "/api/admin/v2/tv/channels",
  );
  return normalizeTvChannelsBundle(data);
}

export async function probeAdminTvChannels(
  autoHideDead = true,
): Promise<AdminTvChannelsBundle> {
  const data = await adminFetch<Partial<AdminTvChannelsBundle> | null>(
    `/api/admin/v2/tv/probe?autoHideDead=${autoHideDead}`,
    { method: "POST" },
  );
  return normalizeTvChannelsBundle(data);
}

export async function updateAdminTvVisibility(payload: {
  key?: string;
  hidden?: boolean;
  action?: "hide_dead" | "show_all";
}): Promise<AdminTvChannelsBundle> {
  const data = await adminFetch<Partial<AdminTvChannelsBundle> | null>(
    "/api/admin/v2/tv/visibility",
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
  return normalizeTvChannelsBundle(data);
}

// ------------------------------------------------------------------ Short Dramas Admin (v2)

export async function listAdminShortDramas(params: {
  q?: string;
  source?: string;
  visibility?: string;
  page?: number;
  size?: number;
}): Promise<ShortDramaAdminPage> {
  const sp = new URLSearchParams();
  sp.set("q", params.q?.trim() ?? "");
  sp.set("source", params.source && params.source !== "all" ? params.source : "all");
  sp.set("visibility", params.visibility && params.visibility !== "all" ? params.visibility : "all");
  sp.set("page", String(params.page ?? 1));
  sp.set("size", String(params.size ?? 20));
  const data = await adminFetch<Partial<ShortDramaAdminPage> | null>(
    `/api/admin/v2/short-dramas?${sp.toString()}`,
  );
  const items = Array.isArray(data?.items) ? data.items : [];
  const meta = data?.meta ?? {
    page: params.page ?? 1,
    limit: params.size ?? 20,
    totalItems: items.length,
    totalPages: 1,
  };
  return { items, meta };
}

export async function listShortDramaSources(): Promise<ShortDramaSourceView[]> {
  const data = await adminFetch<ShortDramaSourceView[] | null>("/api/admin/v2/short-dramas/sources");
  return Array.isArray(data) ? data : [];
}

export async function addShortDramaSource(input: {
  name: string;
  baseUrl: string;
  cdnImage?: string;
}): Promise<ShortDramaSourceView[]> {
  const data = await adminFetch<ShortDramaSourceView[] | null>("/api/admin/v2/short-dramas/sources", {
    method: "POST",
    body: JSON.stringify(input),
  });
  return Array.isArray(data) ? data : [];
}

export async function crawlShortDramaSource(id: string): Promise<ShortDramaSourceView[]> {
  const data = await adminFetch<ShortDramaSourceView[] | null>(
    `/api/admin/v2/short-dramas/sources/${encodeURIComponent(id)}/crawl`,
    { method: "POST" },
  );
  return Array.isArray(data) ? data : [];
}

export async function toggleShortDramaSource(
  id: string,
  enabled: boolean,
): Promise<ShortDramaSourceView[]> {
  const data = await adminFetch<ShortDramaSourceView[] | null>(
    `/api/admin/v2/short-dramas/sources/${encodeURIComponent(id)}/enabled`,
    { method: "PUT", body: JSON.stringify({ enabled }) },
  );
  return Array.isArray(data) ? data : [];
}

export async function deleteShortDramaSource(id: string): Promise<ShortDramaSourceView[]> {
  const data = await adminFetch<ShortDramaSourceView[] | null>(
    `/api/admin/v2/short-dramas/sources/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
  return Array.isArray(data) ? data : [];
}

export async function updateShortDramaVisibility(payload: {
  provider: string;
  slug?: string;
  hidden: boolean;
  all?: boolean;
}): Promise<{ changed: number; hidden: boolean }> {
  const data = await adminFetch<{ changed?: number; hidden?: boolean } | null>(
    "/api/admin/v2/short-dramas/visibility",
    { method: "PUT", body: JSON.stringify(payload) },
  );
  return {
    changed: typeof data?.changed === "number" ? data.changed : 0,
    hidden: Boolean(data?.hidden ?? payload.hidden),
  };
}

// ------------------------------------------------------------------ Short Drama Access Policy (Spec 012)

export type ShortDramaAccessMode = "UNLOCK_ALL" | "FREE_FIRST_N" | "LOCK_ALL";

export interface ShortDramaAccessRule {
  mode: ShortDramaAccessMode;
  freeEpisodes: number;
}

export interface ShortDramaAccessRulePair {
  normal: ShortDramaAccessRule;
  vip: ShortDramaAccessRule;
}

export interface ShortDramaAccessPolicy {
  normalMode: ShortDramaAccessMode;
  normalFreeEpisodes: number;
  vipMode: ShortDramaAccessMode;
  vipFreeEpisodes: number;
  seriesOverrides: Record<string, ShortDramaAccessRulePair>;
}

export interface ShortDramaAccessPolicyInput {
  normalMode: ShortDramaAccessMode;
  normalFreeEpisodes: number;
  vipMode: ShortDramaAccessMode;
  vipFreeEpisodes: number;
}

export interface ShortDramaSeriesAccessPolicyInput {
  inherit?: boolean;
  normal?: ShortDramaAccessRule;
  vip?: ShortDramaAccessRule;
}

function normalizeMode(raw: unknown, fallback: ShortDramaAccessMode): ShortDramaAccessMode {
  if (raw === "UNLOCK_ALL" || raw === "FREE_FIRST_N" || raw === "LOCK_ALL") {
    return raw;
  }
  return fallback;
}

function normalizeRule(
  raw: Partial<ShortDramaAccessRule> | null | undefined,
  fallback: ShortDramaAccessRule,
): ShortDramaAccessRule {
  return {
    mode: normalizeMode(raw?.mode, fallback.mode),
    freeEpisodes: Math.max(0, Math.floor(Number(raw?.freeEpisodes ?? fallback.freeEpisodes) || 0)),
  };
}

function normalizeAccessPolicy(
  raw: Partial<ShortDramaAccessPolicy> | null | undefined,
): ShortDramaAccessPolicy {
  const overrides: Record<string, ShortDramaAccessRulePair> = {};
  if (raw?.seriesOverrides && typeof raw.seriesOverrides === "object") {
    for (const [k, v] of Object.entries(raw.seriesOverrides)) {
      if (!k || !v) continue;
      overrides[k.toLowerCase()] = {
        normal: normalizeRule(v.normal, { mode: "FREE_FIRST_N", freeEpisodes: 1 }),
        vip: normalizeRule(v.vip, { mode: "UNLOCK_ALL", freeEpisodes: 0 }),
      };
    }
  }
  return {
    normalMode: normalizeMode(raw?.normalMode, "FREE_FIRST_N"),
    normalFreeEpisodes: Math.max(0, Math.floor(Number(raw?.normalFreeEpisodes ?? 1) || 0)),
    vipMode: normalizeMode(raw?.vipMode, "UNLOCK_ALL"),
    vipFreeEpisodes: Math.max(0, Math.floor(Number(raw?.vipFreeEpisodes ?? 0) || 0)),
    seriesOverrides: overrides,
  };
}

export async function getShortDramaAccessPolicy(): Promise<ShortDramaAccessPolicy> {
  const data = await adminFetch<Partial<ShortDramaAccessPolicy> | null>(
    "/api/admin/v2/short-dramas/access-policy",
  );
  return normalizeAccessPolicy(data);
}

export async function updateShortDramaAccessPolicy(
  input: ShortDramaAccessPolicyInput,
): Promise<ShortDramaAccessPolicy> {
  const data = await adminFetch<Partial<ShortDramaAccessPolicy> | null>(
    "/api/admin/v2/short-dramas/access-policy",
    { method: "PUT", body: JSON.stringify(input) },
  );
  return normalizeAccessPolicy(data ?? input);
}

export async function updateShortDramaSeriesAccessPolicy(
  provider: string,
  slug: string,
  input: ShortDramaSeriesAccessPolicyInput,
): Promise<ShortDramaAccessPolicy> {
  const data = await adminFetch<Partial<ShortDramaAccessPolicy> | null>(
    `/api/admin/v2/short-dramas/${encodeURIComponent(provider)}/${encodeURIComponent(slug)}/access-policy`,
    { method: "PUT", body: JSON.stringify(input) },
  );
  return normalizeAccessPolicy(data);
}
