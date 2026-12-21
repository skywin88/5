import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";

import type {
  RoomControlMode,
  RoomPlaybackAction,
  RoomPlaybackEvent,
  RoomSnapshot,
  SyncCommand,
} from "../src/lib/room";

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

const {
  applyOneWayClockSample,
  applyRttClockSample,
  computeRoomLivePosition,
  createClockOffsetState,
  createSyncCommandFromSnapshot,
  detectServerPlaybackMismatch,
  isSelfEchoPlaybackEvent,
  shouldAcceptHeartbeat,
  shouldAcceptRoomState,
  shouldTriggerHostAnchor,
  stripVolatileTokenParams,
} = await import("../src/lib/room-sync-engine");

function makeSnapshot(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    roomId: "room-1",
    hasPassword: false,
    movieSlug: "phim-hay",
    provider: "meophim.com",
    movieName: "Phim Hay",
    posterUrl: null,
    serverIndex: 0,
    episodeIndex: 0,
    episodeName: "Tap 1",
    playing: true,
    positionSec: 100,
    playbackRate: 1,
    stateUpdatedAtMs: 10_000,
    stateVersion: 1,
    controlMode: "host_only",
    hostMemberId: "host",
    members: [
      { memberId: "host", name: "Host", color: "#fff", host: true, online: true },
      { memberId: "viewerA", name: "Viewer A", color: "#0f0", host: false, online: true },
      { memberId: "viewerB", name: "Viewer B", color: "#00f", host: false, online: true },
    ],
    messages: [],
    serverNowMs: 10_000,
    ...overrides,
  };
}

class VirtualRoomServer {
  state: RoomSnapshot;
  rateLimitMemberIds = new Set<string>();

  constructor(initialMode: RoomControlMode = "host_only") {
    this.state = makeSnapshot({ controlMode: initialMode });
  }

  playback(
    actorId: string,
    actorName: string,
    action: RoomPlaybackAction,
    positionSec: number,
    playbackRate: number | undefined,
    nowMs: number,
  ): { ok: true; snapshot: RoomSnapshot; event: RoomPlaybackEvent } | { ok: false; status: 403 | 429 } {
    if (this.state.controlMode === "host_only" && actorId !== this.state.hostMemberId) {
      return { ok: false, status: 403 };
    }
    if (this.rateLimitMemberIds.has(actorId)) {
      return { ok: false, status: 429 };
    }

    const nextVersion = (this.state.stateVersion ?? 0) + 1;
    const nextPlaying =
      action === "play" ? true : action === "pause" ? false : this.state.playing;
    const nextRate =
      typeof playbackRate === "number" && playbackRate > 0 ? playbackRate : this.state.playbackRate;
    const clampedPos = Math.max(0, Math.min(positionSec, 3600));

    this.state = {
      ...this.state,
      playing: nextPlaying,
      positionSec: clampedPos,
      playbackRate: nextRate,
      stateUpdatedAtMs: nowMs,
      stateVersion: nextVersion,
      serverNowMs: nowMs,
    };

    const event: RoomPlaybackEvent = {
      playing: this.state.playing,
      positionSec: this.state.positionSec,
      playbackRate: this.state.playbackRate,
      stateUpdatedAtMs: this.state.stateUpdatedAtMs,
      stateVersion: nextVersion,
      serverNowMs: nowMs,
      actorId,
      actorName,
      action,
    };

    return { ok: true, snapshot: { ...this.state }, event };
  }
}

class VirtualViewerClient {
  readonly memberId: string;
  canControl: boolean;
  clockOffsetMs = 0;
  latestVersion = 0;
  latestUpdatedAtMs = 0;
  lastSentVersion = 0;
  latestSnapshot: RoomSnapshot | null = null;
  player = {
    playing: false,
    currentTime: 0,
    playbackRate: 1,
    duration: 3600,
    isRemoteSync: false,
  };
  roomSyncState: {
    playing: boolean;
    positionSec: number;
    playbackRate: number;
    stateUpdatedAtMs: number;
    stateVersion?: number;
    clockOffsetMs: number;
  } | null = null;
  notices: string[] = [];
  seq = 0;

