"use client";

import { useCallback, useEffect, useState } from "react";

import { AnalyticsOverviewSection } from "@/components/admin/analytics/AnalyticsOverviewSection";
import { AuditLog } from "@/components/admin/AuditLog";
import { Dashboard } from "@/components/admin/Dashboard";
import { getUsersSummary, purgeAdminCache } from "@/components/admin/shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type AdminWorkspaceId,
  type OverviewSubTab,
  type UsersSummaryStats,
} from "@/components/admin/shared/admin-types";
import { RefreshIcon } from "@/components/admin/shared/AdminIcons";

interface OverviewWorkspaceProps {
  user: AdminAuthUser;
  writable: boolean;
  round: number;
  usersSummary?: UsersSummaryStats | null;
  requestedSubTab?: OverviewSubTab;
  onSubTabChange?: (subTab: OverviewSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
  onNavigate: (workspace: AdminWorkspaceId, subTab?: string) => void;
}

export function OverviewWorkspace({
  user,
  writable,
  round,
  usersSummary,
  requestedSubTab,
  onSubTabChange,
  onNotify,
  onRefresh,
  onNavigate,
}: OverviewWorkspaceProps) {
  const [localSubTab, setLocalSubTab] = useState<OverviewSubTab>(requestedSubTab ?? "overview");
  const subTab = requestedSubTab ?? localSubTab;
  const selectSubTab = useCallback(
    (next: OverviewSubTab) => {
      setLocalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange],
  );
  const [fetchedSummary, setFetchedSummary] = useState<UsersSummaryStats | null>(null);
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [purging, setPurging] = useState(false);

  const summary = usersSummary !== undefined ? usersSummary : fetchedSummary;
  const canViewUsers = hasAdminPerm(user, "users", "view");
  const canViewSettings = hasAdminPerm(user, "system", "view");
  const canEditKeys = hasAdminPerm(user, "system", "edit");
  const canResetAnalytics = hasAdminPerm(user, "overview", "delete");
  const canPurgeCache =
    hasAdminPerm(user, "streaming", "edit") || hasAdminPerm(user, "system", "edit");

  useEffect(() => {
    if (!canViewUsers || usersSummary !== undefined) return;
    let cancelled = false;

    async function loadSummary() {
      try {
        const stats = await getUsersSummary();
        if (!cancelled) {
          setFetchedSummary(stats);
          setSummaryError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setSummaryError(
            err instanceof Error ? err.message : "Không tải được số liệu tổng quan người dùng.",
          );
        }
      }
    }

    loadSummary();
    return () => {
      cancelled = true;
    };
  }, [canViewUsers, round, usersSummary]);

  const handlePurgeCache = useCallback(async () => {
    setPurging(true);
    try {
      const res = await purgeAdminCache("all");
      onNotify(
        "ok",
        res?.cleared?.length
          ? `Đã xoá ${res.cleared.length} vùng cache Caffeine (${res.cleared.join(", ")}).`
          : "Đã xoá sạch toàn bộ cache Caffeine.",
      );
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof Error ? err.message : "Không xoá được cache.");
    } finally {
      setPurging(false);
    }
  }, [onNotify, onRefresh]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["overview", "Tổng quan vận hành"],
            ["analytics", "Thống kê & GA4"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => selectSubTab(id)}
            className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
              subTab === id
                ? "bg-brand text-brand-fg shadow-sm"
                : "border border-border bg-surface text-muted hover:border-brand/40 hover:text-fg"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === "analytics" ? (
        <AnalyticsOverviewSection
          round={round}
          canReset={canResetAnalytics}
          onNotify={onNotify}
          onNavigate={onNavigate}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/75 px-5 py-4">
            <div>
              <h2 className="text-base font-bold text-fg">Bảng điều phối nhanh & Trạng thái hệ thống</h2>
              <p className="mt-0.5 text-xs text-muted">
                Theo dõi KPI người xem, trạng thái khoá kết nối TMDB / ZCloud và lịch sử thao tác quản trị.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => selectSubTab("analytics")}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-brand/40 bg-brand/12 px-4 text-xs font-semibold text-brand transition hover:bg-brand/20"
              >
                <span>Mở Thống kê &amp; GA4</span>
              </button>
              {canPurgeCache && (
                <button
                  type="button"
                  disabled={purging}
                  onClick={() => void handlePurgeCache()}
                  className="inline-flex h-9 items-center gap-2 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-chip-hover disabled:opacity-45"
                >
                  <RefreshIcon width={14} height={14} className={purging ? "animate-spin" : ""} />
                  <span>{purging ? "Đang xoá cache…" : "Xoá toàn bộ Cache Caffeine"}</span>
                </button>
              )}
            </div>
          </div>

          {canViewUsers && (
            <section className="space-y-2.5">
              {summaryError && (
                <p className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2 text-xs text-amber-300">
                  {summaryError}
                </p>
              )}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <KpiCard
                label="Tổng tài khoản người xem"
                value={summary ? String(summary.totalUsers) : "—"}
                note={
                  summary
                    ? `${summary.onlineRecentCount} đang hoạt động (5p) · ${summary.verifiedCount} đã xác minh`
                    : "Đang tải số liệu..."
                }
                onClick={() => onNavigate("users", "directory")}
              />
              <KpiCard
                label="Gói VIP đang hiệu lực"
                value={summary ? String(summary.activeVipCount) : "—"}
                note={summary ? `Tổng đã cấp VIP: ${summary.vipCount} tài khoản` : "Đang tải số liệu..."}
                accent="brand"
                onClick={() => onNavigate("users", "monetization")}
              />
              <KpiCard
                label="Hỗ trợ & Cảnh báo"
                value={summary ? String(summary.unreadSupportCount) : "—"}
                note={
                  summary
                    ? `${summary.openTicketsCount} ticket đang mở · ${summary.warningCount} cảnh báo đã phát`
                    : "Đang tải số liệu..."
                }
                accent={summary && summary.unreadSupportCount > 0 ? "warn" : undefined}
                onClick={() => onNavigate("users", "support")}
              />
              <KpiCard
                label="Chặn IP & Tài khoản khoá"
                value={summary ? String(summary.blockedIpCount + summary.bannedCount) : "—"}
                note={
                  summary
                    ? `${summary.blockedIpCount} IP/Subnet · ${summary.bannedCount} khoá · ${summary.shadowbannedCount} shadowban`
                    : "Đang tải số liệu..."
                }
                onClick={() => onNavigate("users", "ip-bans")}
              />
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h3 className="text-sm font-semibold text-fg">API Nguồn phim & Khoá tích hợp</h3>
            <Dashboard
              round={round}
              writable={writable}
              cookieAuth
              canEditKeys={canEditKeys}
              canViewSettings={canViewSettings}
              onSaved={(message) => {
                onNotify("ok", message);
                onRefresh();
              }}
              onError={(message) => onNotify("err", message)}
            />
          </section>

          <section className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-fg">Nhật ký thao tác gần đây</h3>
              {hasAdminPerm(user, "system", "view") && (
                <button
                  type="button"
                  onClick={() => onNavigate("system", "audit")}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Mở Bảo mật & Audit đầy đủ
                </button>
              )}
            </div>
            <AuditLog round={round} limit={25} />
          </section>
        </>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  note,
  accent,
  onClick,
}: {
  label: string;
  value: string;
  note: string;
  accent?: "brand" | "warn";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group rounded-2xl border border-border bg-surface/80 px-4 py-3.5 text-left transition hover:border-brand/45 hover:bg-surface-hover"
    >
      <p className="text-xs text-muted">{label}</p>
      <p
        className={`mt-1 text-2xl font-bold tabular-nums ${
          accent === "warn"
            ? "text-amber-400"
            : accent === "brand"
              ? "text-brand"
              : "text-fg"
        }`}
      >
        {value}
      </p>
      <p className="mt-1 text-xs text-muted group-hover:text-fg/80">{note}</p>
    </button>
  );
}
