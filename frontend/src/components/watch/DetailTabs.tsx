/* Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039 */
"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, type KeyboardEvent } from "react";

export type DetailTabId = "info" | "episodes" | "gallery" | "cast" | "comments" | "related";

export interface DetailTabItem {
  id: DetailTabId;
  label: string;
  count?: number;
}

const DEFAULT_TABS: readonly DetailTabItem[] = [
  { id: "episodes", label: "Danh sách tập" },
  { id: "cast", label: "Diễn viên" },
  { id: "gallery", label: "Gallery" },
  { id: "comments", label: "Đánh giá & Bình luận" },
];

interface DetailTabsProps {
  activeTab: DetailTabId;
  onChange: (tab: DetailTabId) => void;
  tabs?: readonly DetailTabItem[];
  className?: string;
}

/**
 * Thanh tab dang vien truot (Lucian #039), ho tro dieu huong ban phim Trai/Phai
 * va tu do lai vi tri vien sang khi doi tab hoac thay doi kich thuoc man hinh.
 */
export function DetailTabs({
  activeTab,
  onChange,
  tabs = DEFAULT_TABS,
  className = "",
}: DetailTabsProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const syncPill = useCallback(() => {
    const btn = buttonRefs.current[activeTab];
    const pill = pillRef.current;
    if (!btn || !pill) return;
    pill.style.setProperty("--x", `${btn.offsetLeft}px`);
    pill.style.setProperty("--w", `${btn.offsetWidth}px`);
  }, [activeTab]);

  useLayoutEffect(() => {
    syncPill();
  }, [syncPill, tabs]);

  useEffect(() => {
    const listEl = listRef.current;
    if (!listEl) return;

    const handleResize = () => syncPill();
    window.addEventListener("resize", handleResize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(handleResize);
      observer.observe(listEl);
    }

    return () => {
      window.removeEventListener("resize", handleResize);
      observer?.disconnect();
    };
  }, [syncPill]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const currentIndex = tabs.findIndex((item) => item.id === activeTab);
      if (currentIndex < 0) return;

      let nextIndex = -1;
      if (event.key === "ArrowRight") {
        nextIndex = (currentIndex + 1) % tabs.length;
      } else if (event.key === "ArrowLeft") {
        nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
      } else if (event.key === "Home") {
        nextIndex = 0;
      } else if (event.key === "End") {
        nextIndex = tabs.length - 1;
      }

      if (nextIndex < 0) return;
      event.preventDefault();
      const nextTab = tabs[nextIndex];
      onChange(nextTab.id);
      const nextBtn = buttonRefs.current[nextTab.id];
      nextBtn?.focus();
      nextBtn?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
    },
    [activeTab, onChange, tabs],
  );

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label="Chi tiết phim"
      onKeyDown={handleKeyDown}
      className={`ux u039-tabs no-scrollbar ${className}`}
    >
      <span ref={pillRef} aria-hidden="true" className="u039-pill" />
      {tabs.map((tab) => {
        const selected = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              buttonRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={`detail-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`detail-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onChange(tab.id);
              buttonRefs.current[tab.id]?.scrollIntoView({
                block: "nearest",
                inline: "nearest",
                behavior: "smooth",
              });
            }}
            className="u039-tab motion-btn inline-flex shrink-0 items-center gap-1.5"
          >
            <span>{tab.label}</span>
            {typeof tab.count === "number" && tab.count > 0 && (
              <span
                className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  selected ? "bg-canvas/15 text-canvas" : "bg-chip text-muted"
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
