"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { PauseIcon, PlayIcon, SearchIcon, TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { ExternalLinkIcon, LockIcon, RefreshIcon } from "../shared/AdminIcons";
import { controlAdminRoom, deleteAdminRoom, listAdminRooms } from "../shared/community-api";
import type { AdminRoomSummary } from "../shared/community-types";
import { useConfirmAction } from "../shared/useConfirmAction";
import { RoomDetailDrawer } from "./RoomDetailDrawer";
import { RoomGlobalConfigCard } from "./RoomGlobalConfigCard";

interface LiveRoomsPanelProps {
  user: AdminAuthUser;
  round: number;
  initialRooms?: AdminRoomSummary[] | null;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

function formatPos(sec: number): string {
  const safe = Number.isFinite(sec) ? Math.max(0, Math.floor(sec)) : 0;
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function LiveRoomsPanel({
  user,
  round,
  initialRooms,
  onNotify,
  onRefresh,
}: LiveRoomsPanelProps) {
  const [rooms, setRooms] = useState<AdminRoomSummary[] | null>(() => initialRooms ?? null);
  const seededRoundRef = useRef<number | null>(initialRooms ? round : null);
  const [query, setQuery] = useState("");
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [busyRoomId, setBusyRoomId] = useState<string | null>(null);
  const confirmDelete = useConfirmAction<string>();
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const canEdit = hasAdminPerm(user, "rooms", "edit");
  const canDelete = hasAdminPerm(user, "rooms", "delete");

  const reloadRooms = useCallback(async () => {
    try {
      const data = await listAdminRooms();
      setRooms(data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Không tải được danh sách phòng.");
    }
  }, []);

  useEffect(() => {
    if (seededRoundRef.current === round && initialRooms) {
      seededRoundRef.current = null;
      return;
    }
    let cancelled = false;
    async function init() {
      try {
        const data = await listAdminRooms();
        if (cancelled) return;
        setRooms(data);
        setError(null);
      } catch (err) {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Không tải được danh sách phòng đang hoạt động.",
          );
        }
      }
    }
    void init();
    return () => {
      cancelled = true;
    };
  }, [initialRooms, round]);

  useEffect(() => {
    if (!autoRefresh) return;
    const poll = () => {
      if (document.visibilityState === "visible") {
        void reloadRooms();
      }
    };
    const timer = window.setInterval(poll, 8000);
    document.addEventListener("visibilitychange", poll);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
    };
  }, [autoRefresh, reloadRooms]);

  const handleQuickPlayback = useCallback(
    async (room: AdminRoomSummary) => {
      if (!canEdit || busyRoomId) return;
      const action = room.playing ? "pause" : "play";
      setBusyRoomId(room.roomId);
      try {
        await controlAdminRoom(room.roomId, { action });
        await reloadRooms();
        onNotify("ok", `Đã ${action === "play" ? "phát tiếp" : "tạm dừng"} phòng ${room.roomId}.`);
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không điều khiển được phòng.");
      } finally {
        setBusyRoomId(null);
      }
    },
    [busyRoomId, canEdit, onNotify, reloadRooms],
  );

  const handleDeleteRoom = useCallback(
    (roomId: string) => {
      if (!canDelete || busyRoomId) return;
      confirmDelete.armOrConfirm(roomId, async () => {
        setBusyRoomId(roomId);
        try {
          await deleteAdminRoom(roomId);
          setRooms((prev) => (prev ?? []).filter((r) => r.roomId !== roomId));
          onNotify("ok", `Đã xoá phòng ${roomId}.`);
          onRefresh();
        } catch (err) {
          onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được phòng.");
        } finally {
          setBusyRoomId(null);
        }
      });
    },
    [busyRoomId, canDelete, confirmDelete, onNotify, onRefresh],
  );

