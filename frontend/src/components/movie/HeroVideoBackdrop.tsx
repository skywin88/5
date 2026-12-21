"use client";

import "./hero-lucian.css";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";

import { Thumb } from "@/components/movie/Thumb";
import {
  needsDynamicBannerVideoResolution,
  resolveBannerVideo,
  resolveDynamicBannerVideo,
  resolveMobileVideoAspect,
  type BannerVideoSource,
  type MobileVideoAspect,
  type ResolvedMobileAspect,
} from "@/lib/banner-video";
import { buildFocalScaleStyle, buildFrameClipStyle } from "@/lib/hero-frame";
import type { FrameCropConfig } from "@/lib/studio-types";

const INITIAL_STALL_TIMEOUT_MS = 9000;
const IFRAME_SETTLE_DELAY_MS = 450;

export interface HeroVideoBackdropProps {
  videoUrl: string | null | undefined;
  posterUrl?: string | null;
  fallbackPosterUrl?: string | null;
  alt: string;
  priority?: boolean;
  focalX?: number;
  focalY?: number;
  mediaScale?: number;
  posterFocalX?: number;
  posterFocalY?: number;
  posterScale?: number;
  posterMediaScale?: number;
  crop?: FrameCropConfig | null;
  posterCrop?: FrameCropConfig | null;
  frameClipStyle?: CSSProperties;
  posterClipStyle?: CSSProperties;
  autoplay?: boolean;
  muted?: boolean;
  loop?: boolean;
  paused?: boolean;
  startDelayMs?: number;
  isMobile?: boolean;
  mobileAspect?: MobileVideoAspect;
  onForcedMute?: () => void;
  onVideoActiveChange?: (active: boolean) => void;
  onAspectResolved?: (aspect: ResolvedMobileAspect) => void;
  onVideoProgress?: (currentSec: number, durationSec: number) => void;
  onVideoEnded?: () => void;
  onVideoError?: () => void;
  mediaClassName?: string;
}

/**
 * Trinh phat nen Hero Banner thong nhat cho MP4/Upload, HLS (.m3u8), Bunny Embed va YouTube:
 * - Giu anh nen cho luc dang tai / khi loi; khi video san sang thi an hoan toan poster (ca PC & Mobile).
 * - Tren Mobile dieu chinh khung video theo ty le thuc te / cau hinh (9:16, 4:5, 16:9).
 */
