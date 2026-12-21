"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { SearchIcon, TrashIcon } from "@/components/ui/icons";
import { DANMAKU_COLOR_PRESETS } from "@/components/watch/DanmakuOverlay";
import { relativeTime } from "@/lib/format";
import { getMemeStickerById, MemeStickerGraphic } from "@/lib/meme-stickers";
import { resolveRoomGifDisplayUrl } from "@/lib/room";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { MegaphoneIcon, RefreshIcon } from "../shared/AdminIcons";
import {
  clearAdminCommunityChat,
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  deleteAdminCommunityChat,
  deleteAdminForumTopic,
  getAdminCommunityConfig,
  listAdminAnnouncements,
  listAdminCommunityChat,
  listAdminForumTopics,
  patchAdminCommunityChat,
  patchAdminForumTopic,
  saveAdminCommunityConfig,
  sendAdminPublicDanmaku,
} from "../shared/community-api";
import type {
  AdminCommunityAnnouncement,
  AdminCommunityChatMessage,
  AdminForumTopic,
} from "../shared/community-types";

interface CommunityForumAdminPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

function renderBadge(raw: string | null | undefined) {
  const norm = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (norm === "mod" || norm === "moderator") {
    return (
      <span className="inline-flex items-center rounded border border-purple-400/50 bg-purple-600/90 px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-white">
        Mod
      </span>
    );
  }
  if (norm === "vip" || norm === "supervip") {
    return (
      <span className="inline-flex items-center rounded border border-red-400/50 bg-red-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
        VIP
      </span>
    );
  }
  return null;
}

