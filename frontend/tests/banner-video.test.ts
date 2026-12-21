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

const { normalizeMobileVideoAspect, resolveBannerVideo, resolveMobileVideoAspect } = await import("../src/lib/banner-video");

test("phan giai file upload noi bo va link MP4 truc tiep", () => {
  const local = resolveBannerVideo("/api/media/asset-abc123.mp4");
  assert.equal(local?.kind, "mp4");
  assert.equal(local?.src, "/api/media/asset-abc123.mp4");

  const cdn = resolveBannerVideo("https://vz-abc.b-cdn.net/movie/play_720p.mp4?token=1");
  assert.equal(cdn?.kind, "mp4");
  assert.equal(cdn?.src, "https://vz-abc.b-cdn.net/movie/play_720p.mp4?token=1");
});

test("phan giai dung link HLS .m3u8", () => {
  const hls = resolveBannerVideo("https://vz-123.b-cdn.net/9988/playlist.m3u8?v=1");
  assert.equal(hls?.kind, "hls");
  assert.equal(hls?.src, "https://vz-123.b-cdn.net/9988/playlist.m3u8?v=1");
});

test("chuan hoa Bunny Stream embed va play sang tham so autoplay mute loop", () => {
  const playUrl = resolveBannerVideo("https://iframe.mediadelivery.net/play/12345/abcd-ef");
  assert.equal(playUrl?.kind, "bunny_embed");
  const parsed = new URL(playUrl!.embedUrl);
  assert.equal(parsed.pathname, "/embed/12345/abcd-ef");
  assert.equal(parsed.searchParams.get("autoplay"), "true");
  assert.equal(parsed.searchParams.get("muted"), "true");
  assert.equal(parsed.searchParams.get("loop"), "true");
  assert.equal(parsed.searchParams.get("responsive"), "true");
});

test("trich xuat YouTube ID tu watch, youtu.be, shorts, embed thanh iframe sach", () => {
  for (const url of [
    "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=12",
    "https://youtu.be/dQw4w9WgXcQ",
    "https://www.youtube.com/shorts/dQw4w9WgXcQ",
    "https://www.youtube.com/embed/dQw4w9WgXcQ?si=abc",
  ]) {
    const resolved = resolveBannerVideo(url);
    assert.equal(resolved?.kind, "youtube");
    assert.equal(resolved?.videoId, "dQw4w9WgXcQ");
    assert.match(resolved!.embedUrl, /autoplay=1&mute=1&controls=0/);
    assert.match(resolved!.embedUrl, /playlist=dQw4w9WgXcQ/);
  }
});

test("tu choi scheme khong an toan va chuoi rong", () => {
  assert.equal(resolveBannerVideo(""), null);
  assert.equal(resolveBannerVideo("javascript:alert(1)"), null);
  assert.equal(resolveBannerVideo("//evil.example/a.mp4"), null);
  assert.equal(resolveBannerVideo("ftp://cdn.example/a.mp4"), null);
});

test("chuan hoa va suy ra ty le video mobile chinh xac", () => {
  assert.equal(normalizeMobileVideoAspect("9:16"), "9:16");
  assert.equal(normalizeMobileVideoAspect("7:3"), "auto");

  const shorts = resolveBannerVideo("https://www.youtube.com/shorts/dQw4w9WgXcQ");
  const ytWatch = resolveBannerVideo("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  const mp4 = resolveBannerVideo("https://cdn.example/clip.mp4");

  assert.equal(resolveMobileVideoAspect({ configured: "9:16", source: ytWatch }), "9:16");
  assert.equal(resolveMobileVideoAspect({ configured: "auto", source: shorts }), "9:16");
  assert.equal(resolveMobileVideoAspect({ configured: "auto", source: ytWatch }), "16:9");
  assert.equal(
    resolveMobileVideoAspect({
      configured: "auto",
      source: mp4,
      detected: { width: 720, height: 1280 },
    }),
    "9:16",
  );
  assert.equal(
    resolveMobileVideoAspect({
      configured: "auto",
      source: mp4,
      detected: { width: 1080, height: 1350 },
    }),
    "4:5",
  );
  assert.equal(resolveMobileVideoAspect({ configured: "auto", source: mp4, detected: null }), "fill");
});
