"use client";

import { useEffect, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import {
  clearRoomSession,
  computeLivePosition,
  fetchWatchRoomInfo,
  fetchWatchRoomSnapshot,
  RoomApiError,
  writeRoomSession,
  type RoomAdminNoticeEvent,
  type RoomChatDeletedEvent,
  type RoomChatMessage,
  type RoomClosedEvent,
  type RoomControlMode,
  type RoomDanmakuEvent,
  type RoomEpisodeEvent,
  type RoomMemberKickedEvent,
  type RoomMemberMutedEvent,
  type RoomMembersEvent,
  type RoomMemberVoiceMutedEvent,
  type RoomMovieEvent,
  type RoomPingEvent,
  type RoomPlaybackEvent,
  type RoomPublicInfo,
  type RoomSessionData,
  type RoomSettingsEvent,
  type RoomSnapshot,
  type RoomUserVoiceBanEvent,
  type RoomVoiceSignalEvent,
  type RoomVoiceStateEvent,
  type SyncCommand,
} from "@/lib/room";
import {
  createSyncCommandFromSnapshot,
  isSelfEchoPlaybackEvent,
  recordRoomClockOneWay,
  recordRoomClockRtt,
  registerRoomSyncBridge,
  shouldAcceptRoomState,
  unregisterRoomSyncBridge,
  type RoomSyncBridge,
} from "@/lib/room-sync-engine";
import type { ProviderCode } from "@/lib/types";

export type { SyncCommand };

export interface RoomAdminNoticeState {
  message: string;
  atMs: number;
}

interface UseWatchRoomEventsParams {
  roomId: string;
  session: RoomSessionData | null;
  roomExpired: boolean;
  sessionRef: MutableRefObject<RoomSessionData | null>;
  clockOffsetRef: MutableRefObject<number>;
  setSession: Dispatch<SetStateAction<RoomSessionData | null>>;
  setSnapshot: Dispatch<SetStateAction<RoomSnapshot | null>>;
  setPublicInfo: Dispatch<SetStateAction<RoomPublicInfo>>;
  setInitialStartAt: Dispatch<SetStateAction<number>>;
  setSettingsMode: Dispatch<SetStateAction<RoomControlMode>>;
  setSettingsPublic?: Dispatch<SetStateAction<boolean>>;
  setSettingsVoiceEnabled?: Dispatch<SetStateAction<boolean>>;
  setSyncCommand: Dispatch<SetStateAction<SyncCommand | null>>;
  setJoinError: Dispatch<SetStateAction<string | null>>;
  setRoomExpired: Dispatch<SetStateAction<boolean>>;
  setClosedReason: Dispatch<SetStateAction<string | null>>;
  setKickedReason: Dispatch<SetStateAction<string | null>>;
  setSelfMuted: Dispatch<SetStateAction<boolean>>;
  setAdminNotice: Dispatch<SetStateAction<RoomAdminNoticeState | null>>;
  flashNotice: (text: string) => void;
  syncRoomMovieDetail: (slug: string, provider: ProviderCode) => Promise<void>;
  onDanmaku?: (event: RoomDanmakuEvent) => void;
  onVoiceSignalRef?: MutableRefObject<((evt: RoomVoiceSignalEvent) => void) | null>;
  onVoiceReconcileRef?: MutableRefObject<(() => void) | null>;
  onSelfVoiceBanChange?: (expiresAt: string | null, reason: string | null) => void;
}

/**
 * Quan ly ket noi SSE cho phong xem chung va xu ly dong bo video + kiem duyet Admin.
 */
export function useWatchRoomEvents({
  roomId,
  session,
  roomExpired,
  sessionRef,
  clockOffsetRef,
  setSession,
  setSnapshot,
  setPublicInfo,
  setInitialStartAt,
  setSettingsMode,
  setSettingsPublic,
  setSettingsVoiceEnabled,
  setSyncCommand,
  setJoinError,
  setRoomExpired,
  setClosedReason,
  setKickedReason,
  setSelfMuted,
  setAdminNotice,
  flashNotice,
  syncRoomMovieDetail,
  onDanmaku,
  onVoiceSignalRef,
  onVoiceReconcileRef,
  onSelfVoiceBanChange,
}: UseWatchRoomEventsParams) {
  const moderationClosedRef = useRef(false);
  const syncSeqRef = useRef(0);
  const lastServerMessageAtRef = useRef(0);
  const latestStateUpdatedAtRef = useRef(0);
  const latestStateVersionRef = useRef(0);
  const lastSentVersionRef = useRef(0);
  const latestSnapshotRef = useRef<RoomSnapshot | null>(null);
  const [sseAttempt, setSseAttempt] = useState(0);
  const onDanmakuRef = useRef(onDanmaku);
  const onSelfVoiceBanRef = useRef(onSelfVoiceBanChange);

  useEffect(() => {
    onDanmakuRef.current = onDanmaku;
  }, [onDanmaku]);

  useEffect(() => {
    onSelfVoiceBanRef.current = onSelfVoiceBanChange;
  }, [onSelfVoiceBanChange]);

  useEffect(() => {
    const bridge: RoomSyncBridge = {
      getLatestVersion: () => latestStateVersionRef.current,
      getLatestUpdatedAtMs: () => latestStateUpdatedAtRef.current,
      getLatestSnapshot: () => latestSnapshotRef.current,
      noteServerState: (version, updatedAtMs, snapshot) => {
        if (
          !shouldAcceptRoomState({
            incomingVersion: version,
            currentVersion: latestStateVersionRef.current,
            incomingUpdatedAtMs: updatedAtMs,
            currentUpdatedAtMs: latestStateUpdatedAtRef.current,
          })
        ) {
          return;
        }
        if (typeof version === "number" && Number.isFinite(version) && version > latestStateVersionRef.current) {
          latestStateVersionRef.current = version;
        }
        if (
          typeof updatedAtMs === "number" &&
          Number.isFinite(updatedAtMs) &&
          updatedAtMs > latestStateUpdatedAtRef.current
        ) {
          latestStateUpdatedAtRef.current = updatedAtMs;
        }
        if (snapshot) {
          latestSnapshotRef.current = snapshot;
        }
      },
      noteSentVersion: (version) => {
        if (typeof version === "number" && Number.isFinite(version) && version > lastSentVersionRef.current) {
          lastSentVersionRef.current = version;
        }
      },
      getLastSentVersion: () => lastSentVersionRef.current,
      reconcileFromServer: (snapshot) => {
        const offset = recordRoomClockOneWay(clockOffsetRef, snapshot.serverNowMs);
        if (
          typeof snapshot.stateVersion === "number" &&
          Number.isFinite(snapshot.stateVersion) &&
          snapshot.stateVersion > latestStateVersionRef.current
        ) {
          latestStateVersionRef.current = snapshot.stateVersion;
        }
        if (
          typeof snapshot.stateUpdatedAtMs === "number" &&
          Number.isFinite(snapshot.stateUpdatedAtMs) &&
          snapshot.stateUpdatedAtMs > latestStateUpdatedAtRef.current
        ) {
          latestStateUpdatedAtRef.current = snapshot.stateUpdatedAtMs;
        }
        latestSnapshotRef.current = snapshot;
        setSnapshot(snapshot);
        syncSeqRef.current += 1;
        setSyncCommand(
          createSyncCommandFromSnapshot(snapshot, syncSeqRef.current, offset, false),
        );
      },
    };
    registerRoomSyncBridge(clockOffsetRef, bridge);
    return () => {
      unregisterRoomSyncBridge(clockOffsetRef, bridge);
    };
  }, [clockOffsetRef, setSnapshot, setSyncCommand]);

  const sessionToken = session?.token ?? null;
  const sessionMemberId = session?.memberId ?? null;

  useEffect(() => {
    if (!sessionToken || !sessionMemberId || roomExpired) return;
    moderationClosedRef.current = false;
    lastServerMessageAtRef.current = Date.now();
    let disposed = false;
    let reconnectTimer: number | null = null;

    const url = `/api/rooms/${encodeURIComponent(roomId)}/events?token=${encodeURIComponent(
      sessionToken,
    )}`;
    const source = new EventSource(url);

    const applySnapshotData = (data: RoomSnapshot) => {
      if (
        !shouldAcceptRoomState({
          incomingVersion: data.stateVersion,
          currentVersion: latestStateVersionRef.current,
          incomingUpdatedAtMs: data.stateUpdatedAtMs,
          currentUpdatedAtMs: latestStateUpdatedAtRef.current,
        })
      ) {
        return;
      }
      const offset = recordRoomClockOneWay(clockOffsetRef, data.serverNowMs);
      const rate =
        typeof data.playbackRate === "number" && Number.isFinite(data.playbackRate) && data.playbackRate > 0
          ? data.playbackRate
          : 1;
      const livePos = computeLivePosition(data, offset);
      if (
        typeof data.stateVersion === "number" &&
        Number.isFinite(data.stateVersion) &&
        data.stateVersion > latestStateVersionRef.current
      ) {
        latestStateVersionRef.current = data.stateVersion;
      }
      if (typeof data.stateUpdatedAtMs === "number" && data.stateUpdatedAtMs > latestStateUpdatedAtRef.current) {
        latestStateUpdatedAtRef.current = data.stateUpdatedAtMs;
      }
      latestSnapshotRef.current = data;
      setInitialStartAt(livePos);
      setSnapshot(data);
      if (typeof data.maxMembers === "number") {
        setPublicInfo((prev) => ({
          ...prev,
          memberCount: data.members.length,
          maxMembers: data.maxMembers,
          ...(typeof data.isPublic === "boolean" ? { isPublic: data.isPublic } : {}),
          ...(typeof data.unlimitedMembers === "boolean"
            ? { unlimitedMembers: data.unlimitedMembers }
            : {}),
          ...(typeof data.voiceCapable === "boolean" ? { voiceCapable: data.voiceCapable } : {}),
          ...(typeof data.voiceEnabled === "boolean" ? { voiceEnabled: data.voiceEnabled } : {}),
        }));
      }
      setSettingsMode(data.controlMode);
      if (setSettingsPublic && typeof data.isPublic === "boolean") {
        setSettingsPublic(data.isPublic);
      }
      if (setSettingsVoiceEnabled && typeof data.voiceEnabled === "boolean") {
        setSettingsVoiceEnabled(data.voiceEnabled);
      }
      const currentMember = data.members.find(
        (member) => member.memberId === sessionRef.current?.memberId,
      );
      setSelfMuted(Boolean(currentMember?.muted));
      syncSeqRef.current += 1;
      setSyncCommand({
        id: syncSeqRef.current,
        action: data.playing ? "play" : "pause",
        time: livePos,
        playbackRate: rate,
        playing: data.playing,
        positionSec: data.positionSec,
        stateUpdatedAtMs: data.stateUpdatedAtMs,
        ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
        clockOffsetMs: offset,
      });
      void syncRoomMovieDetail(data.movieSlug, data.provider);
      onVoiceReconcileRef?.current?.();
    };

    const onSnapshot = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomSnapshot;
        lastServerMessageAtRef.current = Date.now();
        applySnapshotData(data);
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onPing = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomPingEvent;
        if (!data || typeof data.serverNowMs !== "number") return;
        lastServerMessageAtRef.current = Date.now();
        const nextOffset = recordRoomClockOneWay(clockOffsetRef, data.serverNowMs);
        if (
          typeof data.playing !== "boolean" ||
          typeof data.positionSec !== "number" ||
          typeof data.stateUpdatedAtMs !== "number"
        ) {
          return;
        }
        if (
          !shouldAcceptRoomState({
            incomingVersion: data.stateVersion,
            currentVersion: latestStateVersionRef.current,
            incomingUpdatedAtMs: data.stateUpdatedAtMs,
            currentUpdatedAtMs: latestStateUpdatedAtRef.current,
          })
        ) {
          return;
        }
        if (
          typeof data.stateVersion === "number" &&
          Number.isFinite(data.stateVersion) &&
          data.stateVersion > latestStateVersionRef.current
        ) {
          latestStateVersionRef.current = data.stateVersion;
        }
        latestStateUpdatedAtRef.current = Math.max(
          latestStateUpdatedAtRef.current,
          data.stateUpdatedAtMs,
        );
        const rate =
          typeof data.playbackRate === "number" && Number.isFinite(data.playbackRate) && data.playbackRate > 0
            ? data.playbackRate
            : 1;
        if (latestSnapshotRef.current) {
          latestSnapshotRef.current = {
            ...latestSnapshotRef.current,
            playing: data.playing,
            positionSec: data.positionSec,
            playbackRate: rate,
            stateUpdatedAtMs: data.stateUpdatedAtMs,
            ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
            ...(typeof data.serverIndex === "number" ? { serverIndex: data.serverIndex } : {}),
            ...(typeof data.episodeIndex === "number" ? { episodeIndex: data.episodeIndex } : {}),
          };
        }
        setSnapshot((prev) => {
          if (!prev) return prev;
          if (
            !shouldAcceptRoomState({
              incomingVersion: data.stateVersion,
              currentVersion: prev.stateVersion,
              incomingUpdatedAtMs: data.stateUpdatedAtMs,
              currentUpdatedAtMs: prev.stateUpdatedAtMs,
            })
          ) {
            return prev;
          }
          return {
            ...prev,
            playing: data.playing!,
            positionSec: data.positionSec!,
            playbackRate: rate,
            stateUpdatedAtMs: data.stateUpdatedAtMs!,
            ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
            ...(typeof data.serverIndex === "number" ? { serverIndex: data.serverIndex } : {}),
            ...(typeof data.episodeIndex === "number" ? { episodeIndex: data.episodeIndex } : {}),
          };
        });
        const livePos = computeLivePosition(
          {
            playing: data.playing,
            positionSec: data.positionSec,
            playbackRate: rate,
            stateUpdatedAtMs: data.stateUpdatedAtMs,
          },
          nextOffset,
        );
        syncSeqRef.current += 1;
        setSyncCommand({
          id: syncSeqRef.current,
          action: data.playing ? "play" : "pause",
          time: livePos,
          playbackRate: rate,
          playing: data.playing,
          positionSec: data.positionSec,
          stateUpdatedAtMs: data.stateUpdatedAtMs,
          ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          clockOffsetMs: nextOffset,
          fromHeartbeat: true,
        });
      } catch {
        // Bo qua goi ping loi dinh dang.
      }
    };

    const onMembers = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomMembersEvent;
        setSnapshot((prev) => {
          if (!prev) return prev;
          const prevById = new Map(prev.members.map((m) => [m.memberId, m]));
          return {
            ...prev,
            hostMemberId: data.hostMemberId,
            members: data.members.map((m) => {
              const existing = prevById.get(m.memberId);
              return {
                ...m,
                muted: typeof m.muted === "boolean" ? m.muted : Boolean(existing?.muted),
                voiceMuted:
                  typeof m.voiceMuted === "boolean" ? m.voiceMuted : Boolean(existing?.voiceMuted),
                voiceActive:
                  typeof m.voiceActive === "boolean"
                    ? m.voiceActive
                    : Boolean(existing?.voiceActive),
                voiceBanExpiresAt:
                  m.voiceBanExpiresAt !== undefined
                    ? m.voiceBanExpiresAt
                    : (existing?.voiceBanExpiresAt ?? null),
                badge: m.badge !== undefined ? m.badge : (existing?.badge ?? null),
                avatarUrl: m.avatarUrl !== undefined ? m.avatarUrl : (existing?.avatarUrl ?? null),
              };
            }),
          };
        });
        setPublicInfo((prev) => ({
          ...prev,
          memberCount: data.members.length,
        }));
        const current = sessionRef.current;
        if (current) {
          const selfMember = data.members.find((member) => member.memberId === current.memberId);
          if (selfMember && typeof selfMember.muted === "boolean") {
            setSelfMuted(selfMember.muted);
          }
          const nextHost = data.hostMemberId === current.memberId;
          if (nextHost !== current.host) {
            const updated = { ...current, host: nextHost };
            sessionRef.current = updated;
            writeRoomSession(roomId, updated);
            setSession(updated);
          }
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onPlayback = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomPlaybackEvent;
        lastServerMessageAtRef.current = Date.now();
        const offset = recordRoomClockOneWay(clockOffsetRef, data.serverNowMs);
        if (
          !shouldAcceptRoomState({
            incomingVersion: data.stateVersion,
            currentVersion: latestStateVersionRef.current,
            incomingUpdatedAtMs: data.stateUpdatedAtMs,
            currentUpdatedAtMs: latestStateUpdatedAtRef.current,
          })
        ) {
          return;
        }
        const rate =
          typeof data.playbackRate === "number" && Number.isFinite(data.playbackRate) && data.playbackRate > 0
            ? data.playbackRate
            : 1;
        if (
          typeof data.stateVersion === "number" &&
          Number.isFinite(data.stateVersion) &&
          data.stateVersion > latestStateVersionRef.current
        ) {
          latestStateVersionRef.current = data.stateVersion;
        }
        if (typeof data.stateUpdatedAtMs === "number" && data.stateUpdatedAtMs > latestStateUpdatedAtRef.current) {
          latestStateUpdatedAtRef.current = data.stateUpdatedAtMs;
        }
        if (latestSnapshotRef.current) {
          latestSnapshotRef.current = {
            ...latestSnapshotRef.current,
            playing: data.playing,
            positionSec: data.positionSec,
            playbackRate: rate,
            stateUpdatedAtMs: data.stateUpdatedAtMs,
            ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          };
        }
        setSnapshot((prev) => {
          if (!prev) return prev;
          if (
            !shouldAcceptRoomState({
              incomingVersion: data.stateVersion,
              currentVersion: prev.stateVersion,
              incomingUpdatedAtMs: data.stateUpdatedAtMs,
              currentUpdatedAtMs: prev.stateUpdatedAtMs,
            })
          ) {
            return prev;
          }
          return {
            ...prev,
            playing: data.playing,
            positionSec: data.positionSec,
            playbackRate: rate,
            stateUpdatedAtMs: data.stateUpdatedAtMs,
            ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          };
        });
        const isExactSelfActor = Boolean(data.actorId && data.actorId === sessionRef.current?.memberId);
        const isSelfEcho = isSelfEchoPlaybackEvent({
          actorId: data.actorId,
          selfMemberId: sessionRef.current?.memberId,
          incomingVersion: data.stateVersion,
          lastSentVersion: lastSentVersionRef.current,
        });
        if (
          isExactSelfActor &&
          typeof data.stateVersion === "number" &&
          Number.isFinite(data.stateVersion) &&
          data.stateVersion > lastSentVersionRef.current
        ) {
          lastSentVersionRef.current = data.stateVersion;
        }
        if (isSelfEcho) {
          // Ban vong lai cua chinh minh: da cap nhat metadata o tren, khong seek lai tren may gui.
          return;
        }
        const targetTime = computeLivePosition(data, offset);
        syncSeqRef.current += 1;
        const isAnchor = data.action === "anchor";
        setSyncCommand({
          id: syncSeqRef.current,
          action: data.action,
          time: targetTime,
          playbackRate: rate,
          playing: data.playing,
          positionSec: data.positionSec,
          stateUpdatedAtMs: data.stateUpdatedAtMs,
          ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          clockOffsetMs: offset,
          // Khi la lenh anchor tu chu phong, dung che do heartbeat de khong ep flash.
          ...(isAnchor ? { fromHeartbeat: true } : {}),
        });
        if (!isAnchor) {
          const label =
            data.action === "play"
              ? "đã phát"
              : data.action === "pause"
                ? "đã tạm dừng"
                : data.action === "rate"
                  ? `đã đổi tốc độ ${rate}x`
                  : "đã tua video";
          flashNotice(`${data.actorName} ${label}`);
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onEpisode = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomEpisodeEvent;
        lastServerMessageAtRef.current = Date.now();
        const offset = recordRoomClockOneWay(clockOffsetRef, data.serverNowMs);
        if (
          !shouldAcceptRoomState({
            incomingVersion: data.stateVersion,
            currentVersion: latestStateVersionRef.current,
            incomingUpdatedAtMs: data.stateUpdatedAtMs,
            currentUpdatedAtMs: latestStateUpdatedAtRef.current,
          })
        ) {
          return;
        }
        const rate =
          typeof data.playbackRate === "number" && Number.isFinite(data.playbackRate) && data.playbackRate > 0
            ? data.playbackRate
            : 1;
        if (
          typeof data.stateVersion === "number" &&
          Number.isFinite(data.stateVersion) &&
          data.stateVersion > latestStateVersionRef.current
        ) {
          latestStateVersionRef.current = data.stateVersion;
        }
        if (typeof data.stateUpdatedAtMs === "number" && data.stateUpdatedAtMs > latestStateUpdatedAtRef.current) {
          latestStateUpdatedAtRef.current = data.stateUpdatedAtMs;
        }
        if (latestSnapshotRef.current) {
          latestSnapshotRef.current = {
            ...latestSnapshotRef.current,
            serverIndex: data.serverIndex,
            episodeIndex: data.episodeIndex,
            episodeName: data.episodeName,
            playing: data.playing,
            positionSec: data.positionSec,
            playbackRate: rate,
            stateUpdatedAtMs: data.stateUpdatedAtMs,
            ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          };
        }
        setInitialStartAt(0);
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                serverIndex: data.serverIndex,
                episodeIndex: data.episodeIndex,
                episodeName: data.episodeName,
                playing: data.playing,
                positionSec: data.positionSec,
                playbackRate: rate,
                stateUpdatedAtMs: data.stateUpdatedAtMs,
                ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
              }
            : prev,
        );
        syncSeqRef.current += 1;
        setSyncCommand({
          id: syncSeqRef.current,
          action: data.playing ? "play" : "pause",
          time: data.positionSec,
          playbackRate: rate,
          playing: data.playing,
          positionSec: data.positionSec,
          stateUpdatedAtMs: data.stateUpdatedAtMs,
          ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          clockOffsetMs: offset,
        });
        if (data.actorId !== sessionRef.current?.memberId) {
          flashNotice(
            `${data.actorName} đã chuyển sang ${data.episodeName || `tập ${data.episodeIndex + 1}`}`,
          );
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onMovie = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomMovieEvent;
        lastServerMessageAtRef.current = Date.now();
        const offset = recordRoomClockOneWay(clockOffsetRef, data.serverNowMs);
        if (
          !shouldAcceptRoomState({
            incomingVersion: data.stateVersion,
            currentVersion: latestStateVersionRef.current,
            incomingUpdatedAtMs: data.stateUpdatedAtMs,
            currentUpdatedAtMs: latestStateUpdatedAtRef.current,
          })
        ) {
          return;
        }
        const rate =
          typeof data.playbackRate === "number" && Number.isFinite(data.playbackRate) && data.playbackRate > 0
            ? data.playbackRate
            : 1;
        if (
          typeof data.stateVersion === "number" &&
          Number.isFinite(data.stateVersion) &&
          data.stateVersion > latestStateVersionRef.current
        ) {
          latestStateVersionRef.current = data.stateVersion;
        }
        if (typeof data.stateUpdatedAtMs === "number" && data.stateUpdatedAtMs > latestStateUpdatedAtRef.current) {
          latestStateUpdatedAtRef.current = data.stateUpdatedAtMs;
        }
        if (latestSnapshotRef.current) {
          latestSnapshotRef.current = {
            ...latestSnapshotRef.current,
            movieSlug: data.movieSlug,
            provider: data.provider,
            movieName: data.movieName,
            posterUrl: data.posterUrl,
            serverIndex: data.serverIndex,
            episodeIndex: data.episodeIndex,
            episodeName: data.episodeName,
            playing: data.playing,
            positionSec: data.positionSec,
            playbackRate: rate,
            stateUpdatedAtMs: data.stateUpdatedAtMs,
            ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          };
        }
        setInitialStartAt(0);
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                movieSlug: data.movieSlug,
                provider: data.provider,
                movieName: data.movieName,
                posterUrl: data.posterUrl,
                serverIndex: data.serverIndex,
                episodeIndex: data.episodeIndex,
                episodeName: data.episodeName,
                playing: data.playing,
                positionSec: data.positionSec,
                playbackRate: rate,
                stateUpdatedAtMs: data.stateUpdatedAtMs,
                ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
              }
            : prev,
        );
        setPublicInfo((prev) => ({
          ...prev,
          movieSlug: data.movieSlug,
          provider: data.provider,
          movieName: data.movieName,
          posterUrl: data.posterUrl,
          serverIndex: data.serverIndex,
          episodeIndex: data.episodeIndex,
          episodeName: data.episodeName,
        }));
        syncSeqRef.current += 1;
        setSyncCommand({
          id: syncSeqRef.current,
          action: data.playing ? "play" : "pause",
          time: data.positionSec,
          playbackRate: rate,
          playing: data.playing,
          positionSec: data.positionSec,
          stateUpdatedAtMs: data.stateUpdatedAtMs,
          ...(typeof data.stateVersion === "number" ? { stateVersion: data.stateVersion } : {}),
          clockOffsetMs: offset,
        });
        void syncRoomMovieDetail(data.movieSlug, data.provider);
        flashNotice(`${data.actorName} đã đổi sang phim ${data.movieName}`);
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onSettings = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomSettingsEvent;
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                controlMode: data.controlMode,
                hasPassword: data.hasPassword,
                ...(typeof data.isPublic === "boolean" ? { isPublic: data.isPublic } : {}),
                ...(typeof data.voiceEnabled === "boolean"
                  ? {
                      voiceEnabled: data.voiceEnabled,
                      members: data.voiceEnabled
                        ? prev.members
                        : prev.members.map((m) => ({ ...m, voiceActive: false })),
                    }
                  : {}),
              }
            : prev,
        );
        if (typeof data.voiceEnabled === "boolean") {
          setPublicInfo((prev) => ({ ...prev, voiceEnabled: data.voiceEnabled }));
          setSettingsVoiceEnabled?.(data.voiceEnabled);
        }
        setSettingsMode(data.controlMode);
        if (setSettingsPublic && typeof data.isPublic === "boolean") {
          setSettingsPublic(data.isPublic);
        }
        flashNotice(
          data.controlMode === "everyone"
            ? "Phòng đã bật quyền điều khiển cho mọi người."
            : "Phòng đã chuyển về chỉ chủ phòng điều khiển.",
        );
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onChat = (evt: MessageEvent<string>) => {
      try {
        const msg = JSON.parse(evt.data) as RoomChatMessage;
        setSnapshot((prev) => {
          if (!prev) return prev;
          if (prev.messages.some((item) => item.id === msg.id)) return prev;
          return { ...prev, messages: [...prev.messages, msg].slice(-50) };
        });
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onChatDeleted = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomChatDeletedEvent;
        const targetId = (data.messageId ?? "").trim();
        if (!targetId) return;
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                messages: prev.messages.filter((item) => item.id !== targetId),
              }
            : prev,
        );
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onChatCleared = () => {
      setSnapshot((prev) => (prev ? { ...prev, messages: [] } : prev));
      flashNotice("Quản trị viên đã xoá lịch sử chat trong phòng.");
    };

    const onMemberMuted = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomMemberMutedEvent;
        if (!data.memberId) return;
        const muted = Boolean(data.muted);
        setSnapshot((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            members: prev.members.map((member) =>
              member.memberId === data.memberId ? { ...member, muted } : member,
            ),
          };
        });
        if (data.memberId === sessionRef.current?.memberId) {
          setSelfMuted(muted);
          const actorLabel =
            data.actorRole === "owner"
              ? "chủ phòng"
              : data.actorRole === "mod"
                ? "Mod"
                : "quản trị viên";
          flashNotice(
            muted
              ? `Bạn đã bị ${actorLabel} tạm khoá quyền chat.`
              : `${actorLabel.charAt(0).toUpperCase()}${actorLabel.slice(1)} đã mở lại quyền chat cho bạn.`,
          );
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onMemberVoiceMuted = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomMemberVoiceMutedEvent;
        if (!data.memberId) return;
        const voiceMuted = Boolean(data.voiceMuted);
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((member) =>
                  member.memberId === data.memberId
                    ? {
                        ...member,
                        voiceMuted,
                        voiceActive:
                          typeof data.voiceActive === "boolean"
                            ? data.voiceActive
                            : voiceMuted
                              ? false
                              : member.voiceActive,
                      }
                    : member,
                ),
              }
            : prev,
        );
        if (data.memberId === sessionRef.current?.memberId) {
          const actorLabel =
            data.actorRole === "owner"
              ? "chủ phòng"
              : data.actorRole === "mod"
                ? "Mod"
                : "quản trị viên";
          flashNotice(
            voiceMuted
              ? `Bạn đã bị ${actorLabel} tắt mic trong phòng.`
              : `${actorLabel.charAt(0).toUpperCase()}${actorLabel.slice(1)} đã mở lại mic cho bạn.`,
          );
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onVoiceState = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomVoiceStateEvent;
        if (!data.memberId) return;
        const voiceActive = Boolean(data.voiceActive);
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((member) =>
                  member.memberId === data.memberId ? { ...member, voiceActive } : member,
                ),
              }
            : prev,
        );
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onVoiceSignal = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomVoiceSignalEvent;
        if (!data?.fromMemberId || !data?.type) return;
        onVoiceSignalRef?.current?.(data);
      } catch {
        // Bo qua tin hieu WebRTC loi dinh dang.
      }
    };

    const onUserVoiceBan = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomUserVoiceBanEvent;
        if (!data.memberId) return;
        const expiresAt = data.voiceBanExpiresAt?.trim() ? data.voiceBanExpiresAt.trim() : null;
        const reason = data.voiceBanReason?.trim() ? data.voiceBanReason.trim() : null;
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((member) =>
                  member.memberId === data.memberId
                    ? {
                        ...member,
                        voiceBanExpiresAt: expiresAt,
                        voiceActive: expiresAt ? false : member.voiceActive,
                      }
                    : member,
                ),
              }
            : prev,
        );
        if (data.memberId === sessionRef.current?.memberId) {
          onSelfVoiceBanRef.current?.(expiresAt, reason);
          flashNotice(
            expiresAt
              ? "Quản trị viên đã tạm khoá mic của bạn."
              : "Quản trị viên đã gỡ lệnh khoá mic cho bạn.",
          );
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onMemberKicked = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomMemberKickedEvent;
        if (!data.memberId) return;
        if (data.memberId === sessionRef.current?.memberId) {
          moderationClosedRef.current = true;
          source.close();
          clearRoomSession(roomId);
          setSession(null);
          setSnapshot(null);
          setSelfMuted(false);
          const actorLabel =
            data.actorRole === "owner"
              ? "chủ phòng"
              : data.actorRole === "mod"
                ? "Mod"
                : "quản trị viên";
          setKickedReason(
            data.reason?.trim() || `Bạn đã bị ${actorLabel} mời khỏi phòng xem chung.`,
          );
          return;
        }
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.filter((member) => member.memberId !== data.memberId),
              }
            : prev,
        );
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onAdminNotice = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomAdminNoticeEvent;
        const text = data.message?.trim();
        if (!text) return;
        setAdminNotice({
          message: text,
          atMs: typeof data.atMs === "number" && Number.isFinite(data.atMs) ? data.atMs : Date.now(),
        });
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onDanmakuEvent = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as RoomDanmakuEvent;
        if (!data || typeof data.text !== "string" || !data.text.trim()) return;
        onDanmakuRef.current?.({
          ...data,
          id:
            typeof data.id === "string" && data.id.trim()
              ? data.id.trim()
              : `room-dm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          text: data.text.trim(),
          createdAtMs:
            typeof data.createdAtMs === "number" && Number.isFinite(data.createdAtMs)
              ? data.createdAtMs
              : Date.now(),
        });
      } catch {
        // Bo qua goi tin Danmaku loi dinh dang.
      }
    };

    const onRoomClosed = (evt: MessageEvent<string>) => {
      let reason = "Phòng xem chung đã bị đóng bởi quản trị viên.";
      try {
        const data = JSON.parse(evt.data) as RoomClosedEvent;
        if (data.reason && data.reason.trim()) {
          reason = data.reason.trim();
        }
      } catch {
        // Giu thong bao mac dinh neu payload rong.
      }
      moderationClosedRef.current = true;
      source.close();
      clearRoomSession(roomId);
      setSession(null);
      setSnapshot(null);
      setClosedReason(reason);
      setRoomExpired(true);
    };

    const recoverOrReconnect = () => {
      if (disposed || moderationClosedRef.current) return;
      const current = sessionRef.current;
      if (!current) return;
      const reqSentAt = Date.now();
      void fetchWatchRoomSnapshot(roomId, current.token)
        .then((fresh) => {
          if (disposed || moderationClosedRef.current) return;
          lastServerMessageAtRef.current = Date.now();
          recordRoomClockRtt(clockOffsetRef, fresh.serverNowMs, reqSentAt);
          applySnapshotData(fresh);
          if (source.readyState === EventSource.CLOSED && reconnectTimer === null) {
            source.close();
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              if (!disposed) setSseAttempt((n) => n + 1);
            }, 1500);
          }
        })
        .catch((err) => {
          if (disposed || moderationClosedRef.current) return;
          if (err instanceof RoomApiError && err.isNotFound) {
            source.close();
            clearRoomSession(roomId);
            setSession(null);
            setRoomExpired(true);
            return;
          }
          if (
            err instanceof RoomApiError &&
            (err.status === 401 ||
              err.code === "ROOM_TOKEN_INVALID" ||
              err.code === "ROOM_FORBIDDEN")
          ) {
            source.close();
            clearRoomSession(roomId);
            setSession(null);
            setJoinError(err.message || "Phiên phòng không hợp lệ hoặc đã hết hạn, vui lòng vào lại.");
            return;
          }
          void fetchWatchRoomInfo(roomId)
            .then((info) => {
              if (!disposed) setPublicInfo(info);
            })
            .catch(() => undefined);
          if (source.readyState === EventSource.CLOSED && reconnectTimer === null) {
            source.close();
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              if (!disposed) setSseAttempt((n) => n + 1);
            }, 2000);
          }
        });
    };

    const onError = () => {
      if (disposed || moderationClosedRef.current) return;
      if (source.readyState === EventSource.CLOSED) {
        recoverOrReconnect();
        return;
      }
      const current = sessionRef.current;
      if (!current) return;
      const reqSentAt = Date.now();
      void fetchWatchRoomSnapshot(roomId, current.token)
        .then((fresh) => {
          if (disposed || moderationClosedRef.current) return;
          lastServerMessageAtRef.current = Date.now();
          recordRoomClockRtt(clockOffsetRef, fresh.serverNowMs, reqSentAt);
          applySnapshotData(fresh);
        })
        .catch((err) => {
          if (disposed || moderationClosedRef.current) return;
          if (err instanceof RoomApiError && err.isNotFound) {
            source.close();
            clearRoomSession(roomId);
            setSession(null);
            setRoomExpired(true);
            return;
          }
          if (
            err instanceof RoomApiError &&
            (err.status === 401 ||
              err.code === "ROOM_TOKEN_INVALID" ||
              err.code === "ROOM_FORBIDDEN")
          ) {
            source.close();
            clearRoomSession(roomId);
            setSession(null);
            setJoinError(err.message || "Phiên phòng không hợp lệ hoặc đã hết hạn, vui lòng vào lại.");
          }
        });
    };

    const fallbackInterval = window.setInterval(() => {
      if (disposed || moderationClosedRef.current) return;
      if (Date.now() - lastServerMessageAtRef.current >= 12_000) {
        recoverOrReconnect();
      }
    }, 6_000);

    source.addEventListener("snapshot", onSnapshot as EventListener);
    source.addEventListener("ping", onPing as EventListener);
    source.addEventListener("members", onMembers as EventListener);
    source.addEventListener("playback", onPlayback as EventListener);
    source.addEventListener("episode", onEpisode as EventListener);
    source.addEventListener("movie", onMovie as EventListener);
    source.addEventListener("settings", onSettings as EventListener);
    source.addEventListener("chat", onChat as EventListener);
    source.addEventListener("chat_deleted", onChatDeleted as EventListener);
    source.addEventListener("chat_cleared", onChatCleared as EventListener);
    source.addEventListener("member_muted", onMemberMuted as EventListener);
    source.addEventListener("member_voice_muted", onMemberVoiceMuted as EventListener);
    source.addEventListener("voice_state", onVoiceState as EventListener);
    source.addEventListener("voice_signal", onVoiceSignal as EventListener);
    source.addEventListener("user_voice_ban", onUserVoiceBan as EventListener);
    source.addEventListener("member_kicked", onMemberKicked as EventListener);
    source.addEventListener("admin_notice", onAdminNotice as EventListener);
    source.addEventListener("danmaku", onDanmakuEvent as EventListener);
    source.addEventListener("room_closed", onRoomClosed as EventListener);
    source.addEventListener("error", onError);

    return () => {
      disposed = true;
      window.clearInterval(fallbackInterval);
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
      }
      source.removeEventListener("snapshot", onSnapshot as EventListener);
      source.removeEventListener("ping", onPing as EventListener);
      source.removeEventListener("members", onMembers as EventListener);
      source.removeEventListener("playback", onPlayback as EventListener);
      source.removeEventListener("episode", onEpisode as EventListener);
      source.removeEventListener("movie", onMovie as EventListener);
      source.removeEventListener("settings", onSettings as EventListener);
      source.removeEventListener("chat", onChat as EventListener);
      source.removeEventListener("chat_deleted", onChatDeleted as EventListener);
      source.removeEventListener("chat_cleared", onChatCleared as EventListener);
      source.removeEventListener("member_muted", onMemberMuted as EventListener);
      source.removeEventListener("member_voice_muted", onMemberVoiceMuted as EventListener);
      source.removeEventListener("voice_state", onVoiceState as EventListener);
      source.removeEventListener("voice_signal", onVoiceSignal as EventListener);
      source.removeEventListener("user_voice_ban", onUserVoiceBan as EventListener);
      source.removeEventListener("member_kicked", onMemberKicked as EventListener);
      source.removeEventListener("admin_notice", onAdminNotice as EventListener);
      source.removeEventListener("danmaku", onDanmakuEvent as EventListener);
      source.removeEventListener("room_closed", onRoomClosed as EventListener);
      source.removeEventListener("error", onError);
      source.close();
    };
  }, [
    roomId,
    sessionToken,
    sessionMemberId,
    roomExpired,
    sseAttempt,
    sessionRef,
    clockOffsetRef,
    setSession,
    setSnapshot,
    setPublicInfo,
    setInitialStartAt,
    setSettingsMode,
    setSettingsPublic,
    setSettingsVoiceEnabled,
    setSyncCommand,
    setJoinError,
    setRoomExpired,
    setClosedReason,
    setKickedReason,
    setSelfMuted,
    setAdminNotice,
    flashNotice,
    syncRoomMovieDetail,
    onVoiceSignalRef,
    onVoiceReconcileRef,
  ]);
}
