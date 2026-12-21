"use client";

import { useCallback, useEffect, useState } from "react";

import {
  adminFetch,
  getAdminSettingsStatus,
  saveAdminSetting,
} from "@/components/admin/shared/admin-api";
import type {
  AdminSettingStatusEntry,
  SystemStatusData,
} from "@/components/admin/shared/admin-types";
import { CheckIcon, CloseIcon, DatabaseIcon } from "@/components/ui/icons";

const EXTRA_SETTING_FIELDS: ReadonlyArray<{
  key: string;
  label: string;
  hint: string;
  placeholder: string;
  inputType: "password" | "text";
}> = [
  {
    key: "tmdbApiKey",
    label: "TMDB API Key (v3 fallback)",
    hint: "Khoá v3 dự phòng khi không dùng Bearer token v4.",
    placeholder: "32 ký tự hex API Key v3",
    inputType: "password",
  },
  {
    key: "shortDramaApiBaseUrl",
    label: "API Base URL (Phim Ngắn)",
    hint: "Địa chỉ gốc API nguồn Phim Ngắn (vd: https://xapi.meophim.net).",
    placeholder: "https://xapi.meophim.net",
    inputType: "text",
  },
  {
    key: "shortDramaApiDomain",
    label: "API Domain (Phim Ngắn)",
    hint: "Tên miền nguồn API Phim Ngắn (vd: meophim.net).",
    placeholder: "meophim.net",
    inputType: "text",
  },
  {
    key: "shortDramaApiKey",
    label: "API Key (Phim Ngắn)",
    hint: "Khoá bí mật truy cập API Phim Ngắn (không đọc ngược).",
    placeholder: "Dán Short Drama API Key mới",
    inputType: "password",
  },
  {
    key: "shortDramaMediaBaseUrl",
    label: "R2 / Media Base URL (Phim Ngắn)",
    hint: "URL công khai phục vụ video/ảnh Phim Ngắn.",
    placeholder: "https://api.meophim.net",
    inputType: "text",
  },
  {
    key: "shortDramaR2Endpoint",
    label: "Cloudflare R2 Endpoint (Phim Ngắn)",
    hint: "Endpoint S3 API của bucket Cloudflare R2.",
    placeholder: "https://<account-id>.r2.cloudflarestorage.com",
    inputType: "text",
  },
  {
    key: "shortDramaR2Bucket",
    label: "Cloudflare R2 Bucket",
    hint: "Tên bucket R2 lưu trữ Phim Ngắn.",
    placeholder: "helloworld",
    inputType: "text",
  },
  {
    key: "shortDramaR2AccessKeyId",
    label: "R2 Access Key ID",
    hint: "Access Key ID kết nối R2 (không đọc ngược).",
    placeholder: "Dán R2 Access Key ID mới",
    inputType: "password",
  },
  {
    key: "shortDramaR2SecretAccessKey",
    label: "R2 Secret Access Key",
    hint: "Secret Access Key kết nối R2 (không đọc ngược).",
    placeholder: "Dán R2 Secret Access Key mới",
    inputType: "password",
  },
];

function formatSettingHint(baseHint: string, entry?: AdminSettingStatusEntry): string {
  if (!entry?.set || !entry.source || entry.source === "none") {
    return baseHint;
  }
  const sourceLabel =
    entry.source === "cms"
      ? "CMS"
      : entry.source === "env"
        ? "ENV"
        : entry.source === "default"
          ? "Mặc định"
          : entry.source;
  return `${baseHint} (Nguồn: ${sourceLabel})`;
}

