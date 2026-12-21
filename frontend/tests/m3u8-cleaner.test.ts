import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import * as nodeModule from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

const registerHooks = (nodeModule as unknown as { registerHooks?: RegisterHooksFn }).registerHooks;
if (registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        (specifier.startsWith("./") || specifier.startsWith("../")) &&
        !/\.[a-z0-9]+$/i.test(specifier)
      ) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
}

const {
  DEFAULT_AD_STRIP_CONFIG,
  getAdStripConfig,
  normalizeAdStripConfig,
  resetAdStripConfigCache,
} = await import("../src/lib/ad-strip-config");
const { cleanM3u8Manifest, isSafePublicStreamUrl } = await import("../src/lib/m3u8-cleaner");
const { decodeOpaqueUrl, maskPublicPayload } = await import("../src/lib/opaque-url");
const { pickPreferredServerIndex, resolvePlayableStream } =
  await import("../src/lib/stream");

const SOURCE_URL = "https://cdn.movie-origin.example/hls/ep1/index.m3u8";
const proxyBuilder = (absUrl: string) =>
  `/api/stream/clean-m3u8?url=${encodeURIComponent(absUrl)}&sv=meophim.com`;

test("cat sach khoi quang cao chen qua #EXT-X-DISCONTINUITY va giu nguyen segment phim that", () => {
  const playlist = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-TARGETDURATION:6",
    "#EXTINF:6.0,",
    "seg_0001.ts",
    "#EXTINF:6.0,",
    "seg_0002.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXTINF:5.0,",
    "https://ads-cdn.example/v8/0123456789abcdef0123456789abcdef/adjump_001.ts",
    "#EXTINF:5.0,",
    "https://ads-cdn.example/v8/0123456789abcdef0123456789abcdef/adjump_002.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXTINF:6.0,",
    "seg_0003.ts",
    "#EXTINF:6.0,",
    "seg_0004.ts",
    "#EXT-X-ENDLIST",
  ].join("\n");

  const result = cleanM3u8Manifest(playlist, SOURCE_URL, {
    config: DEFAULT_AD_STRIP_CONFIG,
    proxyBuilder,
  });

  assert.equal(result.mode, "media");
  assert.equal(result.strippedCount, 2);
  assert.equal(result.totalSegments, 6);
  assert.doesNotMatch(result.manifest, /adjump_001/);
  assert.doesNotMatch(result.manifest, /#EXT-X-DISCONTINUITY/);
  assert.match(result.manifest, /https:\/\/cdn\.movie-origin\.example\/hls\/ep1\/seg_0001\.ts/);
  assert.match(result.manifest, /https:\/\/cdn\.movie-origin\.example\/hls\/ep1\/seg_0002\.ts/);
  assert.match(result.manifest, /https:\/\/cdn\.movie-origin\.example\/hls\/ep1\/seg_0003\.ts/);
  assert.match(result.manifest, /https:\/\/cdn\.movie-origin\.example\/hls\/ep1\/seg_0004\.ts/);
});

test("cat khoi quang cao heuristic khac thu muc/domain ngan va bao toan segment convertv8 + chuoi lien tuc", () => {
  const playlist = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXT-X-KEY:METHOD=AES-128,URI=\"enc.key\"",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/0001.ts",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/0002.ts",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/0003.ts",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/convertv8/0004.ts",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/0005.ts",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/0006.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXTINF:10.0,",
    "https://sponsor-node.other/clip_a.ts",
    "#EXTINF:10.0,",
    "https://sponsor-node.other/clip_b.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/0007.ts",
    "#EXTINF:6.0,",
    "https://vip.phim1280.example/movie/0008.ts",
    "#EXT-X-ENDLIST",
  ].join("\n");

  const result = cleanM3u8Manifest(playlist, "https://vip.phim1280.example/movie/index.m3u8", {
    config: DEFAULT_AD_STRIP_CONFIG,
    proxyBuilder,
  });

  assert.equal(result.strippedCount, 2);
  assert.doesNotMatch(result.manifest, /clip_a\.ts/);
  assert.match(result.manifest, /https:\/\/vip\.phim1280\.example\/movie\/0004\.ts/);
  assert.match(result.manifest, /URI="https:\/\/vip\.phim1280\.example\/movie\/enc\.key"/);
});

