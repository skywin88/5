import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns/promises";
import { createReadStream } from "node:fs";
import { access, mkdir, readdir, rm, stat } from "node:fs/promises";
import { isIP } from "node:net";
import { dirname, join } from "node:path";

import {
  DEFAULT_R2_BUCKET,
  assertSafeR2Key,
  downloadR2ObjectToFile,
  uploadFileToR2,
} from "./sigv4.mjs";

const ALLOWED_VIDEO_FORMATS = new Set([
  "mov",
  "mp4",
  "m4a",
  "3gp",
  "3g2",
  "mj2",
  "matroska",
  "webm",
  "avi",
  "mpegts",
  "flv",
]);
const ALLOWED_HEIGHTS = new Set([360, 480, 720, 1080]);
const SAFE_PROTOCOL_WHITELIST = "file,pipe";
const REMOTE_PROTOCOL_WHITELIST = "http,https,tcp,tls";
const DEFAULT_FFMPEG_TIMEOUT_MS = 90_000;
const DEFAULT_PREVIEW_MAX_BYTES = 600 * 1024;
const PREVIEW_CACHE_CONTROL = "public, max-age=31536000, immutable";
const REEL_SEGMENT_RATIOS = [0.08, 0.36, 0.62, 0.84];
const REEL_SEGMENT_DURATION_SEC = 1.2;

function isPrivateOrBlockedIp(ipRaw) {
  const ip = String(ipRaw || "")
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!ip) return true;
  if (ip === "::" || ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) {
    return true;
  }
  const v4Mapped = ip.startsWith("::ffff:") ? ip.slice(7) : ip;
  const parts = v4Mapped.split(".");
  if (parts.length !== 4 || !parts.every((p) => /^\d+$/.test(p) && Number(p) <= 255)) {
    return ip.includes(":");
  }
  const [a, b] = parts.map(Number);
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

function isHttpUrl(raw) {
  if (typeof raw !== "string") return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function needsAllHlsExtensions(inputPath, useRemote) {
  return useRemote || (typeof inputPath === "string" && /\.m3u8($|\?)/i.test(inputPath.trim()));
}

const extraHlsArgsCache = new Map();

// Tu dong phat hien tuy chon mo rong HLS (FFmpeg 7.1+/8/9) ma khong lam loi ban FFmpeg cu hon.
async function getExtraHlsArgs(bin) {
  const key = bin || "ffmpeg";
  if (!extraHlsArgsCache.has(key)) {
    const promise = runProcess(key, ["-h", "demuxer=hls"], { timeoutMs: 5000 })
      .then(({ stdout }) => {
        const extra = [];
        if (stdout.includes("allowed_segment_extensions")) {
          extra.push("-allowed_segment_extensions", "ALL");
        }
        if (stdout.includes("extension_picky")) {
          extra.push("-extension_picky", "0");
        }
        return extra;
      })
      .catch(() => []);
    extraHlsArgsCache.set(key, promise);
  }
  return extraHlsArgsCache.get(key);
}

export async function assertSafePublicHttpUrl(rawUrl, { allowLoopbackForTest = false } = {}) {
  if (!isHttpUrl(rawUrl)) {
    throw new Error("sourceUrl khong hop le (chi chap nhan http/https).");
  }
  const parsed = new URL(rawUrl.trim());
  const host = parsed.hostname.toLowerCase();
  if (!host) {
    throw new Error("sourceUrl thieu ten mien.");
  }
  if (allowLoopbackForTest && (host === "127.0.0.1" || host === "localhost" || host === "::1")) {
    return parsed.toString();
  }
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new Error("Khong duoc phep truy cap dia chi noi bo (localhost/internal).");
  }
  if (isIP(host)) {
    if (isPrivateOrBlockedIp(host)) {
      throw new Error(`sourceUrl thuoc dai IP noi bo hoac bi chan: ${host}`);
    }
    return parsed.toString();
  }
  const resolved = await dnsLookup(host, { all: true }).catch(() => []);
  if (!resolved.length) {
    throw new Error(`Khong phan giai duoc ten mien sourceUrl: ${host}`);
  }
  for (const entry of resolved) {
    if (isPrivateOrBlockedIp(entry.address)) {
      throw new Error(`sourceUrl phan giai toi IP noi bo bi chan (${entry.address}).`);
    }
  }
  return parsed.toString();
}

