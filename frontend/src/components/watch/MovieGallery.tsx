/* Lucian UX/UI Prompt #061 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#061 */
"use client";

import { useCallback, useEffect, useState } from "react";

import { ChevronLeftIcon, ChevronRightIcon, CloseIcon } from "@/components/ui/icons";

export interface GalleryImage {
  url: string;
  label: string;
}

interface MovieGalleryProps {
  images: GalleryImage[];
}

/**
 * Luoi anh thu nho va hop thoai phong to (Lucian #061).
 * Ho tro phim Esc de dong, mui ten Trai/Phai de chuyen anh, va bam vao anh de zoom 2x.
 */
export function MovieGallery({ images }: MovieGalleryProps) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [brokenUrls, setBrokenUrls] = useState<Record<string, boolean>>({});

  const visibleImages = images.filter((item) => !brokenUrls[item.url]);
  const isOpen = activeIndex !== null && activeIndex >= 0 && activeIndex < visibleImages.length;
  const activeImage = isOpen ? visibleImages[activeIndex] : null;

  const close = useCallback(() => {
    setActiveIndex(null);
    setZoomed(false);
  }, []);

  const openAt = useCallback((index: number) => {
    setActiveIndex(index);
    setZoomed(false);
  }, []);

  const goPrev = useCallback(() => {
    setZoomed(false);
    setActiveIndex((current) => {
      if (current === null || visibleImages.length <= 1) return current;
      return (current - 1 + visibleImages.length) % visibleImages.length;
    });
  }, [visibleImages.length]);

  const goNext = useCallback(() => {
    setZoomed(false);
    setActiveIndex((current) => {
      if (current === null || visibleImages.length <= 1) return current;
      return (current + 1) % visibleImages.length;
    });
  }, [visibleImages.length]);

  useEffect(() => {
    if (!isOpen) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        goPrev();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        goNext();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [isOpen, close, goPrev, goNext]);

  if (visibleImages.length === 0) {
    return (
      <section className="rounded-2xl border border-border bg-surface/70 px-5 py-10 text-center">
        <p className="text-sm font-medium text-fg">Chưa có hình ảnh cho phim này</p>
        <p className="mt-1 text-xs text-muted">
          Ảnh nền và poster sẽ hiển thị tại đây khi có dữ liệu từ máy chủ.
        </p>
      </section>
    );
  }

  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-base font-semibold text-fg">
          Thư viện ảnh
          <span className="ml-2 text-xs font-normal text-muted">
            {visibleImages.length} hình ảnh
          </span>
        </h2>
      </div>

      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {visibleImages.map((item, index) => (
          <li key={item.url}>
            <button
              type="button"
              onClick={() => openAt(index)}
              aria-label={`Phóng to ${item.label}`}
              className="ux u061-tile group relative aspect-video w-full overflow-hidden rounded-xl border border-border bg-surface text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {/* Dung the img chuan de ho tro moi domain CDN ma khong bi gioi han next/image. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.url}
                alt={item.label}
                loading="lazy"
                onError={() =>
                  setBrokenUrls((prev) => (prev[item.url] ? prev : { ...prev, [item.url]: true }))
                }
                className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
              <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/80 via-black/30 to-transparent px-2.5 py-2 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                {item.label}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {isOpen && activeImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Xem ảnh phóng to"
          onClick={close}
          className="fixed inset-0 z-[130] flex flex-col justify-between bg-black/90 p-4 backdrop-blur-md sm:p-6"
        >
          {/* Thanh dieu khien tren cung */}
          <div
            className="flex items-center justify-between gap-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{activeImage.label}</p>
              <p className="text-xs text-white/65">
                {(activeIndex ?? 0) + 1} / {visibleImages.length}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                aria-pressed={zoomed}
                className="rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                {zoomed ? "Thu gọn 1×" : "Phóng to 2×"}
              </button>
              <button
                type="button"
                onClick={close}
                aria-label="Đóng trình xem ảnh"
                className="grid size-9 place-items-center rounded-full border border-white/20 bg-white/10 text-white transition hover:bg-white/20"
              >
                <CloseIcon width={18} height={18} />
              </button>
            </div>
          </div>

          {/* Khung anh o giua */}
          <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto py-4">
            {visibleImages.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                aria-label="Ảnh trước"
                className="absolute left-2 top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/60 text-white transition hover:bg-black/85"
              >
                <ChevronLeftIcon width={22} height={22} />
              </button>
            )}

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeImage.url}
              alt={activeImage.label}
              onClick={(e) => {
                e.stopPropagation();
                setZoomed((z) => !z);
              }}
              className={`max-h-[78vh] max-w-[90vw] rounded-lg object-contain shadow-2xl transition-transform duration-300 ${
                zoomed ? "scale-[2] cursor-zoom-out" : "scale-100 cursor-zoom-in"
              }`}
            />

            {visibleImages.length > 1 && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                aria-label="Ảnh tiếp theo"
                className="absolute right-2 top-1/2 z-10 grid size-10 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/60 text-white transition hover:bg-black/85"
              >
                <ChevronRightIcon width={22} height={22} />
              </button>
            )}
          </div>

          <p className="text-center text-xs text-white/60">
            Bấm vào ảnh để phóng to 2× · Nhấn Esc để đóng
          </p>
        </div>
      )}
    </section>
  );
}
