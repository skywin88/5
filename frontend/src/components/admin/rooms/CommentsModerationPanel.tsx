"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { SearchIcon, TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import {
  deleteAdminComment,
  listAdminComments,
  patchAdminComment,
} from "../shared/community-api";
import type { AdminCommentItem, CommentStatus } from "../shared/community-types";

interface CommentsModerationPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

const STATUS_TABS: ReadonlyArray<readonly ["all" | CommentStatus, string]> = [
  ["all", "Tất cả"],
  ["pending", "Chờ duyệt"],
  ["approved", "Đã duyệt"],
  ["hidden", "Đang ẩn"],
  ["spam", "Spam"],
];

function StatusBadge({ status }: { status: CommentStatus }) {
  if (status === "approved") {
    return (
      <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
        Đã duyệt
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
        Chờ duyệt
      </span>
    );
  }
  if (status === "spam") {
    return (
      <span className="rounded-full bg-red-500/20 px-2.5 py-0.5 text-[10px] font-bold text-red-300">
        Spam
      </span>
    );
  }
  return (
    <span className="rounded-full bg-chip px-2.5 py-0.5 text-[10px] font-semibold text-muted">
      Đang ẩn
    </span>
  );
}

export function CommentsModerationPanel({
  user,
  round,
  onNotify,
  onRefresh,
}: CommentsModerationPanelProps) {
  const [statusFilter, setStatusFilter] = useState<"all" | CommentStatus>("all");
  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [comments, setComments] = useState<AdminCommentItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [replyTargetId, setReplyTargetId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const canEdit = hasAdminPerm(user, "rooms", "edit");
  const canDelete = hasAdminPerm(user, "rooms", "delete");

  useEffect(() => {
    let cancelled = false;
    async function loadComments() {
      try {
        const items = await listAdminComments({ status: statusFilter, q: appliedQuery });
        if (cancelled) return;
        setComments(items);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được danh sách bình luận.");
        }
      }
    }
    void loadComments();
    return () => {
      cancelled = true;
    };
  }, [appliedQuery, round, statusFilter]);

  const applyUpdate = useCallback(
    async (id: string, patch: Parameters<typeof patchAdminComment>[1], okMessage: string) => {
      if (!canEdit || busyId) return;
      setBusyId(id);
      try {
        const updated = await patchAdminComment(id, patch);
        setComments((prev) => {
          const next = (prev ?? []).map((item) => (item.id === id ? updated : item));
          if (statusFilter !== "all") {
            return next.filter((item) => item.status === statusFilter);
          }
          return next;
        });
        onNotify("ok", okMessage);
        onRefresh();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được bình luận.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, onNotify, onRefresh, statusFilter],
  );

  const handleDelete = useCallback(
    async (id: string) => {
      if (!canDelete || busyId) return;
      if (confirmDeleteId !== id) {
        setConfirmDeleteId(id);
        return;
      }
      setBusyId(id);
      try {
        await deleteAdminComment(id);
        setComments((prev) => (prev ?? []).filter((item) => item.id !== id));
        setConfirmDeleteId(null);
        onNotify("ok", "Đã xoá bình luận.");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được bình luận.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canDelete, confirmDeleteId, onNotify, onRefresh],
  );

  const openReplyEditor = useCallback((item: AdminCommentItem) => {
    setReplyTargetId((prev) => (prev === item.id ? null : item.id));
    setReplyDraft(item.replyAdminText ?? "");
  }, []);

  const handleSaveReply = useCallback(
    async (event: FormEvent, commentId: string) => {
      event.preventDefault();
      await applyUpdate(
        commentId,
        { replyAdminText: replyDraft.trim() },
        replyDraft.trim() ? "Đã lưu phản hồi của Admin." : "Đã gỡ phản hồi của Admin.",
      );
      setReplyTargetId(null);
      setReplyDraft("");
    },
    [applyUpdate, replyDraft],
  );

  return (
    <div className="space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setAppliedQuery(searchInput.trim());
          }}
          className="flex min-w-[260px] flex-1 gap-2"
        >
          <div className="relative flex-1">
            <SearchIcon
              width={14}
              height={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Tìm nội dung bình luận, tên phim, tác giả hoặc ShortID..."
              className="w-full rounded-full border border-border bg-canvas py-2 pl-8 pr-3 text-fg outline-none focus:border-brand/60"
            />
          </div>
          <button
            type="submit"
            className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110"
          >
            Lọc
          </button>
          {appliedQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                setAppliedQuery("");
              }}
              className="rounded-full border border-border bg-canvas px-3 py-2 font-semibold text-muted hover:text-fg"
            >
              Xoá lọc
            </button>
          )}
        </form>

        <div className="flex flex-wrap gap-1.5">
          {STATUS_TABS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`rounded-full px-3 py-1.5 text-[11px] font-semibold transition ${
                statusFilter === id
                  ? "bg-chip-active text-chip-active-fg"
                  : "bg-chip text-muted hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
          {error}
        </p>
      ) : !comments ? (
        <div className="space-y-3">
          <div className="skeleton h-28 rounded-2xl" />
          <div className="skeleton h-28 rounded-2xl" />
        </div>
      ) : comments.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center text-muted">
          Không có bình luận nào khớp trạng thái hoặc từ khoá hiện tại.
        </div>
      ) : (
        <div className="space-y-3">
          {comments.map((item) => {
            const isReplying = replyTargetId === item.id;
            const isBusy = busyId === item.id;
            return (
              <article
                key={item.id}
                className="space-y-2.5 rounded-2xl border border-border bg-surface/85 p-4 transition hover:border-brand/35"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="grid size-6 shrink-0 place-items-center rounded-full text-[10px] font-bold text-white"
                        style={{ backgroundColor: item.authorColor || "#c9a45c" }}
                      >
                        {(item.authorName || "K").slice(0, 1).toUpperCase()}
                      </span>
                      <span className="font-bold text-fg">{item.authorName}</span>
                      {item.authorShortId && (
                        <span className="rounded-full bg-chip px-2 py-0.5 font-mono text-[10px] font-semibold text-brand">
                          {item.authorShortId}
                        </span>
                      )}
                      {item.authorIp && (
                        <span className="rounded-full border border-border px-2 py-0.5 font-mono text-[10px] text-muted">
                          {item.authorIp}
                        </span>
                      )}
                      <StatusBadge status={item.status} />
                      {item.pinned && (
                        <span className="rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold text-brand">
                          Đã ghim
                        </span>
                      )}
                      {item.shadowbanned && (
                        <span className="rounded-full bg-purple-500/20 px-2 py-0.5 text-[10px] font-bold text-purple-300">
                          Shadowban
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted">
                      Phim: <strong className="text-fg">{item.movieName || item.slug}</strong> (
                      {item.provider}) ·{" "}
                      <span suppressHydrationWarning title={item.createdAt}>
                        {relativeTime(item.createdAt) ?? item.createdAt}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {canEdit && (
                      <>
                        {item.status !== "approved" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void applyUpdate(item.id, { status: "approved" }, "Đã duyệt bình luận.")
                            }
                            className="rounded-full bg-emerald-500/20 px-3 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-45"
                          >
                            Duyệt
                          </button>
                        )}
                        {item.status !== "hidden" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void applyUpdate(item.id, { status: "hidden" }, "Đã ẩn bình luận.")
                            }
                            className="rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-semibold text-fg hover:border-amber-500/50 disabled:opacity-45"
                          >
                            Ẩn
                          </button>
                        )}
                        {item.status !== "spam" && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void applyUpdate(
                                item.id,
                                { status: "spam" },
                                "Đã đánh dấu bình luận là Spam.",
                              )
                            }
                            className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-45"
                          >
                            Spam
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() =>
                            void applyUpdate(
                              item.id,
                              { pinned: !item.pinned },
                              item.pinned ? "Đã bỏ ghim bình luận." : "Đã ghim bình luận.",
                            )
                          }
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
                            item.pinned
                              ? "bg-brand text-brand-fg"
                              : "border border-border bg-canvas text-fg hover:border-brand/50"
                          }`}
                        >
                          {item.pinned ? "Bỏ ghim" : "Ghim"}
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => openReplyEditor(item)}
                          className="rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
                        >
                          {item.replyAdminText ? "Sửa phản hồi" : "Phản hồi"}
                        </button>
                      </>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onMouseLeave={() => setConfirmDeleteId(null)}
                        onClick={() => void handleDelete(item.id)}
                        className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
                          confirmDeleteId === item.id
                            ? "bg-red-600 text-white"
                            : "border border-border bg-canvas text-muted hover:border-red-500/40 hover:text-red-400"
                        }`}
                      >
                        <TrashIcon width={12} height={12} />
                        <span>{confirmDeleteId === item.id ? "Xoá?" : "Xoá"}</span>
                      </button>
                    )}
                  </div>
                </div>

                <p className="whitespace-pre-wrap break-words rounded-xl border border-border/70 bg-canvas/45 px-3.5 py-2.5 text-sm leading-relaxed text-fg">
                  {item.text}
                </p>

                {item.replyAdminText && !isReplying && (
                  <div className="ml-4 rounded-xl border border-brand/30 bg-brand/8 px-3.5 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-brand">
                      Phản hồi từ Quản trị viên
                    </p>
                    <p className="mt-0.5 whitespace-pre-wrap text-fg/90">{item.replyAdminText}</p>
                  </div>
                )}

                {isReplying && canEdit && (
                  <form
                    onSubmit={(e) => void handleSaveReply(e, item.id)}
                    className="ml-4 space-y-2 rounded-xl border border-border bg-canvas/70 p-3"
                  >
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={replyDraft}
                      onChange={(e) => setReplyDraft(e.target.value)}
                      placeholder="Nhập phản hồi chính thức của Admin dưới bình luận này (để trống để xoá phản hồi)..."
                      className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setReplyTargetId(null)}
                        className="rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-muted hover:text-fg"
                      >
                        Huỷ
                      </button>
                      <button
                        type="submit"
                        disabled={isBusy}
                        className="rounded-full bg-brand px-3.5 py-1 text-[11px] font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                      >
                        Lưu phản hồi
                      </button>
                    </div>
                  </form>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
