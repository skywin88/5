import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { posix as posixPath } from "node:path";

import {
  normalizeAdStripProfile,
  type AdStripConfig,
  type AdStripProfile,
} from "./ad-strip-config";

export interface MediaSegment {
  inf: string;
  duration: number;
  tags: string[];
  uri: string;
  discontinuityBefore: boolean;
}

export interface CleanManifestResult {
  manifest: string;
  mode: "master" | "media" | "passthrough";
  strippedCount: number;
  totalSegments: number;
  restoredConvertSampleUrl?: string;
  fallbackReason?: string;
}

const PRIVATE_HOST_SUFFIXES = [".local", ".internal", ".localhost", ".lan", ".home", ".arpa"];

function isPrivateOrLoopbackIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

export function isPrivateOrLoopbackIp(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  const family = isIP(bare);
  if (family === 4) return isPrivateOrLoopbackIpv4(bare);
  if (family === 6) {
    if (bare === "::1" || bare === "::") return true;
    if (bare.startsWith("fe80:") || bare.startsWith("fc") || bare.startsWith("fd")) return true;
    const mapped = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
    if (mapped) return isPrivateOrLoopbackIpv4(mapped[1]);
    const mappedHex = bare.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
    if (mappedHex) {
      const hi = Number.parseInt(mappedHex[1], 16);
      const lo = Number.parseInt(mappedHex[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrLoopbackIpv4(ipv4);
    }
  }
  return false;
}

/** Chot chan SSRF cho endpoint proxy: chi cho phep HTTP/HTTPS toi host cong khai. */
export function isSafePublicStreamUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const host = parsed.hostname.trim().toLowerCase().replace(/\.+$/, "");
    if (!host || host === "localhost") return null;
    if (PRIVATE_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) return null;
    if (isPrivateOrLoopbackIp(host)) return null;
    return parsed;
  } catch {
    return null;
  }
}

const DNS_CACHE_TTL_MS = 60_000;
const MAX_DNS_CACHE = 512;

interface DnsCacheEntry {
  safe: boolean;
  expiresAt: number;
}

const dnsSafetyCache = new Map<string, DnsCacheEntry>();

function setBoundedDnsCache(host: string, entry: DnsCacheEntry): void {
  if (dnsSafetyCache.has(host)) dnsSafetyCache.delete(host);
  while (dnsSafetyCache.size >= MAX_DNS_CACHE) {
    const oldestKey = dnsSafetyCache.keys().next().value;
    if (oldestKey === undefined) break;
    dnsSafetyCache.delete(oldestKey);
  }
  dnsSafetyCache.set(host, entry);
}

