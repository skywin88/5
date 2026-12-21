import type { ActiveSeason } from "@/components/layout/seasonal-sprites";
import type { SeasonalFrostLevel } from "@/lib/studio-types";

export type SeasonalClickSfxKind = "rain" | "winter" | "leaves";

export interface SeasonalSurfaceSfxInput {
  season: ActiveSeason | null;
  target: Element | null;
  activeCardFrost: SeasonalFrostLevel;
  activeSectionFrost: SeasonalFrostLevel;
  activePanelFrost: SeasonalFrostLevel;
  activeRainDrip: SeasonalFrostLevel;
}

const SEASONAL_SFX_SELECTOR =
  ".seasonal-movie-card, .seasonal-frost-panel, .seasonal-section-bar, .seasonal-snow-cap";

const CLIP_URLS = {
  rain: "/audio/seasonal/rain-loop.mp3",
  thunder: "/audio/seasonal/thunder-crack.mp3",
  summer: "/audio/seasonal/summer-breeze.mp3",
} as const;

type ClipKey = keyof typeof CLIP_URLS;

/**
 * Chon hieu ung am thanh bam dung voi be mat dang co hieu ung thoi tiet.
 * Tra ve null neu the khong co hieu ung tuong ung de tranh keu vo ly.
 */
export function resolveSeasonalClickSound(
  input: SeasonalSurfaceSfxInput,
): SeasonalClickSfxKind | null {
  const { season, target, activeCardFrost, activeSectionFrost, activePanelFrost, activeRainDrip } =
    input;
  if (!season || !target) return null;

  const matched = target.closest(SEASONAL_SFX_SELECTOR);
  if (!matched) return null;

  const isCard = matched.classList.contains("seasonal-movie-card");
  const isPanel = matched.classList.contains("seasonal-frost-panel");
  const isSection =
    matched.classList.contains("seasonal-section-bar") ||
    matched.classList.contains("seasonal-snow-cap");

  if (season === "winter") {
    if (isCard && activeCardFrost !== "off") return "winter";
    if (isPanel && activePanelFrost !== "off") return "winter";
    if (isSection && activeSectionFrost !== "off") return "winter";
    return null;
  }

  if (season === "rain") {
    // Panel (tim kiem/chat/binh luan) luon nam duoi mua; the va muc lon bam theo cau hinh dong nuoc.
    if (isPanel) return "rain";
    if ((isCard || isSection) && activeRainDrip !== "off") return "rain";
    return null;
  }

  if (season === "fall" || season === "spring" || season === "moonlight") {
    if (isCard || isPanel || isSection) return "leaves";
  }

  return null;
}

function buildNoiseBuffer(ctx: AudioContext, seconds: number, kind: "pink" | "brown"): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch += 1) {
    const data = buf.getChannelData(ch);
    if (kind === "pink") {
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      let b3 = 0;
      let b4 = 0;
      let b5 = 0;
      let b6 = 0;
      for (let i = 0; i < len; i += 1) {
        const w = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.075;
        b6 = w * 0.115926;
      }
    } else {
      let last = 0;
      for (let i = 0; i < len; i += 1) {
        const w = Math.random() * 2 - 1;
        last = (last + 0.024 * w) / 1.024;
        data[i] = last * 1.18;
      }
    }
    const fade = Math.min(2048, Math.floor(len * 0.05));
    for (let i = 0; i < fade; i += 1) {
      const k = i / fade;
      data[i] = data[i] * k + data[len - fade + i] * (1 - k);
    }
  }
  return buf;
}

export interface SeasonalSyncState {
  soundEnabled: boolean;
  ambientEnabled: boolean;
  season: ActiveSeason | null;
  volumePercent: number;
  thunderEnabled: boolean;
}

/**
 * Bo dieu khien am thanh theo mua nhe nhat cho browser:
 * - Chi tai file MP3 cua dung mua dang bat sau lan tuong tac dau tien.
 * - Giai ma + phat tach luong phan cung, suspend hoan toan khi tat hoac xem phim.
 */
