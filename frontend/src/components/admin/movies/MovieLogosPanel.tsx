"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { TitleLogoDisplay } from "@/components/movie/TitleLogoDisplay";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";

import {
  AdminApiError,
  crawlAdminMovieLogo,
  deleteAdminMovieLogo,
  getAdminLogoBackfillStatus,
  getMovieOverrides,
  listAdminMovieLogos,
  saveAdminMovieLogo,
  searchAdminMovies,
  startAdminLogoBackfill,
  stopAdminLogoBackfill,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdminAuthUser,
  type LogoBackfillStatus,
  type MediaAssetItem,
  type MovieLogoEntry,
  type MovieOverride,
  type SearchMovieItem,
} from "../shared/admin-types";
import { PROVIDER_OPTIONS } from "../shared/cms-streaming-types";
import { MediaLibraryModal } from "../studio/MediaLibraryModal";

interface MovieLogosPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

interface LogoEditorTarget {
  provider: string;
  slug: string;
  title: string;
  originName?: string | null;
  year?: number | null;
  tmdbId: string;
  mediaType: string;
  logoUrl: string;
  titleLogoMode: "auto" | "custom" | "none";
  playerOverlayMode: "inherit" | "show" | "hide";
}

/**
 * Muc quan ly rieng cho Title Logo URL (TMDB): tach biet khoi Slide Hero va Poster ghi de
 * de Admin kiem soat, cao lai hoac xoa ve chu mac dinh cho tung phim.
 */
