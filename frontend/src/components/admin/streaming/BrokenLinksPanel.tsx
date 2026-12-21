"use client";

import { useCallback, useMemo, useState } from "react";

import { SearchIcon, TrashIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { RefreshIcon } from "../shared/AdminIcons";
import {
  deleteBrokenLink,
  listBrokenLinks,
  patchBrokenLinkStatus,
  scanBrokenLinks,
} from "../shared/cms-streaming-api";
import {
  PROVIDER_OPTIONS,
  type BrokenLinkReport,
  type BrokenLinkStatus,
} from "../shared/cms-streaming-types";
import { useConfirmAction } from "../shared/useConfirmAction";

interface BrokenLinksPanelProps {
  user: AdminAuthUser;
  links: BrokenLinkReport[];
  onLinksChange: (next: BrokenLinkReport[]) => void;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const STATUS_BADGE: Record<BrokenLinkStatus, { label: string; cls: string }> = {
  broken: { label: "Đang hỏng", cls: "bg-red-500/20 text-red-300" },
  resolved: { label: "Đã xử lý", cls: "bg-emerald-500/20 text-emerald-300" },
  ignored: { label: "Đã bỏ qua", cls: "bg-chip text-muted" },
};

export function BrokenLinksPanel({
  user,
  links,
  onLinksChange,
  onNotify,
}: BrokenLinksPanelProps) {
  const [scanProvider, setScanProvider] = useState("");
  const [maxLinks, setMaxLinks] = useState(30);
  const [scanning, setScanning] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [statusFilter, setStatusFilter] = useState<"all" | BrokenLinkStatus>("all");
  const [query, setQuery] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const confirmDelete = useConfirmAction<string>();

  const canCreate = hasAdminPerm(user, "streaming", "create");
  const canEdit = hasAdminPerm(user, "streaming", "edit");
  const canDelete = hasAdminPerm(user, "streaming", "delete");

  const counts = useMemo(() => {
    let broken = 0;
    let resolved = 0;
    let ignored = 0;
    for (const item of links) {
      if (item.status === "broken") broken += 1;
      else if (item.status === "resolved") resolved += 1;
      else ignored += 1;
    }
    return { total: links.length, broken, resolved, ignored };
  }, [links]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return links.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.movieName.toLowerCase().includes(q) ||
        item.slug.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q) ||
        item.error.toLowerCase().includes(q)
      );
    });
  }, [links, query, statusFilter]);

  const handleReload = useCallback(async () => {
    if (reloading) return;
    setReloading(true);
    try {
      const fresh = await listBrokenLinks();
      onLinksChange(fresh);
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không tải được danh sách link hỏng.",
      );
    } finally {
      setReloading(false);
    }
  }, [onLinksChange, onNotify, reloading]);

  const handleScan = useCallback(async () => {
    if ((!canCreate && !canEdit) || scanning) return;
    setScanning(true);
    try {
      const res = await scanBrokenLinks({
        provider: scanProvider || undefined,
        maxLinks: Math.max(1, Math.min(30, maxLinks || 30)),
      });
      onLinksChange(res.brokenLinks);
      onNotify(
        "ok",
        `Quét link hoàn tất${res.scannedCount ? ` (${res.scannedCount} link)` : ""}: ghi nhận ${res.brokenCount ?? res.brokenLinks.length} báo cáo.`,
      );
    } catch (err) {
      onNotify("err", err instanceof AdminApiError ? err.message : "Quét link hỏng thất bại.");
    } finally {
      setScanning(false);
    }
  }, [canCreate, canEdit, maxLinks, onLinksChange, onNotify, scanProvider, scanning]);

  const handlePatchStatus = useCallback(
    async (id: string, status: BrokenLinkStatus) => {
      if (!canEdit || busyId) return;
      setBusyId(id);
      try {
        const updated = await patchBrokenLinkStatus(id, status);
        onLinksChange(links.map((item) => (item.id === id ? updated : item)));
        onNotify("ok", `Đã cập nhật trạng thái báo cáo thành "${STATUS_BADGE[status].label}".`);
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không cập nhật được trạng thái.",
        );
      } finally {
        setBusyId(null);
      }
    },
    [busyId, canEdit, links, onLinksChange, onNotify],
  );

  const handleDelete = useCallback(
    (id: string) => {
      if (!canDelete || busyId) return;
      confirmDelete.armOrConfirm(id, async () => {
        setBusyId(id);
        try {
          await deleteBrokenLink(id);
          onLinksChange(links.filter((item) => item.id !== id));
          onNotify("ok", "Đã xoá báo cáo link hỏng.");
        } catch (err) {
          onNotify("err", err instanceof AdminApiError ? err.message : "Không xoá được báo cáo.");
        } finally {
          setBusyId(null);
        }
      });
    },
    [busyId, canDelete, confirmDelete, links, onLinksChange, onNotify],
  );

  return (
    <div className="space-y-5 text-xs">
      <section className="space-y-3 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-fg">Bộ quét &amp; Giám sát Link Hỏng (M3U8 / Embed)</h2>
            <p className="mt-0.5 text-muted">
              Kiểm tra HTTP status / manifest thực tế từ các phim trong kho và đánh dấu xử lý.
            </p>
          </div>
          <button
            type="button"
            disabled={reloading}
            onClick={() => void handleReload()}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-1.5 font-semibold text-fg hover:border-brand/50"
          >
            <RefreshIcon width={13} height={13} className={reloading ? "animate-spin" : ""} />
            <span>Làm mới danh sách</span>
          </button>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="text-muted">Phạm vi nguồn phim</span>
            <select
              value={scanProvider}
              onChange={(e) => setScanProvider(e.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            >
              <option value="">Tất cả nguồn (quét song song)</option>
              {PROVIDER_OPTIONS.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-muted">Số link tối đa mỗi lượt quét</span>
            <input
              type="number"
              min={1}
              max={30}
              value={maxLinks}
              onChange={(e) => setMaxLinks(Math.max(1, Math.min(30, Number(e.target.value) || 30)))}
              className="mt-1 w-full rounded-xl border border-border bg-canvas px-3 py-2 text-fg"
            />
          </label>

          <div className="flex items-end">
            {(canCreate || canEdit) && (
              <button
                type="button"
                disabled={scanning}
                onClick={() => void handleScan()}
                className="w-full rounded-full bg-brand px-4 py-2.5 font-bold text-brand-fg hover:brightness-110 disabled:opacity-45"
              >
                {scanning ? "Đang quét link…" : "Quét Link Hỏng ngay"}
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/80 p-4">
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["all", `Tất cả (${counts.total})`],
              ["broken", `Đang hỏng (${counts.broken})`],
              ["resolved", `Đã xử lý (${counts.resolved})`],
              ["ignored", `Bỏ qua (${counts.ignored})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setStatusFilter(id)}
              className={`rounded-full px-3 py-1.5 font-semibold transition ${
                statusFilter === id
                  ? "bg-chip-active text-chip-active-fg"
                  : "bg-chip text-muted hover:text-fg"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px] flex-1 max-w-sm">
          <SearchIcon
            width={14}
            height={14}
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Lọc phim, URL, mã lỗi..."
            className="w-full rounded-full border border-border bg-canvas py-1.5 pl-8 pr-3 text-fg"
          />
        </div>
      </section>

      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center text-muted">
          Không có báo cáo link hỏng nào khớp bộ lọc hiện tại.
        </div>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((item) => {
            const badge = STATUS_BADGE[item.status] ?? STATUS_BADGE.broken;
            const isBusy = busyId === item.id;
            return (
              <div
                key={item.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-border bg-surface/85 p-4"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-fg">{item.movieName || item.slug}</span>
                    <span className="rounded-full bg-chip px-2 py-0.5 font-mono text-[10px] text-fg">
                      {item.provider}:{item.slug}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {item.httpStatus !== null && (
                      <span className="rounded-full bg-red-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-red-300">
                        HTTP {item.httpStatus}
                      </span>
                    )}
                  </div>

                  <p className="text-[11px] text-muted">
                    {item.serverName} · {item.episodeName}
                    {item.checkedAt ? ` · Kiểm tra ${relativeTime(item.checkedAt)}` : ""}
                  </p>
                  <p className="truncate font-mono text-[11px] text-brand" title={item.url}>
                    {item.url}
                  </p>
                  {item.error && <p className="text-[11px] text-red-300">Lỗi: {item.error}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {canEdit && item.status !== "resolved" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePatchStatus(item.id, "resolved")}
                      className="rounded-full bg-emerald-500/20 px-3 py-1.5 font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-45"
                    >
                      Đã sửa
                    </button>
                  )}
                  {canEdit && item.status !== "ignored" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePatchStatus(item.id, "ignored")}
                      className="rounded-full border border-border bg-canvas px-3 py-1.5 font-semibold text-muted hover:text-fg disabled:opacity-45"
                    >
                      Bỏ qua
                    </button>
                  )}
                  {canEdit && item.status !== "broken" && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handlePatchStatus(item.id, "broken")}
                      className="rounded-full border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 font-semibold text-amber-300 disabled:opacity-45"
                    >
                      Mở lại
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDelete(item.id)}
                      aria-label={`Xoá báo cáo ${item.movieName}`}
                      className={`rounded-full px-2.5 py-1.5 transition ${
                        confirmDelete.armedId === item.id
                          ? "bg-red-600 text-[10px] font-bold text-white"
                          : "text-muted hover:text-red-400"
                      }`}
                    >
                      {confirmDelete.armedId === item.id ? (
                        "Xác nhận?"
                      ) : (
                        <TrashIcon width={14} height={14} />
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
