import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";

import type { RoomMember, RoomVoiceSignalEvent } from "../src/lib/room";
import type {
  RTCPeerConnectionLike,
  RTCRtpSenderLike,
  RTCRtpTransceiverLike,
} from "../src/lib/room-voice-mesh";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

const registerHooks = (nodeModule as unknown as { registerHooks?: RegisterHooksFn }).registerHooks;
if (registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !/\.[a-z0-9]+$/i.test(specifier)
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
}

const { RoomVoiceMesh, isMemberVoiceBlocked, syncLocalTrackOnPeer } = await import(
  "../src/lib/room-voice-mesh"
);

class MockMediaStreamTrack {
  readonly id: string;
  readonly kind = "audio";
  readyState: MediaStreamTrackState = "live";
  enabled = true;
  onended: (() => void) | null = null;

  constructor(id: string) {
    this.id = id;
  }

  stop() {
    this.readyState = "ended";
    this.onended?.();
  }
}

class MockMediaStream {
  readonly id: string;
  private tracks: MockMediaStreamTrack[];

  constructor(tracks: MockMediaStreamTrack[] = []) {
    this.id = `stream-${Math.random().toString(36).slice(2, 8)}`;
    this.tracks = [...tracks];
  }

  getAudioTracks(): MediaStreamTrack[] {
    return this.tracks as unknown as MediaStreamTrack[];
  }

  getTracks(): MediaStreamTrack[] {
    return this.tracks as unknown as MediaStreamTrack[];
  }
}

interface MockSdp {
  type: RTCSdpType;
  sdp: string;
  direction: RTCRtpTransceiverDirection;
  hasTrack: boolean;
}

class MockRTCPeerConnection implements RTCPeerConnectionLike {
  signalingState: RTCSignalingState = "stable";
  connectionState: RTCPeerConnectionState = "new";
  iceConnectionState: RTCIceConnectionState = "new";
  localDescription: RTCSessionDescriptionInit | null = null;
  currentRemoteDescription: RTCSessionDescriptionInit | null = null;
  remoteDescription: RTCSessionDescriptionInit | null = null;
  onicecandidate: RTCPeerConnectionLike["onicecandidate"] = null;
  ontrack: RTCPeerConnectionLike["ontrack"] = null;
  onnegotiationneeded: (() => void) | null = null;
  onconnectionstatechange: (() => void) | null = null;
  oniceconnectionstatechange: (() => void) | null = null;

  private transceivers: Array<{
    sender: RTCRtpSenderLike;
    receiver: { track: MediaStreamTrack | null };
    direction: RTCRtpTransceiverDirection;
    currentDirection: RTCRtpTransceiverDirection | null;
    savedBeforeOffer?: { direction: RTCRtpTransceiverDirection; track: MediaStreamTrack | null };
  }> = [];

  offeredDirections: RTCRtpTransceiverDirection[] = [];
  answeredDirections: RTCRtpTransceiverDirection[] = [];
  iceRestartCount = 0;
  receivedIceCandidates: RTCIceCandidateInit[] = [];
  closed = false;
  blockIce = false;

  getTransceivers(): RTCRtpTransceiverLike[] {
    return this.transceivers;
  }

  getSenders(): RTCRtpSenderLike[] {
    return this.transceivers.map((t) => t.sender);
  }

  addTrack(track: MediaStreamTrack): RTCRtpSenderLike {
    const t = this.addTransceiver(track, { direction: "sendrecv" });
    t.sender.track = track;
    return t.sender;
  }

  addTransceiver(
    trackOrKind: MediaStreamTrack | string,
    init?: { direction?: RTCRtpTransceiverDirection },
  ): RTCRtpTransceiverLike {
    const initialTrack = typeof trackOrKind === "string" ? null : trackOrKind;
    const sender: RTCRtpSenderLike = {
      track: initialTrack,
      replaceTrack: async (nextTrack) => {
        sender.track = nextTrack;
      },
    };
    const transceiver = {
      sender,
      receiver: { track: null as MediaStreamTrack | null },
      direction: init?.direction ?? "sendrecv",
      currentDirection: null as RTCRtpTransceiverDirection | null,
    };
    this.transceivers.push(transceiver);
    queueMicrotask(() => {
      if (!this.closed) this.onnegotiationneeded?.();
    });
    return transceiver;
  }

  private getPrimaryTransceiver() {
    return this.transceivers[0] ?? null;
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    const t = this.getPrimaryTransceiver();
    const dir = t?.direction ?? "recvonly";
    const sdpObj: MockSdp = {
      type: "offer",
      sdp: `v=0\na=${dir}`,
      direction: dir,
      hasTrack: Boolean(t?.sender.track),
    };
    return sdpObj;
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    const t = this.getPrimaryTransceiver();
    const remote = this.remoteDescription as MockSdp | null;
    let dir: RTCRtpTransceiverDirection = t?.direction ?? "recvonly";
    if (remote?.direction === "recvonly" && dir === "sendrecv") {
      dir = "sendonly";
    }
    return {
      type: "answer",
      sdp: `v=0\na=${dir}`,
      direction: dir,
      hasTrack: Boolean(t?.sender.track),
    } as MockSdp;
  }

