import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

const srcRootUrl = new URL("../src/", import.meta.url).href;
const registerHooks = (nodeModule as unknown as { registerHooks?: RegisterHooksFn }).registerHooks;
if (registerHooks) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier.startsWith("@/")) {
        const sub = specifier.slice(2);
        const target = /\.[a-z0-9]+$/i.test(sub) ? `${srcRootUrl}${sub}` : `${srcRootUrl}${sub}.ts`;
        return nextResolve(target, context);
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

const { isPublicAdultLegalPath } = await import("../src/lib/adult-gate");
const {
  normalizeNameTier,
  resolveNameTierClass,
  resolveNameTierFromRank,
  resolveRankBadgeLabel,
} = await import("../src/lib/name-tier");

test("isPublicAdultLegalPath matches ONLY the 3 public legal/safety adult routes", () => {
  assert.equal(isPublicAdultLegalPath("/phim18/yeu-cau-go-bo"), true);
  assert.equal(isPublicAdultLegalPath("/phim18/yeu-cau-go-bo/"), true);
  assert.equal(isPublicAdultLegalPath("/phim18/quy-dinh"), true);
  assert.equal(isPublicAdultLegalPath("/phim18/lien-he"), true);

  assert.equal(isPublicAdultLegalPath("/phim18"), false);
  assert.equal(isPublicAdultLegalPath("/phim18/video"), false);
  assert.equal(isPublicAdultLegalPath("/phim18/clip-ngan"), false);
  assert.equal(isPublicAdultLegalPath("/phim18/quy-dinh/extra"), false);
  assert.equal(isPublicAdultLegalPath("/ban-be"), false);
  assert.equal(isPublicAdultLegalPath("/u/alice"), false);
});

test("name-tier helpers map Top 1/2/3 colors and rank badge labels accurately", () => {
  assert.equal(resolveNameTierFromRank(1), "top1");
  assert.equal(resolveNameTierFromRank(2), "top2");
  assert.equal(resolveNameTierFromRank(3), "top3");
  assert.equal(resolveNameTierFromRank(4), "normal");
  assert.equal(resolveNameTierFromRank(null), "normal");

  assert.equal(normalizeNameTier("top2", 1), "top2");
  assert.equal(normalizeNameTier("unknown", 3), "top3");

  assert.equal(resolveNameTierClass("top1"), "text-[#ef4444] font-semibold");
  assert.equal(resolveNameTierClass("top2"), "text-[#3b82f6] font-semibold");
  assert.equal(resolveNameTierClass("top3"), "text-[#22c55e] font-semibold");
  assert.equal(resolveNameTierClass("normal"), "");

  assert.equal(resolveRankBadgeLabel("top1"), "Top 1");
  assert.equal(resolveRankBadgeLabel("top2"), "Top 2");
  assert.equal(resolveRankBadgeLabel("top3"), "Top 3");
  assert.equal(resolveRankBadgeLabel("normal"), null);
});
