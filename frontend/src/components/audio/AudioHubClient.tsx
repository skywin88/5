"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  PauseIcon,
  PlayIcon,
  SearchIcon,
  TrendingIcon,
} from "@/components/ui/icons";
import {
  DEFAULT_AUDIO_CATEGORIES,
  type AudioChannel,
  type AudioEpisode,
  type AudioEpisodesPage,
  type AudioHubPayload,
} from "@/lib/audio-types";

import { HeadphonesIcon, ListMusicIcon } from "./AudioIcons";
import {
  formatAudioTime,
  useOptionalAudioPlayer,
  useOptionalAudioProgress,
} from "./AudioPlayerProvider";

interface AudioHubClientProps {
  initialHub: AudioHubPayload;
}

const EPISODES_PAGE_LIMIT = 36;

function formatSyncTimestamp(iso?: string | null): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function episodeDurationLabel(ep: AudioEpisode): string {
  if (ep.durationText && ep.durationText.trim()) return ep.durationText.trim();
  if (ep.duration && ep.duration.trim()) return ep.duration.trim();
  if (typeof ep.durationSec === "number" && ep.durationSec > 0) {
    return formatAudioTime(ep.durationSec);
  }
  return "";
}

export function AudioHubClient({ initialHub }: AudioHubClientProps) {
  const runtime = useOptionalSiteRuntime();
  const configVersion = runtime?.configVersion ?? 0;
  const player = useOptionalAudioPlayer();
  const audioProgress = useOptionalAudioProgress();

  const [hub, setHub] = useState<AudioHubPayload>(initialHub);
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedChannelFilter, setSelectedChannelFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<"latest" | "popular">("latest");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [episodesPage, setEpisodesPage] = useState(1);
  const [episodesData, setEpisodesData] = useState<AudioEpisodesPage>({
    items: [],
    page: 1,
    limit: EPISODES_PAGE_LIMIT,
    total: 0,
    totalPages: 1,
  });
  const [loadingEpisodes, setLoadingEpisodes] = useState(true);
  const [episodesError, setEpisodesError] = useState<string | null>(null);
  const [episodesAuthRequired, setEpisodesAuthRequired] = useState(false);

  const [drawerChannel, setDrawerChannel] = useState<AudioChannel | null>(null);
  const [drawerEpisodes, setDrawerEpisodes] = useState<AudioEpisode[]>([]);
  const [loadingChannel, setLoadingChannel] = useState(false);
  const [channelError, setChannelError] = useState<string | null>(null);

  // Debounce tu khoa tim kiem cho danh sach >500 dau muc Audio.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery.trim());
      setEpisodesPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  // Tu dong tai lai /api/audio/hub khi Admin cap nhat cau hinh (configVersion tang).
  useEffect(() => {
    if (configVersion <= 0) return;
    let cancelled = false;
    async function reloadHub() {
      try {
        const res = await fetch("/api/audio/hub", { cache: "no-store" });
        if (!res.ok) return;
        const json = (await res.json()) as { data?: AudioHubPayload };
        if (!cancelled && json?.data) {
          setHub(json.data);
        }
      } catch {
        // Giu nguyen du lieu hien co khi tam mat ket noi.
      }
    }
    void reloadHub();
    return () => {
      cancelled = true;
    };
  }, [configVersion]);

  // Tai danh sach tat ca dau muc Audio tu /api/audio/episodes.
  useEffect(() => {
    let cancelled = false;
    async function loadEpisodes() {
      setLoadingEpisodes(true);
      setEpisodesError(null);
      setEpisodesAuthRequired(false);
      const sp = new URLSearchParams({
        page: String(episodesPage),
        limit: String(EPISODES_PAGE_LIMIT),
      });
      if (debouncedQuery) sp.set("q", debouncedQuery);
      if (selectedCategory !== "all") sp.set("categoryId", selectedCategory);
      if (selectedChannelFilter !== "all") sp.set("channelId", selectedChannelFilter);
      sp.set("sort", sortBy);

      try {
        const res = await fetch(`/api/audio/episodes?${sp.toString()}`, { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as {
          code?: string;
          message?: string;
          data?: AudioEpisodesPage;
        } | null;

        if (cancelled) return;
        if (res.status === 401 || json?.code === "AUTH_REQUIRED") {
          setEpisodesAuthRequired(true);
          setEpisodesError(json?.message || "Vui lòng đăng nhập tài khoản để nghe Audio & Sách nói.");
          return;
        }
        if (!res.ok || !json?.data) {
          setEpisodesError(json?.message || "Không tải được danh sách đầu mục Audio.");
          return;
        }
        setEpisodesData(json.data);
      } catch {
        if (!cancelled) {
          setEpisodesError("Lỗi kết nối khi tải kho đầu mục Audio.");
        }
      } finally {
        if (!cancelled) {
          setLoadingEpisodes(false);
        }
      }
    }
    void loadEpisodes();
    return () => {
      cancelled = true;
    };
  }, [configVersion, debouncedQuery, episodesPage, selectedCategory, selectedChannelFilter, sortBy]);

  const categories = useMemo(() => {
    const list =
      hub.categories && hub.categories.length > 0
        ? hub.categories.filter((c) => c.enabled !== false)
        : DEFAULT_AUDIO_CATEGORIES;
    return [...list].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  }, [hub.categories]);

  const categoryNameMap = useMemo(
    () => new Map(categories.map((c) => [c.id, c.name])),
    [categories],
  );

  const channelById = useMemo(
    () => new Map((hub.channels ?? []).map((ch) => [ch.id, ch])),
    [hub.channels],
  );

  const visibleChannels = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (hub.channels ?? []).filter((ch) => {
      if (ch.hidden) return false;
      if (selectedCategory !== "all" && ch.categoryId !== selectedCategory) return false;
      if (!q) return true;
      return (
        ch.title.toLowerCase().includes(q) ||
        (ch.author ?? "").toLowerCase().includes(q) ||
        (ch.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [hub.channels, selectedCategory, searchQuery]);

  const channelFilterOptions = useMemo(() => {
    return (hub.channels ?? []).filter((ch) => {
      if (ch.hidden) return false;
      if (selectedCategory !== "all" && ch.categoryId !== selectedCategory) return false;
      return true;
    });
  }, [hub.channels, selectedCategory]);

  const featuredChannels = useMemo(() => {
    return (hub.channels ?? [])
      .filter((ch) => {
        if (ch.hidden || !ch.featured) return false;
        if (selectedCategory !== "all" && ch.categoryId !== selectedCategory) return false;
        return true;
      })
      .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0) || (a.order ?? 0) - (b.order ?? 0))
      .slice(0, 8);
  }, [hub.channels, selectedCategory]);

  const popularEpisodes = useMemo(() => {
    const list = hub.popularEpisodes ?? [];
    return list
      .filter((ep) => {
        const ch = ep.channelId ? channelById.get(ep.channelId) : undefined;
        if (ch?.hidden) return false;
        if (selectedCategory !== "all") {
          const epCategory = ep.categoryId || ch?.categoryId || "";
          if (epCategory !== selectedCategory) return false;
        }
        return true;
      })
      .sort((a, b) => (b.playCount ?? 0) - (a.playCount ?? 0))
      .slice(0, 8);
  }, [channelById, hub.popularEpisodes, selectedCategory]);

  const openChannelDrawer = useCallback(async (channel: AudioChannel) => {
    setDrawerChannel(channel);
    setDrawerEpisodes(channel.episodes ?? []);
    setChannelError(null);
    setLoadingChannel(true);
    try {
      const res = await fetch(`/api/audio/channels/${encodeURIComponent(channel.id)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        if (!channel.episodes?.length) {
          setChannelError("Không tải được danh sách tập của kênh này.");
        }
        return;
      }
      const json = (await res.json()) as {
        data?: AudioChannel & { episodes?: AudioEpisode[] };
      };
      const detail = json?.data;
      if (detail) {
        setDrawerChannel((prev) => (prev?.id === channel.id ? { ...prev, ...detail } : prev));
        setDrawerEpisodes(Array.isArray(detail.episodes) ? detail.episodes : []);
      }
    } catch {
      if (!channel.episodes?.length) {
        setChannelError("Lỗi kết nối khi tải danh sách tập Audio.");
      }
    } finally {
      setLoadingChannel(false);
    }
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerChannel(null);
    setChannelError(null);
  }, []);

  useEffect(() => {
    if (!drawerChannel) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeDrawer();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [closeDrawer, drawerChannel]);

  const handleSelectCategory = useCallback((nextCategory: string) => {
    setSelectedCategory(nextCategory);
    setSelectedChannelFilter("all");
    setEpisodesPage(1);
  }, []);

  const handleChangeSort = useCallback((nextSort: "latest" | "popular") => {
    setSortBy(nextSort);
    setEpisodesPage(1);
  }, []);

  const resolveEpisodeChannel = useCallback(
    (ep: AudioEpisode): AudioChannel => {
      if (ep.channelId) {
        const matched = channelById.get(ep.channelId);
        if (matched) return matched;
      }
      return {
        id: ep.channelId || "audio-catalog",
        title: ep.channelTitle || "Kho Audio VuaPhim",
        coverUrl: ep.coverUrl || "",
        categoryId: selectedCategory === "all" ? "" : selectedCategory,
      };
    },
    [channelById, selectedCategory],
  );

  const savedProgress = audioProgress?.savedProgress;
  const recentListening = useMemo(() => {
    if (!savedProgress) return [];
    return Object.values(savedProgress)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 4);
  }, [savedProgress]);

  const totalUniqueEpisodes =
    hub.totalUniqueEpisodes ?? episodesData.totalUniqueEpisodes ?? (episodesData.total || undefined);
  const lastSyncedAt = hub.lastSyncedAt ?? episodesData.lastSyncedAt ?? null;
  const formattedSyncTime = formatSyncTimestamp(lastSyncedAt);
  const isSearching = searchQuery.trim().length > 0 || debouncedQuery.length > 0;
  const showHighlights =
    !isSearching && (featuredChannels.length > 0 || popularEpisodes.length > 0);

  if (hub.enabled === false) {
    return (
      <div className="mx-auto max-w-2xl px-6 py-20 text-center">
        <div className="mx-auto mb-4 grid size-14 place-items-center rounded-2xl border border-border bg-surface text-brand">
          <HeadphonesIcon width={28} height={28} />
        </div>
        <h1 className="text-xl font-bold text-fg">Khu vực Audio &amp; Sách Nói đang tạm ẩn</h1>
        <p className="mt-2 text-sm text-muted">
          Quản trị viên hiện đang tạm tắt chuyên mục Audio. Vui lòng quay lại sau.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-x-hidden px-4 pb-28 pt-5 sm:px-8 md:pb-20 md:pt-8 lg:px-12">
      {/* Header Banner */}
      <section className="relative mb-7 overflow-hidden rounded-3xl border border-border bg-gradient-to-br from-[#121622] via-[#0d1018] to-[#171310] p-6 shadow-xl sm:p-8">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-brand/35 bg-brand/15 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-brand">
                <HeadphonesIcon width={14} height={14} />
                <span>VuaPhim Audio Hub</span>
              </div>
              {typeof totalUniqueEpisodes === "number" && totalUniqueEpisodes > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-300">
                  <ListMusicIcon width={13} height={13} />
                  <span>{totalUniqueEpisodes.toLocaleString("vi-VN")} đầu mục Audio</span>
                </span>
              )}
              {formattedSyncTime && (
                <span
                  suppressHydrationWarning
                  className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.06] px-3 py-1 text-[11px] text-white/75"
                >
                  Đồng bộ: {formattedSyncTime}
                </span>
              )}
            </div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {hub.title || "Sách Nói, Podcast & Truyện Audio"}
            </h1>
            <p className="max-w-2xl text-xs text-white/70 sm:text-sm">
              {hub.subtitle ||
                "Nghe sách nói làm giàu, phát triển bản thân, truyện audio và truyện đêm khuya với trình phát nền liên tục."}
            </p>
          </div>

          <div className="relative w-full lg:w-80">
            <SearchIcon
              width={16}
              height={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-white/50"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm sách nói, tập audio, tác giả…"
              className="h-11 w-full rounded-full border border-white/15 bg-black/35 pl-10 pr-4 text-xs text-white placeholder:text-white/45 outline-none backdrop-blur-md transition focus:border-brand"
            />
          </div>
        </div>
      </section>

      {/* Nghe tiep gan day */}
      {recentListening.length > 0 && (
        <section aria-label="Nghe tiếp gần đây" className="mb-7 space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wider text-muted">
            Đang nghe gần đây
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {recentListening.map((item) => {
              const matchedChannel = hub.channels.find((c) => c.id === item.channelId);
              const pct =
                item.duration > 0 ? Math.min(100, Math.round((item.time / item.duration) * 100)) : 0;
              return (
                <button
                  key={`${item.channelId}:${item.episodeId}`}
                  type="button"
                  onClick={() => {
                    if (matchedChannel) void openChannelDrawer(matchedChannel);
                  }}
                  className="flex items-center gap-3 rounded-2xl border border-border bg-surface/80 p-3 text-left transition hover:border-brand/50 hover:bg-surface-hover"
                >
                  <div className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-canvas">
                    {item.coverUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={item.coverUrl} alt={item.channelTitle} className="size-full object-cover" />
                    ) : (
                      <HeadphonesIcon width={18} height={18} className="text-brand" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-fg">{item.episodeTitle}</p>
                    <p className="truncate text-[11px] text-muted">{item.channelTitle}</p>
                    <div className="mt-1.5 flex items-center gap-2">
                      <div className="h-1 flex-1 overflow-hidden rounded-full bg-chip">
                        <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
                      </div>
                      <span className="font-mono text-[10px] text-muted">
                        {formatAudioTime(item.time)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Tabs Chu de */}
      <div
        role="tablist"
        aria-label="Chủ đề Audio"
        className="no-scrollbar mb-6 flex items-center gap-2 overflow-x-auto pb-1.5 sm:flex-wrap"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedCategory === "all"}
          onClick={() => handleSelectCategory("all")}
          className={`inline-flex min-h-[38px] shrink-0 items-center whitespace-nowrap rounded-full border px-4 py-2 text-xs font-semibold transition ${
            selectedCategory === "all"
              ? "border-brand bg-brand text-brand-fg shadow"
              : "border-border bg-chip text-fg/85 hover:border-brand/45 hover:bg-chip-hover"
          }`}
        >
          Tất cả ({hub.channels.filter((c) => !c.hidden).length})
        </button>

        {categories.map((cat) => {
          const active = selectedCategory === cat.id || selectedCategory === cat.slug;
          const isExplicitCategory = cat.id === "audio-18" || cat.slug === "audio-18";
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectCategory(cat.id)}
              className={`inline-flex min-h-[38px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-semibold transition ${
                active
                  ? "border-brand bg-brand text-brand-fg shadow"
                  : isExplicitCategory
                    ? "border-red-500/35 bg-red-500/10 text-fg/95 hover:border-red-400/60 hover:bg-red-500/15"
                    : "border-border bg-chip text-fg/85 hover:border-brand/45 hover:bg-chip-hover"
              }`}
            >
              <span>{cat.name}</span>
              {isExplicitCategory && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-extrabold leading-none ${
                    active
                      ? "bg-black/20 text-brand-fg"
                      : "border border-red-500/40 bg-red-500/20 text-red-300"
                  }`}
                >
                  18+
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Muc Nghe nhieu nhat & Noi bat */}
      {showHighlights && (
        <section
          aria-label="Nghe nhiều nhất và Nổi bật"
          className="seasonal-section-bar mb-8 space-y-4 rounded-3xl border border-brand/25 bg-gradient-to-br from-surface/90 via-surface/75 to-brand/[0.05] p-4 shadow-lg shadow-black/25 sm:p-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-xl border border-brand/35 bg-brand/15 text-brand">
                <TrendingIcon width={16} height={16} />
              </span>
              <div>
                <h2 className="text-base font-extrabold tracking-tight text-fg sm:text-lg">
                  Nghe nhiều nhất &amp; Nổi bật
                </h2>
                <p className="text-[11px] text-muted">
                  Kênh tuyển chọn và các tập Audio được nghe nhiều nhất
                </p>
              </div>
            </div>
          </div>

          {featuredChannels.length > 0 && (
            <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1 sm:grid sm:grid-cols-2 sm:overflow-visible lg:grid-cols-4">
              {featuredChannels.map((ch) => {
                const firstEp =
                  (ch as AudioChannel & { firstEpisode?: AudioEpisode }).firstEpisode ??
                  ch.episodes?.[0];
                const isPlayingChannel =
                  player?.currentTrack?.channel.id === ch.id && Boolean(player?.playing);
                const catLabel =
                  ch.categoryName || categoryNameMap.get(ch.categoryId) || "Nổi bật";

                return (
                  <div
                    key={`featured:${ch.id}`}
                    className="seasonal-movie-card group relative flex w-[250px] shrink-0 items-center gap-3 rounded-2xl border border-brand/35 bg-canvas/70 p-3 transition hover:border-brand/70 hover:bg-surface-hover sm:w-auto"
                  >
                    <button
                      type="button"
                      onClick={() => void openChannelDrawer(ch)}
                      className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-brand/30 bg-surface"
                    >
                      {ch.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={ch.coverUrl}
                          alt={ch.title}
                          className="size-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <HeadphonesIcon width={22} height={22} className="text-brand" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => void openChannelDrawer(ch)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <span className="inline-flex items-center rounded-full border border-brand/40 bg-brand/15 px-2 py-0.5 text-[10px] font-extrabold text-brand">
                        Nổi bật · {catLabel}
                      </span>
                      <p className="mt-1 line-clamp-1 text-xs font-bold text-fg group-hover:text-brand">
                        {ch.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-muted">
                        {ch.author || "Kênh Audio"}
                        {typeof ch.playCount === "number" && ch.playCount > 0
                          ? ` · ${ch.playCount.toLocaleString("vi-VN")} lượt nghe`
                          : ""}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        if (firstEp) {
                          if (
                            player?.currentTrack?.channel.id === ch.id &&
                            player?.currentTrack?.episode.id === firstEp.id
                          ) {
                            player.togglePlay();
                          } else {
                            player?.playEpisode(
                              ch,
                              firstEp,
                              ch.episodes && ch.episodes.length > 0 ? ch.episodes : [firstEp],
                            );
                          }
                        } else {
                          void openChannelDrawer(ch);
                        }
                      }}
                      aria-label={isPlayingChannel ? `Tạm dừng ${ch.title}` : `Phát nhanh ${ch.title}`}
                      className="grid size-10 shrink-0 place-items-center rounded-full bg-brand text-brand-fg shadow-md transition hover:brightness-110"
                    >
                      {isPlayingChannel ? (
                        <PauseIcon width={16} height={16} />
                      ) : (
                        <PlayIcon width={16} height={16} />
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {popularEpisodes.length > 0 && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {popularEpisodes.map((ep, idx) => {
                const resolvedChannel = resolveEpisodeChannel(ep);
                const artwork = ep.coverUrl || resolvedChannel.coverUrl || "";
                const channelLabel = ep.channelTitle || resolvedChannel.title;
                const durLabel = episodeDurationLabel(ep);
                const isCurrent =
                  player?.currentTrack?.episode.id === ep.id &&
                  player?.currentTrack?.channel.id === resolvedChannel.id;
                const isActivePlaying = isCurrent && Boolean(player?.playing);
                const isTopThree = idx < 3;

                return (
                  <article
                    key={`popular:${resolvedChannel.id}:${ep.id}`}
                    className={`seasonal-movie-card group relative flex items-center gap-3 overflow-hidden rounded-2xl border p-3 transition ${
                      isCurrent
                        ? "border-brand bg-brand/15 shadow-md shadow-brand/10"
                        : isTopThree
                          ? "border-brand/40 bg-canvas/75 hover:border-brand/75 hover:bg-surface-hover"
                          : "border-border bg-canvas/60 hover:border-brand/45 hover:bg-surface-hover"
                    }`}
                  >
                    <div className="relative grid size-14 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-surface">
                      {artwork ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={artwork}
                          alt={ep.title}
                          loading="lazy"
                          className="size-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <HeadphonesIcon width={20} height={20} className="text-brand/75" />
                      )}
                      <span
                        className={`absolute left-1 top-1 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-extrabold leading-none shadow ${
                          isTopThree
                            ? "bg-brand text-brand-fg"
                            : "bg-black/75 text-white"
                        }`}
                      >
                        #{idx + 1}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {ep.explicit && (
                          <span className="shrink-0 rounded bg-red-500/20 px-1 py-0.5 text-[9px] font-extrabold text-red-300 ring-1 ring-red-500/40">
                            18+
                          </span>
                        )}
                        <h3 className="line-clamp-1 text-xs font-bold text-fg group-hover:text-brand">
                          {ep.title}
                        </h3>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-brand/85">
                        {channelLabel}
                      </p>
                      <p className="mt-0.5 truncate text-[10px] text-muted">
                        {typeof ep.playCount === "number" && ep.playCount > 0
                          ? `${ep.playCount.toLocaleString("vi-VN")} lượt nghe`
                          : "Đang thịnh hành"}
                        {durLabel ? ` · ${durLabel}` : ""}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) {
                          player?.togglePlay();
                        } else {
                          player?.playEpisode(resolvedChannel, ep, popularEpisodes);
                        }
                      }}
                      aria-label={isActivePlaying ? `Tạm dừng ${ep.title}` : `Phát ${ep.title}`}
                      className={`grid size-10 shrink-0 place-items-center rounded-full transition ${
                        isCurrent
                          ? "bg-brand text-brand-fg shadow"
                          : "border border-brand/35 bg-brand/15 text-brand hover:bg-brand hover:text-brand-fg"
                      }`}
                    >
                      {isActivePlaying ? (
                        <PauseIcon width={16} height={16} />
                      ) : (
                        <PlayIcon width={16} height={16} />
                      )}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Luoi Kenh Audio */}
      {visibleChannels.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-border bg-surface/50 px-6 py-12 text-center">
          <HeadphonesIcon width={32} height={32} className="mx-auto mb-3 text-muted" />
          <p className="text-sm font-semibold text-fg">Chưa có kênh Audio nào khớp từ khoá</p>
          <p className="mt-1 text-xs text-muted">
            Bạn vẫn có thể xem các đầu mục tập riêng lẻ phù hợp ở mục Tất cả Audio bên dưới.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {visibleChannels.map((channel) => {
            const isPlayingChannel = player?.currentTrack?.channel.id === channel.id && player.playing;
            const catLabel =
              channel.categoryName || categoryNameMap.get(channel.categoryId) || "Audio";

            return (
              <article
                key={channel.id}
                className="seasonal-movie-card group relative flex flex-col overflow-hidden rounded-2xl border border-border bg-surface/80 transition duration-300 hover:border-brand/55 hover:shadow-xl hover:shadow-black/35"
              >
                <button
                  type="button"
                  onClick={() => void openChannelDrawer(channel)}
                  className="relative aspect-square w-full overflow-hidden bg-canvas text-left"
                >
                  {channel.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={channel.coverUrl}
                      alt={channel.title}
                      className="size-full object-cover transition-transform duration-500 group-hover:scale-105"
                    />
                  ) : (
                    <div className="grid size-full place-items-center bg-gradient-to-br from-surface to-canvas">
                      <HeadphonesIcon width={44} height={44} className="text-brand/60" />
                    </div>
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent" />
                  <span className="absolute left-3 top-3 rounded-full border border-white/15 bg-black/82 px-2.5 py-0.5 text-[10px] font-bold text-white">
                    {catLabel}
                  </span>
                  {channel.featured && (
                    <span className="absolute right-3 top-3 rounded-full bg-brand px-2.5 py-0.5 text-[10px] font-extrabold text-brand-fg shadow">
                      Nổi bật
                    </span>
                  )}
                  <span className="absolute bottom-3 right-3 grid size-10 place-items-center rounded-full bg-brand text-brand-fg shadow-lg transition group-hover:scale-110">
                    {isPlayingChannel ? (
                      <PauseIcon width={18} height={18} />
                    ) : (
                      <PlayIcon width={18} height={18} />
                    )}
                  </span>
                  {typeof channel.episodeCount === "number" && channel.episodeCount > 0 && (
                    <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-white">
                      <ListMusicIcon width={13} height={13} className="text-brand" />
                      <span>{channel.episodeCount} tập</span>
                    </span>
                  )}
                </button>

                <div className="flex flex-1 flex-col justify-between p-4">
                  <div>
                    <h3 className="line-clamp-2 text-sm font-bold text-fg transition group-hover:text-brand">
                      <button
                        type="button"
                        onClick={() => void openChannelDrawer(channel)}
                        className="text-left"
                      >
                        {channel.title}
                      </button>
                    </h3>
                    {channel.author && (
                      <p className="mt-1 truncate text-xs font-medium text-brand/90">
                        {channel.author}
                      </p>
                    )}
                    {channel.description && (
                      <p className="mt-1.5 line-clamp-2 text-xs text-muted">
                        {channel.description}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => void openChannelDrawer(channel)}
                    className="mt-3 inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-chip text-xs font-semibold text-fg transition hover:border-brand/50 hover:bg-brand hover:text-brand-fg"
                  >
                    <ListMusicIcon width={14} height={14} />
                    <span>Mở danh sách tập</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Danh muc Tat ca Audio (>500 dau muc) */}
      <section aria-label="Tất cả Audio" className="mt-10 space-y-4">
        <div className="seasonal-section-bar flex flex-wrap items-end justify-between gap-3 border-b border-border pb-3 pt-1">
          <div>
            <div className="flex items-center gap-2.5">
              <span aria-hidden="true" className="h-5 w-1 rounded-full bg-brand" />
              <h2 className="text-lg font-extrabold tracking-tight text-fg sm:text-xl">
                Tất cả Audio
              </h2>
              <span className="rounded-full border border-brand/35 bg-brand/15 px-2.5 py-0.5 text-[11px] font-bold text-brand">
                {typeof totalUniqueEpisodes === "number" && totalUniqueEpisodes > 0
                  ? `${totalUniqueEpisodes.toLocaleString("vi-VN")} đầu mục`
                  : ">500 đầu mục"}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              Tìm kiếm nhanh, lọc theo danh mục hoặc kênh và phát trực tiếp từng đầu mục Audio.
            </p>
          </div>

          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:flex-wrap sm:items-center">
            <div
              role="group"
              aria-label="Sắp xếp tập Audio"
              className="inline-flex h-10 items-center rounded-full border border-border bg-surface p-1"
            >
              <button
                type="button"
                onClick={() => handleChangeSort("latest")}
                aria-pressed={sortBy === "latest"}
                className={`h-8 flex-1 rounded-full px-3.5 text-xs font-semibold transition sm:flex-none ${
                  sortBy === "latest"
                    ? "bg-brand text-brand-fg shadow"
                    : "text-muted hover:text-fg"
                }`}
              >
                Mới nhất
              </button>
              <button
                type="button"
                onClick={() => handleChangeSort("popular")}
                aria-pressed={sortBy === "popular"}
                className={`h-8 flex-1 rounded-full px-3.5 text-xs font-semibold transition sm:flex-none ${
                  sortBy === "popular"
                    ? "bg-brand text-brand-fg shadow"
                    : "text-muted hover:text-fg"
                }`}
              >
                Nghe nhiều nhất
              </button>
            </div>

            <select
              aria-label="Lọc theo kênh Audio"
              value={selectedChannelFilter}
              onChange={(e) => {
                setSelectedChannelFilter(e.target.value);
                setEpisodesPage(1);
              }}
              className="h-10 w-full rounded-full border border-border bg-surface px-3.5 text-xs font-semibold text-fg outline-none focus:border-brand sm:w-auto sm:max-w-[240px]"
            >
              <option value="all">Tất cả kênh ({channelFilterOptions.length})</option>
              {channelFilterOptions.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  {ch.title}
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadingEpisodes ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 9 }, (_, i) => (
              <div key={i} className="skeleton h-24 rounded-2xl" />
            ))}
          </div>
        ) : episodesError ? (
          <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-5 text-xs text-red-200">
            <p>{episodesError}</p>
            {episodesAuthRequired && (
              <Link
                href="/login?next=/audio"
                className="mt-3 inline-flex rounded-full bg-brand px-4 py-2 font-bold text-brand-fg"
              >
                Đăng nhập để tiếp tục nghe
              </Link>
            )}
          </div>
        ) : episodesData.items.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-border bg-surface/50 px-6 py-12 text-center">
            <HeadphonesIcon width={30} height={30} className="mx-auto mb-2.5 text-muted" />
            <p className="text-sm font-semibold text-fg">Không tìm thấy đầu mục Audio phù hợp</p>
            <p className="mt-1 text-xs text-muted">
              Hãy thử từ khoá khác hoặc bỏ lọc kênh/danh mục để xem toàn bộ kho.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {episodesData.items.map((ep) => {
                const resolvedChannel = resolveEpisodeChannel(ep);
                const artwork = ep.coverUrl || resolvedChannel.coverUrl || "";
                const channelLabel = ep.channelTitle || resolvedChannel.title;
                const durLabel = episodeDurationLabel(ep);
                const isCurrent =
                  player?.currentTrack?.episode.id === ep.id &&
                  player?.currentTrack?.channel.id === resolvedChannel.id;
                const isActivePlaying = isCurrent && Boolean(player?.playing);
                const saved = savedProgress?.[`${resolvedChannel.id}::${ep.id}`];
                const savedPct =
                  saved && saved.duration > 0
                    ? Math.min(100, Math.round((saved.time / saved.duration) * 100))
                    : 0;

                return (
                  <article
                    key={`${resolvedChannel.id}:${ep.id}`}
                    className={`group flex items-center gap-3.5 rounded-2xl border p-3 transition ${
                      isCurrent
                        ? "border-brand/65 bg-brand/10 shadow-md shadow-brand/10"
                        : "border-border bg-surface/80 hover:border-brand/45 hover:bg-surface-hover"
                    }`}
                  >
                    <div className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-xl border border-border bg-canvas">
                      {artwork ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={artwork}
                          alt={ep.title}
                          loading="lazy"
                          className="size-full object-cover transition duration-300 group-hover:scale-105"
                        />
                      ) : (
                        <HeadphonesIcon width={22} height={22} className="text-brand/70" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start gap-1.5">
                        {ep.explicit && (
                          <span className="mt-0.5 shrink-0 rounded bg-red-500/20 px-1.5 py-0.5 text-[9px] font-extrabold text-red-300 ring-1 ring-red-500/40">
                            18+
                          </span>
                        )}
                        <h3 className="line-clamp-2 text-xs font-bold leading-snug text-fg group-hover:text-brand">
                          {ep.title}
                        </h3>
                      </div>
                      <p className="mt-0.5 truncate text-[11px] font-medium text-brand/85">
                        {channelLabel}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                        {durLabel && <span>{durLabel}</span>}
                        {typeof ep.playCount === "number" && ep.playCount > 0 && (
                          <span>
                            {durLabel ? "· " : ""}
                            {ep.playCount.toLocaleString("vi-VN")} lượt nghe
                          </span>
                        )}
                        {ep.publishedAt && (
                          <span>
                            {durLabel || (ep.playCount ?? 0) > 0 ? "· " : ""}
                            {ep.publishedAt.slice(0, 10)}
                          </span>
                        )}
                        {saved && saved.time > 3 && (
                          <span className="font-semibold text-brand">
                            · Đã nghe {formatAudioTime(saved.time)}
                          </span>
                        )}
                      </div>
                      {savedPct > 0 && (
                        <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-chip">
                          <div className="h-full bg-brand" style={{ width: `${savedPct}%` }} />
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        if (isCurrent) {
                          player?.togglePlay();
                        } else {
                          player?.playEpisode(resolvedChannel, ep, episodesData.items);
                        }
                      }}
                      aria-label={isActivePlaying ? `Tạm dừng ${ep.title}` : `Phát ${ep.title}`}
                      className={`grid size-10 shrink-0 place-items-center rounded-full transition ${
                        isCurrent
                          ? "bg-brand text-brand-fg shadow"
                          : "border border-border bg-chip text-fg hover:border-brand hover:bg-brand hover:text-brand-fg"
                      }`}
                    >
                      {isActivePlaying ? (
                        <PauseIcon width={16} height={16} />
                      ) : (
                        <PlayIcon width={16} height={16} />
                      )}
                    </button>
                  </article>
                );
              })}
            </div>

            {episodesData.totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs">
                <p className="text-muted">
                  Trang <span className="font-bold text-fg">{episodesData.page}</span> /{" "}
                  <span className="font-bold text-fg">{episodesData.totalPages}</span> ·{" "}
                  {episodesData.total.toLocaleString("vi-VN")} kết quả
                </p>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={episodesData.page <= 1}
                    onClick={() => setEpisodesPage((p) => Math.max(1, p - 1))}
                    className="inline-flex h-10 items-center gap-1 rounded-full border border-border bg-chip px-4 font-semibold text-fg transition hover:border-brand/50 disabled:opacity-40"
                  >
                    <ChevronLeftIcon width={15} height={15} />
                    <span>Trang trước</span>
                  </button>
                  <button
                    type="button"
                    disabled={episodesData.page >= episodesData.totalPages}
                    onClick={() => setEpisodesPage((p) => Math.min(episodesData.totalPages, p + 1))}
                    className="inline-flex h-10 items-center gap-1 rounded-full border border-border bg-chip px-4 font-semibold text-fg transition hover:border-brand/50 disabled:opacity-40"
                  >
                    <span>Trang sau</span>
                    <ChevronRightIcon width={15} height={15} />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* Drawer Danh sach tap cua kenh */}
      {drawerChannel && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            aria-label="Đóng danh sách tập"
            onClick={closeDrawer}
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
          />
          <aside
            role="dialog"
            aria-label={`Danh sách tập: ${drawerChannel.title}`}
            className="relative z-10 flex h-full w-full max-w-lg flex-col border-l border-border bg-surface shadow-2xl"
          >
            <div className="flex items-start gap-3.5 border-b border-border p-5">
              <div className="relative grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl border border-border bg-canvas">
                {drawerChannel.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={drawerChannel.coverUrl}
                    alt={drawerChannel.title}
                    className="size-full object-cover"
                  />
                ) : (
                  <HeadphonesIcon width={26} height={26} className="text-brand" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold uppercase tracking-wider text-brand">
                  {drawerChannel.categoryName ||
                    categoryNameMap.get(drawerChannel.categoryId) ||
                    "Kênh Audio"}
                </p>
                <h2 className="mt-0.5 line-clamp-2 text-base font-extrabold text-fg">
                  {drawerChannel.title}
                </h2>
                {drawerChannel.author && (
                  <p className="mt-0.5 truncate text-xs text-muted">{drawerChannel.author}</p>
                )}
              </div>
              <button
                type="button"
                onClick={closeDrawer}
                aria-label="Đóng"
                className="grid size-9 shrink-0 place-items-center rounded-full bg-chip text-fg transition hover:bg-chip-hover"
              >
                <CloseIcon width={16} height={16} />
              </button>
            </div>

            {drawerChannel.description && (
              <p className="border-b border-border bg-canvas/45 px-5 py-3 text-xs leading-relaxed text-muted">
                {drawerChannel.description}
              </p>
            )}

            <div className="flex-1 overflow-y-auto p-4 pb-28 sm:p-5 md:pb-6">
              {loadingChannel && drawerEpisodes.length === 0 ? (
                <div className="space-y-2.5">
                  {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="skeleton h-16 rounded-2xl" />
                  ))}
                </div>
              ) : channelError && drawerEpisodes.length === 0 ? (
                <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
                  {channelError}
                </div>
              ) : drawerEpisodes.length === 0 ? (
                <p className="py-10 text-center text-xs text-muted">
                  Kênh này hiện chưa có tập Audio nào.
                </p>
              ) : (
                <div className="space-y-2">
                  {drawerEpisodes.map((ep, idx) => {
                    const isCurrent =
                      player?.currentTrack?.channel.id === drawerChannel.id &&
                      player?.currentTrack?.episode.id === ep.id;
                    const isActivePlaying = isCurrent && player?.playing;
                    const saved = savedProgress?.[`${drawerChannel.id}::${ep.id}`];
                    const savedPct =
                      saved && saved.duration > 0
                        ? Math.min(100, Math.round((saved.time / saved.duration) * 100))
                        : 0;
                    const durLabel = episodeDurationLabel(ep);

                    return (
                      <div
                        key={ep.id}
                        className={`flex items-center gap-3 rounded-2xl border p-3 transition ${
                          isCurrent
                            ? "border-brand/60 bg-brand/10"
                            : "border-border bg-canvas/55 hover:border-brand/40 hover:bg-surface-hover"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            if (isCurrent) {
                              player?.togglePlay();
                            } else {
                              player?.playEpisode(drawerChannel, ep, drawerEpisodes);
                            }
                          }}
                          aria-label={isActivePlaying ? `Tạm dừng ${ep.title}` : `Phát ${ep.title}`}
                          className={`grid size-10 shrink-0 place-items-center rounded-full transition ${
                            isCurrent
                              ? "bg-brand text-brand-fg shadow"
                              : "bg-chip text-fg hover:bg-brand hover:text-brand-fg"
                          }`}
                        >
                          {isActivePlaying ? (
                            <PauseIcon width={16} height={16} />
                          ) : (
                            <PlayIcon width={16} height={16} />
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-xs font-bold text-fg">
                            {ep.episodeNumber ? `${ep.episodeNumber}. ` : `${idx + 1}. `}
                            {ep.title}
                          </p>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted">
                            {durLabel && <span>{durLabel}</span>}
                            {ep.publishedAt && <span>· {ep.publishedAt.slice(0, 10)}</span>}
                            {saved && saved.time > 3 && (
                              <span className="font-semibold text-brand">
                                · Đã nghe {formatAudioTime(saved.time)}
                              </span>
                            )}
                          </div>
                          {savedPct > 0 && (
                            <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-chip">
                              <div className="h-full bg-brand" style={{ width: `${savedPct}%` }} />
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
