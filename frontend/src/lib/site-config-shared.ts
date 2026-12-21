import {
  DEFAULT_ADS_CONFIG,
  DEFAULT_PLAYER_CONFIG,
  DEFAULT_SITE,
  normalizePlayerConfig,
  normalizeServerNodes,
  type AdsConfig,
  type MovieOverride,
  type PlayerInfraConfig,
  type ServerNodeConfig,
  type SiteConfig,
  type SystemNotice,
} from "@/lib/ad-runtime";
import { PUBLIC_DEFAULT_PROVIDER } from "@/lib/provider-alias";
import { DEFAULT_STUDIO, mergeStudioConfig, type StudioConfig } from "@/lib/studio-types";

export interface InitialSiteRuntime {
  fromBackend: boolean;
  serverNowMs: number;
  site: SiteConfig;
  studio: StudioConfig;
  adsConfig: AdsConfig;
  playerConfig: PlayerInfraConfig;
  serverNodes: ServerNodeConfig[];
  movieOverrides: Record<string, MovieOverride>;
  movieLogos: Record<string, string>;
  notices: SystemNotice[];
  configVersion: number;
  underAttackMode: boolean;
  antiDevToolsEnabled: boolean;
  gaMeasurementId: string;
}

export function createDefaultSiteRuntime(serverNowMs = 0): InitialSiteRuntime {
  return {
    fromBackend: false,
    serverNowMs,
    site: DEFAULT_SITE,
    studio: DEFAULT_STUDIO,
    adsConfig: DEFAULT_ADS_CONFIG,
    playerConfig: DEFAULT_PLAYER_CONFIG,
    serverNodes: [],
    movieOverrides: {},
    movieLogos: {},
    notices: [],
    configVersion: 0,
    underAttackMode: false,
    antiDevToolsEnabled: true,
    gaMeasurementId: "",
  };
}

/** Chuan hoa payload /api/v1/site/config dung chung cho ca SSR lan Client Runtime. */
export function parseSiteConfigPayload(
  rawData: unknown,
  serverNowMs = Date.now(),
): InitialSiteRuntime {
  if (!rawData || typeof rawData !== "object") {
    return createDefaultSiteRuntime(serverNowMs);
  }
  const data = rawData as Record<string, unknown>;
  const rawSite =
    data.site && typeof data.site === "object"
      ? (data.site as Partial<SiteConfig>)
      : undefined;
  const mergedSite: SiteConfig = rawSite ? { ...DEFAULT_SITE, ...rawSite } : DEFAULT_SITE;
  const rawName = (mergedSite.siteName ?? "").trim();
  const normalizedName =
    !rawName || /^(99\s*phim|rap\s*phim)$/i.test(rawName) ? DEFAULT_SITE.siteName : rawName;
  const rawFooter = (mergedSite.footerText ?? "").trim();
  const normalizedFooter = rawFooter
    ? rawFooter.replace(/99\s*phim|rap\s*phim/gi, "VuaPhim")
    : DEFAULT_SITE.footerText;
  const site: SiteConfig = {
    ...mergedSite,
    siteName: normalizedName,
    footerText: normalizedFooter,
    defaultBrowseProvider: mergedSite.defaultBrowseProvider?.trim() || PUBLIC_DEFAULT_PROVIDER,
  };
  const studio = mergeStudioConfig(
    data.studio as Partial<StudioConfig> | null | undefined,
    site,
  );
  const rawAds =
    data.ads && typeof data.ads === "object"
      ? (data.ads as Partial<AdsConfig>)
      : undefined;
  const adsConfig: AdsConfig = rawAds ? { ...DEFAULT_ADS_CONFIG, ...rawAds } : DEFAULT_ADS_CONFIG;
  const playerConfig = normalizePlayerConfig(data.playerConfig);
  const serverNodes = Array.isArray(data.serverNodes)
    ? normalizeServerNodes(data.serverNodes)
    : [];
  const rawMovieOverrides =
    data.movieOverrides && typeof data.movieOverrides === "object" && !Array.isArray(data.movieOverrides)
      ? (data.movieOverrides as Record<string, MovieOverride>)
      : {};
  const movieOverrides: Record<string, MovieOverride> = {};
  for (const [key, ov] of Object.entries(rawMovieOverrides)) {
    if (!ov || typeof ov !== "object") continue;
    const viewAspect =
      ov.viewAspect === "vertical" || ov.viewAspect === "landscape" || ov.viewAspect === "auto"
        ? ov.viewAspect
        : undefined;
    movieOverrides[key] = viewAspect ? { ...ov, viewAspect } : ov;
  }
  const rawMovieLogos =
    data.movieLogos && typeof data.movieLogos === "object" && !Array.isArray(data.movieLogos)
      ? (data.movieLogos as Record<string, unknown>)
      : {};
  const movieLogos: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawMovieLogos)) {
    if (typeof v === "string" && v.trim()) {
      movieLogos[k] = v.trim();
    }
  }
  const notices = Array.isArray(data.notices) ? (data.notices as SystemNotice[]) : [];
  const configVersion =
    typeof data.configVersion === "number" && Number.isFinite(data.configVersion)
      ? data.configVersion
      : 0;
  const gaMeasurementId =
    typeof data.gaMeasurementId === "string" ? data.gaMeasurementId.trim() : "";

  return {
    fromBackend: true,
    serverNowMs,
    site,
    studio,
    adsConfig,
    playerConfig,
    serverNodes,
    movieOverrides,
    movieLogos,
    notices,
    configVersion,
    underAttackMode: Boolean(data.underAttackMode),
    antiDevToolsEnabled: data.antiDevToolsEnabled !== false,
    gaMeasurementId,
  };
}
