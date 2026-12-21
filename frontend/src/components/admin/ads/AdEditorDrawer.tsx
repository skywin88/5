"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";
import { createPortal } from "react-dom";

import { CreativeRenderer } from "@/components/ads/CreativeRenderer";
import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CloseIcon } from "@/components/ui/icons";
import { adAnimationClass } from "@/lib/ad-runtime";

import { AdminApiError, saveAdItem } from "../shared/admin-api";
import type {
  AdAnchorPosition,
  AdAnimationPreset,
  AdClosePosition,
  AdInputPayload,
  AdItem,
  AdMediaType,
  AdPlacementType,
  MediaAssetItem,
} from "../shared/admin-types";
import {
  fromLocalDateTimeInput,
  toCreativeRendererAd,
  toLocalDateTimeInput,
} from "../shared/studio-defaults";
import { MediaLibraryModal } from "../studio/MediaLibraryModal";
import {
  adItemToInput,
  type AdPlacementPresetKey,
  ANCHOR_OPTIONS,
  applyUtmParams,
  CLOSE_POS_OPTIONS,
  EMPTY_AD_INPUT,
  getPlacementPresetMeta,
  PLACEMENT_LABEL_MAP,
  PLACEMENT_OPTIONS,
  QUICK_SIZE_PRESETS,
} from "./ad-constants";

type SizeUnit = "px" | "%";

interface PreviewDimState {
  desktopW: number;
  desktopWUnit: SizeUnit;
  desktopH: number;
  desktopHUnit: SizeUnit;
  mobileW: number;
  mobileWUnit: SizeUnit;
  mobileH: number;
  mobileHUnit: SizeUnit;
}

interface AdEditorDrawerProps {
  open: boolean;
  editingAd: AdItem | null;
  focusPreview?: boolean;
  canSave: boolean;
  canUpload: boolean;
  canDeleteMedia: boolean;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

function buildInitialDims(initial: AdInputPayload): PreviewDimState {
  const meta = getPlacementPresetMeta(initial.placement);
  return {
    desktopW: initial.widthPx && initial.widthPx > 0 ? initial.widthPx : (meta?.desktopWidthPx ?? 728),
    desktopWUnit: "px",
    desktopH: initial.heightPx && initial.heightPx > 0 ? initial.heightPx : (meta?.desktopHeightPx ?? 90),
    desktopHUnit: "px",
    mobileW: meta?.mobileWidthPx ?? 360,
    mobileWUnit: "px",
    mobileH: meta?.mobileHeightPx ?? 64,
    mobileHUnit: "px",
  };
}

function formatCssDim(value: number, unit: SizeUnit): string {
  if (unit === "%") return `${Math.min(100, Math.max(5, value))}%`;
  return `${Math.max(20, value)}px`;
}

function useStageScale(targetWidth: number): {
  stageRef: React.RefObject<HTMLDivElement | null>;
  scale: number;
} {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(420);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const next = el.clientWidth;
      if (next > 0) setStageWidth(next);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = useMemo(() => {
    if (stageWidth <= 0 || targetWidth <= 0) return 1;
    return Math.min(1, Math.max(0.2, (stageWidth - 8) / targetWidth));
  }, [stageWidth, targetWidth]);

  return { stageRef, scale };
}

function MiniMovieRow({ count, label }: { count: number; label: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-semibold text-white/75">
        <span>{label}</span>
        <span className="text-[10px] text-white/40">Xem tất cả ›</span>
      </div>
      <div
        className="grid gap-2"
        style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}
      >
        {Array.from({ length: count }).map((_, idx) => (
          <div
            key={idx}
            className="aspect-[2/3] rounded-md border border-white/10 bg-gradient-to-b from-white/15 to-white/5"
          />
        ))}
      </div>
    </div>
  );
}

function AdPreviewUnit({
  previewAd,
  isMobile,
  widthStyle,
  heightStyle,
  showClose = false,
  compact = false,
  onClick,
}: {
  previewAd: ReturnType<typeof toCreativeRendererAd>;
  isMobile: boolean;
  widthStyle: string;
  heightStyle: string;
  showClose?: boolean;
  compact?: boolean;
  onClick: () => void;
}) {
  const boxStyle: CSSProperties = {
    width: widthStyle,
    maxWidth: "100%",
    height: heightStyle,
  };

  return (
    <div
      style={boxStyle}
      className={`relative mx-auto overflow-hidden rounded-xl border border-brand/50 bg-black/50 shadow-lg [&_a]:block [&_a]:size-full [&_img]:size-full [&_img]:object-cover ${adAnimationClass(previewAd.animationPreset)}`}
    >
      <div className="size-full">
        <CreativeRenderer
          ad={{ ...previewAd, widthPx: null, heightPx: null }}
          isMobile={isMobile}
          compact={compact}
          onClick={onClick}
        />
      </div>
      {showClose && (
        <span
          aria-hidden="true"
          className="absolute right-1.5 top-1.5 z-10 grid size-6 place-items-center rounded-full border border-white/30 bg-black/85 text-xs font-bold text-white"
        >
          ×
        </span>
      )}
    </div>
  );
}

