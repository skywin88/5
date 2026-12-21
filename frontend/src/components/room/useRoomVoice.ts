"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  fetchWatchRoomIceConfig,
  RoomApiError,
  sendWatchRoomVoiceSignal,
  updateWatchRoomVoiceState,
  type RoomMember,
  type RoomSessionData,
  type RoomVoiceSignalEvent,
  type RoomVoiceSignalType,
} from "@/lib/room";
import {
  isMemberVoiceBlocked,
  RoomVoiceMesh,
  type RTCPeerConnectionLike,
  type VoiceMeshDiagnostics,
} from "@/lib/room-voice-mesh";

const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

const EMPTY_DIAGNOSTICS: VoiceMeshDiagnostics = {
  totalPeers: 0,
  connectedPeers: 0,
  connectingPeers: 0,
  failedPeers: 0,
  natWarning: false,
};

const MIC_SPEAK_OPEN_RMS = 0.01;
const MIC_SPEAK_CLOSE_RMS = 0.006;
const MIC_SPEAK_HOLD_MS = 500;

export interface RoomVoiceApiAdapter {
  fetchIceConfig: (roomId: string) => Promise<RTCIceServer[]>;
  sendSignal: (
    roomId: string,
    token: string,
    payload: { targetMemberId: string; type: RoomVoiceSignalType; payload: unknown },
  ) => Promise<void>;
  updateVoiceState?: (roomId: string, token: string, voiceActive: boolean) => Promise<unknown>;
}

interface UseRoomVoiceParams {
  roomId: string;
  session: RoomSessionData | null;
  voiceCapable: boolean;
  voiceEnabled: boolean;
  members: RoomMember[];
  selfVoiceMuted: boolean;
  selfVoiceBanExpiresAt: string | null;
  onVoiceStateLocalChange?: (memberId: string, voiceActive: boolean) => void;
  onNotice?: (text: string) => void;
  voiceApi?: RoomVoiceApiAdapter;
}

export interface RoomVoiceController {
  isMicOn: boolean;
  togglingMic: boolean;
  deafened: boolean;
  audioBlocked: boolean;
  audioUnlockNonce: number;
  micError: string | null;
  micLevel: number;
  speakingMemberIds: Record<string, boolean>;
  remoteStreams: Record<string, MediaStream>;
  activeSpeakerCount: number;
  isVoiceBanned: boolean;
  voiceDiagnostics?: VoiceMeshDiagnostics;
  toggleMic: () => Promise<void>;
  toggleDeafen: () => void;
  unlockAudio: () => void;
  reportAudioBlocked: (blocked: boolean, memberId?: string) => void;
  registerAudioElement?: (memberId: string, el: HTMLAudioElement | null) => void;
  clearMicError: () => void;
  handleIncomingSignal: (evt: RoomVoiceSignalEvent) => void;
  reconcilePeers: () => void;
}

function isFutureIsoTimestamp(iso: string | null | undefined, nowMs: number): boolean {
  if (!iso || !iso.trim()) return false;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) && parsed > nowMs;
}

function getAudioContextConstructor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") return undefined;
  return (
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  );
}

/**
 * Quan ly kenh thoai nhom WebRTC Mesh (chi truyen audio) trong phong xem chung:
 * - Truyen thang rawStream tu getUserMedia vao RTCPeerConnection de giu 100% Hardware AEC.
 * - Chi dung 1 AudioContext duy nhat de phan tich am luong + Noise Gate song song (khong qua destination).
 */
