import { PUBLIC_TV_PROVIDER } from "@/lib/provider-alias";
import type { ApiResponse, MovieDetail, ProviderCode, TvChannel } from "@/lib/types";

/** Chuyen doi kenh truyen hinh da che URL thanh MovieDetail de dung trong Phong xem chung. */
export function tvChannelToMovieDetail(ch: TvChannel): MovieDetail {
  return {
    id: `tv:${ch.id}`,
    slug: ch.id,
    name: ch.name,
    originName: ch.group ?? "Truyền hình trực tiếp",
    posterUrl: ch.logo,
    thumbUrl: ch.logo,
    year: null,
    type: "tv",
    status: "ongoing",
    episodeCurrent: "Trực tiếp",
    quality: "LIVE",
    lang: "Việt Nam",
    categories: ch.group ? [{ id: null, name: ch.group, slug: "truyen-hinh" }] : [],
    countries: [{ id: null, name: "Việt Nam", slug: "viet-nam" }],
    tmdb: null,
    imdb: null,
    modifiedAt: null,
    provider: PUBLIC_TV_PROVIDER,
    content: ch.group
      ? `Kênh truyền hình trực tiếp thuộc nhóm ${ch.group}.`
      : "Kênh truyền hình trực tiếp.",
    episodeTotal: "1",
    time: "Trực tiếp",
    actors: [],
    directors: [],
    trailerUrl: null,
    servers: [
      {
        serverName: "Truyền hình trực tiếp",
        episodes: [
          {
            name: ch.name,
            slug: ch.id,
            filename: null,
            linkEmbed: null,
            linkM3u8: ch.url,
            subtitles: [],
          },
        ],
      },
    ],
  };
}

/** Che do dieu khien phat trong phong xem chung. */
export type RoomControlMode = "host_only" | "everyone";

/** Huy hieu vai tro cua thanh vien trong phong xem chung. */
type RoomBadge = "mod" | "vip";

/** Thanh vien dang tham gia phong xem chung. */
export interface RoomMember {
  memberId: string;
  name: string;
  color: string;
  host: boolean;
  online: boolean;
  muted?: boolean;
  voiceMuted?: boolean;
  voiceActive?: boolean;
  voiceBanExpiresAt?: string | null;
  badge?: RoomBadge | null;
  avatarUrl?: string | null;
  userId?: string | null;
  handle?: string | null;
}

/** Tin nhan tro chuyen trong phong xem chung. */
export interface RoomChatMessage {
  id: string;
  memberId: string;
  name: string;
  color: string;
  host: boolean;
  text: string;
  createdAtMs: number;
  badge?: RoomBadge | null;
  avatarUrl?: string | null;
  gifUrl?: string | null;
  stickerId?: string | null;
  userId?: string | null;
  handle?: string | null;
}

/** Su kien Danmaku bay ngang man hinh tu kenh SSE phong hoac cong khai. */
export interface RoomDanmakuEvent {
  id: string;
  scope?: string;
  roomId?: string | null;
  provider?: string | null;
  slug?: string | null;
  text: string;
  color?: string | null;
  senderName?: string | null;
  senderBadge?: string | null;
  createdAtMs: number;
}

/** Thong tin cong khai cua phong (dung cho SSR va man hinh truoc khi vao phong). */
export interface RoomPublicInfo {
  roomId: string;
  hasPassword: boolean;
  movieSlug: string;
  provider: ProviderCode;
  movieName: string;
  posterUrl: string | null;
  serverIndex: number;
  episodeIndex: number;
  episodeName: string | null;
  controlMode: RoomControlMode;
  memberCount: number;
  maxMembers?: number;
  createdAtMs: number;
  isPublic?: boolean;
  owner?: boolean;
  unlimitedMembers?: boolean;
  ownerName?: string | null;
  voiceCapable?: boolean;
  voiceEnabled?: boolean;
}

/** Hanh dong dong bo phat trong phong xem chung. */
export type RoomPlaybackAction = "play" | "pause" | "seek" | "rate" | "anchor";

