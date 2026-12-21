import type {
  AdAnimationPreset,
  AdItem as RuntimeAdItem,
  AdMediaType,
  AdsConfig,
  MovieOverride,
  SiteConfig,
  SystemNotice,
} from "@/components/ads/SiteRuntimeProvider";
import type { AdStripConfig } from "@/lib/ad-strip-config";
import type { FavoriteEntry, HistoryEntry, SearchEntry } from "@/lib/library";
import type { PreviewMobilePopupMode, PreviewThemeExtras } from "@/lib/movie-preview-cache";
import type { AdminPermissions, AdminRole } from "@/lib/admin-auth";
import type {
  StudioConfig as BaseAdminStudioConfig,
  ThemeStylingConfig as BaseAdminThemeStylingConfig,
} from "./studio-types";

export type ThemeStylingConfig = BaseAdminThemeStylingConfig & PreviewThemeExtras;
export type StudioConfig = Omit<BaseAdminStudioConfig, "theme"> & {
  theme: ThemeStylingConfig;
};

export type {
  AdAnimationPreset,
  AdMediaType,
  AdsConfig,
  AdStripConfig,
  AdminPermissions,
  AdminRole,
  MovieOverride,
  PreviewMobilePopupMode,
  RuntimeAdItem,
  SiteConfig,
  SystemNotice,
};

export type AdminWorkspaceId =
  | "overview"
  | "studio"
  | "ads"
  | "movies"
  | "audio"
  | "streaming"
  | "rooms"
  | "users"
  | "adult"
  | "system";

export type OverviewSubTab = "overview" | "analytics";
export type StudioSubTab =
  | "hero"
  | "intro"
  | "top10"
  | "anime"
  | "short-drama"
  | "adult-hero"
  | "appearance"
  | "seasonal"
  | "layout"
  | "branding";
export type AdsSubTab = "all";
export type MoviesSubTab = "cms" | "short-dramas" | "overrides" | "logos";
export type AudioSubTab = "main";
export type StreamingSubTab = "nodes" | "sources" | "broken" | "player" | "hls" | "tv";
export type RoomsSubTab = "live-rooms" | "forum" | "comments" | "filters" | "reports" | "polls";
export type UsersSubTab =
  | "directory"
  | "monetization"
  | "ip-bans"
  | "support"
  | "warnings";
export type AdultSubTab =
  | "queue"
  | "videos"
  | "uploaders"
  | "safety"
  | "r2-sync"
  | "categories"
  | "social"
  | "settings"
  | "ledger"
  | "runbook";
export type SystemSubTab = "security" | "seo" | "firewall" | "ops" | "rbac" | "audit";

export type AdminAction = "view" | "create" | "edit" | "delete";

export interface AdminAuthUser {
  actor: string;
  displayName: string;
  role: AdminRole;
  permissions: AdminPermissions;
}

export interface AdminAuthState {
  loaded: boolean;
  authenticated: boolean;
  user: AdminAuthUser | null;
  needsSetup: boolean;
  tokenConfigured: boolean;
  hasStaffAccounts?: boolean;
  writable: boolean;
  adminSlug: string;
  sessionTtlHours?: number;
  ipWhitelistCount?: number;
}

export function hasAdminPerm(
  user: AdminAuthUser | null | undefined,
  moduleId: AdminWorkspaceId | string,
  action: AdminAction = "view",
): boolean {
  if (!user) return false;
  const list = user.permissions?.[moduleId];
  if (Array.isArray(list) && list.includes(action)) {
    return true;
  }
  return user.role === "super_admin" || user.role === "superadmin";
}

export function roleDisplayLabel(role: string | null | undefined): string {
  switch (role) {
    case "super_admin":
    case "superadmin":
      return "Super Admin";
    case "content_admin":
    case "admin":
      return "Quản trị Nội dung";
    case "ad_manager":
      return "Quản lý Quảng cáo";
    case "moderator":
      return "Điều phối viên";
    case "uploader":
    case "editor":
      return "Biên tập / Uploader";
    case "compliance":
      return "Kiểm duyệt Tuân thủ (18+ & Hồ sơ)";
    case "finance":
      return "Kế toán / Thù lao (18+)";
    default:
      return role || "Nhân sự";
  }
}

