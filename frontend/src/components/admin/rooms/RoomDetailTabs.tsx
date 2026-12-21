"use client";

import type { FormEvent } from "react";

import { TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { BanShieldIcon, MegaphoneIcon } from "../shared/AdminIcons";
import type { AdminRoomMember, AdminRoomMessage } from "../shared/community-types";

function formatMsRelative(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "vừa xong";
  return relativeTime(new Date(ms).toISOString()) ?? "vừa xong";
}

function formatClock(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "";
  return new Date(ms).toLocaleTimeString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

interface RoomMembersTabProps {
  members: AdminRoomMember[];
  canEdit: boolean;
  busyAction: string | null;
  kickReason: string;
  onChangeKickReason: (value: string) => void;
  onToggleMute: (member: AdminRoomMember) => void;
  onToggleVoiceMute?: (member: AdminRoomMember) => void;
  onKick: (member: AdminRoomMember, banIp: boolean) => void;
}

export function RoomMembersTab({
  members,
  canEdit,
  busyAction,
  kickReason,
  onChangeKickReason,
  onToggleMute,
  onToggleVoiceMute,
  onKick,
}: RoomMembersTabProps) {
  return (
    <div className="space-y-3">
      {canEdit && (
        <input
          value={kickReason}
          onChange={(e) => onChangeKickReason(e.target.value)}
          placeholder="Lý do kích / chặn IP (áp dụng khi bấm Kích bên dưới)..."
          maxLength={140}
          className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
        />
      )}

      {members.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted">
          Phòng hiện không có thành viên nào.
        </p>
      ) : (
        <div className="space-y-2">
          {members.map((member) => (
            <div
              key={member.memberId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas/55 p-3"
            >
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: member.color || "#c9a45c" }}
                  />
                  <span className="font-bold text-fg">{member.name}</span>
                  {member.host && (
                    <span className="rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold text-brand">
                      Chủ phòng
                    </span>
                  )}
                  {member.muted && (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      Đã tắt chat
                    </span>
                  )}
                  {member.voiceMuted && (
                    <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-bold text-rose-300">
                      Đã khoá mic
                    </span>
                  )}
                  <span className="rounded-full bg-chip px-2 py-0.5 font-mono text-[10px] text-fg">
                    {member.shortId || "Khách"}
                  </span>
                </div>
                <p className="truncate font-mono text-[11px] text-muted" title={member.userAgent ?? ""}>
                  IP: {member.ip || "—"} · Vào{" "}
                  <span suppressHydrationWarning>{formatMsRelative(member.joinedAtMs)}</span>
                  {member.userAgent ? ` · ${member.userAgent}` : ""}
                </p>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => onToggleMute(member)}
                    className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
                      member.muted
                        ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                        : "border border-border bg-surface text-fg hover:border-amber-500/50"
                    }`}
                  >
                    {member.muted ? "Mở chat" : "Tắt chat"}
                  </button>
                  {onToggleVoiceMute && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => onToggleVoiceMute(member)}
                      className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
                        member.voiceMuted
                          ? "bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                          : "border border-border bg-surface text-fg hover:border-rose-500/50"
                      }`}
                    >
                      {member.voiceMuted ? "Mở mic" : "Khoá mic"}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => onKick(member, false)}
                    className="rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold text-fg hover:border-red-500/40 hover:text-red-300 disabled:opacity-45"
                  >
                    Kích
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busyAction) || !member.ip}
                    title={member.ip ? `Kích và chặn IP ${member.ip}` : "Không rõ IP thành viên"}
                    onClick={() => onKick(member, true)}
                    className="inline-flex items-center gap-1 rounded-full border border-red-500/40 bg-red-500/10 px-3 py-1 text-[11px] font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-40"
                  >
                    <BanShieldIcon width={12} height={12} />
                    <span>Kích & Chặn IP</span>
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

interface RoomChatTabProps {
  messages: AdminRoomMessage[];
  canEdit: boolean;
  canDelete: boolean;
  busyAction: string | null;
  noticeText: string;
  confirmClearChat: boolean;
  onChangeNotice: (value: string) => void;
  onSendNotice: (event: FormEvent) => void;
  onClearChat: () => void;
  onResetClearConfirm: () => void;
  onDeleteMessage: (messageId: string) => void;
}

export function RoomChatTab({
  messages,
  canEdit,
  canDelete,
  busyAction,
  noticeText,
  confirmClearChat,
  onChangeNotice,
  onSendNotice,
  onClearChat,
  onResetClearConfirm,
  onDeleteMessage,
}: RoomChatTabProps) {
  return (
    <div className="space-y-4">
      {canEdit && (
        <form
          onSubmit={onSendNotice}
          className="flex flex-wrap gap-2 rounded-xl border border-border bg-canvas/60 p-3"
        >
          <input
            value={noticeText}
            onChange={(e) => onChangeNotice(e.target.value)}
            placeholder="Gửi thông báo nổi từ Admin vào khung chat phòng..."
            maxLength={280}
            className="min-w-[200px] flex-1 rounded-xl border border-border bg-surface px-3 py-2 text-xs text-fg outline-none focus:border-brand/60"
          />
          <button
            type="submit"
            disabled={Boolean(busyAction) || !noticeText.trim()}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
          >
            <MegaphoneIcon width={13} height={13} />
            <span>Phát thông báo</span>
          </button>
        </form>
      )}

      <div className="flex items-center justify-between">
        <span className="font-semibold text-muted">
          Lịch sử tin nhắn gần nhất ({messages.length})
        </span>
        {canDelete && messages.length > 0 && (
          <button
            type="button"
            disabled={Boolean(busyAction)}
            onClick={onClearChat}
            onMouseLeave={onResetClearConfirm}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
              confirmClearChat
                ? "bg-red-600 text-white"
                : "border border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20"
            }`}
          >
            {confirmClearChat ? "Xác nhận xoá toàn bộ chat" : "Xoá sạch chat phòng"}
          </button>
        )}
      </div>

      {messages.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted">
          Chưa có tin nhắn nào trong phòng này.
        </p>
      ) : (
        <div className="space-y-2">
          {messages.map((msg) => {
            const senderName = msg.senderName ?? msg.name ?? "Khách";
            const senderColor = msg.senderColor ?? msg.color ?? "#c9a45c";
            const sentAtMs = msg.sentAtMs ?? msg.createdAtMs ?? 0;

            return (
              <div
                key={msg.id}
                className="flex items-start justify-between gap-3 rounded-xl border border-border bg-canvas/50 px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: senderColor }}
                    />
                    <span className="font-bold text-fg">{senderName}</span>
                    {msg.host && (
                      <span className="rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                        Host
                      </span>
                    )}
                    <span className="text-[10px] text-muted" suppressHydrationWarning>
                      {formatClock(sentAtMs)}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words text-fg/90">{msg.text}</p>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    aria-label="Xoá tin nhắn"
                    onClick={() => onDeleteMessage(msg.id)}
                    className="shrink-0 rounded-lg p-1.5 text-muted hover:bg-surface-hover hover:text-red-400 disabled:opacity-45"
                  >
                    <TrashIcon width={13} height={13} />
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
