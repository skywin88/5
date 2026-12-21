/* Lucian UX/UI Prompts #001, #216, #252 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/ */
"use client";

import "./hero-lucian.css";
import Link from "next/link";
import {
  useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState,
  type CSSProperties, type DragEvent as ReactDragEvent, type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent,
} from "react";

import {
  DEFAULT_STUDIO, useOptionalSiteRuntime, type HeroStudioConfig, type ThemeStylingConfig,
} from "@/components/ads/SiteRuntimeProvider";
import { SaveButton } from "@/components/library/SaveButton";
import { HeroVideoBackdrop } from "@/components/movie/HeroVideoBackdrop";
import { Thumb } from "@/components/movie/Thumb";
import { TitleLogoDisplay, prefetchMovieLogos, useLazyMovieLogo } from "@/components/movie/TitleLogoDisplay";
import { InfoIcon, PlayIcon, VolumeHighIcon, VolumeMutedIcon } from "@/components/ui/icons";
import { resolveBannerVideo, resolveMobileVideoAspect, type ResolvedMobileAspect } from "@/lib/banner-video";
import { animateHeroImageVideoShift } from "@/lib/hero-gsap";
import {
  buildFocalScaleStyle,
  buildFrameClipStyle,
  buildHeroBottomFadeBackground,
  computeMobileSplitSpacerMinHeightPct,
  resolveHeroImageLayoutMetrics,
  resolveHeroOverlayMetrics,
  resolveHeroViewportHeights,
} from "@/lib/hero-frame";
import { resolveHeroSlides, type HeroSlide } from "@/lib/hero-slides";
import { isHexColor } from "@/lib/studio-types";
import { useDragScroll } from "@/lib/useDragScroll";

export type { HeroSlide };

export interface HeroBannerProps {
  slides: HeroSlide[];
  studioOverride?: HeroStudioConfig;
  themeOverride?: ThemeStylingConfig;
  categoryHrefMode?: "main" | "short";
}

const SWIPE_THRESHOLD_PX = 36;
const FADE_SETTLE_MS = 750;
const IFRAME_VIDEO_TIMEOUT_MS = 30000;
const MOBILE_RING_RADIUS = 25;
const MOBILE_RING_CIRCUMFERENCE = 2 * Math.PI * MOBILE_RING_RADIUS;
const RADIUS_MAP = { sharp: "0.25rem", cinematic: "0.5rem", pill: "0.75rem" } as const;

/**
 * Hero Banner full man hinh dong bo Studio voi he thong lop phu 4 tang diu mat:
 * - Giam choi highlight anh nen, fade 4 tang (ambient dim, trai->phai, day seamless, dinh+vignette).
 * - Ho tro slider, static, video nen, keo tha rAF va dai thumbnail toi gian goc duoi phai.
 */