/** Bang trang thai API & khoa he thong (khong doc nguoc gia tri khoa). */
export function Dashboard({
  round = 0,
  token = "",
  writable = true,
  cookieAuth = true,
  canEditKeys = true,
  canViewSettings = true,
  onSaved,
  onError,
}: {
  round?: number;
  token?: string;
  writable?: boolean;
  cookieAuth?: boolean;
  canEditKeys?: boolean;
  canViewSettings?: boolean;
  onSaved: (message: string) => void;
  onError?: (message: string) => void;
}) {
  const [status, setStatus] = useState<SystemStatusData | null>(null);
  const [settingsMap, setSettingsMap] = useState<Record<string, AdminSettingStatusEntry>>({});
  const [extraExpanded, setExtraExpanded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const shouldLoadSettings = canViewSettings && (cookieAuth || token.trim() !== "");
        const [data, settingsPayload] = await Promise.all([
          adminFetch<SystemStatusData>("/api/system/status"),
          shouldLoadSettings ? getAdminSettingsStatus(token).catch(() => null) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setStatus(data);
        if (settingsPayload?.items) {
          setSettingsMap(settingsPayload.items);
        }
        setError(null);
      } catch (cause) {
        if (!cancelled) {
          setError(cause instanceof Error ? cause.message : "Không đọc được trạng thái hệ thống.");
        }
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, [canViewSettings, cookieAuth, round, token]);

  const handleSettingsUpdated = useCallback(
    (nextItems: Record<string, AdminSettingStatusEntry>) => {
      setSettingsMap(nextItems);
    },
    [],
  );

  if (error) {
    return (
      <p className="mt-4 rounded-xl border border-border bg-surface px-4 py-3 text-sm text-muted">
        {error}
      </p>
    );
  }

  if (!status) {
    return (
      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div key={index} className="skeleton h-24 rounded-xl" />
        ))}
      </div>
    );
  }

  const allowKeyEdit = writable && canEditKeys && (cookieAuth || token !== "");
  const tmdbWarn =
    status.tmdbKeyShape === "v3"
      ? "Đang dùng khoá v3 thay vì token v4; hệ thống tự gọi theo chuẩn v3."
      : status.tmdbKeyShape === "khong ro"
        ? "Định dạng khoá chưa khớp v3/v4, vui lòng kiểm tra lại khoảng trắng."
        : undefined;

  const extraConfiguredCount = EXTRA_SETTING_FIELDS.filter((field) =>
    Boolean(settingsMap[field.key]?.set),
  ).length;

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Máy chủ đang hoạt động"
          value={String(status.providers.length)}
          note={`${status.builtInCount} dựng sẵn + ${status.customEnabledCount} tự thêm`}
        />
        <StatCard
          label="Máy chủ tự thêm"
          value={String(status.customCount)}
          note={
            status.customCount === status.customEnabledCount
              ? "Tất cả đang bật"
              : `${status.customCount - status.customEnabledCount} đang tắt`
          }
        />
        <KeyCard
          label="Khoá Máy chủ #4 (ZCloud)"
          name="zcloudApiKey"
          hint="Khoá x-api-key của kho riêng."
          configured={status.homelabConfigured}
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="Metadata TMDB"
          name="tmdbAccessToken"
          hint="Token đọc v4 của TheMovieDB."
          configured={status.tmdbConfigured}
          warning={tmdbWarn}
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="Gemini API Key"
          name="geminiApiKey"
          hint={formatSettingHint("Lưu phía máy chủ, không đọc ngược.", settingsMap.geminiApiKey)}
          placeholder="Dán khoá Gemini mới (chỉ lưu máy chủ, không đọc ngược)"
          configured={Boolean(settingsMap.geminiApiKey?.set)}
          maskedHint={
            settingsMap.geminiApiKey?.shape && settingsMap.geminiApiKey.shape !== "none"
              ? settingsMap.geminiApiKey.shape
              : undefined
          }
          inputType="password"
          token={token}
          canEdit={allowKeyEdit}
          onSettingsUpdated={handleSettingsUpdated}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="Gemini Model"
          name="geminiModel"
          hint={formatSettingHint("Mặc định: gemini-4-hydrogen.", settingsMap.geminiModel)}
          placeholder="gemini-4-hydrogen"
          configured={Boolean(settingsMap.geminiModel?.set)}
          maskedHint={
            settingsMap.geminiModel?.shape && settingsMap.geminiModel.shape !== "none"
              ? settingsMap.geminiModel.shape
              : undefined
          }
          inputType="text"
          token={token}
          canEdit={allowKeyEdit}
          onSettingsUpdated={handleSettingsUpdated}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="Cloudflare Site Key"
          name="turnstileSiteKey"
          hint="Khoá công khai (hiển thị widget CAPTCHA)."
          configured={Boolean(status.turnstileSiteKeySet)}
          inputType="text"
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="Cloudflare Secret Key"
          name="turnstileSecretKey"
          hint="Khoá bí mật xác minh server (không đọc ngược)."
          configured={Boolean(status.turnstileSecretSet)}
          warning={
            status.turnstileConfigured
              ? status.turnstileEnabled !== false
                ? "Turnstile đang BẬT cho Login, Đăng ký & Khách."
                : "Đã có khoá nhưng Turnstile đang TẮT."
              : undefined
          }
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
          extraAction={
            allowKeyEdit && status.turnstileConfigured ? (
              <TurnstileToggleButton
                enabled={status.turnstileEnabled !== false}
                token={token}
                onSaved={onSaved}
                onError={onError}
              />
            ) : undefined
          }
        />
        <KeyCard
          label="Google Client ID"
          name="googleClientId"
          hint="OAuth Client ID để bật nút Đăng nhập Google."
          configured={Boolean(status.googleConfigured)}
          inputType="text"
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="GA4 Measurement ID"
          name="gaMeasurementId"
          hint={
            status.gaMeasurementId
              ? `Đang gắn: ${status.gaMeasurementId}`
              : "Mã đo lường G-XXXXXXXXXX cho trang xem công khai."
          }
          placeholder="G-XXXXXXXXXX"
          configured={Boolean(status.gaMeasurementSet || status.gaMeasurementId)}
          inputType="text"
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="GA4 Property ID"
          name="gaPropertyId"
          hint="Mã số Property ID trên GA4 để đọc dữ liệu Realtime."
          placeholder="Ví dụ: 123456789"
          configured={Boolean(status.gaPropertySet)}
          inputType="text"
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
        />
        <KeyCard
          label="GA4 Service Account JSON"
          name="gaServiceAccountJson"
          hint="Khoá JSON bí mật của Google Service Account (không đọc ngược)."
          placeholder="Dán toàn bộ nội dung JSON Service Account"
          configured={Boolean(status.gaServiceAccountSet)}
          warning={
            status.gaPropertySet && !status.gaServiceAccountSet
              ? "Đã có Property ID nhưng chưa có Service Account JSON để đọc GA4 Realtime."
              : !status.gaPropertySet && status.gaServiceAccountSet
                ? "Đã có Service Account JSON nhưng chưa có GA4 Property ID."
                : undefined
          }
          inputType="password"
          token={token}
          canEdit={allowKeyEdit}
          onSaved={onSaved}
          onError={onError}
        />
      </div>

      <div className="mt-3 rounded-2xl border border-border bg-surface/75 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h4 className="text-xs font-bold text-fg">
                TMDB v3 Fallback &amp; Cloudflare R2 Phim Ngắn
              </h4>
              <span className="rounded-full bg-chip px-2.5 py-0.5 text-[11px] font-semibold text-fg">
                {extraConfiguredCount}/{EXTRA_SETTING_FIELDS.length} đã cấu hình
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-muted">
              Cấu hình khoá TMDB API Key v3 dự phòng và endpoint/bucket/credentials R2 cho kho Phim Ngắn (chỉ hiển thị trạng thái, không đọc ngược giá trị bí mật).
            </p>
          </div>
          <button
            type="button"
            aria-expanded={extraExpanded}
            onClick={() => setExtraExpanded((prev) => !prev)}
            className="rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-fg transition hover:border-brand/50"
          >
            {extraExpanded ? "Thu gọn" : "Mở rộng"}
          </button>
        </div>

        {extraExpanded && (
          <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {EXTRA_SETTING_FIELDS.map((field) => {
              const entry = settingsMap[field.key];
              const sourceNote = formatSettingHint(field.hint, entry);
              return (
                <KeyCard
                  key={field.key}
                  label={field.label}
                  name={field.key}
                  hint={sourceNote}
                  placeholder={field.placeholder}
                  configured={Boolean(entry?.set)}
                  inputType={field.inputType}
                  token={token}
                  canEdit={allowKeyEdit}
                  onSettingsUpdated={handleSettingsUpdated}
                  onSaved={onSaved}
                  onError={onError}
                />
              );
            })}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface/60 px-4 py-3">
        <span className="text-xs font-medium text-muted">Mã máy chủ dùng được:</span>
        {status.providers.map((code) => (
          <code key={code} className="rounded-md bg-chip px-2 py-0.5 text-xs font-semibold text-fg">
            {code}
          </code>
        ))}
      </div>
    </>
  );
}

