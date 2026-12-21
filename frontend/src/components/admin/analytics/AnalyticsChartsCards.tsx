"use client";

import { useMemo, useState } from "react";

import { formatCount } from "@/lib/format";

import type { AnalyticsOverview } from "../shared/ops-monetization-types";

interface AnalyticsChartsCardsProps {
  analytics: AnalyticsOverview;
}

function shortDateLabel(raw: string): string {
  if (!raw) return "";
  if (raw.includes("T") || raw.includes(":")) {
    const timePart = raw.split("T")[1] ?? raw;
    return timePart.slice(0, 5);
  }
  const parts = raw.split("-");
  return parts.length === 3 ? `${parts[2]}/${parts[1]}` : raw.slice(0, 8);
}

export function AnalyticsChartsCards({ analytics }: AnalyticsChartsCardsProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const series = useMemo(() => analytics.dailySeries ?? [], [analytics.dailySeries]);

  const seriesStats = useMemo(() => {
    let totalViews = 0;
    let totalVisits = 0;
    let maxVal = 1;
    for (const point of series) {
      totalViews += point.movieViews || 0;
      totalVisits += point.visits || 0;
      maxVal = Math.max(maxVal, point.movieViews || 0, point.visits || 0);
    }
    return { totalViews, totalVisits, maxVal };
  }, [series]);

  const activePoint =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < series.length
      ? series[hoveredIdx]
      : series[series.length - 1] ?? null;

  const deviceSegments = useMemo(() => {
    const d = analytics.deviceCounts ?? { desktop: 0, mobile: 0, tablet: 0, other: 0 };
    const sum = (d.desktop || 0) + (d.mobile || 0) + (d.tablet || 0) + (d.other || 0);
    const total = Math.max(1, sum);
    const hasData = sum > 0;
    const defs = [
      ["desktop", "Desktop", d.desktop || 0, "bg-brand"],
      ["mobile", "Di động", d.mobile || 0, "bg-emerald-400"],
      ["tablet", "Tablet", d.tablet || 0, "bg-sky-400"],
      ["other", "Khác", d.other || 0, "bg-muted/60"],
    ] as const;
    return {
      hasData,
      total: sum,
      items: defs.map(([key, label, count, colorCls]) => ({
        key,
        label,
        count,
        pct: hasData ? Math.round((count / total) * 100) : 0,
        colorCls,
      })),
    };
  }, [analytics.deviceCounts]);

  const referrers = useMemo(() => {
    const list = analytics.referrers ?? [];
    const maxCount = Math.max(1, ...list.map((r) => r.count || 0));
    return { list, maxCount };
  }, [analytics.referrers]);

  const chartHeight = 152;
  const groupStep = series.length > 0 ? Math.max(26, Math.floor(600 / series.length)) : 40;
  const svgWidth = Math.max(320, series.length * groupStep + 24);

  return (
    <div className="grid gap-4 xl:grid-cols-[1.55fr_1fr]">
      <section className="rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-brand">
              Lưu lượng theo kỳ
            </p>
            <h3 className="mt-0.5 text-sm font-bold text-fg">
              So sánh Lượt xem phim &amp; Truy cập (Visits)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 text-fg">
              <span className="size-2.5 rounded-sm bg-brand" />
              <span>Xem phim:</span>
              <strong className="tabular-nums">{formatCount(seriesStats.totalViews)}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-fg">
              <span className="size-2.5 rounded-sm bg-emerald-400" />
              <span>Visits:</span>
              <strong className="tabular-nums">{formatCount(seriesStats.totalVisits)}</strong>
            </span>
          </div>
        </div>

        {activePoint && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas/65 px-3 py-2 text-xs">
            <span className="font-mono text-[11px] text-muted">
              Mốc: <strong className="text-fg">{activePoint.date}</strong>
            </span>
            <div className="flex items-center gap-4 tabular-nums">
              <span className="text-brand">
                Xem phim: <strong>{formatCount(activePoint.movieViews)}</strong>
              </span>
              <span className="text-emerald-400">
                Visits: <strong>{formatCount(activePoint.visits)}</strong>
              </span>
            </div>
          </div>
        )}

        {series.length === 0 ? (
          <div className="mt-4 flex h-44 items-center justify-center rounded-xl border border-dashed border-border text-xs text-muted">
            Chưa có dữ liệu chuỗi lượt xem trong kỳ đã chọn.
          </div>
        ) : (
          <div className="mt-4 overflow-x-auto pb-1">
            <svg
              viewBox={`0 0 ${svgWidth} ${chartHeight + 28}`}
              className="h-48 w-full min-w-[440px] select-none"
              role="img"
              aria-label="Biểu đồ cột Lượt xem phim và Visits theo ngày"
            >
              {[0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = Math.round(chartHeight - chartHeight * ratio + 6);
                return (
                  <line
                    key={ratio}
                    x1={0}
                    y1={y}
                    x2={svgWidth}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity={0.09}
                    strokeDasharray="3 4"
                  />
                );
              })}
              {series.map((point, index) => {
                const xBase = 12 + index * groupStep;
                const barW = Math.max(6, Math.min(13, Math.floor((groupStep - 10) / 2)));
                const viewsH = Math.max(
                  point.movieViews > 0 ? 4 : 0,
                  Math.round((point.movieViews / seriesStats.maxVal) * (chartHeight - 10)),
                );
                const visitsH = Math.max(
                  point.visits > 0 ? 4 : 0,
                  Math.round((point.visits / seriesStats.maxVal) * (chartHeight - 10)),
                );
                const isActive = hoveredIdx === index;
                const showTick =
                  series.length <= 10 || index === 0 || index === series.length - 1 || index % 2 === 0;
                return (
                  <g
                    key={point.date}
                    onMouseEnter={() => setHoveredIdx(index)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={xBase - 3}
                      y={2}
                      width={barW * 2 + 10}
                      height={chartHeight + 4}
                      rx={6}
                      fill="currentColor"
                      fillOpacity={isActive ? 0.06 : 0}
                    />
                    <rect
                      x={xBase}
                      y={chartHeight - viewsH + 6}
                      width={barW}
                      height={viewsH}
                      rx={3}
                      style={{ fill: "var(--brand)", animationDelay: `${Math.min(index, 16) * 28}ms` }}
                      className="motion-bar-grow"
                      fillOpacity={isActive ? 1 : 0.88}
                    />
                    <rect
                      x={xBase + barW + 3}
                      y={chartHeight - visitsH + 6}
                      width={barW}
                      height={visitsH}
                      rx={3}
                      fill="#34d399"
                      style={{ animationDelay: `${Math.min(index, 16) * 28 + 40}ms` }}
                      className="motion-bar-grow"
                      fillOpacity={isActive ? 1 : 0.85}
                    />
                    {showTick && (
                      <text
                        x={xBase + barW + 1}
                        y={chartHeight + 22}
                        textAnchor="middle"
                        fontSize={10}
                        fill="currentColor"
                        fillOpacity={isActive ? 0.95 : 0.55}
                      >
                        {shortDateLabel(point.date)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      <section className="flex flex-col justify-between gap-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-fg">Phân bố Thiết bị</h3>
            <span className="text-[11px] tabular-nums text-muted">
              {formatCount(deviceSegments.total)} phiên
            </span>
          </div>
          <div className="mt-3 flex h-3 w-full overflow-hidden rounded-full bg-canvas">
            {deviceSegments.hasData ? (
              deviceSegments.items.map(
                (seg) =>
                  seg.count > 0 && (
                    <div
                      key={seg.key}
                      style={{ width: `${Math.max(4, seg.pct)}%` }}
                      title={`${seg.label}: ${formatCount(seg.count)} (${seg.pct}%)`}
                      className={`${seg.colorCls} transition-[width,opacity] duration-200`}
                    />
                  ),
              )
            ) : (
              <div className="h-full w-full bg-chip" />
            )}
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
            {deviceSegments.items.map((seg) => (
              <div
                key={seg.key}
                className="flex items-center justify-between rounded-xl border border-border bg-canvas/55 px-2.5 py-1.5"
              >
                <span className="flex items-center gap-1.5 text-muted">
                  <span className={`size-2 rounded-full ${seg.colorCls}`} />
                  <span>{seg.label}</span>
                </span>
                <span className="font-semibold tabular-nums text-fg">
                  {seg.pct}% <span className="text-[10px] text-muted">({formatCount(seg.count)})</span>
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="border-t border-border pt-4">
          <h3 className="text-sm font-bold text-fg">Nguồn truy cập hàng đầu (Referrers)</h3>
          {referrers.list.length === 0 ? (
            <p className="mt-2 text-xs text-muted">Chưa ghi nhận nguồn giới thiệu.</p>
          ) : (
            <div className="mt-2.5 space-y-2">
              {referrers.list.slice(0, 5).map((ref) => {
                const widthPct = Math.max(6, Math.round((ref.count / referrers.maxCount) * 100));
                return (
                  <div key={ref.domain} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-fg">
                        {ref.domain === "direct" || !ref.domain
                          ? "Trực tiếp (Direct)"
                          : ref.domain}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted">
                        {formatCount(ref.count)}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-canvas">
                      <div style={{ width: `${widthPct}%` }} className="h-full rounded-full bg-brand/80" />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
