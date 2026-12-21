"use client";

import Link from "next/link";
import { memo, useMemo, type ReactNode } from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { SaveButton } from "@/components/library/SaveButton";
import { Thumb } from "@/components/movie/Thumb";
import { PlayIcon } from "@/components/ui/icons";
import {
  badgeLabel,
  getBestMovieImage,
  getFallbackMovieImage,
  relativeTime,
} from "@/lib/format";
import { movieInfoHref, watchEpisodeHref } from "@/lib/movie-routes";
import type { MovieSummary } from "@/lib/types";

export type MovieCardVariant = "landscape" | "portrait" | "featured-portrait" | "short";

interface MovieCardProps {
  movie: MovieSummary;
  /** Nguon dang xem, gan vao link de trang chi tiet doc dung nguon. */
  provider?: string;
  /** Uu tien tai anh cho vai card dau tien de cai thien LCP. */
  priority?: boolean;
  /** Dong phu thay cho dong thoi gian cap nhat, vi du "Dang xem tap 5". */
  footnote?: string;
  /** Nut phu hien o goc duoi the, vi du nut xoa khoi thu vien. */
  action?: ReactNode;
  /** Bien the khung hinh: ngang 16:9, doc 2:3, hoac doc noi bat co thu hang. */
  variant?: MovieCardVariant;
  /** Thu hang hien thi o goc duoi trai cho bien the featured-portrait. */
  rank?: number;
  /** Nhan de cu ngan o muc Top 10 (tooltip). */
  rankNote?: string | null;
  /** Phan tram tien do xem (1..99) de hien vong tron SVG goc tren phai. */
  progressPercent?: number | null;
  /** Mo thang trang xem tap dau tien thay vi trang gioi thieu (dung cho Phim Ngan). */
  directWatch?: boolean;
  /** Goi khi ca anh chinh va du phong deu loi de khoi phuc snapshot tu nguon. */
  onImageExhausted?: () => void;
}

const RING_RADIUS = 15;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

const SIZES_BY_VARIANT: Record<MovieCardVariant, string> = {
  landscape: "(max-width: 640px) 100vw, (max-width: 1024px) 50vw, (max-width: 1536px) 33vw, 25vw",
  portrait: "(max-width: 640px) 45vw, (max-width: 1024px) 25vw, 185px",
  "featured-portrait": "(max-width: 640px) 55vw, (max-width: 1024px) 30vw, 240px",
  short: "(max-width: 640px) 45vw, (max-width: 1024px) 25vw, (max-width: 1536px) 20vw, 185px",
};

function resolveAudioKind(lang?: string): "sub" | "dub" | "voiceover" | null {
  const raw = (lang ?? "").trim().toLowerCase();
  if (!raw) return null;
  if (raw.includes("lồng tiếng") || raw.includes("long tieng")) return "dub";
  if (raw.includes("thuyết minh") || raw.includes("thuyet minh")) return "voiceover";
  if (raw.includes("vietsub") || raw.includes("phụ đề") || raw.includes("phu de")) return "sub";
  return null;
}

function resolveAudioShort(lang?: string): string | null {
  const kind = resolveAudioKind(lang);
  if (kind === "sub") return "PĐ.";
  if (kind === "dub") return "LT.";
  if (kind === "voiceover") return "TM.";
  return lang?.trim() || null;
}

/**
 * The phim OTT Dark Cinematic voi 4 bien the (landscape, portrait, featured-portrait, short).
 * Khong gan video preview tren trang chinh (preview chi giu lai tren /phim18).
 */
