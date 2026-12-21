"use client";

import { Clock, Database, Play, Save } from "lucide-react";
import { useCallback, useEffect, useMemo, useState } from "react";

import type { AdultR2ScheduleConfig, R2ScanStatus } from "@/lib/adult-types";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import {
  getAdminR2Schedule,
  getAdultR2Status,
  triggerAdultR2Scan,
  updateAdminR2Schedule,
} from "../shared/adult-admin-api";

interface AdultR2SyncPanelProps {
  canEdit: boolean;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
  onRefresh: () => void;
}

const DEFAULT_PREFIXES = ["Hentai/", "Phim18/", "Reels/"];
const DEFAULT_HOURS = [0, 6];
const ALL_HOURS = Array.from({ length: 24 }, (_, idx) => idx);
const INTERVAL_PRESETS = [60, 180, 360, 720];

function normalizeHours(hours: number[] | undefined): number[] {
  const clean = Array.from(
    new Set(
      (hours ?? [])
        .map((h) => Math.floor(Number(h)))
        .filter((h) => Number.isFinite(h) && h >= 0 && h <= 23),
    ),
  ).sort((a, b) => a - b);
  return clean.length > 0 ? clean : DEFAULT_HOURS;
}

function formatHourList(hours: number[]): string {
  return hours.map((h) => `${String(h).padStart(2, "0")}:00`).join(", ");
}

