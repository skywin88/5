"use client";

import { useCallback, useState, type FormEvent } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { TrashIcon } from "@/components/ui/icons";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { GlobeSearchIcon } from "../shared/AdminIcons";
import { saveSeoConfig } from "../shared/ops-monetization-api";
import type { OpsOverview, SeoConfig } from "../shared/ops-monetization-types";
import { MediaLibraryModal } from "../studio/MediaLibraryModal";

interface SeoManagerPanelProps {
  user: AdminAuthUser;
  overview: OpsOverview | null;
  error: string | null;
  onSaved: (nextSeo: SeoConfig) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const TOKENS = ["{name}", "{originName}", "{year}", "{quality}", "{lang}", "{brand}"] as const;
const DEFAULT_ROBOTS = "User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /api/admin/";
const FIELD_CLS =
  "mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60 disabled:opacity-60";

export function SeoManagerPanel({ user, overview, error, onSaved, onNotify }: SeoManagerPanelProps) {
  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
        {error}
      </div>
    );
  }
  if (!overview) return <div className="skeleton h-80 rounded-2xl" />;
  return (
    <SeoManagerForm
      key={JSON.stringify(overview.seo)}
      user={user}
      initial={overview.seo}
      onSaved={onSaved}
      onNotify={onNotify}
    />
  );
}

