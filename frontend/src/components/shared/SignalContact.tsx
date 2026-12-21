"use client";

import { MessageCircle } from "lucide-react";

import { DEFAULT_SIGNAL_GROUP_URL } from "@/lib/studio-types";

export function resolveSafeSignalHref(
  raw?: string | null,
  fallback = DEFAULT_SIGNAL_GROUP_URL,
): string {
  const trimmed = (raw ?? "").trim();
  if (
    trimmed &&
    !/[\u0000-\u001f\u007f]/.test(trimmed) &&
    (trimmed.startsWith("https://") ||
      trimmed.startsWith("http://") ||
      (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.startsWith("/\\")))
  ) {
    return trimmed;
  }
  return fallback;
}

export interface SignalContactProps {
  signalUrl?: string | null;
  qrImageUrl?: string | null;
  showQr?: boolean;
  showBadge?: boolean;
  compact?: boolean;
  variant?: "footer" | "card";
  handleLabel?: string;
}

/** Cum nut Signal + QR dung chung cho chan trang chinh va khu vuc 18+ /lien-he. */
export function SignalContact({
  signalUrl,
  qrImageUrl,
  showQr = true,
  showBadge = true,
  compact = false,
  variant = "footer",
  handleLabel,
}: SignalContactProps) {
  if (!showQr && !showBadge) return null;

  const safeHref = resolveSafeSignalHref(signalUrl);
  const safeQrSrc = resolveSafeSignalHref(qrImageUrl, "/images/signal-qr.jpg");

  if (variant === "card") {
    return (
      <div className="inline-flex flex-col items-center gap-3 rounded-2xl border border-zinc-800 bg-zinc-950/85 p-4 text-center">
        {showBadge && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-10 items-center gap-2 rounded-full bg-sky-600 px-5 text-xs font-bold text-white shadow-sm transition hover:bg-sky-500"
          >
            <MessageCircle className="size-4" />
            <span>{handleLabel || "Tham gia kênh Signal"}</span>
          </a>
        )}
        {showQr && (
          <div className="inline-flex flex-col items-center gap-1.5 rounded-2xl border border-zinc-800 bg-white p-2 shadow-md">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={safeQrSrc}
              alt="Mã QR nhóm Signal"
              style={{ imageRendering: "pixelated" }}
              className={`${compact ? "size-28" : "size-36"} rounded-xl object-contain`}
            />
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      className={`site-footer-element inline-flex flex-col items-start rounded-2xl border border-white/10 shadow-sm ${
        compact ? "gap-2.5 p-2.5" : "gap-3 p-3"
      }`}
    >
      {showBadge && (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          title="Bấm để tham gia nhóm Signal"
          aria-label="Tham gia nhóm Signal"
          className="inline-flex shrink-0 items-center justify-center rounded-full bg-white px-3.5 py-2 shadow-sm ring-1 ring-white/15 transition hover:scale-[1.03] hover:brightness-95"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/signal-badge.png"
            alt="Signal"
            className={`${compact ? "h-5" : "h-6"} w-auto rounded-full object-contain`}
          />
        </a>
      )}
      {showQr && (
        <div
          aria-label="Mã QR tham gia nhóm Signal"
          className="site-footer-element inline-flex shrink-0 items-center justify-center rounded-2xl border border-white/15 p-1.5 shadow-md ring-1 ring-black/10"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={safeQrSrc}
            alt="Mã QR nhóm Signal"
            style={{ imageRendering: "pixelated" }}
            className={`${compact ? "size-28" : "size-36"} rounded-xl bg-white p-1 object-contain`}
          />
        </div>
      )}
    </div>
  );
}
