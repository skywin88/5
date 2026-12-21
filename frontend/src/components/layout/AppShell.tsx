"use client";

import { usePathname, useSelectedLayoutSegments } from "next/navigation";
import { Suspense, type ReactNode } from "react";

import { GlobalLayoutChrome } from "@/components/ads/PlacementSlot";
import { SiteRuntimeProvider } from "@/components/ads/SiteRuntimeProvider";
import { GoogleAnalyticsMount } from "@/components/analytics/GoogleAnalyticsMount";
import { AudioPlayerProvider } from "@/components/audio/AudioPlayerProvider";
import { ViewerSessionProvider } from "@/components/auth/ViewerSessionProvider";
import { BackToTopButton } from "@/components/layout/BackToTopButton";
import { QuickSearchModal } from "@/components/layout/QuickSearchModal";
import { SeasonalEffectsOverlay } from "@/components/layout/SeasonalEffectsOverlay";
import { ShellProvider } from "@/components/layout/ShellContext";
import { Sidebar } from "@/components/layout/Sidebar";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { UnderAttackShield } from "@/components/layout/UnderAttackShield";
import { ViewerAlertsMount } from "@/components/layout/ViewerAlertsMount";
import { AntiDevToolsGuard } from "@/components/security/AntiDevToolsGuard";
import { TvDeviceBoot } from "@/components/tv/TvDeviceBoot";
import { isAdminPagePath } from "@/lib/admin-auth";
import { isAdultPath } from "@/lib/adult-gate";
import type { InitialSiteRuntime } from "@/lib/site-config-shared";
import type { Taxonomy } from "@/lib/types";

interface AppShellProps {
  categories: Taxonomy[];
  countries: Taxonomy[];
  initialRuntime?: InitialSiteRuntime;
  children: ReactNode;
}

/**
 * Khung ung dung OTT: bo thanh header dac kieu YouTube, dung thanh dieu huong
 * doc noi ben trai (icon rail 72px mo rong khi hover) va chua le an toan cho noi dung.
 * Tren /login va route nhom (admin) an hoan toan Sidebar cong khai,
 * quang cao, chan trang va le trai 72px de (admin)/layout.tsx tu quan ly workspace rieng.
 */
export function AppShell(props: AppShellProps) {
  const { children, initialRuntime } = props;
  const pathname = usePathname() || "/";
  const segments = useSelectedLayoutSegments();
  const isAuthGate = pathname === "/login" || pathname === "/tv" || pathname === "/tv-confirm";
  const isLandingGate = pathname === "/";
  const isBlockedGate = pathname === "/blocked";
  const isAdminRoute = segments[0] === "(admin)" || isAdminPagePath(pathname);
  const isAdultRoute = segments[0] === "(adult)" || isAdultPath(pathname);
  const showPublicChrome =
    !isAuthGate && !isLandingGate && !isAdminRoute && !isAdultRoute && !isBlockedGate;

  return (
    <ShellProvider>
      <ViewerSessionProvider>
        <SiteRuntimeProvider initialRuntime={initialRuntime}>
          <AudioPlayerProvider enabled={showPublicChrome}>
            <AntiDevToolsGuard enabled={!isAdminRoute && !isBlockedGate} />
            <TvDeviceBoot />
            <GoogleAnalyticsMount />
            {showPublicChrome && <Sidebar />}
            {!isAuthGate && !isAdminRoute && !isAdultRoute && !isBlockedGate && (
              <SeasonalEffectsOverlay />
            )}
            {showPublicChrome && <GlobalLayoutChrome />}
            {showPublicChrome && (
              <Suspense fallback={null}>
                <QuickSearchModal />
              </Suspense>
            )}
            <main
              className={
                showPublicChrome
                  ? `flex min-h-dvh w-full min-w-0 flex-col pb-0${pathname === "/" || pathname === "/phimhay" ? "" : " xl:px-[var(--ad-safe-x,0px)]"}`
                  : "min-h-dvh"
              }
            >
              {showPublicChrome ? (
                <>
                  <div className="min-w-0 w-full flex-1">{children}</div>
                  <SiteFooter />
                </>
              ) : (
                children
              )}
            </main>
            {(showPublicChrome || isAdultRoute) && <ViewerAlertsMount />}
            {showPublicChrome && <UnderAttackShield />}
            {showPublicChrome && <BackToTopButton />}
          </AudioPlayerProvider>
        </SiteRuntimeProvider>
      </ViewerSessionProvider>
    </ShellProvider>
  );
}
