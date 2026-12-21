"use client";

import type Hls from "hls.js";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { classifyPreviewVideoUrl } from "@/lib/movie-preview-cache";
import {
  isPreviewEnvironmentBlocked,
  useCardPreview,
  type PreviewMobileMode,
  type PreviewTriggerMode,
} from "@/lib/use-card-preview";

const DEFAULT_HOVER_DELAY_MS = 160;
const DEFAULT_HOLD_DELAY_MS = 120;
const MP4_PREVIEW_RATIOS = [0, 0.33, 0.65] as const;
const HLS_PREVIEW_RATIOS = [0.12, 0.45, 0.72] as const;
const MIN_MP4_SEEK_DURATION_SEC = 4.2;
const MIN_HLS_SEEK_DURATION_SEC = 12;

const preconnectedOrigins = new Set<string>();

/** Preconnect toi origin video mot lan duy nhat de giam do tre DNS/TLS khi cham the. */
function preconnectOrigin(rawUrl: string): void {
  if (typeof document === "undefined") return;
  try {
    const parsed = new URL(rawUrl, window.location.href);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return;
    if (parsed.origin === window.location.origin) return;
    if (preconnectedOrigins.has(parsed.origin)) return;
    preconnectedOrigins.add(parsed.origin);
    const link = document.createElement("link");
    link.rel = "preconnect";
    link.href = parsed.origin;
    link.crossOrigin = "anonymous";
    document.head.appendChild(link);
  } catch {
    // Bo qua URL khong hop le.
  }
}

/** Tren thiet bi cam ung / mang di dong, luon phat tu dau (0s) de khong huy segment 0 gay tre 2-3s. */
function shouldStartAtZero(source: PreviewTriggerMode | null): boolean {
  if (source === "longpress" || source === "glide" || source === "tap") {
    return true;
  }
  if (typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)").matches) {
    return true;
  }
  return false;
}

/** Chon moc thoi gian dau/giua/cuoi on dinh theo slot ngau nhien cua moi lan kich hoat. */
export function pickRandomPreviewOffset(
  durationSec: number,
  kind: "mp4" | "hls",
  slot?: number,
): number {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return 0;
  const minDuration = kind === "hls" ? MIN_HLS_SEEK_DURATION_SEC : MIN_MP4_SEEK_DURATION_SEC;
  if (durationSec < minDuration) return 0;
  const ratios = kind === "hls" ? HLS_PREVIEW_RATIOS : MP4_PREVIEW_RATIOS;
  const idx =
    typeof slot === "number" && slot >= 0
      ? Math.floor(slot) % ratios.length
      : Math.floor(Math.random() * ratios.length);
  const target = durationSec * ratios[idx];
  return Math.max(0, Math.min(Math.max(0, durationSec - 1), target));
}

export interface CardPreviewVideoProps {
  previewUrl?: string | null;
  previewWebmUrl?: string | null;
  posterUrl?: string | null;
  alt: string;
  className?: string;
  videoClassName?: string;
  disabled?: boolean;
  /** Neu true se phat ngay khi mount (vi du ben trong MovieHoverPreview da mo san). */
  autoPlayWhenMounted?: boolean;
  /** Tu dong phat inline khi the dung yen o giua viewport tren thiet bi cam ung. */
  viewportAutoplay?: boolean;
  /** Bat tat hover tren desktop. */
  desktopEnabled?: boolean;
  /** Che do mobile tuong minh: viewport | longpress | glide | off. */
  mobileMode?: Exclude<PreviewMobileMode, "tap">;
  /** Bat tat focus TV D-pad 400ms. */
  tvEnabled?: boolean;
  /** Do tre hover tren desktop (ms). */
  hoverDelayMs?: number;
  /** Do tre cham giu tren thiet bi cam ung (ms). */
  holdDelayMs?: number;
  /** Dieu khien bat/tat am thanh tu ben ngoai (mac dinh tat tieng). */
  muted?: boolean;
  /** Hien thanh tien trinh manh o day video preview. */
  showProgressBar?: boolean;
  /** Preconnect som toi origin video khi the tien vao viewport (dung cho /phim18 mobile). */
  eagerPreconnect?: boolean;
  /** Thong bao cho cha biet video/trailer dang san sang phat hay fallback ve poster. */
  onPlayableChange?: (playable: boolean) => void;
  children?: ReactNode;
}

