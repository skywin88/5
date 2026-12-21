/* Lucian UX/UI Prompt #257 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#257 */
"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";

import type { AdItem, HeroSlideItem, SiteConfig, StudioConfig } from "../shared/admin-types";
import { LivePreviewContent } from "./LivePreviewContent";

const DEVICE_PRESETS = [
  { id: "desktop", label: "Máy tính (1280px)", width: 1280 },
  { id: "tablet", label: "Máy tính bảng (768px)", width: 768 },
  { id: "mobile", label: "Di động (390px)", width: 390 },
] as const;

const BREAKPOINTS: Array<[number, string]> = [[640, "sm"], [768, "md"], [1024, "lg"], [1280, "xl"]];
const MIN_W = 320;
const MAX_W = 1440;

function zoneOf(width: number): number {
  let zone = 0;
  BREAKPOINTS.forEach(([bp], idx) => {
    if (width >= bp) zone = idx + 1;
  });
  return zone;
}

function zoneLabelOf(width: number): string {
  if (width >= 1280) return "xl";
  if (width >= 1024) return "lg";
  if (width >= 768) return "md";
  return width >= 640 ? "sm" : "xs";
}

function DeviceSvg({ id }: { id: "desktop" | "tablet" | "mobile" }) {
  if (id === "desktop") {
    return (
      <svg viewBox="0 0 15 15" aria-hidden="true">
        <rect x="1.5" y="2.5" width="12" height="8" rx="1.3" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M5 13.5h5M7.5 10.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }
  if (id === "tablet") {
    return (
      <svg viewBox="0 0 15 15" aria-hidden="true">
        <rect x="3" y="1.5" width="9" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <path d="M6.5 11.5h2" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 15 15" aria-hidden="true">
      <rect x="4.5" y="1.5" width="6" height="12" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.8 11.5h1.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

interface LiveResponsivePreviewProps {
  config: StudioConfig;
  site: SiteConfig | null;
  ads: AdItem[];
  activeSlideIndex?: number;
  onSelectSlideIndex?: (index: number) => void;
}

export function LiveResponsivePreview({
  config,
  site,
  ads,
  activeSlideIndex = 0,
  onSelectSlideIndex,
}: LiveResponsivePreviewProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<HTMLSpanElement>(null);
  const dragRef = useRef<{ left: number } | null>(null);
  const prevZoneRef = useRef<number>(zoneOf(1280));

  const [viewportWidth, setViewportWidth] = useState(1280);
  const [stageWidth, setStageWidth] = useState(460);
  const [innerHeight, setInnerHeight] = useState(900);
  const [isDragging, setIsDragging] = useState(false);
  const [flashedTick, setFlashedTick] = useState<number | null>(null);
  const [simulateOverlays, setSimulateOverlays] = useState(false);
  const [showPopupSample, setShowPopupSample] = useState(false);
  const [themeOverride, setThemeOverride] = useState<"dark" | "light" | null>(null);

  const previewTheme = themeOverride ?? config.theme.defaultTheme;
  const isLight = previewTheme === "light";
  const siteName = site?.siteName;

  useEffect(() => {
    const stageEl = stageRef.current;
    if (!stageEl) return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 180) setStageWidth(w);
    });
    ro.observe(stageEl);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const innerEl = innerRef.current;
    if (!innerEl) return;
    const ro = new ResizeObserver((entries) => {
      const h = entries[0]?.contentRect.height;
      if (h && h > 100) setInnerHeight(h);
    });
    ro.observe(innerEl);
    return () => ro.disconnect();
  }, []);

  const usableStage = Math.max(200, stageWidth - 18);
  const minFramePx = Math.min(150, Math.round(usableStage * 0.34));
  const toFramePx = useCallback(
    (vw: number) => Math.round(minFramePx + ((vw - MIN_W) / (MAX_W - MIN_W)) * (usableStage - minFramePx)),
    [minFramePx, usableStage],
  );
  const toVirtualW = useCallback(
    (px: number) => {
      const ratio = (px - minFramePx) / Math.max(1, usableStage - minFramePx);
      return Math.max(MIN_W, Math.min(MAX_W, Math.round(MIN_W + ratio * (MAX_W - MIN_W))));
    },
    [minFramePx, usableStage],
  );

  const applyWidth = useCallback((nextRaw: number) => {
    const clamped = Math.max(MIN_W, Math.min(MAX_W, Math.round(nextRaw)));
    const nextZone = zoneOf(clamped);
    if (nextZone !== prevZoneRef.current) {
      const tickIdx = Math.min(nextZone, prevZoneRef.current);
      prevZoneRef.current = nextZone;
      setFlashedTick(tickIdx);
    }
    setViewportWidth(clamped);
  }, []);

  useEffect(() => {
    if (flashedTick === null) return;
    const timer = window.setTimeout(() => setFlashedTick(null), 700);
    return () => window.clearTimeout(timer);
  }, [flashedTick]);

  const onHandleDown = useCallback((e: ReactPointerEvent<HTMLSpanElement>) => {
    const stageEl = stageRef.current;
    const hdEl = handleRef.current;
    if (!stageEl || !hdEl) return;
    dragRef.current = { left: stageEl.getBoundingClientRect().left };
    setIsDragging(true);
    try { hdEl.setPointerCapture(e.pointerId); } catch { /* Bo qua neu khong ho tro */ }
  }, []);

  const onHandleMove = useCallback(
    (e: ReactPointerEvent<HTMLSpanElement>) => {
      if (!dragRef.current) return;
      applyWidth(toVirtualW(e.clientX - dragRef.current.left));
    },
    [applyWidth, toVirtualW],
  );

  const endDrag = useCallback(() => {
    dragRef.current = null;
    setIsDragging(false);
  }, []);

  const onHandleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLSpanElement>) => {
      const delta = e.key === "ArrowRight" ? 40 : e.key === "ArrowLeft" ? -40 : 0;
      if (!delta) return;
      e.preventDefault();
      applyWidth(viewportWidth + delta);
    },
    [applyWidth, viewportWidth],
  );

  const togglePopupSample = useCallback(() => setShowPopupSample((v) => !v), []);

  const slideList = useMemo(() => {
    const enabled = config.hero.slides.filter((s) => s.enabled);
    return enabled.length > 0 ? enabled : config.hero.slides;
  }, [config.hero.slides]);

  const fallbackSlide: HeroSlideItem = useMemo(
    () => ({
      id: "demo",
      title: siteName ? `${siteName} Cinema` : "Tác phẩm Điện Ảnh Nổi Bật",
      subtitle: "4K HDR · Vietsub & Thuyết minh · Âm thanh sống động",
      provider: "kkphim",
      slug: "demo-movie",
      desktopMediaUrl: "",
      mobileMediaUrl: "",
      videoUrl: "",
      mobileVideoUrl: "",
      mobileVideoAspect: "auto",
      titleLogoUrl: "",
      focalX: 50,
      focalY: 40,
      enabled: true,
      startAt: null,
      endAt: null,
    }),
    [siteName],
  );

  const safeSlideIdx = slideList.length > 0 ? activeSlideIndex % slideList.length : 0;
  const activeSlide = slideList[safeSlideIdx] ?? fallbackSlide;
  const framePx = toFramePx(viewportWidth);
  const scale = framePx / viewportWidth;

  return (
    <div className="ux u257">
      <div className="u257-tb">
        <div className="u257-sg" role="group" aria-label="Thiết bị xem trước">
          {DEVICE_PRESETS.map((preset) => (
            <button key={preset.id} type="button" aria-label={preset.label} title={preset.label} aria-pressed={viewportWidth === preset.width} onClick={() => applyWidth(preset.width)} className="u257-dv">
              <DeviceSvg id={preset.id} />
            </button>
          ))}
        </div>
        <span className="u257-px" aria-live="polite">{viewportWidth}px · {zoneLabelOf(viewportWidth)}</span>
        <button type="button" onClick={() => setThemeOverride(isLight ? "dark" : "light")} className="rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50">
          {isLight ? "Nền Sáng" : "Nền Tối"}
        </button>
        <button
          type="button"
          onClick={() => setSimulateOverlays((v) => !v)}
          aria-pressed={simulateOverlays}
          className={`ml-auto rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
            simulateOverlays ? "bg-brand text-brand-fg shadow" : "border border-border bg-surface text-muted hover:text-fg"
          }`}
        >
          Mô phỏng Lớp QC &amp; Safe-Zone
        </button>
      </div>

      <div className="u257-ru" aria-hidden="true">
        {BREAKPOINTS.map(([bp, label], idx) => (
          <i key={label} style={{ left: `${toFramePx(bp)}px` }} className={flashedTick === idx ? "is-flash" : undefined}>
            {label}
          </i>
        ))}
      </div>

      <div ref={stageRef} className="u257-st">
        <div className={`u257-fr ${isDragging ? "is-drag" : ""}`} style={{ width: `${framePx}px` }}>
          <div style={{ width: framePx, height: Math.max(420, Math.round(innerHeight * scale)) }}>
            <div ref={innerRef} style={{ width: `${viewportWidth}px`, transform: `scale(${scale})`, transformOrigin: "top left" }}>
              <LivePreviewContent
                config={config}
                site={site}
                ads={ads}
                viewportWidth={viewportWidth}
                isLight={isLight}
                simulateOverlays={simulateOverlays}
                showPopupSample={showPopupSample}
                onTogglePopupSample={togglePopupSample}
                activeSlide={activeSlide}
                slideList={slideList}
                safeSlideIdx={safeSlideIdx}
                onSelectSlideIndex={onSelectSlideIndex}
              />
            </div>
          </div>
        </div>
        <span ref={handleRef} role="slider" tabIndex={0} aria-label="Kéo để thay đổi chiều rộng xem trước" aria-valuemin={MIN_W} aria-valuemax={MAX_W} aria-valuenow={viewportWidth} style={{ left: `${framePx}px` }} onPointerDown={onHandleDown} onPointerMove={onHandleMove} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={onHandleKeyDown} className={`u257-hd ${isDragging ? "is-drag" : ""}`} />
      </div>
    </div>
  );
}
