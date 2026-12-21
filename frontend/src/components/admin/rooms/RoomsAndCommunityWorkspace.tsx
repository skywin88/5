"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";

import { DANMAKU_COLOR_PRESETS } from "@/components/watch/DanmakuOverlay";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser, type RoomsSubTab } from "../shared/admin-types";
import {
  getAdminCommunityConfig,
  listAdminComments,
  listAdminRooms,
  listErrorReports,
  saveAdminCommunityConfig,
  sendAdminRoomDanmaku,
} from "../shared/community-api";
import type { AdminRoomSummary } from "../shared/community-types";
import { CommentsModerationPanel } from "./CommentsModerationPanel";
import { CommunityForumAdminPanel } from "./CommunityForumAdminPanel";
import { LiveRoomsPanel } from "./LiveRoomsPanel";
import { RegexFilterPanel } from "./RegexFilterPanel";
import { ReportsAndPollsPanel } from "./ReportsAndPollsPanel";

export type { RoomsSubTab };

interface RoomsAndCommunityWorkspaceProps {
  user: AdminAuthUser;
  round: number;
  requestedSubTab?: RoomsSubTab;
  onSubTabChange?: (subTab: RoomsSubTab) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

interface WorkspaceBadges {
  roomsCount: number | null;
  pendingComments: number | null;
  openReports: number | null;
}

export function RoomsAndCommunityWorkspace({
  user,
  round,
  requestedSubTab,
  onSubTabChange,
  onNotify,
  onRefresh,
}: RoomsAndCommunityWorkspaceProps) {
  const [localSubTab, setLocalSubTab] = useState<RoomsSubTab>(requestedSubTab ?? "live-rooms");
  const subTab = requestedSubTab ?? localSubTab;
  const selectSubTab = useCallback(
    (next: RoomsSubTab) => {
      setLocalSubTab(next);
      onSubTabChange?.(next);
    },
    [onSubTabChange],
  );
  const [rooms, setRooms] = useState<AdminRoomSummary[] | null>(null);
  const [badges, setBadges] = useState<WorkspaceBadges>({
    roomsCount: null,
    pendingComments: null,
    openReports: null,
  });
  const [danmakuEnabled, setDanmakuEnabled] = useState<boolean | null>(null);
  const [togglingDanmaku, setTogglingDanmaku] = useState(false);
  const [roomDmTarget, setRoomDmTarget] = useState("");
  const [roomDmText, setRoomDmText] = useState("");
  const [roomDmColor, setRoomDmColor] = useState<string>(DANMAKU_COLOR_PRESETS[0].hex);
  const [sendingRoomDm, setSendingRoomDm] = useState(false);

  const canEdit = hasAdminPerm(user, "rooms", "edit");

  useEffect(() => {
    let cancelled = false;
    async function loadCounts() {
      const [roomsRes, commentsRes, reportsRes, cfgRes] = await Promise.allSettled([
        listAdminRooms(),
        listAdminComments({ status: "pending" }),
        listErrorReports("open"),
        getAdminCommunityConfig(),
      ]);
      if (cancelled) return;
      const roomList = roomsRes.status === "fulfilled" ? roomsRes.value : null;
      if (roomList) {
        setRooms(roomList);
        setRoomDmTarget((prev) =>
          prev && roomList.some((r) => r.roomId === prev) ? prev : (roomList[0]?.roomId ?? ""),
        );
      }
      setBadges({
        roomsCount: roomList ? roomList.length : null,
        pendingComments: commentsRes.status === "fulfilled" ? commentsRes.value.length : null,
        openReports: reportsRes.status === "fulfilled" ? reportsRes.value.length : null,
      });
      if (cfgRes.status === "fulfilled") {
        setDanmakuEnabled(Boolean(cfgRes.value.danmakuEnabled));
      }
    }
    void loadCounts();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const handleToggleGlobalDanmaku = useCallback(async () => {
    if (!canEdit || togglingDanmaku || danmakuEnabled === null) return;
    setTogglingDanmaku(true);
    try {
      const saved = await saveAdminCommunityConfig({ danmakuEnabled: !danmakuEnabled });
      setDanmakuEnabled(Boolean(saved.danmakuEnabled));
      onNotify(
        "ok",
        saved.danmakuEnabled
          ? "Đã BẬT Danmaku toàn hệ thống."
          : "Đã TẮT Danmaku toàn hệ thống.",
      );
      onRefresh();
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không cập nhật được cấu hình Danmaku.",
      );
    } finally {
      setTogglingDanmaku(false);
    }
  }, [canEdit, danmakuEnabled, onNotify, onRefresh, togglingDanmaku]);

  const handleSendQuickRoomDanmaku = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      const targetId = roomDmTarget.trim();
      const cleanText = roomDmText.trim();
      if (!canEdit || !targetId || !cleanText || sendingRoomDm) return;
      setSendingRoomDm(true);
      try {
        await sendAdminRoomDanmaku(targetId, { text: cleanText, color: roomDmColor });
        setRoomDmText("");
        onNotify("ok", `Đã bắn Danmaku vào phòng ${targetId}.`);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không gửi được Danmaku vào phòng.",
        );
      } finally {
        setSendingRoomDm(false);
      }
    },
    [canEdit, onNotify, roomDmColor, roomDmTarget, roomDmText, sendingRoomDm],
  );

  const tabs = useMemo(
    () =>
      [
        [
          "live-rooms",
          `Phòng Xem Chung${badges.roomsCount !== null ? ` (${badges.roomsCount})` : ""}`,
        ],
        ["forum", "Diễn đàn & Chat"],
        [
          "comments",
          `Kiểm duyệt Bình luận${badges.pendingComments ? ` (${badges.pendingComments})` : ""}`,
        ],
        ["filters", "Bộ lọc & Regex"],
        [
          "reports",
          `Báo lỗi & Điểm phim${badges.openReports ? ` (${badges.openReports})` : ""}`,
        ],
        ["polls", "Thăm dò Cộng đồng"],
      ] as const,
    [badges.openReports, badges.pendingComments, badges.roomsCount],
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {tabs.map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => selectSubTab(id)}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition ${
                subTab === id
                  ? "bg-brand text-brand-fg shadow-sm"
                  : "border border-border bg-surface text-muted hover:border-brand/40 hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {danmakuEnabled !== null && (
          <button
            type="button"
            disabled={!canEdit || togglingDanmaku}
            onClick={() => void handleToggleGlobalDanmaku()}
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-bold transition disabled:opacity-50 ${
              danmakuEnabled
                ? "border-emerald-400/50 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                : "border-red-400/50 bg-red-500/15 text-red-300 hover:bg-red-500/25"
            }`}
          >
            <span
              className={`size-2 rounded-full ${danmakuEnabled ? "bg-emerald-400" : "bg-red-400"}`}
            />
            <span>
              {togglingDanmaku
                ? "Đang lưu..."
                : danmakuEnabled
                  ? "Danmaku: BẬT"
                  : "Danmaku: TẮT"}
            </span>
          </button>
        )}
      </div>

      {subTab === "live-rooms" && canEdit && danmakuEnabled !== false && rooms && rooms.length > 0 && (
        <form
          onSubmit={handleSendQuickRoomDanmaku}
          className="flex flex-wrap items-center gap-2 rounded-2xl border border-violet-400/35 bg-surface/80 p-3 text-xs"
        >
          <span className="rounded-full bg-violet-600 px-2 py-0.5 text-[10px] font-black uppercase text-white">
            Danmaku Phòng
          </span>
          <select
            value={roomDmTarget}
            onChange={(e) => setRoomDmTarget(e.target.value)}
            aria-label="Chọn phòng nhận Danmaku"
            className="rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-xs text-fg outline-none focus:border-violet-400"
          >
            {rooms.map((r) => (
              <option key={r.roomId} value={r.roomId}>
                Phòng {r.roomId} ({r.movieName})
              </option>
            ))}
          </select>
          <div className="flex items-center gap-1">
            {DANMAKU_COLOR_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.label}
                aria-label={`Màu ${preset.label}`}
                onClick={() => setRoomDmColor(preset.hex)}
                className={`size-4 rounded-full border ${
                  roomDmColor === preset.hex
                    ? "scale-110 border-white ring-2 ring-violet-400"
                    : "border-white/30 opacity-80"
                }`}
                style={{ backgroundColor: preset.hex }}
              />
            ))}
          </div>
          <input
            value={roomDmText}
            onChange={(e) => setRoomDmText(e.target.value)}
            maxLength={140}
            placeholder="Bắn Danmaku trực tiếp vào phòng đang chọn..."
            className="min-w-[180px] flex-1 rounded-xl border border-border bg-canvas px-3 py-1.5 text-xs text-fg outline-none focus:border-violet-400"
          />
          <button
            type="submit"
            disabled={!roomDmTarget || !roomDmText.trim() || sendingRoomDm}
            className="rounded-xl bg-violet-600 px-3.5 py-1.5 font-bold text-white hover:brightness-110 disabled:opacity-45"
          >
            {sendingRoomDm ? "Đang gửi..." : "Gửi vào phòng"}
          </button>
        </form>
      )}

      {subTab === "live-rooms" && (
        <LiveRoomsPanel
          user={user}
          round={round}
          initialRooms={rooms}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      )}

      {subTab === "forum" && (
        <CommunityForumAdminPanel
          user={user}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      )}

      {subTab === "comments" && (
        <CommentsModerationPanel
          user={user}
          round={round}
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      )}

      {subTab === "filters" && <RegexFilterPanel user={user} round={round} onNotify={onNotify} />}

      {subTab === "reports" && (
        <ReportsAndPollsPanel
          user={user}
          round={round}
          mode="reports"
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      )}

      {subTab === "polls" && (
        <ReportsAndPollsPanel
          user={user}
          round={round}
          mode="polls"
          onNotify={onNotify}
          onRefresh={onRefresh}
        />
      )}
    </div>
  );
}
