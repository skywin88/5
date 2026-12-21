/* Lucian UX/UI Prompt #040 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#040 */
"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { HeadphonesIcon } from "@/components/audio/AudioIcons";
import { useShell } from "@/components/layout/ShellContext";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  DatabaseIcon,
  FilmIcon,
  FilmReelIcon,
  LogOutIcon,
  MenuIcon,
  MoonIcon,
  SearchIcon,
  SunIcon,
  ThinWatchTogetherIcon,
} from "@/components/ui/icons";

import { getOpsOverview, saveFirewallConfig } from "../shared/ops-monetization-api";
import {
  hasAdminPerm,
  roleDisplayLabel,
  type AdminAuthUser,
  type AdminWorkspaceId,
} from "../shared/admin-types";
import {
  ExternalLinkIcon,
  FlameAlertIcon,
  LayoutGridIcon,
  LockIcon,
  MegaphoneIcon,
  RefreshIcon,
  ShieldIcon,
  SparklesIcon,
  SupportChatIcon,
  UsersDirectoryIcon,
} from "../shared/AdminIcons";

export interface WorkspaceSubItem {
  id: string;
  label: string;
  description: string;
}

export interface WorkspaceDefinition {
  id: AdminWorkspaceId;
  label: string;
  shortLabel: string;
  description: string;
  badge?: string;
  icon: ReactNode;
  subItems: WorkspaceSubItem[];
}

