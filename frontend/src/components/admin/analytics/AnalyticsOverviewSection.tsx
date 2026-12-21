"use client";

import { useCallback, useState, useEffect } from "react";

import { formatCount, relativeTime } from "@/lib/format";

import type { AdminWorkspaceId } from "../shared/admin-types";
import { BarChartIcon, DownloadIcon, RefreshIcon } from "../shared/AdminIcons";
import {
  exportAnalyticsCsv,
  getAnalyticsOverview,
  resetAnalyticsOverview,
} from "../shared/ops-monetization-api";
import type { AnalyticsOverview, AnalyticsPeriod } from "../shared/ops-monetization-types";
import { AnalyticsChartsCards } from "./AnalyticsChartsCards";

interface AnalyticsOverviewSectionProps {
  round: number;
  canReset?: boolean;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onNavigate: (workspace: AdminWorkspaceId) => void;
}

const PERIOD_OPTIONS: Array<{ value: AnalyticsPeriod; label: string }> = [
  { value: "1d", label: "24 giờ" },
  { value: "7d", label: "7 ngày" },
  { value: "14d", label: "14 ngày" },
];

function formatUptime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds || 0));
  const days = Math.floor(safe / 86400);
  const hours = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  if (days > 0) return `${days}n ${hours}g ${mins}p`;
  if (hours > 0) return `${hours}g ${mins}p`;
  return `${mins} phút`;
}

