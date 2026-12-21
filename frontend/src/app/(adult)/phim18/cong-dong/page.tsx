"use client";

import {
  ChevronLeft,
  ChevronRight,
  CornerDownRight,
  Heart,
  ImagePlus,
  Loader2,
  MessageCircle,
  MessageSquare,
  Send,
  Trash2,
  Video,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import {
  AdultApiError,
  addAdultCommunityComment,
  createAdultCommunityPost,
  deleteAdultCommunityComment,
  deleteAdultCommunityPost,
  likeAdultCommunityPost,
  listAdultCommunityComments,
  listAdultCommunityPosts,
  rewriteAdultProxyUrl,
  uploadAdultCommunityImage,
} from "@/lib/adult-api";
import type { AdultCommunityComment, AdultCommunityPost } from "@/lib/adult-types";
import { resolveNameTierClass, resolveRankBadgeLabel } from "@/lib/name-tier";
import "@/components/social/telegram-chat.css";

const POSTS_PAGE_SIZE = 20;
const MAX_IMAGES = 10;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ACCEPTED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);

interface PendingImage {
  localId: string;
  file: File;
  previewUrl: string;
  uploadedUrl: string | null;
  uploading: boolean;
  error: string | null;
}

interface LightboxState {
  images: string[];
  index: number;
}

function isModRole(role?: string | null): boolean {
  const clean = String(role ?? "").trim().toLowerCase();
  return clean === "mod" || clean === "moderator" || clean === "admin";
}

function formatPostTime(iso: string): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  const diffSec = Math.floor((Date.now() - ts) / 1000);
  if (diffSec < 60) return "Vừa xong";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} phút trước`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} giờ trước`;
  return new Date(ts).toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function CommunityAuthorBadges({
  vipActive,
  communityRole,
  rankBadge,
}: {
  vipActive?: boolean;
  communityRole?: string | null;
  rankBadge?: string | null;
}) {
  const mod = isModRole(communityRole);
  return (
    <>
      {vipActive && (
        <span className="vip-badge-supervip shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-black leading-none tracking-wider">
          SUPERVIP
        </span>
      )}
      {mod && <RoleBadgePill badge="mod" size="xs" />}
      {rankBadge && (
        <span className="shrink-0 rounded-full border border-border bg-canvas px-1.5 py-0.5 text-[9px] font-bold leading-none text-fg">
          {rankBadge}
        </span>
      )}
    </>
  );
}

/**
 * Bo cuc gallery kieu Facebook:
 * - 1 anh: 1 anh lon bo tron
 * - 2 anh: luoi 2 cot bang nhau
 * - 3 anh: 1 anh lon ben trai + 2 anh xep chong ben phai
 * - 4+ anh: 1 anh lon ben trai + 3 anh xep chong ben phai, overlay +N tren o thu 4
 */
