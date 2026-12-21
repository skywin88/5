/* Lucian UX/UI Prompt #418 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#418 */
"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { BrandMark } from "@/components/brand/BrandMark";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { resolveSafeSignalHref, SignalContact } from "@/components/shared/SignalContact";
import { CloseIcon } from "@/components/ui/icons";
import { cleanSiteText, DEFAULT_SITE } from "@/lib/ad-runtime";

type SupportTopicId = "terms" | "privacy";

interface SupportTopic {
  id: SupportTopicId;
  label: string;
  title: string;
  paragraphs: string[];
}

const BASE_CATEGORY_LINKS = [
  { href: "/danh-sach/phim-le", label: "Phim lẻ" },
  { href: "/danh-sach/phim-bo", label: "Phim bộ" },
  { href: "/kham-pha", label: "Thịnh hành" },
  { href: "/danh-sach/phim-vietsub", label: "Phim Vietsub" },
  { href: "/truyen-hinh", label: "Truyền hình" },
  { href: "/xem-chung", label: "Xem chung" },
  { href: "/duyet", label: "Mới cập nhật" },
];

const GENRE_LINKS = [
  { href: "/the-loai/hanh-dong", label: "Hành động" },
  { href: "/the-loai/tinh-cam", label: "Tình cảm" },
  { href: "/the-loai/kinh-di", label: "Kinh dị" },
  { href: "/the-loai/hai-huoc", label: "Hài hước" },
  { href: "/danh-sach/hoat-hinh", label: "Hoạt hình" },
];

const MOBILE_LINKS = [
  { href: "/danh-sach/phim-le", label: "Phim lẻ" },
  { href: "/danh-sach/phim-bo", label: "Phim bộ" },
  { href: "/kham-pha", label: "Xu hướng" },
  { href: "/duyet", label: "Kho phim" },
  { href: "/the-loai/hanh-dong", label: "Hành động" },
];

const SUPPORT_TOPICS: SupportTopic[] = [
  {
    id: "terms",
    label: "Điều khoản sử dụng",
    title: "Điều khoản sử dụng",
    paragraphs: [
      "Người dùng truy cập nền tảng cho mục đích giải trí cá nhân, phi thương mại và cam kết không khai thác tự động gây quá tải hạ tầng.",
      "Các tính năng đồng bộ hồ sơ, lịch sử xem và phòng xem chung được cung cấp theo trạng thái hiện có nhằm tối ưu trải nghiệm xem phim.",
    ],
  },
  {
    id: "privacy",
    label: "Chính sách bảo mật",
    title: "Chính sách bảo mật",
    paragraphs: [
      "Dữ liệu tùy chọn giao diện, lịch sử xem và danh sách đã lưu được giữ cục bộ trên trình duyệt hoặc gắn với tài khoản thành viên bạn đăng nhập.",
      "Hệ thống không bán hoặc chia sẻ thông tin cá nhân của người xem cho bên thứ ba.",
    ],
  },
];

function cleanFooterText(raw: string | undefined, siteName: string, year: number): string {
  return cleanSiteText(
    raw,
    `© ${year} ${siteName} — Nền tảng xem phim điện ảnh trực tuyến chất lượng cao.`,
  );
}

/* Huy hieu co do sao vang hien thi o chan trang. */
function VietnamBadge({ text }: { text: string }) {
  return (
    <div className="site-footer-vietnam inline-flex items-center gap-2 rounded-full bg-[#6d1818] px-4 py-2 text-xs font-medium text-white shadow-sm ring-1 ring-white/10">
      <svg viewBox="0 0 24 24" aria-hidden="true" className="size-4 shrink-0 text-red-500">
        <path
          fill="currentColor"
          d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"
        />
      </svg>
      <span>{text}</span>
      <svg viewBox="0 0 30 20" aria-hidden="true" className="h-3.5 w-5 shrink-0 rounded-[2px] shadow-xs">
        <rect width="30" height="20" fill="#da251d" />
        <polygon
          points="15,4 16.47,8.52 21.22,8.52 17.38,11.31 18.85,15.83 15,13.04 11.15,15.83 12.62,11.31 8.78,8.52 13.53,8.52"
          fill="#ffff00"
        />
      </svg>
    </div>
  );
}