export function CommunityForumAdminPanel({
  user,
  round,
  onNotify,
  onRefresh,
}: CommunityForumAdminPanelProps) {
  const [announcements, setAnnouncements] = useState<AdminCommunityAnnouncement[]>([]);
  const [topics, setTopics] = useState<AdminForumTopic[]>([]);
  const [messages, setMessages] = useState<AdminCommunityChatMessage[]>([]);
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);
  const [topicQuery, setTopicQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingChat, setLoadingChat] = useState(false);

  const [annTitle, setAnnTitle] = useState("");
  const [annMessage, setAnnMessage] = useState("");
  const [sendingAnn, setSendingAnn] = useState(false);

  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingMsgText, setEditingMsgText] = useState("");
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [danmakuEnabled, setDanmakuEnabled] = useState(true);
  const [savingDanmakuCfg, setSavingDanmakuCfg] = useState(false);
  const [dmScope, setDmScope] = useState<"all_public" | "movie">("all_public");
  const [dmProvider, setDmProvider] = useState("kkphim");
  const [dmSlug, setDmSlug] = useState("");
  const [dmColor, setDmColor] = useState<string>(DANMAKU_COLOR_PRESETS[0].hex);
  const [dmText, setDmText] = useState("");
  const [sendingDm, setSendingDm] = useState(false);

  const canEdit = hasAdminPerm(user, "rooms", "edit");
  const canCreate = hasAdminPerm(user, "rooms", "create") || canEdit;
  const canDelete = hasAdminPerm(user, "rooms", "delete");

  const loadAll = useCallback(async (topicId: string | null) => {
    const [annRes, topicRes, chatRes, cfgRes] = await Promise.allSettled([
      listAdminAnnouncements(),
      listAdminForumTopics(),
      listAdminCommunityChat(topicId),
      getAdminCommunityConfig(),
    ]);
    if (annRes.status === "fulfilled") setAnnouncements(annRes.value);
    if (topicRes.status === "fulfilled") setTopics(topicRes.value);
    if (chatRes.status === "fulfilled") setMessages(chatRes.value);
    if (cfgRes.status === "fulfilled") setDanmakuEnabled(Boolean(cfgRes.value.danmakuEnabled));
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      await loadAll(selectedTopicId);
      if (!cancelled) setLoading(false);
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [loadAll, round, selectedTopicId]);

  const reloadChat = useCallback(
    async (topicId: string | null) => {
      setLoadingChat(true);
      try {
        const list = await listAdminCommunityChat(topicId);
        setMessages(list);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không tải được tin nhắn cộng đồng.",
        );
      } finally {
        setLoadingChat(false);
      }
    },
    [onNotify],
  );

  const handleCreateAnnouncement = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || sendingAnn || !annMessage.trim()) return;
      setSendingAnn(true);
      try {
        const created = await createAdminAnnouncement({
          title: annTitle.trim() || "Thông báo tổng",
          message: annMessage.trim(),
        });
        setAnnouncements((prev) => [created, ...prev.filter((a) => a.id !== created.id)]);
        setAnnTitle("");
        setAnnMessage("");
        onNotify("ok", "Đã phát thông báo tổng lên trang Cộng đồng.");
        onRefresh();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không gửi được thông báo tổng.",
        );
      } finally {
        setSendingAnn(false);
      }
    },
    [annMessage, annTitle, canCreate, onNotify, onRefresh, sendingAnn],
  );

  const handleDeleteAnnouncement = useCallback(
    async (id: string) => {
      if (!canDelete || busyId) return;
      setBusyId(`ann-${id}`);
      try {
        await deleteAdminAnnouncement(id);
        setAnnouncements((prev) => prev.filter((a) => a.id !== id));
        onNotify("ok", "Đã xoá thông báo tổng.");
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không xoá được thông báo tổng.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canDelete, onNotify],
  );

  const handlePatchTopic = useCallback(
    async (topic: AdminForumTopic, patch: { pinned?: boolean; locked?: boolean }) => {
      if (!canEdit || busyId) return;
      setBusyId(`topic-${topic.id}`);
      try {
        const updated = await patchAdminForumTopic(topic.id, patch);
        setTopics((prev) => prev.map((t) => (t.id === topic.id ? updated : t)));
        onNotify("ok", `Đã cập nhật chủ đề "${topic.title}".`);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được chủ đề.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, onNotify],
  );

  const handleDeleteTopic = useCallback(
    async (topic: AdminForumTopic) => {
      if (!canDelete || busyId) return;
      setBusyId(`topic-del-${topic.id}`);
      try {
        await deleteAdminForumTopic(topic.id);
        setTopics((prev) => prev.filter((t) => t.id !== topic.id));
        if (selectedTopicId === topic.id) setSelectedTopicId(null);
        onNotify("ok", `Đã xoá chủ đề "${topic.title}".`);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không xoá được chủ đề.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canDelete, onNotify, selectedTopicId],
  );

  const handleSaveEditMessage = useCallback(
    async (event: FormEvent, messageId: string) => {
      event.preventDefault();
      if (!canEdit || !editingMsgText.trim() || busyId) return;
      setBusyId(`msg-edit-${messageId}`);
      try {
        const updated = await patchAdminCommunityChat(messageId, editingMsgText.trim());
        setMessages((prev) => prev.map((m) => (m.id === messageId ? updated : m)));
        setEditingMsgId(null);
        setEditingMsgText("");
        onNotify("ok", "Đã sửa nội dung tin nhắn.");
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không sửa được tin nhắn.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, editingMsgText, onNotify],
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      if (!canDelete || busyId) return;
      setBusyId(`msg-del-${messageId}`);
      try {
        await deleteAdminCommunityChat(messageId);
        setMessages((prev) => prev.filter((m) => m.id !== messageId));
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không xoá được tin nhắn.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canDelete, onNotify],
  );

  const handleClearChat = useCallback(async () => {
    if (!canDelete || busyId) return;
    if (!confirmClearChat) {
      setConfirmClearChat(true);
      return;
    }
    setBusyId("clear-chat");
    try {
      await clearAdminCommunityChat(selectedTopicId);
      setMessages([]);
      setConfirmClearChat(false);
      onNotify("ok", "Đã xoá sạch toàn bộ tin nhắn phòng chat cộng đồng.");
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không xoá sạch được tin nhắn.",
      );
    } finally {
      setBusyId(null);
    }
  }, [busyId, canDelete, confirmClearChat, onNotify, selectedTopicId]);

  const handleToggleDanmaku = useCallback(async () => {
    if (!canEdit || savingDanmakuCfg) return;
    setSavingDanmakuCfg(true);
    try {
      const saved = await saveAdminCommunityConfig({ danmakuEnabled: !danmakuEnabled });
      setDanmakuEnabled(Boolean(saved.danmakuEnabled));
      onNotify(
        "ok",
        saved.danmakuEnabled
          ? "Đã BẬT Danmaku trên toàn hệ thống."
          : "Đã TẮT Danmaku trên toàn hệ thống.",
      );
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không cập nhật được cấu hình Danmaku.",
      );
    } finally {
      setSavingDanmakuCfg(false);
    }
  }, [canEdit, danmakuEnabled, onNotify, onRefresh, savingDanmakuCfg]);

  const handleSendPublicDanmaku = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || sendingDm || !dmText.trim()) return;
      if (dmScope === "movie" && !dmSlug.trim()) {
        onNotify("err", "Vui lòng nhập slug phim khi chọn phạm vi theo phim.");
        return;
      }
      setSendingDm(true);
      try {
        await sendAdminPublicDanmaku({
          scope: dmScope,
          ...(dmScope === "movie" ? { provider: dmProvider.trim() || "kkphim", slug: dmSlug.trim() } : {}),
          text: dmText.trim(),
          color: dmColor,
        });
        setDmText("");
        onNotify(
          "ok",
          dmScope === "all_public"
            ? "Đã phát Danmaku tới toàn bộ trang xem phim công khai."
            : `Đã phát Danmaku tới phim ${dmSlug.trim()}.`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không gửi được Danmaku công khai.",
        );
      } finally {
        setSendingDm(false);
      }
    },
    [canEdit, dmColor, dmProvider, dmScope, dmSlug, dmText, onNotify, sendingDm],
  );

  const sortedTopics = useMemo(() => {
    const q = topicQuery.trim().toLowerCase();
    const filtered = q
      ? topics.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            (t.content ?? "").toLowerCase().includes(q) ||
            (t.authorName ?? "").toLowerCase().includes(q),
        )
      : topics;
    return [...filtered].sort((a, b) => Number(b.pinned) - Number(a.pinned));
  }, [topicQuery, topics]);

  if (loading) {
    return <div className="skeleton h-64 rounded-2xl" />;
  }

  return (
    <div className="space-y-6 text-xs">
      <section className="space-y-4 rounded-2xl border border-violet-400/35 bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center rounded border border-violet-400/50 bg-violet-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-white">
                Danmaku
              </span>
              <h3 className="text-sm font-bold text-fg">
                Điều khiển Danmaku &amp; Phát chữ chạy Công khai
              </h3>
            </div>
            <p className="mt-0.5 text-[11px] text-muted">
              Bật/tắt Danmaku toàn hệ thống (đồng bộ tức thì tới trang xem phim và WatchRoom) hoặc phát Danmaku công khai.
            </p>
          </div>

          <button
            type="button"
            disabled={!canEdit || savingDanmakuCfg}
            onClick={() => void handleToggleDanmaku()}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 font-bold transition disabled:opacity-50 ${
              danmakuEnabled
                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-red-400/50 bg-red-500/15 text-red-300 hover:bg-red-500/25"
            }`}
          >
            <span
              className={`size-2 rounded-full ${danmakuEnabled ? "bg-emerald-400" : "bg-red-400"}`}
            />
            <span>
              {savingDanmakuCfg
                ? "Đang lưu..."
                : danmakuEnabled
                  ? "Danmaku: Đang BẬT"
                  : "Danmaku: Đang TẮT"}
            </span>
          </button>
        </div>

        {canEdit && (
          <form onSubmit={handleSendPublicDanmaku} className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-muted">Phạm vi công khai:</span>
                <button
                  type="button"
                  onClick={() => setDmScope("all_public")}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    dmScope === "all_public"
                      ? "border-violet-400 bg-violet-600 text-white"
                      : "border-border bg-canvas text-fg hover:border-violet-400/50"
                  }`}
                >
                  Toàn bộ web xem phim công khai
                </button>
                <button
                  type="button"
                  onClick={() => setDmScope("movie")}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    dmScope === "movie"
                      ? "border-violet-400 bg-violet-600 text-white"
                      : "border-border bg-canvas text-fg hover:border-violet-400/50"
                  }`}
                >
                  Chỉ 1 phim cụ thể
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {DANMAKU_COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.label}
                    aria-label={`Chọn màu ${preset.label}`}
                    onClick={() => setDmColor(preset.hex)}
                    className={`size-5 rounded-full border transition ${
                      dmColor === preset.hex
                        ? "scale-110 border-white ring-2 ring-violet-400"
                        : "border-white/30 opacity-80 hover:opacity-100"
                    }`}
                    style={{ backgroundColor: preset.hex }}
                  />
                ))}
              </div>
            </div>

            {dmScope === "movie" && (
              <div className="grid gap-2 sm:grid-cols-3">
                <select
                  value={dmProvider}
                  onChange={(e) => setDmProvider(e.target.value)}
                  aria-label="Nguồn phim"
                  className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-violet-400"
                >
                  <option value="kkphim">kkphim</option>
                  <option value="ophim">ophim</option>
                  <option value="nguonc">nguonc</option>
                  <option value="homelab">homelab</option>
                </select>
                <input
                  value={dmSlug}
                  onChange={(e) => setDmSlug(e.target.value)}
                  placeholder="Slug phim (vd: dao-hai-tac)..."
                  className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-violet-400 sm:col-span-2"
                />
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <input
                value={dmText}
                onChange={(e) => setDmText(e.target.value)}
                maxLength={140}
                disabled={!danmakuEnabled}
                placeholder={
                  danmakuEnabled
                    ? "Nhập nội dung Danmaku công khai (không ảnh hưởng WatchRoom)..."
                    : "Bật lại Danmaku ở nút trên để gửi..."
                }
                className="min-w-[200px] flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-violet-400 disabled:opacity-50"
              />
              <button
                type="submit"
                disabled={!danmakuEnabled || sendingDm || !dmText.trim()}
                className="rounded-xl bg-violet-600 px-4 py-2 font-bold text-white hover:brightness-110 disabled:opacity-45"
              >
                {sendingDm ? "Đang phát..." : "Phát Danmaku công khai"}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="space-y-4 rounded-2xl border border-purple-400/35 bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {renderBadge("mod")}
            <div>
              <h3 className="text-sm font-bold text-fg">Thông báo tổng Trang Cộng đồng (/cong-dong)</h3>
              <p className="text-[11px] text-muted">
                Hiển thị banner nổi bật kèm huy hiệu Mod tím ngay đầu trang diễn đàn & chat cộng đồng.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadAll(selectedTopicId)}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 font-semibold text-fg hover:border-brand/50"
          >
            <RefreshIcon width={13} height={13} />
            <span>Làm mới</span>
          </button>
        </div>

        {canCreate && (
          <form onSubmit={handleCreateAnnouncement} className="grid gap-2.5 sm:grid-cols-4">
            <input
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              maxLength={120}
              placeholder="Tiêu đề thông báo (vd: Thông báo bảo trì)..."
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-purple-400"
            />
            <input
              required
              value={annMessage}
              onChange={(e) => setAnnMessage(e.target.value)}
              maxLength={500}
              placeholder="Nội dung thông báo tổng..."
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-purple-400 sm:col-span-2"
            />
            <button
              type="submit"
              disabled={sendingAnn || !annMessage.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 font-bold text-white hover:brightness-110 disabled:opacity-45"
            >
              <MegaphoneIcon width={14} height={14} />
              <span>{sendingAnn ? "Đang gửi..." : "Phát thông báo tổng"}</span>
            </button>
          </form>
        )}

        {announcements.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
            Chưa có thông báo tổng nào đang hiển thị.
          </p>
        ) : (
          <div className="space-y-2">
            {announcements.map((ann) => (
              <div
                key={ann.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-purple-400/35 bg-purple-950/15 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    {renderBadge(ann.authorBadge ?? "mod")}
                    <span className="font-bold text-fg">{ann.title || "Thông báo tổng"}</span>
                    <span className="text-[11px] text-muted" suppressHydrationWarning>
                      {ann.authorName || "Điều phối viên"} · {relativeTime(ann.createdAt) ?? ann.createdAt}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-fg/90">
                    {ann.message || ann.content}
                  </p>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => void handleDeleteAnnouncement(ann.id)}
                    className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-45"
                  >
                    <TrashIcon width={12} height={12} />
                    <span>Xoá</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_1.15fr]">
        <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-fg">Chủ đề Diễn đàn ({topics.length})</h3>
            <div className="relative min-w-[200px] flex-1 max-w-xs">
              <SearchIcon
                width={13}
                height={13}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                value={topicQuery}
                onChange={(e) => setTopicQuery(e.target.value)}
                placeholder="Tìm tiêu đề, tác giả..."
                className="w-full rounded-full border border-border bg-canvas py-1.5 pl-8 pr-3 text-xs text-fg outline-none focus:border-brand/60"
              />
            </div>
          </div>

          {sortedTopics.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted">
              Chưa có chủ đề diễn đàn nào.
            </p>
          ) : (
            <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {sortedTopics.map((topic) => (
                <article
                  key={topic.id}
                  className={`rounded-xl border p-3 ${
                    selectedTopicId === topic.id
                      ? "border-brand bg-brand/10"
                      : "border-border bg-canvas/55"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {topic.pinned && (
                          <span className="rounded bg-brand/20 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                            Ghim
                          </span>
                        )}
                        {topic.locked && (
                          <span className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-bold text-red-300">
                            Đã khoá
                          </span>
                        )}
                        <h4 className="font-bold text-fg">{topic.title}</h4>
                      </div>
                      {topic.content && (
                        <p className="mt-1 line-clamp-2 text-muted">{topic.content}</p>
                      )}
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                        <span className="font-semibold text-fg">{topic.authorName || "Thành viên"}</span>
                        {renderBadge(topic.authorBadge)}
                        <span>· {topic.messageCount ?? topic.replyCount ?? 0} bình luận ·</span>
                        <span suppressHydrationWarning>{relativeTime(topic.createdAt) ?? topic.createdAt}</span>
                      </div>
                    </div>
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-border/70 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTopicId(topic.id);
                        void reloadChat(topic.id);
                      }}
                      className="rounded-full border border-border bg-surface px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50"
                    >
                      Xem tin nhắn
                    </button>
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => void handlePatchTopic(topic, { pinned: !topic.pinned })}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            topic.pinned
                              ? "bg-brand text-brand-fg"
                              : "border border-border bg-surface text-fg hover:border-brand/50"
                          }`}
                        >
                          {topic.pinned ? "Bỏ ghim" : "Ghim"}
                        </button>
                        <button
                          type="button"
                          disabled={Boolean(busyId)}
                          onClick={() => void handlePatchTopic(topic, { locked: !topic.locked })}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                            topic.locked
                              ? "bg-amber-500/20 text-amber-300"
                              : "border border-border bg-surface text-fg hover:border-amber-500/50"
                          }`}
                        >
                          {topic.locked ? "Mở khoá" : "Khoá"}
                        </button>
                      </>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        disabled={Boolean(busyId)}
                        onClick={() => void handleDeleteTopic(topic)}
                        className="rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20"
                      >
                        Xoá
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-fg">
                Kiểm duyệt Tin nhắn ({messages.length})
              </h3>
              <p className="text-[11px] text-muted">
                {selectedTopicId
                  ? `Đang xem thảo luận của chủ đề: ${topics.find((t) => t.id === selectedTopicId)?.title ?? selectedTopicId}`
                  : "Đang xem Phòng Chat Cộng Đồng Chung"}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedTopicId ?? ""}
                onChange={(e) => {
                  const next = e.target.value || null;
                  setSelectedTopicId(next);
                  setConfirmClearChat(false);
                  void reloadChat(next);
                }}
                aria-label="Chọn luồng chat"
                className="rounded-full border border-border bg-canvas px-3 py-1.5 text-xs text-fg outline-none focus:border-brand/60"
              >
                <option value="">Phòng Chat Chung</option>
                {topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    Topic: {t.title}
                  </option>
                ))}
              </select>

              {canDelete && messages.length > 0 && (
                <button
                  type="button"
                  disabled={Boolean(busyId)}
                  onClick={() => void handleClearChat()}
                  onMouseLeave={() => setConfirmClearChat(false)}
                  className={`rounded-full px-3 py-1.5 text-xs font-semibold transition disabled:opacity-45 ${
                    confirmClearChat
                      ? "bg-red-600 text-white"
                      : "border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                  }`}
                >
                  {confirmClearChat ? "Xác nhận xoá sạch?" : "Xoá sạch tin nhắn"}
                </button>
              )}
            </div>
          </div>

          {loadingChat ? (
            <div className="skeleton h-48 rounded-xl" />
          ) : messages.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted">
              Không có tin nhắn nào trong luồng này.
            </p>
          ) : (
            <div className="max-h-[480px] space-y-2 overflow-y-auto pr-1">
              {messages.map((msg) => {
                const isEditing = editingMsgId === msg.id;
                return (
                  <div
                    key={msg.id}
                    className="rounded-xl border border-border bg-canvas/55 px-3.5 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-bold text-fg">{msg.authorName || "Thành viên"}</span>
                        {renderBadge(msg.authorBadge ?? msg.badge)}
                        {msg.authorShortId && (
                          <span className="font-mono text-[10px] text-muted">
                            #{msg.authorShortId}
                          </span>
                        )}
                        <span className="text-[10px] text-muted" suppressHydrationWarning>
                          {relativeTime(msg.createdAt) ?? msg.createdAt}
                        </span>
                      </div>

                      {!isEditing && (
                        <div className="flex items-center gap-1.5">
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMsgId(msg.id);
                                setEditingMsgText(msg.text || msg.content || "");
                              }}
                              className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[10px] font-semibold text-fg hover:border-brand/50"
                            >
                              Sửa
                            </button>
                          )}
                          {canDelete && (
                            <button
                              type="button"
                              disabled={Boolean(busyId)}
                              onClick={() => void handleDeleteMessage(msg.id)}
                              className="rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-red-300 hover:bg-red-500/20"
                            >
                              Xoá
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {isEditing ? (
                      <form
                        onSubmit={(e) => void handleSaveEditMessage(e, msg.id)}
                        className="mt-2 flex flex-wrap gap-2"
                      >
                        <input
                          value={editingMsgText}
                          onChange={(e) => setEditingMsgText(e.target.value)}
                          maxLength={500}
                          className="min-w-[180px] flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-fg outline-none focus:border-brand/60"
                        />
                        <button
                          type="submit"
                          disabled={!editingMsgText.trim() || Boolean(busyId)}
                          className="rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-brand-fg"
                        >
                          Lưu
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMsgId(null);
                            setEditingMsgText("");
                          }}
                          className="rounded-full bg-chip px-3 py-1 text-[11px] font-semibold text-fg"
                        >
                          Huỷ
                        </button>
                      </form>
                    ) : (
                      <div className="mt-1 space-y-1.5">
                        {(msg.text || msg.content) && (
                          <p className="whitespace-pre-wrap break-words text-fg/90">
                            {msg.text || msg.content}
                          </p>
                        )}
                        {(() => {
                          const sticker = msg.stickerId
                            ? getMemeStickerById(msg.stickerId)
                            : undefined;
                          const displayGif = resolveRoomGifDisplayUrl(msg.gifUrl);
                          return (
                            <>
                              {sticker && (
                                <div className="inline-block">
                                  <MemeStickerGraphic
                                    sticker={sticker}
                                    size={64}
                                    className="rounded-xl"
                                  />
                                </div>
                              )}
                              {displayGif && (
                                <div>
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img
                                    src={displayGif}
                                    alt="Ảnh GIF cộng đồng"
                                    loading="lazy"
                                    className="max-h-36 max-w-full rounded-xl border border-border bg-black/20 object-contain"
                                  />
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
