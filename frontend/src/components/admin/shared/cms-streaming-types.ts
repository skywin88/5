import type { AdStripConfig, PageMeta } from "./admin-types";

// ------------------------------------------------------------------ Local Movie & Episode CMS

export type CmsMovieType = "single" | "series" | "tvshows" | "hoathinh";
export type CmsMovieStatus = "ongoing" | "completed";

export interface CmsTaxonomyItem {
  id: string;
  name: string;
  slug: string;
}

export interface CmsEpisodeItem {
  name: string;
  slug: string;
  filename: string;
  linkEmbed: string;
  linkM3u8: string;
}

export interface CmsEpisodeServer {
  serverName: string;
  episodes: CmsEpisodeItem[];
}

export interface CmsSubtitleItem {
  lang: string;
  label: string;
  url: string;
}

export interface CmsMovieSummary {
  id: string;
  slug: string;
  provider: string;
  name: string;
  originName: string;
  posterUrl: string;
  thumbUrl: string;
  year: number | null;
  type: CmsMovieType;
  status: CmsMovieStatus;
  quality: string;
  lang: string;
  time: string;
  episodeCurrent: string;
  episodeTotal: string;
  hidden: boolean;
  featured: boolean;
  badge: string;
  notice?: string;
  defaultServerIndex?: number;
  serverCount?: number;
  episodeCount?: number;
  subtitleCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface CmsMovieDetail {
  id: string;
  slug: string;
  provider: "cms" | string;
  name: string;
  originName: string;
  content: string;
  posterUrl: string;
  thumbUrl: string;
  trailerUrl: string;
  year: number | null;
  type: CmsMovieType;
  status: CmsMovieStatus;
  quality: string;
  lang: string;
  time: string;
  episodeCurrent: string;
  episodeTotal: string;
  actors: string[];
  directors: string[];
  categories: CmsTaxonomyItem[];
  countries: CmsTaxonomyItem[];
  servers: CmsEpisodeServer[];
  subtitles: CmsSubtitleItem[];
  hidden: boolean;
  featured: boolean;
  badge: string;
  notice: string;
  defaultServerIndex: number;
  createdAt?: string;
  updatedAt?: string;
}

export type CmsMovieInput = Omit<CmsMovieDetail, "id" | "createdAt" | "updatedAt"> & {
  id?: string;
};

export interface CmsMovieListPage {
  items: CmsMovieSummary[];
  meta: PageMeta;
}

// ------------------------------------------------------------------ Streaming Infra & Broken Links

export type ServerRegion = "all" | "vn" | "intl";
export type ServerHealthStatus = "unknown" | "healthy" | "degraded" | "down";

export interface ServerNodeConfig {
  code: string;
  label: string;
  enabled: boolean;
  priority: number;
  weight: number;
  region: ServerRegion;
  backupCode: string;
  healthStatus: ServerHealthStatus;
  lastLatencyMs: number | null;
  lastCheckedAt: string | null;
}

export type PlaybackRateOption = 0.75 | 1 | 1.25 | 1.5 | 2;
export type SeekStepOption = 5 | 10 | 15 | 30;
export type PreferredQualityOption = "auto" | "4k" | "1080p" | "720p" | "480p";

export interface PlayerInfraConfig {
  defaultPlaybackRate: PlaybackRateOption;
  defaultSeekStepSec: SeekStepOption;
  autoNextEpisode: boolean;
  autoSkipIntroSeconds: number;
  showQualityBadge: boolean;
  enableAudioBoost: boolean;
  preferredQuality: PreferredQualityOption;
  showTitleLogoOverlay?: boolean;
  titleOverlayIntroSeconds?: number;
  webIntroEnabled: boolean;
  webIntroUrl: string;
  webIntroMobileUrl: string;
  webIntroSkipAfterSec: number;
}

export type BrokenLinkStatus = "broken" | "resolved" | "ignored";

export interface BrokenLinkReport {
  id: string;
  provider: string;
  slug: string;
  movieName: string;
  serverName: string;
  episodeName: string;
  url: string;
  httpStatus: number | null;
  error: string;
  checkedAt: string;
  status: BrokenLinkStatus;
}

export interface StreamingOverviewResponse {
  nodes: ServerNodeConfig[];
  playerConfig: PlayerInfraConfig;
  brokenLinks: BrokenLinkReport[];
}

export interface ScanLinksInput {
  provider?: string;
  maxLinks?: number;
}

export interface ScanLinksResult {
  brokenLinks: BrokenLinkReport[];
  scannedCount?: number;
  brokenCount?: number;
}

// ------------------------------------------------------------------ Admin TV Channels

export interface AdminTvChannelItem {
  key: string;
  id: string;
  name: string;
  logo: string | null;
  group: string | null;
  url: string;
  hidden: boolean;
  probeStatus: "alive" | "dead" | "unknown" | string;
  probeReason: string;
  checkedAt: string | null;
}

export interface AdminTvChannelsBundle {
  total: number;
  visible: number;
  hidden: number;
  alive: number;
  dead: number;
  channels: AdminTvChannelItem[];
}

// ------------------------------------------------------------------ Defaults & Helpers

export const DEFAULT_PLAYER_INFRA_CONFIG: PlayerInfraConfig = {
  defaultPlaybackRate: 1,
  defaultSeekStepSec: 10,
  autoNextEpisode: true,
  autoSkipIntroSeconds: 0,
  showQualityBadge: true,
  enableAudioBoost: false,
  preferredQuality: "auto",
  showTitleLogoOverlay: true,
  titleOverlayIntroSeconds: 5,
  webIntroEnabled: false,
  webIntroUrl: "",
  webIntroMobileUrl: "",
  webIntroSkipAfterSec: 5,
};

export const PLAYBACK_RATE_OPTIONS: PlaybackRateOption[] = [0.75, 1, 1.25, 1.5, 2];
export const SEEK_STEP_OPTIONS: SeekStepOption[] = [5, 10, 15, 30];
export const QUALITY_OPTIONS: Array<{ value: PreferredQualityOption; label: string }> = [
  { value: "auto", label: "Tự động (Auto ABR)" },
  { value: "4k", label: "4K (2160p)" },
  { value: "1080p", label: "Full HD (1080p)" },
  { value: "720p", label: "HD (720p)" },
  { value: "480p", label: "SD (480p)" },
];

export const CMS_TYPE_OPTIONS: Array<{ value: CmsMovieType; label: string }> = [
  { value: "single", label: "Phim lẻ" },
  { value: "series", label: "Phim bộ" },
  { value: "tvshows", label: "TV Shows" },
  { value: "hoathinh", label: "Hoạt hình" },
];

export const PROVIDER_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "kkphim", label: "Server #1 (KKPhim)" },
  { value: "nguonc", label: "Server #2 (NguonC)" },
  { value: "vsmov", label: "Server #3 (Vsmov)" },
  { value: "homelab", label: "Server #4 (Homelab)" },
  { value: "cms", label: "Kho CMS Nội bộ" },
  { value: "phimngan", label: "Phim Ngắn (Short Drama)" },
];

