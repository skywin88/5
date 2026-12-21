"use client";

import { useCallback, useMemo } from "react";

import { TrashIcon } from "@/components/ui/icons";

import type {
  AdItem,
  HomeSectionConfig,
  HomeSectionType,
  HomeSectionVariant,
  NavFooterConfig,
  SiteConfig,
  StudioConfig,
  SystemNotice,
  ThemeCardStyle,
  ThemeStylingConfig,
} from "../shared/admin-types";
import { SOURCE_TYPE_OPTIONS } from "../shared/studio-defaults";
import { SiteBrandingPanel } from "./SiteBrandingPanel";

interface MediaPickRequest {
  title: string;
  acceptKind: "all" | "image" | "video";
  onSelectUrl: (url: string) => void;
}

interface LayoutThemeEditorProps {
  mode: "layout" | "branding";
  config: StudioConfig;
  site: SiteConfig | null;
  notices: SystemNotice[];
  ads: AdItem[];
  canEditStudio: boolean;
  canCreateNotice: boolean;
  canDeleteNotice: boolean;
  onChangeConfig: (next: StudioConfig) => void;
  onSiteChange: (next: SiteConfig) => void;
  onNoticesChange: (next: SystemNotice[]) => void;
  onOpenMedia: (req: MediaPickRequest) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

/**
 * Trinh sua Bo cuc trang chu (mode="layout") va Thuong hieu/Dieu huong/Bao tri (mode="branding").
 * Anh nen/Chu de va Hieu ung 4 mua da duoc tach sang AppearanceThemePanel va SeasonalEffectsPanel.
 */
export function LayoutThemeEditor({
  mode,
  config,
  site,
  notices,
  ads,
  canEditStudio,
  canCreateNotice,
  canDeleteNotice,
  onChangeConfig,
  onSiteChange,
  onNoticesChange,
  onOpenMedia,
  onNotify,
}: LayoutThemeEditorProps) {
  const sortedSections = useMemo(
    () => [...config.sections].sort((a, b) => a.order - b.order),
    [config.sections],
  );

  const patchTheme = useCallback(
    (patch: Partial<ThemeStylingConfig>) => {
      const nextTheme = { ...config.theme, ...patch };
      onChangeConfig({ ...config, theme: nextTheme });
    },
    [config, onChangeConfig],
  );

  const patchNavFooter = useCallback(
    (patch: Partial<NavFooterConfig>) => {
      const nextNav = { ...config.navFooter, ...patch };
      onChangeConfig({ ...config, navFooter: nextNav });
      if (site && patch.footerText !== undefined) {
        onSiteChange({ ...site, footerText: patch.footerText });
      }
    },
    [config, onChangeConfig, onSiteChange, site],
  );

  const updateSections = useCallback(
    (nextList: HomeSectionConfig[]) => {
      onChangeConfig({
        ...config,
        sections: nextList.map((item, idx) => ({ ...item, order: idx + 1 })),
      });
    },
    [config, onChangeConfig],
  );

  const moveSection = useCallback(
    (index: number, delta: -1 | 1) => {
      const target = index + delta;
      if (target < 0 || target >= sortedSections.length) return;
      const next = [...sortedSections];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      updateSections(next);
    },
    [sortedSections, updateSections],
  );

  const patchSection = useCallback(
    (id: string, patch: Partial<HomeSectionConfig>) => {
      updateSections(sortedSections.map((s) => (s.id === id ? { ...s, ...patch } : s)));
    },
    [sortedSections, updateSections],
  );

  const addSection = useCallback(
    (type: HomeSectionType) => {
      const id = `${type}-${Date.now()}`;
      const newSec: HomeSectionConfig =
        type === "ad_row"
          ? { id, type, title: "Tài trợ nổi bật", sourceType: "ad_row", variant: "landscape", numbered: false, limit: 1, enabled: true, order: sortedSections.length + 1, adId: ads[0]?.id ?? null }
          : type === "recommended"
            ? { id, type, title: "Đề xuất theo gu của bạn", sourceType: "recommended", variant: "landscape", numbered: false, limit: 12, enabled: true, order: sortedSections.length + 1, adId: null }
            : type === "spotlight"
              ? { id, type, title: "Tiêu điểm chọn lọc", sourceType: "spotlight", variant: "landscape", numbered: false, limit: 2, enabled: true, order: sortedSections.length + 1, adId: null }
              : type === "community_highlights"
                ? { id, type, title: "Cộng đồng & Bình luận", sourceType: "community_highlights", variant: "landscape", numbered: false, limit: 8, enabled: true, order: sortedSections.length + 1, adId: null }
                : { id, type, title: "Hàng phim mới", sourceType: "latest", variant: "portrait", numbered: false, limit: 18, enabled: true, order: sortedSections.length + 1, adId: null };
      updateSections([...sortedSections, newSec]);
    },
    [ads, sortedSections, updateSections],
  );

  const removeSection = useCallback(
    (id: string) => updateSections(sortedSections.filter((s) => s.id !== id)),
    [sortedSections, updateSections],
  );

  if (mode === "layout") {
    const rowAds = [...ads].sort((a, b) => (a.placement === "inline_section" ? 0 : 1) - (b.placement === "inline_section" ? 0 : 1));
    return (
      <div className="space-y-5 text-xs">
        <section className="space-y-3 rounded-2xl border border-border bg-surface/80 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-fg">Bố cục các Hàng trang chủ ({sortedSections.length})</h3>
              <p className="mt-0.5 text-[11px] text-muted">Sắp xếp thứ tự hiển thị, đổi nguồn phim hoặc chèn Hàng Quảng cáo xen kẽ.</p>
            </div>
            {canEditStudio && (
              <div className="flex flex-wrap gap-1.5">
                <button type="button" onClick={() => addSection("carousel")} className="rounded-full bg-brand px-3 py-1.5 font-bold text-brand-fg">+ Hàng phim</button>
                <button type="button" onClick={() => addSection("recommended")} className="rounded-full border border-brand/50 bg-brand/15 px-3 py-1.5 font-semibold text-brand">+ Đề xuất gu</button>
                <button type="button" onClick={() => addSection("spotlight")} className="rounded-full border border-border bg-chip px-3 py-1.5 font-semibold text-fg">+ Tiêu điểm</button>
                <button type="button" onClick={() => addSection("community_highlights")} className="rounded-full border border-border bg-chip px-3 py-1.5 font-semibold text-fg">+ Cộng đồng</button>
                <button type="button" onClick={() => addSection("ad_row")} className="rounded-full border border-amber-400/50 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-300">+ Hàng QC (ad_row)</button>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            {sortedSections.map((sec, idx) => (
              <div key={sec.id} className="space-y-2.5 rounded-xl border border-border bg-canvas/65 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="grid size-6 place-items-center rounded-full bg-chip text-[11px] font-bold text-fg">{idx + 1}</span>
                    <span className="rounded-full bg-brand/15 px-2 py-0.5 text-[10px] font-bold uppercase text-brand">{sec.type}</span>
                    <label className="flex items-center gap-1.5 font-semibold text-fg">
                      <input type="checkbox" disabled={!canEditStudio} checked={sec.enabled} onChange={(e) => patchSection(sec.id, { enabled: e.target.checked })} />
                      Hiển thị
                    </label>
                  </div>
                  {canEditStudio && (
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => moveSection(idx, -1)} disabled={idx === 0} className="rounded border border-border px-2 py-0.5 disabled:opacity-30">↑</button>
                      <button type="button" onClick={() => moveSection(idx, 1)} disabled={idx === sortedSections.length - 1} className="rounded border border-border px-2 py-0.5 disabled:opacity-30">↓</button>
                      {sec.type !== "categories" && sec.type !== "continue_watching" && (
                        <button type="button" aria-label="Xoá hàng" onClick={() => removeSection(sec.id)} className="rounded p-1 text-muted hover:text-red-400">
                          <TrashIcon width={13} height={13} />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  <label className="block sm:col-span-2">
                    <span className="text-muted">Tiêu đề hàng</span>
                    <input disabled={!canEditStudio} value={sec.title} onChange={(e) => patchSection(sec.id, { title: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-1.5 text-fg" />
                  </label>

                  {sec.type === "ad_row" ? (
                    <label className="block sm:col-span-2">
                      <span className="text-muted">Chiến dịch quảng cáo gắn kèm</span>
                      <select disabled={!canEditStudio} value={sec.adId ?? ""} onChange={(e) => patchSection(sec.id, { adId: e.target.value || null })} className="mt-1 w-full rounded-xl border border-border bg-surface px-3 py-1.5 text-fg">
                        <option value="">-- Chọn chiến dịch quảng cáo --</option>
                        {rowAds.map((ad) => (
                          <option key={ad.id} value={ad.id}>[{ad.placement}] {ad.title} {ad.isActive ? "" : "(Đang tắt)"}</option>
                        ))}
                      </select>
                    </label>
                  ) : sec.type === "carousel" ? (
                    <>
                      <label className="block">
                        <span className="text-muted">Nguồn dữ liệu (sourceType)</span>
                        <select disabled={!canEditStudio} value={SOURCE_TYPE_OPTIONS.some((o) => o.value === sec.sourceType) ? sec.sourceType : "__custom__"} onChange={(e) => { if (e.target.value !== "__custom__") patchSection(sec.id, { sourceType: e.target.value }); }} className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg">
                          {SOURCE_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                          <option value="__custom__">Tuỳ chỉnh ({sec.sourceType})</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-muted">Kiểu thẻ (Variant)</span>
                        <select disabled={!canEditStudio} value={sec.variant} onChange={(e) => patchSection(sec.id, { variant: e.target.value as HomeSectionVariant })} className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg">
                          <option value="landscape">Ngang (16:9)</option>
                          <option value="portrait">Poster dọc (2:3)</option>
                          <option value="featured-portrait">Poster nổi bật (Top)</option>
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-muted">Giới hạn phim</span>
                        <input type="number" min={4} max={24} disabled={!canEditStudio} value={sec.limit} onChange={(e) => patchSection(sec.id, { limit: Number(e.target.value) || 18 })} className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg" />
                      </label>
                      <label className="flex items-center gap-2 pt-4 text-fg">
                        <input type="checkbox" disabled={!canEditStudio} checked={sec.numbered} onChange={(e) => patchSection(sec.id, { numbered: e.target.checked })} />
                        Đánh số thứ tự 1–10
                      </label>
                    </>
                  ) : (
                    <label className="block">
                      <span className="text-muted">Số mục tối đa</span>
                      <input type="number" min={4} max={24} disabled={!canEditStudio} value={sec.limit} onChange={(e) => patchSection(sec.id, { limit: Number(e.target.value) || 6 })} className="mt-1 w-full rounded-xl border border-border bg-surface px-2.5 py-1.5 text-fg" />
                    </label>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="grid gap-3 rounded-2xl border border-border bg-surface/80 p-5 sm:grid-cols-4">
          <h3 className="text-sm font-bold text-fg sm:col-span-4">Lưới thẻ phim &amp; Tương tác</h3>
          <label className="block">
            <span className="text-muted">Kiểu thẻ toàn trang</span>
            <select disabled={!canEditStudio} value={config.theme.cardStyle} onChange={(e) => patchTheme({ cardStyle: e.target.value as ThemeCardStyle })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg">
              <option value="auto">Tự động theo hàng</option>
              <option value="portrait">Luôn Poster dọc</option>
              <option value="landscape">Luôn Backdrop ngang</option>
            </select>
          </label>
          <label className="block">
            <span className="text-muted">Số cột Desktop</span>
            <input type="number" min={3} max={6} disabled={!canEditStudio} value={config.theme.gridColumnsDesktop} onChange={(e) => patchTheme({ gridColumnsDesktop: Number(e.target.value) || 5 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
          </label>
          <label className="block">
            <span className="text-muted">Số cột Mobile</span>
            <input type="number" min={2} max={3} disabled={!canEditStudio} value={config.theme.gridColumnsMobile} onChange={(e) => patchTheme({ gridColumnsMobile: Number(e.target.value) || 2 })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
          </label>
          <label className="flex items-center gap-2 pt-4 font-semibold text-fg">
            <input type="checkbox" disabled={!canEditStudio} checked={config.theme.enableHoverPreview} onChange={(e) => patchTheme({ enableHoverPreview: e.target.checked })} />
            Hover Preview Card
          </label>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5 text-xs">
      <section className="grid gap-3 rounded-2xl border border-border bg-surface/80 p-5 sm:grid-cols-2">
        <h3 className="text-sm font-bold text-fg sm:col-span-2">Thanh điều hướng &amp; Chân trang (Studio)</h3>
        <label className="block sm:col-span-2">
          <span className="text-muted">Chữ gợi ý ô tìm kiếm</span>
          <input disabled={!canEditStudio} value={config.navFooter.searchPlaceholder} onChange={(e) => patchNavFooter({ searchPlaceholder: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </label>
        <label className="block">
          <span className="text-muted">Dòng chân trang (Footer text)</span>
          <input disabled={!canEditStudio} value={config.navFooter.footerText} onChange={(e) => patchNavFooter({ footerText: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </label>
        <label className="block">
          <span className="text-muted">Miễn trừ trách nhiệm</span>
          <input disabled={!canEditStudio} value={config.navFooter.footerDisclaimer} onChange={(e) => patchNavFooter({ footerDisclaimer: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </label>
        <label className="flex items-center gap-2 text-fg">
          <input type="checkbox" disabled={!canEditStudio} checked={config.navFooter.hideTvLink} onChange={(e) => patchNavFooter({ hideTvLink: e.target.checked })} />
          Ẩn liên kết Truyền hình trên menu
        </label>
        <label className="flex items-center gap-2 text-fg">
          <input type="checkbox" disabled={!canEditStudio} checked={config.navFooter.hideWatchRoomLink} onChange={(e) => patchNavFooter({ hideWatchRoomLink: e.target.checked })} />
          Ẩn liên kết Xem Chung trên menu
        </label>
        <label className="flex items-center gap-2 text-fg">
          <input type="checkbox" disabled={!canEditStudio} checked={Boolean(config.navFooter.hideShortDramaLink)} onChange={(e) => patchNavFooter({ hideShortDramaLink: e.target.checked })} />
          Ẩn mục Phim Ngắn (AI Drama) trên web
        </label>

        <div className="space-y-3 border-t border-border pt-3 sm:col-span-2">
          <div>
            <h4 className="font-bold text-fg">Cụm QR &amp; Logo Signal ở Chân trang (Footer)</h4>
            <p className="mt-0.5 text-[11px] text-muted">
              Bật/tắt độc lập ảnh QR và logo Signal đứng cạnh ở Footer, đồng thời cấu hình đường dẫn khi người xem bấm vào.
            </p>
          </div>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-fg">
              <input
                type="checkbox"
                disabled={!canEditStudio}
                checked={config.navFooter.footerQrEnabled !== false}
                onChange={(e) => patchNavFooter({ footerQrEnabled: e.target.checked })}
              />
              Hiện ảnh 1 (Mã QR Signal)
            </label>
            <label className="flex items-center gap-2 text-fg">
              <input
                type="checkbox"
                disabled={!canEditStudio}
                checked={config.navFooter.footerSignalBadgeEnabled !== false}
                onChange={(e) => patchNavFooter({ footerSignalBadgeEnabled: e.target.checked })}
              />
              Hiện ảnh 2 (Logo Signal bo tròn)
            </label>
          </div>
          <label className="block">
            <span className="text-muted">Đường dẫn nhóm Signal khi bấm vào QR / Logo</span>
            <input
              disabled={!canEditStudio}
              value={config.navFooter.footerSignalUrl ?? ""}
              onChange={(e) => patchNavFooter({ footerSignalUrl: e.target.value })}
              placeholder="https://signal.group/..."
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>
        </div>
      </section>

      <SiteBrandingPanel
        site={site}
        notices={notices}
        canEditStudio={canEditStudio}
        canCreateNotice={canCreateNotice}
        canDeleteNotice={canDeleteNotice}
        onSiteChange={onSiteChange}
        onNoticesChange={onNoticesChange}
        onOpenMedia={onOpenMedia}
        onNotify={onNotify}
      />
    </div>
  );
}