export const ADMIN_WORKSPACES: WorkspaceDefinition[] = [
  {
    id: "overview",
    label: "Tổng quan",
    shortLabel: "Tổng quan",
    description: "KPI vận hành, thống kê thời gian thực, xoá cache và nhật ký hệ thống.",
    icon: <LayoutGridIcon />,
    subItems: [
      {
        id: "overview",
        label: "Tổng quan vận hành",
        description: "KPI người xem, xoá cache Caffeine, API nguồn phim và nhật ký gần đây.",
      },
      {
        id: "analytics",
        label: "Thống kê & GA4",
        description: "GA4 realtime, CCU online, RAM JVM, lượt xem phim và xuất báo cáo CSV.",
      },
    ],
  },
  {
    id: "studio",
    label: "Hero & Giao diện",
    shortLabel: "Hero & Giao diện",
    description: "Hero Banner, Intro Cổng vào (/), Top 10, Anime Studio, Phim Ngắn Studio, Ảnh nền & Chủ đề, Bố cục & Thương hiệu.",
    badge: "#1",
    icon: <SparklesIcon />,
    subItems: [
      {
        id: "hero",
        label: "Hero Banner",
        description: "Slide banner chính, video preview, fade đen đáy, backdrop và ảnh TMDB.",
      },
      {
        id: "intro",
        label: "Intro Cổng vào (/)",
        description: "Video intro khi bấm Xem Ngay tại trang giới thiệu (/) — có tiếng mặc định & nút bỏ qua tan cát.",
      },
      {
        id: "top10",
        label: "Top 10 Thịnh hành",
        description: "Ghim danh sách Top 10 bộ phim hay nhất ngoài trang chủ.",
      },
      {
        id: "anime",
        label: "Anime Studio",
        description: "Quản lý slide anime, mùa phát sóng và lịch chiếu anime.",
      },
      {
        id: "short-drama",
        label: "Phim Ngắn Studio",
        description: "Quản lý slide Hero Banner, fade đen và nút CTA cho trang /phim-ngan.",
      },
      {
        id: "adult-hero",
        label: "HeroBanner Phim 18+",
        description: "Clone trang chủ: slide, video preview, fade đáy, sương mờ và chiều cao cho /phim18.",
      },
      {
        id: "appearance",
        label: "Ảnh nền & Chủ đề",
        description: "Ảnh nền toàn website, màu thương hiệu, phông chữ và độ bo góc.",
      },
      {
        id: "seasonal",
        label: "Hiệu ứng 4 mùa",
        description: "Hoa xuân, nắng hạ, lá thu, tuyết đông, mưa rơi và đêm ánh trăng.",
      },
      {
        id: "layout",
        label: "Bố cục trang chủ",
        description: "Sắp xếp hàng phim trang chủ, lưới thẻ phim và hàng quảng cáo.",
      },
      {
        id: "branding",
        label: "Thương hiệu & Bảo trì",
        description: "Logo VuaPhim, tên trang, thanh điều hướng, thông báo đầu trang và bảo trì.",
      },
    ],
  },
  {
    id: "ads",
    label: "Quảng cáo",
    shortLabel: "Quảng cáo",
    description: "Quảng cáo banner, pre-roll, mid-roll trình phát và popunder.",
    icon: <MegaphoneIcon />,
    subItems: [
      {
        id: "all",
        label: "Quảng cáo & Vị trí",
        description: "Banner, pre-roll, mid-roll player, popunder click và tỷ trọng weight.",
      },
    ],
  },
  {
    id: "movies",
    label: "Kho phim",
    shortLabel: "Kho phim",
    description: "Kho phim CMS tự quản lý, Phim Ngắn & Nguồn, ghi đè phim và logo tiêu đề TMDB.",
    icon: <FilmIcon width={20} height={20} />,
    subItems: [
      {
        id: "cms",
        label: "Kho Phim CMS",
        description: "Thêm sửa phim nội bộ, quản lý tập phim và tệp phụ đề.",
      },
      {
        id: "short-dramas",
        label: "Phim Ngắn & Nguồn",
        description: "Thêm nguồn, cào phim về kho Phim Ngắn 4:5 và bật/tắt phim ẩn.",
      },
      {
        id: "overrides",
        label: "Ghi đè & Ẩn phim",
        description: "Tìm phim liên nguồn, ghim nổi bật, ẩn phim và gắn nhãn hiển thị.",
      },
      {
        id: "logos",
        label: "Logo Tiêu đề phim",
        description: "Quản lý logo tiêu đề TMDB và chạy backfill logo tự động.",
      },
    ],
  },
  {
    id: "audio",
    label: "Audio & Sách Nói",
    shortLabel: "Audio & Sách Nói",
    description: "Quản lý danh mục, kênh podcast/RSS, sách nói và đồng bộ Apple Podcasts / Archive.",
    icon: <HeadphonesIcon width={20} height={20} />,
    subItems: [
      {
        id: "main",
        label: "Quản lý Audio & Podcast",
        description: "Danh mục, kênh podcast RSS, sách nói Apple Podcasts và Internet Archive.",
      },
    ],
  },
  {
    id: "streaming",
    label: "Máy chủ & HLS",
    shortLabel: "Máy chủ & HLS",
    description: "Quản lý node phát, nguồn tuỳ biến, báo lỗi tập phim, player, rule HLS và TV.",
    icon: <DatabaseIcon width={20} height={20} />,
    subItems: [
      {
        id: "nodes",
        label: "Máy chủ Node",
        description: "Cân bằng tải máy chủ phát và kiểm tra trạng thái node.",
      },
      {
        id: "sources",
        label: "Nguồn phát tuỳ biến",
        description: "Quản lý nguồn crawl tự động và đồng bộ cache nguồn phim.",
      },
      {
        id: "broken",
        label: "Báo lỗi tập phim",
        description: "Giám sát link hỏng và xử lý báo lỗi luồng phát từ người xem.",
      },
      {
        id: "player",
        label: "Cấu hình Player",
        description: "Tốc độ phát mặc định, bước tua, chất lượng ưu tiên và audio boost.",
      },
      {
        id: "hls",
        label: "Lọc quảng cáo HLS",
        description: "Rule xoá quảng cáo chèn trong playlist M3U8.",
      },
      {
        id: "tv",
        label: "Kênh Truyền hình",
        description: "Quản lý danh sách kênh truyền hình trực tuyến.",
      },
    ],
  },
  {
    id: "rooms",
    label: "Xem Chung & Cộng đồng",
    shortLabel: "Xem Chung & Cộng đồng",
    description: "Giám sát phòng Xem Chung, diễn đàn/chat cộng đồng, bình luận, bộ lọc, báo lỗi và bình chọn.",
    icon: <ThinWatchTogetherIcon width={20} height={20} />,
    subItems: [
      {
        id: "live-rooms",
        label: "Phòng Xem Chung",
        description: "Giám sát phòng xem chung đang phát trực tiếp và cấu hình toàn cục.",
      },
      {
        id: "forum",
        label: "Diễn đàn & Chat cộng đồng",
        description: "Thông báo tổng, ghim/khoá chủ đề diễn đàn và kiểm duyệt phòng chat cộng đồng.",
      },
      {
        id: "comments",
        label: "Kiểm duyệt Bình luận",
        description: "Duyệt, ẩn hoặc xoá bình luận của người xem.",
      },
      {
        id: "filters",
        label: "Bộ lọc từ khoá",
        description: "Quy tắc regex tự động chặn từ khoá spam và vi phạm.",
      },
      {
        id: "reports",
        label: "Báo lỗi & Phản hồi",
        description: "Xử lý báo lỗi phim và theo dõi điểm đánh giá phim.",
      },
      {
        id: "polls",
        label: "Bình chọn (Polls)",
        description: "Tạo và quản lý cuộc thăm dò ý kiến cộng đồng.",
      },
    ],
  },
  {
    id: "users",
    label: "Người dùng & Gói VIP",
    shortLabel: "Người dùng & Gói VIP",
    description: "Danh bạ tài khoản, gói VIP, giftcode, chặn IP/Subnet, hỗ trợ và cảnh báo pop-up.",
    icon: <UsersDirectoryIcon />,
    subItems: [
      {
        id: "directory",
        label: "Danh bạ Tài khoản",
        description: "Tìm USR-XXXXXX, email, nâng VIP, khoá tài khoản và gu phim.",
      },
      {
        id: "monetization",
        label: "Gói VIP & Giftcode",
        description: "Quản lý gói VIP, mã giftcode VUAPHIM, giao dịch và hợp đồng đối tác.",
      },
      {
        id: "ip-bans",
        label: "Chặn IP / Subnet",
        description: "Chặn IPv4/IPv6/CIDR và theo dõi strike Anti-DevTools.",
      },
      {
        id: "support",
        label: "Hộp thư Hỗ trợ",
        description: "Xem và trả lời ticket hỗ trợ trực tiếp của người xem.",
      },
      {
        id: "warnings",
        label: "Cảnh báo Pop-up",
        description: "Phát cảnh báo pop-up toàn trang hoặc đích danh, xem danh sách đã gửi & xoá.",
      },
    ],
  },
  {
    id: "adult",
    label: "Phim 18+",
    shortLabel: "Phim 18+",
    description: "Kiểm duyệt video 18+, kho Hentai/Phim/Reels, hồ sơ Uploader, an toàn, quét R2 và cài đặt.",
    badge: "18+",
    icon: <FlameAlertIcon />,
    subItems: [
      {
        id: "queue",
        label: "Hàng đợi",
        description: "Xem trước HLS, kiểm tra SHA-256/cam kết và duyệt nhanh (A/R/E/N).",
      },
      {
        id: "videos",
        label: "Kho Video & Hentai",
        description: "Quản lý video 18+ và tự đăng Hentai / Phim 18+ / Reels.",
      },
      {
        id: "uploaders",
        label: "Hồ sơ Uploader",
        description: "Thẩm định xác minh danh tính, duyệt Trusted Uploader hoặc thu hồi quyền.",
      },
      {
        id: "safety",
        label: "An toàn & Gỡ bỏ",
        description: "Xử lý báo cáo vi phạm, yêu cầu gỡ DMCA, SHA-256 chặn và từ cấm.",
      },
      {
        id: "r2-sync",
        label: "Quét R2",
        description: "Theo dõi cron 00:00 & 06:00 (VN) và quét thủ công hentai/, phim18/, reels/.",
      },
      {
        id: "categories",
        label: "Thể loại 18+",
        description: "Tạo, sắp xếp và bật/tắt thể loại khu vực 18+.",
      },
      {
        id: "social",
        label: "Hồ sơ & Tin nhắn",
        description: "Kiểm duyệt hồ sơ công khai, bạn bè và tin nhắn riêng 18+.",
      },
      {
        id: "settings",
        label: "Cài đặt & Thù lao",
        description: "Công tắc tổng, chế độ duyệt, giới hạn tải lên, RPM/mức rút và HLS.",
      },
      {
        id: "ledger",
        label: "Sổ cái & Chi trả",
        description: "Đối soát lượt xem, duyệt yêu cầu rút ví điện tử và chi trả Uploader.",
      },
      {
        id: "runbook",
        label: "Quy trình & Nhật ký",
        description: "Runbook ứng phó khẩn cấp và nhật ký kiểm toán 18+.",
      },
    ],
  },
  {
    id: "system",
    label: "Hệ thống",
    shortLabel: "Hệ thống",
    description: "Admin slug, SEO, tường lửa Anti-DevTools, backup SMTP, nhân sự RBAC và audit.",
    icon: <ShieldIcon />,
    subItems: [
      {
        id: "security",
        label: "Admin Slug & Bảo mật",
        description: "Đường dẫn quản trị bí mật, IP Whitelist và thời hạn phiên.",
      },
      {
        id: "seo",
        label: "SEO & Từ khoá",
        description: "Meta title, canonical URL vuaphim.vn, robots.txt và sitemap.",
      },
      {
        id: "firewall",
        label: "Tường lửa & Anti-DevTools",
        description: "Cấu hình chống DDoS, rate limit và khiên Anti-DevTools.",
      },
      {
        id: "ops",
        label: "Vận hành, Backup & SMTP",
        description: "Xuất/khôi phục backup ZIP, tác vụ cron và cảnh báo email SMTP.",
      },
      {
        id: "rbac",
        label: "Nhân sự & RBAC",
        description: "Ma trận phân quyền vai trò và tài khoản nhân sự quản trị.",
      },
      {
        id: "audit",
        label: "Nhật ký Audit",
        description: "Tra cứu lịch sử thao tác quản trị toàn hệ thống.",
      },
    ],
  },
];

