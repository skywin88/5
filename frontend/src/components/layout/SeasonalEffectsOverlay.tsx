"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { CloudRain, Sparkles, Volume2, VolumeX, X } from "lucide-react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import {
  SeasonalAudioEngine,
  resolveSeasonalClickSound,
} from "@/components/layout/seasonal-audio";
import {
  buildSeasonSprites,
  drawFirefly,
  drawLightningStrike,
  drawRainDrop,
  drawRainSplash,
  drawSunDustMote,
  spawnLightningStrike,
  type ActiveSeason,
  type LightningStrike,
  type RainSplash,
  type SeasonalParticle,
  type SeasonSpriteBank,
} from "@/components/layout/seasonal-sprites";
import {
  DEFAULT_SEASONAL_TARGETS,
  type FallLeafStyle,
  type RainEffectStyle,
  type RainThunderFrequency,
  type SeasonalEffectMode,
  type SeasonalFrostLevel,
  type SeasonalIntensity,
  type SeasonalTargetArea,
  type SpringEffectStyle,
  type SummerSunLevel,
} from "@/lib/studio-types";

const HIDE_STORAGE_KEY = "rapphim.seasonalHidden";
const HIDE_EVENT = "rapphim:seasonal-hidden";
const AUDIO_MUTE_STORAGE_KEY = "rapphim.seasonalAudioMuted";
const AUDIO_MUTE_EVENT = "rapphim:seasonal-audio-muted";

const SEASON_LABELS: Record<ActiveSeason, string> = {
  spring: "Hoa xuân",
  summer: "Nắng & đom đóm",
  fall: "Lá thu",
  winter: "Tuyết đông",
  rain: "Mưa rơi",
  moonlight: "Đêm ánh trăng",
};

function subscribeHidden(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(HIDE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(HIDE_EVENT, onChange);
  };
}

