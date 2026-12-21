"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
} from "react";
import dynamic from "next/dynamic";
import { Heart, ImagePlus, Smile, X } from "lucide-react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import { TrashIcon } from "@/components/ui/icons";

const MemeStickerPicker = dynamic(
  () => import("@/components/ui/MemeStickerPicker").then((m) => m.MemeStickerPicker),
  { ssr: false },
);
import {
  toBackendCommunityGifUrl,
  toBrowserCommunityGifUrl,
  uploadCommunityGif,
} from "@/lib/community";
import { relativeTime } from "@/lib/format";
import {
  MemeStickerGraphic,
  getMemeStickerById,
  recordRecentStickerId,
} from "@/lib/meme-stickers";

interface PublicComment {
  id: string;
  provider: string;
  slug: string;
  movieName: string;
  authorUserId: string | null;
  authorHandle: string | null;
  authorShortId: string | null;
  authorName: string;
  authorColor: string;
  authorAvatarUrl: string | null;
  authorAvatarCrop: ImageCropBox | null;
  authorBadge: "vip" | "mod" | null;
  text: string;
  gifUrl: string | null;
  stickerId: string | null;
  status: "approved" | "pending" | "hidden" | "spam";
  pinned: boolean;
  replyAdminText: string | null;
  createdAt: string;
  updatedAt: string;
  mine: boolean;
  notice: string | null;
  likeCount: number;
  likedByMe: boolean;
}

interface MovieCommentsProps {
  movieProvider: string;
  movieSlug: string;
  movieName?: string;
}

const MAX_COMMENT_LENGTH = 1000;

function toBadgeInput(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const clean = raw.trim().toLowerCase();
  return clean === "moderator" ? "mod" : raw;
}

function parseOptionalCrop(raw: unknown): ImageCropBox | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Partial<ImageCropBox>;
  const x = typeof obj.x === "number" && Number.isFinite(obj.x) ? Math.min(100, Math.max(0, obj.x)) : 50;
  const y = typeof obj.y === "number" && Number.isFinite(obj.y) ? Math.min(100, Math.max(0, obj.y)) : 50;
  const scale =
    typeof obj.scale === "number" && Number.isFinite(obj.scale)
      ? Math.min(5, Math.max(1, obj.scale))
      : 1;
  return { x, y, scale };
}

function normalizeComment(raw: unknown): PublicComment | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<PublicComment> & { badge?: unknown; avatarCrop?: unknown };
  if (typeof item.id !== "string") return null;
  const text = typeof item.text === "string" ? item.text : "";
  const gifUrl = toBackendCommunityGifUrl(item.gifUrl);
  const stickerId =
    typeof item.stickerId === "string" && item.stickerId.trim()
      ? item.stickerId.trim().toLowerCase()
      : null;
  if (!text.trim() && !gifUrl && !stickerId) return null;
  const status =
    item.status === "pending" || item.status === "hidden" || item.status === "spam"
      ? item.status
      : "approved";
  return {
    id: item.id,
    provider: typeof item.provider === "string" ? item.provider : "meophim.com",
    slug: typeof item.slug === "string" ? item.slug : "",
    movieName: typeof item.movieName === "string" ? item.movieName : "",
    authorUserId:
      typeof item.authorUserId === "string" && item.authorUserId.trim()
        ? item.authorUserId.trim()
        : null,
    authorHandle:
      typeof item.authorHandle === "string" && item.authorHandle.trim()
        ? item.authorHandle.trim()
        : null,
    authorShortId: typeof item.authorShortId === "string" ? item.authorShortId : null,
    authorName: typeof item.authorName === "string" && item.authorName.trim() ? item.authorName : "Khách",
    authorColor: typeof item.authorColor === "string" ? item.authorColor : "brand",
    authorAvatarUrl:
      typeof item.authorAvatarUrl === "string" && item.authorAvatarUrl.trim()
        ? item.authorAvatarUrl.trim()
        : null,
    authorAvatarCrop: parseOptionalCrop(item.authorAvatarCrop ?? item.avatarCrop),
    authorBadge: resolveAvatarBadge({ badge: toBadgeInput(item.authorBadge ?? item.badge) }),
    text,
    gifUrl,
    stickerId,
    status,
    pinned: Boolean(item.pinned),
    replyAdminText: typeof item.replyAdminText === "string" && item.replyAdminText.trim() ? item.replyAdminText : null,
    createdAt: typeof item.createdAt === "string" ? item.createdAt : new Date().toISOString(),
    updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "",
    mine: Boolean(item.mine),
    notice: typeof item.notice === "string" && item.notice.trim() ? item.notice : null,
    likeCount: typeof item.likeCount === "number" && Number.isFinite(item.likeCount) ? Math.max(0, item.likeCount) : 0,
    likedByMe: Boolean(item.likedByMe),
  };
}

