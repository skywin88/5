import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import * as path from "node:path";
import test from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

const SRC_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");

const registerHooks = (nodeModule as unknown as { registerHooks?: RegisterHooksFn }).registerHooks;
if (registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith("@/")) {
        const sub = specifier.slice(2);
        const abs = path.join(SRC_ROOT, /\.[a-z0-9]+$/i.test(sub) ? sub : `${sub}.ts`);
        return nextResolve(pathToFileURL(abs).href, context);
      }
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
  PUBLIC_DEFAULT_PROVIDER,
  PUBLIC_NODE4_PROVIDER,
  PUBLIC_NODE5_PROVIDER,
  PUBLIC_TV_PROVIDER,
} = await import("../src/lib/provider-alias");
const {
  stripExternalServerBrand,
  toInternalProvider,
  toPublicCompositeKey,
  toPublicProvider,
} = await import("../src/lib/provider-server-alias");
const { maskExternalStreamUrl, maskPublicPayload } = await import("../src/lib/opaque-url");
const { movieInfoHref, watchEpisodeHref } = await import("../src/lib/movie-routes");
const { readProvider, withProvider } = await import("../src/lib/nav");

test("anh xa 2 chieu ma nguon sang meophim.com va giai ma nguoc cho backend", () => {
  assert.equal(toPublicProvider("kkphim"), PUBLIC_DEFAULT_PROVIDER);
  assert.equal(toPublicProvider("homelab"), PUBLIC_NODE4_PROVIDER);
  assert.equal(toPublicProvider("cms"), PUBLIC_NODE5_PROVIDER);
  assert.equal(toPublicProvider("tv"), PUBLIC_TV_PROVIDER);
  assert.equal(toPublicProvider("nguonc"), "meophim.com-s2");
  assert.equal(toPublicProvider("vsmov"), "meophim.com-s3");

  // Bat bien neu da la bi danh cong khai
  assert.equal(toPublicProvider("meophim.com"), "meophim.com");
  assert.equal(toPublicProvider("meophim.com-s5"), "meophim.com-s5");

  // Giai ma nguoc ve ma noi bo
  assert.equal(toInternalProvider("meophim.com"), "kkphim");
  assert.equal(toInternalProvider("meophim.com-s4"), "homelab");
  assert.equal(toInternalProvider("meophim.com-s5"), "cms");
  assert.equal(toInternalProvider("meophim.com-tv"), "tv");

  // Nguon tuy chinh moi duoc ma hoa an toan va giai ma dung
  const customAlias = toPublicProvider("customcdn");
  assert.ok(customAlias.startsWith("meophim.com-x-"));
  assert.ok(!customAlias.includes("customcdn"));
  assert.equal(toInternalProvider(customAlias), "customcdn");
});

test("maskPublicPayload che toan bo ten nguon thu ba, khoa override va sinh ?sv=", () => {
  const sample = {
    key: "kkphim:aoashi-2",
    site: {
      defaultBrowseProvider: "kkphim",
      playerNoticeText: "Nguon KKPhim tam on dinh",
    },
    studio: {
      hero: {
        slides: [{ id: "kkphim-aoashi-2-179662", provider: "kkphim", slug: "aoashi-2" }],
      },
    },
    serverNodes: [
      { code: "kkphim", label: "Server #1", backupCode: "homelab" },
      { code: "cms", label: "Kho Phim Noi Bo", backupCode: "" },
    ],
    movieOverrides: {
      "kkphim:aoashi-2": { customTitle: "Aoashi 2", customPoster: "https://phimimg.com/p.jpg" },
    },
    movieLogos: {
      "kkphim:aoashi-2": "https://image.tmdb.org/t/p/original/logo.png",
    },
    movie: {
      slug: "aoashi-2",
      provider: "kkphim",
      posterUrl: "https://phimimg.com/upload/poster.jpg",
      servers: [
        {
          serverName: "KKPhim - #Ha Noi (Vietsub)",
          episodes: [
            {
              slug: "tap-01",
              linkM3u8: "https://s3.phim1280.tv/2026/abc/index.m3u8",
              linkEmbed: null,
            },
          ],
        },
      ],
    },
  };

  const masked = maskPublicPayload(sample);
  const serialized = JSON.stringify(masked);

  assert.equal(/kkphim|nguonc|vsmov|homelab|phimimg|phim1280/i.test(serialized), false);
  assert.equal(masked.site.defaultBrowseProvider, "meophim.com");
  assert.equal(masked.site.playerNoticeText, "");
  assert.equal(masked.serverNodes[0].code, "meophim.com");
  assert.equal(masked.serverNodes[0].backupCode, "meophim.com-s4");
  assert.equal(masked.serverNodes[1].code, "meophim.com-s5");
  assert.ok("meophim.com:aoashi-2" in masked.movieOverrides);
  assert.ok("meophim.com:aoashi-2" in masked.movieLogos);
  assert.equal(masked.movie.provider, "meophim.com");
  assert.equal(masked.movie.servers[0].serverName, "#Ha Noi (Vietsub)");
  assert.ok(masked.movie.servers[0].episodes[0].linkM3u8?.includes("&sv=meophim.com"));
  assert.equal(masked.movie.servers[0].episodes[0].linkM3u8?.includes("&source="), false);
});

test("URL helpers dung tham so ?sv= va loai bo ten nguon mac dinh", () => {
  assert.equal(movieInfoHref("kung-fu-panda", "meophim.com"), "/phim/kung-fu-panda");
  assert.equal(
    movieInfoHref("kung-fu-panda", "meophim.com-s5"),
    "/phim/kung-fu-panda?sv=meophim.com-s5",
  );
  assert.equal(
    watchEpisodeHref({ slug: "kung-fu-panda", episodeSlug: "tap-01", provider: "meophim.com", serverIndex: 0 }),
    "/xem-phim/kung-fu-panda/tap-01?server=0",
  );
  assert.equal(
    watchEpisodeHref({ slug: "kung-fu-panda", episodeSlug: "tap-01", provider: "meophim.com-s4", serverIndex: 1 }),
    "/xem-phim/kung-fu-panda/tap-01?sv=meophim.com-s4&server=1",
  );
  assert.equal(withProvider("/duyet", "meophim.com"), "/duyet");
  assert.equal(withProvider("/duyet", "meophim.com-s5"), "/duyet?sv=meophim.com-s5");
  assert.equal(readProvider("meophim.com-s2"), PUBLIC_DEFAULT_PROVIDER);
  assert.equal(toPublicCompositeKey("kkphim:phim-moi"), "meophim.com:phim-moi");
  assert.equal(stripExternalServerBrand("KKPhim - Vietsub", 0), "Vietsub");

  const streamUrl = maskExternalStreamUrl("https://cdn.example.com/hls/master.m3u8", "kkphim");
  assert.ok(streamUrl?.startsWith("/api/stream/clean-m3u8?t="));
  assert.ok(streamUrl?.endsWith("&sv=meophim.com"));
});
