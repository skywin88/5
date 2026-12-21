"use client";

import { Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import type { AdultCategory } from "@/lib/adult-types";

import { AdminApiError } from "../shared/admin-api";
import {
  deleteAdminAdultCategory,
  listAdminAdultCategories,
  patchAdminAdultCategory,
  saveAdminAdultCategory,
} from "../shared/adult-admin-api";
import { useConfirmAction } from "../shared/useConfirmAction";

interface AdultCategoriesPanelProps {
  canEdit: boolean;
  canDelete?: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function AdultCategoriesPanel({
  canEdit,
  canDelete = false,
  round,
  onNotify,
  onRefresh,
}: AdultCategoriesPanelProps) {
  const [categories, setCategories] = useState<AdultCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [sortOrder, setSortOrder] = useState(10);
  const confirmDelete = useConfirmAction<string>();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const list = await listAdminAdultCategories();
        if (cancelled) return;
        setCategories([...list].sort((a, b) => a.sortOrder - b.sortOrder));
      } catch (err) {
        if (!cancelled) {
          onNotify("err", err instanceof AdminApiError ? err.message : "Không tải được thể loại.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [onNotify, round]);

  const handleSave = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (!canEdit || !slug.trim() || !name.trim()) return;
      try {
        await saveAdminAdultCategory({
          slug: slug.trim().toLowerCase(),
          name: name.trim(),
          description: description.trim(),
          sortOrder: Number(sortOrder) || 0,
          enabled: true,
        });
        broadcastLiveConfigSync();
        onNotify("ok", `Đã lưu thể loại "${name.trim()}".`);
        setSlug("");
        setName("");
        setDescription("");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được thể loại.");
      }
    },
    [canEdit, description, name, onNotify, onRefresh, slug, sortOrder],
  );

  const handleToggle = useCallback(
    async (cat: AdultCategory) => {
      if (!canEdit) return;
      try {
        await patchAdminAdultCategory(cat.slug, {
          name: cat.name,
          description: cat.description,
          sortOrder: cat.sortOrder,
          enabled: !cat.enabled,
        });
        broadcastLiveConfigSync();
        onNotify("ok", `Đã ${!cat.enabled ? "bật" : "tắt"} thể loại "${cat.name}".`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Lỗi đổi trạng thái.");
      }
    },
    [canEdit, onNotify, onRefresh],
  );

  const handleSortStep = useCallback(
    async (cat: AdultCategory, delta: number) => {
      if (!canEdit) return;
      try {
        await patchAdminAdultCategory(cat.slug, {
          name: cat.name,
          description: cat.description,
          sortOrder: Math.max(0, cat.sortOrder + delta),
          enabled: cat.enabled,
        });
        broadcastLiveConfigSync();
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Lỗi đổi thứ tự.");
      }
    },
    [canEdit, onNotify, onRefresh],
  );

  const handleDelete = useCallback(
    (cat: AdultCategory) => {
      if (!canDelete) return;
      confirmDelete.armOrConfirm(cat.slug, async () => {
        try {
          await deleteAdminAdultCategory(cat.slug);
          broadcastLiveConfigSync();
          onNotify("ok", `Đã xoá thể loại "${cat.name}".`);
          onRefresh();
        } catch (err) {
          onNotify(
            "err",
            err instanceof AdminApiError ? err.message : "Không xoá được thể loại.",
          );
        }
      });
    },
    [canDelete, confirmDelete, onNotify, onRefresh],
  );

  return (
    <div className="space-y-4">
      {canEdit && (
        <form
          onSubmit={handleSave}
          className="grid gap-3 rounded-2xl border border-border bg-surface/80 p-4 sm:grid-cols-5"
        >
          <input
            type="text"
            required
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
            placeholder="slug (vd: chau-a)"
            className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tên thể loại"
            className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Mô tả ngắn"
            className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
          <input
            type="number"
            min={0}
            value={sortOrder}
            onChange={(e) => setSortOrder(Number(e.target.value))}
            placeholder="Thứ tự"
            className="h-9 rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
          />
          <button
            type="submit"
            className="inline-flex h-9 items-center justify-center gap-1 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg"
          >
            <Plus className="size-3.5" /> Lưu thể loại
          </button>
        </form>
      )}

      <div className="divide-y divide-border overflow-hidden rounded-2xl border border-border bg-surface/80">
        {loading ? (
          <div className="skeleton m-4 h-32 rounded-xl" />
        ) : categories.length === 0 ? (
          <p className="p-8 text-center text-xs text-muted">Chưa có thể loại nào.</p>
        ) : (
          categories.map((cat) => (
            <div key={cat.slug} className="flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <p className="text-sm font-bold text-fg">
                  {cat.name}{" "}
                  <span className="ml-1 font-mono text-[11px] font-normal text-muted">
                    ({cat.slug})
                  </span>
                </p>
                <p className="text-xs text-muted">
                  Thứ tự: {cat.sortOrder} · {cat.description || "Không có mô tả"}
                </p>
              </div>

              {(canEdit || canDelete) && (
                <div className="flex items-center gap-2">
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleSortStep(cat, -1)}
                        className="rounded-lg border border-border bg-canvas px-2 py-1 text-xs text-fg"
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSortStep(cat, 1)}
                        className="rounded-lg border border-border bg-canvas px-2 py-1 text-xs text-fg"
                      >
                        ↓
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggle(cat)}
                        className={`rounded-lg border px-3 py-1 text-xs font-bold ${
                          cat.enabled
                            ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-400"
                            : "border-border bg-canvas text-muted"
                        }`}
                      >
                        {cat.enabled ? "Đang bật" : "Đang tắt"}
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => handleDelete(cat)}
                      aria-label={`Xoá thể loại ${cat.name}`}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold transition ${
                        confirmDelete.armedId === cat.slug
                          ? "bg-rose-600 text-white"
                          : "text-rose-400 hover:text-rose-300"
                      }`}
                    >
                      <Trash2 className="size-4" />
                      {confirmDelete.armedId === cat.slug && <span>Xác nhận?</span>}
                    </button>
                  )}
                </div>
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
