"use client";

import { BadgeCheck, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import type { UploaderApplicationSummary } from "@/lib/adult-types";

import { AdminApiError } from "../shared/admin-api";
import type { AdminAuthUser } from "../shared/admin-types";
import {
  approveUploaderApp,
  listAdminUploaderApps,
  rejectUploaderApp,
  revokeUploaderApp,
} from "../shared/adult-admin-api";
import { useConfirmAction } from "../shared/useConfirmAction";

interface AdultUploadersPanelProps {
  user: AdminAuthUser;
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function AdultUploadersPanel({
  canEdit,
  round,
  onNotify,
  onRefresh,
}: AdultUploadersPanelProps) {
  const [statusFilter, setStatusFilter] = useState("pending");
  const [apps, setApps] = useState<UploaderApplicationSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const confirmRevoke = useConfirmAction<string>();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const list = await listAdminUploaderApps(statusFilter);
        if (!cancelled) setApps(list);
      } catch (err) {
        if (!cancelled) {
          onNotify(
            "err",
            err instanceof AdminApiError ? err.message : "Không tải được hồ sơ Uploader.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [onNotify, round, statusFilter]);

  const handleApprove = useCallback(
    async (app: UploaderApplicationSummary, trusted: boolean) => {
      if (!canEdit) return;
      try {
        await approveUploaderApp(app.id, trusted);
        onNotify(
          "ok",
          trusted
            ? `Đã duyệt Trusted Uploader cho ${app.email}.`
            : `Đã duyệt Uploader cho ${app.email}.`,
        );
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không duyệt được hồ sơ.");
      }
    },
    [canEdit, onNotify, onRefresh],
  );

  const handleReject = useCallback(async () => {
    if (!canEdit || !rejectingId) return;
    if (!rejectReason.trim()) {
      onNotify("err", "Vui lòng nhập lý do từ chối hồ sơ.");
      return;
    }
    try {
      await rejectUploaderApp(rejectingId, rejectReason.trim());
      onNotify("ok", "Đã từ chối hồ sơ Uploader.");
      setRejectingId(null);
      setRejectReason("");
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không từ chối được hồ sơ.");
    }
  }, [canEdit, onNotify, onRefresh, rejectReason, rejectingId]);

  const handleRevoke = useCallback(
    (app: UploaderApplicationSummary) => {
      if (!canEdit) return;
      confirmRevoke.armOrConfirm(String(app.id), async () => {
        try {
          await revokeUploaderApp(app.id, "Thu hồi quyền & ẩn toàn bộ video");
          onNotify("ok", `Đã thu hồi quyền và ẩn toàn bộ video của ${app.email}.`);
          onRefresh();
        } catch (err) {
          onNotify(
            "err",
            err instanceof AdminApiError ? err.message : "Không thu hồi được quyền uploader.",
          );
        }
      });
    },
    [canEdit, confirmRevoke, onNotify, onRefresh],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {[
          ["pending", "Chờ thẩm định"],
          ["approved", "Đã duyệt"],
          ["rejected", "Từ chối"],
          ["revoked", "Đã thu hồi"],
          ["all", "Tất cả"],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setStatusFilter(id)}
            className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              statusFilter === id
                ? "bg-brand text-brand-fg"
                : "border border-border bg-surface text-muted hover:text-fg"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-surface/80">
        {loading ? (
          <div className="skeleton m-4 h-32 rounded-xl" />
        ) : apps.length === 0 ? (
          <p className="p-8 text-center text-xs text-muted">Không có hồ sơ Uploader nào.</p>
        ) : (
          <div className="divide-y divide-border">
            {apps.map((app) => {
              const idKey = String(app.id);
              return (
                <div key={idKey} className="space-y-3 p-4">
                  <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-fg">
                          {app.fullName || app.userId}
                        </span>
                        <span className="rounded border border-border px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                          {app.status}
                        </span>
                        {app.trustedUploader && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                            <ShieldCheck className="size-3" /> Trusted
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-muted">
                        User: {app.userId} · Email: {app.email}
                      </p>
                      {app.rejectReason && (
                        <p className="text-xs text-rose-400">Lý do: {app.rejectReason}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canEdit && app.status !== "approved" && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleApprove(app, false)}
                            className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500"
                          >
                            <BadgeCheck className="size-3.5" />
                            <span>Duyệt</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApprove(app, true)}
                            className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-sky-500"
                          >
                            <ShieldCheck className="size-3.5" />
                            <span>Duyệt Trusted</span>
                          </button>
                        </>
                      )}

                      {canEdit && app.status === "pending" && (
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingId(idKey);
                            setRejectReason("");
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 px-2.5 py-1.5 text-[11px] font-semibold text-rose-400"
                        >
                          <X className="size-3.5" />
                          <span>Từ chối</span>
                        </button>
                      )}

                      {canEdit && app.status === "approved" && (
                        <button
                          type="button"
                          onClick={() => handleRevoke(app)}
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-bold ${
                            confirmRevoke.armedId === idKey
                              ? "border-red-500 bg-red-600 text-white"
                              : "border-red-500/40 text-red-400"
                          }`}
                        >
                          <ShieldAlert className="size-3.5" />
                          <span>
                            {confirmRevoke.armedId === idKey
                              ? "Xác nhận thu hồi & ẩn video?"
                              : "Thu hồi quyền (1-click)"}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {rejectingId === idKey && (
                    <div className="flex flex-wrap gap-2 rounded-xl border border-border bg-canvas/80 p-3">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Lý do từ chối hồ sơ Uploader..."
                        className="h-9 min-w-52 flex-1 rounded-lg border border-border bg-surface px-3 text-xs text-fg"
                      />
                      <button
                        type="button"
                        onClick={() => void handleReject()}
                        className="h-9 rounded-lg bg-rose-600 px-4 text-xs font-bold text-white"
                      >
                        Xác nhận từ chối
                      </button>
                      <button
                        type="button"
                        onClick={() => setRejectingId(null)}
                        className="h-9 rounded-lg border border-border px-3 text-xs text-muted"
                      >
                        Huỷ
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
