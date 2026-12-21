"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { PlacementSlot } from "@/components/ads/PlacementSlot";
import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { SaveButton } from "@/components/library/SaveButton";
import { PlayIcon } from "@/components/ui/icons";
import { ChapterList } from "@/components/watch/ChapterList";
import { ReportErrorModalButton } from "@/components/watch/CommunityWidgets";
import type { DanmakuOverlayItem } from "@/components/watch/DanmakuOverlay";
import { PlayerStage } from "@/components/watch/PlayerStage";
import { useChapterThumbs } from "@/components/watch/useChapterThumbs";
import { useSceneSplit } from "@/components/watch/useSceneSplit";
import { subtitleUrl } from "@/lib/api-client";
import { useHydrated } from "@/lib/browser-store";
import { ratingLabel, statusLabel, typeLabel } from "@/lib/format";
import { useChapters, usePlaybackPositions, useWatchHistory } from "@/lib/library";
import { episodeSlugOf, neutralServerLabel } from "@/lib/movie-routes";
import type { RoomPlaybackAction, SyncCommand } from "@/lib/room";
import { PUBLIC_SHORT_PROVIDER } from "@/lib/provider-alias";
import { pickPreferredServerIndex, resolvePlayableStream } from "@/lib/stream";
import type { EpisodeServer, MovieDetail } from "@/lib/types";

export interface WatchRoomBridge {
  roomId: string;
  serverIndex: number;
  episodeIndex: number;
  canControl: boolean;
  isHost?: boolean;
  initialStartAt: number;
  syncCommand: SyncCommand | null;
  onSyncAction: (action: RoomPlaybackAction, time: number, playbackRate?: number) => void;
  getLastSentVersion?: () => number;
  onSelectEpisode: (serverIndex: number, episodeIndex: number, episodeName: string | null) => void;
  roomBanner?: ReactNode;
  roomPanel?: ReactNode;
  roomDanmakuBar?: ReactNode;
  roomRecommended?: ReactNode;
  danmakuItems?: DanmakuOverlayItem[];
  danmakuEnabled?: boolean;
  onPlaybackModeChange?: (isEmbedOnly: boolean) => void;
  onUserInteract?: () => void;
}

interface WatchClientProps {
  movie: MovieDetail;
  children: ReactNode;
  cast?: ReactNode;
  related?: ReactNode;
  roomMode?: WatchRoomBridge;
}

function buildViewBody(m: MovieDetail): string {
  const { id, slug, name, originName, posterUrl, thumbUrl, year, type, quality, lang, time, episodeCurrent, categories, countries, tmdb, imdb, provider, modifiedAt } = m;
  return JSON.stringify({
    provider,
    movie: { id, slug, name, originName, posterUrl, thumbUrl, year, type, quality, lang, time, episodeCurrent, categories, countries, tmdb, imdb, provider, modifiedAt },
  });
}