function clampPreviewMaxWidth(raw) {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 480;
  return Math.max(240, Math.min(720, Math.round(num)));
}

/**
 * Chay toi da N tac vu dong thoi de tranh qua tai mo tep (EMFILE) hoac R2 throttling.
 */
export async function runWithConcurrency(items, concurrency, fn) {
  const limit = Math.max(1, Math.min(16, Number.parseInt(String(concurrency || 10), 10) || 10));
  const results = new Array(items.length);
  let nextIndex = 0;

  async function worker() {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= items.length) return;
      results[idx] = await fn(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  return results;
}

function runProcess(bin, args, { cwd, signal, timeoutMs = DEFAULT_FFMPEG_TIMEOUT_MS } = {}) {
  return new Promise((resolve, reject) => {
    const ac = new AbortController();
    let timedOut = false;
    const onParentAbort = () => ac.abort();
    if (signal) {
      if (signal.aborted) {
        ac.abort();
      } else {
        signal.addEventListener("abort", onParentAbort, { once: true });
      }
    }
    const timeoutId =
      Number.isFinite(timeoutMs) && timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            ac.abort();
          }, timeoutMs)
        : null;

    const child = spawn(bin, args, {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      signal: ac.signal,
    });
    const stdoutChunks = [];
    const stderrChunks = [];

    child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk) => stderrChunks.push(chunk));

    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      signal?.removeEventListener("abort", onParentAbort);
    };

    child.on("error", (err) => {
      cleanup();
      if (timedOut) {
        reject(new Error(`${bin} timeout sau ${timeoutMs}ms.`));
        return;
      }
      reject(new Error(`Khong the khoi chay ${bin}: ${err.message}`));
    });

    child.on("close", (code) => {
      cleanup();
      if (timedOut) {
        reject(new Error(`${bin} timeout sau ${timeoutMs}ms.`));
        return;
      }
      const stdout = Buffer.concat(stdoutChunks).toString("utf8");
      const stderr = Buffer.concat(stderrChunks).toString("utf8");
      if (code === 0) {
        resolve({ stdout, stderr });
        return;
      }
      reject(new Error(`${bin} thoat voi ma ${code}: ${stderr.slice(-1500)}`));
    });
  });
}

function resolveSiblingFfprobe(ffmpegBin, explicitFfprobeBin) {
  if (explicitFfprobeBin) return explicitFfprobeBin;
  if (ffmpegBin && ffmpegBin !== "ffmpeg") {
    return ffmpegBin.replace(/ffmpeg(\.exe)?$/i, "ffprobe$1");
  }
  return "ffprobe";
}

function sanitizeJobSegment(raw) {
  const cleaned = String(raw ?? "").replace(/[^a-zA-Z0-9_-]/g, "");
  return cleaned || `job_${Date.now()}`;
}

function joinR2Key(prefix, name) {
  const cleanPrefix = String(prefix ?? "").replace(/^\/+|\/+$/g, "");
  const cleanName = String(name ?? "").replace(/^\/+/, "");
  return cleanPrefix ? `${cleanPrefix}/${cleanName}` : cleanName;
}

/**
 * Tinh SHA-256 cua file bang stream, tra ve chuoi hex thuong 64 ky tu.
 */
export function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", (err) => reject(err));
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

/**
 * Kiem tra metadata video bang ffprobe, tu choi file loi hoac thoi luong = 0.
 */
