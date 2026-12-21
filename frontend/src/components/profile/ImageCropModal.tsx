"use client";

import { RotateCcw, ZoomIn, ZoomOut, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

export interface ImageCropBox {
  x: number;
  y: number;
  scale: number;
}

export interface ImageCropConfirmResult {
  file: File;
  crop: ImageCropBox;
  isAnimatedGif: boolean;
}

export interface ImageCropModalProps {
  open: boolean;
  file: File | null;
  variant: "avatar" | "background";
  title?: string;
  onCancel: () => void;
  onConfirm: (result: ImageCropConfirmResult) => void | Promise<void>;
  busy?: boolean;
}

const MIN_SCALE = 1;
const MAX_SCALE = 3;

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function renderCroppedCanvasFile(
  sourceImg: HTMLImageElement,
  naturalW: number,
  naturalH: number,
  boxW: number,
  boxH: number,
  crop: ImageCropBox,
  originalFile: File,
  variant: "avatar" | "background",
): Promise<File> {
  return new Promise((resolve, reject) => {
    const outW = variant === "avatar" ? 512 : 1280;
    const outH = variant === "avatar" ? 512 : 720;
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      reject(new Error("Không thể khởi tạo khung xử lý ảnh. Vui lòng thử lại hoặc chọn ảnh khác."));
      return;
    }

    // Tinh ty le cover giong CSS object-cover + zoom + focal %
    const baseCover = Math.max(boxW / naturalW, boxH / naturalH);
    const drawWInBox = naturalW * baseCover;
    const drawHInBox = naturalH * baseCover;

    const scaledDrawW = drawWInBox * crop.scale;
    const scaledDrawH = drawHInBox * crop.scale;
    const scaledExtraX = Math.max(0, scaledDrawW - boxW);
    const scaledExtraY = Math.max(0, scaledDrawH - boxH);

    const dxBox = -((crop.x / 100) * scaledExtraX);
    const dyBox = -((crop.y / 100) * scaledExtraY);

    const scaleRatioX = outW / boxW;
    const scaleRatioY = outH / boxH;

    ctx.clearRect(0, 0, outW, outH);
    ctx.drawImage(
      sourceImg,
      0,
      0,
      naturalW,
      naturalH,
      dxBox * scaleRatioX,
      dyBox * scaleRatioY,
      scaledDrawW * scaleRatioX,
      scaledDrawH * scaleRatioY,
    );

    const targetMime =
      originalFile.type === "image/png" || originalFile.type === "image/webp"
        ? originalFile.type
        : "image/jpeg";
    const ext = targetMime === "image/png" ? "png" : targetMime === "image/webp" ? "webp" : "jpg";
    const baseName = originalFile.name.replace(/\.[^.]+$/, "") || variant;

    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Không thể xuất ảnh đã cắt. Vui lòng thử lại hoặc chọn ảnh khác."));
          return;
        }
        resolve(new File([blob], `${baseName}-cropped.${ext}`, { type: targetMime }));
      },
      targetMime,
      0.92,
    );
  });
}

/**
 * Khung cat anh keo tha & thu phong kieu Facebook cho Avatar (tron 1:1) va Anh nen (16:9).
 * Giu nguyen tep .gif goc kem toa do { x, y, scale } de anh GIF dong cua Mod van chuyen dong muot.
 */
