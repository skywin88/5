import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";
import { resolve } from "node:path";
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
  buildHeroBottomFadeBackground,
  DEFAULT_HERO_IMAGE_LAYOUT,
  resolveEffectiveFadeHeightPct,
  resolveHeroImageLayoutMetrics,
  resolveHeroOverlayMetrics,
} = await import("../src/lib/hero-frame");
const { resolveNextPositionsMap } = await import("../src/lib/library");
const { resolvePlayableStream } = await import("../src/lib/stream");
const { isSafeRedirectPath } = await import("../src/lib/viewer-auth");

test("resolveEffectiveFadeHeightPct maps 0..100 slider to 4..100 floor", () => {
  assert.equal(resolveEffectiveFadeHeightPct(0), 4);
  assert.equal(resolveEffectiveFadeHeightPct(-10), 4);
  assert.equal(resolveEffectiveFadeHeightPct(Number.NaN), 4);
  assert.equal(resolveEffectiveFadeHeightPct(50), 52);
  assert.equal(resolveEffectiveFadeHeightPct(100), 100);
  assert.equal(resolveEffectiveFadeHeightPct(140), 100);
});

test("buildHeroBottomFadeBackground preserves unconditional 0..4% seam blend even when scrimAlpha is 0", () => {
  const classicZero = buildHeroBottomFadeBackground({
    baseColor: "#040508",
    scrimAlpha: 0,
    fadeHeightPct: 4,
    hasMobileImageSplit: false,
    isMidnightSkin: false,
  });
  assert.match(classicZero, /#040508 0%/);
  assert.match(classicZero, /78%, transparent\) 1\.4%/);
  assert.match(classicZero, /32%, transparent\) 2\.8%/);
  assert.match(classicZero, /transparent 4%\)/);

  const midnightMobile = buildHeroBottomFadeBackground({
    baseColor: "#191B24",
    scrimAlpha: 0.85,
    fadeHeightPct: 55,
    hasMobileImageSplit: true,
    isMidnightSkin: true,
  });
  assert.match(midnightMobile, /#191B24 85%/);
  assert.match(midnightMobile, /#191B24 88%, transparent\) 0%/);
  assert.match(midnightMobile, /transparent 55%\), linear-gradient/);
  assert.match(midnightMobile, /transparent 28%\), linear-gradient\(0deg, #191B24 0%/);
});

test("resolveHeroImageLayoutMetrics defaults mobile image frame height to 76% and offset to 0px", () => {
  assert.equal(DEFAULT_HERO_IMAGE_LAYOUT.imageFrameHeightMobilePct, 76);
  assert.equal(DEFAULT_HERO_IMAGE_LAYOUT.imageContentOffsetMobilePx, 0);
  assert.equal(resolveHeroImageLayoutMetrics(undefined).imageFrameHeightMobilePct, 76);
  assert.equal(resolveHeroImageLayoutMetrics({ imageFrameHeightMobilePct: 58 }).imageFrameHeightMobilePct, 58);
});

test("resolveHeroOverlayMetrics applies 4% minimum fade floor for image and video on desktop and mobile", () => {
  const zeroHero = {
    gradientOpacity: 0,
    mobileGradientOpacity: 0,
    videoGradientOpacity: 0,
    videoGradientOpacityMobile: 0,
    imageScrimOpacityPct: 0,
    mobileScrimOpacityPct: 0,
    videoScrimOpacityPct: 0,
    videoScrimOpacityMobilePct: 0,
    imageFadeHeightDesktopPct: 0,
    imageFadeHeightMobilePct: 0,
    videoFadeHeightDesktopPct: 0,
    videoFadeHeightMobilePct: 0,
  };

  assert.deepEqual(resolveHeroOverlayMetrics(zeroHero, { isVideo: false, isMobile: false }), {
    overlayOpacityPct: 0,
    fadeHeightPct: 4,
    scrimOpacityPct: 0,
    veilOpacityPct: 0,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });
  assert.deepEqual(resolveHeroOverlayMetrics(zeroHero, { isVideo: false, isMobile: true }), {
    overlayOpacityPct: 0,
    fadeHeightPct: 4,
    scrimOpacityPct: 0,
    veilOpacityPct: 0,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });
  assert.deepEqual(resolveHeroOverlayMetrics(zeroHero, { isVideo: true, isMobile: false }), {
    overlayOpacityPct: 0,
    fadeHeightPct: 4,
    scrimOpacityPct: 0,
    veilOpacityPct: 0,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });
  assert.deepEqual(resolveHeroOverlayMetrics(zeroHero, { isVideo: true, isMobile: true }), {
    overlayOpacityPct: 0,
    fadeHeightPct: 4,
    scrimOpacityPct: 0,
    veilOpacityPct: 0,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });
});