export async function probeVideo(filePath, ffprobeBin = "ffprobe", { allowRemoteUrl = false } = {}) {
  const useRemote = allowRemoteUrl === true && isHttpUrl(filePath);
  const protocolWhitelist = useRemote ? REMOTE_PROTOCOL_WHITELIST : SAFE_PROTOCOL_WHITELIST;
  // Cho phep FFprobe doc segment HLS mang duoi gia .jpg khi dung URL tu xa hoac .m3u8.
  const needsHlsExt = needsAllHlsExtensions(filePath, useRemote);
  const extraHlsArgs = needsHlsExt ? await getExtraHlsArgs(ffprobeBin) : [];
  const allowAllExtArgs = needsHlsExt ? ["-allowed_extensions", "ALL", ...extraHlsArgs] : [];
  const { stdout } = await runProcess(ffprobeBin, [
    "-v",
    "error",
    "-protocol_whitelist",
    protocolWhitelist,
    ...allowAllExtArgs,
    "-show_format",
    "-show_streams",
    "-of",
    "json",
    filePath,
  ]);

  let parsed;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    throw new Error("ffprobe tra ve JSON khong hop le.");
  }

  const streams = Array.isArray(parsed?.streams) ? parsed.streams : [];
  const videoStream = streams.find((s) => s?.codec_type === "video");
  if (!videoStream) {
    throw new Error("File khong chua luong video hop le.");
  }

  const width = Number(videoStream.width);
  const height = Number(videoStream.height);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    throw new Error("Kich thuoc khung hinh video khong hop le.");
  }

  const rawDuration = parsed?.format?.duration ?? videoStream.duration;
  const durationSec = Number(rawDuration);
  if (!Number.isFinite(durationSec) || durationSec <= 0) {
    throw new Error("Thoi luong video bang 0 hoac khong hop le.");
  }

  const hasAudio = streams.some((s) => s?.codec_type === "audio");
  const formatName = typeof parsed?.format?.format_name === "string" ? parsed.format.format_name.trim() : "";
  const tokens = formatName
    .toLowerCase()
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const allowed =
    tokens.some((t) => ALLOWED_VIDEO_FORMATS.has(t)) ||
    (useRemote && tokens.some((t) => t === "hls" || t === "applehttp"));
  const forbidden = tokens.some(
    (t) => t === "concat" || t === "tty" || (!useRemote && (t === "hls" || t === "applehttp")),
  );
  if (!allowed || forbidden) {
    throw new Error(`Dinh dang container khong duoc ho tro hoac khong an toan: '${formatName || "unknown"}'.`);
  }

  return {
    width,
    height,
    durationSec,
    hasAudio,
    formatName,
    videoCodec: typeof videoStream.codec_name === "string" ? videoStream.codec_name : null,
  };
}

/**
 * Transcode 1 muc 1080p duy nhat, cat segment 2s (mac dinh duoi .jpg), xoa toan bo metadata GPS/EXIF.
 */
export async function transcode1080p2sHls({
  inputPath,
  outDir,
  segmentExt = "jpg",
  segmentSeconds = 2,
  targetHeight = 1080,
  ffmpegBin = "ffmpeg",
  signal,
}) {
  const safeExt = String(segmentExt || "jpg").trim().toLowerCase();
  if (safeExt !== "jpg" && safeExt !== "ts") {
    throw new Error(`Duoi segment khong hop le: ${segmentExt}`);
  }
  const safeSeconds = Number.parseInt(String(segmentSeconds ?? 2), 10);
  if (!Number.isFinite(safeSeconds) || safeSeconds < 2 || safeSeconds > 6) {
    throw new Error(`Thoi luong segment phai trong khoang 2..6s: ${segmentSeconds}`);
  }
  const parsedHeight = Number.parseInt(String(targetHeight ?? 1080), 10);
  const safeHeight = ALLOWED_HEIGHTS.has(parsedHeight) ? parsedHeight : 1080;

  await mkdir(outDir, { recursive: true });

  const playlistPath = join(outDir, "index.m3u8");
  const segmentPattern = join(outDir, `seg_%05d.${safeExt}`);
  const scaleFilter = `scale=-2:'min(${safeHeight},ih)':force_original_aspect_ratio=decrease,scale=trunc(iw/2)*2:trunc(ih/2)*2`;

  await runProcess(
    ffmpegBin,
    [
      "-y",
      "-protocol_whitelist",
      SAFE_PROTOCOL_WHITELIST,
      "-i",
      inputPath,
      "-map_metadata",
      "-1",
      "-map_chapters",
      "-1",
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-vf",
      scaleFilter,
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-force_key_frames",
      `expr:gte(t,n_forced*${safeSeconds})`,
      "-sc_threshold",
      "0",
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ac",
      "2",
      "-f",
      "hls",
      "-hls_time",
      String(safeSeconds),
      "-hls_playlist_type",
      "vod",
      "-hls_flags",
      "independent_segments",
      "-hls_segment_filename",
      segmentPattern,
      playlistPath,
    ],
    { signal },
  );

  await access(playlistPath);
  const entries = await readdir(outDir);
  const segmentRegex = new RegExp(`^seg_\\d+\\.${safeExt}$`);
  const segmentFiles = entries.filter((name) => segmentRegex.test(name)).sort();
  if (segmentFiles.length === 0) {
    throw new Error("Khong tao duoc segment HLS nao.");
  }

  return {
    playlistPath,
    segmentPaths: segmentFiles.map((name) => join(outDir, name)),
    segmentCount: segmentFiles.length,
  };
}

