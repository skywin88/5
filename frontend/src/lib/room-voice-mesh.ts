import type { RoomMember, RoomVoiceSignalEvent } from "./room";

export interface RTCRtpSenderLike {
  track: MediaStreamTrack | null;
  replaceTrack: (track: MediaStreamTrack | null) => Promise<void>;
}

export interface RTCRtpReceiverLike {
  track: MediaStreamTrack | null;
}

export interface RTCRtpTransceiverLike {
  sender: RTCRtpSenderLike;
  receiver: RTCRtpReceiverLike;
  direction: RTCRtpTransceiverDirection;
  currentDirection: RTCRtpTransceiverDirection | null;
}

export interface RTCPeerConnectionLike {
  signalingState: RTCSignalingState;
  connectionState: RTCPeerConnectionState;
  iceConnectionState: RTCIceConnectionState;
  localDescription: RTCSessionDescriptionInit | null;
  currentRemoteDescription: RTCSessionDescriptionInit | null;
  remoteDescription: RTCSessionDescriptionInit | null;
  onicecandidate: ((event: { candidate: { toJSON?: () => RTCIceCandidateInit } | RTCIceCandidateInit | null }) => void) | null;
  ontrack: ((event: { track: MediaStreamTrack; streams: readonly MediaStream[] }) => void) | null;
  onnegotiationneeded: (() => void) | null;
  onconnectionstatechange: (() => void) | null;
  oniceconnectionstatechange: (() => void) | null;
  getTransceivers: () => RTCRtpTransceiverLike[];
  getSenders: () => RTCRtpSenderLike[];
  addTrack: (track: MediaStreamTrack, ...streams: MediaStream[]) => RTCRtpSenderLike;
  addTransceiver: (
    trackOrKind: MediaStreamTrack | string,
    init?: { direction?: RTCRtpTransceiverDirection; streams?: MediaStream[] },
  ) => RTCRtpTransceiverLike;
  createOffer: () => Promise<RTCSessionDescriptionInit>;
  createAnswer: () => Promise<RTCSessionDescriptionInit>;
  setLocalDescription: (desc?: RTCSessionDescriptionInit) => Promise<void>;
  setRemoteDescription: (desc: RTCSessionDescriptionInit) => Promise<void>;
  addIceCandidate: (candidate?: RTCIceCandidateInit | null) => Promise<void>;
  restartIce: () => void;
  close: () => void;
}

export type MeshTimerHandle = ReturnType<typeof setTimeout> | number;

export interface PeerEntry {
  peerId: string;
  pc: RTCPeerConnectionLike;
  makingOffer: boolean;
  ignoreOffer: boolean;
  suppressNegotiation: boolean;
  pendingNegotiation: boolean;
  polite: boolean;
  remoteStream: MediaStream | null;
  pendingIce: RTCIceCandidateInit[];
  iceOutbox: RTCIceCandidateInit[];
  iceOutboxTimer: MeshTimerHandle | null;
  disconnectTimer: MeshTimerHandle | null;
  iceRestarts: number;
  transportStatus: "new" | "connecting" | "connected" | "disconnected" | "failed";
}

export interface VoiceMeshDiagnostics {
  totalPeers: number;
  connectedPeers: number;
  connectingPeers: number;
  failedPeers: number;
  natWarning: boolean;
}

export interface SyncTrackResult {
  needNegotiate: boolean;
  hadSenderTrack: boolean;
  prevDirection: RTCRtpTransceiverDirection | null;
}

