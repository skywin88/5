"use client";

import { ExternalLink, Megaphone } from "lucide-react";
import { useEffect, useRef, type CSSProperties } from "react";

import { adAnimationClass, type AdItem } from "@/lib/ad-runtime";
import { isSafeHttpUrl } from "@/lib/url-safety";

const SAFE_HLS_REGEX = /\.m3u8(?:$|\?)/i;

function CreativeVideo({
  mediaUrl,
  poster,
  compact,
  onClick,
}: {
  mediaUrl: string;
  poster?: string;
  compact: boolean;
  onClick?: () => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !mediaUrl) return;

    if (!SAFE_HLS_REGEX.test(mediaUrl) || video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = mediaUrl;
      return;
    }

    let cancelled = false;
    let instance: { destroy: () => void } | null = null;

    void import("hls.js").then(({ default: Hls }) => {
      if (cancelled || !videoRef.current) return;
      if (!Hls.isSupported()) {
        videoRef.current.src = mediaUrl;
        return;
      }
      const hls = new Hls({ enableWorker: true });
      instance = hls;
      hls.loadSource(mediaUrl);
      hls.attachMedia(videoRef.current);
    });

    return () => {
      cancelled = true;
      instance?.destroy();
    };
  }, [mediaUrl]);

  return (
    <video
      ref={videoRef}
      poster={poster}
      autoPlay
      muted
      loop
      playsInline
      onClick={onClick}
      className={`h-full w-full object-cover ${compact ? "max-h-[220px]" : "max-h-[420px]"}`}
    />
  );
}