  async setLocalDescription(desc?: RTCSessionDescriptionInit): Promise<void> {
    if (desc?.type === "rollback") {
      this.signalingState = "stable";
      this.localDescription = null;
      const t = this.getPrimaryTransceiver();
      if (t?.savedBeforeOffer) {
        t.direction = t.savedBeforeOffer.direction;
        t.sender.track = t.savedBeforeOffer.track;
        delete t.savedBeforeOffer;
      }
      return;
    }

    const mock = desc as MockSdp;
    const t = this.getPrimaryTransceiver();
    if (mock.type === "offer") {
      if (t) {
        t.savedBeforeOffer = { direction: t.direction, track: t.sender.track };
      }
      this.localDescription = mock;
      this.signalingState = "have-local-offer";
      this.offeredDirections.push(mock.direction);
      this.onicecandidate?.({
        candidate: {
          toJSON: () => ({ candidate: "candidate:1 1 udp 1 127.0.0.1 9999 typ host" }),
        },
      });
    } else if (mock.type === "answer") {
      this.localDescription = mock;
      this.signalingState = "stable";
      this.answeredDirections.push(mock.direction);
      if (t) {
        t.currentDirection = mock.direction;
        delete t.savedBeforeOffer;
      }
      this.connectionState = this.blockIce ? "failed" : "connected";
      this.iceConnectionState = this.blockIce ? "failed" : "connected";
      this.onconnectionstatechange?.();
      this.oniceconnectionstatechange?.();
    }
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit): Promise<void> {
    if (this.closed) {
      throw new Error("RTCPeerConnection is closed");
    }
    const mock = desc as MockSdp;
    this.remoteDescription = mock;
    if (mock.type === "offer") {
      if (this.signalingState === "have-local-offer") {
        this.signalingState = "stable";
      }
      this.signalingState = "have-remote-offer";
      this.currentRemoteDescription = mock;
      let t = this.getPrimaryTransceiver();
      if (!t) {
        t = this.addTransceiver("audio", { direction: "recvonly" }) as typeof this.transceivers[number];
      }
      this.maybeEmitRemoteTrack(t, mock);
    } else if (mock.type === "answer") {
      this.signalingState = "stable";
      this.currentRemoteDescription = mock;
      const t = this.getPrimaryTransceiver();
      if (t) {
        delete t.savedBeforeOffer;
        t.currentDirection =
          t.direction === "sendrecv" && (mock.direction === "sendrecv" || mock.direction === "recvonly")
            ? "sendrecv"
            : mock.direction === "sendonly"
              ? "recvonly"
              : t.direction;
        this.maybeEmitRemoteTrack(t, mock);
      }
      this.connectionState = this.blockIce ? "failed" : "connected";
      this.iceConnectionState = this.blockIce ? "failed" : "connected";
      this.onconnectionstatechange?.();
      this.oniceconnectionstatechange?.();
    }
  }

  private maybeEmitRemoteTrack(
    t: { receiver: { track: MediaStreamTrack | null } },
    remote: MockSdp,
  ) {
    const remoteSending =
      remote.hasTrack && (remote.direction === "sendrecv" || remote.direction === "sendonly");
    if (remoteSending && !t.receiver.track) {
      const remoteTrack = new MockMediaStreamTrack(`remote-${Math.random().toString(36).slice(2, 6)}`);
      t.receiver.track = remoteTrack as unknown as MediaStreamTrack;
      const stream = new MockMediaStream([remoteTrack]) as unknown as MediaStream;
      this.ontrack?.({ track: t.receiver.track, streams: [stream] });
    }
  }

  async addIceCandidate(candidate?: RTCIceCandidateInit | null): Promise<void> {
    if (candidate) this.receivedIceCandidates.push(candidate);
  }

  restartIce(): void {
    this.iceRestartCount += 1;
  }

  close(): void {
    this.closed = true;
    this.connectionState = "closed";
  }

  simulateTransportDrop(mode: "disconnected" | "failed") {
    this.connectionState = mode;
    this.iceConnectionState = mode;
    this.onconnectionstatechange?.();
    this.oniceconnectionstatechange?.();
  }
}

interface VirtualPeerNode {
  memberId: string;
  localStream: MockMediaStream | null;
  remoteStreams: Record<string, MediaStream>;
  notices: string[];
  mesh: InstanceType<typeof RoomVoiceMesh>;
}

