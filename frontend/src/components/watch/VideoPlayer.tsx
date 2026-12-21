"use client";

import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Maximize2, MessageSquareText, Minimize2 } from "lucide-react";

import { PlayerOverlayBanner, PlayerPauseAdOverlay } from "@/components/ads/AdOverlayChrome";
import { useSiteRuntime, type AdItem } from "@/components/ads/SiteRuntimeProvider";
import { VideoPrerollOverlay } from "@/components/ads/VideoPrerollOverlay";
import { GuestLogoutButton } from "@/components/auth/GuestLogoutButton";
import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { DanmakuOverlay, type DanmakuOverlayItem } from "@/components/watch/DanmakuOverlay";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DefaultViewIcon,
  ExitFullscreenIcon,
  FullscreenIcon,
  MicIcon,
  NextEpisodeIcon,
  PauseIcon,
  PictureInPictureIcon,
  PlayIcon,
  RotateScreenIcon,
  PreviousEpisodeIcon,
  ReplayIcon,
  SeekBackIcon,
  SeekForwardIcon,
  SettingsIcon,
  SubtitleIcon,
  TheaterIcon,
  VolumeHighIcon,
  VolumeLowIcon,
  VolumeMutedIcon,
} from "@/components/ui/icons";
import {
  AUDIO_PRESETS,
  EQ_BANDS,
  EQ_RANGE_DB,
  MAX_BOOST,
  useAudioChain,
  type AudioChain,
} from "@/components/watch/useAudioChain";
import { useDub } from "@/components/watch/useDub";
import { usePlayer, type SourceKind } from "@/components/watch/usePlayer";
import { TitleLogoDisplay } from "@/components/movie/TitleLogoDisplay";
import { useHydrated, useLocalStorage } from "@/lib/browser-store";
import type { Chapter } from "@/lib/library";
import {
  computeLivePosition,
  computeSyncCorrection,
  type RoomPlaybackAction,
  type SyncCommand,
} from "@/lib/room";
import {
  shouldAcceptHeartbeat,
  shouldAcceptRoomState,
  shouldTriggerHostAnchor,
} from "@/lib/room-sync-engine";
import type { Subtitle } from "@/lib/types";

interface VideoPlayerProps {
  src: string;
  title: string;
  /** Vi tri bat dau, dung de xem tiep dung cho. */
  startAt?: number;
  onProgress?: (seconds: number, duration: number) => void;
  theater: boolean;
  onToggleTheater: () => void;
  onNext?: () => void;
  /** Ve tap truoc. Khong truyen nghia la dang o tap dau. */
  onPrevious?: () => void;
  /** Goi khi luong khong phat duoc, de tang tren roi ve trinh phat cua nguon. */
  onUnplayable?: () => void;
  /** Anh dai dien, hien trong luc cho luong tai ve. */
  poster?: string | null;
  /** Chuong cua tap dang xem, da sap theo thoi gian. */
  chapters?: Chapter[];
  /** Yeu cau nhay toi mot giay, gui tu danh sach chuong ben ngoai khung phat. */
  seekRequest?: { at: number; id: number } | null;
  /** HLS hay file roi. Kho rieng de nguyen mp4/mkv nen phai gan thang vao the video. */
  sourceKind?: SourceKind;
  /** Cac duong phu de roi; chi kho rieng moi co, hai nguon cong cong luon rong. */
  subtitles?: Subtitle[];
  /**
   * Dang o tap thu may tren tong so, vi du "Tap 5/24".
   *
   * Hien ngay trong khung phat de khong phai keo xuong danh sach tap moi biet.
   */
  episodeLabel?: string | null;
  /** Ten tap ke tiep, hien tren man hinh het tap de biet sap xem gi. */
  nextEpisodeName?: string | null;
  /** Kenh phat truc tiep: an thanh tua + thoi luong (tua khong y nghia voi live). */
  live?: boolean;
  /** Lenh dong bo tu phong xem chung (play/pause/seek/rate). */
  syncCommand?: SyncCommand | null;
  /** Bao ra ngoai khi nguoi dung thuc hien thao tac phat/tam dung/tua/toc do trong phong. */
  onSyncAction?: (action: RoomPlaybackAction, time: number, playbackRate?: number) => void;
  /** Lay phien ban trang thai cuoi cung ma client da gui len server. */
  getLastSentVersion?: () => number;
  /** Quyen dieu khien phat trong phong xem chung (mac dinh true). */
  canControlPlayback?: boolean;
  /** Co phai chu phong hay khong (chi chu phong moi phat anchor). */
  isRoomHost?: boolean;
  /** Tat quang cao preroll khi xem chung de khong lech nhip phong. */
  disablePreroll?: boolean;
  /** URL Title Logo PNG tu TMDB/Admin cho overlay goc duoi-trai. */
  titleLogoUrl?: string | null;
  /** Dang giai logo tren backend: tranh chop chu mac dinh truoc khi logo hien. */
  titleLogoPending?: boolean;
  /** Ten hien thi tieng Viet cho Fallback Typography & meta overlay. */
  overlayTitle?: string | null;
  /** Ten tap dang phat hoac ten goc. */
  overlaySubtitle?: string | null;
  /** Thoi luong / chat luong / ngon ngu ngan gon. */
  overlayMeta?: string | null;
  /** Mo ta ngan 1-2 dong cho man hinh lon. */
  overlaySynopsis?: string | null;
  /** Bat/tat overlay theo cau hinh Admin toan cuc & tung phim. */
  allowTitleOverlay?: boolean;
  /** Gioi han thoi gian xem thu (giay) cho tai khoan Khach. */
  guestLimitSeconds?: number | null;
  /** Danh sach chu chay Danmaku dang hien thi tren trinh phat. */
  danmakuItems?: DanmakuOverlayItem[];
  /** Cho phep hien nut bat/tat Danmaku tren thanh dieu khien trinh phat. */
  danmakuEnabled?: boolean;
  /** Goi khi nguoi dung cham/click vao khung phat (de mo khoa audio voice). */
  onUserInteract?: () => void;
  /** Che do khung doc cho phim ngan / video quay doc. */
  verticalMode?: boolean;
  /** Bao kich thuoc video goc khi metadata tai xong de tu nhan dien doc/ngang. */
  onVideoDimensions?: (width: number, height: number) => void;
}

const DEFAULT_GUEST_LIMIT_SEC = 600;

const RATES = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];

/** Cac buoc tua nhanh cho nguoi dung chon, tinh bang giay. */
const SEEK_STEPS = [5, 10, 15, 30];
const HIDE_DELAY_MS = 2600;

/** Qua khoang nay ma chua doc duoc thoi luong thi coi nhu luong khong phat duoc. */
const UNPLAYABLE_TIMEOUT_MS = 12000;

/** Het tap thi cho bay nhieu giay truoc khi tu sang tap ke. */
const AUTO_NEXT_SECONDS = 5;

/** Mang rong dung chung de khong tao mang moi moi lan render khi tat quang cao. */
const NO_ADS: AdItem[] = [];
const NO_DANMAKU: DanmakuOverlayItem[] = [];
const DANMAKU_VISIBLE_KEY = "rapphim.danmakuVisible";

/** Khoang cach toi thieu giua hai mid-roll theo chu ky, tinh bang giay. */
const MIN_MIDROLL_INTERVAL_SEC = 60;

/**
 * Che do thuyet minh dang TAT (dich vu ML nang qua suc homelab). Nut chi hien khi dat
 * bien NEXT_PUBLIC_DUB_ENABLED=true luc build va co chay dich vu dub.
 */
const DUB_ENABLED = process.env.NEXT_PUBLIC_DUB_ENABLED === "true";

/**
 * {@code ScreenOrientation.lock} chua co trong lib DOM cua TypeScript ban nay, trong
 * khi moi trinh duyet di dong deu co. Khai bao lai dung phan can dung thay vi ha muc
 * kiem tra kieu cua ca tep.
 */
type LockableOrientation = ScreenOrientation & {
  lock?: (orientation: "landscape") => Promise<void>;
};

function lockableOrientation(): LockableOrientation | null {
  if (typeof screen === "undefined" || !screen.orientation) return null;
  return screen.orientation as LockableOrientation;
}

/** Khoang nhay toi thieu (giay) de hien thong bao Hoan tac sau khi tua. */
const MIN_UNDO_SEEK_JUMP_S = 3;

/** Chuoi bam nut/phim tua nhanh trong khoang nay se gom ve cung mot moc goc de hoan tac. */
const SEEK_BURST_WINDOW_MS = 1400;

/** Doi nhip bam nhanh ket thuc truoc khi hien toast Hoan tac. */
const SEEK_BURST_DEBOUNCE_MS = 350;

/** Ghi lai am luong de lan sau mo phim khong bi giat minh. */
const VOLUME_KEY = "rapphim.volume";

/** Buoc tua nhanh, ap dung cho moi phim chu khong rieng bo nao. */
const SEEK_STEP_KEY = "rapphim.seekstep";

/** Co tu chuyen sang tap ke khi het tap hay khong. Ap dung cho moi phim. */
const AUTOPLAY_KEY = "rapphim.autoplay";

const parseSeekStep = (value: unknown): number | null =>
  typeof value === "number" && SEEK_STEPS.includes(value) ? value : null;

const parseAutoplay = (value: unknown): boolean | null =>
  typeof value === "boolean" ? value : null;

type Panel = "root" | "rate" | "quality" | "seek" | "subtitle" | "audio";

interface Nudge {
  id: number;
  seconds: number;
}

/** Thong bao ngan trong khung phat, kem mot hanh dong hoan tac neu can. */
interface Toast {
  id: number;
  text: string;
  undo?: () => void;
  /** Thoi gian hien, mac dinh {@link TOAST_MS}. */
  ms?: number;
}

/** Du lau de doc xong cau va voi tay bam Hoan tac. */
const TOAST_MS = 6000;

/** Loi xac nhan sau khi hoan tac thi ngan thoi, chi de biet la da nhan duoc. */
const CONFIRM_MS = 1800;

/** Khop voi thoi gian cua .player-toast-leaving trong globals.css. */
const TOAST_FADE_MS = 220;

/** Gui tien do xem hien tai ra tang tren ngay khi tam dung, tua hoac roi tab. */
function flushResume(
  video: Pick<HTMLVideoElement, "currentTime" | "duration"> | null,
  onProgress?: (seconds: number, duration: number) => void,
  guestLimit: number | null = null,
): boolean {
  if (!onProgress || !video) return false;
  const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
  if (duration <= 0) return false;
  const currentTime =
    Number.isFinite(video.currentTime) && video.currentTime >= 0 ? video.currentTime : 0;
  const reported =
    guestLimit !== null ? Math.min(currentTime, Math.max(0, guestLimit - 1)) : currentTime;
  onProgress(reported, duration);
  return true;
}

const NOOP_DUB: ReturnType<typeof useDub> = {
  status: "idle",
  progress: null,
  enabled: false,
  error: null,
  start: async () => undefined,
  stop: () => undefined,
  toggle: () => undefined,
};

function VideoPlayerWithDub(props: VideoPlayerProps) {
  const player = usePlayer(
    props.src,
    props.sourceKind ?? "hls",
    Boolean(props.live),
    props.startAt ?? 0,
  );
  const dub = useDub(player.videoRef, props.src);
  return <VideoPlayerCore {...props} player={player} dub={dub} />;
}

function VideoPlayerNoDub(props: VideoPlayerProps) {
  const player = usePlayer(
    props.src,
    props.sourceKind ?? "hls",
    Boolean(props.live),
    props.startAt ?? 0,
  );
  return <VideoPlayerCore {...props} player={player} dub={NOOP_DUB} />;
}

export function VideoPlayer(props: VideoPlayerProps) {
  return DUB_ENABLED ? <VideoPlayerWithDub {...props} /> : <VideoPlayerNoDub {...props} />;
}

