"use client";

import { Bookmark } from "lucide-react";
import { useEffect, useState } from "react";

import { AdultPinGateWrapper } from "@/components/adult/AdultPinGateWrapper";
import { AdultVideoCard } from "@/components/adult/AdultVideoCard";
import { listAdultSaved } from "@/lib/adult-api";
import type { AdultVideoItem } from "@/lib/adult-types";

export default function AdultSavedPage() {
  const [items, setItems] = useState<AdultVideoItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const list = await listAdultSaved();
        if (!cancelled) setItems(list);
      } catch {
        if (!cancelled) setItems([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-xl font-extrabold text-white sm:text-2xl">
          <Bookmark className="size-5 text-rose-400" />
          <span>Video đã lưu 18+</span>
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          Bộ sưu tập yêu thích riêng tư, tách biệt khỏi mục Đã lưu phổ thông.
        </p>
      </div>

      <AdultPinGateWrapper>
        {loading ? (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, idx) => (
              <div key={idx} className="aspect-video animate-pulse rounded-2xl bg-zinc-900" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/50 p-10 text-center text-xs text-zinc-400">
            Bạn chưa lưu video nào trong khu vực 18+.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {items.map((video) => (
              <AdultVideoCard
                key={String(video.id)}
                video={video}
                aspect={video.type === "REELS" ? "portrait" : "landscape"}
              />
            ))}
          </div>
        )}
      </AdultPinGateWrapper>
    </div>
  );
}
