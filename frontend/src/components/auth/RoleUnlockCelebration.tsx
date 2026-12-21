"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";

import { avatarClass, initialOf, type AvatarColorId } from "@/lib/profile";
import {
  playBlackoutSfx,
  playBladeUnsheatheSfx,
  playOkClickSfx,
  playShellCrackSfx,
  playUnlockLatchSfx,
  resumeRoleUnlockAudio,
  type RoleUnlockVariant,
} from "@/lib/role-unlock-audio";

interface RoleUnlockCelebrationProps {
  variant: RoleUnlockVariant;
  userName: string;
  avatarUrl?: string | null;
  color?: string;
  onDismiss: () => void;
}

const PLAYBACK_SPEED = 0.75;

const CRACK_WAVES = [
  [
    { d: "M60 36 L72 48 L80 58", w: 2.6, core: true },
    { d: "M132 106 L118 94 L108 82", w: 2.6, core: true },
  ],
  [
    { d: "M134 38 L118 52 L104 62", w: 2.8, core: true },
    { d: "M56 104 L72 90 L86 80", w: 2.8, core: true },
  ],
  [
    { d: "M80 58 L96 70 L108 82", w: 3.0, core: true },
    { d: "M44 72 L64 68 L82 72", w: 2.2, accent: true },
    { d: "M148 72 L128 75 L110 70", w: 2.2, accent: true },
  ],
  [
    { d: "M96 22 L94 40 L96 56", w: 2.2, core: false },
    { d: "M72 48 L60 58", w: 1.8, core: false },
    { d: "M118 94 L130 84", w: 1.8, core: false },
  ],
] as const;

interface SparkParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  decay: number;
  color: string;
}

/**
 * Hieu ung mo khoa vai tro toan man hinh (Unlock Vip / Unlock Mod) toc do 0.75x:
 * toi man -> khung nut tu tu 4 nhip -> tung doi canh xoe noi tiep -> khung thong bao + nut OK.
 * Tuong thich responsive tren Dien thoai, PC va Tivi (ho tro Enter/Escape tu remote).
 */