export interface RoomVoiceMeshOptions {
  getSelfMemberId: () => string | null;
  isVoiceAllowed: () => boolean;
  getMembers?: () => RoomMember[];
  getLocalStream: () => MediaStream | null;
  createPeerConnection: () => RTCPeerConnectionLike | null;
  createMediaStream?: (tracks: MediaStreamTrack[]) => MediaStream;
  waitIceConfig?: () => Promise<void>;
  sendSignal: (targetMemberId: string, type: "offer" | "answer" | "ice" | "ice_batch", payload: unknown) => void;
  onRemoteStream: (peerMemberId: string, stream: MediaStream, track: MediaStreamTrack) => void;
  onRemoteStreamRemoved: (peerMemberId: string, stream: MediaStream | null) => void;
  onNotice?: (text: string) => void;
  onDiagnosticsChange?: (diagnostics: VoiceMeshDiagnostics) => void;
  disconnectGraceMs?: number;
  iceBatchWindowMs?: number;
  scheduleTimeout?: (fn: () => void, ms: number) => MeshTimerHandle;
  clearTimeoutFn?: (id: MeshTimerHandle) => void;
}

export function isMemberVoiceBlocked(
  member: Pick<RoomMember, "voiceMuted" | "voiceBanExpiresAt"> | undefined,
  nowMs = Date.now(),
): boolean {
  if (!member) return false;
  if (member.voiceMuted) return true;
  if (member.voiceBanExpiresAt && member.voiceBanExpiresAt.trim()) {
    const parsed = Date.parse(member.voiceBanExpiresAt);
    if (Number.isFinite(parsed) && parsed > nowMs) return true;
  }
  return false;
}

/**
 * Dong bo track micro cuc bo len audio transceiver cua mot peer:
 * - Khi bat mic tu trang thai chua gui (!hadSenderTrack hoac direction !== "sendrecv") -> bat buoc needNegotiate = true.
 * - Khi tat mic -> replaceTrack(null) + direction = "recvonly".
 */
export async function syncLocalTrackOnPeer(
  pc: RTCPeerConnectionLike,
  localStream: MediaStream | null,
): Promise<SyncTrackResult> {
  const track = localStream?.getAudioTracks()[0] ?? null;
  const audioTransceiver = pc
    .getTransceivers()
    .find(
      (t) =>
        t.sender.track?.kind === "audio" ||
        t.receiver.track?.kind === "audio" ||
        t.sender.track === null,
    );

  if (audioTransceiver) {
    const hadSenderTrack = Boolean(audioTransceiver.sender.track);
    const prevDirection = audioTransceiver.direction;
    const desiredDirection: RTCRtpTransceiverDirection = track ? "sendrecv" : "recvonly";
    if (audioTransceiver.direction !== desiredDirection) {
      audioTransceiver.direction = desiredDirection;
    }
    if (audioTransceiver.sender.track !== track) {
      await audioTransceiver.sender.replaceTrack(track).catch(() => undefined);
    }
    if (!track) {
      return { needNegotiate: false, hadSenderTrack, prevDirection };
    }
    const alreadyNegotiatingSendrecv =
      pc.signalingState === "have-local-offer" && hadSenderTrack && prevDirection === "sendrecv";
    const needNegotiate =
      !alreadyNegotiatingSendrecv &&
      (!hadSenderTrack ||
        prevDirection !== "sendrecv" ||
        (audioTransceiver.currentDirection !== "sendrecv" &&
          audioTransceiver.currentDirection !== "sendonly"));
    return { needNegotiate, hadSenderTrack, prevDirection };
  }

  if (track && localStream) {
    pc.addTrack(track, localStream);
    return { needNegotiate: true, hadSenderTrack: false, prevDirection: null };
  }

  return { needNegotiate: false, hadSenderTrack: false, prevDirection: null };
}

/**
 * State machine thuan quan ly WebRTC Mesh (hang doi tuan tu theo peer, xu ly glare Perfect Negotiation,
 * rollback giu track local, ICE candidate queue, va phuc hoi ket noi khi mat mang/NAT).
 */
