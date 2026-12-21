/* Lucian UX/UI Prompt #022 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#022 */
"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  BookmarkFilledIcon,
  BookmarkIcon,
  HeartFilledIcon,
  HeartOutlineIcon,
} from "@/components/ui/icons";
import { useFavorites } from "@/lib/library";
import type { MovieDetail, MovieSummary } from "@/lib/types";

interface SaveButtonProps {
  movie: MovieSummary | MovieDetail;
  /** "icon" cho goc the phim, "pill" cho trang xem phim, "heart" cho Hero OTT. */
  variant?: "icon" | "pill" | "heart";
  /** An chu tren man hinh nho (< sm) khi dung dang pill de thanh cong cu gon gang. */
  compactMobile?: boolean;
  className?: string;
}

const BURST_ANGLES = [0, 51, 103, 154, 206, 257, 309];

/**
 * Nut luu / yeu thich phim.
 *
 * Hai trang thai dung chung mot cay DOM, chi khac thuoc tinh `data-saved`
 * de server va client render giong nhau, tranh lech hydrate.
 */
export function SaveButton({
  movie,
  variant = "icon",
  compactMobile = false,
  className = "",
}: SaveButtonProps) {
  const { isSaved, toggle } = useFavorites();
  const saved = isSaved(movie.slug, movie.provider);
  const [popping, setPopping] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const handleClick = useCallback(() => {
    const nextSaved = !saved;
    toggle(movie);
    if (variant === "heart" && nextSaved) {
      setPopping(false);
      if (timerRef.current) clearTimeout(timerRef.current);
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = requestAnimationFrame(() => {
        setPopping(true);
        timerRef.current = setTimeout(() => setPopping(false), 750);
      });
    }
  }, [saved, toggle, movie, variant]);

  if (variant === "heart") {
    return (
      <button
        type="button"
        onClick={handleClick}
        data-saved={saved ? "true" : "false"}
        aria-pressed={saved}
        aria-label={saved ? "Bỏ yêu thích" : "Thêm vào yêu thích"}
        title={saved ? "Bỏ yêu thích" : "Yêu thích"}
        suppressHydrationWarning
        className={`ux motion-btn relative grid size-12 place-items-center rounded-full border border-white/25 bg-white/10 text-white backdrop-blur-md hover:scale-105 hover:bg-white/20 data-[saved=true]:border-rose-400/50 data-[saved=true]:bg-rose-500/20 data-[saved=true]:text-rose-400 ${
          popping ? "u022-pop" : ""
        } ${className}`}
      >
        <span
          className="u022-ring pointer-events-none absolute inset-0 rounded-full border-rose-400 opacity-0"
          aria-hidden="true"
        />
        {BURST_ANGLES.map((angle) => (
          <span
            key={angle}
            aria-hidden="true"
            style={{ transform: `rotate(${angle}deg)` }}
            className="u022-dot pointer-events-none absolute left-1/2 top-1/2 h-0 w-0"
          >
            <i className="absolute -m-[3px] size-1.5 rounded-full bg-rose-400 opacity-0" />
          </span>
        ))}
        <span className="u022-heart relative grid place-items-center">
          <HeartOutlineIcon width={21} height={21} className="save-outline" />
          <HeartFilledIcon width={21} height={21} className="save-filled" />
        </span>
      </button>
    );
  }

  const base =
    variant === "pill"
      ? `flex h-9 items-center justify-center gap-1.5 sm:gap-2 rounded-full border border-border ${
          compactMobile ? "px-3 sm:px-4" : "px-4"
        } text-sm font-medium transition data-[saved=false]:bg-chip data-[saved=false]:text-fg data-[saved=true]:border-sky-400/70 data-[saved=true]:bg-blue-600 data-[saved=true]:text-white hover:opacity-90`
      : "grid size-8 place-items-center rounded-full border border-white/15 bg-black/65 text-white opacity-0 backdrop-blur-md transition hover:bg-black/90 focus-visible:opacity-100 group-hover:opacity-100 data-[saved=true]:border-sky-400/70 data-[saved=true]:bg-blue-600 data-[saved=true]:text-white data-[saved=true]:opacity-100";

  return (
    <button
      type="button"
      onClick={handleClick}
      data-saved={saved ? "true" : "false"}
      aria-pressed={saved}
      aria-label={
        variant === "icon"
          ? saved
            ? "Bỏ lưu phim khỏi thư viện"
            : "Lưu phim vào thư viện"
          : compactMobile
            ? saved
              ? "Bỏ lưu phim"
              : "Lưu phim"
            : undefined
      }
      title={saved ? "Bỏ lưu" : "Lưu phim"}
      suppressHydrationWarning
      className={`${base} ${className}`}
    >
      <BookmarkIcon width={17} height={17} className="save-outline shrink-0" />
      <BookmarkFilledIcon width={17} height={17} className="save-filled shrink-0" />
      {variant === "pill" &&
        (compactMobile ? (
          <>
            <span className="save-outline hidden whitespace-nowrap sm:inline">Lưu phim</span>
            <span className="save-filled hidden whitespace-nowrap sm:inline">Đã lưu</span>
          </>
        ) : (
          <>
            <span className="save-outline whitespace-nowrap">
              Lưu<span className="hidden sm:inline"> phim</span>
            </span>
            <span className="save-filled whitespace-nowrap">Đã lưu</span>
          </>
        ))}
    </button>
  );
}