/** Chot chan SSRF kem phan giai DNS de chan ten mien tro ve IP noi bo/loopback. */
export async function resolveSafePublicUrl(rawUrl: string): Promise<URL | null> {
  const parsed = isSafePublicStreamUrl(rawUrl);
  if (!parsed) return null;

  const bareHost = parsed.hostname.replace(/^\[|\]$/g, "").split("%")[0].toLowerCase();
  if (isIP(bareHost) !== 0) {
    return parsed;
  }

  const now = Date.now();
  const cached = dnsSafetyCache.get(bareHost);
  if (cached && cached.expiresAt > now) {
    dnsSafetyCache.delete(bareHost);
    dnsSafetyCache.set(bareHost, cached);
    return cached.safe ? parsed : null;
  }

  try {
    const records = await lookup(bareHost, { all: true });
    if (records.length === 0) return null;
    for (const record of records) {
      if (isPrivateOrLoopbackIp(record.address)) {
        setBoundedDnsCache(bareHost, { safe: false, expiresAt: now + DNS_CACHE_TTL_MS });
        return null;
      }
    }
    setBoundedDnsCache(bareHost, { safe: true, expiresAt: now + DNS_CACHE_TTL_MS });
    return parsed;
  } catch {
    return null;
  }
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function resolveUri(baseUrl: string, rawUri: string): string {
  try {
    return new URL(rawUri, baseUrl).toString();
  } catch {
    return rawUri;
  }
}

function compileMatchers(config: AdStripConfig): {
  strongKeywordRegex: RegExp | null;
  urlRegexes: RegExp[];
} {
  let strongKeywordRegex: RegExp | null = null;
  if (config.adKeywords.length > 0) {
    const pattern = config.adKeywords.map(escapeRegex).join("|");
    try {
      strongKeywordRegex = new RegExp(`(?<![a-z0-9])(?:${pattern})(?![a-z0-9])`, "i");
    } catch {
      strongKeywordRegex = null;
    }
  }

  const urlRegexes: RegExp[] = [];
  for (const rawRegex of config.adUrlRegexes) {
    try {
      urlRegexes.push(new RegExp(rawRegex, "i"));
    } catch (err) {
      console.warn(
        `[stream-clean] Bo qua regex loi "${rawRegex}": ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  return { strongKeywordRegex, urlRegexes };
}

function isBlockedDomain(uri: string, blockedDomains: string[]): boolean {
  if (blockedDomains.length === 0) return false;
  try {
    const host = new URL(uri).hostname.trim().toLowerCase().replace(/\.+$/, "");
    return blockedDomains.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

export function isStrongAdUri(
  uri: string,
  config: AdStripConfig,
  matchers = compileMatchers(config),
): boolean {
  if (!uri) return false;
  if (isBlockedDomain(uri, config.blockedDomains)) return true;
  if (matchers.strongKeywordRegex && matchers.strongKeywordRegex.test(uri)) return true;

  let pathname = "";
  try {
    pathname = new URL(uri).pathname || "";
  } catch {
    pathname = uri;
  }
  return matchers.urlRegexes.some((re) => re.test(uri) || re.test(pathname));
}

function segmentDir(uri: string): string {
  try {
    const p = posixPath.dirname(new URL(uri).pathname || "");
    const res = p.replace(/\/convert(?:v\d+)?(?=\/|$)/gi, "");
    return p.startsWith("/") ? res || "/" : res;
  } catch {
    return "";
  }
}

function segmentHostRoot(uri: string): string {
  try {
    const host = new URL(uri).hostname.trim().toLowerCase().replace(/\.+$/, "");
    if (!host) return "";
    const parts = host.split(".");
    return parts.length >= 2 ? parts.slice(-2).join(".") : host;
  } catch {
    return "";
  }
}

/**
 * Trich xuat (prefix, seqNum) cua ten segment de bao ve mach phim qua CDN mirror.
 * Loai tru chuoi bam ngau nhien kieu 3p0pAun0.ts tranh khop nham vao segment_0001.ts.
 */
function segmentSeqInfo(uri: string): [string, number] | null {
  try {
    const pathname = new URL(uri, "http://local").pathname || "";
    const fname = pathname.split("/").pop() ?? "";
    const extStripped = fname.replace(/\.(?:ts|m4s|mp4|aac|jpg|png|webp|jpeg|gif|bmp)$/i, "");
    const base = extStripped.replace(/[_-]?(?:[0-9]{3,4}p|v\d+|a\d+)$/i, "");
    if (!base) return null;

    if (/^\d+$/.test(base)) {
      return ["", Number(base)];
    }
    const sepMatch = base.match(/^([a-z0-9_-]*?[_-])(\d+)$/i);
    if (sepMatch) {
      return [sepMatch[1].toLowerCase(), Number(sepMatch[2])];
    }
    const kwMatch = base.match(
      /^(seg(?:ment)?|frag|chunk|part|clip|media|video|hls|ts|index|out|file)(\d+)$/i,
    );
    if (kwMatch) {
      return [kwMatch[1].toLowerCase(), Number(kwMatch[2])];
    }
    const digits3Match = base.match(/^([a-zA-Z]+)(\d{3,})$/);
    if (digits3Match) {
      return [digits3Match[1].toLowerCase(), Number(digits3Match[2])];
    }
    const shortAlphaMatch = base.match(/^([a-zA-Z]{1,3})(\d+)$/);
    if (shortAlphaMatch) {
      return [shortAlphaMatch[1].toLowerCase(), Number(shortAlphaMatch[2])];
    }
    return null;
  } catch {
    return null;
  }
}

function isSeqContinuous(uriA: string, uriB: string): boolean {
  const a = segmentSeqInfo(uriA);
  const b = segmentSeqInfo(uriB);
  if (!a || !b) return false;
  return a[0] === b[0] && b[1] === a[1] + 1;
}

export function isMasterPlaylist(content: string): boolean {
  return (
    (content.includes("#EXT-X-STREAM-INF") || content.includes("#EXT-X-MEDIA")) &&
    !content.includes("#EXTINF:")
  );
}

function rewriteTagUriAttr(
  tagLine: string,
  baseUrl: string,
  rewriter?: (absUrl: string) => string,
): string {
  return tagLine.replace(/URI=(["'])([^"']+)\1/i, (_match, _quote, rawUri: string) => {
    const absUrl = resolveUri(baseUrl, rawUri);
    const rewritten = rewriter ? rewriter(absUrl) : absUrl;
    return `URI="${rewritten}"`;
  });
}

/** Chuan hoa moi duong dan tuong doi trong manifest thanh URL tuyet doi (hoac proxy neu co). */
export function resolveManifestRelativeUrls(
  manifest: string,
  baseUrl: string,
  segmentProxyBuilder?: (absUrl: string) => string,
  proxyBuilder?: (absUrl: string) => string,
  keyProxyBuilder?: (absUrl: string) => string,
): string {
  const keyRewriter = keyProxyBuilder ?? segmentProxyBuilder;
  const out: string[] = [];
  for (const rawLine of manifest.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#")) {
      if (line.startsWith("#EXT-X-MAP") || line.startsWith("#EXT-X-KEY")) {
        out.push(rewriteTagUriAttr(line, baseUrl, keyRewriter));
      } else if (line.startsWith("#EXT-X-MEDIA") || line.startsWith("#EXT-X-I-FRAME-STREAM-INF")) {
        out.push(rewriteTagUriAttr(line, baseUrl, proxyBuilder ?? segmentProxyBuilder));
      } else {
        out.push(line);
      }
      continue;
    }
    const absUrl = resolveUri(baseUrl, line);
    if (proxyBuilder && /\.m3u8(?:$|[?#])/i.test(absUrl)) {
      out.push(proxyBuilder(absUrl));
    } else {
      out.push(segmentProxyBuilder ? segmentProxyBuilder(absUrl) : absUrl);
    }
  }
  return out.length > 0 ? out.join("\n") : manifest;
}

function isDisclosureComment(line: string, disclosures: string[]): boolean {
  if (!line.startsWith("#") || line.startsWith("#EXT")) return false;
  const lower = line.toLowerCase();
  return disclosures.some((token) => token && lower.includes(token));
}

/** Xu ly de quy Master Playlist: proxy toan bo sub-playlist va media track qua /api/stream/clean-m3u8. */
export function rewriteMasterPlaylist(
  content: string,
  sourceUrl: string,
  proxyBuilder: (absUrl: string) => string,
  config: AdStripConfig,
  segmentProxyBuilder?: (absUrl: string) => string,
  keyProxyBuilder?: (absUrl: string) => string,
): string {
  const keyRewriter = keyProxyBuilder ?? segmentProxyBuilder;
  const lines = content.split(/\r?\n/);
  const out: string[] = [];
  let expectStreamUri = false;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (isDisclosureComment(line, config.providerDisclosures)) {
      continue;
    }

    if (line.startsWith("#")) {
      if (line.startsWith("#EXT-X-MEDIA") || line.startsWith("#EXT-X-I-FRAME-STREAM-INF")) {
        out.push(rewriteTagUriAttr(line, sourceUrl, proxyBuilder));
      } else if (line.startsWith("#EXT-X-MAP") || line.startsWith("#EXT-X-KEY")) {
        out.push(rewriteTagUriAttr(line, sourceUrl, keyRewriter));
      } else {
        out.push(line);
      }
      expectStreamUri = line.startsWith("#EXT-X-STREAM-INF");
      continue;
    }

    const absUrl = resolveUri(sourceUrl, line);
    if (expectStreamUri || /\.m3u8(?:$|[?#])/i.test(absUrl)) {
      out.push(proxyBuilder(absUrl));
    } else {
      out.push(segmentProxyBuilder ? segmentProxyBuilder(absUrl) : absUrl);
    }
    expectStreamUri = false;
  }

  return out.length > 0
    ? out.join("\n")
    : resolveManifestRelativeUrls(content, sourceUrl, segmentProxyBuilder, proxyBuilder);
}

export function parseMediaPlaylist(
  content: string,
  sourceUrl: string,
): { headerLines: string[]; segments: MediaSegment[]; footerLines: string[] } {
  const absLines: string[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const stripped = rawLine.trim();
    if (!stripped) continue;
    absLines.push(stripped.startsWith("#") ? stripped : resolveUri(sourceUrl, stripped));
  }

  const headerLines: string[] = [];
  const segments: MediaSegment[] = [];
  const footerLines: string[] = [];
  let currentTags: string[] = [];
  let pendingDiscontinuity = false;
  let inBody = false;

  let i = 0;
  while (i < absLines.length) {
    const line = absLines[i];
    if (line === "#EXT-X-DISCONTINUITY") {
      pendingDiscontinuity = true;
      inBody = true;
      i += 1;
      continue;
    }
    if (line === "#EXT-X-ENDLIST") {
      footerLines.push(line);
      i += 1;
      continue;
    }
    if (line.startsWith("#EXTINF:")) {
      inBody = true;
      const match = line.match(/#EXTINF:\s*([0-9.]+)/);
      const parsedDuration = match ? Number.parseFloat(match[1]) : 0;
      const duration = Number.isFinite(parsedDuration) ? parsedDuration : 0;
      const segTags = [...currentTags];
      currentTags = [];
      let j = i + 1;
      while (
        j < absLines.length &&
        absLines[j].startsWith("#") &&
        absLines[j] !== "#EXT-X-DISCONTINUITY" &&
        !absLines[j].startsWith("#EXTINF:")
      ) {
        segTags.push(absLines[j]);
        j += 1;
      }
      if (j < absLines.length && !absLines[j].startsWith("#")) {
        segments.push({
          inf: line,
          duration,
          tags: segTags,
          uri: absLines[j],
          discontinuityBefore: pendingDiscontinuity,
        });
        pendingDiscontinuity = false;
        i = j + 1;
      } else {
        currentTags = segTags;
        i = j;
      }
      continue;
    }

    if (!inBody && !line.startsWith("#EXT-X-KEY") && !line.startsWith("#EXT-X-MAP")) {
      headerLines.push(line);
    } else {
      currentTags.push(line);
    }
    i += 1;
  }

  return { headerLines, segments, footerLines };
}

export function detectAdSegmentIndexes(
  segments: MediaSegment[],
  config: AdStripConfig,
  profile: AdStripProfile = "auto",
): Set<number> {
  if (segments.length === 0) return new Set();

  const cleanProfile = normalizeAdStripProfile(profile);
  const isAggressive = cleanProfile === "aggressive" || cleanProfile === "kkphim_strict";
  const matchers = compileMatchers(config);
  const strong = new Set<number>();
  let inCueAd = false;

  segments.forEach((seg, idx) => {
    const startsCue = seg.tags.some(
      (t) =>
        /^#EXT-X-(?:CUE-OUT(?:-CONT)?|OATCLS-SCTE35|SCTE35-OUT)\b/i.test(t) ||
        (/^#EXT-X-DATERANGE:/i.test(t) && /(?:SCTE35|CLASS=["'][^"']*ad|AD-?BREAK)/i.test(t)),
    );
    const endsCue = seg.tags.some((t) => /^#EXT-X-(?:CUE-IN|SCTE35-IN)\b/i.test(t));

    if (endsCue) inCueAd = false;
    if (startsCue) inCueAd = true;
    if (inCueAd || isStrongAdUri(seg.uri, config, matchers)) {
      strong.add(idx);
    }
  });

  // Gom nhom theo ranh gioi DISCONTINUITY, doi thu muc, hoac doi domain goc (khi strict/aggressive).
  const groups: number[][] = [];
  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx];
    const prev = idx > 0 ? segments[idx - 1] : null;
    const hostA = prev ? segmentHostRoot(prev.uri) : "";
    const hostB = segmentHostRoot(seg.uri);
    const shouldSplit =
      idx === 0 ||
      seg.discontinuityBefore ||
      (prev !== null && segmentDir(seg.uri) !== segmentDir(prev.uri)) ||
      (isAggressive && hostA !== "" && hostB !== "" && hostA !== hostB);

    if (shouldSplit) groups.push([]);
    groups[groups.length - 1].push(idx);
  }

  const totalDuration =
    segments.reduce((acc, s) => acc + Math.max(0, s.duration), 0) || 1.0;

  const dirDurations = new Map<string, number>();
  const hostDurations = new Map<string, number>();

  segments.forEach((seg, idx) => {
    if (strong.has(idx)) return;
    const d = segmentDir(seg.uri);
    dirDurations.set(d, (dirDurations.get(d) ?? 0) + Math.max(0, seg.duration));
    const hr = segmentHostRoot(seg.uri);
    if (hr) hostDurations.set(hr, (hostDurations.get(hr) ?? 0) + Math.max(0, seg.duration));
  });

  let heuristic = new Set<number>();
  const dominantThreshold = cleanProfile === "aggressive" ? 0.5 : config.dominantRatio;

  if (groups.length > 1 && dirDurations.size > 0) {
    let mainDir = "";
    let mainDur = -1;
    for (const [d, dur] of dirDurations.entries()) {
      if (dur > mainDur) {
        mainDir = d;
        mainDur = dur;
      }
    }
    let mainHost = "";
    let mainHostDur = -1;
    for (const [h, dur] of hostDurations.entries()) {
      if (dur > mainHostDur) {
        mainHost = h;
        mainHostDur = dur;
      }
    }

    const mainDirUsesAesKey = segments.some(
      (s) =>
        segmentDir(s.uri) === mainDir &&
        s.tags.some((t) => /^#EXT-X-KEY:/i.test(t) && /METHOD=AES/i.test(t)),
    );

    if (mainDur / totalDuration >= dominantThreshold) {
      for (const g of groups) {
        if (g.length === 0) continue;
        // Bao ve phan doan /convertv8/ /convert/ chua phim that cua KKPhim (moc 2:57).
        if (g.some((i) => /convert(?:v\d+)?/i.test(segments[i].uri))) continue;

        const gDur = g.reduce((acc, i) => acc + Math.max(0, segments[i].duration), 0);
        const sharesMainDir = g.some((i) => segmentDir(segments[i].uri) === mainDir);
        const foreignHost =
          mainHost !== "" &&
          g.every((i) => (segmentHostRoot(segments[i].uri) || mainHost) !== mainHost);
        const hasSpliceKeyNone =
          !mainDirUsesAesKey &&
          segments[g[0]].discontinuityBefore &&
          g.some((i) => segments[i].tags.some((t) => /^#EXT-X-KEY:\s*METHOD=NONE/i.test(t)));
        const isSuspiciousLocation =
          !sharesMainDir || (foreignHost && g.some((i) => segments[i].discontinuityBefore));

        if (
          isSuspiciousLocation &&
          (hasSpliceKeyNone ||
            (g.length <= config.maxAdGroupSegments &&
              gDur <= config.maxAdGroupSeconds &&
              gDur / totalDuration < 0.45))
        ) {
          const firstIdx = g[0];
          const lastIdx = g[g.length - 1];
          let isContinuousMovie = false;
          if (
            firstIdx > 0 &&
            isSeqContinuous(segments[firstIdx - 1].uri, segments[firstIdx].uri)
          ) {
            isContinuousMovie = true;
          }
          if (
            !isContinuousMovie &&
            lastIdx + 1 < segments.length &&
            isSeqContinuous(segments[lastIdx].uri, segments[lastIdx + 1].uri)
          ) {
            isContinuousMovie = true;
          }
          if (!isContinuousMovie) {
            g.forEach((i) => heuristic.add(i));
          }
        }
      }

      let removed = 0;
      for (const i of heuristic) {
        if (!strong.has(i)) removed += Math.max(0, segments[i].duration);
      }
      if (removed / totalDuration > config.maxRemovedRatio) {
        heuristic = new Set();
      }
    }
  }

  return new Set([...strong, ...heuristic]);
}

function isConvertUri(uri: string): boolean {
  return /(?:^|\/)convert(?:v\d+)?\//i.test(uri);
}

function restoreConvertUri(uri: string): string {
  return uri
    .replace(/\/convert(?:v\d+)?\//gi, "/")
    .replace(/^convert(?:v\d+)?\//i, "");
}

function shouldStripConvert(
  sourceM3u8Url: string,
  segments: MediaSegment[],
  config: AdStripConfig,
  profile: AdStripProfile,
): boolean {
  if (profile === "none") return false;
  if (profile === "kkphim" || profile === "kkphim_strict" || profile === "aggressive") {
    return true;
  }

  try {
    const host = new URL(sourceM3u8Url).hostname.trim().toLowerCase();
    if (config.convertHostMarkers.some((marker) => host.includes(marker))) return true;
    const srcPath = (new URL(sourceM3u8Url).pathname || "").toLowerCase();
    if (/\/convert(?:v\d+)?\//.test(srcPath)) return false;
  } catch {
    return false;
  }

  if (segments.length === 0) return false;
  if (segments.some((s) => /(?:^|\/)convertv\d+\//i.test(s.uri))) return true;

  const convertCount = segments.filter((s) => isConvertUri(s.uri)).length;
  if (convertCount === 0) return false;

  const hasDiscontinuity = segments.some((s) => s.discontinuityBefore);
  return hasDiscontinuity || segments.length - convertCount > convertCount;
}

function keyTagOf(tags: string[]): string | null {
  let last: string | null = null;
  for (const tag of tags) {
    if (tag.startsWith("#EXT-X-KEY")) last = tag;
  }
  return last;
}

/** Lam sach Media Playlist: cat khoi quang cao va giu nguyen trang thai KEY/MAP + discontinuity. */
export function cleanMediaM3u8(
  content: string,
  sourceM3u8Url: string,
  config: AdStripConfig,
  profileOverride?: AdStripProfile,
  allowConvertStrip = true,
  segmentProxyBuilder?: (absUrl: string) => string,
  maxDurationSeconds?: number,
  keyProxyBuilder?: (absUrl: string) => string,
): {
  manifest: string;
  strippedCount: number;
  totalSegments: number;
  restoredConvertSampleUrl?: string;
} {
  const keyRewriter = keyProxyBuilder ?? segmentProxyBuilder;
  const { headerLines, segments, footerLines } = parseMediaPlaylist(content, sourceM3u8Url);
  if (segments.length === 0) {
    const fallback =
      headerLines.length > 0 || footerLines.length > 0
        ? [...headerLines, ...footerLines]
            .map((h) =>
              h.startsWith("#EXT-X-MAP") || h.startsWith("#EXT-X-KEY")
                ? rewriteTagUriAttr(h, sourceM3u8Url, keyRewriter)
                : h,
            )
            .join("\n")
        : content;
    return { manifest: fallback, strippedCount: 0, totalSegments: 0 };
  }

  const effectiveProfile = normalizeAdStripProfile(profileOverride ?? config.profile);
  const filteringActive = config.enabled && effectiveProfile !== "none";

  let adIndexes = filteringActive
    ? detectAdSegmentIndexes(segments, config, effectiveProfile)
    : new Set<number>();
  if (adIndexes.size >= segments.length) {
    adIndexes = new Set();
  }
  const stripConvert =
    filteringActive && allowConvertStrip
      ? shouldStripConvert(sourceM3u8Url, segments, config, effectiveProfile)
      : false;

  const output = headerLines
    .filter((h) => !isDisclosureComment(h, config.providerDisclosures))
    .map((h) =>
      h.startsWith("#EXT-X-MAP") || h.startsWith("#EXT-X-KEY")
        ? rewriteTagUriAttr(h, sourceM3u8Url, keyRewriter)
        : h,
    );

  let emittedKey: string | null = null;
  let activeSourceKey: string | null = null;
  let activeSourceMap: string | null = null;
  let emittedMap: string | null = null;
  let pendingDiscontinuity = false;
  let emittedCount = 0;
  let prevWasConvert = false;
  let lastKeptSeg: MediaSegment | null = null;
  let skippedAdSinceLastKept = false;
  let restoredConvertSampleUrl: string | undefined;
  let emittedDuration = 0;
  let clippedByDuration = false;

  for (let idx = 0; idx < segments.length; idx++) {
    const seg = segments[idx];
    const segKey = keyTagOf(seg.tags);
    if (segKey !== null) activeSourceKey = segKey;

    for (const t of seg.tags) {
      if (t.startsWith("#EXT-X-MAP")) activeSourceMap = t;
    }

    if (adIndexes.has(idx)) {
      pendingDiscontinuity = true;
      prevWasConvert = false;
      skippedAdSinceLastKept = true;
      continue;
    }

    const segDur = Math.max(0, seg.duration);
    if (
      typeof maxDurationSeconds === "number" &&
      maxDurationSeconds > 0 &&
      emittedCount > 0 &&
      emittedDuration + segDur > maxDurationSeconds
    ) {
      clippedByDuration = true;
      break;
    }

    const isConvert = stripConvert && isConvertUri(seg.uri);
    const segUri = isConvert ? restoreConvertUri(seg.uri) : seg.uri;
    const resolvedSegUri = resolveUri(sourceM3u8Url, segUri);
    if (isConvert && !restoredConvertSampleUrl) {
      restoredConvertSampleUrl = resolvedSegUri;
    }
    let segDisc = isConvert ? false : prevWasConvert ? false : seg.discontinuityBefore;

    if (skippedAdSinceLastKept && lastKeptSeg !== null) {
      const prevClean = stripConvert ? restoreConvertUri(lastKeptSeg.uri) : lastKeptSeg.uri;
      const currClean = stripConvert ? restoreConvertUri(seg.uri) : seg.uri;
      if (segmentDir(prevClean) === segmentDir(currClean)) {
        pendingDiscontinuity = false;
        segDisc = false;
      }
    }

    if ((segDisc || pendingDiscontinuity) && emittedCount > 0) {
      if (output[output.length - 1] !== "#EXT-X-DISCONTINUITY") {
        output.push("#EXT-X-DISCONTINUITY");
      }
    }
    pendingDiscontinuity = false;
    prevWasConvert = isConvert;
    lastKeptSeg = seg;
    skippedAdSinceLastKept = false;

    const otherTags = seg.tags.filter(
      (t) =>
        !t.startsWith("#EXT-X-KEY") &&
        !t.startsWith("#EXT-X-MAP") &&
        !isDisclosureComment(t, config.providerDisclosures),
    );

    if (activeSourceMap !== null) {
      const rewrittenMap = rewriteTagUriAttr(activeSourceMap, sourceM3u8Url, keyRewriter);
      if (rewrittenMap !== emittedMap) {
        output.push(rewrittenMap);
        emittedMap = rewrittenMap;
      }
    }

    if (activeSourceKey !== null) {
      const rewrittenKey = rewriteTagUriAttr(activeSourceKey, sourceM3u8Url, keyRewriter);
      const normalized = rewrittenKey.toLowerCase().includes("method=none") ? null : rewrittenKey;
      if (normalized !== emittedKey) {
        output.push(rewrittenKey);
        emittedKey = normalized;
      }
    }

    output.push(...otherTags);
    output.push(seg.inf);
    output.push(segmentProxyBuilder ? segmentProxyBuilder(resolvedSegUri) : resolvedSegUri);
    emittedCount += 1;
    emittedDuration += segDur;
  }

  output.push(...footerLines);
  if (clippedByDuration && !footerLines.includes("#EXT-X-ENDLIST")) {
    output.push("#EXT-X-ENDLIST");
  }
  return {
    manifest: output.join("\n"),
    strippedCount: adIndexes.size,
    totalSegments: segments.length,
    restoredConvertSampleUrl,
  };
}

/**
 * Diem vao duy nhat xu ly ca Master Playlist (de quy) lan Media Playlist,
 * co chot fallback an toan neu loi parse hoac bo loc cat qua nguong cho phep.
 */
export function cleanM3u8Manifest(
  rawManifest: string,
  sourceUrl: string,
  options: {
    config: AdStripConfig;
    profile?: AdStripProfile;
    allowConvertStrip?: boolean;
    proxyBuilder: (absUrl: string) => string;
    segmentProxyBuilder?: (absUrl: string) => string;
    keyProxyBuilder?: (absUrl: string) => string;
    maxDurationSeconds?: number;
  },
): CleanManifestResult {
  if (!rawManifest || !rawManifest.includes("#EXTM3U")) {
    return {
      manifest: rawManifest,
      mode: "passthrough",
      strippedCount: 0,
      totalSegments: 0,
      fallbackReason: "missing_extm3u_header",
    };
  }

  try {
    if (isMasterPlaylist(rawManifest)) {
      const master = rewriteMasterPlaylist(
        rawManifest,
        sourceUrl,
        options.proxyBuilder,
        options.config,
        options.segmentProxyBuilder,
        options.keyProxyBuilder,
      );
      return {
        manifest: master,
        mode: "master",
        strippedCount: 0,
        totalSegments: 0,
      };
    }

    if (rawManifest.includes("#EXTINF:")) {
      const cleaned = cleanMediaM3u8(
        rawManifest,
        sourceUrl,
        options.config,
        options.profile,
        options.allowConvertStrip ?? true,
        options.segmentProxyBuilder,
        options.maxDurationSeconds,
        options.keyProxyBuilder,
      );
      const keptCount = cleaned.totalSegments - cleaned.strippedCount;
      const minKept = Math.max(2, Math.floor(cleaned.totalSegments * 0.25));

      if (
        !cleaned.manifest.includes("#EXTM3U") ||
        (cleaned.totalSegments > 0 && keptCount <= 0) ||
        (cleaned.totalSegments >= 6 && keptCount < minKept)
      ) {
        const fallbackManifest =
          typeof options.maxDurationSeconds === "number" && options.maxDurationSeconds > 0
            ? cleanMediaM3u8(
                rawManifest,
                sourceUrl,
                options.config,
                "none",
                false,
                options.segmentProxyBuilder,
                options.maxDurationSeconds,
                options.keyProxyBuilder,
              ).manifest
            : resolveManifestRelativeUrls(
                rawManifest,
                sourceUrl,
                options.segmentProxyBuilder,
                options.proxyBuilder,
                options.keyProxyBuilder,
              );
        return {
          manifest: fallbackManifest,
          mode: "passthrough",
          strippedCount: 0,
          totalSegments: cleaned.totalSegments,
          fallbackReason: "over_filtered_safety_fallback",
        };
      }

      return {
        manifest: cleaned.manifest,
        mode: "media",
        strippedCount: cleaned.strippedCount,
        totalSegments: cleaned.totalSegments,
        restoredConvertSampleUrl: cleaned.restoredConvertSampleUrl,
      };
    }

    return {
      manifest: resolveManifestRelativeUrls(
        rawManifest,
        sourceUrl,
        options.segmentProxyBuilder,
        options.proxyBuilder,
        options.keyProxyBuilder,
      ),
      mode: "passthrough",
      strippedCount: 0,
      totalSegments: 0,
    };
  } catch (err) {
    return {
      manifest: resolveManifestRelativeUrls(
        rawManifest,
        sourceUrl,
        options.segmentProxyBuilder,
        options.proxyBuilder,
        options.keyProxyBuilder,
      ),
      mode: "passthrough",
      strippedCount: 0,
      totalSegments: 0,
      fallbackReason: err instanceof Error ? err.message : String(err),
    };
  }
}
