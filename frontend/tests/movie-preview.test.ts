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
  classifyPreviewVideoUrl,
  DEFAULT_THEME_PREVIEW_SETTINGS,
  resolveThemePreviewSettings,
} = await import("../src/lib/movie-preview-cache");

test("classifyPreviewVideoUrl accepts hls/mp4 and rejects youtube and unsafe schemes", () => {
  assert.equal(classifyPreviewVideoUrl("https://youtu.be/dQw4w9WgXcQ"), null);

  const hls = classifyPreviewVideoUrl("https://cdn.example.com/trailer/index.m3u8?token=abc");
  assert.deepEqual(hls, {
    kind: "hls",
    src: "https://cdn.example.com/trailer/index.m3u8?token=abc",
  });

  const mp4 = classifyPreviewVideoUrl("/api/media/trailer.mp4");
  assert.deepEqual(mp4, { kind: "mp4", src: "/api/media/trailer.mp4" });

  assert.equal(classifyPreviewVideoUrl("//evil.example/a.mp4"), null);
  assert.equal(classifyPreviewVideoUrl("javascript:alert(1)"), null);
});

test("resolveThemePreviewSettings returns defaults and clamps preview delays", () => {
  assert.deepEqual(resolveThemePreviewSettings(undefined), DEFAULT_THEME_PREVIEW_SETTINGS);

  const clamped = resolveThemePreviewSettings({
    enableHoverPreview: false,
    previewDesktopEnabled: false,
    previewMobileEnabled: true,
    previewMobilePopupMode: "tap",
    previewAutoplayTrailer: false,
    previewHoverDelayMs: 50,
    previewLongPressMs: 5000,
  });
  assert.equal(clamped.enableHoverPreview, false);
  assert.equal(clamped.previewDesktopEnabled, false);
  assert.equal(clamped.previewMobilePopupMode, "tap");
  assert.equal(clamped.previewHoverDelayMs, 150);
  assert.equal(clamped.previewLongPressMs, 1200);
});