export class RoomVoiceMesh {
  private readonly peers = new Map<string, PeerEntry>();
  private readonly peerQueues = new Map<string, Promise<void>>();
  private readonly earlySignals: RoomVoiceSignalEvent[] = [];
  private readonly opts: RoomVoiceMeshOptions;
  private readonly disconnectGraceMs: number;
  private readonly iceBatchWindowMs: number;
  private readonly scheduleTimeout: (fn: () => void, ms: number) => MeshTimerHandle;
  private readonly clearTimeoutFn: (id: MeshTimerHandle) => void;

  constructor(options: RoomVoiceMeshOptions) {
    this.opts = options;
    this.disconnectGraceMs = options.disconnectGraceMs ?? 3000;
    this.iceBatchWindowMs = Math.max(0, options.iceBatchWindowMs ?? 0);
    this.scheduleTimeout = options.scheduleTimeout ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimeoutFn = options.clearTimeoutFn ?? ((id) => clearTimeout(id as ReturnType<typeof setTimeout>));
  }

  getPeerEntries(): ReadonlyMap<string, PeerEntry> {
    return this.peers;
  }

  getEarlySignalCount(): number {
    return this.earlySignals.length;
  }

  getDiagnostics(): VoiceMeshDiagnostics {
    let connectedPeers = 0;
    let connectingPeers = 0;
    let failedPeers = 0;
    for (const entry of this.peers.values()) {
      if (entry.transportStatus === "connected") {
        connectedPeers += 1;
      } else if (entry.transportStatus === "failed") {
        failedPeers += 1;
      } else if (
        entry.transportStatus === "connecting" ||
        entry.transportStatus === "disconnected" ||
        entry.transportStatus === "new"
      ) {
        connectingPeers += 1;
      }
    }
    return {
      totalPeers: this.peers.size,
      connectedPeers,
      connectingPeers,
      failedPeers,
      natWarning: failedPeers > 0,
    };
  }

  private emitDiagnostics(): void {
    this.opts.onDiagnosticsChange?.(this.getDiagnostics());
  }

  enqueuePeerTask(peerMemberId: string, task: () => Promise<void>): Promise<void> {
    const prev = this.peerQueues.get(peerMemberId) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(task);
    this.peerQueues.set(peerMemberId, next);
    void next.finally(() => {
      if (this.peerQueues.get(peerMemberId) === next) {
        this.peerQueues.delete(peerMemberId);
      }
    });
    return next;
  }

  closePeer(peerMemberId: string): void {
    const entry = this.peers.get(peerMemberId);
    if (!entry) return;
    this.peers.delete(peerMemberId);
    if (entry.disconnectTimer !== null) {
      this.clearTimeoutFn(entry.disconnectTimer);
      entry.disconnectTimer = null;
    }
    if (entry.iceOutboxTimer !== null) {
      this.clearTimeoutFn(entry.iceOutboxTimer);
      entry.iceOutboxTimer = null;
    }
    entry.iceOutbox.length = 0;
    const prevStream = entry.remoteStream;
    entry.remoteStream = null;
    try {
      entry.pc.onnegotiationneeded = null;
      entry.pc.onicecandidate = null;
      entry.pc.ontrack = null;
      entry.pc.onconnectionstatechange = null;
      entry.pc.oniceconnectionstatechange = null;
      entry.pc.close();
    } catch {
      // Bo qua loi dong RTCPeerConnection da ngat.
    }
    this.opts.onRemoteStreamRemoved(peerMemberId, prevStream);
    this.emitDiagnostics();
  }

  closeAllPeers(): void {
    for (const id of Array.from(this.peers.keys())) {
      this.closePeer(id);
    }
    this.earlySignals.length = 0;
  }

  resetPeer(peerMemberId: string): void {
    this.closePeer(peerMemberId);
  }

  resetAllPeers(): void {
    this.closeAllPeers();
  }

