/* Lucian UX/UI Prompt #039, #228 & #403 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/ */
"use client";

import Link from "next/link";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";

import { useShell } from "@/components/layout/ShellContext";
import { FilmReelIcon, MoonIcon, SunIcon } from "@/components/ui/icons";
import { ADMIN_PAGE_PATH } from "@/lib/admin-auth";

import { AdminApiError, postAdminAuth } from "./admin-api";
import type { AdminAuthState } from "./admin-types";
import { ExternalLinkIcon, ShieldIcon } from "./AdminIcons";

type LoginMode = "token" | "staff";

interface AdminAuthGateProps {
  auth: AdminAuthState;
  onAuthenticated: () => Promise<void>;
}

export function AdminAuthGate({ auth, onAuthenticated }: AdminAuthGateProps) {
  const { theme, toggleTheme } = useShell();
  const [mode, setMode] = useState<LoginMode>(() =>
    !auth.needsSetup && auth.tokenConfigured && auth.hasStaffAccounts === false ? "token" : "staff",
  );
  const [token, setToken] = useState("");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("Quản trị viên");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [focused, setFocused] = useState<string | null>(null);
  const [errorField, setErrorField] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const pillRef = useRef<HTMLSpanElement>(null);
  const tokenTabRef = useRef<HTMLButtonElement>(null);
  const staffTabRef = useRef<HTMLButtonElement>(null);

  const showTokenTab = !auth.needsSetup && auth.tokenConfigured;
  const effectiveMode: LoginMode = auth.needsSetup || !auth.tokenConfigured ? "staff" : mode;

  useLayoutEffect(() => {
    if (!showTokenTab) return;
    const sync = () => {
      const btn = effectiveMode === "token" ? tokenTabRef.current : staffTabRef.current;
      const pill = pillRef.current;
      if (!btn || !pill) return;
      pill.style.setProperty("--x", `${btn.offsetLeft}px`);
      pill.style.setProperty("--w", `${btn.offsetWidth}px`);
    };
    sync();
    window.addEventListener("resize", sync);
    return () => window.removeEventListener("resize", sync);
  }, [showTokenTab, effectiveMode]);

  const switchMode = useCallback(
    (next: LoginMode) => {
      if (busy) return;
      setMode(next);
      setShowPassword(false);
      setErrorField(null);
      setErrorMsg(null);
    },
    [busy],
  );

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (busy) return;

      setErrorField(null);
      setErrorMsg(null);

      if (auth.needsSetup) {
        if (username.trim().length < 3) {
          setErrorField("username");
          setErrorMsg("Tên đăng nhập tối thiểu 3 ký tự (a-z, 0-9, _).");
          return;
        }
        if (password.trim().length < 8) {
          setErrorField("password");
          setErrorMsg("Mật khẩu khởi tạo Super Admin tối thiểu 8 ký tự.");
          return;
        }
      } else if (effectiveMode === "token") {
        if (!token.trim()) {
          setErrorField("token");
          setErrorMsg("Vui lòng nhập RAPPHIM_ADMIN_TOKEN.");
          return;
        }
      } else if (!username.trim() || !password.trim()) {
        setErrorField(!username.trim() ? "username" : "password");
        setErrorMsg("Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.");
        return;
      }

      setBusy(true);
      try {
        if (auth.needsSetup) {
          await postAdminAuth({
            action: "setup",
            username: username.trim(),
            displayName: displayName.trim() || username.trim(),
            password: password.trim(),
          });
        } else if (effectiveMode === "token") {
          await postAdminAuth({ action: "login", token: token.trim() });
        } else {
          await postAdminAuth({
            action: "login",
            username: username.trim(),
            password: password.trim(),
          });
        }
        setToken("");
        setPassword("");
        await onAuthenticated();
      } catch (err) {
        const message =
          err instanceof AdminApiError
            ? err.message
            : "Không kết nối được tới máy chủ xác thực quản trị.";
        setErrorField(effectiveMode === "token" && !auth.needsSetup ? "token" : "password");
        setErrorMsg(message);
      } finally {
        setBusy(false);
      }
    },
    [auth.needsSetup, busy, displayName, effectiveMode, onAuthenticated, password, token, username],
  );

  return (
    <div className="relative flex min-h-screen w-full items-center justify-center overflow-hidden bg-canvas px-4 py-12 text-fg">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-1/2 h-[440px] w-[540px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-25 blur-3xl"
        style={{ background: "radial-gradient(circle, var(--brand) 0%, transparent 70%)" }}
      />

      <div className="fixed right-4 top-4 z-20 flex items-center gap-2">
        <Link
          href="/"
          className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface/85 px-3 text-xs font-medium text-fg backdrop-blur-md transition hover:bg-surface-hover"
        >
          <ExternalLinkIcon width={14} height={14} />
          <span>Trang chủ</span>
        </Link>
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Đổi giao diện sáng/tối"
          className="inline-flex h-9 items-center gap-2 rounded-full border border-border bg-surface/85 px-3 text-xs font-medium text-fg backdrop-blur-md transition hover:bg-surface-hover"
        >
          <span className="icon-when-dark">
            <SunIcon width={15} height={15} />
          </span>
          <span className="icon-when-light">
            <MoonIcon width={15} height={15} />
          </span>
          <span className="hidden sm:inline">{theme === "dark" ? "Chế độ sáng" : "Chế độ tối"}</span>
        </button>
      </div>

      <div className="u228-admin-card motion-pop-in relative z-10 w-full max-w-[430px]">
        <div className="u228-admin-inner p-6 sm:p-8">
          <div className="mb-6 flex flex-col items-center text-center">
            <span className="grid size-12 place-items-center rounded-2xl bg-brand text-brand-fg shadow-lg shadow-brand/25">
              {auth.needsSetup ? <ShieldIcon width={22} height={22} /> : <FilmReelIcon width={24} height={24} />}
            </span>
            <p className="mt-3 text-[11px] font-bold uppercase tracking-[0.22em] text-brand">
              VuaPhim Admin
            </p>
            <h1 className="mt-1 text-xl font-bold text-fg">
              {auth.needsSetup ? "Khởi tạo Super Admin đầu tiên" : "Đăng nhập Hệ thống Quản trị"}
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              {auth.needsSetup
                ? "Chưa phát hiện khoá môi trường hay nhân sự. Tạo tài khoản Super Admin để mở khoá toàn bộ trung tâm điều hành."
                : !auth.tokenConfigured
                  ? "Đăng nhập bằng Tên đăng nhập và Mật khẩu tài khoản quản trị."
                  : auth.hasStaffAccounts === false
                    ? "Máy chủ mới chưa có tài khoản nhân sự — hãy đăng nhập bằng tab Khoá quản trị (Token) hoặc cấu hình ADMIN_USERNAME / ADMIN_PASSWORD trong .env."
                    : "Bảo vệ bởi phiên HttpOnly ký HMAC, giới hạn đăng nhập sai và ma trận phân quyền RBAC."}
            </p>
          </div>

          {showTokenTab && (
            <div className="u039-admin-tabs mb-5" role="tablist" aria-label="Phương thức xác thực quản trị">
              <span ref={pillRef} className="u039-admin-pill" aria-hidden="true" />
              <button
                ref={staffTabRef}
                type="button"
                role="tab"
                aria-selected={effectiveMode === "staff"}
                onClick={() => switchMode("staff")}
                className="u039-admin-tab"
              >
                Tài khoản nhân sự
              </button>
              <button
                ref={tokenTabRef}
                type="button"
                role="tab"
                aria-selected={effectiveMode === "token"}
                onClick={() => switchMode("token")}
                className="u039-admin-tab"
              >
                Khoá quản trị (Token)
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3" noValidate>
            {effectiveMode === "token" && showTokenTab ? (
              <div
                className={`u403-admin-field ${focused === "token" ? "is-focused" : ""} ${
                  focused === "token" || token ? "is-up" : ""
                } ${errorField === "token" ? "is-error" : ""}`}
              >
                <input
                  id="admin-master-token"
                  type={showPassword ? "text" : "password"}
                  autoComplete="off"
                  value={token}
                  onFocus={() => setFocused("token")}
                  onBlur={() => setFocused(null)}
                  onChange={(e) => {
                    setToken(e.target.value);
                    if (errorField === "token") setErrorField(null);
                  }}
                  className="pr-14!"
                />
                <label htmlFor="admin-master-token">RAPPHIM_ADMIN_TOKEN</label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Ẩn khoá" : "Hiện khoá"}
                  className="absolute right-2.5 top-2.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-muted transition hover:bg-surface-hover hover:text-fg"
                >
                  {showPassword ? "Ẩn" : "Hiện"}
                </button>
              </div>
            ) : (
              <>
                <div
                  className={`u403-admin-field ${focused === "username" ? "is-focused" : ""} ${
                    focused === "username" || username ? "is-up" : ""
                  } ${errorField === "username" ? "is-error" : ""}`}
                >
                  <input
                    id="admin-staff-username"
                    type="text"
                    autoComplete="username"
                    value={username}
                    onFocus={() => setFocused("username")}
                    onBlur={() => setFocused(null)}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      if (errorField === "username") setErrorField(null);
                    }}
                  />
                  <label htmlFor="admin-staff-username">Tên đăng nhập nhân sự</label>
                </div>

                {auth.needsSetup && (
                  <div
                    className={`u403-admin-field ${focused === "displayName" ? "is-focused" : ""} ${
                      focused === "displayName" || displayName ? "is-up" : ""
                    }`}
                  >
                    <input
                      id="admin-staff-display"
                      type="text"
                      maxLength={40}
                      value={displayName}
                      onFocus={() => setFocused("displayName")}
                      onBlur={() => setFocused(null)}
                      onChange={(e) => setDisplayName(e.target.value)}
                    />
                    <label htmlFor="admin-staff-display">Tên hiển thị</label>
                  </div>
                )}

                <div
                  className={`u403-admin-field ${focused === "password" ? "is-focused" : ""} ${
                    focused === "password" || password ? "is-up" : ""
                  } ${errorField === "password" ? "is-error" : ""}`}
                >
                  <input
                    id="admin-staff-password"
                    type={showPassword ? "text" : "password"}
                    autoComplete={auth.needsSetup ? "new-password" : "current-password"}
                    value={password}
                    onFocus={() => setFocused("password")}
                    onBlur={() => setFocused(null)}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorField === "password") setErrorField(null);
                    }}
                    className="pr-14!"
                  />
                  <label htmlFor="admin-staff-password">
                    {auth.needsSetup ? "Mật khẩu (tối thiểu 8 ký tự)" : "Mật khẩu"}
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
                    className="absolute right-2.5 top-2.5 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-muted transition hover:bg-surface-hover hover:text-fg"
                  >
                    {showPassword ? "Ẩn" : "Hiện"}
                  </button>
                </div>
              </>
            )}

            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs font-medium text-red-400"
              >
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={busy}
              className="mt-2 h-12 w-full rounded-2xl bg-brand px-4 text-sm font-bold text-brand-fg shadow-lg shadow-brand/20 transition hover:brightness-110 disabled:opacity-50"
            >
              {busy
                ? "Đang xác thực…"
                : auth.needsSetup
                  ? "Khởi tạo & Vào bảng điều khiển"
                  : "Đăng nhập quản trị"}
            </button>
          </form>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4 text-[11px] text-muted">
            <span>
              Slug quản trị:{" "}
              {auth.adminSlug && auth.adminSlug !== "admin" ? `/${auth.adminSlug}` : ADMIN_PAGE_PATH}
            </span>
            <span>Phiên tối đa: {auth.sessionTtlHours ?? 12} giờ</span>
          </div>
        </div>
      </div>
    </div>
  );
}
