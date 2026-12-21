"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface SandSkipButtonProps {
  /** So giay con lai truoc khi duoc phep bo qua (<= 0 la san sang bam Bo qua). */
  countdownSec?: number;
  /** Tong so giay dem nguoc de ve vong tien trinh khi dang khoa. */
  totalSec?: number;
  /** Nhan nut khi da co the bo qua. */
  label?: string;
  onSkip: () => void;
  className?: string;
  disabled?: boolean;
}

interface SandGrain {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  g: number;
  b: number;
  a: number;
  size: number;
  delay: number;
  wind: number;
  drag: number;
}

const SAND_DURATION_MS = 620;
const RING_RADIUS = 8;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const CANVAS_PAD_X = 48;
const CANVAS_PAD_TOP = 24;
const CANVAS_PAD_BOTTOM = 72;

/**
 * Nut Bo qua phong cach Shadow Fight 2:
 * - Nen muc tau #120e0b, vien kep dong-vang #d4a84e / #f6e7c6, cham muc do tham #b91c1c.
 * - Khi con dem nguoc: hien vien khoa gon voi vong tron tien trinh.
 * - Khi bam "Bo qua": rasterize chu tieng Viet + vien kep ra canvas 2x HiDPI va tan thanh hat cat that trong ~0.62s.
 */