export function useRoomVoice({
  roomId,
  session,
  voiceCapable,
  voiceEnabled,
  members,
  selfVoiceMuted,
  selfVoiceBanExpiresAt,
  onVoiceStateLocalChange,
  onNotice,
  voiceApi,
}: UseRoomVoiceParams): RoomVoiceController {
  const voiceApiRef = useRef<RoomVoiceApiAdapter | undefined>(voiceApi);
  useEffect(() => {
    voiceApiRef.current = voiceApi;
  }, [voiceApi]);
  const [isMicOn, setIsMicOn] = useState(false);
  const [togglingMic, setTogglingMic] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [blockedPeers, setBlockedPeers] = useState<Record<string, true>>({});
  const [audioUnlockNonce, setAudioUnlockNonce] = useState(0);
  const [audioCtxVersion, setAudioCtxVersion] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});
  const [speakingMemberIds, setSpeakingMemberIds] = useState<Record<string, boolean>>({});
  const [micLevel, setMicLevel] = useState(0);
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [voiceDiagnostics, setVoiceDiagnostics] = useState<VoiceMeshDiagnostics>(EMPTY_DIAGNOSTICS);

  const sessionRef = useRef(session);
  const localStreamRef = useRef<MediaStream | null>(null);
  const sharedAudioCtxRef = useRef<AudioContext | null>(null);
  const micSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micGateTimerRef = useRef<number | null>(null);
  const micTrackCleanupRef = useRef<(() => void) | null>(null);
  const micRecoveryUsedRef = useRef(false);
  const localSpeakingRef = useRef(false);
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const deafenedRef = useRef(deafened);
  const rtcConfigRef = useRef<RTCConfiguration>(DEFAULT_RTC_CONFIG);
  const iceConfigPromiseRef = useRef<Promise<void> | null>(null);
  const membersRef = useRef(members);
  const blockedPeersRef = useRef(blockedPeers);
  const isMicOnRef = useRef(false);
  const micTransitioningRef = useRef(false);
  const voiceAllowedRef = useRef(false);
  const mountedRef = useRef(true);
  const micRequestSeqRef = useRef(0);
  const prevBlockedPeerMapRef = useRef<Record<string, boolean>>({});
  const prevVoiceActiveMapRef = useRef<Record<string, boolean>>({});
  const onNoticeRef = useRef(onNotice);
  const onVoiceLocalRef = useRef(onVoiceStateLocalChange);
  const meshRef = useRef<RoomVoiceMesh | null>(null);

  useLayoutEffect(() => {
    membersRef.current = members;
  }, [members]);
  useEffect(() => {
    blockedPeersRef.current = blockedPeers;
  }, [blockedPeers]);
  useEffect(() => {
    deafenedRef.current = deafened;
  }, [deafened]);
  useEffect(() => {
    sessionRef.current = session;
  }, [session]);
  useEffect(() => {
    onNoticeRef.current = onNotice;
  }, [onNotice]);
  useEffect(() => {
    onVoiceLocalRef.current = onVoiceStateLocalChange;
  }, [onVoiceStateLocalChange]);
  useEffect(() => {
    isMicOnRef.current = isMicOn;
  }, [isMicOn]);

  const hasAnyVoiceBan = useMemo(
    () => Boolean(selfVoiceBanExpiresAt) || members.some((m) => Boolean(m.voiceBanExpiresAt)),
    [selfVoiceBanExpiresAt, members],
  );

  useEffect(() => {
    if (!hasAnyVoiceBan) return;
    const tick = () => setClockNowMs(Date.now());
    const initTimer = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 5000);
    return () => {
      window.clearTimeout(initTimer);
      window.clearInterval(timer);
    };
  }, [hasAnyVoiceBan]);

  const isVoiceBanned = useMemo(
    () => isFutureIsoTimestamp(selfVoiceBanExpiresAt, clockNowMs),
    [selfVoiceBanExpiresAt, clockNowMs],
  );

  const isSelfBlocked = selfVoiceMuted || isVoiceBanned;
  const prevSelfBlockedRef = useRef(isSelfBlocked);
  const isSelfBlockedRef = useRef(isSelfBlocked);

  const voiceAllowed = Boolean(session && voiceCapable && voiceEnabled);
  useLayoutEffect(() => {
    voiceAllowedRef.current = voiceAllowed;
    isSelfBlockedRef.current = isSelfBlocked;
  }, [voiceAllowed, isSelfBlocked]);

  const signalRetryTimersRef = useRef<Set<number>>(new Set());

  useEffect(() => {
    const timers = signalRetryTimersRef.current;
    return () => {
      for (const timerId of timers) {
        window.clearTimeout(timerId);
      }
      timers.clear();
    };
  }, [roomId]);

  const sendSignal = useCallback(
    (targetMemberId: string, type: RoomVoiceSignalType, payload: unknown, attempt = 0) => {
      const dispatch = (retryAttempt: number) => {
        const current = sessionRef.current;
        if (!mountedRef.current || !current || !voiceAllowedRef.current) return;
        const adapter = voiceApiRef.current;
        const sendPromise = adapter
          ? adapter.sendSignal(roomId, current.token, {
              targetMemberId,
              type,
              payload,
            })
          : sendWatchRoomVoiceSignal(roomId, current.token, {
              targetMemberId,
              type,
              payload,
            });
        void sendPromise.catch((err: unknown) => {
          const status =
            err instanceof RoomApiError
              ? err.status
              : typeof err === "object" && err !== null && "status" in err && typeof (err as { status?: unknown }).status === "number"
                ? (err as { status: number }).status
                : 0;
          if (status === 400 || status === 401 || status === 403 || status === 404) {
            return;
          }
          if (mountedRef.current && retryAttempt < 2 && voiceAllowedRef.current) {
            const delayMs = status === 429 ? 1600 * (retryAttempt + 1) : 700 * (retryAttempt + 1);
            const timerId = window.setTimeout(() => {
              signalRetryTimersRef.current.delete(timerId);
              if (!mountedRef.current) return;
              dispatch(retryAttempt + 1);
            }, delayMs);
            signalRetryTimersRef.current.add(timerId);
          }
        });
      };
      dispatch(attempt);
    },
    [roomId],
  );

  const getMesh = useCallback((): RoomVoiceMesh => {
    if (meshRef.current) return meshRef.current;
    const mesh = new RoomVoiceMesh({
      getSelfMemberId: () => sessionRef.current?.memberId ?? null,
      isVoiceAllowed: () => voiceAllowedRef.current,
      getMembers: () => membersRef.current,
      getLocalStream: () => localStreamRef.current,
      createPeerConnection: () => {
        if (typeof RTCPeerConnection === "undefined") return null;
        return new RTCPeerConnection(rtcConfigRef.current) as unknown as RTCPeerConnectionLike;
      },
      waitIceConfig: async () => {
        if (iceConfigPromiseRef.current) {
          await iceConfigPromiseRef.current;
        }
      },
      iceBatchWindowMs: 80,
      sendSignal: (targetMemberId, type, payload) => {
        sendSignal(targetMemberId, type, payload);
      },
      onRemoteStream: (peerMemberId, incomingStream) => {
        setRemoteStreams((prev) =>
          prev[peerMemberId] === incomingStream ? prev : { ...prev, [peerMemberId]: incomingStream },
        );
      },
      onRemoteStreamRemoved: (peerMemberId, removedStream) => {
        setBlockedPeers((prev) => {
          if (!(peerMemberId in prev)) return prev;
          const next = { ...prev };
          delete next[peerMemberId];
          return next;
        });
        setRemoteStreams((prev) => {
          if (!(peerMemberId in prev)) return prev;
          if (removedStream && prev[peerMemberId] !== removedStream) return prev;
          const next = { ...prev };
          delete next[peerMemberId];
          return next;
        });
      },
      onNotice: (text) => {
        onNoticeRef.current?.(text);
      },
      onDiagnosticsChange: (diag) => {
        setVoiceDiagnostics(diag);
      },
      scheduleTimeout: (fn, ms) => window.setTimeout(fn, ms),
      clearTimeoutFn: (id) => window.clearTimeout(id as unknown as number),
    });
    meshRef.current = mesh;
    return mesh;
  }, [sendSignal]);

  useEffect(() => {
    let cancelled = false;
    const p = (
      voiceApiRef.current
        ? voiceApiRef.current.fetchIceConfig(roomId)
        : fetchWatchRoomIceConfig()
    )
      .then((servers) => {
        if (!cancelled && servers.length > 0) {
          rtcConfigRef.current = { iceServers: servers };
        }
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled && voiceAllowedRef.current) {
          getMesh().syncPeers(membersRef.current, true);
        }
      });
    iceConfigPromiseRef.current = p;
    return () => {
      cancelled = true;
    };
  }, [getMesh, roomId]);

  const ensureSharedAudioContext = useCallback((allowCreate: boolean): AudioContext | null => {
    const existing = sharedAudioCtxRef.current;
    if (existing && existing.state !== "closed") {
      if (allowCreate && existing.state === "suspended") {
        void existing
          .resume()
          .then(() => {
            if (mountedRef.current) setAudioCtxVersion((n) => n + 1);
          })
          .catch(() => undefined);
      }
      return existing;
    }
    if (!allowCreate) return null;
    const AudioCtx = getAudioContextConstructor();
    if (!AudioCtx) return null;
    try {
      const ctx = new AudioCtx();
      ctx.onstatechange = () => {
        if (ctx.state === "suspended" && voiceAllowedRef.current && isMicOnRef.current) {
          void ctx.resume().catch(() => undefined);
        }
      };
      sharedAudioCtxRef.current = ctx;
      if (ctx.state === "suspended") {
        void ctx
          .resume()
          .then(() => {
            if (mountedRef.current) setAudioCtxVersion((n) => n + 1);
          })
          .catch(() => undefined);
      } else {
        setAudioCtxVersion((n) => n + 1);
      }
      return ctx;
    } catch {
      return null;
    }
  }, []);

  const cleanupMicPipeline = useCallback(() => {
    if (micTrackCleanupRef.current) {
      micTrackCleanupRef.current();
      micTrackCleanupRef.current = null;
    }
    if (micGateTimerRef.current !== null) {
      window.clearInterval(micGateTimerRef.current);
      micGateTimerRef.current = null;
    }
    if (micSourceNodeRef.current) {
      try {
        micSourceNodeRef.current.disconnect();
      } catch {
        // Bo qua loi ngat ket noi node am thanh.
      }
      micSourceNodeRef.current = null;
    }
    if (micAnalyserRef.current) {
      try {
        micAnalyserRef.current.disconnect();
      } catch {
        // Bo qua loi ngat ket noi analyser.
      }
      micAnalyserRef.current = null;
    }
    const txStream = localStreamRef.current;
    localStreamRef.current = null;
    if (txStream) {
      for (const track of txStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Bo qua loi dung track da ket thuc.
        }
      }
    }
    localSpeakingRef.current = false;
    setMicLevel(0);
  }, []);

  const stopMic = useCallback(
    async (notifyServer = true) => {
      micRequestSeqRef.current += 1;
      cleanupMicPipeline();
      getMesh().disableLocalMic();

      const wasOn = isMicOnRef.current;
      isMicOnRef.current = false;
      setIsMicOn(false);

      const current = sessionRef.current;
      if (current) {
        setSpeakingMemberIds((prev) => {
          if (!(current.memberId in prev)) return prev;
          const next = { ...prev };
          delete next[current.memberId];
          return next;
        });
        onVoiceLocalRef.current?.(current.memberId, false);
        if (notifyServer && wasOn) {
          try {
            const updater = voiceApiRef.current
              ? voiceApiRef.current.updateVoiceState
              : updateWatchRoomVoiceState;
            if (updater) {
              await updater(roomId, current.token, false);
            }
          } catch {
            // Bo qua neu phong da dong hoac token het han.
          }
        }
      }
    },
    [roomId, cleanupMicPipeline, getMesh],
  );

  const unlockAudio = useCallback(() => {
    if (!voiceAllowedRef.current) return;
    ensureSharedAudioContext(true);
    if (Object.keys(blockedPeersRef.current).length === 0) return;
    setBlockedPeers({});
    setAudioUnlockNonce((n) => n + 1);
    for (const [peerId, el] of audioElsRef.current.entries()) {
      const peerMember = membersRef.current.find((m) => m.memberId === peerId);
      const peerBlocked = isMemberVoiceBlocked(peerMember);
      const effectiveMuted = deafenedRef.current || peerBlocked;
      el.volume = 1;
      el.muted = effectiveMuted;
      if (effectiveMuted) continue;
      void el
        .play()
        .then(() => {
          setBlockedPeers((prev) => {
            if (!(peerId in prev)) return prev;
            const next = { ...prev };
            delete next[peerId];
            return next;
          });
        })
        .catch(() => {
          if (!deafenedRef.current) {
            setBlockedPeers((prev) => (prev[peerId] ? prev : { ...prev, [peerId]: true }));
          }
        });
    }
  }, [ensureSharedAudioContext]);

  const attachLocalMeterAndTrackMonitor = useCallback(
    (rawStream: MediaStream, onTrackLost: () => void) => {
      const rawTrack = rawStream.getAudioTracks()[0];
      if (!rawTrack || rawTrack.readyState !== "live") return;
      // Giu rawTrack.enabled = true suot phien mic; loc on do trinh duyet (echoCancellation/noiseSuppression) xu ly de khong ket background tab hay dut NAT UDP.
      rawTrack.enabled = true;

      const handleEnded = () => {
        onTrackLost();
      };
      rawTrack.addEventListener("ended", handleEnded);
      micTrackCleanupRef.current = () => {
        rawTrack.removeEventListener("ended", handleEnded);
      };

      const ctx = ensureSharedAudioContext(true);
      if (!ctx || ctx.state === "closed") {
        return;
      }

      try {
        const srcNode = ctx.createMediaStreamSource(rawStream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        srcNode.connect(analyser);
        micSourceNodeRef.current = srcNode;
        micAnalyserRef.current = analyser;

        const buffer = new Uint8Array(analyser.fftSize);
        let speaking = false;
        let lastSpeechAt = 0;

        micGateTimerRef.current = window.setInterval(() => {
          const activeTrack = localStreamRef.current?.getAudioTracks()[0];
          if (!activeTrack || activeTrack.readyState !== "live") return;
          if (!activeTrack.enabled) {
            activeTrack.enabled = true;
          }
          if (ctx.state !== "running") return;

          analyser.getByteTimeDomainData(buffer);
          let sumSq = 0;
          for (let i = 0; i < buffer.length; i++) {
            const sample = (buffer[i] - 128) / 128;
            sumSq += sample * sample;
          }
          const rms = Math.sqrt(sumSq / buffer.length);
          const now = Date.now();

          const hit = rms >= (speaking ? MIC_SPEAK_CLOSE_RMS : MIC_SPEAK_OPEN_RMS);
          if (hit) {
            lastSpeechAt = now;
            speaking = true;
          } else if (now - lastSpeechAt > MIC_SPEAK_HOLD_MS) {
            speaking = false;
          }

          const rawLevel = Math.min(100, Math.round(Math.sqrt(Math.min(rms / 0.16, 1)) * 100));
          // Luong tu hoa theo nac 5% de giam re-render khong can thiet ma van giu do nhay chi bao noi.
          const visualLevel = rawLevel < 4 ? 0 : Math.min(100, Math.round(rawLevel / 5) * 5);
          setMicLevel((prev) => (prev === visualLevel ? prev : visualLevel));

          if (speaking !== localSpeakingRef.current) {
            localSpeakingRef.current = speaking;
            const memberId = sessionRef.current?.memberId;
            if (memberId) {
              setSpeakingMemberIds((prev) => {
                if (Boolean(prev[memberId]) === speaking) return prev;
                const next = { ...prev };
                if (speaking) next[memberId] = true;
                else delete next[memberId];
                return next;
              });
            }
          }
        }, 150);
      } catch {
        rawTrack.enabled = true;
      }
    },
    [ensureSharedAudioContext],
  );

  const closeSharedAudioCtx = useCallback(() => {
    const ctx = sharedAudioCtxRef.current;
    sharedAudioCtxRef.current = null;
    if (ctx) {
      ctx.onstatechange = null;
      if (ctx.state !== "closed") {
        void ctx.close().catch(() => undefined);
      }
    }
  }, []);

  const handleLocalTrackEndedRef = useRef<() => void>(() => undefined);

  const handleLocalTrackEnded = useCallback(() => {
    if (!mountedRef.current || !isMicOnRef.current) return;
    if (!voiceAllowedRef.current || isSelfBlockedRef.current || micRecoveryUsedRef.current) {
      void stopMic(true);
      setMicError("Micro bị ngắt kết nối hoặc hệ thống thu hồi quyền, vui lòng bật lại.");
      return;
    }
    micRecoveryUsedRef.current = true;
    micTransitioningRef.current = true;
    const seq = ++micRequestSeqRef.current;
    void navigator.mediaDevices
      ?.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      })
      .then(async (nextStream) => {
        if (
          !mountedRef.current ||
          micRequestSeqRef.current !== seq ||
          !isMicOnRef.current ||
          !voiceAllowedRef.current ||
          isSelfBlockedRef.current
        ) {
          for (const t of nextStream.getTracks()) {
            try { t.stop(); } catch { /* Bo qua */ }
          }
          return;
        }
        cleanupMicPipeline();
        localStreamRef.current = nextStream;
        attachLocalMeterAndTrackMonitor(nextStream, () => handleLocalTrackEndedRef.current());
        await getMesh().enableLocalMic(membersRef.current);
      })
      .catch(() => {
        if (mountedRef.current && isMicOnRef.current) {
          void stopMic(true);
          setMicError("Micro bị ngắt kết nối (Bluetooth/OS), vui lòng bật lại.");
        }
      })
      .finally(() => {
        micTransitioningRef.current = false;
        if (mountedRef.current && voiceAllowedRef.current && isMicOnRef.current) {
          getMesh().syncPeers(membersRef.current, false);
        }
      });
  }, [stopMic, cleanupMicPipeline, attachLocalMeterAndTrackMonitor, getMesh]);

  useEffect(() => {
    handleLocalTrackEndedRef.current = handleLocalTrackEnded;
  }, [handleLocalTrackEnded]);

  const toggleMic = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || togglingMic) return;
    setMicError(null);
    unlockAudio();

    if (isMicOnRef.current) {
      setTogglingMic(true);
      try {
        await stopMic(true);
      } finally {
        setTogglingMic(false);
      }
      return;
    }

    if (!voiceCapable) {
      setMicError("Chỉ phòng do VIP hoặc Điều phối viên (Mod) tạo mới hỗ trợ trò chuyện giọng nói.");
      return;
    }
    if (!voiceEnabled) {
      setMicError("Chủ phòng hiện đang tắt tính năng voice của phòng này.");
      return;
    }
    if (selfVoiceMuted) {
      setMicError("Bạn đang bị chủ phòng hoặc Mod tắt mic trong phòng này.");
      return;
    }
    if (isVoiceBanned) {
      setMicError("Tài khoản của bạn đang bị quản trị viên khóa mic tạm thời.");
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setMicError("Trình duyệt hiện tại không hỗ trợ truy cập micro (cần HTTPS).");
      return;
    }

    const seq = ++micRequestSeqRef.current;
    micTransitioningRef.current = true;
    setTogglingMic(true);
    ensureSharedAudioContext(true);

    let acquiredStream: MediaStream | null = null;
    let serverVoiceActivated = false;
    try {
      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
        video: false,
      });
      acquiredStream = rawStream;
      if (
        !mountedRef.current ||
        micRequestSeqRef.current !== seq ||
        !voiceAllowedRef.current ||
        isSelfBlockedRef.current
      ) {
        for (const t of rawStream.getTracks()) {
          try {
            t.stop();
          } catch {
            // Bo qua track da dong.
          }
        }
        return;
      }

      const rawTrack = rawStream.getAudioTracks()[0];
      if (!rawTrack || rawTrack.readyState !== "live") {
        throw new Error("Không tìm thấy luồng âm thanh hợp lệ từ micro.");
      }
      rawTrack.enabled = true;

      const updater = voiceApiRef.current
        ? voiceApiRef.current.updateVoiceState
        : updateWatchRoomVoiceState;
      if (updater) {
        await updater(roomId, current.token, true);
      }
      serverVoiceActivated = true;
      if (
        !mountedRef.current ||
        micRequestSeqRef.current !== seq ||
        !voiceAllowedRef.current ||
        isSelfBlockedRef.current
      ) {
        for (const t of rawStream.getTracks()) {
          try {
            t.stop();
          } catch {
            // Bo qua track da dong.
          }
        }
        if (updater) {
          void updater(roomId, current.token, false).catch(() => undefined);
        }
        return;
      }
      if (rawTrack.readyState !== "live") {
        throw new Error("Luồng micro đã bị ngắt trước khi kết nối.");
      }

      micRecoveryUsedRef.current = false;
      localStreamRef.current = rawStream;
      attachLocalMeterAndTrackMonitor(rawStream, handleLocalTrackEnded);
      isMicOnRef.current = true;
      setIsMicOn(true);
      onVoiceLocalRef.current?.(current.memberId, true);

      await getMesh().enableLocalMic(membersRef.current);
      micTransitioningRef.current = false;
    } catch (err) {
      if (acquiredStream && localStreamRef.current !== acquiredStream) {
        for (const t of acquiredStream.getTracks()) {
          try {
            t.stop();
          } catch {
            // Bo qua track da dong.
          }
        }
      }
      cleanupMicPipeline();
      getMesh().disableLocalMic();
      isMicOnRef.current = false;
      setIsMicOn(false);
      if (serverVoiceActivated) {
        onVoiceLocalRef.current?.(current.memberId, false);
        const updater = voiceApiRef.current
          ? voiceApiRef.current.updateVoiceState
          : updateWatchRoomVoiceState;
        if (updater) {
          void updater(roomId, current.token, false).catch(() => undefined);
        }
      }
      if (err instanceof DOMException) {
        if (err.name === "NotAllowedError" || err.name === "PermissionDeniedError") {
          setMicError("Bạn chưa cấp quyền sử dụng micro trên trình duyệt.");
        } else if (err.name === "NotFoundError") {
          setMicError("Không tìm thấy micro kết nối trên thiết bị này.");
        } else {
          setMicError(`Không bật được micro (${err.name}).`);
        }
      } else {
        setMicError(err instanceof Error ? err.message : "Không thể bật micro lúc này.");
      }
    } finally {
      micTransitioningRef.current = false;
      setTogglingMic(false);
      if (!voiceAllowedRef.current) {
        getMesh().closeAllPeers();
      } else if (mountedRef.current && isMicOnRef.current) {
        // Dong bo lai peer neu co thanh vien vao phong trong luc getUserMedia dang chay.
        getMesh().syncPeers(membersRef.current, false);
      }
    }
  }, [
    roomId,
    togglingMic,
    voiceCapable,
    voiceEnabled,
    selfVoiceMuted,
    isVoiceBanned,
    unlockAudio,
    stopMic,
    ensureSharedAudioContext,
    attachLocalMeterAndTrackMonitor,
    handleLocalTrackEnded,
    cleanupMicPipeline,
    getMesh,
  ]);

  const handleIncomingSignal = useCallback(
    (evt: RoomVoiceSignalEvent) => {
      getMesh().handleIncomingSignal(evt, Boolean(voiceCapable && voiceEnabled));
    },
    [getMesh, voiceCapable, voiceEnabled],
  );

  useEffect(() => {
    if (voiceAllowed) return;
    closeSharedAudioCtx();
  }, [voiceAllowed, closeSharedAudioCtx]);

  useEffect(() => {
    if (!voiceAllowed) return;
    getMesh().flushEarlySignals();
  }, [voiceAllowed, getMesh]);

  useEffect(() => {
    if (!isMicOn) return;
    if (!voiceAllowed || selfVoiceMuted || isVoiceBanned) {
      const timer = window.setTimeout(() => {
        void stopMic(voiceAllowed);
        if (selfVoiceMuted) {
          onNoticeRef.current?.("Mic của bạn đã bị tắt.");
        } else if (isVoiceBanned) {
          onNoticeRef.current?.("Tài khoản đã bị quản trị viên khóa mic.");
        }
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [isMicOn, voiceAllowed, selfVoiceMuted, isVoiceBanned, stopMic]);

  useEffect(() => {
    const wasBlocked = prevSelfBlockedRef.current;
    prevSelfBlockedRef.current = isSelfBlocked;
    if (wasBlocked && !isSelfBlocked && voiceAllowedRef.current) {
      const mesh = getMesh();
      mesh.resetAllPeers();
      mesh.syncPeers(membersRef.current, true);
    }
  }, [isSelfBlocked, voiceAllowed, getMesh]);

  useEffect(() => {
    const selfId = session?.memberId;
    const prevBlocked = prevBlockedPeerMapRef.current;
    const nextBlocked: Record<string, boolean> = {};
    const unblockedIds: string[] = [];

    const prevActive = prevVoiceActiveMapRef.current;
    const nextActive: Record<string, boolean> = {};
    const stoppedIds: string[] = [];

    for (const m of members) {
      if (m.memberId === selfId) continue;
      const blocked = isMemberVoiceBlocked(m, clockNowMs);
      nextBlocked[m.memberId] = blocked;
      if (prevBlocked[m.memberId] === true && !blocked) {
        unblockedIds.push(m.memberId);
      }

      const active = Boolean(m.voiceActive && !blocked);
      nextActive[m.memberId] = active;
      if (prevActive[m.memberId] === true && !active) {
        stoppedIds.push(m.memberId);
      }
    }
    prevBlockedPeerMapRef.current = nextBlocked;
    prevVoiceActiveMapRef.current = nextActive;

    if (!voiceAllowedRef.current) return;
    const mesh = getMesh();
    if (unblockedIds.length > 0) {
      for (const peerId of unblockedIds) {
        mesh.resetPeer(peerId);
      }
      mesh.syncPeers(members, true);
    }
    if (stoppedIds.length > 0 && !isMicOnRef.current) {
      for (const peerId of stoppedIds) {
        mesh.closePeer(peerId);
      }
    }
  }, [members, session, clockNowMs, voiceAllowed, getMesh]);

  useEffect(() => {
    if (micTransitioningRef.current) return;
    getMesh().syncPeers(members, false);
  }, [voiceAllowed, session, members, isMicOn, getMesh]);

  // Dung chung 1 AudioContext duy nhat de phan tich am luong nguoi khac (khong tao/huy theo remoteStreams).
  useEffect(() => {
    const ctx = sharedAudioCtxRef.current;
    const remoteEntries = Object.entries(remoteStreams);
    if (remoteEntries.length === 0 || !ctx || ctx.state === "closed") {
      return;
    }

    const analysers: Array<{
      id: string;
      src: MediaStreamAudioSourceNode;
      analyser: AnalyserNode;
      buffer: Uint8Array<ArrayBuffer>;
    }> = [];

    for (const [id, stream] of remoteEntries) {
      try {
        if (stream.getAudioTracks().length === 0) continue;
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        analysers.push({
          id,
          src,
          analyser,
          buffer: new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount)),
        });
      } catch {
        // Bo qua neu trinh duyet chan phan tich luong am thanh nay.
      }
    }

    if (analysers.length === 0) {
      return;
    }

    const interval = window.setInterval(() => {
      if (ctx.state !== "running") return;
      const next: Record<string, boolean> = {};
      const selfId = sessionRef.current?.memberId;
      for (const item of analysers) {
        item.analyser.getByteTimeDomainData(item.buffer);
        let peak = 0;
        for (let i = 0; i < item.buffer.length; i++) {
          const deviation = Math.abs(item.buffer[i] - 128);
          if (deviation > peak) peak = deviation;
        }
        if (peak >= 4) {
          next[item.id] = true;
        }
      }
      if (isMicOnRef.current && selfId && localSpeakingRef.current) {
        next[selfId] = true;
      }
      setSpeakingMemberIds((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(next);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => Boolean(prev[k]) === Boolean(next[k]))
        ) {
          return prev;
        }
        return next;
      });
    }, 160);

    return () => {
      window.clearInterval(interval);
      for (const item of analysers) {
        try {
          item.src.disconnect();
          item.analyser.disconnect();
        } catch {
          // Bo qua loi ngat ket noi node am thanh.
        }
      }
      setSpeakingMemberIds((prev) => {
        const selfId = sessionRef.current?.memberId;
        if (isMicOnRef.current && selfId && prev[selfId]) {
          if (Object.keys(prev).length === 1) return prev;
          return { [selfId]: true };
        }
        if (Object.keys(prev).length === 0) return prev;
        return {};
      });
    };
  }, [remoteStreams, audioCtxVersion]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      voiceAllowedRef.current = false;
      micRequestSeqRef.current += 1;
      void stopMic(false);
      getMesh().closeAllPeers();
      closeSharedAudioCtx();
    };
  }, [stopMic, getMesh, closeSharedAudioCtx]);

  const activeSpeakerCount = useMemo(
    () => members.filter((m) => m.voiceActive).length,
    [members],
  );

  const audioBlocked = useMemo(() => Object.keys(blockedPeers).length > 0, [blockedPeers]);

  const toggleDeafen = useCallback(() => {
    ensureSharedAudioContext(true);
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafened(next);
    for (const [peerId, el] of audioElsRef.current.entries()) {
      const peerMember = membersRef.current.find((m) => m.memberId === peerId);
      const peerBlocked = isMemberVoiceBlocked(peerMember);
      const effectiveMuted = next || peerBlocked;
      el.volume = 1;
      el.muted = effectiveMuted;
      if (!effectiveMuted) {
        void el
          .play()
          .then(() => {
            setBlockedPeers((b) => {
              if (!(peerId in b)) return b;
              const copy = { ...b };
              delete copy[peerId];
              return copy;
            });
          })
          .catch(() => {
            setBlockedPeers((b) => (b[peerId] ? b : { ...b, [peerId]: true }));
          });
      }
    }
  }, [ensureSharedAudioContext]);

  const clearMicError = useCallback(() => setMicError(null), []);

  const reportAudioBlocked = useCallback((blocked: boolean, memberId = "_default") => {
    setBlockedPeers((prev) => {
      if (blocked) {
        return prev[memberId] ? prev : { ...prev, [memberId]: true };
      }
      if (!(memberId in prev)) return prev;
      const next = { ...prev };
      delete next[memberId];
      return next;
    });
  }, []);

  const registerAudioElement = useCallback((memberId: string, el: HTMLAudioElement | null) => {
    if (el) {
      audioElsRef.current.set(memberId, el);
    } else {
      audioElsRef.current.delete(memberId);
    }
  }, []);

  const reconcilePeers = useCallback(() => {
    getMesh().syncPeers(membersRef.current, true);
  }, [getMesh]);

  return useMemo(
    () => ({
      isMicOn,
      togglingMic,
      deafened,
      audioBlocked,
      audioUnlockNonce,
      micError,
      micLevel,
      speakingMemberIds,
      remoteStreams,
      activeSpeakerCount,
      isVoiceBanned,
      voiceDiagnostics,
      toggleMic,
      toggleDeafen,
      unlockAudio,
      reportAudioBlocked,
      registerAudioElement,
      clearMicError,
      handleIncomingSignal,
      reconcilePeers,
    }),
    [
      isMicOn,
      togglingMic,
      deafened,
      audioBlocked,
      audioUnlockNonce,
      micError,
      micLevel,
      speakingMemberIds,
      remoteStreams,
      activeSpeakerCount,
      isVoiceBanned,
      voiceDiagnostics,
      toggleMic,
      toggleDeafen,
      unlockAudio,
      reportAudioBlocked,
      registerAudioElement,
      clearMicError,
      handleIncomingSignal,
      reconcilePeers,
    ],
  );
}
