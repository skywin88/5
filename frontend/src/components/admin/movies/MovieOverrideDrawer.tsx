"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CloseIcon } from "@/components/ui/icons";

import { AdminApiError, saveMovieOverride } from "../shared/admin-api";
import type { MediaAssetItem, MovieOverrideInput } from "../shared/admin-types";
import { PROVIDER_OPTIONS } from "../shared/cms-streaming-types";
import { MediaLibraryModal } from "../studio/MediaLibraryModal";

export interface OverrideDrawerInitial {
  isEdit: boolean;
  input: MovieOverrideInput;
  hintTitle?: string;
}

interface MovieOverrideDrawerProps {
  open: boolean;
  initial: OverrideDrawerInitial | null;
  canEdit: boolean;
  canUpload: boolean;
  canDeleteMedia: boolean;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function MovieOverrideDrawer({
  open,
  initial,
  canEdit,
  canUpload,
  canDeleteMedia,
  onClose,
  onSaved,
  onNotify,
}: MovieOverrideDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open || !initial || typeof document === "undefined") return null;

  return createPortal(
    <MovieOverrideForm
      key={`${initial.input.provider}:${initial.input.slug || "new"}`}
      initial={initial}
      canEdit={canEdit}
      canUpload={canUpload}
      canDeleteMedia={canDeleteMedia}
      onClose={onClose}
      onSaved={onSaved}
      onNotify={onNotify}
    />,
    document.body,
  );
}

