import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.MOCK_BACKEND_PORT || 18080);
const SAMPLE_MP4_PATH = path.join(__dirname, "fixtures", "sample-preview.mp4");
const sampleMp4 = fs.readFileSync(SAMPLE_MP4_PATH);

const SAMPLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180">
  <rect width="320" height="180" fill="#141824"/>
  <text x="160" y="95" fill="#93c5fd" font-family="sans-serif" font-size="16" text-anchor="middle">Preview Poster</text>
</svg>`;

const DEFAULT_THEME = {
  defaultTheme: "dark",
  brandColor: "#c9a45c",
  lightBrandColor: "#8a6a2f",
  borderRadiusPreset: "cinematic",
  fontPreset: "be_vietnam",
  cardStyle: "portrait",
  gridColumnsDesktop: 5,
  gridColumnsMobile: 2,
  enableHoverPreview: true,
  previewDesktopEnabled: true,
  previewMobileEnabled: true,
  previewMobilePopupMode: "tap",
  previewTvEnabled: true,
  previewAutoplayTrailer: true,
  previewProgressBar: true,
  previewHoverDelayMs: 300,
  previewLongPressMs: 500,
};

const DEFAULT_ADULT_PUBLIC_CONFIG = {
  enabled: true,
  neutralExitUrl: "/phimhay",
  gateCookieTtlDays: 30,
  reviewEtaHours: "24-72",
  roomsMaxMembers: 5,
  quickExitEscEnabled: true,
  tvModeEnabled: false,
  rtaLabel: "RTA-5042-1996-1400-1577-RTA",
  reelsEnabled: false,
  moviesEnabled: true,
  hentaiEnabled: false,
  roomsEnabled: false,
  communityEnabled: false,
  leaderboardEnabled: false,
  nowWatchingEnabled: false,
  topTodayEnabled: false,
  adultPreviewEnabled: true,
  adultPreviewDesktopEnabled: true,
  adultPreviewMobileMode: "viewport",
  adultPreviewTvEnabled: true,
  adultPreviewHoverDelayMs: 300,
  adultPreviewLongPressMs: 500,
  adultPreviewProgressBar: true,
};

let themeConfig = { ...DEFAULT_THEME };
let adultPublicConfig = { ...DEFAULT_ADULT_PUBLIC_CONFIG };

const MOCK_MOVIES = Array.from({ length: 6 }, (_, idx) => {
  const n = idx + 1;
  return {
    id: `movie-${n}`,
    slug: `phim-test-${n}`,
    name: `Phim Test ${n}`,
    originName: `Test Movie ${n}`,
    posterUrl: "/api/adult/mock-poster.svg",
    thumbUrl: "/api/adult/mock-poster.svg",
    year: 2026,
    type: "single",
    quality: "FHD",
    lang: "Vietsub",
    episodeCurrent: "Full",
    categories: [{ slug: "hanh-dong", name: "Hành động" }],
    countries: [{ slug: "my", name: "Mỹ" }],
    tmdb: { id: `${1000 + n}`, type: "movie", voteAverage: 8.2 },
    imdb: null,
    provider: "kkphim",
    modifiedAt: "2026-12-01T00:00:00Z",
  };
});

const MOCK_ADULT_VIDEOS = Array.from({ length: 6 }, (_, idx) => {
  const n = idx + 1;
  return {
    id: n,
    slug: `adult-test-${n}`,
    type: "MOVIE_18",
    title: `Video 18+ Test ${n}`,
    description: `Mo ta video test ${n}`,
    categorySlug: "phim-18",
    tags: ["test"],
    uploaderUserId: "e2e-user",
    uploaderName: "Creator Test",
    uploaderHandle: "creatortest",
    sourceKind: "r2_sync",
    status: "PUBLISHED",
    visibility: "PUBLIC",
    durationSec: 120,
    width: 1280,
    height: 720,
    fileSizeBytes: 1024000,
    sha256Hash: null,
    posterUrl: "/api/adult/mock-poster.svg",
    thumbUrl: "/api/adult/mock-poster.svg",
    previewUrl: `/api/adult/mock-preview-${n}.mp4`,
    previewStatus: "READY",
    previewDurationMs: 2000,
    hlsMasterUrl: "",
    viewCount: 100 * n,
    likeCount: 10 * n,
    dislikeCount: 0,
    commentCount: 0,
    publishedAt: "2026-12-01T00:00:00Z",
    createdAt: "2026-12-01T00:00:00Z",
    updatedAt: "2026-12-01T00:00:00Z",
  };
});

function sendJson(res, payload, status = 200) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

function sendVideo(req, res) {
  const total = sampleMp4.length;
  const range = req.headers.range;
  if (range) {
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = Number(match[1]);
      const end = match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
      const chunk = sampleMp4.subarray(start, end + 1);
      res.writeHead(206, {
        "content-type": "video/mp4",
        "content-range": `bytes ${start}-${end}/${total}`,
        "accept-ranges": "bytes",
        "content-length": String(chunk.length),
        "cache-control": "no-store",
      });
      res.end(chunk);
      return;
    }
  }
  res.writeHead(200, {
    "content-type": "video/mp4",
    "accept-ranges": "bytes",
    "content-length": String(total),
    "cache-control": "no-store",
  });
  res.end(sampleMp4);
}

const server = http.createServer((req, res) => {
  const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  const pathname = reqUrl.pathname;

  if (pathname === "/__e2e/health") {
    sendJson(res, { ok: true });
    return;
  }

  if (pathname === "/__e2e/reset" && req.method === "POST") {
    themeConfig = { ...DEFAULT_THEME };
    adultPublicConfig = { ...DEFAULT_ADULT_PUBLIC_CONFIG };
    sendJson(res, { ok: true });
    return;
  }

  if (pathname === "/__e2e/config" && req.method === "POST") {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
        if (body.theme && typeof body.theme === "object") {
          themeConfig = { ...themeConfig, ...body.theme };
        }
        if (body.adult && typeof body.adult === "object") {
          adultPublicConfig = { ...adultPublicConfig, ...body.adult };
        }
        sendJson(res, { ok: true, themeConfig, adultPublicConfig });
      } catch {
        sendJson(res, { ok: false }, 400);
      }
    });
    return;
  }

  if (pathname === "/api/v1/site/config") {
    sendJson(res, {
      success: true,
      data: {
        site: {
          siteName: "VuaPhim",
          defaultBrowseProvider: "kkphim",
          footerText: "VuaPhim E2E",
          footerDisclaimer: "Test",
        },
        studio: {
          hero: { displayMode: "static", slides: [] },
          sections: [
            {
              id: "sec-latest",
              type: "carousel",
              title: "Phim mới",
              sourceType: "latest",
              variant: "portrait",
              numbered: false,
              limit: 6,
              enabled: true,
              order: 1,
              adId: null,
            },
          ],
          theme: themeConfig,
        },
        ads: { enabled: false, items: [] },
        playerConfig: {},
        serverNodes: [],
        movieOverrides: {},
        movieLogos: {},
        notices: [],
        configVersion: 1,
      },
    });
    return;
  }

  if (pathname === "/api/v1/ops/seo/public") {
    sendJson(res, {
      success: true,
      data: { defaultTitle: "VuaPhim E2E", defaultDescription: "Test", allowAdultIndexing: false },
    });
    return;
  }

  if (pathname === "/api/v1/auth/me") {
    sendJson(res, {
      success: true,
      data: {
        id: "e2e-user-1",
        email: "e2e@example.com",
        name: "Tester E2E",
        color: "#38bdf8",
        createdAt: "2026-12-01T00:00:00Z",
        vipActive: false,
        tier: "free",
      },
    });
    return;
  }

  if (pathname === "/api/v1/auth/recommendations") {
    sendJson(res, { success: true, data: null });
    return;
  }

  if (pathname === "/api/v1/public/top10" || pathname === "/api/v1/movies/top10") {
    sendJson(res, { success: true, data: { items: [] } });
    return;
  }

  if (pathname === "/api/v1/movies/trending") {
    sendJson(res, { success: true, data: [] });
    return;
  }

  if (
    pathname === "/api/v1/movies" ||
    pathname === "/api/v1/movies/latest" ||
    pathname.startsWith("/api/v1/movies/type/") ||
    pathname.startsWith("/api/v1/movies/category/")
  ) {
    sendJson(res, {
      success: true,
      data: {
        items: MOCK_MOVIES,
        meta: { page: 1, limit: 24, totalItems: MOCK_MOVIES.length, totalPages: 1 },
      },
    });
    return;
  }

  const previewMatch = /^\/api\/v1\/movies\/([^/]+)\/preview$/.exec(pathname);
  if (previewMatch) {
    const slug = decodeURIComponent(previewMatch[1]);
    sendJson(res, {
      success: true,
      data: {
        slug,
        name: `Phim Test ${slug}`,
        originName: `Test Movie ${slug}`,
        description: "Mô tả xem nhanh thử nghiệm Playwright E2E.",
        previewVideoUrl: `/api/adult/mock-preview-${slug}.mp4`,
        trailerUrl: null,
        posterUrl: "/api/adult/mock-poster.svg",
        thumbUrl: "/api/adult/mock-poster.svg",
        quality: "FHD",
        year: 2026,
        episodeCurrent: "Full",
        lang: "Vietsub",
        tmdb: { id: "1001", type: "movie", voteAverage: 8.4 },
        categories: [{ slug: "hanh-dong", name: "Hành động" }],
        provider: "kkphim",
      },
    });
    return;
  }

  const detailMatch = /^\/api\/v1\/movies\/([^/]+)$/.exec(pathname);
  if (detailMatch) {
    const slug = decodeURIComponent(detailMatch[1]);
    const found = MOCK_MOVIES.find((m) => m.slug === slug) || MOCK_MOVIES[0];
    sendJson(res, {
      success: true,
      data: { ...found, slug, content: "Chi tiết phim test", episodes: [] },
    });
    return;
  }

  if (pathname === "/api/v1/adult/public-config") {
    sendJson(res, { success: true, data: adultPublicConfig });
    return;
  }

  if (pathname === "/api/v1/adult/gate/status") {
    sendJson(res, {
      success: true,
      data: { gateValid: true, dobOnFile: true, needsDob: false, neutralExitUrl: "/phimhay" },
    });
    return;
  }

  if (pathname === "/api/v1/adult/categories") {
    sendJson(res, {
      success: true,
      data: [{ slug: "phim-18", name: "Phim 18+", description: "", sortOrder: 1, enabled: true }],
    });
    return;
  }

  if (
    pathname === "/api/v1/adult/discovery/hero" ||
    pathname === "/api/v1/adult/discovery/now-watching" ||
    pathname === "/api/v1/adult/discovery/top-today" ||
    pathname === "/api/v1/adult/discovery/new"
  ) {
    sendJson(res, { success: true, data: MOCK_ADULT_VIDEOS });
    return;
  }

  if (pathname === "/api/v1/adult/videos") {
    sendJson(res, {
      success: true,
      data: { items: MOCK_ADULT_VIDEOS, total: MOCK_ADULT_VIDEOS.length, hasMore: false },
    });
    return;
  }

  if (pathname === "/api/v1/adult/events") {
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache",
      connection: "keep-alive",
    });
    res.write('event: snapshot\ndata: {"nowWatching":[]}\n\n');
    req.on("close", () => res.end());
    return;
  }

  if (pathname === "/api/v1/adult/mock-poster.svg") {
    res.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "no-store" });
    res.end(SAMPLE_SVG);
    return;
  }

  if (/^\/api\/v1\/adult\/mock-preview-.*\.mp4$/.test(pathname)) {
    sendVideo(req, res);
    return;
  }

  sendJson(res, { success: true, data: {} });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`[mock-backend] listening on http://127.0.0.1:${PORT}`);
});
