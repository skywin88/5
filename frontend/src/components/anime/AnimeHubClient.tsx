"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { AnimeSearchBar } from "@/components/anime/AnimeSearchBar";
import { HeroBanner } from "@/components/movie/HeroBanner";
import { MovieCard } from "@/components/movie/MovieCard";
import { MovieCarousel } from "@/components/movie/MovieCarousel";
import { PosterMarqueeBackdrop } from "@/components/movie/PosterMarqueeBackdrop";
import { Thumb } from "@/components/movie/Thumb";
import { ScrollRevealHeading } from "@/components/ui/ScrollRevealHeading";
import { CloseIcon, SearchIcon } from "@/components/ui/icons";
import type {
  AnimeDaySchedule,
  AnimeHubPayload,
  AnimeRankItem,
  AnimeScheduleItem,
  SeasonalAnimeCard,
} from "@/lib/anime-types";
import { movieInfoHref } from "@/lib/movie-routes";
import { DEFAULT_STUDIO, type AnimeSeasonCode } from "@/lib/studio-types";
import type { MovieSummary, ProviderCode, Taxonomy } from "@/lib/types";

export type {
  AnimeDaySchedule,
  AnimeHubPayload,
  AnimeRankItem,
  AnimeScheduleItem,
  SeasonalAnimeCard,
};

const SEASON_TABS: Array<{ id: AnimeSeasonCode; label: string }> = [
  { id: "WINTER", label: "Đông" },
  { id: "SPRING", label: "Xuân" },
  { id: "SUMMER", label: "Hạ" },
  { id: "FALL", label: "Thu" },
];

type RankTab = "trending" | "rating" | "seasonal";
type SeasonalViewMode = "auto" | "playable" | "upcoming";

function seasonalCardToMovieSummary(item: SeasonalAnimeCard, fallbackYear: number): MovieSummary {
  const provider = (item.watchProvider || "meophim.com") as ProviderCode;
  const voteAverage =
    typeof item.scorePercent === "number" && item.scorePercent > 0
      ? Number((item.scorePercent / 10).toFixed(1))
      : null;

  return {
    id: item.id,
    slug: item.watchSlug || item.id,
    name: item.title,
    originName: item.originTitle,
    posterUrl: item.coverUrl,
    thumbUrl: item.bannerUrl || item.coverUrl,
    year: item.year ?? fallbackYear,
    type: item.format === "MOVIE" ? "single" : "hoathinh",
    quality: item.quality || "FHD",
    lang: item.lang || "Vietsub",
    time: null,
    episodeCurrent: item.episodes ? `${item.episodes} tập` : "Đang cập nhật",
    categories: [],
    countries: [],
    tmdb: voteAverage
      ? {
          id: item.id,
          type: item.format === "MOVIE" ? "movie" : "tv",
          season: null,
          voteAverage,
          voteCount: null,
        }
      : null,
    imdb: null,
    provider,
    modifiedAt: item.modifiedAt ?? null,
  };
}

function normalizeVi(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .trim();
}

function toCategorySlug(raw: string): string {
  return normalizeVi(raw)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function itemHref(provider: string | null | undefined, slug: string | null | undefined, title: string): string {
  if (slug) return movieInfoHref(slug, provider || "meophim.com");
  return `/tim-kiem?keyword=${encodeURIComponent(title)}`;
}

function rankAccentClass(rank: number): string {
  if (rank === 1) return "text-[#FF4D6D]";
  if (rank === 2) return "text-[#22D3EE]";
  if (rank === 3) return "text-[#F59E0B]";
  return "text-white/45";
}

const WEEKDAY_INDEX_MAP: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

function defaultDayIndex(): number {
  try {
    const weekday = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Ho_Chi_Minh",
      weekday: "short",
    }).format(new Date());
    const mapped = WEEKDAY_INDEX_MAP[weekday];
    if (mapped) return mapped;
  } catch {
    // Fallback neu moi truong thieu du lieu timezone.
  }
  const jsDay = new Date().getDay();
  return jsDay === 0 ? 7 : jsDay;
}

