"use client";

import { useCallback, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SearchIcon, TrashIcon } from "@/components/ui/icons";

import {
  AdminApiError,
  saveAdminAnimeStudio,
  searchAdminMovies,
} from "../shared/admin-api";
import type {
  AnimeSchedulePin,
  AnimeSeasonCode,
  AnimeStudioConfig,
  ArtworkMovieHint,
  ArtworkSlotRole,
  HeroStudioConfig,
  SearchMovieItem,
  StudioBundle,
  Top10PinItem,
} from "../shared/admin-types";
import { PROVIDER_OPTIONS } from "../shared/cms-streaming-types";
import { normalizeAnimeHeroConfig } from "../shared/studio-defaults";
import { HeroStudioEditor } from "./HeroStudioEditor";

type MediaFolder =
  | "images/pc"
  | "images/mobile"
  | "images/logos"
  | "images/other"
  | "videos/pc"
  | "videos/mobile"
  | "subtitles";

interface MediaPickerOptions {
  title: string;
  acceptKind: "all" | "image" | "video";
  slotRole?: ArtworkSlotRole;
  targetFolder?: MediaFolder;
  movieHint?: ArtworkMovieHint;
  onSelectUrl: (url: string) => void;
}

interface AnimeStudioPanelProps {
  animeStudio: AnimeStudioConfig;
  mainHeroConfig?: HeroStudioConfig | null;
  activeSlideIndex: number;
  canEdit: boolean;
  onSelectSlideIndex: (index: number) => void;
  onChange: (next: AnimeStudioConfig) => void;
  onPublished: (bundle: StudioBundle) => void;
  onOpenMedia: (req: MediaPickerOptions) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const SEASON_OPTIONS: Array<{ value: AnimeSeasonCode; label: string }> = [
  { value: "WINTER", label: "Mùa Đông (Winter)" },
  { value: "SPRING", label: "Mùa Xuân (Spring)" },
  { value: "SUMMER", label: "Mùa Hạ (Summer)" },
  { value: "FALL", label: "Mùa Thu (Fall)" },
];

const DAY_OPTIONS = [
  { value: 1, label: "Thứ 2" },
  { value: 2, label: "Thứ 3" },
  { value: 3, label: "Thứ 4" },
  { value: 4, label: "Thứ 5" },
  { value: 5, label: "Thứ 6" },
  { value: 6, label: "Thứ 7" },
  { value: 7, label: "Chủ nhật" },
];

/**
 * Module quan tri rieng cho trang /anime:
 * - Cau hinh Hero Anime rieng, Mua mac dinh (Seasonal), Ghim Top Trending va Lich chieu thu cong.
 */
export function AnimeStudioPanel({
  animeStudio,
  mainHeroConfig,
  activeSlideIndex,
  canEdit,
  onSelectSlideIndex,
  onChange,
  onPublished,
  onOpenMedia,
  onNotify,
}: AnimeStudioPanelProps) {
  const [provider, setProvider] = useState("kkphim");
  const [keyword, setKeyword] = useState("");
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<SearchMovieItem[]>([]);
  const [saving, setSaving] = useState(false);

  const [newDay, setNewDay] = useState(1);
  const [newTime, setNewTime] = useState("20:00");
  const [newTitle, setNewTitle] = useState("");
  const [newEp, setNewEp] = useState("Tập mới");
  const [newSlug, setNewSlug] = useState("");

  const animeHero = useMemo(() => normalizeAnimeHeroConfig(animeStudio), [animeStudio]);

  const patch = useCallback(
    (delta: Partial<AnimeStudioConfig>) => {
      onChange({ ...animeStudio, ...delta });
    },
    [animeStudio, onChange],
  );

  const handleHeroChange = useCallback(
    (nextHero: HeroStudioConfig) => {
      onChange({
        ...animeStudio,
        hero: nextHero,
        heroSlides: nextHero.slides,
        heroDisplayMode: nextHero.displayMode,
        heroAutoplay: nextHero.autoplay,
        heroMutedByDefault: nextHero.mutedByDefault,
        heroLoop: nextHero.loop,
      });
    },
    [animeStudio, onChange],
  );

  const handleSearch = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      if (searching) return;
      setSearching(true);
      try {
        const list = await searchAdminMovies(provider, keyword);
        setResults(list);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tìm được Anime.");
      } finally {
        setSearching(false);
      }
    },
    [keyword, onNotify, provider, searching],
  );

  const addTrendingPin = useCallback(
    (movie: SearchMovieItem) => {
      if (animeStudio.pinnedTrending.length >= 10) {
        onNotify("err", "Tối đa 10 phim ghim BXH Trending.");
        return;
      }
      if (animeStudio.pinnedTrending.some((p) => p.provider === movie.provider && p.slug === movie.slug)) {
        onNotify("err", `"${movie.name}" đã nằm trong ghim Trending.`);
        return;
      }
      const next: Top10PinItem = {
        rank: animeStudio.pinnedTrending.length + 1,
        provider: movie.provider,
        slug: movie.slug,
        enabled: true,
        customNote: movie.year ? `${movie.year}` : "",
        pinnedAt: new Date().toISOString(),
      };
      patch({ pinnedTrending: [...animeStudio.pinnedTrending, next] });
    },
    [animeStudio.pinnedTrending, onNotify, patch],
  );

  const addSchedule = useCallback(() => {
    const cleanTitle = newTitle.trim();
    if (!cleanTitle) {
      onNotify("err", "Vui lòng nhập tên Anime cho lịch chiếu.");
      return;
    }
    const pin: AnimeSchedulePin = {
      id: `anisch-${Date.now()}`,
      dayOfWeek: newDay,
      timeHHmm: /^\d{2}:\d{2}$/.test(newTime) ? newTime : "20:00",
      title: cleanTitle,
      episodeLabel: newEp.trim() || "Tập mới",
      provider: newSlug.trim() ? provider : "",
      slug: newSlug.trim(),
      posterUrl: "",
      score: "",
    };
    patch({ customSchedules: [...animeStudio.customSchedules, pin] });
    setNewTitle("");
    setNewSlug("");
  }, [animeStudio.customSchedules, newDay, newEp, newSlug, newTime, newTitle, onNotify, patch, provider]);

  const handlePublish = useCallback(async () => {
    if (!canEdit || saving) return;
    setSaving(true);
    try {
      const updated = await saveAdminAnimeStudio(animeStudio);
      onPublished(updated);
      broadcastLiveConfigSync();
      const verSuffix = updated?.publishedVersion ? ` (v${updated.publishedVersion})` : "";
      onNotify("ok", `Đã lưu & xuất bản cấu hình trang Anime${verSuffix} ra Live!`);
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không xuất bản được Anime Studio.");
    } finally {
      setSaving(false);
    }
  }, [animeStudio, canEdit, onNotify, onPublished, saving]);

  return (
    <div className="space-y-5 text-xs">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-fg">Quản lý Trang Anime Chuyên Biệt (/anime)</h2>
            <p className="mt-0.5 text-muted">
              Điều khiển Hero Banner Anime, Mùa mặc định, ghim Top Trending và lịch chiếu tuỳ chỉnh.
            </p>
          </div>
          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={() => void handlePublish()}
              className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg shadow-md shadow-brand/20 hover:brightness-110 disabled:opacity-45"
            >
              {saving ? "Đang xuất bản…" : "Lưu & Xuất bản Anime ngay"}
            </button>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3.5 py-2.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={animeStudio.enabled}
              onChange={(e) => patch({ enabled: e.target.checked })}
            />
            Bật trang Anime chuyên biệt
          </label>
          <label className="block">
            <span className="text-muted">Mùa Anime mặc định</span>
            <select
              disabled={!canEdit}
              value={animeStudio.featuredSeason}
              onChange={(e) => patch({ featuredSeason: e.target.value as AnimeSeasonCode })}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              {SEASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt.label}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="text-muted">Năm phát hành mặc định</span>
            <input
              type="number"
              min={2000}
              max={2100}
              disabled={!canEdit}
              value={animeStudio.featuredYear}
              onChange={(e) => patch({ featuredYear: Number(e.target.value) || 2026 })}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>
        </div>
      </section>

      <HeroStudioEditor
        hero={animeHero}
        activeSlideIndex={activeSlideIndex}
        canEdit={canEdit}
        syncSourceHero={mainHeroConfig}
        syncSourceLabel="Hero Trang chủ"
        onSelectSlideIndex={onSelectSlideIndex}
        onChange={handleHeroChange}
        onOpenMedia={onOpenMedia}
        onNotify={onNotify}
      />

      <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
        <h3 className="text-xs font-bold uppercase tracking-wide text-muted">
          Ghim BXH Top Trending Anime ({animeStudio.pinnedTrending.length}/10)
        </h3>
        <form onSubmit={(e) => void handleSearch(e)} className="flex flex-wrap gap-2">
          <select
            value={provider}
            onChange={(e) => setProvider(e.target.value)}
            className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          >
            {PROVIDER_OPTIONS.map((p) => (
              <option key={p.value} value={p.value}>{p.label}</option>
            ))}
          </select>
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="Tìm Anime để ghim vào BXH Top Trending…"
            className="min-w-[200px] flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
          <button
            type="submit"
            disabled={searching}
            className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-chip px-4 py-2 font-semibold text-fg hover:border-brand/50"
          >
            <SearchIcon width={14} height={14} />
            {searching ? "Đang tìm…" : "Tìm phim"}
          </button>
        </form>

        {results.length > 0 && (
          <div className="grid max-h-48 gap-2 overflow-y-auto pt-1 sm:grid-cols-2">
            {results.slice(0, 12).map((item) => (
              <div
                key={`${item.provider}:${item.slug}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-fg">{item.name}</p>
                  <p className="truncate text-[11px] text-muted">{item.slug}</p>
                </div>
                <button
                  type="button"
                  disabled={!canEdit}
                  onClick={() => addTrendingPin(item)}
                  className="shrink-0 rounded-lg border border-border bg-surface px-2.5 py-1 font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
                >
                  + Ghim BXH
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 pt-1">
          {animeStudio.pinnedTrending.map((p, idx) => (
            <div
              key={`${p.provider}:${p.slug}`}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2"
            >
              <span className="truncate font-semibold text-fg">
                #{idx + 1} · {p.provider}:{p.slug}
              </span>
              {canEdit && (
                <button
                  type="button"
                  aria-label="Gỡ khỏi BXH Anime"
                  onClick={() =>
                    patch({
                      pinnedTrending: animeStudio.pinnedTrending
                        .filter((_, i) => i !== idx)
                        .map((x, k) => ({ ...x, rank: k + 1 })),
                    })
                  }
                  className="rounded-lg p-1.5 text-red-400 hover:bg-red-500/15"
                >
                  <TrashIcon width={14} height={14} />
                </button>
              )}
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
        <h3 className="text-xs font-bold uppercase tracking-wide text-muted">
          Lịch chiếu Anime tuỳ chỉnh (bổ sung cùng lịch tự động AniList/Jikan)
        </h3>
        <div className="grid gap-2 sm:grid-cols-[110px_90px_1fr_110px_1fr_auto]">
          <select
            value={newDay}
            onChange={(e) => setNewDay(Number(e.target.value))}
            className="rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg"
          >
            {DAY_OPTIONS.map((d) => (
              <option key={d.value} value={d.value}>{d.label}</option>
            ))}
          </select>
          <input
            value={newTime}
            onChange={(e) => setNewTime(e.target.value)}
            placeholder="20:00"
            className="rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg"
          />
          <input
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="Tên Anime..."
            className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
          <input
            value={newEp}
            onChange={(e) => setNewEp(e.target.value)}
            placeholder="Tập 12"
            className="rounded-xl border border-border bg-canvas px-2.5 py-2 text-fg"
          />
          <input
            value={newSlug}
            onChange={(e) => setNewSlug(e.target.value)}
            placeholder="Slug phim (tuỳ chọn)"
            className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          />
          <button
            type="button"
            disabled={!canEdit}
            onClick={addSchedule}
            className="rounded-xl bg-brand/20 px-3.5 py-2 font-bold text-brand hover:bg-brand/30 disabled:opacity-45"
          >
            + Thêm lịch
          </button>
        </div>

        {animeStudio.customSchedules.length > 0 && (
          <div className="space-y-1.5 pt-1">
            {animeStudio.customSchedules.map((sch, idx) => (
              <div
                key={sch.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/70 px-3 py-2"
              >
                <span className="truncate text-fg">
                  <strong>{DAY_OPTIONS.find((d) => d.value === sch.dayOfWeek)?.label} · {sch.timeHHmm}</strong>{" "}
                  — {sch.title} ({sch.episodeLabel})
                </span>
                {canEdit && (
                  <button
                    type="button"
                    aria-label="Xoá lịch"
                    onClick={() =>
                      patch({
                        customSchedules: animeStudio.customSchedules.filter((_, i) => i !== idx),
                      })
                    }
                    className="rounded-lg p-1 text-red-400 hover:bg-red-500/15"
                  >
                    <TrashIcon width={14} height={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
