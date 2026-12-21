"use client";

import { usePathname, useSelectedLayoutSegments } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";

import {
  DEFAULT_ADS_CONFIG,
  DEFAULT_PLAYER_CONFIG,
  DEFAULT_SITE,
  isAdCooldownActive,
  matchesAdScope,
  matchesIncludePaths,
  readHourlyTimestamps,
  recordHourlyImpression,
  setAdCooldownStamp,
  sortWeightedAds,
  type AdAnchorPosition,
  type AdAnimationPreset,
  type AdClosePosition,
  type AdItem,
  type AdMediaType,
  type AdPlacementType,
  type AdScope,
  type AdsConfig,
  type MovieOverride,
  type PlayerInfraConfig,
  type ServerNodeConfig,
  type SiteConfig,
  type SystemNotice,
} from "@/lib/ad-runtime";
import { isAdminPagePath } from "@/lib/admin-auth";
import { HERO_STANDARD_FADE_LAYOUT_PATCH } from "@/lib/hero-frame";
import {
  resolveThemePreviewSettings,
  type PreviewThemeExtras,
} from "@/lib/movie-preview-cache";
import {
  createDefaultSiteRuntime,
  parseSiteConfigPayload,
  type InitialSiteRuntime,
} from "@/lib/site-config-shared";
import {
  buildCustomSurfaceCssVars,
  CUSTOM_SURFACE_VAR_KEYS,
  DEFAULT_STUDIO as BASE_DEFAULT_STUDIO,
  isHexColor,
  type CardRadiusPreset,
  type CardStylePreset,
  type CardVariant,
  type FontPreset,
  type HeroDisplayMode,
  type HeroLockAspectRatio,
  type HeroSlideItem,
  type HeroStudioConfig,
  type HomeSectionConfig,
  type HomeSectionPool,
  type HomeSectionType,
  type NavFooterConfig,
  type StudioConfig as BaseStudioConfig,
  type ThemeStylingConfig as BaseThemeStylingConfig,
} from "@/lib/studio-types";

export type ThemeStylingConfig = BaseThemeStylingConfig & PreviewThemeExtras;
export type StudioConfig = Omit<BaseStudioConfig, "theme"> & {
  theme: ThemeStylingConfig;
};

export const DEFAULT_STUDIO: StudioConfig = {
  ...BASE_DEFAULT_STUDIO,
  hero: {
    ...BASE_DEFAULT_STUDIO.hero,
    ...HERO_STANDARD_FADE_LAYOUT_PATCH,
  },
  theme: {
    ...BASE_DEFAULT_STUDIO.theme,
    ...resolveThemePreviewSettings(BASE_DEFAULT_STUDIO.theme),
  },
};

function normalizeRuntimeStudio(raw: BaseStudioConfig): StudioConfig {
  return {
    ...raw,
    theme: {
      ...raw.theme,
      ...resolveThemePreviewSettings(raw.theme),
    },
  };
}

export {
  DEFAULT_ADS_CONFIG,
  DEFAULT_PLAYER_CONFIG,
  DEFAULT_SITE,
  type AdAnchorPosition,
  type AdAnimationPreset,
  type AdClosePosition,
  type AdItem,
  type AdMediaType,
  type AdPlacementType,
  type AdScope,
  type AdsConfig,
  type CardRadiusPreset,
  type CardStylePreset,
  type CardVariant,
  type FontPreset,
  type HeroDisplayMode,
  type HeroLockAspectRatio,
  type HeroSlideItem,
  type HeroStudioConfig,
  type HomeSectionConfig,
  type HomeSectionPool,
  type HomeSectionType,
  type MovieOverride,
  type NavFooterConfig,
  type PlayerInfraConfig,
  type ServerNodeConfig,
  type SiteConfig,
  type SystemNotice,
};

const SYNC_CHANNEL = "rapphim-live-sync";
const SYNC_STORAGE_KEY = "rapphim.live.version";
const THEME_STORAGE_KEY = "rapphim.theme";
const POPUNDER_TS_KEY = "rapphim.pu.ts";