function StatCard({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-2xl border border-border bg-surface/80 px-4 py-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1 text-2xl font-bold tabular-nums text-fg">{value}</p>
      <p className="mt-1 text-xs text-muted">{note}</p>
    </div>
  );
}

function TurnstileToggleButton({
  enabled,
  token,
  onSaved,
  onError,
}: {
  enabled: boolean;
  token: string;
  onSaved: (message: string) => void;
  onError?: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);

  async function toggle() {
    setBusy(true);
    try {
      await saveAdminSetting("turnstileEnabled", enabled ? "false" : "true", token);
      onSaved(enabled ? "Đã tắt Cloudflare Turnstile." : "Đã bật Cloudflare Turnstile.");
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Không đổi được trạng thái Turnstile.";
      if (onError) onError(msg);
      else onSaved(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => void toggle()}
      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-semibold transition disabled:opacity-45 ${
        enabled
          ? "bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30"
          : "bg-chip text-muted hover:text-fg"
      }`}
    >
      {enabled ? "Đang BẬT" : "Đang TẮT"}
    </button>
  );
}

function KeyCard({
  label,
  name,
  hint,
  configured,
  maskedHint,
  warning,
  placeholder = "Dán giá trị khoá mới",
  inputType = "password",
  extraAction,
  token,
  canEdit,
  onSettingsUpdated,
  onSaved,
  onError,
}: {
  label: string;
  name: string;
  hint: string;
  configured: boolean;
  maskedHint?: string;
  warning?: string;
  placeholder?: string;
  inputType?: "password" | "text";
  extraAction?: React.ReactNode;
  token: string;
  canEdit: boolean;
  onSettingsUpdated?: (items: Record<string, AdminSettingStatusEntry>) => void;
  onSaved: (message: string) => void;
  onError?: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(nextValue: string) {
    setBusy(true);
    try {
      const updated = await saveAdminSetting(name, nextValue, token);
      if (updated?.items && onSettingsUpdated) {
        onSettingsUpdated(updated.items);
      }
      setValue("");
      setOpen(false);
      onSaved(nextValue ? `Đã lưu ${label}.` : `Đã xoá ${label}.`);
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : "Không lưu được khoá.";
      if (onError) onError(msg);
      else onSaved(msg);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-surface/80 px-4 py-3.5">
      <p className="text-xs text-muted">{label}</p>
      <p className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-fg">
        <span className={`grid size-5 shrink-0 place-items-center rounded-full ${configured ? "bg-brand text-brand-fg" : "bg-chip text-muted"}`}>
          {configured ? <CheckIcon width={13} height={13} /> : <CloseIcon width={13} height={13} />}
        </span>
        <span className="truncate">{configured ? "Đã cấu hình" : "Chưa cấu hình"}</span>
        {maskedHint && (
          <code className="shrink-0 rounded bg-chip px-1.5 py-0.5 text-[10px] font-medium text-muted">
            {maskedHint}
          </code>
        )}
      </p>
      {warning && (
        <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
          {warning}
        </p>
      )}
      {open ? (
        <form onSubmit={(e) => { e.preventDefault(); void submit(value); }} className="mt-2.5 space-y-2">
          <input
            autoFocus
            type={inputType}
            autoComplete={inputType === "password" ? "new-password" : "off"}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            disabled={busy}
            className="w-full rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-xs text-fg outline-none focus:border-brand/60"
          />
          <div className="flex flex-wrap gap-1.5">
            <button type="submit" disabled={busy || value.trim() === ""} className="rounded-full bg-brand px-3 py-1 text-xs font-bold text-brand-fg disabled:opacity-40">
              Lưu
            </button>
            {configured && (
              <button type="button" onClick={() => void submit("")} disabled={busy} className="rounded-full bg-chip px-3 py-1 text-xs text-muted hover:text-fg disabled:opacity-40">
                Xoá khoá
              </button>
            )}
            <button type="button" onClick={() => { setValue(""); setOpen(false); }} className="rounded-full px-2.5 py-1 text-xs text-muted hover:text-fg">
              Huỷ
            </button>
          </div>
        </form>
      ) : (
        <div className="mt-2 flex items-center justify-between gap-2">
          <span title={hint} className="truncate text-[11px] text-muted">{hint}</span>
          <div className="flex shrink-0 items-center gap-1.5">
            {extraAction}
            {canEdit && (
              <button type="button" onClick={() => setOpen(true)} className="shrink-0 rounded-full bg-chip px-2.5 py-1 text-xs font-semibold text-fg hover:bg-chip-hover">
                {configured ? "Đổi" : "Đặt"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Goi y khi chua co nguon phim tu them nao. */
export function EmptyHint() {
  return (
    <p className="mt-2 flex items-center gap-2 rounded-xl bg-surface px-4 py-5 text-sm text-muted">
      <DatabaseIcon width={18} height={18} />
      Chưa có máy chủ tự thêm nào. Điền thông tin ở khung bên dưới để thêm mới.
    </p>
  );
}
