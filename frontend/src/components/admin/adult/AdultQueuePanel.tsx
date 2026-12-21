"use client";

import type Hls from "hls.js";
import {
  AlertTriangle,
  Check,
  Edit3,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  X,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import type { AdultVideoItem, AdultVideoStatus, AdultVideoType } from "@/lib/adult-types";

import { AdminApiError, adminFetch } from "../shared/admin-api";
import {
  approveAdultVideo,
  buildAdminAdultPreviewPlaylistUrl,
  emergencyTakedownAdultVideo,
  listAdminAdultVideosPaged,
  rejectAdultVideo,
  requestChangesAdultVideo,
  retryAdultVideoJob,
  type AdminAdultVideoPageMeta,
} from "../shared/adult-admin-api";
import { useConfirmAction } from "../shared/useConfirmAction";

interface AdultQueuePanelProps {
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

export function AdultQueuePanel({ canEdit, round, onNotify, onRefresh }: AdultQueuePanelProps) {
  const [statusFilter, setStatusFilter] = useState<AdultVideoStatus | "all">("PENDING_REVIEW");
  const [typeFilter, setTypeFilter] = useState<AdultVideoType | "all">("all");
  const [search, setSearch] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageMeta, setPageMeta] = useState<AdminAdultVideoPageMeta>({
    page: 1,
    size: 20,
    total: 0,
    totalPages: 1,
  });
  const [items, setItems] = useState<AdultVideoItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [previewOnlyFallback, setPreviewOnlyFallback] = useState(false);

  const [reasonMode, setReasonMode] = useState<"reject" | "changes" | null>(null);
  const [reasonText, setReasonText] = useState("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const confirmEmergency = useConfirmAction<string>();
  const confirmApprove = useConfirmAction<string>();

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    async function load() {
      try {
        const videoPage = await listAdminAdultVideosPaged({
          status: statusFilter,
          type: typeFilter,
          q: debouncedSearch,
          page,
          size: 20,
          signal: controller.signal,
        });
        if (cancelled) return;
        setItems(videoPage.items);
        setPageMeta(videoPage.meta);
        setSelectedId((prev) =>
          prev && videoPage.items.some((v) => String(v.id) === prev)
            ? prev
            : videoPage.items[0]
              ? String(videoPage.items[0].id)
              : null,
        );
      } catch (err) {
        if (cancelled || controller.signal.aborted) return;
        if (err instanceof DOMException && err.name === "AbortError") return;
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không tải được hàng đợi kiểm duyệt.",
        );
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [debouncedSearch, onNotify, page, round, statusFilter, typeFilter]);

  const selected = useMemo(
    () => items.find((v) => String(v.id) === selectedId) ?? null,
    [items, selectedId],
  );

  // Uu tien playlist duyet day du (review-playlist JSON -> Blob m3u8), sau do hlsMasterUrl, cuoi cung moi dung clip hover previewUrl.
  useEffect(() => {
    const videoEl = videoRef.current;
    if (!videoEl || !selected) return;

    const currentVideo = selected;
    const controller = new AbortController();
    let cancelled = false;
    let hls: Hls | null = null;
    let blobUrl: string | null = null;

    const attachSource = (src: string, isHls: boolean) => {
      if (cancelled) return;
      if (isHls) {
        if (videoEl.canPlayType("application/vnd.apple.mpegurl")) {
          videoEl.src = src;
        } else {
          void import("hls.js")
            .then(({ default: Hls }) => {
              if (cancelled) return;
              if (Hls.isSupported()) {
                hls = new Hls({
                  xhrSetup: (xhr) => {
                    xhr.withCredentials = true;
                  },
                });
                hls.loadSource(src);
                hls.attachMedia(videoEl);
              } else if (videoEl.canPlayType("application/vnd.apple.mpegurl")) {
                videoEl.src = src;
              }
            })
            .catch(() => undefined);
        }
      } else {
        videoEl.src = src;
      }
    };

    async function loadReviewStream() {
      let resolvedSrc = "";
      let isHls = false;
      let usingPreviewOnly = false;

      try {
        const res = await adminFetch<{ playlist?: string }>(
          buildAdminAdultPreviewPlaylistUrl(currentVideo.id),
          { signal: controller.signal },
        );
        const playlist = res?.playlist?.trim() ?? "";
        const hasMediaEntry = playlist
          .split(/\r?\n/)
          .some((line) => line.trim() !== "" && !line.trim().startsWith("#"));
        if (playlist.startsWith("#EXTM3U") && hasMediaEntry) {
          blobUrl = URL.createObjectURL(
            new Blob([playlist], { type: "application/vnd.apple.mpegurl" }),
          );
          resolvedSrc = blobUrl;
          isHls = true;
        }
      } catch {
        // Fallback sang hlsMasterUrl hoac previewUrl neu playlist rieng chua san sang.
      }

      if (cancelled) return;

      if (!resolvedSrc && currentVideo.hlsMasterUrl) {
        resolvedSrc = currentVideo.hlsMasterUrl;
        isHls = resolvedSrc.includes(".m3u8");
      } else if (!resolvedSrc && currentVideo.previewUrl) {
        resolvedSrc = currentVideo.previewUrl;
        isHls = resolvedSrc.includes(".m3u8");
        usingPreviewOnly = true;
      }

      setPreviewOnlyFallback(usingPreviewOnly);
      if (resolvedSrc) {
        attachSource(resolvedSrc, isHls);
      }
    }

    void loadReviewStream();

    return () => {
      cancelled = true;
      controller.abort();
      if (hls) {
        hls.destroy();
      }
      if (blobUrl) {
        URL.revokeObjectURL(blobUrl);
      }
      videoEl.pause();
      videoEl.removeAttribute("src");
      videoEl.load();
    };
  }, [selected]);

  const moveNext = useCallback(() => {
    if (items.length === 0) return;
    const idx = items.findIndex((v) => String(v.id) === selectedId);
    const next = items[(idx + 1) % items.length];
    if (next) setSelectedId(String(next.id));
  }, [items, selectedId]);

  const handleApprove = useCallback(async () => {
    if (!selected || !canEdit || busy) return;
    setBusy(true);
    try {
      await approveAdultVideo(selected.id);
      broadcastLiveConfigSync();
      onNotify("ok", `Đã duyệt video "${selected.title}".`);
      setReasonMode(null);
      setReasonText("");
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không duyệt được video.");
    } finally {
      setBusy(false);
    }
  }, [busy, canEdit, onNotify, onRefresh, selected]);

  const handleSubmitReason = useCallback(async () => {
    if (!selected || !canEdit || busy || !reasonMode) return;
    if (!reasonText.trim()) {
      onNotify("err", "Vui lòng nhập lý do rõ ràng cho Uploader.");
      return;
    }
    setBusy(true);
    try {
      if (reasonMode === "reject") {
        await rejectAdultVideo(selected.id, reasonText.trim());
        onNotify("ok", `Đã từ chối video "${selected.title}".`);
      } else {
        await requestChangesAdultVideo(selected.id, reasonText.trim());
        onNotify("ok", `Đã yêu cầu chỉnh sửa video "${selected.title}".`);
      }
      broadcastLiveConfigSync();
      setReasonMode(null);
      setReasonText("");
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Thao tác thất bại.");
    } finally {
      setBusy(false);
    }
  }, [busy, canEdit, onNotify, onRefresh, reasonMode, reasonText, selected]);

  const handleEmergencyTakedown = useCallback(() => {
    if (!selected || !canEdit || busy) return;
    confirmEmergency.armOrConfirm(String(selected.id), async () => {
      setBusy(true);
      try {
        await emergencyTakedownAdultVideo(selected.id);
        broadcastLiveConfigSync();
        onNotify("ok", `Đã gỡ khẩn cấp video "${selected.title}".`);
        onRefresh();
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không gỡ khẩn cấp được video.",
        );
      } finally {
        setBusy(false);
      }
    });
  }, [busy, canEdit, confirmEmergency, onNotify, onRefresh, selected]);

  const handleRetryJob = useCallback(async () => {
    if (!selected || !canEdit || busy) return;
    setBusy(true);
    try {
      await retryAdultVideoJob(selected.id);
      onNotify("ok", `Đã xếp hàng lại job xử lý HLS cho "${selected.title}".`);
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không chạy lại được job.");
    } finally {
      setBusy(false);
    }
  }, [busy, canEdit, onNotify, onRefresh, selected]);

  // Phim tat duyet nhanh: A (Approve), R (Reject), E (Request Changes), N (Next).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!selected) return;
      const key = event.key.toLowerCase();
      if (key === "n") {
        event.preventDefault();
        moveNext();
      } else if (key === "a" && canEdit) {
        event.preventDefault();
        const armed = confirmApprove.armOrConfirm(String(selected.id), () => handleApprove());
        if (!armed) {
          onNotify("ok", "Nhấn phím A lần nữa trong 4 giây để xác nhận duyệt & xuất bản.");
        }
      } else if (key === "r" && canEdit) {
        event.preventDefault();
        setReasonMode("reject");
      } else if (key === "e" && canEdit) {
        event.preventDefault();
        setReasonMode("changes");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canEdit, confirmApprove, handleApprove, moveNext, onNotify, selected]);

  return (
    <div className="grid gap-4 lg:grid-cols-[340px_1fr]">
      <div className="flex flex-col rounded-2xl border border-border bg-surface/80 p-4">
        <div className="space-y-2 border-b border-border pb-3">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tiêu đề, slug, SHA-256..."
            className="h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-brand"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as AdultVideoStatus | "all");
                setPage(1);
              }}
              className="h-8 rounded-lg border border-border bg-canvas px-2 text-[11px] text-fg"
            >
              <option value="PENDING_REVIEW">Chờ duyệt</option>
              <option value="PROCESSING">Đang xử lý HLS</option>
              <option value="CHANGES_REQUESTED">Chờ sửa</option>
              <option value="all">Tất cả trạng thái</option>
            </select>
            <select
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value as AdultVideoType | "all");
                setPage(1);
              }}
              className="h-8 rounded-lg border border-border bg-canvas px-2 text-[11px] text-fg"
            >
              <option value="all">Tất cả loại</option>
              <option value="REELS">Clip ngắn</option>
              <option value="MOVIE_18">Phim 18+</option>
              <option value="HENTAI">Hentai</option>
            </select>
          </div>
        </div>

        <div className="mt-3 max-h-[580px] flex-1 space-y-1.5 overflow-y-auto pr-1">
          {loading ? (
            <div className="skeleton h-32 rounded-xl" />
          ) : items.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted">Không có video nào trong hàng đợi.</p>
          ) : (
            items.map((item) => {
              const active = String(item.id) === selectedId;
              return (
                <button
                  key={String(item.id)}
                  type="button"
                  onClick={() => {
                    setSelectedId(String(item.id));
                    setReasonMode(null);
                  }}
                  className={`w-full rounded-xl border p-2.5 text-left transition ${
                    active
                      ? "border-brand bg-brand/15 text-fg"
                      : "border-border/70 bg-canvas/60 text-muted hover:border-brand/40 hover:text-fg"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="rounded bg-surface px-1.5 py-0.5 font-bold text-brand">
                      {item.type}
                    </span>
                    <span>{item.status}</span>
                  </div>
                  <p className="mt-1 truncate text-xs font-bold text-fg">{item.title}</p>
                  <p className="mt-0.5 truncate text-[10px] text-muted">
                    Uploader: {item.uploaderName || item.uploaderUserId || "Admin"}
                  </p>
                </button>
              );
            })
          )}
        </div>
        {pageMeta.totalPages > 1 && (
          <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-[11px] text-muted">
            <span>
              Trang {pageMeta.page}/{pageMeta.totalPages} ({pageMeta.total})
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={pageMeta.page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-lg border border-border bg-canvas px-2.5 py-1 font-semibold text-fg disabled:opacity-40"
              >
                Trước
              </button>
              <button
                type="button"
                disabled={pageMeta.page >= pageMeta.totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-lg border border-border bg-canvas px-2.5 py-1 font-semibold text-fg disabled:opacity-40"
              >
                Sau
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        {!selected ? (
          <div className="py-16 text-center text-xs text-muted">
            Chọn một video ở cột bên trái để xem trước và kiểm duyệt.
          </div>
        ) : (
          <>
            <div className="overflow-hidden rounded-xl border border-border bg-black">
              <video
                ref={videoRef}
                controls
                playsInline
                poster={selected.posterUrl || undefined}
                className="aspect-video w-full bg-black"
              />
            </div>
            {previewOnlyFallback && (
              <p className="rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-1.5 text-[11px] text-amber-300">
                Video chưa có playlist HLS duyệt đầy đủ — đang phát tạm clip preview ngắn.
              </p>
            )}

            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-fg">{selected.title}</h3>
                <p className="mt-0.5 text-xs text-muted">
                  ID: {selected.id} · Loại: <strong>{selected.type}</strong> · Trạng thái:{" "}
                  <strong>{selected.status}</strong> · Thời lượng: {selected.durationSec}s
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={moveNext}
                  className="inline-flex items-center gap-1 rounded-xl border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-fg hover:border-brand/50"
                >
                  <SkipForward className="size-3.5" />
                  <span>Tiếp (N)</span>
                </button>
                {canEdit && (
                  <>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRetryJob()}
                      className="inline-flex items-center gap-1 rounded-xl border border-border bg-canvas px-3 py-1.5 text-xs font-semibold text-fg hover:border-brand/50 disabled:opacity-50"
                    >
                      <RotateCcw className="size-3.5" />
                      <span>Chạy lại Job</span>
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleEmergencyTakedown}
                      className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        confirmEmergency.armedId === String(selected.id)
                          ? "border-red-500 bg-red-600 text-white"
                          : "border-red-500/40 bg-red-500/10 text-red-400 hover:bg-red-500/20"
                      }`}
                    >
                      <ShieldAlert className="size-3.5" />
                      <span>
                        {confirmEmergency.armedId === String(selected.id)
                          ? "Xác nhận gỡ ngay!"
                          : "Gỡ khẩn cấp"}
                      </span>
                    </button>
                  </>
                )}
              </div>
            </div>

            <div className="grid gap-3 rounded-xl border border-border bg-canvas/60 p-3.5 text-xs sm:grid-cols-2">
              <div>
                <p className="text-[11px] font-semibold text-muted">SHA-256 Hash</p>
                <p className="mt-0.5 break-all font-mono text-[11px] text-fg">
                  {selected.sha256Hash || "Chưa tính hash"}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-semibold text-muted">Cam kết Uploader</p>
                <p className="mt-0.5 text-fg">
                  {selected.declaration?.allParticipantsAdult &&
                  selected.declaration?.noProhibitedContent &&
                  selected.declaration?.copyrightAuthorized &&
                  selected.declaration?.legalResponsibilityAccepted
                    ? "Đã ký đủ 4 cam kết 18+ & bản quyền"
                    : "Chưa ghi nhận đủ 4 cam kết"}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-[11px] font-semibold text-muted">Mô tả</p>
                <p className="mt-0.5 text-fg">{selected.description || "(Không có mô tả)"}</p>
              </div>
            </div>

            {canEdit && (
              <div className="space-y-3 border-t border-border pt-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleApprove()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                  >
                    <Check className="size-4" />
                    <span>Duyệt & Xuất bản (A)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setReasonMode("changes")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 text-xs font-bold text-amber-300 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <Edit3 className="size-4" />
                    <span>Yêu cầu sửa (E)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setReasonMode("reject")}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 px-4 text-xs font-bold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                  >
                    <X className="size-4" />
                    <span>Từ chối (R)</span>
                  </button>
                </div>

                {reasonMode && (
                  <div className="flex flex-col gap-2 rounded-xl border border-border bg-canvas/80 p-3 sm:flex-row">
                    <input
                      type="text"
                      value={reasonText}
                      onChange={(e) => setReasonText(e.target.value)}
                      placeholder={
                        reasonMode === "reject"
                          ? "Nhập lý do từ chối..."
                          : "Nhập nội dung cần Uploader chỉnh sửa..."
                      }
                      className="h-9 flex-1 rounded-lg border border-border bg-surface px-3 text-xs text-fg outline-none focus:border-brand"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSubmitReason()}
                      className="h-9 rounded-lg bg-brand px-4 text-xs font-bold text-brand-fg"
                    >
                      Xác nhận
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReasonMode(null);
                        setReasonText("");
                      }}
                      className="h-9 rounded-lg border border-border px-3 text-xs text-muted"
                    >
                      Huỷ
                    </button>
                  </div>
                )}

                <p className="flex items-center gap-1.5 text-[11px] text-muted">
                  <AlertTriangle className="size-3.5" />
                  <span>
                    Phím tắt: A (×2) = Duyệt · E = Yêu cầu sửa · R = Từ chối · N = Video tiếp theo
                  </span>
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
