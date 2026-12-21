"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Flame, Heart, MessageSquare, Sparkles, Trophy, Zap } from "lucide-react";

import type { HomeMoviePools } from "@/components/movie/DynamicHomeClient";
import { Thumb } from "@/components/movie/Thumb";
import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import { AvatarWithFrame, RoleBadgePill, resolveAvatarBadge } from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import { ChevronRightIcon } from "@/components/ui/icons";
import { useHealedMovieImages } from "@/lib/library";
import { movieInfoHref } from "@/lib/movie-routes";
import { useDragScroll } from "@/lib/useDragScroll";

interface HighlightCommentItem {
  id: string;
  provider: string;
  slug: string;
  movieName: string;
  authorName: string;
  authorColor: string;
  authorAvatarUrl: string | null;
  authorBadge: string | null;
  authorUserId?: string | null;
  authorHandle?: string | null;
  avatarCrop?: ImageCropBox | null;
  text: string;
  likeCount: number;
  createdAt: string;
  posterUrl: string;
}

interface HighlightMovieItem {
  provider: string;
  slug: string;
  name: string;
  posterUrl: string;
  commentCount: number;
  likeCount: number;
  avgRating: number;
  totalViews: number;
}

interface HighlightGenreItem {
  slug: string;
  name: string;
  count: number;
}

interface CommunityHighlightsPayload {
  topComments: HighlightCommentItem[];
  latestComments: HighlightCommentItem[];
  mostDiscussed: HighlightMovieItem[];
  mostLiked: HighlightMovieItem[];
  hotGenres: HighlightGenreItem[];
}

const GENRE_PILL_TONES = [
  "bg-[#3b5bdb] text-white",
  "bg-[#0ca678] text-white",
  "bg-[#7048e8] text-white",
  "bg-[#d97706] text-white",
  "bg-[#0891b2] text-white",
];

/**
 * Khoi noi bat cong dong tren trang chu (Anh 3):
 * Top Binh Luan, Soi Noi Nhat, Yeu Thich Nhat, The Loai Hot va Binh Luan Moi (100% du lieu that).
 */
