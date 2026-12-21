"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";

import {
  AdBox,
  floatingAnchorStyle,
  ModalAdOverlay,
  SkinTakeoverPair,
} from "@/components/ads/AdOverlayChrome";
import { CreativeRenderer } from "@/components/ads/CreativeRenderer";
import {
  useSiteRuntime,
  type AdItem,
  type AdPlacementType,
} from "@/components/ads/SiteRuntimeProvider";
import { CloseIcon } from "@/components/ui/icons";
import { isAdminPagePath } from "@/lib/admin-auth";

export type SlotPlacementType =
  | Extract<
      AdPlacementType,
      "header_banner" | "sidebar_banner" | "watch_below_player" | "inline_section"
    >
  | "hero_native"
  | "topic_native"
  | "sponsor_row"
  | "card_corner"
  | "mid_leaderboard"
  | "mid_double"
  | "bottom_double"
  | "catfish_bottom";

interface AdSizeOverride {
  mobileWidthPx?: number | null;
  mobileHeightPx?: number | null;
  widthUnit?: "px" | "%";
  heightUnit?: "px" | "%";
  mobileWidthUnit?: "px" | "%";
  mobileHeightUnit?: "px" | "%";
}

const CATFISH_SESSION_PREFIX = "rapphim.catfish.dismissed.";

// Theo doi quyen so huu banner catfish co dinh de tranh render trung lap giua GlobalLayoutChrome va PlacementSlot.
let globalCatfishOwners = 0;
const catfishOwnerListeners = new Set<() => void>();

function notifyCatfishOwners() {
  catfishOwnerListeners.forEach((listener) => listener());
}

function subscribeCatfishOwner(listener: () => void): () => void {
  catfishOwnerListeners.add(listener);
  return () => {
    catfishOwnerListeners.delete(listener);
  };
}

function getCatfishOwnedSnapshot(): boolean {
  return globalCatfishOwners > 0;
}

function getCatfishServerSnapshot(): boolean {
  return false;
}

function isCatfishSessionDismissed(adId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(`${CATFISH_SESSION_PREFIX}${adId}`) === "1";
  } catch {
    return false;
  }
}

function markCatfishSessionDismissed(adId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(`${CATFISH_SESSION_PREFIX}${adId}`, "1");
  } catch {
    // Bo qua neu sessionStorage bi chan.
  }
}