export function ImageCropModal({
  open,
  file,
  variant,
  title,
  onCancel,
  onConfirm,
  busy = false,
}: ImageCropModalProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [crop, setCrop] = useState<ImageCropBox>({ x: 50, y: 50, scale: 1 });
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [cropError, setCropError] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originCropX: number;
    originCropY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    originCropX: 50,
    originCropY: 50,
  });

  const isGif = useMemo(() => {
    if (!file) return false;
    return file.type === "image/gif" || file.name.toLowerCase().endsWith(".gif");
  }, [file]);

  useEffect(() => {
    let active = true;
    if (!open || !file) {
      queueMicrotask(() => {
        if (active) setObjectUrl(null);
      });
      return () => {
        active = false;
      };
    }
    const url = URL.createObjectURL(file);
    queueMicrotask(() => {
      if (!active) return;
      setObjectUrl(url);
      setCrop({ x: 50, y: 50, scale: 1 });
      setNaturalSize(null);
      setCropError(null);
    });
    return () => {
      active = false;
      URL.revokeObjectURL(url);
    };
  }, [file, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy && !exporting) {
        onCancel();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, exporting, onCancel, open]);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      dragRef.current = {
        active: true,
        startX: event.clientX,
        startY: event.clientY,
        originCropX: crop.x,
        originCropY: crop.y,
      };
    },
    [crop.x, crop.y],
  );

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = event.clientX - dragRef.current.startX;
    const dy = event.clientY - dragRef.current.startY;
    const box = stageRef.current?.getBoundingClientRect();
    const w = Math.max(120, box?.width ?? 280);
    const h = Math.max(120, box?.height ?? 280);
    const sensitivity = 100 / Math.min(w, h);

    setCrop((prev) => ({
      ...prev,
      x: clamp(Number((dragRef.current.originCropX - dx * sensitivity).toFixed(1)), 0, 100),
      y: clamp(Number((dragRef.current.originCropY - dy * sensitivity).toFixed(1)), 0, 100),
    }));
  }, []);

  const handlePointerEnd = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    dragRef.current.active = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const handleConfirm = useCallback(async () => {
    if (!file || busy || exporting) return;
    setExporting(true);
    setCropError(null);
    try {
      if (isGif || !imgRef.current || !naturalSize || !stageRef.current) {
        await onConfirm({
          file,
          crop,
          isAnimatedGif: isGif,
        });
        return;
      }
      const rect = stageRef.current.getBoundingClientRect();
      const croppedFile = await renderCroppedCanvasFile(
        imgRef.current,
        naturalSize.w,
        naturalSize.h,
        Math.max(120, rect.width),
        Math.max(120, rect.height),
        crop,
        file,
        variant,
      );
      await onConfirm({
        file: croppedFile,
        crop: { x: 50, y: 50, scale: 1 },
        isAnimatedGif: false,
      });
    } catch (err) {
      setCropError(
        err instanceof Error && err.message
          ? err.message
          : "Không thể xử lý ảnh đã cắt. Vui lòng thử lại hoặc chọn ảnh khác.",
      );
    } finally {
      setExporting(false);
    }
  }, [busy, crop, exporting, file, isGif, naturalSize, onConfirm, variant]);

  if (!open || !file || !objectUrl) return null;

  const isAvatar = variant === "avatar";
  const working = busy || exporting;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || (isAvatar ? "Cắt ảnh đại diện" : "Căn chỉnh ảnh nền")}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border bg-surface text-fg shadow-2xl">
        <div className="flex items-center justify-between border-b border-border px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-fg">
              {title || (isAvatar ? "Chọn vùng ảnh đại diện" : "Căn chỉnh vùng ảnh nền")}
            </h3>
            <p className="text-[11px] text-muted">
              {isGif
                ? "Kéo để chọn khung hiển thị — GIF động sẽ được giữ nguyên chuyển động."
                : "Kéo ảnh để căn giữa và dùng thanh trượt để phóng to / thu nhỏ."}
            </p>
          </div>
          <button
            type="button"
            disabled={working}
            onClick={onCancel}
            aria-label="Đóng khung cắt ảnh"
            className="grid size-8 place-items-center rounded-full border border-border bg-chip text-muted transition hover:text-fg disabled:opacity-50"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="flex justify-center">
            <div
              ref={stageRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerEnd}
              onPointerCancel={handlePointerEnd}
              className={`relative cursor-grab touch-none select-none overflow-hidden bg-black/90 ring-2 ring-sky-400/50 active:cursor-grabbing ${
                isAvatar ? "size-64 rounded-full sm:size-72" : "aspect-video w-full rounded-xl"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                ref={imgRef}
                src={objectUrl}
                alt="Xem trước vùng cắt"
                draggable={false}
                onLoad={(event) => {
                  const target = event.currentTarget;
                  if (target.naturalWidth > 0 && target.naturalHeight > 0) {
                    setNaturalSize({ w: target.naturalWidth, h: target.naturalHeight });
                  }
                }}
                style={{
                  objectPosition: `${crop.x}% ${crop.y}%`,
                  transform: `scale(${crop.scale})`,
                  transformOrigin: `${crop.x}% ${crop.y}%`,
                }}
                className="h-full w-full object-cover transition-transform duration-75"
              />
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 border-2 border-white/60 ${
                  isAvatar ? "rounded-full shadow-[inset_0_0_0_2px_rgba(56,189,248,0.45)]" : "rounded-xl"
                }`}
              />
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border border-border bg-canvas/70 px-3.5 py-2.5">
            <ZoomOut className="size-4 shrink-0 text-muted" />
            <input
              type="range"
              min={MIN_SCALE}
              max={MAX_SCALE}
              step={0.05}
              value={crop.scale}
              aria-label="Phóng to hoặc thu nhỏ ảnh"
              onChange={(event) =>
                setCrop((prev) => ({
                  ...prev,
                  scale: clamp(Number(event.target.value), MIN_SCALE, MAX_SCALE),
                }))
              }
              className="h-1.5 flex-1 cursor-pointer accent-sky-500"
            />
            <ZoomIn className="size-4 shrink-0 text-muted" />
            <span className="w-10 text-right font-mono text-[11px] font-semibold text-fg">
              {crop.scale.toFixed(1)}x
            </span>
            <button
              type="button"
              onClick={() => setCrop({ x: 50, y: 50, scale: 1 })}
              aria-label="Đặt lại vị trí cắt"
              title="Đặt lại mặc định"
              className="grid size-7 place-items-center rounded-lg border border-border bg-chip text-muted transition hover:text-fg"
            >
              <RotateCcw className="size-3.5" />
            </button>
          </div>
          {cropError && (
            <p
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-400"
            >
              {cropError}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-border px-5 py-3.5">
          <button
            type="button"
            disabled={working}
            onClick={onCancel}
            className="h-9 rounded-full border border-border bg-chip px-4 text-xs font-semibold text-fg transition hover:bg-chip-hover disabled:opacity-50"
          >
            Huỷ
          </button>
          <button
            type="button"
            disabled={working}
            onClick={() => void handleConfirm()}
            className="inline-flex h-9 items-center gap-2 rounded-full bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110 disabled:opacity-60"
          >
            {working && (
              <span className="size-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
            )}
            <span>{working ? "Đang lưu..." : "Lưu ảnh"}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
