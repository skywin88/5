"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ChangeEvent, type CSSProperties, type FormEvent } from "react";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { MovieCard } from "@/components/movie/MovieCard";
import {
  ImageCropModal,
  type ImageCropBox,
  type ImageCropConfirmResult,
} from "@/components/profile/ImageCropModal";
import { VipMembershipPanel } from "@/components/profile/VipMembershipPanel";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import {
  BookmarkIcon,
  CheckIcon,
  ChevronRightIcon,
  HistoryIcon,
  LogOutIcon,
  SearchIcon,
  ThinBellIcon,
  TrashIcon,
} from "@/components/ui/icons";
import { useAdminNotifications } from "@/lib/admin-notifications";
import { hydrateStorageValue, scopedKey, useStorageScope } from "@/lib/browser-store";
import { relativeTime } from "@/lib/format";
import { useNotifications } from "@/lib/notifications";
import {
  toSummary,
  useFavorites,
  useRecentSearches,
  useWatchHistory,
  type FavoriteEntry,
  type HistoryEntry,
  type SearchEntry,
} from "@/lib/library";
import {
  AVATAR_COLORS,
  useProfile,
  type AvatarColorId,
} from "@/lib/profile";
import {
  getMySocialProfile,
  SocialApiError,
  updateMySocialProfile,
} from "@/lib/social-api";

/** So the phim hien o moi hang tom tat. */
const PREVIEW_COUNT = 4;
const MAX_AVATAR_BYTES = 5 * 1024 * 1024;
const MAX_BACKGROUND_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/gif",
]);

function isGifFile(file: File): boolean {
  return file.type === "image/gif" || file.name.toLowerCase().endsWith(".gif");
}

function buildCropStyle(crop: ImageCropBox | null | undefined): CSSProperties | undefined {
  if (!crop) return undefined;
  if (crop.x === 50 && crop.y === 50 && crop.scale === 1) return undefined;
  return {
    objectPosition: `${crop.x}% ${crop.y}%`,
    transform: `scale(${crop.scale})`,
    transformOrigin: `${crop.x}% ${crop.y}%`,
  };
}

interface ExportBundle {
  version: 1;
  exportedAt: string;
  profile: { name: string; color: AvatarColorId };
  favorites: FavoriteEntry[];
  history: HistoryEntry[];
  searches: SearchEntry[];
}

/**
 * Trang ho so ca nhan: ten hien thi, mau dai dien, thong ke thu vien
 * va cong cu quan ly du lieu.
 *
 * Khong co dang nhap nen day la ho so cuc bo cua tung trinh duyet. Muc
 * "Quan ly du lieu" ton tai chinh vi le do: nguoi dung tu mang du lieu
 * sang may khac bang file JSON.
 */
