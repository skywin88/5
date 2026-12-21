"use client";

import Link from "next/link";
import type { FormEvent } from "react";

import { Thumb } from "@/components/movie/Thumb";
import { CloseIcon, ThinWatchTogetherIcon } from "@/components/ui/icons";
import { badgeLabel, getBestMovieImage, getFallbackMovieImage } from "@/lib/format";
import type { MovieSummary, ProviderCode } from "@/lib/types";

export interface PendingSwitchMovie {
  slug: string;
  provider: ProviderCode;
  name: string;
  posterUrl: string | null;
}

/** Man hinh khi phong da het han hoac bi Quan tri vien dong. */
export function RoomClosedView({
  roomId,
  reason,
}: {
  roomId: string;
  reason?: string | null;
}) {
  return (
    <div className="px-5 py-20 text-center sm:px-8">
      <div className="mx-auto max-w-md rounded-2xl border border-border bg-surface/80 p-6">
        <h1 className="text-lg font-bold text-fg">Phòng {roomId} đã đóng hoặc hết hạn</h1>
        <p className="mt-2 text-sm text-muted">
          {reason?.trim() || "Phòng xem chung tự động đóng sau 2 giờ không có hoạt động."}
        </p>
        <Link
          href="/xem-chung"
          className="mt-5 inline-flex h-10 items-center rounded-full bg-brand px-5 text-sm font-bold text-brand-fg"
        >
          Quay lại Xem chung
        </Link>
      </div>
    </div>
  );
}

