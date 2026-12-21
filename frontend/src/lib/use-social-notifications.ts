"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import {
  listSocialNotifications,
  markSocialNotificationsRead,
  type SocialNotificationItem,
} from "@/lib/social-api";

const EMPTY_SOCIAL_ITEMS: SocialNotificationItem[] = [];
const MAX_RECONNECT_DELAY_MS = 30_000;

let storeItems: SocialNotificationItem[] = EMPTY_SOCIAL_ITEMS;
const storeListeners = new Set<() => void>();
let subscriberCount = 0;
let activeMember = false;
let initialFetchDone = false;
let eventSource: EventSource | null = null;
let reconnectTimer: number | null = null;
let reconnectAttempt = 0;

function notifySocialSubscribers(): void {
  storeListeners.forEach((listener) => listener());
}

function setSocialItems(
  updater:
    | SocialNotificationItem[]
    | ((prev: SocialNotificationItem[]) => SocialNotificationItem[]),
): void {
  const next = typeof updater === "function" ? updater(storeItems) : updater;
  if (next === storeItems) return;
  storeItems = next;
  notifySocialSubscribers();
}

function subscribeSocialStore(listener: () => void): () => void {
  storeListeners.add(listener);
  return () => {
    storeListeners.delete(listener);
  };
}

function getSocialSnapshot(): SocialNotificationItem[] {
  return storeItems;
}

function getSocialServerSnapshot(): SocialNotificationItem[] {
  return EMPTY_SOCIAL_ITEMS;
}

function handleSocialSseMessage(event: MessageEvent<string>): void {
  try {
    const parsed = JSON.parse(event.data) as {
      notification?: SocialNotificationItem;
    } & Partial<SocialNotificationItem>;
    const item =
      parsed.notification ??
      (parsed.id && parsed.title ? (parsed as SocialNotificationItem) : null);
    if (!item) return;
    setSocialItems((prev) => {
      if (prev.some((existing) => String(existing.id) === String(item.id))) {
        return prev;
      }
      return [item, ...prev].slice(0, 50);
    });
  } catch {
    // Bo qua goi SSE khong phai JSON thong bao.
  }
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null && typeof window !== "undefined") {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function closeSocialStream(): void {
  clearReconnectTimer();
  if (eventSource) {
    eventSource.close();
    eventSource = null;
  }
  reconnectAttempt = 0;
}

function scheduleSocialReconnect(): void {
  if (typeof window === "undefined") return;
  if (reconnectTimer !== null || subscriberCount <= 0 || !activeMember) return;
  const delay = Math.min(MAX_RECONNECT_DELAY_MS, 1000 * 2 ** reconnectAttempt);
  reconnectAttempt = Math.min(reconnectAttempt + 1, 5);
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if (subscriberCount > 0 && activeMember) {
      openSocialEventSource();
    }
  }, delay);
}

function openSocialEventSource(): void {
  if (typeof EventSource === "undefined" || eventSource || !activeMember || subscriberCount <= 0) {
    return;
  }
  const es = new EventSource("/api/social/events");
  eventSource = es;
  es.onopen = () => {
    reconnectAttempt = 0;
  };
  es.addEventListener("notification", handleSocialSseMessage as EventListener);
  es.addEventListener("friend_request", handleSocialSseMessage as EventListener);
  es.addEventListener("room_invite", handleSocialSseMessage as EventListener);
  es.addEventListener("dm", handleSocialSseMessage as EventListener);
  es.onerror = () => {
    es.close();
    if (eventSource === es) {
      eventSource = null;
    }
    scheduleSocialReconnect();
  };
}

function acquireSocialNotifications(): () => void {
  subscriberCount += 1;
  activeMember = true;

  if (!initialFetchDone) {
    initialFetchDone = true;
    void listSocialNotifications()
      .then((list) => {
        if (activeMember && subscriberCount > 0) {
          setSocialItems(list);
        }
      })
      .catch(() => {
        if (activeMember && subscriberCount > 0) {
          setSocialItems(EMPTY_SOCIAL_ITEMS);
        }
      });
  }

  openSocialEventSource();

  return () => {
    subscriberCount = Math.max(0, subscriberCount - 1);
    if (subscriberCount === 0) {
      activeMember = false;
      initialFetchDone = false;
      closeSocialStream();
      storeItems = EMPTY_SOCIAL_ITEMS;
    }
  };
}

export function useSocialNotifications() {
  const { mode } = useViewerSession();
  const isMember = mode === "user";
  const items = useSyncExternalStore(
    subscribeSocialStore,
    getSocialSnapshot,
    getSocialServerSnapshot,
  );

  useEffect(() => {
    if (!isMember) return;
    return acquireSocialNotifications();
  }, [isMember]);

  const effectiveItems = useMemo(
    () => (isMember ? items : EMPTY_SOCIAL_ITEMS),
    [isMember, items],
  );

  const unreadSocialCount = useMemo(
    () => effectiveItems.filter((item) => !item.read).length,
    [effectiveItems],
  );

  const markAllSocialRead = useCallback(async () => {
    if (!isMember) return;
    setSocialItems((prev) => prev.map((item) => ({ ...item, read: true })));
    try {
      await markSocialNotificationsRead();
    } catch {
      // Giu trang thai da doc cuc bo neu endpoint tam chua san sang.
    }
  }, [isMember]);

  return {
    socialItems: effectiveItems,
    unreadSocialCount,
    markAllSocialRead,
  };
}
