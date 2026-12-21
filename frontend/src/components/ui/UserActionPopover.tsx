"use client";

import { MessageSquare, User, UserCheck, UserPlus, Video } from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
  resolveAvatarBadges,
  type AvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import { sendFriendRequest, SocialApiError } from "@/lib/social-api";

export interface UserActionPopoverProps {
  userId?: string | null;
  handle?: string | null;
  displayName: string;
  avatarUrl?: string | null;
  avatarCrop?: ImageCropBox | null;
  fallbackColor?: string;
  badge?: AvatarBadge | string | null;
  badges?: AvatarBadge[];
  vipActive?: boolean;
  communityRole?: string | null;
  isSuperVip?: boolean;
  roleLabel?: string | null;
  adultMode?: boolean;
  isSelf?: boolean;
  profileHref?: string;
  triggerClassName?: string;
  ariaLabel?: string;
  children: ReactNode;
}

const POPOVER_MARGIN_PX = 8;
const POPOVER_OFFSET_PX = 8;
const POPOVER_MAX_WIDTH_PX = 252;
const ESTIMATED_HEIGHT_PX = 228;

interface PopoverCoords {
  top: number;
  left: number;
  width: number;
  originX: number;
  originY: number;
}

function computePopoverCoords(
  triggerRect: DOMRect,
  measuredHeight: number,
  viewportW: number,
  viewportH: number,
): PopoverCoords {
  const width = Math.min(POPOVER_MAX_WIDTH_PX, Math.max(200, viewportW - POPOVER_MARGIN_PX * 2));
  const rawLeft = triggerRect.left;
  const left = Math.min(
    Math.max(POPOVER_MARGIN_PX, rawLeft),
    Math.max(POPOVER_MARGIN_PX, viewportW - width - POPOVER_MARGIN_PX),
  );

  const spaceBelow = viewportH - triggerRect.bottom - POPOVER_OFFSET_PX - POPOVER_MARGIN_PX;
  const spaceAbove = triggerRect.top - POPOVER_OFFSET_PX - POPOVER_MARGIN_PX;
  const openAbove = spaceBelow < measuredHeight && spaceAbove > spaceBelow;

  const rawTop = openAbove
    ? triggerRect.top - measuredHeight - POPOVER_OFFSET_PX
    : triggerRect.bottom + POPOVER_OFFSET_PX;
  const top = Math.min(
    Math.max(POPOVER_MARGIN_PX, rawTop),
    Math.max(POPOVER_MARGIN_PX, viewportH - measuredHeight - POPOVER_MARGIN_PX),
  );

  const triggerCenterX = triggerRect.left + triggerRect.width / 2;
  const originX = Math.min(width, Math.max(0, triggerCenterX - left));
  const originY = openAbove ? measuredHeight : 0;

  return { top, left, width, originX, originY };
}

/**
 * Menu thao tac nhanh khi bam vao avatar hoac ten thanh vien:
 * Xem ho so, Ket ban, Nhan tin va Moi xem chung (tu dong kep bien viewport mobile 375px).
 */
