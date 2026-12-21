"use client";

import { useCallback, useState } from "react";

import { CloseIcon } from "@/components/ui/icons";

import type { CmsTaxonomyItem } from "../shared/cms-streaming-types";
import { slugifyVietnamese } from "../shared/cms-streaming-types";

const CATEGORY_PRESETS = [
  "Hành Động",
  "Tình Cảm",
  "Kinh Dị",
  "Hài Hước",
  "Viễn Tưởng",
  "Cổ Trang",
  "Tâm Lý",
  "Hoạt Hình",
  "Hình Sự",
];

const COUNTRY_PRESETS = [
  "Việt Nam",
  "Hàn Quốc",
  "Trung Quốc",
  "Âu Mỹ",
  "Nhật Bản",
  "Thái Lan",
];

interface CmsTaxonomyFieldsProps {
  actors: string[];
  directors: string[];
  categories: CmsTaxonomyItem[];
  countries: CmsTaxonomyItem[];
  canSave: boolean;
  onChangeActors: (next: string[]) => void;
  onChangeDirectors: (next: string[]) => void;
  onChangeCategories: (next: CmsTaxonomyItem[]) => void;
  onChangeCountries: (next: CmsTaxonomyItem[]) => void;
}

export function CmsTaxonomyFields({
  actors,
  directors,
  categories,
  countries,
  canSave,
  onChangeActors,
  onChangeDirectors,
  onChangeCategories,
  onChangeCountries,
}: CmsTaxonomyFieldsProps) {
  return (
    <div className="space-y-4 rounded-2xl border border-border bg-canvas/50 p-4">
      <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted">
        Phân loại &amp; Nhân sự phim
      </h4>

      <div className="grid gap-4 sm:grid-cols-2">
        <StringTagInput
          label="Diễn viên"
          placeholder="Nhập tên, nhấn Enter hoặc dấu phẩy..."
          items={actors}
          disabled={!canSave}
          onChange={onChangeActors}
        />
        <StringTagInput
          label="Đạo diễn"
          placeholder="Nhập tên đạo diễn..."
          items={directors}
          disabled={!canSave}
          onChange={onChangeDirectors}
        />
      </div>

      <TaxonomyTagInput
        label="Thể loại (Categories)"
        placeholder="VD: Hành Động"
        items={categories}
        presets={CATEGORY_PRESETS}
        disabled={!canSave}
        onChange={onChangeCategories}
      />

      <TaxonomyTagInput
        label="Quốc gia (Countries)"
        placeholder="VD: Việt Nam"
        items={countries}
        presets={COUNTRY_PRESETS}
        disabled={!canSave}
        onChange={onChangeCountries}
      />
    </div>
  );
}

