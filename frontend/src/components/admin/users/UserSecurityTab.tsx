"use client";

import { useEffect, useState, type FormEvent } from "react";

import { relativeTime } from "@/lib/format";

import {
  ackAdminUserIpAlert,
  addIpBan,
  AdminApiError,
  clearAdminUserVoiceBan,
  deleteAdminUser,
  forceLogoutAdminUser,
  resetAdminUserPassword,
  updateAdminUserVoiceBan,
} from "../shared/admin-api";
import type { AdminUserSummary, IpHistoryEntry } from "../shared/admin-types";

interface UserSecurityTabProps {
  shortId: string;
  userSummary: AdminUserSummary;
  ipHistory: IpHistoryEntry[];
  canEdit: boolean;
  canCreate: boolean;
  onReload: () => Promise<void>;
  onUpdated: () => void;
  onDeleted?: () => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function UserSecurityTab({
  shortId,
  userSummary,
  ipHistory,
  canEdit,
  canCreate,
  onReload,
  onUpdated,
  onDeleted,
  onNotify,
}: UserSecurityTabProps) {
  const [newPassword, setNewPassword] = useState("");
  const [voiceBanMinutes, setVoiceBanMinutes] = useState("60");
  const [voiceBanReasonInput, setVoiceBanReasonInput] = useState(userSummary.voiceBanReason ?? "");
  const [clockNowMs, setClockNowMs] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!userSummary.voiceBanExpiresAt) return;
    const timer = window.setInterval(() => setClockNowMs(Date.now()), 5000);
    return () => window.clearInterval(timer);
  }, [userSummary.voiceBanExpiresAt]);

  const hasActiveVoiceBan = Boolean(
    userSummary.voiceBanExpiresAt &&
      Number.isFinite(Date.parse(userSummary.voiceBanExpiresAt)) &&
      Date.parse(userSummary.voiceBanExpiresAt) > clockNowMs,
  );

  async function handleVoiceBan(minutes: number) {
    if (!canEdit || busy) return;
    const validMinutes = Math.max(1, Math.min(43_200, Math.round(minutes)));
    setBusy(true);
    try {
      await updateAdminUserVoiceBan(shortId, {
        durationMinutes: validMinutes,
        reason: voiceBanReasonInput.trim() || undefined,
      });
      await onReload();
      onNotify("ok", `Đã khoá mic ${shortId} trong ${validMinutes} phút.`);
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không khoá được mic.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClearVoiceBan() {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      await clearAdminUserVoiceBan(shortId);
      setVoiceBanReasonInput("");
      await onReload();
      onNotify("ok", `Đã gỡ lệnh khoá mic của ${shortId}.`);
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không mở lại được mic.");
    } finally {
      setBusy(false);
    }
  }

  async function handleForceLogout() {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      await forceLogoutAdminUser(shortId);
      await onReload();
      onNotify("ok", `Đã thu hồi mọi phiên đăng nhập cũ của ${shortId}.`);
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không thu hồi được phiên.");
    } finally {
      setBusy(false);
    }
  }

  async function handleResetPassword(event: FormEvent) {
    event.preventDefault();
    if (!canEdit || busy) return;
    if (newPassword.trim().length < 6) {
      onNotify("err", "Mật khẩu mới tối thiểu 6 ký tự.");
      return;
    }
    setBusy(true);
    try {
      await resetAdminUserPassword(shortId, newPassword.trim());
      setNewPassword("");
      await onReload();
      onNotify("ok", `Đã đặt lại mật khẩu và đăng xuất mọi phiên của ${shortId}.`);
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không đặt lại được mật khẩu.");
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickIpBan(ip: string) {
    if (!canCreate || !ip) return;
    try {
      await addIpBan({ target: ip, reason: `Khoá từ hồ sơ ${shortId}` });
      onNotify("ok", `Đã thêm IP ${ip} vào danh sách chặn.`);
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không chặn được IP.");
    }
  }

  async function handleAckIpAlert() {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      await ackAdminUserIpAlert(shortId);
      await onReload();
      onNotify("ok", `Đã xác nhận cảnh báo đổi IP cho ${shortId}.`);
      onUpdated();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không xác nhận được cảnh báo IP.");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteUser() {
    if (!canEdit || busy) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Xoá vĩnh viễn tài khoản ${shortId} (${userSummary.email || userSummary.name})?`)
    ) {
      return;
    }
    setBusy(true);
    try {
      await deleteAdminUser(shortId);
      onNotify("ok", `Đã xoá tài khoản ${shortId}.`);
      onUpdated();
      onDeleted?.();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được tài khoản.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-5 text-xs">
      {userSummary.pendingIpAlert && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/45 bg-amber-500/15 px-4 py-3 text-amber-200">
          <div>
            <p className="font-bold">Cảnh báo đổi IP đăng nhập (chỉ hiện trong Admin)</p>
            <p className="mt-0.5 text-[11px]">
              {userSummary.pendingIpAlert.previousIp || "?"} → {userSummary.pendingIpAlert.currentIp || "?"}
              {userSummary.pendingIpAlert.currentGeo ? ` (${userSummary.pendingIpAlert.currentGeo})` : ""}
              {userSummary.pendingIpAlert.currentDevice ? ` · ${userSummary.pendingIpAlert.currentDevice}` : ""}
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAckIpAlert()}
              className="rounded-full border border-amber-400/50 bg-amber-400/20 px-3 py-1 text-[11px] font-bold hover:bg-amber-400/35 disabled:opacity-45"
            >
              Đã xem
            </button>
          )}
        </div>
      )}
      <div className="grid gap-3 rounded-xl border border-border bg-canvas/60 p-4 sm:grid-cols-2">
        <div>
          <p className="text-muted">IP / Vị trí hiện tại</p>
          <p className="mt-1 font-mono font-semibold text-fg">
            {userSummary.currentIp || "Chưa ghi nhận"} · {userSummary.currentGeo || "—"}
          </p>
        </div>
        <div>
          <p className="text-muted">Thiết bị / Điện thoại gần nhất</p>
          <p className="mt-1 font-semibold text-fg">{userSummary.currentDevice || "Không rõ"}</p>
        </div>
        <div>
          <p className="text-muted">Phương thức đăng nhập</p>
          <p className="mt-1 font-semibold text-fg">
            {userSummary.authProvider === "google" ? "Google OAuth" : "Email + Mật khẩu"}
          </p>
        </div>
        <div>
          <p className="text-muted">Trạng thái mật khẩu</p>
          <p className="mt-1 font-semibold text-fg">
            {userSummary.hasPassword
              ? "Đã đặt (băm PBKDF2 một chiều — không xem bản rõ)"
              : "Chưa đặt mật khẩu (tài khoản Google)"}
          </p>
        </div>
      </div>

      {canEdit && (
        <div className="grid gap-4 rounded-xl border border-border bg-canvas/60 p-4 sm:grid-cols-2">
          <div className="space-y-2">
            <h4 className="font-bold text-fg">Thu hồi phiên đăng nhập</h4>
            <p className="text-muted">Buộc tài khoản đăng nhập lại trên mọi thiết bị ngay lập tức.</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleForceLogout()}
                className="rounded-full border border-red-500/40 bg-red-500/15 px-4 py-2 font-semibold text-red-300 hover:bg-red-500/25 disabled:opacity-45"
              >
                Force Logout ngay
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleDeleteUser()}
                className="rounded-full border border-red-600/60 bg-red-600/80 px-4 py-2 font-bold text-white hover:bg-red-600 disabled:opacity-45"
              >
                Xoá tài khoản
              </button>
            </div>
          </div>

          <form onSubmit={handleResetPassword} className="space-y-2">
            <h4 className="font-bold text-fg">Đặt lại mật khẩu</h4>
            <input
              type="password"
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mật khẩu mới (>= 6 ký tự)"
              className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
            <button
              type="submit"
              disabled={busy || newPassword.trim().length < 6}
              className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg disabled:opacity-45"
            >
              Cập nhật mật khẩu
            </button>
          </form>

          <div className="space-y-2.5 border-t border-border pt-4 sm:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-bold text-fg">Khoá Micro (Voice chat xem chung)</h4>
                <p className="text-muted">
                  Chặn tài khoản bật micro trong tất cả phòng xem chung theo thời hạn (không ảnh hưởng quyền chat).
                </p>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                  hasActiveVoiceBan
                    ? "border border-rose-500/45 bg-rose-500/15 text-rose-300"
                    : "border border-border bg-chip text-muted"
                }`}
              >
                {hasActiveVoiceBan
                  ? `Đang khoá (${relativeTime(userSummary.voiceBanExpiresAt!) ?? userSummary.voiceBanExpiresAt})`
                  : "Không bị khoá mic"}
              </span>
            </div>

            {hasActiveVoiceBan && userSummary.voiceBanReason && (
              <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-200">
                Lý do hiện tại: {userSummary.voiceBanReason}
              </p>
            )}

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                value={voiceBanReasonInput}
                onChange={(e) => setVoiceBanReasonInput(e.target.value)}
                maxLength={200}
                placeholder="Lý do khoá mic (tuỳ chọn)..."
                className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
              />
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={43200}
                  value={voiceBanMinutes}
                  onChange={(e) => setVoiceBanMinutes(e.target.value)}
                  className="w-24 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                />
                <span className="text-muted">phút</span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleVoiceBan(Number(voiceBanMinutes) || 60)}
                  className="rounded-full border border-rose-500/50 bg-rose-500/20 px-4 py-2 font-semibold text-rose-200 hover:bg-rose-500/35 disabled:opacity-45"
                >
                  Khoá mic
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: "15 phút", mins: 15 },
                { label: "1 giờ", mins: 60 },
                { label: "24 giờ", mins: 1440 },
                { label: "7 ngày", mins: 10080 },
              ].map((preset) => (
                <button
                  key={preset.mins}
                  type="button"
                  disabled={busy}
                  onClick={() => void handleVoiceBan(preset.mins)}
                  className="rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-medium text-fg hover:border-rose-500/40 hover:text-rose-200 disabled:opacity-45"
                >
                  {preset.label}
                </button>
              ))}
              {hasActiveVoiceBan && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleClearVoiceBan()}
                  className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-45"
                >
                  Gỡ khoá mic ngay
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      <section className="space-y-2">
        <h4 className="font-bold text-fg">Lịch sử IP & Thiết bị ({ipHistory.length})</h4>
        {ipHistory.length === 0 ? (
          <p className="rounded-xl bg-canvas/60 p-3 text-muted">Chưa có lịch sử kết nối.</p>
        ) : (
          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-canvas/60">
            {ipHistory.map((entry, idx) => (
              <div key={`${entry.ip}-${idx}`} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-mono font-semibold text-fg">
                    {entry.ip} <span className="font-sans text-muted">· {entry.geo}</span>
                  </p>
                  <p className="text-[11px] text-muted">
                    {entry.device} · {entry.os} · {entry.browser}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-muted" suppressHydrationWarning>
                    {relativeTime(entry.seenAt)}
                  </span>
                  {canCreate && entry.ip && (
                    <button
                      type="button"
                      onClick={() => void handleQuickIpBan(entry.ip)}
                      className="rounded-full border border-red-500/35 bg-red-500/10 px-2.5 py-1 text-[10px] font-semibold text-red-300 hover:bg-red-500/20"
                    >
                      Chặn IP
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
