import type { Metadata } from "next";

import { AdultWatchClient } from "@/components/adult/AdultWatchClient";
import {
  extractBrandName,
  fetchAdultSeoDetail,
  fetchPublicSeo,
  resolveCanonicalOrigin,
  splitSeoKeywords,
} from "@/lib/seo";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug ?? "");
  const [seo, detail] = await Promise.all([fetchPublicSeo(), fetchAdultSeoDetail(slug)]);

  if (!detail) {
    return {
      title: "Xem video 18+ · VuaPhimX",
      robots: {
        index: seo.allowAdultIndexing,
        follow: seo.allowAdultIndexing,
      },
    };
  }

  const brand = extractBrandName(seo);
  const title = `${detail.title} · VuaPhimX`;
  const description =
    detail.description?.trim().slice(0, 180) ||
    `Xem ${detail.title} chất lượng cao trên khu vực riêng tư VuaPhimX (${brand}).`;
  const keywords = splitSeoKeywords(seo.keywords, [
    detail.title,
    "VuaPhimX",
    "phim 18+",
    ...detail.tags,
  ]);

  return {
    title: { absolute: title },
    description,
    ...(keywords.length > 0 ? { keywords } : {}),
    alternates: {
      canonical: `/phim18/xem/${encodeURIComponent(detail.slug)}`,
    },
    robots: {
      index: seo.allowAdultIndexing,
      follow: seo.allowAdultIndexing,
    },
    openGraph: {
      title,
      description,
      type: "video.other",
    },
  };
}

export default async function AdultWatchPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug: rawSlug } = await params;
  const slug = decodeURIComponent(rawSlug ?? "");
  const [seo, detail] = await Promise.all([fetchPublicSeo(), fetchAdultSeoDetail(slug)]);
  const origin = resolveCanonicalOrigin(seo.canonicalBaseUrl);

  const jsonLd =
    detail && seo.allowAdultIndexing
      ? {
          "@context": "https://schema.org",
          "@type": "VideoObject",
          name: detail.title,
          description: detail.description || detail.title,
          ...(detail.publishedAt ? { uploadDate: detail.publishedAt } : {}),
          ...(detail.durationSec > 0 ? { duration: `PT${Math.round(detail.durationSec)}S` } : {}),
          url: `${origin}/phim18/xem/${encodeURIComponent(detail.slug)}`,
          isFamilyFriendly: false,
        }
      : null;

  return (
    <>
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c"),
          }}
        />
      )}
      <AdultWatchClient seoFallback={detail} />
    </>
  );
}
