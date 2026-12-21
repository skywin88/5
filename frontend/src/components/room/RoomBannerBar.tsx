"use client";

import type { RoomAdminNoticeState } from "@/components/room/useWatchRoomEvents";
import { CloseIcon, ThinSearchIcon, ThinWatchTogetherIcon } from "@/components/ui/icons";
import type { RoomControlMode } from "@/lib/room";

interface RoomBannerBarProps {
  roomId: string;
  hasPassword: boolean;
  isPublic?: boolean;
  unlimitedMembers?: boolean;
  controlMode: RoomControlMode;
  canControl: boolean;
  isHost: boolean;
  canDeleteRoom?: boolean;
  canTogglePublic?: boolean;
  voiceCapable?: boolean;
  voiceEnabled?: boolean;
  memberCount?: number;
  maxMembers?: number;
  copiedKind: "code" | "link" | null;
  settingsOpen: boolean;
  settingsMode: RoomControlMode;
  settingsPassword: string;
  settingsPublic?: boolean;
  settingsVoiceEnabled?: boolean;
  savingSettings: boolean;
  isEmbedOnly: boolean;
  syncNotice: string | null;
  adminNotice: RoomAdminNoticeState | null;
  onCopyCode: () => void;
  onCopyLink: () => void;
  onOpenSearch: () => void;
  onToggleSettings: () => void;
  onLeave: () => void;
  onDeleteRoom?: () => void;
  onChangeSettingsMode: (mode: RoomControlMode) => void;
  onChangeSettingsPassword: (password: string) => void;
  onChangeSettingsPublic?: (nextPublic: boolean) => void;
  onChangeSettingsVoiceEnabled?: (nextEnabled: boolean) => void;
  onSaveSettings: (clearPassword?: boolean) => void;
  onDismissAdminNotice: () => void;
}

function formatNoticeTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

/**
 * Thanh dieu khien tren dau trinh phat phong xem chung:
 * chia se ma/link, cai dat chu phong, thong bao dong bo va thong bao tu Quan tri vien.
 */
