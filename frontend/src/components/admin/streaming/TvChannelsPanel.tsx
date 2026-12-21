"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { broadcastLiveConfigSync } from "@/components/ads/SiteRuntimeProvider";
import { SearchIcon, TvShowIcon } from "@/components/ui/icons";
import { relativeTime } from "@/lib/format";

import { AdminApiError } from "../shared/admin-api";
import { hasAdminPerm, type AdminAuthUser } from "../shared/admin-types";
import { RefreshIcon } from "../shared/AdminIcons";
import {
  getAdminTvChannels,
  probeAdminTvChannels,
  updateAdminTvVisibility,
} from "../shared/cms-streaming-api";
import type {
  AdminTvChannelItem,
  AdminTvChannelsBundle,
} from "../shared/cms-streaming-types";

type TvFilterMode = "all" | "alive" | "dead" | "visible" | "hidden";

interface TvChannelsPanelProps {
  user: AdminAuthUser;
  round: number;
  onNotify: (kind: "ok" | "err", text: string) => void;
}

const FILTER_OPTIONS: ReadonlyArray<{ id: TvFilterMode; label: string }> = [
  { id: "all", label: "Tất cả" },
  { id: "alive", label: "Hoạt động" },
  { id: "dead", label: "Kênh chết / Lỗi" },
  { id: "visible", label: "Đang hiện" },
  { id: "hidden", label: "Đang ẩn" },
];

function probeBadgeMeta(status: AdminTvChannelItem["probeStatus"]): {
  label: string;
  cls: string;
} {
  if (status === "alive") {
    return { label: "Sống", cls: "bg-emerald-500/20 text-emerald-300" };
  }
  if (status === "dead") {
    return { label: "Chết", cls: "bg-red-500/20 text-red-300" };
  }
  return { label: "Chưa kiểm", cls: "bg-chip text-muted" };
}

/**
 * Quan ly danh sach kenh truyen hinh (TV) trong Admin Streaming:
 * kiem tra trang thai song/chet va bat tat hien thi tung kenh hoac hang loat.
 */
