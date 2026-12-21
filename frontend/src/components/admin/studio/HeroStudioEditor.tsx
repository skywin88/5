"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";

import { SearchIcon, TrashIcon } from "@/components/ui/icons";
import { resolveBannerVideo, resolveMobileVideoAspect } from "@/lib/banner-video";
import type {
  FrameCropConfig,
  HeroStudioConfig as LibHeroStudioConfig,
  MediaFolder,
} from "@/lib/studio-types";
import {
  buildFocalScaleStyle,
  buildFrameClipStyle,
  clampFrameCrop,
  DEFAULT_FRAME_CROP,
  HERO_STANDARD_FADE_LAYOUT_PATCH,
  resolveHeroImageLayoutMetrics,
} from "@/lib/hero-frame";

import { AdminApiError, searchAdminMovies } from "../shared/admin-api";
import type {
  ArtworkMovieHint,
  ArtworkSlotRole,
  HeroDisplayMode,
  HeroLockAspectRatio,
  HeroSlideItem,
  HeroStudioConfig,
  SearchMovieItem,
} from "../shared/admin-types";
import { PROVIDER_OPTIONS } from "../shared/cms-streaming-types";
import {
  clampMediaScale,
  fromLocalDateTimeInput,
  normalizeSlide,
  toLocalDateTimeInput,
} from "../shared/studio-defaults";
import { useConfirmAction } from "../shared/useConfirmAction";

interface MediaPickRequest {
  title: string;
  acceptKind: "all" | "image" | "video";
  slotRole?: ArtworkSlotRole;
  targetFolder?: MediaFolder;
  movieHint?: ArtworkMovieHint;
  onSelectUrl: (url: string) => void;
}