/** Trang thai day du cua phong tai thoi diem chup. */
export interface RoomSnapshot {
  roomId: string;
  hasPassword: boolean;
  movieSlug: string;
  provider: ProviderCode;
  movieName: string;
  posterUrl: string | null;
  serverIndex: number;
  episodeIndex: number;
  episodeName: string | null;
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  stateUpdatedAtMs: number;
  stateVersion?: number;
  controlMode: RoomControlMode;
  hostMemberId: string;
  maxMembers?: number;
  members: RoomMember[];
  messages: RoomChatMessage[];
  serverNowMs: number;
  hostBgUrl?: string | null;
  isPublic?: boolean;
  owner?: boolean;
  unlimitedMembers?: boolean;
  voiceCapable?: boolean;
  voiceEnabled?: boolean;
  maxVoiceSpeakers?: number;
}

/** Ket qua tra ve khi tao phong hoac tham gia phong thanh cong. */
interface RoomJoinResult {
  room: RoomSnapshot;
  memberId: string;
  host: boolean;
  token: string;
}

/** Su kien dong bo phat/tam dung/tua/toc do/neo khung hinh tu SSE. */
export interface RoomPlaybackEvent {
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  stateUpdatedAtMs: number;
  stateVersion?: number;
  serverNowMs?: number;
  actorId: string;
  actorName: string;
  action: RoomPlaybackAction;
}

/** Su kien heartbeat SSE mang trang thai phat thuc te de hieu chinh sai lech thoi gian. */
export interface RoomPingEvent {
  serverNowMs: number;
  playing?: boolean;
  positionSec?: number;
  playbackRate?: number;
  stateUpdatedAtMs?: number;
  stateVersion?: number;
  serverIndex?: number;
  episodeIndex?: number;
}

/** Lenh dong bo phat dua xuong VideoPlayer trong phong xem chung. */
export interface SyncCommand {
  id: number;
  action: RoomPlaybackAction;
  time: number;
  playbackRate?: number;
  playing?: boolean;
  positionSec?: number;
  stateUpdatedAtMs?: number;
  stateVersion?: number;
  clockOffsetMs?: number;
  fromHeartbeat?: boolean;
}

/** Su kien doi server hoac chuyen tap tu SSE. */
export interface RoomEpisodeEvent {
  serverIndex: number;
  episodeIndex: number;
  episodeName: string | null;
  playing: boolean;
  positionSec: number;
  playbackRate?: number;
  stateUpdatedAtMs: number;
  stateVersion?: number;
  serverNowMs?: number;
  actorId: string;
  actorName: string;
}

/** Su kien doi phim moi trong phong tu SSE. */
export interface RoomMovieEvent {
  movieSlug: string;
  provider: ProviderCode;
  movieName: string;
  posterUrl: string | null;
  serverIndex: number;
  episodeIndex: number;
  episodeName: string | null;
  playing: boolean;
  positionSec: number;
  playbackRate?: number;
  stateUpdatedAtMs: number;
  stateVersion?: number;
  serverNowMs?: number;
  actorId: string;
  actorName: string;
}

/** Su kien cap nhat thanh vien / chu phong tu SSE. */
export interface RoomMembersEvent {
  hostMemberId: string;
  members: RoomMember[];
}

/** Su kien cap nhat cai dat phong tu SSE. */
export interface RoomSettingsEvent {
  controlMode: RoomControlMode;
  hasPassword: boolean;
  isPublic?: boolean;
  voiceEnabled?: boolean;
}

/** Su kien quan tri vien xoa mot tin nhan chat trong phong. */
export interface RoomChatDeletedEvent {
  messageId?: string;
}

/** Su kien chu phong/Mod/admin tat/mo quyen chat cua mot thanh vien. */
export interface RoomMemberMutedEvent {
  memberId: string;
  muted: boolean;
  actorRole?: "owner" | "mod" | "admin";
}