function createVirtualMeshNetwork(memberIds: string[], opts: { signalDelayMs?: number } = {}) {
  const nodes = new Map<string, VirtualPeerNode>();
  const signalQueue: Array<() => void> = [];
  const members: RoomMember[] = memberIds.map((id, idx) => ({
    memberId: id,
    name: `User ${id}`,
    color: "#fff",
    host: idx === 0,
    online: true,
    voiceActive: false,
  }));

  const flushSignals = async () => {
    for (let round = 0; round < 20; round++) {
      if (signalQueue.length === 0) {
        await new Promise((r) => setTimeout(r, 5));
      }
      if (signalQueue.length === 0) break;
      const batch = signalQueue.splice(0, signalQueue.length);
      for (const run of batch) run();
      await new Promise((r) => setTimeout(r, opts.signalDelayMs ?? 2));
    }
  };

  for (const id of memberIds) {
    const node: VirtualPeerNode = {
      memberId: id,
      localStream: null,
      remoteStreams: {},
      notices: [],
      mesh: null as unknown as InstanceType<typeof RoomVoiceMesh>,
    };
    node.mesh = new RoomVoiceMesh({
      getSelfMemberId: () => node.memberId,
      isVoiceAllowed: () => true,
      getLocalStream: () => node.localStream as unknown as MediaStream | null,
      createPeerConnection: () => new MockRTCPeerConnection(),
      createMediaStream: (tracks) =>
        new MockMediaStream(tracks as unknown as MockMediaStreamTrack[]) as unknown as MediaStream,
      sendSignal: (targetMemberId, type, payload) => {
        const evt: RoomVoiceSignalEvent = {
          fromMemberId: node.memberId,
          targetMemberId,
          type,
          payload,
        };
        signalQueue.push(() => {
          nodes.get(targetMemberId)?.mesh.handleIncomingSignal(evt, true);
        });
      },
      onRemoteStream: (peerId, stream) => {
        node.remoteStreams[peerId] = stream;
      },
      onRemoteStreamRemoved: (peerId) => {
        delete node.remoteStreams[peerId];
      },
      onNotice: (text) => {
        node.notices.push(text);
      },
      disconnectGraceMs: 20,
    });
    nodes.set(id, node);
  }

  return { nodes, members, flushSignals };
}

test("syncLocalTrackOnPeer forces needNegotiate=true when enabling mic from recvonly or null sender", async () => {
  const pc = new MockRTCPeerConnection();
  const transceiver = pc.addTransceiver("audio", { direction: "recvonly" });
  transceiver.currentDirection = "recvonly";

  const track = new MockMediaStreamTrack("mic-1") as unknown as MediaStreamTrack;
  const stream = new MockMediaStream([track as unknown as MockMediaStreamTrack]) as unknown as MediaStream;

  const enableRes = await syncLocalTrackOnPeer(pc, stream);
  assert.equal(enableRes.needNegotiate, true);
  assert.equal(enableRes.hadSenderTrack, false);
  assert.equal(enableRes.prevDirection, "recvonly");
  assert.equal(transceiver.direction, "sendrecv");
  assert.equal(transceiver.sender.track, track);

  const disableRes = await syncLocalTrackOnPeer(pc, null);
  assert.equal(disableRes.needNegotiate, false);
  assert.equal(transceiver.direction, "recvonly");
  assert.equal(transceiver.sender.track, null);
});

test("4-peer WebRTC mesh: all 4 peers turn on mics and exchange remote audio streams", async () => {
  const { nodes, members, flushSignals } = createVirtualMeshNetwork(["m1", "m2", "m3", "m4"]);

  for (const m of members) {
    const node = nodes.get(m.memberId)!;
    const track = new MockMediaStreamTrack(`mic-${m.memberId}`);
    node.localStream = new MockMediaStream([track]);
    m.voiceActive = true;
  }

  await Promise.all(
    members.map((m) => nodes.get(m.memberId)!.mesh.enableLocalMic(members)),
  );
  await flushSignals();

  for (const id of ["m1", "m2", "m3", "m4"]) {
    const node = nodes.get(id)!;
    assert.equal(
      Object.keys(node.remoteStreams).length,
      3,
      `Peer ${id} phai nhan du 3 remote audio stream`,
    );
    const diag = node.mesh.getDiagnostics();
    assert.equal(diag.totalPeers, 3);
    assert.equal(diag.connectedPeers, 3);
    assert.equal(diag.natWarning, false);
  }
});

