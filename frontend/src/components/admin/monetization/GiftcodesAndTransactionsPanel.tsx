"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import {
  createGiftcode,
  deleteGiftcode,
  getMonetizationOverview,
  patchTransactionStatus,
  toggleGiftcodeActive,
} from "../shared/ops-monetization-api";
import {
  formatVnd,
  type GiftcodeEntry,
  type GiftcodeRedemption,
  type PaymentTransaction,
  type VipPlan,
} from "../shared/ops-monetization-types";
import { TransactionsLedgerSection } from "./TransactionsLedgerSection";

interface GiftcodesAndTransactionsPanelProps {
  user: AdminAuthUser;
  plans: VipPlan[];
  giftcodes: GiftcodeEntry[];
  redemptions?: GiftcodeRedemption[];
  transactions: PaymentTransaction[];
  onNotify: (kind: "ok" | "err", text: string) => void;
  onMutated: () => void;
}

const INPUT_CLS = "mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg";

export function GiftcodesAndTransactionsPanel({
  user,
  plans,
  giftcodes,
  redemptions,
  transactions,
  onNotify,
  onMutated,
}: GiftcodesAndTransactionsPanelProps) {
  const [gcCode, setGcCode] = useState("");
  const [gcPrefix, setGcPrefix] = useState("VUAPHIM");
  const [gcPlanCode, setGcPlanCode] = useState(plans[0]?.code ?? "vip-30d");
  const [gcDays, setGcDays] = useState(plans[0]?.durationDays ?? 30);
  const [gcMaxUses, setGcMaxUses] = useState(1);
  const [gcCount, setGcCount] = useState(1);
  const [gcExpiresAt, setGcExpiresAt] = useState("");
  const [gcNote, setGcNote] = useState("");
  const [creatingGc, setCreatingGc] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [fetchedRedemptions, setFetchedRedemptions] = useState<GiftcodeRedemption[]>([]);
  const [orderFilter, setOrderFilter] = useState<"pending" | "all">("pending");

  const canCreate = hasAdminPerm(user, "users", "create");
  const canEdit = hasAdminPerm(user, "users", "edit");
  const canDelete = hasAdminPerm(user, "users", "delete");

  useEffect(() => {
    if (redemptions !== undefined) return;
    let cancelled = false;
    void getMonetizationOverview()
      .then((overview) => {
        if (!cancelled && Array.isArray(overview.redemptions)) {
          setFetchedRedemptions(overview.redemptions);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [giftcodes.length, redemptions, transactions.length]);

  const effectiveRedemptions = useMemo(() => {
    if (redemptions !== undefined && redemptions.length > 0) return redemptions;
    if (fetchedRedemptions.length > 0) return fetchedRedemptions;
    const embedded: GiftcodeRedemption[] = [];
    for (const g of giftcodes) {
      if (Array.isArray(g.redemptions)) {
        for (const r of g.redemptions) {
          embedded.push({ ...r, code: r.code || g.code });
        }
      }
    }
    return embedded.length > 0 ? embedded : (redemptions ?? []);
  }, [fetchedRedemptions, giftcodes, redemptions]);

  const pendingOrders = useMemo(
    () => transactions.filter((t) => t.status === "pending"),
    [transactions],
  );

  const visibleOrders = useMemo(
    () => (orderFilter === "pending" ? pendingOrders : transactions),
    [orderFilter, pendingOrders, transactions],
  );

  const handlePlanChange = useCallback(
    (nextCode: string) => {
      setGcPlanCode(nextCode);
      const found = plans.find((p) => p.code === nextCode);
      if (found) setGcDays(found.durationDays);
    },
    [plans],
  );

  const handleCreateGiftcode = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || creatingGc) return;
      const count = Math.max(1, Math.min(20, Math.round(Number(gcCount) || 1)));
      setCreatingGc(true);
      try {
        const created = await createGiftcode({
          code: count === 1 && gcCode.trim() ? gcCode.trim().toUpperCase() : undefined,
          prefix: gcPrefix.trim().toUpperCase() || "VIP",
          planCode: gcPlanCode.trim() || "vip-30d",
          durationDays: Math.max(1, Math.round(Number(gcDays) || 30)),
          maxUses: Math.max(1, Math.round(Number(gcMaxUses) || 1)),
          expiresAt: gcExpiresAt ? new Date(gcExpiresAt).toISOString() : null,
          count,
          note: gcNote.trim() || undefined,
        });
        onNotify(
          "ok",
          created.length > 1
            ? `Đã phát hành hàng loạt ${created.length} mã Giftcode.`
            : `Đã tạo mã Giftcode ${created[0]?.code ?? ""}.`,
        );
        setGcCode("");
        setGcNote("");
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tạo được Giftcode.");
      } finally {
        setCreatingGc(false);
      }
    },
    [canCreate, creatingGc, gcCode, gcCount, gcDays, gcExpiresAt, gcMaxUses, gcNote, gcPlanCode, gcPrefix, onMutated, onNotify],
  );

  const handleToggleGiftcode = useCallback(
    async (entry: GiftcodeEntry) => {
      if (!canEdit || busyId) return;
      setBusyId(entry.id);
      try {
        await toggleGiftcodeActive(entry.id, !entry.active);
        onNotify("ok", `${entry.active ? "Đã tắt" : "Đã bật"} mã ${entry.code}.`);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái mã.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, onMutated, onNotify],
  );

  const handleDeleteGiftcode = useCallback(
    async (entry: GiftcodeEntry) => {
      if (!canDelete || busyId) return;
      setBusyId(entry.id);
      try {
        await deleteGiftcode(entry.id);
        onNotify("ok", `Đã xoá mã ${entry.code}.`);
        onMutated();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được mã.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canDelete, onMutated, onNotify],
  );

  const handleOrderDecision = useCallback(
    async (tx: PaymentTransaction, nextStatus: "confirmed" | "failed") => {
      if (!canEdit || busyId) return;
      setBusyId(`order-${tx.id}`);
      try {
        await patchTransactionStatus(tx.id, { status: nextStatus });
        onNotify(
          "ok",
          nextStatus === "confirmed"
            ? `Đã duyệt VIP (${tx.durationDays} ngày) cho ${tx.userShortId || tx.id}.`
            : `Đã từ chối đơn VIP của ${tx.userShortId || tx.id}.`,
        );
        onMutated();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không xử lý được đơn VIP.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, onMutated, onNotify],
  );

  return (
    <div className="space-y-6">
      <section className="space-y-3 rounded-2xl border border-amber-500/35 bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-fg">
              Đơn đăng ký gói VIP ({pendingOrders.length} chờ duyệt)
            </h3>
            <p className="text-xs text-muted">
              Duyệt đơn VIP do người dùng gửi lên hoặc từ chối đơn không hợp lệ.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setOrderFilter("pending")}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                orderFilter === "pending"
                  ? "bg-amber-500 text-black"
                  : "bg-chip text-muted hover:text-fg"
              }`}
            >
              Chờ duyệt ({pendingOrders.length})
            </button>
            <button
              type="button"
              onClick={() => setOrderFilter("all")}
              className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                orderFilter === "all"
                  ? "bg-brand text-brand-fg"
                  : "bg-chip text-muted hover:text-fg"
              }`}
            >
              Tất cả ({transactions.length})
            </button>
          </div>
        </div>

        {visibleOrders.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted">
            {orderFilter === "pending"
              ? "Hiện không có đơn VIP nào đang chờ duyệt."
              : "Chưa có đơn mua VIP nào."}
          </p>
        ) : (
          <div className="space-y-2">
            {visibleOrders.slice(0, 20).map((tx) => (
              <div
                key={tx.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas/60 px-4 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-brand">{tx.userShortId || "—"}</span>
                    {tx.userName && <span className="font-semibold text-fg">{tx.userName}</span>}
                    <span className="rounded bg-chip px-2 py-0.5 font-semibold text-fg">
                      {tx.planCode} ({tx.durationDays} ngày)
                    </span>
                    <span className="font-mono font-bold text-brand">{formatVnd(tx.amountVnd)}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        tx.status === "pending"
                          ? "bg-amber-500/20 text-amber-300"
                          : tx.status === "confirmed"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-red-500/20 text-red-300"
                      }`}
                    >
                      {tx.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-muted" suppressHydrationWarning>
                    {tx.type} {tx.referenceCode ? `· Mã CK: ${tx.referenceCode}` : ""} ·{" "}
                    {relativeTime(tx.createdAt) ?? tx.createdAt}
                  </p>
                </div>

                {canEdit && tx.status === "pending" && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === `order-${tx.id}`}
                      onClick={() => void handleOrderDecision(tx, "confirmed")}
                      className="rounded-full bg-emerald-500/20 px-3 py-1.5 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-45"
                    >
                      Duyệt VIP
                    </button>
                    <button
                      type="button"
                      disabled={busyId === `order-${tx.id}`}
                      onClick={() => void handleOrderDecision(tx, "failed")}
                      className="rounded-full border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-[11px] font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-45"
                    >
                      Từ chối
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="grid gap-5 rounded-2xl border border-border bg-surface/80 p-5 lg:grid-cols-[340px_1fr]">
        <form onSubmit={handleCreateGiftcode} className="space-y-3 text-xs">
          <div>
            <h3 className="text-sm font-bold text-fg">Phát hành Giftcode VIP</h3>
            <p className="text-[11px] text-muted">Tạo 1 mã tuỳ chỉnh hoặc sinh hàng loạt tới 20 mã.</p>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-muted">Số lượng (1–20)</span>
              <input type="number" min={1} max={20} disabled={!canCreate} value={gcCount} onChange={(e) => setGcCount(Number(e.target.value))} className={INPUT_CLS} />
            </label>
            <label className="block">
              <span className="text-muted">{gcCount > 1 ? "Tiền tố (Prefix)" : "Mã tuỳ chọn"}</span>
              {gcCount > 1 ? (
                <input disabled={!canCreate} value={gcPrefix} onChange={(e) => setGcPrefix(e.target.value)} placeholder="VUAPHIM" className={`${INPUT_CLS} font-mono uppercase`} />
              ) : (
                <input disabled={!canCreate} value={gcCode} onChange={(e) => setGcCode(e.target.value)} placeholder="Tự sinh nếu trống" className={`${INPUT_CLS} font-mono uppercase`} />
              )}
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-muted">Gói áp dụng</span>
              {plans.length > 0 ? (
                <select disabled={!canCreate} value={gcPlanCode} onChange={(e) => handlePlanChange(e.target.value)} className={INPUT_CLS}>
                  {plans.map((p) => (
                    <option key={p.id} value={p.code}>{p.name} ({p.code})</option>
                  ))}
                </select>
              ) : (
                <input disabled={!canCreate} value={gcPlanCode} onChange={(e) => setGcPlanCode(e.target.value)} className={`${INPUT_CLS} font-mono`} />
              )}
            </label>
            <label className="block">
              <span className="text-muted">Số ngày VIP</span>
              <input type="number" min={1} max={3650} disabled={!canCreate} value={gcDays} onChange={(e) => setGcDays(Number(e.target.value))} className={INPUT_CLS} />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <label className="block">
              <span className="text-muted">Lượt dùng tối đa</span>
              <input type="number" min={1} max={10000} disabled={!canCreate} value={gcMaxUses} onChange={(e) => setGcMaxUses(Number(e.target.value))} className={INPUT_CLS} />
            </label>
            <label className="block">
              <span className="text-muted">Hết hạn (tuỳ chọn)</span>
              <input type="datetime-local" disabled={!canCreate} value={gcExpiresAt} onChange={(e) => setGcExpiresAt(e.target.value)} className={INPUT_CLS} />
            </label>
          </div>

          <label className="block">
            <span className="text-muted">Ghi chú chiến dịch</span>
            <input disabled={!canCreate} value={gcNote} onChange={(e) => setGcNote(e.target.value)} placeholder="Tri ân thành viên / Sự kiện..." className={INPUT_CLS} />
          </label>

          {canCreate && (
            <button type="submit" disabled={creatingGc} className="w-full rounded-full bg-brand px-4 py-2.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45">
              {creatingGc ? "Đang tạo mã…" : gcCount > 1 ? `Sinh ${gcCount} mã Giftcode` : "Tạo Giftcode"}
            </button>
          )}
        </form>

        <div className="space-y-3">
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted">
            Danh sách Giftcode ({giftcodes.length})
          </h4>
          {giftcodes.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-xs text-muted">
              Chưa có mã Giftcode nào.
            </p>
          ) : (
            <div className="max-h-80 overflow-auto rounded-xl border border-border bg-canvas/60">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="sticky top-0 border-b border-border bg-surface text-[11px] uppercase text-muted">
                  <tr>
                    <th className="px-3.5 py-2.5">Mã Giftcode</th>
                    <th className="px-3.5 py-2.5">Gói / Ngày</th>
                    <th className="px-3.5 py-2.5">Lượt dùng</th>
                    <th className="px-3.5 py-2.5">Hạn dùng</th>
                    <th className="px-3.5 py-2.5 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {giftcodes.map((g) => (
                    <tr key={g.id} className="hover:bg-surface-hover/40">
                      <td className="px-3.5 py-2.5">
                        <code className="rounded bg-chip px-2 py-0.5 font-mono font-bold text-brand">{g.code}</code>
                        {g.note && <p className="mt-0.5 truncate text-[10px] text-muted">{g.note}</p>}
                      </td>
                      <td className="px-3.5 py-2.5 text-fg">
                        {g.planCode} · <span className="text-muted">{g.durationDays}n</span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums text-fg">
                        {g.usedCount} / {g.maxUses}
                      </td>
                      <td className="px-3.5 py-2.5 text-muted">
                        {g.expiresAt ? new Date(g.expiresAt).toLocaleDateString("vi-VN") : "Vĩnh viễn"}
                      </td>
                      <td className="px-3.5 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          {canEdit && (
                            <button type="button" disabled={busyId === g.id} onClick={() => void handleToggleGiftcode(g)} className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${g.active ? "bg-emerald-500/15 text-emerald-400" : "bg-chip text-muted"}`}>
                              {g.active ? "Bật" : "Tắt"}
                            </button>
                          )}
                          {canDelete && (
                            <button type="button" aria-label={`Xoá mã ${g.code}`} disabled={busyId === g.id} onClick={() => void handleDeleteGiftcode(g)} className="grid size-7 place-items-center rounded-full text-muted hover:text-red-400">
                              <TrashIcon width={13} height={13} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/80 p-5">
        <div>
          <h3 className="text-sm font-bold text-fg">
            Lịch sử sử dụng Giftcode ({effectiveRedemptions.length})
          </h3>
          <p className="text-xs text-muted">
            Theo dõi tài khoản đã quy đổi từng mã Giftcode và thời điểm kích hoạt VIP.
          </p>
        </div>

        {effectiveRedemptions.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted">
            Chưa có lượt sử dụng Giftcode nào được ghi nhận.
          </p>
        ) : (
          <div className="max-h-72 overflow-auto rounded-xl border border-border bg-canvas/60">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="sticky top-0 border-b border-border bg-surface text-[11px] uppercase text-muted">
                <tr>
                  <th className="px-3.5 py-2.5">Mã Giftcode</th>
                  <th className="px-3.5 py-2.5">Người dùng</th>
                  <th className="px-3.5 py-2.5">Gói / Ngày</th>
                  <th className="px-3.5 py-2.5 text-right">Thời gian dùng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {effectiveRedemptions.map((item, idx) => (
                  <tr key={item.id ?? `${item.code}-${item.redeemedAt}-${idx}`} className="hover:bg-surface-hover/40">
                    <td className="px-3.5 py-2.5">
                      <code className="rounded bg-chip px-2 py-0.5 font-mono font-bold text-brand">
                        {item.code}
                      </code>
                    </td>
                    <td className="px-3.5 py-2.5">
                      <span className="font-mono font-bold text-fg">
                        {item.userShortId || item.userId || "—"}
                      </span>
                      {(item.userName || item.userEmail) && (
                        <p className="text-[11px] text-muted">
                          {item.userName || item.userEmail}
                        </p>
                      )}
                    </td>
                    <td className="px-3.5 py-2.5 text-fg">
                      {item.planCode || "vip"}{" "}
                      {typeof item.durationDays === "number" ? `(${item.durationDays} ngày)` : ""}
                    </td>
                    <td className="px-3.5 py-2.5 text-right text-muted" suppressHydrationWarning>
                      {relativeTime(item.redeemedAt) ?? item.redeemedAt}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <TransactionsLedgerSection
        user={user}
        plans={plans}
        transactions={transactions}
        onNotify={onNotify}
        onMutated={onMutated}
      />
    </div>
  );
}
