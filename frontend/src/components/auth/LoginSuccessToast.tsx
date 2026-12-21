"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { CloseIcon } from "@/components/ui/icons";

const LOGIN_SUCCESS_TOAST_KEY = "vuaphim:loginSuccessToast";
const TOAST_DURATION_MS = 3500;

/**
 * Thong bao noi goc duoi phai/giua khi nguoi dung vua dang nhap thanh cong tu /login.
 * Doc co sessionStorage dung 1 lan roi xoa ngay de khong lap lai khi chuyen trang.
 */
export function LoginSuccessToast() {
  const [visible, setVisible] = useState(false);
  const dismissTimerRef = useRef<number | null>(null);

  const dismiss = useCallback(() => {
    if (dismissTimerRef.current !== null) {
      window.clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = null;
    }
    setVisible(false);
  }, []);

  useEffect(() => {
    let triggered = false;
    try {
      if (window.sessionStorage.getItem(LOGIN_SUCCESS_TOAST_KEY) === "1") {
        window.sessionStorage.removeItem(LOGIN_SUCCESS_TOAST_KEY);
        triggered = true;
      }
    } catch {
      return;
    }
    if (!triggered) return;

    const showTimer = window.setTimeout(() => {
      setVisible(true);
      dismissTimerRef.current = window.setTimeout(() => {
        dismissTimerRef.current = null;
        setVisible(false);
      }, TOAST_DURATION_MS);
    }, 60);

    return () => {
      window.clearTimeout(showTimer);
      if (dismissTimerRef.current !== null) {
        window.clearTimeout(dismissTimerRef.current);
        dismissTimerRef.current = null;
      }
    };
  }, []);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="ux fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] left-1/2 z-[170] w-[min(92vw,340px)] -translate-x-1/2 md:bottom-[calc(1.5rem+var(--ad-safe-bottom,0px))] md:left-auto md:right-6 md:translate-x-0"
    >
      <style>{`
        @keyframes rp-login-toast-in {
          from { opacity: 0; transform: translateY(14px) scale(0.96); }
          to { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes rp-login-toast-drain {
          from { transform: scaleX(1); }
          to { transform: scaleX(0); }
        }
        .rp-login-toast {
          animation: rp-login-toast-in 260ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
        }
        .rp-login-toast-bar {
          transform-origin: left center;
          animation: rp-login-toast-drain ${TOAST_DURATION_MS}ms linear forwards;
        }
        @media (prefers-reduced-motion: reduce) {
          .rp-login-toast, .rp-login-toast-bar { animation: none !important; }
        }
      `}</style>
      <div className="rp-login-toast relative overflow-hidden rounded-2xl border border-emerald-500/35 bg-[#0f131b]/95 text-[#f4f0e8] shadow-[0_20px_50px_-14px_rgba(0,0,0,0.88)] backdrop-blur-xl">
        <div className="flex items-center gap-3 px-4 py-3.5">
          <span
            aria-hidden="true"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-emerald-500 text-[#07130d] shadow-[0_0_16px_rgba(16,185,129,0.5)]"
          >
            <svg
              viewBox="0 0 20 20"
              className="size-4.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 10.5l3.3 3.3L15 7" />
            </svg>
          </span>
          <p className="min-w-0 flex-1 text-sm font-bold tracking-tight text-white">
            Đăng nhập thành công!
          </p>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Đóng thông báo đăng nhập"
            className="grid size-7 shrink-0 place-items-center rounded-full text-white/60 transition hover:bg-white/10 hover:text-white"
          >
            <CloseIcon width={14} height={14} />
          </button>
        </div>
        <div aria-hidden="true" className="h-[3px] w-full bg-emerald-500/20">
          <div className="rp-login-toast-bar h-full w-full bg-emerald-400" />
        </div>
      </div>
    </div>
  );
}
