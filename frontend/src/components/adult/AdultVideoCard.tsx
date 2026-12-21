"use client";

import { BadgeCheck, Bookmark, Eye, Heart, ThumbsUp } from "lucide-react";
import Link from "next/link";
import {
  memo,
  useCallback,
  useMemo,
  useState,
  type MouseEvent as ReactMouseEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { CardPreviewVideo } from "@/components/movie/CardPreviewVideo";
import { PlayIcon } from "@/components/ui/icons";
import { toggleAdultReaction } from "@/lib/adult-api";
import type { AdultVideoItem } from "@/lib/adult-types";
import { relativeTime } from "@/lib/format";
import { resolveNameTierClass, resolveRankBadgeLabel } from "@/lib/name-tier";
import { usePublicAdultConfig } from "@/lib/use-adult-public-config";

export interface AdultVideoCardProps {
  video: AdultVideoItem;
  aspect?: "landscape" | "portrait";
  orientation?: "landscape" | "portrait";
  badgeText?: string | null;
}

export function formatDurationClock(sec: number): string {
  const safe = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${m}:${String(s).padStart(2, "0")}`;
}

function formatCompactViews(count: number): string {
  const safe = Math.max(0, Math.floor(count || 0));
  if (safe >= 1_000_000) {
    return `${(safe / 1_000_000).toFixed(safe >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  }
  if (safe >= 1_000) {
    return `${(safe / 1_000).toFixed(safe >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  }
  return safe.toLocaleString("vi-VN");
}

function resolveTypeBadge(type: AdultVideoItem["type"]): string {
  switch (type) {
    case "REELS":
      return "Reels";
    case "HENTAI":
      return "Hentai";
    default:
      return "18+";
  }
}

function resolveQualityBadge(video: AdultVideoItem): string | null {
  if (video.height >= 2160) return "4K";
  if (video.height >= 1080) return "FHD";
  if (video.height >= 720) return "HD";
  return null;
}

function AdultVideoCardInner({
  video,
  aspect = "landscape",
  orientation,
  badgeText,
}: AdultVideoCardProps) {
  const isPortraitCard = orientation === "portrait";
  const aspectClass = isPortraitCard
    ? "aspect-[2/3]"
    : aspect === "portrait"
      ? "aspect-[9/16]"
      : "aspect-video";
  const runtime = useOptionalSiteRuntime();
  const adultConfig = usePublicAdultConfig();
  const adultPreviewEnabled = adultConfig.adultPreviewEnabled;
  const desktopPreviewEnabled = adultPreviewEnabled && adultConfig.adultPreviewDesktopEnabled;
  const mobilePreviewMode = adultPreviewEnabled ? adultConfig.adultPreviewMobileMode : "off";
  const tvPreviewEnabled = adultPreviewEnabled && adultConfig.adultPreviewTvEnabled;
  const anyPreviewActive =
    desktopPreviewEnabled || mobilePreviewMode !== "off" || tvPreviewEnabled;

  const watchHref =
    video.type === "REELS"
      ? `/phim18/clip-ngan?slug=${encodeURIComponent(video.slug)}`
      : `/phim18/xem/${encodeURIComponent(video.slug)}`;

  const poster = video.thumbUrl || video.posterUrl || "";
  const activePreviewUrl = useMemo(() => {
    if (!anyPreviewActive) return null;
    const pStatus = typeof video.previewStatus === "string" ? video.previewStatus.toUpperCase() : "NONE";
    if (pStatus === "QUEUED" || pStatus === "PROCESSING" || pStatus === "FAILED") {
      return null;
    }
    const direct = video.previewUrl?.trim();
    if (direct) return direct;
    // Chi fallback sang hlsMasterUrl voi video PUBLIC va PUBLISHED, bao ve PRIVATE_AGE_18 / chua duyet.
    if (
      video.visibility !== "PRIVATE_AGE_18" &&
      (!video.status || video.status === "PUBLISHED") &&
      video.hlsMasterUrl?.trim()
    ) {
      return video.hlsMasterUrl.trim();
    }
    return null;
  }, [
    anyPreviewActive,
    video.hlsMasterUrl,
    video.previewStatus,
    video.previewUrl,
    video.status,
    video.visibility,
  ]);

  const tierClass = resolveNameTierClass(video.uploaderNameTier);
  const tierBadge = resolveRankBadgeLabel(video.uploaderNameTier);
  const qualityBadge = resolveQualityBadge(video);
  const typeBadge = resolveTypeBadge(video.type);
  const pillLabel = badgeText || qualityBadge || typeBadge;
  const durationLabel = video.durationSec > 0 ? formatDurationClock(video.durationSec) : null;
  const publishedLabel = useMemo(
    () => relativeTime(video.publishedAt || video.createdAt, runtime?.nowMs) || "Mới đăng",
    [runtime?.nowMs, video.createdAt, video.publishedAt],
  );

  const baseLiked = Boolean(video.isLiked);
  const baseLikeCount = Number(video.likeCount ?? 0);
  const baseFavorited = Boolean(video.isFavorited);
  const propKey = `${video.slug}:${baseLiked}:${baseLikeCount}:${baseFavorited}`;

  const [reactionOverride, setReactionOverride] = useState<{
    key: string;
    liked: boolean;
    likeCount: number;
  } | null>(null);
  const [favoriteOverride, setFavoriteOverride] = useState<{
    key: string;
    favorited: boolean;
  } | null>(null);
  const [likeBusy, setLikeBusy] = useState(false);
  const [favBusy, setFavBusy] = useState(false);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const liked = reactionOverride?.key === propKey ? reactionOverride.liked : baseLiked;
  const likeCount =
    reactionOverride?.key === propKey ? reactionOverride.likeCount : baseLikeCount;
  const favorited =
    favoriteOverride?.key === propKey ? favoriteOverride.favorited : baseFavorited;

  const dislikeCount = Number(video.dislikeCount ?? 0);
  const totalReactions = likeCount + dislikeCount;
  const likePct = totalReactions > 0 ? Math.round((likeCount / totalReactions) * 100) : 0;

  const handleToggleLike = useCallback(
    async (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (likeBusy) return;
      const prevLiked = liked;
      const prevCount = likeCount;
      const nextLiked = !prevLiked;
      const nextCount = Math.max(0, prevCount + (nextLiked ? 1 : -1));
      setReactionOverride({ key: propKey, liked: nextLiked, likeCount: nextCount });
      setLikeBusy(true);
      try {
        const res = await toggleAdultReaction(video.slug, "like");
        setReactionOverride({
          key: propKey,
          liked: typeof res.liked === "boolean" ? res.liked : nextLiked,
          likeCount: typeof res.likeCount === "number" ? res.likeCount : nextCount,
        });
      } catch {
        setReactionOverride({ key: propKey, liked: prevLiked, likeCount: prevCount });
      } finally {
        setLikeBusy(false);
      }
    },
    [likeBusy, likeCount, liked, propKey, video.slug],
  );

  const handleToggleFavorite = useCallback(
    async (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.preventDefault();
      event.stopPropagation();
      if (favBusy) return;
      const prevFav = favorited;
      const nextFav = !prevFav;
      setFavoriteOverride({ key: propKey, favorited: nextFav });
      setFavBusy(true);
      try {
        const res = await toggleAdultReaction(video.slug, "favorite");
        setFavoriteOverride({
          key: propKey,
          favorited: typeof res.favorited === "boolean" ? res.favorited : nextFav,
        });
      } catch {
        setFavoriteOverride({ key: propKey, favorited: prevFav });
      } finally {
        setFavBusy(false);
      }
    },
    [favBusy, favorited, propKey, video.slug],
  );

  const stopActionTouch = useCallback((event: ReactTouchEvent<HTMLButtonElement>) => {
    event.stopPropagation();
  }, []);

  const isVerifiedUploader = Boolean(
    video.trustedUploader || (video.uploaderNameTier && video.uploaderNameTier !== "normal"),
  );
  const uploaderLabel =
    video.uploaderName || (video.uploaderHandle ? `@${video.uploaderHandle}` : "VuaPhimX");

  return (
    <article className="motion-card seasonal-movie-card group flex h-full flex-col overflow-hidden rounded-[var(--ux-radius-card,0.3125rem)] border border-border bg-surface transition-[transform,border-color,box-shadow] duration-200 ease-[var(--ease-out)] hover:border-brand/55 hover:shadow-xl hover:shadow-black/50">
      <div className={`relative w-full shrink-0 overflow-hidden bg-surface-strong/40 ${aspectClass}`}>
        <CardPreviewVideo
          previewUrl={activePreviewUrl}
          previewWebmUrl={video.previewWebmUrl || null}
          posterUrl={poster}
          alt={video.title}
          disabled={!anyPreviewActive || !activePreviewUrl}
          desktopEnabled={desktopPreviewEnabled}
          mobileMode={mobilePreviewMode}
          tvEnabled={tvPreviewEnabled}
          hoverDelayMs={adultConfig.adultPreviewHoverDelayMs}
          holdDelayMs={adultConfig.adultPreviewLongPressMs}
          showProgressBar={adultConfig.adultPreviewProgressBar}
          muted
          eagerPreconnect={anyPreviewActive}
          onPlayableChange={setPreviewPlaying}
          className="h-full w-full"
        >
          {poster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={poster}
              alt={video.title}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-300 ease-[var(--ease-out)] group-hover:scale-105"
            />
          ) : (
            <div className="grid h-full w-full place-items-center bg-surface text-muted">
              <PlayIcon width={32} height={32} />
            </div>
          )}

          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-0 z-[3] bg-gradient-to-t from-black/80 via-transparent to-black/30 transition-opacity duration-200 ease-[var(--ease-out)] ${
              previewPlaying ? "opacity-60" : "opacity-80 group-hover:opacity-95"
            }`}
          />

          <Link
            href={watchHref}
            aria-label={`Xem ${video.title}`}
            className="absolute inset-0 z-[3]"
          />

          {/* Nut thao tac nhanh goc tren trai: Thich & Luu xem sau */}
          <div
            data-no-preview="true"
            className="absolute left-1.5 top-1.5 z-[4] flex items-center gap-1 sm:left-2 sm:top-2 sm:gap-1.5"
          >
            <button
              type="button"
              data-no-preview="true"
              disabled={likeBusy}
              onClick={handleToggleLike}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={stopActionTouch}
              aria-pressed={liked}
              aria-label={liked ? "Bỏ thích video" : "Thích video"}
              title={liked ? "Bỏ thích" : "Thích"}
              className={`motion-btn grid size-7 place-items-center rounded-full border backdrop-blur-xs transition-[border-color,background-color,color,transform] duration-150 sm:size-8 ${
                liked
                  ? "border-rose-400/70 bg-rose-500/85 text-white shadow-sm shadow-rose-500/40"
                  : "border-white/15 bg-black/60 text-white/90 hover:border-white/35 hover:bg-black/85"
              }`}
            >
              <Heart className={`size-3.5 ${liked ? "fill-white" : ""}`} />
            </button>

            <button
              type="button"
              data-no-preview="true"
              disabled={favBusy}
              onClick={handleToggleFavorite}
              onPointerDown={(e) => e.stopPropagation()}
              onTouchStart={stopActionTouch}
              aria-pressed={favorited}
              aria-label={favorited ? "Bỏ lưu video" : "Lưu xem sau"}
              title={favorited ? "Đã lưu" : "Lưu xem sau"}
              className={`motion-btn grid size-7 place-items-center rounded-full border backdrop-blur-xs transition-[border-color,background-color,color,transform] duration-150 sm:size-8 ${
                favorited
                  ? "border-brand/80 bg-brand text-brand-fg shadow-sm"
                  : "border-white/15 bg-black/60 text-white/90 hover:border-white/35 hover:bg-black/85"
              }`}
            >
              <Bookmark className={`size-3.5 ${favorited ? "fill-white" : ""}`} />
            </button>
          </div>

          {/* Nhan chat luong / 18+ + chi bao dang xem goc tren phai */}
          <div className="pointer-events-none absolute right-1.5 top-1.5 z-[4] flex items-center gap-1 sm:right-2 sm:top-2">
            {typeof video.watchingCount === "number" && video.watchingCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/75 px-1.5 py-0.5 text-[10px] font-bold text-brand backdrop-blur-xs">
                <span className="size-1.5 animate-pulse rounded-full bg-brand" />
                <span>{video.watchingCount}</span>
              </span>
            )}
            <span className="rounded-[0.25rem] bg-brand px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand-fg shadow-sm">
              {pillLabel}
            </span>
          </div>

          {/* Nhan ty le thich goc duoi trai khi hien thi dang poster doc */}
          {isPortraitCard && totalReactions > 0 && (
            <span
              className="pointer-events-none absolute bottom-1.5 left-1.5 z-[4] inline-flex items-center gap-1 rounded-md border border-white/15 bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs sm:bottom-2 sm:left-2"
              title={`${likeCount.toLocaleString("vi-VN")} thích / ${dislikeCount.toLocaleString("vi-VN")} không thích`}
            >
              <ThumbsUp className="size-2.5 text-brand" />
              <span className="tabular-nums">{likePct}%</span>
            </span>
          )}

          {/* Thoi luong video goc duoi phai */}
          {durationLabel && (
            <span className="midnight-poster-badge pointer-events-none absolute bottom-1.5 right-1.5 z-[4] rounded-md border border-white/15 bg-black/80 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white sm:bottom-2 sm:right-2 sm:text-[11px]">
              {durationLabel}
            </span>
          )}
        </CardPreviewVideo>
      </div>

      {/* Footer: dang poster doc gon gang hoac dang ngang day du thong tin kenh */}
      {isPortraitCard ? (
        <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
          <h3 className="line-clamp-2 text-[13px] font-bold leading-snug text-fg transition-colors duration-150 group-hover:text-brand sm:text-sm">
            <Link href={watchHref}>{video.title}</Link>
          </h3>

          <div className="flex items-center justify-between gap-1.5 text-[10.5px] text-muted">
            <span className="truncate">{publishedLabel}</span>
            <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
              <Eye className="size-3" />
              <span>{formatCompactViews(video.viewCount ?? 0)}</span>
            </span>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col justify-between gap-1.5 p-2.5">
          <h3 className="line-clamp-2 text-[13px] font-semibold leading-snug text-fg transition-colors duration-150 group-hover:text-brand sm:text-sm">
            <Link href={watchHref}>{video.title}</Link>
          </h3>

          <div className="space-y-0.5 text-[11px] leading-tight text-muted">
            <div className="flex items-center justify-between gap-1.5">
              {video.uploaderHandle ? (
                <Link
                  href={`/phim18/kenh/${encodeURIComponent(video.uploaderHandle)}`}
                  className={`inline-flex min-w-0 items-center gap-1 hover:underline ${
                    tierClass || "text-fg/80 hover:text-fg"
                  }`}
                >
                  <span className="truncate">{uploaderLabel}</span>
                  {isVerifiedUploader && (
                    <BadgeCheck className="size-3.5 shrink-0 text-brand" aria-label="Đã xác thực" />
                  )}
                  {tierBadge && <span className="shrink-0 text-[10px] opacity-85">· {tierBadge}</span>}
                </Link>
              ) : (
                <span className={`inline-flex min-w-0 items-center gap-1 ${tierClass || "text-fg/80"}`}>
                  <span className="truncate">{uploaderLabel}</span>
                  {isVerifiedUploader && (
                    <BadgeCheck className="size-3.5 shrink-0 text-brand" aria-label="Đã xác thực" />
                  )}
                </span>
              )}

              <span
                className={`inline-flex shrink-0 items-center gap-1 font-semibold ${
                  totalReactions > 0 ? "text-brand" : "text-muted"
                }`}
                title={`${likeCount.toLocaleString("vi-VN")} thích / ${dislikeCount.toLocaleString("vi-VN")} không thích`}
              >
                <ThumbsUp className="size-3" />
                <span className="tabular-nums">{likePct}%</span>
              </span>
            </div>

            <div className="flex items-center justify-between gap-1.5 text-[10.5px] text-muted/85">
              <span className="truncate">{publishedLabel}</span>
              <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                <Eye className="size-3" />
                <span>{formatCompactViews(video.viewCount ?? 0)}</span>
              </span>
            </div>
          </div>
        </div>
      )}
    </article>
  );
}

export const AdultVideoCard = memo(AdultVideoCardInner);
