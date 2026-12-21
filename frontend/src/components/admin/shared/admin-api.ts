import type {
  AdInputPayload,
  AdItem,
  AdsConfig,
  AdStripConfig,
  AdminAuthState,
  AdminSecurityConfig,
  AdminSettingsStatusPayload,
  AdminSupportReplyInput,
  AdminUserDetail,
  AdminUserSummary,
  AnimeStudioConfig,
  AntiDevToolsStatus,
  ArtworkCandidate,
  ArtworkGalleryResponse,
  CrawlStatus,
  DirectWarning,
  FeaturedTop10Config,
  HeroStudioConfig,
  IpBanInput,
  IpBanRule,
  LogoBackfillStatus,
  MediaAssetItem,
  MovieLogoEntry,
  MovieLogosBundle,
  MovieOverride,
  MovieOverrideInput,
  PermissionMatrix,
  PersonaRules,
  RbacPayload,
  SearchMovieItem,
  ShortDramaStudioConfig,
  SiteConfig,
  StaffAccountView,
  StaffSaveInput,
  StudioBundle,
  StudioConfig,
  SupportTicketSummary,
  SystemNotice,
  UserListPage,
  UserPatchInput,
  UsersSummaryStats,
  WarnInput,
} from "./admin-types";

export class AdminApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: string[];

  constructor(message: string, status: number, code = "API_ERROR", details: string[] = []) {
    super(message);
    this.name = "AdminApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

interface Envelope<T> {
  success?: boolean;
  status?: number;
  code?: string;
  message?: string;
  details?: string[];
  data?: T;
}

export async function adminFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("content-type") && !(init.body instanceof FormData)) {
    headers.set("content-type", "application/json");
  }

  const res = await fetch(url, {
    ...init,
    cache: "no-store",
    credentials: "include",
    headers,
  });

  const parsed = (await res.json().catch(() => null)) as Envelope<T> | null;
  if (!res.ok || parsed?.success === false) {
    const msg = parsed?.message?.trim() || `Lỗi máy chủ (HTTP ${res.status}).`;
    const code = parsed?.code ?? "API_ERROR";
    const details = Array.isArray(parsed?.details) ? parsed.details : [];
    throw new AdminApiError(msg, res.status, code, details);
  }

  return (parsed?.data ?? null) as T;
}

// ------------------------------------------------------------------ Auth & Overview

export async function getAdminAuthStatus(): Promise<Omit<AdminAuthState, "loaded">> {
  return adminFetch<Omit<AdminAuthState, "loaded">>("/api/admin/auth");
}

