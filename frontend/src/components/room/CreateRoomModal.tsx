"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { CloseIcon, ThinWatchTogetherIcon } from "@/components/ui/icons";
import { useProfile } from "@/lib/profile";
import { createWatchRoom, writeRoomSession, type RoomControlMode } from "@/lib/room";
import type { ProviderCode } from "@/lib/types";

interface CreateRoomModalProps {
  open: boolean;
  movieSlug: string;
  provider: ProviderCode;
  movieName: string;
  posterUrl: string | null;
  serverIndex: number;
  episodeIndex: number;
  episodeName: string | null;
  onClose: () => void;
  onCreated: (roomId: string) => void;
}

/**
 * Hop thoai tao phong xem chung cho bo phim dang chon: tuy chon dat mat khau
 * va phan quyen dieu khien phat / chon tap.
 */
export function CreateRoomModal({
  open,
  movieSlug,
  provider,
  movieName,
  posterUrl,
  serverIndex,
  episodeIndex,
  episodeName,
  onClose,
  onCreated,
}: CreateRoomModalProps) {
  const { profile, update: updateProfile } = useProfile();
  const { vipActive, communityRole } = useViewerSession();
  const isMod = communityRole?.toLowerCase() === "mod";
  const canMakePublic = Boolean(vipActive || isMod);
  const [hostName, setHostName] = useState("");
  const [password, setPassword] = useState("");
  const [controlMode, setControlMode] = useState<RoomControlMode>("host_only");
  const [isPublic, setIsPublic] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const effectiveName = (hostName.trim() || profile.name || "Chủ phòng").slice(0, 40);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    setError(null);

    try {
      const cleanCustomName = hostName.trim();
      if (cleanCustomName && cleanCustomName !== profile.name) {
        updateProfile({ name: cleanCustomName });
      }

      const result = await createWatchRoom({
        movieSlug,
        provider,
        movieName,
        posterUrl,
        serverIndex,
        episodeIndex,
        episodeName,
        controlMode,
        password: password.trim() || null,
        hostName: effectiveName,
        hostColor: profile.color,
        ...(canMakePublic ? { isPublic } : {}),
      });

      writeRoomSession(result.room.roomId, {
        token: result.token,
        memberId: result.memberId,
        host: result.host,
        name: effectiveName,
      });

      onCreated(result.room.roomId);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tạo được phòng xem chung.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Tạo phòng xem chung"
      className="fixed inset-0 z-50 grid place-items-center p-4"
    >
      <button
        type="button"
        aria-label="Đóng"
        onClick={onClose}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
      />
      <form
        onSubmit={handleSubmit}
        className="motion-modal-in relative z-10 w-full min-w-0 max-w-md overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-2xl sm:p-5"
      >
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
              <ThinWatchTogetherIcon width={19} height={19} />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-bold text-fg">Tạo phòng xem chung</h2>
              <p className="truncate text-xs text-muted">
                {movieName}
                {episodeName ? ` — ${episodeName}` : ""}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="motion-btn grid size-9 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-hover hover:text-fg sm:size-8"
          >
            <CloseIcon width={17} height={17} />
          </button>
        </div>

        <div className="mt-4 space-y-3.5">
          <div>
            <label htmlFor="create-room-host" className="block text-xs font-semibold text-fg">
              Tên hiển thị của bạn
            </label>
            <input
              id="create-room-host"
              type="text"
              maxLength={40}
              value={hostName}
              onChange={(e) => setHostName(e.target.value)}
              placeholder={profile.name || "Chủ phòng"}
              className="mt-1.5 h-10 w-full rounded-xl border border-border bg-bg/70 px-3 text-sm text-fg outline-none transition focus:border-brand"
            />
          </div>

          <div>
            <label htmlFor="create-room-password" className="block text-xs font-semibold text-fg">
              Mật khẩu phòng <span className="font-normal text-muted">(tuỳ chọn)</span>
            </label>
            <input
              id="create-room-password"
              type="password"
              maxLength={64}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Nhập mật khẩu bảo vệ phòng..."
              className="mt-1.5 h-10 w-full rounded-xl border border-border bg-bg/70 px-3 text-sm text-fg outline-none transition focus:border-brand"
            />
          </div>

          {canMakePublic && (
            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-bg/50 px-3 py-2.5 text-xs">
              <input
                type="checkbox"
                checked={isPublic}
                onChange={(e) => setIsPublic(e.target.checked)}
                className="mt-0.5 size-4 accent-brand"
              />
              <span className="min-w-0 flex-1">
                <span className="block font-semibold text-fg">
                  Hiển thị công khai trên sảnh Xem chung
                </span>
                <span className="mt-0.5 block text-[11px] text-muted">
                  Mọi người có thể nhìn thấy phòng của bạn ở mục Xem chung (nếu đặt mật khẩu vẫn cần nhập mật khẩu để vào).
                </span>
              </span>
            </label>
          )}

          <div>
            <p className="text-xs font-semibold text-fg">Quyền điều khiển & chọn tập</p>
            <div className="mt-1.5 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setControlMode("host_only")}
                className={`motion-btn rounded-xl border px-3 py-2 text-left text-xs transition ${
                  controlMode === "host_only"
                    ? "border-brand bg-brand/15 font-semibold text-brand"
                    : "border-border bg-chip text-fg hover:bg-chip-hover"
                }`}
              >
                Chỉ chủ phòng
                <span className="mt-0.5 block text-[11px] font-normal text-muted">
                  Khách chỉ xem & chat
                </span>
              </button>
              <button
                type="button"
                onClick={() => setControlMode("everyone")}
                className={`motion-btn rounded-xl border px-3 py-2 text-left text-xs transition ${
                  controlMode === "everyone"
                    ? "border-brand bg-brand/15 font-semibold text-brand"
                    : "border-border bg-chip text-fg hover:bg-chip-hover"
                }`}
              >
                Mọi người
                <span className="mt-0.5 block text-[11px] font-normal text-muted">
                  Ai cũng tua/đổi tập được
                </span>
              </button>
            </div>
          </div>

          {isMod ? (
            <div className="rounded-xl border border-violet-400/45 bg-violet-500/12 px-3 py-2 text-xs text-fg">
              <span className="mr-1.5 inline-flex items-center rounded border border-violet-400/60 bg-violet-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
                MOD
              </span>
              Điều phối viên: phòng của bạn{" "}
              <strong>không giới hạn thành viên</strong> và được phép tải ảnh lên khung chat.
            </div>
          ) : vipActive ? (
            <div className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs text-fg">
              <span className="mr-1.5 inline-flex items-center rounded border border-red-400/50 bg-red-600/90 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-white">
                VIP
              </span>
              Tài khoản <strong>SuperVIP</strong>: phòng của bạn hỗ trợ tối đa{" "}
              <strong>5 thành viên</strong> cùng xem và bật <strong>Voice chat</strong>.
            </div>
          ) : (
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-fg">
              Tài khoản Thường: phòng tối đa <strong>2 người</strong>.{" "}
              <Link href="/ho-so" onClick={onClose} className="font-semibold text-brand underline">
                Nâng cấp SuperVIP
              </Link>{" "}
              để mở khoá phòng tới <strong>5 người</strong> và Voice chat.
            </div>
          )}

          {error && (
            <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="motion-btn min-h-[44px] rounded-full border border-border bg-chip px-4 text-xs font-medium text-fg transition hover:bg-chip-hover sm:min-h-[36px]"
          >
            Huỷ
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="motion-btn min-h-[44px] rounded-full bg-brand px-5 text-xs font-bold text-brand-fg transition hover:opacity-90 disabled:opacity-60 sm:min-h-[36px]"
          >
            {submitting ? "Đang tạo phòng..." : "Tạo phòng ngay"}
          </button>
        </div>
      </form>
    </div>
  );
}
