"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { RoomSearchResultList } from "@/components/room/RoomSearchResultList";
import { useRoomMovieSearch, type RoomSearchMovie } from "@/components/room/useRoomMovieSearch";
import { CloseIcon, ThinSearchIcon } from "@/components/ui/icons";
import { PUBLIC_TV_PROVIDER } from "@/lib/provider-alias";
import type { TvChannel } from "@/lib/types";

export type RoomSuggestMovie = RoomSearchMovie;

export function tvChannelToSearchMovie(ch: TvChannel): RoomSearchMovie {
  return {
    slug: ch.id,
    name: ch.name,
    originName: ch.group ?? "Truyền hình trực tiếp",
    year: null,
    quality: "LIVE",
    episodeCurrent: "Trực tiếp",
    thumbUrl: ch.logo,
    posterUrl: ch.logo,
    provider: PUBLIC_TV_PROVIDER,
  };
}

type PickerTab = "movies" | "tv";

interface RoomTvChannelListProps {
  enabled: boolean;
  keyword: string;
  switchingKey?: string | null;
  disabled?: boolean;
  actionLabel?: string;
  onSelect: (channel: TvChannel) => void;
}

/** Danh sach kenh truyen hinh truc tiep tai qua /api/tv/channels de dung chung cho Phong & Sanh. */
export function RoomTvChannelList({
  enabled,
  keyword,
  switchingKey = null,
  disabled = false,
  actionLabel = "Chọn kênh",
  onSelect,
}: RoomTvChannelListProps) {
  const [channels, setChannels] = useState<TvChannel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fetchedRef = useRef(false);

  const fetchChannels = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/tv/channels", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: TvChannel[];
        message?: string;
      } | null;
      if (!res.ok || !json?.success || !Array.isArray(json.data)) {
        throw new Error(json?.message ?? "Không tải được danh sách kênh truyền hình.");
      }
      fetchedRef.current = true;
      setChannels(json.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách kênh.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!enabled || fetchedRef.current) return;
    void fetchChannels();
  }, [enabled]);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return channels;
    return channels.filter(
      (ch) =>
        ch.name.toLowerCase().includes(q) ||
        (ch.group && ch.group.toLowerCase().includes(q)),
    );
  }, [channels, keyword]);

  if (loading && channels.length === 0) {
    return (
      <div className="mt-4 space-y-2">
        <div className="skeleton h-12 rounded-xl" />
        <div className="skeleton h-12 rounded-xl" />
        <div className="skeleton h-12 rounded-xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="mt-4 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-center text-xs text-red-400">
        <p>{error}</p>
        <button
          type="button"
          onClick={() => void fetchChannels()}
          className="mt-2 rounded-full border border-red-400/50 px-3 py-1 font-semibold hover:bg-red-500/20"
        >
          Thử lại
        </button>
      </div>
    );
  }

  if (filtered.length === 0) {
    return (
      <p className="mt-4 py-6 text-center text-xs text-muted">
        Không tìm thấy kênh truyền hình phù hợp.
      </p>
    );
  }

  return (
    <ul className="mt-4 max-h-80 space-y-2 overflow-y-auto pr-1">
      {filtered.map((ch) => {
        const key = `tv:${ch.id}`;
        const busy = switchingKey === key;
        return (
          <li key={ch.id + ch.url}>
            <button
              type="button"
              disabled={disabled}
              onClick={() => onSelect(ch)}
              className="flex w-full items-center gap-3 rounded-xl border border-border bg-bg/60 p-2.5 text-left transition hover:border-brand/50 hover:bg-surface-hover disabled:opacity-50"
            >
              <div className="grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-surface p-1">
                {ch.logo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={ch.logo}
                    alt={ch.name}
                    loading="lazy"
                    className="max-h-full max-w-full object-contain"
                  />
                ) : (
                  <span className="text-[10px] font-bold text-muted">LIVE</span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-fg">{ch.name}</p>
                <p className="truncate text-[11px] text-muted">{ch.group || "Truyền hình trực tiếp"}</p>
              </div>
              <span className="shrink-0 rounded-full bg-brand px-3 py-1 text-xs font-bold text-brand-fg">
                {busy ? "Đang mở..." : actionLabel}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

interface RoomMovieSearchModalProps {
  open: boolean;
  switchingKey?: string | null;
  onClose: () => void;
  onSelect: (movie: RoomSuggestMovie) => void;
}

/**
 * Hop thoai tim phim hoac kenh truyen hinh nhanh ngay trong phong xem chung,
 * giu nguoi dung o lai /xem-chung/[roomId].
 */
export function RoomMovieSearchModal({
  open,
  switchingKey = null,
  onClose,
  onSelect,
}: RoomMovieSearchModalProps) {
  const [tab, setTab] = useState<PickerTab>("movies");
  const [keyword, setKeyword] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const {
    trimmed,
    movies,
    totalMovies,
    hasMore,
    searching,
    loadingMore,
    error,
    loadMore,
    retry,
  } = useRoomMovieSearch({ keyword, enabled: open && tab === "movies" });

  useEffect(() => {
    if (!open) return;
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 20);

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !switchingKey) {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.clearTimeout(focusTimer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, switchingKey, onClose]);

  if (!open) return null;

  const isBusy = Boolean(switchingKey);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Đổi phim hoặc kênh truyền hình cho phòng"
      className="fixed inset-0 z-50 grid place-items-center p-4"
    >
      <button
        type="button"
        aria-label="Đóng"
        disabled={isBusy}
        onClick={onClose}
        className="fixed inset-0 bg-black/75 backdrop-blur-sm"
      />

      <div className="relative z-10 w-full min-w-0 max-w-lg overflow-hidden rounded-2xl border border-border bg-surface p-4 shadow-2xl sm:p-5">
        <div className="flex min-w-0 items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-bold text-fg">Đổi nội dung phát cho phòng</h2>
            <p className="mt-0.5 text-xs text-muted">
              Chọn phim hoặc kênh truyền hình trực tiếp để phát cho tất cả thành viên.
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="Đóng"
            className="grid size-8 shrink-0 place-items-center rounded-full text-muted transition hover:bg-surface-hover hover:text-fg disabled:opacity-50"
          >
            <CloseIcon width={17} height={17} />
          </button>
        </div>

        <div className="mt-3 inline-flex rounded-full border border-border bg-bg/70 p-0.5 text-xs font-semibold">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setTab("movies")}
            className={`rounded-full px-3.5 py-1.5 transition ${
              tab === "movies" ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
            }`}
          >
            Phim
          </button>
          <button
            type="button"
            disabled={isBusy}
            onClick={() => setTab("tv")}
            className={`rounded-full px-3.5 py-1.5 transition ${
              tab === "tv" ? "bg-brand text-brand-fg" : "text-muted hover:text-fg"
            }`}
          >
            Truyền hình
          </button>
        </div>

        <div className="relative mt-3">
          <ThinSearchIcon
            width={17}
            height={17}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            ref={inputRef}
            type="search"
            value={keyword}
            disabled={isBusy}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder={
              tab === "tv" ? "Lọc tên kênh hoặc nhóm kênh (VTV, HTV...)..." : "Nhập tên phim muốn đổi sang..."
            }
            className="h-11 w-full rounded-xl border border-border bg-bg/70 pl-10 pr-3 text-sm text-fg outline-none transition focus:border-brand disabled:opacity-60"
          />
        </div>

        {tab === "movies" ? (
          <RoomSearchResultList
            trimmed={trimmed}
            movies={movies}
            totalMovies={totalMovies}
            hasMore={hasMore}
            searching={searching}
            loadingMore={loadingMore}
            error={error}
            disabled={isBusy}
            emptyPrompt="Nhập ít nhất 2 ký tự để tìm phim."
            maxHeightClass="max-h-80"
            actionLabel={(movie) =>
              switchingKey === `${movie.provider}:${movie.slug}` ? "Đang đổi..." : "Chọn phim"
            }
            onSelect={onSelect}
            onLoadMore={() => void loadMore()}
            onRetry={retry}
          />
        ) : (
          <RoomTvChannelList
            enabled={open && tab === "tv"}
            keyword={keyword}
            switchingKey={switchingKey}
            disabled={isBusy}
            actionLabel="Chọn kênh"
            onSelect={(ch) => onSelect(tvChannelToSearchMovie(ch))}
          />
        )}
      </div>
    </div>
  );
}
