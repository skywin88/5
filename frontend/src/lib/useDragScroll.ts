"use client";

/* Lucian UX/UI Prompt #339 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#339 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

const DRAG_THRESHOLD_PX = 5;

interface DragSession {
  active: boolean;
  dragging: boolean;
  startX: number;
  startScrollLeft: number;
  samples: Array<[number, number]>;
}

/**
 * Hook keo chuot ngang (trai <-> phai) cho danh sach cuon ngang theo mau Lucian #339:
 * - Giu nguyen cuon cham cua cam ung (chi bat khi pointerType === "mouse").
 * - Tam tat scroll-snap khi keo va luot quan tinh nhe khi tha chuot.
 * - Chan click nham vao Link/button neu nguoi dung vua keo qua nguong.
 */
export function useDragScroll<T extends HTMLElement>(trackRef: RefObject<T | null>) {
  const [isDragging, setIsDragging] = useState(false);

  const sessionRef = useRef<DragSession>({
    active: false,
    dragging: false,
    startX: 0,
    startScrollLeft: 0,
    samples: [],
  });
  const didDragRef = useRef(false);
  const glideFrameRef = useRef<number | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const stopGlide = useCallback(() => {
    if (glideFrameRef.current !== null) {
      cancelAnimationFrame(glideFrameRef.current);
      glideFrameRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopGlide();
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, [stopGlide]);

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<T>) => {
      if (event.pointerType !== "mouse" || event.button !== 0) return;
      const el = trackRef.current;
      if (!el || el.scrollWidth <= el.clientWidth + 2) return;

      stopGlide();
      didDragRef.current = false;
      sessionRef.current = {
        active: true,
        dragging: false,
        startX: event.clientX,
        startScrollLeft: el.scrollLeft,
        samples: [[performance.now(), event.clientX]],
      };

      const handleMove = (moveEvent: PointerEvent) => {
        const session = sessionRef.current;
        if (!session.active) return;

        const dx = moveEvent.clientX - session.startX;
        if (!session.dragging && Math.abs(dx) < DRAG_THRESHOLD_PX) return;

        if (!session.dragging) {
          session.dragging = true;
          didDragRef.current = true;
          el.style.scrollSnapType = "none";
          el.style.scrollBehavior = "auto";
          setIsDragging(true);
        }

        el.scrollLeft = session.startScrollLeft - dx;
        session.samples.push([performance.now(), moveEvent.clientX]);
        if (session.samples.length > 6) session.samples.shift();
      };

      const finish = () => {
        cleanupRef.current?.();
        cleanupRef.current = null;

        const session = sessionRef.current;
        const wasDragging = session.dragging;
        session.active = false;
        session.dragging = false;
        setIsDragging(false);

        if (!wasDragging) return;

        const samples = session.samples;
        const first = samples[0];
        const last = samples[samples.length - 1];
        const dt = first && last ? (last[0] - first[0]) / 1000 : 0;
        const velocity = dt > 0.01 ? -(last[1] - first[1]) / dt : 0;
        const clampedV = Math.max(-1800, Math.min(1800, velocity));
        const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

        if (reducedMotion || Math.abs(clampedV) < 80) {
          el.style.scrollSnapType = "";
          el.style.scrollBehavior = "";
        } else {
          const from = el.scrollLeft;
          const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
          const target = Math.max(0, Math.min(maxScroll, from + clampedV * 0.22));
          const startedAt = performance.now();
          const duration = 340;

          const step = (now: number) => {
            const k = Math.min(1, (now - startedAt) / duration);
            const eased = 1 - Math.pow(1 - k, 3);
            el.scrollLeft = from + (target - from) * eased;
            if (k < 1) {
              glideFrameRef.current = requestAnimationFrame(step);
            } else {
              glideFrameRef.current = null;
              el.style.scrollSnapType = "";
              el.style.scrollBehavior = "";
            }
          };
          glideFrameRef.current = requestAnimationFrame(step);
        }

        window.setTimeout(() => {
          didDragRef.current = false;
        }, 0);
      };

      window.addEventListener("pointermove", handleMove);
      window.addEventListener("pointerup", finish);
      window.addEventListener("pointercancel", finish);

      cleanupRef.current = () => {
        window.removeEventListener("pointermove", handleMove);
        window.removeEventListener("pointerup", finish);
        window.removeEventListener("pointercancel", finish);
      };
    },
    [stopGlide, trackRef],
  );

  const onClickCapture = useCallback((event: ReactMouseEvent<T>) => {
    if (!didDragRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    didDragRef.current = false;
  }, []);

  const onDragStart = useCallback((event: ReactDragEvent<T>) => {
    event.preventDefault();
  }, []);

  return {
    isDragging,
    dragHandlers: {
      onPointerDown,
      onClickCapture,
      onDragStart,
    },
  };
}