/** Su kien chu phong/Mod/admin cam/mo mic cua mot thanh vien (doc lap voi chat). */
export interface RoomMemberVoiceMutedEvent {
  memberId: string;
  voiceMuted: boolean;
  voiceActive?: boolean;
  actorRole?: "owner" | "mod" | "admin";
}

/** Su kien thanh vien bat hoac tat mic trong phong xem chung. */
export interface RoomVoiceStateEvent {
  memberId: string;
  voiceActive: boolean;
}

/** Loai tin hieu WebRTC ho tro cho thoai phong xem chung (co gop ice_batch giam tai). */
export type RoomVoiceSignalType = "offer" | "answer" | "ice" | "ice_batch";

/** Su kien tin hieu WebRTC (offer/answer/ice/ice_batch) chuyen tiep qua SSE. */
export interface RoomVoiceSignalEvent {
  fromMemberId: string;
  targetMemberId: string;
  type: RoomVoiceSignalType;
  payload: unknown;
}

/** Su kien dong bo lenh khoa/mo khoa mic co thoi han tu Admin. */
export interface RoomUserVoiceBanEvent {
  memberId: string;
  voiceBanExpiresAt?: string | null;
  voiceBanReason?: string | null;
  voiceActive?: boolean;
}

/** Su kien chu phong/Mod/admin moi/kick thanh vien khoi phong. */
export interface RoomMemberKickedEvent {
  memberId: string;
  reason?: string | null;
  actorRole?: "owner" | "mod" | "admin";
}

/** Su kien quan tri vien gui thong bao noi bat vao phong. */
export interface RoomAdminNoticeEvent {
  message: string;
  atMs?: number;
}

/** Su kien quan tri vien dong phong xem chung. */
export interface RoomClosedEvent {
  reason?: string | null;
}

/** Du lieu phien cua thanh vien duoc luu trong sessionStorage. */
export interface RoomSessionData {
  token: string;
  memberId: string;
  host: boolean;
  name?: string;
}

interface CreateWatchRoomPayload {
  movieSlug: string;
  provider: ProviderCode;
  movieName: string;
  posterUrl?: string | null;
  serverIndex?: number;
  episodeIndex?: number;
  episodeName?: string | null;
  controlMode?: RoomControlMode;
  password?: string | null;
  hostName?: string;
  hostColor?: string;
  isPublic?: boolean;
  voiceEnabled?: boolean;
}

interface JoinWatchRoomPayload {
  name?: string;
  color?: string;
  password?: string | null;
}

interface RoomPlaybackPayload {
  action: RoomPlaybackAction;
  positionSec: number;
  playbackRate?: number;
}

interface RoomEpisodePayload {
  serverIndex: number;
  episodeIndex: number;
  episodeName?: string | null;
}

interface RoomMoviePayload {
  movieSlug: string;
  provider: ProviderCode;
  movieName: string;
  posterUrl?: string | null;
  serverIndex?: number;
  episodeIndex?: number;
  episodeName?: string | null;
}

interface RoomSettingsPayload {
  controlMode?: RoomControlMode;
  password?: string | null;
  clearPassword?: boolean;
  isPublic?: boolean;
  voiceEnabled?: boolean;
}

/** Loi tra ve tu API phong xem chung kem ma trang thai va ma loi on dinh. */
export class RoomApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "RoomApiError";
  }

  get isNotFound() {
    return this.status === 404;
  }
}

/**
 * Tinh vi tri phat hien tai (tinh bang giay, >= 0) dua tren trang thai phong va
 * do lech dong ho giua may chu va trinh duyet (`serverNowMs - Date.now()`).
 */
