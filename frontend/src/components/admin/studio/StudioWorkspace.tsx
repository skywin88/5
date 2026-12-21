"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { relativeTime } from "@/lib/format";
import { HERO_STANDARD_FADE_LAYOUT_PATCH } from "@/lib/hero-frame";

import {
  AdminApiError,
  getAdsBundle,
  getAdminSiteConfig,
  getPublicSiteNotices,
  getStudioBundle,
  publishStudio,
  rollbackStudio,
  saveAdminAdultHero,
  saveAdminShortDramaStudio,
  saveStudioDraft,
} from "../shared/admin-api";
import {
  hasAdminPerm,
  type AdItem,
  type AdminAuthUser,
  type ArtworkMovieHint,
  type ArtworkSlotRole,
  type MediaAssetItem,
  type SiteConfig,
  type StudioBundle,
  type StudioConfig,
  type StudioSubTab,
  type SystemNotice,
} from "../shared/admin-types";
import {
  DEFAULT_STUDIO_CONFIG,
  normalizeAdultHeroConfig,
  normalizeAnimeHeroConfig,
  normalizeShortDramaHeroConfig,
  normalizeStudioConfig,
} from "../shared/studio-defaults";
import { AnimeStudioPanel } from "./AnimeStudioPanel";
import { AppearanceThemePanel } from "./AppearanceThemePanel";
import { HeroStudioEditor } from "./HeroStudioEditor";
import { LayoutThemeEditor } from "./LayoutThemeEditor";
import { LiveResponsivePreview } from "./LiveResponsivePreview";
import { MediaLibraryModal } from "./MediaLibraryModal";
import { SeasonalEffectsPanel } from "./SeasonalEffectsPanel";
import { Top10StudioPanel } from "./Top10StudioPanel";
import { WebIntroAdminPanel } from "../ads/WebIntroAdminPanel";

export type { StudioSubTab };

type MediaFolder =
  | "images/pc"
  | "images/mobile"
  | "images/logos"
  | "images/other"
  | "videos/pc"
  | "videos/mobile"
  | "subtitles";

interface MediaPickerState {
  title: string;
  acceptKind: "all" | "image" | "video";
  slotRole?: ArtworkSlotRole;
  targetFolder?: MediaFolder;
  movieHint?: ArtworkMovieHint;
  onSelectUrl: (url: string) => void;
}

