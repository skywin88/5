"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from "react";

import { LoginSuccessToast } from "@/components/auth/LoginSuccessToast";
import { RoleUnlockCelebration } from "@/components/auth/RoleUnlockCelebration";
import { useViewerSession, type ViewerWarning } from "@/components/auth/ViewerSessionProvider";
import { BellIcon, CloseIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";
import { listSocialNotifications, type SocialNotificationItem } from "@/lib/social-api";
import { useSocialNotifications } from "@/lib/use-social-notifications";

export const NOTIFICATION_TOAST_EVENT = "rapphim:notification-toast";

export interface NotificationToastPayload {
  id?: string | number;
  title: string;
  body?: string;
  href?: string;
  linkUrl?: string;
  actorName?: string;
  type?: string;
  onClickEvent?: string;
}

interface ToastEntry {
  id: string;
  title: string;
  body?: string;
  href: string;
  actorName?: string;
  onClickEvent?: string;
  exiting: boolean;
}

const TOAST_DURATION_MS = 4200;
const TOAST_EXIT_MS = 240;
const MAX_TOASTS = 3;
const SOCIAL_FALLBACK_POLL_MS = 45_000;
const INITIAL_ARM_DELAY_MS = 2500;

/** Phat su kien hien toast thong bao noi 4.2s roi thu gon vao muc /thong-bao. */
export function dispatchNotificationToast(payload: NotificationToastPayload): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(NOTIFICATION_TOAST_EVENT, { detail: payload }));
}

function sanitizeToastHref(raw?: string | null): string {
  if (typeof raw !== "string") return "/thong-bao";
  const trimmed = raw.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//") || trimmed.startsWith("/\\")) {
    return "/thong-bao";
  }
  return trimmed;
}

function resolveNotificationHref(item: SocialNotificationItem & { linkUrl?: string }): string {
  if (item.href) return sanitizeToastHref(item.href);
  if (item.linkUrl) return sanitizeToastHref(item.linkUrl);
  if (item.roomCode) return `/phim18/xem-chung/${encodeURIComponent(item.roomCode)}`;
  if (item.actorHandle) return `/u/${encodeURIComponent(item.actorHandle)}`;
  return "/thong-bao";
}

function NotificationToastCard({
  toast,
  onStartExit,
  onRemove,
}: {
  toast: ToastEntry;
  onStartExit: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(TOAST_DURATION_MS);
  const startedAtRef = useRef(0);

  useEffect(() => {
    if (toast.exiting) {
      const exitTimer = window.setTimeout(() => onRemove(toast.id), TOAST_EXIT_MS);
      return () => window.clearTimeout(exitTimer);
    }
    if (paused) return;
    startedAtRef.current = Date.now();
    const timer = window.setTimeout(() => onStartExit(toast.id), remainingRef.current);
    return () => {
      window.clearTimeout(timer);
      const elapsed = startedAtRef.current > 0 ? Date.now() - startedAtRef.current : 0;
      remainingRef.current = Math.max(0, remainingRef.current - elapsed);
    };
  }, [onRemove, onStartExit, paused, toast.exiting, toast.id]);

  const progressStyle = {
    "--toast-duration": `${TOAST_DURATION_MS}ms`,
    animationPlayState: paused || toast.exiting ? "paused" : "running",
  } as CSSProperties;

  const content = (
    <div className="flex items-start gap-2.5 px-3.5 py-3 pr-9">
      <span
        aria-hidden="true"
        className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-full border border-brand/35 bg-brand/15 text-brand"
      >
        <BellIcon width={15} height={15} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="line-clamp-1 text-xs font-bold text-fg">
          {toast.actorName ? `${toast.actorName} ` : ""}
          <span>{toast.title}</span>
        </p>
        {toast.body && <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted">{toast.body}</p>}
        <p className="mt-1 text-[10px] font-medium text-[var(--ux-mint,#7EE8C0)]">
          Chạm để xem · Đã lưu tại Thông báo
        </p>
      </div>
    </div>
  );

  return (
    <div
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
      className={`${
        toast.exiting ? "motion-toast-out" : "motion-toast-in"
      } pointer-events-auto relative overflow-hidden rounded-2xl border border-border bg-surface/95 text-fg shadow-[0_18px_44px_-12px_rgba(0,0,0,0.75)] backdrop-blur-xl transition-colors hover:border-brand/50`}
    >
      {toast.onClickEvent ? (
        <button
          type="button"
          onClick={() => {
            window.dispatchEvent(new CustomEvent(toast.onClickEvent!));
            onStartExit(toast.id);
          }}
          className="block w-full text-left"
        >
          {content}
        </button>
      ) : (
        <Link href={toast.href} onClick={() => onStartExit(toast.id)} className="block w-full">
          {content}
        </Link>
      )}
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onStartExit(toast.id);
        }}
        aria-label="Đóng thông báo"
        className="absolute right-2 top-2 grid size-6 place-items-center rounded-full text-muted transition hover:bg-chip-hover hover:text-fg"
      >
        <CloseIcon width={13} height={13} />
      </button>
      <div aria-hidden="true" className="h-[2.5px] w-full bg-border/60">
        <div
          className="motion-toast-progress h-full w-full bg-[var(--ux-mint,#7EE8C0)]"
          style={progressStyle}
        />
      </div>
    </div>
  );
}