test("xu ly de quy Master Playlist va proxy toan bo sub-playlist", () => {
  const master = [
    "#EXTM3U",
    "#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID=\"aac\",NAME=\"Vietsub\",URI=\"audio/aac.m3u8\"",
    "#EXT-X-STREAM-INF:BANDWIDTH=2500000,RESOLUTION=1920x1080",
    "1080p/index.m3u8",
    "#EXT-X-STREAM-INF:BANDWIDTH=800000,RESOLUTION=854x480",
    "480p/index.m3u8",
  ].join("\n");

  const result = cleanM3u8Manifest(master, SOURCE_URL, {
    config: DEFAULT_AD_STRIP_CONFIG,
    proxyBuilder,
  });

  assert.equal(result.mode, "master");
  assert.match(
    result.manifest,
    /\/api\/stream\/clean-m3u8\?url=https%3A%2F%2Fcdn\.movie-origin\.example%2Fhls%2Fep1%2F1080p%2Findex\.m3u8&sv=meophim\.com/,
  );
  assert.match(
    result.manifest,
    /URI="\/api\/stream\/clean-m3u8\?url=https%3A%2F%2Fcdn\.movie-origin\.example%2Fhls%2Fep1%2Faudio%2Faac\.m3u8&sv=meophim\.com"/,
  );
});

