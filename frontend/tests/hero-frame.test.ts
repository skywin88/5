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
  computeMobileSplitSpacerMinHeightPct,
  DEFAULT_HERO_IMAGE_LAYOUT,
  HERO_STANDARD_FADE_LAYOUT_PATCH,
  resolveEffectiveFadeHeightPct,
  resolveHeroImageLayoutMetrics,
  resolveHeroOverlayMetrics,
  resolveHeroViewportHeights,
} = await import("../src/lib/hero-frame");

test("resolveEffectiveFadeHeightPct maps 0..100 slider to 4..100 anti-seam floor", () => {
  assert.equal(resolveEffectiveFadeHeightPct(0), 4);
  assert.equal(resolveEffectiveFadeHeightPct(-15), 4);
  assert.equal(resolveEffectiveFadeHeightPct(Number.NaN), 4);
  assert.equal(resolveEffectiveFadeHeightPct(50), 52);
  assert.equal(resolveEffectiveFadeHeightPct(100), 100);
  assert.equal(resolveEffectiveFadeHeightPct(140), 100);
});

test("buildHeroBottomFadeBackground keeps only 0..4% anti-seam edge when fade opacity is 0", () => {
  const clearImage = buildHeroBottomFadeBackground({
    baseColor: "#040508",
    scrimAlpha: 0,
    fadeHeightPct: 4,
    hasMobileImageSplit: false,
    isMidnightSkin: false,
  });
  assert.match(clearImage, /#040508 0%/);
  assert.match(clearImage, /#040508 0%, transparent\) 0%/);
  assert.match(clearImage, /78%, transparent\) 1\.4%/);
  assert.match(clearImage, /32%, transparent\) 2\.8%/);
  assert.match(clearImage, /transparent 4%\)/);

  const mobileMidnight = buildHeroBottomFadeBackground({
    baseColor: "#191B24",
    scrimAlpha: 0.92,
    fadeHeightPct: 84,
    hasMobileImageSplit: true,
    isMidnightSkin: true,
    seamAlpha: 0.88,
    seamHeightPct: 28,
  });
  // 5-stop exponential curve + mobile seam + 0..4% protective floor
  assert.match(mobileMidnight, /#191B24 92%/);
  assert.match(mobileMidnight, /86\.5%.*transparent\) 13\.4%/);
  assert.match(mobileMidnight, /58\.9%.*transparent\) 37\.0%/);
  assert.match(mobileMidnight, /22\.1%.*transparent\) 62\.2%/);
  assert.match(mobileMidnight, /transparent 84%\), linear-gradient/);
  assert.match(mobileMidnight, /#191B24 88%, transparent\) 0%/);
  assert.match(mobileMidnight, /transparent 28%\), linear-gradient\(0deg, #191B24 0%/);
  assert.match(mobileMidnight, /transparent 4%\)$/);

  const customSeam = buildHeroBottomFadeBackground({
    baseColor: "#06070B",
    scrimAlpha: 0,
    fadeHeightPct: 4,
    hasMobileImageSplit: true,
    isMidnightSkin: false,
    seamAlpha: 0,
    seamHeightPct: 24,
  });
  assert.match(customSeam, /#06070B 0%, transparent\) 0%/);
  assert.match(customSeam, /transparent 24%\), linear-gradient\(0deg, #06070B 0%/);
  assert.match(customSeam, /transparent 4%\)$/);

  const classicDesktop = buildHeroBottomFadeBackground({
    baseColor: "#12141C",
    scrimAlpha: 0.72,
    fadeHeightPct: 68,
    hasMobileImageSplit: false,
    isMidnightSkin: false,
  });
  const midnightDesktop = buildHeroBottomFadeBackground({
    baseColor: "#12141C",
    scrimAlpha: 0.72,
    fadeHeightPct: 68,
    hasMobileImageSplit: false,
    isMidnightSkin: true,
  });
  assert.equal(classicDesktop, midnightDesktop);
});