/**
 * Tao danh sach tham so FFmpeg cho preview.mp4 (don clip hoac reel 4 doan).
 */
export function buildMutedPreviewFfmpegArgs({
  inputPath,
  outputPath,
  totalSec,
  durationSec = 4,
  maxWidth = 480,
  reelMode = true,
  allowRemoteUrl = false,
  extraHlsArgs = [],
  crf = 28,
  maxrate,
  bufsize,
}) {
  const useRemote = allowRemoteUrl === true && isHttpUrl(inputPath);
  const protocolWhitelist = useRemote ? REMOTE_PROTOCOL_WHITELIST : SAFE_PROTOCOL_WHITELIST;
  const allowAllExtArgs = needsAllHlsExtensions(inputPath, useRemote)
    ? ["-allowed_extensions", "ALL", ...extraHlsArgs]
    : [];
  const safeMaxWidth = clampPreviewMaxWidth(maxWidth);
  const parsedDuration = Number(durationSec);
  const safeDurationSec =
    Number.isFinite(parsedDuration) && parsedDuration > 0
      ? Math.max(1, Math.min(15, parsedDuration))
      : 4;
  const useReel = Boolean(reelMode) && totalSec >= 8;
  const scaleFilter = `scale=${safeMaxWidth}:-2:force_original_aspect_ratio=decrease,fps=24,scale=trunc(iw/2)*2:trunc(ih/2)*2`;

  const startSec = useReel
    ? Number((totalSec * REEL_SEGMENT_RATIOS[0]).toFixed(2))
    : totalSec < 2
      ? 0
      : Number((totalSec * 0.2).toFixed(2));
  const clipSec = useReel
    ? Number((REEL_SEGMENT_DURATION_SEC * REEL_SEGMENT_RATIOS.length).toFixed(2))
    : Number(Math.min(safeDurationSec, Math.max(0.4, totalSec - startSec)).toFixed(2));

  const rateArgs = maxrate && bufsize ? ["-maxrate", String(maxrate), "-bufsize", String(bufsize)] : [];
  const outputCodecArgs = [
    "-an",
    "-map_metadata",
    "-1",
    "-map_chapters",
    "-1",
    "-c:v",
    "libx264",
    "-profile:v",
    "baseline",
    "-pix_fmt",
    "yuv420p",
    "-preset",
    "veryfast",
    "-crf",
    String(crf),
    ...rateArgs,
    "-movflags",
    "+faststart",
    outputPath,
  ];

  let args;
  if (useReel) {
    const inputArgs = [];
    const filterParts = [];
    const concatLabels = [];
    for (let i = 0; i < REEL_SEGMENT_RATIOS.length; i += 1) {
      const segStart = Number((totalSec * REEL_SEGMENT_RATIOS[i]).toFixed(2));
      inputArgs.push(
        "-protocol_whitelist",
        protocolWhitelist,
        ...allowAllExtArgs,
        "-ss",
        String(segStart),
        "-t",
        String(REEL_SEGMENT_DURATION_SEC),
        "-i",
        inputPath,
      );
      filterParts.push(`[${i}:v:0]${scaleFilter},setsar=1[v${i}]`);
      concatLabels.push(`[v${i}]`);
    }
    const filterComplex = `${filterParts.join(";")};${concatLabels.join("")}concat=n=${REEL_SEGMENT_RATIOS.length}:v=1:a=0[vout]`;
    args = ["-y", ...inputArgs, "-filter_complex", filterComplex, "-map", "[vout]", ...outputCodecArgs];
  } else {
    args = [
      "-y",
      "-protocol_whitelist",
      protocolWhitelist,
      ...allowAllExtArgs,
      "-ss",
      String(startSec),
      "-i",
      inputPath,
      "-t",
      String(clipSec),
      "-map",
      "0:v:0",
      "-vf",
      scaleFilter,
      ...outputCodecArgs,
    ];
  }

  return { args, startSec, clipSec, useReel, protocolWhitelist, safeMaxWidth };
}

