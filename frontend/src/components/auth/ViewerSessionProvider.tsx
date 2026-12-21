"use client";

import { usePathname, useRouter, useSelectedLayoutSegments } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { isAdminPagePath } from "@/lib/admin-auth";
import {
  hydrateStorageValue,
  onStorageMutation,
  readStorageJson,
  scopedKey,
  setStorageScope,
} from "@/lib/browser-store";
import {
  appendGuestAckedWarningId,
  filterUnackedGuestWarnings,
} from "@/lib/admin-notifications-helpers";
import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import type { RoleUnlockVariant } from "@/lib/role-unlock-audio";
import { snapshotKey } from "@/lib/snapshot-heal";
import type { ViewerSessionMode } from "@/lib/viewer-auth";

export type { ImageCropBox };
export type CommunityRole = "none" | "mod";

const DEFAULT_CROP_BOX: ImageCropBox = { x: 50, y: 50, scale: 1 };

function normalizeCropBox(raw: Partial<ImageCropBox> | null | undefined): ImageCropBox {
  if (!raw || typeof raw !== "object") return DEFAULT_CROP_BOX;
  const x = typeof raw.x === "number" && Number.isFinite(raw.x) ? Math.min(100, Math.max(0, raw.x)) : 50;
  const y = typeof raw.y === "number" && Number.isFinite(raw.y) ? Math.min(100, Math.max(0, raw.y)) : 50;
  const scale =
    typeof raw.scale === "number" && Number.isFinite(raw.scale)
      ? Math.min(5, Math.max(1, raw.scale))
      : 1;
  return { x, y, scale };
}

export interface WatchingActivity {
  title: string;
  episode?: string | null;
  kind: "movie" | "tv" | "room" | "none";
  slug?: string | null;
  provider?: string | null;
}

const WATCHING_EVENT = "rapphim:watching-activity";

function readGlobalWatchingActivity(): WatchingActivity | null {
  if (typeof window === "undefined") return null;
  return (window as Window & { __rpWatchingActivity?: WatchingActivity | null }).__rpWatchingActivity ?? null;
}

/** Cap nhat phim/kenh dang xem de gui kem theo heartbeat pulse dinh ky. */
export function setWatchingActivity(next: WatchingActivity | null): void {
  if (typeof window === "undefined") return;
  const w = window as Window & { __rpWatchingActivity?: WatchingActivity | null };
  const prev = w.__rpWatchingActivity ?? null;
  if (
    prev?.title === next?.title &&
    prev?.episode === next?.episode &&
    prev?.kind === next?.kind &&
    prev?.slug === next?.slug &&
    prev?.provider === next?.provider
  ) {
    return;
  }
  w.__rpWatchingActivity = next;
  window.dispatchEvent(new CustomEvent(WATCHING_EVENT, { detail: next }));
}

export interface IpChangeNotice {
  message: string;
  previousIp?: string | null;
  currentIp?: string | null;
  previousGeo?: string | null;
  currentGeo?: string | null;
  detectedAt?: string | null;
}

export interface ViewerUser {
  id: string;
  email: string | null;
  name: string;
  color: string;
  avatarUrl?: string | null;
  createdAt: number;
  vipActive?: boolean;
  vipExpiresAt?: string | null;
  verified?: boolean;
  tier?: string;
  vipThemeEnabled?: boolean;
  vipBgUrl?: string | null;
  communityRole?: CommunityRole;
  voiceBanExpiresAt?: string | null;
  voiceBanReason?: string | null;
  dob?: string | null;
  adultVerified?: boolean;
  gifAllowed?: boolean;
  avatarCrop?: ImageCropBox | null;
  bgCrop?: ImageCropBox | null;
  country?: string | null;
  city?: string | null;
  gender?: string | null;
  relationshipStatus?: string | null;
  sexualOrientation?: string | null;
  bio?: string | null;
}

export interface ViewerWarning {
  id: string;
  title: string;
  message: string;
  severity: string;
  createdAt?: string;
  target?: string;
}

export interface BanNotice {
  reason: string;
  ipBlocked: boolean;
  banned: boolean;
  forcedLogout: boolean;
  expiresAt?: string | null;
}

export interface ViewerSessionState {
  loaded: boolean;
  authenticated: boolean;
  mode: ViewerSessionMode | null;
  user: ViewerUser | null;
  vipActive: boolean;
  vipExpiresAt: string | null;
  verified: boolean;
  tier: string;
  vipThemeEnabled: boolean;
  vipBgUrl: string | null;
  communityRole: CommunityRole;
  gifAllowed: boolean;
  avatarCrop: ImageCropBox;
  bgCrop: ImageCropBox;
  voiceBanExpiresAt: string | null;
  voiceBanReason: string | null;
  roleUnlockCelebration: RoleUnlockVariant | null;
  ipChangeNotice: IpChangeNotice | null;
  sessionReplacedMessage: string | null;
  pendingWarnings: ViewerWarning[];
  unreadSupportCount: number;
  banNotice: BanNotice | null;
  refreshSession: () => Promise<void>;
  pulseNow: (force?: boolean) => Promise<void>;
  ackWarning: (id: string) => Promise<void>;
  refreshSupportCount: (count?: number) => void;
  updateAccountProfile: (changes: { name?: string; color?: string; avatarUrl?: string | null }) => Promise<void>;
  updateAvatar: (avatarUrl: string | null) => void;
  updateVipBgUrl: (bgUrl: string | null) => void;
  toggleVipTheme: (enabled: boolean) => Promise<void>;
  dismissIpChangeNotice: () => Promise<void>;
  dismissSessionReplacedMessage: () => void;
  dismissRoleUnlockCelebration: () => void;
  logout: () => Promise<void>;
}

interface SessionPayload {
  authenticated?: boolean;
  mode?: ViewerSessionMode | null;
  user?: ViewerUser | null;
  vipActive?: boolean;
  vipExpiresAt?: string | null;
  verified?: boolean;
  tier?: string;
  vipThemeEnabled?: boolean;
  vipBgUrl?: string | null;
  communityRole?: string;
  gifAllowed?: boolean;
  avatarCrop?: Partial<ImageCropBox> | null;
  bgCrop?: Partial<ImageCropBox> | null;
  dob?: string | null;
  adultVerified?: boolean;
  country?: string | null;
  city?: string | null;
  gender?: string | null;
  relationshipStatus?: string | null;
  sexualOrientation?: string | null;
  bio?: string | null;
  voiceBanExpiresAt?: string | null;
  voiceBanReason?: string | null;
  ipChangeNotice?: unknown;
  sessionReplaced?: boolean;
  message?: string;
}