  private async negotiateWithPeer(peerMemberId: string, entry: PeerEntry): Promise<void> {
    if (!this.opts.isVoiceAllowed() || this.peers.get(peerMemberId) !== entry) {
      return;
    }
    const { pc } = entry;
    if (entry.makingOffer || pc.signalingState !== "stable") {
      entry.pendingNegotiation = true;
      return;
    }
    try {
      entry.makingOffer = true;
      entry.pendingNegotiation = false;
      const offer = await pc.createOffer();
      if (
        !this.opts.isVoiceAllowed() ||
        pc.signalingState !== "stable" ||
        this.peers.get(peerMemberId) !== entry
      ) {
        return;
      }
      await pc.setLocalDescription(offer);
      if (pc.localDescription) {
        this.opts.sendSignal(peerMemberId, "offer", pc.localDescription);
      }
    } catch {
      // Perfect Negotiation xu ly va cham dong thoi.
    } finally {
      entry.makingOffer = false;
    }
  }

  ensurePeer(peerMemberId: string): PeerEntry | null {
    const existing = this.peers.get(peerMemberId);
    if (existing) {
      if (existing.pc.connectionState !== "closed") {
        return existing;
      }
      this.closePeer(peerMemberId);
    }

    const selfId = this.opts.getSelfMemberId();
    if (!selfId || peerMemberId === selfId) return null;

    const pc = this.opts.createPeerConnection();
    if (!pc) return null;

    const entry: PeerEntry = {
      peerId: peerMemberId,
      pc,
      makingOffer: false,
      ignoreOffer: false,
      suppressNegotiation: true,
      pendingNegotiation: false,
      polite: selfId > peerMemberId,
      remoteStream: null,
      pendingIce: [],
      iceOutbox: [],
      iceOutboxTimer: null,
      disconnectTimer: null,
      iceRestarts: 0,
      transportStatus: "new",
    };
    this.peers.set(peerMemberId, entry);

    const stream = this.opts.getLocalStream();
    const track = stream?.getAudioTracks()[0] ?? null;
    try {
      if (track && stream) {
        pc.addTrack(track, stream);
      } else {
        pc.addTransceiver("audio", { direction: "recvonly" });
      }
    } finally {
      queueMicrotask(() => {
        if (this.peers.get(peerMemberId) === entry) {
          entry.suppressNegotiation = false;
        }
      });
    }

    const flushIceOutbox = () => {
      if (entry.iceOutboxTimer !== null) {
        this.clearTimeoutFn(entry.iceOutboxTimer);
        entry.iceOutboxTimer = null;
      }
      if (this.peers.get(peerMemberId) !== entry || entry.iceOutbox.length === 0) {
        entry.iceOutbox.length = 0;
        return;
      }
      const batch = entry.iceOutbox.splice(0, 24);
      if (batch.length === 1) {
        this.opts.sendSignal(peerMemberId, "ice", batch[0]);
      } else {
        this.opts.sendSignal(peerMemberId, "ice_batch", { candidates: batch });
      }
      if (entry.iceOutbox.length > 0 && entry.iceOutboxTimer === null) {
        entry.iceOutboxTimer = this.scheduleTimeout(flushIceOutbox, this.iceBatchWindowMs);
      }
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate) {
        if (entry.iceOutbox.length > 0) flushIceOutbox();
        return;
      }
      const candidateInit =
        typeof (event.candidate as { toJSON?: () => RTCIceCandidateInit }).toJSON === "function"
          ? (event.candidate as { toJSON: () => RTCIceCandidateInit }).toJSON()
          : (event.candidate as RTCIceCandidateInit);
      if (this.iceBatchWindowMs <= 0) {
        this.opts.sendSignal(peerMemberId, "ice", candidateInit);
        return;
      }
      entry.iceOutbox.push(candidateInit);
      if (entry.iceOutbox.length >= 20) {
        flushIceOutbox();
      } else if (entry.iceOutboxTimer === null) {
        entry.iceOutboxTimer = this.scheduleTimeout(flushIceOutbox, this.iceBatchWindowMs);
      }
    };

