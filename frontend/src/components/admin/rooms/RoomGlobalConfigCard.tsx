"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { AdminApiError } from "../shared/admin-api";
import { getRoomGlobalConfig, saveRoomGlobalConfig } from "../shared/community-api";
import type { RoomGlobalConfig } from "../shared/community-types";

interface RoomGlobalConfigCardProps {
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const DEFAULT_ROOM_CONFIG: RoomGlobalConfig = {
  allowCreateRoom: true,
  requireLoginToCreate: false,
  maxRooms: 100,
  freeMaxMembersPerRoom: 2,
  maxMembersPerRoom: 5,
  chatCooldownMs: 1200,
  autoFilterRoomChat: true,
};

export function RoomGlobalConfigCard({ canEdit, round, onNotify }: RoomGlobalConfigCardProps) {
  const [config, setConfig] = useState<RoomGlobalConfig>(DEFAULT_ROOM_CONFIG);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function loadConfig() {
      try {
        const data = await getRoomGlobalConfig();
        if (!cancelled && data) {
          setConfig({
            ...DEFAULT_ROOM_CONFIG,
            ...data,
            freeMaxMembersPerRoom: data.freeMaxMembersPerRoom ?? 2,
          });
        }
      } catch {
        // Giu mac dinh neu tam thoi loi tai cau hinh phong.
      }
    }
    void loadConfig();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const handleSave = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || saving) return;
      setSaving(true);
      try {
        const saved = await saveRoomGlobalConfig(config);
        setConfig(saved);
        onNotify("ok", "Đã lưu cấu hình tổng cho hệ thống Xem Chung.");
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không lưu được cấu hình phòng.",
        );
      } finally {
        setSaving(false);
      }
    },
    [canEdit, config, onNotify, saving],
  );

  return (
    <form
      onSubmit={handleSave}
      className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-fg">Cấu hình Tổng Phòng Xem Chung</h3>
          <p className="mt-0.5 text-muted">
            Kiểm soát quyền tạo phòng, giới hạn tài nguyên và lọc chat tự động trong WatchRoom.
          </p>
        </div>
        {canEdit && (
          <button
            type="submit"
            disabled={saving}
            className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
          >
            {saving ? "Đang lưu…" : "Lưu cấu hình phòng"}
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/50 px-3 py-2.5 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={config.allowCreateRoom}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, allowCreateRoom: e.target.checked }))
            }
          />
          <span>Cho phép tạo phòng mới</span>
        </label>

        <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/50 px-3 py-2.5 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={config.requireLoginToCreate}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, requireLoginToCreate: e.target.checked }))
            }
          />
          <span>Yêu cầu đăng nhập để tạo phòng</span>
        </label>

        <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/50 px-3 py-2.5 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={config.autoFilterRoomChat}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, autoFilterRoomChat: e.target.checked }))
            }
          />
          <span>Tự động lọc chat phòng bằng Regex</span>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="block">
          <span className="font-medium text-muted">Số phòng tối đa đồng thời</span>
          <input
            type="number"
            min={1}
            max={1000}
            disabled={!canEdit}
            value={config.maxRooms}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, maxRooms: Number(e.target.value) || 1 }))
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          />
        </label>

        <label className="block">
          <span className="font-medium text-muted">Số người tối đa phòng Thường</span>
          <input
            type="number"
            min={1}
            max={200}
            disabled={!canEdit}
            value={config.freeMaxMembersPerRoom ?? 2}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                freeMaxMembersPerRoom: Number(e.target.value) || 1,
              }))
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          />
        </label>

        <label className="block">
          <span className="font-medium text-muted">Số người tối đa phòng SuperVIP</span>
          <input
            type="number"
            min={1}
            max={200}
            disabled={!canEdit}
            value={config.maxMembersPerRoom}
            onChange={(e) =>
              setConfig((prev) => ({ ...prev, maxMembersPerRoom: Number(e.target.value) || 1 }))
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          />
        </label>

        <label className="block">
          <span className="font-medium text-muted">Cooldown giữa 2 tin nhắn chat (ms)</span>
          <input
            type="number"
            min={0}
            max={60000}
            step={100}
            disabled={!canEdit}
            value={config.chatCooldownMs}
            onChange={(e) =>
              setConfig((prev) => ({
                ...prev,
                chatCooldownMs: Math.max(0, Number(e.target.value) || 0),
              }))
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          />
        </label>
      </div>
    </form>
  );
}
