"use client";

import { Ban, Check, FileWarning, Flag, Plus, Trash2, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import type {
  AdultReportItem,
  BannedTermItem,
  BlockedHashItem,
  TakedownRequestItem,
} from "@/lib/adult-types";

import { AdminApiError } from "../shared/admin-api";
import {
  addBannedTerm,
  addBlockedHash,
  deleteBannedTerm,
  deleteBlockedHash,
  handleTakedownRequest,
  listAdultReports,
  listBannedTerms,
  listBlockedHashes,
  listTakedownRequests,
  resolveAdultReport,
} from "../shared/adult-admin-api";

interface AdultSafetyPanelProps {
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

type SafetySubSection = "reports" | "takedowns" | "hashes" | "terms";

export function AdultSafetyPanel({ canEdit, round, onNotify, onRefresh }: AdultSafetyPanelProps) {
  const [section, setSection] = useState<SafetySubSection>("reports");
  const [reports, setReports] = useState<AdultReportItem[]>([]);
  const [takedowns, setTakedowns] = useState<TakedownRequestItem[]>([]);
  const [hashes, setHashes] = useState<BlockedHashItem[]>([]);
  const [terms, setTerms] = useState<BannedTermItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [newHash, setNewHash] = useState("");
  const [newHashReason, setNewHashReason] = useState("");

  const [newTerm, setNewTerm] = useState("");
  const [newTermMode, setNewTermMode] = useState<"contains" | "exact" | "regex">("contains");
  const [newTermSeverity, setNewTermSeverity] = useState<"block" | "flag">("block");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [repRes, tdRes, hashRes, termRes] = await Promise.all([
          listAdultReports().catch(() => []),
          listTakedownRequests().catch(() => []),
          listBlockedHashes().catch(() => []),
          listBannedTerms().catch(() => []),
        ]);
        if (cancelled) return;
        // Uu tien bao cao open va moi nhat len dau.
        const sortedReports = [...repRes].sort((a, b) => {
          if (a.status === "open" && b.status !== "open") return -1;
          if (a.status !== "open" && b.status === "open") return 1;
          return b.createdAt.localeCompare(a.createdAt);
        });
        setReports(sortedReports);
        setTakedowns(tdRes);
        setHashes(hashRes);
        setTerms(termRes);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const handleAddHash = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!canEdit || !newHash.trim()) return;
      try {
        await addBlockedHash(newHash.trim().toLowerCase(), newHashReason.trim());
        onNotify("ok", "Đã thêm mã băm SHA-256 vào danh sách chặn.");
        setNewHash("");
        setNewHashReason("");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không thêm được SHA-256.");
      }
    },
    [canEdit, newHash, newHashReason, onNotify, onRefresh],
  );

  const handleAddTerm = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!canEdit || !newTerm.trim()) return;
      try {
        await addBannedTerm({
          term: newTerm.trim(),
          matchMode: newTermMode,
          severity: newTermSeverity,
        });
        onNotify("ok", `Đã thêm từ khoá cấm "${newTerm.trim()}".`);
        setNewTerm("");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không thêm được từ khoá.");
      }
    },
    [canEdit, newTerm, newTermMode, newTermSeverity, onNotify, onRefresh],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["reports", `Báo cáo vi phạm (${reports.filter((r) => r.status === "open").length})`, Flag],
            [
              "takedowns",
              `Yêu cầu gỡ bỏ (${takedowns.filter((t) => t.status === "open").length})`,
              FileWarning,
            ],
            ["hashes", `SHA-256 chặn (${hashes.length})`, Ban],
            ["terms", `Từ khoá cấm (${terms.length})`, Ban],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setSection(id)}
            className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition ${
              section === id
                ? "bg-brand text-brand-fg"
                : "border border-border bg-surface text-muted hover:text-fg"
            }`}
          >
            <Icon className="size-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="skeleton h-40 rounded-2xl" />
      ) : section === "reports" ? (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface/80">
          {reports.length === 0 ? (
            <p className="p-8 text-center text-xs text-muted">Không có báo cáo nào.</p>
          ) : (
            reports.map((rep) => (
              <div
                key={String(rep.id)}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-400">
                      {rep.reasonCode}
                    </span>
                    <span className="text-xs font-bold text-fg">
                      {rep.targetType} #{rep.targetId}
                    </span>
                    <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted">
                      {rep.status}
                    </span>
                  </div>
                  <p className="text-xs text-muted">{rep.detail || "(Không có mô tả thêm)"}</p>
                </div>
                {canEdit && rep.status === "open" && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void resolveAdultReport(rep.id, { status: "resolved" })
                          .then(() => {
                            onNotify("ok", "Đã đánh dấu xử lý báo cáo.");
                            onRefresh();
                          })
                          .catch(() => onNotify("err", "Lỗi cập nhật báo cáo."))
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      <Check className="size-3.5" /> Đã xử lý
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void resolveAdultReport(rep.id, { status: "dismissed" })
                          .then(() => {
                            onNotify("ok", "Đã bỏ qua báo cáo.");
                            onRefresh();
                          })
                          .catch(() => onNotify("err", "Lỗi cập nhật báo cáo."))
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-[11px] text-muted"
                    >
                      <X className="size-3.5" /> Bỏ qua
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : section === "takedowns" ? (
        <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface/80">
          {takedowns.length === 0 ? (
            <p className="p-8 text-center text-xs text-muted">Không có yêu cầu gỡ bỏ nào.</p>
          ) : (
            takedowns.map((td) => (
              <div
                key={String(td.id)}
                className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-fg">
                      #{td.id} · {td.reason || td.claimType}
                    </span>
                    <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-muted">
                      {td.status}
                    </span>
                  </div>
                  <p className="text-xs text-brand">
                    {td.targetUrl || td.evidenceUrl} · Email: {td.contactEmail || td.requesterEmail}
                  </p>
                  <p className="text-xs text-muted">{td.proofText || td.description}</p>
                </div>
                {canEdit && td.status === "open" && (
                  <div className="flex shrink-0 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleTakedownRequest(td.id, { status: "approved" })
                          .then(() => {
                            onNotify("ok", `Đã duyệt gỡ bỏ yêu cầu #${td.id}.`);
                            onRefresh();
                          })
                          .catch(() => onNotify("err", "Lỗi xử lý yêu cầu gỡ bỏ."))
                      }
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white"
                    >
                      Chấp nhận & Gỡ
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleTakedownRequest(td.id, { status: "rejected" })
                          .then(() => {
                            onNotify("ok", `Đã từ chối yêu cầu #${td.id}.`);
                            onRefresh();
                          })
                          .catch(() => onNotify("err", "Lỗi xử lý yêu cầu gỡ bỏ."))
                      }
                      className="rounded-lg border border-border px-3 py-1.5 text-[11px] text-muted"
                    >
                      Từ chối
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      ) : section === "hashes" ? (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={handleAddHash}
              className="flex flex-wrap gap-2 rounded-2xl border border-border bg-surface/80 p-4"
            >
              <input
                type="text"
                required
                minLength={64}
                maxLength={64}
                value={newHash}
                onChange={(e) => setNewHash(e.target.value)}
                placeholder="SHA-256 hash (64 ký tự hex)"
                className="h-9 min-w-64 flex-1 rounded-xl border border-border bg-canvas px-3 font-mono text-xs text-fg"
              />
              <input
                type="text"
                value={newHashReason}
                onChange={(e) => setNewHashReason(e.target.value)}
                placeholder="Lý do chặn..."
                className="h-9 w-56 rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
              />
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg"
              >
                <Plus className="size-3.5" /> Thêm Hash
              </button>
            </form>
          )}
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface/80">
            {hashes.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted">Chưa có SHA-256 nào bị chặn.</p>
            ) : (
              hashes.map((h) => (
                <div key={h.sha256Hash} className="flex items-center justify-between gap-3 p-3.5">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-semibold text-fg">
                      {h.sha256Hash}
                    </p>
                    <p className="text-[11px] text-muted">
                      {h.reason || "Chặn vi phạm"} · Bởi {h.addedBy}
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        void deleteBlockedHash(h.sha256Hash)
                          .then(() => {
                            onNotify("ok", "Đã gỡ hash khỏi danh sách chặn.");
                            onRefresh();
                          })
                          .catch(() => onNotify("err", "Không xoá được hash."))
                      }
                      className="text-rose-400 hover:text-rose-300"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {canEdit && (
            <form
              onSubmit={handleAddTerm}
              className="flex flex-wrap gap-2 rounded-2xl border border-border bg-surface/80 p-4"
            >
              <input
                type="text"
                required
                value={newTerm}
                onChange={(e) => setNewTerm(e.target.value)}
                placeholder="Từ khoá hoặc mẫu regex cấm..."
                className="h-9 min-w-52 flex-1 rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
              />
              <select
                value={newTermMode}
                onChange={(e) => setNewTermMode(e.target.value as "contains" | "exact" | "regex")}
                className="h-9 rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
              >
                <option value="contains">Chứa chuỗi</option>
                <option value="exact">Khớp chính xác</option>
                <option value="regex">Regex</option>
              </select>
              <select
                value={newTermSeverity}
                onChange={(e) => setNewTermSeverity(e.target.value as "block" | "flag")}
                className="h-9 rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
              >
                <option value="block">Chặn tuyệt đối</option>
                <option value="flag">Cắm cờ duyệt</option>
              </select>
              <button
                type="submit"
                className="inline-flex h-9 items-center gap-1 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg"
              >
                <Plus className="size-3.5" /> Thêm từ cấm
              </button>
            </form>
          )}
          <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface/80">
            {terms.length === 0 ? (
              <p className="p-6 text-center text-xs text-muted">Chưa có từ khoá cấm nào.</p>
            ) : (
              terms.map((t) => (
                <div key={String(t.id)} className="flex items-center justify-between gap-3 p-3.5">
                  <div>
                    <p className="text-xs font-bold text-fg">{t.term}</p>
                    <p className="text-[11px] text-muted">
                      Chế độ: {t.matchMode} · Mức độ: {t.severity}
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() =>
                        void deleteBannedTerm(t.id)
                          .then(() => {
                            onNotify("ok", "Đã xoá từ khoá cấm.");
                            onRefresh();
                          })
                          .catch(() => onNotify("err", "Không xoá được từ khoá."))
                      }
                      className="text-rose-400 hover:text-rose-300"
                    >
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