/**
 * Khung xem truoc video cho the phim /phim18:
 * - Ho tro WebM/MP4 va HLS (.m3u8 via hls.js) voi warmup ngay khi hold.
 * - Dung hook useCardPreview + singleton PreviewManager (toi da 1 video tren toan trang).
 * - Ton trong prefers-reduced-motion, Save-Data / 2G / 3G va tam dung khi tab an.
 * - Crossfade 150ms khi su kien playing kich hoat, fallback im lang ve poster khi loi.
 */
export function CardPreviewVideo({
  previewUrl,
  previewWebmUrl,
  posterUrl,
  alt,
  className = "",
  videoClassName = "h-full w-full object-cover",
  disabled = false,
  autoPlayWhenMounted = false,
  viewportAutoplay = false,
  desktopEnabled = true,
  mobileMode,
  tvEnabled = true,
  hoverDelayMs = DEFAULT_HOVER_DELAY_MS,
  holdDelayMs = DEFAULT_HOLD_DELAY_MS,
  muted = true,
  showProgressBar = false,
  eagerPreconnect = false,
  onPlayableChange,
  children,
}: CardPreviewVideoProps) {
  const cleanPreviewUrl = previewUrl?.trim() || "";
  const cleanWebmUrl = useMemo(() => {
    const classifiedWebm = classifyPreviewVideoUrl(previewWebmUrl?.trim() || "");
    return classifiedWebm && classifiedWebm.kind === "mp4" ? classifiedWebm.src : "";
  }, [previewWebmUrl]);

  const classified = useMemo(
    () => classifyPreviewVideoUrl(cleanPreviewUrl),
    [cleanPreviewUrl],
  );
  const canPreview = Boolean(classified) && !disabled;
  const effectiveMobileMode: Exclude<PreviewMobileMode, "tap"> =
    mobileMode ?? (viewportAutoplay ? "viewport" : "longpress");

  const [videoReady, setVideoReady] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [tabHidden, setTabHidden] = useState(false);
  const [warmedUp, setWarmedUp] = useState(false);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const hlsManifestParsedRef = useRef(false);
  const activeRef = useRef(false);
  const mutedRef = useRef(muted);
  const onPlayableChangeRef = useRef(onPlayableChange);
  const previewSlotRef = useRef(0);
  const offsetAppliedRef = useRef(false);
  const triggerSourceRef = useRef<PreviewTriggerMode | null>(null);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  useEffect(() => {
    onPlayableChangeRef.current = onPlayableChange;
  }, [onPlayableChange]);

  const handleActivate = useCallback((source: PreviewTriggerMode) => {
    triggerSourceRef.current = source;
    previewSlotRef.current = Math.floor(Math.random() * 3);
    offsetAppliedRef.current = false;
    setVideoReady(false);
    setProgressPct(0);
  }, []);

  const handleDeactivate = useCallback(() => {
    triggerSourceRef.current = null;
    offsetAppliedRef.current = false;
    setWarmedUp(false);
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }
    if (videoElRef.current) {
      try {
        videoElRef.current.pause();
      } catch {
        // Bo qua loi pause khi element sap unmount.
      }
    }
    setVideoReady(false);
    setProgressPct(0);
    onPlayableChangeRef.current?.(false);
  }, []);

  const {
    isActive: active,
    isHolding,
    containerRef,
    deactivateNow,
    handlers,
  } = useCardPreview<HTMLDivElement>({
    disabled: !canPreview,
    desktopEnabled,
    mobileMode: effectiveMobileMode,
    tvEnabled,
    hoverDelayMs,
    longPressMs: holdDelayMs,
    focusDelayMs: 400,
    autoPlayWhenMounted,
    bypassManager: autoPlayWhenMounted,
    onActivate: handleActivate,
    onDeactivate: handleDeactivate,
  });

  useEffect(() => {
    const syncVisibility = () => {
      setTabHidden(document.visibilityState === "hidden");
    };
    syncVisibility();
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);

  useEffect(() => {
    if (!canPreview) {
      onPlayableChangeRef.current?.(false);
    }
  }, [canPreview]);

  const shouldLoad = active || warmedUp;

  useEffect(() => {
    activeRef.current = active;
  }, [active]);

  // Preconnect som khi the phim /phim18 tien vao viewport de giam do tre DNS/TLS khi cham.
  useEffect(() => {
    if (!eagerPreconnect || !canPreview || !classified || autoPlayWhenMounted) return;
    if (isPreviewEnvironmentBlocked()) return;
    const el = containerRef.current;
    if (!el) return;
    const warmConnections = () => {
      preconnectOrigin(classified.src);
      if (cleanWebmUrl) preconnectOrigin(cleanWebmUrl);
      if (
        classified.kind === "hls" &&
        typeof document !== "undefined" &&
        document.createElement("video").canPlayType("application/vnd.apple.mpegurl") === ""
      ) {
        void import("hls.js").catch(() => undefined);
      }
    };
    if (typeof IntersectionObserver === "undefined") {
      warmConnections();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          warmConnections();
          observer.disconnect();
        }
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [autoPlayWhenMounted, canPreview, classified, cleanWebmUrl, containerRef, eagerPreconnect]);

  // Gan nguon / khoi tao hls.js ngay khi hold (warmedUp) hoac active de tai manifest truoc khi phat.
  useEffect(() => {
    if (!shouldLoad || !classified || isPreviewEnvironmentBlocked()) return;
    const video = videoElRef.current;
    if (!video) return;

    let cancelled = false;
    hlsManifestParsedRef.current = false;
    offsetAppliedRef.current = false;
    video.muted = mutedRef.current;
    video.preload = activeRef.current ? "auto" : "metadata";

    const cleanupMedia = () => {
      hlsManifestParsedRef.current = false;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      try {
        video.pause();
      } catch {
        // Bo qua loi pause khi element sap unmount.
      }
      video.removeAttribute("src");
      while (video.firstChild) {
        video.removeChild(video.firstChild);
      }
      video.load();
    };

    const safePlay = () => {
      if (cancelled || !activeRef.current || isPreviewEnvironmentBlocked()) return;
      void video.play().catch(() => {
        if (!cancelled && activeRef.current) {
          deactivateNow();
        }
      });
    };

    if (classified.kind === "hls") {
      if (video.canPlayType("application/vnd.apple.mpegurl") !== "") {
        if (video.getAttribute("src") !== classified.src) {
          video.src = classified.src;
        }
        if (activeRef.current) safePlay();
      } else {
        void (async () => {
          try {
            const { default: Hls } = await import("hls.js");
            if (cancelled) return;
            if (!Hls.isSupported()) {
              if (activeRef.current) deactivateNow();
              return;
            }
            const hls = new Hls({
              enableWorker: true,
              lowLatencyMode: false,
              maxBufferLength: 8,
            });
            hlsRef.current = hls;
            hls.loadSource(classified.src);
            hls.attachMedia(video);
            hls.on(Hls.Events.ERROR, (_evt, data) => {
              if (data.fatal && !cancelled && activeRef.current) {
                deactivateNow();
              }
            });
            hls.on(Hls.Events.LEVEL_LOADED, (_evt, data) => {
              if (cancelled || offsetAppliedRef.current || !activeRef.current) return;
              if (shouldStartAtZero(triggerSourceRef.current)) {
                offsetAppliedRef.current = true;
                return;
              }
              const total = data?.details?.totalduration;
              if (Number.isFinite(total) && total >= MIN_HLS_SEEK_DURATION_SEC) {
                offsetAppliedRef.current = true;
                const target = pickRandomPreviewOffset(total, "hls", previewSlotRef.current);
                if (target > 0) {
                  try {
                    video.currentTime = target;
                  } catch {
                    // Bo qua neu browser chua san sang seek.
                  }
                }
              }
            });
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              hlsManifestParsedRef.current = true;
              safePlay();
            });
          } catch {
            if (!cancelled && activeRef.current) {
              deactivateNow();
            }
          }
        })();
      }
    } else if (cleanWebmUrl) {
      while (video.firstChild) {
        video.removeChild(video.firstChild);
      }
      const webmSource = document.createElement("source");
      webmSource.src = cleanWebmUrl;
      webmSource.type = "video/webm";
      video.appendChild(webmSource);

      const primarySource = document.createElement("source");
      primarySource.src = classified.src;
      primarySource.type = classified.src.toLowerCase().includes(".webm")
        ? "video/webm"
        : "video/mp4";
      primarySource.addEventListener("error", () => {
        if (!cancelled && activeRef.current) {
          deactivateNow();
        }
      });
      video.appendChild(primarySource);
      video.load();
      if (activeRef.current) safePlay();
    } else {
      if (video.getAttribute("src") !== classified.src) {
        while (video.firstChild) {
          video.removeChild(video.firstChild);
        }
        video.src = classified.src;
      }
      if (activeRef.current) safePlay();
    }

    return () => {
      cancelled = true;
      cleanupMedia();
    };
  }, [shouldLoad, classified, cleanWebmUrl, deactivateNow]);

  // Kich hoat phat ngay khi active chuyen sang true (tai su dung media/HLS da warmup).
  useEffect(() => {
    if (!active || !classified || isPreviewEnvironmentBlocked()) return;
    const video = videoElRef.current;
    if (!video) return;

    video.muted = mutedRef.current;
    video.preload = "auto";

    if (
      classified.kind === "hls" &&
      video.canPlayType("application/vnd.apple.mpegurl") === "" &&
      !hlsManifestParsedRef.current
    ) {
      return;
    }

    let cancelled = false;
    void video.play().catch(() => {
      if (!cancelled && activeRef.current) {
        deactivateNow();
      }
    });
    return () => {
      cancelled = true;
    };
  }, [active, classified, deactivateNow]);

  // Dong bo trang thai mute & tam dung khi tab an cho <video>.
  useEffect(() => {
    if (!active || !classified) return;

    const video = videoElRef.current;
    if (!video) return;
    video.muted = muted;
    if (tabHidden) {
      if (!video.paused) video.pause();
    } else if (videoReady && video.paused) {
      void video.play().catch(() => undefined);
    }
  }, [active, classified, muted, tabHidden, videoReady]);

  const handleVideoLoadedMetadata = useCallback(() => {
    if (offsetAppliedRef.current || !classified) return;
    if (shouldStartAtZero(triggerSourceRef.current)) {
      offsetAppliedRef.current = true;
      return;
    }
    const video = videoElRef.current;
    if (!video || !Number.isFinite(video.duration)) return;
    const kind = classified.kind === "hls" ? "hls" : "mp4";
    const minDuration = kind === "hls" ? MIN_HLS_SEEK_DURATION_SEC : MIN_MP4_SEEK_DURATION_SEC;
    if (video.duration < minDuration) return;
    offsetAppliedRef.current = true;
    const target = pickRandomPreviewOffset(video.duration, kind, previewSlotRef.current);
    if (target > 0) {
      try {
        video.currentTime = target;
      } catch {
        // Bo qua neu browser chua san sang seek.
      }
    }
  }, [classified]);

  const handleTouchStart = useCallback(() => {
    if (autoPlayWhenMounted || !canPreview || !classified || isPreviewEnvironmentBlocked()) return;
    preconnectOrigin(classified.src);
    if (classified.kind === "hls") {
      void import("hls.js").catch(() => undefined);
    }
    setWarmedUp(true);
  }, [autoPlayWhenMounted, canPreview, classified]);

  const handleTouchCancel = useCallback(() => {
    if (!active) {
      setWarmedUp(false);
    }
  }, [active]);

  const handleVideoPlaying = useCallback(() => {
    setVideoReady(true);
    onPlayableChangeRef.current?.(true);
  }, []);

  const handleVideoTimeUpdate = useCallback(() => {
    if (!showProgressBar) return;
    const video = videoElRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) return;
    setProgressPct(Math.min(100, Math.max(0, (video.currentTime / video.duration) * 100)));
  }, [showProgressBar]);

  const handleVideoError = useCallback(() => {
    deactivateNow();
  }, [deactivateNow]);

  return (
    <div
      ref={containerRef}
      {...(autoPlayWhenMounted ? {} : handlers)}
      onTouchStart={autoPlayWhenMounted ? undefined : handleTouchStart}
      onTouchEnd={autoPlayWhenMounted ? undefined : handleTouchCancel}
      onTouchCancel={autoPlayWhenMounted ? undefined : handleTouchCancel}
      style={
        effectiveMobileMode === "longpress" || effectiveMobileMode === "glide"
          ? { WebkitTouchCallout: "none" }
          : undefined
      }
      className={`relative overflow-hidden ${isHolding ? "select-none" : ""} ${className}`}
    >
      {children}
      {canPreview && classified && (active || warmedUp) && (
        <>
          <video
            ref={videoElRef}
            aria-label={`Xem trước ${alt}`}
            poster={posterUrl ?? undefined}
            muted={muted}
            loop
            playsInline
            preload={active ? "auto" : "metadata"}
            disablePictureInPicture
            onLoadedMetadata={handleVideoLoadedMetadata}
            onPlaying={handleVideoPlaying}
            onTimeUpdate={handleVideoTimeUpdate}
            onError={handleVideoError}
            className={`pointer-events-none absolute inset-0 z-[2] transition-opacity duration-150 ease-out ${
              active && videoReady ? "motion-pop-in opacity-100" : "opacity-0"
            } ${videoClassName}`}
          />
          {showProgressBar && active && videoReady && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-0.5 bg-white/20"
            >
              <div
                className="h-full bg-sky-400 transition-[width] duration-150"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}
        </>
      )}
    </div>
  );
}
