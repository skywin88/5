"use client";

import { useCallback, useState, type ChangeEvent, type FormEvent } from "react";

import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { ArchiveZipIcon, DownloadIcon, RefreshIcon, UploadIcon } from "../shared/AdminIcons";
import {
  exportBackupZip,
  restoreBackupZip,
  runCronJob,
  toggleCronJob,
} from "../shared/ops-monetization-api";
import type {
  BackupRestoreResult,
  CronJobState,
  OpsOverview,
  SmtpConfigView,
} from "../shared/ops-monetization-types";
import { formatFileSize } from "../shared/studio-defaults";
import { SmtpAlertCard } from "./SmtpAlertCard";

interface BackupCronSmtpPanelProps {
  user: AdminAuthUser;
  overview: OpsOverview | null;
  error: string | null;
  onCronsUpdated: (nextCrons: CronJobState[]) => void;
  onSmtpUpdated: (nextSmtp: SmtpConfigView) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function BackupCronSmtpPanel({
  user,
  overview,
  error,
  onCronsUpdated,
  onSmtpUpdated,
  onNotify,
  onRefresh,
}: BackupCronSmtpPanelProps) {
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [restoreFile, setRestoreFile] = useState<File | null>(null);
  const [restoreConfirm, setRestoreConfirm] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<BackupRestoreResult | null>(null);
  const [busyCronId, setBusyCronId] = useState<string | null>(null);

  const canEdit = hasAdminPerm(user, "system", "edit");
  const canRunCron = hasAdminPerm(user, "system", "create");

  const handleDownloadBackup = useCallback(async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    try {
      const fileName = await exportBackupZip();
      onNotify("ok", `Đã tải về bản sao lưu hệ thống: ${fileName}`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không tải được bản sao lưu ZIP.");
    } finally {
      setDownloadingZip(false);
    }
  }, [downloadingZip, onNotify]);

  const handlePickRestoreFile = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.target.files?.[0] ?? null;
    setRestoreFile(picked);
    setRestoreConfirm(false);
    setRestoreResult(null);
  }, []);

  const handleRestoreBackup = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || !restoreFile || !restoreConfirm || restoring) return;
      setRestoring(true);
      try {
        const res = await restoreBackupZip(restoreFile);
        setRestoreResult(res);
        setRestoreConfirm(false);
        onNotify(
          "ok",
          `Đã khôi phục ${res.fileCount} tệp cấu hình (${formatFileSize(res.totalBytes)}).`,
        );
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Khôi phục từ tệp ZIP thất bại.");
      } finally {
        setRestoring(false);
      }
    },
    [canEdit, onNotify, onRefresh, restoreConfirm, restoreFile, restoring],
  );

  const handleToggleCron = useCallback(
    async (job: CronJobState) => {
      if (!canEdit || busyCronId || !overview) return;
      setBusyCronId(job.id);
      try {
        const updated = await toggleCronJob(job.id, !job.enabled, job.intervalMinutes);
        onCronsUpdated(overview.crons.map((c) => (c.id === updated.id ? updated : c)));
        onNotify("ok", `${updated.enabled ? "Đã bật" : "Đã tạm dừng"} tác vụ "${updated.name}".`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái Cron.");
      } finally {
        setBusyCronId(null);
      }
    },
    [busyCronId, canEdit, onCronsUpdated, onNotify, overview],
  );

  const handleRunCron = useCallback(
    async (job: CronJobState) => {
      if (!canRunCron || busyCronId || !overview) return;
      setBusyCronId(job.id);
      try {
        const updated = await runCronJob(job.id);
        onCronsUpdated(overview.crons.map((c) => (c.id === updated.id ? updated : c)));
        onNotify("ok", `Đã chạy "${updated.name}": ${updated.lastSummary || updated.lastStatus}`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Chạy tác vụ Cron thất bại.");
      } finally {
        setBusyCronId(null);
      }
    },
    [busyCronId, canRunCron, onCronsUpdated, onNotify, overview],
  );

  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </div>
    );
  }
  if (!overview) return <div className="skeleton h-80 rounded-2xl" />;

  return (
    <div className="space-y-6 text-xs">
      <section className="grid gap-5 rounded-2xl border border-border bg-surface/80 p-6 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
              <ArchiveZipIcon width={20} height={20} />
            </span>
            <div>
              <h2 className="text-base font-bold text-fg">Sao lưu Cấu hình Toàn hệ thống (.zip)</h2>
              <p className="mt-0.5 text-muted">
                Đóng gói an toàn {overview.backupFiles.length} tệp cấu hình trong{" "}
                <code className="text-fg">/app/data</code> (không gồm bí mật khoá API / mật khẩu SMTP).
              </p>
            </div>
          </div>

          {overview.backupFiles.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {overview.backupFiles.map((file) => (
                <code key={file} className="rounded bg-canvas px-2 py-0.5 text-[10px] text-muted">
                  {file}
                </code>
              ))}
            </div>
          )}

          <button
            type="button"
            disabled={downloadingZip}
            onClick={() => void handleDownloadBackup()}
            className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-45"
          >
            <DownloadIcon width={15} height={15} />
            <span>{downloadingZip ? "Đang đóng gói ZIP…" : "Tải về Backup (.zip)"}</span>
          </button>
        </div>

        <form onSubmit={handleRestoreBackup} className="space-y-3 rounded-xl border border-border bg-canvas/60 p-4">
          <div className="flex items-center gap-2">
            <UploadIcon width={16} height={16} className="text-amber-300" />
            <h3 className="text-sm font-bold text-fg">Khôi phục cấu hình (.zip)</h3>
          </div>

          <input
            type="file"
            accept=".zip,application/zip"
            disabled={!canEdit || restoring}
            onChange={handlePickRestoreFile}
            className="block w-full text-xs text-muted file:mr-3 file:rounded-full file:border-0 file:bg-chip file:px-3.5 file:py-1.5 file:text-xs file:font-semibold file:text-fg hover:file:bg-chip-hover"
          />

          {restoreFile && (
            <div className="space-y-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3">
              <p className="font-semibold text-fg">
                Bước 1 — Đã chọn: <code className="text-brand">{restoreFile.name}</code> (
                {formatFileSize(restoreFile.size)})
              </p>
              <label className="flex items-start gap-2 text-amber-200">
                <input
                  type="checkbox"
                  checked={restoreConfirm}
                  disabled={!canEdit || restoring}
                  onChange={(e) => setRestoreConfirm(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  Bước 2 — Xác nhận ghi đè cấu hình hiện tại bằng tệp ZIP này (khuyến nghị đã tải Backup trước).
                </span>
              </label>
              {canEdit && (
                <button
                  type="submit"
                  disabled={!restoreConfirm || restoring}
                  className="rounded-full bg-amber-500 px-4 py-2 font-bold text-black transition hover:bg-amber-400 disabled:opacity-40"
                >
                  {restoring ? "Đang khôi phục…" : "Khôi phục cấu hình (.zip)"}
                </button>
              )}
            </div>
          )}

          {restoreResult && (
            <div className="space-y-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-emerald-300">
                  Đã nạp {restoreResult.fileCount} tệp ({formatFileSize(restoreResult.totalBytes)})
                </span>
                <button
                  type="button"
                  onClick={onRefresh}
                  className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-3 py-1 font-semibold text-emerald-200 hover:bg-emerald-500/30"
                >
                  <RefreshIcon width={12} height={12} />
                  <span>Làm mới giao diện</span>
                </button>
              </div>
              {restoreResult.restoredFiles.length > 0 && (
                <p className="font-mono text-[11px] text-fg">
                  Tệp khôi phục: {restoreResult.restoredFiles.join(", ")}
                </p>
              )}
            </div>
          )}
        </form>
      </section>

      <section className="overflow-hidden rounded-2xl border border-border bg-surface/80">
        <div className="border-b border-border px-5 py-4">
          <h3 className="text-sm font-bold text-fg">
            Tác vụ Định kỳ Tự động (Cron Jobs · {overview.crons.length})
          </h3>
          <p className="mt-0.5 text-muted">
            Theo dõi lịch chạy nền, bật/tắt tự động hoặc kích hoạt chạy ngay lập tức.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="border-b border-border bg-canvas/60 text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3">Tác vụ &amp; Mô tả</th>
                <th className="px-4 py-3">Chu kỳ</th>
                <th className="px-4 py-3">Lần chạy cuối</th>
                <th className="px-4 py-3">Trạng thái</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {overview.crons.map((job) => {
                const isOk = job.lastStatus === "ok" || job.lastStatus === "success";
                const isErr = job.lastStatus === "error" || job.lastStatus === "failed";
                const busy = busyCronId === job.id;
                return (
                  <tr key={job.id} className="hover:bg-surface-hover/50">
                    <td className="px-4 py-3">
                      <p className="font-bold text-fg">{job.name}</p>
                      <p className="text-[11px] text-muted">{job.description}</p>
                    </td>
                    <td className="px-4 py-3">
                      <code className="rounded bg-chip px-2 py-0.5 font-mono text-[11px] text-brand">
                        Mỗi {job.intervalMinutes}p
                      </code>
                      <p className="mt-0.5 text-[10px] text-muted">{job.runCount} lần chạy</p>
                    </td>
                    <td className="px-4 py-3 text-muted">
                      <span suppressHydrationWarning>
                        {job.lastRunAt ? relativeTime(job.lastRunAt) ?? job.lastRunAt : "Chưa chạy"}
                      </span>
                      {job.lastSummary && (
                        <p className="mt-0.5 line-clamp-1 text-[10px] text-fg/80">{job.lastSummary}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          isOk
                            ? "bg-emerald-500/20 text-emerald-300"
                            : isErr
                              ? "bg-red-500/20 text-red-300"
                              : "bg-chip text-muted"
                        }`}
                      >
                        {job.lastStatus || "idle"}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {canEdit && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleCron(job)}
                            className={`rounded-full px-3 py-1 text-[11px] font-semibold ${
                              job.enabled ? "bg-emerald-500/15 text-emerald-400" : "bg-chip text-muted"
                            }`}
                          >
                            {job.enabled ? "Đang bật" : "Đang tắt"}
                          </button>
                        )}
                        {canRunCron && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRunCron(job)}
                            className="rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                          >
                            {busy ? "Đang chạy…" : "Chạy ngay"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <SmtpAlertCard
        key={JSON.stringify(overview.smtp)}
        canEdit={canEdit}
        initial={overview.smtp}
        onSaved={onSmtpUpdated}
        onNotify={onNotify}
      />
    </div>
  );
}