  constructor(memberId: string, canControl: boolean, initial: RoomSnapshot, nowMs: number) {
    this.memberId = memberId;
    this.canControl = canControl;
    this.applySnapshot(initial, nowMs);
  }

  applySnapshot(snap: RoomSnapshot, nowMs: number): boolean {
    if (
      !shouldAcceptRoomState({
        incomingVersion: snap.stateVersion,
        currentVersion: this.latestVersion,
        incomingUpdatedAtMs: snap.stateUpdatedAtMs,
        currentUpdatedAtMs: this.latestUpdatedAtMs,
      })
    ) {
      return false;
    }
    this.clockOffsetMs = snap.serverNowMs - nowMs;
    this.latestVersion = snap.stateVersion ?? this.latestVersion;
    this.latestUpdatedAtMs = snap.stateUpdatedAtMs;
    this.latestSnapshot = { ...snap };
    const cmd = createSyncCommandFromSnapshot(snap, ++this.seq, this.clockOffsetMs, false, nowMs);
    this.applyCommandToPlayer(cmd, nowMs);
    return true;
  }

  receivePlaybackEvent(evt: RoomPlaybackEvent, nowMs: number): boolean {
    if (
      !shouldAcceptRoomState({
        incomingVersion: evt.stateVersion,
        currentVersion: this.latestVersion,
        incomingUpdatedAtMs: evt.stateUpdatedAtMs,
        currentUpdatedAtMs: this.latestUpdatedAtMs,
      })
    ) {
      return false;
    }
    this.latestVersion = evt.stateVersion ?? this.latestVersion;
    this.latestUpdatedAtMs = evt.stateUpdatedAtMs;
    if (this.latestSnapshot) {
      this.latestSnapshot = {
        ...this.latestSnapshot,
        playing: evt.playing,
        positionSec: evt.positionSec,
        playbackRate: evt.playbackRate,
        stateUpdatedAtMs: evt.stateUpdatedAtMs,
        stateVersion: evt.stateVersion,
      };
    }

    if (evt.actorId !== this.memberId) {
      const targetTime = computeRoomLivePosition(evt, this.clockOffsetMs, nowMs);
      const isAnchor = evt.action === "anchor";
      this.applyCommandToPlayer(
        {
          id: ++this.seq,
          action: evt.action,
          time: targetTime,
          playbackRate: evt.playbackRate,
          playing: evt.playing,
          positionSec: evt.positionSec,
          stateUpdatedAtMs: evt.stateUpdatedAtMs,
          stateVersion: evt.stateVersion,
          clockOffsetMs: this.clockOffsetMs,
          ...(isAnchor ? { fromHeartbeat: true } : {}),
        },
        nowMs,
      );
      if (!isAnchor) {
        this.notices.push(`${evt.actorName} ${evt.action}`);
      }
    }
    return true;
  }

