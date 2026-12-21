"use client";

import {
  ArrowLeft,
  Bookmark,
  Flame,
  History,
  LogOut,
  MessageSquare,
  Phone,
  Search,
  ShieldCheck,
  Trophy,
  Upload,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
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

import { useSiteRuntime } from "@/components/ads/SiteRuntimeProvider";
import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { BrandMark } from "@/components/brand/BrandMark";
import { BrandWordmark } from "@/components/brand/BrandWordmark";
import { useShell } from "@/components/layout/ShellContext";
import { SiteFooter } from "@/components/layout/SiteFooter";
import { TvDeviceBoot } from "@/components/tv/TvDeviceBoot";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import {
  CloseIcon,
  FilmIcon,
  FilmReelIcon,
  LogOutIcon,
  MoonIcon,
  SunIcon,
  ThinAnimeIcon,
  ThinBellIcon,
  ThinBrowseIcon,
  ThinHomeIcon,
  ThinSearchIcon,
  ThinUserIcon,
  ThinWatchTogetherIcon,
} from "@/components/ui/icons";
import { listAdultCatalog, listAdultCategories } from "@/lib/adult-api";
import { sanitizeNeutralExitUrl } from "@/lib/adult-gate";
import type { AdultCategory, AdultVideoItem } from "@/lib/adult-types";
import { useAdminNotifications } from "@/lib/admin-notifications";
import { useNotifications } from "@/lib/notifications";
import { useProfile } from "@/lib/profile";
import { useSocialNotifications } from "@/lib/use-social-notifications";

export interface AdultShellChromeProps {
  neutralExitUrl: string;
  quickExitEscEnabled: boolean;
  rtaLabel?: string;
  children: ReactNode;
}

interface SidebarNavItem {
  key: string;
  href?: string;
  label: string;
  icon: ReactNode;
  kind?: "link" | "categories" | "exit";
}

function isNavActive(pathname: string, href: string): boolean {
  if (href === "/phim18") return pathname === "/phim18";
  return pathname === href || pathname.startsWith(`${href}/`);
}

const CATEGORY_DRAWER_LINKS = [
  { href: "/phim18/video", label: "Video dài", icon: <FilmReelIcon className="size-4 text-brand" /> },
  { href: "/phim18/moi", label: "Mới cập nhật", icon: <Flame className="size-4 text-brand" /> },
  { href: "/phim18/hentai", label: "Hentai", icon: <Flame className="size-4 text-brand" /> },
  {
    href: "/phim18/xem-chung",
    label: "Xem chung",
    icon: <Users className="size-4 text-brand" />,
  },
  { href: "/phim18/ban-be", label: "Bạn bè", icon: <Users className="size-4 text-brand" /> },
  {
    href: "/phim18/bang-xep-hang",
    label: "Bảng xếp hạng",
    icon: <Trophy className="size-4 text-brand" />,
  },
  {
    href: "/phim18/cong-dong",
    label: "Cộng đồng",
    icon: <MessageSquare className="size-4 text-brand" />,
  },
  {
    href: "/phim18/quy-dinh",
    label: "Quy định",
    icon: <ShieldCheck className="size-4 text-brand" />,
  },
  { href: "/phim18/lien-he", label: "Liên hệ", icon: <Phone className="size-4 text-brand" /> },
] as const;

export function AdultShellChrome({
  neutralExitUrl,
  quickExitEscEnabled,
  children,
}: AdultShellChromeProps) {
  const pathname = usePathname() || "/phim18";
  const router = useRouter();
  const { theme, toggleTheme } = useShell();
  const { site } = useSiteRuntime();
  const { unreadCount: episodeUnreadCount } = useNotifications();
  const { adminUnreadCount, unreadSupportCount } = useAdminNotifications();
  const { unreadSocialCount } = useSocialNotifications();
  const unreadCount = episodeUnreadCount + adminUnreadCount + unreadSocialCount;
  const { profile } = useProfile();
  const { mode, user, vipActive, communityRole, logout } = useViewerSession();

  const [categoryDrawerOpen, setCategoryDrawerOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<AdultVideoItem[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [categories, setCategories] = useState<AdultCategory[]>([]);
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

  const safeExitUrl = useMemo(() => sanitizeNeutralExitUrl(neutralExitUrl), [neutralExitUrl]);
  const isHome = pathname === "/phim18";
  const isReels = pathname === "/phim18/clip-ngan" || pathname.startsWith("/phim18/clip-ngan/");
  const isFriendsRoute = pathname === "/phim18/ban-be" || pathname.startsWith("/phim18/ban-be/");

  const handleQuickExit = useCallback(() => {
    window.location.replace(safeExitUrl);
  }, [safeExitUrl]);

  // Tai danh muc 18+ dong cho ngan keo Danh muc VuaPhimX.
  useEffect(() => {
    let cancelled = false;
    void listAdultCategories()
      .then((list) => {
        if (!cancelled) {
          setCategories(list.filter((c) => c.enabled));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // Phim tat thoat nhanh (Esc) & mo tim kiem nhanh (Ctrl+K / "/").
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (quickExitEscEnabled) {
          event.preventDefault();
          handleQuickExit();
          return;
        }
        setCategoryDrawerOpen(false);
        setSearchOpen(false);
        return;
      }

      const target = event.target as HTMLElement | null;
      const typing =
        target?.tagName === "INPUT" ||
        target?.tagName === "TEXTAREA" ||
        target?.tagName === "SELECT" ||
        target?.isContentEditable === true;
      const slash = event.key === "/" && !typing;
      const commandK = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k";
      if (slash || commandK) {
        event.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handleQuickExit, quickExitEscEnabled]);

  // Tim kiem nhanh video 18+ trong khu vuc rieng tu.
  useEffect(() => {
    if (!searchOpen) return;
    let cancelled = false;
    const trimmed = searchQuery.trim();
    const timer = window.setTimeout(() => {
      setSearchLoading(true);
      void listAdultCatalog({
        q: trimmed || undefined,
        sort: trimmed ? "views" : "latest",
        page: 1,
        size: 8,
      })
        .then((res) => {
          if (!cancelled) setSearchResults(res.items);
        })
        .catch(() => {
          if (!cancelled) setSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setSearchLoading(false);
        });
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchOpen, searchQuery]);

  const topNavItems = useMemo<SidebarNavItem[]>(
    () => [
      { key: "home", href: "/phim18", label: "Trang chủ", icon: <ThinHomeIcon /> },
      {
        key: "reels",
        href: "/phim18/clip-ngan",
        label: "Reels",
        icon: <FilmIcon width={20} height={20} />,
      },
      { key: "video", href: "/phim18/video", label: "Video dài", icon: <FilmReelIcon /> },
      { key: "hentai", href: "/phim18/hentai", label: "Hentai", icon: <ThinAnimeIcon /> },
      {
        key: "rooms",
        href: "/phim18/xem-chung",
        label: "Xem chung",
        icon: <ThinWatchTogetherIcon />,
      },
      {
        key: "upload",
        href: "/phim18/dang-video",
        label: "Đăng video",
        icon: <Upload className="size-[21px]" />,
      },
      {
        key: "friends",
        href: "/phim18/ban-be",
        label: "Bạn bè",
        icon: <Users className="size-[21px]" />,
      },
      {
        key: "categories",
        label: "Danh mục",
        icon: <ThinBrowseIcon />,
        kind: "categories",
      },
      { key: "account", href: "/phim18/tai-khoan", label: "Tài khoản", icon: <ThinUserIcon /> },
      {
        key: "back-main",
        href: "/phimhay",
        label: "Về VuaPhim",
        icon: <ArrowLeft className="size-[21px]" />,
      },
      {
        key: "quick-exit",
        label: quickExitEscEnabled ? "Thoát nhanh (Esc)" : "Thoát nhanh",
        icon: <LogOut className="size-[20px]" />,
        kind: "exit",
      },
    ],
    [quickExitEscEnabled],
  );

  const categoryRouteActive =
    isNavActive(pathname, "/phim18/hentai") ||
    isNavActive(pathname, "/phim18/xem-chung") ||
    isNavActive(pathname, "/phim18/ban-be") ||
    isNavActive(pathname, "/phim18/moi") ||
    isNavActive(pathname, "/phim18/bang-xep-hang") ||
    isNavActive(pathname, "/phim18/cong-dong") ||
    isNavActive(pathname, "/phim18/quy-dinh") ||
    isNavActive(pathname, "/phim18/lien-he") ||
    isNavActive(pathname, "/phim18/the-loai") ||
    isNavActive(pathname, "/phim18/dang-video") ||
    isNavActive(pathname, "/phim18/lich-su") ||
    isNavActive(pathname, "/phim18/da-luu");

  const closeCategories = useCallback(() => setCategoryDrawerOpen(false), []);
  const toggleCategories = useCallback(() => setCategoryDrawerOpen((prev) => !prev), []);
  const openQuickSearch = useCallback(() => setSearchOpen(true), []);
  const closeQuickSearch = useCallback(() => setSearchOpen(false), []);

  const handleQuickSearchSubmit = useCallback(
    (event?: { preventDefault?: () => void }) => {
      event?.preventDefault?.();
      const q = searchQuery.trim();
      setSearchOpen(false);
      router.push(q ? `/phim18/tim-kiem?q=${encodeURIComponent(q)}` : "/phim18/tim-kiem");
    },
    [router, searchQuery],
  );

  const mobileHomeActive = !categoryDrawerOpen && isNavActive(pathname, "/phim18");
  const mobileReelsActive = !categoryDrawerOpen && isNavActive(pathname, "/phim18/clip-ngan");
  const mobileWatchRoomActive = !categoryDrawerOpen && isNavActive(pathname, "/phim18/xem-chung");
  const mobileVideoActive = isNavActive(pathname, "/phim18/video");
  const mobileCategoryRouteActive =
    mobileVideoActive ||
    (categoryRouteActive && !isNavActive(pathname, "/phim18/xem-chung"));
  const mobileMenuActive = categoryDrawerOpen || mobileCategoryRouteActive;
  const mobileAccountActive = !categoryDrawerOpen && isNavActive(pathname, "/phim18/tai-khoan");

  return (
    <div className="flex min-h-screen flex-col bg-canvas text-fg antialiased">
      <TvDeviceBoot />

      {/* Thanh tren cung toi gian tren mobile (< md) */}
      {isReels ? (
        <div className="fixed right-3 top-[max(0.75rem,env(safe-area-inset-top))] z-40 flex items-center gap-1.5 md:hidden">
          <button
            type="button"
            onClick={openQuickSearch}
            aria-label="Tìm kiếm VuaPhimX"
            className="inline-flex h-8 items-center gap-1 rounded-full border border-white/15 bg-black/55 px-2.5 text-[11px] font-semibold text-white shadow-lg backdrop-blur-md transition-transform duration-150 active:scale-95"
          >
            <Search className="size-3.5 text-brand" />
            <span>Tìm kiếm</span>
          </button>
          <button
            type="button"
            onClick={handleQuickExit}
            title="Thoát nhanh"
            className="inline-flex h-8 items-center gap-1 rounded-full bg-rose-600/90 px-3 text-[11px] font-bold text-white shadow-lg backdrop-blur-md transition hover:bg-rose-500"
          >
            <LogOut className="size-3.5" />
            <span>Thoát</span>
          </button>
        </div>
      ) : (
        <header
          className={`z-30 flex h-14 items-center justify-between gap-2 px-3 md:hidden ${
            isHome
              ? "fixed inset-x-0 top-0 bg-gradient-to-b from-black/80 via-black/40 to-transparent"
              : "sticky top-0 border-b border-border bg-surface/85 backdrop-blur-xl"
          }`}
        >
          <Link href="/phim18" className="inline-flex shrink-0 items-center gap-1.5">
            <BrandMark logoUrl={site.logoUrl} alt="VuaPhimX" className="size-8" />
            <BrandWordmark
              variant="adult"
              className="text-sm font-extrabold tracking-wide text-white drop-shadow-xs"
            />
          </Link>

          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={openQuickSearch}
              aria-label="Tìm kiếm VuaPhimX"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-white/15 bg-surface/80 px-2.5 text-[11px] font-semibold text-fg backdrop-blur-md transition-transform duration-150 hover:border-brand/50 hover:text-brand active:scale-95"
            >
              <Search className="size-3.5 text-brand" />
              <span>Tìm kiếm</span>
            </button>
            <Link
              href="/phim18/dang-video"
              aria-label="Đăng video"
              title="Đăng video"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-brand px-2.5 text-[11px] font-bold text-brand-fg shadow-sm transition-transform duration-150 hover:brightness-105 active:scale-95"
            >
              <Upload className="size-3.5" />
              <span className="hidden sm:inline">Đăng video</span>
            </Link>
            <Link
              href="/phimhay"
              aria-label="Về VuaPhim"
              title="Về VuaPhim"
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-white/15 bg-black/45 px-2 text-[11px] font-semibold text-white backdrop-blur-md sm:px-2.5"
            >
              <ArrowLeft className="size-3.5" />
              <span className="hidden sm:inline">VuaPhim</span>
            </Link>
            <button
              type="button"
              onClick={handleQuickExit}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-rose-600 px-2.5 text-[11px] font-bold text-white shadow-md shadow-rose-950/40"
            >
              <LogOut className="size-3.5" />
              <span>Thoát</span>
            </button>
          </div>
        </header>
      )}

      {/* Vung cam bien co dinh 18px o mep trai giup mo sidebar VuaPhimX muot ma, khong rung giat */}
      <div
        aria-hidden="true"
        onMouseEnter={handlePointerEnter}
        onMouseLeave={handlePointerLeave}
        className={`fixed bottom-2 left-0 top-2 z-40 hidden w-[18px] md:block ${
          isExpanded ? "pointer-events-none" : "pointer-events-auto"
        }`}
      />

      {/* Sidebar noi Desktop: mac dinh thu gon mep trai (72px rail), truot mo rong kinh mo khi hover/focus */}
      <aside
        aria-label="Điều hướng VuaPhimX"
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
          {/* Logo thuong hieu VuaPhimX */}
          <Link
            href="/phim18"
            aria-label="VuaPhimX - Trang chủ"
            className="mb-1.5 flex h-10 shrink-0 items-center gap-3 px-[18px]"
          >
            <BrandMark logoUrl={site.logoUrl} alt="VuaPhimX" className="size-8" />
            <span className="u040-label whitespace-nowrap text-base font-extrabold tracking-[0.06em] text-fg">
              <BrandWordmark variant="adult" />
            </span>
          </Link>

          {/* Danh muc chinh VuaPhimX */}
          <nav className="no-scrollbar flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5">
            {topNavItems.map((item, idx) => {
              const style = { "--i": idx } as React.CSSProperties;

              if (item.kind === "exit") {
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={handleQuickExit}
                    title={item.label}
                    style={style}
                    className="u040-nav-item relative flex min-h-[32px] max-h-[42px] flex-1 items-center gap-3 rounded-xl bg-rose-500/12 px-3 py-1 text-rose-400 transition duration-200 hover:bg-rose-600 hover:text-white focus-visible:outline-2 focus-visible:outline-rose-400"
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="u040-label flex flex-1 items-center justify-between whitespace-nowrap text-[12.5px] font-bold tracking-[0.04em]">
                      <span>{item.label}</span>
                    </span>
                  </button>
                );
              }

              if (item.kind === "categories") {
                const active = categoryDrawerOpen || categoryRouteActive;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={toggleCategories}
                    aria-expanded={categoryDrawerOpen}
                    title={item.label}
                    style={style}
                    className={`u040-nav-item relative flex min-h-[32px] max-h-[42px] flex-1 items-center gap-3 rounded-xl px-3 py-1 text-left transition duration-200 focus-visible:outline-2 focus-visible:outline-brand ${
                      active
                        ? "bg-brand/15 text-brand"
                        : "text-fg/80 hover:bg-surface-hover/80 hover:text-fg"
                    }`}
                  >
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-2 left-0 top-2 w-1 rounded-r-full bg-brand"
                      />
                    )}
                    <span className="shrink-0">{item.icon}</span>
                    <span className="u040-label whitespace-nowrap text-[13px] font-semibold tracking-[0.06em]">
                      {item.label}
                    </span>
                  </button>
                );
              }

              const active = item.href ? isNavActive(pathname, item.href) : false;
              const isBackMain = item.href === "/phimhay";
              const isUpload = item.key === "upload";
              return (
                <Link
                  key={item.key}
                  href={item.href ?? "/phim18"}
                  aria-current={active ? "page" : undefined}
                  title={item.label}
                  style={style}
                  className={`u040-nav-item relative flex min-h-[32px] max-h-[42px] flex-1 items-center gap-3 rounded-xl px-3 py-1 transition duration-200 focus-visible:outline-2 focus-visible:outline-brand ${
                    isUpload
                      ? "bg-brand text-brand-fg shadow-sm hover:brightness-105"
                      : active
                        ? "bg-brand/15 text-brand"
                        : isBackMain
                          ? "text-brand/90 hover:bg-brand/15 hover:text-brand"
                          : "text-fg/80 hover:bg-surface-hover/80 hover:text-fg"
                  }`}
                >
                  {active && !isUpload && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-2 left-0 top-2 w-1 rounded-r-full bg-brand"
                    />
                  )}
                  <span className="shrink-0">{item.icon}</span>
                  <span className="u040-label whitespace-nowrap text-[13px] font-semibold tracking-[0.06em]">
                    {item.label}
                  </span>
                </Link>
              );
            })}
          </nav>

          {/* Duoi cung: Thong bao + Ho so + Tim nhanh / Sang-Toi / Dang xuat */}
          <div className="mt-1 shrink-0 space-y-1 border-t border-border px-2.5 pt-1.5">
            <Link
              href="/thong-bao"
              aria-current={isNavActive(pathname, "/thong-bao") ? "page" : undefined}
              title="Thông báo"
              className="u040-nav-item relative flex h-9 items-center gap-3 rounded-xl px-3 text-fg/80 transition hover:bg-surface-hover/80 hover:text-fg"
            >
              <span className="relative shrink-0">
                <ThinBellIcon />
                {unreadCount > 0 && (
                  <span
                    suppressHydrationWarning
                    className="absolute -right-1 -top-1 grid min-w-4 place-items-center rounded-full bg-brand px-1 text-[10px] font-bold leading-4 text-brand-fg"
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
              href="/phim18/tai-khoan"
              aria-current={isNavActive(pathname, "/phim18/tai-khoan") ? "page" : undefined}
              title={profile.name}
              className={`flex h-11 items-center gap-3 rounded-xl px-2.5 transition ${
                isNavActive(pathname, "/phim18/tai-khoan")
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
                onClick={openQuickSearch}
                title="Tìm kiếm nhanh VuaPhimX (Ctrl+K)"
                className="flex h-9 min-w-0 flex-1 items-center gap-2.5 rounded-xl border border-border bg-canvas/70 px-3 text-xs text-fg/85 transition hover:border-brand/50 hover:bg-surface-hover hover:text-fg"
              >
                <ThinSearchIcon width={16} height={16} className="shrink-0 text-brand" />
                <span className="u040-label flex items-center gap-1 whitespace-nowrap text-xs font-medium">
                  <span>Tìm nhanh</span>
                  <kbd className="rounded border border-border bg-surface px-1 text-[10px] text-muted">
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

      {/* Ngan keo Danh muc VuaPhimX (mo tu nut Danh muc tren Sidebar hoac Mobile Bottom Nav) */}
      {categoryDrawerOpen && (
        <div className="fixed inset-0 z-50">
          <button
            type="button"
            aria-label="Đóng Danh mục VuaPhimX"
            onClick={closeCategories}
            className="fixed inset-0 bg-black/65 backdrop-blur-xs"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Danh mục VuaPhimX"
            className="motion-sheet-up fixed inset-x-3 bottom-[calc(5.1rem+max(12px,env(safe-area-inset-bottom))+var(--ad-safe-bottom,0px))] z-50 max-h-[75vh] overflow-y-auto rounded-3xl border border-border bg-surface/96 p-5 shadow-2xl md:inset-x-auto md:bottom-auto md:left-[268px] md:top-10 md:w-[440px]"
          >
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <BrandMark logoUrl={site.logoUrl} alt="VuaPhimX" className="size-7 rounded-lg" />
                <div>
                  <h2 className="text-xs font-extrabold uppercase tracking-[0.14em] text-fg">
                    Danh mục VuaPhimX
                  </h2>
                </div>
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
                  onClick={closeCategories}
                  aria-label="Đóng"
                  className="grid size-8 place-items-center rounded-full bg-chip text-muted transition hover:text-fg"
                >
                  <CloseIcon width={15} height={15} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {CATEGORY_DRAWER_LINKS.map((item) => {
                const active = isNavActive(pathname, item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={closeCategories}
                    className={`flex items-center gap-2.5 rounded-2xl border px-3 py-2.5 text-xs font-semibold transition ${
                      active
                        ? "border-brand/50 bg-brand/15 text-brand"
                        : "border-border bg-canvas/55 text-fg/90 hover:border-brand/40 hover:bg-surface-hover"
                    }`}
                  >
                    <span className="shrink-0">{item.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  </Link>
                );
              })}

              <Link
                href="/phim18/dang-video"
                onClick={closeCategories}
                className="flex items-center gap-2.5 rounded-2xl bg-brand px-3 py-2.5 text-xs font-bold text-brand-fg shadow-sm transition hover:brightness-105"
              >
                <Upload className="size-4 shrink-0" />
                <span className="truncate">Đăng video</span>
              </Link>

              <Link
                href="/phim18/lich-su"
                onClick={closeCategories}
                className="flex items-center gap-2.5 rounded-2xl border border-border bg-canvas/55 px-3 py-2.5 text-xs font-semibold text-fg/90 transition hover:border-brand/40 hover:bg-surface-hover"
              >
                <History className="size-4 shrink-0 text-brand" />
                <span className="truncate">Lịch sử xem</span>
              </Link>

              <Link
                href="/phim18/da-luu"
                onClick={closeCategories}
                className="flex items-center gap-2.5 rounded-2xl border border-border bg-canvas/55 px-3 py-2.5 text-xs font-semibold text-fg/90 transition hover:border-brand/40 hover:bg-surface-hover"
              >
                <Bookmark className="size-4 shrink-0 text-brand" />
                <span className="truncate">Đã lưu</span>
              </Link>
            </div>

            {categories.length > 0 && (
              <div className="mt-4 border-t border-border pt-3.5">
                <p className="mb-2.5 text-[11px] font-bold uppercase tracking-wider text-muted">
                  Thể loại 18+
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => {
                    const href = `/phim18/the-loai/${encodeURIComponent(cat.slug)}`;
                    const active = isNavActive(pathname, href);
                    return (
                      <Link
                        key={cat.slug}
                        href={href}
                        onClick={closeCategories}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                          active
                            ? "border-brand bg-brand/15 text-brand"
                            : "border-border bg-canvas/70 text-fg/85 hover:border-brand/45 hover:text-fg"
                        }`}
                      >
                        {cat.name}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 md:hidden">
              <Link
                href="/phimhay"
                onClick={closeCategories}
                className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-canvas px-3 py-2 text-xs font-semibold text-fg"
              >
                <ArrowLeft className="size-3.5" />
                <span>Về VuaPhim</span>
              </Link>
              <button
                type="button"
                onClick={handleQuickExit}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-bold text-white"
              >
                <LogOut className="size-3.5" />
                <span>Thoát nhanh</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hop thoai Tim nhanh VuaPhimX */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 p-4 pt-16 backdrop-blur-sm">
          <button
            type="button"
            aria-label="Đóng tìm kiếm nhanh"
            onClick={closeQuickSearch}
            className="fixed inset-0 cursor-default"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Tìm kiếm nhanh VuaPhimX"
            className="motion-modal-in relative z-10 w-full max-w-xl overflow-hidden rounded-3xl border border-border bg-surface/97 shadow-2xl"
          >
            <form
              onSubmit={handleQuickSearchSubmit}
              className="flex items-center gap-2.5 border-b border-border px-4 py-3"
            >
              <ThinSearchIcon className="size-5 shrink-0 text-brand" />
              <input
                type="search"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleQuickSearchSubmit();
                  }
                }}
                placeholder="Tìm video, Reels, Hentai trên VuaPhimX..."
                className="h-9 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none placeholder:text-muted"
              />
              <button
                type="submit"
                className="inline-flex h-8 shrink-0 items-center rounded-full bg-brand px-3 text-[11px] font-bold text-brand-fg transition hover:brightness-105"
              >
                Tìm
              </button>
              <button
                type="button"
                onClick={closeQuickSearch}
                aria-label="Đóng"
                className="grid size-8 shrink-0 place-items-center rounded-full bg-chip text-muted hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </form>

            <div className="max-h-80 overflow-y-auto p-3">
              {searchLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="h-14 animate-pulse rounded-2xl bg-canvas/70" />
                  ))}
                </div>
              ) : searchResults.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted">
                  Không tìm thấy video phù hợp trên VuaPhimX.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {searchResults.map((item) => {
                    const href =
                      item.type === "REELS"
                        ? `/phim18/clip-ngan?slug=${encodeURIComponent(item.slug)}`
                        : `/phim18/xem/${encodeURIComponent(item.slug)}`;
                    return (
                      <Link
                        key={String(item.id)}
                        href={href}
                        onClick={closeQuickSearch}
                        className="flex items-center gap-3 rounded-2xl border border-transparent px-2.5 py-2 transition hover:border-brand/35 hover:bg-surface-hover"
                      >
                        <div className="relative h-12 w-20 shrink-0 overflow-hidden rounded-xl bg-canvas">
                          {(item.thumbUrl || item.posterUrl) && (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.thumbUrl || item.posterUrl}
                              alt={item.title}
                              className="size-full object-cover"
                            />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-fg">{item.title}</p>
                          <p className="mt-0.5 text-[11px] text-muted">
                            {item.type === "REELS"
                              ? "Reels"
                              : item.type === "HENTAI"
                                ? "Hentai"
                                : "Video dài"}{" "}
                            · {(item.viewCount ?? 0).toLocaleString("vi-VN")} lượt xem
                          </p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-border bg-canvas/55 px-4 py-2.5 text-[11px] text-muted">
              <span>Nhấn Enter để xem toàn bộ kết quả</span>
              <Link
                href={
                  searchQuery.trim()
                    ? `/phim18/tim-kiem?q=${encodeURIComponent(searchQuery.trim())}`
                    : "/phim18/tim-kiem"
                }
                onClick={closeQuickSearch}
                className="font-bold text-brand hover:underline"
              >
                Xem tất cả →
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* Thanh dieu huong di dong vien thuoc (5 muc gon gang, khong tran man hinh) */}
      <nav
        aria-label="Điều hướng di động VuaPhimX"
        className="ux mobile-bottom-pill fixed inset-x-1 bottom-[calc(max(10px,env(safe-area-inset-bottom))+var(--ad-safe-bottom,0px))] z-40 rounded-full border border-border bg-surface/90 px-1 py-1 backdrop-blur-xl sm:inset-x-3 sm:px-2 md:hidden"
      >
        <ul className="m-0 grid list-none grid-cols-5 items-center gap-0 p-0">
          <li className="min-w-0">
            <Link
              href="/phim18"
              aria-label="Trang chủ"
              aria-current={mobileHomeActive ? "page" : undefined}
              data-active={mobileHomeActive}
              onClick={closeCategories}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-0.5 pb-1.5 pt-1 transition-transform duration-150 ease-out active:scale-95 ${
                mobileHomeActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <ThinHomeIcon className="size-4" />
              </span>
              <span className="max-w-full truncate text-[8.5px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Trang chủ
              </span>
              {mobileHomeActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-0.5 w-2.5 -translate-x-1/2 rounded-full bg-brand"
                />
              )}
            </Link>
          </li>

          <li className="min-w-0">
            <Link
              href="/phim18/clip-ngan"
              aria-label="Reels"
              aria-current={mobileReelsActive ? "page" : undefined}
              data-active={mobileReelsActive}
              onClick={closeCategories}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-0.5 pb-1.5 pt-1 transition-transform duration-150 ease-out active:scale-95 ${
                mobileReelsActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <FilmIcon className="size-4" />
              </span>
              <span className="max-w-full truncate text-[8.5px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Reels
              </span>
              {mobileReelsActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-0.5 w-2.5 -translate-x-1/2 rounded-full bg-brand"
                />
              )}
            </Link>
          </li>

          <li className="min-w-0">
            <Link
              href="/phim18/xem-chung"
              aria-label="Xem chung"
              aria-current={mobileWatchRoomActive ? "page" : undefined}
              data-active={mobileWatchRoomActive}
              onClick={closeCategories}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-0.5 pb-1.5 pt-1 transition-transform duration-150 ease-out active:scale-95 ${
                mobileWatchRoomActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon">
                <ThinWatchTogetherIcon className="size-4" />
              </span>
              <span className="max-w-full truncate text-[8.5px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Xem chung
              </span>
              {mobileWatchRoomActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-0.5 w-2.5 -translate-x-1/2 rounded-full bg-brand"
                />
              )}
            </Link>
          </li>

          <li className="min-w-0">
            <button
              type="button"
              onClick={toggleCategories}
              aria-label="Danh mục"
              aria-expanded={categoryDrawerOpen}
              data-active={mobileMenuActive}
              className={`u041-item relative flex min-h-[44px] w-full flex-col items-center justify-center gap-0.5 rounded-full px-0.5 pb-1.5 pt-1 transition-transform duration-150 ease-out active:scale-95 ${
                mobileMenuActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon relative">
                <ThinBrowseIcon className="size-4" />
                {unreadCount > 0 && (
                  <span
                    suppressHydrationWarning
                    aria-hidden="true"
                    className="absolute -right-1.5 -top-1 grid min-w-3.5 place-items-center rounded-full bg-brand px-1 text-[9px] font-bold leading-3.5 text-brand-fg"
                  >
                    {unreadCount > 9 ? "9+" : unreadCount}
                  </span>
                )}
              </span>
              <span className="max-w-full truncate text-[8.5px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Danh mục
              </span>
              {mobileMenuActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-0.5 w-2.5 -translate-x-1/2 rounded-full bg-brand"
                />
              )}
            </button>
          </li>

          <li className="min-w-0">
            <Link
              href="/phim18/tai-khoan"
              aria-label="Tài khoản"
              aria-current={mobileAccountActive ? "page" : undefined}
              data-active={mobileAccountActive}
              onClick={closeCategories}
              className={`u041-item relative flex min-h-[44px] flex-col items-center justify-center gap-0.5 rounded-full px-0.5 pb-1.5 pt-1 transition-transform duration-150 ease-out active:scale-95 ${
                mobileAccountActive ? "bg-brand/15 text-brand" : "text-muted hover:text-fg"
              }`}
            >
              <span className="u041-icon relative inline-flex items-center justify-center">
                <AvatarWithFrame
                  src={avatarUrl}
                  alt={profile.name}
                  fallbackText={profile.name}
                  fallbackColor={profile.color}
                  badge={avatarBadge}
                  size={16}
                />
              </span>
              <span className="max-w-full truncate text-[8.5px] font-semibold leading-[1.15] tracking-tight sm:text-[10px]">
                Tài khoản
              </span>
              {mobileAccountActive && (
                <span
                  aria-hidden="true"
                  className="absolute bottom-0.5 left-1/2 h-0.5 w-2.5 -translate-x-1/2 rounded-full bg-brand"
                />
              )}
            </Link>
          </li>
        </ul>
      </nav>

      {/* Noi dung chinh */}
      <div
        className={
          isHome || isReels
            ? "min-w-0 w-full flex-1"
            : isFriendsRoute
              ? "[--tg-top-offset:3.5rem] min-w-0 w-full flex-1 px-0 pt-0 pb-0 md:px-8 md:pb-10 md:pl-20 md:pr-8 md:pt-4"
              : "min-w-0 w-full flex-1 px-4 pt-5 pb-[calc(6rem+env(safe-area-inset-bottom)+var(--ad-safe-bottom,0px))] sm:px-8 md:pb-10 md:pl-20 md:pr-8 md:pt-8"
        }
      >
        {children}
      </div>

      {/* Giu nguyen Midnight Slate Footer + Watermark + Signal/QR, chi an tren trang Reels 100dvh */}
      {!isReels && <SiteFooter />}
    </div>
  );
}
