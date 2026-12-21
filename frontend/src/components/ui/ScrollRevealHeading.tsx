"use client";

import { useEffect, useRef, type ReactNode } from "react";

interface ScrollRevealHeadingProps {
  children: ReactNode;
  className?: string;
}

// Hien thi tieu de muot bang IntersectionObserver mot lan (chi opacity + transform GPU).
export function ScrollRevealHeading({
  children,
  className = "",
}: ScrollRevealHeadingProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced || typeof IntersectionObserver === "undefined") {
      el.classList.add("is-revealed");
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          el.classList.add("is-revealed");
          io.disconnect();
        }
      },
      { threshold: 0.15, rootMargin: "0px 0px -24px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className={`motion-scroll-reveal ${className}`.trim()}>
      {children}
    </div>
  );
}
