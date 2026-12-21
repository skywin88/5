"use client";

import Link from "next/link";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  CheckIcon,
  ChevronDownIcon,
  CloseIcon,
  NextEpisodeIcon,
  PauseIcon,
  PlayIcon,
  PreviousEpisodeIcon,
} from "@/components/ui/icons";
import type { AudioChannel, AudioEpisode } from "@/lib/audio-types";

import {
  Forward15Icon,
  HeadphonesIcon,
  Rewind15Icon,
  SleepTimerIcon,
} from "./AudioIcons";

export type AudioPlaybackRate = 1 | 1.25 | 1.5 | 2;
export type AudioSleepMinutes = 0 | 15 | 30 | 45 | 60 | 90;

export interface SavedAudioProgress {
  channelId: string;
  channelTitle: string;
  episodeId: string;
  episodeTitle: string;
  coverUrl: string;
  time: number;
  duration: number;
  updatedAt: number;
}

export interface AudioTrack {
  channel: AudioChannel;
  episode: AudioEpisode;
}

export interface AudioPlayerContextValue {
  currentTrack: AudioTrack | null;
  playlist: AudioEpisode[];
  playing: boolean;
  loading: boolean;
  error: string | null;
  playbackRate: AudioPlaybackRate;
  sleepMinutes: AudioSleepMinutes;
  sleepRemainingSec: number | null;
  playEpisode: (channel: AudioChannel, episode: AudioEpisode, playlist?: AudioEpisode[]) => void;
  togglePlay: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  seekBy: (deltaSeconds: number) => void;
  setSpeed: (rate: AudioPlaybackRate) => void;
  cycleSpeed: () => void;
  setSleepTimer: (minutes: AudioSleepMinutes) => void;
  nextEpisode: () => void;
  prevEpisode: () => void;
  closePlayer: () => void;
}

export interface AudioProgressContextValue {
  currentTime: number;
  duration: number;
  bufferedPct: number;
  savedProgress: Record<string, SavedAudioProgress>;
}

const PROGRESS_STORAGE_KEY = "rapphim.audio.progress.v1";
const SPEED_OPTIONS: AudioPlaybackRate[] = [1, 1.25, 1.5, 2];
const SLEEP_OPTIONS: AudioSleepMinutes[] = [0, 15, 30, 45, 60, 90];

const AudioPlayerContext = createContext<AudioPlayerContextValue | null>(null);
const AudioProgressContext = createContext<AudioProgressContextValue | null>(null);

export function useAudioPlayer(): AudioPlayerContextValue {
  const ctx = useContext(AudioPlayerContext);
  if (!ctx) {
    throw new Error("useAudioPlayer must be used inside AudioPlayerProvider");
  }
  return ctx;
}

export function useOptionalAudioPlayer(): AudioPlayerContextValue | null {
  return useContext(AudioPlayerContext);
}

export function useAudioProgress(): AudioProgressContextValue {
  const ctx = useContext(AudioProgressContext);
  if (!ctx) {
    throw new Error("useAudioProgress must be used inside AudioPlayerProvider");
  }
  return ctx;
}

export function useOptionalAudioProgress(): AudioProgressContextValue | null {
  return useContext(AudioProgressContext);
}

function progressKey(channelId: string, episodeId: string): string {
  return `${channelId}::${episodeId}`;
}

function readStoredProgress(): Record<string, SavedAudioProgress> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, SavedAudioProgress>;
  } catch {
    return {};
  }
}