test("simultaneous glare collision: polite peer rolls back and preserves local mic track in Answer", async () => {
  const { nodes, members, flushSignals } = createVirtualMeshNetwork(["a-impolite", "z-polite"], {
    signalDelayMs: 5,
  });

  const aNode = nodes.get("a-impolite")!;
  const zNode = nodes.get("z-polite")!;
  aNode.localStream = new MockMediaStream([new MockMediaStreamTrack("mic-a")]);
  zNode.localStream = new MockMediaStream([new MockMediaStreamTrack("mic-z")]);
  members[0].voiceActive = true;
  members[1].voiceActive = true;

  await Promise.all([aNode.mesh.enableLocalMic(members), zNode.mesh.enableLocalMic(members)]);
  await flushSignals();

  const aPeer = aNode.mesh.getPeerEntries().get("z-polite")!;
  const zPeer = zNode.mesh.getPeerEntries().get("a-impolite")!;
  assert.equal(aPeer.pc.signalingState, "stable");
  assert.equal(zPeer.pc.signalingState, "stable");
  assert.ok(aNode.remoteStreams["z-polite"], "Impolite peer phai nhan duoc mic tu polite peer sau rollback");
  assert.ok(zNode.remoteStreams["a-impolite"], "Polite peer phai nhan duoc mic tu impolite peer");
});

test("rapid mic toggle burst (ON -> OFF -> ON -> OFF -> ON) interleaved with voice_state settles cleanly", async () => {
  const { nodes, members, flushSignals } = createVirtualMeshNetwork(["host", "guest-1", "guest-2"]);
  const host = nodes.get("host")!;
  const g1 = nodes.get("guest-1")!;
  const g2 = nodes.get("guest-2")!;

  g1.localStream = new MockMediaStream([new MockMediaStreamTrack("mic-g1")]);
  g2.localStream = new MockMediaStream([new MockMediaStreamTrack("mic-g2")]);
  members[1].voiceActive = true;
  members[2].voiceActive = true;
  await Promise.all([g1.mesh.enableLocalMic(members), g2.mesh.enableLocalMic(members)]);
  await flushSignals();

  for (let i = 0; i < 3; i++) {
    host.localStream = new MockMediaStream([new MockMediaStreamTrack(`mic-host-${i}`)]);
    members[0].voiceActive = true;
    const pEnable = host.mesh.enableLocalMic(members);
    host.mesh.syncPeers(members, false);
    if (i < 2) {
      host.localStream = null;
      members[0].voiceActive = false;
      host.mesh.disableLocalMic();
      host.mesh.syncPeers(members, false);
    }
    await pEnable;
  }
  await flushSignals();

  assert.ok(host.localStream, "Host ket thuc o trang thai bat mic");
  assert.ok(g1.remoteStreams["host"], "guest-1 nhan duoc audio tu host sau chuoi bat/tat nhanh");
  assert.ok(g2.remoteStreams["host"], "guest-2 nhan duoc audio tu host sau chuoi bat/tat nhanh");
  assert.equal(host.mesh.getPeerEntries().get("guest-1")?.pc.signalingState, "stable");
  assert.equal(host.mesh.getPeerEntries().get("guest-2")?.pc.signalingState, "stable");
});

test("ICE disconnect triggers restartIce recovery and repeated failure surfaces NAT/TURN diagnostics warning", async () => {
  const { nodes, members, flushSignals } = createVirtualMeshNetwork(["m1", "m2"]);
  const n1 = nodes.get("m1")!;
  const n2 = nodes.get("m2")!;
  n1.localStream = new MockMediaStream([new MockMediaStreamTrack("mic-1")]);
  n2.localStream = new MockMediaStream([new MockMediaStreamTrack("mic-2")]);
  await Promise.all([n1.mesh.enableLocalMic(members), n2.mesh.enableLocalMic(members)]);
  await flushSignals();

  const peer = n1.mesh.getPeerEntries().get("m2")!;
  const mockPc = peer.pc as unknown as MockRTCPeerConnection;

  mockPc.simulateTransportDrop("disconnected");
  await new Promise((r) => setTimeout(r, 40));
  await flushSignals();
  assert.ok(mockPc.iceRestartCount >= 1);
  assert.equal(n1.mesh.getDiagnostics().natWarning, false);

  mockPc.blockIce = true;
  mockPc.simulateTransportDrop("failed");
  await flushSignals();
  mockPc.simulateTransportDrop("failed");
  await flushSignals();

  const diag = n1.mesh.getDiagnostics();
  assert.equal(diag.failedPeers, 1);
  assert.equal(diag.natWarning, true);
  assert.ok(n1.notices.some((msg) => msg.includes("NAT") || msg.includes("TURN")));
});