  receiveHeartbeat(
    ping: {
      playing: boolean;
      positionSec: number;
      playbackRate: number;
      stateUpdatedAtMs: number;
      stateVersion?: number;
      serverNowMs: number;
    },
    nowMs: number,
  ): boolean {
    if (
      !shouldAcceptHeartbeat({
        canControlPlayback: this.canControl,
        incomingVersion: ping.stateVersion,
        currentVersion: this.roomSyncState?.stateVersion ?? this.latestVersion,
        lastSentVersion: this.lastSentVersion,
        incomingUpdatedAtMs: ping.stateUpdatedAtMs,
        currentUpdatedAtMs: this.roomSyncState?.stateUpdatedAtMs ?? this.latestUpdatedAtMs,
      })
    ) {
      return false;
    }
    this.clockOffsetMs = ping.serverNowMs - nowMs;
    this.latestVersion = ping.stateVersion ?? this.latestVersion;
    this.latestUpdatedAtMs = ping.stateUpdatedAtMs;
    const livePos = computeRoomLivePosition(ping, this.clockOffsetMs, nowMs);
    this.applyCommandToPlayer(
      {
        id: ++this.seq,
        action: ping.playing ? "play" : "pause",
        time: livePos,
        playbackRate: ping.playbackRate,
        playing: ping.playing,
        positionSec: ping.positionSec,
        stateUpdatedAtMs: ping.stateUpdatedAtMs,
        stateVersion: ping.stateVersion,
        clockOffsetMs: this.clockOffsetMs,
        fromHeartbeat: true,
      },
      nowMs,
    );
    return true;
  }

  applyCommandToPlayer(cmd: SyncCommand, nowMs: number): void {
    const targetTime =
      typeof cmd.playing === "boolean" &&
      typeof cmd.positionSec === "number" &&
      typeof cmd.stateUpdatedAtMs === "number"
        ? computeRoomLivePosition(
            {
              playing: cmd.playing,
              positionSec: cmd.positionSec,
              playbackRate: cmd.playbackRate ?? 1,
              stateUpdatedAtMs: cmd.stateUpdatedAtMs,
            },
            cmd.clockOffsetMs ?? 0,
            nowMs,
          )
        : cmd.time;
    this.roomSyncState = {
      playing: typeof cmd.playing === "boolean" ? cmd.playing : cmd.action === "play",
      positionSec: cmd.positionSec ?? targetTime,
      playbackRate: cmd.playbackRate ?? 1,
      stateUpdatedAtMs: cmd.stateUpdatedAtMs ?? nowMs,
      stateVersion: cmd.stateVersion ?? this.roomSyncState?.stateVersion,
      clockOffsetMs: cmd.clockOffsetMs ?? 0,
    };
    this.player.isRemoteSync = true;
    this.player.playing = this.roomSyncState.playing;
    this.player.playbackRate = this.roomSyncState.playbackRate;
    if (!cmd.fromHeartbeat || Math.abs(this.player.currentTime - targetTime) > 1.5) {
      this.player.currentTime = targetTime;
    }
    this.player.isRemoteSync = false;
  }

  /** Mo phong su kien iOS native fullscreen seeking/seeked tren <video>. */
  simulateNativeDomSeek(targetTimeSec: number, nowMs: number): void {
    this.player.currentTime = targetTimeSec;
    if (this.player.isRemoteSync) return;
    if (!this.canControl) {
      if (this.roomSyncState) {
        this.player.isRemoteSync = true;
        this.player.currentTime = computeRoomLivePosition(
          this.roomSyncState,
          this.roomSyncState.clockOffsetMs,
          nowMs,
        );
        this.player.playbackRate = this.roomSyncState.playbackRate;
        this.player.playing = this.roomSyncState.playing;
        this.player.isRemoteSync = false;
      }
      this.notices.push("READ_ONLY");
    }
  }

