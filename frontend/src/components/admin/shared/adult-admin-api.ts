import type {
  AdultAuditEntry,
  AdultCategory,
  AdultDashboardStats,
  AdultInfraStatus,
  AdultLedgerAdminSummary,
  AdultLedgerEntry,
  AdultLedgerStatus,
  AdultPreviewBackfillStatus,
  AdultR2ScheduleConfig,
  AdultReportItem,
  AdultRunbookData,
  AdultSettings,
  AdultSettingsPatch,
  AdultVideoItem,
  AdultVideoStatus,
  AdultVideoType,
  BannedTermItem,
  BlockedHashItem,
  PayoutChannelsConfig,
  PayoutChannelsPatch,
  R2ScanStatus,
  TakedownRequestItem,
  UploaderApplicationSummary,
} from "@/lib/adult-types";

import { normalizeAdultSettingsPreviewFields, normalizeAdultVideoItem } from "@/lib/adult-api";
import { AdminApiError, adminFetch } from "./admin-api";

const BASE = "/api/admin/v2/adult";

export async function getAdultInfraStatus(): Promise<AdultInfraStatus> {
  return adminFetch<AdultInfraStatus>(`${BASE}/status`);
}

export async function getAdultSettings(): Promise<AdultSettings> {
  const raw = await adminFetch<AdultSettings>(`${BASE}/settings`);
  return normalizeAdultSettingsPreviewFields(raw);
}

export async function updateAdultSettings(patch: AdultSettingsPatch): Promise<AdultSettings> {
  const raw = await adminFetch<AdultSettings>(`${BASE}/settings`, {
    method: "PUT",
    body: JSON.stringify(patch),
  });
  return normalizeAdultSettingsPreviewFields(raw);
}

export async function getAdultDashboard(): Promise<AdultDashboardStats> {
  return adminFetch<AdultDashboardStats>(`${BASE}/dashboard`);
}

// ------------------------------------------------------------------ Videos & Queue

export interface AdminAdultVideoPageMeta {
  page: number;
  size: number;
  total: number;
  totalPages: number;
}

export interface AdminAdultVideoPage {
  items: AdultVideoItem[];
  meta: AdminAdultVideoPageMeta;
}

interface RawAdultVideoListResponse {
  items?: AdultVideoItem[];
  meta?: {
    page?: number;
    limit?: number;
    size?: number;
    totalItems?: number;
    total?: number;
    totalPages?: number;
  };
}

export async function listAdminAdultVideosPaged(params?: {
  status?: AdultVideoStatus | "all";
  type?: AdultVideoType | "all";
  q?: string;
  page?: number;
  size?: number;
  signal?: AbortSignal;
}): Promise<AdminAdultVideoPage> {
  const sp = new URLSearchParams();
  if (params?.status && params.status !== "all") sp.set("status", params.status);
  if (params?.type && params.type !== "all") sp.set("type", params.type);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  const reqPage = Math.max(1, params?.page ?? 1);
  const reqSize = Math.max(1, params?.size ?? 20);
  if (params?.page) sp.set("page", String(reqPage));
  if (params?.size) sp.set("size", String(reqSize));
  const qs = sp.toString();
  const data = await adminFetch<AdultVideoItem[] | RawAdultVideoListResponse>(
    `${BASE}/videos${qs ? `?${qs}` : ""}`,
    params?.signal ? { signal: params.signal } : undefined,
  );
  const list = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : [];
  const rawMeta = Array.isArray(data) ? undefined : data?.meta;
  const size = rawMeta?.size ?? rawMeta?.limit ?? reqSize;
  const total = rawMeta?.total ?? rawMeta?.totalItems ?? list.length;
  const totalPages = Math.max(1, rawMeta?.totalPages ?? Math.ceil(total / Math.max(1, size)));
  return {
    items: list.map(normalizeAdultVideoItem),
    meta: {
      page: rawMeta?.page ?? reqPage,
      size,
      total,
      totalPages,
    },
  };
}

export async function listAdminAdultVideos(params?: {
  status?: AdultVideoStatus | "all";
  type?: AdultVideoType | "all";
  q?: string;
  page?: number;
  size?: number;
  signal?: AbortSignal;
}): Promise<AdultVideoItem[]> {
  const res = await listAdminAdultVideosPaged(params);
  return res.items;
}

export function buildAdminAdultPreviewPlaylistUrl(videoId: number | string): string {
  return `${BASE}/videos/${encodeURIComponent(String(videoId))}/review-playlist`;
}