    pc.ontrack = (event) => {
      const incomingStream =
        event.streams[0] ??
        (this.opts.createMediaStream
          ? this.opts.createMediaStream([event.track])
          : new MediaStream([event.track]));
      entry.remoteStream = incomingStream;
      this.opts.onRemoteStream(peerMemberId, incomingStream, event.track);
      event.track.onended = () => {
        if (entry.remoteStream === incomingStream) {
          entry.remoteStream = null;
          this.opts.onRemoteStreamRemoved(peerMemberId, incomingStream);
        }
      };
    };

    pc.onnegotiationneeded = () => {
      if (entry.suppressNegotiation) return;
      void this.enqueuePeerTask(peerMemberId, async () => {
        const currentEntry = this.peers.get(peerMemberId);
        if (!currentEntry || currentEntry !== entry || currentEntry.suppressNegotiation) return;
        await this.negotiateWithPeer(peerMemberId, currentEntry);
      });
    };

    const scheduleRecovery = () => {
      if (!this.opts.isVoiceAllowed() || this.peers.get(peerMemberId) !== entry) return;
      if (entry.iceRestarts < 2) {
        entry.iceRestarts += 1;
        entry.transportStatus = "connecting";
        this.emitDiagnostics();
        void this.enqueuePeerTask(peerMemberId, async () => {
          if (this.peers.get(peerMemberId) !== entry || !this.opts.isVoiceAllowed()) return;
          try {
            pc.restartIce();
            await this.negotiateWithPeer(peerMemberId, entry);
          } catch {
            entry.transportStatus = "failed";
            this.emitDiagnostics();
          }
        });
        return;
      }
      entry.transportStatus = "failed";
      this.emitDiagnostics();
      this.opts.onNotice?.(
        "Kết nối thoại với một thành viên bị chặn bởi NAT hoặc thiếu TURN server.",
      );
    };

    const handleTransportState = () => {
      const conn = pc.connectionState;
      const ice = pc.iceConnectionState;
      if (conn === "connected" || ice === "connected" || ice === "completed") {
        entry.iceRestarts = 0;
        if (entry.disconnectTimer !== null) {
          this.clearTimeoutFn(entry.disconnectTimer);
          entry.disconnectTimer = null;
        }
        if (entry.transportStatus !== "connected") {
          entry.transportStatus = "connected";
          this.emitDiagnostics();
        }
        return;
      }
      if (conn === "failed" || ice === "failed") {
        if (entry.disconnectTimer !== null) {
          this.clearTimeoutFn(entry.disconnectTimer);
          entry.disconnectTimer = null;
        }
        scheduleRecovery();
        return;
      }
      if (conn === "disconnected" || ice === "disconnected") {
        entry.transportStatus = "disconnected";
        this.emitDiagnostics();
        if (entry.disconnectTimer === null) {
          entry.disconnectTimer = this.scheduleTimeout(() => {
            entry.disconnectTimer = null;
            if (
              this.peers.get(peerMemberId) === entry &&
              (pc.connectionState === "disconnected" ||
                pc.connectionState === "failed" ||
                pc.iceConnectionState === "disconnected" ||
                pc.iceConnectionState === "failed")
            ) {
              scheduleRecovery();
            }
          }, this.disconnectGraceMs);
        }
        return;
      }
      if (conn === "connecting" || ice === "checking") {
        if (entry.transportStatus !== "connecting") {
          entry.transportStatus = "connecting";
          this.emitDiagnostics();
        }
      }
    };