function getHiddenSnapshot(): boolean {
  try {
    return window.localStorage.getItem(HIDE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeAudioMuted(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(AUDIO_MUTE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(AUDIO_MUTE_EVENT, onChange);
  };
}

function getAudioMutedSnapshot(): boolean {
  try {
    return window.localStorage.getItem(AUDIO_MUTE_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeDocumentHidden(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function getDocumentHiddenSnapshot(): boolean {
  return document.hidden;
}

function hasActiveUnmutedMedia(): boolean {
  const mediaList = document.querySelectorAll<HTMLMediaElement>("video, audio");
  for (let i = 0; i < mediaList.length; i += 1) {
    const el = mediaList[i];
    if (!el.paused && !el.ended && !el.muted && el.volume > 0) {
      return true;
    }
  }
  return false;
}

function subscribeFullscreen(onChange: () => void) {
  document.addEventListener("fullscreenchange", onChange);
  document.addEventListener("webkitfullscreenchange", onChange);
  return () => {
    document.removeEventListener("fullscreenchange", onChange);
    document.removeEventListener("webkitfullscreenchange", onChange);
  };
}

function getFullscreenSnapshot(): boolean {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  mq?.addEventListener?.("change", onChange);
  return () => mq?.removeEventListener?.("change", onChange);
}

function getReducedMotionSnapshot(): boolean {
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function getVietnamMonth(): number {
  try {
    const formatted = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Ho_Chi_Minh",
      month: "numeric",
    }).format(new Date());
    const month = Number.parseInt(formatted, 10);
    if (Number.isFinite(month) && month >= 1 && month <= 12) return month;
  } catch {
    // Fallback neu moi truong thieu du lieu timezone.
  }
  return new Date().getMonth() + 1;
}

function resolveSeason(mode?: SeasonalEffectMode): ActiveSeason | null {
  if (!mode || mode === "off") return null;
  if (mode !== "auto") return mode;
  const month = getVietnamMonth();
  if (month >= 1 && month <= 3) return "spring";
  if (month >= 4 && month <= 6) return "summer";
  if (month >= 7 && month <= 9) return "fall";
  return "winter";
}

function resolveRouteTargetArea(pathname: string): SeasonalTargetArea {
  if (pathname.startsWith("/tim-kiem")) return "search";
  if (pathname.startsWith("/truyen-hinh")) return "tv";
  if (pathname.startsWith("/audio")) return "audio";
  if (pathname.startsWith("/xem-chung")) return "watch_room";
  return "home";
}

function nextThunderCooldownMs(freq: RainThunderFrequency): number {
  if (freq === "rare") return 18000 + Math.random() * 9000;
  if (freq === "frequent") return 4500 + Math.random() * 4500;
  return 10000 + Math.random() * 7000;
}

interface SeasonalStyleOptions {
  springStyle: SpringEffectStyle;
  fallLeafStyle: FallLeafStyle;
  rainStyle: RainEffectStyle;
}

function particleBudget(
  width: number,
  intensity: SeasonalIntensity,
  season: ActiveSeason,
  rainStyle: RainEffectStyle,
): number {
  const base = intensity === "low" ? 22 : intensity === "high" ? 60 : 38;
  const rainMul = rainStyle === "drizzle" ? 1.25 : rainStyle === "downpour" ? 2.6 : 1.85;
  const seasonMul = season === "rain" ? rainMul : season === "summer" ? 0.95 : 1;
  const raw = base * seasonMul;
  if (width < 640) return Math.round(raw * 0.54);
  if (width < 1024) return Math.round(raw * 0.78);
  if (width >= 1920) return Math.round(raw * 1.18);
  return Math.round(raw);
}

function createParticle(
  width: number,
  height: number,
  season: ActiveSeason,
  randomY: boolean,
  opts: SeasonalStyleOptions,
): SeasonalParticle {
  const tvScale = width >= 1920 ? 1.18 : width < 640 ? 0.88 : 1;
  const depth = Math.random();

  if (season === "summer") {
    const isDust = Math.random() < 0.34;
    if (isDust) {
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: -0.18 - Math.random() * 0.16,
        vy: 0.22 + Math.random() * 0.24,
        size: (2.2 + Math.random() * 2.2) * tvScale,
        alpha: 0.38 + Math.random() * 0.48,
        angle: 0,
        spin: 0,
        swayPhase: Math.random() * Math.PI * 2,
        swayAmp: 0.18 + Math.random() * 0.22,
        flutterPhase: 0,
        flutterSpeed: 0,
        variant: 1,
        depth,
        trailLen: 0,
      };
    }
    const dir = Math.random() * Math.PI * 2;
    const speed = 0.28 + Math.random() * 0.42;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : height * (0.15 + Math.random() * 0.8),
      vx: Math.cos(dir) * speed,
      vy: Math.sin(dir) * speed - 0.08,
      size: (3.6 + depth * 2.2) * tvScale,
      alpha: 0.65 + depth * 0.32,
      angle: dir,
      spin: 0,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 0.03 + Math.random() * 0.04,
      flutterPhase: Math.random() * Math.PI * 2,
      flutterSpeed: 0,
      variant: 0,
      depth,
      trailLen: 0,
    };
  }

  if (season === "rain") {
    const isDrizzle = opts.rainStyle === "drizzle";
    const isDownpour = opts.rainStyle === "downpour";
    const layerSpeed = isDrizzle
      ? 7.2 + depth * 4.5
      : isDownpour
        ? 14.5 + depth * 9.5
        : 10.5 + depth * 8.5;
    const vx = isDrizzle
      ? -(0.6 + depth * 0.5)
      : isDownpour
        ? -(3.2 + depth * 2.1)
        : -(1.8 + depth * 1.4);
    const dropSize = isDrizzle ? 1.0 + depth * 0.7 : isDownpour ? 1.85 + depth * 1.6 : 1.5 + depth * 1.25;
    return {
      x: randomY ? Math.random() * (width + 180) : Math.random() * (width + 240),
      y: randomY ? Math.random() * height : -28 - Math.random() * 60,
      vx,
      vy: layerSpeed,
      size: dropSize * (width >= 1920 ? 1.1 : 1),
      alpha: (isDrizzle ? 0.16 : isDownpour ? 0.28 : 0.22) + depth * (isDrizzle ? 0.28 : 0.46),
      angle: 0,
      spin: 0,
      swayPhase: 0,
      swayAmp: 0,
      flutterPhase: 0,
      flutterSpeed: 0,
      variant: 0,
      depth,
      trailLen: (isDrizzle ? 11 + depth * 12 : isDownpour ? 22 + depth * 26 : 16 + depth * 22) *
        (width < 640 ? 0.82 : 1),
    };
  }

  if (season === "winter") {
    const isBokeh = depth < 0.24;
    const variant = isBokeh ? 3 : Math.floor(Math.random() * 3);
    const size = isBokeh ? (8 + Math.random() * 6) * tvScale : (13 + depth * 13) * tvScale;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -26 - Math.random() * 20,
      vx: (Math.random() - 0.5) * 0.35,
      vy: 0.58 + depth * 1.12,
      size,
      alpha: isBokeh ? 0.35 + Math.random() * 0.25 : 0.62 + depth * 0.36,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.018,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 0.24 + Math.random() * 0.38,
      flutterPhase: Math.random() * Math.PI * 2,
      flutterSpeed: 0.015 + Math.random() * 0.015,
      variant,
      depth,
      trailLen: 0,
    };
  }

  if (season === "spring") {
    const bloomChance =
      opts.springStyle === "petals_only" ? 0 : opts.springStyle === "full_blooms" ? 0.72 : 0.32;
    const isWholeBlossom = Math.random() < bloomChance;
    const variant = isWholeBlossom ? Math.floor(Math.random() * 2) : 2 + Math.floor(Math.random() * 2);
    const size = (isWholeBlossom ? 18 + depth * 10 : 15 + depth * 9) * tvScale;
    return {
      x: Math.random() * width,
      y: randomY ? Math.random() * height : -28,
      vx: 0.18 + Math.random() * 0.32,
      vy: 0.72 + depth * 0.9,
      size,
      alpha: 0.72 + depth * 0.26,
      angle: Math.random() * Math.PI * 2,
      spin: (Math.random() - 0.5) * 0.025,
      swayPhase: Math.random() * Math.PI * 2,
      swayAmp: 0.45 + Math.random() * 0.65,
      flutterPhase: Math.random() * Math.PI * 2,
      flutterSpeed: 0.03 + Math.random() * 0.03,
      variant,
      depth,
      trailLen: 0,
    };
  }

  // Mua Thu: chon sac thai la phong theo cau hinh Admin
  const variantPool =
    opts.fallLeafStyle === "golden"
      ? [0, 3]
      : opts.fallLeafStyle === "crimson"
        ? [1, 2]
        : [0, 1, 2, 3];
  const variant = variantPool[Math.floor(Math.random() * variantPool.length)];
  const size = (20 + depth * 14) * tvScale;
  return {
    x: Math.random() * width,
    y: randomY ? Math.random() * height : -34,
    vx: 0.28 + Math.random() * 0.45,
    vy: 0.85 + depth * 1.05,
    size,
    alpha: 0.76 + depth * 0.22,
    angle: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 0.028,
    swayPhase: Math.random() * Math.PI * 2,
    swayAmp: 0.55 + Math.random() * 0.8,
    flutterPhase: Math.random() * Math.PI * 2,
    flutterSpeed: 0.026 + Math.random() * 0.028,
    variant,
    depth,
    trailLen: 0,
  };
}

function drawSpriteParticle(
  ctx: CanvasRenderingContext2D,
  sprite: HTMLCanvasElement,
  p: SeasonalParticle,
  season: "winter" | "spring" | "fall",
) {
  ctx.save();
  ctx.globalAlpha = p.alpha;
  ctx.translate(p.x, p.y);
  ctx.rotate(p.angle);
  if (season === "spring" || season === "fall") {
    const tilt = 0.58 + 0.42 * Math.cos(p.flutterPhase);
    ctx.scale(1, tilt);
  }
  ctx.drawImage(sprite, -p.size / 2, -p.size / 2, p.size, p.size);
  ctx.restore();
}

/**
 * Lop phu hieu ung 4 mua (Xuan/Ha/Thu/Dong) bang Canvas nhe, tu tat khi fullscreen
 * va ho tro nguoi xem tu an/mo lai tren dien thoai, desktop va Smart TV.
 */
export function SeasonalEffectsOverlay() {
  const pathname = usePathname() || "/";
  const runtime = useOptionalSiteRuntime();
  const theme = runtime?.studio.theme;
  const mode = theme?.seasonalEffect ?? "off";
  const intensity: SeasonalIntensity = theme?.seasonalIntensity ?? "medium";
  const legacyFrost = theme?.winterFrostBorder ?? true;
  const cardFrost: SeasonalFrostLevel = theme?.winterCardFrost ?? (legacyFrost ? "medium" : "off");
  const sectionFrost: SeasonalFrostLevel = theme?.winterSectionFrost ?? "off";
  const panelFrost: SeasonalFrostLevel = theme?.winterPanelFrost ?? cardFrost;
  const fallLeafAccumulation = theme?.fallLeafAccumulation ?? true;
  const springStyle: SpringEffectStyle = theme?.springStyle ?? "blossom_mix";
  const summerSunIntensity: SummerSunLevel = theme?.summerSunIntensity ?? "warm";
  const fallLeafStyle: FallLeafStyle = theme?.fallLeafStyle ?? "maple_mix";
  const rainStyle: RainEffectStyle = theme?.rainStyle ?? "steady";
  const rainCardDrip: SeasonalFrostLevel = theme?.rainCardDrip ?? "medium";
  const rainThunderEnabled = theme?.rainThunderEnabled ?? true;
  const rainThunderFrequency: RainThunderFrequency = theme?.rainThunderFrequency ?? "medium";
  const customHideLabel = theme?.seasonalHideLabel?.trim() || "";
  const customShowLabel = theme?.seasonalShowLabel?.trim() || "";
  const seasonalSoundEnabled = theme?.seasonalSoundEnabled ?? true;
  const seasonalSoundVolume = theme?.seasonalSoundVolume ?? 65;
  const moonlightDarkness = theme?.moonlightDarkness ?? 35;
  const moonlightCardDim = theme?.moonlightCardDim ?? 15;
  const moonlightBrightness = theme?.moonlightBrightness ?? 65;
  const seasonalTargets = useMemo(
    () => theme?.seasonalTargets ?? DEFAULT_SEASONAL_TARGETS,
    [theme?.seasonalTargets],
  );

  const routeTargetArea = useMemo(() => resolveRouteTargetArea(pathname), [pathname]);
  const areaEnabled = seasonalTargets.includes(routeTargetArea);
  const season = useMemo(() => (areaEnabled ? resolveSeason(mode) : null), [areaEnabled, mode]);
  const userHidden = useSyncExternalStore(subscribeHidden, getHiddenSnapshot, () => false);
  const audioMuted = useSyncExternalStore(subscribeAudioMuted, getAudioMutedSnapshot, () => false);
  const isFullscreen = useSyncExternalStore(subscribeFullscreen, getFullscreenSnapshot, () => false);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, getReducedMotionSnapshot, () => false);
  const documentHidden = useSyncExternalStore(
    subscribeDocumentHidden,
    getDocumentHiddenSnapshot,
    () => false,
  );
  const [mediaPlayingSound, setMediaPlayingSound] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioEngineRef = useRef<SeasonalAudioEngine | null>(null);
  const onLightningRef = useRef<(() => void) | null>(null);

  const surfaceActive = Boolean(season && !userHidden && !isFullscreen);
  const activeCardFrost: SeasonalFrostLevel = surfaceActive && season === "winter" ? cardFrost : "off";
  const activeSectionFrost: SeasonalFrostLevel = surfaceActive && season === "winter" ? sectionFrost : "off";
  const activePanelFrost: SeasonalFrostLevel = surfaceActive && season === "winter" ? panelFrost : "off";
  const activeFallLeaves = Boolean(surfaceActive && season === "fall" && fallLeafAccumulation);
  const activeSummerSun: SummerSunLevel = surfaceActive && season === "summer" ? summerSunIntensity : "off";
  const activeRainDrip: SeasonalFrostLevel = surfaceActive && season === "rain" ? rainCardDrip : "off";
  const activeMoonlight = Boolean(surfaceActive && season === "moonlight");
  const frostClassOn =
    activeCardFrost !== "off" || activeSectionFrost !== "off" || activePanelFrost !== "off";

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("seasonal-winter-frost", frostClassOn);
    root.dataset.season = surfaceActive && season ? season : "off";
    root.dataset.winterCardFrost = activeCardFrost;
    root.dataset.winterSectionFrost = activeSectionFrost;
    root.dataset.winterPanelFrost = activePanelFrost;
    root.dataset.fallLeaves = activeFallLeaves ? "on" : "off";
    root.dataset.summerSun = activeSummerSun;
    delete root.dataset.summerFocus;
    root.dataset.rainDrip = activeRainDrip;
    if (activeMoonlight) {
      const clampedScreen = Math.max(0, Math.min(80, moonlightDarkness));
      const clampedCard = Math.max(0, Math.min(80, moonlightCardDim));
      const clampedRay = Math.max(0, Math.min(100, moonlightBrightness));
      // Khi Admin ha do toi the thap hon do toi man hinh, bu sang poster the de tranh bi chim toi
      const cardBoost =
        clampedCard < clampedScreen
          ? 1 + Math.min(0.45, ((clampedScreen - clampedCard) / 100) * 0.65)
          : 1;
      const cardExtraDim =
        clampedCard > clampedScreen ? Math.min(0.75, (clampedCard - clampedScreen) / 100) : 0;
      root.dataset.moonlight = "on";
      root.style.setProperty("--moon-darkness", (clampedScreen / 100).toFixed(3));
      root.style.setProperty("--moon-card-boost", cardBoost.toFixed(3));
      root.style.setProperty("--moon-card-extra-dim", cardExtraDim.toFixed(3));
      root.style.setProperty("--moon-ray-alpha", (clampedRay / 100).toFixed(3));
    } else {
      delete root.dataset.moonlight;
      root.style.removeProperty("--moon-darkness");
      root.style.removeProperty("--moon-card-boost");
      root.style.removeProperty("--moon-card-extra-dim");
      root.style.removeProperty("--moon-ray-alpha");
    }
    return () => {
      root.classList.remove("seasonal-winter-frost");
      delete root.dataset.season;
      delete root.dataset.winterCardFrost;
      delete root.dataset.winterSectionFrost;
      delete root.dataset.winterPanelFrost;
      delete root.dataset.fallLeaves;
      delete root.dataset.summerSun;
      delete root.dataset.summerFocus;
      delete root.dataset.rainDrip;
      delete root.dataset.moonlight;
      root.style.removeProperty("--moon-darkness");
      root.style.removeProperty("--moon-card-boost");
      root.style.removeProperty("--moon-card-extra-dim");
      root.style.removeProperty("--moon-ray-alpha");
    };
  }, [
    frostClassOn,
    surfaceActive,
    season,
    activeCardFrost,
    activeSectionFrost,
    activePanelFrost,
    activeFallLeaves,
    activeSummerSun,
    activeRainDrip,
    activeMoonlight,
    moonlightDarkness,
    moonlightCardDim,
    moonlightBrightness,
  ]);

  const isWatchRoute = pathname.startsWith("/xem-phim");
  const soundActive = Boolean(
    surfaceActive &&
      season &&
      seasonalSoundEnabled &&
      !audioMuted &&
      !documentHidden &&
      !isWatchRoute &&
      !mediaPlayingSound,
  );

  useEffect(() => {
    const syncMedia = () => {
      setMediaPlayingSound(hasActiveUnmutedMedia());
    };
    syncMedia();
    document.addEventListener("play", syncMedia, true);
    document.addEventListener("pause", syncMedia, true);
    document.addEventListener("ended", syncMedia, true);
    document.addEventListener("volumechange", syncMedia, true);
    return () => {
      document.removeEventListener("play", syncMedia, true);
      document.removeEventListener("pause", syncMedia, true);
      document.removeEventListener("ended", syncMedia, true);
      document.removeEventListener("volumechange", syncMedia, true);
    };
  }, [pathname]);

  useEffect(() => {
    const engine = audioEngineRef.current ?? new SeasonalAudioEngine();
    audioEngineRef.current = engine;
    onLightningRef.current = () => engine.playThunder();
    engine.sync({
      soundEnabled: soundActive,
      ambientEnabled: soundActive,
      season,
      volumePercent: seasonalSoundVolume,
      thunderEnabled: rainThunderEnabled,
    });
  }, [soundActive, season, seasonalSoundVolume, rainThunderEnabled]);

  useEffect(() => {
    return () => {
      audioEngineRef.current?.dispose();
      audioEngineRef.current = null;
      onLightningRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!soundActive || !season) return;
    const handlePointerDown = (event: PointerEvent) => {
      const engine = audioEngineRef.current;
      if (!engine) return;
      engine.unlockFromGesture();
      const sfx = resolveSeasonalClickSound({
        season,
        target: event.target instanceof Element ? event.target : null,
        activeCardFrost,
        activeSectionFrost,
        activePanelFrost,
        activeRainDrip,
      });
      if (sfx) {
        engine.playClickSfx(sfx);
      }
    };
    const handleKeyUnlock = () => {
      audioEngineRef.current?.unlockFromGesture();
    };
    document.addEventListener("pointerdown", handlePointerDown, { capture: true, passive: true });
    document.addEventListener("keydown", handleKeyUnlock, { capture: true, passive: true });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleKeyUnlock, true);
    };
  }, [soundActive, season, activeCardFrost, activeSectionFrost, activePanelFrost, activeRainDrip]);

  const shouldRenderParticles = Boolean(
    season &&
      season !== "moonlight" &&
      !userHidden &&
      !isFullscreen &&
      !isWatchRoute &&
      !reducedMotion,
  );

  useEffect(() => {
    if (!shouldRenderParticles || !season) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const styleOpts: SeasonalStyleOptions = { springStyle, fallLeafStyle, rainStyle };
    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    let sprites: SeasonSpriteBank = buildSeasonSprites(dpr);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (nextDpr !== dpr) {
        dpr = nextDpr;
        sprites = buildSeasonSprites(dpr);
      }
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const count = particleBudget(width, intensity, season, rainStyle);
    const particles: SeasonalParticle[] = Array.from({ length: count }, () =>
      createParticle(width, height, season, true, styleOpts),
    );
    const splashes: RainSplash[] = [];
    const splashRate = rainStyle === "drizzle" ? 0.03 : rainStyle === "downpour" ? 0.13 : 0.08;
    let activeLightning: LightningStrike | null = null;
    let thunderTimerMs =
      season === "rain" && rainThunderEnabled
        ? Math.min(3800, nextThunderCooldownMs(rainThunderFrequency) * 0.45)
        : 0;

    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (document.hidden || getFullscreenSnapshot()) {
        lastTs = now;
        return;
      }
      const rawElapsedMs = Math.min(34, Math.max(8, now - lastTs));
      const dt = rawElapsedMs / 16.67;
      lastTs = now;
      const tSec = now * 0.001;
      // Truong gio dong tu nhien giup canh hoa/la bay co luc nang va gia toc thuc te
      const windGust = Math.sin(tSec * 0.42) * 0.48 + Math.sin(tSec * 1.17) * 0.24;

      ctx.clearRect(0, 0, width, height);

      if (season === "rain") {
        if (rainThunderEnabled) {
          if (activeLightning) {
            activeLightning.ageMs += rawElapsedMs;
            if (activeLightning.ageMs >= activeLightning.durationMs) {
              activeLightning = null;
            } else {
              drawLightningStrike(ctx, activeLightning, width, height);
            }
          } else {
            thunderTimerMs -= rawElapsedMs;
            if (thunderTimerMs <= 0) {
              activeLightning = spawnLightningStrike(width, height);
              thunderTimerMs = nextThunderCooldownMs(rainThunderFrequency);
              onLightningRef.current?.();
            }
          }
        }

        const floorMin = height * 0.84;
        const floorSpan = height * 0.15;
        const windShear = Math.sin(tSec * 0.37) * 0.72 - 0.35;
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.x += (p.vx + windShear * (0.4 + p.depth * 0.6)) * dt;
          p.y += p.vy * dt;

          const hitSplash = p.depth > 0.6 && p.y > floorMin && p.y < height && Math.random() < splashRate * dt;
          if (hitSplash && splashes.length < 30) {
            splashes.push({
              x: p.x,
              y: Math.min(height - 6, floorMin + Math.random() * floorSpan),
              age: 0,
              maxAge: 16 + Math.random() * 10,
              radius: 7 + p.depth * 8,
              alpha: p.alpha,
            });
            particles[i] = createParticle(width, height, "rain", false, styleOpts);
          } else if (p.y > height + 30 || p.x < -60) {
            particles[i] = createParticle(width, height, "rain", false, styleOpts);
          }
          drawRainDrop(ctx, particles[i]);
        }

        for (let j = splashes.length - 1; j >= 0; j--) {
          const s = splashes[j];
          s.age += dt;
          if (s.age >= s.maxAge) {
            splashes.splice(j, 1);
          } else {
            drawRainSplash(ctx, s);
          }
        }
        return;
      }

      if (season === "summer") {
        for (let i = 0; i < particles.length; i++) {
          const p = particles[i];
          p.swayPhase += 0.025 * dt;
          if (p.variant === 1) {
            p.x += (p.vx + Math.sin(p.swayPhase) * p.swayAmp + windGust * 0.18) * dt;
            p.y += p.vy * dt;
            if (p.y > height + 16 || p.x < -20 || p.x > width + 20) {
              particles[i] = createParticle(width, height, "summer", true, styleOpts);
            }
            drawSunDustMote(ctx, particles[i]);
          } else {
            p.flutterPhase += 0.06 * dt;
            const turn = Math.sin(p.swayPhase) * p.swayAmp * dt;
            const cos = Math.cos(turn);
            const sin = Math.sin(turn);
            const nvx = p.vx * cos - p.vy * sin;
            const nvy = p.vx * sin + p.vy * cos;
            p.vx = nvx;
            p.vy = nvy;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            if (p.x < -24) p.x = width + 20;
            else if (p.x > width + 24) p.x = -20;
            if (p.y < -24) p.y = height + 20;
            else if (p.y > height + 24) p.y = -20;
            drawFirefly(ctx, particles[i], now);
          }
        }
        return;
      }

      // Xuan / Thu / Dong: vat ly khong khi - luc can ngang giam toc roi khi canh/la nam ngang + gio giat
      if (season !== "spring" && season !== "fall" && season !== "winter") return;
      const spriteSet = sprites[season];
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        p.swayPhase += 0.022 * dt;
        p.flutterPhase += p.flutterSpeed * dt;
        const flatDrag = Math.abs(Math.cos(p.flutterPhase));
        const liftDrag = season === "winter" ? 1 - 0.12 * flatDrag : 1 - 0.38 * flatDrag;
        const lateralGlide = Math.sin(p.swayPhase) * p.swayAmp * (0.7 + 0.55 * flatDrag);
        const windForce = windGust * (season === "winter" ? 1.1 - p.depth * 0.35 : 0.68 + p.depth * 0.52);

        p.x += (p.vx + lateralGlide + windForce) * dt;
        p.y += p.vy * liftDrag * dt;
        p.angle += (p.spin * (0.7 + 0.65 * Math.abs(Math.sin(p.flutterPhase))) + windForce * 0.012) * dt;

        if (p.y > height + 36 || p.x < -48 || p.x > width + 48) {
          particles[i] = createParticle(width, height, season, false, styleOpts);
        }
        const sprite = spriteSet[particles[i].variant] ?? spriteSet[0];
        drawSpriteParticle(ctx, sprite, particles[i], season);
      }
    };

    rafId = window.requestAnimationFrame(tick);
    window.addEventListener("resize", resize);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
    };
  }, [
    shouldRenderParticles,
    season,
    intensity,
    springStyle,
    fallLeafStyle,
    rainStyle,
    rainThunderEnabled,
    rainThunderFrequency,
  ]);

  const toggleHide = useCallback(() => {
    try {
      const next = !getHiddenSnapshot();
      window.localStorage.setItem(HIDE_STORAGE_KEY, next ? "1" : "0");
      window.dispatchEvent(new Event(HIDE_EVENT));
    } catch {
      // Bo qua neu storage bi chan.
    }
  }, []);

  const toggleAudioMute = useCallback(() => {
    try {
      const next = !getAudioMutedSnapshot();
      window.localStorage.setItem(AUDIO_MUTE_STORAGE_KEY, next ? "1" : "0");
      window.dispatchEvent(new Event(AUDIO_MUTE_EVENT));
      if (!next) {
        audioEngineRef.current?.unlockFromGesture();
      }
    } catch {
      // Bo qua neu storage bi chan.
    }
  }, []);

  // Khi thiet bi bat prefers-reduced-motion, van giu hieu ung CSS tinh va nut dieu khien thay vi an trang.
  if (!season || isFullscreen) return null;

  const hideLabelText = customHideLabel || "Ẩn hiệu ứng";
  const showLabelText = customShowLabel || SEASON_LABELS[season];

  return (
    <>
      {/* Tia nang vang mua Ha chieu xien */}
      {!userHidden && season === "summer" && activeSummerSun !== "off" && (
        <div aria-hidden="true" className="seasonal-summer-sunbeams">
          <div className="seasonal-sun-corona" />
          <div className="seasonal-sun-ray seasonal-sun-ray-1" />
          <div className="seasonal-sun-ray seasonal-sun-ray-2" />
          <div className="seasonal-sun-ray seasonal-sun-ray-3" />
          <div className="seasonal-sun-ray seasonal-sun-ray-4" />
        </div>
      )}

      {/* Phu toi dem + tia anh trang bac len loi */}
      {activeMoonlight && (
        <>
          {moonlightDarkness > 0 && (
            <div aria-hidden="true" className="seasonal-moon-darkness" />
          )}
          {moonlightBrightness > 0 && (
            <div aria-hidden="true" className="seasonal-summer-sunbeams seasonal-moonlight-beams">
              <div className="seasonal-sun-corona" />
              <div className="seasonal-sun-ray seasonal-sun-ray-1" />
              <div className="seasonal-sun-ray seasonal-sun-ray-2" />
              <div className="seasonal-sun-ray seasonal-sun-ray-3" />
              <div className="seasonal-sun-ray seasonal-sun-ray-4" />
            </div>
          )}
        </>
      )}

      {/* Lop suong mua nhe o mep tren khi bat che do Mua */}
      {!userHidden && season === "rain" && (
        <div aria-hidden="true" className="seasonal-rain-atmosphere" />
      )}

      {shouldRenderParticles && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="seasonal-effects-canvas pointer-events-none fixed inset-0 z-[35] h-full w-full"
        />
      )}

      <div className="seasonal-toggle-pill fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] left-3 z-[45] md:bottom-4 md:left-6 md:z-[38]">
        {userHidden ? (
          <button
            type="button"
            onClick={toggleHide}
            title={showLabelText}
            aria-label={showLabelText}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface/80 px-2.5 text-[11px] font-medium text-muted shadow-md backdrop-blur-md transition hover:border-brand/50 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
          >
            {season === "rain" ? (
              <CloudRain className="size-3.5 text-sky-400" />
            ) : (
              <Sparkles className="size-3.5 text-brand" />
            )}
            <span className="hidden sm:inline">{showLabelText}</span>
          </button>
        ) : (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleHide}
              aria-label={hideLabelText}
              className="inline-flex h-7 items-center gap-1 rounded-full border border-white/15 bg-black/55 px-2.5 text-[10px] font-medium text-white/80 shadow backdrop-blur-md transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <span>{hideLabelText}</span>
              <X className="size-3" />
            </button>
            {seasonalSoundEnabled && (
              <button
                type="button"
                onClick={toggleAudioMute}
                aria-label={audioMuted ? "Bật âm thanh theo mùa" : "Tắt âm thanh theo mùa"}
                title={audioMuted ? "Bật âm thanh theo mùa" : "Tắt âm thanh theo mùa"}
                className="inline-flex size-7 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white/80 shadow backdrop-blur-md transition hover:border-white/30 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
              >
                {audioMuted ? (
                  <VolumeX className="size-3.5 text-white/60" />
                ) : (
                  <Volume2 className="size-3.5 text-sky-300" />
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </>
  );
}
