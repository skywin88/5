"use client";

import { cleanSiteText, DEFAULT_SITE } from "@/lib/ad-runtime";

/**
 * Khung cho nhe khong dung GIF cho loading fallback khi chuyen route.
 */
export function GifSplashFrame({
  siteName,
  siteSlogan,
  leaving = false,
}: {
  siteName?: string;
  siteSlogan?: string;
  leaving?: boolean;
}) {
  const resolvedName = siteName?.trim() || DEFAULT_SITE.siteName;
  const resolvedSlogan = cleanSiteText(siteSlogan, DEFAULT_SITE.siteSlogan);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy={!leaving}
      aria-label={`Đang tải ${resolvedName}`}
      style={{ transitionDuration: "180ms" }}
      className={`fixed inset-0 z-[9999] flex h-dvh w-screen flex-col items-center justify-center overflow-hidden bg-[#09090b] px-4 select-none touch-none transition-opacity ease-out ${
        leaving ? "pointer-events-none opacity-0" : "opacity-100"
      }`}
    >
      <div
        aria-hidden="true"
        className="mb-3 grid size-14 place-items-center rounded-full border border-brand/35 bg-brand/10 shadow-[0_0_24px_color-mix(in_srgb,var(--brand)_22%,transparent)]"
      >
        <span className="size-6 animate-spin rounded-full border-2 border-brand/25 border-t-brand" />
      </div>

      <div className="boot-splash-text-in mt-2 flex flex-col items-center px-2 text-center">
        <p className="text-2xl font-bold tracking-tight text-[#f4f0e8] sm:text-3xl md:text-4xl">
          {resolvedName}
        </p>
        <span
          aria-hidden="true"
          className="mt-2 h-[2px] w-12 rounded-full bg-brand/80 shadow-[0_0_12px_color-mix(in_srgb,var(--brand)_55%,transparent)]"
        />
        <p className="mt-1.5 max-w-md text-center text-xs leading-relaxed text-[#9a968c] sm:text-sm md:text-[15px]">
          {resolvedSlogan}
        </p>
      </div>
    </div>
  );
}

/**
 * Khong chan man hinh Hero khi reload/vao trang de dat LCP tuc thi.
 */
export function BootSplash() {
  return null;
}
