"use client";

import {
  Ban,
  Check,
  Film,
  HeartHandshake,
  MapPin,
  MessageSquare,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type CSSProperties } from "react";

import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import { resolveNameTierClass, resolveRankBadgeLabel } from "@/lib/name-tier";
import {
  blockUser,
  getPublicSocialProfile,
  removeFriend,
  sendFriendRequest,
  SocialApiError,
  unblockUser,
  type SocialProfile,
} from "@/lib/social-api";

function buildBgCropStyle(crop: ImageCropBox | null | undefined): CSSProperties | undefined {
  if (!crop) return undefined;
  if (crop.x === 50 && crop.y === 50 && crop.scale === 1) return undefined;
  return {
    objectPosition: `${crop.x}% ${crop.y}%`,
    transform: `scale(${crop.scale})`,
    transformOrigin: `${crop.x}% ${crop.y}%`,
  };
}

export default function PublicUserProfilePage() {
  const params = useParams<{ handle: string }>();
  const handle = decodeURIComponent(params?.handle ?? "");

  const [profile, setProfile] = useState<SocialProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState<{ status: number; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadProfile = useCallback(async () => {
    if (!handle) return;
    try {
      const data = await getPublicSocialProfile(handle);
      setProfile(data);
      setErrorState(null);
    } catch (err) {
      if (err instanceof SocialApiError) {
        setErrorState({ status: err.status, message: err.message });
      } else {
        setErrorState({ status: 500, message: "Không tải được hồ sơ thành viên." });
      }
      setProfile(null);
    } finally {
      setLoading(false);
    }
  }, [handle]);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      if (!handle) return;
      try {
        const data = await getPublicSocialProfile(handle);
        if (!cancelled) {
          setProfile(data);
          setErrorState(null);
        }
      } catch (err) {
        if (!cancelled) {
          if (err instanceof SocialApiError) {
            setErrorState({ status: err.status, message: err.message });
          } else {
            setErrorState({ status: 500, message: "Không tải được hồ sơ thành viên." });
          }
          setProfile(null);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [handle]);

  const handleAction = useCallback(
    async (fn: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      try {
        await fn();
        await loadProfile();
      } catch (err) {
        if (err instanceof SocialApiError) {
          setErrorState({ status: err.status, message: err.message });
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, loadProfile],
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-5 pb-14 pt-20 sm:px-8 md:pt-8">
        <div className="overflow-hidden rounded-3xl border border-border bg-surface shadow-2xl">
          <div className="relative h-48 w-full bg-gradient-to-br from-[#1b1610] via-[#0e1017] to-[#17120c] sm:h-60">
            <div className="size-full bg-[radial-gradient(circle_at_top_right,rgba(201,164,92,0.28),transparent_58%),radial-gradient(circle_at_bottom_left,rgba(180,83,9,0.16),transparent_55%)]" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-surface/30 to-black/20"
            />
          </div>
          <div className="px-6 pb-6">
            <div className="-mt-12 flex items-end gap-4">
              <div className="size-[108px] animate-pulse rounded-full border-4 border-surface bg-surface-strong" />
              <div className="space-y-2 pb-2">
                <div className="h-6 w-40 animate-pulse rounded-lg bg-surface-strong" />
                <div className="h-3.5 w-28 animate-pulse rounded bg-surface-strong/70" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (errorState || !profile) {
    const isBlockedOrPrivate = errorState?.status === 403;
    const isUnauthorized = errorState?.status === 401;
    return (
      <div className="mx-auto max-w-lg px-5 pb-14 pt-24 text-center">
        <div className="rounded-3xl border border-border bg-surface p-8">
          <ShieldAlert className="mx-auto size-10 text-amber-400" />
          <h1 className="mt-4 text-lg font-extrabold text-fg">
            {isUnauthorized
              ? "Vui lòng đăng nhập để xem hồ sơ"
              : isBlockedOrPrivate
                ? "Hồ sơ này đang bị giới hạn"
                : "Không tìm thấy người dùng"}
          </h1>
          <p className="mt-2 text-xs text-muted">
            {errorState?.message || "Tài khoản không tồn tại hoặc đã thiết lập quyền riêng tư."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {isUnauthorized ? (
              <Link
                href="/login"
                className="inline-flex h-10 items-center rounded-full bg-brand px-5 text-xs font-bold text-brand-fg"
              >
                Đăng nhập ngay
              </Link>
            ) : (
              <Link
                href="/ban-be"
                className="inline-flex h-10 items-center rounded-full bg-brand px-5 text-xs font-bold text-brand-fg"
              >
                Về trang Bạn bè
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  const tierCls = resolveNameTierClass(profile.nameTier);
  const rankBadge = resolveRankBadgeLabel(profile.nameTier);
  const avatarBadge = resolveAvatarBadge({
    vipActive: profile.vipActive,
    communityRole: profile.communityRole,
  });
  const isSelf = profile.friendshipStatus === "self" || profile.friendStatus === "self";
  const isGuestViewer = profile.friendshipStatus === "guest" || profile.friendStatus === "guest";
  const isFriends =
    profile.isFriend ||
    profile.friendshipStatus === "friends" ||
    profile.friendStatus === "friends";
  const isOutgoing =
    profile.friendshipStatus === "pending_sent" || profile.friendStatus === "outgoing";
  const isIncoming =
    profile.friendshipStatus === "pending_received" || profile.friendStatus === "incoming";

  const locationText = [profile.city, profile.country].filter(Boolean).join(", ");
  const infoPills = [
    locationText ? { icon: MapPin, label: "Nơi ở", value: locationText } : null,
    profile.gender ? { icon: Users, label: "Giới tính", value: profile.gender } : null,
    profile.relationshipStatus
      ? { icon: HeartHandshake, label: "Mối quan hệ", value: profile.relationshipStatus }
      : null,
    profile.sexualOrientation
      ? { icon: Sparkles, label: "Xu hướng", value: profile.sexualOrientation }
      : null,
  ].filter(Boolean) as Array<{ icon: typeof MapPin; label: string; value: string }>;

  return (
    <div className="mx-auto max-w-4xl px-4 pb-16 pt-20 sm:px-8 md:pl-20 md:pt-8">
      <section className="overflow-hidden rounded-3xl border border-border bg-surface shadow-2xl">
        {/* Anh bia VIP / Mod / GIF dong */}
        <div className="relative h-48 w-full overflow-hidden bg-gradient-to-br from-[#1b1610] via-[#0e1017] to-[#17120c] sm:h-60">
          {profile.bannerUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.bannerUrl}
              alt={profile.displayName}
              loading="eager"
              fetchPriority="high"
              style={buildBgCropStyle(profile.bgCrop)}
              className="size-full object-cover"
            />
          ) : (
            <div className="size-full bg-[radial-gradient(circle_at_top_right,rgba(201,164,92,0.28),transparent_58%),radial-gradient(circle_at_bottom_left,rgba(180,83,9,0.16),transparent_55%)]" />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-surface via-surface/20 to-black/25"
          />
          {isSelf && profile.hideBackgroundPublic && (
            <span className="absolute right-4 top-4 rounded-full border border-white/15 bg-black/70 px-3 py-1 text-[10px] font-semibold text-amber-300 backdrop-blur-sm">
              Đang ẩn ảnh nền với người khác
            </span>
          )}
        </div>

        <div className="px-6 pb-6">
          <div className="-mt-12 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <div className="relative z-10 rounded-full bg-surface p-1.5 shadow-xl">
                <AvatarWithFrame
                  src={profile.avatarUrl}
                  alt={profile.displayName}
                  fallbackText={profile.displayName}
                  badge={avatarBadge}
                  crop={profile.avatarCrop}
                  size={96}
                />
              </div>

              <div className="relative z-10 space-y-1.5 pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className={`text-xl sm:text-2xl ${tierCls || "font-extrabold text-fg"}`}>
                    {profile.displayName}
                  </h1>
                  {avatarBadge && <RoleBadgePill badge={avatarBadge} size="sm" />}
                  {rankBadge && (
                    <span className="rounded-full border border-border bg-chip px-2 py-0.5 text-[10px] font-bold text-fg">
                      {rankBadge}
                    </span>
                  )}
                  {profile.gifAllowed && (
                    <span className="rounded-full border border-sky-400/40 bg-sky-500/15 px-2 py-0.5 text-[10px] font-bold text-sky-300">
                      GIF
                    </span>
                  )}
                  {profile.adultVerified && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                      <ShieldCheck className="size-3" />
                      18+
                    </span>
                  )}
                  {profile.online && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
                      <span className="size-1.5 rounded-full bg-emerald-400" />
                      Đang trực tuyến
                    </span>
                  )}
                </div>

                <p className="text-xs text-muted">
                  @{profile.handle || profile.userId}
                  {typeof profile.subscriberCount === "number" && (
                    <> · {(profile.subscriberCount ?? 0).toLocaleString("vi-VN")} người theo dõi kênh</>
                  )}
                  {typeof profile.friendCount === "number" && (
                    <> · {(profile.friendCount ?? 0).toLocaleString("vi-VN")} bạn bè</>
                  )}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isSelf ? (
                <Link
                  href="/ho-so"
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg transition hover:brightness-110"
                >
                  <span>Chỉnh sửa hồ sơ</span>
                </Link>
              ) : isGuestViewer ? (
                <Link
                  href="/login"
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg transition hover:brightness-110"
                >
                  <UserPlus className="size-4" />
                  <span>Đăng nhập để kết bạn</span>
                </Link>
              ) : profile.blockedByMe ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAction(() => unblockUser(profile.userId))}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-bold text-fg"
                >
                  <UserCheck className="size-4" />
                  <span>Bỏ chặn</span>
                </button>
              ) : (
                <>
                  {isFriends ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction(() => removeFriend(profile.userId))}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg hover:bg-chip-hover"
                    >
                      <UserMinus className="size-4" />
                      <span>Hủy kết bạn</span>
                    </button>
                  ) : isOutgoing ? (
                    <span className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-muted">
                      <Check className="size-4" />
                      <span>Đã gửi lời mời</span>
                    </span>
                  ) : isIncoming ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAction(() => sendFriendRequest(profile.userId))}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <UserCheck className="size-4" />
                      <span>Chấp nhận kết bạn</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy || profile.socialLocked}
                      onClick={() => void handleAction(() => sendFriendRequest(profile.userId))}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg hover:brightness-110 disabled:opacity-50"
                    >
                      <UserPlus className="size-4" />
                      <span>Kết bạn</span>
                    </button>
                  )}

                  {profile.canDm !== false && (
                    <Link
                      href={`/ban-be?dm=${encodeURIComponent(profile.userId)}`}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg hover:bg-chip-hover"
                    >
                      <MessageSquare className="size-4" />
                      <span>Nhắn tin</span>
                    </Link>
                  )}

                  {profile.canInviteRoom !== false && (
                    <Link
                      href={`/xem-chung?invite=${encodeURIComponent(profile.userId)}`}
                      className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg hover:bg-chip-hover"
                    >
                      <Video className="size-4" />
                      <span>Mời xem chung</span>
                    </Link>
                  )}

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleAction(() => blockUser(profile.userId))}
                    className="inline-flex h-10 items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-4 text-xs font-semibold text-rose-400 hover:bg-rose-500/20"
                  >
                    <Ban className="size-4" />
                    <span>Chặn</span>
                  </button>
                </>
              )}

              {profile.handle && (
                <Link
                  href={`/phim18/kenh/${encodeURIComponent(profile.handle)}`}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg hover:bg-chip-hover"
                >
                  <Film className="size-4" />
                  <span>Kênh 18+</span>
                </Link>
              )}
            </div>
          </div>

          {profile.socialLocked && (
            <div className="mt-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-300">
              Tài khoản mạng xã hội này hiện đang bị quản trị viên tạm khóa tương tác.
            </div>
          )}

          {profile.bio && (
            <p className="mt-5 whitespace-pre-line rounded-2xl border border-border/70 bg-canvas/60 px-4 py-3 text-sm leading-relaxed text-fg/90">
              {profile.bio}
            </p>
          )}

          {infoPills.length > 0 && (
            <div className="mt-4 grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {infoPills.map((item) => {
                const Icon = item.icon;
                return (
                  <div
                    key={item.label}
                    className="flex items-center gap-2.5 rounded-2xl border border-border/70 bg-canvas/55 px-3.5 py-2.5 text-xs"
                  >
                    <Icon className="size-4 shrink-0 text-brand" />
                    <div className="min-w-0">
                      <p className="text-[10px] text-muted">{item.label}</p>
                      <p className="truncate font-semibold text-fg">{item.value}</p>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