test("cau hinh dong tu JSON file ho tro bat/tat va domain/keyword tuy chinh", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "rapphim-ad-config-"));
  const cfgPath = path.join(dir, "ad-strip.config.json");

  try {
    writeFileSync(
      cfgPath,
      JSON.stringify({
        ...DEFAULT_AD_STRIP_CONFIG,
        enabled: true,
        blockedDomains: ["bad-sponsor.test"],
        adKeywords: ["custom_promo_kw"],
      }),
      "utf-8",
    );
    resetAdStripConfigCache();
    const cfg = getAdStripConfig(cfgPath);

    const playlist = [
      "#EXTM3U",
      "#EXTINF:6.0,",
      "https://cdn.example/movie/001.ts",
      "#EXTINF:6.0,",
      "https://sub.bad-sponsor.test/chunk/a.ts",
      "#EXTINF:6.0,",
      "https://cdn.example/custom_promo_kw/b.ts",
      "#EXTINF:6.0,",
      "https://cdn.example/movie/002.ts",
      "#EXT-X-ENDLIST",
    ].join("\n");

    const cleaned = cleanM3u8Manifest(playlist, SOURCE_URL, { config: cfg, proxyBuilder });
    assert.equal(cleaned.strippedCount, 2);
    assert.doesNotMatch(cleaned.manifest, /bad-sponsor\.test/);
    assert.doesNotMatch(cleaned.manifest, /custom_promo_kw/);

    const disabledCfg = normalizeAdStripConfig({ ...cfg, enabled: false });
    const passthrough = cleanM3u8Manifest(playlist, SOURCE_URL, { config: disabledCfg, proxyBuilder });
    assert.equal(passthrough.strippedCount, 0);
    assert.match(passthrough.manifest, /bad-sponsor\.test/);
  } finally {
    resetAdStripConfigCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("tat ca 4 nguon (kkphim, nguonc, vsmov, homelab) deu di qua cung resolver resolvePlayableStream", () => {
  const providers = [
    {
      provider: "kkphim",
      episode: {
        linkM3u8: "https://s1.kkphim.example/v1/index.m3u8",
        linkEmbed: "https://player.phimapi.com/player/?url=https://s1.kkphim.example/v1/index.m3u8",
      },
    },
    {
      provider: "nguonc",
      episode: {
        linkM3u8: null,
        linkEmbed:
          "https://embed.nguonc.example/player/?url=https%3A%2F%2Fcdn.nguonc.example%2Fhls%2Fep1.m3u8",
      },
    },
    {
      provider: "vsmov",
      episode: {
        linkM3u8: "https://stream.vsmov.example/ep1/master.m3u8",
        linkEmbed: "https://embed.vsmov.example/e/123",
      },
    },
    {
      provider: "homelab",
      episode: {
        linkM3u8: null,
        linkEmbed: null,
        linkDirect: "https://zcloud.homelab.example/media/ep1.m3u8?token=abc",
      },
    },
  ];

  for (const item of providers) {
    const resolved = resolvePlayableStream(item.episode, item.provider);
    assert.equal(resolved.sourceKind, "hls");
    assert.ok(resolved.streamUrl?.startsWith("/api/stream/clean-m3u8?"));
    assert.ok(resolved.streamUrl?.includes(`sv=${item.provider}`));
  }

  const directMp4 = resolvePlayableStream(
    { linkM3u8: null, linkEmbed: null, linkDirect: "https://zcloud.homelab.example/movie.mp4" },
    "homelab",
  );
  assert.equal(directMp4.sourceKind, "file");
  assert.equal(directMp4.streamUrl, "https://zcloud.homelab.example/movie.mp4");

  const preferred = pickPreferredServerIndex([
    {
      serverName: "Embed Only",
      episodes: [{ name: "1", slug: "1", filename: null, linkM3u8: null, linkEmbed: "https://iframe.only/1" }],
    },
    {
      serverName: "Clean HLS",
      episodes: [
        {
          name: "1",
          slug: "1",
          filename: null,
          linkM3u8: "https://cdn.example/index.m3u8",
          linkEmbed: null,
        },
      ],
    },
  ]);
  assert.equal(preferred, 1);

  assert.equal(isSafePublicStreamUrl("http://127.0.0.1:8080/internal.m3u8"), null);
  assert.equal(isSafePublicStreamUrl("http://169.254.169.254/latest/meta-data"), null);
  assert.ok(isSafePublicStreamUrl("https://cdn.movie-origin.example/hls/index.m3u8"));
});

test("cat sach convertv9 tren CDN moi (kvp1202) va cum DISCONTINUITY + KEY=NONE + SCTE-35 CUE-OUT", () => {
  const playlist = [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    "#EXTINF:4.0,",
    "a1.ts",
    "#EXTINF:4.0,",
    "a2.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXTINF:3.6,",
    "convertv9/m73Ze5qS.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXTINF:4.0,",
    "a3.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXT-X-KEY:METHOD=NONE",
    "#EXTINF:5.0,",
    "/v9/sponsor_alpha_custom_id_9999/segment_0001.ts",
    "#EXTINF:5.0,",
    "/v9/sponsor_alpha_custom_id_9999/segment_0002.ts",
    "#EXT-X-DISCONTINUITY",
    "#EXTINF:4.0,",
    "a4.ts",
    "#EXT-X-CUE-OUT:DURATION=10",
    "#EXTINF:5.0,",
    "promo_clip_01.ts",
    "#EXT-X-CUE-IN",
    "#EXTINF:4.0,",
    "a5.ts",
    "#EXT-X-ENDLIST",
  ].join("\n");

  const result = cleanM3u8Manifest(playlist, "https://a.kvp1202.com/20261204/abc/3500kb/hls/index.m3u8", {
    config: DEFAULT_AD_STRIP_CONFIG,
    proxyBuilder,
  });

  assert.equal(result.mode, "media");
  assert.equal(result.strippedCount, 3);
  assert.match(result.manifest, /https:\/\/a\.kvp1202\.com\/20261204\/abc\/3500kb\/hls\/m73Ze5qS\.ts/);
  assert.doesNotMatch(result.manifest, /convertv9\//);
  assert.doesNotMatch(result.manifest, /sponsor_alpha_custom_id_9999/);
  assert.doesNotMatch(result.manifest, /promo_clip_01/);
  assert.ok(result.restoredConvertSampleUrl?.endsWith("/3500kb/hls/m73Ze5qS.ts"));
});

test("maskPublicPayload boc linkM3u8, linkEmbed va keyProxyBuilder an URI khoa AES", () => {
  const masked = maskPublicPayload({
    provider: "kkphim",
    posterUrl: "https://phimimg.com/poster.jpg",
    servers: [
      {
        serverName: "Vietsub",
        episodes: [
          {
            name: "Tap 1",
            slug: "tap-1",
            filename: "",
            linkM3u8: "https://s3.phim1280.tv/20240413/aV642Td0/index.m3u8",
            linkEmbed: "https://player.phimapi.com/player/?url=https://s3.phim1280.tv/20240413/aV642Td0/index.m3u8",
          },
        ],
      },
    ],
  });

  const ep = masked.servers[0].episodes[0];
  assert.ok(ep.linkM3u8?.startsWith("/api/stream/clean-m3u8?t="));
  assert.doesNotMatch(ep.linkM3u8 ?? "", /s3\.phim1280\.tv/);
  assert.equal(ep.linkEmbed, null);

  const token = new URL(ep.linkM3u8!, "http://local").searchParams.get("t");
  assert.equal(decodeOpaqueUrl(token!), "https://s3.phim1280.tv/20240413/aV642Td0/index.m3u8");

  const resolved = resolvePlayableStream(ep, "kkphim");
  assert.equal(resolved.streamUrl, ep.linkM3u8);

  const mediaPlaylist = [
    "#EXTM3U",
    '#EXT-X-KEY:METHOD=AES-128,URI="enc.key"',
    "#EXTINF:4.0,",
    "seg-01.ts",
    "#EXT-X-ENDLIST",
  ].join("\n");
  const cleaned = cleanM3u8Manifest(mediaPlaylist, "https://s3.phim1280.tv/hls/index.m3u8", {
    config: DEFAULT_AD_STRIP_CONFIG,
    proxyBuilder,
    keyProxyBuilder: (abs) => `/api/stream/tv-segment?t=${encodeURIComponent(abs)}`,
  });
  assert.match(cleaned.manifest, /URI="\/api\/stream\/tv-segment\?t=/);
  assert.match(cleaned.manifest, /https:\/\/s3\.phim1280\.tv\/hls\/seg-01\.ts/);
});