export function computeLivePosition(
  state: {
    playing: boolean;
    positionSec: number;
    playbackRate: number;
    stateUpdatedAtMs: number;
  },
  clockOffsetMs = 0,
): number {
  const basePos = Number.isFinite(state.positionSec) ? Math.max(0, state.positionSec) : 0;
  if (!state.playing) {
    return basePos;
  }

  const rate =
    Number.isFinite(state.playbackRate) && state.playbackRate > 0 ? state.playbackRate : 1;
  const offset = Number.isFinite(clockOffsetMs) ? clockOffsetMs : 0;
  const elapsedSec =
    Number.isFinite(state.stateUpdatedAtMs) && state.stateUpdatedAtMs > 0
      ? Math.max(0, (Date.now() + offset - state.stateUpdatedAtMs) / 1000)
      : 0;

  return Math.max(0, basePos + elapsedSec * rate);
}

interface SyncCorrectionResult {
  seekToSec: number | null;
  playbackRate: number;
}

/**
 * Tinh buoc hieu chinh dong bo video theo trang thai chuan cua phong:
 * - Tam dung: chi tua lai neu lech > 0.25s.
 * - Dang phat: lech > 1.5s nhay vi tri ngay; lech 0.25s..1.5s thay doi toc do 1.06x / 0.94x de bat kip muot.
 */
export function computeSyncCorrection(
  currentTimeSec: number,
  targetTimeSec: number,
  targetPlaying: boolean,
  targetRate: number,
): SyncCorrectionResult {
  const safeCurrent = Number.isFinite(currentTimeSec) ? Math.max(0, currentTimeSec) : 0;
  const safeTarget = Number.isFinite(targetTimeSec) ? Math.max(0, targetTimeSec) : 0;
  const baseRate =
    Number.isFinite(targetRate) && targetRate > 0 ? Math.min(2, Math.max(0.25, targetRate)) : 1;
  const diff = safeTarget - safeCurrent;
  const absDiff = Math.abs(diff);

  if (!targetPlaying) {
    return {
      seekToSec: absDiff > 0.25 ? safeTarget : null,
      playbackRate: baseRate,
    };
  }

  if (absDiff > 1.5) {
    return {
      seekToSec: safeTarget,
      playbackRate: baseRate,
    };
  }

  if (absDiff > 0.25) {
    const catchupRate = Number((baseRate * (diff > 0 ? 1.06 : 0.94)).toFixed(3));
    return {
      seekToSec: null,
      playbackRate: Math.min(2.1, Math.max(0.25, catchupRate)),
    };
  }

  return {
    seekToSec: null,
    playbackRate: baseRate,
  };
}

/** Khoa luu phien thanh vien theo ma phong trong sessionStorage. */
function roomTokenStorageKey(roomId: string): string {
  return `rapphim:watch-room:${roomId}`;
}

/** Doc phien tham gia phong tu sessionStorage (an toan khi chay SSR hoac bi chan luu tru). */
export function readRoomSession(roomId: string): RoomSessionData | null {
  if (typeof window === "undefined" || !roomId) return null;
  try {
    const raw = window.sessionStorage.getItem(roomTokenStorageKey(roomId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RoomSessionData> | null;
    if (
      !parsed ||
      typeof parsed.token !== "string" ||
      parsed.token.length === 0 ||
      typeof parsed.memberId !== "string" ||
      typeof parsed.host !== "boolean"
    ) {
      return null;
    }
    return {
      token: parsed.token,
      memberId: parsed.memberId,
      host: parsed.host,
      ...(typeof parsed.name === "string" ? { name: parsed.name } : {}),
    };
  } catch {
    return null;
  }
}

/** Luu phien tham gia phong vao sessionStorage. */
export function writeRoomSession(roomId: string, data: RoomSessionData): void {
  if (typeof window === "undefined" || !roomId) return;
  try {
    window.sessionStorage.setItem(roomTokenStorageKey(roomId), JSON.stringify(data));
  } catch {
    // Bo qua khi trinh duyet chan luu tru (che do rieng tu hoac day bo nho).
  }
}

/** Xoa phien tham gia phong khoi sessionStorage. */
export function clearRoomSession(roomId: string): void {
  if (typeof window === "undefined" || !roomId) return;
  try {
    window.sessionStorage.removeItem(roomTokenStorageKey(roomId));
  } catch {
    // Bo qua loi luu tru tren trinh duyet bi han che.
  }
}

async function parseRoomResponse<T>(response: Response): Promise<T> {
  const raw = await response.json().catch(() => null);
  const body = raw as
    | (ApiResponse<T> & { code?: string })
    | { success?: boolean; code?: string; message?: string }
    | null;

  if (!response.ok || body?.success === false) {
    const code =
      body && "code" in body && typeof body.code === "string" && body.code
        ? body.code
        : "UNKNOWN_ERROR";
    const message =
      body && "message" in body && typeof body.message === "string" && body.message
        ? body.message
        : `Yêu cầu phòng xem chung thất bại (HTTP ${response.status}).`;
    throw new RoomApiError(response.status, code, message);
  }

  return (body as ApiResponse<T> | null)?.data as T;
}

async function requestRoom<T>(url: string, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...init.headers,
      },
    });
  } catch {
    throw new RoomApiError(
      503,
      "BACKEND_UNREACHABLE",
      "Không kết nối được tới máy chủ phòng xem chung.",
    );
  }

  return parseRoomResponse<T>(response);
}

