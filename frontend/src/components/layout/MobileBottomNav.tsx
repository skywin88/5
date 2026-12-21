/* Lucian UX/UI Prompt #041 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#041 */
"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { BrandMark } from "@/components/brand/BrandMark";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { useShell } from "@/components/layout/ShellContext";
import { AvatarWithFrame, resolveAvatarBadge } from "@/components/ui/AvatarWithFrame";
import {
  BookmarkIcon,
  CloseIcon,
  FilmIcon,
  HeadphonesIcon,
  HistoryIcon,
  MoonIcon,
  SunIcon,
  ThinAnimeIcon,
  ThinBellIcon,
  ThinBrowseIcon,
  ThinHomeIcon,
  ThinSearchIcon,
  ThinSeriesIcon,
  ThinTrendingIcon,
  ThinWatchTogetherIcon,
  TvShowIcon,
} from "@/components/ui/icons";
import { useAdminNotifications } from "@/lib/admin-notifications";
import { useNotifications } from "@/lib/notifications";
import { useProfile } from "@/lib/profile";
import { usePublicAdultConfig } from "@/lib/use-adult-public-config";
import { useSocialNotifications } from "@/lib/use-social-notifications";

function isTabActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

function CommunityChatIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
    </svg>
  );
}

/**
 * Thanh dieu huong noi dang vien thuoc phia duoi tren mobile (< md),
 * gom nut mo rong Danh muc (Anime, Phim ngan, Truyen hinh, Kho phim, Xu huong...).
 */
