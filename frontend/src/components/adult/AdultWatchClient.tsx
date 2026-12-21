"use client";

import type Hls from "hls.js";
import {
  BadgeCheck,
  Bookmark,
  Flag,
  Lock,
  Send,
  ThumbsDown,
  ThumbsUp,
  UserCheck,
  UserPlus,
  Video,
} from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type FormEvent } from "react";

import { AdultVideoCard, formatDurationClock } from "@/components/adult/AdultVideoCard";
import { PlacementSlot } from "@/components/ads/PlacementSlot";
import { AvatarWithFrame, resolveAvatarBadge } from "@/components/ui/AvatarWithFrame";
import { UserActionPopover } from "@/components/ui/UserActionPopover";
import {
  AdultApiError,
  getAdultPlaybackStream,
  listAdultComments,
  postAdultComment,
  rewriteAdultProxyUrl,
  sendAdultHeartbeat,
  submitAdultReport,
  toggleAdultChannelSubscribe,
  toggleAdultReaction,
} from "@/lib/adult-api";
import type { AdultComment, AdultPlaybackData } from "@/lib/adult-types";
import { resolveNameTierClass, resolveRankBadgeLabel } from "@/lib/name-tier";
import type { AdultPublicSeoDetail } from "@/lib/seo";

const REPORT_REASONS = [
  { code: "csam_minor", label: "Nghi vấn người chưa đủ 18 tuổi" },
  { code: "non_consensual", label: "Quay lén / Phát tán không đồng thuận" },
  { code: "dmca_copyright", label: "Vi phạm bản quyền (DMCA)" },
  { code: "broken_stream", label: "Lỗi phát video / Âm thanh" },
  { code: "other", label: "Vi phạm quy định khác" },
] as const;

function AdultWatchPageSkeleton() {
  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="aspect-video w-full animate-pulse rounded-2xl bg-zinc-900" />
      <div className="h-28 animate-pulse rounded-2xl bg-zinc-900" />
    </div>
  );
}

export function AdultWatchClient({ seoFallback }: { seoFallback?: AdultPublicSeoDetail | null }) {
  return (
    <Suspense fallback={<AdultWatchPageSkeleton />}>
      <AdultWatchContent seoFallback={seoFallback} />
    </Suspense>
  );
}