interface UploadEnvelope {
  success?: boolean;
  status?: number;
  code?: string;
  message?: string;
  details?: string[];
  data?: AdultVideoItem;
}

function parseUploadEnvelope(raw: string): UploadEnvelope | null {
  try {
    return JSON.parse(raw) as UploadEnvelope;
  } catch {
    return null;
  }
}

export interface AdminAdultUploadOptions {
  onProgress?: (percent: number) => void;
}

export async function createAdminAdultVideo(
  formData: FormData,
  options?: AdminAdultUploadOptions,
): Promise<AdultVideoItem> {
  const url = `${BASE}/videos/upload`;
  if (!options?.onProgress || typeof XMLHttpRequest === "undefined") {
    return adminFetch<AdultVideoItem>(url, {
      method: "POST",
      body: formData,
    });
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url, true);
    xhr.withCredentials = true;

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        options.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      const parsed = parseUploadEnvelope(xhr.responseText);

      if (xhr.status >= 200 && xhr.status < 300 && parsed?.success !== false) {
        options.onProgress?.(100);
        resolve((parsed?.data ?? (parsed as unknown)) as AdultVideoItem);
        return;
      }

      const msg = parsed?.message?.trim() || `Tải lên thất bại (HTTP ${xhr.status}).`;
      const code = parsed?.code ?? "UPLOAD_FAILED";
      const details = Array.isArray(parsed?.details) ? parsed.details : [];
      reject(new AdminApiError(msg, xhr.status, code, details));
    };

    xhr.onerror = () => {
      reject(new AdminApiError("Mất kết nối mạng khi đang tải video lên.", 0, "NETWORK_ERROR"));
    };

    xhr.onabort = () => {
      reject(new AdminApiError("Đã huỷ quá trình tải lên.", 0, "UPLOAD_ABORTED"));
    };

    xhr.send(formData);
  });
}

export async function updateAdminAdultVideo(
  id: number | string,
  payload: {
    title?: string;
    description?: string;
    type?: AdultVideoType;
    categorySlug?: string;
    tags?: string[];
    status?: AdultVideoStatus;
  },
): Promise<AdultVideoItem> {
  return adminFetch<AdultVideoItem>(`${BASE}/videos/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function replaceAdultVideoPoster(
  id: number | string,
  file: File,
): Promise<AdultVideoItem> {
  const fd = new FormData();
  fd.append("poster", file);
  const raw = await adminFetch<AdultVideoItem>(
    `${BASE}/videos/${encodeURIComponent(String(id))}/poster`,
    {
      method: "POST",
      body: fd,
    },
  );
  return normalizeAdultVideoItem(raw);
}

export async function deleteAdminAdultVideo(id: number | string): Promise<void> {
  await adminFetch<void>(`${BASE}/videos/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
  });
}

export async function approveAdultVideo(
  id: number | string,
  notes?: string,
): Promise<AdultVideoItem> {
  return adminFetch<AdultVideoItem>(`${BASE}/videos/${encodeURIComponent(String(id))}/approve`, {
    method: "POST",
    body: JSON.stringify({ notes: notes ?? "" }),
  });
}

