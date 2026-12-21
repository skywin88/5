/* Lucian UX/UI Prompt #039, #228 & #403 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#403 */
"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { BrandMark } from "@/components/brand/BrandMark";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { useShell } from "@/components/layout/ShellContext";
import { MoonIcon, SunIcon, ThinUserIcon } from "@/components/ui/icons";
import type { PublicAuthConfig } from "@/lib/types";
import { isSafeRedirectPath } from "@/lib/viewer-auth";

type AuthMode = "login" | "register";
type ForgotStep = "email" | "otp";
type AuthField =
  | "name"
  | "dob"
  | "email"
  | "password"
  | "confirmPassword"
  | "otp"
  | "newPassword"
  | "confirmNewPassword"
  | "form";

export interface ExtendedPublicAuthConfig extends PublicAuthConfig {
  forgotPasswordEnabled?: boolean;
  forgotPasswordSmtpReady?: boolean;
}

const LOGIN_SUCCESS_TOAST_KEY = "vuaphim:loginSuccessToast";

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        opts: {
          sitekey: string;
          theme?: "light" | "dark" | "auto";
          callback?: (token: string) => void;
          "expired-callback"?: () => void;
          "error-callback"?: (errorCode?: string) => void;
        },
      ) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
    google?: {
      accounts: {
        id: {
          initialize: (opts: {
            client_id: string;
            callback: (res: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: { theme?: "outline" | "filled_black" | "filled_blue"; size?: "large"; width?: number; text?: string; locale?: string },
          ) => void;
        };
      };
    };
  }
}

const DEFAULT_AUTH_CONFIG: ExtendedPublicAuthConfig = {
  turnstileEnabled: false,
  turnstileSiteKey: "",
  googleEnabled: false,
  googleClientId: "",
  forgotPasswordEnabled: true,
  forgotPasswordSmtpReady: false,
};

function markLoginSuccessToast() {
  try {
    window.sessionStorage.setItem(LOGIN_SUCCESS_TOAST_KEY, "1");
  } catch {
    // Bo qua neu trinh duyet chan sessionStorage.
  }
}

function EyeToggleButton({
  shown,
  showLabel,
  hideLabel,
  onToggle,
}: {
  shown: boolean;
  showLabel: string;
  hideLabel: string;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="u403-eye"
      aria-label={shown ? hideLabel : showLabel}
      aria-pressed={shown}
      onClick={onToggle}
    >
      <svg viewBox="0 0 20 20" aria-hidden="true">
        <g className="lid">
          <path d="M2 10s3-5.2 8-5.2S18 10 18 10s-3 5.2-8 5.2S2 10 2 10z" />
          <circle cx="10" cy="10" r="2.4" />
        </g>
        <g className="lash">
          <path d="M3 10.4c2 2.4 4.4 3.4 7 3.4s5-1 7-3.4M6 13l-1 1.6M10 14v1.8M14 13l1 1.6" />
        </g>
      </svg>
    </button>
  );
}

function buildPosterWallRows(posters: string[]): string[][] | null {
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of posters) {
    const url = typeof raw === "string" ? raw.trim() : "";
    if (!url || seen.has(url)) continue;
    seen.add(url);
    unique.push(url);
  }
  if (unique.length < 6) return null;
  const rows: string[][] = [[], [], [], []];
  const perRow = 16;
  for (let r = 0; r < 4; r += 1) {
    for (let c = 0; c < perRow; c += 1) {
      rows[r].push(unique[(r * perRow + c) % unique.length]);
    }
  }
  return rows;
}

/**
 * Man hinh Auth Gate (/login):
 * - Port Lucian #039 (Sliding pill tabs) & #403 (Floating-label form + eye toggle + error shake + morph button).
 * - Ho tro Dang nhap, Dang ky (co xac nhan mat khau), Quen mat khau (OTP qua SMTP), Google Sign-In,
 *   Khach va bao ve bang Cloudflare Turnstile (neu bat).
 */
