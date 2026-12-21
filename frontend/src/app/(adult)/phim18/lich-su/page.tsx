"use client";

import { History, Play, Trash2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AdultPinGateWrapper } from "@/components/adult/AdultPinGateWrapper";
import { formatDurationClock } from "@/components/adult/AdultVideoCard";
import { clearAdultHistory, listAdultHistory } from "@/lib/adult-api";
import type { AdultHistoryEntry } from "@/lib/adult-types";

export default function AdultHistoryPage() {
  const [entries, setEntries] = useState<AdultHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [armedClear, setArmedClear] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const list = await listAdultHistory();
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
  }, []);

  const handleClear = useCallback(async () => {
    if (!armedClear) {
      setArmedClear(true);
      return;
    }
    setArmedClear(false);
    try {
      await clearAdultHistory();
      setEntries([]);
    } catch {
      // Bo qua loi tam thoi.
    }
  }, [armedClear]);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-extrabold text-white sm:text-2xl">
            <History className="size-5 text-rose-400" />
            <span>Lịch sử xem 18+</span>
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Lưu trữ riêng tư, không đồng bộ ra mục Đang xem ở trang chủ phổ thông.
          </p>
        </div>

        {entries.length > 0 && (
          <button
            type="button"
            onClick={() => void handleClear()}
            className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-semibold transition ${
              armedClear
                ? "border-rose-500 bg-rose-600 text-white"
                : "border-zinc-800 bg-zinc-900 text-rose-300 hover:border-rose-500/50"
            }`}
          >
            <Trash2 className="size-3.5" />
            <span>{armedClear ? "Xác nhận xóa hết?" : "Xóa toàn bộ lịch sử"}</span>
          </button>
        )}
      </div>

      <AdultPinGateWrapper>
        {loading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, idx) => (
              <div key={idx} className="aspect-video animate-pulse rounded-2xl bg-zinc-900" />
            ))}
          </div>
        ) : entries.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/50 p-10 text-center text-xs text-zinc-400">
            Bạn chưa có lịch sử xem nào trong khu vực 18+.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {entries.map((entry) => {
              const href =
                entry.type === "REELS"
                  ? `/phim18/clip-ngan?slug=${encodeURIComponent(entry.slug)}`
                  : `/phim18/xem/${encodeURIComponent(entry.slug)}`;
              const pct =
                entry.durationSec > 0
                  ? Math.min(100, Math.round((entry.progressSec / entry.durationSec) * 100))
                  : 0;
              return (
                <Link
                  key={`${entry.videoId}:${entry.slug}`}
                  href={href}
                  className="group overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-900/75 transition hover:border-rose-500/45"
                >
                  <div className="relative aspect-video bg-zinc-950">
                    {entry.thumbUrl || entry.posterUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={entry.thumbUrl || entry.posterUrl}
                        alt={entry.title}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="grid h-full w-full place-items-center text-zinc-600">
                        <Play className="size-8" />
                      </div>
                    )}
                    <span className="absolute bottom-2 right-2 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">
                      {formatDurationClock(entry.progressSec)} / {formatDurationClock(entry.durationSec)}
                    </span>
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-zinc-800">
                      <div className="h-full bg-rose-500" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="p-3">
                    <h2 className="line-clamp-2 text-xs font-bold text-white group-hover:text-rose-200">
                      {entry.title}
                    </h2>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </AdultPinGateWrapper>
    </div>
  );
}