function roomActionUrl(roomId: string, action: string): string {
  return `/api/rooms/${encodeURIComponent(roomId)}/${action}`;
}

/** Liet ke cac phong xem chung cong khai va phong do chinh ban tao tren /xem-chung. */
export async function listLobbyRooms(): Promise<RoomPublicInfo[]> {
  const data = await requestRoom<RoomPublicInfo[]>("/api/rooms", { method: "GET" });
  return Array.isArray(data) ? data : [];
}

/** Dong va xoa phong xem chung (Chu phong hoac Mod). */
export async function deleteWatchRoom(roomId: string): Promise<void> {
  await requestRoom<unknown>(`/api/rooms/${encodeURIComponent(roomId)}`, {
    method: "DELETE",
  });
}

/** Tao phong xem chung moi va tra ve thong tin phien cho chu phong. */
export function createWatchRoom(payload: CreateWatchRoomPayload): Promise<RoomJoinResult> {
  return requestRoom<RoomJoinResult>("/api/rooms", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** Lay thong tin cong khai cua phong qua proxy cung goc. */
export function fetchWatchRoomInfo(roomId: string): Promise<RoomPublicInfo> {
  return requestRoom<RoomPublicInfo>(`/api/rooms/${encodeURIComponent(roomId)}`, {
    method: "GET",
  });
}

/** Tham gia phong xem chung bang ten hien thi va mat khau (neu co). */
export function joinWatchRoom(
  roomId: string,
  payload: JoinWatchRoomPayload = {},
): Promise<RoomJoinResult> {
  return requestRoom<RoomJoinResult>(roomActionUrl(roomId, "join"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** Gui lenh dong bo trang thai phat/tam dung/tua trong phong. */
export function sendRoomPlayback(
  roomId: string,
  token: string,
  payload: RoomPlaybackPayload,
): Promise<RoomSnapshot> {
  return requestRoom<RoomSnapshot>(roomActionUrl(roomId, "playback"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-room-token": token,
    },
    body: JSON.stringify(payload),
  });
}

/** Doc anh chup trang thai phong (fallback khi SSE tre hoac vua ket noi lai). */
export function fetchWatchRoomSnapshot(roomId: string, token: string): Promise<RoomSnapshot> {
  return requestRoom<RoomSnapshot>(roomActionUrl(roomId, "snapshot"), {
    method: "GET",
    headers: {
      "x-room-token": token,
    },
  });
}

/** Gui lenh doi server hoac chuyen tap phim cho ca phong. */
export function sendRoomEpisode(
  roomId: string,
  token: string,
  payload: RoomEpisodePayload,
): Promise<RoomSnapshot> {
  return requestRoom<RoomSnapshot>(roomActionUrl(roomId, "episode"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-room-token": token,
    },
    body: JSON.stringify(payload),
  });
}

/** Gui lenh doi phim moi cho ca phong xem chung. */
export function sendRoomMovie(
  roomId: string,
  token: string,
  payload: RoomMoviePayload,
): Promise<RoomSnapshot> {
  return requestRoom<RoomSnapshot>(roomActionUrl(roomId, "movie"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-room-token": token,
    },
    body: JSON.stringify(payload),
  });
}

/** Cap nhat quyen dieu khien hoac mat khau phong (chi chu phong). */
export function sendRoomSettings(
  roomId: string,
  token: string,
  payload: RoomSettingsPayload,
): Promise<RoomSnapshot> {
  return requestRoom<RoomSnapshot>(roomActionUrl(roomId, "settings"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-room-token": token,
    },
    body: JSON.stringify(payload),
  });
}

export interface RoomChatPayload {
  text?: string;
  gifUrl?: string | null;
  stickerId?: string | null;
}

/** Chuyen duong dan media backend (/api/v1/rooms/... hoac /api/v1/community/...) sang proxy cung goc. */
export function resolveRoomGifDisplayUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/api/v1/rooms/")) {
    return trimmed.replace(/^\/api\/v1\/rooms\//, "/api/rooms/");
  }
  if (trimmed.startsWith("/api/v1/community/")) {
    return trimmed.replace(/^\/api\/v1\/community\//, "/api/community/");
  }
  if (trimmed.startsWith("/api/rooms/") || trimmed.startsWith("/api/community/")) {
    return trimmed;
  }
  return null;
}

/** Gui tin nhan tro chuyen (van ban, nhan dan hoac GIF Mod) trong phong xem chung. */
export function sendRoomChat(
  roomId: string,
  token: string,
  payload: string | RoomChatPayload,
): Promise<RoomChatMessage | null> {
  const body =
    typeof payload === "string"
      ? { text: payload }
      : {
          text: payload.text ?? "",
          ...(payload.gifUrl ? { gifUrl: payload.gifUrl } : {}),
          ...(payload.stickerId ? { stickerId: payload.stickerId } : {}),
        };
  return requestRoom<RoomChatMessage | null>(roomActionUrl(roomId, "chat"), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-room-token": token,
    },
    body: JSON.stringify(body),
  });
}

