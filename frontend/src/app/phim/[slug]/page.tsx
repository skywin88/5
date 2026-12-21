import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { RelatedMovies } from "@/components/movie/RelatedMovies";
import { FilmIcon, SearchIcon } from "@/components/ui/icons";
import { ErrorState } from "@/components/ui/States";
import { MovieCast } from "@/components/watch/MovieCast";
import type { GalleryImage } from "@/components/watch/MovieGallery";
import { MovieInfoClient } from "@/components/watch/MovieInfoClient";
import { api, ApiRequestError, errorMessage, isUnreachable, safe } from "@/lib/api";
import { serverDetail } from "@/lib/api-server";
import { stripHtml } from "@/lib/format";
import { episodeSlugOf, movieInfoHref, watchEpisodeHref } from "@/lib/movie-routes";
import { readProvider } from "@/lib/nav";
import { maskPublicPayload } from "@/lib/opaque-url";
import { PUBLIC_DEFAULT_PROVIDER, PUBLIC_NODE4_PROVIDER, PUBLIC_NODE5_PROVIDER } from "@/lib/provider-alias";
import { extractBrandName, fetchPublicSeo, formatSeoTemplate, splitSeoKeywords } from "@/lib/seo";
import { pickPreferredServerIndex } from "@/lib/stream";
import type { MovieDetail, MovieSummary, ProviderCode } from "@/lib/types";

const FALLBACK_PROVIDERS = [PUBLIC_DEFAULT_PROVIDER, PUBLIC_NODE5_PROVIDER, PUBLIC_NODE4_PROVIDER] as const;

export async function generateMetadata({
  params,
  searchParams,
}: PageProps<"/phim/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const resolved = await searchParams;
  const provider = readProvider(resolved.sv ?? resolved.provider);
  const [movie, seo] = await Promise.all([
    safe(serverDetail(slug, provider), null),
    fetchPublicSeo(),
  ]);

  if (!movie) {
    return { title: "Không tìm thấy phim" };
  }

  const brand = extractBrandName(seo);
  const plainContent = stripHtml(movie.content);
  const templateVars = {
    name: movie.name,
    originName: movie.originName,
    year: movie.year,
    brand,
    quality: movie.quality,
    lang: movie.lang,
    description: plainContent.slice(0, 160),
  };

  const rawTitleTemplate = seo.movieTitleTemplate || "{name}";
  const formattedTitle = formatSeoTemplate(rawTitleTemplate, templateVars) || movie.name;
  const includesBrand = /\{brand\}|%brand%/i.test(rawTitleTemplate) ||
    formattedTitle.toLowerCase().includes(brand.toLowerCase());

  const formattedDesc = seo.movieDescTemplate
    ? formatSeoTemplate(seo.movieDescTemplate, templateVars)
    : "";
  const description = formattedDesc || plainContent.slice(0, 180) || undefined;
  const ogImage = movie.posterUrl || movie.thumbUrl || seo.defaultOgImage || undefined;
  const keywords = splitSeoKeywords(seo.keywords, [
    movie.name,
    movie.originName,
    ...movie.categories.map((c) => c.name),
  ]);

  return {
    title: includesBrand ? { absolute: formattedTitle } : formattedTitle,
    description,
    ...(keywords.length > 0 ? { keywords } : {}),
    alternates: {
      canonical: movieInfoHref(movie.slug, movie.provider),
    },
    openGraph: {
      title: formattedTitle,
      description,
      type: "video.movie",
      images: ogImage ? [ogImage] : undefined,
    },
  };
}

