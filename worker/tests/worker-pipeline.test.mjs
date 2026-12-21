import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { copyFile, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  buildMutedPreviewFfmpegArgs,
  computeFileSha256,
  extractPosterAndCandidates,
  generateMutedPreview,
  probeVideo,
  processAdultJob,
  processPreviewOnlyJob,
  runWithConcurrency,
  transcode1080p2sHls,
} from "../src/ffmpeg-pipeline.mjs";
import {
  assertSafeR2Key,
  inferR2ContentType,
  signS3Request,
  signWorkerPayload,
  uploadFileToR2,
} from "../src/sigv4.mjs";
import { executeWorkerJob } from "../src/worker.mjs";

function execTool(bin, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    const err = [];
    child.stdout.on("data", (c) => out.push(c));
    child.stderr.on("data", (c) => err.push(c));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) {
        resolve({
          stdout: Buffer.concat(out).toString("utf8"),
          stderr: Buffer.concat(err).toString("utf8"),
        });
      } else {
        reject(new Error(`${bin} exited ${code}: ${Buffer.concat(err).toString("utf8")}`));
      }
    });
  });
}

test("SigV4 signS3Request & worker HMAC signatures", () => {
  const signed = signS3Request({
    method: "PUT",
    endpoint: "https://account123.r2.cloudflarestorage.com",
    bucket: "helloworld",
    key: "adult-private/hls/movie/vid1/seg_00001.jpg",
    headers: { "content-type": inferR2ContentType("seg_00001.jpg") },
    accessKeyId: "AKIAEXAMPLEKEY123",
    secretAccessKey: "secret-example-key-456",
    now: new Date("2026-12-17T10:00:00.000Z"),
  });

  assert.equal(
    signed.url,
    "https://account123.r2.cloudflarestorage.com/helloworld/adult-private/hls/movie/vid1/seg_00001.jpg",
  );
  assert.match(
    signed.authorization,
    /^AWS4-HMAC-SHA256 Credential=AKIAEXAMPLEKEY123\/20261217\/auto\/s3\/aws4_request, SignedHeaders=[^,]+, Signature=[0-9a-f]{64}$/,
  );
  assert.equal(signed.headers["content-type"], "video/mp2t");
  assert.equal(inferR2ContentType("index.m3u8"), "application/vnd.apple.mpegurl");
  assert.equal(inferR2ContentType("preview.mp4"), "video/mp4");
  assert.equal(inferR2ContentType("preview.webm"), "video/webm");
  assert.equal(inferR2ContentType("poster.jpg"), "image/jpeg");

  const hmac = signWorkerPayload(1765965600, '{"jobId":"j1"}', "test-shared-secret");
  assert.match(hmac.signature, /^[0-9a-f]{64}$/);
  assert.equal(hmac.headers["X-Worker-Timestamp"], "1765965600");
  assert.equal(hmac.headers["X-Worker-Signature"], hmac.signature);

  assert.throws(() => assertSafeR2Key("../etc/passwd"), /khong duoc chua/i);
  assert.throws(() => assertSafeR2Key("adult-public/a/b", { expectedPrefix: "adult-private/" }), /tien to/i);
  assert.equal(assertSafeR2Key("adult-private/raw/reels/vid1/source.mp4", { expectedPrefix: "adult-private/" }), "adult-private/raw/reels/vid1/source.mp4");
});

