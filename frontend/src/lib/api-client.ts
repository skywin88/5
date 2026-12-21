import { PROVIDER_PARAM } from "@/lib/provider-alias";
import type { MovieSummary } from "@/lib/types";

export interface RelatedMoviesResult {
  movies: MovieSummary[];
  reason?: string;
}

/** Lay phim de xuat tuc thi qua proxy cung goc /api/movies/related (chi chay o trinh duyet). */
export async function fetchRelatedMovies(
  slug: string,
  provider?: string,
  keywords?: string[],
  signal?: AbortSignal,
): Promise<RelatedMoviesResult> {
  const qs = new URLSearchParams({ slug });
  if (provider) qs.set(PROVIDER_PARAM, provider);
  const cleanKw = (keywords ?? []).map((k) => k.trim()).filter(Boolean).slice(0, 4);
  if (cleanKw.length > 0) qs.set("keywords", cleanKw.join(","));
  const res = await fetch(`/api/movies/related?${qs.toString()}`, {
    cache: "no-store",
    signal,
  });
  if (!res.ok) return { movies: [] };
  const json = (await res.json().catch(() => null)) as { data?: RelatedMoviesResult } | null;
  return json?.data ?? { movies: [] };
}

/** Doi duong phu de tu API thanh duong cung goc /api/subtitle?key=... */
export function subtitleUrl(raw: string): string {
  try {
    const key = new URL(raw, "http://local").searchParams.get("key");
    return key ? `/api/subtitle?key=${encodeURIComponent(key)}` : raw;
  } catch {
    return raw;
  }
}
