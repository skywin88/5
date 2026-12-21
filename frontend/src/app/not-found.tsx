import Link from "next/link";

import { FilmIcon, SearchIcon } from "@/components/ui/icons";

export default function NotFound() {
  return (
    <div className="mx-auto flex min-h-[65vh] max-w-xl items-center justify-center px-4 py-12">
      <div className="w-full rounded-2xl border border-border bg-surface/85 px-6 py-10 text-center shadow-lg backdrop-blur-md sm:px-8">
        <span className="mx-auto mb-4 grid size-14 place-items-center rounded-full border border-border bg-surface-hover text-brand">
          <FilmIcon width={26} height={26} />
        </span>
        <h1 className="text-lg font-bold text-fg sm:text-xl">
          Không tìm thấy nội dung hoặc nguồn phim tạm gián đoạn
        </h1>
        <p className="mt-2 text-sm text-muted">
          Liên kết có thể đã thay đổi hoặc nguồn phát đang cập nhật. Bạn có thể quay về trang phim
          hoặc tìm kiếm phim khác.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <Link
            href="/phimhay"
            className="inline-flex h-10 items-center justify-center rounded-full bg-brand px-5 text-xs font-bold uppercase tracking-wider text-brand-fg transition hover:brightness-110"
          >
            Về trang chủ phim
          </Link>
          <Link
            href="/tim-kiem"
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-full border border-border bg-chip px-5 text-xs font-semibold text-fg transition hover:bg-chip-hover"
          >
            <SearchIcon width={16} height={16} />
            <span>Tìm kiếm phim</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