/** Dinh dang thoi luong da troi qua (vd "45 giay", "12 phut", "2 gio 10 phut", "3 ngay"). */
export function formatElapsedDuration(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "";
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return `${diffSec} giây`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin} phút`;
  const diffHours = Math.floor(diffMin / 60);
  const remMin = diffMin % 60;
  if (diffHours < 24) return remMin > 0 ? `${diffHours} giờ ${remMin} phút` : `${diffHours} giờ`;
  const diffDays = Math.floor(diffHours / 24);
  return `${diffDays} ngày`;
}

export interface SystemStatusData {
  providers: string[];
  builtInCount: number;
  customCount: number;
  customEnabledCount: number;
  tmdbConfigured: boolean;
  tmdbKeyShape: string;
  homelabConfigured: boolean;
  adminConfigured: boolean;
  turnstileConfigured?: boolean;
  turnstileEnabled?: boolean;
  turnstileSiteKeySet?: boolean;
  turnstileSecretSet?: boolean;
  googleConfigured?: boolean;
  gaMeasurementId?: string;
  gaMeasurementSet?: boolean;
  gaPropertySet?: boolean;
  gaServiceAccountSet?: boolean;
  gaRealtimeConfigured?: boolean;
}

export interface AdminSettingStatusEntry {
  set: boolean;
  source: "cms" | "env" | "none" | "default" | string;
  shape?: string;
}

export interface AdminSettingsStatusPayload {
  items: Record<string, AdminSettingStatusEntry>;
  writable: boolean;
}

export interface AuditEntry {
  at: string;
  action: string;
  target: string;
  actor: string;
  agent: string;
  ok: boolean;
  detail: string | null;
}

export interface UsersSummaryStats {
  totalUsers: number;
  verifiedCount: number;
  vipCount: number;
  activeVipCount: number;
  bannedCount: number;
  shadowbannedCount: number;
  onlineRecentCount: number;
  openTicketsCount: number;
  unreadSupportCount: number;
  blockedIpCount: number;
  warningCount: number;
}

export type BanStatus = "none" | "temporary" | "permanent" | "shadowban";
export type UserTier = "free" | "vip";
export type CommunityRole = "none" | "mod";
export type WarningSeverity = "info" | "warning" | "critical";

export interface AdminUserSummary {
  shortId: string;
  userId: string;
  email: string;
  name: string;
  color: string;
  verified: boolean;
  tier: UserTier;
  vipActive: boolean;
  vipExpiresAt: string | null;
  communityRole?: CommunityRole | string | null;
  gifAllowed?: boolean;
  banStatus: BanStatus;
  banReason: string;
  banExpiresAt: string | null;
  voiceBanExpiresAt?: string | null;
  voiceBanReason?: string | null;
  note: string;
  currentIp: string | null;
  currentGeo: string | null;
  currentDevice: string | null;
  lastSeenAt: string | null;
  createdAt: string;
  updatedAt: string;
  authProvider?: string;
  hasPassword?: boolean;
  preferredGenres?: string[];
  inferredGenres?: string[];
  effectiveGenres?: string[];
  personalityLabel?: string;
  onlineSinceAt?: string | null;
  watchingNow?: WatchingSnapshot | null;
  pendingIpAlert?: IpChangeNoticeView | null;
}

export interface WatchingSnapshot {
  title: string;
  episode?: string | null;
  kind?: string | null;
  slug?: string | null;
  provider?: string | null;
  updatedAt?: string | null;
}

export interface IpChangeNoticeView {
  previousIp?: string | null;
  currentIp?: string | null;
  currentGeo?: string | null;
  currentDevice?: string | null;
  detectedAt?: string | null;
}

export interface PersonaRules {
  autoInferFromHistory: boolean;
  mobileDefaultGenres: string[];
  desktopDefaultGenres: string[];
  nightDefaultGenres: string[];
  customBannerNote: string;
}

export interface PageMeta {
  page: number;
  limit: number;
  totalItems: number;
  totalPages: number;
}

export interface UserListPage {
  items: AdminUserSummary[];
  meta: PageMeta;
}

export interface IpHistoryEntry {
  ip: string;
  geo: string;
  device: string;
  os: string;
  browser: string;
  userAgent: string;
  seenAt: string;
}

export interface InteractionLog {
  id: string;
  action: string;
  detail: string;
  ip: string;
  at: string;
}

export interface ViewerLibrarySnapshot {
  favorites: FavoriteEntry[];
  history: HistoryEntry[];
  searches: SearchEntry[];
  positions: Record<string, number>;
  updatedAt: string | null;
}

export interface DirectWarning {
  id: string;
  targetShortId: string;
  title: string;
  message: string;
  severity: WarningSeverity;
  createdBy: string;
  createdAt: string;
  ackedByShortIds?: string[];
}

export interface SupportMessage {
  id: string;
  senderType: "viewer" | "admin" | string;
  senderName: string;
  content: string;
  createdAt: string;
}

export interface SupportTicketSummary {
  id: string;
  shortId: string;
  userId: string;
  userName: string;
  userEmail: string;
  subject: string;
  status: "open" | "replied" | "closed" | string;
  createdAt: string;
  updatedAt: string;
  unreadByAdmin: boolean;
  unreadByUser: boolean;
  messages: SupportMessage[];
}

export interface AdminUserDetail {
  user: AdminUserSummary;
  sessionMinEpoch: number;
  ipHistory: IpHistoryEntry[];
  interactionLogs: InteractionLog[];
  library: ViewerLibrarySnapshot;
  warnings: DirectWarning[];
  supportTickets: SupportTicketSummary[];
}

export interface UserPatchInput {
  verified?: boolean;
  tier?: UserTier;
  days?: number;
  vipExpiresAt?: string | null;
  clearVipExpiry?: boolean;
  communityRole?: CommunityRole;
  gifAllowed?: boolean;
  banStatus?: BanStatus;
  banReason?: string;
  banExpiresAt?: string | null;
  note?: string;
  name?: string;
  preferredGenres?: string[];
  personalityLabel?: string;
}

export interface IpBanRule {
  id: string;
  target: string;
  reason: string;
  createdBy: string;
  createdAt: string;
  expiresAt: string | null;
  userAgent?: string | null;
  lastPath?: string | null;
  source?: string | null;
  bannedAt?: string | null;
}

export interface AntiDevToolsStrikeEntry {
  target: string;
  strikes: number;
  lastReason?: string | null;
  lastPath?: string | null;
  userAgent?: string | null;
  updatedAt?: string | null;
  banned?: boolean;
}

export interface AntiDevToolsStatus {
  enabled?: boolean;
  maxStrikes?: number;
  whitelistIps?: string[];
  clientIp?: string | null;
  activeStrikeCount?: number;
  strikes?: AntiDevToolsStrikeEntry[];
}

export interface IpBanInput {
  target: string;
  reason?: string;
  expiresAt?: string | null;
}

export interface WarnInput {
  title?: string;
  message: string;
  severity?: WarningSeverity;
}

export interface AdminSupportReplyInput {
  ticketId?: string;
  message: string;
  status?: "replied" | "closed";
}

export type PermissionMatrix = Record<string, Record<string, boolean>>;

export interface StaffAccountView {
  id: string;
  username: string;
  displayName: string;
  role: string;
  legacyRole: string;
  enabled: boolean;
  customPermissions: PermissionMatrix | null;
  effectivePermissions: PermissionMatrix;
  createdAt: string;
}

export interface StaffSaveInput {
  id?: string;
  username: string;
  displayName?: string;
  role?: string;
  password?: string;
  enabled?: boolean;
  customPermissions?: PermissionMatrix | null;
}

export interface AdminSecurityConfig {
  adminSlug: string;
  ipWhitelist: string[];
  sessionTtlHours: number;
}

export interface RbacPayload {
  actor: string;
  currentRole: string;
  rolePermissions: Record<string, PermissionMatrix>;
  staff: StaffAccountView[];
  security: AdminSecurityConfig;
  modules: string[];
  actions: string[];
  roles: string[];
}

export interface CrawlStatus {
  autoSyncEnabled: boolean;
  intervalMinutes: number;
  pagesPerRun: number;
  lastRunAt: string | null;
  lastStatus: string;
  lastSummary: string;
}

export interface SearchMovieItem {
  slug: string;
  name: string;
  originName: string | null;
  posterUrl: string | null;
  thumbUrl?: string | null;
  year: number | null;
  provider: string;
}

export interface MovieOverrideInput {
  provider: string;
  slug: string;
  hidden: boolean;
  featured: boolean;
  badge: string;
  customTitle: string;
  customPoster: string;
  notice: string;
  tmdbId?: string;
  tmdbType?: string;
  customTitleLogo?: string;
  titleLogoMode?: "auto" | "custom" | "none";
  playerOverlayMode?: "inherit" | "show" | "hide";
  customBackupUrl?: string;
  viewAspect?: "auto" | "vertical" | "landscape";
}

export interface MovieLogoEntry {
  key: string;
  provider: string;
  slug: string;
  tmdbId: string;
  mediaType: string;
  logoUrl: string;
  sourceType: string;
  language: string;
  aspectRatio: number | null;
  status: "resolved" | "missing" | "error" | string;
  attempts: number;
  lastCrawledAt: string;
  updatedAt: string;
}

export interface LogoBackfillStatus {
  running: boolean;
  provider: string;
  maxPages: number;
  totalQueued: number;
  processed: number;
  resolved: number;
  missing: number;
  skipped: number;
  errors: number;
  lastSlug: string;
  lastMessage: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface MovieLogosBundle {
  items: MovieLogoEntry[];
  backfill: LogoBackfillStatus;
}

export type ArtworkSlotRole =
  | "backdrop"
  | "poster"
  | "logo"
  | "video"
  | "video_pc"
  | "video_mobile";

export interface ArtworkMovieHint {
  title?: string;
  originName?: string;
  year?: number | null;
  imdbId?: string | null;
  tmdbId?: string | null;
  tmdbType?: string | null;
}

export interface ArtworkCandidate {
  source: string;
  mediaType: string;
  id: string;
  imdbId: string | null;
  title: string;
  originalTitle: string | null;
  year: string | null;
  posterUrl: string | null;
  backdropUrl: string | null;
  overview: string | null;
}

export interface ArtworkAsset {
  type: "backdrop" | "poster" | "logo";
  previewUrl: string;
  fullUrl: string;
  filePath: string | null;
  width: number | null;
  height: number | null;
  aspectRatio: number | null;
  language: string | null;
  source: string;
}

export interface ArtworkGalleryResponse {
  source: string;
  tmdbConfigured: boolean;
  mediaType: string;
  id: string;
  imdbId: string;
  title: string;
  backdrops: ArtworkAsset[];
  posters: ArtworkAsset[];
  logos: ArtworkAsset[];
}

export type {
  AdAnchorPosition,
  AdClosePosition,
  AdInputPayload,
  AdItem,
  AdPlacementType,
  AnimeSchedulePin,
  AnimeSeasonCode,
  AnimeStudioConfig,
  FeaturedTop10Config,
  FrameCropConfig,
  HeroDisplayMode,
  HeroLockAspectRatio,
  HeroSlideItem,
  HeroStudioConfig,
  HomeSectionConfig,
  HomeSectionType,
  HomeSectionVariant,
  MediaAssetItem,
  MediaFolder,
  FallLeafStyle,
  NavFooterConfig,
  RainEffectStyle,
  RainThunderFrequency,
  SeasonalEffectMode,
  SeasonalFrostLevel,
  SeasonalIntensity,
  SeasonalTargetArea,
  ShortDramaStudioConfig,
  SpringEffectStyle,
  SummerSunLevel,
  StudioBundle,
  StudioRevision,
  ThemeBorderRadiusPreset,
  ThemeCardStyle,
  ThemeFontPreset,
  Top10PinItem,
} from "./studio-types";