export const CLIENT_DEFAULT_AD_STRIP_CONFIG: AdStripConfig = {
  enabled: true,
  profile: "auto",
  timeoutMs: 5500,
  maxManifestBytes: 2 * 1024 * 1024,
  maxAdGroupSeconds: 120,
  maxAdGroupSegments: 60,
  dominantRatio: 0.6,
  maxRemovedRatio: 0.45,
  blockedDomains: [],
  adKeywords: [],
  adUrlRegexes: [],
  convertHostMarkers: ["phim1280", "phimapi", "kkphim", "phimimg", "opstream", "streamc"],
  providerDisclosures: ["kkphim", "phimapi", "ophim", "nguonc", "streamc", "phimimg"],
};

export function createEmptyCmsMovie(): CmsMovieInput {
  return {
    slug: "",
    provider: "cms",
    name: "",
    originName: "",
    content: "",
    posterUrl: "",
    thumbUrl: "",
    trailerUrl: "",
    year: new Date().getFullYear(),
    type: "series",
    status: "ongoing",
    quality: "FHD",
    lang: "Vietsub",
    time: "45 phút/tập",
    episodeCurrent: "Tập 1",
    episodeTotal: "1",
    actors: [],
    directors: [],
    categories: [],
    countries: [],
    servers: [
      {
        serverName: "Vietsub #1",
        episodes: [{ name: "Tập 01", slug: "tap-01", filename: "", linkEmbed: "", linkM3u8: "" }],
      },
    ],
    subtitles: [],
    hidden: false,
    featured: false,
    badge: "",
    notice: "",
    defaultServerIndex: 0,
  };
}

export function slugifyVietnamese(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

// ------------------------------------------------------------------ Short Dramas Admin (v2)

export interface ShortDramaSourceView {
  id: string;
  name: string;
  baseUrl: string;
  cdnImage: string;
  enabled: boolean;
  builtIn: boolean;
  itemCount: number;
  hiddenCount: number;
  crawling: boolean;
  lastCrawledAtMs: number;
  lastError: string | null;
}

export interface ShortDramaAdminMovie {
  id: string;
  slug: string;
  name: string;
  originName: string;
  posterUrl: string | null;
  thumbUrl: string | null;
  year: number | null;
  lang: string | null;
  time: string | null;
  episodeCurrent: string | null;
  provider: string;
  categories?: Array<{ slug: string; name: string }>;
}

export interface ShortDramaAdminItem {
  movie: ShortDramaAdminMovie;
  hidden: boolean;
}

export interface ShortDramaAdminPage {
  items: ShortDramaAdminItem[];
  meta: PageMeta;
}
