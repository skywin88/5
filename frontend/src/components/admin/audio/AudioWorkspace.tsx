"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { HeadphonesIcon } from "@/components/audio/AudioIcons";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";
import {
  DEFAULT_AUDIO_CATEGORIES,
  type AudioAdminOverview,
  type AudioCategory,
  type AudioChannel,
  type AudioDiscoverItem,
} from "@/lib/audio-types";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { RefreshIcon } from "../shared/AdminIcons";
import {
  deleteAudioCategory,
  deleteAudioChannel,
  discoverAudioSources,
  forceRefreshAudioRss,
  getAudioAdminOverview,
  importAudioDiscoverItem,
  patchAudioChannel,
  saveAudioCategory,
  saveAudioChannel,
  saveAudioMasterConfig,
  syncAudioCatalog,
} from "./audio-admin-api";

interface AudioWorkspaceProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function AudioWorkspace({
  user,
  round,
  onNotify,
  onRefresh,
}: AudioWorkspaceProps) {
  const [overview, setOverview] = useState<AudioAdminOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Form danh muc
  const [editingCatId, setEditingCatId] = useState<string | null>(null);
  const [catName, setCatName] = useState("");
  const [catSlug, setCatSlug] = useState("");
  const [catOrder, setCatOrder] = useState(1);

  // Form kenh Audio
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [chTitle, setChTitle] = useState("");
  const [chAuthor, setChAuthor] = useState("");
  const [chCategoryId, setChCategoryId] = useState("");
  const [chSourceType, setChSourceType] = useState<"rss" | "apple" | "archive" | "direct">("rss");
  const [chRssUrl, setChRssUrl] = useState("");
  const [chCoverUrl, setChCoverUrl] = useState("");
  const [chDescription, setChDescription] = useState("");
  const [chFeatured, setChFeatured] = useState(false);

  // Discover tu Apple Podcasts VN / Internet Archive
  const [discoverSource, setDiscoverSource] = useState<"apple" | "archive">("apple");
  const [discoverQuery, setDiscoverQuery] = useState("");
  const [discoverCategoryId, setDiscoverCategoryId] = useState("");
  const [discoverResults, setDiscoverResults] = useState<AudioDiscoverItem[]>([]);
  const [discovering, setDiscovering] = useState(false);

  const canEdit = hasAdminPerm(user, "movies", "edit") || hasAdminPerm(user, "system", "edit");
  const canCreate =
    hasAdminPerm(user, "movies", "create") ||
    hasAdminPerm(user, "system", "create") ||
    canEdit;
  const canDelete = hasAdminPerm(user, "movies", "delete") || hasAdminPerm(user, "system", "delete");

  const loadData = useCallback(async () => {
    try {
      const data = await getAudioAdminOverview();
      setOverview(data);
      setError(null);
    } catch (err) {
      setError(err instanceof AdminApiError ? err.message : "Không tải được dữ liệu Audio.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const data = await getAudioAdminOverview();
        if (!cancelled) {
          setOverview(data);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof AdminApiError ? err.message : "Không tải được dữ liệu Audio.");
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const categories = useMemo(
    () =>
      overview?.categories && overview.categories.length > 0
        ? overview.categories
        : DEFAULT_AUDIO_CATEGORIES,
    [overview?.categories],
  );

  const effectiveCategoryId = chCategoryId || categories[0]?.id || "";
  const effectiveDiscoverCatId = discoverCategoryId || categories[0]?.id || "";

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const handleToggleMaster = useCallback(async () => {
    if (!overview || !canEdit || busyAction) return;
    setBusyAction("toggle");
    try {
      const res = await saveAudioMasterConfig(!overview.enabled);
      setOverview((prev) => (prev ? { ...prev, enabled: res.enabled } : prev));
      broadcastLiveConfigSync();
      onNotify("ok", res.enabled ? "Đã bật chuyên mục Audio & Sách nói." : "Đã tắt chuyên mục Audio.");
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được trạng thái Audio.");
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canEdit, onNotify, overview]);

  const handleForceRefreshRss = useCallback(async () => {
    if (!canEdit || busyAction) return;
    setBusyAction("refresh");
    try {
      const updated = await forceRefreshAudioRss();
      setOverview(updated);
      broadcastLiveConfigSync();
      onRefresh();
      onNotify("ok", "Đã đồng bộ làm mới toàn bộ RSS Audio!");
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Làm mới RSS thất bại.");
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canEdit, onNotify, onRefresh]);

  const handleSyncCatalog = useCallback(async () => {
    if (!canEdit || busyAction) return;
    setBusyAction("sync");
    try {
      const result = await syncAudioCatalog();
      await loadData();
      broadcastLiveConfigSync();
      onRefresh();
      const countText =
        typeof result.totalUniqueEpisodes === "number"
          ? `${result.totalUniqueEpisodes.toLocaleString("vi-VN")} đầu mục`
          : "kho Audio";
      const coverText =
        typeof result.updatedCovers === "number" && result.updatedCovers > 0
          ? ` (cập nhật ${result.updatedCovers} ảnh bìa)`
          : "";
      onNotify("ok", result.message || `Đã đồng bộ ${countText}${coverText}!`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Đồng bộ & cào ảnh Audio thất bại.");
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canEdit, loadData, onNotify, onRefresh]);

  const resetCategoryForm = useCallback(() => {
    setEditingCatId(null);
    setCatName("");
    setCatSlug("");
    setCatOrder(categories.length + 1);
  }, [categories.length]);

  const handleSaveCategory = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || busyAction || !catName.trim()) return;
      setBusyAction("save-cat");
      try {
        await saveAudioCategory({
          ...(editingCatId ? { id: editingCatId } : {}),
          name: catName.trim(),
          slug: catSlug.trim() || undefined,
          order: catOrder,
          enabled: true,
        });
        await loadData();
        broadcastLiveConfigSync();
        resetCategoryForm();
        onNotify("ok", "Đã lưu danh mục Audio.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được danh mục.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canCreate, catName, catOrder, catSlug, editingCatId, loadData, onNotify, resetCategoryForm],
  );

  const handleDeleteCategory = useCallback(
    async (cat: AudioCategory) => {
      if (!canDelete || busyAction) return;
      setBusyAction(`del-cat:${cat.id}`);
      try {
        await deleteAudioCategory(cat.id);
        await loadData();
        broadcastLiveConfigSync();
        onNotify("ok", `Đã xoá danh mục "${cat.name}".`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được danh mục.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canDelete, loadData, onNotify],
  );

  const resetChannelForm = useCallback(() => {
    setEditingChannelId(null);
    setChTitle("");
    setChAuthor("");
    setChCategoryId(categories[0]?.id || "");
    setChSourceType("rss");
    setChRssUrl("");
    setChCoverUrl("");
    setChDescription("");
    setChFeatured(false);
  }, [categories]);

  const startEditChannel = useCallback((ch: AudioChannel) => {
    setEditingChannelId(ch.id);
    setChTitle(ch.title);
    setChAuthor(ch.author ?? "");
    setChCategoryId(ch.categoryId);
    setChSourceType((ch.sourceType as "rss" | "apple" | "archive" | "direct") || "rss");
    setChRssUrl(ch.rssUrl ?? "");
    setChCoverUrl(ch.coverUrl ?? "");
    setChDescription(ch.description ?? "");
    setChFeatured(Boolean(ch.featured));
  }, []);

  const handleSaveChannel = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || busyAction || !chTitle.trim() || !effectiveCategoryId) return;
      setBusyAction("save-ch");
      try {
        await saveAudioChannel({
          ...(editingChannelId ? { id: editingChannelId } : {}),
          title: chTitle.trim(),
          author: chAuthor.trim(),
          categoryId: effectiveCategoryId,
          sourceType: chSourceType,
          rssUrl: chRssUrl.trim(),
          coverUrl: chCoverUrl.trim(),
          description: chDescription.trim(),
          featured: chFeatured,
        });
        await loadData();
        broadcastLiveConfigSync();
        resetChannelForm();
        onNotify("ok", editingChannelId ? "Đã cập nhật kênh Audio." : "Đã thêm kênh Audio mới.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được kênh Audio.");
      } finally {
        setBusyAction(null);
      }
    },
    [
      busyAction,
      canCreate,
      chAuthor,
      chCoverUrl,
      chDescription,
      chFeatured,
      chRssUrl,
      chSourceType,
      chTitle,
      editingChannelId,
      effectiveCategoryId,
      loadData,
      onNotify,
      resetChannelForm,
    ],
  );

  const handleToggleChannelHidden = useCallback(
    async (ch: AudioChannel) => {
      if (!canEdit || busyAction) return;
      setBusyAction(`hide:${ch.id}`);
      try {
        await patchAudioChannel(ch.id, { hidden: !ch.hidden });
        await loadData();
        broadcastLiveConfigSync();
        onNotify("ok", ch.hidden ? `Đã hiện kênh "${ch.title}".` : `Đã ẩn kênh "${ch.title}".`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái kênh.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, loadData, onNotify],
  );

  const handleToggleChannelFeatured = useCallback(
    async (ch: AudioChannel) => {
      if (!canEdit || busyAction) return;
      setBusyAction(`featured:${ch.id}`);
      try {
        await patchAudioChannel(ch.id, { featured: !ch.featured });
        await loadData();
        broadcastLiveConfigSync();
        onNotify(
          "ok",
          !ch.featured
            ? `Đã ghim nổi bật kênh "${ch.title}".`
            : `Đã bỏ ghim nổi bật kênh "${ch.title}".`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được trạng thái nổi bật.",
        );
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, loadData, onNotify],
  );

  const handleDeleteChannel = useCallback(
    async (ch: AudioChannel) => {
      if (!canDelete || busyAction) return;
      setBusyAction(`del-ch:${ch.id}`);
      try {
        await deleteAudioChannel(ch.id);
        await loadData();
        broadcastLiveConfigSync();
        onNotify("ok", `Đã xoá kênh "${ch.title}".`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được kênh Audio.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canDelete, loadData, onNotify],
  );

  const handleDiscover = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (discovering || !discoverQuery.trim()) return;
      setDiscovering(true);
      try {
        const items = await discoverAudioSources(discoverSource, discoverQuery);
        setDiscoverResults(items);
        if (items.length === 0) {
          onNotify("err", "Không tìm thấy kết quả phù hợp từ nguồn này.");
        }
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Tìm kiếm nguồn Audio thất bại.");
      } finally {
        setDiscovering(false);
      }
    },
    [discoverQuery, discoverSource, discovering, onNotify],
  );

  const handleImportItem = useCallback(
    async (item: AudioDiscoverItem) => {
      if (!canCreate || busyAction || !effectiveDiscoverCatId) return;
      setBusyAction(`import:${item.externalId}`);
      try {
        await importAudioDiscoverItem(item, effectiveDiscoverCatId);
        await loadData();
        broadcastLiveConfigSync();
        onNotify("ok", `Đã nhập "${item.title}" vào Audio Hub.`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không nhập được kênh Audio.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canCreate, effectiveDiscoverCatId, loadData, onNotify],
  );

  if (error && !overview) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-5 text-xs text-red-300">
        {error}
      </div>
    );
  }

  if (!overview) {
    return <div className="skeleton h-80 rounded-2xl" />;
  }

  const totalUnique = overview.totalUniqueEpisodes;
  const formattedTotalBadge =
    typeof totalUnique === "number" && totalUnique > 0
      ? totalUnique >= 20_000
        ? "20.000+ tập"
        : `${totalUnique.toLocaleString("vi-VN")} tập`
      : null;

  return (
    <div className="space-y-6 text-xs">
      {/* Thanh trang thai & Cong tac tong */}
      <section className="flex flex-col gap-4 rounded-2xl border border-border bg-surface/85 p-4 sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
            <HeadphonesIcon width={22} height={22} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold text-fg">Quản lý Audio &amp; Sách Nói (/audio)</h2>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${
                  overview.enabled
                    ? "bg-emerald-500/20 text-emerald-300"
                    : "bg-chip text-muted"
                }`}
              >
                {overview.enabled ? "Đang bật" : "Đang tắt"}
              </span>
              {formattedTotalBadge && (
                <span className="rounded-full border border-brand/35 bg-brand/15 px-2.5 py-0.5 text-[10px] font-extrabold text-brand">
                  {formattedTotalBadge}
                </span>
              )}
            </div>
            <p className="mt-0.5 text-muted">
              {overview.channels.length} kênh · {categories.length} danh mục
              {typeof totalUnique === "number"
                ? ` · ${totalUnique.toLocaleString("vi-VN")} đầu mục duy nhất`
                : ""}
              {overview.lastSyncedAt ? ` · Đồng bộ gần nhất: ${overview.lastSyncedAt}` : ""}
              {!overview.lastSyncedAt && overview.lastRefreshedAt
                ? ` · Làm mới RSS: ${overview.lastRefreshedAt}`
                : ""}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleSyncCatalog()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-brand/45 bg-brand/15 px-4 font-bold text-brand transition hover:bg-brand hover:text-brand-fg disabled:opacity-45"
              >
                <RefreshIcon width={14} height={14} />
                <span>
                  {busyAction === "sync"
                    ? "Đang đồng bộ & cào ảnh…"
                    : "Đồng bộ & cào ảnh (20.000+ tập)"}
                </span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleForceRefreshRss()}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-canvas px-4 font-semibold text-fg transition hover:border-brand/50 disabled:opacity-45"
              >
                <RefreshIcon width={14} height={14} />
                <span>{busyAction === "refresh" ? "Đang đồng bộ…" : "Làm mới RSS ngay"}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(busyAction)}
                onClick={() => void handleToggleMaster()}
                className={`h-9 rounded-full px-4 font-bold transition disabled:opacity-45 ${
                  overview.enabled
                    ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
                    : "bg-brand text-brand-fg hover:brightness-110"
                }`}
              >
                {overview.enabled ? "Tắt khu vực Audio" : "Bật khu vực Audio"}
              </button>
            </>
          )}
        </div>
      </section>

      {busyAction === "sync" && (
        <div
          role="status"
          className="rounded-2xl border border-brand/40 bg-brand/10 px-4 py-3 text-xs text-fg"
        >
          <p className="font-bold text-brand">
            Đang đồng bộ danh mục và cào ảnh bìa từ các nguồn RSS / Internet Archive (&gt;20.000 tập)…
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Quá trình này có thể mất 1–3 phút để cập nhật đầy đủ chỉ mục. Vui lòng giữ nguyên trang cho đến khi hoàn tất.
          </p>
        </div>
      )}

      {/* Kham pha & Nhap nhanh tu Apple Podcasts VN / Internet Archive */}
      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div>
          <h3 className="text-sm font-bold text-fg">
            Khám phá &amp; Nhập nhanh (Apple Podcasts VN / Internet Archive)
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">
            Tìm kiếm podcast, sách nói miễn phí và nhập 1 chạm vào danh mục Audio của trang.
          </p>
        </div>

        <form
          onSubmit={handleDiscover}
          className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[180px_1fr_220px_auto]"
        >
          <select
            value={discoverSource}
            onChange={(e) => setDiscoverSource(e.target.value as "apple" | "archive")}
            className="h-10 rounded-xl border border-border bg-canvas px-3 text-fg"
          >
            <option value="apple">Apple Podcasts VN</option>
            <option value="archive">Internet Archive</option>
          </select>

          <div className="relative">
            <SearchIcon
              width={14}
              height={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={discoverQuery}
              onChange={(e) => setDiscoverQuery(e.target.value)}
              placeholder="Ví dụ: Đắc nhân tâm, Sách nói kinh doanh, Truyện đêm khuya…"
              className="h-10 w-full rounded-xl border border-border bg-canvas pl-8 pr-3 text-fg"
            />
          </div>

          <select
            value={effectiveDiscoverCatId}
            onChange={(e) => setDiscoverCategoryId(e.target.value)}
            aria-label="Danh mục nhận kênh nhập"
            className="h-10 rounded-xl border border-border bg-canvas px-3 text-fg"
          >
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                Vào: {c.name}
              </option>
            ))}
          </select>

          <button
            type="submit"
            disabled={discovering}
            className="h-10 rounded-xl bg-brand px-4 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
          >
            {discovering ? "Đang tìm…" : "Tìm nguồn"}
          </button>
        </form>

        {discoverResults.length > 0 && (
          <div className="grid max-h-72 gap-2.5 overflow-y-auto rounded-xl border border-border bg-canvas/60 p-3 sm:grid-cols-2">
            {discoverResults.map((item) => (
              <div
                key={`${item.source}:${item.externalId}`}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface p-2.5"
              >
                <div className="size-12 shrink-0 overflow-hidden rounded-lg border border-border bg-canvas">
                  {item.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.coverUrl} alt={item.title} className="size-full object-cover" />
                  ) : (
                    <div className="grid size-full place-items-center text-brand">
                      <HeadphonesIcon width={18} height={18} />
                    </div>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-bold text-fg">{item.title}</p>
                  <p className="truncate text-[11px] text-muted">
                    {item.author || item.source}
                    {typeof item.episodeCount === "number" ? ` · ${item.episodeCount} tập` : ""}
                  </p>
                </div>
                {canCreate && (
                  <button
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleImportItem(item)}
                    className="shrink-0 rounded-full bg-brand/20 px-3 py-1.5 text-[11px] font-bold text-brand transition hover:bg-brand hover:text-brand-fg disabled:opacity-45"
                  >
                    {busyAction === `import:${item.externalId}` ? "Đang nhập…" : "+ Nhập"}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {busyAction === "sync" && (
        <div
          role="status"
          className="rounded-2xl border border-brand/40 bg-brand/10 px-4 py-3 text-xs text-fg"
        >
          <p className="font-bold text-brand">
            Đang đồng bộ danh mục và cào ảnh bìa từ các nguồn RSS / Internet Archive (&gt;20.000 tập)…
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Quá trình này có thể mất 1–3 phút để cập nhật đầy đủ chỉ mục. Vui lòng giữ nguyên trang cho đến khi hoàn tất.
          </p>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[340px_1fr]">
        {/* Quan ly Danh muc Audio */}
        <section className="min-w-0 space-y-4 rounded-2xl border border-border bg-surface/80 p-4 sm:p-5">
          <h3 className="text-sm font-bold text-fg">Danh mục Audio ({categories.length})</h3>

          {canCreate && (
            <form onSubmit={handleSaveCategory} className="space-y-2.5 rounded-xl border border-border bg-canvas/55 p-3">
              <input
                required
                value={catName}
                onChange={(e) => setCatName(e.target.value)}
                placeholder="Tên danh mục (VD: Sách nói Kinh doanh)"
                className="w-full rounded-xl border border-border bg-surface px-3 py-2 text-fg"
              />
              <div className="grid grid-cols-[1fr_80px] gap-2">
                <input
                  value={catSlug}
                  onChange={(e) => setCatSlug(e.target.value)}
                  placeholder="Slug (tự sinh nếu trống)"
                  className="rounded-xl border border-border bg-surface px-3 py-2 font-mono text-fg"
                />
                <input
                  type="number"
                  min={1}
                  value={catOrder}
                  onChange={(e) => setCatOrder(Number(e.target.value) || 1)}
                  className="rounded-xl border border-border bg-surface px-2.5 py-2 text-center font-mono text-fg"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="flex-1 rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                >
                  {editingCatId ? "Cập nhật danh mục" : "+ Thêm danh mục"}
                </button>
                {editingCatId && (
                  <button
                    type="button"
                    onClick={resetCategoryForm}
                    className="rounded-full border border-border bg-chip px-3 py-2 font-semibold text-fg"
                  >
                    Huỷ
                  </button>
                )}
              </div>
            </form>
          )}

          <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-canvas/55">
            {categories.map((cat) => (
              <div key={cat.id} className="flex items-center justify-between gap-2 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setEditingCatId(cat.id);
                    setCatName(cat.name);
                    setCatSlug(cat.slug);
                    setCatOrder(cat.order ?? 1);
                  }}
                  className="min-w-0 flex-1 text-left"
                >
                  <p className="truncate font-semibold text-fg hover:text-brand">{cat.name}</p>
                  <p className="truncate font-mono text-[10px] text-muted">
                    #{cat.order ?? 0} · {cat.slug}
                  </p>
                </button>
                {canDelete && (
                  <button
                    type="button"
                    aria-label={`Xoá danh mục ${cat.name}`}
                    disabled={Boolean(busyAction)}
                    onClick={() => void handleDeleteCategory(cat)}
                    className="rounded-full p-1.5 text-muted hover:text-red-400"
                  >
                    <TrashIcon width={14} height={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </section>

      {busyAction === "sync" && (
        <div
          role="status"
          className="rounded-2xl border border-brand/40 bg-brand/10 px-4 py-3 text-xs text-fg"
        >
          <p className="font-bold text-brand">
            Đang đồng bộ danh mục và cào ảnh bìa từ các nguồn RSS / Internet Archive (&gt;20.000 tập)…
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Quá trình này có thể mất 1–3 phút để cập nhật đầy đủ chỉ mục. Vui lòng giữ nguyên trang cho đến khi hoàn tất.
          </p>
        </div>
      )}

        {/* Them/Sua kenh + Bang kenh dang quan ly */}
        <div className="min-w-0 space-y-5">
          {canCreate && (
            <form
              onSubmit={handleSaveChannel}
              className="grid gap-3 rounded-2xl border border-border bg-surface/80 p-5 sm:grid-cols-2"
            >
              <div className="flex items-center justify-between sm:col-span-2">
                <h3 className="text-sm font-bold text-fg">
                  {editingChannelId ? "Chỉnh sửa kênh Audio" : "Thêm kênh / RSS Audio mới"}
                </h3>
                {editingChannelId && (
                  <button
                    type="button"
                    onClick={resetChannelForm}
                    className="rounded-full border border-border bg-chip px-3 py-1 font-semibold text-fg"
                  >
                    + Tạo kênh mới
                  </button>
                )}
              </div>

              <label className="block">
                <span className="text-muted">Tên kênh / Sách nói *</span>
                <input
                  required
                  value={chTitle}
                  onChange={(e) => setChTitle(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                />
              </label>

              <label className="block">
                <span className="text-muted">Tác giả / Giọng đọc</span>
                <input
                  value={chAuthor}
                  onChange={(e) => setChAuthor(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                />
              </label>

              <label className="block">
                <span className="text-muted">Danh mục *</span>
                <select
                  value={effectiveCategoryId}
                  onChange={(e) => setChCategoryId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-muted">Loại nguồn</span>
                <select
                  value={chSourceType}
                  onChange={(e) =>
                    setChSourceType(e.target.value as "rss" | "apple" | "archive" | "direct")
                  }
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                >
                  <option value="rss">Podcast RSS Feed</option>
                  <option value="apple">Apple Podcasts</option>
                  <option value="archive">Internet Archive</option>
                  <option value="direct">MP3 Trực tiếp</option>
                </select>
              </label>

              <label className="block sm:col-span-2">
                <span className="text-muted">RSS Feed URL / Audio URL</span>
                <input
                  value={chRssUrl}
                  onChange={(e) => setChRssUrl(e.target.value)}
                  placeholder="https://.../feed.xml hoặc https://.../audio.mp3"
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-muted">Ảnh bìa URL</span>
                <input
                  value={chCoverUrl}
                  onChange={(e) => setChCoverUrl(e.target.value)}
                  placeholder="https://..."
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                />
              </label>

              <label className="block sm:col-span-2">
                <span className="text-muted">Mô tả ngắn</span>
                <textarea
                  rows={2}
                  value={chDescription}
                  onChange={(e) => setChDescription(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                />
              </label>

              <label className="flex items-center gap-2 font-semibold text-fg sm:col-span-2">
                <input
                  type="checkbox"
                  checked={chFeatured}
                  onChange={(e) => setChFeatured(e.target.checked)}
                />
                Ghim nổi bật trên trang Audio
              </label>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={Boolean(busyAction)}
                  className="rounded-full bg-brand px-5 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
                >
                  {busyAction === "save-ch"
                    ? "Đang lưu…"
                    : editingChannelId
                      ? "Lưu thay đổi kênh"
                      : "+ Thêm kênh Audio"}
                </button>
              </div>
            </form>
          )}

          {/* Bang danh sach kenh */}
          <section className="overflow-hidden rounded-2xl border border-border bg-surface/80">
            <div className="border-b border-border px-5 py-3.5">
              <h3 className="text-sm font-bold text-fg">
                Danh sách kênh Audio ({overview.channels.length})
              </h3>
            </div>

            {overview.channels.length === 0 ? (
              <p className="p-6 text-center text-muted">
                Chưa có kênh Audio nào. Hãy thêm thủ công hoặc tìm nhập từ Apple Podcasts / Internet Archive ở trên.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[600px] text-left">
                  <thead className="border-b border-border bg-canvas/55 text-[11px] uppercase tracking-wider text-muted">
                    <tr>
                      <th className="px-4 py-2.5">Kênh / Sách nói</th>
                      <th className="px-4 py-2.5">Danh mục</th>
                      <th className="px-4 py-2.5">Nguồn</th>
                      <th className="px-4 py-2.5">Tập</th>
                      <th className="px-4 py-2.5 text-right">Thao tác</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {overview.channels.map((ch) => (
                      <tr key={ch.id} className={ch.hidden ? "opacity-55" : ""}>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2.5">
                            <div className="size-10 shrink-0 overflow-hidden rounded-lg border border-border bg-canvas">
                              {ch.coverUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={ch.coverUrl} alt={ch.title} className="size-full object-cover" />
                              ) : (
                                <div className="grid size-full place-items-center text-brand">
                                  <HeadphonesIcon width={16} height={16} />
                                </div>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="truncate font-bold text-fg">{ch.title}</p>
                                {ch.featured && (
                                  <span className="rounded-full border border-brand/40 bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand">
                                    Nổi bật
                                  </span>
                                )}
                              </div>
                              <p className="truncate text-[11px] text-muted">{ch.author || "—"}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted">
                          {ch.categoryName || categoryNameMap.get(ch.categoryId) || ch.categoryId}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] uppercase text-muted">
                          {ch.sourceType || "rss"}
                        </td>
                        <td className="px-4 py-3 font-mono text-fg">
                          {ch.episodeCount ?? ch.episodes?.length ?? 0}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            {canEdit && (
                              <>
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => void handleToggleChannelFeatured(ch)}
                                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                                    ch.featured
                                      ? "border-brand/50 bg-brand/20 text-brand hover:bg-brand/30"
                                      : "border-border bg-canvas text-muted hover:border-brand/50 hover:text-fg"
                                  }`}
                                >
                                  {ch.featured ? "Bỏ nổi bật" : "Nổi bật"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => startEditChannel(ch)}
                                  className="rounded-full border border-border bg-chip px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50"
                                >
                                  Sửa
                                </button>
                                <button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => void handleToggleChannelHidden(ch)}
                                  className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50"
                                >
                                  {ch.hidden ? "Hiện" : "Ẩn"}
                                </button>
                              </>
                            )}
                            {canDelete && (
                              <button
                                type="button"
                                aria-label={`Xoá kênh ${ch.title}`}
                                disabled={Boolean(busyAction)}
                                onClick={() => void handleDeleteChannel(ch)}
                                className="rounded-full p-1.5 text-muted hover:text-red-400"
                              >
                                <TrashIcon width={14} height={14} />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

      {busyAction === "sync" && (
        <div
          role="status"
          className="rounded-2xl border border-brand/40 bg-brand/10 px-4 py-3 text-xs text-fg"
        >
          <p className="font-bold text-brand">
            Đang đồng bộ danh mục và cào ảnh bìa từ các nguồn RSS / Internet Archive (&gt;20.000 tập)…
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            Quá trình này có thể mất 1–3 phút để cập nhật đầy đủ chỉ mục. Vui lòng giữ nguyên trang cho đến khi hoàn tất.
          </p>
        </div>
      )}
        </div>
      </div>
    </div>
  );
}
