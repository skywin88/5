import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Gom san mot ban chay doc lap kem node_modules toi thieu - anh Docker nho hon han
  // so voi viec chep ca cay thu vien.
  output: "standalone",
  productionBrowserSourceMaps: false,
  devIndicators: false,
  experimental: {
    // Ho tro upload video Hero < 1GB di qua Next.js proxy ma khong bi cat o moc 10MB mac dinh.
    proxyClientMaxBodySize: "1050mb",
  },

  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(self), geolocation=()",
          },
          {
            key: "Cross-Origin-Opener-Policy",
            value: "same-origin-allow-popups",
          },
          ...(process.env.NODE_ENV === "production"
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=31536000; includeSubDomains",
                },
              ]
            : []),
        ],
      },
      {
        source: "/audio/seasonal/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=2592000, stale-while-revalidate=86400",
          },
        ],
      },
    ];
  },

  images: {
    localPatterns: [
      { pathname: "/api/img/**" },
      { pathname: "/brand/**" },
      { pathname: "/assets/**" },
    ],
    // Anh phim duoc phuc vu tu CDN cua hai nguon. Chi cho phep dung cac host nay
    // de tranh bien route toi uu anh thanh proxy mo.
    remotePatterns: [
      { protocol: "https", hostname: "phimimg.com" },
      { protocol: "https", hostname: "*.phimimg.com" },
      { protocol: "https", hostname: "phim.nguonc.com" },
      { protocol: "https", hostname: "*.nguonc.com" },
      // VSMOV phuc vu anh ngay tren ten mien chinh, va mot so anh qua CDN nguon.vsphim.com.
      { protocol: "https", hostname: "vsmov.com" },
      { protocol: "https", hostname: "*.vsmov.com" },
      { protocol: "https", hostname: "*.vsphim.com" },
      // Poster va anh dien vien cua trang Kham pha lay tu CDN cua TheMovieDB.
      { protocol: "https", hostname: "image.tmdb.org" },
      // Kho anh cong khai khong can key (Metahub / Cinemeta).
      { protocol: "https", hostname: "images.metahub.space" },
      { protocol: "https", hostname: "live.metahub.space" },
      // Khi ISP chan TMDB, anh di qua Cloudflare Worker proxy (*.workers.dev).
      { protocol: "https", hostname: "*.workers.dev" },
    ],
    formats: ["image/webp"],
    minimumCacheTTL: 86400,
  },
};

export default nextConfig;