/**
 * Trang Anime Chuyen Biet ("Obsidian Night & Electric Tori"):
 * - Hero Banner Anime dong bo TMDB Title Logo PNG
 * - Bo cuc 2 cot: 6 tang Anime ben trai + Sticky Top Trending & Lich chieu 7 ngay ben phai
 */
export function AnimeHubClient({
  initialHub,
  categories = [],
}: {
  initialHub: AnimeHubPayload;
  categories?: Taxonomy[];
}) {
  const categorySlugByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const cat of categories) {
      if (cat?.name && cat?.slug) {
        map.set(normalizeVi(cat.name), cat.slug);
      }
    }
    return map;
  }, [categories]);
  const { studio, configVersion, nowMs } = useSiteRuntime();
  const [hub, setHub] = useState<AnimeHubPayload>(initialHub);
  const [selectedSeason, setSelectedSeason] = useState<AnimeSeasonCode>(initialHub.featuredSeason);
  const [selectedYear, setSelectedYear] = useState<number>(initialHub.featuredYear);
  const [loadingSeason, setLoadingSeason] = useState(false);
  const [seasonalMode, setSeasonalMode] = useState<SeasonalViewMode>("auto");
  const [selectedUpcoming, setSelectedUpcoming] = useState<SeasonalAnimeCard | null>(null);
  const [rankTab, setRankTab] = useState<RankTab>("trending");
  const [activeDay, setActiveDay] = useState<number>(defaultDayIndex);

  const hubAbortRef = useRef<AbortController | null>(null);

  const loadHub = useCallback(async (season: AnimeSeasonCode, year: number) => {
    hubAbortRef.current?.abort();
    const controller = new AbortController();
    hubAbortRef.current = controller;
    setLoadingSeason(true);
    try {
      const res = await fetch(`/api/anime/hub?season=${season}&year=${year}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      if (!res.ok) return;
      const body = (await res.json()) as { data?: AnimeHubPayload };
      if (!controller.signal.aborted && body?.data) setHub(body.data);
    } catch {
      // Giu du lieu hien tai neu upstream tam cham hoac da bi huy boi luot chon moi
    } finally {
      if (hubAbortRef.current === controller) {
        setLoadingSeason(false);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      hubAbortRef.current?.abort();
    };
  }, []);

  const syncedVersionRef = useRef(configVersion);

  useEffect(() => {
    if (configVersion <= 0 || configVersion <= syncedVersionRef.current) return;
    syncedVersionRef.current = configVersion;
    let cancelled = false;
    async function syncLive() {
      try {
        const res = await fetch(
          `/api/anime/hub?season=${selectedSeason}&year=${selectedYear}`,
          { cache: "no-store" },
        );
        if (!res.ok) return;
        const body = (await res.json()) as { data?: AnimeHubPayload };
        if (!cancelled && body?.data) setHub(body.data);
      } catch {
        // Bo qua khi tam mat ket noi
      }
    }
    void syncLive();
    return () => {
      cancelled = true;
    };
  }, [configVersion, selectedSeason, selectedYear]);

  const animeHeroStudio = useMemo(() => {
    const studioHero = studio.animeStudio?.hero;
    const baseHero = studioHero ?? hub.hero ?? DEFAULT_STUDIO.hero;
    const rawSlides =
      studioHero?.slides && studioHero.slides.length > 0
        ? studioHero.slides
        : hub.heroSlides && hub.heroSlides.length > 0
          ? hub.heroSlides
          : baseHero.slides ?? [];
    return {
      ...DEFAULT_STUDIO.hero,
      ...baseHero,
      displayMode: (studio.animeStudio?.heroDisplayMode ??
        baseHero.displayMode ??
        hub.heroDisplayMode ??
        "slider") as "slider" | "static" | "video",
      autoplay:
        studio.animeStudio?.heroAutoplay ?? baseHero.autoplay ?? hub.heroAutoplay ?? true,
      mutedByDefault:
        studio.animeStudio?.heroMutedByDefault ??
        baseHero.mutedByDefault ??
        hub.heroMutedByDefault ??
        true,
      loop: studio.animeStudio?.heroLoop ?? baseHero.loop ?? hub.heroLoop ?? true,
      slides: rawSlides,
    };
  }, [
    hub.hero,
    hub.heroAutoplay,
    hub.heroDisplayMode,
    hub.heroLoop,
    hub.heroMutedByDefault,
    hub.heroSlides,
    studio.animeStudio,
  ]);

  const heroFallbackMovies = useMemo<Array<MovieSummary & { content?: string | null }>>(() => {
    const pool = hub.topRatedMovies.length > 0 ? hub.topRatedMovies : hub.latestUpdated;
    const details = Array.isArray(hub.heroDetails) ? hub.heroDetails : [];
    if (details.length === 0) return pool;
    const seen = new Set(details.map((d) => `${d.provider}:${d.slug}`));
    return [...details, ...pool.filter((m) => !seen.has(`${m.provider}:${m.slug}`))];
  }, [hub.heroDetails, hub.topRatedMovies, hub.latestUpdated]);

  const suggestedSearchMovies = useMemo<MovieSummary[]>(() => {
    const combined = [
      ...(hub.heroDetails ?? []),
      ...hub.trendingMovies,
      ...hub.latestUpdated,
    ];
    const seen = new Set<string>();
    const list: MovieSummary[] = [];
    for (const item of combined) {
      if (!item?.slug) continue;
      const key = `${(item.provider || "meophim.com").toLowerCase()}:${item.slug}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(item);
      if (list.length >= 10) break;
    }
    return list;
  }, [hub.heroDetails, hub.trendingMovies, hub.latestUpdated]);

  const activeRankItems =
    rankTab === "rating"
      ? hub.rankRating
      : rankTab === "seasonal"
        ? hub.rankSeasonal
        : hub.rankTrending;

  const activeDaySchedule = useMemo(
    () => hub.weeklySchedule.find((d) => d.dayOfWeek === activeDay) ?? hub.weeklySchedule[0],
    [hub.weeklySchedule, activeDay],
  );

  const yearOptions = useMemo(
    () => [initialHub.featuredYear, initialHub.featuredYear - 1],
    [initialHub.featuredYear],
  );

  const handleSeasonClick = useCallback(
    (nextSeason: AnimeSeasonCode, nextYear: number) => {
      setSelectedSeason(nextSeason);
      setSelectedYear(nextYear);
      setSeasonalMode("auto");
      setSelectedUpcoming(null);
      void loadHub(nextSeason, nextYear);
    },
    [loadHub],
  );

  useEffect(() => {
    if (!selectedUpcoming) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedUpcoming(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedUpcoming]);

  const playableSeasonal = useMemo(
    () => hub.seasonalItems.filter((item) => Boolean(item.watchSlug)),
    [hub.seasonalItems],
  );

  const upcomingSeasonal = useMemo(
    () => hub.seasonalItems.filter((item) => !item.watchSlug),
    [hub.seasonalItems],
  );

  const activeSeasonalTab =
    seasonalMode === "auto"
      ? playableSeasonal.length > 0
        ? "playable"
        : "upcoming"
      : seasonalMode;

  const nowEpoch = nowMs > 0 ? Math.floor(nowMs / 1000) : 0;

  const marqueePosters = useMemo(() => {
    const pool = [
      ...hub.trendingMovies,
      ...hub.topRatedMovies,
      ...hub.latestUpdated,
      ...heroFallbackMovies,
    ];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of pool) {
      const url = (item?.posterUrl || item?.thumbUrl || "").trim();
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push(url);
      if (out.length >= 10) break;
    }
    return out;
  }, [heroFallbackMovies, hub.latestUpdated, hub.topRatedMovies, hub.trendingMovies]);

  return (
    <div className="min-h-dvh w-full overflow-x-clip bg-canvas text-fg">
      {hub.heroSlides.length > 0 && (
        <HeroBanner
          slides={heroFallbackMovies}
          studioOverride={animeHeroStudio}
        />
      )}

      <div className="relative z-10 bg-canvas pt-6 sm:pt-8">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-[radial-gradient(ellipse_at_top_left,rgba(255,77,109,0.08),transparent_52%),radial-gradient(ellipse_at_top_right,rgba(34,211,238,0.05),transparent_48%)]"
        style={{
          maskImage: "linear-gradient(to bottom, transparent 0%, #000 96px, transparent 100%)",
          WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, #000 96px, transparent 100%)",
        }}
      />
      <div className="relative mx-auto max-w-[1680px] overflow-x-clip px-4 pb-8 sm:px-6 md:pl-20 md:pr-6 lg:pl-24 lg:pr-8">
        <section className="relative mb-6 overflow-hidden rounded-2xl border border-border bg-surface/85 px-5 py-6 sm:px-7 sm:py-7">
          <PosterMarqueeBackdrop
            images={marqueePosters}
            durationSec={44}
            opacityClassName="opacity-30"
          />
          <div className="relative z-10 max-w-2xl">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/30 bg-sky-500/10 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-300">
              <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-sky-400" />
              Không Gian Anime Tuyển Chọn
            </span>
            <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-fg sm:text-3xl">
              Cập nhật tập mới &amp; <span className="text-brand">lịch chiếu theo mùa</span>
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Theo dõi anime thịnh hành, điểm đánh giá cao và đồng bộ lịch phát sóng AniList trực
              tiếp trên VuaPhim.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2.5">
              <a
                href="#anime-theo-mua"
                className="motion-btn inline-flex h-9 items-center rounded-full bg-brand px-4 text-xs font-bold text-brand-fg hover:brightness-105"
              >
                Xem lịch mùa {SEASON_TABS.find((t) => t.id === selectedSeason)?.label ?? selectedSeason}
              </a>
              <Link
                href="/duyet?type=hoat-hinh"
                className="motion-btn inline-flex h-9 items-center rounded-full border border-border bg-surface/90 px-4 text-xs font-semibold text-fg hover:border-sky-400/50 hover:text-sky-300"
              >
                Mở kho lọc Anime
              </Link>
            </div>
          </div>
        </section>

        <AnimeSearchBar suggestedMovies={suggestedSearchMovies} />
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_336px] xl:grid-cols-[minmax(0,1fr)_360px] xl:gap-10">
          <main className="min-w-0 space-y-10 overflow-hidden">
            {hub.latestUpdated.length > 0 && (
              <MovieCarousel
                title="Anime mới cập nhật"
                subtitle="Tập mới phát sóng & vietsub cập nhật liên tục"
                href="/danh-sach/hoat-hinh"
                movies={hub.latestUpdated}
                variant="portrait"
                contained
              />
            )}

            {hub.trendingMovies.length > 0 && (
              <MovieCarousel
                title="Đang thịnh hành"
                subtitle="Được cộng đồng Anime xem nhiều nhất tuần"
                href="/kham-pha"
                movies={hub.trendingMovies}
                variant="portrait"
                contained
              />
            )}

            {hub.topRatedMovies.length > 0 && (
              <MovieCarousel
                title="Top Anime đánh giá cao"
                subtitle="Điểm số nổi bật trên TMDB & IMDb"
                href="/danh-sach/hoat-hinh"
                movies={hub.topRatedMovies}
                variant="featured-portrait"
                numbered
                contained
              />
            )}

            <section id="anime-theo-mua" className="scroll-mt-20 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ScrollRevealHeading>
                  <div className="flex items-center gap-3">
                    <span aria-hidden="true" className="h-5 w-1 rounded-full bg-brand" />
                    <div>
                      <h2 className="text-lg font-extrabold tracking-tight text-fg sm:text-xl">
                        Anime mùa {SEASON_TABS.find((t) => t.id === selectedSeason)?.label ?? selectedSeason}{" "}
                        <span className="text-brand">{selectedYear}</span>
                      </h2>
                      <p className="text-xs text-muted">
                        Liên kết lịch mùa AniList/Jikan và phát trực tiếp từ kho VuaPhim
                      </p>
                    </div>
                  </div>
                </ScrollRevealHeading>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center rounded-full border border-border bg-surface p-0.5">
                    <button
                      type="button"
                      onClick={() => setSeasonalMode("playable")}
                      className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                        activeSeasonalTab === "playable"
                          ? "bg-brand text-brand-fg shadow-sm"
                          : "text-muted hover:text-fg"
                      }`}
                    >
                      Xem ngay ({playableSeasonal.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setSeasonalMode("upcoming")}
                      className={`rounded-full px-3 py-1 text-xs font-bold transition ${
                        activeSeasonalTab === "upcoming"
                          ? "bg-brand text-brand-fg shadow-sm"
                          : "text-muted hover:text-fg"
                      }`}
                    >
                      Sắp chiếu (AniList) ({upcomingSeasonal.length})
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {SEASON_TABS.map((s) => {
                      const active = selectedSeason === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handleSeasonClick(s.id, selectedYear)}
                          className={`motion-btn rounded-full border px-3.5 py-1.5 text-xs font-bold ${
                            active
                              ? "border-brand bg-brand text-brand-fg shadow"
                              : "border-border bg-chip text-muted hover:border-brand/45 hover:bg-chip-hover hover:text-fg"
                          }`}
                        >
                          {s.label}
                        </button>
                      );
                    })}
                    <select
                      aria-label="Chọn năm mùa Anime"
                      value={selectedYear}
                      onChange={(e) => handleSeasonClick(selectedSeason, Number(e.target.value))}
                      className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-bold text-fg outline-none focus:border-brand"
                    >
                      {yearOptions.map((y) => (
                        <option key={y} value={y}>{y}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {activeSeasonalTab === "playable" ? (
                playableSeasonal.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-border bg-surface/50 px-6 py-10 text-center">
                    <p className="text-sm font-semibold text-fg">
                      Chưa có bộ Anime nào của mùa này sẵn sàng phát ngay trong kho
                    </p>
                    <p className="mt-1 text-xs text-muted">
                      Bạn có thể chuyển sang danh sách Sắp chiếu (AniList) để xem thông tin lịch phát sóng.
                    </p>
                    {upcomingSeasonal.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setSeasonalMode("upcoming")}
                        className="mt-3 rounded-full bg-brand px-4 py-1.5 text-xs font-bold text-brand-fg"
                      >
                        Xem danh sách Sắp chiếu ({upcomingSeasonal.length})
                      </button>
                    )}
                  </div>
                ) : (
                  <div
                    className={`grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 transition-opacity ${
                      loadingSeason ? "opacity-55" : "opacity-100"
                    }`}
                  >
                    {playableSeasonal.slice(0, 12).map((item) => (
                      <MovieCard
                        key={item.id}
                        movie={seasonalCardToMovieSummary(item, selectedYear)}
                        provider={item.watchProvider || "meophim.com"}
                        variant="portrait"
                      />
                    ))}
                  </div>
                )
              ) : upcomingSeasonal.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-border bg-surface/50 px-6 py-10 text-center">
                  <p className="text-sm font-semibold text-fg">
                    Không có mục Sắp chiếu nào chưa phát hành trong mùa này
                  </p>
                </div>
              ) : (
                <div
                  className={`grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 transition-opacity ${
                    loadingSeason ? "opacity-55" : "opacity-100"
                  }`}
                >
                  {upcomingSeasonal.slice(0, 12).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedUpcoming(item)}
                      className="motion-card group relative flex min-w-0 flex-col overflow-hidden rounded-[var(--ux-radius-card,0.5rem)] border border-border bg-surface text-left hover:border-brand/55 hover:shadow-xl hover:shadow-black/45"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden bg-surface-strong">
                        <Thumb
                          src={item.coverUrl}
                          fallbackSrc={item.bannerUrl}
                          expectedAspect="portrait"
                          alt={item.title}
                          sizes="(max-width: 640px) 45vw, 180px"
                          className="h-full w-full object-cover transition duration-500 group-hover:scale-105"
                        />
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                        <span className="absolute left-2 top-2 rounded-md border border-white/15 bg-black/82 px-1.5 py-0.5 text-[10px] font-bold uppercase text-white">
                          {item.format || "TV"}
                        </span>
                        {item.scorePercent !== null && (
                          <span className="absolute right-2 top-2 rounded-md bg-black/82 px-1.5 py-0.5 text-[11px] font-bold text-brand">
                            ★ {(item.scorePercent / 10).toFixed(1)}
                          </span>
                        )}
                        <span className="absolute bottom-2 right-2 rounded-md border border-brand/35 bg-black/85 px-2 py-0.5 text-[10px] font-semibold text-brand">
                          Sắp chiếu
                        </span>
                      </div>

                      <div className="flex min-w-0 flex-1 flex-col justify-between p-2.5">
                        <h3 className="line-clamp-2-title text-sm font-semibold leading-5 text-fg transition-colors group-hover:text-brand">
                          {item.title}
                        </h3>
                        <p className="mt-1 truncate text-[11px] text-muted">
                          {item.episodes ? `${item.episodes} tập` : item.originTitle || "AniList"}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {hub.animeMovies.length > 0 && (
              <MovieCarousel
                title="Anime Movie"
                subtitle="Phim điện ảnh hoạt hình chiếu rạp đặc sắc"
                href="/danh-sach/phim-le"
                movies={hub.animeMovies}
                variant="portrait"
                contained
              />
            )}

            <section className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#101420]/85 p-5">
              <ScrollRevealHeading>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-extrabold text-white">
                    Duyệt Anime theo thể loại
                  </h2>
                  <Link
                    href="/duyet?type=hoat-hinh"
                    className="text-xs font-semibold text-[#22D3EE] hover:underline"
                  >
                    Mở kho lọc đầy đủ →
                  </Link>
                </div>
              </ScrollRevealHeading>
              <div className="flex flex-wrap gap-2">
                {hub.genres.map((genre) => {
                  const slug = categorySlugByName.get(normalizeVi(genre)) ?? toCategorySlug(genre);
                  return (
                    <Link
                      key={genre}
                      href={`/duyet?type=hoat-hinh&category=${encodeURIComponent(slug)}`}
                      className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-white/85 transition hover:border-sky-400/70 hover:bg-sky-500/15 hover:text-white"
                    >
                      {genre}
                    </Link>
                  );
                })}
              </div>
            </section>
          </main>

          <aside className="min-w-0 w-full space-y-6 overflow-hidden lg:sticky lg:top-20">
            <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101420]/95 shadow-xl shadow-black/40">
              <div className="border-b border-white/[0.08] px-4 pb-0 pt-4">
                <ScrollRevealHeading>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold uppercase tracking-wide text-white">
                      Top Trending
                    </h2>
                    <span className="h-1.5 w-1.5 rounded-full bg-[#FF4D6D] shadow-[0_0_8px_#FF4D6D]" />
                  </div>
                </ScrollRevealHeading>

                <div className="mt-3 grid grid-cols-3 gap-1 text-[11px] font-bold">
                  {(
                    [
                      ["trending", "THỊNH HÀNH"],
                      ["rating", "ĐÁNH GIÁ"],
                      ["seasonal", "MÙA NÀY"],
                    ] as const
                  ).map(([id, label]) => {
                    const active = rankTab === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setRankTab(id)}
                        className={`border-b-2 pb-2.5 text-center transition ${
                          active
                            ? "border-[#FF4D6D] text-white"
                            : "border-transparent text-muted hover:text-white"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <ol className="divide-y divide-white/[0.05] p-2">
                {activeRankItems.map((item) => {
                  const target = itemHref(item.watchProvider, item.watchSlug, item.title);
                  return (
                    <li key={`${rankTab}-${item.id}`}>
                      <Link
                        href={target}
                        className="group relative flex items-center gap-3 overflow-hidden rounded-xl px-2.5 py-2.5 transition hover:bg-white/[0.05]"
                      >
                        {item.backdropUrl && (
                          /* eslint-disable-next-line @next/next/no-img-element */
                          <img
                            src={item.backdropUrl}
                            alt=""
                            loading="lazy"
                            className="pointer-events-none absolute inset-y-0 right-0 h-full w-3/5 object-cover opacity-20 transition duration-300 group-hover:opacity-35 [mask-image:linear-gradient(to_left,black,transparent)]"
                          />
                        )}
                        <span
                          className={`relative z-10 w-7 shrink-0 text-center text-xl font-black italic tabular-nums ${rankAccentClass(
                            item.rank,
                          )}`}
                        >
                          {item.rank}
                        </span>
                        <div className="relative z-10 min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white group-hover:text-[#22D3EE]">
                            {item.title}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                            {item.scoreLabel && (
                              <span className="font-semibold text-[#F59E0B]">★ {item.scoreLabel}</span>
                            )}
                            <span>{item.format}</span>
                            {item.episodeLabel && <span>· {item.episodeLabel}</span>}
                            {item.watchSlug && (
                              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-300">
                                Có sẵn
                              </span>
                            )}
                          </div>
                        </div>
                      </Link>
                    </li>
                  );
                })}
              </ol>
            </section>

            <section className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101420]/95 shadow-xl shadow-black/40">
              <div className="border-b border-white/[0.08] p-4 pb-3">
                <ScrollRevealHeading>
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-extrabold uppercase tracking-wide text-white">
                      Lịch chiếu tuần
                    </h2>
                    <span className="text-[11px] font-semibold text-[#22D3EE]">GMT+7</span>
                  </div>
                </ScrollRevealHeading>

                <div className="mt-3 grid grid-cols-7 gap-1">
                  {hub.weeklySchedule.map((day) => {
                    const active = day.dayOfWeek === (activeDaySchedule?.dayOfWeek ?? activeDay);
                    return (
                      <button
                        key={day.dayOfWeek}
                        type="button"
                        onClick={() => setActiveDay(day.dayOfWeek)}
                        className={`rounded-lg py-1.5 text-center text-[11px] font-bold transition ${
                          active
                            ? "bg-[#22D3EE] text-[#090B10] shadow-sm shadow-[#22D3EE]/35"
                            : "bg-white/[0.04] text-muted hover:bg-white/[0.08] hover:text-white"
                        }`}
                      >
                        {day.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="max-h-[440px] divide-y divide-white/[0.05] overflow-y-auto p-2">
                {!activeDaySchedule || activeDaySchedule.items.length === 0 ? (
                  <p className="p-4 text-center text-xs text-muted">
                    Chưa có lịch phát sóng cho ngày này.
                  </p>
                ) : (
                  activeDaySchedule.items.map((slot) => {
                    const target = itemHref(slot.watchProvider, slot.watchSlug, slot.title);
                    const deltaSec = nowEpoch > 0 && slot.airingAtEpochSec > 0 ? slot.airingAtEpochSec - nowEpoch : 0;
                    const etaLabel =
                      nowEpoch > 0 && slot.airingAtEpochSec > 0
                        ? deltaSec > 0
                          ? `Còn ${Math.max(1, Math.floor(deltaSec / 3600))}h${Math.floor((deltaSec % 3600) / 60)}p`
                          : "Đã lên sóng"
                        : null;
                    return (
                      <Link
                        key={slot.id}
                        href={target}
                        className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 transition hover:bg-white/[0.05]"
                      >
                        <span className="w-11 shrink-0 rounded-md bg-white/[0.06] py-1 text-center text-[11px] font-bold tabular-nums text-[#22D3EE]">
                          {slot.timeHHmm}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-white">
                            {slot.title}
                          </p>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted">
                            <span>{slot.episodeLabel}</span>
                            {slot.scoreLabel && <span className="text-[#F59E0B]">★ {slot.scoreLabel}</span>}
                            {etaLabel && <span className="text-[#FF4D6D]">{etaLabel}</span>}
                            {slot.watchSlug && (
                              <span className="rounded bg-sky-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-300">
                                Xem ngay
                              </span>
                            )}
                          </div>
                        </div>
                      </Link>
                    );
                  })
                )}
              </div>
            </section>
          </aside>
        </div>
      </div>
      </div>

      {/* Modal thong tin Anime sap chieu (chua phat hanh tren kho phim) */}
      {selectedUpcoming && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <button
            type="button"
            aria-label="Đóng thông tin Anime"
            onClick={() => setSelectedUpcoming(null)}
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label={selectedUpcoming.title}
            className="relative z-10 w-full max-w-lg overflow-hidden rounded-3xl border border-border bg-surface p-5 shadow-2xl sm:p-6"
          >
            <button
              type="button"
              onClick={() => setSelectedUpcoming(null)}
              aria-label="Đóng"
              className="absolute right-4 top-4 grid size-9 place-items-center rounded-full bg-chip text-fg transition hover:bg-chip-hover"
            >
              <CloseIcon width={16} height={16} />
            </button>

            <div className="flex flex-col gap-4 sm:flex-row">
              <div className="relative aspect-[2/3] w-32 shrink-0 overflow-hidden rounded-2xl border border-border bg-canvas sm:w-36">
                <Thumb
                  src={selectedUpcoming.coverUrl}
                  fallbackSrc={selectedUpcoming.bannerUrl}
                  expectedAspect="portrait"
                  alt={selectedUpcoming.title}
                  sizes="160px"
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="min-w-0 flex-1 pr-6">
                <span className="inline-flex rounded-full border border-brand/35 bg-brand/15 px-2.5 py-0.5 text-[11px] font-bold text-brand">
                  Chưa phát hành trên kho phim
                </span>
                <h3 className="mt-2 text-lg font-extrabold leading-snug text-fg">
                  {selectedUpcoming.title}
                </h3>
                {selectedUpcoming.originTitle && (
                  <p className="mt-1 text-xs text-muted">{selectedUpcoming.originTitle}</p>
                )}

                <div className="mt-3 flex flex-wrap gap-2 text-xs">
                  <span className="rounded-full border border-border bg-chip px-2.5 py-1 font-semibold text-fg">
                    {selectedUpcoming.format || "TV"}
                  </span>
                  <span className="rounded-full border border-border bg-chip px-2.5 py-1 text-muted">
                    {selectedUpcoming.episodes
                      ? `${selectedUpcoming.episodes} tập`
                      : "Chưa công bố số tập"}
                  </span>
                  {selectedUpcoming.scorePercent !== null && (
                    <span className="rounded-full border border-brand/30 bg-brand/10 px-2.5 py-1 font-bold text-brand">
                      ★ {(selectedUpcoming.scorePercent / 10).toFixed(1)}
                    </span>
                  )}
                </div>

                <p className="mt-3 text-xs leading-relaxed text-muted">
                  Tác phẩm này đang theo lịch mùa AniList và chưa có tập phát trực tiếp trên kho VuaPhim.
                </p>

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <Link
                    href={`/tim-kiem?keyword=${encodeURIComponent(selectedUpcoming.title)}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg transition hover:border-brand/50 hover:text-brand"
                  >
                    <SearchIcon width={14} height={14} />
                    <span>Tìm thử trong kho</span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setSelectedUpcoming(null)}
                    className="h-9 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg transition hover:brightness-110"
                  >
                    Đóng
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
