"use client";

import { useCallback, useEffect, useState, type DragEvent, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";

import {
  AdminApiError,
  saveAdminTop10,
  searchAdminMovies,
} from "../shared/admin-api";
import type {
  FeaturedTop10Config,
  SearchMovieItem,
  Top10PinItem,
} from "../shared/admin-types";
import { PROVIDER_OPTIONS } from "../shared/cms-streaming-types";

interface Top10StudioPanelProps {
  top10: FeaturedTop10Config;
  canEdit: boolean;
  onChange: (next: FeaturedTop10Config) => void;
  onPublished: (bundle: Awaited<ReturnType<typeof saveAdminTop10>>) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

/**
 * Module quan tri rieng cho "Top 10 Bo Phim Hay Nhat":
 * - Tim va them/bot phim vao danh sach Top 10
 * - Keo-tha (drag & drop) hoac nhap vi tri 1..10, bat/tat tung muc
 * - Chon che do du phong hybrid_auto vs pinned_only va dong bo Live ngay
 */
export function Top10StudioPanel({
  top10,
  canEdit,
  onChange,
  onPublished,
  onNotify,
}: Top10StudioPanelProps) {
  const [provider, setProvider] = useState("kkphim");
  const [keyword, setKeyword] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchMovieItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function preload() {
      setSearching(true);
      try {
        const list = await searchAdminMovies(provider, "");
        if (!cancelled) setResults(list);
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }
    void preload();
    return () => {
      cancelled = true;
    };
  }, [provider]);

  const patchConfig = useCallback(
    (patch: Partial<FeaturedTop10Config>) => {
      onChange({ ...top10, ...patch });
    },
    [onChange, top10],
  );

  const renumberItems = useCallback(
    (items: Top10PinItem[]) =>
      items.slice(0, 10).map((item, idx) => ({ ...item, rank: idx + 1 })),
    [],
  );

  const handleSearch = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (searching) return;
      setSearching(true);
      try {
        const list = await searchAdminMovies(provider, keyword);
        setResults(list);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tìm được phim.");
      } finally {
        setSearching(false);
      }
    },
    [keyword, onNotify, provider, searching],
  );

  const addMovie = useCallback(
    (movie: SearchMovieItem) => {
      if (top10.items.length >= 10) {
        onNotify("err", "Danh sách ghim Top 10 đã đủ 10 vị trí.");
        return;
      }
      if (top10.items.some((x) => x.provider === movie.provider && x.slug === movie.slug)) {
        onNotify("err", `Phim "${movie.name}" đã nằm trong danh sách.`);
        return;
      }
      const next: Top10PinItem = {
        rank: top10.items.length + 1,
        provider: movie.provider,
        slug: movie.slug,
        enabled: true,
        customNote: movie.year ? `Phát hành ${movie.year}` : "Đề cử BTV",
        pinnedAt: new Date().toISOString(),
      };
      patchConfig({ items: renumberItems([...top10.items, next]) });
    },
    [onNotify, patchConfig, renumberItems, top10.items],
  );

  const moveItem = useCallback(
    (fromIdx: number, toIdx: number) => {
      if (toIdx < 0 || toIdx >= top10.items.length || fromIdx === toIdx) return;
      const next = [...top10.items];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      patchConfig({ items: renumberItems(next) });
    },
    [patchConfig, renumberItems, top10.items],
  );

  const handleRankInput = useCallback(
    (index: number, rawRank: number) => {
      if (!Number.isFinite(rawRank)) return;
      const clamped = Math.max(1, Math.min(top10.items.length, Math.round(rawRank))) - 1;
      moveItem(index, clamped);
    },
    [moveItem, top10.items.length],
  );

  const removeItem = useCallback(
    (index: number) => {
      patchConfig({ items: renumberItems(top10.items.filter((_, idx) => idx !== index)) });
    },
    [patchConfig, renumberItems, top10.items],
  );

  const patchItem = useCallback(
    (index: number, patch: Partial<Top10PinItem>) => {
      patchConfig({
        items: top10.items.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
      });
    },
    [patchConfig, top10.items],
  );

  const handleDragStart = useCallback((index: number) => {
    setDragIndex(index);
  }, []);

  const handleDragOver = useCallback((event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  }, []);

  const handleDrop = useCallback(
    (targetIndex: number) => {
      if (dragIndex !== null && dragIndex !== targetIndex) {
        moveItem(dragIndex, targetIndex);
      }
      setDragIndex(null);
    },
    [dragIndex, moveItem],
  );

  const handleSaveAndPublishNow = useCallback(async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const updated = await saveAdminTop10(top10);
      onPublished(updated);
      broadcastLiveConfigSync();
      onNotify("ok", "Đã lưu & đồng bộ Top 10 Bộ Phim Hay Nhất ra trang chủ!");
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không xuất bản được Top 10.");
    } finally {
      setSaving(false);
    }
  }, [canEdit, onNotify, onPublished, saving, top10]);

  return (
    <div className="space-y-5 text-xs">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-fg">
              Cấu hình &quot;Top 10 Bộ Phim Hay Nhất&quot;
            </h2>
            <p className="mt-0.5 text-muted">
              Hỗ trợ kéo-thả thứ tự 1–10, bật/tắt từng slot và đồng bộ tức thì ra trang chủ.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveAndPublishNow()}
              className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg shadow-md shadow-brand/20 hover:brightness-110 disabled:opacity-45"
            >
              {saving ? "Đang đồng bộ…" : "Lưu & Xuất bản Top 10 ngay"}
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-muted">Tiêu đề khối Top 10</span>
            <input
              disabled={!canEdit}
              value={top10.title}
              onChange={(e) => patchConfig({ title: e.target.value })}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>
          <label className="block">
            <span className="text-muted">Chú thích phụ</span>
            <input
              disabled={!canEdit}
              value={top10.subtitle}
              onChange={(e) => patchConfig({ subtitle: e.target.value })}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={top10.enabled}
              onChange={(e) => patchConfig({ enabled: e.target.checked })}
            />
            Bật hiển thị Top 10 tuỳ chỉnh trên Trang chủ
          </label>

          <label className="block">
            <span className="text-muted">Chế độ dự phòng khi ghim ít hơn 10 phim</span>
            <select
              disabled={!canEdit}
              value={top10.fillMode}
              onChange={(e) =>
                patchConfig({
                  fillMode: e.target.value as FeaturedTop10Config["fillMode"],
                })
              }
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="hybrid_auto">
                Tự điền phần còn thiếu theo Lượt xem cao nhất (Khuyên dùng)
              </option>
              <option value="pinned_only">
                Chỉ hiển thị đúng các phim Admin đã ghim
              </option>
            </select>
          </label>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5">
        <h3 className="text-sm font-bold text-fg">
          Tìm kiếm phim để thêm vào Top 10 ({top10.items.length}/10)
        </h3>

        <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          >
            {PROVIDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <div className="relative min-w-[180px] flex-1">
            <SearchIcon
              width={14}
              height={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="Nhập tên phim cần tìm…"
              className="w-full rounded-xl border border-border bg-canvas py-2 pl-8 pr-3 text-fg"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="rounded-xl border border-border bg-chip px-4 py-2 font-semibold text-fg hover:border-brand/50"
          >
            {searching ? "Đang tìm…" : "Tìm"}
          </button>
        </form>

        {results.length > 0 && (
          <div className="grid max-h-44 gap-2 overflow-y-auto rounded-xl border border-border bg-canvas/60 p-2 sm:grid-cols-2">
            {results.slice(0, 12).map((m) => (
              <div
                key={`${m.provider}:${m.slug}`}
                className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{m.name}</p>
                  <p className="truncate text-[10px] text-muted">
                    {m.provider}:{m.slug} · {m.year ?? "N/A"}
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => addMovie(m)}
                    className="shrink-0 rounded-full bg-brand/20 px-2.5 py-1 text-[11px] font-bold text-brand hover:bg-brand hover:text-brand-fg"
                  >
                    + Top 10
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {top10.items.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
              Chưa ghim phim nào. Với chế độ Tự điền, trang chủ hiện sử dụng 10 phim lượt xem cao nhất.
            </p>
          ) : (
            top10.items.map((item, idx) => (
              <div
                key={`${item.provider}:${item.slug}`}
                draggable={canEdit}
                onDragStart={() => handleDragStart(idx)}
                onDragOver={handleDragOver}
                onDrop={() => handleDrop(idx)}
                className={`flex flex-wrap items-center gap-2.5 rounded-xl border px-3 py-2.5 transition ${
                  dragIndex === idx
                    ? "border-brand bg-brand/15 opacity-75"
                    : "border-border bg-canvas/70 hover:border-brand/40"
                }`}
              >
                <span
                  title="Kéo-thả để đổi vị trí"
                  className="cursor-grab select-none text-muted"
                >
                  ⋮⋮
                </span>
                <label className="flex items-center gap-1">
                  <span className="text-[11px] font-bold text-brand">#</span>
                  <input
                    type="number"
                    min={1}
                    max={top10.items.length}
                    disabled={!canEdit}
                    value={idx + 1}
                    onChange={(e) => handleRankInput(idx, Number(e.target.value))}
                    className="w-12 rounded-lg border border-border bg-surface px-2 py-1 text-center font-mono font-bold text-fg"
                  />
                </label>

                <div className="min-w-[140px] flex-1">
                  <p className="truncate font-mono font-semibold text-fg">
                    {item.provider}:{item.slug}
                  </p>
                  <input
                    disabled={!canEdit}
                    value={item.customNote}
                    onChange={(e) => patchItem(idx, { customNote: e.target.value })}
                    placeholder="Ghi chú nổi bật khi hover (VD: Top 1 Tuần)…"
                    className="mt-1 w-full rounded-lg border border-border bg-surface px-2.5 py-1 text-[11px] text-fg"
                  />
                </div>

                <label className="flex items-center gap-1 text-[11px] text-fg">
                  <input
                    type="checkbox"
                    disabled={!canEdit}
                    checked={item.enabled}
                    onChange={(e) => patchItem(idx, { enabled: e.target.checked })}
                  />
                  Hiện
                </label>

                {canEdit && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => moveItem(idx, idx - 1)}
                      className="rounded border border-border px-1.5 py-0.5 text-[11px] disabled:opacity-30"
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      disabled={idx === top10.items.length - 1}
                      onClick={() => moveItem(idx, idx + 1)}
                      className="rounded border border-border px-1.5 py-0.5 text-[11px] disabled:opacity-30"
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      aria-label={`Xoá ${item.slug} khỏi Top 10`}
                      onClick={() => removeItem(idx)}
                      className="grid size-7 place-items-center rounded-full text-muted hover:bg-red-500/15 hover:text-red-300"
                    >
                      <TrashIcon width={13} height={13} />
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
