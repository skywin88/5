import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

import { AdultGateModal } from "@/components/adult/AdultGateModal";
import { AdultShellChrome } from "@/components/adult/AdultShellChrome";
import { BrandMark } from "@/components/brand/BrandMark";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import {
  ADULT_GATE_COOKIE_NAME,
  isPublicAdultLegalPath,
  readAdultGateState,
} from "@/lib/adult-gate";
import { fetchPublicSeo, splitSeoKeywords } from "@/lib/seo";
import { VIEWER_COOKIE_NAME } from "@/lib/viewer-auth";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPublicSeo();
  const allowIndex = seo.allowAdultIndexing;
  const keywords = splitSeoKeywords(seo.keywords, ["VuaPhimX", "phim 18+", "clip ngan 18+", "hentai"]);
  return {
    title: {
      default: "VuaPhimX — Khu vực 18+",
      template: "%s | VuaPhimX",
    },
    description:
      "Kho phim chọn lọc 18+, Reels ngắn và Video độ phân giải cao dành cho người trưởng thành trên VuaPhimX.",
    ...(keywords.length > 0 ? { keywords } : {}),
    robots: {
      index: allowIndex,
      follow: allowIndex,
    },
    other: {
      rating: "adult",
    },
  };
}

export default async function AdultPhim18Layout({ children }: { children: ReactNode }) {
  const hdrs = await headers();
  const currentPathname = hdrs.get("x-rp-pathname") ?? "";
  const isCrawlerSeo = hdrs.get("x-rp-crawler-seo") === "1";
  if (isPublicAdultLegalPath(currentPathname)) {
    return (
      <div className="min-h-dvh bg-canvas text-fg antialiased">
        <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-surface/90 px-4 backdrop-blur-md">
          <div className="flex items-center gap-3">
            <Link href="/phim18" className="inline-flex items-center gap-2">
              <BrandMark className="size-8" />
              <BrandWordmark variant="adult" className="text-sm font-extrabold tracking-wide text-fg" />
            </Link>
            <span className="rounded-lg border border-border bg-canvas/70 px-2 py-0.5 text-[11px] font-bold tracking-wider text-muted">
              PHÁP LÝ &amp; AN TOÀN
            </span>
            <nav aria-label="Điều hướng pháp lý" className="hidden items-center gap-2 sm:flex">
              <Link
                href="/phim18/quy-dinh"
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-fg"
              >
                Quy định
              </Link>
              <Link
                href="/phim18/yeu-cau-go-bo"
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-fg"
              >
                Yêu cầu gỡ bỏ
              </Link>
              <Link
                href="/phim18/lien-he"
                className="rounded-lg px-2.5 py-1 text-xs font-medium text-muted transition hover:bg-surface-hover hover:text-fg"
              >
                Liên hệ
              </Link>
            </nav>
          </div>
          <Link
            href="/phimhay"
            className="inline-flex items-center rounded-xl border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg transition hover:bg-surface-hover"
          >
            Quay lại VuaPhim
          </Link>
        </header>
        <main className="mx-auto max-w-5xl p-4 sm:p-6">{children}</main>
      </div>
    );
  }

  const cookieStore = await cookies();
  const rawViewerCookie = cookieStore.get(VIEWER_COOKIE_NAME)?.value;
  const rawGateCookie = cookieStore.get(ADULT_GATE_COOKIE_NAME)?.value;

  const state = await readAdultGateState({
    rawViewerCookie,
    rawGateCookie,
  });

  if (!state.isUser) {
    if (isCrawlerSeo) {
      return <div className="min-h-dvh bg-canvas text-fg">{children}</div>;
    }
    redirect("/login?next=%2Fphim18");
  }

  if (!state.enabled) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#07070a] p-6 text-zinc-100">
        <div className="w-full max-w-md rounded-3xl border border-zinc-800 bg-zinc-900/90 p-6 text-center shadow-2xl sm:p-8">
          <span className="inline-flex rounded-full border border-zinc-700 bg-zinc-950 px-3 py-1 text-xs font-bold uppercase tracking-wider text-zinc-300">
            Thông báo hệ thống
          </span>
          <h1 className="mt-4 text-lg font-extrabold text-white">
            Khu vực 18+ hiện đang tạm đóng
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-400">
            Phân hệ nội dung người lớn chưa được bật bởi quản trị viên. Vui lòng quay lại trang xem
            phim chính.
          </p>
          <Link
            href="/phimhay"
            className="mt-6 inline-flex h-10 items-center justify-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110"
          >
            Quay lại VuaPhim
          </Link>
        </div>
      </div>
    );
  }

  if (!state.gateValid) {
    return (
      <AdultGateModal
        needsDob={state.needsDob}
        neutralExitUrl={state.neutralExitUrl}
        rtaLabel={state.rtaLabel}
      />
    );
  }

  return (
    <AdultShellChrome
      neutralExitUrl={state.neutralExitUrl}
      quickExitEscEnabled={state.quickExitEscEnabled}
      rtaLabel={state.rtaLabel}
    >
      {children}
    </AdultShellChrome>
  );
}
