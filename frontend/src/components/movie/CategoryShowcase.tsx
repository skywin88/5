/* Lucian UX/UI Prompt #420 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#420 */
import Link from "next/link";
import type { ReactNode } from "react";

import { Thumb } from "@/components/movie/Thumb";
import {
  ChevronRightIcon,
  FilmIcon,
  FilmReelIcon,
  HeartOutlineIcon,
  SeriesIcon,
  TagIcon,
  ThinTrendingIcon,
} from "@/components/ui/icons";
import { ScrambleLabel } from "@/components/ui/ScrambleLabel";
import { formatCount } from "@/lib/format";

export interface CategoryShowcaseItem {
  id: string;
  title: string;
  href: string;
  count: number;
  backdropSrc: string | null;
  fallbackSrc?: string | null;
}

const ICONS: Record<string, ReactNode> = {
  "4k": <FilmReelIcon width={18} height={18} />,
  "phim-le": <FilmIcon width={18} height={18} />,
  "phim-bo": <SeriesIcon width={18} height={18} />,
  "hanh-dong": <ThinTrendingIcon width={18} height={18} />,
  "kinh-di": <TagIcon width={18} height={18} />,
  "tinh-cam": <HeartOutlineIcon width={18} height={18} />,
};

/**
 * Dai the kham pha nhanh 6 nhom noi dung noi bat ngay sau Hero Banner.
 * Ho tro ca Dark Mode lan Light Mode nho lop phu gradient dung token var(--surface).
 */
export function CategoryShowcase({
  items,
  title = "Bạn đang quan tâm gì?",
}: {
  items: CategoryShowcaseItem[];
  title?: string;
}) {
  if (items.length === 0) return null;

  return (
    <section aria-label={title}>
      <div className="mb-3.5 flex items-center justify-between gap-3 sm:mb-4">
        <h2 className="border-0 text-lg font-bold tracking-tight text-fg sm:text-xl">
          <ScrambleLabel text={title} triggerOnView />
        </h2>
      </div>

      <div className="ux grid grid-cols-3 gap-2.5 sm:gap-3.5 xl:grid-cols-6">
        {items.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            className="motion-card group relative flex min-h-[96px] flex-col justify-between overflow-hidden rounded-xl border border-white/10 bg-slate-950 p-3 transition-[transform,border-color] duration-200 ease-[var(--ease-out)] hover:border-brand/50 sm:min-h-[112px] sm:rounded-2xl sm:p-4"
          >
            {item.backdropSrc && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 overflow-hidden"
              >
                <Thumb
                  src={item.backdropSrc}
                  fallbackSrc={item.fallbackSrc}
                  alt=""
                  sizes="(max-width: 640px) 33vw, (max-width: 1280px) 33vw, 240px"
                  className="scale-105 opacity-60 transition-transform duration-500 ease-[var(--ease-out)] group-hover:scale-110"
                />
              </div>
            )}

            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/55 to-slate-950/25"
            />

            <div className="relative z-10 flex items-center justify-between gap-2">
              <span className="inline-flex text-white drop-shadow-sm transition-transform duration-300 ease-[var(--ease-out)] group-hover:scale-110">
                {ICONS[item.id] ?? <FilmReelIcon width={18} height={18} />}
              </span>
              <ChevronRightIcon
                width={15}
                height={15}
                className="hidden text-white/60 transition-[transform,color] duration-200 ease-[var(--ease-out)] group-hover:translate-x-0.5 group-hover:text-brand sm:block"
              />
            </div>

            <div className="relative z-10 mt-3">
              <h3 className="truncate text-xs font-bold leading-snug text-white transition-colors duration-200 group-hover:text-brand sm:text-[15px]">
                {item.title}
              </h3>
              <p className="mt-0.5 truncate text-[10px] tabular-nums text-white/75 sm:text-xs">
                {item.count > 0 ? `${formatCount(item.count)} phim` : "Khám phá ngay"}
              </p>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
