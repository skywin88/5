"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { CloseIcon, PauseIcon, PlayIcon, TrashIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { RefreshIcon } from "../shared/AdminIcons";
import {
  clearAdminRoomChat,
  controlAdminRoom,
  deleteAdminRoom,
  deleteAdminRoomMessage,
  getAdminRoomDetail,
  kickAdminRoomMember,
  muteAdminRoomMember,
  sendAdminRoomNotice,
  voiceMuteAdminRoomMember,
} from "../shared/community-api";
import type { AdminRoomDetail, AdminRoomMember, RoomControlAction } from "../shared/community-types";
import { RoomChatTab, RoomMembersTab } from "./RoomDetailTabs";

type RoomDrawerTab = "members" | "chat";

interface RoomDetailDrawerProps {
  roomId: string;
  user: AdminAuthUser;
  onClose: () => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRoomChanged: () => void;
}

function formatPositionSec(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function RoomDetailDrawer({
  roomId,
  user,
  onClose,
  onNotify,
  onRoomChanged,
}: RoomDetailDrawerProps) {
  const [tab, setTab] = useState<RoomDrawerTab>("members");
  const [detail, setDetail] = useState<AdminRoomDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [noticeText, setNoticeText] = useState("");
  const [closeReason, setCloseReason] = useState("");
  const [kickReason, setKickReason] = useState("");
  const [confirmClearChat, setConfirmClearChat] = useState(false);
  const [confirmDeleteRoom, setConfirmDeleteRoom] = useState(false);

  const canEdit = hasAdminPerm(user, "rooms", "edit");
  const canDelete = hasAdminPerm(user, "rooms", "delete");

  const reloadDetail = useCallback(async () => {
    try {
      const next = await getAdminRoomDetail(roomId);
      setDetail(next);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được chi tiết phòng.");
    }
  }, [roomId]);

  useEffect(() => {
    let cancelled = false;
    async function initLoad() {
      try {
        const next = await getAdminRoomDetail(roomId);
        if (cancelled) return;
        setDetail(next);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được chi tiết phòng.");
        }
      }
    }
    void initLoad();
    return () => {
      cancelled = true;
    };
  }, [roomId]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleRoomControl = useCallback(
    async (action: RoomControlAction) => {
      if (!canEdit || busyAction) return;
      setBusyAction(`ctrl-${action}`);
      try {
        await controlAdminRoom(roomId, {
          action,
          ...(action === "close" && closeReason.trim() ? { reason: closeReason.trim() } : {}),
        });
        if (action === "close") {
          onNotify("ok", `Đã đóng phòng ${roomId}.`);
          onRoomChanged();
          onClose();
          return;
        }
        await reloadDetail();
        onRoomChanged();
        onNotify(
          "ok",
          action === "play" ? `Đã phát tiếp phòng ${roomId}.` : `Đã tạm dừng phòng ${roomId}.`,
        );
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không điều khiển được phòng.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, closeReason, onClose, onNotify, onRoomChanged, reloadDetail, roomId],
  );

  const handleDeleteRoom = useCallback(async () => {
    if (!canDelete || busyAction) return;
    if (!confirmDeleteRoom) {
      setConfirmDeleteRoom(true);
      return;
    }
    setBusyAction("delete-room");
    try {
      await deleteAdminRoom(roomId);
      onNotify("ok", `Đã xoá hoàn toàn phòng ${roomId}.`);
      onRoomChanged();
      onClose();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được phòng.");
    } finally {
      setBusyAction(null);
      setConfirmDeleteRoom(false);
    }
  }, [busyAction, canDelete, confirmDeleteRoom, onClose, onNotify, onRoomChanged, roomId]);

  const handleSendNotice = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || busyAction || !noticeText.trim()) return;
      setBusyAction("notice");
      try {
        await sendAdminRoomNotice(roomId, noticeText.trim());
        setNoticeText("");
        await reloadDetail();
        onRoomChanged();
        onNotify("ok", `Đã phát thông báo quản trị vào phòng ${roomId}.`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không gửi được thông báo.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, noticeText, onNotify, onRoomChanged, reloadDetail, roomId],
  );

  const handleToggleMute = useCallback(
    async (member: AdminRoomMember) => {
      if (!canEdit || busyAction) return;
      setBusyAction(`mute-${member.memberId}`);
      try {
        await muteAdminRoomMember(roomId, member.memberId, !member.muted);
        await reloadDetail();
        onNotify(
          "ok",
          member.muted ? `Đã bỏ tắt chat ${member.name}.` : `Đã tắt chat ${member.name}.`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được trạng thái chat.",
        );
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, onNotify, reloadDetail, roomId],
  );

  const handleToggleVoiceMute = useCallback(
    async (member: AdminRoomMember) => {
      if (!canEdit || busyAction) return;
      setBusyAction(`voice-mute-${member.memberId}`);
      try {
        await voiceMuteAdminRoomMember(roomId, member.memberId, !member.voiceMuted);
        await reloadDetail();
        onNotify(
          "ok",
          member.voiceMuted ? `Đã mở lại mic ${member.name}.` : `Đã khoá mic ${member.name}.`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được trạng thái mic.",
        );
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, onNotify, reloadDetail, roomId],
  );

  const handleKick = useCallback(
    async (member: AdminRoomMember, banIp: boolean) => {
      if (!canEdit || busyAction) return;
      setBusyAction(`kick-${member.memberId}`);
      try {
        await kickAdminRoomMember(roomId, member.memberId, {
          banIp,
          ...(kickReason.trim() ? { reason: kickReason.trim() } : {}),
        });
        await reloadDetail();
        onRoomChanged();
        onNotify(
          "ok",
          banIp
            ? `Đã kích ${member.name} và chặn IP khỏi phòng ${roomId}.`
            : `Đã kích ${member.name} khỏi phòng ${roomId}.`,
        );
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không kích được thành viên.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, kickReason, onNotify, onRoomChanged, reloadDetail, roomId],
  );

  const handleDeleteMessage = useCallback(
    async (messageId: string) => {
      if (!canDelete || busyAction) return;
      setBusyAction(`msg-${messageId}`);
      try {
        await deleteAdminRoomMessage(roomId, messageId);
        setDetail((prev) =>
          prev ? { ...prev, messages: prev.messages.filter((m) => m.id !== messageId) } : prev,
        );
        onRoomChanged();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được tin nhắn.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canDelete, onNotify, onRoomChanged, roomId],
  );

  const handleClearChat = useCallback(async () => {
    if (!canDelete || busyAction) return;
    if (!confirmClearChat) {
      setConfirmClearChat(true);
      return;
    }
    setBusyAction("clear-chat");
    try {
      await clearAdminRoomChat(roomId);
      setDetail((prev) => (prev ? { ...prev, messages: [] } : prev));
      setConfirmClearChat(false);
      onRoomChanged();
      onNotify("ok", `Đã xoá toàn bộ lịch sử chat phòng ${roomId}.`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không dọn được chat phòng.");
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canDelete, confirmClearChat, onNotify, onRoomChanged, roomId]);

  const onToggleMuteMember = useCallback(
    (m: AdminRoomMember) => void handleToggleMute(m),
    [handleToggleMute],
  );
  const onToggleVoiceMuteMember = useCallback(
    (m: AdminRoomMember) => void handleToggleVoiceMute(m),
    [handleToggleVoiceMute],
  );
  const onKickMember = useCallback(
    (m: AdminRoomMember, banIp: boolean) => void handleKick(m, banIp),
    [handleKick],
  );
  const onSubmitNotice = useCallback((e: FormEvent) => void handleSendNotice(e), [handleSendNotice]);
  const onTriggerClearChat = useCallback(() => void handleClearChat(), [handleClearChat]);
  const onTriggerDeleteMsg = useCallback((id: string) => void handleDeleteMessage(id), [handleDeleteMessage]);
  const resetClearConfirm = useCallback(() => setConfirmClearChat(false), []);
  const summary = detail?.summary;

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[120] flex justify-end">
      <div onClick={onClose} className="fixed inset-0 bg-black/70 backdrop-blur-xs" aria-hidden="true" />
      <aside className="relative z-10 flex h-full w-full max-w-3xl flex-col border-l border-border bg-surface shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-lg bg-brand/20 px-2.5 py-0.5 font-mono text-xs font-bold text-brand">
                Phòng {roomId}
              </span>
              {summary && (
                <>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      summary.playing ? "bg-emerald-500/20 text-emerald-300" : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {summary.playing ? "Đang phát" : "Tạm dừng"} · {formatPositionSec(summary.positionSec)}
                  </span>
                  {summary.hasPassword && (
                    <span className="rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-fg">
                      Có mật khẩu
                    </span>
                  )}
                  <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted">
                    {summary.controlMode === "everyone" ? "Ai cũng điều khiển" : "Chỉ chủ phòng"}
                  </span>
                  {summary.voiceCapable && (
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        summary.voiceEnabled
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-chip text-muted"
                      }`}
                    >
                      {summary.voiceEnabled ? "Voice bật" : "Voice tắt"}
                    </span>
                  )}
                </>
              )}
            </div>
            <h3 className="mt-1.5 truncate text-base font-bold text-fg">
              {summary?.movieName || "Đang tải thông tin phòng..."}
            </h3>
            {summary && (
              <p className="truncate text-xs text-muted">
                {summary.provider} · {summary.movieSlug}
                {summary.episodeName ? ` · Tập ${summary.episodeName}` : ""}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button type="button" onClick={() => void reloadDetail()} aria-label="Làm mới phòng" className="grid size-8 place-items-center rounded-full border border-border bg-canvas text-fg hover:border-brand/50">
              <RefreshIcon width={14} height={14} />
            </button>
            <button type="button" onClick={onClose} aria-label="Đóng thanh kiểm tra phòng" className="grid size-8 place-items-center rounded-full bg-chip text-fg hover:bg-chip-hover">
              <CloseIcon width={16} height={16} />
            </button>
          </div>
        </header>

        {(canEdit || canDelete) && summary && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-canvas/50 px-5 py-3 text-xs">
            {canEdit && (
              <>
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleRoomControl(summary.playing ? "pause" : "play")}
                  className="inline-flex items-center gap-1.5 rounded-full bg-brand px-3.5 py-1.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                >
                  {summary.playing ? <PauseIcon width={13} height={13} /> : <PlayIcon width={13} height={13} />}
                  <span>{summary.playing ? "Tạm dừng phòng" : "Phát tiếp phòng"}</span>
                </button>
                <input
                  value={closeReason}
                  onChange={(e) => setCloseReason(e.target.value)}
                  placeholder="Lý do đóng phòng (tuỳ chọn)..."
                  maxLength={140}
                  className="min-w-[170px] flex-1 rounded-full border border-border bg-canvas px-3 py-1.5 text-xs text-fg outline-none focus:border-brand/60"
                />
                <button
                  type="button"
                  disabled={Boolean(busyAction)}
                  onClick={() => void handleRoomControl("close")}
                  className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3.5 py-1.5 font-semibold text-amber-300 hover:bg-amber-500/25 disabled:opacity-45"
                >
                  Đóng phòng ngay
                </button>
              </>
            )}
            {canDelete && (
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleDeleteRoom()}
                onMouseLeave={() => setConfirmDeleteRoom(false)}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-semibold transition disabled:opacity-45 ${
                  confirmDeleteRoom ? "bg-red-600 text-white" : "border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
                }`}
              >
                <TrashIcon width={13} height={13} />
                <span>{confirmDeleteRoom ? "Bấm lần nữa để xoá" : "Xoá phòng"}</span>
              </button>
            )}
          </div>
        )}

        {detail && detail.bannedIps.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 border-b border-border bg-red-500/8 px-5 py-2 text-[11px]">
            <span className="font-semibold text-red-300">IP đang bị chặn trong phòng:</span>
            {detail.bannedIps.map((ip) => (
              <span key={ip} className="rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-red-200">
                {ip}
              </span>
            ))}
          </div>
        )}

        <nav className="flex gap-2 border-b border-border bg-canvas/40 px-5 py-2.5 text-xs">
          <button type="button" onClick={() => setTab("members")} className={`rounded-full px-3.5 py-1.5 font-semibold transition ${tab === "members" ? "bg-brand text-brand-fg" : "bg-chip text-muted hover:text-fg"}`}>
            Thành viên ({detail?.members.length ?? 0})
          </button>
          <button type="button" onClick={() => setTab("chat")} className={`rounded-full px-3.5 py-1.5 font-semibold transition ${tab === "chat" ? "bg-brand text-brand-fg" : "bg-chip text-muted hover:text-fg"}`}>
            Chat & Thông báo ({detail?.messages.length ?? 0})
          </button>
        </nav>

        <div className="flex-1 overflow-y-auto p-5 text-xs">
          {error ? (
            <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">{error}</p>
          ) : !detail ? (
            <div className="skeleton h-56 rounded-2xl" />
          ) : tab === "members" ? (
            <RoomMembersTab
              members={detail.members}
              canEdit={canEdit}
              busyAction={busyAction}
              kickReason={kickReason}
              onChangeKickReason={setKickReason}
              onToggleMute={onToggleMuteMember}
              onToggleVoiceMute={onToggleVoiceMuteMember}
              onKick={onKickMember}
            />
          ) : (
            <RoomChatTab
              messages={detail.messages}
              canEdit={canEdit}
              canDelete={canDelete}
              busyAction={busyAction}
              noticeText={noticeText}
              confirmClearChat={confirmClearChat}
              onChangeNotice={setNoticeText}
              onSendNotice={onSubmitNotice}
              onClearChat={onTriggerClearChat}
              onResetClearConfirm={resetClearConfirm}
              onDeleteMessage={onTriggerDeleteMsg}
            />
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
