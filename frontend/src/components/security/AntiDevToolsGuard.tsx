"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { useOptionalSiteRuntime } from "@/components/ads/SiteRuntimeProvider";

declare global {
  interface Window {
    __RP_GUARD_CFG__?: {
      enabled?: boolean;
      pingUrl?: string;
      blockedPath?: string;
      alertGif?: string;
      muteConsole?: boolean;
    };
    __RP_GUARD_LOADED__?: boolean;
    __RP_GUARD_SYNC__?: (enabled: boolean) => void;
  }
}

interface AntiDevToolsGuardProps {
  enabled: boolean;
}

const GUARD_ENV_ENABLED =
  process.env.NEXT_PUBLIC_DISABLE_ANTI_DEVTOOLS !== "true";

function isRuntimeKillSwitchedOff(
  runtime: ReturnType<typeof useOptionalSiteRuntime>,
): boolean {
  if (!runtime) return false;
  const rt = runtime as unknown as Record<string, unknown>;
  if (rt.antiDevToolsEnabled === false) return true;
  const siteObj = rt.site as Record<string, unknown> | undefined;
  if (siteObj && siteObj.antiDevToolsEnabled === false) return true;
  return false;
}

/**
 * Dong bo trang thai bao ve chong DevTools theo route hien tai va Kill Switch tu backend,
 * dong thoi cung cap lop du phong <noscript> khi JavaScript bi tat.
 */
export function AntiDevToolsGuard({ enabled }: AntiDevToolsGuardProps) {
  const pathname = usePathname() || "/";
  const runtime = useOptionalSiteRuntime();
  const killSwitchedOff = isRuntimeKillSwitchedOff(runtime);
  const effectiveEnabled = enabled && GUARD_ENV_ENABLED && !killSwitchedOff;

  useEffect(() => {
    document.body.dataset.publicGuard = effectiveEnabled ? "1" : "0";
    window.__RP_GUARD_CFG__ = {
      ...(window.__RP_GUARD_CFG__ ?? {}),
      enabled: effectiveEnabled,
      pingUrl: "/api/telemetry/ping",
      blockedPath: "/blocked",
      alertGif: "/assets/alert.gif",
      muteConsole: true,
    };

    let cancelled = false;
    if (effectiveEnabled && !window.__RP_GUARD_LOADED__) {
      void import("@/generated/guard-obfuscated").then(({ OBFUSCATED_GUARD_SCRIPT }) => {
        if (cancelled || window.__RP_GUARD_LOADED__) return;
        const script = document.createElement("script");
        script.textContent = OBFUSCATED_GUARD_SCRIPT;
        document.head.appendChild(script);
        script.remove();
      });
      return () => {
        cancelled = true;
      };
    }

    window.__RP_GUARD_SYNC__?.(effectiveEnabled);
    return undefined;
  }, [effectiveEnabled, pathname]);

  if (!effectiveEnabled) return null;

  return (
    <noscript>
      <div
        role="alert"
        style={{
          position: "fixed",
          inset: 0,
          zIndex: 2147483647,
          display: "grid",
          placeItems: "center",
          padding: "24px",
          background: "#09090b",
          color: "#fafafa",
          textAlign: "center",
        }}
      >
        <div style={{ maxWidth: "420px" }}>
          <p style={{ fontSize: "20px", fontWeight: 700, marginBottom: "8px" }}>
            Vui lòng bật JavaScript để tiếp tục xem phim
          </p>
          <p style={{ fontSize: "14px", opacity: 0.8, lineHeight: 1.6 }}>
            Trình duyệt của bạn đang tắt JavaScript. Hãy bật lại JavaScript rồi tải lại trang.
          </p>
        </div>
      </div>
    </noscript>
  );
}