export function RoleUnlockCelebration({
  variant,
  userName,
  avatarUrl,
  color,
  onDismiss,
}: RoleUnlockCelebrationProps) {
  const uid = useId().replace(/:/g, "");
  const isMod = variant === "mod";

  const [blackout, setBlackout] = useState(false);
  const [crackWave, setCrackWave] = useState(0);
  const [wingPair, setWingPair] = useState(0);
  const [flashOn, setFlashOn] = useState(false);
  const [cardVisible, setCardVisible] = useState(false);
  const [closing, setClosing] = useState(false);
  const [soundBlocked, setSoundBlocked] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const okButtonRef = useRef<HTMLButtonElement | null>(null);
  const timersRef = useRef<number[]>([]);
  const particlesRef = useRef<SparkParticle[]>([]);
  const rafRef = useRef<number | null>(null);

  const spawnSparks = useCallback(
    (count: number, spread: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const cx = rect.width / 2;
      const cy = rect.height / 2 - (rect.height > 640 ? 48 : 30);
      const palette = isMod
        ? ["#ffffff", "#f3e8ff", "#c4b5fd", "#a855f7", "#fef08a"]
        : ["#ffffff", "#fef08a", "#facc15", "#f59e0b"];

      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
        const speed = 1.6 + Math.random() * spread;
        particlesRef.current.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.2,
          r: 1.2 + Math.random() * 2.2,
          alpha: 1,
          decay: 0.014 + Math.random() * 0.014,
          color: palette[Math.floor(Math.random() * palette.length)],
        });
      }

      if (rafRef.current !== null) return;
      const step = () => {
        const c = canvasRef.current;
        if (!c) {
          rafRef.current = null;
          return;
        }
        const ctx = c.getContext("2d");
        if (!ctx) {
          rafRef.current = null;
          return;
        }
        const r = c.getBoundingClientRect();
        ctx.clearRect(0, 0, r.width, r.height);
        particlesRef.current = particlesRef.current.filter((p) => p.alpha > 0.02);
        for (const p of particlesRef.current) {
          p.x += p.vx * PLAYBACK_SPEED;
          p.y += p.vy * PLAYBACK_SPEED;
          p.vx *= 0.96;
          p.vy *= 0.96;
          p.alpha -= p.decay * PLAYBACK_SPEED;
          ctx.save();
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.fillStyle = p.color;
          ctx.shadowBlur = 8;
          ctx.shadowColor = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
        if (particlesRef.current.length > 0) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
        }
      };
      rafRef.current = requestAnimationFrame(step);
    },
    [isMod],
  );

  const clearScheduled = useCallback(() => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
  }, []);

  const startSequence = useCallback(
    (fromGesture: boolean) => {
      clearScheduled();
      particlesRef.current = [];
      setBlackout(false);
      setCrackWave(0);
      setWingPair(0);
      setFlashOn(false);
      setCardVisible(false);
      setClosing(false);

      const reduced =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        setBlackout(true);
        setCrackWave(4);
        setWingPair(3);
        setCardVisible(true);
        return;
      }

      const audioReady = resumeRoleUnlockAudio();
      if (!audioReady && !fromGesture) {
        setSoundBlocked(true);
      } else if (audioReady) {
        setSoundBlocked(false);
      }

      const sched = (ms: number, fn: () => void) => {
        timersRef.current.push(window.setTimeout(fn, ms / PLAYBACK_SPEED));
      };

      sched(40, () => {
        setBlackout(true);
        playBlackoutSfx();
      });
      sched(650, () => {
        setCrackWave(1);
        playShellCrackSfx(1);
      });
      sched(1000, () => {
        setCrackWave(2);
        playShellCrackSfx(2);
      });
      sched(1380, () => {
        setCrackWave(3);
        playShellCrackSfx(3);
      });
      sched(1760, () => {
        setCrackWave(4);
        playShellCrackSfx(4);
      });
      sched(2220, () => {
        setWingPair(1);
        setFlashOn(true);
        spawnSparks(22, 4.2);
        playBladeUnsheatheSfx(1, variant, PLAYBACK_SPEED);
        sched(220, () => setFlashOn(false));
      });
      sched(2700, () => {
        setWingPair(2);
        spawnSparks(16, 3.8);
        playBladeUnsheatheSfx(2, variant, PLAYBACK_SPEED);
      });
      sched(3180, () => {
        setWingPair(3);
        spawnSparks(20, 4.1);
        playBladeUnsheatheSfx(3, variant, PLAYBACK_SPEED);
      });
      sched(3850, () => {
        setCardVisible(true);
        playUnlockLatchSfx(variant);
      });
    },
    [clearScheduled, spawnSparks, variant],
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    const syncSize = () => {
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      const ctx = canvas.getContext("2d");
      if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    syncSize();
    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, []);

  useEffect(() => {
    const initTimer = window.setTimeout(() => startSequence(false), 60);
    return () => {
      window.clearTimeout(initTimer);
      clearScheduled();
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, [clearScheduled, startSequence]);

  const handleClose = useCallback(() => {
    if (closing) return;
    resumeRoleUnlockAudio();
    playOkClickSfx();
    clearScheduled();
    setClosing(true);
    setCardVisible(false);
    setBlackout(false);
    window.setTimeout(onDismiss, 260);
  }, [clearScheduled, closing, onDismiss]);

  useEffect(() => {
    if (!cardVisible) return;
    okButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [cardVisible, handleClose]);

  const handleEnableSoundReplay = useCallback(() => {
    setSoundBlocked(false);
    resumeRoleUnlockAudio();
    startSequence(true);
  }, [startSequence]);

  const letter = initialOf(userName || "U");
  const avatarBgClass = avatarClass((color as AvatarColorId) || "amber");
  const goldGradId = `rp-unlock-gold-${uid}`;
  const gemGradId = `rp-unlock-gem-${uid}`;
  const wingGradId = `rp-unlock-wing-${uid}`;
  const wingEdgeId = `rp-unlock-edge-${uid}`;
  const glowGradId = `rp-unlock-glow-${uid}`;
  const crackFilterId = `rp-unlock-crack-${uid}`;

  const primaryCrackColor = isMod ? "#a855f7" : "#facc15";
  const secondaryCrackColor = isMod ? "#c084fc" : "#fde047";
  const accentCrackColor = isMod ? "#fde047" : "#ef4444";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isMod ? "Unlock Mod" : "Unlock Vip"}
      onClick={() => {
        if (soundBlocked) {
          resumeRoleUnlockAudio();
          setSoundBlocked(false);
        }
      }}
      className={`fixed inset-0 z-[175] flex flex-col items-center justify-center overflow-y-auto px-4 py-6 transition-opacity duration-300 ${
        blackout && !closing ? "opacity-100" : "opacity-0"
      }`}
      style={{
        background: isMod
          ? "radial-gradient(circle at 50% 44%, rgba(22, 15, 38, 0.84) 0%, rgba(4, 5, 12, 0.95) 56%, rgba(2, 3, 6, 0.98) 100%)"
          : "radial-gradient(circle at 50% 44%, rgba(22, 18, 12, 0.84) 0%, rgba(4, 6, 11, 0.95) 56%, rgba(2, 3, 6, 0.98) 100%)",
        backdropFilter: "blur(6px)",
      }}
    >
      <canvas ref={canvasRef} className="pointer-events-none fixed inset-0 h-full w-full" />

      <div
        className="pointer-events-none fixed inset-0 transition-opacity duration-200"
        style={{
          opacity: flashOn ? 0.65 : 0,
          background: isMod
            ? "radial-gradient(circle at 50% 42%, rgba(243, 232, 255, 0.6) 0%, rgba(139, 92, 246, 0.25) 38%, transparent 70%)"
            : "radial-gradient(circle at 50% 42%, rgba(254, 240, 138, 0.6) 0%, rgba(245, 158, 11, 0.24) 38%, transparent 70%)",
        }}
      />

      {soundBlocked && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleEnableSoundReplay();
          }}
          className="fixed top-4 left-1/2 z-20 -translate-x-1/2 rounded-full border border-white/25 bg-black/80 px-3.5 py-1.5 text-xs font-semibold text-amber-200 shadow-lg transition hover:bg-black"
        >
          Bấm để bật âm thanh hiệu ứng
        </button>
      )}

      <div className="relative z-10 flex w-full max-w-xl flex-col items-center justify-center">
        {/* Cum Avatar + Khung + Doi canh (responsive Dien thoai -> PC -> Tivi) */}
        <div
          className="relative flex items-center justify-center transition-transform duration-700 ease-out"
          style={{
            transform: cardVisible ? "translateY(-8px) scale(0.95)" : "translateY(0px) scale(1)",
          }}
        >
          <div
            className="pointer-events-none absolute size-56 rounded-full transition-all duration-700 sm:size-72 2xl:size-88"
            style={{
              opacity: crackWave > 0 ? Math.min(0.85, 0.22 + crackWave * 0.16) : 0.18,
              transform: `scale(${0.65 + crackWave * 0.11})`,
              background: isMod
                ? "radial-gradient(circle, rgba(167, 139, 250, 0.5) 0%, rgba(124, 58, 237, 0.3) 38%, rgba(124, 58, 237, 0) 72%)"
                : "radial-gradient(circle, rgba(253, 224, 71, 0.48) 0%, rgba(217, 119, 6, 0.28) 38%, rgba(217, 119, 6, 0) 72%)",
              filter: "blur(12px)",
            }}
          />

          <div
            className={`relative flex size-24 items-center justify-center transition-all duration-500 sm:size-28 lg:size-32 2xl:size-40 ${
              crackWave >= 2 && wingPair === 0 ? "animate-[pulse_0.35s_ease-in-out_infinite]" : ""
            }`}
            style={{
              opacity: blackout ? 1 : 0,
              transform: blackout ? "scale(1)" : "scale(0.6)",
            }}
          >
            {/* Vong anh dai dien */}
            <div
              className={`relative z-[1] grid size-full place-items-center overflow-hidden rounded-full font-bold text-white shadow-[0_0_24px_rgba(0,0,0,0.85)] ${
                avatarUrl ? "bg-surface" : avatarBgClass
              }`}
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt={userName} className="size-full object-cover" />
              ) : (
                <span className="text-3xl sm:text-4xl lg:text-5xl 2xl:text-6xl">{letter}</span>
              )}
            </div>

            {/* Khung & 3 cap canh xoe noi tiep (ty le Mod 192x144) */}
            <svg
              aria-hidden="true"
              viewBox="0 0 192 144"
              className="pointer-events-none absolute z-[2] overflow-visible"
              style={{
                left: "-46%",
                top: "-22%",
                width: "192%",
                height: "144%",
                filter: isMod
                  ? "drop-shadow(0 0 9px rgba(139, 92, 246, 0.6))"
                  : "drop-shadow(0 0 8px rgba(226, 184, 87, 0.55))",
              }}
            >
              <defs>
                <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#fff7d6" />
                  <stop offset="35%" stopColor="#f3cd6d" />
                  <stop offset="72%" stopColor="#c99327" />
                  <stop offset="100%" stopColor="#7c520a" />
                </linearGradient>
                <linearGradient id={gemGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor={isMod ? "#ede9fe" : "#fda4af"} />
                  <stop offset="45%" stopColor={isMod ? "#9333ea" : "#e11d48"} />
                  <stop offset="100%" stopColor={isMod ? "#4c1d95" : "#881337"} />
                </linearGradient>
                <linearGradient id={wingGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#ffffff" />
                  <stop offset="28%" stopColor={isMod ? "#f3e8ff" : "#fef08a"} />
                  <stop offset="66%" stopColor={isMod ? "#a78bfa" : "#eab308"} />
                  <stop offset="100%" stopColor={isMod ? "#6d28d9" : "#92400e"} />
                </linearGradient>
                <linearGradient id={wingEdgeId} x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#fffbeb" />
                  <stop offset="100%" stopColor={isMod ? "#c4b5fd" : "#f59e0b"} />
                </linearGradient>
                <radialGradient id={glowGradId} cx="50%" cy="50%" r="50%">
                  <stop offset="72%" stopColor="rgba(226, 184, 87, 0)" />
                  <stop
                    offset="90%"
                    stopColor={isMod ? "rgba(139, 92, 246, 0.3)" : "rgba(226, 184, 87, 0.3)"}
                  />
                  <stop offset="100%" stopColor="rgba(0,0,0,0)" />
                </radialGradient>
                <filter id={crackFilterId} x="-40%" y="-40%" width="180%" height="180%">
                  <feGaussianBlur stdDeviation="2.4" result="b1" />
                  <feGaussianBlur stdDeviation="4.8" result="b2" />
                  <feMerge>
                    <feMergeNode in="b2" />
                    <feMergeNode in="b1" />
                    <feMergeNode in="SourceGraphic" />
                  </feMerge>
                </filter>
              </defs>

              {/* 3 Doi canh xoe tuan tu */}
              {[
                {
                  pair: 1,
                  leftPaths: (
                    <>
                      <path d="M48 64 C34 50 18 32 4 16 C12 34 22 48 36 60 C23 53 14 46 8 38 C16 50 27 59 42 66 Z" fill={`url(#${wingGradId})`} />
                      <path d="M47 64 C33 50 18 33 6 18" fill="none" stroke={`url(#${wingEdgeId})`} strokeWidth="2.1" strokeLinecap="round" />
                    </>
                  ),
                  foldedRot: 26,
                },
                {
                  pair: 2,
                  leftPaths: (
                    <path
                      d="M43 66 C26 57 12 45 5 34 C13 48 25 58 38 66 C23 62 12 58 7 52 C16 63 29 69 43 72 C30 72 19 71 10 68 C19 78 30 81 44 80 Z"
                      fill={`url(#${wingGradId})`}
                    />
                  ),
                  foldedRot: 22,
                },
                {
                  pair: 3,
                  leftPaths: (
                    <path
                      d="M44 81 C31 85 21 86 15 84 C24 92 34 94 46 90 C36 96 28 98 22 97 C31 103 42 103 52 96 Z"
                      fill={`url(#${wingGradId})`}
                      fillOpacity="0.93"
                    />
                  ),
                  foldedRot: 24,
                },
              ].map((tier) => {
                const open = wingPair >= tier.pair;
                const strokeColor = isMod ? "#4c1d95" : "#78350f";
                return (
                  <g key={tier.pair}>
                    <g
                      stroke={strokeColor}
                      strokeWidth="0.9"
                      strokeLinejoin="round"
                      style={{
                        transformOrigin: "48px 72px",
                        transition:
                          "transform 0.68s cubic-bezier(0.18, 1.18, 0.32, 1), opacity 0.36s ease",
                        opacity: open ? 1 : 0,
                        transform: open
                          ? "scaleX(1) scaleY(1) rotate(0deg)"
                          : `scaleX(0.1) scaleY(0.44) rotate(${tier.foldedRot}deg)`,
                      }}
                    >
                      {tier.leftPaths}
                    </g>
                    <g
                      stroke={strokeColor}
                      strokeWidth="0.9"
                      strokeLinejoin="round"
                      style={{
                        transformOrigin: "144px 72px",
                        transition:
                          "transform 0.68s cubic-bezier(0.18, 1.18, 0.32, 1), opacity 0.36s ease",
                        opacity: open ? 1 : 0,
                        transform: open
                          ? "scaleX(1) scaleY(1) rotate(0deg)"
                          : `scaleX(0.1) scaleY(0.44) rotate(-${tier.foldedRot}deg)`,
                      }}
                    >
                      <g transform="translate(192, 0) scale(-1, 1)">{tier.leftPaths}</g>
                    </g>
                  </g>
                );
              })}

              {/* Khung vong + nguyet que (VIP) + vuong mien + ngoc */}
              <circle cx="96" cy="72" r="64" fill={`url(#${glowGradId})`} />
              <circle cx="96" cy="72" r="52" fill="none" stroke={`url(#${goldGradId})`} strokeWidth="4.6" />
              <circle
                cx="96"
                cy="72"
                r="49.3"
                fill="none"
                stroke={isMod ? "#7c3aed" : "#be123c"}
                strokeWidth="1.5"
              />
              <circle
                cx="96"
                cy="72"
                r="55.2"
                fill="none"
                stroke={isMod ? "#c4b5fd" : `url(#${goldGradId})`}
                strokeWidth="1.2"
                strokeOpacity="0.7"
                strokeDasharray={isMod ? undefined : "4 3"}
              />

              {!isMod && (
                <>
                  <g fill={`url(#${goldGradId})`} stroke="#78350f" strokeWidth="0.6">
                    <path d="M47 94 C39 89 37 80 42 76 C46 81 48 88 47 94 Z" />
                    <path d="M42 80 C35 73 35 63 41 60 C45 66 45 74 42 80 Z" />
                    <path d="M42 64 C37 55 40 45 46 44 C49 51 47 59 42 64 Z" />
                    <path d="M49 50 C46 41 51 33 58 34 C58 41 54 47 49 50 Z" />
                    <path d="M55 108 C46 106 42 98 46 92 C52 96 55 102 55 108 Z" />
                    <path d="M68 119 C59 120 53 114 56 107 C62 109 66 114 68 119 Z" />
                  </g>
                  <g
                    transform="translate(192, 0) scale(-1, 1)"
                    fill={`url(#${goldGradId})`}
                    stroke="#78350f"
                    strokeWidth="0.6"
                  >
                    <path d="M47 94 C39 89 37 80 42 76 C46 81 48 88 47 94 Z" />
                    <path d="M42 80 C35 73 35 63 41 60 C45 66 45 74 42 80 Z" />
                    <path d="M42 64 C37 55 40 45 46 44 C49 51 47 59 42 64 Z" />
                    <path d="M49 50 C46 41 51 33 58 34 C58 41 54 47 49 50 Z" />
                    <path d="M55 108 C46 106 42 98 46 92 C52 96 55 102 55 108 Z" />
                    <path d="M68 119 C59 120 53 114 56 107 C62 109 66 114 68 119 Z" />
                  </g>
                </>
              )}

              <g>
                <path
                  d="M78 21 L74 8 L87 15 L96 3 L105 15 L118 8 L114 21 Z"
                  fill={`url(#${goldGradId})`}
                  stroke={isMod ? "#4c1d95" : "#78350f"}
                  strokeWidth="1"
                  strokeLinejoin="round"
                />
                <circle cx="96" cy="14" r="3.1" fill={`url(#${gemGradId})`} stroke="#fef3c7" strokeWidth="0.7" />
                <circle cx="81" cy="16" r="1.6" fill={`url(#${gemGradId})`} />
                <circle cx="111" cy="16" r="1.6" fill={`url(#${gemGradId})`} />
              </g>

              <g>
                <path
                  d="M80 122 Q96 131 112 122 L108 129 Q96 136 84 129 Z"
                  fill={`url(#${goldGradId})`}
                  stroke={isMod ? "#4c1d95" : "#78350f"}
                  strokeWidth="0.8"
                />
                <polygon
                  points="96,115 104,124 96,134 88,124"
                  fill={`url(#${gemGradId})`}
                  stroke="#fde68a"
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                />
                <polygon
                  points="96,118 100,124 96,126 92,124"
                  fill={isMod ? "#f3e8ff" : "#fecdd3"}
                  fillOpacity="0.6"
                />
              </g>

              {/* Cac khe nut khung lan dan qua 4 nhip */}
              <g
                filter={`url(#${crackFilterId})`}
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
                style={{
                  opacity: wingPair >= 3 ? 0.14 : 1,
                  transition: "opacity 0.5s ease",
                }}
              >
                {CRACK_WAVES.map((wave, idx) => {
                  const open = crackWave >= idx + 1;
                  return wave.map((seg, sIdx) => (
                    <g key={`${idx}-${sIdx}`}>
                      <path
                        d={seg.d}
                        stroke={
                          "accent" in seg && seg.accent
                            ? accentCrackColor
                            : idx === 0
                              ? primaryCrackColor
                              : secondaryCrackColor
                        }
                        strokeWidth={seg.w}
                        style={{
                          strokeDasharray: 180,
                          strokeDashoffset: open ? 0 : 180,
                          opacity: open ? 1 : 0,
                          transition:
                            "stroke-dashoffset 0.65s cubic-bezier(0.25, 0.8, 0.25, 1), opacity 0.35s ease",
                        }}
                      />
                      {"core" in seg && seg.core && (
                        <path
                          d={seg.d}
                          stroke="#ffffff"
                          strokeWidth={1.1}
                          style={{
                            strokeDasharray: 180,
                            strokeDashoffset: open ? 0 : 180,
                            opacity: open ? 1 : 0,
                            transition:
                              "stroke-dashoffset 0.65s cubic-bezier(0.25, 0.8, 0.25, 1), opacity 0.35s ease",
                          }}
                        />
                      )}
                    </g>
                  ));
                })}
              </g>
            </svg>
          </div>
        </div>

        {/* Khung thong bao Unlock Vip / Unlock Mod (chuan anh 1 + responsive Tivi) */}
        <div
          className="relative z-10 mt-3 w-full max-w-[360px] rounded-md border px-5 py-4 text-center transition-all duration-500 sm:max-w-[420px] sm:px-7 sm:py-5 2xl:max-w-[520px] 2xl:px-8 2xl:py-6"
          style={{
            opacity: cardVisible ? 1 : 0,
            transform: cardVisible ? "translateY(0px) scale(1)" : "translateY(20px) scale(0.92)",
            pointerEvents: cardVisible ? "auto" : "none",
            background: isMod ? "rgba(8, 10, 18, 0.9)" : "rgba(8, 11, 17, 0.88)",
            borderColor: isMod ? "rgba(167, 139, 250, 0.72)" : "rgba(234, 179, 8, 0.7)",
            boxShadow: isMod
              ? "0 0 38px rgba(0,0,0,0.92), inset 0 0 26px rgba(124, 58, 237, 0.14)"
              : "0 0 36px rgba(0,0,0,0.92), inset 0 0 24px rgba(234, 179, 8, 0.1)",
          }}
        >
          <h2 className="text-2xl font-extrabold tracking-wide sm:text-3xl 2xl:text-4xl">
            <span className="text-[#fef08a] drop-shadow-[0_0_10px_rgba(250,204,21,0.4)]">
              Unlock{" "}
            </span>
            <span
              className={
                isMod
                  ? "text-[#a855f7] drop-shadow-[0_0_14px_rgba(139,92,246,0.85)]"
                  : "text-[#ef4444] drop-shadow-[0_0_14px_rgba(239,68,68,0.75)]"
              }
            >
              {isMod ? "Mod" : "Vip"}
            </span>
          </h2>

          <p className="mt-2 text-xs leading-relaxed text-slate-200 sm:text-sm 2xl:text-base">
            {isMod
              ? "Chúc mừng! Bạn đã được cấp quyền Điều phối viên (Mod) cùng khung cánh hộ vệ."
              : "Chúc mừng! Khung avatar cánh vàng & toàn bộ đặc quyền VIP đã được mở khóa."}
          </p>

          <div className="mt-4 flex justify-center 2xl:mt-5">
            <button
              ref={okButtonRef}
              type="button"
              onClick={handleClose}
              className="min-w-[120px] rounded bg-[#b8dcf0] px-7 py-2 text-sm font-bold tracking-wide text-slate-900 shadow-[0_0_18px_rgba(184,220,240,0.35)] transition hover:bg-[#d2ebfa] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 active:scale-95 2xl:min-w-[150px] 2xl:px-9 2xl:py-2.5 2xl:text-base"
            >
              OK
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