/** Giao dien trinh phat va bang tap phim phuc vu Phong Xem Chung (`WatchRoomClient`). */
export function WatchClient({ movie, children, cast, related, roomMode }: WatchClientProps) {
  const { site, movieOverrides } = useSiteRuntime();
  const movieOverride = movieOverrides[`${movie.provider}:${movie.slug}`];
  const displayMovieName = movieOverride?.customTitle?.trim() || movie.name;

  // Memo hoa de tham chieu on dinh, tranh chay lai effect ghi lich su khi render.
  const servers = useMemo(
    () => movie.servers.filter((server) => server.episodes.length > 0),
    [movie.servers],
  );
  const defaultServerIndex = useMemo(
    () => pickPreferredServerIndex(servers, movie.provider),
    [servers, movie.provider],
  );
  const wantedServer = roomMode ? roomMode.serverIndex : defaultServerIndex;
  const wantedEpisode = roomMode ? roomMode.episodeIndex : 0;

  // Nguon co the thay doi so tap nen luon kep lai chi so hop le.
  const serverIndex = servers[wantedServer] ? wantedServer : defaultServerIndex;
  const episodeIndex = servers[serverIndex]?.episodes[wantedEpisode] ? wantedEpisode : 0;
  const currentServer = servers[serverIndex];
  const currentEpisode = currentServer?.episodes[episodeIndex];

  const playable = useMemo(
    () => resolvePlayableStream(currentEpisode, movie.provider),
    [currentEpisode, movie.provider],
  );
  const activeM3u8 = playable.sourceKind === "hls" ? playable.streamUrl : null;
  const activeDirect = playable.sourceKind === "file" ? playable.streamUrl : null;
  const episodeSubtitles = useMemo(
    () => (currentEpisode?.subtitles ?? []).map((t) => ({ ...t, url: subtitleUrl(t.url) })),
    [currentEpisode],
  );

  const [theater, setTheater] = useState(false);
  const toggleTheater = useCallback(() => setTheater((current) => !current), []);

  const isTvRoom = movie.provider === "tv" || movie.provider === "meophim.com-tv";
  const isShortDrama =
    movie.provider === PUBLIC_SHORT_PROVIDER || movie.type === "phim-ngan";
  const hydrated = useHydrated();
  const { record } = useWatchHistory();
  const { positionOf, remember } = usePlaybackPositions();

  const positionKey = `${movie.provider}:${movie.slug}:${serverIndex}:${episodeIndex}`;
  const { chaptersOf, addChapter, setChapters, renameChapter, removeChapter, clearChapters } =
    useChapters();
  const chapters = chaptersOf(positionKey);
  const position = useRef(0);
  const durationRef = useRef(0);
  const maxSeenPos = useRef(0);
  const getCurrentTime = useCallback(() => position.current, []);
  const [duration, setDuration] = useState(0);

  // Ghi vi tri toi da 5 giay mot lan, tranh ghi localStorage lien tuc theo timeupdate.
  const lastSaved = useRef(0);
  useEffect(() => {
    position.current = 0;
    durationRef.current = 0;
    lastSaved.current = 0;
    maxSeenPos.current = 0;
  }, [positionKey]);

  const onProgress = useCallback(
    (seconds: number, total: number) => {
      position.current = seconds;
      durationRef.current = total;
      setDuration(total);
      if (seconds >= 10) {
        maxSeenPos.current = Math.max(maxSeenPos.current, seconds);
      }
      if (seconds < 10 && maxSeenPos.current < 10 && positionOf(positionKey) >= 10) {
        return;
      }
      if (Math.abs(seconds - lastSaved.current) < 5) return;
      lastSaved.current = seconds;
      remember(positionKey, seconds, total);
    },
    [positionKey, positionOf, remember],
  );

  const flushProgress = useCallback(() => {
    const cur = position.current;
    const total = durationRef.current;
    if (cur < 10 && maxSeenPos.current < 10 && positionOf(positionKey) >= 10) {
      return;
    }
    if (cur <= 0 || Math.abs(cur - lastSaved.current) < 0.5) return;
    lastSaved.current = cur;
    remember(positionKey, cur, total);
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("rapphim:library-flush"));
    }
  }, [positionKey, positionOf, remember]);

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

  const [seekRequest, setSeekRequest] = useState<{ at: number; id: number } | null>(null);
  const onSeekChapter = useCallback((at: number) => setSeekRequest({ at, id: Date.now() }), []);
  const onAddChapter = useCallback(
    (at: number, title: string) => addChapter(positionKey, at, title),
    [addChapter, positionKey],
  );
  const onRenameChapter = useCallback(
    (at: number, title: string) => renameChapter(positionKey, at, title),
    [renameChapter, positionKey],
  );
  const onRemoveChapter = useCallback(
    (at: number) => removeChapter(positionKey, at),
    [removeChapter, positionKey],
  );
  const onClearChapters = useCallback(() => clearChapters(positionKey), [clearChapters, positionKey]);
  const onDetected = useCallback(
    (cuts: number[]) =>
      setChapters(positionKey, cuts.map((at, index) => ({ at, title: `Cảnh ${index + 1}` }))),
    [setChapters, positionKey],
  );

  const split = useSceneSplit(activeM3u8, onDetected);
  const chapterTimes = useMemo(() => chapters.map((chapter) => chapter.at), [chapters]);
  const thumbs = useChapterThumbs(activeM3u8, chapterTimes);

  const episodeCount = currentServer?.episodes.length ?? 0;
  const episodeLabel = episodeCount > 1 ? `Tập ${episodeIndex + 1}/${episodeCount}` : null;
  const activeEpisodeBadge = currentEpisode
    ? episodeCount > 1
      ? `Đang phát: ${currentEpisode.name ?? `Tập ${episodeIndex + 1}`} (${episodeIndex + 1}/${episodeCount})`
      : currentEpisode.name
        ? `Đang phát: ${currentEpisode.name}`
        : null
    : null;
  const hasRoom = Boolean(roomMode);
  const roomCanControl = roomMode?.canControl ?? false;
  const roomOnSelectEpisode = roomMode?.onSelectEpisode;

  const selectPosition = useCallback(
    (nextServer: number, nextEpisode: number) => {
      if (!roomCanControl || !roomOnSelectEpisode) return;
      const epName = servers[nextServer]?.episodes[nextEpisode]?.name ?? null;
      roomOnSelectEpisode(nextServer, nextEpisode, epName);
    },
    [roomCanControl, roomOnSelectEpisode, servers],
  );

  const hasNext = currentServer ? episodeIndex < currentServer.episodes.length - 1 : false;
  const goNext = useCallback(() => {
    if (hasNext) selectPosition(serverIndex, episodeIndex + 1);
  }, [hasNext, selectPosition, serverIndex, episodeIndex]);
  const nextEpisodeName = hasNext
    ? (currentServer?.episodes[episodeIndex + 1]?.name ?? `Tập ${episodeIndex + 2}`)
    : null;
  const hasPrevious = episodeCount > 1 && episodeIndex > 0;
  const goPrevious = useCallback(() => {
    if (episodeIndex > 0) selectPosition(serverIndex, episodeIndex - 1);
  }, [selectPosition, serverIndex, episodeIndex]);

  useEffect(() => {
    if (!hydrated || !hasRoom || !currentEpisode || isTvRoom) return;
    record(movie, {
      serverIndex,
      episodeIndex,
      serverName: currentServer?.serverName ?? null,
      episodeName: currentEpisode.name,
      episodeSlug: episodeSlugOf(currentEpisode, episodeIndex),
    });
  }, [hydrated, hasRoom, isTvRoom, movie, record, serverIndex, episodeIndex, currentServer, currentEpisode]);

  const recordedViewKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!hasRoom || isTvRoom) return;
    const viewKey = `${movie.provider}:${movie.slug}`;
    if (recordedViewKeyRef.current === viewKey) return;
    recordedViewKeyRef.current = viewKey;
    fetch(`/api/movies/${encodeURIComponent(movie.slug)}/view`, {
      method: "POST",
      keepalive: true,
      headers: { "content-type": "application/json" },
      body: buildViewBody(movie),
    }).catch(() => undefined);
  }, [hasRoom, isTvRoom, movie]);

  const chips = useMemo(
    () =>
      [
        ratingLabel("TMDB", movie.tmdb),
        ratingLabel("IMDb", movie.imdb),
        typeLabel(movie.type),
        statusLabel(movie.status),
        movie.quality,
        movie.lang,
        movie.time,
        movie.year ? `Năm ${movie.year}` : null,
        activeEpisodeBadge
          ? null
          : movie.episodeCurrent || (movie.episodeTotal ? `${movie.episodeTotal} tập` : null),
      ].filter((value): value is string => Boolean(value)),
    [movie, activeEpisodeBadge],
  );

  if (!roomMode) return null;

  const player = (
    <PlayerStage
      movie={movie} episodeName={currentEpisode?.name ?? null} m3u8={activeM3u8}
      rawM3u8={playable.sourceKind === "hls" ? playable.rawStreamUrl : null}
      direct={activeDirect} subtitles={episodeSubtitles} embed={playable.embedUrl}
      startAt={roomMode.initialStartAt} poster={movie.thumbUrl ?? movie.posterUrl}
      onProgress={onProgress}
      theater={theater} onToggleTheater={toggleTheater}
      onNext={hasNext ? goNext : undefined} onPrevious={hasPrevious ? goPrevious : undefined}
      episodeLabel={episodeLabel} nextEpisodeName={nextEpisodeName} chapters={chapters}
      seekRequest={seekRequest} syncCommand={roomMode.syncCommand}
      onSyncAction={roomMode.onSyncAction} getLastSentVersion={roomMode.getLastSentVersion}
      canControlPlayback={roomMode.canControl} isRoomHost={roomMode.isHost ?? false}
      disablePreroll onPlaybackModeChange={roomMode.onPlaybackModeChange}
      danmakuItems={roomMode.danmakuItems}
      danmakuEnabled={roomMode.danmakuEnabled}
      onUserInteract={roomMode.onUserInteract}
      live={isTvRoom}
      verticalShort={isShortDrama}
    />
  );

  return (
    <div>
      <div className="px-4 pb-10 pt-4 sm:px-8 sm:pb-14 sm:pt-6 lg:px-12">
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_402px]">
          <div className={theater ? "min-w-0 xl:col-start-1 xl:row-start-2" : "min-w-0 xl:col-start-1"}>
            {roomMode.roomBanner}
          </div>

          <div
            className={`${
              theater
                ? "-mx-4 -mt-4 bg-black pt-0 sm:-mx-8 sm:-mt-6 lg:-mx-12 xl:col-span-2 xl:row-start-1"
                : "min-w-0 xl:col-start-1"
            } [&:has(.player-fs-active)]:!static [&:has(.player-fs-active)]:!z-[120]`}
          >
            {player}
          </div>

          <div className="min-w-0 xl:col-start-1">
            {roomMode.roomDanmakuBar}
            <div className="mt-4 xl:hidden">{roomMode.roomPanel}</div>
            <div className="mt-4 xl:hidden">
              <RoomEpisodeSidebar
                servers={servers} serverIndex={serverIndex} episodeIndex={episodeIndex}
                canControl={roomMode.canControl} onSelect={selectPosition}
              />
            </div>
            {(movieOverride?.notice || site.playerNoticeText) && (
              <p className="mt-3 rounded-xl border border-brand/30 bg-brand/10 px-4 py-2 text-xs text-fg">
                {movieOverride?.notice || site.playerNoticeText}
              </p>
            )}
            <PlacementSlot placement="watch_below_player" className="mt-4" />
            <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h1 className="text-xl font-bold leading-7 text-fg sm:text-2xl">
                {displayMovieName}
              </h1>
              {activeEpisodeBadge && (
                <span className="rounded-full border border-brand/40 bg-brand/15 px-3 py-0.5 text-xs font-semibold text-brand">
                  {activeEpisodeBadge}
                </span>
              )}
            </div>
            {movie.originName && (
              <p className="mt-1 text-sm font-medium text-muted">{movie.originName}</p>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <SaveButton movie={movie} variant="pill" />
              <ReportErrorModalButton
                provider={movie.provider}
                slug={movie.slug}
                movieName={displayMovieName}
                serverIndex={serverIndex}
                episodeName={currentEpisode?.name ?? null}
              />
            </div>

            <ul className="mt-4 flex flex-wrap gap-2">
              {chips.map((chip) => (
                <li key={chip} className="rounded-lg border border-border bg-surface/70 px-3 py-1.5 text-xs font-medium text-fg">
                  {chip}
                </li>
              ))}
            </ul>

            {(movie.categories.length > 0 || movie.countries.length > 0) && (
              <ul className="mt-3 flex flex-wrap gap-2">
                {movie.categories.map((cat) => (
                  <li key={`c-${cat.slug}`}><Link href={`/the-loai/${cat.slug}`} className="inline-block rounded-full border border-border bg-chip px-3 py-1 text-xs text-fg transition hover:border-brand/40 hover:bg-chip-hover">{cat.name}</Link></li>
                ))}
                {movie.countries.map((country) => (
                  <li key={`n-${country.slug}`}><Link href={`/quoc-gia/${country.slug}`} className="inline-block rounded-full border border-border bg-chip px-3 py-1 text-xs text-fg transition hover:border-brand/40 hover:bg-chip-hover">{country.name}</Link></li>
                ))}
              </ul>
            )}

            {roomMode.roomRecommended}
            {cast}
            <ChapterList
              chapters={chapters} thumbs={thumbs} getCurrentTime={getCurrentTime}
              duration={duration} onAdd={onAddChapter} onRename={onRenameChapter}
              onRemove={onRemoveChapter} onSeek={onSeekChapter}
              onClearAll={onClearChapters} split={split}
            />
            {children}
          </div>

          <aside
            className={
              theater
                ? "min-w-0 space-y-5 xl:col-start-2 xl:row-start-2 xl:row-span-2"
                : "min-w-0 space-y-5 xl:col-start-2 xl:row-start-1 xl:row-span-3"
            }
          >
            <div className="hidden xl:block">{roomMode.roomPanel}</div>
            <div className="hidden xl:block">
              <RoomEpisodeSidebar
                servers={servers} serverIndex={serverIndex} episodeIndex={episodeIndex}
                canControl={roomMode.canControl} onSelect={selectPosition}
              />
            </div>
            {related}
          </aside>
        </div>
      </div>
    </div>
  );
}

