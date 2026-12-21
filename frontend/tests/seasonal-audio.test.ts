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
      if (specifier.startsWith("@/")) {
        const mapped = new URL(`../src/${specifier.slice(2)}`, import.meta.url).pathname;
        const withExt = /\.[a-z0-9]+$/i.test(mapped) ? mapped : `${mapped}.ts`;
        return nextResolve(`file:///${withExt.replace(/^\/+/, "")}`, context);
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

const { resolveSeasonalClickSound } = await import("../src/components/layout/seasonal-audio");
const { mergeStudioConfig } = await import("../src/lib/studio-types");

function fakeElement(classes: string[]) {
  const classSet = new Set(classes);
  const el = {
    classList: {
      contains: (c: string) => classSet.has(c),
    },
    closest: (selector: string) => {
      const tokens = selector
        .split(",")
        .map((s) => s.trim().replace(/^\./, ""))
        .filter(Boolean);
      return tokens.some((t) => classSet.has(t)) ? el : null;
    },
  };
  return el as unknown as Element;
}

test("resolveSeasonalClickSound khop dung hieu ung tren the va tim kiem", () => {
  const movieCard = fakeElement(["seasonal-movie-card"]);
  const searchPanel = fakeElement(["seasonal-frost-panel"]);
  const sectionBar = fakeElement(["seasonal-section-bar"]);

  // Dong: chi keu bang nut khi tung loai be mat duoc bat dong bang
  assert.equal(
    resolveSeasonalClickSound({
      season: "winter",
      target: searchPanel,
      activeCardFrost: "heavy",
      activeSectionFrost: "heavy",
      activePanelFrost: "off",
      activeRainDrip: "off",
    }),
    null,
  );
  assert.equal(
    resolveSeasonalClickSound({
      season: "winter",
      target: searchPanel,
      activeCardFrost: "off",
      activeSectionFrost: "off",
      activePanelFrost: "medium",
      activeRainDrip: "off",
    }),
    "winter",
  );

  // Mua: the phim keu dam nuoc khi rainCardDrip bat; panel luon dong bo mua
  assert.equal(
    resolveSeasonalClickSound({
      season: "rain",
      target: movieCard,
      activeCardFrost: "off",
      activeSectionFrost: "off",
      activePanelFrost: "off",
      activeRainDrip: "off",
    }),
    null,
  );
  assert.equal(
    resolveSeasonalClickSound({
      season: "rain",
      target: movieCard,
      activeCardFrost: "off",
      activeSectionFrost: "off",
      activePanelFrost: "off",
      activeRainDrip: "medium",
    }),
    "rain",
  );

  // Thu & Xuan: la xao xac tren cac muc/the; Ha: khong phat tieng ve khi bam the
  assert.equal(
    resolveSeasonalClickSound({
      season: "fall",
      target: sectionBar,
      activeCardFrost: "off",
      activeSectionFrost: "off",
      activePanelFrost: "off",
      activeRainDrip: "off",
    }),
    "leaves",
  );
  assert.equal(
    resolveSeasonalClickSound({
      season: "spring",
      target: movieCard,
      activeCardFrost: "off",
      activeSectionFrost: "off",
      activePanelFrost: "off",
      activeRainDrip: "off",
    }),
    "leaves",
  );
  assert.equal(
    resolveSeasonalClickSound({
      season: "summer",
      target: movieCard,
      activeCardFrost: "off",
      activeSectionFrost: "off",
      activePanelFrost: "off",
      activeRainDrip: "off",
    }),
    null,
  );
  assert.equal(
    resolveSeasonalClickSound({
      season: "moonlight",
      target: movieCard,
      activeCardFrost: "off",
      activeSectionFrost: "off",
      activePanelFrost: "off",
      activeRainDrip: "off",
    }),
    "leaves",
  );
});

test("mergeStudioConfig giu nguyen seasonalEffect moonlight va cac thong so troi toi", () => {
  const merged = mergeStudioConfig({
    theme: {
      defaultTheme: "dark",
      brandColor: "#c9a45c",
      lightBrandColor: "#8a6a2f",
      borderRadiusPreset: "cinematic",
      fontPreset: "be_vietnam",
      cardStyle: "portrait",
      gridColumnsDesktop: 5,
      gridColumnsMobile: 2,
      enableHoverPreview: true,
      seasonalEffect: "moonlight",
      moonlightDarkness: 45,
      moonlightCardDim: 10,
      moonlightBrightness: 80,
    },
  });

  assert.equal(merged.theme.seasonalEffect, "moonlight");
  assert.equal(merged.theme.moonlightDarkness, 45);
  assert.equal(merged.theme.moonlightCardDim, 10);
  assert.equal(merged.theme.moonlightBrightness, 80);
});