    pc.onconnectionstatechange = handleTransportState;
    pc.oniceconnectionstatechange = handleTransportState;
    this.emitDiagnostics();
    return entry;
  }

  private async drainPendingIce(entry: PeerEntry): Promise<void> {
    while (entry.pendingIce.length > 0) {
      const candidate = entry.pendingIce.shift();
      if (candidate) {
        await entry.pc.addIceCandidate(candidate).catch(() => undefined);
      }
    }
  }

  private async applyIncomingIce(
    entry: PeerEntry,
    pc: RTCPeerConnectionLike,
    candidate: RTCIceCandidateInit | null,
  ): Promise<void> {
    if (!candidate || typeof candidate !== "object" || typeof candidate.candidate !== "string") {
      return;
    }
    if (pc.remoteDescription) {
      await pc.addIceCandidate(candidate).catch(() => undefined);
    } else {
      if (entry.pendingIce.length >= 64) {
        entry.pendingIce.shift();
      }
      entry.pendingIce.push(candidate);
    }
  }

  async processIncomingSignal(evt: RoomVoiceSignalEvent): Promise<void> {
    const selfId = this.opts.getSelfMemberId();
    if (!selfId || !this.opts.isVoiceAllowed() || evt.fromMemberId === selfId) return;
    if (this.opts.waitIceConfig) {
      await this.opts.waitIceConfig();
    }
    if (!this.opts.isVoiceAllowed()) return;

    const membersList = this.opts.getMembers?.();
    const senderMember = membersList?.find((m) => m.memberId === evt.fromMemberId);
    if (membersList && !senderMember && !this.peers.has(evt.fromMemberId)) {
      return;
    }

    if (evt.type === "offer" || evt.type === "answer") {
      const desc = evt.payload as RTCSessionDescriptionInit | null;
      if (
        !desc ||
        typeof desc !== "object" ||
        desc.type !== evt.type ||
        typeof desc.sdp !== "string"
      ) {
        return;
      }
    } else if (evt.type === "ice") {
      const candidate = evt.payload as RTCIceCandidateInit | null;
      if (
        !candidate ||
        typeof candidate !== "object" ||
        typeof candidate.candidate !== "string"
      ) {
        return;
      }
    } else if (evt.type === "ice_batch") {
      const batchPayload = evt.payload as { candidates?: unknown } | null;
      if (
        !batchPayload ||
        typeof batchPayload !== "object" ||
        !Array.isArray(batchPayload.candidates) ||
        batchPayload.candidates.length === 0 ||
        batchPayload.candidates.length > 32
      ) {
        return;
      }
    } else {
      return;
    }

    let entry = this.ensurePeer(evt.fromMemberId);
    if (!entry) return;
    let { pc } = entry;

    try {
      if (evt.type === "offer" || evt.type === "answer") {
        const desc = evt.payload as RTCSessionDescriptionInit;

        if (evt.type === "offer") {
          const offerCollision = entry.makingOffer || pc.signalingState !== "stable";
          entry.ignoreOffer = !entry.polite && offerCollision;
          if (entry.ignoreOffer) return;

          try {
            if (offerCollision && pc.signalingState !== "stable") {
              await pc.setLocalDescription({ type: "rollback" }).catch(() => undefined);
            }
            await pc.setRemoteDescription(desc);
          } catch {
            // Peer cu co the bi lech SDP/DTLS sau khi ben kia reset ket noi -> tao peer moi sach va thu lai 1 lan.
            if (this.peers.get(evt.fromMemberId) !== entry) return;
            this.closePeer(evt.fromMemberId);
            const freshEntry = this.ensurePeer(evt.fromMemberId);
            if (!freshEntry) return;
            entry = freshEntry;
            pc = freshEntry.pc;
            await pc.setRemoteDescription(desc);
          }
          await this.drainPendingIce(entry);

          entry.suppressNegotiation = true;
          try {
            // Luon dong bo lai track cuc bo truoc createAnswer de sau rollback van giu duoc mic.
            await syncLocalTrackOnPeer(pc, this.opts.getLocalStream());
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            if (pc.localDescription) {
              this.opts.sendSignal(evt.fromMemberId, "answer", pc.localDescription);
            }
          } finally {
            queueMicrotask(() => {
              if (this.peers.get(evt.fromMemberId) === entry) {
                entry.suppressNegotiation = false;
              }
            });
          }

          if (entry.pendingNegotiation && this.opts.isVoiceAllowed()) {
            entry.pendingNegotiation = false;
            await this.negotiateWithPeer(evt.fromMemberId, entry);
          }
        } else {
          // Reset ignoreOffer khi nhan answer tu peer kia de khong ket bo ICE sau glare collision.
          entry.ignoreOffer = false;
          if (pc.signalingState !== "have-local-offer") return;
          await pc.setRemoteDescription(desc);
          await this.drainPendingIce(entry);
          if (entry.pendingNegotiation && this.opts.isVoiceAllowed()) {
            entry.pendingNegotiation = false;
            await this.negotiateWithPeer(evt.fromMemberId, entry);
          }
        }
      } else if (evt.type === "ice") {
        if (entry.ignoreOffer) return;
        await this.applyIncomingIce(entry, pc, evt.payload as RTCIceCandidateInit | null);
      } else if (evt.type === "ice_batch") {
        if (entry.ignoreOffer) return;
        const batchPayload = evt.payload as { candidates?: RTCIceCandidateInit[] } | null;
        if (!batchPayload || !Array.isArray(batchPayload.candidates)) return;
        for (const candidate of batchPayload.candidates) {
          await this.applyIncomingIce(entry, pc, candidate ?? null);
        }
      }
    } catch {
      // Bo qua goi tin WebRTC loi hoac qua han.
    }
  }

  handleIncomingSignal(evt: RoomVoiceSignalEvent, canQueueEarly: boolean): void {
    const selfId = this.opts.getSelfMemberId();
    if (!selfId || evt.fromMemberId === selfId) return;
    if (!this.opts.isVoiceAllowed()) {
      if (canQueueEarly && this.earlySignals.length < 64) {
        this.earlySignals.push(evt);
      }
      return;
    }
    void this.enqueuePeerTask(evt.fromMemberId, () => this.processIncomingSignal(evt));
  }

  flushEarlySignals(): void {
    if (!this.opts.isVoiceAllowed() || this.earlySignals.length === 0) return;
    const queued = this.earlySignals.splice(0, this.earlySignals.length);
    for (const sig of queued) {
      void this.enqueuePeerTask(sig.fromMemberId, () => this.processIncomingSignal(sig));
    }
  }

  async enableLocalMic(members: RoomMember[]): Promise<void> {
    const selfId = this.opts.getSelfMemberId();
    if (!selfId || !this.opts.isVoiceAllowed()) return;

    const targetIds = new Set<string>(this.peers.keys());
    for (const member of members) {
      if (member.online && member.memberId !== selfId) {
        targetIds.add(member.memberId);
      }
    }

    const tasks: Promise<void>[] = [];
    for (const peerId of targetIds) {
      if (peerId === selfId) continue;
      tasks.push(
        this.enqueuePeerTask(peerId, async () => {
          const initialStream = this.opts.getLocalStream();
          if (!this.opts.isVoiceAllowed() || !initialStream || initialStream.getAudioTracks().length === 0) {
            return;
          }
          if (this.opts.waitIceConfig) {
            await this.opts.waitIceConfig();
          }
          const localStream = this.opts.getLocalStream();
          const localTrack = localStream?.getAudioTracks()[0];
          if (!this.opts.isVoiceAllowed() || !localStream || !localTrack || localTrack.readyState !== "live") {
            return;
          }

          let entry = this.ensurePeer(peerId);
          if (!entry) return;
          const hasStoppedAudio = entry.pc
            .getTransceivers()
            .some(
              (t) =>
                (t.sender.track?.kind === "audio" || t.receiver.track?.kind === "audio" || t.sender.track === null) &&
                (t.direction === "stopped" || t.currentDirection === "stopped"),
            );
          if (
            entry.pc.connectionState === "failed" ||
            entry.pc.connectionState === "closed" ||
            entry.pc.iceConnectionState === "failed" ||
            hasStoppedAudio
          ) {
            this.resetPeer(peerId);
            entry = this.ensurePeer(peerId);
            if (!entry) return;
          }

          entry.suppressNegotiation = true;
          let needNegotiate = false;
          try {
            const syncRes = await syncLocalTrackOnPeer(entry.pc, localStream);
            needNegotiate = syncRes.needNegotiate;
          } finally {
            // Doi release sang microtask giong ensurePeer/syncPeers de tranh double negotiationneeded.
            queueMicrotask(() => {
              if (this.peers.get(peerId) === entry) {
                entry.suppressNegotiation = false;
              }
            });
          }

          if (needNegotiate || !entry.pc.currentRemoteDescription) {
            await this.negotiateWithPeer(peerId, entry);
          }
        }),
      );
    }
    await Promise.all(tasks);
  }

  disableLocalMic(): void {
    for (const entry of this.peers.values()) {
      for (const sender of entry.pc.getSenders()) {
        if (sender.track?.kind === "audio") {
          void sender.replaceTrack(null).catch(() => undefined);
        }
      }
    }
    // Dong toan bo peer cu de tranh ket transceiver/track khi bi cam hoac tat mic, sau do noi lai recvonly cho nguoi dang noi.
    this.closeAllPeers();
    const members = this.opts.getMembers?.();
    if (members && this.opts.isVoiceAllowed()) {
      this.syncPeers(members, true);
    }
  }

  syncPeers(members: RoomMember[], forceOfferMissing = false): void {
    const selfId = this.opts.getSelfMemberId();
    if (!this.opts.isVoiceAllowed() || !selfId) {
      this.closeAllPeers();
      return;
    }

    const hasLocalMic = Boolean(this.opts.getLocalStream()?.getAudioTracks().length);
    const presentIds = new Set<string>();

    for (const m of members) {
      if (m.memberId === selfId) continue;
      presentIds.add(m.memberId);
      const existing = this.peers.has(m.memberId);
      if (!m.online && !existing) continue;

      const peerVoiceActive = Boolean(m.voiceActive && !isMemberVoiceBlocked(m));
      if (hasLocalMic || peerVoiceActive || existing) {
        void this.enqueuePeerTask(m.memberId, async () => {
          if (!this.opts.isVoiceAllowed()) return;
          if (this.opts.waitIceConfig) {
            await this.opts.waitIceConfig();
          }
          if (!this.opts.isVoiceAllowed()) return;

          let entry = this.ensurePeer(m.memberId);
          if (!entry) return;
          if (
            entry.pc.connectionState === "failed" ||
            entry.pc.iceConnectionState === "failed" ||
            entry.transportStatus === "failed"
          ) {
            this.resetPeer(m.memberId);
            entry = this.ensurePeer(m.memberId);
            if (!entry) return;
          }

          const activeStream = this.opts.getLocalStream();
          const micActive = Boolean(activeStream?.getAudioTracks().length);
          let needTrackNegotiate = false;

          entry.suppressNegotiation = true;
          try {
            if (micActive) {
              const res = await syncLocalTrackOnPeer(entry.pc, activeStream);
              needTrackNegotiate = res.needNegotiate;
            }
          } finally {
            queueMicrotask(() => {
              if (this.peers.get(m.memberId) === entry) {
                entry.suppressNegotiation = false;
              }
            });
          }

          const needInitialOffer =
            m.online &&
            !entry.pc.currentRemoteDescription &&
            entry.pc.signalingState === "stable" &&
            (forceOfferMissing || !entry.polite || micActive);

          if (needTrackNegotiate || needInitialOffer) {
            await this.negotiateWithPeer(m.memberId, entry);
          }
        });
      }
    }

    for (const existingPeerId of Array.from(this.peers.keys())) {
      if (!presentIds.has(existingPeerId)) {
        this.closePeer(existingPeerId);
      }
    }
  }
}
