"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

interface RealQrCodeProps {
  value: string;
  size?: number;
  alt?: string;
  className?: string;
}

/**
 * Hien thi ma QR quet duoc that bang thu vien qrcode (render dataURL -> <img>,
 * khong dung dangerouslySetInnerHTML). Nen trang vien ro de camera dien thoai bat net
 * tren ca Dark Obsidian-Gold lan Light Mode.
 */
export function RealQrCode({
  value,
  size = 208,
  alt = "Mã QR chia sẻ liên kết",
  className = "",
}: RealQrCodeProps) {
  const [result, setResult] = useState<{
    value: string;
    dataUrl: string | null;
    error: boolean;
  }>({ value: "", dataUrl: null, error: false });

  useEffect(() => {
    const clean = value.trim();
    if (!clean) return;

    let cancelled = false;
    const renderWidth = Math.max(240, Math.round(size * 2));

    QRCode.toDataURL(clean, {
      errorCorrectionLevel: "M",
      margin: 2,
      width: renderWidth,
      color: {
        dark: "#111111",
        light: "#ffffff",
      },
    })
      .then((url) => {
        if (!cancelled) {
          setResult({ value: clean, dataUrl: url, error: false });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResult({ value: clean, dataUrl: null, error: true });
        }
      });

    return () => {
      cancelled = true;
    };
  }, [size, value]);

  const clean = value.trim();
  const isCurrent = result.value === clean;
  const dataUrl = isCurrent ? result.dataUrl : null;
  const error = isCurrent ? result.error : false;

  return (
    <div
      className={`inline-flex items-center justify-center rounded-2xl border border-border bg-white p-2 shadow-sm ${className}`}
      style={{ width: size + 16, height: size + 16 }}
    >
      {error ? (
        <span className="px-3 text-center text-[11px] font-medium text-neutral-600">
          Không tạo được mã QR
        </span>
      ) : dataUrl ? (
        <img
          src={dataUrl}
          alt={alt}
          width={size}
          height={size}
          decoding="async"
          className="block rounded-lg object-contain"
          style={{ width: size, height: size }}
        />
      ) : (
        <div
          aria-label="Đang tạo mã QR..."
          className="skeleton rounded-lg"
          style={{ width: size, height: size }}
        />
      )}
    </div>
  );
}
