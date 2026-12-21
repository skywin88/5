"use client";

import { useCallback, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { TrashIcon } from "@/components/ui/icons";

import {
  addSystemNotice,
  AdminApiError,
  deleteSystemNotice,
  saveAdminSiteConfig,
} from "../shared/admin-api";
import type { SiteConfig, SystemNotice } from "../shared/admin-types";

interface MediaPickRequest {
  title: string;
  acceptKind: "all" | "image" | "video";
  onSelectUrl: (url: string) => void;
}

interface SiteBrandingPanelProps {
  site: SiteConfig | null;
  notices: SystemNotice[];
  canEditStudio: boolean;
  canCreateNotice: boolean;
  canDeleteNotice: boolean;
  onSiteChange: (next: SiteConfig) => void;
  onNoticesChange: (next: SystemNotice[]) => void;
  onOpenMedia: (req: MediaPickRequest) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

export function SiteBrandingPanel({
  site,
  notices,
  canEditStudio,
  canCreateNotice,
  canDeleteNotice,
  onSiteChange,
  onNoticesChange,
  onOpenMedia,
  onNotify,
}: SiteBrandingPanelProps) {
  const [savingSite, setSavingSite] = useState(false);
  const [savingNotice, setSavingNotice] = useState(false);
  const [noticeForm, setNoticeForm] = useState({ title: "", message: "", target: "all" });

  const handleSaveSite = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!site || !canEditStudio || savingSite) return;
      setSavingSite(true);
      try {
        const saved = await saveAdminSiteConfig(site);
        onSiteChange(saved);
        broadcastLiveConfigSync();
        onNotify("ok", "Đã lưu cấu hình thương hiệu, thông báo đầu trang & bảo trì.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được cấu hình.");
      } finally {
        setSavingSite(false);
      }
    },
    [canEditStudio, onNotify, onSiteChange, savingSite, site],
  );

  const handleAddNotice = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canCreateNotice || savingNotice) return;
      setSavingNotice(true);
      try {
        const created = await addSystemNotice(noticeForm);
        onNoticesChange([created, ...notices]);
        setNoticeForm({ title: "", message: "", target: "all" });
        broadcastLiveConfigSync();
        onNotify("ok", "Đã phát thông báo hệ thống tới người xem.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không gửi được thông báo.");
      } finally {
        setSavingNotice(false);
      }
    },
    [canCreateNotice, noticeForm, notices, onNoticesChange, onNotify, savingNotice],
  );

  const handleDeleteNotice = useCallback(
    async (id: string) => {
      if (!canDeleteNotice) return;
      try {
        await deleteSystemNotice(id);
        onNoticesChange(notices.filter((n) => n.id !== id));
        broadcastLiveConfigSync();
        onNotify("ok", "Đã xoá thông báo.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được thông báo.");
      }
    },
    [canDeleteNotice, notices, onNoticesChange, onNotify],
  );

  if (!site) {
    return <div className="skeleton h-48 rounded-2xl" />;
  }

  return (
    <div className="space-y-5 text-xs">
      <form onSubmit={handleSaveSite} className="grid gap-3 rounded-2xl border border-border bg-surface/80 p-5 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <h3 className="text-sm font-bold text-fg">Thương hiệu Toàn cục, Thanh thông báo &amp; Bảo trì</h3>
          <p className="mt-0.5 text-[11px] text-muted">
            Áp dụng tức thì qua `/api/admin/site-config` (không cần qua quy trình nháp).
          </p>
        </div>

        <label className="block">
          <span className="text-muted">Tên thương hiệu</span>
          <input disabled={!canEditStudio} value={site.siteName} onChange={(e) => onSiteChange({ ...site, siteName: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </label>
        <label className="block">
          <span className="text-muted">Khẩu hiệu (Slogan)</span>
          <input disabled={!canEditStudio} value={site.siteSlogan} onChange={(e) => onSiteChange({ ...site, siteSlogan: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </label>

        <label className="block">
          <span className="text-muted">Logo URL</span>
          <div className="mt-1 flex gap-1.5">
            <input disabled={!canEditStudio} value={site.logoUrl} onChange={(e) => onSiteChange({ ...site, logoUrl: e.target.value })} placeholder="/images/logo.png hoặc https://..." className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            {canEditStudio && (
              <button type="button" onClick={() => onOpenMedia({ title: "Chọn Logo thương hiệu", acceptKind: "image", onSelectUrl: (url) => onSiteChange({ ...site, logoUrl: url }) })} className="shrink-0 rounded-xl border border-border bg-chip px-2.5 py-2 font-semibold text-fg hover:border-brand/50">
                Thư viện
              </button>
            )}
          </div>
        </label>

        <label className="block">
          <span className="text-muted">Favicon URL</span>
          <div className="mt-1 flex gap-1.5">
            <input disabled={!canEditStudio} value={site.faviconUrl} onChange={(e) => onSiteChange({ ...site, faviconUrl: e.target.value })} placeholder="/favicon.ico hoặc https://..." className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            {canEditStudio && (
              <button type="button" onClick={() => onOpenMedia({ title: "Chọn Favicon", acceptKind: "image", onSelectUrl: (url) => onSiteChange({ ...site, faviconUrl: url }) })} className="shrink-0 rounded-xl border border-border bg-chip px-2.5 py-2 font-semibold text-fg hover:border-brand/50">
                Thư viện
              </button>
            )}
          </div>
        </label>

        <div className="space-y-2 border-t border-border pt-3 sm:col-span-2">
          <label className="flex items-center gap-2 font-semibold text-fg">
            <input type="checkbox" disabled={!canEditStudio} checked={site.headerAnnouncementEnabled} onChange={(e) => onSiteChange({ ...site, headerAnnouncementEnabled: e.target.checked })} />
            Hiện thanh thông báo nổi ở đầu trang
          </label>
          <input disabled={!canEditStudio} value={site.headerAnnouncementText} onChange={(e) => onSiteChange({ ...site, headerAnnouncementText: e.target.value })} placeholder="Nội dung thông báo đầu trang..." className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
          <input disabled={!canEditStudio} value={site.headerAnnouncementLink} onChange={(e) => onSiteChange({ ...site, headerAnnouncementLink: e.target.value })} placeholder="Link khi bấm vào thông báo (tuỳ chọn)" className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </div>

        <div className="space-y-2 border-t border-border pt-3 sm:col-span-2">
          <label className="flex items-center gap-2 font-semibold text-fg">
            <input
              type="checkbox"
              disabled={!canEditStudio}
              checked={site.footerBadgeEnabled !== false}
              onChange={(e) => onSiteChange({ ...site, footerBadgeEnabled: e.target.checked })}
            />
            Hiện huy hiệu Việt Nam ở chân trang
          </label>
          <label className="block">
            <span className="text-muted">Chữ hiển thị trong huy hiệu chân trang</span>
            <input
              disabled={!canEditStudio}
              value={site.footerBadgeText ?? "Việt Nam Tôi Yêu"}
              onChange={(e) => onSiteChange({ ...site, footerBadgeText: e.target.value })}
              placeholder="Ví dụ: Việt Nam Tôi Yêu"
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>
        </div>

        <label className="block sm:col-span-2">
          <span className="text-muted">Lưu ý ngay dưới trình phát</span>
          <input disabled={!canEditStudio} value={site.playerNoticeText} onChange={(e) => onSiteChange({ ...site, playerNoticeText: e.target.value })} className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </label>

        <label className="block sm:col-span-2">
          <span className="text-muted">Nguồn chính Kho phim mặc định</span>
          <select
            disabled={!canEditStudio}
            value={
              site.defaultBrowseProvider === "cms" || site.defaultBrowseProvider === "homelab"
                ? site.defaultBrowseProvider
                : "kkphim"
            }
            onChange={(e) => onSiteChange({ ...site, defaultBrowseProvider: e.target.value })}
            className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
          >
            <option value="kkphim">Server #1 (KKPhim)</option>
            <option value="cms">Kho Phim Nội Bộ (CMS)</option>
            <option value="homelab">Kho Riêng (Homelab)</option>
          </select>
        </label>

        <div className="space-y-2 border-t border-border pt-3 sm:col-span-2">
          <label className="flex items-center gap-2 font-semibold text-amber-300">
            <input type="checkbox" disabled={!canEditStudio} checked={site.maintenanceMode} onChange={(e) => onSiteChange({ ...site, maintenanceMode: e.target.checked })} />
            Bật chế độ bảo trì toàn trang
          </label>
          <input disabled={!canEditStudio} value={site.maintenanceMessage} onChange={(e) => onSiteChange({ ...site, maintenanceMessage: e.target.value })} className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
        </div>

        {canEditStudio && (
          <div className="sm:col-span-2">
            <button type="submit" disabled={savingSite} className="rounded-full bg-brand px-5 py-2 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45">
              {savingSite ? "Đang lưu…" : "Lưu Thương hiệu & Bảo trì"}
            </button>
          </div>
        )}
      </form>

      <section className="space-y-3 rounded-2xl border border-border bg-surface/80 p-5">
        <h3 className="text-sm font-bold text-fg">Bảng thông báo hệ thống ({notices.length})</h3>
        {canCreateNotice && (
          <form onSubmit={handleAddNotice} className="grid gap-2 sm:grid-cols-[1fr_auto]">
            <input required value={noticeForm.title} onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })} placeholder="Tiêu đề thông báo" className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg" />
            <select value={noticeForm.target} onChange={(e) => setNoticeForm({ ...noticeForm, target: e.target.value })} className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg">
              <option value="all">Tất cả người xem</option>
              <option value="vip">Chỉ VIP</option>
            </select>
            <textarea required rows={2} value={noticeForm.message} onChange={(e) => setNoticeForm({ ...noticeForm, message: e.target.value })} placeholder="Nội dung thông báo..." className="rounded-xl border border-border bg-canvas px-3 py-2 text-fg sm:col-span-2" />
            <button type="submit" disabled={savingNotice} className="w-fit rounded-full bg-brand px-4 py-2 font-bold text-brand-fg disabled:opacity-45 sm:col-span-2">
              {savingNotice ? "Đang phát…" : "Phát thông báo ngay"}
            </button>
          </form>
        )}

        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-canvas/60">
          {notices.length === 0 ? (
            <p className="p-3 text-muted">Chưa có thông báo hệ thống nào.</p>
          ) : (
            notices.map((n) => (
              <div key={n.id} className="flex items-start justify-between gap-2 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="font-semibold text-fg">
                    {n.title} <span className="ml-1 rounded bg-chip px-1.5 py-0.5 text-[10px] text-muted">{n.target}</span>
                  </p>
                  <p className="mt-0.5 text-muted">{n.message}</p>
                </div>
                {canDeleteNotice && (
                  <button type="button" aria-label="Xoá thông báo" onClick={() => void handleDeleteNotice(n.id)} className="rounded-full p-1 text-muted hover:text-red-400">
                    <TrashIcon width={14} height={14} />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
