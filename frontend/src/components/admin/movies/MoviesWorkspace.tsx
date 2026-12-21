"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";
import { relativeTime, statusLabel, typeLabel } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type MoviesSubTab,
  type PageMeta,
} from "../shared/admin-types";
import { deleteCmsMovie, listCmsMovies } from "../shared/cms-streaming-api";
import {
  CMS_TYPE_OPTIONS,
  type CmsMovieSummary,
} from "../shared/cms-streaming-types";
import { useConfirmAction } from "../shared/useConfirmAction";
import { CmsMovieEditorDrawer } from "./CmsMovieEditorDrawer";
import { MovieLogosPanel } from "./MovieLogosPanel";
import { MovieOverridesPanel } from "./MovieOverridesPanel";
import { ShortDramasPanel } from "./ShortDramasPanel";

export type { MoviesSubTab };

interface MoviesWorkspaceProps {
  user: AdminAuthUser;
  round: number;
  requestedSubTab?: MoviesSubTab;
  onSubTabChange?: (subTab: MoviesSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function MoviesWorkspace({
  user,
  round,
  requestedSubTab,
  onSubTabChange,
  onNotify,
  onRefresh,
}: MoviesWorkspaceProps) {
  const [localSubTab, setLocalSubTab] = useState<MoviesSubTab>(requestedSubTab ?? "cms");
  const subTab = requestedSubTab ?? localSubTab;
  const selectSubTab = useCallback(
    (next: MoviesSubTab) => {
      setLocalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange],
  );

  const [searchInput, setSearchInput] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(1);

  const [movies, setMovies] = useState<CmsMovieSummary[] | null>(null);
  const [meta, setMeta] = useState<PageMeta | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingSlug, setEditingSlug] = useState<string | null>(null);
  const confirmDelete = useConfirmAction<string>();

  const canCreate = hasAdminPerm(user, "movies", "create");
  const canEdit = hasAdminPerm(user, "movies", "edit");
  const canDelete = hasAdminPerm(user, "movies", "delete");

  useEffect(() => {
    if (subTab !== "cms") return;
    let cancelled = false;
    async function load() {
      try {
        const res = await listCmsMovies({
          q: appliedQuery,
          type: typeFilter,
          status: statusFilter,
          page,
          size: 20,
        });
        if (cancelled) return;
        setMovies(res.items);
        setMeta(res.meta);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được kho phim CMS.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [appliedQuery, page, round, statusFilter, subTab, typeFilter]);

  const handleSearch = useCallback(
    (event: FormEvent) => {
      event.preventDefault();
      setPage(1);
      setAppliedQuery(searchInput);
    },
    [searchInput],
  );

  const openCreate = useCallback(() => {
    setEditingSlug(null);
    setDrawerOpen(true);
  }, []);

  const openEdit = useCallback((slug: string) => {
    setEditingSlug(slug);
    setDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  const handleDelete = useCallback(
    (movie: CmsMovieSummary) => {
      if (!canDelete) return;
      confirmDelete.armOrConfirm(movie.slug, async () => {
        try {
          await deleteCmsMovie(movie.slug);
          broadcastLiveConfigSync();
          onNotify("ok", `Đã xoá phim CMS "${movie.name}".`);
          onRefresh();
        } catch (err) {
          onNotify(
            "err",
            err instanceof AdminApiError ? err.message : "Không xoá được phim CMS.",
          );
        }
      });
    },
    [canDelete, confirmDelete, onNotify, onRefresh],
  );

  const tabs = useMemo(
    () =>
      [
        ["cms", "Kho Phim CMS Tự Quản Lý"],
        ["short-dramas", "Phim Ngắn (Nguồn & Ẩn/Hiện)"],
        ["overrides", "Ghi Đè Phim Nguồn Ngoài"],
        ["logos", "Logo Tiêu Đề (TMDB)"],
      ] as const,
    [],
  );

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => selectSubTab(id)}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                subTab === id
                  ? "bg-brand text-brand-fg shadow-sm"
                  : "border border-border bg-surface text-muted hover:border-brand/40 hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === "cms" && canCreate && (
          <button
            type="button"
            onClick={openCreate}
            className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg shadow-md shadow-brand/20 hover:brightness-110"
          >
            + Thêm phim CMS mới
          </button>
        )}
      </div>

      {subTab === "cms" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface/80 p-4">
            <form onSubmit={handleSearch} className="flex min-w-[240px] flex-1 gap-2">
              <div className="relative flex-1">
                <SearchIcon
                  width={14}
                  height={14}
                  className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                />
                <input
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Tìm tên phim, tên gốc hoặc slug..."
                  className="w-full rounded-xl border border-border bg-canvas py-2 pl-8 pr-3 text-fg outline-none focus:border-brand/60"
                />
              </div>
              <button
                type="submit"
                className="rounded-xl bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110"
              >
                Tìm
              </button>
            </form>

            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="all">Tất cả loại phim</option>
              {CMS_TYPE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="all">Mọi trạng thái</option>
              <option value="ongoing">Đang chiếu (ongoing)</option>
              <option value="completed">Hoàn tất (completed)</option>
            </select>
          </div>

          {error ? (
            <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
              {error}
            </p>
          ) : !movies ? (
            <div className="skeleton h-64 rounded-2xl" />
          ) : movies.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center text-muted">
              Chưa có phim CMS nào khớp điều kiện lọc. Bấm &quot;+ Thêm phim CMS mới&quot; để tự xuất bản phim.
            </div>
          ) : (
            <div className="motion-fade-up overflow-x-auto rounded-2xl border border-border bg-surface/85">
              <table className="w-full min-w-[820px] text-left">
                <thead className="border-b border-border bg-canvas/60 text-[11px] uppercase tracking-wider text-muted">
                  <tr>
                    <th className="px-4 py-3">Phim</th>
                    <th className="px-4 py-3">Phân loại</th>
                    <th className="px-4 py-3">Tập / Chất lượng</th>
                    <th className="px-4 py-3">Hiển thị</th>
                    <th className="px-4 py-3">Cập nhật</th>
                    <th className="px-4 py-3 text-right">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {movies.map((movie) => {
                    const thumb = movie.posterUrl || movie.thumbUrl;
                    return (
                      <tr key={movie.slug} className="transition hover:bg-surface-hover/60">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {thumb ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={thumb}
                                alt=""
                                className="h-12 w-9 shrink-0 rounded-md object-cover"
                              />
                            ) : (
                              <div className="grid h-12 w-9 shrink-0 place-items-center rounded-md bg-chip text-[10px] font-bold text-muted">
                                CMS
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="truncate font-bold text-fg">{movie.name}</p>
                              <p className="truncate text-[11px] text-muted">
                                {movie.originName ? `${movie.originName} · ` : ""}
                                <span className="font-mono">{movie.slug}</span>
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <p className="font-semibold text-fg">
                            {typeLabel(movie.type) ?? movie.type} {movie.year ? `(${movie.year})` : ""}
                          </p>
                          <p className="text-[11px]">
                            {statusLabel(movie.status) ?? movie.status}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          <p className="font-semibold text-fg">
                            {movie.episodeCurrent || "—"}
                            {movie.episodeTotal ? ` / ${movie.episodeTotal}` : ""}
                          </p>
                          <p className="text-[11px]">
                            {[movie.quality, movie.lang].filter(Boolean).join(" · ") || "—"}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            {movie.featured && (
                              <span className="rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold text-brand">
                                Nổi bật
                              </span>
                            )}
                            {movie.hidden ? (
                              <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-300">
                                Đang ẩn
                              </span>
                            ) : (
                              <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                                Công khai
                              </span>
                            )}
                            {movie.badge && (
                              <span className="rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-fg">
                                {movie.badge}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted" suppressHydrationWarning>
                          {movie.updatedAt ? relativeTime(movie.updatedAt) : "—"}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEdit(movie.slug)}
                              className="rounded-full border border-border bg-canvas px-3 py-1 font-semibold text-fg hover:border-brand/50"
                            >
                              {canEdit ? "Chỉnh sửa" : "Chi tiết"}
                            </button>
                            {canDelete && (
                              <button
                                type="button"
                                onClick={() => handleDelete(movie)}
                                aria-label={`Xoá phim ${movie.name}`}
                                className={`rounded-full px-2.5 py-1 transition ${
                                  confirmDelete.armedId === movie.slug
                                    ? "bg-red-600 text-[10px] font-bold text-white"
                                    : "text-muted hover:text-red-400"
                                }`}
                              >
                                {confirmDelete.armedId === movie.slug ? (
                                  "Xác nhận?"
                                ) : (
                                  <TrashIcon width={14} height={14} />
                                )}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-muted">
              <span>
                Trang {meta.page} / {meta.totalPages} · Tổng {meta.totalItems} phim CMS
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
                >
                  Trang trước
                </button>
                <button
                  type="button"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
                >
                  Trang sau
                </button>
              </div>
            </div>
          )}
        </section>
      ) : subTab === "short-dramas" ? (
        <ShortDramasPanel user={user} round={round} onNotify={onNotify} onRefresh={onRefresh} />
      ) : subTab === "overrides" ? (
        <MovieOverridesPanel user={user} round={round} onNotify={onNotify} onRefresh={onRefresh} />
      ) : (
        <MovieLogosPanel user={user} round={round} onNotify={onNotify} onRefresh={onRefresh} />
      )}

      <CmsMovieEditorDrawer
        open={drawerOpen}
        editingSlug={editingSlug}
        canSave={Boolean(editingSlug ? canEdit : canCreate)}
        canUpload={canCreate || canEdit}
        canDeleteMedia={canDelete}
        onClose={closeDrawer}
        onSaved={onRefresh}
        onNotify={onNotify}
      />
    </div>
  );
}