export function UserActionPopover({
  userId,
  handle,
  displayName,
  avatarUrl,
  avatarCrop = null,
  fallbackColor,
  badge = null,
  badges,
  vipActive = false,
  communityRole = null,
  isSuperVip = false,
  roleLabel = null,
  adultMode = false,
  isSelf,
  profileHref,
  triggerClassName = "",
  ariaLabel,
  children,
}: UserActionPopoverProps) {
  const { user: currentUser } = useViewerSession();
  const [open, setOpen] = useState(false);
  const [animatedIn, setAnimatedIn] = useState(false);
  const [friendState, setFriendState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const [friendError, setFriendError] = useState<string | null>(null);
  const [coords, setCoords] = useState<PopoverCoords | null>(null);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const popoverRef = useRef<HTMLDivElement | null>(null);

  const cleanUserId = (userId ?? "").trim();
  const cleanHandle = (handle ?? "").trim().replace(/^@+/, "");
  const profileKey = cleanHandle || cleanUserId;
  const selfFlag = Boolean(
    isSelf ?? (currentUser?.id && cleanUserId && currentUser.id === cleanUserId),
  );
  const resolvedBadges = useMemo(
    () =>
      resolveAvatarBadges({
        badge:
          typeof badge === "string" && badge.trim().toLowerCase() === "moderator"
            ? "mod"
            : badge,
        badges,
        vipActive,
        isSuperVip,
        communityRole,
      }),
    [badge, badges, communityRole, isSuperVip, vipActive],
  );
  const resolvedBadge = useMemo<AvatarBadge>(
    () =>
      resolvedBadges.includes("mod")
        ? "mod"
        : resolvedBadges.includes("vip")
          ? "vip"
          : resolveAvatarBadge({ badge, vipActive, communityRole }),
    [badge, communityRole, resolvedBadges, vipActive],
  );
  const showSuperVipPill = Boolean(isSuperVip && resolvedBadges.includes("vip"));

  const resolvedProfileHref = useMemo(() => {
    if (profileHref) return profileHref;
    if (!profileKey) return "";
    return adultMode
      ? `/phim18/kenh/${encodeURIComponent(profileKey)}`
      : `/u/${encodeURIComponent(profileKey)}`;
  }, [adultMode, profileHref, profileKey]);

  // shortcut: dung ?dm= khop SocialFriendsWorkspace.tsx:63 thay vi ?peer= de khong sua file ngoai pham vi.
  const dmHref = useMemo(() => {
    if (!cleanUserId) return "";
    return adultMode
      ? `/phim18/ban-be?dm=${encodeURIComponent(cleanUserId)}`
      : `/ban-be?dm=${encodeURIComponent(cleanUserId)}`;
  }, [adultMode, cleanUserId]);

  const inviteHref = useMemo(() => {
    if (!cleanUserId) return "";
    return adultMode
      ? `/phim18/xem-chung?invite=${encodeURIComponent(cleanUserId)}`
      : `/xem-chung?invite=${encodeURIComponent(cleanUserId)}`;
  }, [adultMode, cleanUserId]);

  const syncPopoverPosition = useCallback(() => {
    const triggerEl = triggerRef.current;
    const popoverEl = popoverRef.current;
    if (!triggerEl || !popoverEl) return;
    const rect = triggerEl.getBoundingClientRect();
    if (rect.bottom < 0 || rect.top > window.innerHeight) {
      setOpen(false);
      setAnimatedIn(false);
      return;
    }
    const next = computePopoverCoords(
      rect,
      popoverEl.offsetHeight || ESTIMATED_HEIGHT_PX,
      window.innerWidth,
      window.innerHeight,
    );
    popoverEl.style.top = `${Math.round(next.top)}px`;
    popoverEl.style.left = `${Math.round(next.left)}px`;
    popoverEl.style.width = `${Math.round(next.width)}px`;
    popoverEl.style.transformOrigin = `${Math.round(next.originX)}px ${Math.round(next.originY)}px`;
  }, []);

  const closeMenu = useCallback((restoreFocus = false) => {
    setOpen(false);
    setAnimatedIn(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const handleToggle = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      event.stopPropagation();
      if (open) {
        closeMenu(false);
        return;
      }
      const rect = event.currentTarget.getBoundingClientRect();
      setCoords(
        computePopoverCoords(
          rect,
          ESTIMATED_HEIGHT_PX,
          window.innerWidth,
          window.innerHeight,
        ),
      );
      setFriendError(null);
      setAnimatedIn(false);
      setOpen(true);
    },
    [closeMenu, open],
  );

  useLayoutEffect(() => {
    if (!open) return;
    syncPopoverPosition();
  }, [friendError, friendState, open, syncPopoverPosition]);

  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      setAnimatedIn(true);
    });

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (
        popoverRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      closeMenu(false);
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeMenu(true);
      }
    }

    function onViewportChange() {
      syncPopoverPosition();
    }

    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onViewportChange);
    window.addEventListener("scroll", onViewportChange, true);
    return () => {
      window.cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("scroll", onViewportChange, true);
    };
  }, [closeMenu, open, syncPopoverPosition]);

  const handleSendFriendRequest = useCallback(async () => {
    if (!cleanUserId || friendState === "busy" || friendState === "sent") return;
    setFriendState("busy");
    setFriendError(null);
    try {
      await sendFriendRequest(cleanUserId, cleanHandle || undefined);
      setFriendState("sent");
    } catch (err) {
      setFriendState("error");
      setFriendError(
        err instanceof SocialApiError && err.message
          ? err.message
          : "Không gửi được lời mời kết bạn.",
      );
    }
  }, [cleanHandle, cleanUserId, friendState]);

  if (!profileKey) {
    return <>{children}</>;
  }

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel ?? `Thao tác với ${displayName}`}
        onClick={handleToggle}
        className={`motion-btn inline-flex max-w-full cursor-pointer items-center text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand rounded-md ${triggerClassName}`}
      >
        {children}
      </button>

      {open &&
        coords &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={popoverRef}
            role="menu"
            aria-label={`Hồ sơ và thao tác của ${displayName}`}
            style={{
              position: "fixed",
              top: Math.round(coords.top),
              left: Math.round(coords.left),
              width: Math.round(coords.width),
              transformOrigin: `${Math.round(coords.originX)}px ${Math.round(coords.originY)}px`,
            }}
            className={`motion-pop-in z-[120] rounded-xl border border-border bg-surface p-2 text-fg shadow-xl transition-[opacity,transform] duration-[160ms] ease-out motion-reduce:transition-none motion-reduce:scale-100 motion-reduce:opacity-100 ${
              animatedIn ? "scale-100 opacity-100" : "scale-95 opacity-0"
            }`}
          >
            <div className="flex items-center gap-2.5 border-b border-border/80 px-2 pb-2.5 pt-1">
              <AvatarWithFrame
                src={avatarUrl}
                alt={displayName}
                fallbackText={displayName}
                fallbackColor={fallbackColor}
                badge={resolvedBadge}
                crop={avatarCrop}
                size={36}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <p className="max-w-full truncate text-xs font-bold text-fg">{displayName}</p>
                  {resolvedBadges.includes("vip") && (
                    <>
                      <RoleBadgePill badge="vip" size="xs" />
                      {showSuperVipPill && (
                        <span className="vip-badge-supervip inline-flex shrink-0 items-center rounded-full px-1.5 py-0.5 text-[9px] font-black leading-none tracking-wider">
                          SUPERVIP
                        </span>
                      )}
                    </>
                  )}
                  {resolvedBadges.includes("mod") && <RoleBadgePill badge="mod" size="xs" />}
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-muted">
                  {cleanHandle && <span className="truncate">@{cleanHandle}</span>}
                  {roleLabel && (
                    <span className="shrink-0 rounded bg-brand/15 px-1.5 py-0.5 text-[9px] font-bold text-brand">
                      {roleLabel}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="mt-1.5 flex flex-col gap-0.5">
              {resolvedProfileHref && (
                <Link
                  href={resolvedProfileHref}
                  role="menuitem"
                  onClick={() => closeMenu(false)}
                  className="flex min-h-[36px] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-fg transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                >
                  <User className="size-3.5 shrink-0 text-muted" />
                  <span>Xem hồ sơ</span>
                </Link>
              )}

              {!selfFlag && cleanUserId && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    disabled={friendState === "busy" || friendState === "sent"}
                    onClick={() => void handleSendFriendRequest()}
                    className={`flex min-h-[36px] w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-75 ${
                      friendState === "sent"
                        ? "bg-emerald-500/12 text-emerald-300"
                        : "text-fg hover:bg-surface-hover"
                    }`}
                  >
                    {friendState === "sent" ? (
                      <UserCheck className="size-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <UserPlus className="size-3.5 shrink-0 text-muted" />
                    )}
                    <span>
                      {friendState === "busy"
                        ? "Đang gửi lời mời..."
                        : friendState === "sent"
                          ? "Đã gửi lời mời"
                          : "Kết bạn"}
                    </span>
                  </button>

                  {dmHref && (
                    <Link
                      href={dmHref}
                      role="menuitem"
                      onClick={() => closeMenu(false)}
                      className="flex min-h-[36px] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-fg transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <MessageSquare className="size-3.5 shrink-0 text-muted" />
                      <span>Nhắn tin</span>
                    </Link>
                  )}

                  {inviteHref && (
                    <Link
                      href={inviteHref}
                      role="menuitem"
                      onClick={() => closeMenu(false)}
                      className="flex min-h-[36px] items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-fg transition hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                    >
                      <Video className="size-3.5 shrink-0 text-brand" />
                      <span>Mời xem phim</span>
                    </Link>
                  )}
                </>
              )}
            </div>

            {friendError && (
              <p
                role="alert"
                className="mt-1.5 rounded-lg border border-red-500/35 bg-red-500/10 px-2.5 py-1.5 text-[11px] leading-snug text-red-400"
              >
                {friendError}
              </p>
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
