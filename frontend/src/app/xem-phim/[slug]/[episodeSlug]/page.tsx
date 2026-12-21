import type { Metadata } from "next";
import Link from "next/link";

import { FilmIcon } from "@/components/ui/icons";
import { ErrorState } from "@/components/ui/States";
import { MovieWatchClient } from "@/components/watch/MovieWatchClient";
import { api, ApiRequestError, errorMessage, isUnreachable, safe } from "@/lib/api";
import { serverDetail } from "@/lib/api-server";
import { stripHtml } from "@/lib/format";
import { movieInfoHref, resolveEpisodePosition } from "@/lib/movie-routes";
import { readProvider } from "@/lib/nav";
import { PUBLIC_DEFAULT_PROVIDER, PUBLIC_NODE4_PROVIDER, PUBLIC_NODE5_PROVIDER } from "@/lib/provider-alias";
import { extractBrandName, fetchPublicSeo, formatSeoTemplate, splitSeoKeywords } from "@/lib/seo";
import { pickPreferredServerIndex } from "@/lib/stream";
import type { MovieDetail, MovieSummary, ProviderCode } from "@/lib/types";

const FALLBACK_PROVIDERS = [PUBLIC_DEFAULT_PROVIDER, PUBLIC_NODE5_PROVIDER, PUBLIC_NODE4_PROVIDER] as const;

interface WatchPageProps {
  params: Promise<{ slug: string; episodeSlug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export async function generateMetadata({ params, searchParams }: WatchPageProps): Promise<Metadata> {
  const { slug, episodeSlug } = await params;
  const resolvedSearch = await searchParams;
  const provider = readProvider(resolvedSearch.sv ?? resolvedSearch.provider);
  const serverIdx = parseServerIndex(resolvedSearch.server);
  const decodedEpSlug = safeDecodeSegment(episodeSlug);

  const [movie, seo] = await Promise.all([safe(serverDetail(slug, provider), null), fetchPublicSeo()]);
  if (!movie) return { title: "Không tìm thấy phim" };

  const servers = movie.servers.filter((server) => server.episodes.length > 0);
  const preferredServer = pickPreferredServerIndex(servers, movie.provider);
  const { serverIndex, episodeIndex } = resolveEpisodePosition(
    servers,
    decodedEpSlug,
    serverIdx,
    preferredServer,
  );
  const ep = servers[serverIndex]?.episodes[episodeIndex];
  const watchTitle = `${movie.name}${ep?.name ? ` - ${ep.name}` : ""}`;

  const brand = extractBrandName(seo);
  const plainContent = stripHtml(movie.content);
  const templateVars = {
    name: watchTitle,
    originName: movie.originName,
    year: movie.year,
    brand,
    quality: movie.quality,
    lang: movie.lang,
    description: plainContent.slice(0, 160),
  };

  const rawTitleTemplate = seo.movieTitleTemplate || "{name}";
  const formattedTitle = formatSeoTemplate(rawTitleTemplate, templateVars) || watchTitle;
  const includesBrand =
    /\{brand\}|%brand%/i.test(rawTitleTemplate) ||
    formattedTitle.toLowerCase().includes(brand.toLowerCase());
  const formattedDesc = seo.movieDescTemplate ? formatSeoTemplate(seo.movieDescTemplate, templateVars) : "";
  const description = formattedDesc || plainContent.slice(0, 180) || undefined;
  const ogImage = movie.posterUrl || movie.thumbUrl || seo.defaultOgImage || undefined;
  const keywords = splitSeoKeywords(seo.keywords, [
    movie.name,
    movie.originName,
    ep?.name ?? "",
    ...movie.categories.map((c) => c.name),
  ]);

  return {
    title: includesBrand ? { absolute: formattedTitle } : formattedTitle,
    description,
    ...(keywords.length > 0 ? { keywords } : {}),
    openGraph: {
      title: formattedTitle,
      description,
      type: "video.movie",
      images: ogImage ? [ogImage] : undefined,
    },
  };
}

export default async function WatchEpisodePage({ params, searchParams }: WatchPageProps) {
  const { slug, episodeSlug } = await params;
  const resolvedSearch = await searchParams;
  const provider = readProvider(resolvedSearch.sv ?? resolvedSearch.provider);
  const serverIdx = parseServerIndex(resolvedSearch.server);
  const decodedEpSlug = safeDecodeSegment(episodeSlug);

  let movie: MovieDetail | null = null;
  let failure: string | null = null;
  let unreachable = false;
  let missing = false;

  try {
    movie = await serverDetail(slug, provider);
  } catch (error) {
    missing = error instanceof ApiRequestError && error.isNotFound;
    failure = errorMessage(error);
    unreachable = isUnreachable(error);
  }

  if (missing && !movie) {
    const altProviders = FALLBACK_PROVIDERS.filter((alt) => alt !== provider);
    const fallbackResults = await Promise.all(
      altProviders.map((altProvider) => safe(serverDetail(slug, altProvider), null)),
    );
    movie = fallbackResults.find(Boolean) ?? null;
  }

  if (missing && !movie) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center px-4 py-12">
        <div className="motion-fade-up w-full rounded-2xl border border-border bg-surface/95 px-6 py-10 text-center shadow-lg sm:px-8">
          <span className="mx-auto mb-4 grid size-14 place-items-center rounded-full border border-border bg-surface-hover text-brand">
            <FilmIcon width={26} height={26} />
          </span>
          <h1 className="text-lg font-bold text-fg sm:text-xl">
            Phim hoặc tập phim hiện chưa khả dụng
          </h1>
          <p className="mt-2 text-sm text-muted">
            Nguồn phát cho tập phim này tạm thời không phản hồi hoặc chưa sẵn sàng.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href={slug.trim() ? movieInfoHref(slug, provider) : "/phimhay"}
              className="motion-btn inline-flex h-10 items-center justify-center rounded-full bg-brand px-5 text-xs font-bold uppercase tracking-wider text-brand-fg hover:brightness-110"
            >
              Về trang thông tin phim
            </Link>
            <Link
              href="/phimhay"
              className="motion-btn inline-flex h-10 items-center justify-center rounded-full border border-border bg-chip px-5 text-xs font-semibold text-fg hover:bg-chip-hover"
            >
              Về trang chủ phim
            </Link>
          </div>
        </div>
      </div>
    );
  }
  if (!movie) {
    return (
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-10">
        <ErrorState message={failure ?? "Không tải được thông tin phim."} unreachable={unreachable} />
      </div>
    );
  }