test("runWithConcurrency bounds parallel tasks and rejects spoofed HLS playlist", async () => {
  let active = 0;
  let peak = 0;
  const out = await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 15));
    active -= 1;
    return item * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14]);
  assert.ok(peak <= 3, `Expected peak <= 3, got ${peak}`);

  const dir = await mkdtemp(join(tmpdir(), "rapphim-worker-hls-"));
  try {
    const spoofPath = join(dir, "spoof.mp4");
    await writeFile(spoofPath, "#EXTM3U\n#EXTINF:2.0,\nhttp://127.0.0.1:8080/actuator/env\n#EXT-X-ENDLIST\n");
    await assert.rejects(() => probeVideo(spoofPath));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("FFmpeg pipeline: probe, SHA-256, 1080p 2s HLS (.jpg + strip GPS), muted preview, smart posters", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "rapphim-worker-test-"));
  const inputPath = join(workDir, "synthetic_gps.mp4");
  const hlsDir = join(workDir, "hls");
  const previewPath = join(workDir, "preview.mp4");
  const postersDir = join(workDir, "posters");

  try {
    // Tao video tong hop 4.2s 1280x720 co am thanh va metadata GPS de kiem tra xoa EXIF/GPS.
    await execTool("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=4.2:size=1280x720:rate=25",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=4.2",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-metadata",
      "location=+10.76+106.66/",
      inputPath,
    ]);

    const probe = await probeVideo(inputPath);
    assert.equal(probe.width, 1280);
    assert.equal(probe.height, 720);
    assert.equal(probe.hasAudio, true);
    assert.ok(probe.durationSec >= 4.0 && probe.durationSec <= 4.5);

    const sha256 = await computeFileSha256(inputPath);
    assert.match(sha256, /^[0-9a-f]{64}$/);

    const hls = await transcode1080p2sHls({
      inputPath,
      outDir: hlsDir,
      segmentExt: "jpg",
      segmentSeconds: 2,
    });
    const m3u8Text = await readFile(hls.playlistPath, "utf8");
    assert.match(m3u8Text, /#EXTM3U/);
    assert.match(m3u8Text, /seg_00000\.jpg/);

    const hlsFiles = await readdir(hlsDir);
    const segments = hlsFiles.filter((f) => /^seg_\d+\.jpg$/.test(f)).sort();
    assert.ok(segments.length >= 2, `Expected >= 2 segments, got ${segments.length}`);

    const segProbe = await execTool("ffprobe", [
      "-v",
      "error",
      "-show_format",
      "-show_streams",
      "-of",
      "json",
      join(hlsDir, segments[0]),
    ]);
    const segMeta = JSON.parse(segProbe.stdout);
    assert.equal(segMeta?.format?.tags?.location, undefined);

    const previewRes = await generateMutedPreview({
      inputPath,
      outputPath: previewPath,
      durationSec: 4,
    });
    assert.equal(previewRes.startSec, 0.84);
    assert.equal(previewRes.webmOutputPath, null);
    assert.match(previewRes.sha256Hash, /^[0-9a-f]{64}$/);
    assert.ok(previewRes.durationMs > 0);
    assert.ok(previewRes.sizeBytes > 0);

    const previewProbeRaw = await execTool("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-of",
      "json",
      previewPath,
    ]);
    const previewStreams = JSON.parse(previewProbeRaw.stdout).streams || [];
    assert.ok(previewStreams.length >= 1);
    assert.equal(
      previewStreams.every((s) => s.codec_type !== "audio"),
      true,
    );
    const previewVideoStream = previewStreams.find((s) => s.codec_type === "video");
    assert.equal(previewVideoStream.width, 480);

    const posters = await extractPosterAndCandidates({
      inputPath,
      outDir: postersDir,
      durationSec: probe.durationSec,
    });
    const mainPosterStat = await stat(posters.posterPath);
    assert.ok(mainPosterStat.size > 0);
    assert.ok(posters.candidatePaths.length >= 3);
    for (const cand of posters.candidatePaths) {
      const st = await stat(cand);
      assert.ok(st.size > 0);
    }
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("uploadFileToR2 signs optional cache-control header in SigV4", async () => {
  const dir = await mkdtemp(join(tmpdir(), "rapphim-r2-cache-"));
  const filePath = join(dir, "clip.webm");
  await writeFile(filePath, Buffer.from("synthetic-webm-payload"));

  try {
    const captured = [];
    const fetchImpl = async (url, init) => {
      captured.push({ url, init });
      return new Response(null, { status: 200, headers: { etag: '"etag-123"' } });
    };

    const res = await uploadFileToR2({
      endpoint: "https://account123.r2.cloudflarestorage.com",
      bucket: "helloworld",
      key: "previews/42/abcdef123456.webm",
      filePath,
      cacheControl: "public, max-age=31536000, immutable",
      accessKeyId: "AKIAEXAMPLEKEY123",
      secretAccessKey: "secret-example-key-456",
      fetchImpl,
    });

    assert.equal(res.contentType, "video/webm");
    assert.equal(captured.length, 1);
    const headers = captured[0].init.headers;
    assert.equal(headers["cache-control"], "public, max-age=31536000, immutable");
    assert.equal(headers["content-type"], "video/webm");
    assert.match(headers.authorization, /SignedHeaders=[^,]*cache-control[^,]*,/);

    await uploadFileToR2({
      endpoint: "https://account123.r2.cloudflarestorage.com",
      bucket: "helloworld",
      key: "adult-private/hls/42/index.m3u8",
      filePath,
      accessKeyId: "AKIAEXAMPLEKEY123",
      secretAccessKey: "secret-example-key-456",
      fetchImpl,
    });

    assert.equal(captured[1].init.headers["cache-control"], undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("buildMutedPreviewFfmpegArgs generates baseline CRF, clamped scale, reel concat, and safe protocol whitelist", () => {
  const single = buildMutedPreviewFfmpegArgs({
    inputPath: "/tmp/source.mp4",
    outputPath: "/tmp/preview.mp4",
    totalSec: 20,
    maxWidth: 900,
    reelMode: false,
    allowRemoteUrl: true, // local file van giu file,pipe
  });
  assert.equal(single.safeMaxWidth, 720);
  assert.equal(single.protocolWhitelist, "file,pipe");
  assert.equal(single.args.includes("-allowed_extensions"), false);
  assert.equal(single.startSec, 4);
  assert.ok(single.args.includes("-profile:v") && single.args.includes("baseline"));
  assert.ok(single.args.includes("-crf") && single.args.includes("28"));
  assert.ok(single.args.includes("scale=720:-2:force_original_aspect_ratio=decrease,fps=24,scale=trunc(iw/2)*2:trunc(ih/2)*2"));

  const reel = buildMutedPreviewFfmpegArgs({
    inputPath: "https://cdn.example.com/hls/index.m3u8",
    outputPath: "/tmp/preview.mp4",
    totalSec: 20,
    maxWidth: 100,
    reelMode: true,
    allowRemoteUrl: true,
    crf: 33,
    maxrate: "750k",
    bufsize: "1200k",
  });
  assert.equal(reel.safeMaxWidth, 240);
  assert.equal(reel.useReel, true);
  assert.equal(reel.protocolWhitelist, "http,https,tcp,tls");
  assert.ok(reel.args.indexOf("-allowed_extensions") !== -1);
  assert.equal(reel.args[reel.args.indexOf("-allowed_extensions") + 1], "ALL");
  assert.ok(reel.args.indexOf("-allowed_extensions") < reel.args.indexOf("-i"));
  assert.ok(reel.args.includes("-filter_complex"));
  const fc = reel.args[reel.args.indexOf("-filter_complex") + 1];
  assert.match(fc, /concat=n=4:v=1:a=0\[vout\]/);
  assert.match(fc, /scale=240:-2:force_original_aspect_ratio=decrease,fps=24,scale=trunc\(iw\/2\)\*2:trunc\(ih\/2\)\*2/);
  assert.ok(reel.args.includes("33") && reel.args.includes("-maxrate") && reel.args.includes("750k") && reel.args.includes("1200k"));
});

test("generateMutedPreview supports reelMode, maxWidth clamping, targetMaxBytes retry, and WebM", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "rapphim-preview-reel-"));
  const inputPath = join(workDir, "long_9s.mp4");
  const reelMp4Path = join(workDir, "reel.mp4");
  const reelWebmPath = join(workDir, "reel.webm");
  const cappedMp4Path = join(workDir, "capped.mp4");
  const clampedMp4Path = join(workDir, "clamped.mp4");

  try {
    // Tao video 9s nhieu chi tiet (testsrc2) de kiem tra reel 4 doan va nen lai khi vuot targetMaxBytes.
    await execTool("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=duration=9.0:size=960x540:rate=25",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      inputPath,
    ]);

    const reelRes = await generateMutedPreview({
      inputPath,
      outputPath: reelMp4Path,
      webmOutputPath: reelWebmPath,
      sourceDurationSec: 9.0,
      maxWidth: 480,
      reelMode: true,
      generateWebm: true,
    });
    assert.equal(reelRes.startSec, 1.35);
    assert.equal(reelRes.clipSec, 4.8);
    assert.ok(reelRes.durationMs >= 4400 && reelRes.durationMs <= 5200, `Unexpected durationMs=${reelRes.durationMs}`);
    assert.equal(reelRes.webmOutputPath, reelWebmPath);
    const webmStat = await stat(reelWebmPath);
    assert.ok(webmStat.size > 0);

    const clampedRes = await generateMutedPreview({
      inputPath,
      outputPath: clampedMp4Path,
      sourceDurationSec: 9.0,
      durationSec: 2,
      maxWidth: 100,
    });
    const clampedProbe = await probeVideo(clampedRes.outputPath);
    assert.equal(clampedProbe.width, 240);

    // Ep vuot targetMaxBytes (1024B) de kich hoat tai ma hoa CRF 33 + maxrate 750k, kich thuoc phai nho hon ban CRF 28.
    const uncappedPath = join(workDir, "uncapped.mp4");
    const uncappedRes = await generateMutedPreview({
      inputPath,
      outputPath: uncappedPath,
      sourceDurationSec: 9.0,
      durationSec: 4,
      maxWidth: 480,
      targetMaxBytes: 50 * 1024 * 1024,
    });
    const cappedRes = await generateMutedPreview({
      inputPath,
      outputPath: cappedMp4Path,
      sourceDurationSec: 9.0,
      durationSec: 4,
      maxWidth: 480,
      targetMaxBytes: 1024,
    });
    assert.ok(
      cappedRes.sizeBytes < uncappedRes.sizeBytes,
      `Expected CRF 33 retry size (${cappedRes.sizeBytes}) < CRF 28 size (${uncappedRes.sizeBytes})`,
    );
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});

test("processAdultJob and processPreviewOnlyJob upload hashed previews with immutable Cache-Control and route PREVIEW_ONLY", async () => {
  const workDir = await mkdtemp(join(tmpdir(), "rapphim-job-preview-"));
  const fixturePath = join(workDir, "fixture.mp4");
  const hlsFixtureDir = join(workDir, "hls_fixture");
  const jobWorkDir = join(workDir, "worker_tmp");

  try {
    await execTool("ffmpeg", [
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc=duration=3.0:size=640x360:rate=24",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      fixturePath,
    ]);

    const adultUploads = [];
    const adultResult = await processAdultJob({
      job: {
        jobId: 101,
        videoId: 42,
        sourceKey: "adult-private/raw/42/source.mp4",
        outputPrefix: "adult-private/hls/42/",
        previewDurationSec: 3,
        previewMaxWidth: 360,
        previewGenerateWebm: true,
      },
      workDir: jobWorkDir,
      r2Config: { bucket: "helloworld" },
      downloadFileFn: async ({ destPath }) => {
        await copyFile(fixturePath, destPath);
      },
      uploadFileFn: async ({ key, contentType, cacheControl }) => {
        adultUploads.push({ key, contentType, cacheControl });
        return { key };
      },
    });

    assert.match(adultResult.previewKey, /^previews\/42\/[0-9a-f]{12}\.mp4$/);
    assert.match(adultResult.previewWebmKey, /^previews\/42\/[0-9a-f]{12}\.webm$/);
    assert.ok(adultResult.previewDurationMs > 0);
    const mp4Upload = adultUploads.find((u) => u.key === adultResult.previewKey);
    const webmUpload = adultUploads.find((u) => u.key === adultResult.previewWebmKey);
    assert.equal(mp4Upload?.cacheControl, "public, max-age=31536000, immutable");
    assert.equal(mp4Upload?.contentType, "video/mp4");
    assert.equal(webmUpload?.cacheControl, "public, max-age=31536000, immutable");
    assert.equal(webmUpload?.contentType, "video/webm");

    // PREVIEW_ONLY voi sourceKey
    const previewUploads = [];
    const previewOnlyResult = await processPreviewOnlyJob(
      {
        jobId: 202,
        jobKind: "PREVIEW_ONLY",
        videoId: 99,
        sourceKey: "adult-private/raw/99/source.mp4",
        previewDurationSec: 3,
        previewMaxWidth: 320,
      },
      {
        workDir: jobWorkDir,
        r2Config: { bucket: "helloworld" },
        downloadFileFn: async ({ destPath }) => {
          await copyFile(fixturePath, destPath);
        },
        uploadFileFn: async ({ key, contentType, cacheControl }) => {
          previewUploads.push({ key, contentType, cacheControl });
          return { key };
        },
      },
    );
    assert.equal(previewOnlyResult.jobId, 202);
    assert.match(previewOnlyResult.previewKey, /^previews\/99\/[0-9a-f]{12}\.mp4$/);
    assert.equal(previewOnlyResult.previewWebmKey, null);
    assert.ok(previewOnlyResult.previewDurationMs > 0);
    assert.match(previewOnlyResult.sha256, /^[0-9a-f]{64}$/);
    assert.equal(previewUploads[0].cacheControl, "public, max-age=31536000, immutable");

    // PREVIEW_ONLY voi HLS .m3u8 qua HTTP server cuc bo
    await transcode1080p2sHls({
      inputPath: fixturePath,
      outDir: hlsFixtureDir,
      segmentExt: "ts",
      segmentSeconds: 2,
      targetHeight: 360,
    });

    const server = createServer(async (req, res) => {
      const reqPath = (req.url || "/").split("?")[0].replace(/^\/+/, "");
      if (!reqPath || reqPath.includes("..")) {
        res.writeHead(404).end();
        return;
      }
      try {
        const data = await readFile(join(hlsFixtureDir, reqPath));
        res.writeHead(200, {
          "content-type": reqPath.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t",
        });
        res.end(data);
      } catch {
        res.writeHead(404).end();
      }
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    try {
      const httpUploads = [];
      const httpResult = await processPreviewOnlyJob(
        {
          jobId: 303,
          jobKind: "PREVIEW_ONLY",
          videoId: 77,
          sourceUrl: `http://127.0.0.1:${addr.port}/index.m3u8`,
          previewDurationSec: 2,
          previewMaxWidth: 320,
        },
        {
          workDir: jobWorkDir,
          r2Config: { bucket: "helloworld" },
          allowLoopbackForTest: true,
          uploadFileFn: async ({ key, cacheControl }) => {
            httpUploads.push({ key, cacheControl });
            return { key };
          },
        },
      );
      assert.match(httpResult.previewKey, /^previews\/77\/[0-9a-f]{12}\.mp4$/);
      assert.ok(httpResult.previewDurationMs > 0);
      assert.equal(httpUploads[0].cacheControl, "public, max-age=31536000, immutable");
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }

    // PREVIEW_ONLY voi HLS .m3u8 ma hoa segment duoi .jpg qua HTTP server cuc bo
    const jpgHlsFixtureDir = join(workDir, "hls_jpg_fixture");
    await transcode1080p2sHls({
      inputPath: fixturePath,
      outDir: jpgHlsFixtureDir,
      segmentExt: "jpg",
      segmentSeconds: 2,
      targetHeight: 360,
    });
    const jpgM3u8 = await readFile(join(jpgHlsFixtureDir, "index.m3u8"), "utf8");
    assert.match(jpgM3u8, /seg_00000\.jpg/);

    const jpgServer = createServer(async (req, res) => {
      const reqPath = (req.url || "/").split("?")[0].replace(/^\/+/, "");
      if (!reqPath || reqPath.includes("..")) {
        res.writeHead(404).end();
        return;
      }
      try {
        const data = await readFile(join(jpgHlsFixtureDir, reqPath));
        res.writeHead(200, {
          "content-type": reqPath.endsWith(".m3u8") ? "application/vnd.apple.mpegurl" : "video/mp2t",
        });
        res.end(data);
      } catch {
        res.writeHead(404).end();
      }
    });

    await new Promise((resolve) => jpgServer.listen(0, "127.0.0.1", resolve));
    const jpgAddr = jpgServer.address();
    try {
      const jpgUploads = [];
      const jpgResult = await processPreviewOnlyJob(
        {
          jobId: 3031,
          jobKind: "PREVIEW_ONLY",
          videoId: 78,
          sourceUrl: `http://127.0.0.1:${jpgAddr.port}/index.m3u8`,
          previewDurationSec: 2,
          previewMaxWidth: 320,
        },
        {
          workDir: jobWorkDir,
          r2Config: { bucket: "helloworld" },
          allowLoopbackForTest: true,
          uploadFileFn: async ({ key, filePath, cacheControl }) => {
            const st = await stat(filePath);
            jpgUploads.push({ key, size: st.size, cacheControl });
            return { key };
          },
        },
      );
      assert.match(jpgResult.previewKey, /^previews\/78\/[0-9a-f]{12}\.mp4$/);
      assert.ok(jpgResult.previewDurationMs > 0);
      assert.ok(jpgUploads[0].size > 0);
      assert.equal(jpgUploads[0].cacheControl, "public, max-age=31536000, immutable");
    } finally {
      await new Promise((resolve) => jpgServer.close(resolve));
    }

    await assert.rejects(
      () =>
        processPreviewOnlyJob(
          { jobId: 304, videoId: 77, sourceUrl: "file:///etc/passwd" },
          { workDir: jobWorkDir, r2Config: { bucket: "helloworld" } },
        ),
      /http\/https/i,
    );

    await assert.rejects(
      () =>
        processPreviewOnlyJob(
          { jobId: 305, videoId: 77, sourceUrl: "http://169.254.169.254/latest/meta-data/" },
          { workDir: jobWorkDir, r2Config: { bucket: "helloworld" } },
        ),
      /IP noi bo|bi chan/i,
    );

    await assert.rejects(
      () =>
        processPreviewOnlyJob(
          { jobId: 306, videoId: 77, sourceUrl: "http://127.0.0.1:8080/secret.m3u8" },
          { workDir: jobWorkDir, r2Config: { bucket: "helloworld" } },
        ),
      /IP noi bo|bi chan/i,
    );

    // Kiem tra dinh tuyen jobKind va flatten metadata FULL_UPLOAD trong worker.mjs
    let routed = "";
    await executeWorkerJob(
      { jobId: 401, jobKind: "PREVIEW_ONLY", videoId: 1 },
      {
        workDir: jobWorkDir,
        r2Config: {},
        processPreviewOnlyJobFn: async (j) => {
          routed = `preview:${j.jobId}`;
          return { previewKey: "previews/1/abc.mp4" };
        },
        processAdultJobFn: async () => {
          routed = "adult";
          return {};
        },
      },
    );
    assert.equal(routed, "preview:401");

    const fullUploadRes = await executeWorkerJob(
      { jobId: 402, videoId: 1, outputPrefix: "adult-private/hls/1/" },
      {
        workDir: jobWorkDir,
        r2Config: {},
        processPreviewOnlyJobFn: async () => {
          routed = "preview";
          return {};
        },
        processAdultJobFn: async ({ job }) => {
          routed = `adult:${job.jobId}`;
          return {
            jobId: job.jobId,
            probe: { durationSec: 12.4, width: 1920, height: 1080 },
            hlsPlaylistKey: "adult-private/hls/1/index.m3u8",
          };
        },
      },
    );
    assert.equal(routed, "adult:402");
    assert.equal(fullUploadRes.durationSec, 12);
    assert.equal(fullUploadRes.width, 1920);
    assert.equal(fullUploadRes.height, 1080);
    assert.equal(fullUploadRes.orientation, "landscape");
    assert.equal(fullUploadRes.hlsPrefix, "adult-private/hls/1/");
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
});
