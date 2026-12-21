"use client";

import { Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SandSkipButton } from "@/components/ads/SandSkipButton";
import {
  needsDynamicBannerVideoResolution,
  resolveBannerVideo,
  resolveDynamicBannerVideo,
  type BannerVideoSource,
} from "@/lib/banner-video";

const INTRO_STALL_TIMEOUT_MS = 8000;

function withIntroEmbedAudio(source: BannerVideoSource, unmuted: boolean): BannerVideoSource {
  if (!unmuted || source.kind === "mp4" || source.kind === "hls") {
    return source;
  }
  try {
    const parsed = new URL(source.embedUrl);
    if (source.kind === "youtube") {
      parsed.searchParams.set("mute", "0");
    } else if (source.kind === "bunny_embed" || source.kind === "cloudflare_stream") {
      parsed.searchParams.set("muted", "false");
    } else if (source.kind === "vimeo") {
      parsed.searchParams.set("muted", "0");
      parsed.searchParams.delete("background");
    } else if (source.kind === "dailymotion") {
      parsed.searchParams.set("mute", "0");
    } else if (source.kind === "embed_iframe") {
      if (parsed.searchParams.has("muted")) parsed.searchParams.set("muted", "0");
      if (parsed.searchParams.has("mute")) parsed.searchParams.set("mute", "0");
    }
    return { ...source, embedUrl: parsed.href };
  } catch {
    return source;
  }
}

export interface WebIntroOverlayProps {
  videoUrl: string;
  mobileVideoUrl?: string;
  skipAfterSec?: number;
  isMobile?: boolean;
  defaultMuted?: boolean;
  title?: string;
  onDone: () => void;
}

/**
 * Lop phu Intro cong chao (/) truoc khi truy cap trang phim (/phimhay):
 * - Ho tro MP4/WebM (/api/media/...), R2 / Custom Domain / API (.m3u8, .mp4) va Embed (YouTube, Bunny, Vimeo, Drive, iframe:/embed:).
 * - Bat tieng mac dinh ngay khi nguoi dung bam nut Xem phim, nut Bo qua hat cat SandSkipButton + fallback 8s neu ket mang.
 */
