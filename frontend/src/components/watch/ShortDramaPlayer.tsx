"use client";

import type Hls from "hls.js";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Crown,
  Heart,
  ListVideo,
  Lock,
  MessageCircle,
  Pause,
  Play,
  RotateCcw,
  Share2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";

import { ShortDramaAdLayer } from "@/components/ads/ShortDramaAdOverlays";
import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { MovieComments } from "@/components/watch/MovieComments";
import { DEFAULT_PLAYER_CONFIG } from "@/lib/ad-runtime";
import { useHydrated, useLocalStorage } from "@/lib/browser-store";
import { useFavorites } from "@/lib/library";
import type { Episode, MovieDetail } from "@/lib/types";
import { useVerticalReelDrag } from "@/lib/use-vertical-reel-drag";

export interface ShortDramaPlayerProps {
  movie: MovieDetail;
  displayTitle: string;
  episodes: Episode[];
  episodeIndex: number;
  src: string | null;
  sourceKind: "hls" | "file";
  poster: string | null;
  backHref: string;
  startAt: number;
  onProgress: (seconds: number, duration: number) => void;
  onFlushProgress?: (seconds?: number, duration?: number) => void;
  onSelectEpisode: (index: number) => void;
  onPrevious?: () => void;
  onNext?: () => void;
}

interface HeartBurstItem {
  id: number;
  x: number;
  y: number;
}

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2] as const;
const WHEEL_THRESHOLD = 55;
const WHEEL_COOLDOWN_MS = 450;
const WHEEL_IDLE_RESET_MS = 240;
const DOUBLE_TAP_MS = 220;
const VOLUME_STORAGE_KEY = "rapphim.short.volume";

const DARK_DRAWER_VARS = {
  "--canvas": "#0b0d14",
  "--surface": "rgba(20, 22, 32, 0.95)",
  "--surface-hover": "rgba(35, 39, 56, 0.95)",
  "--surface-strong": "rgba(38, 42, 60, 1)",
  "--border": "rgba(255, 255, 255, 0.12)",
  "--fg": "#f8fafc",
  "--muted": "#94a3b8",
  "--chip": "rgba(255, 255, 255, 0.08)",
  "--chip-hover": "rgba(255, 255, 255, 0.16)",
  "--brand": "#8b5cf6",
} as CSSProperties;

function playsHlsNatively(video: HTMLVideoElement): boolean {
  return video.canPlayType("application/vnd.apple.mpegurl") !== "";
}