export function SandSkipButton({
  countdownSec = 0,
  totalSec,
  label = "Bỏ qua",
  onSkip,
  className = "",
  disabled = false,
}: SandSkipButtonProps) {
  const locked = countdownSec > 0;
  const [dissolving, setDissolving] = useState(false);

  const btnRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const skippedRef = useRef(false);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const finishSkip = useCallback(() => {
    if (skippedRef.current) return;
    skippedRef.current = true;
    onSkip();
  }, [onSkip]);

  const handleClick = useCallback(() => {
    if (locked || disabled || dissolving || skippedRef.current) return;

    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const btn = btnRef.current;
    const canvas = canvasRef.current;

    if (reduced || !btn || !canvas) {
      finishSkip();
      return;
    }

    const rect = btn.getBoundingClientRect();
    const w = Math.max(88, Math.round(rect.width));
    const h = Math.max(36, Math.round(rect.height));
    const dpr = 2;

    const totalW = w + CANVAS_PAD_X * 2;
    const totalH = h + CANVAS_PAD_TOP + CANVAS_PAD_BOTTOM;
    canvas.width = totalW * dpr;
    canvas.height = totalH * dpr;
    canvas.style.width = `${totalW}px`;
    canvas.style.height = `${totalH}px`;

    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      finishSkip();
      return;
    }

    // Rasterize nut Shadow Fight 2 (nen muc tau + vien kep vang dong + cham do + chu tieng Viet sac net) o 2x HiDPI.
    const offscreen = document.createElement("canvas");
    offscreen.width = w * dpr;
    offscreen.height = h * dpr;
    const octx = offscreen.getContext("2d", { willReadFrequently: true });
    if (!octx) {
      finishSkip();
      return;
    }

    octx.scale(dpr, dpr);
    const radius = h / 2;

    // Vien ngoai vang dong (#d4a84e)
    octx.beginPath();
    octx.roundRect(1, 1, w - 2, h - 2, radius);
    octx.fillStyle = "#120e0b";
    octx.fill();
    octx.lineWidth = 1.5;
    octx.strokeStyle = "#d4a84e";
    octx.stroke();

    // Vien kep ben trong (#f6e7c6)
    octx.beginPath();
    octx.roundRect(4, 4, w - 8, h - 8, Math.max(6, radius - 3));
    octx.lineWidth = 0.85;
    octx.strokeStyle = "rgba(246, 231, 198, 0.55)";
    octx.stroke();

    // Cham muc do tham (#b91c1c)
    const dotX = 16;
    const dotY = h / 2;
    octx.beginPath();
    octx.arc(dotX, dotY, 3, 0, Math.PI * 2);
    octx.fillStyle = "#b91c1c";
    octx.fill();

    // Chu tieng Viet that (dung font tu nut dang render)
    const computed = window.getComputedStyle(btn);
    const fontFamily = computed.fontFamily || "system-ui, sans-serif";
    octx.font = `700 12.5px ${fontFamily}`;
    octx.fillStyle = "#f6e7c6";
    octx.textBaseline = "middle";
    octx.textAlign = "center";
    octx.fillText(label, w / 2 + 5, h / 2 + 0.5);

    const imgData = octx.getImageData(0, 0, w * dpr, h * dpr);
    const pixels = imgData.data;
    const grains: SandGrain[] = [];
    const step = 2;

    for (let py = 0; py < h * dpr; py += step) {
      for (let px = 0; px < w * dpr; px += step) {
        const idx = (py * w * dpr + px) * 4;
        const alpha = pixels[idx + 3] ?? 0;
        if (alpha < 40) continue;

        const r = pixels[idx] ?? 246;
        const g = pixels[idx + 1] ?? 231;
        const b = pixels[idx + 2] ?? 198;

        // Giam bot mat do hat nen den tuyen de uu tien hat vang/nga/do noi bat ma van giu 60fps muot.
        const isDarkInk = r < 30 && g < 26 && b < 24;
        if (isDarkInk && ((px + py) % 6 !== 0)) continue;

        const normX = px / (w * dpr);
        const cx = CANVAS_PAD_X + px / dpr;
        const cy = CANVAS_PAD_TOP + py / dpr;

        grains.push({
          x: cx,
          y: cy,
          vx: 16 + Math.random() * 58 + normX * 26,
          vy: -14 + Math.random() * 26,
          r,
          g,
          b,
          a: alpha / 255,
          size: isDarkInk ? 1.35 : 1.15 + Math.random() * 0.75,
          delay: (1 - normX) * 0.16 + Math.random() * 0.08,
          wind: 55 + Math.random() * 75,
          drag: 0.975 - Math.random() * 0.015,
        });
      }
    }

    if (grains.length === 0) {
      finishSkip();
      return;
    }

    setDissolving(true);
    const startedAt = performance.now();
    let lastFrameAt = startedAt;
    // Gom hat cat theo rgba da luong tu hoa moi frame de giam cap phat chuoi.
    const rgbaCache = new Map<number, string>();
    const buckets = new Map<number, number[]>();
    const bucketPool: number[][] = [];

    const frame = (now: number) => {
      const elapsedMs = now - startedAt;
      const elapsedSec = elapsedMs / 1000;
      const dt = Math.min(0.034, Math.max(0.004, (now - lastFrameAt) / 1000));
      lastFrameAt = now;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, totalW, totalH);

      const globalProgress = Math.min(1, elapsedMs / SAND_DURATION_MS);

      for (const arr of buckets.values()) {
        arr.length = 0;
        bucketPool.push(arr);
      }
      buckets.clear();

      for (let i = 0; i < grains.length; i += 1) {
        const p = grains[i];
        const activeSec = Math.max(0, elapsedSec - p.delay);
        if (activeSec > 0) {
          p.vx = (p.vx + p.wind * dt) * p.drag;
          p.vy += 265 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
        }

        const life = Math.max(0, Math.min(1, (elapsedSec - p.delay) / 0.46));
        const alpha = p.a * (1 - life * life);
        if (alpha <= 0.02) continue;

        const qAlpha = Math.max(1, Math.min(20, Math.round(alpha * 20)));
        const qr = p.r >> 2;
        const qg = p.g >> 2;
        const qb = p.b >> 2;
        const key = (qr << 18) | (qg << 12) | (qb << 6) | qAlpha;
        let list = buckets.get(key);
        if (!list) {
          list = bucketPool.pop() ?? [];
          buckets.set(key, list);
          if (!rgbaCache.has(key)) {
            rgbaCache.set(key, `rgba(${p.r},${p.g},${p.b},${(qAlpha / 20).toFixed(2)})`);
          }
        }
        list.push(i);
      }

      for (const [key, indices] of buckets.entries()) {
        ctx.fillStyle = rgbaCache.get(key) ?? "#f6e7c6";
        for (let j = 0; j < indices.length; j += 1) {
          const p = grains[indices[j]];
          ctx.fillRect(p.x, p.y, p.size, p.size);
        }
      }

      if (globalProgress < 1) {
        rafRef.current = requestAnimationFrame(frame);
      } else {
        rafRef.current = null;
        finishSkip();
      }
    };

    rafRef.current = requestAnimationFrame(frame);
  }, [disabled, dissolving, finishSkip, label, locked]);

  if (locked) {
    const safeTotal = Math.max(countdownSec, totalSec ?? countdownSec, 1);
    const fraction = Math.max(0, Math.min(1, 1 - countdownSec / safeTotal));
    const dashOffset = RING_CIRCUMFERENCE * (1 - fraction);

    return (
      <span
        aria-live="polite"
        className={`relative inline-flex min-h-[36px] select-none items-center gap-2 rounded-full border border-[#d4a84e]/75 bg-[#120e0b]/95 px-3.5 py-1.5 text-xs font-semibold text-[#f6e7c6] shadow-[0_8px_22px_rgba(0,0,0,0.65)] ring-1 ring-inset ring-[#f6e7c6]/25 backdrop-blur-md tabular-nums sm:min-h-[38px] sm:px-4 ${className}`}
      >
        <svg viewBox="0 0 22 22" className="size-4 shrink-0 -rotate-90" aria-hidden="true">
          <circle
            cx="11"
            cy="11"
            r={RING_RADIUS}
            fill="none"
            stroke="rgba(246, 231, 198, 0.2)"
            strokeWidth="2.2"
          />
          <circle
            cx="11"
            cy="11"
            r={RING_RADIUS}
            fill="none"
            stroke="#d4a84e"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
            className="transition-[stroke-dashoffset] duration-300 ease-linear"
          />
        </svg>
        <span className="size-1.5 shrink-0 rounded-full bg-[#b91c1c] shadow-[0_0_6px_rgba(185,28,28,0.85)]" />
        <span>Bỏ qua sau {countdownSec}s</span>
      </span>
    );
  }

  return (
    <div className={`relative inline-flex items-center justify-center ${className}`}>
      <button
        ref={btnRef}
        type="button"
        onClick={handleClick}
        disabled={disabled || dissolving}
        className={`group relative inline-flex min-h-[36px] items-center gap-2 rounded-full border border-[#d4a84e]/90 bg-[#120e0b]/95 px-4 py-1.5 text-xs font-bold tracking-wide text-[#f6e7c6] shadow-[0_8px_24px_rgba(0,0,0,0.72),0_0_16px_rgba(212,168,78,0.2)] ring-1 ring-inset ring-[#f6e7c6]/35 transition hover:border-[#f6e7c6] hover:shadow-[0_10px_28px_rgba(0,0,0,0.85),0_0_22px_rgba(212,168,78,0.38)] active:scale-95 sm:min-h-[38px] sm:px-5 ${
          dissolving ? "pointer-events-none opacity-0" : "opacity-100"
        }`}
      >
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-[3px] rounded-full border border-[#f6e7c6]/25"
        />
        <span
          aria-hidden="true"
          className="relative size-1.5 shrink-0 rounded-full bg-[#b91c1c] shadow-[0_0_6px_rgba(185,28,28,0.9)]"
        />
        <span className="relative whitespace-nowrap">{label}</span>
      </button>

      <canvas
        ref={canvasRef}
        aria-hidden="true"
        style={{
          left: `-${CANVAS_PAD_X}px`,
          top: `-${CANVAS_PAD_TOP}px`,
        }}
        className={`pointer-events-none absolute z-20 ${dissolving ? "block" : "hidden"}`}
      />
    </div>
  );
}
