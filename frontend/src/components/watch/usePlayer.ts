"use client";

import type Hls from "hls.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * Phan logic cua trinh phat: nap HLS, theo doi trang thai the <video>
 * va cung cap cac ham dieu khien. Tach rieng khoi phan giao dien de
 * component controls chi lo viec ve.
 */

export interface PlayerState {
  playing: boolean;
  waiting: boolean;
  ended: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  volume: number;
  muted: boolean;
  rate: number;
  /** Cac muc chat luong HLS, rong neu luong khong chia muc. */
  levels: Array<{ index: number; label: string }>;
  /** -1 nghia la tu dong chon theo bang thong. */
  level: number;
  error: string | null;
}

const INITIAL: PlayerState = {
  playing: false,
  waiting: true,
  ended: false,
  currentTime: 0,
  duration: 0,
  buffered: 0,
  volume: 1,
  muted: false,
  rate: 1,
  levels: [],
  level: -1,
  error: null,
};

/**
 * Trinh duyet co tu phat duoc HLS khong (Safari, iOS).
 *
 * Khong duoc tin ham nay de quyet dinh co dung hls.js hay khong: Chromium tra ve
 * "maybe" cho kieu MIME cua HLS nhung that ra khong phat duoc, gan thang link .m3u8
 * vao the <video> se hong voi loi MEDIA_ERR_SRC_NOT_SUPPORTED. Vi vay luon uu tien
 * hls.js truoc, chi roi ve duong nay khi hls.js khong chay duoc.
 */
function playsHlsNatively(video: HTMLVideoElement): boolean {
  return video.canPlayType("application/vnd.apple.mpegurl") !== "";
}

/**
 * Kieu nguon phat.
 *
 * <p>Khong tu doan tu duoi file: duong phat cua kho rieng la duong ky co han, duoi
 * file bi chuoi tham so che mat. Tang tren biet ro minh dang cam gi nen truyen thang
 * xuong.</p>
 */
export type SourceKind = "hls" | "file";

const MAX_LIVE_NETWORK_RETRIES = 3;
const MAX_MEDIA_RETRIES = 2;

function isTimeBuffered(video: HTMLVideoElement, seconds: number): boolean {
  const ranges = video.buffered;
  for (let i = 0; i < ranges.length; i++) {
    if (seconds >= ranges.start(i) - 0.1 && seconds <= ranges.end(i) + 0.1) {
      return true;
    }
  }
  return false;
}

