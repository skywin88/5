"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { useLazyMovieLogo } from "@/components/movie/TitleLogoDisplay";
import type { DanmakuOverlayItem } from "@/components/watch/DanmakuOverlay";
import { VideoPlayer } from "@/components/watch/VideoPlayer";
import { stripHtml } from "@/lib/format";
import type { Chapter } from "@/lib/library";
import { isCleanProviderCode, PROVIDERS } from "@/lib/nav";
import type { RoomPlaybackAction, SyncCommand } from "@/lib/room";
import { stripVolatileTokenParams } from "@/lib/room-sync-engine";
import { cleanM3u8ProxyUrl } from "@/lib/stream";
import { resolveEffectiveTitleLogo } from "@/lib/title-logo";
import type { MovieDetail, Subtitle } from "@/lib/types";

export interface ServerSwitchTarget {
  label: string;
  href: string;
}

export interface PlayerStageProps {
  movie: MovieDetail;
  episodeName: string | null;
  m3u8: string | null;
  rawM3u8?: string | null;
  direct: string | null;
  subtitles: Subtitle[];
  embed?: string | null;
  startAt: number;
  poster: string | null;
  onProgress: (seconds: number, duration: number) => void;
  theater: boolean;
  onToggleTheater: () => void;
  onNext?: () => void;
  onPrevious?: () => void;
  episodeLabel: string | null;
  nextEpisodeName: string | null;
  chapters: Chapter[];
  seekRequest: { at: number; id: number } | null;
  syncCommand?: SyncCommand | null;
  onSyncAction?: (action: RoomPlaybackAction, time: number, playbackRate?: number) => void;
  getLastSentVersion?: () => number;
  canControlPlayback?: boolean;
  isRoomHost?: boolean;
  disablePreroll?: boolean;
  onPlaybackModeChange?: (isEmbedOnly: boolean) => void;
  switchServerTargets?: ServerSwitchTarget[];
  onSwitchProvider?: (providerCode: string) => void;
  danmakuItems?: DanmakuOverlayItem[];
  danmakuEnabled?: boolean;
  onUserInteract?: () => void;
  live?: boolean;
  verticalShort?: boolean;
}

/**
 * Thong nhat 1 trinh phat VideoPlayer sach quang cao cho moi phim:
 * - Chi phat luong HLS qua /api/stream/clean-m3u8 hoac file truc tiep (homelab/cms/phimngan).
 * - Khong fallback ve raw chua loc va khong mo iframe ben thu ba chua quang cao.
 */