export async function rejectAdultVideo(
  id: number | string,
  reason: string,
): Promise<AdultVideoItem> {
  return adminFetch<AdultVideoItem>(`${BASE}/videos/${encodeURIComponent(String(id))}/reject`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export async function requestChangesAdultVideo(
  id: number | string,
  reason: string,
): Promise<AdultVideoItem> {
  return adminFetch<AdultVideoItem>(
    `${BASE}/videos/${encodeURIComponent(String(id))}/request-changes`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export async function emergencyTakedownAdultVideo(
  id: number | string,
  reason?: string,
): Promise<AdultVideoItem> {
  return adminFetch<AdultVideoItem>(
    `${BASE}/videos/${encodeURIComponent(String(id))}/emergency-takedown`,
    {
      method: "POST",
      body: JSON.stringify({ reason: reason ?? "Gỡ khẩn cấp bởi quản trị viên" }),
    },
  );
}

export async function retryAdultVideoJob(id: number | string): Promise<AdultVideoItem> {
  return adminFetch<AdultVideoItem>(
    `${BASE}/videos/${encodeURIComponent(String(id))}/retry-job`,
    { method: "POST" },
  );
}

export async function regenerateAdultVideoPreview(
  id: number | string,
): Promise<{ id?: number | string; status?: string; previewStatus?: string }> {
  return adminFetch<{ id?: number | string; status?: string; previewStatus?: string }>(
    `${BASE}/videos/${encodeURIComponent(String(id))}/preview/regenerate`,
    { method: "POST" },
  );
}

export async function bulkRegenerateAdultPreviews(
  videoIds: Array<number | string>,
): Promise<{ queuedCount?: number; skippedCount?: number; message?: string }> {
  const numericIds = videoIds
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0);
  const res = await adminFetch<{ queuedCount?: number; skippedCount?: number; message?: string }>(
    `${BASE}/videos/preview/bulk-regenerate`,
    {
      method: "POST",
      body: JSON.stringify({ videoIds: numericIds }),
    },
  );
  const queuedCount = typeof res?.queuedCount === "number" ? res.queuedCount : numericIds.length;
  const skippedCount = typeof res?.skippedCount === "number" ? res.skippedCount : 0;
  return {
    ...res,
    queuedCount,
    skippedCount,
    message:
      res?.message ||
      `Đã xếp hàng tạo preview cho ${queuedCount} video${skippedCount > 0 ? ` (bỏ qua ${skippedCount})` : ""}.`,
  };
}

export async function uploadAdultVideoPreview(
  id: number | string,
  file: File,
): Promise<AdultVideoItem> {
  const fd = new FormData();
  fd.append("file", file);
  const raw = await adminFetch<AdultVideoItem>(
    `${BASE}/videos/${encodeURIComponent(String(id))}/preview/upload`,
    {
      method: "POST",
      body: fd,
    },
  );
  return normalizeAdultVideoItem(raw);
}

function normalizeBackfillStatus(raw: Partial<AdultPreviewBackfillStatus> | null | undefined): AdultPreviewBackfillStatus {
  return {
    running: Boolean(raw?.running),
    stopRequested: Boolean(raw?.stopRequested),
    totalCandidates: typeof raw?.totalCandidates === "number" ? raw.totalCandidates : 0,
    enqueuedCount: typeof raw?.enqueuedCount === "number" ? raw.enqueuedCount : 0,
    skippedM3u8Count: typeof raw?.skippedM3u8Count === "number" ? raw.skippedM3u8Count : 0,
    skippedNoSourceCount: typeof raw?.skippedNoSourceCount === "number" ? raw.skippedNoSourceCount : 0,
    processedLocallyCount:
      typeof raw?.processedLocallyCount === "number" ? raw.processedLocallyCount : 0,
    failedCount: typeof raw?.failedCount === "number" ? raw.failedCount : 0,
    lastRunAt: raw?.lastRunAt ?? null,
    lastSummary: raw?.lastSummary ?? "",
  };
}

export async function startAdultPreviewBackfill(opts?: {
  onlyMissing?: boolean;
  includeFailed?: boolean;
  limit?: number;
  type?: string;
  runLocally?: boolean;
}): Promise<AdultPreviewBackfillStatus> {
  const onlyMissing = opts?.onlyMissing !== false;
  const raw = await adminFetch<Partial<AdultPreviewBackfillStatus>>(`${BASE}/previews/backfill`, {
    method: "POST",
    body: JSON.stringify({
      limit: opts?.limit ?? 50,
      type: opts?.type,
      includeFailed: opts?.includeFailed ?? true,
      force: !onlyMissing,
      runLocally: opts?.runLocally ?? true,
    }),
  });
  return normalizeBackfillStatus(raw);
}

export async function getAdultPreviewBackfillStatus(): Promise<AdultPreviewBackfillStatus> {
  const raw = await adminFetch<Partial<AdultPreviewBackfillStatus>>(
    `${BASE}/previews/backfill/status`,
  );
  return normalizeBackfillStatus(raw);
}

export async function stopAdultPreviewBackfill(): Promise<AdultPreviewBackfillStatus> {
  const raw = await adminFetch<Partial<AdultPreviewBackfillStatus>>(
    `${BASE}/previews/backfill/stop`,
    { method: "POST" },
  );
  return normalizeBackfillStatus(raw);
}

// ------------------------------------------------------------------ Uploader Verification Apps

export async function listAdminUploaderApps(
  status?: string,
): Promise<UploaderApplicationSummary[]> {
  const qs = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
  const data = await adminFetch<Array<UploaderApplicationSummary & { trusted?: boolean }>>(
    `${BASE}/uploader-apps${qs}`,
  );
  if (!Array.isArray(data)) return [];
  return data.map((item) => ({
    ...item,
    trustedUploader: Boolean(item.trustedUploader ?? item.trusted),
  }));
}

export async function approveUploaderApp(
  id: number | string,
  trusted = false,
): Promise<UploaderApplicationSummary> {
  return adminFetch<UploaderApplicationSummary>(
    `${BASE}/uploader-apps/${encodeURIComponent(String(id))}/approve`,
    {
      method: "POST",
      body: JSON.stringify({ trusted }),
    },
  );
}

export async function rejectUploaderApp(
  id: number | string,
  reason: string,
): Promise<UploaderApplicationSummary> {
  return adminFetch<UploaderApplicationSummary>(
    `${BASE}/uploader-apps/${encodeURIComponent(String(id))}/reject`,
    {
      method: "POST",
      body: JSON.stringify({ reason }),
    },
  );
}

export async function revokeUploaderApp(
  id: number | string,
  reason?: string,
): Promise<UploaderApplicationSummary> {
  return adminFetch<UploaderApplicationSummary>(
    `${BASE}/uploader-apps/${encodeURIComponent(String(id))}/revoke`,
    {
      method: "POST",
      body: JSON.stringify({ reason: reason ?? "Thu hồi quyền uploader" }),
    },
  );
}

export function buildUploaderVerificationImageUrl(
  id: number | string,
  side: "front" | "selfie",
): string {
  return `${BASE}/uploader-apps/${encodeURIComponent(String(id))}/kyc/${side === "front" ? "front" : "selfie"}`;
}

export const buildUploaderKycImageUrl = buildUploaderVerificationImageUrl;

// ------------------------------------------------------------------ Safety: Hashes, Terms, Reports, Takedowns

export async function listBlockedHashes(): Promise<BlockedHashItem[]> {
  const data = await adminFetch<BlockedHashItem[]>(`${BASE}/blocked-hashes`);
  return Array.isArray(data) ? data : [];
}

export async function addBlockedHash(
  sha256Hash: string,
  reason: string,
): Promise<BlockedHashItem> {
  return adminFetch<BlockedHashItem>(`${BASE}/blocked-hashes`, {
    method: "POST",
    body: JSON.stringify({ sha256Hash, reason }),
  });
}

export async function deleteBlockedHash(sha256Hash: string): Promise<void> {
  await adminFetch<void>(`${BASE}/blocked-hashes/${encodeURIComponent(sha256Hash)}`, {
    method: "DELETE",
  });
}

export async function listBannedTerms(): Promise<BannedTermItem[]> {
  const data = await adminFetch<BannedTermItem[]>(`${BASE}/banned-terms`);
  return Array.isArray(data) ? data : [];
}

export async function addBannedTerm(payload: {
  term: string;
  matchMode: "contains" | "exact" | "regex";
  severity: "block" | "flag";
}): Promise<BannedTermItem> {
  return adminFetch<BannedTermItem>(`${BASE}/banned-terms`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function deleteBannedTerm(id: number | string): Promise<void> {
  await adminFetch<void>(`${BASE}/banned-terms/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
  });
}

export async function listAdultReports(status?: string): Promise<AdultReportItem[]> {
  const qs = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
  const data = await adminFetch<AdultReportItem[]>(`${BASE}/reports${qs}`);
  return Array.isArray(data) ? data : [];
}

export async function resolveAdultReport(
  id: number | string,
  payload: { status: "resolved" | "dismissed"; action?: string; note?: string },
): Promise<AdultReportItem> {
  return adminFetch<AdultReportItem>(`${BASE}/reports/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function listTakedownRequests(status?: string): Promise<TakedownRequestItem[]> {
  const qs = status && status !== "all" ? `?status=${encodeURIComponent(status)}` : "";
  const data = await adminFetch<TakedownRequestItem[]>(`${BASE}/takedown-requests${qs}`);
  return Array.isArray(data) ? data : [];
}

export async function handleTakedownRequest(
  id: number | string,
  payload: { status: "approved" | "rejected"; note?: string },
): Promise<TakedownRequestItem> {
  return adminFetch<TakedownRequestItem>(
    `${BASE}/takedown-requests/${encodeURIComponent(String(id))}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

// ------------------------------------------------------------------ Categories, R2 Sync, Audit & Runbook

export async function listAdminAdultCategories(): Promise<AdultCategory[]> {
  const data = await adminFetch<AdultCategory[]>(`${BASE}/categories`);
  return Array.isArray(data) ? data : [];
}

export async function saveAdminAdultCategory(payload: {
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  enabled: boolean;
}): Promise<AdultCategory> {
  return adminFetch<AdultCategory>(`${BASE}/categories`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function patchAdminAdultCategory(
  slug: string,
  payload: {
    name?: string;
    description?: string;
    sortOrder?: number;
    enabled?: boolean;
  },
): Promise<AdultCategory> {
  return adminFetch<AdultCategory>(`${BASE}/categories/${encodeURIComponent(slug)}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function deleteAdminAdultCategory(slug: string): Promise<void> {
  await adminFetch<void>(`${BASE}/categories/${encodeURIComponent(slug)}`, {
    method: "DELETE",
  });
}

interface RawR2SchedulePayload {
  autoSyncEnabled?: boolean;
  scheduleMode?: string;
  scheduleHours?: string | number[];
  intervalMinutes?: number;
  r2AutoSyncEnabled?: boolean;
  r2SyncScheduleMode?: string;
  r2SyncHours?: string | number[];
  r2SyncIntervalMinutes?: number;
  timezone?: string;
}

function parseScheduleHoursInput(raw: string | number[] | undefined | null): number[] {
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

function serializeScheduleHours(hours: string | number[] | undefined | null): string | undefined {
  if (typeof hours === "string") return hours;
  if (!Array.isArray(hours)) return undefined;
  return parseScheduleHoursInput(hours).join(",");
}

function mapRawR2Schedule(raw: RawR2SchedulePayload | null | undefined): AdultR2ScheduleConfig {
  const modeRaw = raw?.scheduleMode ?? raw?.r2SyncScheduleMode;
  return {
    r2AutoSyncEnabled: raw?.autoSyncEnabled ?? raw?.r2AutoSyncEnabled ?? true,
    r2SyncScheduleMode: modeRaw === "interval" ? "interval" : "fixed_hours",
    r2SyncHours: parseScheduleHoursInput(raw?.scheduleHours ?? raw?.r2SyncHours),
    r2SyncIntervalMinutes: Math.max(
      60,
      Math.min(1440, Number(raw?.intervalMinutes ?? raw?.r2SyncIntervalMinutes ?? 720) || 720),
    ),
    timezone: raw?.timezone || "Asia/Ho_Chi_Minh",
  };
}

function normalizeAdultR2Status(
  raw: (Partial<R2ScanStatus> & RawR2SchedulePayload) | null | undefined,
): R2ScanStatus {
  const prefixes =
    Array.isArray(raw?.prefixes) && raw.prefixes.length > 0
      ? raw.prefixes
      : Array.isArray(raw?.scannedPrefixes) && raw.scannedPrefixes.length > 0
        ? raw.scannedPrefixes
        : ["Hentai/", "Phim18/", "Reels/"];
  const mappedSched = mapRawR2Schedule(raw);
  return {
    bucket: raw?.bucket || "helloworld",
    prefixes,
    scannedPrefixes: prefixes,
    cronSchedule: raw?.cronSchedule,
    cronTimes: raw?.cronTimes,
    timezone: raw?.timezone || "Asia/Ho_Chi_Minh",
    r2AutoSyncEnabled:
      typeof raw?.autoSyncEnabled === "boolean"
        ? raw.autoSyncEnabled
        : typeof raw?.r2AutoSyncEnabled === "boolean"
          ? raw.r2AutoSyncEnabled
          : undefined,
    r2SyncScheduleMode: mappedSched.r2SyncScheduleMode,
    r2SyncHours: mappedSched.r2SyncHours,
    r2SyncIntervalMinutes: mappedSched.r2SyncIntervalMinutes,
    running: Boolean(raw?.running),
    lastRunAt: raw?.lastRunAt ?? null,
    lastStatus: raw?.lastStatus || "idle",
    lastSummary: raw?.lastSummary || "Chưa có dữ liệu đồng bộ.",
    importedCount: raw?.importedCount ?? 0,
    updatedCount: raw?.updatedCount ?? 0,
    skippedCount: raw?.skippedCount ?? 0,
  };
}

export async function getAdultR2Status(): Promise<R2ScanStatus> {
  const data = await adminFetch<Partial<R2ScanStatus> & RawR2SchedulePayload>(`${BASE}/r2/status`);
  return normalizeAdultR2Status(data);
}

export async function getAdminR2Schedule(): Promise<AdultR2ScheduleConfig> {
  const raw = await adminFetch<RawR2SchedulePayload>(`${BASE}/r2/schedule`);
  return mapRawR2Schedule(raw);
}

export async function updateAdminR2Schedule(
  payload: Partial<AdultR2ScheduleConfig>,
): Promise<AdultR2ScheduleConfig> {
  const bodyPayload: Record<string, unknown> = {};
  if (typeof payload.r2AutoSyncEnabled === "boolean") {
    bodyPayload.autoSyncEnabled = payload.r2AutoSyncEnabled;
  }
  if (payload.r2SyncScheduleMode) {
    bodyPayload.scheduleMode =
      payload.r2SyncScheduleMode === "interval" ? "interval" : "fixed_hours";
  }
  const serialized = serializeScheduleHours(payload.r2SyncHours);
  if (serialized) {
    bodyPayload.scheduleHours = serialized;
  }
  if (typeof payload.r2SyncIntervalMinutes === "number") {
    bodyPayload.intervalMinutes = Math.max(
      60,
      Math.min(1440, Math.round(payload.r2SyncIntervalMinutes)),
    );
  }
  const raw = await adminFetch<RawR2SchedulePayload>(`${BASE}/r2/schedule`, {
    method: "PUT",
    body: JSON.stringify(bodyPayload),
  });
  return mapRawR2Schedule(raw);
}

export async function triggerAdultR2Scan(
  prefixes: string[] = ["Hentai/", "Phim18/", "Reels/"],
  force = false,
): Promise<R2ScanStatus> {
  const sp = new URLSearchParams();
  for (const p of prefixes) {
    if (p.trim()) sp.append("prefixes", p.trim());
  }
  if (force) sp.set("force", "true");
  const qs = sp.toString();
  const data = await adminFetch<Partial<R2ScanStatus>>(`${BASE}/r2/scan${qs ? `?${qs}` : ""}`, {
    method: "POST",
  });
  return normalizeAdultR2Status(data);
}

export async function listAdultAuditLogs(params?: {
  q?: string;
  action?: string;
  limit?: number;
}): Promise<AdultAuditEntry[]> {
  const sp = new URLSearchParams();
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  if (params?.action && params.action !== "all") sp.set("action", params.action);
  if (params?.limit) sp.set("limit", String(params.limit));
  const qs = sp.toString();
  const data = await adminFetch<AdultAuditEntry[]>(`${BASE}/audit${qs ? `?${qs}` : ""}`);
  return Array.isArray(data) ? data : [];
}

export async function getAdultRunbook(): Promise<AdultRunbookData> {
  return adminFetch<AdultRunbookData>(`${BASE}/runbook`);
}

// ------------------------------------------------------------------ Finance Ledger & Payout Channels

export async function getAdminPayoutChannels(): Promise<PayoutChannelsConfig> {
  return adminFetch<PayoutChannelsConfig>(`${BASE}/payout-channels`);
}

export async function updateAdminPayoutChannels(
  patch: PayoutChannelsPatch,
): Promise<PayoutChannelsConfig> {
  return adminFetch<PayoutChannelsConfig>(`${BASE}/payout-channels`, {
    method: "PUT",
    body: JSON.stringify(patch),
  });
}

export async function getAdminAdultLedgerSummary(): Promise<AdultLedgerAdminSummary> {
  return adminFetch<AdultLedgerAdminSummary>(`${BASE}/ledger/summary`);
}

export async function listAdminAdultLedger(params?: {
  status?: AdultLedgerStatus | "all";
  q?: string;
}): Promise<AdultLedgerEntry[]> {
  const sp = new URLSearchParams();
  if (params?.status && params.status !== "all") sp.set("status", params.status);
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  const qs = sp.toString();
  const data = await adminFetch<AdultLedgerEntry[]>(`${BASE}/ledger${qs ? `?${qs}` : ""}`);
  return Array.isArray(data) ? data : [];
}

export async function updateAdminAdultLedgerEntry(
  id: string | number,
  payload: {
    status?: AdultLedgerStatus;
    note?: string;
    amountVnd?: number;
    walletProvider?: string;
    accountNumber?: string;
    accountHolder?: string;
    network?: string;
    coinSymbol?: string;
    memoTag?: string;
    txHash?: string;
  },
): Promise<AdultLedgerEntry> {
  return adminFetch<AdultLedgerEntry>(`${BASE}/ledger/${encodeURIComponent(String(id))}`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}