export function CommunityHighlightsSection({
  pools,
  title,
}: {
  pools: HomeMoviePools;
  title?: string;
}) {
  const [data, setData] = useState<CommunityHighlightsPayload | null>(null);
  const topStripRef = useRef<HTMLDivElement>(null);
  const { isDragging, dragHandlers } = useDragScroll(topStripRef);
  const { resolveHealed, requestHeal } = useHealedMovieImages();

  useEffect(() => {
    let cancelled = false;
    fetch("/api/community/highlights", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { data?: CommunityHighlightsPayload } | null) => {
        if (!cancelled && json?.data) {
          setData(json.data);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const catalogGenres = useMemo(() => {
    const counts = new Map<string, { slug: string; name: string; count: number }>();
    const allLists = [
      pools.trending,
      pools.latest,
      pools["phim-bo"],
      pools["phim-le"],
    ];
    for (const list of allLists) {
      for (const m of list ?? []) {
        for (const cat of m.categories ?? []) {
          if (!cat?.slug || !cat?.name) continue;
          const key = cat.slug.trim().toLowerCase();
          const cur = counts.get(key) ?? { slug: key, name: cat.name.trim(), count: 0 };
          cur.count += 1;
          counts.set(key, cur);
        }
      }
    }
    return [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 5);
  }, [pools]);

  const effectiveGenres = useMemo(() => {
    const fromBackend = data?.hotGenres ?? [];
    return fromBackend.length >= 3 ? fromBackend.slice(0, 5) : catalogGenres;
  }, [data?.hotGenres, catalogGenres]);

  const topComments = data?.topComments ?? [];
  const latestComments = data?.latestComments ?? [];
  const mostDiscussed = data?.mostDiscussed ?? [];
  const mostLiked = data?.mostLiked ?? [];

  const hasAnyContent =
    topComments.length > 0 ||
    latestComments.length > 0 ||
    mostDiscussed.length > 0 ||
    mostLiked.length > 0 ||
    effectiveGenres.length > 0;

  if (!hasAnyContent) return null;

  return (
    <section
      aria-label={title || "Cộng đồng & Xếp hạng nổi bật"}
      className="seasonal-snow-cap midnight-section-surface relative overflow-hidden rounded-2xl border border-border bg-surface/75 backdrop-blur-md"
    >
      {/* Phan 1: TOP BINH LUAN */}
      <div className="border-b border-border/80 p-4 sm:p-5">
        <div className="mb-3.5 flex items-center justify-between gap-2">
          <h2 className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-fg sm:text-sm">
            <Trophy className="size-4 text-amber-400" />
            <span>{title?.trim() || "Top Bình Luận"}</span>
          </h2>
          {topComments.length > 1 && (
            <button
              type="button"
              onClick={() => {
                const el = topStripRef.current;
                if (el) el.scrollBy({ left: Math.max(260, el.clientWidth * 0.65), behavior: "smooth" });
              }}
              aria-label="Xem thêm bình luận nổi bật"
              className="grid size-7 place-items-center rounded-full border border-border bg-chip text-fg transition hover:border-brand/50 hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <ChevronRightIcon width={14} height={14} />
            </button>
          )}
        </div>

        {topComments.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border/80 bg-canvas/35 px-4 py-5 text-center text-xs text-muted">
            Chưa có bình luận nổi bật — hãy để lại cảm nhận hoặc thả tim bình luận trong trang phim!
          </p>
        ) : (
          <div
            ref={topStripRef}
            onPointerDown={dragHandlers.onPointerDown}
            onClickCapture={dragHandlers.onClickCapture}
            onDragStart={dragHandlers.onDragStart}
            className={`no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto pb-1 select-none ${
              isDragging ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            {topComments.map((item) => {
              const badge = resolveAvatarBadge({ badge: item.authorBadge });
              const href = movieInfoHref(item.slug, item.provider);
              const healed = resolveHealed(item.provider, item.slug);
              const safePoster = healed?.posterUrl || healed?.thumbUrl || item.posterUrl || "";
              const hasAuthorProfile = Boolean(item.authorUserId?.trim() || item.authorHandle?.trim());
              return (
                <div
                  key={item.id}
                  className="group relative flex min-w-[260px] max-w-[300px] shrink-0 snap-start flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-canvas/65 p-3.5 transition hover:border-brand/55 sm:min-w-[250px] sm:flex-1"
                >
                  {safePoster && (
                    <div className="pointer-events-none absolute inset-0 opacity-20">
                      <Thumb
                        src={safePoster}
                        fallbackSrc={healed?.thumbUrl ?? null}
                        alt=""
                        sizes="260px"
                        hideEmptyText
                        onExhausted={() => requestHeal({ slug: item.slug, provider: item.provider })}
                        className="blur-[4px]"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-canvas via-canvas/75 to-canvas/60" />
                    </div>
                  )}

                  <div className="relative z-10 flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {hasAuthorProfile ? (
                          <UserActionPopover
                            userId={item.authorUserId}
                            handle={item.authorHandle}
                            displayName={item.authorName}
                            avatarUrl={item.authorAvatarUrl}
                            avatarCrop={item.avatarCrop}
                            fallbackColor={item.authorColor}
                            badge={badge}
                            triggerClassName="flex min-w-0 items-center gap-2 rounded-full hover:opacity-90"
                          >
                            <AvatarWithFrame
                              src={item.authorAvatarUrl}
                              alt={item.authorName}
                              fallbackText={item.authorName}
                              fallbackColor={item.authorColor}
                              badge={badge}
                              crop={item.avatarCrop}
                              size={30}
                            />
                            <span className="min-w-0">
                              <span className="flex items-center gap-1">
                                <span className="truncate text-xs font-bold text-fg group-hover:text-brand">
                                  {item.authorName}
                                </span>
                                {badge && <RoleBadgePill badge={badge} size="xs" />}
                              </span>
                              <span className="block truncate text-[10px] text-muted">{item.movieName}</span>
                            </span>
                          </UserActionPopover>
                        ) : (
                          <>
                            <AvatarWithFrame
                              src={item.authorAvatarUrl}
                              alt={item.authorName}
                              fallbackText={item.authorName}
                              fallbackColor={item.authorColor}
                              badge={badge}
                              crop={item.avatarCrop}
                              size={30}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1">
                                <span className="truncate text-xs font-bold text-fg group-hover:text-brand">
                                  {item.authorName}
                                </span>
                                {badge && <RoleBadgePill badge={badge} size="xs" />}
                              </div>
                              <p className="truncate text-[10px] text-muted">{item.movieName}</p>
                            </div>
                          </>
                        )}
                      </div>
                      <Link
                        href={href}
                        draggable={false}
                        className="mt-2.5 block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                      >
                        <p className="line-clamp-2 text-xs leading-relaxed text-fg/90">
                          {item.text}
                        </p>
                      </Link>
                    </div>

                    {safePoster && (
                      <Link
                        href={href}
                        draggable={false}
                        aria-label={`Xem ${item.movieName}`}
                        className="relative h-14 w-10 shrink-0 overflow-hidden rounded-md border border-white/15 bg-surface-strong shadow"
                      >
                        <Thumb
                          src={safePoster}
                          fallbackSrc={healed?.thumbUrl ?? null}
                          alt={item.movieName}
                          sizes="48px"
                          expectedAspect="portrait"
                          hideEmptyText
                          onExhausted={() => requestHeal({ slug: item.slug, provider: item.provider })}
                        />
                      </Link>
                    )}
                  </div>

                  <Link
                    href={href}
                    draggable={false}
                    className="relative z-10 mt-3 flex items-center gap-3 text-[11px] text-muted hover:text-fg"
                  >
                    <span className="inline-flex items-center gap-1">
                      <Heart className="size-3 text-rose-400" />
                      {item.likeCount}
                    </span>
                    <span className="inline-flex items-center gap-1 truncate">
                      <MessageSquare className="size-3" />
                      Xem phim
                    </span>
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Phan 2: 4 cot Responsive (Mobile 1 cot -> Tablet 2 cot -> Desktop/TV 4 cot) */}
      <div className="grid grid-cols-1 divide-y divide-border/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0 xl:grid-cols-4">
        {/* Cot 1: SOI NOI NHAT */}
        <div className="p-4 sm:p-5">
          <h3 className="mb-3 inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-fg">
            <Flame className="size-4 text-amber-400" />
            <span>Sôi Nổi Nhất</span>
          </h3>
          {mostDiscussed.length === 0 ? (
            <p className="text-xs text-muted">Chưa có thống kê thảo luận.</p>
          ) : (
            <ol className="space-y-2.5">
              {mostDiscussed.map((m, idx) => {
                const href = movieInfoHref(m.slug, m.provider);
                const healed = resolveHealed(m.provider, m.slug);
                const poster = healed?.posterUrl || healed?.thumbUrl || m.posterUrl || "";
                return (
                  <li key={`${m.provider}:${m.slug}`}>
                    <Link
                      href={href}
                      className="group flex items-center gap-2.5 rounded-lg p-1 transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <span className="w-4 shrink-0 font-mono text-xs font-bold text-muted">
                        {idx + 1}.
                      </span>
                      <div className="relative h-9 w-6 shrink-0 overflow-hidden rounded bg-surface-strong">
                        {poster && (
                          <Thumb
                            src={poster}
                            fallbackSrc={healed?.thumbUrl ?? null}
                            alt={m.name}
                            sizes="32px"
                            expectedAspect="portrait"
                            hideEmptyText
                            onExhausted={() => requestHeal({ slug: m.slug, provider: m.provider })}
                          />
                        )}
                      </div>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg group-hover:text-brand">
                        {m.name}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
          <Link
            href="/kham-pha"
            className="mt-3 inline-block text-xs font-medium text-muted transition hover:text-brand"
          >
            Xem thêm
          </Link>
        </div>

        {/* Cot 2: YEU THICH NHAT */}
        <div className="p-4 sm:p-5">
          <h3 className="mb-3 inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-fg">
            <Heart className="size-4 text-amber-400" />
            <span>Yêu Thích Nhất</span>
          </h3>
          {mostLiked.length === 0 ? (
            <p className="text-xs text-muted">Chưa có phim được đánh giá/thích.</p>
          ) : (
            <ol className="space-y-2.5">
              {mostLiked.map((m, idx) => {
                const href = movieInfoHref(m.slug, m.provider);
                const healed = resolveHealed(m.provider, m.slug);
                const poster = healed?.posterUrl || healed?.thumbUrl || m.posterUrl || "";
                return (
                  <li key={`${m.provider}:${m.slug}`}>
                    <Link
                      href={href}
                      className="group flex items-center gap-2.5 rounded-lg p-1 transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <span className="w-4 shrink-0 font-mono text-xs font-bold text-muted">
                        {idx + 1}.
                      </span>
                      <div className="relative h-9 w-6 shrink-0 overflow-hidden rounded bg-surface-strong">
                        {poster && (
                          <Thumb
                            src={poster}
                            fallbackSrc={healed?.thumbUrl ?? null}
                            alt={m.name}
                            sizes="32px"
                            expectedAspect="portrait"
                            hideEmptyText
                            onExhausted={() => requestHeal({ slug: m.slug, provider: m.provider })}
                          />
                        )}
                      </div>
                      <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg group-hover:text-brand">
                        {m.name}
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
          <Link
            href="/kham-pha"
            className="mt-3 inline-block text-xs font-medium text-muted transition hover:text-brand"
          >
            Xem thêm
          </Link>
        </div>

        {/* Cot 3: THE LOAI HOT */}
        <div className="p-4 sm:p-5 sm:border-t xl:border-t-0">
          <h3 className="mb-3 inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-fg">
            <Sparkles className="size-4 text-amber-400" />
            <span>Thể Loại Hot</span>
          </h3>
          {effectiveGenres.length === 0 ? (
            <p className="text-xs text-muted">Chưa có dữ liệu thể loại.</p>
          ) : (
            <ol className="space-y-2.5">
              {effectiveGenres.map((g, idx) => (
                <li key={g.slug} className="flex items-center gap-2.5">
                  <span className="w-4 shrink-0 font-mono text-xs font-bold text-muted">
                    {idx + 1}.
                  </span>
                  <Link
                    href={`/the-loai/${encodeURIComponent(g.slug)}`}
                    className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-semibold shadow-xs transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${
                      GENRE_PILL_TONES[idx % GENRE_PILL_TONES.length]
                    }`}
                  >
                    {g.name}
                  </Link>
                </li>
              ))}
            </ol>
          )}
          <Link
            href="/duyet"
            className="mt-3 inline-block text-xs font-medium text-muted transition hover:text-brand"
          >
            Xem thêm
          </Link>
        </div>

        {/* Cot 4: BINH LUAN MOI */}
        <div className="p-4 sm:p-5 sm:border-t xl:border-t-0">
          <h3 className="mb-3 inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-fg">
            <Zap className="size-4 text-amber-400" />
            <span>Bình Luận Mới</span>
          </h3>
          {latestComments.length === 0 ? (
            <p className="text-xs text-muted">Chưa có bình luận mới gần đây.</p>
          ) : (
            <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
              {latestComments.map((c) => {
                const badge = resolveAvatarBadge({ badge: c.authorBadge });
                const href = movieInfoHref(c.slug, c.provider);
                const hasAuthorProfile = Boolean(c.authorUserId?.trim() || c.authorHandle?.trim());
                return (
                  <div
                    key={c.id}
                    className="flex items-start gap-2.5 rounded-xl border border-border/70 bg-canvas/55 p-2.5 transition hover:border-brand/45"
                  >
                    {hasAuthorProfile ? (
                      <UserActionPopover
                        userId={c.authorUserId}
                        handle={c.authorHandle}
                        displayName={c.authorName}
                        avatarUrl={c.authorAvatarUrl}
                        avatarCrop={c.avatarCrop}
                        fallbackColor={c.authorColor}
                        badge={badge}
                        triggerClassName="shrink-0 rounded-full hover:opacity-90"
                      >
                        <AvatarWithFrame
                          src={c.authorAvatarUrl}
                          alt={c.authorName}
                          fallbackText={c.authorName}
                          fallbackColor={c.authorColor}
                          badge={badge}
                          crop={c.avatarCrop}
                          size={28}
                        />
                      </UserActionPopover>
                    ) : (
                      <AvatarWithFrame
                        src={c.authorAvatarUrl}
                        alt={c.authorName}
                        fallbackText={c.authorName}
                        fallbackColor={c.authorColor}
                        badge={badge}
                        crop={c.avatarCrop}
                        size={28}
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-xs leading-snug text-fg/90">
                        {hasAuthorProfile ? (
                          <UserActionPopover
                            userId={c.authorUserId}
                            handle={c.authorHandle}
                            displayName={c.authorName}
                            avatarUrl={c.authorAvatarUrl}
                            avatarCrop={c.avatarCrop}
                            fallbackColor={c.authorColor}
                            badge={badge}
                            triggerClassName="mr-1 inline font-bold text-fg hover:underline"
                          >
                            <span>{c.authorName}</span>
                          </UserActionPopover>
                        ) : (
                          <span className="mr-1 font-bold text-fg">{c.authorName}</span>
                        )}
                        <Link href={href} className="text-muted hover:text-fg">
                          {c.text}
                        </Link>
                      </p>
                      <Link
                        href={href}
                        className="mt-1 block truncate text-[11px] font-medium text-brand/90 hover:underline"
                      >
                        ▶ {c.movieName}
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
