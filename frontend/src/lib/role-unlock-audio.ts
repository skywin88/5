"use client";

/**
 * Bo tong hop am thanh vat ly Web Audio API (Huong A) cho hieu ung mo khoa VIP / Mod.
 * Khong can tai file audio ngoai; tu dong dong bo theo toc do 0.75x.
 */

export type RoleUnlockVariant = "vip" | "mod";

interface FoleyContextState {
  ctx: AudioContext;
  bus: DynamicsCompressorNode;
}

let cachedState: FoleyContextState | null = null;

function getAudioState(): FoleyContextState | null {
  if (typeof window === "undefined") return null;
  const Ctx =
    window.AudioContext ||
    (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  try {
    if (!cachedState) {
      const ctx = new Ctx();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.002;
      comp.release.value = 0.16;
      const master = ctx.createGain();
      master.gain.value = 0.92;
      comp.connect(master).connect(ctx.destination);
      cachedState = { ctx, bus: comp };
    }
    if (cachedState.ctx.state === "suspended") {
      void cachedState.ctx.resume().catch(() => undefined);
    }
    return cachedState.ctx.state === "running" ? cachedState : null;
  } catch {
    return null;
  }
}

export function resumeRoleUnlockAudio(): boolean {
  return getAudioState() !== null;
}

function createNoiseBuffer(ctx: AudioContext, durationSec = 1.2): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function triggerShellSnap(
  ctx: AudioContext,
  bus: AudioNode,
  when: number,
  intensity = 1,
  bodyFreq = 260,
  brittleFreq = 4600,
) {
  const bodySrc = ctx.createBufferSource();
  bodySrc.buffer = createNoiseBuffer(ctx, 0.045);
  const bodyBp = ctx.createBiquadFilter();
  bodyBp.type = "bandpass";
  bodyBp.frequency.setValueAtTime(bodyFreq, when);
  bodyBp.Q.value = 3.2;
  const bodyGain = ctx.createGain();
  bodyGain.gain.setValueAtTime(0.001, when);
  bodyGain.gain.linearRampToValueAtTime(0.36 * intensity, when + 0.0018);
  bodyGain.gain.exponentialRampToValueAtTime(0.001, when + 0.026);
  bodySrc.connect(bodyBp).connect(bodyGain).connect(bus);
  bodySrc.start(when);

  const snapSrc = ctx.createBufferSource();
  snapSrc.buffer = createNoiseBuffer(ctx, 0.03);
  const snapBp = ctx.createBiquadFilter();
  snapBp.type = "bandpass";
  snapBp.frequency.setValueAtTime(brittleFreq, when);
  snapBp.Q.value = 1.6;
  const snapHp = ctx.createBiquadFilter();
  snapHp.type = "highpass";
  snapHp.frequency.setValueAtTime(2100, when);
  const snapGain = ctx.createGain();
  snapGain.gain.setValueAtTime(0.001, when);
  snapGain.gain.linearRampToValueAtTime(0.45 * intensity, when + 0.001);
  snapGain.gain.exponentialRampToValueAtTime(0.001, when + 0.015);
  snapSrc.connect(snapBp).connect(snapHp).connect(snapGain).connect(bus);
  snapSrc.start(when);

  const ping = ctx.createOscillator();
  const pingGain = ctx.createGain();
  ping.type = "triangle";
  ping.frequency.setValueAtTime(bodyFreq * 3.4, when);
  ping.frequency.exponentialRampToValueAtTime(bodyFreq * 1.1, when + 0.014);
  pingGain.gain.setValueAtTime(0.14 * intensity, when);
  pingGain.gain.exponentialRampToValueAtTime(0.001, when + 0.016);
  ping.connect(pingGain).connect(bus);
  ping.start(when);
  ping.stop(when + 0.018);
}

/** Pha 1: am tram toi man hinh. */
export function playBlackoutSfx(): void {
  const state = getAudioState();
  if (!state) return;
  const { ctx, bus } = state;
  const now = ctx.currentTime;

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.setValueAtTime(98, now);
  osc.frequency.exponentialRampToValueAtTime(34, now + 0.42);
  gain.gain.setValueAtTime(0.001, now);
  gain.gain.linearRampToValueAtTime(0.24, now + 0.03);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
  osc.connect(gain).connect(bus);
  osc.start(now);
  osc.stop(now + 0.48);

  const air = ctx.createBufferSource();
  air.buffer = createNoiseBuffer(ctx, 0.35);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.setValueAtTime(520, now);
  lp.frequency.exponentialRampToValueAtTime(90, now + 0.32);
  const aGain = ctx.createGain();
  aGain.gain.setValueAtTime(0.001, now);
  aGain.gain.linearRampToValueAtTime(0.07, now + 0.04);
  aGain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);
  air.connect(lp).connect(aGain).connect(bus);
  air.start(now);
}