export function MobileBottomNav() {
  const pathname = usePathname() || "/";
  const { openSearch, searchOpen, toggleTheme } = useShell();
  const { site, studio } = useSiteRuntime();
  const { profile } = useProfile();
  const { mode, user, vipActive, communityRole } = useViewerSession();
  const { unreadCount: episodeUnreadCount } = useNotifications();
  const { adminUnreadCount, unreadSupportCount } = useAdminNotifications();
  const { unreadSocialCount } = useSocialNotifications();
  const adultConfig = usePublicAdultConfig();
  const totalUnread = episodeUnreadCount + adminUnreadCount + unreadSocialCount;
  const [openForPath, setOpenForPath] = useState<string | null>(null);
  const menuOpen = openForPath === pathname;
  const avatarUrl = mode === "user" ? (user?.avatarUrl ?? profile.avatarUrl ?? null) : null;
  const avatarBadge = resolveAvatarBadge({
    isVip: mode === "user" && vipActive,
    communityRole: mode === "user" ? communityRole : "none",
  });

  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpenForPath(null);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  const exploreItems = useMemo(() => {
    const items = [
      { href: "/audio", label: "Audio", icon: <HeadphonesIcon width={18} height={18} /> },
      {
        href: "/danh-sach/tv-shows",
        label: "TV Shows",
        icon: <ThinSeriesIcon width={18} height={18} />,
      },
      ...(!studio.navFooter.hideTvLink
        ? [{ href: "/truyen-hinh", label: "Truyền hình", icon: <TvShowIcon width={18} height={18} /> }]
        : []),
      { href: "/duyet", label: "Kho phim", icon: <ThinBrowseIcon width={18} height={18} /> },
      { href: "/kham-pha", label: "Xu hướng", icon: <ThinTrendingIcon width={18} height={18} /> },
      {
        href: "/cong-dong",
        label: "Cộng đồng",
        icon: <CommunityChatIcon className="size-[18px]" />,
      },
      {
        href: "/ban-be",
        label: "Bạn bè",
        icon: <CommunityChatIcon className="size-[18px]" />,
      },
      { href: "/dang-xem", label: "Đang xem", icon: <HistoryIcon width={18} height={18} /> },
      { href: "/da-luu", label: "Đã lưu", icon: <BookmarkIcon width={18} height={18} /> },
      { href: "/thong-bao", label: "Thông báo", icon: <ThinBellIcon width={18} height={18} /> },
    ];
    return items;
  }, [studio.navFooter.hideTvLink]);

  // Hien thi day du 8 muc tren thanh pill mobile voi cuon ngang muot (khong xuong dong hay cat chu o man 360px).
  const homeActive = !searchOpen && !menuOpen && isTabActive(pathname, "/phimhay");
  const searchActive = searchOpen;
  const shortDramaActive = !searchOpen && !menuOpen && isTabActive(pathname, "/phim-ngan");
  const animeActive = !searchOpen && !menuOpen && isTabActive(pathname, "/anime");
  const watchRoomActive = !searchOpen && !menuOpen && isTabActive(pathname, "/xem-chung");
  const adultActive =
    adultConfig.enabled && !searchOpen && !menuOpen && isTabActive(pathname, "/phim18");
  const exploreRouteActive =
    !searchOpen &&
    !menuOpen &&
    (isTabActive(pathname, "/audio") ||
      isTabActive(pathname, "/truyen-hinh") ||
      isTabActive(pathname, "/danh-sach/tv-shows") ||
      isTabActive(pathname, "/duyet") ||
      isTabActive(pathname, "/kham-pha") ||
      isTabActive(pathname, "/cong-dong") ||
      isTabActive(pathname, "/ban-be") ||
      isTabActive(pathname, "/dang-xem") ||
      isTabActive(pathname, "/da-luu") ||
      isTabActive(pathname, "/thong-bao"));
  const menuActive = menuOpen || exploreRouteActive;
  const profileActive = !searchOpen && !menuOpen && isTabActive(pathname, "/ho-so");

  return (
    <>
      {menuOpen && (
        <div className="fixed inset-0 z-30 md:hidden">
          <button
            type="button"
            aria-label="Đóng danh mục"
            onClick={() => setOpenForPath(null)}
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
          />
          <div
            role="dialog"
            aria-label="Danh mục phim và tiện ích"
            className="motion-sheet-up fixed inset-x-3 bottom-[calc(5.1rem+max(12px,env(safe-area-inset-bottom))+var(--ad-safe-bottom,0px))] z-40 max-h-[75dvh] overflow-y-auto rounded-3xl border border-border bg-surface/97 p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <BrandMark logoUrl={site.logoUrl} alt={site.siteName} className="size-6 rounded-lg" />
                <BrandWordmark className="text-sm font-extrabold tracking-wide text-fg" />
                <span className="text-[11px] font-semibold text-muted">· Danh mục</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Đổi giao diện sáng/tối"
                  className="grid size-8 place-items-center rounded-full border border-border bg-chip text-fg transition hover:bg-chip-hover"
                >
                  <span className="icon-when-dark">
                    <SunIcon width={15} height={15} />
                  </span>
                  <span className="icon-when-light">
                    <MoonIcon width={15} height={15} />
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setOpenForPath(null)}
                  aria-label="Đóng"
                  className="grid size-8 place-items-center rounded-full bg-chip text-muted transition hover:text-fg"
                >
                  <CloseIcon width={15} height={15} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {exploreItems.map((item) => {
                const active = isTabActive(pathname, item.href);
                const showBadge = item.href === "/thong-bao" && totalUnread > 0;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setOpenForPath(null)}
                    className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? "border-brand/50 bg-brand/15 text-brand"
                        : "border-border bg-canvas/55 text-fg/90 hover:border-brand/35 hover:bg-surface-hover"
                    }`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {showBadge && (
                      <span
                        suppressHydrationWarning
                        className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold leading-none text-brand-fg"
                      >
                        {totalUnread > 9 ? "9+" : totalUnread}
                      </span>
                    )}
                  </Link>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setOpenForPath(null);
                  window.dispatchEvent(new CustomEvent("rapphim:open-support"));
                }}
                className="flex items-center gap-2.5 rounded-2xl border border-border bg-canvas/55 px-3 py-2.5 text-xs font-semibold text-fg/90 transition hover:border-brand/35 hover:bg-surface-hover"
              >
                <span className="shrink-0 text-brand">
                  <ThinBellIcon width={18} height={18} />
                </span>
                <span className="min-w-0 flex-1 truncate text-left">Hỗ trợ Admin</span>
                {unreadSupportCount > 0 && (
                  <span
                    suppressHydrationWarning
                    className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 text-[10px] font-bold leading-none text-brand-fg"
                  >
                    {unreadSupportCount > 9 ? "9+" : unreadSupportCount}
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      <nav
        aria-label="Điều hướng di động"
        className="ux mobile-bottom-pill fixed inset-x-1.5 bottom-[calc(max(12px,env(safe-area-inset-bottom))+var(--ad-safe-bottom,0px))] z-40 flex items-center rounded-full border border-border bg-surface/92 px-1 py-1.5 backdrop-blur-xl sm:inset-x-3 md:hidden"
      >
        <ul className="m-0 flex min-w-0 flex-1 list-none items-center gap-0.5 overflow-x-auto no-scrollbar snap-x overscroll-x-contain px-0.5 p-0">
          <li className="min-w-[54px] flex-1 shrink-0 snap-center">
            <Link
              href="/phimhay"
              aria-label="Trang chủ"
              aria-current={homeActive ? "page" : undefined}
              data-active={homeActive}
              onClick={() => setOpenForPath(null)}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
                homeActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <ThinHomeIcon className="size-[17px]" />
              </span>
              <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Trang chủ
              </span>
              {homeActive && (
                <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
              )}
            </Link>
          </li>

          <li className="min-w-[54px] flex-1 shrink-0 snap-center">
            <button
              type="button"
              onClick={() => {
                setOpenForPath(null);
                openSearch();
              }}
              aria-label="Tìm kiếm"
              data-active={searchActive}
              className={`u041-item relative flex min-h-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-full px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
                searchActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <ThinSearchIcon className="size-[17px]" />
              </span>
              <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Tìm kiếm
              </span>
              {searchActive && (
                <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
              )}
            </button>
          </li>

          <li className="min-w-[54px] flex-1 shrink-0 snap-center">
            <Link
              href="/phim-ngan"
              aria-label="Phim ngắn"
              aria-current={shortDramaActive ? "page" : undefined}
              data-active={shortDramaActive}
              onClick={() => setOpenForPath(null)}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
                shortDramaActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <FilmIcon className="size-[17px]" />
              </span>
              <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Phim ngắn
              </span>
              {shortDramaActive && (
                <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
              )}
            </Link>
          </li>

          <li className="min-w-[54px] flex-1 shrink-0 snap-center">
            <Link
              href="/anime"
              aria-label="Anime"
              aria-current={animeActive ? "page" : undefined}
              data-active={animeActive}
              onClick={() => setOpenForPath(null)}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
                animeActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <ThinAnimeIcon className="size-[17px]" />
              </span>
              <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Anime
              </span>
              {animeActive && (
                <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
              )}
            </Link>
          </li>

          <li className="min-w-[54px] flex-1 shrink-0 snap-center">
            <Link
              href="/xem-chung"
              aria-label="Xem chung"
              aria-current={watchRoomActive ? "page" : undefined}
              data-active={watchRoomActive}
              onClick={() => setOpenForPath(null)}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
                watchRoomActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <ThinWatchTogetherIcon className="size-[17px]" />
              </span>
              <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Xem chung
              </span>
              {watchRoomActive && (
                <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
              )}
            </Link>
          </li>

          {adultConfig.enabled && (
            <li className="min-w-[54px] flex-1 shrink-0 snap-center">
              <Link
                href="/phim18"
                aria-label="Phim 18+"
                aria-current={adultActive ? "page" : undefined}
                data-active={adultActive}
                onClick={() => setOpenForPath(null)}
                className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
                  adultActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
                }`}
              >
                <span className="u041-icon">
                  <span className="grid size-[17px] place-items-center rounded border border-current/55 text-[7.5px] font-black leading-none">
                    18+
                  </span>
                </span>
                <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                  Phim 18+
                </span>
                {adultActive && (
                  <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
                )}
              </Link>
            </li>
          )}

          <li className="min-w-[54px] flex-1 shrink-0 snap-center">
            <button
              type="button"
              onClick={() => setOpenForPath((prev) => (prev === pathname ? null : pathname))}
              aria-label="Danh mục"
              aria-expanded={menuOpen}
              data-active={menuActive}
              className={`u041-item relative flex min-h-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-full px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
                menuActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon relative">
                <ThinBrowseIcon className="size-[17px]" />
                {totalUnread > 0 && (
                  <span
                    suppressHydrationWarning
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-1 grid min-w-3.5 place-items-center rounded-full bg-brand px-1 text-[9px] font-bold leading-3.5 text-brand-fg"
                  >
                    {totalUnread > 9 ? "9+" : totalUnread}
                  </span>
                )}
              </span>
              <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Danh mục
              </span>
              {menuActive && (
                <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
              )}
            </button>
          </li>
        </ul>

        <Link
          href="/ho-so"
          aria-label="Cá nhân"
          aria-current={profileActive ? "page" : undefined}
          data-active={profileActive}
          onClick={() => setOpenForPath(null)}
          className={`u041-item relative ml-0.5 flex min-h-[44px] w-[58px] shrink-0 flex-col items-center justify-center gap-0.5 rounded-full border-l border-border/60 bg-surface/95 px-1 pb-2 pt-1.5 transition-transform duration-150 ease-out active:scale-95 ${
            profileActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
          }`}
        >
          <span className="u041-icon relative inline-flex items-center justify-center">
            <AvatarWithFrame
              src={avatarUrl}
              alt={profile.name}
              fallbackText={profile.name}
              fallbackColor={profile.color}
              badge={avatarBadge}
              size={18}
            />
            {adminUnreadCount > 0 && (
              <span
                suppressHydrationWarning
                aria-hidden="true"
                className="absolute -right-1.5 -top-0.5 size-2 rounded-full bg-brand ring-2 ring-surface"
              />
            )}
          </span>
          <span className="whitespace-nowrap text-[9px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
            Cá nhân
          </span>
          {profileActive && (
            <span aria-hidden="true" className="absolute bottom-0.5 left-1/2 h-1 w-3 -translate-x-1/2 rounded-full bg-brand" />
          )}
        </Link>
      </nav>
    </>
  );
}