const RADIUS_MAP: Record<CardRadiusPreset, string> = {
  sharp: "0.25rem",
  cinematic: "0.5rem",
  pill: "0.75rem",
};

/** Phat tin hieu de moi tab dang mo tu tai lai cau hinh va quang cao ngay lap tuc. */
export function broadcastLiveConfigSync(): void {
  const stamp = String(Date.now());
  try {
    localStorage.setItem(SYNC_STORAGE_KEY, stamp);
  } catch {
    // Bo qua neu trinh duyet chan storage.
  }
  if (typeof BroadcastChannel !== "undefined") {
    try {
      const ch = new BroadcastChannel(SYNC_CHANNEL);
      ch.postMessage(stamp);
      ch.close();
    } catch {
      // Bo qua neu BroadcastChannel khong ho tro.
    }
  }
}

export interface SiteRuntimeValue {
  site: SiteConfig;
  studio: StudioConfig;
  adsConfig: AdsConfig;
  playerConfig: PlayerInfraConfig;
  serverNodes: ServerNodeConfig[];
  placements: AdItem[];
  adsEnabled: boolean;
  isMobile: boolean;
  viewportReady: boolean;
  nowMs: number;
  movieOverrides: Record<string, MovieOverride>;
  movieLogos: Record<string, string>;
  notices: SystemNotice[];
  configVersion: number;
  underAttackMode: boolean;
  antiDevToolsEnabled: boolean;
  gaMeasurementId: string;
  getAds: (placement: AdPlacementType) => AdItem[];
  getAdById: (id: string) => AdItem | undefined;
  dismissAd: (ad: AdItem) => void;
  trackTelemetry: (adId: string, event: "impression" | "click") => void;
  refreshNow: () => void;
  syncConfigVersion: (serverVersion: number) => void;
}

const SiteRuntimeContext = createContext<SiteRuntimeValue | null>(null);

export function useSiteRuntime(): SiteRuntimeValue {
  const ctx = useContext(SiteRuntimeContext);
  if (!ctx) {
    throw new Error("useSiteRuntime must be used inside SiteRuntimeProvider");
  }
  return ctx;
}

export function useOptionalSiteRuntime(): SiteRuntimeValue | null {
  return useContext(SiteRuntimeContext);
}