/** Pha 2: 4 nhip nut vo cung (kieu vo trung day ran nut dan). */
export function playShellCrackSfx(waveNum: 1 | 2 | 3 | 4): void {
  const state = getAudioState();
  if (!state) return;
  const { ctx, bus } = state;
  const now = ctx.currentTime;

  const schedules: Record<number, Array<{ t: number; amp: number; body: number; hi: number }>> = {
    1: [
      { t: 0.0, amp: 0.72, body: 225, hi: 3900 },
      { t: 0.048, amp: 0.42, body: 270, hi: 4800 },
    ],
    2: [
      { t: 0.0, amp: 0.85, body: 235, hi: 4200 },
      { t: 0.032, amp: 0.55, body: 295, hi: 5200 },
      { t: 0.088, amp: 0.48, body: 250, hi: 4600 },
    ],
    3: [
      { t: 0.0, amp: 0.95, body: 245, hi: 4400 },
      { t: 0.022, amp: 0.7, body: 310, hi: 5600 },
      { t: 0.056, amp: 0.62, body: 280, hi: 5100 },
      { t: 0.105, amp: 0.5, body: 330, hi: 6100 },
    ],
    4: [
      { t: 0.0, amp: 1.05, body: 215, hi: 4100 },
      { t: 0.018, amp: 0.88, body: 290, hi: 5500 },
      { t: 0.042, amp: 0.82, body: 340, hi: 6400 },
      { t: 0.074, amp: 0.74, body: 265, hi: 5800 },
      { t: 0.118, amp: 0.65, body: 360, hi: 6900 },
    ],
  };

  const hits = schedules[waveNum] ?? schedules[1];
  for (const h of hits) {
    triggerShellSnap(
      ctx,
      bus,
      now + h.t,
      h.amp,
      h.body + (Math.random() - 0.5) * 18,
      h.hi + (Math.random() - 0.5) * 350,
    );
  }
}

