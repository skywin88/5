"use client";

import { useEffect, useState } from "react";

import {
  DEFAULT_PUBLIC_ADULT_CONFIG,
  normalizePublicAdultConfig,
  type PublicAdultConfig,
} from "@/lib/adult-gate";

const CACHE_TTL_MS = 30_000;

let cachedConfig: { value: PublicAdultConfig; expiresAt: number } | null = null;
let inFlightPromise: Promise<PublicAdultConfig> | null = null;

async function fetchPublicAdultConfigOnce(): Promise<PublicAdultConfig> {
  const now = Date.now();
  if (cachedConfig && now < cachedConfig.expiresAt) {
    return cachedConfig.value;
  }
  if (inFlightPromise) {
    return inFlightPromise;
  }

  inFlightPromise = (async () => {
    try {
      const res = await fetch("/api/adult/public-config", { cache: "no-store" });
      if (!res.ok) {
        return { ...DEFAULT_PUBLIC_ADULT_CONFIG };
      }
      const json = (await res.json().catch(() => null)) as { data?: unknown } | unknown;
      const raw =
        json && typeof json === "object" && "data" in json
          ? (json as { data?: unknown }).data
          : json;
      const normalized = normalizePublicAdultConfig(raw);
      cachedConfig = { value: normalized, expiresAt: Date.now() + CACHE_TTL_MS };
      return normalized;
    } catch {
      return { ...DEFAULT_PUBLIC_ADULT_CONFIG };
    } finally {
      inFlightPromise = null;
    }
  })();

  return inFlightPromise;
}

/** Doc cau hinh cong khai 18+ mot lan dung chung giua Sidebar va MobileBottomNav. */
export function usePublicAdultConfig(): PublicAdultConfig {
  const [config, setConfig] = useState<PublicAdultConfig>(DEFAULT_PUBLIC_ADULT_CONFIG);

  useEffect(() => {
    let cancelled = false;
    void fetchPublicAdultConfigOnce().then((next) => {
      if (!cancelled) {
        setConfig((prev) =>
          prev.enabled === next.enabled &&
          prev.neutralExitUrl === next.neutralExitUrl &&
          prev.quickExitEscEnabled === next.quickExitEscEnabled &&
          prev.rtaLabel === next.rtaLabel &&
          prev.adultPreviewEnabled === next.adultPreviewEnabled &&
          prev.adultPreviewDesktopEnabled === next.adultPreviewDesktopEnabled &&
          prev.adultPreviewMobileMode === next.adultPreviewMobileMode &&
          prev.adultPreviewTvEnabled === next.adultPreviewTvEnabled &&
          prev.adultPreviewHoverDelayMs === next.adultPreviewHoverDelayMs &&
          prev.adultPreviewLongPressMs === next.adultPreviewLongPressMs &&
          prev.adultPreviewProgressBar === next.adultPreviewProgressBar
            ? prev
            : next,
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return config;
}