export function ProfileView() {
  const { profile, update, updateAvatar } = useProfile();
  const {
    mode,
    user,
    vipActive,
    vipThemeEnabled,
    vipBgUrl,
    communityRole,
    gifAllowed,
    avatarCrop,
    bgCrop,
    toggleVipTheme,
    updateVipBgUrl,
    pulseNow,
    logout,
    refreshSession,
  } = useViewerSession();
  const scope = useStorageScope();
  const { favorites, clear: clearFavorites } = useFavorites();
  const { history, clear: clearHistory } = useWatchHistory();
  const { searches, clear: clearSearches } = useRecentSearches();
  const { unreadCount: episodeUnreadCount } = useNotifications();
  const {
    notices: adminNotices,
    warnings: adminWarnings,
    pendingWarnings,
    unreadSupportCount,
    adminUnreadCount,
  } = useAdminNotifications();
  const totalUnread = episodeUnreadCount + adminUnreadCount;
  const latestAdminEntry = adminWarnings[0] ?? adminNotices[0] ?? null;
  const avatarUrl = mode === "user" ? (user?.avatarUrl ?? profile.avatarUrl ?? null) : null;
  const canUploadGif = mode === "user" && (communityRole === "mod" || gifAllowed);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-[calc(6rem+env(safe-area-inset-bottom))] pt-5 sm:px-8 md:pb-14 md:pl-20 md:pt-8 lg:pl-24 lg:pr-12">
      <ProfileHeader
        name={profile.name}
        color={profile.color}
        avatarUrl={avatarUrl}
        avatarCrop={mode === "user" ? (user?.avatarCrop ?? avatarCrop) : null}
        bannerUrl={mode === "user" ? vipBgUrl : null}
        bgCrop={mode === "user" ? (user?.bgCrop ?? bgCrop) : null}
        createdAt={profile.createdAt}
        mode={mode}
        email={user?.email ?? null}
        vipActive={mode === "user" && vipActive}
        communityRole={mode === "user" ? communityRole : "none"}
        gifAllowed={canUploadGif}
        onChange={update}
        onAvatarChange={updateAvatar}
        onRefreshSession={refreshSession}
        onLogout={() => void logout()}
      />

      {mode === "user" && (
        <SuperVipAppearanceSection
          vipActive={vipActive}
          vipThemeEnabled={vipThemeEnabled}
          vipBgUrl={vipBgUrl}
          bgCrop={user?.bgCrop ?? bgCrop}
          communityRole={communityRole}
          gifAllowed={gifAllowed}
          onToggleVipTheme={toggleVipTheme}
          onBgUrlChange={updateVipBgUrl}
          onRefreshAll={async () => {
            await refreshSession();
            await pulseNow(true);
          }}
        />
      )}

      {mode === "user" && (
        <PersonalInfoSection
          displayName={profile.name}
          user={user}
          onSaved={async (nextName) => {
            if (nextName && nextName !== profile.name) {
              update({ name: nextName });
            }
            await refreshSession();
          }}
        />
      )}

      <section
        aria-label="Thông báo tài khoản"
        className="mt-6 flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface p-4 sm:flex-row sm:items-center"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-fg">
              <ThinBellIcon width={17} height={17} className="text-brand" />
              Thông báo
            </span>
            {totalUnread > 0 && (
              <span
                suppressHydrationWarning
                className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-brand-fg"
              >
                {totalUnread} mới
              </span>
            )}
            {pendingWarnings.length > 0 && (
              <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                {pendingWarnings.length} cảnh báo chưa xác nhận
              </span>
            )}
          </div>
          <p className="mt-1 truncate text-xs text-muted" suppressHydrationWarning>
            {unreadSupportCount > 0
              ? `Quản trị viên đã gửi ${unreadSupportCount} tin nhắn hỗ trợ mới.`
              : latestAdminEntry
                ? `${latestAdminEntry.title}${latestAdminEntry.message ? `: ${latestAdminEntry.message}` : ""}`
                : "Chưa có thông báo mới từ quản trị viên. Cập nhật tập phim và tin nhắn Admin sẽ hiện ở đây."}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Link
            href="/thong-bao"
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-chip px-3.5 text-xs font-semibold text-fg transition hover:bg-chip-hover"
          >
            <span>Xem thông báo</span>
            <ChevronRightIcon width={14} height={14} />
          </Link>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent("rapphim:open-support"))}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-3.5 text-xs font-bold text-brand-fg transition hover:brightness-110"
          >
            <span>Chat hỗ trợ Admin</span>
            {unreadSupportCount > 0 && (
              <span className="rounded-full bg-black/20 px-1.5 py-0.5 text-[10px]">
                {unreadSupportCount > 9 ? "9+" : unreadSupportCount}
              </span>
            )}
          </button>
        </div>
      </section>

      <VipMembershipPanel />

      <section className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat icon={<BookmarkIcon />} label="Phim đã lưu" value={favorites.length} href="/da-luu" />
        <Stat icon={<HistoryIcon />} label="Đang xem" value={history.length} href="/dang-xem" />
        <Stat
          icon={<SearchIcon />}
          label="Từ khoá đã tìm"
          value={searches.length}
          href="/lich-su-tim-kiem"
        />
        <Stat icon={<ThinBellIcon />} label="Thông báo" value={totalUnread} href="/thong-bao" />
      </section>

      <MovieRowSection
        title="Tiếp tục xem"
        href="/dang-xem"
        empty="Chưa xem phim nào. Mở một bộ phim bất kỳ, VuaPhim sẽ nhớ tập đang xem dở."
        entries={history.slice(0, PREVIEW_COUNT).map((entry) => ({
          key: `${entry.provider}:${entry.slug}`,
          movie: toSummary(entry),
          footnote: entry.episodeName ? `Đang xem ${entry.episodeName}` : undefined,
        }))}
      />

      <MovieRowSection
        title="Phim đã lưu"
        href="/da-luu"
        empty="Chưa lưu phim nào. Bấm dấu trang ở góc ảnh phim để lưu lại xem sau."
        entries={favorites.slice(0, PREVIEW_COUNT).map((entry) => ({
          key: `${entry.provider}:${entry.slug}`,
          movie: toSummary(entry),
          footnote: relativeTime(new Date(entry.savedAt).toISOString()) ?? undefined,
        }))}
      />

      <DataSection
        scope={scope}
        mode={mode}
        bundle={{
          version: 1,
          exportedAt: new Date().toISOString(),
          profile: { name: profile.name, color: profile.color },
          favorites,
          history,
          searches,
        }}
        onClearAll={() => {
          clearFavorites();
          clearHistory();
          clearSearches();
        }}
      />
    </div>
  );
}

