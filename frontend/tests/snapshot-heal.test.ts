import assert from "node:assert/strict";
import * as nodeModule from "node:module";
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

const { groupEntriesForRefresh, mergeHealedImages } = await import("../src/lib/snapshot-heal");

test("groupEntriesForRefresh groups unique slugs per provider and skips attempted keys", () => {
  const entries = [
    { slug: "phim-a", provider: "meophim.com" },
    { slug: "phim-a", provider: "meophim.com" },
    { slug: "phim-b", provider: "meophim.com" },
    { slug: "phim-c", provider: "meophim.com-s2" },
  ];
  const attempted = new Set(["meophim.com:phim-b"]);
  const grouped = groupEntriesForRefresh(entries, attempted);

  assert.deepEqual(grouped.get("meophim.com"), ["phim-a"]);
  assert.deepEqual(grouped.get("meophim.com-s2"), ["phim-c"]);
});

test("mergeHealedImages replaces stale thumb/poster URLs without clobbering other fields", () => {
  const entries = [
    {
      slug: "the-beast",
      provider: "meophim.com",
      thumbUrl: "/api/img/old.sig1",
      posterUrl: "/api/img/old.sig2",
      episodeIndex: 0,
    },
    {
      slug: "unchanged",
      provider: "meophim.com",
      thumbUrl: "/api/img/same.sig",
      posterUrl: "/api/img/same2.sig",
      episodeIndex: 1,
    },
  ];
  const updates = [
    {
      slug: "the-beast",
      provider: "meophim.com",
      thumbUrl: "/api/img/fresh.sig1",
      posterUrl: "/api/img/fresh.sig2",
    },
    {
      slug: "unchanged",
      provider: "meophim.com",
      thumbUrl: "/api/img/same.sig",
      posterUrl: "/api/img/same2.sig",
    },
  ];

  const { items, changed } = mergeHealedImages(entries, updates);
  assert.equal(changed, true);
  assert.equal(items[0].thumbUrl, "/api/img/fresh.sig1");
  assert.equal(items[0].posterUrl, "/api/img/fresh.sig2");
  assert.equal(items[0].episodeIndex, 0);
  assert.equal(items[1], entries[1]);
});