export function LoginGateClient({
  nextPath,
  authConfig = DEFAULT_AUTH_CONFIG,
  backdropPosters = [],
}: {
  nextPath?: string;
  authConfig?: ExtendedPublicAuthConfig;
  backdropPosters?: string[];
}) {
  const posterWallRows = buildPosterWallRows(backdropPosters);
  const { theme, toggleTheme } = useShell();
  const runtime = useOptionalSiteRuntime();
  const rawSiteName = runtime?.site.siteName?.trim() || "";
  const siteName =
    !rawSiteName || /^(99\s*phim|rap\s*phim)$/i.test(rawSiteName) ? "VuaPhim" : rawSiteName;
  const safeNext = isSafeRedirectPath(nextPath);

  const [liveAuthConfig, setLiveAuthConfig] = useState<ExtendedPublicAuthConfig>(() => ({
    ...DEFAULT_AUTH_CONFIG,
    ...authConfig,
  }));

  const turnstileActive = Boolean(
    liveAuthConfig.turnstileEnabled && liveAuthConfig.turnstileSiteKey,
  );
  const googleActive = Boolean(liveAuthConfig.googleEnabled && liveAuthConfig.googleClientId);
  const forgotPasswordAllowed = liveAuthConfig.forgotPasswordEnabled !== false;

  const [tab, setTab] = useState<AuthMode>("login");
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState<ForgotStep>("email");

  const [name, setName] = useState("");
  const [dob, setDob] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [otpCode, setOtpCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmNewPassword, setShowConfirmNewPassword] = useState(false);

  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileWidgetReady, setTurnstileWidgetReady] = useState(false);
  const [turnstileError, setTurnstileError] = useState<string | null>(null);

  const [focusedField, setFocusedField] = useState<AuthField | null>(null);
  const [errorField, setErrorField] = useState<AuthField | null>(null);
  const [shakeTick, setShakeTick] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "busy" | "ok" | "guest">("idle");

  const pillRef = useRef<HTMLSpanElement>(null);
  const loginTabRef = useRef<HTMLButtonElement>(null);
  const registerTabRef = useRef<HTMLButtonElement>(null);
  const turnstileBoxRef = useRef<HTMLDivElement>(null);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  const turnstileTokenRef = useRef("");
  const googleBtnRef = useRef<HTMLDivElement>(null);
  const resetTimerRef = useRef<number | null>(null);

  useEffect(() => {
    turnstileTokenRef.current = turnstileToken;
  }, [turnstileToken]);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current !== null) {
        window.clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  // Lam moi cau hinh auth phia client de phong truong hop SSR bi fallback khi backend khoi dong cham.
  useEffect(() => {
    let cancelled = false;
    const refreshConfig = async () => {
      try {
        const res = await fetch("/api/auth/session?action=config", { cache: "no-store" });
        if (!res.ok || cancelled) return;
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: Partial<ExtendedPublicAuthConfig>;
        } | null;
        if (!json?.success || !json.data || cancelled) return;
        const incoming = json.data;
        setLiveAuthConfig((prev) => {
          const next: ExtendedPublicAuthConfig = {
            ...DEFAULT_AUTH_CONFIG,
            ...prev,
            ...incoming,
          };
          const unchanged =
            next.turnstileEnabled === prev.turnstileEnabled &&
            next.turnstileSiteKey === prev.turnstileSiteKey &&
            next.googleEnabled === prev.googleEnabled &&
            next.googleClientId === prev.googleClientId &&
            next.forgotPasswordEnabled === prev.forgotPasswordEnabled &&
            next.forgotPasswordSmtpReady === prev.forgotPasswordSmtpReady;
          return unchanged ? prev : next;
        });
      } catch {
        // Giu nguyen cau hinh SSR hien tai neu mang tam gian doan.
      }
    };
    void refreshConfig();
    return () => {
      cancelled = true;
    };
  }, []);

  const resetTurnstile = useCallback(() => {
    setTurnstileToken("");
    turnstileTokenRef.current = "";
    if (turnstileWidgetIdRef.current && window.turnstile) {
      try {
        window.turnstile.reset(turnstileWidgetIdRef.current);
      } catch {
        // Bo qua neu widget chua san sang.
      }
    }
  }, []);

  useEffect(() => {
    if (!turnstileActive) return;
    let cancelled = false;
    let cleanupScriptEvents: (() => void) | null = null;
    let pollTimer: number | null = null;

    const clearPoll = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const mountWidget = () => {
      if (cancelled || !turnstileBoxRef.current || !window.turnstile) return;
      clearPoll();
      if (turnstileWidgetIdRef.current) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Bo qua.
        }
        turnstileWidgetIdRef.current = null;
      }
      turnstileWidgetIdRef.current = window.turnstile.render(turnstileBoxRef.current, {
        sitekey: liveAuthConfig.turnstileSiteKey,
        theme: theme === "light" ? "light" : "dark",
        callback: (token: string) => {
          if (!cancelled) {
            setTurnstileToken(token);
            setTurnstileError(null);
            setErrorMsg((prev) => (prev?.includes("CAPTCHA") ? null : prev));
          }
        },
        "expired-callback": () => {
          if (!cancelled) setTurnstileToken("");
        },
        "error-callback": (code?: string) => {
          if (!cancelled) {
            setTurnstileToken("");
            setTurnstileError(
              `Cloudflare Turnstile lỗi (${code || "domain"}) — kiểm tra localhost/tên miền trong Cloudflare Dashboard.`,
            );
          }
        },
      });
      setTurnstileWidgetReady(true);
    };

    const onScriptError = () => {
      clearPoll();
      if (!cancelled) {
        setTurnstileError("Không tải được script Cloudflare Turnstile.");
      }
    };

    if (window.turnstile) {
      mountWidget();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]',
      );
      if (existing) {
        existing.addEventListener("load", mountWidget);
        existing.addEventListener("error", onScriptError);
        cleanupScriptEvents = () => {
          existing.removeEventListener("load", mountWidget);
          existing.removeEventListener("error", onScriptError);
        };
        // Phong truong hop script da tai xong tu cache truoc khi gan listener.
        let ticks = 0;
        pollTimer = window.setInterval(() => {
          ticks += 1;
          if (window.turnstile) {
            mountWidget();
          } else if (ticks >= 60) {
            clearPoll();
          }
        }, 150);
      } else {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.addEventListener("load", mountWidget);
        script.addEventListener("error", onScriptError);
        cleanupScriptEvents = () => {
          script.removeEventListener("load", mountWidget);
          script.removeEventListener("error", onScriptError);
        };
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      clearPoll();
      cleanupScriptEvents?.();
      if (turnstileWidgetIdRef.current && window.turnstile) {
        try {
          window.turnstile.remove(turnstileWidgetIdRef.current);
        } catch {
          // Bo qua.
        }
        turnstileWidgetIdRef.current = null;
      }
    };
  }, [liveAuthConfig.turnstileSiteKey, theme, turnstileActive]);

  const handleGoogleCredential = useCallback(
    async (credential: string) => {
      if (!credential) return;
      if (turnstileActive && !turnstileTokenRef.current) {
        setErrorField("form");
        setErrorMsg("Vui lòng xác minh Cloudflare CAPTCHA trước khi tiếp tục.");
        return;
      }
      setErrorField(null);
      setErrorMsg(null);
      setInfoMsg(null);
      setStatus("busy");
      try {
        const res = await fetch("/api/auth/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            action: "google",
            credential,
            turnstileToken: turnstileTokenRef.current,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          code?: string;
          message?: string;
        } | null;
        if (!res.ok) {
          setStatus("idle");
          resetTurnstile();
          setErrorField("form");
          setErrorMsg(json?.message ?? "Đăng nhập Google thất bại.");
          return;
        }
        setStatus("ok");
        markLoginSuccessToast();
        window.setTimeout(() => {
          window.location.assign(safeNext);
        }, 280);
      } catch {
        setStatus("idle");
        resetTurnstile();
        setErrorField("form");
        setErrorMsg("Không kết nối được tới máy chủ.");
      }
    },
    [resetTurnstile, safeNext, setErrorField, setErrorMsg, setInfoMsg, turnstileActive],
  );

  useEffect(() => {
    if (!googleActive || forgotOpen) return;
    let cancelled = false;
    let cleanupScriptEvents: (() => void) | null = null;
    let pollTimer: number | null = null;

    const clearPoll = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const mountGoogle = () => {
      if (cancelled || !googleBtnRef.current || !window.google?.accounts?.id) return;
      clearPoll();
      googleBtnRef.current.innerHTML = "";
      window.google.accounts.id.initialize({
        client_id: liveAuthConfig.googleClientId,
        callback: (res) => {
          if (res.credential) {
            void handleGoogleCredential(res.credential);
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: theme === "light" ? "outline" : "filled_black",
        size: "large",
        width: Math.min(328, googleBtnRef.current.clientWidth || 320),
        text: "continue_with",
        locale: "vi",
      });
    };

    if (window.google?.accounts?.id) {
      mountGoogle();
    } else {
      const existing = document.querySelector<HTMLScriptElement>(
        'script[src^="https://accounts.google.com/gsi/client"]',
      );
      if (existing) {
        existing.addEventListener("load", mountGoogle);
        cleanupScriptEvents = () => {
          existing.removeEventListener("load", mountGoogle);
        };
        // Phong truong hop script GSI da tai xong khi dieu huong mem qua lai giua cac trang.
        let ticks = 0;
        pollTimer = window.setInterval(() => {
          ticks += 1;
          if (window.google?.accounts?.id) {
            mountGoogle();
          } else if (ticks >= 60) {
            clearPoll();
          }
        }, 150);
      } else {
        const script = document.createElement("script");
        script.src = "https://accounts.google.com/gsi/client";
        script.async = true;
        script.defer = true;
        script.addEventListener("load", mountGoogle);
        cleanupScriptEvents = () => {
          script.removeEventListener("load", mountGoogle);
        };
        document.head.appendChild(script);
      }
    }

    return () => {
      cancelled = true;
      clearPoll();
      cleanupScriptEvents?.();
    };
  }, [forgotOpen, googleActive, handleGoogleCredential, liveAuthConfig.googleClientId, theme]);

  useEffect(() => {
    if (forgotOpen) return;
    const syncPill = () => {
      const btn = tab === "login" ? loginTabRef.current : registerTabRef.current;
      const pill = pillRef.current;
      if (!btn || !pill) return;
      pill.style.setProperty("--x", `${btn.offsetLeft}px`);
      pill.style.setProperty("--w", `${btn.offsetWidth}px`);
    };
    syncPill();
    window.addEventListener("resize", syncPill);
    return () => window.removeEventListener("resize", syncPill);
  }, [forgotOpen, tab]);

  function triggerError(field: AuthField, message: string) {
    setErrorField(field);
    setErrorMsg(message);
    setInfoMsg(null);
    setShakeTick((n) => n + 1);
  }

  function switchTab(next: AuthMode) {
    if (status === "busy" || status === "ok" || status === "guest") return;
    setTab(next);
    setErrorField(null);
    setErrorMsg(null);
    setInfoMsg(null);
  }

  function openForgotPassword() {
    if (status === "busy" || status === "ok" || status === "guest") return;
    setForgotOpen(true);
    setForgotStep("email");
    setErrorField(null);
    setErrorMsg(null);
    setInfoMsg(null);
  }

  function closeForgotPassword() {
    if (status === "busy" || status === "guest") return;
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
    setForgotOpen(false);
    setForgotStep("email");
    setStatus("idle");
    setErrorField(null);
    setErrorMsg(null);
    setInfoMsg(null);
    setOtpCode("");
    setNewPassword("");
    setConfirmNewPassword("");
    resetTurnstile();
  }

  async function handleForgotEmailSubmit() {
    const cleanEmail = email.trim();
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      triggerError("email", "Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    if (turnstileActive && !turnstileToken) {
      triggerError("form", "Vui lòng xác minh Cloudflare CAPTCHA trước khi tiếp tục.");
      return;
    }

    setErrorField(null);
    setErrorMsg(null);
    setInfoMsg(null);
    setStatus("busy");

    try {
      const res = await fetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          turnstileToken,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;

      if (!res.ok) {
        setStatus("idle");
        resetTurnstile();
        const fallbackMsg =
          res.status === 403 || res.status === 503
            ? "Tính năng quên mật khẩu qua email hiện chưa sẵn sàng. Vui lòng liên hệ Hỗ trợ hoặc Quản trị viên để được hỗ trợ."
            : "Không thể gửi mã OTP. Vui lòng thử lại.";
        triggerError(res.status === 400 ? "email" : "form", json?.message ?? fallbackMsg);
        return;
      }

      setStatus("idle");
      resetTurnstile();
      setOtpCode("");
      setNewPassword("");
      setConfirmNewPassword("");
      setInfoMsg(
        json?.message ??
          "Mã OTP gồm 6 chữ số đã được gửi tới email của bạn. Vui lòng kiểm tra hộp thư.",
      );
      setForgotStep("otp");
    } catch {
      setStatus("idle");
      resetTurnstile();
      triggerError("form", "Không kết nối được tới máy chủ. Vui lòng thử lại.");
    }
  }

  async function handleResetPasswordSubmit() {
    const cleanEmail = email.trim();
    const cleanOtp = otpCode.trim();
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      triggerError("email", "Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    if (!/^\d{6}$/.test(cleanOtp)) {
      triggerError("otp", "Vui lòng nhập đúng mã OTP gồm 6 chữ số.");
      return;
    }
    if (newPassword.length < 6) {
      triggerError("newPassword", "Mật khẩu mới tối thiểu 6 ký tự.");
      return;
    }
    if (confirmNewPassword !== newPassword) {
      triggerError("confirmNewPassword", "Mật khẩu nhập lại không khớp.");
      return;
    }

    setErrorField(null);
    setErrorMsg(null);
    setInfoMsg(null);
    setStatus("busy");

    try {
      const res = await fetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: cleanEmail,
          otp: cleanOtp,
          newPassword,
          confirmPassword: confirmNewPassword,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;

      if (!res.ok) {
        setStatus("idle");
        const code = json?.code ?? "";
        const field: AuthField = code.includes("OTP")
          ? "otp"
          : code.includes("CONFIRM") || code.includes("MISMATCH")
            ? "confirmNewPassword"
            : code.includes("EMAIL")
              ? "email"
              : "newPassword";
        triggerError(
          field,
          json?.message ?? "Không thể đặt lại mật khẩu. Vui lòng kiểm tra mã OTP.",
        );
        return;
      }

      const successText =
        json?.message ?? "Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.";
      setStatus("ok");
      setInfoMsg(successText);
      setPassword("");
      setConfirmPassword("");
      setOtpCode("");
      setNewPassword("");
      setConfirmNewPassword("");
      resetTimerRef.current = window.setTimeout(() => {
        resetTimerRef.current = null;
        setForgotOpen(false);
        setForgotStep("email");
        setTab("login");
        setStatus("idle");
        setErrorField(null);
        setErrorMsg(null);
        setInfoMsg(successText);
      }, 900);
    } catch {
      setStatus("idle");
      triggerError("form", "Không kết nối được tới máy chủ. Vui lòng thử lại.");
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (status !== "idle") return;

    if (forgotOpen) {
      if (forgotStep === "email") {
        await handleForgotEmailSubmit();
      } else {
        await handleResetPasswordSubmit();
      }
      return;
    }

    const cleanEmail = email.trim();
    if (tab === "register" && name.trim().length > 0 && name.trim().length < 2) {
      triggerError("name", "Tên hiển thị tối thiểu 2 ký tự.");
      return;
    }
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) {
      triggerError("email", "Vui lòng nhập địa chỉ email hợp lệ.");
      return;
    }
    if (password.length < 6) {
      triggerError("password", "Mật khẩu tối thiểu 6 ký tự.");
      return;
    }
    if (tab === "register" && confirmPassword !== password) {
      triggerError("confirmPassword", "Mật khẩu nhập lại không khớp.");
      return;
    }
    if (turnstileActive && !turnstileToken) {
      triggerError("form", "Vui lòng xác minh Cloudflare CAPTCHA trước khi tiếp tục.");
      return;
    }

    setErrorField(null);
    setErrorMsg(null);
    setInfoMsg(null);
    setStatus("busy");

    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: tab,
          email: cleanEmail,
          password,
          confirmPassword: tab === "register" ? confirmPassword : undefined,
          name: tab === "register" ? name.trim() : undefined,
          dob: tab === "register" && dob.trim() ? dob.trim() : undefined,
          turnstileToken,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        code?: string;
        message?: string;
      } | null;

      if (!res.ok) {
        setStatus("idle");
        resetTurnstile();
        const code = json?.code ?? "";
        const field: AuthField =
          code === "EMAIL_EXISTS"
            ? "email"
            : code.includes("CONFIRM") || code.includes("MISMATCH")
              ? "confirmPassword"
              : code.startsWith("CAPTCHA_")
                ? "form"
                : "password";
        triggerError(field, json?.message ?? "Không thể xác thực, vui lòng thử lại.");
        return;
      }

      setStatus("ok");
      markLoginSuccessToast();
      window.setTimeout(() => {
        window.location.assign(safeNext);
      }, 320);
    } catch {
      setStatus("idle");
      resetTurnstile();
      triggerError("form", "Không kết nối được tới máy chủ. Vui lòng thử lại.");
    }
  }

  async function handleGuest() {
    if (status !== "idle") return;
    if (turnstileActive && !turnstileToken) {
      triggerError("form", "Vui lòng xác minh Cloudflare CAPTCHA trước khi vào chế độ Khách.");
      return;
    }
    setErrorField(null);
    setErrorMsg(null);
    setInfoMsg(null);
    setStatus("guest");

    try {
      const res = await fetch("/api/auth/session", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "guest", turnstileToken }),
      });
      const json = (await res.json().catch(() => null)) as {
        message?: string;
      } | null;
      if (!res.ok) {
        setStatus("idle");
        resetTurnstile();
        triggerError("form", json?.message ?? "Không thể tạo phiên Khách.");
        return;
      }
      window.location.assign(safeNext);
    } catch {
      setStatus("idle");
      resetTurnstile();
      triggerError("form", "Không kết nối được tới máy chủ.");
    }
  }

  const submitLabel = forgotOpen
    ? forgotStep === "email"
      ? "Gửi mã OTP"
      : "Đặt lại mật khẩu"
    : tab === "login"
      ? "Đăng nhập"
      : "Tạo tài khoản & Vào xem";

  return (
    <div className="ux relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-canvas px-4 py-10 text-fg">
      <style>{`
        .u039-box .u039-tabs,.u039-tabs{position:relative;display:flex;padding:5px;border-radius:999px;background:var(--ux-page);box-shadow:0 0 0 1px var(--ux-line);overflow:hidden;overflow-x:hidden}
        .u039-box .u039-pill,.u039-pill{position:absolute;left:0;top:5px;bottom:5px;width:var(--w,140px);border-radius:999px;background:var(--ux-ink);transform:translateX(var(--x,5px));box-shadow:0 8px 16px -10px var(--ux-shadow-strong);transition:transform .5s var(--ux-spring),width .5s var(--ux-spring)}
        .u039-box .u039-tab,.u039-tab{position:relative;flex:1;height:40px;border:0;padding:0 12px;border-radius:999px;background:none;font-size:13.5px;font-weight:700;color:var(--ux-ink-2);white-space:nowrap;transition:color .3s var(--ux-ease)}
        .u039-box .u039-tab[aria-selected="true"],.u039-tab[aria-selected="true"]{color:var(--ux-page)}
        .u403-f{position:relative;height:54px;border-radius:14px;background:var(--ux-page);box-shadow:inset 0 0 0 1px var(--ux-line-2);transition:box-shadow .2s}
        .u403-f+.u403-f{margin-top:12px}
        .u403-f:hover{box-shadow:inset 0 0 0 1px var(--ux-ink-3)}
        .u403-f.is-f{box-shadow:inset 0 0 0 1.5px var(--ux-accent),0 0 0 4px var(--ux-accent-soft)}
        .u403-f.is-err{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ux-danger) 55%,transparent)}
        .u403-f::after{content:"";position:absolute;left:12px;right:12px;bottom:-1px;height:2px;border-radius:2px;background:var(--ux-danger);transform:scaleX(0);transform-origin:left;transition:transform .5s var(--ux-ease)}
        .u403-f.is-err::after{transform:scaleX(1)}
        .u403-f.is-shake{animation:u403-shake .45s cubic-bezier(.36,.07,.19,.97)}
        @keyframes u403-shake{15%{transform:translateX(-7px)}35%{transform:translateX(6px)}55%{transform:translateX(-4px)}75%{transform:translateX(2px)}}
        .u403-f label{position:absolute;left:15px;top:17px;font-size:14px;color:var(--ux-ink-3);transform-origin:left top;transition:transform .4s var(--ux-spring),color .2s;pointer-events:none}
        .u403-f.is-up label{transform:translateY(-11px) scale(.76);color:var(--ux-ink-2)}
        .u403-f.is-f label{color:var(--ux-accent)}
        .u403-f.is-err label{color:var(--ux-danger)}
        .u403-in{position:absolute;inset:0;width:100%;padding:22px 15px 6px;border:0;border-radius:14px;background:none;outline:none;font-size:14px;color:var(--ux-ink)}
        .u403-pw .u403-in{padding-right:48px}
        .u403-eye{position:absolute;right:8px;top:10px;width:34px;height:34px;display:grid;place-items:center;border:0;border-radius:9px;background:none;color:var(--ux-ink-3);transition:color .2s,background .2s}
        .u403-eye:hover{color:var(--ux-ink);background:var(--ux-surface-2)}
        .u403-eye svg{width:20px;height:20px;overflow:visible;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
        .u403-eye .lid{transform-origin:10px 10px;transform:scaleY(.1);transition:transform .45s var(--ux-spring)}
        .u403-eye .lash{opacity:1;transition:opacity .2s,transform .4s var(--ux-spring);transform-origin:10px 10px}
        .u403-eye[aria-pressed="true"] .lid{transform:none}
        .u403-eye[aria-pressed="true"] .lash{opacity:0;transform:translateY(-3px)}
        .u403-go{position:relative;display:grid;place-items:center;width:100%;height:48px;margin:14px auto 0;padding:0;border:0;border-radius:14px;background:var(--ux-accent);color:var(--ux-accent-ink);font-size:14.5px;font-weight:700;overflow:hidden;transition:width .55s var(--ux-spring),border-radius .45s var(--ux-ease),background .35s,color .35s,transform .4s var(--ux-spring)}
        .u403-go:hover{filter:brightness(1.06);transform:translateY(-1px)}
        .u403-go>*{grid-area:1/1;transition:opacity .2s,transform .4s var(--ux-spring)}
        .u403-go i{width:18px;height:18px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;opacity:0;transform:scale(.5);animation:u403-spin .7s linear infinite}
        .u403-go svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round;opacity:0;transform:scale(.5)}
        .u403-go svg path{stroke-dasharray:20;stroke-dashoffset:20;transition:stroke-dashoffset .4s var(--ux-ease) .1s}
        @keyframes u403-spin{to{rotate:360deg}}
        .u403-go.is-busy,.u403-go.is-ok{width:48px;border-radius:24px;cursor:default}
        .u403-go.is-busy span,.u403-go.is-ok span{opacity:0;transform:scale(.8)}
        .u403-go.is-busy i{opacity:1;transform:none}
        .u403-go.is-ok{background:var(--ux-mint);color:#0B0C12}
        .u403-go.is-ok svg{opacity:1;transform:none}
        .u403-go.is-ok svg path{stroke-dashoffset:0}
        .u228-auth{
          position:relative;border-radius:26px;padding:1.5px;
          background:color-mix(in srgb,var(--ux-ink) 16%, var(--ux-line-2));
          box-shadow:0 32px 96px -14px rgba(0,0,0,.92), 0 0 70px -18px var(--ux-accent-soft);
          transition:box-shadow .35s var(--ux-ease);
        }
        .u228-auth-in{
          position:relative;border-radius:24.5px;
          background:color-mix(in srgb,var(--ux-surface) 94%, transparent);
          backdrop-filter:blur(24px);
          -webkit-backdrop-filter:blur(24px);
        }
        .u228-bg-img{opacity:.78;filter:brightness(.88) contrast(1.08) saturate(1.04)}
        html.light .u228-bg-img{opacity:.48;filter:brightness(1.02) contrast(1.02) saturate(.96)}
        .u228-wall-img{opacity:.82;filter:brightness(.96) contrast(1.08) saturate(1.06)}
        html.light .u228-wall-img{opacity:.48;filter:brightness(1.02) contrast(1.04) saturate(.98)}
        @media (prefers-reduced-motion:reduce){.u039-pill,.u039-tab,.u403-f,.u403-f label,.u403-go,.u228-auth{transition:none!important;animation:none!important}}
      `}</style>

      {/* Anh nen tuong poster phim: 4 hang poster troi nguoc chieu phu kin moi goc man hinh, fallback anh tinh */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden select-none">
        {posterWallRows ? (
          <div className="u228-wall-img absolute left-1/2 top-1/2 flex w-[calc(100vw+320px)] -translate-x-1/2 -translate-y-1/2 rotate-[-12deg] scale-[1.18] flex-col items-start justify-center gap-4">
            {posterWallRows.map((row, rowIdx) => {
              const driftClass =
                rowIdx % 2 === 1 ? "login-wall-drift-b" : "login-wall-drift-a";
              const rowStyle = {
                "--wall-duration":
                  rowIdx === 0 ? "88s" : rowIdx === 1 ? "96s" : rowIdx === 2 ? "92s" : "104s",
              } as CSSProperties;
              return (
                <div
                  key={rowIdx}
                  className={`${driftClass} flex w-max shrink-0 will-change-transform`}
                  style={rowStyle}
                >
                  {[0, 1].map((dupIdx) => (
                    <div key={dupIdx} className="flex shrink-0 gap-4 pr-4">
                      {row.map((src, idx) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={`${rowIdx}-${dupIdx}-${idx}`}
                          src={src}
                          alt=""
                          loading="eager"
                          decoding="async"
                          className="h-[28vh] min-h-[190px] max-h-[300px] aspect-[2/3] w-auto shrink-0 rounded-xl object-cover shadow-lg shadow-black/40"
                        />
                      ))}
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        ) : (
          /* eslint-disable-next-line @next/next/no-img-element */
          <img
            src="/images/auth-backdrop.jpg"
            alt=""
            className="u228-bg-img size-full scale-[1.03] object-cover object-center"
          />
        )}
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse 74% 72% at 50% 50%, color-mix(in srgb, var(--canvas) 14%, transparent) 0%, color-mix(in srgb, var(--canvas) 36%, transparent) 62%, color-mix(in srgb, var(--canvas) 66%, transparent) 100%)",
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              "linear-gradient(to bottom, color-mix(in srgb, var(--canvas) 22%, transparent) 0%, transparent 24%, transparent 76%, color-mix(in srgb, var(--canvas) 36%, transparent) 100%)",
          }}
        />
      </div>

      {/* Vang sang vang am phia sau khung dang nhap giup khoi chinh noi bat hon */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-[440px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-35 blur-3xl"
        style={{ background: "radial-gradient(circle, var(--brand) 0%, transparent 68%)" }}
      />

      {/* Nut doi giao dien Sang/Toi */}
      <button
        type="button"
        onClick={toggleTheme}
        aria-label="Đổi giao diện sáng/tối"
        title={theme === "dark" ? "Chuyển chế độ sáng" : "Chuyển chế độ tối"}
        className="fixed right-4 top-4 z-20 inline-flex h-10 items-center gap-2 rounded-full border border-border bg-surface/85 px-3.5 text-xs font-medium text-fg shadow-md backdrop-blur-md transition hover:bg-surface-hover"
      >
        <span className="icon-when-dark">
          <SunIcon width={16} height={16} />
        </span>
        <span className="icon-when-light">
          <MoonIcon width={16} height={16} />
        </span>
        <span className="hidden sm:inline">{theme === "dark" ? "Chế độ sáng" : "Chế độ tối"}</span>
      </button>

      <div className="u228-auth u039-box relative z-10 w-full max-w-[380px]">
        <div className="u228-auth-in p-5 sm:p-6">
          {/* Logo thuong hieu */}
          <div className="mb-6 flex flex-col items-center text-center">
            <BrandMark logoUrl={runtime?.site.logoUrl} alt={siteName} className="size-12 rounded-2xl" />
            <h1 className="mt-3 text-xl font-extrabold tracking-[0.12em] text-fg">
              <BrandWordmark />
            </h1>
            <p className="mt-1 text-xs text-muted">
              {forgotOpen
                ? "Khôi phục mật khẩu bằng mã OTP gửi qua email."
                : "Đăng nhập để đồng bộ Đang xem & Đã lưu, hoặc vào ngay với tư cách Khách."}
            </p>
          </div>

          {!forgotOpen ? (
            /* Lucian #039 Sliding Pill Tabs */
            <div
              className="u039-tabs mb-5 overflow-hidden"
              role="tablist"
              aria-label="Chọn hình thức truy cập"
            >
              <span ref={pillRef} className="u039-pill" aria-hidden="true" />
              <button
                ref={loginTabRef}
                type="button"
                role="tab"
                aria-selected={tab === "login"}
                onClick={() => switchTab("login")}
                className="u039-tab"
              >
                Đăng nhập
              </button>
              <button
                ref={registerTabRef}
                type="button"
                role="tab"
                aria-selected={tab === "register"}
                onClick={() => switchTab("register")}
                className="u039-tab"
              >
                Đăng ký
              </button>
            </div>
          ) : (
            <div className="mb-4 flex items-center justify-between gap-2 rounded-2xl border border-border/80 bg-canvas/55 px-3.5 py-2.5">
              <div>
                <h2 className="text-sm font-bold text-fg">
                  {forgotStep === "email" ? "Quên mật khẩu" : "Nhập mã OTP & Mật khẩu mới"}
                </h2>
                <p className="text-[11px] text-muted">
                  {forgotStep === "email"
                    ? "Bước 1/2 · Nhận mã xác thực 6 chữ số"
                    : "Bước 2/2 · Xác nhận OTP & đặt mật khẩu"}
                </p>
              </div>
              <button
                type="button"
                onClick={closeForgotPassword}
                className="shrink-0 rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-fg transition hover:bg-surface-hover"
              >
                ← Quay lại
              </button>
            </div>
          )}

          {/* Lucian #403 Floating-Label Form */}
          <form onSubmit={handleSubmit} noValidate>
            {!forgotOpen ? (
              <>
                {tab === "register" && (
                  <div
                    key={`name-${shakeTick}`}
                    className={`u403-f ${focusedField === "name" ? "is-f" : ""} ${
                      focusedField === "name" || name ? "is-up" : ""
                    } ${errorField === "name" ? "is-err is-shake" : ""}`}
                  >
                    <input
                      id="auth-name"
                      className="u403-in"
                      type="text"
                      maxLength={40}
                      autoComplete="name"
                      value={name}
                      onFocus={() => setFocusedField("name")}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) => {
                        setName(e.target.value);
                        if (errorField === "name") setErrorField(null);
                      }}
                    />
                    <label htmlFor="auth-name">Tên hiển thị (tuỳ chọn)</label>
                  </div>
                )}

                {tab === "register" && (
                  <div
                    key={`dob-${shakeTick}`}
                    className={`u403-f is-up ${focusedField === "dob" ? "is-f" : ""} ${
                      errorField === "dob" ? "is-err is-shake" : ""
                    }`}
                  >
                    <input
                      id="auth-dob"
                      className="u403-in"
                      type="date"
                      value={dob}
                      onFocus={() => setFocusedField("dob")}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) => {
                        setDob(e.target.value);
                        if (errorField === "dob") setErrorField(null);
                      }}
                    />
                    <label htmlFor="auth-dob">Ngày sinh (tùy chọn — bắt buộc nếu vào 18+)</label>
                  </div>
                )}

                <div
                  key={`email-${shakeTick}`}
                  className={`u403-f ${focusedField === "email" ? "is-f" : ""} ${
                    focusedField === "email" || email ? "is-up" : ""
                  } ${errorField === "email" ? "is-err is-shake" : ""}`}
                >
                  <input
                    id="auth-email"
                    className="u403-in"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    value={email}
                    onFocus={() => setFocusedField("email")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorField === "email") setErrorField(null);
                    }}
                  />
                  <label htmlFor="auth-email">Email</label>
                </div>

                <div
                  key={`pwd-${shakeTick}`}
                  className={`u403-f u403-pw ${focusedField === "password" ? "is-f" : ""} ${
                    focusedField === "password" || password ? "is-up" : ""
                  } ${errorField === "password" ? "is-err is-shake" : ""}`}
                >
                  <input
                    id="auth-password"
                    className="u403-in"
                    type={showPassword ? "text" : "password"}
                    autoComplete={tab === "login" ? "current-password" : "new-password"}
                    value={password}
                    onFocus={() => setFocusedField("password")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorField === "password") setErrorField(null);
                    }}
                  />
                  <label htmlFor="auth-password">Mật khẩu</label>
                  <EyeToggleButton
                    shown={showPassword}
                    showLabel="Hiện mật khẩu"
                    hideLabel="Ẩn mật khẩu"
                    onToggle={() => setShowPassword((prev) => !prev)}
                  />
                </div>

                {tab === "register" && (
                  <div
                    key={`confirm-pwd-${shakeTick}`}
                    className={`u403-f u403-pw ${focusedField === "confirmPassword" ? "is-f" : ""} ${
                      focusedField === "confirmPassword" || confirmPassword ? "is-up" : ""
                    } ${errorField === "confirmPassword" ? "is-err is-shake" : ""}`}
                  >
                    <input
                      id="auth-confirm-password"
                      className="u403-in"
                      type={showConfirmPassword ? "text" : "password"}
                      autoComplete="new-password"
                      value={confirmPassword}
                      onFocus={() => setFocusedField("confirmPassword")}
                      onBlur={() => setFocusedField(null)}
                      onChange={(e) => {
                        setConfirmPassword(e.target.value);
                        if (errorField === "confirmPassword") setErrorField(null);
                      }}
                    />
                    <label htmlFor="auth-confirm-password">Nhập lại mật khẩu</label>
                    <EyeToggleButton
                      shown={showConfirmPassword}
                      showLabel="Hiện mật khẩu nhập lại"
                      hideLabel="Ẩn mật khẩu nhập lại"
                      onToggle={() => setShowConfirmPassword((prev) => !prev)}
                    />
                  </div>
                )}

                {tab === "login" && forgotPasswordAllowed && (
                  <div className="mt-2 flex justify-end">
                    <button
                      type="button"
                      onClick={openForgotPassword}
                      className="text-xs font-semibold text-brand transition hover:underline"
                    >
                      Quên mật khẩu?
                    </button>
                  </div>
                )}
              </>
            ) : forgotStep === "email" ? (
              <>
                {liveAuthConfig.forgotPasswordSmtpReady === false && (
                  <p className="mb-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] leading-relaxed text-amber-300">
                    Máy chủ email tự động hiện chưa sẵn sàng. Nếu không nhận được OTP, vui lòng liên hệ Hỗ trợ hoặc Quản trị viên.
                  </p>
                )}
                <div
                  key={`forgot-email-${shakeTick}`}
                  className={`u403-f ${focusedField === "email" ? "is-f" : ""} ${
                    focusedField === "email" || email ? "is-up" : ""
                  } ${errorField === "email" ? "is-err is-shake" : ""}`}
                >
                  <input
                    id="auth-forgot-email"
                    className="u403-in"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    value={email}
                    onFocus={() => setFocusedField("email")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorField === "email") setErrorField(null);
                    }}
                  />
                  <label htmlFor="auth-forgot-email">Email tài khoản</label>
                </div>
              </>
            ) : (
              <>
                <div
                  key={`reset-email-${shakeTick}`}
                  className={`u403-f ${focusedField === "email" ? "is-f" : ""} ${
                    focusedField === "email" || email ? "is-up" : ""
                  } ${errorField === "email" ? "is-err is-shake" : ""}`}
                >
                  <input
                    id="auth-reset-email"
                    className="u403-in"
                    type="email"
                    autoComplete="email"
                    spellCheck={false}
                    value={email}
                    onFocus={() => setFocusedField("email")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorField === "email") setErrorField(null);
                    }}
                  />
                  <label htmlFor="auth-reset-email">Email</label>
                </div>

                <div
                  key={`otp-${shakeTick}`}
                  className={`u403-f ${focusedField === "otp" ? "is-f" : ""} ${
                    focusedField === "otp" || otpCode ? "is-up" : ""
                  } ${errorField === "otp" ? "is-err is-shake" : ""}`}
                >
                  <input
                    id="auth-otp"
                    className="u403-in tracking-[0.2em]"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    autoComplete="one-time-code"
                    value={otpCode}
                    onFocus={() => setFocusedField("otp")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => {
                      setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6));
                      if (errorField === "otp") setErrorField(null);
                    }}
                  />
                  <label htmlFor="auth-otp">Mã OTP (6 chữ số)</label>
                </div>

                <div
                  key={`new-pwd-${shakeTick}`}
                  className={`u403-f u403-pw ${focusedField === "newPassword" ? "is-f" : ""} ${
                    focusedField === "newPassword" || newPassword ? "is-up" : ""
                  } ${errorField === "newPassword" ? "is-err is-shake" : ""}`}
                >
                  <input
                    id="auth-new-password"
                    className="u403-in"
                    type={showNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={newPassword}
                    onFocus={() => setFocusedField("newPassword")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      if (errorField === "newPassword") setErrorField(null);
                    }}
                  />
                  <label htmlFor="auth-new-password">Mật khẩu mới</label>
                  <EyeToggleButton
                    shown={showNewPassword}
                    showLabel="Hiện mật khẩu mới"
                    hideLabel="Ẩn mật khẩu mới"
                    onToggle={() => setShowNewPassword((prev) => !prev)}
                  />
                </div>

                <div
                  key={`confirm-new-pwd-${shakeTick}`}
                  className={`u403-f u403-pw ${focusedField === "confirmNewPassword" ? "is-f" : ""} ${
                    focusedField === "confirmNewPassword" || confirmNewPassword ? "is-up" : ""
                  } ${errorField === "confirmNewPassword" ? "is-err is-shake" : ""}`}
                >
                  <input
                    id="auth-confirm-new-password"
                    className="u403-in"
                    type={showConfirmNewPassword ? "text" : "password"}
                    autoComplete="new-password"
                    value={confirmNewPassword}
                    onFocus={() => setFocusedField("confirmNewPassword")}
                    onBlur={() => setFocusedField(null)}
                    onChange={(e) => {
                      setConfirmNewPassword(e.target.value);
                      if (errorField === "confirmNewPassword") setErrorField(null);
                    }}
                  />
                  <label htmlFor="auth-confirm-new-password">Nhập lại mật khẩu mới</label>
                  <EyeToggleButton
                    shown={showConfirmNewPassword}
                    showLabel="Hiện mật khẩu mới nhập lại"
                    hideLabel="Ẩn mật khẩu mới nhập lại"
                    onToggle={() => setShowConfirmNewPassword((prev) => !prev)}
                  />
                </div>

                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    disabled={status !== "idle"}
                    onClick={() => {
                      setForgotStep("email");
                      setErrorField(null);
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="text-xs font-semibold text-brand transition hover:underline disabled:opacity-50"
                  >
                    Gửi lại mã OTP
                  </button>
                </div>
              </>
            )}

            {turnstileActive && (
              <div
                className={
                  forgotOpen && forgotStep === "otp"
                    ? "hidden"
                    : "mt-3.5 flex flex-col items-center"
                }
              >
                <div
                  ref={turnstileBoxRef}
                  className="flex min-h-[65px] w-full items-center justify-center overflow-hidden rounded-xl border border-border/70 bg-canvas/45 px-2 py-1"
                  aria-label="Xác minh bảo mật Cloudflare Turnstile"
                />
                {!turnstileWidgetReady && !turnstileError && (
                  <p className="mt-1 text-[11px] text-muted">Đang tải xác minh Cloudflare…</p>
                )}
                {turnstileError && (
                  <p className="mt-1.5 text-center text-[11px] text-amber-300">{turnstileError}</p>
                )}
              </div>
            )}

            {infoMsg && (
              <p
                role="status"
                className="mt-2.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-300"
              >
                {infoMsg}
              </p>
            )}

            {errorMsg && (
              <p role="alert" className="mt-2.5 px-1 text-xs font-medium text-red-400">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={status !== "idle"}
              className={`u403-go disabled:opacity-55 ${
                status === "busy" ? "is-busy" : status === "ok" ? "is-ok" : ""
              }`}
            >
              <span>{submitLabel}</span>
              <i aria-hidden="true" />
              <svg viewBox="0 0 22 22" aria-hidden="true">
                <path d="M5.5 11.5l4 4L17 7.5" />
              </svg>
            </button>
          </form>

          {!forgotOpen && (
            <>
              {/* Phan tach & Google / Khach */}
              <div className="my-5 flex items-center gap-3 text-[11px] uppercase tracking-widest text-muted">
                <span className="h-px flex-1 bg-border" />
                <span>Hoặc</span>
                <span className="h-px flex-1 bg-border" />
              </div>

              {googleActive ? (
                <div className="mb-3 flex flex-col items-center">
                  <div
                    ref={googleBtnRef}
                    className={`flex min-h-[42px] w-full justify-center ${
                      turnstileActive && !turnstileToken ? "pointer-events-none opacity-55" : ""
                    }`}
                  />
                  {turnstileActive && !turnstileToken && (
                    <p className="mt-1.5 text-center text-[11px] text-amber-300/90">
                      Vui lòng hoàn thành xác minh bảo mật phía trên để dùng Google.
                    </p>
                  )}
                </div>
              ) : (
                <div className="mb-3">
                  <button
                    type="button"
                    disabled={status !== "idle"}
                    onClick={() => {
                      if (turnstileActive && !turnstileToken) {
                        triggerError(
                          "form",
                          "Vui lòng xác minh Cloudflare CAPTCHA trước khi tiếp tục.",
                        );
                        return;
                      }
                      triggerError(
                        "form",
                        "Đăng nhập Google chưa có Google Client ID. Vào Admin → Tổng quan → Google Client ID để dán mã và kích hoạt.",
                      );
                    }}
                    className="flex h-11 w-full items-center justify-center gap-2.5 rounded-2xl border border-border bg-canvas/75 px-4 text-sm font-semibold text-fg transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-55"
                  >
                    <svg viewBox="0 0 24 24" className="size-4.5 shrink-0" aria-hidden="true">
                      <path
                        fill="#EA4335"
                        d="M12 10.2v3.9h5.4c-.2 1.2-1.4 3.6-5.4 3.6-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6H12z"
                      />
                      <path
                        fill="#34A853"
                        d="M3.4 7.3l3.2 2.3C7.4 7.7 9.5 6.3 12 6.3c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.2 14.6 2.3 12 2.3c-3.8 0-7.1 2.2-8.6 5z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M12 21.7c2.6 0 4.8-.9 6.4-2.4l-3-2.4c-.8.6-1.9 1-3.4 1-2.6 0-4.8-1.7-5.6-4.1l-3.2 2.5c1.5 3.2 4.8 5.4 8.8 5.4z"
                      />
                      <path
                        fill="#4285F4"
                        d="M21.3 12.2c0-.7-.1-1.3-.2-2H12v3.9h5.4c-.3 1.4-1.1 2.4-2.1 3.1l3 2.4c1.8-1.7 3-4.2 3-7.4z"
                      />
                    </svg>
                    <span>Tiếp tục với Google</span>
                  </button>
                  {turnstileActive && !turnstileToken && (
                    <p className="mt-1.5 text-center text-[11px] text-amber-300/90">
                      Vui lòng hoàn thành xác minh bảo mật phía trên để dùng Google.
                    </p>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={status !== "idle"}
                onClick={() => void handleGuest()}
                className="flex h-12 w-full items-center justify-center gap-2.5 rounded-2xl border border-brand/45 bg-brand/12 px-4 text-sm font-bold text-brand transition hover:bg-brand/20 disabled:opacity-55"
              >
                <ThinUserIcon width={18} height={18} />
                {status === "guest" ? "Đang vào chế độ Khách..." : "Tiếp tục với tư cách Khách"}
              </button>
              <a
                href="/tv"
                className="mt-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-border bg-canvas/75 px-4 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-surface-hover"
              >
                <span>Đăng nhập Smart TV bằng mã QR</span>
              </a>
              <p className="mt-2 text-center text-[11px] text-muted">
                Không cần mật khẩu · Dữ liệu Đang xem / Đã lưu giữ riêng trên trình duyệt này.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
