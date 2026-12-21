import type { RoomPlaybackAction, RoomSnapshot, SyncCommand } from "./room";

export interface RoomStateAcceptanceInput {
  incomingVersion?: number | null;
  currentVersion?: number | null;
  incomingUpdatedAtMs?: number | null;
  currentUpdatedAtMs?: number | null;
}

export interface HeartbeatAcceptanceInput extends RoomStateAcceptanceInput {
  canControlPlayback: boolean;
  lastSentVersion?: number | null;
}

export interface ServerPlaybackMismatchInput {
  action: RoomPlaybackAction;
  expectedPlaying: boolean;
  sentPositionSec: number;
  sentPlaybackRate?: number;
  serverSnapshot: RoomSnapshot;
  previousVersion?: number | null;
}

export interface HostAnchorCheckInput {
  canControlPlayback: boolean;
  isRoomHost?: boolean;
  hasSyncAction: boolean;
  live: boolean;
  adBreakActive: boolean;
  isScrubbing: boolean;
  paused: boolean;
  ended: boolean;
  readyState: number;
  wasBuffering: boolean;
  currentTimeSec: number;
  roomState: {
    playing: boolean;
    positionSec: number;
    playbackRate: number;
    stateUpdatedAtMs: number;
    clockOffsetMs: number;
  } | null;
  nowMs: number;
  lastAnchorAtMs: number;
  remoteSyncUntilMs: number;
  minDriftSec?: number;
  cooldownMs?: number;
}

export interface ClockOffsetState {
  offsetMs: number;
  bestRttMs: number;
  hasRttSample: boolean;
  hasAnySample: boolean;
}

export interface SelfEchoCheckInput {
  actorId?: string | null;
  selfMemberId?: string | null;
  incomingVersion?: number | null;
  lastSentVersion?: number | null;
}

export interface RoomSyncBridge {
  getLatestVersion: () => number;
  getLatestUpdatedAtMs: () => number;
  getLatestSnapshot: () => RoomSnapshot | null;
  noteServerState: (
    version?: number | null,
    updatedAtMs?: number | null,
    snapshot?: RoomSnapshot | null,
  ) => void;
  noteSentVersion: (version?: number | null) => void;
  getLastSentVersion: () => number;
  reconcileFromServer: (snapshot: RoomSnapshot) => void;
}

const syncBridgeRegistry = new WeakMap<object, RoomSyncBridge>();
const clockStateRegistry = new WeakMap<object, ClockOffsetState>();

const VOLATILE_TOKEN_PARAMS = new Set(["token", "sig", "signature", "exp", "expires"]);
const CLOCK_JUMP_THRESHOLD_MS = 5000;
const MAX_ACCEPTED_RTT_MS = 4000;

