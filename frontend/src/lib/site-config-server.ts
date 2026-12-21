import { cache } from "react";

import { maskPublicPayload } from "@/lib/opaque-url";
import { INTERNAL_API_BASE } from "@/lib/proxy-headers";
import {
  createDefaultSiteRuntime,
  parseSiteConfigPayload,
  type InitialSiteRuntime,
} from "@/lib/site-config-shared";

const SITE_CONFIG_TIMEOUT_MS = 3000;

/**
 * Nap cau hinh site/studio/overrides/notices ngay tren Server (SSR) voi cache: "no-store"
 * va React.cache() de deduplicate trong cung mot luot render SSR (RootLayout + Page).
 */
export const fetchServerSiteRuntime = cache(async function fetchServerSiteRuntime(
  timeoutMs = SITE_CONFIG_TIMEOUT_MS,
): Promise<InitialSiteRuntime> {
  const nowMs = Date.now();
  try {
    const response = await fetch(`${INTERNAL_API_BASE}/api/v1/site/config`, {
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) {
      return createDefaultSiteRuntime(nowMs);
    }
    const payload = (await response.json().catch(() => null)) as {
      data?: unknown;
    } | null;
    return parseSiteConfigPayload(maskPublicPayload(payload?.data), nowMs);
  } catch {
    return createDefaultSiteRuntime(nowMs);
  }
});