/**
 * Tao preview.mp4 (va tuy chon .webm) khong tieng (-an), nhe <= 600KB cho hover tren PC / cham giu tren Mobile.
 */
export async function generateMutedPreview({
  inputPath,
  outputPath,
  webmOutputPath,
  durationSec = 4,
  sourceDurationSec,
  maxWidth = 480,
  reelMode = true,
  generateWebm = false,
  targetMaxBytes = DEFAULT_PREVIEW_MAX_BYTES,
  allowRemoteUrl = false,
  ffmpegBin = "ffmpeg",
  ffprobeBin,
  signal,
}) {
  const useRemote = allowRemoteUrl === true && isHttpUrl(inputPath);
  const resolvedFfprobe = resolveSiblingFfprobe(ffmpegBin, ffprobeBin);
  const extraHlsArgs = needsAllHlsExtensions(inputPath, useRemote) ? await getExtraHlsArgs(ffmpegBin) : [];

  let totalSec = sourceDurationSec;
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    const info = await probeVideo(inputPath, resolvedFfprobe, { allowRemoteUrl: useRemote });
    totalSec = info.durationSec;
  }

  const firstPass = buildMutedPreviewFfmpegArgs({
    inputPath,
    outputPath,
    totalSec,
    durationSec,
    maxWidth,
    reelMode,
    allowRemoteUrl,
    extraHlsArgs,
    crf: 28,
  });

  await mkdir(dirname(outputPath), { recursive: true });
  await runProcess(ffmpegBin, firstPass.args, { signal });
  await access(outputPath);

  let mp4Stat = await stat(outputPath);
  const maxBytesCap = Number(targetMaxBytes);
  if (Number.isFinite(maxBytesCap) && maxBytesCap > 0 && mp4Stat.size > maxBytesCap) {
    // Tai ma hoa 1 lan voi CRF 33 va bitrate tran de dam bao clip <= 600KB.
    const retryPass = buildMutedPreviewFfmpegArgs({
      inputPath,
      outputPath,
      totalSec,
      durationSec,
      maxWidth,
      reelMode,
      allowRemoteUrl,
      extraHlsArgs,
      crf: 33,
      maxrate: "750k",
      bufsize: "1200k",
    });
    await runProcess(ffmpegBin, retryPass.args, { signal });
    await access(outputPath);
    mp4Stat = await stat(outputPath);
  }

  const { startSec, clipSec } = firstPass;

  let finalWebmPath = null;
  if (generateWebm) {
    const resolvedWebmPath =
      webmOutputPath ||
      (outputPath.toLowerCase().endsWith(".mp4") ? `${outputPath.slice(0, -4)}.webm` : `${outputPath}.webm`);
    await mkdir(dirname(resolvedWebmPath), { recursive: true });
    try {
      await runProcess(
        ffmpegBin,
        [
          "-y",
          "-protocol_whitelist",
          SAFE_PROTOCOL_WHITELIST,
          "-i",
          outputPath,
          "-an",
          "-map_metadata",
          "-1",
          "-map_chapters",
          "-1",
          "-c:v",
          "libvpx-vp9",
          "-b:v",
          "260k",
          "-crf",
          "35",
          "-deadline",
          "realtime",
          "-cpu-used",
          "4",
          resolvedWebmPath,
        ],
        { signal },
      );
      await access(resolvedWebmPath);
      finalWebmPath = resolvedWebmPath;
    } catch (err) {
      console.warn(`[worker] Bo qua tao WebM preview: ${err instanceof Error ? err.message : String(err)}`);
      await rm(resolvedWebmPath, { force: true }).catch(() => {});
      finalWebmPath = null;
    }
  }

  const sha256Hash = await computeFileSha256(outputPath);
  let durationMs = Math.round(clipSec * 1000);
  try {
    const outProbe = await probeVideo(outputPath, resolvedFfprobe);
    durationMs = Math.round(outProbe.durationSec * 1000);
  } catch {
    // Giu uoc luong clipSec * 1000 neu ffprobe khong doc duoc thoi luong.
  }

  return {
    outputPath,
    webmOutputPath: finalWebmPath,
    startSec,
    clipSec,
    durationMs,
    sha256Hash,
    sizeBytes: mp4Stat.size,
  };
}

/**
 * Chon khung hinh dep lam poster mac dinh (thumbnail=n=45) va trich xuat toi da 4 anh ung vien.
 */