function ProfileHeader({
  name,
  color,
  avatarUrl,
  avatarCrop,
  bannerUrl,
  bgCrop,
  createdAt,
  mode,
  email,
  vipActive,
  communityRole,
  gifAllowed,
  onChange,
  onAvatarChange,
  onRefreshSession,
  onLogout,
}: {
  name: string;
  color: AvatarColorId;
  avatarUrl: string | null;
  avatarCrop: ImageCropBox | null;
  bannerUrl: string | null;
  bgCrop: ImageCropBox | null;
  createdAt: number;
  mode: "user" | "guest" | null;
  email: string | null;
  vipActive: boolean;
  communityRole: "none" | "mod";
  gifAllowed: boolean;
  onChange: (changes: { name?: string; color?: AvatarColorId }) => void;
  onAvatarChange: (nextUrl: string | null) => void;
  onRefreshSession: () => Promise<void>;
  onLogout: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState<string | null>(null);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [failedBannerUrl, setFailedBannerUrl] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  const avatarBadge = resolveAvatarBadge({ isVip: vipActive, communityRole });
  const showBanner = Boolean(bannerUrl) && failedBannerUrl !== bannerUrl;

  function save() {
    const value = draft.trim();
    if (value) {
      onChange({ name: value });
    }
    setEditing(false);
  }

  function handleAvatarSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || mode !== "user") return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type) && !isGifFile(file)) {
      setAvatarError("Chỉ hỗ trợ ảnh định dạng JPG, PNG, WebP hoặc GIF.");
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setAvatarError("Dung lượng ảnh tối đa 5 MB. Vui lòng chọn ảnh nhỏ hơn.");
      return;
    }
    if (isGifFile(file) && !gifAllowed) {
      setAvatarError("Chỉ Mod hoặc thành viên được Admin cấp quyền mới được dùng ảnh đại diện GIF động.");
      return;
    }

    setAvatarError(null);
    setPendingAvatarFile(file);
  }

  async function handleAvatarCropConfirm(result: ImageCropConfirmResult) {
    if (mode !== "user") return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const formData = new FormData();
      formData.append("file", result.file);
      formData.append("cropX", String(result.crop.x));
      formData.append("cropY", String(result.crop.y));
      formData.append("cropScale", String(result.crop.scale));
      const res = await fetch("/api/auth/avatar", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as {
        data?: {
          avatarUrl?: string | null;
          url?: string | null;
          user?: { avatarUrl?: string | null };
        };
        avatarUrl?: string | null;
        message?: string;
      } | null;

      if (!res.ok) {
        setAvatarError(json?.message ?? "Tải ảnh đại diện thất bại. Vui lòng thử lại.");
        return;
      }

      const nextUrl =
        json?.data?.avatarUrl ??
        json?.data?.user?.avatarUrl ??
        json?.data?.url ??
        json?.avatarUrl ??
        null;

      if (!nextUrl) {
        setAvatarError("Máy chủ không trả về đường dẫn ảnh đại diện mới. Vui lòng thử lại.");
        return;
      }
      onAvatarChange(nextUrl);
      await onRefreshSession();
      setPendingAvatarFile(null);
    } catch {
      setAvatarError("Không thể kết nối máy chủ khi tải ảnh đại diện.");
    } finally {
      setAvatarBusy(false);
    }
  }

  async function handleAvatarDelete() {
    if (mode !== "user" || avatarBusy) return;
    setAvatarBusy(true);
    setAvatarError(null);
    try {
      const res = await fetch("/api/auth/avatar", { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        setAvatarError(json?.message ?? "Không xoá được ảnh đại diện. Vui lòng thử lại.");
        return;
      }
      onAvatarChange(null);
      await onRefreshSession();
    } catch {
      setAvatarError("Không thể kết nối máy chủ khi xoá ảnh đại diện.");
    } finally {
      setAvatarBusy(false);
    }
  }

  return (
    <section className="overflow-hidden rounded-3xl border border-border bg-surface/90 shadow-2xl backdrop-blur-xl">
      {/* Anh bia / hinh nen Obsidian-Gold dau trang /ho-so */}
      <div className="relative h-44 w-full overflow-hidden bg-gradient-to-br from-[#1b1610] via-[#0e1017] to-[#17120c] sm:h-56">
        {showBanner ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={bannerUrl!}
            alt={`Ảnh nền của ${name}`}
            loading="eager"
            fetchPriority="high"
            onError={() => setFailedBannerUrl(bannerUrl)}
            style={buildCropStyle(bgCrop)}
            className="size-full object-cover"
          />
        ) : (
          <div className="size-full bg-[radial-gradient(circle_at_top_right,rgba(201,164,92,0.28),transparent_58%),radial-gradient(circle_at_bottom_left,rgba(180,83,9,0.16),transparent_55%)]" />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-surface/35 to-black/25"
        />
      </div>

      <div className="px-5 pb-6 sm:px-7">
      <div className="-mt-14 flex flex-col items-center gap-4 text-center sm:flex-row sm:items-end sm:gap-6 sm:text-left">
      <div className="relative z-10 flex shrink-0 flex-col items-center gap-2.5">
        <div
          className={`flex items-center justify-center rounded-full bg-surface p-1.5 shadow-xl ring-1 ring-border/70 ${
            avatarBadge === "mod"
              ? "mx-4 my-1 sm:mx-6"
              : avatarBadge === "vip"
                ? "mx-2 my-0.5"
                : ""
          }`}
        >
          <AvatarWithFrame
            src={mode === "user" ? avatarUrl : null}
            alt={name}
            fallbackText={name}
            fallbackColor={color}
            badge={avatarBadge}
            crop={avatarCrop}
            size={88}
          >
            {avatarBusy && (
              <span className="absolute inset-0 grid place-items-center bg-black/55">
                <span className="size-6 animate-spin rounded-full border-2 border-white border-t-transparent" />
              </span>
            )}
          </AvatarWithFrame>
        </div>

        {mode === "user" && (
          <div className="flex flex-wrap items-center justify-center gap-1.5">
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleAvatarSelect}
              className="hidden"
            />
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => avatarInputRef.current?.click()}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border bg-chip px-3 text-xs font-medium text-fg transition hover:bg-chip-hover disabled:cursor-not-allowed disabled:opacity-60"
            >
              {avatarBusy && (
                <span className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent" />
              )}
              <span>Đổi ảnh đại diện</span>
            </button>
            {avatarUrl && (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => void handleAvatarDelete()}
                className="inline-flex h-8 items-center rounded-full border border-red-500/35 bg-red-500/10 px-3 text-xs font-medium text-red-400 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-60"
              >
                Xoá ảnh
              </button>
            )}
          </div>
        )}
        {mode === "user" && (
          <p className="max-w-[210px] text-center text-[11px] leading-snug text-muted">
            JPG/PNG/WebP &le; 5MB · .gif động dành cho Mod hoặc thành viên được Admin cấp quyền
          </p>
        )}
      </div>

      <ImageCropModal
        open={Boolean(pendingAvatarFile)}
        file={pendingAvatarFile}
        variant="avatar"
        title="Chọn vùng ảnh đại diện"
        busy={avatarBusy}
        onCancel={() => {
          if (!avatarBusy) setPendingAvatarFile(null);
        }}
        onConfirm={handleAvatarCropConfirm}
      />

      <div className="relative z-10 min-w-0 w-full flex-1">
        {editing ? (
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <input
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") save();
                if (event.key === "Escape") setEditing(false);
              }}
              maxLength={40}
              aria-label="Tên hiển thị"
              className="h-10 w-full max-w-xs rounded-lg border border-border bg-canvas px-3 text-base text-fg outline-none focus:border-blue-500 sm:w-auto sm:text-lg"
            />
            <button
              type="button"
              onClick={save}
              className="flex h-10 items-center gap-2 rounded-full bg-chip-active px-4 text-sm font-medium text-chip-active-fg transition hover:opacity-90"
            >
              <CheckIcon width={18} height={18} />
              Lưu
            </button>
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="h-10 rounded-full bg-chip px-4 text-sm font-medium text-fg transition hover:bg-chip-hover"
            >
              Huỷ
            </button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start sm:gap-2.5">
            <h1 className="max-w-full break-words text-2xl font-semibold text-fg sm:text-3xl" suppressHydrationWarning>
              {name}
            </h1>
            {vipActive && (
              <>
                <RoleBadgePill badge="vip" size="sm" />
                <span className="vip-badge-supervip inline-flex items-center gap-1 rounded-full px-3 py-0.5 text-xs font-black tracking-wider">
                  SUPERVIP
                </span>
              </>
            )}
            {communityRole === "mod" && <RoleBadgePill badge="mod" size="sm" />}
            {mode === "guest" ? (
              <span className="rounded-full border border-brand/40 bg-brand/15 px-3 py-0.5 text-xs font-semibold text-brand">
                Tài khoản Khách
              </span>
            ) : mode === "user" ? (
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-0.5 text-xs font-semibold text-emerald-400">
                Thành viên
              </span>
            ) : null}
            <button
              type="button"
              onClick={() => {
                setDraft(name);
                setEditing(true);
              }}
              className="h-9 rounded-full bg-chip px-4 text-sm font-medium text-fg transition hover:bg-chip-hover"
            >
              Đổi tên
            </button>
            {mode === "guest" && (
              <Link
                href="/login"
                className="inline-flex h-9 items-center rounded-full bg-brand px-4 text-sm font-semibold text-brand-fg transition hover:opacity-90"
              >
                Đăng nhập / Đăng ký
              </Link>
            )}
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-red-500/40 bg-red-500/10 px-4 text-sm font-medium text-red-400 transition hover:bg-red-500/20"
            >
              <LogOutIcon width={16} height={16} />
              {mode === "guest" ? "Thoát phiên khách" : "Đăng xuất"}
            </button>
          </div>
        )}

        {avatarError && (
          <p role="alert" className="mt-2 text-xs font-medium text-red-400">
            {avatarError}
          </p>
        )}

        <p className="mt-2 break-words text-sm text-muted" suppressHydrationWarning>
          {mode === "user" && email
            ? `${email} • Dữ liệu Đang xem / Đã lưu được đồng bộ theo tài khoản`
            : createdAt
              ? `Phiên khách tạo ${relativeTime(new Date(createdAt).toISOString()) ?? "gần đây"} • Chỉ lưu trên trình duyệt này`
              : "Tài khoản Khách • Dữ liệu chỉ lưu cục bộ trên trình duyệt này"}
        </p>

        {mode === "guest" && (
          <p className="mt-1.5 text-xs text-muted">
            Đăng nhập tài khoản Thành viên để tải lên ảnh đại diện riêng.
          </p>
        )}

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
          <span className="text-xs text-muted">Màu đại diện:</span>
          {AVATAR_COLORS.map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => onChange({ color: option.id })}
              aria-label={`Màu ${option.label}`}
              aria-pressed={option.id === color}
              suppressHydrationWarning
              className={`motion-btn size-7 rounded-full ${option.className} ${
                option.id === color ? "ring-2 ring-fg ring-offset-2 ring-offset-canvas" : ""
              }`}
            />
          ))}
        </div>
      </div>
      </div>
      </div>
    </section>
  );
}

