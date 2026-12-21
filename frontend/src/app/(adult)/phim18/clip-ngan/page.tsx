"use client";

import type Hls from "hls.js";
import {
  ArrowLeft,
  BadgeCheck,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Heart,
  MessageCircle,
  Send,
  Volume2,
  VolumeX,
} from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type WheelEvent as ReactWheelEvent,
} from "react";

import { AvatarWithFrame } from "@/components/ui/AvatarWithFrame";
import {
  getAdultPlaybackStream,
  listAdultComments,
  listAdultReels,
  postAdultComment,
  rewriteAdultProxyUrl,
  toggleAdultReaction,
} from "@/lib/adult-api";
import type { AdultComment, AdultVideoItem } from "@/lib/adult-types";
import { resolveNameTierClass, resolveRankBadgeLabel } from "@/lib/name-tier";
import { useVerticalReelDrag } from "@/lib/use-vertical-reel-drag";

const WHEEL_THRESHOLD = 55;
const WHEEL_COOLDOWN_MS = 350;
const WHEEL_IDLE_RESET_MS = 240;

export default function AdultReelsPage() {
  return (
    <Suspense
      fallback={
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black md:bg-canvas">
          <div className="h-[100dvh] w-screen animate-pulse bg-surface md:aspect-[9/16] md:h-[min(88dvh,820px)] md:w-auto md:rounded-3xl" />
        </div>
      }
    >
      <AdultReelsFeed />
    </Suspense>
  );
}

