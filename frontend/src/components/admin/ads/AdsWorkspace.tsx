"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";

import {
  AdminApiError,
  deleteAdItem,
  getAdsBundle,
  saveAdItem,
  saveAdsConfig,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdItem,
  type AdsConfig,
  type AdsSubTab,
  type AdminAuthUser,
  type MediaAssetItem,
} from "../shared/admin-types";
import { MediaLibraryModal } from "../studio/MediaLibraryModal";
import { useConfirmAction } from "../shared/useConfirmAction";
import { AdEditorDrawer } from "./AdEditorDrawer";
import {
  adItemToInput,
  type AdPlacementPresetKey,
  getPlacementPresetMeta,
  isRoPhimPlacement,
  midrollSummary,
  PLACEMENT_LABEL_MAP,
  PLACEMENT_OPTIONS,
  scheduleStatusOf,
  shortFeedCadenceLabel,
} from "./ad-constants";

const MASTER_SWITCHES: Array<[keyof Omit<AdsConfig, "popunderCooldownSec">, string]> = [
  ["masterEnabled", "Bật quảng cáo toàn trang"],
  ["hideForVip", "Ẩn quảng cáo cho VIP"],
  ["prerollEnabled", "Bật Pre-roll / Mid-roll Video"],
  ["popunderEnabled", "Bật Popunder click"],
];

