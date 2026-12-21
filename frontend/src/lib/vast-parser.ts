import { isSafeHttpUrl } from "./url-safety";

export interface VastTrackingEvents {
  start: string[];
  firstQuartile: string[];
  midpoint: string[];
  thirdQuartile: string[];
  complete: string[];
  skip: string[];
  error: string[];
}

export interface VastCreative {
  mediaUrl: string;
  clickThroughUrl: string | null;
  impressionUrls: string[];
  clickTrackingUrls: string[];
  skipOffsetSec: number | null;
  skipOffsetPercent?: number | null;
  durationSec?: number | null;
  tracking?: VastTrackingEvents;
}

type ParsedVastDocument =
  | { kind: "inline"; creative: VastCreative }
  | {
      kind: "wrapper";
      wrapperUri: string;
      impressionUrls: string[];
      clickTrackingUrls: string[];
      errorUrls: string[];
      tracking: VastTrackingEvents;
    }
  | { kind: "vmap"; nextUrl: string | null; inlineXml: string | null };

const EMPTY_TRACKING = (): VastTrackingEvents => ({
  start: [],
  firstQuartile: [],
  midpoint: [],
  thirdQuartile: [],
  complete: [],
  skip: [],
  error: [],
});


function decodeXmlText(raw: string): string {
  const noCdata = raw.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim();
  return noCdata
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .trim();
}

function extractTagEntries(xml: string, localName: string): Array<{ attrs: string; body: string }> {
  const out: Array<{ attrs: string; body: string }> = [];
  const re = new RegExp(
    `<(?:[a-z0-9_-]+:)?${localName}\\b([^>]*)>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?${localName}>`,
    "gi",
  );
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    out.push({ attrs: match[1] ?? "", body: match[2] ?? "" });
  }
  return out;
}

