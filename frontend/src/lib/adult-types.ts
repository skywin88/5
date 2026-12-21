// Dinh nghia kieu du lieu dung chung cho phan he Phim 18+ (/phim18 va Admin).
import type { NameTier } from "./name-tier";

export type AdultVideoType = "REELS" | "MOVIE_18" | "HENTAI";
export type AdultUserVideoType = "REELS" | "MOVIE_18";
export type AdultVideoVisibility = "PUBLIC" | "PRIVATE_AGE_18";
export type AdultPreviewStatus = "NONE" | "QUEUED" | "PROCESSING" | "READY" | "FAILED";
export type AdultPreviewMobileMode = "viewport" | "longpress" | "glide" | "off";

export type AdultVideoStatus =
  | "DRAFT"
  | "PROCESSING"
  | "PENDING_REVIEW"
  | "CHANGES_REQUESTED"
  | "PUBLISHED"
  | "REJECTED"
  | "HIDDEN";

export type UploaderVerifyStatus = "none" | "pending" | "approved" | "rejected" | "revoked";
export type UploaderKycStatus = UploaderVerifyStatus;

export interface AdultCategory {
  slug: string;
  name: string;
  description: string;
  sortOrder: number;
  enabled: boolean;
  scopeType?: string;
  createdAt?: string;
}

export interface AdultConsentDeclaration {
  allParticipantsAdult: boolean;
  noProhibitedContent: boolean;
  copyrightAuthorized: boolean;
  legalResponsibilityAccepted: boolean;
}

