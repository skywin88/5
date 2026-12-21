"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CloseIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import type { MediaAssetItem } from "../shared/admin-types";
import { getCmsMovieDetail, saveCmsMovie } from "../shared/cms-streaming-api";
import {
  createEmptyCmsMovie,
  slugifyVietnamese,
  type CmsEpisodeServer,
  type CmsMovieInput,
  type CmsSubtitleItem,
} from "../shared/cms-streaming-types";
import { MediaLibraryModal } from "../studio/MediaLibraryModal";
import { CmsEpisodeManager } from "./CmsEpisodeManager";
import { CmsMovieInfoFields } from "./CmsMovieInfoFields";

interface CmsMovieEditorDrawerProps {
  open: boolean;
  editingSlug: string | null;
  canSave: boolean;
  canUpload: boolean;
  canDeleteMedia: boolean;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function CmsMovieEditorDrawer({
  open,
  editingSlug,
  canSave,
  canUpload,
  canDeleteMedia,
  onClose,
  onSaved,
  onNotify,
}: CmsMovieEditorDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <CmsMovieEditorForm
      key={editingSlug ?? "new-cms-movie"}
      editingSlug={editingSlug}
      canSave={canSave}
      canUpload={canUpload}
      canDeleteMedia={canDeleteMedia}
      onClose={onClose}
      onSaved={onSaved}
      onNotify={onNotify}
    />,
    document.body,
  );
}

