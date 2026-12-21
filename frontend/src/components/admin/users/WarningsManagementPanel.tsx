"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import {
  AdminApiError,
  deleteAdminWarning,
  listAdminWarnings,
  sendAdminWarning,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type DirectWarning,
  type WarningSeverity,
} from "../shared/admin-types";
import { RefreshIcon } from "../shared/AdminIcons";

interface WarningsManagementPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
  onOpenUserDrawer?: (shortId: string) => void;
}

const SEVERITY_META: Record<
  WarningSeverity,
  { label: string; badgeCls: string; borderCls: string }
> = {
  info: {
    label: "Thông tin (info)",
    badgeCls: "border border-sky-500/40 bg-sky-500/15 text-sky-300",
    borderCls: "border-sky-500/30",
  },
  warning: {
    label: "Cảnh báo (warning)",
    badgeCls: "border border-amber-500/40 bg-amber-500/15 text-amber-300",
    borderCls: "border-amber-500/30",
  },
  critical: {
    label: "Khẩn cấp (critical)",
    badgeCls: "border border-red-500/45 bg-red-500/15 text-red-300",
    borderCls: "border-red-500/35",
  },
};

export function WarningsManagementPanel({
  user,
  round,
  onNotify,
  onRefresh,
  onOpenUserDrawer,
}: WarningsManagementPanelProps) {
  const [warnings, setWarnings] = useState<DirectWarning[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [warnTargetMode, setWarnTargetMode] = useState<"all" | "single">("all");
  const [warnShortId, setWarnShortId] = useState("");
  const [warnTitle, setWarnTitle] = useState("");
  const [warnSeverity, setWarnSeverity] = useState<WarningSeverity>("warning");
  const [warnMessage, setWarnMessage] = useState("");
  const [sendingWarn, setSendingWarn] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [reloading, setReloading] = useState(false);

  const canCreate = hasAdminPerm(user, "users", "create");
  const canDelete =
    hasAdminPerm(user, "users", "delete") || hasAdminPerm(user, "users", "edit");

  const loadWarnings = useCallback(async () => {
    setReloading(true);
    try {
      const items = await listAdminWarnings();
      setWarnings(Array.isArray(items) ? items : []);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách cảnh báo pop-up.");
    } finally {
      setReloading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const items = await listAdminWarnings();
        if (cancelled) return;
        setWarnings(Array.isArray(items) ? items : []);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : "Không tải được danh sách cảnh báo pop-up.",
          );
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const handleSendWarning = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || sendingWarn) return;
      const target = warnTargetMode === "all" ? "all" : warnShortId.trim().toUpperCase();
      if (warnTargetMode === "single" && !target) {
        onNotify("err", "Vui lòng nhập mã ShortID người nhận (vd: USR-000001).");
        return;
      }
      if (!warnMessage.trim()) {
        onNotify("err", "Vui lòng nhập nội dung cảnh báo.");
        return;
      }

      setSendingWarn(true);
      try {
        const res = await sendAdminWarning(target, {
          title: warnTitle.trim() || undefined,
          message: warnMessage.trim(),
          severity: warnSeverity,
        });
        setWarnTitle("");
        setWarnMessage("");
        onNotify(
          "ok",
          res.targetShortId === "all"
            ? "Đã phát cảnh báo pop-up toàn hệ thống."
            : `Đã gửi cảnh báo pop-up tới ${res.targetShortId}.`,
        );
        await loadWarnings();
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không gửi được cảnh báo.");
      } finally {
        setSendingWarn(false);
      }
    },
    [
      canCreate,
      loadWarnings,
      onNotify,
      onRefresh,
      sendingWarn,
      warnMessage,
      warnSeverity,
      warnShortId,
      warnTargetMode,
      warnTitle,
    ],
  );

  const handleDeleteWarning = useCallback(
    async (warning: DirectWarning) => {
      if (!canDelete || deletingId) return;
      setDeletingId(warning.id);
      try {
        await deleteAdminWarning(warning.id);
        onNotify("ok", `Đã xoá cảnh báo "${warning.title || warning.id}".`);
        await loadWarnings();
        onRefresh();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không xoá được cảnh báo pop-up.",
        );
      } finally {
        setDeletingId(null);
      }
    },
    [canDelete, deletingId, loadWarnings, onNotify, onRefresh],
  );

  return (
    <div className="space-y-6 text-xs">
      {canCreate && (
        <form
          onSubmit={handleSendWarning}
          className="grid gap-4 rounded-2xl border border-border bg-surface/80 p-5 md:grid-cols-3"
        >
          <div className="md:col-span-3">
            <h3 className="text-sm font-bold text-fg">
              Phát Cảnh báo Pop-up (Đích danh USR-XXXXXX hoặc Toàn hệ thống)
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Hiển thị trực tiếp qua nhịp đồng bộ Pulse trên trình duyệt người xem cho tới khi người dùng bấm &quot;Đã hiểu&quot;.
            </p>
          </div>

          <label className="block">
            <span className="text-xs font-medium text-muted">Đối tượng nhận</span>
            <select
              value={warnTargetMode}
              onChange={(e) => setWarnTargetMode(e.target.value === "single" ? "single" : "all")}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
            >
              <option value="all">Toàn bộ người xem (all)</option>
              <option value="single">Đích danh ShortID (USR-XXXXXX)</option>
            </select>
          </label>

          {warnTargetMode === "single" ? (
            <label className="block">
              <span className="text-xs font-medium text-muted">Mã ShortID người dùng</span>
              <input
                required
                value={warnShortId}
                onChange={(e) => setWarnShortId(e.target.value)}
                placeholder="USR-000001"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-xs text-fg outline-none focus:border-brand/60"
              />
            </label>
          ) : (
            <label className="block">
              <span className="text-xs font-medium text-muted">Tiêu đề cảnh báo</span>
              <input
                value={warnTitle}
                onChange={(e) => setWarnTitle(e.target.value)}
                placeholder="Thông báo từ quản trị viên"
                maxLength={100}
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
              />
            </label>
          )}

          <label className="block">
            <span className="text-xs font-medium text-muted">Mức độ hiển thị</span>
            <select
              value={warnSeverity}
              onChange={(e) => setWarnSeverity(e.target.value as WarningSeverity)}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
            >
              <option value="info">Thông tin (info)</option>
              <option value="warning">Cảnh báo (warning)</option>
              <option value="critical">Khẩn cấp (critical)</option>
            </select>
          </label>

          {warnTargetMode === "single" && (
            <label className="block md:col-span-3">
              <span className="text-xs font-medium text-muted">Tiêu đề cảnh báo</span>
              <input
                value={warnTitle}
                onChange={(e) => setWarnTitle(e.target.value)}
                placeholder="Nhắc nhở từ quản trị viên"
                maxLength={100}
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
              />
            </label>
          )}

          <label className="block md:col-span-3">
            <span className="text-xs font-medium text-muted">Nội dung cảnh báo</span>
            <textarea
              required
              rows={3}
              maxLength={400}
              value={warnMessage}
              onChange={(e) => setWarnMessage(e.target.value)}
              placeholder="Nhập nội dung pop-up gửi tới người xem..."
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
            />
          </label>

          <div className="md:col-span-3">
            <button
              type="submit"
              disabled={sendingWarn || !warnMessage.trim()}
              className="rounded-full bg-brand px-5 py-2 text-xs font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
            >
              {sendingWarn ? "Đang phát cảnh báo…" : "Gửi cảnh báo Pop-up ngay"}
            </button>
          </div>
        </form>
      )}

      <section className="space-y-3 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-fg">
              Danh sách Cảnh báo Pop-up đã gửi ({warnings?.length ?? 0})
            </h3>
            <p className="mt-0.5 text-[11px] text-muted">
              Theo dõi mức độ, đối tượng nhận, số lượt bấm &quot;Đã hiểu&quot; và xoá cảnh báo không còn hiệu lực.
            </p>
          </div>
          <button
            type="button"
            disabled={reloading}
            onClick={() => void loadWarnings()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-canvas px-3 text-xs font-semibold text-fg transition hover:border-brand/50 disabled:opacity-45"
          >
            <RefreshIcon width={13} height={13} className={reloading ? "animate-spin" : ""} />
            <span>{reloading ? "Đang tải…" : "Tải lại"}</span>
          </button>
        </div>

        {error ? (
          <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
            {error}
          </p>
        ) : !warnings ? (
          <div className="skeleton h-40 rounded-xl" />
        ) : warnings.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-canvas/50 p-8 text-center text-muted">
            Chưa có cảnh báo pop-up nào được gửi.
          </div>
        ) : (
          <div className="space-y-2.5">
            {warnings.map((w) => {
              const sev = SEVERITY_META[w.severity] ?? SEVERITY_META.warning;
              const ackCount = w.ackedByShortIds?.length ?? 0;
              const isAll = w.targetShortId === "all";
              const isDeleting = deletingId === w.id;

              return (
                <article
                  key={w.id}
                  className={`flex flex-wrap items-start justify-between gap-3 rounded-2xl border bg-canvas/60 p-4 ${sev.borderCls}`}
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${sev.badgeCls}`}>
                        {sev.label}
                      </span>

                      {isAll ? (
                        <span className="rounded-full bg-brand/15 px-2.5 py-0.5 font-mono text-[10px] font-bold text-brand">
                          Toàn hệ thống (all)
                        </span>
                      ) : onOpenUserDrawer ? (
                        <button
                          type="button"
                          onClick={() => onOpenUserDrawer(w.targetShortId)}
                          className="rounded-full border border-brand/35 bg-brand/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-brand transition hover:bg-brand/20"
                        >
                          {w.targetShortId}
                        </button>
                      ) : (
                        <span className="rounded-full bg-chip px-2.5 py-0.5 font-mono text-[10px] font-bold text-fg">
                          {w.targetShortId}
                        </span>
                      )}

                      <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                        Đã hiểu: {ackCount}
                      </span>
                    </div>

                    <p className="text-sm font-bold text-fg">
                      {w.title || "Thông báo từ quản trị viên"}
                    </p>
                    <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted">
                      {w.message}
                    </p>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-muted">
                      <span>
                        Người gửi: <strong className="text-fg">{w.createdBy || "Admin"}</strong>
                      </span>
                      <span>·</span>
                      <span
                        title={w.createdAt ? new Date(w.createdAt).toLocaleString("vi-VN") : undefined}
                        suppressHydrationWarning
                      >
                        {relativeTime(w.createdAt) || w.createdAt}
                      </span>
                    </div>
                  </div>

                  {canDelete && (
                    <button
                      type="button"
                      disabled={Boolean(deletingId)}
                      onClick={() => void handleDeleteWarning(w)}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-[11px] font-semibold text-red-300 transition hover:border-red-400/60 hover:bg-red-500/20 disabled:opacity-45"
                    >
                      <TrashIcon width={13} height={13} />
                      <span>{isDeleting ? "Đang xoá…" : "Xoá cảnh báo"}</span>
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