function AdultWatchContent({ seoFallback }: { seoFallback?: AdultPublicSeoDetail | null }) {
  const params = useParams<{ slug: string }>();
  const router = useRouter();
  const searchParams = useSearchParams();
  const slug = decodeURIComponent(params?.slug ?? "");
  const epParam = searchParams.get("ep")?.trim() || "";

  const [playback, setPlayback] = useState<AdultPlaybackData | null>(null);
  const [comments, setComments] = useState<AdultComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [episodeSwitching, setEpisodeSwitching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  const [liked, setLiked] = useState(false);
  const [disliked, setDisliked] = useState(false);
  const [favorited, setFavorited] = useState(false);
  const [likeCount, setLikeCount] = useState(0);
  const [dislikeCount, setDislikeCount] = useState(0);
  const [subscribed, setSubscribed] = useState(false);
  const [subBusy, setSubBusy] = useState(false);

  const [commentText, setCommentText] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);

  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState<string>(REPORT_REASONS[0].code);
  const [reportDetail, setReportDetail] = useState("");
  const [reportBusy, setReportBusy] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const lastHeartbeatAtRef = useRef(0);
  const initialSeekDoneRef = useRef(false);

  useEffect(() => {
    if (!slug) return;
    let cancelled = false;
    initialSeekDoneRef.current = false;

    async function init() {
      try {
        const [pb, cmts] = await Promise.all([
          getAdultPlaybackStream(slug, epParam || undefined),
          listAdultComments(slug).catch(() => []),
        ]);
        if (cancelled) return;
        setPlayback(pb);
        setLiked(Boolean(pb.liked ?? pb.video.isLiked));
        setDisliked(Boolean(pb.disliked ?? pb.video.isDisliked));
        setFavorited(Boolean(pb.favorited ?? pb.video.isFavorited));
        setLikeCount(pb.video.likeCount ?? 0);
        setDislikeCount(pb.video.dislikeCount ?? 0);
        setComments(cmts);
        setError(null);
        setErrorCode(null);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof AdultApiError ? err.message : "Không tải được luồng phát video 18+.",
          );
          setErrorCode(err instanceof AdultApiError ? err.code : null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
          setEpisodeSwitching(false);
        }
      }
    }

    void init();
    return () => {
      cancelled = true;
    };
  }, [epParam, slug]);

  const refreshSignedUrl = useCallback(async () => {
    if (!slug) return;
    try {
      const pb = await getAdultPlaybackStream(slug, epParam || undefined);
      setPlayback(pb);
    } catch {
      // Bo qua loi gia han stream neu tab dang an.
    }
  }, [epParam, slug]);

  // Tu dong gia han URL stream ky 5 phut truoc khi het han (moi 4 phut).
  useEffect(() => {
    if (!playback?.streamUrl) return;
    const timer = setInterval(() => {
      void refreshSignedUrl();
    }, 240_000);
    return () => clearInterval(timer);
  }, [playback?.streamUrl, refreshSignedUrl]);

  useEffect(() => {
    const video = videoElRef.current;
    const url = playback?.streamUrl || playback?.video?.hlsMasterUrl || "";
    if (!video || !url) return;

    let cancelled = false;
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    const resumeSec = playback?.progressSec ?? playback?.video?.progressSec ?? 0;

    const attachNative = () => {
      video.src = url;
      if (!initialSeekDoneRef.current && resumeSec > 3) {
        initialSeekDoneRef.current = true;
        video.currentTime = resumeSec;
      }
    };

    if (url.includes(".m3u8")) {
      if (video.canPlayType("application/vnd.apple.mpegurl") !== "") {
        attachNative();
      } else {
        void import("hls.js")
          .then(({ default: Hls }) => {
            if (cancelled) return;
            if (!Hls.isSupported()) {
              attachNative();
              return;
            }
            const hls = new Hls({
              enableWorker: true,
              maxBufferLength: 30,
            });
            hlsRef.current = hls;
            hls.loadSource(url);
            hls.attachMedia(video);
            hls.on(Hls.Events.MANIFEST_PARSED, () => {
              if (!initialSeekDoneRef.current && resumeSec > 3) {
                initialSeekDoneRef.current = true;
                video.currentTime = resumeSec;
              }
            });
          })
          .catch(() => {
            if (!cancelled) attachNative();
          });
      }
    } else {
      attachNative();
    }

    return () => {
      cancelled = true;
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
      video.pause();
      video.removeAttribute("src");
      video.load();
    };
  }, [playback?.progressSec, playback?.streamUrl, playback?.video?.hlsMasterUrl, playback?.video?.progressSec]);

  const flushHeartbeat = useCallback(
    (force = false) => {
      const video = videoElRef.current;
      if (!video || !slug) return;
      const now = Date.now();
      if (!force && now - lastHeartbeatAtRef.current < 15_000) return;
      lastHeartbeatAtRef.current = now;
      void sendAdultHeartbeat(slug, {
        progressSec: Math.floor(video.currentTime || 0),
        durationSec: Math.floor(video.duration || playback?.video?.durationSec || 0),
        watchDeltaSec: 15,
      }).catch(() => undefined);
    },
    [playback?.video?.durationSec, slug],
  );

  useEffect(() => {
    return () => {
      flushHeartbeat(true);
    };
  }, [flushHeartbeat]);

  const handleReaction = useCallback(
    async (action: "like" | "dislike" | "favorite") => {
      if (!slug) return;
      try {
        const res = await toggleAdultReaction(slug, action);
        if (typeof res.liked === "boolean") setLiked(res.liked);
        if (typeof res.disliked === "boolean") setDisliked(res.disliked);
        if (typeof res.favorited === "boolean") setFavorited(res.favorited);
        if (typeof res.likeCount === "number") setLikeCount(res.likeCount);
        if (typeof res.dislikeCount === "number") setDislikeCount(res.dislikeCount);
      } catch {
        // Bo qua loi reaction tam thoi.
      }
    },
    [slug],
  );

  const handlePostComment = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!slug || !commentText.trim() || commentBusy) return;
      setCommentBusy(true);
      try {
        const created = await postAdultComment(slug, commentText.trim());
        setComments((prev) => [created, ...prev]);
        setCommentText("");
      } catch {
        // Bo qua loi gui binh luan.
      } finally {
        setCommentBusy(false);
      }
    },
    [commentBusy, commentText, slug],
  );

  const reportVideoId = playback?.video?.id;
  const handleSubmitReport = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!reportVideoId || reportBusy) return;
      setReportBusy(true);
      try {
        await submitAdultReport({
          targetType: "video",
          targetId: String(reportVideoId),
          reasonCode: reportReason,
          detail: reportDetail.trim() || "Báo cáo từ trang xem video 18+",
        });
        setReportNotice("Đã gửi báo cáo tới bộ phận kiểm duyệt 18+.");
        setReportDetail("");
        setReportOpen(false);
      } catch (err) {
        setReportNotice(err instanceof AdultApiError ? err.message : "Không gửi được báo cáo.");
      } finally {
        setReportBusy(false);
      }
    },
    [reportBusy, reportDetail, reportReason, reportVideoId],
  );

  const episodes = playback?.video?.episodes ?? [];
  const activeEpisodeSlug = epParam || playback?.currentEpisodeSlug || episodes[0]?.slug || "";
  const activeEpisode = episodes.find((ep) => ep.slug === activeEpisodeSlug);

  const handleSelectEpisode = useCallback(
    (epSlug: string) => {
      if (!slug || !epSlug || epSlug === activeEpisodeSlug) return;
      setEpisodeSwitching(true);
      router.replace(
        `/phim18/xem/${encodeURIComponent(slug)}?ep=${encodeURIComponent(epSlug)}`,
        { scroll: false },
      );
    },
    [activeEpisodeSlug, router, slug],
  );

  if (loading) {
    return <AdultWatchPageSkeleton />;
  }

  if (error || !playback?.video) {
    if (errorCode === "AGE_18_REQUIRED") {
      return (
        <div className="mx-auto max-w-lg rounded-3xl border border-amber-500/40 bg-zinc-900/90 p-6 text-center shadow-2xl">
          <span className="mx-auto grid size-12 place-items-center rounded-2xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
            <Lock className="size-6" />
          </span>
          <h1 className="mt-4 text-base font-extrabold text-white">
            Video riêng tư · Yêu cầu tài khoản đủ 18 tuổi
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-zinc-300">
            {error || "Video này chỉ cho phép thành viên đã đăng nhập và cập nhật ngày sinh đủ 18 tuổi xem."}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2.5">
            <Link
              href="/phim18/tai-khoan"
              className="inline-flex h-10 items-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white"
            >
              Xác minh độ tuổi &gt;= 18 ngay
            </Link>
            <Link
              href="/phim18"
              className="inline-flex h-10 items-center rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-semibold text-zinc-300"
            >
              Về trang chủ 18+
            </Link>
          </div>
        </div>
      );
    }
    if (seoFallback) {
      return (
        <article className="mx-auto max-w-2xl space-y-4 rounded-3xl border border-zinc-800 bg-zinc-900/90 p-6">
          <span className="inline-flex rounded-full border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[11px] font-bold text-rose-300">
            18+ · {seoFallback.type === "HENTAI" ? "Hentai" : seoFallback.type === "REELS" ? "Reels" : "VuaPhimX"}
          </span>
          <h1 className="text-xl font-extrabold text-white">{seoFallback.title}</h1>
          {seoFallback.description && (
            <p className="text-sm leading-relaxed text-zinc-300">{seoFallback.description}</p>
          )}
          {seoFallback.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {seoFallback.tags.map((tag) => (
                <span key={tag} className="rounded-lg border border-zinc-700 bg-zinc-950 px-2.5 py-0.5 text-[11px] text-zinc-300">
                  #{tag}
                </span>
              ))}
            </div>
          )}
          <div className="pt-2">
            <Link
              href={`/login?next=${encodeURIComponent(`/phim18/xem/${seoFallback.slug}`)}`}
              className="inline-flex h-10 items-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white"
            >
              Đăng nhập &amp; xác nhận đủ 18 tuổi để xem phim
            </Link>
          </div>
        </article>
      );
    }
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-rose-500/40 bg-rose-500/10 p-6 text-center">
        <h1 className="text-base font-bold text-white">Không phát được video</h1>
        <p className="mt-2 text-xs text-rose-200">{error || "Video không tồn tại hoặc đã bị ẩn."}</p>
        <Link
          href="/phim18"
          className="mt-4 inline-flex h-9 items-center rounded-xl bg-rose-600 px-4 text-xs font-bold text-white"
        >
          Về trang chủ 18+
        </Link>
      </div>
    );
  }

  const video = playback.video;
  const videoBadgeMeta = video as typeof video & {
    uploaderVipActive?: boolean;
    uploaderCommunityRole?: string | null;
    vipActive?: boolean;
    communityRole?: string | null;
  };
  const uploaderVipActive = videoBadgeMeta.uploaderVipActive ?? videoBadgeMeta.vipActive;
  const uploaderCommunityRole =
    videoBadgeMeta.uploaderCommunityRole ?? videoBadgeMeta.communityRole;
  const uploaderFrameBadge = resolveAvatarBadge({
    vipActive: uploaderVipActive,
    communityRole: uploaderCommunityRole,
  });
  const tierClass = resolveNameTierClass(video.uploaderNameTier);
  const tierBadge = resolveRankBadgeLabel(video.uploaderNameTier);
  const uploaderChannelKey = video.uploaderHandle?.trim() || video.uploaderUserId?.trim() || "";
  const uploaderHandle = video.uploaderHandle?.trim() || "";
  const uploaderDisplayName =
    video.uploaderName?.trim() || (uploaderHandle ? `@${uploaderHandle}` : "RapPhim 18+");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="overflow-hidden rounded-2xl border border-zinc-800 bg-black shadow-2xl">
        <video
          ref={videoElRef}
          controls
          playsInline
          poster={video.posterUrl || video.thumbUrl || undefined}
          onTimeUpdate={() => flushHeartbeat(false)}
          onPause={() => flushHeartbeat(true)}
          className="aspect-video w-full bg-black"
        />
      </div>

      {episodes.length > 1 && (
        <section
          aria-label="Danh sách tập"
          className="rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-300">
              Danh sách tập ({episodes.length})
            </h2>
            {activeEpisode?.name && (
              <span className="text-xs font-semibold text-sky-400">
                Đang phát: {activeEpisode.name}
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6 md:grid-cols-8 lg:grid-cols-10">
            {episodes.map((ep, idx) => {
              const isActive = ep.slug === activeEpisodeSlug;
              const label = ep.name?.trim() || `Tập ${String(idx + 1).padStart(2, "0")}`;
              return (
                <button
                  key={ep.slug}
                  type="button"
                  disabled={episodeSwitching && !isActive}
                  aria-pressed={isActive}
                  onClick={() => handleSelectEpisode(ep.slug)}
                  className={`h-9 truncate rounded-xl border px-2.5 text-xs font-semibold transition ${
                    isActive
                      ? "border-sky-400 bg-sky-500 text-white shadow-[0_4px_14px_rgba(14,165,233,0.4)]"
                      : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:border-sky-500/60 hover:bg-zinc-800"
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </section>
      )}

      <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 flex-1 space-y-1.5">
            <h1 className="text-lg font-extrabold text-white sm:text-xl">{video.title}</h1>
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400">
              {uploaderChannelKey ? (
                <div className="inline-flex flex-wrap items-center gap-2.5">
                  <UserActionPopover
                    adultMode
                    userId={video.uploaderUserId}
                    handle={video.uploaderHandle}
                    displayName={uploaderDisplayName}
                    avatarUrl={rewriteAdultProxyUrl(video.uploaderAvatarUrl) || null}
                    vipActive={uploaderVipActive}
                    communityRole={uploaderCommunityRole}
                    triggerClassName="group inline-flex min-w-0 items-center gap-2 rounded-xl hover:opacity-90"
                  >
                    <AvatarWithFrame
                      src={rewriteAdultProxyUrl(video.uploaderAvatarUrl) || null}
                      alt={uploaderDisplayName}
                      fallbackText={uploaderDisplayName}
                      badge={uploaderFrameBadge}
                      size={36}
                    />
                    <span className="min-w-0 leading-tight">
                      <span className="flex items-center gap-1">
                        <span
                          className={`truncate group-hover:underline ${
                            tierClass || "font-semibold text-zinc-100"
                          }`}
                        >
                          {uploaderDisplayName}
                        </span>
                        {video.trustedUploader === true && (
                          <BadgeCheck
                            className="size-3.5 shrink-0 text-sky-400"
                            aria-label="Đã xác thực"
                          />
                        )}
                        {tierBadge && (
                          <span className="shrink-0 text-[10px] font-bold opacity-85">
                            · {tierBadge}
                          </span>
                        )}
                      </span>
                      {uploaderHandle && (
                        <span className="block truncate text-[11px] text-zinc-400">
                          @{uploaderHandle}
                        </span>
                      )}
                    </span>
                  </UserActionPopover>
                  <button
                    type="button"
                    disabled={subBusy}
                    onClick={() => {
                      if (!uploaderChannelKey || subBusy) return;
                      setSubBusy(true);
                      void toggleAdultChannelSubscribe(uploaderChannelKey, !subscribed)
                        .then((res) => setSubscribed(res.subscribed))
                        .catch(() => undefined)
                        .finally(() => setSubBusy(false));
                    }}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                      subscribed
                        ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                        : "border-sky-400/50 bg-sky-500/15 text-sky-300 hover:bg-sky-500/25"
                    }`}
                  >
                    {subscribed ? <UserCheck className="size-3" /> : <UserPlus className="size-3" />}
                    <span>{subscribed ? "Đã đăng ký" : "Đăng ký kênh"}</span>
                  </button>
                </div>
              ) : (
                <div className="inline-flex min-w-0 items-center gap-2">
                  <AvatarWithFrame
                    src={rewriteAdultProxyUrl(video.uploaderAvatarUrl) || null}
                    alt={uploaderDisplayName}
                    fallbackText={uploaderDisplayName}
                    size={36}
                  />
                  <span className="flex min-w-0 items-center gap-1">
                    <span className={`truncate ${tierClass || "font-semibold text-zinc-200"}`}>
                      {uploaderDisplayName}
                    </span>
                    {video.trustedUploader === true && (
                      <BadgeCheck
                        className="size-3.5 shrink-0 text-sky-400"
                        aria-label="Đã xác thực"
                      />
                    )}
                    {tierBadge && (
                      <span className="shrink-0 text-[10px] font-bold opacity-85">
                        · {tierBadge}
                      </span>
                    )}
                  </span>
                </div>
              )}
              <span>{(video.viewCount ?? 0).toLocaleString("vi-VN")} lượt xem</span>
              {video.durationSec > 0 && <span>{formatDurationClock(video.durationSec)}</span>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleReaction("like")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                liked
                  ? "border-rose-500/60 bg-rose-500/20 text-rose-300"
                  : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <ThumbsUp className="size-3.5" />
              <span>{likeCount}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleReaction("dislike")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                disliked
                  ? "border-zinc-500 bg-zinc-800 text-white"
                  : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <ThumbsDown className="size-3.5" />
              <span>{dislikeCount}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleReaction("favorite")}
              className={`inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                favorited
                  ? "border-amber-500/60 bg-amber-500/15 text-amber-300"
                  : "border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800"
              }`}
            >
              <Bookmark className="size-3.5" />
              <span>{favorited ? "Đã lưu" : "Lưu"}</span>
            </button>

            <Link
              href={`/phim18/xem-chung?video=${encodeURIComponent(video.slug)}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              <Video className="size-3.5 text-rose-400" />
              <span>Xem chung</span>
            </Link>

            <button
              type="button"
              onClick={() => setReportOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs font-semibold text-zinc-300 hover:border-rose-500/40 hover:text-rose-300"
            >
              <Flag className="size-3.5" />
              <span>Báo cáo</span>
            </button>
          </div>
        </div>

        {reportNotice && (
          <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3.5 py-2 text-xs text-emerald-200">
            {reportNotice}
          </div>
        )}

        {video.description && (
          <p className="whitespace-pre-line border-t border-zinc-800 pt-3 text-xs leading-relaxed text-zinc-300">
            {video.description}
          </p>
        )}
      </section>

      <PlacementSlot placement="watch_below_player" />

      <div className="grid gap-6 lg:grid-cols-[1.5fr_1fr]">
        {/* Binh luan */}
        <section className="space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900/75 p-5">
          <h2 className="text-sm font-bold text-white">Bình luận ({comments.length})</h2>
          <form onSubmit={handlePostComment} className="flex gap-2">
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              placeholder="Chia sẻ cảm nhận của bạn..."
              className="h-10 min-w-0 flex-1 rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs text-white outline-none focus:border-rose-500"
            />
            <button
              type="submit"
              disabled={commentBusy || !commentText.trim()}
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white disabled:opacity-50"
            >
              <Send className="size-3.5" />
              <span>Gửi</span>
            </button>
          </form>

          {comments.length === 0 ? (
            <p className="text-xs text-zinc-500">Chưa có bình luận nào.</p>
          ) : (
            <div className="space-y-2.5">
              {comments.map((cmt) => {
                const cmtAvatarUrl = rewriteAdultProxyUrl(cmt.avatarUrl) || null;
                const cmtBadgeMeta = cmt as typeof cmt & {
                  vipActive?: boolean;
                  communityRole?: string | null;
                };
                return (
                  <div
                    key={String(cmt.id)}
                    className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <UserActionPopover
                        adultMode
                        userId={cmt.userId}
                        handle={cmt.userHandle}
                        displayName={cmt.userName}
                        avatarUrl={cmtAvatarUrl}
                        vipActive={cmtBadgeMeta.vipActive}
                        communityRole={cmtBadgeMeta.communityRole}
                        triggerClassName="inline-flex min-w-0 items-center gap-2 rounded-full hover:opacity-90"
                      >
                        <AvatarWithFrame
                          src={cmtAvatarUrl}
                          alt={cmt.userName}
                          fallbackText={cmt.userName}
                          badge={resolveAvatarBadge({
                            vipActive: cmtBadgeMeta.vipActive,
                            communityRole: cmtBadgeMeta.communityRole,
                          })}
                          size={26}
                        />
                        <span
                          className={`truncate text-xs ${
                            resolveNameTierClass(cmt.nameTier) || "font-semibold text-zinc-200"
                          }`}
                        >
                          {cmt.userName}
                        </span>
                      </UserActionPopover>
                      <span className="shrink-0 text-[10px] text-zinc-500">
                        {new Date(cmt.createdAt).toLocaleDateString("vi-VN")}
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">{cmt.content}</p>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Video lien quan */}
        <section className="space-y-3">
          <h2 className="text-sm font-bold text-white">Đề xuất liên quan</h2>
          {(playback.related ?? []).length === 0 ? (
            <p className="text-xs text-zinc-500">Chưa có video đề xuất.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              {(playback.related ?? []).map((item) => (
                <AdultVideoCard key={String(item.id)} video={item} />
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Modal bao cao vi pham */}
      {reportOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleSubmitReport}
            className="w-full max-w-md space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Báo cáo vi phạm 18+</h3>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="text-xs text-zinc-400 hover:text-white"
              >
                Đóng
              </button>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-zinc-300">Lý do</label>
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="h-10 w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 text-xs text-white outline-none focus:border-rose-500"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-zinc-300">
                Mô tả chi tiết
              </label>
              <textarea
                rows={3}
                value={reportDetail}
                onChange={(e) => setReportDetail(e.target.value)}
                placeholder="Cung cấp thêm thông tin để kiểm duyệt viên xử lý nhanh..."
                className="w-full rounded-xl border border-zinc-700 bg-zinc-950 p-3 text-xs text-white outline-none focus:border-rose-500"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="h-9 rounded-xl border border-zinc-700 bg-zinc-950 px-4 text-xs font-semibold text-zinc-300"
              >
                Huỷ
              </button>
              <button
                type="submit"
                disabled={reportBusy}
                className="h-9 rounded-xl bg-rose-600 px-4 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
              >
                {reportBusy ? "Đang gửi..." : "Gửi báo cáo"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}