  /** Mo phong client gui HTTP sendRoomPlayback + chong split-brain khi nhan ket qua/loi. */
  sendPlaybackWithReconcile(
    server: VirtualRoomServer,
    action: RoomPlaybackAction,
    positionSec: number,
    playbackRate: number | undefined,
    nowMs: number,
  ): void {
    const versionBefore = this.latestVersion;
    const expectedPlaying =
      action === "play" ? true : action === "pause" ? false : this.player.playing;
    this.player.playing = expectedPlaying;
    this.player.currentTime = positionSec;
    if (typeof playbackRate === "number") {
      this.player.playbackRate = playbackRate;
    }

    const res = server.playback(
      this.memberId,
      this.memberId,
      action,
      positionSec,
      playbackRate,
      nowMs,
    );
    if (!res.ok) {
      this.applySnapshot({ ...server.state }, nowMs);
      this.notices.push(`REJECTED_${res.status}`);
      return;
    }

    if (
      !shouldAcceptRoomState({
        incomingVersion: res.snapshot.stateVersion,
        currentVersion: this.latestVersion,
        incomingUpdatedAtMs: res.snapshot.stateUpdatedAtMs,
        currentUpdatedAtMs: this.latestUpdatedAtMs,
      })
    ) {
      if (this.latestSnapshot) {
        this.applySnapshot(this.latestSnapshot, nowMs);
      }
      return;
    }

    this.lastSentVersion = res.snapshot.stateVersion ?? this.lastSentVersion;
    this.latestVersion = res.snapshot.stateVersion ?? this.latestVersion;
    this.latestUpdatedAtMs = res.snapshot.stateUpdatedAtMs;
    this.latestSnapshot = { ...res.snapshot };

    const mismatch = detectServerPlaybackMismatch({
      action,
      expectedPlaying,
      sentPositionSec: positionSec,
      sentPlaybackRate: playbackRate,
      serverSnapshot: res.snapshot,
      previousVersion: versionBefore,
    });
    if (mismatch) {
      this.applySnapshot(res.snapshot, nowMs);
    }
  }
}

test("shouldAcceptRoomState prioritizes stateVersion over skewed timestamps and falls back when absent", () => {
  assert.equal(
    shouldAcceptRoomState({
      incomingVersion: 4,
      currentVersion: 5,
      incomingUpdatedAtMs: 99_999,
      currentUpdatedAtMs: 10_000,
    }),
    false,
  );
  assert.equal(
    shouldAcceptRoomState({
      incomingVersion: 6,
      currentVersion: 5,
      incomingUpdatedAtMs: 9_000,
      currentUpdatedAtMs: 10_000,
    }),
    true,
  );
  assert.equal(
    shouldAcceptRoomState({
      incomingVersion: undefined,
      currentVersion: 5,
      incomingUpdatedAtMs: 11_000,
      currentUpdatedAtMs: 10_000,
    }),
    true,
  );
  assert.equal(
    shouldAcceptRoomState({
      incomingVersion: undefined,
      currentVersion: undefined,
      incomingUpdatedAtMs: 9_500,
      currentUpdatedAtMs: 10_000,
    }),
    false,
  );
});

test("shouldAcceptHeartbeat never skips for read-only viewers and avoids 2500ms blind block for actors", () => {
  assert.equal(
    shouldAcceptHeartbeat({
      canControlPlayback: false,
      incomingVersion: 10,
      currentVersion: 10,
      lastSentVersion: 12,
      incomingUpdatedAtMs: 20_000,
      currentUpdatedAtMs: 20_000,
    }),
    true,
  );

  assert.equal(
    shouldAcceptHeartbeat({
      canControlPlayback: true,
      incomingVersion: 11,
      currentVersion: 10,
      lastSentVersion: 12,
      incomingUpdatedAtMs: 21_000,
      currentUpdatedAtMs: 20_000,
    }),
    false,
  );

  assert.equal(
    shouldAcceptHeartbeat({
      canControlPlayback: true,
      incomingVersion: 12,
      currentVersion: 12,
      lastSentVersion: 12,
      incomingUpdatedAtMs: 21_000,
      currentUpdatedAtMs: 21_000,
    }),
    true,
  );
});