/** Hien thi noi dung quang cao theo dinh dang (anh, video/HLS, HTML, iframe, hoac the CTA). */
export function CreativeRenderer({
  ad,
  isMobile,
  compact = false,
  tall = false,
  onClick,
}: {
  ad: AdItem;
  isMobile: boolean;
  compact?: boolean;
  tall?: boolean;
  onClick?: () => void;
}) {
  const rawMedia = (isMobile && ad.mobileMediaUrl ? ad.mobileMediaUrl : ad.mediaUrl) || "";
  const safeMediaUrl = isSafeHttpUrl(rawMedia);
  const safeTargetUrl = isSafeHttpUrl(ad.targetUrl);
  const ctaText = ad.ctaText?.trim() || "";
  const badgeLabel = ad.badgeLabel?.trim() || "Tài trợ";
  const openNewTab = ad.openInNewTab !== false;
  const animClass = adAnimationClass(ad.animationPreset);
  const linkTarget = openNewTab ? "_blank" : undefined;
  const linkRel = openNewTab ? "noopener noreferrer sponsored" : undefined;
  const hasWidth = typeof ad.widthPx === "number" && Number.isFinite(ad.widthPx) && ad.widthPx > 0;
  const hasHeight = typeof ad.heightPx === "number" && Number.isFinite(ad.heightPx) && ad.heightPx > 0;
  const sizeStyle: CSSProperties | undefined =
    hasWidth || hasHeight
      ? {
          ...(hasWidth ? { width: `${ad.widthPx}px`, maxWidth: "100%" } : {}),
          ...(hasHeight
            ? {
                height: `${ad.heightPx}px`,
                maxHeight: tall ? "640px" : compact ? "220px" : "440px",
              }
            : {}),
        }
      : undefined;

  if (ad.mediaType === "iframe" && safeMediaUrl) {
    return (
      <div
        style={sizeStyle}
        onClickCapture={() => onClick?.()}
        className={`relative h-full w-full overflow-hidden rounded-xl bg-surface ${animClass}`}
      >
        <iframe
          src={safeMediaUrl}
          title={ad.title || "Quảng cáo"}
          loading="lazy"
          referrerPolicy="no-referrer"
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          className={`w-full border-0 ${hasHeight ? "h-full" : tall ? "h-[600px]" : compact ? "h-[160px]" : "h-[240px]"}`}
        />
        {safeTargetUrl && ctaText && (
          <a
            href={safeTargetUrl}
            target={linkTarget}
            rel={linkRel}
            onClick={() => onClick?.()}
            className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-brand-fg shadow-md"
          >
            <span>{ctaText}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  if (ad.mediaType === "custom_html" && ad.htmlContent?.trim()) {
    return (
      <div
        style={sizeStyle}
        onClickCapture={() => onClick?.()}
        className={`relative h-full w-full overflow-hidden rounded-xl bg-surface ${animClass}`}
      >
        <iframe
          title={ad.title || "Quảng cáo HTML"}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          srcDoc={`<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden;background:transparent;font-family:system-ui,sans-serif;color:#fff}</style></head><body>${ad.htmlContent}</body></html>`}
          className={`w-full border-0 ${hasHeight ? "h-full" : tall ? "h-[600px]" : compact ? "h-[120px]" : "h-[220px]"}`}
        />
        {safeTargetUrl && ctaText && (
          <a
            href={safeTargetUrl}
            target={linkTarget}
            rel={linkRel}
            onClick={() => onClick?.()}
            className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-brand-fg shadow-md"
          >
            <span>{ctaText}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        )}
      </div>
    );
  }

  if (ad.mediaType === "video" && safeMediaUrl) {
    const content = (
      <div style={sizeStyle} className={`relative overflow-hidden rounded-xl bg-black ${animClass}`}>
        <CreativeVideo
          mediaUrl={safeMediaUrl}
          compact={compact}
          onClick={!safeTargetUrl ? onClick : undefined}
        />
        {ctaText && (
          <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-brand px-3 py-1 text-[11px] font-bold text-brand-fg shadow">
            <span>{ctaText}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </span>
        )}
      </div>
    );

    if (!safeTargetUrl) return content;
    return (
      <a href={safeTargetUrl} target={linkTarget} rel={linkRel} onClick={onClick} className="block">
        {content}
      </a>
    );
  }

  if (safeMediaUrl) {
    const isAnimatedGif = ad.mediaType === "animated_image";
    const media = (
      <div
        style={sizeStyle}
        className={`relative overflow-hidden rounded-xl ${
          isAnimatedGif ? "bg-black/30" : "bg-surface-hover/50"
        } ${animClass}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={safeMediaUrl}
          alt={ad.title || "Quảng cáo"}
          loading="lazy"
          className={`${hasHeight ? "h-full" : "h-auto"} w-full ${
            isAnimatedGif ? "object-contain" : "object-cover"
          } transition duration-300 group-hover:scale-[1.01] ${
            tall ? "max-h-[640px]" : compact ? "max-h-[160px]" : "max-h-[440px]"
          }`}
        />
        <span className="pointer-events-none absolute left-2 top-2 inline-flex items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
          <Megaphone className="size-2.5" aria-hidden="true" />
          {badgeLabel}
        </span>
        {ctaText && (
          <span className="absolute bottom-2.5 right-2.5 inline-flex items-center gap-1 rounded-full bg-brand px-3.5 py-1 text-xs font-bold text-brand-fg shadow-lg">
            <span>{ctaText}</span>
            <ExternalLink className="size-3" aria-hidden="true" />
          </span>
        )}
      </div>
    );

    if (!safeTargetUrl) return media;
    return (
      <a
        href={safeTargetUrl}
        target={linkTarget}
        rel={linkRel}
        onClick={onClick}
        className="group block"
      >
        {media}
      </a>
    );
  }

  const card = (
    <div
      style={sizeStyle}
      className={`flex items-center justify-between gap-4 rounded-xl border border-brand/25 bg-gradient-to-r from-brand/15 via-surface to-surface px-4 py-3 ${animClass}`}
    >
      <div className="min-w-0">
        <span className="inline-flex items-center gap-1 rounded-full bg-brand/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-brand">
          <Megaphone className="size-2.5" aria-hidden="true" />
          {badgeLabel}
        </span>
        <p className="mt-1 truncate text-sm font-semibold text-fg">
          {ad.title || "Nội dung tài trợ"}
        </p>
      </div>
      {ctaText && (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-brand px-4 py-1.5 text-xs font-bold text-brand-fg shadow-sm">
          <span>{ctaText}</span>
          <ExternalLink className="size-3" aria-hidden="true" />
        </span>
      )}
    </div>
  );

  if (!safeTargetUrl) return card;
  return (
    <a href={safeTargetUrl} target={linkTarget} rel={linkRel} onClick={onClick} className="block">
      {card}
    </a>
  );
}
