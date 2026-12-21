import { createHash, createHmac } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const DEFAULT_R2_BUCKET = "helloworld";
const DEFAULT_MAX_DOWNLOAD_BYTES = 10 * 1024 * 1024 * 1024; // 10 GiB tran bao ve RAM/o dia.

function hasControlChars(str) {
  for (let i = 0; i < str.length; i += 1) {
    const code = str.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

/**
 * Kiem tra R2 object key / prefix khong chua traversal ('..', '.', '\\', ky tu dieu khien).
 */
export function assertSafeR2Key(rawKey, { expectedPrefix, fieldName = "key", allowTrailingSlash = false } = {}) {
  if (typeof rawKey !== "string" || !rawKey.trim()) {
    throw new Error(`Thieu ${fieldName} R2 hop le.`);
  }
  const key = rawKey.trim();
  if (key.startsWith("/") || key.includes("\\") || hasControlChars(key)) {
    throw new Error(`${fieldName} R2 chua ky tu khong hop le.`);
  }
  const stripped = allowTrailingSlash ? key.replace(/\/+$/, "") : key;
  if (!stripped) {
    throw new Error(`${fieldName} R2 khong duoc rong.`);
  }
  const segments = stripped.split("/");
  for (const seg of segments) {
    if (!seg || seg === "." || seg === "..") {
      throw new Error(`${fieldName} R2 khong duoc chua '..' hoac phan doan rong.`);
    }
  }
  if (expectedPrefix && !key.startsWith(expectedPrefix)) {
    throw new Error(`${fieldName} R2 phai nam trong tien to '${expectedPrefix}'.`);
  }
  return key;
}

/**
 * Bam SHA-256 tra ve chuoi hex thuong 64 ky tu.
 */
export function sha256Hex(input) {
  return createHash("sha256").update(input).digest("hex");
}

function hmacSha256(key, data) {
  return createHmac("sha256", key).update(data).digest();
}

function encodeRfc3986(value) {
  return encodeURIComponent(String(value)).replace(
    /[!'()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function buildCanonicalUri(basePath, bucket, key) {
  const cleanBase = basePath.replace(/\/+$/, "");
  const cleanBucket = encodeRfc3986(String(bucket).replace(/^\/+|\/+$/g, ""));
  const cleanKey = String(key ?? "").replace(/^\/+/, "");
  const encodedKey = cleanKey
    ? cleanKey.split("/").map(encodeRfc3986).join("/")
    : "";
  const path = encodedKey ? `/${cleanBucket}/${encodedKey}` : `/${cleanBucket}`;
  return `${cleanBase}${path}`;
}

function buildCanonicalQuery(query) {
  if (!query || typeof query !== "object") return "";
  const pairs = [];
  for (const [rawKey, rawVal] of Object.entries(query)) {
    if (rawVal === undefined || rawVal === null) continue;
    if (Array.isArray(rawVal)) {
      for (const item of rawVal) {
        if (item === undefined || item === null) continue;
        pairs.push([encodeRfc3986(rawKey), encodeRfc3986(item)]);
      }
    } else {
      pairs.push([encodeRfc3986(rawKey), encodeRfc3986(rawVal)]);
    }
  }
  pairs.sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1));
  return pairs.map(([k, v]) => `${k}=${v}`).join("&");
}

/**
 * Suy luan Content-Type chuan cho artifact 18+ tren R2.
 * Segment HLS duoi .jpg bat buoc tra video/mp2t de trinh phat doc dung.
 */
export function inferR2ContentType(key, explicitContentType) {
  if (explicitContentType && String(explicitContentType).trim()) {
    return String(explicitContentType).trim();
  }
  const lower = String(key ?? "").toLowerCase();
  if (lower.endsWith(".m3u8")) return "application/vnd.apple.mpegurl";
  if (lower.endsWith(".mp4")) return "video/mp4";
  if (lower.endsWith(".webm")) return "video/webm";
  if (lower.endsWith(".ts")) return "video/mp2t";
  if (/(?:^|\/)seg_\d+\.jpg$/i.test(lower)) return "video/mp2t";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  return "application/octet-stream";
}

/**
 * Ky yeu cau S3 API theo chuan AWS Signature Version 4 cho Cloudflare R2.
 */
export function signS3Request({
  method = "GET",
  endpoint,
  bucket = DEFAULT_R2_BUCKET,
  key,
  query = {},
  headers = {},
  payloadSha256 = "UNSIGNED-PAYLOAD",
  accessKeyId,
  secretAccessKey,
  region = "auto",
  service = "s3",
  now = new Date(),
}) {
  if (!endpoint) throw new Error("Thieu R2 endpoint.");
  if (!bucket) throw new Error("Thieu R2 bucket.");
  if (key === undefined || key === null || key === "") throw new Error("Thieu R2 object key.");
  if (!accessKeyId || !secretAccessKey) throw new Error("Thieu thong tin xac thuc R2.");

  const upperMethod = String(method).toUpperCase();
  const parsedEndpoint = new URL(endpoint);
  if (parsedEndpoint.protocol !== "https:" && parsedEndpoint.protocol !== "http:") {
    throw new Error(`Giao thuc R2 endpoint khong hop le: ${parsedEndpoint.protocol}`);
  }
  assertSafeR2Key(key, { fieldName: "objectKey" });
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);

  const canonicalUri = buildCanonicalUri(parsedEndpoint.pathname, bucket, key);
  const canonicalQuery = buildCanonicalQuery(query);

  const normalizedHeaders = {};
  for (const [k, v] of Object.entries(headers)) {
    if (v === undefined || v === null) continue;
    normalizedHeaders[k.toLowerCase().trim()] = String(v).trim().replace(/\s+/g, " ");
  }
  normalizedHeaders.host = parsedEndpoint.host;
  normalizedHeaders["x-amz-date"] = amzDate;
  normalizedHeaders["x-amz-content-sha256"] = payloadSha256;

  const sortedHeaderKeys = Object.keys(normalizedHeaders).sort();
  const canonicalHeaders = sortedHeaderKeys
    .map((k) => `${k}:${normalizedHeaders[k]}\n`)
    .join("");
  const signedHeaders = sortedHeaderKeys.join(";");

  const canonicalRequest = [
    upperMethod,
    canonicalUri,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadSha256,
  ].join("\n");

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    "AWS4-HMAC-SHA256",
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join("\n");

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = hmacSha256(kSigning, stringToSign).toString("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const finalHeaders = {
    ...normalizedHeaders,
    authorization,
  };

  const url = `${parsedEndpoint.origin}${canonicalUri}${canonicalQuery ? `?${canonicalQuery}` : ""}`;
  return {
    url,
    headers: finalHeaders,
    authorization,
    signedHeaders,
    amzDate,
    credentialScope,
  };
}

/**
 * Tai object tu R2 ve file cuc bo bang stream de khong ton RAM.
 */
export async function downloadR2ObjectToFile({
  endpoint,
  bucket = DEFAULT_R2_BUCKET,
  key,
  destPath,
  accessKeyId,
  secretAccessKey,
  region = "auto",
  maxBytes = DEFAULT_MAX_DOWNLOAD_BYTES,
  signal,
  fetchImpl = fetch,
}) {
  assertSafeR2Key(key, { fieldName: "sourceKey" });
  await mkdir(dirname(destPath), { recursive: true });
  const signed = signS3Request({
    method: "GET",
    endpoint,
    bucket,
    key,
    accessKeyId,
    secretAccessKey,
    region,
  });

  const res = await fetchImpl(signed.url, {
    method: "GET",
    headers: signed.headers,
    redirect: "error",
    signal,
  });
  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => "");
    throw new Error(`R2 GET that bai (${res.status}) cho key ${key}: ${errText.slice(0, 300)}`);
  }

  const declaredLen = Number(res.headers.get("content-length"));
  if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
    await res.body.cancel().catch(() => {});
    throw new Error(`Kich thuoc tep R2 (${declaredLen} bytes) vuot gioi han ${maxBytes} bytes.`);
  }

  let received = 0;
  const webBody = res.body;
  const nodeStream = Readable.fromWeb(webBody);
  nodeStream.on("data", (chunk) => {
    received += chunk.length;
    if (received > maxBytes) {
      nodeStream.destroy(new Error(`Du lieu tai ve vuot gioi han ${maxBytes} bytes.`));
    }
  });
  await pipeline(nodeStream, createWriteStream(destPath));
  const info = await stat(destPath);
  return {
    destPath,
    bytesWritten: info.size,
    contentType: res.headers.get("content-type"),
  };
}

