/* Lucian UX/UI Prompt #040 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#040 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
  type MouseEvent,
  type ReactNode,
} from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { BrandMark } from "@/components/brand/BrandMark";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { MobileBottomNav } from "@/components/layout/MobileBottomNav";
import { useShell } from "@/components/layout/ShellContext";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import {
  BookmarkIcon,
  FilmIcon,
  HeadphonesIcon,
  HistoryIcon,
  LogOutIcon,
  MoonIcon,
  SunIcon,
  ThinAnimeIcon,
  ThinBellIcon,
  ThinBrowseIcon,
  ThinHomeIcon,
  ThinSearchIcon,
  ThinTrendingIcon,
  ThinWatchTogetherIcon,
  TvShowIcon,
} from "@/components/ui/icons";
import { isAdminPagePath } from "@/lib/admin-auth";
import { useFavorites, useWatchHistory } from "@/lib/library";
import { useAdminNotifications } from "@/lib/admin-notifications";
import { useNotifications } from "@/lib/notifications";
import { useProfile } from "@/lib/profile";
import { usePublicAdultConfig } from "@/lib/use-adult-public-config";
import { useSocialNotifications } from "@/lib/use-social-notifications";

interface NavItem {
  href: string;
  label: string;
  icon: ReactNode;
  badge?: string;
}

function CommunityIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.65}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      width={22}
      height={22}
    >
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
    </svg>
  );
}

function AdultBadgeIcon() {
  return (
    <span
      aria-hidden="true"
      className="grid size-[22px] place-items-center rounded-md border border-rose-500/60 bg-rose-500/15 text-[10px] font-black leading-none tracking-tight text-rose-400"
    >
      18+
    </span>
  );
}

const MAIN_NAV: NavItem[] = [
  { href: "/phimhay", label: "TRANG CHỦ", icon: <ThinHomeIcon /> },
  { href: "/tim-kiem", label: "TÌM KIẾM", icon: <ThinSearchIcon /> },
  { href: "/audio", label: "AUDIO", icon: <HeadphonesIcon /> },
  { href: "/phim-ngan", label: "PHIM NGẮN", icon: <FilmIcon width={20} height={20} /> },
  { href: "/anime", label: "ANIME", icon: <ThinAnimeIcon /> },
  { href: "/truyen-hinh", label: "TRUYỀN HÌNH", icon: <TvShowIcon width={22} height={22} /> },
  { href: "/kham-pha", label: "XU HƯỚNG", icon: <ThinTrendingIcon /> },
  { href: "/duyet", label: "KHO PHIM", icon: <ThinBrowseIcon /> },
  { href: "/cong-dong", label: "CỘNG ĐỒNG", icon: <CommunityIcon /> },
  { href: "/ban-be", label: "BẠN BÈ", icon: <CommunityIcon /> },
  {
    href: "/xem-chung",
    label: "XEM CHUNG",
    icon: <ThinWatchTogetherIcon />,
  },
];

/**
 * Floating Left Sidebar OTT: mac dinh thu gon thanh icon rail 72px,
 * truot mo rong kem nen kinh mo + gradient khi hover hoac focus.
 * Tren mobile hien thanh noi toi gian phia tren + thanh dieu huong duoi dang vien thuoc.
 */
