"use client";

import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";

import type { ImageCropBox } from "@/components/profile/ImageCropModal";
import { AVATAR_COLORS, avatarClass, initialOf, type AvatarColorId } from "@/lib/profile";

export type AvatarBadge = "vip" | "mod" | null;
export type AvatarSize = number | "xs" | "sm" | "md" | "lg" | "xl";

const SIZE_MAP: Record<Exclude<AvatarSize, number>, number> = {
  xs: 20,
  sm: 28,
  md: 36,
  lg: 48,
  xl: 80,
};

const COLOR_IDS = new Set<string>(AVATAR_COLORS.map((item) => item.id));

/**
 * Chuan hoa vai tro/huy hieu thanh "vip" | "mod" | null.
 * Uu tien "mod" khi nguoi dung vua la Moderator vua co SuperVIP.
 */
export function resolveAvatarBadge(opts: {
  badge?: AvatarBadge | string | null;
  isVip?: boolean;
  vipActive?: boolean;
  isMod?: boolean;
  communityRole?: string | null;
}): AvatarBadge {
  const rawBadge = typeof opts.badge === "string" ? opts.badge.trim().toLowerCase() : "";
  const isMod =
    opts.isMod === true ||
    rawBadge === "mod" ||
    String(opts.communityRole ?? "")
      .trim()
      .toLowerCase() === "mod";
  if (isMod) return "mod";

  const isVip =
    opts.isVip === true || opts.vipActive === true || rawBadge === "vip" || rawBadge === "supervip";
  if (isVip) return "vip";

  return null;
}

/**
 * Tra ve danh sach day du huy hieu ("vip" va/hoac "mod") khi nguoi dung co ca hai vai tro.
 */
export function resolveAvatarBadges(opts: {
  badge?: AvatarBadge | string | null;
  badges?: Array<AvatarBadge | string | null> | null;
  isVip?: boolean;
  vipActive?: boolean;
  isSuperVip?: boolean;
  isMod?: boolean;
  communityRole?: string | null;
}): Array<"vip" | "mod"> {
  const tokens: string[] = [];
  if (typeof opts.badge === "string") tokens.push(opts.badge.trim().toLowerCase());
  if (Array.isArray(opts.badges)) {
    for (const item of opts.badges) {
      if (typeof item === "string") tokens.push(item.trim().toLowerCase());
    }
  }
  const role = String(opts.communityRole ?? "").trim().toLowerCase();
  const hasVip =
    opts.isVip === true ||
    opts.vipActive === true ||
    opts.isSuperVip === true ||
    tokens.some((t) => t === "vip" || t === "supervip");
  const hasMod =
    opts.isMod === true ||
    role === "mod" ||
    role === "moderator" ||
    tokens.some((t) => t === "mod" || t === "moderator");

  const out: Array<"vip" | "mod"> = [];
  if (hasVip) out.push("vip");
  if (hasMod) out.push("mod");
  return out;
}

function resolveSizePx(size: AvatarSize | undefined): number {
  if (typeof size === "number" && Number.isFinite(size) && size > 0) {
    return Math.round(size);
  }
  if (typeof size === "string" && size in SIZE_MAP) {
    return SIZE_MAP[size as Exclude<AvatarSize, number>];
  }
  return SIZE_MAP.md;
}

function resolveFallbackStyle(fallbackColor?: string): {
  className: string;
  style?: CSSProperties;
} {
  if (!fallbackColor) {
    return { className: "bg-brand text-brand-fg" };
  }
  const trimmed = fallbackColor.trim();
  if (!trimmed) {
    return { className: "bg-brand text-brand-fg" };
  }
  if (COLOR_IDS.has(trimmed)) {
    return { className: avatarClass(trimmed as AvatarColorId) };
  }
  if (
    trimmed.startsWith("#") ||
    trimmed.startsWith("rgb") ||
    trimmed.startsWith("hsl") ||
    trimmed.startsWith("var(")
  ) {
    return {
      className: "text-white",
      style: { backgroundColor: trimmed },
    };
  }
  return { className: trimmed };
}