export function HeroVideoBackdrop(props: HeroVideoBackdropProps) {
  const syncSource = useMemo(() => resolveBannerVideo(props.videoUrl), [props.videoUrl]);
  const needsDynamic = useMemo(
    () => needsDynamicBannerVideoResolution(syncSource),
    [syncSource],
  );
  const [dynamicEntry, setDynamicEntry] = useState<{
    rawUrl: string;
    source: BannerVideoSource | null;
  } | null>(null);

  useEffect(() => {
    const rawUrl = props.videoUrl?.trim() ?? "";
    if (!needsDynamic || !rawUrl) return;
    const controller = new AbortController();
    void resolveDynamicBannerVideo(rawUrl, controller.signal).then((resolved) => {
      if (!controller.signal.aborted) {
        setDynamicEntry({ rawUrl, source: resolved });
      }
    });
    return () => controller.abort();
  }, [needsDynamic, props.videoUrl]);

  const rawTrimmed = props.videoUrl?.trim() ?? "";
  const source = needsDynamic
    ? dynamicEntry?.rawUrl === rawTrimmed
      ? dynamicEntry.source
      : null
    : syncSource;
  const videoFocalX = props.focalX ?? 50;
  const videoFocalY = props.focalY ?? 50;
  const videoScale = props.mediaScale ?? 100;
  const posterFocalX = props.posterFocalX ?? videoFocalX;
  const posterFocalY = props.posterFocalY ?? videoFocalY;
  const posterScale = props.posterScale ?? props.posterMediaScale ?? videoScale;
  const posterObjectPos = `${posterFocalX}% ${posterFocalY}%`;

  const posterScaleStyle = useMemo(
    () => buildFocalScaleStyle(posterFocalX, posterFocalY, posterScale),
    [posterFocalX, posterFocalY, posterScale],
  );
  const resolvedPosterClipStyle = useMemo(
    () => props.posterClipStyle ?? buildFrameClipStyle(props.posterCrop ?? props.crop),
    [props.posterClipStyle, props.posterCrop, props.crop],
  );
  const isMobile = props.isMobile ?? false;
  const mobileAspect = props.mobileAspect ?? "auto";
  const resolvedVideoClipStyle = useMemo(
    () =>
      props.frameClipStyle ??
      buildFrameClipStyle(props.crop, {
        landscapeBottomFade: isMobile && mobileAspect === "16:9",
      }),
    [props.frameClipStyle, props.crop, isMobile, mobileAspect],
  );
  const startDelayMs = props.startDelayMs ?? 3000;
  const paused = props.paused ?? false;
  const [videoReady, setVideoReady] = useState(false);

  const reportActive = props.onVideoActiveChange;
  const handleStatusChange = useCallback(
    (active: boolean) => {
      setVideoReady(active);
      reportActive?.(active);
    },
    [reportActive],
  );

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div
        style={resolvedPosterClipStyle}
        className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-500 ${
          videoReady ? "opacity-0" : "opacity-100"
        }`}
      >
        <Thumb
          src={props.posterUrl ?? null}
          fallbackSrc={props.fallbackPosterUrl}
          alt={props.alt}
          priority={props.priority}
          sizes="100vw"
          objectPositionCss={posterObjectPos}
          style={posterScaleStyle}
          className={props.mediaClassName ?? "hero-lu-media pointer-events-none object-cover"}
        />
      </div>
      {source && (
        <DelayedVideoLayer
          key={`${source.kind}:${source.embedUrl}:${startDelayMs}`}
          source={source}
          posterUrl={props.posterUrl ?? props.fallbackPosterUrl ?? undefined}
          title={props.alt}
          focalX={videoFocalX}
          focalY={videoFocalY}
          mediaScale={videoScale}
          frameClipStyle={resolvedVideoClipStyle}
          crop={props.crop}
          autoplay={props.autoplay ?? true}
          muted={props.muted ?? true}
          loop={props.loop ?? true}
          paused={paused}
          startDelayMs={startDelayMs}
          isMobile={isMobile}
          mobileAspect={mobileAspect}
          onForcedMute={props.onForcedMute}
          onActiveChange={handleStatusChange}
          onAspectResolved={props.onAspectResolved}
          onVideoProgress={props.onVideoProgress}
          onVideoEnded={props.onVideoEnded}
          onVideoError={props.onVideoError}
        />
      )}
    </div>
  );
}

/**
 * Cho du startDelayMs (mac dinh 3000ms) sau khi slide kich hoat moi mount va phat video/embed
 * tu t=0, tam dung bo dem khi paused=true.
 */
function DelayedVideoLayer({
  source,
  posterUrl,
  title,
  focalX,
  focalY,
  mediaScale,
  frameClipStyle,
  crop,
  autoplay,
  muted,
  loop,
  paused,
  startDelayMs,
  isMobile,
  mobileAspect,
  onForcedMute,
  onActiveChange,
  onAspectResolved,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: {
  source: BannerVideoSource;
  posterUrl?: string;
  title: string;
  focalX: number;
  focalY: number;
  mediaScale: number;
  frameClipStyle?: CSSProperties;
  crop?: FrameCropConfig | null;
  autoplay: boolean;
  muted: boolean;
  loop: boolean;
  paused: boolean;
  startDelayMs: number;
  isMobile: boolean;
  mobileAspect: MobileVideoAspect;
  onForcedMute?: () => void;
  onActiveChange: (active: boolean) => void;
  onAspectResolved?: (aspect: ResolvedMobileAspect) => void;
  onVideoProgress?: (currentSec: number, durationSec: number) => void;
  onVideoEnded?: () => void;
  onVideoError?: () => void;
}) {
  const safeDelay = Math.max(0, startDelayMs);
  const [delayElapsed, setDelayElapsed] = useState(safeDelay <= 0);
  const remainingRef = useRef(safeDelay);
  const startedAtRef = useRef<number | null>(null);

  useEffect(() => {
    if (delayElapsed || paused) return;
    startedAtRef.current = performance.now();
    const timer = window.setTimeout(() => {
      startedAtRef.current = null;
      remainingRef.current = 0;
      setDelayElapsed(true);
    }, Math.max(0, remainingRef.current));

    return () => {
      window.clearTimeout(timer);
      if (startedAtRef.current !== null) {
        remainingRef.current = Math.max(
          0,
          remainingRef.current - (performance.now() - startedAtRef.current),
        );
        startedAtRef.current = null;
      }
    };
  }, [delayElapsed, paused]);

  if (!delayElapsed) return null;

  return (
    <KeyedVideoLayer
      source={source}
      posterUrl={posterUrl}
      title={title}
      focalX={focalX}
      focalY={focalY}
      mediaScale={mediaScale}
      frameClipStyle={frameClipStyle}
      crop={crop}
      autoplay={autoplay}
      muted={muted}
      loop={loop}
      paused={paused}
      isMobile={isMobile}
      mobileAspect={mobileAspect}
      onForcedMute={onForcedMute}
      onActiveChange={onActiveChange}
      onAspectResolved={onAspectResolved}
      onVideoProgress={onVideoProgress}
      onVideoEnded={onVideoEnded}
      onVideoError={onVideoError}
    />
  );
}

function KeyedVideoLayer({
  source,
  posterUrl,
  title,
  focalX,
  focalY,
  mediaScale,
  frameClipStyle,
  crop,
  autoplay,
  muted,
  loop,
  paused,
  isMobile,
  mobileAspect,
  onForcedMute,
  onActiveChange,
  onAspectResolved,
  onVideoProgress,
  onVideoEnded,
  onVideoError,
}: {
  source: BannerVideoSource;
  posterUrl?: string;
  title: string;
  focalX: number;
  focalY: number;
  mediaScale: number;
  frameClipStyle?: CSSProperties;
  crop?: FrameCropConfig | null;
  autoplay: boolean;
  muted: boolean;
  loop: boolean;
  paused: boolean;
  isMobile: boolean;
  mobileAspect: MobileVideoAspect;
  onForcedMute?: () => void;
  onActiveChange: (active: boolean) => void;
  onAspectResolved?: (aspect: ResolvedMobileAspect) => void;
  onVideoProgress?: (currentSec: number, durationSec: number) => void;
  onVideoEnded?: () => void;
  onVideoError?: () => void;
}) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [detectedSize, setDetectedSize] = useState<{ width: number; height: number } | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const retryCountRef = useRef(0);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const settleTimerRef = useRef<number | null>(null);

  const effectiveAspect = useMemo(
    () =>
      isMobile
        ? resolveMobileVideoAspect({
            configured: mobileAspect,
            source,
            detected: detectedSize,
          })
        : "fill",
    [isMobile, mobileAspect, source, detectedSize],
  );
  const isLandscapeMobile = isMobile && effectiveAspect === "16:9";

  useEffect(() => {
    onAspectResolved?.(effectiveAspect);
  }, [effectiveAspect, onAspectResolved]);

  useEffect(() => {
    onActiveChange(status === "ready" && !paused);
    return () => {
      onActiveChange(false);
    };
  }, [status, paused, onActiveChange]);

  useEffect(() => {
    if (status === "error") {
      onVideoError?.();
    }
  }, [status, onVideoError]);

  // Timeout du phong: qua 9s chua phat duoc frame nao thi fallback ve anh nen.
  useEffect(() => {
    if (status !== "loading") return;
    const timer = window.setTimeout(() => {
      setStatus((prev) => (prev === "loading" ? "error" : prev));
    }, INITIAL_STALL_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [status]);

  useEffect(() => {
    return () => {
      if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
    };
  }, []);

  const attemptVideoPlay = useCallback(() => {
    if (source.kind !== "mp4" && source.kind !== "hls") return;
    const video = videoRef.current;
    if (!video || !autoplay || paused) return;
    video.muted = muted;
    void video.play().catch(() => {
      // Trinh duyet chan autoplay co tieng -> ep tat tieng roi phat lai ngay va dong bo UI.
      if (!video.muted) {
        video.muted = true;
        onForcedMute?.();
        void video.play().catch(() => {});
      }
    });
  }, [source.kind, autoplay, paused, muted, onForcedMute]);

  // Gan source (mp4 truc tiep hoac hls.js uu tien truoc native Safari) va don sach ket noi khi roi trang/doi slide.
  useEffect(() => {
    if (source.kind !== "mp4" && source.kind !== "hls") return;
    const video = videoRef.current;
    if (!video) return;

    video.defaultMuted = true;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");

    if (source.kind === "mp4") {
      if (video.getAttribute("src") !== source.src) {
        video.src = source.src;
      }
      return () => {
        video.pause();
        video.removeAttribute("src");
        video.load();
      };
    }

    let cancelled = false;
    let hlsInstance: { destroy: () => void } | null = null;

    void import("hls.js")
      .then(({ default: Hls }) => {
        if (cancelled || !videoRef.current) return;
        const target = videoRef.current;
        if (Hls.isSupported()) {
          const hls = new Hls({ enableWorker: true });
          hlsInstance = hls;
          hls.loadSource(source.src);
          hls.attachMedia(target);
          hls.on(Hls.Events.ERROR, (_evt, data) => {
            if (!data.fatal) return;
            const statusCode = data.response?.code ?? 0;
            // 404/410 la link chet han -> dung ngay, khong retry lang phi.
            if (statusCode === 404 || statusCode === 410) {
              setStatus("error");
              return;
            }
            // Cho phep thu khoi phuc 1 lan neu loi mang/CORS hoac giai ma tam thoi.
            if (retryCountRef.current < 1) {
              retryCountRef.current += 1;
              if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
                return;
              }
              if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
                hls.startLoad();
                return;
              }
            }
            setStatus("error");
          });
          return;
        }
        // Chi dung HLS native tren iOS/Safari khi hls.js khong duoc ho tro.
        if (target.canPlayType("application/vnd.apple.mpegurl") !== "") {
          if (target.getAttribute("src") !== source.src) {
            target.src = source.src;
          }
          return;
        }
        setStatus("error");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });

    return () => {
      cancelled = true;
      hlsInstance?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [source.kind, source.src, retryNonce]);

  // Watchdog tien do: tranh video bi ket o trang thai ready/waiting ma khong tang currentTime khi quay lai trang.
  useEffect(() => {
    if ((source.kind !== "mp4" && source.kind !== "hls") || !autoplay || paused || status === "error") {
      return;
    }
    const video = videoRef.current;
    if (!video) return;

    let lastTime = video.currentTime;
    let stalledTicks = 0;
    const timer = window.setInterval(() => {
      if (!videoRef.current || paused) return;
      const nowTime = videoRef.current.currentTime;
      if (nowTime > lastTime + 0.05) {
        lastTime = nowTime;
        stalledTicks = 0;
        return;
      }
      stalledTicks += 1;
      if (stalledTicks === 2 && videoRef.current.paused) {
        attemptVideoPlay();
      } else if (stalledTicks >= 5) {
        setStatus("error");
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [source.kind, autoplay, paused, status, attemptVideoPlay]);

  // Dieu khien phat / tam dung / bat-tat tieng cho ca <video> va iframe YouTube/Bunny.
  useEffect(() => {
    if (source.kind === "mp4" || source.kind === "hls") {
      const video = videoRef.current;
      if (!video) return;
      video.muted = muted;
      if (!autoplay || paused) {
        if (!video.paused) video.pause();
      } else {
        attemptVideoPlay();
      }
      return;
    }

    const win = iframeRef.current?.contentWindow;
    if (!win || status !== "ready") return;
    if (source.kind === "youtube") {
      win.postMessage(
        JSON.stringify({ event: "command", func: muted ? "mute" : "unMute", args: [] }),
        "https://www.youtube.com",
      );
      win.postMessage(
        JSON.stringify({
          event: "command",
          func: autoplay && !paused ? "playVideo" : "pauseVideo",
          args: [],
        }),
        "https://www.youtube.com",
      );
    } else if (source.kind === "bunny_embed") {
      win.postMessage(
        JSON.stringify({ method: muted ? "mute" : "unmute" }),
        "https://iframe.mediadelivery.net",
      );
      win.postMessage(
        JSON.stringify({ method: autoplay && !paused ? "play" : "pause" }),
        "https://iframe.mediadelivery.net",
      );
    } else if (source.kind === "vimeo") {
      win.postMessage(
        JSON.stringify({ method: "setVolume", value: muted ? 0 : 1 }),
        "https://player.vimeo.com",
      );
      win.postMessage(
        JSON.stringify({ method: autoplay && !paused ? "play" : "pause" }),
        "https://player.vimeo.com",
      );
    } else if (source.kind === "cloudflare_stream") {
      let targetOrigin = "https://iframe.videodelivery.net";
      try {
        targetOrigin = new URL(source.embedUrl).origin;
      } catch {
        // Giu origin mac dinh neu URL loi.
      }
      win.postMessage(
        { __privateUnstableMessageType: "setProperty", property: "muted", value: muted },
        targetOrigin,
      );
      win.postMessage(
        autoplay && !paused
          ? { __privateUnstableMessageType: "playCommand", promiseId: 1 }
          : { __privateUnstableMessageType: "pauseCommand" },
        targetOrigin,
      );
    }
  }, [source.kind, source.embedUrl, muted, autoplay, paused, status, onForcedMute, attemptVideoPlay]);

  if (status === "error") return null;

  const scaleFactor =
    typeof mediaScale === "number" && Number.isFinite(mediaScale) && mediaScale !== 100
      ? Math.min(2.2, Math.max(0.4, mediaScale / 100))
      : 1;
  const stageStyle: CSSProperties | undefined = isLandscapeMobile
    ? buildFrameClipStyle(crop, { landscapeBottomFade: true })
    : frameClipStyle;
  const scaledIframeStyle = buildFocalScaleStyle(focalX, focalY, mediaScale);
  const { transform: _unusedTransform, transformOrigin: _unusedOrigin, ...scaledMaskStyle } =
    scaledIframeStyle ?? {};
  void _unusedTransform;
  void _unusedOrigin;

  if (source.kind !== "mp4" && source.kind !== "hls") {
    const stageClass = isLandscapeMobile
      ? "hero-lu-video-stage pointer-events-none absolute inset-x-0 top-0 aspect-video w-full overflow-hidden"
      : "hero-lu-video-stage pointer-events-none absolute inset-0 overflow-hidden [container-type:size]";
    const iframeStyle: CSSProperties | undefined = isLandscapeMobile
      ? scaledIframeStyle
      : {
          width: "max(100%, 177.78cqh)",
          height: "max(100%, 56.25cqw)",
          left: `${focalX}%`,
          top: `${focalY}%`,
          transformOrigin: `${focalX}% ${focalY}%`,
          transform:
            scaleFactor !== 1
              ? `translate(-${focalX}%, -${focalY}%) scale(${scaleFactor})`
              : `translate(-${focalX}%, -${focalY}%)`,
          ...scaledMaskStyle,
        };

    return (
      <div style={stageStyle} className={stageClass}>
        <iframe
          ref={iframeRef}
          src={source.embedUrl}
          title={title}
          allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
          referrerPolicy="strict-origin-when-cross-origin"
          tabIndex={-1}
          onLoad={() => {
            if (settleTimerRef.current !== null) window.clearTimeout(settleTimerRef.current);
            settleTimerRef.current = window.setTimeout(() => setStatus("ready"), IFRAME_SETTLE_DELAY_MS);
          }}
          onError={() => setStatus("error")}
          style={iframeStyle}
          className={`hero-lu-video-media pointer-events-none absolute border-0 transition-opacity duration-700 ${
            isLandscapeMobile ? "inset-0 size-full" : ""
          } ${status === "ready" ? "opacity-100" : "opacity-0"}`}
        />
      </div>
    );
  }

  const videoScaleStyle = buildFocalScaleStyle(focalX, focalY, mediaScale);
  const videoStyle: CSSProperties = {
    objectPosition: `${focalX}% ${focalY}%`,
    ...(videoScaleStyle ?? {}),
  };

  return (
    <div
      style={stageStyle}
      className={
        isLandscapeMobile
          ? "hero-lu-video-stage pointer-events-none absolute inset-x-0 top-0 aspect-video w-full overflow-hidden"
          : "hero-lu-video-stage pointer-events-none absolute inset-0 overflow-hidden"
      }
    >
      <video
        ref={videoRef}
        poster={posterUrl}
        autoPlay={autoplay}
        muted={muted}
        loop={loop}
        playsInline
        disablePictureInPicture
        disableRemotePlayback
        preload="auto"
        onLoadedMetadata={(event) => {
          const el = event.currentTarget;
          if (el.videoWidth > 0 && el.videoHeight > 0) {
            setDetectedSize({ width: el.videoWidth, height: el.videoHeight });
          }
          if (Number.isFinite(el.duration) && el.duration > 0) {
            onVideoProgress?.(el.currentTime, el.duration);
          }
        }}
        onDurationChange={(event) => {
          const el = event.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            onVideoProgress?.(el.currentTime, el.duration);
          }
        }}
        onTimeUpdate={(event) => {
          const el = event.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) {
            onVideoProgress?.(el.currentTime, el.duration);
          }
        }}
        onEnded={() => {
          onVideoEnded?.();
        }}
        onCanPlay={() => {
          setStatus("ready");
          attemptVideoPlay();
        }}
        onPlaying={() => setStatus("ready")}
        onError={(event) => {
          const mediaErr = event.currentTarget.error;
          if (
            mediaErr &&
            mediaErr.code === mediaErr.MEDIA_ERR_NETWORK &&
            retryCountRef.current < 1
          ) {
            retryCountRef.current += 1;
            setRetryNonce((n) => n + 1);
            return;
          }
          setStatus("error");
        }}
        style={videoStyle}
        className={`hero-lu-video-media pointer-events-none absolute inset-0 block size-full object-cover transition-opacity duration-700 ${
          status === "ready" ? "opacity-100" : "opacity-0"
        }`}
      />
    </div>
  );
}
