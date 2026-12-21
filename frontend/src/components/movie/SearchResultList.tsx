"use client";

import { useMemo, useState } from "react";

import { MovieRow } from "@/components/movie/MovieRow";
import { EmptyState } from "@/components/ui/States";
import type { MovieSummary, ProviderCode } from "@/lib/types";

type ReleaseFilter = "all" | "vietsub" | "thuyet-minh" | "long-tieng";

const RELEASE_FILTERS: Array<{ id: ReleaseFilter; label: string }> = [
  { id: "all", label: "Tất cả bản phát" },
  { id: "vietsub", label: "Vietsub" },
  { id: "thuyet-minh", label: "Thuyết minh" },
  { id: "long-tieng", label: "Lồng tiếng" },
];

function matchesRelease(lang: string | null | undefined, filter: ReleaseFilter): boolean {
  if (filter === "all") return true;
  const text = (lang ?? "").toLowerCase();
  if (filter === "vietsub") return text.includes("vietsub") || text.includes("phụ đề");
  if (filter === "thuyet-minh") return text.includes("thuyết minh");
  if (filter === "long-tieng") return text.includes("lồng tiếng");
  return true;
}

interface SearchResultListProps {
  movies: MovieSummary[];
  provider: ProviderCode;
  keyword: string;
}

/**
 * Danh sach ket qua tim kiem kem bo loc ban phat (Vietsub, Thuyet minh, Long tieng)
 * ngay trong trang Tim kiem.
 */
export function SearchResultList({ movies, provider, keyword }: SearchResultListProps) {
  const [release, setRelease] = useState<ReleaseFilter>("all");

  const filtered = useMemo(
    () => movies.filter((movie) => matchesRelease(movie.lang, release)),
    [movies, release],
  );

  return (
    <div>
      {movies.length > 0 && (
        <div className="mb-6 flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-muted">
            Bản phát:
          </span>
          {RELEASE_FILTERS.map((item) => {
            const active = release === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={active}
                onClick={() => setRelease(item.id)}
                className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                  active
                    ? "border-brand bg-brand text-brand-fg"
                    : "border-border bg-chip text-fg/85 hover:bg-chip-hover"
                }`}
              >
                {item.label}
              </button>
            );
          })}
          {release !== "all" && (
            <span className="ml-1 text-xs text-muted">
              ({filtered.length}/{movies.length} kết quả trang này)
            </span>
          )}
        </div>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          title={`Không có kết quả khớp "${keyword}"`}
          description="Thử chọn 'Tất cả bản phát', rút ngắn từ khoá hoặc chuyển sang máy chủ khác phía trên."
        />
      ) : (
        <ul className="flex flex-col gap-5">
          {filtered.map((movie, index) => (
            <li key={`${movie.slug}-${index}`}>
              <MovieRow movie={movie} provider={provider} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