export async function extractPosterAndCandidates({
  inputPath,
  outDir,
  durationSec,
  ffmpegBin = "ffmpeg",
  ffprobeBin,
  signal,
}) {
  let totalSec = durationSec;
  if (!Number.isFinite(totalSec) || totalSec <= 0) {
    const info = await probeVideo(inputPath, resolveSiblingFfprobe(ffmpegBin, ffprobeBin));
    totalSec = info.durationSec;
  }

  await mkdir(outDir, { recursive: true });
  const posterPath = join(outDir, "poster.jpg");
  const smartStart = totalSec < 4 ? 0 : Number((totalSec * 0.25).toFixed(2));

  await runProcess(
    ffmpegBin,
    [
      "-y",
      "-protocol_whitelist",
      SAFE_PROTOCOL_WHITELIST,
      "-ss",
      String(smartStart),
      "-i",
      inputPath,
      "-frames:v",
      "1",
      "-map_metadata",
      "-1",
      "-vf",
      "thumbnail=n=45,scale=720:-2",
      "-q:v",
      "3",
      posterPath,
    ],
    { signal },
  );

  const posterOk = await stat(posterPath)
    .then((s) => s.size > 0)
    .catch(() => false);
  if (!posterOk) {
    await runProcess(
      ffmpegBin,
      [
        "-y",
        "-protocol_whitelist",
        SAFE_PROTOCOL_WHITELIST,
        "-ss",
        "0",
        "-i",
        inputPath,
        "-frames:v",
        "1",
        "-map_metadata",
        "-1",
        "-vf",
        "scale=720:-2",
        "-q:v",
        "3",
        posterPath,
      ],
      { signal },
    );
  }

  const ratios = [0.15, 0.35, 0.55, 0.75];
  const candidatePaths = [];
  const maxSeek = Math.max(0, totalSec - 0.1);

  for (let i = 0; i < ratios.length; i += 1) {
    const ts = Number(Math.min(maxSeek, totalSec * ratios[i]).toFixed(2));
    const candPath = join(outDir, `poster_cand_${i + 1}.jpg`);
    try {
      await runProcess(
        ffmpegBin,
        [
          "-y",
          "-protocol_whitelist",
          SAFE_PROTOCOL_WHITELIST,
          "-ss",
          String(ts),
          "-i",
          inputPath,
          "-frames:v",
          "1",
          "-map_metadata",
          "-1",
          "-vf",
          "scale=720:-2",
          "-q:v",
          "4",
          candPath,
        ],
        { signal },
      );
      const info = await stat(candPath);
      if (info.size > 0) {
        candidatePaths.push(candPath);
      }
    } catch {
      // Bo qua neu clip qua ngan khong trich duoc moc cuoi.
    }
  }

  return { posterPath, candidatePaths };
}

function buildPreviewUploadTasks({ videoId, previewResult }) {
  const videoSeg = sanitizeJobSegment(videoId);
  const hash12 = previewResult.sha256Hash.slice(0, 12);
  const previewKey = assertSafeR2Key(`previews/${videoSeg}/${hash12}.mp4`, {
    expectedPrefix: "previews/",
    fieldName: "previewKey",
  });
  const tasks = [
    {
      key: previewKey,
      filePath: previewResult.outputPath,
      contentType: "video/mp4",
      cacheControl: PREVIEW_CACHE_CONTROL,
    },
  ];
  let previewWebmKey = null;
  if (previewResult.webmOutputPath) {
    previewWebmKey = assertSafeR2Key(`previews/${videoSeg}/${hash12}.webm`, {
      expectedPrefix: "previews/",
      fieldName: "previewWebmKey",
    });
    tasks.push({
      key: previewWebmKey,
      filePath: previewResult.webmOutputPath,
      contentType: "video/webm",
      cacheControl: PREVIEW_CACHE_CONTROL,
    });
  }
  return { previewKey, previewWebmKey, tasks };
}

/**
 * Dieu phoi tron quy trinh 1 job: tai R2 -> probe -> SHA-256 -> HLS 1080p -> preview -> posters -> upload R2 -> don dep.
 */