function SuperVipAppearanceSection({
  vipActive,
  vipThemeEnabled,
  vipBgUrl,
  bgCrop,
  communityRole,
  gifAllowed,
  onToggleVipTheme,
  onBgUrlChange,
  onRefreshAll,
}: {
  vipActive: boolean;
  vipThemeEnabled: boolean;
  vipBgUrl: string | null;
  bgCrop: ImageCropBox;
  communityRole: "none" | "mod";
  gifAllowed: boolean;
  onToggleVipTheme: (enabled: boolean) => Promise<void>;
  onBgUrlChange: (url: string | null) => void;
  onRefreshAll: () => Promise<void>;
}) {
  const bgInputRef = useRef<HTMLInputElement>(null);
  const [toggleBusy, setToggleBusy] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);
  const [bgMessage, setBgMessage] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [failedBgUrl, setFailedBgUrl] = useState<string | null>(null);
  const [pendingBgFile, setPendingBgFile] = useState<File | null>(null);

  const canUploadStaticBg = vipActive || communityRole === "mod";
  const canUploadGif = communityRole === "mod" || gifAllowed;
  const canUploadBg = canUploadStaticBg || canUploadGif;
  const showPreview = Boolean(vipBgUrl) && failedBgUrl !== vipBgUrl;

  async function handleToggle() {
    if (!vipActive || toggleBusy) return;
    setToggleBusy(true);
    try {
      await onToggleVipTheme(!vipThemeEnabled);
    } finally {
      setToggleBusy(false);
    }
  }

  function handleBgSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !canUploadBg) return;

    const isGif = isGifFile(file);
    if (!ALLOWED_IMAGE_TYPES.has(file.type) && !isGif) {
      setBgMessage({ kind: "err", text: "Chỉ hỗ trợ ảnh định dạng JPG, PNG, WebP hoặc GIF." });
      return;
    }
    if (file.size > MAX_BACKGROUND_BYTES) {
      setBgMessage({ kind: "err", text: "Dung lượng hình nền tối đa 5 MB. Vui lòng chọn ảnh nhỏ hơn." });
      return;
    }
    if (isGif && !canUploadGif) {
      setBgMessage({
        kind: "err",
        text: "Chỉ Mod hoặc thành viên được Admin cấp quyền mới được tải lên hình nền GIF động.",
      });
      return;
    }
    if (!isGif && !canUploadStaticBg) {
      setBgMessage({
        kind: "err",
        text: "Tài khoản của bạn được cấp quyền tải ảnh GIF động; ảnh tĩnh yêu cầu VIP hoặc Mod.",
      });
      return;
    }

    setBgMessage(null);
    setPendingBgFile(file);
  }

  async function handleBgCropConfirm(result: ImageCropConfirmResult) {
    if (!canUploadBg) return;
    setBgBusy(true);
    setBgMessage(null);
    try {
      const formData = new FormData();
      formData.append("file", result.file);
      formData.append("cropX", String(result.crop.x));
      formData.append("cropY", String(result.crop.y));
      formData.append("cropScale", String(result.crop.scale));
      const res = await fetch("/api/auth/background", {
        method: "POST",
        body: formData,
      });
      const json = (await res.json().catch(() => null)) as {
        data?: {
          vipBgUrl?: string | null;
          backgroundUrl?: string | null;
          url?: string | null;
        };
        vipBgUrl?: string | null;
        message?: string;
      } | null;

      if (!res.ok) {
        setBgMessage({
          kind: "err",
          text: json?.message ?? "Không tải được ảnh nền lên máy chủ.",
        });
        return;
      }

      const nextUrl =
        json?.data?.vipBgUrl ??
        json?.data?.backgroundUrl ??
        json?.data?.url ??
        json?.vipBgUrl ??
        null;

      setFailedBgUrl(null);
      if (nextUrl) {
        onBgUrlChange(nextUrl);
      }
      await onRefreshAll();
      setPendingBgFile(null);
      setBgMessage({ kind: "ok", text: "Đã cập nhật ảnh nền hồ sơ và trang cá nhân." });
    } catch {
      setBgMessage({ kind: "err", text: "Không kết nối được tới máy chủ khi tải ảnh nền." });
    } finally {
      setBgBusy(false);
    }
  }

  async function handleBgDelete() {
    if (!canUploadBg || bgBusy) return;
    setBgBusy(true);
    setBgMessage(null);
    try {
      const res = await fetch("/api/auth/background", { method: "DELETE" });
      const json = (await res.json().catch(() => null)) as { message?: string } | null;
      if (!res.ok) {
        setBgMessage({ kind: "err", text: json?.message ?? "Không xoá được ảnh nền." });
        return;
      }
      setFailedBgUrl(null);
      onBgUrlChange(null);
      await onRefreshAll();
      setBgMessage({ kind: "ok", text: "Đã xoá ảnh nền tuỳ biến." });
    } catch {
      setBgMessage({ kind: "err", text: "Không kết nối được tới máy chủ khi xoá ảnh nền." });
    } finally {
      setBgBusy(false);
    }
  }

  return (
    <section
      className={`ux mt-8 rounded-2xl border p-5 backdrop-blur-xl sm:p-6 ${
        vipActive && vipThemeEnabled ? "vip-obsidian-surface" : "border-border bg-surface/85 shadow-lg"
      }`}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="vip-badge-supervip rounded-full px-2.5 py-0.5 text-[10px] font-black tracking-wider">
              SUPERVIP THEME
            </span>
            <h2 className="text-base font-bold text-fg sm:text-lg">
              Giao diện SuperVIP (Obsidian Gold/Ruby)
            </h2>
          </div>
          <p className="mt-1 text-sm text-muted">
            {vipActive
              ? "Bật bảng màu Obsidian đen tuyền phối vàng kim & ruby, logo SuperVIP, màn hình chờ VIP và hình nền tuỳ biến."
              : "Đặc quyền dành riêng cho thành viên SuperVIP. Nâng cấp gói VIP bên dưới để mở khóa."}
          </p>
        </div>

        <button
          type="button"
          role="switch"
          aria-checked={vipActive && vipThemeEnabled}
          disabled={!vipActive || toggleBusy}
          onClick={() => void handleToggle()}
          className={`inline-flex h-10 shrink-0 items-center gap-3 rounded-full border px-4 text-xs font-bold transition disabled:cursor-not-allowed disabled:opacity-45 ${
            vipActive && vipThemeEnabled
              ? "border-[#e2b857]/70 bg-[#e2b857]/18 text-[#f6d57a]"
              : "border-border bg-chip text-fg hover:bg-chip-hover"
          }`}
        >
          <span>{vipActive && vipThemeEnabled ? "Đang bật SuperVIP" : "Đang tắt"}</span>
          <span
            aria-hidden="true"
            className={`relative inline-flex h-5 w-9 items-center rounded-full transition ${
              vipActive && vipThemeEnabled ? "bg-[#e2b857]" : "bg-surface-strong"
            }`}
          >
            <span
              className={`size-4 rounded-full bg-[#040508] transition-transform ${
                vipActive && vipThemeEnabled ? "translate-x-4" : "translate-x-0.5"
              }`}
            />
          </span>
        </button>
      </div>

      {/* Khu vuc Anh nen trang web & ho so */}
      <div className="mt-5 border-t border-border/70 pt-5">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="space-y-1">
            <h3 className="text-sm font-bold text-fg">Ảnh nền trang cá nhân &amp; SuperVIP</h3>
            <p className="text-xs leading-5 text-muted">
              Hỗ trợ JPG, PNG, WebP &le; <strong>5 MB</strong> (VIP/Mod) ·{" "}
              <span className="text-fg/85">.gif động dành cho Mod hoặc thành viên được Admin cấp quyền.</span>
            </p>
            {canUploadBg && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <input
                  ref={bgInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  onChange={handleBgSelect}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={bgBusy}
                  onClick={() => bgInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-55"
                >
                  {bgBusy ? "Đang xử lý..." : vipBgUrl ? "Đổi ảnh nền" : "Chọn ảnh nền (tối đa 5 MB)"}
                </button>
                {vipBgUrl && (
                  <button
                    type="button"
                    disabled={bgBusy}
                    onClick={() => void handleBgDelete()}
                    className="inline-flex h-9 items-center rounded-xl border border-red-500/40 bg-red-500/10 px-4 text-xs font-semibold text-red-400 transition hover:bg-red-500/20 disabled:opacity-55"
                  >
                    Xoá ảnh nền
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="w-full md:w-64">
            <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-[#040508]">
              {showPreview ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={vipBgUrl!}
                    alt="Xem trước ảnh nền SuperVIP"
                    onError={() => setFailedBgUrl(vipBgUrl)}
                    style={buildCropStyle(bgCrop)}
                    className="size-full object-cover opacity-90 brightness-[1.04]"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-[#040508]/65 via-transparent to-[#040508]/20"
                  />
                  <span className="absolute bottom-2 left-2.5 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-semibold text-[#f6d57a]">
                    Xem trước ảnh nền
                  </span>
                </>
              ) : (
                <div className="grid size-full place-items-center px-3 text-center text-xs text-muted">
                  {canUploadBg ? "Chưa đặt ảnh nền tuỳ biến" : "Chỉ mở khoá cho VIP / Mod / quyền GIF"}
                </div>
              )}
            </div>
          </div>
        </div>

        {bgMessage && (
          <p
            role={bgMessage.kind === "err" ? "alert" : "status"}
            className={`mt-3 rounded-xl border px-3.5 py-2 text-xs ${
              bgMessage.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                : "border-red-500/40 bg-red-500/10 text-red-400"
            }`}
          >
            {bgMessage.text}
          </p>
        )}
      </div>

      <ImageCropModal
        open={Boolean(pendingBgFile)}
        file={pendingBgFile}
        variant="background"
        title="Căn chỉnh ảnh nền (16:9)"
        busy={bgBusy}
        onCancel={() => {
          if (!bgBusy) setPendingBgFile(null);
        }}
        onConfirm={handleBgCropConfirm}
      />
    </section>
  );
}

const GENDER_OPTIONS = ["", "Nam", "Nữ", "Phi nhị nguyên", "Khác", "Không tiết lộ"] as const;
const RELATIONSHIP_OPTIONS = [
  "",
  "Độc thân",
  "Đang hẹn hò",
  "Đã kết hôn",
  "Phức tạp",
  "Không tiết lộ",
] as const;
const ORIENTATION_OPTIONS = [
  "",
  "Dị tính",
  "Đồng tính",
  "Song tính",
  "Toàn tính",
  "Vô tính",
  "Không tiết lộ",
] as const;

export function PersonalInfoSection({
  displayName,
  user,
  onSaved,
}: {
  displayName: string;
  user: ReturnType<typeof useViewerSession>["user"];
  onSaved: (nextDisplayName?: string) => Promise<void>;
}) {
  const [handle, setHandle] = useState("");
  const [country, setCountry] = useState(user?.country ?? "");
  const [city, setCity] = useState(user?.city ?? "");
  const [gender, setGender] = useState(user?.gender ?? "");
  const [relationshipStatus, setRelationshipStatus] = useState(user?.relationshipStatus ?? "");
  const [sexualOrientation, setSexualOrientation] = useState(user?.sexualOrientation ?? "");
  const [dob, setDob] = useState(user?.dob ?? "");
  const [bio, setBio] = useState(user?.bio ?? "");
  const [hideBackgroundPublic, setHideBackgroundPublic] = useState(false);
  const [adultVerified, setAdultVerified] = useState(Boolean(user?.adultVerified));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    getMySocialProfile()
      .then((sp) => {
        if (cancelled) return;
        setHandle(sp.handle || "");
        setCountry(sp.country ?? user?.country ?? "");
        setCity(sp.city ?? user?.city ?? "");
        setGender(sp.gender ?? user?.gender ?? "");
        setRelationshipStatus(sp.relationshipStatus ?? user?.relationshipStatus ?? "");
        setSexualOrientation(sp.sexualOrientation ?? user?.sexualOrientation ?? "");
        setDob(sp.dob ?? user?.dob ?? "");
        setBio(sp.bio ?? user?.bio ?? "");
        setHideBackgroundPublic(Boolean(sp.hideBackgroundPublic));
        setAdultVerified(Boolean(sp.adultVerified || user?.adultVerified));
      })
      .catch(() => {
        // Giu gia tri tu session neu social profile tam chua tai duoc.
      });
    return () => {
      cancelled = true;
    };
  }, [user?.adultVerified, user?.bio, user?.city, user?.country, user?.dob, user?.gender, user?.relationshipStatus, user?.sexualOrientation]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await updateMySocialProfile({
        ...(handle.trim() ? { handle: handle.trim() } : {}),
        displayName,
        country: country.trim(),
        city: city.trim(),
        gender: gender.trim(),
        relationshipStatus: relationshipStatus.trim(),
        sexualOrientation: sexualOrientation.trim(),
        dob: dob.trim(),
        bio: bio.slice(0, 1000),
        hideBackgroundPublic,
      });
      setHandle(updated.handle);
      setAdultVerified(Boolean(updated.adultVerified));
      await onSaved(updated.displayName);
      setNotice({ kind: "ok", text: "Đã lưu thông tin cá nhân và hồ sơ công khai." });
    } catch (err) {
      setNotice({
        kind: "err",
        text: err instanceof SocialApiError ? err.message : "Không lưu được thông tin cá nhân.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="mt-6 rounded-2xl border border-border bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-fg sm:text-lg">Thông tin cá nhân &amp; Hồ sơ công khai</h2>
            {adultVerified && (
              <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-400">
                Đã xác minh 18+
              </span>
            )}
          </div>
          <p className="mt-1 text-xs text-muted">
            Cập nhật nơi ở, giới tính, tình trạng quan hệ, ngày sinh (&ge;18 để xem video riêng tư) và tiểu sử hiển thị trên trang cá nhân.
          </p>
        </div>
        {handle && (
          <Link
            href={`/u/${encodeURIComponent(handle)}`}
            className="inline-flex h-9 items-center gap-1.5 rounded-full border border-border bg-chip px-3.5 text-xs font-semibold text-fg transition hover:bg-chip-hover"
          >
            <span>Xem trang @{handle}</span>
            <ChevronRightIcon width={14} height={14} />
          </Link>
        )}
      </div>

      <form onSubmit={handleSubmit} className="mt-5 grid gap-4 text-xs sm:grid-cols-2">
        <label className="block">
          <span className="font-medium text-muted">Handle công khai (@handle)</span>
          <input
            value={handle}
            onChange={(e) => setHandle(e.target.value)}
            maxLength={32}
            placeholder="vd: minh_anh"
            className="mt-1 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-fg outline-none focus:border-brand"
          />
        </label>

        <label className="block">
          <span className="font-medium text-muted">Ngày sinh (YYYY-MM-DD)</span>
          <input
            type="date"
            value={dob}
            onChange={(e) => setDob(e.target.value)}
            className="mt-1 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-fg outline-none focus:border-brand"
          />
        </label>

        <label className="block">
          <span className="font-medium text-muted">Quốc gia</span>
          <input
            value={country}
            onChange={(e) => setCountry(e.target.value)}
            maxLength={80}
            placeholder="vd: Việt Nam"
            className="mt-1 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-fg outline-none focus:border-brand"
          />
        </label>

        <label className="block">
          <span className="font-medium text-muted">Thành phố / Tỉnh</span>
          <input
            value={city}
            onChange={(e) => setCity(e.target.value)}
            maxLength={80}
            placeholder="vd: TP. Hồ Chí Minh"
            className="mt-1 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-fg outline-none focus:border-brand"
          />
        </label>

        <label className="block">
          <span className="font-medium text-muted">Giới tính</span>
          <select
            value={GENDER_OPTIONS.includes(gender as (typeof GENDER_OPTIONS)[number]) ? gender : ""}
            onChange={(e) => setGender(e.target.value)}
            className="mt-1 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-fg outline-none focus:border-brand"
          >
            <option value="">-- Chưa chọn --</option>
            {GENDER_OPTIONS.filter(Boolean).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="font-medium text-muted">Tình trạng mối quan hệ</span>
          <select
            value={
              RELATIONSHIP_OPTIONS.includes(relationshipStatus as (typeof RELATIONSHIP_OPTIONS)[number])
                ? relationshipStatus
                : ""
            }
            onChange={(e) => setRelationshipStatus(e.target.value)}
            className="mt-1 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-fg outline-none focus:border-brand"
          >
            <option value="">-- Chưa chọn --</option>
            {RELATIONSHIP_OPTIONS.filter(Boolean).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <label className="block sm:col-span-2">
          <span className="font-medium text-muted">Xu hướng tính dục</span>
          <select
            value={
              ORIENTATION_OPTIONS.includes(sexualOrientation as (typeof ORIENTATION_OPTIONS)[number])
                ? sexualOrientation
                : ""
            }
            onChange={(e) => setSexualOrientation(e.target.value)}
            className="mt-1 h-10 w-full rounded-xl border border-border bg-canvas px-3 text-fg outline-none focus:border-brand"
          >
            <option value="">-- Chưa chọn --</option>
            {ORIENTATION_OPTIONS.filter(Boolean).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        </label>

        <label className="block sm:col-span-2">
          <div className="flex items-center justify-between">
            <span className="font-medium text-muted">Tiểu sử / Giới thiệu bản thân</span>
            <span className="font-mono text-[11px] text-muted">{bio.length}/1000</span>
          </div>
          <textarea
            rows={3}
            maxLength={1000}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="Viết vài dòng giới thiệu về bạn hoặc gu phim yêu thích..."
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2.5 text-fg outline-none focus:border-brand"
          />
        </label>

        <label className="flex items-center gap-2 font-medium text-fg sm:col-span-2">
          <input
            type="checkbox"
            checked={hideBackgroundPublic}
            onChange={(e) => setHideBackgroundPublic(e.target.checked)}
          />
          <span>Ẩn hình nền tuỳ biến khi người khác xem hồ sơ công khai</span>
        </label>

        {notice && (
          <p
            role={notice.kind === "err" ? "alert" : "status"}
            className={`rounded-xl border px-3.5 py-2 sm:col-span-2 ${
              notice.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-400"
                : "border-red-500/40 bg-red-500/10 text-red-400"
            }`}
          >
            {notice.text}
          </p>
        )}

        <div className="flex justify-end sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-brand px-6 text-xs font-bold text-brand-fg transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? "Đang lưu..." : "Lưu thay đổi"}
          </button>
        </div>
      </form>
    </section>
  );
}

function Stat({
  icon,
  label,
  value,
  href,
}: {
  icon: React.ReactNode;
  label: string;
  value: number;
  href?: string;
}) {
  const body = (
    <>
      <span className="text-muted">{icon}</span>
      <span className="mt-2 text-2xl font-semibold text-fg" suppressHydrationWarning>
        {value}
      </span>
      <span className="text-xs text-muted">{label}</span>
    </>
  );

  const className =
    "flex flex-col items-start rounded-xl bg-surface px-4 py-4 transition hover:bg-surface-hover";

  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

function MovieRowSection({
  title,
  href,
  empty,
  entries,
}: {
  title: string;
  href: string;
  empty: string;
  entries: Array<{ key: string; movie: ReturnType<typeof toSummary>; footnote?: string }>;
}) {
  return (
    <section className="mt-10">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-fg">{title}</h2>
        {entries.length > 0 && (
          <Link
            href={href}
            className="flex items-center gap-1 rounded-full bg-chip px-3 py-1.5 text-xs font-medium text-fg transition hover:bg-chip-hover"
          >
            Xem tất cả
            <ChevronRightIcon width={16} height={16} />
          </Link>
        )}
      </div>

      {entries.length === 0 ? (
        <p className="rounded-xl bg-surface px-6 py-8 text-sm text-muted">{empty}</p>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 md:grid-cols-4">
          {entries.map((entry) => (
            <MovieCard key={entry.key} movie={entry.movie} variant="portrait" footnote={entry.footnote} />
          ))}
        </div>
      )}
    </section>
  );
}

function DataSection({
  scope,
  mode,
  bundle,
  onClearAll,
}: {
  scope: string;
  mode: "user" | "guest" | null;
  bundle: ExportBundle;
  onClearAll: () => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  function exportJson() {
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `vuaphim-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
    setMessage("Đã tải file dữ liệu về máy.");
  }

  async function importJson(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    try {
      const parsed = JSON.parse(await file.text()) as Partial<ExportBundle>;

      // Ghi thang vao localStorage roi tai lai: don gian va chac chan hon
      // viec ghep tung store, vi moi store deu tu doc lai khi trang mo lai.
      if (Array.isArray(parsed.favorites)) {
        hydrateStorageValue(scopedKey("favorites", scope), parsed.favorites);
      }
      if (Array.isArray(parsed.history)) {
        hydrateStorageValue(scopedKey("history", scope), parsed.history);
      }
      if (Array.isArray(parsed.searches)) {
        hydrateStorageValue(scopedKey("searches", scope), parsed.searches);
      }
      if (parsed.profile && typeof parsed.profile.name === "string") {
        hydrateStorageValue(scopedKey("profile", scope), {
          ...parsed.profile,
          createdAt: Date.now(),
        });
      }
      window.location.reload();
    } catch {
      setMessage("File không đọc được. Hãy chọn đúng file JSON đã xuất từ VuaPhim.");
    }
  }

  return (
    <section className="mt-10">
      <h2 className="mb-1 text-lg font-semibold text-fg">Quản lý dữ liệu</h2>
      <p className="mb-4 max-w-2xl text-sm leading-6 text-muted">
        {mode === "user"
          ? "Thư viện tài khoản được đồng bộ lên máy chủ, đồng thời bạn có thể xuất/nhập bản sao JSON bất cứ lúc nào."
          : "Thư viện Khách nằm trong trình duyệt này, không có bản sao trên máy chủ. Đăng ký tài khoản hoặc xuất ra file JSON để giữ lại."}
      </p>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={exportJson}
          className="h-9 rounded-full bg-chip px-4 text-sm font-medium text-fg transition hover:bg-chip-hover"
        >
          Xuất dữ liệu
        </button>

        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="h-9 rounded-full bg-chip px-4 text-sm font-medium text-fg transition hover:bg-chip-hover"
        >
          Nhập từ file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          onChange={importJson}
          className="hidden"
        />

        {confirming ? (
          <>
            <button
              type="button"
              onClick={() => {
                onClearAll();
                setConfirming(false);
                setMessage("Đã xoá toàn bộ thư viện trên trình duyệt này.");
              }}
              className="flex h-9 items-center gap-2 rounded-full bg-brand px-4 text-sm font-medium text-brand-fg transition hover:opacity-90"
            >
              <TrashIcon width={18} height={18} />
              Xác nhận xoá tất cả
            </button>
            <button
              type="button"
              onClick={() => setConfirming(false)}
              className="h-9 rounded-full bg-chip px-4 text-sm font-medium text-fg transition hover:bg-chip-hover"
            >
              Huỷ
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className="flex h-9 items-center gap-2 rounded-full bg-chip px-4 text-sm font-medium text-fg transition hover:bg-chip-hover"
          >
            <TrashIcon width={18} height={18} />
            Xoá toàn bộ thư viện
          </button>
        )}
      </div>

      {message && (
        <p role="status" className="mt-3 text-sm text-muted">
          {message}
        </p>
      )}
    </section>
  );
}