function SeoManagerForm({
  user,
  initial,
  onSaved,
  onNotify,
}: {
  user: AdminAuthUser;
  initial: SeoConfig;
  onSaved: (nextSeo: SeoConfig) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}) {
  const [form, setForm] = useState<SeoConfig>(() => ({
    ...initial,
    keywords: initial.keywords ?? "",
    googleSiteVerification: initial.googleSiteVerification ?? "",
    allowAdultIndexing: initial.allowAdultIndexing ?? true,
    extraSitemapUrls: [...(initial.extraSitemapUrls ?? [])],
  }));
  const [newSitemapUrl, setNewSitemapUrl] = useState("");
  const [mediaOpen, setMediaOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const canEdit = hasAdminPerm(user, "system", "edit");

  const appendToken = useCallback(
    (field: "movieTitleTemplate" | "movieDescTemplate", token: string) => {
      if (!canEdit) return;
      setForm((prev) => {
        const cur = prev[field] || "";
        return { ...prev, [field]: `${cur}${cur && !cur.endsWith(" ") ? " " : ""}${token}` };
      });
    },
    [canEdit],
  );

  const handleAddSitemap = useCallback(() => {
    const clean = newSitemapUrl.trim();
    if (!clean) return;
    setForm((prev) =>
      prev.extraSitemapUrls.includes(clean)
        ? prev
        : { ...prev, extraSitemapUrls: [...prev.extraSitemapUrls, clean] },
    );
    setNewSitemapUrl("");
  }, [newSitemapUrl]);

  const handleSubmit = useCallback(
    async (event: FormEvent) => {
      event.preventDefault();
      if (!canEdit || saving) return;
      setSaving(true);
      try {
        const saved = await saveSeoConfig({
          ...form,
          canonicalBaseUrl: form.canonicalBaseUrl.trim(),
          defaultTitle: form.defaultTitle.trim(),
          titleTemplate: form.titleTemplate.trim(),
          defaultDescription: form.defaultDescription.trim(),
          defaultOgImage: form.defaultOgImage.trim(),
          movieTitleTemplate: form.movieTitleTemplate.trim(),
          movieDescTemplate: form.movieDescTemplate.trim(),
          keywords: (form.keywords ?? "").trim(),
          googleSiteVerification: (form.googleSiteVerification ?? "").trim(),
          allowAdultIndexing: form.allowAdultIndexing ?? true,
          extraSitemapUrls: form.extraSitemapUrls.map((u) => u.trim()).filter(Boolean),
        });
        setForm({
          ...saved,
          keywords: saved.keywords ?? "",
          googleSiteVerification: saved.googleSiteVerification ?? "",
          allowAdultIndexing: saved.allowAdultIndexing ?? true,
          extraSitemapUrls: [...(saved.extraSitemapUrls ?? [])],
        });
        onSaved(saved);
        broadcastLiveConfigSync();
        onNotify("ok", "Đã lưu cấu hình SEO, Sitemap & Robots.txt.");
      } catch (err) {
        onNotify("err", err instanceof AdminApiError ? err.message : "Không lưu được cấu hình SEO.");
      } finally {
        setSaving(false);
      }
    },
    [canEdit, form, onNotify, onSaved, saving],
  );

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-5 rounded-2xl border border-border bg-surface/80 p-6 text-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-brand/15 text-brand">
              <GlobeSearchIcon width={20} height={20} />
            </span>
            <div>
              <h2 className="text-base font-bold text-fg">Quản trị SEO, Open Graph &amp; Sitemap</h2>
              <p className="mt-0.5 text-muted">
                Cấu hình Canonical URL, mẫu tiêu đề phim tự động, <code className="text-brand">/robots.txt</code> và{" "}
                <code className="text-brand">/sitemap.xml</code>.
              </p>
            </div>
          </div>
          {canEdit && (
            <button type="submit" disabled={saving} className="rounded-full bg-brand px-5 py-2.5 text-xs font-bold text-brand-fg hover:brightness-110 disabled:opacity-45">
              {saving ? "Đang lưu…" : "Lưu cấu hình SEO"}
            </button>
          )}
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <label className="block">
            <span className="font-semibold text-fg">Canonical Base URL</span>
            <input type="url" disabled={!canEdit} value={form.canonicalBaseUrl} onChange={(e) => setForm((p) => ({ ...p, canonicalBaseUrl: e.target.value }))} placeholder="https://vuaphim.vn" className={FIELD_CLS} />
          </label>
          <label className="block">
            <span className="font-semibold text-fg">Tiêu đề mặc định (Default Title)</span>
            <input disabled={!canEdit} value={form.defaultTitle} onChange={(e) => setForm((p) => ({ ...p, defaultTitle: e.target.value }))} placeholder="VuaPhim — Xem Phim HD Trực Tuyến" className={FIELD_CLS} />
          </label>
          <label className="block">
            <span className="font-semibold text-fg">
              Mẫu tiêu đề trang (Title Template — dùng <code className="text-brand">%s</code>)
            </span>
            <input disabled={!canEdit} value={form.titleTemplate} onChange={(e) => setForm((p) => ({ ...p, titleTemplate: e.target.value }))} placeholder="%s | VuaPhim" className={FIELD_CLS} />
          </label>

          <div className="block">
            <span className="font-semibold text-fg">Ảnh OG mặc định (Default OG Image)</span>
            <div className="mt-1 flex gap-2">
              <input disabled={!canEdit} value={form.defaultOgImage} onChange={(e) => setForm((p) => ({ ...p, defaultOgImage: e.target.value }))} placeholder="/api/media/... hoặc https://..." className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60 disabled:opacity-60" />
              {canEdit && (
                <button type="button" onClick={() => setMediaOpen(true)} className="shrink-0 rounded-xl border border-border bg-chip px-3 py-2 font-semibold text-fg hover:border-brand/50">
                  Chọn ảnh
                </button>
              )}
            </div>
            {form.defaultOgImage && (
              <div className="mt-2 flex items-center gap-2.5">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={form.defaultOgImage} alt="OG Preview" className="h-10 w-18 rounded-lg border border-border bg-canvas object-cover" />
                <span className="truncate text-[11px] text-muted">{form.defaultOgImage}</span>
              </div>
            )}
          </div>

          <label className="block md:col-span-2">
            <span className="font-semibold text-fg">Mô tả mặc định (Meta Description)</span>
            <textarea rows={2} disabled={!canEdit} value={form.defaultDescription} onChange={(e) => setForm((p) => ({ ...p, defaultDescription: e.target.value }))} className={FIELD_CLS} />
          </label>

          <label className="block">
            <span className="font-semibold text-fg">Từ khoá SEO toàn trang (Meta Keywords)</span>
            <input
              disabled={!canEdit}
              value={form.keywords ?? ""}
              onChange={(e) => setForm((p) => ({ ...p, keywords: e.target.value }))}
              placeholder="xem phim online, phim hay, phim vietsub, phim ngan, anime, vuaphimx"
              className={FIELD_CLS}
            />
          </label>

          <label className="block">
            <span className="font-semibold text-fg">Mã xác minh Google Search Console</span>
            <input
              disabled={!canEdit}
              value={form.googleSiteVerification ?? ""}
              onChange={(e) => setForm((p) => ({ ...p, googleSiteVerification: e.target.value }))}
              placeholder="Dán mã content của thẻ google-site-verification"
              className={FIELD_CLS}
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-canvas/60 px-4 py-3 md:col-span-2">
            <label className="flex cursor-pointer items-center gap-2.5">
              <input
                type="checkbox"
                disabled={!canEdit}
                checked={form.allowAdultIndexing ?? true}
                onChange={(e) => setForm((p) => ({ ...p, allowAdultIndexing: e.target.checked }))}
                className="size-4 accent-[var(--brand)]"
              />
              <span>
                <strong className="text-fg">Cho phép Google lập chỉ mục tiêu đề Phim 18+ (VuaPhimX)</strong>
                <span className="mt-0.5 block text-[11px] text-muted">
                  Tự động mở chỉ mục &amp; đưa tên/mô tả phim 18+ vào Sitemap cho Google tìm thấy, nhưng vẫn giữ cổng đăng nhập &amp; xác nhận tuổi khi người xem bấm phát video.
                </span>
              </span>
            </label>
            <div className="flex shrink-0 items-center gap-2">
              <a
                href="/robots.txt"
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-fg hover:border-brand/50"
              >
                Xem robots.txt
              </a>
              <a
                href="/sitemap.xml"
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-border bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-brand hover:border-brand/50"
              >
                Xem sitemap.xml
              </a>
            </div>
          </div>

          {(
            [
              ["movieTitleTemplate", "Mẫu Tiêu đề Trang Phim", "Xem phim {name} ({year}) Vietsub HD - {brand}"],
              ["movieDescTemplate", "Mẫu Mô tả Trang Phim", "Xem phim {name} ({year}) miễn phí chất lượng cao tại {brand}."],
            ] as const
          ).map(([field, label, placeholder]) => (
            <div key={field} className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-fg">{label}</span>
                <div className="flex gap-1">
                  {TOKENS.map((tok) => (
                    <button key={tok} type="button" disabled={!canEdit} onClick={() => appendToken(field, tok)} className="rounded-md bg-chip px-2 py-0.5 font-mono text-[10px] font-semibold text-brand hover:bg-chip-hover disabled:opacity-45">
                      + {tok}
                    </button>
                  ))}
                </div>
              </div>
              <input disabled={!canEdit} value={form[field]} onChange={(e) => setForm((p) => ({ ...p, [field]: e.target.value }))} placeholder={placeholder} className="w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60 disabled:opacity-60" />
            </div>
          ))}

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-fg">Custom robots.txt</span>
              {canEdit && (
                <button type="button" onClick={() => setForm((p) => ({ ...p, customRobotsTxt: DEFAULT_ROBOTS }))} className="text-[11px] font-semibold text-brand hover:underline">
                  Chèn mẫu chuẩn
                </button>
              )}
            </div>
            <textarea rows={5} disabled={!canEdit} value={form.customRobotsTxt} onChange={(e) => setForm((p) => ({ ...p, customRobotsTxt: e.target.value }))} placeholder={DEFAULT_ROBOTS} className="w-full rounded-xl border border-border bg-canvas px-3 py-2 font-mono text-xs text-fg outline-none focus:border-brand/60 disabled:opacity-60" />
          </div>

          <div className="space-y-2">
            <span className="font-semibold text-fg">URL Sitemap bổ sung ({form.extraSitemapUrls.length})</span>
            {canEdit && (
              <div className="flex gap-2">
                <input
                  value={newSitemapUrl}
                  onChange={(e) => setNewSitemapUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddSitemap();
                    }
                  }}
                  placeholder="https://vuaphim.vn/the-loai/hanh-dong"
                  className="min-w-0 flex-1 rounded-xl border border-border bg-canvas px-3 py-2 text-fg outline-none focus:border-brand/60"
                />
                <button type="button" onClick={handleAddSitemap} className="shrink-0 rounded-xl bg-chip px-3.5 py-2 font-semibold text-fg hover:bg-chip-hover">
                  + Thêm
                </button>
              </div>
            )}
            <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-xl border border-border bg-canvas/60 p-2.5">
              {form.extraSitemapUrls.length === 0 ? (
                <p className="py-2 text-center text-[11px] text-muted">Chưa có URL bổ sung ngoài sitemap mặc định.</p>
              ) : (
                form.extraSitemapUrls.map((url) => (
                  <div key={url} className="flex items-center justify-between gap-2 rounded-lg bg-surface px-2.5 py-1.5">
                    <span className="truncate font-mono text-[11px] text-fg">{url}</span>
                    {canEdit && (
                      <button type="button" aria-label={`Xoá ${url}`} onClick={() => setForm((p) => ({ ...p, extraSitemapUrls: p.extraSitemapUrls.filter((u) => u !== url) }))} className="shrink-0 text-muted hover:text-red-400">
                        <TrashIcon width={12} height={12} />
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </form>

      <MediaLibraryModal
        open={mediaOpen}
        acceptKind="image"
        title="Chọn ảnh OG mặc định"
        canUpload={canEdit}
        canDelete={false}
        onClose={() => setMediaOpen(false)}
        onSelect={(asset) => setForm((prev) => ({ ...prev, defaultOgImage: asset.publicUrl }))}
        onNotify={onNotify}
      />
    </>
  );
}
