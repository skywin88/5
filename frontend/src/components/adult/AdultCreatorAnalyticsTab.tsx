"use client";

import { Activity, Clock, Coins, Eye, Heart, MessageCircle, Search, Users } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { AvatarWithFrame, resolveAvatarBadge } from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import { getCreatorAnalytics, rewriteAdultProxyUrl } from "@/lib/adult-api";
import type {
  CreatorAnalyticsRange,
  CreatorAnalyticsSeriesPoint,
  CreatorAnalyticsView,
} from "@/lib/adult-types";

interface AdultCreatorAnalyticsTabProps {
  creatorUserId: string;
}

type MetricKey = "views" | "watchMinutes" | "tokens" | "likes" | "comments" | "subscribers";

const RANGE_OPTIONS: Array<{ id: CreatorAnalyticsRange; label: string }> = [
  { id: "today", label: "Hôm nay" },
  { id: "7d", label: "7 ngày" },
  { id: "30d", label: "30 ngày" },
  { id: "365d", label: "365 ngày" },
];

const METRIC_CARDS: Array<{
  key: MetricKey;
  label: string;
  icon: typeof Eye;
}> = [
  { key: "views", label: "Lượt xem", icon: Eye },
  { key: "watchMinutes", label: "Phút xem", icon: Clock },
  { key: "tokens", label: "Token nhận được", icon: Coins },
  { key: "likes", label: "Lượt thích", icon: Heart },
  { key: "comments", label: "Bình luận", icon: MessageCircle },
  { key: "subscribers", label: "Người đăng ký", icon: Users },
];

function formatShortDateLabel(raw: string): string {
  if (!raw) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    return `${raw.slice(8, 10)}/${raw.slice(5, 7)}`;
  }
  if (/^\d{4}-\d{2}$/.test(raw)) {
    return `${raw.slice(5, 7)}/${raw.slice(2, 4)}`;
  }
  return raw;
}

