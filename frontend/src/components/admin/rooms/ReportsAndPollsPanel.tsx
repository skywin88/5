"use client";

import { useCallback, useEffect, useState } from "react";

import { TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import {
  deleteErrorReport,
  listErrorReports,
  patchErrorReport,
} from "../shared/community-api";
import type { ErrorReportItem, ErrorReportStatus } from "../shared/community-types";
import { MovieRatingsSection } from "./MovieRatingsSection";
import { PollsBuilderSection } from "./PollsBuilderSection";

interface ReportsAndPollsPanelProps {
  user: AdminAuthUser;
  round: number;
  mode: "reports" | "polls";
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

const REPORT_STATUS_TABS: ReadonlyArray<readonly ["all" | ErrorReportStatus, string]> = [
  ["all", "Tất cả"],
  ["open", "Mới mở"],
  ["investigating", "Đang kiểm tra"],
  ["resolved", "Đã khắc phục"],
  ["rejected", "Từ chối"],
];

const CATEGORY_LABELS: Record<string, string> = {
  audio: "Lỗi âm thanh",
  subtitle: "Lỗi phụ đề",
  video: "Lỗi hình ảnh",
  broken: "Link hỏng",
  other: "Lỗi khác",
};

function ReportBadge({ status }: { status: ErrorReportStatus }) {
  if (status === "resolved") {
    return (
      <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
        Đã khắc phục
      </span>
    );
  }
  if (status === "investigating") {
    return (
      <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
        Đang kiểm tra
      </span>
    );
  }
  if (status === "rejected") {
    return (
      <span className="rounded-full bg-chip px-2.5 py-0.5 text-[10px] font-semibold text-muted">
        Từ chối
      </span>
    );
  }
  return (
    <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-[10px] font-bold text-red-300">
      Mới mở
    </span>
  );
}

export function ReportsAndPollsPanel({
  user,
  round,
  mode,
  onNotify,
  onRefresh,
}: ReportsAndPollsPanelProps) {
  const [statusFilter, setStatusFilter] = useState<"all" | ErrorReportStatus>("all");
  const [reports, setReports] = useState<ErrorReportItem[] | null>(null);
  const [reportsError, setReportsError] = useState<string | null>(null);
  const [draftEdits, setDraftEdits] = useState<
    Record<string, { status: ErrorReportStatus; adminNote: string }>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteReportId, setConfirmDeleteReportId] = useState<string | null>(null);

  const canEdit = hasAdminPerm(user, "rooms", "edit");
  const canDelete = hasAdminPerm(user, "rooms", "delete");

  useEffect(() => {
    if (mode !== "reports") return;
    let cancelled = false;
    async function loadReports() {
      try {
        const list = await listErrorReports(statusFilter);
        if (cancelled) return;
        setReports(list);
        setReportsError(null);
      } catch (err) {
        if (!cancelled) {
          setReportsError(err instanceof Error ? err.message : "Không tải được hộp thư báo lỗi.");
        }
      }
    }
    void loadReports();
    return () => {
      cancelled = true;
    };
  }, [mode, round, statusFilter]);

  const setReportDraft = useCallback(
    (item: ErrorReportItem, patch: Partial<{ status: ErrorReportStatus; adminNote: string }>) => {
      setDraftEdits((prev) => {
        const cur = prev[item.id] ?? { status: item.status, adminNote: item.adminNote ?? "" };
        return { ...prev, [item.id]: { ...cur, ...patch } };
      });
    },
    [],
  );

  const handleSaveReport = useCallback(
    async (item: ErrorReportItem) => {
      if (!canEdit || busyId) return;
      const draft = draftEdits[item.id] ?? { status: item.status, adminNote: item.adminNote ?? "" };
      setBusyId(item.id);
      try {
        const updated = await patchErrorReport(item.id, {
          status: draft.status,
          adminNote: draft.adminNote.trim(),
        });
        setReports((prev) => {
          const next = (prev ?? []).map((r) => (r.id === item.id ? updated : r));
          return statusFilter !== "all" ? next.filter((r) => r.status === statusFilter) : next;
        });
        setDraftEdits((prev) => {
          const copy = { ...prev };
          delete copy[item.id];
          return copy;
        });
        onNotify("ok", `Đã cập nhật trạng thái báo lỗi phim ${item.movieName || item.slug}.`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được xử lý báo lỗi.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, draftEdits, onNotify, onRefresh, statusFilter],
  );

  const handleDeleteReport = useCallback(
    async (id: string) => {
      if (!canDelete || busyId) return;
      if (confirmDeleteReportId !== id) {
        setConfirmDeleteReportId(id);
        return;
      }
      setBusyId(id);
      try {
        await deleteErrorReport(id);
        setReports((prev) => (prev ?? []).filter((r) => r.id !== id));
        setConfirmDeleteReportId(null);
        onNotify("ok", "Đã xoá báo lỗi.");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được báo lỗi.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canDelete, confirmDeleteReportId, onNotify, onRefresh],
  );

  if (mode === "polls") {
    return (
      <PollsBuilderSection user={user} round={round} onNotify={onNotify} onRefresh={onRefresh} />
    );
  }

  return (
    <div className="space-y-6 text-xs">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4">
          <div>
            <h3 className="text-sm font-bold text-fg">Hộp thư Báo lỗi Link & Tập phim</h3>
            <p className="mt-0.5 text-muted">
              Theo dõi sự cố phát video từ người xem và ghi chú tiến độ khắc phục.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {REPORT_STATUS_TABS.map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setStatusFilter(id)}
                className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                  statusFilter === id
                    ? "bg-chip-active text-chip-active-fg"
                    : "bg-chip text-muted hover:text-fg"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {reportsError ? (
          <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
            {reportsError}
          </p>
        ) : !reports ? (
          <div className="skeleton h-40 rounded-2xl" />
        ) : reports.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-muted">
            Không có báo cáo lỗi nào trong trạng thái này.
          </div>
        ) : (
          <div className="space-y-3">
            {reports.map((item) => {
              const draft = draftEdits[item.id] ?? {
                status: item.status,
                adminNote: item.adminNote ?? "",
              };
              const isBusy = busyId === item.id;
              return (
                <article
                  key={item.id}
                  className="space-y-3 rounded-2xl border border-border bg-surface/85 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <ReportBadge status={item.status} />
                        <span className="rounded-full bg-brand/15 px-2.5 py-0.5 text-[10px] font-bold text-brand">
                          {CATEGORY_LABELS[item.category] ?? item.category ?? "Lỗi phát"}
                        </span>
                        <span className="font-bold text-fg">{item.movieName || item.slug}</span>
                        <span className="text-[11px] text-muted">
                          {item.provider}
                          {item.episodeName ? ` · Tập ${item.episodeName}` : ""} · Server #
                          {item.serverIndex + 1}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted">
                        Người báo: <strong className="text-fg">{item.reporterName}</strong>{" "}
                        {item.reporterShortId ? `(${item.reporterShortId})` : ""}{" "}
                        {item.reporterIp ? `· IP ${item.reporterIp}` : ""} ·{" "}
                        <span suppressHydrationWarning>
                          {relativeTime(item.createdAt) ?? item.createdAt}
                        </span>
                      </p>
                    </div>

                    {canDelete && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onMouseLeave={() => setConfirmDeleteReportId(null)}
                        onClick={() => void handleDeleteReport(item.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
                          confirmDeleteReportId === item.id
                            ? "bg-red-600 text-white"
                            : "border border-border bg-canvas text-muted hover:border-red-500/40 hover:text-red-400"
                        }`}
                      >
                        <TrashIcon width={12} height={12} />
                        <span>{confirmDeleteReportId === item.id ? "Xoá?" : "Xoá"}</span>
                      </button>
                    )}
                  </div>

                  {item.description && (
                    <p className="rounded-xl border border-border/70 bg-canvas/45 px-3 py-2 text-fg/90">
                      {item.description}
                    </p>
                  )}

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={draft.status}
                        onChange={(e) =>
                          setReportDraft(item, { status: e.target.value as ErrorReportStatus })
                        }
                        className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                      >
                        <option value="open">Mới mở (open)</option>
                        <option value="investigating">Đang kiểm tra (investigating)</option>
                        <option value="resolved">Đã khắc phục (resolved)</option>
                        <option value="rejected">Từ chối (rejected)</option>
                      </select>
                      <input
                        value={draft.adminNote}
                        maxLength={240}
                        onChange={(e) => setReportDraft(item, { adminNote: e.target.value })}
                        placeholder="Ghi chú hướng xử lý của Admin..."
                        className="min-w-[200px] flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
                      />
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveReport(item)}
                        className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                      >
                        {isBusy ? "Đang lưu…" : "Lưu xử lý"}
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <MovieRatingsSection
        canDelete={canDelete}
        round={round}
        onNotify={onNotify}
        onRefresh={onRefresh}
      />
    </div>
  );
}
