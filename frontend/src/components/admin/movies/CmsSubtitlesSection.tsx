"use client";

import { useCallback, useState, type ChangeEvent } from "react";

import { TrashIcon } from "@/components/ui/icons";

import { AdminApiError, uploadMediaAsset } from "../shared/admin-api";
import type { CmsSubtitleItem } from "../shared/cms-streaming-types";

interface CmsSubtitlesSectionProps {
  subtitles: CmsSubtitleItem[];
  canSave: boolean;
  canUpload: boolean;
  onChangeSubtitles: (subtitles: CmsSubtitleItem[]) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function CmsSubtitlesSection({
  subtitles,
  canSave,
  canUpload,
  onChangeSubtitles,
  onNotify,
}: CmsSubtitlesSectionProps) {
  const [uploadingSubIdx, setUploadingSubIdx] = useState<number | null>(null);

  const addSubtitle = useCallback(() => {
    onChangeSubtitles([...subtitles, { lang: "vi", label: "Tiếng Việt", url: "" }]);
  }, [onChangeSubtitles, subtitles]);

  const updateSubtitle = useCallback(
    (index: number, patch: Partial<CmsSubtitleItem>) => {
      onChangeSubtitles(subtitles.map((sub, idx) => (idx === index ? { ...sub, ...patch } : sub)));
    },
    [onChangeSubtitles, subtitles],
  );

  const removeSubtitle = useCallback(
    (index: number) => {
      onChangeSubtitles(subtitles.filter((_, idx) => idx !== index));
    },
    [onChangeSubtitles, subtitles],
  );

  const handleSubtitleUpload = useCallback(
    async (index: number, event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file || !canUpload || uploadingSubIdx !== null) return;
      setUploadingSubIdx(index);
      try {
        const asset = await uploadMediaAsset(file, false);
        const inferredLabel = file.name.replace(/\.(srt|vtt)$/i, "");
        onChangeSubtitles(
          subtitles.map((sub, idx) =>
            idx === index
              ? {
                  ...sub,
                  url: asset.publicUrl,
                  label: sub.label.trim() || inferredLabel || "Tiếng Việt",
                }
              : sub,
          ),
        );
        onNotify("ok", `Đã tải lên phụ đề: ${asset.originalName}`);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Tải tệp phụ đề thất bại.",
        );
      } finally {
        setUploadingSubIdx(null);
      }
    },
    [canUpload, onChangeSubtitles, onNotify, subtitles, uploadingSubIdx],
  );

  return (
    <section className="space-y-3 rounded-2xl border border-border bg-canvas/50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-xs font-bold uppercase tracking-wider text-muted">
            Phụ đề rời SRT / VTT ({subtitles.length})
          </h4>
          <p className="mt-0.5 text-[11px] text-muted">
            Nhập URL trực tiếp hoặc tải tệp `.srt` / `.vtt` lên máy chủ Backend.
          </p>
        </div>
        {canSave && (
          <button
            type="button"
            onClick={addSubtitle}
            className="rounded-full border border-border bg-chip px-3 py-1.5 text-[11px] font-semibold text-fg hover:border-brand/50"
          >
            + Thêm phụ đề
          </button>
        )}
      </div>

      {subtitles.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-3 text-center text-muted">
          Chưa gắn phụ đề rời cho phim này.
        </p>
      ) : (
        <div className="space-y-2">
          {subtitles.map((sub, idx) => (
            <div
              key={`sub-${idx}`}
              className="grid items-center gap-2 rounded-xl border border-border bg-surface/80 p-2.5 sm:grid-cols-[80px_140px_1fr_auto_auto]"
            >
              <input
                value={sub.lang}
                disabled={!canSave}
                onChange={(e) => updateSubtitle(idx, { lang: e.target.value })}
                placeholder="vi"
                title="Mã ngôn ngữ BCP-47"
                className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 font-mono text-fg"
              />
              <input
                value={sub.label}
                disabled={!canSave}
                onChange={(e) => updateSubtitle(idx, { label: e.target.value })}
                placeholder="Tiếng Việt"
                className="rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-fg"
              />
              <input
                value={sub.url}
                disabled={!canSave}
                onChange={(e) => updateSubtitle(idx, { url: e.target.value })}
                placeholder="https://... hoặc /api/media/..."
                className="min-w-0 rounded-lg border border-border bg-canvas px-2.5 py-1.5 font-mono text-[11px] text-fg"
              />
              {canSave && canUpload && (
                <label
                  className={`cursor-pointer rounded-lg border border-border bg-chip px-2.5 py-1.5 text-[11px] font-semibold text-fg hover:border-brand/50 ${
                    uploadingSubIdx === idx ? "pointer-events-none opacity-55" : ""
                  }`}
                >
                  <span>{uploadingSubIdx === idx ? "Đang tải…" : "Tải SRT/VTT"}</span>
                  <input
                    type="file"
                    accept=".srt,.vtt,text/vtt,application/x-subrip"
                    disabled={uploadingSubIdx !== null}
                    onChange={(e) => void handleSubtitleUpload(idx, e)}
                    className="hidden"
                  />
                </label>
              )}
              {canSave && (
                <button
                  type="button"
                  onClick={() => removeSubtitle(idx)}
                  aria-label="Xoá phụ đề"
                  className="rounded p-1.5 text-muted hover:text-red-400"
                >
                  <TrashIcon width={13} height={13} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