interface SupportMessage {
  id: string;
  senderRole: "viewer" | "admin";
  senderName: string;
  message: string;
  createdAt: string | null;
}

interface SeverityTheme {
  label: string;
  cardBorder: string;
  badgeClass: string;
  accentBar: string;
}

function resolveSeverityTheme(severity: string): SeverityTheme {
  const norm = severity.trim().toLowerCase();
  if (norm === "critical" || norm === "danger" || norm === "high" || norm === "error") {
    return {
      label: "Khẩn cấp",
      cardBorder: "border-red-500/45",
      badgeClass: "border-red-500/40 bg-red-500/15 text-red-400",
      accentBar: "bg-red-500",
    };
  }
  if (norm === "warning" || norm === "warn" || norm === "medium") {
    return {
      label: "Cảnh báo",
      cardBorder: "border-amber-500/45",
      badgeClass: "border-amber-500/40 bg-amber-500/15 text-amber-300",
      accentBar: "bg-amber-400",
    };
  }
  return {
    label: "Thông báo",
    cardBorder: "border-brand/45",
    badgeClass: "border-brand/40 bg-brand/15 text-brand",
    accentBar: "bg-brand",
  };
}

const SUPPORT_POLL_INTERVAL_MS = 4000;

function extractSupportList(raw: unknown): unknown[] {
  if (Array.isArray(raw)) {
    const flattened: unknown[] = [];
    for (const entry of raw) {
      if (!entry || typeof entry !== "object") continue;
      const obj = entry as Record<string, unknown>;
      if (Array.isArray(obj.messages)) {
        for (const msg of obj.messages) {
          flattened.push(msg);
        }
      } else {
        flattened.push(entry);
      }
    }
    return flattened;
  }
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  if (Array.isArray(obj.messages)) return obj.messages;
  if (Array.isArray(obj.tickets)) return extractSupportList(obj.tickets);
  if (obj.thread && typeof obj.thread === "object") {
    const thread = obj.thread as Record<string, unknown>;
    if (Array.isArray(thread.messages)) return thread.messages;
  }
  if (Array.isArray(obj.items)) return extractSupportList(obj.items);
  return [];
}