interface PulsePayload {
  vipActive?: boolean;
  vip?: boolean;
  vipExpiresAt?: string | null;
  verified?: boolean;
  tier?: string;
  vipThemeEnabled?: boolean;
  vipBgUrl?: string | null;
  communityRole?: string;
  gifAllowed?: boolean;
  voiceBanExpiresAt?: string | null;
  voiceBanReason?: string | null;
  ipChangeNotice?: unknown;
  pendingWarnings?: unknown[];
  warnings?: unknown[];
  unreadSupportCount?: number;
  configVersion?: number;
  forcedLogout?: boolean;
  sessionReplaced?: boolean;
  banned?: boolean;
  ipBlocked?: boolean;
  banReason?: string;
  reason?: string;
  message?: string;
  banExpiresAt?: string | null;
}

type PulseDeviceType = "desktop" | "mobile" | "tablet";

const PULSE_INTERVAL_MS = 25_000;
const PULSE_DEDUP_MS = 5_000;
const PULSE_REF_SENT_KEY = "rapphim.pulse.ref_sent";
const VIP_THEME_PREF_KEY = "rapphim.vipThemeEnabled";
const VIP_THEME_ACTIVE_KEY = "rapphim.vipTheme";
const GUEST_ACKED_WARNINGS_KEY = "rapphim.guest.ackedWarnings";

function readGuestAckedWarnings(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(GUEST_ACKED_WARNINGS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string" && item.trim().length > 0)
      : [];
  } catch {
    return [];
  }
}

function writeGuestAckedWarning(id: string): void {
  if (typeof window === "undefined") return;
  try {
    const next = appendGuestAckedWarningId(readGuestAckedWarnings(), id);
    window.localStorage.setItem(GUEST_ACKED_WARNINGS_KEY, JSON.stringify(next));
  } catch {
    // Bo qua neu trinh duyet chan storage.
  }
}
const DEFAULT_SESSION_REPLACED_MESSAGE =
  "Tài khoản của bạn vừa được đăng nhập trên một thiết bị hoặc trình duyệt khác. Phiên làm việc hiện tại đã chuyển về chế độ Khách.";

function readLocalVipThemePref(): boolean | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(VIP_THEME_PREF_KEY);
    if (raw === "1" || raw === "true") return true;
    if (raw === "0" || raw === "false") return false;
    return null;
  } catch {
    return null;
  }
}

function writeLocalVipThemePref(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VIP_THEME_PREF_KEY, enabled ? "1" : "0");
  } catch {
    // Bo qua neu trinh duyet chan storage.
  }
}

function syncVipThemeStorage(active: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(VIP_THEME_ACTIVE_KEY, active ? "1" : "0");
    window.localStorage.removeItem("rapphim.vipSplash");
  } catch {
    // Bo qua neu trinh duyet chan storage.
  }
  window.dispatchEvent(new CustomEvent("rapphim:vip-theme-sync", { detail: active }));
}

function cleanOptionalString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function normalizeCommunityRole(raw: unknown): CommunityRole {
  return String(raw ?? "").trim().toLowerCase() === "mod" ? "mod" : "none";
}

function isReplacedMessageText(raw: unknown): boolean {
  if (typeof raw !== "string") return false;
  const lower = raw.toLowerCase();
  return lower.includes("session_replaced") || lower.includes("thiết bị");
}

function detectPulseDevice(): PulseDeviceType {
  if (typeof window === "undefined") return "desktop";
  const width = window.innerWidth;
  if (width < 768) return "mobile";
  if (width < 1024) return "tablet";
  return "desktop";
}

function resolvePulseReferrer(): string {
  if (typeof document === "undefined") return "direct";
  const raw = document.referrer?.trim();
  if (!raw) return "direct";
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.trim().toLowerCase();
    if (!host) return "direct";
    if (typeof window !== "undefined" && host === window.location.hostname.toLowerCase()) {
      return "direct";
    }
    return host;
  } catch {
    return "direct";
  }
}

const DEFAULT_STATE: ViewerSessionState = {
  loaded: false,
  authenticated: false,
  mode: null,
  user: null,
  vipActive: false,
  vipExpiresAt: null,
  verified: false,
  tier: "free",
  vipThemeEnabled: true,
  vipBgUrl: null,
  communityRole: "none",
  gifAllowed: false,
  avatarCrop: DEFAULT_CROP_BOX,
  bgCrop: DEFAULT_CROP_BOX,
  voiceBanExpiresAt: null,
  voiceBanReason: null,
  roleUnlockCelebration: null,
  ipChangeNotice: null,
  sessionReplacedMessage: null,
  pendingWarnings: [],
  unreadSupportCount: 0,
  banNotice: null,
  refreshSession: async () => undefined,
  pulseNow: async () => undefined,
  ackWarning: async () => undefined,
  refreshSupportCount: () => undefined,
  updateAccountProfile: async () => undefined,
  updateAvatar: () => undefined,
  updateVipBgUrl: () => undefined,
  toggleVipTheme: async () => undefined,
  dismissIpChangeNotice: async () => undefined,
  dismissSessionReplacedMessage: () => undefined,
  dismissRoleUnlockCelebration: () => undefined,
  logout: async () => undefined,
};

const ViewerSessionContext = createContext<ViewerSessionState>(DEFAULT_STATE);

const LEGACY_KEYS = [
  ["rapphim.favorites", "favorites"],
  ["rapphim.history", "history"],
  ["rapphim.searches", "searches"],
  ["rapphim.positions", "positions"],
  ["rapphim.intro", "intro"],
  ["rapphim.chapters", "chapters"],
  ["rapphim.profile", "profile"],
] as const;

function migrateLegacyToGuestOnce() {
  if (typeof window === "undefined") return;
  try {
    for (const [legacyKey, base] of LEGACY_KEYS) {
      const targetKey = scopedKey(base, "guest");
      if (window.localStorage.getItem(targetKey) !== null) continue;
      const raw = window.localStorage.getItem(legacyKey);
      if (raw !== null) {
        hydrateStorageValue(targetKey, JSON.parse(raw));
      }
    }
  } catch {
    // Bo qua neu trinh duyet han che localStorage.
  }
}