export function SiteRuntimeProvider({
  children,
  initialRuntime,
}: {
  children: ReactNode;
  initialRuntime?: InitialSiteRuntime;
}) {
  const pathname = usePathname() || "/";
  const segments = useSelectedLayoutSegments();
  const isActualAdminRoute = segments[0] === "(admin)" || isAdminPagePath(pathname);
  const isAdminRoute = isActualAdminRoute || pathname === "/login";
  const { mode, vipActive, vipThemeEnabled, vipBgUrl, communityRole, gifAllowed, bgCrop } =
    useViewerSession();
  const isVipThemeActive = mode === "user" && vipActive && vipThemeEnabled && !isAdminRoute;
  const canUsePersonalBg =
    mode === "user" &&
    !isAdminRoute &&
    (isVipThemeActive ||
      ((communityRole === "mod" || gifAllowed) && Boolean(vipBgUrl?.trim())));
  const [failedBgUrl, setFailedBgUrl] = useState<string | null>(null);

  const seed = initialRuntime ?? createDefaultSiteRuntime();
  const [site, setSite] = useState<SiteConfig>(() => seed.site);
  const [studio, setStudio] = useState<StudioConfig>(() => normalizeRuntimeStudio(seed.studio));
  const [adsConfig, setAdsConfig] = useState<AdsConfig>(() => seed.adsConfig);
  const [playerConfig, setPlayerConfig] = useState<PlayerInfraConfig>(() => seed.playerConfig);
  const [serverNodes, setServerNodes] = useState<ServerNodeConfig[]>(() => seed.serverNodes);
  const [placements, setPlacements] = useState<AdItem[]>([]);
  const [adsEnabled, setAdsEnabled] = useState(true);
  const [movieOverrides, setMovieOverrides] = useState<Record<string, MovieOverride>>(
    () => seed.movieOverrides,
  );
  const [movieLogos, setMovieLogos] = useState<Record<string, string>>(() => seed.movieLogos);
  const [notices, setNotices] = useState<SystemNotice[]>(() => seed.notices);
  const [configVersion, setConfigVersion] = useState(() => seed.configVersion);
  const [underAttackMode, setUnderAttackMode] = useState(() => seed.underAttackMode);
  const [antiDevToolsEnabled, setAntiDevToolsEnabled] = useState(() => seed.antiDevToolsEnabled);
  const [gaMeasurementId, setGaMeasurementId] = useState(() => seed.gaMeasurementId);
  const [isMobile, setIsMobile] = useState(false);
  const [isXl, setIsXl] = useState(false);
  const [viewportReady, setViewportReady] = useState(false);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => new Set());
  const [hourlyCounts, setHourlyCounts] = useState<Record<string, number>>({});
  const [selectionSeed, setSelectionSeed] = useState(0.5);
  const [nowMs, setNowMs] = useState(() => seed.serverNowMs);
  const [tick, setTick] = useState(0);

  const trackedImpressions = useRef<Set<string>>(new Set());
  const loadedVersionRef = useRef(seed.configVersion);
  const hasServerSeedRef = useRef(seed.fromBackend);
  const lastFocusRefreshRef = useRef(0);

  const refreshNow = useCallback(() => {
    setTick((n) => n + 1);
  }, []);

  const syncConfigVersion = useCallback(
    (serverVersion: number) => {
      if (
        typeof serverVersion === "number" &&
        Number.isFinite(serverVersion) &&
        serverVersion > loadedVersionRef.current
      ) {
        loadedVersionRef.current = serverVersion;
        refreshNow();
      }
    },
    [refreshNow],
  );

  useEffect(() => {
    let rafId: number | null = null;
    let timerId: number | null = null;
    const checkViewport = () => {
      setIsMobile(window.innerWidth < 768);
      setIsXl(window.innerWidth >= 1280);
      setViewportReady(true);
    };
    checkViewport();
    const onResize = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        if (rafId !== null) cancelAnimationFrame(rafId);
        rafId = requestAnimationFrame(checkViewport);
      }, 150);
    };
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      window.removeEventListener("resize", onResize);
      if (timerId !== null) window.clearTimeout(timerId);
      if (rafId !== null) cancelAnimationFrame(rafId);
    };
  }, []);

  // Tai lai /api/site-config khi mount thieu SSR seed hoac khi co tin hieu dong bo (tick > 0).
  useEffect(() => {
    if (tick === 0 && hasServerSeedRef.current) return;
    let cancelled = false;

    async function loadSiteConfig() {
      try {
        const siteRes = await fetch("/api/site-config", { cache: "no-store" });
        if (cancelled || !siteRes.ok) return;
        const siteJson = await siteRes.json();
        const parsed = parseSiteConfigPayload(siteJson?.data, Date.now());
        if (cancelled || !parsed.fromBackend) return;

        hasServerSeedRef.current = true;
        setSite(parsed.site);
        setStudio(normalizeRuntimeStudio(parsed.studio));
        setAdsConfig(parsed.adsConfig);
        setPlayerConfig(parsed.playerConfig);
        setServerNodes(parsed.serverNodes);
        setMovieOverrides(parsed.movieOverrides);
        setMovieLogos(parsed.movieLogos);
        setNotices(parsed.notices);
        setUnderAttackMode(parsed.underAttackMode);
        setAntiDevToolsEnabled(parsed.antiDevToolsEnabled);
        setGaMeasurementId(parsed.gaMeasurementId);
        setNowMs(parsed.serverNowMs);

        const nextVersion = Math.max(loadedVersionRef.current, parsed.configVersion);
        if (nextVersion > 0) {
          loadedVersionRef.current = nextVersion;
          setConfigVersion(nextVersion);
        }
      } catch {
        // Giu trang thai an toan khi backend dang khoi dong lai.
      }
    }

    loadSiteConfig();
    return () => {
      cancelled = true;
    };
  }, [tick]);

  // Tai quang cao theo thiet bi va route sau khi da biet kich thuoc viewport that.
  useEffect(() => {
    if (!viewportReady || isAdminRoute) return;
    let cancelled = false;
    const device = isMobile ? "mobile" : "desktop";

    async function loadPlacements() {
      try {
        const adsRes = await fetch(
          `/api/layout/placements?device=${device}&path=${encodeURIComponent(pathname)}`,
          { cache: "no-store" },
        );
        if (cancelled || !adsRes.ok) return;

        const adsJson = await adsRes.json();
        const data = adsJson?.data;
        const list: AdItem[] = Array.isArray(data?.placements) ? data.placements : [];
        const currentTimeMs = Date.now();
        setAdsEnabled(Boolean(data?.enabled));
        setPlacements(list);
        const counts: Record<string, number> = {};
        for (const ad of list) {
          counts[ad.id] = readHourlyTimestamps(ad.id, currentTimeMs).length;
        }
        setHourlyCounts(counts);
        setSelectionSeed(Math.random());
        setNowMs(currentTimeMs);

        if (typeof data?.configVersion === "number" && Number.isFinite(data.configVersion)) {
          const serverVer = data.configVersion;
          if (serverVer > loadedVersionRef.current) {
            loadedVersionRef.current = serverVer;
            setConfigVersion(serverVer);
            // Neu phien ban server moi hon SSR/cache hien tai, keo lai /api/site-config ngay.
            refreshNow();
          }
        }
      } catch {
        // Giu trang thai an toan khi backend dang khoi dong lai.
      }
    }

    loadPlacements();
    return () => {
      cancelled = true;
    };
  }, [viewportReady, pathname, isAdminRoute, isMobile, tick, refreshNow]);

  // Tach biet anh nen VIP/Mod rieng va anh nen toan Website do Admin cau hinh.
  const trimmedVipBg = canUsePersonalBg ? (vipBgUrl ?? "").trim() : "";
  const trimmedSiteBg =
    !isAdminRoute && studio.theme.siteBackgroundEnabled
      ? (studio.theme.siteBackgroundUrl ?? "").trim()
      : "";
  const hasVipBg = Boolean(trimmedVipBg) && failedBgUrl !== trimmedVipBg;
  const hasSiteBg = !hasVipBg && Boolean(trimmedSiteBg) && failedBgUrl !== trimmedSiteBg;
  const activeBgUrl = hasVipBg ? trimmedVipBg : hasSiteBg ? trimmedSiteBg : "";

  useEffect(() => {
    queueMicrotask(() => {
      setFailedBgUrl((prev) => (prev === null ? prev : null));
    });
  }, [trimmedVipBg, trimmedSiteBg]);

  const activeBgStyle = useMemo<CSSProperties | undefined>(() => {
    if (!hasVipBg) return undefined;
    const x = Number.isFinite(bgCrop.x) ? Math.min(100, Math.max(0, bgCrop.x)) : 50;
    const y = Number.isFinite(bgCrop.y) ? Math.min(100, Math.max(0, bgCrop.y)) : 50;
    const scale = Number.isFinite(bgCrop.scale) ? Math.min(5, Math.max(1, bgCrop.scale)) : 1;
    if (x === 50 && y === 50 && scale === 1) return undefined;
    return {
      objectPosition: `${x}% ${y}%`,
      transform: `scale(${scale})`,
      transformOrigin: `${x}% ${y}%`,
    };
  }, [hasVipBg, bgCrop.x, bgCrop.y, bgCrop.scale]);

  // Ap mau thuong hieu (toi/sang rieng biet hoac vien vang VIP), giao dien skin, bo goc the, font va giao dien mac dinh.
  const isMidnightSkin = studio.theme.uiSkinMode === "midnight_slate";

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("vip-has-bg", hasVipBg);
    root.classList.toggle("site-has-bg", hasSiteBg);
    root.classList.toggle("skin-midnight-slate", isMidnightSkin);
  }, [hasVipBg, hasSiteBg, isMidnightSkin]);

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("vip-theme", isVipThemeActive);
    window.dispatchEvent(new CustomEvent("rapphim:vip-theme", { detail: isVipThemeActive }));

    const applyBrandVars = () => {
      const isLight = root.classList.contains("light");
      const rawDarkBrand = isHexColor(studio.theme.brandColor)
        ? studio.theme.brandColor
        : isHexColor(site.brandColor)
          ? site.brandColor
          : DEFAULT_STUDIO.theme.brandColor;
      const darkBrand =
        isMidnightSkin && rawDarkBrand.toLowerCase() === "#c9a45c"
          ? "#FFD875"
          : rawDarkBrand;
      const lightBrand = isHexColor(studio.theme.lightBrandColor)
        ? studio.theme.lightBrandColor
        : darkBrand;
      const activeBrand = isLight ? lightBrand : darkBrand;
      root.style.setProperty("--brand", activeBrand);
      root.style.setProperty("--chip-active", activeBrand);

      if (isLight) {
        for (const key of CUSTOM_SURFACE_VAR_KEYS) {
          root.style.removeProperty(key);
        }
        return;
      }
      const customVars = buildCustomSurfaceCssVars(studio.theme, hasSiteBg || hasVipBg);
      for (const key of CUSTOM_SURFACE_VAR_KEYS) {
        const nextVal = customVars[key];
        if (nextVal) {
          root.style.setProperty(key, nextVal);
        } else {
          root.style.removeProperty(key);
        }
      }
    };

    root.style.setProperty(
      "--ux-radius-card",
      RADIUS_MAP[studio.theme.borderRadiusPreset] ?? "0.5rem",
    );
    root.dataset.font = studio.theme.fontPreset;

    const defaultTheme = studio.theme.defaultTheme || site.defaultTheme;
    window.dispatchEvent(new CustomEvent("rapphim:default-theme", { detail: defaultTheme }));
    try {
      if (window.localStorage.getItem(THEME_STORAGE_KEY) === null) {
        root.classList.toggle("light", defaultTheme === "light");
      }
    } catch {
      // Bo qua neu storage bi chan.
    }

    applyBrandVars();

    // Cap nhat tat ca link icon theo tai khoan VIP (/brand/brand-vip.png) hoac avatar thuong (/icon.png / custom).
    const isVipAccount = mode === "user" && vipActive && !isAdminRoute;
    const customFavicon = (site.faviconUrl || "").trim();
    const iconHref = isVipAccount ? "/brand/brand-vip.png" : customFavicon || "/icon.png";
    const iconType = iconHref.endsWith(".ico")
      ? "image/x-icon"
      : iconHref.endsWith(".svg")
        ? "image/svg+xml"
        : iconHref.endsWith(".jpg") || iconHref.endsWith(".jpeg")
          ? "image/jpeg"
          : "image/png";

    const existingIcons = document.querySelectorAll<HTMLLinkElement>(
      "link[rel='icon'], link[rel='shortcut icon']",
    );
    if (existingIcons.length > 0) {
      existingIcons.forEach((link) => {
        if (link.getAttribute("href") !== iconHref) {
          link.href = iconHref;
        }
        if (link.type !== iconType) {
          link.type = iconType;
        }
        link.removeAttribute("sizes");
      });
    } else {
      const link = document.createElement("link");
      link.rel = "icon";
      link.type = iconType;
      link.href = iconHref;
      document.head.appendChild(link);
    }

    const appleIconHref = isVipAccount ? "/brand/brand-vip.png" : customFavicon || "/apple-icon.png";
    let appleLink = document.querySelector<HTMLLinkElement>("link[rel='apple-touch-icon']");
    if (!appleLink) {
      appleLink = document.createElement("link");
      appleLink.rel = "apple-touch-icon";
      document.head.appendChild(appleLink);
    }
    if (appleLink.getAttribute("href") !== appleIconHref) {
      appleLink.href = appleIconHref;
    }

    const observer = new MutationObserver(applyBrandVars);
    observer.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => observer.disconnect();
  }, [
    isVipThemeActive,
    isMidnightSkin,
    hasSiteBg,
    hasVipBg,
    mode,
    vipActive,
    isAdminRoute,
    studio.theme,
    site.brandColor,
    site.defaultTheme,
    site.faviconUrl,
    site.logoUrl,
  ]);

  // Lang nghe BroadcastChannel + storage + focus (bo qua refresh khi dang xem phim/TV < 15 phut) + rapphim:config-sync.
  useEffect(() => {
    if (lastFocusRefreshRef.current === 0) {
      lastFocusRefreshRef.current = Date.now();
    }
    const onFocus = () => {
      const currentPath =
        typeof window !== "undefined" ? window.location.pathname : "";
      const isWatchPath =
        currentPath.startsWith("/xem-phim/") ||
        currentPath === "/truyen-hinh" ||
        currentPath.startsWith("/truyen-hinh/");
      const minIntervalMs = isWatchPath ? 15 * 60_000 : 60_000;
      const now = Date.now();
      if (now - lastFocusRefreshRef.current < minIntervalMs) return;
      lastFocusRefreshRef.current = now;
      refreshNow();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === SYNC_STORAGE_KEY) refreshNow();
    };
    const onConfigSync = (event: Event) => {
      const customEvent = event as CustomEvent<unknown>;
      const detail = customEvent.detail;
      if (typeof detail === "number") {
        syncConfigVersion(detail);
      } else if (
        typeof detail === "object" &&
        detail !== null &&
        typeof (detail as { configVersion?: unknown }).configVersion === "number"
      ) {
        syncConfigVersion((detail as { configVersion: number }).configVersion);
      } else {
        refreshNow();
      }
    };

    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    window.addEventListener("rapphim:config-sync", onConfigSync);

    let channel: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        channel = new BroadcastChannel(SYNC_CHANNEL);
        channel.onmessage = () => refreshNow();
      } catch {
        channel = null;
      }
    }

    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("rapphim:config-sync", onConfigSync);
      channel?.close();
    };
  }, [refreshNow, syncConfigVersion]);

  const dismissAd = useCallback((ad: AdItem) => {
    setDismissedIds((prev) => {
      const next = new Set(prev);
      next.add(ad.id);
      return next;
    });
    setAdCooldownStamp(ad.id, ad.cooldownMinutes);
  }, []);

  const trackTelemetry = useCallback(
    (adId: string, event: "impression" | "click") => {
      if (event === "impression") {
        const key = `${pathname}::${adId}`;
        if (trackedImpressions.current.has(key)) return;
        trackedImpressions.current.add(key);
        recordHourlyImpression(adId, Date.now());
      }
      fetch("/api/layout/telemetry", {
        method: "POST",
        keepalive: true,
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: adId, t: event === "click" ? "c" : "imp" }),
      }).catch(() => undefined);
    },
    [pathname],
  );

  const isAdEligible = useCallback(
    (ad: AdItem): boolean => {
      if (!matchesAdScope(ad.scope, pathname)) return false;
      if (dismissedIds.has(ad.id)) return false;
      if (isAdCooldownActive(ad.id, ad.cooldownMinutes)) return false;
      if (!matchesIncludePaths(pathname, ad.includePaths)) return false;
      const cap = ad.maxImpressionsPerHour ?? 0;
      if (cap > 0 && (hourlyCounts[ad.id] ?? 0) >= cap) return false;
      return true;
    },
    [dismissedIds, pathname, hourlyCounts],
  );

  const getAds = useCallback(
    (placement: AdPlacementType): AdItem[] => {
      if (isAdminRoute || !adsEnabled || !adsConfig.masterEnabled) return [];
      const eligible = placements.filter(
        (ad) => ad.placement === placement && isAdEligible(ad),
      );
      return sortWeightedAds(eligible, selectionSeed);
    },
    [isAdminRoute, adsEnabled, adsConfig.masterEnabled, placements, isAdEligible, selectionSeed],
  );

  const getAdById = useCallback(
    (id: string): AdItem | undefined => {
      if (isAdminRoute || !adsEnabled || !adsConfig.masterEnabled || !id) return undefined;
      return placements.find((ad) => ad.id === id && isAdEligible(ad));
    },
    [isAdminRoute, adsEnabled, adsConfig.masterEnabled, placements, isAdEligible],
  );

  // Cap nhat bien CSS Safe-Zone khi co catfish hoac skin takeover dang mo.
  const hasCatfish = !isAdminRoute && getAds("catfish_bottom").length > 0;
  const hasSkinTakeover = !isAdminRoute && isXl && getAds("skin_takeover").length > 0;

  useEffect(() => {
    const style = document.documentElement.style;
    style.setProperty("--ad-safe-bottom", hasCatfish ? "84px" : "0px");
    style.setProperty("--ad-safe-x", hasSkinTakeover ? "140px" : "0px");
  }, [hasCatfish, hasSkinTakeover]);

  // Kich hoat Popunder khi duoc bat trong Admin (co cooldown chong spam).
  useEffect(() => {
    if (isAdminRoute || !adsEnabled || !adsConfig.popunderEnabled) return;
    const popunderAd = getAds("popunder")[0];
    const safePopunderUrl = (() => {
      const raw = popunderAd?.targetUrl?.trim();
      if (!raw) return null;
      if (raw.startsWith("/") && !raw.startsWith("//")) return raw;
      try {
        const parsed = new URL(raw);
        return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
      } catch {
        return null;
      }
    })();
    if (!popunderAd || !safePopunderUrl) return;

    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target || target.closest("[data-no-popunder='true']")) return;
      try {
        const last = Number(localStorage.getItem(POPUNDER_TS_KEY) ?? "0");
        if (Date.now() - last < adsConfig.popunderCooldownSec * 1000) return;
        localStorage.setItem(POPUNDER_TS_KEY, String(Date.now()));
        trackTelemetry(popunderAd.id, "impression");
        trackTelemetry(popunderAd.id, "click");
        window.open(safePopunderUrl, "_blank", "noopener,noreferrer");
      } catch {
        // Bo qua neu trinh duyet chan popup.
      }
    };

    window.addEventListener("click", onClick);
    return () => window.removeEventListener("click", onClick);
  }, [isAdminRoute, adsEnabled, adsConfig.popunderEnabled, adsConfig.popunderCooldownSec, getAds, trackTelemetry]);

  const value = useMemo<SiteRuntimeValue>(
    () => ({
      site,
      studio,
      adsConfig,
      playerConfig,
      serverNodes,
      placements,
      adsEnabled,
      isMobile,
      viewportReady,
      nowMs,
      movieOverrides,
      movieLogos,
      notices,
      configVersion,
      underAttackMode,
      antiDevToolsEnabled,
      gaMeasurementId,
      getAds,
      getAdById,
      dismissAd,
      trackTelemetry,
      refreshNow,
      syncConfigVersion,
    }),
    [
      site,
      studio,
      adsConfig,
      playerConfig,
      serverNodes,
      placements,
      adsEnabled,
      isMobile,
      viewportReady,
      nowMs,
      movieOverrides,
      movieLogos,
      notices,
      configVersion,
      underAttackMode,
      antiDevToolsEnabled,
      gaMeasurementId,
      getAds,
      getAdById,
      dismissAd,
      trackTelemetry,
      refreshNow,
      syncConfigVersion,
    ],
  );

  return (
    <SiteRuntimeContext.Provider value={value}>
      {activeBgUrl && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 -z-10 h-[100lvh] w-screen overflow-hidden select-none"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={activeBgUrl}
            alt=""
            onError={() => setFailedBgUrl(activeBgUrl)}
            style={activeBgStyle}
            className="size-full object-cover object-center opacity-80 brightness-[1.06] contrast-[1.02]"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                "linear-gradient(180deg, rgba(4, 5, 8, 0.20) 0%, rgba(4, 5, 8, 0.30) 55%, rgba(4, 5, 8, 0.48) 100%)",
            }}
          />
        </div>
      )}
      {children}
    </SiteRuntimeContext.Provider>
  );
}