export async function processAdultJob({
  job,
  workDir,
  r2Config,
  hlsDefaults = {},
  uploadConcurrency = 10,
  downloadFileFn = downloadR2ObjectToFile,
  uploadFileFn = uploadFileToR2,
  ffmpegBin = "ffmpeg",
  ffprobeBin = "ffprobe",
  signal,
}) {
  if (!job?.jobId || !job?.sourceKey || !job?.outputPrefix) {
    throw new Error("Job thieu thong tin bat buoc (jobId, sourceKey, outputPrefix).");
  }
  const safeSourceKey = assertSafeR2Key(job.sourceKey, {
    expectedPrefix: "adult-private/",
    fieldName: "sourceKey",
  });
  const safeOutputPrefix = assertSafeR2Key(job.outputPrefix, {
    expectedPrefix: "adult-private/",
    fieldName: "outputPrefix",
    allowTrailingSlash: true,
  });

  const bucket = r2Config?.bucket || DEFAULT_R2_BUCKET;
  const jobDir = join(workDir, sanitizeJobSegment(job.jobId));
  const sourcePath = join(jobDir, "source.bin");
  const hlsDir = join(jobDir, "hls");
  const previewPath = join(jobDir, "preview.mp4");
  const previewWebmPath = join(jobDir, "preview.webm");
  const postersDir = join(jobDir, "posters");

  try {
    await mkdir(jobDir, { recursive: true });

    await downloadFileFn({
      ...r2Config,
      bucket,
      key: safeSourceKey,
      destPath: sourcePath,
      signal,
    });

    const probe = await probeVideo(sourcePath, ffprobeBin);
    const sha256 = await computeFileSha256(sourcePath);

    const segmentExt = job.segmentExt ?? hlsDefaults.segmentExt ?? "jpg";
    const segmentSeconds = job.segmentSeconds ?? hlsDefaults.segmentSeconds ?? 2;
    const targetHeight = job.targetHeight ?? hlsDefaults.targetHeight ?? 1080;
    const hls = await transcode1080p2sHls({
      inputPath: sourcePath,
      outDir: hlsDir,
      segmentExt,
      segmentSeconds,
      targetHeight,
      ffmpegBin,
      signal,
    });

    const previewResult = await generateMutedPreview({
      inputPath: sourcePath,
      outputPath: previewPath,
      webmOutputPath: previewWebmPath,
      durationSec: job.previewDurationSec ?? 4,
      sourceDurationSec: probe.durationSec,
      maxWidth: job.previewMaxWidth ?? 480,
      reelMode: job.previewReelMode ?? false,
      generateWebm: job.previewGenerateWebm ?? false,
      ffmpegBin,
      ffprobeBin,
      signal,
    });

    const posters = await extractPosterAndCandidates({
      inputPath: sourcePath,
      outDir: postersDir,
      durationSec: probe.durationSec,
      ffmpegBin,
      ffprobeBin,
      signal,
    });

    const uploadTasks = [];
    const hlsPlaylistKey = joinR2Key(safeOutputPrefix, "index.m3u8");
    uploadTasks.push({
      key: hlsPlaylistKey,
      filePath: hls.playlistPath,
      contentType: "application/vnd.apple.mpegurl",
    });

    for (const segPath of hls.segmentPaths) {
      const segName = segPath.split(/[\\/]/).pop();
      uploadTasks.push({
        key: joinR2Key(safeOutputPrefix, segName),
        filePath: segPath,
        contentType: "video/mp2t",
      });
    }

    const previewUpload = buildPreviewUploadTasks({
      videoId: job.videoId ?? job.jobId,
      previewResult,
    });
    uploadTasks.push(...previewUpload.tasks);

    const posterKey = joinR2Key(safeOutputPrefix, "poster.jpg");
    uploadTasks.push({
      key: posterKey,
      filePath: posters.posterPath,
      contentType: "image/jpeg",
    });

    const candidatePosterKeys = [];
    for (const candPath of posters.candidatePaths) {
      const candName = candPath.split(/[\\/]/).pop();
      const candKey = joinR2Key(safeOutputPrefix, candName);
      candidatePosterKeys.push(candKey);
      uploadTasks.push({
        key: candKey,
        filePath: candPath,
        contentType: "image/jpeg",
      });
    }

    await runWithConcurrency(uploadTasks, uploadConcurrency, (task) =>
      uploadFileFn({
        ...r2Config,
        bucket,
        key: task.key,
        filePath: task.filePath,
        contentType: task.contentType,
        cacheControl: task.cacheControl,
        signal,
      }),
    );

    return {
      jobId: job.jobId,
      sha256,
      probe,
      hlsPlaylistKey,
      previewKey: previewUpload.previewKey,
      previewWebmKey: previewUpload.previewWebmKey,
      previewDurationMs: previewResult.durationMs,
      posterKey,
      candidatePosterKeys,
      segmentCount: hls.segmentCount,
    };
  } finally {
    await rm(jobDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Xu ly job chi tao preview (PREVIEW_ONLY) tu R2 sourceKey hoac URL HLS/HTTP hop le do Backend cap.
 */
export async function processPreviewOnlyJob(jobOrOpts, maybeOpts = {}) {
  const isSingleObj =
    jobOrOpts && typeof jobOrOpts === "object" && "job" in jobOrOpts && !("jobId" in jobOrOpts);
  const job = isSingleObj ? jobOrOpts.job : jobOrOpts;
  const opts = isSingleObj ? jobOrOpts : maybeOpts;
  const {
    workDir,
    r2Config,
    uploadConcurrency = 4,
    downloadFileFn = downloadR2ObjectToFile,
    uploadFileFn = uploadFileToR2,
    ffmpegBin = "ffmpeg",
    ffprobeBin = "ffprobe",
    allowLoopbackForTest = false,
    signal,
  } = opts || {};

  if (!job?.jobId || job.videoId === undefined || job.videoId === null || String(job.videoId).trim() === "") {
    throw new Error("Job PREVIEW_ONLY thieu thong tin bat buoc (jobId, videoId).");
  }

  const hasSourceKey = typeof job.sourceKey === "string" && job.sourceKey.trim() !== "";
  const hasSourceUrl = typeof job.sourceUrl === "string" && job.sourceUrl.trim() !== "";
  if (!hasSourceKey && !hasSourceUrl) {
    throw new Error("Job PREVIEW_ONLY can sourceKey hoac sourceUrl.");
  }

  const safeSourceKey = hasSourceKey
    ? assertSafeR2Key(job.sourceKey, { fieldName: "sourceKey" })
    : null;
  let validatedSourceUrl = null;
  if (!safeSourceKey && hasSourceUrl) {
    validatedSourceUrl = await assertSafePublicHttpUrl(job.sourceUrl.trim(), {
      allowLoopbackForTest,
    });
  }

  const bucket = r2Config?.bucket || DEFAULT_R2_BUCKET;
  const jobDir = join(workDir, sanitizeJobSegment(`preview_${job.jobId}`));
  const sourcePath = join(jobDir, "source.bin");
  const previewPath = join(jobDir, "preview.mp4");
  const previewWebmPath = join(jobDir, "preview.webm");

  try {
    await mkdir(jobDir, { recursive: true });

    let inputPath;
    let allowRemoteUrl = false;
    if (safeSourceKey) {
      await downloadFileFn({
        ...r2Config,
        bucket,
        key: safeSourceKey,
        destPath: sourcePath,
        signal,
      });
      inputPath = sourcePath;
    } else {
      inputPath = validatedSourceUrl;
      allowRemoteUrl = true;
    }

    const previewResult = await generateMutedPreview({
      inputPath,
      outputPath: previewPath,
      webmOutputPath: previewWebmPath,
      durationSec: job.previewDurationSec ?? 4,
      sourceDurationSec: job.sourceDurationSec,
      maxWidth: job.previewMaxWidth ?? 480,
      reelMode: job.previewReelMode ?? false,
      generateWebm: job.previewGenerateWebm ?? false,
      allowRemoteUrl,
      ffmpegBin,
      ffprobeBin,
      signal,
    });

    const previewUpload = buildPreviewUploadTasks({
      videoId: job.videoId,
      previewResult,
    });

    await runWithConcurrency(previewUpload.tasks, uploadConcurrency, (task) =>
      uploadFileFn({
        ...r2Config,
        bucket,
        key: task.key,
        filePath: task.filePath,
        contentType: task.contentType,
        cacheControl: task.cacheControl,
        signal,
      }),
    );

    return {
      jobId: job.jobId,
      previewKey: previewUpload.previewKey,
      previewWebmKey: previewUpload.previewWebmKey,
      previewDurationMs: previewResult.durationMs,
      sha256: previewResult.sha256Hash,
    };
  } finally {
    await rm(jobDir, { recursive: true, force: true }).catch(() => {});
  }
}