export function PlayerStage({
  movie,
  episodeName,
  m3u8,
  direct,
  subtitles,
  startAt,
  poster,
  onProgress,
  theater,
  onToggleTheater,
  onNext,
  onPrevious,
  episodeLabel,
  nextEpisodeName,
  chapters,
  seekRequest,
  syncCommand,
  onSyncAction,
  getLastSentVersion,
  canControlPlayback = true,
  isRoomHost = false,
  disablePreroll = false,
  onPlaybackModeChange,
  switchServerTargets,
  onSwitchProvider,
  danmakuItems,
  danmakuEnabled,
  onUserInteract,
  live = false,
  verticalShort = false,
}: PlayerStageProps) {
  const { playerConfig, serverNodes, movieOverrides, movieLogos } = useSiteRuntime();
  const title = `${movie.name}${episodeName ? ` - ${episodeName}` : ""}`;
  const stageKey = `${m3u8 ?? direct ?? ""}|${movie.provider}:${movie.slug}`;
  const movieAspectKey = `${movie.provider}:${movie.slug}`;
  const providerKey = (movie.provider || "meophim.com").toLowerCase();
  const logoKey = `${providerKey}:${movie.slug}`;
  const movieOverride = movieOverrides[logoKey];

  // Tu dong phan giai che do xem Doc / Ngang cho phim ngan theo cau hinh Admin, kich thuoc video va nut chuyen nhanh.
  const [detectedAspectState, setDetectedAspectState] = useState<{
    key: string;
    aspect: "vertical" | "landscape";
  } | null>(null);
  const [userAspectState, setUserAspectState] = useState<{
    key: string;
    aspect: "vertical" | "landscape";
  } | null>(null);

  const detectedAspect = detectedAspectState?.key === stageKey ? detectedAspectState.aspect : null;
  const userAspect = userAspectState?.key === movieAspectKey ? userAspectState.aspect : null;
  const adminAspect = movieOverride?.viewAspect ?? "auto";
  const isVerticalMode =
    userAspect !== null
      ? userAspect === "vertical"
      : adminAspect === "vertical"
        ? true
        : adminAspect === "landscape"
          ? false
          : detectedAspect !== null
            ? detectedAspect === "vertical"
            : verticalShort;
  const showAspectToggle =
    !live &&
    (verticalShort ||
      adminAspect === "vertical" ||
      adminAspect === "landscape" ||
      detectedAspect === "vertical");

  const handleVideoDimensions = useCallback(
    (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      setDetectedAspectState({
        key: stageKey,
        aspect: height > width ? "vertical" : "landscape",
      });
    },
    [stageKey],
  );

  const baseLogoUrl = resolveEffectiveTitleLogo({
    provider: providerKey,
    slug: movie.slug,
    movieOverrides,
    movieLogos,
  });

  const lazyLogo = useLazyMovieLogo(
    providerKey,
    movie.slug,
    baseLogoUrl,
    movieOverride?.titleLogoMode === "none",
  );
  const effectiveLogoUrl = lazyLogo.url;
  const titleLogoPending = lazyLogo.pending;
  const allowTitleOverlay =
    movieOverride?.playerOverlayMode === "show"
      ? true
      : movieOverride?.playerOverlayMode === "hide"
        ? false
        : (playerConfig.showTitleLogoOverlay ?? true);
  const overlayTitle = movieOverride?.customTitle?.trim() || movie.name;
  const overlaySubtitle = episodeName
    ? movie.originName && movie.originName !== overlayTitle
      ? `${episodeName} · ${movie.originName}`
      : episodeName
    : movie.originName && movie.originName !== overlayTitle
      ? movie.originName
      : null;
  const overlayMeta = useMemo(
    () => [movie.time, movie.quality, movie.lang].filter(Boolean).join(" • ") || null,
    [movie.time, movie.quality, movie.lang],
  );
  const overlaySynopsis = useMemo(() => stripHtml(movie.content) || null, [movie.content]);

  // Chi dung trinh phat tu build (<video> + hls.js); chi fallback sang link du phong
  // cua Admin neu do la luong HLS/MP4 sach, tuyet doi khong fallback sang raw hay iframe.
  const lastProgressRef = useRef(0);
  const [override, setOverride] = useState<{
    key: string;
    mode: "own" | "backup";
    resumeAt?: number;
  } | null>(null);
  const mode = override?.key === stageKey ? override.mode : "own";
  const handleProgressWithResume = useCallback(
    (seconds: number, duration: number) => {
      if (Number.isFinite(seconds) && seconds >= 0) {
        lastProgressRef.current = seconds;
      }
      onProgress(seconds, duration);
    },
    [onProgress],
  );

  const adminBackupUrl = useMemo(() => {
    const raw = movieOverride?.customBackupUrl?.trim();
    if (!raw) return null;
    if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
    try {
      const parsed = new URL(raw);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
    } catch {
      return null;
    }
  }, [movieOverride?.customBackupUrl]);

  const adminBackupAlreadyProxiedHls = Boolean(
    adminBackupUrl && adminBackupUrl.startsWith("/api/stream/clean-m3u8"),
  );
  const adminBackupIsHls = Boolean(
    adminBackupAlreadyProxiedHls || (adminBackupUrl && /\.m3u8(?:$|\?|#)/i.test(adminBackupUrl)),
  );
  const adminBackupIsDirectVideo = Boolean(
    adminBackupIsHls ||
      (adminBackupUrl && /\.(?:mp4|webm|mov|m4v)(?:$|\?|#)/i.test(adminBackupUrl)),
  );
  const cleanAdminBackupUrl = useMemo(() => {
    if (!adminBackupUrl || !adminBackupIsDirectVideo) return null;
    if (adminBackupAlreadyProxiedHls) return adminBackupUrl;
    return adminBackupIsHls ? cleanM3u8ProxyUrl(adminBackupUrl, providerKey) : adminBackupUrl;
  }, [adminBackupAlreadyProxiedHls, adminBackupIsDirectVideo, adminBackupIsHls, adminBackupUrl, providerKey]);

  const handleUnplayable = useCallback(() => {
    setOverride((current) => {
      const activeMode = current?.key === stageKey ? current.mode : "own";
      if (activeMode !== "backup" && cleanAdminBackupUrl) {
        console.warn(`[player] source=${movie.provider} reason=stream_unplayable fallback=clean_admin_backup`);
        return { key: stageKey, mode: "backup", resumeAt: lastProgressRef.current };
      }
      return current;
    });
  }, [stageKey, cleanAdminBackupUrl, movie.provider]);

  const stream =
    mode === "backup" && cleanAdminBackupUrl
      ? cleanAdminBackupUrl
      : (m3u8 ?? direct ?? cleanAdminBackupUrl);
  const playerKey = useMemo(
    () => (stream ? stripVolatileTokenParams(stream) : ""),
    [stream],
  );
  const effectiveStartAt =
    override?.key === stageKey && override.mode === "backup" && (override.resumeAt ?? 0) > 0
      ? (override.resumeAt as number)
      : startAt;
  const sourceKind =
    mode === "backup" && cleanAdminBackupUrl
      ? adminBackupIsHls
        ? "hls"
        : "file"
      : m3u8
        ? "hls"
        : !direct && adminBackupIsHls
          ? "hls"
          : "file";
  const canFallbackToBackup = Boolean(cleanAdminBackupUrl && mode !== "backup");

  useEffect(() => {
    onPlaybackModeChange?.(false);
  }, [onPlaybackModeChange, stream]);

  const cleanProviders = useMemo(() => {
    const shortMap = new Map<string, string>(PROVIDERS.map((p) => [p.code, p.shortLabel]));
    const sourceList =
      serverNodes.length > 0
        ? serverNodes
            .filter((node) => node.enabled !== false && isCleanProviderCode(node.code))
            .slice()
            .sort((a, b) => b.priority - a.priority || a.code.localeCompare(b.code))
            .map((node) => ({
              code: node.code.trim().toLowerCase(),
              label: node.label?.trim() || shortMap.get(node.code) || node.code,
            }))
        : PROVIDERS.map((item) => ({ code: item.code as string, label: item.shortLabel }));
    return sourceList.filter((item) => item.code !== providerKey);
  }, [providerKey, serverNodes]);

  const scrollToServerControls = useCallback(() => {
    const el = document.getElementById("watch-server-controls");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, []);

  const renderAspectToggle = (verticalRatioLabel: string) =>
    showAspectToggle ? (
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-surface/80 px-3 py-1.5 text-xs">
        <span className="font-medium text-muted">
          Khung hình phim ngắn:{" "}
          <strong className="text-sky-400">
            {isVerticalMode ? `Xem dọc (${verticalRatioLabel})` : "Xem ngang (16:9)"}
          </strong>
        </span>
        <div className="inline-flex items-center gap-1 rounded-full border border-border bg-canvas/80 p-0.5">
          <button
            type="button"
            onClick={() => setUserAspectState({ key: movieAspectKey, aspect: "vertical" })}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              isVerticalMode
                ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm shadow-blue-500/30"
                : "text-muted hover:text-fg"
            }`}
          >
            Xem dọc
          </button>
          <button
            type="button"
            onClick={() => setUserAspectState({ key: movieAspectKey, aspect: "landscape" })}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              !isVerticalMode
                ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm shadow-blue-500/30"
                : "text-muted hover:text-fg"
            }`}
          >
            Xem ngang
          </button>
        </div>
      </div>
    ) : null;

  if (stream) {
    return (
      <div className={theater ? "mx-auto w-full max-w-[1600px]" : ""}>
        <div
          className={`relative ${
            isVerticalMode ? "grid w-full place-items-center bg-black/95 py-2 sm:rounded-xl sm:py-3" : ""
          }`}
        >
          <VideoPlayer
            key={playerKey}
            src={stream}
            sourceKind={sourceKind}
            subtitles={subtitles}
            title={title}
            startAt={effectiveStartAt}
            onProgress={handleProgressWithResume}
            theater={theater}
            onToggleTheater={onToggleTheater}
            onNext={onNext}
            onPrevious={onPrevious}
            episodeLabel={episodeLabel}
            nextEpisodeName={nextEpisodeName}
            onUnplayable={canFallbackToBackup ? handleUnplayable : undefined}
            poster={poster}
            chapters={chapters}
            seekRequest={seekRequest}
            syncCommand={syncCommand}
            onSyncAction={onSyncAction}
            getLastSentVersion={getLastSentVersion}
            canControlPlayback={canControlPlayback}
            isRoomHost={isRoomHost}
            disablePreroll={disablePreroll}
            titleLogoUrl={effectiveLogoUrl}
            titleLogoPending={titleLogoPending}
            overlayTitle={overlayTitle}
            overlaySubtitle={overlaySubtitle}
            overlayMeta={overlayMeta}
            overlaySynopsis={overlaySynopsis}
            allowTitleOverlay={allowTitleOverlay}
            danmakuItems={danmakuItems}
            danmakuEnabled={danmakuEnabled}
            onUserInteract={onUserInteract}
            verticalMode={isVerticalMode}
            onVideoDimensions={handleVideoDimensions}
            live={live}
          />
        </div>
        {renderAspectToggle("9:16")}
      </div>
    );
  }

  return (
    <div className={theater ? "mx-auto w-full max-w-[1600px]" : ""}>
      <div className="grid aspect-video w-full place-items-center rounded-none bg-black px-6 py-8 text-center sm:rounded-xl">
        <div className="max-w-md space-y-4">
          <p className="text-sm font-medium leading-relaxed text-white/90 sm:text-base">
            Máy chủ hiện tại không có luồng phát sạch quảng cáo — vui lòng chọn máy chủ khác
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {switchServerTargets?.map((target) => (
              <Link
                key={`${target.label}-${target.href}`}
                href={target.href}
                className="inline-flex h-9 items-center rounded-full bg-brand px-4 text-xs font-bold text-brand-fg shadow transition hover:brightness-110"
              >
                {target.label}
              </Link>
            ))}
            {onSwitchProvider
              ? cleanProviders.map((node) => (
                  <button
                    key={node.code}
                    type="button"
                    onClick={() => onSwitchProvider(node.code)}
                    className="inline-flex h-9 items-center rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition hover:border-brand/60 hover:bg-white/20"
                  >
                    Chuyển {node.label}
                  </button>
                ))
              : cleanProviders.map((node) => {
                  const searchHref =
                    node.code === "meophim.com"
                      ? `/tim-kiem?keyword=${encodeURIComponent(movie.name)}`
                      : `/tim-kiem?keyword=${encodeURIComponent(movie.name)}&sv=${encodeURIComponent(node.code)}`;
                  return (
                    <Link
                      key={node.code}
                      href={searchHref}
                      className="inline-flex h-9 items-center rounded-full border border-white/20 bg-white/10 px-4 text-xs font-semibold text-white transition hover:border-brand/60 hover:bg-white/20"
                    >
                      Chuyển {node.label}
                    </Link>
                  );
                })}
            <button
              type="button"
              onClick={scrollToServerControls}
              className="inline-flex h-9 items-center rounded-full border border-white/15 bg-black/50 px-3.5 text-xs font-medium text-white/80 transition hover:border-white/35 hover:text-white"
            >
              Chọn máy chủ bên dưới
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