export interface AdultVideoItem {
  id: number | string;
  slug: string;
  type: AdultVideoType;
  title: string;
  description: string;
  categorySlug: string | null;
  tags: string[];
  uploaderUserId: string | null;
  uploaderName?: string | null;
  uploaderHandle?: string | null;
  uploaderAvatarUrl?: string | null;
  uploaderNameTier?: NameTier;
  uploaderVipActive?: boolean;
  uploaderCommunityRole?: string | null;
  trustedUploader?: boolean;
  sourceKind: string;
  status: AdultVideoStatus;
  visibility?: AdultVideoVisibility | string;
  durationSec: number;
  width: number;
  height: number;
  fileSizeBytes: number;
  sha256Hash: string | null;
  posterUrl: string;
  thumbUrl: string;
  previewUrl: string;
  previewWebmUrl?: string;
  previewStatus?: AdultPreviewStatus | string;
  previewDurationMs?: number;
  previewUpdatedAt?: string | null;
  hlsMasterUrl: string;
  episodes?: Array<{ slug: string; name: string; hlsUrl: string }>;
  rejectReason?: string | null;
  reviewNotes?: string | null;
  declaration?: Partial<AdultConsentDeclaration> | null;
  viewCount: number;
  likeCount: number;
  dislikeCount: number;
  commentCount: number;
  watchingCount?: number;
  isLiked?: boolean;
  isDisliked?: boolean;
  isFavorited?: boolean;
  progressSec?: number;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UploaderApplicationSummary {
  id: number | string;
  userId: string;
  email: string;
  fullName: string;
  status: UploaderVerifyStatus | string;
  trustedUploader: boolean;
  strikeCount?: number;
  reviewerActor?: string | null;
  rejectReason?: string | null;
  reviewedAt?: string | null;
  retentionPurgeAt?: string | null;
  kycPurgeAt?: string | null;
  createdAt: string;
  updatedAt: string;
  idDocUrl?: string | null;
  selfieUrl?: string | null;
}

export interface AdultAccountStatus {
  userId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  handle?: string | null;
  vipActive?: boolean;
  communityRole?: string | null;
  email?: string | null;
  emailVerified: boolean;
  dobOnFile: boolean;
  birthYear?: number | null;
  adultConfirmedAt?: string | null;
  uploaderStatus: UploaderVerifyStatus;
  trustedUploader: boolean;
  strikeCount?: number;
  approvedCategories?: string[];
  rejectReason?: string | null;
  application?: UploaderApplicationSummary | null;
}

export interface UploadPresignRequest {
  type: AdultUserVideoType;
  title: string;
  description: string;
  categorySlug: string;
  tags: string[];
  filename: string;
  mimeType: string;
  sizeBytes: number;
  durationSec?: number;
  posterFileName?: string;
  posterContentType?: string;
  visibility?: AdultVideoVisibility;
}

export interface UploadPresignPartUrl {
  partNumber: number;
  url: string;
}

export interface UploadPresignResponse {
  videoId: number | string;
  slug?: string;
  rawKey?: string;
  uploadId?: string;
  partSizeBytes?: number;
  presignedPartUrls?: UploadPresignPartUrl[];
  directUploadFallback?: boolean;
  uploadMode?: "r2_presigned" | "local_multipart";
  uploadUrl?: string | null;
  method?: string;
  headers?: Record<string, string>;
  r2Key?: string | null;
  posterUploadUrl?: string | null;
  posterHeaders?: Record<string, string>;
  posterR2Key?: string | null;
  multipartEndpoint?: string | null;
}

export interface AdultVideoDeclarationPayload {
  consentAdult18: boolean;
  consentParticipants: boolean;
  consentRights: boolean;
  consentTerms: boolean;
}

export interface AdultVideoSubmitPayload {
  title?: string;
  description?: string;
  categorySlug?: string;
  tags?: string[];
  r2Key?: string | null;
  posterR2Key?: string | null;
  posterUrl?: string | null;
  durationSec?: number;
  fileSizeBytes?: number;
  declaration?: AdultConsentDeclaration;
  visibility?: AdultVideoVisibility;
}

export interface AdultVideoUpdatePayload {
  title?: string;
  description?: string;
  categorySlug?: string;
  tags?: string[];
  declaration?: AdultConsentDeclaration;
  visibility?: AdultVideoVisibility;
}

export interface TakedownRequestPayload {
  contactEmail: string;
  targetUrl: string;
  reason: string;
  proofText: string;
  turnstileToken?: string;
}

export interface TakedownRequestItem {
  id: number | string;
  videoId?: number | string | null;
  contactEmail: string;
  requesterName?: string;
  requesterEmail?: string;
  targetUrl: string;
  claimType?: string;
  reason: string;
  proofText: string;
  evidenceUrl?: string;
  description?: string;
  status: string;
  handledBy?: string | null;
  handledAt?: string | null;
  createdAt: string;
}

export interface AdultContactInfo {
  signalUrl: string;
  signalHandle?: string;
  qrImageUrl?: string | null;
  qrEnabled?: boolean;
  email?: string | null;
  responseSla?: string;
  notice?: string;
}

export interface AdultInfraStatus {
  infraEnabled: boolean;
  postgresConnected: boolean;
  redisConnected: boolean;
  r2Configured: boolean;
  bucket: string;
}

export type AdultApprovalMode = "manual_all" | "trusted_skip";

export interface AdultSettings {
  enabled: boolean;
  reelsEnabled: boolean;
  moviesEnabled: boolean;
  hentaiEnabled: boolean;
  roomsEnabled: boolean;
  communityEnabled: boolean;
  leaderboardEnabled: boolean;
  nowWatchingEnabled: boolean;
  topTodayEnabled: boolean;
  dmEnabled: boolean;
  imagesEnabled: boolean;
  tvModeEnabled: boolean;
  quickExitEscEnabled: boolean;
  approvalMode: AdultApprovalMode;
  neutralExitUrl: string;
  gateCookieTtlDays: number;
  reviewEtaHours: string;
  kycRetentionDays: number;
  roomsMaxMembers: number;
  maxReelDurationSec: number;
  maxReelSizeMb: number;
  maxMovieDurationSec: number;
  maxMovieSizeMb: number;
  rankUploadWeight: number;
  rankViewWeight: number;
  rankLikeWeight: number;
  rankPenaltyWeight: number;
  hlsSegmentExt: "jpg" | "ts" | string;
  hlsSegmentSeconds: number;
  hlsTargetHeight: number;
  rpmVnd?: number;
  minPayoutVnd?: number;
  payoutEnabled?: boolean;
  payoutNotice?: string;
  r2AutoSyncEnabled?: boolean;
  r2SyncScheduleMode?: R2SyncScheduleMode | string;
  r2SyncHours?: string | number[];
  r2SyncIntervalMinutes?: number;
  allowPublicProfiles?: boolean;
  allowPublicBackgrounds?: boolean;
  socialFriendsEnabled?: boolean;
  socialDmEnabled?: boolean;
  enabledEwallets?: string[];
  banks?: BankChannel[];
  cryptoChannels?: CryptoChannel[];
  cryptoVndRate?: number;
  adultPreviewEnabled?: boolean;
  adultPreviewDesktopEnabled?: boolean;
  adultPreviewMobileMode?: AdultPreviewMobileMode;
  adultPreviewTvEnabled?: boolean;
  adultPreviewHoverDelayMs?: number;
  adultPreviewLongPressMs?: number;
  adultPreviewDurationSec?: number;
  adultPreviewMaxWidth?: number;
  adultPreviewReelMode?: boolean;
  adultPreviewGenerateWebm?: boolean;
  adultPreviewGenerateFromM3u8?: boolean;
  adultPreviewLocalFfmpegFallback?: boolean;
  adultPreviewProgressBar?: boolean;
}

export interface AdultPreviewBackfillStatus {
  running: boolean;
  stopRequested?: boolean;
  totalCandidates: number;
  enqueuedCount: number;
  skippedM3u8Count: number;
  skippedNoSourceCount: number;
  processedLocallyCount: number;
  failedCount: number;
  lastRunAt?: string | null;
  lastSummary?: string;
}

export interface BankChannel {
  id: string;
  name: string;
  code: string;
  enabled: boolean;
}

export interface CryptoChannel {
  id: string;
  label: string;
  coin: string;
  network: string;
  requiresUid: boolean;
  requiresAddress: boolean;
  requiresMemo: boolean;
  minVnd: number;
  feePct: number;
  enabled: boolean;
}

export interface PayoutChannelsConfig {
  enabledEwallets: string[];
  banks: BankChannel[];
  cryptoChannels: CryptoChannel[];
  cryptoVndRate: number;
}

export type PayoutChannelsPatch = Partial<PayoutChannelsConfig>;

export type AdultSettingsPatch = Partial<AdultSettings>;

export interface AdultDashboardStats {
  pendingVideos: number;
  processingVideos: number;
  publishedVideos: number;
  changesRequestedVideos?: number;
  pendingUploaders: number;
  approvedUploaders?: number;
  openReports: number;
  openTakedowns: number;
  blockedHashes: number;
  bannedTerms: number;
}

export interface BlockedHashItem {
  sha256Hash: string;
  reason: string;
  addedBy: string;
  createdAt: string;
}

export interface BannedTermItem {
  id: number | string;
  term: string;
  matchMode: "contains" | "exact" | "regex" | string;
  severity: "block" | "flag" | string;
  addedBy: string;
  createdAt: string;
}

export interface AdultReportItem {
  id: number | string;
  targetType: string;
  targetId: string;
  reporterUserId: string | null;
  reasonCode: string;
  detail: string;
  priority?: "critical" | "high" | "normal" | string;
  status: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export type R2SyncScheduleMode = "fixed_hours" | "interval";

export interface AdultR2ScheduleConfig {
  r2AutoSyncEnabled: boolean;
  r2SyncScheduleMode: R2SyncScheduleMode | string;
  r2SyncHours: number[];
  r2SyncIntervalMinutes: number;
  timezone?: string;
}

export interface R2ScanStatus {
  bucket?: string;
  prefixes: string[];
  scannedPrefixes?: string[];
  cronSchedule?: string;
  cronTimes?: string[];
  timezone?: string;
  r2AutoSyncEnabled?: boolean;
  r2SyncScheduleMode?: R2SyncScheduleMode | string;
  r2SyncHours?: number[];
  r2SyncIntervalMinutes?: number;
  running: boolean;
  lastRunAt: string | null;
  lastStatus: string;
  lastSummary: string;
  importedCount?: number;
  updatedCount?: number;
  skippedCount?: number;
}

export interface AdultAuditEntry {
  id?: number | string;
  at: string;
  action: string;
  target: string;
  actor: string;
  ok: boolean;
  detail: string | null;
}

export interface AdultRunbookStep {
  title: string;
  severity?: "critical" | "high" | "info" | string;
  description: string;
  actions: string[];
}

export interface AdultRunbookData {
  updatedAt?: string;
  contactNote?: string;
  steps: AdultRunbookStep[];
}

export interface AdultHubData {
  featured: AdultVideoItem[];
  nowWatching: AdultVideoItem[];
  topToday: AdultVideoItem[];
  reels: AdultVideoItem[];
  movies: AdultVideoItem[];
  hentai: AdultVideoItem[];
  latest: AdultVideoItem[];
  categories: AdultCategory[];
  flags?: Partial<AdultSettings>;
}

export interface AdultPageResult<T> {
  items: T[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
  nextCursor?: string | null;
}

export interface AdultPlaybackData {
  video: AdultVideoItem;
  streamUrl: string;
  currentEpisodeSlug?: string | null;
  expiresAt?: string | null;
  liked?: boolean;
  disliked?: boolean;
  favorited?: boolean;
  progressSec?: number;
  related?: AdultVideoItem[];
}

export interface AdultComment {
  id: string | number;
  userId: string;
  userName: string;
  userHandle?: string | null;
  avatarUrl?: string | null;
  nameTier?: NameTier;
  vipActive?: boolean;
  communityRole?: string | null;
  parentId?: string | number | null;
  content: string;
  likeCount: number;
  createdAt: string;
}

export interface AdultHistoryEntry {
  videoId: string | number;
  slug: string;
  title: string;
  type: AdultVideoType;
  posterUrl: string;
  thumbUrl: string;
  previewUrl?: string;
  durationSec: number;
  progressSec: number;
  watchedAt: string;
}

export interface AdultPinStatus {
  hasPin: boolean;
  unlocked: boolean;
  lockedUntil?: string | null;
}

export interface AdultLeaderboardEntry {
  rank: number;
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  nameTier: NameTier;
  uploadCount: number;
  viewCount: number;
  likeCount: number;
  score: number;
}

export interface AdultChannelProfile {
  userId: string;
  handle: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  nameTier: NameTier;
  trustedUploader: boolean;
  totalViews: number;
  totalLikes: number;
  videoCount: number;
  isFriend?: boolean;
  friendStatus?: string;
  videos: AdultVideoItem[];
}

export type AdultLedgerStatus = "PENDING" | "APPROVED" | "PAID" | "REJECTED" | string;
export type AdultPayoutMethod = "EWALLET" | "BANK" | "CRYPTO";

export interface AdultLedgerEntry {
  id: string | number;
  userId: string;
  uploaderName?: string;
  uploaderHandle?: string;
  period: string;
  views: number;
  amountVnd: number;
  status: AdultLedgerStatus;
  walletProvider?: string | null;
  accountNumber?: string | null;
  accountHolder?: string | null;
  payoutMethod?: AdultPayoutMethod | string;
  network?: string | null;
  coinSymbol?: string | null;
  memoTag?: string | null;
  cryptoVndRate?: number;
  estimatedCrypto?: number;
  txHash?: string | null;
  processedBy?: string | null;
  note?: string | null;
  adminNote?: string | null;
  reasonCode?: string | null;
  deltaPoints?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface AdultEarningsSummary {
  availableVnd: number;
  pendingVnd: number;
  paidVnd: number;
  totalEarnedVnd: number;
  minPayoutVnd: number;
  totalViews: number;
  rpmVnd: number;
  payoutEligible: boolean;
  payoutEnabled?: boolean;
  payoutNotice?: string | null;
  supportedWallets: string[];
  enabledEwallets: string[];
  banks: BankChannel[];
  cryptoChannels: CryptoChannel[];
  cryptoVndRate: number;
  entries: AdultLedgerEntry[];
  payoutEntries: AdultLedgerEntry[];
}

export interface AdultPayoutRequestPayload {
  amountVnd: number;
  walletProvider: string;
  accountNumber: string;
  accountHolder: string;
  note?: string;
  payoutMethod?: AdultPayoutMethod;
  providerCode?: string;
  network?: string;
  coinSymbol?: string;
  memoTag?: string;
}

export type CreatorAnalyticsRange = "today" | "7d" | "30d" | "365d";

export interface CreatorAnalyticsSeriesPoint {
  label: string;
  views: number;
  watchMinutes: number;
  tokens: number;
  likes: number;
  comments: number;
  subscribers: number;
}

export interface CreatorAnalyticsTopVideo {
  videoId: number | string;
  slug: string;
  title: string;
  type: AdultVideoType | string;
  visibility: string;
  views: number;
  watchMinutes: number;
  likes: number;
  comments: number;
  posterUrl: string;
}

export interface CreatorAnalyticsSubscriber {
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl: string;
  createdAt: string;
  vipActive?: boolean;
  communityRole?: string | null;
}

export interface CreatorAnalyticsView {
  range: CreatorAnalyticsRange | string;
  views: number;
  watchMinutes: number;
  tokens: number;
  likes: number;
  comments: number;
  subscribers: number;
  watchSeconds: number;
  currentSeries: CreatorAnalyticsSeriesPoint[];
  previousSeries: CreatorAnalyticsSeriesPoint[];
  topVideos: CreatorAnalyticsTopVideo[];
  recentSubscribers: CreatorAnalyticsSubscriber[];
}

export interface SocialMeProfile {
  userId: string;
  handle: string;
  displayName: string;
  avatarUrl?: string | null;
  bio?: string;
  country?: string;
  city?: string;
  gender?: string;
  relationshipStatus?: string;
  sexualOrientation?: string;
  dob?: string | null;
  adultVerified?: boolean;
  subscriberCount?: number;
}

export interface AdultLedgerAdminSummary {
  totalPendingVnd: number;
  totalApprovedVnd: number;
  totalPaidVnd: number;
  pendingCount: number;
}

export interface AdultCommunityPost {
  id: string | number;
  userId: string;
  authorName: string;
  authorHandle?: string | null;
  authorAvatarUrl?: string | null;
  nameTier?: NameTier;
  vipActive?: boolean;
  communityRole?: string | null;
  title?: string | null;
  content: string;
  images?: string[];
  likeCount: number;
  liked?: boolean;
  commentCount: number;
  roomCode?: string | null;
  status?: string;
  canDelete?: boolean;
  createdAt: string;
}

export interface AdultCommunityComment {
  id: string | number;
  postId: string | number;
  parentId?: string | number | null;
  userId: string;
  handle?: string | null;
  displayName: string;
  avatarUrl?: string | null;
  vipActive?: boolean;
  communityRole?: string | null;
  body: string;
  createdAt: string;
  status?: string;
  canDelete?: boolean;
}

export type AdultRoomPrivacy = "PUBLIC" | "FRIENDS" | "INVITE_ONLY";
export type AdultRoomControlMode = "host_only" | "everyone";
export type AdultRoomPlaybackAction =
  | "play"
  | "pause"
  | "seek"
  | "rate"
  | "anchor"
  | "change_video";

export interface AdultRoomMember {
  userId: string;
  handle?: string | null;
  displayName: string;
  avatarUrl?: string | null;
  host: boolean;
  nameTier?: NameTier;
  voiceActive?: boolean;
  voiceMuted?: boolean;
  muted?: boolean;
  online?: boolean;
}

export interface AdultRoomMessageRecord {
  id: number | string;
  roomCode: string;
  userId: string;
  displayName: string;
  body: string;
  createdAt: string;
  expiresAt: string;
  host?: boolean;
  nameTier?: NameTier;
}

export interface AdultRoomSnapshot {
  roomCode: string;
  scope: string;
  hostUserId: string;
  videoId: number;
  videoSlug: string;
  title: string;
  privacy: AdultRoomPrivacy | string;
  maxMembers: number;
  memberCount: number;
  videoAllowed: boolean;
  audioOnly: boolean;
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  members: AdultRoomMember[];
  recentChat: AdultRoomMessageRecord[];
  createdAt: string;
  updatedAt: string;
  controlMode: AdultRoomControlMode;
  voiceEnabled: boolean;
  stateVersion: number;
  stateUpdatedAtMs: number;
  serverNowMs: number;
}

export type AdultRoomSummary = Omit<AdultRoomSnapshot, "members" | "recentChat">;

export interface AdultRoomPlaybackEvent {
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  stateUpdatedAtMs: number;
  serverNowMs: number;
  stateVersion: number;
  action: AdultRoomPlaybackAction;
  actorUserId: string;
  actorName: string;
  videoId: number;
  videoSlug: string;
}

export interface AdultRoomPingEvent {
  stateVersion: number;
  playing: boolean;
  positionSec: number;
  playbackRate: number;
  stateUpdatedAtMs: number;
  serverNowMs: number;
}

export interface AdultRoomSettingsEvent {
  controlMode: AdultRoomControlMode;
  privacy: AdultRoomPrivacy | string;
  isPublic?: boolean;
  voiceEnabled: boolean;
  maxMembers: number;
  title: string;
  stateVersion: number;
  stateUpdatedAtMs: number;
  serverNowMs: number;
}

export interface AdultRoomVoiceSignalEvent {
  roomCode: string;
  fromUserId: string;
  targetUserId?: string | null;
  type: "offer" | "answer" | "ice" | "ice_batch";
  audioOnly: boolean;
  payload: unknown;
}
