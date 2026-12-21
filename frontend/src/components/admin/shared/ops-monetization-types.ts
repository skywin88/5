// Dinh nghia kieu du lieu khop 100% voi Backend Phase 5A (Analytics, Monetization va Ops).

export type AnalyticsPeriod = "14d" | "7d" | "1d";

export interface AnalyticsCcu {
  liveRooms: number;
  roomViewers: number;
  onlineRecentUsers: number;
  estimatedCcu: number;
}

export interface AnalyticsSystemHealth {
  heapUsedMb: number;
  heapMaxMb: number;
  heapUsedBytes: number;
  heapMaxBytes: number;
  heapPercent: number;
  threadCount: number;
  uptimeSec: number;
  availableProcessors: number;
}

export interface AnalyticsUserCounts {
  totalUsers: number;
  verifiedCount: number;
  activeVipCount: number;
  onlineRecentCount: number;
  unreadSupportCount: number;
  bannedCount: number;
}

export interface AnalyticsCatalogCounts {
  cmsMovies: number;
  movieOverrides: number;
  brokenLinks: number;
  enabledNodes: number;
  totalNodes: number;
}

export interface AnalyticsDailyPoint {
  date: string;
  visits: number;
  movieViews: number;
}

export interface AnalyticsTopMovie {
  provider: string;
  slug: string;
  name: string;
  periodViews: number;
  totalViews: number;
}

export interface AnalyticsDevices {
  desktop: number;
  mobile: number;
  tablet: number;
  other: number;
}

export interface AnalyticsReferrer {
  domain: string;
  count: number;
}

export interface AnalyticsTopAd {
  id: string;
  title: string;
  placement: string;
  impressions: number;
  clicks: number;
  ctrPercent: number;
  active: boolean;
}

export interface AnalyticsAdPerformance {
  totalAds: number;
  activeAds: number;
  totalImpressions: number;
  totalClicks: number;
  ctrPercent: number;
  topAds: AnalyticsTopAd[];
}

export interface Ga4RealtimeSnapshot {
  configured: boolean;
  measurementId?: string | null;
  propertyId?: string | null;
  activeUsers?: number | null;
  activeUsers30m?: number | null;
  screenPageViews30m?: number | null;
  pageViews30m?: number | null;
  eventCount30m?: number | null;
  events30m?: number | null;
  fetchedAt?: string | null;
  statusMessage?: string | null;
  error?: string | null;
}

export interface AnalyticsOverview {
  period: AnalyticsPeriod;
  generatedAt: string;
  ccu: AnalyticsCcu;
  ga4Realtime?: Ga4RealtimeSnapshot | null;
  system: AnalyticsSystemHealth;
  users: AnalyticsUserCounts;
  catalog: AnalyticsCatalogCounts;
  totalVisits: number;
  totalMovieViews: number;
  allTimeMovieViews: number;
  deviceCounts: AnalyticsDevices;
  referrers: AnalyticsReferrer[];
  dailySeries: AnalyticsDailyPoint[];
  topMovies: AnalyticsTopMovie[];
  ads: AnalyticsAdPerformance;
}

// ------------------------------------------------------------------ Monetization & VIP Finance

export interface VipPlan {
  id: string;
  code: string;
  name: string;
  priceVnd: number;
  durationDays: number;
  description?: string | null;
  features?: string[];
  badge?: string | null;
  active: boolean;
  sortOrder?: number;
  updatedAt?: string;
}

export interface VipPlanInput {
  id?: string;
  code: string;
  name: string;
  priceVnd: number;
  durationDays: number;
  description?: string;
  features?: string[];
  badge?: string;
  active: boolean;
  sortOrder?: number;
}

export interface GiftcodeRedemption {
  id?: string;
  code: string;
  planCode?: string | null;
  durationDays?: number;
  userShortId?: string | null;
  userId?: string | null;
  userName?: string | null;
  userEmail?: string | null;
  ip?: string | null;
  redeemedAt: string;
}

export interface GiftcodeEntry {
  id: string;
  code: string;
  planCode: string;
  durationDays: number;
  maxUses: number;
  usedCount: number;
  active: boolean;
  expiresAt: string | null;
  note?: string | null;
  createdBy?: string | null;
  createdAt: string;
  redemptions?: GiftcodeRedemption[];
}

export interface GiftcodeCreateInput {
  prefix?: string;
  code?: string;
  planCode: string;
  durationDays: number;
  maxUses: number;
  expiresAt?: string | null;
  count?: number;
  note?: string;
}

