"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { CheckIcon, TrashIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser, type MediaAssetItem } from "../shared/admin-types";
import { getStreamingOverview, patchPlayerInfraConfig } from "../shared/cms-streaming-api";
import {
  DEFAULT_PLAYER_INFRA_CONFIG,
  type PlayerInfraConfig,
} from "../shared/cms-streaming-types";
import { MediaLibraryModal } from "../studio/MediaLibraryModal";

interface WebIntroAdminPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

/**
 * Bang quan ly Video Intro Mo Web chuyen biet (tach khoi PlayerConfigPanel),
 * cho phep bat/tat, chon video PC/Mobile qua Upload, R2, Cloudflare Worker API, Stream, Custom Domain hoac Embed.
 */
export function WebIntroAdminPanel({ user, round, onNotify }: WebIntroAdminPanelProps) {
  const [baseConfig, setBaseConfig] = useState<PlayerInfraConfig>(DEFAULT_PLAYER_INFRA_CONFIG);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [mediaPicker, setMediaPicker] = useState<null | {
    field: "webIntroUrl" | "webIntroMobileUrl";
    folder: "videos/pc" | "videos/mobile";
    title: string;
  }>(null);

  const canEdit =
    hasAdminPerm(user, "studio", "edit") ||
    hasAdminPerm(user, "streaming", "edit") ||
    hasAdminPerm(user, "ads", "edit");
  const canUploadMedia =
    hasAdminPerm(user, "studio", "create") ||
    hasAdminPerm(user, "streaming", "create") ||
    hasAdminPerm(user, "ads", "create");
  const canDeleteMedia = hasAdminPerm(user, "studio", "delete");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const overview = await getStreamingOverview();
        if (cancelled) return;
        setBaseConfig(overview.playerConfig);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Không tải được cấu hình Intro Video.",
          );
        }
      } finally {
        if (!cancelled) setLoaded(true);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const patch = useCallback((next: Partial<PlayerInfraConfig>) => {
    setBaseConfig((prev) => ({ ...prev, ...next }));
  }, []);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || saving) return;
      setSaving(true);
      try {
        const introPatch: Partial<PlayerInfraConfig> = {
          webIntroEnabled: Boolean(baseConfig.webIntroEnabled),
          webIntroUrl: (baseConfig.webIntroUrl ?? "").trim(),
          webIntroMobileUrl: (baseConfig.webIntroMobileUrl ?? "").trim(),
          webIntroSkipAfterSec: Math.max(
            0,
            Math.min(30, Math.round(baseConfig.webIntroSkipAfterSec ?? 5)),
          ),
        };
        const saved = await patchPlayerInfraConfig(introPatch);
        setBaseConfig(saved);
        broadcastLiveConfigSync();
        onNotify("ok", "Đã lưu cấu hình Intro Video (Mở web) & đồng bộ Live.");
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError
            ? err.message
            : "Không lưu được cấu hình Intro Video.",
        );
      } finally {
        setSaving(false);
      }
    },
    [baseConfig, canEdit, onNotify, saving],
  );

  if (loadError) {
    return (
      <p className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {loadError}
      </p>
    );
  }

  if (!loaded) {
    return <div className="skeleton h-64 rounded-2xl" />;
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-5 rounded-2xl border border-border bg-surface/85 p-5 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-fg">Intro Cổng vào Website (/)</h2>
          <p className="mt-0.5 text-[11px] text-muted">
            Phát ngay (luôn có tiếng) mỗi khi người dùng bấm nút Xem Ngay tại trang giới thiệu (/) trước khi vào{" "}
            <code className="text-fg">/phimhay</code>. Không phát khi tải lại hoặc vào thẳng{" "}
            <code className="text-fg">/phimhay</code>. Hỗ trợ Upload/Thư viện (
            <code className="text-fg">/api/media/...</code>), Cloudflare R2{" "}
            <code className="text-fg">.m3u8</code>/<code className="text-fg">.mp4</code>, Cloudflare Worker API, Cloudflare Stream, Custom Domain và Embed.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 rounded-full border border-border bg-canvas px-3 py-1.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEdit}
              checked={Boolean(baseConfig.webIntroEnabled)}
              onChange={(e) => patch({ webIntroEnabled: e.target.checked })}
            />
            <span>Bật Intro cổng vào</span>
          </label>
          {canEdit && (
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
            >
              <CheckIcon width={14} height={14} />
              <span>{saving ? "Đang lưu…" : "Lưu Intro Video"}</span>
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block space-y-1.5">
          <span className="font-semibold text-muted">
            Video Intro PC (Upload / R2 / Cloudflare API / Stream / Custom Domain / Embed)
          </span>
          <div className="flex flex-wrap gap-1.5">
            <input
              disabled={!canEdit}
              value={baseConfig.webIntroUrl ?? ""}
              onChange={(e) => patch({ webIntroUrl: e.target.value })}
              placeholder="https://.../intro.m3u8 hoặc /api/media/..."
              className="min-w-[180px] flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
            />
            {canEdit && (
              <button
                type="button"
                onClick={() =>
                  setMediaPicker({
                    field: "webIntroUrl",
                    folder: "videos/pc",
                    title: "Chọn / Tải lên Video Intro PC",
                  })
                }
                className="shrink-0 rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50"
              >
                Thư viện / Tải lên
              </button>
            )}
            {canEdit && Boolean(baseConfig.webIntroUrl) && (
              <button
                type="button"
                aria-label="Xoá URL Intro PC"
                onClick={() => patch({ webIntroUrl: "" })}
                className="grid shrink-0 place-items-center rounded-xl border border-border bg-canvas px-2.5 text-muted hover:border-red-400/50 hover:text-red-300"
              >
                <TrashIcon width={14} height={14} />
              </button>
            )}
          </div>
        </label>

        <label className="block space-y-1.5">
          <span className="font-semibold text-muted">
            Video Intro Mobile (tuỳ chọn — để trống sẽ dùng bản PC)
          </span>
          <div className="flex flex-wrap gap-1.5">
            <input
              disabled={!canEdit}
              value={baseConfig.webIntroMobileUrl ?? ""}
              onChange={(e) => patch({ webIntroMobileUrl: e.target.value })}
              placeholder="https://.../intro-mobile.mp4 hoặc YouTube Shorts..."
              className="min-w-[180px] flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg disabled:opacity-60"
            />
            {canEdit && (
              <button
                type="button"
                onClick={() =>
                  setMediaPicker({
                    field: "webIntroMobileUrl",
                    folder: "videos/mobile",
                    title: "Chọn / Tải lên Video Intro Mobile",
                  })
                }
                className="shrink-0 rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50"
              >
                Thư viện / Tải lên
              </button>
            )}
            {canEdit && Boolean(baseConfig.webIntroMobileUrl) && (
              <button
                type="button"
                aria-label="Xoá URL Intro Mobile"
                onClick={() => patch({ webIntroMobileUrl: "" })}
                className="grid shrink-0 place-items-center rounded-xl border border-border bg-canvas px-2.5 text-muted hover:border-red-400/50 hover:text-red-300"
              >
                <TrashIcon width={14} height={14} />
              </button>
            )}
          </div>
        </label>
      </div>

      <label className="block rounded-xl border border-border bg-canvas/55 p-3.5">
        <div className="flex items-center justify-between text-muted">
          <span>
            Số giây chờ trước khi hiện nút Bỏ qua (0–30 giây · 0 = cho phép Bỏ qua ngay)
          </span>
          <span className="font-mono font-bold text-brand">
            {baseConfig.webIntroSkipAfterSec ?? 5}s
          </span>
        </div>
        <div className="mt-2 flex items-center gap-3">
          <input
            type="range"
            min={0}
            max={30}
            step={1}
            disabled={!canEdit}
            value={baseConfig.webIntroSkipAfterSec ?? 5}
            onChange={(e) => patch({ webIntroSkipAfterSec: Number(e.target.value) })}
            className="flex-1 accent-[var(--brand)]"
          />
          <input
            type="number"
            min={0}
            max={30}
            disabled={!canEdit}
            value={baseConfig.webIntroSkipAfterSec ?? 5}
            onChange={(e) =>
              patch({
                webIntroSkipAfterSec: Math.max(0, Math.min(30, Number(e.target.value) || 0)),
              })
            }
            className="w-20 rounded-xl border border-border bg-surface px-2.5 py-1.5 text-center text-fg disabled:opacity-60"
          />
        </div>
      </label>

      <MediaLibraryModal
        open={Boolean(mediaPicker)}
        acceptKind="video"
        targetFolder={mediaPicker?.folder}
        title={mediaPicker?.title ?? "Chọn Video Intro"}
        canUpload={canUploadMedia}
        canDelete={canDeleteMedia}
        onClose={() => setMediaPicker(null)}
        onSelect={(asset: MediaAssetItem) => {
          if (mediaPicker) {
            patch({ [mediaPicker.field]: asset.publicUrl });
          }
          setMediaPicker(null);
        }}
        onNotify={onNotify}
      />
    </form>
  );
}
