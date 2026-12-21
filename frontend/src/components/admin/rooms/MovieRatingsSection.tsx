"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { SearchIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { listMovieRatings, resetMovieRating } from "../shared/community-api";
import type { MovieRatingSummary } from "../shared/community-types";

interface MovieRatingsSectionProps {
  canDelete: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function MovieRatingsSection({
  canDelete,
  round,
  onNotify,
  onRefresh,
}: MovieRatingsSectionProps) {
  const [ratings, setRatings] = useState<MovieRatingSummary[] | null>(null);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadRatings() {
      try {
        const list = await listMovieRatings();
        if (cancelled) return;
        setRatings(list);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được bảng điểm phim.");
        }
      }
    }
    void loadRatings();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const handleReset = useCallback(
    async (item: MovieRatingSummary) => {
      if (!canDelete || busyKey) return;
      if (confirmKey !== item.key) {
        setConfirmKey(item.key);
        return;
      }
      setBusyKey(item.key);
      try {
        await resetMovieRating(item.key);
        setRatings((prev) => (prev ?? []).filter((r) => r.key !== item.key));
        setConfirmKey(null);
        onNotify("ok", `Đã reset điểm đánh giá của phim "${item.movieName || item.slug}".`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không reset được điểm phim.");
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, canDelete, confirmKey, onNotify, onRefresh],
  );

  const filteredRatings = useMemo(() => {
    const list = ratings ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.movieName.toLowerCase().includes(q) ||
        r.slug.toLowerCase().includes(q) ||
        r.key.toLowerCase().includes(q),
    );
  }, [query, ratings]);

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-fg">
            Tổng hợp Điểm Đánh giá Phim ({ratings?.length ?? 0})
          </h3>
          <p className="mt-0.5 text-muted">
            Theo dõi điểm đánh giá cộng đồng theo từng phim và đặt lại (reset) khi cần thiết.
          </p>
        </div>
        <div className="relative min-w-[220px]">
          <SearchIcon
            width={14}
            height={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Tìm tên phim hoặc slug..."
            className="w-full rounded-full border border-border bg-canvas py-1.5 pl-8 pr-3 text-fg outline-none focus:border-brand/60"
          />
        </div>
      </div>

      {error ? (
        <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-red-300">
          {error}
        </p>
      ) : !ratings ? (
        <div className="skeleton h-32 rounded-xl" />
      ) : filteredRatings.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted">
          Chưa có dữ liệu điểm đánh giá nào.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-border bg-canvas/55">
          <table className="w-full min-w-[540px] text-left text-xs">
            <thead className="border-b border-border bg-canvas/70 text-[11px] uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-2.5">Phim</th>
                <th className="px-4 py-2.5">Nguồn / Slug</th>
                <th className="px-4 py-2.5">Điểm trung bình</th>
                <th className="px-4 py-2.5">Lượt bình chọn</th>
                <th className="px-4 py-2.5 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filteredRatings.map((row) => (
                <tr key={row.key} className="hover:bg-surface-hover/40">
                  <td className="px-4 py-2.5 font-semibold text-fg">
                    {row.movieName || row.slug}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-muted">
                    {row.provider} · {row.slug}
                  </td>
                  <td className="px-4 py-2.5 font-bold tabular-nums text-amber-300">
                    {Number(row.avgRating || 0).toFixed(1)} ★
                  </td>
                  <td className="px-4 py-2.5 tabular-nums text-fg">{row.totalVotes}</td>
                  <td className="px-4 py-2.5 text-right">
                    {canDelete && (
                      <button
                        type="button"
                        disabled={busyKey === row.key}
                        onMouseLeave={() => setConfirmKey(null)}
                        onClick={() => void handleReset(row)}
                        className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
                          confirmKey === row.key
                            ? "bg-red-600 text-white"
                            : "border border-border bg-surface text-fg hover:border-red-500/40 hover:text-red-300"
                        }`}
                      >
                        {confirmKey === row.key ? "Xác nhận Reset?" : "Reset điểm"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
