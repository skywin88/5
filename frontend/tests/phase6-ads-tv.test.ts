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

const { matchesAdScope } = await import("../src/lib/ad-runtime");
const { buildQrMatrix } = await import("../src/lib/qr-svg");
const { detectDeviceKind } = await import("../src/lib/use-spatial-nav");

test("matchesAdScope separates main vs adult and suppresses watch rooms", () => {
  assert.equal(matchesAdScope("all", "/phimhay"), true);
  assert.equal(matchesAdScope("all", "/phim18"), true);
  assert.equal(matchesAdScope("main", "/phimhay"), true);
  assert.equal(matchesAdScope("main", "/phim18/video"), false);
  assert.equal(matchesAdScope("adult", "/phim18/video"), true);
  assert.equal(matchesAdScope("adult", "/phimhay"), false);
  assert.equal(matchesAdScope("all", "/xem-chung"), false);
  assert.equal(matchesAdScope("adult", "/phim18/xem-chung/ROOM1"), false);
});

test("buildQrMatrix renders valid Version 5-L finder corners and dark modules", () => {
  const qr = buildQrMatrix("https://meophim.net/tv-confirm?code=ABCD1234");
  assert.equal(qr.size, 41);
  assert.equal(qr.modules.length, 37);
  assert.equal(qr.modules[0].length, 37);
  assert.ok(qr.svgPath.startsWith("M"));
  assert.equal(qr.modules[0][0], true);
  assert.equal(qr.modules[6][6], true);
  assert.equal(qr.modules[1][1], false);
  assert.equal(qr.modules[3][3], true);
});

test("detectDeviceKind classifies Smart TV, mobile, tablet, and desktop", () => {
  assert.equal(
    detectDeviceKind("Mozilla/5.0 (SMART-TV; Linux; Tizen 7.0)", 1920, false),
    "tv",
  );
  assert.equal(detectDeviceKind("Mozilla/5.0 (iPhone)", 390, true), "mobile");
  assert.equal(detectDeviceKind("Mozilla/5.0 (iPad)", 820, true), "tablet");
  assert.equal(detectDeviceKind("Mozilla/5.0 (Windows NT 10.0)", 1440, false), "desktop");
});