export function HeroBanner({
  slides,
  studioOverride,
  themeOverride,
  categoryHrefMode = "main",
}: HeroBannerProps) {
  const runtime = useOptionalSiteRuntime();
  const hero = studioOverride ?? runtime?.studio.hero ?? DEFAULT_STUDIO.hero;
  const theme = themeOverride ?? runtime?.studio.theme;
  const movieOverrides = useMemo(() => runtime?.movieOverrides ?? {}, [runtime?.movieOverrides]);
  const movieLogos = useMemo(() => runtime?.movieLogos ?? {}, [runtime?.movieLogos]);
  const isMobile = runtime?.isMobile ?? false;
  const viewportReady = runtime?.viewportReady ?? true;
  const hasScheduledSlide = useMemo(() => hero.slides.some((s) => Boolean(s.startAt || s.endAt)), [hero.slides]);
  const nowMs = hasScheduledSlide ? (runtime?.nowMs ?? 0) : 0;

  const resolvedSlides = useMemo(
    () => resolveHeroSlides({ serverSlides: slides, heroConfig: hero, movieOverrides, movieLogos, nowMs }),
    [slides, hero, movieOverrides, movieLogos, nowMs],
  );
  const isStatic = hero.displayMode === "static";
  const visibleSlides = useMemo(() => (isStatic ? resolvedSlides.slice(0, 1) : resolvedSlides), [isStatic, resolvedSlides]);

  const [activeIndex, setActiveIndex] = useState(0);
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  const [hasTransitioned, setHasTransitioned] = useState(false);
  const [paused, setPaused] = useState(false);
  const [isDraggingHero, setIsDraggingHero] = useState(false);
  const [inView, setInView] = useState(true);
  const [tabHidden, setTabHidden] = useState(false);
  const [videoReadyActive, setVideoReadyActive] = useState(false);
  const [failedVideoSlideKey, setFailedVideoSlideKey] = useState<string | null>(null);
  const [userMuted, setUserMuted] = useState<boolean | null>(null);
  const [detectedMobileAspect, setDetectedMobileAspect] = useState<{
    key: string;
    aspect: ResolvedMobileAspect;
  } | null>(null);

  const sectionRef = useRef<HTMLElement | null>(null);
  const backdropMaskRef = useRef<HTMLDivElement | null>(null);
  const slideLayerRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const mobileContentStackRef = useRef<HTMLDivElement | null>(null);
  const desktopTextShiftRef = useRef<HTMLDivElement | null>(null);
  const isMobileRef = useRef(isMobile);
  const videoReadyActiveRef = useRef(false);
  const inViewRef = useRef(true);
  const tabHiddenRef = useRef(false);
  const detectedMobileAspectRef = useRef<{
    key: string;
    aspect: ResolvedMobileAspect;
  } | null>(null);
  const prevShiftStateRef = useRef<{
    isVideoPlaying: boolean;
    activeVideoModeKey: string;
    actualY: number;
    actualMobileHeightPct: number;
  } | null>(null);
  const pendingFlipSnapshotRef = useRef<{
    sectionHeightPx: number;
    contentRelTopPx: number;
  } | null>(null);
  const lastSteadySnapshotRef = useRef<{
    sectionHeightPx: number;
    contentRelTopPx: number;
  } | null>(null);
  const timerBarRef = useRef<HTMLDivElement | null>(null);
  const mobileRingRef = useRef<SVGCircleElement | null>(null);
  const videoProgressedRef = useRef(false);
  const videoWatchdogRef = useRef<number | null>(null);
  const dragRafRef = useRef<number | null>(null);
  const prevTimerRef = useRef<number | null>(null);
  const dragRef = useRef<{
    active: boolean;
    pointerId: number | null;
    startX: number;
    progress: number;
  }>({ active: false, pointerId: null, startX: 0, progress: 0 });
  const focusedRef = useRef(false);
  const thumbStripRef = useRef<HTMLDivElement>(null);
  const { isDragging: isThumbDragging, dragHandlers } = useDragScroll(thumbStripRef);
  const { onPointerDown: thumbPointerDown, onClickCapture: thumbClickCapture, onDragStart: thumbDragStart } = dragHandlers;

  const count = visibleSlides.length;
  const safeIndex = count > 0 ? Math.min(activeIndex, count - 1) : 0;
  const current = visibleSlides[safeIndex];
  const currentSlideId = current?.id ?? "";
  const hasDock = count > 1 && !isStatic;
  const autoplay = hero.autoplay !== false;
  const imageIntervalMs = Math.max(1500, hero.autoAdvanceMs || 6000);
  const defaultMuted = hero.mutedByDefault ?? true;
  const isMuted = userMuted ?? defaultMuted;
  const showMeta = hero.showMetaBadges !== false;
  const videoPaused = !inView || tabHidden;
  const isMotionPaused = paused || videoPaused;

  const activeVideoUrl = current
    ? isMobile
      ? current.mobileVideoUrl || current.videoUrl
      : current.videoUrl
    : null;
  const slidesVideoSig = useMemo(
    () => hero.slides.map((s) => `${s.id}:${s.videoUrl}:${s.mobileVideoUrl}`).join("|"),
    [hero.slides],
  );
  const activeSource = useMemo(() => resolveBannerVideo(activeVideoUrl), [activeVideoUrl]);
  const activeVideoKey = `${currentSlideId}:${activeVideoUrl ?? ""}:${slidesVideoSig}`;
  const videoErrored = failedVideoSlideKey === activeVideoKey;
  const canPlayVideo =
    viewportReady &&
    hero.displayMode !== "static" &&
    Boolean(activeVideoUrl) &&
    !(hero.disableVideoOnMobile && isMobile);
  const isVideoSlide = canPlayVideo && Boolean(activeVideoUrl) && !videoErrored;
  const isIframeVideoSlide =
    isVideoSlide &&
    activeSource !== null &&
    activeSource.kind !== "mp4" &&
    activeSource.kind !== "hls";
  const isHtmlVideoSlide = isVideoSlide && !isIframeVideoSlide;
  const activeProgressKey = `${currentSlideId}:${safeIndex}:${
    isHtmlVideoSlide ? "video" : isIframeVideoSlide ? "iframe" : "img"
  }`;
  const activeTimerDurationMs = isIframeVideoSlide ? IFRAME_VIDEO_TIMEOUT_MS : imageIntervalMs;

  const remainingRef = useRef(imageIntervalMs);
  const timerStartedAtRef = useRef<number | null>(null);
  const slideResetKeyRef = useRef("");

  const syncPaused = useCallback(() => {
    setPaused(focusedRef.current || dragRef.current.active);
  }, []);

  const applyTimerProgress = useCallback((fraction: number) => {
    const clamped = Math.max(0, Math.min(1, fraction));
    if (timerBarRef.current) {
      timerBarRef.current.style.transform = `scaleX(${Math.max(0.02, clamped)})`;
    }
    if (mobileRingRef.current) {
      mobileRingRef.current.style.strokeDashoffset = (
        MOBILE_RING_CIRCUMFERENCE *
        (1 - clamped)
      ).toFixed(2);
    }
  }, []);

  const captureLayoutSnapshot = useCallback(() => {
    const sectionEl = sectionRef.current;
    const contentEl = isMobileRef.current
      ? mobileContentStackRef.current
      : desktopTextShiftRef.current;
    if (!sectionEl || !contentEl) return;
    const sectionRect = sectionEl.getBoundingClientRect();
    const contentRect = contentEl.getBoundingClientRect();
    if (sectionRect.height <= 0) return;
    pendingFlipSnapshotRef.current = {
      sectionHeightPx: sectionRect.height,
      contentRelTopPx: contentRect.top - sectionRect.top,
    };
  }, []);

  const changeSlide = useCallback((nextIdx: number) => {
    if (count <= 1 || nextIdx === safeIndex) return;
    if (videoReadyActiveRef.current) {
      captureLayoutSnapshot();
      videoReadyActiveRef.current = false;
    }
    setPrevIndex(safeIndex);
    setHasTransitioned(true);
    setFailedVideoSlideKey(null);
    setVideoReadyActive(false);
    videoProgressedRef.current = false;
    applyTimerProgress(0);
    setActiveIndex(nextIdx);
    if (prevTimerRef.current !== null) window.clearTimeout(prevTimerRef.current);
    prevTimerRef.current = window.setTimeout(() => setPrevIndex(null), FADE_SETTLE_MS);
  }, [applyTimerProgress, captureLayoutSnapshot, count, safeIndex]);

  const stepSlide = useCallback((delta: number) => {
    if (count <= 1) return;
    const next = !hero.loop ? Math.min(count - 1, Math.max(0, safeIndex + delta)) : (safeIndex + delta + count) % count;
    changeSlide(next);
  }, [changeSlide, count, hero.loop, safeIndex]);

  const handleSelectThumb = useCallback((event: ReactMouseEvent<HTMLButtonElement>) => {
    const idx = Number(event.currentTarget.dataset.index);
    // Bo focus sau khi bam bang chuot/cham de khong giu trang thai focus tren nut the.
    if (event.detail > 0) {
      event.currentTarget.blur();
    }
    if (Number.isInteger(idx) && idx >= 0 && idx < count) changeSlide(idx);
  }, [changeSlide, count]);

  const toggleMute = useCallback(() => setUserMuted((prev) => !(prev ?? defaultMuted)), [defaultMuted]);
  const handleForcedMute = useCallback(() => setUserMuted(true), []);
  const handleVideoActiveChange = useCallback(
    (active: boolean) => {
      if (videoReadyActiveRef.current !== active) {
        captureLayoutSnapshot();
        videoReadyActiveRef.current = active;
      }
      setVideoReadyActive(active);
    },
    [captureLayoutSnapshot],
  );
  const handleVideoError = useCallback(() => {
    if (videoReadyActiveRef.current) {
      captureLayoutSnapshot();
    }
    setFailedVideoSlideKey(activeVideoKey);
  }, [activeVideoKey, captureLayoutSnapshot]);
  const handleVideoProgress = useCallback(
    (currentSec: number, durationSec: number) => {
      if (videoPaused) return;
      if (!Number.isFinite(durationSec) || durationSec <= 0) return;
      const pct = Math.max(0, Math.min(100, (currentSec / durationSec) * 100));
      applyTimerProgress(pct / 100);
      if (pct > 0.5 && !videoProgressedRef.current) {
        videoProgressedRef.current = true;
        if (videoWatchdogRef.current !== null) {
          window.clearTimeout(videoWatchdogRef.current);
          videoWatchdogRef.current = null;
        }
      }
    },
    [applyTimerProgress, videoPaused],
  );
  const handleVideoEnded = useCallback(() => {
    if (!autoplay || !hasDock) return;
    if (!hero.loop && safeIndex >= count - 1) return;
    changeSlide((safeIndex + 1) % count);
  }, [autoplay, changeSlide, count, hasDock, hero.loop, safeIndex]);

  useEffect(() => {
    const key = `${activeProgressKey}:${activeTimerDurationMs}`;
    if (slideResetKeyRef.current !== key) {
      slideResetKeyRef.current = key;
      remainingRef.current = activeTimerDurationMs;
      videoProgressedRef.current = false;
      applyTimerProgress(0);
    }
    if (!autoplay || !hasDock || isMotionPaused) return;
    if (!hero.loop && safeIndex >= count - 1) return;

    // Watchdog an toan cho slide video: neu video ket qua lau ma chua co tien do thi tu fallback ve anh 6s.
    if (isHtmlVideoSlide) {
      if (videoProgressedRef.current) return;
      const stallFallbackMs = (hero.videoStartDelayMs ?? 1250) + 10000;
      const watchdog = window.setTimeout(() => {
        if (videoReadyActiveRef.current) {
          captureLayoutSnapshot();
        }
        setFailedVideoSlideKey(activeVideoKey);
      }, stallFallbackMs);
      videoWatchdogRef.current = watchdog;
      return () => {
        window.clearTimeout(watchdog);
        if (videoWatchdogRef.current === watchdog) {
          videoWatchdogRef.current = null;
        }
      };
    }

    const duration = activeTimerDurationMs;
    const initialRemaining = Math.max(50, remainingRef.current);
    const startNow = performance.now();
    timerStartedAtRef.current = startNow;
    const alreadyElapsed = Math.max(0, duration - initialRemaining);

    let rafId: number | null = null;
    const tick = (now: number) => {
      const elapsed = alreadyElapsed + Math.max(0, now - startNow);
      const fraction = Math.min(1, elapsed / duration);
      applyTimerProgress(fraction);
      if (elapsed < duration) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    const timer = window.setTimeout(() => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      timerStartedAtRef.current = null;
      remainingRef.current = duration;
      applyTimerProgress(1);
      changeSlide(!hero.loop && safeIndex + 1 >= count ? safeIndex : (safeIndex + 1) % count);
    }, initialRemaining);

    return () => {
      if (rafId !== null) cancelAnimationFrame(rafId);
      window.clearTimeout(timer);
      if (timerStartedAtRef.current !== null) {
        remainingRef.current = Math.max(0, remainingRef.current - (performance.now() - timerStartedAtRef.current));
        timerStartedAtRef.current = null;
      }
    };
  }, [
    activeProgressKey,
    activeTimerDurationMs,
    activeVideoKey,
    applyTimerProgress,
    autoplay,
    captureLayoutSnapshot,
    changeSlide,
    count,
    hasDock,
    hero.loop,
    hero.videoStartDelayMs,
    isHtmlVideoSlide,
    isMotionPaused,
    safeIndex,
  ]);

  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(
      ([entry]) => {
        const nextInView = entry?.isIntersecting ?? true;
        if (inViewRef.current !== nextInView) {
          captureLayoutSnapshot();
          inViewRef.current = nextInView;
          setInView(nextInView);
        }
      },
      { threshold: 0.12 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [captureLayoutSnapshot]);

  useEffect(() => {
    const syncVis = () => {
      const nextHidden = document.visibilityState === "hidden";
      if (tabHiddenRef.current !== nextHidden) {
        captureLayoutSnapshot();
        tabHiddenRef.current = nextHidden;
        setTabHidden(nextHidden);
      }
    };
    syncVis();
    document.addEventListener("visibilitychange", syncVis);
    window.addEventListener("pageshow", syncVis);
    return () => {
      document.removeEventListener("visibilitychange", syncVis);
      window.removeEventListener("pageshow", syncVis);
    };
  }, [captureLayoutSnapshot]);

  useEffect(() => {
    if (!hasTransitioned && safeIndex === 0) return;
    const strip = thumbStripRef.current;
    const activeBtn = strip?.children[safeIndex] as HTMLElement | undefined;
    if (!strip || !activeBtn) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    strip.scrollTo({ left: Math.max(0, activeBtn.offsetLeft - strip.clientWidth / 2 + activeBtn.offsetWidth / 2), behavior: reduced ? "auto" : "smooth" });
  }, [hasTransitioned, safeIndex]);

  useEffect(() => () => {
    if (dragRafRef.current !== null) cancelAnimationFrame(dragRafRef.current);
    if (prevTimerRef.current !== null) window.clearTimeout(prevTimerRef.current);
  }, []);

  const prevAdjacentIdx =
    hasDock && (hero.loop || safeIndex > 0) ? (safeIndex - 1 + count) % count : null;
  const nextAdjacentIdx =
    hasDock && (hero.loop || safeIndex < count - 1) ? (safeIndex + 1) % count : null;

  // Cap nhat opacity & parallax truc tiep len DOM refs de keo tha 60fps khong re-render React.
  const applyDragStyles = useCallback(
    (active: boolean, progress: number) => {
      const absP = Math.abs(progress);
      const isActiveDrag = active && absP > 0.001;
      for (const [idx, el] of slideLayerRefs.current.entries()) {
        const isCurrent = idx === safeIndex;
        let slideOpacity = isCurrent ? 1 : 0;
        let slideTranslateX = 0;
        let slideZ = isCurrent ? 1 : idx === prevIndex ? 2 : 0;

        if (isActiveDrag) {
          if (isCurrent) {
            slideOpacity = Math.max(0, 1 - absP);
            slideTranslateX = progress * 16;
            slideZ = 2;
          } else if (progress < 0 && idx === nextAdjacentIdx) {
            slideOpacity = absP;
            slideTranslateX = (1 - absP) * 16;
            slideZ = 3;
          } else if (progress > 0 && idx === prevAdjacentIdx) {
            slideOpacity = absP;
            slideTranslateX = -(1 - absP) * 16;
            slideZ = 3;
          } else {
            slideOpacity = 0;
            slideZ = 0;
          }
        }

        el.style.transition = active
          ? "none"
          : "opacity 700ms ease-out, transform 320ms cubic-bezier(0.22, 1, 0.36, 1)";
        el.style.opacity = String(slideOpacity);
        el.style.transform = `translate3d(${slideTranslateX.toFixed(1)}px, 0, 0)`;
        el.style.zIndex = String(slideZ);
      }
    },
    [nextAdjacentIdx, prevAdjacentIdx, prevIndex, safeIndex],
  );

  // Chi tam dung khi keo tha hoac dieu huong ban phim (:focus-visible), tranh dung im timeline khi di chuot hay bam the.
  const handleFocusCapture = useCallback((e: ReactFocusEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target && typeof target.matches === "function" && target.matches(":focus-visible")) {
      focusedRef.current = true;
      syncPaused();
    }
  }, [syncPaused]);
  const handleBlur = useCallback((e: ReactFocusEvent<HTMLElement>) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { focusedRef.current = false; syncPaused(); } }, [syncPaused]);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!hasDock || (event.pointerType === "mouse" && event.button !== 0)) return;
    if ((event.target as HTMLElement | null)?.closest("a, button, input, select, textarea")) return;
    dragRef.current = { active: true, pointerId: event.pointerId, startX: event.clientX, progress: 0 };
    try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    sectionRef.current?.classList.add("cursor-grabbing");
    setIsDraggingHero(true);
    applyDragStyles(true, 0);
    syncPaused();
  }, [applyDragStyles, hasDock, syncPaused]);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId) return;
    const dx = event.clientX - dragRef.current.startX;
    const width = Math.max(240, sectionRef.current?.clientWidth || 390);
    const sensitivity = Math.min(360, width * 0.55);
    let progress = Math.max(-1, Math.min(1, dx / sensitivity));
    if (!hero.loop) {
      if (safeIndex <= 0 && progress > 0) progress *= 0.15;
      if (safeIndex >= count - 1 && progress < 0) progress *= 0.15;
    }
    dragRef.current.progress = progress;
    if (dragRafRef.current !== null) return;
    dragRafRef.current = requestAnimationFrame(() => {
      dragRafRef.current = null;
      if (!dragRef.current.active) return;
      applyDragStyles(true, dragRef.current.progress);
    });
  }, [applyDragStyles, count, hero.loop, safeIndex]);

  const finishDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
    if (!dragRef.current.active || dragRef.current.pointerId !== event.pointerId) return;
    const delta = event.clientX - dragRef.current.startX;
    const finalProgress = dragRef.current.progress;
    if (dragRafRef.current !== null) { cancelAnimationFrame(dragRafRef.current); dragRafRef.current = null; }
    try { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); } catch {}
    dragRef.current = { active: false, pointerId: null, startX: 0, progress: 0 };
    setIsDraggingHero(false);
    applyDragStyles(false, 0);
    sectionRef.current?.classList.remove("cursor-grabbing");
    syncPaused();
    if (event.type !== "pointercancel") {
      if (delta <= -SWIPE_THRESHOLD_PX || finalProgress <= -0.22) stepSlide(1);
      else if (delta >= SWIPE_THRESHOLD_PX || finalProgress >= 0.22) stepSlide(-1);
    }
  }, [applyDragStyles, stepSlide, syncPaused]);

  useLayoutEffect(() => {
    if (!isDraggingHero || !dragRef.current.active) return;
    applyDragStyles(true, dragRef.current.progress);
  }, [isDraggingHero, applyDragStyles]);

  const handleDragStart = useCallback((e: ReactDragEvent<HTMLElement>) => e.preventDefault(), []);

  const handleThumbStripPointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const el = thumbStripRef.current;
    if (el && el.scrollWidth > el.clientWidth + 2) event.stopPropagation();
    thumbPointerDown(event);
  }, [thumbPointerDown]);

  const imageLayoutMetrics = useMemo(() => resolveHeroImageLayoutMetrics(hero), [hero]);
  const hasMobileImageSplit = imageLayoutMetrics.imageFrameHeightMobilePct < 98;
  const viewportHeights = useMemo(
    () => resolveHeroViewportHeights(hero, { hasMobileImageSplit }),
    [hasMobileImageSplit, hero],
  );
  const activeImageOffsetPx = isMobile
    ? imageLayoutMetrics.imageContentOffsetMobilePx
    : imageLayoutMetrics.imageContentOffsetDesktopPx;

  const sectionVars = useMemo(() => {
    const vars: CSSProperties & Record<string, string> = {
      "--hero-mobile-image-height": `${imageLayoutMetrics.imageFrameHeightMobilePct}%`,
      "--hero-h-d": `${viewportHeights.desktopPx}px`,
      "--hero-h-t": `${viewportHeights.tabletPx}px`,
      "--hero-h-m": `${viewportHeights.mobileCustomPx}px`,
    };
    if (themeOverride && theme) {
      vars["--ux-radius-card"] = RADIUS_MAP[theme.borderRadiusPreset] ?? "0.5rem";
      if (isHexColor(theme.brandColor)) {
        vars["--brand"] = theme.brandColor;
        vars["--chip-active"] = theme.brandColor;
        vars["--ux-accent"] = theme.brandColor;
      }
    }
    return vars;
  }, [
    imageLayoutMetrics.imageFrameHeightMobilePct,
    theme,
    themeOverride,
    viewportHeights.desktopPx,
    viewportHeights.mobileCustomPx,
    viewportHeights.tabletPx,
  ]);

  const titleStyle = useMemo(
    () => ({ "--hero-title-d": `${hero.titleSizeDesktopPx || 48}px`, "--hero-title-m": `${hero.titleSizeMobilePx || 28}px` }) as CSSProperties,
    [hero.titleSizeDesktopPx, hero.titleSizeMobilePx],
  );
  const metaSummary = useMemo(
    () => (current ? [current.year, current.quality, current.lang, current.episodeCurrent].filter(Boolean).join(" · ") : ""),
    [current],
  );

  const mobileAspectKey = `${currentSlideId}:${activeVideoUrl ?? ""}`;
  const effectiveMobileAspect: ResolvedMobileAspect = useMemo(() => {
    if (!canPlayVideo || !isMobile) return "fill";
    const staticAspect = resolveMobileVideoAspect({
      configured: current?.mobileVideoAspect,
      source: activeSource,
      detected: null,
    });
    if (staticAspect !== "fill") return staticAspect;
    return detectedMobileAspect?.key === mobileAspectKey ? detectedMobileAspect.aspect : "fill";
  }, [
    activeSource,
    canPlayVideo,
    current?.mobileVideoAspect,
    detectedMobileAspect,
    isMobile,
    mobileAspectKey,
  ]);

  const handleMobileAspectResolved = useCallback(
    (aspect: ResolvedMobileAspect) => {
      const prev = detectedMobileAspectRef.current;
      if (prev?.key === mobileAspectKey && prev.aspect === aspect) return;
      captureLayoutSnapshot();
      const next = { key: mobileAspectKey, aspect };
      detectedMobileAspectRef.current = next;
      setDetectedMobileAspect(next);
    },
    [captureLayoutSnapshot, mobileAspectKey],
  );

  const isVideoPlaying = canPlayVideo && videoReadyActive;
  const isLandscapeMobile = isVideoPlaying && isMobile && effectiveMobileAspect === "16:9";
  const activeVideoModeKey = isVideoPlaying
    ? `video:${isMobile ? effectiveMobileAspect : "desktop"}`
    : "image";

  useLayoutEffect(() => {
    isMobileRef.current = isMobile;
    const prev = prevShiftStateRef.current;
    const modeChanged =
      prev !== null &&
      (prev.isVideoPlaying !== isVideoPlaying || prev.activeVideoModeKey !== activeVideoModeKey);
    const actualY = isVideoPlaying ? 0 : activeImageOffsetPx;
    const actualMobileHeightPct = isVideoPlaying
      ? 100
      : imageLayoutMetrics.imageFrameHeightMobilePct;
    const nextState = {
      isVideoPlaying,
      activeVideoModeKey,
      actualY,
      actualMobileHeightPct,
    };

    const sectionEl = sectionRef.current;
    const contentEl = isMobile ? mobileContentStackRef.current : desktopTextShiftRef.current;
    const inactiveContentEl = isMobile
      ? desktopTextShiftRef.current
      : mobileContentStackRef.current;
    const snapshot = modeChanged
      ? (pendingFlipSnapshotRef.current ?? lastSteadySnapshotRef.current)
      : null;

    let commitRaf: number | null = null;
    if (modeChanged) {
      // Chi commit sau 1 frame de StrictMode double-invoke khong lam mat trang thai truoc.
      commitRaf = requestAnimationFrame(() => {
        commitRaf = null;
        prevShiftStateRef.current = nextState;
        pendingFlipSnapshotRef.current = null;
      });
    } else {
      prevShiftStateRef.current = nextState;
      pendingFlipSnapshotRef.current = null;
    }

    const cleanupShift = animateHeroImageVideoShift({
      sectionEl,
      contentEl,
      inactiveContentEl,
      backdropEl: backdropMaskRef.current,
      isVideoPlaying,
      isMobile,
      mobileImageHeightPct: imageLayoutMetrics.imageFrameHeightMobilePct,
      contentOffsetPx: activeImageOffsetPx,
      animate: modeChanged,
      fromOffsetPx: prev?.actualY,
      fromBackdropHeightPct: prev?.actualMobileHeightPct,
      fromSectionHeightPx: snapshot?.sectionHeightPx,
      fromContentRelTopPx: snapshot?.contentRelTopPx,
    });

    if (!modeChanged && sectionEl && contentEl) {
      const sectionRect = sectionEl.getBoundingClientRect();
      const contentRect = contentEl.getBoundingClientRect();
      if (sectionRect.height > 0) {
        lastSteadySnapshotRef.current = {
          sectionHeightPx: sectionRect.height,
          contentRelTopPx: contentRect.top - sectionRect.top,
        };
      }
    }

    return () => {
      if (commitRaf !== null) cancelAnimationFrame(commitRaf);
      cleanupShift();
    };
  }, [
    activeImageOffsetPx,
    activeVideoModeKey,
    imageLayoutMetrics.imageFrameHeightMobilePct,
    isMobile,
    isVideoPlaying,
  ]);
  const imageOverlayMetrics = useMemo(
    () => resolveHeroOverlayMetrics(hero, { isVideo: false, isMobile }),
    [hero, isMobile],
  );
  const videoOverlayMetrics = useMemo(
    () => resolveHeroOverlayMetrics(hero, { isVideo: true, isMobile }),
    [hero, isMobile],
  );
  const imageScrimStyle = useMemo(() => {
    const scrimOpacity = Math.max(0, Math.min(100, imageOverlayMetrics.scrimOpacityPct)) / 100;
    return { "--hero-scrim-opacity": scrimOpacity.toFixed(3) } as CSSProperties;
  }, [imageOverlayMetrics.scrimOpacityPct]);
  const videoScrimStyle = useMemo(() => {
    const scrimOpacity = Math.max(0, Math.min(100, videoOverlayMetrics.scrimOpacityPct)) / 100;
    return { "--hero-scrim-opacity": scrimOpacity.toFixed(3) } as CSSProperties;
  }, [videoOverlayMetrics.scrimOpacityPct]);
  const activeOverlayMetrics = isVideoPlaying ? videoOverlayMetrics : imageOverlayMetrics;
  const edgeVeilStyle = useMemo(() => {
    const veilOpacity = Math.max(0, Math.min(100, activeOverlayMetrics.veilOpacityPct)) / 100;
    return { "--hero-veil-opacity": veilOpacity.toFixed(3) } as CSSProperties;
  }, [activeOverlayMetrics.veilOpacityPct]);
  const isMidnightSkin = theme?.uiSkinMode === "midnight_slate";
  const heroFadeBaseColor =
    themeOverride?.heroFadeColor && isHexColor(themeOverride.heroFadeColor)
      ? themeOverride.heroFadeColor.trim()
      : "var(--hero-fade-canvas, var(--canvas))";
  const fadeBottomStyle = useMemo(() => {
    const safeFadeHeight = Math.max(4, Math.min(100, activeOverlayMetrics.fadeHeightPct));
    const safeFadeOpacity = Math.max(0, Math.min(100, activeOverlayMetrics.overlayOpacityPct)) / 100;
    const safeSeamAlpha =
      Math.max(0, Math.min(100, activeOverlayMetrics.mobileSeamFadeOpacityPct)) / 100;
    const safeSeamHeight = Math.max(
      4,
      Math.min(40, activeOverlayMetrics.mobileSeamFadeHeightPct),
    );
    return {
      "--hero-fade-height": `${safeFadeHeight}%`,
      "--hero-fade-opacity": safeFadeOpacity.toFixed(3),
      "--hero-seam-opacity": safeSeamAlpha.toFixed(3),
      "--hero-seam-height": `${safeSeamHeight}%`,
      background: buildHeroBottomFadeBackground({
        baseColor: heroFadeBaseColor,
        scrimAlpha: safeFadeOpacity,
        fadeHeightPct: safeFadeHeight,
        hasMobileImageSplit: isMobile && hasMobileImageSplit && !isVideoPlaying,
        isMidnightSkin,
        seamAlpha: safeSeamAlpha,
        seamHeightPct: safeSeamHeight,
      }),
    } as CSSProperties;
  }, [
    activeOverlayMetrics.fadeHeightPct,
    activeOverlayMetrics.mobileSeamFadeHeightPct,
    activeOverlayMetrics.mobileSeamFadeOpacityPct,
    activeOverlayMetrics.overlayOpacityPct,
    hasMobileImageSplit,
    heroFadeBaseColor,
    isMidnightSkin,
    isMobile,
    isVideoPlaying,
  ]);

  const currentOverride = current
    ? movieOverrides[`${(current.provider || "meophim.com").toLowerCase()}:${current.slug}`]
    : undefined;
  const effectiveHeroLogo = useLazyMovieLogo(
    current?.provider,
    current?.slug,
    current?.titleLogoUrl,
    !current || currentOverride?.titleLogoMode === "none",
  );

  // Tai truoc logo PNG cho cac slide lan can de khi bam thumbnail chuyen slide khong chop chu mac dinh.
  useEffect(() => {
    prefetchMovieLogos(
      visibleSlides.map((s) => ({
        provider: s.provider,
        slug: s.slug,
        disabled:
          Boolean(s.titleLogoUrl) ||
          movieOverrides[`${(s.provider || "meophim.com").toLowerCase()}:${s.slug}`]?.titleLogoMode === "none",
      })),
    );
  }, [visibleSlides, movieOverrides]);

  if (!current) return null;

  const usesCustomMobileHeight = viewportHeights.mobilePx !== null;
  const mobileVideoHeightClass =
    effectiveMobileAspect === "9:16"
      ? "aspect-[9/16] max-h-[86svh] min-h-[560px] md:aspect-auto md:max-h-none hero-lu-viewport-height"
      : effectiveMobileAspect === "4:5"
        ? "aspect-[4/5] min-h-[560px] md:aspect-auto hero-lu-viewport-height"
        : effectiveMobileAspect === "16:9"
          ? "h-[clamp(390px,54svh,460px)] min-h-[390px] sm:min-h-[440px] md:aspect-auto hero-lu-viewport-height"
          : `h-[clamp(560px,76svh,640px)] min-h-[560px] hero-lu-viewport-height ${usesCustomMobileHeight ? "hero-lu-mobile-custom-height" : ""}`;

  const heightClass =
    hero.lockAspectRatio === "21:9"
      ? "aspect-[4/5] sm:aspect-[21/9] min-h-[560px] max-h-[660px] sm:max-h-[100svh] md:max-h-[100dvh]"
      : hero.lockAspectRatio === "16:9" || hero.lockAspectRatio === true
        ? "aspect-[4/5] sm:aspect-video min-h-[560px] max-h-[660px] sm:max-h-[100svh] md:max-h-[100dvh]"
        : isVideoPlaying
          ? mobileVideoHeightClass
          : hasMobileImageSplit
            ? `h-[clamp(720px,94svh,840px)] min-h-[720px] hero-lu-viewport-height ${usesCustomMobileHeight ? "hero-lu-mobile-custom-height" : ""}`
            : "h-[clamp(590px,78svh,660px)] min-h-[590px] hero-lu-viewport-height hero-lu-mobile-custom-height";
  const mobileBottomPadClass = isVideoPlaying
    ? "pb-3.5 sm:pb-8"
    : hasMobileImageSplit
      ? "pb-[calc(1.75rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] sm:pb-8"
      : "pb-[calc(1.25rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] sm:pb-8";
  const watchNowLabel = hero.watchNowLabel?.trim() || "Xem ngay";
  const detailLabel = hero.detailLabel?.trim() || "Chi tiết";
  const eyebrowBadge = current.badgeText || (count > 1 ? `Nổi bật #${safeIndex + 1}` : "Tuyển chọn");

  return (
    <section
      ref={sectionRef} aria-label="Phim nổi bật" style={sectionVars}
      onFocusCapture={handleFocusCapture} onBlur={handleBlur}
      onPointerDown={handlePointerDown} onPointerMove={handlePointerMove} onPointerUp={finishDrag} onPointerCancel={finishDrag} onDragStart={handleDragStart}
      className={`ux hero-lu-stage hero-vip-frame relative w-full select-none overflow-hidden bg-canvas touch-pan-y ${isVideoPlaying ? "is-video-playing" : ""} ${isLandscapeMobile ? "is-landscape-mobile" : ""} ${hasMobileImageSplit ? "has-mobile-image-split" : ""} ${heightClass} ${hasDock ? "cursor-grab" : ""}`}
    >
      {/* Lop anh / video nen + scrim duoc boc trong hero-lu-backdrop-mask de hoa tan mem vao anh nen VIP/Admin */}
      <div ref={backdropMaskRef} className="hero-lu-backdrop-mask pointer-events-none absolute inset-0 z-0">
        <div className="pointer-events-none absolute inset-0 z-0">
          {visibleSlides.map((slide, index) => {
            const isCurrent = index === safeIndex;
            const isAdjacent = index === prevAdjacentIdx || index === nextAdjacentIdx;
            if (!isCurrent && index !== prevIndex && !isAdjacent) return null;

            const activeImg = isMobile && slide.mobileThumb ? slide.mobileThumb : slide.desktopThumb;
            const slideVideoUrl = isMobile ? slide.mobileVideoUrl || slide.videoUrl : slide.videoUrl;
            const activeImageFocalX = isMobile ? slide.mobileFocalX : slide.focalX;
            const activeImageFocalY = isMobile ? slide.mobileFocalY : slide.focalY;
            const activeImageScale = isMobile ? slide.mobileMediaScale : slide.mediaScale;
            const activeImageCrop = isMobile ? slide.mobileImageCrop : slide.imageCrop;
            const imageObjectPos = `${activeImageFocalX}% ${activeImageFocalY}%`;
            const imageScaleStyle = buildFocalScaleStyle(
              activeImageFocalX,
              activeImageFocalY,
              activeImageScale,
            );
            const imageFrameClipStyle = buildFrameClipStyle(activeImageCrop);

            const activeVideoFocalX = isMobile ? slide.mobileVideoFocalX : slide.videoFocalX;
            const activeVideoFocalY = isMobile ? slide.mobileVideoFocalY : slide.videoFocalY;
            const activeVideoScale = isMobile ? slide.mobileVideoScale : slide.videoScale;
            const activeVideoCrop = isMobile ? slide.mobileVideoCrop : slide.videoCrop;

            const slideStyle: CSSProperties = {
              opacity: isCurrent ? 1 : 0,
              transform: "translate3d(0px, 0, 0)",
              zIndex: isCurrent ? 1 : index === prevIndex ? 2 : 0,
              transition: isDraggingHero
                ? "none"
                : "opacity 700ms ease-out, transform 320ms cubic-bezier(0.22, 1, 0.36, 1)",
            };

            return (
              <div
                key={slide.id}
                ref={(el) => {
                  if (el) slideLayerRefs.current.set(index, el);
                  else slideLayerRefs.current.delete(index);
                }}
                aria-hidden={!isCurrent}
                style={slideStyle}
                className={`absolute inset-0 ${isCurrent ? "" : "pointer-events-none"}`}
              >
                {isCurrent && canPlayVideo && slideVideoUrl ? (
                  <HeroVideoBackdrop
                    key={`${slide.id}:${slideVideoUrl}`}
                    videoUrl={slideVideoUrl}
                    posterUrl={activeImg}
                    fallbackPosterUrl={slide.fallbackThumb}
                    alt={slide.name}
                    priority={index === 0}
                    focalX={activeVideoFocalX}
                    focalY={activeVideoFocalY}
                    mediaScale={activeVideoScale}
                    crop={activeVideoCrop}
                    posterFocalX={activeImageFocalX}
                    posterFocalY={activeImageFocalY}
                    posterScale={activeImageScale}
                    posterCrop={activeImageCrop}
                    autoplay={autoplay}
                    muted={isMuted}
                    loop={hero.loop && !hasDock}
                    paused={videoPaused}
                    startDelayMs={hero.videoStartDelayMs ?? 1250}
                    isMobile={isMobile}
                    mobileAspect={slide.mobileVideoAspect}
                    onForcedMute={handleForcedMute}
                    onVideoActiveChange={handleVideoActiveChange}
                    onAspectResolved={isCurrent ? handleMobileAspectResolved : undefined}
                    onVideoProgress={isCurrent ? handleVideoProgress : undefined}
                    onVideoEnded={isCurrent ? handleVideoEnded : undefined}
                    onVideoError={isCurrent ? handleVideoError : undefined}
                  />
                ) : (
                  <div className="pointer-events-none absolute inset-0 overflow-hidden" style={imageFrameClipStyle}>
                    <Thumb
                      src={activeImg}
                      fallbackSrc={slide.fallbackThumb}
                      alt={slide.name}
                      priority={index === 0}
                      sizes="100vw"
                      objectPositionCss={imageObjectPos}
                      style={imageScaleStyle}
                      className="hero-lu-media pointer-events-none object-cover"
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Lop 2-5 hoa tan dien anh */}
        <div aria-hidden="true" className="hero-lu-dot-matrix pointer-events-none absolute inset-0" />
        <div
          aria-hidden="true"
          className="hero-lu-edge-veil pointer-events-none absolute inset-0 z-0"
          style={edgeVeilStyle}
        />
        <div
          aria-hidden="true"
          className={`hero-lu-atmosphere pointer-events-none absolute inset-0 z-0 transition-opacity duration-500 ease-out ${
            isVideoPlaying ? "!opacity-0" : ""
          }`}
          style={imageScrimStyle}
        />
        <div
          aria-hidden="true"
          className={`hero-lu-atmosphere-video pointer-events-none absolute inset-0 z-0 transition-opacity duration-500 ease-out ${
            isVideoPlaying ? "" : "!opacity-0"
          }`}
          style={videoScrimStyle}
        />
        <div
          aria-hidden="true"
          className="hero-lu-fade-bottom pointer-events-none absolute inset-0 z-0"
          style={fadeBottomStyle}
        />
      </div>

      {canPlayVideo && (
        <div className="absolute right-3.5 top-[max(0.875rem,env(safe-area-inset-top))] z-20 flex items-center gap-2 md:right-10 md:top-8">
          <button type="button" onClick={toggleMute} aria-label={isMuted ? "Bật âm thanh nền" : "Tắt âm thanh nền"} title={isMuted ? "Bật âm thanh" : "Tắt âm thanh"} className="hero-lu-glass-btn motion-btn grid size-10 place-items-center rounded-full">
            {isMuted ? <VolumeMutedIcon width={18} height={18} className="relative z-[1]" /> : <VolumeHighIcon width={18} height={18} className="relative z-[1]" />}
          </button>
        </div>
      )}

      {/* Noi dung goc duoi trai + dai thumbnail toi gian goc duoi phai (chua le trai md:/lg: tranh de thanh Sidebar noi) */}
      <div className={`relative z-10 flex h-full flex-col justify-end px-4 ${mobileBottomPadClass} pt-4 sm:px-8 sm:pt-16 md:pl-20 md:pr-8 md:pb-[calc(2.5rem+var(--ad-safe-bottom,0px))] lg:pl-[calc(5.25rem+var(--ad-safe-x,0px))] lg:pr-[calc(4rem+var(--ad-safe-x,0px))] lg:pb-[calc(3rem+var(--ad-safe-bottom,0px))] lg:pt-20 2xl:pl-[calc(6.5rem+var(--ad-safe-x,0px))] 2xl:pr-[calc(5.5rem+var(--ad-safe-x,0px))] 2xl:pb-[calc(3.75rem+var(--ad-safe-bottom,0px))]`}>
        {/* Vung 1 tren Mobile che do Anh: giu khoang trong tren de chu/nut de nhe len 1/3 duoi da lam toi khi khung >= 68% */}
        {isMobile && hasMobileImageSplit && !isVideoPlaying && (
          <div
            aria-hidden="true"
            style={{
              minHeight: `${computeMobileSplitSpacerMinHeightPct(imageLayoutMetrics.imageFrameHeightMobilePct)}%`,
            }}
            className="pointer-events-none w-full flex-1 sm:hidden"
          />
        )}
        <div ref={mobileContentStackRef} className="flex flex-col gap-2 sm:gap-5 lg:flex-row lg:items-end lg:justify-between lg:gap-8">
          <div ref={desktopTextShiftRef} className="mx-auto min-w-0 w-full max-w-2xl flex-1 md:mx-0 md:w-auto 2xl:max-w-3xl">
            <div
              key={current.id}
              className="hero-content-slide-in flex w-full flex-col items-center text-center md:items-start md:text-left"
            >
            {showMeta && (
              <div data-hero-gsap-text="" className="mb-0.5 flex justify-center sm:mb-3.5 md:justify-start">
                <div className="hero-lu-pill max-w-full gap-1.5 py-0.5 pl-1 pr-2.5 text-[10px] font-medium sm:gap-2.5 sm:py-1 sm:pl-1.5 sm:pr-3.5 sm:text-xs">
                  <span className="hero-lu-pill-tag inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[9.5px] font-bold tracking-wide sm:px-3 sm:text-[11px]">{eyebrowBadge}</span>
                  {current.score && <span className="hero-lu-score inline-flex shrink-0 items-center gap-0.5 font-semibold"><span aria-hidden="true">★</span>{current.score}</span>}
                  {metaSummary && <span className="hero-lu-subtext truncate">{metaSummary}</span>}
                </div>
              </div>
            )}

            <div data-hero-gsap-text="" data-hero-logo="" className="flex w-full justify-center md:justify-start">
              <TitleLogoDisplay
                src={effectiveHeroLogo.url}
                pending={effectiveHeroLogo.pending}
                title={current.name}
                subtitle={current.originName}
                size="hero"
                asHeading
                headingStyle={titleStyle}
              />
            </div>

            {((current.originName && current.originName !== current.name) || current.categories.length > 0) && (
              <div data-hero-gsap-text="" className="mt-1 w-full sm:mt-2">
                {current.originName && current.originName !== current.name && <p className="hero-lu-subtext hero-lu-origin-name hidden truncate px-2 text-xs font-medium tracking-wide sm:block sm:text-sm md:px-0 md:text-base">{current.originName}</p>}
                {current.categories.length > 0 && (
                  <ul className="mt-1 hidden flex-wrap justify-center gap-1 sm:mt-2.5 sm:flex sm:gap-1.5 md:justify-start [&>*:nth-child(n+4)]:hidden sm:[&>*:nth-child(n+4)]:inline-flex">
                    {current.categories.slice(0, 4).map((category) => (
                      <li key={category.slug}>
                        <Link
                          href={
                            categoryHrefMode === "short"
                              ? `/phim-ngan?category=${encodeURIComponent(category.slug)}#kho-phim-ngan`
                              : `/the-loai/${encodeURIComponent(category.slug)}`
                          }
                          className="hero-lu-badge inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-medium sm:px-2.5 sm:text-[11px]"
                        >
                          {category.name}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {current.description && (
              <p data-hero-gsap-text="" className="hero-lu-subtext hero-lu-desc line-clamp-2 mx-auto mt-1 max-w-[92%] text-xs leading-[1.4] sm:mt-3 sm:max-w-xl sm:line-clamp-3 sm:text-sm sm:leading-relaxed md:mx-0">{current.description}</p>
            )}

            <div data-hero-gsap-text="" className="mt-2 flex flex-wrap items-center justify-center gap-2 sm:mt-6 sm:gap-3 md:justify-start">
              <Link href={current.watchHref} aria-label={`${watchNowLabel} ${current.name}`} className="hero-lu-cta-primary motion-btn motion-sweep inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-bold sm:h-12 sm:gap-2 sm:px-6 sm:text-sm">
                <PlayIcon width={18} height={18} className="shrink-0 sm:size-5" />
                <span>{watchNowLabel}</span>
              </Link>
              {current.movieForSave && <SaveButton movie={current.movieForSave} variant="heart" className="hero-lu-heart size-10! sm:size-12!" />}
              <Link href={current.detailHref} aria-label={`${detailLabel} ${current.name}`} className="hero-lu-glass-btn motion-btn inline-flex h-10 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold sm:h-12 sm:gap-2 sm:px-5 sm:text-sm">
                <InfoIcon width={16} height={16} className="relative z-[1] shrink-0 sm:size-[18px]" />
                <span className="relative z-[1]">{detailLabel}</span>
              </Link>
            </div>
            </div>
          </div>

          {hasDock && (
            <div ref={thumbStripRef} onPointerDown={handleThumbStripPointerDown} onClickCapture={thumbClickCapture} onDragStart={thumbDragStart} className={`no-scrollbar relative mx-auto flex w-fit min-w-0 max-w-full items-center gap-2.5 overflow-x-auto px-1 py-1 sm:py-1.5 lg:mx-0 lg:max-w-[520px] lg:shrink-0 ${isThumbDragging ? "cursor-grabbing" : "cursor-grab"}`}>
              {visibleSlides.map((slide, index) => {
                const active = index === safeIndex;
                return (
                  <div
                    key={`thumb-${slide.id}`}
                    className="shrink-0 sm:w-[66px] lg:w-[74px]"
                  >
                    {/* Mobile: anh tron + vong timeline tron (het 1 vong chuyen slide tiep theo) */}
                    <div className="relative grid size-[54px] place-items-center sm:hidden">
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 54 54"
                        className="pointer-events-none absolute inset-0 size-full -rotate-90"
                      >
                        <circle
                          cx="27"
                          cy="27"
                          r={MOBILE_RING_RADIUS}
                          fill="none"
                          strokeWidth="2.25"
                          className="hero-lu-ring-track"
                        />
                        {active && (
                          <circle
                            ref={mobileRingRef}
                            cx="27"
                            cy="27"
                            r={MOBILE_RING_RADIUS}
                            fill="none"
                            strokeWidth="2.75"
                            strokeLinecap="round"
                            strokeDasharray={MOBILE_RING_CIRCUMFERENCE}
                            strokeDashoffset={MOBILE_RING_CIRCUMFERENCE}
                            className={`hero-lu-ring-active ${
                              isHtmlVideoSlide ? "transition-[stroke-dashoffset] duration-150 ease-linear" : ""
                            }`}
                          />
                        )}
                      </svg>
                      <button
                        type="button"
                        data-index={index}
                        onClick={handleSelectThumb}
                        aria-label={`Chọn phim ${slide.name}`}
                        aria-current={active ? "true" : undefined}
                        className={`relative size-[42px] overflow-hidden rounded-full border transition-[transform,border-color,opacity] duration-300 ${
                          active
                            ? "scale-105 border-sky-400 opacity-100 shadow-[0_0_14px_rgba(56,189,248,0.45)]"
                            : "border-white/20 opacity-65 hover:opacity-100"
                        }`}
                      >
                        <Thumb
                          src={slide.mobileThumb || slide.desktopThumb}
                          fallbackSrc={slide.fallbackThumb}
                          alt={slide.name}
                          sizes="56px"
                          objectPositionCss={`${slide.focalX}% ${slide.focalY}%`}
                        />
                      </button>
                    </div>

                    {/* Desktop/Tablet: thumbnail 16:9 + thanh tien trinh ngang */}
                    <div className="hidden flex-col gap-1.5 sm:flex">
                      <button
                        type="button"
                        data-index={index}
                        onClick={handleSelectThumb}
                        aria-label={`Chọn phim ${slide.name}`}
                        aria-current={active ? "true" : undefined}
                        className={`hero-lu-thumb group relative aspect-video w-full rounded-md ${active ? "is-active opacity-100 scale-[1.04]" : "opacity-65 hover:opacity-100"}`}
                      >
                        <Thumb src={slide.desktopThumb} fallbackSrc={slide.fallbackThumb} alt={slide.name} sizes="80px" objectPositionCss={`${slide.focalX}% ${slide.focalY}%`} />
                      </button>
                      <div
                        aria-hidden="true"
                        className={`h-1 w-full overflow-hidden rounded-full transition-colors duration-200 ${
                          active ? "bg-sky-400/25" : "bg-white/10"
                        }`}
                      >
                        {active && (
                          <div
                            ref={timerBarRef}
                            className={`h-full w-full origin-left rounded-full bg-gradient-to-r from-sky-400 to-blue-500 shadow-[0_0_10px_rgba(56,189,248,0.75)] ${
                              isHtmlVideoSlide ? "transition-transform duration-150 ease-linear" : ""
                            }`}
                            style={{ transform: "scaleX(0.02)" }}
                          />
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