export function WebIntroOverlay({
  videoUrl,
  mobileVideoUrl,
  skipAfterSec = 5,
  isMobile = false,
  defaultMuted = false,
  title = "Intro",
  onDone,
}: WebIntroOverlayProps) {
  const targetRawUrl = useMemo(() => {
    if (isMobile && mobileVideoUrl?.trim()) return mobileVideoUrl.trim();
    return videoUrl.trim();
  }, [isMobile, mobileVideoUrl, videoUrl]);

  const syncSource = useMemo<BannerVideoSource | null>(
    () => (targetRawUrl ? resolveBannerVideo(targetRawUrl) : null),
    [targetRawUrl],
  );
  const needsDynamic = useMemo(() => needsDynamicBannerVideoResolution(syncSource), [syncSource]);
  const [dynamicEntry, setDynamicEntry] = useState<{
    rawUrl: string;
    source: BannerVideoSource | null;
  } | null>(null);

  useEffect(() => {
    if (!needsDynamic || !targetRawUrl) return;
    const controller = new AbortController();
    void resolveDynamicBannerVideo(targetRawUrl, controller.signal).then((resolved) => {
      if (!controller.signal.aborted) {
        setDynamicEntry({ rawUrl: targetRawUrl, source: resolved });
      }
    });
    return () => controller.abort();
  }, [needsDynamic, targetRawUrl]);

  const resolvingDynamic = needsDynamic && dynamicEntry?.rawUrl !== targetRawUrl;
  const resolvedSource = needsDynamic
    ? dynamicEntry?.rawUrl === targetRawUrl
      ? dynamicEntry.source
      : null
    : syncSource;
  const [initialMuted] = useState(defaultMuted);
  const source = useMemo(
    () => (resolvedSource ? withIntroEmbedAudio(resolvedSource, !initialMuted) : null),
    [initialMuted, resolvedSource],
  );

  const safeSkipTotal = Math.max(0, Math.min(30, Math.round(skipAfterSec)));
  const [muted, setMuted] = useState(defaultMuted);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [ready, setReady] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const doneRef = useRef(false);
  const readyRef = useRef(false);
  const mutedRef = useRef(muted);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  const finishIntro = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [onDone]);

  useEffect(() => {
    if (resolvingDynamic) return;
    if (!source) {
      finishIntro();
    }
  }, [finishIntro, resolvingDynamic, source]);

  // Timeout 8s neu luong video / embed bi treo khong tai duoc frame.
  useEffect(() => {
    if (!source) return;
    readyRef.current = ready;
    if (ready) return;

    const timer = window.setTimeout(() => {
      if (!readyRef.current) {
        finishIntro();
      }
    }, INTRO_STALL_TIMEOUT_MS);

    return () => window.clearTimeout(timer);
  }, [finishIntro, ready, source]);

  // Dem giay cho ca embed iframe lan <video> de nut Bo qua luon mo dung han ke ca khi video tam dung hoac treo.
  useEffect(() => {
    if (!source) return;

    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);

    return () => window.clearInterval(timer);
  }, [source]);

  // Gan nguon MP4 hoac HLS.js cho the <video> (khong phu thuoc muted de tranh reload lai video tu 0s khi bat/tat tieng).
  useEffect(() => {
    if (!source || (source.kind !== "mp4" && source.kind !== "hls")) return;
    const video = videoRef.current;
    if (!video) return;

    video.defaultMuted = initialMuted;
    video.muted = mutedRef.current;
    video.volume = 1;
    video.setAttribute("playsinline", "");
    video.setAttribute("webkit-playsinline", "");

    const tryPlay = () => {
      void video.play().catch(() => {
        if (!video.muted) {
          video.muted = true;
          mutedRef.current = true;
          setMuted(true);
          void video.play().catch(() => {});
        }
      });
    };

    if (source.kind === "mp4") {
      video.src = source.src;
      tryPlay();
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
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            tryPlay();
          });
          hls.on(Hls.Events.ERROR, (_evt, data) => {
            if (data.fatal) {
              finishIntro();
            }
          });
          return;
        }
        // Chi dung HLS native tren iOS/Safari khi hls.js khong duoc ho tro.
        if (target.canPlayType("application/vnd.apple.mpegurl") !== "") {
          target.src = source.src;
          tryPlay();
          return;
        }
        finishIntro();
      })
      .catch(() => {
        if (!cancelled) finishIntro();
      });

    return () => {
      cancelled = true;
      hlsInstance?.destroy();
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [finishIntro, initialMuted, source]);

  // Dong bo tat/bat tieng cho ca <video> va cac iframe pho bien (YouTube, Bunny, Vimeo).
  useEffect(() => {
    if (!source) return;
    if (source.kind === "mp4" || source.kind === "hls") {
      if (videoRef.current) {
        videoRef.current.muted = muted;
      }
      return;
    }

    const win = iframeRef.current?.contentWindow;
    if (!win || !ready) return;
    if (source.kind === "youtube") {
      win.postMessage(
        JSON.stringify({ event: "command", func: muted ? "mute" : "unMute", args: [] }),
        "https://www.youtube.com",
      );
    } else if (source.kind === "bunny_embed") {
      win.postMessage(
        JSON.stringify({ method: muted ? "mute" : "unmute" }),
        "https://iframe.mediadelivery.net",
      );
    } else if (source.kind === "vimeo") {
      win.postMessage(
        JSON.stringify({ method: "setVolume", value: muted ? 0 : 1 }),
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
    }
  }, [muted, ready, source]);

  if (!resolvingDynamic && !source) return null;

  const isDirectVideo = source ? source.kind === "mp4" || source.kind === "hls" : false;
  const countdownRemaining = Math.max(0, safeSkipTotal - elapsedSec);

  return (
    <div
      data-no-popunder="true"
      className="absolute inset-0 z-50 flex flex-col justify-between overflow-hidden bg-black"
    >
      {source &&
        (isDirectVideo ? (
          <video
            key={source.src}
            ref={videoRef}
            autoPlay
            muted={muted}
            playsInline
            preload="auto"
            onCanPlay={() => setReady(true)}
            onPlaying={() => setReady(true)}
            onTimeUpdate={(event) => {
              const cur = Math.floor(event.currentTarget.currentTime || 0);
              if (cur > 0) setReady(true);
              setElapsedSec((prev) => (cur > prev ? cur : prev));
            }}
            onEnded={finishIntro}
            onError={finishIntro}
            className="absolute inset-0 size-full object-contain"
          />
        ) : (
          <iframe
            ref={iframeRef}
            src={source.embedUrl}
            title={title}
            allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
            referrerPolicy="strict-origin-when-cross-origin"
            onLoad={() => setReady(true)}
            onError={finishIntro}
            className="absolute inset-0 size-full border-0"
          />
        ))}

      {!ready && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/60">
          <span className="size-8 animate-spin rounded-full border-2 border-sky-400/25 border-t-sky-400" />
        </div>
      )}

      {/* HUD goc tren: nhan Intro ben trai, nut Am thanh + nut cat Bo qua ben phai */}
      <div className="pointer-events-none relative z-10 flex items-center justify-between gap-2 p-3 sm:p-4">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/35 bg-black/70 px-3 py-1 text-[11px] font-semibold text-sky-300 backdrop-blur-md">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-sky-400" />
          <span>{title}</span>
        </span>

        <div className="pointer-events-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => setMuted((prev) => !prev)}
            aria-label={muted ? "Bật âm thanh Intro" : "Tắt âm thanh Intro"}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:border-sky-400/50 hover:bg-black/90 sm:min-h-[38px]"
          >
            {muted ? (
              <VolumeX className="size-3.5 text-white/80" aria-hidden="true" />
            ) : (
              <Volume2 className="size-3.5 text-sky-400" aria-hidden="true" />
            )}
            <span className="hidden sm:inline">{muted ? "Bật tiếng" : "Tắt tiếng"}</span>
          </button>

          <SandSkipButton
            countdownSec={countdownRemaining}
            totalSec={Math.max(1, safeSkipTotal)}
            label="Bỏ qua"
            onSkip={finishIntro}
          />
        </div>
      </div>
    </div>
  );
}
