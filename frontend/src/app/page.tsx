import type { Metadata } from "next";

import { LandingGateClient } from "@/components/landing/LandingGateClient";
import { maskExternalImageUrl } from "@/lib/opaque-url";
import { fetchPublicSeo } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const seo = await fetchPublicSeo();
  if (!seo.fromBackend) {
    return {
      title: "VuaPhim — Xem Phim Trực Tuyến Chất Lượng Cao",
      description:
        "Không gian điện ảnh trực tuyến với kho phim lẻ, phim bộ và anime tuyển chọn, phát mượt mà trên mọi thiết bị.",
    };
  }
  const ogImage = maskExternalImageUrl(seo.defaultOgImage.trim()) ?? "";
  return {
    title: { absolute: seo.defaultTitle },
    description: seo.defaultDescription,
    openGraph: {
      title: seo.defaultTitle,
      description: seo.defaultDescription,
      type: "website",
      ...(ogImage ? { images: [ogImage] } : {}),
    },
  };
}

export default function LandingPage() {
  return <LandingGateClient />;
}
