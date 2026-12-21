"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { setWatchingActivity } from "@/components/auth/ViewerSessionProvider";
import { CreateRoomModal } from "@/components/room/CreateRoomModal";
import { ThinWatchTogetherIcon } from "@/components/ui/icons";
import { VideoPlayer } from "@/components/watch/VideoPlayer";
import { buildTvSegmentFallbackUrl, resolvePlayableStream } from "@/lib/stream";
import type { TvChannel } from "@/lib/types";

const TV_PLAYBACK_ERROR_MESSAGE =
  "Không tải được luồng kênh. Kênh có thể đang bảo trì hoặc mất tín hiệu.";

/**
 * Trang kenh truyen hinh truc tiep. Bam mot kenh la phat ngay bang RapPhim Player
 * (dung chung trinh phat co san voi phim). Tu dong thu fallback sang /api/stream/tv-segment
 * neu kenh tra ve luong video truc tiep thay vi playlist M3U8.
 */
export function TvChannelsView({ channels }: { channels: TvChannel[] }) {
  const router = useRouter();
  const [active, setActive] = useState<TvChannel | null>(null);
  const [roomModalOpen, setRoomModalOpen] = useState(false);
  const [theater, setTheater] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [fallbackKey, setFallbackKey] = useState<string | null>(null);
  const [readyPlayerKey, setReadyPlayerKey] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  const selectionKey = active ? `${active.id}:${active.url}:${retryNonce}` : null;
  const usingFallback = Boolean(selectionKey && fallbackKey === selectionKey);
  const hasPlaybackError = Boolean(selectionKey && errorKey === selectionKey);

  const resolved = useMemo(() => {
    if (!active) return null;
    const base = resolvePlayableStream({ linkM3u8: active.url, linkEmbed: null }, "meophim.com-tv");
    const baseUrl = base.streamUrl ?? active.url;
    if (usingFallback) {
      const segmentFallback = buildTvSegmentFallbackUrl(baseUrl);
      if (segmentFallback) {
        return { streamUrl: segmentFallback, sourceKind: "file" as const, hasSegmentFallback: false };
      }
    }
    return {
      streamUrl: baseUrl,
      sourceKind: base.sourceKind,
      hasSegmentFallback:
        base.sourceKind === "hls" && Boolean(buildTvSegmentFallbackUrl(baseUrl)),
    };
  }, [active, usingFallback]);

  const playerKey = selectionKey && resolved ? `${selectionKey}:${resolved.sourceKind}` : null;
  const isPlayingReady = Boolean(playerKey && readyPlayerKey === playerKey);

  const close = useCallback(() => {
    setActive(null);
    setTheater(false);
    setFallbackKey(null);
    setReadyPlayerKey(null);
    setErrorKey(null);
  }, []);

  const toggleTheater = useCallback(() => {
    setTheater((v) => !v);
  }, []);

  const handleSelectChannel = useCallback((ch: TvChannel) => {
    setActive(ch);
    setFallbackKey(null);
    setReadyPlayerKey(null);
    setErrorKey(null);
    setRetryNonce((n) => n + 1);
  }, []);

  const handleRetry = useCallback(() => {
    setFallbackKey(null);
    setReadyPlayerKey(null);
    setErrorKey(null);
    setRetryNonce((n) => n + 1);
  }, []);

  const handleChooseAnother = useCallback(() => {
    close();
    gridRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [close]);

  const handleUnplayable = useCallback(() => {
    if (!selectionKey) return;
    if (resolved?.hasSegmentFallback && !usingFallback) {
      setFallbackKey(selectionKey);
      return;
    }
    setErrorKey(selectionKey);
  }, [selectionKey, resolved?.hasSegmentFallback, usingFallback]);

  const handlePlayingCapture = useCallback(() => {
    if (playerKey) {
      setReadyPlayerKey(playerKey);
    }
  }, [playerKey]);

  useEffect(() => {
    if (!active) {
      setWatchingActivity(null);
      return;
    }
    setWatchingActivity({
      title: active.name,
      episode: "Trực tiếp",
      kind: "tv",
      slug: active.id,
      provider: "meophim.com-tv",
    });
    return () => setWatchingActivity(null);
  }, [active]);

  return (
    <div className="px-5 pb-14 pt-20 sm:px-8 md:pt-8 lg:px-12">
      <header className="mb-5 flex items-baseline gap-3">
        <h1 className="text-xl font-semibold">Truyền hình trực tiếp</h1>
        <span className="text-sm text-muted">{channels.length} kênh</span>
      </header>

      {active && resolved?.streamUrl && (
        <div className="mb-6">
          <div
            onPlayingCapture={handlePlayingCapture}
            className={theater ? "-mx-4 bg-black sm:-mx-6" : "overflow-hidden rounded-xl"}
          >
            {hasPlaybackError ? (
              <div className="grid aspect-video w-full place-items-center bg-black/90 px-6 text-center text-white">
                <div className="flex max-w-md flex-col items-center gap-3">
                  <p className="text-sm font-medium">{TV_PLAYBACK_ERROR_MESSAGE}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={handleRetry}
                      className="rounded-full bg-brand px-4 py-1.5 text-sm font-medium text-brand-fg transition hover:opacity-90"
                    >
                      Thử lại
                    </button>
                    <button
                      type="button"
                      onClick={handleChooseAnother}
                      className="rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-sm font-medium text-white transition hover:bg-white/20"
                    >
                      Chọn kênh khác
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <VideoPlayer
                key={playerKey}
                src={resolved.streamUrl}
                sourceKind={resolved.sourceKind}
                title={active.name}
                poster={active.logo}
                live
                theater={theater}
                onToggleTheater={toggleTheater}
                onUnplayable={isPlayingReady ? undefined : handleUnplayable}
              />
            )}
          </div>
          <div className="mt-3 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate font-medium text-fg">{active.name}</p>
              {active.group && <p className="truncate text-xs text-muted">{active.group}</p>}
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRoomModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-brand/45 bg-brand/15 px-3 py-1.5 text-sm font-medium text-brand transition hover:bg-brand/25"
              >
                <ThinWatchTogetherIcon width={15} height={15} />
                <span>Xem chung</span>
              </button>
              {hasPlaybackError && (
                <button
                  type="button"
                  onClick={handleRetry}
                  className="rounded-full border border-border px-3 py-1.5 text-sm hover:bg-surface-hover"
                >
                  Thử lại
                </button>
              )}
              <button
                type="button"
                onClick={close}
                className="rounded-full border border-border px-3 py-1.5 text-sm hover:bg-surface-hover"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        ref={gridRef}
        className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5"
      >
        {channels.map((ch) => {
          const on = active?.url === ch.url && active?.id === ch.id;
          return (
            <button
              type="button"
              key={ch.id + ch.url}
              onClick={() => handleSelectChannel(ch)}
              title={ch.name}
              className={`seasonal-movie-card group relative flex flex-col overflow-hidden rounded-[var(--ux-radius-card,0.5rem)] border bg-surface text-left transition ${
                on ? "border-brand" : "border-border hover:border-brand/60"
              }`}
            >
              <div className="relative grid aspect-video w-full place-items-center overflow-hidden bg-surface p-3">
                {ch.logo ? (
                  // Logo kenh duoc boc qua /api/img/<token>, dung <img> thuong cho gon nhe.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={ch.logo}
                    alt={ch.name}
                    loading="lazy"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="line-clamp-2 text-center text-sm font-medium">{ch.name}</span>
                )}
              </div>
              <span className="relative z-[1] w-full truncate border-t border-border/40 bg-surface px-2.5 py-2 text-xs text-muted group-hover:text-fg">
                {ch.name}
              </span>
            </button>
          );
        })}
      </div>

      {active && (
        <CreateRoomModal
          open={roomModalOpen}
          movieSlug={active.id}
          provider="meophim.com-tv"
          movieName={active.name}
          posterUrl={active.logo}
          serverIndex={0}
          episodeIndex={0}
          episodeName="Trực tiếp"
          onClose={() => setRoomModalOpen(false)}
          onCreated={(roomId) => {
            setRoomModalOpen(false);
            router.push(`/xem-chung/${roomId}`);
          }}
        />
      )}
    </div>
  );
}
