"use client";

import { Film } from "lucide-react";
import Image from "next/image";
import { useState, type CSSProperties, type SyntheticEvent } from "react";

const KNOWN_IMAGE_HOSTS = new Set(["image.tmdb.org"]);

function shouldBypassOptimizer(src: string): boolean {
  if (
    src.startsWith("/api/") ||
    src.startsWith("data:") ||
    src.startsWith("blob:")
  ) {
    return true;
  }
  if (!src.startsWith("http://") && !src.startsWith("https://")) {
    return false;
  }
  try {
    const host = new URL(src).hostname.toLowerCase();
    return !KNOWN_IMAGE_HOSTS.has(host);
  } catch {
    return true;
  }
}

interface ThumbProps {
  src: string | null;
  fallbackSrc?: string | null;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
  rounded?: boolean;
  /** "top" giup anh doc 2:3 khong bi cat phan dau nhan vat. */
  objectPosition?: "center" | "top";
  /** Vi tri neo tuy chinh (vd: "35% 20%") tu focal point trong Hero Studio. */
  objectPositionCss?: string;
  /** Style inline bo sung (vd: transform scale tu chuc nang co anh trong Admin). */
  style?: CSSProperties;
  /** Ty le mong muon de tu doi sang fallbackSrc neu anh lech qua nhieu. */
  expectedAspect?: "landscape" | "portrait";
  /** An chu "Khong co anh" trong cac o anh sieu nho (vd 24x36px) de tranh bi cat thanh "Kh...". */
  hideEmptyText?: boolean;
  /** Goi mot lan khi ca anh chinh lan du phong deu loi de component cha tu lam moi snapshot. */
  onExhausted?: () => void;
}

/**
 * Anh phim phu kin khung chua. Nguon phim doi khi tra ve link anh hong hoac
 * lech ty le ngang/doc, nen tu chuyen sang fallbackSrc hoac o giu cho muot.
 */
export function Thumb({
  src,
  fallbackSrc = null,
  alt,
  sizes,
  className = "",
  priority = false,
  objectPosition = "center",
  objectPositionCss,
  style,
  expectedAspect,
  hideEmptyText = false,
  onExhausted,
}: ThumbProps) {
  const [failedPrimary, setFailedPrimary] = useState<string | null>(null);
  const [failedFallback, setFailedFallback] = useState<string | null>(null);

  const primaryBroken = !src || failedPrimary === src;
  const activeSrc = !primaryBroken
    ? src
    : fallbackSrc && fallbackSrc !== src && failedFallback !== fallbackSrc
      ? fallbackSrc
      : null;

  function handleError() {
    if (!primaryBroken && src) {
      setFailedPrimary(src);
      const hasFallback = Boolean(fallbackSrc && fallbackSrc !== src && failedFallback !== fallbackSrc);
      if (!hasFallback) {
        onExhausted?.();
      }
    } else if (activeSrc) {
      setFailedFallback(activeSrc);
      onExhausted?.();
    }
  }

  function handleLoad(event: SyntheticEvent<HTMLImageElement>) {
    if (!expectedAspect || primaryBroken || !fallbackSrc || fallbackSrc === src || !src) return;
    const img = event.currentTarget;
    if (!img.naturalWidth || !img.naturalHeight) return;
    const ratio = img.naturalWidth / img.naturalHeight;
    const wrongForPortrait = expectedAspect === "portrait" && ratio > 1.35;
    const wrongForLandscape = expectedAspect === "landscape" && ratio < 0.85;
    if (wrongForPortrait || wrongForLandscape) {
      setFailedPrimary(src);
    }
  }

  if (!activeSrc) {
    return (
      <div
        className={`grid size-full place-items-center bg-gradient-to-br from-[#1f2333] via-[#171923] to-[#0f1117] text-white/50 ${className}`}
        aria-hidden="true"
      >
        {hideEmptyText ? (
          <Film className="size-4 text-white/25" />
        ) : (
          <div className="flex flex-col items-center justify-center gap-1.5 px-3 text-center">
            <Film className="size-5 text-white/25" />
            <span className="line-clamp-2 text-[11px] font-medium leading-snug text-white/50">
              {alt || "Không có ảnh"}
            </span>
          </div>
        )}
      </div>
    );
  }

  const posClass = objectPosition === "top" ? "object-top" : "object-center";

  return (
    <Image
      src={activeSrc}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      unoptimized={shouldBypassOptimizer(activeSrc)}
      style={
        objectPositionCss || style
          ? { ...(objectPositionCss ? { objectPosition: objectPositionCss } : {}), ...(style ?? {}) }
          : undefined
      }
      onError={handleError}
      onLoad={handleLoad}
      className={`object-cover ${posClass} ${className}`}
    />
  );
}