export function AdsWorkspace({
  user,
  round,
  onNotify,
  onRefresh,
}: {
  user: AdminAuthUser;
  round: number;
  requestedSubTab?: AdsSubTab;
  onSubTabChange?: (subTab: AdsSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}) {
  const canViewAds = hasAdminPerm(user, "ads", "view");
  const [config, setConfig] = useState<AdsConfig>({
    masterEnabled: true,
    hideForVip: true,
    prerollEnabled: true,
    popunderEnabled: false,
    popunderCooldownSec: 90,
  });
  const [items, setItems] = useState<AdItem[]>([]);
  const [placementFilter, setPlacementFilter] = useState<"all" | "rophim" | AdPlacementPresetKey>("all");
  const [query, setQuery] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [focusPreview, setFocusPreview] = useState(false);
  const [editingAd, setEditingAd] = useState<AdItem | null>(null);
  const [mediaModalOpen, setMediaModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmDelete = useConfirmAction<string>();

  const canCreate = hasAdminPerm(user, "ads", "create");
  const canEdit = hasAdminPerm(user, "ads", "edit");
  const canDelete = hasAdminPerm(user, "ads", "delete");

  useEffect(() => {
    if (!canViewAds) return;
    let cancelled = false;
    async function load() {
      try {
        const bundle = await getAdsBundle();
        if (cancelled) return;
        setConfig(bundle.config);
        setItems(bundle.items);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được danh sách quảng cáo.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [canViewAds, round]);

  const saveConfigPatch = useCallback(
    async (nextConfig: AdsConfig) => {
      if (!canEdit) return;
      try {
        const saved = await saveAdsConfig(nextConfig);
        setConfig(saved);
        broadcastLiveConfigSync();
        onNotify("ok", "Đã cập nhật cấu hình quảng cáo tổng.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Lỗi lưu cấu hình quảng cáo.");
      }
    },
    [canEdit, onNotify],
  );

  const toggleActive = useCallback(
    async (ad: AdItem) => {
      if (!canEdit) return;
      try {
        const payload = adItemToInput(ad);
        await saveAdItem({ ...payload, isActive: !ad.isActive });
        broadcastLiveConfigSync();
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái.");
      }
    },
    [canEdit, onNotify, onRefresh],
  );

  const handleDelete = useCallback(
    (ad: AdItem) => {
      if (!canDelete) return;
      confirmDelete.armOrConfirm(ad.id, async () => {
        try {
          await deleteAdItem(ad.id);
          broadcastLiveConfigSync();
          onNotify("ok", `Đã xoá chiến dịch "${ad.title}".`);
          onRefresh();
        } catch (err) {
          onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được quảng cáo.");
        }
      });
    },
    [canDelete, confirmDelete, onNotify, onRefresh],
  );

  const placementCounts = useMemo(() => {
    const map = new Map<string, number>();
    items.forEach((a) => map.set(a.placement, (map.get(a.placement) ?? 0) + 1));
    return map;
  }, [items]);

  const weightTotalsByPlacement = useMemo(() => {
    const map = new Map<string, number>();
    items.forEach((a) => {
      if (a.isActive) {
        map.set(a.placement, (map.get(a.placement) ?? 0) + (a.weight ?? 50));
      }
    });
    return map;
  }, [items]);

  const rophimCount = useMemo(
    () => items.filter((ad) => isRoPhimPlacement(ad.placement)).length,
    [items],
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((ad) => {
      if (placementFilter === "rophim" && !isRoPhimPlacement(ad.placement)) return false;
      if (placementFilter !== "all" && placementFilter !== "rophim" && ad.placement !== placementFilter) return false;
      if (!q) return true;
      return (
        ad.title.toLowerCase().includes(q) ||
        ad.targetUrl.toLowerCase().includes(q) ||
        ad.placement.toLowerCase().includes(q)
      );
    });
  }, [items, placementFilter, query]);

  const openCreateDrawer = useCallback(() => {
    setEditingAd(null);
    setFocusPreview(false);
    setDrawerOpen(true);
  }, []);

  const openEditDrawer = useCallback((ad: AdItem) => {
    setEditingAd(ad);
    setFocusPreview(false);
    setDrawerOpen(true);
  }, []);

  const openPreviewDrawer = useCallback((ad: AdItem) => {
    setEditingAd(ad);
    setFocusPreview(true);
    setDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const closeMediaModal = useCallback(() => setMediaModalOpen(false), []);
  const handleMediaSelect = useCallback(
    (asset: MediaAssetItem) => {
      void navigator.clipboard?.writeText(asset.publicUrl).catch(() => undefined);
      onNotify("ok", `Đã sao chép đường dẫn Media: ${asset.publicUrl}`);
    },
    [onNotify],
  );

  if (error) {
    return (
      <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </p>
    );
  }

  return (
    <div className="space-y-5 text-xs">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-surface/85 p-4">
        <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MASTER_SWITCHES.map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 font-semibold text-fg">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={config[key]}
                onChange={(e) => void saveConfigPatch({ ...config, [key]: e.target.checked })}
              />
              {label}
            </label>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-muted">Popunder Cooldown (giây):</span>
          <input
            type="number"
            min={5}
            max={3600}
            disabled={!canEdit}
            value={config.popunderCooldownSec}
            onChange={(e) => setConfig((prev) => ({ ...prev, popunderCooldownSec: Number(e.target.value) || 90 }))}
            className="w-20 rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-fg"
          />
          {canEdit && (
            <button type="button" onClick={() => void saveConfigPatch(config)} className="rounded-full border border-border bg-chip px-3 py-1.5 font-semibold text-fg hover:border-brand/50">
              Lưu
            </button>
          )}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/80 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative min-w-[220px] max-w-sm flex-1">
            <SearchIcon width={14} height={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Tìm tên chiến dịch, URL đích…" className="w-full rounded-full border border-border bg-canvas py-2 pl-8 pr-3 text-fg" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setMediaModalOpen(true)} className="rounded-full border border-border bg-canvas px-4 py-2 font-semibold text-fg hover:border-brand/50">
              Thư viện Media
            </button>
            {canCreate && (
              <button type="button" onClick={openCreateDrawer} className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg shadow-md shadow-brand/20 hover:brightness-110">
                + Tạo chiến dịch QC
              </button>
            )}
          </div>
        </div>

        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-1">
          <button type="button" onClick={() => setPlacementFilter("all")} className={`shrink-0 rounded-full px-3 py-1.5 font-semibold transition ${placementFilter === "all" ? "bg-brand text-brand-fg" : "border border-border bg-canvas text-muted hover:text-fg"}`}>
            Tất cả ({items.length})
          </button>
          <button type="button" onClick={() => setPlacementFilter("rophim")} className={`shrink-0 rounded-full px-3 py-1.5 font-semibold transition ${placementFilter === "rophim" ? "bg-brand text-brand-fg" : "border border-brand/40 bg-brand/10 text-brand hover:bg-brand/20"}`}>
            RoPhim Presets {rophimCount > 0 ? `(${rophimCount})` : ""}
          </button>
          {PLACEMENT_OPTIONS.map((opt) => {
            const count = placementCounts.get(opt.value) ?? 0;
            return (
              <button key={opt.value} type="button" onClick={() => setPlacementFilter(opt.value)} className={`shrink-0 rounded-full px-3 py-1.5 font-semibold transition ${placementFilter === opt.value ? "bg-brand text-brand-fg" : "border border-border bg-canvas text-muted hover:text-fg"}`}>
                {opt.label}{opt.sizeTag ? ` · ${opt.sizeTag}` : ""} {count > 0 ? `(${count})` : ""}
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-2.5">
        {filteredItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center text-muted">
            Không có chiến dịch quảng cáo nào khớp bộ lọc.
          </div>
        ) : (
          filteredItems.map((ad) => {
            const ctr = ad.impressions > 0 ? ((ad.clicks / ad.impressions) * 100).toFixed(2) : "0.00";
            const totalW = weightTotalsByPlacement.get(ad.placement) ?? 0;
            const adW = ad.weight ?? 50;
            const sharePct = ad.isActive && totalW > 0 ? Math.round((adW / totalW) * 100) : 0;
            const sched = scheduleStatusOf(ad);

            return (
              <div key={ad.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/85 px-4 py-3.5 transition hover:border-brand/40">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <div className="grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-canvas text-[10px] font-bold uppercase text-muted">
                    {ad.mediaUrl && (ad.mediaType === "image" || ad.mediaType === "animated_image") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={ad.mediaUrl} alt="" className="size-full object-cover" />
                    ) : (
                      ad.mediaType
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-bold text-fg">{ad.title}</p>
                      <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand">
                        {PLACEMENT_LABEL_MAP.get(ad.placement) ?? ad.placement}
                      </span>
                      {getPlacementPresetMeta(ad.placement) && (
                        <span className="rounded-full border border-brand/30 bg-brand/5 px-2 py-0.5 text-[10px] font-semibold text-brand">
                          {ad.widthPx && ad.heightPx
                            ? `${ad.widthPx}×${ad.heightPx}`
                            : getPlacementPresetMeta(ad.placement)?.sizeTag}
                        </span>
                      )}
                      <span className="rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-fg">
                        Weight {adW}{ad.isActive ? ` (${sharePct}%)` : ""}
                      </span>
                      <span className="rounded-full border border-border px-2 py-0.5 text-[10px] text-muted">
                        {ad.deviceTarget === "all" ? "Tất cả TB" : ad.deviceTarget}
                        {ad.targetCountries ? ` · ${ad.targetCountries}` : ""}
                      </span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${sched.tone === "ok" ? "bg-emerald-500/15 text-emerald-300" : sched.tone === "warn" ? "bg-amber-500/15 text-amber-300" : "bg-red-500/15 text-red-300"}`}>
                        {sched.label}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-muted">
                      {(ad.impressions ?? 0).toLocaleString("vi-VN")} hiển thị · {(ad.clicks ?? 0).toLocaleString("vi-VN")} bấm · CTR <strong className="text-fg">{ctr}%</strong>
                      {ad.placement === "player_midroll" || ad.placement === "short_midroll" ? ` · ${midrollSummary(ad)}` : ""}
                      {ad.placement === "short_feed_ad" ? ` · ${shortFeedCadenceLabel(ad)}` : ""}
                      {ad.targetUrl ? ` · ${ad.targetUrl}` : ""}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {canEdit && (
                    <button type="button" onClick={() => void toggleActive(ad)} className={`rounded-full px-3 py-1.5 text-[11px] font-bold transition ${ad.isActive ? "bg-brand text-brand-fg" : "bg-chip text-muted hover:text-fg"}`}>
                      {ad.isActive ? "Đang bật" : "Đang tắt"}
                    </button>
                  )}
                  <button type="button" onClick={() => openPreviewDrawer(ad)} className="rounded-full border border-brand/40 bg-brand/10 px-3 py-1.5 text-[11px] font-semibold text-brand hover:bg-brand hover:text-brand-fg">
                    Xem trước
                  </button>
                  <button type="button" onClick={() => openEditDrawer(ad)} className="rounded-full border border-border bg-canvas px-3 py-1.5 text-[11px] font-semibold text-fg hover:border-brand/50">
                    {canEdit ? "Chỉnh sửa" : "Chi tiết"}
                  </button>
                  {canDelete && (
                    <button
                      type="button"
                      aria-label={`Xoá ${ad.title}`}
                      onClick={() => handleDelete(ad)}
                      className={`rounded-full px-2 py-1 text-[10px] font-bold transition ${
                        confirmDelete.armedId === ad.id
                          ? "bg-red-600 text-white"
                          : "text-muted hover:text-red-400"
                      }`}
                    >
                      {confirmDelete.armedId === ad.id ? "Xác nhận?" : <TrashIcon width={14} height={14} />}
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </section>

      <AdEditorDrawer
        open={drawerOpen}
        editingAd={editingAd}
        focusPreview={focusPreview}
        canSave={Boolean(editingAd ? canEdit : canCreate)}
        canUpload={canCreate || canEdit}
        canDeleteMedia={canDelete}
        onClose={closeDrawer}
        onSaved={onRefresh}
        onNotify={onNotify}
      />

      <MediaLibraryModal
        open={mediaModalOpen}
        acceptKind="all"
        title="Thư viện Media Quảng cáo"
        canUpload={canCreate || canEdit}
        canDelete={canDelete}
        onClose={closeMediaModal}
        onSelect={handleMediaSelect}
        onNotify={onNotify}
      />
    </div>
  );
}
