"use client";

import { Eye, Heart, Trophy, Upload } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AvatarWithFrame, resolveAvatarBadge } from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import { getAdultLeaderboard, rewriteAdultProxyUrl } from "@/lib/adult-api";
import type { AdultLeaderboardEntry } from "@/lib/adult-types";
import {
  normalizeNameTier,
  resolveNameTierClass,
  resolveRankBadgeLabel,
} from "@/lib/name-tier";

type Period = "day" | "week" | "month" | "all";

const PERIOD_TABS: Array<{ id: Period; label: string }> = [
  { id: "day", label: "Hôm nay" },
  { id: "week", label: "Tuần này" },
  { id: "month", label: "Tháng này" },
  { id: "all", label: "Tất cả" },
];

export default function AdultLeaderboardPage() {
  const [period, setPeriod] = useState<Period>("week");
  const [entries, setEntries] = useState<AdultLeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const list = await getAdultLeaderboard(period);
        if (!cancelled) setEntries(list);
      } catch {
        if (!cancelled) setEntries([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [period]);

  const handleSelectPeriod = useCallback((next: Period) => {
    setLoading(true);
    setPeriod(next);
  }, []);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-white sm:text-2xl">
            <Trophy className="size-5 text-amber-400" />
            <span>Bảng xếp hạng Uploader 18+</span>
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Top 1, Top 2, Top 3 được vinh danh màu tên đặc quyền trên toàn khu vực 18+ &amp; cộng đồng.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PERIOD_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectPeriod(tab.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                period === tab.id
                  ? "bg-rose-600 text-white"
                  : "border border-zinc-800 bg-zinc-900 text-zinc-300 hover:text-white"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="space-y-2.5">
          {Array.from({ length: 5 }, (_, idx) => (
            <div key={idx} className="h-16 animate-pulse rounded-2xl bg-zinc-900" />
          ))}
        </div>
      ) : entries.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/50 p-10 text-center text-xs text-zinc-400">
          Chưa có dữ liệu bảng xếp hạng cho kỳ này.
        </div>
      ) : (
        <div className="space-y-2.5">
          {entries.map((item) => {
            const tier = normalizeNameTier(item.nameTier, item.rank);
            const tierCls = resolveNameTierClass(tier);
            const badgeLabel = resolveRankBadgeLabel(tier);
            const avatarUrl = rewriteAdultProxyUrl(item.avatarUrl) || null;
            const badgeMeta = item as AdultLeaderboardEntry & {
              vipActive?: boolean;
              communityRole?: string | null;
            };
            const frameBadge = resolveAvatarBadge({
              vipActive: badgeMeta.vipActive,
              communityRole: badgeMeta.communityRole,
            });
            return (
              <div
                key={item.userId}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 transition hover:border-rose-500/45"
              >
                <div className="flex min-w-0 items-center gap-3.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-zinc-700 bg-zinc-950 font-mono text-sm font-extrabold text-white">
                    #{item.rank}
                  </span>
                  <UserActionPopover
                    adultMode
                    userId={item.userId}
                    handle={item.handle}
                    displayName={item.displayName}
                    avatarUrl={avatarUrl}
                    vipActive={badgeMeta.vipActive}
                    communityRole={badgeMeta.communityRole}
                    triggerClassName="inline-flex min-w-0 items-center gap-2.5 rounded-xl hover:opacity-90"
                  >
                    <AvatarWithFrame
                      src={avatarUrl}
                      alt={item.displayName}
                      fallbackText={item.displayName}
                      badge={frameBadge}
                      size={36}
                    />
                    <span className="min-w-0 text-left">
                      <span className="flex items-center gap-2">
                        <span className={`truncate text-sm ${tierCls || "font-bold text-white"}`}>
                          {item.displayName}
                        </span>
                        {badgeLabel && (
                          <span className="shrink-0 rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] font-bold text-zinc-200">
                            {badgeLabel}
                          </span>
                        )}
                      </span>
                      <span className="block truncate text-[11px] text-zinc-400">
                        @{item.handle || item.userId}
                      </span>
                    </span>
                  </UserActionPopover>
                </div>

                <Link
                  href={`/phim18/kenh/${encodeURIComponent(item.handle || item.userId)}`}
                  className="flex flex-wrap items-center gap-4 text-xs text-zinc-300 hover:text-white"
                >
                  <span className="inline-flex items-center gap-1">
                    <Upload className="size-3.5 text-zinc-400" />
                    {item.uploadCount} video
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Eye className="size-3.5 text-zinc-400" />
                    {(item.viewCount ?? 0).toLocaleString("vi-VN")}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Heart className="size-3.5 text-rose-400" />
                    {(item.likeCount ?? 0).toLocaleString("vi-VN")}
                  </span>
                  <span className="rounded-lg bg-zinc-950 px-2.5 py-1 font-mono text-xs font-bold text-amber-300">
                    {(item.score ?? 0).toLocaleString("vi-VN")} điểm
                  </span>
                </Link>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
