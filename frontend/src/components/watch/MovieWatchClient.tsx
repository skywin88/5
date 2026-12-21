"use client";

import { Crown, Lock, Share2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PlacementSlot } from "@/components/ads/PlacementSlot";
import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { setWatchingActivity, useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { SaveButton } from "@/components/library/SaveButton";
import { RelatedMovies } from "@/components/movie/RelatedMovies";
import { Thumb } from "@/components/movie/Thumb";
import { CreateRoomModal } from "@/components/room/CreateRoomModal";
import {
  CheckIcon,
  ChevronRightIcon,
  MoonIcon,
  NextEpisodeIcon,
  PreviousEpisodeIcon,
  SunIcon,
  ThinWatchTogetherIcon,
} from "@/components/ui/icons";
import { ChapterList } from "@/components/watch/ChapterList";
import {
  CommunityPollWidget,
  MovieRatingWidget,
  ReportErrorModalButton,
} from "@/components/watch/CommunityWidgets";
import {
  DANMAKU_DURATION_MS,
  ModDanmakuBar,
  type DanmakuOverlayItem,
} from "@/components/watch/DanmakuOverlay";
import { MovieComments } from "@/components/watch/MovieComments";
import { PlayerStage } from "@/components/watch/PlayerStage";
import { ShortDramaPlayer } from "@/components/watch/ShortDramaPlayer";
import { useChapterThumbs } from "@/components/watch/useChapterThumbs";
import { useSceneSplit } from "@/components/watch/useSceneSplit";
import { fetchRelatedMovies, subtitleUrl } from "@/lib/api-client";
import { useHydrated } from "@/lib/browser-store";
import { getBestMovieImage, getFallbackMovieImage, ratingLabel, stripHtml } from "@/lib/format";
import {
  toSnapshot,
  useChapters,
  usePlaybackPositions,
  useRecentSearches,
  useRecentTopics,
  useWatchHistory,
} from "@/lib/library";
import {
  episodeSlugOf,
  movieInfoHref,
  neutralServerLabel,
  resolveEpisodePosition,
  watchEpisodeHref,
} from "@/lib/movie-routes";
import { isCleanProviderCode, PROVIDERS } from "@/lib/nav";
import { hasCleanPlayableEpisode, pickPreferredServerIndex, resolvePlayableStream } from "@/lib/stream";
import { PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER, PUBLIC_SHORT_PROVIDER } from "@/lib/provider-alias";
import type { EpisodeServer, MovieDetail, MovieSummary, TmdbCast } from "@/lib/types";

type WatchTabId = "comments" | "chapters" | "rating";

interface MovieWatchClientProps {
  movie: MovieDetail;
  initialEpisodeSlug: string;
  initialServerIndex: number | null;
  initialRelated?: {
    movies: MovieSummary[];
    reason?: string;
  };
  cast?: TmdbCast[];
}

const GUEST_PREVIEW_LIMIT_SEC = 600;
const MAX_PUBLIC_DANMAKU = 40;
const EP_NUMBER_RE = /^(?:tập|tap|ep\.?|episode)\s*(\d+[a-z]?)$/i;
const PUBLIC_DANMAKU_SCOPES = [
  { id: "movie", label: "Chỉ phim đang xem" },
  { id: "all_public", label: "Toàn bộ web xem phim công khai" },
] as const;
const ACTION_BTN_CLS =
  "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-transparent px-2.5 text-xs font-medium text-fg transition-[color,background-color,border-color,transform] duration-150 hover:bg-surface-hover active:scale-[0.98] sm:px-3 sm:text-[13px]";
const ACTION_BTN_DISABLED_CLS =
  "inline-flex h-9 shrink-0 cursor-not-allowed items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-muted opacity-40 sm:px-3 sm:text-[13px]";

function compactEpisodeLabel(name: string | null | undefined, index: number): string {
  const clean = name?.trim();
  if (!clean) return String(index + 1);
  const match = clean.match(EP_NUMBER_RE);
  return match ? match[1] : clean;
}

function resolveEpisodeSlugOnServer(
  server: EpisodeServer,
  currentEpSlug: string,
  currentEpIndex: number,
): string {
  const matchedIdx = server.episodes.findIndex((ep, idx) => episodeSlugOf(ep, idx) === currentEpSlug);
  if (matchedIdx >= 0) return episodeSlugOf(server.episodes[matchedIdx], matchedIdx);
  const clamped = Math.min(Math.max(0, currentEpIndex), server.episodes.length - 1);
  return episodeSlugOf(server.episodes[clamped], clamped);
}

function actorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[parts.length - 1][0] ?? ""}`.toUpperCase();
}

/**
 * Trang xem phim chuyen biet (/xem-phim/[slug]/[episodeSlug]):
 * mo thang khung phat 16:9 ngay dau trang, thanh thao tac 1 hang gon gang,
 * bo cuc 2 cot can doi (tom tat + tab binh luan/chuong/danh gia ben trai,
 * chon server + luoi so tap + dien vien ben phai) va hang phim de xuat ben duoi.
 */
export function MovieWatchClient({
  movie,
  initialEpisodeSlug,
  initialServerIndex,
  initialRelated,
  cast,
}: MovieWatchClientProps) {
  const router = useRouter();
  const hydrated = useHydrated();
  const { loaded: viewerLoaded, mode: viewerMode, vipActive, communityRole } = useViewerSession();
  const { site, serverNodes, movieOverrides } = useSiteRuntime();
  const isGuest = viewerLoaded && viewerMode !== "user";
  const isMod = viewerMode === "user" && communityRole?.toLowerCase() === "mod";

  const movieOverride = movieOverrides[`${movie.provider}:${movie.slug}`];
  const displayMovieName = movieOverride?.customTitle?.trim() || movie.name;
  const noticeText = movieOverride?.notice || site.playerNoticeText;

  const servers = useMemo(() => movie.servers.filter((s) => s.episodes.length > 0), [movie.servers]);
  const preferredServer = useMemo(
    () => pickPreferredServerIndex(servers, movie.provider),
    [servers, movie.provider],
  );
  const resolvedPos = useMemo(
    () => resolveEpisodePosition(servers, initialEpisodeSlug, initialServerIndex, preferredServer),
    [servers, initialEpisodeSlug, initialServerIndex, preferredServer],
  );
  const isShortDrama =
    movie.provider === PUBLIC_SHORT_PROVIDER || movie.type === "phim-ngan";
  const movieKey = `${movie.provider}:${movie.slug}`;
  const routeKey = `${movieKey}:${initialEpisodeSlug}:${initialServerIndex ?? ""}`;
  const [shortPosOverride, setShortPosOverride] = useState<{
    movieKey: string;
    routeKey: string;
    serverIndex: number;
    episodeIndex: number;
  } | null>(null);
  const { serverIndex, episodeIndex } = useMemo(() => {
    if (
      isShortDrama &&
      shortPosOverride &&
      shortPosOverride.movieKey === movieKey &&
      shortPosOverride.routeKey === routeKey
    ) {
      const srv = servers[shortPosOverride.serverIndex];
      if (
        srv &&
        shortPosOverride.episodeIndex >= 0 &&
        shortPosOverride.episodeIndex < srv.episodes.length
      ) {
        return {
          serverIndex: shortPosOverride.serverIndex,
          episodeIndex: shortPosOverride.episodeIndex,
        };
      }
    }
    return resolvedPos;
  }, [isShortDrama, movieKey, resolvedPos, routeKey, servers, shortPosOverride]);

  const currentServer = servers[serverIndex];
  const currentEpisode = currentServer?.episodes[episodeIndex];
  const currentEpisodeSlug = episodeSlugOf(currentEpisode, episodeIndex);

  const playable = useMemo(
    () => resolvePlayableStream(currentEpisode, movie.provider),
    [currentEpisode, movie.provider],
  );
  const activeM3u8 = playable.sourceKind === "hls" ? playable.streamUrl : null;
  const activeDirect = playable.sourceKind === "file" ? playable.streamUrl : null;
  const shortStreamSrc = activeM3u8 ?? activeDirect;
  const shortEpVipLocked = isShortDrama && currentEpisode?.vipLocked === true;
  const shortUnlockedCount = useMemo(
    () => (isShortDrama ? (currentServer?.episodes ?? []).filter((ep) => ep.vipLocked !== true).length : 0),
    [currentServer, isShortDrama],
  );
  const shortFirstUnlockedIndex = useMemo(
    () => (isShortDrama ? (currentServer?.episodes ?? []).findIndex((ep) => ep.vipLocked !== true) : -1),
    [currentServer, isShortDrama],
  );
  const hasPlayableShortEpisode =
    Boolean(shortStreamSrc) ||
    Boolean(
      isShortDrama &&
        currentServer?.episodes.some((ep) => Boolean(resolvePlayableStream(ep, movie.provider).streamUrl)),
    );
  const useShortDramaPlayer = isShortDrama && (hasPlayableShortEpisode || shortEpVipLocked);
  const applyGuestPreviewLimit = isGuest && !isShortDrama;
  const episodeSubtitles = useMemo(
    () => (currentEpisode?.subtitles ?? []).map((track) => ({ ...track, url: subtitleUrl(track.url) })),
    [currentEpisode],
  );

  const switchServerTargets = useMemo(() => {
    const safeSlug = movie.slug?.trim();
    if (!safeSlug) return [];
    return servers
      .map((srv, idx) => {
        if (idx === serverIndex || !hasCleanPlayableEpisode(srv, movie.provider)) return null;
        const pos = resolveEpisodePosition([srv], currentEpisodeSlug, 0, 0, episodeIndex);
        const ep = srv.episodes[pos.episodeIndex];
        return {
          label: `Đổi sang ${neutralServerLabel(srv.serverName, idx)}`,
          href: watchEpisodeHref({
            slug: safeSlug,
            episodeSlug: episodeSlugOf(ep, pos.episodeIndex),
            provider: movie.provider,
            serverIndex: idx,
          }),
        };
      })
      .filter((item): item is { label: string; href: string } => item !== null);
  }, [currentEpisodeSlug, episodeIndex, movie.provider, movie.slug, serverIndex, servers]);

  const [switchingProvider, setSwitchingProvider] = useState<string | null>(null);
  const handleSwitchProvider = useCallback(
    async (targetCode: string) => {
      const cleanCode = targetCode.trim().toLowerCase();
      if (!cleanCode || switchingProvider) return;
      const searchHref =
        cleanCode === PUBLIC_DEFAULT_PROVIDER
          ? `/tim-kiem?keyword=${encodeURIComponent(movie.name)}`
          : `/tim-kiem?keyword=${encodeURIComponent(movie.name)}&${PROVIDER_PARAM}=${encodeURIComponent(cleanCode)}`;
      const safeSlug = movie.slug?.trim();
      if (!safeSlug) {
        router.push(searchHref);
        return;
      }

      setSwitchingProvider(cleanCode);
      try {
        const res = await fetch(
          `/api/movies/${encodeURIComponent(safeSlug)}?${PROVIDER_PARAM}=${encodeURIComponent(cleanCode)}`,
          { cache: "no-store", signal: AbortSignal.timeout(4500) },
        );
        if (res.ok) {
          const payload = (await res.json().catch(() => null)) as { data?: { movie?: MovieDetail } } | null;
          const targetMovie = payload?.data?.movie;
          const targetServers = (targetMovie?.servers ?? []).filter((s) => s.episodes.length > 0);
          if (targetMovie && targetServers.some((s) => hasCleanPlayableEpisode(s, cleanCode))) {
            const prefIdx = pickPreferredServerIndex(targetServers, cleanCode);
            const pos = resolveEpisodePosition(
              targetServers,
              currentEpisodeSlug,
              null,
              prefIdx,
              episodeIndex,
            );
            const targetEp = targetServers[pos.serverIndex]?.episodes[pos.episodeIndex];
            router.push(
              watchEpisodeHref({
                slug: targetMovie.slug || safeSlug,
                episodeSlug: episodeSlugOf(targetEp, pos.episodeIndex),
                provider: cleanCode,
                serverIndex: pos.serverIndex,
              }),
            );
            return;
          }
        }
      } catch {
        // Fallback ve tim kiem tren server dich khi probe khong khop slug hoac timeout.
      } finally {
        setSwitchingProvider(null);
      }
      router.push(searchHref);
    },
    [currentEpisodeSlug, episodeIndex, movie.name, movie.slug, router, switchingProvider],
  );

  const [theater, setTheater] = useState(false);
  const [lightsOut, setLightsOut] = useState(false);
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [activeWatchTab, setActiveWatchTab] = useState<WatchTabId>("comments");
  const [copiedShare, setCopiedShare] = useState(false);
  const shareTimerRef = useRef<number | null>(null);
  const [duration, setDuration] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{ at: number; id: number } | null>(null);
  const [danmakuItems, setDanmakuItems] = useState<DanmakuOverlayItem[]>([]);
  const [danmakuEnabled, setDanmakuEnabled] = useState(true);
  const danmakuTimersRef = useRef<Set<number>>(new Set());
  const danmakuLaneCounterRef = useRef(0);

  useEffect(() => {
    const timers = danmakuTimersRef.current;
    return () => {
      for (const timer of timers) {
        window.clearTimeout(timer);
      }
      timers.clear();
      if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  // Dang ky kenh SSE Danmaku cho trang xem phim cong khai (doc lap voi WatchRoom).
  useEffect(() => {
    const slug = movie.slug?.trim();
    if (!slug) return;
    const provider = (movie.provider || PUBLIC_DEFAULT_PROVIDER).trim().toLowerCase();
    const url = `/api/community/danmaku/events?${PROVIDER_PARAM}=${encodeURIComponent(
      provider,
    )}&slug=${encodeURIComponent(slug)}`;
    const source = new EventSource(url);

    const onSnapshot = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as { danmakuEnabled?: boolean; enabled?: boolean };
        const nextEnabled =
          typeof data.danmakuEnabled === "boolean"
            ? data.danmakuEnabled
            : typeof data.enabled === "boolean"
              ? data.enabled
              : undefined;
        if (typeof nextEnabled === "boolean") {
          setDanmakuEnabled(nextEnabled);
          if (!nextEnabled) setDanmakuItems([]);
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onDanmakuConfig = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as { danmakuEnabled?: boolean; enabled?: boolean };
        const nextEnabled =
          typeof data.danmakuEnabled === "boolean"
            ? data.danmakuEnabled
            : typeof data.enabled === "boolean"
              ? data.enabled
              : undefined;
        if (typeof nextEnabled === "boolean") {
          setDanmakuEnabled(nextEnabled);
          if (!nextEnabled) setDanmakuItems([]);
        }
      } catch {
        // Bo qua goi tin loi dinh dang.
      }
    };

    const onDanmaku = (evt: MessageEvent<string>) => {
      try {
        const data = JSON.parse(evt.data) as {
          id?: string;
          text?: string;
          color?: string | null;
          senderName?: string | null;
          senderBadge?: string | null;
          createdAtMs?: number;
        };
        const text = typeof data?.text === "string" ? data.text.trim() : "";
        if (!text) return;
        const nextId =
          typeof data.id === "string" && data.id.trim()
            ? data.id.trim()
            : `pub-dm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const nextItem: DanmakuOverlayItem = {
          id: nextId,
          text,
          color: data.color ?? null,
          senderName: data.senderName ?? null,
          senderBadge: data.senderBadge ?? null,
          createdAtMs:
            typeof data.createdAtMs === "number" && Number.isFinite(data.createdAtMs)
              ? data.createdAtMs
              : Date.now(),
          lane: danmakuLaneCounterRef.current++,
        };
        setDanmakuItems((prev) => {
          if (prev.some((item) => item.id === nextItem.id)) return prev;
          return [...prev, nextItem].slice(-MAX_PUBLIC_DANMAKU);
        });
        const timer = window.setTimeout(() => {
          danmakuTimersRef.current.delete(timer);
          setDanmakuItems((prev) => prev.filter((item) => item.id !== nextItem.id));
        }, DANMAKU_DURATION_MS + 600);
        danmakuTimersRef.current.add(timer);
      } catch {
        // Bo qua goi tin Danmaku loi dinh dang.
      }
    };

    source.addEventListener("snapshot", onSnapshot as EventListener);
    source.addEventListener("danmaku_config", onDanmakuConfig as EventListener);
    source.addEventListener("danmaku", onDanmaku as EventListener);
    return () => {
      source.removeEventListener("snapshot", onSnapshot as EventListener);
      source.removeEventListener("danmaku_config", onDanmakuConfig as EventListener);
      source.removeEventListener("danmaku", onDanmaku as EventListener);
      source.close();
    };
  }, [movie.provider, movie.slug]);

  const toggleTheater = useCallback(() => setTheater((prev) => !prev), []);
  const toggleLightsOut = useCallback(() => setLightsOut((prev) => !prev), []);
  const openCreateRoom = useCallback(() => setCreateRoomOpen(true), []);
  const closeCreateRoom = useCallback(() => setCreateRoomOpen(false), []);
  const handleRoomCreated = useCallback(
    (roomId: string) => {
      setCreateRoomOpen(false);
      router.push(`/xem-chung/${roomId}`);
    },
    [router],
  );

  useEffect(() => {
    if (!lightsOut) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightsOut(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [lightsOut]);

  const { record } = useWatchHistory();
  const { topics } = useRecentTopics();
  const { searches } = useRecentSearches();
  const { positionOf, remember } = usePlaybackPositions();
  const hasInitialRelated = Boolean(initialRelated && initialRelated.movies.length > 0);
  const [fallbackRelated, setFallbackRelated] = useState<{
    movies: MovieSummary[];
    reason?: string;
  } | null>(null);

  const topicsRef = useRef(topics);
  const searchesRef = useRef(searches);
  useEffect(() => {
    topicsRef.current = topics;
    searchesRef.current = searches;
  }, [topics, searches]);

  useEffect(() => {
    if (hasInitialRelated || !hydrated) return;
    const controller = new AbortController();
    const keywords = [
      ...searchesRef.current.slice(0, 2).map((s) => s.keyword),
      ...topicsRef.current.slice(0, 2).map((t) => t.topic),
      ...movie.categories.slice(0, 2).map((c) => c.name),
    ];
    fetchRelatedMovies(movie.slug, movie.provider, keywords, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted && Array.isArray(res?.movies) && res.movies.length > 0) {
          setFallbackRelated(res);
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [hasInitialRelated, hydrated, movie.slug, movie.provider, movie.categories]);

  useEffect(() => {
    setWatchingActivity({
      title: displayMovieName,
      episode: currentEpisode?.name ?? `Tập ${episodeIndex + 1}`,
      kind: "movie",
      slug: movie.slug,
      provider: movie.provider,
    });
    return () => setWatchingActivity(null);
  }, [displayMovieName, currentEpisode?.name, episodeIndex, movie.slug, movie.provider]);
  const { chaptersOf, addChapter, setChapters, renameChapter, removeChapter, clearChapters } = useChapters();

  const positionKey = `${movie.provider}:${movie.slug}:${serverIndex}:${episodeIndex}`;
  const chapters = chaptersOf(positionKey);

  const positionRef = useRef(0);
  const durationRef = useRef(0);
  const lastSavedRef = useRef(0);
  const maxSeenPosRef = useRef(0);
  const [prefetchedNextUrl, setPrefetchedNextUrl] = useState<string | null>(null);
  const prefetchedManifestsRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    positionRef.current = 0;
    durationRef.current = 0;
    lastSavedRef.current = 0;
    maxSeenPosRef.current = 0;
  }, [positionKey]);

  const episodeCount = currentServer?.episodes.length ?? 0;
  const episodeLabel = episodeCount > 1 ? `Tập ${episodeIndex + 1}/${episodeCount}` : null;
  const activeEpisodeBadge = currentEpisode
    ? episodeCount > 1
      ? `Đang phát: ${currentEpisode.name ?? `Tập ${episodeIndex + 1}`} (${episodeIndex + 1}/${episodeCount})`
      : (currentEpisode.name ?? null)
    : null;

  const episodeHrefAt = useCallback(
    (idx: number) => {
      const ep = currentServer?.episodes[idx];
      if (!ep) return null;
      return watchEpisodeHref({
        slug: movie.slug,
        episodeSlug: episodeSlugOf(ep, idx),
        provider: movie.provider,
        serverIndex,
      });
    },
    [currentServer, movie.slug, movie.provider, serverIndex],
  );

  const prevHref = episodeCount > 1 && episodeIndex > 0 ? episodeHrefAt(episodeIndex - 1) : null;
  const nextHref = episodeCount > 0 && episodeIndex < episodeCount - 1 ? episodeHrefAt(episodeIndex + 1) : null;
  const nextEpisode =
    episodeCount > 0 && episodeIndex < episodeCount - 1
      ? currentServer?.episodes[episodeIndex + 1]
      : undefined;
  const nextPlayable = useMemo(
    () => (nextEpisode ? resolvePlayableStream(nextEpisode, movie.provider) : null),
    [nextEpisode, movie.provider],
  );
  const nextM3u8 = nextPlayable?.sourceKind === "hls" ? nextPlayable.streamUrl : null;
  const nextEpisodeName =
    nextHref && nextEpisode ? (nextEpisode.name ?? `Tập ${episodeIndex + 2}`) : null;

  const getCurrentTime = useCallback(() => positionRef.current, []);
  const onProgress = useCallback(
    (seconds: number, total: number) => {
      if (shortEpVipLocked) return;
      const clampedSeconds = applyGuestPreviewLimit
        ? Math.min(seconds, GUEST_PREVIEW_LIMIT_SEC - 1)
        : seconds;
      positionRef.current = clampedSeconds;
      durationRef.current = total;
      setDuration(total);
      if (clampedSeconds >= 10) {
        maxSeenPosRef.current = Math.max(maxSeenPosRef.current, clampedSeconds);
      }
      if (
        nextM3u8 &&
        total > 0 &&
        (total - clampedSeconds <= 25 || clampedSeconds >= total * 0.8)
      ) {
        setPrefetchedNextUrl((prev) => (prev === nextM3u8 ? prev : nextM3u8));
      }
      if (clampedSeconds < 10 && maxSeenPosRef.current < 10 && positionOf(positionKey) >= 10) {
        return;
      }
      if (Math.abs(clampedSeconds - lastSavedRef.current) < 5) return;
      lastSavedRef.current = clampedSeconds;
      remember(positionKey, clampedSeconds, total);
      if (total > 0 && currentEpisode) {
        record(movie, {
          serverIndex,
          episodeIndex,
          episodeSlug: currentEpisodeSlug,
          serverName: currentServer?.serverName ?? null,
          episodeName: currentEpisode.name,
          positionSec: clampedSeconds,
          durationSec: total,
        });
      }
    },
    [
      applyGuestPreviewLimit,
      currentEpisode,
      currentEpisodeSlug,
      currentServer,
      episodeIndex,
      movie,
      nextM3u8,
      positionKey,
      positionOf,
      record,
      remember,
      serverIndex,
      shortEpVipLocked,
    ],
  );

  const flushProgress = useCallback(
    (overrideSeconds?: number, overrideDuration?: number) => {
      if (shortEpVipLocked) return;
      const cur = typeof overrideSeconds === "number" ? overrideSeconds : positionRef.current;
      const total = typeof overrideDuration === "number" ? overrideDuration : durationRef.current;
      const clampedCur = applyGuestPreviewLimit ? Math.min(cur, GUEST_PREVIEW_LIMIT_SEC - 1) : cur;
      if (clampedCur < 10 && maxSeenPosRef.current < 10 && positionOf(positionKey) >= 10) {
        return;
      }
      if (clampedCur <= 0 || Math.abs(clampedCur - lastSavedRef.current) < 0.5) return;
      lastSavedRef.current = clampedCur;
      remember(positionKey, clampedCur, total);
      if (total > 0 && currentEpisode) {
        record(movie, {
          serverIndex,
          episodeIndex,
          episodeSlug: currentEpisodeSlug,
          serverName: currentServer?.serverName ?? null,
          episodeName: currentEpisode.name,
          positionSec: clampedCur,
          durationSec: total,
        });
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("rapphim:library-flush"));
      }
    },
    [
      applyGuestPreviewLimit,
      currentEpisode,
      currentEpisodeSlug,
      currentServer,
      episodeIndex,
      movie,
      positionKey,
      positionOf,
      record,
      remember,
      serverIndex,
      shortEpVipLocked,
    ],
  );

  const flushProgressRef = useRef(flushProgress);
  useEffect(() => {
    flushProgressRef.current = flushProgress;
  }, [flushProgress]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushProgressRef.current();
    };
    const onPageHide = () => flushProgressRef.current();
    const onPauseOrSeek = () => flushProgressRef.current();
    document.addEventListener("visibilitychange", onVisibility);
    document.addEventListener("pause", onPauseOrSeek, true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      flushProgressRef.current();
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pause", onPauseOrSeek, true);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);

  useEffect(() => {
    if (!prefetchedNextUrl || prefetchedNextUrl !== nextM3u8) return;
    if (nextHref) {
      router.prefetch(nextHref);
    }
    if (prefetchedManifestsRef.current.has(prefetchedNextUrl)) return;
    prefetchedManifestsRef.current.add(prefetchedNextUrl);
    const controller = new AbortController();
    fetch(prefetchedNextUrl, { signal: controller.signal }).catch(() => undefined);
    return () => controller.abort();
  }, [prefetchedNextUrl, nextM3u8, nextHref, router]);

  const onSeekChapter = useCallback((at: number) => setSeekRequest({ at, id: Date.now() }), []);
  const onAddChapter = useCallback((at: number, title: string) => addChapter(positionKey, at, title), [addChapter, positionKey]);
  const onRenameChapter = useCallback((at: number, title: string) => renameChapter(positionKey, at, title), [renameChapter, positionKey]);
  const onRemoveChapter = useCallback((at: number) => removeChapter(positionKey, at), [removeChapter, positionKey]);
  const onClearChapters = useCallback(() => clearChapters(positionKey), [clearChapters, positionKey]);
  const onDetected = useCallback(
    (cuts: number[]) => setChapters(positionKey, cuts.map((at, idx) => ({ at, title: `Cảnh ${idx + 1}` }))),
    [setChapters, positionKey],
  );

  // Bo qua tach canh va tao anh chuong cho phim ngan de toi uu hieu nang.
  const chapterM3u8 = isShortDrama ? null : activeM3u8;
  const split = useSceneSplit(chapterM3u8, onDetected);
  const chapterTimes = useMemo(
    () => (chapterM3u8 ? chapters.map((chapter) => chapter.at) : []),
    [chapterM3u8, chapters],
  );
  const thumbs = useChapterThumbs(chapterM3u8, chapterTimes);

  const switchToEpisodeIndex = useCallback(
    (targetIdx: number) => {
      if (targetIdx < 0 || targetIdx >= episodeCount) return;
      const targetHref = episodeHrefAt(targetIdx);
      if (!targetHref) return;
      if (useShortDramaPlayer) {
        if (targetIdx === episodeIndex) return;
        flushProgressRef.current();
        setShortPosOverride({
          movieKey,
          routeKey,
          serverIndex,
          episodeIndex: targetIdx,
        });
        if (typeof window !== "undefined") {
          try {
            window.history.replaceState(window.history.state, "", targetHref);
          } catch {
            // Bo qua neu trinh duyet chan cap nhat URL History.
          }
        }
        return;
      }
      router.push(targetHref);
    },
    [
      episodeCount,
      episodeHrefAt,
      episodeIndex,
      movieKey,
      routeKey,
      router,
      serverIndex,
      useShortDramaPlayer,
    ],
  );

  const goPrevious = useCallback(() => {
    if (episodeCount > 1 && episodeIndex > 0) {
      switchToEpisodeIndex(episodeIndex - 1);
    }
  }, [episodeCount, episodeIndex, switchToEpisodeIndex]);
  const goNext = useCallback(() => {
    if (episodeCount > 0 && episodeIndex < episodeCount - 1) {
      switchToEpisodeIndex(episodeIndex + 1);
    }
  }, [episodeCount, episodeIndex, switchToEpisodeIndex]);
  const handleSelectEpisode = useCallback(
    (idx: number) => {
      switchToEpisodeIndex(idx);
    },
    [switchToEpisodeIndex],
  );

  useEffect(() => {
    if (!hydrated || !currentEpisode) return;
    record(movie, {
      serverIndex,
      episodeIndex,
      episodeSlug: currentEpisodeSlug,
      serverName: currentServer?.serverName ?? null,
      episodeName: currentEpisode.name,
    });
  }, [hydrated, movie, record, serverIndex, episodeIndex, currentEpisodeSlug, currentServer, currentEpisode]);

  const recordedViewKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const viewKey = `${movie.provider}:${movie.slug}:${episodeIndex}`;
    if (recordedViewKeyRef.current === viewKey) return;
    recordedViewKeyRef.current = viewKey;

    fetch(`/api/movies/${encodeURIComponent(movie.slug)}/view`, {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        provider: movie.provider,
        movie: {
          id: movie.id,
          ...toSnapshot(movie),
          categories: movie.categories,
          countries: movie.countries,
          imdb: movie.imdb,
          modifiedAt: movie.modifiedAt,
        },
      }),
    }).catch(() => undefined);
  }, [movie, episodeIndex]);

  const infoHref = useMemo(() => movieInfoHref(movie.slug, movie.provider), [movie.slug, movie.provider]);
  const handleShare = useCallback(() => {
    if (typeof window === "undefined" || !navigator.clipboard) return;
    const shareUrl = `${window.location.origin}${watchEpisodeHref({
      slug: movie.slug,
      episodeSlug: currentEpisodeSlug,
      provider: movie.provider,
      serverIndex,
    })}`;
    void navigator.clipboard
      .writeText(shareUrl)
      .then(() => {
        setCopiedShare(true);
        if (shareTimerRef.current) window.clearTimeout(shareTimerRef.current);
        shareTimerRef.current = window.setTimeout(() => setCopiedShare(false), 2000);
      })
      .catch(() => undefined);
  }, [movie.slug, movie.provider, currentEpisodeSlug, serverIndex]);

  const activeServerNodes = useMemo(() => {
    const shortLabelMap = new Map<string, string>(PROVIDERS.map((item) => [item.code, item.shortLabel]));
    if (serverNodes.length === 0) {
      return PROVIDERS.map((item) => ({ code: item.code as string, label: item.shortLabel }));
    }
    const filtered = serverNodes
      .filter((node) => node.enabled !== false && isCleanProviderCode(node.code))
      .slice()
      .sort((a, b) => b.priority - a.priority || a.code.localeCompare(b.code))
      .map((node, index) => {
        const code = node.code.trim().toLowerCase();
        const raw = node.label?.trim() || shortLabelMap.get(code) || code;
        const clean = neutralServerLabel(raw, index);
        const mapped = shortLabelMap.get(code);
        const label =
          mapped && clean.startsWith("Bản phát #") && !raw.toLowerCase().includes("bản phát")
            ? mapped
            : clean;
        return { code, label };
      });
    return filtered.length > 0
      ? filtered
      : PROVIDERS.map((item) => ({ code: item.code as string, label: item.shortLabel }));
  }, [serverNodes]);

  const castItems = useMemo(() => {
    if (cast && cast.length > 0) {
      return cast.slice(0, 8).map((member, idx) => ({
        key: `${member.id ?? member.name}-${idx}`,
        id: member.id ?? null,
        name: member.name ?? "Diễn viên",
        character: member.character ?? null,
        profileUrl: member.profileUrl ?? null,
      }));
    }
    return movie.actors
      .map((name) => name.trim())
      .filter(Boolean)
      .slice(0, 8)
      .map((name, idx) => ({
        key: `actor-${name}-${idx}`,
        id: null as number | null,
        name,
        character: null as string | null,
        profileUrl: null as string | null,
      }));
  }, [cast, movie.actors]);

  const portraitSrc = useMemo(
    () => movieOverride?.customPoster?.trim() || getBestMovieImage(movie, "portrait"),
    [movieOverride?.customPoster, movie],
  );
  const portraitFallback = useMemo(() => getFallbackMovieImage(movie, "portrait"), [movie]);
  const plainSummary = useMemo(() => stripHtml(movie.content), [movie.content]);
  const summaryMetaPills = useMemo(
    () =>
      Array.from(
        new Set(
          [
            movie.quality,
            movie.time,
            episodeCount > 1 ? `${episodeCount} tập` : movie.episodeCurrent,
            movie.year ? String(movie.year) : null,
            ratingLabel("TMDB", movie.tmdb),
            ratingLabel("IMDb", movie.imdb),
          ].filter((v): v is string => Boolean(v)),
        ),
      ),
    [movie.quality, movie.time, movie.episodeCurrent, movie.year, movie.tmdb, movie.imdb, episodeCount],
  );
  const audioBadge = currentServer ? neutralServerLabel(currentServer.serverName, serverIndex) : movie.lang;
  const activeRelated = hasInitialRelated ? initialRelated : fallbackRelated;

  const rawStartAt = positionOf(positionKey);
  const effectiveStartAt = applyGuestPreviewLimit
    ? Math.min(rawStartAt, GUEST_PREVIEW_LIMIT_SEC - 1)
    : rawStartAt;
  const vipLoginNextPath = useMemo(
    () =>
      watchEpisodeHref({
        slug: movie.slug,
        episodeSlug: currentEpisodeSlug,
        provider: movie.provider,
        serverIndex,
      }),
    [currentEpisodeSlug, movie.provider, movie.slug, serverIndex],
  );
  const vipUpgradeHref = isGuest
    ? `/login?next=${encodeURIComponent(vipLoginNextPath)}`
    : "/ho-so?tab=vip";

  if (useShortDramaPlayer && (shortStreamSrc || shortEpVipLocked)) {
    const shortPoster =
      movieOverride?.customPoster?.trim() ||
      movie.posterUrl ||
      movie.thumbUrl ||
      null;
    return (
      <>
        {prefetchedNextUrl && prefetchedNextUrl === nextM3u8 && (
          <link rel="prefetch" href={prefetchedNextUrl} />
        )}
        <ShortDramaPlayer
          movie={movie}
          displayTitle={displayMovieName}
          episodes={currentServer?.episodes ?? []}
          episodeIndex={episodeIndex}
          src={shortEpVipLocked ? null : shortStreamSrc}
          sourceKind={playable.sourceKind}
          poster={shortPoster}
          backHref={infoHref}
          startAt={effectiveStartAt}
          onProgress={onProgress}
          onFlushProgress={flushProgress}
          onSelectEpisode={handleSelectEpisode}
          onPrevious={prevHref ? goPrevious : undefined}
          onNext={nextHref ? goNext : undefined}
        />
      </>
    );
  }

  return (
    <div className="min-w-0 overflow-x-clip pb-10">
      {prefetchedNextUrl && prefetchedNextUrl === nextM3u8 && (
        <link rel="prefetch" href={prefetchedNextUrl} />
      )}
      {lightsOut && (
        <button
          type="button"
          aria-label="Bật đèn lại"
          onClick={toggleLightsOut}
          className="fixed inset-0 z-30 cursor-default bg-black/92 transition-opacity"
        />
      )}

      <div className={`mx-auto px-4 pt-0 sm:px-6 md:pt-5 lg:px-10 ${theater ? "max-w-[1600px]" : "max-w-[1440px]"}`}>
        {/* Khung Player trung tam: chi sticky tren mobile cho phim ngang, phim ngan doc khong ghim de cuon danh sach tap muot */}
        <div
          className={`${
            isShortDrama ? "relative md:static" : "sticky top-0 md:static"
          } -mx-4 bg-canvas sm:mx-0 sm:bg-transparent [&_.aspect-video]:rounded-none sm:[&_.aspect-video]:rounded-xl ${
            lightsOut ? "z-50 md:relative md:z-40" : "z-30"
          } ${
            theater ? "md:shadow-[0_0_0_100vmax_#000] md:[clip-path:inset(0_-100vmax)]" : ""
          } [&:has(.player-fs-active)]:!static [&:has(.player-fs-active)]:!z-[120] [&:has(.player-fs-active)]:![clip-path:none]`}
        >
          <div className="relative">
            {shortEpVipLocked ? (
              <div className="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-black p-6 text-center sm:rounded-xl">
                {(movie.thumbUrl || movie.posterUrl) && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={movie.thumbUrl ?? movie.posterUrl ?? undefined}
                    alt={displayMovieName}
                    className="pointer-events-none absolute inset-0 h-full w-full scale-105 object-cover opacity-25 blur-lg"
                  />
                )}
                <div className="relative z-10 w-full max-w-md space-y-4 rounded-2xl border border-amber-400/35 bg-[#12141f]/90 p-6 shadow-2xl backdrop-blur-md">
                  <div className="mx-auto inline-flex items-center gap-1.5 rounded-full border border-amber-400/40 bg-amber-500/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-amber-300">
                    <Crown className="size-3.5" />
                    <span>{vipActive ? "Giới hạn truy cập" : "Đặc quyền VIP"}</span>
                  </div>
                  <div className="mx-auto grid size-12 place-items-center rounded-full border border-amber-400/40 bg-amber-500/15 text-amber-300">
                    <Lock className="size-6" />
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-base font-bold text-white sm:text-lg">
                      {vipActive
                        ? "Tập phim này hiện đang bị khoá theo chính sách quản trị"
                        : shortUnlockedCount > 0
                          ? `Nội dung VIP — Nâng cấp VIP để xem tiếp từ Tập ${shortUnlockedCount + 1}`
                          : "Nội dung VIP — Nâng cấp VIP để mở khoá bộ phim"}
                    </h2>
                    <p className="text-xs leading-relaxed text-white/75 sm:text-sm">
                      {vipActive
                        ? "Tài khoản VIP của bạn đang bị giới hạn ở tập này theo cấu hình riêng của quản trị viên."
                        : shortUnlockedCount > 0
                          ? isGuest
                            ? `${shortUnlockedCount === 1 ? "Tập 1 miễn phí" : `Miễn phí ${shortUnlockedCount} tập đầu`} cho mọi người xem. Đăng nhập và nâng cấp VIP để mở khóa trọn bộ.`
                            : `${shortUnlockedCount === 1 ? "Tập 1 miễn phí" : `Miễn phí ${shortUnlockedCount} tập đầu`} cho mọi người xem. Nâng cấp tài khoản VIP để xem tiếp các tập còn lại.`
                          : isGuest
                            ? "Bộ phim này hiện yêu cầu VIP để xem. Đăng nhập và nâng cấp VIP để mở khóa trọn bộ."
                            : "Bộ phim này hiện yêu cầu VIP để xem. Nâng cấp tài khoản VIP để mở khóa trọn bộ."}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {!vipActive && (
                      <Link
                        href={vipUpgradeHref}
                        className="inline-flex h-10 items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-400 to-orange-500 px-5 text-xs font-bold text-[#14161b] shadow-lg shadow-amber-500/25 transition hover:brightness-110"
                      >
                        <Crown className="size-4" />
                        <span>Nâng cấp VIP</span>
                      </Link>
                    )}
                    {shortFirstUnlockedIndex >= 0 && (
                      <button
                        type="button"
                        onClick={() => switchToEpisodeIndex(shortFirstUnlockedIndex)}
                        className="inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition hover:bg-white/20"
                      >
                        <span>{`Quay lại Tập ${shortFirstUnlockedIndex + 1}`}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <PlayerStage
                movie={movie}
                episodeName={currentEpisode?.name ?? null}
                m3u8={activeM3u8}
                rawM3u8={null}
                direct={activeDirect}
                subtitles={episodeSubtitles}
                verticalShort={isShortDrama}
                startAt={effectiveStartAt}
                poster={movie.thumbUrl ?? movie.posterUrl}
                onProgress={onProgress}
                theater={theater}
                onToggleTheater={toggleTheater}
                onNext={nextHref ? goNext : undefined}
                onPrevious={prevHref ? goPrevious : undefined}
                episodeLabel={episodeLabel}
                nextEpisodeName={nextEpisodeName}
                chapters={chapters}
                seekRequest={seekRequest}
                switchServerTargets={switchServerTargets}
                onSwitchProvider={handleSwitchProvider}
                danmakuItems={danmakuEnabled ? danmakuItems : undefined}
                danmakuEnabled={danmakuEnabled}
              />
            )}
          </div>
        </div>

        <div className={`${theater ? "mx-auto max-w-[1440px]" : ""} ${lightsOut ? "relative z-40" : ""}`}>
          {isMod && danmakuEnabled && (
            <ModDanmakuBar
              className="mt-3"
              title="Danmaku công khai (Mod)"
              subtitle="Không ảnh hưởng tới các phòng Xem chung"
              scopes={PUBLIC_DANMAKU_SCOPES}
              defaultScope="movie"
              onSend={async ({ text, color, scope }) => {
                const res = await fetch("/api/community/danmaku", {
                  method: "POST",
                  cache: "no-store",
                  headers: { "content-type": "application/json" },
                  body: JSON.stringify({
                    provider: movie.provider,
                    slug: movie.slug,
                    scope,
                    text,
                    color,
                  }),
                });
                const json = (await res.json().catch(() => null)) as {
                  success?: boolean;
                  message?: string;
                } | null;
                if (!res.ok || json?.success === false) {
                  throw new Error(json?.message || "Không gửi được Danmaku công khai.");
                }
              }}
            />
          )}

          {noticeText && (
            <div className="mt-3 flex items-center gap-2.5 rounded-xl border border-brand/25 bg-brand/10 px-3.5 py-2 text-xs font-medium text-fg">
              <span className="shrink-0 rounded-md bg-brand px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-fg">
                Thông báo
              </span>
              <p className="min-w-0 flex-1 leading-relaxed">{noticeText}</p>
            </div>
          )}

          {/* Row 1: Thanh thao tac 1 hang gon gang ngay duoi Player */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-surface/60 px-2.5 py-2 sm:px-3">
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
              <SaveButton
                movie={movie}
                variant="pill"
                compactMobile
                className="h-9! rounded-lg! border-transparent! bg-transparent! px-2.5! text-xs! hover:bg-surface-hover! data-[saved=true]:border-brand/40! data-[saved=true]:bg-brand/15! data-[saved=true]:text-brand! sm:px-3! sm:text-[13px]!"
              />
              {prevHref ? (
                <Link href={prevHref} aria-label="Tập trước" title="Tập trước" className={ACTION_BTN_CLS}>
                  <PreviousEpisodeIcon width={16} height={16} className="shrink-0" />
                  <span className="hidden sm:inline">Tập trước</span>
                </Link>
              ) : (
                <button type="button" disabled aria-label="Tập trước" title="Tập trước" className={ACTION_BTN_DISABLED_CLS}>
                  <PreviousEpisodeIcon width={16} height={16} className="shrink-0" />
                  <span className="hidden sm:inline">Tập trước</span>
                </button>
              )}
              {nextHref ? (
                <Link href={nextHref} aria-label="Tập sau" title="Tập sau" className={ACTION_BTN_CLS}>
                  <span className="hidden sm:inline">Tập sau</span>
                  <NextEpisodeIcon width={16} height={16} className="shrink-0" />
                </Link>
              ) : (
                <button type="button" disabled aria-label="Tập sau" title="Tập sau" className={ACTION_BTN_DISABLED_CLS}>
                  <span className="hidden sm:inline">Tập sau</span>
                  <NextEpisodeIcon width={16} height={16} className="shrink-0" />
                </button>
              )}
              <button
                type="button"
                onClick={toggleLightsOut}
                aria-pressed={lightsOut}
                aria-label={lightsOut ? "Bật đèn" : "Tắt đèn"}
                title={lightsOut ? "Bật đèn" : "Tắt đèn"}
                className={
                  lightsOut
                    ? "inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-brand/50 bg-brand px-2.5 text-xs font-semibold text-brand-fg transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.98] sm:px-3 sm:text-[13px]"
                    : ACTION_BTN_CLS
                }
              >
                {lightsOut ? (
                  <SunIcon width={16} height={16} className="shrink-0" />
                ) : (
                  <MoonIcon width={16} height={16} className="shrink-0" />
                )}
                <span className="hidden sm:inline">{lightsOut ? "Bật đèn" : "Tắt đèn"}</span>
              </button>
              <button
                type="button"
                onClick={openCreateRoom}
                aria-label="Xem chung"
                title="Xem chung"
                className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-brand/30 bg-brand/10 px-2.5 text-xs font-semibold text-brand transition-[color,background-color,border-color,transform] duration-150 hover:bg-brand/20 active:scale-[0.98] sm:px-3 sm:text-[13px]"
              >
                <ThinWatchTogetherIcon width={16} height={16} className="shrink-0" />
                <span className="hidden sm:inline">Xem chung</span>
              </button>
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5">
              <button
                type="button"
                onClick={handleShare}
                aria-label="Chia sẻ"
                title="Chia sẻ liên kết"
                className={ACTION_BTN_CLS}
              >
                {copiedShare ? (
                  <CheckIcon width={16} height={16} className="shrink-0 text-brand" />
                ) : (
                  <Share2 className="size-4 shrink-0" />
                )}
                <span className="hidden sm:inline">{copiedShare ? "Đã chép" : "Chia sẻ"}</span>
              </button>
              <ReportErrorModalButton
                provider={movie.provider}
                slug={movie.slug}
                movieName={displayMovieName}
                serverIndex={serverIndex}
                episodeName={currentEpisode?.name ?? null}
                compactMobile
                className="h-9! rounded-lg! border-transparent! bg-transparent! px-2.5! text-xs! hover:border-red-400/40! hover:bg-surface-hover! sm:px-3! sm:text-[13px]!"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Row 2: Bo cuc 2 cot can doi (8 / 4) */}
      <div className="mx-auto max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-10">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
          {/* Cot trai: Tom tat phim + Tab Binh luan / Chuong / Danh gia */}
          <div className="min-w-0 space-y-5 lg:col-span-8">
            <PlacementSlot placement="watch_below_player" />

            <section className="flex items-start gap-4 rounded-xl border border-border bg-surface/60 p-4 sm:p-5">
              <div className="relative aspect-[2/3] w-20 shrink-0 overflow-hidden rounded-lg border border-border bg-surface-hover sm:w-24">
                <Thumb
                  src={portraitSrc}
                  fallbackSrc={portraitFallback}
                  alt={displayMovieName}
                  sizes="96px"
                  objectPosition="top"
                  expectedAspect="portrait"
                />
              </div>
              <div className="min-w-0 flex-1">
                <h1 className="text-lg font-bold leading-snug text-fg sm:text-xl">
                  {displayMovieName}
                </h1>
                {movie.originName && movie.originName !== displayMovieName && (
                  <p className="mt-0.5 text-xs italic text-muted sm:text-sm">{movie.originName}</p>
                )}
                {(activeEpisodeBadge || summaryMetaPills.length > 0) && (
                  <ul className="mt-2 flex flex-wrap items-center gap-1.5">
                    {activeEpisodeBadge && (
                      <li className="rounded-md border border-brand/40 bg-brand/15 px-2 py-0.5 text-[11px] font-semibold text-brand">
                        {activeEpisodeBadge}
                      </li>
                    )}
                    {summaryMetaPills.map((pill) => (
                      <li
                        key={pill}
                        className="rounded-md border border-border bg-surface-hover px-2 py-0.5 text-[11px] font-medium text-fg"
                      >
                        {pill}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2.5 line-clamp-2 text-xs leading-relaxed text-muted sm:text-sm">
                  {plainSummary || "Hiện chưa có mô tả nội dung cho phim này."}
                </p>
                <Link
                  href={infoHref}
                  className="mt-2.5 inline-flex items-center gap-0.5 text-xs font-semibold text-brand transition-opacity duration-150 hover:opacity-80 hover:underline"
                >
                  <span>Xem thông tin phim</span>
                  <ChevronRightIcon width={14} height={14} />
                </Link>
              </div>
            </section>

            <section className="space-y-4">
              <div
                role="tablist"
                aria-label="Tương tác và công cụ"
                className="flex items-center gap-1 border-b border-border"
              >
                {(
                  [
                    { id: "comments", label: "Bình luận" },
                    { id: "chapters", label: "Chương", count: chapters.length || undefined },
                    { id: "rating", label: "Đánh giá" },
                  ] as const
                ).map((tab) => {
                  const selected = activeWatchTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      id={`watch-tab-${tab.id}`}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      aria-controls={`watch-panel-${tab.id}`}
                      onClick={() => setActiveWatchTab(tab.id)}
                      className={`relative inline-flex items-center gap-1.5 whitespace-nowrap px-3.5 py-2.5 text-sm font-semibold transition-colors duration-150 ${
                        selected ? "text-brand" : "text-muted hover:text-fg"
                      }`}
                    >
                      <span>{tab.label}</span>
                      {"count" in tab && tab.count ? (
                        <span className="rounded-full bg-surface-hover px-1.5 py-0.5 text-[10px] font-bold leading-none text-muted tabular-nums">
                          {tab.count}
                        </span>
                      ) : null}
                      {selected && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-brand"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div
                role="tabpanel"
                id={`watch-panel-${activeWatchTab}`}
                aria-labelledby={`watch-tab-${activeWatchTab}`}
                className="[&_.seasonal-frost-panel]:!mt-0 [&_.seasonal-frost-panel]:!rounded-xl [&_.seasonal-frost-panel]:!border-border [&_.seasonal-frost-panel]:!bg-surface/60 [&_.seasonal-frost-panel]:!shadow-none [&_.seasonal-frost-panel::after]:!hidden [&_.seasonal-frost-panel::before]:!hidden"
              >
                {activeWatchTab === "comments" && (
                  <MovieComments
                    movieProvider={movie.provider}
                    movieSlug={movie.slug}
                    movieName={displayMovieName}
                  />
                )}

                {activeWatchTab === "chapters" && (
                  <ChapterList
                    chapters={chapters}
                    thumbs={thumbs}
                    getCurrentTime={getCurrentTime}
                    duration={duration}
                    onAdd={onAddChapter}
                    onRename={onRenameChapter}
                    onRemove={onRemoveChapter}
                    onSeek={onSeekChapter}
                    onClearAll={onClearChapters}
                    split={split}
                  />
                )}

                {activeWatchTab === "rating" && (
                  <div className="space-y-4">
                    <MovieRatingWidget
                      provider={movie.provider}
                      slug={movie.slug}
                      movieName={displayMovieName}
                    />
                    <CommunityPollWidget placement="watch" />
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Cot phai: Chon Server + Luoi so tap vuong + Dien vien */}
          <aside className="min-w-0 space-y-4 lg:col-span-4">
            <section
              id="watch-server-controls"
              aria-label="Chọn Server"
              className="rounded-xl border border-border bg-surface/60 p-4"
            >
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-wider text-muted">
                Chọn Server
              </h2>

              <div className="space-y-3">
                {servers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {servers.map((server, idx) => {
                      const active = idx === serverIndex;
                      const href = watchEpisodeHref({
                        slug: movie.slug,
                        episodeSlug: resolveEpisodeSlugOnServer(server, currentEpisodeSlug, episodeIndex),
                        provider: movie.provider,
                        serverIndex: idx,
                      });
                      return (
                        <Link
                          key={`${server.serverName}-${idx}`}
                          href={href}
                          aria-current={active ? "true" : undefined}
                          className={`inline-flex h-8 items-center whitespace-nowrap rounded-lg border px-3 text-xs transition-colors duration-150 ${
                            active
                              ? "border-brand bg-brand font-semibold text-brand-fg"
                              : "border-border bg-chip font-medium text-fg hover:border-brand/50 hover:bg-chip-hover"
                          }`}
                        >
                          {neutralServerLabel(server.serverName, idx)}
                        </Link>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5 border-t border-border/70 pt-3">
                  {activeServerNodes.map((node) => {
                    const active = node.code === (movie.provider || "").toLowerCase();
                    const isSwitching = switchingProvider === node.code;
                    const searchHref =
                      node.code === PUBLIC_DEFAULT_PROVIDER
                        ? `/tim-kiem?keyword=${encodeURIComponent(movie.name)}`
                        : `/tim-kiem?keyword=${encodeURIComponent(movie.name)}&${PROVIDER_PARAM}=${encodeURIComponent(node.code)}`;
                    return active ? (
                      <span
                        key={node.code}
                        aria-current="true"
                        className="inline-flex h-8 items-center whitespace-nowrap rounded-lg border border-brand/50 bg-brand/15 px-2.5 text-xs font-semibold text-brand"
                      >
                        {node.label}
                      </span>
                    ) : (
                      <Link
                        key={node.code}
                        href={searchHref}
                        onClick={(event) => {
                          event.preventDefault();
                          void handleSwitchProvider(node.code);
                        }}
                        aria-disabled={Boolean(switchingProvider)}
                        title={`Chuyển sang ${node.label} cho "${movie.name}"`}
                        className={`inline-flex h-8 items-center whitespace-nowrap rounded-lg border border-border bg-chip px-2.5 text-xs font-medium text-fg/85 transition-colors duration-150 hover:border-brand/50 hover:bg-chip-hover ${
                          isSwitching ? "opacity-60" : ""
                        }`}
                      >
                        {isSwitching ? `Đang chuyển ${node.label}…` : node.label}
                      </Link>
                    );
                  })}
                </div>
              </div>
            </section>

            {servers.length === 0 ? (
              <div className="rounded-xl border border-border bg-surface/60 px-4 py-6 text-center text-sm text-muted">
                Máy chủ hiện chưa có tập phim nào.
              </div>
            ) : (
              <section className="rounded-xl border border-border bg-surface/60 p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <h2 className="text-sm font-semibold text-fg">Danh sách tập</h2>
                    {audioBadge && (
                      <span className="truncate rounded-md border border-border bg-surface-hover px-1.5 py-0.5 text-[10px] font-medium text-muted">
                        {audioBadge}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-muted tabular-nums">{episodeCount} tập</span>
                </div>

                <ul className="grid max-h-[380px] grid-cols-5 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-7 lg:grid-cols-6 xl:grid-cols-7">
                  {currentServer?.episodes.map((episode, index) => {
                    const active = index === episodeIndex;
                    const epSlug = episodeSlugOf(episode, index);
                    const href = episodeHrefAt(index) ?? "#";
                    const epLocked = isShortDrama && episode.vipLocked === true;
                    const fullEpLabel = episode.name ?? `Tập ${index + 1}`;
                    const shortEpLabel = compactEpisodeLabel(episode.name, index);
                    const spanFull = shortEpLabel.length > 4 ? "col-span-2" : "";
                    return (
                      <li key={`${epSlug}-${index}`} className={spanFull}>
                        <Link
                          href={href}
                          aria-current={active ? "page" : undefined}
                          title={
                            epLocked
                              ? vipActive
                                ? "Tập phim hiện đang khoá theo chính sách quản trị"
                                : "Nội dung VIP — Cần nâng cấp VIP để xem"
                              : fullEpLabel
                          }
                          className={`flex h-9 w-full items-center justify-center gap-1 rounded-lg border px-1.5 text-xs tabular-nums transition-[color,background-color,border-color,transform] duration-150 active:scale-[0.96] ${
                            active
                              ? "border-brand bg-brand font-bold text-brand-fg"
                              : epLocked
                                ? "border-amber-500/40 bg-amber-500/10 font-medium text-amber-300 hover:border-amber-400/70"
                                : "border-border bg-surface-hover font-medium text-fg hover:border-brand/50 hover:bg-chip-hover"
                          }`}
                        >
                          {epLocked && <Lock className="size-3 shrink-0 text-amber-300" aria-hidden="true" />}
                          <span className="truncate">{shortEpLabel}</span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {castItems.length > 0 && (
              <section className="rounded-xl border border-border bg-surface/60 p-4">
                <h2 className="mb-3 text-sm font-semibold text-fg">Diễn viên</h2>
                <ul className="grid grid-cols-4 gap-2.5">
                  {castItems.map((member) => {
                    const inner = (
                      <>
                        <div className="relative mx-auto size-12 overflow-hidden rounded-full border border-border bg-surface-hover">
                          {member.profileUrl ? (
                            <Thumb src={member.profileUrl} alt={member.name} sizes="48px" objectPosition="top" />
                          ) : (
                            <span className="grid size-full place-items-center text-xs font-semibold text-muted">
                              {actorInitials(member.name)}
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 line-clamp-2 text-center text-[11px] font-medium leading-tight text-fg">
                          {member.name}
                        </p>
                      </>
                    );
                    return (
                      <li key={member.key}>
                        {member.id ? (
                          <Link
                            href={`/kham-pha/dien-vien/${member.id}`}
                            title={`Phim ${member.name} đã đóng`}
                            className="block rounded-lg transition-opacity duration-150 hover:opacity-80"
                          >
                            {inner}
                          </Link>
                        ) : (
                          inner
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <PlacementSlot placement="sidebar_banner" />
          </aside>
        </div>

        {/* Row 3: Phim de xuat dang hang ngang toan chieu rong ben duoi bo cuc 2 cot */}
        {activeRelated && activeRelated.movies.length > 0 && (
          <RelatedMovies
            movies={activeRelated.movies}
            reason={activeRelated.reason}
            slug={movie.slug}
            provider={movie.provider}
            movieKeywords={movie.categories.map((c) => c.name)}
          />
        )}
      </div>

      <CreateRoomModal
        open={createRoomOpen}
        movieSlug={movie.slug}
        provider={movie.provider}
        movieName={displayMovieName}
        posterUrl={movie.posterUrl ?? movie.thumbUrl}
        serverIndex={serverIndex}
        episodeIndex={episodeIndex}
        episodeName={currentEpisode?.name ?? null}
        onClose={closeCreateRoom}
        onCreated={handleRoomCreated}
      />
    </div>
  );
}