function sameWarnings(prev: ViewerWarning[], next: ViewerWarning[]): boolean {
  if (prev === next) return true;
  if (prev.length !== next.length) return false;
  for (let i = 0; i < prev.length; i++) {
    const a = prev[i];
    const b = next[i];
    if (
      a.id !== b.id ||
      a.title !== b.title ||
      a.message !== b.message ||
      a.severity !== b.severity ||
      a.createdAt !== b.createdAt ||
      a.target !== b.target
    ) {
      return false;
    }
  }
  return true;
}

function normalizeWarnings(rawList: unknown): ViewerWarning[] {
  if (!Array.isArray(rawList)) return [];
  const result: ViewerWarning[] = [];
  for (const entry of rawList) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id.trim() : "";
    const message = typeof item.message === "string" ? item.message.trim() : "";
    const title = typeof item.title === "string" ? item.title.trim() : "";
    if (!id || (!message && !title)) continue;
    result.push({
      id,
      title: title || "Cảnh báo từ Quản trị viên",
      message,
      severity: typeof item.severity === "string" && item.severity.trim() ? item.severity.trim() : "info",
      createdAt: typeof item.createdAt === "string" ? item.createdAt : undefined,
      target: typeof item.target === "string" ? item.target : undefined,
    });
  }
  return result;
}

const MAX_SYNCED_HISTORY = 30;

interface HistoryEntryLike {
  provider?: unknown;
  slug?: unknown;
  watchedAt?: unknown;
}

function readHistoryMovieKey(entry: unknown): { key: string; watchedAt: number } | null {
  if (typeof entry !== "object" || entry === null) return null;
  const item = entry as HistoryEntryLike;
  if (typeof item.slug !== "string" || typeof item.provider !== "string") return null;
  const slug = item.slug.trim();
  const provider = item.provider.trim();
  if (!slug || !provider) return null;
  const watchedAt =
    typeof item.watchedAt === "number" && Number.isFinite(item.watchedAt) ? item.watchedAt : 0;
  return { key: snapshotKey(provider, slug), watchedAt };
}

/** Gop lich su xem local & server theo watchedAt moi nhat cho tung phim, giu toi da 30 muc. */
function mergeLibraryHistory(localRaw: unknown[], serverRaw: unknown[]): unknown[] {
  const byKey = new Map<string, { item: unknown; watchedAt: number }>();

  for (const entry of serverRaw) {
    const meta = readHistoryMovieKey(entry);
    if (!meta) continue;
    const prev = byKey.get(meta.key);
    if (!prev || meta.watchedAt >= prev.watchedAt) {
      byKey.set(meta.key, { item: entry, watchedAt: meta.watchedAt });
    }
  }

  for (const entry of localRaw) {
    const meta = readHistoryMovieKey(entry);
    if (!meta) continue;
    const prev = byKey.get(meta.key);
    if (!prev || meta.watchedAt >= prev.watchedAt) {
      byKey.set(meta.key, { item: entry, watchedAt: meta.watchedAt });
    }
  }

  return Array.from(byKey.values())
    .sort((a, b) => b.watchedAt - a.watchedAt)
    .slice(0, MAX_SYNCED_HISTORY)
    .map((entry) => entry.item);
}

function movieKeyFromPositionKey(posKey: string): string | null {
  const parts = posKey.split(":");
  if (parts.length < 3) return null;
  const provider = parts[0]?.trim();
  const slug = parts.slice(1, -2).join(":").trim();
  if (!provider || !slug) return null;
  return snapshotKey(provider, slug);
}

/** Gop vi tri xem do dang theo watchedAt/gia tri lon hon, giu key local moi hon o cuoi object. */
function mergeLibraryPositions(
  localRaw: Record<string, number>,
  serverRaw: Record<string, number>,
  localHistoryRaw: unknown[] = [],
  serverHistoryRaw: unknown[] = [],
): Record<string, number> {
  const localTsByMovie = new Map<string, number>();
  for (const entry of localHistoryRaw) {
    const meta = readHistoryMovieKey(entry);
    if (!meta) continue;
    const prev = localTsByMovie.get(meta.key) ?? 0;
    if (meta.watchedAt > prev) localTsByMovie.set(meta.key, meta.watchedAt);
  }

  const serverTsByMovie = new Map<string, number>();
  for (const entry of serverHistoryRaw) {
    const meta = readHistoryMovieKey(entry);
    if (!meta) continue;
    const prev = serverTsByMovie.get(meta.key) ?? 0;
    if (meta.watchedAt > prev) serverTsByMovie.set(meta.key, meta.watchedAt);
  }

  const merged: Record<string, number> = {};
  const deferredLocalKeys: string[] = [];

  for (const [key, srvVal] of Object.entries(serverRaw)) {
    if (typeof srvVal !== "number" || !Number.isFinite(srvVal) || srvVal <= 0) continue;
    const locVal = localRaw[key];
    if (typeof locVal !== "number" || !Number.isFinite(locVal) || locVal <= 0) {
      merged[key] = srvVal;
      continue;
    }

    const movieKey = movieKeyFromPositionKey(key);
    const localTs = movieKey ? (localTsByMovie.get(movieKey) ?? 0) : 0;
    const serverTs = movieKey ? (serverTsByMovie.get(movieKey) ?? 0) : 0;

    if (serverTs > localTs) {
      merged[key] = srvVal;
    } else if (localTs > serverTs) {
      deferredLocalKeys.push(key);
    } else if (srvVal >= locVal) {
      merged[key] = srvVal;
    } else {
      deferredLocalKeys.push(key);
    }
  }

  for (const [key, locVal] of Object.entries(localRaw)) {
    if (typeof locVal !== "number" || !Number.isFinite(locVal) || locVal <= 0) continue;
    if (merged[key] !== undefined && !deferredLocalKeys.includes(key)) continue;
    delete merged[key];
    merged[key] = locVal;
  }

  return merged;
}