test("3-viewer virtual room: burst play/pause/seek/rate and out-of-order SSE converge without split-brain", () => {
  const now = 10_000;
  const server = new VirtualRoomServer("everyone");
  const host = new VirtualViewerClient("host", true, server.state, now);
  const viewerA = new VirtualViewerClient("viewerA", true, server.state, now);
  const viewerB = new VirtualViewerClient("viewerB", true, server.state, now);

  const r1 = server.playback("host", "Host", "seek", 250, 1, 10_200);
  const r2 = server.playback("viewerA", "Viewer A", "rate", 252, 1.5, 10_350);
  const r3 = server.playback("host", "Host", "pause", 260, 1.5, 10_500);
  const r4 = server.playback("viewerA", "Viewer A", "play", 260, 1.25, 10_700);
  assert.ok(r1.ok && r2.ok && r3.ok && r4.ok);

  assert.equal(viewerB.receivePlaybackEvent(r4.event, 10_750), true);
  assert.equal(viewerB.receivePlaybackEvent(r2.event, 10_800), false);
  assert.equal(viewerB.receivePlaybackEvent(r3.event, 10_850), false);

  host.receivePlaybackEvent(r4.event, 10_750);
  viewerA.receivePlaybackEvent(r4.event, 10_750);

  assert.equal(host.latestVersion, server.state.stateVersion);
  assert.equal(viewerA.latestVersion, server.state.stateVersion);
  assert.equal(viewerB.latestVersion, server.state.stateVersion);
  assert.equal(viewerB.player.playing, true);
  assert.equal(viewerB.player.playbackRate, 1.25);
});

test("host_only mode: iOS native seeking guard and HTTP 403 / 429 reconciliation prevent split-brain", () => {
  const now = 20_000;
  const server = new VirtualRoomServer("host_only");
  const host = new VirtualViewerClient("host", true, server.state, now);
  const viewerA = new VirtualViewerClient("viewerA", false, server.state, now);

  host.sendPlaybackWithReconcile(server, "seek", 500, 1, 20_100);
  const pauseRes = server.playback("host", "Host", "pause", 500, 1, 20_200);
  assert.ok(pauseRes.ok);
  viewerA.receivePlaybackEvent(pauseRes.event, 20_250);
  assert.equal(viewerA.player.currentTime, 500);
  assert.equal(viewerA.player.playing, false);

  viewerA.simulateNativeDomSeek(1200, 20_300);
  assert.equal(viewerA.player.currentTime, 500);
  assert.equal(viewerA.player.playing, false);
  assert.ok(viewerA.notices.includes("READ_ONLY"));

  viewerA.sendPlaybackWithReconcile(server, "play", 900, 1, 20_400);
  assert.equal(viewerA.player.playing, false);
  assert.equal(viewerA.player.currentTime, 500);
  assert.ok(viewerA.notices.includes("REJECTED_403"));

  server.state.controlMode = "everyone";
  server.rateLimitMemberIds.add("viewerB");
  const viewerB = new VirtualViewerClient("viewerB", true, server.state, 20_500);
  viewerB.sendPlaybackWithReconcile(server, "play", 888, 2, 20_600);
  assert.equal(viewerB.player.playing, false);
  assert.equal(viewerB.player.currentTime, 500);
  assert.ok(viewerB.notices.includes("REJECTED_429"));
});

test("everyone mode: HTTP response mismatch forces immediate client reconciliation", () => {
  const server = new VirtualRoomServer("everyone");
  const viewerA = new VirtualViewerClient("viewerA", true, server.state, 30_000);

  server.state = {
    ...server.state,
    playing: false,
    positionSec: 320,
    playbackRate: 1.5,
    stateVersion: 2,
    stateUpdatedAtMs: 30_050,
    serverNowMs: 30_050,
  };

  assert.equal(
    detectServerPlaybackMismatch({
      action: "play",
      expectedPlaying: true,
      sentPositionSec: 100,
      sentPlaybackRate: 1,
      serverSnapshot: server.state,
      previousVersion: 1,
    }),
    true,
  );

  viewerA.applySnapshot(server.state, 30_100);
  assert.equal(viewerA.player.playing, false);
  assert.equal(viewerA.player.currentTime, 320);
  assert.equal(viewerA.player.playbackRate, 1.5);
});