export function StudioWorkspace({
  user,
  round,
  requestedSubTab,
  onSubTabChange,
  onNotify,
}: {
  user: AdminAuthUser;
  round: number;
  requestedSubTab?: StudioSubTab;
  onSubTabChange?: (subTab: StudioSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}) {
  const canViewStudio = hasAdminPerm(user, "studio", "view");
  const canViewIntro = canViewStudio || hasAdminPerm(user, "streaming", "view");
  const [localSubTab, setLocalSubTab] = useState<StudioSubTab>(
    requestedSubTab ?? (canViewStudio ? "hero" : "intro"),
  );
  const rawSubTab = requestedSubTab ?? localSubTab;
  const subTab: StudioSubTab =
    rawSubTab !== "intro" && !canViewStudio && canViewIntro ? "intro" : rawSubTab;
  const selectSubTab = useCallback(
    (next: StudioSubTab) => {
      setLocalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange],
  );
  const [bundle, setBundle] = useState<StudioBundle | null>(null);
  const [draft, setDraft] = useState<StudioConfig>(DEFAULT_STUDIO_CONFIG);
  const [site, setSite] = useState<SiteConfig | null>(null);
  const [notices, setNotices] = useState<SystemNotice[]>([]);
  const [ads, setAds] = useState<AdItem[]>([]);
  const [dirtyLocal, setDirtyLocal] = useState(false);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [animeSlideIndex, setAnimeSlideIndex] = useState(0);
  const [shortDramaSlideIndex, setShortDramaSlideIndex] = useState(0);
  const [adultSlideIndex, setAdultSlideIndex] = useState(0);
  const [publishNote, setPublishNote] = useState("");
  const [showRevisions, setShowRevisions] = useState(false);
  const [busyAction, setBusyAction] = useState<"draft" | "publish" | "rollback" | null>(null);
  const [mediaPicker, setMediaPicker] = useState<MediaPickerState | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canEdit = hasAdminPerm(user, "studio", "edit");
  const canUpload = hasAdminPerm(user, "studio", "create") || canEdit;
  const canDeleteMedia = hasAdminPerm(user, "studio", "delete");
  const canCreateNotice = hasAdminPerm(user, "users", "create");
  const canDeleteNotice = hasAdminPerm(user, "users", "delete");

  useEffect(() => {
    if (!dirtyLocal) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirtyLocal]);

  useEffect(() => {
    if (!canViewStudio) return;
    let cancelled = false;
    async function load() {
      try {
        const [studioData, siteData, noticeList, adsData] = await Promise.all([
          getStudioBundle(),
          getAdminSiteConfig().catch(() => null),
          getPublicSiteNotices().catch(() => []),
          getAdsBundle().catch(() => null),
        ]);
        if (cancelled) return;
        setBundle(studioData);
        setDraft(normalizeStudioConfig(studioData?.draft ?? studioData?.published));
        if (siteData) setSite(siteData);
        setNotices(noticeList);
        if (adsData?.items) setAds(adsData.items);
        setDirtyLocal(false);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được dữ liệu Hero Studio.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [canViewStudio, round]);

  const handleDraftChange = useCallback((next: StudioConfig) => {
    setDraft(next);
    setDirtyLocal(true);
  }, []);

  const handleSaveDraft = useCallback(async () => {
    if (!canEdit || busyAction) return;
    setBusyAction("draft");
    try {
      const updated = await saveStudioDraft(draft);
      setBundle(updated);
      setDraft(normalizeStudioConfig(updated.draft));
      setDirtyLocal(false);
      onNotify("ok", "Đã lưu bản nháp Studio.");
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được bản nháp.");
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canEdit, draft, onNotify]);

  const handlePublish = useCallback(async () => {
    if (!canEdit || busyAction) return;
    setBusyAction("publish");
    try {
      if (dirtyLocal) {
        await saveStudioDraft(draft);
      }
      const updated = await publishStudio(publishNote.trim() || undefined);
      setBundle(updated);
      setDraft(normalizeStudioConfig(updated.draft));
      setDirtyLocal(false);
      setPublishNote("");
      broadcastLiveConfigSync();
      onNotify("ok", `Đã xuất bản phiên bản v${updated.publishedVersion} ra trang chủ!`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Xuất bản thất bại.");
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canEdit, dirtyLocal, draft, onNotify, publishNote]);

  const handleRollback = useCallback(
    async (versionId: string, versionNumber: number) => {
      if (!canEdit || busyAction) return;
      setBusyAction("rollback");
      try {
        const updated = await rollbackStudio(versionId);
        setBundle(updated);
        setDraft(normalizeStudioConfig(updated.draft));
        setDirtyLocal(false);
        setShowRevisions(false);
        broadcastLiveConfigSync();
        onNotify("ok", `Đã khôi phục giao diện về bản v${versionNumber} & đồng bộ Live.`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Khôi phục phiên bản thất bại.");
      } finally {
        setBusyAction(null);
      }
    },
    [busyAction, canEdit, onNotify],
  );

  const handleDiscardToPublished = useCallback(() => {
    if (!bundle) return;
    const nextPublished = normalizeStudioConfig(bundle.published);
    const savedDraft = normalizeStudioConfig(bundle.draft);
    setDraft(nextPublished);
    setDirtyLocal(JSON.stringify(nextPublished) !== JSON.stringify(savedDraft));
    onNotify("ok", "Đã nạp lại trạng thái từ bản đang Live vào trình chỉnh sửa.");
  }, [bundle, onNotify]);

  const handleHeroChange = useCallback(
    (hero: StudioConfig["hero"]) => handleDraftChange({ ...draft, hero }),
    [draft, handleDraftChange],
  );

  const handleTop10Change = useCallback(
    (top10: NonNullable<StudioConfig["top10"]>) => handleDraftChange({ ...draft, top10 }),
    [draft, handleDraftChange],
  );

  const handleTop10Published = useCallback(
    (updated: StudioBundle) => {
      const serverDraft = normalizeStudioConfig(updated.draft);
      const nextDraft = dirtyLocal ? { ...draft, top10: serverDraft.top10 } : serverDraft;
      setBundle(updated);
      setDraft(nextDraft);
      setDirtyLocal(JSON.stringify(nextDraft) !== JSON.stringify(serverDraft));
    },
    [dirtyLocal, draft],
  );

  const handleAnimePublished = useCallback(
    (updated: StudioBundle) => {
      const serverDraft = normalizeStudioConfig(updated.draft);
      const nextDraft = dirtyLocal
        ? { ...draft, animeStudio: serverDraft.animeStudio }
        : serverDraft;
      setBundle(updated);
      setDraft(nextDraft);
      setDirtyLocal(JSON.stringify(nextDraft) !== JSON.stringify(serverDraft));
    },
    [dirtyLocal, draft],
  );

  const handleAnimeStudioChange = useCallback(
    (animeStudio: NonNullable<StudioConfig["animeStudio"]>) =>
      handleDraftChange({ ...draft, animeStudio }),
    [draft, handleDraftChange],
  );

  const shortDramaHero = useMemo(
    () => normalizeShortDramaHeroConfig(draft.shortDramaStudio),
    [draft.shortDramaStudio],
  );
  const adultHero = useMemo(
    () => normalizeAdultHeroConfig(draft.adultHero),
    [draft.adultHero],
  );

  const handleShortDramaEnabledChange = useCallback(
    (enabled: boolean) => {
      const currentShort = draft.shortDramaStudio ?? DEFAULT_STUDIO_CONFIG.shortDramaStudio!;
      handleDraftChange({
        ...draft,
        shortDramaStudio: {
          ...currentShort,
          enabled,
          heroSlides: shortDramaHero.slides,
          heroDisplayMode: shortDramaHero.displayMode,
          heroAutoplay: shortDramaHero.autoplay,
          heroMutedByDefault: shortDramaHero.mutedByDefault,
          heroLoop: shortDramaHero.loop,
          hero: shortDramaHero,
        },
      });
    },
    [draft, handleDraftChange, shortDramaHero],
  );

  const handleShortDramaHeroChange = useCallback(
    (hero: StudioConfig["hero"]) => {
      const currentShort = draft.shortDramaStudio ?? DEFAULT_STUDIO_CONFIG.shortDramaStudio!;
      handleDraftChange({
        ...draft,
        shortDramaStudio: {
          ...currentShort,
          enabled: currentShort.enabled ?? true,
          heroSlides: hero.slides,
          heroDisplayMode: hero.displayMode,
          heroAutoplay: hero.autoplay,
          heroMutedByDefault: hero.mutedByDefault,
          heroLoop: hero.loop,
          hero,
        },
      });
    },
    [draft, handleDraftChange],
  );

  const handleAdultHeroChange = useCallback(
    (nextAdultHero: StudioConfig["hero"]) => {
      handleDraftChange({ ...draft, adultHero: nextAdultHero });
    },
    [draft, handleDraftChange],
  );

  const handleApplyDefaultFadeAllHeroes = useCallback(() => {
    if (!canEdit) return;
    const applyPatch = (targetHero: StudioConfig["hero"]): StudioConfig["hero"] => ({
      ...targetHero,
      ...HERO_STANDARD_FADE_LAYOUT_PATCH,
    });
    const nextMainHero = applyPatch(draft.hero);
    const currentAnime = draft.animeStudio ?? DEFAULT_STUDIO_CONFIG.animeStudio!;
    const nextAnimeHero = applyPatch(normalizeAnimeHeroConfig(currentAnime));
    const currentShort = draft.shortDramaStudio ?? DEFAULT_STUDIO_CONFIG.shortDramaStudio!;
    const nextShortHero = applyPatch(shortDramaHero);
    const nextAdultHero = applyPatch(adultHero);

    handleDraftChange({
      ...draft,
      hero: nextMainHero,
      animeStudio: {
        ...currentAnime,
        heroSlides: nextAnimeHero.slides,
        heroDisplayMode: nextAnimeHero.displayMode,
        heroAutoplay: nextAnimeHero.autoplay,
        heroMutedByDefault: nextAnimeHero.mutedByDefault,
        heroLoop: nextAnimeHero.loop,
        hero: nextAnimeHero,
      },
      shortDramaStudio: {
        ...currentShort,
        enabled: currentShort.enabled ?? true,
        heroSlides: nextShortHero.slides,
        heroDisplayMode: nextShortHero.displayMode,
        heroAutoplay: nextShortHero.autoplay,
        heroMutedByDefault: nextShortHero.mutedByDefault,
        heroLoop: nextShortHero.loop,
        hero: nextShortHero,
      },
      adultHero: nextAdultHero,
    });
    onNotify(
      "ok",
      "Đã đồng bộ Fade & Bố cục mặc định chuẩn cho cả 4 Hero (Chính · Anime · Phim Ngắn · Phim 18+). Hãy bấm 'Xuất bản ngay' để áp dụng ra Web.",
    );
  }, [adultHero, canEdit, draft, handleDraftChange, onNotify, shortDramaHero]);

  const handlePublishShortDramaSection = useCallback(async () => {
    if (!canEdit || busyAction) return;
    setBusyAction("publish");
    try {
      const payload = {
        ...(draft.shortDramaStudio ?? DEFAULT_STUDIO_CONFIG.shortDramaStudio!),
        enabled: draft.shortDramaStudio?.enabled ?? true,
        heroSlides: shortDramaHero.slides,
        heroDisplayMode: shortDramaHero.displayMode,
        heroAutoplay: shortDramaHero.autoplay,
        heroMutedByDefault: shortDramaHero.mutedByDefault,
        heroLoop: shortDramaHero.loop,
        hero: shortDramaHero,
      };
      const updated = await saveAdminShortDramaStudio(payload);
      const serverDraft = normalizeStudioConfig(updated.draft);
      setBundle(updated);
      setDraft(serverDraft);
      setDirtyLocal(false);
      broadcastLiveConfigSync();
      onNotify("ok", `Đã lưu & xuất bản Phim Ngắn Studio (v${updated.publishedVersion}) ra Live!`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Xuất bản Phim Ngắn thất bại.");
    } finally {
      setBusyAction(null);
    }
  }, [busyAction, canEdit, draft.shortDramaStudio, onNotify, shortDramaHero]);

  const handlePublishAdultHeroSection = useCallback(async () => {
    if (!canEdit || busyAction) return;
    setBusyAction("publish");
    try {
      const updated = await saveAdminAdultHero(adultHero);
      const serverDraft = normalizeStudioConfig(updated.draft);
      setBundle(updated);
      setDraft(serverDraft);
      setDirtyLocal(false);
      broadcastLiveConfigSync();
      onNotify("ok", `Đã lưu & xuất bản HeroBanner Phim 18+ (v${updated.publishedVersion}) ra Live!`);
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Xuất bản HeroBanner Phim 18+ thất bại.",
      );
    } finally {
      setBusyAction(null);
    }
  }, [adultHero, busyAction, canEdit, onNotify]);

  const handleMediaSelect = useCallback(
    (asset: MediaAssetItem) => {
      mediaPicker?.onSelectUrl(asset.publicUrl);
    },
    [mediaPicker],
  );

  const closeMedia = useCallback(() => setMediaPicker(null), [setMediaPicker]);

  const previewConfig = useMemo<StudioConfig>(() => {
    if (subTab === "anime") {
      return { ...draft, hero: normalizeAnimeHeroConfig(draft.animeStudio) };
    }
    if (subTab === "short-drama") {
      return { ...draft, hero: shortDramaHero };
    }
    if (subTab === "adult-hero") {
      return { ...draft, hero: adultHero };
    }
    return draft;
  }, [adultHero, draft, shortDramaHero, subTab]);

  const previewSlideIndex =
    subTab === "anime"
      ? animeSlideIndex
      : subTab === "short-drama"
        ? shortDramaSlideIndex
        : subTab === "adult-hero"
          ? adultSlideIndex
          : activeSlideIndex;
  const setPreviewSlideIndex =
    subTab === "anime"
      ? setAnimeSlideIndex
      : subTab === "short-drama"
        ? setShortDramaSlideIndex
        : subTab === "adult-hero"
          ? setAdultSlideIndex
          : setActiveSlideIndex;
  const hasPendingChanges = dirtyLocal || Boolean(bundle?.hasUnpublishedChanges);
  const revisions = useMemo(() => bundle?.revisions ?? [], [bundle?.revisions]);

  if (subTab !== "intro" && error) {
    return (
      <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </p>
    );
  }

  if (subTab !== "intro" && !bundle) {
    return <div className="skeleton h-80 rounded-2xl" />;
  }

  return (
    <div className="space-y-5">
      {canViewStudio && bundle && (
      <div className="space-y-3 rounded-2xl border border-border bg-surface/90 p-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="rounded-full bg-brand/20 px-3 py-1 font-bold text-brand">
              Live: v{bundle.publishedVersion}
            </span>
            <span
              className={`rounded-full px-3 py-1 font-semibold ${
                hasPendingChanges
                  ? "border border-amber-400/50 bg-amber-500/15 text-amber-300"
                  : "border border-emerald-400/40 bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {dirtyLocal
                ? "Có thay đổi chưa xuất bản — hãy bấm 'Xuất bản ngay' để áp dụng ra web"
                : bundle.hasUnpublishedChanges
                  ? "Bản nháp chưa xuất bản ra web thật — bấm 'Xuất bản ngay'"
                  : "Đã đồng bộ 100% với trang chủ"}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setShowRevisions((v) => !v)} className="rounded-full border border-border bg-canvas px-3.5 py-2 font-semibold text-fg hover:border-brand/50">
              Lịch sử ({revisions.length})
            </button>
            {canEdit && (
              <>
                <button type="button" onClick={handleDiscardToPublished} className="rounded-full border border-border bg-chip px-3.5 py-2 font-semibold text-muted hover:text-fg">
                  Nạp từ bản Live
                </button>
                <button type="button" disabled={Boolean(busyAction)} onClick={() => void handleSaveDraft()} className="rounded-full border border-brand/50 bg-brand/15 px-4 py-2 font-bold text-brand hover:bg-brand/25 disabled:opacity-45">
                  {busyAction === "draft" ? "Đang lưu…" : "Lưu Nháp"}
                </button>
                <input value={publishNote} onChange={(e) => setPublishNote(e.target.value)} placeholder="Ghi chú phiên bản…" className="hidden w-40 rounded-full border border-border bg-canvas px-3 py-1.5 text-fg sm:block" />
                <button type="button" disabled={Boolean(busyAction)} onClick={() => void handlePublish()} className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg shadow-md shadow-brand/20 hover:brightness-110 disabled:opacity-45">
                  {busyAction === "publish" ? "Đang xuất bản…" : "Xuất bản ngay"}
                </button>
              </>
            )}
          </div>
        </div>

        {showRevisions && (
          <div className="max-h-56 space-y-1.5 overflow-y-auto border-t border-border pt-3">
            {revisions.length === 0 ? (
              <p className="text-muted">Chưa có lịch sử xuất bản trước đó.</p>
            ) : (
              revisions.map((rev) => (
                <div key={rev.versionId} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2">
                  <div>
                    <span className="font-bold text-fg">v{rev.versionNumber}</span>
                    <span className="mx-1.5 text-muted">·</span>
                    <span className="text-brand">{rev.actor}</span>
                    <span className="mx-1.5 text-muted">·</span>
                    <span className="text-muted">{relativeTime(rev.savedAt)}</span>
                    {rev.note && <p className="mt-0.5 text-[11px] text-muted">{rev.note}</p>}
                  </div>
                  {canEdit && (
                    <button type="button" disabled={Boolean(busyAction)} onClick={() => void handleRollback(rev.versionId, rev.versionNumber)} className="rounded-full border border-border bg-surface px-3 py-1 font-semibold text-fg hover:border-brand/50">
                      Khôi phục bản này
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </div>
      )}

      <div className="no-scrollbar flex flex-nowrap gap-2 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0">
        {(
          [
            ["hero", "Hero Banner"],
            ["intro", "Intro Cổng vào (/)"],
            ["top10", "Top 10"],
            ["anime", "Anime Studio"],
            ["short-drama", "Phim Ngắn Studio"],
            ["adult-hero", "HeroBanner Phim 18+"],
            ["appearance", "Ảnh nền & Chủ đề"],
            ["seasonal", "Hiệu ứng 4 mùa"],
            ["layout", "Bố cục trang chủ"],
            ["branding", "Thương hiệu & Bảo trì"],
          ] as const
        )
          .filter(([id]) => (id === "intro" ? canViewIntro : canViewStudio))
          .map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => selectSubTab(id)}
              className={`shrink-0 whitespace-nowrap rounded-full px-4 py-2 text-xs font-semibold transition ${
                subTab === id
                  ? "bg-brand text-brand-fg shadow-sm"
                  : "border border-border bg-surface text-muted hover:border-brand/40 hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
      </div>

      {subTab === "intro" ? (
        <WebIntroAdminPanel user={user} round={round} onNotify={onNotify} />
      ) : (
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.12fr)_minmax(420px,0.95fr)]">
        <div className="min-w-0">
          {subTab === "hero" ? (
            <HeroStudioEditor
              hero={draft.hero}
              activeSlideIndex={activeSlideIndex}
              canEdit={canEdit}
              onSelectSlideIndex={setActiveSlideIndex}
              onChange={handleHeroChange}
              onApplyDefaultFadeAllHeroes={handleApplyDefaultFadeAllHeroes}
              onOpenMedia={setMediaPicker}
              onNotify={onNotify}
            />
          ) : subTab === "top10" ? (
            <Top10StudioPanel
              top10={draft.top10 ?? DEFAULT_STUDIO_CONFIG.top10!}
              canEdit={canEdit}
              onChange={handleTop10Change}
              onPublished={handleTop10Published}
              onNotify={onNotify}
            />
          ) : subTab === "anime" ? (
            <AnimeStudioPanel
              animeStudio={draft.animeStudio ?? DEFAULT_STUDIO_CONFIG.animeStudio!}
              mainHeroConfig={draft.hero}
              activeSlideIndex={animeSlideIndex}
              canEdit={canEdit}
              onSelectSlideIndex={setAnimeSlideIndex}
              onChange={handleAnimeStudioChange}
              onPublished={handleAnimePublished}
              onOpenMedia={setMediaPicker}
              onNotify={onNotify}
            />
          ) : subTab === "short-drama" ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border bg-surface/80 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-fg">
                      Phim Ngắn Studio · /phim-ngan
                    </h3>
                    <p className="mt-0.5 text-muted">
                      Tuỳ chỉnh slide banner, độ mờ nền đen, chiều cao, nút CTA và video nền riêng cho trang Phim Ngắn.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3.5 py-2 font-semibold text-fg">
                      <input
                        type="checkbox"
                        disabled={!canEdit}
                        checked={draft.shortDramaStudio?.enabled ?? true}
                        onChange={(e) => handleShortDramaEnabledChange(e.target.checked)}
                      />
                      <span>Bật trang Phim Ngắn (/phim-ngan)</span>
                    </label>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void handlePublishShortDramaSection()}
                        className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg shadow-md shadow-brand/20 hover:brightness-110 disabled:opacity-45"
                      >
                        {busyAction === "publish" ? "Đang xuất bản…" : "Lưu & Xuất bản Phim Ngắn ngay"}
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <HeroStudioEditor
                hero={shortDramaHero}
                activeSlideIndex={shortDramaSlideIndex}
                canEdit={canEdit}
                syncSourceHero={draft.hero}
                syncSourceLabel="Hero Trang chủ"
                onSelectSlideIndex={setShortDramaSlideIndex}
                onChange={handleShortDramaHeroChange}
                onApplyDefaultFadeAllHeroes={handleApplyDefaultFadeAllHeroes}
                onOpenMedia={setMediaPicker}
                onNotify={onNotify}
              />
            </div>
          ) : subTab === "adult-hero" ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-border bg-surface/80 p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-fg">
                      HeroBanner Phim 18+ · /phim18
                    </h3>
                    <p className="mt-0.5 text-muted">
                      Cấu hình đầy đủ tương tự Hero Trang chủ (fade đen, sương mờ, độ cao PC/Mobile, vị trí chữ, slide/video riêng). Khi để trống slide, /phim18 tự dùng phim nổi bật R2.
                    </p>
                  </div>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => void handlePublishAdultHeroSection()}
                      className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg shadow-md shadow-brand/20 hover:brightness-110 disabled:opacity-45"
                    >
                      {busyAction === "publish" ? "Đang xuất bản…" : "Lưu & Xuất bản Hero Phim 18+ ngay"}
                    </button>
                  )}
                </div>
              </div>
              <HeroStudioEditor
                hero={adultHero}
                activeSlideIndex={adultSlideIndex}
                canEdit={canEdit}
                syncSourceHero={draft.hero}
                syncSourceLabel="Hero Trang chủ"
                onSelectSlideIndex={setAdultSlideIndex}
                onChange={handleAdultHeroChange}
                onApplyDefaultFadeAllHeroes={handleApplyDefaultFadeAllHeroes}
                onOpenMedia={setMediaPicker}
                onNotify={onNotify}
              />
            </div>
          ) : subTab === "appearance" ? (
            <AppearanceThemePanel
              config={draft}
              site={site}
              canEditStudio={canEdit}
              onChangeConfig={handleDraftChange}
              onSiteChange={setSite}
              onOpenMedia={setMediaPicker}
            />
          ) : subTab === "seasonal" ? (
            <SeasonalEffectsPanel
              config={draft}
              canEditStudio={canEdit}
              onChangeConfig={handleDraftChange}
            />
          ) : (
            <LayoutThemeEditor
              mode={subTab}
              config={draft}
              site={site}
              notices={notices}
              ads={ads}
              canEditStudio={canEdit}
              canCreateNotice={canCreateNotice}
              canDeleteNotice={canDeleteNotice}
              onChangeConfig={handleDraftChange}
              onSiteChange={setSite}
              onNoticesChange={setNotices}
              onOpenMedia={setMediaPicker}
              onNotify={onNotify}
            />
          )}
        </div>

        <aside className="xl:sticky xl:top-20">
          <LiveResponsivePreview
            config={previewConfig}
            site={site}
            ads={ads}
            activeSlideIndex={previewSlideIndex}
            onSelectSlideIndex={setPreviewSlideIndex}
          />
        </aside>
      </div>
      )}

      <MediaLibraryModal
        open={Boolean(mediaPicker)}
        acceptKind={mediaPicker?.acceptKind ?? "all"}
        slotRole={mediaPicker?.slotRole}
        targetFolder={mediaPicker?.targetFolder}
        movieHint={mediaPicker?.movieHint}
        title={mediaPicker?.title ?? "Thư viện Media"}
        canUpload={canUpload}
        canDelete={canDeleteMedia}
        onClose={closeMedia}
        onSelect={handleMediaSelect}
        onNotify={onNotify}
      />
    </div>
  );
}
