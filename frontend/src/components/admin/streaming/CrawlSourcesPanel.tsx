"use client";

import { useCallback, useEffect, useState } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SourceManager } from "@/components/admin/SourceManager";

import {
  AdminApiError,
  getCrawlStatus,
  runCrawlSync,
  saveCrawlConfig,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type CrawlStatus,
} from "../shared/admin-types";
import { PROVIDER_OPTIONS } from "../shared/cms-streaming-types";

interface CrawlSourcesPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function CrawlSourcesPanel({ user, round, onNotify }: CrawlSourcesPanelProps) {
  const [crawl, setCrawl] = useState<CrawlStatus | null>(null);
  const [crawlForm, setCrawlForm] = useState({
    provider: "kkphim",
    pages: 2,
    slug: "",
    clearCacheFirst: true,
  });
  const [intervalMinutes, setIntervalMinutes] = useState(60);
  const [pagesPerRun, setPagesPerRun] = useState(2);
  const [runningCrawl, setRunningCrawl] = useState(false);
  const [savingAuto, setSavingAuto] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const canCreateCrawl = hasAdminPerm(user, "streaming", "create");
  const canManageAutoCrawl = hasAdminPerm(user, "streaming", "delete");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const data = await getCrawlStatus();
        if (cancelled) return;
        setCrawl(data);
        setIntervalMinutes(data.intervalMinutes || 60);
        setPagesPerRun(data.pagesPerRun || 2);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof AdminApiError
              ? err.message
              : "Không tải được trạng thái đồng bộ nguồn phim.",
          );
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const handleRunCrawl = useCallback(async () => {
    if (!canCreateCrawl || runningCrawl) return;
    setRunningCrawl(true);
    try {
      const next = await runCrawlSync(crawlForm);
      setCrawl(next);
      broadcastLiveConfigSync();
      onNotify("ok", next.lastSummary);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Đồng bộ thất bại.");
    } finally {
      setRunningCrawl(false);
    }
  }, [canCreateCrawl, crawlForm, onNotify, runningCrawl]);

  const handleSaveAutoConfig = useCallback(
    async (autoSyncEnabled: boolean) => {
      if (!canManageAutoCrawl || savingAuto) return;
      setSavingAuto(true);
      try {
        const saved = await saveCrawlConfig({
          autoSyncEnabled,
          intervalMinutes: Math.max(5, Math.min(1440, intervalMinutes || 60)),
          pagesPerRun: Math.max(1, Math.min(10, pagesPerRun || 2)),
        });
        setCrawl(saved);
        setIntervalMinutes(saved.intervalMinutes);
        setPagesPerRun(saved.pagesPerRun);
        broadcastLiveConfigSync();
        onNotify("ok", "Đã lưu cấu hình đồng bộ tự động.");
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không lưu được cấu hình tự đồng bộ.",
        );
      } finally {
        setSavingAuto(false);
      }
    },
    [canManageAutoCrawl, intervalMinutes, onNotify, pagesPerRun, savingAuto],
  );

  return (
    <div className="space-y-6 text-xs">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5">
        <div>
          <h2 className="text-sm font-bold text-fg">Crawl &amp; Đồng bộ Cache tức thì</h2>
          <p className="mt-0.5 text-muted">
            Nạp trước dữ liệu phim mới từ nguồn API hoặc đồng bộ riêng 1 slug phim vào cache.
          </p>
        </div>

        {loadError && (
          <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-amber-300">
            {loadError}
          </p>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="block">
            <span className="text-muted">Nguồn phim</span>
            <select
              value={crawlForm.provider}
              onChange={(e) => setCrawlForm((prev) => ({ ...prev, provider: e.target.value }))}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              {PROVIDER_OPTIONS.filter((p) => p.value !== "cms").map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-muted">Số trang (1–5)</span>
            <input
              type="number"
              min={1}
              max={5}
              value={crawlForm.pages}
              onChange={(e) =>
                setCrawlForm((prev) => ({
                  ...prev,
                  pages: Math.max(1, Math.min(5, Number(e.target.value) || 1)),
                }))
              }
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>

          <label className="block">
            <span className="text-muted">Slug cụ thể</span>
            <input
              value={crawlForm.slug}
              onChange={(e) => setCrawlForm((prev) => ({ ...prev, slug: e.target.value }))}
              placeholder="Trống = trang mới"
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>

          <label className="flex items-end pb-2 font-semibold text-fg">
            <span className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={crawlForm.clearCacheFirst}
                onChange={(e) =>
                  setCrawlForm((prev) => ({ ...prev, clearCacheFirst: e.target.checked }))
                }
              />
              Xoá cache trước
            </span>
          </label>

          <div className="flex items-end">
            {canCreateCrawl && (
              <button
                type="button"
                disabled={runningCrawl}
                onClick={() => void handleRunCrawl()}
                className="w-full rounded-full bg-brand px-4 py-2.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
              >
                {runningCrawl ? "Đang đồng bộ…" : "Chạy đồng bộ ngay"}
              </button>
            )}
          </div>
        </div>

        {crawl && (
          <div className="space-y-3 border-t border-border pt-3.5">
            <p className="text-muted">
              Trạng thái gần nhất: <strong className="text-fg">{crawl.lastSummary}</strong>
              {crawl.lastRunAt ? ` (${crawl.lastRunAt})` : ""}
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex items-center gap-2 pb-1.5 font-semibold text-fg">
                <input
                  type="checkbox"
                  disabled={!canManageAutoCrawl || savingAuto}
                  checked={crawl.autoSyncEnabled}
                  onChange={(e) => void handleSaveAutoConfig(e.target.checked)}
                />
                Bật Crawl tự động
              </label>

              <label className="block">
                <span className="text-muted">Chu kỳ (phút, 5–1440)</span>
                <input
                  type="number"
                  min={5}
                  max={1440}
                  disabled={!canManageAutoCrawl}
                  value={intervalMinutes}
                  onChange={(e) => setIntervalMinutes(Number(e.target.value) || 60)}
                  className="mt-1 w-32 rounded-xl border border-border bg-canvas px-3 py-1.5 text-fg disabled:opacity-60"
                />
              </label>

              <label className="block">
                <span className="text-muted">Số trang / lần (1–10)</span>
                <input
                  type="number"
                  min={1}
                  max={10}
                  disabled={!canManageAutoCrawl}
                  value={pagesPerRun}
                  onChange={(e) => setPagesPerRun(Number(e.target.value) || 2)}
                  className="mt-1 w-28 rounded-xl border border-border bg-canvas px-3 py-1.5 text-fg disabled:opacity-60"
                />
              </label>

              {canManageAutoCrawl && (
                <button
                  type="button"
                  disabled={savingAuto}
                  onClick={() => void handleSaveAutoConfig(crawl.autoSyncEnabled)}
                  className="rounded-full border border-border bg-chip px-4 py-2 font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
                >
                  {savingAuto ? "Đang lưu…" : "Lưu lịch Crawl"}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-surface/80 p-5">
        <SourceManager embedded />
      </section>
    </div>
  );
}
