"use client";

import { useCallback, useEffect, useMemo } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { scopedKey, useLocalStorage, useStorageScope } from "@/lib/browser-store";

import {
  countAdminNotificationBadges,
  filterNoticesForViewer,
  isAdminNoticeUnread,
  markWarningAckedInHistory,
  mergeWarningHistory,
  type AdminWarningRecord,
} from "./admin-notifications-helpers";

interface AdminNotificationState {
  seenNoticeAt: number;
  warnings: AdminWarningRecord[];
}

const EMPTY_ADMIN_STATE: AdminNotificationState = {
  seenNoticeAt: 0,
  warnings: [],
};

function parseAdminNotificationState(value: unknown): AdminNotificationState | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<AdminNotificationState>;
  const warnings = Array.isArray(raw.warnings)
    ? raw.warnings.filter(
        (item): item is AdminWarningRecord =>
          Boolean(item) &&
          typeof item === "object" &&
          typeof (item as AdminWarningRecord).id === "string",
      )
    : [];
  return {
    seenNoticeAt:
      typeof raw.seenNoticeAt === "number" && Number.isFinite(raw.seenNoticeAt)
        ? raw.seenNoticeAt
        : 0,
    warnings,
  };
}

/**
 * Dong bo thong bao tu Admin (SystemNotice, DirectWarning history, tin nhan ho tro chua doc)
 * cho giao dien Tai khoan (/ho-so), trang /thong-bao va thanh dieu huong Sidebar/MobileBottomNav.
 */
export function useAdminNotifications() {
  const scope = useStorageScope();
  const { notices: rawNotices } = useSiteRuntime();
  const { mode, vipActive, pendingWarnings, unreadSupportCount, ackWarning } = useViewerSession();

  const storageKey = scopedKey("admin_notifications", scope);
  const [state, write] = useLocalStorage<AdminNotificationState>(
    storageKey,
    EMPTY_ADMIN_STATE,
    parseAdminNotificationState,
  );

  // Luu lai lich su canh bao nhan duoc theo pham vi nguoi dung de xem lai sau khi da bam "Da hieu".
  useEffect(() => {
    if (pendingWarnings.length === 0) return;
    write((current) => {
      const merged = mergeWarningHistory<AdminWarningRecord>(current.warnings, pendingWarnings);
      const changed =
        merged.length !== current.warnings.length ||
        merged.some((item, idx) => item.id !== current.warnings[idx]?.id);
      return changed ? { ...current, warnings: merged } : current;
    });
  }, [pendingWarnings, write]);

  const effectiveVip = mode === "user" && vipActive;
  const notices = useMemo(
    () => filterNoticesForViewer(rawNotices, effectiveVip),
    [rawNotices, effectiveVip],
  );

  const combinedWarnings = useMemo(
    () => mergeWarningHistory<AdminWarningRecord>(state.warnings, pendingWarnings),
    [state.warnings, pendingWarnings],
  );

  const unseenNoticesCount = useMemo(
    () => notices.filter((n) => isAdminNoticeUnread(n, state.seenNoticeAt)).length,
    [notices, state.seenNoticeAt],
  );

  const adminUnreadCount = useMemo(
    () =>
      countAdminNotificationBadges({
        notices,
        seenNoticeAt: state.seenNoticeAt,
        pendingWarningsCount: pendingWarnings.length,
        unreadSupportCount,
      }),
    [notices, state.seenNoticeAt, pendingWarnings.length, unreadSupportCount],
  );

  const markAllNoticesSeen = useCallback(() => {
    write((current) => {
      const newest = notices.reduce((max, item) => {
        const ts = item.createdAt ? Date.parse(item.createdAt) : 0;
        return Number.isFinite(ts) && ts > max ? ts : max;
      }, 0);
      const nextSeenAt = Math.max(Date.now(), newest);
      if (nextSeenAt <= current.seenNoticeAt) return current;
      return { ...current, seenNoticeAt: nextSeenAt };
    });
  }, [notices, write]);

  const acknowledgeWarning = useCallback(
    async (id: string) => {
      write((current) => ({
        ...current,
        warnings: markWarningAckedInHistory(current.warnings, id, Date.now()),
      }));
      await ackWarning(id);
    },
    [ackWarning, write],
  );

  return {
    notices,
    warnings: combinedWarnings,
    pendingWarnings,
    unreadSupportCount,
    seenNoticeAt: state.seenNoticeAt,
    unseenNoticesCount,
    adminUnreadCount,
    isNoticeUnread: (notice: (typeof notices)[number]) =>
      isAdminNoticeUnread(notice, state.seenNoticeAt),
    markAllNoticesSeen,
    acknowledgeWarning,
  };
}