export function AdultR2SyncPanel({ canEdit, round, onNotify, onRefresh }: AdultR2SyncPanelProps) {
  const [status, setStatus] = useState<R2ScanStatus | null>(null);
  const [schedule, setSchedule] = useState<AdultR2ScheduleConfig>({
    r2AutoSyncEnabled: true,
    r2SyncScheduleMode: "fixed_hours",
    r2SyncHours: DEFAULT_HOURS,
    r2SyncIntervalMinutes: 360,
    timezone: "Asia/Ho_Chi_Minh",
  });
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [savingSchedule, setSavingSchedule] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const [data, sched] = await Promise.all([
          getAdultR2Status(),
          getAdminR2Schedule().catch(() => null),
        ]);
        if (cancelled) return;
        setStatus(data);
        setSchedule({
          r2AutoSyncEnabled:
            sched?.r2AutoSyncEnabled ?? data.r2AutoSyncEnabled ?? true,
          r2SyncScheduleMode:
            sched?.r2SyncScheduleMode ?? data.r2SyncScheduleMode ?? "fixed_hours",
          r2SyncHours: normalizeHours(sched?.r2SyncHours ?? data.r2SyncHours),
          r2SyncIntervalMinutes: Math.max(
            60,
            Number(sched?.r2SyncIntervalMinutes ?? data.r2SyncIntervalMinutes ?? 720) || 720,
          ),
          timezone: sched?.timezone ?? data.timezone ?? "Asia/Ho_Chi_Minh",
        });
      } catch (err) {
        if (!cancelled) {
          onNotify(
            "err",
            err instanceof AdminApiError ? err.message : "Không tải được trạng thái R2 Sync.",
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
  }, [onNotify, round]);

  const scheduleSummary = useMemo(() => {
    if (!schedule.r2AutoSyncEnabled) {
      return "Đang TẮT (chỉ quét thủ công)";
    }
    if (schedule.r2SyncScheduleMode === "interval") {
      return `Mỗi ${schedule.r2SyncIntervalMinutes} phút`;
    }
    return `Lúc ${formatHourList(normalizeHours(schedule.r2SyncHours))} (giờ VN)`;
  }, [schedule]);

  const handleToggleHour = useCallback((hour: number) => {
    setSchedule((prev) => {
      const current = normalizeHours(prev.r2SyncHours);
      const exists = current.includes(hour);
      if (exists && current.length === 1) {
        return prev;
      }
      const next = exists
        ? current.filter((h) => h !== hour)
        : [...current, hour].sort((a, b) => a - b);
      return { ...prev, r2SyncHours: next };
    });
  }, []);

  const handleSaveSchedule = useCallback(async () => {
    if (!canEdit || savingSchedule) return;
    setSavingSchedule(true);
    try {
      const payload: AdultR2ScheduleConfig = {
        r2AutoSyncEnabled: schedule.r2AutoSyncEnabled,
        r2SyncScheduleMode:
          schedule.r2SyncScheduleMode === "interval" ? "interval" : "fixed_hours",
        r2SyncHours: normalizeHours(schedule.r2SyncHours),
        r2SyncIntervalMinutes: Math.max(60, Math.min(1440, schedule.r2SyncIntervalMinutes || 720)),
      };
      const saved = await updateAdminR2Schedule(payload);
      setSchedule((prev) => ({
        ...prev,
        r2AutoSyncEnabled: saved.r2AutoSyncEnabled ?? payload.r2AutoSyncEnabled,
        r2SyncScheduleMode: saved.r2SyncScheduleMode ?? payload.r2SyncScheduleMode,
        r2SyncHours: normalizeHours(saved.r2SyncHours ?? payload.r2SyncHours),
        r2SyncIntervalMinutes: saved.r2SyncIntervalMinutes ?? payload.r2SyncIntervalMinutes,
        timezone: saved.timezone ?? prev.timezone,
      }));
      onNotify("ok", "Đã lưu lịch quét tự động kho R2 (Phim 18+).");
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được lịch quét R2.");
    } finally {
      setSavingSchedule(false);
    }
  }, [canEdit, onNotify, onRefresh, savingSchedule, schedule]);

  const handleScanNow = useCallback(async () => {
    if (!canEdit || scanning) return;
    setScanning(true);
    try {
      const next = await triggerAdultR2Scan(
        status?.prefixes?.length ? status.prefixes : DEFAULT_PREFIXES,
      );
      setStatus(next);
      onNotify("ok", "Đã kích hoạt quét Cloudflare R2 cho Hentai/, Phim18/, Reels/.");
      onRefresh();
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Không quét được R2.");
    } finally {
      setScanning(false);
    }
  }, [canEdit, onNotify, onRefresh, scanning, status]);

  if (loading && !status) {
    return <div className="skeleton h-44 rounded-2xl" />;
  }

  return (
    <div className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-bold text-fg">
            <Database className="size-4 text-brand" />
            <span>Đồng bộ kho Cloudflare R2 (Bucket: {status?.bucket || "helloworld"})</span>
          </h3>
          <p className="mt-1 text-xs text-muted">
            Trạng thái tự động đồng bộ:{" "}
            <strong className={schedule.r2AutoSyncEnabled ? "text-emerald-300" : "text-amber-300"}>
              {scheduleSummary}
            </strong>{" "}
            (múi giờ <code>{schedule.timezone || status?.timezone || "Asia/Ho_Chi_Minh"}</code>).
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            disabled={scanning || status?.running}
            onClick={() => void handleScanNow()}
            className="inline-flex h-10 items-center gap-2 rounded-xl bg-brand px-4 text-xs font-bold text-brand-fg shadow-sm hover:brightness-110 disabled:opacity-50"
          >
            <Play className="size-3.5" />
            <span>{scanning || status?.running ? "Đang quét R2..." : "Quét R2 ngay"}</span>
          </button>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-border bg-canvas/70 p-3.5">
          <p className="text-[11px] font-semibold text-muted">Lịch Cron hiện tại</p>
          <p className="mt-1 flex items-center gap-1.5 text-xs font-bold text-fg">
            <Clock className="size-3.5 text-brand" />
            <span>{scheduleSummary}</span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted">
            {schedule.timezone || status?.timezone || "Asia/Ho_Chi_Minh"}
          </p>
        </div>

        <div className="rounded-xl border border-border bg-canvas/70 p-3.5">
          <p className="text-[11px] font-semibold text-muted">Thư mục quét</p>
          <p className="mt-1 font-mono text-xs font-bold text-fg">
            {(status?.prefixes?.length ? status.prefixes : DEFAULT_PREFIXES).join(", ")}
          </p>
          <p className="mt-0.5 text-[11px] text-muted">Bucket: {status?.bucket || "helloworld"}</p>
        </div>

        <div className="rounded-xl border border-border bg-canvas/70 p-3.5">
          <p className="text-[11px] font-semibold text-muted">Lần chạy gần nhất</p>
          <p className="mt-1 text-xs font-bold text-fg">
            {status?.lastStatus || "Chưa chạy"}
            {status?.lastRunAt ? ` · ${relativeTime(status.lastRunAt)}` : ""}
          </p>
          <p className="mt-0.5 truncate text-[11px] text-muted">
            {status?.lastSummary || "Chưa có dữ liệu đồng bộ."}
          </p>
        </div>
      </div>

      {/* Cau hinh lich quet R2 giam chi phi Class A */}
      <div className="space-y-3 rounded-xl border border-border bg-canvas/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-bold text-fg">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={schedule.r2AutoSyncEnabled}
              onChange={(e) =>
                setSchedule((prev) => ({ ...prev, r2AutoSyncEnabled: e.target.checked }))
              }
              className="size-4 accent-sky-500"
            />
            <span>Bật tự động quét kho R2 định kỳ</span>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Chế độ lịch quét R2"
              disabled={!canEdit || !schedule.r2AutoSyncEnabled}
              value={schedule.r2SyncScheduleMode === "interval" ? "interval" : "fixed_hours"}
              onChange={(e) =>
                setSchedule((prev) => ({
                  ...prev,
                  r2SyncScheduleMode: e.target.value === "interval" ? "interval" : "fixed_hours",
                }))
              }
              className="h-9 rounded-xl border border-border bg-surface px-3 text-xs font-semibold text-fg disabled:opacity-50"
            >
              <option value="fixed_hours">Khung giờ cố định trong ngày (giờ VN)</option>
              <option value="interval">Lặp lại theo chu kỳ (phút)</option>
            </select>

            {canEdit && (
              <button
                type="button"
                disabled={savingSchedule}
                onClick={() => void handleSaveSchedule()}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
              >
                <Save className="size-3.5" />
                <span>{savingSchedule ? "Đang lưu..." : "Lưu lịch quét R2"}</span>
              </button>
            )}
          </div>
        </div>

        {schedule.r2AutoSyncEnabled && schedule.r2SyncScheduleMode !== "interval" && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-muted">
                Chọn các khung giờ chạy trong ngày (giờ VN):
              </span>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setSchedule((prev) => ({ ...prev, r2SyncHours: [0, 6] }))}
                  className="rounded-lg border border-sky-400/40 bg-sky-500/10 px-2.5 py-1 text-[10px] font-bold text-sky-300 hover:bg-sky-500/20"
                >
                  Đặt 00:00 &amp; 06:00 (Khuyên dùng)
                </button>
              )}
            </div>
            <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
              {ALL_HOURS.map((h) => {
                const active = schedule.r2SyncHours.includes(h);
                return (
                  <button
                    key={h}
                    type="button"
                    disabled={!canEdit}
                    onClick={() => handleToggleHour(h)}
                    className={`h-8 rounded-lg border font-mono text-[11px] font-bold transition disabled:opacity-50 ${
                      active
                        ? "border-sky-400 bg-sky-500/20 text-sky-300"
                        : "border-border bg-surface text-muted hover:text-fg"
                    }`}
                  >
                    {String(h).padStart(2, "0")}h
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {schedule.r2AutoSyncEnabled && schedule.r2SyncScheduleMode === "interval" && (
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="text-[11px] font-semibold text-muted">
              Chu kỳ quét (phút, tối thiểu 60):
            </label>
            <input
              type="number"
              min={60}
              max={1440}
              disabled={!canEdit}
              value={schedule.r2SyncIntervalMinutes}
              onChange={(e) =>
                setSchedule((prev) => ({
                  ...prev,
                  r2SyncIntervalMinutes: Math.max(60, Number(e.target.value) || 60),
                }))
              }
              className="h-9 w-28 rounded-xl border border-border bg-surface px-3 text-xs font-bold text-fg"
            />
            {canEdit && (
              <div className="flex flex-wrap gap-1.5">
                {INTERVAL_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() =>
                      setSchedule((prev) => ({ ...prev, r2SyncIntervalMinutes: mins }))
                    }
                    className={`rounded-lg border px-2.5 py-1 text-[10px] font-bold ${
                      schedule.r2SyncIntervalMinutes === mins
                        ? "border-sky-400 bg-sky-500/20 text-sky-300"
                        : "border-border bg-surface text-muted hover:text-fg"
                    }`}
                  >
                    {mins} phút
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        <p className="text-[11px] text-muted">
          Mẹo tiết kiệm chi phí Cloudflare R2: Mỗi lượt quét dùng lệnh{" "}
          <code className="text-fg">ListObjectsV2</code> (Class A operations). Khuyên dùng lịch cố
          định <strong>00:00 &amp; 06:00</strong> giờ VN hoặc tắt tự động nếu ít thêm video mới.
        </p>
      </div>
    </div>
  );
}