/** Man hinh thong bao khi thanh vien bi Quan tri vien moi khoi phong. */
export function RoomKickedView({
  roomId,
  reason,
  onRetryJoin,
}: {
  roomId: string;
  reason: string;
  onRetryJoin: () => void;
}) {
  return (
    <div className="px-5 py-20 text-center sm:px-8">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="room-kicked-title"
        className="mx-auto max-w-md overflow-hidden rounded-2xl border border-red-500/45 bg-surface/90 shadow-2xl"
      >
        <div className="h-1 w-full bg-red-500" />
        <div className="p-6">
          <span className="inline-flex rounded-full border border-red-500/40 bg-red-500/15 px-3 py-0.5 text-[11px] font-bold uppercase tracking-wider text-red-400">
            Thông báo kiểm duyệt
          </span>
          <h1 id="room-kicked-title" className="mt-3 text-lg font-bold text-fg">
            Bạn đã bị mời khỏi phòng {roomId}
          </h1>
          <p className="mt-2 text-sm text-muted">{reason}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={onRetryJoin}
              className="inline-flex h-10 items-center rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg transition hover:bg-chip-hover"
            >
              Thử vào lại
            </button>
            <Link
              href="/xem-chung"
              className="inline-flex h-10 items-center rounded-full bg-brand px-5 text-xs font-bold text-brand-fg transition hover:opacity-90"
            >
              Quay lại Xem chung
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Cong vao phong xem chung: nhap ten hien thi va mat khau (neu co). */
export function RoomJoinGate({
  roomId,
  movieName,
  hasPassword,
  displayName,
  defaultNamePlaceholder,
  passwordInput,
  joining,
  joinError,
  onChangeDisplayName,
  onChangePassword,
  onSubmit,
}: {
  roomId: string;
  movieName: string;
  hasPassword: boolean;
  displayName: string;
  defaultNamePlaceholder: string;
  passwordInput: string;
  joining: boolean;
  joinError: string | null;
  onChangeDisplayName: (value: string) => void;
  onChangePassword: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <div className="px-5 py-20 sm:px-8">
      <form
        onSubmit={onSubmit}
        className="mx-auto max-w-md rounded-2xl border border-border bg-surface/85 p-6 shadow-xl"
      >
        <div className="flex items-center gap-3">
          <span className="grid size-10 place-items-center rounded-xl bg-brand/15 text-brand">
            <ThinWatchTogetherIcon width={20} height={20} />
          </span>
          <div>
            <h1 className="text-base font-bold text-fg">Tham gia phòng {roomId}</h1>
            <p className="line-clamp-1 text-xs text-muted">{movieName}</p>
          </div>
        </div>

        <div className="mt-5 space-y-3.5">
          <div>
            <label htmlFor="join-room-name" className="block text-xs font-semibold text-fg">
              Tên hiển thị
            </label>
            <input
              id="join-room-name"
              type="text"
              maxLength={40}
              value={displayName}
              onChange={(e) => onChangeDisplayName(e.target.value)}
              placeholder={defaultNamePlaceholder}
              className="mt-1.5 h-10 w-full rounded-xl border border-border bg-bg/70 px-3 text-sm text-fg outline-none focus:border-brand"
            />
          </div>

          {hasPassword && (
            <div>
              <label htmlFor="join-room-pwd" className="block text-xs font-semibold text-fg">
                Mật khẩu phòng
              </label>
              <input
                id="join-room-pwd"
                type="password"
                maxLength={64}
                required
                value={passwordInput}
                onChange={(e) => onChangePassword(e.target.value)}
                placeholder="Nhập mật khẩu để vào phòng..."
                className="mt-1.5 h-10 w-full rounded-xl border border-border bg-bg/70 px-3 text-sm text-fg outline-none focus:border-brand"
              />
            </div>
          )}

          {joinError && (
            <p className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400">
              {joinError}
            </p>
          )}
        </div>

        <div className="mt-5 flex items-center justify-between gap-2">
          <Link href="/xem-chung" className="text-xs font-medium text-muted hover:text-fg">
            ← Chọn phòng khác
          </Link>
          <button
            type="submit"
            disabled={joining}
            className="h-10 rounded-full bg-brand px-5 text-xs font-bold text-brand-fg transition hover:opacity-90 disabled:opacity-60"
          >
            {joining ? "Đang vào phòng..." : "Vào phòng"}
          </button>
        </div>
      </form>
    </div>
  );
}

/** Khoi phim de xuat co the chon de doi phim cho ca phong xem chung. */
export function RoomRecommendedSection({
  movies,
  canControl,
  onPickMovie,
}: {
  movies: MovieSummary[];
  canControl: boolean;
  onPickMovie: (movie: MovieSummary) => void;
}) {
  if (movies.length === 0) return null;
  return (
    <section className="seasonal-frost-panel mt-6 rounded-2xl border border-border bg-surface/70 p-4 backdrop-blur-md">
      <div className="mb-3.5 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold text-fg">Phim đề xuất</h2>
        <span className="text-[11px] text-muted">
          {canControl ? "Chọn để đổi phim cùng cả phòng" : "Chỉ chủ phòng mới đổi được phim"}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {movies.map((item) => {
          const badge = badgeLabel(item);
          return (
            <button
              key={`${item.provider}:${item.slug}`}
              type="button"
              onClick={() => onPickMovie(item)}
              className="group rounded-xl border border-border/80 bg-chip/50 p-2 text-left transition hover:border-brand/50 hover:bg-chip-hover"
            >
              <div className="relative aspect-[2/3] w-full overflow-hidden rounded-lg bg-surface">
                <Thumb
                  src={getBestMovieImage(item, "portrait")}
                  fallbackSrc={getFallbackMovieImage(item, "portrait")}
                  alt={item.name}
                  sizes="(max-width: 640px) 45vw, 180px"
                  objectPosition="top"
                  expectedAspect="portrait"
                  className="transition-transform duration-300 group-hover:scale-[1.04]"
                />
                {badge && (
                  <span className="pointer-events-none absolute bottom-1.5 right-1.5 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                    {badge}
                  </span>
                )}
              </div>
              <p className="line-clamp-2-title mt-2 text-xs font-semibold leading-4 text-fg transition group-hover:text-brand">
                {item.name}
              </p>
              {item.year && <p className="mt-0.5 text-[11px] text-muted">Năm {item.year}</p>}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Hop thoai xac nhan doi phim moi cho ca phong. */
export function RoomSwitchMovieModal({
  pendingMovie,
  switchingKey,
  onCancel,
  onConfirm,
}: {
  pendingMovie: PendingSwitchMovie | null;
  switchingKey: string | null;
  onCancel: () => void;
  onConfirm: (movie: PendingSwitchMovie) => void;
}) {
  if (!pendingMovie) return null;
  const busy = Boolean(switchingKey);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Xác nhận đổi phim"
      className="fixed inset-0 z-50 grid place-items-center p-4"
    >
      <button
        type="button"
        aria-label="Đóng"
        disabled={busy}
        onClick={onCancel}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
      />
      <div className="relative z-10 w-full max-w-sm rounded-2xl border border-border bg-surface p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-bold text-fg">Đổi phim cho cả phòng</h2>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            aria-label="Đóng"
            className="grid size-8 place-items-center rounded-full text-muted transition hover:bg-surface-hover hover:text-fg disabled:opacity-50"
          >
            <CloseIcon width={17} height={17} />
          </button>
        </div>

        <p className="mt-2 text-sm text-fg/90">
          Đổi sang xem <span className="font-semibold text-fg">{pendingMovie.name}</span> cùng cả
          phòng?
        </p>
        <p className="mt-1 text-xs text-muted">
          Trình phát của tất cả thành viên sẽ chuyển sang bộ phim này từ tập đầu tiên.
        </p>

        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="h-9 rounded-full border border-border bg-chip px-4 text-xs font-medium text-fg transition hover:bg-chip-hover disabled:opacity-50"
          >
            Huỷ
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => onConfirm(pendingMovie)}
            className="h-9 rounded-full bg-brand px-5 text-xs font-bold text-brand-fg transition hover:opacity-90 disabled:opacity-60"
          >
            {busy ? "Đang đổi..." : "Đổi phim"}
          </button>
        </div>
      </div>
    </div>
  );
}