function buildPolylinePoints(
  series: CreatorAnalyticsSeriesPoint[],
  key: MetricKey,
  width: number,
  height: number,
  padX: number,
  padY: number,
  maxVal: number,
): string {
  if (series.length === 0) return "";
  const usableW = Math.max(1, width - padX * 2);
  const usableH = Math.max(1, height - padY * 2);
  if (series.length === 1) {
    const val = Number(series[0]?.[key] ?? 0);
    const y = padY + usableH - (val / maxVal) * usableH;
    return `${padX},${y.toFixed(1)} ${(width - padX).toFixed(1)},${y.toFixed(1)}`;
  }
  return series
    .map((pt, idx) => {
      const val = Number(pt?.[key] ?? 0);
      const x = padX + (idx / (series.length - 1)) * usableW;
      const y = padY + usableH - (val / maxVal) * usableH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

export function AdultCreatorAnalyticsTab({ creatorUserId }: AdultCreatorAnalyticsTabProps) {
  const [range, setRange] = useState<CreatorAnalyticsRange>("7d");
  const [metric, setMetric] = useState<MetricKey>("views");
  const [subQuery, setSubQuery] = useState("");
  const [data, setData] = useState<CreatorAnalyticsView | null>(null);
  const [loading, setLoading] = useState(true);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [lastTickAt, setLastTickAt] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reqSeqRef = useRef(0);

  const loadAnalytics = useCallback(async (targetRange: CreatorAnalyticsRange, targetQuery: string) => {
    const seq = ++reqSeqRef.current;
    try {
      const res = await getCreatorAnalytics(targetRange, targetQuery.trim() || undefined);
      if (seq === reqSeqRef.current) {
        setData(res);
      }
    } catch {
      // Giu du lieu cu neu tam loi mang
    } finally {
      if (seq === reqSeqRef.current) {
        setLoading(false);
      }
    }
  }, []);

  const latestParamsRef = useRef({ range, subQuery });
  const loadAnalyticsRef = useRef(loadAnalytics);

  useEffect(() => {
    latestParamsRef.current = { range, subQuery };
    loadAnalyticsRef.current = loadAnalytics;
  }, [loadAnalytics, range, subQuery]);

  useEffect(() => {
    const delayMs = subQuery.trim() ? 260 : 0;
    const timer = setTimeout(() => {
      setLoading(true);
      void loadAnalytics(range, subQuery);
    }, delayMs);
    return () => clearTimeout(timer);
  }, [loadAnalytics, range, subQuery]);

  useEffect(() => {
    if (!creatorUserId || typeof EventSource === "undefined") return;
    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let es: EventSource | null = null;

    const connect = (attempt: number) => {
      if (closed) return;
      es = new EventSource("/api/adult/events");
      const handleTick = (evt: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(evt.data) as { creatorUserId?: string };
          if (parsed?.creatorUserId && parsed.creatorUserId !== creatorUserId) return;
        } catch {
          // Van lam moi neu goi SSE khong kem payload JSON.
        }
        setLastTickAt(new Date().toLocaleTimeString("vi-VN"));
        if (debounceRef.current) clearTimeout(debounceRef.current);
        debounceRef.current = setTimeout(() => {
          const cur = latestParamsRef.current;
          void loadAnalyticsRef.current(cur.range, cur.subQuery);
        }, 900);
      };
      es.addEventListener("analytics_tick", handleTick as EventListener);
      es.onerror = () => {
        es?.close();
        if (!closed) {
          const delay = Math.min(15_000, 1000 * 2 ** attempt);
          retryTimer = setTimeout(() => connect(attempt + 1), delay);
        }
      };
    };

    connect(0);
    const poll = setInterval(() => {
      const cur = latestParamsRef.current;
      void loadAnalyticsRef.current(cur.range, cur.subQuery);
    }, 25_000);

    return () => {
      closed = true;
      es?.close();
      if (retryTimer) clearTimeout(retryTimer);
      if (debounceRef.current) clearTimeout(debounceRef.current);
      clearInterval(poll);
    };
  }, [creatorUserId]);

  const currentSeries = useMemo(() => data?.currentSeries ?? [], [data?.currentSeries]);
  const previousSeries = useMemo(() => data?.previousSeries ?? [], [data?.previousSeries]);

  const maxChartVal = useMemo(() => {
    let maxV = 1;
    for (const p of currentSeries) maxV = Math.max(maxV, Number(p[metric] ?? 0));
    for (const p of previousSeries) maxV = Math.max(maxV, Number(p[metric] ?? 0));
    return maxV;
  }, [currentSeries, metric, previousSeries]);

  const chartWidth = 760;
  const chartHeight = 200;
  const padX = 22;
  const padY = 18;

  const curPoints = useMemo(
    () => buildPolylinePoints(currentSeries, metric, chartWidth, chartHeight, padX, padY, maxChartVal),
    [currentSeries, maxChartVal, metric],
  );
  const prevPoints = useMemo(
    () => buildPolylinePoints(previousSeries, metric, chartWidth, chartHeight, padX, padY, maxChartVal),
    [maxChartVal, metric, previousSeries],
  );

  const activeMetricMeta = METRIC_CARDS.find((m) => m.key === metric) ?? METRIC_CARDS[0];
  const hoveredPoint = hoverIdx != null ? currentSeries[hoverIdx] ?? null : null;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/85 p-5">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-extrabold text-amber-300">Thống kê</h2>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
              <Activity className="size-3" />
              Realtime {lastTickAt ? `· ${lastTickAt}` : ""}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            Số liệu từ video của bạn · Cập nhật theo thời gian thực · Lưu lịch sử tới 365 ngày
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                range === opt.id
                  ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm shadow-blue-600/30"
                  : "border border-border bg-canvas text-muted hover:text-fg"
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {METRIC_CARDS.map((card) => {
          const Icon = card.icon;
          const active = metric === card.key;
          const rawVal = data ? Number(data[card.key] ?? 0) : 0;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => setMetric(card.key)}
              className={`rounded-2xl border p-3.5 text-left transition ${
                active
                  ? "border-sky-400 bg-sky-500/10 ring-1 ring-sky-400/50"
                  : "border-border bg-surface/80 hover:border-sky-400/35"
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-muted">
                <span className="truncate">{card.label}</span>
                <Icon className={`size-3.5 shrink-0 ${active ? "text-sky-400" : "text-muted"}`} />
              </div>
              <p className="mt-2 text-lg font-extrabold text-fg tabular-nums">
                {loading && !data ? "—" : (Number.isFinite(rawVal) ? rawVal : 0).toLocaleString("vi-VN")}
              </p>
            </button>
          );
        })}
      </div>

      <section className="rounded-2xl border border-border bg-surface/85 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">{activeMetricMeta.label} theo ngày</h3>
            {hoveredPoint && (
              <p className="text-xs text-sky-300">
                {hoveredPoint.label}:{" "}
                <strong>{Number(hoveredPoint[metric] ?? 0).toLocaleString("vi-VN")}</strong>{" "}
                {activeMetricMeta.label.toLowerCase()}
              </p>
            )}
          </div>
          <div className="flex items-center gap-4 text-[11px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm bg-sky-500" />
              Kỳ này
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-2.5 rounded-sm bg-zinc-500" />
              Kỳ trước
            </span>
          </div>
        </div>

        {currentSeries.length === 0 ? (
          <div className="grid h-44 place-items-center text-xs text-muted">
            Chưa có dữ liệu biểu đồ cho khoảng thời gian này.
          </div>
        ) : (
          <div className="relative overflow-x-auto">
            <svg viewBox={`0 0 ${chartWidth} ${chartHeight + 28}`} className="h-52 w-full min-w-[460px] select-none">
              {[0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = padY + (1 - ratio) * (chartHeight - padY * 2);
                return (
                  <line
                    key={ratio}
                    x1={padX}
                    x2={chartWidth - padX}
                    y1={y}
                    y2={y}
                    stroke="rgba(255,255,255,0.06)"
                    strokeWidth="1"
                  />
                );
              })}

              {prevPoints && (
                <polyline
                  fill="none"
                  stroke="#71717a"
                  strokeWidth="1.8"
                  strokeDasharray="4 4"
                  points={prevPoints}
                />
              )}

              {curPoints && (
                <polyline
                  fill="none"
                  stroke="#0ea5e9"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={curPoints}
                />
              )}

              {currentSeries.map((pt, idx) => {
                const x =
                  currentSeries.length === 1
                    ? chartWidth / 2
                    : padX + (idx / (currentSeries.length - 1)) * (chartWidth - padX * 2);
                const val = Number(pt[metric] ?? 0);
                const y =
                  padY +
                  (chartHeight - padY * 2) -
                  (val / maxChartVal) * (chartHeight - padY * 2);
                const showLabel =
                  currentSeries.length <= 12 ||
                  idx === 0 ||
                  idx === currentSeries.length - 1 ||
                  idx % Math.ceil(currentSeries.length / 8) === 0;
                return (
                  <g
                    key={pt.label}
                    onMouseEnter={() => setHoverIdx(idx)}
                    onMouseLeave={() => setHoverIdx(null)}
                    className="cursor-pointer"
                  >
                    <circle
                      cx={x}
                      cy={y}
                      r={hoverIdx === idx ? 5 : 3.2}
                      fill={hoverIdx === idx ? "#38bdf8" : "#0ea5e9"}
                    />
                    <rect x={x - 14} y={0} width={28} height={chartHeight} fill="transparent" />
                    {showLabel && (
                      <text x={x} y={chartHeight + 18} textAnchor="middle" fill="#71717a" fontSize="10">
                        {formatShortDateLabel(pt.label)}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      <section className="overflow-hidden rounded-2xl border border-border bg-surface/85">
        <div className="border-b border-border px-5 py-3.5">
          <h3 className="text-sm font-bold text-fg">
            Video nổi bật ({RANGE_OPTIONS.find((r) => r.id === range)?.label})
          </h3>
        </div>
        {(data?.topVideos ?? []).length === 0 ? (
          <p className="p-6 text-center text-xs text-muted">Chưa có video nào trong kỳ thống kê.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-canvas/60 text-[11px] uppercase text-muted">
                <tr>
                  <th className="px-4 py-3">Video</th>
                  <th className="px-4 py-3 text-right">Lượt xem</th>
                  <th className="px-4 py-3 text-right">Phút xem</th>
                  <th className="px-4 py-3 text-right">Thích</th>
                  <th className="px-4 py-3 text-right">Bình luận</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {(data?.topVideos ?? []).map((v) => (
                  <tr key={String(v.videoId)} className="hover:bg-canvas/40">
                    <td className="px-4 py-3">
                      <Link
                        href={
                          v.type === "REELS"
                            ? `/phim18/clip-ngan?slug=${encodeURIComponent(v.slug)}`
                            : `/phim18/xem/${encodeURIComponent(v.slug)}`
                        }
                        className="font-semibold text-fg hover:text-sky-400"
                      >
                        {v.title}
                      </Link>
                      {v.visibility === "PRIVATE_AGE_18" && (
                        <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                          18+ Riêng tư
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right font-semibold tabular-nums text-fg">
                      {(v.views ?? 0).toLocaleString("vi-VN")}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-muted">
                      {(v.watchMinutes ?? 0).toLocaleString("vi-VN")}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-fg">
                      {(v.likes ?? 0).toLocaleString("vi-VN")}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-muted">
                      {(v.comments ?? 0).toLocaleString("vi-VN")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">Người đăng ký mới</h3>
          <span className="text-xs font-semibold text-muted">
            {(data?.subscribers ?? 0).toLocaleString("vi-VN")} người đăng ký
          </span>
        </div>

        <div className="relative max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted" />
          <input
            type="search"
            value={subQuery}
            onChange={(e) => setSubQuery(e.target.value)}
            placeholder="Tìm người đăng ký..."
            className="h-9 w-full rounded-xl border border-border bg-canvas pl-8 pr-3 text-xs text-fg outline-none focus:border-sky-400"
          />
        </div>

        {(data?.recentSubscribers ?? []).length === 0 ? (
          <p className="rounded-xl border border-dashed border-border bg-canvas/50 py-6 text-center text-xs text-muted">
            Chưa có ai đăng ký kênh của bạn.
          </p>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {(data?.recentSubscribers ?? []).map((sub) => {
              const subAvatarUrl = rewriteAdultProxyUrl(sub.avatarUrl) || null;
              const subBadge = sub as typeof sub & {
                vipActive?: boolean;
                communityRole?: string | null;
              };
              return (
                <UserActionPopover
                  key={sub.userId}
                  adultMode
                  userId={sub.userId}
                  handle={sub.handle}
                  displayName={sub.displayName}
                  avatarUrl={subAvatarUrl}
                  vipActive={subBadge.vipActive}
                  communityRole={subBadge.communityRole}
                  triggerClassName="flex w-full items-center gap-2.5 rounded-xl border border-border bg-canvas/70 p-2.5 transition hover:border-sky-400/50"
                >
                  <AvatarWithFrame
                    src={subAvatarUrl}
                    alt={sub.displayName}
                    fallbackText={sub.displayName}
                    badge={resolveAvatarBadge({
                      vipActive: subBadge.vipActive,
                      communityRole: subBadge.communityRole,
                    })}
                    size={32}
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-xs font-bold text-fg">{sub.displayName}</span>
                    <span className="block truncate text-[10px] text-muted">
                      {sub.handle ? `@${sub.handle}` : sub.userId}
                    </span>
                  </span>
                </UserActionPopover>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
