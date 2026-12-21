"use client";

import { Play, X } from "lucide-react";
import { memo, useEffect, useRef, useState, type CSSProperties } from "react";

import { CreativeRenderer } from "@/components/ads/CreativeRenderer";
import type { AdItem } from "@/components/ads/SiteRuntimeProvider";

function useSkipCountdown(initialSeconds: number, active: boolean): number {
  const [secondsLeft, setSecondsLeft] = useState(Math.max(0, initialSeconds));

  useEffect(() => {
    if (!active || initialSeconds <= 0) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [active, initialSeconds]);

  return initialSeconds <= 0 ? 0 : secondsLeft;
}

/** Nut dong quang cao hoac nhan dem nguoc "Dong sau Ns", dat o top-left hoac top-right. */
export function AdCloseBadge({
  allowClose,
  skipDelaySeconds,
  closePosition = "top-right",
  onClose,
}: {
  allowClose: boolean;
  skipDelaySeconds: number;
  closePosition?: AdItem["closePosition"];
  onClose: () => void;
}) {
  const remaining = useSkipCountdown(skipDelaySeconds, allowClose);
  if (!allowClose) return null;

  const posClass = closePosition === "top-left" ? "left-1.5 top-1.5" : "right-1.5 top-1.5";

  if (remaining > 0) {
    return (
      <span
        aria-live="polite"
        className={`absolute ${posClass} z-10 rounded-full bg-black/80 px-2 py-0.5 text-[10px] font-semibold tabular-nums text-white/90`}
      >
        Đóng sau {remaining}s
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
      aria-label="Đóng quảng cáo"
      className={`absolute ${posClass} z-10 grid size-6 place-items-center rounded-full bg-black/80 text-white/90 transition hover:bg-black hover:text-brand`}
    >
      <X className="size-3.5" aria-hidden="true" />
    </button>
  );
}

/** Khung quang cao co dem nguoc skip, theo doi hien thi qua IntersectionObserver va nut dong. */
export function AdBox({
  ad,
  isMobile,
  compact = false,
  tall = false,
  onClose,
  onTrack,
}: {
  ad: AdItem;
  isMobile: boolean;
  compact?: boolean;
  tall?: boolean;
  onClose: () => void;
  onTrack: (event: "impression" | "click") => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry?.isIntersecting && entry.intersectionRatio >= 0.4) {
          timer = setTimeout(() => onTrack("impression"), 700);
        } else if (timer) {
          clearTimeout(timer);
          timer = null;
        }
      },
      { threshold: [0.4] },
    );
    observer.observe(el);
    return () => {
      if (timer) clearTimeout(timer);
      observer.disconnect();
    };
  }, [onTrack]);

  return (
    <div ref={ref} data-no-popunder="true" className="relative mx-auto w-fit max-w-full">
      <CreativeRenderer
        ad={ad}
        isMobile={isMobile}
        compact={compact}
        tall={tall}
        onClick={() => onTrack("click")}
      />
      <AdCloseBadge
        key={ad.id}
        allowClose={ad.allowClose}
        skipDelaySeconds={ad.skipDelaySeconds}
        closePosition={ad.closePosition}
        onClose={onClose}
      />
    </div>
  );
}

/** Lop phu toan man hinh cho Popup hoac Interstitial khi chuyen trang, ho tro dem nguoc dong. */
export function ModalAdOverlay({
  ad,
  isMobile,
  defaultZIndex,
  onClose,
  onTrack,
}: {
  ad: AdItem;
  isMobile: boolean;
  defaultZIndex: number;
  onClose: () => void;
  onTrack: (event: "impression" | "click") => void;
}) {
  const remaining = useSkipCountdown(ad.skipDelaySeconds, ad.allowClose);
  const canClose = ad.allowClose && remaining <= 0;

  useEffect(() => {
    onTrack("impression");
  }, [onTrack]);

  return (
    <div
      data-no-popunder="true"
      style={{ zIndex: ad.zIndex ?? defaultZIndex }}
      className="fixed inset-0 grid place-items-center bg-black/80 p-4 backdrop-blur-sm"
      onClick={() => canClose && onClose()}
    >
      <div className="relative max-h-[88vh] w-full max-w-lg" onClick={(e) => e.stopPropagation()}>
        <div className="relative mx-auto w-fit max-w-full">
          <CreativeRenderer ad={ad} isMobile={isMobile} onClick={() => onTrack("click")} />
          {ad.allowClose && (
            <button
              type="button"
              disabled={!canClose}
              onClick={onClose}
              aria-label={canClose ? "Đóng quảng cáo" : `Đóng sau ${remaining}s`}
              className={`absolute ${
                ad.closePosition === "top-left" ? "left-2 top-2" : "right-2 top-2"
              } z-10 grid h-7 min-w-7 place-items-center rounded-full bg-black/80 px-2 text-[11px] font-semibold text-white transition hover:bg-black disabled:opacity-80`}
            >
              {canClose ? <X className="size-3.5" aria-hidden="true" /> : `Đóng sau ${remaining}s`}
            </button>
          )}
        </div>
        {ad.allowClose && (
          <button
            type="button"
            disabled={!canClose}
            onClick={onClose}
            className="mt-2.5 w-full rounded-full border border-border bg-surface py-2 text-xs font-semibold text-fg transition hover:bg-surface-hover disabled:opacity-65"
          >
            {canClose ? "Đóng quảng cáo" : `Đóng sau ${remaining}s`}
          </button>
        )}
      </div>
    </div>
  );
}