test("isMemberVoiceBlocked flags muted/banned peers while mesh still accepts offer during SSE unmute race", async () => {
  const futureBan = new Date(Date.now() + 60_000).toISOString();
  const pastBan = new Date(Date.now() - 60_000).toISOString();
  const members: RoomMember[] = [
    { memberId: "self", name: "Self", color: "#fff", host: true, online: true },
    { memberId: "mutedPeer", name: "Muted", color: "#f00", host: false, online: true, voiceMuted: true },
    { memberId: "bannedPeer", name: "Banned", color: "#0f0", host: false, online: true, voiceBanExpiresAt: futureBan },
    { memberId: "expiredPeer", name: "Expired", color: "#00f", host: false, online: true, voiceBanExpiresAt: pastBan },
  ];

  assert.equal(isMemberVoiceBlocked(members[1]), true);
  assert.equal(isMemberVoiceBlocked(members[2]), true);
  assert.equal(isMemberVoiceBlocked(members[3]), false);

  const sentSignals: Array<{ target: string; type: string }> = [];
  const remoteStreams: Record<string, MediaStream> = {};
  const mesh = new RoomVoiceMesh({
    getSelfMemberId: () => "self",
    isVoiceAllowed: () => true,
    getMembers: () => members,
    getLocalStream: () => null,
    createPeerConnection: () => new MockRTCPeerConnection(),
    createMediaStream: (tracks) =>
      new MockMediaStream(tracks as unknown as MockMediaStreamTrack[]) as unknown as MediaStream,
    sendSignal: (target, type) => {
      sentSignals.push({ target, type });
    },
    onRemoteStream: (peerId, stream) => {
      remoteStreams[peerId] = stream;
    },
    onRemoteStreamRemoved: (peerId) => {
      delete remoteStreams[peerId];
    },
  });

  const validOffer: MockSdp = {
    type: "offer",
    sdp: "v=0\na=sendrecv",
    direction: "sendrecv",
    hasTrack: true,
  };

  // Mo phong race condition: backend da cho phep A mo mic va gui offer, nhung B chua kip nhan SSE cap nhat voiceMuted=false.
  await mesh.processIncomingSignal({
    fromMemberId: "mutedPeer",
    targetMemberId: "self",
    type: "offer",
    payload: validOffer,
  });
  assert.equal(mesh.getPeerEntries().has("mutedPeer"), true);
  assert.ok(remoteStreams["mutedPeer"]);
  assert.ok(sentSignals.some((s) => s.target === "mutedPeer" && s.type === "answer"));

  await mesh.processIncomingSignal({
    fromMemberId: "expiredPeer",
    targetMemberId: "self",
    type: "offer",
    payload: validOffer,
  });
  assert.equal(mesh.getPeerEntries().has("expiredPeer"), true);
  assert.ok(remoteStreams["expiredPeer"]);
  assert.ok(sentSignals.some((s) => s.target === "expiredPeer" && s.type === "answer"));
});

test("rejects mismatched SDP type, malformed payloads, unknown members, and skips redundant replaceTrack", async () => {
  const members: RoomMember[] = [
    { memberId: "self", name: "Self", color: "#fff", host: true, online: true },
    { memberId: "peer1", name: "Peer 1", color: "#0f0", host: false, online: true },
  ];
  const mesh = new RoomVoiceMesh({
    getSelfMemberId: () => "self",
    isVoiceAllowed: () => true,
    getMembers: () => members,
    getLocalStream: () => null,
    createPeerConnection: () => new MockRTCPeerConnection(),
    createMediaStream: (tracks) =>
      new MockMediaStream(tracks as unknown as MockMediaStreamTrack[]) as unknown as MediaStream,
    sendSignal: () => undefined,
    onRemoteStream: () => undefined,
    onRemoteStreamRemoved: () => undefined,
  });

  // Tu choi SDP lech type (evt.type="offer" nhung payload.type="answer")
  await mesh.processIncomingSignal({
    fromMemberId: "peer1",
    targetMemberId: "self",
    type: "offer",
    payload: { type: "answer", sdp: "v=0" },
  });
  assert.equal(mesh.getPeerEntries().has("peer1"), false);

  // Tu choi SDP thieu sdp string
  await mesh.processIncomingSignal({
    fromMemberId: "peer1",
    targetMemberId: "self",
    type: "offer",
    payload: { type: "offer" },
  });
  assert.equal(mesh.getPeerEntries().has("peer1"), false);

  // Tu choi ICE khong co candidate string
  await mesh.processIncomingSignal({
    fromMemberId: "peer1",
    targetMemberId: "self",
    type: "ice",
    payload: { sdpMid: "0" },
  });
  assert.equal(mesh.getPeerEntries().has("peer1"), false);

  // Bo qua signal tu thanh vien khong ton tai trong members
  await mesh.processIncomingSignal({
    fromMemberId: "stranger",
    targetMemberId: "self",
    type: "offer",
    payload: { type: "offer", sdp: "v=0" },
  });
  assert.equal(mesh.getPeerEntries().has("stranger"), false);

  // Khong goi replaceTrack khi sender.track === track
  const pc = new MockRTCPeerConnection();
  const track = new MockMediaStreamTrack("mic-same") as unknown as MediaStreamTrack;
  const stream = new MockMediaStream([track as unknown as MockMediaStreamTrack]) as unknown as MediaStream;
  const transceiver = pc.addTransceiver(track, { direction: "sendrecv" });
  transceiver.currentDirection = "sendrecv";
  let replaceCalls = 0;
  transceiver.sender.replaceTrack = async (next) => {
    replaceCalls += 1;
    transceiver.sender.track = next;
  };
  await syncLocalTrackOnPeer(pc, stream);
  assert.equal(replaceCalls, 0);
});

