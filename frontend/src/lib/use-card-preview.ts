"use client";

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

export type PreviewMobileMode = "viewport" | "tap" | "longpress" | "glide" | "off";
export type PreviewTriggerMode =
  | "hover"
  | "tap"
  | "longpress"
  | "glide"
  | "focus"
  | "viewport"
  | "mounted";

const DEFAULT_HOVER_DELAY_MS = 160;
const DEFAULT_LONG_PRESS_MS = 120;
const DEFAULT_GLIDE_DELAY_MS = 60;
const DEFAULT_FOCUS_DELAY_MS = 400;
const DEFAULT_VIEWPORT_SETTLE_MS = 250;
const DEFAULT_VIEWPORT_THRESHOLD = 0.6;
const TOUCH_MOVE_THRESHOLD_PX = 24;
const GLIDE_SCROLL_CANCEL_PX = 24;
const GLIDE_VERTICAL_DOMINANCE = 1.3;
const SCROLL_COOLDOWN_MS = 60;
const INITIAL_MOUNT_IGNORE_SCROLL_MS = 200;

let hasUserInteractedWithPage = false;

interface NetworkInformationLike {
  saveData?: boolean;
  effectiveType?: string;
}

interface ViewportCandidate {
  id: string;
  el: HTMLElement;
  threshold: number;
  start: () => void;
}

export interface UseCardPreviewOptions {
  id?: string;
  disabled?: boolean;
  desktopEnabled?: boolean;
  mobileMode?: PreviewMobileMode;
  tvEnabled?: boolean;
  hoverDelayMs?: number;
  longPressMs?: number;
  focusDelayMs?: number;
  closeGraceMs?: number;
  viewportSettleMs?: number;
  viewportThreshold?: number;
  autoPlayWhenMounted?: boolean;
  bypassManager?: boolean;
  onActivate?: (source: PreviewTriggerMode) => void;
  onDeactivate?: () => void;
}

export interface CardPreviewHandlers {
  onPointerEnter: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => void;
  onClickCapture: (event: ReactMouseEvent<HTMLElement>) => void;
  onContextMenu: (event: ReactMouseEvent<HTMLElement>) => void;
  onFocus: (event: ReactFocusEvent<HTMLElement>) => void;
  onBlur: (event: ReactFocusEvent<HTMLElement>) => void;
}

export interface UseCardPreviewResult<T extends HTMLElement = HTMLElement> {
  isActive: boolean;
  triggerSource: PreviewTriggerMode | null;
  isHolding: boolean;
  containerRef: RefObject<T | null>;
  activateNow: (source?: PreviewTriggerMode) => void;
  deactivateNow: () => void;
  cancelClose: () => void;
  scheduleClose: () => void;
  handlers: CardPreviewHandlers;
}

/** Kiem tra dieu kien moi truong bat buoc chan preview (tab an, tiet kiem pin/du lieu, mang cham 2g/3g). */
export function isPreviewEnvironmentBlocked(): boolean {
  if (typeof window === "undefined" || typeof document === "undefined") return true;
  if (document.visibilityState === "hidden") return true;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
    return true;
  }
  const nav = navigator as Navigator & { connection?: NetworkInformationLike };
  const conn = nav.connection;
  if (conn) {
    if (conn.saveData) return true;
    if (
      conn.effectiveType === "slow-2g" ||
      conn.effectiveType === "2g" ||
      conn.effectiveType === "3g"
    ) {
      return true;
    }
  }
  return false;
}

function isFineHoverDevice(): boolean {
  if (typeof window === "undefined") return false;
  return Boolean(window.matchMedia?.("(hover: hover) and (pointer: fine)").matches);
}

