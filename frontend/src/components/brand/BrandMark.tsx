"use client";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { useViewerSession } from "@/components/auth/ViewerSessionProvider";

interface BrandMarkProps {
  logoUrl?: string | null;
  alt?: string;
  className?: string;
}

/**
 * Bieu tuong thuong hieu VuaPhim:
 * - Mac dinh dung /brand/brand-normal.png (bo goc mem + vien anh vang nhe).
 * - Khi dang bat SuperVIP (vipActive && vipThemeEnabled) dung /brand/brand-vip.png kem hao quang ngoc/vang.
 * - Van uu tien site.logoUrl neu Admin Studio cau hinh thu cong URL rieng.
 */
export function BrandMark({ logoUrl, alt, className = "size-10" }: BrandMarkProps) {
  const { mode, vipActive, vipThemeEnabled } = useViewerSession();
  const runtime = useOptionalSiteRuntime();

  const customLogo = (logoUrl ?? runtime?.site.logoUrl ?? "").trim();
  const resolvedAlt = alt?.trim() || runtime?.site.siteName || "VuaPhim";
  const isVipBrand = mode === "user" && vipActive && vipThemeEnabled;
  const src = customLogo || (isVipBrand ? "/brand/brand-vip.png" : "/brand/brand-normal.png");

  return (
    <span
      className={`relative inline-grid aspect-square shrink-0 place-items-center overflow-hidden rounded-xl transition-shadow duration-300 ${
        isVipBrand
          ? "bg-[#0d0f16] ring-1 ring-[#e2b857]/85 shadow-[0_0_18px_rgba(226,184,87,0.42),0_0_8px_rgba(16,185,129,0.28)]"
          : "bg-surface ring-1 ring-brand/50 shadow-[0_0_14px_color-mix(in_srgb,var(--brand)_30%,transparent)]"
      } ${className}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={resolvedAlt}
        decoding="async"
        draggable={false}
        className="block size-full object-cover"
      />
    </span>
  );
}
