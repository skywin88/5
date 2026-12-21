"use client";

import {
  Bell,
  BellRing,
  Eye,
  Heart,
  MapPin,
  MessageSquare,
  ShieldCheck,
  UserPlus,
  Users,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useState, type CSSProperties } from "react";

import { AdultVideoCard } from "@/components/adult/AdultVideoCard";
import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import {
  AvatarWithFrame,
  RoleBadgePill,
  resolveAvatarBadge,
} from "@/components/ui/AvatarWithFrame";
import { AdultApiError, getAdultChannel, rewriteAdultProxyUrl } from "@/lib/adult-api";
import type { AdultChannelProfile, AdultVideoItem } from "@/lib/adult-types";
import { resolveNameTierClass, resolveRankBadgeLabel } from "@/lib/name-tier";

type ExtendedChannelProfile = AdultChannelProfile & {
  vipActive?: boolean;
  communityRole?: string | null;
  gifAllowed?: boolean;
  avatarCrop?: ImageCropBox | null;
  bgCrop?: ImageCropBox | null;
  country?: string | null;
  city?: string | null;
  gender?: string | null;
  subscriberCount?: number;
  isSubscribed?: boolean;
};

function buildBgCropStyle(crop: ImageCropBox | null | undefined): CSSProperties | undefined {
  if (!crop) return undefined;
  if (crop.x === 50 && crop.y === 50 && crop.scale === 1) return undefined;
  return {
    objectPosition: `${crop.x}% ${crop.y}%`,
    transform: `scale(${crop.scale})`,
    transformOrigin: `${crop.x}% ${crop.y}%`,
  };
}

function normalizeChannelVideo(raw: AdultVideoItem): AdultVideoItem {
  const poster = rewriteAdultProxyUrl(raw.posterUrl);
  const thumb = rewriteAdultProxyUrl(raw.thumbUrl) || poster;
  const hlsMaster = rewriteAdultProxyUrl(raw.hlsMasterUrl);
  const preview =
    rewriteAdultProxyUrl(raw.previewUrl) ||
    (raw.visibility !== "PRIVATE_AGE_18" && (!raw.status || raw.status === "PUBLISHED")
      ? hlsMaster
      : "");
  return {
    ...raw,
    posterUrl: poster,
    thumbUrl: thumb,
    previewUrl: preview,
    hlsMasterUrl: hlsMaster,
  };
}

