import type {
  AdultAccountStatus,
  AdultCategory,
  AdultChannelProfile,
  AdultComment,
  AdultCommunityComment,
  AdultCommunityPost,
  AdultContactInfo,
  AdultEarningsSummary,
  AdultHistoryEntry,
  AdultHubData,
  AdultLeaderboardEntry,
  AdultLedgerEntry,
  AdultPageResult,
  AdultPayoutRequestPayload,
  AdultPinStatus,
  AdultPlaybackData,
  AdultPreviewMobileMode,
  AdultPreviewStatus,
  AdultReportItem,
  AdultRoomControlMode,
  AdultRoomMessageRecord,
  AdultRoomPlaybackAction,
  AdultRoomPrivacy,
  AdultRoomSnapshot,
  AdultRoomSummary,
  AdultSettings,
  AdultVideoDeclarationPayload,
  AdultVideoItem,
  AdultVideoStatus,
  AdultVideoSubmitPayload,
  AdultVideoType,
  AdultVideoUpdatePayload,
  CreatorAnalyticsRange,
  CreatorAnalyticsView,
  SocialMeProfile,
  TakedownRequestItem,
  TakedownRequestPayload,
  UploadPresignRequest,
  UploadPresignResponse,
} from "./adult-types";
import type { NameTier } from "./name-tier";

export class AdultApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code = "ADULT_API_ERROR") {
    super(message);
    this.name = "AdultApiError";
    this.status = status;
    this.code = code;
  }
}

interface ApiEnvelope<T> {
  success?: boolean;
  code?: string;
  message?: string;
  data?: T;
}

async function adultFetch<T>(url: string, init?: RequestInit): Promise<T> {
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

  const parsed = (await res.json().catch(() => null)) as ApiEnvelope<T> | null;
  if (!res.ok || parsed?.success === false) {
    throw new AdultApiError(
      parsed?.message?.trim() || `Lỗi máy chủ (HTTP ${res.status}).`,
      res.status,
      parsed?.code ?? "ADULT_API_ERROR",
    );
  }
  return (parsed?.data ?? parsed ?? null) as T;
}

export async function getAdultAccountStatus(): Promise<AdultAccountStatus> {
  return adultFetch<AdultAccountStatus>("/api/adult/account/status");
}

