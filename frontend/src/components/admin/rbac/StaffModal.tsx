"use client";

import { useEffect, useState, type FormEvent } from "react";

import { CloseIcon } from "@/components/ui/icons";

import { AdminApiError, saveStaffAccount } from "../shared/admin-api";
import { roleDisplayLabel, type StaffAccountView } from "../shared/admin-types";

interface StaffModalProps {
  open: boolean;
  editing: StaffAccountView | null;
  roles: string[];
  onClose: () => void;
  onSaved: (staff: StaffAccountView) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function StaffModal({
  open,
  editing,
  roles,
  onClose,
  onSaved,
  onNotify,
}: StaffModalProps) {
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [role, setRole] = useState("uploader");
  const [password, setPassword] = useState("");
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      if (editing) {
        setUsername(editing.username);
        setDisplayName(editing.displayName);
        setRole(editing.role);
        setPassword("");
        setEnabled(editing.enabled);
      } else {
        setUsername("");
        setDisplayName("");
        setRole(roles[roles.length - 1] ?? "uploader");
        setPassword("");
        setEnabled(true);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [editing, open, roles]);

  if (!open) return null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (!editing && password.trim().length < 6) {
      onNotify("err", "Tài khoản nhân sự mới cần mật khẩu tối thiểu 6 ký tự.");
      return;
    }

    setBusy(true);
    try {
      const saved = await saveStaffAccount({
        id: editing?.id,
        username: username.trim(),
        displayName: displayName.trim() || username.trim(),
        role,
        password: password.trim() ? password.trim() : undefined,
        enabled,
      });
      onNotify(
        "ok",
        editing ? `Đã cập nhật nhân sự ${saved.username}.` : `Đã tạo nhân sự ${saved.username}.`,
      );
      onSaved(saved);
      onClose();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không lưu được tài khoản nhân sự.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        onClick={onClose}
        className="fixed inset-0 bg-black/70 backdrop-blur-xs"
        aria-hidden="true"
      />
      <form
        onSubmit={handleSubmit}
        className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-border bg-surface p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-fg">
              {editing ? `Chỉnh sửa nhân sự: ${editing.username}` : "Thêm tài khoản nhân sự"}
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Mật khẩu băm PBKDF2 65.536 vòng; quyền kế thừa theo vai trò được chọn.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="grid size-8 place-items-center rounded-full bg-chip text-fg hover:bg-chip-hover"
          >
            <CloseIcon width={16} height={16} />
          </button>
        </div>

        <label className="block">
          <span className="text-xs font-medium text-muted">Tên đăng nhập (a-z, 0-9, _)</span>
          <input
            required
            disabled={Boolean(editing)}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="vd: mod_nam"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-fg outline-none focus:border-brand/60 disabled:opacity-60"
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-muted">Tên hiển thị</span>
          <input
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder="Nguyễn Văn A"
            maxLength={40}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-fg outline-none focus:border-brand/60"
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium text-muted">Vai trò RBAC</span>
          <select
            value={role}
            onChange={(e) => setRole(e.target.value)}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-fg outline-none focus:border-brand/60"
          >
            {roles.map((r) => (
              <option key={r} value={r}>
                {roleDisplayLabel(r)} ({r})
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-xs font-medium text-muted">
            {editing ? "Đặt lại mật khẩu mới (để trống nếu giữ nguyên)" : "Mật khẩu (>= 6 ký tự)"}
          </span>
          <input
            type="password"
            required={!editing}
            minLength={editing ? undefined : 6}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={editing ? "••••••••" : "Tối thiểu 6 ký tự"}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-fg outline-none focus:border-brand/60"
          />
        </label>

        <label className="flex items-center gap-2 text-xs font-medium text-fg">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
          />
          Kích hoạt tài khoản này
        </label>

        <div className="flex justify-end gap-2 border-t border-border pt-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-border bg-chip px-4 py-2 text-xs font-semibold text-fg hover:bg-chip-hover"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-45"
          >
            {busy ? "Đang lưu…" : editing ? "Lưu thay đổi" : "Tạo nhân sự"}
          </button>
        </div>
      </form>
    </div>
  );
}