/** Singleton dieu phoi toan cuc: toi da 1 preview dang phat tren toan trang. */
class CardPreviewManager {
  private activeId: string | null = null;
  private activeStop: (() => void) | null = null;
  private activeSource: PreviewTriggerMode | null = null;
  private activeScrollStop: (() => void) | null = null;
  private viewportCandidates = new Set<ViewportCandidate>();
  private viewportEvalTimer: ReturnType<typeof setTimeout> | null = null;
  private preferredViewportId: string | null = null;
  private lastScrollAt = 0;
  private listenersBoundAt = 0;
  private listenersBound = false;

  ensureListeners(): void {
    if (this.listenersBound || typeof window === "undefined" || typeof document === "undefined") {
      return;
    }
    this.listenersBound = true;
    this.listenersBoundAt = Date.now();

    const markUserInteracted = (event: Event) => {
      if (event.isTrusted === false) return;
      hasUserInteractedWithPage = true;
      if (this.viewportCandidates.size > 0) {
        this.scheduleViewportEvaluation(DEFAULT_VIEWPORT_SETTLE_MS);
      }
    };

    window.addEventListener("touchstart", markUserInteracted, { capture: true, passive: true });
    window.addEventListener("pointerdown", markUserInteracted, { capture: true, passive: true });

    window.addEventListener(
      "scroll",
      (event: Event) => {
        const target = event.target as HTMLElement | null;
        if (target && typeof target.closest === "function" && target.closest("[data-movie-preview-portal]")) {
          return;
        }
        const now = Date.now();
        this.lastScrollAt = now;
        if (
          !hasUserInteractedWithPage &&
          event.isTrusted !== false &&
          now - this.listenersBoundAt > INITIAL_MOUNT_IGNORE_SCROLL_MS
        ) {
          hasUserInteractedWithPage = true;
        }
        // Xoa uu tien card cu khi nguoi dung cuon de chon lai card gan tam viewport nhat.
        this.preferredViewportId = null;
        if (this.activeScrollStop && this.activeSource !== "viewport") {
          this.activeScrollStop();
        }
        if (hasUserInteractedWithPage && this.viewportCandidates.size > 0) {
          this.scheduleViewportEvaluation(DEFAULT_VIEWPORT_SETTLE_MS);
        }
      },
      { capture: true, passive: true },
    );

    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        this.stopActive();
      }
    });
  }

  getLastScrollAt(): number {
    return this.lastScrollAt;
  }

  setPreferredViewportId(id: string | null): void {
    this.preferredViewportId = id;
  }

  activate(
    id: string,
    stopFn: () => void,
    source: PreviewTriggerMode,
    onExternalScroll?: () => void,
  ): boolean {
    this.ensureListeners();
    if (isPreviewEnvironmentBlocked()) {
      return false;
    }
    if (this.activeId !== null && this.activeId !== id && this.activeStop) {
      const prevStop = this.activeStop;
      this.activeId = null;
      this.activeStop = null;
      this.activeSource = null;
      this.activeScrollStop = null;
      prevStop();
    }
    this.activeId = id;
    this.activeStop = stopFn;
    this.activeSource = source;
    this.activeScrollStop = onExternalScroll ?? null;
    return true;
  }

  deactivate(id: string): void {
    if (this.activeId !== id) return;
    this.activeId = null;
    this.activeStop = null;
    this.activeSource = null;
    this.activeScrollStop = null;
  }

  stopActive(): void {
    if (!this.activeStop) return;
    const stop = this.activeStop;
    this.activeId = null;
    this.activeStop = null;
    this.activeSource = null;
    this.activeScrollStop = null;
    stop();
  }

  registerViewportCandidate(candidate: ViewportCandidate, settleMs: number): void {
    this.ensureListeners();
    this.viewportCandidates.add(candidate);
    if (hasUserInteractedWithPage) {
      this.scheduleViewportEvaluation(settleMs);
    }
  }

  unregisterViewportCandidate(candidate: ViewportCandidate): void {
    this.viewportCandidates.delete(candidate);
    if (this.preferredViewportId === candidate.id) {
      this.preferredViewportId = null;
    }
    if (this.viewportCandidates.size === 0 && this.viewportEvalTimer) {
      clearTimeout(this.viewportEvalTimer);
      this.viewportEvalTimer = null;
    }
  }

  scheduleViewportEvaluation(settleMs: number): void {
    if (
      typeof window === "undefined" ||
      !hasUserInteractedWithPage ||
      this.viewportCandidates.size === 0
    ) {
      return;
    }
    if (this.viewportEvalTimer) {
      clearTimeout(this.viewportEvalTimer);
    }
    this.viewportEvalTimer = setTimeout(() => {
      this.viewportEvalTimer = null;
      this.evaluateViewport();
    }, settleMs);
  }

  private evaluateViewport(): void {
    if (typeof window === "undefined" || !hasUserInteractedWithPage) return;
    if (isFineHoverDevice()) return;
    if (isPreviewEnvironmentBlocked()) {
      this.stopActive();
      return;
    }
    if (this.viewportCandidates.size === 0) return;

    const vw = window.innerWidth || 1;
    const vh = window.innerHeight || 1;
    const targetX = vw * 0.5;
    const targetY = vh * 0.5;
    let preferred: ViewportCandidate | null = null;
    const eligible: Array<{
      candidate: ViewportCandidate;
      rect: DOMRect;
      dy: number;
      score: number;
    }> = [];
    let bestScore = Number.POSITIVE_INFINITY;
    let bestItem: {
      candidate: ViewportCandidate;
      rect: DOMRect;
      dy: number;
      score: number;
    } | null = null;

    for (const candidate of this.viewportCandidates) {
      const rect = candidate.el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) continue;
      const visibleTop = Math.max(0, rect.top);
      const visibleBottom = Math.min(vh, rect.bottom);
      const visibleHeight = Math.max(0, visibleBottom - visibleTop);
      const visibleRatio = visibleHeight / Math.max(1, rect.height);
      if (visibleRatio < candidate.threshold) continue;

      if (this.preferredViewportId !== null && candidate.id === this.preferredViewportId) {
        preferred = candidate;
      }

      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;
      const dx = centerX - targetX;
      const dy = centerY - targetY;
      const score = dy * dy + dx * dx;
      const item = { candidate, rect, dy, score };
      eligible.push(item);
      if (score < bestScore) {
        bestScore = score;
        bestItem = item;
      }
    }

    if (!preferred && this.preferredViewportId !== null) {
      this.preferredViewportId = null;
    }

    let best: ViewportCandidate | null = bestItem?.candidate ?? null;
    if (!preferred && bestItem && eligible.length > 1) {
      // Pha vo hoa theo cot trai/phai tren luoi 2 cot de khong bi ket mai o cot trai.
      const rowEpsilon = Math.max(12, bestItem.rect.height * 0.12);
      const scoreEpsilon = bestScore * 0.08 + 400;
      const tied = eligible
        .filter(
          (item) =>
            Math.abs(item.dy - bestItem.dy) <= rowEpsilon &&
            Math.abs(item.score - bestScore) <= scoreEpsilon,
        )
        .sort((a, b) => a.rect.left - b.rect.left);
      if (tied.length > 1) {
        const docY = bestItem.rect.top + window.scrollY;
        const rowIndex = Math.max(0, Math.round(docY / Math.max(120, bestItem.rect.height)));
        best = tied[rowIndex % tied.length].candidate;
      }
    }
    const winner = preferred ?? best;

    if (winner) {
      if (this.activeId !== winner.id) {
        winner.start();
      }
    } else if (this.activeSource === "viewport") {
      this.stopActive();
    }
  }
}

