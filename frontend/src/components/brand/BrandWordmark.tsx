"use client";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { useViewerSession } from "@/components/auth/ViewerSessionProvider";

export interface BrandWordmarkProps {
  variant?: "main" | "adult";
  className?: string;
}

const LEGACY_BRAND_NAME_RE = /^(99\s*phim|rap\s*phim)$/i;

/**
 * Wordmark thuong hieu VuaPhim / VuaPhimX:
 * - Mod (mode === "user" && communityRole === "mod"): chu "Phim" mau tim (#a855f7 / text-purple-400).
 * - VIP (mode === "user" && vipActive): chu "Phim" mau do (#ef4444 / text-red-500).
 * - Tai khoan thuong / khach: ke thua mau chu hien tai.
 * - variant === "adult": hien thi them chu "X" mau den tren nen trang de ro net tren nen toi.
 */
export function BrandWordmark({ variant = "main", className = "" }: BrandWordmarkProps) {
  const { mode, vipActive, communityRole } = useViewerSession();
  const runtime = useOptionalSiteRuntime();

  const rawSiteName = (runtime?.site.siteName ?? "").trim();
  const resolvedName =
    !rawSiteName || LEGACY_BRAND_NAME_RE.test(rawSiteName) ? "VuaPhim" : rawSiteName;

  const isMod = mode === "user" && communityRole === "mod";
  const isVip = mode === "user" && vipActive;
  const phimClass = isMod
    ? "text-purple-400"
    : isVip
      ? "text-red-500"
      : "text-current";

  // Tach phan "Phim" o cuoi (mac dinh la "Vua" + "Phim") de to mau theo vai tro.
  const phimMatch = /^(.*)(Phim)$/i.exec(resolvedName);
  const prefix = phimMatch ? phimMatch[1] : resolvedName;
  const phimPart = phimMatch ? phimMatch[2] : "";

  return (
    <span className={`inline-flex items-baseline normal-case ${className}`}>
      <span>{prefix}</span>
      {phimPart && (
        <span suppressHydrationWarning className={phimClass}>
          {phimPart}
        </span>
      )}
      {variant === "adult" && (
        <span className="ml-0.5 inline-flex items-center justify-center rounded-md bg-white px-1.5 py-0.5 text-[0.82em] font-black leading-none text-black shadow-sm ring-1 ring-white/80">
          X
        </span>
      )}
    </span>
  );
}
