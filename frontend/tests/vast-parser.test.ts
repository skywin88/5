import assert from "node:assert/strict";
import * as nodeModule from "node:module";
import test from "node:test";

type ResolveContext = { parentURL?: string };
type ResolveResult = { url: string; shortCircuit?: boolean };
type NextResolve = (specifier: string, context: ResolveContext) => ResolveResult;
type RegisterHooksFn = (hooks: {
  resolve: (specifier: string, context: ResolveContext, nextResolve: NextResolve) => ResolveResult;
}) => void;

// Cung cach voi m3u8-cleaner.test.ts: import tuong doi khong duoi file van chay duoc bang node --test.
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

const { parseSkipOffsetValue, parseVastClockSeconds, parseVastXmlDocument, resolveVastCreative } =
  await import("../src/lib/vast-parser");

const INLINE_XML = `<?xml version="1.0"?>
<VAST version="4.0"><Ad><InLine>
  <Impression><![CDATA[https://ads.example/imp?a=1&amp;b=2]]></Impression>
  <Error><![CDATA[https://ads.example/err]]></Error>
  <Creatives><Creative><Linear skipoffset="25%">
    <Duration>00:00:20</Duration>
    <TrackingEvents>
      <Tracking event="start"><![CDATA[https://ads.example/start]]></Tracking>
      <Tracking event="midpoint"><![CDATA[https://ads.example/mid]]></Tracking>
      <Tracking event="skip"><![CDATA[https://ads.example/skip]]></Tracking>
    </TrackingEvents>
    <VideoClicks>
      <ClickThrough><![CDATA[https://brand.example/landing]]></ClickThrough>
      <ClickTracking><![CDATA[https://ads.example/click]]></ClickTracking>
    </VideoClicks>
    <MediaFiles>
      <MediaFile type="video/x-flv">https://cdn.example/old.flv</MediaFile>
      <MediaFile type="application/x-mpegURL">https://cdn.example/ad.m3u8</MediaFile>
      <MediaFile type="video/mp4">https://cdn.example/ad.mp4</MediaFile>
      <MediaFile type="video/mp4">javascript:alert(1)</MediaFile>
    </MediaFiles>
  </Linear></Creative></Creatives>
</InLine></Ad></VAST>`;

test("skipoffset ho tro giay co dinh, HH:MM:SS va phan tram theo thoi luong", () => {
  assert.deepEqual(parseSkipOffsetValue("00:00:05", 30), { skipOffsetSec: 5, skipOffsetPercent: null });
  assert.deepEqual(parseSkipOffsetValue("25%", 20), { skipOffsetSec: 5, skipOffsetPercent: 25 });
  assert.deepEqual(parseSkipOffsetValue("25%", null), { skipOffsetSec: null, skipOffsetPercent: 25 });
  assert.deepEqual(parseSkipOffsetValue("150%", 20), { skipOffsetSec: null, skipOffsetPercent: null });
  assert.equal(parseVastClockSeconds("01:02:03"), 3723);
  assert.equal(parseVastClockSeconds("abc"), null);
});

test("VAST inline chon mp4, bo flv va url khong an toan, giu tracking va click", () => {
  const parsed = parseVastXmlDocument(INLINE_XML);
  assert.equal(parsed?.kind, "inline");
  if (parsed?.kind !== "inline") return;
  const c = parsed.creative;
  assert.equal(c.mediaUrl, "https://cdn.example/ad.mp4");
  assert.equal(c.clickThroughUrl, "https://brand.example/landing");
  assert.deepEqual(c.impressionUrls, ["https://ads.example/imp?a=1&b=2"]);
  assert.deepEqual(c.clickTrackingUrls, ["https://ads.example/click"]);
  assert.equal(c.durationSec, 20);
  assert.equal(c.skipOffsetSec, 5);
  assert.deepEqual(c.tracking?.start, ["https://ads.example/start"]);
  assert.deepEqual(c.tracking?.skip, ["https://ads.example/skip"]);
  assert.deepEqual(c.tracking?.error, ["https://ads.example/err"]);
});

test("VAST khong co media hop le hoac rong thi tra null", () => {
  assert.equal(parseVastXmlDocument(""), null);
  assert.equal(
    parseVastXmlDocument(
      `<VAST><Ad><InLine><MediaFile type="video/mp4">ftp://x/y.mp4</MediaFile></InLine></Ad></VAST>`,
    ),
    null,
  );
});

test("wrapper gop impression, click va tracking cua wrapper vao creative con", async () => {
  const wrapperXml = `<VAST><Ad><Wrapper>
    <Impression>https://wrap.example/imp</Impression>
    <VASTAdTagURI><![CDATA[https://child.example/vast.xml]]></VASTAdTagURI>
    <Creatives><Creative><Linear><VideoClicks>
      <ClickTracking>https://wrap.example/click</ClickTracking>
    </VideoClicks></Linear></Creative></Creatives>
  </Wrapper></Ad></VAST>`;
  const calls: string[] = [];
  const fetchImpl = (async (url: string) => {
    calls.push(url);
    const body = url.startsWith("https://wrap.example/root") ? wrapperXml : INLINE_XML;
    return new Response(body, { status: 200 });
  }) as unknown as typeof fetch;

  const creative = await resolveVastCreative("https://wrap.example/root.xml", { fetchImpl });
  assert.deepEqual(calls, ["https://wrap.example/root.xml", "https://child.example/vast.xml"]);
  assert.equal(creative?.mediaUrl, "https://cdn.example/ad.mp4");
  assert.ok(creative?.impressionUrls.includes("https://wrap.example/imp"));
  assert.ok(creative?.clickTrackingUrls.includes("https://wrap.example/click"));
  assert.ok(creative?.clickTrackingUrls.includes("https://ads.example/click"));
});

test("VMAP lay AdBreak start roi theo AdTagURI, va chan vong lap wrapper", async () => {
  const vmap = `<vmap:VMAP xmlns:vmap="http://www.iab.net/videosuite/vmap" version="1.0">
    <vmap:AdBreak timeOffset="end" breakType="linear"><vmap:AdSource><vmap:AdTagURI>https://late.example/x</vmap:AdTagURI></vmap:AdSource></vmap:AdBreak>
    <vmap:AdBreak timeOffset="start" breakType="linear"><vmap:AdSource><vmap:AdTagURI><![CDATA[https://pre.example/vast.xml]]></vmap:AdTagURI></vmap:AdSource></vmap:AdBreak>
  </vmap:VMAP>`;
  const fetchImpl = (async (url: string) =>
    new Response(url.includes("vmap") ? vmap : INLINE_XML, { status: 200 })) as unknown as typeof fetch;
  const creative = await resolveVastCreative("https://ads.example/vmap.xml", { fetchImpl });
  assert.equal(creative?.mediaUrl, "https://cdn.example/ad.mp4");

  const loopXml = `<VAST><Ad><Wrapper><VASTAdTagURI>https://loop.example/a.xml</VASTAdTagURI></Wrapper></Ad></VAST>`;
  const loopFetch = (async () => new Response(loopXml, { status: 200 })) as unknown as typeof fetch;
  assert.equal(await resolveVastCreative("https://loop.example/a.xml", { fetchImpl: loopFetch }), null);
});

test("tu choi URL khong phai http(s) va loi mang thi tra null", async () => {
  assert.equal(await resolveVastCreative("javascript:alert(1)"), null);
  const failFetch = (async () => {
    throw new Error("network");
  }) as unknown as typeof fetch;
  assert.equal(await resolveVastCreative("https://ads.example/x.xml", { fetchImpl: failFetch }), null);
});
