"use client";

import {
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Film,
  Flame,
  Radio,
  Search,
  Shuffle,
  Sparkles,
  Trophy,
  Upload,
  Users,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";

import { InlineAdRow, PlacementSlot } from "@/components/ads/PlacementSlot";
import {
  DEFAULT_STUDIO,
  useOptionalSiteRuntime,
  type HeroSlideItem,
  type HeroStudioConfig,
} from "@/components/ads/SiteRuntimeProvider";
import { AdultVideoCard, formatDurationClock } from "@/components/adult/AdultVideoCard";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { HeroBanner, type HeroSlide } from "@/components/movie/HeroBanner";
import { PosterMarqueeBackdrop } from "@/components/movie/PosterMarqueeBackdrop";
import { ScrambleLabel } from "@/components/ui/ScrambleLabel";
import { AdultApiError, getAdultHub, listAdultCatalog } from "@/lib/adult-api";
import type { AdultHubData, AdultVideoItem } from "@/lib/adult-types";
import { usePublicAdultConfig } from "@/lib/use-adult-public-config";

const CATALOG_PAGE_SIZE = 12;
const RECOMMENDED_COUNT = 8;

function resolveAdultVideoHref(video: AdultVideoItem): string {
  return video.type === "REELS"
    ? `/phim18/clip-ngan?slug=${encodeURIComponent(video.slug)}`
    : `/phim18/xem/${encodeURIComponent(video.slug)}`;
}

function resolveQualityTag(video: AdultVideoItem): string {
  if (video.height >= 2160) return "4K";
  if (video.height >= 1080) return "FHD";
  if (video.height >= 720) return "HD";
  return "18+";
}

function shuffleVideos(list: AdultVideoItem[]): AdultVideoItem[] {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function dedupeVideos(hub: AdultHubData): AdultVideoItem[] {
  const seen = new Set<string>();
  const out: AdultVideoItem[] = [];
  const sources = [hub.latest, hub.movies, hub.hentai, hub.topToday, hub.reels, hub.featured];
  for (const list of sources) {
    for (const item of list ?? []) {
      const key = String(item.id || item.slug);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

function buildPageNumbers(current: number, total: number): Array<number | "ellipsis"> {
  if (total <= 7) {
    return Array.from({ length: total }, (_, idx) => idx + 1);
  }
  const pages: Array<number | "ellipsis"> = [1];
  const start = Math.max(2, current - 1);
  const end = Math.min(total - 1, current + 1);
  if (start > 2) pages.push("ellipsis");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("ellipsis");
  pages.push(total);
  return pages;
}

function mapVideoToHeroSlide(video: AdultVideoItem): HeroSlide {
  const poster = video.thumbUrl || video.posterUrl || null;
  const durationLabel = video.durationSec > 0 ? formatDurationClock(video.durationSec) : null;
  const typeLabel =
    video.type === "HENTAI" ? "Hentai" : video.type === "REELS" ? "Reels" : "Video 18+";

  return {
    id: String(video.id),
    slug: video.slug,
    name: video.title,
    originName: video.uploaderHandle
      ? `@${video.uploaderHandle}`
      : video.uploaderName || "VuaPhimX",
    posterUrl: video.posterUrl || poster,
    thumbUrl: poster,
    year: video.publishedAt ? new Date(video.publishedAt).getFullYear() : null,
    type: video.type,
    quality: resolveQualityTag(video),
    lang: typeLabel,
    time: durationLabel,
    episodeCurrent: durationLabel,
    categories: [],
    countries: [],
    tmdb: null,
    imdb: null,
    provider: "vuaphimx",
    modifiedAt: video.updatedAt || video.publishedAt || null,
    content: video.description || null,
  };
}

function mapVideoToStudioSlide(video: AdultVideoItem, idx: number): HeroSlideItem {
  const href = resolveAdultVideoHref(video);
  const desktopMedia = video.thumbUrl || video.posterUrl || "";
  const mobileMedia = video.posterUrl || video.thumbUrl || "";
  const durationLabel = video.durationSec > 0 ? formatDurationClock(video.durationSec) : "";
  const typeLabel =
    video.type === "HENTAI" ? "Hentai" : video.type === "REELS" ? "Reels" : "18+";

  return {
    id: `vuaphimx-${video.id}`,
    title: video.title,
    subtitle: video.uploaderHandle
      ? `@${video.uploaderHandle}`
      : video.uploaderName || "VuaPhimX Tuyển Chọn",
    originName: video.uploaderHandle
      ? `@${video.uploaderHandle}`
      : video.uploaderName || "VuaPhimX",
    description: video.description || "",
    provider: "vuaphimx",
    // De trong slug tren HeroSlideItem tranh goi API logo TMDB cong khai va tranh SaveButton luu nham ra thu vien chinh.
    slug: "",
    desktopMediaUrl: desktopMedia,
    mobileMediaUrl: mobileMedia,
    desktopThumb: desktopMedia,
    mobileThumb: mobileMedia,
    videoUrl: video.previewUrl || "",
    mobileVideoUrl: video.previewUrl || "",
    mobileVideoAspect: video.type === "REELS" ? "9:16" : "auto",
    titleLogoUrl: "",
    watchUrl: href,
    detailUrl: href,
    badgeText: idx === 0 ? "Tuyển chọn VuaPhimX" : `Nổi bật #${idx + 1}`,
    quality: resolveQualityTag(video),
    lang: typeLabel,
    year: video.publishedAt ? new Date(video.publishedAt).getFullYear() : null,
    episodeCurrent: durationLabel || undefined,
    focalX: 50,
    focalY: 45,
    mediaScale: 100,
    enabled: true,
    startAt: null,
    endAt: null,
    order: idx,
  };
}

export default function AdultHomePage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialPage = Math.max(1, Number.parseInt(searchParams.get("page") ?? "1", 10) || 1);

  const publicConfig = usePublicAdultConfig();
  const runtime = useOptionalSiteRuntime();
  const configVersion = runtime?.configVersion ?? 0;
  const [hub, setHub] = useState<AdultHubData | null>(null);
  const [recommended, setRecommended] = useState<AdultVideoItem[]>([]);
  const [liveWatching, setLiveWatching] = useState<AdultVideoItem[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [hubError, setHubError] = useState<{ code: string; message: string } | null>(null);
  const [searchTerm, setSearchTerm] = useState("");

  const [catalogPage, setCatalogPage] = useState(initialPage);
  const [catalogItems, setCatalogItems] = useState<AdultVideoItem[]>([]);
  const [catalogTotalPages, setCatalogTotalPages] = useState(1);
  const [catalogLoading, setCatalogLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const data = await getAdultHub();
        if (!cancelled) {
          setHubError(null);
          setHub(data);
          // Tron ngau nhien phia client sau khi tai du lieu de tranh lech SSR/hydration.
          setRecommended(shuffleVideos(dedupeVideos(data)).slice(0, RECOMMENDED_COUNT));
        }
      } catch (err) {
        if (!cancelled) {
          const code = err instanceof AdultApiError ? err.code : "ERROR";
          const message =
            err instanceof AdultApiError
              ? err.message
              : "Không tải được dữ liệu kho phim 18+. Vui lòng thử lại.";
          setHubError({ code, message });
          // Giu du lieu cu khi tai lai truc tiep bi loi tam thoi.
          setHub(
            (prev) =>
              prev ?? {
                featured: [],
                nowWatching: [],
                topToday: [],
                reels: [],
                movies: [],
                hentai: [],
                latest: [],
                categories: [],
              },
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [configVersion]);

  useEffect(() => {
    let cancelled = false;
    async function loadCatalog() {
      try {
        const res = await listAdultCatalog({
          sort: "latest",
          page: catalogPage,
          size: CATALOG_PAGE_SIZE,
        });
        if (cancelled) return;
        setCatalogItems(res.items);
        setCatalogTotalPages(Math.max(1, res.totalPages));
      } catch {
        if (!cancelled) setCatalogItems([]);
      } finally {
        if (!cancelled) setCatalogLoading(false);
      }
    }
    void loadCatalog();
    return () => {
      cancelled = true;
    };
  }, [catalogPage, configVersion]);

  const handleCatalogPageChange = useCallback((nextPage: number) => {
    setCatalogLoading(true);
    setCatalogPage(nextPage);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (nextPage <= 1) url.searchParams.delete("page");
      else url.searchParams.set("page", String(nextPage));
      window.history.replaceState(null, "", url.toString());
      document.getElementById("kham-pha-tat-ca")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, []);

  const handleSearchSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const q = searchTerm.trim();
      router.push(q ? `/phim18/tim-kiem?q=${encodeURIComponent(q)}` : "/phim18/tim-kiem");
    },
    [router, searchTerm],
  );

  const handleReshuffle = useCallback(() => {
    if (!hub) return;
    setRecommended(shuffleVideos(dedupeVideos(hub)).slice(0, RECOMMENDED_COUNT));
  }, [hub]);

  const flags = useMemo(() => {
    return {
      reelsEnabled: hub?.flags?.reelsEnabled ?? publicConfig.reelsEnabled ?? true,
      moviesEnabled: hub?.flags?.moviesEnabled ?? publicConfig.moviesEnabled ?? true,
      hentaiEnabled: hub?.flags?.hentaiEnabled ?? publicConfig.hentaiEnabled ?? true,
      roomsEnabled: hub?.flags?.roomsEnabled ?? publicConfig.roomsEnabled ?? true,
      communityEnabled: hub?.flags?.communityEnabled ?? publicConfig.communityEnabled ?? true,
      leaderboardEnabled: hub?.flags?.leaderboardEnabled ?? publicConfig.leaderboardEnabled ?? true,
      nowWatchingEnabled: hub?.flags?.nowWatchingEnabled ?? publicConfig.nowWatchingEnabled ?? true,
      topTodayEnabled: hub?.flags?.topTodayEnabled ?? publicConfig.topTodayEnabled ?? true,
    };
  }, [hub?.flags, publicConfig]);

  // Ket noi SSE thoi gian thuc cho muc "Dang duoc xem" khi feature flag duoc bat.
  useEffect(() => {
    if (!flags.nowWatchingEnabled || typeof EventSource === "undefined") return;
    const es = new EventSource("/api/adult/events");
    const parseVideoList = (raw: unknown): AdultVideoItem[] | null => {
      if (!Array.isArray(raw)) return null;
      return raw as AdultVideoItem[];
    };
    const onSnapshot = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as { nowWatching?: unknown };
        const items = parseVideoList(parsed?.nowWatching);
        if (items) setLiveWatching(items);
      } catch {
        // Bo qua goi SSE sai dinh dang.
      }
    };
    const onNowWatching = (event: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(event.data) as { items?: unknown } | unknown[];
        const items = Array.isArray(parsed)
          ? parseVideoList(parsed)
          : parseVideoList(parsed?.items);
        if (items) setLiveWatching(items);
      } catch {
        // Bo qua goi SSE sai dinh dang.
      }
    };
    es.addEventListener("snapshot", onSnapshot as EventListener);
    es.addEventListener("now-watching", onNowWatching as EventListener);
    es.addEventListener("now_watching", onNowWatching as EventListener);
    es.onmessage = onNowWatching;
    es.onerror = () => {
      es.close();
    };
    return () => {
      es.close();
    };
  }, [flags.nowWatchingEnabled]);

  const featuredList = useMemo(
    () => (hub?.featured?.length ? hub.featured : hub?.latest?.slice(0, 6) ?? []),
    [hub],
  );

  const heroSlides = useMemo<HeroSlide[]>(
    () => featuredList.map(mapVideoToHeroSlide),
    [featuredList],
  );

  const baseHeroConfig = runtime?.studio.adultHero ?? runtime?.studio.hero ?? DEFAULT_STUDIO.hero;
  const heroStudioOverride = useMemo<HeroStudioConfig>(() => {
    const fallbackSlides = featuredList.map((video, idx) => mapVideoToStudioSlide(video, idx));
    return {
      ...baseHeroConfig,
      slides: baseHeroConfig.slides.length > 0 ? baseHeroConfig.slides : fallbackSlides,
    };
  }, [baseHeroConfig, featuredList]);

  const nowWatchingItems = liveWatching ?? hub?.nowWatching ?? [];

  const recommendedPosters = useMemo(
    () =>
      recommended
        .map((item) => item.posterUrl || item.thumbUrl || "")
        .filter((url): url is string => Boolean(url)),
    [recommended],
  );

  const quickEntries = useMemo(() => {
    const items: Array<{ href: string; title: string; icon: typeof Clapperboard }> = [];
    if (flags.reelsEnabled) {
      items.push({ href: "/phim18/clip-ngan", title: "Reels", icon: Clapperboard });
    }
    if (flags.moviesEnabled) {
      items.push({ href: "/phim18/video", title: "Video dài", icon: Film });
    }
    if (flags.hentaiEnabled) {
      items.push({ href: "/phim18/hentai", title: "Hentai", icon: Sparkles });
    }
    items.push({ href: "/phim18/moi", title: "Mới cập nhật", icon: Flame });
    if (flags.roomsEnabled) {
      items.push({ href: "/phim18/xem-chung", title: "Xem chung", icon: Video });
    }
    items.push({ href: "/phim18/ban-be", title: "Bạn bè", icon: Users });
    if (flags.leaderboardEnabled) {
      items.push({ href: "/phim18/bang-xep-hang", title: "BXH", icon: Trophy });
    }
    return items;
  }, [flags]);

  const pageNumbers = useMemo(
    () => buildPageNumbers(catalogPage, catalogTotalPages),
    [catalogPage, catalogTotalPages],
  );

  return (
    <div className="w-full pb-12">
      {/* Hero Banner chuan VuaPhim voi hieu ung GSAP + Image->Video shift */}
      {loading ? (
        <div className="h-[clamp(560px,76svh,640px)] min-h-[560px] w-full animate-pulse bg-surface/60 md:h-[100svh]" />
      ) : heroSlides.length > 0 ? (
        <div className="motion-fade-up">
          <HeroBanner slides={heroSlides} studioOverride={heroStudioOverride} />
        </div>
      ) : (
        <section className="motion-fade-up relative flex min-h-[440px] w-full items-end overflow-hidden border-b border-border bg-gradient-to-br from-surface via-canvas to-brand/10 px-4 pb-12 pt-24 sm:px-8 md:pl-20 md:pr-8 lg:pl-[calc(5.25rem+var(--ad-safe-x,0px))] lg:pr-[calc(4rem+var(--ad-safe-x,0px))]">
          <div className="relative z-10 max-w-2xl space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand/35 bg-brand/12 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-brand">
              Không gian riêng tư 18+
            </span>
            <h1 className="text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">
              <BrandWordmark variant="adult" /> — Rạp chiếu riêng tư
            </h1>
            <p className="text-sm leading-relaxed text-muted">
              {hubError
                ? hubError.message
                : "Kho video chưa có mục nổi bật. Bạn có thể tải lên video đầu tiên hoặc quét đồng bộ từ Cloudflare R2 trong trang quản trị."}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {hubError?.code === "UNAUTHORIZED" ? (
                <Link
                  href="/login?next=%2Fphim18"
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-brand px-6 text-xs font-bold text-brand-fg shadow-lg transition hover:brightness-105"
                >
                  <span>Đăng nhập để xem Phim 18+</span>
                </Link>
              ) : hubError ? (
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-brand px-6 text-xs font-bold text-brand-fg shadow-lg transition hover:brightness-105"
                >
                  <span>Xác nhận lại &amp; tải lại</span>
                </button>
              ) : (
                <Link
                  href="/phim18/dang-video"
                  className="inline-flex h-11 items-center gap-2 rounded-full bg-brand px-6 text-xs font-bold text-brand-fg shadow-lg transition hover:brightness-105"
                >
                  <Upload className="size-4" />
                  <span>Đăng video ngay</span>
                </Link>
              )}
              <Link
                href="/phim18/tai-khoan"
                className="inline-flex h-11 items-center gap-2 rounded-full border border-border bg-surface/80 px-5 text-xs font-semibold text-fg backdrop-blur-md transition hover:border-brand/50 hover:bg-surface-hover"
              >
                <Sparkles className="size-4 text-brand" />
                <span>Hồ sơ &amp; Đăng ký Uploader</span>
              </Link>
            </div>
          </div>
        </section>
      )}

      {/* Cac dai noi dung ben duoi HeroBanner */}
      <div className="mx-auto w-full max-w-[1680px] space-y-9 px-4 pt-6 sm:px-8 md:pl-20 md:pr-8 lg:pl-[calc(5.25rem+var(--ad-safe-x,0px))] lg:pr-[calc(4rem+var(--ad-safe-x,0px))]">
        {/* Thanh tim kiem noi bat */}
        <form
          onSubmit={handleSearchSubmit}
          role="search"
          aria-label="Tìm kiếm video VuaPhimX"
          className="motion-fade-up flex items-center gap-2 rounded-2xl border border-border bg-surface/90 p-1.5 shadow-sm transition-colors duration-200 focus-within:border-brand/60"
        >
          <Search className="ml-2.5 size-4 shrink-0 text-brand" aria-hidden="true" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Tìm video, Reels, Hentai, người đăng trên VuaPhimX..."
            className="h-10 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
          />
          <button
            type="submit"
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg transition-transform duration-150 hover:brightness-105 active:scale-95"
          >
            <Search className="size-3.5" aria-hidden="true" />
            <span>Tìm kiếm</span>
          </button>
        </form>

        {/* Hang muc dang luoi gon gang dong bo mau VuaPhim */}
        <section aria-label="Hạng mục VuaPhimX" className="motion-fade-up space-y-3.5">
          <div>
            <h2 className="border-0 text-lg font-bold tracking-tight text-fg sm:text-xl">
              <ScrambleLabel text="Hạng mục" triggerOnView />
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Truy cập nhanh chuyên mục nổi bật &amp; kết nối bạn bè trên VuaPhimX
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
            {quickEntries.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group flex min-h-[52px] items-center gap-2.5 rounded-2xl border border-border bg-surface/85 px-3 py-2.5 text-xs font-semibold text-fg transition-[transform,border-color,background-color] duration-200 hover:border-brand/50 hover:bg-surface-hover active:scale-[0.98]"
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand/12 text-brand transition-transform duration-200 group-hover:scale-105">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 truncate">{item.title}</span>
                </Link>
              );
            })}
            <Link
              href="/phim18/dang-video"
              className="group flex min-h-[52px] items-center gap-2.5 rounded-2xl bg-brand px-3 py-2.5 text-xs font-bold text-brand-fg shadow-sm transition-transform duration-200 hover:brightness-105 active:scale-[0.98]"
            >
              <span className="grid size-8 shrink-0 place-items-center rounded-xl bg-brand-fg/12 transition-transform duration-200 group-hover:scale-105">
                <Upload className="size-4" />
              </span>
              <span className="min-w-0 truncate">Đăng video</span>
            </Link>
          </div>
        </section>

        {/* De xuat ngau nhien kem nen PosterMarqueeBackdrop */}
        {recommended.length > 0 && (
          <section
            aria-label="Đề xuất cho bạn"
            className="motion-fade-up relative overflow-hidden rounded-3xl border border-border bg-surface/85 p-4 sm:p-5"
          >
            <PosterMarqueeBackdrop
              images={recommendedPosters}
              durationSec={46}
              opacityClassName="opacity-[0.22]"
            />
            <div className="relative z-10 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="border-0 text-lg font-bold tracking-tight text-fg sm:text-xl">
                    <ScrambleLabel text="Đề xuất cho bạn" triggerOnView />
                  </h2>
                  <p className="mt-0.5 text-xs text-muted">
                    Gợi ý ngẫu nhiên dành riêng cho phiên xem này
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleReshuffle}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-brand/35 bg-brand/10 px-3.5 py-1.5 text-xs font-semibold text-brand transition-transform duration-150 hover:border-brand/60 hover:bg-brand/18 active:scale-95"
                >
                  <Shuffle className="size-3.5" aria-hidden="true" />
                  <span>Đổi gợi ý</span>
                </button>
              </div>

              <div className="no-scrollbar flex gap-2.5 overflow-x-auto pb-1 snap-x overscroll-x-contain sm:gap-3">
                {recommended.map((video) => {
                  const thumb = video.thumbUrl || video.posterUrl || "";
                  return (
                    <Link
                      key={`rec-${video.id}`}
                      href={resolveAdultVideoHref(video)}
                      className="group relative flex w-[220px] shrink-0 snap-start items-center gap-2.5 rounded-2xl border border-border bg-canvas/75 p-2 backdrop-blur-md transition-[transform,border-color] duration-200 hover:border-brand/50 active:scale-[0.98] sm:w-[250px]"
                    >
                      <div className="relative aspect-video w-20 shrink-0 overflow-hidden rounded-xl bg-surface">
                        {thumb && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumb}
                            alt={video.title}
                            loading="lazy"
                            decoding="async"
                            className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-xs font-bold leading-snug text-fg transition-colors group-hover:text-brand">
                          {video.title}
                        </p>
                        <p className="mt-1 truncate text-[10px] text-muted">
                          {video.durationSec > 0 ? `${formatDurationClock(video.durationSec)} · ` : ""}
                          {(video.viewCount ?? 0).toLocaleString("vi-VN")} xem
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          </section>
        )}

        <PlacementSlot placement="header_banner" />

        {loading && (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {Array.from({ length: 8 }, (_, idx) => (
              <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
            ))}
          </div>
        )}

        {/* Dang duoc xem (SSE realtime) */}
        {flags.nowWatchingEnabled && nowWatchingItems.length > 0 && (
          <VideoStripSection
            title="Đang được xem"
            subtitle="Phát trực tiếp theo thời gian thực"
            badge={
              <span className="inline-flex items-center gap-1 rounded-full border border-brand/35 bg-brand/12 px-2.5 py-0.5 text-[10px] font-bold text-brand">
                <Radio className="size-3 animate-pulse" />
                <span>Trực tiếp</span>
              </span>
            }
            href="/phim18/moi"
            videos={nowWatchingItems}
          />
        )}

        {/* Xem nhieu nhat hom nay */}
        {flags.topTodayEnabled && (hub?.topToday?.length ?? 0) > 0 && (
          <VideoStripSection
            title="Xem nhiều nhất hôm nay"
            subtitle="Top video thu hút lượt xem cao nhất"
            href="/phim18/bang-xep-hang"
            videos={hub?.topToday ?? []}
          />
        )}

        <InlineAdRow />

        {/* Reels 9:16 */}
        {flags.reelsEnabled && (hub?.reels?.length ?? 0) > 0 && (
          <VideoStripSection
            title="Reels"
            subtitle="Clip ngắn dọc 9:16 lướt mượt"
            href="/phim18/clip-ngan"
            videos={hub?.reels ?? []}
            aspect="portrait"
          />
        )}

        {/* Video dai */}
        {flags.moviesEnabled && (hub?.movies?.length ?? 0) > 0 && (
          <VideoStripSection
            title="Video dài nổi bật"
            subtitle="Chất lượng cao FHD / 4K chọn lọc"
            href="/phim18/video"
            videos={hub?.movies ?? []}
          />
        )}

        {/* Hentai */}
        {flags.hentaiEnabled && (hub?.hentai?.length ?? 0) > 0 && (
          <VideoStripSection
            title="Hentai chọn lọc"
            subtitle="Tuyển tập anime 18+ phụ đề sắc nét"
            href="/phim18/hentai"
            videos={hub?.hentai ?? []}
          />
        )}

        {/* The loai dang bat */}
        {(hub?.categories?.length ?? 0) > 0 && (
          <section className="motion-fade-up space-y-3.5">
            <h2 className="border-0 text-lg font-bold tracking-tight text-fg sm:text-xl">
              <ScrambleLabel text="Thể loại VuaPhimX" triggerOnView />
            </h2>
            <div className="flex flex-wrap gap-2">
              {(hub?.categories ?? [])
                .filter((c) => c.enabled)
                .map((cat) => (
                  <Link
                    key={cat.slug}
                    href={`/phim18/the-loai/${encodeURIComponent(cat.slug)}`}
                    className="inline-flex min-h-[38px] items-center rounded-full border border-border bg-surface/80 px-3.5 py-1.5 text-xs font-semibold text-fg/85 transition hover:border-brand/50 hover:text-brand"
                  >
                    {cat.name}
                  </Link>
                ))}
            </div>
          </section>
        )}

        {/* Kham pha tat ca co phan trang 1, 2, 3... */}
        <section id="kham-pha-tat-ca" className="motion-fade-up scroll-mt-20 space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 className="border-0 text-lg font-bold tracking-tight text-fg sm:text-xl">
                <ScrambleLabel text="Khám phá tất cả" triggerOnView />
              </h2>
              <p className="mt-0.5 text-xs text-muted">
                Duyệt toàn bộ kho video mới nhất theo từng trang
              </p>
            </div>
            <Link
              href="/phim18/video"
              className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand/35 bg-brand/10 px-3.5 py-1.5 text-xs font-semibold text-brand transition hover:border-brand/60 hover:bg-brand/18"
            >
              <span>Bộ lọc nâng cao</span>
              <ChevronRight className="size-3.5" />
            </Link>
          </div>

          {catalogLoading ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
              {Array.from({ length: 8 }, (_, idx) => (
                <div key={idx} className="aspect-video animate-pulse rounded-xl bg-surface" />
              ))}
            </div>
          ) : catalogItems.length > 0 ? (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
              {catalogItems.map((video) => (
                <AdultVideoCard
                  key={`all-${video.id}`}
                  video={video}
                  aspect={video.type === "REELS" ? "portrait" : "landscape"}
                />
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-surface/60 p-8 text-center text-xs text-muted">
              Chưa có video nào ở trang này.
            </div>
          )}

          {catalogTotalPages > 1 && (
            <nav
              aria-label="Phân trang kho video VuaPhimX"
              className="flex flex-wrap items-center justify-center gap-1.5 pt-2"
            >
              <button
                type="button"
                disabled={catalogPage <= 1}
                onClick={() => handleCatalogPageChange(Math.max(1, catalogPage - 1))}
                aria-label="Trang trước"
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-40"
              >
                <ChevronLeft className="size-3.5" />
                <span className="hidden sm:inline">Trước</span>
              </button>

              {pageNumbers.map((item, idx) =>
                item === "ellipsis" ? (
                  <span key={`e-${idx}`} className="px-1.5 text-xs text-muted">
                    …
                  </span>
                ) : (
                  <button
                    key={item}
                    type="button"
                    aria-current={item === catalogPage ? "page" : undefined}
                    onClick={() => handleCatalogPageChange(item)}
                    className={`grid h-9 min-w-9 place-items-center rounded-xl px-2.5 text-xs font-bold tabular-nums transition ${
                      item === catalogPage
                        ? "bg-brand text-brand-fg shadow-sm"
                        : "border border-border bg-surface text-fg/85 hover:border-brand/50 hover:text-brand"
                    }`}
                  >
                    {item}
                  </button>
                ),
              )}

              <button
                type="button"
                disabled={catalogPage >= catalogTotalPages}
                onClick={() => handleCatalogPageChange(Math.min(catalogTotalPages, catalogPage + 1))}
                aria-label="Trang sau"
                className="inline-flex h-9 items-center gap-1 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-40"
              >
                <span className="hidden sm:inline">Sau</span>
                <ChevronRight className="size-3.5" />
              </button>
            </nav>
          )}
        </section>
      </div>
    </div>
  );
}

function VideoStripSection({
  title,
  subtitle,
  href,
  videos,
  badge,
  aspect = "landscape",
}: {
  title: string;
  subtitle?: string;
  href: string;
  videos: AdultVideoItem[];
  badge?: ReactNode;
  aspect?: "landscape" | "portrait";
}) {
  return (
    <section className="motion-fade-up space-y-4">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="border-0 text-lg font-bold tracking-tight text-fg sm:text-xl">
              <ScrambleLabel text={title} triggerOnView />
            </h2>
            {badge}
          </div>
          {subtitle && <p className="mt-0.5 text-xs text-muted">{subtitle}</p>}
        </div>
        <Link
          href={href}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-brand/35 bg-brand/10 px-3.5 py-1.5 text-xs font-semibold text-brand transition hover:border-brand/60 hover:bg-brand/18"
        >
          <span>Xem tất cả</span>
          <ChevronRight className="size-3.5" />
        </Link>
      </div>

      <div
        className={`grid grid-cols-2 gap-2.5 sm:gap-4 ${
          aspect === "portrait"
            ? "sm:grid-cols-3 lg:grid-cols-5"
            : "sm:grid-cols-2 lg:grid-cols-4"
        }`}
      >
        {videos.map((video) => (
          <AdultVideoCard key={String(video.id)} video={video} aspect={aspect} />
        ))}
      </div>
    </section>
  );
}
