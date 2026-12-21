"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import type { AdultDashboardStats, AdultInfraStatus } from "@/lib/adult-types";

import { hasAdminPerm, type AdultSubTab, type AdminAuthUser } from "../shared/admin-types";
import { getAdultDashboard, getAdultInfraStatus } from "../shared/adult-admin-api";
import { AdultCategoriesPanel } from "./AdultCategoriesPanel";
import { AdultLedgerPanel } from "./AdultLedgerPanel";
import { AdultQueuePanel } from "./AdultQueuePanel";
import { AdultR2SyncPanel } from "./AdultR2SyncPanel";
import { AdultRunbookAuditPanel } from "./AdultRunbookAuditPanel";
import { AdultSafetyPanel } from "./AdultSafetyPanel";
import { AdultSettingsPanel } from "./AdultSettingsPanel";
import { AdultSocialModerationPanel } from "./AdultSocialModerationPanel";
import { AdultUploadersPanel } from "./AdultUploadersPanel";
import { AdultVideosPanel } from "./AdultVideosPanel";

export type { AdultSubTab };

interface AdultWorkspaceProps {
  user: AdminAuthUser;
  round: number;
  requestedSubTab?: AdultSubTab;
  onSubTabChange?: (subTab: AdultSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function AdultWorkspace({
  user,
  round,
  requestedSubTab,
  onSubTabChange,
  onNotify,
  onRefresh,
}: AdultWorkspaceProps) {
  const [localSubTab, setLocalSubTab] = useState<AdultSubTab>(requestedSubTab ?? "queue");
  const subTab = requestedSubTab ?? localSubTab;

  const selectSubTab = useCallback(
    (next: AdultSubTab) => {
      setLocalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange],
  );

  const [infra, setInfra] = useState<AdultInfraStatus | null>(null);
  const [stats, setStats] = useState<AdultDashboardStats | null>(null);

  const canCreate = hasAdminPerm(user, "adult", "create");
  const canEdit = hasAdminPerm(user, "adult", "edit");
  const canDelete = hasAdminPerm(user, "adult", "delete");

  useEffect(() => {
    let cancelled = false;
    async function loadHeader() {
      const [infraRes, dashRes] = await Promise.allSettled([
        getAdultInfraStatus(),
        getAdultDashboard(),
      ]);
      if (cancelled) return;
      if (infraRes.status === "fulfilled") setInfra(infraRes.value);
      if (dashRes.status === "fulfilled") setStats(dashRes.value);
    }
    void loadHeader();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const tabs = useMemo(
    () =>
      [
        ["queue", `Hàng đợi (${stats?.pendingVideos ?? 0})`],
        ["videos", "Kho Video & Hentai"],
        ["uploaders", `Hồ sơ Uploader (${stats?.pendingUploaders ?? 0})`],
        [
          "safety",
          `An toàn & Gỡ bỏ (${(stats?.openReports ?? 0) + (stats?.openTakedowns ?? 0)})`,
        ],
        ["r2-sync", "Quét R2"],
        ["categories", "Thể loại 18+"],
        ["social", "Hồ sơ & Tin nhắn"],
        ["settings", "Cài đặt & Thù lao"],
        ["ledger", "Sổ cái & Chi trả"],
        ["runbook", "Quy trình & Nhật ký"],
      ] as const,
    [stats],
  );

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-1 text-[11px] font-bold ${
              infra?.infraEnabled
                ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                : "border-amber-500/40 bg-amber-500/15 text-amber-300"
            }`}
          >
            {infra?.infraEnabled ? "Infra 18+: Đang bật" : "Infra 18+: Tắt"}
          </span>
          <span className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] text-muted">
            PostgreSQL: {infra?.postgresConnected ? "OK" : "Chưa kết nối"}
          </span>
          <span className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] text-muted">
            Redis: {infra?.redisConnected ? "OK" : "Chưa kết nối"}
          </span>
          <span className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] text-muted">
            R2 ({infra?.bucket || "helloworld"}):{" "}
            {infra?.r2Configured ? "Đã cấu hình" : "Fallback local"}
          </span>
        </div>

        {stats && (
          <div className="flex flex-wrap gap-3 text-[11px] text-muted">
            <span>
              Chờ duyệt: <strong className="text-fg">{stats.pendingVideos}</strong>
            </span>
            <span>
              Đang transcode: <strong className="text-fg">{stats.processingVideos}</strong>
            </span>
            <span>
              Đã xuất bản: <strong className="text-fg">{stats.publishedVideos}</strong>
            </span>
            <span>
              Hash chặn: <strong className="text-fg">{stats.blockedHashes}</strong>
            </span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map(([id, label]) => (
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

      {subTab === "queue" ? (
        <AdultQueuePanel canEdit={canEdit} round={round} onNotify={onNotify} onRefresh={onRefresh} />
      ) : subTab === "videos" ? (
        <AdultVideosPanel
          canCreate={canCreate}
          canEdit={canEdit}
          canDelete={canDelete}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : subTab === "uploaders" ? (
        <AdultUploadersPanel
          user={user}
          canEdit={canEdit}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : subTab === "safety" ? (
        <AdultSafetyPanel
          canEdit={canEdit}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : subTab === "r2-sync" ? (
        <AdultR2SyncPanel
          canEdit={canEdit}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : subTab === "categories" ? (
        <AdultCategoriesPanel
          canEdit={canEdit}
          canDelete={canDelete}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : subTab === "social" ? (
        <AdultSocialModerationPanel
          canEdit={canEdit}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : subTab === "settings" ? (
        <AdultSettingsPanel
          canEdit={canEdit}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : subTab === "ledger" ? (
        <AdultLedgerPanel
          canEdit={canEdit}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      ) : (
        <AdultRunbookAuditPanel round={round} />
      )}
    </div>
  );
}