/** Tai len anh GIF chat trong phong xem chung (chi tai khoan Mod). */
export async function uploadRoomChatGif(
  roomId: string,
  token: string,
  file: File,
): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);

  let response: Response;
  try {
    response = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/chat/gif`, {
      method: "POST",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "x-room-token": token,
      },
      body: formData,
    });
  } catch {
    throw new RoomApiError(
      503,
      "BACKEND_UNREACHABLE",
      "Không kết nối được tới máy chủ tải GIF phòng xem chung.",
    );
  }

  const data = await parseRoomResponse<{ url?: string }>(response);
  const url = typeof data?.url === "string" ? data.url.trim() : "";
  if (!url) {
    throw new RoomApiError(500, "INVALID_GIF_RESPONSE", "Máy chủ không trả về đường dẫn ảnh GIF.");
  }
  return url;
}

/** Phat Danmaku trong phong xem chung (chi Mod, pham vi goi gon trong phong nay). */
export function sendRoomDanmaku(
  roomId: string,
  payload: { text: string; color?: string },
): Promise<RoomDanmakuEvent> {
  return requestRoom<RoomDanmakuEvent>(roomActionUrl(roomId, "danmaku"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

/** Roi phong xem chung va giai phong ket noi thanh vien tren may chu. */
export async function leaveWatchRoom(
  roomId: string,
  token: string,
  options?: { keepalive?: boolean },
): Promise<void> {
  await requestRoom<unknown>(roomActionUrl(roomId, "leave"), {
    method: "POST",
    headers: { "x-room-token": token },
    ...(options?.keepalive ? { keepalive: true } : {}),
  });
}

/** Chu phong hoac Mod bat/tat quyen chat cua mot thanh vien trong phong. */
export function muteWatchRoomMember(
  roomId: string,
  token: string,
  payload: { memberId: string; muted: boolean },
): Promise<RoomMember> {
  return requestRoom<RoomMember>(roomActionUrl(roomId, "mute"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-room-token": token },
    body: JSON.stringify(payload),
  });
}

/** Chu phong hoac Mod cam/mo mic cua mot thanh vien (tach biet voi chat). */
export function voiceMuteWatchRoomMember(
  roomId: string,
  token: string,
  payload: { memberId: string; muted: boolean },
): Promise<RoomMember> {
  return requestRoom<RoomMember>(roomActionUrl(roomId, "voice-mute"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-room-token": token },
    body: JSON.stringify(payload),
  });
}

/** Thanh vien bat hoac tat mic trong phong xem chung (chi phong VIP/Mod). */
export function updateWatchRoomVoiceState(
  roomId: string,
  token: string,
  active: boolean,
): Promise<RoomMember> {
  return requestRoom<RoomMember>(roomActionUrl(roomId, "voice-state"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-room-token": token },
    body: JSON.stringify({ active }),
  });
}

/** Chuyen tiep tin hieu WebRTC (offer/answer/ice/ice_batch) cho thanh vien muc tieu. */
export function sendWatchRoomVoiceSignal(
  roomId: string,
  token: string,
  payload: { targetMemberId: string; type: RoomVoiceSignalType; payload: unknown },
): Promise<{ sent: boolean; queued?: boolean }> {
  return requestRoom<{ sent: boolean; queued?: boolean }>(roomActionUrl(roomId, "voice-signal"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-room-token": token },
    body: JSON.stringify(payload),
  });
}

/** Lay cau hinh STUN/TURN cho WebRTC voice Xem chung (co gioi han timeout 5s tranh treo ket noi). */
export async function fetchWatchRoomIceConfig(): Promise<RTCIceServer[]> {
  const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timeoutId =
    controller && typeof window !== "undefined"
      ? window.setTimeout(() => controller.abort(), 5000)
      : null;
  try {
    const res = await fetch("/api/rooms/ice-config", {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: controller?.signal,
    });
    if (!res.ok) return [];
    const json = (await res.json().catch(() => null)) as {
      data?: { iceServers?: RTCIceServer[] };
    } | null;
    return Array.isArray(json?.data?.iceServers) ? json.data.iceServers : [];
  } catch {
    return [];
  } finally {
    if (timeoutId !== null && typeof window !== "undefined") {
      window.clearTimeout(timeoutId);
    }
  }
}

/** Chu phong hoac Mod moi mot thanh vien ra khoi phong. */
export function kickWatchRoomMember(
  roomId: string,
  token: string,
  payload: { memberId: string; reason?: string },
): Promise<{ kicked: boolean }> {
  return requestRoom<{ kicked: boolean }>(roomActionUrl(roomId, "kick"), {
    method: "POST",
    headers: { "content-type": "application/json", "x-room-token": token },
    body: JSON.stringify(payload),
  });
}

/**
 * Lay thong tin cong khai cua phong phia server cho trang SSR /xem-chung/[roomId].
 * Tra ve null khi phong khong ton tai (404), nem RoomApiError khi backend loi.
 */
export async function fetchRoomPublicInfoServer(
  roomId: string,
  viewerToken?: string | null,
): Promise<RoomPublicInfo | null> {
  if (typeof window !== "undefined") {
    throw new Error("fetchRoomPublicInfoServer chi duoc goi tren server.");
  }

  const base =
    process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8080";
  const target = `${base}/api/v1/rooms/${encodeURIComponent(roomId)}`;

  let response: Response;
  try {
    response = await fetch(target, {
      method: "GET",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        ...(viewerToken ? { "x-viewer-token": viewerToken } : {}),
      },
    });
  } catch {
    throw new RoomApiError(
      503,
      "BACKEND_UNREACHABLE",
      "Không kết nối được tới máy chủ phòng xem chung.",
    );
  }

  if (response.status === 404) {
    return null;
  }

  return parseRoomResponse<RoomPublicInfo>(response);
}
