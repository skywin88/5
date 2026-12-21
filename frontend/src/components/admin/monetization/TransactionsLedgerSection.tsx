"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";

import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { createTransaction, patchTransactionStatus } from "../shared/ops-monetization-api";
import {
  formatVnd,
  type PaymentTransaction,
  type TransactionType,
  type VipPlan,
} from "../shared/ops-monetization-types";

interface TransactionsLedgerSectionProps {
  user: AdminAuthUser;
  plans: VipPlan[];
  transactions: PaymentTransaction[];
  onNotify: (kind: "ok" | "err", text: string) => void;
  onMutated: () => void;
}

const TX_BADGES: Record<string, { label: string; cls: string }> = {
  pending: { label: "Chờ duyệt", cls: "bg-amber-500/20 text-amber-300" },
  confirmed: { label: "Đã xác nhận", cls: "bg-emerald-500/20 text-emerald-300" },
  failed: { label: "Thất bại", cls: "bg-red-500/20 text-red-300" },
  refunded: { label: "Hoàn tiền", cls: "bg-sky-500/20 text-sky-300" },
};

const FILTER_TABS = [
  ["all", "Tất cả"],
  ["pending", "Chờ duyệt"],
  ["confirmed", "Đã xác nhận"],
  ["failed", "Thất bại"],
  ["refunded", "Hoàn tiền"],
] as const;