function isValidVersion(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isValidTimestamp(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Dang ky cau noi dong bo giua useWatchRoomEvents va useWatchRoomActions qua ref dung chung.
 */
export function registerRoomSyncBridge(key: object, bridge: RoomSyncBridge): void {
  syncBridgeRegistry.set(key, bridge);
}

/** Huy dang ky cau noi dong bo khi hook unmount. */
export function unregisterRoomSyncBridge(key: object, bridge: RoomSyncBridge): void {
  if (syncBridgeRegistry.get(key) === bridge) {
    syncBridgeRegistry.delete(key);
  }
}

/** Lay cau noi dong bo hien hanh theo ref dung chung. */
export function getRoomSyncBridge(key: object | null | undefined): RoomSyncBridge | null {
  if (!key) return null;
  return syncBridgeRegistry.get(key) ?? null;
}

/** Tao trang thai khoi tao cho bo uoc luong do lech dong ho client/server. */
export function createClockOffsetState(): ClockOffsetState {
  return {
    offsetMs: 0,
    bestRttMs: Number.POSITIVE_INFINITY,
    hasRttSample: false,
    hasAnySample: false,
  };
}

/**
 * Cap nhat do lech dong ho bang mau co do RTT (POST/fetch round-trip).
 * Uu tien mau RTT thap va tron nhe EWMA khi RTT cao hon de tranh nhay offset.
 */
export function applyRttClockSample(
  state: ClockOffsetState,
  serverNowMs: number,
  sentAtMs: number,
  receivedAtMs: number,
): ClockOffsetState {
  if (
    !Number.isFinite(serverNowMs) ||
    !Number.isFinite(sentAtMs) ||
    !Number.isFinite(receivedAtMs)
  ) {
    return state;
  }
  const rttMs = Math.max(0, receivedAtMs - sentAtMs);
  const sampleOffset = serverNowMs - (sentAtMs + rttMs / 2);

  if (!state.hasRttSample) {
    return {
      offsetMs: sampleOffset,
      bestRttMs: rttMs,
      hasRttSample: true,
      hasAnySample: true,
    };
  }

  const clockJumped = Math.abs(sampleOffset - state.offsetMs) > CLOCK_JUMP_THRESHOLD_MS;
  if (rttMs > MAX_ACCEPTED_RTT_MS && !clockJumped) {
    return state;
  }
  if (rttMs <= state.bestRttMs || clockJumped) {
    return {
      offsetMs: sampleOffset,
      bestRttMs: rttMs,
      hasRttSample: true,
      hasAnySample: true,
    };
  }

  const alpha = Math.max(0.05, Math.min(0.25, (state.bestRttMs / Math.max(rttMs, 1)) * 0.25));
  return {
    offsetMs: state.offsetMs + (sampleOffset - state.offsetMs) * alpha,
    bestRttMs: state.bestRttMs,
    hasRttSample: true,
    hasAnySample: true,
  };
}

/**
 * Cap nhat do lech dong ho tu goi 1 chieu (SSE) ma khong ghi de uoc luong da bu RTT.
 */
export function applyOneWayClockSample(
  state: ClockOffsetState,
  serverNowMs: number,
  receivedAtMs: number,
): ClockOffsetState {
  if (!Number.isFinite(serverNowMs) || !Number.isFinite(receivedAtMs)) {
    return state;
  }
  const sampleOffset = serverNowMs - receivedAtMs;
  if (!state.hasAnySample) {
    return {
      ...state,
      offsetMs: sampleOffset,
      hasAnySample: true,
    };
  }
  if (state.hasRttSample) {
    return state;
  }
  if (Math.abs(sampleOffset - state.offsetMs) > CLOCK_JUMP_THRESHOLD_MS) {
    return {
      ...state,
      offsetMs: sampleOffset,
      hasAnySample: true,
    };
  }
  return {
    ...state,
    offsetMs: state.offsetMs + (sampleOffset - state.offsetMs) * 0.15,
    hasAnySample: true,
  };
}

/** Cap nhat clockOffsetRef tu mot luot request/response co do RTT. */
export function recordRoomClockRtt(
  clockOffsetRef: { current: number },
  serverNowMs: number | null | undefined,
  sentAtMs: number,
  receivedAtMs = Date.now(),
): number {
  if (typeof serverNowMs !== "number" || !Number.isFinite(serverNowMs)) {
    return clockOffsetRef.current;
  }
  const prev = clockStateRegistry.get(clockOffsetRef) ?? createClockOffsetState();
  const next = applyRttClockSample(prev, serverNowMs, sentAtMs, receivedAtMs);
  clockStateRegistry.set(clockOffsetRef, next);
  clockOffsetRef.current = next.offsetMs;
  return next.offsetMs;
}

/** Cap nhat clockOffsetRef tu goi SSE 1 chieu, giu nguyen mau RTT neu da co. */
export function recordRoomClockOneWay(
  clockOffsetRef: { current: number },
  serverNowMs: number | null | undefined,
  receivedAtMs = Date.now(),
): number {
  if (typeof serverNowMs !== "number" || !Number.isFinite(serverNowMs)) {
    return clockOffsetRef.current;
  }
  const prev = clockStateRegistry.get(clockOffsetRef) ?? createClockOffsetState();
  const next = applyOneWayClockSample(prev, serverNowMs, receivedAtMs);
  clockStateRegistry.set(clockOffsetRef, next);
  clockOffsetRef.current = next.offsetMs;
  return next.offsetMs;
}

/**
 * Kiem tra su kien playback co phai ban vong lai cua chinh client hay khong.
 * Neu cung actorId, hoac thieu dinh danh actor nhung version <= lastSentVersion,
 * chi cap nhat metadata dong bo thay vi ep seek lai tren may gui.
 */
export function isSelfEchoPlaybackEvent({
  actorId,
  selfMemberId,
  incomingVersion,
  lastSentVersion,
}: SelfEchoCheckInput): boolean {
  const cleanActor = actorId?.trim() ?? "";
  const cleanSelf = selfMemberId?.trim() ?? "";
  if (cleanActor && cleanSelf && cleanActor === cleanSelf) {
    return true;
  }
  if (
    (!cleanActor || !cleanSelf) &&
    isValidVersion(incomingVersion) &&
    incomingVersion > 0 &&
    isValidVersion(lastSentVersion) &&
    lastSentVersion > 0 &&
    incomingVersion <= lastSentVersion
  ) {
    return true;
  }
  return false;
}

/** Bo cac tham so chu ky/token tam thoi khoi URL stream de so sanh on dinh khi xoay token. */
export function stripVolatileTokenParams(rawUrl: string): string {
  if (!rawUrl) return "";
  try {
    const parsed = new URL(rawUrl, "http://local.invalid");
    for (const key of Array.from(parsed.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (VOLATILE_TOKEN_PARAMS.has(lower) || lower.startsWith("x-amz-")) {
        parsed.searchParams.delete(key);
      }
    }
    const origin = parsed.origin === "http://local.invalid" ? "" : parsed.origin;
    return `${origin}${parsed.pathname}${parsed.search}`;
  } catch {
    return rawUrl;
  }
}

/**
 * Quyet dinh co chap nhan trang thai phong moi tu server hay khong:
 * uu tien stateVersion (tang don dieu tu server), fallback stateUpdatedAtMs.
 */
export function shouldAcceptRoomState({
  incomingVersion,
  currentVersion,
  incomingUpdatedAtMs,
  currentUpdatedAtMs,
}: RoomStateAcceptanceInput): boolean {
  const hasIncomingVer = isValidVersion(incomingVersion) && incomingVersion > 0;
  const hasCurrentVer = isValidVersion(currentVersion) && currentVersion > 0;

  if (hasIncomingVer && hasCurrentVer) {
    if (incomingVersion < currentVersion) return false;
    if (incomingVersion > currentVersion) return true;
    if (isValidTimestamp(incomingUpdatedAtMs) && isValidTimestamp(currentUpdatedAtMs)) {
      return incomingUpdatedAtMs >= currentUpdatedAtMs;
    }
    return true;
  }

  if (isValidTimestamp(incomingUpdatedAtMs) && isValidTimestamp(currentUpdatedAtMs)) {
    return incomingUpdatedAtMs >= currentUpdatedAtMs;
  }

  return true;
}

/**
 * Quyet dinh co chap nhan goi heartbeat (ping) tu server hay khong:
 * - Thanh vien khong co quyen dieu khien: khong bao gio bo qua heartbeat hop le.
 * - Nguoi dieu khien: chi bo qua khi stateVersion cu hon phien ban da gui len server.
 */
export function shouldAcceptHeartbeat({
  canControlPlayback,
  incomingVersion,
  currentVersion,
  lastSentVersion,
  incomingUpdatedAtMs,
  currentUpdatedAtMs,
}: HeartbeatAcceptanceInput): boolean {
  if (
    !shouldAcceptRoomState({
      incomingVersion,
      currentVersion,
      incomingUpdatedAtMs,
      currentUpdatedAtMs,
    })
  ) {
    return false;
  }

  if (!canControlPlayback) {
    return true;
  }

  if (
    isValidVersion(incomingVersion) &&
    incomingVersion > 0 &&
    isValidVersion(lastSentVersion) &&
    lastSentVersion > 0 &&
    incomingVersion < lastSentVersion
  ) {
    return false;
  }

  return true;
}

/**
 * Tinh vi tri phat hien tai dua tren trang thai server va do lech dong ho.
 */
export function computeRoomLivePosition(
  state: {
    playing: boolean;
    positionSec: number;
    playbackRate: number;
    stateUpdatedAtMs: number;
  },
  clockOffsetMs = 0,
  nowMs = Date.now(),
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
      ? Math.max(0, (nowMs + offset - state.stateUpdatedAtMs) / 1000)
      : 0;

  return Math.max(0, basePos + elapsedSec * rate);
}

/**
 * Phat hien trang thai server tra ve sau sendRoomPlayback co khac voi du doan cua client hay khong
 * (vi du bi kep vi tri, nguoi khac vua chen lenh, hoac server giu trang thai khac).
 */
export function detectServerPlaybackMismatch({
  action,
  expectedPlaying,
  sentPositionSec,
  sentPlaybackRate,
  serverSnapshot,
  previousVersion,
}: ServerPlaybackMismatchInput): boolean {
  if (serverSnapshot.playing !== expectedPlaying) {
    return true;
  }

  const serverRate =
    typeof serverSnapshot.playbackRate === "number" &&
    Number.isFinite(serverSnapshot.playbackRate) &&
    serverSnapshot.playbackRate > 0
      ? serverSnapshot.playbackRate
      : 1;

  if (
    typeof sentPlaybackRate === "number" &&
    Number.isFinite(sentPlaybackRate) &&
    sentPlaybackRate > 0 &&
    Math.abs(serverRate - sentPlaybackRate) > 0.01
  ) {
    return true;
  }

  const safeSentPos = Number.isFinite(sentPositionSec) ? Math.max(0, sentPositionSec) : 0;
  const serverPos = Number.isFinite(serverSnapshot.positionSec)
    ? Math.max(0, serverSnapshot.positionSec)
    : 0;
  const maxPosDiff = action === "seek" || action === "anchor" ? 0.5 : 0.8;
  if (Math.abs(serverPos - safeSentPos) > maxPosDiff) {
    return true;
  }

  if (
    isValidVersion(previousVersion) &&
    previousVersion > 0 &&
    isValidVersion(serverSnapshot.stateVersion) &&
    serverSnapshot.stateVersion > 0
  ) {
    if (serverSnapshot.stateVersion < previousVersion) {
      return true;
    }
    if (serverSnapshot.stateVersion > previousVersion + 1) {
      return true;
    }
  }

  return false;
}

/**
 * Tao lenh SyncCommand tu anh chup RoomSnapshot cua server de keo trinh phat ve mot trang thai duy nhat.
 */
export function createSyncCommandFromSnapshot(
  snapshot: RoomSnapshot,
  id: number,
  clockOffsetMs: number,
  fromHeartbeat = false,
  nowMs = Date.now(),
): SyncCommand {
  const rate =
    typeof snapshot.playbackRate === "number" &&
    Number.isFinite(snapshot.playbackRate) &&
    snapshot.playbackRate > 0
      ? snapshot.playbackRate
      : 1;
  const livePos = computeRoomLivePosition(
    {
      playing: snapshot.playing,
      positionSec: snapshot.positionSec,
      playbackRate: rate,
      stateUpdatedAtMs: snapshot.stateUpdatedAtMs,
    },
    clockOffsetMs,
    nowMs,
  );
  return {
    id,
    action: snapshot.playing ? "play" : "pause",
    time: livePos,
    playbackRate: rate,
    playing: snapshot.playing,
    positionSec: snapshot.positionSec,
    stateUpdatedAtMs: snapshot.stateUpdatedAtMs,
    ...(isValidVersion(snapshot.stateVersion) ? { stateVersion: snapshot.stateVersion } : {}),
    clockOffsetMs,
    ...(fromHeartbeat ? { fromHeartbeat: true } : {}),
  };
}

/**
 * Kiem tra dieu kien chu phong/nguoi dieu khien phat lenh "anchor" sau khi thoat buffering ma lech > 1.5s.
 */
export function shouldTriggerHostAnchor({
  canControlPlayback,
  isRoomHost = true,
  hasSyncAction,
  live,
  adBreakActive,
  isScrubbing,
  paused,
  ended,
  readyState,
  wasBuffering,
  currentTimeSec,
  roomState,
  nowMs,
  lastAnchorAtMs,
  remoteSyncUntilMs,
  minDriftSec = 1.5,
  cooldownMs = 2500,
}: HostAnchorCheckInput): boolean {
  if (!hasSyncAction || !isRoomHost || !canControlPlayback || live || adBreakActive || isScrubbing) {
    return false;
  }
  if (!wasBuffering || paused || ended || readyState < 3) {
    return false;
  }
  if (nowMs <= remoteSyncUntilMs || nowMs - lastAnchorAtMs < cooldownMs) {
    return false;
  }
  if (!roomState || !roomState.playing) {
    return false;
  }
  const expected = computeRoomLivePosition(roomState, roomState.clockOffsetMs, nowMs);
  return Math.abs(Math.max(0, currentTimeSec) - expected) > minDriftSec;
}