function MovieOverrideForm({
  initial,
  canEdit,
  canUpload,
  canDeleteMedia,
  onClose,
  onSaved,
  onNotify,
}: Omit<MovieOverrideDrawerProps, "open"> & { initial: OverrideDrawerInitial }) {
  const [form, setForm] = useState<MovieOverrideInput>(initial.input);
  const [mediaOpen, setMediaOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const patch = useCallback((next: Partial<MovieOverrideInput>) => {
    setForm((prev) => ({ ...prev, ...next }));
  }, []);

  const handleMediaPick = useCallback(
    (asset: MediaAssetItem) => {
      patch({ customPoster: asset.publicUrl });
    },
    [patch],
  );

  const closeMedia = useCallback(() => setMediaOpen(false), []);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || saving || !form.slug.trim()) return;
      setSaving(true);
      try {
        const saved = await saveMovieOverride({
          ...form,
          provider: form.provider.trim().toLowerCase() || "kkphim",
          slug: form.slug.trim(),
        });
        broadcastLiveConfigSync();
        onNotify("ok", `Đã lưu ghi đè hiển thị cho ${saved.key}.`);
        onSaved();
        onClose();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không lưu được ghi đè phim.",
        );
      } finally {
        setSaving(false);
      }
    },
    [canEdit, form, onClose, onNotify, onSaved, saving],
  );

  return (
    <div className="fixed inset-0 z-[120] flex justify-end">
      <div onClick={onClose} className="fixed inset-0 bg-black/70 backdrop-blur-xs" aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Cấu hình ghi đè phim nguồn ngoài"
        className="relative z-10 flex h-full w-full max-w-xl flex-col border-l border-border bg-surface shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-fg">
              {initial.isEdit
                ? `Sửa ghi đè: ${form.provider}:${form.slug}`
                : "Ghi đè hiển thị phim nguồn ngoài"}
            </h3>
            {initial.hintTitle && (
              <p className="mt-0.5 truncate text-xs text-muted">Phim gốc: {initial.hintTitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng khung ghi đè"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-fg hover:bg-chip-hover"
          >
            <CloseIcon width={16} height={16} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-muted">Nguồn (Provider)</span>
              <select
                disabled={!canEdit || initial.isEdit}
                value={form.provider}
                onChange={(e) => patch({ provider: e.target.value })}
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
              >
                {PROVIDER_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="text-muted">Slug phim *</span>
              <input
                required
                disabled={!canEdit || initial.isEdit}
                value={form.slug}
                onChange={(e) => patch({ slug: e.target.value })}
                placeholder="slug-phim"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg disabled:opacity-60"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-muted">Tên phim tuỳ chỉnh (`customTitle`)</span>
            <input
              disabled={!canEdit}
              value={form.customTitle}
              onChange={(e) => patch({ customTitle: e.target.value })}
              placeholder="Để trống để giữ nguyên tên gốc từ nguồn"
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>

          <div className="space-y-1.5">
            <span className="block text-muted">Poster ghi đè (`customPoster`)</span>
            <div className="flex gap-1.5">
              <input
                disabled={!canEdit}
                value={form.customPoster}
                onChange={(e) => patch({ customPoster: e.target.value })}
                placeholder="https://... hoặc /api/media/..."
                className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
              />
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setMediaOpen(true)}
                  className="shrink-0 rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50"
                >
                  Thư viện
                </button>
              )}
            </div>
            {form.customPoster && (
              <div className="mt-2 h-28 w-20 overflow-hidden rounded-lg border border-border bg-canvas">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={form.customPoster} alt="" className="size-full object-cover" />
              </div>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-muted">Nhãn hiển thị (`badge`, VD: HOT, 4K)</span>
              <input
                disabled={!canEdit}
                value={form.badge}
                onChange={(e) => patch({ badge: e.target.value })}
                placeholder="Nổi bật"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
              />
            </label>
            <label className="block">
              <span className="text-muted">Thông báo trang xem (`notice`)</span>
              <input
                disabled={!canEdit}
                value={form.notice}
                onChange={(e) => patch({ notice: e.target.value })}
                placeholder="VD: Đang cập nhật bản thuyết minh..."
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-muted">Link phát dự phòng tự quản (`customBackupUrl`)</span>
            <input
              disabled={!canEdit}
              value={form.customBackupUrl ?? ""}
              onChange={(e) => patch({ customBackupUrl: e.target.value })}
              placeholder="https://.../stream.m3u8 hoặc link embed (tự động dùng khi luồng chính lỗi)"
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>

          <label className="block">
            <span className="text-muted">Tỷ lệ khung trình phát (`viewAspect` — Phim Ngắn / Chiếu rạp)</span>
            <select
              disabled={!canEdit}
              value={form.viewAspect ?? "auto"}
              onChange={(e) =>
                patch({ viewAspect: e.target.value as "auto" | "vertical" | "landscape" })
              }
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
            >
              <option value="auto">Tự động theo nguồn</option>
              <option value="vertical">Dọc (9:16 — Short Drama / Reels)</option>
              <option value="landscape">Ngang (16:9 — Chuẩn màn hình rộng)</option>
            </select>
          </label>

          <div className="flex flex-wrap gap-5 rounded-xl border border-border bg-canvas/50 p-3.5">
            <label className="flex items-center gap-2 font-semibold text-fg">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form.featured}
                onChange={(e) => patch({ featured: e.target.checked })}
              />
              Ghim nổi bật (`featured`)
            </label>
            <label className="flex items-center gap-2 font-semibold text-fg">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form.hidden}
                onChange={(e) => patch({ hidden: e.target.checked })}
              />
              Ẩn phim (`hidden`)
            </label>
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-border pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-chip px-4 py-2 font-semibold text-fg hover:bg-chip-hover"
            >
              Đóng
            </button>
            {canEdit && (
              <button
                type="submit"
                disabled={saving}
                className="rounded-full bg-brand px-5 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
              >
                {saving ? "Đang lưu…" : "Lưu cấu hình ghi đè"}
              </button>
            )}
          </footer>
        </form>
      </aside>

      <MediaLibraryModal
        open={mediaOpen}
        acceptKind="image"
        slotRole="poster"
        movieHint={{ title: form.customTitle || initial.hintTitle || form.slug }}
        title="Chọn ảnh Poster ghi đè"
        canUpload={canUpload}
        canDelete={canDeleteMedia}
        onClose={closeMedia}
        onSelect={handleMediaPick}
        onNotify={onNotify}
      />
    </div>
  );
}
