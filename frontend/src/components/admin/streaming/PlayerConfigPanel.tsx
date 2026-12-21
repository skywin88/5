"use client";

import { useCallback, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CheckIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { patchPlayerInfraConfig } from "../shared/cms-streaming-api";
import {
  PLAYBACK_RATE_OPTIONS,
  QUALITY_OPTIONS,
  SEEK_STEP_OPTIONS,
  type PlaybackRateOption,
  type PlayerInfraConfig,
  type PreferredQualityOption,
  type SeekStepOption,
} from "../shared/cms-streaming-types";

interface PlayerConfigPanelProps {
  user: AdminAuthUser;
  config: PlayerInfraConfig;
  onSaved: (next: PlayerInfraConfig) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function PlayerConfigPanel({
  user,
  config,
  onSaved,
  onNotify,
}: PlayerConfigPanelProps) {
  const [form, setForm] = useState<PlayerInfraConfig>(config);
  const [prevConfig, setPrevConfig] = useState<PlayerInfraConfig>(config);
  const [saving, setSaving] = useState(false);

  if (config !== prevConfig) {
    setPrevConfig(config);
    setForm(config);
  }

  const canEdit = hasAdminPerm(user, "streaming", "edit");

  const patch = useCallback((next: Partial<PlayerInfraConfig>) => {
    setForm((prev) => ({ ...prev, ...next }));
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || saving) return;
      setSaving(true);
      try {
        const playerPatch: Partial<PlayerInfraConfig> = {
          defaultPlaybackRate: form.defaultPlaybackRate,
          defaultSeekStepSec: form.defaultSeekStepSec,
          autoNextEpisode: Boolean(form.autoNextEpisode),
          autoSkipIntroSeconds: Math.max(
            0,
            Math.min(180, Math.round(form.autoSkipIntroSeconds || 0)),
          ),
          showQualityBadge: Boolean(form.showQualityBadge),
          enableAudioBoost: Boolean(form.enableAudioBoost),
          preferredQuality: form.preferredQuality,
          showTitleLogoOverlay: form.showTitleLogoOverlay ?? true,
          titleOverlayIntroSeconds: Math.max(
            0,
            Math.min(15, Math.round(form.titleOverlayIntroSeconds ?? 5)),
          ),
        };
        const saved = await patchPlayerInfraConfig(playerPatch);
        setForm(saved);
        setPrevConfig(saved);
        onSaved(saved);
        broadcastLiveConfigSync();
        onNotify("ok", "Đã lưu cấu hình mặc định cho Trình phát Video.");
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không lưu được cấu hình Player.",
        );
      } finally {
        setSaving(false);
      }
    },
    [canEdit, form, onNotify, onSaved, saving],
  );

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5 rounded-2xl border border-border bg-surface/85 p-5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-fg">Cấu hình Trình phát Video Mặc định (Player Infra)</h2>
          <p className="mt-0.5 text-muted">
            Đồng bộ tức thì xuống người xem qua Live Config Sync khi nhấn lưu.
          </p>
        </div>
        {canEdit && (
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
          >
            <CheckIcon width={14} height={14} />
            <span>{saving ? "Đang lưu…" : "Lưu cấu hình Player"}</span>
          </button>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <label className="block">
          <span className="text-muted">Tốc độ phát mặc định</span>
          <select
            disabled={!canEdit}
            value={form.defaultPlaybackRate}
            onChange={(e) =>
              patch({ defaultPlaybackRate: Number(e.target.value) as PlaybackRateOption })
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          >
            {PLAYBACK_RATE_OPTIONS.map((rate) => (
              <option key={rate} value={rate}>
                {rate}x {rate === 1 ? "(Chuẩn)" : ""}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-muted">Bước nhảy tua nhanh / lùi (giây)</span>
          <select
            disabled={!canEdit}
            value={form.defaultSeekStepSec}
            onChange={(e) =>
              patch({ defaultSeekStepSec: Number(e.target.value) as SeekStepOption })
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          >
            {SEEK_STEP_OPTIONS.map((sec) => (
              <option key={sec} value={sec}>
                {sec} giây
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="text-muted">Chất lượng ưu tiên mặc định</span>
          <select
            disabled={!canEdit}
            value={form.preferredQuality}
            onChange={(e) =>
              patch({ preferredQuality: e.target.value as PreferredQualityOption })
            }
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
          >
            {QUALITY_OPTIONS.map((q) => (
              <option key={q.value} value={q.value}>
                {q.label}
              </option>
            ))}
          </select>
        </label>

        <label className="block sm:col-span-2 lg:col-span-3">
          <span className="text-muted">
            Tự động tua qua Intro đầu tập (0–180 giây · Hiện tại: {form.autoSkipIntroSeconds}s)
          </span>
          <div className="mt-1.5 flex items-center gap-3">
            <input
              type="range"
              min={0}
              max={180}
              step={5}
              disabled={!canEdit}
              value={form.autoSkipIntroSeconds}
              onChange={(e) => patch({ autoSkipIntroSeconds: Number(e.target.value) })}
              className="flex-1 accent-[var(--brand)]"
            />
            <input
              type="number"
              min={0}
              max={180}
              disabled={!canEdit}
              value={form.autoSkipIntroSeconds}
              onChange={(e) =>
                patch({
                  autoSkipIntroSeconds: Math.max(0, Math.min(180, Number(e.target.value) || 0)),
                })
              }
              className="w-20 rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-fg disabled:opacity-60"
            />
          </div>
        </label>
      </div>

      <div className="grid gap-3 border-t border-border pt-4 sm:grid-cols-3">
        <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/50 px-3.5 py-3 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={form.autoNextEpisode}
            onChange={(e) => patch({ autoNextEpisode: e.target.checked })}
          />
          <span>Tự động chuyển tập tiếp theo</span>
        </label>

        <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/50 px-3.5 py-3 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={form.showQualityBadge}
            onChange={(e) => patch({ showQualityBadge: e.target.checked })}
          />
          <span>Hiển thị huy hiệu chất lượng</span>
        </label>

        <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/50 px-3.5 py-3 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={form.enableAudioBoost}
            onChange={(e) => patch({ enableAudioBoost: e.target.checked })}
          />
          <span>Bật Audio Boost mặc định</span>
        </label>

        <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/50 px-3.5 py-3 font-semibold text-fg">
          <input
            type="checkbox"
            disabled={!canEdit}
            checked={form.showTitleLogoOverlay ?? true}
            onChange={(e) => patch({ showTitleLogoOverlay: e.target.checked })}
          />
          <span>Hiện Logo PNG &amp; thông tin góc trái trình phát</span>
        </label>

        <label className="flex items-center justify-between gap-2 rounded-xl border border-border bg-canvas/50 px-3.5 py-2 font-semibold text-fg sm:col-span-2">
          <span>Tự hiện thông tin đầu phim (giây, 0 = tắt tự hiện lúc vào)</span>
          <input
            type="number"
            min={0}
            max={15}
            disabled={!canEdit || !(form.showTitleLogoOverlay ?? true)}
            value={form.titleOverlayIntroSeconds ?? 5}
            onChange={(e) =>
              patch({
                titleOverlayIntroSeconds: Math.max(0, Math.min(15, Number(e.target.value) || 0)),
              })
            }
            className="w-20 rounded-xl border border-border bg-canvas px-2.5 py-1.5 text-fg disabled:opacity-50"
          />
        </label>
      </div>

      <p className="rounded-xl border border-border bg-canvas/55 px-3.5 py-2.5 text-[11px] text-muted">
        Cấu hình <strong className="text-fg">Intro Cổng vào (/)</strong> đã được tách sang mục{" "}
        <strong className="text-brand">Hero &amp; Giao diện → Intro Cổng vào (/)</strong> để tách riêng khỏi phần quảng cáo.
      </p>
    </form>
  );
}