export function MovieLogosPanel({ user, round, onNotify, onRefresh }: MovieLogosPanelProps) {
  const [provider, setProvider] = useState("kkphim");
  const [keyword, setKeyword] = useState("");
  const [searching, setSearching] = useState(false);
  const [movies, setMovies] = useState<SearchMovieItem[]>([]);

  const [catalog, setCatalog] = useState<MovieLogoEntry[]>([]);
  const [overrides, setOverrides] = useState<MovieOverride[]>([]);
  const [backfill, setBackfill] = useState<LogoBackfillStatus | null>(null);
  const [maxPages, setMaxPages] = useState(3);
  const [filterText, setFilterText] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [editing, setEditing] = useState<LogoEditorTarget | null>(null);
  const [mediaOpen, setMediaOpen] = useState(false);

  const canEdit = hasAdminPerm(user, "movies", "edit") || hasAdminPerm(user, "studio", "edit");
  const canDelete = hasAdminPerm(user, "movies", "delete") || hasAdminPerm(user, "studio", "delete");
  const canUpload = canEdit || hasAdminPerm(user, "studio", "create");

  const loadData = useCallback(async () => {
    try {
      const [bundle, ovs] = await Promise.all([listAdminMovieLogos(""), getMovieOverrides()]);
      setCatalog(Array.isArray(bundle?.items) ? bundle.items : []);
      setBackfill(bundle?.backfill ?? null);
      setOverrides(Array.isArray(ovs) ? ovs : []);
    } catch (err) {
      onNotify("err", err instanceof Error ? err.message : "Không tải được danh mục logo TMDB.");
    }
  }, [onNotify]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [bundle, ovs] = await Promise.all([listAdminMovieLogos(""), getMovieOverrides()]);
        if (cancelled) return;
        setCatalog(Array.isArray(bundle?.items) ? bundle.items : []);
        setBackfill(bundle?.backfill ?? null);
        setOverrides(Array.isArray(ovs) ? ovs : []);
      } catch (err) {
        if (!cancelled) {
          onNotify("err", err instanceof Error ? err.message : "Không tải được danh mục logo TMDB.");
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [onNotify, round]);

  useEffect(() => {
    let cancelled = false;
    async function loadProviderSample() {
      setSearching(true);
      try {
        const list = await searchAdminMovies(provider, "");
        if (!cancelled) setMovies(list);
      } catch {
        if (!cancelled) setMovies([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }
    void loadProviderSample();
    return () => {
      cancelled = true;
    };
  }, [provider]);

  useEffect(() => {
    if (!backfill?.running) return;
    const timer = window.setInterval(async () => {
      try {
        const st = await getAdminLogoBackfillStatus();
        setBackfill(st);
        if (!st.running) {
          void loadData();
          broadcastLiveConfigSync();
        }
      } catch {
        // Bo qua loi tam thoi khi poll tien do.
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [backfill?.running, loadData]);

  const catalogMap = useMemo(() => {
    const map = new Map<string, MovieLogoEntry>();
    for (const item of catalog) map.set(item.key, item);
    return map;
  }, [catalog]);

  const overrideMap = useMemo(() => {
    const map = new Map<string, MovieOverride>();
    for (const ov of overrides) map.set(ov.key, ov);
    return map;
  }, [overrides]);

  const filteredCatalog = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return catalog;
    return catalog.filter(
      (e) =>
        e.key.toLowerCase().includes(q) ||
        e.tmdbId.toLowerCase().includes(q) ||
        e.logoUrl.toLowerCase().includes(q),
    );
  }, [catalog, filterText]);

  const handleSearch = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (searching) return;
      setSearching(true);
      try {
        const list = await searchAdminMovies(provider, keyword);
        setMovies(list);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tìm được phim.");
      } finally {
        setSearching(false);
      }
    },
    [keyword, onNotify, provider, searching],
  );

  const openEditorFor = useCallback(
    (item: { provider: string; slug: string; title: string; originName?: string | null; year?: number | null }) => {
      const key = `${item.provider}:${item.slug}`;
      const cat = catalogMap.get(key);
      const ov = overrideMap.get(key);
      setEditing({
        provider: item.provider,
        slug: item.slug,
        title: ov?.customTitle || item.title || item.slug,
        originName: item.originName,
        year: item.year,
        tmdbId: ov?.tmdbId || cat?.tmdbId || "",
        mediaType: ov?.tmdbType || cat?.mediaType || "movie",
        logoUrl: ov?.customTitleLogo || cat?.logoUrl || "",
        titleLogoMode: ov?.titleLogoMode ?? "auto",
        playerOverlayMode: ov?.playerOverlayMode ?? "inherit",
      });
    },
    [catalogMap, overrideMap],
  );

  const handleCrawlOne = useCallback(
    async (p: string, s: string, tmdbId?: string, mediaType?: string) => {
      const key = `${p}:${s}`;
      setBusyKey(key);
      try {
        const res = await crawlAdminMovieLogo({
          provider: p,
          slug: s,
          tmdbId: tmdbId || undefined,
          mediaType: mediaType || undefined,
          force: true,
        });
        await loadData();
        broadcastLiveConfigSync();
        if (editing && `${editing.provider}:${editing.slug}` === key) {
          setEditing((prev) =>
            prev
              ? {
                  ...prev,
                  tmdbId: res.tmdbId || prev.tmdbId,
                  mediaType: res.mediaType || prev.mediaType,
                  logoUrl: res.logoUrl || prev.logoUrl,
                  titleLogoMode: "auto",
                }
              : null,
          );
        }
        onNotify(
          res.status === "resolved" ? "ok" : "err",
          res.status === "resolved"
            ? `Đã lấy URL logo TMDB cho ${key}.`
            : `TMDB không có Title Logo PNG cho ${key}.`,
        );
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Cào logo TMDB thất bại.");
      } finally {
        setBusyKey(null);
      }
    },
    [editing, loadData, onNotify],
  );

  const handleSaveEditing = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || !editing) return;
      const key = `${editing.provider}:${editing.slug}`;
      setBusyKey(key);
      try {
        await saveAdminMovieLogo({
          provider: editing.provider,
          slug: editing.slug,
          tmdbId: editing.tmdbId,
          mediaType: editing.mediaType,
          logoUrl: editing.logoUrl,
          sourceType: editing.logoUrl ? "manual" : "none",
          titleLogoMode: editing.titleLogoMode,
          playerOverlayMode: editing.playerOverlayMode,
          clearCatalogEntry: !editing.logoUrl.trim(),
        });
        await loadData();
        broadcastLiveConfigSync();
        onRefresh();
        onNotify("ok", `Đã lưu URL logo tiêu đề cho ${key}.`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được URL logo.");
      } finally {
        setBusyKey(null);
      }
    },
    [canEdit, editing, loadData, onNotify, onRefresh],
  );

  const handleClearToDefault = useCallback(
    async (p: string, s: string) => {
      const key = `${p}:${s}`;
      setBusyKey(key);
      try {
        await deleteAdminMovieLogo(key);
        await loadData();
        broadcastLiveConfigSync();
        onRefresh();
        if (editing && `${editing.provider}:${editing.slug}` === key) {
          setEditing((prev) =>
            prev ? { ...prev, logoUrl: "", titleLogoMode: "auto" } : null,
          );
        }
        onNotify("ok", `Đã xoá logo tuỳ chỉnh của ${key} để đưa về mặc định.`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được logo.");
      } finally {
        setBusyKey(null);
      }
    },
    [editing, loadData, onNotify, onRefresh],
  );

  const handleMediaPick = useCallback((asset: MediaAssetItem) => {
    setEditing((prev) =>
      prev
        ? { ...prev, logoUrl: asset.publicUrl, titleLogoMode: "custom" }
        : null,
    );
  }, []);

  const handleStartBackfill = useCallback(async () => {
    try {
      const st = await startAdminLogoBackfill({ provider, maxPages });
      setBackfill(st);
      onNotify("ok", `Đã khởi chạy tiến trình lấy URL logo TMDB (${maxPages} trang ${provider}).`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không khởi chạy được backfill.");
    }
  }, [maxPages, onNotify, provider]);

  const handleStopBackfill = useCallback(async () => {
    try {
      const st = await stopAdminLogoBackfill();
      setBackfill(st);
      onNotify("ok", "Đã gửi lệnh dừng backfill.");
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không dừng được backfill.");
    }
  }, [onNotify]);

  return (
    <div className="space-y-6 text-xs">
      {/* Khoi Backfill API URL tu TMDB */}
      <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-fg">
              Tự động cào URL Logo Tiêu đề từ TMDB API
            </h2>
            <p className="mt-0.5 text-muted">
              Chỉ lấy và lưu đường dẫn ảnh PNG trong suốt từ TMDB (`/images`), không tải file nhị phân về ổ đĩa.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={maxPages}
              onChange={(e) => setMaxPages(Number(e.target.value) || 3)}
              className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              {[1, 2, 3, 5, 10].map((n) => (
                <option key={n} value={n}>
                  {n} trang mới nhất (~{n * 24} phim)
                </option>
              ))}
            </select>
            {canEdit && !backfill?.running && (
              <button
                type="button"
                onClick={() => void handleStartBackfill()}
                className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110"
              >
                Chạy cào URL Logo
              </button>
            )}
            {canEdit && backfill?.running && (
              <button
                type="button"
                onClick={() => void handleStopBackfill()}
                className="rounded-full border border-red-400/50 bg-red-500/15 px-4 py-2 font-bold text-red-300"
              >
                Dừng backfill
              </button>
            )}
          </div>
        </div>

        {backfill && (backfill.running || backfill.processed > 0) && (
          <div className="rounded-xl border border-border bg-canvas/70 px-3.5 py-2.5 text-[11px] text-fg">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold">
                {backfill.running ? "Đang chạy:" : "Gần nhất:"} {backfill.lastMessage}
              </span>
              <span className="tabular-nums text-muted">
                {backfill.processed}/{backfill.totalQueued} phim · Thành công:{" "}
                <strong className="text-emerald-400">{backfill.resolved}</strong> · Thiếu:{" "}
                <span>{backfill.missing}</span>
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Khung sua nhanh URL Logo cua phim dang chon (giong anh HeroBanner Slide) */}
      {editing && (
        <form
          onSubmit={handleSaveEditing}
          className="space-y-4 rounded-2xl border border-brand/40 bg-surface p-5 shadow-lg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-fg">
                Logo Tiêu đề: {editing.title}
              </h3>
              <p className="font-mono text-[11px] text-muted">
                {editing.provider}:{editing.slug}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="rounded-full bg-chip px-3 py-1 font-semibold text-muted hover:text-fg"
            >
              Đóng
            </button>
          </div>

          <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
            <div className="flex min-h-[110px] items-center justify-center rounded-xl border border-white/10 bg-[#08090d] p-4">
              <TitleLogoDisplay
                src={editing.titleLogoMode === "none" ? null : editing.logoUrl}
                title={editing.title}
                subtitle={editing.originName}
                size="admin"
              />
            </div>

            <div className="space-y-3">
              <label className="block">
                <span className="text-muted">Logo Tiêu đề PNG trong suốt (URL TMDB / API)</span>
                <div className="mt-1 flex flex-wrap gap-1.5">
                  <input
                    disabled={!canEdit}
                    value={editing.logoUrl}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev ? { ...prev, logoUrl: e.target.value, titleLogoMode: "custom" } : null,
                      )
                    }
                    placeholder="https://image.tmdb.org/t/p/w500/...png"
                    className="min-w-[220px] flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                  />
                  {canEdit && (
                    <>
                      <button
                        type="button"
                        onClick={() => setMediaOpen(true)}
                        className="rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50"
                      >
                        Thư viện
                      </button>
                      <button
                        type="button"
                        disabled={busyKey === `${editing.provider}:${editing.slug}`}
                        onClick={() =>
                          void handleCrawlOne(
                            editing.provider,
                            editing.slug,
                            editing.tmdbId,
                            editing.mediaType,
                          )
                        }
                        className="rounded-xl border border-brand/40 bg-brand/15 px-3 py-2 font-semibold text-brand hover:bg-brand/25 disabled:opacity-45"
                      >
                        Cào từ TMDB
                      </button>
                    </>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      disabled={busyKey === `${editing.provider}:${editing.slug}`}
                      onClick={() => void handleClearToDefault(editing.provider, editing.slug)}
                      className="rounded-xl border border-red-400/35 bg-red-500/10 px-3 py-2 font-semibold text-red-300 hover:bg-red-500/20 disabled:opacity-45"
                    >
                      Xoá về mặc định
                    </button>
                  )}
                </div>
              </label>

              <div className="grid gap-3 sm:grid-cols-4">
                <label className="block">
                  <span className="text-muted">TMDB ID</span>
                  <input
                    disabled={!canEdit}
                    value={editing.tmdbId}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, tmdbId: e.target.value } : null))
                    }
                    placeholder="VD: 550"
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
                  />
                </label>

                <label className="block">
                  <span className="text-muted">Loại TMDB</span>
                  <select
                    disabled={!canEdit}
                    value={editing.mediaType}
                    onChange={(e) =>
                      setEditing((prev) => (prev ? { ...prev, mediaType: e.target.value } : null))
                    }
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                  >
                    <option value="movie">Phim lẻ (movie)</option>
                    <option value="tv">Phim bộ / Anime (tv)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-muted">Chế độ Logo</span>
                  <select
                    disabled={!canEdit}
                    value={editing.titleLogoMode}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev
                          ? {
                              ...prev,
                              titleLogoMode: e.target.value as LogoEditorTarget["titleLogoMode"],
                            }
                          : null,
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                  >
                    <option value="auto">Tự động theo TMDB</option>
                    <option value="custom">Dùng URL tuỳ chỉnh</option>
                    <option value="none">Tắt ảnh (Chữ mặc định)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-muted">Overlay Trình phát</span>
                  <select
                    disabled={!canEdit}
                    value={editing.playerOverlayMode}
                    onChange={(e) =>
                      setEditing((prev) =>
                        prev
                          ? {
                              ...prev,
                              playerOverlayMode: e.target.value as LogoEditorTarget["playerOverlayMode"],
                            }
                          : null,
                      )
                    }
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                  >
                    <option value="inherit">Theo cài đặt chung</option>
                    <option value="show">Luôn bật</option>
                    <option value="hide">Ẩn ở phim này</option>
                  </select>
                </label>
              </div>

              {canEdit && (
                <div className="flex justify-end pt-1">
                  <button
                    type="submit"
                    disabled={busyKey === `${editing.provider}:${editing.slug}`}
                    className="rounded-full bg-brand px-5 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                  >
                    {busyKey === `${editing.provider}:${editing.slug}`
                      ? "Đang lưu…"
                      : "Lưu Logo Tiêu đề"}
                  </button>
                </div>
              )}
            </div>
          </div>
        </form>
      )}

      {/* Tim kiem phim tu nguon de gan / cao logo */}
      <section className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">Chọn phim để gán hoặc đổi URL Logo</h3>
          <form onSubmit={handleSearch} className="flex flex-wrap gap-2">
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              className="rounded-xl border border-border bg-canvas px-3 py-1.5 text-fg"
            >
              {PROVIDER_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
            <div className="relative">
              <SearchIcon
                width={14}
                height={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="Tìm tên phim…"
                className="rounded-xl border border-border bg-canvas py-1.5 pl-8 pr-3 text-fg"
              />
            </div>
            <button
              type="submit"
              disabled={searching}
              className="rounded-xl border border-border bg-chip px-3.5 py-1.5 font-semibold text-fg hover:border-brand/50"
            >
              {searching ? "Đang tìm…" : "Tìm"}
            </button>
          </form>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {movies.slice(0, 12).map((m) => {
            const key = `${m.provider}:${m.slug}`;
            const cat = catalogMap.get(key);
            const ov = overrideMap.get(key);
            const url = ov?.titleLogoMode === "none" ? null : ov?.customTitleLogo || cat?.logoUrl;
            const busy = busyKey === key;
            return (
              <div
                key={key}
                className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-canvas/65 p-3"
              >
                <div className="flex min-h-[56px] items-center justify-between gap-2 rounded-lg bg-[#08090d] px-3 py-2">
                  <TitleLogoDisplay
                    src={url}
                    title={ov?.customTitle || m.name}
                    size="admin"
                  />
                  {ov?.titleLogoMode === "none" ? (
                    <span className="shrink-0 rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      Chữ
                    </span>
                  ) : url ? (
                    <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      URL
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-fg">{m.name}</p>
                    <p className="truncate text-[10px] text-muted">
                      {key} · {m.year ?? "N/A"}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {canEdit && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCrawlOne(m.provider, m.slug)}
                        className="rounded-full border border-border bg-chip px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
                      >
                        {busy ? "…" : "TMDB"}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        openEditorFor({
                          provider: m.provider,
                          slug: m.slug,
                          title: m.name,
                          originName: m.originName,
                          year: m.year,
                        })
                      }
                      className="rounded-full bg-brand/20 px-2.5 py-1 text-[11px] font-bold text-brand hover:bg-brand hover:text-brand-fg"
                    >
                      Sửa
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Danh sach URL Logo da luu */}
      <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">
            Kho URL Logo đã lưu ({catalog.length})
          </h3>
          <input
            value={filterText}
            onChange={(e) => setFilterText(e.target.value)}
            placeholder="Lọc theo slug hoặc TMDB ID…"
            className="w-60 rounded-xl border border-border bg-canvas px-3 py-1.5 text-fg"
          />
        </div>

        {filteredCatalog.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
            Chưa có URL logo nào khớp. Hãy bấm &ldquo;Chạy cào URL Logo&rdquo; hoặc chọn TMDB cho từng phim.
          </p>
        ) : (
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {filteredCatalog.slice(0, 60).map((entry) => (
              <div
                key={entry.key}
                className="flex flex-col justify-between gap-2 rounded-xl border border-border bg-canvas/70 p-3"
              >
                <div className="flex h-14 items-center justify-center rounded-lg bg-[#08090d] px-3 py-1.5">
                  <TitleLogoDisplay
                    src={entry.logoUrl}
                    title={entry.slug}
                    size="admin"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-mono font-semibold text-fg">{entry.key}</p>
                    <p className="truncate text-[10px] text-muted">
                      {entry.sourceType} · {entry.mediaType || "movie"}{" "}
                      {entry.tmdbId ? `#${entry.tmdbId}` : ""} · {entry.status}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        openEditorFor({
                          provider: entry.provider,
                          slug: entry.slug,
                          title: entry.slug,
                        })
                      }
                      className="rounded-full bg-chip px-2.5 py-1 text-[11px] font-semibold text-fg hover:bg-chip-hover"
                    >
                      Sửa
                    </button>
                    {canDelete && (
                      <button
                        type="button"
                        aria-label={`Xoá logo ${entry.key}`}
                        onClick={() => void handleClearToDefault(entry.provider, entry.slug)}
                        className="grid size-7 place-items-center rounded-full text-muted hover:bg-red-500/15 hover:text-red-300"
                      >
                        <TrashIcon width={13} height={13} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {editing && (
        <MediaLibraryModal
          open={mediaOpen}
          acceptKind="image"
          slotRole="logo"
          movieHint={{
            title: editing.title,
            originName: editing.originName ?? undefined,
            year: editing.year,
            tmdbId: editing.tmdbId || undefined,
            tmdbType: editing.mediaType || undefined,
          }}
          title={`Chọn Title Logo PNG cho ${editing.title}`}
          canUpload={canUpload}
          canDelete={canDelete}
          onClose={() => setMediaOpen(false)}
          onSelect={handleMediaPick}
          onNotify={onNotify}
        />
      )}
    </div>
  );
}