function RoomEpisodeSidebar({
  servers, serverIndex, episodeIndex, canControl, onSelect,
}: {
  servers: EpisodeServer[];
  serverIndex: number;
  episodeIndex: number;
  canControl: boolean;
  onSelect: (serverIndex: number, episodeIndex: number) => void;
}) {
  if (servers.length === 0) {
    return (
      <div className="seasonal-frost-panel rounded-2xl border border-border bg-surface/70 px-4 py-6 text-sm text-muted">
        Máy chủ hiện chưa có tập phim nào.
      </div>
    );
  }
  const currentServer = servers[serverIndex];
  return (
    <div className="seasonal-frost-panel rounded-2xl border border-border bg-surface/70 backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border px-4 py-3.5">
        <h2 className="text-sm font-semibold text-fg">
          Danh sách tập
          <span className="ml-2 font-normal text-muted">{currentServer?.episodes.length ?? 0} tập</span>
        </h2>
        {!canControl && <span className="text-[11px] text-muted">Chỉ chủ phòng đổi tập</span>}
      </div>
      {servers.length > 1 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-border px-4 py-3">
          {servers.map((server, index) => (
            <button
              key={`${server.serverName}-${index}`} type="button" disabled={!canControl}
              onClick={() => onSelect(index, 0)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3 py-1 text-xs transition disabled:cursor-not-allowed disabled:opacity-60 ${
                index === serverIndex
                  ? "border-brand bg-brand font-bold text-brand-fg"
                  : "border-border bg-chip text-fg hover:bg-chip-hover"
              }`}
            >
              {neutralServerLabel(server.serverName, index)}
            </button>
          ))}
        </div>
      )}
      <ul className="grid max-h-[520px] grid-cols-3 gap-2 overflow-y-auto p-4 sm:grid-cols-4 xl:grid-cols-3">
        {currentServer?.episodes.map((ep, index) => {
          const active = index === episodeIndex;
          return (
            <li key={`${ep.slug}-${index}`}>
              <button
                type="button" disabled={!canControl} onClick={() => onSelect(serverIndex, index)}
                aria-current={active ? "true" : undefined}
                className={`flex h-9 w-full items-center justify-center gap-1 rounded-xl border px-2 text-xs transition disabled:cursor-not-allowed disabled:opacity-60 ${
                  active ? "border-brand bg-brand font-bold text-brand-fg shadow" : "border-border bg-chip text-fg hover:border-brand/40 hover:bg-chip-hover"
                }`}
              >
                {active && <PlayIcon width={13} height={13} />}
                <span className="truncate">{ep.name ?? index + 1}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
