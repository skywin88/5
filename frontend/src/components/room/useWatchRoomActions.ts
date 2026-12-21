"use client";

import { useRouter } from "next/navigation";
import { useCallback, useRef, type Dispatch, type FormEvent, type MutableRefObject, type SetStateAction } from "react";

import type { PendingSwitchMovie } from "@/components/room/RoomModalsAndStates";
import type { RoomSuggestMovie } from "@/components/room/RoomMovieSearchModal";
import { PROVIDER_PARAM } from "@/lib/provider-alias";
import {
  clearRoomSession,
  computeLivePosition,
  deleteWatchRoom,
  fetchWatchRoomSnapshot,
  joinWatchRoom,
  kickWatchRoomMember,
  leaveWatchRoom,
  muteWatchRoomMember,
  RoomApiError,
  sendRoomChat,
  sendRoomEpisode,
  sendRoomMovie,
  sendRoomPlayback,
  sendRoomSettings,
  uploadRoomChatGif,
  voiceMuteWatchRoomMember,
  writeRoomSession,
  type RoomChatPayload,
  type RoomControlMode,
  type RoomPlaybackAction,
  type RoomPublicInfo,
  type RoomSessionData,
  type RoomSnapshot,
  type SyncCommand,
} from "@/lib/room";
import {
  createSyncCommandFromSnapshot,
  detectServerPlaybackMismatch,
  getRoomSyncBridge,
  recordRoomClockOneWay,
  recordRoomClockRtt,
  shouldAcceptRoomState,
} from "@/lib/room-sync-engine";
import type { AvatarColorId } from "@/lib/profile";
import type { MovieDetail, MovieSummary, ProviderCode } from "@/lib/types";

interface UseWatchRoomActionsParams {
  roomId: string;
  isHost: boolean;
  canControl: boolean;
  joining: boolean;
  displayName: string;
  passwordInput: string;
  profileName: string;
  profileColor: AvatarColorId;
  chatInput: string;
  sendingChat: boolean;
  selfMuted: boolean;
  settingsMode: RoomControlMode;
  settingsPassword: string;
  settingsPublic?: boolean;
  settingsVoiceEnabled?: boolean;
  canTogglePublic?: boolean;
  canToggleVoice?: boolean;
  savingSettings: boolean;
  switchingMovieKey: string | null;
  sessionRef: MutableRefObject<RoomSessionData | null>;
  activeMovieRef: MutableRefObject<MovieDetail>;
  movieSyncSeqRef: MutableRefObject<number>;
  clockOffsetRef: MutableRefObject<number>;
  updateProfile: (changes: { name?: string }) => void;
  setSession: Dispatch<SetStateAction<RoomSessionData | null>>;
  setSnapshot: Dispatch<SetStateAction<RoomSnapshot | null>>;
  setPublicInfo: Dispatch<SetStateAction<RoomPublicInfo>>;
  setActiveMovie: Dispatch<SetStateAction<MovieDetail>>;
  setActiveRelated: Dispatch<SetStateAction<MovieSummary[]>>;
  setInitialStartAt: Dispatch<SetStateAction<number>>;
  setSettingsMode: Dispatch<SetStateAction<RoomControlMode>>;
  setSettingsPassword: Dispatch<SetStateAction<string>>;
  setSettingsPublic?: Dispatch<SetStateAction<boolean>>;
  setSettingsVoiceEnabled?: Dispatch<SetStateAction<boolean>>;
  setSettingsOpen: Dispatch<SetStateAction<boolean>>;
  setSavingSettings: Dispatch<SetStateAction<boolean>>;
  setJoining: Dispatch<SetStateAction<boolean>>;
  setJoinError: Dispatch<SetStateAction<string | null>>;
  setRoomExpired: Dispatch<SetStateAction<boolean>>;
  setKickedReason: Dispatch<SetStateAction<string | null>>;
  setSelfMuted: Dispatch<SetStateAction<boolean>>;
  setChatInput: Dispatch<SetStateAction<string>>;
  setSendingChat: Dispatch<SetStateAction<boolean>>;
  setSearchModalOpen: Dispatch<SetStateAction<boolean>>;
  setSwitchingMovieKey: Dispatch<SetStateAction<string | null>>;
  setPendingSwitchMovie: Dispatch<SetStateAction<PendingSwitchMovie | null>>;
  flashNotice: (text: string) => void;
  setSyncCommand?: Dispatch<SetStateAction<SyncCommand | null>>;
  reconcileFromServer?: (snapshot: RoomSnapshot) => void;
}