function CmsMovieEditorForm({
  editingSlug,
  canSave,
  canUpload,
  canDeleteMedia,
  onClose,
  onSaved,
  onNotify,
}: Omit<CmsMovieEditorDrawerProps, "open">) {
  const [form, setForm] = useState<CmsMovieInput>(() => createEmptyCmsMovie());
  const [slugLocked, setSlugLocked] = useState(Boolean(editingSlug));
  const [loadingDetail, setLoadingDetail] = useState(Boolean(editingSlug));
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<"info" | "episodes">("info");
  const [mediaTarget, setMediaTarget] = useState<"posterUrl" | "thumbUrl" | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editingSlug) return;
    let cancelled = false;
    async function load() {
      try {
        const detail = await getCmsMovieDetail(editingSlug as string);
        if (cancelled) return;
        setForm({
          ...createEmptyCmsMovie(),
          ...detail,
          actors: Array.isArray(detail.actors) ? detail.actors : [],
          directors: Array.isArray(detail.directors) ? detail.directors : [],
          categories: Array.isArray(detail.categories) ? detail.categories : [],
          countries: Array.isArray(detail.countries) ? detail.countries : [],
          servers: Array.isArray(detail.servers) ? detail.servers : [],
          subtitles: Array.isArray(detail.subtitles) ? detail.subtitles : [],
        });
        setLoadError(null);
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : "Không tải được chi tiết phim CMS.");
        }
      } finally {
        if (!cancelled) setLoadingDetail(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [editingSlug]);

  const patch = useCallback((next: Partial<CmsMovieInput>) => {
    setForm((prev) => ({ ...prev, ...next }));
  }, []);

  const handleNameChange = useCallback(
    (name: string) => {
      setForm((prev) => ({
        ...prev,
        name,
        ...(slugLocked ? {} : { slug: slugifyVietnamese(name) }),
      }));
    },
    [slugLocked],
  );

  const handleSlugEdit = useCallback(
    (slug: string) => {
      setSlugLocked(true);
      patch({ slug });
    },
    [patch],
  );
  const handlePickMedia = useCallback(
    (target: "posterUrl" | "thumbUrl") => setMediaTarget(target),
    [],
  );
  const handleChangeServers = useCallback(
    (servers: CmsEpisodeServer[], defaultServerIndex: number) =>
      patch({ servers, defaultServerIndex }),
    [patch],
  );
  const handleChangeSubtitles = useCallback(
    (subtitles: CmsSubtitleItem[]) => patch({ subtitles }),
    [patch],
  );

  const handleMediaPick = useCallback(
    (asset: MediaAssetItem) => {
      if (mediaTarget) patch({ [mediaTarget]: asset.publicUrl });
    },
    [mediaTarget, patch],
  );

  const closeMediaPicker = useCallback(() => setMediaTarget(null), []);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canSave || saving) return;
      const cleanName = form.name.trim();
      const cleanSlug = (form.slug.trim() || slugifyVietnamese(cleanName)).toLowerCase();
      if (!cleanName || !cleanSlug) {
        onNotify("err", "Vui lòng nhập Tên phim và Slug hợp lệ.");
        return;
      }

      setSaving(true);
      try {
        await saveCmsMovie({
          ...form,
          provider: "cms",
          name: cleanName,
          slug: cleanSlug,
        });
        broadcastLiveConfigSync();
        onNotify("ok", editingSlug ? `Đã cập nhật phim "${cleanName}".` : `Đã tạo phim "${cleanName}".`);
        onSaved();
        onClose();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được phim CMS.");
      } finally {
        setSaving(false);
      }
    },
    [canSave, editingSlug, form, onClose, onNotify, onSaved, saving],
  );

  const totalEpisodes = form.servers.reduce((sum, srv) => sum + srv.episodes.length, 0);

  return (
    <div className="fixed inset-0 z-[120] flex justify-end">
      <div onClick={onClose} className="fixed inset-0 bg-black/70 backdrop-blur-xs" aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={editingSlug ? `Chỉnh sửa phim CMS ${editingSlug}` : "Tạo phim CMS mới"}
        className="relative z-10 flex h-full w-full max-w-4xl flex-col border-l border-border bg-surface shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-fg">
              {editingSlug ? `Chỉnh sửa phim CMS: ${form.name || editingSlug}` : "Thêm phim mới vào Kho CMS"}
            </h3>
            <p className="mt-0.5 text-xs text-muted">
              Quản lý metadata, ảnh Poster/Backdrop, tập phim đa server, phụ đề rời &amp; nhãn ghim.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng trình sửa phim"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-fg hover:bg-chip-hover"
          >
            <CloseIcon width={16} height={16} />
          </button>
        </header>

        <nav className="flex gap-2 border-b border-border bg-canvas/40 px-5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setTab("info")}
            className={`rounded-full px-4 py-1.5 font-semibold transition ${
              tab === "info" ? "bg-brand text-brand-fg" : "bg-chip text-muted hover:text-fg"
            }`}
          >
            Thông tin &amp; Phân loại
          </button>
          <button
            type="button"
            onClick={() => setTab("episodes")}
            className={`rounded-full px-4 py-1.5 font-semibold transition ${
              tab === "episodes" ? "bg-brand text-brand-fg" : "bg-chip text-muted hover:text-fg"
            }`}
          >
            Server, Tập phim ({totalEpisodes}) &amp; Phụ đề ({form.subtitles.length})
          </button>
        </nav>

        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden text-xs">
          <div className="flex-1 space-y-5 overflow-y-auto p-5">
            {loadingDetail ? (
              <div className="space-y-3">
                <div className="skeleton h-28 rounded-2xl" />
                <div className="skeleton h-48 rounded-2xl" />
              </div>
            ) : loadError ? (
              <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
                {loadError}
              </p>
            ) : tab === "info" ? (
              <CmsMovieInfoFields
                form={form}
                isEdit={Boolean(editingSlug)}
                canSave={canSave}
                onNameChange={handleNameChange}
                onSlugEdit={handleSlugEdit}
                onPatch={patch}
                onPickMedia={handlePickMedia}
              />
            ) : (
              <CmsEpisodeManager
                servers={form.servers}
                defaultServerIndex={form.defaultServerIndex}
                subtitles={form.subtitles}
                canSave={canSave}
                canUpload={canUpload}
                onChangeServers={handleChangeServers}
                onChangeSubtitles={handleChangeSubtitles}
                onNotify={onNotify}
              />
            )}
          </div>

          <footer className="flex items-center justify-end gap-2 border-t border-border bg-surface px-5 py-3.5">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full bg-chip px-4 py-2 font-semibold text-fg hover:bg-chip-hover"
            >
              Đóng
            </button>
            {canSave && (
              <button
                type="submit"
                disabled={saving || loadingDetail}
                className="rounded-full bg-brand px-5 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
              >
                {saving ? "Đang lưu…" : editingSlug ? "Lưu phim CMS" : "Tạo phim CMS"}
              </button>
            )}
          </footer>
        </form>
      </aside>

      <MediaLibraryModal
        open={Boolean(mediaTarget)}
        acceptKind="image"
        title={mediaTarget === "posterUrl" ? "Chọn ảnh Poster" : "Chọn ảnh Backdrop / Thumbnail"}
        canUpload={canUpload}
        canDelete={canDeleteMedia}
        onClose={closeMediaPicker}
        onSelect={handleMediaPick}
        onNotify={onNotify}
      />
    </div>
  );
}