export function usePlayer(
  src: string | null,
  kind: SourceKind = "hls",
  live = false,
  startAt = 0,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const errorRef = useRef<string | null>(null);
  const startAtRef = useRef(startAt);
  const pendingSeekRef = useRef<number | null>(null);
  const [state, setState] = useState<PlayerState>(INITIAL);
  const isLive = live || (src !== null && /[?&]source=tv(?:&|$)/i.test(src));

  useEffect(() => {
    startAtRef.current = startAt;
  }, [startAt]);

  const patch = useCallback((changes: Partial<PlayerState>) => {
    if ("error" in changes) {
      errorRef.current = changes.error ?? null;
    }
    setState((current) => {
      // Bo qua cap nhat rong: su kien `progress` / `timeupdate` ban ra rat day, neu
      // lan nao cung tao object moi thi trinh phat render lai lien tuc du chang doi gi.
      // Tra ve dung tham chieu cu de React bo qua vong render.
      let changed = false;
      for (const key in changes) {
        if (current[key as keyof PlayerState] !== changes[key as keyof PlayerState]) {
          changed = true;
          break;
        }
      }
      return changed ? { ...current, ...changes } : current;
    });
  }, []);

  // Nap nguon phat (dynamic import hls.js chi khi can phat luong HLS) + phuc hoi khi quay lai tab.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src) return;

    errorRef.current = null;
    pendingSeekRef.current = null;
    setState({ ...INITIAL });

    let cancelled = false;
    let hls: Hls | null = null;
    let usedNativeHls = false;
    let fatalErrorOccurred = false;
    let wasHidden = document.visibilityState === "hidden";
    let lastResumeTime = 0;
    let wasPlayingBeforeHide = false;
    let wokeAtMs = 0;
    let wakeReloaded = false;
    let activeMetaCleanup: (() => void) | null = null;

    const clearMetaRestore = () => {
      activeMetaCleanup?.();
      activeMetaCleanup = null;
    };

    const scheduleRestore = (resumeAtSec: number, shouldPlay: boolean) => {
      clearMetaRestore();
      if (resumeAtSec <= 0 && !shouldPlay) return;
      const applyRestore = () => {
        clearMetaRestore();
        const pendingSeek = pendingSeekRef.current;
        const desiredAt = pendingSeek !== null ? pendingSeek : resumeAtSec;
        if (!isLive && desiredAt > 0 && Number.isFinite(video.duration) && video.duration > 0) {
          const maxPos = Math.max(0, video.duration - 1);
          const clamped = Math.min(desiredAt, pendingSeek !== null ? video.duration : maxPos);
          if (clamped > 0 && Math.abs(video.currentTime - clamped) > 0.5) {
            video.currentTime = clamped;
            if (hlsRef.current && !isTimeBuffered(video, clamped)) {
              try {
                hlsRef.current.startLoad(clamped);
              } catch {
                // Bo qua neu hls da bi huy.
              }
            }
          }
          if (pendingSeek !== null) {
            pendingSeekRef.current = null;
          }
        }
        if (shouldPlay && video.paused && !video.ended) {
          video.play().catch(() => undefined);
        }
      };
      if (video.readyState >= 1) {
        applyRestore();
      } else {
        video.addEventListener("loadedmetadata", applyRestore);
        activeMetaCleanup = () => video.removeEventListener("loadedmetadata", applyRestore);
      }
    };

    const attachSource = (resumeAtSec: number, shouldPlay: boolean) => {
      if (cancelled) return;
      clearMetaRestore();
      fatalErrorOccurred = false;
      errorRef.current = null;

      // File roi (mp4/mkv cua kho rieng) thi gan thang, khong dinh dang toi hls.js.
      if (kind === "file") {
        video.src = src;
        video.load();
        scheduleRestore(resumeAtSec, shouldPlay);
        return;
      }

      hls?.destroy();
      hls = null;
      hlsRef.current = null;

      void import("hls.js")
        .then(({ default: HlsCtor }) => {
          if (cancelled) return;

          if (!HlsCtor.isSupported()) {
            if (playsHlsNatively(video)) {
              usedNativeHls = true;
              video.src = src;
              if (resumeAtSec > 0 || shouldPlay) {
                video.load();
                scheduleRestore(resumeAtSec, shouldPlay);
              }
              return;
            }
            patch({ waiting: false, error: "Trình duyệt không phát được luồng HLS." });
            return;
          }

          const initialStartPos =
            !isLive && Number.isFinite(resumeAtSec) && resumeAtSec > 0 ? resumeAtSec : -1;
          const instance = new HlsCtor({
            // Chay giai ma / ghep luong tren worker rieng thay vi luong chinh.
            enableWorker: true,
            // Bo dem phu hop cho kenh live (tranh tre/treo) va VOD (it phai cho giua chung).
            maxBufferLength: isLive ? 20 : 60,
            maxMaxBufferLength: isLive ? 40 : 120,
            // Chi giu doan da xem vua du, tranh phinh RAM.
            backBufferLength: isLive ? 30 : 90,
            // Tat che do do tre thap de phat on dinh hon qua proxy.
            lowLatencyMode: false,
            ...(initialStartPos > 0 ? { startPosition: initialStartPos } : {}),
            ...(isLive ? { liveSyncDurationCount: 3, liveMaxLatencyDurationCount: 10 } : {}),
          });
          hls = instance;
          hlsRef.current = instance;

          let networkRetries = 0;
          let mediaRetries = 0;

          instance.on(HlsCtor.Events.MANIFEST_PARSED, (_event, data) => {
            networkRetries = 0;
            mediaRetries = 0;
            fatalErrorOccurred = false;
            patch({
              error: null,
              levels: data.levels.map((level, index) => ({
                index,
                label: level.height ? `${level.height}p` : `${Math.round(level.bitrate / 1000)}kbps`,
              })),
              level: instance.currentLevel,
            });
            scheduleRestore(resumeAtSec, shouldPlay);
          });

          instance.on(HlsCtor.Events.FRAG_LOADED, () => {
            networkRetries = 0;
            mediaRetries = 0;
          });

          instance.on(HlsCtor.Events.LEVEL_SWITCHED, (_event, data) => {
            patch({ level: instance.autoLevelEnabled ? -1 : data.level });
          });

          instance.on(HlsCtor.Events.ERROR, (_event, data) => {
            if (!data.fatal) return;
            const failMessage = isLive
              ? "Không tải được luồng kênh. Kênh có thể đang bảo trì hoặc mất tín hiệu."
              : "Không tải được luồng phát. Thử đổi server hoặc tập khác.";

            if (data.type === HlsCtor.ErrorTypes.NETWORK_ERROR) {
              // Luong media truc tiep (HTTP 415) hoac het so lan thu lai -> dung han thay vi lap vo han.
              if (data.response?.code === 415 || networkRetries >= MAX_LIVE_NETWORK_RETRIES) {
                if (
                  data.response?.code !== 415 &&
                  wokeAtMs > 0 &&
                  Date.now() - wokeAtMs < 4000 &&
                  !wakeReloaded &&
                  document.visibilityState === "visible"
                ) {
                  wakeReloaded = true;
                  const curTime =
                    Number.isFinite(video.currentTime) && video.currentTime > 0
                      ? video.currentTime
                      : lastResumeTime;
                  patch({ error: null, waiting: true });
                  attachSource(curTime, wasPlayingBeforeHide || !video.paused);
                  return;
                }
                fatalErrorOccurred = true;
                instance.destroy();
                if (hlsRef.current === instance) hlsRef.current = null;
                patch({ waiting: false, error: failMessage });
                return;
              }
              networkRetries += 1;
              instance.startLoad();
            } else if (data.type === HlsCtor.ErrorTypes.MEDIA_ERROR) {
              if (mediaRetries >= MAX_MEDIA_RETRIES) {
                fatalErrorOccurred = true;
                instance.destroy();
                if (hlsRef.current === instance) hlsRef.current = null;
                patch({ waiting: false, error: failMessage });
                return;
              }
              mediaRetries += 1;
              instance.recoverMediaError();
            } else {
              fatalErrorOccurred = true;
              instance.destroy();
              if (hlsRef.current === instance) hlsRef.current = null;
              patch({ waiting: false, error: failMessage });
            }
          });

          instance.attachMedia(video);
          instance.loadSource(src);
        })
        .catch(() => {
          if (!cancelled) {
            fatalErrorOccurred = true;
            patch({ waiting: false, error: "Không tải được bộ giải mã luồng phát HLS." });
          }
        });
    };

    const onVisibilityChange = () => {
      if (cancelled) return;
      if (document.visibilityState === "hidden") {
        wasHidden = true;
        if (Number.isFinite(video.currentTime) && video.currentTime > 0) {
          lastResumeTime = video.currentTime;
        }
        wasPlayingBeforeHide = !video.paused && !video.ended;
        return;
      }

      if (!wasHidden) return;
      wasHidden = false;
      wokeAtMs = Date.now();
      wakeReloaded = false;

      const hasError = fatalErrorOccurred || errorRef.current !== null || Boolean(video.error);
      if (hasError) {
        const resumeAt =
          Number.isFinite(video.currentTime) && video.currentTime > 0
            ? video.currentTime
            : lastResumeTime;
        patch({ error: null, waiting: true });
        attachSource(resumeAt, wasPlayingBeforeHide);
        return;
      }

      if (hls && !video.ended && (video.readyState < 3 || (wasPlayingBeforeHide && video.paused))) {
        const startPos = isLive ? -1 : lastResumeTime > 0 ? lastResumeTime : undefined;
        try {
          hls.startLoad(startPos);
        } catch {
          // Bo qua neu hls da bi huy trong luc chuyen trang.
        }
        if (wasPlayingBeforeHide && video.paused) {
          video.play().catch(() => undefined);
        }
      }
    };

    const initialStart =
      !isLive && Number.isFinite(startAtRef.current) && startAtRef.current > 0
        ? startAtRef.current
        : 0;
    attachSource(initialStart, false);
    document.addEventListener("visibilitychange", onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      clearMetaRestore();
      hls?.destroy();
      if (hlsRef.current === hls) {
        hlsRef.current = null;
      }
      if (kind === "file" || usedNativeHls) {
        video.removeAttribute("src");
        video.load();
      }
    };
  }, [src, kind, isLive, patch]);

  // Bam theo trang thai that cua the <video> thay vi tu doan.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const sync = () =>
      patch({
        playing: !video.paused && !video.ended,
        ended: video.ended,
        currentTime: video.currentTime,
        duration: Number.isFinite(video.duration) ? video.duration : 0,
        buffered: video.buffered.length ? video.buffered.end(video.buffered.length - 1) : 0,
        volume: video.volume,
        muted: video.muted,
        rate: video.playbackRate,
      });

    const onLoadedMetadata = () => {
      const pending = pendingSeekRef.current;
      if (pending !== null && !isLive && Number.isFinite(video.duration) && video.duration > 0) {
        pendingSeekRef.current = null;
        const clamped = Math.min(Math.max(pending, 0), video.duration);
        video.currentTime = clamped;
        if (hlsRef.current && !isTimeBuffered(video, clamped)) {
          try {
            hlsRef.current.startLoad(clamped);
          } catch {
            // Bo qua neu hls da bi huy.
          }
        }
      }
      sync();
    };

    const onWaiting = () => patch({ waiting: true });
    const onPlaying = () => patch({ waiting: false, playing: true });
    const onError = () =>
      patch({
        waiting: false,
        error: isLive
          ? "Không tải được luồng kênh. Kênh có thể đang bảo trì hoặc mất tín hiệu."
          : "Không phát được tập này. Thử đổi server hoặc tập khác.",
      });

    const events = [
      "timeupdate",
      "progress",
      "play",
      "pause",
      "ended",
      "volumechange",
      "ratechange",
      "seeked",
      "durationchange",
    ] as const;

    video.addEventListener("loadedmetadata", onLoadedMetadata);
    events.forEach((event) => video.addEventListener(event, sync));
    video.addEventListener("waiting", onWaiting);
    video.addEventListener("playing", onPlaying);
    video.addEventListener("canplay", onPlaying);
    video.addEventListener("error", onError);

    return () => {
      video.removeEventListener("loadedmetadata", onLoadedMetadata);
      events.forEach((event) => video.removeEventListener(event, sync));
      video.removeEventListener("waiting", onWaiting);
      video.removeEventListener("playing", onPlaying);
      video.removeEventListener("canplay", onPlaying);
      video.removeEventListener("error", onError);
    };
  }, [patch, isLive]);

  // Tung ham deu chi thao tac tren the <video> qua ref nen khong co phu thuoc nao.
  const play = useCallback(() => videoRef.current?.play().catch(() => undefined), []);
  const pause = useCallback(() => videoRef.current?.pause(), []);

  const toggle = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().catch(() => undefined);
    } else {
      video.pause();
    }
  }, []);

  const seekTo = useCallback(
    (seconds: number) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(seconds)) return;
      const safeTarget = Math.max(0, seconds);
      if (video.readyState < 1) {
        pendingSeekRef.current = safeTarget;
        return;
      }
      pendingSeekRef.current = null;
      const max =
        Number.isFinite(video.duration) && video.duration > 0 ? video.duration : safeTarget;
      const target = Math.min(safeTarget, max);
      video.currentTime = target;
      if (!isLive && hlsRef.current && !isTimeBuffered(video, target)) {
        try {
          hlsRef.current.startLoad(target);
        } catch {
          // Bo qua neu hls da bi huy trong luc tua.
        }
      }
    },
    [isLive],
  );

  const seekBy = useCallback((delta: number) => {
    const video = videoRef.current;
    if (!video) return;
    const max = Number.isFinite(video.duration) ? video.duration : video.currentTime;
    video.currentTime = Math.min(Math.max(video.currentTime + delta, 0), max);
  }, []);

  const setVolume = useCallback((value: number) => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = Math.min(Math.max(value, 0), 1);
    video.muted = video.volume === 0;
  }, []);

  const toggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    // Bo tieng roi mo lai ma am luong dang 0 thi van khong nghe thay gi.
    if (!video.muted && video.volume === 0) {
      video.volume = 0.5;
    }
  }, []);

  const setRate = useCallback((rate: number) => {
    const video = videoRef.current;
    if (video) video.playbackRate = rate;
  }, []);

  const setLevel = useCallback((level: number) => {
    if (hlsRef.current) {
      hlsRef.current.currentLevel = level;
    }
  }, []);

  /**
   * Phai memo hoa: mot object literal se doi tham chieu moi lan render, ma trinh phat
   * render lai theo tung `timeupdate`. Bat cu effect nao dat `controls` vao mang phu
   * thuoc se chay lai vai lan mot giay - dung nhu vay tinh nang nhay toi chuong tung
   * khoa cung nguoi xem tai dung mot moc, tua di dau cung bi keo nguoc ve.
   */
  const controls = useMemo(
    () => ({
      play,
      pause,
      toggle,
      seekTo,
      seekBy,
      setVolume,
      toggleMute,
      setRate,
      setLevel,
    }),
    [play, pause, toggle, seekTo, seekBy, setVolume, toggleMute, setRate, setLevel],
  );

  return { videoRef, state, controls };
}
