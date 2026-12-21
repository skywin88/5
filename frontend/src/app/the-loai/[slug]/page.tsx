import { MovieListView } from "@/components/movie/MovieListView";
import { ErrorState } from "@/components/ui/States";
import { api, errorMessage, isUnreachable, safe } from "@/lib/api";
import { serverCategories } from "@/lib/api-server";
import { readPage, readProvider, withProvider } from "@/lib/nav";
import { PROVIDER_PARAM, PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import type { MovieSummary, PageResponse, ProviderCode, Taxonomy } from "@/lib/types";

export async function generateMetadata({ params }: PageProps<"/the-loai/[slug]">) {
  const { slug } = await params;
  const categories = await safe(serverCategories(), [] as Taxonomy[]);
  const name = categories.find((item) => item.slug === slug)?.name ?? slug;
  return { title: `Phim ${name}` };
}

export default async function CategoryPage({
  params,
  searchParams,
}: PageProps<"/the-loai/[slug]">) {
  const { slug } = await params;
  const search = await searchParams;

  const provider = readProvider(search.sv ?? search.provider);
  const page = readPage(search.page);
  const basePath = `/the-loai/${slug}`;

  let result: PageResponse<MovieSummary> | null = null;
  let failure: string | null = null;
  let unreachable = false;

  const [categories, listOutcome] = await Promise.all([
    safe(serverCategories(), [] as Taxonomy[]),
    api
      .listByCategory(slug, { page, limit: 24, provider })
      .then((data) => ({ data, error: null as unknown }))
      .catch((error: unknown) => ({ data: null, error })),
  ]);
  const current = categories.find((item) => item.slug === slug);

  if (listOutcome.data) {
    result = listOutcome.data;
  } else if (listOutcome.error) {
    failure = errorMessage(listOutcome.error);
    unreachable = isUnreachable(listOutcome.error);
  }

  if (!result) {
    return (
      <div className="px-4 py-5 sm:px-6">
        <ErrorState message={failure ?? "Không tải được danh sách phim."} unreachable={unreachable} />
      </div>
    );
  }

  return (
    <MovieListView
      title={`Phim ${current?.name ?? slug}`}
      page={result}
      basePath={basePath}
      chips={categoryChips(categories, slug, provider)}
      query={{ [PROVIDER_PARAM]: provider === PUBLIC_DEFAULT_PROVIDER ? undefined : provider }}
    />
  );
}

/** Dai chip liet ke cac the loai khac de nhay nhanh giua chung. */
function categoryChips(categories: Taxonomy[], activeSlug: string, provider: ProviderCode) {
  return categories.map((category) => ({
    label: category.name,
    href: withProvider(`/the-loai/${category.slug}`, provider),
    active: category.slug === activeSlug,
  }));
}