function StringTagInput({
  label,
  placeholder,
  items,
  disabled,
  onChange,
}: {
  label: string;
  placeholder: string;
  items: string[];
  disabled: boolean;
  onChange: (next: string[]) => void;
}) {
  const [draft, setDraft] = useState("");

  const commitDraft = useCallback(() => {
    const incoming = draft
      .split(/[,;\r\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (incoming.length === 0) return;
    const seen = new Set(items.map((x) => x.toLowerCase()));
    const additions = incoming.filter((x) => {
      const low = x.toLowerCase();
      if (seen.has(low)) return false;
      seen.add(low);
      return true;
    });
    if (additions.length > 0) onChange([...items, ...additions]);
    setDraft("");
  }, [draft, items, onChange]);

  return (
    <div className="space-y-1.5">
      <span className="block text-muted">{label}</span>
      <div className="flex gap-1.5">
        <input
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              commitDraft();
            }
          }}
          placeholder={placeholder}
          className="min-w-0 flex-1 rounded-xl border border-border bg-surface px-3 py-1.5 text-fg outline-none focus:border-brand/60 disabled:opacity-60"
        />
        {!disabled && (
          <button
            type="button"
            onClick={commitDraft}
            className="shrink-0 rounded-xl border border-border bg-chip px-3 py-1.5 font-semibold text-fg hover:border-brand/50"
          >
            Thêm
          </button>
        )}
      </div>
      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {items.map((item) => (
            <span
              key={item}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] text-fg"
            >
              <span>{item}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Xoá ${item}`}
                  onClick={() => onChange(items.filter((x) => x !== item))}
                  className="text-muted hover:text-red-400"
                >
                  <CloseIcon width={11} height={11} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function TaxonomyTagInput({
  label,
  placeholder,
  items,
  presets,
  disabled,
  onChange,
}: {
  label: string;
  placeholder: string;
  items: CmsTaxonomyItem[];
  presets: string[];
  disabled: boolean;
  onChange: (next: CmsTaxonomyItem[]) => void;
}) {
  const [nameDraft, setNameDraft] = useState("");
  const [slugDraft, setSlugDraft] = useState("");

  const addEntry = useCallback(
    (rawName: string, rawSlug?: string) => {
      const cleanName = rawName.trim();
      if (!cleanName) return;
      const cleanSlug = (rawSlug?.trim() || slugifyVietnamese(cleanName)).toLowerCase();
      if (!cleanSlug || items.some((item) => item.slug === cleanSlug)) return;
      onChange([...items, { id: cleanSlug, name: cleanName, slug: cleanSlug }]);
    },
    [items, onChange],
  );

  const handleManualAdd = useCallback(() => {
    addEntry(nameDraft, slugDraft);
    setNameDraft("");
    setSlugDraft("");
  }, [addEntry, nameDraft, slugDraft]);

  return (
    <div className="space-y-2 border-t border-border/60 pt-3">
      <span className="block text-muted">{label}</span>
      <div className="grid gap-1.5 sm:grid-cols-[1fr_1fr_auto]">
        <input
          value={nameDraft}
          disabled={disabled}
          onChange={(e) => setNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleManualAdd();
            }
          }}
          placeholder={placeholder}
          className="rounded-xl border border-border bg-surface px-3 py-1.5 text-fg outline-none focus:border-brand/60 disabled:opacity-60"
        />
        <input
          value={slugDraft}
          disabled={disabled}
          onChange={(e) => setSlugDraft(e.target.value)}
          placeholder="Slug (tự tạo nếu để trống)"
          className="rounded-xl border border-border bg-surface px-3 py-1.5 font-mono text-[11px] text-fg outline-none focus:border-brand/60 disabled:opacity-60"
        />
        {!disabled && (
          <button
            type="button"
            onClick={handleManualAdd}
            className="rounded-xl border border-border bg-chip px-3 py-1.5 font-semibold text-fg hover:border-brand/50"
          >
            + Thêm
          </button>
        )}
      </div>

      {!disabled && (
        <div className="flex flex-wrap gap-1">
          {presets.map((preset) => {
            const pSlug = slugifyVietnamese(preset);
            const active = items.some((x) => x.slug === pSlug);
            return (
              <button
                key={pSlug}
                type="button"
                onClick={() =>
                  active
                    ? onChange(items.filter((x) => x.slug !== pSlug))
                    : addEntry(preset, pSlug)
                }
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold transition ${
                  active
                    ? "bg-brand text-brand-fg"
                    : "border border-border bg-surface text-muted hover:text-fg"
                }`}
              >
                {active ? `✓ ${preset}` : `+ ${preset}`}
              </button>
            );
          })}
        </div>
      )}

      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {items.map((item) => (
            <span
              key={item.slug}
              className="inline-flex items-center gap-1.5 rounded-full border border-brand/35 bg-brand/10 px-2.5 py-0.5 text-[11px] font-medium text-fg"
            >
              <span>{item.name}</span>
              <span className="font-mono text-[10px] text-muted">/{item.slug}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Xoá ${item.name}`}
                  onClick={() => onChange(items.filter((x) => x.slug !== item.slug))}
                  className="text-muted hover:text-red-400"
                >
                  <CloseIcon width={11} height={11} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