function normalizeSearchText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .trim();
}

function matchesSearch(tokens: string[], ...fields: Array<string | undefined>): boolean {
  if (tokens.length === 0) return true;
  const haystack = normalizeSearchText(fields.filter(Boolean).join(" "));
  return tokens.every((token) => haystack.includes(token));
}

function AccordionChevron({ expanded }: { expanded: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={14}
      height={14}
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={`transition-transform duration-200 ${expanded ? "rotate-90" : ""}`}
    >
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

interface AdminWorkspaceShellProps {
  user: AdminAuthUser;
  activeWorkspace: AdminWorkspaceId;
  activeSubTab?: string;
  unreadSupportCount: number;
  round?: number;
  toast: { kind: "ok" | "err"; text: string } | null;
  onDismissToast: () => void;
  onSelectWorkspace: (id: AdminWorkspaceId, subTab?: string) => void;
  onRefresh: () => void;
  onLogout: () => void;
  onNotify?: (kind: "ok" | "err", text: string) => void;
  children: ReactNode;
}

export function AdminWorkspaceShell({
  user,
  activeWorkspace,
  activeSubTab,
  unreadSupportCount,
  round = 0,
  toast,
  onDismissToast,
  onSelectWorkspace,
  onRefresh,
  onLogout,
  onNotify,
  children,
}: AdminWorkspaceShellProps) {
  const { theme, toggleTheme } = useShell();
  const [sidebarWide, setSidebarWide] = useState(true);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedGroups, setExpandedGroups] = useState<Partial<Record<AdminWorkspaceId, boolean>>>(
    () => ({ [activeWorkspace]: true }),
  );
  const [prevActiveWorkspace, setPrevActiveWorkspace] =
    useState<AdminWorkspaceId>(activeWorkspace);
  const [antiDevToolsEnabled, setAntiDevToolsEnabled] = useState<boolean | null>(null);
  const [togglingAntiDevTools, setTogglingAntiDevTools] = useState(false);
  const desktopSearchRef = useRef<HTMLInputElement | null>(null);
  const firewallRef = useRef<Awaited<ReturnType<typeof getOpsOverview>>["firewall"] | null>(null);

  if (activeWorkspace !== prevActiveWorkspace) {
    setPrevActiveWorkspace(activeWorkspace);
    setExpandedGroups((prev) => ({ ...prev, [activeWorkspace]: true }));
  }

  const canEditSystem = hasAdminPerm(user, "system", "edit");

  const activeDef = useMemo(
    () => ADMIN_WORKSPACES.find((w) => w.id === activeWorkspace) ?? ADMIN_WORKSPACES[0],
    [activeWorkspace],
  );

  useEffect(() => {
    if (!canEditSystem) return;
    let cancelled = false;
    async function syncAntiDevTools() {
      try {
        const ops = await getOpsOverview();
        if (!cancelled) {
          firewallRef.current = ops.firewall;
          setAntiDevToolsEnabled(Boolean(ops.firewall?.antiDevToolsEnabled));
        }
      } catch {
        // Bo qua neu tam thoi khong doc duoc ops overview.
      }
    }
    void syncAntiDevTools();
    return () => {
      cancelled = true;
    };
  }, [canEditSystem, round]);

  const handleToggleAntiDevTools = useCallback(async () => {
    if (!canEditSystem || togglingAntiDevTools) return;
    setTogglingAntiDevTools(true);
    try {
      const baseFirewall = firewallRef.current ?? (await getOpsOverview()).firewall;
      const nextValue = !Boolean(baseFirewall?.antiDevToolsEnabled);
      const saved = await saveFirewallConfig({
        ...baseFirewall,
        antiDevToolsEnabled: nextValue,
      });
      firewallRef.current = saved;
      setAntiDevToolsEnabled(Boolean(saved.antiDevToolsEnabled));
      broadcastLiveConfigSync();
      onNotify?.(
        "ok",
        saved.antiDevToolsEnabled
          ? "Đã BẬT Anti-DevTools bảo vệ toàn trang."
          : "Đã TẮT Anti-DevTools toàn trang.",
      );
    } catch {
      onNotify?.("err", "Không đổi được trạng thái Anti-DevTools.");
    } finally {
      setTogglingAntiDevTools(false);
    }
  }, [canEditSystem, onNotify, togglingAntiDevTools]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const canViewAds = hasAdminPerm(user, "ads", "view");
  const canViewStreaming = hasAdminPerm(user, "streaming", "view");

  const handleSelect = useCallback(
    (id: AdminWorkspaceId, permitted: boolean, subTab?: string) => {
      if (!permitted) return;
      setExpandedGroups((prev) => ({ ...prev, [id]: true }));
      onSelectWorkspace(id, subTab);
      setMobileOpen(false);
    },
    [onSelectWorkspace],
  );

  const handleToggleGroup = useCallback((id: AdminWorkspaceId) => {
    setExpandedGroups((prev) => ({ ...prev, [id]: !prev[id] }));
  }, []);

  const handleExpandAndSearch = useCallback(() => {
    setSidebarWide(true);
    window.setTimeout(() => {
      desktopSearchRef.current?.focus();
    }, 60);
  }, []);

  const navItems = useMemo(
    () =>
      ADMIN_WORKSPACES.map((item, idx) => {
        const canViewStudio = hasAdminPerm(user, "studio", "view");
        const permitted =
          item.id === "studio"
            ? canViewStudio || canViewStreaming
            : item.id === "ads"
              ? canViewAds
              : item.id === "audio"
                ? hasAdminPerm(user, "movies", "view") || hasAdminPerm(user, "system", "view")
                : hasAdminPerm(user, item.id, "view");
        const permittedSubItems =
          item.id === "studio"
            ? item.subItems.filter((sub) =>
                sub.id === "intro" ? canViewStudio || canViewStreaming : canViewStudio,
              )
            : item.subItems;
        return {
          ...item,
          subItems: permittedSubItems,
          index: idx,
          permitted,
        };
      }),
    [canViewAds, canViewStreaming, user],
  );

  const normalizedQuery = useMemo(() => normalizeSearchText(searchQuery), [searchQuery]);
  const isSearching = normalizedQuery.length > 0;
  const searchTokens = useMemo(
    () => (isSearching ? normalizedQuery.split(/\s+/).filter(Boolean) : []),
    [isSearching, normalizedQuery],
  );

  const filteredNavItems = useMemo(() => {
    if (!isSearching) {
      return navItems.map((item) => ({
        ...item,
        visibleSubItems: item.subItems,
      }));
    }
    return navItems
      .map((item) => {
        const groupMatched = matchesSearch(
          searchTokens,
          item.shortLabel,
          item.label,
          item.description,
        );
        const matchedSubs = item.subItems.filter((sub) =>
          matchesSearch(searchTokens, sub.label, sub.description, item.shortLabel),
        );
        if (!groupMatched && matchedSubs.length === 0) return null;
        return {
          ...item,
          visibleSubItems: matchedSubs.length > 0 ? matchedSubs : item.subItems,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }, [isSearching, navItems, searchTokens]);

  const renderSidebarNav = (isDrawer: boolean) => {
    const showDetails = isDrawer || sidebarWide;
    return (
      <nav className="no-scrollbar flex-1 space-y-1 overflow-y-auto overflow-x-hidden py-1">
        {filteredNavItems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-canvas/50 p-3 text-center text-[11px] text-muted">
            <p>Không tìm thấy mục nào khớp &quot;{searchQuery}&quot;.</p>
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-1.5 font-semibold text-brand hover:underline"
            >
              Xoá bộ lọc
            </button>
          </div>
        ) : (
          filteredNavItems.map((item) => {
            const isActiveGroup = activeWorkspace === item.id;
            const isExpanded =
              showDetails && (isSearching || Boolean(expandedGroups[item.id]));

            return (
              <div key={item.id} className="space-y-0.5">
                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    disabled={!item.permitted}
                    aria-current={isActiveGroup ? "page" : undefined}
                    title={
                      item.permitted
                        ? item.label
                        : `${item.label} — Tài khoản hiện tại không có quyền xem`
                    }
                    onClick={() => handleSelect(item.id, item.permitted)}
                    style={{ "--i": item.index } as React.CSSProperties}
                    className={`u040-admin-item motion-btn min-w-0 flex-1 text-left text-xs font-semibold ${
                      item.permitted
                        ? isActiveGroup
                          ? "text-fg"
                          : "text-muted hover:bg-surface-hover hover:text-fg"
                        : "cursor-not-allowed opacity-40"
                    }`}
                  >
                    <span className="relative shrink-0">{item.icon}</span>
                    <span
                      className={`${
                        isDrawer ? "flex" : "u040-admin-label flex"
                      } min-w-0 flex-1 items-center justify-between gap-2`}
                    >
                      <span className="truncate">{item.shortLabel}</span>
                      {!item.permitted ? (
                        <LockIcon width={13} height={13} className="shrink-0 text-muted" />
                      ) : item.id === "users" && unreadSupportCount > 0 ? (
                        <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                          {unreadSupportCount}
                        </span>
                      ) : item.badge ? (
                        <span className="rounded-full bg-brand/20 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                          {item.badge}
                        </span>
                      ) : null}
                    </span>
                  </button>

                  {showDetails && item.visibleSubItems.length > 1 && (
                    <button
                      type="button"
                      disabled={!item.permitted}
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded
                          ? `Thu gọn nhóm ${item.shortLabel}`
                          : `Mở rộng nhóm ${item.shortLabel}`
                      }
                      onClick={() => handleToggleGroup(item.id)}
                      className="grid size-7 shrink-0 place-items-center rounded-lg text-muted transition hover:bg-surface-hover hover:text-fg disabled:opacity-40"
                    >
                      <AccordionChevron expanded={isExpanded} />
                    </button>
                  )}
                </div>

                {isExpanded && item.permitted && item.visibleSubItems.length > 1 && (
                  <div className="ml-4 space-y-0.5 border-l border-border/80 py-0.5 pl-2.5">
                    {item.visibleSubItems.map((sub) => {
                      const isSubActive =
                        isActiveGroup &&
                        (activeSubTab
                          ? activeSubTab === sub.id
                          : item.subItems[0]?.id === sub.id);
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          title={sub.description}
                          onClick={() => handleSelect(item.id, item.permitted, sub.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] transition ${
                            isSubActive
                              ? "bg-brand/15 font-bold text-brand"
                              : "font-medium text-muted hover:bg-surface-hover hover:text-fg"
                          }`}
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className={`size-1.5 shrink-0 rounded-full ${
                                isSubActive ? "bg-brand" : "bg-muted/40"
                              }`}
                            />
                            <span className="truncate">{sub.label}</span>
                          </span>
                          {item.id === "users" &&
                            sub.id === "support" &&
                            unreadSupportCount > 0 && (
                              <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
                                {unreadSupportCount}
                              </span>
                            )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </nav>
    );
  };

  return (
    <div className="flex min-h-screen bg-canvas text-fg">
      {/* Desktop Expanding Side Rail (Lucian #040) */}
      <aside
        aria-label="Điều hướng quản trị"
        className={`u040-admin-rail sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-surface/96 px-2.5 py-4 md:flex ${
          sidebarWide ? "is-wide" : ""
        }`}
      >
        <div className="mb-3 flex items-center justify-between gap-2 px-1.5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand text-brand-fg shadow-md shadow-brand/20">
              <FilmReelIcon width={20} height={20} />
            </span>
            <div className="u040-admin-label min-w-0">
              <p className="truncate text-xs font-extrabold uppercase tracking-[0.18em] text-fg">
                VUAPHIM
              </p>
              <p className="truncate text-[10px] font-semibold uppercase tracking-wider text-brand">
                Admin Center
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSidebarWide((prev) => !prev)}
            aria-expanded={sidebarWide}
            aria-label={sidebarWide ? "Thu gọn thanh bên" : "Mở rộng thanh bên"}
            className="grid size-8 shrink-0 place-items-center rounded-lg border border-border bg-canvas/70 text-muted transition hover:border-brand/40 hover:text-fg"
          >
            {sidebarWide ? <ChevronLeftIcon width={16} height={16} /> : <ChevronRightIcon width={16} height={16} />}
          </button>
        </div>

        {sidebarWide ? (
          <div className="relative mb-2.5 px-1">
            <SearchIcon
              width={14}
              height={14}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              ref={desktopSearchRef}
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm nhanh mục quản trị..."
              aria-label="Tìm nhanh mục quản trị"
              className="w-full rounded-xl border border-border bg-canvas/85 py-1.5 pl-8 pr-7 text-xs text-fg outline-none transition placeholder:text-muted/80 focus:border-brand/60"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label="Xoá tìm kiếm"
                className="absolute right-2.5 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full text-sm font-bold text-muted transition hover:bg-surface-hover hover:text-fg"
              >
                ×
              </button>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={handleExpandAndSearch}
            title="Tìm nhanh mục quản trị..."
            aria-label="Mở thanh bên để tìm nhanh mục quản trị"
            className="mx-auto mb-2 grid size-10 place-items-center rounded-xl border border-border bg-canvas/70 text-muted transition hover:border-brand/40 hover:text-fg"
          >
            <SearchIcon width={16} height={16} />
          </button>
        )}

        {renderSidebarNav(false)}

        <div className="mt-3 rounded-2xl border border-border bg-canvas/70 p-2.5">
          <div className="flex items-center gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand/20 text-xs font-bold uppercase text-brand">
              {(user.displayName || user.actor || "A").slice(0, 2)}
            </span>
            <div className="u040-admin-label min-w-0 flex-1">
              <p className="truncate text-xs font-semibold text-fg">{user.displayName}</p>
              <p className="truncate text-[11px] text-brand">{roleDisplayLabel(user.role)}</p>
            </div>
          </div>
        </div>
      </aside>

      {/* Mobile Slide-Over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            onClick={() => setMobileOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-xs"
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col border-r border-border bg-surface p-4 shadow-2xl">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <span className="grid size-9 place-items-center rounded-xl bg-brand text-brand-fg">
                  <FilmReelIcon width={18} height={18} />
                </span>
                <div>
                  <p className="text-xs font-extrabold uppercase tracking-widest text-fg">VUAPHIM</p>
                  <p className="text-[10px] font-semibold text-brand">Admin Center</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                aria-label="Đóng menu"
                className="grid size-8 place-items-center rounded-full bg-chip text-fg"
              >
                <CloseIcon width={16} height={16} />
              </button>
            </div>

            <div className="relative mb-3">
              <SearchIcon
                width={14}
                height={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm nhanh mục quản trị..."
                aria-label="Tìm nhanh mục quản trị"
                className="w-full rounded-xl border border-border bg-canvas py-2 pl-8 pr-7 text-xs text-fg outline-none focus:border-brand/60"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label="Xoá tìm kiếm"
                  className="absolute right-2 top-1/2 grid size-5 -translate-y-1/2 place-items-center rounded-full text-sm font-bold text-muted hover:text-fg"
                >
                  ×
                </button>
              )}
            </div>

            {renderSidebarNav(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-canvas/85 px-4 py-3 backdrop-blur-xl sm:px-6 lg:px-8">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Mở menu quản trị"
                className="grid size-9 shrink-0 place-items-center rounded-xl border border-border bg-surface text-fg md:hidden"
              >
                <MenuIcon width={18} height={18} />
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h1 className="truncate text-base font-bold text-fg sm:text-lg">
                    {activeDef.label}
                  </h1>
                  {activeDef.badge && (
                    <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-bold text-brand">
                      Trọng tâm {activeDef.badge}
                    </span>
                  )}
                </div>
                <p className="hidden truncate text-xs text-muted sm:block">{activeDef.description}</p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canEditSystem && antiDevToolsEnabled !== null && (
                <button
                  type="button"
                  disabled={togglingAntiDevTools}
                  onClick={() => void handleToggleAntiDevTools()}
                  aria-pressed={antiDevToolsEnabled}
                  title="Bật/tắt nhanh Anti-DevTools Shield toàn trang"
                  className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition disabled:opacity-45 ${
                    antiDevToolsEnabled
                      ? "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                      : "border-amber-500/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
                  }`}
                >
                  <ShieldIcon width={14} height={14} />
                  <span>
                    {togglingAntiDevTools
                      ? "Anti-DevTools: …"
                      : antiDevToolsEnabled
                        ? "Anti-DevTools: ĐANG BẬT"
                        : "Anti-DevTools: ĐANG TẮT"}
                  </span>
                </button>
              )}

              {unreadSupportCount > 0 && hasAdminPerm(user, "users", "view") && (
                <button
                  type="button"
                  onClick={() => onSelectWorkspace("users", "support")}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-3 text-xs font-semibold text-amber-300 transition hover:bg-amber-500/25"
                >
                  <SupportChatIcon width={14} height={14} />
                  <span>{unreadSupportCount} hỗ trợ mới</span>
                </button>
              )}

              <span className="hidden items-center gap-1.5 rounded-full border border-brand/35 bg-brand/10 px-3 py-1 text-xs font-semibold text-brand lg:inline-flex">
                <span>{user.displayName}</span>
                <span className="opacity-70">·</span>
                <span>{roleDisplayLabel(user.role)}</span>
              </span>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label="Đổi giao diện sáng/tối"
                title={theme === "dark" ? "Chế độ sáng" : "Chế độ tối"}
                className="grid size-9 place-items-center rounded-full border border-border bg-surface text-fg transition hover:bg-surface-hover"
              >
                <span className="icon-when-dark">
                  <SunIcon width={16} height={16} />
                </span>
                <span className="icon-when-light">
                  <MoonIcon width={16} height={16} />
                </span>
              </button>

              <Link
                href="/"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-semibold text-fg transition hover:border-brand/40 hover:bg-surface-hover"
              >
                <ExternalLinkIcon width={14} height={14} />
                <span className="hidden sm:inline">Mở trang chủ</span>
              </Link>

              <button
                type="button"
                onClick={onRefresh}
                aria-label="Làm mới dữ liệu"
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-semibold text-fg transition hover:border-brand/40 hover:bg-surface-hover"
              >
                <RefreshIcon width={14} height={14} />
                <span className="hidden sm:inline">Làm mới</span>
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-xs font-semibold text-muted transition hover:border-red-500/40 hover:text-red-400"
              >
                <LogOutIcon width={14} height={14} />
                <span className="hidden sm:inline">Đăng xuất</span>
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full min-w-0 max-w-[1440px] flex-1 overflow-x-hidden px-3.5 py-5 sm:px-6 sm:py-6 lg:px-8">
          {toast && (
            <div
              role="status"
              aria-live="polite"
              className={`motion-pop-in fixed right-4 top-16 z-[90] flex w-[min(calc(100vw-2rem),28rem)] items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs font-medium shadow-2xl ${
                toast.kind === "ok"
                  ? "border-brand/50 bg-surface/95 text-fg"
                  : "border-red-500/55 bg-surface/95 text-red-300"
              }`}
            >
              <span className="min-w-0 flex-1">{toast.text}</span>
              <button
                type="button"
                onClick={onDismissToast}
                className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold underline"
              >
                Đóng
              </button>
            </div>
          )}

          {/* Khong dung transform tai day de tranh nhot cac drawer/modal position: fixed ben trong */}
          <div key={activeWorkspace}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
