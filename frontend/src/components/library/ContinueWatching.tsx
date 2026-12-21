"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Thumb } from "@/components/movie/Thumb";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  InfoIcon,
  PlayIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { ScrambleLabel } from "@/components/ui/ScrambleLabel";
import { getBestMovieImage, getFallbackMovieImage } from "@/lib/format";
import { toSummary, useSnapshotImageHeal, useWatchHistory, type HistoryEntry } from "@/lib/library";
import { movieInfoHref, watchEpisodeHref } from "@/lib/movie-routes";
import { useDragScroll } from "@/lib/useDragScroll";

/**
 * Dai "Tiep tuc xem" dat ngay dau trang chu, giong ke goi y cua YouTube.
 * Tu an di khi chua xem phim nao nen khong lam trong trang cua nguoi dung moi.
 */
export function ContinueWatching({
  limit = 12,
  title = "Tiếp tục xem",
}: {
  limit?: number;
  title?: string;
}) {
  const { history, remove, refreshImages } = useWatchHistory();
  const requestHeal = useSnapshotImageHeal(refreshImages);
  const trackRef = useRef<HTMLUListElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });
  const { isDragging, dragHandlers } = useDragScroll(trackRef);

  const measure = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ left: el.scrollLeft > 4, right: el.scrollLeft < max - 4 });
  }, []);

  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure, history.length]);

  const scroll = useCallback((direction: 1 | -1) => {
    const el = trackRef.current;
    if (!el) return;
    el.scrollBy({ left: direction * el.clientWidth * 0.78, behavior: "smooth" });
  }, []);

  if (history.length === 0) {
    return null;
  }

  return (
    <section className="mb-10">
      <div className="seasonal-section-bar mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h2 className="text-lg font-bold tracking-tight text-fg sm:text-xl">
            <ScrambleLabel text={title} triggerOnView />
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-1.5 sm:flex">
            <button
              type="button"
              onClick={() => scroll(-1)}
              disabled={!edges.left}
              aria-label="Cuộn Tiếp tục xem sang trái"
              className="grid size-8 place-items-center rounded-full border border-border bg-surface/80 text-fg backdrop-blur-sm transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-30"
            >
              <ChevronLeftIcon width={18} height={18} />
            </button>
            <button
              type="button"
              onClick={() => scroll(1)}
              disabled={!edges.right}
              aria-label="Cuộn Tiếp tục xem sang phải"
              className="grid size-8 place-items-center rounded-full border border-border bg-surface/80 text-fg backdrop-blur-sm transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-30"
            >
              <ChevronRightIcon width={18} height={18} />
            </button>
          </div>

          <Link
            href="/dang-xem"
            className="inline-flex items-center gap-1 rounded-full border border-border bg-chip px-3.5 py-1.5 text-xs font-medium text-fg transition hover:border-brand/45 hover:bg-chip-hover"
          >
            Xem tất cả
            <ChevronRightIcon width={14} height={14} />
          </Link>
        </div>
      </div>

      <ul
        ref={trackRef}
        {...dragHandlers}
        className={`no-scrollbar -mx-5 flex snap-x snap-mandatory select-none gap-4 overflow-x-auto px-5 pb-2 sm:-mx-8 sm:px-8 lg:-mx-12 lg:px-12 ${
          isDragging ? "cursor-grabbing" : edges.left || edges.right ? "cursor-grab" : ""
        }`}
      >
        {history.slice(0, limit).map((entry) => (
          <li key={`${entry.provider}:${entry.slug}`} className="w-[230px] shrink-0 snap-start sm:w-[265px]">
            <ContinueCard
              entry={entry}
              onRemove={() => remove(entry.slug, entry.provider)}
              onImageExhausted={() => requestHeal(entry)}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function ContinueCard({
  entry,
  onRemove,
  onImageExhausted,
}: {
  entry: HistoryEntry;
  onRemove: () => void;
  onImageExhausted: () => void;
}) {
  const summary = toSummary(entry);
  const primarySrc = getBestMovieImage(summary, "landscape");
  const fallbackSrc = getFallbackMovieImage(summary, "landscape");
  const infoHref = movieInfoHref(entry.slug, entry.provider);
  const episodeSlug =
    entry.episodeSlug?.trim() ||
    (entry.episodeIndex >= 0 ? `tap-${entry.episodeIndex + 1}` : null);
  const playHref = episodeSlug
    ? watchEpisodeHref({
        slug: entry.slug,
        episodeSlug,
        provider: entry.provider,
        serverIndex: entry.serverIndex,
      })
    : `${infoHref}${infoHref.includes("?") ? "&" : "?"}play=1`;

  useEffect(() => {
    if (!primarySrc && !fallbackSrc) {
      onImageExhausted();
    }
  }, [primarySrc, fallbackSrc, onImageExhausted]);

  return (
    <article className="group">
      <div className="relative aspect-video overflow-hidden rounded-[var(--ux-radius-card,0.5rem)] bg-surface">
        <Thumb
          src={primarySrc}
          fallbackSrc={fallbackSrc}
          expectedAspect="landscape"
          onExhausted={onImageExhausted}
          alt={entry.name}
          sizes="256px"
          className="transition-transform duration-300 group-hover:scale-[1.03]"
        />

        <Link href={playHref} aria-label={`Xem tiếp ${entry.name}`} className="absolute inset-0" />

        {/* Lop phu nhac lai day la phim dang xem do. */}
        <span className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center gap-1 bg-gradient-to-t from-black/85 to-transparent px-2 pb-2 pt-6 text-[11px] font-medium text-white">
          <PlayIcon width={14} height={14} />
          {entry.episodeName ?? "Xem tiếp"}
        </span>

        <div className="absolute right-2 top-2 flex items-center gap-1.5 opacity-0 transition focus-within:opacity-100 group-hover:opacity-100">
          <Link
            href={infoHref}
            aria-label={`Thông tin phim ${entry.name}`}
            title="Thông tin phim"
            className="grid size-8 place-items-center rounded-full bg-black/70 text-white transition hover:bg-black/90"
          >
            <InfoIcon width={16} height={16} />
          </Link>
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Xoá ${entry.name} khỏi lịch sử`}
            title="Xoá khỏi lịch sử"
            className="grid size-8 place-items-center rounded-full bg-black/70 text-white transition hover:bg-black/90"
          >
            <TrashIcon width={18} height={18} />
          </button>
        </div>
      </div>

      <h3 className="line-clamp-2-title mt-2 text-sm font-medium leading-5 text-fg">
        <Link href={infoHref}>{entry.name}</Link>
      </h3>
    </article>
  );
}
