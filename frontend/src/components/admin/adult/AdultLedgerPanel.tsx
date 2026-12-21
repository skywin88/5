"use client";

import { Edit3, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import type { AdultLedgerAdminSummary, AdultLedgerEntry, AdultLedgerStatus } from "@/lib/adult-types";

import { AdminApiError } from "../shared/admin-api";
import {
  getAdminAdultLedgerSummary,
  listAdminAdultLedger,
  updateAdminAdultLedgerEntry,
} from "../shared/adult-admin-api";

interface AdultLedgerPanelProps {
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  PENDING: {
    label: "Đang chờ",
    cls: "border-amber-500/40 bg-amber-500/15 text-amber-300",
  },
  APPROVED: {
    label: "Đã duyệt chi",
    cls: "border-sky-500/40 bg-sky-500/15 text-sky-300",
  },
  PAID: {
    label: "Đã chuyển ví",
    cls: "border-emerald-500/40 bg-emerald-500/15 text-emerald-300",
  },
  REJECTED: {
    label: "Từ chối",
    cls: "border-rose-500/40 bg-rose-500/15 text-rose-300",
  },
};

function formatVnd(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString("vi-VN")} ₫`;
}

export function AdultLedgerPanel({
  canEdit,
  round,
  onNotify,
  onRefresh,
}: AdultLedgerPanelProps) {
  const [statusFilter, setStatusFilter] = useState<AdultLedgerStatus | "all">("all");
  const [query, setQuery] = useState("");
  const [entries, setEntries] = useState<AdultLedgerEntry[]>([]);
  const [summary, setSummary] = useState<AdultLedgerAdminSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [editing, setEditing] = useState<AdultLedgerEntry | null>(null);
  const [editAmountVnd, setEditAmountVnd] = useState("");
  const [editProvider, setEditProvider] = useState("");
  const [editAccountNumber, setEditAccountNumber] = useState("");
  const [editAccountHolder, setEditAccountHolder] = useState("");
  const [editNetwork, setEditNetwork] = useState("");
  const [editCoinSymbol, setEditCoinSymbol] = useState("");
  const [editMemoTag, setEditMemoTag] = useState("");
  const [editTxHash, setEditTxHash] = useState("");
  const [editStatus, setEditStatus] = useState<AdultLedgerStatus>("PENDING");
  const [editNote, setEditNote] = useState("");

  const formatLoadError = useCallback((reason: unknown, fallback: string): string => {
    if (reason instanceof AdminApiError) {
      return reason.status === 403
        ? `Không đủ quyền truy cập sổ cái (403): ${reason.message}`
        : reason.message;
    }
    return reason instanceof Error ? reason.message : fallback;
  }, []);

  const loadLedger = useCallback(async () => {
    try {
      const [listRes, sumRes] = await Promise.allSettled([
        listAdminAdultLedger({ status: statusFilter, q: query }),
        getAdminAdultLedgerSummary(),
      ]);
      const errors: string[] = [];
      if (listRes.status === "fulfilled") {
        setEntries(listRes.value);
      } else {
        errors.push(formatLoadError(listRes.reason, "Không tải được danh sách sổ cái."));
      }
      if (sumRes.status === "fulfilled") {
        setSummary(sumRes.value);
      } else {
        errors.push(formatLoadError(sumRes.reason, "Không tải được tổng hợp chi trả."));
      }
      const nextErr = errors.length > 0 ? errors.join(" · ") : null;
      setLoadError(nextErr);
      if (nextErr) onNotify("err", nextErr);
    } finally {
      setLoading(false);
    }
  }, [formatLoadError, onNotify, query, statusFilter]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      const [listRes, sumRes] = await Promise.allSettled([
        listAdminAdultLedger({ status: statusFilter, q: query }),
        getAdminAdultLedgerSummary(),
      ]);
      if (cancelled) return;
      const errors: string[] = [];
      if (listRes.status === "fulfilled") {
        setEntries(listRes.value);
      } else {
        errors.push(formatLoadError(listRes.reason, "Không tải được danh sách sổ cái."));
      }
      if (sumRes.status === "fulfilled") {
        setSummary(sumRes.value);
      } else {
        errors.push(formatLoadError(sumRes.reason, "Không tải được tổng hợp chi trả."));
      }
      setLoadError(errors.length > 0 ? errors.join(" · ") : null);
      setLoading(false);
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [formatLoadError, query, round, statusFilter]);

  const handleAction = useCallback(
    async (id: string | number, status: "APPROVED" | "PAID" | "REJECTED") => {
      if (!canEdit || busyId) return;
      const note =
        status === "REJECTED"
          ? window.prompt("Nhập lý do từ chối chi trả:")?.trim() || "Không đạt điều kiện đối soát"
          : undefined;
      const txHash =
        status === "PAID"
          ? window.prompt("Nhập mã giao dịch (TxHash / Mã bút toán ngân hàng - tuỳ chọn):")?.trim() || undefined
          : undefined;
      setBusyId(String(id));
      try {
        await updateAdminAdultLedgerEntry(id, { status, note, ...(txHash ? { txHash } : {}) });
        onNotify("ok", `Đã cập nhật trạng thái bút toán #${id} → ${status}.`);
        onRefresh();
        await loadLedger();
      } catch (err) {
        onNotify("err", err instanceof Error ? err.message : "Không cập nhật được bút toán.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, loadLedger, onNotify, onRefresh],
  );

  const openEditModal = useCallback((entry: AdultLedgerEntry) => {
    setEditing(entry);
    setEditAmountVnd(String(entry.amountVnd ?? 0));
    setEditProvider(entry.walletProvider ?? "");
    setEditAccountNumber(entry.accountNumber ?? "");
    setEditAccountHolder(entry.accountHolder ?? "");
    setEditNetwork(entry.network ?? "");
    setEditCoinSymbol(entry.coinSymbol ?? "");
    setEditMemoTag(entry.memoTag ?? "");
    setEditTxHash(entry.txHash ?? "");
    setEditStatus(entry.status || "PENDING");
    setEditNote(entry.adminNote || entry.note || "");
  }, []);

  const handleSaveEdit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!editing || !canEdit || busyId) return;
      const parsedAmount = Number.parseInt(editAmountVnd.replace(/\D/g, ""), 10);
      setBusyId(String(editing.id));
      try {
        await updateAdminAdultLedgerEntry(editing.id, {
          status: editStatus,
          note: editNote.trim() || undefined,
          ...(Number.isFinite(parsedAmount) && parsedAmount > 0 ? { amountVnd: parsedAmount } : {}),
          walletProvider: editProvider.trim() || undefined,
          accountNumber: editAccountNumber.trim() || undefined,
          accountHolder: editAccountHolder.trim() || undefined,
          network: editNetwork.trim() || undefined,
          coinSymbol: editCoinSymbol.trim() || undefined,
          memoTag: editMemoTag.trim() || undefined,
          txHash: editTxHash.trim() || undefined,
        });
        onNotify("ok", `Đã lưu chỉnh sửa yêu cầu rút #${editing.id}.`);
        setEditing(null);
        onRefresh();
        await loadLedger();
      } catch (err) {
        onNotify("err", err instanceof Error ? err.message : "Không lưu được chỉnh sửa.");
      } finally {
        setBusyId(null);
      }
    },
    [
      busyId, canEdit, editAccountHolder, editAccountNumber, editAmountVnd, editCoinSymbol,
      editMemoTag, editNetwork, editNote, editProvider, editStatus, editTxHash, editing,
      loadLedger, onNotify, onRefresh,
    ],
  );

  return (
    <div className="space-y-4">
      {loadError && (
        <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
          {loadError}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-border bg-surface/80 p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted">Chờ duyệt</p>
          <p className="mt-1 text-base font-extrabold text-amber-300">
            {formatVnd(summary?.totalPendingVnd ?? 0)}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">{summary?.pendingCount ?? 0} yêu cầu</p>
        </div>
        <div className="rounded-2xl border border-border bg-surface/80 p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted">Đã duyệt chờ chi</p>
          <p className="mt-1 text-base font-extrabold text-sky-300">
            {formatVnd(summary?.totalApprovedVnd ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-surface/80 p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted">Đã thanh toán</p>
          <p className="mt-1 text-base font-extrabold text-emerald-300">
            {formatVnd(summary?.totalPaidVnd ?? 0)}
          </p>
        </div>
        <div className="rounded-2xl border border-border bg-surface/80 p-4">
          <p className="text-[11px] uppercase tracking-wider text-muted">Tổng bút toán</p>
          <p className="mt-1 text-base font-extrabold text-fg">{entries.length}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface/80 p-3">
        <div className="flex flex-wrap gap-1.5">
          {(["all", "PENDING", "APPROVED", "PAID", "REJECTED"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                statusFilter === st
                  ? "bg-brand text-brand-fg"
                  : "border border-border bg-canvas text-muted hover:text-fg"
              }`}
            >
              {st === "all" ? "Tất cả" : st}
            </button>
          ))}
        </div>

        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Tìm theo Uploader hoặc kỳ..."
          className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-brand sm:w-64"
        />
      </div>

      {loading ? (
        <div className="h-44 animate-pulse rounded-2xl bg-surface" />
      ) : entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-xs text-muted">
          Chưa có bút toán thù lao Uploader 18+ nào khớp bộ lọc.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border bg-surface/80">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border text-[11px] uppercase text-muted">
              <tr>
                <th className="px-4 py-3">ID</th>
                <th className="px-4 py-3">Uploader</th>
                <th className="px-4 py-3">Kênh &amp; Tài khoản nhận</th>
                <th className="px-4 py-3">Kỳ</th>
                <th className="px-4 py-3">Lượt xem</th>
                <th className="px-4 py-3">Số tiền / Quy đổi</th>
                <th className="px-4 py-3">Trạng thái &amp; TxHash</th>
                <th className="px-4 py-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {entries.map((entry) => {
                const key = String(entry.id);
                const statusMeta = STATUS_META[entry.status] ?? {
                  label: entry.status,
                  cls: "border-border bg-canvas text-muted",
                };
                const walletSummary = [entry.walletProvider, entry.accountNumber, entry.accountHolder]
                  .filter(Boolean)
                  .join(" · ");
                const isBusy = busyId === key;
                return (
                  <tr key={key} className="hover:bg-canvas/50">
                    <td className="px-4 py-3 font-mono text-[11px] text-muted">#{key}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-fg">
                        {entry.uploaderName || entry.userId}
                      </p>
                      {entry.uploaderHandle && (
                        <p className="text-[11px] text-muted">@{entry.uploaderHandle}</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-chip px-1.5 py-0.5 text-[10px] font-bold text-fg">
                          {entry.payoutMethod === "CRYPTO"
                            ? "Crypto"
                            : entry.payoutMethod === "BANK"
                              ? "Ngân hàng"
                              : "Ví ĐT"}
                        </span>
                        {walletSummary ? (
                          <p className="font-medium text-sky-300">{walletSummary}</p>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </div>
                      {(entry.network || entry.memoTag) && (
                        <p className="mt-0.5 text-[11px] text-muted">
                          {[entry.network, entry.coinSymbol, entry.memoTag ? `Memo: ${entry.memoTag}` : ""]
                            .filter(Boolean)
                            .join(" · ")}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted">{entry.period}</td>
                    <td className="px-4 py-3 text-fg">{(entry.views ?? 0).toLocaleString("vi-VN")}</td>
                    <td className="px-4 py-3">
                      <p className="font-bold text-fg">{formatVnd(entry.amountVnd)}</p>
                      {typeof entry.estimatedCrypto === "number" && entry.estimatedCrypto > 0 && (
                        <p className="text-[11px] font-semibold text-amber-300">
                          ≈ {entry.estimatedCrypto.toFixed(4)} {entry.coinSymbol || "USDT"}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusMeta.cls}`}
                      >
                        {statusMeta.label}
                      </span>
                      {entry.txHash && (
                        <p className="mt-1 font-mono text-[10px] text-emerald-300 break-all">
                          Tx: {entry.txHash}
                        </p>
                      )}
                      {(entry.adminNote || entry.note) && (
                        <p className="mt-1 text-[11px] text-muted">{entry.adminNote || entry.note}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canEdit && (
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditModal(entry)}
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-fg hover:bg-surface-hover disabled:opacity-50"
                          >
                            <Edit3 className="size-3" />
                            <span>Sửa</span>
                          </button>
                          {entry.status === "PENDING" && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleAction(entry.id, "APPROVED")}
                                className="rounded-lg bg-sky-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-sky-500 disabled:opacity-50"
                              >
                                Duyệt chi
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleAction(entry.id, "REJECTED")}
                                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                              >
                                Từ chối
                              </button>
                            </>
                          )}
                          {entry.status === "APPROVED" && (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleAction(entry.id, "PAID")}
                                className="rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                              >
                                Đã chuyển ví
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleAction(entry.id, "REJECTED")}
                                className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                              >
                                Từ chối
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg space-y-3 rounded-2xl border border-border bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-fg">
                Sửa &amp; Đối soát yêu cầu rút #{editing.id}
              </h3>
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="grid size-7 place-items-center rounded-full bg-chip text-muted hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Số tiền (VNĐ)</span>
                <input
                  type="number"
                  value={editAmountVnd}
                  onChange={(e) => setEditAmountVnd(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
                />
              </label>
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Trạng thái</span>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
                >
                  <option value="PENDING">Đang chờ (PENDING)</option>
                  <option value="APPROVED">Đã duyệt (APPROVED)</option>
                  <option value="PAID">Đã chuyển (PAID)</option>
                  <option value="REJECTED">Từ chối (REJECTED)</option>
                </select>
              </label>
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Kênh / Ngân hàng / Sàn</span>
                <input
                  value={editProvider}
                  onChange={(e) => setEditProvider(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
                />
              </label>
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Số TK / Ví / UID</span>
                <input
                  value={editAccountNumber}
                  onChange={(e) => setEditAccountNumber(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
                />
              </label>
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Chủ tài khoản</span>
                <input
                  value={editAccountHolder}
                  onChange={(e) => setEditAccountHolder(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
                />
              </label>
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Mạng &amp; Coin (Crypto)</span>
                <div className="mt-1 flex gap-1.5">
                  <input
                    value={editCoinSymbol}
                    onChange={(e) => setEditCoinSymbol(e.target.value)}
                    placeholder="USDT"
                    className="h-9 w-20 rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
                  />
                  <input
                    value={editNetwork}
                    onChange={(e) => setEditNetwork(e.target.value)}
                    placeholder="TRC20 / BEP20"
                    className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
                  />
                </div>
              </label>
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Memo / Tag</span>
                <input
                  value={editMemoTag}
                  onChange={(e) => setEditMemoTag(e.target.value)}
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
                />
              </label>
              <label className="block text-[11px]">
                <span className="font-semibold text-muted">Mã giao dịch (TxHash)</span>
                <input
                  value={editTxHash}
                  onChange={(e) => setEditTxHash(e.target.value)}
                  placeholder="0x... / Mã bút toán"
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 font-mono text-xs text-fg"
                />
              </label>
            </div>

            <label className="block text-[11px]">
              <span className="font-semibold text-muted">Ghi chú đối soát</span>
              <input
                value={editNote}
                onChange={(e) => setEditNote(e.target.value)}
                className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
              />
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="h-9 rounded-xl border border-border bg-canvas px-4 text-xs font-semibold text-fg"
              >
                Huỷ
              </button>
              <button
                type="submit"
                disabled={Boolean(busyId)}
                className="h-9 rounded-xl bg-brand px-5 text-xs font-bold text-brand-fg hover:brightness-110 disabled:opacity-50"
              >
                {busyId ? "Đang lưu..." : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