export function Sidebar() {
  const pathname = usePathname() || "/";
  const isAdminRoute = isAdminPagePath(pathname);
  const { openSearch, theme, toggleTheme } = useShell();
  const { site, studio } = useSiteRuntime();
  const { unreadCount: episodeUnreadCount } = useNotifications();
  const { adminUnreadCount, unreadSupportCount } = useAdminNotifications();
  const { unreadSocialCount } = useSocialNotifications();
  const unreadCount = episodeUnreadCount + adminUnreadCount + unreadSocialCount;
  const { favorites } = useFavorites();
  const { history } = useWatchHistory();
  const { profile } = useProfile();
  const { mode, user, vipActive, communityRole, logout } = useViewerSession();
  const adultConfig = usePublicAdultConfig();
  const [isExpanded, setIsExpanded] = useState(false);
  const isHoveredRef = useRef(false);
  const collapseTimerRef = useRef<number | null>(null);

  const clearCollapseTimer = useCallback(() => {
    if (collapseTimerRef.current !== null) {
      window.clearTimeout(collapseTimerRef.current);
      collapseTimerRef.current = null;
    }
  }, []);

  const handlePointerEnter = useCallback(() => {
    isHoveredRef.current = true;
    clearCollapseTimer();
    setIsExpanded((prev) => (prev ? prev : true));
  }, [clearCollapseTimer]);

  const handlePointerMove = useCallback(() => {
    if (!isHoveredRef.current) {
      handlePointerEnter();
    }
  }, [handlePointerEnter]);

  const handlePointerLeave = useCallback(() => {
    isHoveredRef.current = false;
    clearCollapseTimer();
    collapseTimerRef.current = window.setTimeout(() => {
      collapseTimerRef.current = null;
      setIsExpanded(false);
    }, 110);
  }, [clearCollapseTimer]);

  const handleFocusCapture = useCallback(() => {
    clearCollapseTimer();
    setIsExpanded(true);
  }, [clearCollapseTimer]);

  const handleBlurCapture = useCallback(
    (event: FocusEvent<HTMLElement>) => {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && event.currentTarget.contains(nextTarget)) return;
      if (!isHoveredRef.current) {
        clearCollapseTimer();
        setIsExpanded(false);
      }
    },
    [clearCollapseTimer],
  );

  // Xoa focus sau khi bam bang chuot de :focus-within khong giu sidebar mo vinh vien.
  const handleClickCapture = useCallback((event: MouseEvent<HTMLElement>) => {
    if (event.detail > 0 && event.target instanceof HTMLElement) {
      const interactive = event.target.closest("a, button");
      if (interactive instanceof HTMLElement) {
        interactive.blur();
      }
    }
  }, []);

  useEffect(() => () => clearCollapseTimer(), [clearCollapseTimer]);
  const avatarUrl = mode === "user" ? (user?.avatarUrl ?? profile.avatarUrl ?? null) : null;
  const avatarBadge = resolveAvatarBadge({
    isVip: mode === "user" && vipActive,
    communityRole: mode === "user" ? communityRole : "none",
  });
  const accountLabel =
    mode === "guest" ? "Tài khoản Khách" : (user?.email ?? "Thành viên");

  const mainNav = useMemo(
    () =>
      MAIN_NAV.filter(
        (item) =>
          !(item.href === "/phim-ngan" && studio.navFooter.hideShortDramaLink) &&
          !(item.href === "/xem-chung" && studio.navFooter.hideWatchRoomLink) &&
          !(item.href === "/truyen-hinh" && studio.navFooter.hideTvLink),
      ),
    [
      studio.navFooter.hideShortDramaLink,
      studio.navFooter.hideTvLink,
      studio.navFooter.hideWatchRoomLink,
    ],
  );

  const libraryLinks = useMemo<NavItem[]>(() => {
    return [
      {
        href: "/dang-xem",
        label: "ĐANG XEM",
        icon: <HistoryIcon width={22} height={22} />,
        badge: history.length > 0 ? String(history.length) : undefined,
      },
      {
        href: "/da-luu",
        label: "ĐÃ LƯU",
        icon: <BookmarkIcon width={22} height={22} />,
        badge: favorites.length > 0 ? String(favorites.length) : undefined,
      },
    ];
  }, [history.length, favorites.length]);

  return (
    <>
      {/* Thanh dieu huong noi phia duoi tren mobile (<768px) */}
      {!isAdminRoute && <MobileBottomNav />}

      {/* Vung cam bien co dinh 18px o mep trai giup mo sidebar muot ma, khong rung giat */}
      <div
        aria-hidden="true"
        onMouseEnter={handlePointerEnter}
        onMouseLeave={handlePointerLeave}
        className={`fixed bottom-2 left-0 top-2 z-40 hidden w-[18px] md:block ${
          isExpanded ? "pointer-events-none" : "pointer-events-auto"
        }`}
      />

      {/* Thanh dieu huong desktop auto-tuck: trong suot cao & an vao mep trai khi nghi, truot mo kinh mo khi re chuot */}
      <aside
        aria-label="Điều hướng chính"
        data-expanded={isExpanded ? "true" : undefined}
        onMouseEnter={handlePointerEnter}
        onMouseMove={handlePointerMove}
        onMouseLeave={handlePointerLeave}
        onFocusCapture={handleFocusCapture}
        onBlurCapture={handleBlurCapture}
        onClickCapture={handleClickCapture}
        className="ux u040-rail group/rail fixed bottom-2 left-0 top-2 z-40 hidden flex-col py-2 md:flex"
      >
        <span aria-hidden="true" className="u040-handle" />
        <div className="u040-content flex min-h-0 flex-1 flex-col overflow-hidden">
          {/* Logo tren cung */}
        <Link
          href="/"
          aria-label={`${site.siteName} - Trang chủ`}
          className="mb-1.5 flex h-10 shrink-0 items-center gap-3 px-[18px]"
        >
          <BrandMark logoUrl={site.logoUrl} alt={site.siteName} className="size-8" />
          <BrandWordmark className="u040-label whitespace-nowrap text-base font-extrabold tracking-[0.12em] text-fg" />
        </Link>

        {/* Danh muc chinh: co dan theo chieu cao khung nhin de khong cat nut duoi o laptop 720p-820p */}
        <nav className="no-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5">
          {mainNav.map((item, idx) => {
            const active = isActive(pathname, item.href);
            const isSearchNav = item.href === "/tim-kiem";
            const style = { "--i": idx } as React.CSSProperties;

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={item.label}
                style={style}
                className={`u040-nav-item motion-btn relative flex min-h-[32px] max-h-[42px] flex-1 items-center gap-3 rounded-xl px-3 py-1 transition duration-200 focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  active
                    ? isSearchNav
                      ? "bg-sky-500/20 text-sky-300 shadow-[0_0_18px_rgba(56,189,248,0.22)]"
                      : "bg-sky-500/15 text-sky-400"
                    : isSearchNav
                      ? "group/search bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 hover:text-sky-200 hover:shadow-[0_0_16px_rgba(56,189,248,0.18)] active:scale-95"
                      : "text-fg/80 hover:bg-surface-hover/80 hover:text-fg"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-2 left-0 top-2 w-1 rounded-r-full bg-gradient-to-b from-sky-400 to-blue-600 shadow-[0_0_10px_rgba(56,189,248,0.6)]"
                  />
                )}
                <span
                  className={`shrink-0 transition-transform duration-300 ${
                    isSearchNav
                      ? `text-sky-400 group-hover/search:scale-110 group-hover/search:-rotate-12 group-active/search:scale-95 ${
                          active ? "animate-pulse" : ""
                        }`
                      : ""
                  }`}
                >
                  {item.icon}
                </span>
                <span className="u040-label whitespace-nowrap text-[13px] font-semibold tracking-[0.08em]">
                  {item.label}
                </span>
              </Link>
            );
          })}

          <div className="my-0.5 shrink-0 px-2">
            <hr className="border-border" />
          </div>

          {libraryLinks.map((item, idx) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={item.label}
                style={{ "--i": mainNav.length + idx } as React.CSSProperties}
                className={`u040-nav-item motion-btn relative flex min-h-[32px] max-h-[42px] flex-1 items-center gap-3 rounded-xl px-3 py-1 transition focus-visible:outline-2 focus-visible:outline-sky-400 ${
                  active
                    ? "bg-sky-500/15 text-sky-400"
                    : "text-muted hover:bg-surface-hover/80 hover:text-fg"
                }`}
              >
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute bottom-2 left-0 top-2 w-1 rounded-r-full bg-gradient-to-b from-sky-400 to-blue-600"
                  />
                )}
                <span className="shrink-0">{item.icon}</span>
                <span className="u040-label flex flex-1 items-center justify-between whitespace-nowrap text-[12.5px] font-semibold tracking-[0.08em]">
                  <span>{item.label}</span>
                  {item.badge && (
                    <span
                      suppressHydrationWarning
                      className="rounded-full bg-chip px-2 py-0.5 text-[11px] text-fg"
                    >
                      {item.badge}
                    </span>
                  )}
                </span>
              </Link>
            );
          })}

          {adultConfig.enabled && (
            <>
              <div className="my-0.5 shrink-0 px-2">
                <hr className="border-rose-500/25" />
              </div>
              <Link
                href="/phim18"
                aria-current={isActive(pathname, "/phim18") ? "page" : undefined}
                title="VuaPhimX (18+)"
                aria-label="VuaPhimX (18+)"
                className={`u040-nav-item motion-btn relative flex min-h-[34px] max-h-[42px] shrink-0 items-center gap-3 rounded-xl border px-3 py-1 transition duration-200 focus-visible:outline-2 focus-visible:outline-rose-400 ${
                  isActive(pathname, "/phim18")
                    ? "border-rose-500/50 bg-rose-500/15 text-rose-300"
                    : "border-rose-500/20 bg-rose-500/5 text-fg/85 hover:border-rose-500/40 hover:bg-rose-500/15 hover:text-fg"
                }`}
              >
                <span className="shrink-0">
                  <AdultBadgeIcon />
                </span>
                <span className="u040-label flex flex-1 items-center justify-between whitespace-nowrap text-[13px] font-bold tracking-wide">
                  <BrandWordmark variant="adult" />
                  <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-black leading-none text-rose-400">
                    18+
                  </span>
                </span>
              </Link>
            </>
          )}
        </nav>

        {/* Duoi cung: Thong bao + Ho so + Tim nhanh / Giao dien / Dang xuat */}
        <div className="mt-1 shrink-0 space-y-1 border-t border-border px-2.5 pt-1.5">
          <Link
            href="/thong-bao"
            aria-current={isActive(pathname, "/thong-bao") ? "page" : undefined}
            title="Thông báo"
            className={`u040-nav-item motion-btn relative flex h-9 items-center gap-3 rounded-xl px-3 transition ${
              isActive(pathname, "/thong-bao")
                ? "bg-sky-500/15 text-sky-400"
                : "text-fg/80 hover:bg-surface-hover/80 hover:text-fg"
            }`}
          >
            <span className="relative shrink-0">
              <ThinBellIcon />
              {unreadCount > 0 && (
                <span
                  suppressHydrationWarning
                  className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-gradient-to-r from-sky-400 to-blue-600 px-1 text-[10px] font-bold leading-4 text-white shadow-[0_0_10px_rgba(37,99,235,0.55)]"
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </span>
            <span className="u040-label whitespace-nowrap text-[13px] font-semibold tracking-[0.06em]">
              Thông báo
            </span>
          </Link>

          <Link
            href="/ho-so"
            aria-current={isActive(pathname, "/ho-so") ? "page" : undefined}
            title={profile.name}
            className={`flex h-11 items-center gap-3 rounded-xl px-2.5 transition ${
              isActive(pathname, "/ho-so")
                ? "bg-brand/15 text-brand"
                : "text-fg/85 hover:bg-surface-hover/80 hover:text-fg"
            }`}
          >
            <AvatarWithFrame
              src={avatarUrl}
              alt={profile.name}
              fallbackText={profile.name}
              fallbackColor={profile.color}
              badge={avatarBadge}
              size={30}
            />
            <span className="u040-label min-w-0 flex-1 whitespace-nowrap">
              <span className="flex items-center gap-1.5" suppressHydrationWarning>
                <span className="truncate text-[13px] font-semibold text-fg">{profile.name}</span>
                {mode === "user" && vipActive && (
                  <span className="vip-badge-supervip shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-black leading-none tracking-wider">
                    SUPERVIP
                  </span>
                )}
                {mode === "user" && communityRole === "mod" && (
                  <RoleBadgePill badge="mod" size="xs" />
                )}
              </span>
              <span className="block truncate text-[11px] text-muted" suppressHydrationWarning>
                {unreadSupportCount > 0 ? `${unreadSupportCount} tin hỗ trợ mới · ` : ""}
                {accountLabel}
              </span>
            </span>
          </Link>

          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={openSearch}
              title="Tìm kiếm nhanh (Ctrl+K)"
              className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 text-xs text-sky-300 transition hover:border-sky-400/50 hover:bg-sky-500/20 hover:text-white"
            >
              <ThinSearchIcon width={16} height={16} className="shrink-0 text-sky-400" />
              <span className="u040-label flex items-center gap-1 whitespace-nowrap text-xs font-medium">
                <span>Tìm nhanh</span>
                <kbd className="rounded border border-sky-400/35 bg-sky-500/15 px-1 text-[10px] text-sky-200">
                  /
                </kbd>
              </span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={theme === "dark" ? "Chuyển chế độ sáng" : "Chuyển chế độ tối"}
              aria-label="Đổi giao diện sáng/tối"
              className="u040-label grid size-9 shrink-0 place-items-center rounded-xl text-muted transition hover:bg-surface-hover/80 hover:text-fg"
            >
              <span className="icon-when-dark">
                <SunIcon width={16} height={16} />
              </span>
              <span className="icon-when-light">
                <MoonIcon width={16} height={16} />
              </span>
            </button>

            <button
              type="button"
              onClick={() => void logout()}
              title={mode === "guest" ? "Thoát phiên khách" : "Đăng xuất"}
              aria-label={mode === "guest" ? "Thoát phiên khách" : "Đăng xuất"}
              className="u040-label grid size-9 shrink-0 place-items-center rounded-xl text-red-400 transition hover:bg-red-500/15 focus-visible:outline-2 focus-visible:outline-brand"
            >
              <LogOutIcon width={16} height={16} />
            </button>
          </div>
        </div>
        </div>
      </aside>
    </>
  );
}

function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}
