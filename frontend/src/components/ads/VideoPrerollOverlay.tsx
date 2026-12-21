"use client";

import {
  Clock,
  ExternalLink,
  Lock,
  Sparkles,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { SandSkipButton } from "@/components/ads/SandSkipButton";
import type { AdItem } from "@/lib/ad-runtime";
import { isSafeHttpUrl } from "@/lib/url-safety";
import { fireVastUrls, resolveVastCreative, type VastCreative } from "@/lib/vast-parser";

const HLS_REGEX = /\.m3u8(?:$|\?)/i;

/**
 * Lop phu quang cao Video (Pre-roll / Mid-roll / Post-roll): ho tro chuoi du phong,
 * VAST/VMAP proxy, HLS .m3u8, dem nguoc theo timeupdate, khoa khi allowClose=false va HUD kinh mo.
 */
export function VideoPrerollOverlay({
  ad,
  ads,
  isMobile = false,
  label = "Quảng cáo",
  onTrack,
  onDone,
}: {
  ad?: AdItem;
  ads?: AdItem[];
  isMobile?: boolean;
  label?: string;
  onTrack: (event: "impression" | "click", adItem?: AdItem) => void;
  onDone: () => void;
}) {
  const candidates = useMemo(() => {
    if (ads && ads.length > 0) return ads;
    return ad ? [ad] : [];
  }, [ads, ad]);

  const [candidateIdx, setCandidateIdx] = useState(0);
  const activeAd = candidates[candidateIdx] ?? null;

  const [vastResult, setVastResult] = useState<{
    key: string;
    creative: VastCreative | null;
  } | null>(null);
  const [muted, setMuted] = useState(true);
  const [videoTimeSec, setVideoTimeSec] = useState(0);
  const [videoDurSec, setVideoDurSec] = useState(0);
  const [fallbackElapsed, setFallbackElapsed] = useState(0);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const sentImpressionsRef = useRef<Set<string>>(new Set());
  const firedQuartilesRef = useRef<Set<string>>(new Set());
  const doneRef = useRef(false);

  const finishAll = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [onDone]);

  const advanceCandidateOrDone = useCallback(() => {
    setVideoTimeSec(0);
    setVideoDurSec(0);
    setFallbackElapsed(0);
    setCandidateIdx((idx) => (idx < candidates.length ? idx + 1 : idx));
  }, [candidates.length]);

  const candidateKey = activeAd ? `${activeAd.id}::${activeAd.vastUrl ?? ""}::${candidateIdx}` : "none";

  // Tai va giai ma VAST XML neu chien dich dung vast_xml.
  useEffect(() => {
    if (!activeAd) {
      finishAll();
      return;
    }
    if (activeAd.mediaType !== "vast_xml") return;

    let cancelled = false;
    void resolveVastCreative(activeAd.vastUrl).then((resolved) => {
      if (cancelled) return;
      if (!resolved) {
        advanceCandidateOrDone();
        return;
      }
      setVastResult({ key: candidateKey, creative: resolved });
      fireVastUrls(resolved.impressionUrls);
    });

    return () => {
      cancelled = true;
    };
  }, [activeAd, candidateKey, advanceCandidateOrDone, finishAll]);

  const vast = vastResult?.key === candidateKey ? vastResult.creative : null;
  const rawAdMedia = activeAd
    ? (isMobile && activeAd.mobileMediaUrl ? activeAd.mobileMediaUrl : activeAd.mediaUrl) || ""
    : "";
  const resolvedMediaUrl =
    vast?.mediaUrl ?? (activeAd?.mediaType === "vast_xml" ? "" : isSafeHttpUrl(rawAdMedia) ?? "");
  const isVideoCreative =
    Boolean(resolvedMediaUrl) &&
    (activeAd?.mediaType === "video" ||
      activeAd?.mediaType === "vast_xml" ||
      /\.(mp4|webm|m3u8)(?:$|\?)/i.test(resolvedMediaUrl));
  const clickThroughUrl = vast?.clickThroughUrl ?? isSafeHttpUrl(activeAd?.targetUrl);

  // Gan HLS.js neu video quang cao la .m3u8.
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !isVideoCreative || !resolvedMediaUrl) return;

    if (!HLS_REGEX.test(resolvedMediaUrl) || video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = resolvedMediaUrl;
      return;
    }

    let cancelled = false;
    let instance: { destroy: () => void } | null = null;

    void import("hls.js").then(({ default: Hls }) => {
      if (cancelled || !videoRef.current) return;
      if (!Hls.isSupported()) {
        videoRef.current.src = resolvedMediaUrl;
        return;
      }
      const hls = new Hls({ enableWorker: true });
      instance = hls;
      hls.loadSource(resolvedMediaUrl);
      hls.attachMedia(videoRef.current);
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data.fatal) {
          fireVastUrls(vast?.tracking?.error);
          advanceCandidateOrDone();
        }
      });
    });

    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, [isVideoCreative, resolvedMediaUrl, vast, advanceCandidateOrDone]);

  // Ban impression mot lan cho moi chien dich duoc hien thi.
  useEffect(() => {
    if (!activeAd) return;
    if (activeAd.mediaType === "vast_xml" && !vast) return;
    const hasContent =
      Boolean(resolvedMediaUrl) ||
      (activeAd.mediaType === "custom_html" && Boolean(activeAd.htmlContent?.trim()));
    if (!hasContent) return;
    if (!sentImpressionsRef.current.has(candidateKey)) {
      sentImpressionsRef.current.add(candidateKey);
      onTrack("impression", activeAd);
    }
  }, [activeAd, vast, resolvedMediaUrl, candidateKey, onTrack]);

  const effectiveDuration =
    videoDurSec > 0 ? Math.round(videoDurSec) : vast?.durationSec ?? 0;

  const baseSkipSec = activeAd
    ? vast?.skipOffsetSec ??
      (vast?.skipOffsetPercent && effectiveDuration > 0
        ? Math.round((effectiveDuration * vast.skipOffsetPercent) / 100)
        : null) ??
      (activeAd.skipDelaySeconds > 0 ? activeAd.skipDelaySeconds : 5)
    : 5;

  const isForceWatch = activeAd?.allowClose === false;
  // Anh / HTML khong co do dai nen tu ket thuc sau toi thieu 8s; video chay den het.
  const targetAutoCloseSec = activeAd && !isVideoCreative ? Math.max(baseSkipSec, 8) : 0;

  // Phat hien treo ngay trong nhip 1s: VAST > 8s hoac video > 7s chua co frame thi chuyen du phong.
  const stallRef = useRef({
    waitingVast: false,
    waitingVideo: false,
    waitingEmpty: false,
    errorUrls: undefined as string[] | undefined,
    advance: advanceCandidateOrDone,
  });
  useEffect(() => {
    stallRef.current = {
      waitingVast: activeAd?.mediaType === "vast_xml" && !vast,
      waitingVideo: isVideoCreative && videoTimeSec === 0 && videoDurSec === 0,
      // Chien dich khong co noi dung de hien (vi du iframe rong): bo qua ngay thay vi quay vong.
      waitingEmpty:
        Boolean(activeAd) &&
        activeAd?.mediaType !== "vast_xml" &&
        !resolvedMediaUrl &&
        !(activeAd?.mediaType === "custom_html" && activeAd.htmlContent?.trim()),
      errorUrls: vast?.tracking?.error,
      advance: advanceCandidateOrDone,
    };
  });

  const elapsedRef = useRef(0);
  useEffect(() => {
    if (!activeAd) return;
    elapsedRef.current = 0;
    const timer = window.setInterval(() => {
      elapsedRef.current += 1;
      const elapsed = elapsedRef.current;
      setFallbackElapsed(elapsed);
      const stall = stallRef.current;
      if (stall.waitingEmpty && elapsed >= 1) {
        stall.advance();
      } else if (stall.waitingVast && elapsed >= 8) {
        stall.advance();
      } else if (stall.waitingVideo && elapsed >= 7) {
        fireVastUrls(stall.errorUrls);
        stall.advance();
      }
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candidateKey]);

  const progressSec = isVideoCreative ? Math.floor(videoTimeSec) : fallbackElapsed;

  // Tu dong dong cho anh/HTML hoac chien dich dat autoCloseSeconds.
  useEffect(() => {
    if (!activeAd || targetAutoCloseSec <= 0) return;
    if (progressSec >= targetAutoCloseSec) {
      finishAll();
    }
  }, [activeAd, targetAutoCloseSec, progressSec, finishAll]);


  if (!activeAd) return null;

  const skipLeft = Math.max(0, baseSkipSec - progressSec);
  const canSkip = !isForceWatch && skipLeft === 0;
  const endRemaining =
    effectiveDuration > 0
      ? Math.max(0, Math.ceil(effectiveDuration - progressSec))
      : targetAutoCloseSec > 0
        ? Math.max(0, targetAutoCloseSec - progressSec)
        : skipLeft;

  const handleVideoTimeUpdate = (event: React.SyntheticEvent<HTMLVideoElement>) => {
    const vid = event.currentTarget;
    const cur = vid.currentTime || 0;
    const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 0;
    setVideoTimeSec(cur);
    if (dur > 0) setVideoDurSec(dur);

    const t = vast?.tracking;
    if (!t) return;
    if (cur > 0.2 && !firedQuartilesRef.current.has(`${candidateKey}:start`)) {
      firedQuartilesRef.current.add(`${candidateKey}:start`);
      fireVastUrls(t.start);
    }
    if (dur > 0) {
      const ratio = cur / dur;
      if (ratio >= 0.25 && !firedQuartilesRef.current.has(`${candidateKey}:q1`)) {
        firedQuartilesRef.current.add(`${candidateKey}:q1`);
        fireVastUrls(t.firstQuartile);
      }
      if (ratio >= 0.5 && !firedQuartilesRef.current.has(`${candidateKey}:q2`)) {
        firedQuartilesRef.current.add(`${candidateKey}:q2`);
        fireVastUrls(t.midpoint);
      }
      if (ratio >= 0.75 && !firedQuartilesRef.current.has(`${candidateKey}:q3`)) {
        firedQuartilesRef.current.add(`${candidateKey}:q3`);
        fireVastUrls(t.thirdQuartile);
      }
    }
  };

  const handleClickThrough = () => {
    onTrack("click", activeAd);
    fireVastUrls(vast?.clickTrackingUrls);
  };

  const handleSkip = () => {
    if (!canSkip) return;
    fireVastUrls(vast?.tracking?.skip);
    finishAll();
  };

  const openNewTab = activeAd.openInNewTab !== false;

  return (
    <div
      data-no-popunder="true"
      className="absolute inset-0 z-40 flex flex-col justify-between bg-black"
    >
      {isVideoCreative && resolvedMediaUrl ? (
        <video
          key={`${candidateKey}-${resolvedMediaUrl}`}
          ref={videoRef}
          autoPlay
          muted={muted}
          playsInline
          onTimeUpdate={handleVideoTimeUpdate}
          onEnded={() => {
            fireVastUrls(vast?.tracking?.complete);
            finishAll();
          }}
          onError={() => {
            fireVastUrls(vast?.tracking?.error);
            advanceCandidateOrDone();
          }}
          className="absolute inset-0 size-full object-contain"
        />
      ) : activeAd.mediaType === "custom_html" && activeAd.htmlContent?.trim() ? (
        <iframe
          title={activeAd.title || "Quảng cáo HTML"}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#000;color:#fff;font-family:system-ui,sans-serif}</style></head><body>${activeAd.htmlContent}</body></html>`}
          className="absolute inset-0 size-full border-0"
        />
      ) : activeAd.mediaType === "iframe" && resolvedMediaUrl ? (
        <iframe
          src={resolvedMediaUrl}
          title={activeAd.title || "Quảng cáo"}
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          className="absolute inset-0 size-full border-0"
        />
      ) : resolvedMediaUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={resolvedMediaUrl}
          alt={activeAd.title || "Quảng cáo"}
          onError={advanceCandidateOrDone}
          className="absolute inset-0 size-full object-cover"
        />
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-zinc-950 text-xs text-white/75">
          <span className="size-8 animate-spin rounded-full border-2 border-white/20 border-t-brand" />
          <span>Đang tải {label.toLowerCase()}…</span>
        </div>
      )}

      {/* HUD kinh mo phia tren: ben trai nhan quang cao, ben phai am thanh & nut bo qua */}
      <div className="pointer-events-none relative z-10 flex items-center justify-between gap-2 p-3 sm:p-4">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/65 px-3 py-1 text-[11px] font-medium text-white/90 backdrop-blur-md">
          <Sparkles className="size-3.5 text-amber-300" aria-hidden="true" />
          <span>{label}</span>
          {endRemaining > 0 && (
            <span className="text-white/65 tabular-nums">· còn {endRemaining}s</span>
          )}
        </span>

        <div className="pointer-events-auto flex items-center gap-2">
          {isVideoCreative && (
            <button
              type="button"
              onClick={() => setMuted((prev) => !prev)}
              aria-label={muted ? "Bật âm thanh quảng cáo" : "Tắt âm thanh quảng cáo"}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/70 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md transition hover:bg-black/90"
            >
              {muted ? (
                <VolumeX className="size-3.5 text-white/80" aria-hidden="true" />
              ) : (
                <Volume2 className="size-3.5 text-brand" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">{muted ? "Bật tiếng" : "Tắt tiếng"}</span>
            </button>
          )}

          {isForceWatch ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-3.5 py-1.5 text-xs font-semibold text-white/85 backdrop-blur-md tabular-nums">
              <Lock className="size-3.5 text-amber-300" aria-hidden="true" />
              Bắt buộc xem · {endRemaining}s
            </span>
          ) : canSkip ? (
            <SandSkipButton
              countdownSec={0}
              label="Bỏ qua"
              onSkip={handleSkip}
            />
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/75 px-3.5 py-1.5 text-xs font-medium text-white/85 backdrop-blur-md tabular-nums">
              <Clock className="size-3.5 text-white/70" aria-hidden="true" />
              Bỏ qua trong {skipLeft}s
            </span>
          )}
        </div>
      </div>

      {/* HUD kinh mo phia duoi: nut CTA nha tai tro */}
      {clickThroughUrl && (
        <div className="pointer-events-none relative z-10 flex items-end justify-between gap-3 p-3 sm:p-4">
          <a
            href={clickThroughUrl}
            target={openNewTab ? "_blank" : undefined}
            rel={openNewTab ? "noopener noreferrer sponsored" : undefined}
            onClick={handleClickThrough}
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full border border-white/20 bg-black/75 px-4 py-2 text-xs font-semibold text-white shadow-xl backdrop-blur-md transition hover:border-brand hover:bg-brand hover:text-brand-fg"
          >
            <span>{activeAd.ctaText?.trim() || "Tìm hiểu thêm"}</span>
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </div>
      )}
    </div>
  );
}