function extractOpeningTagAttrs(xml: string, localName: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<(?:[a-z0-9_-]+:)?${localName}\\b([^>]*)>`, "gi");
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null) {
    out.push(match[1] ?? "");
  }
  return out;
}

function extractAttribute(attrs: string, name: string): string | null {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i");
  const match = attrs.match(re);
  if (!match) return null;
  return decodeXmlText(match[1] ?? match[2] ?? "");
}

function uniqueUrls(urls: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of urls) {
    const safe = isSafeHttpUrl(item, { allowRelative: false });
    if (safe && !seen.has(safe)) {
      seen.add(safe);
      out.push(safe);
    }
  }
  return out;
}

function mergeTracking(a: VastTrackingEvents, b: VastTrackingEvents): VastTrackingEvents {
  return {
    start: uniqueUrls([...a.start, ...b.start]),
    firstQuartile: uniqueUrls([...a.firstQuartile, ...b.firstQuartile]),
    midpoint: uniqueUrls([...a.midpoint, ...b.midpoint]),
    thirdQuartile: uniqueUrls([...a.thirdQuartile, ...b.thirdQuartile]),
    complete: uniqueUrls([...a.complete, ...b.complete]),
    skip: uniqueUrls([...a.skip, ...b.skip]),
    error: uniqueUrls([...a.error, ...b.error]),
  };
}

/** Chuyen chuoi thoi luong VAST (HH:MM:SS hoac giay) thanh so giay. */
export function parseVastClockSeconds(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.endsWith("%")) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const val = Number.parseFloat(trimmed);
    return Number.isFinite(val) && val >= 0 ? Math.round(val) : null;
  }
  const parts = trimmed.split(":").map((part) => Number.parseFloat(part));
  if (parts.length === 3 && parts.every(Number.isFinite)) {
    return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  if (parts.length === 2 && parts.every(Number.isFinite)) {
    return Math.round(parts[0] * 60 + parts[1]);
  }
  return null;
}

/** Giai ma thuoc tinh skipoffset (giay co dinh hoac phan tram %). */
export function parseSkipOffsetValue(
  raw: string | null | undefined,
  durationSec: number | null,
): { skipOffsetSec: number | null; skipOffsetPercent: number | null } {
  if (!raw) return { skipOffsetSec: null, skipOffsetPercent: null };
  const trimmed = raw.trim();
  if (trimmed.endsWith("%")) {
    const pct = Number.parseFloat(trimmed.slice(0, -1));
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
      return { skipOffsetSec: null, skipOffsetPercent: null };
    }
    const sec =
      durationSec && durationSec > 0 ? Math.round((durationSec * pct) / 100) : null;
    return { skipOffsetSec: sec, skipOffsetPercent: pct };
  }
  return {
    skipOffsetSec: parseVastClockSeconds(trimmed),
    skipOffsetPercent: null,
  };
}

function extractTrackingEvents(xml: string, errorUrls: string[]): VastTrackingEvents {
  const tracking = EMPTY_TRACKING();
  tracking.error = uniqueUrls(errorUrls);
  for (const entry of extractTagEntries(xml, "Tracking")) {
    const evt = (extractAttribute(entry.attrs, "event") ?? "").toLowerCase();
    const url = isSafeHttpUrl(decodeXmlText(entry.body), { allowRelative: false });
    if (!url) continue;
    if (evt === "start" || evt === "creativeview") tracking.start.push(url);
    else if (evt === "firstquartile") tracking.firstQuartile.push(url);
    else if (evt === "midpoint") tracking.midpoint.push(url);
    else if (evt === "thirdquartile") tracking.thirdQuartile.push(url);
    else if (evt === "complete") tracking.complete.push(url);
    else if (evt === "skip") tracking.skip.push(url);
  }
  tracking.start = uniqueUrls(tracking.start);
  tracking.firstQuartile = uniqueUrls(tracking.firstQuartile);
  tracking.midpoint = uniqueUrls(tracking.midpoint);
  tracking.thirdQuartile = uniqueUrls(tracking.thirdQuartile);
  tracking.complete = uniqueUrls(tracking.complete);
  tracking.skip = uniqueUrls(tracking.skip);
  return tracking;
}

function pickBestMediaFile(xml: string): string | null {
  const candidates: Array<{ url: string; score: number }> = [];
  for (const entry of extractTagEntries(xml, "MediaFile")) {
    const url = isSafeHttpUrl(decodeXmlText(entry.body), { allowRelative: false });
    if (!url) continue;
    const type = (extractAttribute(entry.attrs, "type") ?? "").toLowerCase();
    if (type.includes("flash") || type.includes("x-flv")) continue;
    const apiFramework = (extractAttribute(entry.attrs, "apiFramework") ?? "").toLowerCase();
    if (apiFramework === "vpaid" && !type.includes("mp4") && !type.includes("webm")) continue;

    let score = 10;
    if (type.includes("mp4") || /\.mp4(?:$|\?)/i.test(url)) score = 100;
    else if (type.includes("mpegurl") || /\.m3u8(?:$|\?)/i.test(url)) score = 80;
    else if (type.includes("webm") || /\.webm(?:$|\?)/i.test(url)) score = 70;
    candidates.push({ url, score });
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.url ?? null;
}

/** Phan tich noi dung XML VAST 2/3/4 hoac VMAP thanh du lieu thuan. */
export function parseVastXmlDocument(xml: string): ParsedVastDocument | null {
  if (!xml || !xml.trim()) return null;

  if (/<(?:[a-z0-9_-]+:)?VMAP\b/i.test(xml)) {
    const breaks = extractTagEntries(xml, "AdBreak");
    const chosen =
      breaks.find((b) => (extractAttribute(b.attrs, "timeOffset") ?? "").toLowerCase() === "start") ??
      breaks[0];
    if (!chosen) return null;
    const vastData = extractTagEntries(chosen.body, "VASTData")[0]?.body ?? null;
    if (vastData && /<VAST\b/i.test(vastData)) {
      return { kind: "vmap", nextUrl: null, inlineXml: vastData };
    }
    const tagUri = extractTagEntries(chosen.body, "AdTagURI")[0]?.body ?? null;
    const nextUrl = tagUri ? isSafeHttpUrl(decodeXmlText(tagUri), { allowRelative: false }) : null;
    return { kind: "vmap", nextUrl, inlineXml: null };
  }

  const impressions = uniqueUrls(extractTagEntries(xml, "Impression").map((e) => decodeXmlText(e.body)));
  const clicks = uniqueUrls(extractTagEntries(xml, "ClickTracking").map((e) => decodeXmlText(e.body)));
  const errors = uniqueUrls(extractTagEntries(xml, "Error").map((e) => decodeXmlText(e.body)));
  const tracking = extractTrackingEvents(xml, errors);

  const wrapperTag = extractTagEntries(xml, "Wrapper")[0];
  if (wrapperTag) {
    const rawUri = extractTagEntries(wrapperTag.body, "VASTAdTagURI")[0]?.body ?? "";
    const wrapperUri = isSafeHttpUrl(decodeXmlText(rawUri), { allowRelative: false });
    if (!wrapperUri) return null;
    return {
      kind: "wrapper",
      wrapperUri,
      impressionUrls: impressions,
      clickTrackingUrls: clicks,
      errorUrls: errors,
      tracking,
    };
  }

  const mediaUrl = pickBestMediaFile(xml);
  if (!mediaUrl) return null;

  const durationRaw = extractTagEntries(xml, "Duration")[0]?.body ?? null;
  const durationSec = parseVastClockSeconds(durationRaw ? decodeXmlText(durationRaw) : null);

  const linearAttrs = extractOpeningTagAttrs(xml, "Linear")[0] ?? "";
  const skipRaw = extractAttribute(linearAttrs, "skipoffset");
  const { skipOffsetSec, skipOffsetPercent } = parseSkipOffsetValue(skipRaw, durationSec);

  const rawClickThrough = extractTagEntries(xml, "ClickThrough")[0]?.body ?? null;
  const clickThroughUrl = rawClickThrough ? isSafeHttpUrl(decodeXmlText(rawClickThrough), { allowRelative: false }) : null;

  return {
    kind: "inline",
    creative: {
      mediaUrl,
      clickThroughUrl,
      impressionUrls: impressions,
      clickTrackingUrls: clicks,
      skipOffsetSec,
      skipOffsetPercent,
      durationSec,
      tracking,
    },
  };
}

async function resolveFromXml(
  xml: string,
  depth: number,
  visited: Set<string>,
  fetchImpl?: typeof fetch,
): Promise<VastCreative | null> {
  const parsed = parseVastXmlDocument(xml);
  if (!parsed) return null;

  if (parsed.kind === "vmap") {
    if (parsed.inlineXml) {
      return resolveFromXml(parsed.inlineXml, depth + 1, visited, fetchImpl);
    }
    if (parsed.nextUrl) {
      return resolveVastCreative(parsed.nextUrl, { depth: depth + 1, visited, fetchImpl });
    }
    return null;
  }

  if (parsed.kind === "wrapper") {
    const child = await resolveVastCreative(parsed.wrapperUri, {
      depth: depth + 1,
      visited,
      fetchImpl,
    });
    if (!child) return null;
    return {
      ...child,
      impressionUrls: uniqueUrls([...parsed.impressionUrls, ...child.impressionUrls]),
      clickTrackingUrls: uniqueUrls([...parsed.clickTrackingUrls, ...child.clickTrackingUrls]),
      tracking: mergeTracking(parsed.tracking, child.tracking ?? EMPTY_TRACKING()),
    };
  }

  return parsed.creative;
}

/** Tai va giai ma VAST XML / VMAP qua proxy cung goc de tranh CORS va SSRF. */
export async function resolveVastCreative(
  vastUrl: string,
  options: { depth?: number; visited?: Set<string>; fetchImpl?: typeof fetch } = {},
): Promise<VastCreative | null> {
  const depth = options.depth ?? 0;
  if (depth > 3) return null;

  const safeUrl = isSafeHttpUrl(vastUrl, { allowRelative: false });
  if (!safeUrl) return null;

  const visited = options.visited ?? new Set<string>();
  if (visited.has(safeUrl)) return null;
  visited.add(safeUrl);

  const fetcher = options.fetchImpl ?? fetch;
  const endpoint = options.fetchImpl
    ? safeUrl
    : `/api/layout/vast-proxy?url=${encodeURIComponent(safeUrl)}`;

  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetcher(endpoint, {
      headers: { Accept: "application/xml, text/xml, */*" },
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const xml = await res.text();
    return await resolveFromXml(xml, depth, visited, options.fetchImpl);
  } catch {
    return null;
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** Ban cac beacon tracking URL (impression / quartile / click / error). */
export function fireVastUrls(urls: string[] | undefined) {
  if (!urls || urls.length === 0) return;
  for (const url of uniqueUrls(urls)) {
    try {
      void fetch(url, { mode: "no-cors", keepalive: true }).catch(() => undefined);
    } catch {
      // Bo qua loi mang cho tracking pixel.
    }
  }
}