export interface RoleBadgePillProps {
  badge: "vip" | "mod";
  size?: "xs" | "sm" | "md";
  className?: string;
}

/**
 * Huy hieu vai tro dong nhat cho chat, binh luan, ho so va menu tai khoan:
 * - "vip": vien thuoc do noi bat (#dc2626) kem icon vuong mien.
 * - "mod": vien thuoc tim hoang gia (#7c3aed) kem icon khien bao ho.
 */
export function RoleBadgePill({ badge, size = "sm", className = "" }: RoleBadgePillProps) {
  const isMod = badge === "mod";
  const sizeClass =
    size === "xs"
      ? "gap-0.5 px-1.5 py-0.5 text-[9px]"
      : size === "md"
        ? "gap-1 px-2.5 py-0.5 text-[11px]"
        : "gap-1 px-2 py-0.5 text-[10px]";
  const iconSize = size === "xs" ? 9 : size === "md" ? 12 : 10;

  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full font-black uppercase leading-none tracking-wider text-white ${
        isMod
          ? "border border-violet-300/45 bg-violet-600 shadow-[0_0_12px_rgba(124,58,237,0.45)]"
          : "border border-rose-300/45 bg-red-600 shadow-[0_0_12px_rgba(220,38,38,0.45)]"
      } ${sizeClass} ${className}`}
    >
      {isMod ? (
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 16 16"
          fill="currentColor"
          aria-hidden="true"
          className="shrink-0"
        >
          <path d="M8 1.2 2.4 3.5v4.3c0 3.4 2.4 6.2 5.6 7 3.2-.8 5.6-3.6 5.6-7V3.5L8 1.2Zm0 2.1 3.7 1.5v2.9c0 2.3-1.5 4.3-3.7 5-2.2-.7-3.7-2.7-3.7-5V4.8L8 3.3Z" />
        </svg>
      ) : (
        <svg
          width={iconSize}
          height={iconSize}
          viewBox="0 0 16 16"
          fill="currentColor"
          aria-hidden="true"
          className="shrink-0"
        >
          <path d="M2 12.2h12v1.6H2v-1.6Zm.4-1.4L1.4 5l3.7 2.6L8 3.2l2.9 4.4L14.6 5l-1 5.8H2.4Z" />
        </svg>
      )}
      <span>{isMod ? "Mod" : "VIP"}</span>
    </span>
  );
}

export interface AvatarWithFrameProps {
  src?: string | null;
  alt?: string;
  fallbackText?: string;
  fallbackColor?: string;
  badge?: AvatarBadge;
  size?: AvatarSize;
  showBadgePill?: boolean;
  crop?: ImageCropBox | null;
  priority?: boolean;
  className?: string;
  circleClassName?: string;
  children?: ReactNode;
}

/**
 * O anh dai dien dung chung co vong tron cat anh/GIF sach se
 * va khung vien nghe thuat ben ngoai khong bi cat boi overflow-hidden:
 * - badge="vip": khung nguyet que + vuong mien + 3 tang canh Vang kim & Hong ngoc (Gold + Ruby)
 * - badge="mod": khung Vang kim + Tim hoang gia + 2 canh thien than phat sang
 */
export function AvatarWithFrame({
  src,
  alt = "Ảnh đại diện",
  fallbackText,
  fallbackColor,
  badge = null,
  size = "md",
  showBadgePill = false,
  crop = null,
  priority = false,
  className = "",
  circleClassName = "",
  children,
}: AvatarWithFrameProps) {
  const uid = useId().replace(/:/g, "");
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const px = resolveSizePx(size);
  const cleanSrc = typeof src === "string" && src.trim().length > 0 ? src.trim() : null;
  const showImage = Boolean(cleanSrc) && failedSrc !== cleanSrc;

  useEffect(() => {
    queueMicrotask(() => {
      setFailedSrc((prev) => (prev === null ? prev : null));
    });
  }, [cleanSrc]);
  const letter = (fallbackText?.trim() ? fallbackText.trim()[0] : initialOf(alt)).toUpperCase();
  const fallbackAppearance = resolveFallbackStyle(fallbackColor);
  const fontSizePx = Math.max(9, Math.round(px * 0.42));
  const cropX = typeof crop?.x === "number" && Number.isFinite(crop.x) ? Math.min(100, Math.max(0, crop.x)) : 50;
  const cropY = typeof crop?.y === "number" && Number.isFinite(crop.y) ? Math.min(100, Math.max(0, crop.y)) : 50;
  const cropScale =
    typeof crop?.scale === "number" && Number.isFinite(crop.scale) ? Math.min(5, Math.max(1, crop.scale)) : 1;
  const imgCropStyle: CSSProperties | undefined =
    crop && (cropX !== 50 || cropY !== 50 || cropScale !== 1)
      ? {
          objectPosition: `${cropX}% ${cropY}%`,
          transform: `scale(${cropScale})`,
          transformOrigin: `${cropX}% ${cropY}%`,
        }
      : undefined;

  const avatarCircle = (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-visible select-none ${
        showBadgePill ? "" : className
      }`}
      style={{ width: px, height: px }}
    >
      {/* Vong tron noi dung anh/chu cai, cat tron sach se cho ca anh dong GIF */}
      <span
        suppressHydrationWarning
        style={showImage ? undefined : fallbackAppearance.style}
        className={`relative z-[1] grid size-full place-items-center overflow-hidden rounded-full font-bold leading-none ${
          badge === "mod"
            ? "ring-1 ring-violet-300/60"
            : badge === "vip"
              ? "ring-1 ring-amber-300/65"
              : "ring-1 ring-white/20"
        } ${showImage ? "bg-surface text-fg" : fallbackAppearance.className} ${circleClassName}`}
      >
        {showImage ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={cleanSrc!}
            alt={alt}
            loading={priority ? "eager" : undefined}
            fetchPriority={priority ? "high" : undefined}
            onError={() => setFailedSrc(cleanSrc)}
            style={imgCropStyle}
            className="size-full object-cover"
          />
        ) : (
          <span style={{ fontSize: fontSizePx }}>{letter}</span>
        )}
        {children}
      </span>

      {/* Khung huy hieu VIP: Nguyet que + Vuong mien Vang kim & Ruby */}
      {badge === "vip" && <VipOrnateOverlay uid={uid} px={px} />}

      {/* Khung huy hieu Mod: Canh thien than doi xung + Vang kim & Tim hoang gia */}
      {badge === "mod" && <ModGuardianOverlay uid={uid} px={px} />}
    </span>
  );

  if (!showBadgePill || !badge) {
    return avatarCircle;
  }

  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 overflow-visible ${className}`}>
      {avatarCircle}
      <RoleBadgePill badge={badge} size={px <= 28 ? "xs" : px >= 64 ? "md" : "sm"} />
    </span>
  );
}

function VipOrnateOverlay({ uid, px }: { uid: string; px: number }) {
  const goldId = `rp-vip-gold-${uid}`;
  const rubyId = `rp-vip-ruby-${uid}`;
  const glowId = `rp-vip-glow-${uid}`;
  const wingId = `rp-vip-wing-${uid}`;
  const wingEdgeId = `rp-vip-edge-${uid}`;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 192 144"
      className="pointer-events-none absolute z-[2] overflow-visible"
      style={{
        left: "-46%",
        top: "-22%",
        width: "192%",
        height: "144%",
        filter:
          px >= 40
            ? "drop-shadow(0 0 7px rgba(226, 184, 87, 0.52))"
            : "drop-shadow(0 0 3px rgba(226, 184, 87, 0.45))",
      }}
    >
      <defs>
        <linearGradient id={goldId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fff7d6" />
          <stop offset="32%" stopColor="#f3cd6d" />
          <stop offset="68%" stopColor="#c99327" />
          <stop offset="100%" stopColor="#7c520a" />
        </linearGradient>
        <linearGradient id={rubyId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fda4af" />
          <stop offset="45%" stopColor="#e11d48" />
          <stop offset="100%" stopColor="#881337" />
        </linearGradient>
        <linearGradient id={wingId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="26%" stopColor="#fef08a" />
          <stop offset="64%" stopColor="#eab308" />
          <stop offset="100%" stopColor="#92400e" />
        </linearGradient>
        <linearGradient id={wingEdgeId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="100%" stopColor="#f59e0b" />
        </linearGradient>
        <radialGradient id={glowId} cx="50%" cy="50%" r="50%">
          <stop offset="72%" stopColor="rgba(226, 184, 87, 0)" />
          <stop offset="90%" stopColor="rgba(226, 184, 87, 0.28)" />
          <stop offset="100%" stopColor="rgba(190, 18, 60, 0)" />
        </radialGradient>
      </defs>

      {/* Doi canh vang 3 tang co gon ngang khung Mod */}
      <g stroke="#78350f" strokeWidth="0.9" strokeLinejoin="round">
        <path d="M48 64 C34 50 18 32 4 16 C12 34 22 48 36 60 C23 53 14 46 8 38 C16 50 27 59 42 66 Z" fill={`url(#${wingId})`} />
        <path d="M47 64 C33 50 18 33 6 18" fill="none" stroke={`url(#${wingEdgeId})`} strokeWidth="2.1" strokeLinecap="round" />
        <path d="M43 66 C26 57 12 45 5 34 C13 48 25 58 38 66 C23 62 12 58 7 52 C16 63 29 69 43 72 C30 72 19 71 10 68 C19 78 30 81 44 80 Z" fill={`url(#${wingId})`} />
        <path d="M44 81 C31 85 21 86 15 84 C24 92 34 94 46 90 C36 96 28 98 22 97 C31 103 42 103 52 96 Z" fill={`url(#${wingId})`} fillOpacity="0.94" />
      </g>
      <g
        transform="translate(192, 0) scale(-1, 1)"
        stroke="#78350f"
        strokeWidth="0.9"
        strokeLinejoin="round"
      >
        <path d="M48 64 C34 50 18 32 4 16 C12 34 22 48 36 60 C23 53 14 46 8 38 C16 50 27 59 42 66 Z" fill={`url(#${wingId})`} />
        <path d="M47 64 C33 50 18 33 6 18" fill="none" stroke={`url(#${wingEdgeId})`} strokeWidth="2.1" strokeLinecap="round" />
        <path d="M43 66 C26 57 12 45 5 34 C13 48 25 58 38 66 C23 62 12 58 7 52 C16 63 29 69 43 72 C30 72 19 71 10 68 C19 78 30 81 44 80 Z" fill={`url(#${wingId})`} />
        <path d="M44 81 C31 85 21 86 15 84 C24 92 34 94 46 90 C36 96 28 98 22 97 C31 103 42 103 52 96 Z" fill={`url(#${wingId})`} fillOpacity="0.94" />
      </g>

      {/* Vong sang mo bao quanh */}
      <circle cx="96" cy="72" r="64" fill={`url(#${glowId})`} />

      {/* Vong kim loai kep Gold + Ruby */}
      <circle
        cx="96"
        cy="72"
        r="52"
        fill="none"
        stroke={`url(#${goldId})`}
        strokeWidth="4.6"
      />
      <circle
        cx="96"
        cy="72"
        r="49.4"
        fill="none"
        stroke="#be123c"
        strokeWidth="1.4"
        strokeOpacity="0.9"
      />
      <circle
        cx="96"
        cy="72"
        r="55.2"
        fill="none"
        stroke={`url(#${goldId})`}
        strokeWidth="1.2"
        strokeOpacity="0.7"
        strokeDasharray="4 3"
      />

      {/* Nhanh la nguyet que vang ben trai */}
      <g fill={`url(#${goldId})`} stroke="#78350f" strokeWidth="0.6">
        <path d="M47 94 C39 89 37 80 42 76 C46 81 48 88 47 94 Z" />
        <path d="M42 80 C35 73 35 63 41 60 C45 66 45 74 42 80 Z" />
        <path d="M42 64 C37 55 40 45 46 44 C49 51 47 59 42 64 Z" />
        <path d="M49 50 C46 41 51 33 58 34 C58 41 54 47 49 50 Z" />
        <path d="M55 108 C46 106 42 98 46 92 C52 96 55 102 55 108 Z" />
        <path d="M68 119 C59 120 53 114 56 107 C62 109 66 114 68 119 Z" />
      </g>

      {/* Nhanh la nguyet que vang ben phai (doi xung) */}
      <g
        transform="translate(192, 0) scale(-1, 1)"
        fill={`url(#${goldId})`}
        stroke="#78350f"
        strokeWidth="0.6"
      >
        <path d="M47 94 C39 89 37 80 42 76 C46 81 48 88 47 94 Z" />
        <path d="M42 80 C35 73 35 63 41 60 C45 66 45 74 42 80 Z" />
        <path d="M42 64 C37 55 40 45 46 44 C49 51 47 59 42 64 Z" />
        <path d="M49 50 C46 41 51 33 58 34 C58 41 54 47 49 50 Z" />
        <path d="M55 108 C46 106 42 98 46 92 C52 96 55 102 55 108 Z" />
        <path d="M68 119 C59 120 53 114 56 107 C62 109 66 114 68 119 Z" />
      </g>

      {/* Vuong mien nho tren dinh */}
      <g>
        <path
          d="M78 21 L74 8 L87 15 L96 3 L105 15 L118 8 L114 21 Z"
          fill={`url(#${goldId})`}
          stroke="#78350f"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <circle cx="96" cy="14" r="3" fill={`url(#${rubyId})`} stroke="#fef3c7" strokeWidth="0.7" />
        <circle cx="81" cy="16" r="1.6" fill={`url(#${rubyId})`} />
        <circle cx="111" cy="16" r="1.6" fill={`url(#${rubyId})`} />
      </g>

      {/* Ngoc Ruby dinh day kem dai vang */}
      <g>
        <path
          d="M80 122 Q96 131 112 122 L108 129 Q96 136 84 129 Z"
          fill={`url(#${goldId})`}
          stroke="#78350f"
          strokeWidth="0.8"
        />
        <polygon
          points="96,115 104,124 96,134 88,124"
          fill={`url(#${rubyId})`}
          stroke="#fde68a"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <polygon points="96,118 100,124 96,126 92,124" fill="#fecdd3" fillOpacity="0.55" />
      </g>
    </svg>
  );
}