export function ViewerSessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const segments = useSelectedLayoutSegments();
  const isBypassPulseRoute =
    pathname === "/login" ||
    segments[0] === "(admin)" ||
    isAdminPagePath(pathname);
  const pathnameRef = useRef(pathname);
  useEffect(() => {
    pathnameRef.current = pathname;
  }, [pathname]);

  const [loaded, setLoaded] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [mode, setMode] = useState<ViewerSessionMode | null>(null);
  const [user, setUser] = useState<ViewerUser | null>(null);
  const [vipActive, setVipActive] = useState(false);
  const [vipExpiresAt, setVipExpiresAt] = useState<string | null>(null);
  const [verified, setVerified] = useState(false);
  const [tier, setTier] = useState("free");
  // Mac dinh true tren SSR/render dau, dong bo localStorage sau mount de tranh lech hydration.
  const [vipThemeEnabled, setVipThemeEnabled] = useState<boolean>(true);
  const [vipBgUrl, setVipBgUrl] = useState<string | null>(null);
  const [communityRole, setCommunityRole] = useState<CommunityRole>("none");
  const [gifAllowed, setGifAllowed] = useState(false);
  const [avatarCrop, setAvatarCrop] = useState<ImageCropBox>(DEFAULT_CROP_BOX);
  const [bgCrop, setBgCrop] = useState<ImageCropBox>(DEFAULT_CROP_BOX);
  const [voiceBanExpiresAt, setVoiceBanExpiresAt] = useState<string | null>(null);
  const [voiceBanReason, setVoiceBanReason] = useState<string | null>(null);
  const [celebrationQueue, setCelebrationQueue] = useState<RoleUnlockVariant[]>([]);
  const [ipChangeNotice, setIpChangeNotice] = useState<IpChangeNotice | null>(null);
  const [sessionReplacedMessage, setSessionReplacedMessage] = useState<string | null>(null);
  const [pendingWarnings, setPendingWarnings] = useState<ViewerWarning[]>([]);
  const [unreadSupportCount, setUnreadSupportCount] = useState(0);
  const [banNotice, setBanNotice] = useState<BanNotice | null>(null);

  const activeUserIdRef = useRef<string | null>(null);
  const modeRef = useRef<ViewerSessionMode | null>(null);
  const syncTimerRef = useRef<number | null>(null);
  const lastPulseAtRef = useRef(0);
  const pulseInFlightRef = useRef<Promise<void> | null>(null);
  const lastConfigVersionRef = useRef<number | null>(null);
  const prevVipRef = useRef<boolean | null>(null);
  const prevRoleRef = useRef<CommunityRole>("none");
  const celebrationUserIdRef = useRef<string | null>(null);
  const vipKnownRef = useRef(false);
  const referrerSentRef = useRef(false);

  const enqueueRoleUnlock = useCallback((variant: RoleUnlockVariant) => {
    setCelebrationQueue((prev) => (prev.includes(variant) ? prev : [...prev, variant]));
  }, []);

  const dismissRoleUnlockCelebration = useCallback(() => {
    setCelebrationQueue((prev) => prev.slice(1));
  }, []);

  const hydrateUserLibrary = useCallback(async (userId: string) => {
    const scope = `u.${userId}`;
    try {
      const res = await fetch("/api/auth/library", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json().catch(() => null)) as {
        data?: {
          favorites?: unknown[];
          history?: unknown[];
          searches?: unknown[];
          positions?: Record<string, number>;
        };
      } | null;
      const lib = json?.data;
      if (!lib || activeUserIdRef.current !== userId) return;

      if (Array.isArray(lib.favorites)) {
        hydrateStorageValue(scopedKey("favorites", scope), lib.favorites);
      }
      const localHistory = readStorageJson<unknown[]>(
        scopedKey("history", scope),
        [],
        (v) => (Array.isArray(v) ? v : null),
      );
      const serverHistory = Array.isArray(lib.history) ? lib.history : [];
      if (Array.isArray(lib.history) || localHistory.length > 0) {
        hydrateStorageValue(
          scopedKey("history", scope),
          mergeLibraryHistory(localHistory, serverHistory),
        );
      }
      if (Array.isArray(lib.searches)) {
        hydrateStorageValue(scopedKey("searches", scope), lib.searches);
      }
      const localPositions = readStorageJson<Record<string, number>>(
        scopedKey("positions", scope),
        {},
        (v) =>
          typeof v === "object" && v !== null && !Array.isArray(v)
            ? (v as Record<string, number>)
            : null,
      );
      const serverPositions =
        lib.positions && typeof lib.positions === "object" && !Array.isArray(lib.positions)
          ? lib.positions
          : {};
      if (
        (lib.positions && typeof lib.positions === "object" && !Array.isArray(lib.positions)) ||
        Object.keys(localPositions).length > 0
      ) {
        hydrateStorageValue(
          scopedKey("positions", scope),
          mergeLibraryPositions(localPositions, serverPositions, localHistory, serverHistory),
        );
      }
    } catch {
      // Giu cache local hien co khi mang tam gian doan.
    }
  }, []);

  const switchToGuestOnKick = useCallback((rawMessage?: string | null) => {
    const cleanMsg =
      typeof rawMessage === "string" && rawMessage.trim().length > 0
        ? rawMessage.trim()
        : DEFAULT_SESSION_REPLACED_MESSAGE;

    activeUserIdRef.current = null;
    modeRef.current = "guest";
    setAuthenticated(false);
    setMode("guest");
    setUser(null);
    setVipActive(false);
    setVipExpiresAt(null);
    setVerified(false);
    setTier("free");
    setVipBgUrl(null);
    setCommunityRole("none");
    setGifAllowed(false);
    setAvatarCrop(DEFAULT_CROP_BOX);
    setBgCrop(DEFAULT_CROP_BOX);
    setVoiceBanExpiresAt(null);
    setVoiceBanReason(null);
    setCelebrationQueue([]);
    setIpChangeNotice(null);
    setPendingWarnings([]);
    setUnreadSupportCount(0);
    setBanNotice(null);
    setStorageScope("guest");
    prevVipRef.current = false;
    prevRoleRef.current = "none";
    celebrationUserIdRef.current = null;
    vipKnownRef.current = true;
    syncVipThemeStorage(false);
    setSessionReplacedMessage(cleanMsg);
    setLoaded(true);
  }, []);

  const applySessionPayload = useCallback(
    (data: SessionPayload | null | undefined) => {
      if (!data?.authenticated || !data.mode || !data.user) {
        activeUserIdRef.current = null;
        modeRef.current = null;
        setStorageScope("guest");
        setAuthenticated(false);
        setMode(null);
        setUser(null);
        setVipActive(false);
        setVipExpiresAt(null);
        setVerified(false);
        setTier("free");
        setVipBgUrl(null);
        setCommunityRole("none");
        setGifAllowed(false);
        setAvatarCrop(DEFAULT_CROP_BOX);
        setBgCrop(DEFAULT_CROP_BOX);
        setVoiceBanExpiresAt(null);
        setVoiceBanReason(null);
        setCelebrationQueue([]);
        setIpChangeNotice(null);
        prevVipRef.current = false;
        prevRoleRef.current = "none";
        celebrationUserIdRef.current = null;
        vipKnownRef.current = true;
        syncVipThemeStorage(false);
        setLoaded(true);
        return;
      }

      modeRef.current = data.mode;
      setAuthenticated(true);
      setMode(data.mode);
      setUser(data.user);

      const hasVipField =
        typeof data.vipActive === "boolean" || typeof data.user.vipActive === "boolean";
      const previousVip = prevVipRef.current;
      const nextVip = hasVipField
        ? Boolean(data.vipActive ?? data.user.vipActive)
        : (prevVipRef.current ?? false);
      const nextVerified = Boolean(data.verified ?? data.user.verified);
      const nextTier =
        typeof data.tier === "string" && data.tier
          ? data.tier
          : typeof data.user.tier === "string" && data.user.tier
            ? data.user.tier
            : nextVip
              ? "vip"
              : "free";
      if (hasVipField || data.mode === "guest") {
        setVipActive(nextVip);
        prevVipRef.current = nextVip;
      }

      const rawVipExp = data.vipExpiresAt ?? data.user.vipExpiresAt;
      if (typeof rawVipExp === "string" && rawVipExp.trim()) {
        setVipExpiresAt(rawVipExp.trim());
      } else if (data.vipExpiresAt === null || (hasVipField && !nextVip)) {
        setVipExpiresAt(null);
      }
      setVerified(nextVerified);
      setTier(nextTier);

      if (data.mode === "guest") {
        activeUserIdRef.current = null;
        migrateLegacyToGuestOnce();
        setStorageScope("guest");
        setVipActive(false);
        prevVipRef.current = false;
        vipKnownRef.current = true;
        setVipBgUrl(null);
        setCommunityRole("none");
        setGifAllowed(false);
        setAvatarCrop(DEFAULT_CROP_BOX);
        setBgCrop(DEFAULT_CROP_BOX);
        setVoiceBanExpiresAt(null);
        setVoiceBanReason(null);
        setCelebrationQueue([]);
        setIpChangeNotice(null);
        prevRoleRef.current = "none";
        celebrationUserIdRef.current = null;
        syncVipThemeStorage(false);
      } else {
        const userId = data.user.id;
        const scope = `u.${userId}`;
        const sameCelebrationUser = celebrationUserIdRef.current === userId;
        activeUserIdRef.current = userId;
        setStorageScope(scope);
        setSessionReplacedMessage(null);

        const hasThemeField =
          typeof data.vipThemeEnabled === "boolean" ||
          typeof data.user.vipThemeEnabled === "boolean";
        const serverThemeEnabled =
          typeof data.vipThemeEnabled === "boolean"
            ? data.vipThemeEnabled
            : typeof data.user.vipThemeEnabled === "boolean"
              ? data.user.vipThemeEnabled
              : (readLocalVipThemePref() ?? true);
        if (hasThemeField) {
          setVipThemeEnabled(serverThemeEnabled);
          writeLocalVipThemePref(serverThemeEnabled);
        }

        if ("vipBgUrl" in data || "vipBgUrl" in data.user) {
          setVipBgUrl(cleanOptionalString(data.vipBgUrl ?? data.user.vipBgUrl));
        }
        const nextRole = normalizeCommunityRole(data.communityRole ?? data.user.communityRole);
        setCommunityRole(nextRole);
        if ("gifAllowed" in data || "gifAllowed" in data.user) {
          setGifAllowed(Boolean(data.gifAllowed ?? data.user.gifAllowed));
        }
        if ("avatarCrop" in data || "avatarCrop" in data.user) {
          setAvatarCrop(normalizeCropBox(data.avatarCrop ?? data.user.avatarCrop));
        }
        if ("bgCrop" in data || "bgCrop" in data.user) {
          setBgCrop(normalizeCropBox(data.bgCrop ?? data.user.bgCrop));
        }
        if (sameCelebrationUser) {
          if (hasVipField && previousVip === false && nextVip) {
            enqueueRoleUnlock("vip");
          }
          if (prevRoleRef.current !== "mod" && nextRole === "mod") {
            enqueueRoleUnlock("mod");
          }
        } else {
          celebrationUserIdRef.current = userId;
        }
        prevRoleRef.current = nextRole;

        if ("voiceBanExpiresAt" in data || "voiceBanExpiresAt" in data.user) {
          setVoiceBanExpiresAt(cleanOptionalString(data.voiceBanExpiresAt ?? data.user.voiceBanExpiresAt));
        }
        if ("voiceBanReason" in data || "voiceBanReason" in data.user) {
          setVoiceBanReason(cleanOptionalString(data.voiceBanReason ?? data.user.voiceBanReason));
        }
        setIpChangeNotice(null);
        if (hasVipField) {
          vipKnownRef.current = true;
          syncVipThemeStorage(nextVip && serverThemeEnabled);
        }

        hydrateStorageValue(scopedKey("profile", scope), {
          name: data.user.name,
          color: data.user.color,
          avatarUrl: data.user.avatarUrl ?? null,
          createdAt: data.user.createdAt,
        });
        void hydrateUserLibrary(userId);
      }
      setLoaded(true);
    },
    [enqueueRoleUnlock, hydrateUserLibrary],
  );

  const refreshSession = useCallback(async () => {
    try {
      const wasUser = modeRef.current === "user";
      const res = await fetch("/api/auth/session", { cache: "no-store" });
      const json = (await res.json().catch(() => null)) as {
        data?: SessionPayload;
        code?: string;
        message?: string;
      } | null;

      const replaced =
        json?.code === "SESSION_REPLACED" ||
        Boolean(json?.data?.sessionReplaced) ||
        isReplacedMessageText(json?.message) ||
        isReplacedMessageText(json?.data?.message) ||
        (wasUser && (res.status === 401 || json?.data?.authenticated === false));

      if (replaced) {
        switchToGuestOnKick(json?.data?.message ?? json?.message);
        return;
      }

      applySessionPayload(json?.data);
    } catch {
      setLoaded(true);
    }
  }, [applySessionPayload, switchToGuestOnKick]);

  const pulseNow = useCallback(
    async (force = false) => {
      if (isBypassPulseRoute) return;
      if (pulseInFlightRef.current) {
        await pulseInFlightRef.current;
        return;
      }
      const now = Date.now();
      if (!force && now - lastPulseAtRef.current < PULSE_DEDUP_MS) {
        return;
      }
      lastPulseAtRef.current = now;

      const task = (async () => {
        try {
          let includeReferrer = !referrerSentRef.current;
          if (includeReferrer && typeof window !== "undefined") {
            try {
              if (window.sessionStorage.getItem(PULSE_REF_SENT_KEY) === "1") {
                includeReferrer = false;
                referrerSentRef.current = true;
              }
            } catch {
              // Bo qua neu sessionStorage bi chan.
            }
          }

          const watching = readGlobalWatchingActivity();
          const pulsePayload: {
            path: string;
            device: PulseDeviceType;
            referrer?: string;
            watchingTitle?: string;
            watchingEpisode?: string;
            watchingKind?: string;
            watchingSlug?: string;
            watchingProvider?: string;
          } = {
            path: pathnameRef.current,
            device: detectPulseDevice(),
            ...(includeReferrer ? { referrer: resolvePulseReferrer() } : {}),
            ...(watching
              ? {
                  watchingTitle: watching.title,
                  watchingEpisode: watching.episode ?? "",
                  watchingKind: watching.kind,
                  watchingSlug: watching.slug ?? "",
                  watchingProvider: watching.provider ?? "",
                }
              : {}),
          };

          const res = await fetch("/api/auth/pulse", {
            method: "POST",
            cache: "no-store",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(pulsePayload),
          });

          if (res.status === 404 || res.status === 405 || res.status >= 500) {
            return;
          }

          const json = (await res.json().catch(() => null)) as {
            data?: PulsePayload;
            code?: string;
            message?: string;
          } | null;
          const data = json?.data;

          if (res.status === 403 || data?.banned || data?.ipBlocked) {
            const isIpBlocked = Boolean(data?.ipBlocked);
            const isBanned = Boolean(data?.banned) || res.status === 403;
            const reason =
              (typeof data?.banReason === "string" && data.banReason) ||
              (typeof data?.reason === "string" && data.reason) ||
              (typeof data?.message === "string" && data.message) ||
              (typeof json?.message === "string" && json.message) ||
              (isIpBlocked
                ? "Địa chỉ IP của bạn đang bị tạm hạn chế truy cập."
                : "Tài khoản của bạn đã bị khoá bởi quản trị viên.");

            if (isBanned || data?.forcedLogout) {
              activeUserIdRef.current = null;
              modeRef.current = null;
              setAuthenticated(false);
              setMode(null);
              setUser(null);
              setVipActive(false);
              setVipExpiresAt(null);
              setVerified(false);
              setTier("free");
              setVipBgUrl(null);
              setCommunityRole("none");
              setGifAllowed(false);
              setAvatarCrop(DEFAULT_CROP_BOX);
              setBgCrop(DEFAULT_CROP_BOX);
              setIpChangeNotice(null);
              setStorageScope("guest");
              vipKnownRef.current = true;
              syncVipThemeStorage(false);
            }

            setBanNotice({
              reason,
              ipBlocked: isIpBlocked,
              banned: isBanned,
              forcedLogout: Boolean(data?.forcedLogout),
              expiresAt: typeof data?.banExpiresAt === "string" ? data.banExpiresAt : null,
            });
            return;
          }

          const isSingleSessionKick =
            json?.code === "SESSION_REPLACED" ||
            Boolean(data?.sessionReplaced) ||
            isReplacedMessageText(json?.message) ||
            isReplacedMessageText(data?.message) ||
            ((res.status === 401 || Boolean(data?.forcedLogout)) && modeRef.current === "user");

          if (isSingleSessionKick) {
            switchToGuestOnKick(data?.message ?? json?.message);
            return;
          }

          if (res.status === 401 || data?.forcedLogout) {
            activeUserIdRef.current = null;
            modeRef.current = "guest";
            setAuthenticated(false);
            setMode("guest");
            setUser(null);
            setVipActive(false);
            setVipExpiresAt(null);
            setVerified(false);
            setTier("free");
            setVipBgUrl(null);
            setCommunityRole("none");
            setGifAllowed(false);
            setAvatarCrop(DEFAULT_CROP_BOX);
            setBgCrop(DEFAULT_CROP_BOX);
            setVoiceBanExpiresAt(null);
            setVoiceBanReason(null);
            setCelebrationQueue([]);
            setIpChangeNotice(null);
            prevRoleRef.current = "none";
            celebrationUserIdRef.current = null;
            setPendingWarnings([]);
            setBanNotice(null);
            setStorageScope("guest");
            vipKnownRef.current = true;
            syncVipThemeStorage(false);
            return;
          }

          if (!res.ok || !data) return;

          if (includeReferrer) {
            referrerSentRef.current = true;
            try {
              window.sessionStorage.setItem(PULSE_REF_SENT_KEY, "1");
            } catch {
              // Bo qua neu sessionStorage bi chan.
            }
          }

          setBanNotice(null);

          const previousVip = prevVipRef.current;
          const nextVip =
            typeof data.vipActive === "boolean"
              ? data.vipActive
              : typeof data.vip === "boolean"
                ? data.vip
                : prevVipRef.current ?? false;
          setVipActive(nextVip);

          if (typeof data.vipExpiresAt === "string" && data.vipExpiresAt.trim()) {
            setVipExpiresAt(data.vipExpiresAt.trim());
          } else if (!nextVip || data.vipExpiresAt === null) {
            setVipExpiresAt(null);
          }

          if (previousVip !== null && previousVip !== nextVip) {
            window.dispatchEvent(new CustomEvent("rapphim:config-sync"));
          }
          const currentUserId = activeUserIdRef.current;
          const sameCelebrationUser =
            Boolean(currentUserId) && celebrationUserIdRef.current === currentUserId;
          if (sameCelebrationUser && previousVip === false && nextVip) {
            enqueueRoleUnlock("vip");
          }
          prevVipRef.current = nextVip;

          if (typeof data.verified === "boolean") {
            setVerified(data.verified);
          }
          if (typeof data.tier === "string" && data.tier.trim()) {
            setTier(data.tier.trim());
          }

          let effectiveThemeEnabled = readLocalVipThemePref() ?? true;
          if (typeof data.vipThemeEnabled === "boolean") {
            effectiveThemeEnabled = data.vipThemeEnabled;
            setVipThemeEnabled(data.vipThemeEnabled);
            writeLocalVipThemePref(data.vipThemeEnabled);
          }

          if ("vipBgUrl" in data) {
            setVipBgUrl(cleanOptionalString(data.vipBgUrl));
          }
          if (typeof data.communityRole === "string") {
            const nextRole = normalizeCommunityRole(data.communityRole);
            if (sameCelebrationUser && prevRoleRef.current !== "mod" && nextRole === "mod") {
              enqueueRoleUnlock("mod");
            }
            prevRoleRef.current = nextRole;
            setCommunityRole(nextRole);
          }
          if (typeof data.gifAllowed === "boolean") {
            setGifAllowed(data.gifAllowed);
          }
          if ("voiceBanExpiresAt" in data) {
            setVoiceBanExpiresAt(cleanOptionalString(data.voiceBanExpiresAt));
          }
          if ("voiceBanReason" in data) {
            setVoiceBanReason(cleanOptionalString(data.voiceBanReason));
          }
          setIpChangeNotice(null);

          if (modeRef.current === "user") {
            vipKnownRef.current = true;
            syncVipThemeStorage(nextVip && effectiveThemeEnabled);
          } else {
            vipKnownRef.current = true;
            syncVipThemeStorage(false);
          }

          const rawWarnings = Array.isArray(data.pendingWarnings)
            ? data.pendingWarnings
            : Array.isArray(data.warnings)
              ? data.warnings
              : null;
          if (rawWarnings) {
            const normalized = normalizeWarnings(rawWarnings);
            const nextWarnings =
              modeRef.current === "user"
                ? normalized
                : filterUnackedGuestWarnings(normalized, readGuestAckedWarnings());
            setPendingWarnings((prev) => (sameWarnings(prev, nextWarnings) ? prev : nextWarnings));
          }

          if (typeof data.unreadSupportCount === "number" && Number.isFinite(data.unreadSupportCount)) {
            setUnreadSupportCount(Math.max(0, data.unreadSupportCount));
          }

          if (typeof data.configVersion === "number" && Number.isFinite(data.configVersion)) {
            if (
              lastConfigVersionRef.current === null ||
              data.configVersion > lastConfigVersionRef.current
            ) {
              lastConfigVersionRef.current = data.configVersion;
              window.dispatchEvent(
                new CustomEvent("rapphim:config-sync", { detail: data.configVersion }),
              );
            }
          }
        } catch {
          // Giu nguyen trang thai hien co khi mang tam gian doan.
        } finally {
          pulseInFlightRef.current = null;
        }
      })();

      pulseInFlightRef.current = task;
      await task;
    },
    [enqueueRoleUnlock, isBypassPulseRoute, switchToGuestOnKick],
  );

  const ackWarning = useCallback(async (id: string) => {
    const cleanId = id.trim();
    if (!cleanId) return;
    setPendingWarnings((prev) => prev.filter((item) => item.id !== cleanId));
    if (modeRef.current !== "user") {
      // Guest luu trang thai da doc cuc bo, tranh goi /api/auth/warnings gay 401 va bat lai popup.
      writeGuestAckedWarning(cleanId);
      return;
    }
    try {
      await fetch("/api/auth/warnings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: cleanId }),
      });
    } catch {
      // Lan pulse tiep theo se dong bo lai neu mang tam gian doan.
    }
  }, []);

  const refreshSupportCount = useCallback((count?: number) => {
    if (typeof count === "number" && Number.isFinite(count)) {
      setUnreadSupportCount(Math.max(0, count));
      return;
    }
    void pulseNow(true);
  }, [pulseNow]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const localPref = readLocalVipThemePref();
      if (localPref !== null) {
        setVipThemeEnabled(localPref);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/auth/session", { cache: "no-store" })
      .then((res) => res.json().catch(() => null))
      .then((json: { data?: SessionPayload } | null) => {
        if (!cancelled) applySessionPayload(json?.data);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [applySessionPayload]);

  // Dong bo co giao dien VIP moi khi trang thai VIP hoac toggle thay doi.
  useEffect(() => {
    if (!loaded || !vipKnownRef.current) return;
    syncVipThemeStorage(mode === "user" && vipActive && vipThemeEnabled);
  }, [loaded, mode, vipActive, vipThemeEnabled]);

  // Tham do pulse nhe moi 25s + khi mount/focus/tab hien thi/doi phim dang xem (dedup toi da 1 lan / 5s).
  useEffect(() => {
    if (isBypassPulseRoute) return;

    const mountTimer = window.setTimeout(() => {
      void pulseNow(false);
    }, 150);

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void pulseNow(false);
      }
    }, PULSE_INTERVAL_MS);

    const onFocus = () => {
      void pulseNow(false);
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void pulseNow(false);
      }
    };
    const onWatchingChange = () => {
      void pulseNow(true);
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener(WATCHING_EVENT, onWatchingChange);

    return () => {
      window.clearTimeout(mountTimer);
      window.clearInterval(intervalId);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener(WATCHING_EVENT, onWatchingChange);
    };
  }, [isBypassPulseRoute, pulseNow]);

  // Dong bo thu vien cua User len backend (debounce 600ms) moi khi co thay doi cuc bo.
  useEffect(() => {
    if (mode !== "user" || !user?.id) return;
    const userId = user.id;
    const scope = `u.${userId}`;
    const watched = new Set([
      scopedKey("favorites", scope),
      scopedKey("history", scope),
      scopedKey("searches", scope),
      scopedKey("positions", scope),
    ]);

    const pushLibrary = (keepalive = false) => {
      const payload = {
        favorites: readStorageJson<unknown[]>(scopedKey("favorites", scope), [], (v) =>
          Array.isArray(v) ? v : null,
        ),
        history: readStorageJson<unknown[]>(scopedKey("history", scope), [], (v) =>
          Array.isArray(v) ? v : null,
        ),
        searches: readStorageJson<unknown[]>(scopedKey("searches", scope), [], (v) =>
          Array.isArray(v) ? v : null,
        ),
        positions: readStorageJson<Record<string, number>>(
          scopedKey("positions", scope),
          {},
          (v) =>
            typeof v === "object" && v !== null && !Array.isArray(v)
              ? (v as Record<string, number>)
              : null,
        ),
      };

      void fetch("/api/auth/library", {
        method: "PUT",
        ...(keepalive ? { keepalive: true } : {}),
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }).catch(() => undefined);
    };

    const flushPendingSync = () => {
      if (syncTimerRef.current === null) return;
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
      pushLibrary(true);
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "hidden") {
        flushPendingSync();
      }
    };
    const onPageHide = () => {
      flushPendingSync();
    };

    const onLibraryFlush = () => {
      flushPendingSync();
    };

    const unsubscribe = onStorageMutation((changedKey) => {
      if (!watched.has(changedKey)) return;
      if (syncTimerRef.current) window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = window.setTimeout(() => {
        syncTimerRef.current = null;
        pushLibrary(false);
      }, 600);
    });

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("rapphim:library-flush", onLibraryFlush);

    return () => {
      unsubscribe();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("rapphim:library-flush", onLibraryFlush);
      flushPendingSync();
    };
  }, [mode, user?.id]);

  const updateAccountProfile = useCallback(
    async (changes: { name?: string; color?: string; avatarUrl?: string | null }) => {
      try {
        const res = await fetch("/api/auth/session", {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(changes),
        });
        const json = (await res.json().catch(() => null)) as {
          data?: { user?: ViewerUser | null };
        } | null;
        if (res.ok && json?.data?.user) {
          const nextUser = json.data.user;
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  ...nextUser,
                  avatarUrl:
                    nextUser.avatarUrl !== undefined
                      ? nextUser.avatarUrl
                      : (prev.avatarUrl ?? null),
                }
              : nextUser,
          );
        }
      } catch {
        // Bo qua neu mat mang tam thoi.
      }
    },
    [],
  );

  const updateAvatar = useCallback((avatarUrl: string | null) => {
    setUser((prev) => (prev ? { ...prev, avatarUrl } : prev));
    const userId = activeUserIdRef.current;
    if (!userId) return;
    const scope = `u.${userId}`;
    const key = scopedKey("profile", scope);
    const current = readStorageJson<Record<string, unknown> | null>(
      key,
      null,
      (v) => (typeof v === "object" && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null),
    );
    if (current) {
      hydrateStorageValue(key, { ...current, avatarUrl });
    }
  }, []);

  const updateVipBgUrl = useCallback((bgUrl: string | null) => {
    const clean = cleanOptionalString(bgUrl);
    setVipBgUrl(clean);
    setUser((prev) => (prev ? { ...prev, vipBgUrl: clean } : prev));
  }, []);

  const toggleVipTheme = useCallback(
    async (enabled: boolean) => {
      setVipThemeEnabled(enabled);
      writeLocalVipThemePref(enabled);
      syncVipThemeStorage(modeRef.current === "user" && vipActive && enabled);

      if (modeRef.current !== "user") return;
      try {
        const res = await fetch("/api/auth/vip-theme", {
          method: "PUT",
          cache: "no-store",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ enabled }),
        });
        if (!res.ok) return;
        const json = (await res.json().catch(() => null)) as {
          data?: { vipThemeEnabled?: boolean; enabled?: boolean };
        } | null;
        const confirmed =
          typeof json?.data?.vipThemeEnabled === "boolean"
            ? json.data.vipThemeEnabled
            : typeof json?.data?.enabled === "boolean"
              ? json.data.enabled
              : enabled;
        setVipThemeEnabled(confirmed);
        writeLocalVipThemePref(confirmed);
        syncVipThemeStorage(modeRef.current === "user" && vipActive && confirmed);
      } catch {
        // Giu trang thai fallback localStorage khi mang gian doan.
      }
    },
    [vipActive],
  );

  const dismissIpChangeNotice = useCallback(async () => {
    setIpChangeNotice(null);
    if (modeRef.current !== "user") return;
    try {
      await fetch("/api/auth/ip-alert/ack", {
        method: "POST",
        cache: "no-store",
      });
    } catch {
      // Bo qua neu mang tam gian doan.
    }
  }, []);

  const dismissSessionReplacedMessage = useCallback(() => {
    setSessionReplacedMessage(null);
  }, []);

  const logout = useCallback(async () => {
    if (syncTimerRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
    }
    try {
      await fetch("/api/auth/session", { method: "DELETE" });
    } catch {
      // Van chuyen ve man hinh dang nhap ke ca khi mang loi.
    }
    activeUserIdRef.current = null;
    modeRef.current = null;
    setAuthenticated(false);
    setMode(null);
    setUser(null);
    setVipActive(false);
    setVipExpiresAt(null);
    setVerified(false);
    setTier("free");
    setVipBgUrl(null);
    setCommunityRole("none");
    setGifAllowed(false);
    setAvatarCrop(DEFAULT_CROP_BOX);
    setBgCrop(DEFAULT_CROP_BOX);
    setVoiceBanExpiresAt(null);
    setVoiceBanReason(null);
    setCelebrationQueue([]);
    setIpChangeNotice(null);
    setSessionReplacedMessage(null);
    setPendingWarnings([]);
    setUnreadSupportCount(0);
    setBanNotice(null);
    setStorageScope("guest");
    prevVipRef.current = false;
    prevRoleRef.current = "none";
    celebrationUserIdRef.current = null;
    vipKnownRef.current = true;
    syncVipThemeStorage(false);
    router.replace("/login");
  }, [router]);

  const roleUnlockCelebration = celebrationQueue[0] ?? null;

  const value = useMemo<ViewerSessionState>(
    () => ({
      loaded,
      authenticated,
      mode,
      user,
      vipActive,
      vipExpiresAt,
      verified,
      tier,
      vipThemeEnabled,
      vipBgUrl,
      communityRole,
      gifAllowed,
      avatarCrop,
      bgCrop,
      voiceBanExpiresAt,
      voiceBanReason,
      roleUnlockCelebration,
      ipChangeNotice,
      sessionReplacedMessage,
      pendingWarnings,
      unreadSupportCount,
      banNotice,
      refreshSession,
      pulseNow,
      ackWarning,
      refreshSupportCount,
      updateAccountProfile,
      updateAvatar,
      updateVipBgUrl,
      toggleVipTheme,
      dismissIpChangeNotice,
      dismissSessionReplacedMessage,
      dismissRoleUnlockCelebration,
      logout,
    }),
    [
      loaded,
      authenticated,
      mode,
      user,
      vipActive,
      vipExpiresAt,
      verified,
      tier,
      vipThemeEnabled,
      vipBgUrl,
      communityRole,
      gifAllowed,
      avatarCrop,
      bgCrop,
      voiceBanExpiresAt,
      voiceBanReason,
      roleUnlockCelebration,
      ipChangeNotice,
      sessionReplacedMessage,
      pendingWarnings,
      unreadSupportCount,
      banNotice,
      refreshSession,
      pulseNow,
      ackWarning,
      refreshSupportCount,
      updateAccountProfile,
      updateAvatar,
      updateVipBgUrl,
      toggleVipTheme,
      dismissIpChangeNotice,
      dismissSessionReplacedMessage,
      dismissRoleUnlockCelebration,
      logout,
    ],
  );

  return <ViewerSessionContext.Provider value={value}>{children}</ViewerSessionContext.Provider>;
}

export function useViewerSession(): ViewerSessionState {
  return useContext(ViewerSessionContext);
}