export const PreviewManager = new CardPreviewManager();

/**
 * Hook dieu khien preview cho ca popup (Trang chu) va inline (Phim 18+):
 * - Desktop: hover voi hoverDelayMs (mac dinh 160ms).
 * - Mobile: ho tro viewport (IntersectionObserver 0.6 + 250ms), tap, longpress (220ms), glide (120ms), hoac off.
 * - TV / Ban phim: focus voi 400ms delay.
 */
export function useCardPreview<T extends HTMLElement = HTMLElement>(
  options: UseCardPreviewOptions,
): UseCardPreviewResult<T> {
  const {
    id,
    disabled = false,
    desktopEnabled = true,
    mobileMode = "off",
    tvEnabled = true,
    hoverDelayMs = DEFAULT_HOVER_DELAY_MS,
    longPressMs = DEFAULT_LONG_PRESS_MS,
    focusDelayMs = DEFAULT_FOCUS_DELAY_MS,
    closeGraceMs = 0,
    viewportSettleMs = DEFAULT_VIEWPORT_SETTLE_MS,
    viewportThreshold = DEFAULT_VIEWPORT_THRESHOLD,
    autoPlayWhenMounted = false,
    bypassManager = false,
    onActivate,
    onDeactivate,
  } = options;

  const autoId = useId();
  const instanceId = id || autoId;
  const containerRef = useRef<T | null>(null);

  const [isActive, setIsActive] = useState(false);
  const [triggerSource, setTriggerSource] = useState<PreviewTriggerMode | null>(null);
  const [isHolding, setIsHolding] = useState(false);

  const activeRef = useRef(false);
  const triggerSourceRef = useRef<PreviewTriggerMode | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressNextClickRef = useRef(false);
  const lastPointerDownAtRef = useRef(0);
  const touchGestureRef = useRef<{
    x: number;
    y: number;
    moved: boolean;
    pointerType: string;
  } | null>(null);

  const onActivateRef = useRef(onActivate);
  const onDeactivateRef = useRef(onDeactivate);
  useEffect(() => {
    onActivateRef.current = onActivate;
    onDeactivateRef.current = onDeactivate;
  }, [onActivate, onDeactivate]);

  const clearTimers = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (focusTimerRef.current) {
      clearTimeout(focusTimerRef.current);
      focusTimerRef.current = null;
    }
    if (suppressResetTimerRef.current) {
      clearTimeout(suppressResetTimerRef.current);
      suppressResetTimerRef.current = null;
    }
  }, []);

  const stopLocally = useCallback(() => {
    clearTimers();
    touchGestureRef.current = null;
    suppressNextClickRef.current = false;
    setIsHolding(false);
    if (activeRef.current) {
      activeRef.current = false;
      triggerSourceRef.current = null;
      setIsActive(false);
      setTriggerSource(null);
      onDeactivateRef.current?.();
    }
  }, [clearTimers]);

  const deactivateNow = useCallback(() => {
    if (!bypassManager) {
      PreviewManager.deactivate(instanceId);
    }
    stopLocally();
  }, [bypassManager, instanceId, stopLocally]);

  const activateNow = useCallback(
    (source: PreviewTriggerMode = "hover") => {
      if (disabled || isPreviewEnvironmentBlocked()) {
        return;
      }
      if (!bypassManager) {
        const handleScrollClose =
          source === "hover" ||
          source === "focus" ||
          source === "glide" ||
          source === "longpress"
            ? () => {
                PreviewManager.deactivate(instanceId);
                stopLocally();
              }
            : undefined;

        const accepted = PreviewManager.activate(instanceId, stopLocally, source, handleScrollClose);
        if (!accepted) return;
      }

      activeRef.current = true;
      triggerSourceRef.current = source;
      setIsActive(true);
      setTriggerSource(source);
      onActivateRef.current?.(source);
    },
    [bypassManager, disabled, instanceId, stopLocally],
  );

  const cancelClose = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleClose = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    if (
      activeRef.current &&
      (triggerSourceRef.current === "tap" ||
        triggerSourceRef.current === "longpress" ||
        triggerSourceRef.current === "glide")
    ) {
      return;
    }
    cancelClose();
    if (closeGraceMs > 0 && activeRef.current) {
      closeTimerRef.current = setTimeout(() => {
        closeTimerRef.current = null;
        deactivateNow();
      }, closeGraceMs);
    } else {
      deactivateNow();
    }
  }, [cancelClose, closeGraceMs, deactivateNow]);

  useEffect(() => {
    PreviewManager.ensureListeners();
  }, []);

  useEffect(() => {
    if (!disabled) return;
    const timer = setTimeout(() => {
      deactivateNow();
    }, 0);
    return () => clearTimeout(timer);
  }, [deactivateNow, disabled]);

  useEffect(() => {
    if (!autoPlayWhenMounted || disabled) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (!cancelled) {
        activateNow("mounted");
      }
    });
    return () => {
      cancelled = true;
    };
  }, [activateNow, autoPlayWhenMounted, disabled]);

  useEffect(() => {
    if (mobileMode !== "viewport" || disabled || autoPlayWhenMounted) return;
    if (typeof window === "undefined" || typeof IntersectionObserver === "undefined") return;
    if (isFineHoverDevice()) return;

    const el = containerRef.current;
    if (!el) return;

    const candidate: ViewportCandidate = {
      id: instanceId,
      el,
      threshold: viewportThreshold,
      start: () => activateNow("viewport"),
    };

    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        if (entry.isIntersecting && entry.intersectionRatio >= viewportThreshold) {
          PreviewManager.registerViewportCandidate(candidate, viewportSettleMs);
        } else {
          PreviewManager.unregisterViewportCandidate(candidate);
          if (activeRef.current && triggerSourceRef.current === "viewport") {
            deactivateNow();
          }
        }
      },
      {
        threshold: [0, viewportThreshold, 1],
      },
    );

    observer.observe(el);
    return () => {
      observer.disconnect();
      PreviewManager.unregisterViewportCandidate(candidate);
    };
  }, [
    activateNow,
    autoPlayWhenMounted,
    deactivateNow,
    disabled,
    instanceId,
    mobileMode,
    viewportSettleMs,
    viewportThreshold,
  ]);

  useEffect(() => {
    return () => {
      if (!bypassManager) {
        PreviewManager.deactivate(instanceId);
      }
      clearTimers();
    };
  }, [bypassManager, clearTimers, instanceId]);

  const onPointerEnter = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (!desktopEnabled || disabled || autoPlayWhenMounted) return;
      if (event.pointerType && event.pointerType !== "mouse") return;
      if (event.pointerType !== "mouse" && !isFineHoverDevice()) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("[data-movie-preview-portal]")) return;
      if (target?.closest?.("[data-no-preview='true']")) return;

      cancelClose();
      if (hoverTimerRef.current || activeRef.current) return;
      hoverTimerRef.current = setTimeout(() => {
        hoverTimerRef.current = null;
        activateNow("hover");
      }, hoverDelayMs);
    },
    [activateNow, autoPlayWhenMounted, cancelClose, desktopEnabled, disabled, hoverDelayMs],
  );

  const onPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (autoPlayWhenMounted) return;
      if (event.pointerType && event.pointerType !== "mouse") return;
      const related = event.relatedTarget as HTMLElement | null;
      if (related?.closest?.("[data-movie-preview-portal]")) return;
      scheduleClose();
    },
    [autoPlayWhenMounted, scheduleClose],
  );

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      lastPointerDownAtRef.current = Date.now();
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("[data-movie-preview-portal]")) return;
      if (event.pointerType === "mouse") {
        touchGestureRef.current = null;
        return;
      }
      if (disabled || autoPlayWhenMounted || mobileMode === "off") {
        return;
      }
      if (mobileMode === "viewport") {
        if (!isFineHoverDevice()) {
          PreviewManager.setPreferredViewportId(instanceId);
        }
        return;
      }
      if (target?.closest?.("button, [data-no-preview]")) {
        return;
      }
      if (
        (mobileMode === "longpress" || mobileMode === "glide") &&
        Date.now() - PreviewManager.getLastScrollAt() < SCROLL_COOLDOWN_MS
      ) {
        return;
      }

      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      suppressNextClickRef.current = false;
      touchGestureRef.current = {
        x: event.clientX,
        y: event.clientY,
        moved: false,
        pointerType: event.pointerType || "touch",
      };

      if (mobileMode === "longpress") {
        setIsHolding(true);
        holdTimerRef.current = setTimeout(() => {
          holdTimerRef.current = null;
          const gesture = touchGestureRef.current;
          if (!gesture || gesture.moved) {
            setIsHolding(false);
            return;
          }
          if (Date.now() - PreviewManager.getLastScrollAt() < SCROLL_COOLDOWN_MS) {
            setIsHolding(false);
            return;
          }
          suppressNextClickRef.current = true;
          setIsHolding(false);
          navigator.vibrate?.(12);
          activateNow("longpress");
        }, longPressMs);
      } else if (mobileMode === "glide") {
        // Kich hoat nhanh khi cham/luot nhe tren the; huy sach neu nguoi dung cuon doc.
        const glideDelay = Math.min(DEFAULT_GLIDE_DELAY_MS, Math.max(0, longPressMs));
        if (glideDelay <= 0) {
          activateNow("glide");
        } else {
          holdTimerRef.current = setTimeout(() => {
            holdTimerRef.current = null;
            const gesture = touchGestureRef.current;
            if (!gesture || gesture.moved) return;
            if (Date.now() - PreviewManager.getLastScrollAt() < SCROLL_COOLDOWN_MS) return;
            activateNow("glide");
          }, glideDelay);
        }
      }
    },
    [activateNow, autoPlayWhenMounted, disabled, instanceId, longPressMs, mobileMode],
  );

  const onPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      const gesture = touchGestureRef.current;
      if (!gesture || gesture.moved) return;
      const dx = event.clientX - gesture.x;
      const dy = event.clientY - gesture.y;
      const isAlreadyPlaying =
        activeRef.current &&
        (triggerSourceRef.current === "longpress" || triggerSourceRef.current === "glide");
      const cancelThreshold = isAlreadyPlaying
        ? TOUCH_MOVE_THRESHOLD_PX * 2
        : TOUCH_MOVE_THRESHOLD_PX;
      const shouldCancel =
        mobileMode === "glide"
          ? Math.abs(dy) > Math.abs(dx) * GLIDE_VERTICAL_DOMINANCE &&
            Math.abs(dy) > (isAlreadyPlaying ? GLIDE_SCROLL_CANCEL_PX * 2 : GLIDE_SCROLL_CANCEL_PX)
          : Math.hypot(dx, dy) > cancelThreshold;
      if (shouldCancel) {
        gesture.moved = true;
        if (holdTimerRef.current) {
          clearTimeout(holdTimerRef.current);
          holdTimerRef.current = null;
        }
        setIsHolding(false);
        if (
          activeRef.current &&
          (triggerSourceRef.current === "longpress" || triggerSourceRef.current === "glide")
        ) {
          deactivateNow();
        }
      }
    },
    [deactivateNow, mobileMode],
  );

  const onPointerUp = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (holdTimerRef.current) {
        clearTimeout(holdTimerRef.current);
        holdTimerRef.current = null;
      }
      setIsHolding(false);
      const gesture = touchGestureRef.current;
      touchGestureRef.current = null;

      if (suppressNextClickRef.current) {
        if (suppressResetTimerRef.current) clearTimeout(suppressResetTimerRef.current);
        suppressResetTimerRef.current = setTimeout(() => {
          suppressNextClickRef.current = false;
          suppressResetTimerRef.current = null;
        }, 450);
      }

      if (
        mobileMode === "tap" &&
        !disabled &&
        !autoPlayWhenMounted &&
        event.pointerType !== "mouse" &&
        gesture &&
        !gesture.moved
      ) {
        suppressNextClickRef.current = true;
        if (suppressResetTimerRef.current) clearTimeout(suppressResetTimerRef.current);
        suppressResetTimerRef.current = setTimeout(() => {
          suppressNextClickRef.current = false;
          suppressResetTimerRef.current = null;
        }, 450);
        activateNow("tap");
      }
    },
    [activateNow, autoPlayWhenMounted, disabled, mobileMode],
  );

  const onPointerCancel = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setIsHolding(false);
    touchGestureRef.current = null;
    if (activeRef.current && triggerSourceRef.current === "glide") {
      deactivateNow();
    }
    if (suppressNextClickRef.current) {
      if (suppressResetTimerRef.current) clearTimeout(suppressResetTimerRef.current);
      suppressResetTimerRef.current = setTimeout(() => {
        suppressNextClickRef.current = false;
        suppressResetTimerRef.current = null;
      }, 450);
    }
  }, [deactivateNow]);

  const onClickCapture = useCallback((event: ReactMouseEvent<HTMLElement>) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest?.("[data-movie-preview-portal]")) return;
    if (suppressNextClickRef.current) {
      event.preventDefault();
      event.stopPropagation();
      suppressNextClickRef.current = false;
      if (suppressResetTimerRef.current) {
        clearTimeout(suppressResetTimerRef.current);
        suppressResetTimerRef.current = null;
      }
    }
  }, []);

  // Chan menu nhan giu mac dinh cua trinh duyet mobile khi dang longpress xem truoc.
  const onContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLElement>) => {
      if (mobileMode !== "longpress") return;
      if (
        holdTimerRef.current !== null ||
        suppressNextClickRef.current ||
        (activeRef.current && triggerSourceRef.current === "longpress")
      ) {
        event.preventDefault();
      }
    },
    [mobileMode],
  );

  const onFocus = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest?.("[data-movie-preview-portal]")) return;
      if (target?.closest?.("button[data-no-preview], [data-no-preview='true']")) return;
      if (mobileMode === "viewport" && !disabled && !autoPlayWhenMounted && !isFineHoverDevice()) {
        PreviewManager.setPreferredViewportId(instanceId);
      }
      if (!tvEnabled || disabled || autoPlayWhenMounted) return;
      if (Date.now() - lastPointerDownAtRef.current < 200) return;

      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
      }
      focusTimerRef.current = setTimeout(() => {
        focusTimerRef.current = null;
        activateNow("focus");
      }, focusDelayMs);
    },
    [activateNow, autoPlayWhenMounted, disabled, focusDelayMs, instanceId, mobileMode, tvEnabled],
  );

  const onBlur = useCallback(
    (event: ReactFocusEvent<HTMLElement>) => {
      if (focusTimerRef.current) {
        clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      const related = event.relatedTarget as HTMLElement | null;
      if (related?.closest?.("[data-movie-preview-portal]")) return;
      if (related && event.currentTarget.contains(related)) return;
      if (activeRef.current && triggerSourceRef.current === "focus") {
        deactivateNow();
      }
    },
    [deactivateNow],
  );

  const handlers = useMemo<CardPreviewHandlers>(
    () => ({
      onPointerEnter,
      onPointerLeave,
      onPointerDown,
      onPointerMove,
      onPointerUp,
      onPointerCancel,
      onClickCapture,
      onContextMenu,
      onFocus,
      onBlur,
    }),
    [
      onBlur,
      onClickCapture,
      onContextMenu,
      onFocus,
      onPointerCancel,
      onPointerDown,
      onPointerEnter,
      onPointerLeave,
      onPointerMove,
      onPointerUp,
    ],
  );

  return useMemo(
    () => ({
      isActive,
      triggerSource,
      isHolding,
      containerRef,
      activateNow,
      deactivateNow,
      cancelClose,
      scheduleClose,
      handlers,
    }),
    [
      activateNow,
      cancelClose,
      deactivateNow,
      handlers,
      isActive,
      isHolding,
      scheduleClose,
      triggerSource,
    ],
  );
}
