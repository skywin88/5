"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";

import {
  AdminApiError,
  deleteMovieOverride,
  getMovieOverrides,
  searchAdminMovies,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type MovieOverride,
  type SearchMovieItem,
} from "../shared/admin-types";
import { PROVIDER_OPTIONS } from "../shared/cms-streaming-types";
import { useConfirmAction } from "../shared/useConfirmAction";
import { MovieOverrideDrawer, type OverrideDrawerInitial } from "./MovieOverrideDrawer";

interface MovieOverridesPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function MovieOverridesPanel({
  user,
  round,
  onNotify,
  onRefresh,
}: MovieOverridesPanelProps) {
  const [provider, setProvider] = useState("kkphim");
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<SearchMovieItem[]>([]);
  const [searching, setSearching] = useState(false);

  const [overrides, setOverrides] = useState<MovieOverride[]>([]);
  const [overrideFilter, setOverrideFilter] = useState("");
  const [drawerInitial, setDrawerInitial] = useState<OverrideDrawerInitial | null>(null);
  const confirmDelete = useConfirmAction<string>();

  const canCreate = hasAdminPerm(user, "movies", "create");
  const canEdit = hasAdminPerm(user, "movies", "edit");
  const canDelete = hasAdminPerm(user, "movies", "delete");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const list = await getMovieOverrides();
        if (!cancelled) setOverrides(Array.isArray(list) ? list : []);
      } catch (err) {
        if (!cancelled) {
          onNotify(
            "err",
            err instanceof Error ? err.message : "Không tải được danh sách ghi đè phim.",
          );
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [onNotify, round]);

  // Tu dong nap trang 1 theo nguon dang chon de Admin nhin thay phim dang chay ngay khi mo tab.
  useEffect(() => {
    let cancelled = false;
    async function loadCatalog() {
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
    void loadCatalog();
    return () => {
      cancelled = true;
    };
  }, [provider]);

  const overrideMap = useMemo(() => {
    const map = new Map<string, MovieOverride>();
    for (const ov of overrides) map.set(ov.key, ov);
    return map;
  }, [overrides]);

  const filteredOverrides = useMemo(() => {
    const q = overrideFilter.trim().toLowerCase();
    if (!q) return overrides;
    return overrides.filter(
      (ov) =>
        ov.key.toLowerCase().includes(q) ||
        ov.customTitle.toLowerCase().includes(q) ||
        ov.badge.toLowerCase().includes(q) ||
        ov.notice.toLowerCase().includes(q),
    );
  }, [overrideFilter, overrides]);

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

  const openFromSearch = useCallback(
    (movie: SearchMovieItem) => {
      const key = `${movie.provider}:${movie.slug}`;
      const existing = overrideMap.get(key);
      if (existing) {
        setDrawerInitial({
          isEdit: true,
          hintTitle: movie.name,
          input: {
            provider: existing.provider,
            slug: existing.slug,
            hidden: existing.hidden,
            featured: existing.featured,
            badge: existing.badge,
            customTitle: existing.customTitle,
            customPoster: existing.customPoster,
            notice: existing.notice,
            customBackupUrl: existing.customBackupUrl ?? "",
            viewAspect: existing.viewAspect ?? "auto",
          },
        });
        return;
      }
      setDrawerInitial({
        isEdit: false,
        hintTitle: movie.name,
        input: {
          provider: movie.provider,
          slug: movie.slug,
          hidden: false,
          featured: false,
          badge: "",
          customTitle: "",
          customPoster: "",
          notice: "",
          customBackupUrl: "",
          viewAspect: "auto",
        },
      });
    },
    [overrideMap],
  );

  const openExistingOverride = useCallback((ov: MovieOverride) => {
    setDrawerInitial({
      isEdit: true,
      input: {
        provider: ov.provider,
        slug: ov.slug,
        hidden: ov.hidden,
        featured: ov.featured,
        badge: ov.badge,
        customTitle: ov.customTitle,
        customPoster: ov.customPoster,
        notice: ov.notice,
        customBackupUrl: ov.customBackupUrl ?? "",
        viewAspect: ov.viewAspect ?? "auto",
      },
    });
  }, []);

  const openManualCreate = useCallback(() => {
    setDrawerInitial({
      isEdit: false,
      input: {
        provider,
        slug: "",
        hidden: false,
        featured: false,
        badge: "",
        customTitle: "",
        customPoster: "",
        notice: "",
        customBackupUrl: "",
        viewAspect: "auto",
      },
    });
  }, [provider]);

  const handleDelete = useCallback(
    (key: string) => {
      if (!canDelete) return;
      confirmDelete.armOrConfirm(key, async () => {
        try {
          await deleteMovieOverride(key);
          broadcastLiveConfigSync();
          onNotify("ok", `Đã xoá ghi đè ${key}.`);
          onRefresh();
        } catch (err) {
          onNotify(
            "err",
            err instanceof AdminApiError ? err.message : "Không xoá được ghi đè phim.",
          );
        }
      });
    },
    [canDelete, confirmDelete, onNotify, onRefresh],
  );

  const closeDrawer = useCallback(() => setDrawerInitial(null), []);

  return (
    <div className="grid gap-6 text-xs lg:grid-cols-2">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div>
          <h2 className="text-sm font-bold text-fg">Tìm kiếm phim từ nguồn ngoài</h2>
          <p className="mt-0.5 text-muted">
            Chọn phim để ghi đè tên (`customTitle`), poster (`customPoster`), nhãn, thông báo hoặc ghim/ẩn.
          </p>
        </div>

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
              placeholder="Tên phim (trống = mới nhất)..."
              className="w-full rounded-xl border border-border bg-canvas py-2 pl-8 pr-3 text-fg"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="rounded-xl bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
          >
            {searching ? "Tìm…" : "Tìm"}
          </button>
        </form>

        <div className="max-h-[460px] space-y-2 overflow-y-auto pr-1">
          {results.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-muted">
              Nhập tên phim hoặc bấm Tìm để duyệt kho phim từ máy chủ đã chọn.
            </p>
          ) : (
            results.map((movie) => {
              const key = `${movie.provider}:${movie.slug}`;
              const hasOv = overrideMap.has(key);
              const thumb = movie.posterUrl || movie.thumbUrl;
              return (
                <div
                  key={key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-canvas/60 px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    {thumb ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={thumb} alt="" className="h-12 w-9 shrink-0 rounded-md object-cover" />
                    ) : (
                      <div className="h-12 w-9 shrink-0 rounded-md bg-chip" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-fg">{movie.name}</p>
                      <p className="truncate text-[11px] text-muted">
                        {key} · {movie.year ?? "N/A"}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openFromSearch(movie)}
                    className={`shrink-0 rounded-full px-3 py-1.5 font-semibold transition ${
                      hasOv
                        ? "bg-brand/20 text-brand hover:bg-brand hover:text-brand-fg"
                        : "border border-border bg-surface text-fg hover:border-brand/50"
                    }`}
                  >
                    {hasOv ? "Đang ghi đè · Sửa" : "Ghi đè hiển thị"}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-fg">
              Danh sách phim đang ghi đè ({overrides.length})
            </h2>
            <p className="mt-0.5 text-muted">Bấm trực tiếp vào một dòng bên dưới để chỉnh sửa.</p>
          </div>
          {canEdit && (
            <button
              type="button"
              onClick={openManualCreate}
              className="rounded-full border border-border bg-canvas px-3.5 py-1.5 font-semibold text-fg hover:border-brand/50"
            >
              + Nhập Slug thủ công
            </button>
          )}
        </div>

        <input
          value={overrideFilter}
          onChange={(e) => setOverrideFilter(e.target.value)}
          placeholder="Lọc theo key, tên tuỳ chỉnh, nhãn..."
          className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
        />

        <div className="max-h-[460px] divide-y divide-border overflow-y-auto rounded-xl border border-border bg-canvas/40">
          {filteredOverrides.length === 0 ? (
            <p className="p-6 text-center text-muted">Chưa có phim nào được ghi đè hiển thị.</p>
          ) : (
            filteredOverrides.map((ov) => (
              <div
                key={ov.key}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 transition hover:bg-surface-hover/60"
              >
                <button
                  type="button"
                  onClick={() => openExistingOverride(ov)}
                  className="flex min-w-0 flex-1 items-center gap-3 text-left"
                >
                  {ov.customPoster ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={ov.customPoster}
                      alt=""
                      className="h-11 w-8 shrink-0 rounded object-cover"
                    />
                  ) : (
                    <div className="grid h-11 w-8 shrink-0 place-items-center rounded bg-chip text-[10px] font-bold text-muted">
                      OV
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate font-bold text-fg">
                        {ov.customTitle || ov.key}
                      </span>
                      {ov.featured && (
                        <span className="rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold text-brand">
                          Nổi bật
                        </span>
                      )}
                      {ov.hidden && (
                        <span className="rounded-full bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-300">
                          Đang ẩn
                        </span>
                      )}
                      {ov.badge && (
                        <span className="rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-fg">
                          {ov.badge}
                        </span>
                      )}
                    </div>
                    <p className="truncate text-[11px] text-muted">
                      {ov.key}
                      {ov.notice ? ` · ${ov.notice}` : ""}
                    </p>
                  </div>
                </button>

                {canDelete && (
                  <button
                    type="button"
                    onClick={() => handleDelete(ov.key)}
                    aria-label={`Xoá ghi đè ${ov.key}`}
                    className={`shrink-0 rounded-full px-2.5 py-1.5 transition ${
                      confirmDelete.armedId === ov.key
                        ? "bg-red-600 text-[10px] font-bold text-white"
                        : "text-muted hover:text-red-400"
                    }`}
                  >
                    {confirmDelete.armedId === ov.key ? (
                      "Xác nhận?"
                    ) : (
                      <TrashIcon width={14} height={14} />
                    )}
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      <MovieOverrideDrawer
        open={Boolean(drawerInitial)}
        initial={drawerInitial}
        canEdit={canEdit}
        canUpload={canCreate || canEdit}
        canDeleteMedia={canDelete}
        onClose={closeDrawer}
        onSaved={onRefresh}
        onNotify={onNotify}
      />
    </div>
  );
}
