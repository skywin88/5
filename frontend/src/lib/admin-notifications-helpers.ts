import type { SystemNotice } from "@/lib/ad-runtime";

export interface AdminWarningRecord {
  id: string;
  title: string;
  message: string;
  severity: string;
  createdAt?: string;
  target?: string;
  ackedAt?: number;
}

const DEFAULT_MAX_WARNINGS = 30;
const DEFAULT_MAX_GUEST_ACKED = 60;

/** Loc danh sach SystemNotice phu hop voi trang thai VIP cua nguoi xem, moi nhat len dau. */
export function filterNoticesForViewer(
  notices: readonly SystemNotice[],
  isVip: boolean,
): SystemNotice[] {
  return notices
    .filter((notice) => {
      if (!notice || !notice.id) return false;
      const target = (notice.target || "all").trim().toLowerCase();
      if (target === "vip") return isVip;
      return target === "all" || target === "";
    })
    .slice()
    .sort((a, b) => {
      const ta = Date.parse(a.createdAt || "");
      const tb = Date.parse(b.createdAt || "");
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0);
    });
}

/** Kiem tra mot thong bao he thong da duoc danh dau da doc hay chua. */
export function isAdminNoticeUnread(notice: SystemNotice, seenAt: number): boolean {
  if (!notice.createdAt) return seenAt === 0;
  const ts = Date.parse(notice.createdAt);
  return Number.isFinite(ts) ? ts > seenAt : seenAt === 0;
}

/** Gop lich su canh bao Admin nhan duoc, giu lai moc da xac nhan va khong trung ID. */
export function mergeWarningHistory<T extends { id: string; ackedAt?: number }>(
  existing: readonly T[],
  incoming: readonly T[],
  maxItems = DEFAULT_MAX_WARNINGS,
): T[] {
  const byId = new Map<string, T>();
  for (const item of existing) {
    if (item && item.id) {
      byId.set(item.id, item);
    }
  }
  for (const item of incoming) {
    if (!item || !item.id) continue;
    const prev = byId.get(item.id);
    byId.set(item.id, prev?.ackedAt ? { ...item, ackedAt: prev.ackedAt } : item);
  }
  return Array.from(byId.values()).slice(0, maxItems);
}

/** Danh dau mot canh bao trong lich su la da xac nhan. */
export function markWarningAckedInHistory<T extends { id: string; ackedAt?: number }>(
  existing: readonly T[],
  warningId: string,
  ackedAt: number,
): T[] {
  const cleanId = warningId.trim();
  if (!cleanId) return existing.slice();
  return existing.map((item) =>
    item.id === cleanId ? { ...item, ackedAt: item.ackedAt ?? ackedAt } : item,
  );
}

/** Loai bo cac canh bao toan he thong ma Guest da bam "Da hieu" de tranh lap popup. */
export function filterUnackedGuestWarnings<T extends { id: string }>(
  warnings: readonly T[],
  ackedIds: readonly string[],
): T[] {
  if (ackedIds.length === 0) return warnings.slice();
  const seen = new Set(ackedIds);
  return warnings.filter((w) => !seen.has(w.id));
}

/** Luu them ID canh bao Guest da xac nhan, gioi han do dai danh sach. */
export function appendGuestAckedWarningId(
  ackedIds: readonly string[],
  warningId: string,
  maxItems = DEFAULT_MAX_GUEST_ACKED,
): string[] {
  const cleanId = warningId.trim();
  if (!cleanId) return ackedIds.slice();
  const next = [cleanId, ...ackedIds.filter((id) => id !== cleanId)];
  return next.slice(0, maxItems);
}

/** Tinh tong so badge chua doc tu Admin: thong bao he thong + canh bao cho + tin nhan ho tro. */
export function countAdminNotificationBadges(params: {
  notices: readonly SystemNotice[];
  seenNoticeAt: number;
  pendingWarningsCount: number;
  unreadSupportCount: number;
}): number {
  const unseenNotices = params.notices.filter((n) =>
    isAdminNoticeUnread(n, params.seenNoticeAt),
  ).length;
  return (
    unseenNotices +
    Math.max(0, params.pendingWarningsCount) +
    Math.max(0, params.unreadSupportCount)
  );
}
