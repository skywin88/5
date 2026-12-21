"use client";

import {
  AlertCircle,
  BookOpen,
  Camera,
  CheckCircle2,
  Clapperboard,
  Film,
  ShieldAlert,
  Upload,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";

import {
  AdultApiError,
  completeAdultVideoUpload,
  getAdultAccountStatus,
  initAdultVideoUpload,
  listAdultCategories,
  submitAdultVideoForReview,
  uploadAdultPoster,
  uploadFileWithProgress,
  uploadMultipartPartsWithProgress,
} from "@/lib/adult-api";
import type {
  AdultAccountStatus,
  AdultCategory,
  AdultConsentDeclaration,
  AdultUserVideoType,
  AdultVideoVisibility,
} from "@/lib/adult-types";

const INITIAL_DECLARATION: AdultConsentDeclaration = {
  allParticipantsAdult: false,
  noProhibitedContent: false,
  copyrightAuthorized: false,
  legalResponsibilityAccepted: false,
};

export default function AdultUploadStudioPage() {
  const router = useRouter();
  const [account, setAccount] = useState<AdultAccountStatus | null>(null);
  const [categories, setCategories] = useState<AdultCategory[]>([]);
  const [categoryError, setCategoryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Nguoi dung thuong CHI duoc chon REELS hoac MOVIE_18 (tuyet doi khong hien HENTAI).
  const [videoType, setVideoType] = useState<AdultUserVideoType>("REELS");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [categorySlug, setCategorySlug] = useState("reels");
  const [visibility, setVisibility] = useState<AdultVideoVisibility>("PUBLIC");
  const [tagsText, setTagsText] = useState("");

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [posterFile, setPosterFile] = useState<File | Blob | null>(null);
  const [posterPreviewUrl, setPosterPreviewUrl] = useState<string | null>(null);

  const [declaration, setDeclaration] = useState<AdultConsentDeclaration>(INITIAL_DECLARATION);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stageText, setStageText] = useState("");
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSlug, setSubmittedSlug] = useState<string | null>(null);

  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const videoObjectUrlRef = useRef<string | null>(null);
  const posterPreviewUrlRef = useRef<string | null>(null);
  const captureCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [acc, catsResult] = await Promise.all([
          getAdultAccountStatus(),
          listAdultCategories()
            .then((items) => ({ ok: true as const, items }))
            .catch((err: unknown) => ({ ok: false as const, err })),
        ]);
        if (cancelled) return;
        setAccount(acc);
        if (catsResult.ok) {
          const safeCats = catsResult.items.filter((c) => c.enabled && c.slug !== "hentai");
          setCategories(safeCats);
          setCategoryError(null);
          if (safeCats.length > 0) {
            setCategorySlug(safeCats[0].slug);
          }
        } else {
          setCategories([]);
          setCategoryError(
            catsResult.err instanceof AdultApiError
              ? `${catsResult.err.message} Đang dùng thể loại mặc định Reels.`
              : "Không tải được danh sách thể loại. Đang dùng thể loại mặc định Reels.",
          );
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof AdultApiError
              ? err.message
              : "Không kiểm tra được quyền đăng tải video.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  // Canh bao nguoi dung neu dang upload ma dong tab.
  useEffect(() => {
    if (!uploading) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [uploading]);

  useEffect(() => {
    posterPreviewUrlRef.current = posterPreviewUrl;
  }, [posterPreviewUrl]);

  useEffect(() => {
    return () => {
      captureCleanupRef.current?.();
      captureCleanupRef.current = null;
      if (videoObjectUrlRef.current) {
        URL.revokeObjectURL(videoObjectUrlRef.current);
        videoObjectUrlRef.current = null;
      }
      if (posterPreviewUrlRef.current) {
        URL.revokeObjectURL(posterPreviewUrlRef.current);
        posterPreviewUrlRef.current = null;
      }
    };
  }, []);

  const handleVideoSelected = useCallback((file: File | null) => {
    captureCleanupRef.current?.();
    captureCleanupRef.current = null;
    if (videoObjectUrlRef.current) {
      URL.revokeObjectURL(videoObjectUrlRef.current);
      videoObjectUrlRef.current = null;
    }

    setVideoFile(file);
    setVideoDurationSec(0);
    setSubmitError(null);

    const el = hiddenVideoRef.current;
    if (!file) {
      if (el) {
        el.onloadedmetadata = null;
        el.removeAttribute("src");
        el.load();
      }
      return;
    }

    const url = URL.createObjectURL(file);
    videoObjectUrlRef.current = url;
    if (el) {
      el.onloadedmetadata = () => {
        if (Number.isFinite(el.duration)) {
          setVideoDurationSec(Math.round(el.duration));
        }
      };
      el.src = url;
    }
  }, []);

  const handlePosterSelected = useCallback((file: File | null) => {
    if (posterPreviewUrlRef.current) {
      URL.revokeObjectURL(posterPreviewUrlRef.current);
      posterPreviewUrlRef.current = null;
    }
    const nextUrl = file ? URL.createObjectURL(file) : null;
    posterPreviewUrlRef.current = nextUrl;
    setPosterFile(file);
    setPosterPreviewUrl(nextUrl);
  }, []);

  const handleCapturePoster = useCallback(() => {
    const videoEl = hiddenVideoRef.current;
    if (!videoEl || !videoFile) {
      setSubmitError("Vui lòng chọn tệp video trước khi chụp khung hình poster.");
      return;
    }

    captureCleanupRef.current?.();
    captureCleanupRef.current = null;

    let done = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      videoEl.removeEventListener("loadedmetadata", onMetadata);
      videoEl.removeEventListener("seeked", onSeeked);
      videoEl.removeEventListener("error", onMediaError);
      if (captureCleanupRef.current === cleanup) {
        captureCleanupRef.current = null;
      }
    };

    const drawFrame = () => {
      if (done) return;
      done = true;
      cleanup();
      const width = videoEl.videoWidth;
      const height = videoEl.videoHeight;
      if (!width || !height) {
        setSubmitError("Trình duyệt không giải mã được khung hình video này. Hãy chọn ảnh poster riêng.");
        return;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      try {
        ctx.drawImage(videoEl, 0, 0, width, height);
      } catch {
        setSubmitError("Không thể chụp khung hình poster từ tệp video này.");
        return;
      }
      canvas.toBlob(
        (blob) => {
          if (!blob) return;
          if (posterPreviewUrlRef.current) {
            URL.revokeObjectURL(posterPreviewUrlRef.current);
          }
          const nextUrl = URL.createObjectURL(blob);
          posterPreviewUrlRef.current = nextUrl;
          setPosterFile(blob);
          setPosterPreviewUrl(nextUrl);
        },
        "image/jpeg",
        0.88,
      );
    };

    const seekAndCapture = () => {
      const duration = Number.isFinite(videoEl.duration) ? videoEl.duration : 0;
      const targetTime = duration > 0 ? Math.min(2, Math.max(0.5, duration / 4)) : 1;
      if (videoEl.readyState >= 2 && Math.abs(videoEl.currentTime - targetTime) < 0.05) {
        drawFrame();
        return;
      }
      videoEl.addEventListener("seeked", onSeeked, { once: true });
      try {
        videoEl.currentTime = targetTime;
      } catch {
        drawFrame();
      }
    };

    const onSeeked = () => drawFrame();
    const onMetadata = () => seekAndCapture();
    const onMediaError = () => {
      if (done) return;
      done = true;
      cleanup();
      setSubmitError("Trình duyệt không đọc được tệp video để chụp poster. Hãy tải ảnh poster riêng.");
    };

    captureCleanupRef.current = cleanup;
    videoEl.addEventListener("error", onMediaError, { once: true });
    // Fallback tranh treo vo han neu codec khong phat su kien seeked.
    timeoutId = setTimeout(() => {
      if (videoEl.readyState >= 2 && videoEl.videoWidth > 0) {
        drawFrame();
      } else {
        onMediaError();
      }
    }, 2500);

    if (videoEl.readyState >= 1) {
      seekAndCapture();
    } else {
      videoEl.addEventListener("loadedmetadata", onMetadata, { once: true });
    }
  }, [videoFile]);

  const allDeclarationsChecked = useMemo(
    () =>
      declaration.allParticipantsAdult &&
      declaration.noProhibitedContent &&
      declaration.copyrightAuthorized &&
      declaration.legalResponsibilityAccepted,
    [declaration],
  );

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (uploading) return;
      setSubmitError(null);

      if (!videoFile) {
        setSubmitError("Vui lòng chọn tệp video cần tải lên (.mp4, .mov, .webm, .mkv hoặc .m4v).");
        return;
      }
      if (!title.trim()) {
        setSubmitError("Vui lòng nhập tiêu đề video.");
        return;
      }
      if (!allDeclarationsChecked) {
        setSubmitError("Vui lòng đánh dấu đầy đủ cả 4 cam kết pháp lý trước khi gửi duyệt.");
        return;
      }

      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      setUploading(true);
      setProgress(2);
      setStageText("Đang khởi tạo phiên tải lên bảo mật...");

      try {
        const presign = await initAdultVideoUpload({
          type: videoType,
          title: title.trim(),
          description: description.trim(),
          categorySlug,
          visibility,
          tags,
          filename: videoFile.name,
          mimeType: videoFile.type || "video/mp4",
          sizeBytes: videoFile.size,
          durationSec: videoDurationSec,
          posterFileName: posterFile
            ? posterFile instanceof File
              ? posterFile.name
              : "poster.jpg"
            : undefined,
          posterContentType: posterFile?.type || "image/jpeg",
        });

        setStageText("Đang tải tệp video lên máy chủ lưu trữ...");
        const partUrls = presign.presignedPartUrls ?? [];
        if (!presign.directUploadFallback && partUrls.length > 0) {
          const parts = await uploadMultipartPartsWithProgress({
            file: videoFile,
            partSizeBytes: presign.partSizeBytes || 10 * 1024 * 1024,
            partUrls,
            onProgress: (pct) => setProgress(Math.max(5, Math.min(88, pct))),
          });
          setStageText("Đang xác nhận hoàn tất tải video...");
          await completeAdultVideoUpload(presign.videoId, { parts });
        } else if (presign.uploadMode === "r2_presigned" && presign.uploadUrl) {
          await uploadFileWithProgress({
            url: presign.uploadUrl,
            method: presign.method || "PUT",
            file: videoFile,
            headers: presign.headers,
            withCredentials: false,
            onProgress: (pct) => setProgress(Math.max(5, Math.min(88, pct))),
          });
          setStageText("Đang xác nhận hoàn tất tải video...");
          await completeAdultVideoUpload(presign.videoId);
        } else {
          const fallbackUrl =
            presign.multipartEndpoint ||
            `/api/adult/upload/${encodeURIComponent(String(presign.videoId))}/upload-local`;
          await uploadFileWithProgress({
            url: fallbackUrl,
            method: "POST",
            file: videoFile,
            withCredentials: true,
            formFieldName: "file",
            onProgress: (pct) => setProgress(Math.max(5, Math.min(88, pct))),
          });
          setStageText("Đang hoàn tất phiên tải lên...");
          await completeAdultVideoUpload(presign.videoId).catch(() => undefined);
        }

        if (posterFile) {
          setProgress(91);
          setStageText("Đang tải ảnh poster...");
          if (presign.posterUploadUrl) {
            await uploadFileWithProgress({
              url: presign.posterUploadUrl,
              method: "PUT",
              file: posterFile,
              headers: presign.posterHeaders,
              withCredentials: false,
            });
          } else {
            await uploadAdultPoster(presign.videoId, posterFile);
          }
        }

        setProgress(95);
        setStageText("Đang lưu cam kết pháp lý & gửi duyệt...");
        const created = await submitAdultVideoForReview(presign.videoId, {
          title: title.trim(),
          description: description.trim(),
          categorySlug,
          visibility,
          tags,
          r2Key: presign.r2Key ?? presign.rawKey,
          posterR2Key: presign.posterR2Key,
          durationSec: videoDurationSec,
          fileSizeBytes: videoFile.size,
          declaration,
        });

        setProgress(100);
        setSubmittedSlug(created.slug || String(created.id));
      } catch (err) {
        if (err instanceof AdultApiError) {
          setSubmitError(
            err.code === "R2_AUTH_ERROR"
              ? `${err.message} (Mã lỗi: R2_AUTH_ERROR)`
              : err.message,
          );
        } else {
          setSubmitError("Tải lên thất bại. Vui lòng kiểm tra kết nối và thử lại.");
        }
      } finally {
        setUploading(false);
      }
    },
    [
      allDeclarationsChecked,
      categorySlug,
      declaration,
      description,
      posterFile,
      tagsText,
      title,
      uploading,
      videoDurationSec,
      videoFile,
      videoType,
      visibility,
    ],
  );

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="h-32 animate-pulse rounded-2xl bg-surface" />
        <div className="h-72 animate-pulse rounded-2xl bg-surface" />
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-rose-500/40 bg-rose-500/10 p-6 text-xs text-rose-200">
        {loadError}
      </div>
    );
  }

  if (!account || account.uploaderStatus !== "approved") {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-border bg-surface/85 p-6 text-center shadow-xl sm:p-8">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl border border-amber-500/40 bg-amber-500/15 text-amber-300">
          <ShieldAlert className="size-6" />
        </div>
        <h1 className="mt-4 text-lg font-extrabold text-fg">
          Yêu cầu Xác minh danh tính Uploader trước khi đăng video
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          Để phòng chống nội dung vi phạm pháp luật và đảm bảo sự đồng thuận 18+, chỉ những tài
          khoản đã hoàn tất xác minh độ tuổi 18+ &amp; Hồ sơ Uploader (trạng thái hiện tại:{" "}
          <strong className="text-fg">{account?.uploaderStatus ?? "none"}</strong>) mới có thể tải
          video lên hệ thống.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/phim18/tai-khoan"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110"
          >
            Đi tới Hồ sơ Uploader
          </Link>
          <Link
            href="/phim18/quy-dinh"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-border bg-canvas px-5 text-xs font-semibold text-fg transition hover:bg-surface-hover"
          >
            Xem Quy định 18+
          </Link>
        </div>
      </div>
    );
  }

  if (submittedSlug) {
    return (
      <div className="mx-auto max-w-2xl rounded-3xl border border-emerald-500/35 bg-surface/85 p-6 text-center shadow-xl sm:p-8">
        <div className="mx-auto grid size-12 place-items-center rounded-2xl border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
          <CheckCircle2 className="size-6" />
        </div>
        <h1 className="mt-4 text-lg font-extrabold text-fg">
          Đã tải lên &amp; gửi duyệt thành công!
        </h1>
        <p className="mt-2 text-xs leading-relaxed text-muted">
          Video của bạn đang được hệ thống chuyển mã HLS an toàn và chờ kiểm duyệt (24–72 giờ). Bạn
          có thể theo dõi tiến độ trong mục <strong className="text-fg">Video của tôi</strong>.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link
            href="/phim18/tai-khoan"
            className="inline-flex min-h-[44px] items-center rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110"
          >
            Xem trạng thái video
          </Link>
          <button
            type="button"
            onClick={() => {
              setSubmittedSlug(null);
              setTitle("");
              setDescription("");
              setTagsText("");
              handleVideoSelected(null);
              handlePosterSelected(null);
              setDeclaration(INITIAL_DECLARATION);
              setProgress(0);
              router.refresh();
            }}
            className="inline-flex min-h-[44px] items-center rounded-xl border border-border bg-canvas px-5 text-xs font-semibold text-fg transition hover:bg-surface-hover"
          >
            Đăng thêm video khác
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6 pb-8">
      <div>
        <h1 className="text-xl font-extrabold text-fg sm:text-2xl">
          Creator Studio — Đăng tải Video 18+
        </h1>
        <p className="mt-1 text-xs text-muted">
          Hỗ trợ <strong className="text-fg">Clip ngắn (Reels)</strong> và{" "}
          <strong className="text-fg">Phim 18+</strong>. Mọi video đều đi qua kiểm tra SHA-256, từ
          khoá cấm và quy trình duyệt nội dung trước khi hiển thị.
        </p>
      </div>

      {/* Huong dan & Tieu chuan Upload */}
      <section className="rounded-3xl border border-sky-400/25 bg-surface/80 p-5 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <BookOpen className="size-4 text-sky-400" />
          <h2 className="text-sm font-bold text-fg">Hướng dẫn &amp; Tiêu chuẩn Upload</h2>
        </div>
        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-2xl border border-border bg-canvas/70 p-3.5">
            <p className="font-bold text-sky-300">Định dạng &amp; Bộ mã</p>
            <p className="mt-1 leading-relaxed text-muted">
              Chấp nhận <strong className="text-fg">.mp4</strong>,{" "}
              <strong className="text-fg">.mov</strong>, <strong className="text-fg">.webm</strong>,{" "}
              <strong className="text-fg">.mkv</strong>, <strong className="text-fg">.m4v</strong>{" "}
              (H.264 / VP9, âm thanh AAC).
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-canvas/70 p-3.5">
            <p className="font-bold text-sky-300">Reels vs Phim 18+</p>
            <p className="mt-1 leading-relaxed text-muted">
              <strong className="text-fg">Reels:</strong> khung dọc 9:16, tối đa 180s &amp; 200 MB.
              <br />
              <strong className="text-fg">Phim 18+:</strong> khung ngang 16:9, tối đa 3.600s &amp;
              2.048 MB khi tải trực tiếp lên R2 (giới hạn 1.024 MB khi dự phòng tải qua proxy máy
              chủ local).
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-canvas/70 p-3.5">
            <p className="font-bold text-sky-300">Tiêu đề, Thẻ &amp; Poster</p>
            <p className="mt-1 leading-relaxed text-muted">
              Đặt tiêu đề mô tả đúng nội dung, không spam/từ cấm. Nếu không tải ảnh riêng, hệ thống
              tự cắt poster từ khung hình video.
            </p>
          </div>
        </div>
      </section>

      <video ref={hiddenVideoRef} className="hidden" muted playsInline preload="metadata" />

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-3xl border border-border bg-surface/85 p-5 shadow-lg sm:p-7"
      >
        <div>
          <span className="mb-2 block text-xs font-bold uppercase tracking-wider text-muted">
            Loại nội dung (bắt buộc)
          </span>
          <div className="grid gap-3 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setVideoType("REELS")}
              className={`flex min-h-[68px] items-center gap-3 rounded-2xl border p-4 text-left transition ${
                videoType === "REELS"
                  ? "border-sky-400 bg-sky-500/15 text-fg ring-1 ring-sky-400/40"
                  : "border-border bg-canvas/70 text-muted hover:border-sky-400/40 hover:text-fg"
              }`}
            >
              <Clapperboard className="size-5 shrink-0 text-sky-400" />
              <div>
                <p className="text-sm font-bold text-fg">Clip ngắn (Reels)</p>
                <p className="text-[11px] text-muted">Khung dọc 9:16, thời lượng ngắn dưới 3 phút</p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setVideoType("MOVIE_18")}
              className={`flex min-h-[68px] items-center gap-3 rounded-2xl border p-4 text-left transition ${
                videoType === "MOVIE_18"
                  ? "border-sky-400 bg-sky-500/15 text-fg ring-1 ring-sky-400/40"
                  : "border-border bg-canvas/70 text-muted hover:border-sky-400/40 hover:text-fg"
              }`}
            >
              <Film className="size-5 shrink-0 text-sky-400" />
              <div>
                <p className="text-sm font-bold text-fg">Phim 18+ (Video dài)</p>
                <p className="text-[11px] text-muted">Khung ngang 16:9, hỗ trợ HD / FHD / 4K</p>
              </div>
            </button>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-fg">
              Tiêu đề video *
            </label>
            <input
              type="text"
              required
              maxLength={255}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Nhập tiêu đề rõ ràng, không chứa từ khoá vi phạm"
              className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-fg">Thể loại</label>
            <select
              value={categorySlug}
              onChange={(e) => setCategorySlug(e.target.value)}
              className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
            >
              {categories.length === 0 ? (
                <option value="reels">Reels</option>
              ) : (
                categories.map((cat) => (
                  <option key={cat.slug} value={cat.slug}>
                    {cat.name}
                  </option>
                ))
              )}
            </select>
            {categoryError && (
              <p role="status" className="mt-1.5 flex items-center gap-1.5 text-[11px] text-amber-300">
                <AlertCircle className="size-3.5 shrink-0" />
                <span>{categoryError}</span>
              </p>
            )}
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-fg">Mô tả</label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Giới thiệu ngắn về nội dung video..."
            className="w-full rounded-xl border border-border bg-canvas p-3 text-xs text-fg outline-none focus:border-sky-400"
          />
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-fg">
            Chế độ hiển thị video
          </label>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => setVisibility("PUBLIC")}
              className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                visibility === "PUBLIC"
                  ? "border-sky-400 bg-sky-500/15 text-fg ring-1 ring-sky-400/40"
                  : "border-border bg-canvas text-muted hover:text-fg"
              }`}
            >
              <p className="font-bold text-fg">Công khai (Public)</p>
              <p className="mt-0.5 text-[11px] text-muted">
                Hiển thị trên bảng tin &amp; trang chủ VuaPhimX sau khi duyệt.
              </p>
            </button>
            <button
              type="button"
              onClick={() => setVisibility("PRIVATE_AGE_18")}
              className={`rounded-xl border px-3.5 py-2.5 text-left text-xs transition ${
                visibility === "PRIVATE_AGE_18"
                  ? "border-amber-400 bg-amber-500/15 text-fg ring-1 ring-amber-400/40"
                  : "border-border bg-canvas text-muted hover:text-fg"
              }`}
            >
              <p className="font-bold text-amber-300">Riêng tư · Chỉ tài khoản &gt;= 18 tuổi</p>
              <p className="mt-0.5 text-[11px] text-muted">
                Khoá người chưa lưu ngày sinh đủ 18+ trong hồ sơ cá nhân.
              </p>
            </button>
          </div>
        </div>

        <div>
          <label className="mb-1.5 block text-xs font-semibold text-fg">
            Thẻ từ khoá (cách nhau bằng dấu phẩy)
          </label>
          <input
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="ví dụ: 4k, vietsub, chọn lọc"
            className="h-11 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-sky-400"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2 rounded-2xl border border-dashed border-border bg-canvas/70 p-4">
            <p className="text-xs font-bold text-fg">Tệp Video gốc *</p>
            <input
              type="file"
              accept="video/mp4,video/webm,video/quicktime,video/x-matroska,video/x-m4v,.mp4,.webm,.mov,.mkv,.m4v"
              required
              onChange={(e) => handleVideoSelected(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-chip file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-fg"
            />
            {videoFile && (
              <p className="text-[11px] text-emerald-300">
                {videoFile.name} ({(videoFile.size / (1024 * 1024)).toFixed(1)} MB
                {videoDurationSec > 0 ? ` · ${videoDurationSec}s` : ""})
              </p>
            )}
          </div>

          <div className="space-y-2 rounded-2xl border border-dashed border-border bg-canvas/70 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold text-fg">Ảnh Poster (tuỳ chọn)</p>
              <button
                type="button"
                onClick={handleCapturePoster}
                disabled={!videoFile}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-border bg-surface px-2.5 text-[11px] font-semibold text-fg hover:bg-surface-hover disabled:opacity-40"
              >
                <Camera className="size-3.5 text-sky-400" />
                <span>Chụp từ video</span>
              </button>
            </div>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => handlePosterSelected(e.target.files?.[0] ?? null)}
              className="w-full text-xs text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-chip file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-fg"
            />
            {posterPreviewUrl && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={posterPreviewUrl}
                alt="Xem trước poster"
                className="mt-2 h-24 w-40 rounded-lg border border-border object-cover"
              />
            )}
          </div>
        </div>

        <div className="space-y-2.5 rounded-2xl border border-border bg-canvas/75 p-4">
          <p className="text-xs font-bold uppercase tracking-wider text-sky-400">
            Cam kết tuân thủ bắt buộc (4 mục)
          </p>

          {[
            {
              key: "allParticipantsAdult" as const,
              text: "Tất cả người xuất hiện trong video đều đủ 18 tuổi trở lên và tự nguyện tham gia.",
            },
            {
              key: "noProhibitedContent" as const,
              text: "Nội dung không quay lén, không phát tán trả thù, không deepfake khuôn mặt người thật và không bạo lực cực đoan.",
            },
            {
              key: "copyrightAuthorized" as const,
              text: "Tôi là chủ sở hữu hợp pháp hoặc có quyền phát hành nội dung này.",
            },
            {
              key: "legalResponsibilityAccepted" as const,
              text: "Tôi chịu hoàn toàn trách nhiệm pháp lý nếu vi phạm Quy định cộng đồng 18+.",
            },
          ].map((item) => (
            <label
              key={item.key}
              className="flex cursor-pointer items-start gap-2.5 text-xs text-fg/90"
            >
              <input
                type="checkbox"
                checked={declaration[item.key]}
                onChange={(e) =>
                  setDeclaration((prev) => ({ ...prev, [item.key]: e.target.checked }))
                }
                className="mt-0.5 size-4 shrink-0 rounded border-border accent-sky-500"
              />
              <span>{item.text}</span>
            </label>
          ))}
        </div>

        {uploading && (
          <div className="space-y-2 rounded-2xl border border-sky-400/35 bg-sky-500/10 p-4">
            <div className="flex items-center justify-between text-xs font-semibold text-sky-200">
              <span>{stageText}</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
              <div
                className="h-full bg-gradient-to-r from-sky-400 to-blue-600 transition-[width] duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        {submitError && (
          <p
            role="alert"
            className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-200"
          >
            <AlertCircle className="size-4 shrink-0" />
            <span>{submitError}</span>
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <Link href="/phim18/quy-dinh" className="text-xs text-muted hover:text-fg hover:underline">
            Đọc lại Quy định nội dung bị cấm
          </Link>
          <button
            type="submit"
            disabled={uploading || !allDeclarationsChecked}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-6 text-xs font-bold text-white shadow-lg shadow-blue-600/25 transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Upload className="size-4" />
            <span>{uploading ? `Đang tải lên (${progress}%)...` : "Tải lên & Gửi duyệt"}</span>
          </button>
        </div>
      </form>
    </div>
  );
}