export default async function MoviePage({ params, searchParams }: PageProps<"/phim/[slug]">) {
  const { slug } = await params;
  const resolvedSearch = await searchParams;
  const provider = readProvider(resolvedSearch.sv ?? resolvedSearch.provider);
  const autoPlay = resolvedSearch.play === "1";
  const initialServerIndex = parsePositiveInt(resolvedSearch.server);
  const initialEpisodeIndex = parsePositiveInt(resolvedSearch.ep);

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
    const searchKeyword = slug.replace(/-/g, " ").trim();
    const searchHref = searchKeyword
      ? `/tim-kiem?keyword=${encodeURIComponent(searchKeyword)}`
      : "/tim-kiem";

    return (
      <div className="mx-auto flex min-h-[60vh] max-w-xl items-center justify-center px-4 py-12">
        <div className="w-full rounded-2xl border border-border bg-surface/85 px-6 py-10 text-center shadow-lg backdrop-blur-md sm:px-8">
          <span className="mx-auto mb-4 grid size-14 place-items-center rounded-full border border-border bg-surface-hover text-brand">
            <FilmIcon width={26} height={26} />
          </span>
          <h1 className="text-lg font-bold text-fg sm:text-xl">
            Phim hiện chưa khả dụng từ nguồn phát
          </h1>
          <p className="mt-2 text-sm text-muted">
            Tác phẩm này hiện chưa có hoặc tạm gián đoạn trên các nguồn phát. Bạn có thể tìm thử
            bằng tên phim hoặc quay về trang chủ phim.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Link
              href={searchHref}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full bg-brand px-5 text-xs font-bold uppercase tracking-wider text-brand-fg transition hover:brightness-110"
            >
              <SearchIcon width={16} height={16} />
              <span>Tìm kiếm phim</span>
            </Link>
            <Link
              href="/phimhay"
              className="inline-flex h-10 items-center justify-center rounded-full border border-border bg-chip px-5 text-xs font-semibold text-fg transition hover:bg-chip-hover"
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
      <div className="px-4 py-5 sm:px-6">
        <ErrorState message={failure ?? "Không tải được thông tin phim."} unreachable={unreachable} />
      </div>
    );
  }

  // Link cu (?play=1) hoac nut Phat nhanh chuyen thang sang trang xem phim chuyen dung.
  if (autoPlay) {
    const playableServers = movie.servers.filter((s) => s.episodes.length > 0);
    const candidateServers = playableServers.length > 0 ? playableServers : movie.servers;
    const preferredServer =
      initialServerIndex !== null && candidateServers[initialServerIndex]?.episodes.length
        ? initialServerIndex
        : pickPreferredServerIndex(candidateServers, movie.provider);
    const serverEpisodes = candidateServers[preferredServer]?.episodes ?? [];
    const rawEpIdx = initialEpisodeIndex ?? 0;
    const epIdx = serverEpisodes[rawEpIdx] ? rawEpIdx : 0;
    const ep = serverEpisodes[epIdx] ?? candidateServers[0]?.episodes[0];

    redirect(
      watchEpisodeHref({
        slug: movie.slug,
        episodeSlug: episodeSlugOf(ep, epIdx),
        provider: movie.provider,
        serverIndex: preferredServer,
      }),
    );
  }

  // Dien vien va anh nen tu TheMovieDB. Loi hoac thieu khoa TMDB khong duoc lam hong
  // trang thong tin, nen di qua `safe`; thieu thi do ve ten tho / anh tu nguon phim.
  const tmdb = movie.tmdb;
  const activeProvider = movie.provider || provider;
  const [related, tmdbDetail] = await Promise.all([
    loadRelated(movie, activeProvider),
    tmdb?.id ? safe(api.tmdbMovie(tmdb.id, tmdb.type === "tv" ? "tv" : "movie"), null) : null,
  ]);
  const tmdbCast = tmdbDetail?.cast ?? [];
  const tmdbImages = collectGalleryImages(movie, tmdbDetail);
  const hasCast = tmdbCast.length > 0 || movie.actors.length > 0;
  const jsonLdDescription = stripHtml(movie.content).slice(0, 320);
  const jsonLdImage = movie.posterUrl || movie.thumbUrl || tmdbDetail?.posterUrl || null;
  const jsonLdGenres = movie.categories.map((cat) => cat.name).filter(Boolean);
  const schemaType =
    movie.type === "series" || movie.servers.some((s) => s.episodes.length > 1)
      ? "TVSeries"
      : "Movie";
  const movieJsonLd = {
    "@context": "https://schema.org",
    "@type": schemaType,
    name: movie.name,
    ...(movie.originName ? { alternateName: movie.originName } : {}),
    ...(movie.year
      ? {
          dateCreated: String(movie.year),
          copyrightYear: movie.year,
        }
      : {}),
    ...(jsonLdImage ? { image: jsonLdImage } : {}),
    ...(jsonLdDescription ? { description: jsonLdDescription } : {}),
    ...(jsonLdGenres.length > 0 ? { genre: jsonLdGenres } : {}),
    ...(movie.actors.length > 0
      ? { actor: movie.actors.slice(0, 10).map((actorName) => ({ "@type": "Person", name: actorName })) }
      : {}),
    ...(movie.directors.length > 0
      ? {
          director: movie.directors
            .slice(0, 5)
            .map((directorName) => ({ "@type": "Person", name: directorName })),
        }
      : {}),
  };

  const maskedPayload = maskPublicPayload({
    movie,
    related: related.movies,
    backdropUrl: tmdbDetail?.backdropUrl ?? null,
    tmdbImages,
  });

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(movieJsonLd).replace(/</g, "\\u003c"),
        }}
      />
      <MovieInfoClient
        key={`${movie.provider}:${movie.slug}`}
        movie={maskedPayload.movie}
        backdropUrl={maskedPayload.backdropUrl}
        tmdbImages={maskedPayload.tmdbImages}
        cast={hasCast ? <MovieCast cast={tmdbCast} actors={movie.actors} /> : null}
        related={
          <RelatedMovies
            movies={maskedPayload.related}
            reason={related.reason}
            slug={movie.slug}
            provider={movie.provider}
            movieKeywords={movie.categories.map((cat) => cat.name)}
          />
        }
      />
    </>
  );
}

function parsePositiveInt(raw: string | string[] | undefined): number | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function collectGalleryImages(
  movie: MovieDetail,
  tmdbDetail: { backdropUrl?: string | null; posterUrl?: string | null } | null,
): GalleryImage[] {
  const candidates: Array<{ url: string | null | undefined; label: string }> = [
    { url: tmdbDetail?.backdropUrl, label: `${movie.name} — Ảnh nền` },
    { url: movie.thumbUrl, label: `${movie.name} — Ảnh ngang` },
    { url: tmdbDetail?.posterUrl, label: `${movie.name} — Poster` },
    { url: movie.posterUrl, label: `${movie.name} — Ảnh bìa` },
  ];

  const seen = new Set<string>();
  const images: GalleryImage[] = [];
  for (const item of candidates) {
    const clean = item.url?.trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    images.push({ url: clean, label: item.label });
  }
  return images;
}

/**
 * Goi y phim theo the loai dau tien, khong co thi theo quoc gia, cuoi cung la
 * phim moi cap nhat. Loi o buoc nay khong duoc lam hong trang xem phim nen
 * moi truy van deu di qua `safe`.
 */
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