test("full cycle: mic on -> muted (disableLocalMic + voiceMuted=true) -> unmuted -> re-enabled delivers fresh live tracks even before listener SSE updates", async () => {
  const peerIds = ["peerA", "peerB", "peerC"];
  const signalQueue: Array<() => void> = [];
  const nodeViews = new Map<
    string,
    {
      members: RoomMember[];
      localStream: MockMediaStream | null;
      remoteStreams: Record<string, MediaStream>;
      mesh: InstanceType<typeof RoomVoiceMesh>;
    }
  >();

  const makeInitialMembers = (): RoomMember[] =>
    peerIds.map((id, idx) => ({
      memberId: id,
      name: `User ${id}`,
      color: "#fff",
      host: idx === 1,
      online: true,
      voiceActive: false,
      voiceMuted: false,
    }));

  for (const id of peerIds) {
    const view = {
      members: makeInitialMembers(),
      localStream: null as MockMediaStream | null,
      remoteStreams: {} as Record<string, MediaStream>,
      mesh: null as unknown as InstanceType<typeof RoomVoiceMesh>,
    };
    view.mesh = new RoomVoiceMesh({
      getSelfMemberId: () => id,
      isVoiceAllowed: () => true,
      getMembers: () => view.members,
      getLocalStream: () => view.localStream as unknown as MediaStream | null,
      createPeerConnection: () => new MockRTCPeerConnection(),
      createMediaStream: (tracks) =>
        new MockMediaStream(tracks as unknown as MockMediaStreamTrack[]) as unknown as MediaStream,
      sendSignal: (targetMemberId, type, payload) => {
        const evt: RoomVoiceSignalEvent = {
          fromMemberId: id,
          targetMemberId,
          type,
          payload,
        };
        signalQueue.push(() => {
          nodeViews.get(targetMemberId)?.mesh.handleIncomingSignal(evt, true);
        });
      },
      onRemoteStream: (peerId, stream) => {
        view.remoteStreams[peerId] = stream;
      },
      onRemoteStreamRemoved: (peerId, removedStream) => {
        if (!removedStream || view.remoteStreams[peerId] === removedStream) {
          delete view.remoteStreams[peerId];
        }
      },
    });
    nodeViews.set(id, view);
  }

  const flushSignals = async () => {
    for (let round = 0; round < 20; round++) {
      if (signalQueue.length === 0) {
        await new Promise((r) => setTimeout(r, 5));
      }
      if (signalQueue.length === 0) break;
      const batch = signalQueue.splice(0, signalQueue.length);
      for (const run of batch) run();
      await new Promise((r) => setTimeout(r, 2));
    }
  };

  const setAllMembers = (updater: (m: RoomMember) => RoomMember) => {
    for (const view of nodeViews.values()) {
      view.members = view.members.map(updater);
    }
  };

  const a = nodeViews.get("peerA")!;
  const b = nodeViews.get("peerB")!;
  const c = nodeViews.get("peerC")!;

  // 1. A va B cung bat mic noi, C nghe.
  const trackA1 = new MockMediaStreamTrack("mic-a-1");
  const trackB1 = new MockMediaStreamTrack("mic-b-1");
  a.localStream = new MockMediaStream([trackA1]);
  b.localStream = new MockMediaStream([trackB1]);
  setAllMembers((m) =>
    m.memberId === "peerA" || m.memberId === "peerB" ? { ...m, voiceActive: true } : m,
  );

  await Promise.all([a.mesh.enableLocalMic(a.members), b.mesh.enableLocalMic(b.members)]);
  await flushSignals();

  const firstTrackOnB = b.remoteStreams["peerA"]?.getAudioTracks()[0];
  const firstTrackOnC = c.remoteStreams["peerA"]?.getAudioTracks()[0];
  assert.ok(firstTrackOnB && firstTrackOnB.readyState === "live", "B phai nghe duoc A luc dau");
  assert.ok(firstTrackOnC && firstTrackOnC.readyState === "live", "C phai nghe duoc A luc dau");
  assert.equal(a.remoteStreams["peerB"]?.getAudioTracks()[0]?.readyState, "live");

  // 2. Host cam mic A (stopMic + voiceMuted = true). A van phai nghe duoc B qua recvonly sach.
  trackA1.stop();
  a.localStream = null;
  setAllMembers((m) =>
    m.memberId === "peerA" ? { ...m, voiceMuted: true, voiceActive: false } : m,
  );
  a.mesh.disableLocalMic();
  c.mesh.closePeer("peerA");
  await flushSignals();

  assert.equal(
    a.remoteStreams["peerB"]?.getAudioTracks()[0]?.readyState,
    "live",
    "A bi cam mic nhung van nghe duoc B dang noi",
  );

  // 3. Host mo mic lai cho A: A nhan voiceMuted=false truoc va bat mic ngay truoc khi B/C nhan SSE.
  a.members = a.members.map((m) => (m.memberId === "peerA" ? { ...m, voiceMuted: false } : m));
  a.mesh.resetAllPeers();
  a.mesh.syncPeers(a.members, true);

  const trackA2 = new MockMediaStreamTrack("mic-a-2");
  a.localStream = new MockMediaStream([trackA2]);
  a.members = a.members.map((m) => (m.memberId === "peerA" ? { ...m, voiceActive: true } : m));
  await a.mesh.enableLocalMic(a.members);
  await flushSignals();

  // Du B va C van dang giu voiceMuted=true trong cache cu, van phai nhan duoc audio track live moi cua A.
  const raceTrackOnB = b.remoteStreams["peerA"]?.getAudioTracks()[0];
  const raceTrackOnC = c.remoteStreams["peerA"]?.getAudioTracks()[0];
  assert.ok(raceTrackOnB && raceTrackOnB.readyState === "live", "B khong duoc drop offer trong luc tre SSE");
  assert.ok(raceTrackOnC && raceTrackOnC.readyState === "live", "C khong duoc drop offer trong luc tre SSE");
  assert.notEqual(raceTrackOnC, firstTrackOnC);

  // 4. B va C nhan SSE member_voice_muted=false + voice_state=true -> resetPeer("peerA") + syncPeers(..., true).
  b.members = b.members.map((m) =>
    m.memberId === "peerA" ? { ...m, voiceMuted: false, voiceActive: true } : m,
  );
  c.members = c.members.map((m) =>
    m.memberId === "peerA" ? { ...m, voiceMuted: false, voiceActive: true } : m,
  );
  b.mesh.resetPeer("peerA");
  b.mesh.syncPeers(b.members, true);
  c.mesh.resetPeer("peerA");
  c.mesh.syncPeers(c.members, true);
  await flushSignals();

  const finalTrackOnB = b.remoteStreams["peerA"]?.getAudioTracks()[0];
  const finalTrackOnC = c.remoteStreams["peerA"]?.getAudioTracks()[0];
  assert.ok(finalTrackOnB && finalTrackOnB.readyState === "live", "B phai nhan track live moi tu A sau resetPeer");
  assert.ok(finalTrackOnC && finalTrackOnC.readyState === "live", "C phai nhan track live moi tu A sau resetPeer");
  assert.notEqual(finalTrackOnB, firstTrackOnB);
  assert.notEqual(finalTrackOnC, firstTrackOnC);
  assert.equal(a.remoteStreams["peerB"]?.getAudioTracks()[0]?.readyState, "live");
  assert.equal(a.mesh.getPeerEntries().get("peerB")?.pc.signalingState, "stable");
  assert.equal(a.mesh.getPeerEntries().get("peerC")?.pc.signalingState, "stable");
  assert.equal(b.mesh.getPeerEntries().get("peerA")?.pc.signalingState, "stable");
  assert.equal(c.mesh.getPeerEntries().get("peerA")?.pc.signalingState, "stable");
});