test("Host anchor triggers silently after buffering > 1.5s drift without notice spam", () => {
  const server = new VirtualRoomServer("host_only");
  const viewerA = new VirtualViewerClient("viewerA", false, server.state, 10_000);
  viewerA.notices = [];

  const roomState = {
    playing: true,
    positionSec: 100,
    playbackRate: 1,
    stateUpdatedAtMs: 10_000,
    clockOffsetMs: 0,
  };

  assert.equal(
    shouldTriggerHostAnchor({
      canControlPlayback: true,
      hasSyncAction: true,
      live: false,
      adBreakActive: false,
      isScrubbing: false,
      paused: false,
      ended: false,
      readyState: 4,
      wasBuffering: true,
      currentTimeSec: 101,
      roomState,
      nowMs: 14_000,
      lastAnchorAtMs: 0,
      remoteSyncUntilMs: 0,
    }),
    true,
  );

  assert.equal(
    shouldTriggerHostAnchor({
      canControlPlayback: true,
      hasSyncAction: true,
      live: false,
      adBreakActive: false,
      isScrubbing: false,
      paused: false,
      ended: false,
      readyState: 4,
      wasBuffering: true,
      currentTimeSec: 103,
      roomState,
      nowMs: 14_000,
      lastAnchorAtMs: 0,
      remoteSyncUntilMs: 0,
    }),
    false,
  );

  // Gia lap viewerA da phat them 4 giay den 104s trong luc host bi buffering o 101s
  viewerA.player.currentTime = 104;
  const anchorRes = server.playback("host", "Host", "anchor", 101, 1, 14_000);
  assert.ok(anchorRes.ok);
  viewerA.receivePlaybackEvent(anchorRes.event, 14_000);
  assert.equal(viewerA.notices.length, 0);
  assert.equal(viewerA.player.currentTime, 101);
});

test("everyone mode: non-host never triggers anchor even with canControlPlayback=true", () => {
  const roomState = {
    playing: true,
    positionSec: 100,
    playbackRate: 1,
    stateUpdatedAtMs: 10_000,
    clockOffsetMs: 0,
  };

  // Thanh vien thuong trong che do everyone (canControlPlayback=true, isRoomHost=false) khong gui anchor.
  assert.equal(
    shouldTriggerHostAnchor({
      canControlPlayback: true,
      isRoomHost: false,
      hasSyncAction: true,
      live: false,
      adBreakActive: false,
      isScrubbing: false,
      paused: false,
      ended: false,
      readyState: 4,
      wasBuffering: true,
      currentTimeSec: 101,
      roomState,
      nowMs: 14_000,
      lastAnchorAtMs: 0,
      remoteSyncUntilMs: 0,
    }),
    false,
  );

  // Chu phong (isRoomHost=true) van gui anchor khi lech > 1.5s sau buffering.
  assert.equal(
    shouldTriggerHostAnchor({
      canControlPlayback: true,
      isRoomHost: true,
      hasSyncAction: true,
      live: false,
      adBreakActive: false,
      isScrubbing: false,
      paused: false,
      ended: false,
      readyState: 4,
      wasBuffering: true,
      currentTimeSec: 101,
      roomState,
      nowMs: 14_000,
      lastAnchorAtMs: 0,
      remoteSyncUntilMs: 0,
    }),
    true,
  );
});

test("isSelfEchoPlaybackEvent suppresses own echoes and missing-actor stale versions without blocking other actors", () => {
  assert.equal(
    isSelfEchoPlaybackEvent({
      actorId: "host",
      selfMemberId: "host",
      incomingVersion: 12,
      lastSentVersion: 10,
    }),
    true,
  );

  assert.equal(
    isSelfEchoPlaybackEvent({
      actorId: "",
      selfMemberId: "host",
      incomingVersion: 10,
      lastSentVersion: 10,
    }),
    true,
  );

  assert.equal(
    isSelfEchoPlaybackEvent({
      actorId: "",
      selfMemberId: "host",
      incomingVersion: 11,
      lastSentVersion: 10,
    }),
    false,
  );

  assert.equal(
    isSelfEchoPlaybackEvent({
      actorId: "viewerA",
      selfMemberId: "host",
      incomingVersion: 10,
      lastSentVersion: 10,
    }),
    false,
  );

  assert.equal(
    isSelfEchoPlaybackEvent({
      actorId: "viewerA",
      selfMemberId: "host",
      incomingVersion: 11,
      lastSentVersion: 10,
    }),
    false,
  );
});