export function AnalyticsOverviewSection({
  round,
  canReset = false,
  onNotify,
  onNavigate,
}: AnalyticsOverviewSectionProps) {
  const [period, setPeriod] = useState<AnalyticsPeriod>("14d");
  const [analytics, setAnalytics] = useState<AnalyticsOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localRefresh, setLocalRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadAnalytics() {
      try {
        const res = await getAnalyticsOverview(period);
        if (cancelled) return;
        setAnalytics(res);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được dữ liệu phân tích.");
        }
      }
    }
    void loadAnalytics();
    return () => {
      cancelled = true;
    };
  }, [localRefresh, period, round]);

  // Tu dong lam moi moi 15 giay khi tab dang hien thi.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        setLocalRefresh((n) => n + 1);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleResetAnalytics = useCallback(async () => {
    if (!canReset || resetting) return;
    setResetting(true);
    try {
      const updated = await resetAnalyticsOverview();
      if (updated) {
        setAnalytics(updated);
      }
      setConfirmReset(false);
      setLocalRefresh((n) => n + 1);
      onNotify("ok", "Đã đặt lại thống kê về 0.");
    } catch (err) {
      onNotify("err", err instanceof Error ? err.message : "Không đặt lại được thống kê.");
    } finally {
      setResetting(false);
    }
  }, [canReset, onNotify, resetting]);

  const handleExportCsv = useCallback(async () => {
    if (exporting) return;
    setExporting(true);
    try {
      const fileName = await exportAnalyticsCsv(period);
      onNotify("ok", `Đã xuất báo cáo phân tích: ${fileName}`);
    } catch (err) {
      onNotify("err", err instanceof Error ? err.message : "Không xuất được tệp CSV.");
    } finally {
      setExporting(false);
    }
  }, [exporting, onNotify, period]);

  const heapPercent = Math.min(100, Math.max(0, Math.round(analytics?.system.heapPercent ?? 0)));
  const heapBarColor =
    heapPercent >= 85 ? "bg-red-500" : heapPercent >= 65 ? "bg-amber-400" : "bg-emerald-400";
  const heapTextColor =
    heapPercent >= 85 ? "text-red-400" : heapPercent >= 65 ? "text-amber-300" : "text-emerald-400";

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
            <BarChartIcon width={20} height={20} />
          </span>
          <div>
            <h3 className="text-sm font-bold text-fg">Phân tích Thời gian thực &amp; Hiệu suất</h3>
            <p className="text-xs text-muted" suppressHydrationWarning>
              {analytics?.generatedAt
                ? `Cập nhật ${relativeTime(analytics.generatedAt) ?? "vừa xong"} · Kỳ ${period}`
                : "Đang tổng hợp số liệu từ máy chủ..."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-border bg-canvas p-1">
            {PERIOD_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setPeriod(opt.value)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  period === opt.value
                    ? "bg-brand text-brand-fg shadow-xs"
                    : "text-muted hover:text-fg"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setLocalRefresh((n) => n + 1)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-chip px-3 text-xs font-semibold text-fg transition hover:border-brand/40"
          >
            <RefreshIcon width={13} height={13} />
            <span>Làm mới</span>
          </button>

          <button
            type="button"
            disabled={exporting}
            onClick={() => void handleExportCsv()}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-brand px-3.5 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-45"
          >
            <DownloadIcon width={13} height={13} />
            <span>{exporting ? "Đang xuất…" : "Xuất CSV"}</span>
          </button>

          {canReset && (confirmReset ? (
            <div className="inline-flex items-center gap-1.5 rounded-full border border-red-500/45 bg-red-500/10 px-2.5 py-1 text-xs">
              <span className="font-semibold text-red-300">Reset thống kê ảo?</span>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleResetAnalytics()}
                className="rounded-full bg-red-500 px-2.5 py-0.5 text-[11px] font-bold text-white transition hover:bg-red-400 disabled:opacity-45"
              >
                {resetting ? "Đang xoá…" : "Xác nhận"}
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => setConfirmReset(false)}
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold text-muted hover:text-fg"
              >
                Huỷ
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              title="Reset thống kê ảo về 0"
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-red-500/35 bg-red-500/10 px-3 text-xs font-semibold text-red-300 transition hover:border-red-400/60 hover:bg-red-500/20"
            >
              <span>Đặt lại về 0</span>
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
          {error}
        </div>
      ) : !analytics ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {Array.from({ length: 4 }).map((_, idx) => (
            <div key={idx} className="skeleton h-28 rounded-2xl" />
          ))}
        </div>
      ) : (
        <>
          <Ga4RealtimeBanner ga4={analytics.ga4Realtime} />

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <button
              type="button"
              onClick={() => onNavigate("rooms")}
              className="rounded-2xl border border-border bg-surface/80 p-4 text-left transition hover:border-brand/45 hover:bg-surface-hover"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted">CCU Online</span>
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                  <span className="size-1.5 rounded-full bg-emerald-400" />
                  LIVE
                </span>
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-fg">
                {formatCount(analytics.ccu.estimatedCcu)}
              </p>
              <p className="mt-1.5 text-[11px] text-muted">
                WatchRoom: <strong className="text-fg">{formatCount(analytics.ccu.roomViewers)}</strong>{" "}
                ({analytics.ccu.liveRooms} phòng) · Web:{" "}
                <strong className="text-fg">{formatCount(analytics.ccu.onlineRecentUsers)}</strong>
              </p>
            </button>

            <div className="rounded-2xl border border-border bg-surface/80 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted">RAM JVM Máy chủ</span>
                <span className={`text-xs font-bold tabular-nums ${heapTextColor}`}>
                  {heapPercent}%
                </span>
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-fg">
                {analytics.system.heapUsedMb}{" "}
                <span className="text-sm font-medium text-muted">/ {analytics.system.heapMaxMb} MB</span>
              </p>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-canvas">
                <div
                  style={{ width: `${heapPercent}%` }}
                  className={`h-full rounded-full transition-[width,background-color] duration-200 ${heapBarColor}`}
                />
              </div>
              <p className="mt-1.5 text-[11px] text-muted">
                Uptime: <strong className="text-fg">{formatUptime(analytics.system.uptimeSec)}</strong> ·{" "}
                {analytics.system.threadCount} threads
              </p>
            </div>

            <button
              type="button"
              onClick={() => onNavigate("ads")}
              className="rounded-2xl border border-border bg-surface/80 p-4 text-left transition hover:border-brand/45 hover:bg-surface-hover"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted">Lượt xem &amp; Quảng cáo</span>
                <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand">
                  CTR {analytics.ads.ctrPercent.toFixed(2)}%
                </span>
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-brand">
                {formatCount(analytics.totalMovieViews)}
              </p>
              <p className="mt-1.5 text-[11px] text-muted">
                Visits: <strong className="text-fg">{formatCount(analytics.totalVisits)}</strong> · QC:{" "}
                <strong className="text-fg">{formatCount(analytics.ads.totalImpressions)}</strong> imp /{" "}
                <strong className="text-fg">{formatCount(analytics.ads.totalClicks)}</strong> click
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate(analytics.catalog.brokenLinks > 0 ? "streaming" : "movies")}
              className="rounded-2xl border border-border bg-surface/80 p-4 text-left transition hover:border-brand/45 hover:bg-surface-hover"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs text-muted">Kho phim &amp; Link lỗi</span>
                {analytics.catalog.brokenLinks > 0 ? (
                  <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                    {analytics.catalog.brokenLinks} link lỗi
                  </span>
                ) : (
                  <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                    Ổn định
                  </span>
                )}
              </div>
              <p className="mt-1.5 text-2xl font-bold tabular-nums text-fg">
                {formatCount(analytics.catalog.cmsMovies)}{" "}
                <span className="text-xs font-normal text-muted">phim CMS</span>
              </p>
              <p className="mt-1.5 text-[11px] text-muted">
                {analytics.catalog.movieOverrides} ghi đè · {analytics.catalog.enabledNodes}/
                {analytics.catalog.totalNodes} node · {analytics.users.activeVipCount} VIP
              </p>
            </button>
          </div>

          <AnalyticsChartsCards analytics={analytics} />

          <div className="grid gap-4 lg:grid-cols-2">
            <div className="overflow-hidden rounded-2xl border border-border bg-surface/80">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold text-fg">Top Phim Xem Nhiều Nhất</h3>
                  <p className="text-[11px] text-muted">
                    Tổng luỹ kế toàn thời gian:{" "}
                    <strong className="text-fg">{formatCount(analytics.allTimeMovieViews)}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate("movies")}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Kho phim
                </button>
              </div>

              {analytics.topMovies.length === 0 ? (
                <p className="p-5 text-xs text-muted">Chưa có dữ liệu lượt xem phim trong kỳ.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-canvas/55 text-[11px] uppercase tracking-wider text-muted">
                      <tr>
                        <th className="px-4 py-2.5">#</th>
                        <th className="px-4 py-2.5">Phim / Nguồn</th>
                        <th className="px-4 py-2.5 text-right">Trong kỳ</th>
                        <th className="px-4 py-2.5 text-right">Tổng</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {analytics.topMovies.slice(0, 10).map((movie, idx) => (
                        <tr key={`${movie.provider}-${movie.slug}`} className="hover:bg-surface-hover/50">
                          <td className="px-4 py-2.5 font-mono font-bold text-brand">{idx + 1}</td>
                          <td className="px-4 py-2.5">
                            <p className="line-clamp-1 font-semibold text-fg">{movie.name || movie.slug}</p>
                            <p className="text-[10px] text-muted">
                              <span className="rounded bg-chip px-1.5 py-0.5 font-mono">{movie.provider}</span>{" "}
                              {movie.slug}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-fg">
                            {formatCount(movie.periodViews)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-muted">
                            {formatCount(movie.totalViews)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="overflow-hidden rounded-2xl border border-border bg-surface/80">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <div>
                  <h3 className="text-sm font-bold text-fg">Hiệu Suất Quảng Cáo</h3>
                  <p className="text-[11px] text-muted">
                    {analytics.ads.activeAds}/{analytics.ads.totalAds} chiến dịch bật · CTR:{" "}
                    <strong className="text-brand">{analytics.ads.ctrPercent.toFixed(2)}%</strong>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate("ads")}
                  className="text-xs font-semibold text-brand hover:underline"
                >
                  Quản lý QC
                </button>
              </div>

              {analytics.ads.topAds.length === 0 ? (
                <p className="p-5 text-xs text-muted">Chưa có dữ liệu hiển thị/click quảng cáo.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-border bg-canvas/55 text-[11px] uppercase tracking-wider text-muted">
                      <tr>
                        <th className="px-4 py-2.5">Chiến dịch / Vị trí</th>
                        <th className="px-4 py-2.5 text-right">Hiển thị</th>
                        <th className="px-4 py-2.5 text-right">Click</th>
                        <th className="px-4 py-2.5 text-right">CTR</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {analytics.ads.topAds.slice(0, 10).map((ad) => (
                        <tr key={ad.id} className="hover:bg-surface-hover/50">
                          <td className="px-4 py-2.5">
                            <p className="line-clamp-1 font-semibold text-fg">{ad.title}</p>
                            <p className="font-mono text-[10px] text-muted">
                              {ad.placement} · {ad.active ? "Đang bật" : "Đang tắt"}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-fg">
                            {formatCount(ad.impressions)}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-fg">
                            {formatCount(ad.clicks)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <span className="rounded-full bg-brand/15 px-2 py-0.5 font-mono text-[11px] font-bold text-brand">
                              {ad.ctrPercent.toFixed(2)}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
}

function Ga4RealtimeBanner({
  ga4,
}: {
  ga4: AnalyticsOverview["ga4Realtime"];
}) {
  const configured = Boolean(ga4?.configured);
  const activeUsers = ga4?.activeUsers ?? ga4?.activeUsers30m ?? null;
  const pageViews30m = ga4?.screenPageViews30m ?? ga4?.pageViews30m ?? null;
  const events30m = ga4?.eventCount30m ?? ga4?.events30m ?? null;

  return (
    <div
      className={`rounded-2xl border p-4 ${
        configured
          ? "border-emerald-500/35 bg-gradient-to-r from-emerald-500/10 via-surface/90 to-surface/80"
          : "border-border bg-surface/75"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
              configured
                ? "bg-emerald-500/20 text-emerald-300"
                : "bg-chip text-muted"
            }`}
          >
            <span
              className={`size-1.5 rounded-full ${
                configured ? "bg-emerald-400" : "bg-muted"
              }`}
            />
            {configured ? "Google Analytics 4 Realtime" : "GA4 Realtime chưa kết nối"}
          </span>
          {ga4?.measurementId && (
            <code className="rounded bg-canvas px-2 py-0.5 font-mono text-[11px] text-fg">
              {ga4.measurementId}
            </code>
          )}
        </div>

        {configured && ga4?.fetchedAt && (
          <span className="text-[11px] text-muted" suppressHydrationWarning>
            Đồng bộ {relativeTime(ga4.fetchedAt) ?? "vừa xong"}
          </span>
        )}
      </div>

      {configured ? (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
            <p className="text-[11px] text-muted">Người dùng hoạt động (30 phút)</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-emerald-300">
              {typeof activeUsers === "number" ? formatCount(activeUsers) : "—"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
            <p className="text-[11px] text-muted">Lượt xem trang (30 phút)</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-fg">
              {typeof pageViews30m === "number" ? formatCount(pageViews30m) : "—"}
            </p>
          </div>
          <div className="rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5">
            <p className="text-[11px] text-muted">Sự kiện ghi nhận (30 phút)</p>
            <p className="mt-0.5 text-xl font-bold tabular-nums text-brand">
              {typeof events30m === "number" ? formatCount(events30m) : "—"}
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-2 text-xs text-muted">
          {ga4?.statusMessage ||
            "Chưa kết nối GA4 Property / Service Account JSON — đang hiển thị CCU Realtime nội bộ"}
        </p>
      )}

      {ga4?.error && (
        <p className="mt-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300">
          {ga4.error}
        </p>
      )}
    </div>
  );
}
