"use client";

import { useCallback } from "react";

import {
  CMS_TYPE_OPTIONS,
  type CmsMovieInput,
  type CmsMovieStatus,
  type CmsMovieType,
  type CmsTaxonomyItem,
} from "../shared/cms-streaming-types";
import { CmsTaxonomyFields } from "./CmsTaxonomyFields";

interface CmsMovieInfoFieldsProps {
  form: CmsMovieInput;
  isEdit: boolean;
  canSave: boolean;
  onNameChange: (name: string) => void;
  onSlugEdit: (slug: string) => void;
  onPatch: (next: Partial<CmsMovieInput>) => void;
  onPickMedia: (target: "posterUrl" | "thumbUrl") => void;
}

export function CmsMovieInfoFields({
  form,
  isEdit,
  canSave,
  onNameChange,
  onSlugEdit,
  onPatch,
  onPickMedia,
}: CmsMovieInfoFieldsProps) {
  const handleChangeActors = useCallback(
    (actors: string[]) => onPatch({ actors }),
    [onPatch],
  );
  const handleChangeDirectors = useCallback(
    (directors: string[]) => onPatch({ directors }),
    [onPatch],
  );
  const handleChangeCategories = useCallback(
    (categories: CmsTaxonomyItem[]) => onPatch({ categories }),
    [onPatch],
  );
  const handleChangeCountries = useCallback(
    (countries: CmsTaxonomyItem[]) => onPatch({ countries }),
    [onPatch],
  );

  return (
    <>
      <section className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-muted">Tên phim tiếng Việt *</span>
          <input
            required
            disabled={!canSave}
            value={form.name}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="VD: Đảo Tội Ác"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Tên gốc (Origin Name)</span>
          <input
            disabled={!canSave}
            value={form.originName}
            onChange={(e) => onPatch({ originName: e.target.value })}
            placeholder="VD: Sin Island"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Slug URL *</span>
          <input
            required
            disabled={!canSave || isEdit}
            value={form.slug}
            onChange={(e) => onSlugEdit(e.target.value)}
            placeholder="dao-toi-ac"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg disabled:opacity-60"
          />
        </label>
        <label className="block">
          <span className="text-muted">Link Trailer (YouTube)</span>
          <input
            disabled={!canSave}
            value={form.trailerUrl}
            onChange={(e) => onPatch({ trailerUrl: e.target.value })}
            placeholder="https://www.youtube.com/watch?v=..."
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
      </section>

      <section className="grid gap-3 sm:grid-cols-4">
        <label className="block">
          <span className="text-muted">Loại phim</span>
          <select
            disabled={!canSave}
            value={form.type}
            onChange={(e) => onPatch({ type: e.target.value as CmsMovieType })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          >
            {CMS_TYPE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-muted">Trạng thái phát sóng</span>
          <select
            disabled={!canSave}
            value={form.status}
            onChange={(e) => onPatch({ status: e.target.value as CmsMovieStatus })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          >
            <option value="ongoing">Đang chiếu (ongoing)</option>
            <option value="completed">Hoàn tất (completed)</option>
          </select>
        </label>
        <label className="block">
          <span className="text-muted">Năm phát hành</span>
          <input
            type="number"
            min={1900}
            max={2100}
            disabled={!canSave}
            value={form.year ?? ""}
            onChange={(e) =>
              onPatch({ year: e.target.value ? Number(e.target.value) : null })
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Chất lượng</span>
          <input
            disabled={!canSave}
            value={form.quality}
            onChange={(e) => onPatch({ quality: e.target.value })}
            placeholder="FHD / 4K"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Ngôn ngữ</span>
          <input
            disabled={!canSave}
            value={form.lang}
            onChange={(e) => onPatch({ lang: e.target.value })}
            placeholder="Vietsub / Thuyết Minh"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Thời lượng</span>
          <input
            disabled={!canSave}
            value={form.time}
            onChange={(e) => onPatch({ time: e.target.value })}
            placeholder="45 phút/tập"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Tập hiện tại</span>
          <input
            disabled={!canSave}
            value={form.episodeCurrent}
            onChange={(e) => onPatch({ episodeCurrent: e.target.value })}
            placeholder="Tập 12 / Full"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Tổng số tập</span>
          <input
            disabled={!canSave}
            value={form.episodeTotal}
            onChange={(e) => onPatch({ episodeTotal: e.target.value })}
            placeholder="24"
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
        </label>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <span className="block text-muted">Ảnh Poster (Dọc)</span>
          <div className="flex gap-1.5">
            <input
              disabled={!canSave}
              value={form.posterUrl}
              onChange={(e) => onPatch({ posterUrl: e.target.value })}
              placeholder="https://... hoặc /api/media/..."
              className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
            {canSave && (
              <button
                type="button"
                onClick={() => onPickMedia("posterUrl")}
                className="shrink-0 rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50"
              >
                Thư viện
              </button>
            )}
          </div>
        </div>
        <div className="space-y-1.5">
          <span className="block text-muted">Ảnh Backdrop / Thumbnail (Ngang)</span>
          <div className="flex gap-1.5">
            <input
              disabled={!canSave}
              value={form.thumbUrl}
              onChange={(e) => onPatch({ thumbUrl: e.target.value })}
              placeholder="https://... hoặc /api/media/..."
              className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
            {canSave && (
              <button
                type="button"
                onClick={() => onPickMedia("thumbUrl")}
                className="shrink-0 rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50"
              >
                Thư viện
              </button>
            )}
          </div>
        </div>
      </section>

      <label className="block">
        <span className="text-muted">Nội dung tóm tắt</span>
        <textarea
          rows={3}
          disabled={!canSave}
          value={form.content}
          onChange={(e) => onPatch({ content: e.target.value })}
          placeholder="Nhập mô tả nội dung phim..."
          className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
        />
      </label>

      <CmsTaxonomyFields
        actors={form.actors}
        directors={form.directors}
        categories={form.categories}
        countries={form.countries}
        canSave={canSave}
        onChangeActors={handleChangeActors}
        onChangeDirectors={handleChangeDirectors}
        onChangeCategories={handleChangeCategories}
        onChangeCountries={handleChangeCountries}
      />

      <section className="grid gap-3 rounded-2xl border border-border bg-canvas/50 p-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-muted">Nhãn hiển thị (Badge, VD: ĐỘC QUYỀN)</span>
          <input
            disabled={!canSave}
            value={form.badge}
            onChange={(e) => onPatch({ badge: e.target.value })}
            className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-fg"
          />
        </label>
        <label className="block">
          <span className="text-muted">Thông báo trên trang xem phim</span>
          <input
            disabled={!canSave}
            value={form.notice}
            onChange={(e) => onPatch({ notice: e.target.value })}
            className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-2 text-fg"
          />
        </label>
        <div className="flex flex-wrap gap-5 sm:col-span-2">
          <label className="flex items-center gap-2 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canSave}
              checked={form.featured}
              onChange={(e) => onPatch({ featured: e.target.checked })}
            />
            Ghim phim nổi bật
          </label>
          <label className="flex items-center gap-2 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canSave}
              checked={form.hidden}
              onChange={(e) => onPatch({ hidden: e.target.checked })}
            />
            Ẩn phim khỏi trang chủ
          </label>
        </div>
      </section>
    </>
  );
}