/**
 * Tap hop cac hanh dong tuong tac cua thanh vien trong phong xem chung
 * (tham gia, dong bo phat, chuyen tap/phim, chat, cai dat, roi phong).
 */
export function useWatchRoomActions(p: UseWatchRoomActionsParams) {
  const router = useRouter();
  const {
    roomId, isHost, canControl, joining, displayName, passwordInput, profileName, profileColor,
    chatInput, sendingChat, selfMuted, settingsMode, settingsPassword, settingsPublic,
    settingsVoiceEnabled, canTogglePublic, canToggleVoice,
    savingSettings, switchingMovieKey, sessionRef, activeMovieRef, movieSyncSeqRef, clockOffsetRef, updateProfile,
    setSession, setSnapshot, setPublicInfo, setActiveMovie, setActiveRelated,
    setInitialStartAt, setSettingsMode, setSettingsPassword, setSettingsPublic, setSettingsVoiceEnabled, setSettingsOpen,
    setSavingSettings, setJoining, setJoinError, setRoomExpired, setKickedReason, setSelfMuted,
    setChatInput, setSendingChat, setSearchModalOpen, setSwitchingMovieKey, setPendingSwitchMovie, flashNotice,
    setSyncCommand, reconcileFromServer: explicitReconcileFromServer,
  } = p;
  const latestStateVersionRef = useRef(0);
  const localSyncSeqRef = useRef(0);
  const lastPredictedPlayingRef = useRef<boolean | null>(null);

  const applyAuthoritativeReconcile = useCallback(
    (snapshot: RoomSnapshot) => {
      recordRoomClockOneWay(clockOffsetRef, snapshot.serverNowMs);
      if (
        typeof snapshot.stateVersion === "number" &&
        Number.isFinite(snapshot.stateVersion) &&
        snapshot.stateVersion > latestStateVersionRef.current
      ) {
        latestStateVersionRef.current = snapshot.stateVersion;
      }
      lastPredictedPlayingRef.current = snapshot.playing;
      if (explicitReconcileFromServer) {
        explicitReconcileFromServer(snapshot);
        return;
      }
      const bridge = getRoomSyncBridge(clockOffsetRef);
      if (bridge) {
        bridge.reconcileFromServer(snapshot);
        return;
      }
      setSnapshot(snapshot);
      if (setSyncCommand) {
        localSyncSeqRef.current += 1;
        setSyncCommand(
          createSyncCommandFromSnapshot(
            snapshot,
            localSyncSeqRef.current,
            clockOffsetRef.current,
            false,
          ),
        );
      }
    },
    [clockOffsetRef, explicitReconcileFromServer, setSnapshot, setSyncCommand],
  );

  const syncRoomMovieDetail = useCallback(
    async (slug: string, provider: ProviderCode) => {
      if (activeMovieRef.current.slug === slug && activeMovieRef.current.provider === provider) {
        return;
      }
      const seq = ++movieSyncSeqRef.current;
      try {
        const res = await fetch(
          `/api/movies/${encodeURIComponent(slug)}?${PROVIDER_PARAM}=${encodeURIComponent(provider)}`,
          { cache: "no-store", headers: { Accept: "application/json" } },
        );
        const payload = (await res.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
          data?: { movie?: MovieDetail; related?: MovieSummary[] };
        } | null;
        if (seq !== movieSyncSeqRef.current) return;
        if (!res.ok || !payload?.success || !payload.data?.movie) {
          flashNotice(payload?.message ?? "Không tải được thông tin phim mới cho phòng.");
          return;
        }
        activeMovieRef.current = payload.data.movie;
        setActiveMovie(payload.data.movie);
        setActiveRelated(Array.isArray(payload.data.related) ? payload.data.related : []);
      } catch {
        if (seq === movieSyncSeqRef.current) {
          flashNotice("Không tải được thông tin phim mới cho phòng.");
        }
      }
    },
    [activeMovieRef, movieSyncSeqRef, setActiveMovie, setActiveRelated, flashNotice],
  );

  const commitJoin = useCallback(
    (name: string, password: string | null) => {
      setJoining(true);
      setJoinError(null);
      const sentAt = Date.now();
      return joinWatchRoom(roomId, { name, color: profileColor, password })
        .then((result) => {
          const nextSession: RoomSessionData = {
            token: result.token,
            memberId: result.memberId,
            host: result.host,
            name,
          };
          writeRoomSession(roomId, nextSession);
          const offset = recordRoomClockRtt(clockOffsetRef, result.room.serverNowMs, sentAt);
          if (
            typeof result.room.stateVersion === "number" &&
            Number.isFinite(result.room.stateVersion) &&
            result.room.stateVersion > latestStateVersionRef.current
          ) {
            latestStateVersionRef.current = result.room.stateVersion;
          }
          lastPredictedPlayingRef.current = result.room.playing;
          getRoomSyncBridge(clockOffsetRef)?.noteServerState(
            result.room.stateVersion,
            result.room.stateUpdatedAtMs,
            result.room,
          );
          setInitialStartAt(computeLivePosition(result.room, offset));
          setSnapshot(result.room);
          setSettingsMode(result.room.controlMode);
          if (setSettingsPublic && typeof result.room.isPublic === "boolean") {
            setSettingsPublic(result.room.isPublic);
          }
          if (setSettingsVoiceEnabled && typeof result.room.voiceEnabled === "boolean") {
            setSettingsVoiceEnabled(result.room.voiceEnabled);
          }
          setKickedReason(null);
          const me = result.room.members.find((m) => m.memberId === result.memberId);
          setSelfMuted(Boolean(me?.muted));
          setSession(nextSession);
          void syncRoomMovieDetail(result.room.movieSlug, result.room.provider);
        })
        .catch((err) => {
          if (err instanceof RoomApiError && err.isNotFound) {
            setRoomExpired(true);
            clearRoomSession(roomId);
            return;
          }
          setJoinError(err instanceof Error ? err.message : "Không thể vào phòng xem chung.");
        })
        .finally(() => setJoining(false));
    },
    [
      roomId, profileColor, syncRoomMovieDetail, clockOffsetRef, setJoining, setJoinError,
      setInitialStartAt, setSnapshot, setSettingsMode, setSettingsPublic, setSettingsVoiceEnabled, setKickedReason,
      setSelfMuted, setSession, setRoomExpired,
    ],
  );

  const handleRoomFailure = useCallback(
    (err: unknown) => {
      if (!(err instanceof RoomApiError)) return;
      if (err.isNotFound) {
        clearRoomSession(roomId);
        setSession(null);
        setRoomExpired(true);
        return;
      }
      if (err.code === "ROOM_TOKEN_INVALID" || err.status === 401) {
        clearRoomSession(roomId);
        setSession(null);
        setJoinError("Phiên phòng đã hết hạn, vui lòng vào lại.");
        return;
      }
      if (
        err.code.includes("MUTED") ||
        (err.code === "ROOM_FORBIDDEN" && err.message.toLowerCase().includes("tắt tiếng"))
      ) {
        setSelfMuted(true);
      }
      flashNotice(err.message);
    },
    [roomId, setSession, setRoomExpired, setJoinError, setSelfMuted, flashNotice],
  );

  const handleSyncAction = useCallback(
    (action: RoomPlaybackAction, time: number, playbackRate?: number) => {
      const current = sessionRef.current;
      if (!current) return;
      const sentAt = Date.now();
      const safePositionSec = Math.max(0, time);
      const bridge = getRoomSyncBridge(clockOffsetRef);
      const versionBeforeRequest = Math.max(
        latestStateVersionRef.current,
        bridge?.getLatestVersion() ?? 0,
      );
      const expectedPlaying =
        action === "play"
          ? true
          : action === "pause"
            ? false
            : (lastPredictedPlayingRef.current ??
              bridge?.getLatestSnapshot()?.playing ??
              true);
      lastPredictedPlayingRef.current = expectedPlaying;

      void sendRoomPlayback(roomId, current.token, {
        action,
        positionSec: safePositionSec,
        ...(typeof playbackRate === "number" && Number.isFinite(playbackRate)
          ? { playbackRate }
          : {}),
      })
        .then((updated) => {
          if (!updated) return;
          recordRoomClockRtt(clockOffsetRef, updated.serverNowMs, sentAt);

          const currentLatestVer = Math.max(
            latestStateVersionRef.current,
            bridge?.getLatestVersion() ?? 0,
          );
          const currentLatestUpdated = bridge?.getLatestUpdatedAtMs() ?? 0;

          if (
            !shouldAcceptRoomState({
              incomingVersion: updated.stateVersion,
              currentVersion: currentLatestVer,
              incomingUpdatedAtMs: updated.stateUpdatedAtMs,
              currentUpdatedAtMs: currentLatestUpdated,
            })
          ) {
            // Da co stateVersion moi hon tu SSE trong luc cho HTTP -> keo lai theo snapshot moi nhat.
            const latestKnown = bridge?.getLatestSnapshot();
            if (latestKnown) {
              applyAuthoritativeReconcile(latestKnown);
            }
            return;
          }

          if (typeof updated.stateVersion === "number" && Number.isFinite(updated.stateVersion)) {
            if (updated.stateVersion > latestStateVersionRef.current) {
              latestStateVersionRef.current = updated.stateVersion;
            }
            bridge?.noteSentVersion(updated.stateVersion);
          }
          bridge?.noteServerState(updated.stateVersion, updated.stateUpdatedAtMs, updated);

          const hasMismatch = detectServerPlaybackMismatch({
            action,
            expectedPlaying,
            sentPositionSec: safePositionSec,
            sentPlaybackRate: playbackRate,
            serverSnapshot: updated,
            previousVersion: versionBeforeRequest,
          });

          if (hasMismatch) {
            applyAuthoritativeReconcile(updated);
            return;
          }

          lastPredictedPlayingRef.current = updated.playing;
          setSnapshot((prev) => {
            if (!prev) return updated;
            if (
              !shouldAcceptRoomState({
                incomingVersion: updated.stateVersion,
                currentVersion: prev.stateVersion,
                incomingUpdatedAtMs: updated.stateUpdatedAtMs,
                currentUpdatedAtMs: prev.stateUpdatedAtMs,
              })
            ) {
              return prev;
            }
            return updated;
          });
        })
        .catch((err) => {
          if (err instanceof RoomApiError && (err.isNotFound || err.status === 401 || err.code === "ROOM_TOKEN_INVALID")) {
            handleRoomFailure(err);
            return;
          }

          if (action === "anchor" && err instanceof RoomApiError && err.status === 400) {
            // Backend cu chua ho tro action "anchor": khong hien toast loi gay phien nguoi xem.
            return;
          }

          // Server tu choi (403, 429 rate-limit, ...): keo ngay ve trang thai duy nhat cua server.
          const cached = bridge?.getLatestSnapshot();
          if (cached) {
            applyAuthoritativeReconcile(cached);
          }
          const snapSentAt = Date.now();
          void fetchWatchRoomSnapshot(roomId, current.token)
            .then((fresh) => {
              if (!fresh) return;
              recordRoomClockRtt(clockOffsetRef, fresh.serverNowMs, snapSentAt);
              applyAuthoritativeReconcile(fresh);
            })
            .catch(() => undefined);

          handleRoomFailure(err);
        });
    },
    [
      roomId,
      sessionRef,
      clockOffsetRef,
      applyAuthoritativeReconcile,
      setSnapshot,
      handleRoomFailure,
    ],
  );

  const handleSelectEpisode = useCallback(
    (serverIndex: number, episodeIndex: number, episodeName: string | null) => {
      const current = sessionRef.current;
      if (!current) return;
      setInitialStartAt(0);
      setSnapshot((prev) =>
        prev
          ? {
              ...prev,
              serverIndex,
              episodeIndex,
              episodeName: episodeName ?? prev.episodeName,
              positionSec: 0,
              playing: true,
            }
          : prev,
      );
      void sendRoomEpisode(roomId, current.token, { serverIndex, episodeIndex, episodeName })
        .then((next) => {
          if (
            typeof next.stateVersion === "number" &&
            Number.isFinite(next.stateVersion) &&
            next.stateVersion > latestStateVersionRef.current
          ) {
            latestStateVersionRef.current = next.stateVersion;
          }
          getRoomSyncBridge(clockOffsetRef)?.noteServerState(
            next.stateVersion,
            next.stateUpdatedAtMs,
            next,
          );
          setSnapshot(next);
        })
        .catch(handleRoomFailure);
    },
    [roomId, sessionRef, clockOffsetRef, setInitialStartAt, setSnapshot, handleRoomFailure],
  );

  const handleLeave = useCallback(async () => {
    const current = sessionRef.current;
    if (current) await leaveWatchRoom(roomId, current.token).catch(() => undefined);
    clearRoomSession(roomId);
    router.push("/xem-chung");
  }, [roomId, sessionRef, router]);

  const handleDeleteRoom = useCallback(async () => {
    try {
      await deleteWatchRoom(roomId);
      clearRoomSession(roomId);
      router.push("/xem-chung");
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : "Không xoá được phòng.");
    }
  }, [roomId, router, flashNotice]);

  const handleJoinSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (joining) return;
      const cleanName = (displayName.trim() || profileName || "Khách").slice(0, 40);
      if (displayName.trim() && displayName.trim() !== profileName) {
        updateProfile({ name: displayName.trim() });
      }
      await commitJoin(cleanName, passwordInput || null);
    },
    [joining, displayName, profileName, updateProfile, commitJoin, passwordInput],
  );

  const sendChat = useCallback(
    async (payload: RoomChatPayload): Promise<boolean> => {
      const current = sessionRef.current;
      const text = (payload.text ?? "").trim();
      const gifUrl = payload.gifUrl?.trim() || null;
      const stickerId = payload.stickerId?.trim() || null;
      if ((!text && !gifUrl && !stickerId) || !current || sendingChat || selfMuted) {
        return false;
      }
      setSendingChat(true);
      try {
        const created = await sendRoomChat(roomId, current.token, {
          text,
          ...(gifUrl ? { gifUrl } : {}),
          ...(stickerId ? { stickerId } : {}),
        });
        if (created) {
          setSnapshot((prev) => {
            if (!prev || prev.messages.some((m) => m.id === created.id)) return prev;
            return { ...prev, messages: [...prev.messages, created].slice(-50) };
          });
        }
        return true;
      } catch (err) {
        handleRoomFailure(err);
        return false;
      } finally {
        setSendingChat(false);
      }
    },
    [sendingChat, selfMuted, roomId, sessionRef, setSendingChat, setSnapshot, handleRoomFailure],
  );

  const handleSendChat = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = chatInput.trim();
      if (!text || sendingChat || selfMuted) return;
      setChatInput("");
      const ok = await sendChat({ text });
      if (!ok) {
        setChatInput(text);
      }
    },
    [chatInput, sendingChat, selfMuted, setChatInput, sendChat],
  );

  const handleSendSticker = useCallback(
    async (stickerId: string): Promise<boolean> => {
      return sendChat({ stickerId });
    },
    [sendChat],
  );

  const handleUploadChatGif = useCallback(
    async (file: File): Promise<void> => {
      const current = sessionRef.current;
      if (!current) {
        throw new Error("Phiên phòng chưa sẵn sàng.");
      }
      if (selfMuted) {
        throw new Error("Bạn đang bị tạm khoá quyền chat trong phòng này.");
      }
      const lower = file.name.toLowerCase();
      const mime = file.type.trim().toLowerCase();
      const allowedExt =
        lower.endsWith(".gif") ||
        lower.endsWith(".png") ||
        lower.endsWith(".jpg") ||
        lower.endsWith(".jpeg") ||
        lower.endsWith(".webp");
      const allowedMime =
        mime === "image/gif" ||
        mime === "image/png" ||
        mime === "image/jpeg" ||
        mime === "image/jpg" ||
        mime === "image/webp";
      if ((mime && !allowedMime) || (!mime && !allowedExt)) {
        throw new Error("Chỉ chấp nhận tệp ảnh GIF, PNG, JPG hoặc WebP.");
      }
      if (file.size <= 0) {
        throw new Error("Tệp ảnh trống hoặc không hợp lệ.");
      }
      if (file.size > 5 * 1024 * 1024) {
        throw new Error("Ảnh tải lên không được vượt quá 5 MB.");
      }
      try {
        const gifUrl = await uploadRoomChatGif(roomId, current.token, file);
        const sent = await sendChat({ gifUrl });
        if (!sent) {
          throw new Error("Không gửi được ảnh GIF vào khung chat.");
        }
      } catch (err) {
        handleRoomFailure(err);
        throw err instanceof Error ? err : new Error("Không tải được ảnh GIF lên phòng.");
      }
    },
    [roomId, sessionRef, selfMuted, sendChat, handleRoomFailure],
  );

  const handleSaveSettings = useCallback(
    async (clearPassword = false) => {
      const current = sessionRef.current;
      if (!current || !isHost || savingSettings) return;
      setSavingSettings(true);
      try {
        const next = await sendRoomSettings(roomId, current.token, {
          controlMode: settingsMode,
          ...(canTogglePublic && typeof settingsPublic === "boolean" ? { isPublic: settingsPublic } : {}),
          ...(canToggleVoice && typeof settingsVoiceEnabled === "boolean"
            ? { voiceEnabled: settingsVoiceEnabled }
            : {}),
          ...(clearPassword
            ? { clearPassword: true }
            : settingsPassword.trim()
              ? { password: settingsPassword.trim() }
              : {}),
        });
        setSnapshot(next);
        if (setSettingsPublic && typeof next.isPublic === "boolean") {
          setSettingsPublic(next.isPublic);
        }
        if (setSettingsVoiceEnabled && typeof next.voiceEnabled === "boolean") {
          setSettingsVoiceEnabled(next.voiceEnabled);
        }
        setSettingsPassword("");
        setSettingsOpen(false);
        flashNotice("Đã cập nhật cài đặt phòng.");
      } catch (err) {
        handleRoomFailure(err);
      } finally {
        setSavingSettings(false);
      }
    },
    [
      isHost, savingSettings, roomId, settingsMode, settingsPassword, settingsPublic,
      settingsVoiceEnabled, canTogglePublic, canToggleVoice,
      sessionRef, setSavingSettings, setSnapshot, setSettingsPassword, setSettingsPublic,
      setSettingsVoiceEnabled, setSettingsOpen, flashNotice, handleRoomFailure,
    ],
  );

  const handleToggleRoomVoiceEnabled = useCallback(
    async (nextEnabled: boolean) => {
      const current = sessionRef.current;
      if (!current || !isHost) return;
      try {
        const next = await sendRoomSettings(roomId, current.token, { voiceEnabled: nextEnabled });
        setSnapshot(next);
        setPublicInfo((prev) => ({ ...prev, voiceEnabled: next.voiceEnabled }));
        setSettingsVoiceEnabled?.(Boolean(next.voiceEnabled));
        flashNotice(
          next.voiceEnabled
            ? "Đã mở tính năng Voice chat cho phòng."
            : "Đã tắt Voice chat trong phòng.",
        );
      } catch (err) {
        handleRoomFailure(err);
      }
    },
    [roomId, isHost, sessionRef, setSnapshot, setPublicInfo, setSettingsVoiceEnabled, flashNotice, handleRoomFailure],
  );

  const handleSwitchRoomMovie = useCallback(
    async (target: PendingSwitchMovie) => {
      const current = sessionRef.current;
      if (!current || switchingMovieKey) return;
      if (!canControl) {
        flashNotice("Chỉ chủ phòng mới có quyền đổi phim.");
        return;
      }
      setSwitchingMovieKey(`${target.provider}:${target.slug}`);
      try {
        const next = await sendRoomMovie(roomId, current.token, {
          movieSlug: target.slug,
          provider: target.provider,
          movieName: target.name,
          posterUrl: target.posterUrl,
          serverIndex: 0,
          episodeIndex: 0,
          episodeName: null,
        });
        setInitialStartAt(0);
        if (
          typeof next.stateVersion === "number" &&
          Number.isFinite(next.stateVersion) &&
          next.stateVersion > latestStateVersionRef.current
        ) {
          latestStateVersionRef.current = next.stateVersion;
        }
        getRoomSyncBridge(clockOffsetRef)?.noteServerState(
          next.stateVersion,
          next.stateUpdatedAtMs,
          next,
        );
        setSnapshot(next);
        setPublicInfo((prev) => ({
          ...prev,
          movieSlug: next.movieSlug,
          provider: next.provider,
          movieName: next.movieName,
          posterUrl: next.posterUrl,
          serverIndex: next.serverIndex,
          episodeIndex: next.episodeIndex,
          episodeName: next.episodeName,
        }));
        await syncRoomMovieDetail(next.movieSlug, next.provider);
        setSearchModalOpen(false);
        setPendingSwitchMovie(null);
        flashNotice(`Đã đổi sang phim ${next.movieName}`);
      } catch (err) {
        handleRoomFailure(err);
      } finally {
        setSwitchingMovieKey(null);
      }
    },
    [
      roomId, canControl, switchingMovieKey, sessionRef, clockOffsetRef, setSwitchingMovieKey, setInitialStartAt,
      setSnapshot, setPublicInfo, syncRoomMovieDetail, setSearchModalOpen, setPendingSwitchMovie,
      flashNotice, handleRoomFailure,
    ],
  );

  const handleSelectSearchMovie = useCallback(
    (item: RoomSuggestMovie) => {
      void handleSwitchRoomMovie({
        slug: item.slug,
        provider: item.provider,
        name: item.name,
        posterUrl: item.posterUrl ?? item.thumbUrl,
      });
    },
    [handleSwitchRoomMovie],
  );

  const handleMuteMember = useCallback(
    async (memberId: string, muted: boolean) => {
      const current = sessionRef.current;
      if (!current) return;
      try {
        const updated = await muteWatchRoomMember(roomId, current.token, { memberId, muted });
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((m) =>
                  m.memberId === updated.memberId ? { ...m, muted: updated.muted } : m,
                ),
              }
            : prev,
        );
        flashNotice(muted ? "Đã tắt quyền chat của thành viên." : "Đã mở lại quyền chat cho thành viên.");
      } catch (err) {
        handleRoomFailure(err);
      }
    },
    [roomId, sessionRef, setSnapshot, flashNotice, handleRoomFailure],
  );

  const handleVoiceMuteMember = useCallback(
    async (memberId: string, muted: boolean) => {
      const current = sessionRef.current;
      if (!current) return;
      try {
        const updated = await voiceMuteWatchRoomMember(roomId, current.token, { memberId, muted });
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.map((m) =>
                  m.memberId === updated.memberId
                    ? {
                        ...m,
                        voiceMuted: Boolean(updated.voiceMuted),
                        voiceActive: Boolean(updated.voiceActive),
                      }
                    : m,
                ),
              }
            : prev,
        );
        flashNotice(muted ? "Đã tắt mic của thành viên." : "Đã mở lại mic cho thành viên.");
      } catch (err) {
        handleRoomFailure(err);
      }
    },
    [roomId, sessionRef, setSnapshot, flashNotice, handleRoomFailure],
  );

  const handleKickMember = useCallback(
    async (memberId: string) => {
      const current = sessionRef.current;
      if (!current) return;
      try {
        await kickWatchRoomMember(roomId, current.token, { memberId });
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                members: prev.members.filter((m) => m.memberId !== memberId),
              }
            : prev,
        );
        flashNotice("Đã mời thành viên ra khỏi phòng.");
      } catch (err) {
        handleRoomFailure(err);
      }
    },
    [roomId, sessionRef, setSnapshot, flashNotice, handleRoomFailure],
  );

  return {
    syncRoomMovieDetail,
    commitJoin,
    handleSyncAction,
    handleSelectEpisode,
    handleLeave,
    handleDeleteRoom,
    handleJoinSubmit,
    handleSendChat,
    handleSendSticker,
    handleUploadChatGif,
    handleSaveSettings,
    handleSwitchRoomMovie,
    handleSelectSearchMovie,
    handleMuteMember,
    handleVoiceMuteMember,
    handleToggleRoomVoiceEnabled,
    handleKickMember,
  };
}