test("respects voiceEnabled=false (isVoiceAllowed=false) and cleans up all peers & early signals on room leave", async () => {
  let voiceEnabled = true;
  const sentSignals: Array<{ target: string; type: string }> = [];
  const removedPeers: string[] = [];
  const members: RoomMember[] = [
    { memberId: "self", name: "Self", color: "#fff", host: false, online: true },
    { memberId: "other", name: "Other", color: "#0f0", host: true, online: true, voiceActive: true },
  ];
  const localStream = new MockMediaStream([new MockMediaStreamTrack("mic-self")]);

  const mesh = new RoomVoiceMesh({
    getSelfMemberId: () => "self",
    isVoiceAllowed: () => voiceEnabled,
    getMembers: () => members,
    getLocalStream: () => localStream as unknown as MediaStream,
    createPeerConnection: () => new MockRTCPeerConnection(),
    createMediaStream: (tracks) =>
      new MockMediaStream(tracks as unknown as MockMediaStreamTrack[]) as unknown as MediaStream,
    sendSignal: (target, type) => {
      sentSignals.push({ target, type });
    },
    onRemoteStream: () => undefined,
    onRemoteStreamRemoved: (peerId) => {
      removedPeers.push(peerId);
    },
  });

  await mesh.enableLocalMic(members);
  assert.equal(mesh.getPeerEntries().size, 1);
  assert.ok(sentSignals.some((s) => s.target === "other" && s.type === "offer"));

  // Khi chu phong tat voice phong (voiceEnabled = false), syncPeers dong sach peer.
  voiceEnabled = false;
  const signalCountBeforeDisable = sentSignals.length;
  mesh.syncPeers(members, false);
  assert.equal(mesh.getPeerEntries().size, 0);
  assert.ok(removedPeers.includes("other"));

  // Goi enableLocalMic khi voiceEnabled=false khong duoc phep gui signal hay tao peer.
  await mesh.enableLocalMic(members);
  assert.equal(mesh.getPeerEntries().size, 0);
  assert.equal(sentSignals.length, signalCountBeforeDisable);

  // Signal den khi voice tam tat duoc xep earlySignals neu canQueueEarly=true va bi xoa sach khi roi phong.
  mesh.handleIncomingSignal(
    {
      fromMemberId: "other",
      targetMemberId: "self",
      type: "offer",
      payload: { type: "offer", sdp: "v=0" },
    },
    true,
  );
  assert.equal(mesh.getEarlySignalCount(), 1);

  mesh.closeAllPeers();
  assert.equal(mesh.getEarlySignalCount(), 0);
  assert.equal(mesh.getDiagnostics().totalPeers, 0);
});