function waitMs(ms, signal) {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(Object.assign(new Error("Aborted"), { name: "AbortError" }));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolvePromise();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      rejectPromise(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

/**
 * Day file len R2 kem Content-Type chinh xac theo tung loai artifact (co retry khi 429/5xx).
 */
export async function uploadFileToR2({
  endpoint,
  bucket = DEFAULT_R2_BUCKET,
  key,
  filePath,
  contentType,
  cacheControl,
  accessKeyId,
  secretAccessKey,
  region = "auto",
  maxRetries = 3,
  retryBaseMs = 250,
  signal,
  fetchImpl = fetch,
}) {
  assertSafeR2Key(key, { fieldName: "uploadKey" });
  const fileStat = await stat(filePath);
  const resolvedContentType = inferR2ContentType(key, contentType);
  const resolvedCacheControl =
    typeof cacheControl === "string" && cacheControl.trim() ? cacheControl.trim() : null;
  const attempts = Math.max(1, Math.min(5, Number(maxRetries) || 1));

  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const requestHeaders = {
      "content-type": resolvedContentType,
      "content-length": String(fileStat.size),
    };
    if (resolvedCacheControl) {
      requestHeaders["cache-control"] = resolvedCacheControl;
    }

    const signed = signS3Request({
      method: "PUT",
      endpoint,
      bucket,
      key,
      headers: requestHeaders,
      payloadSha256: "UNSIGNED-PAYLOAD",
      accessKeyId,
      secretAccessKey,
      region,
    });

    const bodyStream = Readable.toWeb(createReadStream(filePath));
    try {
      const res = await fetchImpl(signed.url, {
        method: "PUT",
        headers: signed.headers,
        body: bodyStream,
        duplex: "half",
        redirect: "error",
        signal,
      });

      if (res.ok) {
        return {
          bucket,
          key,
          contentType: resolvedContentType,
          bytesUploaded: fileStat.size,
          etag: res.headers.get("etag"),
        };
      }

      const errText = await res.text().catch(() => "");
      lastError = new Error(`R2 PUT that bai (${res.status}) cho key ${key}: ${errText.slice(0, 300)}`);
      const retryable = res.status === 429 || res.status >= 500;
      if (!retryable || attempt === attempts) {
        throw lastError;
      }
    } catch (err) {
      if (signal?.aborted || err?.name === "AbortError") {
        throw err;
      }
      lastError = err;
      if (attempt === attempts) {
        throw lastError;
      }
    }

    await waitMs(retryBaseMs * Math.pow(2, attempt - 1), signal);
  }
  throw lastError;
}

/**
 * Ky payload worker gui ve backend (X-Worker-Timestamp / X-Worker-Signature).
 */
export function signWorkerPayload(timestampSec, rawBody, workerSharedSecret) {
  if (!workerSharedSecret) {
    throw new Error("Thieu WORKER_SHARED_SECRET de ky payload.");
  }
  const ts = String(timestampSec);
  const bodyStr = typeof rawBody === "string" ? rawBody : JSON.stringify(rawBody ?? "");
  const signature = createHmac("sha256", workerSharedSecret)
    .update(`${ts}.${bodyStr}`)
    .digest("hex");
  return {
    timestamp: ts,
    signature,
    headers: {
      "X-Worker-Timestamp": ts,
      "X-Worker-Signature": signature,
    },
  };
}