export default function AdultChannelPage() {
  const params = useParams<{ handle: string }>();
  const handle = decodeURIComponent(params?.handle ?? "");

  const [channel, setChannel] = useState<ExtendedChannelProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subBusy, setSubBusy] = useState(false);
  const [subNotice, setSubNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!handle) return;
    let cancelled = false;
    async function init() {
      try {
        const res = (await getAdultChannel(handle)) as ExtendedChannelProfile;
        if (!cancelled) {
          setChannel({
            ...res,
            videos: Array.isArray(res.videos) ? res.videos.map(normalizeChannelVideo) : [],
          });
          setError(null);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof AdultApiError ? err.message : "Không tìm thấy kênh này.");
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

  const handleToggleSubscribe = useCallback(async () => {
    if (!channel || subBusy) return;
    setSubBusy(true);
    setSubNotice(null);
    const channelHandle = channel.handle || channel.userId || handle;
    try {
      const res = await fetch(
        `/api/adult/channels/${encodeURIComponent(channelHandle)}/subscribe`,
        {
          method: "POST",
          cache: "no-store",
          credentials: "include",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({}),
        },
      );
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: { subscribed?: boolean; subscriberCount?: number };
      } | null;

      if (!res.ok || json?.success === false) {
        setSubNotice(json?.message?.trim() || "Không thể thay đổi trạng thái đăng ký kênh.");
        return;
      }

      setChannel((prev) =>
        prev
          ? {
              ...prev,
              isSubscribed: Boolean(json?.data?.subscribed ?? !prev.isSubscribed),
              subscriberCount:
                typeof json?.data?.subscriberCount === "number"
                  ? json.data.subscriberCount
                  : prev.subscriberCount,
            }
          : prev,
      );
    } catch {
      setSubNotice("Không kết nối được tới máy chủ khi đăng ký kênh.");
    } finally {
      setSubBusy(false);
    }
  }, [channel, handle, subBusy]);

  if (loading) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <div className="overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900/85 shadow-2xl">
          <div className="relative h-44 w-full bg-gradient-to-br from-[#1b1610] via-[#0e1017] to-[#17120c] sm:h-52">
            <div className="size-full bg-[radial-gradient(circle_at_top_right,rgba(201,164,92,0.28),transparent_58%),radial-gradient(circle_at_bottom_left,rgba(180,83,9,0.16),transparent_55%)]" />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-gradient-to-t from-zinc-900 via-zinc-900/30 to-black/20"
            />
          </div>
          <div className="px-6 pb-6">
            <div className="-mt-10 flex items-end gap-4">
              <div className="size-[100px] animate-pulse rounded-full border-4 border-zinc-900 bg-zinc-800" />
              <div className="space-y-2 pb-2">
                <div className="h-5 w-36 animate-pulse rounded-lg bg-zinc-800" />
                <div className="h-3.5 w-24 animate-pulse rounded bg-zinc-800/70" />
              </div>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, idx) => (
            <div key={idx} className="aspect-video animate-pulse rounded-2xl bg-zinc-900" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !channel) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-rose-500/40 bg-rose-500/10 p-6 text-center">
        <h1 className="text-base font-bold text-white">Không tải được kênh Uploader</h1>
        <p className="mt-2 text-xs text-rose-200">{error || "Kênh không tồn tại hoặc đã bị khóa."}</p>
      </div>
    );
  }

  const tierCls = resolveNameTierClass(channel.nameTier);
  const rankBadge = resolveRankBadgeLabel(channel.nameTier);
  const avatarBadge = resolveAvatarBadge({
    vipActive: channel.vipActive,
    communityRole: channel.communityRole,
  });
  const locationText = [channel.city, channel.country].filter(Boolean).join(", ");
  const profileHandle = channel.handle || channel.userId || handle;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <section className="overflow-hidden rounded-3xl border border-zinc-800 bg-zinc-900/85 shadow-2xl">
        <div className="relative h-44 w-full overflow-hidden bg-gradient-to-br from-[#1b1610] via-[#0e1017] to-[#17120c] sm:h-52">
          {channel.bannerUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={channel.bannerUrl}
              alt={channel.displayName}
              loading="eager"
              fetchPriority="high"
              style={buildBgCropStyle(channel.bgCrop)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="size-full bg-[radial-gradient(circle_at_top_right,rgba(201,164,92,0.28),transparent_58%),radial-gradient(circle_at_bottom_left,rgba(180,83,9,0.16),transparent_55%)]" />
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-gradient-to-t from-zinc-900 via-zinc-900/20 to-black/25"
          />
        </div>

        <div className="px-6 pb-6">
          <div className="-mt-10 flex flex-wrap items-end justify-between gap-4">
            <div className="flex flex-wrap items-end gap-4">
              <div className="relative z-10 rounded-full bg-zinc-900 p-1.5 shadow-xl">
                <AvatarWithFrame
                  src={channel.avatarUrl}
                  alt={channel.displayName}
                  fallbackText={channel.displayName}
                  badge={avatarBadge}
                  crop={channel.avatarCrop}
                  size={88}
                />
              </div>

              <div className="relative z-10 space-y-1 pb-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className={`text-xl ${tierCls || "font-extrabold text-white"}`}>
                    {channel.displayName}
                  </h1>
                  {avatarBadge && <RoleBadgePill badge={avatarBadge} size="sm" />}
                  {rankBadge && (
                    <span className="rounded-full border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[10px] font-bold text-zinc-200">
                      {rankBadge}
                    </span>
                  )}
                  {channel.trustedUploader && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                      <ShieldCheck className="size-3" />
                      Trusted
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
                  <span>@{profileHandle}</span>
                  {locationText && (
                    <span className="inline-flex items-center gap-1 text-zinc-300">
                      <MapPin className="size-3 text-rose-400" />
                      {locationText}
                    </span>
                  )}
                  {channel.gender && (
                    <span className="inline-flex items-center gap-1 text-zinc-300">
                      <Users className="size-3 text-zinc-400" />
                      {channel.gender}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="flex flex-wrap items-center gap-3.5 rounded-2xl border border-zinc-800 bg-zinc-950/80 px-4 py-2 text-xs text-zinc-300">
                <span className="inline-flex items-center gap-1">
                  <Video className="size-3.5 text-zinc-400" />
                  {channel.videoCount} video
                </span>
                <span className="inline-flex items-center gap-1">
                  <Eye className="size-3.5 text-zinc-400" />
                  {(channel.totalViews ?? 0).toLocaleString("vi-VN")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Heart className="size-3.5 text-rose-400" />
                  {(channel.totalLikes ?? 0).toLocaleString("vi-VN")}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Users className="size-3.5 text-sky-400" />
                  {(channel.subscriberCount ?? 0).toLocaleString("vi-VN")} đăng ký
                </span>
              </div>

              <button
                type="button"
                disabled={subBusy}
                onClick={() => void handleToggleSubscribe()}
                className={`inline-flex h-10 items-center gap-1.5 rounded-xl px-4 text-xs font-bold transition disabled:opacity-55 ${
                  channel.isSubscribed
                    ? "border border-zinc-700 bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
                    : "bg-rose-600 text-white hover:bg-rose-500"
                }`}
              >
                {channel.isSubscribed ? (
                  <>
                    <BellRing className="size-3.5 text-amber-300" />
                    <span>Đã đăng ký</span>
                  </>
                ) : (
                  <>
                    <Bell className="size-3.5" />
                    <span>Đăng ký kênh</span>
                  </>
                )}
              </button>

              <Link
                href={`/u/${encodeURIComponent(profileHandle)}`}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
              >
                <UserPlus className="size-3.5" />
                <span>Hồ sơ &amp; Kết bạn</span>
              </Link>

              <Link
                href={`/phim18/ban-be?dm=${encodeURIComponent(channel.userId)}`}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-semibold text-zinc-200 transition hover:bg-zinc-800"
              >
                <MessageSquare className="size-3.5" />
                <span>Nhắn tin</span>
              </Link>
            </div>
          </div>

          {channel.bio && (
            <p className="mt-4 max-w-3xl whitespace-pre-line text-xs leading-relaxed text-zinc-300">
              {channel.bio}
            </p>
          )}

          {subNotice && (
            <p role="alert" className="mt-3 text-xs font-medium text-amber-300">
              {subNotice}
            </p>
          )}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wider text-zinc-400">
          Video đã xuất bản ({channel.videos.length})
        </h2>
        {channel.videos.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-zinc-800 bg-zinc-900/50 p-10 text-center text-xs text-zinc-400">
            Kênh này chưa có video công khai nào.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
            {channel.videos.map((v) => (
              <AdultVideoCard
                key={String(v.id)}
                video={v}
                aspect={v.type === "REELS" ? "portrait" : "landscape"}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