/**
 * Chan trang toan cuc theo phong cach Lucian #418 (ho tro them Midnight Slate & cum Signal QR):
 * - Desktop: 4 cot (Thuong hieu, Danh muc, The loai, Phap ly + Signal/QR) + thanh ban quyen.
 * - Mobile: gon nhe (logo + Signal/QR + 1 hang lien ket + ban quyen) nam phia tren thanh dieu huong noi.
 */
export function SiteFooter() {
  const { site, studio } = useSiteRuntime();
  const [activeTopic, setActiveTopic] = useState<SupportTopic | null>(null);
  const year = new Date().getFullYear();
  const showVietnamBadge = site.footerBadgeEnabled !== false;
  const vietnamBadgeText = (
    site.footerBadgeText ?? "Việt Nam Tôi Yêu"
  ).trim();
  const showFooterQr = studio.navFooter.footerQrEnabled !== false;
  const showFooterSignalBadge = studio.navFooter.footerSignalBadgeEnabled !== false;
  const footerSignalHref = resolveSafeSignalHref(studio.navFooter.footerSignalUrl);

  const categoryLinks = useMemo(
    () =>
      BASE_CATEGORY_LINKS.filter((item) => {
        if (item.href === "/truyen-hinh" && studio.navFooter.hideTvLink) return false;
        if (item.href === "/xem-chung" && studio.navFooter.hideWatchRoomLink) return false;
        return true;
      }),
    [studio.navFooter.hideTvLink, studio.navFooter.hideWatchRoomLink],
  );

  useEffect(() => {
    if (!activeTopic) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setActiveTopic(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTopic]);

  return (
    <footer className="ux site-footer-slate relative mt-10 overflow-hidden border-t border-white/15 pb-[calc(6.25rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] text-[#cbd5e1] md:pb-[calc(2rem+var(--ad-safe-bottom,0px))]">
      {/* Watermark thuong hieu chim o giua nen Footer */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/footer-watermark.png"
        alt=""
        aria-hidden="true"
        draggable={false}
        className="pointer-events-none absolute left-1/2 top-1/2 size-64 -translate-x-1/2 -translate-y-1/2 select-none object-contain opacity-[0.07] grayscale contrast-125 md:size-80"
      />

      <div className="relative z-10 mx-auto max-w-[1600px] px-5 pt-8 pb-2 sm:px-8 lg:px-12">
        {/* Giao dien Desktop (>= md): 4 cot */}
        <div className="hidden gap-8 md:grid md:grid-cols-4">
          {/* Cot 1: Thuong hieu + mo ta ngan */}
          <div className="space-y-4">
            <Link
              href="/"
              className="motion-btn inline-flex items-center gap-2.5 text-[#f8fafc] hover:opacity-90"
            >
              <BrandMark logoUrl={site.logoUrl} alt={site.siteName} className="size-8" />
              <BrandWordmark className="text-base font-extrabold tracking-[0.12em] text-[#f8fafc]" />
            </Link>

            <p className="site-footer-muted max-w-xs text-xs leading-relaxed text-[#94a3b8]">
              {cleanSiteText(
                site.siteSlogan === DEFAULT_SITE.siteSlogan ? "" : site.siteSlogan,
                "Trải nghiệm xem phim điện ảnh mượt mà, chất lượng cao và hỗ trợ phòng xem chung.",
              )}
            </p>

            {showVietnamBadge && vietnamBadgeText && <VietnamBadge text={vietnamBadgeText} />}
          </div>

          {/* Cot 2: Danh muc */}
          <nav aria-label="Danh mục phim">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-[#f1f5f9]">
              DANH MỤC
            </h3>
            <ul className="space-y-2.5 text-[13px]">
              {categoryLinks.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="u418-link">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Cot 3: The loai */}
          <nav aria-label="Thể loại phim">
            <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-[#f1f5f9]">
              THỂ LOẠI
            </h3>
            <ul className="space-y-2.5 text-[13px]">
              {GENRE_LINKS.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="u418-link">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          {/* Cot 4: Phap ly + Signal/QR */}
          <div>
            <nav aria-label="Pháp lý">
              <h3 className="mb-3 text-xs font-bold uppercase tracking-[0.14em] text-[#f1f5f9]">
                PHÁP LÝ
              </h3>
              <ul className="space-y-2.5 text-[13px]">
                {SUPPORT_TOPICS.map((topic) => (
                  <li key={topic.id}>
                    <button
                      type="button"
                      onClick={() => setActiveTopic(topic)}
                      className="u418-link cursor-pointer bg-transparent p-0 text-left"
                    >
                      {topic.label}
                    </button>
                  </li>
                ))}
              </ul>
            </nav>
            <div className="mt-5">
              <SignalContact
                showQr={showFooterQr}
                showBadge={showFooterSignalBadge}
                signalUrl={footerSignalHref}
              />
            </div>
          </div>
        </div>

        {/* Giao dien Mobile (< md): gon nhe */}
        <div className="space-y-4 md:hidden">
          <div className="flex items-center justify-between gap-3">
            <Link href="/" className="inline-flex items-center gap-2 text-[#f8fafc]">
              <BrandMark logoUrl={site.logoUrl} alt={site.siteName} className="size-7 rounded-lg" />
              <BrandWordmark className="text-sm font-extrabold tracking-[0.1em] text-[#f8fafc]" />
            </Link>
          </div>

          {showVietnamBadge && vietnamBadgeText && <VietnamBadge text={vietnamBadgeText} />}

          <SignalContact
            showQr={showFooterQr}
            showBadge={showFooterSignalBadge}
            signalUrl={footerSignalHref}
            compact
          />

          <nav
            aria-label="Liên kết nhanh chân trang"
            className="no-scrollbar flex items-center gap-4 overflow-x-auto text-xs text-[#cbd5e1]"
          >
            {MOBILE_LINKS.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="u418-link shrink-0 whitespace-nowrap py-0.5"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        {/* Thanh ban quyen & mien tru trach nhiem */}
        <div className="site-footer-muted mt-7 flex flex-col gap-2 border-t border-white/12 pt-4 text-xs text-[#94a3b8] sm:flex-row sm:items-center sm:justify-between">
          <span>
            {cleanFooterText(
              studio.navFooter.footerText || site.footerText,
              site.siteName,
              year,
            )}
          </span>
          <span>
            {studio.navFooter.footerDisclaimer?.trim() || "Không lưu trữ nội dung trên máy chủ."}
          </span>
        </div>
      </div>

      {/* Hop thoai thong tin ho tro / phap ly nhe */}
      {activeTopic && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="footer-support-title"
          className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label="Đóng hộp thoại"
            onClick={() => setActiveTopic(null)}
            className="fixed inset-0 cursor-default"
          />
          <div className="relative z-10 w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-2xl">
            <div className="mb-3 flex items-center justify-between gap-3">
              <h2 id="footer-support-title" className="text-base font-bold text-fg">
                {activeTopic.title}
              </h2>
              <button
                type="button"
                onClick={() => setActiveTopic(null)}
                aria-label="Đóng"
                className="grid size-8 place-items-center rounded-full text-muted transition hover:bg-surface-hover hover:text-fg"
              >
                <CloseIcon width={17} height={17} />
              </button>
            </div>

            <div className="space-y-3 text-sm leading-6 text-muted">
              {activeTopic.paragraphs.map((text, idx) => (
                <p key={idx}>{text}</p>
              ))}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
              <div className="flex flex-wrap gap-1.5">
                {SUPPORT_TOPICS.map((topic) => (
                  <button
                    key={topic.id}
                    type="button"
                    onClick={() => setActiveTopic(topic)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      topic.id === activeTopic.id
                        ? "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-sm shadow-blue-500/25"
                        : "bg-chip text-muted hover:bg-chip-hover hover:text-fg"
                    }`}
                  >
                    {topic.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setActiveTopic(null)}
                className="rounded-full bg-chip px-3.5 py-1.5 text-xs font-semibold text-fg transition hover:bg-chip-hover"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </footer>
  );
}
