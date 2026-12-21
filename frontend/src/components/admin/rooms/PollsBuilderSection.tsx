"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { CloseIcon, TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import {
  createCommunityPoll,
  deleteCommunityPoll,
  listCommunityPolls,
  toggleCommunityPoll,
} from "../shared/community-api";
import type { PollItem, PollPlacement } from "../shared/community-types";

interface PollsBuilderSectionProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

const PLACEMENT_LABELS: Record<string, string> = {
  all: "Toàn trang",
  home: "Trang chủ",
  watch: "Trang xem phim",
};

export function PollsBuilderSection({
  user,
  round,
  onNotify,
  onRefresh,
}: PollsBuilderSectionProps) {
  const [polls, setPolls] = useState<PollItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  const [placement, setPlacement] = useState<PollPlacement>("all");
  const [active, setActive] = useState(true);
  const [options, setOptions] = useState<string[]>(["", ""]);
  const [creating, setCreating] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const canCreate = hasAdminPerm(user, "rooms", "create");
  const canEdit = hasAdminPerm(user, "rooms", "edit");
  const canDelete = hasAdminPerm(user, "rooms", "delete");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const list = await listCommunityPolls();
        if (cancelled) return;
        setPolls(list);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Không tải được danh sách bình chọn.");
        }
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const updateOption = useCallback((index: number, value: string) => {
    setOptions((prev) => prev.map((item, idx) => (idx === index ? value : item)));
  }, []);

  const addOptionSlot = useCallback(() => {
    setOptions((prev) => (prev.length >= 8 ? prev : [...prev, ""]));
  }, []);

  const removeOptionSlot = useCallback((index: number) => {
    setOptions((prev) => (prev.length <= 2 ? prev : prev.filter((_, idx) => idx !== index)));
  }, []);

  const handleCreatePoll = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreate || creating) return;
      const cleanQuestion = question.trim();
      const cleanOptions = options.map((opt) => opt.trim()).filter(Boolean);
      if (!cleanQuestion) {
        onNotify("err", "Vui lòng nhập câu hỏi bình chọn.");
        return;
      }
      if (cleanOptions.length < 2) {
        onNotify("err", "Cần ít nhất 2 lựa chọn hợp lệ.");
        return;
      }

      setCreating(true);
      try {
        const created = await createCommunityPoll({
          question: cleanQuestion,
          placement,
          options: cleanOptions,
          active,
        });
        setPolls((prev) => [created, ...(prev ?? [])]);
        setQuestion("");
        setOptions(["", ""]);
        setPlacement("all");
        setActive(true);
        onNotify("ok", "Đã tạo bình chọn cộng đồng mới.");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không tạo được bình chọn.");
      } finally {
        setCreating(false);
      }
    },
    [active, canCreate, creating, onNotify, onRefresh, options, placement, question],
  );

  const handleToggle = useCallback(
    async (pollId: string) => {
      if (!canEdit || busyId) return;
      setBusyId(pollId);
      try {
        const updated = await toggleCommunityPoll(pollId);
        setPolls((prev) => (prev ?? []).map((p) => (p.id === pollId ? updated : p)));
        onNotify(
          "ok",
          updated.active ? "Đã bật hiển thị bình chọn." : "Đã tạm ẩn bình chọn.",
        );
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không đổi được trạng thái.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, onNotify],
  );

  const handleDelete = useCallback(
    async (pollId: string) => {
      if (!canDelete || busyId) return;
      if (confirmDeleteId !== pollId) {
        setConfirmDeleteId(pollId);
        return;
      }
      setBusyId(pollId);
      try {
        await deleteCommunityPoll(pollId);
        setPolls((prev) => (prev ?? []).filter((p) => p.id !== pollId));
        setConfirmDeleteId(null);
        onNotify("ok", "Đã xoá bình chọn.");
        onRefresh();
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được bình chọn.");
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canDelete, confirmDeleteId, onNotify, onRefresh],
  );

  return (
    <div className="grid gap-6 text-xs lg:grid-cols-[380px_1fr]">
      <form
        onSubmit={handleCreatePoll}
        className="h-fit space-y-4 rounded-2xl border border-border bg-surface/85 p-5"
      >
        <div>
          <h3 className="text-sm font-bold text-fg">Tạo Thăm dò / Bình chọn mới</h3>
          <p className="mt-0.5 text-muted">
            Thu thập ý kiến người xem trực tiếp trên Trang chủ hoặc Trang xem phim.
          </p>
        </div>

        {!canCreate ? (
          <p className="rounded-xl border border-border bg-canvas/50 p-3 text-muted">
            Tài khoản hiện tại không có quyền tạo bình chọn mới (`rooms:create`).
          </p>
        ) : (
          <>
            <label className="block">
              <span className="font-medium text-muted">Câu hỏi bình chọn</span>
              <input
                required
                maxLength={200}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Cuối tuần này bạn muốn xem tuyển tập nào?"
                className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
              />
            </label>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
              <label className="block">
                <span className="font-medium text-muted">Vị trí hiển thị</span>
                <select
                  value={placement}
                  onChange={(e) => setPlacement(e.target.value as PollPlacement)}
                  className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                >
                  <option value="all">Tất cả (Trang chủ & Xem phim)</option>
                  <option value="home">Trang chủ (home)</option>
                  <option value="watch">Trang xem phim (watch)</option>
                </select>
              </label>

              <label className="flex items-center gap-2 font-semibold text-fg">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                />
                <span>Kích hoạt hiển thị ngay sau khi tạo</span>
              </label>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium text-muted">Các lựa chọn ({options.length}/8)</span>
                {options.length < 8 && (
                  <button
                    type="button"
                    onClick={addOptionSlot}
                    className="rounded-full border border-border bg-canvas px-2.5 py-1 text-[11px] font-semibold text-brand hover:border-brand/50"
                  >
                    + Thêm lựa chọn
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {options.map((opt, idx) => (
                  <div key={idx} className="flex items-center gap-1.5">
                    <input
                      value={opt}
                      maxLength={100}
                      onChange={(e) => updateOption(idx, e.target.value)}
                      placeholder={`Lựa chọn ${idx + 1}`}
                      className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
                    />
                    {options.length > 2 && (
                      <button
                        type="button"
                        aria-label={`Xoá lựa chọn ${idx + 1}`}
                        onClick={() => removeOptionSlot(idx)}
                        className="grid size-8 shrink-0 place-items-center rounded-xl border border-border bg-canvas text-muted hover:text-red-400"
                      >
                        <CloseIcon width={13} height={13} />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full rounded-full bg-brand px-4 py-2.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
            >
              {creating ? "Đang tạo…" : "Đăng bình chọn"}
            </button>
          </>
        )}
      </form>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-fg">
            Danh sách Bình chọn ({polls?.length ?? 0})
          </h3>
        </div>

        {error ? (
          <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
            {error}
          </p>
        ) : !polls ? (
          <div className="skeleton h-48 rounded-2xl" />
        ) : polls.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center text-muted">
            Chưa có cuộc thăm dò nào được tạo.
          </div>
        ) : (
          <div className="space-y-3">
            {polls.map((poll) => {
              const totalVotes =
                poll.totalVotes ??
                poll.options.reduce((sum, opt) => sum + (opt.votes ?? opt.count ?? 0), 0);
              const isBusy = busyId === poll.id;

              return (
                <article
                  key={poll.id}
                  className="space-y-3 rounded-2xl border border-border bg-surface/85 p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            poll.active
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-chip text-muted"
                          }`}
                        >
                          {poll.active ? "Đang mở" : "Đang tắt"}
                        </span>
                        <span className="rounded-full bg-brand/15 px-2.5 py-0.5 text-[10px] font-bold text-brand">
                          {PLACEMENT_LABELS[poll.placement] ?? poll.placement}
                        </span>
                        <span className="text-[11px] text-muted">
                          {totalVotes} lượt bình chọn ·{" "}
                          <span suppressHydrationWarning>
                            {relativeTime(poll.createdAt) ?? poll.createdAt}
                          </span>
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-fg">{poll.question}</h4>
                    </div>

                    <div className="flex items-center gap-1.5">
                      {canEdit && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggle(poll.id)}
                          className={`rounded-full px-3 py-1 text-[11px] font-bold transition disabled:opacity-45 ${
                            poll.active
                              ? "border border-border bg-canvas text-fg hover:border-amber-500/50"
                              : "bg-brand text-brand-fg hover:brightness-110"
                          }`}
                        >
                          {poll.active ? "Tạm tắt" : "Bật lại"}
                        </button>
                      )}
                      {canDelete && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onMouseLeave={() => setConfirmDeleteId(null)}
                          onClick={() => void handleDelete(poll.id)}
                          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-45 ${
                            confirmDeleteId === poll.id
                              ? "bg-red-600 text-white"
                              : "border border-border bg-canvas text-muted hover:border-red-500/40 hover:text-red-400"
                          }`}
                        >
                          <TrashIcon width={12} height={12} />
                          <span>{confirmDeleteId === poll.id ? "Xoá?" : "Xoá"}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="space-y-2">
                    {poll.options.map((opt) => {
                      const label = opt.label ?? opt.text ?? opt.id;
                      const votes = opt.votes ?? opt.count ?? 0;
                      const pct = totalVotes > 0 ? Math.round((votes / totalVotes) * 100) : 0;

                      return (
                        <div key={opt.id} className="space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-medium text-fg">{label}</span>
                            <span className="shrink-0 tabular-nums text-muted">
                              <strong className="text-fg">{votes}</strong> phiếu ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 overflow-hidden rounded-full bg-canvas">
                            <div
                              className="h-full rounded-full bg-brand transition-[width] duration-300"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
