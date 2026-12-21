"use client";

import Link from "next/link";
import type { ReactNode } from "react";

import { MovieCard } from "@/components/movie/MovieCard";
import { PlayIcon, TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";
import { toSummary, useFavorites, useSnapshotImageHeal, useWatchHistory } from "@/lib/library";
import { movieInfoHref, watchEpisodeHref } from "@/lib/movie-routes";

/**
 * Hai trang cua thu vien ca nhan. Du lieu nam trong localStorage nen ca hai
 * deu la client component; lan render dau tren server la danh sach rong,
 * sau khi hydrate moi co noi dung that.
 */

export function FavoritesView() {
  const { favorites, remove, clear, refreshImages } = useFavorites();
  const requestHeal = useSnapshotImageHeal(refreshImages);

  return (
    <LibraryShell
      title="Phim đã lưu"
      count={favorites.length}
      onClear={favorites.length > 0 ? clear : undefined}
      clearLabel="Xoá tất cả phim đã lưu"
      empty={
        <EmptyLibrary
          title="Chưa lưu phim nào"
          description="Bấm dấu trang ở góc ảnh phim để lưu lại xem sau. Danh sách này chỉ nằm trên trình duyệt của bạn."
        />
      }
    >
      {favorites.map((entry) => (
        <MovieCard
          key={`${entry.provider}:${entry.slug}`}
          movie={toSummary(entry)}
          variant="portrait"
          onImageExhausted={() => requestHeal(entry)}
          footnote={relativeTime(new Date(entry.savedAt).toISOString()) ?? undefined}
          action={
            <RemoveButton
              label={`Bỏ lưu ${entry.name}`}
              onClick={() => remove(entry.slug, entry.provider)}
            />
          }
        />
      ))}
    </LibraryShell>
  );
}

export function HistoryView() {
  const { history, remove, clear, refreshImages } = useWatchHistory();
  const requestHeal = useSnapshotImageHeal(refreshImages);

  return (
    <LibraryShell
      title="Đang xem"
      count={history.length}
      onClear={history.length > 0 ? clear : undefined}
      clearLabel="Xoá lịch sử xem"
      empty={
        <EmptyLibrary
          title="Chưa có phim nào đang xem"
          description="Mở một bộ phim và bắt đầu xem, VuaPhim sẽ nhớ tập bạn đang xem dở để lần sau mở lại đúng chỗ đó."
        />
      }
    >
      {history.map((entry) => {
        const infoHref = movieInfoHref(entry.slug, entry.provider);
        const episodeSlug =
          entry.episodeSlug?.trim() ||
          (entry.episodeIndex >= 0 ? `tap-${entry.episodeIndex + 1}` : null);
        const resumeHref = episodeSlug
          ? watchEpisodeHref({
              slug: entry.slug,
              episodeSlug,
              provider: entry.provider,
              serverIndex: entry.serverIndex,
            })
          : `${infoHref}${infoHref.includes("?") ? "&" : "?"}play=1`;
        return (
          <MovieCard
            key={`${entry.provider}:${entry.slug}`}
            movie={toSummary(entry)}
            variant="portrait"
            onImageExhausted={() => requestHeal(entry)}
            footnote={watchNote(entry.episodeName, entry.watchedAt)}
            action={
              <div className="flex items-center gap-1">
                <Link
                  href={resumeHref}
                  aria-label={`Xem tiếp ${entry.name}`}
                  title="Xem tiếp ngay"
                  className="grid size-8 place-items-center rounded-full text-brand transition hover:bg-brand/15"
                >
                  <PlayIcon width={16} height={16} />
                </Link>
                <RemoveButton
                  label={`Xoá ${entry.name} khỏi lịch sử`}
                  onClick={() => remove(entry.slug, entry.provider)}
                />
              </div>
            }
          />
        );
      })}
    </LibraryShell>
  );
}

function watchNote(episodeName: string | null, watchedAt: number): string {
  const when = relativeTime(new Date(watchedAt).toISOString());
  const episode = episodeName ? `Đang xem ${episodeName}` : "Đang xem";
  return when ? `${episode} • ${when}` : episode;
}

function LibraryShell({
  title,
  count,
  onClear,
  clearLabel,
  empty,
  children,
}: {
  title: string;
  count: number;
  onClear?: () => void;
  clearLabel: string;
  empty: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="px-5 pb-14 pt-6 sm:px-8 md:pt-8 lg:px-12">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-fg sm:text-2xl">{title}</h1>
          <p className="mt-1 text-sm text-muted" suppressHydrationWarning>
            {count > 0 ? `${count} phim • lưu trên trình duyệt này` : "Lưu trên trình duyệt này"}
          </p>
        </div>

        {onClear && (
          <button
            type="button"
            onClick={onClear}
            aria-label={clearLabel}
            className="flex h-9 items-center gap-2 rounded-full bg-chip px-4 text-sm font-medium text-fg transition hover:bg-chip-hover"
          >
            <TrashIcon width={18} height={18} />
            Xoá tất cả
          </button>
        )}
      </div>

      {count === 0 ? (
        empty
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {children}
        </div>
      )}
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid size-8 place-items-center rounded-full text-muted transition hover:bg-surface-hover hover:text-fg"
    >
      <TrashIcon width={18} height={18} />
    </button>
  );
}

function EmptyLibrary({ title, description }: { title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl bg-surface px-6 py-16 text-center">
      <h2 className="text-lg font-medium text-fg">{title}</h2>
      <p className="mt-2 max-w-md text-sm text-muted">{description}</p>
      <Link
        href="/phimhay"
        className="mt-6 rounded-full bg-chip-active px-4 py-2 text-sm font-medium text-chip-active-fg transition hover:opacity-90"
      >
        Khám phá phim mới
      </Link>
    </div>
  );
}
