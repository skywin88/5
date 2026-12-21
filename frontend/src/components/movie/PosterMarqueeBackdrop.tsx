import type { CSSProperties } from "react";

export interface PosterMarqueeBackdropProps {
  images: string[];
  className?: string;
  durationSec?: number;
  opacityClassName?: string;
}

const MAX_MARQUEE_IMAGES = 10;

function pickUniqueImages(images: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of images) {
    const url = typeof raw === "string" ? raw.trim() : "";
    if (!url || seen.has(url)) continue;
    seen.add(url);
    out.push(url);
    if (out.length >= MAX_MARQUEE_IMAGES) break;
  }
  return out;
}

// Dai poster cuon ngang vo tan bang CSS translate3d (chi GPU), co lop phu scrim giu do tuong phan chu.
export function PosterMarqueeBackdrop({
  images,
  className = "",
  durationSec = 38,
  opacityClassName = "opacity-[0.42]",
}: PosterMarqueeBackdropProps) {
  const unique = pickUniqueImages(images);
  if (unique.length === 0) return null;

  const trackStyle = {
    "--marquee-duration": `${Math.max(12, durationSec)}s`,
  } as CSSProperties;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute inset-0 overflow-hidden select-none ${className}`.trim()}
    >
      <div
        className={`animate-marquee-x flex h-full w-max py-2 brightness-[0.95] contrast-[1.04] will-change-transform ${opacityClassName}`.trim()}
        style={trackStyle}
      >
        {[0, 1].map((dupIdx) => (
          <div key={dupIdx} className="flex h-full shrink-0 items-center gap-3 pr-3">
            {unique.map((src, idx) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                key={`${dupIdx}-${idx}-${src}`}
                src={src}
                alt=""
                loading="lazy"
                decoding="async"
                className="h-full aspect-[2/3] w-auto shrink-0 rounded-xl object-cover"
              />
            ))}
          </div>
        ))}
      </div>

      {/* Lop phu scrim trai -> phai theo token nen --canvas giu anh sac net ma chu van de doc */}
      <div className="absolute inset-0 bg-gradient-to-r from-canvas/85 via-canvas/45 to-canvas/20" />
      <div className="absolute inset-0 bg-gradient-to-b from-canvas/35 via-transparent to-canvas/55" />
    </div>
  );
}
