"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import {
  AdminApiError,
  clearAllSupportMessages,
  closeSupportTicket,
  deleteSupportMessage,
  deleteSupportTicket,
  listSupportTickets,
  markSupportTicketRead,
  replySupportTicket,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type SupportTicketSummary,
} from "../shared/admin-types";
import { SupportChatIcon } from "../shared/AdminIcons";

interface SupportInboxPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
  onOpenUserDrawer: (shortId: string) => void;
}

export function SupportInboxPanel({
  user,
  round,
  onNotify,
  onRefresh,
  onOpenUserDrawer,
}: SupportInboxPanelProps) {
  const [tickets, setTickets] = useState<SupportTicketSummary[] | null>(null);
  const [statusFilter, setStatusFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [confirmDeleteTicketId, setConfirmDeleteTicketId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const markingReadRef = useRef<Set<string>>(new Set());

  const canCreate = hasAdminPerm(user, "users", "create");
  const canEdit = hasAdminPerm(user, "users", "edit");
  const canDelete = hasAdminPerm(user, "users", "delete");

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const items = await listSupportTickets({ status: statusFilter, q: debouncedSearch });
        if (cancelled) return;
        setTickets(items);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được hộp thư hỗ trợ.");
        }
      }
    }

    void load();
    // Auto-poll 4s khi tab dang hien thi de dong bo tin nhan ho tro moi
    const pollTimer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void load();
      }
    }, 4000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
    };
  }, [debouncedSearch, round, statusFilter]);

  const activeTicket = useMemo(() => {
    if (!tickets || tickets.length === 0) return null;
    return tickets.find((t) => t.id === selectedId) ?? tickets[0];
  }, [selectedId, tickets]);

  const unreadCount = useMemo(
    () => (tickets ?? []).filter((t) => t.unreadByAdmin).length,
    [tickets],
  );

  const handleSelectTicket = useCallback(
    async (ticket: SupportTicketSummary) => {
      setSelectedId(ticket.id);
      setConfirmDeleteTicketId(null);

      if (!ticket.unreadByAdmin || (!canCreate && !canEdit)) return;
      if (markingReadRef.current.has(ticket.id)) return;
      markingReadRef.current.add(ticket.id);

      setTickets((prev) =>
        (prev ?? []).map((item) =>
          item.id === ticket.id ? { ...item, unreadByAdmin: false } : item,
        ),
      );

      try {
        const updated = await markSupportTicketRead(ticket.id);
        if (updated) {
          setTickets((prev) =>
            (prev ?? []).map((item) => (item.id === updated.id ? updated : item)),
          );
        }
        onRefresh();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không đánh dấu đã đọc được ticket.",
        );
      } finally {
        markingReadRef.current.delete(ticket.id);
      }
    },
    [canCreate, canEdit, onNotify, onRefresh],
  );

  const sendReply = useCallback(async () => {
    if (!activeTicket || !canCreate || sendingReply) return;
    const content = replyText.trim();
    if (!content) {
      onNotify("err", "Vui lòng nhập nội dung phản hồi.");
      return;
    }

    setSendingReply(true);
    try {
      const updated = await replySupportTicket(activeTicket.shortId, {
        ticketId: activeTicket.id,
        message: content,
        status: "replied",
      });
      setTickets((prev) =>
        (prev ?? []).map((item) => (item.id === updated.id ? updated : item)),
      );
      setReplyText("");
      onNotify("ok", `Đã gửi phản hồi tới ${updated.shortId}.`);
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không gửi được phản hồi.");
    } finally {
      setSendingReply(false);
    }
  }, [activeTicket, canCreate, onNotify, onRefresh, replyText, sendingReply]);

  const handleCloseTicket = useCallback(async () => {
    if (!activeTicket || (!canCreate && !canEdit) || busyAction) return;
    setBusyAction(`close:${activeTicket.id}`);
    try {
      const updated = await closeSupportTicket(activeTicket.id);
      setTickets((prev) =>
        (prev ?? []).map((item) => (item.id === updated.id ? updated : item)),
      );
      onNotify("ok", `Đã đóng ticket của ${updated.shortId}.`);
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không đóng được ticket.");
    } finally {
      setBusyAction(null);
    }
  }, [activeTicket, busyAction, canCreate, canEdit, onNotify, onRefresh]);

  const handleDeleteTicket = useCallback(
    async (ticket: SupportTicketSummary) => {
      if (!canDelete || busyAction) return;
      setBusyAction(`del-ticket:${ticket.id}`);
      try {
        await deleteSupportTicket(ticket.id);
        setTickets((prev) => (prev ?? []).filter((item) => item.id !== ticket.id));
        if (selectedId === ticket.id) {
          setSelectedId(null);
        }
        setConfirmDeleteTicketId(null);
        onNotify("ok", `Đã xoá ticket "${ticket.subject}".`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được ticket.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canDelete, onNotify, onRefresh, selectedId],
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      if (!activeTicket || !canDelete || busyAction) return;
      setBusyAction(`del-msg:${messageId}`);
      try {
        const updated = await deleteSupportMessage(activeTicket.id, messageId);
        setTickets((prev) =>
          (prev ?? []).map((item) => {
            if (item.id !== activeTicket.id) return item;
            if (updated) return updated;
            return {
              ...item,
              messages: item.messages.filter((m) => m.id !== messageId),
            };
          }),
        );
        onNotify("ok", "Đã xoá tin nhắn trong ticket.");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được tin nhắn.");
      } finally {
        setBusyAction(null);
      }
    },
    [activeTicket, busyAction, canDelete, onNotify, onRefresh],
  );

  const handleClearAllMessages = useCallback(async () => {
    if (!canDelete || busyAction) return;
    setBusyAction("clear-all");
    try {
      await clearAllSupportMessages();
      setTickets([]);
      setSelectedId(null);
      setConfirmClearAll(false);
      onNotify("ok", "Đã xoá sạch toàn bộ tin nhắn hỗ trợ.");
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không xoá sạch được hộp thư hỗ trợ.",
      );
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canDelete, onNotify, onRefresh]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 font-semibold text-fg">
            <span className="size-2 rounded-full bg-emerald-400" />
            Hộp thư hỗ trợ trực tiếp
          </span>
          <span className="rounded-full bg-chip px-2.5 py-0.5 text-[11px] font-semibold text-muted">
            {(tickets ?? []).length} phiên · {unreadCount} chưa đọc
          </span>
          <span className="text-[11px] text-muted">Tự động cập nhật mỗi 4 giây</span>
        </div>

        {canDelete && (
          <div className="flex items-center gap-2">
            {confirmClearAll ? (
              <>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => void handleClearAllMessages()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-45"
                >
                  <TrashIcon width={13} height={13} />
                  {busyAction === "clear-all" ? "Đang xoá…" : "Xác nhận xoá sạch"}
                </button>
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => setConfirmClearAll(false)}
                  className="rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-muted hover:text-fg"
                >
                  Huỷ
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={busyAction !== null || !tickets || tickets.length === 0}
                onClick={() => setConfirmClearAll(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-red-500/40 bg-red-600/90 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-40"
              >
                <TrashIcon width={13} height={13} />
                Xoá sạch toàn bộ tin nhắn
              </button>
            )}
          </div>
        )}
      </div>

      <div className="grid gap-5 xl:grid-cols-[360px_1fr]">
        <section className="flex flex-col rounded-2xl border border-border bg-surface/80 p-4">
          <div className="space-y-2.5">
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm USR-XXXXXX, tên hoặc tiêu đề..."
              className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
            />
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ["all", "Tất cả"],
                  ["open", "Mới mở"],
                  ["replied", "Đã trả lời"],
                  ["closed", "Đã đóng"],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setStatusFilter(id)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    statusFilter === id
                      ? "bg-brand text-brand-fg"
                      : "bg-chip text-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-3 max-h-[420px] flex-1 space-y-1.5 overflow-y-auto pr-1">
            {error ? (
              <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                {error}
              </p>
            ) : !tickets ? (
              <div className="skeleton h-32 rounded-xl" />
            ) : tickets.length === 0 ? (
              <p className="p-4 text-center text-xs text-muted">Không có phiên hỗ trợ nào.</p>
            ) : (
              tickets.map((t) => {
                const selected = activeTicket?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => void handleSelectTicket(t)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      selected
                        ? "border-brand/60 bg-brand/12"
                        : "border-border bg-canvas/50 hover:bg-surface-hover"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-brand">{t.shortId}</span>
                      <div className="flex items-center gap-1.5">
                        {t.unreadByAdmin && (
                          <span className="size-2 rounded-full bg-red-500" title="Chưa đọc" />
                        )}
                        <span className="rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-muted">
                          {t.status === "open"
                            ? "Đang mở"
                            : t.status === "replied"
                              ? "Đã trả lời"
                              : "Đã đóng"}
                        </span>
                      </div>
                    </div>
                    <p className="mt-1 truncate text-xs font-semibold text-fg">{t.subject}</p>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {t.userName} · <span suppressHydrationWarning>{relativeTime(t.updatedAt)}</span>
                    </p>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="flex min-h-[420px] flex-col rounded-2xl border border-border bg-surface/80 p-5">
          {!activeTicket ? (
            <div className="grid flex-1 place-items-center text-center text-xs text-muted">
              <div>
                <SupportChatIcon width={28} height={28} className="mx-auto mb-2 opacity-60" />
                Chọn một yêu cầu hỗ trợ bên trái để xem hội thoại và phản hồi.
              </div>
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
                <div>
                  <h3 className="text-sm font-bold text-fg">{activeTicket.subject}</h3>
                  <p className="text-xs text-muted">
                    {activeTicket.userName} ({activeTicket.userEmail || activeTicket.shortId})
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onOpenUserDrawer(activeTicket.shortId)}
                    className="rounded-full border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-fg hover:border-brand/50"
                  >
                    Mở hồ sơ {activeTicket.shortId}
                  </button>
                  {canDelete && (
                    confirmDeleteTicketId === activeTicket.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleDeleteTicket(activeTicket)}
                          className="rounded-full bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500 disabled:opacity-45"
                        >
                          {busyAction === `del-ticket:${activeTicket.id}` ? "Đang xoá…" : "Xác nhận xoá"}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => setConfirmDeleteTicketId(null)}
                          className="rounded-full border border-border bg-canvas px-2.5 py-1.5 text-xs text-muted hover:text-fg"
                        >
                          Huỷ
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={() => setConfirmDeleteTicketId(activeTicket.id)}
                        className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-3 py-1.5 text-xs font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-45"
                      >
                        <TrashIcon width={12} height={12} />
                        Xoá ticket
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="my-4 max-h-[300px] flex-1 space-y-2.5 overflow-y-auto pr-1">
                {activeTicket.messages.length === 0 ? (
                  <p className="py-8 text-center text-xs text-muted">
                    Ticket chưa có tin nhắn nào.
                  </p>
                ) : (
                  activeTicket.messages.map((msg) => {
                    const isAdmin = msg.senderType === "admin";
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isAdmin ? "items-end" : "items-start"}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                            isAdmin
                              ? "bg-brand text-brand-fg"
                              : "border border-border bg-canvas text-fg"
                          }`}
                        >
                          <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-bold opacity-80">
                            <span>
                              {msg.senderName} ·{" "}
                              <span suppressHydrationWarning>{relativeTime(msg.createdAt)}</span>
                            </span>
                            {canDelete && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => void handleDeleteMessage(msg.id)}
                                title="Xoá tin nhắn"
                                className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-semibold transition disabled:opacity-40 ${
                                  isAdmin
                                    ? "bg-black/15 text-brand-fg hover:bg-black/30"
                                    : "bg-red-500/10 text-red-300 hover:bg-red-500/20"
                                }`}
                              >
                                <TrashIcon width={10} height={10} />
                                Xoá
                              </button>
                            )}
                          </div>
                          <p className="whitespace-pre-wrap">{msg.content}</p>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {(canCreate || canEdit) && (
                <div className="space-y-2 border-t border-border pt-3">
                  {canCreate && (
                    <textarea
                      rows={2}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Nhập tin nhắn phản hồi trực tiếp tới người xem..."
                      className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
                    />
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    {activeTicket.status !== "closed" && (
                      <button
                        type="button"
                        disabled={sendingReply || busyAction !== null}
                        onClick={() => void handleCloseTicket()}
                        className="rounded-full border border-border bg-chip px-3.5 py-1.5 text-xs font-semibold text-fg hover:bg-chip-hover disabled:opacity-45"
                      >
                        {busyAction === `close:${activeTicket.id}` ? "Đang đóng…" : "Đóng ticket"}
                      </button>
                    )}
                    {canCreate && (
                      <button
                        type="button"
                        disabled={sendingReply || busyAction !== null || !replyText.trim()}
                        onClick={() => void sendReply()}
                        className="rounded-full bg-brand px-4 py-1.5 text-xs font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                      >
                        {sendingReply ? "Đang gửi…" : "Gửi phản hồi"}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