export function TransactionsLedgerSection({
  user,
  plans,
  transactions,
  onNotify,
  onMutated,
}: TransactionsLedgerSectionProps) {
  const [shortId, setShortId] = useState("");
  const [planCode, setPlanCode] = useState(plans[0]?.code ?? "vip-30d");
  const [durationDays, setDurationDays] = useState(plans[0]?.durationDays ?? 30);
  const [amountVnd, setAmountVnd] = useState(plans[0]?.priceVnd ?? 49000);
  const [txType, setTxType] = useState<TransactionType>("bank_transfer");
  const [referenceCode, setReferenceCode] = useState("");
  const [status, setStatus] = useState<"pending" | "confirmed">("pending");
  const [note, setNote] = useState("");
  const [creating, setCreating] = useState(false);

  const [filter, setFilter] = useState<"all" | "pending" | "confirmed" | "failed" | "refunded">("all");
  const [busyId, setBusyId] = useState<string | null>(null);

  const canCreate = hasAdminPerm(user, "users", "create");
  const canEdit = hasAdminPerm(user, "users", "edit");

  const handlePlanChange = useCallback(
    (nextCode: string) => {
      setPlanCode(nextCode);
      const found = plans.find((p) => p.code === nextCode);
      if (found) {
        setAmountVnd(found.priceVnd);
        setDurationDays(found.durationDays);
      }
    },
    [plans],
  );

  const handleCreate = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || creating) return;
      const cleanId = shortId.trim().toUpperCase();
      if (!cleanId) {
        onNotify("err", "Vui lòng nhập ShortID người dùng (ví dụ USR-XXXXXX).");
        return;
      }
      setCreating(true);
      try {
        const created = await createTransaction({
          userShortId: cleanId,
          planCode: planCode.trim() || "vip-30d",
          durationDays: Math.max(1, Math.round(Number(durationDays) || 30)),
          amountVnd: Math.max(0, Math.round(Number(amountVnd) || 0)),
          type: txType,
          referenceCode: referenceCode.trim() || undefined,
          status,
          note: note.trim() || undefined,
        });
        onNotify(
          "ok",
          created.status === "confirmed"
            ? `Đã ghi nhận giao dịch & cấp VIP ${created.durationDays} ngày cho ${cleanId}.`
            : `Đã tạo giao dịch chờ duyệt cho ${cleanId}.`,
        );
        setShortId("");
        setReferenceCode("");
        setNote("");
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tạo được giao dịch.");
      } finally {
        setCreating(false);
      }
    },
    [amountVnd, canCreate, creating, durationDays, note, onMutated, onNotify, planCode, referenceCode, shortId, status, txType],
  );

  const handlePatch = useCallback(
    async (tx: PaymentTransaction, nextStatus: "confirmed" | "failed" | "refunded") => {
      if (!canEdit || busyId) return;
      setBusyId(tx.id);
      try {
        await patchTransactionStatus(tx.id, { status: nextStatus });
        const label =
          nextStatus === "confirmed"
            ? "Đã xác nhận thanh toán & cấp VIP"
            : nextStatus === "refunded"
              ? "Đã chuyển trạng thái hoàn tiền"
              : "Đã đánh dấu giao dịch thất bại";
        onNotify("ok", `${label} (${tx.userShortId || tx.id}).`);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được giao dịch.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, onMutated, onNotify],
  );

  const filtered = useMemo(() => {
    if (filter === "all") return transactions;
    return transactions.filter((t) => t.status === filter);
  }, [filter, transactions]);

  return (
    <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-fg">Sổ Giao dịch Thanh toán ({transactions.length})</h3>
          <p className="text-xs text-muted">
            Tạo đơn thủ công, đối soát chuyển khoản và kích hoạt VIP tức thì.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {FILTER_TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                filter === id ? "bg-brand text-brand-fg" : "bg-chip text-muted hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {canCreate && (
        <form
          onSubmit={handleCreate}
          className="grid gap-2.5 rounded-xl border border-border bg-canvas/60 p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-9"
        >
          <input required value={shortId} onChange={(e) => setShortId(e.target.value)} placeholder="USR-XXXXXX" className="rounded-xl border border-border bg-surface px-3 py-2 font-mono uppercase text-fg" />
          {plans.length > 0 ? (
            <select value={planCode} onChange={(e) => handlePlanChange(e.target.value)} className="rounded-xl border border-border bg-surface px-3 py-2 text-fg">
              {plans.map((p) => (
                <option key={p.id} value={p.code}>{p.name}</option>
              ))}
            </select>
          ) : (
            <input value={planCode} onChange={(e) => setPlanCode(e.target.value)} placeholder="Mã gói" className="rounded-xl border border-border bg-surface px-3 py-2 font-mono text-fg" />
          )}
          <input type="number" min={1} max={3650} value={durationDays} onChange={(e) => setDurationDays(Number(e.target.value))} placeholder="Số ngày" title="Số ngày VIP" className="rounded-xl border border-border bg-surface px-3 py-2 text-fg" />
          <input type="number" min={0} step={1000} value={amountVnd} onChange={(e) => setAmountVnd(Number(e.target.value))} placeholder="Số tiền" className="rounded-xl border border-border bg-surface px-3 py-2 text-fg" />
          <select value={txType} onChange={(e) => setTxType(e.target.value as TransactionType)} className="rounded-xl border border-border bg-surface px-3 py-2 text-fg">
            <option value="bank_transfer">Chuyển khoản</option>
            <option value="momo">MoMo</option>
            <option value="zalopay">ZaloPay</option>
            <option value="card">Thẻ</option>
            <option value="giftcode">Giftcode</option>
            <option value="manual">Thủ công</option>
          </select>
          <input value={referenceCode} onChange={(e) => setReferenceCode(e.target.value)} placeholder="Mã tham chiếu" className="rounded-xl border border-border bg-surface px-3 py-2 text-fg" />
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú" className="rounded-xl border border-border bg-surface px-3 py-2 text-fg" />
          <select value={status} onChange={(e) => setStatus(e.target.value as "pending" | "confirmed")} className="rounded-xl border border-border bg-surface px-3 py-2 text-fg">
            <option value="pending">Chờ duyệt</option>
            <option value="confirmed">Xác nhận ngay</option>
          </select>
          <button type="submit" disabled={creating} className="rounded-xl bg-brand px-3 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45">
            {creating ? "Đang tạo…" : "+ Tạo GD"}
          </button>
        </form>
      )}

      {filtered.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted">
          Không có giao dịch nào khớp bộ lọc.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-canvas/60">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-border bg-surface text-[11px] uppercase text-muted">
              <tr>
                <th className="px-3.5 py-2.5">Người dùng</th>
                <th className="px-3.5 py-2.5">Gói / Số tiền</th>
                <th className="px-3.5 py-2.5">Kênh / Tham chiếu</th>
                <th className="px-3.5 py-2.5">Trạng thái</th>
                <th className="px-3.5 py-2.5">Thời gian</th>
                <th className="px-3.5 py-2.5 text-right">Xử lý</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.map((tx) => {
                const badge = TX_BADGES[tx.status] ?? { label: tx.status, cls: "bg-chip text-muted" };
                return (
                  <tr key={tx.id} className="hover:bg-surface-hover/40">
                    <td className="px-3.5 py-2.5">
                      <span className="font-mono font-bold text-brand">{tx.userShortId || "—"}</span>
                      {tx.userName && <p className="text-[11px] text-muted">{tx.userName}</p>}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <p className="font-semibold text-fg">
                        {tx.planCode} <span className="font-normal text-muted">({tx.durationDays}n)</span>
                      </p>
                      <p className="font-mono text-[11px] text-brand">{formatVnd(tx.amountVnd)}</p>
                    </td>
                    <td className="px-3.5 py-2.5 text-muted">
                      <span className="text-fg">{tx.type || "manual"}</span>
                      {tx.referenceCode && <p className="font-mono text-[10px]">{tx.referenceCode}</p>}
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                        {badge.label}
                      </span>
                    </td>
                    <td className="px-3.5 py-2.5 text-muted" suppressHydrationWarning>
                      {relativeTime(tx.createdAt) ?? tx.createdAt}
                    </td>
                    <td className="px-3.5 py-2.5 text-right">
                      {canEdit && (
                        <div className="inline-flex flex-wrap justify-end gap-1.5">
                          {(tx.status === "pending" || tx.status === "failed") && (
                            <button type="button" disabled={busyId === tx.id} onClick={() => void handlePatch(tx, "confirmed")} className="rounded-full bg-emerald-500/20 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/30">
                              Xác nhận &amp; Cấp VIP
                            </button>
                          )}
                          {tx.status === "pending" && (
                            <button type="button" disabled={busyId === tx.id} onClick={() => void handlePatch(tx, "failed")} className="rounded-full bg-red-500/15 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/25">
                              Thất bại
                            </button>
                          )}
                          {tx.status === "confirmed" && (
                            <button type="button" disabled={busyId === tx.id} onClick={() => void handlePatch(tx, "refunded")} className="rounded-full bg-sky-500/15 px-2.5 py-1 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/25">
                              Hoàn tiền
                            </button>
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
    </section>
  );
}
