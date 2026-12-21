"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";

import { useViewerSession } from "@/components/auth/ViewerSessionProvider";
import { CloseIcon } from "@/components/ui/icons";

type ReportCategory = "audio" | "subtitle" | "video" | "broken" | "other";

const REPORT_CATEGORIES: ReadonlyArray<{ id: ReportCategory; label: string }> = [
  { id: "broken", label: "Không phát được / Link hỏng" },
  { id: "video", label: "Video giật, mờ hoặc sai tập" },
  { id: "audio", label: "Lỗi âm thanh / mất tiếng" },
  { id: "subtitle", label: "Lỗi phụ đề / lệch chữ" },
  { id: "other", label: "Lỗi khác" },
];

/** Icon tam giac canh bao cho nut bao loi. */
function WarningIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      width={16}
      height={16}
      className="shrink-0"
    >
      <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </svg>
  );
}

/** Nut va hop thoai bao loi tap phim (POST /api/community/reports). */
export function ReportErrorModalButton({
  provider,
  slug,
  movieName,
  serverIndex,
  episodeName,
  compactMobile = false,
  className = "",
}: {
  provider: string;
  slug: string;
  movieName: string;
  serverIndex: number;
  episodeName: string | null;
  compactMobile?: boolean;
  className?: string;
}) {
  const { user } = useViewerSession();
  const reporterName = user?.name ?? "Khách";

  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<ReportCategory>("broken");
  const [description, setDescription] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !sending) setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, sending]);

  const handleSubmit = useCallback(
    async (e: FormEvent) => {
      e.preventDefault();
      const clean = description.trim();
      if (!clean || sending) return;
      setSending(true);
      setFeedback(null);
      try {
        const res = await fetch("/api/community/reports", {
          method: "POST",
          cache: "no-store",
          headers: { "content-type": "application/json", Accept: "application/json" },
          body: JSON.stringify({
            provider,
            slug,
            movieName,
            episodeName: episodeName ?? "",
            serverIndex,
            category,
            description: clean,
            reporterName,
          }),
        });
        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          message?: string;
        } | null;
        if (!res.ok || json?.success === false) {
          throw new Error(json?.message ?? "Gửi báo lỗi thất bại.");
        }
        setDescription("");
        setFeedback({ ok: true, text: "Đã gửi báo lỗi tới quản trị viên. Cảm ơn bạn!" });
      } catch (err) {
        setFeedback({
          ok: false,
          text: err instanceof Error ? err.message : "Gửi báo lỗi thất bại.",
        });
      } finally {
        setSending(false);
      }
    },
    [description, sending, provider, slug, movieName, episodeName, serverIndex, category, reporterName],
  );

  return (
    <>
      <button
        type="button"
        onClick={() => {
          setFeedback(null);
          setOpen(true);
        }}
        aria-label="Báo lỗi tập phim"
        title="Báo lỗi tập phim"
        className={`flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-chip text-sm font-medium text-fg transition hover:border-red-400/50 hover:bg-chip-hover ${
          compactMobile ? "h-9 px-2.5 sm:h-10 sm:px-4" : "h-9 px-4"
        } ${className}`}
      >
        <WarningIcon />
        <span className={compactMobile ? "hidden sm:inline" : ""}>Báo lỗi tập phim</span>
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Báo lỗi tập phim"
            className="fixed inset-0 z-50 grid place-items-center p-4"
          >
          <button
            type="button"
            aria-label="Đóng"
            onClick={() => !sending && setOpen(false)}
            className="fixed inset-0 bg-black/75 backdrop-blur-sm"
          />
          <form
            onSubmit={handleSubmit}
            className="relative z-10 w-full max-w-md rounded-2xl border border-border bg-surface p-5 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-fg">Báo lỗi tập phim</h2>
                <p className="mt-0.5 text-xs text-muted">
                  {movieName} · Server #{serverIndex + 1}
                  {episodeName ? ` · ${episodeName}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => !sending && setOpen(false)}
                aria-label="Đóng"
                className="grid size-8 place-items-center rounded-full text-muted hover:bg-surface-hover hover:text-fg"
              >
                <CloseIcon width={16} height={16} />
              </button>
            </div>
            <div className="mt-4 space-y-3">
              <div>
                <label htmlFor="report-category" className="block text-xs font-semibold text-fg">
                  Loại lỗi
                </label>
                <select
                  id="report-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ReportCategory)}
                  className="mt-1 h-9 w-full rounded-xl border border-border bg-canvas px-3 text-xs text-fg outline-none focus:border-brand"
                >
                  {REPORT_CATEGORIES.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="report-desc" className="block text-xs font-semibold text-fg">
                  Mô tả chi tiết
                </label>
                <textarea
                  id="report-desc"
                  rows={3}
                  maxLength={1000}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ví dụ: Phút 12:30 mất tiếng hoặc link không tải được..."
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-sm text-fg placeholder:text-muted focus:border-brand focus:outline-none"
                />
              </div>
              {feedback && (
                <p
                  role={feedback.ok ? "status" : "alert"}
                  className={`rounded-xl border px-3 py-2 text-xs ${
                    feedback.ok
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-red-500/40 bg-red-500/10 text-red-400"
                  }`}
                >
                  {feedback.text}
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => setOpen(false)}
                className="h-9 rounded-full border border-border bg-chip px-4 text-xs font-medium text-fg hover:bg-chip-hover"
              >
                Đóng
              </button>
              <button
                type="submit"
                disabled={sending || !description.trim()}
                className="h-9 rounded-full bg-brand px-5 text-xs font-bold text-brand-fg hover:opacity-90 disabled:opacity-50"
              >
                {sending ? "Đang gửi..." : "Gửi báo lỗi"}
              </button>
            </div>
          </form>
        </div>,
          document.body,
        )}
    </>
  );
}