test("clock offset estimator preserves RTT-compensated offset against raw one-way SSE and high-RTT spikes", () => {
  const initial = createClockOffsetState();
  // Mau SSE dau tien khoi tao offset khi chua co RTT.
  const afterInitialOneWay = applyOneWayClockSample(initial, 10_500, 10_000);
  assert.equal(afterInitialOneWay.offsetMs, 500);
  assert.equal(afterInitialOneWay.hasRttSample, false);

  // Mau POST co RTT=40ms (sent=10_000, recv=10_040 -> mid=10_020, server=10_220 -> offset=200ms).
  const afterRtt = applyRttClockSample(afterInitialOneWay, 10_220, 10_000, 10_040);
  assert.equal(afterRtt.offsetMs, 200);
  assert.equal(afterRtt.bestRttMs, 40);
  assert.equal(afterRtt.hasRttSample, true);

  // Goi SSE 1 chieu sau do KHONG duoc ghi de offset da bu RTT.
  const afterLateOneWay = applyOneWayClockSample(afterRtt, 11_900, 11_000);
  assert.equal(afterLateOneWay.offsetMs, 200);

  // Goi POST RTT qua cao (4500ms) bi bo qua khi dong ho khong nhay > 5000ms.
  const afterSpike = applyRttClockSample(afterRtt, 15_000, 10_000, 14_500);
  assert.equal(afterSpike.offsetMs, 200);

  // Mau POST RTT tot hon (20ms) cap nhat lai bestRttMs va offset.
  const afterBetter = applyRttClockSample(afterRtt, 20_250, 20_000, 20_020);
  assert.equal(afterBetter.bestRttMs, 20);
  assert.equal(afterBetter.offsetMs, 240);

  // Nhay dong ho lon (> 5000ms) van duoc cap nhat de tranh ket offset cu.
  const afterJump = applyRttClockSample(afterBetter, 50_000, 30_000, 30_100);
  assert.equal(afterJump.offsetMs, 19_950);

  // Gia tri khong huu han khong lam hong state.
  assert.equal(applyRttClockSample(afterJump, Number.NaN, 30_000, 30_100), afterJump);
});

test("version ordering with self-echo and stripVolatileTokenParams behave stably", () => {
  // Out-of-order stale version van bi loai truoc khi xet echo.
  assert.equal(
    shouldAcceptRoomState({
      incomingVersion: 4,
      currentVersion: 5,
      incomingUpdatedAtMs: 50_000,
      currentUpdatedAtMs: 40_000,
    }),
    false,
  );
  // Cung version nhung updatedAtMs moi hon duoc chap nhan de cap nhat metadata (va co the chan seek neu la self-echo).
  assert.equal(
    shouldAcceptRoomState({
      incomingVersion: 5,
      currentVersion: 5,
      incomingUpdatedAtMs: 41_000,
      currentUpdatedAtMs: 40_000,
    }),
    true,
  );
  assert.equal(
    stripVolatileTokenParams(
      "https://cdn.example/video/master.m3u8?source=tv&token=abc&exp=123&X-Amz-Signature=xyz",
    ),
    "https://cdn.example/video/master.m3u8?source=tv",
  );
  assert.equal(
    stripVolatileTokenParams("/api/adult/stream/abc.m3u8?sig=1&expires=2"),
    "/api/adult/stream/abc.m3u8",
  );
});