export async function updateAdultAccountProfile(payload: {
  displayName?: string;
  handle?: string;
  bio?: string;
}): Promise<AdultAccountStatus> {
  return adultFetch<AdultAccountStatus>("/api/adult/account/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

function clampAdultPreviewInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return fallback;
  return Math.round(Math.min(max, Math.max(min, value)));
}

export function normalizeAdultSettingsPreviewFields<T extends Partial<AdultSettings>>(
  raw: T | null | undefined,
): T & {
  adultPreviewEnabled: boolean;
  adultPreviewDesktopEnabled: boolean;
  adultPreviewMobileMode: AdultPreviewMobileMode;
  adultPreviewTvEnabled: boolean;
  adultPreviewHoverDelayMs: number;
  adultPreviewLongPressMs: number;
  adultPreviewDurationSec: number;
  adultPreviewMaxWidth: number;
  adultPreviewReelMode: boolean;
  adultPreviewGenerateWebm: boolean;
  adultPreviewGenerateFromM3u8: boolean;
  adultPreviewLocalFfmpegFallback: boolean;
  adultPreviewProgressBar: boolean;
} {
  const modeRaw: string | undefined = raw?.adultPreviewMobileMode;
  const adultPreviewMobileMode: AdultPreviewMobileMode =
    modeRaw === "viewport" ||
    modeRaw === "longpress" ||
    modeRaw === "glide" ||
    modeRaw === "off"
      ? modeRaw
      : "glide";

  return {
    ...(raw ?? ({} as T)),
    adultPreviewEnabled:
      typeof raw?.adultPreviewEnabled === "boolean" ? raw.adultPreviewEnabled : true,
    adultPreviewDesktopEnabled:
      typeof raw?.adultPreviewDesktopEnabled === "boolean" ? raw.adultPreviewDesktopEnabled : true,
    adultPreviewMobileMode,
    adultPreviewTvEnabled:
      typeof raw?.adultPreviewTvEnabled === "boolean" ? raw.adultPreviewTvEnabled : true,
    adultPreviewHoverDelayMs: clampAdultPreviewInt(
      raw?.adultPreviewHoverDelayMs === 0 ? undefined : raw?.adultPreviewHoverDelayMs,
      150,
      2000,
      160,
    ),
    adultPreviewLongPressMs: clampAdultPreviewInt(raw?.adultPreviewLongPressMs, 0, 1200, 120),
    adultPreviewDurationSec: clampAdultPreviewInt(raw?.adultPreviewDurationSec, 3, 6, 4),
    adultPreviewMaxWidth: clampAdultPreviewInt(raw?.adultPreviewMaxWidth, 360, 720, 480),
    adultPreviewReelMode:
      typeof raw?.adultPreviewReelMode === "boolean" ? raw.adultPreviewReelMode : true,
    adultPreviewGenerateWebm:
      typeof raw?.adultPreviewGenerateWebm === "boolean" ? raw.adultPreviewGenerateWebm : false,
    adultPreviewGenerateFromM3u8:
      typeof raw?.adultPreviewGenerateFromM3u8 === "boolean"
        ? raw.adultPreviewGenerateFromM3u8
        : false,
    adultPreviewLocalFfmpegFallback:
      typeof raw?.adultPreviewLocalFfmpegFallback === "boolean"
        ? raw.adultPreviewLocalFfmpegFallback
        : true,
    adultPreviewProgressBar:
      typeof raw?.adultPreviewProgressBar === "boolean" ? raw.adultPreviewProgressBar : true,
  };
}

export async function getAdultPublicConfig(): Promise<Partial<AdultSettings>> {
  const raw = await adultFetch<Partial<AdultSettings>>("/api/adult/public-config");
  return normalizeAdultSettingsPreviewFields(raw);
}

export async function getMySocialProfile(): Promise<SocialMeProfile> {
  return adultFetch<SocialMeProfile>("/api/social/me/profile");
}

export async function updateMySocialProfile(payload: {
  handle?: string;
  bio?: string;
  country?: string;
  city?: string;
  gender?: string;
  relationshipStatus?: string;
  sexualOrientation?: string;
  dob?: string;
  displayName?: string;
}): Promise<SocialMeProfile> {
  return adultFetch<SocialMeProfile>("/api/social/me/profile", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export async function submitUploaderVerification(formData: FormData): Promise<AdultAccountStatus> {
  if (!formData.has("agreedTerms")) {
    formData.append("agreedTerms", formData.get("termsAccepted")?.toString() || "true");
  }
  if (!formData.has("termsAccepted")) {
    formData.append("termsAccepted", formData.get("agreedTerms")?.toString() || "true");
  }
  await adultFetch<unknown>("/api/adult/uploader/apply", {
    method: "POST",
    body: formData,
  });
  return getAdultAccountStatus();
}

export const submitUploaderKyc = submitUploaderVerification;

export function rewriteAdultProxyUrl(raw: string | null | undefined): string {
  const val = typeof raw === "string" ? raw.trim() : "";
  if (!val) return "";
  if (val.startsWith("/api/v1/adult/")) {
    return `/api/adult/${val.slice("/api/v1/adult/".length)}`;
  }
  return val;
}

function resolveRankTier(tier?: string | null, color?: string | null): NameTier {
  const cleanTier = (tier ?? "").trim().toLowerCase();
  if (cleanTier === "top1" || cleanTier === "top2" || cleanTier === "top3") {
    return cleanTier;
  }
  const cleanColor = (color ?? "").trim().toLowerCase();
  if (cleanColor === "red" || cleanColor === "#ef4444") return "top1";
  if (cleanColor === "blue" || cleanColor === "#3b82f6") return "top2";
  if (cleanColor === "green" || cleanColor === "#22c55e") return "top3";
  return "normal";
}

interface RawVideoRecord extends Partial<AdultVideoItem> {
  activeWatchers?: number;
  uploaderRankTier?: string | null;
  uploaderRankColor?: string | null;
  vipActive?: boolean;
  communityRole?: string | null;
}

function resolvePreviewStatus(raw: unknown): AdultPreviewStatus {
  const normalized = typeof raw === "string" ? raw.trim().toUpperCase() : "";
  if (
    normalized === "QUEUED" ||
    normalized === "PROCESSING" ||
    normalized === "READY" ||
    normalized === "FAILED"
  ) {
    return normalized;
  }
  return "NONE";
}

export function normalizeAdultVideoItem(raw: RawVideoRecord | null | undefined): AdultVideoItem {
  const poster = rewriteAdultProxyUrl(raw?.posterUrl);
  const thumb = rewriteAdultProxyUrl(raw?.thumbUrl) || poster;
  const visibility = raw?.visibility ?? "PUBLIC";
  const hlsMaster = rewriteAdultProxyUrl(raw?.hlsMasterUrl);
  const previewStatus = resolvePreviewStatus(raw?.previewStatus);
  const rawPreview = rewriteAdultProxyUrl(raw?.previewUrl);
  const rawPreviewWebm = rewriteAdultProxyUrl(raw?.previewWebmUrl);
  // Chi dung hlsMasterUrl lam fallback preview cho video PUBLIC & PUBLISHED khi previewStatus = NONE.
  const canFallbackPreview =
    visibility !== "PRIVATE_AGE_18" && (!raw?.status || raw.status === "PUBLISHED");
  let preview = "";
  let previewWebm = "";
  if (previewStatus === "READY") {
    preview = rawPreview;
    previewWebm = rawPreviewWebm;
  } else if (previewStatus === "NONE") {
    preview = rawPreview || (canFallbackPreview ? hlsMaster : "");
    previewWebm = rawPreview ? rawPreviewWebm : "";
  }
  const episodes = Array.isArray(raw?.episodes)
    ? raw.episodes.map((ep) => ({
        slug: String(ep?.slug ?? ""),
        name: String(ep?.name ?? ep?.slug ?? ""),
        hlsUrl: rewriteAdultProxyUrl(ep?.hlsUrl),
      }))
    : undefined;

  return {
    id: raw?.id ?? 0,
    slug: String(raw?.slug ?? ""),
    type: (raw?.type as AdultVideoType) || "MOVIE_18",
    title: String(raw?.title ?? ""),
    description: String(raw?.description ?? ""),
    categorySlug: raw?.categorySlug ?? null,
    tags: Array.isArray(raw?.tags) ? raw.tags : [],
    uploaderUserId: raw?.uploaderUserId ?? null,
    uploaderName: raw?.uploaderName ?? null,
    uploaderHandle: raw?.uploaderHandle ?? null,
    uploaderAvatarUrl: raw?.uploaderAvatarUrl ?? null,
    uploaderNameTier:
      raw?.uploaderNameTier ?? resolveRankTier(raw?.uploaderRankTier, raw?.uploaderRankColor),
    uploaderVipActive: Boolean(raw?.uploaderVipActive ?? raw?.vipActive),
    uploaderCommunityRole: raw?.uploaderCommunityRole ?? raw?.communityRole ?? null,
    trustedUploader: raw?.trustedUploader,
    sourceKind: String(raw?.sourceKind ?? "r2_sync"),
    status: (raw?.status as AdultVideoStatus) || "PUBLISHED",
    visibility: raw?.visibility ?? "PUBLIC",
    durationSec: Number(raw?.durationSec ?? 0),
    width: Number(raw?.width ?? 0),
    height: Number(raw?.height ?? 0),
    fileSizeBytes: Number(raw?.fileSizeBytes ?? 0),
    sha256Hash: raw?.sha256Hash ?? null,
    posterUrl: poster,
    thumbUrl: thumb,
    previewUrl: preview,
    previewWebmUrl: previewWebm,
    previewStatus,
    previewDurationMs: Number(raw?.previewDurationMs ?? 0),
    previewUpdatedAt: raw?.previewUpdatedAt ?? null,
    hlsMasterUrl: hlsMaster,
    episodes,
    rejectReason: raw?.rejectReason ?? null,
    reviewNotes: raw?.reviewNotes ?? null,
    declaration: raw?.declaration ?? null,
    viewCount: Number(raw?.viewCount ?? 0),
    likeCount: Number(raw?.likeCount ?? 0),
    dislikeCount: Number(raw?.dislikeCount ?? 0),
    commentCount: Number(raw?.commentCount ?? 0),
    watchingCount: Number(raw?.watchingCount ?? raw?.activeWatchers ?? 0),
    isLiked: raw?.isLiked,
    isDisliked: raw?.isDisliked,
    isFavorited: raw?.isFavorited,
    progressSec: raw?.progressSec,
    publishedAt: raw?.publishedAt ?? null,
    createdAt: String(raw?.createdAt ?? ""),
    updatedAt: String(raw?.updatedAt ?? raw?.publishedAt ?? ""),
  };
}

export async function listAdultCategories(includeHentai = true): Promise<AdultCategory[]> {
  const data = await adultFetch<AdultCategory[]>(
    `/api/adult/categories?includeHentai=${includeHentai ? "true" : "false"}`,
  );
  return Array.isArray(data) ? data : [];
}

export async function listMyAdultVideos(): Promise<AdultVideoItem[]> {
  const data = await adultFetch<RawVideoRecord[]>("/api/adult/me/videos");
  return Array.isArray(data) ? data.map(normalizeAdultVideoItem) : [];
}

export async function initAdultVideoUpload(
  payload: UploadPresignRequest,
): Promise<UploadPresignResponse> {
  return adultFetch<UploadPresignResponse>("/api/adult/upload/init", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function completeAdultVideoUpload(
  videoId: number | string,
  payload?: { parts?: Array<{ partNumber: number; eTag: string }>; sha256?: string },
): Promise<AdultVideoItem> {
  const raw = await adultFetch<RawVideoRecord>(
    `/api/adult/upload/${encodeURIComponent(String(videoId))}/complete`,
    {
      method: "POST",
      body: JSON.stringify(payload ?? {}),
    },
  );
  return normalizeAdultVideoItem(raw);
}

/** Upload cac part cua tep video len R2 presigned part URLs va tra ve danh sach eTag. */
export async function uploadMultipartPartsWithProgress(params: {
  file: File;
  partSizeBytes: number;
  partUrls: Array<{ partNumber: number; url: string }>;
  onProgress?: (percent: number) => void;
}): Promise<Array<{ partNumber: number; eTag: string }>> {
  const { file, partSizeBytes, partUrls, onProgress } = params;
  const totalBytes = Math.max(1, file.size);
  const completed: Array<{ partNumber: number; eTag: string }> = [];
  let uploadedBytes = 0;

  const maxRetries = 2;

  for (const part of partUrls) {
    const start = (part.partNumber - 1) * partSizeBytes;
    const end = Math.min(file.size, start + partSizeBytes);
    const chunk = file.slice(start, end);

    let eTag = "";
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        eTag = await new Promise<string>((resolve, reject) => {
          const xhr = new XMLHttpRequest();
          xhr.open("PUT", part.url, true);
          xhr.upload.onprogress = (ev) => {
            if (ev.lengthComputable) {
              const pct = Math.min(100, Math.round(((uploadedBytes + ev.loaded) / totalBytes) * 100));
              onProgress?.(pct);
            }
          };
          xhr.onload = () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              const rawTag = xhr.getResponseHeader("ETag") || xhr.getResponseHeader("etag") || "";
              const cleanTag = rawTag.replace(/^"+|"+$/g, "").trim();
              if (!cleanTag) {
                reject(
                  new AdultApiError(
                    "Không đọc được header ETag sau khi tải phân đoạn. Vui lòng cấu hình CORS trên Cloudflare R2 để expose header ETag.",
                    xhr.status,
                    "MISSING_ETAG",
                  ),
                );
                return;
              }
              resolve(cleanTag);
              return;
            }
            reject(
              new AdultApiError(
                `Tải phân đoạn ${part.partNumber} thất bại (HTTP ${xhr.status}).`,
                xhr.status,
                "UPLOAD_FAILED",
              ),
            );
          };
          xhr.onerror = () =>
            reject(new AdultApiError("Mất kết nối khi đang tải phân đoạn video.", 0, "NETWORK_ERROR"));
          xhr.onabort = () =>
            reject(new AdultApiError("Đã huỷ quá trình tải lên.", 0, "UPLOAD_ABORTED"));
          xhr.send(chunk);
        });
        break;
      } catch (err) {
        const retryable =
          err instanceof AdultApiError &&
          err.code !== "UPLOAD_ABORTED" &&
          err.code !== "MISSING_ETAG" &&
          (err.status === 0 || err.status === 408 || err.status === 429 || err.status >= 500);
        if (!retryable || attempt >= maxRetries) {
          throw err;
        }
        await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
      }
    }

    uploadedBytes += chunk.size;
    onProgress?.(Math.min(100, Math.round((uploadedBytes / totalBytes) * 100)));
    completed.push({ partNumber: part.partNumber, eTag });
  }

  return completed;
}

/** Upload truc tiep toi R2 presigned URL hoac fallback qua endpoint local voi tien do XHR. */
export function uploadFileWithProgress(params: {
  url: string;
  method?: string;
  file: File | Blob;
  headers?: Record<string, string>;
  withCredentials?: boolean;
  formFieldName?: string;
  extraFields?: Record<string, string>;
  onProgress?: (percent: number) => void;
}): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(params.method ?? "PUT", params.url, true);
    xhr.withCredentials = Boolean(params.withCredentials);

    if (params.headers) {
      for (const [key, val] of Object.entries(params.headers)) {
        if (key.toLowerCase() === "host" || key.toLowerCase() === "content-length") continue;
        xhr.setRequestHeader(key, val);
      }
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        const pct = Math.min(100, Math.round((event.loaded / event.total) * 100));
        params.onProgress?.(pct);
      }
    };

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.(100);
        resolve();
        return;
      }
      let msg = `Tải lên thất bại (HTTP ${xhr.status}).`;
      try {
        const parsed = JSON.parse(xhr.responseText) as { message?: string };
        if (parsed?.message) msg = parsed.message;
      } catch {
        // Bo qua neu response khong phai JSON (vi du XML cua R2).
      }
      reject(new AdultApiError(msg, xhr.status, "UPLOAD_FAILED"));
    };

    xhr.onerror = () => {
      reject(new AdultApiError("Mất kết nối khi đang tải tệp lên.", 0, "NETWORK_ERROR"));
    };

    xhr.onabort = () => {
      reject(new AdultApiError("Đã huỷ quá trình tải lên.", 0, "UPLOAD_ABORTED"));
    };

    if (params.formFieldName) {
      const fd = new FormData();
      fd.append(params.formFieldName, params.file);
      if (params.extraFields) {
        for (const [k, v] of Object.entries(params.extraFields)) {
          fd.append(k, v);
        }
      }
      xhr.send(fd);
    } else {
      if (!params.headers?.["content-type"] && !params.headers?.["Content-Type"] && params.file.type) {
        xhr.setRequestHeader("Content-Type", params.file.type);
      }
      xhr.send(params.file);
    }
  });
}