function normalizeSupportMessages(raw: unknown): SupportMessage[] {
  const list = extractSupportList(raw);
  const parsed: Array<{ item: SupportMessage; ts: number; order: number }> = [];
  for (let i = 0; i < list.length; i += 1) {
    const entry = list[i];
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Record<string, unknown>;
    const rawMsg =
      (typeof item.content === "string" && item.content) ||
      (typeof item.message === "string" && item.message) ||
      (typeof item.body === "string" && item.body) ||
      "";
    if (!rawMsg.trim()) continue;

    const rawRole = String(
      item.senderType ?? item.senderRole ?? item.sender ?? item.from ?? "viewer",
    ).toLowerCase();
    const isAdmin =
      rawRole.includes("admin") ||
      rawRole.includes("staff") ||
      rawRole.includes("mod") ||
      rawRole.includes("support");

    const createdAt = typeof item.createdAt === "string" ? item.createdAt : null;
    const ts = createdAt ? Date.parse(createdAt) : Number.NaN;

    parsed.push({
      item: {
        id: typeof item.id === "string" && item.id ? item.id : `msg-${i}`,
        senderRole: isAdmin ? "admin" : "viewer",
        senderName:
          typeof item.senderName === "string" && item.senderName.trim()
            ? item.senderName.trim()
            : isAdmin
              ? "Quản trị viên"
              : "Bạn",
        message: rawMsg.trim(),
        createdAt,
      },
      ts: Number.isFinite(ts) ? ts : Number.MAX_SAFE_INTEGER,
      order: i,
    });
  }

  parsed.sort((a, b) => (a.ts !== b.ts ? a.ts - b.ts : a.order - b.order));
  return parsed.map((entry) => entry.item);
}

/**
 * Lop hien thi canh bao thoi gian thuc tu Admin, man hinh khoa tai khoan/IP
 * va ngan keo hop thu ho tro nguoi xem (mo bang su kien "rapphim:open-support"
 * hoac nut noi khi co tin nhan chua doc).
 */
