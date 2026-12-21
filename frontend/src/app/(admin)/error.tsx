"use client";

import Link from "next/link";
import { useEffect } from "react";

export default function AdminRouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // Ghi nhan loi render khu vuc Admin de ho tro go loi khi can.
    console.error("[AdminRouteError]", error.message);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center px-6 py-16 text-center">
      <div className="w-full space-y-4 rounded-2xl border border-red-500/35 bg-surface/90 p-6 shadow-xl">
        <span className="inline-flex rounded-full bg-red-500/15 px-3 py-1 text-[11px] font-bold uppercase tracking-wider text-red-300">
          Lỗi phân hệ quản trị
        </span>
        <h2 className="text-lg font-bold text-fg">Không thể hiển thị bảng điều khiển</h2>
        <p className="text-xs leading-relaxed text-muted">
          {error.message || "Đã xảy ra sự cố tạm thời khi nạp giao diện quản trị."}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg hover:brightness-110"
          >
            Thử tải lại
          </button>
          <Link
            href="/"
            className="rounded-full border border-border bg-canvas px-4 py-2 text-xs font-semibold text-fg hover:border-brand/50"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    </div>
  );
}