function extractCommentList(data: unknown): PublicComment[] {
  const arr = Array.isArray(data)
    ? data
    : data && typeof data === "object" && Array.isArray((data as { items?: unknown[] }).items)
      ? (data as { items: unknown[] }).items
      : [];
  const out: PublicComment[] = [];
  for (const entry of arr) {
    const parsed = normalizeComment(entry);
    if (parsed) out.push(parsed);
  }
  return out;
}

function sortCommentsPinnedFirst(list: PublicComment[]): PublicComment[] {
  return [...list].sort((a, b) => Number(b.pinned) - Number(a.pinned));
}

/**
 * Binh luan phim dong bo qua API cong dong backend (/api/community/comments).
 * Ho tro ghim binh luan, phan hoi cua Quan tri vien, trang thai cho duyet va thong bao loc tu dong.
 */
export function MovieComments({ movieProvider, movieSlug, movieName }: MovieCommentsProps) {
  const { mode, user, vipActive, communityRole } = useViewerSession();
  const [comments, setComments] = useState<PublicComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [likingId, setLikingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const [attachedGifUrl, setAttachedGifUrl] = useState<string | null>(null);
  const [stickerPickerOpen, setStickerPickerOpen] = useState(false);
  const [uploadingGif, setUploadingGif] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null);

  const composerWrapRef = useRef<HTMLDivElement | null>(null);
  const gifInputRef = useRef<HTMLInputElement | null>(null);

  const isLoggedIn = mode === "user" && Boolean(user);
  const isMod = mode === "user" && communityRole === "mod";
  const stickerUnlocked = Boolean(isLoggedIn && (vipActive || isMod));
  const authorName = user?.name?.trim() || "Khách";
  const authorColor = user?.color?.trim() || "brand";
  const composerAvatarUrl =
    typeof user?.avatarUrl === "string" && user.avatarUrl.trim() ? user.avatarUrl.trim() : null;
  const composerBadge = useMemo(
    () =>
      resolveAvatarBadge({
        vipActive: mode === "user" && vipActive,
        communityRole: mode === "user" ? communityRole : "none",
      }),
    [communityRole, mode, vipActive],
  );
  const selectedSticker = useMemo(
    () => (selectedStickerId ? getMemeStickerById(selectedStickerId) : undefined),
    [selectedStickerId],
  );
  const previewGifSrc = useMemo(
    () => (attachedGifUrl ? toBrowserCommunityGifUrl(attachedGifUrl) : null),
    [attachedGifUrl],
  );

  const loadComments = useCallback(async () => {
    const qs = new URLSearchParams({ sv: movieProvider, slug: movieSlug });
    const res = await fetch(`/api/community/comments?${qs.toString()}`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      message?: string;
      data?: unknown;
    } | null;
    if (!res.ok || json?.success === false) {
      throw new Error(json?.message ?? "Không tải được danh sách bình luận.");
    }
    return sortCommentsPinnedFirst(extractCommentList(json?.data));
  }, [movieProvider, movieSlug]);

  useEffect(() => {
    let cancelled = false;
    void loadComments()
      .then((list) => {
        if (cancelled) return;
        setComments(list);
        setErrorMsg(null);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMsg(err instanceof Error ? err.message : "Không tải được bình luận.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadComments]);

  useEffect(() => {
    if (!stickerPickerOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (composerWrapRef.current && !composerWrapRef.current.contains(event.target as Node)) {
        setStickerPickerOpen(false);
      }
    }
    window.addEventListener("mousedown", onPointerDown);
    return () => window.removeEventListener("mousedown", onPointerDown);
  }, [stickerPickerOpen]);

  const handleSelectSticker = useCallback(
    (stickerId: string) => {
      if (!stickerUnlocked) return;
      recordRecentStickerId(stickerId);
      setSelectedStickerId(stickerId);
      setStickerPickerOpen(false);
    },
    [stickerUnlocked],
  );

  const handleGifFileChange = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      if (!isMod || uploadingGif || submitting) {
        event.target.value = "";
        return;
      }
      setUploadingGif(true);
      setErrorMsg(null);
      try {
        const uploadedUrl = await uploadCommunityGif(file);
        setAttachedGifUrl(uploadedUrl);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : "Không tải được ảnh GIF lên.");
      } finally {
        event.target.value = "";
        setUploadingGif(false);
      }
    },
    [isMod, submitting, uploadingGif],
  );

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const clean = draft.trim().slice(0, MAX_COMMENT_LENGTH);
      if ((!clean && !selectedStickerId && !attachedGifUrl) || submitting) return;

      setSubmitting(true);
      setErrorMsg(null);
      setNoticeMsg(null);

      try {
        const res = await fetch("/api/community/comments", {
          method: "POST",
          headers: { "content-type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            provider: movieProvider,
            slug: movieSlug,
            movieName: movieName || movieSlug,
            text: clean,
            authorName,
            authorColor,
            ...(selectedStickerId ? { stickerId: selectedStickerId } : {}),
            ...(attachedGifUrl ? { gifUrl: attachedGifUrl } : {}),
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
          data?: unknown;
        } | null;

        if (!res.ok || json?.success === false) {
          setErrorMsg(json?.message ?? "Bình luận không được chấp nhận.");
          return;
        }

        const created = normalizeComment(json?.data);
        setDraft("");
        setSelectedStickerId(null);
        setAttachedGifUrl(null);
        setStickerPickerOpen(false);

        if (!created) {
          const refreshed = await loadComments();
          setComments(refreshed);
          return;
        }

        if (created.status === "spam" || created.status === "hidden") {
          setErrorMsg(
            created.notice ??
              "Bình luận chứa liên kết hoặc từ khóa bị hạn chế và đang chờ kiểm duyệt.",
          );
          return;
        }

        if (created.status === "pending") {
          setNoticeMsg(created.notice ?? "Bình luận đã gửi và đang chờ quản trị viên duyệt.");
        } else if (created.notice) {
          setNoticeMsg(created.notice);
        }

        setComments((prev) =>
          sortCommentsPinnedFirst([created, ...prev.filter((item) => item.id !== created.id)]),
        );
      } catch {
        setErrorMsg("Không kết nối được tới máy chủ bình luận.");
      } finally {
        setSubmitting(false);
      }
    },
    [
      attachedGifUrl,
      authorColor,
      authorName,
      draft,
      loadComments,
      movieName,
      movieProvider,
      movieSlug,
      selectedStickerId,
      submitting,
    ],
  );

  const handleDelete = useCallback(
    async (commentId: string) => {
      if (deletingId) return;
      setDeletingId(commentId);
      setErrorMsg(null);
      try {
        const res = await fetch(`/api/community/comments/${encodeURIComponent(commentId)}`, {
          method: "DELETE",
          headers: { Accept: "application/json" },
        });
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
        } | null;
        if (!res.ok || json?.success === false) {
          setErrorMsg(json?.message ?? "Không xoá được bình luận.");
          return;
        }
        setComments((prev) => prev.filter((item) => item.id !== commentId));
      } catch {
        setErrorMsg("Không kết nối được tới máy chủ để xoá bình luận.");
      } finally {
        setDeletingId(null);
      }
    },
    [deletingId],
  );

  const handleToggleLike = useCallback(
    async (commentId: string) => {
      if (likingId) return;
      setLikingId(commentId);
      try {
        const res = await fetch(
          `/api/community/comments/${encodeURIComponent(commentId)}/like`,
          {
            method: "POST",
            headers: { Accept: "application/json" },
          },
        );
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          data?: unknown;
        } | null;
        if (!res.ok || json?.success === false) return;
        const updated = normalizeComment(json?.data);
        if (updated) {
          setComments((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        }
      } catch {
        // Bo qua loi tam thoi khi thao tac thich.
      } finally {
        setLikingId(null);
      }
    },
    [likingId],
  );

  return (
    <section className="seasonal-frost-panel rounded-2xl border border-border bg-surface/80 p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-fg">
          Bình luận
          {comments.length > 0 && (
            <span className="ml-2 text-xs font-normal text-muted">({comments.length})</span>
          )}
        </h2>
        <span className="text-[11px] text-muted">Cộng đồng VuaPhim</span>
      </div>

      <form onSubmit={handleSubmit} className="mb-5 space-y-2.5">
        <div className="flex items-start gap-3 overflow-visible">
          <AvatarWithFrame
            src={composerAvatarUrl}
            alt={authorName}
            fallbackText={authorName}
            fallbackColor={authorColor}
            badge={composerBadge}
            size={36}
            className={
              composerBadge === "mod"
                ? "mx-3 my-1"
                : composerBadge === "vip"
                  ? "mx-1 my-0.5"
                  : ""
            }
          />
          <div ref={composerWrapRef} className="relative min-w-0 flex-1">
            {composerBadge && (
              <div className="mb-1.5 flex items-center gap-1.5">
                <span className="text-xs font-semibold text-fg">{authorName}</span>
                <RoleBadgePill badge={composerBadge} size="xs" />
              </div>
            )}

            {stickerPickerOpen && (
              <MemeStickerPicker
                unlocked={stickerUnlocked}
                align="left"
                onSelect={handleSelectSticker}
                onClose={() => setStickerPickerOpen(false)}
              />
            )}

            <textarea
              rows={2}
              maxLength={MAX_COMMENT_LENGTH}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Viết bình luận với tên ${authorName}...`}
              aria-label="Nội dung bình luận"
              className="w-full resize-y rounded-xl border border-border bg-canvas/50 px-3.5 py-2.5 text-sm text-fg placeholder:text-muted focus:border-brand focus:outline-none"
            />

            {(selectedSticker || previewGifSrc) && (
              <div className="mt-2 flex flex-wrap items-center gap-2.5">
                {selectedSticker && (
                  <div className="relative inline-flex items-center gap-2 rounded-xl border border-amber-400/35 bg-canvas/70 px-2.5 py-1.5">
                    <MemeStickerGraphic sticker={selectedSticker} size={48} />
                    <span className="text-[11px] font-medium text-fg">{selectedSticker.label}</span>
                    <button
                      type="button"
                      onClick={() => setSelectedStickerId(null)}
                      aria-label="Bỏ chọn nhãn dán"
                      className="grid size-5 place-items-center rounded-full bg-surface text-muted hover:text-fg"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                )}
                {previewGifSrc && (
                  <div className="relative inline-flex items-center rounded-xl border border-violet-400/40 bg-canvas/70 p-1.5">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={previewGifSrc}
                      alt="Xem trước GIF đính kèm"
                      className="max-h-24 max-w-[160px] rounded-lg object-contain"
                    />
                    <button
                      type="button"
                      onClick={() => setAttachedGifUrl(null)}
                      aria-label="Bỏ ảnh GIF đính kèm"
                      className="absolute -right-1.5 -top-1.5 grid size-5 place-items-center rounded-full border border-border bg-surface text-muted shadow hover:text-fg"
                    >
                      <X className="size-3" />
                    </button>
                  </div>
                )}
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStickerPickerOpen((prev) => !prev)}
                  aria-expanded={stickerPickerOpen}
                  aria-label="Chọn nhãn dán Meme"
                  title={
                    stickerUnlocked
                      ? "Đính kèm nhãn dán Meme (240+ mẫu)"
                      : "Xem kho nhãn dán Meme (Đặc quyền VIP/Mod)"
                  }
                  className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition disabled:opacity-45 ${
                    stickerPickerOpen
                      ? "border-amber-400/60 bg-amber-500/15 text-amber-300"
                      : "border-border bg-canvas/60 text-muted hover:border-amber-400/50 hover:text-amber-300"
                  }`}
                >
                  <Smile className="size-3.5" />
                  <span>Sticker</span>
                </button>

                {isMod && (
                  <>
                    <input
                      ref={gifInputRef}
                      type="file"
                      accept="image/gif,.gif"
                      onChange={(e) => void handleGifFileChange(e)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingGif || submitting}
                      onClick={() => gifInputRef.current?.click()}
                      aria-label="Tải ảnh GIF lên (chỉ Mod)"
                      title="Đính kèm ảnh GIF (chỉ Điều phối viên)"
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-violet-400/45 bg-violet-600/20 px-3 text-xs font-bold text-violet-200 transition hover:bg-violet-600/35 disabled:opacity-45"
                    >
                      <ImagePlus className="size-3.5" />
                      <span>{uploadingGif ? "Đang tải..." : "GIF"}</span>
                    </button>
                  </>
                )}

                <span className="text-[11px] text-muted">
                  {draft.length}/{MAX_COMMENT_LENGTH}
                </span>
              </div>

              <button
                type="submit"
                disabled={
                  submitting ||
                  uploadingGif ||
                  (!draft.trim() && !selectedStickerId && !attachedGifUrl)
                }
                className="h-8 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting ? "Đang gửi..." : "Gửi bình luận"}
              </button>
            </div>
          </div>
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 px-3.5 py-2 text-xs text-red-400"
          >
            {errorMsg}
          </p>
        )}

        {noticeMsg && (
          <p
            role="status"
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300"
          >
            {noticeMsg}
          </p>
        )}
      </form>

      {loading ? (
        <div className="space-y-3">
          <div className="skeleton h-16 rounded-xl" />
          <div className="skeleton h-16 rounded-xl" />
        </div>
      ) : comments.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-xs text-muted">
          Chưa có bình luận nào. Hãy là người đầu tiên chia sẻ cảm nhận về bộ phim này!
        </p>
      ) : (
        <ul className="space-y-3">
          {comments.map((comment) => {
            const timeLabel = relativeTime(comment.createdAt);
            const isPending = comment.status === "pending";
            const commentBadge = resolveAvatarBadge({ badge: comment.authorBadge });
            const hasAuthorProfile = Boolean(comment.authorUserId || comment.authorHandle);
            const isSelfComment =
              comment.mine || Boolean(user?.id && comment.authorUserId === user.id);
            const avatarNode = (
              <AvatarWithFrame
                src={comment.authorAvatarUrl}
                alt={comment.authorName}
                fallbackText={comment.authorName}
                fallbackColor={comment.authorColor}
                badge={commentBadge}
                crop={comment.authorAvatarCrop}
                size={34}
                className={
                  commentBadge === "mod"
                    ? "mx-3 my-1"
                    : commentBadge === "vip"
                      ? "mx-1 my-0.5"
                      : ""
                }
              />
            );
            const sticker = comment.stickerId
              ? getMemeStickerById(comment.stickerId)
              : undefined;
            const gifSrc = comment.gifUrl ? toBrowserCommunityGifUrl(comment.gifUrl) : null;
            return (
              <li
                key={comment.id}
                className={`flex items-start gap-3 overflow-visible rounded-xl border p-3 ${
                  comment.pinned
                    ? "border-brand/45 bg-brand/5"
                    : "border-border/70 bg-canvas/35"
                }`}
              >
                {hasAuthorProfile ? (
                  <UserActionPopover
                    userId={comment.authorUserId}
                    handle={comment.authorHandle}
                    displayName={comment.authorName}
                    avatarUrl={comment.authorAvatarUrl}
                    avatarCrop={comment.authorAvatarCrop}
                    fallbackColor={comment.authorColor}
                    badge={commentBadge}
                    isSelf={isSelfComment}
                    triggerClassName="shrink-0 rounded-full"
                  >
                    {avatarNode}
                  </UserActionPopover>
                ) : (
                  avatarNode
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {hasAuthorProfile ? (
                        <UserActionPopover
                          userId={comment.authorUserId}
                          handle={comment.authorHandle}
                          displayName={comment.authorName}
                          avatarUrl={comment.authorAvatarUrl}
                          avatarCrop={comment.authorAvatarCrop}
                          fallbackColor={comment.authorColor}
                          badge={commentBadge}
                          isSelf={isSelfComment}
                          triggerClassName="truncate text-xs font-semibold text-fg hover:underline"
                        >
                          <span className="truncate">{comment.authorName}</span>
                        </UserActionPopover>
                      ) : (
                        <span className="truncate text-xs font-semibold text-fg">
                          {comment.authorName}
                        </span>
                      )}
                      {commentBadge && <RoleBadgePill badge={commentBadge} size="xs" />}
                      {comment.authorShortId && (
                        <span className="text-[10px] text-muted">#{comment.authorShortId}</span>
                      )}
                      {comment.pinned && (
                        <span className="rounded-full border border-brand/45 bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand">
                          Ghim bởi Quản trị viên
                        </span>
                      )}
                      {isPending && (
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                          Đang chờ duyệt
                        </span>
                      )}
                      {timeLabel && (
                        <span className="shrink-0 text-[11px] text-muted">{timeLabel}</span>
                      )}
                    </div>
                    {comment.mine && (
                      <button
                        type="button"
                        disabled={deletingId === comment.id}
                        onClick={() => void handleDelete(comment.id)}
                        aria-label="Xoá bình luận"
                        title="Xoá bình luận"
                        className="shrink-0 rounded-lg p-1 text-muted transition hover:bg-surface-hover hover:text-fg disabled:opacity-40"
                      >
                        <TrashIcon width={14} height={14} />
                      </button>
                    )}
                  </div>

                  {comment.text.trim().length > 0 && (
                    <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed text-fg/90">
                      {comment.text}
                    </p>
                  )}

                  {sticker && (
                    <div
                      className="mt-2 inline-block"
                      title={`${sticker.label} (${sticker.code})`}
                    >
                      <MemeStickerGraphic sticker={sticker} size={68} />
                    </div>
                  )}

                  {gifSrc && (
                    <div className="mt-2">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={gifSrc}
                        alt="Ảnh GIF bình luận"
                        loading="lazy"
                        className="max-h-48 max-w-[260px] rounded-xl border border-border bg-canvas/60 object-contain"
                      />
                    </div>
                  )}

                  {comment.replyAdminText && (
                    <div className="mt-2.5 rounded-xl border border-brand/35 bg-brand/10 px-3 py-2 text-xs">
                      <p className="font-bold text-brand">Phản hồi từ Quản trị viên</p>
                      <p className="mt-0.5 whitespace-pre-wrap break-words text-fg/95">
                        {comment.replyAdminText}
                      </p>
                    </div>
                  )}

                  {comment.status === "approved" && (
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={likingId === comment.id}
                        onClick={() => void handleToggleLike(comment.id)}
                        aria-pressed={comment.likedByMe}
                        className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-50 ${
                          comment.likedByMe
                            ? "border-rose-400/50 bg-rose-500/15 text-rose-300"
                            : "border-border bg-chip text-muted hover:border-brand/40 hover:text-fg"
                        }`}
                      >
                        <Heart className={`size-3 ${comment.likedByMe ? "fill-current" : ""}`} />
                        <span>{comment.likeCount > 0 ? comment.likeCount : "Thích"}</span>
                      </button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