export function ViewerAlertsMount() {
  const {
    mode,
    user,
    pendingWarnings,
    unreadSupportCount,
    banNotice,
    sessionReplacedMessage,
    roleUnlockCelebration,
    ackWarning,
    refreshSupportCount,
    dismissSessionReplacedMessage,
    dismissRoleUnlockCelebration,
    logout,
  } = useViewerSession();

  const { socialItems } = useSocialNotifications();
  const [supportOpen, setSupportOpen] = useState(false);
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loadingInbox, setLoadingInbox] = useState(false);
  const [sending, setSending] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [draft, setDraft] = useState("");
  const [supportError, setSupportError] = useState<string | null>(null);
  const [loadTick, setLoadTick] = useState(0);
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const prevUnreadCountRef = useRef(unreadSupportCount);
  const prevToastSupportCountRef = useRef(unreadSupportCount);
  const seenToastIdsRef = useRef<Set<string>>(new Set());
  const toastOwnerRef = useRef<string | null>(null);
  const toastArmedRef = useRef(false);
  const toastMountTimeRef = useRef(0);

  const enqueueToast = useCallback((payload: NotificationToastPayload) => {
    const title = payload.title?.trim();
    if (!title) return;
    const rawId = payload.id !== undefined && String(payload.id).trim() ? String(payload.id).trim() : "";
    if (rawId && seenToastIdsRef.current.has(rawId)) return;
    const id = rawId || `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    seenToastIdsRef.current.add(id);
    if (seenToastIdsRef.current.size > 200) {
      const oldest = seenToastIdsRef.current.values().next().value;
      if (oldest) seenToastIdsRef.current.delete(oldest);
    }
    const entry: ToastEntry = {
      id,
      title,
      body: payload.body?.trim() || undefined,
      href: sanitizeToastHref(payload.href || payload.linkUrl),
      actorName: payload.actorName?.trim() || undefined,
      onClickEvent: payload.onClickEvent,
      exiting: false,
    };
    setToasts((prev) => [entry, ...prev.filter((t) => t.id !== id)].slice(0, MAX_TOASTS));
  }, []);

  const startToastExit = useCallback((id: string) => {
    setToasts((prev) => prev.map((t) => (t.id === id ? { ...t, exiting: true } : t)));
  }, []);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const owner = mode === "user" && user?.id ? user.id : null;
    let clearTimer: number | null = null;
    if (toastOwnerRef.current !== owner) {
      toastOwnerRef.current = owner;
      seenToastIdsRef.current.clear();
      toastArmedRef.current = false;
      toastMountTimeRef.current = Date.now();
      clearTimer = window.setTimeout(() => setToasts((prev) => (prev.length > 0 ? [] : prev)), 0);
    }
    if (!owner) {
      return () => {
        if (clearTimer !== null) window.clearTimeout(clearTimer);
      };
    }
    const armTimer = window.setTimeout(() => {
      toastArmedRef.current = true;
    }, INITIAL_ARM_DELAY_MS);
    return () => {
      if (clearTimer !== null) window.clearTimeout(clearTimer);
      window.clearTimeout(armTimer);
    };
  }, [mode, user?.id]);

  // Nhan thong bao moi tu singleton SSE store (useSocialNotifications) va deduplicate theo id.
  useEffect(() => {
    if (mode !== "user" || !user?.id || socialItems.length === 0) return;
    if (!toastArmedRef.current) {
      const now = toastMountTimeRef.current || Date.now();
      const single = socialItems.length === 1 ? socialItems[0] : null;
      const singleTs = single?.createdAt ? Date.parse(single.createdAt) : Number.NaN;
      const isFreshRealtime =
        Boolean(single && !single.read && Number.isFinite(singleTs) && singleTs >= now - 5000);
      if (!isFreshRealtime) {
        for (const item of socialItems) {
          const id = String(item.id ?? "").trim();
          if (id) seenToastIdsRef.current.add(id);
        }
        toastArmedRef.current = true;
        return;
      }
      toastArmedRef.current = true;
    }
    const pending = socialItems.filter((item) => {
      const id = String(item.id ?? "").trim();
      return Boolean(id && !seenToastIdsRef.current.has(id) && !item.read);
    });
    if (pending.length === 0) return;
    const timer = window.setTimeout(() => {
      for (const item of pending) {
        enqueueToast({
          id: String(item.id).trim(),
          title: item.title,
          body: item.body,
          actorName: item.actorName,
          href: resolveNotificationHref(item as SocialNotificationItem & { linkUrl?: string }),
        });
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [enqueueToast, mode, socialItems, user?.id]);

  // Polling du phong nhe khi SSE tam rot mang (khong mo them EventSource thu hai).
  useEffect(() => {
    if (mode !== "user" || !user?.id) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      if (cancelled || document.visibilityState !== "visible") return;
      void listSocialNotifications()
        .then((list) => {
          if (cancelled || !toastArmedRef.current) return;
          const cutoff = (toastMountTimeRef.current || Date.now()) - 60_000;
          for (const item of list) {
            const id = String(item.id ?? "").trim();
            if (!id || seenToastIdsRef.current.has(id) || item.read) continue;
            const ts = item.createdAt ? Date.parse(item.createdAt) : Number.NaN;
            if (Number.isFinite(ts) && ts < cutoff) {
              seenToastIdsRef.current.add(id);
              continue;
            }
            enqueueToast({
              id,
              title: item.title,
              body: item.body,
              actorName: item.actorName,
              href: resolveNotificationHref(item as SocialNotificationItem & { linkUrl?: string }),
            });
          }
        })
        .catch(() => undefined);
    }, SOCIAL_FALLBACK_POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enqueueToast, mode, user?.id]);

  // Lang nghe custom event tu bat ky trang nao goi dispatchNotificationToast.
  useEffect(() => {
    const onToastEvent = (event: Event) => {
      const detail = (event as CustomEvent<NotificationToastPayload>).detail;
      if (detail && typeof detail.title === "string") {
        enqueueToast(detail);
      }
    };
    window.addEventListener(NOTIFICATION_TOAST_EVENT, onToastEvent);
    return () => window.removeEventListener(NOTIFICATION_TOAST_EVENT, onToastEvent);
  }, [enqueueToast]);

  // Hien toast khi Admin vua tra loi tin nhan ho tro moi.
  useEffect(() => {
    const prev = prevToastSupportCountRef.current;
    prevToastSupportCountRef.current = unreadSupportCount;
    if (unreadSupportCount <= prev || supportOpen) return;
    const timer = window.setTimeout(() => {
      enqueueToast({
        id: `support-${unreadSupportCount}-${Date.now()}`,
        title: "Phản hồi mới từ Hỗ trợ Admin",
        body: `Bạn có ${unreadSupportCount} tin nhắn hỗ trợ chưa đọc.`,
        href: "/thong-bao",
        onClickEvent: "rapphim:open-support",
      });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [enqueueToast, supportOpen, unreadSupportCount]);

  const openSupport = useCallback(() => {
    setSupportOpen(true);
    setConfirmClear(false);
    setSupportError(null);
    setLoadTick((n) => n + 1);
  }, []);

  const closeSupport = useCallback(() => {
    setSupportOpen(false);
    setConfirmClear(false);
  }, []);

  useEffect(() => {
    const onOpenSupport = () => openSupport();
    window.addEventListener("rapphim:open-support", onOpenSupport);
    return () => window.removeEventListener("rapphim:open-support", onOpenSupport);
  }, [openSupport]);

  useEffect(() => {
    if (!supportOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeSupport();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [supportOpen, closeSupport]);

  const fetchSupportInbox = useCallback(
    async (silent: boolean) => {
      if (!silent) setLoadingInbox(true);
      try {
        const res = await fetch("/api/auth/support", { cache: "no-store" });
        const json = (await res.json().catch(() => null)) as {
          data?: unknown;
          message?: string;
        } | null;

        if (!res.ok) {
          if (res.status === 404) {
            setMessages([]);
            setSupportError(null);
          } else if (!silent) {
            setSupportError(json?.message ?? "Không tải được hộp thư hỗ trợ.");
          }
          return;
        }

        setMessages(normalizeSupportMessages(json?.data));
        setSupportError(null);
        refreshSupportCount(0);
      } catch {
        if (!silent) {
          setSupportError("Không kết nối được tới máy chủ hỗ trợ.");
        }
      } finally {
        if (!silent) setLoadingInbox(false);
      }
    },
    [refreshSupportCount],
  );

  useEffect(() => {
    if (!supportOpen) return;
    let cancelled = false;

    const runInitial = async () => {
      if (cancelled) return;
      await fetchSupportInbox(false);
    };
    void runInitial();

    const intervalId = window.setInterval(() => {
      if (!cancelled && document.visibilityState === "visible") {
        void fetchSupportInbox(true);
      }
    }, SUPPORT_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [supportOpen, loadTick, fetchSupportInbox]);

  useEffect(() => {
    const prev = prevUnreadCountRef.current;
    prevUnreadCountRef.current = unreadSupportCount;
    if (supportOpen && unreadSupportCount > prev) {
      void fetchSupportInbox(true);
    }
  }, [unreadSupportCount, supportOpen, fetchSupportInbox]);

  const handleClearSupportHistory = useCallback(async () => {
    if (clearingHistory) return;
    setClearingHistory(true);
    setSupportError(null);
    try {
      const res = await fetch("/api/auth/support", {
        method: "DELETE",
        cache: "no-store",
      });
      const json = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        setSupportError(json?.message ?? "Không xoá được lịch sử tin nhắn hỗ trợ.");
        return;
      }
      setMessages([]);
      setConfirmClear(false);
      refreshSupportCount(0);
    } catch {
      setSupportError("Không kết nối được tới máy chủ khi xoá lịch sử.");
    } finally {
      setClearingHistory(false);
    }
  }, [clearingHistory, refreshSupportCount]);

  const handleSend = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const text = draft.trim();
      if (!text || sending) return;

      setSending(true);
      setSupportError(null);
      try {
        const res = await fetch("/api/auth/support", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ message: text }),
        });
        const json = (await res.json().catch(() => null)) as {
          data?: unknown;
          message?: string;
        } | null;

        if (!res.ok) {
          setSupportError(json?.message ?? "Không gửi được tin nhắn hỗ trợ.");
          return;
        }

        setDraft("");
        const updatedList = normalizeSupportMessages(json?.data);
        if (updatedList.length > 0) {
          setMessages((prev) => {
            const byId = new Map<string, SupportMessage>();
            for (const m of prev) byId.set(m.id, m);
            for (const m of updatedList) byId.set(m.id, m);
            return Array.from(byId.values());
          });
        }
        await fetchSupportInbox(true);
      } catch {
        setSupportError("Mất kết nối tới máy chủ hỗ trợ.");
      } finally {
        setSending(false);
      }
    },
    [draft, fetchSupportInbox, sending],
  );

  const activeWarning: ViewerWarning | null = pendingWarnings[0] ?? null;
  const warningTheme = activeWarning ? resolveSeverityTheme(activeWarning.severity) : null;

  return (
    <>
      <LoginSuccessToast />
      {toasts.length > 0 && !banNotice && (
        <div
          role="status"
          aria-live="polite"
          aria-label="Thông báo mới"
          className="ux pointer-events-none fixed left-1/2 top-[calc(0.75rem+env(safe-area-inset-top))] z-[168] flex w-[min(92vw,360px)] -translate-x-1/2 flex-col gap-2 md:left-auto md:right-6 md:top-5 md:translate-x-0"
        >
          {toasts.map((toast) => (
            <NotificationToastCard
              key={toast.id}
              toast={toast}
              onStartExit={startToastExit}
              onRemove={removeToast}
            />
          ))}
        </div>
      )}
      {roleUnlockCelebration && user && (
        <RoleUnlockCelebration
          variant={roleUnlockCelebration}
          userName={user.name}
          avatarUrl={user.avatarUrl}
          color={user.color}
          onDismiss={dismissRoleUnlockCelebration}
        />
      )}
      {/* Man hinh khoa khi tai khoan hoac IP bi han che */}
      {banNotice && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="viewer-ban-title"
          className="ux fixed inset-0 z-[160] grid place-items-center bg-canvas/92 p-4 backdrop-blur-xl"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-red-500/40 bg-surface/95 shadow-2xl">
            <div className="h-1 w-full bg-red-500" />
            <div className="p-6">
              <span className="inline-flex rounded-full border border-red-500/40 bg-red-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-red-400">
                {banNotice.ipBlocked ? "Hạn chế IP" : "Khoá tài khoản"}
              </span>
              <h2 id="viewer-ban-title" className="mt-3 text-lg font-bold text-fg">
                {banNotice.ipBlocked
                  ? "Truy cập từ địa chỉ IP này đã bị tạm chặn"
                  : "Tài khoản của bạn tạm thời bị khoá"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted">{banNotice.reason}</p>
              {banNotice.expiresAt && (
                <p className="mt-2 text-xs text-muted">
                  Thời hạn dự kiến: {relativeTime(banNotice.expiresAt) ?? banNotice.expiresAt}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={openSupport}
                  className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:brightness-110"
                >
                  Liên hệ hỗ trợ
                </button>
                {!banNotice.ipBlocked && (
                  <button
                    type="button"
                    onClick={() => void logout()}
                    className="rounded-full border border-border bg-chip px-4 py-2 text-xs font-semibold text-fg transition hover:bg-chip-hover"
                  >
                    Về trang đăng nhập
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Pop-up thong bao bi dang xuat do phien dang nhap moi (Single-Session Kick) */}
      {sessionReplacedMessage && !banNotice && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="viewer-session-replaced-title"
          className="ux fixed inset-0 z-[162] grid place-items-center bg-black/80 p-4 backdrop-blur-md"
        >
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-amber-500/45 bg-surface/95 shadow-2xl">
            <div className="h-1 w-full bg-amber-400" />
            <div className="p-6">
              <span className="inline-flex rounded-full border border-amber-500/45 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-amber-300">
                Phiên đăng nhập mới
              </span>
              <h2 id="viewer-session-replaced-title" className="mt-3 text-lg font-bold text-fg">
                Tài khoản đã đăng nhập trên thiết bị khác
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted">{sessionReplacedMessage}</p>

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2.5 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={dismissSessionReplacedMessage}
                  className="rounded-full border border-border bg-chip px-4 py-2 text-xs font-semibold text-fg transition hover:bg-chip-hover"
                >
                  Tiếp tục chế độ Khách
                </button>
                <button
                  type="button"
                  onClick={() => void logout()}
                  className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:brightness-110"
                >
                  Đăng nhập lại
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Hop thoai canh bao tu quan tri vien */}
      {activeWarning && warningTheme && !banNotice && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="viewer-warning-title"
          className="ux fixed inset-0 z-[155] grid place-items-center bg-black/75 p-4 backdrop-blur-md"
        >
          <div
            className={`motion-modal-in w-full max-w-md overflow-hidden rounded-2xl border bg-surface/97 shadow-2xl ${warningTheme.cardBorder}`}
          >
            <div className={`h-1 w-full ${warningTheme.accentBar}`} />
            <div className="p-5 sm:p-6">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider ${warningTheme.badgeClass}`}
                >
                  <BellIcon width={13} height={13} />
                  {warningTheme.label}
                </span>
                {pendingWarnings.length > 1 && (
                  <span className="rounded-full bg-chip px-2 py-0.5 text-[11px] font-medium text-muted">
                    Còn {pendingWarnings.length} thông báo
                  </span>
                )}
              </div>

              <h2 id="viewer-warning-title" className="mt-3 text-base font-bold text-fg sm:text-lg">
                {activeWarning.title}
              </h2>
              {activeWarning.message && (
                <p className="mt-2 whitespace-pre-line text-sm leading-6 text-muted">
                  {activeWarning.message}
                </p>
              )}
              {activeWarning.createdAt && (
                <p className="mt-2 text-[11px] text-muted" suppressHydrationWarning>
                  {relativeTime(activeWarning.createdAt) ?? activeWarning.createdAt}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={openSupport}
                  className="rounded-full border border-border bg-chip px-3.5 py-2 text-xs font-semibold text-fg transition hover:bg-chip-hover"
                >
                  Phản hồi hỗ trợ
                </button>
                <button
                  type="button"
                  onClick={() => void ackWarning(activeWarning.id)}
                  className="rounded-full bg-brand px-4 py-2 text-xs font-bold text-brand-fg transition hover:brightness-110"
                >
                  Đã hiểu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Vien thuoc ho tro noi goc duoi trai khi co phan hoi chua doc */}
      {unreadSupportCount > 0 && !supportOpen && !banNotice && (
        <button
          type="button"
          onClick={openSupport}
          aria-label={`Mở hộp thư hỗ trợ (${unreadSupportCount} tin chưa đọc)`}
          className="ux fixed bottom-[calc(5.75rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] left-4 z-40 inline-flex items-center gap-2 rounded-full border border-brand/45 bg-surface/90 px-3.5 py-2 text-xs font-semibold text-fg shadow-xl backdrop-blur-xl transition hover:border-brand hover:bg-surface-hover md:bottom-[calc(1.25rem+var(--ad-safe-bottom,0px))] md:left-[88px]"
        >
          <span className="grid size-5 place-items-center rounded-full bg-brand text-[10px] font-bold text-brand-fg">
            {unreadSupportCount > 9 ? "9+" : unreadSupportCount}
          </span>
          <span>Tin nhắn hỗ trợ</span>
        </button>
      )}

      {/* Ngan keo hop thu ho tro nguoi xem */}
      {supportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="support-drawer-title"
          className="ux fixed inset-0 z-[165] flex justify-end bg-black/65 backdrop-blur-sm"
        >
          <button
            type="button"
            aria-label="Đóng hộp thư hỗ trợ"
            onClick={closeSupport}
            className="flex-1 cursor-default"
          />
          <aside className="motion-fade-up flex h-full w-full max-w-md flex-col border-l border-border bg-surface/97 shadow-2xl">
            <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-5 py-4">
              <div className="min-w-0">
                <h2 id="support-drawer-title" className="text-base font-bold text-fg">
                  Hỗ trợ &amp; Phản hồi
                </h2>
                <p className="text-xs text-muted">
                  {mode === "user"
                    ? "Trao đổi trực tiếp với ban quản trị"
                    : "Kênh hỗ trợ phiên truy cập hiện tại"}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {messages.length > 0 &&
                  (confirmClear ? (
                    <button
                      type="button"
                      disabled={clearingHistory}
                      onClick={() => void handleClearSupportHistory()}
                      className="rounded-full border border-red-500/45 bg-red-500/20 px-3 py-1.5 text-[11px] font-bold text-red-300 transition hover:bg-red-500/30 disabled:opacity-50"
                    >
                      {clearingHistory ? "Đang xoá..." : "Xác nhận xoá?"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={clearingHistory}
                      onClick={() => setConfirmClear(true)}
                      className="rounded-full border border-red-500/35 bg-red-500/10 px-3 py-1.5 text-[11px] font-semibold text-red-400 transition hover:bg-red-500/20 disabled:opacity-50"
                    >
                      Xoá lịch sử tin nhắn
                    </button>
                  ))}
                <button
                  type="button"
                  onClick={() => setLoadTick((n) => n + 1)}
                  className="rounded-full bg-chip px-3 py-1.5 text-[11px] font-semibold text-fg transition hover:bg-chip-hover"
                >
                  Làm mới
                </button>
                <button
                  type="button"
                  onClick={closeSupport}
                  aria-label="Đóng"
                  className="grid size-8 place-items-center rounded-full text-muted transition hover:bg-surface-hover hover:text-fg"
                >
                  <CloseIcon width={17} height={17} />
                </button>
              </div>
            </header>

            <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
              {loadingInbox && messages.length === 0 ? (
                <div className="space-y-2.5">
                  <div className="skeleton h-14 rounded-2xl" />
                  <div className="skeleton h-14 w-4/5 rounded-2xl" />
                </div>
              ) : messages.length === 0 ? (
                <p className="rounded-2xl border border-border bg-canvas/50 px-4 py-5 text-center text-xs leading-6 text-muted">
                  Chưa có tin nhắn nào. Bạn có thể gửi yêu cầu hỗ trợ hoặc khiếu nại bên dưới để quản trị viên phản hồi.
                </p>
              ) : (
                messages.map((item) => {
                  const fromAdmin = item.senderRole === "admin";
                  return (
                    <div
                      key={item.id}
                      className={`flex flex-col ${fromAdmin ? "items-start" : "items-end"}`}
                    >
                      <span className="mb-1 px-1 text-[10px] font-medium text-muted">
                        {item.senderName}
                        {item.createdAt ? ` · ${relativeTime(item.createdAt) ?? item.createdAt}` : ""}
                      </span>
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          fromAdmin
                            ? "border border-border bg-surface-hover text-fg"
                            : "bg-brand font-medium text-brand-fg"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words">{item.message}</p>
                      </div>
                    </div>
                  );
                })
              )}

              {supportError && (
                <p role="alert" className="rounded-xl border border-red-500/35 bg-red-500/10 px-3 py-2 text-xs text-red-400">
                  {supportError}
                </p>
              )}
            </div>

            <form onSubmit={handleSend} className="border-t border-border p-4">
              <div className="flex items-end gap-2">
                <textarea
                  rows={2}
                  maxLength={800}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  aria-label="Nội dung cần hỗ trợ"
                  placeholder="Nhập nội dung cần hỗ trợ..."
                  disabled={sending}
                  className="min-h-[44px] flex-1 resize-none rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-fg outline-none placeholder:text-muted focus:border-brand/60 disabled:opacity-50"
                />
                <button
                  type="submit"
                  disabled={sending || draft.trim().length === 0}
                  className="h-10 shrink-0 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-40"
                >
                  {sending ? "Đang gửi..." : "Gửi"}
                </button>
              </div>
            </form>
          </aside>
        </div>
      )}
    </>
  );
}
