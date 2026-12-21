import { mkdir, readdir, rm } from "node:fs/promises";
import { hostname } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { processAdultJob, processPreviewOnlyJob } from "./ffmpeg-pipeline.mjs";
import { DEFAULT_R2_BUCKET, signWorkerPayload } from "./sigv4.mjs";

export async function executeWorkerJob(
  job,
  {
    workDir,
    r2Config,
    hlsDefaults,
    uploadConcurrency,
    signal,
    processAdultJobFn = processAdultJob,
    processPreviewOnlyJobFn = processPreviewOnlyJob,
  },
) {
  if (String(job?.jobKind || "").toUpperCase() === "PREVIEW_ONLY") {
    return processPreviewOnlyJobFn(job, {
      workDir,
      r2Config,
      uploadConcurrency,
      signal,
    });
  }
  const result = await processAdultJobFn({
    job,
    workDir,
    r2Config,
    hlsDefaults,
    uploadConcurrency,
    signal,
  });
  const width = result?.probe?.width ?? null;
  const height = result?.probe?.height ?? null;
  const durationSec =
    typeof result?.probe?.durationSec === "number" ? Math.round(result.probe.durationSec) : null;
  const orientation =
    width && height ? (height > width ? "portrait" : "landscape") : null;
  const hlsPrefix =
    typeof job?.outputPrefix === "string" && job.outputPrefix.trim() !== ""
      ? job.outputPrefix.trim()
      : result?.hlsPlaylistKey
        ? String(result.hlsPlaylistKey).replace(/\/[^/]+$/, "/")
        : null;
  return {
    ...result,
    durationSec: result?.durationSec ?? durationSec,
    width: result?.width ?? width,
    height: result?.height ?? height,
    orientation: result?.orientation ?? orientation,
    hlsPrefix: result?.hlsPrefix ?? hlsPrefix,
  };
}

export function computeBackoffMs(emptyCount, baseMs = 2000, maxMs = 30_000) {
  if (emptyCount <= 0) return baseMs;
  const factor = Math.pow(2, Math.min(emptyCount - 1, 6));
  return Math.min(maxMs, baseMs * factor);
}

