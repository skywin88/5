import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import { resolve } from "node:path";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

const srcRoot = resolve(import.meta.dirname, "../src");
const registerHooks = (nodeModule as unknown as { registerHooks?: RegisterHooksFn }).registerHooks;
if (registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith("@/")) {
        const target = resolve(srcRoot, specifier.slice(2));
        const withExt = /\.[a-z0-9]+$/i.test(target) ? target : `${target}.ts`;
        return { url: pathToFileURL(withExt).href, shortCircuit: true };
      }
      if ((specifier.startsWith("./") || specifier.startsWith("../")) && !/\.[a-z0-9]+$/i.test(specifier)) {
        return nextResolve(`${specifier}.ts`, context);
      }
      return nextResolve(specifier, context);
    },
  });
}

const { normalizeAdultVideoItem, rewriteAdultProxyUrl } = await import("../src/lib/adult-api");

describe("adult-api R2 & playback contract normalization", () => {
  it("rewrites backend /api/v1/adult stream URLs to Next.js /api/adult proxy", () => {
    assert.equal(
      rewriteAdultProxyUrl("/api/v1/adult/stream/s1.abc/tap-01/index.m3u8"),
      "/api/adult/stream/s1.abc/tap-01/index.m3u8",
    );
    assert.equal(
      rewriteAdultProxyUrl("https://api.meophim.net/Hentai/demo/poster.jpg"),
      "https://api.meophim.net/Hentai/demo/poster.jpg",
    );
    assert.equal(rewriteAdultProxyUrl(undefined), "");
  });

  it("normalizes PublicVideoView activeWatchers, rank color, poster thumb, and episodes", () => {
    const item = normalizeAdultVideoItem({
      id: 42,
      slug: "1ldk-jk-demo",
      type: "HENTAI",
      title: "1LDK JK Demo",
      posterUrl: "/api/v1/adult/stream/s1.tok/poster.jpg",
      activeWatchers: 7,
      uploaderRankColor: "#ef4444",
      episodes: [
        {
          slug: "tap-01",
          name: "Tập 1",
          hlsUrl: "/api/v1/adult/stream/s1.tok/tap-01/index.m3u8",
        },
      ],
    });

    assert.equal(item.watchingCount, 7);
    assert.equal(item.uploaderNameTier, "top1");
    assert.equal(item.posterUrl, "/api/adult/stream/s1.tok/poster.jpg");
    assert.equal(item.thumbUrl, "/api/adult/stream/s1.tok/poster.jpg");
    assert.equal(item.episodes?.length, 1);
    assert.equal(item.episodes?.[0].hlsUrl, "/api/adult/stream/s1.tok/tap-01/index.m3u8");
  });
});