export async function uploadAdultPoster(
  videoId: number | string,
  poster: File | Blob,
): Promise<{ posterUrl: string }> {
  const fd = new FormData();
  fd.append("file", poster, poster instanceof File ? poster.name : "poster.jpg");
  return adultFetch<{ posterUrl: string }>(
    `/api/adult/upload/${encodeURIComponent(String(videoId))}/poster`,
    {
      method: "POST",
      body: fd,
    },
  );
}

export async function saveAdultVideoDeclaration(
  videoId: number | string,
  payload: AdultVideoDeclarationPayload,
): Promise<AdultVideoItem> {
  const raw = await adultFetch<RawVideoRecord>(
    `/api/adult/upload/${encodeURIComponent(String(videoId))}/declaration`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return normalizeAdultVideoItem(raw);
}

export async function submitAdultVideoForReview(
  videoId: number | string,
  payload?: AdultVideoSubmitPayload,
): Promise<AdultVideoItem> {
  if (payload?.declaration) {
    await saveAdultVideoDeclaration(videoId, {
      consentAdult18: payload.declaration.allParticipantsAdult,
      consentParticipants: payload.declaration.noProhibitedContent,
      consentRights: payload.declaration.copyrightAuthorized,
      consentTerms: payload.declaration.legalResponsibilityAccepted,
    });
  }
  const res = await adultFetch<{ video?: RawVideoRecord } & RawVideoRecord>(
    `/api/adult/upload/${encodeURIComponent(String(videoId))}/submit`,
    {
      method: "POST",
      body: payload ? JSON.stringify(payload) : undefined,
    },
  );
  return normalizeAdultVideoItem(res?.video ?? res);
}

export async function updateMyAdultVideo(
  videoId: number | string,
  payload: AdultVideoUpdatePayload,
): Promise<AdultVideoItem> {
  const raw = await adultFetch<RawVideoRecord>(
    `/api/adult/me/videos/${encodeURIComponent(String(videoId))}`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
  return normalizeAdultVideoItem(raw);
}

export async function resubmitMyAdultVideo(
  videoId: number | string,
  payload: AdultVideoUpdatePayload,
): Promise<AdultVideoItem> {
  const encId = encodeURIComponent(String(videoId));
  try {
    const raw = await adultFetch<RawVideoRecord>(`/api/adult/me/videos/${encId}/resubmit`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    return normalizeAdultVideoItem(raw);
  } catch (err) {
    if (err instanceof AdultApiError && (err.status === 404 || err.status === 405)) {
      await updateMyAdultVideo(videoId, payload);
      return submitAdultVideoForReview(videoId);
    }
    throw err;
  }
}

export async function deleteMyAdultVideo(videoId: number | string): Promise<void> {
  await adultFetch<void>(`/api/adult/me/videos/${encodeURIComponent(String(videoId))}`, {
    method: "DELETE",
  });
}

export async function submitPublicTakedownRequest(
  payload: TakedownRequestPayload,
): Promise<TakedownRequestItem> {
  return adultFetch<TakedownRequestItem>("/api/adult/takedown-requests", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getPublicAdultContact(): Promise<AdultContactInfo> {
  return adultFetch<AdultContactInfo>("/api/adult/contact");
}

export async function fetchTurnstileSiteConfig(): Promise<{
  turnstileEnabled: boolean;
  turnstileSiteKey: string;
}> {
  // shortcut: /api/auth/config chua duoc tao o backend, return tat de tranh 404 console
  return { turnstileEnabled: false, turnstileSiteKey: "" };
}

// ------------------------------------------------------------------ Phase 4 Discovery, Playback, History, Leaderboard, Channel, Earnings

interface BackendCursorPage<T> {
  items?: T[];
  nextCursor?: string | null;
  hasMore?: boolean;
  total?: number;
}

interface BackendVideoDetail {
  video: RawVideoRecord;
  viewerReaction?: "like" | "dislike" | null;
  favorited?: boolean;
  resumePositionSec?: number;
}

interface BackendPlaybackView {
  videoId: number;
  slug: string;
  streamToken: string;
  expiresInSec: number;
  hlsUrl: string;
  streamUrl?: string;
  currentEpisodeSlug?: string;
  episodes?: Array<{ slug: string; name: string; streamUrl: string }>;
  previewUrl?: string;
  posterUrl?: string;
  durationSec?: number;
  orientation?: string;
}

const slugIdCache = new Map<string, number>();

async function fetchVideoDetailBySlug(slug: string): Promise<BackendVideoDetail> {
  const detail = await adultFetch<BackendVideoDetail>(
    `/api/adult/videos/${encodeURIComponent(slug)}`,
  );
  if (detail?.video?.id !== undefined) {
    const numId = Number(detail.video.id);
    if (Number.isFinite(numId) && numId > 0) {
      slugIdCache.set(slug, numId);
    }
  }
  return detail;
}

async function resolveVideoId(slugOrId: string | number): Promise<number | string> {
  if (typeof slugOrId === "number" && Number.isFinite(slugOrId)) return slugOrId;
  const trimmed = String(slugOrId ?? "").trim();
  if (/^\d+$/.test(trimmed)) return Number(trimmed);
  const cached = slugIdCache.get(trimmed);
  if (cached) return cached;
  const detail = await fetchVideoDetailBySlug(trimmed);
  return detail.video.id ?? trimmed;
}

export async function getAdultHub(): Promise<AdultHubData> {
  const [heroRes, nowRes, topRes, reelsRes, moviesRes, hentaiRes, latestRes, categoriesRes, flagsRes] =
    await Promise.all([
      adultFetch<RawVideoRecord[]>("/api/adult/discovery/hero").catch(() => []),
      adultFetch<RawVideoRecord[]>("/api/adult/discovery/now-watching").catch(() => []),
      adultFetch<RawVideoRecord[]>("/api/adult/discovery/top-today").catch(() => []),
      adultFetch<BackendCursorPage<RawVideoRecord>>("/api/adult/videos?type=REELS&sort=new&limit=15").catch(() => ({ items: [] })),
      adultFetch<BackendCursorPage<RawVideoRecord>>("/api/adult/videos?type=MOVIE_18&sort=new&limit=16").catch(() => ({ items: [] })),
      adultFetch<BackendCursorPage<RawVideoRecord>>("/api/adult/videos?type=HENTAI&sort=new&limit=16").catch(() => ({ items: [] })),
      adultFetch<RawVideoRecord[]>("/api/adult/discovery/new?limit=16").catch(() => []),
      listAdultCategories(true).catch(() => []),
      adultFetch<Partial<AdultSettings>>("/api/adult/public-config").catch(() => undefined),
    ]);

  return {
    featured: Array.isArray(heroRes) ? heroRes.map(normalizeAdultVideoItem) : [],
    nowWatching: Array.isArray(nowRes) ? nowRes.map(normalizeAdultVideoItem) : [],
    topToday: Array.isArray(topRes) ? topRes.map(normalizeAdultVideoItem) : [],
    reels: Array.isArray(reelsRes?.items) ? reelsRes.items.map(normalizeAdultVideoItem) : [],
    movies: Array.isArray(moviesRes?.items) ? moviesRes.items.map(normalizeAdultVideoItem) : [],
    hentai: Array.isArray(hentaiRes?.items) ? hentaiRes.items.map(normalizeAdultVideoItem) : [],
    latest: Array.isArray(latestRes) ? latestRes.map(normalizeAdultVideoItem) : [],
    categories: Array.isArray(categoriesRes) ? categoriesRes : [],
    flags: flagsRes,
  };
}

export type AdultCatalogSort =
  | "latest"
  | "views"
  | "likes"
  | "new"
  | "views_today"
  | "views_week"
  | "views_all"
  | "duration";

export async function listAdultCatalog(params?: {
  type?: AdultVideoType | "ALL";
  category?: string;
  q?: string;
  sort?: AdultCatalogSort;
  page?: number;
  size?: number;
}): Promise<AdultPageResult<AdultVideoItem>> {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.max(1, params?.size ?? 24);
  const sp = new URLSearchParams();
  if (params?.type && params.type !== "ALL") sp.set("type", params.type);
  if (params?.category?.trim()) sp.set("category", params.category.trim());
  if (params?.q?.trim()) sp.set("q", params.q.trim());
  if (params?.sort === "views" || params?.sort === "views_all") sp.set("sort", "views_all");
  else if (params?.sort === "views_today") sp.set("sort", "views_today");
  else if (params?.sort === "views_week") sp.set("sort", "views_week");
  else if (params?.sort === "likes") sp.set("sort", "likes");
  else if (params?.sort === "duration") sp.set("sort", "duration");
  else sp.set("sort", "new");
  sp.set("limit", String(size));
  if (page > 1) sp.set("cursor", String((page - 1) * size));

  const data = await adultFetch<BackendCursorPage<RawVideoRecord> | RawVideoRecord[]>(
    `/api/adult/videos?${sp.toString()}`,
  );
  if (Array.isArray(data)) {
    const items = data.map(normalizeAdultVideoItem);
    return { items, page: 1, size, totalItems: items.length, totalPages: 1 };
  }
  const items = Array.isArray(data?.items) ? data.items.map(normalizeAdultVideoItem) : [];
  const total = Number(data?.total ?? items.length);
  return {
    items,
    page,
    size,
    totalItems: total,
    totalPages: Math.max(1, Math.ceil(total / size)),
    nextCursor: data?.nextCursor ?? null,
  };
}

export async function listAdultReels(params?: {
  cursor?: string | null;
  page?: number;
  size?: number;
}): Promise<AdultPageResult<AdultVideoItem>> {
  const page = Math.max(1, params?.page ?? 1);
  const size = Math.max(1, params?.size ?? 12);
  const sp = new URLSearchParams();
  const cursor = params?.cursor ?? (page > 1 ? String((page - 1) * size) : "");
  if (cursor) sp.set("cursor", cursor);
  sp.set("limit", String(size));

  const data = await adultFetch<BackendCursorPage<RawVideoRecord> | RawVideoRecord[]>(
    `/api/adult/discovery/reels?${sp.toString()}`,
  );
  if (Array.isArray(data)) {
    const items = data.map(normalizeAdultVideoItem);
    return { items, page: 1, size, totalItems: items.length, totalPages: 1 };
  }
  const items = Array.isArray(data?.items) ? data.items.map(normalizeAdultVideoItem) : [];
  const total = Number(data?.total ?? items.length);
  return {
    items,
    page,
    size,
    totalItems: total,
    totalPages: Math.max(1, Math.ceil(total / size)),
    nextCursor: data?.nextCursor ?? null,
  };
}

export async function getAdultPlaybackStream(
  slug: string,
  ep?: string,
): Promise<AdultPlaybackData> {
  const encSlug = encodeURIComponent(slug);
  const qs = ep ? `?ep=${encodeURIComponent(ep)}` : "";
  const [detail, pb] = await Promise.all([
    fetchVideoDetailBySlug(slug),
    adultFetch<BackendPlaybackView>(`/api/adult/videos/${encSlug}/playback${qs}`),
  ]);

  const video = normalizeAdultVideoItem(detail.video);
  const mergedEpisodes =
    Array.isArray(pb.episodes) && pb.episodes.length > 0
      ? pb.episodes.map((item) => ({
          slug: item.slug,
          name: item.name,
          hlsUrl: rewriteAdultProxyUrl(item.streamUrl),
        }))
      : video.episodes;

  const streamUrl = rewriteAdultProxyUrl(pb.streamUrl || pb.hlsUrl);
  const relatedRes = await adultFetch<BackendCursorPage<RawVideoRecord>>(
    `/api/adult/videos?type=${encodeURIComponent(video.type)}&sort=new&limit=9`,
  ).catch(() => ({ items: [] as RawVideoRecord[] }));

  const related = (relatedRes.items ?? [])
    .map(normalizeAdultVideoItem)
    .filter((item) => item.slug !== video.slug)
    .slice(0, 8);

  return {
    video: {
      ...video,
      posterUrl: rewriteAdultProxyUrl(pb.posterUrl) || video.posterUrl,
      previewUrl: rewriteAdultProxyUrl(pb.previewUrl) || video.previewUrl,
      hlsMasterUrl: streamUrl || video.hlsMasterUrl,
      episodes: mergedEpisodes,
      isLiked: detail.viewerReaction === "like",
      isDisliked: detail.viewerReaction === "dislike",
      isFavorited: Boolean(detail.favorited),
      progressSec: detail.resumePositionSec ?? 0,
    },
    streamUrl,
    currentEpisodeSlug: pb.currentEpisodeSlug ?? ep ?? mergedEpisodes?.[0]?.slug ?? null,
    expiresAt: pb.expiresInSec ? new Date(Date.now() + pb.expiresInSec * 1000).toISOString() : null,
    liked: detail.viewerReaction === "like",
    disliked: detail.viewerReaction === "dislike",
    favorited: Boolean(detail.favorited),
    progressSec: detail.resumePositionSec ?? 0,
    related,
  };
}

export async function sendAdultHeartbeat(
  slug: string,
  payload: { progressSec: number; durationSec?: number; watchDeltaSec?: number },
): Promise<void> {
  const id = await resolveVideoId(slug);
  const tasks: Array<Promise<unknown>> = [
    adultFetch<unknown>(`/api/adult/videos/${encodeURIComponent(String(id))}/heartbeat`, {
      method: "POST",
    }),
  ];
  if (payload.progressSec > 0) {
    tasks.push(
      adultFetch<unknown>(`/api/adult/videos/${encodeURIComponent(String(id))}/progress`, {
        method: "POST",
        body: JSON.stringify({
          positionSec: Math.max(0, Math.floor(payload.progressSec)),
          durationSec: Math.max(0, Math.floor(payload.durationSec ?? 0)),
        }),
      }),
    );
  }
  await Promise.all(tasks);
}

export async function toggleAdultReaction(
  slug: string,
  action: "like" | "dislike" | "favorite",
): Promise<{
  liked?: boolean;
  disliked?: boolean;
  favorited?: boolean;
  likeCount?: number;
  dislikeCount?: number;
}> {
  const detail = await fetchVideoDetailBySlug(slug);
  const id = encodeURIComponent(String(detail.video.id ?? slug));

  if (action === "favorite") {
    const nextFav = !detail.favorited;
    await adultFetch(`/api/adult/videos/${id}/favorite`, {
      method: nextFav ? "POST" : "DELETE",
    });
    return { favorited: nextFav };
  }

  const remove = detail.viewerReaction === action;
  const updated = await adultFetch<RawVideoRecord>(`/api/adult/videos/${id}/${action}`, {
    method: remove ? "DELETE" : "POST",
  });
  return {
    liked: !remove && action === "like",
    disliked: !remove && action === "dislike",
    likeCount: Number(updated?.likeCount ?? detail.video.likeCount ?? 0),
    dislikeCount: Number(updated?.dislikeCount ?? detail.video.dislikeCount ?? 0),
  };
}

interface BackendCommentView {
  id: string | number;
  userId: string;
  handle?: string | null;
  displayName?: string;
  userName?: string;
  rankTier?: string | null;
  rankColor?: string | null;
  vipActive?: boolean;
  communityRole?: string | null;
  parentId?: string | number | null;
  body?: string;
  content?: string;
  createdAt: string;
}

function normalizeCommentView(c: BackendCommentView): AdultComment {
  return {
    id: c.id,
    userId: c.userId,
    userName: c.displayName || c.userName || c.handle || "Thành viên",
    userHandle: c.handle ?? null,
    avatarUrl: null,
    nameTier: resolveRankTier(c.rankTier, c.rankColor),
    vipActive: Boolean(c.vipActive),
    communityRole: c.communityRole ?? null,
    parentId: c.parentId ?? null,
    content: c.body ?? c.content ?? "",
    likeCount: 0,
    createdAt: c.createdAt,
  };
}

export async function listAdultComments(slug: string): Promise<AdultComment[]> {
  const id = await resolveVideoId(slug);
  const data = await adultFetch<BackendCommentView[]>(
    `/api/adult/videos/${encodeURIComponent(String(id))}/comments`,
  );
  return Array.isArray(data) ? data.map(normalizeCommentView) : [];
}

export async function postAdultComment(slug: string, content: string): Promise<AdultComment> {
  const id = await resolveVideoId(slug);
  const created = await adultFetch<BackendCommentView>(
    `/api/adult/videos/${encodeURIComponent(String(id))}/comments`,
    {
      method: "POST",
      body: JSON.stringify({ body: content }),
    },
  );
  return normalizeCommentView(created);
}

export async function submitAdultReport(payload: {
  targetType: "video" | "user" | "comment" | "message" | "room";
  targetId: string;
  reasonCode: string;
  detail: string;
}): Promise<AdultReportItem> {
  return adultFetch<AdultReportItem>("/api/adult/reports", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getAdultPinStatus(): Promise<AdultPinStatus> {
  const raw = await adultFetch<{ hasPin?: boolean; unlocked?: boolean }>("/api/adult/me/pin/status");
  const hasPin = Boolean(raw?.hasPin);
  return { hasPin, unlocked: hasPin ? Boolean(raw?.unlocked) : true };
}

export async function setupAdultPin(pin: string): Promise<AdultPinStatus> {
  const raw = await adultFetch<{ hasPin?: boolean }>("/api/adult/me/pin/set", {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
  return { hasPin: raw?.hasPin ?? true, unlocked: true };
}

export async function verifyAdultPin(pin: string): Promise<AdultPinStatus> {
  const raw = await adultFetch<{ verified?: boolean }>("/api/adult/me/pin/verify", {
    method: "POST",
    body: JSON.stringify({ pin }),
  });
  return { hasPin: true, unlocked: Boolean(raw?.verified) };
}

export async function disableAdultPin(pin: string): Promise<AdultPinStatus> {
  await adultFetch<{ cleared?: boolean }>("/api/adult/me/pin", {
    method: "DELETE",
    body: JSON.stringify({ pin }),
  });
  return { hasPin: false, unlocked: true };
}

interface BackendHistoryEntry {
  videoId: string | number;
  slug: string;
  type: AdultVideoType;
  title: string;
  posterUrl?: string;
  thumbUrl?: string;
  positionSec?: number;
  progressSec?: number;
  durationSec?: number;
  lastWatchedAt?: string;
  watchedAt?: string;
}

export async function listAdultHistory(): Promise<AdultHistoryEntry[]> {
  const data = await adultFetch<BackendHistoryEntry[]>("/api/adult/me/history");
  if (!Array.isArray(data)) return [];
  return data.map((h) => {
    const poster = rewriteAdultProxyUrl(h.posterUrl);
    return {
      videoId: h.videoId,
      slug: h.slug,
      title: h.title,
      type: h.type || "MOVIE_18",
      posterUrl: poster,
      thumbUrl: rewriteAdultProxyUrl(h.thumbUrl) || poster,
      durationSec: Number(h.durationSec ?? 0),
      progressSec: Number(h.progressSec ?? h.positionSec ?? 0),
      watchedAt: h.watchedAt || h.lastWatchedAt || "",
    };
  });
}

export async function clearAdultHistory(): Promise<void> {
  await adultFetch<void>("/api/adult/me/history", { method: "DELETE" });
}

export async function listAdultSaved(): Promise<AdultVideoItem[]> {
  const data = await adultFetch<RawVideoRecord[]>("/api/adult/me/favorites");
  return Array.isArray(data) ? data.map(normalizeAdultVideoItem) : [];
}

export async function getAdultLeaderboard(
  period: "day" | "week" | "month" | "all" = "week",
): Promise<AdultLeaderboardEntry[]> {
  const data = await adultFetch<AdultLeaderboardEntry[]>(
    `/api/adult/leaderboard?period=${encodeURIComponent(period)}`,
  );
  return Array.isArray(data) ? data : [];
}

export async function getAdultChannel(handle: string): Promise<AdultChannelProfile> {
  return adultFetch<AdultChannelProfile>(`/api/adult/channels/${encodeURIComponent(handle)}`);
}

export async function toggleAdultChannelSubscribe(
  handle: string,
  subscribe?: boolean,
): Promise<{ creatorUserId: string; subscribed: boolean; subscriberCount: number }> {
  return adultFetch<{ creatorUserId: string; subscribed: boolean; subscriberCount: number }>(
    `/api/adult/channels/${encodeURIComponent(handle)}/subscribe`,
    {
      method: "POST",
      body: JSON.stringify(typeof subscribe === "boolean" ? { subscribe } : {}),
    },
  );
}

export async function getCreatorAnalytics(
  range: CreatorAnalyticsRange = "7d",
  q?: string,
): Promise<CreatorAnalyticsView> {
  const sp = new URLSearchParams();
  sp.set("range", range);
  if (q?.trim()) sp.set("q", q.trim());
  return adultFetch<CreatorAnalyticsView>(`/api/adult/me/analytics?${sp.toString()}`);
}

interface RawEarningsResponse extends Partial<AdultEarningsSummary> {
  ledgerBalance?: number;
}

function normalizeAdultEarnings(raw: RawEarningsResponse | null | undefined): AdultEarningsSummary {
  const payoutEntries = Array.isArray(raw?.payoutEntries)
    ? raw.payoutEntries
    : Array.isArray(raw?.entries)
      ? raw.entries
      : [];
  const entries = Array.isArray(raw?.entries) ? raw.entries : payoutEntries;
  const availableVnd = Number(raw?.availableVnd ?? raw?.ledgerBalance ?? 0);
  const pendingVnd = Number(raw?.pendingVnd ?? 0);
  const paidVnd = Number(raw?.paidVnd ?? 0);
  const minPayoutVnd = Number(raw?.minPayoutVnd ?? 50000);
  const supportedWallets =
    Array.isArray(raw?.supportedWallets) && raw.supportedWallets.length > 0
      ? raw.supportedWallets
      : ["MoMo", "ZaloPay", "VNPay", "Viettel Money", "ShopeePay"];
  const enabledEwallets = Array.isArray(raw?.enabledEwallets)
    ? raw.enabledEwallets
    : supportedWallets;
  const banks = Array.isArray(raw?.banks) ? raw.banks : [];
  const cryptoChannels = Array.isArray(raw?.cryptoChannels) ? raw.cryptoChannels : [];
  const cryptoVndRate = Number(raw?.cryptoVndRate ?? 25500) || 25500;

  return {
    availableVnd,
    pendingVnd,
    paidVnd,
    totalEarnedVnd: Number(raw?.totalEarnedVnd ?? availableVnd + pendingVnd + paidVnd),
    minPayoutVnd,
    totalViews: Number(raw?.totalViews ?? 0),
    rpmVnd: Number(raw?.rpmVnd ?? 0),
    payoutEligible:
      typeof raw?.payoutEligible === "boolean"
        ? raw.payoutEligible
        : availableVnd >= minPayoutVnd && availableVnd > 0,
    payoutEnabled: typeof raw?.payoutEnabled === "boolean" ? raw.payoutEnabled : true,
    payoutNotice: typeof raw?.payoutNotice === "string" ? raw.payoutNotice : "",
    supportedWallets,
    enabledEwallets,
    banks,
    cryptoChannels,
    cryptoVndRate,
    entries: entries as AdultLedgerEntry[],
    payoutEntries: payoutEntries as AdultLedgerEntry[],
  };
}

export async function getMyAdultEarnings(): Promise<AdultEarningsSummary> {
  const raw = await adultFetch<RawEarningsResponse>("/api/adult/me/earnings");
  return normalizeAdultEarnings(raw);
}

export async function requestAdultPayout(
  payload: AdultPayoutRequestPayload,
): Promise<AdultEarningsSummary> {
  const raw = await adultFetch<RawEarningsResponse>("/api/adult/me/earnings/payout", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return normalizeAdultEarnings(raw);
}

// ------------------------------------------------------------------ Phase 5 Adult Community & Watch Rooms

interface RawAdultCommunityPost extends Partial<AdultCommunityPost> {
  handle?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  rankTier?: string | null;
  rankColor?: string | null;
}

function normalizeAdultCommunityPost(raw: RawAdultCommunityPost): AdultCommunityPost {
  const authorHandle = (raw.authorHandle ?? raw.handle ?? "").trim() || null;
  const authorName =
    (raw.authorName ?? raw.displayName ?? "").trim() ||
    (authorHandle ? `@${authorHandle}` : "Thành viên");
  const avatarRaw = rewriteAdultProxyUrl(raw.authorAvatarUrl ?? raw.avatarUrl);
  const images = Array.isArray(raw.images)
    ? raw.images.map((img) => rewriteAdultProxyUrl(img)).filter(Boolean)
    : [];
  return {
    id: raw.id ?? "",
    userId: typeof raw.userId === "string" ? raw.userId : "",
    authorName,
    authorHandle,
    authorAvatarUrl: avatarRaw || null,
    nameTier: raw.nameTier ?? resolveRankTier(raw.rankTier, raw.rankColor),
    vipActive: Boolean(raw.vipActive),
    communityRole: typeof raw.communityRole === "string" ? raw.communityRole : null,
    title: raw.title ?? null,
    content: typeof raw.content === "string" ? raw.content : "",
    images,
    likeCount: Number(raw.likeCount ?? 0),
    liked: Boolean(raw.liked),
    commentCount: Number(raw.commentCount ?? 0),
    roomCode: raw.roomCode ?? null,
    status: typeof raw.status === "string" ? raw.status : "visible",
    canDelete: Boolean(raw.canDelete),
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
  };
}

function normalizeAdultCommunityComment(raw: AdultCommunityComment): AdultCommunityComment {
  return {
    id: raw.id,
    postId: raw.postId,
    parentId: raw.parentId ?? null,
    userId: raw.userId ?? "",
    handle: raw.handle ?? null,
    displayName: (raw.displayName ?? "").trim() || (raw.handle ? `@${raw.handle}` : "Thành viên"),
    avatarUrl: rewriteAdultProxyUrl(raw.avatarUrl) || null,
    vipActive: Boolean(raw.vipActive),
    communityRole: raw.communityRole ?? null,
    body: typeof raw.body === "string" ? raw.body : "",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    status: raw.status ?? "visible",
    canDelete: Boolean(raw.canDelete),
  };
}

export async function listAdultCommunityPosts(params?: {
  limit?: number;
  beforeId?: string | number | null;
}): Promise<AdultCommunityPost[]> {
  const sp = new URLSearchParams();
  if (params?.limit) sp.set("limit", String(params.limit));
  if (params?.beforeId !== undefined && params?.beforeId !== null && String(params.beforeId).trim()) {
    sp.set("beforeId", String(params.beforeId));
  }
  const qs = sp.toString() ? `?${sp.toString()}` : "";
  const data = await adultFetch<RawAdultCommunityPost[]>(`/api/adult/community/posts${qs}`);
  return Array.isArray(data) ? data.map(normalizeAdultCommunityPost) : [];
}

export async function uploadAdultCommunityImage(file: File): Promise<{
  url: string;
  key: string;
  mime: string;
  size: number;
}> {
  const fd = new FormData();
  fd.append("file", file, file.name);
  const res = await adultFetch<{ url: string; key: string; mime: string; size: number }>(
    "/api/adult/community/posts/media",
    {
      method: "POST",
      body: fd,
    },
  );
  return {
    ...res,
    url: rewriteAdultProxyUrl(res.url),
  };
}

export async function createAdultCommunityPost(payload: {
  title?: string;
  content?: string;
  roomCode?: string;
  images?: string[];
}): Promise<AdultCommunityPost> {
  const raw = await adultFetch<RawAdultCommunityPost>("/api/adult/community/posts", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return normalizeAdultCommunityPost(raw);
}

export async function deleteAdultCommunityPost(id: string | number): Promise<void> {
  await adultFetch<unknown>(`/api/adult/community/posts/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
  });
}

export async function listAdultCommunityComments(
  postId: string | number,
): Promise<AdultCommunityComment[]> {
  const data = await adultFetch<AdultCommunityComment[]>(
    `/api/adult/community/posts/${encodeURIComponent(String(postId))}/comments`,
  );
  return Array.isArray(data) ? data.map(normalizeAdultCommunityComment) : [];
}

export async function addAdultCommunityComment(
  postId: string | number,
  payload: { body: string; parentId?: string | number | null },
): Promise<AdultCommunityComment> {
  const raw = await adultFetch<AdultCommunityComment>(
    `/api/adult/community/posts/${encodeURIComponent(String(postId))}/comments`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
  return normalizeAdultCommunityComment(raw);
}

export async function deleteAdultCommunityComment(
  postId: string | number,
  commentId: string | number,
): Promise<{ deleted: boolean; id: number | string; commentCount?: number }> {
  return adultFetch<{ deleted: boolean; id: number | string; commentCount?: number }>(
    `/api/adult/community/posts/${encodeURIComponent(String(postId))}/comments/${encodeURIComponent(String(commentId))}`,
    {
      method: "DELETE",
    },
  );
}

export async function likeAdultCommunityPost(
  id: string | number,
): Promise<{ likeCount: number; liked: boolean }> {
  return adultFetch(`/api/adult/community/posts/${encodeURIComponent(String(id))}/like`, {
    method: "POST",
  });
}

export async function listAdultWatchRooms(): Promise<AdultRoomSnapshot[]> {
  const data = await adultFetch<AdultRoomSnapshot[]>("/api/adult/rooms");
  return Array.isArray(data) ? data : [];
}

export async function listAdultWatchRoomSummaries(): Promise<AdultRoomSummary[]> {
  const data = await adultFetch<AdultRoomSummary[]>("/api/adult/rooms/summaries");
  return Array.isArray(data) ? data : [];
}

export async function createAdultWatchRoom(payload: {
  videoId?: number | string;
  videoSlug?: string;
  title?: string;
  privacy?: AdultRoomPrivacy;
  maxMembers?: number;
  controlMode?: AdultRoomControlMode;
  voiceEnabled?: boolean;
}): Promise<AdultRoomSnapshot> {
  return adultFetch<AdultRoomSnapshot>("/api/adult/rooms", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function getAdultWatchRoomSnapshot(roomCode: string): Promise<AdultRoomSnapshot> {
  return adultFetch<AdultRoomSnapshot>(
    `/api/adult/rooms/${encodeURIComponent(roomCode)}/snapshot`,
  );
}

export async function closeAdultWatchRoom(roomCode: string): Promise<void> {
  await adultFetch<void>(`/api/adult/rooms/${encodeURIComponent(roomCode)}`, {
    method: "DELETE",
  });
}

export async function joinAdultWatchRoom(roomCode: string): Promise<AdultRoomSnapshot> {
  return adultFetch<AdultRoomSnapshot>(
    `/api/adult/rooms/${encodeURIComponent(roomCode)}/join`,
    {
      method: "POST",
      body: JSON.stringify({}),
    },
  );
}

export async function sendAdultRoomPlayback(
  roomCode: string,
  payload: {
    action: AdultRoomPlaybackAction;
    playing?: boolean;
    positionSec?: number;
    playbackRate?: number;
    videoId?: number | string;
    videoSlug?: string;
  },
): Promise<AdultRoomSnapshot> {
  return adultFetch<AdultRoomSnapshot>(
    `/api/adult/rooms/${encodeURIComponent(roomCode)}/playback`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function updateAdultRoomSettings(
  roomCode: string,
  payload: {
    controlMode?: AdultRoomControlMode;
    privacy?: AdultRoomPrivacy;
    isPublic?: boolean;
    voiceEnabled?: boolean;
    maxMembers?: number;
    title?: string;
  },
): Promise<AdultRoomSnapshot> {
  return adultFetch<AdultRoomSnapshot>(
    `/api/adult/rooms/${encodeURIComponent(roomCode)}/settings`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function switchAdultRoomVideo(
  roomCode: string,
  payload: { videoId?: number | string; videoSlug?: string },
): Promise<AdultRoomSnapshot> {
  return adultFetch<AdultRoomSnapshot>(
    `/api/adult/rooms/${encodeURIComponent(roomCode)}/video`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function listAdultRoomChat(roomCode: string): Promise<AdultRoomMessageRecord[]> {
  const data = await adultFetch<AdultRoomMessageRecord[]>(
    `/api/adult/rooms/${encodeURIComponent(roomCode)}/chat`,
  );
  return Array.isArray(data) ? data : [];
}

export async function sendAdultRoomChat(
  roomCode: string,
  body: string,
): Promise<AdultRoomMessageRecord> {
  return adultFetch<AdultRoomMessageRecord>(
    `/api/adult/rooms/${encodeURIComponent(roomCode)}/chat`,
    {
      method: "POST",
      body: JSON.stringify({ body }),
    },
  );
}

export async function getAdultRoomIceConfig(roomCode: string): Promise<{
  iceServers: RTCIceServer[];
  audioOnly: boolean;
  videoAllowed: boolean;
}> {
  return adultFetch<{
    iceServers: RTCIceServer[];
    audioOnly: boolean;
    videoAllowed: boolean;
  }>(`/api/adult/rooms/${encodeURIComponent(roomCode)}/ice-config`);
}

export async function sendAdultRoomVoiceSignal(
  roomCode: string,
  payload: {
    targetUserId?: string;
    type: "offer" | "answer" | "ice" | "ice_batch";
    mediaKind?: "audio";
    payload: unknown;
  },
): Promise<void> {
  await adultFetch<void>(`/api/adult/rooms/${encodeURIComponent(roomCode)}/voice-signal`, {
    method: "POST",
    body: JSON.stringify({ ...payload, mediaKind: "audio" }),
  });
}

export async function inviteToAdultRoom(
  roomCode: string,
  payload:
    | string
    | { targetUserId?: string; targetHandle?: string; channel?: string; postToCommunity?: boolean },
): Promise<{ invited: boolean; roomCode: string; channel: string; targetUserId?: string | null }> {
  const body = typeof payload === "string" ? { targetUserId: payload } : payload;
  return adultFetch<{
    invited: boolean;
    roomCode: string;
    channel: string;
    targetUserId?: string | null;
  }>(`/api/adult/rooms/${encodeURIComponent(roomCode)}/invite`, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export async function leaveAdultWatchRoom(roomCode: string): Promise<void> {
  await adultFetch<void>(`/api/adult/rooms/${encodeURIComponent(roomCode)}/leave`, {
    method: "POST",
    keepalive: true,
  });
}
