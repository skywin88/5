"use client";

import { useCallback, useEffect, useState } from "react";

import type { AdminAuthUser } from "../shared/admin-types";
import { WalletIcon } from "../shared/AdminIcons";
import { getMonetizationOverview } from "../shared/ops-monetization-api";
import { formatVnd, type MonetizationOverview } from "../shared/ops-monetization-types";
import { GiftcodesAndTransactionsPanel } from "./GiftcodesAndTransactionsPanel";
import { VipPlansAndContractsSection } from "./VipPlansAndContractsSection";

interface MonetizationWorkspaceTabProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function MonetizationWorkspaceTab({
  user,
  round,
  onNotify,
  onRefresh,
}: MonetizationWorkspaceTabProps) {
  const [overview, setOverview] = useState<MonetizationOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localRound, setLocalRound] = useState(0);
  const [view, setView] = useState<"all" | "plans" | "ledger">("all");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const res = await getMonetizationOverview();
        if (!cancelled) {
          setOverview(res);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được dữ liệu doanh thu VIP.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [localRound, round]);

  const handleMutated = useCallback(() => {
    setLocalRound((n) => n + 1);
    onRefresh();
  }, [onRefresh]);

  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </div>
    );
  }
  if (!overview) return <div className="skeleton h-72 rounded-2xl" />;

  const { summary } = overview;
  const kpis = [
    ["Doanh thu đã xác nhận", formatVnd(summary.confirmedRevenueVnd), `${summary.activePlans}/${overview.plans.length} gói VIP đang mở`, "text-brand"],
    ["Giao dịch chờ duyệt", String(summary.pendingTransactions), `Tổng ${overview.transactions.length} giao dịch`, summary.pendingTransactions > 0 ? "text-amber-300" : "text-fg"],
    ["Hợp đồng đối tác hiệu lực", String(summary.activeContracts), `Cam kết: ${formatVnd(summary.monthlyContractRevenueVnd)}/tháng`, "text-emerald-400"],
    ["Giftcode đang hoạt động", String(summary.activeGiftcodes), `Đã đổi ${summary.totalGiftcodeRedemptions} lượt`, "text-fg"],
  ] as const;

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map(([label, value, note, cls], idx) => (
          <div key={label} className="rounded-2xl border border-border bg-surface/80 p-4">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{label}</span>
              {idx === 0 && <WalletIcon width={15} height={15} className="text-brand" />}
            </div>
            <p className={`mt-1.5 text-2xl font-bold tabular-nums ${cls}`}>{value}</p>
            <p className="mt-1 text-[11px] text-muted">{note}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["all", "Tất cả mục Tài chính"],
            ["plans", `Gói VIP & Đối tác (${overview.plans.length}/${overview.contracts.length})`],
            ["ledger", `Giftcode & Giao dịch (${overview.giftcodes.length}/${overview.transactions.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              view === id
                ? "bg-chip-active text-chip-active-fg"
                : "border border-border bg-surface text-muted hover:text-fg"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {(view === "all" || view === "plans") && (
        <VipPlansAndContractsSection
          user={user}
          plans={overview.plans}
          contracts={overview.contracts}
          onNotify={onNotify}
          onMutated={handleMutated}
        />
      )}
      {(view === "all" || view === "ledger") && (
        <GiftcodesAndTransactionsPanel
          user={user}
          plans={overview.plans}
          giftcodes={overview.giftcodes}
          redemptions={overview.redemptions ?? []}
          transactions={overview.transactions}
          onNotify={onNotify}
          onMutated={handleMutated}
        />
      )}
    </div>
  );
}