  const related = await loadRelated(movie, movie.provider || provider);

  return (
    <MovieWatchClient
      key={`${movie.provider}:${movie.slug}`}
      movie={movie}
      initialEpisodeSlug={decodedEpSlug}
      initialServerIndex={serverIdx}
      initialRelated={{
        movies: related.movies,
        reason: related.reason,
      }}
    />
  );
}

function safeDecodeSegment(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function parseServerIndex(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

/** Tai song song goi y cung the loai / quoc gia, fallback ve phim moi cap nhat. */
async function loadRelated(
  movie: MovieDetail,
  provider: ProviderCode,
): Promise<{ movies: MovieSummary[]; reason?: string }> {
  const params = { limit: 12, provider } as const;
  const category = movie.categories[0];
  const country = movie.countries[0];

  const [categoryPage, countryPage] = await Promise.all([
    category ? safe(api.listByCategory(category.slug, params), null) : Promise.resolve(null),
    country ? safe(api.listByCountry(country.slug, params), null) : Promise.resolve(null),
  ]);

  const byCategory = exclude(categoryPage?.items, movie.slug);
  if (category && byCategory.length > 0) {
    return { movies: byCategory, reason: `cùng thể loại ${category.name}` };
  }

  const byCountry = exclude(countryPage?.items, movie.slug);
  if (country && byCountry.length > 0) {
    return { movies: byCountry, reason: `cùng quốc gia ${country.name}` };
  }

  const page = await safe(api.latest(params), null);
  return { movies: exclude(page?.items, movie.slug), reason: "mới cập nhật" };
}

function exclude(items: MovieSummary[] | undefined, slug: string): MovieSummary[] {
  const seen = new Set<string>();
  const result: MovieSummary[] = [];
  for (const item of items ?? []) {
    if (!item?.slug || item.slug === slug) continue;
    const key = `${item.provider ?? PUBLIC_DEFAULT_PROVIDER}:${item.slug}`;
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(item);
    if (result.length >= 10) break;
  }
  return result;
}
