"use client";

import { useCallback, useState, type FormEvent } from "react";

import { AdminApiError } from "../shared/admin-api";
import { MailAlertIcon } from "../shared/AdminIcons";
import { saveSmtpConfig, testSmtpConfig } from "../shared/ops-monetization-api";
import type { SmtpConfigView } from "../shared/ops-monetization-types";

interface SmtpAlertCardProps {
  canEdit: boolean;
  initial: SmtpConfigView;
  onSaved: (next: SmtpConfigView) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const INPUT_CLS =
  "mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60 disabled:opacity-60";

export function SmtpAlertCard({ canEdit, initial, onSaved, onNotify }: SmtpAlertCardProps) {
  const [form, setForm] = useState<SmtpConfigView>(() => ({ ...initial }));
  const [passwordInput, setPasswordInput] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testing, setTesting] = useState(false);

  const handleApplyGmailPreset = useCallback(() => {
    if (!canEdit) return;
    setForm((p) => ({
      ...p,
      host: "smtp.gmail.com",
      port: 587,
      useTls: true,
    }));
  }, [canEdit]);

  const handleTestSmtp = useCallback(async () => {
    if (!canEdit || testing) return;
    const trimmed = testEmail.trim();
    if (!trimmed) {
      onNotify("err", "Vui lòng nhập địa chỉ email nhận thử.");
      return;
    }
    setTesting(true);
    try {
      const res = await testSmtpConfig(trimmed);
      onNotify(
        "ok",
        res.sent
          ? `Đã gửi email thử nghiệm tới ${res.toEmail || trimmed}.`
          : `Đã hoàn tất kiểm tra gửi mail tới ${res.toEmail || trimmed}.`,
      );
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không gửi được email thử nghiệm.",
      );
    } finally {
      setTesting(false);
    }
  }, [canEdit, onNotify, testEmail, testing]);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || saving) return;
      setSaving(true);
      try {
        const saved = await saveSmtpConfig({
          enabled: form.enabled,
          host: form.host.trim(),
          port: Math.max(1, Math.min(65535, Math.round(Number(form.port) || 587))),
          username: form.username.trim(),
          fromAddress: form.fromAddress.trim(),
          useTls: form.useTls,
          forgotPasswordEnabled: Boolean(form.forgotPasswordEnabled),
          ...(clearPassword
            ? { clearPassword: true }
            : passwordInput.trim()
              ? { password: passwordInput }
              : {}),
        });
        setForm(saved);
        setPasswordInput("");
        setClearPassword(false);
        onSaved(saved);
        onNotify("ok", "Đã lưu cấu hình SMTP Alert.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được cấu hình SMTP.");
      } finally {
        setSaving(false);
      }
    },
    [canEdit, clearPassword, form, onNotify, onSaved, passwordInput, saving],
  );

  return (
    <form
      onSubmit={handleSubmit}
      className="grid gap-4 rounded-2xl border border-border bg-surface/80 p-6 md:grid-cols-2"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 md:col-span-2">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
            <MailAlertIcon width={20} height={20} />
          </span>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-bold text-fg">Cảnh báo Email (SMTP Alert)</h3>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  form.passwordSet
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-chip text-muted"
                }`}
              >
                {form.passwordSet ? "Đã lưu mật khẩu" : "Chưa đặt"}
              </span>
            </div>
            <p className="mt-0.5 text-muted">
              Mật khẩu SMTP được bảo vệ phía máy chủ và không bao giờ trả ngược về trình duyệt.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={handleApplyGmailPreset}
              className="rounded-full border border-border bg-chip px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-chip-hover"
            >
              Điền nhanh Gmail (587)
            </button>
          )}
          <label className="flex items-center gap-2 rounded-full border border-border bg-canvas px-3.5 py-1.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={form.enabled}
              onChange={(e) => setForm((p) => ({ ...p, enabled: e.target.checked }))}
            />
            <span>Bật gửi cảnh báo SMTP</span>
          </label>
        </div>
      </div>

      <label className="block">
        <span className="font-semibold text-fg">Máy chủ SMTP (Host)</span>
        <input
          disabled={!canEdit}
          value={form.host}
          onChange={(e) => setForm((p) => ({ ...p, host: e.target.value }))}
          placeholder="smtp.gmail.com"
          className={INPUT_CLS}
        />
      </label>

      <label className="block">
        <span className="font-semibold text-fg">Cổng (Port)</span>
        <input
          type="number"
          min={1}
          max={65535}
          disabled={!canEdit}
          value={form.port}
          onChange={(e) => setForm((p) => ({ ...p, port: Number(e.target.value) }))}
          className={INPUT_CLS}
        />
      </label>

      <label className="block">
        <span className="font-semibold text-fg">Tên đăng nhập (Username)</span>
        <input
          disabled={!canEdit}
          value={form.username}
          onChange={(e) => setForm((p) => ({ ...p, username: e.target.value }))}
          placeholder="alerts@vuaphim.vn"
          className={INPUT_CLS}
        />
      </label>

      <label className="block">
        <span className="font-semibold text-fg">Địa chỉ gửi (From Address)</span>
        <input
          type="email"
          disabled={!canEdit}
          value={form.fromAddress}
          onChange={(e) => setForm((p) => ({ ...p, fromAddress: e.target.value }))}
          placeholder="alerts@vuaphim.vn"
          className={INPUT_CLS}
        />
      </label>

      <div className="space-y-1.5">
        <span className="font-semibold text-fg">Mật khẩu SMTP / App Password</span>
        <input
          type="password"
          autoComplete="new-password"
          disabled={!canEdit || clearPassword}
          value={passwordInput}
          onChange={(e) => setPasswordInput(e.target.value)}
          placeholder={
            form.passwordSet ? "Để trống để giữ nguyên mật khẩu đã lưu" : "Nhập mật khẩu SMTP mới"
          }
          className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60 disabled:opacity-50"
        />
        <p className="text-[11px] text-muted">
          Mẹo Gmail: sử dụng Google App Password (16 ký tự), không dùng mật khẩu tài khoản thường.
        </p>
        {form.passwordSet && canEdit && (
          <label className="flex items-center gap-2 text-[11px] text-amber-300">
            <input
              type="checkbox"
              checked={clearPassword}
              onChange={(e) => {
                setClearPassword(e.target.checked);
                if (e.target.checked) setPasswordInput("");
              }}
            />
            <span>Xoá mật khẩu SMTP đã lưu khi bấm Lưu</span>
          </label>
        )}
      </div>

      <label className="flex items-center gap-2 self-end rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
        <input
          type="checkbox"
          disabled={!canEdit}
          checked={form.useTls}
          onChange={(e) => setForm((p) => ({ ...p, useTls: e.target.checked }))}
        />
        <span className="font-semibold text-fg">Sử dụng mã hoá STARTTLS / TLS</span>
      </label>

      <div className="rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5 md:col-span-2">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={Boolean(form.forgotPasswordEnabled)}
            onChange={(e) =>
              setForm((p) => ({ ...p, forgotPasswordEnabled: e.target.checked }))
            }
          />
          <span className="font-semibold text-fg">
            Cho phép Quên mật khẩu qua Email (OTP)
          </span>
        </label>
        <p className="mt-1 text-[11px] text-muted">
          Khi bật, người dùng có thể yêu cầu mã OTP 6 chữ số qua SMTP này ngay tại màn hình Đăng nhập.
        </p>
      </div>

      {canEdit && (
        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-brand px-5 py-2.5 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-45"
          >
            {saving ? "Đang lưu…" : "Lưu cấu hình SMTP"}
          </button>
        </div>
      )}

      <div className="rounded-xl border border-border bg-canvas/60 px-3.5 py-3 md:col-span-2">
        <p className="font-semibold text-fg">Kiểm tra gửi Email thử (Test OTP/SMTP)</p>
        <p className="mt-0.5 text-[11px] text-muted">
          Hãy lưu cấu hình SMTP trước khi gửi thử để kiểm tra kết nối máy chủ thư.
        </p>
        <div className="mt-2.5 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            type="email"
            disabled={!canEdit || testing}
            value={testEmail}
            onChange={(e) => setTestEmail(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void handleTestSmtp();
              }
            }}
            placeholder="Nhập email nhận thử (ví dụ: admin@gmail.com)"
            className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60 disabled:opacity-60"
          />
          <button
            type="button"
            disabled={!canEdit || testing}
            onClick={() => void handleTestSmtp()}
            className="shrink-0 rounded-full border border-border bg-chip px-4 py-2 text-xs font-bold text-fg transition hover:border-brand/50 hover:bg-chip-hover disabled:opacity-45"
          >
            {testing ? "Đang gửi thử…" : "Gửi mail thử"}
          </button>
        </div>
      </div>
    </form>
  );
}