/** Tinh style dinh vi dong cho quang cao goc noi (anchorPosition + offsetX/Y + zIndex). */
export function floatingAnchorStyle(ad: AdItem, isMobile: boolean): CSSProperties {
  const anchor = ad.anchorPosition ?? "bottom-right";
  const ox = typeof ad.offsetX === "number" && Number.isFinite(ad.offsetX) ? ad.offsetX : 12;
  const oy = typeof ad.offsetY === "number" && Number.isFinite(ad.offsetY) ? ad.offsetY : 12;
  const zIndex = ad.zIndex ?? 40;
  const railOffset = isMobile ? 0 : 20;
  const mobileBottomPad = isMobile ? 76 : 0;

  switch (anchor) {
    case "bottom-left":
      return {
        left: `${ox + railOffset}px`,
        bottom: `calc(${oy + mobileBottomPad}px + var(--ad-safe-bottom, 0px))`,
        zIndex,
      };
    case "top-right":
      return {
        right: `${ox}px`,
        top: `${oy}px`,
        zIndex,
      };
    case "top-left":
      return {
        left: `${ox + railOffset}px`,
        top: `${oy}px`,
        zIndex,
      };
    case "center":
      return {
        left: "50%",
        top: "50%",
        transform: `translate(calc(-50% + ${ox}px), calc(-50% + ${oy}px))`,
        zIndex,
      };
    default:
      return {
        right: `${ox}px`,
        bottom: `calc(${oy + mobileBottomPad}px + var(--ad-safe-bottom, 0px))`,
        zIndex,
      };
  }
}

/** Hai dai banner doc hai ben man hinh lon (xl >= 1280px) cho quang cao skin_takeover. */
export function SkinTakeoverPair({
  ads,
  isMobile,
  onClose,
  onTrack,
}: {
  ads: AdItem[];
  isMobile: boolean;
  onClose: (ad: AdItem) => void;
  onTrack: (adId: string, event: "impression" | "click") => void;
}) {
  if (ads.length === 0) return null;
  const leftAd = ads[0];
  const rightAd = ads[1] ?? ads[0];

  return (
    <>
      <div
        data-no-popunder="true"
        style={{ zIndex: leftAd.zIndex ?? 30 }}
        className="fixed left-4 top-20 hidden w-[124px] xl:block"
      >
        <AdBox
          key={`skin-l-${leftAd.id}`}
          ad={leftAd}
          isMobile={isMobile}
          tall
          onClose={() => onClose(leftAd)}
          onTrack={(evt) => onTrack(leftAd.id, evt)}
        />
      </div>

      <div
        data-no-popunder="true"
        style={{ zIndex: rightAd.zIndex ?? 30 }}
        className="fixed right-3 top-20 hidden w-[124px] xl:block"
      >
        <AdBox
          key={`skin-r-${rightAd.id}`}
          ad={rightAd}
          isMobile={isMobile}
          tall
          onClose={() => onClose(rightAd)}
          onTrack={(evt) => onTrack(rightAd.id, evt)}
        />
      </div>
    </>
  );
}

/** Quang cao gon o giua trinh phat khi nguoi xem tam dung video (player_pause). */
export const PlayerPauseAdOverlay = memo(function PlayerPauseAdOverlay({
  ad,
  isMobile,
  onClose,
  onResume,
  onTrack,
}: {
  ad: AdItem;
  isMobile: boolean;
  onClose: () => void;
  onResume: () => void;
  onTrack: (event: "impression" | "click") => void;
}) {
  useEffect(() => {
    onTrack("impression");
  }, [onTrack]);

  return (
    <div
      data-no-popunder="true"
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute inset-x-0 bottom-16 top-0 z-20 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
    >
      <div className="relative flex max-w-[360px] flex-col items-center gap-2.5">
        <div className="relative">
          <CreativeRenderer
            ad={ad}
            isMobile={isMobile}
            compact
            onClick={() => onTrack("click")}
          />
          <AdCloseBadge
            key={ad.id}
            allowClose={ad.allowClose !== false}
            skipDelaySeconds={ad.skipDelaySeconds}
            closePosition={ad.closePosition}
            onClose={onClose}
          />
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            onResume();
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-1.5 text-xs font-bold text-brand-fg shadow transition hover:brightness-110"
        >
          <Play className="size-3.5 fill-current" aria-hidden="true" />
          Tiếp tục phát
        </button>
      </div>
    </div>
  );
});

/** Banner nho dong duoc phia tren thanh dieu khien khi video dang phat (player_overlay). */
export const PlayerOverlayBanner = memo(function PlayerOverlayBanner({
  ad,
  isMobile,
  onClose,
  onTrack,
}: {
  ad: AdItem;
  isMobile: boolean;
  onClose: () => void;
  onTrack: (event: "impression" | "click") => void;
}) {
  useEffect(() => {
    onTrack("impression");
  }, [onTrack]);

  return (
    <div
      data-no-popunder="true"
      onClick={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute left-1/2 top-3 z-20 w-[min(92%,420px)] -translate-x-1/2 sm:bottom-20 sm:top-auto"
    >
      <div className="relative">
        <CreativeRenderer ad={ad} isMobile={isMobile} compact onClick={() => onTrack("click")} />
        <AdCloseBadge
          key={ad.id}
          allowClose={ad.allowClose !== false}
          skipDelaySeconds={ad.skipDelaySeconds}
          closePosition={ad.closePosition}
          onClose={onClose}
        />
      </div>
    </div>
  );
});