function ModGuardianOverlay({ uid, px }: { uid: string; px: number }) {
  const goldId = `rp-mod-gold-${uid}`;
  const purpleId = `rp-mod-purple-${uid}`;
  const wingId = `rp-mod-wing-${uid}`;
  const wingEdgeId = `rp-mod-edge-${uid}`;

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 192 144"
      className="pointer-events-none absolute z-[2] overflow-visible"
      style={{
        left: "-46%",
        top: "-22%",
        width: "192%",
        height: "144%",
        filter:
          px >= 40
            ? "drop-shadow(0 0 8px rgba(139, 92, 246, 0.55))"
            : "drop-shadow(0 0 4px rgba(139, 92, 246, 0.5))",
      }}
    >
      <defs>
        <linearGradient id={goldId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fffbeb" />
          <stop offset="38%" stopColor="#f3cd6d" />
          <stop offset="75%" stopColor="#c99327" />
          <stop offset="100%" stopColor="#6b4408" />
        </linearGradient>
        <linearGradient id={purpleId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ede9fe" />
          <stop offset="40%" stopColor="#9333ea" />
          <stop offset="100%" stopColor="#4c1d95" />
        </linearGradient>
        <linearGradient id={wingId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#ffffff" />
          <stop offset="32%" stopColor="#f3e8ff" />
          <stop offset="68%" stopColor="#a78bfa" />
          <stop offset="100%" stopColor="#6d28d9" />
        </linearGradient>
        <linearGradient id={wingEdgeId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#fef08a" />
          <stop offset="100%" stopColor="#c4b5fd" />
        </linearGradient>
      </defs>

      {/* Canh thien than ben trai */}
      <g stroke="#4c1d95" strokeWidth="0.9" strokeLinejoin="round">
        {/* Lop long vu chinh phia tren */}
        <path
          d="M48 64 C34 50 18 32 4 16 C12 34 22 48 36 60 C21 52 10 42 5 34 C13 48 25 58 38 66 C23 62 12 58 7 52 C16 63 29 69 43 72 Z"
          fill={`url(#${wingId})`}
        />
        {/* Lop long vu thu cap ben duoi */}
        <path
          d="M46 72 C32 72 19 71 10 68 C19 78 30 82 43 81 C31 85 21 86 15 84 C24 92 34 94 46 90 C36 96 28 98 22 97 C31 103 42 103 52 96 Z"
          fill={`url(#${wingId})`}
          fillOpacity="0.92"
        />
        {/* Vien vang kim phat sang doc song canh */}
        <path
          d="M47 64 C33 50 18 33 6 18"
          fill="none"
          stroke={`url(#${wingEdgeId})`}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </g>

      {/* Canh thien than ben phai (doi xung hoan hao) */}
      <g
        transform="translate(192, 0) scale(-1, 1)"
        stroke="#4c1d95"
        strokeWidth="0.9"
        strokeLinejoin="round"
      >
        <path
          d="M48 64 C34 50 18 32 4 16 C12 34 22 48 36 60 C21 52 10 42 5 34 C13 48 25 58 38 66 C23 62 12 58 7 52 C16 63 29 69 43 72 Z"
          fill={`url(#${wingId})`}
        />
        <path
          d="M46 72 C32 72 19 71 10 68 C19 78 30 82 43 81 C31 85 21 86 15 84 C24 92 34 94 46 90 C36 96 28 98 22 97 C31 103 42 103 52 96 Z"
          fill={`url(#${wingId})`}
          fillOpacity="0.92"
        />
        <path
          d="M47 64 C33 50 18 33 6 18"
          fill="none"
          stroke={`url(#${wingEdgeId})`}
          strokeWidth="2.1"
          strokeLinecap="round"
        />
      </g>

      {/* Khung tron Vang kim + Tim hoang gia */}
      <circle
        cx="96"
        cy="72"
        r="52"
        fill="none"
        stroke={`url(#${goldId})`}
        strokeWidth="4.6"
      />
      <circle
        cx="96"
        cy="72"
        r="49.3"
        fill="none"
        stroke="#7c3aed"
        strokeWidth="1.6"
      />
      <circle
        cx="96"
        cy="72"
        r="55.2"
        fill="none"
        stroke="#c4b5fd"
        strokeWidth="1.1"
        strokeOpacity="0.7"
      />

      {/* Huyen vuong mien bao ho tren dinh */}
      <g>
        <path
          d="M78 21 L74 8 L87 15 L96 3 L105 15 L118 8 L114 21 Z"
          fill={`url(#${goldId})`}
          stroke="#4c1d95"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <circle cx="96" cy="14" r="3.2" fill={`url(#${purpleId})`} stroke="#fef3c7" strokeWidth="0.8" />
        <circle cx="81" cy="16" r="1.6" fill={`url(#${purpleId})`} />
        <circle cx="111" cy="16" r="1.6" fill={`url(#${purpleId})`} />
      </g>

      {/* Ngoc thach anh tim dinh day kem dai vang */}
      <g>
        <path
          d="M79 122 Q96 131 113 122 L109 129 Q96 136 83 129 Z"
          fill={`url(#${goldId})`}
          stroke="#4c1d95"
          strokeWidth="0.8"
        />
        <polygon
          points="96,115 104,124 96,134 88,124"
          fill={`url(#${purpleId})`}
          stroke="#fde68a"
          strokeWidth="1.2"
          strokeLinejoin="round"
        />
        <polygon points="96,118 100,124 96,126 92,124" fill="#f3e8ff" fillOpacity="0.65" />
      </g>
    </svg>
  );
}
