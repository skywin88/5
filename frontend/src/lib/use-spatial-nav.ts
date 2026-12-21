"use client";

import { useEffect } from "react";

export type DeviceKind = "mobile" | "tablet" | "desktop" | "tv";

const TV_UA_REGEX =
  /SmartTV|Tizen|Web0S|WebOS|BRAVIA|Android TV|AFT[A-Z0-9]|CrKey|Roku|Viera|NetCast|Xbox|PlayStation/i;

export function detectDeviceKind(
  userAgent: string,
  viewportWidth: number,
  hasCoarsePointer: boolean,
): DeviceKind {
  if (TV_UA_REGEX.test(userAgent)) {
    return "tv";
  }
  if (viewportWidth > 0 && viewportWidth < 768) {
    return "mobile";
  }
  if (hasCoarsePointer && viewportWidth >= 768 && viewportWidth <= 1024) {
    return "tablet";
  }
  return "desktop";
}

function isFocusableCandidate(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled") || el.getAttribute("aria-disabled") === "true") return false;
  const style = window.getComputedStyle(el);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function findNextSpatialTarget(
  candidates: HTMLElement[],
  current: HTMLElement | null,
  dir: "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight",
): HTMLElement | null {
  if (candidates.length === 0) return null;
  if (!current || !candidates.includes(current)) {
    return candidates[0];
  }
  const cur = current.getBoundingClientRect();
  const cx = cur.left + cur.width / 2;
  const cy = cur.top + cur.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const el of candidates) {
    if (el === current) continue;
    const rect = el.getBoundingClientRect();
    const tx = rect.left + rect.width / 2;
    const ty = rect.top + rect.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    let primary = 0;
    let secondary = 0;
    if (dir === "ArrowRight") {
      if (dx <= 6) continue;
      primary = dx;
      secondary = Math.abs(dy);
    } else if (dir === "ArrowLeft") {
      if (dx >= -6) continue;
      primary = -dx;
      secondary = Math.abs(dy);
    } else if (dir === "ArrowDown") {
      if (dy <= 6) continue;
      primary = dy;
      secondary = Math.abs(dx);
    } else {
      if (dy >= -6) continue;
      primary = -dy;
      secondary = Math.abs(dx);
    }

    const score = primary + secondary * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  return best;
}

export function useSpatialNav({
  enabled,
  onBack,
}: {
  enabled: boolean;
  onBack?: () => void;
}) {
  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const tag = active?.tagName.toLowerCase() ?? "";
      const isEditing =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        active?.isContentEditable;

      if (event.key === "Escape" || (event.key === "Backspace" && !isEditing)) {
        if (onBack) {
          event.preventDefault();
          onBack();
        }
        return;
      }

      if (
        event.key !== "ArrowUp" &&
        event.key !== "ArrowDown" &&
        event.key !== "ArrowLeft" &&
        event.key !== "ArrowRight"
      ) {
        return;
      }
      if (isEditing) return;

      /* Khong cuop phim mui ten khi focus dang nam tren be mat trinh phat video hoac thanh tua. */
      if (
        active?.dataset.playerSurface === "true" ||
        active?.getAttribute("role") === "slider" ||
        (active?.tagName.toLowerCase() === "input" &&
          (active as HTMLInputElement).type === "range")
      ) {
        return;
      }

      const modalRoot = document.querySelector<HTMLElement>("[role='dialog'][aria-modal='true']");
      const scope = modalRoot ?? document.body;
      const all = Array.from(
        scope.querySelectorAll<HTMLElement>(
          "[data-tv-focus], a[href], button:not(:disabled), [tabindex='0']",
        ),
      ).filter(isFocusableCandidate);

      const next = findNextSpatialTarget(all, active, event.key);
      if (next) {
        event.preventDefault();
        next.focus({ preventScroll: true });
        next.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled, onBack]);
}