export function RoomBannerBar({
  roomId,
  hasPassword,
  isPublic = false,
  unlimitedMembers = false,
  controlMode,
  canControl,
  isHost,
  canDeleteRoom = false,
  canTogglePublic = false,
  voiceCapable = false,
  voiceEnabled = false,
  memberCount,
  maxMembers,
  copiedKind,
  settingsOpen,
  settingsMode,
  settingsPassword,
  settingsPublic = false,
  settingsVoiceEnabled = false,
  savingSettings,
  isEmbedOnly,
  syncNotice,
  adminNotice,
  onCopyCode,
  onCopyLink,
  onOpenSearch,
  onToggleSettings,
  onLeave,
  onDeleteRoom,
  onChangeSettingsMode,
  onChangeSettingsPassword,
  onChangeSettingsPublic,
  onChangeSettingsVoiceEnabled,
  onSaveSettings,
  onDismissAdminNotice,
}: RoomBannerBarProps) {
  return (
    <div className="mb-3 space-y-2">
      {adminNotice && (
        <div
          role="status"
          className="motion-fade-up flex items-start justify-between gap-3 rounded-2xl border border-amber-400/50 bg-amber-500/15 px-4 py-2.5 text-xs text-amber-100 shadow-sm"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-black">
                Thông báo Quản trị viên
              </span>
              <span className="text-[11px] text-amber-200/80">
                {formatNoticeTime(adminNotice.atMs)}
              </span>
            </div>
            <p className="mt-1 break-words text-sm font-medium text-fg">{adminNotice.message}</p>
          </div>
          <button
            type="button"
            onClick={onDismissAdminNotice}
            aria-label="Đóng thông báo quản trị viên"
            className="motion-btn grid size-7 shrink-0 place-items-center rounded-full text-amber-200 transition hover:bg-amber-400/20 hover:text-fg"
          >
            <CloseIcon width={15} height={15} />
          </button>
        </div>
      )}

      <div className="motion-fade-up flex flex-col gap-2.5 rounded-2xl border border-border bg-surface/80 px-3 py-2.5 backdrop-blur-md sm:px-4 lg:flex-row lg:items-center lg:justify-between">
        {/* Hang 1: Ma phong + chep nhanh + so thanh vien + trang thai quyen */}
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <span className="inline-flex min-h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-brand/15 px-2.5 py-1 text-xs font-bold text-brand sm:px-3">
            <ThinWatchTogetherIcon width={15} height={15} />
            Phòng {roomId}
          </span>
          <button
            type="button"
            onClick={onCopyCode}
            className="motion-btn inline-flex min-h-[30px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-border bg-chip px-2.5 py-1 text-[11px] font-medium text-fg transition hover:bg-chip-hover sm:px-3 sm:text-xs"
          >
            {copiedKind === "code" ? "Đã chép mã" : "Chép mã"}
          </button>
          {typeof memberCount === "number" && (
            <span className="inline-flex min-h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--ux-mint)]/35 bg-[var(--ux-mint)]/12 px-2.5 py-1 text-[11px] font-semibold text-[var(--ux-mint)]">
              <span
                className={`motion-pulse-live size-1.5 rounded-full ${
                  syncNotice ? "bg-[var(--ux-warn)]" : "bg-[var(--ux-mint)]"
                }`}
              />
              {unlimitedMembers
                ? `${memberCount} (∞)`
                : maxMembers && maxMembers > 0
                  ? `${memberCount}/${maxMembers}`
                  : memberCount}{" "}
              thành viên
            </span>
          )}
          <span
            className={`inline-flex min-h-[28px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
              syncNotice
                ? "border-[var(--ux-warn)]/40 bg-[var(--ux-warn)]/12 text-[var(--ux-warn)]"
                : "border-[var(--ux-mint)]/30 bg-[var(--ux-mint)]/10 text-[var(--ux-mint)]"
            }`}
          >
            <span
              className={`motion-pulse-live size-1.5 rounded-full ${
                syncNotice ? "bg-[var(--ux-warn)]" : "bg-[var(--ux-mint)]"
              }`}
            />
            {syncNotice ? "Đang đồng bộ" : "Trực tiếp"}
          </span>
          <span className="inline-flex min-h-[28px] shrink-0 items-center whitespace-nowrap rounded-full border border-border px-2.5 py-0.5 text-[11px] text-muted">
            {isPublic ? "Sảnh công khai" : "Riêng tư"}
            {hasPassword ? " · Có mật khẩu" : ""}
          </span>
          <span className="hidden min-h-[28px] shrink-0 items-center whitespace-nowrap rounded-full border border-border px-2.5 py-0.5 text-[11px] text-muted sm:inline-flex">
            {controlMode === "everyone" ? "Mọi người điều khiển" : "Chỉ chủ phòng điều khiển"}
          </span>
          {voiceCapable && (
            <span
              className={`inline-flex min-h-[28px] shrink-0 items-center whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                voiceEnabled
                  ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-300"
                  : "border-border text-muted"
              }`}
            >
              {voiceEnabled ? "Voice bật" : "Voice tắt"}
            </span>
          )}
        </div>

        {/* Hang 2: Cac nut thao tac chinh gon gang */}
        <div className="flex min-w-0 flex-wrap items-center gap-2 border-t border-border/60 pt-2.5 lg:border-t-0 lg:pt-0">
          <button
            type="button"
            onClick={onCopyLink}
            className="motion-btn inline-flex min-h-[36px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-border bg-chip px-3 py-1 text-[11px] font-medium text-fg transition hover:bg-chip-hover sm:min-h-[32px] sm:text-xs"
          >
            {copiedKind === "link" ? "Đã chép link" : "Chép link"}
          </button>
          <button
            type="button"
            disabled={!canControl}
            onClick={onOpenSearch}
            title={
              canControl
                ? "Tìm và đổi phim mới cho cả phòng"
                : "Chỉ chủ phòng mới có quyền đổi phim"
            }
            className="motion-btn inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-chip px-3 py-1 text-[11px] font-medium text-fg transition hover:border-brand/40 hover:bg-chip-hover disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-[32px] sm:text-xs"
          >
            <ThinSearchIcon width={14} height={14} />
            Đổi phim
          </button>
          {isHost && (
            <button
              type="button"
              onClick={onToggleSettings}
              className="motion-btn inline-flex min-h-[36px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-border bg-chip px-3 py-1 text-[11px] font-medium text-fg transition hover:border-brand/40 hover:bg-chip-hover sm:min-h-[32px] sm:text-xs"
            >
              Cài đặt
            </button>
          )}
          <div className="ml-auto flex shrink-0 items-center gap-2 lg:ml-0">
            <button
              type="button"
              onClick={onLeave}
              className="motion-btn inline-flex min-h-[36px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-[var(--ux-danger)]/40 bg-[var(--ux-danger)]/10 px-3 py-1 text-[11px] font-medium text-[var(--ux-danger)] transition hover:bg-[var(--ux-danger)]/20 sm:min-h-[32px] sm:text-xs"
            >
              Rời phòng
            </button>
            {canDeleteRoom && onDeleteRoom && (
              <button
                type="button"
                onClick={onDeleteRoom}
                className="motion-btn inline-flex min-h-[36px] shrink-0 items-center justify-center whitespace-nowrap rounded-full border border-[var(--ux-danger)]/55 bg-[var(--ux-danger)]/18 px-3 py-1 text-[11px] font-semibold text-[var(--ux-danger)] transition hover:bg-[var(--ux-danger)]/30 sm:min-h-[32px] sm:text-xs"
              >
                Xoá phòng
              </button>
            )}
          </div>
        </div>
      </div>

      {settingsOpen && isHost && (
        <div className="motion-fade-up rounded-2xl border border-border bg-surface/90 p-4 text-xs">
          <div className="flex flex-wrap items-end gap-3">
            <div>
              <p className="mb-1 font-semibold text-fg">Quyền điều khiển &amp; chọn tập</p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeSettingsMode("host_only")}
                  className={`rounded-full border px-3 py-1 ${
                    settingsMode === "host_only"
                      ? "border-brand bg-brand font-semibold text-brand-fg"
                      : "border-border bg-chip text-fg"
                  }`}
                >
                  Chỉ chủ phòng
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSettingsMode("everyone")}
                  className={`rounded-full border px-3 py-1 ${
                    settingsMode === "everyone"
                      ? "border-brand bg-brand font-semibold text-brand-fg"
                      : "border-border bg-chip text-fg"
                  }`}
                >
                  Mọi người
                </button>
              </div>
            </div>

            {canTogglePublic && onChangeSettingsPublic && (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-bg/55 px-3 py-1.5 font-semibold text-fg">
                <input
                  type="checkbox"
                  checked={settingsPublic}
                  onChange={(e) => onChangeSettingsPublic(e.target.checked)}
                  className="size-4 accent-brand"
                />
                <span>Công khai ở sảnh Xem chung</span>
              </label>
            )}

            {voiceCapable && onChangeSettingsVoiceEnabled && (
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-bg/55 px-3 py-1.5 font-semibold text-fg">
                <input
                  type="checkbox"
                  checked={settingsVoiceEnabled}
                  onChange={(e) => onChangeSettingsVoiceEnabled(e.target.checked)}
                  className="size-4 accent-emerald-500"
                />
                <span>Cho phép Voice chat trong phòng</span>
              </label>
            )}

            <div className="min-w-[200px] flex-1">
              <label htmlFor="room-settings-pwd" className="mb-1 block font-semibold text-fg">
                Đặt / đổi mật khẩu mới
              </label>
              <input
                id="room-settings-pwd"
                type="password"
                maxLength={64}
                value={settingsPassword}
                onChange={(e) => onChangeSettingsPassword(e.target.value)}
                placeholder="Để trống nếu giữ mật khẩu cũ..."
                className="h-8 w-full rounded-xl border border-border bg-bg/70 px-3 text-xs text-fg outline-none focus:border-brand"
              />
            </div>

            <div className="flex gap-2">
              {hasPassword && (
                <button
                  type="button"
                  disabled={savingSettings}
                  onClick={() => onSaveSettings(true)}
                  className="h-8 rounded-full border border-border bg-chip px-3 font-medium text-fg hover:bg-chip-hover"
                >
                  Xoá mật khẩu
                </button>
              )}
              <button
                type="button"
                disabled={savingSettings}
                onClick={() => onSaveSettings(false)}
                className="motion-btn h-8 rounded-full bg-brand px-4 font-bold text-brand-fg hover:opacity-90"
              >
                {savingSettings ? "Đang lưu..." : "Lưu"}
              </button>
            </div>
          </div>
        </div>
      )}

      {isEmbedOnly && (
        <p className="motion-fade-up rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-200">
          Máy chủ hiện tại phát qua khung nhúng nên không tự đồng bộ tua/dừng — cả phòng vẫn đồng bộ được chọn tập và trò chuyện.
        </p>
      )}

      {syncNotice && (
        <p className="motion-fade-up rounded-xl border border-brand/30 bg-brand/10 px-4 py-1.5 text-xs text-fg">
          {syncNotice}
        </p>
      )}
    </div>
  );
}