test("coalesces ICE into ice_batch, resets ignoreOffer on answer, and recovers failed peers on syncPeers", async () => {
  const members: RoomMember[] = [
    { memberId: "a-impolite", name: "A", color: "#fff", host: true, online: true },
    { memberId: "b-polite", name: "B", color: "#0f0", host: false, online: true, voiceActive: true },
  ];
  const sentSignals: Array<{ target: string; type: string; payload: unknown }> = [];
  const mesh = new RoomVoiceMesh({
    getSelfMemberId: () => "a-impolite",
    isVoiceAllowed: () => true,
    getMembers: () => members,
    getLocalStream: () => new MockMediaStream([new MockMediaStreamTrack("mic-a")]) as unknown as MediaStream,
    createPeerConnection: () => new MockRTCPeerConnection(),
    createMediaStream: (tracks) =>
      new MockMediaStream(tracks as unknown as MockMediaStreamTrack[]) as unknown as MediaStream,
    iceBatchWindowMs: 15,
    sendSignal: (target, type, payload) => {
      sentSignals.push({ target, type, payload });
    },
    onRemoteStream: () => undefined,
    onRemoteStreamRemoved: () => undefined,
  });

  // 1. Bat mic -> tao offer (makingOffer=true) + gia lap glare collision
  await mesh.enableLocalMic(members);
  const entry = mesh.getPeerEntries().get("b-polite")!;
  const mockPc = entry.pc as unknown as MockRTCPeerConnection;

  // Khi ice candidate ban ra nhieu trong cua so 15ms -> gop thanh 1 ice_batch (gom ca candidate tu setLocalDescription)
  mockPc.onicecandidate?.({ candidate: { candidate: "cand-1" } });
  mockPc.onicecandidate?.({ candidate: { candidate: "cand-2" } });
  await new Promise((r) => setTimeout(r, 45));
  assert.ok(
    sentSignals.some((s) => {
      if (s.type !== "ice_batch") return false;
      const list = (s.payload as { candidates?: Array<{ candidate?: string }> }).candidates ?? [];
      return (
        list.length >= 2 &&
        list.some((c) => c.candidate === "cand-1") &&
        list.some((c) => c.candidate === "cand-2")
      );
    }),
    "Phai gom nhieu ICE candidate thanh 1 goi ice_batch",
  );

  // 2. Gia lap va cham glare -> impolite dat ignoreOffer = true, sau do nhan answer -> ignoreOffer phai reset ve false de nhan ice_batch
  entry.makingOffer = true;
  await mesh.processIncomingSignal({
    fromMemberId: "b-polite",
    targetMemberId: "a-impolite",
    type: "offer",
    payload: { type: "offer", sdp: "v=0\na=sendrecv" },
  });
  assert.equal(entry.ignoreOffer, true);
  entry.makingOffer = false;

  await mesh.processIncomingSignal({
    fromMemberId: "b-polite",
    targetMemberId: "a-impolite",
    type: "answer",
    payload: { type: "answer", sdp: "v=0\na=sendrecv" } as MockSdp,
  });
  assert.equal(entry.ignoreOffer, false, "Answer phai reset ignoreOffer=false");

  const iceCountBeforeBatch = mockPc.receivedIceCandidates.length;
  await mesh.processIncomingSignal({
    fromMemberId: "b-polite",
    targetMemberId: "a-impolite",
    type: "ice_batch",
    payload: { candidates: [{ candidate: "c-remote-1" }, { candidate: "c-remote-2" }] },
  });
  assert.equal(mockPc.receivedIceCandidates.length, iceCountBeforeBatch + 2);

  // 3. Khi peer bi failed, lan syncPeers tiep theo phai tu khoi tao lai ket noi sach
  entry.transportStatus = "failed";
  mesh.syncPeers(members, false);
  await new Promise((r) => setTimeout(r, 20));
  const recoveredEntry = mesh.getPeerEntries().get("b-polite");
  assert.ok(recoveredEntry && recoveredEntry !== entry, "syncPeers phai tao lai peer moi khi peer cu failed");
});