export class SeasonalAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private pinkNoise: AudioBuffer | null = null;
  private brownNoise: AudioBuffer | null = null;

  private clipCache = new Map<ClipKey, AudioBuffer>();
  private clipPending = new Map<ClipKey, Promise<AudioBuffer | null>>();

  private unlocked = false;
  private activeAmbientKey: ActiveSeason | null = null;
  private ambientCleanup: (() => void) | null = null;
  private ambientGeneration = 0;
  private lastThunderAt = 0;
  private lastSfxAt = 0;

  private state: SeasonalSyncState = {
    soundEnabled: false,
    ambientEnabled: false,
    season: null,
    volumePercent: 65,
    thunderEnabled: true,
  };

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtor =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return null;
      this.ctx = new AudioCtor();
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -12;
      this.limiter.knee.value = 18;
      this.limiter.ratio.value = 6;
      this.limiter.attack.value = 0.004;
      this.limiter.release.value = 0.18;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0;
      this.masterGain.connect(this.limiter);
      this.limiter.connect(this.ctx.destination);
    }
    return this.ctx;
  }

  private ensureNoiseBuffers(ctx: AudioContext) {
    if (!this.pinkNoise) this.pinkNoise = buildNoiseBuffer(ctx, 6, "pink");
    if (!this.brownNoise) this.brownNoise = buildNoiseBuffer(ctx, 6, "brown");
  }

  private targetGain(): number {
    const clamped = Math.max(0, Math.min(100, this.state.volumePercent));
    return (clamped / 100) * 0.85;
  }

  private loadClip(key: ClipKey): Promise<AudioBuffer | null> {
    const cached = this.clipCache.get(key);
    if (cached) return Promise.resolve(cached);

    const existing = this.clipPending.get(key);
    if (existing) return existing;

    const task = (async () => {
      try {
        const res = await fetch(CLIP_URLS[key], { cache: "force-cache" });
        if (!res.ok) return null;
        const arr = await res.arrayBuffer();
        const ctx = this.ensureContext();
        if (!ctx) return null;
        const decoded = await ctx.decodeAudioData(arr);
        this.clipCache.set(key, decoded);
        return decoded;
      } catch {
        return null;
      } finally {
        this.clipPending.delete(key);
      }
    })();

    this.clipPending.set(key, task);
    return task;
  }

  private stopAmbientNodes() {
    this.ambientGeneration += 1;
    if (this.ambientCleanup) {
      this.ambientCleanup();
      this.ambientCleanup = null;
    }
    this.activeAmbientKey = null;
  }

  private suspendContext() {
    if (!this.ctx || !this.masterGain) return;
    this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
    if (this.ctx.state === "running") {
      void this.ctx.suspend().catch(() => {});
    }
  }

  public unlockFromGesture() {
    this.unlocked = true;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === "suspended" && (this.state.soundEnabled || this.state.ambientEnabled)) {
      void ctx.resume().catch(() => {});
    }
    this.reconcile();
  }

  public sync(next: SeasonalSyncState) {
    const prevSeason = this.state.season;
    const prevAmbient = this.state.ambientEnabled;
    this.state = next;
    if (prevSeason !== next.season || (prevAmbient && !next.ambientEnabled)) {
      this.stopAmbientNodes();
    }
    this.reconcile();
  }

  private reconcile() {
    const { soundEnabled, ambientEnabled, season, thunderEnabled } = this.state;
    if (!soundEnabled || !season || !this.unlocked) {
      this.stopAmbientNodes();
      this.suspendContext();
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.masterGain.gain.setTargetAtTime(this.targetGain(), ctx.currentTime, 0.14);

    if (!ambientEnabled) {
      this.stopAmbientNodes();
      return;
    }

    if (this.activeAmbientKey === season) return;
    this.stopAmbientNodes();
    this.activeAmbientKey = season;
    const gen = ++this.ambientGeneration;

    if (season === "rain") {
      if (thunderEnabled) {
        void this.loadClip("thunder");
      }
      void this.loadClip("rain").then((buf) => {
        if (!buf || gen !== this.ambientGeneration) return;
        this.mountBufferLoop(buf, 0.86);
      });
      return;
    }

    if (season === "summer") {
      void this.loadClip("summer").then((buf) => {
        if (!buf || gen !== this.ambientGeneration) return;
        this.mountBufferLoop(buf, 0.8);
      });
      return;
    }

    if (season === "winter") {
      this.mountWinterWind(gen);
      return;
    }

    this.mountLeafAmbient(gen);
  }

  private mountBufferLoop(buffer: AudioBuffer, level: number) {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.45);
    src.connect(gain);
    gain.connect(master);
    src.start(t);

    this.ambientCleanup = () => {
      try {
        src.stop();
      } catch {
        // Da dung truoc do.
      }
      src.disconnect();
      gain.disconnect();
    };
  }

  private mountWinterWind(gen: number) {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || gen !== this.ambientGeneration) return;
    this.ensureNoiseBuffers(ctx);
    if (!this.brownNoise || !this.pinkNoise) return;

    const t = ctx.currentTime;
    const s1 = ctx.createBufferSource();
    s1.buffer = this.brownNoise;
    s1.loop = true;
    s1.playbackRate.value = 0.9;
    const bp1 = ctx.createBiquadFilter();
    bp1.type = "bandpass";
    bp1.frequency.value = 280;
    bp1.Q.value = 2.6;

    const lfo1 = ctx.createOscillator();
    lfo1.frequency.value = 0.14;
    const lg1 = ctx.createGain();
    lg1.gain.value = 135;
    lfo1.connect(lg1);
    lg1.connect(bp1.frequency);

    const mod = ctx.createGain();
    mod.gain.value = 0.8;
    const ampLfo = ctx.createOscillator();
    ampLfo.frequency.value = 0.11;
    const ampD = ctx.createGain();
    ampD.gain.value = 0.3;
    ampLfo.connect(ampD);
    ampD.connect(mod.gain);

    const s2 = ctx.createBufferSource();
    s2.buffer = this.pinkNoise;
    s2.loop = true;
    s2.playbackRate.value = 0.78;
    const lp2 = ctx.createBiquadFilter();
    lp2.type = "lowpass";
    lp2.frequency.value = 680;
    const g2 = ctx.createGain();
    g2.gain.value = 0.25;

    const out = ctx.createGain();
    out.gain.setValueAtTime(0.001, t);
    out.gain.linearRampToValueAtTime(0.75, t + 0.45);

    s1.connect(bp1);
    bp1.connect(mod);
    mod.connect(out);
    s2.connect(lp2);
    lp2.connect(g2);
    g2.connect(out);
    out.connect(master);

    [s1, s2, lfo1, ampLfo].forEach((node) => node.start(t));

    this.ambientCleanup = () => {
      [s1, s2, lfo1, ampLfo].forEach((node) => {
        try {
          node.stop();
        } catch {
          // Bo qua.
        }
      });
      out.disconnect();
    };
  }

  private mountLeafAmbient(gen: number) {
    const ctx = this.ctx;
    const master = this.masterGain;
    if (!ctx || !master || gen !== this.ambientGeneration) return;
    this.ensureNoiseBuffers(ctx);
    if (!this.pinkNoise) return;

    const pink = this.pinkNoise;
    const t = ctx.currentTime;
    const breeze = ctx.createBufferSource();
    breeze.buffer = pink;
    breeze.loop = true;
    breeze.playbackRate.value = 0.88;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 860;
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(0.001, t);
    bg.gain.linearRampToValueAtTime(0.28, t + 0.45);
    breeze.connect(lp);
    lp.connect(bg);
    bg.connect(master);
    breeze.start(t);

    const rustle = () => {
      if (!this.ctx || !this.masterGain || gen !== this.ambientGeneration) return;
      const now = this.ctx.currentTime;
      const count = 3 + Math.floor(Math.random() * 2);
      for (let i = 0; i < count; i += 1) {
        const off = now + i * (0.11 + Math.random() * 0.1);
        const s = this.ctx.createBufferSource();
        s.buffer = pink;
        const bp = this.ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = 1200 + Math.random() * 1350;
        bp.Q.value = 1.65;
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.0001, off);
        g.gain.linearRampToValueAtTime(0.28, off + 0.07);
        g.gain.exponentialRampToValueAtTime(0.0001, off + 0.46);
        s.connect(bp);
        bp.connect(g);
        g.connect(this.masterGain);
        s.start(off, Math.random() * 3.2, 0.52);
      }
    };

    const timer = window.setInterval(rustle, 2200);
    this.ambientCleanup = () => {
      window.clearInterval(timer);
      try {
        breeze.stop();
      } catch {
        // Bo qua.
      }
      bg.disconnect();
    };
  }

  public playThunder() {
    if (
      !this.unlocked ||
      !this.state.soundEnabled ||
      !this.state.ambientEnabled ||
      !this.state.thunderEnabled ||
      this.state.season !== "rain"
    ) {
      return;
    }
    const nowMs = Date.now();
    if (nowMs - this.lastThunderAt < 1800) return;
    this.lastThunderAt = nowMs;

    void this.loadClip("thunder").then((buf) => {
      if (!buf || !this.ctx || !this.masterGain) return;
      if (!this.state.soundEnabled || !this.state.ambientEnabled || this.state.season !== "rain") {
        return;
      }
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const g = this.ctx.createGain();
      g.gain.value = 0.95;
      src.connect(g);
      g.connect(this.masterGain);
      src.start(this.ctx.currentTime);
    });
  }

  public playClickSfx(kind: SeasonalClickSfxKind) {
    if (!this.state.soundEnabled || !this.state.season) return;
    this.unlocked = true;
    const nowMs = Date.now();
    if (nowMs - this.lastSfxAt < 110) return;
    this.lastSfxAt = nowMs;

    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    this.masterGain.gain.setTargetAtTime(this.targetGain(), ctx.currentTime, 0.04);
    this.ensureNoiseBuffers(ctx);
    const pink = this.pinkNoise;
    if (!pink) return;

    const now = ctx.currentTime;
    const pitchJitter = 0.92 + Math.random() * 0.16;

    if (kind === "winter") {
      const snapOsc = ctx.createOscillator();
      snapOsc.type = "triangle";
      snapOsc.frequency.setValueAtTime(2100 * pitchJitter, now);
      snapOsc.frequency.exponentialRampToValueAtTime(340, now + 0.025);
      const snapG = ctx.createGain();
      snapG.gain.setValueAtTime(0.38, now);
      snapG.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
      snapOsc.connect(snapG);
      snapG.connect(this.masterGain);
      snapOsc.start(now);
      snapOsc.stop(now + 0.04);

      const shards = [
        { off: 0, freq: 2450, dur: 0.055, gain: 0.78 },
        { off: 0.032, freq: 3400, dur: 0.045, gain: 0.62 },
        { off: 0.075, freq: 1750, dur: 0.075, gain: 0.56 },
        { off: 0.125, freq: 4100, dur: 0.05, gain: 0.38 },
      ];
      for (const sh of shards) {
        const s = ctx.createBufferSource();
        s.buffer = pink;
        const bp = ctx.createBiquadFilter();
        bp.type = "bandpass";
        bp.frequency.value = sh.freq * pitchJitter;
        bp.Q.value = 3.2;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + sh.off);
        g.gain.linearRampToValueAtTime(sh.gain, now + sh.off + 0.002);
        g.gain.exponentialRampToValueAtTime(0.0001, now + sh.off + sh.dur);
        s.connect(bp);
        bp.connect(g);
        g.connect(this.masterGain);
        s.start(now + sh.off, Math.random() * 2, sh.dur + 0.02);
      }
      return;
    }

    if (kind === "rain") {
      const thud = ctx.createOscillator();
      thud.type = "sine";
      thud.frequency.setValueAtTime(145 * pitchJitter, now);
      thud.frequency.exponentialRampToValueAtTime(52, now + 0.06);
      const tg = ctx.createGain();
      tg.gain.setValueAtTime(0.36, now);
      tg.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
      thud.connect(tg);
      tg.connect(this.masterGain);
      thud.start(now);
      thud.stop(now + 0.08);

      const squish = ctx.createBufferSource();
      squish.buffer = pink;
      const sbp = ctx.createBiquadFilter();
      sbp.type = "bandpass";
      sbp.Q.value = 2.0;
      sbp.frequency.setValueAtTime(420, now);
      sbp.frequency.exponentialRampToValueAtTime(1700 * pitchJitter, now + 0.07);
      sbp.frequency.exponentialRampToValueAtTime(760, now + 0.24);
      const sg = ctx.createGain();
      sg.gain.setValueAtTime(0.0001, now);
      sg.gain.linearRampToValueAtTime(0.78, now + 0.025);
      sg.gain.exponentialRampToValueAtTime(0.0001, now + 0.27);
      squish.connect(sbp);
      sbp.connect(sg);
      sg.connect(this.masterGain);
      squish.start(now, Math.random() * 2, 0.29);

      const drops = [
        { off: 0.045, f0: 720, f1: 1220, dur: 0.032 },
        { off: 0.095, f0: 980, f1: 1580, dur: 0.028 },
        { off: 0.145, f0: 1180, f1: 1850, dur: 0.026 },
      ];
      for (const d of drops) {
        const osc = ctx.createOscillator();
        osc.type = "sine";
        osc.frequency.setValueAtTime(d.f0 * pitchJitter, now + d.off);
        osc.frequency.exponentialRampToValueAtTime(d.f1 * pitchJitter, now + d.off + d.dur);
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, now + d.off);
        g.gain.linearRampToValueAtTime(0.12, now + d.off + 0.004);
        g.gain.exponentialRampToValueAtTime(0.0001, now + d.off + d.dur);
        osc.connect(g);
        g.connect(this.masterGain);
        osc.start(now + d.off);
        osc.stop(now + d.off + d.dur + 0.01);
      }
      return;
    }

    const steps = [0, 0.035, 0.08, 0.13];
    steps.forEach((off, idx) => {
      const s = ctx.createBufferSource();
      s.buffer = pink;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = (1350 + idx * 360 + Math.random() * 280) * pitchJitter;
      bp.Q.value = 1.9;
      const g = ctx.createGain();
      const dur = 0.065 + idx * 0.025;
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.linearRampToValueAtTime(0.72 - idx * 0.1, now + off + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + dur);
      s.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain!);
      s.start(now + off, Math.random() * 2, dur + 0.02);
    });
  }

  public dispose() {
    this.stopAmbientNodes();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
      this.masterGain = null;
      this.limiter = null;
    }
  }
}