function VideoPlayerCore({
  src,
  title,
  startAt = 0,
  onProgress,
  theater,
  onToggleTheater,
  onNext,
  onPrevious,
  onUnplayable,
  poster,
  chapters,
  seekRequest,
  subtitles,
  episodeLabel,
  nextEpisodeName,
  live = false,
  syncCommand,
  onSyncAction,
  getLastSentVersion,
  canControlPlayback = true,
  isRoomHost = false,
  disablePreroll = false,
  titleLogoUrl = null,
  titleLogoPending = false,
  overlayTitle = null,
  overlaySubtitle = null,
  overlayMeta = null,
  overlaySynopsis = null,
  allowTitleOverlay = true,
  guestLimitSeconds,
  danmakuItems = NO_DANMAKU,
  danmakuEnabled = false,
  onUserInteract,
  verticalMode = false,
  onVideoDimensions,
  player,
  dub,
}: VideoPlayerProps & {
  player: ReturnType<typeof usePlayer>;
  dub: ReturnType<typeof useDub>;
}) {
  const pathname = usePathname() || "/phimhay";
  const { loaded: viewerLoaded, mode: viewerMode } = useViewerSession();
  const { videoRef, state, controls } = player;
  const shellRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<number | null>(null);
  const pointerTypeRef = useRef<string>("mouse");

  const [visible, setVisible] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [roomAutoplayMuted, setRoomAutoplayMuted] = useState(false);

  // Dang khoa huong ngang hay khong. Khai bao canh `fullscreen` vi hai thu di lien
  // nhau: thoat toan man hinh la trinh duyet bo luon khoa huong.
  const [rotated, setRotated] = useState(false);
  const [panel, setPanel] = useState<Panel | null>(null);
  const [scrub, setScrub] = useState<number | null>(null);
  const [nudge, setNudge] = useState<Nudge | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [toastLeaving, setToastLeaving] = useState(false);
  const [toastHeld, setToastHeld] = useState(false);
  const [introDoneForSrc, setIntroDoneForSrc] = useState<string | null>(null);

  // Cai chop tron o giua moi lan phat / tam dung, giong YouTube. Chi la phan nhin,
  // khong dinh gi toi logic phat.
  const [flash, setFlash] = useState<{ id: number; playing: boolean } | null>(null);

  const { adsEnabled, adsConfig, playerConfig, isMobile, getAds, trackTelemetry } = useSiteRuntime();

  const [savedVolume, setSavedVolume] = useLocalStorage<number>(
    VOLUME_KEY,
    1,
    (value) => (typeof value === "number" && value >= 0 && value <= 1 ? value : null),
  );

  const fallbackSeekStep =
    playerConfig.defaultSeekStepSec > 0 ? playerConfig.defaultSeekStepSec : 10;
  const [seekStep, setSeekStep] = useLocalStorage<number>(
    SEEK_STEP_KEY,
    fallbackSeekStep,
    parseSeekStep,
  );

  // Tu chuyen tap khi het, mac dinh bat. Nho qua localStorage cho moi phim.
  const [autoplayNext, setAutoplayNext] = useLocalStorage<boolean>(
    AUTOPLAY_KEY,
    playerConfig.autoNextEpisode,
    parseAutoplay,
  );
  const [danmakuVisible, setDanmakuVisible] = useLocalStorage<boolean>(
    DANMAKU_VISIBLE_KEY,
    true,
    parseAutoplay,
  );
  const adsAllowed = !live && !disablePreroll && adsEnabled;
  const rawGuestLimit =
    guestLimitSeconds !== undefined
      ? guestLimitSeconds
      : !live && viewerLoaded && viewerMode !== "user"
        ? DEFAULT_GUEST_LIMIT_SEC
        : null;
  const guestLimit =
    typeof rawGuestLimit === "number" && Number.isFinite(rawGuestLimit) && rawGuestLimit > 0
      ? rawGuestLimit
      : null;
  const guestLimitReached = Boolean(
    guestLimit !== null &&
      !live &&
      (state.currentTime >= guestLimit ||
        (state.ended && state.duration >= Math.max(60, guestLimit - 30))),
  );

  const clampTimeForGuest = useCallback(
    (seconds: number) => (guestLimit !== null ? Math.min(seconds, guestLimit) : seconds),
    [guestLimit],
  );
  const prerollAds = useMemo(
    () => (adsAllowed && adsConfig.prerollEnabled ? getAds("player_preroll") : NO_ADS),
    [adsAllowed, adsConfig.prerollEnabled, getAds],
  );
  const midrollAds = useMemo(
    () => (adsAllowed && adsConfig.masterEnabled ? getAds("player_midroll") : NO_ADS),
    [adsAllowed, adsConfig.masterEnabled, getAds],
  );
  const postrollAds = useMemo(
    () => (adsAllowed && adsConfig.masterEnabled ? getAds("player_postroll") : NO_ADS),
    [adsAllowed, adsConfig.masterEnabled, getAds],
  );
  const prerollAd = prerollAds[0];
  const midrollAd = midrollAds[0];
  const postrollAd = postrollAds[0];
  const overlayAd = useMemo(
    () => (adsAllowed && adsConfig.masterEnabled ? getAds("player_overlay")[0] : undefined),
    [adsAllowed, adsConfig.masterEnabled, getAds],
  );
  const pauseAd = useMemo(
    () =>
      !live && !disablePreroll && adsEnabled && adsConfig.masterEnabled
        ? getAds("player_pause")[0]
        : undefined,
    [live, disablePreroll, adsEnabled, adsConfig.masterEnabled, getAds],
  );

  const [prerollDoneForSrc, setPrerollDoneForSrc] = useState<string | null>(null);
  const [midrollActiveKey, setMidrollActiveKey] = useState<string | null>(null);
  const [startedSrc, setStartedSrc] = useState<string | null>(null);
  const [pauseDismissed, setPauseDismissed] = useState(false);
  const [postrollDoneForSrc, setPostrollDoneForSrc] = useState<string | null>(null);
  const [overlayClosedForSrc, setOverlayClosedForSrc] = useState<string | null>(null);
  // Moc mid-roll da chay cua tap dang xem: cue cuoi cung va so quang cao da chen.
  const midrollCueRef = useRef({ src: "", cue: 0, count: 0, primed: false });

  const showPreroll = Boolean(prerollAd && prerollDoneForSrc !== src);
  const showMidroll = Boolean(
    midrollAd && midrollActiveKey !== null && midrollActiveKey.startsWith(`${src}::`),
  );
  const showPostroll = Boolean(
    postrollAd && state.ended && !state.error && postrollDoneForSrc !== src,
  );
  const showOverlayAd = Boolean(
    overlayAd &&
      startedSrc === src &&
      overlayClosedForSrc !== src &&
      !state.ended &&
      !showPreroll &&
      !showMidroll,
  );
  const adBreakActive = showPreroll || showMidroll || showPostroll;
  const showPauseAd = Boolean(
    pauseAd &&
      !guestLimitReached &&
      startedSrc === src &&
      !pauseDismissed &&
      !state.playing &&
      !state.waiting &&
      !state.ended &&
      !state.error &&
      !showPreroll &&
      !showMidroll,
  );

  const trackPreroll = useCallback(
    (evt: "impression" | "click", item?: AdItem) => {
      const target = item ?? prerollAd;
      if (target) trackTelemetry(target.id, evt);
    },
    [prerollAd, trackTelemetry],
  );

  const donePreroll = useCallback(() => {
    setPrerollDoneForSrc(src);
    if (guestLimit !== null && (videoRef.current?.currentTime ?? 0) >= guestLimit) return;
    controls.play();
  }, [src, controls, guestLimit, videoRef]);

  const trackMidroll = useCallback(
    (evt: "impression" | "click", item?: AdItem) => {
      const target = item ?? midrollAd;
      if (target) trackTelemetry(target.id, evt);
    },
    [midrollAd, trackTelemetry],
  );

  const trackPostroll = useCallback(
    (evt: "impression" | "click", item?: AdItem) => {
      const target = item ?? postrollAd;
      if (target) trackTelemetry(target.id, evt);
    },
    [postrollAd, trackTelemetry],
  );

  const donePostroll = useCallback(() => setPostrollDoneForSrc(src), [src]);

  const trackOverlayAd = useCallback(
    (evt: "impression" | "click") => {
      if (overlayAd) trackTelemetry(overlayAd.id, evt);
    },
    [overlayAd, trackTelemetry],
  );

  const closeOverlayAd = useCallback(() => setOverlayClosedForSrc(src), [src]);

  const doneMidroll = useCallback(() => {
    setMidrollActiveKey(null);
    if (guestLimit !== null && (videoRef.current?.currentTime ?? 0) >= guestLimit) return;
    controls.play();
  }, [controls, guestLimit, videoRef]);

  const resumeFromPauseAd = useCallback(() => {
    if (guestLimit !== null && (videoRef.current?.currentTime ?? 0) >= guestLimit) return;
    controls.play();
  }, [controls, guestLimit, videoRef]);

  const dismissPauseAd = useCallback(() => setPauseDismissed(true), []);

  const trackPauseAd = useCallback(
    (evt: "impression" | "click") => {
      if (pauseAd) trackTelemetry(pauseAd.id, evt);
    },
    [pauseAd, trackTelemetry],
  );

  const audio = useAudioChain(videoRef, src);

  // ------------------------------------------------------------ anh trong anh

  /**
   * Trinh duyet co ho tro anh trong anh khong.
   *
   * <p>Suy ra sau khi hydrate chu khong doc {@code document} ngay luc render: phia
   * server khong co {@code document}, doc som se lam HTML hai ben lech nhau.</p>
   */
  const hydrated = useHydrated();
  const [pip, setPip] = useState(false);
  const [pipSupported, setPipSupported] = useState(false);
  const [pseudoFullscreen, setPseudoFullscreen] = useState(false);
  const [fillZoom, setFillZoom] = useState(false);
  const isFsLocked = fullscreen || pseudoFullscreen || rotated;

  // Dong bo class player-fs-lock tren <html> de an thanh dieu huong noi va khoa cuon nen.
  useEffect(() => {
    const root = document.documentElement;
    if (isFsLocked) {
      root.classList.add("player-fs-lock");
    } else if (!document.querySelector(".player-fs-active")) {
      root.classList.remove("player-fs-lock");
    }
    return () => {
      window.setTimeout(() => {
        if (!document.querySelector(".player-fs-active")) {
          document.documentElement.classList.remove("player-fs-lock");
        }
      }, 0);
    };
  }, [isFsLocked]);

  // Ho tro ca Picture-in-Picture chuan (Chrome/Edge/Android) lan iOS Safari WebKit Presentation Mode.
  useEffect(() => {
    if (!hydrated) return;
    const video = videoRef.current as (HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
      webkitPresentationMode?: string;
      autoPictureInPicture?: boolean;
    }) | null;
    const standardSupported = Boolean(document.pictureInPictureEnabled);
    const webkitSupported = Boolean(video?.webkitSupportsPresentationMode?.("picture-in-picture"));
    setPipSupported(standardSupported || webkitSupported);
    if (video && "autoPictureInPicture" in video) {
      video.autoPictureInPicture = true;
    }
    if (!video) return;

    const onEnter = () => setPip(true);
    const onLeave = () => setPip(false);
    const onWebkitMode = () => {
      setPip(video.webkitPresentationMode === "picture-in-picture");
    };

    video.addEventListener("enterpictureinpicture", onEnter);
    video.addEventListener("leavepictureinpicture", onLeave);
    video.addEventListener("webkitpresentationmodechanged", onWebkitMode);

    return () => {
      video.removeEventListener("enterpictureinpicture", onEnter);
      video.removeEventListener("leavepictureinpicture", onLeave);
      video.removeEventListener("webkitpresentationmodechanged", onWebkitMode);
    };
  }, [hydrated, videoRef, src]);

  const togglePip = useCallback(() => {
    const video = videoRef.current as (HTMLVideoElement & {
      webkitSupportsPresentationMode?: (mode: string) => boolean;
      webkitSetPresentationMode?: (mode: string) => void;
      webkitPresentationMode?: string;
    }) | null;
    if (!video) return;

    if (video.webkitSupportsPresentationMode?.("picture-in-picture") && video.webkitSetPresentationMode) {
      try {
        const nextMode = video.webkitPresentationMode === "picture-in-picture" ? "inline" : "picture-in-picture";
        video.webkitSetPresentationMode(nextMode);
      } catch {
        // Bo qua neu iOS tu choi ngoai thao tac nguoi dung.
      }
      return;
    }

    const request = document.pictureInPictureElement
      ? document.exitPictureInPicture()
      : video.requestPictureInPicture();

    request.catch(() => undefined);
  }, [videoRef]);

  const tracks = useMemo(() => subtitles ?? [], [subtitles]);

  // Phim le thi khong co tap nao de chuyen, giau han hai nut cho do roi mat.
  const episodeNav = Boolean(onPrevious || onNext);

  /**
   * Duong phu de dang bat, -1 la tat.
   *
   * <p>Dat gia tri dau ngay trong useState chu khong bat bang thuoc tinh `default`
   * cua the &lt;track&gt;: React khong dong bo lai thuoc tinh do khi doi duong, con
   * `textTracks` thi doi duoc bat cu luc nao.</p>
   */
  const [subtitleIndex, setSubtitleIndex] = useState(() =>
    tracks.findIndex((track) => track.defaultTrack),
  );

  // Bat/tat o muc textTracks - day la cach duy nhat doi duoc duong dang hien.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    for (let index = 0; index < video.textTracks.length; index++) {
      video.textTracks[index].mode = index === subtitleIndex ? "showing" : "disabled";
    }
  }, [subtitleIndex, videoRef, src, tracks.length]);

  /**
   * Hien mot thong bao moi. Phai dat lai co "dang bien mat", neu khong thong bao
   * sau se ke thua trang thai mo dan cua thong bao truoc va hien ra da nhat.
   */
  const showToast = useCallback((next: Toast) => {
    setToastLeaving(false);
    setToast(next);
  }, []);

  const seekBurstRef = useRef<{ origin: number; atMs: number; timer: number | null }>({
    origin: 0,
    atMs: 0,
    timer: null,
  });

  const syncSeekTimerRef = useRef<number | null>(null);
  const lastEmittedPlaybackRef = useRef<{ action: string; at: number }>({ action: "", at: 0 });
  const applyingRemoteSyncUntilRef = useRef(0);
  const remoteSeekGuardRef = useRef<{ target: number; untilMs: number; seq: number } | null>(null);
  const localSeekGuardRef = useRef<{ target: number; untilMs: number; seq: number } | null>(null);
  const seekGuardSeqRef = useRef(0);
  const pendingRoomPlayCleanupRef = useRef<(() => void) | null>(null);
  const isBufferingRef = useRef(false);
  const webkitFullscreenPauseIgnoreUntilRef = useRef(0);
  const webkitEndTimerRef = useRef<number | null>(null);
  const pendingQualitySnapRef = useRef(false);
  const snapToRoomRef = useRef<(() => void) | null>(null);
  const hasAppliedStartAtRef = useRef<string | null>(null);
  const userSeekedForSrcRef = useRef<string | null>(null);

  const markRemoteSeek = useCallback((targetSec: number, windowMs = 3500) => {
    const seq = ++seekGuardSeqRef.current;
    const untilMs = Date.now() + windowMs;
    const safeTarget = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
    remoteSeekGuardRef.current = { target: safeTarget, untilMs, seq };
    localSeekGuardRef.current = { target: safeTarget, untilMs, seq };
  }, []);

  const markProgrammaticLocalSeek = useCallback((targetSec: number, windowMs = 2000) => {
    const seq = ++seekGuardSeqRef.current;
    const safeTarget = Number.isFinite(targetSec) ? Math.max(0, targetSec) : 0;
    localSeekGuardRef.current = { target: safeTarget, untilMs: Date.now() + windowMs, seq };
  }, []);
  const srcRef = useRef(src);
  useEffect(() => {
    srcRef.current = src;
  }, [src]);
  const lastReadOnlyNoticeAtRef = useRef(0);
  const wasBufferingRef = useRef(false);
  const lastAnchorAtRef = useRef(0);
  const roomSyncStateRef = useRef<{
    playing: boolean;
    positionSec: number;
    playbackRate: number;
    stateUpdatedAtMs: number;
    stateVersion?: number;
    clockOffsetMs: number;
  } | null>(null);

  const noteLocalRoomSync = useCallback(
    (playing: boolean, positionSec: number, playbackRate?: number) => {
      if (!onSyncAction) return;
      const prev = roomSyncStateRef.current;
      const clockOffsetMs = prev?.clockOffsetMs ?? 0;
      const rate =
        typeof playbackRate === "number" && Number.isFinite(playbackRate) && playbackRate > 0
          ? playbackRate
          : (prev?.playbackRate ?? (videoRef.current?.playbackRate || 1));
      roomSyncStateRef.current = {
        playing,
        positionSec: Math.max(0, positionSec),
        playbackRate: rate,
        stateUpdatedAtMs: Date.now() + clockOffsetMs,
        ...(typeof prev?.stateVersion === "number" ? { stateVersion: prev.stateVersion } : {}),
        clockOffsetMs,
      };
    },
    [onSyncAction, videoRef],
  );

  const emitSyncAction = useCallback(
    (action: RoomPlaybackAction, time: number, playbackRate?: number) => {
      if (!onSyncAction) return;
      const now = Date.now();
      if (action === "play" || action === "pause" || action === "rate") {
        lastEmittedPlaybackRef.current = { action, at: now };
      }
      const video = videoRef.current;
      const playing =
        action === "play"
          ? true
          : action === "pause"
            ? false
            : (roomSyncStateRef.current?.playing ?? Boolean(video && !video.paused && !video.ended));
      noteLocalRoomSync(playing, time, playbackRate);
      onSyncAction(action, time, playbackRate);
    },
    [onSyncAction, noteLocalRoomSync, videoRef],
  );

  const commitSeekUndo = useCallback(
    (from: number, to: number) => {
      if (!Number.isFinite(from) || !Number.isFinite(to)) return;
      if (Math.abs(to - from) < MIN_UNDO_SEEK_JUMP_S) return;
      const clampedFrom = clampTimeForGuest(Math.max(0, from));
      const clampedTo = clampTimeForGuest(Math.max(0, to));
      showToast({
        id: Date.now(),
        text: `Đã tua từ ${formatTime(clampedFrom)} → ${formatTime(clampedTo)}`,
        undo: () => {
          markProgrammaticLocalSeek(clampedFrom);
          controls.seekTo(clampedFrom);
          emitSyncAction("seek", clampedFrom);
        },
      });
    },
    [clampTimeForGuest, controls, emitSyncAction, markProgrammaticLocalSeek, showToast],
  );

  useEffect(() => {
    const burst = seekBurstRef.current;
    if (burst.timer !== null) {
      window.clearTimeout(burst.timer);
      burst.timer = null;
    }
    burst.atMs = 0;
    if (syncSeekTimerRef.current !== null) {
      window.clearTimeout(syncSeekTimerRef.current);
      syncSeekTimerRef.current = null;
    }
    pendingRoomPlayCleanupRef.current?.();
    remoteSeekGuardRef.current = null;
    localSeekGuardRef.current = null;
    isBufferingRef.current = false;
  }, [src]);

  const scrubMoveRafRef = useRef<number | null>(null);
  const pendingScrubMoveRef = useRef<{ clientX: number; pointerType: string } | null>(null);

  useEffect(
    () => () => {
      pendingRoomPlayCleanupRef.current?.();
      if (seekBurstRef.current.timer !== null) {
        window.clearTimeout(seekBurstRef.current.timer);
      }
      if (syncSeekTimerRef.current !== null) {
        window.clearTimeout(syncSeekTimerRef.current);
      }
      if (hideTimer.current !== null) {
        window.clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
      if (scrubMoveRafRef.current !== null) {
        window.cancelAnimationFrame(scrubMoveRafRef.current);
        scrubMoveRafRef.current = null;
      }
    },
    [],
  );

  // ------------------------------------------------------------ dieu khien phu

  const show = useCallback(() => {
    setVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
    hideTimer.current = window.setTimeout(() => setVisible(false), HIDE_DELAY_MS);
  }, []);

  const keepVisible = useCallback(() => {
    setVisible(true);
    if (hideTimer.current) window.clearTimeout(hideTimer.current);
  }, []);

  const notifyReadOnly = useCallback(() => {
    showToast({
      id: Date.now(),
      text: "Chỉ chủ phòng mới có quyền điều khiển phát.",
      ms: CONFIRM_MS,
    });
  }, [showToast]);

  /** Nhay thoi gian kem lop bao hieu + gom chuoi bam lien tiep thanh mot moc hoan tac. */
  const nudgeBy = useCallback(
    (seconds: number) => {
      if (!canControlPlayback) {
        notifyReadOnly();
        show();
        return;
      }
      const video = videoRef.current;
      const before = video?.currentTime ?? 0;
      const maxRaw =
        video && Number.isFinite(video.duration) ? video.duration : Number.MAX_SAFE_INTEGER;
      const max = guestLimit !== null ? Math.min(maxRaw, guestLimit) : maxRaw;
      const target = Math.min(Math.max(before + seconds, 0), max);

      const now = Date.now();
      const burst = seekBurstRef.current;
      if (burst.atMs === 0 || now - burst.atMs > SEEK_BURST_WINDOW_MS) {
        burst.origin = before;
      }
      burst.atMs = now;
      if (burst.timer !== null) window.clearTimeout(burst.timer);
      const originSnapshot = burst.origin;
      burst.timer = window.setTimeout(() => {
        burst.timer = null;
        burst.atMs = 0;
        commitSeekUndo(originSnapshot, target);
      }, SEEK_BURST_DEBOUNCE_MS);

      markProgrammaticLocalSeek(target);
      userSeekedForSrcRef.current = srcRef.current;
      controls.seekTo(target);
      setNudge({ id: now, seconds });
      if (onSyncAction) {
        const currentPlaying =
          roomSyncStateRef.current?.playing ??
          Boolean(videoRef.current && !videoRef.current.paused && !videoRef.current.ended);
        noteLocalRoomSync(currentPlaying, target);
        if (syncSeekTimerRef.current !== null) {
          window.clearTimeout(syncSeekTimerRef.current);
        }
        syncSeekTimerRef.current = window.setTimeout(() => {
          syncSeekTimerRef.current = null;
          emitSyncAction("seek", target);
        }, 180);
      }
      show();
    },
    [canControlPlayback, notifyReadOnly, videoRef, guestLimit, controls, commitSeekUndo, markProgrammaticLocalSeek, onSyncAction, noteLocalRoomSync, emitSyncAction, show],
  );

  useEffect(() => {
    if (!nudge) return;
    const timer = window.setTimeout(() => setNudge(null), 700);
    return () => window.clearTimeout(timer);
  }, [nudge]);

  /**
   * Phat / tam dung kem cai chop o giua. Doc truc tiep videoRef.current?.paused
   * tai thoi diem bam de dong bo chinh xac voi phong xem chung.
   */
  const togglePlay = useCallback(() => {
    if (!canControlPlayback) {
      notifyReadOnly();
      show();
      return;
    }
    const video = videoRef.current;
    const nowTime = video?.currentTime ?? 0;
    if (guestLimitReached || (guestLimit !== null && nowTime >= guestLimit)) {
      controls.pause();
      return;
    }
    const nextPlaying = video ? video.paused : true;
    const action = nextPlaying ? "play" : "pause";
    const now = Date.now();
    lastEmittedPlaybackRef.current = { action, at: now };
    setFlash({ id: now, playing: nextPlaying });
    if (nextPlaying) {
      controls.play();
    } else {
      controls.pause();
    }
    emitSyncAction(action, nowTime);
    show();
  }, [canControlPlayback, notifyReadOnly, controls, guestLimitReached, guestLimit, videoRef, emitSyncAction, show]);

  const handleVideoPointerDown = useCallback((event: ReactPointerEvent<HTMLVideoElement>) => {
    pointerTypeRef.current = event.pointerType;
  }, []);

  // Cham tren man hinh cam ung khi dang phat chi bat/tat thanh dieu khien, tranh tam dung nham.
  const handleVideoClick = useCallback(() => {
    if (pointerTypeRef.current === "touch" || pointerTypeRef.current === "pen") {
      if (state.playing) {
        if (visible) {
          if (hideTimer.current) window.clearTimeout(hideTimer.current);
          setVisible(false);
        } else {
          show();
        }
        return;
      }
      if (!visible) {
        show();
        return;
      }
    }
    togglePlay();
  }, [state.playing, visible, show, togglePlay]);

  const lastPointerMoveAtRef = useRef(0);

  const handleShellPointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType === "touch") return;
      const now = performance.now();
      if (now - lastPointerMoveAtRef.current < 120) return;
      lastPointerMoveAtRef.current = now;
      show();
    },
    [show],
  );

  const handleShellPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "touch" && state.playing) setVisible(false);
    },
    [state.playing],
  );

  const handleControlsPointerEnter = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "touch") keepVisible();
    },
    [keepVisible],
  );

  const handleControlsPointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.pointerType !== "touch" && state.playing) show();
    },
    [state.playing, show],
  );

  const handleControlsPointerDown = useCallback(() => {
    if (panel === null) show();
  }, [panel, show]);

  useEffect(() => {
    if (!flash) return;
    const timer = window.setTimeout(() => setFlash(null), 500);
    return () => window.clearTimeout(timer);
  }, [flash]);

  // Ro chuot len thong bao thi giu nguyen: dang dua tay toi nut Hoan tac ma no
  // bien mat la kho chiu nhat.
  useEffect(() => {
    if (!toast || toastHeld) return;

    const life = toast.ms ?? TOAST_MS;
    const fade = window.setTimeout(() => setToastLeaving(true), life);
    const drop = window.setTimeout(() => {
      setToast(null);
      setToastLeaving(false);
    }, life + TOAST_FADE_MS);

    return () => {
      window.clearTimeout(fade);
      window.clearTimeout(drop);
    };
  }, [toast, toastHeld]);

  // Dang phat thi tu an dieu khien sau mot luc. Khi tam dung thi khong can hen gio:
  // `idle` ben duoi da luon la false nen dieu khien van hien.
  useEffect(() => {
    if (!state.playing) return;
    const timer = window.setTimeout(() => setVisible(false), HIDE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [state.playing]);

  const userRateRef = useRef<number | null>(null);
  const userQualitySrcRef = useRef<string | null>(null);

  // Ap toc do phat mac dinh tu Admin khi bat dau phat neu chua bi nguoi dung hay dong bo phong ghi de.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || live || syncCommand || onSyncAction || !canControlPlayback) return;
    const targetRate = userRateRef.current ?? playerConfig.defaultPlaybackRate;
    const applyRate = () => {
      if (targetRate > 0 && Math.abs(video.playbackRate - targetRate) > 0.01) {
        controls.setRate(targetRate);
      }
    };
    applyRate();
    video.addEventListener("loadedmetadata", applyRate);
    return () => video.removeEventListener("loadedmetadata", applyRate);
  }, [src, live, syncCommand, onSyncAction, canControlPlayback, playerConfig.defaultPlaybackRate, videoRef, controls]);

  // Ap muc chat luong uu tien tu Admin mot lan cho moi nguon phat neu nguoi dung chua tu chon.
  useEffect(() => {
    const pref = playerConfig.preferredQuality.trim().toLowerCase();
    if (!pref || pref === "auto" || state.levels.length === 0 || userQualitySrcRef.current === src) {
      return;
    }
    const target =
      pref === "highest"
        ? state.levels[state.levels.length - 1]
        : state.levels.find((item) => item.label.toLowerCase().includes(pref.replace(/p$/i, "")));
    if (target && state.level !== target.index) {
      userQualitySrcRef.current = src;
      if (roomSyncStateRef.current) {
        pendingQualitySnapRef.current = true;
      }
      controls.setLevel(target.index);
    }
  }, [src, playerConfig.preferredQuality, state.levels, state.level, controls]);

  // Ap am luong da luu khi doi nguon hoac khi localStorage vua hydrate.
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (Math.abs(video.volume - savedVolume) > 0.005) {
      video.volume = savedVolume;
    }
  }, [src, savedVolume, videoRef]);

  // Chi nhay toi startAt khi metadata da san sang (readyState >= 1) va chua co tua thu cong; ho tro hydrate tre.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !src || live || syncCommand) return;

    const tryApplyStartAt = () => {
      if (hasAppliedStartAtRef.current === src || userSeekedForSrcRef.current === src) {
        return;
      }
      if (!Number.isFinite(startAt) || startAt <= 0) return;
      if (video.readyState < 1) return;
      if (video.currentTime >= 5) return;

      const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : startAt;
      const rawTarget = Math.min(startAt, dur > 5 ? dur - 1 : dur);
      const target =
        guestLimit !== null ? Math.min(rawTarget, Math.max(0, guestLimit - 1)) : rawTarget;
      if (target <= 0) return;

      hasAppliedStartAtRef.current = src;
      markProgrammaticLocalSeek(target);
      video.currentTime = target;
    };

    tryApplyStartAt();
    video.addEventListener("loadedmetadata", tryApplyStartAt);
    video.addEventListener("canplay", tryApplyStartAt);
    return () => {
      video.removeEventListener("loadedmetadata", tryApplyStartAt);
      video.removeEventListener("canplay", tryApplyStartAt);
    };
  }, [src, startAt, live, syncCommand, guestLimit, videoRef, markProgrammaticLocalSeek]);

  const autoSkippedIntroForSrcRef = useRef<string | null>(null);

  // Tu dong bo qua doan gioi thieu theo cau hinh Admin (1 lan/tap khi chua co vi tri xem tiep).
  useEffect(() => {
    const autoSkipSec = playerConfig.autoSkipIntroSeconds;
    const video = videoRef.current;
    if (
      !video ||
      !src ||
      autoSkipSec <= 0 ||
      live ||
      syncCommand ||
      onSyncAction ||
      !canControlPlayback ||
      adBreakActive ||
      startAt > 0
    ) {
      return;
    }

    const trySkipIntro = () => {
      if (
        autoSkippedIntroForSrcRef.current === src ||
        userSeekedForSrcRef.current === src ||
        hasAppliedStartAtRef.current === src
      ) {
        return;
      }
      if (video.readyState < 1 || (video.paused && !state.playing)) return;
      if (!Number.isFinite(video.duration) || video.duration <= autoSkipSec + 5) return;
      if (video.currentTime < 0 || video.currentTime >= autoSkipSec) return;
      if (guestLimit !== null && autoSkipSec >= guestLimit - 1) return;

      const from = video.currentTime;
      autoSkippedIntroForSrcRef.current = src;
      markProgrammaticLocalSeek(autoSkipSec);
      controls.seekTo(autoSkipSec);
      showToast({
        id: Date.now(),
        text: `Đã tự động bỏ qua giới thiệu (${formatTime(autoSkipSec)})`,
        undo: () => {
          markProgrammaticLocalSeek(from);
          controls.seekTo(from);
        },
        ms: 4000,
      });
    };

    if (state.playing || startedSrc === src) {
      trySkipIntro();
    }
    video.addEventListener("playing", trySkipIntro);
    video.addEventListener("loadedmetadata", trySkipIntro);
    video.addEventListener("canplay", trySkipIntro);
    return () => {
      video.removeEventListener("playing", trySkipIntro);
      video.removeEventListener("loadedmetadata", trySkipIntro);
      video.removeEventListener("canplay", trySkipIntro);
    };
  }, [
    src,
    playerConfig.autoSkipIntroSeconds,
    live,
    syncCommand,
    onSyncAction,
    canControlPlayback,
    adBreakActive,
    startAt,
    guestLimit,
    state.playing,
    startedSrc,
    videoRef,
    controls,
    markProgrammaticLocalSeek,
    showToast,
  ]);

  // Chan cung moc thoi gian xem thu cua Khach: dung ngay khi cham moc va khong cho phat tiep.
  useEffect(() => {
    if (guestLimit === null || live) return;
    const video = videoRef.current;
    if (!video) return;
    if (video.currentTime >= guestLimit) {
      if (!video.paused) video.pause();
      if (video.currentTime > guestLimit) {
        video.currentTime = guestLimit;
      }
    }
  }, [guestLimit, live, state.currentTime, state.playing, videoRef]);

  // Bao vi tri dang xem ra ngoai de tang tren luu lai.
  useEffect(() => {
    if (!onProgress || state.duration <= 0) return;
    const reported =
      guestLimit !== null ? Math.min(state.currentTime, Math.max(0, guestLimit - 1)) : state.currentTime;
    onProgress(reported, state.duration);
  }, [onProgress, state.currentTime, state.duration, guestLimit]);

  // Day moc dang xem ngay khi tam dung, tua xong, an tab hoac dong trang.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !onProgress) return;
    const flush = () => {
      flushResume(video, onProgress, guestLimit);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    video.addEventListener("pause", flush);
    video.addEventListener("seeked", flush);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    return () => {
      video.removeEventListener("pause", flush);
      video.removeEventListener("seeked", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
    };
  }, [videoRef, onProgress, guestLimit, src]);

  // ------------------------------------------------------------ tu sang tap sau

  /**
   * Tap ma nguoi dung da bam huy dem nguoc.
   *
   * <p>Ghi lai chinh duong phat chu khong phai mot co bat/tat: doi tap la gia tri nay
   * tu het hieu luc, khong phai dat lai bang effect.</p>
   */
  const [autoNextOff, setAutoNextOff] = useState<string | null>(null);

  // Chi dem nguoc khi: duoc phep dieu khien, het tap, con tap ke, dang bat tu chuyen tap, va chua bam Huy.
  const countingDown =
    !guestLimitReached &&
    canControlPlayback &&
    state.ended &&
    Boolean(onNext) &&
    autoplayNext &&
    autoNextOff !== src;

  /** Phat lai tu dau, dung o man hinh het tap. */
  const replay = useCallback(() => {
    if (!canControlPlayback) {
      notifyReadOnly();
      return;
    }
    const video = videoRef.current;
    if (!video) return;
    const now = Date.now();
    lastEmittedPlaybackRef.current = { action: "play", at: now };
    markProgrammaticLocalSeek(0);
    userSeekedForSrcRef.current = srcRef.current;
    video.currentTime = 0;
    video.play().catch(() => undefined);
    emitSyncAction("play", 0);
  }, [canControlPlayback, notifyReadOnly, videoRef, markProgrammaticLocalSeek, emitSyncAction]);

  // Da doc duoc thoi luong nghia la luong chay duoc; tu day tro di khong duoc
  // nhuong lai cho iframe nua, du sau do co loi tam thoi. Truoc khi do, neu cho
  // qua lau ma van chua co gi thi moi coi la khong phat duoc.
  const started = useRef(false);

  useEffect(() => {
    if (showPreroll || showMidroll) return;
    if (state.duration > 0) {
      started.current = true;
      return;
    }
    if (!onUnplayable || started.current) return;

    const timer = window.setTimeout(onUnplayable, UNPLAYABLE_TIMEOUT_MS);
    return () => window.clearTimeout(timer);
  }, [showPreroll, showMidroll, state.duration, onUnplayable]);

  useEffect(() => {
    const onChange = () => {
      const fsEl =
        document.fullscreenElement ||
        (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
      const active = fsEl === shellRef.current;
      setFullscreen(active);
      if (active) setPseudoFullscreen(false);
      // Thoat toan man hinh la trinh duyet tu bo khoa huong, nhan nut phai theo.
      if (!active) setRotated(false);
    };
    const video = videoRef.current;
    const onWebkitBegin = () => setFullscreen(true);
    const onWebkitEnd = () => {
      setFullscreen(false);
      setRotated(false);
      // iOS Safari tu dong phat su kien pause khi thoat native fullscreen: bo qua trong 500ms de khong dung phong.
      webkitFullscreenPauseIgnoreUntilRef.current = Date.now() + 500;
      if (
        roomSyncStateRef.current?.playing &&
        (typeof document === "undefined" || document.visibilityState === "visible")
      ) {
        if (webkitEndTimerRef.current) window.clearTimeout(webkitEndTimerRef.current);
        webkitEndTimerRef.current = window.setTimeout(() => {
          webkitEndTimerRef.current = null;
          const currentVideo = videoRef.current;
          if (
            currentVideo &&
            currentVideo.paused &&
            roomSyncStateRef.current?.playing &&
            (typeof document === "undefined" || document.visibilityState === "visible")
          ) {
            snapToRoomRef.current?.();
          }
        }, 60);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    document.addEventListener("webkitfullscreenchange", onChange);
    video?.addEventListener("webkitbeginfullscreen", onWebkitBegin);
    video?.addEventListener("webkitendfullscreen", onWebkitEnd);
    return () => {
      if (webkitEndTimerRef.current) {
        window.clearTimeout(webkitEndTimerRef.current);
        webkitEndTimerRef.current = null;
      }
      document.removeEventListener("fullscreenchange", onChange);
      document.removeEventListener("webkitfullscreenchange", onChange);
      video?.removeEventListener("webkitbeginfullscreen", onWebkitBegin);
      video?.removeEventListener("webkitendfullscreen", onWebkitEnd);
    };
  }, [videoRef]);

  /**
   * Xoay ngang man hinh, chi co nghia tren dien thoai.
   *
   * <p>Khoa huong man hinh chi duoc phep khi dang toan man hinh, nen mot nut nay lam
   * ca hai viec. May ban khong co API nay - va co cung vo nghia - nen an han nut di
   * thay vi de mot nut bam vao khong an.</p>
   */
  const canRotate =
    hydrated &&
    typeof lockableOrientation()?.lock === "function" &&
    window.matchMedia("(pointer: coarse)").matches;

  // Ham thuong chu khong memo hoa: no chi duoc dung o mot nut, memo hoa khong duoc gi
  // ma con lam cong cu phan tich phai doan them.
  async function toggleRotate() {
    const shell = shellRef.current;
    const orientation = lockableOrientation();
    if (!shell || !orientation?.lock) return;

    try {
      if (rotated) {
        orientation.unlock();
        if (document.fullscreenElement) await document.exitFullscreen();
        setRotated(false);
        return;
      }

      if (!document.fullscreenElement) await shell.requestFullscreen();
      await orientation.lock("landscape");
      setRotated(true);
    } catch {
      // Trinh duyet tu choi (iOS khong cho khoa huong) - giu nguyen nhu cu.
    }
  }

  const toggleFullscreen = useCallback(() => {
    const fsEl =
      document.fullscreenElement ||
      (document as Document & { webkitFullscreenElement?: Element | null }).webkitFullscreenElement;
    if (fsEl) {
      const exitFn =
        document.exitFullscreen ||
        (document as Document & { webkitExitFullscreen?: () => Promise<void> }).webkitExitFullscreen;
      Promise.resolve(exitFn?.call(document)).catch(() => undefined);
      setPseudoFullscreen(false);
      return;
    }

    if (pseudoFullscreen) {
      setPseudoFullscreen(false);
      return;
    }

    const shell = shellRef.current as (HTMLDivElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    }) | null;
    const video = videoRef.current as (HTMLVideoElement & {
      webkitEnterFullscreen?: () => void;
    }) | null;

    if (shell?.requestFullscreen) {
      shell.requestFullscreen().catch(() => {
        if (video?.webkitEnterFullscreen) {
          try {
            video.webkitEnterFullscreen();
            return;
          } catch {
            // Fallback sang pseudo-fullscreen ben duoi.
          }
        }
        setPseudoFullscreen((v) => !v);
      });
      return;
    }

    if (shell?.webkitRequestFullscreen) {
      try {
        Promise.resolve(shell.webkitRequestFullscreen()).catch(() => {
          if (video?.webkitEnterFullscreen) video.webkitEnterFullscreen();
          else setPseudoFullscreen((v) => !v);
        });
        return;
      } catch {
        // Fallback ben duoi.
      }
    }

    // iPhone iOS Safari khong ho tro requestFullscreen tren <div>, dung native video fullscreen.
    if (video?.webkitEnterFullscreen) {
      try {
        video.webkitEnterFullscreen();
        return;
      } catch {
        // Fallback sang pseudo-fullscreen ben duoi.
      }
    }
    setPseudoFullscreen((v) => !v);
  }, [pseudoFullscreen, videoRef]);

  // Dong bo MediaSession metadata chi khi doi phim/tap, tranh tao lai MediaMetadata moi giay gay tai lai icon.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const origin = window.location.origin;
    const resolveAbs = (url: string | null | undefined) => {
      if (!url) return "";
      if (/^https?:\/\//i.test(url)) return url;
      return `${origin}${url.startsWith("/") ? "" : "/"}${url}`;
    };
    const artwork: MediaImage[] = [];
    const posterAbs = resolveAbs(poster);
    if (posterAbs) {
      artwork.push({ src: posterAbs, sizes: "512x512" });
    }
    artwork.push(
      { src: `${origin}/apple-icon.png`, sizes: "180x180", type: "image/png" },
      { src: `${origin}/icon.png`, sizes: "192x192", type: "image/png" },
    );

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: overlayTitle?.trim() || title,
        artist: episodeLabel?.trim() || "VuaPhim",
        album: "VuaPhim",
        artwork,
      });
    } catch {
      // Mot so trinh duyet cu khong ho tro MediaMetadata.
    }
  }, [title, overlayTitle, episodeLabel, poster]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state.playing ? "playing" : "paused";
    } catch {
      // Mot so trinh duyet cu khong ho tro playbackState.
    }
  }, [state.playing]);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator) || live) return;
    const video = videoRef.current;
    if (!video) return;

    const syncPositionState = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      try {
        navigator.mediaSession.setPositionState?.({
          duration: video.duration,
          playbackRate: video.playbackRate || 1,
          position: Math.min(Math.max(video.currentTime, 0), video.duration),
        });
      } catch {
        // Mot so trinh duyet cu khong ho tro setPositionState.
      }
    };

    syncPositionState();
    const events = ["play", "pause", "seeked", "ratechange", "loadedmetadata"] as const;
    for (const evt of events) {
      video.addEventListener(evt, syncPositionState);
    }
    return () => {
      for (const evt of events) {
        video.removeEventListener(evt, syncPositionState);
      }
    };
  }, [videoRef, live, src]);

  const mediaHandlersRef = useRef({
    togglePlay,
    nudgeBy,
    seekStep,
    controls,
    clampTimeForGuest,
    canControlPlayback,
    notifyReadOnly,
    emitSyncAction,
    onPrevious,
    onNext,
  });

  useEffect(() => {
    mediaHandlersRef.current = {
      togglePlay,
      nudgeBy,
      seekStep,
      controls,
      clampTimeForGuest,
      canControlPlayback,
      notifyReadOnly,
      emitSyncAction,
      onPrevious,
      onNext,
    };
  });

  const hasPreviousEpisode = Boolean(onPrevious);
  const hasNextEpisode = Boolean(onNext);

  useEffect(() => {
    if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
    const ms = navigator.mediaSession;
    const safeHandle = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Action khong duoc trinh duyet ho tro.
      }
    };
    safeHandle("play", () => {
      if (videoRef.current?.paused) {
        mediaHandlersRef.current.togglePlay();
      }
    });
    safeHandle("pause", () => {
      if (videoRef.current && !videoRef.current.paused) {
        mediaHandlersRef.current.togglePlay();
      }
    });
    safeHandle("seekbackward", !live ? () => mediaHandlersRef.current.nudgeBy(-mediaHandlersRef.current.seekStep) : null);
    safeHandle("seekforward", !live ? () => mediaHandlersRef.current.nudgeBy(mediaHandlersRef.current.seekStep) : null);
    safeHandle(
      "seekto",
      !live
        ? (details) => {
            const h = mediaHandlersRef.current;
            if (!h.canControlPlayback) {
              h.notifyReadOnly();
              return;
            }
            if (typeof details.seekTime === "number") {
              const target = h.clampTimeForGuest(details.seekTime);
              markProgrammaticLocalSeek(target);
              h.controls.seekTo(target);
              h.emitSyncAction("seek", target);
            }
          }
        : null,
    );
    safeHandle("previoustrack", hasPreviousEpisode ? () => mediaHandlersRef.current.onPrevious?.() : null);
    safeHandle("nexttrack", hasNextEpisode ? () => mediaHandlersRef.current.onNext?.() : null);
    return () => {
      for (const action of [
        "play",
        "pause",
        "seekbackward",
        "seekforward",
        "seekto",
        "previoustrack",
        "nexttrack",
      ] as MediaSessionAction[]) {
        safeHandle(action, null);
      }
    };
  }, [live, hasPreviousEpisode, hasNextEpisode, videoRef, markProgrammaticLocalSeek]);

  const setVolume = useCallback(
    (value: number) => {
      controls.setVolume(value);
      setSavedVolume(value);
    },
    [controls, setSavedVolume],
  );

  // Danh sach chuong ben ngoai bam vao thi nhay tai day va ghi lai moc hoan tac.
  useEffect(() => {
    if (!seekRequest) return;
    if (!canControlPlayback) {
      const timer = window.setTimeout(notifyReadOnly, 0);
      return () => window.clearTimeout(timer);
    }
    const from = videoRef.current?.currentTime ?? 0;
    const target = clampTimeForGuest(seekRequest.at);
    markProgrammaticLocalSeek(target);
    userSeekedForSrcRef.current = srcRef.current;
    controls.seekTo(target);
    commitSeekUndo(from, target);
    emitSyncAction("seek", target);
  }, [seekRequest, videoRef, clampTimeForGuest, controls, commitSeekUndo, markProgrammaticLocalSeek, canControlPlayback, notifyReadOnly, emitSyncAction]);

  // Nhan lenh dong bo tu phong xem chung (play/pause/seek/rate/heartbeat). Neu metadata
  // chua nap xong thi giu lai va tinh lai thoi gian thuc ngay khi co duration.
  const pendingSyncRef = useRef<SyncCommand | null>(null);
  const scrubToRef = useRef<number | null>(null);

  const tryRoomPlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    pendingRoomPlayCleanupRef.current?.();

    const executePlay = () => {
      pendingRoomPlayCleanupRef.current?.();
      if (roomSyncStateRef.current && !roomSyncStateRef.current.playing) return;
      applyingRemoteSyncUntilRef.current = Date.now() + 500;
      const p = video.play();
      if (!p) return;
      p.then(() => {
        if (!video.muted) {
          setRoomAutoplayMuted(false);
        }
      }).catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "NotAllowedError" && !video.muted) {
          applyingRemoteSyncUntilRef.current = Date.now() + 500;
          video.muted = true;
          setRoomAutoplayMuted(true);
          void video.play().catch(() => undefined);
        }
      });
    };

    if (video.seeking || video.readyState < 2) {
      const onReady = () => {
        if (video.seeking || video.readyState < 2) return;
        executePlay();
      };
      const timer = window.setTimeout(executePlay, 4000);
      const cleanup = () => {
        window.clearTimeout(timer);
        video.removeEventListener("seeked", onReady);
        video.removeEventListener("canplay", onReady);
        if (pendingRoomPlayCleanupRef.current === cleanup) {
          pendingRoomPlayCleanupRef.current = null;
        }
      };
      pendingRoomPlayCleanupRef.current = cleanup;
      video.addEventListener("seeked", onReady);
      video.addEventListener("canplay", onReady);
      return;
    }

    executePlay();
  }, [videoRef]);

  const snapToRoom = useCallback(() => {
    const video = videoRef.current;
    const snap = roomSyncStateRef.current;
    if (!video || !snap) return;
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    applyingRemoteSyncUntilRef.current = Date.now() + 650;
    const rawTarget = computeLivePosition(
      {
        playing: snap.playing,
        positionSec: snap.positionSec,
        playbackRate: snap.playbackRate,
        stateUpdatedAtMs: snap.stateUpdatedAtMs,
      },
      snap.clockOffsetMs,
    );
    const boundedTarget =
      Number.isFinite(video.duration) && video.duration > 0
        ? Math.min(rawTarget, video.duration)
        : rawTarget;
    const targetTime = clampTimeForGuest(Math.max(0, boundedTarget));
    if (Math.abs(video.currentTime - targetTime) > 0.35) {
      markRemoteSeek(targetTime);
      controls.seekTo(targetTime);
    }
    if (Math.abs(video.playbackRate - snap.playbackRate) > 0.01) {
      controls.setRate(snap.playbackRate);
    }
    if (snap.playing) {
      if (video.paused && !video.ended) {
        tryRoomPlay();
      }
    } else if (!video.paused) {
      pendingRoomPlayCleanupRef.current?.();
      controls.pause();
    } else {
      pendingRoomPlayCleanupRef.current?.();
    }
  }, [videoRef, clampTimeForGuest, markRemoteSeek, controls, tryRoomPlay]);

  useEffect(() => {
    snapToRoomRef.current = snapToRoom;
  }, [snapToRoom]);

  const computeSyncTargetTime = useCallback((cmd: SyncCommand) => {
    if (
      typeof cmd.playing === "boolean" &&
      typeof cmd.positionSec === "number" &&
      typeof cmd.stateUpdatedAtMs === "number"
    ) {
      const rate =
        typeof cmd.playbackRate === "number" && Number.isFinite(cmd.playbackRate) && cmd.playbackRate > 0
          ? cmd.playbackRate
          : 1;
      return computeLivePosition(
        {
          playing: cmd.playing,
          positionSec: cmd.positionSec,
          playbackRate: rate,
          stateUpdatedAtMs: cmd.stateUpdatedAtMs,
        },
        cmd.clockOffsetMs ?? 0,
      );
    }
    return cmd.time;
  }, []);

  const applySyncCommand = useCallback(
    (cmd: SyncCommand) => {
      const video = videoRef.current;
      if (!video) return;
      if (cmd.fromHeartbeat) {
        if (
          !shouldAcceptHeartbeat({
            canControlPlayback,
            incomingVersion: cmd.stateVersion,
            currentVersion: roomSyncStateRef.current?.stateVersion,
            lastSentVersion: getLastSentVersion?.(),
            incomingUpdatedAtMs: cmd.stateUpdatedAtMs,
            currentUpdatedAtMs: roomSyncStateRef.current?.stateUpdatedAtMs,
          })
        ) {
          return;
        }
      } else if (roomSyncStateRef.current) {
        if (
          !shouldAcceptRoomState({
            incomingVersion: cmd.stateVersion,
            currentVersion: roomSyncStateRef.current.stateVersion,
            incomingUpdatedAtMs: cmd.stateUpdatedAtMs,
            currentUpdatedAtMs: roomSyncStateRef.current.stateUpdatedAtMs,
          })
        ) {
          return;
        }
      }

      const clampTarget = (sec: number) => {
        const safe = Number.isFinite(sec) ? Math.max(0, sec) : 0;
        const bounded =
          Number.isFinite(video.duration) && video.duration > 0
            ? Math.min(safe, video.duration)
            : safe;
        return clampTimeForGuest(bounded);
      };
      const targetRate =
        typeof cmd.playbackRate === "number" && Number.isFinite(cmd.playbackRate) && cmd.playbackRate > 0
          ? cmd.playbackRate
          : 1;
      const targetPlaying =
        typeof cmd.playing === "boolean" ? cmd.playing : cmd.action === "play";
      const targetTime = clampTarget(computeSyncTargetTime(cmd));

      if (
        typeof cmd.positionSec === "number" &&
        typeof cmd.stateUpdatedAtMs === "number"
      ) {
        roomSyncStateRef.current = {
          playing: targetPlaying,
          positionSec: cmd.positionSec,
          playbackRate: targetRate,
          stateUpdatedAtMs: cmd.stateUpdatedAtMs,
          stateVersion: cmd.stateVersion ?? roomSyncStateRef.current?.stateVersion,
          clockOffsetMs: cmd.clockOffsetMs ?? 0,
        };
      }

      if (cmd.fromHeartbeat) {
        if (scrubToRef.current !== null) return;
        const correction = computeSyncCorrection(
          video.currentTime,
          targetTime,
          targetPlaying,
          targetRate,
        );
        const seekTarget =
          correction.seekToSec !== null ? clampTarget(correction.seekToSec) : null;
        const needRate = Math.abs(video.playbackRate - correction.playbackRate) > 0.01;
        const needSeek = seekTarget !== null;
        const needPlay = targetPlaying && video.paused;
        const needPause = !targetPlaying && !video.paused;
        if (needRate || needSeek || needPlay || needPause) {
          applyingRemoteSyncUntilRef.current = Date.now() + 650;
        }
        if (needRate) {
          controls.setRate(correction.playbackRate);
        }
        if (needSeek && seekTarget !== null) {
          markRemoteSeek(seekTarget);
          controls.seekTo(seekTarget);
        }
        if (needPlay) {
          tryRoomPlay();
        } else if (!targetPlaying) {
          pendingRoomPlayCleanupRef.current?.();
          if (needPause) controls.pause();
        }
        return;
      }

      userRateRef.current = targetRate;
      const seekThreshold = cmd.action === "rate" ? 0.8 : 0.5;
      const needRate = Math.abs(video.playbackRate - targetRate) > 0.01;
      const needSeek = cmd.action === "seek" || Math.abs(video.currentTime - targetTime) > seekThreshold;
      const needPlay = targetPlaying && video.paused;
      const needPause = !targetPlaying && !video.paused;
      if (needRate || needSeek || needPlay || needPause) {
        applyingRemoteSyncUntilRef.current = Date.now() + 650;
      }
      if (needRate) {
        controls.setRate(targetRate);
      }
      if (needSeek) {
        markRemoteSeek(targetTime);
        controls.seekTo(targetTime);
      }
      if (needPlay) {
        tryRoomPlay();
      } else if (!targetPlaying) {
        pendingRoomPlayCleanupRef.current?.();
        if (needPause) controls.pause();
      }
    },
    [videoRef, canControlPlayback, getLastSentVersion, clampTimeForGuest, markRemoteSeek, controls, computeSyncTargetTime, tryRoomPlay],
  );

  useEffect(() => {
    if (!syncCommand) return;
    if (syncCommand.fromHeartbeat) {
      if (
        !shouldAcceptHeartbeat({
          canControlPlayback,
          incomingVersion: syncCommand.stateVersion,
          currentVersion: roomSyncStateRef.current?.stateVersion,
          lastSentVersion: getLastSentVersion?.(),
          incomingUpdatedAtMs: syncCommand.stateUpdatedAtMs,
          currentUpdatedAtMs: roomSyncStateRef.current?.stateUpdatedAtMs,
        })
      ) {
        return;
      }
    } else if (roomSyncStateRef.current) {
      if (
        !shouldAcceptRoomState({
          incomingVersion: syncCommand.stateVersion,
          currentVersion: roomSyncStateRef.current.stateVersion,
          incomingUpdatedAtMs: syncCommand.stateUpdatedAtMs,
          currentUpdatedAtMs: roomSyncStateRef.current.stateUpdatedAtMs,
        })
      ) {
        return;
      }
    }
    const video = videoRef.current;
    if (!video || !Number.isFinite(video.duration) || video.duration <= 0) {
      if (
        !syncCommand.fromHeartbeat ||
        !pendingSyncRef.current ||
        pendingSyncRef.current.fromHeartbeat
      ) {
        pendingSyncRef.current = syncCommand;
      }
      if (
        typeof syncCommand.positionSec === "number" &&
        typeof syncCommand.stateUpdatedAtMs === "number" &&
        shouldAcceptRoomState({
          incomingVersion: syncCommand.stateVersion,
          currentVersion: roomSyncStateRef.current?.stateVersion,
          incomingUpdatedAtMs: syncCommand.stateUpdatedAtMs,
          currentUpdatedAtMs: roomSyncStateRef.current?.stateUpdatedAtMs,
        })
      ) {
        const rate =
          typeof syncCommand.playbackRate === "number" &&
          Number.isFinite(syncCommand.playbackRate) &&
          syncCommand.playbackRate > 0
            ? syncCommand.playbackRate
            : 1;
        roomSyncStateRef.current = {
          playing: typeof syncCommand.playing === "boolean" ? syncCommand.playing : syncCommand.action === "play",
          positionSec: syncCommand.positionSec,
          playbackRate: rate,
          stateUpdatedAtMs: syncCommand.stateUpdatedAtMs,
          stateVersion: syncCommand.stateVersion ?? roomSyncStateRef.current?.stateVersion,
          clockOffsetMs: syncCommand.clockOffsetMs ?? 0,
        };
      }
      return;
    }
    pendingSyncRef.current = null;
    applySyncCommand(syncCommand);
  }, [syncCommand, canControlPlayback, getLastSentVersion, videoRef, applySyncCommand]);

  const flushPendingSync = useCallback(() => {
    const video = videoRef.current;
    const pending = pendingSyncRef.current;
    if (!video || !pending) return;
    if (!Number.isFinite(video.duration) || video.duration <= 0) return;
    pendingSyncRef.current = null;
    applySyncCommand(pending);
  }, [videoRef, applySyncCommand]);

  useEffect(() => {
    if (state.duration > 0) {
      flushPendingSync();
    }
  }, [state.duration, flushPendingSync]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !onSyncAction) return;
    video.addEventListener("loadedmetadata", flushPendingSync);
    video.addEventListener("canplay", flushPendingSync);
    return () => {
      video.removeEventListener("loadedmetadata", flushPendingSync);
      video.removeEventListener("canplay", flushPendingSync);
    };
  }, [videoRef, onSyncAction, flushPendingSync]);

  // Bat su kien DOM play/pause/ratechange/seeking/seeked tu trinh duyet (iOS fullscreen, PiP, phim media, tai nghe Bluetooth).
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !onSyncAction) return;

    const isRemoteSync = () => Date.now() <= applyingRemoteSyncUntilRef.current;
    const isDuplicate = (action: "play" | "pause" | "rate") => {
      const last = lastEmittedPlaybackRef.current;
      return last.action === action && Date.now() - last.at < 250;
    };

    const notifyReadOnlyThrottled = () => {
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (now - lastReadOnlyNoticeAtRef.current < 900) return;
      lastReadOnlyNoticeAtRef.current = now;
      notifyReadOnly();
    };

    const onNativePlay = () => {
      if (isRemoteSync()) return;
      if (guestLimit !== null && !live && video.currentTime >= guestLimit) return;
      if (!canControlPlayback) {
        snapToRoom();
        notifyReadOnlyThrottled();
        return;
      }
      if (scrubToRef.current !== null || isDuplicate("play")) return;
      emitSyncAction("play", video.currentTime);
    };

    const onNativePause = () => {
      if (isRemoteSync()) return;
      if (Date.now() <= webkitFullscreenPauseIgnoreUntilRef.current) {
        if (
          roomSyncStateRef.current?.playing &&
          (typeof document === "undefined" || document.visibilityState === "visible")
        ) {
          snapToRoom();
        }
        return;
      }
      if (video.ended || !Number.isFinite(video.duration) || video.duration <= 0) return;
      if (guestLimit !== null && !live && video.currentTime >= guestLimit) return;
      if (!canControlPlayback) {
        snapToRoom();
        notifyReadOnlyThrottled();
        return;
      }
      if (scrubToRef.current !== null || isDuplicate("pause")) return;
      emitSyncAction("pause", video.currentTime);
    };

    const onNativeRateChange = () => {
      if (isRemoteSync()) return;
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      if (!canControlPlayback) {
        snapToRoom();
        notifyReadOnlyThrottled();
        return;
      }
      if (isDuplicate("rate")) return;
      userRateRef.current = video.playbackRate;
      emitSyncAction("rate", video.currentTime, video.playbackRate);
    };

    const onNativeSeeking = () => {
      const remoteGuard = remoteSeekGuardRef.current;
      const now = Date.now();
      if (
        isRemoteSync() ||
        (remoteGuard && now <= remoteGuard.untilMs && Math.abs(video.currentTime - remoteGuard.target) <= 1.5)
      ) {
        return;
      }
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      if (!canControlPlayback) {
        snapToRoom();
        notifyReadOnlyThrottled();
      }
    };

    const onNativeSeeked = () => {
      const now = Date.now();
      const remoteGuard = remoteSeekGuardRef.current;
      if (remoteGuard && now <= remoteGuard.untilMs) {
        if (Math.abs(video.currentTime - remoteGuard.target) <= 1.5) {
          remoteSeekGuardRef.current = null;
          if (localSeekGuardRef.current?.seq === remoteGuard.seq) {
            localSeekGuardRef.current = null;
          }
        }
        return;
      }
      if (isRemoteSync()) return;
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      if (!canControlPlayback) {
        snapToRoom();
        notifyReadOnlyThrottled();
        return;
      }
      const localGuard = localSeekGuardRef.current;
      if (localGuard && now <= localGuard.untilMs) {
        if (Math.abs(video.currentTime - localGuard.target) <= 1.5) {
          localSeekGuardRef.current = null;
        }
        return;
      }
      if (scrubToRef.current === null) {
        emitSyncAction("seek", video.currentTime);
      }
    };

    video.addEventListener("play", onNativePlay);
    video.addEventListener("pause", onNativePause);
    video.addEventListener("ratechange", onNativeRateChange);
    video.addEventListener("seeking", onNativeSeeking);
    video.addEventListener("seeked", onNativeSeeked);
    return () => {
      video.removeEventListener("play", onNativePlay);
      video.removeEventListener("pause", onNativePause);
      video.removeEventListener("ratechange", onNativeRateChange);
      video.removeEventListener("seeking", onNativeSeeking);
      video.removeEventListener("seeked", onNativeSeeked);
    };
  }, [videoRef, onSyncAction, canControlPlayback, snapToRoom, notifyReadOnly, emitSyncAction, guestLimit, live]);

  const hasSyncCommand = Boolean(syncCommand);

  // Vong hieu chinh lech thoi gian dinh ky + Host anchor sau khi thoat buffering trong phong xem chung.
  useEffect(() => {
    if (!hasSyncCommand) return;
    const video = videoRef.current;
    if (!video) return;

    const markBuffering = () => {
      if (onSyncAction && isRoomHost && canControlPlayback && !live && !adBreakActive) {
        wasBufferingRef.current = true;
      }
    };

    const markWaiting = () => {
      isBufferingRef.current = true;
      markBuffering();
    };

    const markReady = () => {
      isBufferingRef.current = false;
    };

    const reconcileDrift = (tightSnap = false) => {
      const snap = roomSyncStateRef.current;
      if (!snap || scrubToRef.current !== null) return;
      if (!Number.isFinite(video.duration) || video.duration <= 0) return;
      if (video.seeking || video.readyState < 2 || (!video.paused && isBufferingRef.current)) return;
      const nowMs = Date.now();
      const targetTime = computeLivePosition(
        {
          playing: snap.playing,
          positionSec: snap.positionSec,
          playbackRate: snap.playbackRate,
          stateUpdatedAtMs: snap.stateUpdatedAtMs,
        },
        snap.clockOffsetMs,
      );

      if (
        shouldTriggerHostAnchor({
          canControlPlayback,
          isRoomHost,
          hasSyncAction: Boolean(onSyncAction),
          live,
          adBreakActive,
          isScrubbing: scrubToRef.current !== null,
          paused: video.paused,
          ended: video.ended,
          readyState: video.readyState,
          wasBuffering: wasBufferingRef.current,
          currentTimeSec: video.currentTime,
          roomState: snap,
          nowMs,
          lastAnchorAtMs: lastAnchorAtRef.current,
          remoteSyncUntilMs: applyingRemoteSyncUntilRef.current,
        })
      ) {
        wasBufferingRef.current = false;
        lastAnchorAtRef.current = nowMs;
        emitSyncAction("anchor", video.currentTime, video.playbackRate);
        return;
      }

      if (
        wasBufferingRef.current &&
        isRoomHost &&
        canControlPlayback &&
        !video.paused &&
        !video.ended &&
        video.readyState >= 3 &&
        Math.abs(video.currentTime - targetTime) <= 1.5
      ) {
        wasBufferingRef.current = false;
      }

      if (tightSnap || pendingQualitySnapRef.current) {
        pendingQualitySnapRef.current = false;
        snapToRoom();
        return;
      }

      const correction = computeSyncCorrection(
        video.currentTime,
        targetTime,
        snap.playing,
        snap.playbackRate,
      );
      const boundedSeek =
        correction.seekToSec !== null
          ? clampTimeForGuest(Math.min(Math.max(correction.seekToSec, 0), video.duration))
          : null;
      const needRate = Math.abs(video.playbackRate - correction.playbackRate) > 0.01;
      const needSeek = boundedSeek !== null;
      const needPlay = snap.playing && video.paused;
      const needPause = !snap.playing && !video.paused;
      if (!needRate && !needSeek && !needPlay && !needPause) return;
      applyingRemoteSyncUntilRef.current = Date.now() + 650;
      if (needRate) {
        controls.setRate(correction.playbackRate);
      }
      if (needSeek && boundedSeek !== null) {
        markRemoteSeek(boundedSeek);
        controls.seekTo(boundedSeek);
      }
      if (needPlay) {
        tryRoomPlay();
      } else if (!snap.playing) {
        pendingRoomPlayCleanupRef.current?.();
        if (needPause) controls.pause();
      }
    };

    const onPeriodicReconcile = () => reconcileDrift(false);
    const onPlayingReconcile = () => {
      markReady();
      reconcileDrift(false);
    };
    const onTightSnapReconcile = () => {
      markReady();
      reconcileDrift(true);
    };
    const onVisibilitySnap = () => {
      if (document.visibilityState === "visible") {
        reconcileDrift(true);
      }
    };

    const timer = window.setInterval(onPeriodicReconcile, 1000);
    video.addEventListener("waiting", markWaiting);
    video.addEventListener("stalled", markBuffering);
    video.addEventListener("canplay", onTightSnapReconcile);
    video.addEventListener("canplaythrough", markReady);
    video.addEventListener("playing", onPlayingReconcile);
    video.addEventListener("loadedmetadata", onPeriodicReconcile);
    document.addEventListener("visibilitychange", onVisibilitySnap);
    return () => {
      window.clearInterval(timer);
      video.removeEventListener("waiting", markWaiting);
      video.removeEventListener("stalled", markBuffering);
      video.removeEventListener("canplay", onTightSnapReconcile);
      video.removeEventListener("canplaythrough", markReady);
      video.removeEventListener("playing", onPlayingReconcile);
      video.removeEventListener("loadedmetadata", onPeriodicReconcile);
      document.removeEventListener("visibilitychange", onVisibilitySnap);
    };
  }, [hasSyncCommand, videoRef, controls, clampTimeForGuest, markRemoteSeek, tryRoomPlay, snapToRoom, onSyncAction, isRoomHost, canControlPlayback, live, adBreakActive, emitSyncAction]);

  // ------------------------------------------------------------ ban phim

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    // Dang chieu quang cao pre/mid/post-roll: khoa phim tat de khong tua / bo qua.
    if (adBreakActive) {
      if (event.key === " ") event.preventDefault();
      return;
    }
    if (guestLimitReached && [" ", "k", "l", "arrowright", "end"].includes(event.key.toLowerCase())) {
      event.preventDefault();
      return;
    }
    // Khong chan to hop phim trinh duyet/he thong (Ctrl/Cmd/Alt) hoac khi dang nhap lieu.
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Khong cuop phim khi con tro dang o trong o nhap lieu.
    const target = event.target as HTMLElement;
    if (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable
    ) {
      return;
    }

    const key = event.key.toLowerCase();
    const handled = true;

    switch (key) {
      case " ":
      case "k":
        togglePlay();
        break;
      case "j":
        nudgeBy(-seekStep);
        break;
      case "l":
        nudgeBy(seekStep);
        break;
      case "arrowleft":
        nudgeBy(-5);
        break;
      case "arrowright":
        nudgeBy(5);
        break;
      case "arrowup":
        setVolume(Math.min(state.volume + 0.05, 1));
        show();
        break;
      case "arrowdown":
        setVolume(Math.max(state.volume - 0.05, 0));
        show();
        break;
      case "c":
        if (tracks.length > 0) {
          setSubtitleIndex((current) => (current >= 0 ? -1 : 0));
          show();
        }
        break;
      case "m":
        controls.toggleMute();
        show();
        break;
      case "f":
        toggleFullscreen();
        break;
      case "t":
        onToggleTheater();
        break;
      case "i":
        togglePip();
        break;
      case "n":
        onNext?.();
        break;
      case "p":
        onPrevious?.();
        break;
      case "home":
        if (!canControlPlayback) {
          notifyReadOnly();
          show();
          break;
        }
        commitSeekUndo(videoRef.current?.currentTime ?? state.currentTime, 0);
        markProgrammaticLocalSeek(0);
        controls.seekTo(0);
        emitSyncAction("seek", 0);
        break;
      case "end": {
        if (!canControlPlayback) {
          notifyReadOnly();
          show();
          break;
        }
        const endTarget = clampTimeForGuest(state.duration);
        commitSeekUndo(videoRef.current?.currentTime ?? state.currentTime, endTarget);
        markProgrammaticLocalSeek(endTarget);
        controls.seekTo(endTarget);
        emitSyncAction("seek", endTarget);
        break;
      }
      default:
        if (/^[0-9]$/.test(key) && state.duration > 0) {
          if (!canControlPlayback) {
            notifyReadOnly();
            show();
            break;
          }
          const from = videoRef.current?.currentTime ?? state.currentTime;
          const to = clampTimeForGuest((state.duration * Number(key)) / 10);
          markProgrammaticLocalSeek(to);
          controls.seekTo(to);
          commitSeekUndo(from, to);
          emitSyncAction("seek", to);
          show();
        } else {
          return;
        }
    }

    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  // ------------------------------------------------------------ thanh tien do

  const progressRef = useRef<HTMLDivElement>(null);

  function ratioAt(clientX: number): number {
    const bar = progressRef.current;
    if (!bar) return 0;
    const rect = bar.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.min(Math.max((clientX - rect.left) / rect.width, 0), 1);
  }

  const scrubFrom = useRef(0);

  function getScrubDuration(): number {
    const rawDur = videoRef.current?.duration;
    return typeof rawDur === "number" && Number.isFinite(rawDur) && rawDur > 0
      ? rawDur
      : state.duration;
  }

  function onScrubStart(event: ReactPointerEvent<HTMLDivElement>) {
    if (!canControlPlayback) {
      notifyReadOnly();
      show();
      return;
    }
    keepVisible();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Bo qua neu trinh duyet khong cho capture pointer tong hop.
    }
    scrubFrom.current = videoRef.current?.currentTime ?? state.currentTime;
    const dur = getScrubDuration();
    const seconds = clampTimeForGuest(ratioAt(event.clientX) * dur);
    userSeekedForSrcRef.current = src;
    scrubToRef.current = seconds;
    setScrub(seconds);
  }

  function onScrubMove(event: ReactPointerEvent<HTMLDivElement>) {
    pendingScrubMoveRef.current = { clientX: event.clientX, pointerType: event.pointerType };
    if (scrubMoveRafRef.current !== null) return;
    scrubMoveRafRef.current = window.requestAnimationFrame(() => {
      scrubMoveRafRef.current = null;
      const pending = pendingScrubMoveRef.current;
      if (!pending) return;
      const dur = getScrubDuration();
      const seconds = clampTimeForGuest(ratioAt(pending.clientX) * dur);
      if (pending.pointerType === "mouse") {
        setHover(seconds);
      }
      if (scrubToRef.current !== null) {
        scrubToRef.current = seconds;
        setScrub(seconds);
      }
    });
  }

  function onScrubEnd(event: ReactPointerEvent<HTMLDivElement>) {
    if (!canControlPlayback) return;
    pendingScrubMoveRef.current = null;
    if (scrubMoveRafRef.current !== null) {
      window.cancelAnimationFrame(scrubMoveRafRef.current);
      scrubMoveRafRef.current = null;
    }
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    } catch {
      // Bo qua neu pointer capture da mat truoc do.
    }
    const hadActiveScrub = scrubToRef.current !== null || scrub !== null;
    if (!hadActiveScrub) return;
    const dur = getScrubDuration();
    const fallbackTo = scrubToRef.current ?? scrub;
    const rawFinal =
      event.type !== "pointercancel" && dur > 0
        ? ratioAt(event.clientX) * dur
        : fallbackTo;
    const finalTo =
      rawFinal !== null && Number.isFinite(rawFinal)
        ? clampTimeForGuest(Math.min(Math.max(rawFinal, 0), dur > 0 ? dur : rawFinal))
        : null;
    scrubToRef.current = null;
    if (finalTo !== null) {
      markProgrammaticLocalSeek(finalTo);
      controls.seekTo(finalTo);
      commitSeekUndo(scrubFrom.current, finalTo);
      emitSyncAction("seek", finalTo);
    }
    setScrub(null);
    if (state.playing) show();
  }

  const [hover, setHover] = useState<number | null>(null);

  const played = state.duration > 0 ? ((scrub ?? state.currentTime) / state.duration) * 100 : 0;
  const hoverPercent = hover !== null && state.duration > 0 ? (hover / state.duration) * 100 : 0;
  const tooltipLeftPct = Math.min(Math.max(hoverPercent, 5), 95);

  // Cat thanh tien do thanh tung doan theo chuong, kieu YouTube. Chuong dau tien
  // khong bat buoc bat dau tu 0 nen phai tu them doan mo dau.
  const segments = useMemo(() => {
    if (state.duration <= 0) return [{ start: 0, end: state.duration, title: null as string | null }];

    const marks = (chapters ?? []).filter((mark) => mark.at > 0 && mark.at < state.duration);
    if (marks.length === 0) {
      return [{ start: 0, end: state.duration, title: null as string | null }];
    }

    const starts = [0, ...marks.map((mark) => mark.at)];
    const titles = [
      (chapters ?? []).find((mark) => mark.at === 0)?.title ?? null,
      ...marks.map((mark) => mark.title),
    ];

    return starts.map((start, index) => ({
      start,
      end: starts[index + 1] ?? state.duration,
      title: titles[index],
    }));
  }, [chapters, state.duration]);

  /** Doan dang o duoi con tro: dung de to dam no tren thanh va hien ten len tren. */
  const hoveredIndex =
    hover === null ? -1 : segments.findIndex((part) => hover >= part.start && hover < part.end);

  const hoveredChapter = hoveredIndex >= 0 ? segments[hoveredIndex].title : null;

  const idle = !visible && state.playing && panel === null;
  const overlayIntroSec = Math.max(0, Math.min(15, playerConfig.titleOverlayIntroSeconds ?? 5));

  useEffect(() => {
    if (!allowTitleOverlay || overlayIntroSec <= 0 || live || startedSrc !== src || introDoneForSrc === src) {
      return;
    }
    const timer = window.setTimeout(() => setIntroDoneForSrc(src), overlayIntroSec * 1000);
    return () => window.clearTimeout(timer);
  }, [allowTitleOverlay, overlayIntroSec, live, startedSrc, src, introDoneForSrc]);

  const introReveal =
    Boolean(allowTitleOverlay) &&
    overlayIntroSec > 0 &&
    !live &&
    startedSrc === src &&
    introDoneForSrc !== src;
  const showLeftTitleOverlay = Boolean(
    allowTitleOverlay &&
      !live &&
      !guestLimitReached &&
      !state.error &&
      !adBreakActive &&
      !showPauseAd &&
      !showOverlayAd &&
      !state.ended &&
      !toast &&
      panel === null &&
      (introReveal || !state.playing || visible),
  );
  const loginNextPath =
    hydrated && typeof window !== "undefined"
      ? `${window.location.pathname}${window.location.search}`
      : pathname;

  const handleShellPointerDownCapture = useCallback(() => {
    onUserInteract?.();
  }, [onUserInteract]);

  return (
    <div
      ref={shellRef}
      tabIndex={0}
      role="region"
      data-player-surface="true"
      aria-label={`Trình phát: ${title}`}
      onKeyDown={onKeyDown}
      onPointerDownCapture={handleShellPointerDownCapture}
      onPointerMove={handleShellPointerMove}
      onPointerLeave={handleShellPointerLeave}
      className={`group overflow-hidden bg-black outline-none ${
        isFsLocked ? "player-fs-active" : ""
      } ${
        pseudoFullscreen
          ? "fixed inset-0 z-[9990] h-dvh w-screen rounded-none"
          : fullscreen
            ? "relative h-dvh w-full"
            : verticalMode
              ? "relative mx-auto aspect-[9/16] max-h-[72dvh] w-full max-w-[430px] rounded-xl border border-white/10 shadow-2xl sm:max-h-[82dvh]"
              : "relative aspect-video w-full rounded-none sm:rounded-xl"
      } ${idle ? "cursor-none" : "cursor-default"}`}
    >
      <video
        ref={videoRef}
        playsInline
        preload="metadata"
        poster={poster ?? undefined}
        onLoadedMetadata={(event) => {
          const vid = event.currentTarget;
          if (vid.videoWidth > 0 && vid.videoHeight > 0) {
            onVideoDimensions?.(vid.videoWidth, vid.videoHeight);
          }
        }}
        onPointerDown={handleVideoPointerDown}
        onClick={handleVideoClick}
        onDoubleClick={toggleFullscreen}
        onPlaying={() => {
          const video = videoRef.current;
          if (guestLimit !== null && !live && video && video.currentTime >= guestLimit) {
            video.pause();
            return;
          }
          setStartedSrc(src);
          setPauseDismissed(false);
        }}
        onPlay={(event) => {
          if (guestLimit !== null && !live && event.currentTarget.currentTime >= guestLimit) {
            event.currentTarget.pause();
          }
        }}
        onSeeking={(event) => {
          const localGuard = localSeekGuardRef.current;
          const isProgrammatic = Boolean(localGuard && Date.now() <= localGuard.untilMs);
          if (!isProgrammatic && event.currentTarget.currentTime > 1) {
            userSeekedForSrcRef.current = src;
          }
          if (guestLimit !== null && !live && event.currentTarget.currentTime > guestLimit) {
            event.currentTarget.currentTime = guestLimit;
          }
        }}
        onTimeUpdate={(event) => {
          const video = event.currentTarget;
          if (guestLimit !== null && !live && video.currentTime >= guestLimit) {
            if (!video.paused) video.pause();
            if (video.currentTime > guestLimit) video.currentTime = guestLimit;
            return;
          }
          if (!midrollAd || adBreakActive) return;
          const tracker = midrollCueRef.current;
          if (tracker.src !== src) {
            tracker.src = src;
            tracker.cue = 0;
            tracker.count = 0;
            tracker.primed = false;
          }

          const mode = midrollAd.midrollMode ?? "once";
          const cap =
            (midrollAd.maxAdsPerEpisode ?? 0) > 0
              ? (midrollAd.maxAdsPerEpisode as number)
              : mode === "once"
                ? 1
                : Number.POSITIVE_INFINITY;
          if (tracker.count >= cap) return;

          const now = video.currentTime;
          let cue = 0;
          if (mode === "interval") {
            const stepSec = Math.max(
              MIN_MIDROLL_INTERVAL_SEC,
              (midrollAd.midrollIntervalMinutes ?? 0) * 60,
            );
            cue = Math.floor(now / stepSec);
          } else if (mode === "percent") {
            const pct = Math.min(99, Math.max(1, midrollAd.midrollPercent ?? 0));
            cue = Number.isFinite(video.duration) && video.duration > 0 && midrollAd.midrollPercent
              ? Number(now >= (video.duration * pct) / 100)
              : 0;
          } else {
            const triggerAt = midrollAd.midrollAtSeconds ?? 0;
            cue = triggerAt > 0 ? Number(now >= triggerAt) : 0;
          }

          if (!tracker.primed) {
            // Xem tiep giua tap: lay moc hien tai lam goc, khong chen quang cao ngay.
            tracker.primed = true;
            if (mode === "interval") {
              tracker.cue = cue;
              return;
            }
          }
          if (cue <= tracker.cue) return;
          tracker.cue = cue;
          tracker.count += 1;
          video.pause();
          setMidrollActiveKey(`${src}::${tracker.count}`);
        }}
        className={`size-full ${fillZoom ? "object-cover" : "object-contain"}`}
      >
        {tracks.map((track) => (
          <track
            key={track.url}
            kind="subtitles"
            src={track.url}
            srcLang={track.lang}
            label={track.label}
          />
        ))}
      </video>

      <DanmakuOverlay
        items={danmakuItems}
        visible={danmakuVisible && !adBreakActive && !guestLimitReached}
      />

      {showPreroll && prerollAd && (
        <VideoPrerollOverlay
          key={`${src}-${prerollAd.id}`}
          ads={prerollAds}
          isMobile={isMobile}
          onTrack={trackPreroll}
          onDone={donePreroll}
        />
      )}

      {showMidroll && midrollAd && (
        <VideoPrerollOverlay
          key={midrollActiveKey ?? `${src}-${midrollAd.id}`}
          ads={midrollAds}
          isMobile={isMobile}
          onTrack={trackMidroll}
          onDone={doneMidroll}
        />
      )}

      {showPostroll && postrollAd && (
        <VideoPrerollOverlay
          key={`post-${src}-${postrollAd.id}`}
          ads={postrollAds}
          isMobile={isMobile}
          onTrack={trackPostroll}
          onDone={donePostroll}
        />
      )}

      {showOverlayAd && overlayAd && (
        <PlayerOverlayBanner
          key={`overlay-${src}-${overlayAd.id}`}
          ad={overlayAd}
          isMobile={isMobile}
          onClose={closeOverlayAd}
          onTrack={trackOverlayAd}
        />
      )}

      {showPauseAd && pauseAd && (
        <PlayerPauseAdOverlay
          key={`pause-${src}-${pauseAd.id}`}
          ad={pauseAd}
          isMobile={isMobile}
          onClose={dismissPauseAd}
          onResume={resumeFromPauseAd}
          onTrack={trackPauseAd}
        />
      )}

      {guestLimit !== null && !live && !guestLimitReached && !showPreroll && !showMidroll && (
        <div className="pointer-events-none absolute left-3 top-3 z-[15] inline-flex items-center gap-1.5 rounded-full border border-amber-400/35 bg-black/75 px-3 py-1 text-[11px] font-medium text-amber-200 backdrop-blur-md">
          <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />
          <span>Chế độ Khách: xem thử 10 phút đầu</span>
        </div>
      )}

      {/* Dang tai: vong xoay mong kieu YouTube, khong lam toi ca khung */}
      {state.waiting && !state.error && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex flex-col items-center gap-3">
            <span className="size-14 animate-spin rounded-full border-[3px] border-white/20 border-t-white" />
            <span className="rounded bg-black/40 px-2 py-0.5 text-xs text-white/85 backdrop-blur-sm">
              Đang tải video…
            </span>
          </div>
        </div>
      )}

      {/* Thuyet minh: bao tien do khi dang tao, hoac loi */}
      {dub.status === "working" && (
        <div className="absolute left-4 top-4 flex items-center gap-2 rounded-lg bg-black/80 px-3 py-2 text-xs text-white shadow-lg backdrop-blur-sm">
          <span className="size-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
          <span>
            Đang tạo thuyết minh — {dubPhaseLabel(dub.progress?.phase)}
            {dub.progress && dub.progress.total > 0
              ? ` ${Math.round((dub.progress.done / dub.progress.total) * 100)}%`
              : "…"}
          </span>
        </div>
      )}
      {dub.status === "error" && dub.error && (
        <button
          type="button"
          onClick={() => dub.start()}
          className="absolute left-4 top-4 max-w-[70%] rounded-lg bg-black/85 px-3 py-2 text-left text-xs text-white shadow-lg backdrop-blur-sm"
        >
          Thuyết minh lỗi: {dub.error} — bấm để thử lại.
        </button>
      )}

      {/* Nut phat lon o giua khi dang dung (chi desktop, mobile dung cum 3 nut cam ung) */}
      {!state.playing && !state.waiting && !state.error && !flash && !showPreroll && !showMidroll && !showPauseAd && !guestLimitReached && (
        <button
          type="button"
          onClick={togglePlay}
          aria-label="Phát"
          className="absolute inset-0 hidden place-items-center md:grid"
        >
          <span className="grid size-[68px] place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition hover:scale-105 hover:bg-brand">
            <PlayIcon width={34} height={34} />
          </span>
        </button>
      )}

      {/* Chop tron phat / tam dung o giua, giong YouTube moi */}
      {roomAutoplayMuted && state.muted && (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-30 flex justify-center px-3">
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              const video = videoRef.current;
              if (video) {
                video.muted = false;
                if (video.volume === 0) video.volume = 0.5;
              }
              setRoomAutoplayMuted(false);
            }}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-brand/60 bg-black/80 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-md transition hover:bg-brand hover:text-brand-fg"
          >
            <VolumeMutedIcon />
            <span>Trình duyệt đang tắt tiếng tự phát — Bấm để bật tiếng video</span>
          </button>
        </div>
      )}

      {flash && (
        <div
          key={flash.id}
          className="pointer-events-none absolute inset-0 grid place-items-center"
        >
          <span className="player-flash grid size-[72px] place-items-center rounded-full bg-black/55 text-white">
            {flash.playing ? (
              <PlayIcon width={34} height={34} />
            ) : (
              <PauseIcon width={34} height={34} />
            )}
          </span>
        </div>
      )}

      {/* Cum 3 nut giua man hinh tren di dong (< md): tua lui / phat-dung / tua toi */}
      {visible &&
        !state.waiting &&
        !state.error &&
        !showPreroll &&
        !showMidroll &&
        !showPauseAd &&
        !guestLimitReached &&
        !state.ended && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-7 md:hidden">
            {!live && (
              <button
                type="button"
                aria-label={`Tua lùi ${seekStep} giây`}
                onClick={(event) => {
                  event.stopPropagation();
                  nudgeBy(-seekStep);
                  show();
                }}
                className="pointer-events-auto grid size-11 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition active:scale-95"
              >
                <SeekBackIcon seconds={seekStep} />
              </button>
            )}
            <button
              type="button"
              aria-label={state.playing ? "Tạm dừng" : "Phát"}
              onClick={(event) => {
                event.stopPropagation();
                togglePlay();
              }}
              className="pointer-events-auto grid size-14 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm transition hover:bg-brand active:scale-95"
            >
              {state.playing ? <PauseIcon width={28} height={28} /> : <PlayIcon width={28} height={28} />}
            </button>
            {!live && (
              <button
                type="button"
                aria-label={`Tua tới ${seekStep} giây`}
                onClick={(event) => {
                  event.stopPropagation();
                  nudgeBy(seekStep);
                  show();
                }}
                className="pointer-events-auto grid size-11 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm transition active:scale-95"
              >
                <SeekForwardIcon seconds={seekStep} />
              </button>
            )}
          </div>
        )}

      {/* Bao hieu tua nhanh: nen mo dan mot nua man + ba mui ten nhap nhay */}
      {nudge && (
        <div
          key={nudge.id}
          className={`pointer-events-none absolute inset-y-0 grid w-2/5 place-items-center ${
            nudge.seconds < 0 ? "left-0" : "right-0"
          }`}
        >
          <span
            aria-hidden="true"
            className={`player-ripple absolute inset-0 bg-white/10 ${
              nudge.seconds < 0
                ? "rounded-r-[100%] [transform:translateX(-30%)]"
                : "rounded-l-[100%] [transform:translateX(30%)]"
            }`}
          />
          <div className="relative flex flex-col items-center gap-1 text-white">
            <div
              className={`player-chevron flex ${nudge.seconds < 0 ? "" : "flex-row-reverse"}`}
            >
              {nudge.seconds < 0 ? (
                <>
                  <ChevronLeftIcon width={22} height={22} />
                  <ChevronLeftIcon width={22} height={22} />
                  <ChevronLeftIcon width={22} height={22} />
                </>
              ) : (
                <>
                  <ChevronRightIcon width={22} height={22} />
                  <ChevronRightIcon width={22} height={22} />
                  <ChevronRightIcon width={22} height={22} />
                </>
              )}
            </div>
            <span className="text-sm font-medium tabular-nums">
              {Math.abs(nudge.seconds)} giây
            </span>
          </div>
        </div>
      )}

      {state.error && (
        <div className="absolute inset-0 grid place-items-center bg-black/80 px-6 text-center">
          <div>
            <p className="text-sm text-white">{state.error}</p>
            <p className="mt-1 text-xs text-white/60">
              Máy chủ này không hỗ trợ phát trực tiếp. Hãy thử máy chủ hoặc tập khác.
            </p>
          </div>
        </div>
      )}

      {/* Thong bao kem hoan tac */}
      {toast && (
        <div
          key={toast.id}
          onPointerDown={(event) => event.stopPropagation()}
          onPointerEnter={() => setToastHeld(true)}
          onPointerLeave={() => setToastHeld(false)}
          className={`pointer-events-auto absolute left-4 z-20 overflow-hidden rounded-lg bg-black/85 text-xs text-white shadow-lg backdrop-blur-sm transition-[bottom] duration-200 ${
            idle ? "bottom-6" : "bottom-20"
          } ${toastLeaving ? "player-toast-leaving" : "player-toast"}`}
        >
          <div className="flex items-center gap-3 px-3 py-2">
            <span>{toast.text}</span>
            {toast.undo && (
              <button
                type="button"
                onPointerDown={(event) => event.stopPropagation()}
                onClick={(event) => {
                  event.stopPropagation();
                  toast.undo?.();
                  setToastHeld(false);
                  showToast({ id: Date.now(), text: "Đã hoàn tác", ms: CONFIRM_MS });
                }}
                className="cursor-pointer rounded px-1.5 py-0.5 font-medium text-blue-400 transition hover:bg-white/10 hover:text-blue-300"
              >
                Hoàn tác
              </button>
            )}
          </div>

          {/* Vach dem nguoc, dung lai khi con tro dang giu thong bao */}
          <span
            className="player-toast-bar block h-0.5 bg-white/40"
            style={{
              animationDuration: `${toast.ms ?? TOAST_MS}ms`,
              animationPlayState: toastHeld ? "paused" : "running",
            }}
          />
        </div>
      )}

      {/* Man hinh het tap: dem nguoc sang tap ke (neu bat), hoac cho phat lai / xem tiep */}
      {state.ended && !state.error && !state.waiting && !showPostroll && !guestLimitReached && (
        <EndScreen
          key={countingDown ? "countdown" : "ended"}
          hasNext={Boolean(onNext)}
          countdown={countingDown}
          seconds={AUTO_NEXT_SECONDS}
          nextName={nextEpisodeName}
          onNext={onNext}
          onReplay={replay}
          onCancel={() => setAutoNextOff(src)}
        />
      )}

      {guestLimitReached && (
        <div
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          className="absolute inset-0 z-30 grid place-items-center overflow-y-auto bg-black/88 px-3 py-3 text-center backdrop-blur-md sm:px-5 sm:py-5"
        >
          <div className="w-full max-w-md space-y-2.5 rounded-2xl border border-brand/35 bg-surface/95 p-3.5 shadow-2xl sm:space-y-4 sm:p-6">
            <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-brand/35 bg-brand/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-brand">
              Giới hạn Khách · 10:00
            </div>
            <p className="text-sm font-semibold leading-relaxed text-fg sm:text-base">
              Tài khoản Khách không sử dụng được dịch vụ xem trọn bộ (chỉ xem thử 10 phút đầu) — phải đăng ký tài khoản thành viên để xem tiếp.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              <GuestLogoutButton nextPath={loginNextPath} />
              <button
                type="button"
                onClick={replay}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-chip-hover"
              >
                <ReplayIcon width={16} height={16} />
                <span>Xem lại từ đầu</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Khoi Title Logo PNG & metadata dong bo Admin o goc duoi-trai phia tren thanh dieu khien */}
      {allowTitleOverlay && (
        <div
          aria-hidden={!showLeftTitleOverlay}
          className={`pointer-events-none absolute bottom-12 left-3 right-12 z-[8] max-w-[78%] sm:bottom-[84px] sm:left-6 sm:right-auto sm:max-w-lg transition-all duration-300 ${
            showLeftTitleOverlay ? "translate-y-0 opacity-100" : "translate-y-2 opacity-0"
          }`}
        >
          <div className="space-y-1 drop-shadow-[0_2px_12px_rgba(0,0,0,0.92)]">
            <TitleLogoDisplay
              src={titleLogoUrl}
              pending={titleLogoPending}
              title={overlayTitle?.trim() || title}
              size="player"
            />
            {overlaySubtitle && (
              <p className="line-clamp-1 text-[11px] font-semibold text-white/95 sm:text-sm">
                {overlaySubtitle}
              </p>
            )}
            {overlayMeta && (
              <p className="line-clamp-1 text-[11px] font-medium text-white/75 sm:text-xs">{overlayMeta}</p>
            )}
            {overlaySynopsis && (
              <p className="hidden text-xs leading-relaxed text-white/70 sm:line-clamp-2">
                {overlaySynopsis}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Lop dieu khien: wrapper gradient pointer-events-none de khong chan cum nut Play giua man hinh di dong */}
      <div
        onPointerEnter={handleControlsPointerEnter}
        onPointerLeave={handleControlsPointerLeave}
        onPointerDown={handleControlsPointerDown}
        className={`pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 via-black/35 to-transparent px-3 pb-2.5 pt-14 transition-opacity duration-200 ${
          panel !== null ? "z-30" : "z-10"
        } ${idle || guestLimitReached ? "opacity-0" : "opacity-100"}`}
      >
        {/* Thanh tien do */}
        <div
          ref={progressRef}
          role="slider"
          aria-label="Tiến độ phát"
          aria-valuemin={0}
          aria-valuemax={Math.round(state.duration)}
          aria-valuenow={Math.round(state.currentTime)}
          tabIndex={0}
          onPointerDown={onScrubStart}
          onPointerMove={onScrubMove}
          onPointerUp={onScrubEnd}
          onPointerCancel={onScrubEnd}
          onPointerLeave={() => {
            pendingScrubMoveRef.current = null;
            if (scrubMoveRafRef.current !== null) {
              window.cancelAnimationFrame(scrubMoveRafRef.current);
              scrubMoveRafRef.current = null;
            }
            setHover(null);
          }}
          className={`group/bar relative flex h-7 touch-none cursor-pointer items-center sm:h-6 ${
            idle || guestLimitReached ? "pointer-events-none" : "pointer-events-auto"
          } ${live ? "hidden" : ""}`}
        >
          <div className="relative h-[3px] w-full transition-all group-hover/bar:h-[5px]">
            {/* Moi chuong la mot doan rieng, cach nhau mot khe nho */}
            {/*
              Re chuot toi dau thi doan chuong o do noi cao han han cac doan khac, va
              cac khe giua cac doan gian ra - nhin mot cai la thay ranh gioi chuong
              nam o dau, giong thanh tien do cua YouTube.
            */}
            <div className="absolute inset-0 flex items-center gap-[2px] transition-all duration-150 group-hover/bar:gap-[3px]">
              {segments.map((part, index) => {
                const width = ((part.end - part.start) / state.duration) * 100;
                const span = part.end - part.start;
                const cut = (value: number) =>
                  span <= 0 ? 0 : Math.min(Math.max((value - part.start) / span, 0), 1) * 100;
                const active = index === hoveredIndex;

                return (
                  <div
                    key={part.start}
                    className={`relative overflow-hidden rounded-full transition-all duration-150 ${
                      active ? "h-[9px] bg-white/45" : "h-full bg-white/25"
                    }`}
                    style={{ width: `${width}%` }}
                  >
                    <div
                      className="absolute inset-y-0 left-0 bg-white/40"
                      style={{ width: `${cut(state.buffered)}%` }}
                    />
                    <div
                      className="absolute inset-y-0 left-0 bg-brand"
                      style={{ width: `${cut((scrub ?? state.currentTime))}%` }}
                    />
                  </div>
                );
              })}
            </div>

            <span
              className="absolute top-1/2 size-3.5 -translate-x-1/2 -translate-y-1/2 scale-0 rounded-full bg-brand shadow-[0_0_3px_rgba(0,0,0,0.5)] transition-transform duration-150 group-hover/bar:scale-100"
              style={{ left: `${played}%` }}
            />
          </div>

          {hover !== null && state.duration > 0 && (
            <div
              className="pointer-events-none absolute bottom-full mb-2 flex -translate-x-1/2 flex-col items-center gap-1"
              style={{ left: `${tooltipLeftPct}%` }}
            >
              {hoveredChapter && (
                <span className="max-w-[200px] truncate rounded bg-black/85 px-1.5 py-0.5 text-[11px] font-medium text-white">
                  {hoveredChapter}
                </span>
              )}

              <span className="rounded bg-black/85 px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-white">
                {formatTime(hover)}
              </span>
            </div>
          )}
        </div>

        {/* Hang nut */}
        <div
          className={`flex items-center gap-1 text-white ${
            idle || guestLimitReached ? "pointer-events-none" : "pointer-events-auto"
          }`}
        >
          {/*
            Phim bo thi luon ve ca hai nut, cai nao khong dung duoc thi lam mo di
            chu khong an: an mot ben se lam ca cum nut xe dich moi lan doi tap.
          */}
          {episodeNav && (
            <ControlButton
              label="Tập trước (p)"
              onClick={onPrevious}
              disabled={!onPrevious}
              className="hidden md:grid"
            >
              <PreviousEpisodeIcon />
            </ControlButton>
          )}

          {!live && (
            <ControlButton
              label={`Tua lùi ${seekStep} giây (j)`}
              onClick={() => nudgeBy(-seekStep)}
              className="hidden md:grid"
            >
              <SeekBackIcon seconds={seekStep} />
            </ControlButton>
          )}

          <ControlButton
            label={state.playing ? "Tạm dừng (k)" : "Phát (k)"}
            onClick={togglePlay}
          >
            {state.playing ? <PauseIcon /> : <PlayIcon />}
          </ControlButton>

          {!live && (
            <ControlButton
              label={`Tua tới ${seekStep} giây (l)`}
              onClick={() => nudgeBy(seekStep)}
              className="hidden md:grid"
            >
              <SeekForwardIcon seconds={seekStep} />
            </ControlButton>
          )}

          {episodeNav && (
            <ControlButton
              label="Tập tiếp theo (n)"
              onClick={onNext}
              disabled={!onNext}
              className="hidden md:grid"
            >
              <NextEpisodeIcon />
            </ControlButton>
          )}

          <VolumeControl
            volume={state.volume}
            muted={state.muted}
            onToggleMute={controls.toggleMute}
            onChange={setVolume}
          />

          {live ? (
            <span className="ml-1 flex shrink-0 select-none items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold text-white/90 sm:text-xs">
              <span className="size-2 animate-pulse rounded-full bg-brand" />
              TRỰC TIẾP
            </span>
          ) : (
            <span className="ml-1 shrink-0 select-none whitespace-nowrap text-[11px] tabular-nums text-white/90 sm:text-xs">
              {formatTime(state.currentTime)} / {formatTime(state.duration)}
            </span>
          )}

          {episodeLabel && (
            <span className="ml-2 hidden select-none rounded bg-white/15 px-2 py-0.5 text-xs font-medium text-white sm:inline">
              {episodeLabel}
            </span>
          )}

          {playerConfig.showQualityBadge && state.levels.length > 0 && (
            <span className="ml-1.5 hidden select-none rounded bg-white/15 px-2 py-0.5 text-[11px] font-semibold text-white/90 sm:inline">
              {state.level >= 0
                ? (state.levels.find((item) => item.index === state.level)?.label ?? "Auto")
                : state.levels.length === 1
                  ? state.levels[0].label
                  : "Tự động"}
            </span>
          )}

          <div className="ml-auto flex items-center gap-0.5 sm:gap-1">
            {(danmakuEnabled || danmakuItems.length > 0) && (
              <ControlButton
                label={danmakuVisible ? "Tắt chữ chạy Danmaku" : "Bật chữ chạy Danmaku"}
                onClick={() => setDanmakuVisible((current) => !current)}
              >
                <span className="relative grid place-items-center">
                  <MessageSquareText className="size-[18px]" />
                  {danmakuVisible && (
                    <span className="absolute -bottom-1 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-brand" />
                  )}
                </span>
              </ControlButton>
            )}

            {tracks.length > 0 && (
              <ControlButton
                label={subtitleIndex >= 0 ? "Tắt phụ đề (c)" : "Bật phụ đề (c)"}
                onClick={() => setSubtitleIndex((current) => (current >= 0 ? -1 : 0))}
              >
                <span className="relative grid place-items-center">
                  <SubtitleIcon />
                  {subtitleIndex >= 0 && (
                    <span className="absolute -bottom-1 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-brand" />
                  )}
                </span>
              </ControlButton>
            )}

            {DUB_ENABLED && (
            <ControlButton
              label={
                dub.status === "working"
                  ? "Đang tạo thuyết minh… (bấm để huỷ)"
                  : dub.status === "ready"
                    ? dub.enabled
                      ? "Tắt thuyết minh"
                      : "Bật thuyết minh"
                    : dub.status === "error"
                      ? "Thuyết minh lỗi — thử lại"
                      : "Thuyết minh (tạo giọng đọc tiếng Việt)"
              }
              onClick={() => {
                if (dub.status === "working") dub.stop();
                else if (dub.status === "ready") dub.toggle();
                else dub.start();
              }}
            >
              <span className="relative grid place-items-center">
                {dub.status === "working" ? (
                  <span className="size-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                ) : (
                  <MicIcon />
                )}
                {dub.status === "ready" && dub.enabled && (
                  <span className="absolute -bottom-1 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-brand" />
                )}
              </span>
            </ControlButton>
            )}

            <SettingsMenu
              open={panel !== null}
              panel={panel ?? "root"}
              rate={state.rate}
              levels={state.levels}
              level={state.level}
              audio={audio}
              enableAudioBoost={playerConfig.enableAudioBoost}
              subtitleTracks={tracks}
              subtitleIndex={subtitleIndex}
              onSubtitle={(index) => {
                setSubtitleIndex(index);
                setPanel("root");
              }}
              seekStep={seekStep}
              onSeekStep={(value) => {
                setSeekStep(value);
                setPanel("root");
              }}
              autoplayNext={autoplayNext}
              onToggleAutoplay={() => setAutoplayNext((current) => !current)}
              onOpen={() => {
                setPanel("root");
                keepVisible();
              }}
              onClose={() => {
                setPanel(null);
                if (state.playing) show();
              }}
              onPanel={setPanel}
              onRate={(rate) => {
                if (!canControlPlayback) {
                  notifyReadOnly();
                  setPanel("root");
                  return;
                }
                userRateRef.current = rate;
                const now = Date.now();
                lastEmittedPlaybackRef.current = { action: "rate", at: now };
                controls.setRate(rate);
                setPanel("root");
                const nowTime = videoRef.current?.currentTime ?? state.currentTime;
                emitSyncAction("rate", nowTime, rate);
              }}
              onLevel={(level) => {
                userQualitySrcRef.current = src;
                if (roomSyncStateRef.current) {
                  pendingQualitySnapRef.current = true;
                }
                controls.setLevel(level);
                if (roomSyncStateRef.current) {
                  snapToRoom();
                }
                setPanel("root");
              }}
            />

            {pipSupported && (
              <ControlButton
                label={pip ? "Thoát ảnh trong ảnh (i)" : "Ảnh trong ảnh (i)"}
                onClick={togglePip}
              >
                <span className={pip ? "text-brand" : undefined}>
                  <PictureInPictureIcon />
                </span>
              </ControlButton>
            )}

            <ControlButton
              label={fillZoom ? "Thu gọn vừa khung" : "Zoom tràn viền"}
              onClick={() => {
                setFillZoom((v) => !v);
                show();
              }}
            >
              <span className={`relative grid place-items-center ${fillZoom ? "text-brand" : ""}`}>
                {fillZoom ? <Minimize2 className="size-[18px]" /> : <Maximize2 className="size-[18px]" />}
                {fillZoom && (
                  <span className="absolute -bottom-1 left-1/2 h-0.5 w-4 -translate-x-1/2 rounded-full bg-brand" />
                )}
              </span>
            </ControlButton>

            <ControlButton
              label={theater ? "Chế độ mặc định (t)" : "Chế độ rạp (t)"}
              onClick={onToggleTheater}
              className="hidden md:grid"
            >
              {theater ? <DefaultViewIcon /> : <TheaterIcon />}
            </ControlButton>

            {canRotate && (
              <ControlButton
                label={rotated ? "Thoát xoay ngang" : "Xoay ngang màn hình"}
                onClick={toggleRotate}
              >
                <span className={rotated ? "text-brand" : undefined}>
                  <RotateScreenIcon />
                </span>
              </ControlButton>
            )}

            <ControlButton
              label={fullscreen || pseudoFullscreen ? "Thoát toàn màn hình (f)" : "Toàn màn hình (f)"}
              onClick={toggleFullscreen}
            >
              {fullscreen || pseudoFullscreen ? <ExitFullscreenIcon /> : <FullscreenIcon />}
            </ControlButton>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The dem nguoc hien khi het tap.
 *
 * <p>Tach thanh component rieng de gia tri dau tien dat duoc ngay trong {@code useState}:
 * neu dem trong chinh trinh phat thi phai dat lai bo dem tu trong effect, dieu ma React
 * khuyen khong nen lam. Thoat khoi man hinh nay la component bi go, bo dem tu mat.</p>
 */
/**
 * Man hinh hien khi het tap.
 *
 * <p>Hai che do trong cung mot component (dat gia tri dau ngay trong {@code useState},
 * go khoi man la bo dem tu mat):</p>
 * <ul>
 *   <li><b>Dem nguoc</b> ({@code countdown} = true): con tap ke va dang bat tu chuyen tap.
 *       Hien ten tap ke + vong dem nguoc, het gio thi tu sang tap; kem nut Huy.</li>
 *   <li><b>Thu cong</b>: tat tu chuyen, da bam Huy, hoac la tap cuoi. Cho Phat lai va
 *       (neu con) Xem tap tiep theo.</li>
 * </ul>
 */
function EndScreen({
  hasNext,
  countdown,
  seconds,
  nextName,
  onNext,
  onReplay,
  onCancel,
}: {
  hasNext: boolean;
  countdown: boolean;
  seconds: number;
  nextName?: string | null;
  onNext?: () => void;
  onReplay: () => void;
  onCancel: () => void;
}) {
  // Bo dem dat lai moi lan component gan lai (xem `key` o cho goi): doi giua che do
  // dem nguoc / thu cong la gan lai, nen khong can effect dat lai (tranh set-state-in-effect).
  const [left, setLeft] = useState(seconds);

  useEffect(() => {
    if (!countdown) return;
    const timer = window.setInterval(() => setLeft((current) => Math.max(current - 1, 0)), 1000);
    return () => window.clearInterval(timer);
  }, [countdown]);

  // Dem het thi moi sang tap, lam o day chu khong trong ham cap nhat state:
  // React co the goi ham cap nhat hai lan, sang tap hai lan la nhay mat mot tap.
  useEffect(() => {
    if (!countdown || left > 0) return;
    onNext?.();
  }, [countdown, left, onNext]);

  const ratio = seconds > 0 ? left / seconds : 0;

  return (
    <div className="absolute inset-0 grid place-items-center bg-black/80 px-6">
      <div className="flex w-full max-w-md flex-col items-center gap-4 text-center">
        {countdown ? (
          <>
            <p className="text-xs font-medium uppercase tracking-wider text-white/60">
              Tập tiếp theo sau {left} giây
            </p>
            {nextName && (
              <p className="line-clamp-2-title text-base font-semibold leading-6 text-white">
                {nextName}
              </p>
            )}

            <button
              type="button"
              onClick={onNext}
              aria-label="Xem tập tiếp theo ngay"
              className="relative grid size-16 place-items-center rounded-full bg-black/60 text-white transition hover:scale-105 hover:bg-brand"
            >
              {/* Vong dem nguoc ve bang conic-gradient, khong can them thu vien nao */}
              <span
                aria-hidden="true"
                className="absolute inset-0 rounded-full"
                style={{
                  background: `conic-gradient(var(--brand, #f00) ${(1 - ratio) * 360}deg, rgba(255,255,255,.25) 0deg)`,
                  mask: "radial-gradient(circle, transparent 60%, #000 61%)",
                  WebkitMask: "radial-gradient(circle, transparent 60%, #000 61%)",
                }}
              />
              <NextEpisodeIcon width={26} height={26} />
            </button>

            <button
              type="button"
              onClick={onCancel}
              className="rounded-full bg-white/15 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-white/25"
            >
              Huỷ
            </button>
          </>
        ) : (
          <>
            <p className="text-sm text-white/80">Đã xem hết tập này</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={onReplay}
                className="flex h-10 items-center gap-2 rounded-full bg-white/15 px-5 text-sm font-medium text-white transition hover:bg-white/25"
              >
                <ReplayIcon width={18} height={18} />
                Phát lại
              </button>
              {hasNext && onNext && (
                <button
                  type="button"
                  onClick={onNext}
                  className="flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-sm font-medium text-brand-fg transition hover:opacity-90"
                >
                  <NextEpisodeIcon width={18} height={18} />
                  Tập tiếp theo
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function ControlButton({
  label,
  onClick,
  disabled,
  className,
  children,
}: {
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const displayClass =
    className && /\b(hidden|grid|flex|block|inline)\b/.test(className) ? "" : "grid";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className={`${displayClass} size-8 shrink-0 place-items-center rounded-full text-white transition hover:bg-white/15 disabled:cursor-default disabled:opacity-35 disabled:hover:bg-transparent sm:size-9 ${className ?? ""}`}
    >
      {children}
    </button>
  );
}

function VolumeControl({
  volume,
  muted,
  onToggleMute,
  onChange,
}: {
  volume: number;
  muted: boolean;
  onToggleMute: () => void;
  onChange: (value: number) => void;
}) {
  const level = muted || volume === 0 ? 0 : volume;

  return (
    <div className="group/vol flex items-center">
      <ControlButton label={muted ? "Bật tiếng (m)" : "Tắt tiếng (m)"} onClick={onToggleMute}>
        {level === 0 ? (
          <VolumeMutedIcon />
        ) : level < 0.5 ? (
          <VolumeLowIcon />
        ) : (
          <VolumeHighIcon />
        )}
      </ControlButton>

      {/* Thanh am luong truot ra khi ro chuot tren desktop; an tren di dong de tranh tran thanh dieu khien. */}
      <input
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={level}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label="Âm lượng"
        className="hidden h-1 w-0 cursor-pointer appearance-none rounded-full bg-white/30 opacity-0 transition-all duration-200 group-hover/vol:mx-2 group-hover/vol:w-20 group-hover/vol:opacity-100 focus:mx-2 focus:w-20 focus:opacity-100 md:block [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
        style={{
          backgroundImage: `linear-gradient(to right, white ${level * 100}%, rgba(255,255,255,0.3) ${level * 100}%)`,
        }}
      />
    </div>
  );
}

function SettingsMenu({
  open,
  panel,
  rate,
  levels,
  level,
  audio,
  enableAudioBoost,
  subtitleTracks,
  subtitleIndex,
  onSubtitle,
  seekStep,
  onSeekStep,
  autoplayNext,
  onToggleAutoplay,
  onOpen,
  onClose,
  onPanel,
  onRate,
  onLevel,
}: {
  open: boolean;
  panel: Panel;
  rate: number;
  levels: Array<{ index: number; label: string }>;
  level: number;
  audio: AudioChain;
  enableAudioBoost: boolean;
  subtitleTracks: Subtitle[];
  subtitleIndex: number;
  onSubtitle: (index: number) => void;
  seekStep: number;
  onSeekStep: (seconds: number) => void;
  autoplayNext: boolean;
  onToggleAutoplay: () => void;
  onOpen: () => void;
  onClose: () => void;
  onPanel: (panel: Panel) => void;
  onRate: (rate: number) => void;
  onLevel: (level: number) => void;
}) {
  const qualityLabel =
    level === -1 ? "Tự động" : (levels.find((item) => item.index === level)?.label ?? "Tự động");

  return (
    <div className="relative">
      <ControlButton label="Cài đặt" onClick={open ? onClose : onOpen}>
        <SettingsIcon />
      </ControlButton>

      {open && (
        <>
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={onClose}
            className="fixed inset-0 z-10 cursor-default"
          />

          <div
            className={`player-menu absolute bottom-8 right-0 z-20 max-h-28 overflow-y-auto overscroll-contain rounded-xl bg-[#1c1c1c]/95 py-2 text-sm text-white shadow-2xl ring-1 ring-white/10 backdrop-blur-md sm:bottom-11 sm:max-h-80 ${
              panel === "audio" ? "w-[min(20rem,calc(100vw-2rem))]" : "w-52 sm:w-56"
            }`}
          >
            {panel === "root" && (
              <>
                <MenuToggle label="Tự động chuyển tập" on={autoplayNext} onClick={onToggleAutoplay} />
                <MenuRow onClick={() => onPanel("rate")} value={rate === 1 ? "Chuẩn" : `${rate}x`}>
                  Tốc độ phát
                </MenuRow>
                {levels.length > 0 && (
                  <MenuRow onClick={() => onPanel("quality")} value={qualityLabel}>
                    Chất lượng
                  </MenuRow>
                )}
                {subtitleTracks.length > 0 && (
                  <MenuRow
                    onClick={() => onPanel("subtitle")}
                    value={
                      subtitleIndex >= 0
                        ? (subtitleTracks[subtitleIndex]?.label ?? "Đang bật")
                        : "Tắt"
                    }
                  >
                    Phụ đề
                  </MenuRow>
                )}
                {enableAudioBoost && (
                  <MenuRow
                    onClick={() => onPanel("audio")}
                    value={audio.active ? `${Math.round(audio.boost * 100)}%` : "Chuẩn"}
                  >
                    Âm thanh
                  </MenuRow>
                )}
                <MenuRow onClick={() => onPanel("seek")} value={`${seekStep} giây`}>
                  Bước tua nhanh
                </MenuRow>
              </>
            )}

            {panel === "rate" && (
              <>
                <MenuHeader title="Tốc độ phát" onBack={() => onPanel("root")} />
                {RATES.map((value) => (
                  <MenuOption key={value} active={value === rate} onClick={() => onRate(value)}>
                    {value === 1 ? "Chuẩn" : `${value}x`}
                  </MenuOption>
                ))}
              </>
            )}

            {panel === "audio" &&
              (enableAudioBoost ? (
                <AudioPanel audio={audio} onBack={() => onPanel("root")} />
              ) : (
                <MenuHeader title="Âm thanh (Đã tắt)" onBack={() => onPanel("root")} />
              ))}

            {panel === "subtitle" && (
              <>
                <MenuHeader title="Phụ đề" onBack={() => onPanel("root")} />
                <MenuOption active={subtitleIndex < 0} onClick={() => onSubtitle(-1)}>
                  Tắt
                </MenuOption>
                {subtitleTracks.map((track, index) => (
                  <MenuOption
                    key={track.url}
                    active={index === subtitleIndex}
                    onClick={() => onSubtitle(index)}
                  >
                    {track.label}
                  </MenuOption>
                ))}
              </>
            )}

            {panel === "seek" && (
              <>
                <MenuHeader title="Bước tua nhanh" onBack={() => onPanel("root")} />
                <p className="px-4 pb-2 text-xs text-white/60">
                  Áp dụng cho hai nút tua và phím J / L.
                </p>
                {SEEK_STEPS.map((value) => (
                  <MenuOption
                    key={value}
                    active={value === seekStep}
                    onClick={() => onSeekStep(value)}
                  >
                    {value} giây
                  </MenuOption>
                ))}
              </>
            )}

            {panel === "quality" && (
              <>
                <MenuHeader title="Chất lượng" onBack={() => onPanel("root")} />
                <MenuOption active={level === -1} onClick={() => onLevel(-1)}>
                  Tự động
                </MenuOption>
                {levels.map((item) => (
                  <MenuOption
                    key={item.index}
                    active={item.index === level}
                    onClick={() => onLevel(item.index)}
                  >
                    {item.label}
                  </MenuOption>
                ))}
              </>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/**
 * Bang chinh am thanh: khuech dai va can bang tan so.
 *
 * <p>Cac thanh truot deu la {@code <input type="range">} that chu khong ve tay: ban
 * phim va trinh doc man hinh dung duoc ngay, khong phai tu lam lai tu dau.</p>
 */
function AudioPanel({ audio, onBack }: { audio: AudioChain; onBack: () => void }) {
  return (
    <>
      <MenuHeader title="Âm thanh" onBack={onBack} />

      {!audio.supported ? (
        <p className="px-4 py-3 text-xs text-white/60">
          Luồng phát này nằm khác tên miền và không cho phép xử lý âm thanh, nên tăng
          tiếng và cân bằng tần số không dùng được ở đây.
        </p>
      ) : (
        <div className="px-4 pb-3 pt-1">
          <div className="mb-1 flex items-baseline justify-between">
            <span className="font-medium">Tăng tiếng</span>
            <span className="text-xs tabular-nums text-white/60">
              {Math.round(audio.boost * 100)}%
            </span>
          </div>

          <input
            type="range"
            min={100}
            max={MAX_BOOST * 100}
            step={10}
            value={Math.round(audio.boost * 100)}
            onChange={(event) => audio.setBoost(Number(event.target.value) / 100)}
            aria-label="Mức tăng tiếng"
            className="h-1 w-full cursor-pointer appearance-none rounded-full bg-white/25 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-white"
          />

          <p className="mt-1.5 text-[11px] leading-4 text-white/50">
            Vượt quá 100% là khuếch đại thêm. Đã có bộ chặn đỉnh nên không vỡ tiếng,
            nhưng để to quá thì vẫn hại tai và loa.
          </p>

          <div className="mb-2 mt-4 font-medium">Cân bằng tần số</div>

          {/*
            Thanh doc xep ngang, nhin mot cai la thay duong cong dang dat.

            Thanh duoc xoay 90 do, ma phep xoay chi doi phan nhin thay chu khong doi o
            ma no chiem: de nguyen trong dong thi sau dai an het be ngang bang va dai
            cuoi bi cat mat. Nen dat tuyet doi trong mot o co be rong co dinh, luc do
            chinh o do quyet dinh cho ngoi.
          */}
          <div className="flex items-end justify-between gap-1">
            {EQ_BANDS.map((frequency, index) => (
              <label key={frequency} className="flex flex-col items-center gap-1">
                <span className="text-[10px] tabular-nums text-white/50">
                  {audio.bands[index] > 0 ? `+${audio.bands[index]}` : audio.bands[index]}
                </span>

                <span className="relative block h-24 w-8">
                  <input
                    type="range"
                    min={-EQ_RANGE_DB}
                    max={EQ_RANGE_DB}
                    step={1}
                    value={audio.bands[index] ?? 0}
                    onChange={(event) => audio.setBand(index, Number(event.target.value))}
                    aria-label={`Dải ${frequency < 1000 ? `${frequency}Hz` : `${frequency / 1000}kHz`}`}
                    className="absolute left-1/2 top-1/2 h-1 w-24 -translate-x-1/2 -translate-y-1/2 -rotate-90 cursor-pointer appearance-none rounded-full bg-white/25 [&::-webkit-slider-thumb]:size-3 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-brand"
                  />
                </span>

                <span className="text-[10px] text-white/50">
                  {frequency < 1000 ? frequency : `${frequency / 1000}k`}
                </span>
              </label>
            ))}
          </div>

          <div className="mt-3 flex flex-wrap gap-1.5">
            {AUDIO_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => audio.applyPreset(preset)}
                className="rounded-full bg-white/10 px-2.5 py-1 text-xs transition hover:bg-white/20"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

/** Hang bat/tat trong menu, cong tac kieu iOS - khong mo bang con nhu MenuRow. */
function MenuToggle({ label, on, onClick }: { label: string; on: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-white/10"
    >
      <span className="flex-1">{label}</span>
      <span
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
          on ? "bg-brand" : "bg-white/25"
        }`}
      >
        <span
          className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${
            on ? "left-[18px]" : "left-0.5"
          }`}
        />
      </span>
    </button>
  );
}

function MenuRow({
  onClick,
  value,
  children,
}: {
  onClick: () => void;
  value: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition hover:bg-white/10"
    >
      <span className="flex-1">{children}</span>
      <span className="text-white/60">{value}</span>
      <ChevronRightIcon width={16} height={16} />
    </button>
  );
}

function MenuHeader({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="mb-1 flex w-full items-center gap-2 border-b border-white/15 px-3 pb-2 text-left transition hover:bg-white/10"
    >
      <ChevronLeftIcon width={18} height={18} />
      <span className="font-medium">{title}</span>
    </button>
  );
}

function MenuOption({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center gap-3 px-4 py-2 text-left transition hover:bg-white/10 ${
        active ? "font-medium" : ""
      }`}
    >
      <span className={`size-1.5 rounded-full ${active ? "bg-brand" : "bg-transparent"}`} />
      {children}
    </button>
  );
}

/** 65 giay thanh "1:05", 3725 giay thanh "1:02:05". */
/** Ten giai doan thuyet minh cho nguoi dung doc. */
function dubPhaseLabel(phase?: string): string {
  if (phase === "ocr") return "nhận chữ";
  if (phase === "translate") return "dịch";
  if (phase === "tts") return "tạo giọng";
  return "đang xử lý";
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";

  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  return hours > 0 ? `${hours}:${mm}:${String(secs).padStart(2, "0")}` : `${mm}:${String(secs).padStart(2, "0")}`;
}
