"use client";

import { useEffect, useState } from "react";

interface BlockedCountdownClientProps {
  ip: string;
  reason: string;
  expiresAt: string | number | null;
  serverNowMs: number;
}

const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;

function parseExpiresAtMs(raw: string | number | null): number | null {
  if (typeof raw === "number" && Number.isFinite(raw) && raw > 0) {
    return raw < 1e12 ? raw * 1000 : raw;
  }
  if (typeof raw === "string" && raw.trim()) {
    const trimmed = raw.trim();
    if (/^\d+$/.test(trimmed)) {
      const num = Number(trimmed);
      if (Number.isFinite(num) && num > 0) {
        return num < 1e12 ? num * 1000 : num;
      }
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed) && parsed > 0) {
      return parsed;
    }
  }
  return null;
}

function pad2(value: number): string {
  return String(Math.max(0, Math.floor(value))).padStart(2, "0");
}

function formatRemaining(ms: number): {
  days: string;
  hours: string;
  minutes: string;
  seconds: string;
  text: string;
} {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  const d = pad2(days);
  const h = pad2(hours);
  const m = pad2(minutes);
  const s = pad2(seconds);
  return {
    days: d,
    hours: h,
    minutes: m,
    seconds: s,
    text: `${d} ngày ${h}:${m}:${s}`,
  };
}

export function BlockedCountdownClient({
  ip,
  reason,
  expiresAt,
  serverNowMs,
}: BlockedCountdownClientProps) {
  const targetMs = parseExpiresAtMs(expiresAt) ?? serverNowMs + THREE_DAYS_MS;
  const [remainingMs, setRemainingMs] = useState(() => Math.max(0, targetMs - serverNowMs));

  useEffect(() => {
    const tick = () => {
      setRemainingMs(Math.max(0, targetMs - Date.now()));
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [targetMs]);

  const parts = formatRemaining(remainingMs);
  const expired = remainingMs <= 0;

  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4 py-10 text-fg">
      <div className="w-full max-w-lg rounded-2xl border border-red-500/35 bg-surface/95 p-7 text-center shadow-2xl backdrop-blur-xl">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl border border-red-500/40 bg-red-500/15 text-red-400">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-7"
            aria-hidden="true"
          >
            <path d="M12 3 4 7v5c0 5 3.4 9.4 8 10.8 4.6-1.4 8-5.8 8-10.8V7l-8-4Z" />
            <path d="m9.5 9.5 5 5" />
            <path d="m14.5 9.5-5 5" />
          </svg>
        </div>

        <span className="inline-flex rounded-full border border-red-500/40 bg-red-500/15 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-red-300">
          HTTP 403 · Truy cập tạm khóa
        </span>

        <h1 className="mt-3 text-xl font-extrabold text-fg sm:text-2xl">
          Địa chỉ IP của bạn đang bị tạm hạn chế
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Hệ thống bảo vệ đã ghi nhận hành vi bất thường và tạm khóa quyền truy cập trong vòng 3 ngày.
        </p>

        <div className="mt-5 rounded-xl border border-line bg-canvas/70 p-4">
          <p className="text-xs font-semibold uppercase tracking-wider text-muted">
            Thời gian mở khóa còn lại
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold tracking-tight text-red-300 sm:text-3xl">
            {parts.text}
          </p>
          <div className="mt-3 grid grid-cols-4 gap-2 text-xs">
            <div className="rounded-lg border border-line bg-surface px-2 py-2">
              <div className="font-mono text-base font-bold text-fg">{parts.days}</div>
              <div className="text-[11px] text-muted">Ngày</div>
            </div>
            <div className="rounded-lg border border-line bg-surface px-2 py-2">
              <div className="font-mono text-base font-bold text-fg">{parts.hours}</div>
              <div className="text-[11px] text-muted">Giờ</div>
            </div>
            <div className="rounded-lg border border-line bg-surface px-2 py-2">
              <div className="font-mono text-base font-bold text-fg">{parts.minutes}</div>
              <div className="text-[11px] text-muted">Phút</div>
            </div>
            <div className="rounded-lg border border-line bg-surface px-2 py-2">
              <div className="font-mono text-base font-bold text-fg">{parts.seconds}</div>
              <div className="text-[11px] text-muted">Giây</div>
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-2 rounded-xl border border-line bg-canvas/50 px-4 py-3 text-left text-xs">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted">Địa chỉ IP:</span>
            <span className="font-mono font-semibold text-fg">{ip}</span>
          </div>
          <div className="flex items-start justify-between gap-3">
            <span className="shrink-0 text-muted">Lý do:</span>
            <span className="text-right font-medium text-fg">{reason}</span>
          </div>
        </div>

        {expired ? (
          <button
            type="button"
            onClick={() => window.location.replace("/")}
            className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-brand px-4 py-2.5 text-sm font-bold text-brand-fg transition hover:opacity-90"
          >
            Kiểm tra lại quyền truy cập
          </button>
        ) : (
          <p className="mt-4 text-xs text-muted">
            Quyền truy cập sẽ tự động được khôi phục sau khi hết thời gian đếm ngược.
          </p>
        )}
      </div>
    </div>
  );
}