function AdultReelsFeed() {
  const searchParams = useSearchParams();
  const initialSlug = searchParams.get("slug")?.trim() || "";

  const [reels, setReels] = useState<AdultVideoItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [loading, setLoading] = useState(true);
  const [commentOpen, setCommentOpen] = useState(false);
  const [comments, setComments] = useState<AdultComment[]>([]);
  const [commentInput, setCommentInput] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);

  const videoStageRef = useRef<HTMLDivElement | null>(null);
  const prevIndexRef = useRef(0);
  const wheelAccumRef = useRef(0);
  const wheelLastAtRef = useRef(0);
  const wheelCooldownUntilRef = useRef(0);
  const nextCursorRef = useRef<string | null>(null);
  const loadingMoreRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Khoa cuon trang nen va an thanh bottom nav tren mobile khi mo Reels toan man hinh.
  useEffect(() => {
    const root = document.documentElement;
    root.classList.add("player-fs-lock");
    return () => {
      root.classList.remove("player-fs-lock");
    };
  }, []);

  const loadMoreReels = useCallback(async (cursorOverride?: string | null) => {
    const cursor = cursorOverride ?? nextCursorRef.current;
    if (!cursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const res = await listAdultReels({ cursor, size: 20 });
      if (!mountedRef.current) return;
      setReels((prev) => {
        const seen = new Set(prev.map((item) => String(item.id)));
        const extra = res.items.filter((item) => !seen.has(String(item.id)));
        return extra.length > 0 ? [...prev, ...extra] : prev;
      });
      const upcomingCursor = res.nextCursor && res.nextCursor !== cursor ? res.nextCursor : null;
      nextCursorRef.current = upcomingCursor;
      setNextCursor(upcomingCursor);
    } catch {
      // Giu nguyen nextCursor de nguoi dung co the thu tai lai khi vuot tiep.
    } finally {
      loadingMoreRef.current = false;
      if (mountedRef.current) setLoadingMore(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const res = await listAdultReels({ page: 1, size: 20 });
        if (cancelled) return;
        const upcomingCursor = res.nextCursor ?? null;
        nextCursorRef.current = upcomingCursor;
        setReels(res.items);
        setNextCursor(upcomingCursor);
        if (initialSlug) {
          const idx = res.items.findIndex((item) => item.slug === initialSlug);
          if (idx >= 0) {
            prevIndexRef.current = idx;
            setActiveIndex(idx);
            if (idx >= res.items.length - 4 && upcomingCursor) {
              void loadMoreReels(upcomingCursor);
            }
          }
        }
      } catch {
        if (!cancelled) {
          nextCursorRef.current = null;
          setReels([]);
          setNextCursor(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [initialSlug, loadMoreReels]);

  const activeReel = reels[activeIndex] ?? null;
  const prevReel = activeIndex > 0 ? reels[activeIndex - 1] : null;
  const nextReel = activeIndex < reels.length - 1 ? reels[activeIndex + 1] : null;
  const prevReelPoster = prevReel?.posterUrl ? rewriteAdultProxyUrl(prevReel.posterUrl) : "";
  const nextReelPoster = nextReel?.posterUrl ? rewriteAdultProxyUrl(nextReel.posterUrl) : "";
  const activeUploaderChannelKey = activeReel
    ? activeReel.uploaderHandle?.trim() || activeReel.uploaderUserId?.trim() || ""
    : "";
  const activeUploaderHandle = activeReel?.uploaderHandle?.trim() || "";
  const activeUploaderDisplayName =
    activeReel?.uploaderName?.trim() ||
    (activeUploaderHandle ? `@${activeUploaderHandle}` : "Nhà sáng tạo 18+");
  const activeUploaderTierClass = resolveNameTierClass(activeReel?.uploaderNameTier);
  const activeUploaderRankBadge = resolveRankBadgeLabel(activeReel?.uploaderNameTier);

  const goPrev = useCallback(() => {
    setActiveIndex((idx) => Math.max(0, idx - 1));
    setCommentOpen(false);
  }, []);

  const goNext = useCallback(() => {
    const nextIdx = Math.min(Math.max(0, reels.length - 1), activeIndex + 1);
    if (nextCursorRef.current && nextIdx >= reels.length - 4) {
      void loadMoreReels();
    }
    setActiveIndex(nextIdx);
    setCommentOpen(false);
  }, [activeIndex, loadMoreReels, reels.length]);

  // Chay hieu ung truot doc GPU 1 khung duy nhat khi chuyen clip (ton trong prefers-reduced-motion).
  useEffect(() => {
    const prevIdx = prevIndexRef.current;
    prevIndexRef.current = activeIndex;
    if (prevIdx === activeIndex) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    const stage = videoStageRef.current;
    if (!stage || typeof stage.animate !== "function") return;
    const fromY = activeIndex > prevIdx ? "18%" : "-18%";
    const anim = stage.animate(
      [
        { transform: `translate3d(0, ${fromY}, 0)`, opacity: 0.65 },
        { transform: "translate3d(0, 0, 0)", opacity: 1 },
      ],
      {
        duration: 220,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
        fill: "none",
      },
    );
    return () => anim.cancel();
  }, [activeIndex]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        goNext();
      } else if (event.key === "Escape" && commentOpen) {
        event.preventDefault();
        setCommentOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [commentOpen, goNext, goPrev]);

  useEffect(() => {
    if (!commentOpen || !activeReel) return;
    let cancelled = false;
    void listAdultComments(activeReel.slug)
      .then((list) => {
        if (!cancelled) setComments(list);
      })
      .catch(() => {
        if (!cancelled) setComments([]);
      });
    return () => {
      cancelled = true;
    };
  }, [activeReel, commentOpen]);

  const {
    containerRef: dragContainerRef,
    currentRef: dragCurrentRef,
    nextPreviewRef,
    prevPreviewRef,
    dragHandlers,
  } = useVerticalReelDrag({
    canNext: activeIndex < reels.length - 1,
    canPrev: activeIndex > 0,
    disabled: commentOpen,
    ignoreSelector: "[data-reel-no-swipe]",
    onNext: goNext,
    onPrev: goPrev,
  });

  const handleWheel = useCallback(
    (event: ReactWheelEvent<HTMLDivElement>) => {
      if (commentOpen) return;
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.closest("[data-reel-no-swipe]") ||
          target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const scale = event.deltaMode === 1 ? 20 : event.deltaMode === 2 ? 400 : 1;
      const dy = event.deltaY * scale;
      if (!Number.isFinite(dy) || dy === 0) return;

      const now = Date.now();
      if (now < wheelCooldownUntilRef.current) {
        wheelAccumRef.current = 0;
        return;
      }
      if (
        now - wheelLastAtRef.current > WHEEL_IDLE_RESET_MS ||
        (wheelAccumRef.current > 0 && dy < 0) ||
        (wheelAccumRef.current < 0 && dy > 0)
      ) {
        wheelAccumRef.current = 0;
      }

      wheelLastAtRef.current = now;
      wheelAccumRef.current += dy;

      if (wheelAccumRef.current >= WHEEL_THRESHOLD) {
        wheelAccumRef.current = 0;
        wheelCooldownUntilRef.current = now + WHEEL_COOLDOWN_MS;
        goNext();
      } else if (wheelAccumRef.current <= -WHEEL_THRESHOLD) {
        wheelAccumRef.current = 0;
        wheelCooldownUntilRef.current = now + WHEEL_COOLDOWN_MS;
        goPrev();
      }
    },
    [commentOpen, goNext, goPrev],
  );

  const handleToggleReaction = useCallback(
    async (action: "like" | "favorite") => {
      if (!activeReel) return;
      try {
        const res = await toggleAdultReaction(activeReel.slug, action);
        setReels((prev) =>
          prev.map((item) =>
            item.slug === activeReel.slug
              ? {
                  ...item,
                  isLiked: res.liked ?? item.isLiked,
                  isFavorited: res.favorited ?? item.isFavorited,
                  likeCount: res.likeCount ?? item.likeCount,
                }
              : item,
          ),
        );
      } catch {
        // Bo qua loi tam thoi.
      }
    },
    [activeReel],
  );

  const handlePostComment = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!activeReel || !commentInput.trim() || commentBusy) return;
      setCommentBusy(true);
      try {
        const created = await postAdultComment(activeReel.slug, commentInput.trim());
        setComments((prev) => [created, ...prev]);
        setCommentInput("");
      } catch {
        // Bo qua loi gui binh luan.
      } finally {
        setCommentBusy(false);
      }
    },
    [activeReel, commentBusy, commentInput],
  );

  if (loading) {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black md:bg-canvas">
        <div className="h-[100dvh] w-screen animate-pulse bg-surface md:aspect-[9/16] md:h-[min(88dvh,820px)] md:w-auto md:rounded-3xl" />
      </div>
    );
  }

  if (reels.length === 0) {
    return (
      <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black px-4 md:bg-canvas">
        <div className="motion-fade-up w-full max-w-md rounded-3xl border border-border bg-surface/90 p-8 text-center shadow-2xl backdrop-blur-xl">
          <h1 className="text-base font-bold text-fg">Chưa có Reels 18+</h1>
          <p className="mt-2 text-xs text-muted">
            Hãy quay lại sau hoặc tải lên Reels của bạn trong mục Đăng video.
          </p>
          <div className="mt-5 flex items-center justify-center gap-2.5">
            <Link
              href="/phim18"
              className="motion-btn inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-border bg-canvas/80 px-4 text-xs font-semibold text-fg hover:bg-surface-hover"
            >
              <ArrowLeft className="size-3.5" />
              <span>Quay lại</span>
            </Link>
            <Link
              href="/phim18/dang-video"
              className="motion-btn inline-flex h-10 items-center justify-center rounded-full bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white shadow-lg shadow-blue-600/25 hover:brightness-110"
            >
              Đăng Reels ngay
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      onWheel={handleWheel}
      className="fixed inset-0 z-[70] flex items-center justify-center gap-4 overflow-hidden bg-black select-none md:bg-canvas/95 md:px-6"
    >
      <div
        ref={dragContainerRef}
        {...dragHandlers}
        style={{ touchAction: "none" }}
        className="relative h-[100dvh] w-screen cursor-grab overflow-hidden bg-black pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] active:cursor-grabbing md:aspect-[9/16] md:h-[min(88dvh,820px)] md:w-auto md:rounded-3xl md:border md:border-border md:pt-0 md:pb-0 md:shadow-2xl"
      >
        {/* Anh preview clip truoc do (chi anh poster, khong tai video cho den khi tha tay) */}
        <div
          ref={prevPreviewRef}
          aria-hidden="true"
          style={{ transform: "translate3d(0, -100%, 0)", opacity: 0 }}
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black"
        >
          {prevReelPoster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={prevReelPoster}
              alt=""
              className="h-full w-full object-contain opacity-95"
            />
          ) : (
            prevReel && (
              <div className="px-6 text-center text-sm font-semibold text-white/80">
                {prevReel.title}
              </div>
            )
          )}
        </div>

        {/* Anh preview clip ke tiep (chi anh poster, khi tha tay moi chuyen video) */}
        <div
          ref={nextPreviewRef}
          aria-hidden="true"
          style={{ transform: "translate3d(0, 100%, 0)", opacity: 0 }}
          className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-black"
        >
          {nextReelPoster ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={nextReelPoster}
              alt=""
              className="h-full w-full object-contain opacity-95"
            />
          ) : (
            nextReel && (
              <div className="px-6 text-center text-sm font-semibold text-white/80">
                {nextReel.title}
              </div>
            )
          )}
        </div>

        {/* Lop hien tai bam sat 1:1 theo ngon tay / chuot */}
        <div
          ref={dragCurrentRef}
          style={{ transform: "translate3d(0, 0, 0)" }}
          className="relative z-10 h-full w-full will-change-transform"
        >
        {/* Header thoat ve trang /phim18 va dem so clip */}
        <header
          data-reel-no-swipe="true"
          className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between bg-gradient-to-b from-black/75 via-black/30 to-transparent px-3 pb-6 pt-[max(0.75rem,env(safe-area-inset-top))]"
        >
          <Link
            href="/phim18"
            data-reel-no-swipe="true"
            aria-label="Quay lại Phim 18+"
            className="motion-btn pointer-events-auto grid size-11 place-items-center rounded-full bg-black/55 text-white backdrop-blur-sm hover:bg-black/80"
          >
            <ArrowLeft className="size-5" />
          </Link>
          <span className="motion-pop-in pointer-events-auto rounded-full bg-black/55 px-3 py-1 font-mono text-[11px] font-semibold text-white/90 backdrop-blur-sm md:hidden">
            {activeIndex + 1}/{reels.length}
            {loadingMore ? "…" : nextCursor ? "+" : ""}
          </span>
        </header>

        {/* San khau 1 video duy nhat de chuyen clip muot bang Web Animation */}
        <div
          ref={videoStageRef}
          style={{ touchAction: "pan-x" }}
          className="h-full w-full"
        >
          {activeReel && (
            <ReelSlidePlayer
              key={String(activeReel.id)}
              video={activeReel}
              active
              muted={muted}
            />
          )}
        </div>

        {/* Lop thong tin phia duoi va nut dieu khien ben phai */}
        {activeReel && (
          <>
            <div className="pointer-events-none absolute inset-x-0 bottom-0 h-48 bg-gradient-to-t from-black/95 via-black/50 to-transparent" />
            <div
              data-reel-no-swipe="true"
              className="motion-fade-up absolute bottom-[max(1rem,env(safe-area-inset-bottom))] left-4 right-16 z-10 space-y-2 md:bottom-4"
            >
              {activeUploaderChannelKey ? (
                <Link
                  href={`/phim18/kenh/${encodeURIComponent(activeUploaderChannelKey)}`}
                  data-reel-no-swipe="true"
                  className="motion-btn group inline-flex max-w-full items-center gap-2.5 rounded-full py-0.5 pr-2 hover:bg-white/10"
                >
                  <AvatarWithFrame
                    src={rewriteAdultProxyUrl(activeReel.uploaderAvatarUrl) || null}
                    alt={activeUploaderDisplayName}
                    fallbackText={activeUploaderDisplayName}
                    size={36}
                    circleClassName="ring-white/40"
                  />
                  <span className="min-w-0 leading-tight">
                    <span className="flex items-center gap-1">
                      <span
                        className={`truncate text-xs group-hover:underline ${
                          activeUploaderTierClass || "font-bold text-white"
                        }`}
                      >
                        {activeUploaderDisplayName}
                      </span>
                      {activeReel.trustedUploader === true && (
                        <BadgeCheck
                          className="size-3.5 shrink-0 text-sky-400"
                          aria-label="Đã xác thực"
                        />
                      )}
                      {activeUploaderRankBadge && (
                        <span className="shrink-0 rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white/90">
                          {activeUploaderRankBadge}
                        </span>
                      )}
                    </span>
                    {activeUploaderHandle && (
                      <span className="block truncate text-[11px] font-medium text-white/80">
                        @{activeUploaderHandle}
                      </span>
                    )}
                  </span>
                </Link>
              ) : (
                <div className="inline-flex max-w-full items-center gap-2.5">
                  <AvatarWithFrame
                    src={rewriteAdultProxyUrl(activeReel.uploaderAvatarUrl) || null}
                    alt={activeUploaderDisplayName}
                    fallbackText={activeUploaderDisplayName}
                    size={36}
                    circleClassName="ring-white/30"
                  />
                  <span className="flex min-w-0 items-center gap-1">
                    <span
                      className={`truncate text-xs ${
                        activeUploaderTierClass || "font-bold text-white"
                      }`}
                    >
                      {activeUploaderDisplayName}
                    </span>
                    {activeReel.trustedUploader === true && (
                      <BadgeCheck
                        className="size-3.5 shrink-0 text-sky-400"
                        aria-label="Đã xác thực"
                      />
                    )}
                    {activeUploaderRankBadge && (
                      <span className="shrink-0 rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-white/90">
                        {activeUploaderRankBadge}
                      </span>
                    )}
                  </span>
                </div>
              )}
              <h1 className="line-clamp-2 text-sm font-bold text-white">{activeReel.title}</h1>
            </div>

            <div
              data-reel-no-swipe="true"
              className="absolute bottom-[max(1rem,env(safe-area-inset-bottom))] right-3 z-10 flex flex-col items-center gap-3 md:bottom-4"
            >
              <button
                type="button"
                data-reel-no-swipe="true"
                aria-label={muted ? "Bật âm thanh" : "Tắt âm thanh"}
                onClick={() => setMuted((m) => !m)}
                className="motion-btn grid size-11 place-items-center rounded-full bg-black/65 text-white backdrop-blur-sm hover:bg-black"
              >
                {muted ? <VolumeX className="size-4" /> : <Volume2 className="size-4" />}
              </button>

              <button
                type="button"
                data-reel-no-swipe="true"
                aria-label="Thích"
                onClick={() => void handleToggleReaction("like")}
                className={`motion-btn flex flex-col items-center gap-0.5 text-[10px] font-bold ${
                  activeReel.isLiked ? "text-rose-400" : "text-white"
                }`}
              >
                <span className="grid size-11 place-items-center rounded-full bg-black/65 backdrop-blur-sm">
                  <Heart className="size-4" />
                </span>
                <span>{activeReel.likeCount ?? 0}</span>
              </button>

              <button
                type="button"
                data-reel-no-swipe="true"
                aria-label="Lưu Reels"
                onClick={() => void handleToggleReaction("favorite")}
                className={`motion-btn flex flex-col items-center gap-0.5 text-[10px] font-bold ${
                  activeReel.isFavorited ? "text-amber-300" : "text-white"
                }`}
              >
                <span className="grid size-11 place-items-center rounded-full bg-black/65 backdrop-blur-sm">
                  <Bookmark className="size-4" />
                </span>
                <span>Lưu</span>
              </button>

              <button
                type="button"
                data-reel-no-swipe="true"
                aria-label="Bình luận"
                onClick={() => setCommentOpen((prev) => !prev)}
                className="motion-btn flex flex-col items-center gap-0.5 text-[10px] font-bold text-white"
              >
                <span className="grid size-11 place-items-center rounded-full bg-black/65 backdrop-blur-sm">
                  <MessageCircle className="size-4" />
                </span>
                <span>{activeReel.commentCount ?? comments.length}</span>
              </button>
            </div>
          </>
        )}
        </div>
      </div>

      {/* Nut chuyen Reels tren desktop */}
      <div className="hidden items-center gap-2 md:flex md:flex-col">
        <button
          type="button"
          disabled={activeIndex <= 0}
          onClick={goPrev}
          aria-label="Reels trước"
          className="motion-btn grid size-10 place-items-center rounded-full border border-border bg-surface text-fg hover:border-sky-400/50 hover:bg-surface-hover disabled:opacity-35"
        >
          <ChevronUp className="size-5" />
        </button>
        <span className="font-mono text-xs text-muted">
          {activeIndex + 1}/{reels.length}
          {loadingMore ? "…" : nextCursor ? "+" : ""}
        </span>
        <button
          type="button"
          disabled={activeIndex >= reels.length - 1}
          onClick={goNext}
          aria-label="Reels tiếp theo"
          className="motion-btn grid size-10 place-items-center rounded-full border border-border bg-surface text-fg hover:border-sky-400/50 hover:bg-surface-hover disabled:opacity-35"
        >
          <ChevronDown className="size-5" />
        </button>
      </div>

      {commentOpen && activeReel && (
        <>
          <button
            type="button"
            data-reel-no-swipe="true"
            aria-label="Đóng bình luận"
            onClick={() => setCommentOpen(false)}
            className="fixed inset-0 z-[75] bg-black/55 backdrop-blur-[1px] md:hidden"
          />
          <aside
            data-reel-no-swipe="true"
            className="motion-pop-in fixed inset-x-0 bottom-0 z-[80] flex max-h-[70dvh] w-full flex-col rounded-t-2xl border-t border-border bg-surface/95 p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-2xl backdrop-blur-xl md:static md:inset-auto md:z-auto md:h-[420px] md:max-h-none md:max-w-sm md:rounded-3xl md:border md:pb-4"
          >
            <div className="mx-auto mb-2.5 h-1 w-10 shrink-0 rounded-full bg-white/25 md:hidden" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-fg">
                Bình luận Reels
              </h2>
              <button
                type="button"
                data-reel-no-swipe="true"
                onClick={() => setCommentOpen(false)}
                className="motion-btn text-xs text-muted hover:text-fg"
              >
                Đóng
              </button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {comments.length === 0 ? (
                <p className="text-xs text-muted">Chưa có bình luận nào.</p>
              ) : (
                comments.map((c) => (
                  <div key={String(c.id)} className="rounded-xl border border-border bg-canvas/70 p-2.5">
                    <p className={`text-[11px] ${resolveNameTierClass(c.nameTier) || "font-semibold text-fg"}`}>
                      {c.userName}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">{c.content}</p>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={handlePostComment} className="mt-3 flex gap-2">
              <input
                type="text"
                value={commentInput}
                onChange={(e) => setCommentInput(e.target.value)}
                placeholder="Viết bình luận..."
                className="h-9 min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
              />
              <button
                type="submit"
                aria-label="Gửi bình luận"
                disabled={commentBusy || !commentInput.trim()}
                className="motion-btn grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 text-white disabled:opacity-50"
              >
                <Send className="size-3.5" />
              </button>
            </form>
          </aside>
        </>
      )}
    </div>
  );
}

function ReelSlidePlayer({
  video,
  active,
  muted,
}: {
  video: AdultVideoItem;
  active: boolean;
  muted: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [streamUrl, setStreamUrl] = useState<string>(video.hlsMasterUrl || "");

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void getAdultPlaybackStream(video.slug)
      .then((res) => {
        if (!cancelled && res.streamUrl) setStreamUrl(res.streamUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [active, video.slug]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !streamUrl) return;
    let cancelled = false;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (streamUrl.includes(".m3u8")) {
      if (el.canPlayType("application/vnd.apple.mpegurl") !== "") {
        el.src = streamUrl;
      } else {
        void import("hls.js")
          .then(({ default: Hls }) => {
            if (cancelled) return;
            if (Hls.isSupported()) {
              const hls = new Hls({ maxBufferLength: 15 });
              hlsRef.current = hls;
              hls.loadSource(streamUrl);
              hls.attachMedia(el);
            } else {
              el.src = streamUrl;
            }
          })
          .catch(() => {
            if (!cancelled) {
              el.src = streamUrl;
            }
          });
      }
    } else {
      el.src = streamUrl;
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      el.pause();
      el.removeAttribute("src");
      el.load();
    };
  }, [streamUrl]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = muted;
    if (active) {
      void el.play().catch(() => undefined);
    } else {
      el.pause();
      el.currentTime = 0;
    }
  }, [active, muted, streamUrl]);

  return (
    <video
      ref={videoRef}
      poster={video.posterUrl || video.thumbUrl || undefined}
      loop
      playsInline
      muted={muted}
      className="h-full w-full bg-black object-contain"
    />
  );
}