function MovieCardInner({
  movie,
  provider,
  priority = false,
  footnote,
  action,
  variant = "portrait",
  rank,
  rankNote,
  progressPercent,
  directWatch = false,
  onImageExhausted,
}: MovieCardProps) {
  const runtime = useOptionalSiteRuntime();
  const source = provider ?? movie.provider;
  const movieOverride = runtime?.movieOverrides[`${source}:${movie.slug}`];
  const displayName = movieOverride?.customTitle?.trim() || movie.name;
  const customPoster = movieOverride?.customPoster?.trim() || null;

  const safeSlug = movie.slug?.trim();
  const infoHref = safeSlug ? movieInfoHref(safeSlug, source) : "/phimhay";
  const href =
    directWatch && safeSlug
      ? watchEpisodeHref({ slug: safeSlug, episodeSlug: "tap-1", provider: source })
      : infoHref;

  const isShort = variant === "short";
  const isPortrait = variant === "portrait" || variant === "featured-portrait" || isShort;
  const isFeatured = variant === "featured-portrait";
  const imageVariant = isShort ? "portrait" : variant;
  const defaultImage = getBestMovieImage(movie, imageVariant);
  const imageSrc = customPoster || defaultImage;
  const fallbackSrc = customPoster ? defaultImage : getFallbackMovieImage(movie, imageVariant);

  const badge = movieOverride?.badge?.trim() || badgeLabel(movie);
  const rawScore = movie.tmdb?.voteAverage ?? movie.imdb?.voteAverage ?? 0;
  const scoreText = rawScore > 0 ? rawScore.toFixed(1) : null;
  const durationText = movie.time?.trim() || null;
  const countryName = movie.countries?.[0]?.name?.trim() || null;
  const hasProgress =
    typeof progressPercent === "number" &&
    Number.isFinite(progressPercent) &&
    progressPercent >= 1 &&
    progressPercent <= 99;
  const clampedProgress = hasProgress ? Math.round(progressPercent) : 0;
  const trimmedLang = movie.lang?.trim() || "";
  const audioKind = resolveAudioKind(trimmedLang);
  const updated = footnote ?? relativeTime(movie.modifiedAt, runtime?.nowMs);

  const effectiveMovie: MovieSummary = useMemo(
    () =>
      displayName !== movie.name || customPoster
        ? {
            ...movie,
            name: displayName,
            posterUrl: customPoster || movie.posterUrl,
            thumbUrl: customPoster || movie.thumbUrl,
          }
        : movie,
    [customPoster, displayName, movie],
  );

  const isTop10Architectural = isFeatured && rank !== undefined;
  const showBottomLeftDuration =
    !isTop10Architectural && rank === undefined && !movieOverride?.hidden && Boolean(durationText);
  const normBadge = badge?.trim().toLowerCase() ?? "";
  const normDuration = durationText?.trim().toLowerCase() ?? "";
  // Tranh lap lai chuoi thoi luong (vd "97 phut") o ca goc trai va goc phai poster.
  const badgeDuplicatesDuration =
    showBottomLeftDuration &&
    Boolean(normBadge && normDuration) &&
    (normBadge === normDuration || normBadge.includes(normDuration));
  const showBottomRightBadge = Boolean(badge) && !badgeDuplicatesDuration;

  const top10AudioShort = isTop10Architectural ? resolveAudioShort(trimmedLang) : null;
  const top10PosterPill = useMemo(() => {
    if (!isTop10Architectural) return null;
    if (top10AudioShort && badge) {
      return badge.toLowerCase().includes(top10AudioShort.toLowerCase())
        ? badge
        : `${top10AudioShort} ${badge}`;
    }
    return badge || trimmedLang || null;
  }, [badge, isTop10Architectural, top10AudioShort, trimmedLang]);

  const top3FrameTone =
    rank === 1
      ? "border-amber-400/70 shadow-lg shadow-amber-500/20"
      : rank === 2
        ? "border-slate-300/50 shadow-lg shadow-slate-400/10"
        : rank === 3
          ? "border-amber-700/60 shadow-lg shadow-amber-800/15"
          : "border-brand/35 shadow-lg shadow-brand/10";
  const cardFrameClass = isTop10Architectural
    ? `${top3FrameTone} hover:border-brand/85 group-hover:shadow-xl group-hover:shadow-brand/25`
    : "border-border hover:border-brand/55 group-hover:shadow-xl group-hover:shadow-black/50";
  const posterAspectClass = isFeatured
    ? "aspect-[2/3]"
    : isShort
      ? "aspect-[4/5]"
      : isPortrait
        ? "aspect-[2/3]"
        : "aspect-video";

  const articleClass = isTop10Architectural
    ? "motion-card seasonal-movie-card group flex h-full flex-col transition-transform duration-200 ease-[var(--ease-out)]"
    : `motion-card seasonal-movie-card group flex h-full flex-col overflow-hidden rounded-[var(--ux-radius-card,0.3125rem)] border bg-surface transition-[transform,border-color,box-shadow] duration-200 ease-[var(--ease-out)] ${cardFrameClass}`;

  const posterClass = isTop10Architectural
    ? `relative w-full shrink-0 overflow-hidden rounded-[var(--ux-radius-card,0.3125rem)] border bg-surface-strong/40 top10-chamfer transition-[border-color,box-shadow] duration-200 ease-[var(--ease-out)] ${cardFrameClass} ${posterAspectClass}`
    : `relative w-full shrink-0 overflow-hidden bg-surface-strong/40 ${posterAspectClass}`;

  return (
    <article className={articleClass}>
      <div className={posterClass}>
        {isTop10Architectural && rank <= 3 && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] ${
              rank === 1
                ? "bg-gradient-to-r from-amber-200 via-amber-400 to-transparent"
                : rank === 2
                  ? "bg-gradient-to-r from-white/80 via-slate-300 to-transparent"
                  : "bg-gradient-to-r from-amber-500/80 via-orange-400/50 to-transparent"
            }`}
          />
        )}

        <Thumb
          src={imageSrc}
          fallbackSrc={fallbackSrc}
          alt={displayName}
          priority={priority}
          objectPosition={isPortrait ? "top" : "center"}
          expectedAspect={isPortrait ? "portrait" : "landscape"}
          onExhausted={onImageExhausted}
          sizes={SIZES_BY_VARIANT[variant]}
          className="transition-transform duration-500 ease-[var(--ease-out)] group-hover:scale-105"
        />

        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/15 to-transparent opacity-75 transition-opacity duration-300 ease-[var(--ease-out)] group-hover:opacity-95"
        />

        <Link
          href={href}
          tabIndex={-1}
          aria-hidden="true"
          className="absolute inset-0"
        />

        {/* Nut Play nho noi o giua khi hover */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 grid size-11 -translate-x-1/2 -translate-y-1/2 scale-90 place-items-center rounded-full bg-gradient-to-r from-sky-400 to-blue-600 text-white opacity-0 shadow-[0_0_20px_rgba(37,99,235,0.6)] transition-[transform,opacity] duration-300 ease-[var(--ease-out)] group-hover:scale-100 group-hover:opacity-100"
        >
          <PlayIcon width={20} height={20} />
        </span>

        {movieOverride?.hidden && (
          <span className="pointer-events-none absolute bottom-2 left-2.5 z-10 rounded bg-red-600/85 px-1.5 py-0.5 text-[10px] font-bold text-white">
            Đang ẩn
          </span>
        )}

        {movie.quality && (
          <span className="pointer-events-none absolute left-2 top-2 rounded-[4px] bg-gradient-to-r from-sky-400 to-blue-600 px-1.5 py-[3px] text-[10px] font-bold leading-none uppercase tracking-wider text-white shadow-sm shadow-blue-500/30">
            {movie.quality}
          </span>
        )}

        {hasProgress ? (
          <div className="absolute right-2 top-2 z-10 flex items-center gap-1.5">
            <SaveButton movie={effectiveMovie} className="!opacity-100" />
            <div
              role="progressbar"
              aria-valuenow={clampedProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Đã xem ${clampedProgress}%`}
              className="pointer-events-none relative grid size-9 shrink-0 place-items-center rounded-full bg-black/75 backdrop-blur-sm sm:size-[38px]"
            >
              <svg
                viewBox="0 0 36 36"
                aria-hidden="true"
                className="absolute inset-0 size-full -rotate-90"
              >
                <circle
                  cx="18"
                  cy="18"
                  r={RING_RADIUS}
                  fill="none"
                  stroke="rgba(255,255,255,0.2)"
                  strokeWidth="2.8"
                />
                <circle
                  cx="18"
                  cy="18"
                  r={RING_RADIUS}
                  fill="none"
                  className="stroke-brand"
                  strokeWidth="2.8"
                  strokeLinecap="round"
                  strokeDasharray={RING_CIRCUMFERENCE}
                  strokeDashoffset={RING_CIRCUMFERENCE * (1 - clampedProgress / 100)}
                />
              </svg>
              <span className="relative text-[9px] font-bold leading-none tabular-nums text-white sm:text-[10px]">
                {clampedProgress}%
              </span>
            </div>
          </div>
        ) : (
          <SaveButton movie={effectiveMovie} className="absolute right-2.5 top-2.5" />
        )}

        {rank !== undefined && !isTop10Architectural && (
          <span
            aria-label={`Hạng ${rank}`}
            className="pointer-events-none absolute bottom-1.5 left-2.5 select-none font-serif text-4xl font-black leading-none tracking-tighter text-brand drop-shadow-[0_3px_10px_rgba(0,0,0,0.95)] sm:text-5xl"
          >
            {rank}
          </span>
        )}

        {showBottomLeftDuration && durationText && (
          <span className="pointer-events-none absolute bottom-2 left-2 rounded-[4px] border border-white/10 bg-black/75 px-1.5 py-0.5 text-[10px] font-medium leading-tight tabular-nums text-white/95 backdrop-blur-sm">
            {durationText}
          </span>
        )}

        {!isTop10Architectural && (scoreText || showBottomRightBadge) && (
          <div className="pointer-events-none absolute bottom-2 right-2 flex max-w-[65%] items-center gap-1">
            {showBottomRightBadge && badge && (
              <span className="midnight-poster-badge truncate rounded-[4px] border border-white/15 bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold leading-tight text-white backdrop-blur-sm">
                {badge}
              </span>
            )}
            {scoreText && (
              <span className="shrink-0 rounded-[4px] border border-amber-400/25 bg-black/80 px-1.5 py-0.5 text-[10px] font-bold leading-tight tabular-nums text-amber-400 backdrop-blur-sm">
                ★ {scoreText}
              </span>
            )}
          </div>
        )}

        {isTop10Architectural && top10PosterPill && (
          <span className="midnight-poster-badge pointer-events-none absolute bottom-2 left-1/2 max-w-[calc(100%-1rem)] -translate-x-1/2 truncate rounded-[5px] border border-white/15 bg-black/80 px-2.5 py-0.5 text-[10px] font-semibold leading-tight text-white backdrop-blur-sm">
            {top10PosterPill}
          </span>
        )}
      </div>

      <div
        className={
          isTop10Architectural
            ? "flex flex-1 items-start gap-2.5 px-0.5 pb-1 pt-3"
            : "flex flex-1 items-start gap-2.5 p-2.5"
        }
      >
        {isTop10Architectural && (
          <span
            aria-label={`Hạng ${rank}`}
            title={rankNote || undefined}
            className="shrink-0 select-none pt-0.5 pr-0.5 text-[42px] font-black italic leading-none tracking-tighter tabular-nums text-brand drop-shadow-[0_2px_10px_rgba(0,0,0,0.45)] transition-transform duration-300 ease-[var(--ease-out)] group-hover:scale-105 sm:text-[48px]"
          >
            {rank}
          </span>
        )}
        <div className="flex min-w-0 flex-1 flex-col self-stretch">
          <h3 className="line-clamp-2-title text-sm font-bold leading-5 text-fg transition-colors duration-200 group-hover:text-brand">
            <Link href={href}>{displayName}</Link>
          </h3>

          {movie.originName && (
            <p className="mt-0.5 truncate text-xs italic text-muted">{movie.originName}</p>
          )}

          {isTop10Architectural ? (
            (movie.year || badge) && (
              <div
                className="mt-auto flex flex-wrap items-center gap-x-1.5 gap-y-0.5 pt-1.5 text-[11px] leading-tight text-muted"
                suppressHydrationWarning
              >
                {movie.year && <span className="tabular-nums">{movie.year}</span>}
                {movie.year && badge && <span aria-hidden="true">·</span>}
                {badge && <span className="truncate font-medium text-fg/90">{badge}</span>}
              </div>
            )
          ) : (
            <div
              className="mt-auto space-y-1 pt-1.5 text-[11px] leading-tight text-muted/85"
              suppressHydrationWarning
            >
              {(movie.year || scoreText || countryName) && (
                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                  {movie.year && <span className="tabular-nums">{movie.year}</span>}
                  {scoreText && (
                    <span className="font-semibold tabular-nums text-amber-400">★ {scoreText}</span>
                  )}
                  {countryName && (
                    <span className="inline-flex items-center rounded-[4px] border border-border/80 bg-surface-strong/70 px-1.5 py-[1px] text-[10px] font-medium leading-tight text-muted">
                      {countryName}
                    </span>
                  )}
                </div>
              )}
              {(trimmedLang || updated) && (
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  {trimmedLang ? (
                    <span data-lang-kind={audioKind ?? undefined} className="midnight-lang-pill shrink-0">
                      {trimmedLang}
                    </span>
                  ) : (
                    <span />
                  )}
                  {updated && (
                    <span className="truncate text-muted/75">{updated}</span>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {action && <div className="shrink-0">{action}</div>}
      </div>
    </article>
  );
}

export const MovieCard = memo(MovieCardInner);