function LivePlacementContext({
  placement,
  previewAd,
  isMobile,
  widthStyle,
  heightStyle,
  onClick,
}: {
  placement: string;
  previewAd: ReturnType<typeof toCreativeRendererAd>;
  isMobile: boolean;
  widthStyle: string;
  heightStyle: string;
  onClick: () => void;
}) {
  const cols = isMobile ? 3 : 6;
  const pad = isMobile ? "p-3" : "px-8 py-5";

  const adNode = (
    <AdPreviewUnit
      previewAd={previewAd}
      isMobile={isMobile}
      widthStyle={widthStyle}
      heightStyle={heightStyle}
      showClose={placement === "catfish_bottom" || placement === "popup_overlay" || placement === "floating_corner"}
      compact={placement !== "hero_native" && placement !== "popup_overlay" && placement !== "interstitial"}
      onClick={onClick}
    />
  );

  return (
    <div className="relative flex h-full w-full flex-col bg-[#0b0d12] text-white">
      {/* Mini Navbar */}
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 bg-black/60 px-4 py-2.5 text-xs">
        <span className="font-bold tracking-wide text-brand">VUAPHIM</span>
        <div className="flex gap-3 text-[11px] text-white/60">
          <span>Phim bộ</span>
          <span>Phim lẻ</span>
          {!isMobile && <span>Hoạt hình</span>}
          {!isMobile && <span>Thể loại</span>}
        </div>
      </div>

      {/* Mini Page Body */}
      <div className={`relative flex-1 space-y-5 overflow-hidden ${pad}`}>
        {(placement === "header_banner" || placement === "inline_section") && (
          <div className="flex justify-center py-1">{adNode}</div>
        )}

        {placement === "hero_native" && (
          <div className="relative flex justify-center overflow-hidden rounded-2xl border border-brand/40">
            {adNode}
          </div>
        )}

        {placement === "topic_native" && (
          <div className={`grid gap-3 ${isMobile ? "grid-cols-2" : "grid-cols-4"}`}>
            <div className="h-[110px] rounded-xl bg-gradient-to-br from-sky-500/35 to-blue-900/40 p-3 text-xs font-bold">
              Hành động
            </div>
            <div className="h-[110px] rounded-xl bg-gradient-to-br from-purple-500/35 to-indigo-900/40 p-3 text-xs font-bold">
              Kinh dị
            </div>
            <div className="flex items-center justify-center rounded-xl border border-dashed border-brand/40 bg-brand/5 p-1">
              {adNode}
            </div>
            {!isMobile && (
              <div className="h-[110px] rounded-xl bg-gradient-to-br from-emerald-500/35 to-teal-900/40 p-3 text-xs font-bold">
                Viễn tưởng
              </div>
            )}
          </div>
        )}

        {placement === "sponsor_row" && (
          <div className="space-y-4">
            <MiniMovieRow count={cols} label="Khám phá thể loại" />
            <div className="flex flex-wrap items-center justify-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="shrink-0">
                  <AdPreviewUnit
                    previewAd={previewAd}
                    isMobile={isMobile}
                    widthStyle={widthStyle}
                    heightStyle={heightStyle}
                    compact
                    onClick={onClick}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {placement === "card_corner" && (
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-white/75">Phim mới cập nhật</p>
            <div
              className="grid gap-3"
              style={{ gridTemplateColumns: `repeat(${isMobile ? 2 : 5}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: isMobile ? 2 : 5 }).map((_, idx) => (
                <div
                  key={idx}
                  className="relative aspect-[2/3] overflow-hidden rounded-lg border border-white/15 bg-gradient-to-b from-slate-700 to-slate-900"
                >
                  {idx === 0 && (
                    <div className="absolute right-1.5 top-1.5 z-10">{adNode}</div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 p-2 text-[10px] font-medium">
                    Phim mẫu {idx + 1}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {(placement === "mid_leaderboard" ||
          placement === "mid_double" ||
          placement === "bottom_double") && (
          <div className="space-y-5">
            <MiniMovieRow count={cols} label="Phim bộ mới cập nhật" />
            {placement === "mid_leaderboard" ? (
              <div className="flex justify-center py-1">{adNode}</div>
            ) : (
              <div className={`grid gap-3 ${isMobile ? "grid-cols-1" : "grid-cols-2"}`}>
                <div className="min-w-0">{adNode}</div>
                <div className="min-w-0">
                  <AdPreviewUnit
                    previewAd={previewAd}
                    isMobile={isMobile}
                    widthStyle={widthStyle}
                    heightStyle={heightStyle}
                    compact
                    onClick={onClick}
                  />
                </div>
              </div>
            )}
            <MiniMovieRow count={cols} label="Phim lẻ đặc sắc" />
          </div>
        )}

        {(placement === "sidebar_banner" || placement === "watch_below_player") && (
          <div className={`grid gap-4 ${isMobile || placement === "watch_below_player" ? "grid-cols-1" : "grid-cols-[1fr_320px]"}`}>
            <div className="space-y-3">
              <div className="grid aspect-video place-items-center rounded-xl border border-white/10 bg-black text-xs text-white/50">
                Trình phát phim 16:9
              </div>
              {placement === "watch_below_player" && <div>{adNode}</div>}
            </div>
            {placement === "sidebar_banner" && (
              <div className="space-y-3">
                {adNode}
                <div className="h-24 rounded-lg bg-white/5" />
              </div>
            )}
          </div>
        )}

        {placement === "catfish_bottom" && (
          <div className="space-y-5 pb-20">
            <MiniMovieRow count={cols} label="Đề xuất hôm nay" />
            <MiniMovieRow count={cols} label="Phim chiếu rạp" />
          </div>
        )}

        {(placement === "floating_corner" ||
          placement === "popup_overlay" ||
          placement === "interstitial" ||
          placement === "skin_takeover" ||
          placement.startsWith("player_") ||
          placement.startsWith("short_") ||
          placement === "popunder") && (
          <div className="space-y-4">
            <MiniMovieRow count={cols} label="Nội dung trang chủ / trình phát" />
            <div className="grid min-h-[180px] place-items-center rounded-xl border border-dashed border-white/15 bg-black/40 p-3">
              {adNode}
            </div>
          </div>
        )}
      </div>

      {/* Sticky Catfish Overlay inside preview */}
      {placement === "catfish_bottom" && (
        <div className="absolute inset-x-0 bottom-0 flex justify-center border-t border-white/10 bg-black/80 px-2 pb-2 pt-1.5 backdrop-blur-sm">
          {adNode}
        </div>
      )}
    </div>
  );
}

export function AdEditorDrawer({
  open,
  editingAd,
  focusPreview = false,
  canSave,
  canUpload,
  canDeleteMedia,
  onClose,
  onSaved,
  onNotify,
}: AdEditorDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, open]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <AdEditorForm
      key={`${editingAd?.id ?? "new"}-${focusPreview ? "preview" : "edit"}`}
      initial={editingAd ? adItemToInput(editingAd) : EMPTY_AD_INPUT}
      focusPreview={focusPreview}
      canSave={canSave}
      canUpload={canUpload}
      canDeleteMedia={canDeleteMedia}
      onClose={onClose}
      onSaved={onSaved}
      onNotify={onNotify}
    />,
    document.body,
  );
}

function AdEditorForm({
  initial,
  focusPreview,
  canSave,
  canUpload,
  canDeleteMedia,
  onClose,
  onSaved,
  onNotify,
}: {
  initial: AdInputPayload;
  focusPreview: boolean;
  canSave: boolean;
  canUpload: boolean;
  canDeleteMedia: boolean;
  onClose: () => void;
  onSaved: () => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}) {
  const [form, setForm] = useState<AdInputPayload>(initial);
  const [previewMobile, setPreviewMobile] = useState(false);
  const [dims, setDims] = useState<PreviewDimState>(() => buildInitialDims(initial));
  const [utm, setUtm] = useState({ source: "vuaphim", medium: "banner", campaign: "" });
  const [mediaTarget, setMediaTarget] = useState<"desktop" | "mobile" | null>(null);
  const [saving, setSaving] = useState(false);
  const previewPaneRef = useRef<HTMLDivElement | null>(null);

  const frameTargetWidth = previewMobile ? 390 : 1440;
  const frameTargetHeight = previewMobile ? 540 : 640;
  const { stageRef, scale } = useStageScale(frameTargetWidth);

  useEffect(() => {
    if (focusPreview) {
      previewPaneRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [focusPreview]);

  const patch = useCallback((next: Partial<AdInputPayload>) => {
    setForm((prev) => ({ ...prev, ...next }));
  }, []);

  const syncDesktopPxToForm = useCallback(
    (nextW: number, nextWUnit: SizeUnit, nextH: number, nextHUnit: SizeUnit) => {
      const widthPx = nextWUnit === "px" ? Math.round(nextW) : Math.round((1440 * nextW) / 100);
      const heightPx = nextHUnit === "px" ? Math.round(nextH) : Math.round((640 * nextH) / 100);
      patch({ widthPx, heightPx });
    },
    [patch],
  );

  const updateDesktopDim = useCallback(
    (partial: Partial<Pick<PreviewDimState, "desktopW" | "desktopWUnit" | "desktopH" | "desktopHUnit">>) => {
      setDims((prev) => {
        const next = { ...prev, ...partial };
        syncDesktopPxToForm(next.desktopW, next.desktopWUnit, next.desktopH, next.desktopHUnit);
        return next;
      });
    },
    [syncDesktopPxToForm],
  );

  const updateMobileDim = useCallback(
    (partial: Partial<Pick<PreviewDimState, "mobileW" | "mobileWUnit" | "mobileH" | "mobileHUnit">>) => {
      setDims((prev) => ({ ...prev, ...partial }));
    },
    [],
  );

  const applySizePreset = useCallback(
    (w: number, h: number, mw: number, mh: number) => {
      setDims({
        desktopW: w,
        desktopWUnit: "px",
        desktopH: h,
        desktopHUnit: "px",
        mobileW: mw,
        mobileWUnit: "px",
        mobileH: mh,
        mobileHUnit: "px",
      });
      patch({ widthPx: w, heightPx: h });
    },
    [patch],
  );

  const handlePlacementChange = useCallback(
    (nextPlacement: AdPlacementPresetKey) => {
      const meta = getPlacementPresetMeta(nextPlacement);
      if (meta) {
        patch({
          placement: nextPlacement as AdPlacementType,
          widthPx: meta.desktopWidthPx,
          heightPx: meta.desktopHeightPx,
          skipDelaySeconds: nextPlacement === "catfish_bottom" ? 0 : form.skipDelaySeconds,
        });
        setDims({
          desktopW: meta.desktopWidthPx,
          desktopWUnit: "px",
          desktopH: meta.desktopHeightPx,
          desktopHUnit: "px",
          mobileW: meta.mobileWidthPx,
          mobileWUnit: "px",
          mobileH: meta.mobileHeightPx,
          mobileHUnit: "px",
        });
      } else {
        patch({ placement: nextPlacement as AdPlacementType });
      }
    },
    [form.skipDelaySeconds, patch],
  );

  const handleApplyUtm = useCallback(() => {
    if (!form.targetUrl.trim()) {
      onNotify("err", "Hãy nhập Link đích trước khi gắn UTM.");
      return;
    }
    patch({ targetUrl: applyUtmParams(form.targetUrl, utm) });
    onNotify("ok", "Đã gắn tham số UTM vào Link đích.");
  }, [form.targetUrl, onNotify, patch, utm]);

  const handleMediaPick = useCallback(
    (asset: MediaAssetItem) => {
      if (mediaTarget === "mobile") patch({ mobileMediaUrl: asset.publicUrl });
      else patch({ mediaUrl: asset.publicUrl });
    },
    [mediaTarget, patch],
  );

  const closeMediaPicker = useCallback(() => setMediaTarget(null), []);
  const handlePreviewClick = useCallback(() => undefined, []);

  const previewAd = useMemo(() => toCreativeRendererAd(form), [form]);
  const presetMeta = useMemo(() => getPlacementPresetMeta(form.placement), [form.placement]);

  const activeWStyle = formatCssDim(
    previewMobile ? dims.mobileW : dims.desktopW,
    previewMobile ? dims.mobileWUnit : dims.desktopWUnit,
  );
  const activeHStyle = formatCssDim(
    previewMobile ? dims.mobileH : dims.desktopH,
    previewMobile ? dims.mobileHUnit : dims.desktopHUnit,
  );

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canSave || saving) return;
      setSaving(true);
      try {
        await saveAdItem(form);
        broadcastLiveConfigSync();
        onNotify("ok", form.id ? "Đã cập nhật chiến dịch quảng cáo." : "Đã tạo chiến dịch quảng cáo mới.");
        onSaved();
        onClose();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được quảng cáo.");
      } finally {
        setSaving(false);
      }
    },
    [canSave, form, onClose, onNotify, onSaved, saving],
  );

  const isDesktopClamped = dims.desktopWUnit === "px" && dims.desktopW > 2000;

  return (
    <div className="fixed inset-0 z-[120] flex justify-end">
      <div onClick={onClose} className="fixed inset-0 bg-black/75 backdrop-blur-xs" aria-hidden="true" />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={form.id ? "Chỉnh sửa chiến dịch quảng cáo" : "Tạo chiến dịch quảng cáo mới"}
        className="relative z-10 flex h-full w-full max-w-6xl flex-col border-l border-border bg-surface shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="min-w-0">
            <h3 className="truncate text-base font-bold text-fg">
              {form.id ? `Chỉnh sửa: ${form.title}` : "Tạo chiến dịch quảng cáo mới"}
            </h3>
            <p className="mt-0.5 truncate text-xs text-muted">
              {PLACEMENT_LABEL_MAP.get(form.placement) ?? form.placement}
              {presetMeta ? ` · Gợi ý ${presetMeta.sizeTag}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-fg hover:bg-chip-hover"
          >
            <CloseIcon width={16} height={16} />
          </button>
        </header>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)] lg:overflow-hidden">
          {/* Interactive Live Preview Column */}
          <div
            ref={previewPaneRef}
            className={`flex flex-col gap-3 border-b border-border bg-canvas/80 p-4 text-xs lg:overflow-y-auto lg:border-b-0 lg:border-r ${
              focusPreview ? "ring-2 ring-inset ring-brand/50" : ""
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-fg">
                  Xem trước trực tiếp (60fps)
                </span>
                <p className="text-[10px] text-muted">
                  Khung {previewMobile ? "Điện thoại 390px" : "Máy tính 1440px"} · tỉ lệ {Math.round(scale * 100)}%
                </p>
              </div>
              <div className="inline-flex rounded-full border border-border bg-surface p-0.5">
                <button
                  type="button"
                  onClick={() => setPreviewMobile(false)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    !previewMobile ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  Máy tính (1440px)
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewMobile(true)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
                    previewMobile ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                  }`}
                >
                  Điện thoại (390px)
                </button>
              </div>
            </div>

            {/* Scaled viewport preview stage */}
            <div
              ref={stageRef}
              className="flex w-full justify-center overflow-hidden rounded-2xl border border-border bg-[#07090d] p-1"
            >
              <div
                style={{
                  width: `${Math.round(frameTargetWidth * scale)}px`,
                  height: `${Math.round(frameTargetHeight * scale)}px`,
                }}
                className="relative overflow-hidden rounded-xl border border-white/10 shadow-2xl"
              >
                <div
                  style={{
                    width: `${frameTargetWidth}px`,
                    height: `${frameTargetHeight}px`,
                    transform: `scale(${scale})`,
                    transformOrigin: "top left",
                  }}
                >
                  <LivePlacementContext
                    placement={form.placement}
                    previewAd={previewAd}
                    isMobile={previewMobile}
                    widthStyle={activeWStyle}
                    heightStyle={activeHStyle}
                    onClick={handlePreviewClick}
                  />
                </div>
              </div>
            </div>

            {/* Quick RoPhim size presets */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-muted">Kích thước nhanh (RoPhim)</span>
                {presetMeta && (
                  <button
                    type="button"
                    onClick={() =>
                      applySizePreset(
                        presetMeta.desktopWidthPx,
                        presetMeta.desktopHeightPx,
                        presetMeta.mobileWidthPx,
                        presetMeta.mobileHeightPx,
                      )
                    }
                    className="rounded-full border border-brand/40 bg-brand/10 px-2.5 py-0.5 text-[10px] font-bold text-brand hover:bg-brand hover:text-brand-fg"
                  >
                    Mặc định vị trí ({presetMeta.sizeTag})
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_SIZE_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => applySizePreset(p.widthPx, p.heightPx, p.mobileWidthPx, p.mobileHeightPx)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                      dims.desktopW === p.widthPx &&
                      dims.desktopH === p.heightPx &&
                      dims.desktopWUnit === "px"
                        ? "border-brand bg-brand/20 text-brand"
                        : "border-border bg-surface text-fg hover:border-brand/50"
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Desktop & Mobile Width/Height sliders */}
            <div className="grid gap-3 rounded-2xl border border-border bg-surface/80 p-3 sm:grid-cols-2">
              <div className="space-y-2">
                <p className="text-[11px] font-bold text-fg">Kích thước Máy tính (Desktop)</p>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-muted">
                    <span>Rộng ({`${dims.desktopW}${dims.desktopWUnit}`})</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={dims.desktopWUnit === "%" ? 5 : 40}
                        max={dims.desktopWUnit === "%" ? 100 : 2400}
                        value={dims.desktopW}
                        onChange={(e) =>
                          updateDesktopDim({ desktopW: Math.max(5, Number(e.target.value) || 0) })
                        }
                        className="w-16 rounded-md border border-border bg-canvas px-1.5 py-0.5 text-right text-[11px] text-fg"
                      />
                      <select
                        aria-label="Đơn vị rộng Desktop"
                        value={dims.desktopWUnit}
                        onChange={(e) =>
                          updateDesktopDim({
                            desktopWUnit: e.target.value as SizeUnit,
                            desktopW:
                              e.target.value === "%"
                                ? Math.min(100, Math.round((dims.desktopW / 1440) * 100)) || 50
                                : dims.desktopW <= 100
                                  ? Math.round((dims.desktopW / 100) * 1440)
                                  : dims.desktopW,
                          })
                        }
                        className="rounded-md border border-border bg-canvas px-1 py-0.5 text-[10px] text-fg"
                      >
                        <option value="px">px</option>
                        <option value="%">%</option>
                      </select>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={dims.desktopWUnit === "%" ? 5 : 40}
                    max={dims.desktopWUnit === "%" ? 100 : 2200}
                    value={Math.min(dims.desktopWUnit === "%" ? 100 : 2200, dims.desktopW)}
                    onChange={(e) => updateDesktopDim({ desktopW: Number(e.target.value) })}
                    className="w-full accent-[var(--brand)]"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-muted">
                    <span>Cao ({`${dims.desktopH}${dims.desktopHUnit}`})</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={dims.desktopHUnit === "%" ? 5 : 24}
                        max={dims.desktopHUnit === "%" ? 100 : 1200}
                        value={dims.desktopH}
                        onChange={(e) =>
                          updateDesktopDim({ desktopH: Math.max(5, Number(e.target.value) || 0) })
                        }
                        className="w-16 rounded-md border border-border bg-canvas px-1.5 py-0.5 text-right text-[11px] text-fg"
                      />
                      <select
                        aria-label="Đơn vị cao Desktop"
                        value={dims.desktopHUnit}
                        onChange={(e) =>
                          updateDesktopDim({
                            desktopHUnit: e.target.value as SizeUnit,
                            desktopH:
                              e.target.value === "%"
                                ? Math.min(100, Math.round((dims.desktopH / 640) * 100)) || 20
                                : dims.desktopH <= 100
                                  ? Math.round((dims.desktopH / 100) * 640)
                                  : dims.desktopH,
                          })
                        }
                        className="rounded-md border border-border bg-canvas px-1 py-0.5 text-[10px] text-fg"
                      >
                        <option value="px">px</option>
                        <option value="%">%</option>
                      </select>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={dims.desktopHUnit === "%" ? 5 : 24}
                    max={dims.desktopHUnit === "%" ? 100 : 1100}
                    value={Math.min(dims.desktopHUnit === "%" ? 100 : 1100, dims.desktopH)}
                    onChange={(e) => updateDesktopDim({ desktopH: Number(e.target.value) })}
                    className="w-full accent-[var(--brand)]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-bold text-fg">Kích thước Điện thoại (Mobile)</p>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-muted">
                    <span>Rộng ({`${dims.mobileW}${dims.mobileWUnit}`})</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={dims.mobileWUnit === "%" ? 10 : 40}
                        max={dims.mobileWUnit === "%" ? 100 : 600}
                        value={dims.mobileW}
                        onChange={(e) =>
                          updateMobileDim({ mobileW: Math.max(10, Number(e.target.value) || 0) })
                        }
                        className="w-16 rounded-md border border-border bg-canvas px-1.5 py-0.5 text-right text-[11px] text-fg"
                      />
                      <select
                        aria-label="Đơn vị rộng Mobile"
                        value={dims.mobileWUnit}
                        onChange={(e) =>
                          updateMobileDim({
                            mobileWUnit: e.target.value as SizeUnit,
                            mobileW:
                              e.target.value === "%"
                                ? Math.min(100, Math.round((dims.mobileW / 390) * 100)) || 90
                                : dims.mobileW <= 100
                                  ? Math.round((dims.mobileW / 100) * 390)
                                  : dims.mobileW,
                          })
                        }
                        className="rounded-md border border-border bg-canvas px-1 py-0.5 text-[10px] text-fg"
                      >
                        <option value="px">px</option>
                        <option value="%">%</option>
                      </select>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={dims.mobileWUnit === "%" ? 10 : 40}
                    max={dims.mobileWUnit === "%" ? 100 : 420}
                    value={Math.min(dims.mobileWUnit === "%" ? 100 : 420, dims.mobileW)}
                    onChange={(e) => updateMobileDim({ mobileW: Number(e.target.value) })}
                    className="w-full accent-[var(--brand)]"
                  />
                </div>
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2 text-[10px] text-muted">
                    <span>Cao ({`${dims.mobileH}${dims.mobileHUnit}`})</span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={dims.mobileHUnit === "%" ? 5 : 24}
                        max={dims.mobileHUnit === "%" ? 100 : 600}
                        value={dims.mobileH}
                        onChange={(e) =>
                          updateMobileDim({ mobileH: Math.max(5, Number(e.target.value) || 0) })
                        }
                        className="w-16 rounded-md border border-border bg-canvas px-1.5 py-0.5 text-right text-[11px] text-fg"
                      />
                      <select
                        aria-label="Đơn vị cao Mobile"
                        value={dims.mobileHUnit}
                        onChange={(e) =>
                          updateMobileDim({
                            mobileHUnit: e.target.value as SizeUnit,
                            mobileH:
                              e.target.value === "%"
                                ? Math.min(100, Math.round((dims.mobileH / 540) * 100)) || 15
                                : dims.mobileH <= 100
                                  ? Math.round((dims.mobileH / 100) * 540)
                                  : dims.mobileH,
                          })
                        }
                        className="rounded-md border border-border bg-canvas px-1 py-0.5 text-[10px] text-fg"
                      >
                        <option value="px">px</option>
                        <option value="%">%</option>
                      </select>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={dims.mobileHUnit === "%" ? 5 : 24}
                    max={dims.mobileHUnit === "%" ? 100 : 400}
                    value={Math.min(dims.mobileHUnit === "%" ? 100 : 400, dims.mobileH)}
                    onChange={(e) => updateMobileDim({ mobileH: Number(e.target.value) })}
                    className="w-full accent-[var(--brand)]"
                  />
                </div>
              </div>
            </div>

            <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[10px] leading-relaxed text-amber-200">
              Giá trị Desktop (<strong>widthPx / heightPx</strong>) được lưu trực tiếp lên backend.
              {isDesktopClamped ? " Lưu ý: backend hiện giới hạn widthPx tối đa 2000px." : ""}{" "}
              Ghi đè riêng cho Mobile &amp; đơn vị % đang hoạt động ngay ở khung xem trước (cần bổ sung field DTO ở backend để lưu tách biệt).
            </p>
          </div>

          {/* Form Column */}
          <form onSubmit={handleSubmit} className="space-y-5 p-5 text-xs lg:overflow-y-auto">
            <section className="grid gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="text-muted">Tên chiến dịch</span>
                <input required disabled={!canSave} value={form.title} onChange={(e) => patch({ title: e.target.value })} placeholder="VD: Banner Nhà tài trợ Header T12" className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Vị trí hiển thị (Placement)</span>
                <select
                  disabled={!canSave}
                  value={form.placement}
                  onChange={(e) => handlePlacementChange(e.target.value as AdPlacementPresetKey)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                >
                  {PLACEMENT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.group}: {opt.label}{opt.sizeTag ? ` (${opt.sizeTag})` : ""}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-muted">Định dạng nội dung</span>
                <select disabled={!canSave} value={form.mediaType} onChange={(e) => patch({ mediaType: e.target.value as AdMediaType })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg">
                  <option value="image">Ảnh tĩnh</option>
                  <option value="animated_image">Ảnh động GIF / WEBP</option>
                  <option value="video">Video MP4</option>
                  <option value="vast_xml">VAST XML URL</option>
                  <option value="custom_html">HTML Sandbox</option>
                  <option value="iframe">Iframe Sandbox</option>
                </select>
              </label>

              <label className="block">
                <span className="text-muted">URL Media Desktop / Iframe</span>
                <div className="mt-1 flex gap-1.5">
                  <input disabled={!canSave} value={form.mediaUrl} onChange={(e) => patch({ mediaUrl: e.target.value })} placeholder="https://... hoặc /api/..." className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
                  {canSave && <button type="button" onClick={() => setMediaTarget("desktop")} className="shrink-0 rounded-xl border border-border bg-chip px-2.5 py-2 font-semibold text-fg">Thư viện</button>}
                </div>
              </label>

              <label className="block">
                <span className="text-muted">URL Media Mobile (tuỳ chọn)</span>
                <div className="mt-1 flex gap-1.5">
                  <input disabled={!canSave} value={form.mobileMediaUrl} onChange={(e) => patch({ mobileMediaUrl: e.target.value })} placeholder="https://... hoặc /api/..." className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
                  {canSave && <button type="button" onClick={() => setMediaTarget("mobile")} className="shrink-0 rounded-xl border border-border bg-chip px-2.5 py-2 font-semibold text-fg">Thư viện</button>}
                </div>
              </label>

              {form.mediaType === "vast_xml" && (
                <label className="block sm:col-span-2">
                  <span className="text-muted">VAST XML URL</span>
                  <input disabled={!canSave} value={form.vastUrl} onChange={(e) => patch({ vastUrl: e.target.value })} placeholder="https://.../vast.xml" className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
                </label>
              )}
              {form.mediaType === "custom_html" && (
                <label className="block sm:col-span-2">
                  <span className="text-muted">Mã HTML Sandbox</span>
                  <textarea rows={3} disabled={!canSave} value={form.htmlContent} onChange={(e) => patch({ htmlContent: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-fg" />
                </label>
              )}
            </section>

            <section className="space-y-2.5 rounded-xl border border-border bg-canvas/50 p-3.5">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block sm:col-span-2">
                  <span className="text-muted">Link đích (Target URL)</span>
                  <input disabled={!canSave} value={form.targetUrl} onChange={(e) => patch({ targetUrl: e.target.value })} placeholder="https://partner.example.com" className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
                </label>
                <label className="block">
                  <span className="text-muted">Nút CTA</span>
                  <input disabled={!canSave} value={form.ctaText} onChange={(e) => patch({ ctaText: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
                </label>
                <label className="block">
                  <span className="text-muted">Nhãn góc (Badge)</span>
                  <input disabled={!canSave} value={form.badgeLabel} onChange={(e) => patch({ badgeLabel: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
                </label>
              </div>
              <div className="grid gap-2 border-t border-border pt-2.5 sm:grid-cols-[1fr_1fr_1fr_auto]">
                <input value={utm.source} onChange={(e) => setUtm({ ...utm, source: e.target.value })} placeholder="utm_source" className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-fg" />
                <input value={utm.medium} onChange={(e) => setUtm({ ...utm, medium: e.target.value })} placeholder="utm_medium" className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-fg" />
                <input value={utm.campaign} onChange={(e) => setUtm({ ...utm, campaign: e.target.value })} placeholder="utm_campaign" className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-fg" />
                <button type="button" onClick={handleApplyUtm} className="rounded-lg bg-brand/20 px-3 py-1.5 font-bold text-brand hover:bg-brand hover:text-brand-fg">Gắn UTM</button>
              </div>
            </section>

            <section className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="text-muted">Neo vị trí (Anchor)</span>
                <select disabled={!canSave} value={form.anchorPosition} onChange={(e) => patch({ anchorPosition: e.target.value as AdAnchorPosition })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg">
                  {ANCHOR_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-muted">Offset X (px)</span>
                <input type="number" min={-400} max={400} disabled={!canSave} value={form.offsetX} onChange={(e) => patch({ offsetX: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Offset Y (px)</span>
                <input type="number" min={-400} max={400} disabled={!canSave} value={form.offsetY} onChange={(e) => patch({ offsetY: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Rộng px (lưu backend)</span>
                <input
                  type="number"
                  min={40}
                  max={2400}
                  disabled={!canSave}
                  value={form.widthPx ?? ""}
                  onChange={(e) => {
                    const v = e.target.value ? Number(e.target.value) : null;
                    patch({ widthPx: v });
                    if (v && v > 0) setDims((prev) => ({ ...prev, desktopW: v, desktopWUnit: "px" }));
                  }}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg"
                />
              </label>
              <label className="block">
                <span className="text-muted">Cao px (lưu backend)</span>
                <input
                  type="number"
                  min={24}
                  max={1200}
                  disabled={!canSave}
                  value={form.heightPx ?? ""}
                  onChange={(e) => {
                    const v = e.target.value ? Number(e.target.value) : null;
                    patch({ heightPx: v });
                    if (v && v > 0) setDims((prev) => ({ ...prev, desktopH: v, desktopHUnit: "px" }));
                  }}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg"
                />
              </label>
              <label className="block">
                <span className="text-muted">Thứ tự lớp (zIndex)</span>
                <input type="number" min={1} max={9999} disabled={!canSave} value={form.zIndex} onChange={(e) => patch({ zIndex: Number(e.target.value) || 40 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Vị trí nút đóng</span>
                <select disabled={!canSave} value={form.closePosition} onChange={(e) => patch({ closePosition: e.target.value as AdClosePosition })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg">
                  {CLOSE_POS_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="text-muted">Đếm ngược đóng (giây)</span>
                <input type="number" min={0} max={60} disabled={!canSave} value={form.skipDelaySeconds} onChange={(e) => patch({ skipDelaySeconds: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Hiệu ứng</span>
                <select disabled={!canSave} value={form.animationPreset} onChange={(e) => patch({ animationPreset: e.target.value as AdAnimationPreset })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg">
                  <option value="none">Không</option>
                  <option value="glow_pulse">Phát sáng nhịp</option>
                  <option value="shimmer">Ánh kim quét</option>
                  <option value="shake">Rung nhẹ</option>
                  <option value="hover_zoom">Phóng khi rê</option>
                  <option value="neon_flash">Chớp viền Neon (Nổi bật)</option>
                  <option value="urgent_blink">Nhấp nháy thu hút (Blink)</option>
                  <option value="pulse_scale">Nhịp phóng liên tục</option>
                </select>
              </label>
            </section>

            <section className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
              <label className="block">
                <span className="text-muted">Thiết bị mục tiêu</span>
                <select disabled={!canSave} value={form.deviceTarget} onChange={(e) => patch({ deviceTarget: e.target.value as AdInputPayload["deviceTarget"] })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg">
                  <option value="all">Tất cả thiết bị</option>
                  <option value="desktop">Chỉ Desktop</option>
                  <option value="mobile">Chỉ Mobile</option>
                </select>
              </label>
              <label className="block">
                <span className="text-muted">Phạm vi hiển thị (Scope)</span>
                <select disabled={!canSave} value={form.scope} onChange={(e) => patch({ scope: e.target.value as AdInputPayload["scope"] })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg">
                  <option value="all">Toàn hệ thống (Phổ thông + 18+)</option>
                  <option value="main">Chỉ khu phổ thông (trừ 18+)</option>
                  <option value="adult">Chỉ khu vực 18+ (/phim18)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-muted">Quốc gia mục tiêu (VD: VN,US)</span>
                <input disabled={!canSave} value={form.targetCountries} onChange={(e) => patch({ targetCountries: e.target.value })} placeholder="Trống = mọi quốc gia" className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Chỉ hiện ở đường dẫn (includePaths)</span>
                <input disabled={!canSave} value={form.includePaths} onChange={(e) => patch({ includePaths: e.target.value })} placeholder="/,/phim/,/xem-phim/" className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Loại trừ đường dẫn (excludePaths)</span>
                <input disabled={!canSave} value={form.excludePaths} onChange={(e) => patch({ excludePaths: e.target.value })} placeholder="/admin,/cms" className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Cooldown đóng (phút)</span>
                <input type="number" min={0} max={1440} disabled={!canSave} value={form.cooldownMinutes} onChange={(e) => patch({ cooldownMinutes: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Giới hạn hiển thị / giờ (0 = không giới hạn)</span>
                <input type="number" min={0} max={999} disabled={!canSave} value={form.maxImpressionsPerHour} onChange={(e) => patch({ maxImpressionsPerHour: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Trọng số A/B Weight ({form.weight})</span>
                <input type="range" min={1} max={100} disabled={!canSave} value={form.weight} onChange={(e) => patch({ weight: Number(e.target.value) })} className="mt-2.5 w-full accent-[var(--brand)]" />
              </label>
              <label className="block">
                <span className="text-muted">Ưu tiên (1–999)</span>
                <input type="number" min={1} max={999} disabled={!canSave} value={form.priority} onChange={(e) => patch({ priority: Number(e.target.value) || 50 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
              </label>
              {(form.placement === "player_midroll" || form.placement === "short_midroll") && (
                <div className="grid gap-3 rounded-xl border border-brand/25 bg-brand/5 p-3 sm:col-span-2 sm:grid-cols-3">
                  <label className="block">
                    <span className="text-muted">Kiểu chèn Mid-roll</span>
                    <select disabled={!canSave} value={form.midrollMode} onChange={(e) => patch({ midrollMode: e.target.value as AdInputPayload["midrollMode"] })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg">
                      <option value="once">Một lần, tại giây cố định</option>
                      <option value="interval">Lặp lại mỗi N phút</option>
                      <option value="percent">Tại % thời lượng tập</option>
                    </select>
                  </label>
                  {form.midrollMode === "once" && (
                    <label className="block">
                      <span className="text-muted">Chèn tại giây thứ</span>
                      <input type="number" min={0} max={7200} disabled={!canSave} value={form.midrollAtSeconds} onChange={(e) => patch({ midrollAtSeconds: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
                    </label>
                  )}
                  {form.midrollMode === "interval" && (
                    <label className="block">
                      <span className="text-muted">Mỗi bao nhiêu phút (tối thiểu 1)</span>
                      <input type="number" min={1} max={120} disabled={!canSave} value={form.midrollIntervalMinutes} onChange={(e) => patch({ midrollIntervalMinutes: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
                    </label>
                  )}
                  {form.midrollMode === "percent" && (
                    <label className="block">
                      <span className="text-muted">Tại % thời lượng (1–99)</span>
                      <input type="number" min={1} max={99} disabled={!canSave} value={form.midrollPercent} onChange={(e) => patch({ midrollPercent: Number(e.target.value) || 0 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
                    </label>
                  )}
                  <label className="block">
                    <span className="text-muted">Tối đa quảng cáo / tập</span>
                    <input type="number" min={1} max={20} disabled={!canSave} value={form.maxAdsPerEpisode} onChange={(e) => patch({ maxAdsPerEpisode: Number(e.target.value) || 1 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
                  </label>
                </div>
              )}
              {form.placement === "short_feed_ad" && (
                <div className="grid gap-3 rounded-xl border border-brand/25 bg-brand/5 p-3 sm:col-span-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-muted">Chèn sau mỗi bao nhiêu tập</span>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      disabled={!canSave}
                      placeholder="3"
                      value={form.midrollAtSeconds > 0 ? form.midrollAtSeconds : ""}
                      onChange={(e) => {
                        const raw = e.target.value;
                        patch({ midrollAtSeconds: raw === "" ? 0 : Math.min(50, Math.max(1, Number(raw) || 1)) });
                      }}
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg"
                    />
                    <span className="mt-1 block text-[11px] text-muted">
                      Mặc định: mỗi 3 tập nếu để trống hoặc 0.
                    </span>
                  </label>
                  <label className="block">
                    <span className="text-muted">Tối đa số lần hiển thị mỗi phim (0 = không giới hạn)</span>
                    <input
                      type="number"
                      min={0}
                      max={50}
                      disabled={!canSave}
                      value={form.maxAdsPerEpisode}
                      onChange={(e) =>
                        patch({ maxAdsPerEpisode: Math.max(0, Math.min(50, Number(e.target.value) || 0)) })
                      }
                      className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg"
                    />
                  </label>
                </div>
              )}
              <label className="block">
                <span className="text-muted">Bắt đầu lịch chạy</span>
                <input type="datetime-local" disabled={!canSave} value={toLocalDateTimeInput(form.startAt)} onChange={(e) => patch({ startAt: fromLocalDateTimeInput(e.target.value) })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
              <label className="block">
                <span className="text-muted">Kết thúc lịch chạy</span>
                <input type="datetime-local" disabled={!canSave} value={toLocalDateTimeInput(form.endAt)} onChange={(e) => patch({ endAt: fromLocalDateTimeInput(e.target.value) })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
              </label>
            </section>

            <div className="flex flex-wrap gap-4 border-t border-border pt-3">
              <label className="flex items-center gap-2 font-semibold text-fg">
                <input type="checkbox" disabled={!canSave} checked={form.isActive} onChange={(e) => patch({ isActive: e.target.checked })} />
                Kích hoạt chiến dịch
              </label>
              <label className="flex items-center gap-2 text-fg">
                <input type="checkbox" disabled={!canSave} checked={form.allowClose} onChange={(e) => patch({ allowClose: e.target.checked })} />
                Cho phép nút đóng [X]
              </label>
              <label className="flex items-center gap-2 text-fg">
                <input type="checkbox" disabled={!canSave} checked={form.openInNewTab} onChange={(e) => patch({ openInNewTab: e.target.checked })} />
                Mở link tab mới
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-border pt-4">
              <button type="button" onClick={onClose} className="rounded-full bg-chip px-4 py-2 font-semibold text-fg hover:bg-chip-hover">Đóng</button>
              {canSave && (
                <button type="submit" disabled={saving} className="rounded-full bg-brand px-5 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45">
                  {saving ? "Đang lưu…" : form.id ? "Lưu thay đổi" : "Tạo chiến dịch"}
                </button>
              )}
            </div>
          </form>
        </div>
      </aside>

      <MediaLibraryModal
        open={Boolean(mediaTarget)}
        acceptKind={form.mediaType === "video" ? "video" : "image"}
        title={mediaTarget === "mobile" ? "Chọn Media Mobile" : "Chọn Media Desktop"}
        canUpload={canUpload}
        canDelete={canDeleteMedia}
        onClose={closeMediaPicker}
        onSelect={handleMediaPick}
        onNotify={onNotify}
      />
    </div>
  );
}