interface HeroStudioEditorProps {
  hero: HeroStudioConfig;
  activeSlideIndex: number;
  canEdit: boolean;
  syncSourceHero?: HeroStudioConfig | null;
  syncSourceLabel?: string;
  onSelectSlideIndex: (index: number) => void;
  onChange: (next: HeroStudioConfig) => void;
  onApplyDefaultFadeAllHeroes?: () => void;
  onOpenMedia: (req: MediaPickRequest) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

type FrameDragHandle = "move" | "nw" | "ne" | "sw" | "se" | "n" | "s" | "w" | "e";
type FrameTarget = "pc" | "mobile";
type FrameMediaKind = "image" | "video";

const OVERLAY_QUAD_CARDS: ReadonlyArray<{
  title: string;
  opacityKey:
    | "gradientOpacity"
    | "mobileGradientOpacity"
    | "videoGradientOpacity"
    | "videoGradientOpacityMobile";
  opacityDefault: number;
  fadeKey:
    | "imageFadeHeightDesktopPct"
    | "imageFadeHeightMobilePct"
    | "videoFadeHeightDesktopPct"
    | "videoFadeHeightMobilePct";
  fadeDefault: number;
  scrimKey:
    | "imageScrimOpacityPct"
    | "mobileScrimOpacityPct"
    | "videoScrimOpacityPct"
    | "videoScrimOpacityMobilePct";
  scrimDefault: number;
}> = [
  {
    title: "Ảnh tĩnh · PC",
    opacityKey: "gradientOpacity",
    opacityDefault: 90,
    fadeKey: "imageFadeHeightDesktopPct",
    fadeDefault: 82,
    scrimKey: "imageScrimOpacityPct",
    scrimDefault: 68,
  },
  {
    title: "Ảnh tĩnh · Mobile",
    opacityKey: "mobileGradientOpacity",
    opacityDefault: 92,
    fadeKey: "imageFadeHeightMobilePct",
    fadeDefault: 84,
    scrimKey: "mobileScrimOpacityPct",
    scrimDefault: 65,
  },
  {
    title: "Video · PC",
    opacityKey: "videoGradientOpacity",
    opacityDefault: 38,
    fadeKey: "videoFadeHeightDesktopPct",
    fadeDefault: 32,
    scrimKey: "videoScrimOpacityPct",
    scrimDefault: 60,
  },
  {
    title: "Video · Mobile",
    opacityKey: "videoGradientOpacityMobile",
    opacityDefault: 42,
    fadeKey: "videoFadeHeightMobilePct",
    fadeDefault: 36,
    scrimKey: "videoScrimOpacityMobilePct",
    scrimDefault: 60,
  },
];

const CROP_EDGE_FIELDS: ReadonlyArray<{
  key: keyof Omit<FrameCropConfig, "radius">;
  label: string;
}> = [
  { key: "top", label: "Cắt trên" },
  { key: "right", label: "Cắt phải" },
  { key: "bottom", label: "Cắt dưới" },
  { key: "left", label: "Cắt trái" },
];

function getFrameMetrics(
  slide: HeroSlideItem,
  media: FrameMediaKind,
  target: FrameTarget,
): { focalX: number; focalY: number; scale: number; crop: FrameCropConfig } {
  if (media === "video") {
    if (target === "mobile") {
      return {
        focalX: slide.mobileVideoFocalX ?? 50,
        focalY: slide.mobileVideoFocalY ?? 50,
        scale: clampMediaScale(slide.mobileVideoScale, 100),
        crop: clampFrameCrop(slide.mobileVideoCrop),
      };
    }
    return {
      focalX: slide.videoFocalX ?? 50,
      focalY: slide.videoFocalY ?? 50,
      scale: clampMediaScale(slide.videoScale, 100),
      crop: clampFrameCrop(slide.videoCrop),
    };
  }
  if (target === "mobile") {
    return {
      focalX: slide.mobileFocalX ?? 50,
      focalY: slide.mobileFocalY ?? 50,
      scale: clampMediaScale(slide.mobileMediaScale, 100),
      crop: clampFrameCrop(slide.mobileImageCrop),
    };
  }
  return {
    focalX: slide.focalX,
    focalY: slide.focalY,
    scale: clampMediaScale(slide.mediaScale, 100),
    crop: clampFrameCrop(slide.imageCrop),
  };
}

function buildFramePatch(
  media: FrameMediaKind,
  target: FrameTarget,
  next: { focalX?: number; focalY?: number; scale?: number; crop?: FrameCropConfig },
): Partial<HeroSlideItem> {
  const patch: Partial<HeroSlideItem> = {};
  if (media === "video") {
    if (target === "mobile") {
      if (next.focalX !== undefined) patch.mobileVideoFocalX = next.focalX;
      if (next.focalY !== undefined) patch.mobileVideoFocalY = next.focalY;
      if (next.scale !== undefined) patch.mobileVideoScale = next.scale;
      if (next.crop !== undefined) patch.mobileVideoCrop = next.crop;
    } else {
      if (next.focalX !== undefined) patch.videoFocalX = next.focalX;
      if (next.focalY !== undefined) patch.videoFocalY = next.focalY;
      if (next.scale !== undefined) patch.videoScale = next.scale;
      if (next.crop !== undefined) patch.videoCrop = next.crop;
    }
    return patch;
  }
  if (target === "mobile") {
    if (next.focalX !== undefined) patch.mobileFocalX = next.focalX;
    if (next.focalY !== undefined) patch.mobileFocalY = next.focalY;
    if (next.scale !== undefined) patch.mobileMediaScale = next.scale;
    if (next.crop !== undefined) patch.mobileImageCrop = next.crop;
  } else {
    if (next.focalX !== undefined) patch.focalX = next.focalX;
    if (next.focalY !== undefined) patch.focalY = next.focalY;
    if (next.scale !== undefined) patch.mediaScale = next.scale;
    if (next.crop !== undefined) patch.imageCrop = next.crop;
  }
  return patch;
}

export function HeroStudioEditor({
  hero,
  activeSlideIndex,
  canEdit,
  syncSourceHero,
  syncSourceLabel,
  onSelectSlideIndex,
  onChange,
  onApplyDefaultFadeAllHeroes,
  onOpenMedia,
  onNotify,
}: HeroStudioEditorProps) {
  const [provider, setProvider] = useState("kkphim");
  const [keyword, setKeyword] = useState("");
  const [results, setResults] = useState<SearchMovieItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [importingLive, setImportingLive] = useState(false);
  const [frameMedia, setFrameMedia] = useState<FrameMediaKind>("image");
  const [frameTarget, setFrameTarget] = useState<FrameTarget>("pc");

  const focalBoxRef = useRef<HTMLDivElement>(null);
  const mobileFocalBoxRef = useRef<HTMLDivElement>(null);
  const frameDragRef = useRef<{
    media: FrameMediaKind;
    target: FrameTarget;
    handle: FrameDragHandle;
    startX: number;
    startY: number;
    startFocalX: number;
    startFocalY: number;
    startScale: number;
  } | null>(null);
  const confirmRemove = useConfirmAction<string>();

  const safeIdx = hero.slides.length > 0 ? Math.min(activeSlideIndex, hero.slides.length - 1) : 0;
  const activeSlide = hero.slides[safeIdx] ?? null;
  const imageLayout = resolveHeroImageLayoutMetrics(hero);
  const heroOverlayRecord = hero as Partial<LibHeroStudioConfig>;

  const patchHero = useCallback(
    (patch: Partial<HeroStudioConfig>) => onChange({ ...hero, ...patch }),
    [hero, onChange],
  );
  const patchHeroLib = useCallback(
    (patch: Partial<LibHeroStudioConfig>) =>
      onChange({ ...hero, ...(patch as Partial<HeroStudioConfig>) }),
    [hero, onChange],
  );

  const handleSyncFromSourceHero = useCallback(() => {
    if (!canEdit || !syncSourceHero) return;
    const layoutMetrics = resolveHeroImageLayoutMetrics(syncSourceHero);
    const sourceRecord = syncSourceHero as Partial<LibHeroStudioConfig>;
    patchHeroLib({
      gradientOpacity: syncSourceHero.gradientOpacity,
      mobileGradientOpacity: syncSourceHero.mobileGradientOpacity,
      imageFadeHeightDesktopPct: syncSourceHero.imageFadeHeightDesktopPct,
      imageFadeHeightMobilePct: syncSourceHero.imageFadeHeightMobilePct,
      imageScrimOpacityPct: sourceRecord.imageScrimOpacityPct,
      mobileScrimOpacityPct: sourceRecord.mobileScrimOpacityPct,
      videoGradientOpacity: syncSourceHero.videoGradientOpacity,
      videoGradientOpacityMobile: syncSourceHero.videoGradientOpacityMobile,
      videoFadeHeightDesktopPct: syncSourceHero.videoFadeHeightDesktopPct,
      videoFadeHeightMobilePct: syncSourceHero.videoFadeHeightMobilePct,
      videoScrimOpacityPct: sourceRecord.videoScrimOpacityPct,
      videoScrimOpacityMobilePct: sourceRecord.videoScrimOpacityMobilePct,
      mobileSeamFadeOpacityPct: sourceRecord.mobileSeamFadeOpacityPct,
      mobileSeamFadeHeightPct: sourceRecord.mobileSeamFadeHeightPct,
      videoStartDelayMs: syncSourceHero.videoStartDelayMs,
      ...layoutMetrics,
    });
    onNotify(
      "ok",
      `Đã đồng bộ Fade & Bố cục từ ${syncSourceLabel?.trim() || "Hero Trang chủ"} (giữ nguyên ${hero.slides.length} slide).`,
    );
  }, [canEdit, hero.slides.length, onNotify, patchHeroLib, syncSourceHero, syncSourceLabel]);

  const patchActiveSlide = useCallback(
    (patch: Partial<HeroSlideItem>) => {
      if (!activeSlide) return;
      patchHero({
        slides: hero.slides.map((s, idx) => (idx === safeIdx ? { ...s, ...patch } : s)),
      });
    },
    [activeSlide, hero.slides, patchHero, safeIdx],
  );

  const moveSlide = useCallback(
    (index: number, delta: -1 | 1) => {
      const target = index + delta;
      if (target < 0 || target >= hero.slides.length) return;
      const next = [...hero.slides];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      patchHero({ slides: next });
      onSelectSlideIndex(target);
    },
    [hero.slides, onSelectSlideIndex, patchHero],
  );

  const addCustomSlide = useCallback(() => {
    const created = normalizeSlide(
      { id: `slide-${Date.now()}`, title: `Slide mới #${hero.slides.length + 1}`, subtitle: "Phim nổi bật tuần này", enabled: true },
      hero.slides.length,
    );
    const nextSlides = [...hero.slides, created];
    patchHero({ slides: nextSlides });
    onSelectSlideIndex(nextSlides.length - 1);
  }, [hero.slides, onSelectSlideIndex, patchHero]);

  const addMovieSlide = useCallback(
    (movie: SearchMovieItem) => {
      const created = normalizeSlide(
        {
          id: `${movie.provider}-${movie.slug}-${Date.now()}`,
          title: movie.name,
          subtitle: movie.originName ?? (movie.year ? `Năm ${movie.year}` : ""),
          provider: movie.provider,
          slug: movie.slug,
          desktopMediaUrl: movie.thumbUrl || movie.posterUrl || "",
          mobileMediaUrl: movie.posterUrl || movie.thumbUrl || "",
          focalX: 50,
          focalY: 35,
          enabled: true,
        },
        hero.slides.length,
      );
      const nextSlides = [...hero.slides, created];
      patchHero({ slides: nextSlides });
      onSelectSlideIndex(nextSlides.length - 1);
      onNotify("ok", `Đã thêm "${movie.name}" vào Hero Slider.`);
    },
    [hero.slides, onNotify, onSelectSlideIndex, patchHero],
  );

  const removeSlide = useCallback(
    (index: number) => {
      const target = hero.slides[index];
      if (!target) return;
      confirmRemove.armOrConfirm(target.id || String(index), () => {
        const next = hero.slides.filter((_, idx) => idx !== index);
        patchHero({ slides: next });
        onSelectSlideIndex(Math.max(0, Math.min(index, next.length - 1)));
      });
    },
    [confirmRemove, hero.slides, onSelectSlideIndex, patchHero],
  );

  // Tu dong nap danh sach trang 1 theo nguon dang chon de Admin khong thay bang chon phim rong.
  useEffect(() => {
    let cancelled = false;
    async function preloadCatalog() {
      setSearching(true);
      try {
        const list = await searchAdminMovies(provider, "");
        if (!cancelled) setResults(list.slice(0, 12));
      } catch {
        if (!cancelled) setResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }
    void preloadCatalog();
    return () => {
      cancelled = true;
    };
  }, [provider]);

  const importLiveFallbackSlides = useCallback(async () => {
    if (!canEdit || importingLive) return;
    setImportingLive(true);
    try {
      const list = await searchAdminMovies("kkphim", "");
      const top = list.slice(0, 6);
      if (top.length === 0) {
        onNotify("err", "Không tìm thấy phim nào từ nguồn trang chủ.");
        return;
      }
      const imported = top.map((movie, idx) =>
        normalizeSlide(
          {
            id: `${movie.provider}-${movie.slug}-${Date.now()}-${idx}`,
            title: movie.name,
            subtitle: movie.originName ?? (movie.year ? `Năm ${movie.year}` : ""),
            provider: movie.provider,
            slug: movie.slug,
            desktopMediaUrl: movie.thumbUrl || movie.posterUrl || "",
            mobileMediaUrl: movie.posterUrl || movie.thumbUrl || "",
            focalX: 50,
            focalY: 35,
            enabled: true,
          },
          hero.slides.length + idx,
        ),
      );
      patchHero({ slides: [...hero.slides, ...imported] });
      onSelectSlideIndex(hero.slides.length);
      onNotify("ok", `Đã nạp ${imported.length} phim đang hiển thị trên Web vào danh sách chỉnh sửa.`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không nạp được phim đang chạy trên Web.");
    } finally {
      setImportingLive(false);
    }
  }, [canEdit, hero.slides, importingLive, onNotify, onSelectSlideIndex, patchHero]);

  const handleSearchMovies = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (searching) return;
      setSearching(true);
      try {
        const list = await searchAdminMovies(provider, keyword);
        setResults(list.slice(0, 12));
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tìm được phim.");
      } finally {
        setSearching(false);
      }
    },
    [keyword, onNotify, provider, searching],
  );

  const beginFrameDrag = useCallback(
    (target: FrameTarget, handle: FrameDragHandle, e: ReactPointerEvent<HTMLElement>) => {
      if (!canEdit || !activeSlide) return;
      e.stopPropagation();
      e.preventDefault();
      setFrameTarget(target);
      const container = target === "mobile" ? mobileFocalBoxRef.current : focalBoxRef.current;
      container?.setPointerCapture(e.pointerId);
      const current = getFrameMetrics(activeSlide, frameMedia, target);
      frameDragRef.current = {
        media: frameMedia,
        target,
        handle,
        startX: e.clientX,
        startY: e.clientY,
        startFocalX: current.focalX,
        startFocalY: current.focalY,
        startScale: current.scale,
      };
    },
    [activeSlide, canEdit, frameMedia],
  );

  const onFocalMove = useCallback(
    (target: FrameTarget, e: ReactPointerEvent<HTMLDivElement>) => {
      const drag = frameDragRef.current;
      const box = target === "mobile" ? mobileFocalBoxRef.current : focalBoxRef.current;
      if (!drag || drag.target !== target || !box || !canEdit) return;
      const rect = box.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxPct = ((e.clientX - drag.startX) / rect.width) * 100;
      const dyPct = ((e.clientY - drag.startY) / rect.height) * 100;

      if (drag.handle === "move") {
        const fx = Math.round(Math.max(0, Math.min(100, drag.startFocalX + dxPct)));
        const fy = Math.round(Math.max(0, Math.min(100, drag.startFocalY + dyPct)));
        patchActiveSlide(buildFramePatch(drag.media, target, { focalX: fx, focalY: fy }));
        return;
      }

      // Keo 4 goc (nw/ne/sw/se) va 4 canh (n/s/w/e) de co/gian doc lap cho PC hoac Mobile.
      let scaleDelta = 0;
      let focalXDelta = 0;
      let focalYDelta = 0;
      const xSign = drag.handle.includes("e") ? 1 : drag.handle.includes("w") ? -1 : 0;
      const ySign = drag.handle.includes("s") ? 1 : drag.handle.includes("n") ? -1 : 0;

      if (xSign !== 0 && ySign !== 0) {
        scaleDelta = (dxPct * xSign + dyPct * ySign) * 1.15;
      } else if (xSign !== 0) {
        scaleDelta = dxPct * xSign * 2.0;
        focalXDelta = dxPct * 0.25;
      } else if (ySign !== 0) {
        scaleDelta = dyPct * ySign * 2.0;
        focalYDelta = dyPct * 0.25;
      }

      const nextScale = clampMediaScale(drag.startScale + scaleDelta, 100);
      const nextFx = Math.round(Math.max(0, Math.min(100, drag.startFocalX + focalXDelta)));
      const nextFy = Math.round(Math.max(0, Math.min(100, drag.startFocalY + focalYDelta)));
      patchActiveSlide(
        buildFramePatch(drag.media, target, { scale: nextScale, focalX: nextFx, focalY: nextFy }),
      );
    },
    [canEdit, patchActiveSlide],
  );

  const onFocalUp = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (!frameDragRef.current) return;
    frameDragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
  }, []);

  return (
    <div className="space-y-5 text-xs">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-bold text-fg">Chế độ Hero &amp; Khung hình</h3>
            {canEdit && syncSourceHero && (
              <button
                type="button"
                onClick={handleSyncFromSourceHero}
                title={syncSourceLabel ? `Sao chép Fade, độ trễ video và bố cục Mobile/PC từ ${syncSourceLabel}` : undefined}
                className="rounded-full border border-brand/45 bg-brand/15 px-3 py-1 text-[11px] font-bold text-brand transition hover:bg-brand hover:text-brand-fg"
              >
                Đồng bộ Fade &amp; Bố cục từ Hero Trang chủ
              </button>
            )}
          </div>
          <div className="inline-flex rounded-full border border-border bg-canvas p-1">
            {([["static", "Ảnh tĩnh"], ["slider", "Slider nhiều phim"], ["video", "Video Banner"]] as Array<[HeroDisplayMode, string]>).map(([mode, label]) => (
              <button key={mode} type="button" disabled={!canEdit} onClick={() => patchHero({ displayMode: mode })} className={`rounded-full px-3 py-1 font-semibold transition ${hero.displayMode === mode ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"}`}>
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="flex items-center gap-2 text-fg">
            <input type="checkbox" disabled={!canEdit} checked={hero.autoplay} onChange={(e) => patchHero({ autoplay: e.target.checked })} />
            Tự động chuyển / phát
          </label>
          <label className="flex items-center gap-2 text-fg">
            <input type="checkbox" disabled={!canEdit} checked={hero.mutedByDefault} onChange={(e) => patchHero({ mutedByDefault: e.target.checked })} />
            Tắt tiếng mặc định
          </label>
          <label className="flex items-center gap-2 text-fg">
            <input type="checkbox" disabled={!canEdit} checked={hero.loop} onChange={(e) => patchHero({ loop: e.target.checked })} />
            Lặp lại (Loop)
          </label>
          <label className="flex items-center gap-2 text-fg">
            <input type="checkbox" disabled={!canEdit} checked={hero.disableVideoOnMobile} onChange={(e) => patchHero({ disableVideoOnMobile: e.target.checked })} />
            Tắt Video trên Mobile
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="text-muted">Khoá tỷ lệ khung hình</span>
            <select disabled={!canEdit} value={hero.lockAspectRatio} onChange={(e) => patchHero({ lockAspectRatio: e.target.value as HeroLockAspectRatio })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg">
              <option value="viewport">Theo chiều cao Breakpoint</option>
              <option value="16:9">Khoá 16:9</option>
              <option value="21:9">Khoá 21:9 (Điện ảnh)</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-muted">Nút Xem</span>
              <input disabled={!canEdit} value={hero.watchNowLabel} onChange={(e) => patchHero({ watchNowLabel: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
            </label>
            <label className="block">
              <span className="text-muted">Nút Chi tiết</span>
              <input disabled={!canEdit} value={hero.detailLabel} onChange={(e) => patchHero({ detailLabel: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
            </label>
          </div>
        </div>

        <div className="rounded-xl border border-border bg-canvas/55 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-fg">Độ trễ mở video Hero (ms)</span>
              <p className="text-[11px] text-muted">
                Thời gian hiển thị ảnh nền trước khi chuyển sang video banner (0–5000ms, mặc định 1250ms).
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-brand">
              {hero.videoStartDelayMs ?? 1250} ms
            </span>
          </div>
          <div className="mt-2.5 flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={5000}
              step={50}
              disabled={!canEdit}
              value={hero.videoStartDelayMs ?? 1250}
              onChange={(e) => patchHero({ videoStartDelayMs: Number(e.target.value) })}
              className="flex-1 accent-[var(--brand)] disabled:opacity-45"
            />
            <input
              type="number"
              min={0}
              max={5000}
              step={50}
              disabled={!canEdit}
              value={hero.videoStartDelayMs ?? 1250}
              onChange={(e) => {
                const raw = Number(e.target.value);
                const clamped = Number.isFinite(raw) ? Math.min(5000, Math.max(0, Math.round(raw))) : 1250;
                patchHero({ videoStartDelayMs: clamped });
              }}
              className="w-24 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-center font-mono text-fg disabled:opacity-45"
            />
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-border bg-canvas/55 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold text-fg">Fade đen đáy &amp; Lớp phủ tối (Ảnh / Video · PC / Mobile)</span>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    patchHeroLib({ ...HERO_STANDARD_FADE_LAYOUT_PATCH });
                    onNotify("ok", "Đã đặt lại thông số Fade, Sương mờ & Bố cục Mobile mặc định chuẩn (Ảnh + Video).");
                  }}
                  className="rounded-full border border-border bg-chip px-3 py-1 text-[11px] font-semibold text-fg hover:border-brand/50"
                >
                  Mặc định chuẩn (Ảnh + Video)
                </button>
                {onApplyDefaultFadeAllHeroes && (
                  <button
                    type="button"
                    onClick={onApplyDefaultFadeAllHeroes}
                    className="rounded-full border border-brand/45 bg-brand/15 px-3 py-1 text-[11px] font-bold text-brand transition hover:bg-brand hover:text-brand-fg"
                  >
                    Đồng bộ Fade mặc định cho cả 4 Hero (Chính · Anime · Phim Ngắn · Phim 18+)
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {OVERLAY_QUAD_CARDS.map((card) => {
              const opacityVal = hero[card.opacityKey] ?? card.opacityDefault;
              const fadeVal = hero[card.fadeKey] ?? card.fadeDefault;
              const scrimVal = heroOverlayRecord[card.scrimKey] ?? card.scrimDefault;
              return (
                <div key={card.title} className="space-y-2 rounded-xl border border-border/80 bg-surface/75 p-2.5">
                  <p className="font-semibold text-fg">{card.title}</p>
                  <label className="block">
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>Độ đậm Fade đen</span>
                      <span className="font-mono font-semibold text-brand">{opacityVal}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      disabled={!canEdit}
                      value={opacityVal}
                      onChange={(e) => patchHero({ [card.opacityKey]: Number(e.target.value) })}
                      className="mt-1 w-full accent-[var(--brand)]"
                    />
                  </label>
                  <label className="block">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span>
                        Chiều cao Fade đáy{" "}
                        <span className="text-[10px] opacity-75">(0% = mép 4%)</span>
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-brand">{fadeVal}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      disabled={!canEdit}
                      value={fadeVal}
                      onChange={(e) => patchHero({ [card.fadeKey]: Number(e.target.value) })}
                      className="mt-1 w-full accent-[var(--brand)]"
                    />
                  </label>
                  <label className="block">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span>
                        Độ đục lớp sương mờ ảnh/viền{" "}
                        <span className="text-[10px] opacity-75">(0% = trong vắt)</span>
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-brand">{scrimVal}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      disabled={!canEdit}
                      value={scrimVal}
                      onChange={(e) => patchHeroLib({ [card.scrimKey]: Number(e.target.value) })}
                      className="mt-1 w-full accent-[var(--brand)]"
                    />
                  </label>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-2.5 rounded-xl border border-border bg-canvas/55 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="font-semibold text-fg">Vị trí chữ &amp; nút khi ở chế độ Ảnh</span>
              <p className="text-[11px] text-muted">
                Trên Mobile, khung Hero cao 720–840px: vùng ảnh trên (mặc định 76%) giữ chủ thể phía trên rõ nét, phần chữ/nút đè nhẹ lên 1/3 dưới đã làm tối và hòa mượt xuống nền (0px mặc định). Khi Video phát sau độ trễ, khung tự mở rộng 100% và nhấc khối chữ mượt về vị trí Video.
              </p>
            </div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <div className="space-y-2 rounded-xl border border-border/80 bg-surface/75 p-2.5">
              <p className="font-semibold text-fg">Mobile (Chế độ Ảnh)</p>
              <label className="block">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Chiều cao vùng ảnh trên</span>
                  <span className="font-mono font-semibold text-brand">
                    {imageLayout.imageFrameHeightMobilePct}%
                  </span>
                </div>
                <input
                  type="range"
                  min={35}
                  max={100}
                  step={1}
                  disabled={!canEdit}
                  value={imageLayout.imageFrameHeightMobilePct}
                  onChange={(e) =>
                    patchHero({ imageFrameHeightMobilePct: Number(e.target.value) })
                  }
                  className="mt-1 w-full accent-[var(--brand)]"
                />
              </label>
              <label className="block">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Dịch chữ lên / xuống</span>
                  <span className="font-mono font-semibold text-brand">
                    {imageLayout.imageContentOffsetMobilePx > 0
                      ? `+${imageLayout.imageContentOffsetMobilePx}`
                      : imageLayout.imageContentOffsetMobilePx}
                    px
                  </span>
                </div>
                <input
                  type="range"
                  min={-200}
                  max={260}
                  step={1}
                  disabled={!canEdit}
                  value={imageLayout.imageContentOffsetMobilePx}
                  onChange={(e) =>
                    patchHero({ imageContentOffsetMobilePx: Number(e.target.value) })
                  }
                  className="mt-1 w-full accent-[var(--brand)]"
                />
                <p className="mt-1 text-[10px] text-muted">
                  Âm (-200px) kéo chữ lên cao; dương (+260px) hạ sâu xuống nền tối; khi Video phát tự nhấc về 0px.
                </p>
              </label>
              <label className="block">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Độ mờ đoạn giao ảnh &amp; logo</span>
                  <span className="font-mono font-semibold text-brand">
                    {heroOverlayRecord.mobileSeamFadeOpacityPct ?? 88}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  disabled={!canEdit}
                  value={heroOverlayRecord.mobileSeamFadeOpacityPct ?? 88}
                  onChange={(e) =>
                    patchHeroLib({ mobileSeamFadeOpacityPct: Number(e.target.value) })
                  }
                  className="mt-1 w-full accent-[var(--brand)]"
                />
              </label>
              <label className="block">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Độ cao vùng giao mờ</span>
                  <span className="font-mono font-semibold text-brand">
                    {heroOverlayRecord.mobileSeamFadeHeightPct ?? 28}%
                  </span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={40}
                  step={1}
                  disabled={!canEdit}
                  value={heroOverlayRecord.mobileSeamFadeHeightPct ?? 28}
                  onChange={(e) =>
                    patchHeroLib({ mobileSeamFadeHeightPct: Number(e.target.value) })
                  }
                  className="mt-1 w-full accent-[var(--brand)]"
                />
              </label>
            </div>

            <div className="space-y-2 rounded-xl border border-border/80 bg-surface/75 p-2.5">
              <p className="font-semibold text-fg">PC (Chế độ Ảnh)</p>
              <label className="block">
                <div className="flex items-center justify-between text-[11px] text-muted">
                  <span>Dịch chữ lên / xuống</span>
                  <span className="font-mono font-semibold text-brand">
                    {imageLayout.imageContentOffsetDesktopPx > 0
                      ? `+${imageLayout.imageContentOffsetDesktopPx}`
                      : imageLayout.imageContentOffsetDesktopPx}
                    px
                  </span>
                </div>
                <input
                  type="range"
                  min={-200}
                  max={240}
                  step={1}
                  disabled={!canEdit}
                  value={imageLayout.imageContentOffsetDesktopPx}
                  onChange={(e) =>
                    patchHero({ imageContentOffsetDesktopPx: Number(e.target.value) })
                  }
                  className="mt-1 w-full accent-[var(--brand)]"
                />
              </label>
              <p className="text-[11px] text-muted">
                Giá trị âm đẩy khối chữ lên cao, giá trị dương hạ xuống; khi Video phát sẽ tự trả về 0px.
              </p>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-5">
          <label className="block">
            <span className="text-muted">Cao PC (px)</span>
            <input type="number" min={520} max={1440} disabled={!canEdit} value={hero.heightDesktopPx} onChange={(e) => patchHero({ heightDesktopPx: Number(e.target.value) || 780 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
          </label>
          <label className="block">
            <span className="text-muted">Cao Tablet (px)</span>
            <input type="number" min={440} max={840} disabled={!canEdit} value={hero.heightTabletPx} onChange={(e) => patchHero({ heightTabletPx: Number(e.target.value) || 620 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
          </label>
          <label className="block">
            <span className="text-muted">Cao Mobile (px)</span>
            <input type="number" min={360} max={920} disabled={!canEdit} value={hero.heightMobilePx} onChange={(e) => patchHero({ heightMobilePx: Number(e.target.value) || 520 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
          </label>
          <label className="block">
            <span className="text-muted">Cỡ chữ PC (px)</span>
            <input type="number" min={24} max={72} disabled={!canEdit} value={hero.titleSizeDesktopPx} onChange={(e) => patchHero({ titleSizeDesktopPx: Number(e.target.value) || 48 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
          </label>
          <label className="block">
            <span className="text-muted">Cỡ chữ MB (px)</span>
            <input type="number" min={20} max={44} disabled={!canEdit} value={hero.titleSizeMobilePx} onChange={(e) => patchHero({ titleSizeMobilePx: Number(e.target.value) || 28 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg" />
          </label>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-fg">Danh sách Slide ({hero.slides.length})</h3>
          {canEdit && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={importingLive}
                onClick={() => void importLiveFallbackSlides()}
                className="rounded-full border border-border bg-canvas px-3 py-1.5 font-semibold text-fg hover:border-brand/50 disabled:opacity-50"
              >
                {importingLive ? "Đang nạp…" : "Nạp 6 phim đang chạy trên Web"}
              </button>
              <button type="button" onClick={addCustomSlide} className="rounded-full bg-brand px-3.5 py-1.5 font-bold text-brand-fg hover:brightness-110">
                + Slide tuỳ chỉnh
              </button>
            </div>
          )}
        </div>

        <form onSubmit={handleSearchMovies} className="flex flex-wrap gap-2">
          <select value={provider} onChange={(e) => setProvider(e.target.value)} className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg">
            {PROVIDER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <div className="relative min-w-[180px] flex-1">
            <SearchIcon width={14} height={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="Tìm phim để ghim vào Hero (hoặc để trống lấy mới nhất)…" className="w-full rounded-xl border border-border bg-canvas py-2 pl-8 pr-3 text-fg" />
          </div>
          <button type="submit" disabled={searching} className="rounded-xl border border-border bg-chip px-4 py-2 font-semibold text-fg hover:border-brand/50">
            {searching ? "Đang tìm…" : "Tìm phim"}
          </button>
        </form>

        {results.length > 0 && (
          <div className="grid max-h-40 gap-2 overflow-y-auto rounded-xl border border-border bg-canvas/60 p-2 sm:grid-cols-2">
            {results.map((m) => (
              <div key={`${m.provider}:${m.slug}`} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{m.name}</p>
                  <p className="truncate text-[10px] text-muted">{m.provider} · {m.year ?? "N/A"}</p>
                </div>
                {canEdit && (
                  <button type="button" onClick={() => addMovieSlide(m)} className="shrink-0 rounded-full bg-brand/20 px-2.5 py-1 text-[11px] font-bold text-brand hover:bg-brand hover:text-brand-fg">
                    + Thêm
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {hero.slides.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-center text-muted">
              Chưa có slide tuỳ chỉnh. Hệ thống hiển thị 6 phim mới nhất từ trang chủ khi danh sách này trống.
            </p>
          ) : (
            hero.slides.map((s, idx) => (
              <div key={s.id} onClick={() => onSelectSlideIndex(idx)} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 transition ${idx === safeIdx ? "border-brand bg-brand/10" : "border-border bg-canvas/60 hover:border-brand/40"}`}>
                <span className="grid size-6 shrink-0 place-items-center rounded-full bg-chip text-[11px] font-bold text-fg">{idx + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-fg">{s.title || "(Chưa đặt tiêu đề)"}</p>
                  <p className="truncate text-[10px] text-muted">{s.slug ? `${s.provider}:${s.slug}` : "Slide tuỳ biến"} · Điểm tâm {s.focalX}%/{s.focalY}%</p>
                </div>
                <label className="flex items-center gap-1 text-[11px] text-muted" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" disabled={!canEdit} checked={s.enabled} onChange={(e) => patchHero({ slides: hero.slides.map((item, i) => (i === idx ? { ...item, enabled: e.target.checked } : item)) })} />
                  Bật
                </label>
                {canEdit && (
                  <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                    <button type="button" onClick={() => moveSlide(idx, -1)} disabled={idx === 0} className="rounded border border-border px-1.5 py-0.5 text-[11px] disabled:opacity-30">↑</button>
                    <button type="button" onClick={() => moveSlide(idx, 1)} disabled={idx === hero.slides.length - 1} className="rounded border border-border px-1.5 py-0.5 text-[11px] disabled:opacity-30">↓</button>
                    <button
                      type="button"
                      aria-label="Xoá slide"
                      onClick={() => removeSlide(idx)}
                      className={`rounded-full px-2 py-0.5 transition ${
                        confirmRemove.armedId === (s.id || String(idx))
                          ? "bg-red-600 text-[10px] font-bold text-white"
                          : "text-muted hover:text-red-400"
                      }`}
                    >
                      {confirmRemove.armedId === (s.id || String(idx)) ? "Xoá?" : <TrashIcon width={13} height={13} />}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </section>

      {activeSlide && (
        <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
          <h3 className="text-sm font-bold text-fg">Chỉnh sửa Slide #{safeIdx + 1}: {activeSlide.title}</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-muted">Tiêu đề hiển thị</span>
              <input disabled={!canEdit} value={activeSlide.title} onChange={(e) => patchActiveSlide({ title: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            </label>
            <label className="block">
              <span className="text-muted">Phụ đề / Mô tả ngắn</span>
              <input disabled={!canEdit} value={activeSlide.subtitle} onChange={(e) => patchActiveSlide({ subtitle: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            </label>
            <label className="block sm:col-span-2">
              <span className="text-muted">Giới thiệu / Tóm tắt nội dung (tuỳ chọn — để trống sẽ lấy từ kho phim)</span>
              <textarea
                rows={2}
                disabled={!canEdit}
                value={activeSlide.description ?? ""}
                onChange={(e) => patchActiveSlide({ description: e.target.value })}
                placeholder="Mô tả nội dung hiển thị dưới logo/tiêu đề trên Hero..."
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
              />
            </label>
            <label className="block">
              <span className="text-muted">Máy chủ (Provider)</span>
              <input disabled={!canEdit} value={activeSlide.provider} onChange={(e) => patchActiveSlide({ provider: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            </label>
            <label className="block">
              <span className="text-muted">Slug phim (liên kết nút Xem ngay)</span>
              <input disabled={!canEdit} value={activeSlide.slug} onChange={(e) => patchActiveSlide({ slug: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            </label>

            <AssetUrlField label="Ảnh nền PC (16:9)" value={activeSlide.desktopMediaUrl} canEdit={canEdit} onChange={(v) => patchActiveSlide({ desktopMediaUrl: v })} onPick={() => onOpenMedia({ title: "Chọn Ảnh nền PC (16:9)", acceptKind: "image", slotRole: "backdrop", targetFolder: "images/pc", movieHint: { title: activeSlide.title, originName: activeSlide.subtitle }, onSelectUrl: (url) => patchActiveSlide({ desktopMediaUrl: url }) })} />
            <AssetUrlField label="Ảnh nền Mobile (4:5)" value={activeSlide.mobileMediaUrl} canEdit={canEdit} onChange={(v) => patchActiveSlide({ mobileMediaUrl: v })} onPick={() => onOpenMedia({ title: "Chọn Ảnh nền Mobile (4:5)", acceptKind: "image", slotRole: "poster", targetFolder: "images/mobile", movieHint: { title: activeSlide.title, originName: activeSlide.subtitle }, onSelectUrl: (url) => patchActiveSlide({ mobileMediaUrl: url }) })} />
            <div className="sm:col-span-2">
              <AssetUrlField
                label="Logo Tiêu đề PNG trong suốt (riêng cho Slide Hero)"
                value={activeSlide.titleLogoUrl}
                canEdit={canEdit}
                onChange={(v) => patchActiveSlide({ titleLogoUrl: v })}
                onClear={canEdit && activeSlide.titleLogoUrl ? () => patchActiveSlide({ titleLogoUrl: "" }) : undefined}
                onPick={() => onOpenMedia({ title: "Chọn Title Logo PNG", acceptKind: "image", slotRole: "logo", targetFolder: "images/logos", movieHint: { title: activeSlide.title, originName: activeSlide.subtitle }, onSelectUrl: (url) => patchActiveSlide({ titleLogoUrl: url }) })}
              />
            </div>
            <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2">
              <div className="space-y-1.5">
                <AssetUrlField
                  label="Video Banner PC (Cloudflare R2 / Worker API / Stream · Custom Domain · Upload · Embed)"
                  value={activeSlide.videoUrl}
                  canEdit={canEdit}
                  onChange={(v) => patchActiveSlide({ videoUrl: v })}
                  onClear={canEdit && activeSlide.videoUrl ? () => patchActiveSlide({ videoUrl: "" }) : undefined}
                  onPick={() => onOpenMedia({ title: "Tải hoặc chọn Video Banner PC (FFmpeg cắt 25s)", acceptKind: "video", slotRole: "video_pc", targetFolder: "videos/pc", onSelectUrl: (url) => patchActiveSlide({ videoUrl: url }) })}
                />
                <VideoUrlHealthBadge url={activeSlide.videoUrl} />
                <p className="text-[11px] leading-relaxed text-muted">
                  Hỗ trợ đầy đủ: Upload / Thư viện (<code className="text-fg">/api/media/...</code>), Cloudflare R2 <code className="text-fg">.m3u8</code>/<code className="text-fg">.mp4</code>, Cloudflare Worker API, Cloudflare Stream, Custom Domain, hoặc Embed (<code className="text-fg">YouTube</code>, <code className="text-fg">Bunny</code>, <code className="text-fg">Drive</code>, <code className="text-fg">iframe:...</code>).
                </p>
              </div>
              <div className="space-y-2">
                <AssetUrlField
                  label="Video Banner Mobile (9:16 / 4:5 · Cloudflare R2 / Worker API / Stream · Custom Domain · Upload · Embed)"
                  value={activeSlide.mobileVideoUrl}
                  canEdit={canEdit}
                  onChange={(v) => patchActiveSlide({ mobileVideoUrl: v })}
                  onClear={canEdit && activeSlide.mobileVideoUrl ? () => patchActiveSlide({ mobileVideoUrl: "" }) : undefined}
                  onPick={() => onOpenMedia({ title: "Tải hoặc chọn Video Banner Mobile (9:16 / 4:5)", acceptKind: "video", slotRole: "video_mobile", targetFolder: "videos/mobile", onSelectUrl: (url) => patchActiveSlide({ mobileVideoUrl: url }) })}
                />
                <VideoUrlHealthBadge url={activeSlide.mobileVideoUrl} />
                <p className="text-[11px] leading-relaxed text-muted">
                  Hỗ trợ Upload/Thư viện, Cloudflare R2 <code className="text-fg">.m3u8</code>/<code className="text-fg">.mp4</code>, Cloudflare Worker API, Cloudflare Stream, Custom Domain và Embed (<code className="text-fg">YouTube Shorts/Bunny/Drive/iframe:...</code>). Để trống sẽ tự dùng chung nguồn Video PC.
                </p>
                {activeSlide.mobileVideoUrl ? (
                  canEdit && (
                    <button
                      type="button"
                      onClick={() => patchActiveSlide({ mobileVideoUrl: "" })}
                      className="rounded-full border border-border bg-chip px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50"
                    >
                      Dùng chung Video PC
                    </button>
                  )
                ) : (
                  <p className="rounded-lg border border-brand/30 bg-brand/10 px-2.5 py-1 text-[11px] font-medium text-brand">
                    Đang dùng chung nguồn Video PC (cắt góc Mobile vẫn chỉnh riêng được)
                  </p>
                )}
                <label className="block text-xs">
                  <span className="font-medium text-muted">Tỷ lệ video Mobile</span>
                  <select
                    disabled={!canEdit}
                    value={activeSlide.mobileVideoAspect}
                    onChange={(e) =>
                      patchActiveSlide({
                        mobileVideoAspect: e.target.value as typeof activeSlide.mobileVideoAspect,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                  >
                    <option value="auto">Tự động</option>
                    <option value="9:16">9:16 (dọc, Reels/Shorts)</option>
                    <option value="4:5">4:5</option>
                    <option value="16:9">16:9 (ngang)</option>
                  </select>
                  <span className="mt-1 block text-[11px] text-muted">
                    Chọn đúng tỷ lệ video để khung Hero Mobile vừa khít, không hiện ảnh tĩnh phía sau.
                  </span>
                </label>
              </div>
            </div>

            <label className="block">
              <span className="text-muted">Bắt đầu hiển thị</span>
              <input type="datetime-local" disabled={!canEdit} value={toLocalDateTimeInput(activeSlide.startAt)} onChange={(e) => patchActiveSlide({ startAt: fromLocalDateTimeInput(e.target.value) })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            </label>
            <label className="block">
              <span className="text-muted">Kết thúc hiển thị</span>
              <input type="datetime-local" disabled={!canEdit} value={toLocalDateTimeInput(activeSlide.endAt)} onChange={(e) => patchActiveSlide({ endAt: fromLocalDateTimeInput(e.target.value) })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            </label>
          </div>

          <div className="space-y-3 border-t border-border pt-3">
            {(() => {
              const editingMob = frameTarget === "mobile";
              const pcMetrics = getFrameMetrics(activeSlide, frameMedia, "pc");
              const mobMetrics = getFrameMetrics(activeSlide, frameMedia, "mobile");
              const activeMetrics = editingMob ? mobMetrics : pcMetrics;
              const activeCrop = activeMetrics.crop;

              const setTargetScale = (val: number) =>
                patchActiveSlide(buildFramePatch(frameMedia, frameTarget, { scale: val }));
              const updateActiveCrop = (delta: Partial<FrameCropConfig>) =>
                patchActiveSlide(
                  buildFramePatch(frameMedia, frameTarget, {
                    crop: clampFrameCrop({ ...activeCrop, ...delta }),
                  }),
                );
              const resetTargetFrame = () =>
                patchActiveSlide(
                  buildFramePatch(frameMedia, frameTarget, { focalX: 50, focalY: 50, scale: 100 }),
                );
              const resetActiveCrop = () =>
                patchActiveSlide(
                  buildFramePatch(frameMedia, frameTarget, { crop: { ...DEFAULT_FRAME_CROP } }),
                );

              const pcPosterUrl = activeSlide.desktopMediaUrl || activeSlide.mobileMediaUrl;
              const mobPosterUrl = activeSlide.mobileMediaUrl || activeSlide.desktopMediaUrl;
              const pcVideoSource = resolveBannerVideo(activeSlide.videoUrl);
              const mobVideoUrlEffective = activeSlide.mobileVideoUrl || activeSlide.videoUrl;
              const mobVideoSource = resolveBannerVideo(mobVideoUrlEffective);
              const mobAspectResolved = resolveMobileVideoAspect({
                configured: activeSlide.mobileVideoAspect,
                source: mobVideoSource,
              });
              const mobileBoxAspectClass =
                frameMedia === "video"
                  ? mobAspectResolved === "9:16"
                    ? "aspect-[9/16] max-h-96 mx-auto w-full max-w-[216px]"
                    : mobAspectResolved === "16:9"
                      ? "aspect-video"
                      : "aspect-[4/5]"
                  : "aspect-[4/5]";

              const renderPreviewMedia = (
                target: FrameTarget,
                metrics: { focalX: number; focalY: number; scale: number; crop: FrameCropConfig },
                posterUrl: string,
                videoSource: ReturnType<typeof resolveBannerVideo>,
              ) => {
                const clipStyle = buildFrameClipStyle(metrics.crop);
                const focalStyle = buildFocalScaleStyle(metrics.focalX, metrics.focalY, metrics.scale);
                const isDirectVideo =
                  videoSource && (videoSource.kind === "mp4" || videoSource.kind === "hls");

                if (frameMedia === "video") {
                  if (isDirectVideo) {
                    return (
                      <div className="pointer-events-none absolute inset-0 overflow-hidden" style={clipStyle}>
                        <video
                          key={videoSource.src}
                          src={videoSource.src}
                          poster={posterUrl || undefined}
                          muted
                          loop
                          autoPlay
                          playsInline
                          className="pointer-events-none size-full object-cover transition-transform duration-75"
                          style={focalStyle}
                        />
                      </div>
                    );
                  }
                  return (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={clipStyle}>
                      {posterUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={posterUrl}
                          alt={`${target} video fallback`}
                          draggable={false}
                          className="pointer-events-none size-full object-cover opacity-80 transition-transform duration-75"
                          style={focalStyle}
                        />
                      ) : (
                        <div className="grid size-full place-items-center p-2 text-center text-[11px] text-muted">
                          {videoSource
                            ? `Video nhúng (${videoSource.kind}) — kéo để chỉnh tâm & crop`
                            : "Chưa chọn Video Banner — kéo để đặt sẵn khung"}
                        </div>
                      )}
                      {posterUrl && (
                        <span className="absolute right-1.5 top-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                          {videoSource ? `Video nhúng (${videoSource.kind})` : "Chưa có Video"}
                        </span>
                      )}
                    </div>
                  );
                }

                if (posterUrl) {
                  return (
                    <div className="pointer-events-none absolute inset-0 overflow-hidden" style={clipStyle}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={posterUrl}
                        alt={`${target} focal preview`}
                        draggable={false}
                        className="pointer-events-none size-full object-cover transition-transform duration-75"
                        style={focalStyle}
                      />
                    </div>
                  );
                }

                return (
                  <div className="grid size-full place-items-center p-2 text-center text-[11px] text-muted">
                    {target === "mobile" ? "Kéo chuột để chỉnh Mobile 4:5" : "Kéo chuột để chỉnh PC 16:9"}
                  </div>
                );
              };

              return (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-fg">Khung co &amp; cắt độc lập:</span>
                        <div className="inline-flex rounded-full border border-border bg-canvas p-0.5 text-[11px]">
                          {(
                            [
                              ["image", "Ảnh nền"],
                              ["video", "Video Banner"],
                            ] as const
                          ).map(([kind, label]) => (
                            <button
                              key={kind}
                              type="button"
                              onClick={() => setFrameMedia(kind)}
                              className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                                frameMedia === kind
                                  ? "bg-brand text-brand-fg"
                                  : "text-muted hover:text-fg"
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <div className="inline-flex rounded-full border border-border bg-canvas p-0.5 text-[11px]">
                          <button
                            type="button"
                            onClick={() => setFrameTarget("pc")}
                            className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                              !editingMob ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                            }`}
                          >
                            PC: {pcMetrics.scale}% ({pcMetrics.focalX}/{pcMetrics.focalY})
                          </button>
                          <button
                            type="button"
                            onClick={() => setFrameTarget("mobile")}
                            className={`rounded-full px-2.5 py-0.5 font-semibold transition ${
                              editingMob ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
                            }`}
                          >
                            Mobile: {mobMetrics.scale}% ({mobMetrics.focalX}/{mobMetrics.focalY})
                          </button>
                        </div>
                      </div>
                      <p className="text-[11px] text-muted">
                        Kéo 4 góc hoặc 4 cạnh trực tiếp trên từng khung PC hoặc Mobile (Ảnh nền và Video Banner chỉnh tách biệt hoàn toàn).
                      </p>
                    </div>
                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[75, 88, 100, 125].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setTargetScale(preset)}
                            className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                              activeMetrics.scale === preset
                                ? "border-brand bg-brand/20 text-brand"
                                : "border-border bg-chip text-fg hover:border-brand/40"
                            }`}
                          >
                            {preset}%
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={resetTargetFrame}
                          className="rounded-full border border-border bg-chip px-3 py-1 text-[11px] font-semibold text-fg hover:border-brand/40"
                        >
                          Đặt lại {editingMob ? "Mobile" : "PC"}
                        </button>
                      </div>
                    )}
                  </div>

                  {frameMedia === "video" && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas/55 px-3 py-2 text-[11px]">
                      {!activeSlide.mobileVideoUrl ? (
                        <span className="font-medium text-brand">
                          Đang dùng chung nguồn Video PC (cắt góc Mobile vẫn chỉnh riêng được)
                        </span>
                      ) : (
                        <>
                          <span className="text-muted">Mobile đang dùng video riêng.</span>
                          {canEdit && (
                            <button
                              type="button"
                              onClick={() => patchActiveSlide({ mobileVideoUrl: "" })}
                              className="rounded-full border border-border bg-chip px-2.5 py-0.5 font-semibold text-fg hover:border-brand/50"
                            >
                              Dùng chung Video PC
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  )}

                  {canEdit && (
                    <div className="flex items-center gap-3">
                      <span className="w-32 shrink-0 text-[11px] text-muted">
                        Co / Giãn ({frameMedia === "video" ? "Video" : "Ảnh"} · {editingMob ? "Mobile" : "PC"})
                      </span>
                      <input
                        type="range"
                        min={40}
                        max={220}
                        step={1}
                        value={activeMetrics.scale}
                        onChange={(e) => setTargetScale(Number(e.target.value))}
                        className="flex-1 accent-brand"
                      />
                      <span className="w-11 text-right font-mono text-[11px] font-semibold text-brand">
                        {activeMetrics.scale}%
                      </span>
                    </div>
                  )}

                  <div className="grid items-start gap-3 sm:grid-cols-[1.5fr_0.75fr]">
                    <div
                      ref={focalBoxRef}
                      onPointerDown={(e) => beginFrameDrag("pc", "move", e)}
                      onPointerMove={(e) => onFocalMove("pc", e)}
                      onPointerUp={onFocalUp}
                      onPointerCancel={onFocalUp}
                      className={`relative aspect-video cursor-move select-none overflow-hidden rounded-xl border bg-canvas touch-none ${
                        !editingMob ? "border-brand ring-1 ring-brand/40" : "border-border"
                      }`}
                    >
                      {renderPreviewMedia("pc", pcMetrics, pcPosterUrl, pcVideoSource)}
                      <FrameDragOverlay
                        focalX={pcMetrics.focalX}
                        focalY={pcMetrics.focalY}
                        scale={pcMetrics.scale}
                        onStartHandle={(h, e) => beginFrameDrag("pc", h, e)}
                      />
                      <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        PC {frameMedia === "video" ? "Video" : "Ảnh"} ({pcMetrics.scale}%)
                      </span>
                    </div>

                    <div
                      ref={mobileFocalBoxRef}
                      onPointerDown={(e) => beginFrameDrag("mobile", "move", e)}
                      onPointerMove={(e) => onFocalMove("mobile", e)}
                      onPointerUp={onFocalUp}
                      onPointerCancel={onFocalUp}
                      className={`relative ${mobileBoxAspectClass} cursor-move select-none overflow-hidden rounded-xl border bg-canvas touch-none ${
                        editingMob ? "border-brand ring-1 ring-brand/40" : "border-border"
                      }`}
                    >
                      {renderPreviewMedia("mobile", mobMetrics, mobPosterUrl, mobVideoSource)}
                      <FrameDragOverlay
                        focalX={mobMetrics.focalX}
                        focalY={mobMetrics.focalY}
                        scale={mobMetrics.scale}
                        onStartHandle={(h, e) => beginFrameDrag("mobile", h, e)}
                      />
                      <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white">
                        Mobile {frameMedia === "video" ? mobAspectResolved : "4:5"} ({mobMetrics.scale}%)
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5 rounded-xl border border-border bg-canvas/55 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-fg">
                        Cắt xén 4 cạnh &amp; Bo góc ({frameMedia === "video" ? "Video" : "Ảnh"} · {editingMob ? "Mobile" : "PC"})
                      </span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={resetActiveCrop}
                          className="rounded-full border border-border bg-chip px-2.5 py-1 text-[11px] font-semibold text-fg hover:border-brand/50"
                        >
                          Đặt lại cắt &amp; bo góc
                        </button>
                      )}
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-5">
                      {CROP_EDGE_FIELDS.map((edge) => (
                        <label key={edge.key} className="block">
                          <div className="flex items-center justify-between text-[11px] text-muted">
                            <span>{edge.label}</span>
                            <span className="font-mono font-semibold text-brand">{activeCrop[edge.key]}%</span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={40}
                            step={1}
                            disabled={!canEdit}
                            value={activeCrop[edge.key]}
                            onChange={(e) => updateActiveCrop({ [edge.key]: Number(e.target.value) })}
                            className="mt-1 w-full accent-[var(--brand)]"
                          />
                        </label>
                      ))}
                      <label className="block">
                        <div className="flex items-center justify-between text-[11px] text-muted">
                          <span>Bo góc</span>
                          <span className="font-mono font-semibold text-brand">{activeCrop.radius}px</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={64}
                          step={1}
                          disabled={!canEdit}
                          value={activeCrop.radius}
                          onChange={(e) => updateActiveCrop({ radius: Number(e.target.value) })}
                          className="mt-1 w-full accent-[var(--brand)]"
                        />
                      </label>
                    </div>
                  </div>
                </>
              );
            })()}
          </div>
        </section>
      )}
    </div>
  );
}

function FrameDragOverlay({
  focalX,
  focalY,
  scale,
  onStartHandle,
}: {
  focalX: number;
  focalY: number;
  scale: number;
  onStartHandle: (handle: FrameDragHandle, e: ReactPointerEvent<HTMLElement>) => void;
}) {
  const boxW = Math.min(92, Math.max(36, Math.round(scale * 0.88)));
  const boxH = Math.min(90, Math.max(36, Math.round(scale * 0.86)));
  const cx = Math.min(96 - boxW / 2, Math.max(boxW / 2 + 4, focalX));
  const cy = Math.min(95 - boxH / 2, Math.max(boxH / 2 + 5, focalY));
  return (
    <>
      <div
        onPointerDown={(e) => onStartHandle("move", e)}
        style={{
          width: `${boxW}%`,
          height: `${boxH}%`,
          left: `${cx}%`,
          top: `${cy}%`,
          transform: "translate(-50%, -50%)",
        }}
        className="absolute cursor-move border-2 border-dashed border-brand/90 bg-brand/5 shadow-[0_0_0_9999px_rgba(0,0,0,0.22)]"
      >
        <span onPointerDown={(e) => onStartHandle("nw", e)} title="Kéo góc trên-trái" className="absolute -left-2 -top-2 size-4 cursor-nwse-resize rounded-sm border-2 border-white bg-brand shadow" />
        <span onPointerDown={(e) => onStartHandle("ne", e)} title="Kéo góc trên-phải" className="absolute -right-2 -top-2 size-4 cursor-nesw-resize rounded-sm border-2 border-white bg-brand shadow" />
        <span onPointerDown={(e) => onStartHandle("sw", e)} title="Kéo góc dưới-trái" className="absolute -bottom-2 -left-2 size-4 cursor-nesw-resize rounded-sm border-2 border-white bg-brand shadow" />
        <span onPointerDown={(e) => onStartHandle("se", e)} title="Kéo góc dưới-phải" className="absolute -bottom-2 -right-2 size-4 cursor-nwse-resize rounded-sm border-2 border-white bg-brand shadow" />
        <span onPointerDown={(e) => onStartHandle("n", e)} title="Kéo cạnh trên" className="absolute -top-1.5 left-1/2 h-2.5 w-8 -translate-x-1/2 cursor-ns-resize rounded-full border border-white bg-brand shadow" />
        <span onPointerDown={(e) => onStartHandle("s", e)} title="Kéo cạnh dưới" className="absolute -bottom-1.5 left-1/2 h-2.5 w-8 -translate-x-1/2 cursor-ns-resize rounded-full border border-white bg-brand shadow" />
        <span onPointerDown={(e) => onStartHandle("w", e)} title="Kéo cạnh trái" className="absolute -left-1.5 top-1/2 h-8 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-full border border-white bg-brand shadow" />
        <span onPointerDown={(e) => onStartHandle("e", e)} title="Kéo cạnh phải" className="absolute -right-1.5 top-1/2 h-8 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-full border border-white bg-brand shadow" />
      </div>
      <span
        style={{ left: `${focalX}%`, top: `${focalY}%` }}
        className="pointer-events-none absolute -ml-2.5 -mt-2.5 grid size-5 place-items-center rounded-full border-2 border-white bg-brand/60 shadow-lg"
      >
        <span className="size-1.5 rounded-full bg-white" />
      </span>
    </>
  );
}

function AssetUrlField({ label, value, canEdit, onChange, onPick, onClear }: { label: string; value: string; canEdit: boolean; onChange: (val: string) => void; onPick: () => void; onClear?: () => void }) {
  return (
    <label className="block">
      <span className="text-muted">{label}</span>
      <div className="mt-1 flex gap-1.5">
        <input disabled={!canEdit} value={value} onChange={(e) => onChange(e.target.value)} placeholder="https://... hoặc /api/..." className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        {canEdit && (
          <button type="button" onClick={onPick} className="shrink-0 rounded-xl border border-border bg-chip px-2.5 py-2 font-semibold text-fg hover:border-brand/50">
            Thư viện
          </button>
        )}
        {onClear && (
          <button type="button" onClick={onClear} className="shrink-0 rounded-xl border border-border bg-canvas px-2.5 py-2 font-semibold text-muted hover:border-red-400/50 hover:text-red-300">
            Xoá
          </button>
        )}
      </div>
    </label>
  );
}

/** Kiem tra nhanh dinh dang URL video va xac minh tep /api/media/... bang HEAD request. */
function VideoUrlHealthBadge({ url }: { url: string }) {
  const trimmed = url.trim();
  const resolved = useMemo(() => resolveBannerVideo(trimmed), [trimmed]);
  const isLocalMedia = Boolean(resolved && resolved.src.startsWith("/api/media/"));
  const [probeResult, setProbeResult] = useState<{
    src: string;
    ok: boolean;
    status: number;
  } | null>(null);

  useEffect(() => {
    if (!isLocalMedia || !resolved) return;
    const targetSrc = resolved.src;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(targetSrc, {
        method: "HEAD",
        cache: "no-store",
        signal: controller.signal,
      })
        .then((res) => {
          if (!controller.signal.aborted) {
            setProbeResult({ src: targetSrc, ok: res.ok, status: res.status });
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setProbeResult({ src: targetSrc, ok: false, status: 0 });
          }
        });
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [isLocalMedia, resolved]);

  if (!trimmed) return null;
  if (!resolved) {
    return (
      <p className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300">
        URL video không hợp lệ — kiểm tra lại đường dẫn.
      </p>
    );
  }
  if (isLocalMedia) {
    const matched = probeResult?.src === resolved.src ? probeResult : null;
    if (!matched) {
      return (
        <p className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-chip px-2.5 py-1 text-[11px] text-muted">
          Đang kiểm tra tệp media...
        </p>
      );
    }
    if (matched.ok) {
      return (
        <p className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-300">
          Video hợp lệ ({matched.status || 200} · {resolved.kind.toUpperCase()})
        </p>
      );
    }
    return (
      <p className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-medium text-red-300">
        Lỗi video local (
        {matched.status === 404
          ? "404 Không tìm thấy tệp"
          : matched.status || "Không kết nối được"}
        )
      </p>
    );
  }
  if (trimmed.startsWith("http://")) {
    return (
      <p className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-300">
        Cảnh báo HTTP không mã hóa — nên dùng HTTPS để tránh bị chặn phát.
      </p>
    );
  }
  return (
    <p className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-medium text-sky-300">
      Định dạng hợp lệ ({resolved.kind})
    </p>
  );
}