export type TransactionType =
  | "bank_transfer"
  | "momo"
  | "zalopay"
  | "card"
  | "giftcode"
  | "manual";

export type TransactionStatus = "pending" | "confirmed" | "failed" | "refunded";

export interface PaymentTransaction {
  id: string;
  userShortId: string;
  userId?: string | null;
  userName?: string | null;
  planCode: string;
  durationDays: number;
  amountVnd: number;
  type: TransactionType | string;
  status: TransactionStatus | string;
  referenceCode?: string | null;
  note?: string | null;
  actor?: string | null;
  createdAt: string;
  updatedAt?: string | null;
}

export interface TransactionCreateInput {
  userShortId: string;
  planCode: string;
  durationDays?: number;
  amountVnd: number;
  type: TransactionType;
  status?: "pending" | "confirmed";
  referenceCode?: string;
  note?: string;
}

export interface TransactionPatchInput {
  status: "confirmed" | "failed" | "refunded";
  note?: string;
}

export type AdContractStatus = "active" | "paused" | "ended";

export interface AdPartnerContract {
  id: string;
  partnerName: string;
  contactInfo?: string | null;
  placement: string;
  monthlyFeeVnd: number;
  startAt?: string | null;
  endAt?: string | null;
  status: AdContractStatus | string;
  linkedAdId?: string | null;
  note?: string | null;
  updatedAt?: string;
}

export interface AdPartnerContractInput {
  id?: string;
  partnerName: string;
  contactInfo?: string;
  placement: string;
  monthlyFeeVnd: number;
  startAt?: string | null;
  endAt?: string | null;
  status: AdContractStatus;
  linkedAdId?: string;
  note?: string;
}

export interface MonetizationSummary {
  activePlans: number;
  activeGiftcodes: number;
  totalGiftcodeRedemptions: number;
  confirmedRevenueVnd: number;
  pendingTransactions: number;
  activeContracts: number;
  monthlyContractRevenueVnd: number;
}

export interface MonetizationOverview {
  plans: VipPlan[];
  giftcodes: GiftcodeEntry[];
  redemptions?: GiftcodeRedemption[];
  transactions: PaymentTransaction[];
  contracts: AdPartnerContract[];
  summary: MonetizationSummary;
}

// ------------------------------------------------------------------ Ops: SEO, Firewall, Cron, SMTP & Backup

export interface SeoConfig {
  canonicalBaseUrl: string;
  defaultTitle: string;
  titleTemplate: string;
  defaultDescription: string;
  defaultOgImage: string;
  movieTitleTemplate: string;
  movieDescTemplate: string;
  customRobotsTxt: string;
  extraSitemapUrls: string[];
  keywords?: string;
  googleSiteVerification?: string;
  allowAdultIndexing?: boolean;
}

export interface FirewallConfig {
  rateLimitEnabled: boolean;
  maxReqPerMin: number;
  underAttackMode: boolean;
  blockedCountries: string[];
  blockHotlinkDomains: string[];
  scraperBlockEnabled: boolean;
  antiDevToolsEnabled?: boolean;
  maxDevToolsStrikes?: number;
  antiDevToolsWhitelistIps?: string[];
}

export interface CronJobState {
  id: string;
  name: string;
  description: string;
  enabled: boolean;
  intervalMinutes: number;
  lastRunAt: string | null;
  lastStatus: string;
  lastSummary: string;
  runCount: number;
}

export interface SmtpConfigView {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  fromAddress: string;
  useTls: boolean;
  passwordSet: boolean;
  forgotPasswordEnabled?: boolean;
}

export interface SmtpConfigInput {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  fromAddress: string;
  useTls: boolean;
  password?: string;
  clearPassword?: boolean;
  forgotPasswordEnabled?: boolean;
}

export interface OpsOverview {
  seo: SeoConfig;
  firewall: FirewallConfig;
  smtp: SmtpConfigView;
  crons: CronJobState[];
  backupFiles: string[];
}

export interface BackupRestoreResult {
  restoredFiles: string[];
  fileCount: number;
  totalBytes: number;
  restoredAt: string;
}

export function formatVnd(amount: number | null | undefined): string {
  const safe = typeof amount === "number" && Number.isFinite(amount) ? amount : 0;
  return `${new Intl.NumberFormat("vi-VN").format(safe)} đ`;
}
