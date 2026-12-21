"use client";

import { useCallback } from "react";

import {
  DEFAULT_THEME_PREVIEW_SETTINGS,
  resolveThemePreviewSettings,
} from "@/lib/movie-preview-cache";

import type {
  SiteConfig,
  StudioConfig,
  ThemeBorderRadiusPreset,
  ThemeFontPreset,
  ThemeStylingConfig,
} from "../shared/admin-types";
import { THEME_PRESETS } from "../shared/studio-defaults";

interface MediaPickRequest {
  title: string;
  acceptKind: "all" | "image" | "video";
  onSelectUrl: (url: string) => void;
}

interface AppearanceThemePanelProps {
  config: StudioConfig;
  site: SiteConfig | null;
  canEditStudio: boolean;
  onChangeConfig: (next: StudioConfig) => void;
  onSiteChange: (next: SiteConfig) => void;
  onOpenMedia: (req: MediaPickRequest) => void;
}

/**
 * Bang chinh Anh nen & Chu de (VIP/Admin Global Background + Brand Color + Font + Bo goc).
 */
export function AppearanceThemePanel({
  config,
  site,
  canEditStudio,
  onChangeConfig,
  onSiteChange,
  onOpenMedia,
}: AppearanceThemePanelProps) {
  const patchTheme = useCallback(
    (patch: Partial<ThemeStylingConfig>) => {
      const nextTheme = { ...config.theme, ...patch };
      onChangeConfig({ ...config, theme: nextTheme });
      if (site && (patch.defaultTheme !== undefined || patch.brandColor !== undefined)) {
        onSiteChange({
          ...site,
          defaultTheme: nextTheme.defaultTheme,
          brandColor: nextTheme.brandColor,
        });
      }
    },
    [config, onChangeConfig, onSiteChange, site],
  );

  const previewSettings = resolveThemePreviewSettings(config.theme);

  return (
    <div className="space-y-5 text-xs">
      {/* Muc rieng tach 2 che do giao dien: Den co dien vs Midnight Slate Cinema UI */}
      <section className="space-y-3 rounded-2xl border border-border bg-surface/80 p-5">
        <div>
          <h3 className="text-sm font-bold text-fg">
            Chế độ Phong cách Giao diện (2 Giao diện tách biệt)
          </h3>
          <p className="mt-0.5 text-[11px] text-muted">
            Chuyển nhanh giữa giao diện nền Đen cổ điển và giao diện điện ảnh Midnight Slate UI mới (vẫn giữ nguyên các nút màu xanh dương, Navbar và thanh tìm kiếm).
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <button
            type="button"
            disabled={!canEditStudio}
            onClick={() => patchTheme({ uiSkinMode: "classic" })}
            className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition ${
              (config.theme.uiSkinMode ?? "classic") === "classic"
                ? "border-brand bg-brand/10 ring-1 ring-brand/40"
                : "border-border bg-canvas/70 hover:border-border/80"
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="font-bold text-fg">1. Giao diện Đen Cổ Điển (Classic)</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  (config.theme.uiSkinMode ?? "classic") === "classic"
                    ? "bg-brand text-brand-fg"
                    : "bg-chip text-muted"
                }`}
              >
                {(config.theme.uiSkinMode ?? "classic") === "classic" ? "Đang bật" : "Chọn"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-4 rounded border border-white/15 bg-[#06070b]" title="#06070b" />
              <span className="size-4 rounded border border-white/15 bg-[#12141c]" title="#12141c" />
              <span className="size-4 rounded border border-white/15 bg-[#262c3a]" title="#262c3a" />
              <span className="text-[11px] text-muted">Nền đen #06070B · Hero &amp; Footer nguyên bản</span>
            </div>
          </button>

          <button
            type="button"
            disabled={!canEditStudio}
            onClick={() => patchTheme({ uiSkinMode: "midnight_slate" })}
            className={`flex flex-col items-start gap-2 rounded-2xl border p-4 text-left transition ${
              config.theme.uiSkinMode === "midnight_slate"
                ? "border-brand bg-brand/10 ring-1 ring-brand/40"
                : "border-border bg-canvas/70 hover:border-border/80"
            }`}
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="font-bold text-fg">2. Midnight Slate Cinema UI (Mới)</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  config.theme.uiSkinMode === "midnight_slate"
                    ? "bg-brand text-brand-fg"
                    : "bg-chip text-muted"
                }`}
              >
                {config.theme.uiSkinMode === "midnight_slate" ? "Đang bật" : "Chọn"}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="size-4 rounded border border-white/15 bg-[#191B24]" title="#191B24" />
              <span className="size-4 rounded border border-white/15 bg-[#222530]" title="#222530" />
              <span className="size-4 rounded border border-white/15 bg-[#0F1117]" title="#0F1117" />
              <span className="size-4 rounded border border-white/15 bg-[#FFD875]" title="#FFD875" />
              <span className="text-[11px] text-muted">Nền #191B24 · Hero 5 lớp · Footer #0F1117</span>
            </div>
          </button>
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">
              Bảng màu, Phông chữ &amp; Bo góc (Theme Tokens)
            </h3>
            <p className="mt-0.5 text-[11px] text-muted">
              Điều chỉnh màu nhấn thương hiệu, giao diện sáng/tối mặc định, bo góc thẻ phim và font chữ.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {THEME_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                disabled={!canEditStudio}
                onClick={() =>
                  patchTheme({
                    brandColor: preset.brandColor,
                    lightBrandColor: preset.lightBrandColor,
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-2.5 py-1 font-semibold text-fg hover:border-brand/50"
              >
                <span
                  style={{ backgroundColor: preset.brandColor }}
                  className="size-3 rounded-full"
                />
                {preset.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block">
            <span className="text-muted">Giao diện mặc định</span>
            <select
              disabled={!canEditStudio}
              value={config.theme.defaultTheme}
              onChange={(e) =>
                patchTheme({ defaultTheme: e.target.value === "light" ? "light" : "dark" })
              }
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="dark">Tối (Dark Cinematic)</option>
              <option value="light">Sáng (Light)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-muted">Màu nhấn Dark (--brand)</span>
            <div className="mt-1 flex gap-2">
              <input
                type="color"
                disabled={!canEditStudio}
                value={config.theme.brandColor}
                onChange={(e) => patchTheme({ brandColor: e.target.value })}
                className="h-9 w-11 rounded-lg border border-border bg-canvas"
              />
              <input
                disabled={!canEditStudio}
                value={config.theme.brandColor}
                onChange={(e) => patchTheme({ brandColor: e.target.value })}
                className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
              />
            </div>
          </label>
          <label className="block">
            <span className="text-muted">Màu nhấn Light</span>
            <div className="mt-1 flex gap-2">
              <input
                type="color"
                disabled={!canEditStudio}
                value={config.theme.lightBrandColor}
                onChange={(e) => patchTheme({ lightBrandColor: e.target.value })}
                className="h-9 w-11 rounded-lg border border-border bg-canvas"
              />
              <input
                disabled={!canEditStudio}
                value={config.theme.lightBrandColor}
                onChange={(e) => patchTheme({ lightBrandColor: e.target.value })}
                className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
              />
            </div>
          </label>
          <label className="block">
            <span className="text-muted">Độ bo góc thẻ</span>
            <select
              disabled={!canEditStudio}
              value={config.theme.borderRadiusPreset}
              onChange={(e) =>
                patchTheme({ borderRadiusPreset: e.target.value as ThemeBorderRadiusPreset })
              }
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="sharp">Góc sắc (Sharp 4px)</option>
              <option value="cinematic">Điện ảnh (Cinematic 14px)</option>
              <option value="pill">Bo mềm (Pill 22px)</option>
            </select>
          </label>
          <label className="block">
            <span className="text-muted">Bộ phông chữ</span>
            <select
              disabled={!canEditStudio}
              value={config.theme.fontPreset}
              onChange={(e) => patchTheme({ fontPreset: e.target.value as ThemeFontPreset })}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="be_vietnam">Be Vietnam Pro</option>
              <option value="playfair">Playfair Editorial</option>
              <option value="system">System UI</option>
            </select>
          </label>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-fg">
                Tùy chỉnh màu từng vùng (HeroBanner → Thân trang → Cuối trang)
              </h4>
              <p className="mt-0.5 text-[11px] text-muted">
                Chỉnh độc lập màu Fade HeroBanner (áp dụng đồng bộ Trang chủ, Anime Studio &amp; Phim Ngắn), nền thân trang, thẻ nổi và Footer. Để trống sẽ dùng màu theo giao diện đang chọn.
              </p>
            </div>
            {canEditStudio && (
              <button
                type="button"
                onClick={() =>
                  patchTheme({
                    heroFadeColor: "",
                    pageBgColor: "",
                    surfaceColor: "",
                    footerBgColor: "",
                    footerElementColor: "",
                  })
                }
                className="rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-semibold text-muted hover:border-brand/50 hover:text-fg"
              >
                Đặt lại mặc định Skin
              </button>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                {
                  key: "heroFadeColor",
                  label: "1. Màu Fade HeroBanner (Studio / Anime / Phim Ngắn)",
                  placeholder: config.theme.uiSkinMode === "midnight_slate" ? "#191B24" : "#06070B",
                },
                {
                  key: "pageBgColor",
                  label: "2. Màu nền Thân trang (--bg-main)",
                  placeholder: config.theme.uiSkinMode === "midnight_slate" ? "#191B24" : "#06070B",
                },
                {
                  key: "surfaceColor",
                  label: "3. Màu Khung danh sách & Thẻ nổi",
                  placeholder: config.theme.uiSkinMode === "midnight_slate" ? "#222530" : "#12141C",
                },
                {
                  key: "footerBgColor",
                  label: "4. Màu nền Cuối trang (Footer)",
                  placeholder: config.theme.uiSkinMode === "midnight_slate" ? "#0F1117" : "#262C3A",
                },
                {
                  key: "footerElementColor",
                  label: "5. Màu khung phần tử / QR Footer",
                  placeholder: "#1A1D26",
                },
              ] as const
            ).map((item) => {
              const rawVal = config.theme[item.key] ?? "";
              const pickerVal = /^#[0-9a-fA-F]{6}$/.test(rawVal) ? rawVal : item.placeholder;
              return (
                <label key={item.key} className="block">
                  <span className="text-muted">{item.label}</span>
                  <div className="mt-1 flex gap-2">
                    <input
                      type="color"
                      disabled={!canEditStudio}
                      value={pickerVal}
                      onChange={(e) => patchTheme({ [item.key]: e.target.value })}
                      className="h-9 w-11 rounded-lg border border-border bg-canvas"
                    />
                    <input
                      disabled={!canEditStudio}
                      value={rawVal}
                      onChange={(e) => patchTheme({ [item.key]: e.target.value })}
                      placeholder={item.placeholder}
                      className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
                    />
                    {canEditStudio && rawVal && (
                      <button
                        type="button"
                        onClick={() => patchTheme({ [item.key]: "" })}
                        className="shrink-0 rounded-xl border border-border bg-canvas px-2 text-[11px] text-muted hover:text-fg"
                        title="Xoá về mặc định"
                      >
                        Mặc định
                      </button>
                    )}
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-bold text-fg">
                Ảnh nền toàn Website (Admin Global Background)
              </h4>
              <p className="mt-0.5 text-[11px] text-muted">
                Áp dụng cho toàn bộ trang công khai. Tách biệt hoàn toàn với ảnh nền cá nhân của tài khoản VIP (VIP có ảnh riêng sẽ ưu tiên ảnh VIP).
              </p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-full border border-border bg-canvas px-3 py-1.5 font-semibold text-fg">
              <input
                type="checkbox"
                disabled={!canEditStudio}
                checked={Boolean(config.theme.siteBackgroundEnabled)}
                onChange={(e) => patchTheme({ siteBackgroundEnabled: e.target.checked })}
              />
              <span>Bật ảnh nền toàn Website</span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              disabled={!canEditStudio}
              value={config.theme.siteBackgroundUrl ?? ""}
              onChange={(e) => patchTheme({ siteBackgroundUrl: e.target.value })}
              placeholder="https://... hoặc /api/media/... (Cloudflare R2 / Custom Domain / Upload)"
              className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
            {canEditStudio && (
              <button
                type="button"
                onClick={() =>
                  onOpenMedia({
                    title: "Chọn ảnh nền toàn Website",
                    acceptKind: "image",
                    onSelectUrl: (url) =>
                      patchTheme({ siteBackgroundUrl: url, siteBackgroundEnabled: true }),
                  })
                }
                className="shrink-0 rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50"
              >
                Chọn ảnh / Tải lên
              </button>
            )}
            {canEditStudio && Boolean(config.theme.siteBackgroundUrl) && (
              <button
                type="button"
                onClick={() =>
                  patchTheme({ siteBackgroundUrl: "", siteBackgroundEnabled: false })
                }
                className="shrink-0 rounded-xl border border-border bg-canvas px-3 py-2 font-semibold text-muted hover:border-red-400/50 hover:text-red-300"
              >
                Xoá
              </button>
            )}
          </div>

          {config.theme.siteBackgroundUrl && (
            <div className="flex items-center gap-3 rounded-xl border border-border bg-canvas/60 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={config.theme.siteBackgroundUrl}
                alt="Xem trước ảnh nền toàn website"
                className="h-14 w-24 shrink-0 rounded-lg object-cover"
              />
              <span className="truncate text-[11px] text-muted">
                {config.theme.siteBackgroundEnabled
                  ? "Đang bật hiển thị ảnh nền toàn Website"
                  : "Đã lưu URL (hiện đang tắt)"}
              </span>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border border-border bg-surface/80 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-fg">
              Xem trước Thẻ Phim Trang Chủ (Movie Card Popup)
            </h3>
            <p className="mt-0.5 text-[11px] text-muted">
              Điều khiển popup xem nhanh trên Desktop (rê chuột), Mobile (bấm mở popup / nhấn giữ / tắt), TV D-pad (focus 400ms), tự phát Trailer và thanh tiến trình.
            </p>
          </div>
          {canEditStudio && (
            <button
              type="button"
              onClick={() => patchTheme({ ...DEFAULT_THEME_PREVIEW_SETTINGS })}
              className="rounded-full border border-border bg-canvas px-3 py-1 text-[11px] font-semibold text-muted hover:border-brand/50 hover:text-fg"
            >
              Mặc định (300ms / 500ms)
            </button>
          )}
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEditStudio}
              checked={previewSettings.enableHoverPreview}
              onChange={(e) => patchTheme({ enableHoverPreview: e.target.checked })}
            />
            <span>Bật xem trước (Tổng)</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEditStudio || !previewSettings.enableHoverPreview}
              checked={previewSettings.previewDesktopEnabled}
              onChange={(e) => patchTheme({ previewDesktopEnabled: e.target.checked })}
            />
            <span>Desktop: Rê chuột mở popup</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEditStudio || !previewSettings.enableHoverPreview}
              checked={previewSettings.previewTvEnabled}
              onChange={(e) => patchTheme({ previewTvEnabled: e.target.checked })}
            />
            <span>TV D-pad / Bàn phím (400ms)</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEditStudio || !previewSettings.enableHoverPreview}
              checked={previewSettings.previewAutoplayTrailer}
              onChange={(e) => patchTheme({ previewAutoplayTrailer: e.target.checked })}
            />
            <span>Tự phát Trailer / Video</span>
          </label>
          <label className="flex items-center gap-2 rounded-xl border border-border bg-canvas/60 px-3 py-2.5 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEditStudio || !previewSettings.enableHoverPreview}
              checked={previewSettings.previewProgressBar}
              onChange={(e) => patchTheme({ previewProgressBar: e.target.checked })}
            />
            <span>Thanh tiến trình mảnh</span>
          </label>
          <label className="block rounded-xl border border-border bg-canvas/60 px-3 py-2">
            <span className="block text-[11px] font-semibold text-muted">Chế độ Popup Mobile</span>
            <select
              disabled={!canEditStudio || !previewSettings.enableHoverPreview}
              value={previewSettings.previewMobilePopupMode}
              onChange={(e) => {
                const mode =
                  e.target.value === "longpress" || e.target.value === "off"
                    ? e.target.value
                    : "tap";
                patchTheme({
                  previewMobilePopupMode: mode,
                  previewMobileEnabled: mode !== "off",
                });
              }}
              className="mt-1 w-full rounded-lg border border-border bg-surface px-2 py-1 text-xs font-semibold text-fg disabled:opacity-45"
            >
              <option value="tap">Bấm mở popup (Mặc định)</option>
              <option value="longpress">Nhấn giữ (Long-Press)</option>
              <option value="off">Tắt trên Mobile</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-border bg-canvas/55 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-fg">Độ trễ rê chuột Desktop (ms)</span>
              <span className="font-mono font-bold text-brand">
                {previewSettings.previewHoverDelayMs} ms
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2.5">
              <input
                type="range"
                min={150}
                max={1500}
                step={10}
                disabled={
                  !canEditStudio ||
                  !previewSettings.enableHoverPreview ||
                  !previewSettings.previewDesktopEnabled
                }
                value={previewSettings.previewHoverDelayMs}
                onChange={(e) => patchTheme({ previewHoverDelayMs: Number(e.target.value) })}
                className="flex-1 accent-[var(--brand)] disabled:opacity-45"
              />
              <input
                type="number"
                min={150}
                max={2000}
                step={10}
                disabled={
                  !canEditStudio ||
                  !previewSettings.enableHoverPreview ||
                  !previewSettings.previewDesktopEnabled
                }
                value={previewSettings.previewHoverDelayMs}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) patchTheme({ previewHoverDelayMs: Math.round(n) });
                }}
                className="w-20 rounded-xl border border-border bg-surface px-2 py-1 text-center font-mono text-fg disabled:opacity-45"
              />
            </div>
          </div>

          <div className="rounded-xl border border-border bg-canvas/55 p-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-fg">Thời gian nhấn giữ Mobile (ms)</span>
              <span className="font-mono font-bold text-brand">
                {previewSettings.previewLongPressMs} ms
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2.5">
              <input
                type="range"
                min={250}
                max={1000}
                step={25}
                disabled={
                  !canEditStudio ||
                  !previewSettings.enableHoverPreview ||
                  previewSettings.previewMobilePopupMode !== "longpress"
                }
                value={previewSettings.previewLongPressMs}
                onChange={(e) => patchTheme({ previewLongPressMs: Number(e.target.value) })}
                className="flex-1 accent-[var(--brand)] disabled:opacity-45"
              />
              <input
                type="number"
                min={250}
                max={1200}
                step={25}
                disabled={
                  !canEditStudio ||
                  !previewSettings.enableHoverPreview ||
                  previewSettings.previewMobilePopupMode !== "longpress"
                }
                value={previewSettings.previewLongPressMs}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n)) patchTheme({ previewLongPressMs: Math.round(n) });
                }}
                className="w-20 rounded-xl border border-border bg-surface px-2 py-1 text-center font-mono text-fg disabled:opacity-45"
              />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