test("resolveNextPositionsMap protects >=10s timestamps against cold-start <10s and moves updated keys to tail", () => {
  const initial: Record<string, number> = {
    "meophim.com:movie-1:0:0": 620,
    "meophim.com:movie-2:0:0": 140,
    "meophim.com:movie-3:0:0": 310,
    "meophim.com:movie-4:0:0": 880,
    "meophim.com:movie-5:0:0": 45,
    "meophim.com:movie-6:0:0": 990,
  };

  // Cold-start 5s report must NOT wipe existing >=10s position
  const afterColdStart = resolveNextPositionsMap(
    initial,
    "meophim.com:movie-1:0:0",
    5,
    2400,
  );
  assert.equal(afterColdStart, initial);
  assert.equal(afterColdStart["meophim.com:movie-1:0:0"], 620);

  // Explicit clear under 10s deletes the key
  const afterExplicitClear = resolveNextPositionsMap(
    initial,
    "meophim.com:movie-1:0:0",
    4,
    2400,
    { allowClearUnderTen: true },
  );
  assert.equal(afterExplicitClear["meophim.com:movie-1:0:0"], undefined);

  // Updating an older key moves it to the tail while keeping >=5 movies intact
  const afterResumeUpdate = resolveNextPositionsMap(
    initial,
    "meophim.com:movie-2:0:0",
    205.7,
    2400,
  );
  const keys = Object.keys(afterResumeUpdate);
  assert.equal(keys.length, 6);
  assert.equal(keys[keys.length - 1], "meophim.com:movie-2:0:0");
  assert.equal(afterResumeUpdate["meophim.com:movie-2:0:0"], 205);

  // Nearly done (> duration - 30) removes the entry
  const afterNearlyDone = resolveNextPositionsMap(
    afterResumeUpdate,
    "meophim.com:movie-3:0:0",
    2380,
    2400,
  );
  assert.equal(afterNearlyDone["meophim.com:movie-3:0:0"], undefined);
});

test("isSafeRedirectPath rejects backslashes, control chars, and external origins", () => {
  assert.equal(isSafeRedirectPath("/phim/abc?sv=meophim.com-s6"), "/phim/abc?sv=meophim.com-s6");
  assert.equal(isSafeRedirectPath("/\\evil.com"), "/phimhay");
  assert.equal(isSafeRedirectPath("//evil.com"), "/phimhay");
  assert.equal(isSafeRedirectPath("/\tevil.com"), "/phimhay");
  assert.equal(isSafeRedirectPath("/login?next=/phimhay"), "/phimhay");
});

test("resolvePlayableStream routes direct .mp4 as file and preserves .jpg/.m3u8 extensions", () => {
  const mp4 = resolvePlayableStream({
    linkEmbed: null,
    linkM3u8: null,
    linkDirect: "https://api.meophim.net/phimngan/demo/ep1.mp4",
  }, "meophim.com-s6");
  assert.equal(mp4.sourceKind, "file");
  assert.equal(mp4.streamUrl, "https://api.meophim.net/phimngan/demo/ep1.mp4");

  const hls = resolvePlayableStream({
    linkEmbed: null,
    linkM3u8: "https://api.meophim.net/phimngan/demo/tap-01/index.m3u8",
    linkDirect: null,
  }, "meophim.com-s6");
  assert.equal(hls.sourceKind, "hls");
  assert.ok(hls.streamUrl?.startsWith("/api/stream/clean-m3u8?"));
});