test("resolveHeroOverlayMetrics separates bottom fade and scrim/veil opacity with backward compat", () => {
  assert.deepEqual(resolveHeroOverlayMetrics(undefined, { isVideo: false, isMobile: false }), {
    overlayOpacityPct: 90,
    fadeHeightPct: 82.7,
    scrimOpacityPct: 68,
    veilOpacityPct: 68,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });
  assert.deepEqual(resolveHeroOverlayMetrics(undefined, { isVideo: false, isMobile: true }), {
    overlayOpacityPct: 92,
    fadeHeightPct: 84.6,
    scrimOpacityPct: 65,
    veilOpacityPct: 65,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });
  assert.deepEqual(resolveHeroOverlayMetrics(undefined, { isVideo: true, isMobile: false }), {
    overlayOpacityPct: 38,
    fadeHeightPct: 34.7,
    scrimOpacityPct: 60,
    veilOpacityPct: 60,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });
  assert.deepEqual(resolveHeroOverlayMetrics(undefined, { isVideo: true, isMobile: true }), {
    overlayOpacityPct: 42,
    fadeHeightPct: 38.6,
    scrimOpacityPct: 60,
    veilOpacityPct: 60,
    mobileSeamFadeOpacityPct: 88,
    mobileSeamFadeHeightPct: 28,
  });

  // Independent scrim/veil slider even when bottom fade is 0
  assert.deepEqual(
    resolveHeroOverlayMetrics(
      {
        gradientOpacity: 0,
        imageFadeHeightDesktopPct: 0,
        imageScrimOpacityPct: 45,
      },
      { isVideo: false, isMobile: false },
    ),
    {
      overlayOpacityPct: 0,
      fadeHeightPct: 4,
      scrimOpacityPct: 45,
      veilOpacityPct: 45,
      mobileSeamFadeOpacityPct: 88,
      mobileSeamFadeHeightPct: 28,
    },
  );

  // Explicit 0% fade, 0% scrim, and custom mobile seam fade bounds
  assert.deepEqual(
    resolveHeroOverlayMetrics(
      {
        mobileGradientOpacity: 0,
        imageFadeHeightMobilePct: 0,
        mobileScrimOpacityPct: 0,
        mobileSeamFadeOpacityPct: 140,
        mobileSeamFadeHeightPct: 60,
      },
      { isVideo: false, isMobile: true },
    ),
    {
      overlayOpacityPct: 0,
      fadeHeightPct: 4,
      scrimOpacityPct: 0,
      veilOpacityPct: 0,
      mobileSeamFadeOpacityPct: 100,
      mobileSeamFadeHeightPct: 40,
    },
  );

  // Legacy configs with 0 gradientOpacity and missing scrim fields stay fog-free
  assert.deepEqual(
    resolveHeroOverlayMetrics(
      {
        gradientOpacity: 0,
        mobileGradientOpacity: 0,
        videoGradientOpacity: 0,
        videoGradientOpacityMobile: 0,
        imageFadeHeightDesktopPct: 0,
        imageFadeHeightMobilePct: 0,
        videoFadeHeightDesktopPct: 0,
        videoFadeHeightMobilePct: 0,
      },
      { isVideo: false, isMobile: true },
    ),
    {
      overlayOpacityPct: 0,
      fadeHeightPct: 4,
      scrimOpacityPct: 0,
      veilOpacityPct: 0,
      mobileSeamFadeOpacityPct: 88,
      mobileSeamFadeHeightPct: 28,
    },
  );
});

test("resolveHeroImageLayoutMetrics defaults to 76% mobile frame, 0px offset, and calculates mobile spacer", () => {
  assert.deepEqual(DEFAULT_HERO_IMAGE_LAYOUT, {
    imageFrameHeightMobilePct: 76,
    imageContentOffsetMobilePx: 0,
    imageContentOffsetDesktopPx: 0,
  });

  assert.equal(HERO_STANDARD_FADE_LAYOUT_PATCH.gradientOpacity, 90);
  assert.equal(HERO_STANDARD_FADE_LAYOUT_PATCH.mobileGradientOpacity, 92);
  assert.equal(HERO_STANDARD_FADE_LAYOUT_PATCH.imageFrameHeightMobilePct, 76);
  assert.equal(HERO_STANDARD_FADE_LAYOUT_PATCH.mobileSeamFadeOpacityPct, 88);
  assert.equal(HERO_STANDARD_FADE_LAYOUT_PATCH.mobileSeamFadeHeightPct, 28);

  assert.equal(computeMobileSplitSpacerMinHeightPct(76), 44);
  assert.equal(computeMobileSplitSpacerMinHeightPct(40), 18);

  assert.deepEqual(resolveHeroImageLayoutMetrics(undefined), DEFAULT_HERO_IMAGE_LAYOUT);

  assert.deepEqual(
    resolveHeroImageLayoutMetrics({
      imageFrameHeightMobilePct: 20,
      imageContentOffsetMobilePx: 260,
      imageContentOffsetDesktopPx: 300,
    }),
    {
      imageFrameHeightMobilePct: 35,
      imageContentOffsetMobilePx: 260,
      imageContentOffsetDesktopPx: 240,
    },
  );

  assert.deepEqual(
    resolveHeroImageLayoutMetrics({
      imageFrameHeightMobilePct: 120,
      imageContentOffsetMobilePx: -260,
      imageContentOffsetDesktopPx: -260,
    }),
    {
      imageFrameHeightMobilePct: 100,
      imageContentOffsetMobilePx: -200,
      imageContentOffsetDesktopPx: -200,
    },
  );
});

test("resolveHeroViewportHeights maps Admin PC/Tablet/Mobile heights and respects custom mobile split override", () => {
  assert.deepEqual(resolveHeroViewportHeights(undefined, { hasMobileImageSplit: true }), {
    desktopPx: 780,
    tabletPx: 620,
    mobilePx: null,
    mobileCustomPx: 520,
  });

  assert.deepEqual(
    resolveHeroViewportHeights(
      { heightDesktopPx: 880, heightTabletPx: 680, heightMobilePx: 460 },
      { hasMobileImageSplit: true },
    ),
    {
      desktopPx: 880,
      tabletPx: 680,
      mobilePx: 460,
      mobileCustomPx: 460,
    },
  );

  assert.deepEqual(
    resolveHeroViewportHeights(
      { heightDesktopPx: 2000, heightTabletPx: 200, heightMobilePx: 1200 },
      { hasMobileImageSplit: false },
    ),
    {
      desktopPx: 1440,
      tabletPx: 440,
      mobilePx: 920,
      mobileCustomPx: 920,
    },
  );
});