function writeStoredProgress(map: Record<string, SavedAudioProgress>): void {
  if (typeof window === "undefined") return;
  try {
    const entries = Object.entries(map)
      .sort((a, b) => (b[1]?.updatedAt ?? 0) - (a[1]?.updatedAt ?? 0))
      .slice(0, 60);
    window.localStorage.setItem(
      PROGRESS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Bo qua neu localStorage bi chan.
  }
}

export function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const whole = Math.floor(seconds);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const s = whole % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function AudioPlayerProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pendingResumeRef = useRef<number | null>(null);
  const lastSaveStampRef = useRef(0);
  const lastTrackedEpisodeIdRef = useRef<string | null>(null);
  const sleepMenuRef = useRef<HTMLDivElement | null>(null);

  const [currentTrack, setCurrentTrack] = useState<AudioTrack | null>(null);
  const [playlist, setPlaylist] = useState<AudioEpisode[]>([]);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [bufferedPct, setBufferedPct] = useState(0);
  const [playbackRate, setPlaybackRate] = useState<AudioPlaybackRate>(1);
  const [sleepMinutes, setSleepMinutes] = useState<AudioSleepMinutes>(0);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [savedProgress, setSavedProgress] = useState<Record<string, SavedAudioProgress>>({});
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const savedProgressRef = useRef<Record<string, SavedAudioProgress>>({});

  // Nap tien do nghe da luu sau khi mount de tranh lech SSR hydration.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const stored = readStoredProgress();
      savedProgressRef.current = stored;
      setSavedProgress(stored);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const persistProgress = useCallback(
    (track: AudioTrack, timeSec: number, durationSec: number) => {
      if (!Number.isFinite(timeSec) || timeSec < 1) return;
      const key = progressKey(track.channel.id, track.episode.id);
      const entry: SavedAudioProgress = {
        channelId: track.channel.id,
        channelTitle: track.channel.title,
        episodeId: track.episode.id,
        episodeTitle: track.episode.title,
        coverUrl: track.episode.coverUrl || track.channel.coverUrl || "",
        time: Math.floor(timeSec),
        duration: Math.floor(durationSec || track.episode.durationSec || 0),
        updatedAt: Date.now(),
      };
      setSavedProgress((prev) => {
        const next = { ...prev, [key]: entry };
        savedProgressRef.current = next;
        writeStoredProgress(next);
        return next;
      });
    },
    [],
  );

  const playEpisode = useCallback(
    (channel: AudioChannel, episode: AudioEpisode, nextPlaylist?: AudioEpisode[]) => {
      const src = (episode.streamUrl || episode.audioUrl || "").trim();
      if (!src) {
        setError("Tập này chưa có liên kết Audio hợp lệ.");
        return;
      }
      const key = progressKey(channel.id, episode.id);
      const stored = savedProgressRef.current[key];
      const resumeSec =
        stored &&
        stored.time > 3 &&
        (!stored.duration || stored.time < stored.duration - 8)
          ? stored.time
          : 0;

      pendingResumeRef.current = resumeSec > 0 ? resumeSec : null;
      setCurrentTrack({ channel, episode });
      if (nextPlaylist && nextPlaylist.length > 0) {
        setPlaylist(nextPlaylist);
      } else if (channel.episodes && channel.episodes.length > 0) {
        setPlaylist(channel.episodes);
      } else {
        setPlaylist([episode]);
      }
      setError(null);
      setLoading(true);
      const nextDuration = episode.durationSec ?? 0;
      currentTimeRef.current = resumeSec;
      durationRef.current = nextDuration;
      setCurrentTime(resumeSec);
      setDuration(nextDuration);
      setBufferedPct(0);

      // Chi ghi nhan 1 luot nghe khi doi sang tap moi.
      if (episode.id && lastTrackedEpisodeIdRef.current !== episode.id) {
        lastTrackedEpisodeIdRef.current = episode.id;
        void fetch(`/api/audio/episodes/${encodeURIComponent(episode.id)}/play`, {
          method: "POST",
        }).catch(() => {});
      }

      const audio = audioRef.current;
      if (audio) {
        audio.preload = "auto";
        audio.src = src;
        audio.playbackRate = playbackRate;
        void audio.play().catch(() => {
          setPlaying(false);
          setLoading(false);
        });
      }
    },
    [playbackRate],
  );

  const togglePlay = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    if (audio.paused) {
      void audio.play().catch(() => {
        setError("Trình duyệt tạm chặn tự phát. Vui lòng bấm Play lần nữa.");
      });
    } else {
      audio.pause();
    }
  }, [currentTrack]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
  }, []);

  const seekTo = useCallback(
    (seconds: number) => {
      const audio = audioRef.current;
      if (!audio || !currentTrack) return;
      const max =
        Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationRef.current;
      const target = Math.max(0, max > 0 ? Math.min(max, seconds) : seconds);
      audio.currentTime = target;
      currentTimeRef.current = target;
      setCurrentTime(target);
      persistProgress(currentTrack, target, max);
    },
    [currentTrack, persistProgress],
  );

  const seekBy = useCallback(
    (deltaSeconds: number) => {
      const audio = audioRef.current;
      if (!audio) return;
      seekTo((audio.currentTime || 0) + deltaSeconds);
    },
    [seekTo],
  );

  const setSpeed = useCallback((rate: AudioPlaybackRate) => {
    setPlaybackRate(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, []);

  const cycleSpeed = useCallback(() => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const next = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setSpeed(next);
  }, [playbackRate, setSpeed]);

  const setSleepTimer = useCallback((minutes: AudioSleepMinutes) => {
    setSleepMinutes(minutes);
    setSleepRemainingSec(minutes > 0 ? minutes * 60 : null);
    setSleepMenuOpen(false);
  }, []);

  const currentIdx = useMemo(() => {
    if (!currentTrack || playlist.length === 0) return -1;
    return playlist.findIndex((ep) => ep.id === currentTrack.episode.id);
  }, [currentTrack, playlist]);

  const nextEpisode = useCallback(() => {
    if (!currentTrack || currentIdx < 0 || currentIdx >= playlist.length - 1) return;
    playEpisode(currentTrack.channel, playlist[currentIdx + 1], playlist);
  }, [currentIdx, currentTrack, playEpisode, playlist]);

  const prevEpisode = useCallback(() => {
    if (!currentTrack || currentIdx <= 0) return;
    playEpisode(currentTrack.channel, playlist[currentIdx - 1], playlist);
  }, [currentIdx, currentTrack, playEpisode, playlist]);

  const closePlayer = useCallback(() => {
    const audio = audioRef.current;
    if (audio && currentTrack) {
      persistProgress(
        currentTrack,
        audio.currentTime || currentTimeRef.current,
        audio.duration || durationRef.current,
      );
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    currentTimeRef.current = 0;
    durationRef.current = 0;
    setCurrentTrack(null);
    setPlaying(false);
    setLoading(false);
    setError(null);
    setCurrentTime(0);
    setDuration(0);
    setBufferedPct(0);
    setSleepMinutes(0);
    setSleepRemainingSec(null);
    setSleepMenuOpen(false);
    lastTrackedEpisodeIdRef.current = null;
  }, [currentTrack, persistProgress]);

  // Dong popover hen gio khi click ra ngoai hoac bam phim Escape.
  useEffect(() => {
    if (!sleepMenuOpen) return;
    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (sleepMenuRef.current && target && !sleepMenuRef.current.contains(target)) {
        setSleepMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSleepMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("touchstart", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("touchstart", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [sleepMenuOpen]);

  const sleepActive = sleepRemainingSec !== null;

  // Dem nguoc hen gio tat nhac.
  useEffect(() => {
    if (!sleepActive) return;
    const timer = window.setInterval(() => {
      setSleepRemainingSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          audioRef.current?.pause();
          setSleepMinutes(0);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sleepActive]);

  // Ap toc do phat khi thay doi.
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackRate;
    }
  }, [playbackRate]);

  const updateBufferedPct = useCallback((audio: HTMLAudioElement, totalDur: number) => {
    if (!totalDur || totalDur <= 0 || audio.buffered.length === 0) {
      setBufferedPct(0);
      return;
    }
    try {
      const end = audio.buffered.end(audio.buffered.length - 1);
      setBufferedPct(Math.min(100, Math.max(0, (end / totalDur) * 100)));
    } catch {
      setBufferedPct(0);
    }
  }, []);

  const handleLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      durationRef.current = audio.duration;
      setDuration(audio.duration);
    }
    if (pendingResumeRef.current !== null && pendingResumeRef.current > 0) {
      const target =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? Math.min(pendingResumeRef.current, Math.max(0, audio.duration - 2))
          : pendingResumeRef.current;
      audio.currentTime = target;
      currentTimeRef.current = target;
      setCurrentTime(target);
      pendingResumeRef.current = null;
    }
    updateBufferedPct(audio, Number.isFinite(audio.duration) ? audio.duration : durationRef.current);
    setLoading(false);
  }, [updateBufferedPct]);

  const handleTimeUpdate = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    const nowTime = audio.currentTime || 0;
    const totalDur =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : durationRef.current;
    currentTimeRef.current = nowTime;
    setCurrentTime(nowTime);
    if (totalDur > 0 && totalDur !== durationRef.current) {
      durationRef.current = totalDur;
      setDuration(totalDur);
    }
    updateBufferedPct(audio, totalDur);
    const stamp = Date.now();
    if (stamp - lastSaveStampRef.current >= 4000) {
      lastSaveStampRef.current = stamp;
      persistProgress(currentTrack, nowTime, totalDur);
    }
  }, [currentTrack, persistProgress, updateBufferedPct]);

  const handleEnded = useCallback(() => {
    if (currentTrack) {
      persistProgress(currentTrack, durationRef.current, durationRef.current);
    }
    if (currentTrack && currentIdx >= 0 && currentIdx < playlist.length - 1) {
      playEpisode(currentTrack.channel, playlist[currentIdx + 1], playlist);
    } else {
      setPlaying(false);
    }
  }, [currentIdx, currentTrack, persistProgress, playEpisode, playlist]);

  const contextValue = useMemo<AudioPlayerContextValue>(
    () => ({
      currentTrack,
      playlist,
      playing,
      loading,
      error,
      playbackRate,
      sleepMinutes,
      sleepRemainingSec,
      playEpisode,
      togglePlay,
      pause,
      seekTo,
      seekBy,
      setSpeed,
      cycleSpeed,
      setSleepTimer,
      nextEpisode,
      prevEpisode,
      closePlayer,
    }),
    [
      currentTrack,
      playlist,
      playing,
      loading,
      error,
      playbackRate,
      sleepMinutes,
      sleepRemainingSec,
      playEpisode,
      togglePlay,
      pause,
      seekTo,
      seekBy,
      setSpeed,
      cycleSpeed,
      setSleepTimer,
      nextEpisode,
      prevEpisode,
      closePlayer,
    ],
  );

  const progressValue = useMemo<AudioProgressContextValue>(
    () => ({
      currentTime,
      duration,
      bufferedPct,
      savedProgress,
    }),
    [currentTime, duration, bufferedPct, savedProgress],
  );

  const coverUrl = currentTrack?.episode.coverUrl || currentTrack?.channel.coverUrl || "";

  return (
    <AudioPlayerContext.Provider value={contextValue}>
      <AudioProgressContext.Provider value={progressValue}>
        {children}

        <audio
          ref={audioRef}
          preload={currentTrack ? "auto" : "metadata"}
          onPlay={() => {
            setPlaying(true);
            setLoading(false);
          }}
          onPause={() => setPlaying(false)}
          onWaiting={() => setLoading(true)}
          onCanPlay={() => setLoading(false)}
          onProgress={() => {
            const audio = audioRef.current;
            if (audio) updateBufferedPct(audio, durationRef.current);
          }}
          onLoadedMetadata={handleLoadedMetadata}
          onTimeUpdate={handleTimeUpdate}
          onEnded={handleEnded}
          onError={() => {
            setLoading(false);
            setPlaying(false);
            setError("Không phát được luồng Audio này.");
          }}
        />

      {enabled && currentTrack && (
        <aside
          aria-label="Trình phát Audio thu gọn"
          className="fixed inset-x-2 bottom-[calc(4.5rem+max(12px,env(safe-area-inset-bottom))+var(--ad-safe-bottom,0px))] z-40 rounded-2xl border border-brand/35 bg-surface/95 px-3 py-2.5 shadow-2xl shadow-black/60 backdrop-blur-2xl sm:inset-x-4 sm:px-4 md:bottom-[calc(1rem+var(--ad-safe-bottom,0px))] md:left-[5.75rem] md:right-6 md:py-3"
        >
          <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-4">
            {/* Thong tin kenh va tap */}
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3 md:w-[30%] md:shrink-0">
              <Link
                href="/audio"
                className="relative grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-canvas sm:size-11"
              >
                {coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={coverUrl}
                    alt={currentTrack.channel.title}
                    className="size-full object-cover"
                  />
                ) : (
                  <HeadphonesIcon width={20} height={20} className="text-brand" />
                )}
              </Link>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-fg">
                  {currentTrack.episode.title}
                </p>
                <p className="truncate text-[11px] text-muted">
                  <Link href="/audio" className="hover:text-brand">
                    {currentTrack.channel.title}
                  </Link>
                  {error ? ` · ${error}` : loading ? " · Đang đệm…" : ""}
                </p>
              </div>

              <button
                type="button"
                onClick={closePlayer}
                aria-label="Đóng trình phát Audio"
                className="grid size-9 shrink-0 place-items-center rounded-full bg-chip text-muted transition hover:text-fg md:hidden"
              >
                <CloseIcon width={15} height={15} />
              </button>
            </div>

            {/* Nut dieu khien + thanh tien do */}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex items-center justify-center gap-1.5 sm:gap-2.5">
                <button
                  type="button"
                  onClick={prevEpisode}
                  disabled={currentIdx <= 0}
                  aria-label="Tập trước"
                  className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-chip hover:text-fg disabled:opacity-30 md:size-8"
                >
                  <PreviousEpisodeIcon width={17} height={17} />
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(-15)}
                  aria-label="Tua lùi 15 giây"
                  className="grid size-9 place-items-center rounded-full text-fg transition hover:bg-chip hover:text-brand md:size-8"
                >
                  <Rewind15Icon width={19} height={19} />
                </button>

                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={playing ? "Tạm dừng" : "Phát Audio"}
                  className="grid size-10 place-items-center rounded-full bg-brand text-brand-fg shadow-md transition hover:brightness-110 md:size-9"
                >
                  {playing ? <PauseIcon width={18} height={18} /> : <PlayIcon width={18} height={18} />}
                </button>

                <button
                  type="button"
                  onClick={() => seekBy(15)}
                  aria-label="Tua tới 15 giây"
                  className="grid size-9 place-items-center rounded-full text-fg transition hover:bg-chip hover:text-brand md:size-8"
                >
                  <Forward15Icon width={19} height={19} />
                </button>

                <button
                  type="button"
                  onClick={nextEpisode}
                  disabled={currentIdx < 0 || currentIdx >= playlist.length - 1}
                  aria-label="Tập tiếp theo"
                  className="grid size-9 place-items-center rounded-full text-muted transition hover:bg-chip hover:text-fg disabled:opacity-30 md:size-8"
                >
                  <NextEpisodeIcon width={17} height={17} />
                </button>
              </div>

              <AudioMiniPlayerProgress seekTo={seekTo} />
            </div>

            {/* Toc do + Hen gio tat + Dong */}
            <div className="flex items-center justify-between gap-2 md:justify-end">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={cycleSpeed}
                  title="Đổi tốc độ phát"
                  className="inline-flex h-9 items-center justify-center rounded-full border border-border bg-canvas/85 px-3 font-mono text-[11px] font-bold text-fg transition hover:border-brand/50 hover:text-brand md:h-8 md:px-2.5"
                >
                  {playbackRate}x
                </button>

                {sleepRemainingSec !== null && (
                  <span className="inline-flex h-7 items-center rounded-full border border-brand/30 bg-brand/15 px-2.5 font-mono text-[10px] font-bold tabular-nums text-brand">
                    {formatAudioTime(sleepRemainingSec)}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <div ref={sleepMenuRef} className="relative">
                  <button
                    type="button"
                    aria-label="Hẹn giờ tắt Audio"
                    aria-haspopup="listbox"
                    aria-expanded={sleepMenuOpen}
                    onClick={() => setSleepMenuOpen((prev) => !prev)}
                    className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-[11px] font-semibold transition focus-visible:outline-2 focus-visible:outline-brand md:h-8 md:px-2.5 ${
                      sleepMinutes > 0
                        ? "border-brand/55 bg-brand/15 text-brand"
                        : "border-border bg-canvas/85 text-fg hover:border-brand/50 hover:text-brand"
                    }`}
                  >
                    <SleepTimerIcon width={14} height={14} className="shrink-0 text-brand" />
                    <span className="whitespace-nowrap">
                      {sleepMinutes === 0 ? "Tắt hẹn giờ" : `${sleepMinutes}p`}
                    </span>
                    <ChevronDownIcon
                      width={13}
                      height={13}
                      className={`shrink-0 opacity-75 transition-transform duration-200 ${
                        sleepMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {sleepMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Chọn thời gian hẹn giờ tắt"
                      className="absolute bottom-full right-0 z-50 mb-2 min-w-[164px] rounded-2xl border border-border/80 bg-surface/95 p-1.5 shadow-2xl shadow-black/70 backdrop-blur-xl"
                    >
                      {SLEEP_OPTIONS.map((m) => {
                        const selected = sleepMinutes === m;
                        return (
                          <button
                            key={m}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => setSleepTimer(m)}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-xs transition ${
                              selected
                                ? "bg-brand/18 font-bold text-brand"
                                : "font-medium text-fg hover:bg-chip"
                            }`}
                          >
                            <span>{m === 0 ? "Tắt hẹn giờ" : `${m}p`}</span>
                            {selected && <CheckIcon width={14} height={14} className="shrink-0 text-brand" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={closePlayer}
                  aria-label="Đóng trình phát Audio"
                  className="hidden size-8 place-items-center rounded-full bg-chip text-muted transition hover:text-fg md:grid"
                >
                  <CloseIcon width={15} height={15} />
                </button>
              </div>
            </div>
          </div>
        </aside>
      )}
      </AudioProgressContext.Provider>
    </AudioPlayerContext.Provider>
  );
}

function AudioMiniPlayerProgress({ seekTo }: { seekTo: (seconds: number) => void }) {
  const { currentTime, duration } = useAudioProgress();
  const safeDuration = duration > 0 ? duration : 100;

  return (
    <div className="flex items-center gap-2 text-[10px] font-mono text-muted">
      <span className="w-10 text-right tabular-nums">{formatAudioTime(currentTime)}</span>
      <input
        type="range"
        aria-label="Thanh thời lượng Audio"
        min={0}
        max={safeDuration}
        step={1}
        value={Math.min(currentTime, safeDuration)}
        onChange={(e) => seekTo(Number(e.target.value))}
        className="h-1.5 flex-1 cursor-pointer accent-[var(--brand)]"
      />
      <span className="w-10 tabular-nums">{formatAudioTime(duration)}</span>
    </div>
  );
}