function sleep(ms, signal) {
  return new Promise((resolvePromise) => {
    if (signal?.aborted) {
      resolvePromise();
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolvePromise();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolvePromise();
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

async function cleanStaleTempDirs(workDir) {
  await mkdir(workDir, { recursive: true });
  const entries = await readdir(workDir).catch(() => []);
  await Promise.all(
    entries.map((entry) => rm(join(workDir, entry), { recursive: true, force: true }).catch(() => {})),
  );
}

async function requestSignedBackend(backendUrl, path, { method = "POST", bodyObj = {}, workerId, workerSharedSecret, signal }) {
  const rawBody = JSON.stringify(bodyObj);
  const ts = Math.floor(Date.now() / 1000);
  const signed = signWorkerPayload(ts, rawBody, workerSharedSecret);
  const cleanBase = backendUrl.replace(/\/+$/, "");

  const res = await fetch(`${cleanBase}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      "X-Worker-Id": workerId,
      ...signed.headers,
    },
    body: method === "GET" ? undefined : rawBody,
    signal,
  });

  return res;
}

export async function runWorkerLoop(config = {}) {
  const backendUrl = config.backendUrl || process.env.BACKEND_INTERNAL_URL || "";
  const workerSharedSecret = config.workerSharedSecret || process.env.WORKER_SHARED_SECRET || "";
  const workerId = config.workerId || process.env.WORKER_ID || hostname();
  const workDir = config.workDir || process.env.WORKER_TEMP_DIR || "/tmp/adult-worker";
  const pollBaseMs = Number(config.pollBaseMs || process.env.POLL_BASE_MS || 2000);
  const pollMaxMs = Number(config.pollMaxMs || process.env.POLL_MAX_MS || 30_000);

  if (!backendUrl) throw new Error("Thieu BACKEND_INTERNAL_URL.");
  if (!workerSharedSecret) throw new Error("Thieu WORKER_SHARED_SECRET.");

  const r2Config = config.r2Config || {
    endpoint: process.env.ADULT_R2_ENDPOINT || process.env.R2_ENDPOINT || "",
    bucket: process.env.ADULT_R2_BUCKET || process.env.R2_BUCKET || DEFAULT_R2_BUCKET,
    accessKeyId: process.env.ADULT_R2_ACCESS_KEY || process.env.R2_ACCESS_KEY_ID || "",
    secretAccessKey: process.env.ADULT_R2_SECRET_KEY || process.env.R2_SECRET_ACCESS_KEY || "",
    region: process.env.ADULT_R2_REGION || process.env.R2_REGION || "auto",
  };
  const hlsDefaults = {
    segmentExt: process.env.ADULT_HLS_SEGMENT_EXT || process.env.HLS_SEGMENT_EXT || "jpg",
    segmentSeconds: Number.parseInt(process.env.ADULT_HLS_SEGMENT_SECONDS || process.env.HLS_SEGMENT_SECONDS || "2", 10) || 2,
    targetHeight: Number.parseInt(process.env.ADULT_HLS_TARGET_HEIGHT || process.env.HLS_TARGET_HEIGHT || "1080", 10) || 1080,
  };
  const uploadConcurrency = Number.parseInt(process.env.UPLOAD_CONCURRENCY || "10", 10) || 10;

  await cleanStaleTempDirs(workDir);

  const shutdownController = new AbortController();
  const onSignal = (sig) => {
    console.info(`[worker] Nhan tin hieu ${sig}, dang dung vong poll...`);
    shutdownController.abort();
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  let emptyPolls = 0;

  try {
    while (!shutdownController.signal.aborted) {
      let job = null;
      try {
        const res = await requestSignedBackend(
          backendUrl,
          "/api/v1/internal/adult/worker/next",
          {
            method: "POST",
            bodyObj: { workerId },
            workerId,
            workerSharedSecret,
            signal: shutdownController.signal,
          },
        );

        if (res.status === 204) {
          emptyPolls += 1;
          await sleep(computeBackoffMs(emptyPolls, pollBaseMs, pollMaxMs), shutdownController.signal);
          continue;
        }

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.error(`[worker] Poll loi (${res.status}): ${text.slice(0, 300)}`);
          emptyPolls += 1;
          await sleep(computeBackoffMs(emptyPolls, pollBaseMs, pollMaxMs), shutdownController.signal);
          continue;
        }

        const payload = await res.json().catch(() => null);
        job = payload?.data ?? payload;
        if (!job?.jobId) {
          emptyPolls += 1;
          await sleep(computeBackoffMs(emptyPolls, pollBaseMs, pollMaxMs), shutdownController.signal);
          continue;
        }
      } catch (err) {
        if (shutdownController.signal.aborted) break;
        console.error("[worker] Loi ket noi khi poll job:", err instanceof Error ? err.message : String(err));
        emptyPolls += 1;
        await sleep(computeBackoffMs(emptyPolls, pollBaseMs, pollMaxMs), shutdownController.signal);
        continue;
      }

      emptyPolls = 0;
      try {
        const result = await executeWorkerJob(job, {
          workDir,
          r2Config,
          hlsDefaults,
          uploadConcurrency,
          signal: shutdownController.signal,
        });

        const completeRes = await requestSignedBackend(
          backendUrl,
          `/api/v1/internal/adult/worker/jobs/${encodeURIComponent(job.jobId)}/complete`,
          {
            method: "POST",
            bodyObj: { workerId, ...result },
            workerId,
            workerSharedSecret,
          },
        );
        if (!completeRes.ok) {
          const errText = await completeRes.text().catch(() => "");
          throw new Error(`Bao cao /complete bi tu choi (${completeRes.status}): ${errText.slice(0, 300)}`);
        }
      } catch (err) {
        if (shutdownController.signal.aborted || err?.name === "AbortError") {
          console.info(`[worker] Bo qua bao cao loi cho job ${job.jobId} do dang tat worker.`);
          break;
        }
        const reason = err instanceof Error ? err.message : String(err);
        console.error(`[worker] Xu ly job ${job.jobId} that bai:`, reason);
        await requestSignedBackend(
          backendUrl,
          `/api/v1/internal/adult/worker/jobs/${encodeURIComponent(job.jobId)}/fail`,
          {
            method: "POST",
            bodyObj: { workerId, jobId: job.jobId, error: reason.slice(0, 1000) },
            workerId,
            workerSharedSecret,
          },
        ).catch(() => {});
      }
    }
  } finally {
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    await cleanStaleTempDirs(workDir);
  }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isMain) {
  runWorkerLoop().catch((err) => {
    console.error("[worker] Khoi dong that bai:", err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
