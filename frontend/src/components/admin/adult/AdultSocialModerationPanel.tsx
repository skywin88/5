"use client";

import { ExternalLink, Image as ImageIcon, Lock, MessageSquare, RefreshCw, Sparkles, Trash2, Unlock } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import { AdultApiError, deleteAdultCommunityPost, listAdultCommunityPosts } from "@/lib/adult-api";
import type { AdultCommunityPost } from "@/lib/adult-types";
import { AdminApiError, adminFetch } from "../shared/admin-api";

interface AdminSocialUserRow {
  userId: string;
  handle: string;
  displayName: string;
  email: string;
  avatarUrl: string;
  bannerUrl: string;
  dob: string | null;
  bio: string;
  country: string;
  city: string;
  vipActive: boolean;
  communityRole: string;
  gifAllowed: boolean;
  hideBackgroundPublic: boolean;
  socialLocked: boolean;
}

interface AdminDmRow {
  id: number;
  senderId: string;
  senderHandle: string;
  senderName: string;
  recipientId: string;
  recipientHandle: string;
  recipientName: string;
  body: string;
  createdAt: string;
}

interface AdultSocialModerationPanelProps {
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function AdultSocialModerationPanel({
  canEdit,
  round,
  onNotify,
  onRefresh,
}: AdultSocialModerationPanelProps) {
  const [subView, setSubView] = useState<"users" | "dms" | "community">("users");
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<AdminSocialUserRow[]>([]);
  const [dms, setDms] = useState<AdminDmRow[]>([]);
  const [communityPosts, setCommunityPosts] = useState<AdultCommunityPost[]>([]);
  const [communityGateError, setCommunityGateError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    await Promise.resolve();
    setLoading(true);
    setCommunityGateError(null);
    try {
      const sp = new URLSearchParams();
      if (query.trim()) sp.set("q", query.trim());
      const qs = sp.toString() ? `?${sp.toString()}` : "";
      if (subView === "users") {
        const data = await adminFetch<AdminSocialUserRow[]>(`/api/admin/v2/adult/social/users${qs}`);
        setUsers(Array.isArray(data) ? data : []);
      } else if (subView === "dms") {
        const data = await adminFetch<AdminDmRow[]>(`/api/admin/v2/adult/social/dms${qs}`);
        setDms(Array.isArray(data) ? data : []);
      } else {
        try {
          const list = await listAdultCommunityPosts({ limit: 100 });
          const qLow = query.trim().toLowerCase();
          setCommunityPosts(
            qLow
              ? list.filter(
                  (p) =>
                    p.content.toLowerCase().includes(qLow) ||
                    (p.title ?? "").toLowerCase().includes(qLow) ||
                    p.authorName.toLowerCase().includes(qLow) ||
                    (p.authorHandle ?? "").toLowerCase().includes(qLow) ||
                    (p.roomCode ?? "").toLowerCase().includes(qLow),
                )
              : list,
          );
        } catch (err) {
          setCommunityPosts([]);
          if (err instanceof AdultApiError && (err.status === 401 || err.status === 403)) {
            setCommunityGateError(
              "Vui lòng đăng nhập tài khoản Mod/Admin và xác nhận đủ 18 tuổi tại /phim18 để duyệt bài cộng đồng từ bảng này.",
            );
          } else {
            throw err;
          }
        }
      }
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError || err instanceof AdultApiError
          ? err.message
          : "Không tải được dữ liệu kiểm duyệt xã hội.",
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify, query, subView]);

  useEffect(() => {
    void Promise.resolve().then(() => loadData());
  }, [loadData, round]);

  const patchUser = useCallback(
    async (userId: string, body: Record<string, unknown>, message: string) => {
      if (!canEdit || busyKey) return;
      setBusyKey(userId);
      try {
        await adminFetch<AdminSocialUserRow>(
          `/api/admin/v2/adult/social/users/${encodeURIComponent(userId)}`,
          { method: "PATCH", body: JSON.stringify(body) },
        );
        onNotify("ok", message);
        onRefresh();
        await loadData();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Thao tác thất bại.");
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, canEdit, loadData, onNotify, onRefresh],
  );

  const handleDeleteDm = useCallback(
    async (id: number) => {
      if (!canEdit || busyKey) return;
      setBusyKey(`dm-${id}`);
      try {
        await adminFetch<{ deleted: boolean }>(`/api/admin/v2/adult/social/dms/${id}`, {
          method: "DELETE",
        });
        onNotify("ok", `Đã xoá tin nhắn #${id}.`);
        setDms((prev) => prev.filter((item) => item.id !== id));
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được tin nhắn.");
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, canEdit, onNotify],
  );

  const handleDeleteCommunityPost = useCallback(
    async (post: AdultCommunityPost) => {
      if (!canEdit || busyKey) return;
      setBusyKey(`post-${post.id}`);
      try {
        await deleteAdultCommunityPost(post.id);
        onNotify("ok", `Đã xoá bài cộng đồng #${post.id}.`);
        setCommunityPosts((prev) => prev.filter((item) => String(item.id) !== String(post.id)));
      } catch (err) {
        onNotify("err", err instanceof AdultApiError ? err.message : "Không xoá được bài viết cộng đồng.");
      } finally {
        setBusyKey(null);
      }
    },
    [busyKey, canEdit, onNotify],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-surface/80 p-3">
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setSubView("users")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              subView === "users"
                ? "bg-brand text-brand-fg"
                : "border border-border bg-canvas text-muted hover:text-fg"
            }`}
          >
            Hồ sơ, Quyền GIF &amp; Ảnh nền
          </button>
          <button
            type="button"
            onClick={() => setSubView("dms")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              subView === "dms"
                ? "bg-brand text-brand-fg"
                : "border border-border bg-canvas text-muted hover:text-fg"
            }`}
          >
            Kiểm duyệt Tin nhắn riêng (DM)
          </button>
          <button
            type="button"
            onClick={() => setSubView("community")}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              subView === "community"
                ? "bg-brand text-brand-fg"
                : "border border-border bg-canvas text-muted hover:text-fg"
            }`}
          >
            Bài cộng đồng
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              subView === "users"
                ? "Tìm tên, @handle, email..."
                : subView === "dms"
                  ? "Tìm nội dung DM hoặc tên..."
                  : "Tìm bài cộng đồng, tác giả, phòng..."
            }
            className="h-9 w-64 rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-brand"
          />
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex h-9 items-center gap-1 rounded-xl border border-border bg-canvas px-3 text-xs font-semibold text-fg hover:bg-surface-hover"
          >
            <RefreshCw className="size-3.5" />
            <span>Tải lại</span>
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-44 animate-pulse rounded-2xl bg-surface" />
      ) : subView === "users" ? (
        users.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-xs text-muted">
            Chưa có hồ sơ thành viên nào khớp từ khoá.
          </div>
        ) : (
          <div className="space-y-2.5">
            {users.map((u) => {
              const busy = busyKey === u.userId;
              return (
                <div
                  key={u.userId}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-fg">{u.displayName}</span>
                      {u.handle && <span className="text-xs text-sky-400">@{u.handle}</span>}
                      {u.vipActive && (
                        <span className="rounded-full bg-red-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
                          VIP
                        </span>
                      )}
                      {u.communityRole === "mod" && (
                        <span className="rounded-full bg-purple-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
                          MOD
                        </span>
                      )}
                      {u.gifAllowed && (
                        <span className="rounded-full border border-sky-400/50 bg-sky-500/20 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                          GIF ĐỘNG
                        </span>
                      )}
                      {u.socialLocked && (
                        <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                          Đang khoá MXH
                        </span>
                      )}
                      {u.hideBackgroundPublic && (
                        <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          Đã ẩn ảnh bìa
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-muted">
                      {u.email}
                      {u.city || u.country ? ` · ${[u.city, u.country].filter(Boolean).join(", ")}` : ""}
                      {u.dob ? ` · Sinh: ${u.dob}` : ""}
                    </p>
                    {u.bio && <p className="line-clamp-1 text-xs text-fg/80">{u.bio}</p>}
                  </div>

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void patchUser(
                            u.userId,
                            { gifAllowed: !u.gifAllowed },
                            !u.gifAllowed
                              ? `Đã cấp quyền GIF động cho ${u.displayName}.`
                              : `Đã gỡ quyền GIF động của ${u.displayName}.`,
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          u.gifAllowed
                            ? "border-sky-400/50 bg-sky-500/20 text-sky-200"
                            : "border-border bg-canvas text-fg hover:border-sky-400/50"
                        }`}
                      >
                        <Sparkles className="size-3" />
                        <span>{u.gifAllowed ? "Tắt GIF" : "Cấp GIF"}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void patchUser(
                            u.userId,
                            { socialLocked: !u.socialLocked },
                            !u.socialLocked
                              ? `Đã khoá kết bạn/nhắn tin của ${u.displayName}.`
                              : `Đã mở khoá MXH cho ${u.displayName}.`,
                          )
                        }
                        className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-semibold transition ${
                          u.socialLocked
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                            : "border-rose-500/40 bg-rose-500/10 text-rose-300"
                        }`}
                      >
                        {u.socialLocked ? <Unlock className="size-3" /> : <Lock className="size-3" />}
                        <span>{u.socialLocked ? "Mở khoá MXH" : "Khoá MXH/DM"}</span>
                      </button>

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void patchUser(
                            u.userId,
                            { hideBackgroundPublic: !u.hideBackgroundPublic },
                            !u.hideBackgroundPublic
                              ? `Đã ẩn ảnh bìa công khai của ${u.displayName}.`
                              : `Đã bật lại ảnh bìa công khai của ${u.displayName}.`,
                          )
                        }
                        className="rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-fg hover:bg-surface-hover"
                      >
                        {u.hideBackgroundPublic ? "Hiện ảnh bìa" : "Ẩn ảnh bìa"}
                      </button>

                      {u.avatarUrl && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void patchUser(u.userId, { clearAvatar: true }, `Đã xoá avatar của ${u.displayName}.`)
                          }
                          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300"
                        >
                          Xoá Avatar
                        </button>
                      )}

                      {u.bannerUrl && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void patchUser(
                              u.userId,
                              { clearBackground: true },
                              `Đã xoá ảnh bìa của ${u.displayName}.`,
                            )
                          }
                          className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-rose-300"
                        >
                          Xoá Ảnh bìa
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )
      ) : subView === "dms" ? (
        dms.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-xs text-muted">
            Không có tin nhắn riêng nào khớp bộ lọc.
          </div>
        ) : (
          <div className="space-y-2">
            {dms.map((dm) => (
              <div
                key={dm.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-3.5"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    <span className="font-bold text-fg">{dm.senderName}</span>
                    <span>(@{dm.senderHandle || dm.senderId})</span>
                    <span>→</span>
                    <span className="font-bold text-fg">{dm.recipientName}</span>
                    <span>(@{dm.recipientHandle || dm.recipientId})</span>
                    <span>· {new Date(dm.createdAt).toLocaleString("vi-VN")}</span>
                  </div>
                  <p className="break-words text-xs text-fg">{dm.body}</p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    disabled={busyKey === `dm-${dm.id}`}
                    onClick={() => void handleDeleteDm(dm.id)}
                    className="inline-flex items-center gap-1 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
                  >
                    <Trash2 className="size-3" />
                    <span>Xoá DM</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )
      ) : communityGateError ? (
        <div className="space-y-3 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-6 text-center text-xs text-amber-200">
          <p>{communityGateError}</p>
          <Link
            href="/phim18/cong-dong"
            target="_blank"
            className="inline-flex items-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/20 px-3.5 py-2 text-xs font-bold text-amber-100 hover:bg-amber-500/30"
          >
            <ExternalLink className="size-3.5" />
            <span>Mở Cộng đồng 18+</span>
          </Link>
        </div>
      ) : communityPosts.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-8 text-center text-xs text-muted">
          Chưa có bài viết cộng đồng nào khớp bộ lọc.
        </div>
      ) : (
        <div className="space-y-2.5">
          {communityPosts.map((post) => {
            const images = post.images ?? [];
            const isMod = ["mod", "moderator", "admin"].includes(
              String(post.communityRole ?? "").trim().toLowerCase(),
            );
            return (
              <div
                key={String(post.id)}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-3.5 sm:flex-row sm:items-start"
              >
                <div className="flex min-w-0 flex-1 gap-3">
                  {images.length > 0 && (
                    <div className="relative size-16 shrink-0 overflow-hidden rounded-xl border border-border bg-canvas">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={images[0]}
                        alt=""
                        className="size-full object-cover"
                      />
                      <span className="absolute bottom-0.5 right-0.5 inline-flex items-center gap-0.5 rounded bg-black/75 px-1 text-[9px] font-bold text-white">
                        <ImageIcon className="size-2.5" />
                        {images.length}
                      </span>
                    </div>
                  )}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="font-bold text-fg">{post.authorName}</span>
                      {post.authorHandle && (
                        <span className="text-sky-400">@{post.authorHandle}</span>
                      )}
                      {post.vipActive && (
                        <span className="rounded-full bg-red-600/90 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          SUPERVIP
                        </span>
                      )}
                      {isMod && (
                        <span className="rounded-full bg-violet-600/90 px-1.5 py-0.5 text-[9px] font-bold text-white">
                          MOD
                        </span>
                      )}
                      <span className="text-muted">
                        · {new Date(post.createdAt).toLocaleString("vi-VN")}
                      </span>
                      {post.roomCode && (
                        <span className="rounded border border-brand/40 bg-brand/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-brand">
                          Phòng {post.roomCode}
                        </span>
                      )}
                    </div>
                    {post.title && (
                      <p className="text-xs font-bold text-fg">{post.title}</p>
                    )}
                    {post.content && (
                      <p className="line-clamp-3 whitespace-pre-line break-words text-xs text-fg/85">
                        {post.content}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                      <span>{post.likeCount} thích</span>
                      <span className="inline-flex items-center gap-1">
                        <MessageSquare className="size-3" />
                        {post.commentCount} bình luận
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <ImageIcon className="size-3" />
                        {images.length} ảnh
                      </span>
                    </div>
                  </div>
                </div>

                {canEdit && (
                  <button
                    type="button"
                    disabled={busyKey === `post-${post.id}`}
                    onClick={() => void handleDeleteCommunityPost(post)}
                    className="inline-flex shrink-0 items-center gap-1 self-start rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-[11px] font-semibold text-rose-300 transition hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <Trash2 className="size-3" />
                    <span>{busyKey === `post-${post.id}` ? "Đang xoá..." : "Xoá bài"}</span>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
