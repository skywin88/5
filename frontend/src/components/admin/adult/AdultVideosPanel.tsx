"use client";

import {
  EyeOff,
  Film,
  ImagePlus,
  PlayCircle,
  Plus,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import type {
  AdultCategory,
  AdultPreviewBackfillStatus,
  AdultVideoItem,
  AdultVideoStatus,
  AdultVideoType,
} from "@/lib/adult-types";

import { AdminApiError } from "../shared/admin-api";
import {
  bulkRegenerateAdultPreviews,
  createAdminAdultVideo,
  deleteAdminAdultVideo,
  emergencyTakedownAdultVideo,
  getAdultPreviewBackfillStatus,
  listAdminAdultCategories,
  listAdminAdultVideosPaged,
  regenerateAdultVideoPreview,
  replaceAdultVideoPoster,
  retryAdultVideoJob,
  startAdultPreviewBackfill,
  stopAdultPreviewBackfill,
  updateAdminAdultVideo,
  uploadAdultVideoPreview,
  type AdminAdultVideoPageMeta,
} from "../shared/adult-admin-api";
import { useConfirmAction } from "../shared/useConfirmAction";

function previewStatusBadgeClass(status: string): string {
  switch (status) {
    case "READY":
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
    case "PROCESSING":
      return "border-sky-500/40 bg-sky-500/15 text-sky-300 animate-pulse";
    case "QUEUED":
      return "border-amber-500/40 bg-amber-500/15 text-amber-300";
    case "FAILED":
      return "border-rose-500/40 bg-rose-500/15 text-rose-300";
    default:
      return "border-border bg-canvas text-muted";
  }
}

interface AdultVideosPanelProps {
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function AdultVideosPanel({
  canCreate,
  canEdit,
  canDelete,
  round,
  onNotify,
  onRefresh,
}: AdultVideosPanelProps) {
  const [videos, setVideos] = useState<AdultVideoItem[]>([]);
  const [pageMeta, setPageMeta] = useState<AdminAdultVideoPageMeta>({
    page: 1,
    size: 20,
    total: 0,
    totalPages: 1,
  });
  const [page, setPage] = useState(1);
  const [categories, setCategories] = useState<AdultCategory[]>([]);
  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<AdultVideoStatus | "all">("all");
  const [typeFilter, setTypeFilter] = useState<AdultVideoType | "all">("all");
  const [loading, setLoading] = useState(true);

  const [showUploadForm, setShowUploadForm] = useState(false);
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null);
  const [upType, setUpType] = useState<AdultVideoType>("HENTAI");
  const [upTitle, setUpTitle] = useState("");
  const [upDesc, setUpDesc] = useState("");
  const [upCategory, setUpCategory] = useState("hentai");
  const [upTags, setUpTags] = useState("");
  const [upAutoPublish, setUpAutoPublish] = useState(false);
  const [upVideoFile, setUpVideoFile] = useState<File | null>(null);
  const [upPosterFile, setUpPosterFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [regenBusyId, setRegenBusyId] = useState<string | null>(null);

  const [backfillStatus, setBackfillStatus] = useState<AdultPreviewBackfillStatus | null>(null);
  const [backfillOnlyMissing, setBackfillOnlyMissing] = useState(true);
  const [backfillIncludeFailed, setBackfillIncludeFailed] = useState(true);
  const [backfillBusy, setBackfillBusy] = useState(false);

  const [previewModalVideo, setPreviewModalVideo] = useState<AdultVideoItem | null>(null);
  const [manualPreviewFile, setManualPreviewFile] = useState<File | null>(null);
  const [manualPreviewObjectUrl, setManualPreviewObjectUrl] = useState<string | null>(null);
  const [manualPreviewUploading, setManualPreviewUploading] = useState(false);

  const confirmDelete = useConfirmAction<string>();
  const confirmTakedown = useConfirmAction<string>();

  const resetUploadForm = useCallback(() => {
    setEditingVideoId(null);
    setUpType("HENTAI");
    setUpTitle("");
    setUpDesc("");
    setUpCategory("hentai");
    setUpTags("");
    setUpAutoPublish(false);
    setUpVideoFile(null);
    setUpPosterFile(null);
    setUploadProgress(0);
    setUploadError(null);
  }, []);

  const openPosterReplace = useCallback((video: AdultVideoItem) => {
    setEditingVideoId(String(video.id));
    setUpType(video.type);
    setUpTitle(video.title);
    setUpDesc(video.description || "");
    setUpCategory(video.categorySlug || "hentai");
    setUpTags((video.tags ?? []).join(", "));
    setUpVideoFile(null);
    setUpPosterFile(null);
    setUploadProgress(0);
    setUploadError(null);
    setShowUploadForm(true);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [videoPage, cats, bf] = await Promise.all([
          listAdminAdultVideosPaged({ status: statusFilter, type: typeFilter, q, page, size: 20 }),
          listAdminAdultCategories().catch(() => []),
          getAdultPreviewBackfillStatus().catch(() => null),
        ]);
        if (cancelled) return;
        setVideos(videoPage.items);
        setPageMeta(videoPage.meta);
        setCategories(cats);
        if (bf) setBackfillStatus(bf);
      } catch (err) {
        if (!cancelled) {
          onNotify("err", err instanceof AdminApiError ? err.message : "Không tải được kho video 18+.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [onNotify, page, q, round, statusFilter, typeFilter]);

  useEffect(() => {
    if (!backfillStatus?.running) return;
    const timer = window.setInterval(async () => {
      try {
        const st = await getAdultPreviewBackfillStatus();
        setBackfillStatus(st);
        if (!st.running) {
          onRefresh();
        }
      } catch {
        // Bo qua loi tam thoi khi poll backfill.
      }
    }, 2500);
    return () => window.clearInterval(timer);
  }, [backfillStatus?.running, onRefresh]);

  useEffect(() => {
    if (!manualPreviewObjectUrl) return;
    return () => {
      URL.revokeObjectURL(manualPreviewObjectUrl);
    };
  }, [manualPreviewObjectUrl]);

  const handleSelectManualPreviewFile = useCallback((file: File | null) => {
    setManualPreviewFile(file);
    setManualPreviewObjectUrl(file ? URL.createObjectURL(file) : null);
  }, []);

  const allVideoIds = useMemo(() => videos.map((v) => String(v.id)), [videos]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const allSelected =
    allVideoIds.length > 0 && allVideoIds.every((id) => selectedIdSet.has(id));

  const toggleSelectAll = useCallback(() => {
    setSelectedIds((prev) => (prev.length === allVideoIds.length ? [] : allVideoIds));
  }, [allVideoIds]);

  const toggleSelectRow = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  }, []);

  const handleRegeneratePreview = useCallback(
    async (video: AdultVideoItem) => {
      if (!canEdit || regenBusyId) return;
      const idKey = String(video.id);
      setRegenBusyId(idKey);
      try {
        await regenerateAdultVideoPreview(video.id);
        setVideos((prev) =>
          prev.map((item) =>
            String(item.id) === idKey ? { ...item, previewStatus: "QUEUED" } : item,
          ),
        );
        onNotify("ok", `Đã xếp hàng tạo lại preview cho "${video.title}".`);
        broadcastLiveConfigSync();
        onRefresh();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không thể tạo lại preview.",
        );
      } finally {
        setRegenBusyId(null);
      }
    },
    [canEdit, onNotify, onRefresh, regenBusyId],
  );

  const handleBulkRegenerate = useCallback(async () => {
    if (!canEdit || bulkBusy || selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await bulkRegenerateAdultPreviews(selectedIds);
      onNotify(
        "ok",
        res?.message || `Đã xếp hàng tạo lại preview cho ${selectedIds.length} video.`,
      );
      setSelectedIds([]);
      broadcastLiveConfigSync();
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không thể tạo preview hàng loạt.",
      );
    } finally {
      setBulkBusy(false);
    }
  }, [bulkBusy, canEdit, onNotify, onRefresh, selectedIds]);

  const handleStartBackfill = useCallback(async () => {
    if (!canEdit || backfillBusy) return;
    setBackfillBusy(true);
    try {
      const st = await startAdultPreviewBackfill({
        onlyMissing: backfillOnlyMissing,
        includeFailed: backfillIncludeFailed,
      });
      setBackfillStatus(st);
      onNotify("ok", "Đã khởi chạy Backfill tạo preview hàng loạt.");
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không khởi chạy được Backfill.",
      );
    } finally {
      setBackfillBusy(false);
    }
  }, [backfillBusy, backfillIncludeFailed, backfillOnlyMissing, canEdit, onNotify]);

  const handleStopBackfill = useCallback(async () => {
    if (!canEdit || backfillBusy) return;
    setBackfillBusy(true);
    try {
      const st = await stopAdultPreviewBackfill();
      setBackfillStatus(st);
      onNotify("ok", "Đã gửi lệnh dừng Backfill.");
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không dừng được Backfill.",
      );
    } finally {
      setBackfillBusy(false);
    }
  }, [backfillBusy, canEdit, onNotify, onRefresh]);

  const closePreviewModal = useCallback(() => {
    setPreviewModalVideo(null);
    handleSelectManualPreviewFile(null);
  }, [handleSelectManualPreviewFile]);

  const handleManualPreviewUpload = useCallback(async () => {
    if (!canEdit || !previewModalVideo || !manualPreviewFile || manualPreviewUploading) return;
    setManualPreviewUploading(true);
    try {
      const updated = await uploadAdultVideoPreview(previewModalVideo.id, manualPreviewFile);
      const targetId = String(previewModalVideo.id);
      setVideos((prev) =>
        prev.map((item) => (String(item.id) === targetId ? { ...item, ...updated } : item)),
      );
      setPreviewModalVideo((prev) => (prev ? { ...prev, ...updated } : prev));
      handleSelectManualPreviewFile(null);
      onNotify("ok", `Đã tải lên clip preview cho "${previewModalVideo.title}".`);
      broadcastLiveConfigSync();
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Tải lên clip preview thất bại.",
      );
    } finally {
      setManualPreviewUploading(false);
    }
  }, [canEdit, handleSelectManualPreviewFile, manualPreviewFile, manualPreviewUploading, onNotify, onRefresh, previewModalVideo]);

  const handleAdminUpload = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if ((editingVideoId ? !canEdit : !canCreate) || uploading) return;
      setUploadError(null);

      if (!upTitle.trim()) {
        const msg = "Vui lòng nhập tiêu đề video.";
        setUploadError(msg);
        onNotify("err", msg);
        return;
      }

      if (!editingVideoId && !upVideoFile && !upPosterFile) {
        const msg = "Vui lòng chọn tệp video hoặc ảnh poster để tải lên.";
        setUploadError(msg);
        onNotify("err", msg);
        return;
      }

      // Khi sua video khong kem file video moi: PATCH metadata va dung endpoint doi poster rieng.
      if (editingVideoId && !upVideoFile) {
        setUploading(true);
        try {
          if (upPosterFile) {
            await replaceAdultVideoPoster(editingVideoId, upPosterFile);
          }
          await updateAdminAdultVideo(editingVideoId, {
            title: upTitle.trim(),
            description: upDesc.trim(),
            type: upType,
            categorySlug: upCategory,
            tags: upTags
              .split(",")
              .map((t) => t.trim())
              .filter(Boolean),
          });
          broadcastLiveConfigSync();
          onNotify(
            "ok",
            upPosterFile
              ? `Đã cập nhật poster và thông tin "${upTitle.trim()}".`
              : `Đã cập nhật thông tin "${upTitle.trim()}".`,
          );
          resetUploadForm();
          setShowUploadForm(false);
          onRefresh();
        } catch (err) {
          const msg = err instanceof AdminApiError ? err.message : "Cập nhật thông tin thất bại.";
          setUploadError(msg);
          onNotify("err", msg);
        } finally {
          setUploading(false);
        }
        return;
      }

      setUploading(true);
      setUploadProgress(0);
      try {
        const fd = new FormData();
        if (editingVideoId) fd.append("videoId", editingVideoId);
        fd.append("type", upType);
        fd.append("title", upTitle.trim());
        fd.append("description", upDesc.trim());
        fd.append("categorySlug", upCategory);
        fd.append("tags", upTags);
        fd.append("autoPublish", upAutoPublish ? "true" : "false");
        if (upVideoFile) fd.append("video", upVideoFile);
        if (upPosterFile) fd.append("poster", upPosterFile);

        await createAdminAdultVideo(fd, {
          onProgress: (pct) => setUploadProgress(pct),
        });

        const okMsg = editingVideoId
          ? `Đã cập nhật media cho "${upTitle.trim()}".`
          : `Đã tải lên ${upType} "${upTitle.trim()}".`;
        broadcastLiveConfigSync();
        onNotify("ok", okMsg);
        resetUploadForm();
        setShowUploadForm(false);
        onRefresh();
      } catch (err) {
        const msg =
          err instanceof AdminApiError
            ? err.details.length > 0
              ? `${err.message} (${err.details.join("; ")})`
              : err.message
            : "Tải lên thất bại. Vui lòng thử lại.";
        setUploadError(msg);
        onNotify("err", msg);
      } finally {
        setUploading(false);
      }
    },
    [
      canCreate,
      canEdit,
      editingVideoId,
      onNotify,
      onRefresh,
      resetUploadForm,
      upAutoPublish,
      upCategory,
      upDesc,
      upPosterFile,
      upTags,
      upTitle,
      upType,
      upVideoFile,
      uploading,
    ],
  );

  const handlePublishVideo = useCallback(
    async (video: AdultVideoItem) => {
      if (!canEdit) return;
      try {
        await updateAdminAdultVideo(video.id, { status: "PUBLISHED" });
        broadcastLiveConfigSync();
        onNotify("ok", `Đã cập nhật và đăng video "${video.title}".`);
        onRefresh();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không thể đăng video lúc này.",
        );
      }
    },
    [canEdit, onNotify, onRefresh],
  );

  const toggleHide = useCallback(
    async (video: AdultVideoItem) => {
      if (!canEdit) return;
      const nextStatus: AdultVideoStatus = video.status === "HIDDEN" ? "PUBLISHED" : "HIDDEN";
      try {
        await updateAdminAdultVideo(video.id, { status: nextStatus });
        broadcastLiveConfigSync();
        onNotify("ok", `Đã chuyển trạng thái "${video.title}" sang ${nextStatus}.`);
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không cập nhật được video.");
      }
    },
    [canEdit, onNotify, onRefresh],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Tìm theo tên, slug, uploader..."
            className="h-9 w-56 rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-brand"
          />
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value as AdultVideoType | "all");
              setPage(1);
            }}
            className="h-9 rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
          >
            <option value="all">Mọi loại (Reels / Phim / Hentai)</option>
            <option value="REELS">Reels (REELS)</option>
            <option value="MOVIE_18">Phim 18+ (MOVIE_18)</option>
            <option value="HENTAI">Hentai (HENTAI)</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as AdultVideoStatus | "all");
              setPage(1);
            }}
            className="h-9 rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="PUBLISHED">PUBLISHED</option>
            <option value="PENDING_REVIEW">PENDING_REVIEW</option>
            <option value="PROCESSING">PROCESSING</option>
            <option value="CHANGES_REQUESTED">CHANGES_REQUESTED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="HIDDEN">HIDDEN</option>
          </select>
        </div>

        {canCreate && (
          <button
            type="button"
            onClick={() => {
              if (showUploadForm) {
                setShowUploadForm(false);
                resetUploadForm();
              } else {
                resetUploadForm();
                setShowUploadForm(true);
              }
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-brand px-4 text-xs font-bold text-brand-fg shadow-sm hover:brightness-110"
          >
            <Plus className="size-3.5" />
            <span>Tự đăng video (bao gồm Hentai)</span>
          </button>
        )}
      </div>

      {pageMeta.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>
            Trang {pageMeta.page} / {pageMeta.totalPages} · Tổng {pageMeta.total} video
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pageMeta.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="motion-btn rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={pageMeta.page >= pageMeta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="motion-btn rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
            >
              Trang sau
            </button>
          </div>
        </div>
      )}

      {/* Banner Backfill & Tac vu chon nhieu Preview */}
      {canEdit && (
        <div className="motion-fade-up space-y-3 rounded-2xl border border-sky-500/30 bg-surface/85 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-bold text-fg">
                Tạo Preview hàng loạt (Backfill FFmpeg + R2)
              </h3>
              <p className="mt-0.5 text-[11px] text-muted">
                Sinh clip xem trước nhẹ (.mp4 / .webm) lưu R2 với Cache-Control immutable cho kho video 18+.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-1.5 text-[11px] text-fg">
                <input
                  type="checkbox"
                  checked={backfillOnlyMissing}
                  onChange={(e) => setBackfillOnlyMissing(e.target.checked)}
                  disabled={Boolean(backfillStatus?.running)}
                  className="size-3.5 accent-sky-500"
                />
                <span>Chỉ video chưa có preview</span>
              </label>

              <label className="inline-flex items-center gap-1.5 text-[11px] text-fg">
                <input
                  type="checkbox"
                  checked={backfillIncludeFailed}
                  onChange={(e) => setBackfillIncludeFailed(e.target.checked)}
                  disabled={Boolean(backfillStatus?.running)}
                  className="size-3.5 accent-amber-500"
                />
                <span>Thử lại video FAILED</span>
              </label>

              {backfillStatus?.running ? (
                <button
                  type="button"
                  disabled={backfillBusy}
                  onClick={() => void handleStopBackfill()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  <Square className="size-3.5 fill-white" />
                  <span>Dừng Backfill</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={backfillBusy}
                  onClick={() => void handleStartBackfill()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-sky-600 px-3.5 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
                >
                  <PlayCircle className="size-3.5" />
                  <span>Backfill toàn bộ</span>
                </button>
              )}
            </div>
          </div>

          {backfillStatus &&
            (backfillStatus.running ||
              backfillStatus.enqueuedCount > 0 ||
              backfillStatus.processedLocallyCount > 0 ||
              backfillStatus.totalCandidates > 0 ||
              Boolean(backfillStatus.lastSummary)) && (
              <div className="space-y-1.5 rounded-xl border border-border bg-canvas/70 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-sky-300">
                    {backfillStatus.running ? "Đang chạy Backfill..." : "Trạng thái Backfill gần nhất"}
                    {backfillStatus.lastSummary ? ` · ${backfillStatus.lastSummary}` : ""}
                  </span>
                  <span className="font-mono text-muted">
                    Ứng viên: {backfillStatus.totalCandidates} · Xếp hàng:{" "}
                    <strong className="text-sky-300">{backfillStatus.enqueuedCount}</strong> · Cục bộ:{" "}
                    <strong className="text-emerald-400">
                      {backfillStatus.processedLocallyCount}
                    </strong>{" "}
                    · Lỗi: <strong className="text-rose-400">{backfillStatus.failedCount}</strong> · Bỏ qua:{" "}
                    {backfillStatus.skippedM3u8Count + backfillStatus.skippedNoSourceCount}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 to-emerald-400 transition-[width] duration-300"
                    style={{
                      width: `${
                        backfillStatus.enqueuedCount > 0
                          ? Math.min(
                              100,
                              Math.round(
                                ((backfillStatus.processedLocallyCount + backfillStatus.failedCount) /
                                  backfillStatus.enqueuedCount) *
                                  100,
                              ),
                            )
                          : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            )}

          {videos.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
              <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-fg">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={toggleSelectAll}
                  className="size-4 accent-sky-500"
                />
                <span>Chọn tất cả ({videos.length} video)</span>
              </label>

              {selectedIds.length > 0 && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkRegenerate()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-sky-400/40 bg-sky-500/15 px-3 text-xs font-bold text-sky-300 hover:bg-sky-500/25 disabled:opacity-50"
                >
                  <Film className="size-3.5" />
                  <span>
                    {bulkBusy
                      ? "Đang xếp hàng..."
                      : `Tạo preview cho mục đã chọn (${selectedIds.length})`}
                  </span>
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {showUploadForm && (editingVideoId ? canEdit : canCreate) && (
        <form
          onSubmit={handleAdminUpload}
          className="space-y-4 rounded-2xl border border-brand/30 bg-surface/90 p-5"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-fg">
                {editingVideoId
                  ? `Thay poster / cập nhật media (ID: ${editingVideoId})`
                  : "Admin Tự đăng Video (Hỗ trợ Hentai / Phim 18+ / Reels)"}
              </h3>
              <p className="mt-0.5 text-[11px] text-muted">
                Có thể tải lên cả video + ảnh poster, hoặc chỉ chọn ảnh poster để thay ảnh bìa.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setShowUploadForm(false);
                resetUploadForm();
              }}
              className="text-xs text-muted hover:text-fg"
            >
              Đóng
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">Loại video</label>
              <select
                value={upType}
                onChange={(e) => setUpType(e.target.value as AdultVideoType)}
                className="h-9 w-full rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
              >
                <option value="HENTAI">Hentai (Chỉ Admin)</option>
                <option value="MOVIE_18">Phim 18+</option>
                <option value="REELS">Reels</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">Thể loại</label>
              <select
                value={upCategory}
                onChange={(e) => setUpCategory(e.target.value)}
                className="h-9 w-full rounded-xl border border-border bg-canvas px-2.5 text-xs text-fg"
              >
                {categories.length === 0 ? (
                  <option value="hentai">Hentai</option>
                ) : (
                  categories.map((c) => (
                    <option key={c.slug} value={c.slug}>
                      {c.name}
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Thẻ (phân tách bằng dấu phẩy)
              </label>
              <input
                type="text"
                value={upTags}
                onChange={(e) => setUpTags(e.target.value)}
                className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">Tiêu đề *</label>
              <input
                type="text"
                required
                value={upTitle}
                onChange={(e) => setUpTitle(e.target.value)}
                className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">Mô tả</label>
              <input
                type="text"
                value={upDesc}
                onChange={(e) => setUpDesc(e.target.value)}
                className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Tệp video {editingVideoId ? "(để trống nếu chỉ đổi poster)" : "(MP4 / WebM / MOV)"}
              </label>
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) => {
                  setUpVideoFile(e.target.files?.[0] ?? null);
                  setUploadError(null);
                }}
                className="w-full text-xs text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-chip file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-fg"
              />
              {upVideoFile && (
                <p className="mt-1 text-[11px] text-sky-400">
                  Video: {upVideoFile.name} ({(upVideoFile.size / (1024 * 1024)).toFixed(1)} MB)
                </p>
              )}
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-muted">
                Ảnh poster (JPG / PNG / WebP)
              </label>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  setUpPosterFile(e.target.files?.[0] ?? null);
                  setUploadError(null);
                }}
                className="w-full text-xs text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-chip file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-fg"
              />
              {upPosterFile && (
                <p className="mt-1 text-[11px] text-emerald-400">
                  Poster: {upPosterFile.name} ({Math.round(upPosterFile.size / 1024)} KB)
                </p>
              )}
            </div>
          </div>

          {uploading && (
            <div className="space-y-1.5 rounded-xl border border-sky-400/30 bg-sky-500/10 p-3">
              <div className="flex items-center justify-between text-xs font-semibold text-sky-300">
                <span className="inline-flex items-center gap-1.5">
                  <UploadCloud className="size-4 animate-bounce" />
                  <span>
                    {uploadProgress >= 100
                      ? "Đang xử lý & lưu trên máy chủ..."
                      : `Đang tải lên (${uploadProgress}%)`}
                  </span>
                </span>
                <span className="font-mono">{uploadProgress}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-blue-600 transition-[width] duration-150"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          )}

          {uploadError && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-300"
            >
              {uploadError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-fg">
              <input
                type="checkbox"
                checked={upAutoPublish}
                onChange={(e) => setUpAutoPublish(e.target.checked)}
                className="size-4 accent-sky-500"
              />
              <span>Xuất bản ngay sau khi chuyển mã HLS xong</span>
            </label>
            <button
              type="submit"
              disabled={uploading}
              className="h-9 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 px-5 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:brightness-110 disabled:opacity-50"
            >
              {uploading
                ? `Đang tải lên (${uploadProgress}%)...`
                : editingVideoId
                  ? "Lưu & Tải ảnh/video"
                  : "Đăng video"}
            </button>
          </div>
        </form>
      )}

      <div className="overflow-hidden rounded-2xl border border-border bg-surface/80">
        {loading ? (
          <div className="skeleton m-4 h-36 rounded-xl" />
        ) : videos.length === 0 ? (
          <p className="p-8 text-center text-xs text-muted">Không có video nào khớp bộ lọc.</p>
        ) : (
          <div className="divide-y divide-border">
            {videos.map((v) => {
              const idKey = String(v.id);
              const previewStatus = (v.previewStatus || "NONE").toUpperCase();
              const isSelected = selectedIdSet.has(idKey);
              return (
                <div
                  key={idKey}
                  className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {canEdit && (
                      <input
                        type="checkbox"
                        aria-label={`Chọn video ${v.title}`}
                        checked={isSelected}
                        onChange={() => toggleSelectRow(idKey)}
                        className="mt-1 size-4 shrink-0 accent-sky-500"
                      />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-brand/15 px-1.5 py-0.5 text-[10px] font-bold text-brand">
                          {v.type}
                        </span>
                        <span className="rounded border border-border px-1.5 py-0.5 text-[10px] font-semibold text-muted">
                          {v.status}
                        </span>
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${previewStatusBadgeClass(previewStatus)}`}
                        >
                          Preview: {previewStatus}
                          {previewStatus === "READY" && v.previewDurationMs
                            ? ` (${(v.previewDurationMs / 1000).toFixed(1)}s)`
                            : ""}
                        </span>
                        <h4 className="truncate text-sm font-bold text-fg">{v.title}</h4>
                      </div>
                      <p className="text-[11px] text-muted">
                        Slug: {v.slug} · Lượt xem: {v.viewCount} · Uploader:{" "}
                        {v.uploaderName || v.uploaderUserId || "Admin"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          disabled={regenBusyId === idKey}
                          onClick={() => void handleRegeneratePreview(v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                        >
                          <Film className="size-3.5" />
                          <span>{regenBusyId === idKey ? "Đang gửi..." : "Tạo lại preview"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            handleSelectManualPreviewFile(null);
                            setPreviewModalVideo(v);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-fg hover:border-sky-400/50"
                        >
                          <UploadCloud className="size-3.5" />
                          <span>Preview thủ công</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openPosterReplace(v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20"
                        >
                          <ImagePlus className="size-3.5" />
                          <span>Đổi poster</span>
                        </button>
                        {(v.status === "PENDING_REVIEW" ||
                          (v.status as string) === "READY_TO_PUBLISH" ||
                          v.status === "CHANGES_REQUESTED" ||
                          v.status === "DRAFT") && (
                          <button
                            type="button"
                            onClick={() => void handlePublishVideo(v)}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/50 bg-sky-500/20 px-2.5 py-1.5 text-[11px] font-bold text-sky-200 hover:bg-sky-500/30"
                          >
                            <UploadCloud className="size-3.5" />
                            <span>Cập nhật / Đăng</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void toggleHide(v)}
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-fg hover:border-brand/40"
                        >
                          <EyeOff className="size-3.5" />
                          <span>{v.status === "HIDDEN" ? "Hiện lại" : "Ẩn"}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void retryAdultVideoJob(v.id)
                              .then(() => {
                                broadcastLiveConfigSync();
                                onNotify("ok", `Đã chạy lại job cho "${v.title}".`);
                                onRefresh();
                              })
                              .catch((err) =>
                                onNotify(
                                  "err",
                                  err instanceof AdminApiError
                                    ? err.message
                                    : "Không chạy lại được job.",
                                ),
                              )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-border bg-canvas px-2.5 py-1.5 text-[11px] font-semibold text-fg hover:border-brand/40"
                        >
                          <RotateCcw className="size-3.5" />
                          <span>Retry</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            confirmTakedown.armOrConfirm(idKey, async () => {
                              try {
                                await emergencyTakedownAdultVideo(v.id);
                                broadcastLiveConfigSync();
                                onNotify("ok", `Đã gỡ khẩn cấp "${v.title}".`);
                                onRefresh();
                              } catch (err) {
                                onNotify(
                                  "err",
                                  err instanceof AdminApiError
                                    ? err.message
                                    : "Không gỡ khẩn cấp được video.",
                                );
                              }
                            })
                          }
                          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                            confirmTakedown.armedId === idKey
                              ? "border-red-500 bg-red-600 text-white"
                              : "border-red-500/40 text-red-400"
                          }`}
                        >
                          <ShieldAlert className="size-3.5" />
                          <span>
                            {confirmTakedown.armedId === idKey ? "Xác nhận gỡ?" : "Gỡ khẩn cấp"}
                          </span>
                        </button>
                      </>
                    )}
                    {canDelete && (
                      <button
                        type="button"
                        onClick={() =>
                          confirmDelete.armOrConfirm(idKey, async () => {
                            try {
                              await deleteAdminAdultVideo(v.id);
                              broadcastLiveConfigSync();
                              onNotify("ok", `Đã xoá video "${v.title}".`);
                              onRefresh();
                            } catch (err) {
                              onNotify(
                                "err",
                                err instanceof AdminApiError
                                  ? err.message
                                  : "Không xoá được video.",
                              );
                            }
                          })
                        }
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold ${
                          confirmDelete.armedId === idKey
                            ? "border-rose-500 bg-rose-600 text-white"
                            : "border-border text-rose-400 hover:border-rose-500/40"
                        }`}
                      >
                        <Trash2 className="size-3.5" />
                        <span>{confirmDelete.armedId === idKey ? "Xoá vĩnh viễn?" : "Xoá"}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {pageMeta.totalPages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>
            Trang {pageMeta.page} / {pageMeta.totalPages} · Tổng {pageMeta.total} video
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={pageMeta.page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="motion-btn rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
            >
              Trang trước
            </button>
            <button
              type="button"
              disabled={pageMeta.page >= pageMeta.totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="motion-btn rounded-full border border-border bg-surface px-3.5 py-1.5 font-semibold text-fg disabled:opacity-40"
            >
              Trang sau
            </button>
          </div>
        </div>
      )}

      {previewModalVideo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Quản lý Preview ${previewModalVideo.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg space-y-4 rounded-2xl border border-border bg-surface p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-sm font-bold text-fg">
                  Tải &amp; Kiểm tra Clip Preview thủ công
                </h3>
                <p className="mt-0.5 truncate text-[11px] text-muted">
                  {previewModalVideo.title} · Trạng thái:{" "}
                  {(previewModalVideo.previewStatus || "NONE").toUpperCase()}
                </p>
              </div>
              <button
                type="button"
                onClick={closePreviewModal}
                aria-label="Đóng hộp thoại preview"
                className="rounded-lg border border-border bg-canvas p-1.5 text-muted hover:text-fg"
              >
                <X className="size-4" />
              </button>
            </div>

            {(() => {
              const previewSrc =
                manualPreviewObjectUrl ||
                (previewModalVideo.previewStatus === "READY"
                  ? previewModalVideo.previewUrl
                  : "") ||
                "";
              return previewSrc ? (
                <video
                  key={previewSrc}
                  src={previewSrc}
                  controls
                  muted
                  playsInline
                  loop
                  className="aspect-video w-full rounded-xl border border-border bg-black object-contain"
                />
              ) : (
                <div className="grid aspect-video w-full place-items-center rounded-xl border border-dashed border-border bg-canvas/70 text-xs text-muted">
                  Chưa có clip preview. Hãy chọn tệp .mp4 hoặc .webm bên dưới để xem trước &amp; tải lên.
                </div>
              );
            })()}

            <div className="space-y-2">
              <label className="block text-[11px] font-semibold text-muted">
                Chọn clip preview (.mp4 hoặc .webm)
              </label>
              <input
                type="file"
                accept="video/mp4,video/webm,.mp4,.webm"
                onChange={(e) => handleSelectManualPreviewFile(e.target.files?.[0] ?? null)}
                className="w-full text-xs text-muted file:mr-2 file:rounded-lg file:border-0 file:bg-chip file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-fg"
              />
              {manualPreviewFile && (
                <p className="text-[11px] text-sky-400">
                  Đã chọn: {manualPreviewFile.name} ({Math.round(manualPreviewFile.size / 1024)} KB)
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closePreviewModal}
                className="h-9 rounded-xl border border-border bg-canvas px-4 text-xs font-semibold text-fg"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={!manualPreviewFile || manualPreviewUploading}
                onClick={() => void handleManualPreviewUpload()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-sky-600 px-4 text-xs font-bold text-white hover:bg-sky-500 disabled:opacity-50"
              >
                <UploadCloud className="size-3.5" />
                <span>
                  {manualPreviewUploading ? "Đang tải lên..." : "Tải lên clip preview"}
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
