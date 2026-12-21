"use client";

import { useEffect, useRef, useState } from "react";

const SCRAMBLE_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const SCRAMBLE_DURATION_MS = 400;

interface ScrambleLabelProps {
  text: string;
  active?: boolean;
  triggerOnView?: boolean;
  className?: string;
}

/** Hieu ung giai ma chu (scramble -> settle) qua rAF trong ~400ms, ton trong prefers-reduced-motion. */
export function ScrambleLabel({
  text,
  active = true,
  triggerOnView = false,
  className,
}: ScrambleLabelProps) {
  const containerRef = useRef<HTMLSpanElement>(null);
  const hasCompletedRef = useRef(false);
  const [entered, setEntered] = useState(false);
  const [frame, setFrame] = useState<{ target: string; value: string }>(() => ({
    target: text,
    value: text,
  }));

  useEffect(() => {
    if (!triggerOnView || entered) return;
    if (
      typeof window === "undefined" ||
      typeof IntersectionObserver === "undefined" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const el = containerRef.current;
    if (!el) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setEntered(true);
        }
      },
      { threshold: 0.2, rootMargin: "0px 0px -16px 0px" },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
    };
  }, [triggerOnView, entered]);

  const shouldRun = active && Boolean(text) && (!triggerOnView || entered);

  useEffect(() => {
    if (!shouldRun) return;
    if (triggerOnView && hasCompletedRef.current) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    let rafId = 0;
    const startAt = performance.now();
    const chars = Array.from(text);

    const tick = (now: number) => {
      const progress = Math.min(1, (now - startAt) / SCRAMBLE_DURATION_MS);
      if (progress >= 1) {
        if (triggerOnView) hasCompletedRef.current = true;
        setFrame({ target: text, value: text });
        return;
      }
      // Chot dan tung ky tu tu trai sang phai va giu nguyen khoang trang de tranh nhay layout.
      const settledCount = Math.floor(progress * chars.length);
      const next = chars
        .map((ch, idx) => {
          if (idx < settledCount || /\s/.test(ch)) return ch;
          return SCRAMBLE_CHARS[Math.floor(Math.random() * SCRAMBLE_CHARS.length)];
        })
        .join("");
      setFrame({ target: text, value: next });
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [shouldRun, text, triggerOnView]);

  const display = shouldRun && frame.target === text ? frame.value : text;

  return (
    <span ref={containerRef} className={className} aria-label={text}>
      <span aria-hidden="true">{display}</span>
    </span>
  );
}
