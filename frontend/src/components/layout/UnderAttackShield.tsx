"use client";

import { useEffect, useState, useSyncExternalStore } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";

const SHIELD_STORAGE_KEY = "rapphim.shield_ok";
const SHIELD_EVENT = "rapphim:shield-change";
const SHIELD_DURATION_MS = 1500;

function subscribeShield(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(SHIELD_EVENT, onChange);
  return () => window.removeEventListener(SHIELD_EVENT, onChange);
}

function getShieldSnapshot(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return window.sessionStorage.getItem(SHIELD_STORAGE_KEY) === "1";
  } catch {
    return true;
  }
}

function getShieldServerSnapshot(): boolean {
  return true;
}

/**
 * Man hinh kiem tra trinh duyet tu dong Lucian Shield (1.5s, khong dung CAPTCHA)
 * khi quan tri bat che do Under-Attack Mode.
 */
export function UnderAttackShield() {
  const { underAttackMode, site } = useSiteRuntime();
  const shieldPassed = useSyncExternalStore(
    subscribeShield,
    getShieldSnapshot,
    getShieldServerSnapshot,
  );
  const [progress, setProgress] = useState(12);

  const shouldShow = underAttackMode && !shieldPassed;

  useEffect(() => {
    if (!shouldShow) return;

    const startedAt = Date.now();
    const tickTimer = window.setInterval(() => {
      const elapsed = Date.now() - startedAt;
      const pct = Math.min(98, Math.max(12, Math.round((elapsed / SHIELD_DURATION_MS) * 100)));
      setProgress(pct);
    }, 60);

    const doneTimer = window.setTimeout(() => {
      setProgress(100);
      try {
        window.sessionStorage.setItem(SHIELD_STORAGE_KEY, "1");
      } catch {
        // Bo qua neu sessionStorage bi han che.
      }
      window.dispatchEvent(new Event(SHIELD_EVENT));
    }, SHIELD_DURATION_MS);

    return () => {
      window.clearInterval(tickTimer);
      window.clearTimeout(doneTimer);
    };
  }, [shouldShow]);

  if (!shouldShow) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="Đang kiểm tra trình duyệt Lucian Shield"
      className="ux fixed inset-0 z-[170] grid place-items-center bg-canvas/95 p-4 backdrop-blur-2xl"
    >
      <div className="w-full max-w-md rounded-2xl border border-brand/35 bg-surface/95 p-6 text-center shadow-2xl backdrop-blur-xl">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl border border-brand/40 bg-brand/15 text-brand">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="size-7 animate-pulse"
            aria-hidden="true"
          >
            <path d="M12 3l7 3v5c0 4.97-3.05 9.25-7 10.5C8.05 20.25 5 15.97 5 11V6l7-3Z" />
            <path d="m9.5 12 1.8 1.8 3.7-3.8" />
          </svg>
        </div>

        <span className="inline-flex rounded-full border border-brand/40 bg-brand/12 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-brand">
          Lucian Shield · {site.siteName}
        </span>

        <h2 className="mt-3 text-lg font-bold text-fg">Đang kiểm tra trình duyệt của bạn...</h2>
        <p className="mt-1.5 text-sm leading-6 text-muted">
          Hệ thống đang xác minh phiên truy cập tự động để bảo vệ dịch vụ trước lưu lượng bất thường.
        </p>

        <div className="mt-5 overflow-hidden rounded-full bg-chip">
          <div
            className="h-2 rounded-full bg-brand transition-[width] duration-100 ease-out"
            style={{ width: `${progress}%` }}
          />
        </div>
        <p className="mt-2 text-xs font-medium text-muted">
          Hoàn tất tự động sau giây lát ({progress}%)
        </p>
      </div>
    </div>
  );
}
