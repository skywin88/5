"use client";

import {
  ChevronUp,
  ExternalLink,
  Megaphone,
  Play,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";

import { AdCloseBadge } from "@/components/ads/AdOverlayChrome";
import { CreativeRenderer } from "@/components/ads/CreativeRenderer";
import { SandSkipButton } from "@/components/ads/SandSkipButton";
import { useOptionalSiteRuntime, type AdItem } from "@/components/ads/SiteRuntimeProvider";
import { VideoPrerollOverlay } from "@/components/ads/VideoPrerollOverlay";
import { adAnimationClass } from "@/lib/ad-runtime";
import { isSafeHttpUrl } from "@/lib/url-safety";
import { fireVastUrls, resolveVastCreative, type VastCreative } from "@/lib/vast-parser";

export interface ShortDramaAdLayerProps {
  episodeIndex: number;
  episodeSwitchCount: number;
  currentTime: number;
  duration: number;
  playing: boolean;
  onPauseUnderlying?: () => void;
  onResumeUnderlying?: () => void;
  onAdBlockingChange?: (blocked: boolean) => void;
}

const NO_ADS: AdItem[] = [];
const HLS_REGEX = /\.m3u8(?:$|\?)/i;
const MIN_SHORT_MIDROLL_INTERVAL_SEC = 30;
const FEED_SWIPE_DISMISS_PX = 48;

function stopClickPropagation(event: ReactMouseEvent<HTMLElement>) {
  event.stopPropagation();
}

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

function computeMidrollCue(ad: AdItem, currentTime: number, duration: number): number {
  const mode = ad.midrollMode ?? "once";
  if (mode === "interval") {
    const stepSec = Math.max(
      MIN_SHORT_MIDROLL_INTERVAL_SEC,
      Math.max(1, ad.midrollIntervalMinutes || 1) * 60,
    );
    return Math.floor(Math.max(0, currentTime) / stepSec);
  }
  if (mode === "percent") {
    const pct = Math.min(99, Math.max(1, ad.midrollPercent ?? 0));
    if (!Number.isFinite(duration) || duration <= 0 || !ad.midrollPercent) return 0;
    return currentTime >= (duration * pct) / 100 ? 1 : 0;
  }
  const triggerAt = ad.midrollAtSeconds ?? 0;
  return triggerAt > 0 && currentTime >= triggerAt ? 1 : 0;
}

/** The quang cao TikTok 9:16 xen giua cac tap (short_feed_ad). */
function ShortFeedAdCard({
  ad,
  isMobile,
  onTrack,
  onDismiss,
}: {
  ad: AdItem;
  isMobile: boolean;
  onTrack: (event: "impression" | "click", adItem?: AdItem) => void;
  onDismiss: () => void;
}) {
  const [vastCreative, setVastCreative] = useState<VastCreative | null>(null);
  const [muted, setMuted] = useState(true);
  const [videoTimeSec, setVideoTimeSec] = useState(0);
  const [fallbackElapsed, setFallbackElapsed] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const sentImpressionRef = useRef(false);
  const firedQuartilesRef = useRef<Set<string>>(new Set());
  const dismissedRef = useRef(false);
  const onTrackRef = useRef(onTrack);
  const onDismissRef = useRef(onDismiss);

  useEffect(() => {
    onTrackRef.current = onTrack;
  }, [onTrack]);
  useEffect(() => {
    onDismissRef.current = onDismiss;
  }, [onDismiss]);

  const finishCard = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    onDismissRef.current();
  }, []);

  // Giai ma VAST XML neu feed card dung dinh dang vast_xml.
  useEffect(() => {
    if (ad.mediaType !== "vast_xml") return;
    let cancelled = false;
    void resolveVastCreative(ad.vastUrl).then((resolved) => {
      if (cancelled) return;
      if (!resolved) {
        finishCard();
        return;
      }
      setVastCreative(resolved);
      fireVastUrls(resolved.impressionUrls);
    });
    return () => {
      cancelled = true;
    };
  }, [ad.mediaType, ad.vastUrl, finishCard]);

  const rawMedia = (isMobile && ad.mobileMediaUrl ? ad.mobileMediaUrl : ad.mediaUrl) || "";
  const resolvedMediaUrl =
    vastCreative?.mediaUrl ?? (ad.mediaType === "vast_xml" ? "" : isSafeHttpUrl(rawMedia) ?? "");
  const isVideoCreative =
    Boolean(resolvedMediaUrl) &&
    (ad.mediaType === "video" ||
      ad.mediaType === "vast_xml" ||
      /\.(mp4|webm|m3u8)(?:$|\?)/i.test(resolvedMediaUrl));
  const clickThroughUrl = vastCreative?.clickThroughUrl ?? isSafeHttpUrl(ad.targetUrl);
  const openNewTab = ad.openInNewTab !== false;
  const badgeLabel = ad.badgeLabel?.trim() || "Tài trợ";
  const ctaLabel = ad.ctaText?.trim() || "Xem chi tiết";

  // Gan HLS.js neu creative video la .m3u8.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideoCreative || !resolvedMediaUrl) return;

    if (!HLS_REGEX.test(resolvedMediaUrl) || video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = resolvedMediaUrl;
      return;
    }

    let cancelled = false;
    let instance: { destroy: () => void } | null = null;

    void import("hls.js").then(({ default: Hls }) => {
      if (cancelled || !videoRef.current) return;
      if (!Hls.isSupported()) {
        videoRef.current.src = resolvedMediaUrl;
        return;
      }
      const hls = new Hls({ enableWorker: true });
      instance = hls;
      hls.loadSource(resolvedMediaUrl);
      hls.attachMedia(videoRef.current);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          fireVastUrls(vastCreative?.tracking?.error);
        }
      });
    });

    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, [isVideoCreative, resolvedMediaUrl, vastCreative]);

  // Ghi nhan impression khi the tai tro da san sang noi dung.
  useEffect(() => {
    if (ad.mediaType === "vast_xml" && !vastCreative) return;
    if (!sentImpressionRef.current) {
      sentImpressionRef.current = true;
      onTrackRef.current("impression", ad);
    }
  }, [ad, vastCreative]);

  // Dem giay cho dem nguoc bo qua tren the tai tro.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setFallbackElapsed((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const baseSkipSec =
    vastCreative?.skipOffsetSec ??
    (ad.skipDelaySeconds > 0 ? ad.skipDelaySeconds : ad.allowClose === false ? 5 : 0);
  const progressSec = isVideoCreative ? Math.max(Math.floor(videoTimeSec), fallbackElapsed) : fallbackElapsed;
  const skipLeft = Math.max(0, baseSkipSec - progressSec);
  const canContinue = skipLeft === 0;

  const handleVideoTimeUpdate = useCallback(
    (event: SyntheticEvent<HTMLVideoElement>) => {
      const vid = event.currentTarget;
      const cur = vid.currentTime || 0;
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
      setVideoTimeSec(cur);

      const tracking = vastCreative?.tracking;
      if (!tracking) return;
      if (cur > 0.2 && !firedQuartilesRef.current.has("start")) {
        firedQuartilesRef.current.add("start");
        fireVastUrls(tracking.start);
      }
      if (dur > 0) {
        const ratio = cur / dur;
        if (ratio >= 0.25 && !firedQuartilesRef.current.has("q1")) {
          firedQuartilesRef.current.add("q1");
          fireVastUrls(tracking.firstQuartile);
        }
        if (ratio >= 0.5 && !firedQuartilesRef.current.has("q2")) {
          firedQuartilesRef.current.add("q2");
          fireVastUrls(tracking.midpoint);
        }
        if (ratio >= 0.75 && !firedQuartilesRef.current.has("q3")) {
          firedQuartilesRef.current.add("q3");
          fireVastUrls(tracking.thirdQuartile);
        }
      }
    },
    [vastCreative],
  );

  const handleContinue = useCallback(() => {
    if (!canContinue) return;
    fireVastUrls(vastCreative?.tracking?.skip);
    finishCard();
  }, [canContinue, finishCard, vastCreative]);

  const handleClickCta = useCallback(() => {
    onTrackRef.current("click", ad);
    fireVastUrls(vastCreative?.clickTrackingUrls);
  }, [ad, vastCreative]);

  const handleTouchStart = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    if (event.touches.length !== 1) return;
    touchStartRef.current = {
      x: event.touches[0].clientX,
      y: event.touches[0].clientY,
    };
  }, []);

  const handleTouchEnd = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      const start = touchStartRef.current;
      touchStartRef.current = null;
      if (!start || !canContinue || event.changedTouches.length !== 1) return;
      const dy = event.changedTouches[0].clientY - start.y;
      const dx = event.changedTouches[0].clientX - start.x;
      if (dy <= -FEED_SWIPE_DISMISS_PX && Math.abs(dy) > Math.abs(dx) * 1.2) {
        handleContinue();
      }
    },
    [canContinue, handleContinue],
  );

  return (
    <div
      data-short-no-swipe="true"
      data-no-popunder="true"
      onClick={stopClickPropagation}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="absolute inset-0 z-30 flex flex-col justify-between bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0"
    >
      {/* Lop media 9:16 */}
      {isVideoCreative && resolvedMediaUrl ? (
        <video
          key={`${ad.id}-${resolvedMediaUrl}`}
          ref={videoRef}
          autoPlay
          loop
          muted={muted}
          playsInline
          onTimeUpdate={handleVideoTimeUpdate}
          onError={() => {
            fireVastUrls(vastCreative?.tracking?.error);
            finishCard();
          }}
          className="absolute inset-0 size-full object-contain"
        />
      ) : ad.mediaType === "custom_html" && ad.htmlContent?.trim() ? (
        <iframe
          title={ad.title || "Nội dung tài trợ"}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000;color:#fff;font-family:system-ui,sans-serif}</style></head><body>${ad.htmlContent}</body></html>`}
          className="absolute inset-0 size-full border-0"
        />
      ) : ad.mediaType === "iframe" && resolvedMediaUrl ? (
        <iframe
          src={resolvedMediaUrl}
          title={ad.title || "Nội dung tài trợ"}
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          className="absolute inset-0 size-full border-0"
        />
      ) : resolvedMediaUrl ? (
        <div className="absolute inset-0 overflow-hidden bg-zinc-950">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolvedMediaUrl}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 size-full scale-110 object-cover opacity-35 blur-2xl"
          />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={resolvedMediaUrl}
            alt={ad.title || "Nội dung tài trợ"}
            onError={finishCard}
            className="relative z-[1] size-full object-contain"
          />
        </div>
      ) : (
        <div className="absolute inset-0 grid place-items-center bg-gradient-to-b from-zinc-900 via-black to-zinc-950 px-6 text-center">
          <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur-md">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-brand/20 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-brand">
              <Megaphone className="size-3" aria-hidden="true" />
              {badgeLabel}
            </span>
            <p className="text-base font-bold text-white">{ad.title || "Nội dung tài trợ"}</p>
          </div>
        </div>
      )}

      {/* Thanh tren: Nhan Tai tro + Am thanh */}
      <div className="pointer-events-none relative z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-black/75 via-black/30 to-transparent p-3.5">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white backdrop-blur-md">
          <Megaphone className="size-3 text-amber-300" aria-hidden="true" />
          <span>{badgeLabel}</span>
        </span>

        {isVideoCreative && (
          <button
            type="button"
            onClick={() => setMuted((prev) => !prev)}
            aria-label={muted ? "Bật âm thanh" : "Tắt âm thanh"}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-black/90"
          >
            {muted ? <VolumeX className="size-3.5" aria-hidden="true" /> : <Volume2 className="size-3.5 text-brand" aria-hidden="true" />}
            <span>{muted ? "Bật tiếng" : "Tắt tiếng"}</span>
          </button>
        )}
      </div>

      {/* Thanh duoi: CTA Xem chi tiet + Luot tiep xem phim */}
      <div className="relative z-10 space-y-3 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-4 pb-5 pt-12">
        {ad.title && (
          <p className="line-clamp-2 text-sm font-semibold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.85)]">
            {ad.title}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {clickThroughUrl ? (
            <a
              href={clickThroughUrl}
              target={openNewTab ? "_blank" : undefined}
              rel={openNewTab ? "noopener noreferrer sponsored" : undefined}
              onClick={handleClickCta}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-lg transition hover:brightness-110"
            >
              <span>{ctaLabel}</span>
              <ExternalLink className="size-3.5" aria-hidden="true" />
            </a>
          ) : (
            <span />
          )}

          <SandSkipButton
            countdownSec={skipLeft}
            totalSec={baseSkipSec}
            label="Lướt tiếp xem phim"
            onSkip={handleContinue}
          />
        </div>

        <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-white/65">
          <ChevronUp className="size-3.5" aria-hidden="true" />
          <span>
            {canContinue
              ? "Vuốt lên hoặc bấm Lướt tiếp xem phim"
              : `Có thể bỏ qua sau ${skipLeft}s`}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Popup chua trong khung 9:16 voi backdrop, creative, CTA va dem nguoc nut dong. */
function ShortPopupOverlay({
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
  const allowClose = ad.allowClose !== false;
  const remaining = useSkipCountdown(ad.skipDelaySeconds, allowClose);
  const canClose = allowClose && remaining <= 0;
  const onTrackRef = useRef(onTrack);

  useEffect(() => {
    onTrackRef.current = onTrack;
  }, [onTrack]);

  useEffect(() => {
    onTrackRef.current("impression");
  }, []);

  const safeTargetUrl = isSafeHttpUrl(ad.targetUrl);
  const openNewTab = ad.openInNewTab !== false;

  return (
    <div
      data-short-no-swipe="true"
      data-no-popunder="true"
      onClick={(e) => {
        e.stopPropagation();
        if (canClose) onClose();
      }}
      className="absolute inset-0 z-30 grid place-items-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div
        onClick={stopClickPropagation}
        className="relative w-full max-w-[320px] space-y-2.5"
      >
        <div className="relative mx-auto w-fit max-w-full">
          <CreativeRenderer ad={ad} isMobile={isMobile} onClick={() => onTrack("click")} />
          {allowClose && (
            <button
              type="button"
              disabled={!canClose}
              onClick={onClose}
              aria-label={canClose ? "Đóng quảng cáo" : `Đóng sau ${remaining}s`}
              className={`absolute ${
                ad.closePosition === "top-left" ? "left-2 top-2" : "right-2 top-2"
              } z-10 grid h-7 min-w-7 place-items-center rounded-full bg-black/85 px-2 text-[11px] font-semibold text-white transition hover:bg-black disabled:opacity-80`}
            >
              {canClose ? <X className="size-3.5" aria-hidden="true" /> : `Đóng sau ${remaining}s`}
            </button>
          )}
        </div>

        {safeTargetUrl && (ad.mediaType === "video" || ad.mediaType === "vast_xml") && (
          <a
            href={safeTargetUrl}
            target={openNewTab ? "_blank" : undefined}
            rel={openNewTab ? "noopener noreferrer sponsored" : undefined}
            onClick={() => onTrack("click")}
            className="flex w-full items-center justify-center gap-1.5 rounded-full bg-brand py-2 text-xs font-bold text-brand-fg shadow-lg transition hover:brightness-110"
          >
            <span>{ad.ctaText?.trim() || "Xem ngay"}</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        )}
      </div>
    </div>
  );
}

/** Banner gon khi nguoi xem tam dung Phim Ngan (short_pause). */
function ShortPauseOverlay({
  ad,
  isMobile,
  onClose,
  onResume,
  onTrack,
}: {
  ad: AdItem;
  isMobile: boolean;
  onClose: () => void;
  onResume?: () => void;
  onTrack: (event: "impression" | "click") => void;
}) {
  const onTrackRef = useRef(onTrack);
  useEffect(() => {
    onTrackRef.current = onTrack;
  }, [onTrack]);

  useEffect(() => {
    onTrackRef.current("impression");
  }, []);

  return (
    <div className="pointer-events-none absolute inset-0 z-25 grid place-items-center px-6 pb-20">
      <div
        data-short-no-swipe="true"
        data-no-popunder="true"
        onClick={stopClickPropagation}
        className="pointer-events-auto relative flex w-full max-w-[290px] flex-col items-center gap-2 rounded-2xl border border-white/15 bg-black/85 p-2 shadow-2xl backdrop-blur-md"
      >
        <div className="relative w-full">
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

        {onResume && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
              onResume();
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-1.5 text-xs font-bold text-brand-fg shadow transition hover:brightness-110"
          >
            <Play className="size-3 fill-current" aria-hidden="true" />
            <span>Tiếp tục xem</span>
          </button>
        )}
      </div>
    </div>
  );
}

/** The tai tro nho khong chan tuong tac o goc khung 9:16 (short_overlay). */
function ShortSponsorOverlayPill({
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
  const onTrackRef = useRef(onTrack);
  useEffect(() => {
    onTrackRef.current = onTrack;
  }, [onTrack]);

  useEffect(() => {
    onTrackRef.current("impression");
  }, []);

  const rawMedia = (isMobile && ad.mobileMediaUrl ? ad.mobileMediaUrl : ad.mediaUrl) || "";
  const safeMediaUrl = isSafeHttpUrl(rawMedia);
  const safeTargetUrl = isSafeHttpUrl(ad.targetUrl);
  const openNewTab = ad.openInNewTab !== false;
  const badgeLabel = ad.badgeLabel?.trim() || "Tài trợ";
  const ctaLabel = ad.ctaText?.trim() || "Xem ngay";
  const animClass = adAnimationClass(ad.animationPreset);
  const isImageAd =
    Boolean(safeMediaUrl) && (ad.mediaType === "image" || ad.mediaType === "animated_image");

  const allowClose = ad.allowClose !== false;
  const remaining = useSkipCountdown(ad.skipDelaySeconds, allowClose);
  const canClose = allowClose && remaining <= 0;

  const anchor = ad.anchorPosition ?? "bottom-left";
  const posClass =
    anchor === "top-left"
      ? "left-3 top-14 max-w-[calc(100%-5.5rem)]"
      : anchor === "top-right"
        ? "right-3 top-14 max-w-[calc(100%-5.5rem)]"
        : anchor === "bottom-right"
          ? "right-16 bottom-[126px] max-w-[260px]"
          : anchor === "center"
            ? "left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 max-w-[min(280px,calc(100%-2rem))]"
            : "left-3 bottom-[126px] max-w-[min(260px,calc(100%-5.5rem))]";
  const pillZIndex = typeof ad.zIndex === "number" && Number.isFinite(ad.zIndex) ? ad.zIndex : 20;

  const innerContent = (
    <div
      className={`flex items-center gap-2 rounded-xl border border-white/15 bg-black/80 px-2.5 py-1.5 text-white shadow-xl backdrop-blur-md ${animClass}`}
    >
      {isImageAd && safeMediaUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={safeMediaUrl}
          alt={ad.title || badgeLabel}
          className="size-9 shrink-0 rounded-lg object-cover"
        />
      )}
      <div className="min-w-0 flex-1">
        <span className="inline-flex items-center gap-1 text-[9px] font-bold uppercase tracking-wider text-amber-300">
          <Megaphone className="size-2.5" aria-hidden="true" />
          {badgeLabel}
        </span>
        <p className="truncate text-[11px] font-semibold text-white">
          {ad.title || "Nội dung tài trợ"}
        </p>
      </div>
      {ctaLabel && safeTargetUrl && (
        <span className="shrink-0 rounded-full bg-brand px-2.5 py-1 text-[10px] font-bold text-brand-fg">
          {ctaLabel}
        </span>
      )}
    </div>
  );

  return (
    <div
      data-short-no-swipe="true"
      data-no-popunder="true"
      onClick={stopClickPropagation}
      style={{ zIndex: pillZIndex }}
      className={`pointer-events-auto absolute ${posClass}`}
    >
      <div className="relative pr-3 pt-1">
        {safeTargetUrl ? (
          <a
            href={safeTargetUrl}
            target={openNewTab ? "_blank" : undefined}
            rel={openNewTab ? "noopener noreferrer sponsored" : undefined}
            onClick={() => onTrack("click")}
            className="block"
          >
            {innerContent}
          </a>
        ) : (
          innerContent
        )}
        {allowClose &&
          (canClose ? (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }}
              aria-label="Đóng thẻ tài trợ"
              className="absolute right-0 top-0 z-10 grid size-5 place-items-center rounded-full border border-white/20 bg-black/90 text-white/85 transition hover:bg-black hover:text-brand"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : (
            <span
              aria-live="polite"
              className="absolute right-0 top-0 z-10 rounded-full border border-white/20 bg-black/90 px-1.5 py-0.5 text-[9px] font-semibold tabular-nums text-white/85"
            >
              {remaining}s
            </span>
          ))}
      </div>
    </div>
  );
}

/**
 * Lop dieu phoi 6 vi tri quang cao 9:16 trong khung trinh phat Phim Ngan:
 * short_feed_ad, short_preroll, short_midroll, short_popup, short_pause, short_overlay.
 */
export function ShortDramaAdLayer({
  episodeIndex,
  episodeSwitchCount,
  currentTime,
  duration,
  playing,
  onPauseUnderlying,
  onResumeUnderlying,
  onAdBlockingChange,
}: ShortDramaAdLayerProps) {
  const runtime = useOptionalSiteRuntime();
  const adsEnabled = Boolean(runtime?.adsEnabled && runtime?.adsConfig?.masterEnabled);
  const prerollEnabled = Boolean(runtime?.adsConfig?.prerollEnabled);
  const isMobile = runtime?.isMobile ?? false;
  const getAds = runtime?.getAds;
  const dismissAd = runtime?.dismissAd;
  const trackTelemetry = runtime?.trackTelemetry;

  const episodeKey = `${episodeIndex}::${episodeSwitchCount}`;

  const [prerollDone, setPrerollDone] = useState(false);
  const [dismissedFeedSwitch, setDismissedFeedSwitch] = useState(0);
  const [feedShownCounts, setFeedShownCounts] = useState<Record<string, number>>({});
  const [midrollProgress, setMidrollProgress] = useState<
    Record<string, { lastCue: number; count: number }>
  >({});
  const [closedPopupIds, setClosedPopupIds] = useState<Record<string, boolean>>({});
  const [closedOverlayIds, setClosedOverlayIds] = useState<Record<string, boolean>>({});
  const [pauseDismissedKey, setPauseDismissedKey] = useState<string | null>(null);
  const [startedEpisodeKey, setStartedEpisodeKey] = useState<string | null>(null);

  useEffect(() => {
    if (!playing || startedEpisodeKey === episodeKey) return;
    const timer = window.setTimeout(() => {
      setStartedEpisodeKey(episodeKey);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [playing, episodeKey, startedEpisodeKey]);

  const hasStartedOnce = startedEpisodeKey === episodeKey;

  const prerollAds = useMemo(
    () => (adsEnabled && prerollEnabled && getAds ? getAds("short_preroll") : NO_ADS),
    [adsEnabled, prerollEnabled, getAds],
  );
  const feedAds = useMemo(
    () => (adsEnabled && getAds ? getAds("short_feed_ad") : NO_ADS),
    [adsEnabled, getAds],
  );
  const midrollAds = useMemo(
    () => (adsEnabled && getAds ? getAds("short_midroll") : NO_ADS),
    [adsEnabled, getAds],
  );
  const popupAd = useMemo(
    () => (adsEnabled && getAds ? getAds("short_popup")[0] : undefined),
    [adsEnabled, getAds],
  );
  const pauseAd = useMemo(
    () => (adsEnabled && getAds ? getAds("short_pause")[0] : undefined),
    [adsEnabled, getAds],
  );
  const overlayAd = useMemo(
    () => (adsEnabled && getAds ? getAds("short_overlay")[0] : undefined),
    [adsEnabled, getAds],
  );

  // 1. short_feed_ad: kiem tra tan suat moi N tap khi chuyen tap.
  const activeFeedAd = useMemo(() => {
    if (episodeSwitchCount <= 0 || dismissedFeedSwitch === episodeSwitchCount) return null;
    for (const ad of feedAds) {
      const cadence = Math.max(1, ad.midrollAtSeconds && ad.midrollAtSeconds > 0 ? ad.midrollAtSeconds : 3);
      if (episodeSwitchCount % cadence !== 0) continue;
      const maxCap = ad.maxAdsPerEpisode ?? 0;
      const shown = feedShownCounts[ad.id] ?? 0;
      if (maxCap > 0 && shown >= maxCap) continue;
      return ad;
    }
    return null;
  }, [episodeSwitchCount, dismissedFeedSwitch, feedAds, feedShownCounts]);

  // 2. short_preroll: chay 1 lan khi bat dau xem.
  const showPreroll = Boolean(!activeFeedAd && !prerollDone && prerollAds.length > 0);

  // 3. short_midroll: kiem tra moc giua tap theo once / percent / interval.
  const midrollAd = midrollAds[0];
  const midrollCompleted = midrollProgress[episodeKey] ?? { lastCue: 0, count: 0 };
  const midrollCue = midrollAd ? computeMidrollCue(midrollAd, currentTime, duration) : 0;
  const midrollMaxCap = midrollAd
    ? (midrollAd.maxAdsPerEpisode ?? 0) > 0
      ? (midrollAd.maxAdsPerEpisode as number)
      : (midrollAd.midrollMode ?? "once") === "once"
        ? 1
        : Number.POSITIVE_INFINITY
    : 0;
  const showMidroll = Boolean(
    midrollAd &&
      hasStartedOnce &&
      currentTime > 0 &&
      !activeFeedAd &&
      !showPreroll &&
      midrollCue > midrollCompleted.lastCue &&
      midrollCompleted.count < midrollMaxCap,
  );

  // 4. short_popup: hop thoai quang cao trong khung 9:16.
  const activePopupAd =
    popupAd && !activeFeedAd && !showPreroll && !showMidroll && !closedPopupIds[popupAd.id]
      ? popupAd
      : undefined;

  const blockingAdActive = Boolean(activeFeedAd || showPreroll || showMidroll || activePopupAd);

  // 5. short_pause: hien khi tam dung sau khi da phat it nhat 1 lan.
  const showPauseAd = Boolean(
    pauseAd &&
      hasStartedOnce &&
      !playing &&
      !blockingAdActive &&
      pauseDismissedKey !== episodeKey,
  );

  // 6. short_overlay: the tai tro gon khong chan video.
  const showOverlayAd = Boolean(
    overlayAd && !blockingAdActive && !closedOverlayIds[overlayAd.id],
  );

  const onPauseRef = useRef(onPauseUnderlying);
  const onResumeRef = useRef(onResumeUnderlying);
  const onBlockingChangeRef = useRef(onAdBlockingChange);
  const wasBlockingRef = useRef(false);

  useEffect(() => {
    onPauseRef.current = onPauseUnderlying;
  }, [onPauseUnderlying]);
  useEffect(() => {
    onResumeRef.current = onResumeUnderlying;
  }, [onResumeUnderlying]);
  useEffect(() => {
    onBlockingChangeRef.current = onAdBlockingChange;
  }, [onAdBlockingChange]);

  useEffect(() => {
    if (blockingAdActive === wasBlockingRef.current) return;
    wasBlockingRef.current = blockingAdActive;
    onBlockingChangeRef.current?.(blockingAdActive);
    if (blockingAdActive) {
      onPauseRef.current?.();
    } else {
      onResumeRef.current?.();
    }
  }, [blockingAdActive]);

  useEffect(() => {
    if (blockingAdActive && playing) {
      onPauseRef.current?.();
    }
  }, [blockingAdActive, playing]);

  useEffect(() => {
    return () => {
      if (wasBlockingRef.current) {
        wasBlockingRef.current = false;
        onBlockingChangeRef.current?.(false);
      }
    };
  }, []);

  const handleTrackPreroll = useCallback(
    (evt: "impression" | "click", item?: AdItem) => {
      const target = item ?? prerollAds[0];
      if (target && trackTelemetry) trackTelemetry(target.id, evt);
    },
    [prerollAds, trackTelemetry],
  );

  const handleDonePreroll = useCallback(() => {
    setPrerollDone(true);
  }, []);

  const handleTrackFeed = useCallback(
    (evt: "impression" | "click", item?: AdItem) => {
      const target = item ?? activeFeedAd;
      if (target && trackTelemetry) trackTelemetry(target.id, evt);
    },
    [activeFeedAd, trackTelemetry],
  );

  const handleDismissFeed = useCallback(() => {
    if (!activeFeedAd) return;
    setDismissedFeedSwitch(episodeSwitchCount);
    setFeedShownCounts((prev) => ({
      ...prev,
      [activeFeedAd.id]: (prev[activeFeedAd.id] ?? 0) + 1,
    }));
    if (activeFeedAd.cooldownMinutes > 0 && dismissAd) {
      dismissAd(activeFeedAd);
    }
  }, [activeFeedAd, dismissAd, episodeSwitchCount]);

  const handleTrackMidroll = useCallback(
    (evt: "impression" | "click", item?: AdItem) => {
      const target = item ?? midrollAd;
      if (target && trackTelemetry) trackTelemetry(target.id, evt);
    },
    [midrollAd, trackTelemetry],
  );

  const handleDoneMidroll = useCallback(() => {
    setMidrollProgress((prev) => {
      const current = prev[episodeKey] ?? { lastCue: 0, count: 0 };
      return {
        ...prev,
        [episodeKey]: {
          lastCue: Math.max(current.lastCue, midrollCue),
          count: current.count + 1,
        },
      };
    });
  }, [episodeKey, midrollCue]);

  const handleTrackPopup = useCallback(
    (evt: "impression" | "click") => {
      if (activePopupAd && trackTelemetry) trackTelemetry(activePopupAd.id, evt);
    },
    [activePopupAd, trackTelemetry],
  );

  const handleClosePopup = useCallback(() => {
    if (!activePopupAd) return;
    setClosedPopupIds((prev) => ({ ...prev, [activePopupAd.id]: true }));
    if (dismissAd) dismissAd(activePopupAd);
  }, [activePopupAd, dismissAd]);

  const handleTrackPause = useCallback(
    (evt: "impression" | "click") => {
      if (pauseAd && trackTelemetry) trackTelemetry(pauseAd.id, evt);
    },
    [pauseAd, trackTelemetry],
  );

  const handleClosePause = useCallback(() => {
    setPauseDismissedKey(episodeKey);
    if (pauseAd && pauseAd.cooldownMinutes > 0 && dismissAd) {
      dismissAd(pauseAd);
    }
  }, [dismissAd, episodeKey, pauseAd]);

  const handleTrackOverlay = useCallback(
    (evt: "impression" | "click") => {
      if (overlayAd && trackTelemetry) trackTelemetry(overlayAd.id, evt);
    },
    [overlayAd, trackTelemetry],
  );

  const handleCloseOverlay = useCallback(() => {
    if (!overlayAd) return;
    setClosedOverlayIds((prev) => ({ ...prev, [overlayAd.id]: true }));
    if (dismissAd) dismissAd(overlayAd);
  }, [dismissAd, overlayAd]);

  if (!runtime || !adsEnabled) return null;

  return (
    <>
      {activeFeedAd && (
        <ShortFeedAdCard
          key={`feed-${episodeSwitchCount}-${activeFeedAd.id}`}
          ad={activeFeedAd}
          isMobile={isMobile}
          onTrack={handleTrackFeed}
          onDismiss={handleDismissFeed}
        />
      )}

      {showPreroll && prerollAds[0] && (
        <div
          data-short-no-swipe="true"
          data-no-popunder="true"
          onClick={stopClickPropagation}
          className="absolute inset-0 z-40 bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0"
        >
          <div className="relative size-full">
            <VideoPrerollOverlay
              key={`short-pre-${prerollAds[0].id}`}
              ads={prerollAds}
              isMobile={isMobile}
              label={prerollAds[0].badgeLabel?.trim() || "Quảng cáo"}
              onTrack={handleTrackPreroll}
              onDone={handleDonePreroll}
            />
          </div>
        </div>
      )}

      {showMidroll && midrollAd && (
        <div
          data-short-no-swipe="true"
          data-no-popunder="true"
          onClick={stopClickPropagation}
          className="absolute inset-0 z-40 bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] md:pt-0 md:pb-0"
        >
          <div className="relative size-full">
            <VideoPrerollOverlay
              key={`short-mid-${episodeKey}-${midrollCue}-${midrollAd.id}`}
              ads={midrollAds}
              isMobile={isMobile}
              label={midrollAd.badgeLabel?.trim() || "Quảng cáo"}
              onTrack={handleTrackMidroll}
              onDone={handleDoneMidroll}
            />
          </div>
        </div>
      )}

      {activePopupAd && (
        <ShortPopupOverlay
          key={`short-pop-${activePopupAd.id}`}
          ad={activePopupAd}
          isMobile={isMobile}
          onClose={handleClosePopup}
          onTrack={handleTrackPopup}
        />
      )}

      {showPauseAd && pauseAd && (
        <ShortPauseOverlay
          key={`short-pause-${episodeKey}-${pauseAd.id}`}
          ad={pauseAd}
          isMobile={isMobile}
          onClose={handleClosePause}
          onResume={onResumeUnderlying}
          onTrack={handleTrackPause}
        />
      )}

      {showOverlayAd && overlayAd && (
        <ShortSponsorOverlayPill
          key={`short-ov-${overlayAd.id}`}
          ad={overlayAd}
          isMobile={isMobile}
          onClose={handleCloseOverlay}
          onTrack={handleTrackOverlay}
        />
      )}
    </>
  );
}
