"use client";

import {
  Check,
  Copy,
  Film,
  Globe,
  Link2,
  Lock,
  LogOut,
  MessageSquare,
  Send,
  Settings,
  ShieldAlert,
  Trash2,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import { setWatchingActivity, useViewerSession } from "@/components/auth/ViewerSessionProvider";
import {
  AdultRoomInviteModal,
  AdultRoomSwitchVideoModal,
} from "@/components/adult/AdultRoomModals";
import { RoomVoiceBar } from "@/components/room/RoomVoiceBar";
import { useRoomVoice, type RoomVoiceApiAdapter } from "@/components/room/useRoomVoice";
import { AvatarWithFrame, resolveAvatarBadge } from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import { VideoPlayer } from "@/components/watch/VideoPlayer";
import { resolveNameTierClass } from "@/lib/name-tier";
import {
  AdultApiError,
  closeAdultWatchRoom,
  getAdultPlaybackStream,
  getAdultRoomIceConfig,
  getAdultWatchRoomSnapshot,
  joinAdultWatchRoom,
  leaveAdultWatchRoom,
  sendAdultRoomChat,
  sendAdultRoomPlayback,
  sendAdultRoomVoiceSignal,
  switchAdultRoomVideo,
  updateAdultRoomSettings,
} from "@/lib/adult-api";
import type {
  AdultPlaybackData,
  AdultRoomControlMode,
  AdultRoomMessageRecord,
  AdultRoomPingEvent,
  AdultRoomPlaybackEvent,
  AdultRoomPrivacy,
  AdultRoomSettingsEvent,
  AdultRoomSnapshot,
  AdultRoomVoiceSignalEvent,
  AdultVideoItem,
} from "@/lib/adult-types";
import type {
  RoomMember,
  RoomPlaybackAction,
  RoomSessionData,
  RoomSnapshot,
  RoomVoiceSignalEvent,
  SyncCommand,
} from "@/lib/room";
import {
  computeRoomLivePosition,
  createSyncCommandFromSnapshot,
  detectServerPlaybackMismatch,
  getRoomSyncBridge,
  isSelfEchoPlaybackEvent,
  recordRoomClockOneWay,
  recordRoomClockRtt,
  registerRoomSyncBridge,
  shouldAcceptRoomState,
  stripVolatileTokenParams,
  unregisterRoomSyncBridge,
  type RoomSyncBridge,
} from "@/lib/room-sync-engine";

function toCompatibleRoomSnapshot(snap: AdultRoomSnapshot): RoomSnapshot {
  return {
    roomId: snap.roomCode,
    hasPassword: snap.privacy === "INVITE_ONLY",
    movieSlug: snap.videoSlug,
    provider: "ophim",
    movieName: snap.title,
    posterUrl: null,
    serverIndex: 0,
    episodeIndex: 0,
    episodeName: null,
    playing: snap.playing,
    positionSec: snap.positionSec,
    playbackRate: snap.playbackRate || 1,
    stateUpdatedAtMs: snap.stateUpdatedAtMs,
    stateVersion: snap.stateVersion,
    controlMode: snap.controlMode,
    hostMemberId: snap.hostUserId,
    maxMembers: snap.maxMembers,
    members: [],
    messages: [],
    serverNowMs: snap.serverNowMs,
    isPublic: snap.privacy === "PUBLIC",
    voiceCapable: true,
    voiceEnabled: snap.voiceEnabled,
  };
}

function privacyText(p: AdultRoomPrivacy | string): string {
  if (p === "FRIENDS") return "Bạn bè";
  if (p === "INVITE_ONLY") return "Chỉ qua link";
  return "Công khai";
}

export default function AdultWatchRoomDetailPage() {
  const params = useParams<{ roomCode: string }>();
  const router = useRouter();
  const roomCode = decodeURIComponent(params?.roomCode ?? "").trim().toUpperCase();

  const { user, vipActive, communityRole, voiceBanExpiresAt, voiceBanReason } = useViewerSession();
  const isMod = communityRole?.toLowerCase() === "mod";

  const [snapshot, setSnapshot] = useState<AdultRoomSnapshot | null>(null);
  const [playback, setPlayback] = useState<AdultPlaybackData | null>(null);
  const [chatMessages, setChatMessages] = useState<AdultRoomMessageRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [roomClosed, setRoomClosed] = useState(false);

  const [theater, setTheater] = useState(false);
  const [syncCommand, setSyncCommand] = useState<SyncCommand | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [copiedKind, setCopiedKind] = useState<"code" | "link" | null>(null);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMode, setSettingsMode] = useState<AdultRoomControlMode>("host_only");
  const [settingsPrivacy, setSettingsPrivacy] = useState<AdultRoomPrivacy>("PUBLIC");
  const [settingsVoiceEnabled, setSettingsVoiceEnabled] = useState(true);
  const [settingsTitle, setSettingsTitle] = useState("");
  const [savingSettings, setSavingSettings] = useState(false);
  const [armedClose, setArmedClose] = useState(false);

  const [switchModalOpen, setSwitchModalOpen] = useState(false);
  const [switchingVideo, setSwitchingVideo] = useState(false);
  const [inviteModalOpen, setInviteModalOpen] = useState(false);

  const [chatInput, setChatInput] = useState("");
  const [sendingChat, setSendingChat] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);

  const clockOffsetRef = useRef(0);
  const syncSeqRef = useRef(1);
  const snapshotRef = useRef<AdultRoomSnapshot | null>(null);
  const loadedVideoSlugRef = useRef<string>("");
  const resumeAtRef = useRef(0);
  const latestPlaybackRef = useRef<AdultPlaybackData | null>(null);
  const lastPredictedPlayingRef = useRef<boolean | null>(null);
  const latestVersionRef = useRef(0);
  const latestUpdatedAtRef = useRef(0);
  const lastSentVersionRef = useRef(0);
  const joinedRef = useRef(false);
  const noticeTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const voiceSignalHandlerRef = useRef<((evt: RoomVoiceSignalEvent) => void) | null>(null);
  const [playerStartAt, setPlayerStartAt] = useState(0);

  useEffect(() => {
    snapshotRef.current = snapshot;
  }, [snapshot]);

  const flashNotice = useCallback((text: string) => {
    setSyncNotice(text);
    if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = window.setTimeout(() => setSyncNotice(null), 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) window.clearTimeout(noticeTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const loadPlaybackForSlug = useCallback(async (slug: string, force = false) => {
    if (!slug) return;
    if (!force && loadedVideoSlugRef.current === slug) return;
    loadedVideoSlugRef.current = slug;
    try {
      const pb = await getAdultPlaybackStream(slug);
      latestPlaybackRef.current = pb;
      setPlayback(pb);
    } catch (err) {
      flashNotice(err instanceof AdultApiError ? err.message : "Không tải được luồng phát video 18+.");
    }
  }, [flashNotice]);

  const applyAuthoritativeSnapshot = useCallback(
    (incoming: AdultRoomSnapshot, forceSyncCommand = false) => {
      recordRoomClockOneWay(clockOffsetRef, incoming.serverNowMs);

      const compat = toCompatibleRoomSnapshot(incoming);
      const bridge = getRoomSyncBridge(clockOffsetRef);
      const latestVer = bridge?.getLatestVersion() ?? 0;
      const latestUpdated = bridge?.getLatestUpdatedAtMs() ?? 0;

      if (
        !shouldAcceptRoomState({
          incomingVersion: incoming.stateVersion,
          currentVersion: latestVer,
          incomingUpdatedAtMs: incoming.stateUpdatedAtMs,
          currentUpdatedAtMs: latestUpdated,
        })
      ) {
        return;
      }

      const prevSlug = snapshotRef.current?.videoSlug ?? "";
      const slugChanged = Boolean(prevSlug && incoming.videoSlug && prevSlug !== incoming.videoSlug);

      if (incoming.stateVersion > latestVersionRef.current) {
        latestVersionRef.current = incoming.stateVersion;
      }
      if (incoming.stateUpdatedAtMs > latestUpdatedAtRef.current) {
        latestUpdatedAtRef.current = incoming.stateUpdatedAtMs;
      }
      bridge?.noteServerState(incoming.stateVersion, incoming.stateUpdatedAtMs, compat);
      lastPredictedPlayingRef.current = incoming.playing;
      setSnapshot(incoming);
      setChatMessages(incoming.recentChat ?? []);
      setSettingsMode(incoming.controlMode);
      setSettingsPrivacy((incoming.privacy as AdultRoomPrivacy) || "PUBLIC");
      setSettingsVoiceEnabled(Boolean(incoming.voiceEnabled));
      setSettingsTitle(incoming.title);

      if (incoming.videoSlug && incoming.videoSlug !== loadedVideoSlugRef.current) {
        void loadPlaybackForSlug(incoming.videoSlug, true);
      }

      const livePos = computeRoomLivePosition(
        {
          playing: incoming.playing,
          positionSec: incoming.positionSec,
          playbackRate: incoming.playbackRate || 1,
          stateUpdatedAtMs: incoming.stateUpdatedAtMs,
        },
        clockOffsetRef.current,
      );
      if (!prevSlug || slugChanged) {
        resumeAtRef.current = livePos;
        setPlayerStartAt(livePos);
      }

      if (forceSyncCommand) {
        const nextId = ++syncSeqRef.current;
        setSyncCommand(createSyncCommandFromSnapshot(compat, nextId, clockOffsetRef.current));
      }
    },
    [loadPlaybackForSlug],
  );

  // Dang ky RoomSyncBridge de VideoPlayer & engine nhan version moi nhat khong bi cu
  useEffect(() => {
    const bridge: RoomSyncBridge = {
      getLatestVersion: () => latestVersionRef.current,
      getLatestUpdatedAtMs: () => latestUpdatedAtRef.current,
      getLatestSnapshot: () =>
        snapshotRef.current ? toCompatibleRoomSnapshot(snapshotRef.current) : null,
      noteServerState: (version, updatedAtMs, nextSnap) => {
        if (typeof version === "number" && Number.isFinite(version) && version > latestVersionRef.current) {
          latestVersionRef.current = version;
        }
        if (
          typeof updatedAtMs === "number" &&
          Number.isFinite(updatedAtMs) &&
          updatedAtMs > latestUpdatedAtRef.current
        ) {
          latestUpdatedAtRef.current = updatedAtMs;
        }
        if (nextSnap) {
          latestVersionRef.current = Math.max(latestVersionRef.current, nextSnap.stateVersion ?? 0);
        }
      },
      noteSentVersion: (version) => {
        if (typeof version === "number" && Number.isFinite(version) && version > lastSentVersionRef.current) {
          lastSentVersionRef.current = version;
        }
      },
      getLastSentVersion: () => lastSentVersionRef.current,
      reconcileFromServer: (srvSnap) => {
        const offset = recordRoomClockOneWay(clockOffsetRef, srvSnap.serverNowMs);
        latestVersionRef.current = Math.max(latestVersionRef.current, srvSnap.stateVersion ?? 0);
        latestUpdatedAtRef.current = Math.max(latestUpdatedAtRef.current, srvSnap.stateUpdatedAtMs ?? 0);
        syncSeqRef.current += 1;
        setSyncCommand(createSyncCommandFromSnapshot(srvSnap, syncSeqRef.current, offset, false));
      },
    };
    registerRoomSyncBridge(clockOffsetRef, bridge);
    return () => {
      unregisterRoomSyncBridge(clockOffsetRef, bridge);
    };
  }, []);

  // Tham gia phong va tai stream lan dau + xu ly pagehide/unmount
  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;

    async function init() {
      joinedRef.current = false;
      await Promise.resolve();
      if (cancelled) return;
      setLoading(true);
      try {
        const sentAt = Date.now();
        const joined = await joinAdultWatchRoom(roomCode);
        if (cancelled) {
          void leaveAdultWatchRoom(roomCode).catch(() => undefined);
          return;
        }
        joinedRef.current = true;
        recordRoomClockRtt(clockOffsetRef, joined.serverNowMs, sentAt);
        applyAuthoritativeSnapshot(joined, true);
        await loadPlaybackForSlug(joined.videoSlug, true);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof AdultApiError ? err.message : "Không thể tham gia phòng xem chung.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    const onPageHide = () => {
      if (joinedRef.current) {
        void leaveAdultWatchRoom(roomCode).catch(() => undefined);
      }
    };
    window.addEventListener("pagehide", onPageHide);
    void init();
    return () => {
      cancelled = true;
      window.removeEventListener("pagehide", onPageHide);
      if (joinedRef.current) {
        joinedRef.current = false;
        void leaveAdultWatchRoom(roomCode).catch(() => undefined);
      }
    };
  }, [applyAuthoritativeSnapshot, loadPlaybackForSlug, roomCode]);

  // Tu dong lam moi HMAC signed URL ma khong reset trinh phat ve 0s khi token xoay.
  useEffect(() => {
    const slug = snapshot?.videoSlug;
    if (!slug) return;
    const timer = window.setInterval(() => {
      void getAdultPlaybackStream(slug)
        .then((pb) => {
          latestPlaybackRef.current = pb;
          const nextUrl = pb.streamUrl || "";
          if (!nextUrl) return;
          setPlayback((prev) => {
            const prevUrl = prev?.streamUrl || "";
            if (prevUrl === nextUrl) return prev;
            if (prevUrl && stripVolatileTokenParams(prevUrl) === stripVolatileTokenParams(nextUrl)) {
              return prev;
            }
            const curSnap = snapshotRef.current;
            const fallbackPos = curSnap
              ? computeRoomLivePosition(
                  {
                    playing: curSnap.playing,
                    positionSec: curSnap.positionSec,
                    playbackRate: curSnap.playbackRate || 1,
                    stateUpdatedAtMs: curSnap.stateUpdatedAtMs,
                  },
                  clockOffsetRef.current,
                )
              : 0;
            setPlayerStartAt(resumeAtRef.current > 0 ? resumeAtRef.current : fallbackPos);
            return pb;
          });
        })
        .catch(() => undefined);
    }, 240_000);
    return () => window.clearInterval(timer);
  }, [snapshot?.videoSlug]);

  // Cap nhat trang thai dang xem chi khi doi phong hoac phim (tranh refire moi 4s ping).
  const activityTitle = snapshot?.title || playback?.video?.title || "Phòng xem chung 18+";
  const activitySlug = snapshot?.videoSlug ?? null;
  useEffect(() => {
    if (!roomCode || !activitySlug) return;
    setWatchingActivity({
      title: activityTitle,
      kind: "room",
      slug: activitySlug,
    });
    return () => setWatchingActivity(null);
  }, [roomCode, activitySlug, activityTitle]);

  // Ket noi SSE real-time dong bo phat + ping 4s + chat + voice signal + fallback poll khi mat ket noi.
  useEffect(() => {
    if (!roomCode || loading || error || roomClosed) return;

    let es: EventSource | null = null;
    let reconnectTimer: number | null = null;
    let attempt = 0;
    let closed = false;
    let sseConnected = false;
    let lastEventAtMs = Date.now();
    let pollInFlight = false;

    const handleTerminalError = (err: unknown): boolean => {
      if (!(err instanceof AdultApiError)) return false;
      if (err.status !== 401 && err.status !== 403 && err.status !== 404) return false;
      closed = true;
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      es?.close();
      es = null;
      if (err.status === 404) {
        setRoomClosed(true);
      } else {
        setError(err.message || "Bạn không còn quyền truy cập phòng xem chung này.");
      }
      return true;
    };

    const syncSnapshotFromServer = async (): Promise<boolean> => {
      if (closed || pollInFlight) return false;
      pollInFlight = true;
      const reqSentAt = Date.now();
      try {
        const snap = await getAdultWatchRoomSnapshot(roomCode);
        if (closed) return false;
        lastEventAtMs = Date.now();
        recordRoomClockRtt(clockOffsetRef, snap.serverNowMs, reqSentAt);
        applyAuthoritativeSnapshot(snap, true);
        return true;
      } catch (err) {
        if (!closed && handleTerminalError(err)) {
          return false;
        }
        return false;
      } finally {
        pollInFlight = false;
      }
    };

    const handleSnapshotEvt = (e: MessageEvent) => {
      try {
        lastEventAtMs = Date.now();
        const data = JSON.parse(e.data) as AdultRoomSnapshot;
        applyAuthoritativeSnapshot(data, true);
      } catch {
        // Bo qua event loi dinh dang
      }
    };

    const handlePlaybackEvt = (e: MessageEvent) => {
      try {
        lastEventAtMs = Date.now();
        const evt = JSON.parse(e.data) as AdultRoomPlaybackEvent;
        recordRoomClockOneWay(clockOffsetRef, evt.serverNowMs);
        const prevSnap = snapshotRef.current;
        if (!prevSnap) return;

        const bridge = getRoomSyncBridge(clockOffsetRef);
        const latestVer = bridge?.getLatestVersion() ?? prevSnap.stateVersion ?? 0;
        const latestUpdated = bridge?.getLatestUpdatedAtMs() ?? prevSnap.stateUpdatedAtMs ?? 0;
        if (
          !shouldAcceptRoomState({
            incomingVersion: evt.stateVersion,
            currentVersion: latestVer,
            incomingUpdatedAtMs: evt.stateUpdatedAtMs,
            currentUpdatedAtMs: latestUpdated,
          })
        ) {
          return;
        }

        const nextSnap: AdultRoomSnapshot = {
          ...prevSnap,
          playing: evt.playing,
          positionSec: evt.positionSec,
          playbackRate: evt.playbackRate || 1,
          stateUpdatedAtMs: evt.stateUpdatedAtMs,
          stateVersion: evt.stateVersion,
          serverNowMs: evt.serverNowMs ?? prevSnap.serverNowMs,
          videoId: evt.videoId || prevSnap.videoId,
          videoSlug: evt.videoSlug || prevSnap.videoSlug,
        };
        bridge?.noteServerState(nextSnap.stateVersion, nextSnap.stateUpdatedAtMs, toCompatibleRoomSnapshot(nextSnap));
        lastPredictedPlayingRef.current = nextSnap.playing;
        setSnapshot(nextSnap);

        const changedVideo = Boolean(evt.videoSlug && evt.videoSlug !== loadedVideoSlugRef.current);
        if (changedVideo) {
          resumeAtRef.current = 0;
          setPlayerStartAt(0);
          void loadPlaybackForSlug(evt.videoSlug, true);
          flashNotice(`${evt.actorName || "Chủ phòng"} đã chuyển video mới.`);
        }

        const isSelfEcho =
          evt.action !== "change_video" &&
          !changedVideo &&
          isSelfEchoPlaybackEvent({
            actorId: evt.actorUserId,
            selfMemberId: user?.id,
            incomingVersion: evt.stateVersion,
            lastSentVersion: bridge?.getLastSentVersion(),
          });
        if (evt.actorUserId && evt.actorUserId === user?.id) {
          bridge?.noteSentVersion(evt.stateVersion);
        }
        if (isSelfEcho) {
          // Ban vong lai cua chinh minh: da cap nhat metadata o tren, khong ep seek lai.
          return;
        }

        const livePos = computeRoomLivePosition(
          {
            playing: nextSnap.playing,
            positionSec: nextSnap.positionSec,
            playbackRate: nextSnap.playbackRate,
            stateUpdatedAtMs: nextSnap.stateUpdatedAtMs,
          },
          clockOffsetRef.current,
        );
        const action: RoomPlaybackAction =
          evt.action === "change_video" ? "seek" : (evt.action as RoomPlaybackAction);
        const nextId = ++syncSeqRef.current;
        setSyncCommand({
          id: nextId,
          action,
          time: livePos,
          playing: nextSnap.playing,
          positionSec: nextSnap.positionSec,
          playbackRate: nextSnap.playbackRate,
          stateUpdatedAtMs: nextSnap.stateUpdatedAtMs,
          stateVersion: nextSnap.stateVersion,
          clockOffsetMs: clockOffsetRef.current,
        });
      } catch {
        // Bo qua loi parse SSE
      }
    };

    const handlePingEvt = (e: MessageEvent) => {
      try {
        lastEventAtMs = Date.now();
        const evt = JSON.parse(e.data) as AdultRoomPingEvent;
        recordRoomClockOneWay(clockOffsetRef, evt.serverNowMs);
        const prevSnap = snapshotRef.current;
        if (!prevSnap) return;

        const bridge = getRoomSyncBridge(clockOffsetRef);
        const latestVer = bridge?.getLatestVersion() ?? prevSnap.stateVersion ?? 0;
        const latestUpdated = bridge?.getLatestUpdatedAtMs() ?? prevSnap.stateUpdatedAtMs ?? 0;
        if (
          !shouldAcceptRoomState({
            incomingVersion: evt.stateVersion,
            currentVersion: latestVer,
            incomingUpdatedAtMs: evt.stateUpdatedAtMs,
            currentUpdatedAtMs: latestUpdated,
          })
        ) {
          return;
        }

        const nextSnap: AdultRoomSnapshot = {
          ...prevSnap,
          playing: evt.playing,
          positionSec: evt.positionSec,
          playbackRate: evt.playbackRate || prevSnap.playbackRate || 1,
          stateUpdatedAtMs: evt.stateUpdatedAtMs,
          stateVersion: evt.stateVersion,
          serverNowMs: evt.serverNowMs,
        };
        bridge?.noteServerState(nextSnap.stateVersion, nextSnap.stateUpdatedAtMs, toCompatibleRoomSnapshot(nextSnap));
        setSnapshot(nextSnap);

        const livePos = computeRoomLivePosition(
          {
            playing: nextSnap.playing,
            positionSec: nextSnap.positionSec,
            playbackRate: nextSnap.playbackRate,
            stateUpdatedAtMs: nextSnap.stateUpdatedAtMs,
          },
          clockOffsetRef.current,
        );
        const nextId = ++syncSeqRef.current;
        setSyncCommand({
          id: nextId,
          action: "anchor",
          time: livePos,
          playing: nextSnap.playing,
          positionSec: nextSnap.positionSec,
          playbackRate: nextSnap.playbackRate,
          stateUpdatedAtMs: nextSnap.stateUpdatedAtMs,
          stateVersion: nextSnap.stateVersion,
          clockOffsetMs: clockOffsetRef.current,
          fromHeartbeat: true,
        });
      } catch {
        // Bo qua
      }
    };

    const handleSettingsEvt = (e: MessageEvent) => {
      try {
        lastEventAtMs = Date.now();
        const evt = JSON.parse(e.data) as AdultRoomSettingsEvent;
        setSnapshot((prev) =>
          prev
            ? {
                ...prev,
                controlMode: evt.controlMode,
                privacy: evt.privacy,
                voiceEnabled: evt.voiceEnabled,
                maxMembers: evt.maxMembers,
                title: evt.title,
                stateVersion: evt.stateVersion,
                stateUpdatedAtMs: evt.stateUpdatedAtMs,
              }
            : prev,
        );
        setSettingsMode(evt.controlMode);
        setSettingsPrivacy((evt.privacy as AdultRoomPrivacy) || "PUBLIC");
        setSettingsVoiceEnabled(Boolean(evt.voiceEnabled));
        setSettingsTitle(evt.title);
      } catch {
        // Bo qua
      }
    };

    const handleChatEvt = (e: MessageEvent) => {
      try {
        lastEventAtMs = Date.now();
        const msg = JSON.parse(e.data) as AdultRoomMessageRecord;
        setChatMessages((prev) => {
          if (prev.some((m) => String(m.id) === String(msg.id))) return prev;
          return [...prev, msg].slice(-80);
        });
      } catch {
        // Bo qua
      }
    };

    const handleMembersEvt = (e: MessageEvent) => {
      try {
        lastEventAtMs = Date.now();
        const evt = JSON.parse(e.data) as {
          memberCount?: number;
          hostUserId?: string;
          members?: AdultRoomSnapshot["members"];
          snapshot?: AdultRoomSnapshot;
        };
        const nextMembers = evt.snapshot?.members ?? evt.members;
        const nextCount = evt.snapshot?.memberCount ?? evt.memberCount ?? nextMembers?.length;
        const nextHost = evt.hostUserId ?? evt.snapshot?.hostUserId;
        if (Array.isArray(nextMembers)) {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  hostUserId: nextHost || prev.hostUserId,
                  members: nextMembers,
                  memberCount: nextCount ?? nextMembers.length,
                }
              : prev,
          );
        }
      } catch {
        // Bo qua
      }
    };

    const handleVoiceEvt = (e: MessageEvent) => {
      try {
        lastEventAtMs = Date.now();
        const raw = JSON.parse(e.data) as AdultRoomVoiceSignalEvent;
        voiceSignalHandlerRef.current?.({
          fromMemberId: raw.fromUserId,
          targetMemberId: raw.targetUserId ?? "",
          type: raw.type,
          payload: raw.payload,
        });
      } catch {
        // Bo qua
      }
    };

    const handleClosedEvt = () => {
      closed = true;
      if (reconnectTimer) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      es?.close();
      es = null;
      setRoomClosed(true);
    };

    function connect() {
      if (closed) return;
      es = new EventSource(`/api/adult/rooms/${encodeURIComponent(roomCode)}/events`);
      es.addEventListener("snapshot", handleSnapshotEvt);
      es.addEventListener("playback", handlePlaybackEvt);
      es.addEventListener("ping", handlePingEvt);
      es.addEventListener("settings", handleSettingsEvt);
      es.addEventListener("chat", handleChatEvt);
      es.addEventListener("member_joined", handleMembersEvt);
      es.addEventListener("member_left", handleMembersEvt);
      es.addEventListener("voice_signal", handleVoiceEvt);
      es.addEventListener("room_closed", handleClosedEvt);
      es.onopen = () => {
        attempt = 0;
        sseConnected = true;
        lastEventAtMs = Date.now();
      };
      es.onerror = () => {
        sseConnected = false;
        es?.close();
        es = null;
        if (closed) return;
        const delayMs = Math.min(8000, 1000 * 2 ** attempt);
        attempt += 1;
        reconnectTimer = window.setTimeout(() => {
          reconnectTimer = null;
          void syncSnapshotFromServer().then(() => {
            if (!closed) connect();
          });
        }, delayMs);
      };
    }

    const fallbackInterval = window.setInterval(() => {
      if (closed) return;
      if (!sseConnected || Date.now() - lastEventAtMs >= 12_000) {
        void syncSnapshotFromServer();
      }
    }, 6_000);

    connect();
    return () => {
      closed = true;
      window.clearInterval(fallbackInterval);
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      es?.close();
    };
  }, [applyAuthoritativeSnapshot, error, flashNotice, loadPlaybackForSlug, loading, roomClosed, roomCode, user?.id]);

  // Cuon xuong tin nhan moi
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [chatMessages.length]);

  const isHost = Boolean(user?.id && snapshot?.hostUserId === user.id);
  const canControl = Boolean(snapshot && (isHost || snapshot.controlMode === "everyone"));
  const canDeleteRoom = Boolean(isHost || isMod);

  const rawMembers = snapshot?.members;
  const hostUserId = snapshot?.hostUserId;
  const hasSnapshot = Boolean(snapshot);

  const mappedMembers = useMemo<RoomMember[]>(() => {
    if (!rawMembers || !hostUserId) return [];
    return rawMembers.map((m) => {
      const badgeMeta = m as typeof m & { vipActive?: boolean; communityRole?: string | null };
      return {
        memberId: m.userId,
        name: m.displayName || m.handle || "Thành viên",
        color: "sky",
        host: Boolean(m.host || m.userId === hostUserId),
        online: m.online !== false,
        muted: Boolean(m.muted),
        voiceMuted: Boolean(m.voiceMuted),
        voiceActive: Boolean(m.voiceActive),
        badge: resolveAvatarBadge({
          vipActive: badgeMeta.vipActive,
          communityRole: badgeMeta.communityRole,
        }),
        avatarUrl: m.avatarUrl ?? null,
        userId: m.userId,
        handle: m.handle ?? null,
      };
    });
  }, [hostUserId, rawMembers]);

  const memberMetaById = useMemo(() => {
    const map = new Map<
      string,
      {
        handle: string | null;
        avatarUrl: string | null;
        vipActive?: boolean;
        communityRole?: string | null;
      }
    >();
    for (const m of rawMembers ?? []) {
      const badgeMeta = m as typeof m & { vipActive?: boolean; communityRole?: string | null };
      map.set(m.userId, {
        handle: m.handle ?? null,
        avatarUrl: m.avatarUrl ?? null,
        vipActive: badgeMeta.vipActive,
        communityRole: badgeMeta.communityRole,
      });
    }
    return map;
  }, [rawMembers]);

  const currentUserId = user?.id ?? null;

  const voiceSession = useMemo<RoomSessionData | null>(() => {
    if (!hasSnapshot || !hostUserId || !currentUserId) return null;
    return {
      token: "cookie-session",
      memberId: currentUserId,
      host: hostUserId === currentUserId,
    };
  }, [hasSnapshot, hostUserId, currentUserId]);

  const adultVoiceApi = useMemo<RoomVoiceApiAdapter>(
    () => ({
      fetchIceConfig: async (code) => {
        const cfg = await getAdultRoomIceConfig(code);
        return cfg.iceServers ?? [];
      },
      sendSignal: async (code, _token, payload) => {
        await sendAdultRoomVoiceSignal(code, {
          targetUserId: payload.targetMemberId,
          type: payload.type,
          mediaKind: "audio",
          payload: payload.payload,
        });
      },
    }),
    [],
  );

  const selfMember = useMemo(
    () => snapshot?.members.find((m) => m.userId === user?.id) ?? null,
    [snapshot?.members, user?.id],
  );

  const handleVoiceStateLocalChange = useCallback((memberId: string, voiceActive: boolean) => {
    setSnapshot((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        members: prev.members.map((m) =>
          m.userId === memberId ? { ...m, voiceActive } : m,
        ),
      };
    });
  }, []);

  const voice = useRoomVoice({
    roomId: roomCode,
    session: voiceSession,
    voiceCapable: true,
    voiceEnabled: Boolean(snapshot?.voiceEnabled ?? true),
    members: mappedMembers,
    selfVoiceMuted: Boolean(selfMember?.voiceMuted),
    selfVoiceBanExpiresAt: voiceBanExpiresAt ?? null,
    onVoiceStateLocalChange: handleVoiceStateLocalChange,
    onNotice: flashNotice,
    voiceApi: adultVoiceApi,
  });

  useEffect(() => {
    voiceSignalHandlerRef.current = (evt) => voice.handleIncomingSignal(evt);
  }, [voice]);

  const handleSyncAction = useCallback(
    (action: RoomPlaybackAction, time: number, playbackRate?: number) => {
      if (!snapshotRef.current || !roomCode) return;
      if (!canControl) {
        flashNotice("Chế độ Chỉ chủ phòng: bạn không thể tua hoặc dừng video.");
        applyAuthoritativeSnapshot(snapshotRef.current, true);
        return;
      }

      const sentAt = Date.now();
      const safePos = Math.max(0, time);
      const bridge = getRoomSyncBridge(clockOffsetRef);
      const prevVersion = Math.max(
        snapshotRef.current.stateVersion ?? 0,
        bridge?.getLatestVersion() ?? 0,
      );
      const expectedPlaying =
        action === "play"
          ? true
          : action === "pause"
            ? false
            : (lastPredictedPlayingRef.current ?? snapshotRef.current.playing);
      lastPredictedPlayingRef.current = expectedPlaying;

      void sendAdultRoomPlayback(roomCode, {
        action,
        playing: action === "play" ? true : action === "pause" ? false : undefined,
        positionSec: safePos,
        ...(typeof playbackRate === "number" && Number.isFinite(playbackRate) ? { playbackRate } : {}),
      })
        .then((updated) => {
          recordRoomClockRtt(clockOffsetRef, updated.serverNowMs, sentAt);

          const compat = toCompatibleRoomSnapshot(updated);
          const currentVer = bridge?.getLatestVersion() ?? 0;
          const currentUpdated = bridge?.getLatestUpdatedAtMs() ?? 0;

          if (
            !shouldAcceptRoomState({
              incomingVersion: updated.stateVersion,
              currentVersion: currentVer,
              incomingUpdatedAtMs: updated.stateUpdatedAtMs,
              currentUpdatedAtMs: currentUpdated,
            })
          ) {
            const latestSnap = snapshotRef.current;
            if (latestSnap) applyAuthoritativeSnapshot(latestSnap, true);
            return;
          }

          bridge?.noteSentVersion(updated.stateVersion);
          bridge?.noteServerState(updated.stateVersion, updated.stateUpdatedAtMs, compat);

          const hasMismatch = detectServerPlaybackMismatch({
            action,
            expectedPlaying,
            sentPositionSec: safePos,
            sentPlaybackRate: playbackRate,
            serverSnapshot: compat,
            previousVersion: prevVersion,
          });
          if (hasMismatch) {
            applyAuthoritativeSnapshot(updated, true);
            return;
          }

          lastPredictedPlayingRef.current = updated.playing;
          setSnapshot(updated);
        })
        .catch(() => {
          if (snapshotRef.current) {
            applyAuthoritativeSnapshot(snapshotRef.current, true);
          }
        });
    },
    [applyAuthoritativeSnapshot, canControl, flashNotice, roomCode],
  );

  const getLastSentVersion = useCallback(
    () => getRoomSyncBridge(clockOffsetRef)?.getLastSentVersion() ?? 0,
    [],
  );

  const handleSaveSettings = async (event: FormEvent) => {
    event.preventDefault();
    if (!roomCode || savingSettings) return;
    setSavingSettings(true);
    try {
      const updated = await updateAdultRoomSettings(roomCode, {
        controlMode: settingsMode,
        privacy: settingsPrivacy,
        voiceEnabled: settingsVoiceEnabled,
        title: settingsTitle.trim() || undefined,
      });
      setSnapshot(updated);
      setSettingsOpen(false);
      flashNotice("Đã cập nhật cài đặt phòng.");
    } catch (err) {
      flashNotice(err instanceof AdultApiError ? err.message : "Không lưu được cài đặt.");
    } finally {
      setSavingSettings(false);
    }
  };

  const handleToggleRoomVoiceEnabled = useCallback(
    async (nextEnabled: boolean) => {
      if (!isHost || !roomCode) return;
      const updated = await updateAdultRoomSettings(roomCode, { voiceEnabled: nextEnabled });
      setSnapshot(updated);
    },
    [isHost, roomCode],
  );

  const handleSwitchVideo = async (video: AdultVideoItem) => {
    if (!roomCode || switchingVideo) return;
    setSwitchingVideo(true);
    try {
      const updated = await switchAdultRoomVideo(roomCode, {
        videoId: video.id,
        videoSlug: video.slug,
      });
      setSwitchModalOpen(false);
      resumeAtRef.current = 0;
      setPlayerStartAt(0);
      applyAuthoritativeSnapshot(updated, true);
      await loadPlaybackForSlug(updated.videoSlug, true);
      flashNotice(`Đã chuyển sang phát: ${video.title}`);
    } catch (err) {
      flashNotice(err instanceof AdultApiError ? err.message : "Không đổi được video.");
    } finally {
      setSwitchingVideo(false);
    }
  };

  const handleSendChat = async (event: FormEvent) => {
    event.preventDefault();
    const clean = chatInput.trim();
    if (!clean || sendingChat || !roomCode) return;
    setSendingChat(true);
    setChatError(null);
    try {
      const created = await sendAdultRoomChat(roomCode, clean);
      setChatInput("");
      setChatMessages((prev) => {
        if (prev.some((m) => String(m.id) === String(created.id))) return prev;
        return [...prev, created].slice(-80);
      });
    } catch (err) {
      setChatError(err instanceof AdultApiError ? err.message : "Không gửi được tin nhắn.");
    } finally {
      setSendingChat(false);
    }
  };

  const handleCopyCode = () => {
    void navigator.clipboard?.writeText(roomCode).catch(() => undefined);
    setCopiedKind("code");
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKind(null), 1600);
  };

  const handleCopyLink = () => {
    const url = typeof window !== "undefined" ? window.location.href : `/phim18/xem-chung/${roomCode}`;
    void navigator.clipboard?.writeText(url).catch(() => undefined);
    setCopiedKind("link");
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopiedKind(null), 1600);
  };

  const handleLeaveRoom = async () => {
    if (roomCode) {
      await leaveAdultWatchRoom(roomCode).catch(() => undefined);
    }
    router.push("/phim18/xem-chung");
  };

  const handleCloseRoom = async () => {
    if (!roomCode) return;
    if (!armedClose) {
      setArmedClose(true);
      return;
    }
    try {
      await closeAdultWatchRoom(roomCode);
      router.push("/phim18/xem-chung");
    } catch (err) {
      setArmedClose(false);
      flashNotice(err instanceof AdultApiError ? err.message : "Không đóng được phòng.");
    }
  };

  const handleToggleTheater = useCallback(() => {
    setTheater((prev) => !prev);
  }, []);

  const handleUserInteract = useCallback(() => {
    voice.unlockAudio();
  }, [voice]);

  const handlePlayerProgress = useCallback((seconds: number) => {
    if (Number.isFinite(seconds) && seconds >= 0) {
      resumeAtRef.current = seconds;
    }
  }, []);

  const handlePlayerUnplayable = useCallback(() => {
    const slug = snapshotRef.current?.videoSlug;
    if (!slug) return;
    if (resumeAtRef.current > 0) {
      setPlayerStartAt(resumeAtRef.current);
    }
    const fresh = latestPlaybackRef.current;
    let swapped = false;
    setPlayback((prev) => {
      if (fresh?.streamUrl && fresh.streamUrl !== prev?.streamUrl) {
        swapped = true;
        return fresh;
      }
      return prev;
    });
    if (!swapped) {
      void loadPlaybackForSlug(slug, true);
    }
  }, [loadPlaybackForSlug]);

  const streamUrl = playback?.streamUrl || playback?.video?.hlsMasterUrl || "";
  const isVerticalVideo = Boolean(
    playback?.video?.type === "REELS" ||
      ((playback?.video?.height ?? 0) > 0 && (playback?.video?.height ?? 0) > (playback?.video?.width ?? 0)),
  );
  const sourceKind = streamUrl.includes(".m3u8") ? "hls" : "file";

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="h-16 animate-pulse rounded-2xl bg-surface" />
        <div className="aspect-video animate-pulse rounded-2xl bg-surface" />
      </div>
    );
  }

  if (roomClosed) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-500/35 bg-surface p-8 text-center">
        <ShieldAlert className="mx-auto size-10 text-rose-400" />
        <h1 className="mt-3 text-lg font-bold text-fg">Phòng xem chung đã đóng</h1>
        <p className="mt-1 text-xs text-muted">
          Chủ phòng hoặc điều phối viên đã kết thúc phiên xem chung này.
        </p>
        <Link
          href="/phim18/xem-chung"
          className="mt-5 inline-flex h-10 items-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white"
        >
          Về sảnh Xem chung 18+
        </Link>
      </div>
    );
  }

  if (error || !snapshot) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-500/35 bg-surface p-8 text-center">
        <ShieldAlert className="mx-auto size-10 text-rose-400" />
        <h1 className="mt-3 text-lg font-bold text-fg">Không vào được phòng {roomCode}</h1>
        <p className="mt-1 text-xs text-muted">{error || "Phòng không tồn tại hoặc đã đủ 5 ghế."}</p>
        <Link
          href="/phim18/xem-chung"
          className="mt-5 inline-flex h-10 items-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white"
        >
          Quay lại sảnh Xem chung
        </Link>
      </div>
    );
  }

  return (
    <div
      className="mx-auto max-w-[1440px] space-y-4 pb-10"
      onPointerDown={() => voice.unlockAudio()}
    >
      {/* Thanh banner dieu khien dong bo giao dien RoomBannerBar */}
      <div className="motion-fade-up rounded-2xl border border-border bg-surface/85 px-4 py-3 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 font-mono text-xs font-extrabold tracking-widest text-sky-300">
              <span
                className={`motion-pulse-live size-1.5 rounded-full ${
                  syncNotice ? "bg-[var(--ux-warn)]" : "bg-[var(--ux-mint)]"
                }`}
              />
              {roomCode}
            </span>
            <h1 className="truncate text-sm font-bold text-fg sm:text-base">{snapshot.title}</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-muted">
              {snapshot.privacy === "PUBLIC" ? (
                <Globe className="size-3 text-emerald-400" />
              ) : (
                <Lock className="size-3 text-amber-400" />
              )}
              {privacyText(snapshot.privacy)}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] font-semibold text-fg">
              <Users className="size-3 text-sky-400" />
              {snapshot.memberCount}/{snapshot.maxMembers} ghế
            </span>
            <span className="rounded-full border border-border bg-canvas px-2.5 py-0.5 text-[11px] text-muted">
              {snapshot.controlMode === "host_only" ? "Chỉ chủ phòng điều khiển" : "Mọi người cùng điều khiển"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyCode}
              className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-fg transition hover:border-sky-400/50"
            >
              {copiedKind === "code" ? <Check className="size-3.5 text-emerald-400" /> : <Copy className="size-3.5" />}
              <span>{copiedKind === "code" ? "Đã chép mã" : "Chép mã"}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyLink}
              className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-fg transition hover:border-sky-400/50"
            >
              {copiedKind === "link" ? <Check className="size-3.5 text-emerald-400" /> : <Link2 className="size-3.5" />}
              <span>{copiedKind === "link" ? "Đã chép link" : "Chép link"}</span>
            </button>

            <button
              type="button"
              onClick={() => setInviteModalOpen(true)}
              className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-300 transition hover:bg-sky-500/25"
            >
              <UserPlus className="size-3.5" />
              <span>Mời bạn</span>
            </button>

            {isHost && (
              <>
                <button
                  type="button"
                  onClick={() => setSwitchModalOpen(true)}
                  className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-fg transition hover:border-sky-400/50"
                >
                  <Film className="size-3.5 text-sky-400" />
                  <span>Đổi video</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSettingsOpen((prev) => !prev)}
                  className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-fg transition hover:border-sky-400/50"
                >
                  <Settings className="size-3.5" />
                  <span>Cài đặt</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleLeaveRoom()}
              className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-fg transition hover:bg-surface-hover"
            >
              <LogOut className="size-3.5" />
              <span>Rời phòng</span>
            </button>

            {canDeleteRoom && (
              <button
                type="button"
                onClick={() => void handleCloseRoom()}
                className={`motion-btn inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition ${
                  armedClose
                    ? "border-rose-500 bg-rose-600 text-white"
                    : "border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                }`}
              >
                <Trash2 className="size-3.5" />
                <span>{armedClose ? "Xác nhận đóng?" : "Đóng phòng"}</span>
              </button>
            )}
          </div>
        </div>

        {syncNotice && (
          <p className="motion-fade-up mt-2.5 rounded-xl border border-sky-400/35 bg-sky-500/10 px-3 py-1.5 text-xs font-medium text-sky-200">
            {syncNotice}
          </p>
        )}

        {settingsOpen && isHost && (
          <form
            onSubmit={handleSaveSettings}
            className="motion-fade-up mt-3 grid gap-3 border-t border-border pt-3 sm:grid-cols-4"
          >
            <input
              type="text"
              maxLength={120}
              value={settingsTitle}
              onChange={(e) => setSettingsTitle(e.target.value)}
              placeholder="Tên phòng"
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
            />
            <select
              value={settingsPrivacy}
              onChange={(e) => setSettingsPrivacy(e.target.value as AdultRoomPrivacy)}
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
            >
              <option value="PUBLIC">Công khai</option>
              <option value="FRIENDS">Bạn bè</option>
              <option value="INVITE_ONLY">Chỉ qua link</option>
            </select>
            <select
              value={settingsMode}
              onChange={(e) => setSettingsMode(e.target.value as AdultRoomControlMode)}
              className="h-10 rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
            >
              <option value="host_only">Chỉ chủ phòng</option>
              <option value="everyone">Mọi người cùng điều khiển</option>
            </select>
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={settingsVoiceEnabled}
                  onChange={(e) => setSettingsVoiceEnabled(e.target.checked)}
                  className="size-4 accent-sky-500"
                />
                <span>Mic</span>
              </label>
              <button
                type="submit"
                disabled={savingSettings}
                className="h-10 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-4 text-xs font-bold text-white disabled:opacity-50"
              >
                {savingSettings ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Layout chinh giong WatchRoomClient: VideoPlayer + Cot Voice & Chat */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_390px]">
        <div
          className={`min-w-0 space-y-4 ${
            theater ? "xl:col-span-2" : ""
          }`}
        >
          <div className="overflow-hidden rounded-2xl border border-border bg-black">
            {streamUrl ? (
              <VideoPlayer
                key={snapshot.videoSlug || "room"}
                src={streamUrl}
                sourceKind={sourceKind}
                subtitles={[]}
                title={playback?.video?.title || snapshot.title}
                startAt={playerStartAt}
                onProgress={handlePlayerProgress}
                theater={theater}
                onToggleTheater={handleToggleTheater}
                poster={playback?.video?.posterUrl || playback?.video?.thumbUrl || null}
                chapters={[]}
                seekRequest={null}
                syncCommand={syncCommand}
                onSyncAction={handleSyncAction}
                getLastSentVersion={getLastSentVersion}
                canControlPlayback={canControl}
                isRoomHost={isHost}
                disablePreroll
                onUnplayable={handlePlayerUnplayable}
                onUserInteract={handleUserInteract}
                verticalMode={isVerticalVideo}
              />
            ) : (
              <div className="grid aspect-video place-items-center text-xs text-muted">
                Đang chuẩn bị luồng phát video 18+ đồng bộ...
              </div>
            )}
          </div>

          {/* Hang 5 ghe ngoi + Voice chat WebRTC */}
          <RoomVoiceBar
            voiceCapable
            voiceEnabled={Boolean(snapshot.voiceEnabled)}
            unlimitedMembers={false}
            maxVoiceSpeakers={snapshot.maxMembers || 5}
            isHost={isHost}
            vipActive={vipActive}
            isMod={isMod}
            selfVoiceMuted={Boolean(selfMember?.voiceMuted)}
            voiceBanExpiresAt={voiceBanExpiresAt ?? null}
            voiceBanReason={voiceBanReason ?? null}
            selfMemberId={user?.id ?? null}
            members={mappedMembers}
            voice={voice}
            onToggleRoomVoiceEnabled={handleToggleRoomVoiceEnabled}
          />

          <div className="motion-fade-up rounded-2xl border border-border bg-surface/80 p-4">
            <p className="mb-3 text-xs font-bold uppercase tracking-wider text-muted">
              5 ghế trong phòng ({snapshot.memberCount}/{snapshot.maxMembers})
            </p>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
              {Array.from({ length: snapshot.maxMembers || 5 }).map((_, idx) => {
                const member = snapshot.members[idx] ?? null;
                if (!member) {
                  return (
                    <div
                      key={`empty-${idx}`}
                      className="flex flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-canvas/40 p-3 text-center"
                    >
                      <span className="text-[11px] font-medium text-muted">Ghế #{idx + 1} trống</span>
                      <button
                        type="button"
                        onClick={() => setInviteModalOpen(true)}
                        className="text-[10px] font-bold text-sky-400 hover:underline"
                      >
                        + Mời bạn
                      </button>
                    </div>
                  );
                }

                const speaking = Boolean(voice.speakingMemberIds[member.userId]);
                const tierCls = resolveNameTierClass(member.nameTier);
                const memberBadge = member as typeof member & {
                  vipActive?: boolean;
                  communityRole?: string | null;
                };

                return (
                  <div
                    key={member.userId}
                    className={`relative flex flex-col items-center gap-1.5 rounded-xl border p-3 text-center transition ${
                      speaking
                        ? "border-brand bg-brand/10"
                        : "border-border bg-canvas/70"
                    }`}
                  >
                    {speaking && (
                      <span
                        aria-hidden="true"
                        className="motion-speaking-ring pointer-events-none absolute -inset-0.5 rounded-xl border border-brand"
                      />
                    )}
                    <UserActionPopover
                      adultMode
                      userId={member.userId}
                      handle={member.handle}
                      displayName={member.displayName || "Thành viên"}
                      avatarUrl={member.avatarUrl}
                      vipActive={memberBadge.vipActive}
                      communityRole={memberBadge.communityRole}
                      roleLabel={member.host ? "Chủ phòng" : null}
                      isSelf={user?.id === member.userId}
                      triggerClassName="flex w-full flex-col items-center gap-1.5 rounded-xl text-center hover:opacity-90"
                    >
                      <AvatarWithFrame
                        src={member.avatarUrl}
                        alt={member.displayName}
                        fallbackText={member.displayName}
                        badge={resolveAvatarBadge({
                          vipActive: memberBadge.vipActive,
                          communityRole: memberBadge.communityRole,
                        })}
                        size="md"
                      />
                      <span className="min-w-0 w-full">
                        <span className={`block truncate text-xs font-bold ${tierCls || "text-fg"}`}>
                          {member.displayName || "Thành viên"}
                        </span>
                      </span>
                    </UserActionPopover>
                    {member.host && (
                      <div className="flex items-center justify-center gap-1">
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">
                          Chủ phòng
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Cot phai: Chat 24h theo thoi gian thuc */}
        <aside className="flex h-[540px] flex-col overflow-hidden rounded-2xl border border-border bg-surface/85 xl:h-[calc(100vh-180px)] xl:min-h-[520px]">
          <div className="flex items-center justify-between border-b border-border px-4 py-3">
            <div className="flex items-center gap-2">
              <MessageSquare className="size-4 text-sky-400" />
              <h2 className="text-sm font-bold text-fg">Trò chuyện phòng</h2>
            </div>
            <span className="text-[11px] text-muted">Tự xoá sau 24 giờ</span>
          </div>

          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
            {chatMessages.length === 0 ? (
              <p className="py-12 text-center text-xs text-muted">
                Chưa có tin nhắn nào. Hãy gửi lời chào mọi người trong phòng!
              </p>
            ) : (
              chatMessages.map((msg) => {
                const mine = user?.id === msg.userId;
                const tierCls = resolveNameTierClass(msg.nameTier);
                const memberMeta = memberMetaById.get(msg.userId);
                return (
                  <div
                    key={String(msg.id)}
                    className={`motion-msg-in rounded-xl border px-3 py-2 text-xs ${
                      mine
                        ? "border-sky-400/35 bg-sky-500/10"
                        : "border-border/80 bg-canvas/70"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <UserActionPopover
                        adultMode
                        userId={msg.userId}
                        handle={memberMeta?.handle}
                        displayName={msg.displayName}
                        avatarUrl={memberMeta?.avatarUrl}
                        vipActive={
                          (msg as typeof msg & { vipActive?: boolean }).vipActive ??
                          memberMeta?.vipActive
                        }
                        communityRole={
                          (msg as typeof msg & { communityRole?: string | null }).communityRole ??
                          memberMeta?.communityRole
                        }
                        roleLabel={msg.host ? "Chủ phòng" : null}
                        isSelf={mine}
                        triggerClassName={`font-bold hover:underline ${tierCls || "text-fg"}`}
                      >
                        <span>{msg.displayName}</span>
                      </UserActionPopover>
                      {msg.host && (
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[9px] font-bold text-sky-300">
                          Chủ phòng
                        </span>
                      )}
                    </div>
                    <p className="mt-1 whitespace-pre-wrap break-words text-fg/90">{msg.body}</p>
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          <form onSubmit={handleSendChat} className="border-t border-border p-3">
            {chatError && <p className="mb-2 text-[11px] text-rose-400">{chatError}</p>}
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={500}
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Nhắn tin cho cả phòng..."
                className="h-10 min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                disabled={!chatInput.trim() || sendingChat}
                className="motion-btn inline-flex h-10 min-w-[44px] shrink-0 items-center justify-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-3.5 text-white transition hover:brightness-110 disabled:opacity-50"
                aria-label="Gửi tin nhắn"
              >
                <Send className="size-4" />
              </button>
            </div>
          </form>
        </aside>
      </div>

      <AdultRoomSwitchVideoModal
        open={switchModalOpen}
        currentSlug={snapshot.videoSlug}
        busy={switchingVideo}
        onClose={() => setSwitchModalOpen(false)}
        onSelect={handleSwitchVideo}
      />

      <AdultRoomInviteModal
        open={inviteModalOpen}
        roomCode={roomCode}
        onClose={() => setInviteModalOpen(false)}
        onToast={flashNotice}
      />
    </div>
  );
}