export async function postAdminAuth(payload: {
  action: "login" | "setup";
  token?: string;
  username?: string;
  password?: string;
  displayName?: string;
}): Promise<{ actor: string; displayName: string; role: string; adminSlug?: string }> {
  return adminFetch("/api/admin/auth", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function logoutAdmin(): Promise<void> {
  await adminFetch("/api/admin/auth", { method: "DELETE" });
}

export async function purgeAdminCache(cacheName = "all"): Promise<{ cleared: string[] }> {
  return adminFetch<{ cleared: string[] }>("/api/admin/cache/purge", {
    method: "POST",
    body: JSON.stringify({ cacheName }),
  });
}

export async function getAdminSettingsStatus(
  token?: string,
): Promise<AdminSettingsStatusPayload> {
  const explicitToken = token && token !== "cookie-session" ? token.trim() : "";
  return adminFetch<AdminSettingsStatusPayload>("/api/admin/settings", {
    headers: explicitToken ? { "x-admin-token": explicitToken } : undefined,
  });
}

export async function saveAdminSetting(
  name: string,
  value: string,
  token?: string,
): Promise<AdminSettingsStatusPayload> {
  const explicitToken = token && token !== "cookie-session" ? token.trim() : "";
  return adminFetch<AdminSettingsStatusPayload>("/api/admin/settings", {
    method: "POST",
    headers: explicitToken ? { "x-admin-token": explicitToken } : undefined,
    body: JSON.stringify({ name, value }),
  });
}

// ------------------------------------------------------------------ Users Directory, IP Bans & Support (v2)

export async function getUsersSummary(): Promise<UsersSummaryStats> {
  return adminFetch<UsersSummaryStats>("/api/admin/v2/users/summary");
}

export async function listAdminUsers(params: {
  q?: string;
  tier?: string;
  banStatus?: string;
  page?: number;
  size?: number;
}): Promise<UserListPage> {
  const sp = new URLSearchParams();
  if (params.q?.trim()) sp.set("q", params.q.trim());
  if (params.tier && params.tier !== "all") sp.set("tier", params.tier);
  if (params.banStatus && params.banStatus !== "all") sp.set("banStatus", params.banStatus);
  sp.set("page", String(params.page ?? 1));
  sp.set("size", String(params.size ?? 20));
  return adminFetch<UserListPage>(`/api/admin/v2/users?${sp.toString()}`);
}

export async function getPersonaRules(): Promise<PersonaRules> {
  return adminFetch<PersonaRules>("/api/admin/v2/users/persona-rules");
}

export async function savePersonaRules(rules: PersonaRules): Promise<PersonaRules> {
  return adminFetch<PersonaRules>("/api/admin/v2/users/persona-rules", {
    method: "PUT",
    body: JSON.stringify(rules),
  });
}

export async function getAdminUserDetail(shortId: string): Promise<AdminUserDetail> {
  return adminFetch<AdminUserDetail>(`/api/admin/v2/users/${encodeURIComponent(shortId)}`);
}

export async function patchAdminUser(
  shortId: string,
  input: UserPatchInput,
): Promise<AdminUserSummary> {
  return adminFetch<AdminUserSummary>(`/api/admin/v2/users/${encodeURIComponent(shortId)}`, {
    method: "PATCH",
    body: JSON.stringify(input),
  });
}

export async function forceLogoutAdminUser(shortId: string): Promise<AdminUserSummary> {
  return adminFetch<AdminUserSummary>(
    `/api/admin/v2/users/${encodeURIComponent(shortId)}/force-logout`,
    { method: "POST" },
  );
}

export async function resetAdminUserPassword(
  shortId: string,
  newPassword: string,
): Promise<AdminUserSummary> {
  return adminFetch<AdminUserSummary>(
    `/api/admin/v2/users/${encodeURIComponent(shortId)}/reset-password`,
    { method: "POST", body: JSON.stringify({ newPassword }) },
  );
}

export async function ackAdminUserIpAlert(shortId: string): Promise<AdminUserSummary> {
  return adminFetch<AdminUserSummary>(
    `/api/admin/v2/users/${encodeURIComponent(shortId)}/ack-ip-alert`,
    { method: "POST" },
  );
}

export async function updateAdminUserVoiceBan(
  shortId: string,
  input: { durationMinutes?: number; expiresAt?: string; clear?: boolean; reason?: string },
): Promise<AdminUserSummary> {
  return adminFetch<AdminUserSummary>(
    `/api/admin/v2/users/${encodeURIComponent(shortId)}/voice-ban`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export async function clearAdminUserVoiceBan(shortId: string): Promise<AdminUserSummary> {
  return adminFetch<AdminUserSummary>(
    `/api/admin/v2/users/${encodeURIComponent(shortId)}/voice-ban`,
    { method: "DELETE" },
  );
}

export async function deleteAdminUser(shortId: string): Promise<AdminUserSummary> {
  return adminFetch<AdminUserSummary>(
    `/api/admin/v2/users/${encodeURIComponent(shortId)}`,
    { method: "DELETE" },
  );
}

export async function listAdminWarnings(): Promise<DirectWarning[]> {
  return adminFetch<DirectWarning[]>("/api/admin/v2/users/warnings");
}

export async function sendAdminWarning(shortId: string, input: WarnInput): Promise<DirectWarning> {
  return adminFetch<DirectWarning>(`/api/admin/v2/users/${encodeURIComponent(shortId)}/warn`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminWarning(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/users/warnings/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function replySupportTicket(
  shortId: string,
  input: AdminSupportReplyInput,
): Promise<SupportTicketSummary> {
  return adminFetch<SupportTicketSummary>(
    `/api/admin/v2/users/${encodeURIComponent(shortId)}/support`,
    { method: "POST", body: JSON.stringify(input) },
  );
}

export async function listIpBans(): Promise<IpBanRule[]> {
  return adminFetch<IpBanRule[]>("/api/admin/v2/users/ip-bans");
}

export async function addIpBan(input: IpBanInput): Promise<IpBanRule> {
  return adminFetch<IpBanRule>("/api/admin/v2/users/ip-bans", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteIpBan(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/users/ip-bans/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function getAntiDevToolsStatus(): Promise<AntiDevToolsStatus> {
  return adminFetch<AntiDevToolsStatus>("/api/admin/v2/users/anti-devtools/status");
}

export async function clearAntiDevToolsStrikes(target: string): Promise<void> {
  await adminFetch<void>("/api/admin/v2/users/anti-devtools/clear-strikes", {
    method: "POST",
    body: JSON.stringify({ target }),
  });
}

export async function listSupportTickets(params?: {
  status?: string;
  q?: string;
}): Promise<SupportTicketSummary[]> {
  const sp = new URLSearchParams();
  if (params?.status && params.status !== "all") sp.set("status", params.status);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  return adminFetch<SupportTicketSummary[]>(
    `/api/admin/v2/users/support-tickets${qs ? `?${qs}` : ""}`,
  );
}

export async function markSupportTicketRead(
  ticketId: string,
): Promise<SupportTicketSummary | null> {
  return adminFetch<SupportTicketSummary | null>(
    `/api/admin/v2/users/support-tickets/${encodeURIComponent(ticketId)}/read`,
    { method: "POST" },
  );
}

export async function closeSupportTicket(ticketId: string): Promise<SupportTicketSummary> {
  return adminFetch<SupportTicketSummary>(
    `/api/admin/v2/users/support-tickets/${encodeURIComponent(ticketId)}/close`,
    { method: "POST" },
  );
}

export async function deleteSupportTicket(ticketId: string): Promise<void> {
  await adminFetch<void>(
    `/api/admin/v2/users/support-tickets/${encodeURIComponent(ticketId)}`,
    { method: "DELETE" },
  );
}

export async function deleteSupportMessage(
  ticketId: string,
  messageId: string,
): Promise<SupportTicketSummary | null> {
  return adminFetch<SupportTicketSummary | null>(
    `/api/admin/v2/users/support-tickets/${encodeURIComponent(ticketId)}/messages/${encodeURIComponent(messageId)}`,
    { method: "DELETE" },
  );
}

export async function clearAllSupportMessages(): Promise<void> {
  await adminFetch<void>("/api/admin/v2/users/support-tickets", {
    method: "DELETE",
  });
}

// ------------------------------------------------------------------ RBAC & Security (v2)

export async function getRbacSnapshot(): Promise<RbacPayload> {
  return adminFetch<RbacPayload>("/api/admin/v2/rbac");
}

export async function saveRolePermissions(
  role: string,
  permissions: PermissionMatrix,
): Promise<PermissionMatrix> {
  return adminFetch<PermissionMatrix>("/api/admin/v2/rbac/roles", {
    method: "POST",
    body: JSON.stringify({ role, permissions }),
  });
}

export async function saveStaffAccount(input: StaffSaveInput): Promise<StaffAccountView> {
  return adminFetch<StaffAccountView>("/api/admin/v2/rbac/staff", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteStaffAccount(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/rbac/staff/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function saveSecurityConfig(input: {
  adminSlug?: string;
  ipWhitelist?: string[];
  sessionTtlHours?: number;
}): Promise<AdminSecurityConfig> {
  return adminFetch<AdminSecurityConfig>("/api/admin/v2/rbac/security", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

// ------------------------------------------------------------------ Studio & Media Upload (v2)

export async function getStudioBundle(): Promise<StudioBundle> {
  return adminFetch<StudioBundle>("/api/admin/v2/studio");
}

export async function saveStudioDraft(config: StudioConfig): Promise<StudioBundle> {
  return adminFetch<StudioBundle>("/api/admin/v2/studio/draft", {
    method: "POST",
    body: JSON.stringify({ config }),
  });
}

export async function publishStudio(note?: string): Promise<StudioBundle> {
  return adminFetch<StudioBundle>("/api/admin/v2/studio/publish", {
    method: "POST",
    body: JSON.stringify({ note: note ?? "" }),
  });
}

export async function rollbackStudio(versionId: string): Promise<StudioBundle> {
  return adminFetch<StudioBundle>(
    `/api/admin/v2/studio/rollback/${encodeURIComponent(versionId)}`,
    { method: "POST" },
  );
}

export async function saveAdminTop10(config: FeaturedTop10Config): Promise<StudioBundle> {
  return adminFetch<StudioBundle>("/api/admin/v2/studio/top10", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function saveAdminAnimeStudio(config: AnimeStudioConfig): Promise<StudioBundle> {
  return adminFetch<StudioBundle>("/api/admin/v2/studio/anime", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function saveAdminShortDramaStudio(
  config: ShortDramaStudioConfig,
): Promise<StudioBundle> {
  return adminFetch<StudioBundle>("/api/admin/v2/studio/short-drama", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function saveAdminAdultHero(config: HeroStudioConfig): Promise<StudioBundle> {
  return adminFetch<StudioBundle>("/api/admin/v2/studio/adult-hero", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function listMediaAssets(): Promise<MediaAssetItem[]> {
  return adminFetch<MediaAssetItem[]>("/api/admin/v2/media");
}

export async function uploadMediaAsset(
  file: File,
  trimPreview = false,
  folder?: string,
  muteAudio = false,
): Promise<MediaAssetItem> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("trimPreview", trimPreview ? "true" : "false");
  formData.append("muteAudio", muteAudio ? "true" : "false");
  if (folder?.trim()) {
    formData.append("folder", folder.trim());
  }
  return adminFetch<MediaAssetItem>("/api/admin/v2/media/upload", {
    method: "POST",
    body: formData,
  });
}

export async function replaceMediaAsset(
  relativePath: string,
  file: File,
  trimPreview = false,
  muteAudio = false,
): Promise<MediaAssetItem> {
  const formData = new FormData();
  formData.append("file", file);
  formData.append("trimPreview", trimPreview ? "true" : "false");
  formData.append("muteAudio", muteAudio ? "true" : "false");
  return adminFetch<MediaAssetItem>(
    `/api/admin/v2/media/replace?path=${encodeURIComponent(relativePath)}`,
    {
      method: "POST",
      body: formData,
    },
  );
}

export async function deleteMediaAsset(pathOrFileName: string): Promise<void> {
  await adminFetch<void>(
    `/api/admin/v2/media?path=${encodeURIComponent(pathOrFileName)}`,
    {
      method: "DELETE",
    },
  );
}

export async function searchAdminArtworks(params: {
  q?: string;
  imdbId?: string;
  tmdbId?: string;
  type?: string;
  year?: number | null;
}): Promise<{ tmdbConfigured: boolean; items: ArtworkCandidate[] }> {
  const sp = new URLSearchParams();
  if (params.q) sp.set("q", params.q);
  if (params.imdbId) sp.set("imdbId", params.imdbId);
  if (params.tmdbId) sp.set("tmdbId", params.tmdbId);
  if (params.type) sp.set("type", params.type);
  if (params.year && params.year > 1800) sp.set("year", String(params.year));
  return adminFetch<{ tmdbConfigured: boolean; items: ArtworkCandidate[] }>(
    `/api/admin/v2/tmdb/search?${sp.toString()}`,
  );
}

export async function getAdminArtworkGallery(params: {
  source?: string;
  type: string;
  id: string;
  q?: string;
}): Promise<ArtworkGalleryResponse> {
  const sp = new URLSearchParams({ type: params.type, id: params.id });
  if (params.source) sp.set("source", params.source);
  if (params.q) sp.set("q", params.q);
  return adminFetch<ArtworkGalleryResponse>(`/api/admin/v2/tmdb/images?${sp.toString()}`);
}

export async function mirrorAdminArtwork(
  imageUrl: string,
  suggestedName?: string,
  folder?: string,
): Promise<MediaAssetItem> {
  return adminFetch<MediaAssetItem>("/api/admin/v2/tmdb/mirror", {
    method: "POST",
    body: JSON.stringify({
      imageUrl,
      suggestedName,
      ...(folder?.trim() ? { folder: folder.trim() } : {}),
    }),
  });
}

// ------------------------------------------------------------------ Bridges (v1 endpoints)

export async function getAdminSiteConfig(): Promise<SiteConfig> {
  return adminFetch<SiteConfig>("/api/admin/site-config");
}

export async function saveAdminSiteConfig(config: SiteConfig): Promise<SiteConfig> {
  return adminFetch<SiteConfig>("/api/admin/site-config", {
    method: "POST",
    body: JSON.stringify(config),
  });
}

export async function getPublicSiteNotices(): Promise<SystemNotice[]> {
  const data = await adminFetch<{ notices?: SystemNotice[] }>("/api/site-config");
  return Array.isArray(data?.notices) ? data.notices : [];
}

export async function addSystemNotice(body: {
  title: string;
  message: string;
  target: string;
}): Promise<SystemNotice> {
  return adminFetch<SystemNotice>("/api/admin/users/notices", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function deleteSystemNotice(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/users/notices/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export async function getAdsBundle(): Promise<{
  config: AdsConfig;
  items: AdItem[];
  configVersion?: number;
}> {
  return adminFetch<{ config: AdsConfig; items: AdItem[]; configVersion?: number }>(
    "/api/admin/ads",
  );
}

export async function saveAdItem(input: AdInputPayload): Promise<AdItem> {
  return adminFetch<AdItem>("/api/admin/ads", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function saveAdsConfig(config: AdsConfig): Promise<AdsConfig> {
  return adminFetch<AdsConfig>("/api/admin/ads/config", {
    method: "POST",
    body: JSON.stringify(config),
  });
}

export async function deleteAdItem(id: string): Promise<void> {
  await adminFetch<void>(`/api/admin/ads/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function searchAdminMovies(
  provider: string,
  keyword: string,
): Promise<SearchMovieItem[]> {
  const sp = new URLSearchParams({ provider, keyword });
  const data = await adminFetch<{ items?: SearchMovieItem[] }>(
    `/api/admin/movies?${sp.toString()}`,
  );
  return Array.isArray(data?.items) ? data.items : [];
}

export async function getMovieOverrides(): Promise<MovieOverride[]> {
  return adminFetch<MovieOverride[]>("/api/admin/movies/overrides");
}

export async function saveMovieOverride(input: MovieOverrideInput): Promise<MovieOverride> {
  return adminFetch<MovieOverride>("/api/admin/movies/overrides", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function deleteMovieOverride(key: string): Promise<void> {
  await adminFetch<void>(`/api/admin/movies/overrides/${encodeURIComponent(key)}`, {
    method: "DELETE",
  });
}

export async function getCrawlStatus(): Promise<CrawlStatus> {
  return adminFetch<CrawlStatus>("/api/admin/crawl");
}

export async function saveCrawlConfig(input: {
  autoSyncEnabled: boolean;
  intervalMinutes?: number;
  pagesPerRun?: number;
}): Promise<CrawlStatus> {
  return adminFetch<CrawlStatus>("/api/admin/crawl/config", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function runCrawlSync(input: {
  provider: string;
  pages: number;
  slug: string;
  clearCacheFirst: boolean;
}): Promise<CrawlStatus> {
  return adminFetch<CrawlStatus>("/api/admin/crawl/run", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function getHlsRules(): Promise<AdStripConfig> {
  return adminFetch<AdStripConfig>("/api/admin/hls-rules");
}

export async function saveHlsRules(config: AdStripConfig): Promise<AdStripConfig> {
  return adminFetch<AdStripConfig>("/api/admin/hls-rules", {
    method: "PUT",
    body: JSON.stringify(config),
  });
}

export async function listAdminMovieLogos(q = ""): Promise<MovieLogosBundle> {
  const query = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : "";
  return adminFetch<MovieLogosBundle>(`/api/admin/v2/tmdb/logos${query}`);
}

export async function crawlAdminMovieLogo(input: {
  provider: string;
  slug: string;
  tmdbId?: string;
  mediaType?: string;
  force?: boolean;
}): Promise<MovieLogoEntry> {
  return adminFetch<MovieLogoEntry>("/api/admin/v2/tmdb/logos/crawl-movie", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function saveAdminMovieLogo(input: {
  provider: string;
  slug: string;
  tmdbId?: string;
  mediaType?: string;
  logoUrl: string;
  sourceType?: string;
  titleLogoMode?: "auto" | "custom" | "none";
  playerOverlayMode?: "inherit" | "show" | "hide";
  clearCatalogEntry?: boolean;
}): Promise<{ key: string; entry: MovieLogoEntry | null; customTitleLogo: string }> {
  return adminFetch("/api/admin/v2/tmdb/logos", {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export async function deleteAdminMovieLogo(key: string): Promise<void> {
  await adminFetch<void>(`/api/admin/v2/tmdb/logos/${encodeURIComponent(key)}`, {
    method: "DELETE",
  });
}

export async function startAdminLogoBackfill(input: {
  provider: string;
  maxPages: number;
}): Promise<LogoBackfillStatus> {
  return adminFetch<LogoBackfillStatus>("/api/admin/v2/tmdb/logos/backfill/start", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export async function stopAdminLogoBackfill(): Promise<LogoBackfillStatus> {
  return adminFetch<LogoBackfillStatus>("/api/admin/v2/tmdb/logos/backfill/stop", {
    method: "POST",
  });
}

export async function getAdminLogoBackfillStatus(): Promise<LogoBackfillStatus> {
  return adminFetch<LogoBackfillStatus>("/api/admin/v2/tmdb/logos/backfill/status");
}

export interface ShortDramaScheduleConfig {
  autoSyncEnabled: boolean;
  scheduleMode: "fixed_hours" | "interval" | string;
  scheduleHours: number[];
  intervalMinutes: number;
  timezone?: string;
}

interface RawShortDramaSchedule {
  autoSyncEnabled?: boolean;
  scheduleMode?: string;
  scheduleHours?: string | number[];
  intervalMinutes?: number;
  timezone?: string;
}

function parseShortScheduleHours(raw: string | number[] | undefined | null): number[] {
  const arr = Array.isArray(raw)
    ? raw.map((n) => Math.floor(Number(n)))
    : typeof raw === "string"
      ? raw
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean)
          .map((t) => Number.parseInt(t, 10))
      : [];
  const clean = Array.from(
    new Set(arr.filter((h) => Number.isFinite(h) && h >= 0 && h <= 23)),
  ).sort((a, b) => a - b);
  return clean.length > 0 ? clean : [0, 6];
}

function normalizeShortDramaSchedule(
  raw: RawShortDramaSchedule | null | undefined,
): ShortDramaScheduleConfig {
  return {
    autoSyncEnabled: raw?.autoSyncEnabled !== false,
    scheduleMode: raw?.scheduleMode === "interval" ? "interval" : "fixed_hours",
    scheduleHours: parseShortScheduleHours(raw?.scheduleHours),
    intervalMinutes: Math.max(60, Math.min(1440, Number(raw?.intervalMinutes ?? 720) || 720)),
    timezone: raw?.timezone || "Asia/Ho_Chi_Minh",
  };
}

export async function getShortDramaSchedule(): Promise<ShortDramaScheduleConfig> {
  const raw = await adminFetch<RawShortDramaSchedule>("/api/admin/v2/short-dramas/schedule");
  return normalizeShortDramaSchedule(raw);
}

export async function updateShortDramaSchedule(
  payload: Partial<ShortDramaScheduleConfig>,
): Promise<ShortDramaScheduleConfig> {
  const bodyPayload: Record<string, unknown> = {};
  if (typeof payload.autoSyncEnabled === "boolean") {
    bodyPayload.autoSyncEnabled = payload.autoSyncEnabled;
  }
  if (payload.scheduleMode) {
    bodyPayload.scheduleMode = payload.scheduleMode === "interval" ? "interval" : "fixed_hours";
  }
  if (payload.scheduleHours !== undefined) {
    bodyPayload.scheduleHours = parseShortScheduleHours(payload.scheduleHours).join(",");
  }
  if (typeof payload.intervalMinutes === "number") {
    bodyPayload.intervalMinutes = Math.max(
      60,
      Math.min(1440, Math.round(payload.intervalMinutes)),
    );
  }
  const raw = await adminFetch<RawShortDramaSchedule>("/api/admin/v2/short-dramas/schedule", {
    method: "PUT",
    body: JSON.stringify(bodyPayload),
  });
  return normalizeShortDramaSchedule(raw);
}