  const filteredRooms = useMemo(() => {
    const list = rooms ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (r) =>
        r.roomId.toLowerCase().includes(q) ||
        r.movieName.toLowerCase().includes(q) ||
        r.movieSlug.toLowerCase().includes(q) ||
        r.provider.toLowerCase().includes(q) ||
        r.episodeName.toLowerCase().includes(q),
    );
  }, [query, rooms]);

  const totalMembers = useMemo(
    () => (rooms ?? []).reduce((sum, r) => sum + (r.memberCount || 0), 0),
    [rooms],
  );

  const handleCloseDrawer = useCallback(() => setSelectedRoomId(null), []);
  const handleRoomChanged = useCallback(() => {
    void reloadRooms();
    onRefresh();
  }, [onRefresh, reloadRooms]);

  return (
    <div className="space-y-5 text-xs">
      <RoomGlobalConfigCard canEdit={canEdit} round={round} onNotify={onNotify} />

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4">
          <div className="relative min-w-[230px] max-w-sm flex-1">
            <SearchIcon
              width={14}
              height={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
            />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm mã phòng, tên phim, tập hoặc nguồn..."
              className="w-full rounded-full border border-border bg-canvas py-2 pl-8 pr-3 text-fg outline-none focus:border-brand/60"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-canvas px-3 py-1.5 text-[11px] text-muted">
              <strong className="text-fg">{rooms?.length ?? 0}</strong> phòng ·{" "}
              <strong className="text-brand">{totalMembers}</strong> người đang xem
            </span>

            <button
              type="button"
              aria-pressed={autoRefresh}
              onClick={() => setAutoRefresh((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 font-semibold transition ${
                autoRefresh
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40"
                  : "border border-border bg-canvas text-muted hover:text-fg"
              }`}
            >
              <span
                className={`size-2 rounded-full ${autoRefresh ? "animate-pulse bg-emerald-400" : "bg-muted"}`}
              />
              <span>Tự làm mới 8s</span>
            </button>

            <button
              type="button"
              onClick={() => void reloadRooms()}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3 py-1.5 font-semibold text-fg hover:border-brand/50"
            >
              <RefreshIcon width={13} height={13} />
              <span>Làm mới</span>
            </button>
          </div>
        </div>

        {error ? (
          <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-red-300">
            {error}
          </p>
        ) : !rooms ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <div className="skeleton h-44 rounded-2xl" />
            <div className="skeleton h-44 rounded-2xl" />
            <div className="skeleton h-44 rounded-2xl" />
          </div>
        ) : filteredRooms.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center text-muted">
            {rooms.length === 0
              ? "Hiện chưa có phòng Xem Chung nào đang hoạt động."
              : "Không có phòng nào khớp từ khoá tìm kiếm."}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredRooms.map((room) => (
              <article
                key={room.roomId}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-surface/85 p-4 transition hover:border-brand/45"
              >
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-lg bg-brand/20 px-2 py-0.5 font-mono font-bold text-brand">
                        {room.roomId}
                      </span>
                      {room.hasPassword && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-chip px-2 py-0.5 text-[10px] font-semibold text-fg">
                          <LockIcon width={10} height={10} />
                          Khoá
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        room.playing
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {room.playing ? "Đang phát" : "Tạm dừng"} · {formatPos(room.positionSec)}
                    </span>
                  </div>

                  <div>
                    <h4 className="line-clamp-1 text-sm font-bold text-fg" title={room.movieName}>
                      {room.movieName || room.movieSlug}
                    </h4>
                    <p className="mt-0.5 truncate text-[11px] text-muted">
                      {room.provider}
                      {room.episodeName ? ` · Tập ${room.episodeName}` : ""} ·{" "}
                      {room.controlMode === "everyone" ? "Điều khiển chung" : "Chỉ chủ phòng"}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted">
                    <span className="rounded-full bg-canvas px-2.5 py-0.5">
                      <strong className="text-fg">{room.memberCount}</strong> thành viên
                    </span>
                    <span className="rounded-full bg-canvas px-2.5 py-0.5">
                      <strong className="text-fg">{room.messageCount}</strong> tin chat
                    </span>
                    <span suppressHydrationWarning>
                      hoạt động{" "}
                      {relativeTime(new Date(room.lastActiveAtMs).toISOString()) ?? "vừa xong"}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                  <button
                    type="button"
                    onClick={() => setSelectedRoomId(room.roomId)}
                    className="rounded-full bg-brand px-3.5 py-1.5 font-bold text-brand-fg hover:brightness-110"
                  >
                    Kiểm tra phòng
                  </button>

                  <div className="flex items-center gap-1.5">
                    {canEdit && (
                      <button
                        type="button"
                        disabled={busyRoomId === room.roomId}
                        title={room.playing ? "Tạm dừng phòng" : "Phát tiếp phòng"}
                        onClick={() => void handleQuickPlayback(room)}
                        className="grid size-8 place-items-center rounded-full border border-border bg-canvas text-fg hover:border-brand/50 disabled:opacity-45"
                      >
                        {room.playing ? (
                          <PauseIcon width={13} height={13} />
                        ) : (
                          <PlayIcon width={13} height={13} />
                        )}
                      </button>
                    )}

                    <Link
                      href={`/xem-chung/${encodeURIComponent(room.roomId)}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Mở phòng Xem Chung phía người dùng"
                      className="grid size-8 place-items-center rounded-full border border-border bg-canvas text-fg hover:border-brand/50"
                    >
                      <ExternalLinkIcon width={13} height={13} />
                    </Link>

                    {canDelete && (
                      <button
                        type="button"
                        disabled={busyRoomId === room.roomId}
                        onClick={() => handleDeleteRoom(room.roomId)}
                        title={confirmDelete.armedId === room.roomId ? "Bấm lần nữa để xoá" : "Xoá phòng"}
                        className={`inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold transition disabled:opacity-45 ${
                          confirmDelete.armedId === room.roomId
                            ? "bg-red-600 text-white"
                            : "border border-border bg-canvas text-muted hover:border-red-500/40 hover:text-red-400"
                        }`}
                      >
                        <TrashIcon width={13} height={13} />
                        {confirmDelete.armedId === room.roomId && <span>Xoá?</span>}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {selectedRoomId && (
        <RoomDetailDrawer
          key={selectedRoomId}
          roomId={selectedRoomId}
          user={user}
          onClose={handleCloseDrawer}
          onNotify={onNotify}
          onRoomChanged={handleRoomChanged}
        />
      )}
    </div>
  );
}