function formatShortTime(rawSeconds: number): string {
  if (!Number.isFinite(rawSeconds) || rawSeconds <= 0) return "0:00";
  const total = Math.floor(rawSeconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const padSecs = String(secs).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, "0")}:${padSecs}`;
  }
  return `${mins}:${padSecs}`;
}

function HeartBurst({ x, y }: { x: number; y: number }) {
  const elRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el || typeof el.animate !== "function") return;
    const anim = el.animate(
      [
        { transform: "translate(-50%, -50%) scale(0.45) rotate(-8deg)", opacity: 0.95 },
        { transform: "translate(-50%, -75%) scale(1.25) rotate(6deg)", opacity: 1, offset: 0.35 },
        { transform: "translate(-50%, -140%) scale(1.55) rotate(-4deg)", opacity: 0 },
      ],
      { duration: 720, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
    );
    return () => anim.cancel();
  }, []);

  return (
    <div
      ref={elRef}
      aria-hidden="true"
      style={{ left: x, top: y }}
      className="pointer-events-none absolute z-30"
    >
      <Heart className="size-16 fill-red-500 text-red-500 drop-shadow-[0_4px_16px_rgba(239,68,68,0.55)]" />
    </div>
  );
}

/**
 * Trinh phat 9:16 kieu TikTok/Douyin danh rieng cho Phim Ngan:
 * - Desktop: can giua khung 9:16 tren nen den + poster mo, nut Chuyen tap o ria phai.
 * - Mobile: full man hinh 100dvh, vuot doc len/xuong de doi tap.
 * - Nap HLS qua dynamic hls.js (+ fallback Safari iOS) va direct MP4.
 */
export function ShortDramaPlayer({
  movie,
  displayTitle,
  episodes,
  episodeIndex,
  src,
  sourceKind,
  poster,
  backHref,
  startAt,
  onProgress,
  onFlushProgress,
  onSelectEpisode,
  onPrevious,
  onNext,
}: ShortDramaPlayerProps) {
  const pathname = usePathname() || "/phim-ngan";
  const hydrated = useHydrated();
  const runtime = useOptionalSiteRuntime();
  const playerConfig = runtime?.playerConfig ?? DEFAULT_PLAYER_CONFIG;
  const { loaded: viewerLoaded, mode: viewerMode, vipActive } = useViewerSession();
  const { isSaved, toggle: toggleFavorite } = useFavorites();

  const isGuest = viewerLoaded && viewerMode !== "user";
  const currentEpisode = episodes[episodeIndex];
  const isVipLocked = currentEpisode?.vipLocked === true;
  const unlockedEpisodeCount = useMemo(
    () => episodes.filter((ep) => ep.vipLocked !== true).length,
    [episodes],
  );
  const firstUnlockedIndex = useMemo(
    () => episodes.findIndex((ep) => ep.vipLocked !== true),
    [episodes],
  );
  const freeBadgeLabel = useMemo(() => {
    if (unlockedEpisodeCount <= 0 || unlockedEpisodeCount >= episodes.length) return "";
    return unlockedEpisodeCount === 1
      ? "Tập 1 miễn phí"
      : `Miễn phí ${unlockedEpisodeCount} tập đầu`;
  }, [episodes.length, unlockedEpisodeCount]);
  const liked = hydrated && isSaved(movie.slug, movie.provider);

  const frameRef = useRef<HTMLDivElement>(null);
  const videoStageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const scrubberRef = useRef<HTMLDivElement>(null);
  const prevEpisodeIndexRef = useRef(episodeIndex);

  const startAtRef = useRef(startAt);
  const appliedStartRef = useRef(false);
  const userSeekedRef = useRef(false);
  const onProgressRef = useRef(onProgress);
  const onFlushRef = useRef(onFlushProgress);
  const onNextRef = useRef(onNext);
  const onPreviousRef = useRef(onPrevious);
  const likedRef = useRef(liked);
  const movieRef = useRef(movie);
  const isVipLockedRef = useRef(isVipLocked);
  const adBlockingRef = useRef(false);
  const intendedPlayRef = useRef(true);

  const tapTimerRef = useRef<number | null>(null);
  const lastTapAtRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const centerFlashTimerRef = useRef<number | null>(null);
  const heartBurstTimersRef = useRef<Set<number>>(new Set());
  const scrubRafRef = useRef<number | null>(null);
  const pendingScrubClientXRef = useRef<number | null>(null);
  const burstIdRef = useRef(0);
  const drawerSwipeYRef = useRef<number | null>(null);
  const wheelAccumRef = useRef(0);
  const wheelLastAtRef = useRef(0);
  const wheelCooldownUntilRef = useRef(0);
  const scrubActiveRef = useRef(false);

  const [storedVolume, setStoredVolume] = useLocalStorage<number>(
    VOLUME_STORAGE_KEY,
    0.9,
    (raw) => (typeof raw === "number" && Number.isFinite(raw) && raw >= 0 && raw <= 1 ? raw : null),
  );
  const initialVolumeRef = useRef(storedVolume);
  const userAdjustedVolumeRef = useRef(false);
  const userRateRef = useRef<number | null>(null);
  const autoNextRef = useRef(playerConfig.autoNextEpisode);
  const seekStepSec = playerConfig.defaultSeekStepSec > 0 ? playerConfig.defaultSeekStepSec : 5;

  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(true);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const srcRef = useRef(src ?? "");
  const [playbackMetrics, setPlaybackMetrics] = useState({ src: "", time: 0, dur: 0, buf: 0 });
  const currentTime = src && playbackMetrics.src === src ? playbackMetrics.time : 0;
  const duration = src && playbackMetrics.src === src ? playbackMetrics.dur : 0;
  const buffered = src && playbackMetrics.src === src ? playbackMetrics.buf : 0;
  const [volume, setVolume] = useState(storedVolume);
  const [muted, setMuted] = useState(false);
  const [autoMutedPrompt, setAutoMutedPrompt] = useState(false);
  const [rate, setRate] = useState<number>(
    playerConfig.defaultPlaybackRate > 0 ? playerConfig.defaultPlaybackRate : 1,
  );
  const rateRef = useRef(rate);

  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [hoverTime, setHoverTime] = useState<{ sec: number; pct: number } | null>(null);
  const [activeDrawer, setActiveDrawer] = useState<null | "comments" | "episodes">(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const [centerFlash, setCenterFlash] = useState<"play" | "pause" | null>(null);
  const [heartBursts, setHeartBursts] = useState<HeartBurstItem[]>([]);
  const [failedPoster, setFailedPoster] = useState<string | null>(null);
  const [episodeSwitchCount, setEpisodeSwitchCount] = useState(0);
  const [adBlocking, setAdBlocking] = useState(false);

  const hasPrev = Boolean(onPrevious && episodeIndex > 0);
  const hasNext = Boolean(onNext && episodeIndex < episodes.length - 1);
  const validPoster = poster && failedPoster !== poster ? poster : null;

  useEffect(() => {
    srcRef.current = src ?? "";
  }, [src]);
  useEffect(() => {
    startAtRef.current = startAt;
  }, [startAt]);
  useEffect(() => {
    onProgressRef.current = onProgress;
  }, [onProgress]);
  useEffect(() => {
    onFlushRef.current = onFlushProgress;
  }, [onFlushProgress]);
  useEffect(() => {
    onNextRef.current = onNext;
  }, [onNext]);
  useEffect(() => {
    onPreviousRef.current = onPrevious;
  }, [onPrevious]);
  useEffect(() => {
    likedRef.current = liked;
  }, [liked]);
  useEffect(() => {
    movieRef.current = movie;
  }, [movie]);
  useEffect(() => {
    isVipLockedRef.current = isVipLocked;
  }, [isVipLocked]);
  useEffect(() => {
    rateRef.current = rate;
  }, [rate]);
  useEffect(() => {
    autoNextRef.current = playerConfig.autoNextEpisode;
  }, [playerConfig.autoNextEpisode]);

  // Khoi phuc am luong da luu sau khi hydrate neu nguoi dung chua tu chinh am luong.
  useEffect(() => {
    if (!hydrated || userAdjustedVolumeRef.current) return;
    initialVolumeRef.current = storedVolume;
    const timer = window.setTimeout(() => {
      if (userAdjustedVolumeRef.current) return;
      setVolume(storedVolume);
      const video = videoRef.current;
      if (video && Math.abs(video.volume - storedVolume) > 0.005) {
        video.volume = storedVolume;
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [hydrated, storedVolume]);

  // Dong bo toc do phat mac dinh tu Admin neu nguoi dung chua tu doi toc do.
  useEffect(() => {
    if (userRateRef.current !== null) return;
    const target = playerConfig.defaultPlaybackRate > 0 ? playerConfig.defaultPlaybackRate : 1;
    rateRef.current = target;
    const video = videoRef.current;
    if (video && Math.abs(video.playbackRate - target) > 0.01) {
      video.playbackRate = target;
    }
    const timer = window.setTimeout(() => {
      setRate((prev) => (Math.abs(prev - target) > 0.01 ? target : prev));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [playerConfig.defaultPlaybackRate, src]);

  // Khoa cuon trang nen khi mo trinh phat Phim Ngan toan khung nhin.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("player-fs-lock");
    return () => {
      root.classList.remove("player-fs-lock");
    };
  }, []);

  useEffect(() => {
    const burstTimers = heartBurstTimersRef.current;
    return () => {
      if (tapTimerRef.current) window.clearTimeout(tapTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (centerFlashTimerRef.current) window.clearTimeout(centerFlashTimerRef.current);
      if (scrubRafRef.current !== null) window.cancelAnimationFrame(scrubRafRef.current);
      for (const timer of burstTimers) {
        window.clearTimeout(timer);
      }
      burstTimers.clear();
    };
  }, []);

  // Chay hieu ung truot doc muot ~220ms khi chuyen tap giu nguyen khung phat.
  useEffect(() => {
    const prevIdx = prevEpisodeIndexRef.current;
    prevEpisodeIndexRef.current = episodeIndex;
    if (prevIdx === episodeIndex) return;

    const direction: "next" | "prev" | null =
      episodeIndex > prevIdx ? "next" : episodeIndex < prevIdx ? "prev" : null;
    if (!direction) return;

    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }

    const stage = videoStageRef.current;
    if (!stage || typeof stage.animate !== "function") return;
    const fromY = direction === "next" ? "18%" : "-18%";
    const anim = stage.animate(
      [
        { transform: `translate3d(0, ${fromY}, 0)`, opacity: 0.65 },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      {
        duration: 220,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "none",
      },
    );
    return () => anim.cancel();
  }, [episodeIndex]);

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastText(null);
    }, 2000);
  }, []);

  const flashPlayState = useCallback((nextState: "play" | "pause") => {
    setCenterFlash(nextState);
    if (centerFlashTimerRef.current) window.clearTimeout(centerFlashTimerRef.current);
    centerFlashTimerRef.current = window.setTimeout(() => {
      centerFlashTimerRef.current = null;
      setCenterFlash(null);
    }, 450);
  }, []);

  const attemptPlay = useCallback((video: HTMLVideoElement) => {
    if (isVipLockedRef.current || adBlockingRef.current) return;
    intendedPlayRef.current = true;
    video.play().catch(() => {
      // Neu trinh duyet chan autoplay co tieng, tu tat tieng va phat tiep kem nut Bat tieng.
      if (!video.muted) {
        video.muted = true;
        setMuted(true);
        setAutoMutedPrompt(true);
        video.play().catch(() => {
          intendedPlayRef.current = false;
        });
      }
    });
  }, []);

  const applyStartAtIfReady = useCallback((video: HTMLVideoElement, nextStartAt: number) => {
    if (appliedStartRef.current || userSeekedRef.current || nextStartAt <= 0 || video.readyState < 1) {
      return;
    }
    const total = Number.isFinite(video.duration) ? video.duration : 0;
    const maxSeek = total > 2 ? Math.max(0, total - 1.5) : nextStartAt;
    const target = Math.min(nextStartAt, maxSeek);
    appliedStartRef.current = true;
    if (target > 0.5 && video.currentTime < 5) {
      video.currentTime = target;
      setPlaybackMetrics((prev) => ({
        src: srcRef.current,
        time: target,
        dur: prev.src === srcRef.current ? prev.dur : 0,
        buf: prev.src === srcRef.current ? prev.buf : 0,
      }));
    }
  }, []);

  // Nap nguon .m3u8 qua hls.js (hoac native HLS tren Safari iOS) va .mp4 truc tiep.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src || isVipLocked) {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      if (video) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
      return;
    }

    appliedStartRef.current = false;
    userSeekedRef.current = false;
    intendedPlayRef.current = true;

    let cancelled = false;
    let hls: Hls | null = null;
    let usedNativeOrFile = false;

    video.volume = initialVolumeRef.current;

    if (sourceKind === "file") {
      usedNativeOrFile = true;
      video.src = src;
      video.load();
      return () => {
        cancelled = true;
        if (usedNativeOrFile) {
          video.pause();
          video.removeAttribute("src");
          video.load();
        }
      };
    }

    void import("hls.js")
      .then(({ default: HlsCtor }) => {
        if (cancelled) return;

        if (!HlsCtor.isSupported()) {
          if (playsHlsNatively(video)) {
            usedNativeOrFile = true;
            video.src = src;
            video.load();
            attemptPlay(video);
            return;
          }
          setWaiting(false);
          setStreamError("Trình duyệt không hỗ trợ phát luồng HLS.");
          return;
        }

        const instance = new HlsCtor({
          enableWorker: true,
          maxBufferLength: 30,
          maxMaxBufferLength: 60,
          backBufferLength: 30,
          lowLatencyMode: false,
        });
        hls = instance;
        hlsRef.current = instance;

        let networkRetries = 0;
        let mediaRetries = 0;

        instance.on(HlsCtor.Events.MANIFEST_PARSED, () => {
          networkRetries = 0;
          mediaRetries = 0;
          setStreamError(null);
          attemptPlay(video);
        });

        instance.on(HlsCtor.Events.FRAG_LOADED, () => {
          networkRetries = 0;
          mediaRetries = 0;
        });

        instance.on(HlsCtor.Events.ERROR, (_event, data) => {
          if (!data.fatal) return;
          if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
            if (data.response?.code === 415 || networkRetries >= 3) {
              instance.destroy();
              if (hlsRef.current === instance) hlsRef.current = null;
              setWaiting(false);
              setStreamError("Không tải được luồng phát. Vui lòng thử lại.");
              return;
            }
            networkRetries += 1;
            instance.startLoad();
          } else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
            if (mediaRetries >= 2) {
              instance.destroy();
              if (hlsRef.current === instance) hlsRef.current = null;
              setWaiting(false);
              setStreamError("Lỗi giải mã video. Vui lòng thử lại.");
              return;
            }
            mediaRetries += 1;
            instance.recoverMediaError();
          } else {
            instance.destroy();
            if (hlsRef.current === instance) hlsRef.current = null;
            setWaiting(false);
            setStreamError("Không thể phát tập phim này.");
          }
        });

        instance.attachMedia(video);
        instance.loadSource(src);
      })
      .catch(() => {
        if (!cancelled) {
          setWaiting(false);
          setStreamError("Không tải được trình giải mã video.");
        }
      });

    return () => {
      cancelled = true;
      hls?.destroy();
      if (hlsRef.current === hls) {
        hlsRef.current = null;
      }
      if (usedNativeOrFile) {
        video.pause();
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [src, sourceKind, retryNonce, isVipLocked, attemptPlay]);

  // Ap lai startAt neu du lieu resume hydrate cham sau khi metadata da nap xong.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || startAt <= 0) return;
    applyStartAtIfReady(video, startAt);
  }, [startAt, src, retryNonce, applyStartAtIfReady]);

  // Khoi phuc tai luong neu bi ngat khi nguoi dung chuyen app/tab roi quay lai.
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      const video = videoRef.current;
      if (!video || !intendedPlayRef.current || isVipLockedRef.current) return;
      const hls = hlsRef.current;
      if (!hls && sourceKind === "hls") {
        setStreamError(null);
        setWaiting(true);
        setRetryNonce((n) => n + 1);
        return;
      }
      if (hls && video.readyState < 3) {
        hls.startLoad();
      }
      if (video.paused) {
        attemptPlay(video);
      }
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, [sourceKind, attemptPlay]);

  // Gan su kien the <video> de dong bo giao dien, resume startAt va tu chuyen tap.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onLoadStart = () => {
      setWaiting(true);
      setStreamError(null);
      setPlaybackMetrics({ src: srcRef.current, time: 0, dur: 0, buf: 0 });
      setPlaying(false);
    };

    const onLoadedMetadata = () => {
      video.playbackRate = rateRef.current;
      const total = Number.isFinite(video.duration) ? video.duration : 0;
      setPlaybackMetrics((prev) => ({
        src: srcRef.current,
        time: prev.src === srcRef.current ? prev.time : 0,
        dur: total,
        buf: prev.src === srcRef.current ? prev.buf : 0,
      }));

      applyStartAtIfReady(video, startAtRef.current);

      if (!hlsRef.current && intendedPlayRef.current) {
        attemptPlay(video);
      }
    };

    const onCanPlay = () => {
      setWaiting(false);
      if (!hlsRef.current && intendedPlayRef.current && video.paused) {
        attemptPlay(video);
      }
    };

    const onTimeUpdate = () => {
      const cur = video.currentTime;
      const total = Number.isFinite(video.duration) ? video.duration : 0;
      const nextBuf =
        video.buffered.length > 0 ? video.buffered.end(video.buffered.length - 1) : 0;
      setPlaybackMetrics((prev) => ({
        src: srcRef.current,
        time: cur,
        dur: total,
        buf: video.buffered.length > 0 ? nextBuf : prev.src === srcRef.current ? prev.buf : 0,
      }));

      if (isVipLockedRef.current) {
        video.pause();
        intendedPlayRef.current = false;
        setPlaying(false);
        return;
      }

      onProgressRef.current(cur, total);
    };

    const onPlay = () => {
      setPlaying(true);
      setWaiting(false);
    };

    const onPause = () => {
      setPlaying(false);
      const total = Number.isFinite(video.duration) ? video.duration : 0;
      onProgressRef.current(video.currentTime, total);
      onFlushRef.current?.();
    };

    const onWaiting = () => setWaiting(true);
    const onPlaying = () => {
      setWaiting(false);
      setPlaying(true);
    };

    const onVolumeChange = () => {
      setVolume(video.volume);
      setMuted(video.muted);
      if (!video.muted && video.volume > 0) {
        setAutoMutedPrompt(false);
      }
    };

    const onRateChange = () => {
      setRate(video.playbackRate);
    };

    const onEnded = () => {
      setPlaying(false);
      if (autoNextRef.current && !isVipLockedRef.current && onNextRef.current) {
        setEpisodeSwitchCount((c) => c + 1);
        onNextRef.current();
      }
    };

    const onError = () => {
      if (sourceKind === "file") {
        setWaiting(false);
        setStreamError("Không thể phát tệp video này.");
      }
    };

    video.addEventListener("loadstart", onLoadStart);
    video.addEventListener("loadedmetadata", onLoadedMetadata);
    video.addEventListener("canplay", onCanPlay);
    video.addEventListener("timeupdate", onTimeUpdate);
    video.addEventListener("play", onPlay);
    video.addEventListener("pause", onPause);
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("volumechange", onVolumeChange);
    video.addEventListener("ratechange", onRateChange);
    video.addEventListener("ended", onEnded);
    video.addEventListener("error", onError);

    return () => {
      video.removeEventListener("loadstart", onLoadStart);
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      video.removeEventListener("canplay", onCanPlay);
      video.removeEventListener("timeupdate", onTimeUpdate);
      video.removeEventListener("play", onPlay);
      video.removeEventListener("pause", onPause);
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("volumechange", onVolumeChange);
      video.removeEventListener("ratechange", onRateChange);
      video.removeEventListener("ended", onEnded);
      video.removeEventListener("error", onError);
    };
  }, [sourceKind, applyStartAtIfReady, attemptPlay]);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || isVipLockedRef.current) return;
    if (video.paused || video.ended) {
      intendedPlayRef.current = true;
      video.play().catch(() => undefined);
      flashPlayState("play");
    } else {
      intendedPlayRef.current = false;
      video.pause();
      flashPlayState("pause");
    }
  }, [flashPlayState]);

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video || isVipLockedRef.current) return;
    userSeekedRef.current = true;
    const total = Number.isFinite(video.duration) ? video.duration : video.currentTime;
    const target = Math.min(Math.max(0, video.currentTime + delta), total);
    video.currentTime = target;
    setPlaybackMetrics((prev) => ({
      src: srcRef.current,
      time: target,
      dur: prev.src === srcRef.current ? prev.dur : total,
      buf: prev.src === srcRef.current ? prev.buf : 0,
    }));
    onProgressRef.current?.(target, total);
    onFlushRef.current?.(target, total);
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    userAdjustedVolumeRef.current = true;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    if (!nextMuted && video.volume === 0) {
      video.volume = 0.7;
      setStoredVolume(0.7);
    }
    setAutoMutedPrompt(false);
  }, [setStoredVolume]);

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const video = videoRef.current;
      const clamped = Math.min(Math.max(nextVol, 0), 1);
      userAdjustedVolumeRef.current = true;
      setVolume(clamped);
      setStoredVolume(clamped);
      if (video) {
        video.volume = clamped;
        video.muted = clamped === 0;
      }
      if (clamped > 0) setAutoMutedPrompt(false);
    },
    [setStoredVolume],
  );

  const cycleRate = useCallback(() => {
    const idx = PLAYBACK_RATES.indexOf(rateRef.current as (typeof PLAYBACK_RATES)[number]);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    userRateRef.current = next;
    setRate(next);
    if (videoRef.current) {
      videoRef.current.playbackRate = next;
    }
  }, []);

  const handleShare = useCallback(async () => {
    const url = typeof window !== "undefined" ? window.location.href : "";
    if (!url) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      showToast("Đã sao chép liên kết tập phim");
    } catch {
      showToast("Không sao chép được liên kết");
    }
  }, [showToast]);

  const spawnHeartBurst = useCallback((clientX: number, clientY: number) => {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    const id = ++burstIdRef.current;
    setHeartBursts((prev) => [...prev.slice(-6), { id, x, y }]);
    const timer = window.setTimeout(() => {
      heartBurstTimersRef.current.delete(timer);
      setHeartBursts((prev) => prev.filter((item) => item.id !== id));
    }, 760);
    heartBurstTimersRef.current.add(timer);
  }, []);

  const handlePauseForAd = useCallback(() => {
    videoRef.current?.pause();
  }, []);

  const handleResumeFromAd = useCallback(() => {
    const video = videoRef.current;
    if (!video || isVipLockedRef.current || adBlockingRef.current) return;
    attemptPlay(video);
  }, [attemptPlay]);

  const handleAdBlockingChange = useCallback((blocked: boolean) => {
    adBlockingRef.current = blocked;
    setAdBlocking(blocked);
    if (blocked) {
      videoRef.current?.pause();
    }
  }, []);

  // Phan biet 1 cham (Play/Pause) va 2 cham (Tha tim + burst animation).
  const {
    containerRef: dragContainerRef,
    currentRef: dragCurrentRef,
    nextPreviewRef,
    prevPreviewRef,
    consumeSuppressedClick,
    dragHandlers,
  } = useVerticalReelDrag({
    canNext: hasNext,
    canPrev: hasPrev,
    disabled: Boolean(activeDrawer),
    ignoreSelector: "[data-short-no-swipe]",
    onNext: () => {
      if (!onNextRef.current) return;
      setEpisodeSwitchCount((c) => c + 1);
      onNextRef.current();
    },
    onPrev: () => {
      if (!onPreviousRef.current) return;
      setEpisodeSwitchCount((c) => c + 1);
      onPreviousRef.current();
    },
  });

  const handleStageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (consumeSuppressedClick()) return;
      if (adBlockingRef.current || isVipLockedRef.current) return;
      if (activeDrawer) {
        setActiveDrawer(null);
        return;
      }
      const now = Date.now();
      const isDoubleTap = now - lastTapAtRef.current < DOUBLE_TAP_MS;
      if (isDoubleTap) {
        if (tapTimerRef.current) {
          window.clearTimeout(tapTimerRef.current);
          tapTimerRef.current = null;
        }
        lastTapAtRef.current = 0;
        if (!likedRef.current) {
          toggleFavorite(movieRef.current);
        }
        spawnHeartBurst(e.clientX, e.clientY);
        return;
      }

      lastTapAtRef.current = now;
      const timer = window.setTimeout(() => {
        tapTimerRef.current = null;
        togglePlay();
      }, DOUBLE_TAP_MS);
      tapTimerRef.current = timer;
    },
    [activeDrawer, consumeSuppressedClick, spawnHeartBurst, toggleFavorite, togglePlay],
  );

  // Phim tat desktop: bo qua khi dang nhap trong input/textarea/select.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (adBlockingRef.current) return;
      if (e.key === " ") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowUp") {
        if (onPreviousRef.current) {
          e.preventDefault();
          setEpisodeSwitchCount((c) => c + 1);
          onPreviousRef.current();
        }
      } else if (e.key === "ArrowDown") {
        if (onNextRef.current) {
          e.preventDefault();
          setEpisodeSwitchCount((c) => c + 1);
          onNextRef.current();
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        seekBy(-seekStepSec);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        seekBy(seekStepSec);
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        toggleMute();
      } else if (e.key === "Escape" && activeDrawer) {
        e.preventDefault();
        setActiveDrawer(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeDrawer, seekBy, seekStepSec, toggleMute, togglePlay]);

  // Scrubber tinh toan vi tri tua khi click hoac keo chuot/ngon tay.
  const resolveScrubPosition = useCallback(
    (clientX: number): { sec: number; pct: number } => {
      const bar = scrubberRef.current;
      if (!bar || duration <= 0) return { sec: 0, pct: 0 };
      const rect = bar.getBoundingClientRect();
      const pct = Math.min(Math.max((clientX - rect.left) / Math.max(1, rect.width), 0), 1);
      const clampedSec = pct * duration;
      return { sec: clampedSec, pct: (clampedSec / Math.max(0.01, duration)) * 100 };
    },
    [duration],
  );

  const handleScrubPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      if (duration <= 0 || isVipLockedRef.current) return;
      userSeekedRef.current = true;
      scrubActiveRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      const pos = resolveScrubPosition(e.clientX);
      setScrubTime(pos.sec);
      setHoverTime(pos);
    },
    [duration, resolveScrubPosition],
  );

  const handleScrubPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (duration <= 0) return;
      pendingScrubClientXRef.current = e.clientX;
      if (scrubRafRef.current !== null) return;
      scrubRafRef.current = window.requestAnimationFrame(() => {
        scrubRafRef.current = null;
        const clientX = pendingScrubClientXRef.current;
        if (clientX === null) return;
        const pos = resolveScrubPosition(clientX);
        setHoverTime(pos);
        if (scrubActiveRef.current) {
          setScrubTime(pos.sec);
        }
      });
    },
    [duration, resolveScrubPosition],
  );

  const handleScrubPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!scrubActiveRef.current) return;
      scrubActiveRef.current = false;
      pendingScrubClientXRef.current = null;
      if (scrubRafRef.current !== null) {
        window.cancelAnimationFrame(scrubRafRef.current);
        scrubRafRef.current = null;
      }
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      const pos = resolveScrubPosition(e.clientX);
      const video = videoRef.current;
      if (video && duration > 0) {
        userSeekedRef.current = true;
        video.currentTime = pos.sec;
        setPlaybackMetrics((prev) => ({
          src: srcRef.current,
          time: pos.sec,
          dur: prev.src === srcRef.current ? prev.dur : duration,
          buf: prev.src === srcRef.current ? prev.buf : 0,
        }));
        onProgressRef.current?.(pos.sec, duration);
        onFlushRef.current?.(pos.sec, duration);
      }
      setScrubTime(null);
    },
    [duration, resolveScrubPosition],
  );

  // Cuon con lan chuot/trackpad tren PC de chuyen tap muot kem cooldown chong nhay nhieu tap.
  const handleFrameWheel = useCallback(
    (e: ReactWheelEvent<HTMLDivElement>) => {
      if (activeDrawer || adBlockingRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.closest("[data-short-no-swipe]") ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const scale = e.deltaMode === 1 ? 20 : e.deltaMode === 2 ? 400 : 1;
      const dy = e.deltaY * scale;
      if (!Number.isFinite(dy) || dy === 0) return;

      const now = Date.now();
      if (now < wheelCooldownUntilRef.current) {
        wheelAccumRef.current = 0;
        return;
      }
      if (
        now - wheelLastAtRef.current > WHEEL_IDLE_RESET_MS ||
        (wheelAccumRef.current > 0 && dy < 0) ||
        (wheelAccumRef.current < 0 && dy > 0)
      ) {
        wheelAccumRef.current = 0;
      }

      wheelLastAtRef.current = now;
      wheelAccumRef.current += dy;

      if (wheelAccumRef.current >= WHEEL_THRESHOLD && onNextRef.current) {
        wheelAccumRef.current = 0;
        wheelCooldownUntilRef.current = now + WHEEL_COOLDOWN_MS;
        setEpisodeSwitchCount((c) => c + 1);
        onNextRef.current();
      } else if (wheelAccumRef.current <= -WHEEL_THRESHOLD && onPreviousRef.current) {
        wheelAccumRef.current = 0;
        wheelCooldownUntilRef.current = now + WHEEL_COOLDOWN_MS;
        setEpisodeSwitchCount((c) => c + 1);
        onPreviousRef.current();
      }
    },
    [activeDrawer],
  );

  const displayTime = scrubTime !== null ? scrubTime : currentTime;
  const progressPct = duration > 0 ? Math.min(100, (displayTime / duration) * 100) : 0;
  const bufferedPct = duration > 0 ? Math.min(100, (buffered / duration) * 100) : 0;
  const loginNextPath = useMemo(() => {
    if (hydrated && typeof window !== "undefined") {
      return `${window.location.pathname}${window.location.search}`;
    }
    return pathname;
  }, [hydrated, pathname]);

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden bg-black select-none">
      {/* Lop nen poster mo toi cho desktop */}
      {validPoster && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={validPoster}
          alt=""
          aria-hidden="true"
          onError={() => setFailedPoster(validPoster)}
          className="pointer-events-none absolute inset-0 hidden h-full w-full scale-110 object-cover blur-2xl brightness-[0.2] md:block"
        />
      )}
      <div className="pointer-events-none absolute inset-0 hidden bg-black/35 md:block" aria-hidden="true" />

      {/* Khung video 9:16 trung tam (Desktop) / Full man hinh (Mobile) */}
      <div
        ref={(node) => {
          frameRef.current = node;
          dragContainerRef.current = node;
        }}
        data-player-surface="true"
        {...dragHandlers}
        onWheel={handleFrameWheel}
        style={{ touchAction: "none" }}
        className="relative h-[100dvh] w-screen cursor-grab overflow-hidden bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] active:cursor-grabbing md:aspect-[9/16] md:h-[calc(100dvh-32px)] md:max-h-[920px] md:w-auto md:rounded-2xl md:pt-0 md:pb-0 md:shadow-2xl md:ring-1 md:ring-white/10"
      >
        {/* Preview anh tap truoc (chi anh poster, khong tai video cho den khi tha tay) */}
        <div
          ref={prevPreviewRef}
          aria-hidden="true"
          style={{ transform: "translate3d(0, -100%, 0)", opacity: 0 }}
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-black"
        >
          {validPoster && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={validPoster} alt="" className="h-full w-full object-contain opacity-85" />
          )}
          {hasPrev && (
            <span className="absolute bottom-24 rounded-full bg-black/75 px-4 py-1.5 text-xs font-bold text-white">
              {episodes[episodeIndex - 1]?.name?.trim() || `Tập ${episodeIndex}`}
            </span>
          )}
        </div>

        {/* Preview anh tap ke tiep (chi anh poster, khi tha tay moi chuyen tap) */}
        <div
          ref={nextPreviewRef}
          aria-hidden="true"
          style={{ transform: "translate3d(0, 100%, 0)", opacity: 0 }}
          className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center bg-black"
        >
          {validPoster && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={validPoster} alt="" className="h-full w-full object-contain opacity-85" />
          )}
          {hasNext && (
            <span className="absolute bottom-24 rounded-full bg-black/75 px-4 py-1.5 text-xs font-bold text-white">
              {episodes[episodeIndex + 1]?.name?.trim() || `Tập ${episodeIndex + 2}`}
            </span>
          )}
        </div>

        <div
          ref={dragCurrentRef}
          style={{ transform: "translate3d(0, 0, 0)" }}
          className="relative z-10 h-full w-full will-change-transform"
        >
        <div ref={videoStageRef} className="h-full w-full">
          <video
            ref={videoRef}
            playsInline
            preload="auto"
            poster={validPoster ?? undefined}
            className="h-full w-full bg-black object-contain"
          />
        </div>

        {/* Lop cham trung tam: 1 cham Play/Pause, 2 cham Tha tim */}
        <div
          onClick={handleStageClick}
          className="absolute inset-0 z-10 cursor-pointer"
          aria-label={playing ? "Tạm dừng" : "Phát"}
        />

        {/* Hieu ung tim bay khi double-tap */}
        {heartBursts.map((burst) => (
          <HeartBurst key={burst.id} x={burst.x} y={burst.y} />
        ))}

        {/* Bieu tuong chop khi bam tam dung / phat */}
        {centerFlash && (
          <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
            <div className="grid size-16 place-items-center rounded-full bg-black/65 text-white">
              {centerFlash === "play" ? (
                <Play size={28} fill="currentColor" className="translate-x-0.5" />
              ) : (
                <Pause size={28} fill="currentColor" />
              )}
            </div>
          </div>
        )}

        {/* Dang tai hoac loi luong */}
        {waiting && !streamError && !isVipLocked && (
          <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center">
            <span className="size-10 animate-spin rounded-full border-3 border-white/25 border-t-[#8b5cf6]" />
          </div>
        )}

        {streamError && !isVipLocked && (
          <div
            data-short-no-swipe="true"
            className="absolute inset-0 z-30 grid place-items-center bg-black/85 px-6 text-center"
          >
            <div className="space-y-3">
              <p className="text-sm font-medium text-white/90">{streamError}</p>
              <button
                type="button"
                onClick={() => {
                  setStreamError(null);
                  setWaiting(true);
                  setRetryNonce((n) => n + 1);
                }}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[#8b5cf6] px-4 py-2 text-xs font-semibold text-white transition hover:brightness-110"
              >
                <RotateCcw size={14} />
                <span>Thử lại</span>
              </button>
            </div>
          </div>
        )}

        {/* Thong bao sao chep lien ket hoac bat tieng */}
        {toastText && (
          <div className="pointer-events-none absolute left-1/2 top-16 z-30 -translate-x-1/2 rounded-full bg-black/80 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg">
            {toastText}
          </div>
        )}

        {autoMutedPrompt && !streamError && !isVipLocked && (
          <button
            type="button"
            data-short-no-swipe="true"
            onClick={() => {
              const video = videoRef.current;
              if (!video) return;
              userAdjustedVolumeRef.current = true;
              video.muted = false;
              if (video.volume === 0) video.volume = 0.8;
              setAutoMutedPrompt(false);
            }}
            className="absolute left-4 top-16 z-20 inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-3 py-1 text-xs font-medium text-white transition hover:bg-black/90"
          >
            <VolumeX size={14} />
            <span>Bấm để bật tiếng</span>
          </button>
        )}

        {/* Nhan tap mien phi dong theo chinh sach tu backend */}
        {!isVipLocked &&
          !autoMutedPrompt &&
          isGuest &&
          freeBadgeLabel &&
          episodeIndex < unlockedEpisodeCount && (
            <div className="pointer-events-none absolute left-4 top-16 z-20 inline-flex items-center gap-1.5 rounded-full border border-emerald-400/35 bg-black/65 px-2.5 py-1 text-[11px] font-medium text-emerald-200">
              <span className="size-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
              <span>{freeBadgeLabel}</span>
            </div>
          )}

        {isVipLocked && (
          <div className="absolute inset-0 z-25 grid place-items-center bg-black/90 px-5 text-center backdrop-blur-md">
            <div
              data-short-no-swipe="true"
              className="w-full max-w-xs space-y-3.5 rounded-2xl border border-amber-400/35 bg-[#141724]/95 p-5 shadow-2xl"
            >
              <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                <Crown size={13} />
                <span>{vipActive ? "Giới hạn truy cập" : "Đặc quyền VIP"}</span>
              </div>
              <div className="mx-auto grid size-11 place-items-center rounded-full border border-amber-400/40 bg-amber-500/15 text-amber-300">
                <Lock size={22} />
              </div>
              <h2 className="text-sm font-bold leading-snug text-white">
                {vipActive
                  ? "Tập phim này hiện đang bị khoá theo chính sách quản trị"
                  : unlockedEpisodeCount > 0
                    ? `Nội dung VIP — Nâng cấp VIP để xem tiếp từ Tập ${unlockedEpisodeCount + 1}`
                    : "Nội dung VIP — Nâng cấp VIP để mở khoá bộ phim"}
              </h2>
              <p className="text-xs leading-relaxed text-white/75">
                {vipActive
                  ? "Tài khoản VIP của bạn đang bị giới hạn ở tập này theo cấu hình riêng của quản trị viên."
                  : unlockedEpisodeCount > 0
                    ? isGuest
                      ? `${freeBadgeLabel || `Miễn phí ${unlockedEpisodeCount} tập đầu`} cho mọi người xem. Đăng nhập và nâng cấp VIP để mở khóa trọn bộ.`
                      : `${freeBadgeLabel || `Miễn phí ${unlockedEpisodeCount} tập đầu`} cho mọi người xem. Nâng cấp tài khoản VIP để xem tiếp các tập còn lại.`
                    : isGuest
                      ? "Bộ phim này hiện yêu cầu VIP để xem. Đăng nhập và nâng cấp VIP để mở khóa trọn bộ."
                      : "Bộ phim này hiện yêu cầu VIP để xem. Nâng cấp tài khoản VIP để mở khóa trọn bộ."}
              </p>
              <div className="flex flex-col gap-2 pt-1">
                {!vipActive && (
                  <Link
                    href={
                      isGuest
                        ? `/login?next=${encodeURIComponent(loginNextPath)}`
                        : "/ho-so?tab=vip"
                    }
                    className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-4 text-xs font-bold text-[#14161b] shadow-lg shadow-amber-500/25 transition hover:brightness-110"
                  >
                    <Crown size={15} />
                    <span>Nâng cấp VIP</span>
                  </Link>
                )}
                {firstUnlockedIndex >= 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEpisodeSwitchCount((c) => c + 1);
                      onSelectEpisode(firstUnlockedIndex);
                    }}
                    className="inline-flex h-10 w-full cursor-pointer items-center justify-center rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20"
                  >
                    {`Quay lại Tập ${firstUnlockedIndex + 1}`}
                  </button>
                ) : (
                  <Link
                    href={backHref}
                    className="inline-flex h-10 w-full items-center justify-center rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20"
                  >
                    Quay lại danh sách
                  </Link>
                )}
              </div>
            </div>
          </div>
        )}

        {!isVipLocked && (
          <ShortDramaAdLayer
            episodeIndex={episodeIndex}
            episodeSwitchCount={episodeSwitchCount}
            currentTime={currentTime}
            duration={duration}
            playing={playing}
            onPauseUnderlying={handlePauseForAd}
            onResumeUnderlying={handleResumeFromAd}
            onAdBlockingChange={handleAdBlockingChange}
          />
        )}

        {/* Thanh overlay phia tren */}
        <header
          data-short-no-swipe="true"
          className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-3 bg-gradient-to-b from-black/80 via-black/35 to-transparent p-4 pt-[max(1rem,env(safe-area-inset-top))] md:pt-4"
        >
          <Link
            href={backHref}
            aria-label="Quay lại trang thông tin phim"
            className="grid size-9 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/15"
          >
            <ArrowLeft size={22} strokeWidth={2} />
          </Link>

          <h1 className="min-w-0 flex-1 truncate text-[15px] font-semibold leading-tight text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]">
            {displayTitle}
          </h1>

          <button
            type="button"
            onClick={() => setActiveDrawer((prev) => (prev === "episodes" ? null : "episodes"))}
            className="shrink-0 cursor-pointer rounded-full bg-black/65 px-3 py-1 text-xs font-medium text-white transition hover:bg-black/85"
          >
            Tập {episodeIndex + 1}/{Math.max(1, episodes.length)}
          </button>
        </header>

        {/* Cot nut hanh dong ben phai (Thich, Chia se, Binh luan, Tap) */}
        <div
          data-short-no-swipe="true"
          className="absolute bottom-[112px] right-3.5 z-20 flex flex-col items-center gap-4"
        >
          <button
            type="button"
            onClick={() => toggleFavorite(movie)}
            aria-label={liked ? "Bỏ thích" : "Thích"}
            className="group flex cursor-pointer flex-col items-center"
          >
            <Heart
              size={26}
              strokeWidth={1.8}
              className={`drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)] transition-transform ${
                liked ? "scale-110 fill-red-500 text-red-500" : "text-white group-hover:scale-105"
              }`}
            />
            <span className="mt-1 text-[11px] font-medium leading-none text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
              Thích
            </span>
          </button>

          <button
            type="button"
            onClick={() => void handleShare()}
            aria-label="Chia sẻ"
            className="group flex cursor-pointer flex-col items-center"
          >
            <Share2
              size={26}
              strokeWidth={1.8}
              className="text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)] transition-transform group-hover:scale-105"
            />
            <span className="mt-1 text-[11px] font-medium leading-none text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
              Chia sẻ
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveDrawer((prev) => (prev === "comments" ? null : "comments"))}
            aria-label="Bình luận"
            className="group flex cursor-pointer flex-col items-center"
          >
            <MessageCircle
              size={26}
              strokeWidth={1.8}
              className={`drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)] transition-transform group-hover:scale-105 ${
                activeDrawer === "comments" ? "text-[#a78bfa]" : "text-white"
              }`}
            />
            <span className="mt-1 text-[11px] font-medium leading-none text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
              Bình luận
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveDrawer((prev) => (prev === "episodes" ? null : "episodes"))}
            aria-label="Danh sách tập"
            className="group flex cursor-pointer flex-col items-center"
          >
            <ListVideo
              size={26}
              strokeWidth={1.8}
              className={`drop-shadow-[0_1px_4px_rgba(0,0,0,0.6)] transition-transform group-hover:scale-105 ${
                activeDrawer === "episodes" ? "text-[#a78bfa]" : "text-white"
              }`}
            />
            <span className="mt-1 text-[11px] font-medium leading-none text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
              Tập
            </span>
          </button>
        </div>

        {/* Thanh dieu khien phia duoi (3 tang) */}
        <div
          data-short-no-swipe="true"
          className="absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-4 pb-[max(0.875rem,env(safe-area-inset-bottom))] pt-10 md:pb-3.5"
        >
          {/* Tang 1: Ten tap va ten phim */}
          <p className="mb-2.5 truncate text-[13px] font-medium text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.75)]">
            Tập {episodeIndex + 1} · {displayTitle}
          </p>

          {/* Tang 2: Thanh tua tien trinh */}
          <div
            ref={scrubberRef}
            onPointerDown={handleScrubPointerDown}
            onPointerMove={handleScrubPointerMove}
            onPointerUp={handleScrubPointerUp}
            onPointerCancel={handleScrubPointerUp}
            onPointerLeave={() => {
              pendingScrubClientXRef.current = null;
              if (scrubRafRef.current !== null) {
                window.cancelAnimationFrame(scrubRafRef.current);
                scrubRafRef.current = null;
              }
              if (!scrubActiveRef.current) setHoverTime(null);
            }}
            role="slider"
            aria-label="Thanh tua video"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(displayTime)}
            className="group/scrub relative flex h-4 cursor-pointer touch-none items-center"
          >
            {hoverTime && duration > 0 && (
              <div
                style={{ left: `${Math.min(92, Math.max(8, hoverTime.pct))}%` }}
                className="pointer-events-none absolute -top-6 -translate-x-1/2 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white shadow"
              >
                {formatShortTime(hoverTime.sec)}
              </div>
            )}

            <div className="relative h-[3px] w-full overflow-visible rounded-full bg-white/30 transition-[height] duration-150 group-hover/scrub:h-[5px]">
              <div
                style={{ width: `${bufferedPct}%` }}
                className="absolute inset-y-0 left-0 rounded-full bg-white/25"
              />
              <div
                style={{ width: `${progressPct}%` }}
                className="relative h-full rounded-full bg-[#8b5cf6]"
              >
                <span
                  className={`absolute right-0 top-1/2 size-3 -translate-y-1/2 translate-x-1/2 rounded-full bg-white ring-2 ring-[#8b5cf6]/60 transition-transform ${
                    scrubTime !== null
                      ? "scale-110 opacity-100"
                      : "scale-90 opacity-0 group-hover/scrub:scale-100 group-hover/scrub:opacity-100"
                  }`}
                />
              </div>
            </div>
          </div>

          {/* Tang 3: Play/Pause, Am luong, Thoi gian va Toc do */}
          <div className="mt-2.5 flex items-center justify-between text-white">
            <div className="flex items-center gap-3.5">
              <button
                type="button"
                onClick={togglePlay}
                aria-label={playing ? "Tạm dừng" : "Phát"}
                className="grid size-7 cursor-pointer place-items-center rounded-full transition hover:bg-white/15"
              >
                {playing ? (
                  <Pause size={18} fill="currentColor" />
                ) : (
                  <Play size={18} fill="currentColor" className="translate-x-0.5" />
                )}
              </button>

              <div className="group/vol relative flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={muted || volume === 0 ? "Bật tiếng" : "Tắt tiếng"}
                  className="grid size-7 cursor-pointer place-items-center rounded-full transition hover:bg-white/15"
                >
                  {muted || volume === 0 ? <VolumeX size={19} /> : <Volume2 size={19} />}
                </button>
                <div className="hidden w-0 overflow-hidden transition-[width] duration-200 group-hover/vol:w-16 md:flex md:items-center">
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={muted ? 0 : volume}
                    onChange={(e) => handleVolumeChange(Number.parseFloat(e.target.value))}
                    aria-label="Âm lượng"
                    className="h-1 w-16 cursor-pointer accent-[#8b5cf6]"
                  />
                </div>
              </div>

              <span className="text-xs font-normal tabular-nums text-white/85">
                {formatShortTime(displayTime)} / {formatShortTime(duration)}
              </span>
            </div>

            <button
              type="button"
              onClick={cycleRate}
              aria-label="Tốc độ phát"
              className="cursor-pointer rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums text-white transition hover:bg-white/15"
            >
              {rate}x
            </button>
          </div>
        </div>

        {/* Ngan truot Binh luan hoac Danh sach tap ben trong khung 9:16 */}
        {activeDrawer && (
          <div
            data-short-no-swipe="true"
            onClick={() => setActiveDrawer(null)}
            className="absolute inset-0 z-40 bg-black/60"
          >
            <div
              style={DARK_DRAWER_VARS}
              onClick={(e) => e.stopPropagation()}
              className="absolute inset-x-0 bottom-0 flex h-[65%] flex-col rounded-t-2xl border-t border-white/10 bg-[#12141f]/95 text-white shadow-2xl backdrop-blur-xl"
            >
              {/* Thanh keo dong ngan */}
              <div
                onTouchStart={(e) => {
                  drawerSwipeYRef.current = e.touches[0]?.clientY ?? null;
                }}
                onTouchEnd={(e) => {
                  const startY = drawerSwipeYRef.current;
                  drawerSwipeYRef.current = null;
                  const endY = e.changedTouches[0]?.clientY;
                  if (startY !== null && endY !== undefined && endY - startY > 45) {
                    setActiveDrawer(null);
                  }
                }}
                className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3"
              >
                <div className="flex items-center gap-2">
                  <span className="h-1 w-8 rounded-full bg-white/25 md:hidden" aria-hidden="true" />
                  <h2 className="text-sm font-bold text-white">
                    {activeDrawer === "comments"
                      ? "Bình luận"
                      : `Chọn tập (${episodes.length} tập)`}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDrawer(null)}
                  aria-label="Đóng"
                  className="grid size-7 cursor-pointer place-items-center rounded-full text-white/75 transition hover:bg-white/10 hover:text-white"
                >
                  <X size={18} />
                </button>
              </div>

              <div className="min-h-0 flex-1 overflow-y-auto p-3.5">
                {activeDrawer === "comments" ? (
                  <MovieComments
                    movieProvider={movie.provider}
                    movieSlug={movie.slug}
                    movieName={displayTitle}
                  />
                ) : (
                  <div className="grid grid-cols-4 gap-2 sm:grid-cols-5">
                    {episodes.map((ep, idx) => {
                      const active = idx === episodeIndex;
                      const epLocked = ep.vipLocked === true;
                      return (
                        <button
                          key={`${ep.slug || idx}-${idx}`}
                          type="button"
                          onClick={() => {
                            setActiveDrawer(null);
                            if (idx !== episodeIndex) {
                              setEpisodeSwitchCount((c) => c + 1);
                              onSelectEpisode(idx);
                            }
                          }}
                          title={
                            epLocked
                              ? vipActive
                                ? "Tập phim hiện đang khoá theo chính sách quản trị"
                                : "Nội dung VIP — Cần nâng cấp VIP để xem"
                              : undefined
                          }
                          className={`flex h-10 cursor-pointer items-center justify-center gap-1 rounded-xl border px-2 text-xs transition ${
                            active
                              ? "border-[#8b5cf6] bg-[#8b5cf6]/25 font-bold text-white shadow-[0_0_12px_rgba(139,92,246,0.3)]"
                              : epLocked
                                ? "border-amber-500/35 bg-amber-500/10 font-medium text-amber-200 hover:border-amber-400/60 hover:bg-amber-500/20"
                                : "border-white/10 bg-white/5 font-medium text-white/85 hover:border-white/25 hover:bg-white/10"
                          }`}
                        >
                          {epLocked && (
                            <Lock size={11} className="shrink-0 text-amber-300" aria-hidden="true" />
                          )}
                          <span className="truncate">{ep.name?.trim() || `${idx + 1}`}</span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
        </div>
      </div>

      {/* Nut chuyen tap ben phai ngoai khung (chi desktop) */}
      <div className="fixed right-6 top-1/2 z-30 hidden -translate-y-1/2 flex-col gap-3 md:flex">
        <button
          type="button"
          disabled={!hasPrev || adBlocking}
          onClick={() => {
            if (!onPrevious) return;
            setEpisodeSwitchCount((c) => c + 1);
            onPrevious();
          }}
          aria-label="Tập trước"
          className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20 disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronUp size={22} strokeWidth={1.8} />
        </button>
        <button
          type="button"
          disabled={!hasNext || adBlocking}
          onClick={() => {
            if (!onNext) return;
            setEpisodeSwitchCount((c) => c + 1);
            onNext();
          }}
          aria-label="Tập tiếp theo"
          className="flex size-11 cursor-pointer items-center justify-center rounded-full border border-white/10 bg-white/10 text-white backdrop-blur-md transition hover:bg-white/20 disabled:pointer-events-none disabled:opacity-35"
        >
          <ChevronDown size={22} strokeWidth={1.8} />
        </button>
      </div>
    </div>
  );
}
