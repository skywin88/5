"use client";

import { memo, useState, type FormEvent } from "react";

export interface DanmakuOverlayItem {
  id: string;
  text: string;
  color?: string | null;
  senderName?: string | null;
  senderBadge?: string | null;
  createdAtMs: number;
  lane?: number;
}

const DANMAKU_LANE_TOPS = [8, 17, 26, 35, 44, 53, 62, 71] as const;
export const DANMAKU_DURATION_MS = 9500;

export const DANMAKU_COLOR_PRESETS = [
  { id: "#ffffff", label: "Trắng", hex: "#ffffff" },
  { id: "#facc15", label: "Vàng", hex: "#facc15" },
  { id: "#f87171", label: "Đỏ san hô", hex: "#f87171" },
  { id: "#22d3ee", label: "Xanh ngọc", hex: "#22d3ee" },
  { id: "#c084fc", label: "Tím Mod", hex: "#c084fc" },
  { id: "#f472b6", label: "Hồng", hex: "#f472b6" },
] as const;

const PRESET_COLOR_MAP: Record<string, string> = {
  white: "#ffffff",
  gold: "#facc15",
  amber: "#fbbf24",
  brand: "#e2b857",
  red: "#f87171",
  blue: "#60a5fa",
  green: "#4ade80",
  cyan: "#22d3ee",
  purple: "#c084fc",
  pink: "#f472b6",
  slate: "#e2e8f0",
};

function resolveDanmakuColor(raw: string | null | undefined): string {
  if (!raw) return "#ffffff";
  const clean = raw.trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(clean)) return clean;
  return PRESET_COLOR_MAP[clean] ?? "#ffffff";
}

function pickLaneIndex(item: DanmakuOverlayItem, fallbackIdx: number): number {
  if (typeof item.lane === "number" && Number.isFinite(item.lane)) {
    return Math.abs(Math.trunc(item.lane)) % DANMAKU_LANE_TOPS.length;
  }
  let hash = fallbackIdx;
  for (let i = 0; i < item.id.length; i++) {
    hash = (hash * 31 + item.id.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % DANMAKU_LANE_TOPS.length;
}

interface DanmakuOverlayProps {
  items: DanmakuOverlayItem[];
  visible?: boolean;
}

/**
 * Lop hien thi chu chay Danmaku bay ngang phia tren video (normal, theater, fullscreen):
 * dung container-type inline-size + keyframe GPU de bay tron ven qua 100% chieu ngang khung phat.
 */
export const DanmakuOverlay = memo(function DanmakuOverlay({ items, visible = true }: DanmakuOverlayProps) {
  if (!visible || items.length === 0) return null;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-[9] overflow-hidden select-none"
      style={{ containerType: "inline-size" }}
    >
      <style>{`
        @keyframes rp-danmaku-fly {
          0% {
            transform: translate3d(100cqw, 0, 0);
          }
          100% {
            transform: translate3d(-120%, 0, 0);
          }
        }
        @media (prefers-reduced-motion: reduce) {
          .rp-danmaku-item {
            animation-duration: 0.01ms !important;
          }
        }
      `}</style>
      {items.map((item, idx) => {
        const laneIdx = pickLaneIndex(item, idx);
        const topPct = DANMAKU_LANE_TOPS[laneIdx];
        const color = resolveDanmakuColor(item.color);
        const isMod = item.senderBadge?.toLowerCase() === "mod";

        return (
          <div
            key={item.id}
            className="rp-danmaku-item absolute left-0 flex items-center gap-1.5 whitespace-nowrap font-bold tracking-wide"
            style={{
              top: `${topPct}%`,
              color,
              fontSize: "clamp(13px, 2.2cqw, 20px)",
              lineHeight: 1.25,
              textShadow: "0 1px 3px rgba(0, 0, 0, 0.95), 0 0 10px rgba(0, 0, 0, 0.78)",
              willChange: "transform",
              animation: `rp-danmaku-fly ${DANMAKU_DURATION_MS}ms linear 1 forwards`,
            }}
          >
            {isMod && (
              <span className="rounded-full border border-violet-300/60 bg-violet-600/85 px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white shadow">
                Mod
              </span>
            )}
            <span>{item.text}</span>
          </div>
        );
      })}
    </div>
  );
});

interface ModDanmakuBarProps {
  title: string;
  subtitle?: string;
  scopes?: ReadonlyArray<{ id: "movie" | "all_public"; label: string }>;
  defaultScope?: "movie" | "all_public";
  onSend: (payload: { text: string; color: string; scope: "movie" | "all_public" }) => Promise<void>;
  className?: string;
}

/**
 * Thanh dieu khien phat Danmaku danh rieng cho Dieu phoi vien (Mod),
 * tach biet hoan toan giua pham vi Phong xem chung va Xem phim cong khai.
 */
export function ModDanmakuBar({
  title,
  subtitle,
  scopes,
  defaultScope = "movie",
  onSend,
  className = "",
}: ModDanmakuBarProps) {
  const [text, setText] = useState("");
  const [color, setColor] = useState<string>(DANMAKU_COLOR_PRESETS[0].hex);
  const [scope, setScope] = useState<"movie" | "all_public">(defaultScope);
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "ok" | "err"; message: string } | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const clean = text.trim();
    if (!clean || sending) return;
    setSending(true);
    setFeedback(null);
    try {
      await onSend({ text: clean, color, scope });
      setText("");
      setFeedback({ kind: "ok", message: "Đã bắn Danmaku lên màn hình!" });
    } catch (err) {
      setFeedback({
        kind: "err",
        message: err instanceof Error ? err.message : "Không gửi được Danmaku.",
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={`motion-fade-up rounded-2xl border border-violet-400/35 bg-surface/92 p-3 text-xs ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex shrink-0 items-center rounded-full border border-violet-300/50 bg-violet-600 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
            Mod
          </span>
          <span className="truncate font-bold text-fg">{title}</span>
          {subtitle && <span className="hidden text-[11px] text-muted sm:inline">{subtitle}</span>}
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Màu chữ Danmaku">
          {DANMAKU_COLOR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              title={preset.label}
              aria-label={`Màu ${preset.label}`}
              aria-pressed={color === preset.hex}
              onClick={() => setColor(preset.hex)}
              className={`size-5 rounded-full border transition ${
                color === preset.hex
                  ? "scale-110 border-white ring-2 ring-violet-400"
                  : "border-white/30 opacity-80 hover:opacity-100"
              }`}
              style={{ backgroundColor: preset.hex }}
            />
          ))}
        </div>
      </div>

      {scopes && scopes.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-muted">Phạm vi:</span>
          {scopes.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${
                scope === item.id
                  ? "border-violet-400 bg-violet-600 text-white"
                  : "border-border bg-chip text-fg hover:bg-chip-hover"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      <div className="mt-2 flex gap-2">
        <input
          type="text"
          maxLength={140}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Nhập chữ chạy Danmaku (tối đa 140 ký tự)..."
          className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-bg/75 px-3 text-xs text-fg outline-none transition focus:border-violet-400"
        />
        <button
          type="submit"
          disabled={!text.trim() || sending}
          className="motion-btn h-9 shrink-0 rounded-xl bg-violet-600 px-3.5 text-xs font-bold text-white hover:brightness-110 disabled:opacity-50"
        >
          {sending ? "Đang gửi..." : "Bắn Danmaku"}
        </button>
      </div>

      {feedback && (
        <p
          className={`mt-1.5 text-[11px] font-medium ${
            feedback.kind === "err" ? "text-red-400" : "text-emerald-400"
          }`}
        >
          {feedback.message}
        </p>
      )}
    </form>
  );
}