function PostImageCollage({
  images,
  onOpen,
}: {
  images: string[];
  onOpen: (index: number) => void;
}) {
  if (images.length === 0) return null;

  if (images.length === 1) {
    return (
      <button
        type="button"
        onClick={() => onOpen(0)}
        className="group relative block w-full overflow-hidden rounded-2xl border border-border/70 bg-black/40 focus-visible:outline-2 focus-visible:outline-brand"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={images[0]}
          alt="Ảnh bài viết"
          loading="lazy"
          className="max-h-[480px] w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
        />
      </button>
    );
  }

  if (images.length === 2) {
    return (
      <div className="grid aspect-[16/10] w-full grid-cols-2 gap-1 overflow-hidden rounded-2xl border border-border/70 bg-black/40">
        {images.slice(0, 2).map((src, idx) => (
          <button
            key={`${src}-${idx}`}
            type="button"
            onClick={() => onOpen(idx)}
            className="group relative h-full w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-brand"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`Ảnh ${idx + 1}`}
              loading="lazy"
              className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          </button>
        ))}
      </div>
    );
  }

  if (images.length === 3) {
    return (
      <div className="grid aspect-[16/10] w-full grid-cols-3 grid-rows-2 gap-1 overflow-hidden rounded-2xl border border-border/70 bg-black/40">
        <button
          type="button"
          onClick={() => onOpen(0)}
          className="group relative col-span-2 row-span-2 h-full w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-brand"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={images[0]}
            alt="Ảnh 1"
            loading="lazy"
            className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        </button>
        {[1, 2].map((idx) => (
          <button
            key={`${images[idx]}-${idx}`}
            type="button"
            onClick={() => onOpen(idx)}
            className="group relative h-full w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-brand"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={images[idx]}
              alt={`Ảnh ${idx + 1}`}
              loading="lazy"
              className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
          </button>
        ))}
      </div>
    );
  }

  // 4+ anh: 1 anh lon ben trai (2 cot x 3 hang) + 3 anh xep chong ben phai
  const extraCount = images.length - 4;
  return (
    <div className="grid aspect-[4/3] max-h-[520px] w-full grid-cols-3 grid-rows-3 gap-1 overflow-hidden rounded-2xl border border-border/70 bg-black/40">
      <button
        type="button"
        onClick={() => onOpen(0)}
        className="group relative col-span-2 row-span-3 h-full w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-brand"
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={images[0]}
          alt="Ảnh 1"
          loading="lazy"
          className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
      </button>
      {[1, 2, 3].map((idx) => {
        const showMore = idx === 3 && extraCount > 0;
        return (
          <button
            key={`${images[idx]}-${idx}`}
            type="button"
            onClick={() => onOpen(idx)}
            className="group relative h-full w-full overflow-hidden focus-visible:outline-2 focus-visible:outline-brand"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={images[idx]}
              alt={`Ảnh ${idx + 1}`}
              loading="lazy"
              className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
            />
            {showMore && (
              <span className="absolute inset-0 grid place-items-center bg-black/60 text-xl font-black text-white backdrop-blur-[1px] transition group-hover:bg-black/50 sm:text-2xl">
                +{extraCount}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function ImageLightbox({
  state,
  onClose,
  onChangeIndex,
}: {
  state: LightboxState;
  onClose: () => void;
  onChangeIndex: (next: number) => void;
}) {
  const [zoomed, setZoomed] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const total = state.images.length;
  const current = state.images[state.index] ?? state.images[0];

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowLeft" && total > 1) {
        setZoomed(false);
        onChangeIndex((state.index - 1 + total) % total);
      } else if (event.key === "ArrowRight" && total > 1) {
        setZoomed(false);
        onChangeIndex((state.index + 1) % total);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onChangeIndex, onClose, state.index, total]);

  const navigate = useCallback(
    (next: number) => {
      setZoomed(false);
      onChangeIndex(next);
    },
    [onChangeIndex],
  );

  const handleTouchStart = useCallback((event: ReactTouchEvent<HTMLDivElement>) => {
    touchStartX.current = event.touches[0]?.clientX ?? null;
  }, []);

  const handleTouchEnd = useCallback(
    (event: ReactTouchEvent<HTMLDivElement>) => {
      if (touchStartX.current === null || total <= 1) return;
      const endX = event.changedTouches[0]?.clientX ?? touchStartX.current;
      const delta = endX - touchStartX.current;
      touchStartX.current = null;
      if (Math.abs(delta) < 48) return;
      if (delta > 0) {
        navigate((state.index - 1 + total) % total);
      } else {
        navigate((state.index + 1) % total);
      }
    },
    [navigate, state.index, total],
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh bài viết"
      className="fixed inset-0 z-[140] flex flex-col bg-black/95 backdrop-blur-md"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 text-white">
        <span className="rounded-full bg-white/10 px-3 py-1 text-xs font-bold tabular-nums">
          {state.index + 1} / {total}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoomed((prev) => !prev)}
            aria-label={zoomed ? "Thu nhỏ" : "Phóng to"}
            className="grid size-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
          >
            {zoomed ? <ZoomOut className="size-4" /> : <ZoomIn className="size-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng xem ảnh"
            className="grid size-9 place-items-center rounded-full bg-white/10 text-white transition hover:bg-white/20"
          >
            <X className="size-5" />
          </button>
        </div>
      </div>

      <div
        className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto p-3 sm:p-6"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        {total > 1 && (
          <button
            type="button"
            aria-label="Ảnh trước"
            onClick={() => navigate((state.index - 1 + total) % total)}
            className="fixed left-3 top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white ring-1 ring-white/20 transition hover:bg-black/85 sm:left-5"
          >
            <ChevronLeft className="size-5" />
          </button>
        )}

        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={current}
          alt={`Ảnh ${state.index + 1} trên ${total}`}
          onClick={() => setZoomed((prev) => !prev)}
          className={`max-h-[82dvh] max-w-full rounded-xl object-contain shadow-2xl transition-transform duration-200 ${
            zoomed ? "cursor-zoom-out scale-[1.8]" : "cursor-zoom-in scale-100"
          }`}
        />

        {total > 1 && (
          <button
            type="button"
            aria-label="Ảnh sau"
            onClick={() => navigate((state.index + 1) % total)}
            className="fixed right-3 top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/60 text-white ring-1 ring-white/20 transition hover:bg-black/85 sm:right-5"
          >
            <ChevronRight className="size-5" />
          </button>
        )}
      </div>

      {total > 1 && (
        <div className="no-scrollbar flex items-center justify-center gap-1.5 overflow-x-auto px-4 pb-4 pt-1">
          {state.images.map((src, idx) => (
            <button
              key={`${src}-thumb-${idx}`}
              type="button"
              onClick={() => navigate(idx)}
              className={`size-12 shrink-0 overflow-hidden rounded-lg border-2 transition ${
                idx === state.index
                  ? "border-brand opacity-100"
                  : "border-transparent opacity-55 hover:opacity-90"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src} alt="" className="size-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function PostCommentThread({
  postId,
  selfUserId,
  viewerIsMod,
  onCountChange,
}: {
  postId: string | number;
  selfUserId: string | null;
  viewerIsMod: boolean;
  onCountChange: (postId: string | number, count: number) => void;
}) {
  const [comments, setComments] = useState<AdultCommunityComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [body, setBody] = useState("");
  const [replyTo, setReplyTo] = useState<{ id: string | number; name: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      try {
        const list = await listAdultCommunityComments(postId);
        if (!cancelled) {
          setComments(list);
          setError(null);
          onCountChange(postId, list.length);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof AdultApiError ? err.message : "Không tải được bình luận.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [onCountChange, postId]);

  const { roots, repliesByParent } = useMemo(() => {
    const rootList: AdultCommunityComment[] = [];
    const replyMap = new Map<string, AdultCommunityComment[]>();
    for (const c of comments) {
      if (c.parentId !== null && c.parentId !== undefined && String(c.parentId).trim()) {
        const key = String(c.parentId);
        const existing = replyMap.get(key) ?? [];
        existing.push(c);
        replyMap.set(key, existing);
      } else {
        rootList.push(c);
      }
    }
    return { roots: rootList, repliesByParent: replyMap };
  }, [comments]);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = body.trim();
      if (!text || submitting) return;
      setSubmitting(true);
      setError(null);
      try {
        const created = await addAdultCommunityComment(postId, {
          body: text,
          parentId: replyTo ? replyTo.id : null,
        });
        setComments((prev) => {
          const next = [...prev, created];
          onCountChange(postId, next.length);
          return next;
        });
        setBody("");
        setReplyTo(null);
      } catch (err) {
        setError(err instanceof AdultApiError ? err.message : "Không gửi được bình luận.");
      } finally {
        setSubmitting(false);
      }
    },
    [body, onCountChange, postId, replyTo, submitting],
  );

  const handleDelete = useCallback(
    async (commentId: string | number) => {
      const key = String(commentId);
      if (deletingId) return;
      setDeletingId(key);
      try {
        const res = await deleteAdultCommunityComment(postId, commentId);
        setComments((prev) => {
          const next = prev.filter(
            (c) => String(c.id) !== key && String(c.parentId ?? "") !== key,
          );
          onCountChange(postId, typeof res.commentCount === "number" ? res.commentCount : next.length);
          return next;
        });
      } catch (err) {
        setError(err instanceof AdultApiError ? err.message : "Không xoá được bình luận.");
      } finally {
        setDeletingId(null);
      }
    },
    [deletingId, onCountChange, postId],
  );

  const renderComment = (comment: AdultCommunityComment, isReply: boolean) => {
    const canDel =
      Boolean(comment.canDelete) ||
      viewerIsMod ||
      Boolean(selfUserId && comment.userId === selfUserId);
    const badge = resolveAvatarBadge({
      vipActive: comment.vipActive,
      communityRole: comment.communityRole,
    });
    const roleLabel =
      comment.vipActive && isModRole(comment.communityRole) ? "SUPERVIP" : null;
    const rootIdForReply = isReply ? comment.parentId ?? comment.id : comment.id;

    return (
      <div
        key={String(comment.id)}
        className={`flex gap-2 ${isReply ? "ml-8 sm:ml-10" : ""}`}
      >
        <UserActionPopover
          adultMode
          userId={comment.userId}
          handle={comment.handle}
          displayName={comment.displayName}
          avatarUrl={rewriteAdultProxyUrl(comment.avatarUrl) || null}
          badge={badge}
          roleLabel={roleLabel}
          triggerClassName="mt-0.5 shrink-0 self-start rounded-full"
        >
          <AvatarWithFrame
            src={rewriteAdultProxyUrl(comment.avatarUrl) || null}
            alt={comment.displayName}
            fallbackText={comment.displayName}
            badge={badge}
            size={isReply ? 24 : 28}
          />
        </UserActionPopover>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="rounded-2xl border border-border/60 bg-canvas/85 px-3 py-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <UserActionPopover
                adultMode
                userId={comment.userId}
                handle={comment.handle}
                displayName={comment.displayName}
                avatarUrl={rewriteAdultProxyUrl(comment.avatarUrl) || null}
                badge={badge}
                roleLabel={roleLabel}
                triggerClassName="hover:opacity-85"
              >
                <span className="text-[11px] font-bold text-fg">{comment.displayName}</span>
              </UserActionPopover>
              <CommunityAuthorBadges
                vipActive={comment.vipActive}
                communityRole={comment.communityRole}
              />
            </div>
            <p className="mt-0.5 whitespace-pre-line break-words text-xs leading-relaxed text-fg/90">
              {comment.body}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 px-2 text-[10px] text-muted">
            <span>{formatPostTime(comment.createdAt)}</span>
            <button
              type="button"
              onClick={() => {
                setReplyTo({ id: rootIdForReply, name: comment.displayName });
                inputRef.current?.focus();
              }}
              className="inline-flex items-center gap-1 font-bold hover:text-brand"
            >
              <CornerDownRight className="size-3" />
              <span>Trả lời</span>
            </button>
            {canDel && (
              <button
                type="button"
                disabled={deletingId === String(comment.id)}
                onClick={() => void handleDelete(comment.id)}
                className="inline-flex items-center gap-1 font-bold text-rose-400/90 hover:text-rose-300 disabled:opacity-50"
              >
                <Trash2 className="size-2.5" />
                <span>Xoá</span>
              </button>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-3 border-t border-border/75 pt-3">
      {error && (
        <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] text-rose-300">
          {error}
        </p>
      )}

      {loading ? (
        <div className="space-y-2 py-1">
          <div className="h-10 animate-pulse rounded-2xl bg-canvas/70" />
          <div className="h-10 w-4/5 animate-pulse rounded-2xl bg-canvas/70" />
        </div>
      ) : roots.length === 0 ? (
        <p className="py-1 text-center text-[11px] text-muted">
          Chưa có bình luận nào. Hãy mở lời đầu tiên!
        </p>
      ) : (
        <div className="space-y-2.5">
          {roots.map((root) => {
            const replies = repliesByParent.get(String(root.id)) ?? [];
            return (
              <div key={String(root.id)} className="space-y-2">
                {renderComment(root, false)}
                {replies.map((reply) => renderComment(reply, true))}
              </div>
            );
          })}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-1.5 pt-1">
        {replyTo && (
          <div className="inline-flex items-center gap-1.5 rounded-full border border-brand/35 bg-brand/10 px-2.5 py-0.5 text-[10px] font-semibold text-brand">
            <span>Đang trả lời {replyTo.name}</span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              aria-label="Huỷ trả lời"
              className="hover:text-fg"
            >
              <X className="size-3" />
            </button>
          </div>
        )}
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            type="text"
            value={body}
            maxLength={1000}
            onChange={(e) => setBody(e.target.value)}
            placeholder={
              replyTo ? `Viết trả lời cho ${replyTo.name}...` : "Viết bình luận..."
            }
            className="h-9 min-w-0 flex-1 rounded-full border border-border bg-canvas/90 px-3.5 text-xs text-fg outline-none placeholder:text-muted focus:border-brand"
          />
          <button
            type="submit"
            disabled={submitting || !body.trim()}
            aria-label="Gửi bình luận"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-brand px-3.5 text-xs font-bold text-brand-fg transition hover:brightness-105 disabled:opacity-45"
          >
            <Send className="size-3.5" />
            <span className="hidden sm:inline">{submitting ? "..." : "Gửi"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AdultCommunityPage() {
  const { user, communityRole } = useViewerSession();
  const selfUserId = user?.id ?? null;
  const viewerIsMod = isModRole(communityRole);

  const [posts, setPosts] = useState<AdultCommunityPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);

  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [roomCode, setRoomCode] = useState("");
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingPostId, setDeletingPostId] = useState<string | null>(null);

  const [expandedComments, setExpandedComments] = useState<Record<string, boolean>>({});
  const [lightbox, setLightbox] = useState<LightboxState | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingRef = useRef<PendingImage[]>([]);

  useEffect(() => {
    pendingRef.current = pendingImages;
  }, [pendingImages]);

  useEffect(() => {
    return () => {
      for (const item of pendingRef.current) {
        URL.revokeObjectURL(item.previewUrl);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const list = await listAdultCommunityPosts({ limit: POSTS_PAGE_SIZE });
        if (!cancelled) {
          setPosts(list);
          setHasMore(list.length >= POSTS_PAGE_SIZE);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof AdultApiError ? err.message : "Không tải được bài viết cộng đồng.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleLoadMore = useCallback(async () => {
    if (loadingMore || posts.length === 0) return;
    const oldest = posts[posts.length - 1];
    setLoadingMore(true);
    try {
      const older = await listAdultCommunityPosts({
        limit: POSTS_PAGE_SIZE,
        beforeId: oldest.id,
      });
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => String(p.id)));
        const merged = [...prev];
        for (const item of older) {
          if (!seen.has(String(item.id))) merged.push(item);
        }
        return merged;
      });
      setHasMore(older.length >= POSTS_PAGE_SIZE);
    } catch (err) {
      setError(err instanceof AdultApiError ? err.message : "Không tải thêm được bài viết.");
    } finally {
      setLoadingMore(false);
    }
  }, [loadingMore, posts]);

  const handleSelectImages = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (files.length === 0) return;

    const currentCount = pendingRef.current.length;
    const remainingSlots = MAX_IMAGES - currentCount;
    if (remainingSlots <= 0) {
      setError(`Mỗi bài viết tối đa ${MAX_IMAGES} ảnh.`);
      return;
    }

    const accepted: PendingImage[] = [];
    let validationMsg: string | null = null;
    for (const file of files.slice(0, remainingSlots)) {
      if (!ACCEPTED_IMAGE_TYPES.has(file.type)) {
        validationMsg = "Chỉ chấp nhận ảnh JPEG, PNG, WEBP hoặc GIF.";
        continue;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        validationMsg = `Ảnh "${file.name}" vượt quá giới hạn 5MB.`;
        continue;
      }
      accepted.push({
        localId: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: URL.createObjectURL(file),
        uploadedUrl: null,
        uploading: true,
        error: null,
      });
    }
    if (files.length > remainingSlots) {
      validationMsg = `Mỗi bài viết tối đa ${MAX_IMAGES} ảnh. Một số ảnh dư đã bị bỏ qua.`;
    }
    if (validationMsg) setError(validationMsg);
    else setError(null);

    if (accepted.length === 0) return;
    setPendingImages((prev) => [...prev, ...accepted]);

    for (const item of accepted) {
      void uploadAdultCommunityImage(item.file)
        .then((res) => {
          setPendingImages((prev) =>
            prev.map((p) =>
              p.localId === item.localId
                ? { ...p, uploading: false, uploadedUrl: res.url, error: null }
                : p,
            ),
          );
        })
        .catch((err) => {
          setPendingImages((prev) =>
            prev.map((p) =>
              p.localId === item.localId
                ? {
                    ...p,
                    uploading: false,
                    error: err instanceof AdultApiError ? err.message : "Tải ảnh lỗi",
                  }
                : p,
            ),
          );
        });
    }
  }, []);

  const handleRemovePendingImage = useCallback((localId: string) => {
    setPendingImages((prev) => {
      const target = prev.find((p) => p.localId === localId);
      if (target) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((p) => p.localId !== localId);
    });
  }, []);

  const hasUploadingImages = pendingImages.some((p) => p.uploading);
  const uploadedUrls = pendingImages
    .map((p) => p.uploadedUrl)
    .filter((u): u is string => Boolean(u));

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (busy || hasUploadingImages) return;
      const cleanContent = content.trim();
      if (!cleanContent && uploadedUrls.length === 0) {
        setError("Vui lòng nhập nội dung hoặc đính kèm ít nhất 1 ảnh.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const created = await createAdultCommunityPost({
          title: title.trim() || undefined,
          content: cleanContent || undefined,
          roomCode: roomCode.trim() || undefined,
          images: uploadedUrls.length > 0 ? uploadedUrls : undefined,
        });
        setPosts((prev) => [created, ...prev]);
        setTitle("");
        setContent("");
        setRoomCode("");
        for (const item of pendingImages) {
          URL.revokeObjectURL(item.previewUrl);
        }
        setPendingImages([]);
      } catch (err) {
        setError(err instanceof AdultApiError ? err.message : "Không đăng được bài viết.");
      } finally {
        setBusy(false);
      }
    },
    [busy, content, hasUploadingImages, pendingImages, roomCode, title, uploadedUrls],
  );

  const handleLike = useCallback(async (id: string | number) => {
    try {
      const res = await likeAdultCommunityPost(id);
      setPosts((prev) =>
        prev.map((p) =>
          String(p.id) === String(id)
            ? { ...p, likeCount: res.likeCount, liked: res.liked }
            : p,
        ),
      );
    } catch {
      // Bo qua loi like tam thoi.
    }
  }, []);

  const handleDeletePost = useCallback(
    async (postId: string | number) => {
      const key = String(postId);
      if (deletingPostId) return;
      setDeletingPostId(key);
      try {
        await deleteAdultCommunityPost(postId);
        setPosts((prev) => prev.filter((p) => String(p.id) !== key));
      } catch (err) {
        setError(err instanceof AdultApiError ? err.message : "Không xoá được bài viết.");
      } finally {
        setDeletingPostId(null);
      }
    },
    [deletingPostId],
  );

  const toggleComments = useCallback((postId: string | number) => {
    const key = String(postId);
    setExpandedComments((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const handleCommentCountChange = useCallback(
    (postId: string | number, count: number) => {
      setPosts((prev) =>
        prev.map((p) =>
          String(p.id) === String(postId) ? { ...p, commentCount: count } : p,
        ),
      );
    },
    [],
  );

  const canPost =
    !busy &&
    !hasUploadingImages &&
    (content.trim().length > 0 || uploadedUrls.length > 0);

  return (
    <div className="tg-wallpaper mx-auto min-h-[calc(100dvh-2rem)] max-w-3xl space-y-5 rounded-3xl border border-border p-3 pb-[calc(6rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] sm:p-5">
      {/* Header */}
      <div className="tg-glass-header motion-fade-up px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand/20 text-brand">
            <MessageSquare className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-base font-extrabold text-fg sm:text-lg">
              Cộng đồng 18+
            </h1>
            <p className="truncate text-[11px] text-muted">
              Bảng tin ảnh, thảo luận &amp; rủ bạn xem chung · {posts.length} bài viết
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/phim18/ban-be"
            className="motion-btn inline-flex items-center gap-1.5 rounded-full border border-brand/45 bg-brand/15 px-3 py-1.5 text-[11px] font-bold text-brand hover:bg-brand/25"
          >
            <MessageSquare className="size-3.5" />
            <span className="hidden sm:inline">Chat &amp; Bạn bè 18+</span>
            <span className="sm:hidden">Bạn bè</span>
          </Link>
          <span className="hidden items-center gap-1.5 rounded-full border border-[var(--ux-mint)]/35 bg-[var(--ux-mint)]/12 px-2.5 py-1 text-[10px] font-bold text-[var(--ux-mint)] sm:inline-flex">
            <span className="motion-pulse-live size-2 rounded-full bg-[var(--ux-mint)]" />
            Live
          </span>
        </div>
      </div>

      {/* Composer kieu Facebook */}
      <form
        onSubmit={handleSubmit}
        className="tg-glass-composer motion-fade-up space-y-3 p-4 sm:p-5"
      >
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Tiêu đề ngắn (tuỳ chọn)..."
          className="h-10 w-full rounded-full border border-border bg-canvas/80 px-4 text-xs text-fg outline-none placeholder:text-muted focus:border-brand"
        />
        <textarea
          rows={3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Bạn đang nghĩ gì? Chia sẻ ảnh, cảm nhận hoặc rủ bạn xem chung..."
          className="w-full rounded-2xl border border-border bg-canvas/80 p-3.5 text-xs text-fg outline-none placeholder:text-muted focus:border-brand"
        />

        {/* Xem truoc anh da chon */}
        {pendingImages.length > 0 && (
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {pendingImages.map((img) => (
              <div
                key={img.localId}
                className="group relative aspect-square overflow-hidden rounded-xl border border-border bg-canvas"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={img.previewUrl}
                  alt="Xem trước ảnh"
                  className={`size-full object-cover transition ${
                    img.uploading ? "opacity-55 blur-[1px]" : ""
                  }`}
                />
                {img.uploading && (
                  <span className="absolute inset-0 grid place-items-center bg-black/35 text-white">
                    <Loader2 className="size-5 animate-spin" />
                  </span>
                )}
                {img.error && (
                  <span className="absolute inset-x-0 bottom-0 bg-rose-600/90 px-1 py-0.5 text-center text-[9px] font-bold text-white">
                    {img.error}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleRemovePendingImage(img.localId)}
                  aria-label="Gỡ ảnh"
                  className="absolute right-1 top-1 grid size-5 place-items-center rounded-full bg-black/75 text-white transition hover:bg-rose-600"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleSelectImages}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={pendingImages.length >= MAX_IMAGES}
              className="motion-btn inline-flex h-9 items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/12 px-3.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20 disabled:opacity-45"
            >
              <ImagePlus className="size-4" />
              <span>
                Thêm ảnh ({pendingImages.length}/{MAX_IMAGES})
              </span>
            </button>

            <input
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              placeholder="Mã phòng (VD: R18XYZ)"
              className="h-9 w-44 rounded-full border border-border bg-canvas/80 px-3.5 font-mono text-xs text-fg outline-none placeholder:text-muted focus:border-brand"
            />
          </div>

          <button
            type="submit"
            disabled={!canPost}
            className="motion-btn motion-sweep inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-5 text-xs font-bold text-brand-fg shadow-md disabled:opacity-45"
          >
            {busy || hasUploadingImages ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Send className="size-3.5" />
            )}
            <span>
              {hasUploadingImages ? "Đang tải ảnh..." : busy ? "Đang đăng..." : "Đăng bài"}
            </span>
          </button>
        </div>
      </form>

      {error && (
        <div className="motion-fade-up rounded-2xl border border-[var(--ux-danger)]/40 bg-[var(--ux-danger)]/10 p-3 text-xs text-[var(--ux-danger)]">
          {error}
        </div>
      )}

      {/* Feed bai viet */}
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, idx) => (
            <div key={idx} className="skeleton h-40 rounded-2xl" />
          ))}
        </div>
      ) : posts.length === 0 ? (
        <div className="motion-fade-up rounded-2xl border border-dashed border-border bg-surface/75 p-10 text-center text-xs text-muted">
          Chưa có bài viết cộng đồng nào. Hãy là người đầu tiên chia sẻ!
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post) => {
            const tierCls = resolveNameTierClass(post.nameTier);
            const rankBadge = resolveRankBadgeLabel(post.nameTier);
            const avatarBadge = resolveAvatarBadge({
              vipActive: post.vipActive,
              communityRole: post.communityRole,
            });
            const popoverRoleLabel =
              post.vipActive && isModRole(post.communityRole) ? "SUPERVIP" : null;
            const images = post.images ?? [];
            const canDelPost =
              Boolean(post.canDelete) ||
              viewerIsMod ||
              Boolean(selfUserId && post.userId === selfUserId);
            const isCommentsOpen = Boolean(expandedComments[String(post.id)]);

            return (
              <article
                key={String(post.id)}
                className="tg-bubble-in motion-msg-in motion-card space-y-3 p-4 sm:p-5"
              >
                {/* Header tac gia */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <UserActionPopover
                      adultMode
                      userId={post.userId}
                      handle={post.authorHandle}
                      displayName={post.authorName}
                      avatarUrl={rewriteAdultProxyUrl(post.authorAvatarUrl) || null}
                      badge={avatarBadge}
                      roleLabel={popoverRoleLabel}
                      triggerClassName="shrink-0 rounded-full hover:opacity-90"
                    >
                      <AvatarWithFrame
                        src={rewriteAdultProxyUrl(post.authorAvatarUrl) || null}
                        alt={post.authorName}
                        fallbackText={post.authorName}
                        badge={avatarBadge}
                        size={36}
                      />
                    </UserActionPopover>

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <UserActionPopover
                          adultMode
                          userId={post.userId}
                          handle={post.authorHandle}
                          displayName={post.authorName}
                          avatarUrl={rewriteAdultProxyUrl(post.authorAvatarUrl) || null}
                          badge={avatarBadge}
                          roleLabel={popoverRoleLabel}
                          triggerClassName="hover:opacity-85"
                        >
                          <span
                            className={`truncate text-xs sm:text-[13px] ${tierCls || "font-bold text-fg"}`}
                          >
                            {post.authorName}
                          </span>
                        </UserActionPopover>
                        <CommunityAuthorBadges
                          vipActive={post.vipActive}
                          communityRole={post.communityRole}
                          rankBadge={rankBadge}
                        />
                      </div>
                      <p className="text-[11px] text-muted">
                        {formatPostTime(post.createdAt)}
                        {post.authorHandle ? ` · @${post.authorHandle}` : ""}
                      </p>
                    </div>
                  </div>

                  {canDelPost && (
                    <button
                      type="button"
                      disabled={deletingPostId === String(post.id)}
                      onClick={() => void handleDeletePost(post.id)}
                      title="Xoá bài viết"
                      aria-label="Xoá bài viết"
                      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-rose-500/35 bg-rose-500/10 px-2.5 py-1 text-[10px] font-bold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="size-3" />
                      <span className="hidden sm:inline">Xoá bài</span>
                    </button>
                  )}
                </div>

                {/* Noi dung */}
                {post.title && <h2 className="text-sm font-bold text-fg">{post.title}</h2>}
                {post.content && (
                  <p className="whitespace-pre-line break-words text-[13px] leading-relaxed text-fg/92">
                    {post.content}
                  </p>
                )}

                {/* Collage anh kieu Facebook */}
                {images.length > 0 && (
                  <PostImageCollage
                    images={images}
                    onOpen={(idx) => setLightbox({ images, index: idx })}
                  />
                )}

                {/* Thanh hanh dong */}
                <div className="flex flex-wrap items-center gap-2 border-t border-border/65 pt-2.5">
                  <button
                    type="button"
                    onClick={() => void handleLike(post.id)}
                    className={`motion-btn inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                      post.liked
                        ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                        : "border-border bg-canvas/70 text-muted hover:text-fg"
                    }`}
                  >
                    <Heart className={`size-3.5 ${post.liked ? "fill-current" : ""}`} />
                    <span className="tabular-nums">{post.likeCount}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => toggleComments(post.id)}
                    className={`motion-btn inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition ${
                      isCommentsOpen
                        ? "border-brand/50 bg-brand/15 text-brand"
                        : "border-border bg-canvas/70 text-muted hover:text-fg"
                    }`}
                  >
                    <MessageCircle className="size-3.5" />
                    <span>Bình luận</span>
                    <span className="tabular-nums opacity-85">({post.commentCount})</span>
                  </button>

                  {post.userId && (!selfUserId || post.userId !== selfUserId) && (
                    <Link
                      href={`/phim18/ban-be?dm=${encodeURIComponent(post.userId)}`}
                      className="motion-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-canvas/70 px-3 text-xs font-semibold text-fg hover:border-brand/50 hover:text-brand"
                    >
                      <MessageSquare className="size-3.5" />
                      <span>Nhắn tin</span>
                    </Link>
                  )}

                  {post.roomCode && (
                    <Link
                      href={`/phim18/xem-chung/${encodeURIComponent(post.roomCode)}`}
                      className="motion-btn inline-flex h-8 items-center gap-1.5 rounded-full border border-brand/45 bg-brand/15 px-3.5 text-xs font-bold text-brand hover:bg-brand/25"
                    >
                      <Video className="size-3.5" />
                      <span>Phòng {post.roomCode}</span>
                    </Link>
                  )}
                </div>

                {/* Khu vuc binh luan inline */}
                {isCommentsOpen && (
                  <PostCommentThread
                    postId={post.id}
                    selfUserId={selfUserId}
                    viewerIsMod={viewerIsMod}
                    onCountChange={handleCommentCountChange}
                  />
                )}
              </article>
            );
          })}

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void handleLoadMore()}
                className="motion-btn inline-flex h-10 items-center gap-2 rounded-full border border-border bg-surface/90 px-6 text-xs font-bold text-fg transition hover:border-brand/50 hover:text-brand disabled:opacity-50"
              >
                {loadingMore && <Loader2 className="size-3.5 animate-spin" />}
                <span>{loadingMore ? "Đang tải..." : "Xem thêm bài viết"}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Lightbox xem anh full man hinh */}
      {lightbox && (
        <ImageLightbox
          state={lightbox}
          onClose={() => setLightbox(null)}
          onChangeIndex={(next) =>
            setLightbox((prev) => (prev ? { ...prev, index: next } : null))
          }
        />
      )}
    </div>
  );
}
