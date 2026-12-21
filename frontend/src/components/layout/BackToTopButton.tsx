/* Lucian UX/UI Prompt #343 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#343 */
"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

const RING_RADIUS = 24;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const SHOW_AFTER_PX = 300;

/**
 * Nut quay lai dau trang phong cach Lucian #343:
 * - Hien thi khi cuon qua 300px, vong vien the hien tien trinh cuon trang.
 * - Khi bam: ten lua phong len kem ngon lua va cuon muot ve dau trang.
 * - Tu dong nang vi tri tren mobile de khong de len thanh dieu huong duoi hoac quang cao catfish.
 * - An tren mobile o trang /xem-phim de khong de hop Server/Ngon ngu duoi trinh phat.
 */
export function BackToTopButton() {
  const pathname = usePathname() || "/";
  const isWatchPage = pathname.startsWith("/xem-phim");
  const [visible, setVisible] = useState(false);
  const [flying, setFlying] = useState(false);

  const ringRef = useRef<SVGCircleElement>(null);
  const rocketRef = useRef<SVGGElement>(null);
  const flyingRef = useRef(false);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let raf = 0;

    const update = () => {
      raf = 0;
      const doc = document.documentElement;
      const scrollTop = window.scrollY || doc.scrollTop || 0;
      const maxScroll = Math.max(0, doc.scrollHeight - window.innerHeight);
      const progress = maxScroll > 0 ? Math.min(1, Math.max(0, scrollTop / maxScroll)) : 0;

      if (ringRef.current) {
        ringRef.current.style.strokeDasharray = `${RING_CIRCUMFERENCE}`;
        ringRef.current.style.strokeDashoffset = (RING_CIRCUMFERENCE * (1 - progress)).toFixed(1);
      }

      if (!flyingRef.current) {
        setVisible(scrollTop > SHOW_AFTER_PX);
      }
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };

    raf = requestAnimationFrame(update);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    };
  }, []);

  const handleClick = useCallback(() => {
    if (flyingRef.current) return;
    flyingRef.current = true;
    setFlying(true);

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!reducedMotion && rocketRef.current?.animate) {
      rocketRef.current.animate(
        [
          { transform: "none" },
          { transform: "translateY(4px)", offset: 0.15 },
          { transform: "translateY(-140px)" },
        ],
        { duration: 750, easing: "cubic-bezier(.6,0,.8,.4)" },
      );
    }

    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });

    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = setTimeout(() => {
      flyingRef.current = false;
      setFlying(false);
      setVisible((window.scrollY || 0) > SHOW_AFTER_PX);
    }, reducedMotion ? 100 : 750);
  }, []);

  const positionClass =
    "bottom-[calc(5.75rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] right-3 md:bottom-[calc(1.5rem+var(--ad-safe-bottom,0px))] md:right-5";

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label="Lên đầu trang"
      title="Lên đầu trang"
      className={`ux u343-up motion-btn fixed z-[35] ${
        isWatchPage ? "hidden md:grid" : "grid"
      } size-10 place-items-center rounded-full shadow-lg hover:brightness-110 focus-visible:outline-2 focus-visible:outline-brand md:size-[52px] ${positionClass} ${
        visible ? "is-visible" : ""
      } ${flying ? "is-flying" : ""}`}
    >
      <svg viewBox="0 0 52 52" className="size-full overflow-visible" aria-hidden="true">
        <circle
          ref={ringRef}
          className="u343-ring"
          cx="26"
          cy="26"
          r={RING_RADIUS}
          strokeDasharray={RING_CIRCUMFERENCE}
          strokeDashoffset={RING_CIRCUMFERENCE}
        />
        <path className="u343-ar" d="M26 36V16M17 24.5l9-9 9 9" />
        <g ref={rocketRef} className="u343-rk">
          <path className="f" d="M23 33h6l-3 7z" />
          <path className="b" d="M26 13c4 3 5 9 4 16h-8c-1-7 0-13 4-16z" />
          <circle className="w" cx="26" cy="22" r="2.2" />
          <path className="b" d="M22 26l-3 6h4zM30 26l3 6h-4z" />
        </g>
      </svg>
    </button>
  );
}
