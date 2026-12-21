"use client";

import { usePathname, useSearchParams, useSelectedLayoutSegments } from "next/navigation";
import Script from "next/script";
import { Suspense, useEffect, useRef } from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { isAdminPagePath } from "@/lib/admin-auth";

const GA4_ID_PATTERN = /^G-[A-Z0-9]{4,20}$/;

type GtagWindow = Window & {
  dataLayer?: unknown[];
  gtag?: (...args: unknown[]) => void;
};

function ensureGtagQueue(win: GtagWindow): void {
  if (!Array.isArray(win.dataLayer)) {
    win.dataLayer = [];
  }
  if (typeof win.gtag !== "function") {
    win.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params
      win.dataLayer?.push(arguments);
    };
  }
}

function GoogleAnalyticsRouteTracker({ measurementId }: { measurementId: string }) {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const initializedIdRef = useRef<string | null>(null);
  const search = searchParams?.toString() ?? "";
  const pagePath = search ? `${pathname}?${search}` : pathname;

  useEffect(() => {
    const win = window as GtagWindow;
    ensureGtagQueue(win);
    if (initializedIdRef.current !== measurementId) {
      initializedIdRef.current = measurementId;
      win.gtag?.("js", new Date());
    }
    win.gtag?.("config", measurementId, { page_path: pagePath });
  }, [measurementId, pagePath]);

  return null;
}

/**
 * Nap Google Analytics 4 (gtag.js) cho trang cong khai khi Admin da cau hinh
 * gaMeasurementId hop le; tu dong bo qua trang quan tri.
 */
export function GoogleAnalyticsMount() {
  const runtime = useOptionalSiteRuntime();
  const pathname = usePathname() || "/";
  const segments = useSelectedLayoutSegments();
  const isAdminRoute = segments[0] === "(admin)" || isAdminPagePath(pathname);

  const rawId = (runtime?.gaMeasurementId ?? "").trim();
  const measurementId = !isAdminRoute && GA4_ID_PATTERN.test(rawId) ? rawId : null;

  if (!measurementId) {
    return null;
  }

  return (
    <>
      <Script
        id={`ga4-gtag-${measurementId}`}
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`}
        strategy="afterInteractive"
      />
      <Suspense fallback={null}>
        <GoogleAnalyticsRouteTracker measurementId={measurementId} />
      </Suspense>
    </>
  );
}