function resolveOverrideStyle(
  ad: AdItem,
  isMobile: boolean,
  fallbackStyle?: CSSProperties,
): CSSProperties | undefined {
  const extra = ad as AdItem & AdSizeOverride;
  const rawWidth = isMobile && extra.mobileWidthPx ? extra.mobileWidthPx : ad.widthPx;
  const rawHeight = isMobile && extra.mobileHeightPx ? extra.mobileHeightPx : ad.heightPx;
  const widthUnit = (isMobile ? extra.mobileWidthUnit : extra.widthUnit) ?? "px";
  const heightUnit = (isMobile ? extra.mobileHeightUnit : extra.heightUnit) ?? "px";

  const next: CSSProperties = { ...(fallbackStyle ?? {}) };
  if (typeof rawWidth === "number" && Number.isFinite(rawWidth) && rawWidth > 0) {
    next.width = widthUnit === "%" ? `${Math.min(100, rawWidth)}%` : `${rawWidth}px`;
    next.maxWidth = "100%";
  }
  if (typeof rawHeight === "number" && Number.isFinite(rawHeight) && rawHeight > 0) {
    next.height = heightUnit === "%" ? `${Math.min(100, rawHeight)}%` : `${rawHeight}px`;
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

function CatfishStickyBanner({
  ad,
  isMobile,
  onDismiss,
  onTrack,
}: {
  ad: AdItem;
  isMobile: boolean;
  onDismiss: (ad: AdItem) => void;
  onTrack: (adId: string, evt: "impression" | "click") => void;
}) {
  const [hidden, setHidden] = useState(() => isCatfishSessionDismissed(ad.id));

  const handleClose = useCallback(() => {
    markCatfishSessionDismissed(ad.id);
    setHidden(true);
    onDismiss(ad);
  }, [ad, onDismiss]);

  const handleTrack = useCallback(
    (evt: "impression" | "click") => onTrack(ad.id, evt),
    [ad.id, onTrack],
  );

  if (hidden) return null;

  const boxStyle = resolveOverrideStyle(ad, isMobile, {
    width: "min(100%, 728px)",
    maxWidth: "100%",
  });

  return (
    <div
      data-no-popunder="true"
      data-catfish-slot="true"
      style={{
        zIndex: ad.zIndex ?? 45,
        paddingBottom: "max(6px, env(safe-area-inset-bottom))",
      }}
      className="pointer-events-none fixed inset-x-0 bottom-0 flex justify-center px-2 md:left-[72px]"
    >
      <div
        style={boxStyle}
        className="pointer-events-auto relative mx-auto flex max-w-full items-center justify-center overflow-hidden rounded-t-xl border border-b-0 border-border/70 bg-surface/95 shadow-2xl backdrop-blur-md"
      >
        <CreativeRenderer
          ad={{
            ...ad,
            widthPx: null,
            heightPx: ad.heightPx && ad.heightPx <= 120 ? ad.heightPx : null,
          }}
          isMobile={isMobile}
          compact
          onClick={() => handleTrack("click")}
        />
        <button
          type="button"
          onClick={handleClose}
          aria-label="Đóng quảng cáo"
          title="Đóng quảng cáo"
          className="absolute right-1.5 top-1.5 z-20 grid size-6 place-items-center rounded-full border border-white/25 bg-black/85 text-white shadow transition hover:bg-black hover:text-brand"
        >
          <CloseIcon width={12} height={12} />
        </button>
      </div>
    </div>
  );
}

/** Hien thi quang cao cho mot vi tri cu the (bao gom cac preset kieu RoPhim). */
export function PlacementSlot({
  placement,
  className = "",
}: {
  placement: SlotPlacementType;
  className?: string;
}) {
  const { getAds, isMobile, dismissAd, trackTelemetry } = useSiteRuntime();
  const catfishOwnedGlobally = useSyncExternalStore(
    subscribeCatfishOwner,
    getCatfishOwnedSnapshot,
    getCatfishServerSnapshot,
  );

  // An toan voi cac preset RoPhim chua duoc mo rong trong union goc ad-runtime.ts.
  const maxItems =
    placement === "sponsor_row"
      ? 5
      : placement === "mid_double" || placement === "bottom_double"
        ? 2
        : placement === "mid_leaderboard" || placement === "catfish_bottom" || placement === "card_corner"
          ? 1
          : 3;
  const ads = getAds(placement as AdPlacementType).slice(0, maxItems);
  if (ads.length === 0) return null;

  if (placement === "catfish_bottom") {
    if (catfishOwnedGlobally) return null;
    return (
      <CatfishStickyBanner
        key={ads[0].id}
        ad={ads[0]}
        isMobile={isMobile}
        onDismiss={dismissAd}
        onTrack={trackTelemetry}
      />
    );
  }

  if (placement === "sponsor_row") {
    return (
      <section
        aria-label="Đối tác tài trợ"
        className={`flex w-full max-w-full flex-wrap items-center justify-center gap-3 sm:gap-4 ${className}`}
      >
        {ads.map((ad) => {
          const tileStyle = resolveOverrideStyle(ad, isMobile, {
            width: isMobile ? "72px" : "108px",
            height: isMobile ? "72px" : "108px",
          });
          return (
            <div
              key={ad.id}
              style={tileStyle}
              className="relative shrink-0 overflow-hidden rounded-2xl border border-border/70 bg-surface/80 shadow-sm [&>div]:size-full [&_img]:size-full [&_img]:object-cover"
            >
              <AdBox
                ad={{ ...ad, widthPx: null, heightPx: null, allowClose: false }}
                isMobile={isMobile}
                compact
                onClose={() => dismissAd(ad)}
                onTrack={(evt) => trackTelemetry(ad.id, evt)}
              />
            </div>
          );
        })}
      </section>
    );
  }

  if (placement === "mid_leaderboard") {
    const ad = ads[0];
    const leaderStyle = resolveOverrideStyle(ad, isMobile, {
      width: "min(100%, 1000px)",
      maxWidth: "100%",
    });
    return (
      <div className={`flex w-full max-w-full justify-center overflow-hidden ${className}`}>
        <div style={leaderStyle} className="min-w-0 overflow-hidden rounded-xl">
          <AdBox
            key={ad.id}
            ad={ad}
            isMobile={isMobile}
            compact
            onClose={() => dismissAd(ad)}
            onTrack={(evt) => trackTelemetry(ad.id, evt)}
          />
        </div>
      </div>
    );
  }

  if (placement === "mid_double" || placement === "bottom_double") {
    return (
      <div
        className={`grid w-full max-w-full grid-cols-1 gap-3 overflow-hidden lg:grid-cols-2 lg:gap-4 ${className}`}
      >
        {ads.map((ad) => {
          const itemStyle = resolveOverrideStyle(ad, isMobile, {
            maxWidth: "100%",
          });
          return (
            <div
              key={ad.id}
              style={itemStyle}
              className="flex min-w-0 w-full max-w-full justify-center overflow-hidden rounded-xl [&>div]:w-full [&>div]:max-w-full [&_img]:w-full [&_img]:max-w-full"
            >
              <AdBox
                ad={{ ...ad, widthPx: null }}
                isMobile={isMobile}
                compact
                onClose={() => dismissAd(ad)}
                onTrack={(evt) => trackTelemetry(ad.id, evt)}
              />
            </div>
          );
        })}
      </div>
    );
  }

  if (placement === "card_corner") {
    const ad = ads[0];
    const badgeStyle = resolveOverrideStyle(ad, isMobile, {
      width: isMobile ? "72px" : "84px",
      height: isMobile ? "28px" : "34px",
    });
    return (
      <div
        style={badgeStyle}
        className={`max-w-full overflow-hidden rounded-md shadow-md [&_img]:size-full [&_img]:object-cover ${className}`}
      >
        <CreativeRenderer
          ad={{ ...ad, widthPx: null, heightPx: null, ctaText: "" }}
          isMobile={isMobile}
          compact
          onClick={() => trackTelemetry(ad.id, "click")}
        />
      </div>
    );
  }

  if (placement === "topic_native") {
    const ad = ads[0];
    const topicStyle = resolveOverrideStyle(ad, isMobile, {
      width: "min(100%, 300px)",
      maxWidth: "100%",
    });
    return (
      <div style={topicStyle} className={`overflow-hidden rounded-xl ${className}`}>
        <AdBox
          key={ad.id}
          ad={ad}
          isMobile={isMobile}
          compact
          onClose={() => dismissAd(ad)}
          onTrack={(evt) => trackTelemetry(ad.id, evt)}
        />
      </div>
    );
  }

  if (placement === "hero_native") {
    const ad = ads[0];
    const heroStyle = resolveOverrideStyle(ad, isMobile, {
      width: "100%",
      maxWidth: "100%",
      aspectRatio: isMobile ? "390 / 210" : "2160 / 1050",
    });
    return (
      <div style={heroStyle} className={`relative w-full overflow-hidden rounded-2xl ${className}`}>
        <AdBox
          key={ad.id}
          ad={{ ...ad, widthPx: null, heightPx: null }}
          isMobile={isMobile}
          onClose={() => dismissAd(ad)}
          onTrack={(evt) => trackTelemetry(ad.id, evt)}
        />
      </div>
    );
  }

  return (
    <div className={`w-full max-w-full space-y-3 overflow-hidden ${className}`}>
      {ads.map((ad) => (
        <AdBox
          key={ad.id}
          ad={ad}
          isMobile={isMobile}
          onClose={() => dismissAd(ad)}
          onTrack={(evt) => trackTelemetry(ad.id, evt)}
        />
      ))}
    </div>
  );
}

/** Hang quang cao xen ke giua cac section tren trang chu, chi dinh theo adId hoac fallback inline_section. */
export function InlineAdRow({ adId }: { adId?: string }) {
  const { adsEnabled, adsConfig, getAdById, getAds, isMobile, dismissAd, trackTelemetry } =
    useSiteRuntime();

  if (!adsEnabled || !adsConfig.masterEnabled) return null;
  const ad = adId ? getAdById(adId) : getAds("inline_section")[0];
  if (!ad) return null;

  return (
    <section aria-label={ad.title || "Nội dung tài trợ"} className="py-1">
      <AdBox
        key={ad.id}
        ad={ad}
        isMobile={isMobile}
        onClose={() => dismissAd(ad)}
        onTrack={(evt) => trackTelemetry(ad.id, evt)}
      />
    </section>
  );
}

/** Thanh thong bao dau trang & lop phu quang cao toan cuc (catfish, floating, popup, interstitial, skin, bao tri). */
export function GlobalLayoutChrome() {
  const pathname = usePathname() || "/";
  const isAdminRoute = isAdminPagePath(pathname);
  const { site, getAds, isMobile, dismissAd, trackTelemetry } = useSiteRuntime();
  const [noticeHidden, setNoticeHidden] = useState(false);
  const [interstitialPath, setInterstitialPath] = useState<string | null>(null);
  const initialPathRef = useRef(pathname);

  useEffect(() => {
    if (isAdminRoute) return;
    globalCatfishOwners += 1;
    notifyCatfishOwners();
    return () => {
      globalCatfishOwners = Math.max(0, globalCatfishOwners - 1);
      notifyCatfishOwners();
    };
  }, [isAdminRoute]);

  useEffect(() => {
    if (pathname === initialPathRef.current) return;
    const timer = window.setTimeout(() => {
      setInterstitialPath(pathname);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [pathname]);

  const catfish = getAds("catfish_bottom")[0];
  const floating = getAds("floating_corner")[0];
  const popup = getAds("popup_overlay")[0];
  const interstitial = interstitialPath === pathname ? getAds("interstitial")[0] : undefined;
  const skinAds = getAds("skin_takeover");

  const trackPopup = useCallback(
    (evt: "impression" | "click") => {
      if (popup) trackTelemetry(popup.id, evt);
    },
    [popup, trackTelemetry],
  );

  const trackInterstitial = useCallback(
    (evt: "impression" | "click") => {
      if (interstitial) trackTelemetry(interstitial.id, evt);
    },
    [interstitial, trackTelemetry],
  );

  if (isAdminRoute) return null;

  return (
    <>
      {site.maintenanceMode && (
        <div className="fixed inset-0 z-[150] grid place-items-center bg-canvas/95 px-6 text-center backdrop-blur-xl">
          <div className="max-w-md rounded-2xl border border-brand/35 bg-surface p-6 shadow-2xl">
            <p className="text-xs font-bold uppercase tracking-widest text-brand">{site.siteName}</p>
            <h2 className="mt-2 text-xl font-bold text-fg">Hệ thống đang bảo trì</h2>
            <p className="mt-2 text-sm text-muted">{site.maintenanceMessage}</p>
          </div>
        </div>
      )}

      {site.headerAnnouncementEnabled && site.headerAnnouncementText && !noticeHidden && (
        <div className="fixed left-1/2 top-3 z-30 flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-full border border-brand/40 bg-surface/90 px-4 py-1.5 text-xs text-fg shadow-xl backdrop-blur-xl md:left-[calc(50%+36px)]">
          {site.headerAnnouncementLink ? (
            <Link href={site.headerAnnouncementLink} className="truncate font-medium hover:text-brand">
              {site.headerAnnouncementText}
            </Link>
          ) : (
            <span className="truncate font-medium">{site.headerAnnouncementText}</span>
          )}
          <button
            type="button"
            onClick={() => setNoticeHidden(true)}
            aria-label="Ẩn thông báo"
            className="text-muted hover:text-fg"
          >
            <CloseIcon width={13} height={13} />
          </button>
        </div>
      )}

      <SkinTakeoverPair
        ads={skinAds}
        isMobile={isMobile}
        onClose={dismissAd}
        onTrack={trackTelemetry}
      />

      {popup && (
        <ModalAdOverlay
          key={`popup-${popup.id}`}
          ad={popup}
          isMobile={isMobile}
          defaultZIndex={120}
          onClose={() => dismissAd(popup)}
          onTrack={trackPopup}
        />
      )}

      {interstitial && !popup && (
        <ModalAdOverlay
          key={`interstitial-${interstitial.id}-${pathname}`}
          ad={interstitial}
          isMobile={isMobile}
          defaultZIndex={130}
          onClose={() => {
            dismissAd(interstitial);
            setInterstitialPath(null);
          }}
          onTrack={trackInterstitial}
        />
      )}

      {floating && (
        <div
          data-no-popunder="true"
          style={floatingAnchorStyle(floating, isMobile)}
          className="fixed w-[220px] sm:w-[280px]"
        >
          <AdBox
            key={floating.id}
            ad={floating}
            isMobile={isMobile}
            compact
            onClose={() => dismissAd(floating)}
            onTrack={(evt) => trackTelemetry(floating.id, evt)}
          />
        </div>
      )}

      {catfish && (
        <CatfishStickyBanner
          key={catfish.id}
          ad={catfish}
          isMobile={isMobile}
          onDismiss={dismissAd}
          onTrack={trackTelemetry}
        />
      )}
    </>
  );
}