export function TvChannelsPanel({ user, round, onNotify }: TvChannelsPanelProps) {
  const [bundle, setBundle] = useState<AdminTvChannelsBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [filter, setFilter] = useState<TvFilterMode>("all");
  const [query, setQuery] = useState("");
  const [brokenLogos, setBrokenLogos] = useState<string[]>([]);

  const canEdit =
    hasAdminPerm(user, "streaming", "edit") || hasAdminPerm(user, "studio", "edit");

  useEffect(() => {
    let cancelled = false;
    async function loadChannels() {
      try {
        const data = await getAdminTvChannels();
        if (cancelled) return;
        setBundle(data);
        setLoadError(null);
      } catch (err) {
        if (!cancelled) {
          setLoadError(
            err instanceof Error ? err.message : "Không tải được danh sách kênh TV.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void loadChannels();
    return () => {
      cancelled = true;
    };
  }, [round]);

  const brokenLogoSet = useMemo(() => new Set(brokenLogos), [brokenLogos]);

  const markLogoBroken = useCallback((key: string) => {
    setBrokenLogos((prev) => (prev.includes(key) ? prev : [...prev, key]));
  }, []);

  const handleReload = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setBusyAction("reload");
    try {
      const data = await getAdminTvChannels();
      setBundle(data);
      setLoadError(null);
    } catch (err) {
      onNotify(
        "err",
        err instanceof AdminApiError ? err.message : "Không làm mới được danh sách kênh TV.",
      );
    } finally {
      setBusy(false);
      setBusyAction(null);
    }
  }, [busy, onNotify]);

  const handleProbe = useCallback(
    async (autoHideDead: boolean) => {
      if (!canEdit || busy) return;
      setBusy(true);
      setBusyAction(autoHideDead ? "probe_hide" : "probe_only");
      try {
        const next = await probeAdminTvChannels(autoHideDead);
        setBundle(next);
        broadcastLiveConfigSync();
        onNotify(
          "ok",
          autoHideDead
            ? `Đã kiểm tra ${next.total} kênh (${next.alive} sống, ${next.dead} chết) và tự động ẩn kênh chết.`
            : `Đã kiểm tra ${next.total} kênh: ${next.alive} sống, ${next.dead} chết.`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Kiểm tra trạng thái kênh TV thất bại.",
        );
      } finally {
        setBusy(false);
        setBusyAction(null);
      }
    },
    [busy, canEdit, onNotify],
  );

  const handleBulkVisibility = useCallback(
    async (action: "hide_dead" | "show_all") => {
      if (!canEdit || busy) return;
      setBusy(true);
      setBusyAction(action);
      try {
        const next = await updateAdminTvVisibility({ action });
        setBundle(next);
        broadcastLiveConfigSync();
        onNotify(
          "ok",
          action === "hide_dead"
            ? `Đã ẩn các kênh chết. Hiện còn ${next.visible}/${next.total} kênh đang hiện.`
            : `Đã bật hiển thị tất cả ${next.total} kênh TV.`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Cập nhật hiển thị kênh TV thất bại.",
        );
      } finally {
        setBusy(false);
        setBusyAction(null);
      }
    },
    [busy, canEdit, onNotify],
  );

  const handleToggleChannel = useCallback(
    async (channel: AdminTvChannelItem) => {
      if (!canEdit || busy) return;
      const nextHidden = !channel.hidden;
      setBusy(true);
      setBusyAction(`toggle:${channel.key}`);
      try {
        const next = await updateAdminTvVisibility({
          key: channel.key,
          hidden: nextHidden,
        });
        setBundle(next);
        broadcastLiveConfigSync();
        onNotify(
          "ok",
          `${nextHidden ? "Đã ẩn" : "Đã hiện"} kênh ${channel.name}.`,
        );
      } catch (err) {
        onNotify(
          "err",
          err instanceof AdminApiError ? err.message : "Không đổi được trạng thái hiển thị kênh.",
        );
      } finally {
        setBusy(false);
        setBusyAction(null);
      }
    },
    [busy, canEdit, onNotify],
  );

  const filterCounts = useMemo(() => {
    const list = bundle?.channels ?? [];
    return {
      all: bundle?.total ?? list.length,
      alive: bundle?.alive ?? list.filter((c) => c.probeStatus === "alive").length,
      dead: bundle?.dead ?? list.filter((c) => c.probeStatus === "dead").length,
      visible: bundle?.visible ?? list.filter((c) => !c.hidden).length,
      hidden: bundle?.hidden ?? list.filter((c) => c.hidden).length,
    };
  }, [bundle]);

  const filteredChannels = useMemo(() => {
    const list = bundle?.channels ?? [];
    const q = query.trim().toLowerCase();
    return list.filter((ch) => {
      if (filter === "alive" && ch.probeStatus !== "alive") return false;
      if (filter === "dead" && ch.probeStatus !== "dead") return false;
      if (filter === "visible" && ch.hidden) return false;
      if (filter === "hidden" && !ch.hidden) return false;
      if (!q) return true;
      return (
        ch.name.toLowerCase().includes(q) ||
        (ch.group ?? "").toLowerCase().includes(q) ||
        ch.id.toLowerCase().includes(q) ||
        ch.url.toLowerCase().includes(q) ||
        ch.probeReason.toLowerCase().includes(q)
      );
    });
  }, [bundle, filter, query]);

  if (loading) {
    return <div className="skeleton h-64 rounded-2xl" />;
  }

  if (loadError && !bundle) {
    return (
      <div className="space-y-3 rounded-2xl border border-red-500/40 bg-red-500/10 p-5 text-xs text-red-300">
        <p>{loadError}</p>
        <button
          type="button"
          onClick={() => void handleReload()}
          className="rounded-full border border-red-400/40 bg-canvas px-3 py-1.5 font-semibold text-fg"
        >
          Thử lại
        </button>
      </div>
    );
  }

  const totalCount = bundle?.total ?? 0;
  const aliveCount = bundle?.alive ?? 0;
  const deadCount = bundle?.dead ?? 0;
  const visibleCount = bundle?.visible ?? 0;
  const hiddenCount = bundle?.hidden ?? 0;

  return (
    <div className="space-y-5 text-xs">
      <section className="space-y-4 rounded-2xl border border-border bg-surface/85 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-fg">
              Quản lý Kênh Truyền hình (TV) — {totalCount} kênh
            </h2>
            <p className="mt-0.5 text-muted">
              Kiểm tra luồng phát trực tiếp và bật/tắt hiển thị ngoài trang /tv (chỉ ẩn, không xoá kênh).
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleReload()}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-canvas px-3.5 py-1.5 font-semibold text-fg hover:border-brand/50 disabled:opacity-45"
          >
            <RefreshIcon
              width={13}
              height={13}
              className={busyAction === "reload" ? "animate-spin" : ""}
            />
            <span>Làm mới</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
          <div className="rounded-xl border border-border bg-canvas/70 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted">Tổng kênh</p>
            <p className="mt-0.5 text-base font-extrabold text-fg">{totalCount}</p>
          </div>
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-emerald-300/80">Đang sống</p>
            <p className="mt-0.5 text-base font-extrabold text-emerald-300">{aliveCount}</p>
          </div>
          <div className="rounded-xl border border-red-500/25 bg-red-500/10 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-red-300/80">Kênh chết</p>
            <p className="mt-0.5 text-base font-extrabold text-red-300">{deadCount}</p>
          </div>
          <div className="rounded-xl border border-brand/25 bg-brand/10 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-brand/85">Đang hiện</p>
            <p className="mt-0.5 text-base font-extrabold text-brand">{visibleCount}</p>
          </div>
          <div className="rounded-xl border border-border bg-canvas/70 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-muted">Đang ẩn</p>
            <p className="mt-0.5 text-base font-extrabold text-muted">{hiddenCount}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canEdit || busy}
            onClick={() => void handleProbe(true)}
            className="rounded-full bg-brand px-4 py-2 font-bold text-brand-fg transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busyAction === "probe_hide"
              ? "Đang kiểm tra & ẩn kênh chết…"
              : "Kiểm tra & Ẩn kênh chết"}
          </button>
          <button
            type="button"
            disabled={!canEdit || busy}
            onClick={() => void handleProbe(false)}
            className="rounded-full border border-border bg-canvas px-3.5 py-2 font-semibold text-fg transition hover:border-brand/50 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busyAction === "probe_only"
              ? "Đang kiểm tra trạng thái…"
              : "Chỉ kiểm tra trạng thái"}
          </button>
          <button
            type="button"
            disabled={!canEdit || busy}
            onClick={() => void handleBulkVisibility("hide_dead")}
            className="rounded-full border border-red-500/35 bg-red-500/10 px-3.5 py-2 font-semibold text-red-300 transition hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busyAction === "hide_dead" ? "Đang ẩn kênh chết…" : "Ẩn kênh chết"}
          </button>
          <button
            type="button"
            disabled={!canEdit || busy}
            onClick={() => void handleBulkVisibility("show_all")}
            className="rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2 font-semibold text-emerald-300 transition hover:bg-emerald-500/20 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busyAction === "show_all" ? "Đang hiện tất cả…" : "Hiện tất cả"}
          </button>
        </div>
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface/85 p-4">
        <div className="flex flex-wrap gap-1.5">
          {FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setFilter(opt.id)}
              className={`rounded-full px-3 py-1.5 font-semibold transition ${
                filter === opt.id
                  ? "bg-chip-active text-chip-active-fg"
                  : "bg-chip text-muted hover:text-fg"
              }`}
            >
              {opt.label} ({filterCounts[opt.id]})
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
            placeholder="Tìm tên kênh, nhóm, lý do lỗi..."
            className="w-full rounded-full border border-border bg-canvas py-1.5 pl-8 pr-3 text-fg"
          />
        </div>
      </section>

      {filteredChannels.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface/50 p-10 text-center text-muted">
          Không có kênh TV nào khớp bộ lọc hiện tại.
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-surface/85">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border bg-canvas/60 text-[11px] font-semibold uppercase tracking-wider text-muted">
                  <th className="px-4 py-2.5">Kênh</th>
                  <th className="px-3 py-2.5">Nhóm</th>
                  <th className="px-3 py-2.5">Trạng thái luồng</th>
                  <th className="px-3 py-2.5">Hiển thị</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {filteredChannels.map((ch) => {
                  const badge = probeBadgeMeta(ch.probeStatus);
                  const showLogo = Boolean(ch.logo) && !brokenLogoSet.has(ch.key);
                  const isToggling = busyAction === `toggle:${ch.key}`;
                  return (
                    <tr
                      key={ch.key}
                      className={`transition hover:bg-surface-hover/40 ${
                        ch.hidden ? "opacity-65" : ""
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-3">
                          <div className="grid size-9 shrink-0 place-items-center overflow-hidden rounded-lg border border-border bg-canvas">
                            {showLogo && ch.logo ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={ch.logo}
                                alt={ch.name}
                                loading="lazy"
                                onError={() => markLogoBroken(ch.key)}
                                className="size-full object-contain p-1"
                              />
                            ) : (
                              <TvShowIcon width={16} height={16} className="text-muted" />
                            )}
                          </div>
                          <div className="min-w-0 max-w-[260px] sm:max-w-[340px]">
                            <p className="truncate font-bold text-fg">{ch.name}</p>
                            <p className="truncate font-mono text-[10px] text-muted" title={ch.url}>
                              {ch.id} · {ch.url}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-muted">
                        {ch.group || "Khác"}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}
                          >
                            {badge.label}
                          </span>
                          {ch.probeReason && (
                            <span
                              className="max-w-[220px] truncate text-[11px] text-muted"
                              title={ch.probeReason}
                            >
                              {ch.probeReason}
                            </span>
                          )}
                        </div>
                        {ch.checkedAt && (
                          <p className="mt-0.5 text-[10px] text-muted/80">
                            Kiểm tra {relativeTime(ch.checkedAt)}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            ch.hidden
                              ? "bg-chip text-muted"
                              : "bg-brand/15 text-brand"
                          }`}
                        >
                          {ch.hidden ? "Đang ẩn" : "Đang hiện"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          disabled={!canEdit || busy}
                          onClick={() => void handleToggleChannel(ch)}
                          className={`rounded-full px-3 py-1 text-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-45 ${
                            ch.hidden
                              ? "border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                              : "border border-border bg-canvas text-fg hover:border-amber-500/45 hover:text-amber-300"
                          }`}
                        >
                          {isToggling ? "Đang lưu…" : ch.hidden ? "Hiện" : "Ẩn"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