/** Pha 3: rut luoi thep keo dai muot ("xoet ra tu tu") cho tung doi canh (1 -> 2 -> 3). */
export function playBladeUnsheatheSfx(
  pairNum: 1 | 2 | 3,
  variant: RoleUnlockVariant,
  speed = 0.75,
): void {
  const state = getAudioState();
  if (!state) return;
  const { ctx, bus } = state;
  const now = ctx.currentTime;

  const timeScale = Math.min(1.6, Math.max(0.7, 1 / speed));
  const drawDur = (pairNum === 3 ? 0.62 : 0.5) * timeScale;
  const ringDur = (pairNum === 3 ? 1.15 : 0.78) * timeScale;
  const basePitch = pairNum === 1 ? 1.0 : pairNum === 2 ? 1.12 : 1.25;
  const pitchScale = variant === "mod" ? basePitch + 0.1 : basePitch;

  const scrapeSrc = ctx.createBufferSource();
  scrapeSrc.buffer = createNoiseBuffer(ctx, drawDur + 0.15);

  const bp1 = ctx.createBiquadFilter();
  bp1.type = "bandpass";
  bp1.Q.value = 11.5;
  bp1.frequency.setValueAtTime(680 * pitchScale, now);
  bp1.frequency.exponentialRampToValueAtTime(3400 * pitchScale, now + drawDur * 0.68);
  bp1.frequency.exponentialRampToValueAtTime(5200 * pitchScale, now + drawDur);

  const bp2 = ctx.createBiquadFilter();
  bp2.type = "bandpass";
  bp2.Q.value = 7.5;
  bp2.frequency.setValueAtTime(1650 * pitchScale, now);
  bp2.frequency.exponentialRampToValueAtTime(6800 * pitchScale, now + drawDur * 0.9);

  const scrapeGain = ctx.createGain();
  scrapeGain.gain.setValueAtTime(0.0001, now);
  scrapeGain.gain.linearRampToValueAtTime(0.24, now + drawDur * 0.22);
  scrapeGain.gain.setValueAtTime(0.27, now + drawDur * 0.55);
  scrapeGain.gain.exponentialRampToValueAtTime(0.0008, now + drawDur + 0.08);

  scrapeSrc.connect(bp1).connect(scrapeGain);
  scrapeSrc.connect(bp2).connect(scrapeGain);
  scrapeGain.connect(bus);
  scrapeSrc.start(now);

  const sliceSrc = ctx.createBufferSource();
  sliceSrc.buffer = createNoiseBuffer(ctx, drawDur + 0.15);
  const sliceBp = ctx.createBiquadFilter();
  sliceBp.type = "bandpass";
  sliceBp.Q.value = 2.0;
  sliceBp.frequency.setValueAtTime(2200 * pitchScale, now);
  sliceBp.frequency.exponentialRampToValueAtTime(6600 * pitchScale, now + drawDur);
  const sliceGain = ctx.createGain();
  sliceGain.gain.setValueAtTime(0.0001, now);
  sliceGain.gain.linearRampToValueAtTime(0.14, now + drawDur * 0.35);
  sliceGain.gain.exponentialRampToValueAtTime(0.0008, now + drawDur + 0.06);
  sliceSrc.connect(sliceBp).connect(sliceGain).connect(bus);
  sliceSrc.start(now);

  const baseSteel = 1440 * pitchScale;
  const modeRatios = [
    { r: 1.0, amp: 0.065, decay: ringDur * 0.88 },
    { r: 1.58, amp: 0.075, decay: ringDur },
    { r: 2.31, amp: 0.055, decay: ringDur * 0.92 },
    { r: 3.17, amp: 0.036, decay: ringDur * 0.78 },
    { r: 4.19, amp: 0.022, decay: ringDur * 0.62 },
  ];

  const swellTime = drawDur * 0.42;
  modeRatios.forEach((m, idx) => {
    const freq = baseSteel * m.r;
    if (freq > 13500) return;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * 0.94, now);
    osc.frequency.exponentialRampToValueAtTime(freq + (idx % 2 === 0 ? 3.5 : -3.5), now + swellTime);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(m.amp, now + swellTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + swellTime + m.decay);

    osc.connect(gain).connect(bus);
    osc.start(now);
    osc.stop(now + swellTime + m.decay + 0.05);
  });
}

/** Pha 4: chot kim loai khi bat khung Unlock Vip / Unlock Mod. */
export function playUnlockLatchSfx(variant: RoleUnlockVariant): void {
  const state = getAudioState();
  if (!state) return;
  const { ctx, bus } = state;
  const now = ctx.currentTime;

  triggerShellSnap(ctx, bus, now, 0.72, variant === "mod" ? 200 : 190, variant === "mod" ? 4100 : 3800);

  const sub = ctx.createOscillator();
  const sGain = ctx.createGain();
  sub.type = "sine";
  sub.frequency.setValueAtTime(variant === "mod" ? 96 : 92, now);
  sub.frequency.exponentialRampToValueAtTime(variant === "mod" ? 46 : 44, now + 0.34);
  sGain.gain.setValueAtTime(0.2, now);
  sGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
  sub.connect(sGain).connect(bus);
  sub.start(now);
  sub.stop(now + 0.4);

  const harmonics = variant === "mod" ? [2120, 3180] : [1960, 2940];
  harmonics.forEach((f, i) => {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f, now);
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.028 / (i + 1), now + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);
    osc.connect(g).connect(bus);
    osc.start(now);
    osc.stop(now + 0.5);
  });
}

export function playOkClickSfx(): void {
  const state = getAudioState();
  if (!state) return;
  triggerShellSnap(state.ctx, state.bus, state.ctx.currentTime, 0.42, 320, 4200);
}
