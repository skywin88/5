import type { ReactNode } from "react";

import { ChipBar, type Chip } from "@/components/movie/ChipBar";
import { MovieGrid } from "@/components/movie/MovieGrid";
import { Pagination } from "@/components/movie/Pagination";
import { EmptyState, PageHeading } from "@/components/ui/States";
import { formatCount } from "@/lib/format";
import type { MovieSummary, PageResponse } from "@/lib/types";

interface MovieListViewProps {
  title: string;
  page: PageResponse<MovieSummary>;
  basePath: string;
  chips?: Chip[];
  query?: Record<string, string | undefined>;
  /** An dong tom tat so luong khi trang da co tieu de rieng. */
  hideSummary?: boolean;
  /** Khoi chen giua dai chip va tieu de, vi du dai "Tiep tuc xem". */
  beforeContent?: ReactNode;
  /** Mo thang trang xem tap dau thay vi trang chi tiet. */
  directWatch?: boolean;
}

/**
 * Bo cuc dung chung cho moi trang danh sach: dai chip, tieu de,
 * luoi phim va phan trang.
 */
export function MovieListView({
  title,
  page,
  basePath,
  chips = [],
  query = {},
  hideSummary = false,
  beforeContent,
  directWatch = false,
}: MovieListViewProps) {
  const { items, meta, provider } = page;

  const subtitle = hideSummary
    ? undefined
    : `${formatCount(meta.totalItems)} phim • trang ${meta.page}/${formatCount(meta.totalPages)}`;

  return (
    <div className="px-5 pb-14 pt-6 sm:px-8 lg:px-12">
      <ChipBar chips={chips} />
      {beforeContent}
      <PageHeading title={title} subtitle={subtitle} />

      {items.length === 0 ? (
        <EmptyState description="Thử đổi thể loại hoặc chọn nhóm phim khác ở thanh lọc phía trên." />
      ) : (
        <>
          <MovieGrid movies={items} provider={provider ?? undefined} directWatch={directWatch} />
          <Pagination
            page={meta.page}
            totalPages={meta.totalPages}
            basePath={basePath}
            query={query}
          />
        </>
      )}
    </div>
  );
}
